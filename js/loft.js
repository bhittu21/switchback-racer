// Lofted geometry: cross-sections swept along stations. Fits real parts (recessed lamp panels, diffuser, wing, skirts, splitter, floor) to the
// measured skin of each car and merges them into the car's own meshes, so nothing extra is drawn.
import { THREE } from './core.js';
import { ON } from './plug.js';
const { min, max, abs, hypot, atan2, sin, cos, floor, PI } = Math, mix = (a, b, t) => a + (b - a) * t, step = (a, b, x) => { x = min(1, max(0, (x - a) / (b - a))); return x * x * (3 - 2 * x); };
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], unit = a => { const l = hypot(...a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
const range = (a, b, n) => Array.from({ length: n + 1 }, (_, i) => mix(a, b, i / n));

// ------- the loft tool ---------------------------------------------------
// One bag of triangles per car mesh; p position, n normal, c colour + occlusion, m roughness + metalness, i index
const bag = () => ({ p: [], n: [], c: [], m: [], i: [] });
// rings: sections [[x,y,z]...] of equal length, joined in order. closed: each section is a loop. caps: fill the first and last section.
// Faces turn outward by themselves (away from `out`: a point, or a function giving the wanted direction); without it, by enclosed volume.
// Corners sharper than `crease` (cosine) stay sharp, the rest is smooth; equal corners are welded. col, ao, mr: value or (point, normal, ring, j) => value.
export function loft(o, rings, { closed = true, caps = closed, out, crease = .72, col = [.02, .02, .022], ao = 1, mr = [.45, 0], mirror = false } = {}) {
  const V = [], m = rings[0].length, F = []; rings.forEach((r, i) => r.forEach((p, j) => V.push([p, i, j]))); const id = (i, j) => i * m + j % m;
  for (let i = 0; i + 1 < rings.length; i++) for (let j = 0; j < (closed ? m : m - 1); j++) { const a = id(i, j), b = id(i, j + 1), c = id(i + 1, j + 1), d = id(i + 1, j), l = (p, q) => hypot(V[p][0][0] - V[q][0][0], V[p][0][1] - V[q][0][1], V[p][0][2] - V[q][0][2]); if (l(a, c) <= l(b, d)) F.push([a, b, c], [a, c, d]); else F.push([a, b, d], [b, c, d]); }
  if (caps) for (const [i, s] of [[0, 1], [rings.length - 1, 0]]) { const k = V.length, r = rings[i]; V.push([[0, 1, 2].map(c => r.reduce((t, p) => t + p[c], 0) / m), i, -1]); for (let j = 0; j < m; j++) F.push(s ? [k, id(i, j + 1), id(i, j)] : [k, id(i, j), id(i, j + 1)]); }
  // face normals (length = area), then which way is out
  const N = F.map(([a, b, c]) => { const A = V[a][0], B = V[b][0], C = V[c][0]; return cross([B[0] - A[0], B[1] - A[1], B[2] - A[2]], [C[0] - A[0], C[1] - A[1], C[2] - A[2]]); }); let vol = 0;
  F.forEach(([a], k) => { const A = V[a][0]; vol += dot(N[k], typeof out === 'function' ? out(A) : out ? [A[0] - out[0], A[1] - out[1], A[2] - out[2]] : A); }); const flip = vol < 0; if (flip) for (const n of N) { n[0] *= -1; n[1] *= -1; n[2] *= -1; }
  const at = new Map(), ids = new Map(), K = V.map(([p]) => { const k = (Math.round(p[0] * 5e3) + 3e4) * 6e4 * 6e4 + (Math.round(p[1] * 5e3) + 3e4) * 6e4 + Math.round(p[2] * 5e3) + 3e4; let q = ids.get(k); if (q === undefined) ids.set(k, q = ids.size); return q; }), U = N.map(unit);
  F.forEach((f, k) => { if (hypot(...N[k]) < 1e-9) return; for (const v of f) { let l = at.get(K[v]); if (!l) at.set(K[v], l = []); l.push(k); } });
  const get = (q, ...a) => typeof q === 'function' ? q(...a) : q;
  for (const s of mirror ? [1, -1] : [1]) { const seen = new Map(); F.forEach((f, k) => { if (hypot(...N[k]) < 1e-9) return; const t = f.map(v => {
    let n = [0, 0, 0]; for (const g of at.get(K[v])) if (dot(U[g], U[k]) > crease) { n[0] += N[g][0]; n[1] += N[g][1]; n[2] += N[g][2]; } n = unit(n); const [p, i, j] = V[v], c = get(col, p, n, i, j), w = get(ao, p, n, i, j), r = get(mr, p, n, i, j), h = ((((K[v] * 101 + Math.round(n[0] * 50) + 50) * 101 + Math.round(n[1] * 50) + 50) * 101 + Math.round(n[2] * 50) + 50) * 64 + Math.round(w * 63)) * 64 + Math.round((c[0] + r[0]) * 31); let q = seen.get(h);
    if (q === undefined) { seen.set(h, q = o.p.length / 3); o.p.push(p[0] * s, p[1], p[2]); o.n.push(n[0] * s, n[1], n[2]); o.c.push(c[0], c[1], c[2], w); o.m.push(r[0], r[1]); } return q; }); if (flip !== (s < 0)) t.reverse(); o.i.push(...t); }); }
}
const PROBE = [[.5, .5, 0], [0, .5, .5], [.5, 0, .5], [.34, .33, .33], [.75, .25, 0], [.25, .75, 0], [0, .75, .25], [0, .25, .75], [.75, 0, .25], [.25, 0, .75]];
// Cut a car mesh where f(x,y,z) < 0 (f grows about one per metre), then add a bag of triangles. All attributes are kept and interpolated.
function edit(g, f, b, zone, fine = .06) {
  const names = g ? Object.keys(g.attributes) : []; if (g && !g.index) g.setIndex([...Array(g.attributes.position.count).keys()]);
  if (!g) { g = new THREE.BufferGeometry(); for (const [k, s] of [['position', 3], ['normal', 3], ['color', 4], ['aMR', 2]]) { g.setAttribute(k, new THREE.BufferAttribute(new Float32Array(0), s)); names.push(k); } g.setIndex([]); }
  const P = g.attributes.position.array, I = g.index.array, n0 = P.length / 3, extra = Object.fromEntries(names.map(k => [k, []])), out = [], X = extra.position; let n = n0; const co = (v, c) => v < n0 ? P[v * 3 + c] : X[(v - n0) * 3 + c], fv = new Map(), F = v => { let q = fv.get(v); if (q === undefined) fv.set(v, q = f(co(v, 0), co(v, 1), co(v, 2))); return q; };
  const between = (a, b, t) => { for (const k of names) { const A = g.attributes[k], s = A.itemSize, e = extra[k], r = (v, c) => v < n0 ? A.array[v * s + c] : e[(v - n0) * s + c]; const w = []; for (let c = 0; c < s; c++) w.push(mix(r(a, c), r(b, c), t)); if (k === 'normal') { const u = unit(w); e.push(...u); } else e.push(...w); } return n++; }, mids = new Map(), mid = (a, b) => { const k = a < b ? a * 4e6 + b : b * 4e6 + a; let q = mids.get(k); if (q === undefined) mids.set(k, q = between(a, b, .5)); return q; };
  const probe = (a, b, c, s) => { for (const [x, y, z] of PROBE) if (s * f(co(a, 0) * x + co(b, 0) * y + co(c, 0) * z, co(a, 1) * x + co(b, 1) * y + co(c, 1) * z, co(a, 2) * x + co(b, 2) * y + co(c, 2) * z) < 0) return false; return true; }; // same side all over?
  const tri = (a, b, c, d) => { const A = F(a), B = F(b), C = F(c), l = (p, q) => hypot(co(p, 0) - co(q, 0), co(p, 1) - co(q, 1), co(p, 2) - co(q, 2)), x = l(a, b), y = l(b, c), z = l(c, a), L = max(x, y, z), lo = min(A, B, C), hi = max(A, B, C); if (lo > L * 1.2 || lo >= 0 && (L < fine || probe(a, b, c, 1))) { out.push(a, b, c); return; } if (hi < -L * 1.2 || hi <= 0 && (L < fine || probe(a, b, c, -1))) return;
    if (L > fine && d < 9) { if (x === L) { const m = mid(a, b); tri(a, m, c, d + 1); tri(m, b, c, d + 1); } else if (y === L) { const m = mid(b, c); tri(a, b, m, d + 1); tri(a, m, c, d + 1); } else { const m = mid(c, a); tri(a, b, m, d + 1); tri(m, b, c, d + 1); } return; }
    if (lo >= 0) { out.push(a, b, c); return; } const v = [[a, A], [b, B], [c, C]], q = []; for (let i = 0; i < 3; i++) { const [p, s] = v[i], [r, t] = v[(i + 1) % 3]; if (s >= 0) q.push(p); if (s >= 0 !== t >= 0) q.push(between(p, r, s / (s - t))); } for (let i = 2; i < q.length; i++) out.push(q[0], q[i - 1], q[i]); };
  for (let i = 0; i < I.length; i += 3) { const a = I[i], b = I[i + 1], c = I[i + 2]; if (!f || !(zone(P[a * 3 + 2]) || zone(P[b * 3 + 2]) || zone(P[c * 3 + 2]))) out.push(a, b, c); else tri(a, b, c, 0); }
  const add = b ? { position: b.p, normal: b.n, color: b.c, aMR: b.m } : {}, m = b ? b.p.length / 3 : 0; if (b) for (const i of b.i) out.push(i + n);
  for (const k of names) { const A = g.attributes[k], s = A.itemSize, r = new A.array.constructor((n + m) * s); r.set(A.array); r.set(extra[k], n0 * s); if (add[k]) r.set(add[k], n * s); g.setAttribute(k, new THREE.BufferAttribute(r, s, A.normalized)); }
  g.setIndex(new THREE.BufferAttribute(n + m > 65535 ? new Uint32Array(out) : new Uint16Array(out), 1)); g.boundingBox = g.boundingSphere = null; return g;
}

// ------- measuring the car ----------------------------------------------
// The skin of one end of the car, seen from its axle outward: radius by angle (1 degree) and height (2 cm). u = metres sideways on a flat bumper.
class Shell {
  constructor(geos, zc, dir, D) {
    const W = 201, H = 64, A = 100; let d = new Float32Array(W * H); this.zc = zc; this.dir = dir; this.D = D; const w3 = [0, 0, 0], u3 = [0, 0, 0], y3 = [0, 0, 0];
    for (const g of geos) { if (!g) continue; const P = g.attributes.position.array, I = g.index.array; for (let i = 0; i < I.length; i += 3) { const v0 = I[i] * 3, v1 = I[i + 1] * 3, v2 = I[i + 2] * 3; if ((P[v0 + 2] - zc) * dir < -.2 || (P[v1 + 2] - zc) * dir < -.2 || (P[v2 + 2] - zc) * dir < -.2) continue; for (let k = 0; k < 3; k++) { const v = k ? k > 1 ? v2 : v1 : v0, x = P[v], z = (P[v + 2] - zc) * dir; w3[k] = Math.sqrt(x * x + z * z); u3[k] = atan2(x, z) * 180 / PI + A; y3[k] = P[v + 1] / .02; } if (w3[0] < .4 && w3[1] < .4 && w3[2] < .4) continue;
      const x0 = u3[0], x1 = u3[1], x2 = u3[2], a0 = y3[0], a1 = y3[1], a2 = y3[2], q = (x1 - x0) * (a2 - a0) - (x2 - x0) * (a1 - a0); if (abs(q) < 1e-6) continue;
      for (let v = max(0, Math.ceil(min(a0, a1, a2))), ve = min(H - 1, floor(max(a0, a1, a2))); v <= ve; v++) for (let u = max(0, Math.ceil(min(x0, x1, x2))), ue = min(W - 1, floor(max(x0, x1, x2))); u <= ue; u++) { const s = ((u - x0) * (a2 - a0) - (x2 - x0) * (v - a0)) / q, t = ((x1 - x0) * (v - a0) - (u - x0) * (a1 - a0)) / q; if (s < -1e-3 || t < -1e-3 || s + t > 1.001) continue; const r = w3[0] + s * (w3[1] - w3[0]) + t * (w3[2] - w3[0]); if (r > d[v * W + u]) d[v * W + u] = r; } } }
    // both sides alike; drop deep holes; fill gaps from the nearest row, then sideways; bridge panel gaps; smooth
    for (let v = 0; v < H; v++) for (let u = 0; u < A; u++) { const r = max(d[v * W + u], d[v * W + W - 1 - u]); d[v * W + u] = d[v * W + W - 1 - u] = r; }
    for (let u = 0; u < W; u++) { let t = 0; for (let v = 0; v < 45; v++) t = max(t, d[v * W + u]); for (let v = 0; v < H; v++) if (d[v * W + u] < t * .8) d[v * W + u] = 0; for (let v = 1; v < H; v++) if (!d[v * W + u]) d[v * W + u] = d[(v - 1) * W + u]; for (let v = H - 2; v >= 0; v--) if (!d[v * W + u]) d[v * W + u] = d[(v + 1) * W + u]; }
    const pass = (kind, n) => { for (const st of [1, W]) { const e = new Float32Array(W * H), m = st === 1 ? W : H; for (let v = 0; v < H; v++) for (let u = 0; u < W; u++) { const k = v * W + u, i = st === 1 ? u : v; let s = kind < 2 ? d[k] : 0; for (let j = -n; j <= n; j++) { const x = d[k + (min(m - 1, max(0, i + j)) - i) * st]; if (kind === 0) { if (x > s) s = x; } else if (kind === 1) { if (x < s) s = x; } else s += x / (2 * n + 1); } e[k] = s; } d = e; } };
    pass(0, 2); pass(1, 2); pass(2, 1); pass(2, 1); this.d = d; this.W = W; this.H = H; this.A = A;
  }
  r(th, y) { const u = min(this.W - 1.001, max(0, th * 180 / PI + this.A)), v = min(this.H - 1.001, max(0, y / .02)), i = floor(u), j = floor(v), a = u - i, b = v - j, d = this.d, k = j * this.W + i; return mix(mix(d[k], d[k + 1], a), mix(d[k + this.W], d[k + this.W + 1], a), b); }
  th(u) { return atan2(u, this.D); }
  raw(u, y) { const t = this.th(u), r = this.r(t, y); return [sin(t) * r, y, this.zc + this.dir * cos(t) * r]; }
  nor(u, y) { const e = .03, a = this.raw(u + e, y), b = this.raw(u - e, y), c = this.raw(u, y + e), d = this.raw(u, y - e), n = unit(cross([a[0] - b[0], a[1] - b[1], a[2] - b[2]], [c[0] - d[0], c[1] - d[1], c[2] - d[2]])); return n[2] * this.dir + n[0] * u * .5 < 0 ? n.map(v => -v) : n; }
  pt(u, y, h = 0) { const p = this.raw(u, y), n = this.nor(u, y); return [p[0] + n[0] * h, p[1] + n[1] * h, p[2] + n[2] * h]; }
  hz(u, y, h, Y = y) { const p = this.raw(u, y), n = this.nor(u, y), l = hypot(n[0], n[2]) || 1; return [p[0] + n[0] / l * h, Y, p[2] + n[2] / l * h]; } // sideways only, at height Y
  uv(x, y, z) { const w = (z - this.zc) * this.dir; return w < .05 ? null : [x / w * this.D, y, this.r(atan2(x, w), y) - hypot(x, w)]; } // u, y, depth below the skin
}

// ------- parts -----------------------------------------------------------
const BLK = { col: [.010, .010, .012], mr: [.22, 0] }, SAT = { col: [.022, .022, .024], mr: [.5, 0] }, DARK = { col: [.006, .006, .007], mr: [.9, 0] }, TRAY = { col: [.009, .009, .010], mr: [.72, 0] }, CHR = [.42, .41, .40], WHITE = [1, 1, 1];
// A panel let into the skin: rounded frame, walls, and a floor `deep` below. yT, yB: top and bottom edge by u (u in ua..ub; mirrored when ua > 0). Adds its hole to P.cuts.
function recess(P, S, { yT, yB, ua, ub, n = 16, deep = .045, w = .011, lift = .007, frame = BLK, floor = DARK, paint = false, k = 2 }) {
  const mir = ua > 0, us = range(mir ? ua : -ub, ub, P.hi ? n : max(3, n >> 2)), T = u => yT(abs(u)), B = u => yB(abs(u)), line = d => { const L = us.map((u, i) => { const e = i === 0 ? d : i === us.length - 1 ? -d : 0, U = u + e; return [U, T(U) - d, B(U) + d]; }); return L; }, ring = (d, h) => { const L = line(d); return [...L.map(([u, t]) => S.pt(u, t, h)), ...L.slice().reverse().map(([u, , b]) => S.pt(u, b, h))]; }, out = () => [0, 0, S.dir];
  loft(paint ? P.paint : P.trim, (P.hi ? [[-w, -.004], [-w, lift * .6], [-w * .6, lift], [w * .3, lift], [w, lift * .2], [w * 1.2, -.012]] : [[-w, -.004], [-w * .6, lift], [w, 0]]).map(a => ring(...a)), { closed: true, caps: false, out, crease: .5, ...frame, ...(P.hi ? {} : { mr: [.5, 0] }), ...(paint ? { col: WHITE, mr: [.3, 1] } : {}) });
  const rows = P.hi ? k : 1, L = line(w * 1.2); loft(P.trim, [ring(w, 0), ring(w * 1.2, -deep)], { closed: true, caps: false, out: p => { const u = S.uv(...p); return u ? [-p[0] * .2, (T(u[0]) + B(u[0])) / 2 - p[1], 0] : [0, 0, 1]; }, ...floor, ao: (p, q, i) => i ? .25 : .6 });
  loft(P.trim, range(0, 1, rows).map(t => L.map(([u, a, b]) => S.pt(u, mix(b, a, t), -deep))), { closed: false, out, ...floor, ao: p => { const u = S.uv(...p); return u ? mix(.5, .16, min(1, max(0, (p[1] - B(u[0])) / (T(u[0]) - B(u[0]))))) : .3; } });
  const c = w * .35; P.cuts.push((u, y, d) => { const a = abs(u); return max(y - T(a) - c, B(a) - c - y, a - ub - c, mir ? ua - c - a : -9, d - deep - .04); });
}
// A bar lying on the skin along a path of [u, y]; w half width, from height h0 up to h1
function bar(o, S, path, w, h0, h1, opt = {}) {
  const r = path.map(([u, y, k = 1], i) => { const a = path[max(0, i - 1)], b = path[min(path.length - 1, i + 1)], l = hypot(b[0] - a[0], b[1] - a[1]) || 1, px = -(b[1] - a[1]) / l * w * k, py = (b[0] - a[0]) / l * w * k, c = (h1 - h0) * .25; return [[-1, h0], [-1, h1 - c], [-.6, h1], [.6, h1], [1, h1 - c], [1, h0]].map(([s, h]) => S.pt(u + px * s, y + py * s, h)); });
  loft(o, r, { closed: true, caps: true, crease: .6, ...opt });
}
const both = (P, S, path, ...a) => { const o = a.pop(); bar(o.to || P.lampR, S, path, ...a, { mirror: true, ...o }); };
// Tail pipe: a hollow tube with a rolled edge
function pipe(P, x, y, z, r, { sx = 1, len = .16, col = CHR, seg = P.hi ? 20 : 8 } = {}) {
  loft(P.trim, (P.hi ? [[len, r], [.004, r], [0, r * .97], [.002, r * .9], [.012, r * .86], [len * .8, r * .82]] : [[len, r], [0, r], [.01, r * .85], [len * .7, r * .8]]).map(([d, q]) => range(0, 2 * PI, seg).slice(0, -1).map(a => [x + cos(a) * q * sx, y + sin(a) * q, z + d])), { caps: false, out: p => [p[0] - x, p[1] - y, 0], mirror: true, crease: .5, col: (p, n, i) => i > (P.hi ? 4 : 2) ? [.01, .01, .01] : col, mr: (p, n, i) => i > (P.hi ? 4 : 2) ? [.8, 0] : [.24, 1], ao: (p, n, i) => i > (P.hi ? 4 : 2) ? .15 : i ? .95 : .6 });
  loft(P.trim, [range(0, 2 * PI, seg).slice(0, -1).map(a => [x + cos(a) * r * .84 * sx, y + sin(a) * r * .84, z + len * .7]), range(0, 2 * PI, seg).slice(0, -1).map(() => [x, y, z + len * .7])], { caps: false, out: () => [0, 0, -1], mirror: true, ...DARK, ao: .1 });
}
// Rear end below the bumper: the skin is cut along yC(u); then edge lip, dark back wall, upright fins, tray blade. wd half width of the diffuser, yb tray height.
function diffuser(P, S, { yC, ue, wd, yb, fins, sp, deep = .17, ry, lip = BLK, lipPaint = false, tip = .012, ftip = -.015, tray = TRAY }) {
  const Y = u => yC(abs(u)), us = [...range(-ue, -wd, P.hi ? 7 : 2), ...range(-wd, wd, P.hi ? 20 : 4).slice(1, -1), ...range(wd, ue, P.hi ? 7 : 2)], zi = sp.rz - sp.R * .92; P.cuts.push((u, y, d, x, z) => max(y - Y(abs(u)), z - sp.rz + sp.R * .6));
  // rolled bumper edge with thickness, and a ceiling so nobody looks into the hollow body
  const low = u => { const y = Y(u); return [S.pt(u, y + .026, .001), S.pt(u, y + .02, .007), S.pt(u, y + .004, .008), S.hz(u, ry ?? y + .01, .002, y - .008), S.hz(u, ry ?? y + .01, -.03, y - .008)]; }; loft(lipPaint ? P.paint : P.trim, us.map(low), { closed: false, out: () => [0, -.2, -1], crease: .4, ...(lipPaint ? { col: WHITE, mr: [.3, 1] } : lip), ao: (p, n, i, j) => j > 3 ? .4 : .9 });
  loft(P.trim, us.map(u => { const a = S.hz(u, ry ?? Y(u) + .01, -.03, Y(u) - .008), x = a[0] * .97; return [a, [x, a[1] + .01, max(a[2], zi + .02)]]; }), { closed: false, out: () => [0, -1, 0], ...DARK, ao: .12 });
  const inside = us.filter(u => abs(u) <= wd + 1e-6), wall = inside.map(u => { const q = S.hz(u, ry ?? Y(u) + .01, -deep, yb), y = Y(u) - .004; return [[q[0], yb, q[2] + .05], [q[0], mix(yb, y, .5), q[2]], [q[0], y, q[2] - .02]]; });
  loft(P.trim, wall, { closed: false, out: () => [0, 0, -1], ...DARK, ao: (p, n, i, j) => [.35, .28, .1][j] });
  const tu = [...(P.hi ? [-wd - .035] : []), ...inside, ...(P.hi ? [wd + .035] : [])]; loft(P.trim, tu.map((u, i) => { const e = i === 0 || i === tu.length - 1 ? -.02 : 0, f = h => S.hz(u, ry ?? Y(wd) + .01, h + e, 0), s = (h, y) => { const p = f(h); p[1] = y; return p; }; return P.hi ? [s(-deep - .06, yb), s(tip - .012, yb), s(tip, yb + .008), s(tip + .002, yb + .026), s(tip - .008, yb + .03), s(tip - .022, yb + .014), s(-deep - .06, yb + .014)] : [s(-deep - .06, yb), s(tip, yb), s(tip, yb + .026), s(-deep - .06, yb + .014)]; }), { ...tray, crease: .8, ao: (p, n) => n[1] > .5 ? .55 : n[1] < -.5 ? .3 : .9 });
  for (const u of fins) for (const s of u ? [1, -1] : [1]) { const c = u * s, end = u === wd, y1 = Y(c) - .006, ref = ry ?? Y(c) + .01, z = h => S.hz(c, ref, h)[2], X = S.hz(c, ref, 0)[0], t = end ? .009 : .005, e = end ? tip - .004 : ftip, sec = x => [[x, yb + .012, z(-deep)], [x, yb + .012, z(e)], [x, yb + .045, z(e - (end ? .004 : .02))], [x, y1, z(end ? .004 : -.06)], [x, y1, z(-deep)]]; loft(P.trim, [sec(X - t), sec(X + t)], { ...TRAY, crease: .8, ao: p => mix(.25, .9, step(z(-deep), z(e), p[2])) }); }
}
// Blade along the sills between the wheels
function skirt(P, side, sp, { yb = .10, w = .035, h = .07, up = .03, mat = SAT, a = sp.rz + sp.R + .05, b = sp.fz - sp.Rf - .06 }) {
  const n = P.hi ? 14 : 3, zs = range(a, b, n), X = zs.map(z => { let m = 0; for (let y = yb; y < yb + h + .03; y += .02) for (const e of [-.06, 0, .06]) m = max(m, side(z + e, y)); return m; }), s = X.map((x, i) => (X[max(0, i - 1)] + x * 2 + X[min(n, i + 1)]) / 4);
  loft(P.trim, zs.map((z, i) => { const t = i / n, x = max(s[i], X[i] - .01), e = w * (1.25 - .75 * t) * (i === 0 || i === n ? .55 : 1), k = up * (1 - step(0, .16, t)); return P.hi ? [[x - .12, yb, z], [x + e - .008, yb, z], [x + e, yb + .006 + k * .5, z], [x + e, yb + .018 + k, z], [x + e - .006, yb + .022 + k, z], [x + .004, yb + .03, z], [x - .006, yb + h, z], [x - .12, yb + h, z]] : [[x - .1, yb, z], [x + e, yb, z], [x + e, yb + .02 + k, z], [x - .01, yb + h, z]]; }), { ...mat, mirror: true, crease: .75, ao: (p, q) => q[1] < -.5 ? .25 : .9 });
}
// Blade under the nose
function splitter(P, S, { yb, ue, out: o = .045, ref = yb + .06, back = .2, t = .014, mat = SAT, ends = .05 }) {
  const us = range(-ue, ue, P.hi ? 26 : 6); loft(P.trim, us.map(u => { const k = abs(u) / ue, e = o * (1 - .35 * k), r = ends * step(.86, 1, k), s = (h, y) => S.hz(u, ref, h, y); return P.hi ? [s(-back, yb), s(e - .008, yb), s(e, yb + .005), s(e, yb + t + r), s(e - .006, yb + t + .003 + r), s(e - .014, yb + t), s(-back, yb + t)] : [s(-back, yb), s(e, yb), s(e, yb + t + r), s(-back, yb + t)]; }), { ...mat, crease: .8, ao: (p, n) => n[1] < -.5 ? .25 : .9 });
}
// Dark floor between the wheels, nose to tail, so no daylight shows through an open body
function underbody(P, sp, y, z0, z1) {
  const w = sp.x - .19; loft(P.trim, [[z0, w * .95, y + .05], [sp.rz - sp.R, w, y + .01], [sp.rz + sp.R + .04, w, y], [sp.rz + sp.R + .06, sp.x - .04, y], [sp.fz - sp.Rf - .08, sp.x - .04, y], [sp.fz - sp.Rf - .06, w, y], [sp.fz + sp.Rf, w, y + .01], [z1, w * .8, y + .04]].map(([z, x, h]) => [[-x, h, z], [x, h, z], [x, h + .02, z], [-x, h + .02, z]]), { ...DARK, ao: .12 });
}
// Wing: aerofoil swept across the car, with end plates and swan-neck stays reaching down to foot(x) = [y, z]
function wing(P, { w, y, z, c = .30, tilt = .16, sweep = .05, drop = .02, foot, sx = .38, mat = BLK }) {
  const prof = P.hi ? [[0, 0], [.02, .035], [.12, .075], [.35, .095], [.7, .06], [1, .008], [1, -.004], [.6, .0], [.25, -.022], [.05, -.018]] : [[0, 0], [.2, .085], [1, 0], [.3, -.02]], C0 = cos(tilt), S0 = sin(tilt);
  const at = (x, a, b) => { const k = abs(x) / w; return [x, y - drop * k * k + (a * S0 + b * C0) * c, z + sweep * k * k - (a * C0 - b * S0) * c]; };
  loft(P.trim, range(-w, w, P.hi ? 16 : 2).map(x => prof.map(([a, b]) => at(x, a, b))), { ...mat, crease: .55, ao: (p, n) => n[1] < -.3 ? .6 : 1 });
  loft(P.trim, [w - .004, w + .006].map(x => [[-.12, .10], [-.04, .16], [1.04, .24], [1.10, .20], [1.10, -.16], [1.0, -.22], [.1, -.12], [-.1, -.04]].map(([a, b]) => at(x, a, b)).map(p => [x, p[1], p[2]])), { ...mat, mirror: true, crease: .8 });
  const [fy, fz] = foot(sx), top = at(sx, .35, .09), q = P.hi ? 10 : 5, path = range(0, 1, q).map(t => [mix(fz, top[2] + .02, t * t), fy - .04 + (top[1] + .03 - fy + .04) * sin(min(1, t * 1.25) * PI / 2) - .035 * step(.8, 1, t)]); // [z, y] over the top edge
  loft(P.trim, path.map(([Z, Y], i) => { const a = path[max(0, i - 1)], b = path[min(q, i + 1)], l = hypot(b[0] - a[0], b[1] - a[1]) || 1, w2 = mix(.05, .022, i / q), nz = (b[1] - a[1]) / l * w2, ny = -(b[0] - a[0]) / l * w2; return [[sx - .006, Y + ny, Z + nz], [sx + .006, Y + ny, Z + nz], [sx + .006, Y - ny, Z - nz], [sx - .006, Y - ny, Z - nz]]; }), { ...mat, mirror: true, crease: .7 });
}
// Raised lip along the tail edge: section points [out, up] on the skin at height y(u)
function ducktail(P, S, { y, ue, sec, paint = true, mat = BLK }) {
  const us = range(-ue, ue, P.hi ? 24 : 4); loft(paint ? P.paint : P.trim, us.map(u => { const k = 1 - step(.8, 1, abs(u) / ue) * .8, Y = y(abs(u)); return sec.map(([h, v]) => S.hz(u, Y, h > 0 ? h * k : h, Y + (v > 0 ? v * k : v))); }), { crease: .7, ...(paint ? { col: WHITE, mr: [.3, 1] } : mat), ao: (p, n) => n[1] < -.3 ? .55 : 1 });
}
// Number plate holder, no text: a pale plate in a dark tray
const plate = (P, S, y, w = .17, h = .045) => { recess(P, S, { yT: () => y + h + .02, yB: () => y - h - .02, ua: 0, ub: w + .025, n: 8, deep: .02 }); const o = P.trim, z = S.pt(0, y, -.012)[2], n = S.nor(0, y), s = n[1] / (abs(n[2]) || 1); loft(o, [[-w, 0], [-w + .006, -.004], [w - .006, -.004], [w, 0]].map(([x, d]) => [[x, y - h, z + d + s * h], [x, y + h, z + d - s * h]]), { closed: false, out: () => [0, 0, -1], col: [.55, .55, .52], mr: [.45, 0], ao: .85 }); };

// A smooth skin-coloured patch over a marking we do not want (also cuts the marking away)
const patch = (P, S, ua, ub, ya, yb) => { P.cuts.push((u, y, d) => max(ua + .004 - u, u - ub + .004, ya + .004 - y, y - yb + .004, d - .05)); loft(P.paint, range(0, 1, P.hi ? 4 : 1).map(t => range(ua, ub, P.hi ? 6 : 2).map(u => S.pt(u, mix(ya, yb, t), .001))), { closed: false, out: () => [0, 0, S.dir], col: WHITE, mr: [.3, 1] }); };

// Drop small parts (lettering of the original artwork) that lie fully inside a box
const drop = (g, x0, x1, y0, y1, z0, z1) => { if (!g) return; const P = g.attributes.position.array, I = g.index.array, q = [], inn = i => { const x = P[i * 3], y = P[i * 3 + 1], z = P[i * 3 + 2]; return x > x0 && x < x1 && y > y0 && y < y1 && z > z0 && z < z1; }; for (let i = 0; i < I.length; i += 3) if (!(inn(I[i]) && inn(I[i + 1]) && inn(I[i + 2]))) q.push(I[i], I[i + 1], I[i + 2]); g.setIndex(new THREE.BufferAttribute(new I.constructor(q), 1)); };

// ------- the six cars ----------------------------------------------------
const SPEC = {
  kestrel(P, R, F, side, sp) {
    recess(P, R, { yT: u => .745 - .015 * u, yB: u => .655 - .10 * step(.42, .80, u), ua: 0, ub: 1.12, n: 30 });
    bar(P.lampR, R, range(-1.07, 1.07, P.hi ? 30 : 6).map(u => [u, .714 - .015 * abs(u)]), .0085, -.045, -.004);
    both(P, R, [[1.06, .655], [.93, .617], [.78, .622], [.64, .668]], .011, -.045, -.006, {});
    if (P.hi) bar(P.trim, R, range(-.58, .58, 12).map(u => [u, .688]), .005, -.045, -.022, SAT);
    plate(P, R, .47);
    diffuser(P, R, { yC: u => .325 - .085 * step(.68, .84, u), ue: 1.55, wd: .74, yb: .135, fins: [0, .17, .34, .74], sp }); pipe(P, .56, .225, sp.z0 + .03, .052, { sx: 1.25 });
    ducktail(P, R, { y: () => .872, ue: .95, sec: [[-.05, .015], [0, .012], [.035, .034], [.042, .030], [.012, -.018], [-.03, -.03]] });
    splitter(P, F, { yb: .10, ue: 1.1 }); skirt(P, side, sp, { yb: .095 });
  },
  monsoon(P, R, F, side, sp) {
    patch(P, R, -.10, .10, .645, .80); both(P, R, range(0, 1, P.hi ? 10 : 3).map(t => [mix(1.3, .70, t), mix(.75, .64, t)]), .011, -.02, .014, {});
    diffuser(P, R, { yC: u => .225 + .02 * step(.62, .82, u), ue: 1.5, wd: .66, yb: .10, ry: .30, fins: [0, .22, .44, .66], sp });
    skirt(P, side, sp, { yb: .06, h: .05 });
  },
  aurex(P, R, F, side, sp) {
    plate(P, R, .645, .26, .058);
    diffuser(P, R, { yC: u => .245 - .02 * step(.6, .8, u), ue: 1.2, wd: .5, yb: .14, fins: [0, .17, .34, .5], sp });
    skirt(P, side, sp, { yb: .105, w: .025 }); splitter(P, F, { yb: .105, ue: 1.15, out: .025 });
  },
  seraph(P, R, F, side, sp) {
    recess(P, R, { yT: u => .655 + .02 * u, yB: u => .575 - .06 * step(.35, .7, u), ua: 0, ub: .80, n: 26, deep: .022 });
    bar(P.lampR, R, range(-.76, .76, P.hi ? 26 : 6).map(u => [u, .626 + .02 * abs(u)]), .009, -.022, -.001); plate(P, R, .41, .17, .036);
    diffuser(P, R, { yC: u => .325 - .085 * step(.45, .66, u), ue: 1.35, wd: .52, yb: .135, fins: [0, .18, .35, .52], sp });
    skirt(P, side, sp, { yb: .10 });
  },
  banshee(P, R, F, side, sp) {
    sp.ex = [[.17, .36]]; recess(P, R, { yT: u => .43 - .03 * u, yB: () => .29, ua: 0, ub: .275, n: 8, deep: .05 }); pipe(P, .17, .36, sp.z0 + .03, .047);
    diffuser(P, R, { yC: u => .24 - .02 * step(.5, .7, u), ue: 1.35, wd: .56, yb: .095, fins: [0, .15, .30, .56], sp });
    wing(P, { w: .84, y: 1.0, z: -1.90, c: .34, foot: x => [.80, -1.62], sx: .40 }); skirt(P, side, sp, { yb: .07 });
  },
  tempest(P, R, F, side, sp) {
    recess(P, R, { yT: u => .635 - .03 * u, yB: u => .545 - .10 * step(.55, .85, u), ua: 0, ub: 1.08, n: 28 });
    if (P.hi) for (const y of [.56, .59]) bar(P.trim, R, range(-.72, .72, 14).map(u => [u, y]), .005, -.045, -.012, SAT);
    both(P, R, [[1.02, .565], [.90, .50], [.80, .50]], .010, -.045, -.006, {}); plate(P, R, .43); patch(P, R, -.50, -.22, .865, .93);
    diffuser(P, R, { yC: u => .335 - .09 * step(.66, .84, u), ue: 1.6, wd: .70, yb: .145, fins: [0, .15, .28, .70], sp }); pipe(P, .42, .24, sp.z0 + .05, .05, { sx: 1.3 });
    skirt(P, side, sp, { yb: .13 }); splitter(P, F, { yb: .13, ue: 1.1 });
  }
};
const SPLIT = new Set(['kestrel', 'aurex', 'tempest']); // cars that get a splitter need the nose measured too
// widest x along the left side by z (4 cm) and height (2 cm)
const sideOf = g => {
  const W = 130, H = 30, d = new Float32Array(W * H), put = (x, y, z) => { if (y > .5) return; const u = Math.round((z + 2.6) / .04), v = Math.round(y / .02); if (u >= 0 && u < W && v >= 0 && v < H && x > d[v * W + u]) d[v * W + u] = x; };
  for (const q of g) { if (!q) continue; const P = q.attributes.position.array, I = q.index.array; for (let i = 0; i < I.length; i += 3) { const a = I[i] * 3, b = I[i + 1] * 3, c = I[i + 2] * 3; if (P[a] < .6 || min(P[a + 1], P[b + 1], P[c + 1]) > .6) continue; const n = min(40, Math.ceil(max(abs(P[a + 2] - P[b + 2]), abs(P[b + 2] - P[c + 2]), abs(P[a + 2] - P[c + 2]), 2 * abs(P[a + 1] - P[b + 1]), 2 * abs(P[b + 1] - P[c + 1])) / .04)) || 1; for (let s = 0; s <= n; s++) for (let t = 0; s + t <= n; t++) { const w = n - s - t, f = k => (P[a + k] * w + P[b + k] * s + P[c + k] * t) / n; put(f(0), f(1), f(2)); } } }
  return (z, y) => { let m = 0; const u = Math.round((z + 2.6) / .04), v = Math.round(y / .02); for (let a = -1; a < 2; a++) for (let b = -1; b < 2; b++) m = max(m, d[min(H - 1, max(0, v + b)) * W + min(W - 1, max(0, u + a))]); return m; };
};
ON.geo.push((id, L, sp) => {
  const t0 = performance.now(), cnt = g => (g?.index?.count || 0) / 3, was = L.map(G => cnt(G.paint) + cnt(G.trim) + cnt(G.lampR));
  if (id === 'seraph') { sp.x *= 1.12; for (const G of L) for (const k in G) if (k !== 'wheel' && k !== 'cal') { const g = G[k], p = g.attributes.position.array, n = g.attributes.normal.array; for (let i = 0; i < p.length; i += 3) { p[i] *= 1.12; const u = unit([n[i] / 1.12, n[i + 1], n[i + 2]]); n[i] = u[0]; n[i + 1] = u[1]; n[i + 2] = u[2]; } g.boundingBox = g.boundingSphere = null; } } // the narrowest body: 1.66 m made it look thin
  if (id === 'tempest') for (const G of L) { drop(G.trim, .5, .85, 1.06, 1.2, -.95, -.6); drop(G.trim, -.85, -.5, 1.06, 1.2, -.95, -.6); drop(G.trim, .02, .36, .75, .80, 2.0, 2.3); }
  if (id === 'monsoon') for (const G of L) drop(G.trim, -.05, .05, .29, .40, 1.6, 2.4);
  const make = SPEC[id]; if (!make) return; const skin = [L[0].paint, L[0].trim, L[0].lampR], R = new Shell(skin, sp.rz, -1, sp.rz - sp.z0), F = SPLIT.has(id) ? new Shell(skin, sp.fz, 1, sp.z0 + sp.L - sp.fz) : null, side = sideOf(skin);
  let T1 = 0; const tS = performance.now() - t0;
  for (const l of [0, 1]) { const G = L[l]; if (!G?.paint) continue; let T0 = performance.now(); const P = { hi: l === 0, paint: bag(), trim: bag(), lampR: bag(), lampF: bag(), cuts: [] }; make(P, R, F, side, sp); underbody(P, sp, .12, sp.z0 + .3, sp.z0 + sp.L - .35);
    T1 += performance.now() - T0; T0 = performance.now(); const cut = P.cuts.length ? (x, y, z) => { if (y > 1.05) return y - .9; const q = R.uv(x, y, z); if (!q) return 9; let f = 9; for (const c of P.cuts) f = min(f, c(q[0], q[1], q[2], x, z)); return f; } : null, zone = z => z < sp.rz - .1; if (l === 0) stat[id] = {}; for (const k of ['paint', 'trim', 'lampR', 'lampF']) { const b = P[k], c = k === 'lampF' || !G[k] ? null : cut; stat[id][k + l] = b.i.length / 3; if (c || b.i.length) G[k] = edit(G[k], c, b, zone, l ? .11 : .06); } }
  L.forEach((G, i) => { stat[id]['more' + i] = cnt(G.paint) + cnt(G.trim) + cnt(G.lampR) - was[i]; }); stat[id].t = [tS, T1].map(Math.round); stat[id].ms = Math.round(performance.now() - t0);
});
export const stat = globalThis.__loft = {}; // triangles added, for tests
