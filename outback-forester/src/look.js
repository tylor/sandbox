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
export function painted(u, colour) {
  const m = new THREE.MeshPhysicalMaterial({ color: colour, roughness: .38, metalness: .25, clearcoat: 1, clearcoatRoughness: .06, side: THREE.DoubleSide });
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, u); s.vertexShader = vHead + s.vertexShader.replace("#include <begin_vertex>", "#include <begin_vertex>\n" + vMain);
    s.fragmentShader = head.replace("vP.x, vP.z - hubZ", "vP.x - SHIFT, vP.z - hubZ").replace("vP.x + base", "vP.x - SHIFT + base").replaceAll("SHIFT", "shift").replace("uniform float mixAB", "uniform float shift, mixAB") + s.fragmentShader
      .replace("void main() {", "void main() {\n trimAway(); float tr=on(D(0)), gl=on(D(1)), cl=on(D(2)), lf=on(D(3)), lr=on(D(4)), gr=on(D(5)), se=1.-smoothstep(.0022, .0022+max(fwidth(D(6)),.0012), -D(6)); float dull=0.;")
      .replace("#include <color_fragment>", `vec3 k = diffuseColor.rgb; k = mix(k, vec3(.016), se*(1.-gl)*(1.-lf)*(1.-lr)); k = mix(k, vec3(.055,.058,.06), cl); k = mix(k, vec3(.02), tr); 
        float bars = smoothstep(.35,.6,abs(fract(vP.z*22.)-.5)*2.); k = mix(k, mix(vec3(.012), vec3(.075), bars), gr); k = mix(k, vec3(.012,.016,.018), gl); float edge = smoothstep(.014,.004,D(3)); k = mix(k, mix(vec3(.10,.11,.12), vec3(.92,.95,.98), edge*step(.85,vP.z)*.9+.06), lf); k = mix(k, vec3(.42,.012,.016), lr);
        dull = cl*(1.-gl)*(1.-lf)*(1.-lr)*(1.-tr); if(!gl_FrontFacing) k = vec3(.01); diffuseColor.rgb = k;`)
      .replace("#include <roughnessmap_fragment>", "float roughnessFactor = mix(mix(roughness, .72, max(dull, gr*.6)), .05, max(gl, max(lf, lr)));")
      .replace("#include <metalnessmap_fragment>", "float metalnessFactor = metalness * (1.-max(max(cl,gl),max(max(lf,lr),max(gr,tr))));")
      .replace("#include <clearcoat_normal_fragment_begin>", "#include <clearcoat_normal_fragment_begin>")
      .replace("#include <lights_physical_fragment>", "#include <lights_physical_fragment>\n material.clearcoat *= (1.-dull) * (gl_FrontFacing ? 1. : 0.);");
  };
  return m;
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
