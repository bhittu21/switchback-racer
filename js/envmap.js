// Environment mapping: what the paint, the glass and the wheels mirror.
// Three layers, put together per pixel in the car shader:
//  1. sky, clouds and mountains: a few hemispheres photographed along the track while loading, cross-faded by position;
//  2. the roadside (trees, slopes, rail): a long picture of both sides of the road, looked up where the mirrored ray meets it, so it slides past;
//  3. road, lane lines, tunnel walls and lamps, street lamps, studio lights in the garage: worked out from their real positions.
// Nothing is rendered for this during a race on low and medium.
import { THREE, clamp, sstep } from './core.js';
import { ON } from './plug.js';
const V4 = THREE.Vector4, C3 = THREE.Color, PI = Math.PI, WH = 24, WR = 32, WD = 12.5;
const val = v => ({ value: v });
// shared by all cars: pictures, texel sizes, light colours of this map and weather
const G = { uEA: val(null), uEW: val(null), uEk: val(new V4()), uErs: val(new C3()), uEra: val(new C3()), uEt: val(new C3()), uEg: val(new C3()), uEs: val(new C3()), uEl: val(new C3()), uEn: val(new V4()) };
const GLSL = (k, up, g, sat) => `
uniform highp sampler2DArray uEA;uniform sampler2D uEW;uniform vec4 uEk,uEn,uE0,uE1,uE2,uE3,uE4;uniform vec3 uErs,uEra,uEt,uEg,uEs,uEl;varying vec3 vEp;
vec3 eSky(vec3 r,float l){vec3 q=vec3(r.x,max(r.y,0.)+1e-4,r.z);q/=abs(q.x)+q.y+abs(q.z);vec2 u=vec2(q.x+q.z,q.x-q.z)*uEk.z+.5;vec3 a=textureLod(uEA,vec3(u,uE2.x),l).rgb;if(uE2.z>0.)a=mix(a,textureLod(uEA,vec3(u,uE2.y),l).rgb,uE2.z);return a;}
float eBox(float d,float h,float w){return (1.-smoothstep(h-w,h+w,abs(d)))*h/(h+max(w-h,0.));}
vec3 carEnv(vec3 rv,float ro){
  float w=.004+ro*.42,l=clamp(5.9+1.25*log2(ro+.001),0.,6.),rl=rv.x*uE1.y-rv.z*uE1.x,rf=rv.x*uE1.x+rv.z*uE1.y,ry=rv.y-uE1.w*rf;
  vec3 c=eSky(rv,l);float sg=rl>0.?1.:-1.,al=max(abs(rl),.02),X0=uE1.z+vEp.x,h0=max(vEp.y,.03),q0=sg*X0;
  float tw=(${WD}-q0)/al,hy=h0+ry*tw,S=vEp.z+rf*tw,far=1.-smoothstep(70.,190.,tw);vec4 q=textureLod(uEW,vec2((uE0.w+S)*uEk.x,clamp(hy/${WH}.,.016,.984)),clamp(log2(tw*w/al*uEk.y+1.),0.,5.));vec2 k=sg>0.?q.rg:q.ba;
  float tr=ry<0.?h0/max(-ry,.004):1e4;c=mix(c,mix(uEt,uEg,k.y),k.x*far);
  if(ry<0.){float b=.05+tr*w,X=X0+rl*tr,Z=vEp.z+rf*tr,ax=abs(X);vec3 rd=uErs*uE2.w+uEra;float s=uE0.w+Z;
    if(ro<.12)rd+=rd*(vec3(4.)*(eBox(ax-8.75,.085,b)+eBox(ax-4.4,.075,b)*step(fract(s/11.),.4))+vec3(4.,2.,.25)*eBox(ax,.25,b));
    rd=mix(rd,uEg*.7,smoothstep(9.7-b,10.2+b,ax));rd*=.22+.78*smoothstep(-.1,1.3,length(max(abs(vec2(vEp.x+rl*tr,Z))-vec2(.9,2.1),0.)));
    c=mix(c,rd,clamp(.5-hy/(.4+2.*tw*w),0.,1.)*(1.-smoothstep(60.,320.,tr)));}
  if(ro<.12){float ta=(9.95-q0)/al;c=mix(c,uEs,eBox(h0+ry*ta-.645,.17,.02+ta*w)*step(ta,tr)*(1.-smoothstep(30.,110.,ta)));}
  if(uEn.w>0.&&ry>.02){float t=(7.8-h0)/ry,n=(uE0.w+vEp.z+rf*t)/64.,f=(fract(n)-.5)*64.,d=X0+rl*t-(mod(floor(n),2.)*15.2-7.6),b=.09+t*t*w*w;c+=uEn.rgb*.09/b*exp(-(f*f*.5+d*d)/(b*3.));}
  if(uE3.z>0.){float tc=ry>0.?(uE4.x-h0)/max(ry,.003):1e4,ti=(10.3-q0)/al,th=min(min(tc,ti),tr),b=.3+th*w;S=vEp.z+rf*th;
    float in_=smoothstep(uE3.x-b,uE3.x+b,S)*(1.-smoothstep(uE3.y-b,uE3.y+b,S)),s=(uE0.w+S+uE4.w)/16.,p=(fract(s)-.5)*16.,gl=1./(1.+p*p*.075);
    if(uE3.z>1.5&&sg*uE3.w<0.&&ti<=th)in_*=eBox(fract((uE0.w+S)/8.+.25)-.5,.09,.02+b*.05);
    float X=X0+rl*tc;float wy=h0+ry*th;vec3 t=uEl*(ry<0.&&tr<=ti?.11*(.16+gl*2.1):mix(.55,.24,smoothstep(2.9-b,2.9+b,wy))*(.05+gl*(.55+1.1*smoothstep(1.5,7.,wy))));if(uE3.z<1.5&&ti<=th)t=mix(t,vec3(1.1,.22,.03)*(.1+gl),eBox(wy-2.95,.12,.02+ti*w));
    b=.05+tc*w;t+=mix(uEl,vec3(1.),.35)*9.*eBox((uE3.z>1.5?X-uE3.w*6.:abs(X)-3.4),.42,b)*eBox(p,2.4,b)*step(tc,ti);c=mix(c,t,in_);}
  if(uE4.z>0.){c*=.72;float b=.05+ro*1.6,t=ry>.02?(2.9-h0)/ry:1e4;vec2 h=vEp.xz+vec2(rl,rf)*t;float e=eBox(h.x,1.05,b)*eBox(h.y,2.5,b);c=mix(c,vec3(1.15,1.18,1.24)*(.55+.45*smoothstep(-1.,1.,h.x)),e*uE4.z);
    t=(4.2-sg*vEp.x)/al;h=vec2(h0+ry*t,vEp.z+rf*t);c=mix(c,vec3(1.5,1.44,1.35),eBox(h.x-1.75,.55,b)*eBox(h.y,2.7,b)*uE4.z);}
  return c;}
vec3 eTone(vec3 c){return mix(vec3(dot(c,vec3(.3,.55,.15))),c,${sat.toFixed(2)});}
vec3 getIBLIrradiance(const in vec3 n){vec3 w=inverseTransformDirection(n,viewMatrix);return PI*${k.toFixed(2)}*eTone(mix(uErs*uE2.w+uEra,eSky(w,5.2),smoothstep(-.7,.4,w.y)));}
vec3 getIBLRadiance(const in vec3 v,const in vec3 n,const in float ro){vec3 r=reflect(-v,n);r=inverseTransformDirection(normalize(mix(r,n,ro*ro)),viewMatrix);vec3 c=carEnv(r,ro);if(ro>.1)return eTone(c)*${up.toFixed(2)};c*=mix(${g},.65,pow(1.-clamp(dot(v,n),0.,1.),2.));return c/(1.+.22*max(c.r,max(c.g,c.b)));}
`;
const KIND = { paint: [1.4, 1.6, 'mix(2.6,1.9,min(dot(diffuse,vec3(.5,.7,.1)),1.))', .3], trim: [1, 1, '1.', 1], glass: [1, 1, '2.6', 1] };
ON.shade.push((sh, key, mat, u) => {
  if (!u?.uE0) return; Object.assign(sh.uniforms, G); for (let i = 0; i < 5; i++) sh.uniforms['uE' + i] = u['uE' + i];
  const K = KIND[key.slice(0, 5)] || KIND.trim;
  sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nuniform vec4 uE0,uE1;varying vec3 vEp;').replace('#include <project_vertex>', '#include <project_vertex>\n{vec3 q=(modelMatrix*vec4(transformed,1.)).xyz-uE0.xyz;float f=q.x*uE1.x+q.z*uE1.y;vEp=vec3(q.x*uE1.y-q.z*uE1.x,q.y-uE1.w*f,f);}');
  let f = sh.fragmentShader.replace('#include <envmap_physical_pars_fragment>', GLSL(...K));
  // the mirrored scene already knows about tunnels and the ground: no second dimming, no painted-on lamp glow
  f = f.split('uCar.y*mix(.45,1.,smoothstep(.15,.6,up))').join('mix(.75,1.,smoothstep(.1,.45,up))').replace('uGlow*(.75*pow(max(n.y,0.),6.)+.05)', 'uGlow*0.').replace('diffuseColor.rgb*uGlow*pow', 'diffuseColor.rgb*uGlow*.7*pow');
  // paint without a clearcoat layer (rivals on phones) still gets its sharp top reflection
  if (key === 'paintfalse') f = f.replace('reflectedLight.indirectDiffuse*=uCar.y*', '{vec3 r=reflect(-geometryViewDir,normal);float e=.11+.7*pow(1.-clamp(dot(geometryViewDir,normal),0.,1.),5.);reflectedLight.indirectSpecular=mix(reflectedLight.indirectSpecular,carEnv(inverseTransformDirection(r,viewMatrix),.02)*smoothstep(.05,.8,cao),e);}\nreflectedLight.indirectDiffuse*=uCar.y*');
  sh.fragmentShader = f;
});
ON.car.push(m => { const u = m.u; u.uE0 = val(new V4()); u.uE1 = val(new V4(0, 1, 0, 0)); u.uE2 = val(new V4(0, 0, 0, 1)); u.uE3 = val(new V4()); u.uE4 = val(new V4()); });

