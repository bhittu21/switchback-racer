// Ray casting: every tyre, the chase camera and the sun are placed by exact rays against the drawn road, ramps, kerbs, terrain and cars.
// All rays are worked out from the track data (no mesh raycasts), only for the picture: nothing here changes the simulation.
import { THREE, clamp, damp, sstep } from './core.js';
import { ON } from './plug.js';
import { SUN } from './post.js';
import { TDIM } from './cars.js';
const V3 = THREE.Vector3, { sin, cos, abs, min, max, exp, sqrt, floor, hypot } = Math, HW = 9.2;

// ---- the road surface, triangle by triangle, exactly as world.sweep() draws it ------------------------------
const RD = [-10.9, -9.9, -6.6, -2.2, 0, 2.2, 6.6, 9.9, 10.9], RY = [-.55, 0, .02, .03, .03, .03, .02, 0, -.55];
const KD = [8.72, 8.95, 9.45, 9.62], KY = [.032, .075, .10, .02], KDn = KD.map(v => -v).reverse(), KYn = [...KY].reverse(), RK = 14;
function prep(T) { // per map: direction tables and the stretches with painted kerbs (same rule as world.js)
  if (T._ray) return T._ray; const n = T.n, R = T._ray = { c: new Float64Array(n), s: new Float64Array(n), b: new Float64Array(n), k: new Int8Array(n + 1) };
  for (let i = 0; i < n; i++) { R.c[i] = cos(T.h[i]); R.s[i] = sin(T.h[i]); R.b[i] = sin(T.b[i]); }
  let a = -1, sg = 0; for (let i = 0; i <= n; i++) { const k = i < n ? T.k[i] : 0, on = abs(k) > .0052 && '02'.includes(T.f[i % n]); if (on && a < 0) { a = i; sg = Math.sign(k); } if (a >= 0 && (!on || Math.sign(k) !== sg)) { if (i - a > 5) for (let q = max(a - 3, 0); q < min(i + 3, n - 1); q++) R.k[q] = sg; a = on ? i : -1; sg = Math.sign(k); } }
  return R;
}
// height of one swept strip (cells i..i+1, profile D/Y) under the point x,z
function strip(T, R, i, D, Y, d, x, z) {
  let p = 1; while (p < D.length - 1 && d > D[p]) p++; const j = (i + 1) % T.n, d0 = D[p - 1], d1 = D[p];
  const bx = T.x[j] + R.c[j] * d0, bz = T.z[j] - R.s[j] * d0, by = T.y[j] + Y[p - 1] - d0 * R.b[j], cx = T.x[i] + R.c[i] * d1, cz = T.z[i] - R.s[i] * d1, cy = T.y[i] + Y[p] - d1 * R.b[i];
  const ax = T.x[i] + R.c[i] * d0, az = T.z[i] - R.s[i] * d0, ay = T.y[i] + Y[p - 1] - d0 * R.b[i]; let ex = bx - ax, ez = bz - az, fx = cx - ax, fz = cz - az, D2 = ex * fz - ez * fx, u = ((x - ax) * fz - (z - az) * fx) / D2, v = (ex * (z - az) - ez * (x - ax)) / D2;
  if (u + v <= 1) return ay + (by - ay) * u + (cy - ay) * v;
  const qx = T.x[j] + R.c[j] * d1, qz = T.z[j] - R.s[j] * d1, qy = T.y[j] + Y[p] - d1 * R.b[j]; ex = cx - qx; ez = cz - qz; fx = bx - qx; fz = bz - qz; D2 = ex * fz - ez * fx; u = ((x - qx) * fz - (z - qz) * fx) / D2; v = (ex * (z - qz) - ez * (x - qx)) / D2;
  return qy + (cy - qy) * u + (by - qy) * v;
}
const o1 = {}, H = { s: 0, d: 0, y: 0, r: 0, kerb: 0, ri: -1 };
// Ray straight down on the road at x,z near track position s. H.y road or kerb, H.r height of a ramp top above it (0 = none), H.ri which ramp.
export function cast(T, x, z, s) {
  const R = prep(T); for (let q = 0; q < 2; q++) { T.at(s, o1); s += (x - o1.x) * sin(o1.h) + (z - o1.z) * cos(o1.h); } T.at(s, o1); const d = (x - o1.x) * cos(o1.h) - (z - o1.z) * sin(o1.h); s = T.mod(s);
  const i = floor(s / T.st) % T.n; H.s = s; H.d = d; H.y = strip(T, R, i, RD, RY, d, x, z); H.kerb = 0; const kg = R.k[i], kd = d * kg; if (kg && kd > 8.72 && kd < 9.62) { const y = kg > 0 ? strip(T, R, i, KD, KY, d, x, z) : strip(T, R, i, KDn, KYn, d, x, z); if (y > H.y) { H.y = y; H.kerb = 1; } }
  H.r = 0; H.ri = -1; for (let k = 0; k < T.rampAt.length; k++) { const r = T.rampAt[k], u = T.mod(s - r.s + T.L / 2) - T.L / 2; if (u >= 0 && u <= r.len && abs(d - r.d) < r.w) { H.r = max(.001, rampY(T, r, u, d) - H.y); H.ri = k; } }
  return H;
}
// top of a ramp: drawn in 14 straight pieces, 6 cm above the road; past the lip it carries on straight
function rampY(T, r, u, d) { const l = r.len / RK, i = clamp(floor(u / l), 0, RK - 1), t = u / l - i, a = i * l, b = min((i + 1) * l, r.len - .001), rh = u => { u /= r.len; return r.h * u * u * (1.6 - .6 * u); }, y0 = T.pos(r.s + i * l, d, o1).y + rh(a), y1 = T.pos(r.s + (i + 1) * l, d, o1).y + rh(b); return y0 + (y1 - y0) * t + .06; }
export const crown = d => { d = abs(d); return d < 2.2 ? .03 : d < 6.6 ? .03 - (d - 2.2) * .00227 : max(.02 - (d - 6.6) * .00606, 0); };
// small bumps in the tarmac, the same for everybody: they shake the body on its springs, the tyre itself stays on the drawn road
const rough = (s, d, edge) => .0042 * sin(s * .31 + d * .6) + .0030 * sin(s * .83 - d * 1.7) + .0016 * sin(s * 2.1 + d * 2.9) + (edge ? .011 * edge * sin(s * 3.7) : 0);

