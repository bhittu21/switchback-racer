// Vertex attributes: what each point of the bodywork knows about itself, so that shading is nearly free per pixel.
// One extra attribute, aX (4 normalised bytes): x = sharp outer edge, y = catches road dirt, z = wheel spray (1 = the wheel itself), w = how far it may dent.
// A geometry without aX reads as 0,0,0,1: clean, no edge, dents along with its neighbours. Extra occlusion and seams go into the colour's alpha, which the shader uses anyway.
import { THREE, clamp, sstep } from './core.js';
import { U } from './world.js';
import { ON } from './plug.js';
const { BufferAttribute } = THREE, info = new Map(), ND = 4, ROOM = { paint: 5000, trim: 3000, glass: 1500 };
// ---- smaller buffers: colours, normals and roughness as normalised integers, four-byte aligned -------------------
function pack(g, k, T, n, max) {
  const a = g.attributes[k]; if (!a || a.isInterleavedBufferAttribute || !(a.array instanceof Float32Array)) return; const c = a.count, m = a.itemSize, s = a.array, o = new T(c * n), lo = T === Int16Array ? -max : 0;
  for (let i = 0; i < c; i++) for (let j = 0; j < m; j++) { const v = Math.round(s[i * m + j] * max); o[i * n + j] = v < lo ? lo : v > max ? max : v; } g.setAttribute(k, new BufferAttribute(o, n, true));
}
// ---- creases: signed angle between neighbouring faces ------------------------------------------------------------
// Returns per vertex [outer edge 0..1, seam 0..1]. Points at the same place are welded first; long triangles count less, so a line never smears over a whole panel.
function creases(g) {
  const p = g.attributes.position.array, n = g.attributes.position.count, ix = g.index?.array, nt = (ix ? ix.length : n) / 3 | 0, H = 1 << Math.ceil(Math.log2(n * 2 + 2)), tab = new Int32Array(H).fill(-1), w = new Int32Array(n), q = v => Math.round(v * 1500);
  for (let i = 0; i < n; i++) { const x = q(p[i * 3]), y = q(p[i * 3 + 1]), z = q(p[i * 3 + 2]); let h = (Math.imul(x, 73856093) ^ Math.imul(y, 19349663) ^ Math.imul(z, 83492791)) >>> 0 & H - 1; for (; ; h = h + 1 & H - 1) { const j = tab[h]; if (j < 0) { tab[h] = w[i] = i; break; } if (q(p[j * 3]) === x && q(p[j * 3 + 1]) === y && q(p[j * 3 + 2]) === z) { w[i] = j; break; } } }
  const N = new Float32Array(nt * 3), C = new Float32Array(nt * 3), A = new Float32Array(nt), V = new Int32Array(nt * 3), E = 1 << Math.ceil(Math.log2(nt * 6 + 2)), et = new Int32Array(E).fill(-1), used = new Uint8Array(nt * 3);
  for (let t = 0; t < nt; t++) { const a = V[t * 3] = w[ix ? ix[t * 3] : t * 3], b = V[t * 3 + 1] = w[ix ? ix[t * 3 + 1] : t * 3 + 1], c = V[t * 3 + 2] = w[ix ? ix[t * 3 + 2] : t * 3 + 2]; const X = p[a * 3], Y = p[a * 3 + 1], Z = p[a * 3 + 2], ux = p[b * 3] - X, uy = p[b * 3 + 1] - Y, uz = p[b * 3 + 2] - Z, vx = p[c * 3] - X, vy = p[c * 3 + 1] - Y, vz = p[c * 3 + 2] - Z, x = uy * vz - uz * vy, y = uz * vx - ux * vz, z = ux * vy - uy * vx, l = Math.sqrt(x * x + y * y + z * z); A[t] = l; const k = l ? 1 / l : 0; N[t * 3] = x * k; N[t * 3 + 1] = y * k; N[t * 3 + 2] = z * k; C[t * 3] = X + (ux + vx) / 3; C[t * 3 + 1] = Y + (uy + vy) / 3; C[t * 3 + 2] = Z + (uz + vz) / 3; }
  const ed = new Float32Array(n), se = new Float32Array(n), len = new Float32Array(n), cnt = new Uint16Array(n), add = (o, a, b, v) => { o[a] += v; o[b] += v; };
  for (let e = 0; e < nt * 3; e++) { const t = e / 3 | 0; if (A[t] < 1e-9) continue; const a = V[e], b = V[e % 3 === 2 ? e - 2 : e + 1]; if (a === b) continue; const lo = Math.min(a, b), hi = Math.max(a, b); let h = (Math.imul(lo, 73856093) ^ Math.imul(hi, 19349663)) >>> 0 & E - 1, f = -1;
    for (; ; h = h + 1 & E - 1) { const o = et[h]; if (o < 0) { et[h] = e; break; } const c = V[o], d = V[o % 3 === 2 ? o - 2 : o + 1]; if (Math.min(c, d) === lo && Math.max(c, d) === hi) { f = o; break; } } if (f < 0) continue;
    const s = f / 3 | 0; used[e] = used[f] = 1; const l = Math.hypot(p[a * 3] - p[b * 3], p[a * 3 + 1] - p[b * 3 + 1], p[a * 3 + 2] - p[b * 3 + 2]); add(len, a, b, l); cnt[a]++; cnt[b]++; const cs = N[t * 3] * N[s * 3] + N[t * 3 + 1] * N[s * 3 + 1] + N[t * 3 + 2] * N[s * 3 + 2]; if (cs < -.5) continue; const an = Math.acos(Math.min(cs, 1)), k = an * l * 4 / (A[t] + A[s]); if (an < .06) continue;
    const con = (C[t * 3] - C[s * 3]) * N[s * 3] + (C[t * 3 + 1] - C[s * 3 + 1]) * N[s * 3 + 1] + (C[t * 3 + 2] - C[s * 3 + 2]) * N[s * 3 + 2], v = sstep(12, 80, k) * sstep(.10, .55, an) * l; add(con < 0 ? ed : se, a, b, v); }
  for (let e = 0; e < nt * 3; e++) if (!used[e] && A[e / 3 | 0] > 1e-9) { const a = V[e], b = V[e % 3 === 2 ? e - 2 : e + 1]; if (a === b) continue; const l = Math.hypot(p[a * 3] - p[b * 3], p[a * 3 + 1] - p[b * 3 + 1], p[a * 3 + 2] - p[b * 3 + 2]); add(len, a, b, l); cnt[a]++; cnt[b]++; add(se, a, b, l * .8); } // open rim of a panel
  const o = new Float32Array(n * 2); for (let i = 0; i < n; i++) { const j = w[i], l = len[j]; if (!l) continue; const f = Math.min(1, .045 / (l / cnt[j])) * 2 / l; o[i * 2] = Math.min(1, ed[j] * f); o[i * 2 + 1] = Math.min(1, se[j] * f); } return o;
}
// ---- big flat triangles cannot bend ------------------------------------------------------------------------------
// Splits every edge longer than max in the middle, a few rounds. Both neighbours of an edge split it at the same point, so no cracks. Stops at the triangle budget.
export function refine(g, max = .17, room = 6000) {
  const A = Object.entries(g.attributes); if (!A.length || A.some(([, a]) => a.isInterleavedBufferAttribute || !(a.array instanceof Float32Array))) return 0; { const q = g.attributes.position.array, x = g.index?.array, m = max * max; let c = 0; if (x) for (let i = 0; i < x.length && c < 60; i++) { const a = x[i] * 3, b = x[i % 3 === 2 ? i - 2 : i + 1] * 3; if ((q[a] - q[b]) ** 2 + (q[a + 1] - q[b + 1]) ** 2 + (q[a + 2] - q[b + 2]) ** 2 >= m) c++; } if (x && c < 60) return 0; }
  let n = g.attributes.position.count, ix = g.index ? Array.from(g.index.array) : Array.from({ length: n }, (_, i) => i), t0 = ix.length; const D = A.map(([k, a]) => ({ k, s: a.itemSize, d: Array.from(a.array) })), p = D.find(d => d.k === 'position').d;
  for (let r = 0; r < 4; r++) {
    const mid = new Map(), out = [], cut = (a, b) => { const q = (p[a * 3] - p[b * 3]) ** 2 + (p[a * 3 + 1] - p[b * 3 + 1]) ** 2 + (p[a * 3 + 2] - p[b * 3 + 2]) ** 2; if (q < max * max) return -1; const lo = a < b ? a : b, hi = a < b ? b : a, K = lo * 1048576 + hi; let m = mid.get(K); if (m === undefined) { m = n++; mid.set(K, m); for (const { k, s, d } of D) { let l = 0; for (let j = 0; j < s; j++) { const v = (d[lo * s + j] + d[hi * s + j]) / 2; d.push(v); l += v * v; } if (k === 'normal') { l = 1 / Math.max(Math.sqrt(l), 1e-6); for (let j = 1; j <= 3; j++) d[d.length - j] *= l; } } } return m; };
    let est = 0; for (let i = 0; i < ix.length; i += 3) for (let j = 0; j < 3; j++) { const a = ix[i + j], b = ix[i + (j + 1) % 3]; if ((p[a * 3] - p[b * 3]) ** 2 + (p[a * 3 + 1] - p[b * 3 + 1]) ** 2 + (p[a * 3 + 2] - p[b * 3 + 2]) ** 2 >= max * max) est++; } if (!est || (ix.length - t0) / 3 + est > room) break;
    for (let i = 0; i < ix.length; i += 3) { const a = ix[i], b = ix[i + 1], c = ix[i + 2], x = cut(a, b), y = cut(b, c), z = cut(c, a), k = (x >= 0) + (y >= 0) + (z >= 0);
      if (!k) out.push(a, b, c); else if (k === 3) out.push(a, x, z, x, b, y, z, y, c, x, y, z); else if (k === 1) { if (x >= 0) out.push(a, x, c, x, b, c); else if (y >= 0) out.push(b, y, a, y, c, a); else out.push(c, z, b, z, a, b); }
      else { const [P, Q, R, u, v] = x < 0 ? [c, a, b, z, y] : y < 0 ? [a, b, c, x, z] : [b, c, a, y, x]; out.push(P, u, v, u, Q, v, Q, R, v); } } ix = out; // P: corner between the two cut edges
  }
  if (ix.length === t0) return 0; for (const { k, s, d } of D) g.setAttribute(k, new BufferAttribute(new Float32Array(d), s)); g.setIndex(n > 65535 ? new BufferAttribute(new Uint32Array(ix), 1) : new BufferAttribute(new Uint16Array(ix), 1)); return (ix.length - t0) / 3;
}
// ---- one part ----------------------------------------------------------------------------------------------------
// kind: name of the part (paint, trim, glass, lampR, lampF, wheel, cal). Safe to call again, on any mix of array types, and on merged geometry.
export function ensure(g, kind = 'paint', sp) {
  if (!g?.attributes?.position || g.attributes.aX) return g; const P = g.attributes.position, Nn = g.attributes.normal, K = g.attributes.color, n = P.count, o = new Uint8Array(n * 4), wheel = kind === 'wheel' || kind === 'cal', B = v => clamp(v * 255 + .5, 0, 255) | 0;
  if (wheel || !sp) { for (let i = 0; i < n; i++) { o[i * 4 + 1] = wheel ? 140 : 0; o[i * 4 + 2] = wheel ? 255 : 0; o[i * 4 + 3] = wheel ? 0 : 255; } }
  else {
    const plain = P.array instanceof Float32Array && !P.isInterleavedBufferAttribute, cr = kind === 'paint' && plain ? creases(g) : null, z0 = sp.z0, wh = [[sp.fz, sp.Rf], [sp.rz, sp.R]], occ = K && K.itemSize === 4;
    for (let i = 0; i < n; i++) {
      const x = P.getX(i), y = P.getY(i), z = P.getZ(i), nx = Nn ? Nn.getX(i) : 0, ny = Nn ? Nn.getY(i) : 1, nz = Nn ? Nn.getZ(i) : 0, ax = Math.abs(x); let ao = 1, spray = 0, st = 1;
      if (occ) ao *= 1 - .75 * sstep(-.15, -.75, ny) * sstep(.75, .25, y) - .42 * sstep(.40, .10, y) * (1 - .8 * Math.max(ny, 0)); // belly and sills
      for (const [wz, R] of wh) { const dz = z - wz, dy = y - R, r = Math.hypot(dz, dy), back = wz - z, near = sstep(sp.x - .42, sp.x - .25, ax);
        if (occ && r < R * 1.5) { const inn = -(nz * dz + ny * dy) / Math.max(r, .01); ao *= 1 - .72 * near * sstep(R * 1.5, R * 1.2, r) * sstep(.15, .7, inn); } // inside the arch
        st = Math.min(st, Math.max(sstep(R * .98, R * 1.55, r), 1 - near)); const top = .30 + .42 * clamp(back / 1.1, 0, 1); spray = Math.max(spray, near * sstep(R * .75, R * 1.15, back) * sstep(R + 1.25, R + .35, back) * sstep(top, top * .45, y)); }
      const low = sstep(.66, .12, y) * .75, tail = sstep(z0 + .75, z0 + .15, z) * sstep(1.05, .35, y) * (.45 + .55 * Math.max(-nz, 0)), seam = cr ? cr[i * 2 + 1] : 0; if (occ) K.setW(i, clamp(K.getW(i) * Math.max(ao, .12) * (1 - .55 * seam), 0, 1));
      const j = i * 4; o[j] = B(cr ? cr[i * 2] : 0); o[j + 1] = B(Math.max(low, tail * .95, .10 + .25 * seam)); o[j + 2] = B(Math.min(spray, .95)); o[j + 3] = B(st);
    }
  }
  g.setAttribute('aX', new BufferAttribute(o, 4, true)); pack(g, 'color', Uint8Array, 4, 255); pack(g, 'normal', Int16Array, 4, 32767); pack(g, 'aMR', Uint16Array, 2, 65535); return g;
}
// The far cars are done when they load, the detailed ones when somebody sits in them.
function geo(id, L, sp) { info.set(id, sp); for (const k in L[1]) ensure(L[1][k], k, sp); }
// ---- shading -----------------------------------------------------------------------------------------------------
const DENT = `uniform vec4 uDP[${ND}];uniform vec4 uDN[${ND}];
vec3 dentAt(vec3 p,float soft,inout vec3 n,out float m){vec3 d=vec3(0.),n0=n;m=0.;for(int i=0;i<${ND};i++){vec3 q=p-uDP[i].xyz;float R=uDP[i].w,k=1.-dot(q,q)/(R*R);if(k>0.&&uDN[i].w>0.){
float h=uDN[i].w*soft,a=dot(q,vec3(21.,33.,17.)),b=dot(q,vec3(-29.,14.,37.)),c=1.+.20*sin(a+float(i))+.14*sin(b);d+=uDN[i].xyz*h*k*k*c;n-=dot(uDN[i].xyz,n0)*h*k*(-4.*q/(R*R)*c+k*(.20*cos(a+float(i))*vec3(21.,33.,17.)+.14*cos(b)*vec3(-29.,14.,37.)));m+=k*k*min(1.,uDN[i].w*16.);}}n=normalize(n);return d;}\n`;
function shade(sh, key, mat) {
  const paint = key.startsWith('paint'), body = paint || key === 'trim', V = s => { sh.vertexShader = s(sh.vertexShader); }, F = s => { sh.fragmentShader = s(sh.fragmentShader); };
  V(s => s.replace('#include <common>', `#include <common>\nattribute vec4 aX;${body ? 'varying vec4 vAx;varying vec2 vAu;uniform vec4 uWx;' : ''}\n#ifdef DENT\n${DENT}#endif`)
    .replace('#include <beginnormal_vertex>', `#include <beginnormal_vertex>\n${body ? 'vec3 aN0=objectNormal;' : ''}float dM=0.;\n#ifdef DENT\nvec3 dD=dentAt(position,aX.w,objectNormal,dM);\n#endif`)
    .replace('#include <begin_vertex>', `#include <begin_vertex>\n#ifdef DENT\ntransformed+=dD;\n#endif\n${body ? `vAx=vec4(aX.xyz,dM);{float r=smoothstep(.55,.8,abs(aN0.z));vec2 k=mix(vec2(1.),vec2(.22,2.6),uWx.y);vAu=mix(vec2(position.z+position.x*.73,position.y+position.x*.41)*k,vec2(position.x+position.z*.3,position.y+position.z*.2)*k.yx,r)*.62;}` : ''}`));
  if (!body) return; sh.uniforms.uDust = dust; sh.uniforms.uNoise = U.uNoise;
  F(s => s.replace('#include <common>', '#include <common>\nvarying vec4 vAx;varying vec2 vAu;uniform vec4 uWx;uniform vec3 uDust;uniform sampler2D uNoise;float aCv=0.;')
    // uWx: x dirt, y wet, z snow
    .replace('#include <normal_fragment_begin>', `{vec3 nz=texture2D(uNoise,vAu).rgb;float N=dot(nz,vec3(.35,.4,.5))-.625,wh=step(.985,vAx.z);
    diffuseColor.rgb*=1.+${paint ? '.55' : '.3'}*vAx.x;${paint ? '' : 'diffuseColor.rgb*=1.-.35*uWx.y;'}roughnessFactor*=1.-${paint ? '.25' : '.45'}*uWx.y;
    #ifdef DENT
    {float sc=smoothstep(.42,.62,vAx.w*.62+(texture2D(uNoise,vAu*vec2(.35,5.)).g-.5)*.6)*.6;diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.20,.20,.21),sc);roughnessFactor=mix(roughnessFactor,.55,sc);aCv=sc;}
    #endif
    float g=(vAx.y+.8*vAx.z*(1.-wh))*uWx.x,k=smoothstep(.22,1.,g*1.25+N*1.3*min(1.,g*2.5))*.85;diffuseColor.rgb=mix(diffuseColor.rgb,uDust*(.8+.8*nz.b),k);roughnessFactor=mix(roughnessFactor,.9,k);metalnessFactor*=1.-k;
    float w=(vAx.y*.45+vAx.z*(1.-wh))*uWx.y,f=clamp(w*(.45+2.2*N),0.,.6);diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.045,.05,.055),f);roughnessFactor=mix(roughnessFactor,.42,f);
    aCv=max(aCv,max(k,f*.8));if(uWx.z>0.){float up=normalize(vWn).y,sn=smoothstep(0.,.22,up*1.05-1.42+uWx.z*.75+N*1.1)*(1.-wh);
    #ifdef USE_COLOR_ALPHA
    sn*=smoothstep(.12,.45,vColor.a);
    #endif
    diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.74,.78,.84),sn);roughnessFactor=mix(roughnessFactor,.8,sn);metalnessFactor*=1.-sn;aCv=max(aCv,sn);}}\n#include <normal_fragment_begin>`)
    .replace('#include <lights_physical_fragment>', '#include <lights_physical_fragment>\n#ifdef USE_CLEARCOAT\nmaterial.clearcoat*=1.-aCv;\n#endif'));
}
const dust = { value: new THREE.Color(.17, .14, .11) };
// ---- a car model -------------------------------------------------------------------------------------------------
const dentMat = (m, u) => { const old = m.onBeforeCompile; m.defines = { ...m.defines, DENT: 1 }; m.onBeforeCompile = function (sh, r) { old?.call(this, sh, r); Object.assign(sh.uniforms, { uDP: u.uDP, uDN: u.uDN }); sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute vec4 aX;\n' + DENT).replace('#include <begin_vertex>', '#include <begin_vertex>\n{vec3 n=vec3(0.,1.,0.);float m;transformed+=dentAt(position,aX.w,n,m);}'); }; const k = m.customProgramCacheKey?.bind(m); m.customProgramCacheKey = () => 'dent' + (k ? k().length : ''); return m; };
function car(model, { id, lod, own }) {
  const u = model.u; u.uWx = { value: new THREE.Vector4() }; if (lod === 0) { const sp = info.get(id) || model.geo.sp; for (const [k, m] of [['paint', 0], ['trim', 1], ['glass', 2], ['lampR', 3], ['lampF', 4], ['wheel', 5]]) model.g.traverse(o => { if (o.isMesh && o.material === model.mats[m]) { if (own && !o.geometry.attributes.aX && k in ROOM) refine(o.geometry, k === 'paint' ? .12 : .16, ROOM[k]); ensure(o.geometry, k, sp); } }); }
  if (!own) return; const P = [], N = []; for (let i = 0; i < ND; i++) { P.push(new THREE.Vector4(0, 0, 0, .1)); N.push(new THREE.Vector4(0, 0, 0, 0)); } u.uDP = { value: P }; u.uDN = { value: N }; model.dents = { P, N, i: 0 };
  for (const m of [0, 1, 2]) model.mats[m].defines = { ...model.mats[m].defines, DENT: 1 }; dentMat(model.lampM, u); dentMat(model.headM, u);
  const dm = model.dentDepth = dentMat(new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking }), u); model.body.traverse(o => { if (o.isMesh && o.castShadow) o.customDepthMaterial = dm; });
}
// ---- dents -------------------------------------------------------------------------------------------------------
// Push the bodywork in at a point (car space) along a direction. Blows close together deepen the same dent.
const v = new THREE.Vector3(), iq = new THREE.Quaternion();
export function dent(model, x, y, z, dx, dy, dz, s) {
  const D = model?.dents; if (!D || !(s > 0)) return; const g = model.body.children[0]?.geometry.attributes.position; if (!g) return; let b = 1e9, bi = 0; for (let i = 0; i < g.count; i++) { const q = (g.getX(i) - x) ** 2 + (g.getY(i) - y) ** 2 + (g.getZ(i) - z) ** 2; if (q < b) { b = q; bi = i; } } x = g.getX(bi); y = g.getY(bi); z = g.getZ(bi);
  const l = Math.hypot(dx, dy, dz) || 1, dep = .025 + .06 * s, R = .34 + .24 * s; let k = -1, lo = 1e9, li = 0; for (let i = 0; i < ND; i++) { const p = D.P[i], w = D.N[i].w; if (w && Math.hypot(p.x - x, p.y - y, p.z - z) < .42) k = i; if (w < lo) { lo = w; li = i; } }
  if (k < 0) { D.P[li].set(x, y, z, R); D.N[li].set(dx / l, dy / l, dz / l, dep); } else { D.P[k].w = Math.max(D.P[k].w, R); D.N[k].w = Math.min(.105, Math.max(D.N[k].w, dep) + dep * .35); }
}
export function mend(model) { if (model?.dents) for (const n of model.dents.N) n.w = 0; }
// Every hard hit shows up as a jump in the car's speed that neither tyres nor brakes can make.
const S = { x: 0, z: 0, wr: false, t: 0, o: {} }; const local = (e, X, Z) => { const c = Math.cos(e.yaw), s = Math.sin(e.yaw); return v.set(X * c - Z * s, 0, X * s + Z * c); };
function step(race, dt) {
  const e = race.my, m = e?.model; if (!m?.dents || race.menu || !(dt > 0)) return; S.t -= dt; const sp = m.geo.sp, hw = sp.x + .12, hl = sp.L / 2;
  if (e.wreck) { const b = e.wreck.b; const j = S.wr ? Math.hypot(b.v.x - S.x, b.v.y - S.y, b.v.z - S.z) : 9; if (!S.wr) { const a = b.w; dent(m, (a.z > 0 ? 1 : -1) * hw, .5, hl * .75, a.z > 0 ? -1 : 1, 0, -.7, 1); S.t = .1; } else if (j > 3.5 && S.t < 0) { v.set(0, -1, 0).applyQuaternion(iq.copy(b.q).invert()); dent(m, v.x * hw, .55 + v.y * .6, (Math.random() * 1.6 - .8) * hl, -v.x, -v.y, -v.z, clamp(j / 12, .3, 1)); S.t = .15; } S.wr = true; S.x = b.v.x; S.y = b.v.y; S.z = b.v.z; return; }
  const X = Math.sin(e.dir) * e.v, Z = Math.cos(e.dir) * e.v; if (S.wr || e.inv > 1.5) { S.wr = false; mend(m); } else if (race.t > .3 && S.race === race && !e.fin && S.t < 0) {
    const jx = X - S.x, jz = Z - S.z, j = Math.hypot(jx, jz); if (j > 2.2 + 45 * dt) {
      const s = clamp((j - 1.5) / 20, .12, 1); const h = race.T.at(e.s, S.o).h, rail = e.scr > 0 || (Math.abs(e.d) > 7.6 && (jx * Math.cos(h) - jz * Math.sin(h)) * e.d < 0); let o = null, d = 9; if (!rail) { for (const c of race.cars) if (c !== e && !c.wreck) { const q = Math.hypot(c.x - e.x, c.z - e.z); if (q < d) { d = q; o = c; } } for (const c of race.tr) if (!c.off) { const q = Math.hypot(c.x - e.x, c.z - e.z); if (q < d) { d = q; o = c; } } }
      if (o) { const p = local(e, o.x - e.x, o.z - e.z), side = Math.abs(p.x) / hw > Math.abs(p.z) / hl * 1.1, x = clamp(p.x * (side ? 1 : .55), -hw, hw), z = side ? clamp(p.z * .6, -hl, hl) : Math.sign(p.z) * hl; dent(m, side ? Math.sign(p.x) * hw : x, .52, z, side ? -Math.sign(p.x) : -x * .3, -.1, side ? 0 : -Math.sign(z), s); S.t = .25; }
      else if (rail) { const sd = Math.sign(e.d), p = local(e, jx, jz); dent(m, sd * hw, .5, p.z < -1 || s > .3 ? hl * .8 : hl * .15, -sd, -.1, -.35, s); S.t = .25; } // rail: the front corner goes in first
    } }
  S.x = X; S.y = 0; S.z = Z; S.race = race;
}
// ---- dirt over a lap ---------------------------------------------------------------------------------------------
function carFrame(race, e) {
  const u = e.model.u?.uWx?.value; if (!u) return; const w = race.world.w, L = race.T.L, q = 1 - Math.exp(-1.25 * Math.max(e.prog, 0) / L); if (race.menu) { u.set(0, 0, 0, 0); return; }
  u.set(w.snow ? .22 + .40 * q : w.rain ? .10 + .15 * q : w.wet ? .10 + .45 * q : .08 + .62 * q, w.rain ? 1 : w.snow ? 0 : (w.wet || 0), w.snow ? .42 + .38 * Math.min(1, q * 2) : 0, 0);
}
ON.race.push(race => { const w = race.world; S.wr = false; S.race = null; S.t = 0; if (w.w.snow) dust.value.setRGB(.42, .44, .47); else if (w.ember) dust.value.setRGB(.27, .15, .08); else dust.value.setRGB(.115, .095, .075); });
ON.step.push(step); ON.carFrame.push(carFrame); ON.end.push(race => race.my?.model.dentDepth?.dispose());
// Last in line, after every other module: they may still add to the geometry, and dirt lies on top of decals.
Promise.resolve().then(() => { ON.geo.push(geo); ON.car.push(car); ON.shade.push(shade); });