// ---- pictures, made once per map and weather ---------------------------------
const oct = { s: null };
function octPass() {
  if (oct.s) return oct; oct.m = new THREE.ShaderMaterial({ depthTest: false, depthWrite: false, toneMapped: false, uniforms: { c: val(null), k: val(1) }, vertexShader: 'varying vec2 v;uniform float k;void main(){v=(uv*2.-1.)*k;gl_Position=vec4(position.xy,0.,1.);}',
    fragmentShader: 'varying vec2 v;uniform samplerCube c;void main(){vec2 p=vec2(v.x+v.y,v.x-v.y)*.5;gl_FragColor=vec4(min(textureCube(c,normalize(vec3(p.x,max(1.-abs(p.x)-abs(p.y),0.),p.y))).rgb,vec3(4.5)),1.);}' });
  oct.s = new THREE.Scene(); const q = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), oct.m); q.frustumCulled = false; oct.s.add(q); oct.c = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1); return oct;
}
const toLayer = (r, E, k) => cube => { const o = octPass(), t = r.getRenderTarget(); o.m.uniforms.c.value = cube; o.m.uniforms.k.value = E.n / (E.n - 1); r.setRenderTarget(E.rt, k); r.render(o.s, o.c); r.setRenderTarget(t); };
// Outline of trees and slopes on both sides, as seen from the middle of the road and projected on a wall 12.5 m out
function sides(w) {
  const T = w.track, W = Math.min(w.q.tier > 1 ? 4096 : 3072, w.r.capabilities.maxTextureSize), a = new Uint8Array(W * WR * 4), top = [new Float32Array(W), new Float32Array(W)], o = {}, st = T.L / W, ch = WH / WR, D = [13, 17, 23, 32, 46, 70];
  for (let i = 0; i < W; i++) { T.at((i + .5) * st, o); if (o.f === '2') continue; const lx = Math.cos(o.h), lz = -Math.sin(o.h); for (let e = 0; e < 2; e++) { const g = e ? -1 : 1; let m = 0; for (const d of D) m = Math.max(m, 1 + (w.height(o.x + lx * d * g, o.z + lz * d * g) - o.y - 1) * WD / d); top[e][i] = m; } }
  const wob = (i, j, e) => Math.sin(i * .9 + j * 1.7 + e * 5) * Math.sin(i * .23 - j * .8 + e) * .5 + .5;
  for (let e = 0; e < 2; e++) for (let i = 0; i < W; i++) for (let j = 0; j < WR; j++) { const h = (j + .5) * ch, q = (j * W + i) * 4 + e * 2; a[q] = clamp((top[e][i] - h) / ch + .5, 0, 1) * 255; a[q + 1] = 90 + 165 * wob(i, j, e); }
  // trees: find the nearest piece of road through a coarse grid
  const P = w.plants || [], cell = new Map(), Q = 48, key = (x, z) => Math.floor(x / Q) * 1000 + Math.floor(z / Q); for (let i = 0; i < T.n; i++) { const k = key(T.x[i], T.z[i]); let c = cell.get(k); if (!c) cell.set(k, c = []); c.push(i); }
  for (let p = 0; p < P.length; p += 4) {
    const x = P[p], z = P[p + 1]; let b = 2300, n = -1; for (let u = -1; u < 2; u++) for (let v = -1; v < 2; v++) { const c = cell.get(key(x + u * Q, z + v * Q)); if (c) for (const i of c) { const d = (x - T.x[i]) ** 2 + (z - T.z[i]) ** 2; if (d < b) { b = d; n = i; } } } if (n < 0 || T.f[n] === '1') continue;
    const d = Math.sqrt(b), h = T.h[n], k = Math.min(1.2, WD / d), e = (x - T.x[n]) * Math.cos(h) - (z - T.z[n]) * Math.sin(h) > 0 ? 0 : 1, y0 = 1 + (P[p + 3] - T.y[n] - 1) * k, H = P[p + 2] * k, c = (n * T.st + (x - T.x[n]) * Math.sin(h) + (z - T.z[n]) * Math.cos(h)) / st, R = H * .24 / st, j1 = Math.min(WR - 1, Math.floor((y0 + H) / ch)), sh = 40 * (1 - k * .7) + (p % 7) * 5;
    for (let j = Math.max(0, Math.floor(y0 / ch)); j <= j1; j++) { const r = R * (1 - ((j + .5) * ch - y0) / H * .92) + .35; for (let i = Math.floor(c - r); i <= Math.ceil(c + r); i++) { const v = clamp(r - Math.abs(i + .5 - c) + .5, 0, 1); if (v <= 0) continue; const q = (j * W + ((i % W) + W) % W) * 4 + e * 2; a[q] = Math.max(a[q], v * 255); a[q + 1] = a[q + 1] * (1 - v) + sh * v; } }
  }
  const t = new THREE.DataTexture(a, W, WR); t.wrapS = THREE.RepeatWrapping; t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter; t.generateMipmaps = true; t.needsUpdate = true; return t;
}
function make(race, r) {
  const t0 = performance.now(), w = race.world, T = w.track, q = w.q.tier, n = [0, 128, 192, 256][q], K = [0, 4, 5, 7][q], E = { n, K, s: [], live: q > 2 ? 0 : -1 };
  E.rt = new THREE.WebGLArrayRenderTarget(n, n, K + (q > 2 ? 2 : 0), { type: THREE.HalfFloatType, format: THREE.RGBAFormat, depthBuffer: false, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter });
  E.wall = sides(w); E.side = performance.now() - t0; const o = {}; for (let k = 0; k < K; k++) { let s = (k + .35) / K * T.L; while ('13'.includes(T.at(s, o).f)) s += 12; E.s.push(s); } if (race.menu) { const s = race.my.s; let b = 0; E.s.forEach((v, i) => { if (Math.abs(v - s) < Math.abs(E.s[b] - s)) b = i; }); E.s[b] = s; }
  const p = new THREE.Vector3(); E.s.forEach((s, k) => { T.pos(s, 0, o); w.pi = 0; w.probe(r, p.set(o.x, o.y + 4, o.z), true, hide(race), toLayer(r, E, k)); });
  E.runs = [...w.runs('1').map(v => [v, 1]), ...w.runs('3').map(v => [v, 2])].map(([[a, b], k]) => { let e = 0; if (k > 1) { const m = T.at((a + b) / 2 * T.st), g = v => w.height(m.x + Math.cos(m.h) * v, m.z - Math.sin(m.h) * v); e = g(30) > g(-30) ? 1 : -1; } return { a: a * T.st, b: b * T.st, k, e, ph: k > 1 ? 4 - a * T.st % 16 : 0 }; });
  w.envRT.addEventListener('dispose', () => { E.rt.dispose(); E.wall.dispose(); }); E.ms = performance.now() - t0; return E;
}
// only the world itself is mirrored: cars, traffic, smoke and pickups are left out, and so are rain and lamp glows, whose dots are sized for the screen
function hide(race) { const S = race.world.scene.children, n = race.world.base; return on => { for (let i = 0; i < S.length; i++) { const c = S[i]; if (i < n && !c.isPoints && !c.isLineSegments) continue; if (!on) { c._v = c.visible; c.visible = false; } else c.visible = c._v; } }; }
function light(w, E) {
  const c = w.w, y = Math.max(w.sun.y, .05), sn = c.snow ? 1 : 0, A = i => c.sky[i] * c.hi / PI + c.fog[i] * .8, S = i => c.sun[i] * c.si / PI, mix = (t, al, ks, ka = 1) => t.value.setRGB(...[0, 1, 2].map(i => al[i] * (S(i) * ks + A(i) * ka)));
  const rd = sn ? [.30, .32, .35] : [.115, .118, .124]; G.uErs.value.setRGB(...rd.map((v, i) => v * S(i) * y)); G.uEra.value.setRGB(...rd.map((v, i) => v * A(i) + (c.wet || 0) * c.fog[i] * .22 + (c.night ? [.05, .034, .018][i] : 0)));
  mix(G.uEt, sn ? [.22, .25, .27] : [.026, .042, .018], .35); mix(G.uEg, sn ? [.62, .66, .72] : w.ember ? [.40, .185, .095] : [.15, .155, .085], .40); mix(G.uEs, [.5, .51, .53], .25, .8);
  G.uEl.value.setRGB(...w.lampCol); G.uEA.value = E.rt.texture; G.uEW.value = E.wall; const W = E.wall.image.width; G.uEk.value.set(1 / w.track.L, W / w.track.L, .5 * (1 - 1 / E.n), 0); G.uEn.value.set(7, 4.9, 2.6, c.night ? 1 : 0);
}
// ---- every frame: a handful of numbers per car --------------------------------
const O = {};
function place(race, u, s, d, x, y, z, own) {
  const w = race.world, E = w.ev, T = race.T; if (!E) return; const o = T.at(s, O), K = E.K, sm = T.mod(s); u.uE0.value.set(x, y, z, sm); u.uE1.value.set(Math.sin(o.h), Math.cos(o.h), d, o.grade);
  let k = K - 1; for (let i = 0; i < K; i++) if (E.s[i] <= sm) k = i; if (sm < E.s[0]) k = K - 1; const n = (k + 1) % K, len = T.mod(E.s[n] - E.s[k]) || T.L, m = sstep(-70, 70, T.mod(sm - E.s[k]) - len / 2), L = own && E.lv;
  if (L) u.uE2.value.set(L.a, L.b, L.m, 0); else if (m >= 1) u.uE2.value.set(n, n, 0, 0); else u.uE2.value.set(k, n, m, 0); u.uE2.value.w = w.mask(x, z, 2);
  let b = null, bd = 260; for (const q of E.runs) { const a = race.ds(q.a, sm), l = q.b - q.a, g = a > 0 ? a : Math.max(0, -(a + l)); if (g < bd) { bd = g; b = q; } } if (b) { const a = race.ds(b.a, sm); u.uE3.value.set(a, a + b.b - b.a, b.k, b.e); u.uE4.value.set(b.k > 1 ? 6.5 : 7.7, 0, 0, b.ph); } else { u.uE3.value.set(0, 0, 0, 0); u.uE4.value.set(7.7, 0, 0, 0); }
  if (race.menu) u.uE4.value.z = 1;
}
ON.carFrame.push((race, e) => place(race, e.model.u, e.s, e.d, e.x, e.gy ?? e.y, e.z, e.own));
ON.frame.push(race => { const g = race.ghost, o = race._go; if (g?.m?.g.visible && o && race.lt !== undefined) { const p = g.m.g.position, q = race.T.locate(p.x, p.z, race.my.s); place(race, g.m.u, q.s, q.d, p.x, p.y, p.z, false); } });