// ---- suspension ------------------------------------------------------------------------------------------------
// wheels: 0 front left, 1 front right, 2 rear left, 3 rear right (+x is left)
const W2 = 210, ZC = .36, DROOP = .085, BUMP = .10, G4 = 3.4, RHOP = 1.75, RHOR = .56, ARB = 1.7;
const newSus = () => ({
  comp: new Float32Array(4), contact: new Uint8Array(4), kerb: new Uint8Array(4), load: new Float32Array(4), gy: new Float64Array(4), wy: new Float64Array(4), // per wheel: spring compression (m, + = pressed), on the ground, on a kerb, share of weight (1 = at rest), ground height, how far the wheel sits above its rest place
  heave: 0, pitch: 0, roll: 0, vy: 0, bottom: 0, air: 0, rough: 0, // body against the wheels: up (m), nose up (rad), left side up (rad), speed (m/s), last landing hit (0..1, fades)
  Y: 0, P: 0, R: 0, vY: 0, vP: 0, vR: 0, fY: 0, fP: 0, fR: 0, dY: 0, dP: 0, dR: 0, eY: 0, eP: 0, eR: 0, cls: 0, n: -1, ax: 0, ay: 0, pv: 0, pd: 0, q: new Float64Array(4), gm: new THREE.Matrix4(), gp: new V3(), ge: new THREE.Euler(0, 0, 0, 'YXZ'), gq: new THREE.Quaternion(), px: 0, pz: 0, lift: new Float32Array(4), tx: new Float32Array(4), tz: new Float32Array(4), tw: new Float32Array(4), wasAir: false
});
const gi = new Float64Array(4), one = new V3(1, 1, 1), xi = new Float64Array(4), zi = new Float64Array(4);
let frameN = 0;
function suspend(race, e, dt) {
  const T = race.T, m = e.model, g = m.g, b = m.body, S = e.sus ??= newSus(), sp = m.geo.sp, wh = m.wheels, nw = dt > 0 ? dt : 1e-4; let fresh = S.n < 0 || frameN - S.n > 3 || hypot(e.x - S.px, e.z - S.pz) > 12; S.n = frameN; S.px = e.x; S.pz = e.z;
  if (b.userData.y0 === undefined) { S.tw.fill(.31); S.tw[2] = S.tw[3] = .35; b.userData.y0 = 0; for (const w of wh) w.userData.y0 = w.position.y; }
  for (let i = 0; i < 4; i++) { xi[i] = wh[i].position.x; zi[i] = wh[i].position.z; } const wb = zi[0] - zi[2], tw = xi[0] - xi[1], zm = (zi[0] + zi[2]) / 2;
  // 1. rays: one per wheel, straight down at the place where the wheel is
  const sy = sin(g.rotation.y), cy = cos(g.rotation.y), fl = e.air || e.y - (e.gy ?? e.y) > .12, rc = T.ramp(e.s, e.d), cP = sqrt(1 - S.fP * S.fP); let cls = fl ? 1 : 0, edge = 0, ex = 0; const cr = cast(T, e.x, e.z, e.s).ri;
  for (let i = 0; i < 4; i++) {
    const X = xi[i] * sqrt(1 - S.fR * S.fR), F = zi[i] * cP + xi[i] * S.fR * S.fP * -1, x = e.x + F * sy + X * cy, z = e.z + F * cy - X * sy, h = cast(T, x, z, e.s); let y = h.y; S.kerb[i] = h.kerb;
    if (!fl) {
      if (h.ri >= 0) { if (cr >= 0 || h.r < .12) y += h.r; else { const c = min(h.r, .7); y += c; ex = max(ex, h.r - c); cls |= 32; } } // two wheels up on the side of a ramp: lean, and beyond that ride on its edge rather than inside it
      else if (cr >= 0) { const r = T.rampAt[cr], u = T.mod(h.s - r.s + T.L / 2) - T.L / 2; if (u > r.len) { y = rampY(T, r, u, h.d); } else if (rc > .12 && u > 0) { const c = max(0, rc - .7); y += c; cls |= 32; } }
    }
    gi[i] = y; S.gy[i] = h.y + (h.ri >= 0 ? h.r : 0); const ed = h.kerb ? 1 : sstep(8.95, 9.5, abs(h.d)) * .8; edge = max(edge, ed); S.q[i] = rough(h.s, h.d, ed) * clamp(e.v / 12, 0, 1);
  }
  S.rough = damp(S.rough, edge * clamp(e.v / 25, 0, 1), 20, nw);
  if (ex > 0) for (let i = 0; i < 4; i++) gi[i] += ex;
  // 2. the plane through the four contacts carries the car
  let Y, P, R; const mF = (gi[0] + gi[1]) / 2, mR = (gi[2] + gi[3]) / 2, tP = (mF - mR) / wb, tR = (gi[0] + gi[2] - gi[1] - gi[3]) / (2 * tw), tY = (mF + mR) / 2 - tP * zm;
  if (fl) { // in the air: the nose follows the flight, then lines up with the road just before touchdown, rear wheels first
    const v = e.vy || 0, hh = e.y - (e.gy ?? e.y), tl = v < 0 ? hh / max(-v, 1) : 9, near = 1 - sstep(.05, .38, tl), k = near > 0 ? 3 + near * 15 : 2.4, want = near > 0 ? tP + .025 : clamp(v / max(e.v, 20) * .8, -.10, .14);
    Y = e.y + crown(e.d); if (fresh) { P = tP; R = tR; } else { P = damp(S.fP, want, k, dt); R = damp(S.fR, tR, near > 0 ? k : 1.2, dt); }
    for (let i = 0; i < 4; i++) Y = max(Y, S.gy[i] - P * zi[i] - R * xi[i] - BUMP * .6); S.eY = S.eP = S.eR = 0;
  } else {
    if (!fresh && cls !== S.cls && ((cls | S.cls) & 63)) { S.eY = clamp(S.fY + S.dY * dt - tY, -2, 2); S.eP = clamp(S.fP - tP, -.4, .4); S.eR = clamp(S.fR - tR, -.5, .5); if (S.cls & 1) { S.eY = 0; } } // the ground under the car changed in one step (ramp edge, landing): ease over it
    if (fresh) S.eY = S.eP = S.eR = 0; const k = exp(-13 * dt); S.eY *= S.eY < 0 ? k * k * k : k; S.eP *= k; S.eR *= k; Y = tY + S.eY; P = tP + S.eP; R = tR + S.eR;
  }
  S.cls = cls; S.air = fl ? 1 : 0;
  // 3. sprung body: four spring-dampers push it, the road moves underneath, inertia pitches and rolls it
  const wantA = clamp((e.v - S.pv) / nw, -24, 14), rate = clamp(Math.atan2(sin(e.dir - S.pd), cos(e.dir - S.pd)) / nw, -2, 2); S.pv = e.v; S.pd = e.dir; if (fresh) { S.ax = S.ay = 0; } else { S.ax = damp(S.ax, fl ? 0 : e.own && !e.fin && e.acc !== undefined ? clamp(e.acc, -24, 16) : wantA, 11, dt); S.ay = damp(S.ay, fl ? 0 : clamp(rate * e.v, -42, 42), 10, dt); }
  if (fresh) { S.Y = Y; S.P = P; S.R = R; S.vY = S.vP = S.vR = S.dY = S.dP = S.dR = 0; }
  else {
    const N = clamp(Math.ceil(dt * 125), 1, 6), h = dt / N, vy = clamp((Y - S.fY) / nw, -40, 40), vp = clamp((P - S.fP) / nw, -3, 3), vr = clamp((R - S.fR) / nw, -4, 4), C = 2 * ZC * sqrt(W2), mp = S.ax * .56 / RHOP, mr = S.ay * .28 / RHOR; if (fl && !S.wasAir) { S.vY = max(S.vY, vy); }
    for (let n = 1; n <= N; n++) {
      const t = n / N, fy = S.fY + (Y - S.fY) * t, fp = S.fP + (P - S.fP) * t, fr = S.fR + (R - S.fR) * t; let a = 0, ap = mp, ar = mr - ARB * W2 * (S.R - fr) * .5;
      for (let i = 0; i < 4; i++) { const x = xi[i], z = zi[i], c = fy + fp * z + fr * x + S.q[i] - S.Y - S.P * z - S.R * x, cv = vy + vp * z + vr * x - S.vY - S.vP * z - S.vR * x; let f = (W2 * c + C * cv) / 4; if (!fl && f < -G4) f = -G4; a += f; ap += f * z / RHOP; ar += f * x / RHOR; }
      S.vY += a * h; S.vP += ap * h; S.vR += ar * h; S.Y += S.vY * h; S.P += S.vP * h; S.R += S.vR * h;
      const top = .055, bot = -.058, y = S.Y - fy; if (y < bot) { S.bottom = max(S.bottom, clamp((vy - S.vY) / 7, 0, 1)); S.Y = fy + bot; if (S.vY < vy) S.vY = vy + min((vy - S.vY) * .04, .2); } else if (y > top) { S.Y = fy + top; if (S.vY > vy) S.vY = vy; }
      const p = S.P - fp, r = S.R - fr; if (abs(p) > .040) { S.P = fp + .040 * Math.sign(p); if ((S.vP - vp) * p > 0) S.vP = vp; } if (abs(r) > .052) { S.R = fr + .052 * Math.sign(r); if ((S.vR - vr) * r > 0) S.vR = vr; }
    }
    S.dY = vy; S.vy = S.vY - vy;
  }
  S.wasAir = fl; S.fY = Y; S.fP = P; S.fR = R; S.bottom *= exp(-4 * dt); S.heave = S.Y - Y; S.pitch = S.P - P; S.roll = S.R - R;
  // 4. put it all on screen
  const sP = clamp(P, -.9, .9), sR = clamp(R / sqrt(1 - sP * sP), -.9, .9); g.position.y = Y; g.rotation.x = -Math.asin(sP); g.rotation.z = Math.asin(sR); g.updateMatrix(); const cc = sqrt(1 - sP * sP) * sqrt(1 - sR * sR);
  for (let i = 0; i < 4; i++) {
    const w = wh[i], base = Y + P * zi[i] + R * xi[i], up = clamp((S.gy[i] - base) / cc, -DROOP, BUMP); let y = S.wy[i]; const free = up <= -DROOP + 1e-4 || fl; y = free ? max(fresh ? up : damp(y, -DROOP, 11, dt), up) : up; S.wy[i] = y; S.contact[i] = y - up < .004 && (S.gy[i] - base) / cc > -DROOP - .004 ? 1 : 0; w.position.y = w.userData.y0 + y;
    S.lift[i] = max(0, base + cc * y - S.gy[i]); S.tx[i] = xi[i]; S.tz[i] = zi[i];
    S.comp[i] = y - S.heave - S.pitch * zi[i] - S.roll * xi[i]; S.load[i] = S.contact[i] ? max(0, 1 + S.comp[i] * W2 / (4 * G4)) : 0;
  }
  const soft = e.own && race.inside === 2 ? .45 : 1; b.position.y = S.heave; b.rotation.set(-S.pitch * soft, 0, S.roll * soft); if (e.own) e.bump = race.inside === 2 ? clamp(S.heave * .35, -.02, .02) : 0;
  // the ground under the car, for its shadow
  if (fl) { S.gp.set(e.x, tY, e.z); S.ge.set(-Math.asin(clamp(tP, -.9, .9)), g.rotation.y, Math.asin(clamp(tR, -.9, .9)), 'YXZ'); S.gm.compose(S.gp, S.gq.setFromEuler(S.ge), one); } else S.gm.copy(g.matrix);
  for (let i = 0; i < 4; i++) S.q[i] = fl ? (S.gy[i] - (tY + tP * zi[i] + tR * xi[i])) : S.gy[i] - (Y + P * zi[i] + R * xi[i]);
}
ON.step.push(race => { for (const q of race.tr) if (!q.off) q.y += crown(q.d); }); // traffic stands on the drawn road, which is 3 cm higher in the middle
ON.carFrame.push((race, e, dt, far) => {
  const g = e.model.g, T = race.T, k = race.q.tier; shade(race, e, dt); if (e.wreck) { if (e.sus) e.sus.n = -1; const up = max(0, 1 - 2 * (g.quaternion.x ** 2 + g.quaternion.z ** 2)); g.position.y += .03 + .03 * up; const r = e.model.body.rotation; r.x = damp(r.x, 0, 6, dt); r.z = damp(r.z, 0, 6, dt); return; }
  if (e.own || race.menu || far < (k > 2 ? 200 : k > 1 ? 120 : 65)) { suspend(race, e, dt); race.fx.wh = e.sus; } else { g.position.y += crown(e.d); g.updateMatrix(); }
});
ON.frame.push((race, dt) => { const e = race.my; if (race.rc?.keep) { race.cam.position.copy(race.rc.raw); race.rc.keep = 0; } // the wreck camera glides on from its own last place, not from the corrected one
  if (e && !e.wreck && e.sus?.n !== frameN && !e.model.g.visible) suspend(race, e, dt); frameN++; }); // own car is hidden in the driver's seat, but the seat still moves with it
