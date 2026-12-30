// Sense of speed: the chase camera with real mass, air streaks, passing sounds, and vibration. Picture and sound only; nothing here changes how a car drives.
import { THREE, clamp, lerp, sstep, damp, wrapPi, store } from './core.js';
import { ON } from './plug.js';
const V3 = THREE.Vector3, RM = globalThis.matchMedia?.('(prefers-reduced-motion: reduce)');
const calm = () => !!RM?.matches;
// smooth vibration: three sines that never line up, about 5 to 13 Hz
const wob = (t, p) => (Math.sin(t * 33.1 + p) + Math.sin(t * 54.7 + p * 2.3) * .7 + Math.sin(t * 82.3 + p * 4.1) * .4) * .48;
// one damped spring step towards 0 (x = place, v = speed), exact enough at .01 s steps
const spring = (s, x, v, w, z, h) => { s[v] += (-w * w * s[x] - 2 * z * w * s[v]) * h; s[x] += s[v] * h; };
const size = new Map(); // body width and rear/front ends of each car model
const dims = m => { const id = m.spec.id; let d = size.get(id); if (!d) { let w = .9, z0 = -2.2, z1 = 2.2; for (const c of m.body.children) { const g = c.geometry; if (!g?.attributes.position || c.isInstancedMesh) continue; g.computeBoundingBox(); const b = g.boundingBox; if (b.max.x - b.min.x > 2.4 || b.max.z - b.min.z < 2.5 || b.max.z - b.min.z > 5.6) continue; w = Math.max(w, b.max.x); z0 = Math.min(z0, b.min.z); z1 = Math.max(z1, b.max.z); } let y0 = 1, y1 = 1; for (const c of m.body.children) { const q = c.geometry?.attributes.position; if (!q || c.isInstancedMesh) continue; for (let i = 0; i < q.count; i += 2) { const z = q.getZ(i), y = q.getY(i); if (y > 0) { if (z < z0 + .35 && y < y0) y0 = y; if (z > z1 - .35 && y < y1) y1 = y; } } } const sp = m.geo.sp; size.set(id, d = { y0, y1, w: w * 2, z0, z1, rz: sp.rz ?? -1.35, fz: sp.fz ?? 1.35, h: clamp(sp.h || 1.2, 1.05, 1.5) }); } return d; };