// Called once per picture by the game loop, and by warm() before the first one.
export function mirror(race, r, dt) {
  const w = race.world, e = race.my || race.order[0]; if (!e) return; const p = race._pp ??= new THREE.Vector3(), first = race.pf === undefined; race.pf = (race.pf || 0) + 1;
  if (first) { const E = w.ev ??= make(race, r); E.lv = null; E.fr = 0; w.pi = 0; light(w, E); for (const c of race.cars) place(race, c.model.u, c.s, c.d, c.x, c.gy ?? c.y, c.z, c.own); }
  // the driver's seat uses three's own reflection map: one is made at the start, and kept fresh on high while you sit there
  if (race.ck && (first || (w.q.tier > 2 && race.inside === 2 && race.pf % 3 === 0))) { w.probe(r, p.set(e.x, e.y + 1, e.z), first && !w.probeTex, hide(race)); if (w.probeTex) race.ck.scene.environment = w.probeTex; return; }
  const E = w.ev; if (first || E.live < 0 || race.menu) return;
  // high: photograph the surroundings of your own car, one side every third frame, and fade between the last two pictures
  if (race.inside === 2) { w.pi = 0; E.lv = null; return; } const L = E.lv; if (L && L.m < 1) L.m = Math.min(1, L.m + dt / .22); if (race.pf % 3 || (race.tunnel || 0) > .9 || (L && L.m < 1 && w.pi === 5)) return;
  w.probe(r, p.set(e.x, e.y + 1.6, e.z), false, hide(race), t => { const a = L ? L.b : E.K, b = a === E.K ? E.K + 1 : E.K; if (!L) { toLayer(r, E, a)(t); E.lv = { a, b: a, m: 1 }; } else { toLayer(r, E, b)(t); L.a = a; L.b = b; L.m = 0; } });
}