ON.race.push(race => { frameN += 10; race.rc = { f: 1, l: 0, v: undefined, tv: 0, raw: new V3(), keep: 0 }; });

// ---- sun ---------------------------------------------------------------------------------------------------------
function farH(w, x, z) { const D = w.fH.image.data, u = clamp((x + 6144) / 48, 0, 255.9), v = clamp((z + 6144) / 48, 0, 255.9), i = u | 0, j = v | 0, a = u - i, b = v - j, k = j * 257 + i; return (D[k] * (1 - a) + D[k + 1] * a) * (1 - b) + (D[k + 257] * (1 - a) + D[k + 258] * a) * b; }
// 0 = behind a mountain, 1 = in the open; soft over the width of the sun
export function sunRay(w, x, y, z) {
  const d = w.sun, T = w.track; let c = 1; for (let t = 5; t < 6000; t += max(3, t * .07)) { const px = x + d.x * t, py = y + d.y * t, pz = z + d.z * t; if (py > T.fhi && py > T.hi) break; const n = max(abs(px), abs(pz)) < 1016; if (!n && max(abs(px), abs(pz)) > 6000) break; c = min(c, (py - (n ? w.height(px, pz) : farH(w, px, pz))) / t); if (c < -.02) return 0; } return sstep(-.008, .010, c);
}
// baked sun mask read smoothly (it is 4 m wide per dot, read dot by dot it makes cars blink at shadow edges)
function maskAt(w, x, z) { const M = w.maskPx, u = clamp((x + 1024) / 4 - .5, 0, 510.99), v = clamp((z + 1024) / 4 - .5, 0, 510.99), i = u | 0, j = v | 0, a = u - i, b = v - j, k = (j * 512 + i) * 4 + 2; return ((M[k] * (1 - a) + M[k + 4] * a) * (1 - b) + (M[k + 2048] * (1 - a) + M[k + 2052] * a) * b) / 255; }
function shade(race, e, dt) { const w = race.world, c = e.model.u.uCar.value, raw = w.mask(e.x, e.z, 2), m = maskAt(w, e.x, e.z); e.sv = e.sv === undefined ? m : damp(e.sv, m, 14, dt); const tun = race.T.at(e.s, o1).tun; c.x = .88 * e.sv * (1 - tun) * (o1.f === '3' ? .25 : 1); }

