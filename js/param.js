// Parametric modelling: wheels, tyres and brakes made from a few numbers, plus the stance of each car.
// Wheel space: the wheel turns around x, +x faces out of the car, y up; metres. Vertex data like the car models (colour + occlusion alpha, aMR)
// and aSp = (sideways move, turn, weight, tone): where a spoke vertex goes when the wheel spins fast (see the ON.shade part).
import { THREE, clamp, sstep } from './core.js';
import { ensure } from './attrs.js';
import { ON } from './plug.js';
import { carGeo } from './cars.js';
const TAU = Math.PI * 2, mix = (a, b, t) => a + (b - a) * t, lum = c => c[0] * .3 + c[1] * .6 + c[2] * .1;

// ---- small mesh builder: grids of points, smooth inside a grid, sharp between grids ----
class Build {
  constructor() { this.p = []; this.n = []; this.c = []; this.m = []; this.s = []; this.i = []; }
  // rows x cols grid; f(i, j) gives { x, y, z, c: [r,g,b], a, ro, me, s }. wrap joins the last column to the first. Faces out where (next row) x (next column) points.
  grid(rows, cols, f, wrap) {
    const o = this.p.length / 3, N = new Float32Array(rows * cols * 3), P = this.p, v = (i, j) => o + i * cols + j % cols;
    for (let i = 0; i < rows; i++) for (let j = 0; j < cols; j++) { const q = f(i, j); P.push(q.x, q.y, q.z); this.c.push(q.c[0], q.c[1], q.c[2], q.a ?? 1); this.m.push(q.ro, q.me); this.s.push(...(q.s || [0, 0, 0, 1])); }
    for (let i = 0; i < rows - 1; i++) for (let j = 0; j < cols - (wrap ? 0 : 1); j++) for (const [a, b, c] of [[v(i, j), v(i + 1, j), v(i + 1, j + 1)], [v(i, j), v(i + 1, j + 1), v(i, j + 1)]]) {
      const ux = P[b * 3] - P[a * 3], uy = P[b * 3 + 1] - P[a * 3 + 1], uz = P[b * 3 + 2] - P[a * 3 + 2], wx = P[c * 3] - P[a * 3], wy = P[c * 3 + 1] - P[a * 3 + 1], wz = P[c * 3 + 2] - P[a * 3 + 2], x = uy * wz - uz * wy, y = uz * wx - ux * wz, z = ux * wy - uy * wx;
      if (x * x + y * y + z * z < 1e-16) continue; this.i.push(a, b, c); for (const k of [a, b, c]) { const t = (k - o) * 3; N[t] += x; N[t + 1] += y; N[t + 2] += z; }
    }
    for (let k = 0; k < N.length; k += 3) { const l = Math.hypot(N[k], N[k + 1], N[k + 2]) || 1; this.n.push(N[k] / l, N[k + 1] / l, N[k + 2] / l); }
  }
  // turned part: P = [[x, radius, material, occlusion], ...] from the inside out, over the tread and down again
  lathe(P, seg, { oy = 0, oz = 0, ph = 0, tint } = {}) {
    this.grid(P.length, seg, (i, j) => { const [x, r, M, a] = P[i], t = j / seg * TAU + ph, q = { x, y: oy + r * Math.cos(t), z: oz + r * Math.sin(t), c: M.c, a, ro: M.ro, me: M.me }; tint?.(q, i, j); return q; }, true);
  }
  done() {
    const g = new THREE.BufferGeometry(), F = (k, a, n) => g.setAttribute(k, new THREE.BufferAttribute(new Float32Array(a), n)); F('position', this.p, 3); F('normal', this.n, 3); F('color', this.c, 4); F('aMR', this.m, 2); F('aSp', this.s, 4);
    g.setIndex(new THREE.BufferAttribute(new Uint16Array(this.i), 1)); g.computeBoundingSphere(); return g;
  }
}
const mat = (c, ro, me) => ({ c, ro, me }), TREAD = mat([.048, .047, .046], .92, 0), SIDE = mat([.031, .031, .032], .72, 0), GROOVE = mat([.005, .005, .005], 1, 0), DARK = mat([.012, .012, .013], .8, .2), STEEL = mat([.42, .42, .43], .38, .9), CARBON = mat([.16, .155, .15], .5, .6);