export class Rig {
  constructor(race) { this.r = race; this.t = 0; this.x = this.z = this.y = this.vx = this.vz = this.vy = 0; this.cw = 0; this.f = 0; this.fw = 0; this.cb = 0; this.vs = null; this.key = ''; this.cp = new V3(); this.ca = new V3(); this.lc = new V3(0, 3, -6); this.la = new V3(); this.b = null; this.gy = 0; this.gt = 0; this.hit = 0; this.lx = null; this.br = 0; }
  // Where the speedometer starts, as a part of the screen height, so that the car always stands above it
  floor() {
    const R = this.r; if (!R.lift) return .815; if (this.ga !== R._asp || (this.gt -= 1) < 0) { this.ga = R._asp; this.gt = 150; const g = document.getElementById('gauge'), h = g?.offsetParent?.clientHeight; if (h) this.gy = g.offsetTop / h; } return (this.gy || .63) - .02;
  }
  // Follow the car's own speed change: a camera of real weight keeps going when the car is stopped, thrown or launched.
  mass(e, dt, sdt) {
    const vx = Math.sin(e.dir) * e.v, vz = Math.cos(e.dir) * e.v, first = this.lx === null, dx = e.x - this.lx, dz = e.z - this.lz, off = first ? 0 : Math.hypot(dx - vx * sdt, dz - vz * sdt); this.jump = !first && (off > 2.5 || Math.abs(e.y - this.ly) > 2.2); if (this.jump) { this.jx = this.lx - e.x; this.jy = this.ly - e.y; this.jz = this.lz - e.z; } const wy = first || this.jump || sdt < 1e-4 ? this.wy || 0 : clamp((e.y - this.ly) / sdt, -30, 30);
    if (!first && !this.jump && !e.wreck) { const ax = vx - this.ux, az = vz - this.uz, s = Math.sin(e.dir), c = Math.cos(e.dir), l = ax * s + az * c, q = ax * c - az * s; this.vx -= s * l * .5 + c * q * .32; this.vz -= c * l * .5 - s * q * .32; this.vy -= (wy - this.wy) * .5; const j = Math.hypot(ax, az), lim = 60 * sdt + 1.2; this.hit = j > lim ? j - lim : 0; if (this.hit > 1.5) { this.kr = clamp((this.kr || 0) + q * .035, -.6, .6); } } else this.hit = 0;
    this.lx = e.x; this.lz = e.z; this.ly = e.y; this.ux = vx; this.uz = vz; this.wy = wy;
  }
  // only the vertical thump, for the driver's seat
  beat(e, dt) { const k = Math.max(1, Math.ceil(Math.min(dt, .3) / .01)), h = Math.min(dt, .3) / k; for (let i = 0; i < k; i++) { spring(this, 'y', 'vy', 10.5, .5, h); spring(this, 'x', 'vx', 5.2, .68, h); spring(this, 'z', 'vz', 5.2, .68, h); } e.bump = clamp(this.y * .12, -.03, .03); }
  still() { this.x = this.y = this.z = this.vx = this.vy = this.vz = this.cw = this.fw = 0; this.ro = this.kr = this.krv = 0; }
  // start a glide from the last picture to the new one, measured around the car
  glide(T) { this.b = { t: 0, T, a: Math.atan2(this.lc.x, this.lc.z), r: Math.max(5.4, Math.hypot(this.lc.x, this.lc.z)), y: Math.max(1.3, this.lc.y), l: this.key === 'wreck' ? new V3(0, .7, 0) : this.la.clone() }; }
  // Puts the camera; returns the field of view it wants. key: chase, far, bonnet, wreck
  place(key, e, C, dt, inp, o) {
    const R = this.r, T = R.T, cp = this.cp, ca = this.ca, m = R.camMode, soft = calm(), n = clamp(e.v / 95, 0, 1.15), back = inp?.look ? Math.PI : 0, S = dims(e.model), wide = clamp((R._asp || 1.7), .7, 2.4); this.t += dt; const t = this.t;
    const J = this.jump; this.jump = false; if (J) { this.lc.x += this.jx; this.lc.y += this.jy; this.lc.z += this.jz; this.la.x += this.jx; this.la.z += this.jz; } const snap = (J && Math.hypot(this.jx, this.jz) > 30) || R.snap && !(this.key && key !== 'bonnet' && this.key !== 'bonnet'); if (snap) { this.b = null; this.still(); R.camYaw = e.dir; this.vs = null; R.gr = o.grade; this.f = 0; } else if (key !== this.key && this.key) { if (key === 'bonnet' || this.key === 'bonnet') { this.b = null; this.vs = null; } else this.glide(this.key === 'intro' ? 1.25 : key === 'wreck' ? .5 : this.key === 'wreck' ? 1.15 : .5); if (key !== 'wreck') { this.still(); if (this.key !== 'chase' && this.key !== 'far') R.camYaw = e.dir; } } else if (J && key !== 'wreck') { this.glide(.55); this.still(); R.camYaw = e.dir; } this.key = key; R.snap = 0;
    // springs
    const hd = Math.min(dt, .3), k = Math.max(1, Math.ceil(hd / .01)), h = hd / k; const ahead = T.at(e.s + clamp(e.v * .75, 4, 60), this._o ??= {}).k, bend = clamp(ahead * e.v * .16, -.11, .11), want = e.dir + e.slip * (e.drift ? .10 : .3) + bend, w = e.drift ? 6 : 9;
    this.sy = wrapPi(R.camYaw - want); for (let i = 0; i < k; i++) { spring(this, 'x', 'vx', 5.2, .68, h); spring(this, 'z', 'vz', 5.2, .68, h); spring(this, 'y', 'vy', 10.5, .5, h); this.kr ??= 0; this.krv ??= 0; spring(this, 'kr', 'krv', 13, .35, h); }
    // heading: a critically smooth follower with a touch of swing; the lag is what lets the flank of the car show
    { const go = clamp(e.v / 12, .3, 1); for (let i = 0; i < k; i++) { this.cw += (-w * w * this.sy * go - 2 * .82 * w * this.cw) * h; this.sy += this.cw * h; } R.camYaw = wrapPi(want + this.sy); }
    { const L = Math.hypot(this.x, this.z), q = L > .75 ? (.75 + Math.tanh((L - .75) / .6) * .6) / L : 1; this.qx = this.x * q; this.qz = this.z * q; } this.qy = clamp(this.y, -.45, .45); e.bump = clamp(this.y * .12, -.03, .03);
    this.cb = damp(this.cb, e.boost || 0, e.boost ? 7 : 3, dt); R.cb = this.cb; R.gr = damp(R.gr ?? o.grade, o.grade, 6, dt); const gr = R.gr, bs = back ? -1 : 1, y = R.camYaw + back, sy = Math.sin(y), cy = Math.cos(y);
    const f0 = fovBase(wide); let fov = f0, roll = 0, shift = R.lift ? .15 : 0; const calmk = soft ? .35 : 1; fov += (n * n * .55 + n * .45) * 12 * calmk + this.cb * 14 * calmk + clamp((e.acc || 0) * .10, -1.6, 1.2) * calmk;
    if (key === 'wreck') { const a = this.orb = (this.orb ?? R.camYaw + Math.PI - .3) + dt * .55, r = 7.0; cp.set(e.x + Math.sin(a) * r, e.y + 1.9, e.z + Math.cos(a) * r); ca.set(e.x, e.y + .7 + (e.wreck?.h || 0) * .7, e.z); fov = 54; shift *= .8; }
    else {
      this.orb = undefined;
      if (key === 'bonnet') { const q = e.yaw + (e.yv || 0) + back, s = Math.sin(q), c = Math.cos(q); cp.set(e.x + s * .35, e.y + 1.04 + this.qy * .25, e.z + c * .35); ca.set(e.x + s * 20, e.y + 1.0 + gr * 20 * bs, e.z + c * 20); fov += 9 + n * 5; roll = -clamp((e.ay || 0) * .0006, -.03, .03); }
      else {
        // distance: the car keeps nearly the same width while the lens opens, so the world rushes and the car stays big
        const far = key === 'far' ? 1 : 0, F0 = .5 / Math.tan(lerp(f0, this.f || f0, .55) * Math.PI / 360), W = lerp(1.95, S.w, .7), part = R.lift ? .335 : .285, d0 = clamp(W * F0 / (wide * part), 2.7, 5.2) + n * .28 + this.cb * .12 + far * 2.6, tail = back ? S.z1 : -S.z0, wheel = back ? S.fz + .3 : -S.rz + .3, D = d0 + tail, H = S.h + .55 + n * .26 + far * .85 + (1 - Math.min(1, e.v / 8)) * (soft ? 0 : Math.sin(t * 1.15) * .010);
        cp.set(e.x - sy * D + this.qx, e.y + H - gr * D * .85 * bs + this.qy, e.z - cy * D + this.qz); ca.set(e.x + sy * 9 + this.qx * .25, e.y + .98 + gr * 9 * bs + this.qy * .4, e.z + cy * 9 + this.qz * .25);
        roll = soft ? 0 : -clamp((e.ay || 0) * .00085 + e.st * .016, -.055, .055) * Math.min(1, n * 2) * bs;
        // slide the picture up or down (without tilting) until the tyres stand just above the speedometer
        const F = .5 / Math.tan(((this.f || fov)) * Math.PI / 360), al = (this.qx * sy + this.qz * cy) * -1, dd = Math.max(1.6, D + al), hc = H - gr * D * .85 * bs, th = Math.atan((hc - .98 - gr * 9 * bs) / (dd + 9)), at = (hy, dz) => .5 + F * Math.tan(Math.atan(hy / Math.max(1.2, dz)) - th); const p0 = Math.max(at(hc + gr * tail * bs - (back ? S.y1 : S.y0), dd - tail), at(hc + gr * wheel * bs, dd - wheel)), room = this.floor(); shift = clamp(p0 - room, R.lift ? 0 : -.05, .33);
      }
      // never through the rails, the road or a wall
      const q = T.locate(cp.x, cp.z, e.s), lim = 9.2; if (Math.abs(q.d) > lim) { const p = T.pos(q.s, Math.sign(q.d) * lim, this._p ??= {}); cp.x = p.x; cp.z = p.z; } const g = T.pos(q.s, clamp(q.d, -lim, lim), this._p ??= {}).y + .55; if (cp.y < g) cp.y = g; if (key !== 'bonnet') roll -= o.b * .35;
    }
    // glide around the car after a cut, a wreck or a reset
    const B = this.b; if (B) { B.t += dt; const u = clamp(B.t / B.T, 0, 1), f = u * u * u * (u * (u * 6 - 15) + 10); if (u >= 1) this.b = null; else { const rx = cp.x - e.x, rz = cp.z - e.z, a = Math.atan2(rx, rz), rr = lerp(B.r, Math.hypot(rx, rz), f), aa = B.a + wrapPi(a - B.a) * f; cp.set(e.x + Math.sin(aa) * rr, lerp(e.y + B.y, cp.y, f), e.z + Math.cos(aa) * rr); ca.set(lerp(e.x + B.l.x, ca.x, f), lerp(e.y + B.l.y, ca.y, f), lerp(e.z + B.l.z, ca.z, f)); roll *= f; } }
    this.lc.set(cp.x - e.x, cp.y - e.y, cp.z - e.z); this.la.set(ca.x - e.x, ca.y - e.y, ca.z - e.z);
    // vibration: road texture grows with speed, kerbs and hits come on top; mostly tiny turns, so it stays sharp and never sickens
    const sh = Math.min(R.shake, 1), hitk = sh * sh * .7 + sh * .3, kerb = !e.air && !e.wreck && Math.abs(e.d) > 8.1 ? n : 0, road = (e.air || e.wreck ? 0 : n * n * .55 + kerb * 1.1 + (R.t < 0 && e.spec.snd !== 'ev' ? clamp((e.rpm - 2500) / 6000, 0, 1) * .35 : 0)) + this.cb * .35, amp = (road * .0011 + hitk * .026) * (soft ? .15 : 1), pos = (road * .0032 + hitk * .10) * (soft ? .15 : 1);
    C.position.set(cp.x + wob(t, 1) * pos * .5, cp.y + wob(t, 2) * pos, cp.z + wob(t, 3) * pos * .5); C.lookAt(ca); C.rotateX(wob(t, 4) * amp); C.rotateY(wob(t, 5) * amp * .7); this.ro = damp(this.ro || 0, roll, 9, dt); C.rotateZ(this.ro + (soft ? 0 : (this.kr || 0) * .05) + wob(t, 6) * amp * .8);
    // lens: opens with a small overshoot when the nitro hits
    if (!this.f) { this.f = fov; this.fw = 0; } for (let i = 0; i < k; i++) { this.fw += ((fov - this.f) * 42 - 9.4 * this.fw) * h; this.f += this.fw * h; } R.fov = this.f; this.vs = this.vs === null ? shift : damp(this.vs, shift, this.b ? 7 : 14, dt); R.speed = (sstep(38, 100, e.v) * .36 + this.cb * .44) * (soft ? .3 : 1) * (key === 'wreck' ? .2 : 1); return this.f;
  }
}
const fovBase = a => lerp(57, 52, sstep(1.7, 2.1, a)) + (a < 1.4 ? 5 : 0);