// ---- camera ------------------------------------------------------------------------------------------------------
const A = new V3(), P0 = new V3(), D0 = new V3(), D1 = new V3(), Qd = new THREE.Quaternion();
const roof = d => 3 + 5.1 * sqrt(max(0, 1 - (d / 10.35) ** 2)), arch = (T, s) => { for (let k = -8; k <= 8; k += 8) if (T.f[floor(T.mod(s + k) / T.st) % T.n] === '1') return true; return false; };
// Another car or a lorry where the camera wants to be: the camera climbs over its roof (it starts early, so there is no jump). Cars that only pass between are left alone.
let near = 1; // how far to pull in as well when the thing is tall
function over(x, y, z, yaw, hl, hw, h) { const s = sin(yaw), c = cos(yaw), dx = P0.x - x, dz = P0.z - z, a = max(abs(dx * s + dz * c) - hl, 0), b = max(abs(dx * c - dz * s) - hw, 0); if (a > 4 || b > .8) return 0; const up = y + h + .38 - P0.y; if (up <= 0 || up >= 3) return 0; const k = (1 - sstep(.5, 4, a)) * (1 - sstep(.25, .8, b)); if (h > 1.6) near = min(near, 1 - .38 * k * sstep(.2, 1, up)); return up * k; }
function climb(race, me) {
  let l = 0; near = 1; for (const c of race.cars) if (c !== me && !c.wreck && abs(c.x - P0.x) < 8 && abs(c.z - P0.z) < 8) l = max(l, over(c.x, c.y, c.z, c.yaw, 2.25, .98, 1.25));
  for (const q of race.tr) { if (q.off || q.hit && q.hit.t > 5) continue; const b = q.hit?.B.p, x = b ? b.x : q.x, z = b ? b.z : q.z; if (abs(x - P0.x) > 11 || abs(z - P0.z) > 11) continue; const D = TDIM[q.kind]; l = max(l, over(x, b ? b.y - D[2] / 2 : q.y, z, q.h, D[0] / 2, D[1] / 2, D[2])); } return l;
}
ON.cam.push((race, C, dt) => {
  const w = race.world, T = race.T, rc = race.rc, e = race.my || race.order[0], P = C.position; if (!rc || !e) return;
  if (!race.menu && race.inside !== 2 && race.inside !== true) {
    A.set(e.x, e.y + 1.05, e.z); if (e.wreck) A.set(e.wreck.b.p.x, e.wreck.b.p.y + .6, e.wreck.b.p.z);
    if (race.wasTv) { // TV cameras stand still or fly: cut to another one when a mountain or the tunnel hides the car
      let bad = 0; const tc = arch(T, e.s), L = T.locate(P.x, P.z, e.s), pc = arch(T, L.s) && abs(L.d) < 11 && P.y < T.pos(L.s, 0, o1).y + 9; if (tc && !pc) bad = race.tvc?.heli ? 1 : 0; else if (!tc && !pc) for (let k = 1; k < 9 && !bad; k++) { const t = k / 9; if (w.height(A.x + (P.x - A.x) * t, A.z + (P.z - A.z) * t) > A.y + (P.y - A.y) * t + .1) bad = 1; }
      rc.tv = bad ? rc.tv + dt : 0; if (rc.tv > (race.tvc?.heli ? .12 : .8)) { rc.tv = 0; if (race.tvc?.heli) race.tvc.t = -1; else race.tvc = null; } rc.f = 1; rc.l = 0;
    } else {
      const y0 = P.y; P0.copy(P); if (e.wreck) { rc.raw.copy(P); rc.keep = 1; } const q = T.locate(P0.x, P0.z, e.s); let qs = q.s, qd = q.d;
      if (abs(qd) > HW + .05) { T.pos(qs, Math.sign(qd) * HW, o1); P0.x = o1.x; P0.z = o1.z; qd = Math.sign(qd) * HW; }
      // road, ramps and hillside between the car and the camera
      const ds = race.ds(qs, e.s), rk = T.pos(qs, qd, o1).y, inT = arch(T, qs) || arch(T, e.s); let need = 0, hard = 0, fh = 1; const f0 = o1.f;
      for (let k = 1; k <= 5; k++) { const t = k / 5, s = e.s + ds * t, d = e.d + (qd - e.d) * t, x = A.x + (P0.x - A.x) * t, z = A.z + (P0.z - A.z) * t, y = A.y + (P0.y - A.y) * t, r = max(T.ramp(s, d), .75 * max(T.ramp(s, d - .9), T.ramp(s, d + .9)) * (k > 2 ? 1 : 0)); let gr = T.pos(s, d, o1).y; if (!inT) gr = max(gr, w.height(x, z)); need = max(need, (gr + r + (k === 5 ? .72 : .32) - y) / t); const n = (gr + T.ramp(s, d) + .28 - y) / t; if (n > 2.6) fh = min(fh, max(t - .2, .4)); else hard = max(hard, n); }
      if (e.wreck) { const r = hypot(P0.x - A.x, P0.z - A.z); if (r < 5) need = max(need, sqrt(25 - r * r) * .7); } // squeezed against the rail beside the wreck: look down on it
      need = min(max(need, min(climb(race, e), e.wreck ? 2 : .7)), 3);
      if (race.cutNow || race.rcSnap !== race.camMode) { race.rcSnap = race.camMode; rc.f = fh; rc.l = need; }
      rc.f = damp(rc.f, fh, fh < rc.f ? 14 : 3, dt); rc.l = damp(rc.l, need, need > rc.l ? 13 : 3.2, dt); const f = rc.f, l = max(rc.l, hard);
      P0.y += l; let fx = f < 1 ? A.x + (P0.x - A.x) * f : P0.x, fz = f < 1 ? A.z + (P0.z - A.z) * f : P0.z, fy = A.y + (P0.y - A.y) * f + (1 - f) * 1.7;
      if (inT) fy = min(fy, rk + roof(abs(qd) + .4) - .45); else if (f0 === '3') fy = min(fy, rk + 6.0);
      if (abs(fx - P.x) + abs(fz - P.z) + abs(fy - y0) > .002) { const ca = race.rig && race.rig.key !== 'intro' ? race.rig.ca : race.ca; D0.copy(ca).sub(P).normalize(); P.set(fx, fy, fz); D1.copy(ca).sub(P).normalize(); C.quaternion.premultiply(Qd.setFromUnitVectors(D0, D1)); }
    }
  } else rc.f = 1, rc.l = 0;
  // whatever moved the camera: slide the picture so that the car's tyres stay above the speedometer
  if (race.rig && race._asp && !race.menu && !e.wreck && !race.wasTv && (race.rig.key === 'chase' || race.rig.key === 'far')) {
    C.updateMatrixWorld(); const bk = Math.sign((P.x - e.x) * sin(e.yaw) + (P.z - e.z) * cos(e.yaw)) || -1; D0.set(e.x + sin(e.yaw) * 1.7 * bk, e.y, e.z + cos(e.yaw) * 1.7 * bk).project(C); const y = .5 - D0.y / 2, lim = race.rig.floor() + .012; if (D0.z < 1 && y > lim) race.view(C, 0, min((race.rig.vs || 0) + y - lim, .48));
  }
  { const g = race.ghost?.m?.g; if (g?.visible) g.position.y += .027; } // the ghost car, onto the drawn road
  // sun: how much of it the camera sees over the mountains (fades the light shafts)
  const L = T.locate(P.x, P.z, e.s), st = T.at(L.s, o1), cov = race.menu ? 0 : abs(L.d) < 11 ? st.f === '3' ? .8 : clamp(st.tun * 1.4, 0, 1) : 0, v = sunRay(w, P.x, P.y, P.z) * (1 - cov); rc.v = rc.v === undefined || race.cutNow ? v : damp(rc.v, v, 7, dt); SUN.vis = rc.v;
});
