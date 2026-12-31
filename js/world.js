// The mountain: terrain, road, tunnels, bridges, forest, sky and weather.
import { THREE, Track, clamp, lerp, sstep, rng } from './core.js';
import { mergeGeometries } from '../lib/BufferGeometryUtils.js';
import { gltf, flat, load } from './models.js';
import { gunzipSync } from '../lib/fflate.js';
import { WEATHER } from './weather.js';
import { Flags } from './cloth.js';
import { Atmosphere, Clouds, ATMOS, cloudNoise } from './atmos.js';
import { erosionNormals, waves, waveGLSL } from './terrainfx.js';
import { bumpTex, smallNormal, road as bumpRoad, tunnel as bumpTunnel, concrete as bumpConc, rail as bumpRail, rock as bumpRock, rockN as bumpRockN } from './bump.js';
const V3 = THREE.Vector3, SIZE = 2048, N = 1024, HALF = 1024, CELL = 2;
const loader = new THREE.TextureLoader(), cache = new Map();
// Pictures are stored as .bin so that no host or image optimiser can resize or recompress them on the way.
const blobUrl = async n => { const b = await load('assets/' + n); return URL.createObjectURL(new Blob([b], { type: b[0] === 0xFF ? 'image/jpeg' : 'image/webp' })); };
export function tex(name, srgb = false, wrap = true) {
  if (cache.has(name)) return cache.get(name);
  const p = blobUrl(name).then(u => loader.loadAsync(u)).then(t => { if (srgb) t.colorSpace = THREE.SRGBColorSpace; if (wrap) t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 4; return t; });
  p.catch(() => cache.delete(name)); cache.set(name, p); return p;
}
// Every picture arrives small first, so the game opens quickly; the sharp one follows behind the menu and takes its place (World.sharpen).
const QUICK = new Set(['rock', 'rock_n', 'cliff', 'cliff_n', 'grass', 'grass_n', 'soil', 'soil_n', 'mead', 'scree', 'road', 'road_n', 'trees2', 'trees2_n', 'bush', 'bush_n'].map(n => n + '.bin')), live = new Map(), breath = () => new Promise(f => setTimeout(f, 0));
// every picture of a map: its place in the shaders, the small file it starts with, and the sharp one for this quality
export function pictures(map, q) {
  const E = map === 'ember', cl = E ? 'cliff' : 'rock', fl = E ? 'soil' : 'grass', P = q.full ? '' : 's/';
  return [['road', 'road', 1], ['rock', cl, 1], ['flat', fl, 1], ['scree', 'scree', 1], ['far', E ? 'sand' : 'mead', 1], ['road_n', 'road_n'], ['flat_n', fl + '_n'], ['rock_n', cl + '_n'], ...(E ? [] : [['trees', 'trees2', 1, false], ['trees_n', 'trees2_n', 0, false]]), ['bush', 'bush', 1, false], ['bush_n', 'bush_n', 0, false], ['tuft', 'tuft', 1, false], ['conc', 'conc', 1], ['snow', 'snow', 1]].map(([k, n, c, wr]) => {
    const f = n + '.bin', small = (QUICK.has(f) ? 'q/' : 's/') + f; return { k, f, c: !!c, wr, small, best: q.tier < 2 && ['rock_n', 'flat_n', 'road_n'].includes(k) ? small : (q.tier > 1 && k.startsWith('trees') ? '' : P) + f }; });
}
// Mountain heights: plain numbers (high bytes, low bytes, distance to road), never a picture. Checked before use.
async function heights(url, n, lo, hi) {
  let raw = gunzipSync(await load('assets/' + url)); const N2 = n * n, h = new Float32Array(N2), k = (hi - lo) / 65535;
  if (raw.length === N2 * 3 + 1 && raw[0] === 80) { // packed: each point stored as its difference from the slope around it (about a third smaller)
    raw = raw.subarray(1); const v = new Int32Array(N2), dist = new Uint8Array(N2);
    for (let j = 0, i = 0; j < n; j++) for (let c = 0; c < n; c++, i++) { const z = raw[i] * 256 + raw[N2 + i], y = raw[2 * N2 + i], L = c > 0, U = j > 0;
      v[i] = ((z & 1 ? -(z + 1) / 2 : z / 2) + (L && U ? v[i - 1] + v[i - n] - v[i - n - 1] : L ? v[i - 1] : U ? v[i - n] : 0)) & 65535; dist[i] = (y & 1 ? -(y + 1) / 2 : y / 2) + (L && U ? dist[i - 1] + dist[i - n] - dist[i - n - 1] : L ? dist[i - 1] : U ? dist[i - n] : 0); h[i] = lo + v[i] * k; }
    return { h, dist };
  }
  if (raw.length !== N2 * 3) throw new Error('damaged map file ' + url);
  for (let i = 0; i < N2; i++) h[i] = lo + (raw[i] * 256 + raw[N2 + i]) * k; return { h, dist: raw.slice(N2 * 2) };
}
function normalTex(h, n, cell) {
  const o = new Uint8Array(n * n * 4);
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const a = h[j * n + Math.min(i + 1, n - 1)] - h[j * n + Math.max(i - 1, 0)], b = h[Math.min(j + 1, n - 1) * n + i] - h[Math.max(j - 1, 0) * n + i], y = 2 * cell, l = 1 / Math.hypot(a, y, b), k = (j * n + i) * 4;
    o[k] = (-a * l * .5 + .5) * 255; o[k + 1] = (y * l * .5 + .5) * 255; o[k + 2] = (-b * l * .5 + .5) * 255; o[k + 3] = 255;
  }
  const t = new THREE.DataTexture(o, n, n); t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter; t.generateMipmaps = true; t.anisotropy = 4; t.needsUpdate = true; return t;
}
const g3 = a => `vec3(${a.map(v => (+v).toFixed(4)).join(',')})`;
export const U = { uTime: { value: 0 }, uHeadP: { value: new V3() }, uHeadD: { value: new V3(0, 0, 1) }, uHeadI: { value: 0 }, uM: { value: null }, uNoise: { value: null }, uFlash: { value: 0 }, uCarP: { value: new V3() }, uCarV: { value: new V3() } };

