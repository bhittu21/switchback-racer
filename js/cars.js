// Supercars and traffic: artist-made models (see CREDITS.md), converted to one mesh per material with baked soft shading.
// Car space: +z forward, +x left, y up, origin on the ground under the middle of the car.
import { THREE, clamp } from './core.js';
import { U, lit } from './world.js';
import { gltf, flat } from './models.js';
import { ON, run } from './plug.js';
// Every car drives exactly the same; pick the one you like the look and sound of.
const EVEN = { top: 350, acc: .95, grip: 1, nit: .88 };
export const CARS = [
  { id: 'kestrel', name: 'Kestrel V8', tag: 'Mid-engine V8', snd: 'v8', ...EVEN, color: 5 },
  { id: 'monsoon', name: 'Monsoon 12', tag: 'Naturally aspirated V12', snd: 'v12', ...EVEN, color: 1 },
  { id: 'aurex', name: 'Aurex Tourer RS', tag: 'Twin-turbo express wagon', snd: 'i6t', ...EVEN, color: 3 },
  { id: 'seraph', name: 'Volt Seraph', tag: 'Quad-motor electric', snd: 'ev', ...EVEN, color: 0 },
  { id: 'banshee', name: 'Banshee RS', tag: 'Le Mans-style flat six', snd: 'f6', ...EVEN, color: 2 },
  { id: 'tempest', name: 'Tempest W16', tag: 'Hypercar, quad turbo', snd: 'w16', ...EVEN, color: 4 }
];
export const PAINTS = [
  { n: 'Glacier', c: 0xb4babf, m: .25 }, { n: 'Solar', c: 0xf2a900, m: .15 }, { n: 'Viper', c: 0x3fae2a, m: .25 }, { n: 'Abyss', c: 0x0b3fae, m: .55 }, { n: 'Graphite', c: 0x33383d, m: .75 }, { n: 'Redline', c: 0xc20f0a, m: .30 }, { n: 'Obsidian', c: 0x08090b, m: .35 }, { n: 'Copper', c: 0xb24a1a, m: .8 }];