// ---- the wheel ----
// R tyre radius, W tyre width, side sidewall height, spokes, style 1 straight / 2 forked / 3 pair, fork where the spoke splits (0..1), twist (rad), w0/w1 spoke width at hub/rim, thick, conc concavity depth,
// lip depth, face/body/lipM materials, edge bevel share, bolts (0 = centre lock), nut colour, disc brake radius, rotor material, grooves tread count, arc tyre stripe colour
export function wheel(o, far) {
  const { R, W } = o, B = new Build(), hw = W / 2, Rb = R - o.side, S = far ? 22 : 48, xo = hw * .90, lip = o.lip;
  // tyre: bead, bulging sidewall, round shoulder, crowned tread with grooves
  { const a = [[xo - .004, Rb + .002, SIDE, .55], [hw * .955, Rb + o.side * .16, SIDE, .8], [hw * .995, Rb + o.side * .42, SIDE, .95], [hw, Rb + o.side * .60, SIDE, 1], [hw * .982, R - o.side * .20, SIDE, 1], [hw * .945, R - o.side * .085, TREAD, .95], [hw * .87, R - .0045, TREAD, .92]], top = [], G = far ? 0 : o.grooves, L = hw * .80;
    if (!far) a.splice(4, 0, [hw * 1.004, Rb + o.side * .66, SIDE, 1], [hw * .996, Rb + o.side * .70, SIDE, .8]); const cr = x => R - .0035 * (x / L) ** 2;
    if (far) top.push([L * .55, R - .001, TREAD, .9], [L * .45, R - .001, GROOVE, .5], [-L * .45, R - .001, GROOVE, .5], [-L * .55, R - .001, TREAD, .9]); else for (let k = 0; k < G; k++) { const x = L * (1 - 2 * (k + .5) / G) * .92, g = .0065; top.push([x + g, cr(x), TREAD, .9], [x + g * .6, R - .009, GROOVE, .25], [x - g * .6, R - .009, GROOVE, .25], [x - g, cr(x), TREAD, .9]); }
    const n = a.length, b = a.slice(far ? 2 : 1).map(([x, r, M, q]) => [-x, r, M, q]).reverse(), P = [...a, ...top, ...b], sh = new Set([n - 2, n - 1, n + top.length, n + top.length + 1]);
    // shoulder blocks: every second segment a little darker; blended away at speed
    B.lathe(P, S, { tint: (q, i, j) => { if (sh.has(i) && !far) { const d = j % 2; q.a *= d ? .35 : 1; q.s = [0, 0, 1, d ? 1.25 : .8]; } } });
    if (o.arc && !far) for (const h of [0, 1]) B.grid(2, 17, (i, j) => { const t = h * Math.PI + (j - 8) * .0575 + .5, r = Rb + o.side * (i ? .56 : .36), e = 1 - (Math.abs(j - 8) === 8 ? .02 : 0) * i; return { x: hw * (i ? 1.0 : .985) + .0022, y: r * e * Math.cos(t), z: r * e * Math.sin(t), c: o.arc, a: 1, ro: .6, me: 0, s: [0, (j / 8 - 1) * (Math.PI / 2 - .44), 1, .30] }; });
  }
  // rim: barrel, lip and flange; brake rotor and its bell; a dark plate closes the back
  const xl = xo - lip, Rl = Rb - .013, LM = o.lipM, bk = (q, a) => [q[0], q[1], o.body, a];
  B.lathe(far ? [[-hw * .5, Rl - .03, DARK, .10], bk([xl - .02, Rl - .012], .45)] : [[-hw * .85, Rl - .03, DARK, .08], [0, Rl - .024, DARK, .14], bk([xl - .03, Rl - .014], .35), bk([xl, Rl - .006], .6)], S);
  B.lathe(far ? [[xl - .02, Rl - .012, LM, .5], [xo - .002, Rl, LM, .9], [xo, Rb + .006, LM, 1]] : [[xl, Rl - .006, LM, .6], [xo - .012, Rl - .001, LM, .85], [xo - .003, Rl + .002, LM, 1], [xo, Rl + .007, LM, 1], [xo - .001, Rb + .004, LM, .95], [xo - .006, Rb + .007, LM, .7]], S);
  const xd = o.xd ?? -.012, rd = o.disc, RM = o.rotor || STEEL; B.lathe([[-hw * .5, .05, DARK, .1], [-hw * .5, Rl - .02, DARK, .06]], far ? 11 : 24);
  B.lathe(far ? [[xd, .05, DARK, .3], [xd, rd, RM, .4]] : [[xd + .028, .04, DARK, .4], [xd + .028, rd * .50, DARK, .45], [xd + .002, rd * .55, DARK, .3], [xd, rd * .58, RM, .42], [xd, rd - .004, RM, .5], [xd - .004, rd, RM, .4], [xd - .026, rd, DARK, .2]], far ? 11 : 32);
  if (!far) for (let k = 0; k < 10; k++) B.grid(2, 2, (i, j) => { const r = rd * (i ? .94 : .64), t = k / 10 * TAU + i * .20 + (j - .5) * .012 / r * .5; return { x: xd + .0012, y: r * Math.cos(t), z: r * Math.sin(t), c: DARK.c, a: .3, ro: .8, me: .2, s: [0, 0, 1, 9] }; });
  // spokes
  const N = o.spokes, K = far ? 3 : 7, r0 = o.hub * .72, r1 = Rl - .008, xr = xl - .002, pitch = TAU / N, nb = o.style > 1 ? 2 : 1, sp = o.spread || 0, wid = t => mix(o.w0, o.w1, t) * (1 + .55 * Math.max(0, t - .82) / .18 * (o.flare ?? 1)), face = r => { const t = clamp((r - r0) / (r1 - r0), 0, 1); return xr - o.conc * (1 - t) ** 1.7 + (o.arch || 0) * Math.sin(t * Math.PI); };
  const cen = t => o.twist * t ** 1.4, half = (t, n) => wid(t) / (n > 1 ? 1.75 : 1) / 2, tf = o.style === 3 ? 0 : o.fork || .4;
  // how much of the circle the spokes fill at this radius: sets the tone of the blurred disc
  const cover = t => { const r = mix(r0, r1, t), n = nb > 1 && t > tf ? 2 : 1; return clamp(2 * half(t, n) * n * N / (TAU * r), 0, 1); };
  const bars = nb > 1 ? [...(tf > 0 ? [[0, tf + .05, 1, 0]] : []), [tf, 1, 2, -1], [tf, 1, 2, 1]] : [[0, 1, 1, 0]], goal = mix(lum(o.body.c), lum(o.face.c), .6);
  for (let k = 0; k < N; k++) for (const [ta, tb, n, sd] of bars) {
    const at = (i, u, x) => { // u -1..1 across the bar, x depth behind the face
      const t = mix(ta, tb, i / (K - 1)), r = mix(r0, r1, t), off = n > 1 ? sd * (tf > 0 ? mix(half(t, 1) * .43 / r, sp, Math.max(0, (t - tf) / (1 - tf)) ** .8) : sp * mix(1, .7, t)) : 0, h = half(t, n) / r, th = k * pitch + cen(t) + off + u * h, g = pitch / n / 2, to = k * pitch + cen(t) + (n > 1 ? sd * pitch / 4 : 0) + u * g * 1.05; return { t, r, th, X: face(r) - x, d: to - th };
    }, dep = (o.thick || .026), bw = o.edge ?? .62, bv = o.bevel ?? .005, fc = far ? (pitch / n > .5 ? 2 : 1) : clamp(Math.ceil(pitch / n / .14) - 1, 1, 8), put = (ua, xa, ub, xb, M, a0, a1, pk, n = 1) => B.grid(K, n + 1, (i, k) => {
      const j = k / n, xj = mix(xa, xb, j), e = pk ? Math.sin(i / (K - 1) * Math.PI) ** .5 : 1, q = at(i, mix(ua, ub, j), xj * e), deep = xj / dep, c = e < .1 ? o.face.c : M.c, u = Math.abs(mix(ua, ub, j)), tone = Math.min(goal * 1.2 * (far ? 1.1 - .2 * u : 1.3 - .65 * u) * mix(.10, 1, cover(q.t)) / Math.max(lum(c), .004), 30), A = mix(a0, a1, j) * mix(.72, 1, q.t) * (q.t > .97 ? .8 : 1);
      return { x: q.X, y: q.r * Math.cos(q.th), z: q.r * Math.sin(q.th), c, a: A, ro: M.ro, me: M.me, s: [deep < .5 ? xj : 0, q.d, 1, tone] }; });
    if (far) { put(-1, 0, 1, 0, o.face, 1, 1, 0, fc); put(-1, dep, -1, 0, o.body, .25, .8); put(1, 0, 1, dep, o.body, .8, .25); }
    else { put(-1, dep, -1, bv, o.body, .16, .75); put(-1, bv, -bw, 0, o.body, .85, .95); if (o.pocket) { const p = bw * .62; put(-bw, 0, -p, 0, o.face, 1, 1); put(-p, 0, -p * .85, .006, o.body, .8, .5, 1); put(-p * .85, .006, p * .85, .006, o.body, .6, .6, 1, fc); put(p * .85, .006, p, 0, o.body, .5, .8, 1); put(p, 0, bw, 0, o.face, 1, 1); } else put(-bw, 0, bw, 0, o.face, 1, 1, 0, fc); put(bw, 0, 1, bv, o.body, .95, .85); put(1, bv, 1, dep, o.body, .75, .16); }
  }
  // hub: pad, bolts or centre lock, cap
  const xh = face(r0) + .003, h = o.hub, HS = far ? 10 : 24, NM = o.nut || STEEL;
  if (far) B.lathe([[xh + .004, .001, o.body, .8], [xh + .002, h * .8, o.body, .9], [xh - .03, h, o.body, .4]], HS);
  else {
    B.lathe([[xh - .008, .026, DARK, .4], [xh - .001, .034, o.body, .7], [xh, h * .86, o.body, .9], [xh - .006, h, o.body, .85], [xh - .04, h, o.body, .25]], HS);
    if (o.bolts) { for (let k = 0; k < o.bolts; k++) { const t = (k + .5) / o.bolts * TAU, r = h * .66; B.lathe([[xh + .0005, .0125, DARK, .5], [xh + .001, .0085, DARK, .4], [xh + .009, .0085, NM, .9], [xh + .010, .0005, NM, 1]].reverse(), 6, { oy: r * Math.cos(t), oz: r * Math.sin(t) }); } B.lathe([[xh + .006, .0005, NM, 1], [xh + .005, .020, NM, 1], [xh + .001, .026, o.body, .9], [xh - .008, .027, DARK, .5]], 16); }
    else { B.lathe([[xh + .012, .0005, DARK, .5], [xh + .012, .012, DARK, .6]], 12); B.lathe([[xh + .012, .012, NM, .8], [xh + .022, .015, NM, 1], [xh + .022, .021, NM, 1], [xh + .018, .025, NM, .95]], 12); B.lathe([[xh + .018, .025, NM, .95], [xh + .003, .033, NM, .8], [xh, .036, NM, .6]], 6); }
  }
  return B.done();
}
// Brake caliper: a rounded block over the top of the rotor, ribbed; turned into place per wheel. c = colour
export function caliper(o) {
  const B = new Build(), rd = o.disc, xd = o.xd ?? -.012, M = mat(o.cal, .34, .15), K = 11, sp = .52, ri = rd * .60, ro = rd + .020, D = DARK;
  const sec = i => { const u = i / (K - 1) * 2 - 1, e = Math.sqrt(Math.max(0, 1 - Math.abs(u) ** 6)), rib = .0035 * (Math.abs(u) < .75 ? Math.cos(u * 12) : 0), x1 = xd + mix(.012, .040, e) + rib, x0 = xd - mix(.03, .055, e), a = ri + (1 - e) * .02, b = ro - (1 - e) * .02; return { t: u * sp, P: [[xd + .004, a, .3], [x1 - .006, a + .002, .6], [x1, a + .012, .9], [x1, b - .014, 1], [x1 - .010, b, .9], [x0, b, .5]] }; };
  for (let j = 0; j < 5; j++) B.grid(2, K, (r, i) => { const { t, P } = sec(i), [x, q, a] = P[j + r]; return { x, y: q * Math.cos(t), z: q * Math.sin(t), c: M.c, a: a * .85, ro: M.ro, me: M.me }; });
  for (const e of [0, K - 1]) { const { t, P } = sec(e); B.grid(3, 2, (r, i) => { const [x, q, a] = P[(e ? i : 1 - i) ? 5 - r : r]; return { x, y: q * Math.cos(t), z: q * Math.sin(t), c: M.c, a: a * .7, ro: M.ro, me: M.me }; }); }
  B.grid(2, 7, (r, i) => { const t = (i / 6 - .5) * .46, q = mix(ri + .016, ro - .018, r ? .62 : .38); return { x: xd + .0445, y: q * Math.cos(t), z: q * Math.sin(t), c: o.mark || [.8, .8, .8], a: .9, ro: .5, me: 0 }; });
  return B.done();
}

