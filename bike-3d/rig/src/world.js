// Where the bike is: a muddy line through the trees that can tilt and bank, the misty sky, and rain hanging in the air.
import * as THREE from "three";

const RAD = Math.PI / 180, FOG = new THREE.Color("#7f918d");
export const terrain = { slope: 0, bank: 0 };
// Height of the ground. Steep where the bike is, easing off either side, like a roll or a berm.
export function height(x, y) {
  const a = Math.tan(terrain.slope * RAD), b = Math.tan(terrain.bank * RAD), S = 1.9, B = .85;
  return -S * a * Math.tanh(x / S) + (b ? -B * b * Math.tanh((y * 1.0) / B) : 0);
}
export function up(x, y, out = new THREE.Vector3()) { const e = .01; return out.set((height(x - e, y) - height(x + e, y)) / (2 * e), (height(x, y - e) - height(x, y + e)) / (2 * e), 1).normalize(); }

const UP = new THREE.Vector3(0, 0, 1);
const wobble = (x, y) => Math.sin(x * 1.7 + 1.3 * Math.sin(y * .9)) * Math.cos(y * 1.3 + x * .4) * .5 + Math.sin(x * 3.9 + y * 2.7) * .2 + Math.sin(x * 9.1 - y * 6.3) * .06;

export class World {
  constructor(scene, tex, renderer, plants, geometry) {
    this.scene = scene;
    // light from the real sky, stored as square roots of 0 to 16
    const im = tex.light.image, c = Object.assign(document.createElement("canvas"), { width: im.width, height: im.height }), g = c.getContext("2d", { willReadFrequently: true });
    g.drawImage(im, 0, 0); const px = g.getImageData(0, 0, im.width, im.height).data, f = new Float32Array(px.length);
    for (let i = 0; i < px.length; i += 4) { for (let k = 0; k < 3; k++) f[i + k] = (px[i + k] / 255) ** 2 * 16; f[i + 3] = 1; }
    const flip = new Float32Array(f.length), row = im.width * 4; for (let y = 0; y < im.height; y++) flip.set(f.subarray(y * row, (y + 1) * row), (im.height - 1 - y) * row);
    const eq = new THREE.DataTexture(flip, im.width, im.height, THREE.RGBAFormat, THREE.FloatType); eq.mapping = THREE.EquirectangularReflectionMapping; eq.magFilter = eq.minFilter = THREE.LinearFilter; eq.needsUpdate = true;
    const pm = new THREE.PMREMGenerator(renderer); scene.environment = pm.fromEquirectangular(eq).texture; pm.dispose();
    scene.environmentRotation.set(Math.PI / 2, 0, 0); scene.environmentIntensity = .44;
    tex.sky.mapping = THREE.EquirectangularReflectionMapping; scene.background = tex.sky; scene.backgroundRotation.set(Math.PI / 2, 0, 0);
    scene.fog = new THREE.FogExp2(FOG, .058);

    this.key = new THREE.DirectionalLight("#eef7ff", 2.3); this.key.position.set(-1.6, -3.4, 6.2); this.key.castShadow = true;
    Object.assign(this.key.shadow, { bias: -.0006, normalBias: .012, radius: 7, blurSamples: 16 }); this.key.shadow.mapSize.set(2048, 2048);
    Object.assign(this.key.shadow.camera, { left: -1.9, right: 1.9, top: 1.9, bottom: -1.9, near: 1, far: 14 });
    this.fill = new THREE.DirectionalLight("#f0f6ff", .85); this.fill.position.set(3.2, 4.5, 2.6);
    scene.add(this.key, this.key.target, this.fill, this.fill.target);

    // the ground is fine near the bike and coarse further out
    const N = 150, far = 17, at = (i) => { const t = (i / N) * 2 - 1; return Math.sign(t) * (Math.abs(t) * 2.2 + Math.abs(t) ** 4 * (far - 2.2)); }, n = N + 1, idx = [];
    this.xy = []; for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) this.xy.push([at(i), at(j)]);
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) { const a = j * n + i; idx.push(a, a + 1, a + n, a + 1, a + n + 1, a + n); }
    const geo = new THREE.BufferGeometry(); geo.setIndex(idx);
    geo.setAttribute("position", new THREE.BufferAttribute(new Float32Array(n * n * 3), 3)); geo.setAttribute("normal", new THREE.BufferAttribute(new Float32Array(n * n * 3), 3)); geo.setAttribute("uv", new THREE.BufferAttribute(new Float32Array(this.xy.flatMap(([x, y]) => [x, y])), 2));
    this.marks = { uA: { value: new THREE.Vector4() }, uB: { value: new THREE.Vector4() }, uC: { value: new THREE.Vector4() } };
    const mat = new THREE.MeshStandardMaterial({ roughness: .9, transparent: true });
    mat.onBeforeCompile = (s) => {
      Object.assign(s.uniforms, { tDiff: { value: tex["trail-diff"] }, tNor: { value: tex["trail-nor"] }, fDiff: { value: tex["floor-diff"] }, fNor: { value: tex["floor-nor"] } }, this.marks);
      s.vertexShader = s.vertexShader.replace("#include <common>", "#include <common>\nvarying vec2 vG;").replace("#include <begin_vertex>", "#include <begin_vertex>\nvG=uv;");
      s.fragmentShader = s.fragmentShader.replace("#include <common>", `#include <common>\nvarying vec2 vG; uniform sampler2D tDiff,tNor,fDiff,fNor; float gOff=0., gWet=0., gDark=1.; uniform vec4 uA,uB,uC;
float blot(vec4 m, vec2 wide){ vec2 d=(vG-m.xy)/(wide*(1.+m.z*5.)); return 1.-m.w*exp(-dot(d,d))/(1.+m.z*9.); }`)
        .replace("#include <map_fragment>", `{ float r=length(vG); vec2 a=vG*.42, b=vec2(vG.y,-vG.x)*.31+.37; vec3 n=texture2D(tDiff,vG*.11).rgb;
          gOff=smoothstep(.50,1.35,abs(vG.y+.18*sin(vG.x*.8))+(n.g-.35)*1.6); vec3 trail=texture2D(tDiff,a).rgb*mix(.75,1.25,n.r), floor_=mix(texture2D(fDiff,b).rgb,texture2D(fDiff,b*.37).rgb,.35);
          gWet=smoothstep(.30,.17,texture2D(tDiff,vG*.23+.2).g)*(1.-gOff);
          vec3 col=mix(trail*vec3(.46,.42,.38),floor_*vec3(.15,.165,.10),gOff);
          gDark=blot(uA,vec2(.13,.05))*blot(uB,vec2(.13,.05))*blot(uA,vec2(.34,.16))*blot(uB,vec2(.34,.16))*blot(uC,vec2(.62,.24)); col*=mix(1.,.55,gWet); diffuseColor.rgb=col*.8; diffuseColor.a=smoothstep(13.5,5.,r); }`)
        .replace("#include <roughnessmap_fragment>", "float roughnessFactor=mix(mix(.78,.40,gWet),.95,gOff);")
        .replace("#include <normal_fragment_maps>", `{ vec3 t=mix(texture2D(tNor,vG*.42).rgb,texture2D(fNor,vec2(vG.y,-vG.x)*.31+.37).rgb,gOff)*2.-1.; t.xy*=mix(.9,.25,gWet); vec3 T=normalize((viewMatrix*vec4(1.,0.,0.,0.)).xyz), B=cross(normal,T); T=cross(B,normal); normal=normalize(T*t.x+B*t.y+normal*max(t.z,.3)); }`)
        .replace("#include <aomap_fragment>", "reflectedLight.indirectDiffuse*=gDark; reflectedLight.indirectSpecular*=gDark*.45; reflectedLight.directSpecular*=.45*gDark; reflectedLight.directDiffuse*=mix(.55,1.,gDark);");
    };
    this.ground = new THREE.Mesh(geo, mat); this.ground.receiveShadow = true; this.ground.frustumCulled = false; scene.add(this.ground);

    // a few real trunks between the bike and the misty ones in the sky picture
    tex.bark.wrapS = tex.bark.wrapT = THREE.RepeatWrapping; tex.bark.repeat.set(2, 9);
    const trunk = new THREE.CylinderGeometry(.62, 1, 1, 18, 40, true); trunk.rotateX(Math.PI / 2); trunk.translate(0, 0, .5); { const q = trunk.attributes.position; for (let i = 0; i < q.count; i++) { const f = 1 + .55 * Math.exp(-q.getZ(i) * 38); q.setXY(i, q.getX(i) * f, q.getY(i) * f); } }
    const spots = [[-4.2, -8.8, .24], [2.6, -10.2, .2], [6.6, -8.4, .26], [-8.6, -6.6, .2], [-.8, -12.6, .24], [9.6, -9.2, .26], [-7.0, -11.2, .24], [10.4, 3.6, .24], [-10.2, 4.6, .26], [6.2, 10.2, .22], [-4.4, 11.1, .24], [1.2, 12.6, .2], [12, -3.5, .24], [-12, -1.2, .22]];
    this.trees = new THREE.InstancedMesh(trunk, new THREE.MeshStandardMaterial({ map: tex.bark, color: "#77756b", roughness: 1 }), spots.length); this.spots = spots; this.trees.frustumCulled = false; scene.add(this.trees);

    this.plants(tex, plants, geometry);

    // rain, stopped in mid-air like the pose
    const R = 5200, p = new Float32Array(R * 6), al = new Float32Array(R * 2); let sd = 3; const rnd = () => ((sd = (sd * 48271) % 2147483647) - 1) / 2147483646;
    for (let i = 0; i < R; i++) { const x = (rnd() - .5) * 13, y = (rnd() - .5) * 13, z = -1 + rnd() * 6, l = .05 + rnd() * .16; p.set([x, y, z, x - .07 * l, y, z + l], i * 6); al.set([.10 + rnd() * .34, 0], i * 2); }
    const rg = new THREE.BufferGeometry(); rg.setAttribute("position", new THREE.BufferAttribute(p, 3)); rg.setAttribute("a", new THREE.BufferAttribute(al, 1));
    this.rain = new THREE.LineSegments(rg, new THREE.ShaderMaterial({ transparent: true, depthWrite: false, vertexShader: "attribute float a; varying float v; void main(){ vec4 q=modelViewMatrix*vec4(position,1.); v=a*smoothstep(.5,1.6,-q.z)*smoothstep(11.,3.,-q.z); gl_Position=projectionMatrix*q; }", fragmentShader: "varying float v; void main(){ gl_FragColor=vec4(.83,.89,.88,v); }" })); scene.add(this.rain);
    this.shape = ""; this.reshape();
  }
  // Ferns along the edges of the trail, and mossy stones among them.
  plants(tex, file, geometry) {
    let sd = 11; const rnd = () => ((sd = (sd * 48271) % 2147483647) - 1) / 2147483646; this.grown = [];
    file.parts.forEach((d, i) => {
      const fern = i < 2, list = []; let tries = 0;
      while (list.length < (fern ? 210 : 26) && tries++ < 9e3) { const x = (rnd() - .5) * 21, y = (rnd() - .5) * 21, r = Math.hypot(x, y), edge = Math.abs(y + .18 * Math.sin(x * .8)); if (edge < (fern ? 1.55 : 1.25) + rnd() * .7 || r > 10.5 || (y > 0 && r < (fern ? 4.5 : 3))) continue; list.push([x, y, fern ? .85 + rnd() * .8 : .5 + rnd() ** 3 * 1.6, rnd() * 6.28, fern ? .01 : .05]); }
      const mat = new THREE.MeshStandardMaterial(fern ? { map: tex.fern, alphaTest: .45, side: THREE.DoubleSide, roughness: .85, color: "#6d7a52" } : { map: tex.stone, roughness: .8, color: "#7f8474" });
      mat.onBeforeCompile = (s) => { s.vertexShader = s.vertexShader.replace("#include <common>", "#include <common>\nattribute float ao; varying float vAo;").replace("#include <begin_vertex>", "#include <begin_vertex>\nvAo=ao;"); s.fragmentShader = s.fragmentShader.replace("#include <common>", "#include <common>\nvarying float vAo;").replace("#include <map_fragment>", fern ? "if(length(vViewPosition)<1.5) discard;\n#include <map_fragment>" : "#include <map_fragment>").replace("#include <normal_fragment_begin>", fern ? "vec3 normal=normalize(mix(normalize(vNormal),(viewMatrix*vec4(0.,0.,1.,0.)).xyz,.6)), nonPerturbedNormal=normal; float faceDirection=1.;" : "#include <normal_fragment_begin>").replace("#include <aomap_fragment>", "reflectedLight.indirectDiffuse*=vAo; reflectedLight.indirectSpecular*=vAo*.3; reflectedLight.directSpecular*=vAo*.4; reflectedLight.directDiffuse*=vAo;"); };
      mat.customProgramCacheKey = () => "plant" + fern; const g = geometry(file, d);
      // smaller copies of a cut-out leaf get thinner, so ask for less of it further away
      const m = new THREE.InstancedMesh(g, mat, list.length); m.frustumCulled = false; m.receiveShadow = !fern; const tint = new THREE.Color(); list.forEach((_, k) => { const v = .7 + rnd() * .5; m.setColorAt(k, tint.setRGB(v * (rnd() < .15 ? 1.35 : 1), v, v * .85)); });
      this.scene.add(m); this.grown.push([m, list]);
    });
  }
  // Darken the ground where the tyres press on it and under the bike.
  touch(low, bb) { [["uA", low[0]], ["uB", low[1]]].forEach(([k, l]) => { const g = Math.max(0, l.gap); this.marks[k].value.set(l.at.x, l.at.y, g, .8); }); this.marks.uC.value.set(bb.x, bb.y, Math.max(0, bb.z - height(bb.x, bb.y) - .3), .5); }
  // Follow the slope and bank.
  reshape() {
    const k = `${terrain.slope.toFixed(2)} ${terrain.bank.toFixed(2)}`; if (k === this.shape) return; this.shape = k;
    const { position: p, normal: q } = this.ground.geometry.attributes, off = (x, y) => { const r = Math.hypot(x * .55, y), t = Math.min(1, Math.max(0, (r - .7) / 1.6)); return wobble(x, y) * .10 * t * t; }, h = (x, y) => height(x, y) + off(x, y);
    this.xy.forEach(([x, y], i) => { const z = h(x, y), e = .03, a = (h(x - e, y) - h(x + e, y)) / (2 * e), b = (h(x, y - e) - h(x, y + e)) / (2 * e), l = Math.hypot(a, b, 1); p.setXYZ(i, x, y, z); q.setXYZ(i, a / l, b / l, 1 / l); });
    p.needsUpdate = q.needsUpdate = true;
    const m = new THREE.Matrix4(), t = new THREE.Quaternion(), s = new THREE.Vector3(); this.spots.forEach(([x, y, r], i) => { t.setFromEuler(new THREE.Euler(((i * 7) % 5 - 2) * .012, ((i * 3) % 5 - 2) * .012, i)); this.trees.setMatrixAt(i, m.compose(new THREE.Vector3(x, y, h(x, y) - .3), t, s.set(r, r, 15))); }); this.trees.instanceMatrix.needsUpdate = true;
    for (const [mesh, list] of this.grown) { list.forEach(([x, y, r, a, sink], i) => { t.setFromAxisAngle(UP, a); mesh.setMatrixAt(i, m.compose(new THREE.Vector3(x, y, h(x, y) - sink), t, s.set(r, r, r))); }); mesh.instanceMatrix.needsUpdate = true; }
  }
}