const EXH = { kestrel: [[.56, .22]], monsoon: [[.30, .42]], aurex: [[.62, .27]], seraph: [], banshee: [[.45, .30]], tempest: [[.42, .22]] };
const PART = ['paint', 'trim', 'glass', 'lampR', 'lampF', 'wheel', 'cal'], bank = new Map();
// Load every car once; later races reuse the same geometry.
export async function loadCars(ids = CARS.map(c => c.id), progress) {
  let n = 0; await Promise.all(ids.map(async id => { if (!bank.has(id)) { const g = await gltf(`assets/m/${id}.glb`), x = g.scene.userData, L = [{}, {}]; g.scene.traverse(o => { if (!o.isMesh) return; const l = +o.name.slice(-1), k = o.name.slice(0, -1); if (!PART.includes(k)) return; const q = flat(o); q.setAttribute('aMR', q.attributes.uv); q.deleteAttribute('uv'); L[l][k] = q; }); const G = { L, sp: { L: x.z1 - x.z0, R: x.R, Rf: x.Rf, fz: x.fz, rz: x.rz, x: x.x, z0: x.z0, h: x.h, ex: EXH[id] || [] } }; run(ON.geo, id, G.L, G.sp); bank.set(id, G); } progress?.(++n / ids.length); }));
}
export const carGeo = id => bank.get(id);
// per-car light state: baked sun, tunnel, lamp colour, wreck flicker
function carPatch(mat, u, { mr = false, glass = false, key }) {
  mat.onBeforeCompile = sh => {
    Object.assign(sh.uniforms, u, { uHeadP: U.uHeadP, uHeadD: U.uHeadD, uHeadI: U.uHeadI, uFlash: U.uFlash });
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec2 vMR;varying vec3 vWn;attribute vec2 aMR;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvMR=aMR;vWn=mat3(modelMatrix)*objectNormal;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec2 vMR;varying vec3 vWn;uniform vec4 uCar;uniform vec3 uGlow;uniform float uEm;uniform float uFlash;')
      .replace('#include <roughnessmap_fragment>', mr ? 'float roughnessFactor=clamp(vMR.x,.04,1.);' : '#include <roughnessmap_fragment>').replace('#include <metalnessmap_fragment>', mr ? 'float metalnessFactor=vMR.y;' : '#include <metalnessmap_fragment>')
      .replace('#include <opaque_fragment>', (glass ? '{vec3 q=reflectedLight.directSpecular+reflectedLight.indirectSpecular;diffuseColor.a=clamp(diffuseColor.a+max(q.r,max(q.g,q.b))*.8,0.,1.);}\n' : '') + '#include <opaque_fragment>')
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance*=uEm;')
      .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
      reflectedLight.directDiffuse*=uCar.x;reflectedLight.directSpecular*=uCar.x;float up=normalize(vWn).y*.5+.5;float cao=1.;
      #ifdef USE_COLOR_ALPHA
      cao=vColor.a;reflectedLight.directDiffuse*=.35+.65*cao;reflectedLight.directSpecular*=.2+.8*cao;reflectedLight.indirectDiffuse*=cao;reflectedLight.indirectSpecular*=smoothstep(.05,.8,cao);
      #endif
      reflectedLight.indirectDiffuse*=uCar.y*(.35+.65*up);reflectedLight.indirectSpecular*=uCar.y*mix(.45,1.,smoothstep(.15,.6,up));
      #ifdef USE_CLEARCOAT
      clearcoatSpecularDirect*=uCar.x;clearcoatSpecularIndirect*=smoothstep(.05,.8,cao)*uCar.y*mix(.45,1.,smoothstep(.15,.6,up));
      #endif
      {vec3 n=normalize(vWn);reflectedLight.indirectDiffuse+=diffuseColor.rgb*uGlow*pow(max(n.y,0.),2.);reflectedLight.indirectSpecular+=uGlow*(.75*pow(max(n.y,0.),6.)+.05);reflectedLight.indirectDiffuse+=uFlash*diffuseColor.rgb;}`);
    run(ON.shade, sh, key, mat, u);
  }; mat.customProgramCacheKey = () => key + mr + glass + U._k; return mat;
}

export class CarModel {
  constructor(id, paintIx, { lod = 0, physical = false, own = false, tier = 1 } = {}) {
    const spec = this.spec = CARS.find(c => c.id === id) || CARS[0], G = bank.get(spec.id), g = G.L[lod], P = PAINTS[paintIx] || PAINTS[0]; this.geo = { sp: G.sp }; const sp = G.sp;
    const u = this.u = { uCar: { value: new THREE.Vector4(1, 1, 0, 0) }, uGlow: { value: new THREE.Color(0, 0, 0) }, uEm: { value: 1 } }; this.g = new THREE.Group(); this.body = new THREE.Group(); this.g.add(this.body);
    const pp = { color: P.c, vertexColors: true, metalness: Math.max(P.m, .55), roughness: physical ? .30 : .20, envMapIntensity: 1.55 };
    const paint = carPatch(physical ? new THREE.MeshPhysicalMaterial({ ...pp, clearcoat: 1, clearcoatRoughness: .02 }) : new THREE.MeshStandardMaterial(pp), u, { key: 'paint' + physical });
    const trim = carPatch(new THREE.MeshStandardMaterial({ vertexColors: true, side: THREE.DoubleSide }), u, { key: 'trim', mr: true });
    const see = spec.id === 'kestrel', glass = carPatch(new THREE.MeshStandardMaterial({ color: 0x040506, roughness: .03, metalness: 0, transparent: true, opacity: see ? .42 : .93, envMapIntensity: 1.5, depthWrite: !see }), u, { key: 'glass', glass: true });
    const lr = this.lampM = new THREE.MeshBasicMaterial({ color: new THREE.Color(3, .08, .03) }), lf = this.headM = new THREE.MeshBasicMaterial({ color: new THREE.Color(1.2, 1.25, 1.3) }), wm = carPatch(new THREE.MeshStandardMaterial({ vertexColors: true, side: THREE.DoubleSide }), u, { key: 'trim', mr: true }); this.mats = [paint, trim, glass, lr, lf, wm];
    for (const [k, m] of [['paint', paint], ['trim', trim], ['glass', glass], ['lampR', lr], ['lampF', lf]]) { if (!g[k]) continue; const x = new THREE.Mesh(g[k], m); x.castShadow = k === 'paint' || k === 'trim'; x.receiveShadow = m !== lr && m !== lf; if (k === 'glass') x.renderOrder = 7; this.body.add(x); }
    this.wheels = [[1, 1], [-1, 1], [1, -1], [-1, -1]].map(([sx, f]) => { const w = new THREE.Group(), s = new THREE.Group(), R = f > 0 ? sp.Rf : sp.R, a = new THREE.Mesh(g.wheel, wm); a.castShadow = true; s.add(a); s.scale.setScalar(R / sp.R); w.add(s); if (g.cal) { const c = new THREE.Mesh(g.cal, wm); c.scale.setScalar(R / sp.R); w.add(c); } w.position.set(sx * sp.x, R, f > 0 ? sp.fz : sp.rz); w.userData = { sx, f, sp: s }; w.rotation.y = sx > 0 ? 0 : Math.PI; this.g.add(w); return w; });
    this.roll = 0; run(ON.car, this, { id: spec.id, lod, own, physical, paint: P, tier });
  }
  setPaint(i) { const p = PAINTS[i] || PAINTS[0]; this.mats[0].color.setHex(p.c); this.mats[0].metalness = Math.max(p.m, .55); }
  env(t) { for (const m of this.mats) if (m.isMeshStandardMaterial && m.envMap !== t) { m.envMap = t; m.needsUpdate = !m._e; m._e = 1; } }
  light(sun, amb, glow, col, night, brake) { this.u.uCar.value.set(sun, amb, 0, 0); this.u.uGlow.value.setRGB(col[0] * glow, col[1] * glow, col[2] * glow); this.lampM.color.setRGB(brake ? 9 : night ? 2.6 : .75, brake ? .35 : .035, brake ? .15 : .02); const h = night ? 7 : 1.25; this.headM.color.setRGB(h, h * 1.02, h * 1.06); }
  spin(v, dt, steer) { this.roll += v * dt / this.geo.sp.R; for (const w of this.wheels) { const { sx, f, sp } = w.userData; sp.rotation.x = this.roll * sx; w.rotation.y = (sx > 0 ? 0 : Math.PI) + (f > 0 ? clamp(steer, -1.2, 1.2) * .42 : 0); } }
  dispose() { this.mats.forEach(m => m.dispose()); this.g.removeFromParent(); }
}

// ------- traffic ---------------------------------------------------------
export const TKIND = ['sedan', 'suv', 'van', 'truck', 'hatch', 'wagon', 'pickup', 'bus'], HEAVY = k => k === 3 || k === 7;
export const TDIM = [[4.36, 1.90, 1.34], [4.61, 2.0, 1.73], [4.61, 1.87, 1.76], [7.65, 2.5, 2.83], [3.96, 1.74, 1.35], [4.38, 1.9, 1.38], [5.18, 2.0, 1.7], [9.95, 2.5, 2.52]], TMASS = [1400, 1900, 2000, 7000, 1150, 1500, 2000, 9000];
const TCOL = [0xc9ccce, 0x24272b, 0x6d100d, 0x1f3e66, 0x7c8186, 0x9a8a68, 0x26402f, 0xe4e4e2], tbank = new Map();
export async function loadTraffic() { await Promise.all(TKIND.map(async k => { if (tbank.has(k)) return; const g = await gltf(`assets/m/t_${k}.glb`); let m; g.scene.traverse(o => { if (o.isMesh) m = o; }); m.material.map.anisotropy = 4; tbank.set(k, { g: flat(m), map: m.material.map }); })); }
export class TrafficMesh {
  constructor(scene, n, night) {
    const lamp = night ? 'vec3(5.)' : 'vec3(1.1)'; this.sets = TKIND.map((k, i) => { const { g, map } = tbank.get(k), mat = lit(new THREE.MeshStandardMaterial({ map, roughness: .42, metalness: .12, envMapIntensity: 1.1 }), { key: 't' + night, map: `float ta=sampledDiffuseColor.a;diffuseColor.a=1.;float pm=step(.35,ta)*step(ta,.7);float lp=step(ta,.2);
      #ifdef USE_INSTANCING_COLOR
      diffuseColor.rgb=mix(diffuseColor.rgb,sampledDiffuseColor.rgb*sampledDiffuseColor.rgb*0.+sampledDiffuseColor.rgb,1.-pm);
      #endif
      gLp=lp;gPm=pm;`, pars: 'float gLp=0.;float gPm=0.;', rough: 'roughnessFactor=mix(roughnessFactor,.16,gPm);if(max(diffuseColor.r,max(diffuseColor.g,diffuseColor.b))<.006)roughnessFactor=.06;', end: `reflectedLight.indirectDiffuse+=gLp*diffuseColor.rgb*${lamp};` });
      const x = new THREE.InstancedMesh(g, mat, n); x.frustumCulled = false; x.count = 0; x.castShadow = x.receiveShadow = true; scene.add(x); return { m: x, c: 0, i }; }); this.col = new THREE.Color(); this.sets.forEach(s => s.m.setColorAt(0, this.col.setHex(0xffffff)));
  }
  begin() { for (const s of this.sets) s.c = 0; }
  put(kind, M, ci) { const s = this.sets[kind], i = s.c++; s.m.setMatrixAt(i, M); s.m.setColorAt(i, this.col.setHex(HEAVY(kind) ? 0xffffff : TCOL[ci % TCOL.length])); }
  end() { for (const { m, c } of this.sets) { m.count = c; m.visible = c > 0; m.instanceMatrix.needsUpdate = true; if (m.instanceColor) m.instanceColor.needsUpdate = true; } }
}