// ---- air streaks --------------------------------------------------------------
// Thin threads of air and dust that stand in the world and rush past the lens at very high speed. One draw call, moved on the graphics chip.
const LEN = 40;
function streaks(race) {
  const N = [0, 34, 60, 96][race.q.tier] || 34, p = new Float32Array(N * 12), c = new Float32Array(N * 8), ix = []; let a = 1; const rnd = () => (a = (a * 16807) % 2147483647) / 2147483647; for (let i = 0; i < N; i++) { const an = rnd() * Math.PI * 1.25 - Math.PI * .125, r = 2.7 + rnd() * 5.5, x = Math.cos(an) * r, y = Math.max(.25, .9 + Math.sin(an) * r * .55), z = rnd(), w = .5 + rnd() * .8; for (let k = 0; k < 4; k++) { p.set([x, y, z], (i * 4 + k) * 3); c.set([k & 1 ? w : -w, k >> 1], (i * 4 + k) * 2); } const o = i * 4; ix.push(o, o + 1, o + 2, o + 2, o + 1, o + 3); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(p, 3)); g.setAttribute('c', new THREE.BufferAttribute(c, 2)); g.setIndex(ix); const w = race.world.w, l = w.night ? .16 : w.gloom ? .7 : 1.5;
  const m = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide, uniforms: { d: { value: 0 }, l: { value: 1 }, k: { value: 0 }, col: { value: new THREE.Color(l, l, l * 1.05) } }, vertexShader: `attribute vec2 c;uniform float d,l;varying float a;varying float s;void main(){float z=mod(position.z*${LEN}.-d,${LEN}.)-12.;vec4 p=modelViewMatrix*vec4(position.xy,z,1.),q=modelViewMatrix*vec4(position.xy,z+l,1.);vec3 e=normalize(cross(q.xyz-p.xyz,p.xyz+1e-4));vec4 r=c.y>.5?q:p;r.xyz+=e*c.x*(.006+.0015*max(-r.z,0.));s=c.x;a=smoothstep(-12.,-9.,z)*(1.-smoothstep(10.,${LEN - 12}.,z))*(c.y>.5?0.:1.)*smoothstep(.6,2.2,-r.z);gl_Position=projectionMatrix*r;}`, fragmentShader: 'uniform vec3 col;uniform float k;varying float a;varying float s;void main(){gl_FragColor=vec4(col,a*k*(1.-abs(s)*.7));}' });
  const x = new THREE.Mesh(g, m); x.frustumCulled = false; x.renderOrder = 9; x.name = 'streaks'; race.world.scene.add(x); return x;
}

