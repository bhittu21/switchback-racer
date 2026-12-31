// Sky physics: Rayleigh + Mie + ozone single scattering (computed once per race into a small table)
// and ray-marched volumetric clouds, refreshed a few tiles per frame into a sky dome.
import { THREE, clamp } from './core.js';
import { load } from './models.js';
import { gunzipSync } from '../lib/fflate.js';
const Rg = 6360e3, Rt = 6440e3, bR = [5.8e-6, 13.5e-6, 33.1e-6], oz = [.65e-6, 1.88e-6, .085e-6], HR = 8000, HM = 1200, PI = Math.PI;
const dens = h => [Math.exp(-h / HR), Math.exp(-h / HM), Math.max(0, 1 - Math.abs(h - 25000) / 15000)];
const exit = (h, mu) => { const r = Rg + h, b = r * mu; return -b + Math.sqrt(b * b + Rt * Rt - r * r); };
const ext = (d, bm, c) => bR[c] * d[0] + bm * 1.11 * d[1] + oz[c] * d[2];
export class Atmosphere {
  // sun: true direction (matches the baked shadows). elev: sun height used for its colour, in degrees. mie: haze.
  constructor({ sun, elev = 30, mie = 1, power = 20 }) {
    this.sun = sun; this.P = power; this.bm = 4e-6 * mie; const mu = Math.sin(elev * PI / 180); this.az = Math.atan2(sun.x, sun.z);
    // sunlight reaching each altitude
    this.T = []; for (let i = 0; i < 48; i++) { const h = 100 + (i / 47) ** 2 * 60000, L = exit(h, mu), n = 24, t = [0, 0, 0]; for (let k = 0; k < n; k++) { const s = (k + .5) / n * L, H = Math.sqrt((Rg + h) ** 2 + s * s + 2 * (Rg + h) * mu * s) - Rg, d = dens(H); for (let c = 0; c < 3; c++) t[c] += ext(d, this.bm, c) * L / n; } this.T.push(t.map(v => Math.exp(-v))); }
    this.ground = this.T[0]; const W = this.W = 96, H = this.H = 48; this.f = new Float32Array(W * H * 3); for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) { const el = (j / (H - 1)) ** 2 * PI / 2 + .002, a = i / (W - 1) * PI, c = this.march(el, a); this.f.set(c, (j * W + i) * 3); }
    const o = new Uint16Array(W * H * 4); for (let i = 0; i < W * H; i++) { for (let c = 0; c < 3; c++) o[i * 4 + c] = THREE.DataUtils.toHalfFloat(this.f[i * 3 + c]); o[i * 4 + 3] = 15360; } const t = this.tex = new THREE.DataTexture(o, W, H, THREE.RGBAFormat, THREE.HalfFloatType); t.minFilter = t.magFilter = THREE.LinearFilter; t.needsUpdate = true;
  }
  sunT(h) { const x = Math.sqrt(clamp((h - 100) / 60000, 0, 1)) * 47, i = Math.min(46, x | 0), u = x - i; return [0, 1, 2].map(c => this.T[i][c] * (1 - u) + this.T[i + 1][c] * u); }
  march(el, a) {
    const mu = Math.sin(el), L = exit(100, mu), n = 28, sE = Math.asin(clamp(this.sun.y, -1, 1)), cs = Math.cos(el) * Math.cos(sE) * Math.cos(a) + mu * Math.sin(sE), g = .78, pR = 3 / (16 * PI) * (1 + cs * cs), pM = 3 / (8 * PI) * (1 - g * g) * (1 + cs * cs) / ((2 + g * g) * Math.pow(1 + g * g - 2 * g * cs, 1.5)), od = [0, 0, 0], out = [0, 0, 0]; let p = 0;
    for (let k = 0; k < n; k++) { const s1 = L * ((k + 1) / n) ** 2, s = (p + s1) / 2, ds = s1 - p; p = s1; const h = Math.sqrt((Rg + 100) ** 2 + s * s + 2 * (Rg + 100) * mu * s) - Rg, d = dens(h), S = this.sunT(h); for (let c = 0; c < 3; c++) { const e = ext(d, this.bm, c) * ds; od[c] += e / 2; const T = Math.exp(-od[c]); od[c] += e / 2; out[c] += T * ds * S[c] * (bR[c] * d[0] * (pR + .045) + this.bm * d[1] * (pM + .04)); } }
    return out.map(v => v * this.P);
  }
  at(el, a) { const j = Math.sqrt(clamp(el / (PI / 2), 0, 1)) * (this.H - 1) | 0, i = Math.round(a / PI * (this.W - 1)), k = (j * this.W + i) * 3; return [this.f[k], this.f[k + 1], this.f[k + 2]]; }
}
export const ATMOS = `uniform sampler2D uSky;uniform float uAz;vec3 airlight(vec3 d){float a=abs(mod(atan(d.x,d.z)-uAz+9.42477796,6.28318531)-3.14159265);return texture2D(uSky,vec2((a/3.14159265*95.+.5)/96.,(sqrt(asin(clamp(d.y,0.,1.))/1.57079633)*47.+.5)/48.)).rgb;}`;

