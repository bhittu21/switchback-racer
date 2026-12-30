// Potential flow: the air around the cars.
// Each body is a set of sources, sinks and one doublet inside its real outline, mirrored left/right and below the road, so the road
// plane is a streamline by construction. Strengths are solved once so that no air passes through the skin. Behind the body come a
// wake that is dragged along and a pair of trailing vortices. All of it is visual, except the slipstream value of the player's own car.
import { ON } from './plug.js';
import { THREE, clamp, damp, sstep } from './core.js';
import { TDIM } from './cars.js'; // read only while a race runs: the two files import each other
const PI4 = 1 / (4 * Math.PI), K = 16;
// where the sources sit inside the body: along (-1 tail .. 1 nose), sideways, up, as parts of the local size
export const SRC = [[-.73, .35, .31], [-.73, .54, .30], [-.81, .30, .67], [-.67, .28, .37], [-.05, .37, .72], [.54, .46, .73], [.58, .43, .72], [.71, .30, .22], [.75, .06, .29], [.78, .41, .28]], NS = SRC.length;
// ---- bodies --------------------------------------------------------------
// Car space as everywhere: +z forward, +x left, y up. b/h: half width and height at K stations from tail (z0) to nose (z1).
export class Shape {
  constructor(z0, z1, b, h) {
    this.z0 = z0; this.z1 = z1; this.b = Float32Array.from(b); this.h = Float32Array.from(h); this.W = Math.max(...b); this.H = Math.max(...h); this.zc = (z0 + z1) / 2; this.a = (z1 - z0) / 2; this.g = new Float64Array(3); this.fit();
    const k = 2; this.cx = this.b[k] * .80; this.cy = Math.max(this.h[k], this.h[k + 1]) * .80; // vortex cores leave the rear corners
  }
  at(p, z) { const u = clamp((z - this.z0) / (this.z1 - this.z0), 0, 1) * (K - 1), i = Math.min(u | 0, K - 2), f = u - i, q = (z - this.zc) / (this.a * 1.001); return (p[i] + (p[i + 1] - p[i]) * f) * Math.sqrt(Math.max(1 - q ** 10, 1e-4)); }
  // < 1 inside, 1 on the skin
  F(x, y, z) { if (z <= this.z0 || z >= this.z1) return 9; const X = Math.abs(x) / this.at(this.b, z), Y = Math.abs(y) / this.at(this.h, z); return X * X * X + Y * Y * Y; }
  fit() {
    const st = [], n = NS + 1; for (const [f, bx, hy] of SRC) { const z = this.zc + f * this.a; st.push([bx * this.at(this.b, z), hy * this.at(this.h, z), z]); }
    this.st = st; const A = Array.from({ length: n }, () => new Float64Array(n + 1)), row = new Float64Array(n + 1), o = this.g, add = w => { for (let i = 0; i < n; i++) for (let j = 0; j <= n; j++) A[i][j] += row[i] * row[j] * w; }, e = 1e-3;
    // air on the skin must move with the skin: grad(phi).n = n.z for a body moving at speed 1
    for (let i = 0; i < 26; i++) for (let j = 0; j < 9; j++) { const z = this.zc - Math.cos(Math.PI * (i + .5) / 26) * this.a, t = (j + .3) / 9 * Math.PI / 2, x = this.at(this.b, z) * Math.cos(t) ** (2 / 3), y = this.at(this.h, z) * Math.sin(t) ** (2 / 3); let nx = this.F(x + e, y, z) - this.F(x - e, y, z), ny = this.F(x, y + e, z) - this.F(x, y - e, z), nz = this.F(x, y, Math.min(z + e, this.z1 - 1e-6)) - this.F(x, y, Math.max(z - e, this.z0 + 1e-6)); const l = Math.hypot(nx, ny, nz) || 1; nx /= l; ny /= l; nz /= l;
      for (let q = 0; q < NS; q++) { this.unit(st[q], 0, x, y, z, o); row[q] = o[0] * nx + o[1] * ny + o[2] * nz; } this.unit(null, 1, x, y, z, o); row[NS] = o[0] * nx + o[1] * ny + o[2] * nz; row[n] = nz; add(1); }
    row.fill(1); row[NS] = row[n] = 0; add(400); // a closed body: sources and sinks cancel
    let tr = 0; for (let i = 0; i < n; i++) tr += A[i][i]; for (let i = 0; i < n; i++) A[i][i] += tr / n * 1e-7;
    for (let i = 0; i < n; i++) { let p = i; for (let r = i + 1; r < n; r++) if (Math.abs(A[r][i]) > Math.abs(A[p][i])) p = r; [A[i], A[p]] = [A[p], A[i]]; for (let r = 0; r < n; r++) if (r !== i) { const f = A[r][i] / A[i][i]; for (let c = i; c <= n; c++) A[r][c] -= f * A[i][c]; } }
    const q = A.map((r, i) => r[n] / r[i]); let s = 0; for (let i = 0; i < NS; i++) s += q[i]; const P = this.P = new Float64Array(NS * 4); for (let i = 0; i < NS; i++) P.set([...st[i], (q[i] - s / NS) * PI4], i * 4); this.D = q[NS] * PI4;
  }
  unit(s, dbl, x, y, z, o) { const P = this.P, D = this.D; this.P = dbl ? ZP : UP; if (s) { UP.fill(0); UP.set(s); UP[3] = PI4; } this.D = dbl ? PI4 : 0; this.pot(x, y, z, o); this.P = P; this.D = D; }
  // disturbance velocity for speed 1 along +z
  pot(x, y, z, o) {
    const P = this.P; let u = 0, v = 0, w = 0; for (let i = 0; i < P.length; i += 4) { const q = P[i + 3]; if (!q) continue; const dz = z - P[i + 2], a = x - P[i], b = x + P[i], c = y - P[i + 1], d = y + P[i + 1], z2 = dz * dz, a2 = a * a, b2 = b * b, c2 = c * c + z2, d2 = d * d + z2; let r = a2 + c2; const k1 = q / (r * Math.sqrt(r)); r = b2 + c2; const k2 = q / (r * Math.sqrt(r)); r = a2 + d2; const k3 = q / (r * Math.sqrt(r)); r = b2 + d2; const k4 = q / (r * Math.sqrt(r)); u += a * (k1 + k3) + b * (k2 + k4); v += c * (k1 + k2) + d * (k3 + k4); w += dz * (k1 + k2 + k3 + k4); }
    if (this.D) { const dz = z - this.zc, yc = this.H * .42; for (let e = -1; e < 2; e += 2) { const c = y + e * yc, r2 = x * x + c * c + dz * dz, r = Math.sqrt(r2), k = this.D / (r2 * r), m = 3 * dz / r2; u -= k * m * x; v -= k * m * c; w -= k * (m * dz - 1); } }
    o[0] = u; o[1] = v; o[2] = w; return o;
  }
  // how much of the car's speed the air behind it has taken on (0..1)
  drag(x, y, z) { const d = this.z0 - z; if (d < -.35) return 0; const g = Math.cbrt(1 + Math.max(d, 0) * .30), sx = this.W * .74 * g, sy = this.H * .72 * g, s = sstep(-.35, 1.1, d); return .84 * s / (g * g) * Math.exp(-(x * x) / (2 * sx * sx) - (y * y) / (2 * sy * sy)); }
  // two trailing vortices and their mirror images: air rises between them, as behind a car with downforce
  vort(x, y, z, o) { const d = this.z0 + .5 - z; if (d < 0) return; const G = .050 * this.W * sstep(0, 1.5, d) * Math.exp(-d * .035), rc = .05 + d * .006, X = this.cx + d * .012, Y = this.cy + d * .012; for (let e = -1; e < 2; e += 2) for (let m = -1; m < 2; m += 2) { const a = x - e * X, b = y - m * Y, k = -e * m * G / (a * a + b * b + rc); o[0] -= k * b; o[1] += k * a; } }
  // everything together, car space, speed 1. Returns 1 when the point is inside the body.
  all(x, y, z, o) { const f = z > this.z0 && z < this.z1 && y < this.H && x < this.W && x > -this.W ? this.F(x, y, z) : 9; if (f < 1) { const X = x / this.W, Y = y / this.H, l = Math.hypot(X, Y) || 1; o[0] = .35 * X / l; o[1] = .35 * Y / l; o[2] = .55; return 1; } this.pot(x, y, z, o); const w = this.drag(x, y, z); if (w > .004) o[2] += w * (1 - o[2]); this.vort(x, y, z, o); return 0; }
}
const UP = new Float64Array(4), ZP = new Float64Array(4), bank = new Map(), tbank = [];
export function box(L, W, H) { const b = [], h = []; for (let i = 0; i < K; i++) { const u = i / (K - 1); b.push(W / 2); h.push(H * (u > .86 ? .72 : 1)); } return new Shape(-L / 2, L / 2, b, h); }
// outline of the real model: highest point and widest point of each slice
Promise.resolve().then(() => ON.geo.push((id, L, sp) => { // after the body is finished
  let z0 = 1e9, z1 = -1e9; const G = ['paint', 'trim', 'glass'].map(k => L[0][k]?.attributes.position).filter(Boolean); for (const p of G) for (let i = 0; i < p.count; i++) { const z = p.getZ(i); if (z < z0) z0 = z; if (z > z1) z1 = z; } const b = new Float32Array(K), h = new Float32Array(K);
  for (const p of G) for (let i = 0; i < p.count; i++) { const u = (p.getZ(i) - z0) / (z1 - z0) * (K - 1), y = p.getY(i), x = Math.abs(p.getX(i)); for (const k of [Math.floor(u), Math.ceil(u)]) { if (y > h[k]) h[k] = y; if (x > b[k] && y < sp.h * .6) b[k] = x; } }
  const sm = a => a.map((v, i) => Math.max(v * .5 + ((a[i - 1] ?? v) + (a[i + 1] ?? v)) * .25, .3)); bank.set(id, { shape: new Shape(z0 - .03, z1 + .03, sm(b), sm(h).map(v => v + .02)), geo: null });
}));
const shapeOf = c => c.spec ? bank.get(c.spec.id)?.shape : (tbank[c.kind] ??= box(...TDIM[c.kind]));
// ---- the field in the world ------------------------------------------------
// Moving bodies near the player, refreshed once per frame: x y z sin cos speed slope bank
const MAX = 8, A = Array.from({ length: MAX }, () => ({ c: null, S: null, x: 0, y: 0, z: 0, s: 0, k: 1, v: 0, g: 0, b: 0, car: false })), lo = new Float64Array(3); let nA = 0, time = 0;
function place(a, c) { a.c = c; a.S = shapeOf(c); a.car = !!c.spec; const yaw = a.car ? c.yaw : c.h + (c.dir < 0 ? Math.PI : 0); a.x = c.x; a.y = c.y; a.z = c.z; a.s = Math.sin(yaw); a.k = Math.cos(yaw); a.v = a.car ? c.v * Math.cos(c.slip || 0) : c.v; return a; }
// adds the air set in motion by body a to out (world space). R > 1: as if the body were R times larger, for light things far off.
function sample(a, x, y, z, out, R) { const dx = x - a.x, dz = z - a.z, S = a.S, i = 1 / R, lz = dx * a.s + dz * a.k, lx = dx * a.k - dz * a.s, ly = Math.max(y - a.y - a.g * lz + a.b * lx, 0); const hit = S.all(lx * i, ly * i, lz * i, lo), v = a.v; const u = lo[0] * v, w = lo[2] * v; out.x += u * a.k + w * a.s; out.z += w * a.k - u * a.s; out.y += lo[1] * v + a.g * w - a.b * u; return hit; }
const one = { c: null, S: null, x: 0, y: 0, z: 0, s: 0, k: 1, v: 0, g: 0, b: 0, car: false };
export function velocity(car, x, y, z, out, R = 1) { out.x = out.y = out.z = 0; if (!shapeOf(car)) return out; place(one, car); sample(one, x, y, z, out, R); return out; }
// air speed at a point from every body around, with the unrest of the wakes. Returns 1 inside a car.
export function air(x, y, z, out, R = 1) {
  out.x = out.y = out.z = 0; let hit = 0; const lim = 15 * R; for (let i = 0; i < nA; i++) { const a = A[i], dx = x - a.x, dz = z - a.z, al = dx * a.s + dz * a.k; if (al > lim || al < -34 || Math.abs(dx * a.k - dz * a.s) > lim * .6 || y > a.y + 7 * R) continue; hit |= sample(a, x, y, z, out, R); }
  const e = Math.abs(out.x) + Math.abs(out.z); if (e > 2) { const q = Math.min(e, 45) * .16, t = time * 7; out.x += q * Math.sin(z * 1.9 + y * 2.7 + t); out.z += q * Math.sin(x * 2.1 - y * 2.3 - t * .8); out.y += q * .8 * Math.sin(x * 1.7 + z * 1.6 + t * 1.2); } return hit;
}
// ---- slipstream ------------------------------------------------------------
// The wake follows the road, so distance is measured along it, and sideways from where the car ahead was when it was here.
function slip(race, dt) {
  const e = race.my; if (!e) return; let w = 0; const look = c => { const v = c.spec ? c.v : c.dir * c.v; if (v < 15 || c.wreck || c.hit || c.off) return; const d = race.ds(c.s, e.s); if (d < 3 || d > 70) return; const S = shapeOf(c); if (!S) return; const D = S.zc - S.a - (d - (e.spec ? shapeOf(e)?.a || 2.2 : 2.2)), x = e.d - (c.d - clamp((c.vd || 0) / v, -.2, .2) * d); w = Math.max(w, S.drag(x, .5, Math.min(D, S.z0 - 1.2)) * Math.min(v / 60, 1)); };
  if (!e.wreck && !e.air && race.t > 0) { for (const c of race.cars) if (c !== e) look(c); for (const q of race.tr) look(q); }
  e.tow = damp(e.tow || 0, clamp((w - .05) / .40, 0, 1) * clamp((e.v - 20) / 25, 0, 1), 4, dt); if (e.tow < .002) e.tow = 0;
}
// ---- pictures ----------------------------------------------------------------
// Streamlines round one type of car, traced through the field once. The shader sends short wisps along them at the speed of the air.
const TAIL = 20;
function lines(S) {
  const P = [], T = [], N = [], ix = [], o = new Float64Array(3), R = i => { const v = Math.sin(i * 91.7 + 3.1) * 43758.5; return v - Math.floor(v); };
  const step = (p, h) => { S.all(p[0], Math.max(p[1], .02), p[2], o); let u = o[0], v = o[1], w = o[2] - 1; const l = Math.max(Math.hypot(u, v, w), .12), m = h / l * .5; S.all(p[0] + u * m, Math.max(p[1] + v * m, .02), p[2] + w * m, o); u = o[0]; v = o[1]; w = o[2] - 1; const L = Math.max(Math.hypot(u, v, w), .12); p[0] += u / L * h; p[1] = Math.max(p[1] + v / L * h, .03); p[2] += w / L * h; for (let g = 0; g < 8 && S.F(p[0], p[1], p[2]) < 1.12; g++) { p[0] += p[0] / S.W * .03; p[1] += p[1] / S.H * .03; } return Math.abs(h) / L; };
  const emit = (pts, rnd, kind) => { const b = P.length / 3; pts.forEach((p, i) => { const q = pts[Math.min(i + 1, pts.length - 1)], r = pts[Math.max(i - 1, 0)], dx = q[0] - r[0], dy = q[1] - r[1], dz = q[2] - r[2], l = Math.hypot(dx, dy, dz) || 1; for (const e of [1, -1]) { P.push(p[0], p[1], p[2]); T.push(dx / l * 127, dy / l * 127, dz / l * 127, e * 127); N.push(p[3], rnd, kind + .999 * i / pts.length); } if (i) { const v = b + i * 2; ix.push(v - 2, v - 1, v, v, v - 1, v + 1); } }); };
  // start on an arch round the middle of the car, just off the skin, and go both ways
  const n = 34; for (let i = 0; i < n; i++) { const t = (.06 + .88 * (i + .5) / n) * Math.PI, z = S.zc + (R(i) - .6) * S.a * .5, k = 1.05 + .30 * R(i + 50) ** 2, c = Math.cos(t), s = Math.sin(t), p0 = [Math.sign(c) * Math.abs(c) ** (2 / 3) * S.at(S.b, z) * k, s ** (2 / 3) * S.at(S.h, z) * k, z]; const f = [], b = []; let p = [...p0], tau = 0; while (p[2] < S.z1 + 2.2 && f.length < 12) { for (let q = 0; q < 4; q++) tau -= step(p, -.13); f.push([p[0], p[1], p[2], tau]); } p = [...p0]; tau = 0; while (p[2] > S.z0 - 7.5 && b.length < 22) { for (let q = 0; q < 3; q++) tau += step(p, p[2] < S.z0 ? .19 : .14); b.push([p[0], p[1], p[2], tau]); } emit([...f.reverse(), [...p0, 0], ...b], R(i + 9), 0); }
  // the torn air behind: starts round the edge of the tail
  for (let i = 0; i < 14; i++) { const t = (.05 + .9 * (i + .5) / 14) * Math.PI, c = Math.cos(t), z = S.z0 - .1, p = [Math.sign(c) * Math.abs(c) ** .7 * S.b[1] * (.55 + .5 * R(i + 70)), Math.sin(t) ** .7 * S.h[1] * (.45 + .6 * R(i + 80)), z], a = [[...p, 0]]; let tau = 0; while (p[2] > S.z0 - TAIL && a.length < 26) { for (let q = 0; q < 3; q++) tau += step(p, .27); a.push([...p, tau]); } emit(a, R(i + 33), 1); }
  // vapour off the rear corners, wound round the vortex cores
  for (const e of [1, -1]) for (let k = 0; k < 2; k++) { const p = [e * (S.cx + (k ? .10 : -.02)), S.cy + (k ? .02 : .10), S.z0 + .30], a = [[...p, 0]]; let tau = 0; while (p[2] > S.z0 - TAIL && a.length < 34) { for (let q = 0; q < 3; q++) tau += step(p, .20); a.push([...p, tau]); } emit(a, .2 + .5 * k + e * .1, 2); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('tn', new THREE.BufferAttribute(new Int8Array(T), 4, true)); g.setAttribute('ln', new THREE.Float32BufferAttribute(N, 3)); g.setIndex(ix); return g;
}
const blend = { transparent: true, depthWrite: false, premultipliedAlpha: true, blending: THREE.NormalBlending, side: THREE.DoubleSide, toneMapped: false };
const streamMat = () => new THREE.ShaderMaterial({ ...blend, uniforms: { uPh: { value: 0 }, uT: { value: 0 }, uO: { value: new THREE.Vector3() }, uC: { value: new THREE.Color() }, uB: { value: new THREE.Vector4() }, uPx: { value: .002 } }, vertexShader: `attribute vec4 tn;attribute vec3 ln;uniform float uPh,uT,uPx;uniform vec3 uO;uniform vec4 uB;varying vec2 k;
  void main(){vec3 p=position;float kd=floor(ln.z),f=fract(ln.z)/.999,bk=max(uB.z-p.z,0.);p.x+=uB.x*bk*bk*.5-uB.y*bk;float am=min(bk*.05,.40)*(kd>1.5?.4:1.);p.x+=am*sin(p.z*.62+uT*9.+ln.y*40.);p.y+=am*.6*sin(p.z*.47+uT*7.+ln.y*70.);
  float q=(ln.x-uPh)/24.+ln.y*7.,c=floor(q),u=q-c,h=fract(sin(mod(c,64.)*12.99+ln.y*78.2)*4375.5);float a=smoothstep(.35,.85,u)*smoothstep(1.,.86,u)*step(.45,h)*(.35+.65*h);
  a=kd<.5?a*uO.x*.55*smoothstep(0.,.14,f)*smoothstep(1.,.62,f):kd<1.5?a*uO.y*smoothstep(0.,.05,f)*(1.-f):uO.z*smoothstep(0.,.03,f)*pow(1.-f,1.6)*(.65+.35*sin(ln.x*2.1-uPh*2.1+ln.y*9.));
  vec4 v=modelViewMatrix*vec4(p,1.);vec3 t=mat3(modelViewMatrix)*tn.xyz;float D=max(-v.z,.05);vec3 n=normalize(cross(t,v.xyz)+vec3(0.,1e-5,0.));float w=kd<.5?.018+bk*.030:kd<1.5?.050+bk*.045:.016+bk*.018,m=D*uPx*.8;a*=min(1.,w/m)*(kd<.5?1./(1.+bk*.9):1.)*smoothstep(uB.w,uB.w*2.6,D)*smoothstep(95.,45.,D);v.xyz+=n*sign(tn.w)*max(w,m)*1.6;k=vec2(sign(tn.w),a);gl_Position=projectionMatrix*v;if((kd<.5?uO.x:kd<1.5?uO.y:uO.z)<.004)gl_Position=vec4(2.,2.,2.,1.);}`, fragmentShader: 'varying vec2 k;uniform vec3 uC;void main(){float s=1.-k.x*k.x;float a=k.y*s*s;gl_FragColor=vec4(uC*a,a*.75);}' });
// Loose things in the air: dust, spray, powder, leaves. One draw call of small quads stretched along their path past the camera.
const moteMat = () => new THREE.ShaderMaterial({ ...blend, uniforms: { uPx: { value: .002 } }, vertexShader: `attribute vec4 ia,ib,ic;uniform float uPx;varying vec4 c;varying vec3 k;
  void main(){vec4 a=viewMatrix*vec4(ia.xyz,1.),b=viewMatrix*vec4(ia.xyz-ib.xyz,1.);float za=min(a.z,-.25),zb=min(b.z,-.25);vec2 d=a.xy/-za-b.xy/-zb;float l=length(d);d=l>1e-5?d/l:vec2(1.,0.);float D=-za,w=max(ia.w,D*uPx*.75);vec4 v=mix(b,a,position.y*.5+.5);v.xy+=(vec2(-d.y,d.x)*position.x+d*position.y*step(ib.w,.5))*w;
  c=ic;c.a*=min(1.,ia.w/(D*uPx*.75))*smoothstep(.7+ia.w*2.,2.2+ia.w*5.,D);k=vec3(position.xy,ib.w);gl_Position=projectionMatrix*v;if(a.z>-.3||c.a<.003)gl_Position=vec4(2.,2.,2.,1.);}`, fragmentShader: 'varying vec4 c;varying vec3 k;void main(){float a;if(k.z>.5)a=step(abs(k.x),1.-k.y*k.y);else{float s=max(1.-dot(k.xy,k.xy),0.);a=s*s;}a*=c.a;if(a<.004)discard;gl_FragColor=vec4(c.rgb*a,a);}' });
let mats = null, mote = null; const V = { x: 0, y: 0, z: 0 }, qo = {};
class Motes {
  constructor(race) {
    const q = race.q, w = race.world.w, n = this.n = Math.round([0, 300, 520, 860][q.tier] * (q.lite ? .6 : 1)); this.leaf = w.snow || w.wet > .9 ? 0 : Math.round(n * .22); this.i = this.leaf; this.T = race.T; this.kind = w.snow ? 3 : w.wet > .4 ? 2 : race.world.ember ? 1 : 0; const f = k => new Float32Array(n * k);
    this.p = f(3); this.v = f(3); this.l = f(1); this.L = f(1); this.s = f(1); this.c = f(4); this.g = f(1); this.r = f(1); this.y = f(1); this.rs = f(1); const g = this.geo = new THREE.InstancedBufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, -1, 1, 0, 1, 1, 0], 3)); g.setIndex([0, 1, 2, 2, 1, 3]); this.B = ['ia', 'ib', 'ic'].map(k => { const a = new THREE.InstancedBufferAttribute(f(4), 4).setUsage(THREE.DynamicDrawUsage); g.setAttribute(k, a); return a; }); g.instanceCount = 0;
    this.m = new THREE.Mesh(g, mote ??= moteMat()); this.m.frustumCulled = false; this.m.renderOrder = 10; race.world.scene.add(this.m); const a = w.night ? .10 : w.gloom ? .42 : .78, E = race.world.ember; this.col = [[a * .62, a * .57, a * .48], [a * .86, a * .55, a * .34], w.night ? [.10, .12, .16] : [a * .86, a * .95, a], w.night ? [.16, .18, .24] : [a * 1.35, a * 1.42, a * 1.5]][this.kind]; this.lc = E ? [[.40, .27, .13], [.50, .36, .18], [.30, .19, .10]] : [[.42, .17, .035], [.50, .30, .05], [.17, .20, .05], [.30, .12, .04]]; this.li = w.night ? .12 : w.gloom ? .5 : 1; for (let i = 0; i < this.leaf; i++) this.l[i] = -1; this.left = 0;
  }
  put(x, y, z, vx, vy, vz, s, life, al, gr, fall) { let i = this.i; for (let k = 0; k < 14 && this.l[i] > 0; k++) i = i + 1 >= this.n ? this.leaf : i + 1; this.i = i + 1 >= this.n ? this.leaf : i + 1; const a = i * 3, b = i * 4, k = .85 + Math.random() * .3, C = this.col; this.p[a] = x; this.p[a + 1] = y; this.p[a + 2] = z; this.v[a] = vx; this.v[a + 1] = vy; this.v[a + 2] = vz; this.l[i] = this.L[i] = life; this.s[i] = s; this.c[b] = C[0] * k; this.c[b + 1] = C[1] * k; this.c[b + 2] = C[2] * k; this.c[b + 3] = al; this.g[i] = gr; this.r[i] = fall; this.y[i] = y; }
  // what the tyres and the low pressure under the car lift off the road
  shed(a, dt, tun, wt) {
    const c = a.c, k = this.kind, S = a.S, v = a.v; if (v < 24 || c.air || c.y - (c.gy ?? c.y) > .4) return; const u = Math.min(v / 90, 1.15), edge = clamp((Math.abs(c.d) - 7.2) * .8, 0, 1), rate = [34 + 90 * edge, 80 + 80 * edge, 120, 135][k] * u * u * (k > 1 ? 1 - tun : 1 - tun * .6) * (a.car ? 1 : .5) * wt; a.c.fq = (a.c.fq || 0) + rate * dt;
    for (; c.fq >= 1; c.fq--) { const R = Math.random(), sd = Math.random() < .5 ? -1 : 1, rear = R < .62, x = sd * (rear ? S.b[2] * (.55 + Math.random() * .45) : S.W + .05 + Math.random() * .7), z = rear ? S.z0 + .55 - Math.random() * .6 : S.z0 + Math.random() * S.a * 1.5, y = .04 + Math.random() * .12, X = a.x + x * a.k + z * a.s, Y = a.y + a.g * z - a.b * x + y, Z = a.z - x * a.s + z * a.k, f = rear ? .30 + Math.random() * .2 : .06, side = (Math.random() - .5) * 2.4, up = rear ? (k === 2 ? 1.5 + Math.random() * 4.5 : .6 + Math.random() * 2.4) : .3 + Math.random();
      const big = Math.random() < [.35, .55, .55, .65][k]; this.put(X, Y, Z, a.s * v * f + a.k * side, up, a.k * v * f - a.s * side, big ? .16 + Math.random() * .16 : .008 + Math.random() * .014, big ? .6 + Math.random() * .7 : .5 + Math.random() * .8, big ? [.09, .34, .30, .50][k] : [.4, .55, .5, .7][k], big ? 1.9 : 0, big ? .2 : k === 2 ? 8 : k === 3 ? 1.2 : 3); }
  }
  leafAt(i, e) { const R = Math.random, sd = R() < .5 ? -1 : 1, s = e.s + (e.v > 5 ? 25 + R() * 110 : R() * 120 - 20), d = sd * (R() < .72 ? 6.9 + R() * 1.75 : R() * 6.8), o = this.T.pos(s, d, qo), a = i * 3, c = this.lc[(R() * this.lc.length) | 0], b = i * 4, k = this.li * (.7 + .6 * R()); this.l[i] = o.f === '1' ? 0 : 1; this.p[a] = o.x; this.p[a + 1] = this.y[i] = o.y + this.T.ramp(s, d) + .03; this.p[a + 2] = o.z; this.v[a] = this.v[a + 1] = this.v[a + 2] = 0; this.s[i] = .028 + R() * .030; this.r[i] = R() * 6.28; this.rs[i] = 0; this.c[b] = c[0] * k; this.c[b + 1] = c[1] * k; this.c[b + 2] = c[2] * k; this.c[b + 3] = 1; this.g[i] = s; }
  update(race, dt, cam) {
    const { p, v, l, L, s, c, g, r } = this, [Ia, Ib, Ic] = this.B, ia = Ia.array, ib = Ib.array, ic = Ic.array, cv = race.cv, sh = 1 / 75, e = race.my || race.cars[0], cd = race._cd, chase = cd && !race.wasTv && !race.inside; let n = 0; const dim = 1 - .6 * (race.tunnel || 0), far = [0, 75, 110, 150][race.q.tier] ** 2;
    for (let i = 0; i < this.n; i++) {
      const a = i * 3, b = i * 4, leaf = i < this.leaf; let al = c[b + 3];
      if (leaf) { if (l[i] < 0 || (l[i] === 0 ? Math.random() < dt : 0)) this.leafAt(i, e); if (l[i] === 0) continue; const back = race.ds(e.s, g[i]); if (back > 60 || back < -170) { if (Math.random() < dt * 6 || back > 100) this.leafAt(i, e); }
        air(p[a], p[a + 1], p[a + 2], V, 2.6); const sp = Math.abs(V.x) + Math.abs(V.z), fly = this.rs[i]; if (!fly && sp > 2.2) { this.rs[i] = 4 + Math.random() * 9; v[a + 1] = Math.min(.8 + sp * .2, 4.2) * (.5 + Math.random()); } if (!this.rs[i]) { V.x = V.y = V.z = 0; } else { const q = 1 - Math.exp(-(1.2 + sp * .16) * dt); v[a] += (V.x * .8 - v[a]) * q; v[a + 2] += (V.z * .8 - v[a + 2]) * q; v[a + 1] += (V.y - 1.5 - v[a + 1]) * (1 - Math.exp(-(1.1 + sp * .05) * dt)); r[i] += this.rs[i] * dt; } }
      else { if (l[i] <= 0) continue; l[i] -= dt; if (l[i] <= 0) continue; const hit = air(p[a], p[a + 1], p[a + 2], V), sp = Math.abs(V.x) + Math.abs(V.z), q = 1 - Math.exp(-(g[i] ? 3 + sp * .30 : 1.4 + sp * .10) * dt); v[a] += (V.x - v[a]) * q; v[a + 2] += (V.z - v[a + 2]) * q; v[a + 1] += (V.y - v[a + 1]) * q - r[i] * dt; if (hit) v[a + 1] += 6 * dt; const u = l[i] / L[i]; al *= (u > .85 ? (1 - u) / .15 : u / .85) * dim; s[i] += g[i] * dt; if (g[i]) al *= 1 / (1 + s[i] * .7); if (chase && (p[a] - cam.x) * cd.x + (p[a + 2] - cam.z) * cd.z < -1.5) { l[i] = 0; continue; } }
      p[a] += v[a] * dt; p[a + 1] += v[a + 1] * dt; p[a + 2] += v[a + 2] * dt; if (p[a + 1] < this.y[i]) { p[a + 1] = this.y[i]; if (leaf) { v[a + 1] = 0; if (Math.abs(v[a]) + Math.abs(v[a + 2]) < 1.2) { this.rs[i] = 0; v[a] = v[a + 2] = 0; } else { v[a] *= .9; v[a + 2] *= .9; if (Math.random() < .2) v[a + 1] = 1.2; } } else if (v[a + 1] < 0) v[a + 1] *= -.25; }
      const dx = p[a] - cam.x, dy = p[a + 1] - cam.y, dz = p[a + 2] - cam.z; if (dx * dx + dy * dy + dz * dz > far) continue; const o = n * 4; ia[o] = p[a]; ia[o + 1] = p[a + 1]; ia[o + 2] = p[a + 2]; ic[o] = c[b]; ic[o + 1] = c[b + 1]; ic[o + 2] = c[b + 2]; ic[o + 3] = al;
      if (leaf) { const t = r[i], w = s[i], C = Math.cos(t * 1.3), D = Math.sin(t * .7); ia[o + 3] = w * (.25 + .75 * Math.abs(Math.sin(t))); ib[o] = C * w * 3.4; ib[o + 1] = this.rs[i] ? D * w * 3 : w * .3; ib[o + 2] = Math.sin(t * 1.3) * w * 3.4; ib[o + 3] = 1; ic[o + 3] = dim; }
      else { let x = (v[a] - cv.x) * sh, y = (v[a + 1] - cv.y) * sh, z = (v[a + 2] - cv.z) * sh; const m = Math.hypot(x, y, z), cap = g[i] ? s[i] * .8 : .9; if (m > cap) { x *= cap / m; y *= cap / m; z *= cap / m; } ia[o + 3] = s[i]; if (g[i]) ia[o + 1] = Math.max(p[a + 1], this.y[i] + s[i] * .62); ib[o] = x; ib[o + 1] = y; ib[o + 2] = z; ib[o + 3] = 0; }
      n++;
    }
    this.geo.instanceCount = n; this.m.visible = n > 0 || race.t < -8; for (const x of this.B) { x.clearUpdateRanges(); x.addUpdateRange(0, n * 4); if (n) x.needsUpdate = true; }
  }
}
// ---- grass and rain: small additions to the world's own shaders -----------------
const NG = [0, 2, 3, 4], gu = { value: Array.from({ length: 4 }, () => new THREE.Vector4(0, 0, 0, 0)) }, carD = { value: new THREE.Vector4(0, 1, 0, 0) }, carO = { value: new THREE.Vector3(0, -999, 0) };
function patch(world) {
  if (world.flowOn) return; world.flowOn = 1; const gm = world.grassM?.material, pm = world.pm; if (gm) { const f = gm.onBeforeCompile, key = gm.customProgramCacheKey, n = NG[world.qt % 10] || NG[world.q.tier] || 2; gm.onBeforeCompile = (sh, r) => { f(sh, r); sh.uniforms.uFl = gu; sh.vertexShader = sh.vertexShader.replace('attribute vec4 off;', `attribute vec4 off;uniform vec4 uFl[${n}];`).replace(/vec2 cd=wp-uCarP\.xz;[\s\S]*?off\.w\*9\.\)\);/, `for(int i=0;i<${n};i++){vec4 q=uFl[i];float sp=length(q.zw);if(sp>4.){vec2 D=q.zw/sp,r=wp-q.xy;float al=dot(r,D),b=r.x*D.y-r.y*D.x,s=sign(b)*exp(-b*b*.011)*sp*.021;
      s*=exp(-(al-2.)*(al-2.)*.07)-.75*exp(-(al+8.)*(al+8.)*.025);float dr=sp*.013*exp(-b*b*.012)*smoothstep(1.,-7.,al)*exp(min(al+7.,0.)*.055);bend+=vec2(D.y,-D.x)*s+D*dr*(1.+.45*sin(uTime*27.+al*.9+off.w*9.));}}`); }; gm.customProgramCacheKey = () => key() + 'fl' + n; gm.needsUpdate = true; }
  // Rain and snow part round the car: distance r from its middle becomes cbrt(r^3 + 1), which keeps the volume of the air between the drops
  if (pm) { Object.assign(pm.uniforms, { uO: carO, uD: carD }); const fn = 'uniform vec3 uO;uniform vec4 uD;vec3 part(vec3 p){vec3 r=p-uO;vec3 l=vec3(r.x*uD.y-r.z*uD.x,r.y,r.x*uD.x+r.z*uD.y)/vec3(1.35,1.55,2.9);float k=length(l);if(k>2.2||k<.02)return p;l*=(pow(k*k*k+1.,.3333)/k-1.)*smoothstep(2.2,1.5,k)*vec3(1.35,1.55,2.9);return p+vec3(l.x*uD.y+l.z*uD.x,l.y,l.z*uD.y-l.x*uD.x);}\n'; const s = pm.vertexShader.replace('void main(){', fn + 'void main(){'); pm.vertexShader = world.w.rain ? s.replace('gl_Position=', 'q=part(q);gl_Position=') : s.replace('vec4(uC+p,1.)', 'vec4(part(uC+p),1.)'); pm.needsUpdate = true; }
}
// ---- hooks ---------------------------------------------------------------------
ON.race.push(race => {
  nA = 0; if (race.menu) return; const w = race.world; patch(w); const F = race.flow = { m: [], mo: new Motes(race), ph: 0 }; mats ??= [0, 1, 2, 3].map(streamMat); const n = Math.min([0, 2, 3, 4][race.q.tier], race.cars.length); for (const e of race.cars) { const b = bank.get(e.spec.id); if (b && !b.geo) b.geo = lines(b.shape); }
  for (let i = 0; i < n; i++) { const g = bank.get((i ? race.cars[i - 1] : race.my || race.cars[0]).spec.id)?.geo; if (!g) continue; const m = new THREE.Mesh(g, mats[i]); m.frustumCulled = false; m.matrixAutoUpdate = false; m.renderOrder = 10; w.scene.add(m); F.m.push(m); }
});
ON.step.push((race, dt, inp) => {
  if (race.menu) return; time += dt; const f = race.my || race.cars[0]; nA = 0; if (!f) return; const take = (c, r2) => { if (nA >= MAX || !(c.v > 6)) return; const dx = c.x - f.x, dz = c.z - f.z; if (dx * dx + dz * dz > r2 || !shapeOf(c)) return; const a = place(A[nA++], c), o = race.T.at(c.s, qo), sg = Math.cos(c.spec ? c.yaw - o.h : c.dir < 0 ? Math.PI : 0); a.g = o.grade * sg; a.b = Math.sin(o.b) * sg; };
  if (!f.wreck) take(f, 1e9); for (const c of race.cars) if (c !== f && !c.wreck) take(c, 12100); for (const q of race.tr) if (!q.off && !q.hit) take(q, 3600);
  slip(race, dt); const e = race.my; if (e && e.tow > 0 && inp?.gas && !inp.brake && !e.help && !e.fin && race.t > 0) e.v += .04 * e.tow * 470 * e.spec.acc / Math.max(e.v, 45) * dt; // at most 4 % more pull, this driver's own car only
});
const near = [];
ON.frame.push((race, dt) => {
  const F = race.flow; if (!F) return; const w = race.world.w, cam = race.cam.position, e = race.my, tun = race.tunnel || 0, px = 2 * Math.tan(race.cam.fov * .00872665) / (race.vh || 700); mote.uniforms.uPx.value = px;
  { let sum = 0; for (let i = 0; i < nA; i++) { const a = A[i], d = Math.hypot(a.x - cam.x, a.z - cam.z); a.w = d < 90 ? 1 / (1 + (d / 26) ** 2) : 0; sum += a.w; } const f = Math.min(1.5, F.mo.n / 130 / Math.max(sum, .1)); for (let i = 0; i < nA; i++) if (A[i].w > .02) F.mo.shed(A[i], dt, tun, A[i].w * f); } F.mo.update(race, dt, cam);
  for (let i = 0; i < 4; i++) { const a = A[i], q = gu.value[i]; if (i < nA) q.set(a.x, a.z, a.s * a.v, a.k * a.v); else q.set(0, 0, 0, 0); } if (e) { carO.value.set(e.x, e.wreck ? -999 : e.y, e.z); carD.value.set(Math.sin(e.yaw), Math.cos(e.yaw), 0, 0); }
  // wisps: own car first, then the nearest others
  near.length = 0; for (const c of race.cars) if (c !== e && !c.wreck && c.v > 40) { c._fd = (c.x - cam.x) ** 2 + (c.z - cam.z) ** 2; if (c._fd < 9000) near.push(c); } near.sort((a, b) => a._fd - b._fd); const L = w.night ? .16 : w.gloom ? .55 : 1.0, moist = w.rain ? 1.5 : w.wet ? 1.25 : w.snow ? 1.35 : 1;
  F.m.forEach((m, i) => {
    const c = i ? near[i - 1] : e, warm = race.t < -8; m.visible = warm; if (!c || c.wreck) return; const o = race.T.at(c.s, qo), dr = Math.atan2(Math.sin(c.dir - (c._fy ?? c.dir)), Math.cos(c.dir - (c._fy ?? c.dir))); c._fk = damp(c._fk || 0, c.v > 10 ? clamp(dr / Math.max(dt, .004) / c.v, -.02, .02) : 0, 8, dt); c._fy = c.dir; c._fp = ((c._fp || 0) + c.v * dt) % 1536; if (c.v < 40 && !warm) return; m.visible = true; const g = bank.get(c.spec.id); if (!g?.geo) return; if (m.geometry !== g.geo) m.geometry = g.geo;
    c.model.g.updateMatrix(); m.matrix.copy(c.model.g.matrix); m.matrixWorldNeedsUpdate = true; const u = m.material.uniforms, sp = sstep(50, 90, c.v), b = c.boost || 0, dry = 1 - .5 * tun, tow = i && e ? e.tow || 0 : 0; u.uPh.value = c._fp; u.uT.value = time % 628.3185; u.uPx.value = px; u.uB.value.set(c._fk, Math.sin(c.dir - c.yaw), g.shape.z0, i ? 2.6 : 1.3); u.uO.value.set((.20 * sp + .08 * b * sp) * moist * dry, (.075 * sp + .07 * tow) * moist * dry, clamp(sstep(76, 97, c.v) * .22 + b * sstep(38, 65, c.v) * .28, 0, .4) * moist * dry); const l = L * (1 - .55 * tun); u.uC.value.setRGB(l * .94, l * .98, l * 1.04);
  });
});
ON.end.push(race => { const F = race.flow; if (!F) return; F.mo.geo.dispose(); F.m.forEach(m => m.removeFromParent()); F.mo.m.removeFromParent(); race.flow = null; nA = 0; near.length = 0; });