// ---- vibration of the phone or the controller: short, rare, and off when the player says so ------------------
let vt = 0; function buzz(ms, k = .5) {
  try { const now = performance.now(); if (now - vt < 180 || store.get('opt', {}).vibe === 'off' || document.hidden) return; vt = now; if (navigator.vibrate && navigator.userActivation?.hasBeenActive !== false && matchMedia('(pointer: coarse)').matches) navigator.vibrate(ms); for (const g of navigator.getGamepads?.() || []) if (g?.vibrationActuator?.playEffect && now - g.timestamp < 4000) g.vibrationActuator.playEffect('dual-rumble', { duration: ms * 4, strongMagnitude: clamp(k, 0, 1), weakMagnitude: clamp(k * .7, 0, 1) })?.catch?.(() => 0); } catch { /* not supported */ }
}

ON.race.push(R => { R.rig = new Rig(R); if (R.menu) return; R.air = streaks(R); R.fs = { d: 0, gear: 1, boost: 0, air: 0, tun: 0, wreck: 0, ds: new Map() }; });
ON.step.push((R, dt) => { const e = R.my; if (R.rig && e && !R.menu) R.rig.mass(e, dt, dt); });
ON.cam.push((R, C, dt) => {
  const e = R.my, s = R.fs, S = R.sound; if (!e || !s || R.menu) return; const chase = R.rig.key === 'chase' || R.rig.key === 'far', on = R.t >= 0 && !e.fin && !e.wreck, cb = R.rig.cb;
  // streaks
  const x = R.air, u = x.material.uniforms, k = calm() || !on || R.wasTv || R.inside === 2 ? 0 : (sstep(66, 98, e.v) * .20 + cb * sstep(35, 75, e.v) * .32) * (1 - .4 * (R.tunnel || 0)); s.d = (s.d + e.v * (R.simDt || dt)) % LEN; u.d.value = s.d; u.l.value = clamp(e.v * .034, .5, 4); u.k.value = k; if ((x.visible = k > .004 || (s.n = (s.n || 0) + 1) < 4)) { const g = R.tmp.grade || 0; x.position.set(e.x, e.y, e.z); x.rotation.set(-Math.atan(g), e.dir, 0, 'YXZ'); }
  // gear change: the push stops for a moment, then comes back
  if (on && e.gear > s.gear && e.v > 8 && e.spec.snd !== 'ev') { const p = .42 * clamp(1.25 - e.gear * .09, .6, 1.2); R.rig.vx += Math.sin(e.dir) * p; R.rig.vz += Math.cos(e.dir) * p; R.rig.fw -= 7; } s.gear = e.gear;
  const E = R.eng; if (E && !E.dip) { const set = E.set; E.dip = 1; E.set = (r, l, v, ...q) => { E.dip = e.sh > 0 ? .55 : Math.min(1, E.dip + .12); set(r, l * (.4 + .6 * E.dip), v * E.dip, ...q); }; }
  // events
  if (e.boost > 0 && !s.boost && on) { buzz(22, .4); R.rig.fw += calm() ? 0 : 44; } s.boost = e.boost;
  // landings and hits shake the picture, harder the harder they are; leaving a ramp gives a small jolt
  if (on) { if (!e.air && s.air > .12) { const k = clamp(.38 + s.air * .75, 0, 1.15); R.shake = Math.max(R.shake, k); R.rig.vy -= 2.2 * k; R.rig.fw -= 16 * k; } else if (e.air && !s.fly) R.shake = Math.max(R.shake, .28); if (R.rig.hit > 2) { R.shake = Math.max(R.shake, clamp(.3 + R.rig.hit * .06, 0, 1.15)); } } s.fly = e.air;
  if (s.air > .35 && !e.air && on) buzz(28, .7); s.air = e.air ? e.at || 0 : 0; if (e.wreck && !s.wreck) buzz([70, 50, 90], 1); else if (R.rig.hit > 4) buzz(clamp(Math.round(R.rig.hit * 3), 14, 45), clamp(R.rig.hit / 14, .3, 1)); s.wreck = !!e.wreck;
  // things that pass: lamp posts, tunnel mouths, gallery columns, cars
  if (S?.ok) {
    const v = on || e.fin ? e.v : 0, ins = R.inside === 2 ? .45 : 1; S.rush?.(v, cb, ins, e.air, R.tunnel || 0); if (v > 20) {
      const r = clamp(v / 90, 0, 1.1), T = R.T, a = Math.floor(e.s / 64 - .5), q = R.tmp; if (s.post !== undefined && a !== s.post && Math.abs(a - s.post) < 3) { const f = T.f[Math.floor(e.s / T.st) % T.n]; if (f === '0' || f === '2') { const side = (a & 1) * 2 - 1, gap = Math.abs(side * 10.7 - e.d); S.pass?.(-side * .7, r * r * .34 * ins * clamp(1.5 - gap / 14, .3, 1.2), 1500); } } s.post = a;
      if (q.f === '3') { const b = Math.floor(e.s / 8); if (b !== s.col) S.pass?.(.5, r * .16 * ins, 700, .05); s.col = b; } const tn = q.tun > .5 ? 1 : 0; if (tn !== s.tun) { S.pass?.(-.6, r * .8 * ins, 420, .26); S.pass?.(.6, r * .8 * ins, 380, .26); R.shake = Math.max(R.shake, .10 * r); } s.tun = tn;
      for (const L of [R.tr, R.cars]) for (const c of L) { if (c === e || c.off || c.hit || c.wreck) continue; const ds = R.ds(c.s, e.s), was = c.pw; c.pw = ds; if (was === undefined || was * ds > 0 || Math.abs(was - ds) > 40) continue; const gap = Math.abs(c.d - e.d), rel = Math.abs(v - (c.dir === -1 && L === R.tr ? -c.v : c.v)); if (gap < 8 && rel > 8) S.pass?.(clamp((e.d - c.d) / 4, -.9, .9), clamp(rel / 75, .1, 1.1) * clamp(1.25 - gap / 9, .2, 1) * .75 * ins, L === R.tr && (c.kind === 3 || c.kind === 7) ? 330 : 760, .13); }
    }
  }
});
ON.end.push(R => { const x = R.air; if (x) { x.removeFromParent(); x.geometry.dispose(); x.material.dispose(); R.air = null; } R.sound?.rush?.(0, 0, 0, 1, 0); });