// ---- six designs ----
const satin = (r, g, b, ro = .34) => mat([r, g, b], ro, .92), CUT = satin(.72, .73, .75, .22), BLACK = mat([.014, .014, .016], .22, .3), GUN = satin(.20, .205, .22, .36);
const RIM = {
  kestrel: { spokes: 5, style: 2, fork: .34, spread: .36, twist: 0, w0: .078, w1: .050, conc: .045, lip: .012, thick: .030, hub: .070, bolts: 5, face: satin(.50, .51, .54, .26), body: GUN, lipM: satin(.50, .51, .54, .26), cal: [.78, .50, .02], arc: [.55, .40, .05] },
  monsoon: { spokes: 6, style: 2, fork: .30, spread: .30, twist: .10, w0: .066, w1: .040, conc: .055, lip: .016, thick: .032, hub: .062, bolts: 0, nut: satin(.62, .10, .03), pocket: 1, edge: .8, face: satin(.50, .31, .14, .30), body: satin(.30, .18, .08, .36), lipM: satin(.50, .31, .14, .28), cal: [.60, .13, .01], rotor: CARBON },
  aurex: { spokes: 10, style: 3, spread: .085, twist: 0, w0: .030, w1: .026, conc: .036, lip: .010, thick: .026, hub: .070, bolts: 5, edge: .75, face: CUT, body: BLACK, lipM: CUT, cal: [.55, .012, .010] },
  seraph: { spokes: 9, style: 1, twist: .62, w0: .046, w1: .100, flare: .15, conc: .026, lip: .008, thick: .022, hub: .066, bolts: 5, edge: .55, bevel: .009, face: CUT, body: satin(.10, .105, .115, .3), lipM: satin(.10, .105, .115, .3), cal: [.01, .42, .50], disc: .165 },
  banshee: { spokes: 12, style: 1, twist: 0, w0: .036, w1: .026, conc: .062, lip: .020, thick: .034, hub: .072, bolts: 0, nut: satin(.60, .02, .02), edge: .5, face: satin(.60, .47, .22, .30), body: satin(.42, .32, .14, .36), lipM: satin(.62, .50, .26, .24), cal: [.62, .60, .56], mark: [.6, .02, .02], rotor: CARBON, arc: [.6, .6, .6] },
  tempest: { spokes: 5, style: 2, fork: .56, spread: .22, twist: -.34, w0: .096, w1: .074, conc: .058, lip: .022, thick: .034, hub: .070, bolts: 5, pocket: 1, edge: .84, face: satin(.66, .67, .70, .20), body: satin(.24, .25, .28, .34), lipM: satin(.70, .71, .74, .16), cal: [.02, .10, .55], rotor: CARBON }
};
// Tyre width front/rear, sidewall, where the outer sidewall stands (front/rear, from the middle of the car), radius change, steering lock, camber; rear bumper: height of its lower edge at the wheels, share of the lift in the middle
const FIT = {
  kestrel: { w: [.275, .325], side: .088, out: [1.125, 1.140], lock: .36, up: .32, mid: .55 },
  monsoon: { w: [.265, .335], side: .080, out: [1.000, 1.100], lock: .36, up: .33, mid: .45 },
  aurex: { w: [.275, .300], side: .080, out: [1.070, 1.078], lock: .36, up: .33, mid: .6 },
  seraph: { w: [.265, .300], side: .090, out: [.943, .952], lock: .36, up: .33, mid: .6 },
  banshee: { w: [.285, .325], side: .098, out: [1.000, .930], lock: .36, up: .32, mid: .5 },
  tempest: { w: [.290, .335], side: .100, out: [1.082, 1.092], lock: .36, up: .36, mid: .55 }
};
// brakes sit just behind the spokes
const one = (id, style, front, sp) => { const f = FIT[id], q = RIM[style], R = front ? sp.Rf : sp.R; const W = f.w[front ? 0 : 1], Rb = R - f.side, disc = q.disc || Math.min(.195, Rb * .66), conc = q.conc * (front ? .7 : 1), t = clamp((disc * .62 - q.hub * .72) / (Rb - q.hub * .72), 0, 1); return { grooves: 4, ...q, disc, conc, xd: Math.min(-.005, W * .45 - q.lip - conc * (1 - t) ** 1.7 - q.thick - .052), R, W: f.w[front ? 0 : 1], side: f.side }; };