let vol = null; // 64^3 tileable noise: r Perlin-Worley shapes, g fine erosion
export async function cloudNoise(url) {
  if (vol) return vol; let p = gunzipSync(await load(url)); if (p.length % 2) { p = p.subarray(1); for (let i = 0; i < p.length; i += 512) for (let v = 0, k = i; k < i + 512; k++) { v = v + p[k] & 255; p[k] = v << 1; } } const M = 512 * 512, o = new Uint8Array(64 * 64 * 64 * 2); let q = 0; for (let k = 0; k < 64; k++) for (let j = 0; j < 64; j++) for (let i = 0; i < 64; i++) { const s = ((k >> 3) * 64 + j) * 512 + (k & 7) * 64 + i; o[q++] = p[s]; o[q++] = p[M + s]; }
  const t = new THREE.Data3DTexture(o, 64, 64, 64); t.format = THREE.RGFormat; t.type = THREE.UnsignedByteType; t.unpackAlignment = 1; t.minFilter = t.magFilter = THREE.LinearFilter; t.wrapS = t.wrapT = t.wrapR = THREE.RepeatWrapping; t.needsUpdate = true; return vol = t;
}
const f3 = a => `vec3(${a.map(v => (+v).toFixed(4)).join(',')})`;
export class Clouds {
  constructor(r, noise, at, w, sun, tier) {
    this.r = r; const S = this.S = [0, 384, 512, 704][tier], cs = (w.cs || at.ground).map((v, i) => v * (w.cp ?? 1)), RT = () => { const t = new THREE.WebGLRenderTarget(S, S, { type: THREE.HalfFloatType, depthBuffer: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter }); return t; }; this.t = [RT(), RT(), RT()]; this.N = 8; this.i = 0; this.time = 0; this.u = { uV: { value: noise }, uSky: { value: at.tex }, uAz: { value: at.az }, uT: { value: 0 } };
    const L = w.top ? new THREE.Vector3(.25, 1, .15) : sun.clone(); L.y = Math.max(L.y, .22); L.normalize(); this.m = new THREE.ShaderMaterial({ depthTest: false, depthWrite: false, toneMapped: false, uniforms: this.u, vertexShader: 'varying vec2 v;void main(){v=uv*2.-1.;gl_Position=vec4(position.xy,0.,1.);}', fragmentShader: `precision highp float;precision highp sampler3D;varying vec2 v;uniform sampler3D uV;uniform float uT;${ATMOS}vec3 air(vec3 d){return mix(airlight(d),mix(${f3(w.hor)},${f3(w.zen)},pow(max(d.y,0.),.42)),${w.art.toFixed(2)});}
      const vec3 SUN=${f3(L.toArray())};const vec3 SUNV=${f3(sun.toArray())};const float B=${(w.cb || 1500).toFixed(1)},H=${(w.ch || 1700).toFixed(1)},R=6360000.;
      float dn(vec3 p,float h,bool fine){vec3 q=p+vec3(uT*9.,0.,uT*6.);float n=texture(uV,q/vec3(6400.,5200.,6400.)).r;float big=texture(uV,vec3(q.x/41000.,.37,q.z/41000.)).r;float cov=clamp(${w.cloud.toFixed(3)}+(big-.52)*${(w.cv ?? .9).toFixed(2)},0.,1.);
        float g=smoothstep(0.,.13,h)*smoothstep(1.,${(w.flat ?? .35).toFixed(2)},h);float d=clamp((n*g-(1.-cov))/max(cov,.05),0.,1.);if(d<=0.||!fine)return d;float e=texture(uV,q/1350.).g*.65+texture(uV,q/520.).g*.35;d=clamp(d-(1.-e)*.34*(1.-d*.75),0.,1.);return d;}
      float hg(float c,float g){return (1.-g*g)/(12.566*pow(1.+g*g-2.*g*c,1.5));}
      void main(){float r2=dot(v,v);if(r2>1.06){gl_FragColor=vec4(0.,0.,0.,1.);return;}vec3 d=normalize(vec3(2.*v.x,max(1.-r2,.012),2.*v.y));float b=R*d.y,t0=-b+sqrt(b*b+2.*R*B+B*B),t1=-b+sqrt(b*b+2.*R*(B+H)+(B+H)*(B+H));t1=min(t1,t0+16000.);
        const int N=${[0, 26, 34, 46][tier]};float st=(t1-t0)/float(N),j=fract(52.9829189*fract(dot(gl_FragCoord.xy,vec2(.06711056,.00583715))));float t=t0+st*j;float T=1.;vec3 C=vec3(0.);float c=dot(d,SUNV);float ph=mix(hg(c,.72),hg(c,-.18),.42)*6.5+.10;${w.top ? 'ph=.34;' : ''}vec3 amb=air(normalize(vec3(.2,1.,.1)))*${(w.ca ?? 1).toFixed(2)};vec3 hz=air(vec3(-SUNV.x,.12,-SUNV.z));float D=0.,W=0.;
        for(int i=0;i<N;i++){vec3 p=d*t;float h=(length(p+vec3(0.,R,0.))-R-B)/H;float s=dn(p,h,true);if(s>.004){float od=0.;float l=70.;vec3 q=p;for(int k=0;k<5;k++){q+=SUN*l;od+=dn(q,clamp((length(q+vec3(0.,R,0.))-R-B)/H,0.,1.),k<2)*l;l*=1.75;}
          float se=s*${(w.cd ?? .011).toFixed(4)};float be=max(exp(-od*.0105),.55*exp(-od*.0028));float pw=1.-exp(-s*7.);vec3 S=${f3(cs)}*be*ph*mix(1.,pw,.55)+(amb*.85+hz*.35)*(.32+.68*h);float a=exp(-se*st);C+=T*(1.-a)*S;D+=T*(1.-a)*t;W+=T*(1.-a);T*=a;if(T<.015){T=0.;break;}}t+=st;}
        float dist=W>0.?D/W:0.;float fade=exp(-dist/${(w.cf || 26000).toFixed(1)});C=mix(air(d)*W,C,fade);float edge=smoothstep(.0,.045,d.y);C*=edge;T=mix(1.,T,edge);gl_FragColor=vec4(C,T);}` });
    this.q = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.m); this.q.frustumCulled = false; this.sc = new THREE.Scene(); this.sc.add(this.q); this.cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1); this.un = { uC0: { value: null }, uC1: { value: null }, uCm: { value: 0 } }; for (const t of this.t.slice(0, 2)) { this.full(t); this.time += 5; } this.u.uT.value = this.time; this.bind();
  }
  tile(t, k) { const r = this.r, N = this.N, s = this.S / N, x = (k % N) * s, y = Math.floor(k / N) * s, pt = r.getRenderTarget(), ac = r.autoClear; t.scissorTest = true; t.scissor.set(x, y, s, s); r.autoClear = false; r.setRenderTarget(t); r.render(this.sc, this.cam); r.setRenderTarget(pt); r.autoClear = ac; t.scissorTest = false; }
  full(t) { this.u.uT.value = this.time; for (let k = 0; k < this.N * this.N; k++) this.tile(t, k); }
  bind() { this.un.uC0.value = this.t[0].texture; this.un.uC1.value = this.t[1].texture; }
  // spread one refresh over ~64 frames, cross-fading between finished domes
  update(tiles = 1) { for (let q = 0; q < tiles; q++) { this.tile(this.t[2], this.i++); if (this.i >= this.N * this.N) { this.i = 0; this.t.push(this.t.shift()); this.time += 5; this.u.uT.value = this.time; this.bind(); } } this.un.uCm.value = this.i / (this.N * this.N); }
  dispose() { this.t.forEach(t => t.dispose()); this.m.dispose(); this.q.geometry.dispose(); }
}