// Atmosphere replaces three's flat fog in every material, before tone mapping.
const OPAQUE = THREE.ShaderChunk.opaque_fragment;
{ // sun shadows: five filtered samples instead of seventeen, close to the same look for a third of the cost
  const c = THREE.ShaderChunk.shadowmap_pars_fragment, t = (a, b) => `texture2DCompare( shadowMap, shadowCoord.xy + vec2( ${a}, ${b} ), shadowCoord.z )`, a = c.indexOf('shadow = (', c.indexOf('SHADOWMAP_TYPE_PCF )')), b = c.indexOf(';', c.indexOf('1.0 / 17.0', a));
  if (a > 0 && b > a) THREE.ShaderChunk.shadowmap_pars_fragment = c.slice(0, a) + `shadow = ( ${t('dx2', 'dy0')} + ${t('dx1', 'dy2')} + ${t('dx3', 'dy1')} + ${t('dx0', 'dy3')} + ${t('0.0', '0.0')} ) * 0.2` + c.slice(b);
}
function installFog(w, sun) {
  const C = THREE.ShaderChunk;
  C.fog_pars_vertex = `#ifdef USE_FOG\n varying vec3 vFogP;\n#endif`;
  C.fog_vertex = `#ifdef USE_FOG\n vFogP=(vec4(mvPosition.xyz,0.)*viewMatrix).xyz;\n#endif`;
  C.fog_pars_fragment = `#ifdef USE_FOG\n varying vec3 vFogP;\n vec3 aero(vec3 c){float fd=length(vFogP);vec3 r=vFogP/max(fd,.01);float hk=${w.low ? '.022' : '.006'};float ry=abs(r.y)<.001?.001:r.y;
   float a=${w.den.toFixed(6)}*exp(-max(cameraPosition.y-20.,-20.)*hk*.6)*(1.-exp(-ry*fd*hk))/(ry*hk);vec3 f=1.-exp(-max(a,0.)*${w.gloom || w.low ? 'vec3(1.)' : 'vec3(.80,1.,1.34)'});float g=pow(max(dot(r,${g3(sun)}),0.),5.);return mix(c,mix(${g3(w.fog)},${g3(w.fs)},g*.85),min(f,vec3(.985)));}\n#endif`;
  C.fog_fragment = '';
  C.opaque_fragment = OPAQUE + `\n#ifdef USE_FOG\n gl_FragColor.rgb=aero(gl_FragColor.rgb);\n#endif\n`;
}
const LIT_PARS = `varying vec3 vW;uniform sampler2D uM;uniform sampler2D uNoise;uniform float uTime;uniform vec3 uHeadP;uniform vec3 uHeadD;uniform float uHeadI;uniform float uFlash;
float gSun=1.;float gAo=1.;vec3 gAdd=vec3(0.);
vec3 headL(vec3 p){vec3 l=p-uHeadP;float d=length(l);l/=max(d,.1);float c=dot(l,uHeadD);return vec3(1.,.95,.86)*.42*uHeadI*(smoothstep(.80,.985,c)*7.+smoothstep(.45,.95,c)*2.2)/(1.+d*d*.0016)*smoothstep(.5,4.,d);}
vec2 oa=vec2(0.),ob=vec2(0.);float of_=0.;
void bomb(vec2 uv){float l=texture2D(uNoise,uv*.071).g*9.;float i=floor(l);of_=fract(l);oa=sin(vec2(3.,7.)*i);ob=sin(vec2(3.,7.)*(i+1.));}
float bFar=0.;
vec3 btex(sampler2D t,vec2 uv){vec2 dx=dFdx(uv),dy=dFdy(uv);if(bFar>.5)return textureGrad(t,uv,dx,dy).rgb;vec3 a=textureGrad(t,uv+oa,dx,dy).rgb,b=textureGrad(t,uv+ob,dx,dy).rgb;return mix(a,b,smoothstep(.25,.75,of_-.12*dot(a-b,vec3(1.))));}
float lampS(float s){float p=abs(fract(s/16.)-.5)*16.;return 1./(1.+p*p*.075);}
`;
// Adds baked sun shadow + occlusion, headlights and custom surface code to a stock material.
export function lit(mat, { pars = '', vpars = '', vert = '', map = '', rough = '', normal = '', uniforms = {}, noMask = false, key = '', end = '', amb = 1, cs = true } = {}) {
  mat.onBeforeCompile = sh => {
    Object.assign(sh.uniforms, U, uniforms);
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vW;\n' + vpars)
      .replace('#include <begin_vertex>', '#include <begin_vertex>\n' + vert)
      .replace('#include <fog_vertex>', `#include <fog_vertex>
      {vec4 q=vec4(transformed,1.);
      #ifdef USE_INSTANCING
      q=instanceMatrix*q;
      #endif
      vW=(modelMatrix*q).xyz;}`);
    let f = sh.fragmentShader.replace('#include <common>', '#include <common>\n' + LIT_PARS + pars)
      .replace('#include <map_fragment>', (noMask ? '' : `{vec3 m0=texture2D(uM,(vW.xz+${HALF}.)/${SIZE}.).rgb;gSun=m0.b;gAo=max(m0.g,.36);}\n`) + '#include <map_fragment>\n' + map)
      .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
      ${cs && cloudSh ? `gSun*=1.-${cloudSh}*smoothstep(.50,.62,texture2D(uNoise,vW.xz/1500.+uTime*vec2(.0042,.0028)).r*.72+texture2D(uNoise,vW.xz/520.+uTime*vec2(.0042,.0028)*2.9).g*.28);` : ''}
      reflectedLight.directDiffuse*=gSun;reflectedLight.directSpecular*=gSun;reflectedLight.indirectDiffuse*=gAo*${amb.toFixed(2)};reflectedLight.indirectSpecular*=gAo;
      reflectedLight.indirectDiffuse+=diffuseColor.rgb*(gAdd+headL(vW)+uFlash*vec3(.8,.9,1.2)*gAo);${end}`);
    if (rough) f = f.replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\n' + rough);
    if (normal) f = f.replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\n' + normal);
    sh.fragmentShader = f;
  };
  mat.customProgramCacheKey = () => key + (noMask ? 'n' : '') + pars.length + map.length + rough.length + normal.length + vert.length + end.length + amb + cloudSh + fogKey; return mat;
}
let fogKey = '', cloudSh = '';

export class World {
  constructor(renderer, q) { this.r = renderer; this.q = q; this.scene = new THREE.Scene(); this.scene.matrixWorldAutoUpdate = true; this.disposables = []; }
  async load(map, weather, progress = () => { }) {
    this.map = map; this.wkey = weather; let w = this.w = WEATHER[weather], s = this.scene; const ember = this.ember = map === 'ember';
    const j = JSON.parse(new TextDecoder().decode(await load(`assets/${map}.json`))); const T = this.track = new Track(j); progress(.1);
    const [near, far, mImg] = await Promise.all([heights(map + '-h.bin', N, j.lo, j.hi), heights(map + '-f.bin', 257, j.flo, j.fhi), tex(map + '-m.bin', false, false)]); progress(.35);
    this.H = near.h; this.D = near.dist;
    const tx = {}, want = this.want = [];
    await Promise.all([...pictures(map, this.q).map(async ({ k, f, c, wr, small, best }) => {
      let e = live.get(f); const from = e ? e.has : globalThis.SB_LOAD?.have('assets/' + best) ? best : small, t = e ? e.t : await tex(from, c, wr); t.anisotropy = this.q.aniso || 4; tx[k] = t; e = live.get(f); if (!e) live.set(f, e = { t, has: from }); if (e.has !== best) want.push({ e, best });
    }),
      tex('noise.bin').then(t => tx.noise = t), tex('water_n.bin').then(t => tx.water_n = t), gltf(`assets/m/rock_${ember ? 'e' : 's'}.glb`).then(g => this.rockG = g)]);
    this.tx = tx; progress(.6); await globalThis.SB_FONTS; await breath();
    { const c = document.createElement('canvas'); c.width = c.height = 512; const g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(mImg.image, 0, 0, 512, 512); this.maskPx = g.getImageData(0, 0, 512, 512).data; }
    // the shading map reads top-down like the heights; flipped, every shadow lands on the wrong side of the map
    if (mImg.flipY) { mImg.flipY = false; mImg.needsUpdate = true; } U.uM.value = mImg; U.uNoise.value = tx.noise;
    this.sun = new V3(...j.sun).normalize();
    { // the scattering table also colours the haze, so sky and distance always agree
      const a = this.atmo = new Atmosphere({ sun: this.sun, elev: w.elev, mie: w.mie, power: w.pw }), mx = (p, q) => p.map((v, i) => v + (Math.min(q[i], 2.4) - v) * (1 - w.art)); w = this.w = { ...w, fog: mx(w.fog, a.at(.06, 1.7)), fs: mx(w.fs, a.at(.06, 0)) }; }
    this.vol = await cloudNoise('assets/cloud3d.bin'); installFog(w, j.sun); fogKey = map + weather + (this.q.tier); cloudSh = this.q.tier > 1 && !w.gloom && !w.night ? (w.low ? '.35' : '.62') : '';
    s.fog = new THREE.FogExp2(0, 1); s.background = null;
    const sunL = this.sunL = new THREE.DirectionalLight(new THREE.Color(...w.sun), w.si); s.add(sunL, sunL.target); sunL.position.copy(this.sun).multiplyScalar(120);
    if (this.q.shadow) { sunL.castShadow = true; sunL.shadow.mapSize.setScalar(this.q.shadow); const c = sunL.shadow.camera, e = this.q.tier > 2 ? 52 : this.q.tier > 1 ? 34 : 20; c.left = c.bottom = -e; c.right = c.top = e; c.near = 20; c.far = 240; sunL.shadow.bias = -.0012; sunL.shadow.normalBias = .05; }
    s.add(this.hemi = new THREE.HemisphereLight(new THREE.Color(...w.sky), new THREE.Color(...w.gnd), w.hi * 1.0));
    this.sky(); progress(.7); await breath();
    this.terrain(near, far, j); await breath(); this.road(); progress(.82); await breath(); this.structures(); await breath(); this.nature(); await breath(); this.grass(); await breath(); this.flags = new Flags(this, lit); this.precip(); progress(.95);
    this.base = s.children.length;
  }
  height(x, z) {
    const u = clamp((x + HALF) / CELL, 0, N - 1.01), v = clamp((z + HALF) / CELL, 0, N - 1.01), i = u | 0, j = v | 0, a = u - i, b = v - j, h = this.H, k = j * N + i;
    return (h[k] * (1 - a) + h[k + 1] * a) * (1 - b) + (h[k + N] * (1 - a) + h[k + N + 1] * a) * b;
  }
  mask(x, z, c) { const i = clamp((x + HALF) / 4 | 0, 0, 511), j = clamp((z + HALF) / 4 | 0, 0, 511); return this.maskPx[(j * 512 + i) * 4 + c] / 255; }
  add(m) { this.scene.add(m); return m; }

  // Sky dome: scattering table + sun or moon disc + ray-marched cloud dome.
  sky() {
    const w = this.w; this.clouds = new Clouds(this.r, this.vol, this.atmo, w, this.sun, this.q.tier); const C = this.clouds.un;
    const frag = env => `precision highp float;varying vec3 vD;uniform float uTime,uFlash;uniform sampler2D uC0,uC1;uniform float uCm;${ATMOS}const vec3 SUN=${g3(this.sun.toArray())};
      void main(){vec3 d=normalize(vD);float sd=max(dot(d,SUN),0.);vec3 c=airlight(vec3(d.x,max(d.y,.0006),d.z));c=mix(c,mix(${g3(w.hor)},${g3(w.zen)},pow(max(d.y,0.),.42)),${w.art.toFixed(2)});
      vec3 disc=${g3(w.sun)}*(pow(sd,${w.night ? '2600.' : '3200.'})*${w.gloom ? '0.' : w.night ? '7.' : '46.'}+pow(sd,60.)*${(w.gloom ? .03 : w.night ? .07 : .30).toFixed(2)});
      ${w.night ? `{vec2 g=vec2(atan(d.x,d.z)*90.,d.y*130.);vec2 id=floor(g);float h=fract(sin(dot(id,vec2(12.98,78.23)))*43758.5);vec2 f=fract(g)-.5;disc+=step(.955,h)*smoothstep(.16*fract(h*77.),0.,length(f))*vec3(.8,.9,1.2)*smoothstep(.03,.3,d.y)*1.6;}` : ''}
      vec2 p=d.xz/(1.+max(d.y,0.))*.5+.5;vec4 k=mix(texture2D(uC0,p),texture2D(uC1,p),uCm);if(d.y<=0.)k=vec4(0.,0.,0.,1.);
      c=c*k.a+k.rgb+disc*k.a*k.a;c+=uFlash*(1.-k.a*.7)*vec3(.5,.6,.85);
      c=mix(c,mix(${g3(w.fog)},${g3(w.fs)},pow(sd,5.)*.85),exp(-max(d.y,0.)*${(w.low ? 3.4 : w.gloom ? 6.5 : 22).toFixed(1)}));
      if(d.y<0.)c=mix(c,${g3(w.gnd)}*${g3(w.sky)}*2.2,smoothstep(0.,-.12,d.y));gl_FragColor=vec4(min(c,vec3(${env ? 7 : w.night ? 6 : 30}.)),1.);}`;
    const un = { uTime: U.uTime, uFlash: U.uFlash, uSky: { value: this.atmo.tex }, uAz: { value: this.atmo.az }, uC0: C.uC0, uC1: C.uC1, uCm: C.uCm }, mk = env => new THREE.ShaderMaterial({ side: THREE.BackSide, depthWrite: false, depthTest: true, fog: false, toneMapped: false, uniforms: un, vertexShader: `varying vec3 vD;void main(){vD=position;vec4 p=projectionMatrix*vec4(mat3(viewMatrix)*position*100.,1.);gl_Position=p${env ? '' : '.xyww'};}`, fragmentShader: frag(env) });
    const mesh = new THREE.Mesh(new THREE.SphereGeometry(1, 32, 20), mk(false)); mesh.frustumCulled = false; mesh.renderOrder = 5; const es = new THREE.Scene(), em = mk(true); es.add(new THREE.Mesh(mesh.geometry, em));
    const pm = new THREE.PMREMGenerator(this.r); this.envRT = pm.fromScene(es, 0, .1, 1000); this.scene.environment = this.envRT.texture; this.scene.environmentIntensity = w.env; pm.dispose(); em.dispose(); this.add(mesh);
  }

  terrain(near, far, j) {
    const w = this.w, tx = this.tx, ember = this.ember, hi = this.q.tier > 1;
    const hT = (h, n) => { const t = new THREE.DataTexture(h, n, n, THREE.RedFormat, THREE.FloatType); t.needsUpdate = true; return t; };
    const mk = (isFar, portal) => {
      const n = isFar ? 257 : N, half = isFar ? 6144 : HALF, cell = isFar ? 48 : CELL, S = ember ? '11.' : '17.';
      const u = { uH: { value: isFar ? this.fH : this.nH }, uN: { value: isFar ? this.fN : this.nN }, uRock: { value: tx.rock }, uRockN: { value: hi || isFar ? tx.rock_n : smallNormal(tx.rock_n) }, uFlat: { value: tx.flat }, uFlatN: { value: tx.flat_n }, uFar: { value: tx.far }, uScree: { value: tx.scree }, uSnow: { value: tx.snow }, uPort: { value: this.portals } };
      const pbr = hi, m = lit(pbr ? new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 1, metalness: 0 }) : new THREE.MeshLambertMaterial({ color: 0xffffff }), {
        key: 'ter' + isFar + portal + hi, noMask: true, uniforms: u, amb: pbr ? .82 : 1.3, rough: pbr ? 'roughnessFactor=gRough;' : '',
        vpars: `uniform highp sampler2D uH;`,
        vert: `{vec2 wp=(modelMatrix*vec4(position,1.)).xz;ivec2 tc=clamp(ivec2(floor((wp+${half}.)/${cell}.+.5)),ivec2(0),ivec2(${n - 1}));transformed.y=texelFetch(uH,tc,0).r+position.y;}`,
        pars: `uniform sampler2D uN,uRock,uRockN,uFlat,uFlatN,uFar,uScree,uSnow;uniform vec4 uPort[8];vec3 gN;float gRough=.95;float gFl=0.;vec3 gRn=vec3(.5,.5,.9),gFn=vec3(.5,.5,.9);float lm(vec3 c){return dot(c,vec3(.3,.5,.2));}vec2 gBr=vec2(0.);`,
        map: `
        ${portal ? `for(int i=0;i<4;i++){vec4 a=uPort[i*2],b=uPort[i*2+1];vec3 q=vW-a.xyz;float al=q.x*b.x+q.z*b.y,la=q.x*b.y-q.z*b.x;if(abs(al)<6.5&&abs(la)<10.8&&q.y<9.6)discard;}` : ''}
        vec2 muv=(vW.xz+${half}.+${cell / 2}.)/${(n * cell)}.;vec4 er=texture2D(uN,muv);gN=normalize(er.xyz*2.-1.);float gul=er.a;
        ${isFar ? 'float fl=.4;gSun=1.;gAo=1.;' : `vec3 mk=texture2D(uM,(vW.xz+${HALF + 1}.)/${SIZE}.).rgb;float fl=mk.r;gAo=max(mk.g,.36);gSun=mk.b;`}
        gAo*=mix(1.,.55+.75*gul,smoothstep(.97,.75,gN.y));fl=max(fl,smoothstep(.46,.18,gul)*.85);float cd=length(vFogP);vec3 nz=texture2D(uNoise,vW.xz/420.).rgb;vec3 nz2=texture2D(uNoise,vW.xz/53.).rgb;
        vec3 an=abs(gN);float bx=smoothstep(.35,.65,an.x/(an.x+an.z+.001));vec2 ux=vec2(vW.z,vW.y),uz=vec2(vW.x,vW.y);
        vec2 ur=mix(uz,ux,step(.5,bx)+(nz2.r-.5)*0.);bool near_=cd<${isFar ? '0.' : hi ? '420.' : '150.'};
        ${hi ? `bFar=step(${this.q.tier > 2 ? '320.' : '140.'},cd);bomb(ur/${S});vec3 rk=bx<.02?btex(uRock,uz/${S}):bx>.98?btex(uRock,ux/${S}):mix(btex(uRock,uz/${S}),btex(uRock,ux/${S}),bx);${isFar ? '' : `if(near_)gRn=btex(uRockN,ur/${S});`}` : `vec3 rk=mix(texture2D(uRock,uz/${S}).rgb,texture2D(uRock,ux/${S}).rgb,bx);`}
        vec3 rk2=mix(texture2D(uRock,uz/${ember ? 'vec2(210.,96.)' : '113.'}).rgb,texture2D(uRock,ux/${ember ? 'vec2(210.,96.)' : '113.'}).rgb,bx);
        ${ember ? `rk*=mix(vec3(.75),vec3(1.5),smoothstep(.02,.20,lm(rk2)));rk=mix(rk,rk2,.30+.25*smoothstep(80.,600.,cd));rk*=1.55+.5*nz.g;rk=mix(rk,vec3(lm(rk))*vec3(1.35,.95,.66),.22+.25*nz2.r);` : `rk*=mix(vec3(.62),vec3(1.32),smoothstep(.10,.42,lm(rk2)));rk=mix(rk,rk2,.18+.3*smoothstep(80.,600.,cd));rk*=(.62+.42*nz.r)*mix(vec3(.92,.97,1.02),vec3(1.04,.99,.90),nz.g);`}
        float sl=gN.y+(nz2.g-.5)*.16;
        ${hi ? 'bomb(vW.xz/2.7);vec3 fr=btex(uFlat,vW.xz/2.7);' + (isFar ? '' : 'if(cd<160.){gFn=btex(uFlatN,vW.xz/2.7);}') : 'vec3 fr=texture2D(uFlat,vW.xz/2.7).rgb;'}
        vec3 f2=texture2D(uFar,vW.xz/29.).rgb;vec3 f3=texture2D(uFar,vW.zx/131.).rgb;float fk=smoothstep(8.,130.,cd);
        ${ember ? `vec3 sd=mix(f2,f3,.5)*vec3(1.25,.72,.44);vec3 flt=mix(fr*2.6*vec3(1.05,1.05,.95),sd,.25+.6*smoothstep(.42,.66,nz2.r*.6+nz.g*.4)+.0*fk);flt=mix(flt,flt*(.7+1.1*lm(f3)),.8);flt=mix(flt,flt*vec3(.74,.88,.62),smoothstep(.52,.66,nz2.r)*.4);
          diffuseColor.rgb=mix(rk,flt,smoothstep(.70,.84,sl+(lm(flt)-lm(rk))*.25));`
            : `fr*=vec3(.50,.68,.44);vec3 gfar=mix(f2,f3,.45)*vec3(.80,1.02,.95);vec3 gr=mix(fr*mix(vec3(1.),gfar/max(lm(gfar),.02)*.55+.45,.6),gfar,.25+.6*fk);gr*=mix(vec3(.72,.92,.66),vec3(1.18,1.04,.74),nz.g)*(.75+.5*nz2.b);
          vec3 sc=${hi ? 'mix(texture2D(uScree,vW.xz/3.1).rgb,texture2D(uScree,vW.xz/23.).rgb,.35+.4*fk)' : 'texture2D(uScree,vW.xz/7.).rgb'}*1.15;
          float alt=vW.y+(nz.r-.5)*110.+(nz2.g-.5)*40.;gr=mix(gr,sc,smoothstep(.42,.80,fl*.42+smoothstep(140.,270.,alt)*.8+(nz2.r-.5)*.7));
          diffuseColor.rgb=mix(rk,gr,smoothstep(.70,.84,sl+(lm(gr)-lm(rk))*.3));`}
        gFl=smoothstep(.70,.84,sl);float lumR=lm(diffuseColor.rgb);gRough=near_?clamp(mix(gRn.b,gFn.b,gFl)+.08,.5,1.):clamp(1.06-lumR*.55-.10*(1.-gN.y),.7,1.);
        float sn=0.;${w.snow ? `sn=smoothstep(.55,.80,sl+nz2.b*.1)*(.72+.28*nz2.g);` : ember ? '' : `sn=smoothstep(215.,330.,vW.y+(nz.r-.5)*150.+(nz2.g-.5)*50.)*smoothstep(.50,.74,sl);`}
        sn*=mix(1.,smoothstep(.10,.42,gul),step(gN.y,.86)*.6);diffuseColor.rgb*=mix(1.,.80+.4*gul,smoothstep(.95,.7,gN.y));if(sn>.01){vec3 sc_=texture2D(uSnow,vW.xz/3.3).rgb*texture2D(uSnow,vW.xz/21.).rgb*vec3(4.9,5.1,5.35);diffuseColor.rgb=mix(diffuseColor.rgb,min(sc_*1.05,vec3(.9)),smoothstep(.0,.6,sn+(lumR-.2)*-.4*sn));}gRough=mix(gRough,.58+.2*nz2.b,sn);gFl=mix(gFl,1.,sn);
        ${hi || isFar ? '' : bumpRock(S)}
        ${w.wet ? `diffuseColor.rgb*=mix(1.,.66,${w.wet.toFixed(2)}*(1.-sn));gRough=mix(gRough,mix(.30,.62,gul),${w.wet.toFixed(2)}*(1.-sn));` : ''}`,
        normal: `vec3 nw=gN;${hi && !isFar ? `if(near_){vec2 a=gRn.rg*2.-1.;float k=(1.-gFl)*(1.-smoothstep(200.,420.,cd))*1.35;vec3 tg=mix(vec3(1.,0.,0.),vec3(0.,0.,1.),step(.5,bx));vec2 c=(gFn.rg*2.-1.)*gFl*(1.-smoothstep(60.,160.,cd))*1.1;nw=normalize(nw+(tg*a.x+vec3(0.,1.,0.)*a.y)*k+vec3(c.x,0.,c.y));}` : ''}${hi || isFar ? '' : bumpRockN}normal=normalize((viewMatrix*vec4(nw,0.)).xyz);`
      }); return m;
    };
    this.nH = hT(near.h, N); this.fH = hT(far.h, 257); { const Q = this.q.tier, R = this.r, dt = this.dT = new THREE.DataTexture(this.D, N, N, THREE.RedFormat, THREE.UnsignedByteType); dt.minFilter = dt.magFilter = THREE.LinearFilter; dt.unpackAlignment = 1; dt.needsUpdate = true;
      this.eN = erosionNormals(R, this.nH, N, CELL, HALF, Q > 1 ? 2048 : 1024, ember ? { dTex: dt, scale: 34, amp: 2.6, oct: 5, sharp: .8 } : { dTex: dt, scale: 58, amp: 5.2, oct: 5 }); this.eF = erosionNormals(R, this.fH, 257, 48, 6144, 1024, ember ? { scale: 330, amp: 24, oct: 5 } : { scale: 620, amp: 64, oct: 6 }); this.nN = this.eN.texture; this.fN = this.eF.texture; }
    const T = this.track; this.portals = []; this.portalS = [];
    for (let i = 0; i < T.n; i++) { const a = T.f[(i - 1 + T.n) % T.n], b = T.f[i]; if ((a === '1') !== (b === '1')) { const s = (i - .5) * T.st, p = T.at(s); this.portals.push(new THREE.Vector4(p.x, p.y, p.z, 0), new THREE.Vector4(Math.sin(p.h), Math.cos(p.h), 0, 0)); this.portalS.push({ s, dir: b === '1' ? 1 : -1 }); } }
    while (this.portals.length < 8) this.portals.push(new THREE.Vector4(0, -9999, 0, 0), new THREE.Vector4(0, 1, 0, 0));
    const mat = mk(false, false), matP = mk(false, true), matF = mk(true, false), CH = 64, CN = N / CH;
    const grid = step => {
      const k = CH / step, v = [], ix = [], at = (i, jj) => jj * (k + 1) + i; for (let b = 0; b <= k; b++) for (let a = 0; a <= k; a++) v.push(a * step * CELL, 0, b * step * CELL);
      for (let b = 0; b < k; b++) for (let a = 0; a < k; a++) { const p = at(a, b), q = at(a + 1, b), r = at(a, b + 1), t = at(a + 1, b + 1); if ((a + b) & 1) ix.push(p, r, q, q, r, t); else ix.push(p, r, t, p, t, q); }
      const edge = (list, flip) => { for (let e = 0; e < list.length; e++) { const [a, b] = list[e]; v.push(a * step * CELL, -3 * step - 2, b * step * CELL); if (e) { const n1 = v.length / 3 - 1, n0 = n1 - 1, t0 = at(...list[e - 1]), t1 = at(a, b); if (flip) ix.push(t0, t1, n0, t1, n1, n0); else ix.push(t0, n0, t1, t1, n0, n1); } } };
      const R = [...Array(k + 1).keys()]; edge(R.map(i => [i, 0]), true); edge(R.map(i => [i, k]), false); edge(R.map(i => [0, i]), false); edge(R.map(i => [k, i]), true);
      const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(v, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(v.map((_, i) => i % 3 === 1 ? 1 : 0), 3)); g.setIndex(ix); return g;
    };
    this.lods = [1, 2, 4, 8].map(grid); this.chunks = [];
    for (let cj = 0; cj < CN; cj++) for (let ci = 0; ci < CN; ci++) {
      let lo = 1e9, hh = -1e9, rd = 255; for (let b = 0; b <= CH; b += 2) for (let a = 0; a <= CH; a += 2) { const k = Math.min(cj * CH + b, N - 1) * N + Math.min(ci * CH + a, N - 1), h = near.h[k]; if (h < lo) lo = h; if (h > hh) hh = h; if (near.dist[k] < rd) rd = near.dist[k]; }
      const x = ci * CH * CELL - HALF, z = cj * CH * CELL - HALF, box = new THREE.Box3(new V3(x, lo - 12, z), new V3(x + 128, hh + 2, z + 128));
      const p = this.portals.some((v, i) => i % 2 === 0 && v.y > -999 && box.containsPoint(new V3(v.x, clamp(v.y, lo, hh), v.z)) || (i % 2 === 0 && box.distanceToPoint(new V3(v.x, clamp(v.y, lo, hh), v.z)) < 16));
      const m = new THREE.Mesh(this.lods[2], p ? matP : mat); m.position.set(x, 0, z); m.updateMatrixWorld(); m.matrixAutoUpdate = false; m.frustumCulled = false; m.receiveShadow = true; m.renderOrder = 3; this.scene.add(m); this.chunks.push({ m, box, near: this.portals.some((v, i) => i % 2 === 0 && v.y > -999 && Math.hypot(Math.max(x - v.x, 0, v.x - x - 128), Math.max(z - v.z, 0, v.z - z - 128)) < 40), road: rd < 30, c: box.getCenter(new V3()) });
    }
    { // distant peaks
      const v = [], ix = [], id = new Map(), vid = (i, k) => { const q = k * 257 + i; if (!id.has(q)) { id.set(q, v.length / 3); v.push(i * 48 - 6144, 0, k * 48 - 6144); } return id.get(q); };
      const cell = (a, b, s) => { const p = vid(a, b), q = vid(a + s, b), r = vid(a, b + s), t = vid(a + s, b + s); ix.push(p, r, q, q, r, t); };
      for (let b = 0; b < 256; b++) for (let a = 0; a < 256; a++) { const r = Math.max(Math.abs(a + .5 - 128), Math.abs(b + .5 - 128)); if (r > 21 && r < 58) cell(a, b, 1); }
      for (let b = 0; b < 256; b += 4) for (let a = 0; a < 256; a += 4) { const r = Math.max(Math.abs(a + 2 - 128), Math.abs(b + 2 - 128)); if (r > 55) cell(a, b, 4); }
      const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(v, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(v.map((_, i) => i % 3 === 1 ? 1 : 0), 3)); g.setIndex(ix); const m = new THREE.Mesh(g, matF); m.frustumCulled = false; m.renderOrder = 4; this.add(m);
    }
    { // lake / river: Gerstner waves, depth colour, shore foam and mountains ray-marched into the reflection
      const T = this.q.tier, W = waves(w.rain ? 2.6 : w.snow ? 1.4 : w.low ? .45 : 1, ember), big = ember ? .45 : 1, alb = ember ? ['.44,.22,.12', '.40,.29,.17'] : ['.30,.28,.26', '.10,.13,.055'];
      const m = lit(new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: .07, metalness: 0, transparent: true }), {
        key: 'wat' + T, noMask: true, uniforms: { uWn: { value: this.tx.water_n }, uH: { value: this.nH }, uN: { value: this.nN } }, vpars: `uniform float uTime;varying vec3 vWn2;varying float vCr;${waveGLSL(W)}`,
        vert: `{vec2 wp=(modelMatrix*vec4(position,1.)).xz;vec3 n;vec3 o=wave(wp,uTime,n);float fd=smoothstep(520.,120.,distance(wp,cameraPosition.xz));transformed+=o*fd/vec3(${big},1.,${big});vWn2=normalize(mix(vec3(0.,1.,0.),n,fd));vCr=o.y*fd;}`,
        pars: `uniform sampler2D uWn,uN;uniform highp sampler2D uH;varying vec3 vWn2;varying float vCr;vec3 gWn;float gDep;float gFoam;
        float hgt(vec2 p){vec2 f=(p+${HALF}.)/${CELL}.;ivec2 a=clamp(ivec2(floor(f)),ivec2(0),ivec2(${N - 2}));vec2 u=fract(f);return mix(mix(texelFetch(uH,a,0).r,texelFetch(uH,a+ivec2(1,0),0).r,u.x),mix(texelFetch(uH,a+ivec2(0,1),0).r,texelFetch(uH,a+ivec2(1,1),0).r,u.x),u.y);}`,
        map: `{gDep=vW.y-hgt(vW.xz);float cd=length(vFogP);vec3 a=texture2D(uWn,vW.xz/19.+uTime*vec2(.013,.009)).xyz+texture2D(uWn,vW.zx/43.-uTime*vec2(.008,.011)).xyz+texture2D(uWn,vW.xz/6.3-uTime*vec2(.021,-.017)).xyz*.7-1.35;float k=${w.rain ? '.62' : w.low ? '.16' : '.30'}/(1.+cd*.010);gWn=normalize(vWn2+vec3(a.x*k,0.,a.y*k));
        ${w.rain ? `{vec2 rp=vW.xz*1.7;vec2 ri=floor(rp);float h=fract(sin(dot(ri,vec2(41.3,289.1)))*4758.5);float t=fract(uTime*1.5+h);vec2 f=fract(rp)-.5;float l=length(f);gWn=normalize(gWn+vec3(f.x,0.,f.y)/max(l,.02)*sin((l-t*.5)*40.)*smoothstep(.08,0.,abs(l-t*.5))*(1.-t)*.5/(1.+cd*.05));}` : ''}
        float n1=texture2D(uNoise,vW.xz/9.+uTime*.02).g,n2=texture2D(uNoise,vW.xz/3.7-uTime*.03).b;float lap=sin(gDep*5.5-uTime*1.5+n1*7.)*.5+.5;gFoam=smoothstep(1.15,.05,gDep)*smoothstep(.42,.72,n1*.5+n2*.35+lap*.30)+smoothstep(${(W.reduce((q, v) => q + v.a, 0) * .62).toFixed(3)},${(W.reduce((q, v) => q + v.a, 0) * .95).toFixed(3)},vCr)*smoothstep(.50,.66,n1*.5+n2*.5)*${w.rain ? '.9' : '.35'};gFoam=clamp(gFoam,0.,1.)*smoothstep(400.,60.,cd);
        vec3 deep=${ember ? 'vec3(.050,.040,.022)' : 'vec3(.006,.042,.056)'},shal=${ember ? 'vec3(.24,.16,.08)' : 'vec3(.055,.24,.22)'};float ab=exp(-max(gDep,0.)*${ember ? '.9' : '.42'});diffuseColor.rgb=mix(deep,shal,ab)*(1.+${w.rain ? '0.' : '.5'}*smoothstep(0.,.3,vCr));diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.86,.90,.92),gFoam);
        float gl=pow(1.-max(dot(normalize(-vFogP),gWn),0.),3.);diffuseColor.a=max(clamp(1.-exp(-max(gDep,0.)*${ember ? '1.6' : '.95'}),0.,1.)*.97,max(gFoam,gl*.85))*smoothstep(-.02,.10,gDep);vec3 m0=texture2D(uM,(vW.xz+${HALF}.)/${SIZE}.).rgb;gSun=m0.b;}`,
        rough: 'roughnessFactor=mix(.05+.10*smoothstep(80.,700.,length(vFogP)),.7,gFoam);', normal: 'normal=normalize((viewMatrix*vec4(gWn,0.)).xyz);',
        end: T > 1 ? `{vec3 V=normalize(vFogP);vec3 rw=reflect(V,normalize(mix(vec3(0.,1.,0.),gWn,.55)));rw.y=max(rw.y,.012);vec3 ro=vW+vec3(0.,.5,0.);float t=6.,pt=0.;float hit=0.;vec3 hp;for(int i=0;i<${T > 2 ? 30 : 20};i++){hp=ro+rw*t;if(max(abs(hp.x),abs(hp.z))>1015.||hp.y>480.)break;if(hgt(hp.xz)>hp.y){float a=pt,b=t;for(int k=0;k<5;k++){float c=(a+b)*.5;hp=ro+rw*c;if(hgt(hp.xz)>hp.y)b=c;else a=c;}t=b;hit=1.;break;}pt=t;t+=max(5.,t*${T > 2 ? '.16' : '.26'});}
          if(hit>.5){vec2 uv=(hp.xz+${HALF + 1}.)/${SIZE}.;vec4 en=texture2D(uN,uv);vec3 N=normalize(en.xyz*2.-1.);vec3 mk=texture2D(uM,uv).rgb;vec3 al=mix(vec3(${alb[0]}),vec3(${alb[1]}),smoothstep(.68,.84,N.y))*(.7+.6*en.a);${w.snow ? 'al=mix(al,vec3(.75,.8,.86),smoothstep(.55,.8,N.y));' : ''}vec3 cl=al*(${g3(w.sun.map(v => v * w.si * .318))}*max(dot(N,${g3(this.sun.toArray())}),0.)*mk.b+${g3(w.sky.map(v => v * w.hi * .40))}*mk.g);cl=mix(cl,${g3(w.fog)},1.-exp(-t*${(w.den * 1.3).toFixed(5)}));float F=.02+.98*pow(1.-max(dot(-V,gWn),0.),5.);reflectedLight.indirectSpecular=mix(reflectedLight.indirectSpecular,cl*F,smoothstep(1015.,900.,max(abs(hp.x),abs(hp.z)))*(1.-gFoam));}}` : ''
      });
      const g = new THREE.PlaneGeometry(1100, 700, T > 1 ? 220 : 110, T > 1 ? 140 : 70).rotateX(-Math.PI / 2), me = new THREE.Mesh(g, m); me.position.set(ember ? -650 : 60, 0, ember ? 150 : 415); if (ember) me.scale.set(.45, 1, .45); me.renderOrder = 6; this.add(me);
    }
  }

  // build a strip mesh from a cross-section profile swept along the road. prof: [[d,y,u],...]
  sweep(i0, i1, prof, { step = 1, close = false } = {}) {
    const T = this.track, v = [], n = [], uv = [], tn = [], ix = [], P = prof.length, o = {}; let r = 0;
    for (let i = i0; i <= i1; i += step) {
      const k = ((i % T.n) + T.n) % T.n, s = k * T.st; T.at(s + 1e-4, o); const L = [Math.cos(o.h), -Math.sin(o.h)], sb = Math.sin(o.b);
      for (let p = 0; p < P; p++) {
        const [d, y, u] = prof[p], a = prof[p ? p - 1 : 0], b = prof[p < P - 1 ? p + 1 : P - 1]; let nd = -(b[1] - a[1]), ny = b[0] - a[0]; const l = Math.hypot(nd, ny) || 1; nd /= l; ny /= l;
        v.push(o.x + L[0] * d, o.y + y - d * sb, o.z + L[1] * d); n.push(L[0] * nd, ny, L[1] * nd); uv.push(u ?? d, i * T.st); tn.push(T.tun[k]);
        if (r && p) { const q = r * P + p; ix.push(q - P - 1, q - 1, q - P, q - P, q - 1, q); }
      } r++;
    }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(v, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(n, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setAttribute('aT', new THREE.Float32BufferAttribute(tn, 1)); g.setIndex(ix); return g;
  }
  runs(flag) { const T = this.track, R = []; let a = -1; for (let i = 0; i <= T.n; i++) { const on = i < T.n && flag.includes(T.f[i]); if (on && a < 0) a = i; if (!on && a >= 0) { R.push([a, Math.min(i, T.n)]); a = -1; } } return R; }
  split(R, k) { const o = []; for (const [a, b] of R) for (let i = a; i < b; i += k) o.push([i, Math.min(i + k, b)]); return o; }

  road() {
    const T = this.track, w = this.w, tx = this.tx, lamp = this.ember ? '1.,.86,.66' : '1.,.66,.30'; this.lampCol = this.ember ? [1, .86, .66] : [1, .66, .30];
    const B = bumpRoad(w, this.q.tier); // fine relief, see bump.js
    const m = lit(new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: .9, metalness: 0 }), {
      end: B.end,
      key: 'road' + this.ember, uniforms: { uR: { value: tx.road }, uRn: { value: tx.road_n }, uSc: { value: tx.scree }, uBt: { value: bumpTex() } },
      vpars: 'attribute float aT;varying float vT;varying vec2 vR;', vert: 'vT=aT;vR=uv;', pars: `varying float vT;varying vec2 vR;uniform sampler2D uR,uRn,uSc;float gPud=0.;float gPaint=0.;vec3 gRr=vec3(.5,.5,.85);const float uLn=0.;
      float ln(float x,float c,float w){float a=fwidth(x)*.8+.004;return smoothstep(w+a,w-a,abs(x-c));}` + B.pars,
      map: `float d=vR.x,s=vR.y,ad=abs(d);vec3 nA=texture2D(uNoise,vec2(d/37.,s/97.)).rgb;vec3 nB=texture2D(uNoise,vec2(d/9.,s/13.)).rgb;
      ${this.q.tier > 1 ? 'bFar=step(90.,length(vFogP));bomb(vR/2.6);vec3 c=btex(uR,vR/2.6);gRr=btex(uRn,vR/2.6);' : 'vec3 c=texture2D(uR,vR/2.6).rgb;'}float cr=dot(c,vec3(.33));c=mix(c,vec3(cr),.55)*vec3(1.,1.02,1.06)*(1.10+.75*nA.r);
      float tn=textureLod(uNoise,vec2(d/31.,s/43.),3.).g;float tar=smoothstep(.007,.003,abs(tn-.5))*step(.64,textureLod(uNoise,vec2(d/90.,s/140.),4.).b)*step(ad,8.4);float cut=smoothstep(.05,.02,abs(mod(s+4.,46.)-2.))*step(.45,fract(floor(s/46.)*.618));tar=max(tar,cut*step(ad,9.));c*=1.-.38*tar;
      float line=smoothstep(3.2,.6,abs(d-${'uLn'}));c*=1.-.24*line*(.55+.9*nA.g);
      float lane=abs(abs(ad-4.4)-2.2);float pr=smoothstep(.02,.09,cr);c*=1.-.20*smoothstep(.95,.35,abs(lane-.82))*(.6+.8*nA.g);c*=1.-.14*smoothstep(.5,0.,lane)*nB.r;
      float patchy=step(.66,texture2D(uNoise,vec2(floor(d/3.1)*.37,floor(s/23.)*.173)).b)*step(ad,8.);c*=1.-.22*patchy;
      float wear=smoothstep(.24,.52,nB.g*.55+nB.b*.45+.06);
      float dash=smoothstep(.0,.03,fract(s/11.)-.02)*smoothstep(.40,.37,fract(s/11.));
      float wl=max(ln(ad,8.75,.085),ln(ad,4.4,.075)*dash);float yl=max(ln(d,.19,.065),ln(d,-.19,.065));
      gPaint=max(wl,yl)*wear*mix(1.,.45,pr*.8);c=mix(c,vec3(.62,.62,.59)*(.7+3.*cr),wl*gPaint);c=mix(c,vec3(.66,.36,.04)*(.7+3.*cr),yl*gPaint);
      float st=mod(s,${T.L.toFixed(3)});if(st<3.2&&ad<8.7){float q=mod(floor(d/1.06)+floor(st/1.06),2.);c=mix(vec3(.03),vec3(.8),q);}
      float eg=smoothstep(9.35,9.95,ad+(nB.g-.5)*.9)*(1.-vT);c=mix(c,texture2D(uSc,vec2(d,s)/2.3).rgb*${this.ember ? 'vec3(1.5,.82,.50)' : 'vec3(1.0,.98,.93)'},eg);
      ${w.wet ? `float wt=${w.wet.toFixed(2)}*(1.-vT);gPud=wt*smoothstep(${w.wet > .9 ? '.40,.58' : '.55,.75'},nA.r*.5+nA.g*.3+nB.r*.25+.0);c*=1.-.45*wt;` : ''}
      ${w.snow ? `float sn=(1.-vT)*smoothstep(.42,.72,smoothstep(.3,2.2,lane)*.35+nA.g*.45+nB.r*.25+smoothstep(6.5,9.5,ad)*.6);c=mix(c,vec3(.74,.79,.86),sn*.92);gPud=0.;` : ''}
      diffuseColor.rgb=c;gSun*=1.-smoothstep(.35,.65,vT);gAo*=1.-.93*vT;
      gAdd+=vT*vec3(${lamp})*(.16+lampS(s)*2.1)*(1.-.35*ad/9.5);
      ${w.night ? `{float sd=s/64.;float f=(fract(sd)-.5)*64.;float side=mod(floor(sd),2.)*2.-1.;float q=f*f+(d-side*6.5)*(d-side*6.5);gAdd+=(1.-vT)*vec3(1.,.70,.38)*1.1/(1.+q*.018)*exp(-q*.0022);}` : ''}
      ${B.map}`,
      rough: `roughnessFactor=mix(clamp(gRr.b*.98,.45,.97)-.25*gPaint,.05,gPud);${w.wet ? `roughnessFactor=mix(roughnessFactor,min(roughnessFactor,.34),${w.wet.toFixed(2)}*(1.-vT));` : ''}` + B.rough,
      normal: (this.q.tier > 1 || w.wet ? `{vec3 dn=vec3((${this.q.tier > 1 ? 'gRr' : 'gRr'}.rg*2.-1.)*1.6,1.);float k=(1.-gPud)*(1.-.7*gPaint)*.8/(1.+length(vFogP)*.03);${w.rain ? `vec2 rp=vW.xz*2.2;vec2 ri=floor(rp);float rh=fract(sin(dot(ri,vec2(41.3,289.1)))*4758.5);float rt=fract(uTime*1.6+rh);vec2 rf=fract(rp)-.5;float rl=length(rf);float rw=sin((rl-rt*.5)*42.)*smoothstep(.07,0.,abs(rl-rt*.5))*(1.-rt);dn.xy+=rf/max(rl,.01)*rw*gPud*(1.-vT)*.35/max(k,.05)/(1.+length(vFogP)*.05);` : ''}normal=normalize(normal+(viewMatrix*vec4(dn.x*k,0.,dn.y*k,0.)).xyz);}` : '') + B.normal
    });
    m.envMapIntensity = w.wet ? 1.25 : .4; m.polygonOffset = true; m.polygonOffsetFactor = -1; m.polygonOffsetUnits = -2; this.roadMat = m;
    const prof = [[-10.9, -.55], [-9.9, 0], [-6.6, .02], [-2.2, .03], [0, .03], [2.2, .03], [6.6, .02], [9.9, 0], [10.9, -.55]];
    for (const [a, b] of this.split([[0, T.n]], 48)) { const me = new THREE.Mesh(this.sweep(a, b, prof), m); me.receiveShadow = true; me.renderOrder = 1; this.add(me); }
    // ramps
    const stripes = document.createElement('canvas'); stripes.width = 256; stripes.height = 256; { const g = stripes.getContext('2d'); g.fillStyle = '#2b2d30'; g.fillRect(0, 0, 256, 256); for (let i = 0; i < 4; i++) { g.fillStyle = '#ffb400'; g.beginPath(); const y = i * 64; g.moveTo(20, y + 50); g.lineTo(128, y + 14); g.lineTo(236, y + 50); g.lineTo(236, y + 28); g.lineTo(128, y - 8); g.lineTo(20, y + 28); g.fill(); } }
    const st = new THREE.CanvasTexture(stripes); st.colorSpace = THREE.SRGBColorSpace; st.wrapT = THREE.RepeatWrapping; const rm = lit(new THREE.MeshStandardMaterial({ map: st, roughness: .85, metalness: 0, envMapIntensity: .6, side: THREE.DoubleSide }), { key: 'ramp' });
    for (const r of T.rampAt) {
      const v = [], uv = [], ix = [], K = 14; for (let i = 0; i <= K; i++) for (const e of [1, -1]) { const p = T.pos(r.s + r.len * i / K, r.d + e * r.w), y = T.ramp(r.s + Math.min(r.len * i / K, r.len - .01), r.d); v.push(p.x, p.y + y + .06, p.z, p.x, p.y, p.z); uv.push(e * .5 + .5, i / K * 3, e * .5 + .5, i / K * 3); }
      for (let i = 0; i < K; i++) { const a = i * 4, b = a + 4; ix.push(a, b, a + 2, a + 2, b, b + 2, a, a + 1, b, b, a + 1, b + 1, a + 2, b + 2, a + 3, b + 2, b + 3, a + 3); } const e = K * 4; ix.push(e, e + 1, e + 2, e + 2, e + 1, e + 3);
      const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(v, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(ix); g.computeVertexNormals(); this.add(new THREE.Mesh(g, rm));
    }
  }

  structures() {
    const T = this.track, tx = this.tx, w = this.w, night = !!w.night, lamp = this.lampCol, o = {};
    const inst = (g, m, list, shadow) => { if (!list.length) return; const me = new THREE.InstancedMesh(g, m, list.length); list.forEach((q, i) => me.setMatrixAt(i, q)); me.computeBoundingSphere(); me.castShadow = !!shadow; me.receiveShadow = true; this.add(me); return me; };
    const place = (s, d, y = 0, ry = 0, sc = 1) => { T.pos(s, d, o); const M = new THREE.Matrix4().makeRotationY(o.h + ry); M.scale(new V3(sc, sc, sc)); M.setPosition(o.x, o.y + y, o.z); return M; };
    this.trees = []; const chunkI = (g, m, items, sh, far = 420) => { const c = new Map(); for (const it of items) { const k = Math.floor(it.s / 380); if (!c.has(k)) c.set(k, []); c.get(k).push(it.m); } for (const l of c.values()) { const me = inst(g, m, l, sh); if (me) this.trees.push({ m: me, c: me.boundingSphere.center, far: far + me.boundingSphere.radius - 110 }); } };
    const steel = lit(new THREE.MeshStandardMaterial({ color: 0xb9bdc2, roughness: .38, metalness: .85, side: THREE.DoubleSide }), { key: 'steel' });
    const conc = lit(new THREE.MeshStandardMaterial({ map: tx.conc, color: 0xd6d2cb, roughness: .9 }), { key: 'conc', map: `diffuseColor.rgb=texture2D(uC,vec2(vW.x+vW.z,vW.y)/4.2).rgb*1.35*diffuse*(.8+.4*texture2D(uNoise,vec2(vW.x+vW.z,vW.y)/40.).r);` + bumpConc, pars: 'uniform sampler2D uC;', uniforms: { uC: { value: tx.conc } } });
    const HW = 9.95;
    const railM = lit(new THREE.MeshStandardMaterial({ color: 0xb9bdc2, roughness: .38, metalness: .85, side: THREE.DoubleSide }), { key: 'rail', ...bumpRail(T.st) });
    // guard rails: pressed W-beam swept along every open section
    const beam = d0 => { const q = Math.sign(d0), P = [[0, .48], [.05, .52], [.05, .58], [0, .62], [0, .66], [.05, .70], [.05, .77], [0, .81]].map(([a, y]) => [d0 - q * a, y]); return q > 0 ? P.reverse() : P; };
    const open = this.runs('023'); for (const [a, b] of this.split(open, 64)) { const me = new THREE.Mesh(mergeGeometries([this.sweep(a, b, beam(HW)), this.sweep(a, b, beam(-HW))]), railM); me.receiveShadow = true; this.add(me); me.geometry.computeBoundingSphere(); this.trees.push({ m: me, c: me.geometry.boundingSphere.center, far: 900 }); }
    const posts = [], refl = []; for (const [a, b] of open) for (let i = a; i < b; i++) for (const e of [1, -1]) { const s = i * T.st; posts.push({ s, m: place(s, e * (HW + .1), 0) }); if (i % 6 === 0) refl.push({ s, m: place(s, e * (HW - .02), .9) }); }
    chunkI(new THREE.BoxGeometry(.1, 1.1, .14).translate(0, .3, 0), steel, posts, false, 170);
    chunkI(new THREE.BoxGeometry(.09, .16, .09), new THREE.MeshBasicMaterial({ color: new THREE.Color(night ? 2.4 : .8, night ? .9 : .28, .06) }), refl);
    // kerb wall on the outside of fast corners with red/white chevrons
    { const c = document.createElement('canvas'); c.width = 128; c.height = 128; const g = c.getContext('2d'); g.fillStyle = '#e9e7e2'; g.fillRect(0, 0, 128, 128); g.fillStyle = '#d3260f'; g.beginPath(); g.moveTo(14, 12); g.lineTo(58, 12); g.lineTo(106, 64); g.lineTo(58, 116); g.lineTo(14, 116); g.lineTo(62, 64); g.fill(); const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; const m = lit(new THREE.MeshStandardMaterial({ map: t, roughness: .5, side: THREE.DoubleSide, emissive: 0xffffff, emissiveMap: t, emissiveIntensity: night ? .35 : .04 }), { key: 'chev' });
      const L = [], R = []; for (let i = 0; i < T.n; i += 5) { const k = T.k[i]; if (Math.abs(k) > .0048 && '02'.includes(T.f[i])) { const s = i * T.st; if (k > 0) R.push({ s, m: place(s, -(HW + .7), 1.55, Math.PI - .5) }); else L.push({ s, m: place(s, HW + .7, 1.55, Math.PI + .5) }); } }
      const g1 = new THREE.PlaneGeometry(1.5, 1.5), g2 = g1.clone(); g2.attributes.uv.array.forEach((v, i, a) => { if (i % 2 === 0) a[i] = 1 - v; }); chunkI(g2, m, R); chunkI(g1, m, L); }
    // painted kerbs on the inside of tight corners, and distance boards before them
    { const km = lit(new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: .62 }), { key: 'kerb', vpars: 'varying vec2 vK;', vert: 'vK=uv;', pars: 'varying vec2 vK;', map: `{float q=step(.5,fract(vK.y/2.4));vec3 a=mix(vec3(.62,.61,.58),vec3(.50,.035,.02),q);float n=texture2D(uNoise,vK.yx/7.).g;a*=.55+.75*n;a=mix(a,vec3(.06),smoothstep(.62,.80,texture2D(uNoise,vK.yx/vec2(3.,1.3)).r)*.6);diffuseColor.rgb=a;}` }), kr = []; let a = -1, sg = 0;
      for (let i = 0; i <= T.n; i++) { const k = i < T.n ? T.k[i] : 0, on = Math.abs(k) > .0052 && '02'.includes(T.f[i % T.n]); if (on && a < 0) { a = i; sg = Math.sign(k); } if (a >= 0 && (!on || Math.sign(k) !== sg)) { if (i - a > 5) kr.push([Math.max(a - 3, 0), Math.min(i + 3, T.n - 1), sg]); a = on ? i : -1; sg = Math.sign(k); } }
      const bd = []; for (const [p, q, g] of kr) { const pr = [[g * 8.72, .032], [g * 8.95, .075], [g * 9.45, .10], [g * 9.62, .02]]; const me = new THREE.Mesh(this.sweep(p, q, g > 0 ? pr : pr.slice().reverse()), km); me.receiveShadow = true; me.renderOrder = 1; this.add(me); me.geometry.computeBoundingSphere(); this.trees.push({ m: me, c: me.geometry.boundingSphere.center, far: 700 }); for (const m of [150, 100, 50]) bd.push([p * T.st - m, -g, m]); }
      for (const m of [150, 100, 50]) { const c = document.createElement('canvas'); c.width = 128; c.height = 160; const g = c.getContext('2d'); g.fillStyle = '#f2f1ec'; g.fillRect(0, 0, 128, 160); g.fillStyle = '#c4210e'; for (let i = 0; i < m / 50; i++) { g.beginPath(); g.moveTo(8, 104 + i * 18); g.lineTo(120, 90 + i * 18); g.lineTo(120, 100 + i * 18); g.lineTo(8, 114 + i * 18); g.fill(); } g.fillStyle = '#111'; g.font = '800 74px BC,sans-serif'; g.textAlign = 'center'; g.fillText(m, 64, 72); const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; const L = bd.filter(b => b[2] === m && b[0] > 0 && T.at(b[0], o).f === '0').map(b => ({ s: b[0], m: place(b[0], b[1] * 10.75, 1.45, Math.PI) })); chunkI(new THREE.PlaneGeometry(.95, 1.2), lit(new THREE.MeshStandardMaterial({ map: t, roughness: .5, side: THREE.DoubleSide, emissive: 0xffffff, emissiveMap: t, emissiveIntensity: night ? .3 : .02 }), { key: 'chev' }), L); chunkI(new THREE.BoxGeometry(.07, 1.6, .05).translate(0, -.8, .04), steel, L); } }
    // lamp posts
    { const ps = [], gl = []; for (let k = 0; k * 64 < T.L - 30; k++) { const s = (k + .5) * 64, side = (k % 2) * 2 - 1; if (T.at(s, o).f !== '0' && o.f !== '2') continue; ps.push({ s, m: place(s, side * 10.7, 0, side > 0 ? 0 : Math.PI) }); const p = T.pos(s, side * 7.6, {}); gl.push(p.x, p.y + 7.75, p.z); }
      const pole = new THREE.CylinderGeometry(.07, .12, 8, 6).translate(0, 4, 0), arm = new THREE.BoxGeometry(3.2, .09, .09).translate(-1.5, 7.95, 0), head = new THREE.BoxGeometry(.95, .1, .34).translate(-3.1, 7.9, 0); chunkI(mergeGeometries([pole.toNonIndexed(), arm.toNonIndexed(), head.toNonIndexed()]), steel, ps, true);
      if (night) this.glow(gl, [1, .70, .38], 3.4); }
    // tunnels
    const tunM = lit(new THREE.MeshLambertMaterial({ color: 0xffffff, side: THREE.BackSide }), { key: 'tun' + this.ember, noMask: true, uniforms: { uC: { value: this.ember ? tx.rock : tx.conc }, uRk: { value: tx.rock } }, vpars: 'varying vec2 vR;attribute float aT;varying float vT;', vert: 'vR=uv;vT=aT;', pars: 'varying vec2 vR;varying float vT;uniform sampler2D uC,uRk;',
      map: `float h=vR.x;vec3 c=texture2D(uC,vec2(h,vR.y)/6.).rgb;${this.ember ? 'c*=2.;' : 'c=mix(c,vec3(.78,.77,.72),step(h,2.9)*step(.3,h)*.75);float tl=smoothstep(.02,.0,abs(fract(h/.5)-.5)-.47)*0.;'}
      c*=.55+.55*texture2D(uNoise,vec2(vR.y,h)/31.).r;c=mix(c,vec3(.80,.18,.03),step(abs(h-2.95),.09));float jn=smoothstep(.06,.02,abs(fract(vR.y/16.)-.5)*16.-7.9);c*=1.-.0*jn;
      diffuseColor.rgb=c;gSun=0.;gAo=.07+.5*pow(1.-vT,2.);float hh=clamp(h/7.,0.,1.3);gAdd+=vec3(${lamp.join(',')})*(.09+lampS(vR.y)*(.55+1.6*smoothstep(.3,1.2,hh)));` + bumpTunnel(this.ember).map });
    const arch = []; { const pts = [[10.3, -.3, 0], [10.3, 1.5, 1.5], [10.35, 3.0, 3]]; for (let a = 0; a <= 10; a++) { const t = a / 10 * Math.PI; pts.push([Math.cos(t) * 10.35, 3 + Math.sin(t) * 5.1, 3 + Math.min(a, 10 - a) * 1.25]); } pts.push([-10.35, 3, 3], [-10.3, 1.5, 1.5], [-10.3, -.3, 0]); arch.push(...pts); }
    const lampG = new THREE.BoxGeometry(.5, .1, 3.2), lampM = new THREE.MeshBasicMaterial({ color: new THREE.Color(...lamp).multiplyScalar(6) }), lamps = [], signs = [];
    for (const [a, b] of this.runs('1')) {
      for (const [p, q] of this.split([[a, b]], 40)) { const e = q === b ? q : q; const me = new THREE.Mesh(this.sweep(p, e, arch.slice().reverse()), tunM); me.renderOrder = 2; this.add(me); }
      for (let s = Math.ceil(a * T.st / 16) * 16 + 8; s < b * T.st; s += 16) for (const e of [1, -1]) lamps.push({ s, m: place(s, e * 3.4, 7.65) });
      for (let s = a * T.st + 6; s < b * T.st; s += 32) for (const e of [1, -1]) signs.push({ s, m: place(s, e * 10.18, 1.1) });
    }
    chunkI(lampG, lampM, lamps); chunkI(new THREE.BoxGeometry(.06, .5, .9), new THREE.MeshBasicMaterial({ color: new THREE.Color(.1, 1.6, .5) }), signs);
    // tunnel portals
    { const sh = new THREE.Shape(); const W = 21, Ht = 14.5; sh.moveTo(-W, -5); sh.lineTo(-W, 8.5); sh.lineTo(-W + 5, Ht - 1.5); sh.lineTo(-8, Ht); sh.lineTo(8, Ht); sh.lineTo(W - 5, Ht - 1.5); sh.lineTo(W, 8.5); sh.lineTo(W, -5); const ho = new THREE.Path(); const q = arch.map(p => [p[0] * .99, p[1]]); ho.moveTo(q[0][0], -5); q.forEach(p => ho.lineTo(...p)); ho.lineTo(q.at(-1)[0], -5); sh.holes.push(ho);
      const g = new THREE.ExtrudeGeometry(sh, { depth: 5.5, bevelEnabled: true, bevelSize: .25, bevelThickness: .25, bevelSegments: 1 }), rim = new THREE.Shape(); q.forEach((p, i) => i ? rim.lineTo(p[0] * 1.09, p[1] * 1.06 + .1) : rim.moveTo(p[0] * 1.09, -1)); rim.lineTo(q.at(-1)[0] * 1.09, -1); const h2 = new THREE.Path(); h2.moveTo(q[0][0], -1); q.forEach(p => h2.lineTo(...p)); h2.lineTo(q.at(-1)[0], -1); rim.holes.push(h2); const g2 = new THREE.ExtrudeGeometry(rim, { depth: 1.1, bevelEnabled: false });
      for (const p of this.portalS) { const M = place(p.s, 0, 0, p.dir > 0 ? Math.PI : 0); for (const [gg, off] of [[g, -3.6], [g2, 1.6]]) { const me = new THREE.Mesh(gg, conc); me.applyMatrix4(M); me.translateZ(off + (p.dir < 0 ? 3.2 : 0)); me.castShadow = me.receiveShadow = true; this.add(me); }
        const len = this.runs('1').map(([a, b]) => (b - a) * T.st).sort((a, b) => a - b)[0]; const c = document.createElement('canvas'); c.width = 512; c.height = 96; const x = c.getContext('2d'); x.fillStyle = '#1c5a34'; x.fillRect(0, 0, 512, 96); x.strokeStyle = '#fff'; x.lineWidth = 4; x.strokeRect(6, 6, 500, 84); x.fillStyle = '#fff'; x.font = '700 38px BC,sans-serif'; x.textAlign = 'center'; x.fillText((this.ember ? 'RED WALL' : 'GRAUHORN') + '  TUNNEL  ' + Math.round(len / 10) * 10 + ' m', 256, 61, 470); const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; const sg = new THREE.Mesh(new THREE.PlaneGeometry(9.5, 1.8), new THREE.MeshBasicMaterial({ map: t, color: new THREE.Color().setScalar(night ? .5 : .8) })); sg.applyMatrix4(M); sg.translateZ(2.9 + (p.dir < 0 ? 3.2 : 0)); sg.translateY(10.6); this.add(sg); } }
    // avalanche gallery (serpent): roof, wall on the cliff side, columns on the valley side
    for (const [a, b] of this.runs('3')) {
      const mid = T.at((a + b) / 2 * T.st), hl = this.height(mid.x + Math.cos(mid.h) * 30, mid.z - Math.sin(mid.h) * 30), hr = this.height(mid.x - Math.cos(mid.h) * 30, mid.z + Math.sin(mid.h) * 30), e = hl > hr ? 1 : -1;
      const roof = [[-12.4, 6.6], [12.4, 6.6], [12.4, 7.7], [-12.4, 7.7], [-12.4, 6.6]], wall = [[e * 11.2, -1], [e * 11.2, 6.7]]; const dbl = conc.clone(); dbl.onBeforeCompile = conc.onBeforeCompile; dbl.customProgramCacheKey = conc.customProgramCacheKey; dbl.side = THREE.DoubleSide;
      for (const [p, q] of this.split([[a, b]], 40)) for (const pr of [roof, wall]) { const me = new THREE.Mesh(this.sweep(p, q, pr), dbl); me.castShadow = me.receiveShadow = true; this.add(me); }
      const cols = []; for (let s = a * T.st + 2; s < b * T.st; s += 8) cols.push({ s, m: place(s, -e * 11.4, 0) }); chunkI(new THREE.BoxGeometry(.8, 9, 1.2).translate(0, 2.2, 0), conc, cols, true);
      const l2 = []; for (let s = a * T.st + 4; s < b * T.st; s += 16) l2.push({ s, m: place(s, e * 6, 6.5) }); chunkI(lampG, lampM, l2);
    }
    // bridges: box girder deck, piers and a cable-stayed pylon
    for (const [a, b] of this.runs('2')) {
      const A = a - 3, B = b + 3, deck = [[-11, -.5], [-11, -1.3], [-5, -3.4], [5, -3.4], [11, -1.3], [11, -.5]]; for (const [p, q] of this.split([[A, B]], 40)) { const me = new THREE.Mesh(this.sweep(p, q, deck), conc); me.castShadow = true; this.add(me); }
      const parts = []; const put = (g, x, y, z, ry) => { g = g.toNonIndexed(); g.rotateY(ry); g.translate(x, y, z); parts.push(g); };
      for (let s = a * T.st + 18; s < b * T.st - 8; s += 42) { T.at(s, o); const g = this.height(o.x, o.z) - 4, h = o.y - 3.2 - g; if (h > 3) put(new THREE.BoxGeometry(7, h, 2.4), o.x, g + h / 2, o.z, o.h); }
      const sm = (a + b) / 2 * T.st, c = T.at(sm, {}), g0 = this.height(c.x, c.z) - 5, top = c.y + 40; for (const e of [1, -1]) { const x = c.x + Math.cos(c.h) * 12.2 * e, z = c.z - Math.sin(c.h) * 12.2 * e; put(new THREE.BoxGeometry(2, top - g0, 3), x, (top + g0) / 2, z, c.h); } for (const y of [top - 3, top - 14, c.y - 3]) put(new THREE.BoxGeometry(24, 1.8, 2), c.x, y, c.z, c.h);
      const py = new THREE.Mesh(mergeGeometries(parts), conc); py.castShadow = true; this.add(py);
      const cab = [], up = new V3(0, 1, 0); for (const e of [1, -1]) for (let k = 1; k <= 8; k++) for (const dr of [1, -1]) { const p = T.pos(sm + dr * k * 11.5, e * 11, {}), P = new V3(p.x, p.y, p.z), Q = new V3(c.x + Math.cos(c.h) * 12.2 * e, top - 2 - (8 - k) * 1.5, c.z - Math.sin(c.h) * 12.2 * e), D = Q.clone().sub(P), g = new THREE.CylinderGeometry(.09, .09, D.length(), 5, 1, true); g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(up, D.clone().normalize())); g.translate(...P.add(Q).multiplyScalar(.5).toArray()); cab.push(g); }
      this.add(new THREE.Mesh(mergeGeometries(cab), steel)); const bl = [0, 1].map(i => { const e = i * 2 - 1; return [c.x + Math.cos(c.h) * 12.2 * e, top + 1, c.z - Math.sin(c.h) * 12.2 * e]; }).flat(); this.glow(bl, [1, .05, .03], night || w.gloom ? 4 : 1.6);
    }
    // start gantry
    { const c = document.createElement('canvas'); c.width = 1024; c.height = 128; const g = c.getContext('2d'); g.fillStyle = '#e8350f'; g.fillRect(0, 0, 1024, 128); g.fillStyle = '#fff'; g.font = 'italic 800 96px BC,sans-serif'; g.textAlign = 'center'; g.fillText('SWITCHBACK', 512, 98); for (let i = 0; i < 4; i++) for (let k = 0; k < 6; k++) { g.fillStyle = (i + k) % 2 ? '#fff' : '#111'; g.fillRect(k * 32, i * 32, 32, 32); g.fillRect(1024 - 192 + k * 32, i * 32, 32, 32); }
      const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; const pr = [new THREE.BoxGeometry(.7, 9, .7).translate(11, 4.5, 0), new THREE.BoxGeometry(.7, 9, .7).translate(-11, 4.5, 0), new THREE.BoxGeometry(23, .35, .8).translate(0, 8.9, 0), new THREE.BoxGeometry(23, .35, .8).translate(0, 6.3, 0)]; const M = place(1.5, 0); const me = new THREE.Mesh(mergeGeometries(pr), steel); me.applyMatrix4(M); this.add(me); const bm = new THREE.MeshBasicMaterial({ map: t, color: new THREE.Color().setScalar(night ? .8 : 1) }); for (const f of [0, Math.PI]) { const b = new THREE.Mesh(new THREE.PlaneGeometry(22, 2.4), bm); b.applyMatrix4(M); b.translateY(7.6); b.rotateY(f); b.translateZ(.45); this.add(b); } }
  }
  glow(pos, col, size) {
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); const m = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, uniforms: { c: { value: new THREE.Color(...col) }, z: { value: size } }, vertexShader: `uniform float z;varying float k;void main(){vec4 p=modelViewMatrix*vec4(position,1.);gl_Position=projectionMatrix*p;gl_PointSize=min(z*420./max(-p.z,1.),160.);k=exp(p.z*.0022);}`, fragmentShader: `uniform vec3 c;varying float k;void main(){float r=length(gl_PointCoord-.5)*2.;float a=max(0.,1.-r);gl_FragColor=vec4(c*(a*a*a*2.2+smoothstep(.16,.05,r)*7.)*k,1.);}` }); const p = new THREE.Points(g, m); p.frustumCulled = false; p.renderOrder = 8; this.add(p);
  }

  // exact distance from the middle of the road
  clear(x, z) { const T = this.track; let b = 1e9; for (let i = 0; i < T.n; i++) { const a = x - T.x[i], c = z - T.z[i], q = a * a + c * c; if (q < b) b = q; } return Math.sqrt(b); }
  nature() {
    const R = rng(77), T = this.track, ember = this.ember, w = this.w, Q = this.q, cells = new Map(), bushes = new Map(), rocks = new Map(), dens = [0, .42, .75, 1][Q.tier];
    this.plants = []; const push = (mp, x, z, v) => { if (mp === cells) this.plants.push(x, z, v.s * 12, v.y); const k = Math.floor((x + HALF) / 160) * 100 + Math.floor((z + HALF) / 160); if (!mp.has(k)) mp.set(k, []); mp.get(k).push(v); };
    const M = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), sc = new V3(), P = new V3();
    const tries = (ember ? 26000 : 34000) * dens;
    for (let i = 0; i < tries; i++) {
      let x, z; if (R() < .72) { const s = R() * T.L, d = (12.5 + (R() ** 1.7) * 150) * (R() < .5 ? 1 : -1), o = T.at(s); if (o.f === '1') continue; x = o.x + Math.cos(o.h) * d; z = o.z - Math.sin(o.h) * d; } else { x = (R() - .5) * 1960; z = (R() - .5) * 1960; }
      const ii = clamp((x + HALF) / 2 | 0, 1, 1022), jj = clamp((z + HALF) / 2 | 0, 1, 1022), rd = this.D[jj * N + ii] / 2; if (rd < 12 || (rd < 34 && this.portals.some((v, i) => i % 2 === 0 && Math.hypot(v.x - x, v.z - z) < 40))) continue; const h = this.height(x, z); if (h < 1.2) continue;
      const nx = this.H[jj * N + ii + 1] - this.H[jj * N + ii - 1], nz = this.H[(jj + 1) * N + ii] - this.H[(jj - 1) * N + ii], ny = 4 / Math.hypot(nx, 4, nz), grove = Math.sin(x * .011 + Math.sin(z * .017) * 2) * Math.cos(z * .013 + x * .004) * .5 + .5, r = R(), sun = this.mask(x, z, 2), sh = .55 + .45 * sun;
      if (!ember) { if (ny > .70 && h < 235 && r < grove * 1.15 + .12) { const tall = R() < .07 && h < 170, k = .75 + R() * .75; const v = { x, y: h - .3, z, s: (R() < .14 && rd < 60 ? .22 + R() * .2 : k) * (h > 180 ? .62 : 1) * (tall ? .95 : 1.25), t: tall ? (R() < .6 ? 0 : 1) : (R() < .5 ? 2 : 3), sh, b: R() }; if (rd > 26 || this.clear(x, z) > 10.6 + v.s * [9.56, 7.1, 6.14, 4.87][v.t] * .36) push(cells, x, z, v); } else if (ny > .72 && r > .86) push(bushes, x, z, { x, y: h - .08, z, s: .8 + R() * 1.3, t: R() < .5 ? 0 : 1, sh, b: R() }); }
      else if (ny > .80 && r < .5) push(bushes, x, z, { x, y: h - .06, z, s: r < .16 ? .7 + R() * .8 : 1.1 + R() * 1.3, t: r < .16 ? (R() < .5 ? 0 : 1) : (R() < .5 ? 2 : 3), sh, b: R() });
      if (r > .955 && ny > .6) { const s = (.4 + R() ** 3 * 3.4); push(rocks, x, z, { x, y: h + s * .15, z, s, a: R() * 6, sh }); }
    }
    // Scanned trees and bushes, drawn from six photographed sides that blend as you pass.
    const imp = (mp, tx, txn, dim, far, sh, tint) => {
      const n = dim.length, g = new THREE.PlaneGeometry(1, 1).translate(0, .5, 0), vp = `attribute vec3 aR;varying vec3 vI;varying vec2 vQ;varying vec3 vRt;varying vec3 vFd;varying float vS;uniform float uTime;`;
      const vert = dir => `{vec3 ip=instanceMatrix[3].xyz;float sc=length(instanceMatrix[0].xyz);vec2 f=${dir ? 'normalize(vec2(viewMatrix[0][2],viewMatrix[2][2])+1e-4)' : 'normalize(cameraPosition.xz-ip.xz+1e-4)'};vec2 dm=${dim.map((d, i) => (i < n - 1 ? `aR.x<${i}.5?` : '') + `vec2(${d[0].toFixed(3)},${d[1].toFixed(3)})`).join(':')};
        vRt=vec3(f.y,0.,-f.x);vFd=vec3(f.x,0.,f.y);float an=(atan(-f.x,f.y)+aR.y)/6.2831853*6.;an=mod(an,6.);float i0=floor(an);vI=vec3(i0,mod(i0+1.,6.),smoothstep(.32,.68,an-i0));vQ=vec2(uv.x,(${n - 1}.-aR.x+uv.y)/${n}.);vS=aR.z;
        float sw=position.y*position.y*(sin(uTime*1.3+ip.x*.3+ip.z*.2)*.5+sin(uTime*2.9+ip.z*.7)*.2)*${w.rain ? '.030' : '.013'};transformed=vRt*(position.x+sw)*dm.x+vec3(0.,position.y*dm.y,0.);}`;
      const one = Q.tier < 2, pars = `varying vec3 vI;varying vec2 vQ;varying vec3 vRt;varying vec3 vFd;varying float vS;uniform sampler2D uI,uIn;`, col = `vec2 dx=dFdx(vQ)*vec2(.16667,1.)*.7,dy=dFdy(vQ)*vec2(.16667,1.)*.7;${one ? 'vec4 ic=textureGrad(uI,vec2((mix(vI.x,vI.y,step(.5,vI.z))+vQ.x)/6.,vQ.y),dx,dy);' : 'vec4 ic=textureGrad(uI,vec2((vI.x+vQ.x)/6.,vQ.y),dx,dy);if(vI.z>.02)ic=mix(ic,textureGrad(uI,vec2((vI.y+vQ.x)/6.,vQ.y),dx,dy),vI.z);'}float mp=max(length(dx),length(dy))*${tx.image.height}.;ic.a*=1.+.17*log2(max(mp,1.));if(ic.a<${Q.msaa ? '.16' : '.36'})discard;`;
      const un = { uI: { value: tx }, uIn: { value: txn } };
      const m = lit(new THREE.MeshLambertMaterial({ color: 0xffffff, alphaTest: Q.msaa ? 0 : .36, alphaToCoverage: Q.msaa > 0 }), { key: 'imp' + far + n, noMask: true, uniforms: un, vpars: vp.replace('uniform float uTime;', 'uniform float uTime;'), vert: vert(false), pars,
        map: col + `diffuseColor*=vec4(ic.rgb*${tint},${Q.msaa ? 'smoothstep(.16,.62,ic.a)' : 'ic.a'});gSun=min(1.,vS*1.25-.15);gAo=(.75+.55*vS);float ga=dot(ic.rgb,vec3(.33));${w.snow ? 'gSn=1.;' : ''}`, end: '', cs: true,
        normal: `vec3 tn=${one ? 'textureGrad(uIn,vec2((mix(vI.x,vI.y,step(.5,vI.z))+vQ.x)/6.,vQ.y),dx,dy).rgb' : 'mix(textureGrad(uIn,vec2((vI.x+vQ.x)/6.,vQ.y),dx,dy).rgb,textureGrad(uIn,vec2((vI.y+vQ.x)/6.,vQ.y),dx,dy).rgb,vI.z)'}*2.-1.;tn=normalize(vRt*tn.x+vec3(0.,1.,0.)*tn.y+vFd*tn.z);${w.snow ? 'diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.78,.83,.90),smoothstep(.18,.62,tn.y)*.85);' : ''}gAdd+=vec3(${w.sun.map(v => (v * w.si * .022).toFixed(4)).join(',')})*gSun*pow(max(dot(vFd,-vec3(${this.sun.toArray().map(v => v.toFixed(4)).join(',')})),0.),2.)*vec3(1.,1.05,.5);normal=normalize((viewMatrix*vec4(tn,0.)).xyz);` });
      m.defines = { IMP: 1 }; const f0 = m.onBeforeCompile; m.onBeforeCompile = sd => { f0(sd); sd.fragmentShader = sd.fragmentShader.replace('uniform sampler2D uI,uIn;', 'uniform sampler2D uI,uIn;float gSn=0.;'); };
      let dm = null; if (sh) { dm = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, alphaTest: .4 }); dm.onBeforeCompile = sd => { Object.assign(sd.uniforms, un, { uTime: U.uTime }); sd.vertexShader = sd.vertexShader.replace('#include <common>', '#include <common>\n' + vp).replace('#include <begin_vertex>', '#include <begin_vertex>\n' + vert(true)); if (!/varying vec2 vUv/.test(sd.vertexShader)) sd.vertexShader = sd.vertexShader; sd.fragmentShader = sd.fragmentShader.replace('#include <common>', '#include <common>\n' + pars).replace('#include <map_fragment>', col + 'diffuseColor.a=ic.a;'); }; dm.customProgramCacheKey = () => 'impd' + far + '_' + n; }
      for (const l of mp.values()) { const gg = new THREE.InstancedBufferGeometry(); gg.index = g.index; for (const k of ['position', 'normal', 'uv']) gg.setAttribute(k, g.attributes[k]); const ar = new Float32Array(l.length * 3), me = new THREE.InstancedMesh(gg, m, l.length); let hy = 0;
        l.forEach((a, i) => { M.makeScale(a.s, a.s, a.s).setPosition(a.x, a.y, a.z); me.setMatrixAt(i, M); ar.set([a.t, a.b * 6.28, a.sh], i * 3); hy = Math.max(hy, a.s * dim[a.t][1]); }); gg.setAttribute('aR', new THREE.InstancedBufferAttribute(ar, 3));
        const bs = new THREE.Box3(); l.forEach(a => bs.expandByPoint(P.set(a.x, a.y, a.z))); bs.max.y += hy; bs.expandByScalar(hy * .3); me.boundingSphere = bs.getBoundingSphere(new THREE.Sphere()); me.castShadow = !!sh; if (dm) me.customDepthMaterial = dm; this.trees.push({ m: me, c: me.boundingSphere.center, far: far + me.boundingSphere.radius - 110 }); this.add(me); }
    };
    if (!ember) imp(cells, this.tx.trees, this.tx.trees_n, [[9.56, 19.11], [7.1, 14.2], [6.14, 12.27], [4.87, 9.75]], 1150, Q.shadow >= 2048, 'vec3(.98,.94,.98)');
    imp(bushes, this.tx.bush, this.tx.bush_n, [[2.01, 2.01], [1.44, 1.44], [1.07, 1.07], [.62, .62]], ember ? 300 : 260, Q.tier > 2, ember ? 'vec3(1.9,1.8,1.3)' : 'vec3(1.35,1.55,1.2)');
    // scanned boulders
    const src = []; this.rockG.scene.traverse(o => { if (o.isMesh) src.push(o); });
    const geos = src.map(o => { const g = flat(o); g.computeBoundingBox(); const b = g.boundingBox, c = b.getCenter(new V3()), z = b.getSize(new V3()); g.translate(-c.x, -b.min.y - z.y * .12, -c.z); const k = 2.1 / Math.max(z.x, z.z); g.scale(k, k, k); return g; });
    const s0 = src[0].material, rm = lit(Q.tier > 1 ? new THREE.MeshStandardMaterial({ map: s0.map, normalMap: s0.normalMap, roughnessMap: s0.roughnessMap, metalness: 0, roughness: w.wet > .9 ? .5 : 1 }) : new THREE.MeshLambertMaterial({ map: s0.map }), { key: 'rock' + ember + Q.tier, amb: Q.tier > 1 ? .7 : 1, map: `diffuseColor.rgb*=${ember ? 'vec3(1.5,.92,.66)' : 'vec3(1.15)'};`, normal: w.snow ? 'diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.8,.85,.92),smoothstep(.3,.7,dot(normal,(viewMatrix*vec4(0.,1.,0.,0.)).xyz)));' : '' });
    let gi = 0; for (const L of rocks.values()) { const me = new THREE.InstancedMesh(geos[gi++ % geos.length], rm, L.length); L.forEach((a, i) => { q.setFromEuler(e.set((a.a % 1 - .5) * .5, a.a * 3, (a.a * 7 % 1 - .5) * .5)); M.compose(P.set(a.x, a.y - a.s * .3, a.z), q, sc.setScalar(a.s)); me.setMatrixAt(i, M); }); me.computeBoundingSphere(); me.castShadow = Q.tier > 1; me.receiveShadow = true; this.trees.push({ m: me, c: me.boundingSphere.center, far: Q.tier < 2 ? 190 : 420 }); this.add(me); }
  }

  // One draw call of wind-blown grass that wraps around the camera. Blades find the ground, slope and road on the GPU.
  grass() {
    const Q = this.q, w = this.w, ember = this.ember, n = Math.round([0, 3600, 11000, 32000][Q.tier] * (ember ? .55 : 1)), B = [0, 64, 88, 116][Q.tier], R = rng(9), blades = [0, 3, 4, 5][Q.tier], v = [], ix = [], bl = [];
    for (let i = 0; i < (Q.tier > 1 ? 3 : 2); i++) { const a = i / (Q.tier > 1 ? 3 : 2) * Math.PI + .3, x = Math.cos(a) * .5, z = Math.sin(a) * .5, o = v.length / 3; v.push(-x, 0, -z, x, 0, z, -x, 1, -z, x, 1, z); bl.push(0, 0, 1, 0, 0, 1, 1, 1); ix.push(o, o + 1, o + 2, o + 2, o + 1, o + 3); }
    const g = new THREE.InstancedBufferGeometry(); g.instanceCount = n; g.setAttribute('position', new THREE.Float32BufferAttribute(v, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(v.map((_, i) => i % 3 === 1 ? 1 : 0), 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(bl, 2)); g.setIndex(ix); const off = new Float32Array(n * 4); for (let i = 0; i < n; i++) off.set([R() * B, R() * B, R(), R()], i * 4); g.setAttribute('off', new THREE.InstancedBufferAttribute(off, 4));
    const dt = this.dT, m = lit(new THREE.MeshLambertMaterial({ color: 0xffffff, side: THREE.DoubleSide, alphaTest: .4, alphaToCoverage: Q.msaa > 0 }), { key: 'grass' + Q.tier + ember, uniforms: { uH: { value: this.nH }, uN: { value: this.nN }, uD: { value: dt }, uTf: { value: this.tx.tuft }, uGc: this.gc = { value: new V3() } },
      vpars: 'attribute vec4 off;uniform highp sampler2D uH;uniform sampler2D uN,uD,uNoise;uniform float uTime;uniform vec3 uGc,uCarP,uCarV;varying vec3 vG;varying vec3 vGn;varying vec2 vTu;',
      vert: `{vec2 wp=mod(off.xy-uGc.xz,${B}.)-${B / 2}.+uGc.xz;vec2 f=(wp+${HALF}.)/${CELL}.;ivec2 a=clamp(ivec2(floor(f)),ivec2(1),ivec2(${N - 2}));vec2 u=fract(f);
        float gh=mix(mix(texelFetch(uH,a,0).r,texelFetch(uH,a+ivec2(1,0),0).r,u.x),mix(texelFetch(uH,a+ivec2(0,1),0).r,texelFetch(uH,a+ivec2(1,1),0).r,u.x),u.y);
        vec2 muv=(wp+${HALF}.+1.)/${SIZE}.;vec3 nn=texture2D(uN,muv).xyz*2.-1.;float rd=texture2D(uD,muv).r*127.5;vec3 nz=texture2D(uNoise,wp/23.).rgb;float d=distance(wp,uGc.xz);
        float k=smoothstep(11.2,12.4,rd)*smoothstep(${ember ? '.80,.90' : '.72,.84'},nn.y)*smoothstep(${ember ? '.50,.66' : '.30,.52'},nz.r*.6+nz.g*.4+off.z*.18)*step(1.4,gh)*smoothstep(${ember ? 400 : 235}.,${ember ? 380 : 190}.,gh)*smoothstep(${B / 2}.,${(B * .34).toFixed(1)},d);
        float hg=(${ember ? '.55+.55' : '.50+.62'}*off.w*off.w+.18*nz.b)*k${w.snow ? '*.62' : ''};float hgw=hg*1.6;float rw=${ember ? 'off.z<.35?4.:off.z<.7?5.:3.' : 'off.z<.42?1.:off.z<.72?3.:off.z<.88?2.:5.'};vTu=vec2((floor(off.w*3.99)+uv.x)/4.,(5.-rw+uv.y*.97)/6.);float ca=cos(off.z*6.28),sa=sin(off.z*6.28);vec3 p=position;p.xz=mat2(ca,-sa,sa,ca)*p.xz*hgw*(1.+${(B / 60).toFixed(2)}*d/${B}.)*step(.02,k);
        float t2=p.y*p.y;float gust=sin(uTime*1.7+wp.x*.21+wp.y*.13)*.5+sin(uTime*3.9+wp.x*.7-wp.y*.5+off.z*5.)*.22+.35;vec2 bend=vec2(.8,.6)*gust*${w.rain ? '.46' : w.snow ? '.30' : '.22'};
        vec2 cd=wp-uCarP.xz;float cl=length(cd);float near=exp(-cl*cl*.022)*length(uCarV.xz)*.016;bend+=(normalize(cd+.001)*.6+normalize(uCarV.xz+.001)*.7)*near*(1.+.4*sin(uTime*31.+off.w*9.));
        p.xz+=bend*t2*hg*1.5;p.y=p.y*hg*(1.-.35*dot(bend,bend)*t2);transformed=vec3(wp.x+p.x,gh+p.y-.03,wp.y+p.z);if(k<.02)transformed.y=-9999.;
        vG=${ember ? 'vec3(1.5,1.15,.75)*mix(.8,1.3,off.w)' : 'mix(vec3(.95,1.1,.62),vec3(1.55,1.35,.80),smoothstep(.35,.75,nz.g+off.w*.25))'}*mix(.45,1.15,position.y);${w.wet ? 'vG*=.8;' : ''}vGn=nn;}`,
      pars: 'varying vec3 vG;varying vec3 vGn;varying vec2 vTu;uniform sampler2D uTf;', map: `vec4 tf=texture2D(uTf,vTu);float tl=dot(tf.rgb,vec3(.33));diffuseColor=vec4(mix(tf.rgb,vec3(tl)*${ember ? 'vec3(1.5,1.,.45)' : 'vec3(1.05,1.25,.5)'},.6)*vG*${ember ? '4.2' : '4.4'},tf.a*(1.+.25*max(0.,log2(max(length(dFdx(vTu)),length(dFdy(vTu)))*1536.))));${w.snow ? 'diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.75,.8,.87),.55);' : ''}`, normal: 'normal=normalize((viewMatrix*vec4(vGn,0.)).xyz);' });
    const me = this.grassM = new THREE.Mesh(g, m); me.frustumCulled = false; me.receiveShadow = Q.tier > 2; me.renderOrder = 2; this.add(me);
  }

  precip() {
    const w = this.w; if (!w.rain && !w.snow) return; const n = Math.round((w.rain ? 5200 : 4200) * [0, .4, .7, 1][this.q.tier]), R = rng(5), B = w.rain ? 34 : 30;
    if (w.rain) {
      const v = [], e = []; for (let i = 0; i < n; i++) { const a = [R() * B, R() * B, R() * B]; v.push(...a, ...a); e.push(0, 1); }
      const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(v, 3)); g.setAttribute('e', new THREE.Float32BufferAttribute(e, 1));
      this.pm = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, uniforms: { uT: U.uTime, uC: { value: new V3() }, uV: { value: new V3() }, uA: { value: 1 } }, vertexShader: `attribute float e;uniform float uT,uA;uniform vec3 uC,uV;varying float a;void main(){vec3 f=vec3(3.5,-27.,1.5);vec3 p=mod(position+f*uT-uC,${B}.)-${B / 2}.;vec3 q=uC+p-(f-uV*.75)*e*.019;a=(1.-e*.8)*.38*uA*smoothstep(${(B / 2).toFixed(1)},${(B / 3).toFixed(1)},length(p))*smoothstep(1.,4.,length(p));gl_Position=projectionMatrix*viewMatrix*vec4(q,1.);}`, fragmentShader: `varying float a;void main(){gl_FragColor=vec4(.62,.70,.78,a);}` });
      const m = new THREE.LineSegments(g, this.pm); m.frustumCulled = false; m.renderOrder = 9; this.add(m);
    } else {
      const v = []; for (let i = 0; i < n; i++) v.push(R() * B, R() * B, R() * B); const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(v, 3));
      this.pm = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, uniforms: { uT: U.uTime, uC: { value: new V3() }, uV: { value: new V3() }, uA: { value: 1 } }, vertexShader: `uniform float uT,uA;uniform vec3 uC;varying float a;void main(){vec3 f=vec3(1.2,-2.6,.7);vec3 p=mod(position+f*uT+vec3(sin(uT+position.y),0.,cos(uT*.8+position.x))*.6-uC,${B}.)-${B / 2}.;a=uA*smoothstep(${(B / 2).toFixed(1)},${(B / 3).toFixed(1)},length(p));vec4 q=viewMatrix*vec4(uC+p,1.);gl_Position=projectionMatrix*q;gl_PointSize=clamp(46./-q.z,1.5,11.);}`, fragmentShader: `varying float a;void main(){float r=length(gl_PointCoord-.5)*2.;gl_FragColor=vec4(.9,.94,1.,a*.8*smoothstep(1.,.2,r));}` });
      const m = new THREE.Points(g, this.pm); m.frustumCulled = false; m.renderOrder = 9; this.add(m);
    }
  }

  // per-frame culling, LOD and following effects
  update(cam, focus, camVel, tunnel) {
    const f = this._f ??= new THREE.Frustum(), pm = this._pm ??= new THREE.Matrix4(); cam.updateMatrixWorld(); f.setFromProjectionMatrix(pm.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse));
    const c = cam.position, k = [0, .6, 1, 1.4][this.q.tier], tk = [0, .75, 1, 1.4][this.q.tier], far = tunnel > .97 ? 700 : 1e9;
    for (const h of this.chunks) { const d = h.box.distanceToPoint(c); const vis = d < far && f.intersectsBox(h.box); h.m.visible = vis; if (vis) { let l = d < 90 * k ? 0 : d < 260 * k ? 1 : d < 640 * k ? 2 : 3; if (h.near) l = 0; else if (h.road && l > 1) l = 1; h.m.geometry = this.lods[l]; } }
    for (const t of this.trees) t.m.visible = t.c.distanceTo(c) < t.far * tk + 110;
    if (this.sunL.castShadow) { const s = (this.q.tier > 2 ? 52 : this.q.tier > 1 ? 34 : 20) / this.q.shadow * 2, F = this._fp ??= new V3(); F.copy(focus); F.x = Math.round(F.x / s / 8) * s * 8; F.y = Math.round(F.y / s / 8) * s * 8; F.z = Math.round(F.z / s / 8) * s * 8; this.sunL.target.position.copy(F); this.sunL.position.copy(F).addScaledVector(this.sun, 110); }
    this.clouds?.update();
    if (this.grassM) { const L = cam.getWorldDirection(this._gd ??= new V3()), B = [0, 64, 88, 116][this.q.tier]; this.gc.value.set(c.x + L.x * B * .30, 0, c.z + L.z * B * .30); this.grassM.visible = tunnel < .9; }
    if (this.pm) { this.pm.uniforms.uC.value.copy(c); this.pm.uniforms.uV.value.copy(camVel); this.pm.uniforms.uA.value = 1 - tunnel; }
  }
  // What the cars mirror: six small pictures of the real surroundings, refreshed one side at a time. With done(cube) the finished six sides go there (the lower one is skipped) instead of into three's blurred map.
  probe(r, p, all, hide, done) {
    const n = this.q.tier > 1 ? 128 : 64; if (!this.pb) { this.pb = new THREE.WebGLCubeRenderTarget(n, { type: THREE.HalfFloatType, generateMipmaps: false }); this.pc = new THREE.CubeCamera(.6, 6000, this.pb); this.pc.coordinateSystem = r.coordinateSystem; this.pc.updateCoordinateSystem(); this.pg = new THREE.PMREMGenerator(r); this.pi = 0; }
    this.pc.position.copy(p); this.pc.updateMatrixWorld(true); const sh = r.shadowMap.autoUpdate, t = r.getRenderTarget(); r.shadowMap.autoUpdate = false; hide?.(false); const s0 = this.pm?.visible;
    for (let k = all ? 6 : 1; k--;) { if (done && this.pi === 3) { this.pi = 4; if (all) continue; } const c = this.pc.children[this.pi]; const back = this.cull(c, 300); r.setRenderTarget(this.pb, this.pi); r.render(this.scene, c); back(); this.pi = (this.pi + 1) % 6; if (this.pi === 0 && done) done(this.pb.texture); else if (this.pi === 0) { this.pe = this.pg.fromCubemap(this.pb.texture, this.pe || null); this.probeTex = this.pe.texture; } }
    hide?.(true); r.setRenderTarget(t); r.shadowMap.autoUpdate = sh;
  }
  // visibility for a second small view (mirror); returns a function that restores the main one
  cull(cam, far) {
    const f = this._f2 ??= new THREE.Frustum(), pm = this._pm2 ??= new THREE.Matrix4(), S = this._sv ??= []; cam.updateProjectionMatrix(); cam.matrixWorldInverse.copy(cam.matrixWorld).invert(); f.setFromProjectionMatrix(pm.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse)); S.length = 0;
    for (const h of this.chunks) { S.push(h.m.visible, h.m.geometry); h.m.visible = h.box.distanceToPoint(cam.position) < 2000 && f.intersectsBox(h.box); h.m.geometry = this.lods[h.near ? 0 : h.road ? 1 : 3]; } for (const t of this.trees) { S.push(t.m.visible); t.m.visible = t.c.distanceTo(cam.position) < Math.min(t.far, far) + 60; } const g = this.grassM?.visible; if (this.grassM) this.grassM.visible = false;
    return () => { let i = 0; for (const h of this.chunks) { h.m.visible = S[i++]; h.m.geometry = S[i++]; } for (const t of this.trees) t.m.visible = S[i++]; if (this.grassM) this.grassM.visible = g; };
  }
  // fetch the sharp pictures one after another; apply() swaps in those that have arrived
  sharpFiles() { return (this.want || []).filter(w => !w.img && w.e.has !== w.best).map(w => 'assets/' + w.best); }
  sharpen(each = () => { }) { return this.sharp ??= (async () => { for (const w of this.want) { if (this.gone) return; if (w.e.has === w.best) continue; try { await globalThis.SB_LOAD?.get('assets/' + w.best, 3); const im = await loader.loadAsync(w.u = await blobUrl(w.best)); await im.image.decode?.().catch(() => 0); w.img = im.image; if (this.gone && w.e.has.startsWith('q/')) this.apply(); } catch { continue; } finally { if (w.u) URL.revokeObjectURL(w.u); } if (!this.gone) each(); } })(); }
  apply(max = 99) { let n = 0; for (const w of this.want || []) if (w.img) { if (w.e.has !== w.best) { w.e.t.dispose(); w.e.t.image = w.img; w.e.t.needsUpdate = true; w.e.has = w.best; this.r.initTexture(w.e.t); n++; } w.img = null; if (n >= max) break; } return n; }
  dispose() { this.gone = 1; const seen = new Set(); this.scene.traverse(o => { if (o.geometry && !seen.has(o.geometry)) { seen.add(o.geometry); o.geometry.dispose(); } if (o.material) for (const m of [].concat(o.material)) { if (m.map?.isCanvasTexture) m.map.dispose(); m.dispose(); } if (o.isInstancedMesh) o.dispose(); }); this.lods?.forEach(g => g.dispose()); for (const t of [this.nH, this.fH, this.dT, this.eN, this.eF, this.atmo?.tex, this.clouds]) t?.dispose(); this.envRT?.dispose(); this.sunL?.dispose(); this.pb?.dispose(); this.pe?.dispose(); this.pg?.dispose(); this.scene.clear(); }
}