// Lift the lower edge of the rear bumper so the tyres stand clear below it, as on a real car. p = Float32Array of points.
function tuck(id, sp, p) {
  const f = FIT[id], R = sp.R, zc = sp.rz, Y = .72, y0 = sp.yb, k = (f.up - y0) / (1 - y0 / Y), x0 = f.out[1] - f.w[1]; if (!(k > 0)) return;
  for (let i = 0; i < p.length; i += 3) { const y = p[i + 1], z = p[i + 2], u = sstep(-R * .45, -R, z - zc); if (!u || y > Y) continue; const ax = Math.abs(p[i]), ny = y + k * u * mix(f.mid, 1, sstep(x0 - .30, x0, ax)) * (1 - Math.max(y, 0) / Y), r = Math.hypot(y - R, z - zc), C = R + .018; p[i + 1] = ny; if (r > R && Math.hypot(ny - R, z - zc) < C && Math.abs(ny - R) < C) p[i + 2] = zc - Math.sqrt(C * C - (ny - R) ** 2); }
}
// Take out what the models still have inside the wheels (old hubs), so only the new wheel is there.
function clearHub(id, sp, g) {
  const f = FIT[id], p = g.attributes.position.array, I = g.index.array, out = []; const inn = v => { const F = p[v * 3 + 2] > 0, k = F ? 0 : 1, R = F ? sp.Rf : sp.R; return Math.abs(p[v * 3]) > f.out[k] - f.w[k] - .01 && Math.hypot(p[v * 3 + 1] - R, p[v * 3 + 2] - (F ? sp.fz : sp.rz)) < R - .003; };
  for (let i = 0; i < I.length; i += 3) if (!(inn(I[i]) && inn(I[i + 1]) && inn(I[i + 2]))) out.push(I[i], I[i + 1], I[i + 2]); if (out.length < I.length) g.setIndex(new THREE.BufferAttribute(new I.constructor(out), 1)); return I.length - out.length;
}
ON.geo.push((id, L, sp) => {
  const f = FIT[id]; if (!f) return;
  { let m = 9; for (const g of [L[0].paint, L[0].trim]) { const p = g.attributes.position; for (let i = 0; i < p.count; i++) if (p.getZ(i) < sp.rz - sp.R && Math.abs(p.getX(i)) > f.out[1] - f.w[1]) m = Math.min(m, p.getY(i)); } sp.yb = m; }
  for (const l of L) for (const k of ['paint', 'trim']) clearHub(id, sp, l[k]);
  for (const l of L) for (const k of ['paint', 'trim', 'glass', 'lampR', 'lampF']) if (l[k]) { const a = l[k].attributes.position; tuck(id, sp, a.array); a.needsUpdate = true; }
  sp.ex = sp.ex.map(([x, y]) => { const p = [x, y, sp.z0]; tuck(id, sp, p); return [x, p[1]]; });
  if (sp.plate) { const p = [0, sp.plate[0], sp.z0]; tuck(id, sp, p); sp.plate[0] = p[1]; } // the recess moved with the bumper
  sp.wx = [f.out[0] - f.w[0] / 2, f.out[1] - f.w[1] / 2]; sp.x = sp.wx[1]; sp.tw = f.w;
  for (const [l, far] of [[L[0], 0], [L[1], 1]]) { l.wheel = wheel(one(id, id, 0, sp), far); l.wheelF = wheel(one(id, id, 1, sp), far); }
  L[0].cal = caliper(one(id, id, 0, sp)); L[0].calF = caliper(one(id, id, 1, sp)); delete L[1].cal; L[1].alt = {}; L[1].sp = sp;
});

