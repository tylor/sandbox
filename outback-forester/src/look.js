// Two ways of drawing a car: painted, or printed in one ink.
import * as THREE from "three";
const head = `
uniform sampler2DArray mapA, mapB; uniform float mixAB, arch, hubZ, base; uniform vec4 cut; uniform float cutOn; varying vec2 vU; varying vec3 vP; varying float vGap;
float D(int l){ return (mix(texture(mapA, vec3(vU, float(l))).r, texture(mapB, vec3(vU, float(l))).r, mixAB) - .5) * .1; }
float on(float d){ float w = max(fwidth(d), 1e-5) * .75; return smoothstep(-w, w, d); }
void trimAway(){ if (cutOn > .5 && dot(cut.xyz, vP) + cut.w < 0.) discard; if (vP.z < 1. && abs(vP.y) > .55 && min(length(vec2(vP.x, vP.z - hubZ)), length(vec2(vP.x + base, vP.z - hubZ))) < arch) discard; }
`;
const vHead = "attribute float gap; varying vec2 vU; varying vec3 vP; varying float vGap; uniform float shift;\n", vMain = "vU = uv; vP = vec3(position.x + shift, position.yz); vGap = gap;";
export function carUniforms() { return { mapA: { value: null }, mapB: { value: null }, mixAB: { value: 0 }, arch: { value: .42 }, hubZ: { value: .38 }, base: { value: 2.7 }, cut: { value: new THREE.Vector4(0, 1, 0, 0) }, cutOn: { value: 0 }, shift: { value: 0 } }; }
// Paint, plastic, glass and lamps. Trim is raised or set in by bending the light, so its edges stay clean however coarse the body underneath.
const cut = head.replace("vP.x, vP.z - hubZ", "vP.x - shift, vP.z - hubZ").replace("vP.x + base", "vP.x - shift + base").replace("uniform float mixAB", "uniform float shift, mixAB");
export function painted(u, colour) {
  const m = new THREE.MeshPhysicalMaterial({ color: colour, roughness: .42, metalness: .35, clearcoat: 1, clearcoatRoughness: .04, side: THREE.DoubleSide });
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, u); s.vertexShader = vHead + s.vertexShader.replace("#include <begin_vertex>", "#include <begin_vertex>\n" + vMain);
    s.fragmentShader = cut + `
      float at(vec2 q, int l){ return (mix(texture(mapA, vec3(q, float(l))).r, texture(mapB, vec3(q, float(l))).r, mixAB) - .5) * .1; }
      float slats(vec3 p){ return smoothstep(.30, .42, abs(fract(p.z * 15. + .1) - .5)); }
      float high(vec2 q, vec3 p, float w){ float gl = smoothstep(-w, w, at(q,1)), lamp = smoothstep(-w, w, max(at(q,3), at(q,4))), gr = smoothstep(-w, w, at(q,5)), cl = smoothstep(-w, w, at(q,2)) * (1.-gl), sm = 1.-smoothstep(0., w, -at(q,6));
        return .007*cl - .004*gl - .002*lamp - gr*(.016 - .012*slats(p)) - .004*sm*(1.-gl)*(1.-lamp); }
      ` + s.fragmentShader
      .replace("void main() {", "void main() {\n trimAway(); float tr=on(D(0)), gl=on(D(1)), cl=on(D(2))*(1.-gl), lf=on(D(3)), lr=on(D(4)), gr=on(D(5)), px=max(fwidth(vU.x)*5., fwidth(D(6))), se=(1.-smoothstep(.0018, .0018+max(px,.0012), -D(6)))*min(1., .004/max(px,.0001)+.25);")
      .replace("#include <color_fragment>", `vec3 k = diffuseColor.rgb; float any = max(max(gl, cl), max(max(lf, lr), max(gr, tr)));
        k = mix(k, k*.08, se*(1.-gl)*(1.-lf)*(1.-lr)*(1.-gr)); k = mix(k, vec3(.012), tr); k = mix(k, vec3(.058,.060,.062), cl); k = mix(k, mix(vec3(.006), vec3(.06), slats(vP)), gr); k = mix(k, vec3(.010,.013,.015), gl);
        float up3 = step(at(vU+vec2(0.,.006),3), D(3)), strip = up3 * smoothstep(.004,.006,D(3)) * (1.-smoothstep(.015,.018,D(3))) * step(.85,vP.z); k = mix(k, mix(vec3(.05,.055,.06), vec3(.95), strip), lf);
        float up4 = step(at(vU+vec2(0.,.006),4), D(4)), glow = up4 * smoothstep(.006,.009,D(4)) * (1.-smoothstep(.018,.022,D(4))); k = mix(k, mix(vec3(.17,.004,.008), vec3(.85,.03,.03), glow), lr);
        if(!gl_FrontFacing) k = vec3(.008); diffuseColor.rgb = k;`)
      .replace("#include <roughnessmap_fragment>", "float dull = max(cl, gr*.7)*(1.-lf)*(1.-lr); float roughnessFactor = mix(mix(roughness, .62, dull), .06, max(max(gl, tr*(1.-dull)), max(lf, lr)));")
      .replace("#include <metalnessmap_fragment>", "float metalnessFactor = metalness * (1.-any);")
      .replace("#include <normal_fragment_maps>", `{ float w = max(.0035, px*1.2); vec2 ux = dFdx(vU), uy = dFdy(vU); vec3 X = dFdx(-vViewPosition), Y = dFdy(-vViewPosition), wx = dFdx(vP), wy = dFdy(vP); float h = high(vU, vP, w), hx = high(vU+ux, vP+wx, w)-h, hy = high(vU+uy, vP+wy, w)-h; vec3 a = cross(Y, normal), b = cross(normal, X); float d = dot(X, a) * faceDirection; if (abs(d) > 1e-12 && length(ux)+length(uy) < .02) { vec3 g = sign(d)*(hx*a + hy*b); normal = normalize(abs(d)*normal - clamp(length(g)/abs(d), 0., 1.4)*abs(d)*normalize(g+1e-12)); } }`)
      .replace("#include <clearcoat_normal_fragment_begin>", "vec3 clearcoatNormal = normal;")
      .replace("#include <lights_physical_fragment>", "#include <lights_physical_fragment>\n material.clearcoat *= (1.-dull) * (1.-.8*gl) * (gl_FrontFacing ? 1. : 0.);");
  };
  return m;
}
// An outdoor sort of studio: bright overhead, pale walls, a darker floor, and one long soft light either side.
export function studio(renderer) {
  const pm = new THREE.PMREMGenerator(renderer), s = new THREE.Scene(); s.add(new THREE.Mesh(new THREE.SphereGeometry(20, 64, 48), new THREE.ShaderMaterial({ side: THREE.BackSide, vertexShader: "varying vec3 d; void main(){ d = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.); }",
    fragmentShader: `varying vec3 d; void main(){ vec3 n = normalize(d); float z = n.z; vec3 c = mix(vec3(.30,.31,.31), vec3(.62,.65,.67), smoothstep(-.03,.05,z)); c = mix(c, vec3(1.05,1.08,1.10), smoothstep(.10,.95,z)); c *= mix(.45, 1., smoothstep(-.7,-.02,z)); float a = abs(n.y); c += 2.4*smoothstep(.36,.46,z)*smoothstep(.72,.60,z)*smoothstep(.45,.75,a); c += 1.6*smoothstep(.93,.98,z); gl_FragColor = vec4(c,1.); }` }))); return pm.fromScene(s, 0, .1, 50).texture;
}
// Ink: darker where the surface turns away, solid on the drawn lines. mode 1 colours by how far one car stands outside the other.
export function inked(u, colour, body = true) {
  const f = body ? head.replace("vP.x, vP.z - hubZ", "vP.x - shift, vP.z - hubZ").replace("vP.x + base", "vP.x - shift + base").replace("uniform float mixAB", "uniform float shift, mixAB") : "uniform vec4 cut; uniform float cutOn; varying vec3 vP; varying float vGap; void trimAway(){ if (cutOn > .5 && dot(cut.xyz, vP) + cut.w < 0.) discard; }\n";
  return new THREE.ShaderMaterial({ side: THREE.DoubleSide, uniforms: { ...u, ink: { value: new THREE.Color(colour) }, plus: { value: new THREE.Color() }, minus: { value: new THREE.Color() }, mode: { value: 0 }, most: { value: .10 } },
    vertexShader: `${body ? "attribute float gap; varying vec2 vU;" : ""} varying vec3 vP; varying float vGap; varying vec3 vN; varying vec3 vE; uniform float shift; void main(){ ${body ? "vU = uv; vGap = gap;" : "vGap = 0.;"} vec4 w = modelMatrix * vec4(position, 1.); vP = w.xyz; vec4 e = viewMatrix * w; vE = e.xyz; vN = normalize(normalMatrix * normal); gl_Position = projectionMatrix * e; }`,
    fragmentShader: f + `uniform vec3 ink, plus, minus; uniform float mode, most; varying vec3 vN, vE;
      void main(){ trimAway(); vec3 n = normalize(vN); if (!gl_FrontFacing) n = -n; vec3 e = isOrthographic ? vec3(0.,0.,1.) : normalize(-vE); float f = clamp(dot(n, e), 0., 1.), lit = clamp(dot(n, normalize(vec3(-.3,.8,.55))), 0., 1.), k = .30 + .28*(1.-lit) + .5*pow(1.-f, 3.);
      ${body ? "float line = max(max(max(1.-smoothstep(.002,.0055,abs(D(1))), 1.-smoothstep(.002,.0055,abs(D(2)))), max(1.-smoothstep(.002,.0055,abs(D(3))), 1.-smoothstep(.002,.0055,abs(D(4))))), max(1.-smoothstep(.002,.0055,abs(D(5))), 1.-smoothstep(.001,.0045,-D(6)))); k += .22*on(D(1)) + .12*on(D(2)) + .30*on(D(5)); k = max(k, line*.95);" : "float line = 0.; k += .22;"}
      vec3 c = mix(vec3(1.), ink, clamp(k, 0., 1.));
      if (mode > .5) { float g = clamp(vGap / most, -1., 1.); c = mix(vec3(.95), g > 0. ? plus : minus, pow(abs(g), .8)) * (.62 + .38*lit + .06*f); c = mix(c, vec3(.16,.17,.19), line*.55); ${body ? "" : "c = vec3(.30,.31,.33)*(.7+.5*lit);"} }
      gl_FragColor = vec4(c, 1.); }` });
}
