// The driver's seat: a real cabin drawn over the world, with a live steering wheel, gauges, map screen and mirror.
import { THREE, clamp, damp, lerp } from './core.js';
import { gltf, flat } from './models.js';
import { tex } from './world.js';
const V3 = THREE.Vector3, D2 = Math.PI / 180;
// eye and gauge positions per cabin, in car space (metres)
const CAB = {
  k: { file: 'cock_k', eye: [0, .985, .30], piv: [0, .655, .92], tilt: -.07, off: 0, dash: [0, .765, 1.205, .27, .088, -.42], map: null, mir: [0, 1.150, .74, .20, .046], hood: -9, pos: [0, 0, 0], fov: 58, pitch: -.105 },
  g: { file: 'cock_g', eye: [.384, 1.05, .17], piv: [.384, .757, .731], tilt: .247, off: 0, dash: [.384, .823, .895, .225, .080, -.30], map: [0, .628, .722, .305, .155, -.30], mir: [.03, 1.195, .62, .21, .052], hood: .95, pos: [0, 0, 0], fov: 56, pitch: -.075 }
};
// where the cabin sits inside each body
const FIT = { kestrel: ['k', 0, 0, 0], monsoon: ['g', 0, -.06, .02, 1], aurex: ['g', 0, .06, .02, 1], seraph: ['g', 0, .02, .12, 1], banshee: ['g', 0, -.10, .10, 1], tempest: ['g', 0, .02, .10, 1] };
const kinds = new Map();
export async function loadCockpit(id) {
  const k = FIT[id][0]; if (kinds.has(k)) return kinds.get(k); const [g, ln] = await Promise.all([gltf(`assets/m/${CAB[k].file}.glb`), tex('leather_n.bin')]); const o = { ln };
  g.scene.traverse(m => { if (!m.isMesh) return; const q = flat(m); q.setAttribute('aMR', q.attributes.uv); q.deleteAttribute('uv'); o[m.name] = q; }); kinds.set(k, o); return o;
}
export const cabin = id => kinds.get(FIT[id][0]);
export class Cockpit {
  constructor(id, geo, paintGeo, paint, q, world, track) {
    const [k, fx, fy, fz, bare] = FIT[id], C = this.C = bare ? { ...CAB[k], hood: 99 } : CAB[k]; this.fit = new V3(fx, fy, fz); this.q = q; this.world = world; this.track = track; this.scene = new THREE.Scene(); this.cam = new THREE.PerspectiveCamera(56, 1.7, .03, 12); this.u = { uL: { value: geo.ln }, uSun: { value: 1 }, uAmb: { value: 1 }, uGlow: { value: new THREE.Color() }, uClip: { value: C.hood } };
    const s = this.scene, w = world.w; s.environment = world.scene.environment; s.environmentIntensity = 1; const hi = q.tier > 1;
    this.sun = new THREE.DirectionalLight(new THREE.Color(...w.sun), w.si * .55); s.add(this.sun, this.sun.target); this.sun.target.position.set(0, .7, .4); if (hi) { this.sun.castShadow = true; this.sun.shadow.mapSize.setScalar(1024); const c = this.sun.shadow.camera; c.left = c.bottom = -1.7; c.right = c.top = 1.7; c.near = .5; c.far = 9; this.sun.shadow.bias = -.002; this.sun.shadow.normalBias = .012; }
    s.add(this.hemi = new THREE.HemisphereLight(new THREE.Color(...w.sky), new THREE.Color(...w.gnd), w.hi * (w.night ? 2.2 : w.gloom ? 2.4 : 1.35)));
    const patch = (m, clip) => { m.onBeforeCompile = h => { Object.assign(h.uniforms, this.u); h.vertexShader = h.vertexShader.replace('#include <common>', '#include <common>\nattribute vec2 aMR;varying vec2 vMR;varying vec3 vP;varying vec3 vNo;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvMR=aMR;vP=position;vNo=normal;');
      h.fragmentShader = h.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec2 vMR;varying vec3 vP;varying vec3 vNo;uniform sampler2D uL;uniform float uSun,uAmb,uClip;uniform vec3 uGlow;vec3 gLe=vec3(.5,.5,.5);float gK=0.;')
        .replace('#include <map_fragment>', clip ? 'if(vP.z<uClip)discard;' : `{vec3 a=abs(normalize(vNo));gK=step(.25,vMR.y)*step(vMR.y,.75);if(gK>.5){vec2 q=a.x>a.y&&a.x>a.z?vP.zy:a.y>a.z?vP.xz:vP.xy;gLe=texture2D(uL,q*5.5).rgb;diffuseColor.rgb*=(.72+.6*gLe.b)*mix(vec3(1.),vec3(.45),step(.1,diffuseColor.r));}}`);
      if (!clip) h.fragmentShader = h.fragmentShader.replace('#include <roughnessmap_fragment>', 'float roughnessFactor=mix(vMR.x,clamp(gLe.b*.75+.10,.3,.9),gK);').replace('#include <metalnessmap_fragment>', 'float metalnessFactor=step(.75,vMR.y);').replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\nif(gK>.5){vec3 t=normalize(cross(normal,vec3(.3,1.,.2)));normal=normalize(normal+(t*(gLe.r*2.-1.)+cross(normal,t)*(gLe.g*2.-1.))*.8);}');
      h.fragmentShader = h.fragmentShader.replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
        float ao=1.;
        #ifdef USE_COLOR_ALPHA
        ao=vColor.a;
        #endif
        ${hi ? '' : 'reflectedLight.directDiffuse*=.30*ao;reflectedLight.directSpecular*=.25*ao;'}reflectedLight.directDiffuse*=uSun;reflectedLight.directSpecular*=uSun;reflectedLight.indirectDiffuse*=uAmb*ao;reflectedLight.indirectSpecular*=uAmb*smoothstep(.0,.7,ao)*${clip ? '1.' : '.55'};reflectedLight.indirectDiffuse+=diffuseColor.rgb*uGlow*ao;`); }; m.customProgramCacheKey = () => 'ck' + clip + hi; return m; };
    const mat = this.mat = patch(new THREE.MeshStandardMaterial({ vertexColors: true, side: THREE.DoubleSide }), false), body = this.body = new THREE.Group(); s.add(body); body.position.copy(this.fit);
    const add = (g, m, p = body) => { const x = new THREE.Mesh(g, m); x.castShadow = x.receiveShadow = hi; p.add(x); return x; }; add(geo.cabin, mat);
    this.wheel = new THREE.Group(); this.wheel.position.set(...C.piv); this.ax = new V3(0, -C.tilt, 1).normalize(); const sg = geo.steer.clone().translate(...C.piv.map(v => -v)); add(sg, mat, this.wheel); body.add(this.wheel);
    const pm = this.pm = patch(new THREE.MeshPhysicalMaterial({ color: paint.c, vertexColors: true, metalness: paint.m, roughness: .34, clearcoat: hi ? 1 : 0, clearcoatRoughness: .04 }), true); if (C.hood > 9) { /* cab-forward body: the bonnet is below the driver's sight line */ } else if (C.hood > -5) { const h = add(paintGeo, pm, s); h.castShadow = false; } else { add(paintGeo, pm, s); }
    // screens
    const scr = (w, h, d) => { const c = document.createElement('canvas'); c.width = w; c.height = h; const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; const m = new THREE.Mesh(new THREE.PlaneGeometry(d[3], d[4]), new THREE.MeshBasicMaterial({ map: t, toneMapped: false })); m.position.set(d[0], d[1], d[2]); m.rotation.set(-d[5], Math.PI, 0, 'YXZ'); body.add(m); return { g: c.getContext('2d'), t, m }; };
    this.dash = scr(640, 220, C.dash); if (C.map) this.nav = scr(384, 196, C.map); this.gt = 0; this.nt = 0;

    // mirror
    const [mx, my, mz, mw, mh] = C.mir, fr = new THREE.Mesh(new THREE.BoxGeometry(mw + .02, mh + .016, .02).translate(0, 0, .012), new THREE.MeshStandardMaterial({ color: 0x060607, roughness: .5 })), stalk = new THREE.Mesh(new THREE.CylinderGeometry(.006, .009, .05, 8).translate(0, .045, .02), fr.material); this.mir = new THREE.Group(); this.mir.add(fr, stalk); this.mir.position.set(mx, my, mz); this.mir.rotation.set(-.12, Math.atan2(mx - C.eye[0], mz - C.eye[2]) * .55, 0, 'YXZ'); body.add(this.mir); this.mir.visible = hi;
    if (hi) { this.rt = new THREE.WebGLRenderTarget(q.tier > 2 ? 512 : 256, q.tier > 2 ? 128 : 64, { type: THREE.HalfFloatType }); this.rc = new THREE.PerspectiveCamera(17, mw / mh, .5, 1500); this.mm = new THREE.ShaderMaterial({ uniforms: { t: { value: this.rt.texture } }, vertexShader: 'varying vec2 v;void main(){v=vec2(uv.x,uv.y);gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}', fragmentShader: 'varying vec2 v;uniform sampler2D t;void main(){gl_FragColor=vec4(texture2D(t,v).rgb*.8,1.);}', toneMapped: false }); const p = new THREE.Mesh(new THREE.PlaneGeometry(mw, mh).rotateY(Math.PI), this.mm); p.position.z = -.0005; this.mir.add(p); }
    this.h = new V3(); this.hv = new V3(); this.look = 0; this.n = 0; this.sw = 0; this.off = new V3(); this.e = new THREE.Euler(0, 0, 0, 'YXZ'); this.sq = new THREE.Quaternion(); this.sd = new V3();
  }
  // e: player entry, M: body matrix (world), cam: world camera to place, st: wheel angle -1..1
  update(e, M, quat, cam, dt, o, inp, race) {
    const C = this.C, w = this.world, tun = race.tunnel || 0; this.sw = damp(this.sw, clamp(e.st - e.slip * 1.5, -1.3, 1.3), 14, dt); this.wheel.quaternion.setFromAxisAngle(this.ax, -this.sw * 2.3 + C.off);
    // the head lags behind the car: forward under braking, outward in corners
    const lat = clamp((e.ay || 0) * .0022, -.045, .045), fwd = clamp(-(e.acc || 0) * .0021, -.030, .045); const spr = (k, t) => { const a = (t - this.h[k]) * 160 - this.hv[k] * 20; this.hv[k] += a * dt; this.h[k] += this.hv[k] * dt; }; dt = Math.min(dt, .033); spr('x', lat); spr('z', fwd); spr('y', -Math.abs(lat) * .25 + (Math.random() - .5) * .010 * clamp(e.v / 70, 0, 1) + (e.bump || 0));
    const T = this.track, la = clamp(e.v * .55, 10, 42), ap = T.at(e.s + la, this._o ??= {}), want = inp.look ? 0 : clamp(Math.atan2(Math.sin(ap.h - e.yaw), Math.cos(ap.h - e.yaw)) * .42, -.24, .24) * (e.wreck ? 0 : 1); this.look = damp(this.look, want, 4, dt);
    this.off.set(...C.eye).add(this.fit).add(this.h); const back = inp.look ? Math.PI : 0; this.e.set(-C.pitch, Math.PI + this.look + back, clamp(-(e.ay || 0) * .0010, -.022, .022) + race.shake * (Math.random() - .5) * .04); this.sq.setFromEuler(this.e);
    if (this.mir.visible) { const dz = Math.abs(C.mir[2] - C.eye[2]), dx = C.mir[0] - C.eye[0], m = Math.tan(cam.fov * Math.PI / 360) * cam.aspect * dz * .93 - C.mir[3] * .6; this.mir.position.x = C.eye[0] + Math.sign(dx) * Math.min(Math.abs(dx), Math.max(m, .05)); } // keep the mirror inside narrow screens
    const cc = this.cam; cc.position.copy(this.off); if (back) cc.position.z += 0; cc.quaternion.copy(this.sq); cam.position.copy(this.off).applyMatrix4(M); cam.quaternion.copy(quat).multiply(this.sq);
    // light, turned into the car's frame
    const iq = (this._iq ??= new THREE.Quaternion()).copy(quat).invert(); this.sd.copy(w.sun).applyQuaternion(iq); this.sun.position.copy(this.sd).multiplyScalar(4).add(this.sun.target.position); this.scene.environmentRotation.set(0, -e.yaw, 0); const m = w.mask(e.x, e.z, 2), gal = o.f === '3' ? .3 : 1; this.u.uSun.value = damp(this.u.uSun.value, m * (1 - tun) * gal, 12, dt); this.u.uAmb.value = damp(this.u.uAmb.value, (1 - .9 * tun) * gal, 12, dt);
    const lamp = .25 + 1.2 / (1 + ((Math.abs(((e.s / 16) % 1) - .5) * 16) ** 2) * .10), n = w.w.night ? .30 : .03; this.u.uGlow.value.setRGB(w.lampCol[0] * tun * lamp + n * .6, w.lampCol[1] * tun * lamp + n * .7, w.lampCol[2] * tun * lamp + n);
    this.gt -= dt; if (this.gt < 0) { this.gt = 1 / 30; this.gauges(e, race); } this.nt -= dt; if (this.nav && this.nt < 0) { this.nt = .12; this.map(e, race); } this.u.uClip.value = C.hood + this.fit.z;
  }
  gauges(e, race) {
    const { g, t } = this.dash, E = race.eng?.E || { lo: 1000, hi: 8000 }, x = clamp(e.rpm / E.hi, 0, 1.04), ev = e.spec.snd === 'ev', kmh = race.unit === 'mph' ? .621 : 1, sp = Math.round(e.v * 3.6 * kmh); g.fillStyle = '#04060a'; g.fillRect(0, 0, 640, 220);
    // shift lights
    for (let i = 0; i < 12; i++) { const on = x > .70 + i * .026 && (x < .985 || (performance.now() / 60 & 1)); g.fillStyle = on ? (i < 5 ? '#22e36a' : i < 9 ? '#ffc21a' : '#ff2d1a') : '#141a22'; g.fillRect(92 + i * 38.5, 10, 32, 13); }
    // rev bar
    const n = 48; for (let i = 0; i < n; i++) { const f = i / n, on = f < x, a = Math.PI * (1.18 - f * 1.36), cx = 320, cy = 262, r0 = 190, r1 = 224; g.strokeStyle = on ? (f > .86 ? '#ff3a22' : '#e9f2ff') : '#1c2430'; g.lineWidth = 9; g.beginPath(); g.moveTo(cx + Math.cos(a) * r0 * 1.32, cy - Math.sin(a) * r0 * .92); g.lineTo(cx + Math.cos(a) * r1 * 1.30, cy - Math.sin(a) * r1 * .92); g.stroke(); }
    g.textAlign = 'center'; g.fillStyle = x > .94 ? '#ff4a30' : '#fff'; g.font = 'italic 800 88px BC,sans-serif'; g.fillText(e.v < .5 && race.t < 0 ? 'N' : ev ? 'D' : e.gear, 320, 182); g.fillStyle = '#e9f2ff'; g.font = '700 64px BC,sans-serif'; g.fillText(sp, 186, 182); g.font = '600 22px BC,sans-serif'; g.fillStyle = '#8fa2b8'; g.fillText(race.unit || 'km/h', 186, 206); g.fillText('NITRO', 456, 206); g.fillStyle = '#162231'; g.fillRect(400, 164, 112, 18); g.fillStyle = e.boost > .1 ? '#8fe0ff' : '#1fa2ff'; g.fillRect(400, 164, 112 * clamp(e.nitro, 0, 1), 18); g.fillStyle = '#e9f2ff'; g.font = '700 34px BC,sans-serif'; g.fillText((e.rpm / 1000).toFixed(1), 440, 152);
    if (e.brk) { g.fillStyle = '#ff3a22'; g.fillRect(18, 100, 14, 70); } if (Math.abs(e.slip) > .14) { g.fillStyle = '#ffc21a'; g.font = '700 26px BC,sans-serif'; g.fillText('TC', 612, 140); } t.needsUpdate = true;
  }
  map(e, race) {
    const { g, t } = this.nav, T = this.track, k = .30, W = 384, H = 196; g.fillStyle = '#070b11'; g.fillRect(0, 0, W, H); g.save(); g.translate(W * .5, H * .62); g.rotate(e.yaw); g.lineCap = 'round'; g.lineJoin = 'round';
    for (const [w, c] of [[17, '#22303f'], [9, '#7e93ab']]) { g.beginPath(); let on = 0; for (let i = -70; i <= 150; i += 2) { const j = (Math.round(e.s / T.st) + i + T.n * 2) % T.n, x = (T.x[j] - e.x) * k * -1, y = (T.z[j] - e.z) * k * -1; on ? g.lineTo(x, y) : g.moveTo(x, y); on = 1; } g.lineWidth = w; g.strokeStyle = c; g.stroke(); }
    for (const c of race.cars) if (c !== e) { const x = (c.x - e.x) * -k, y = (c.z - e.z) * -k; if (Math.hypot(x, y) > 240) continue; g.fillStyle = '#ffb21a'; g.beginPath(); g.arc(x, y, 7, 0, 7); g.fill(); } g.restore(); g.fillStyle = '#28b6ff'; g.beginPath(); g.moveTo(W / 2, H * .62 - 15); g.lineTo(W / 2 + 10, H * .62 + 10); g.lineTo(W / 2 - 10, H * .62 + 10); g.fill();
    g.fillStyle = '#0d141dcc'; g.fillRect(0, 0, W, 34); g.fillStyle = '#dce8f5'; g.font = '700 24px BC,sans-serif'; g.textAlign = 'left'; g.fillText(`P${e.pos || 1}/${race.cars.length}`, 12, 26); g.textAlign = 'right'; const L = clamp(Math.floor(e.prog / T.L) + 1, 1, race.laps); g.fillText(`LAP ${L}/${race.laps}`, W - 12, 26); t.needsUpdate = true;
  }
  // rear view: the world drawn once more, small and only every few frames
  mirror(r, scene, M, quat, world) {
    if (!this.rt || (this.n++ % (this.q.tier > 2 ? 2 : 4))) return; const c = this.rc; c.position.set(this.C.mir[0], 1.05, -1.9).add(this.fit).applyMatrix4(M); c.quaternion.copy(quat); c.rotateX(.03); c.updateMatrixWorld(); const sh = r.shadowMap.autoUpdate; r.shadowMap.autoUpdate = false; const back = world.cull(c, 420), t = r.getRenderTarget(); r.setRenderTarget(this.rt); r.render(scene, c); r.setRenderTarget(t); r.shadowMap.autoUpdate = sh; back();
  }
  setPaint(p) { this.pm.color.setHex(p.c); this.pm.metalness = Math.max(p.m, .55); }
  dispose() { this.rt?.dispose(); this.mat.dispose(); this.pm.dispose(); this.dash.t.dispose(); this.nav?.t.dispose(); this.sun.shadow.map?.dispose(); }
}