// ---- wet road: lamps and paint mirrored as long streaks under the cars, one draw call --------------------------------
const TL = { l: [2.18, 2.3, 2.3, 3.82, 1.98, 2.19, 2.59, 4.97], w: [.72, .75, .72, 1, .66, .72, .75, 1] };
class Streaks {
  constructor(race) {
    const N = this.N = [0, 40, 80, 120][race.q.tier], g = this.g = new THREE.InstancedBufferGeometry(), b = new THREE.PlaneGeometry(1, 1); g.index = b.index; g.setAttribute('position', b.attributes.position); this.a = new THREE.InstancedBufferAttribute(new Float32Array(N * 4), 4); this.b = new THREE.InstancedBufferAttribute(new Float32Array(N * 4), 4); this.c = new THREE.InstancedBufferAttribute(new Float32Array(N * 4), 4); for (const k of 'abc') { this[k].setUsage(THREE.DynamicDrawUsage); g.setAttribute('i' + k.toUpperCase(), this[k]); }
    // iA: lamp x, road y, z, lamp height; iB: colour, half width; iC: direction it shines (x, z), grade of the road along it, 1 = seen from all sides
    this.m = new THREE.Mesh(g, new THREE.ShaderMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -8, side: THREE.DoubleSide, uniforms: { uN: { value: race.world.tx.noise } },
      vertexShader: `attribute vec4 iA,iB,iC;varying vec2 v;varying vec3 k;varying vec2 w;void main(){v=vec2(position.x*2.,position.y+.5);vec2 q=cameraPosition.xz-iA.xz;float D=max(length(q),.5),hc=max(cameraPosition.y-iA.y,.4);q/=D;float R=D*iA.w/(iA.w+hc);float f=mix(smoothstep(-.05,.5,dot(q,iC.xy)),1.,iC.w)*exp(-D*.012);
        vec2 p=iA.xz+q*mix(R*.1,min(R*2.1+.6,D*.93),v.y)+vec2(q.y,-q.x)*position.x*2.*(iB.w+D*.006);w=p;k=iB.rgb*f;float y=iA.y+dot(p-iA.xz,iC.xy)*iC.z+.035;gl_Position=f<.01?vec4(2.,2.,2.,1.):projectionMatrix*viewMatrix*vec4(p.x,y,p.y,1.);}`,
      fragmentShader: `varying vec2 v;varying vec3 k;varying vec2 w;uniform sampler2D uN;void main(){float a=1.-v.x*v.x;a*=a*smoothstep(0.,.16,v.y)*pow(max(1.-v.y,0.),1.2);float n=texture2D(uN,w/3.7).g;gl_FragColor=vec4(k*a*(.55+.8*smoothstep(.25,.75,n)),1.);}` })); this.m.frustumCulled = false; this.m.renderOrder = 8; race.world.scene.add(this.m); this.n = 0;
  }
  put(x, y, z, h, r, g, b, w, dx, dz, gr, all) { const i = this.n; if (i >= this.N) return; this.n++; this.a.setXYZW(i, x, y, z, h); this.b.setXYZW(i, r, g, b, w); this.c.setXYZW(i, dx, dz, gr, all); }
  // one vehicle: two tail lamps, two head lamps, and its paint
  car(x, y, z, yaw, gr, wide, back, front, tail, head, col, near) { const s = Math.sin(yaw), c = Math.cos(yaw); for (const e of SIDE) { this.put(x - s * back + c * wide * e, y - gr * back, z - c * back - s * wide * e, .72, 1.7 * tail, .07 * tail, .03 * tail, .16, -s, -c, -gr, 0); if (head > 0) this.put(x + s * front + c * wide * e, y + gr * front, z + c * front - s * wide * e, .62, 1.9 * head, 1.75 * head, 1.45 * head, .2, s, c, gr, 0); } if (near && col) this.put(x, y, z, .55, col.r * near, col.g * near, col.b * near, wide + .25, s, c, gr, 1); }
  end() { this.g.instanceCount = this.n; for (const k of 'abc') this[k].needsUpdate = true; this.m.visible = this.n > 0; }
}
const SIDE = [1, -1];
ON.race.push(race => { if ((race.world.w.wet || 0) > .4 && !race.menu) race.wetS = new Streaks(race); });
ON.end.push(race => { if (race.wetS) { race.wetS.m.material.dispose(); race.wetS.g.dispose(); race.wetS = null; } });
ON.frame.push(race => {
  const S = race.wetS; if (!S) return; const w = race.world.w, T = race.T, c = race.cam.position, k = w.wet * (w.gloom ? .55 : w.night ? 1 : .35); S.n = 0;
  for (const e of race.cars) { if (e.wreck || !e.model.g.visible) continue; const o = T.at(e.s, O), d = Math.hypot(e.x - c.x, e.z - c.z); if (d > 150 || o.tun > .4 || o.f === '3') continue; const p = e.model.geo.sp, a = e.model.mats[0].color, q = k * (1 - (e.y - (e.gy ?? e.y)) * .4); if (q <= 0) continue; TC.r = a.r * .22; TC.g = a.g * .22; TC.b = a.b * .22; S.car(e.x, e.gy ?? e.y, e.z, e.yaw, o.grade * Math.cos(e.yaw - o.h), .66, -p.z0 - .05, p.z0 + p.L - .1, q * (e.brk ? 1.6 : .55), e.own ? 0 : q * .8, TC, d < 60 ? q : 0); }
  for (const t of race.tr) { if (t.hit || t.off) continue; const d = Math.hypot(t.x - c.x, t.z - c.z); if (d > 170) continue; const o = T.at(t.s, O); if (o.tun > .4 || o.f === '3') continue; const l = TL.l[t.kind]; S.car(t.x, t.y, t.z, t.h + (t.dir < 0 ? PI : 0), t.g * t.dir, TL.w[t.kind], l, l, k * .5, k, null, 0); }
  S.end();
});
const TC = { r: 0, g: 0, b: 0 };