// ---- on the car ----
ON.car.push((m, { id, lod }) => {
  const f = FIT[id], sp = m.geo.sp; if (!f || !sp.wx) return; m.u.uSpin = { value: 0 }; m.pitch = TAU / RIM[id].spokes;
  for (const w of m.wheels) { const { sx, f: F, sp: s } = w.userData, k = F > 0 ? 0 : 1; w.position.x = sx * sp.wx[k]; s.scale.setScalar(1); w.rotation.z = .018; const G = carGeo(id).L[lod]; if (!k) s.children[0].geometry = G.wheelF; const c = w.children[1]; if (c) { c.scale.setScalar(1); if (!k) c.geometry = G.calF; c.rotation.x = sx * (k ? 1.15 : -1.75); } }
  m.spin = function (v, dt, steer) {
    // the spokes smear into a disc as speed rises; what is left of them turns at a rate a 60 Hz screen can show
    const a = v * dt / sp.R, b = sstep(4, 19, Math.abs(v)), l = f.lock, st = clamp(steer, -1.2, 1.2) * .42, g = l * Math.tanh(st / l); this.u.uSpin.value = b * .96; this.roll = (this.roll + clamp(a, -this.pitch * .29, this.pitch * .29)) % (TAU * 60);
    for (const w of this.wheels) { const { sx, f, sp: s } = w.userData; s.rotation.x = this.roll * sx; w.rotation.y = (sx > 0 ? 0 : Math.PI) + (f > 0 ? g : 0); }
  };
});
// Fast wheels, in the vertex shader of the car's trim material (shared with the wheels; body vertices have weight 0): spokes spread until they meet and take one even tone.
ON.shade.push((sh, key, mat, u) => {
  if (key !== 'trim') return; sh.uniforms.uSpin = u.uSpin ??= { value: 0 };
  sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute vec4 aSp;uniform float uSpin;')
    .replace('#include <beginnormal_vertex>', '#include <beginnormal_vertex>\nfloat spk=aSp.z*uSpin;objectNormal=mix(objectNormal,vec3(1.,0.,0.),abs(aSp.y)>0.?spk:0.);')
    .replace('#include <color_vertex>', '#include <color_vertex>\n#ifdef USE_COLOR_ALPHA\nvColor=mix(vColor,vec4(vColor.rgb*aSp.w,.85),aSp.z*uSpin);\n#endif')
    .replace('#include <project_vertex>', '{float a=aSp.y*spk,c=cos(a),s=sin(a);transformed=vec3(transformed.x+aSp.x*spk,transformed.y*c-transformed.z*s,transformed.y*s+transformed.z*c);if(abs(aSp.y)>0.)vMR=mix(vMR,vec2(.45,.5),spk);}\n#include <project_vertex>');
});

// Rivals get one of three rims by their place on the grid (same tyres, so everything still fits)
ON.race.push(race => {
  const ids = Object.keys(RIM); for (const e of race.cars) {
    const id = e.spec.id, v = e.bot && !e.own ? e.i % 3 : 0; if (!v || !FIT[id]) continue; const l = carGeo(id).L[1], st = ids[(ids.indexOf(id) + v * 2) % ids.length], G = l.alt[v] ??= [1, 0].map(F => ensure(wheel(one(id, st, F, l.sp), 1), 'wheel', l.sp));
    if (!e.model.pitch) continue; e.model.pitch = TAU / RIM[st].spokes; e.model.wheels.forEach(w => { w.userData.sp.children[0].geometry = G[w.userData.f > 0 ? 0 : 1]; });
  }
});
