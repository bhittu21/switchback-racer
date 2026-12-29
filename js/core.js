// Shared helpers
import * as THREE from 'three';
export { THREE };
export const clamp = (v, a, b) => v < a ? a : v > b ? b : v;
export const lerp = (a, b, t) => a + (b - a) * t;
export const sstep = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
export const damp = (a, b, k, dt) => a + (b - a) * (1 - Math.exp(-k * dt));
export const wrapPi = a => { a = (a + Math.PI) % (Math.PI * 2); return a < 0 ? a + Math.PI : a - Math.PI; };
export function rng(seed) { let a = seed >>> 0; return () => { a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
export const $ = id => document.getElementById(id);

// Saved preferences (never required to play)
export const store = {
  get(k, d) { try { const v = localStorage.getItem('switchback.' + k); return v == null ? d : JSON.parse(v); } catch { return d; } },
  set(k, v) { try { localStorage.setItem('switchback.' + k, JSON.stringify(v)); } catch { /* private mode */ } }
};

// The road: a closed loop sampled every ~4 m, stored as track-space curves.
// s = metres along the road, d = metres to the LEFT of the centre line.
export class Track {
  constructor(j) {
    Object.assign(this, j); this.L = j.len; this.st = j.len / j.n; const n = j.n;
    this.h = new Float32Array(n); let prev = 0;
    for (let i = 0; i < n; i++) {
      const a = (i + 1) % n, b = (i - 1 + n) % n; let h = Math.atan2(this.x[a] - this.x[b], this.z[a] - this.z[b]);
      if (i) h = prev + wrapPi(h - prev); this.h[i] = prev = h;
    }
    this.tun = new Float32Array(n);
    for (let i = 0; i < n; i++) { let t = 0; for (let k = -3; k <= 3; k++) t += this.f[(i + k + n) % n] === '1' ? 1 / 7 : 0; this.tun[i] = this.f[i] === '3' ? 0 : t; }
    this.rampAt = j.ramps.map(u => ({ s: u * j.len, d: -4.4, w: 3.9, len: 24, h: 2.1 }));
    this.o = {};
  }
  mod(s) { s %= this.L; return s < 0 ? s + this.L : s; }
  at(s, o = {}) {
    const q = this.mod(s) / this.st, i = Math.floor(q) % this.n, t = q - Math.floor(q), k = (i + 1) % this.n, L = (a) => a[i] + (a[k] - a[i]) * t;
    o.x = L(this.x); o.y = L(this.y); o.z = L(this.z); o.b = L(this.b); o.k = L(this.k); o.tun = L(this.tun); o.f = this.f[i];
    o.h = this.h[i] + wrapPi(this.h[k] - this.h[i]) * t; o.grade = (this.y[k] - this.y[i]) / this.st; return o;
  }
  // world position of (s,d); height includes banking
  pos(s, d, o = {}) { this.at(s, o); o.x += Math.cos(o.h) * d; o.z -= Math.sin(o.h) * d; o.y -= d * Math.sin(o.b); return o; }
  ramp(s, d) {
    for (const r of this.rampAt) { let u = this.mod(s - r.s + this.L / 2) - this.L / 2; if (u >= 0 && u < r.len && Math.abs(d - r.d) < r.w) { u /= r.len; return r.h * u * u * (1.6 - .6 * u); } }
    return 0;
  }
  // project a world point on the road, searching near a previous s
  locate(x, z, s) {
    let i = Math.round(this.mod(s) / this.st) % this.n, best = 1e18, bi = i;
    for (let q = -8; q <= 8; q++) { const a = (i + q + this.n) % this.n, d = (x - this.x[a]) ** 2 + (z - this.z[a]) ** 2; if (d < best) { best = d; bi = a; } }
    const h = this.h[bi], dx = x - this.x[bi], dz = z - this.z[bi], u = dx * Math.sin(h) + dz * Math.cos(h);
    let ns = bi * this.st + u; const o = this.at(ns, this.o); const ex = x - o.x, ez = z - o.z;
    return { s: this.mod(ns + ex * Math.sin(o.h) + ez * Math.cos(o.h)), d: ex * Math.cos(o.h) - ez * Math.sin(o.h) };
  }
  maxCurve(s, dist) { let m = 0; for (let a = 0; a < dist; a += 12) m = Math.max(m, Math.abs(this.k[Math.floor(this.mod(s + a) / this.st) % this.n])); return m; }
}
