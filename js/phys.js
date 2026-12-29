// Small impulse-based rigid body solver: box bodies, corner contacts, restitution and Coulomb friction.
import { THREE, clamp, rng } from './core.js';
const V3 = THREE.Vector3, r = new V3(), rl = new V3(), v = new V3(), n = new V3(), t = new V3(), a = new V3(), b = new V3(), J = new V3(), iq = new THREE.Quaternion(), dq = new THREE.Quaternion();
export class Body {
  constructor(hx, hy, hz, m, g = 17) { this.h = new V3(hx, hy, hz); this.im = 1 / m; const k = m / 3; this.ii = new V3(1 / (k * (hy * hy + hz * hz)), 1 / (k * (hx * hx + hz * hz)), 1 / (k * (hx * hx + hy * hy))); this.p = new V3(); this.v = new V3(); this.w = new V3(); this.q = new THREE.Quaternion(); this.g = g; this.hit = 0; }
  invI(x) { iq.copy(this.q).invert(); return x.applyQuaternion(iq).multiply(this.ii).applyQuaternion(this.q); }
  // impulse j applied at offset o from the centre of mass (world axes)
  impulse(j, o) { this.v.addScaledVector(j, this.im); this.w.add(this.invI(a.crossVectors(o, j))); }
  massAt(o, d) { a.crossVectors(o, d); this.invI(a); b.crossVectors(a, o); return this.im + b.dot(d); }
  contact(o, nn, pen, e, mu) {
    v.crossVectors(this.w, o).add(this.v); const vn = v.dot(nn); if (vn < 0) { const j = -(1 + (vn < -2.5 ? e : 0)) * vn / this.massAt(o, nn); this.hit = Math.max(this.hit, -vn); J.copy(nn).multiplyScalar(j); t.copy(v).addScaledVector(nn, -vn); const vt = t.length(); if (vt > .01) { t.multiplyScalar(1 / vt); J.addScaledVector(t, -Math.min(mu * j, vt / this.massAt(o, t))); } this.impulse(J, o); } this.p.addScaledVector(nn, Math.max(pen - .01, 0) * .35);
  }
  // plane: {x,y,z,gx,gz} ground height and slope; wall: {nx,nz,c} or null, pushing inwards
  step(dt, plane, walls, e = .32, mu = .55) {
    this.hit = 0; const N = Math.max(1, Math.ceil(dt / .009)), h = dt / N; n.set(-plane.gx, 1, -plane.gz).normalize(); const nn = this._n ??= new V3(); nn.copy(n);
    for (let s = 0; s < N; s++) {
      this.v.y -= this.g * h; this.p.addScaledVector(this.v, h); dq.set(this.w.x * h / 2, this.w.y * h / 2, this.w.z * h / 2, 0).multiply(this.q); this.q.set(this.q.x + dq.x, this.q.y + dq.y, this.q.z + dq.z, this.q.w + dq.w).normalize();
      for (let c = 0; c < 8; c++) { rl.set(c & 1 ? this.h.x : -this.h.x, c & 2 ? this.h.y : -this.h.y, c & 4 ? this.h.z : -this.h.z); r.copy(rl).applyQuaternion(this.q); const x = this.p.x + r.x, z = this.p.z + r.z, pen = plane.y + plane.gx * (x - plane.x) + plane.gz * (z - plane.z) - (this.p.y + r.y); if (pen > 0) this.contact(rl.copy(r), nn, pen, e, mu); }
      if (walls && this.p.y - plane.y < 2.4) for (const q of walls) { const wn = this._w ??= new V3(), o = this._o ??= new V3(); wn.set(q.nx, 0, q.nz); o.copy(wn).applyQuaternion(iq.copy(this.q).invert()); o.set(-Math.sign(o.x) * this.h.x, -Math.sign(o.y) * this.h.y * .4, -Math.sign(o.z) * this.h.z).applyQuaternion(this.q); const d = q.c - ((this.p.x + o.x) * q.nx + (this.p.z + o.z) * q.nz); if (d > 0) this.contact(o, wn, d, .3, .3); }
      const k = Math.exp(-.25 * h); this.v.multiplyScalar(k); this.w.multiplyScalar(Math.exp(-.45 * h)); if (this.w.lengthSq() > 200) this.w.setLength(14.1);
    } return this.hit;
  }
}
const pq = {};
// ground plane and guard rails around track position s,d
export function surface(T, s, d, out, edge) {
  const o = T.pos(s, clamp(d, -9, 9), pq), sh = Math.sin(o.h), ch = Math.cos(o.h), sb = -Math.sin(o.b); out.x = o.x; out.y = o.y; out.z = o.z; out.gx = o.grade * sh + sb * ch; out.gz = o.grade * ch - sb * sh; out.hd = o.h; if (edge) { const cx = o.x - ch * clamp(d, -9, 9), cz = o.z + sh * clamp(d, -9, 9), dot = cx * ch - cz * sh; out.walls = [{ nx: -ch, nz: sh, c: -dot - edge }, { nx: ch, nz: -sh, c: dot - edge }]; } return out;
}
// ---- smashable road-works: cones and crates ------------------------------
let geo = null;
function geos() { if (geo) return geo; const c = document.createElement('canvas'); c.width = 8; c.height = 64; const g = c.getContext('2d'); g.fillStyle = '#ff5410'; g.fillRect(0, 0, 8, 64); g.fillStyle = '#f4f4f0'; g.fillRect(0, 14, 8, 11); g.fillRect(0, 34, 8, 9); const t1 = new THREE.CanvasTexture(c); t1.colorSpace = THREE.SRGBColorSpace; const d = document.createElement('canvas'); d.width = d.height = 128; const k = d.getContext('2d'); k.fillStyle = '#a5783f'; k.fillRect(0, 0, 128, 128); k.strokeStyle = '#6d4a20'; k.lineWidth = 7; k.strokeRect(5, 5, 118, 118); k.beginPath(); for (const y of [35, 64, 93]) { k.moveTo(6, y); k.lineTo(122, y); } k.moveTo(8, 120); k.lineTo(120, 8); k.stroke(); const t2 = new THREE.CanvasTexture(d); t2.colorSpace = THREE.SRGBColorSpace; const cone = new THREE.LatheGeometry([[0, .38], [.045, .38], [.17, -.31], [.27, -.32], [.27, -.38], [0, -.38]].map(p => new THREE.Vector2(...p)).reverse(), 14); { const u = cone.attributes.uv, q = cone.attributes.position; for (let i = 0; i < u.count; i++) u.setY(i, (q.getY(i) + .38) / .76); } return geo = [[cone, t1, .2, .38, .2, 3], [new THREE.BoxGeometry(.9, .9, .9), t2, .45, .45, .45, 22]]; }
export class Props {
  constructor(world, seed, lit) {
    const T = this.T = world.track, R = rng(seed + 77); this.L = []; for (let s = 420; s < T.L - 200; s += 360 + R() * 260) { const f = T.at(s, {}).f; if (f !== '0' || T.rampAt.some(r => Math.abs(T.mod(s - r.s + T.L / 2) - T.L / 2) < 70)) continue; const k = R() < .62 ? 0 : 1, sd = R() < .7 ? -1 : 1; if (k === 0) for (let i = 0; i < 6; i++) this.L.push({ k, s: s + i * 3.6, d: sd * (8.1 - i * .34) }); else for (let i = 0; i < 5; i++) this.L.push({ k, s: s + (i > 2 ? .5 : (i % 3) * 1.02), d: sd * 7.9, up: i > 2 ? 1 : 0, y: R() * .5 }); }
    this.m = geos().map(([g, t], k) => { const x = new THREE.InstancedMesh(g, lit(new THREE.MeshStandardMaterial({ map: t, roughness: .7 }), { key: 'prop' }), Math.max(1, this.L.filter(p => p.k === k).length)); x.frustumCulled = false; x.castShadow = x.receiveShadow = true; world.scene.add(x); return x; }); this.sf = {}; this.M = new THREE.Matrix4(); this.one = new V3(1, 1, 1); this.zero = new THREE.Matrix4().makeScale(0, 0, 0); for (const p of this.L) this.reset(p); this.dirty = true;
  }
  reset(p) { const G = geos()[p.k], o = this.T.pos(p.s, p.d, {}); p.b = null; p.t = 0; p.x = o.x; p.z = o.z; p.y0 = o.y + G[3] + (p.up ? .92 : 0); p.q ??= new THREE.Quaternion().setFromEuler(new THREE.Euler(0, o.h + (p.y || 0) * .4, 0)); }
  launch(p, vx, vz, dx, dz, k = 1) { const [, , x, y, z, m] = geos()[p.k], b = p.b = new Body(x, y, z, m, 16), sp = Math.hypot(vx, vz); b.p.set(p.x, p.y0, p.z); b.q.copy(p.q); const j = new V3(vx * (.85 + Math.random() * .4), sp * (.10 + Math.random() * .13), vz * (.85 + Math.random() * .4)).multiplyScalar(m * k), o = new V3(dx * .5 + (Math.random() - .5) * x, -y * .55, dz * .5 + (Math.random() - .5) * z); b.impulse(j, o); if (b.w.length() > 13) b.w.setLength(13); p.t = 0; }
  update(dt, cars, cam, onHit) {
    let mv = this.dirty; for (const p of this.L) { if (!p.b) { for (const c of cars) { if (c.wreck || c.v < 3) continue; const dx = p.x - c.x, dz = p.z - c.z; if (dx * dx + dz * dz > 8.5 || c.y > p.y0 + .6) continue; const s = Math.sin(c.yaw), k = Math.cos(c.yaw), f = dx * s + dz * k, l = dx * k - dz * s; if (Math.abs(f) < 2.65 && Math.abs(l) < 1.02 + .3 * p.k) { const vx = Math.sin(c.dir) * c.v, vz = Math.cos(c.dir) * c.v; this.launch(p, vx + k * l * 4, vz - s * l * 4, -s, -k); if (c.own) onHit?.(p); for (const u of this.L) if (u !== p && !u.b && u.k === 1 && p.k === 1 && Math.abs(u.x - p.x) + Math.abs(u.z - p.z) < 2.2) this.launch(u, vx * .7, vz * .7, -s, -k); break; } } if (p.b) mv = true; else continue; }
      mv = true; p.t += dt; const b = p.b; if (p.t > 11) { this.reset(p); continue; } if (p.t < 5.5) { const q = this.T.locate(b.p.x, b.p.z, p.ls ?? p.s); p.ls = q.s; b.step(dt, surface(this.T, q.s, q.d, this.sf, 9.6), this.sf.walls, .42, .5); } }
    if (!mv) return; this.dirty = this.L.some(p => p.b); const c = [0, 0]; for (const p of this.L) { const i = c[p.k]++; if (p.b && p.t > 7) this.M.copy(this.zero); else this.M.compose(p.b ? p.b.p : v.set(p.x, p.y0, p.z), p.b ? p.b.q : p.q, this.one); this.m[p.k].setMatrixAt(i, this.M); } this.m.forEach((m, k) => { m.count = c[k]; m.instanceMatrix.needsUpdate = true; });
  }
}
