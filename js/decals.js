// Decal mapping: race liveries projected onto the bodywork inside the paint shader (nothing to z-fight, follows every curve),
// number plates, and worn paint, rubber and repairs on the road.
import { THREE, clamp, rng } from './core.js';
import { ON } from './plug.js';
import { U, lit } from './world.js';

// ---- lettering: one small single-channel picture for every number, name and plate ----------------------------------------
const AW = 1024, AH = 512, NAMES = ['KESTREL', 'MONSOON', 'AUREX', 'SERAPH', 'BANSHEE', 'TEMPEST', 'TORVANE', 'OSTREL OILS', 'KALDRIN', 'NORVEX TYRES'], WH = 51, asp = [];
let glyphs;
function letters() {
  if (glyphs) return glyphs; const c = document.createElement('canvas'); c.width = AW; c.height = AH; const g = c.getContext('2d', { willReadFrequently: true }); g.fillStyle = '#fff'; g.textAlign = 'center'; g.textBaseline = 'alphabetic';
  const put = (t, font, x, y, w, h, fill) => { g.save(); g.font = font; const m = g.measureText(t), tw = m.actualBoundingBoxLeft + m.actualBoundingBoxRight, th = m.actualBoundingBoxAscent + m.actualBoundingBoxDescent, k = Math.min(w / tw, h / th), kx = fill ? w / tw : k, ky = fill ? h / th : k; g.translate(x + w / 2, y + h / 2); g.scale(kx, ky); g.fillText(t, (m.actualBoundingBoxLeft - m.actualBoundingBoxRight) / 2, (m.actualBoundingBoxAscent - m.actualBoundingBoxDescent) / 2); g.restore(); return tw / th; };
  for (let i = 0; i < 10; i++) put(i, 'italic 800 150px BC,"Arial Narrow",sans-serif', i * 96 + 8, 8, 80, 144);
  [...'0123456789SWB'].forEach((t, i) => put(t, '600 90px BC,"Arial Narrow",sans-serif', i * 72 + 8, 168, 56, 80, t !== '1'));
  NAMES.forEach((t, i) => { if ('letterSpacing' in g) g.letterSpacing = i < 6 ? '14px' : '3px'; asp[i] = put(t, 'italic 800 60px BC,"Arial Narrow",sans-serif', (i & 1) * 512 + 8, 256 + (i >> 1) * WH + 7, 496, WH - 14, 1); });
  const d = g.getImageData(0, 0, AW, AH).data, o = new Uint8Array(AW * AH); for (let i = 0; i < o.length; i++) o[i] = d[i * 4 + 3];
  const t = glyphs = new THREE.DataTexture(o, AW, AH, THREE.RedFormat, THREE.UnsignedByteType); t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter; t.generateMipmaps = true; t.anisotropy = 4; t.needsUpdate = true; return t;
}

// ---- liveries ------------------------------------------------------------------------------------------------------------
// top: stripes along the car. [offset, centre, half width, taper] + [pin centre, pin half width, lowest y at the tail, lowest y at the nose]
// side: the panel between the lines y=a+b*z and y=c+d*z, from zf back to zr with ends leaning by 'lean'; pin line 'gap' above it
// num: roundel z, y, radius. word: sponsor in the panel z, y, height, which. name: model name on the tail y, height. plate: y, width, height
const LIV = {
  kestrel: { top: [0, .20, .115, .02], pin: [.355, .012, .30, .30], side: [.44, -.02, .555, -.09], end: [1.02, -1.02, .55, .028], num: [.24, .675, .165], word: [-.42, .513, .055, 6], name: [.80, .05, -.62], plate: [.315, .40, .10] },
  monsoon: { top: [0, 0, .10, .02], pin: [.15, .014, .80, .45], side: [.12, 0, .235, -.06], end: [.82, -1.0, .6, .024], num: [.26, .585, .15], word: [-.2, .18, .062, 7], name: [0, 0], plate: [.495, .275, .13] },
  aurex: { top: [.36, 0, .15, 0], pin: [.20, .016, .86, .80], side: [.20, 0, .375, -.035], end: [1.05, -1.02, .5, .028], num: [.40, .665, .195], word: [-.45, .292, .085, 8], name: [.47, .055], plate: [.668, .52, .115] },
  seraph: { top: [0, .27, .05, .02], pin: [.345, .010, .52, .52], side: [.475, 0, .60, -.10], end: [.60, -1.16, .6, .028], num: [.06, .74, .15], word: [-.70, .565, .06, 9], name: [.62, .06], plate: [.315, .50, .11] },
  banshee: { top: [0, .27, .07, .05], pin: [.37, .012, .62, .40], side: [.36, .03, .47, -.10], end: [.42, -.82, .6, .026], num: [-.04, .62, .16], word: [-.46, .43, .05, 6], name: [0, 0], plate: [.30, .34, .095] },
  tempest: { top: [0, .19, .13, .03], pin: [.35, .012, 1.12, .95], side: [.20, 0, .37, -.06], end: [.86, -.90, .55, .028], num: [.05, .66, .175], word: [-.35, .282, .085, 7], name: [.76, .065], plate: [.56, .50, .11] }
};
// graphic + accent colour that sit well on each of the eight paints
const INK = [[0x14171b, 0xe8380c], [0x111214, 0xf4f1e8], [0x101312, 0xf2f2ea], [0xf0f1f0, 0xff7a12], [0xd9dcdd, 0xff5a10], [0xf3f0ea, 0x15161a], [0xc79a55, 0xeee6d6], [0x15130f, 0xf1e6cf]];
const CAR_PARS = `varying vec4 vDc;uniform sampler2D uDg;uniform vec4 uDa,uDb,uDs,uDe,uDr,uDw,uDn;uniform vec3 uDi,uDj;float gDc=0.;float gDm=0.;
float dbx(float d,float h,float f){return clamp((d+h)/f+.5,0.,1.)-clamp((d-h)/f+.5,0.,1.);}
float dst(float d,float f){return clamp(d/f+.5,0.,1.);}
`;
const CAR_MAP = `{vec3 p=vDc.xyz,fw=fwidth(p)+1e-4;float ax=abs(p.x),sd=sign(p.x),side=smoothstep(.40,.60,vDc.w*sd);vec3 ink=uDi;float a=0.;
float q=abs(p.x-uDa.x)-uDa.y-uDa.w*p.z,tl=dst(p.y-(p.z>0.?uDb.w:uDb.z),fw.y)*(1.-side);float t1=dbx(q,uDa.z,fw.x),t2=dbx(abs(p.x-uDa.x)-uDb.x-uDa.w*p.z,uDb.y,fw.x);a=max(t1,t2)*tl;ink=mix(ink,uDj,step(t1,t2));
vec2 rq=vec2(p.z-uDr.x,p.y-uDr.y);float rr=length(rq)/uDr.z,rf=(fw.y+fw.z)*.8/uDr.z;float ly=uDs.x+uDs.y*p.z,uy=uDs.z+uDs.w*p.z,fy=fw.y+fw.z*.1;
float zz=p.z-uDe.z*(p.y-uy),en=dst(uDe.x-zz,fw.z+fw.y)*dst(zz-uDe.y,fw.z+fw.y)*side;float pan=dst(p.y-ly,fy)*dst(uy-p.y,fy),pin=dbx(p.y-uy-uDe.w,.0075,fy);float kn=dst(rr-1.13,rf);
float s1=pan*en,s2=pin*en*kn;s1*=kn;
vec4 uv=vec4(0.);vec2 k=vec2(0.);float md=0.;float zu=-p.z*sd;
if(side>.5){float cy=(p.y-uDr.y)/uDr.z;float n2=step(10.,uDr.w);float cx=(zu+uDr.x*sd)/uDr.z;float dw=.66;float c0=cx/dw+.5*(1.+n2);
 if(rr<1.&&abs(cy)<.62&&c0>0.&&c0<1.+n2){float dg=floor(c0)>.5||n2<.5?mod(uDr.w,10.):floor(uDr.w/10.);uv=vec4((dg+fract(c0)*.86+.07)*96./${AW}.,(80.-cy/.62*78.)/${AH}.,1.,1.);k=vec2(82./${AW}./(dw*uDr.z),78./${AH}./(.62*uDr.z));md=1.;}
 else{vec2 w=vec2(zu+uDw.x*sd,p.y-uDw.y)/uDw.z;w.x/=uDn.w;if(abs(w.x)<.5&&abs(w.y)<.5){uv=vec4((mod(uDw.w,2.)*512.+256.+w.x*496.)/${AW}.,(256.+(floor(uDw.w*.5)+.5-w.y*.7255)*${WH}.)/${AH}.,1.,1.);k=vec2(496./${AW}./(uDw.z*uDn.w),.7255*${WH}./${AH}./uDw.z);md=2.;}}
}else if(p.z<-1.4&&uDn.y>0.){vec2 w=vec2((uDa2.y-p.x)/uDn.z,p.y-uDn.x)/uDn.y;if(abs(w.x)<.5&&abs(w.y)<.5){uv=vec4((mod(uDa2.x,2.)*512.+256.+w.x*496.)/${AW}.,(256.+(floor(uDa2.x*.5)+.5-w.y*.7255)*${WH}.)/${AH}.,1.,1.);k=vec2(496./${AW}./(uDn.y*uDn.z),.7255*${WH}./${AH}./uDn.y);md=3.;}}
float g=0.;{vec3 dx=dFdx(p),dy=dFdy(p);vec2 e=md==3.?vec2(1.,0.):vec2(0.,1.);vec2 gx=vec2(dot(dx.xz,e),dx.y)*k,gy=vec2(dot(dy.xz,e),dy.y)*k;if(md>0.){g=textureGrad(uDg,uv.xy,gx,gy).r;float mg=1./max(max(length(gx*vec2(${AW}.,${AH}.)),length(gy*vec2(${AW}.,${AH}.))),.25);g=mg<1.?min(g*1.4,1.):clamp((g-.5)*mg+.5,0.,1.);}}
if(md==2.){float on=mix(s1,1.-s1,g);s1=on*side;}
if(side>.0){a=max(a,s1);ink=mix(ink,uDi,s1);a=max(a,s2);ink=mix(ink,uDj,s2);
 float disc=dst(1.-rr,rf)*side;ink=mix(ink,mix(vec3(.86,.86,.84),vec3(.012),max(md==1.?g:0.,dbx(rr-.93,.022,rf))),disc);a=max(a,disc);}
if(md==3.){a=max(a,g);ink=mix(ink,mix(uDi,vec3(1.)*dot(uDi,vec3(.33)),.0),g);}
#ifdef USE_COLOR_ALPHA
 {float v=max(vColor.r,max(vColor.g,vColor.b));a*=smoothstep(.12,.4,v);ink*=min(1.,v);}
#endif
gDc=a;gDm=a*smoothstep(.02,.35,dot(ink,vec3(.3,.5,.2)));diffuseColor.rgb=mix(diffuseColor.rgb,ink,a);}
`;
function patchPaint(sh, d) {
  Object.assign(sh.uniforms, d);
  sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec4 vDc;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvDc=vec4(position,normal.x);');
  sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\n' + CAR_PARS.replace('uDn;', 'uDn;uniform vec2 uDa2;')).replace('#include <color_fragment>', '#include <color_fragment>\n' + CAR_MAP);
  // the film is smoother and less metallic than the flake paint under it
  sh.fragmentShader = sh.fragmentShader.replace('#include <lights_physical_fragment>', 'metalnessFactor*=1.-gDm;roughnessFactor=mix(roughnessFactor,.34,gDc);\n#include <lights_physical_fragment>\nmaterial.specularColor*=1.-.45*gDc;material.specularF90*=1.-.6*gDc;');
}
const v4 = a => ({ value: new THREE.Vector4(...a) });
function livery(id) {
  const c = LIV[id] || LIV.kestrel, i = Object.keys(LIV).indexOf(id), t = letters();
  return { uDg: { value: t }, uDa: v4(c.top), uDb: v4(c.pin), uDs: v4(c.side), uDe: v4(c.end), uDr: v4([...c.num, 7]), uDw: v4(c.word), uDn: v4([c.name[0], c.name[1], asp[i], asp[c.word[3]]]), uDa2: { value: new THREE.Vector2(Math.max(i, 0), c.name[2] || 0) }, uDi: { value: new THREE.Color() }, uDj: { value: new THREE.Color() } };
}
const ink = (d, i) => { const p = INK[i] || INK[0]; d.uDi.value.setHex(p[0]); d.uDj.value.setHex(p[1]); };

// ---- number plates: a flat plate set on the real tail, found by looking at the car's own triangles ------------------------
const plates = new Map(), dusk = { value: 0 };
// rearmost surface behind (x,y), or null
function tail(parts, x, y) {
  let z = null; for (const g of parts) {
    const p = g.attributes.position.array, ix = g.index?.array, n = ix ? ix.length : p.length / 3; for (let t = 0; t < n; t += 3) {
      const a = (ix ? ix[t] : t) * 3, b = (ix ? ix[t + 1] : t + 1) * 3, c = (ix ? ix[t + 2] : t + 2) * 3; if (p[a + 2] > -1.2) continue; const x1 = p[a] - x, y1 = p[a + 1] - y, x2 = p[b] - x, y2 = p[b + 1] - y, x3 = p[c] - x, y3 = p[c + 1] - y; if ((y1 > 0 && y2 > 0 && y3 > 0) || (y1 < 0 && y2 < 0 && y3 < 0)) continue;
      const u = x2 * y3 - x3 * y2, v = x3 * y1 - x1 * y3, w = x1 * y2 - x2 * y1, s = u + v + w; if (!s || (u * s < 0) || (v * s < 0) || (w * s < 0)) continue; const q = (u * p[a + 2] + v * p[b + 2] + w * p[c + 2]) / s; if (z === null || q < z) z = q;
    }
  } return z;
}
ON.geo.push((id, L, sp) => {
  const c = LIV[id]; if (!c) return; const [y, w, h] = sp.plate || c.plate; plates.set(id, L.map(l => {
    const G = [l.paint, l.trim].filter(Boolean), row = e => { let m = null; for (const x of [0, .23, .46, -.46]) { const z = tail(G, x * w, y + e * h); if (z !== null && (m === null || z < m)) m = z; } return m; }; let a = row(.46), b = row(-.46), m = row(0); a ??= m ?? b ?? -2.2; b ??= m ?? a; m ??= (a + b) / 2;
    const tilt = clamp((a - b) / (h * .92), -.7, .7), mid = Math.min((a + b) / 2, m) - .007, g = new THREE.PlaneGeometry(w, h).rotateY(Math.PI).rotateX(Math.atan(tilt)).translate(0, y, mid); g.userData.ar = w / h; return g;
  }));
});
function plateMat(u, d, ar) {
  const m = new THREE.MeshLambertMaterial({ color: 0xffffff, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 }); m.onBeforeCompile = sh => {
    Object.assign(sh.uniforms, { uCar: u.uCar, uGlow: u.uGlow, uDg: d.uDg, uDr: d.uDr, uAr: { value: ar }, uDusk: dusk, uFlash: U.uFlash });
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec2 vPu;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvPu=uv;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec2 vPu;uniform vec4 uCar,uDr;uniform vec3 uGlow;uniform sampler2D uDg;uniform float uAr,uDusk,uFlash;')
      .replace('#include <map_fragment>', `{vec2 p=vec2((vPu.x-.5)*uAr,vPu.y-.5);vec2 b=abs(p)-vec2(uAr*.5,.5);float e=-max(b.x,b.y),f=fwidth(p.y)+1e-4;vec3 c=vec3(.80,.80,.76);
      float x=(vPu.x-.11)/.86*6.6,i=floor(x);float ix=i<3.?i+10.:0.;float n=uDr.w;bool on=x>0.&&x<3.;if(x>3.6){float y=x-3.6;i=floor(y);x=y;ix=i<1.?0.:i<2.?floor(n/10.):mod(n,10.);on=y<3.;}
      vec2 dx=dFdx(vPu)*vec2(.0789*6.6/.86,.31/.72),dy=dFdy(vPu)*vec2(.0789*6.6/.86,.31/.72);float yy=(p.y+.36)/.72;vec2 uv=vec2((ix*72.+4.+fract(x)*64.)/${AW}.,(252.-yy*88.)/${AH}.);float g=on&&yy>0.&&yy<1.?textureGrad(uDg,uv,dx*vec2(.86,.6),dy*vec2(.86,.6)).r:0.;
      c=mix(c,vec3(.012,.013,.016),smoothstep(.25,.75,g));c=mix(c,vec3(.02,.07,.30),clamp((.075-vPu.x)*uAr/f*.8+.5,0.,1.));c=mix(c,vec3(.02),clamp((.045-e)/f+.5,0.,1.));diffuseColor.rgb*=c;}`)
      .replace('#include <lights_fragment_end>', '#include <lights_fragment_end>\nreflectedLight.directDiffuse*=uCar.x;reflectedLight.indirectDiffuse*=uCar.y;reflectedLight.indirectDiffuse+=diffuseColor.rgb*(uGlow*.5+uDusk+uFlash);');
  }; m.customProgramCacheKey = () => 'plate' + U._k; return m;
}

let mine = 42, live = false; // live: a race is running, so a car built now is the ghost of the best lap
ON.car.push((m, o) => {
  const d = livery(o.id), P = m.mats[0]; m.deco = d; P.userData.deco = d; d.uDr.value.w = mine; m.number = n => { d.uDr.value.w = n; };
  const f = m.setPaint, col = i => ink(d, i); m.setPaint = i => { f.call(m, i); col(i); }; col(PAINT_OF(P.color.getHex()));
  const g = plates.get(o.id)?.[o.lod]; if (!g || live) return; const pm = plateMat(m.u, d, g.userData.ar), x = new THREE.Mesh(g, pm); m.body.add(x); m.mats.push(pm);
});
const HEX = [0xb4babf, 0xf2a900, 0x3fae2a, 0x0b3fae, 0x33383d, 0xc20f0a, 0x08090b, 0xb24a1a], PAINT_OF = h => Math.max(0, HEX.indexOf(h));
ON.shade.push((sh, key, mat) => { if (mat.userData.deco) patchPaint(sh, mat.userData.deco); });
// race numbers: made from the driver's name, so everybody sees the same one; no two alike on the grid
ON.race.push(r => {
  live = true; const w = r.world.w, used = new Set(); dusk.value = w.night ? .22 : w.gloom ? .06 : 0;
  for (const e of r.cars) { let h = 7; for (const c of String(e.name || e.id)) h = (h * 31 + c.charCodeAt(0)) % 9973; let n = 2 + h % 97; while (used.has(n)) n = 2 + (n - 1) % 97; used.add(n); e.num = n; e.model.number?.(n); if (e.own) mine = n; }
  // the same stripes on the bonnet seen from the driver's seat
  const pm = r.ck?.pm; if (pm && r.my) { const d = r.my.model.deco, f = pm.onBeforeCompile, k = pm.customProgramCacheKey; pm.onBeforeCompile = (sh, R) => { f.call(pm, sh, R); patchPaint(sh, d); }; pm.customProgramCacheKey = () => k.call(pm) + 'deco'; }
});

// ---- the road: rubber, repairs, covers and painted warnings, one merged mesh lying in the planes of the road's own triangles ------
let atlas;
// two channels: how light the thing is, and how much of the road it hides. Dark marks are pure "hide", so they always match the light on the road.
function roadAtlas() {
  if (atlas) return atlas; const S = 512, c = document.createElement('canvas'); c.width = c.height = S; const g = c.getContext('2d', { willReadFrequently: true }), R = rng(31), col = (t, a) => `rgb(${t * 255 | 0},${a * 255 | 0},0)`; g.fillStyle = '#000'; g.fillRect(0, 0, S, S);
  const cell = (x, y, w, h, f) => { g.save(); g.beginPath(); g.rect(x, y, w, h); g.clip(); g.translate(x, y); f(w, h); g.restore(); };
  cell(0, 0, 64, 512, w => { for (let x = 6; x < w - 6; x++) { const e = Math.min(1, (x - 5) / 5, (w - 5 - x) / 5), rib = Math.abs(((x - 6) % 13) - 6.5) < 1.2 ? .45 : 1; g.fillStyle = col(0, .62 * e * rib * (.8 + R() * .3)); g.fillRect(x, 0, 1, 512); } });
  cell(64, 0, 128, 256, () => { g.strokeStyle = g.fillStyle = col(.62, .92); g.lineWidth = 26; g.beginPath(); g.moveTo(92, 246); g.lineTo(92, 128); g.quadraticCurveTo(92, 84, 58, 72); g.stroke(); g.beginPath(); g.moveTo(8, 62); g.lineTo(70, 16); g.lineTo(62, 116); g.fill(); });
  cell(192, 0, 256, 256, () => { g.fillStyle = col(.62, .92); g.textAlign = 'center'; g.font = '600 120px BC,"Arial Narrow",sans-serif'; const m = g.measureText('SLOW'), a = m.actualBoundingBoxAscent + m.actualBoundingBoxDescent; g.translate(128, 246); g.scale(238 / (m.actualBoundingBoxLeft + m.actualBoundingBoxRight), 236 / a); g.fillText('SLOW', 0, -m.actualBoundingBoxDescent); });
  cell(448, 0, 64, 128, (w, h) => { g.fillStyle = col(.10, 1); g.fillRect(3, 3, w - 6, h - 6); g.fillStyle = col(.02, 1); g.fillRect(6, 6, w - 12, h - 12); g.fillStyle = col(.17, 1); for (let y = 12; y < h - 10; y += 11) g.fillRect(8, y, w - 16, 5); g.fillRect(w / 2 - 2, 8, 4, h - 16); });
  cell(64, 256, 128, 128, () => { const o = (r, t, a) => { g.fillStyle = col(t, a); g.beginPath(); g.arc(64, 64, r, 0, 7); g.fill(); }; o(62, 0, .55); o(56, .01, 1); o(53, .13, 1); o(45, .06, 1); o(43, .12, 1); g.fillStyle = col(.045, 1); for (let y = -4; y < 5; y++) for (let x = -4; x < 5; x++) if (Math.hypot(x, y) < 4.4) { g.save(); g.translate(64 + x * 9, 64 + y * 9); g.rotate((x + y) & 1 ? .785 : -.785); g.fillRect(-5, -1.6, 10, 3.2); g.restore(); } o(6, .015, 1); });
  const blob = (n, r) => (w, h) => { g.globalCompositeOperation = 'lighter'; for (let i = 0; i < n; i++) { const a = R() * 6.28, d = R() * w * .36, x = w / 2 + Math.cos(a) * d, y = h / 2 + Math.sin(a) * d, q = Math.min(r * (.3 + R()), w / 2 - d - 3), k = g.createRadialGradient(x, y, 0, x, y, q); k.addColorStop(0, `rgba(0,255,0,${.07 + R() * .08})`); k.addColorStop(.7, 'rgba(0,255,0,.045)'); k.addColorStop(1, 'rgba(0,255,0,0)'); g.fillStyle = k; g.fillRect(0, 0, w, h); } };
  cell(64, 384, 128, 128, blob(16, 26)); cell(192, 256, 128, 128, blob(34, 11));
  const patch = (w, h) => { const o = 7, p = []; for (const [x, y, u, v] of [[o, o, w - o, o], [w - o, o, w - o, h - o], [w - o, h - o, o, h - o], [o, h - o, o, o]]) for (let i = 0; i < 6; i++) p.push([x + (u - x) * i / 6 + (R() - .5) * 3, y + (v - y) * i / 6 + (R() - .5) * 3]); g.beginPath(); p.forEach((q, i) => g[i ? 'lineTo' : 'moveTo'](...q)); g.closePath(); g.fillStyle = col(0, .25); g.fill(); g.lineJoin = 'round'; g.strokeStyle = col(0, .52); g.lineWidth = 4; g.stroke(); };
  cell(192, 384, 128, 128, patch); cell(320, 256, 192, 256, patch);
  const d = g.getImageData(0, 0, S, S).data, o = new Uint8Array(S * S * 2), n = new Float32Array(64 * 64).map(() => R()), N = (x, y) => { const i = Math.floor(x), j = Math.floor(y), a = x - i, b = y - j, v = (p, q) => n[(q & 63) * 64 + (p & 63)]; return (v(i, j) * (1 - a) + v(i + 1, j) * a) * (1 - b) + (v(i, j + 1) * (1 - a) + v(i + 1, j + 1) * a) * b; };
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) { const i = y * S + x, t = d[i * 4], paint = t > 120, f = N(x / 2, y / 2) * .5 + N(x / 8, y / 8) * .5, k = x < 64 ? .55 + .6 * N(x / 6, y / 32) * (.5 + f) : paint ? clamp((f - .30) * 7, .12, 1) : t ? 1 : y > 255 && x < 320 && (x < 192 || y < 384) ? .35 + 1.1 * f : .75 + .5 * f; o[i * 2] = clamp(t * (paint ? .85 + .3 * f : .8 + .4 * f), 0, 255); o[i * 2 + 1] = clamp((t || x < 64 || y < 256 || (x >= 192 && y >= 384) || x >= 320 ? d[i * 4 + 1] : Math.min(d[i * 4 + 1], y < 384 && x < 192 ? 255 : 105)) * k, 0, 255); }
  const t = atlas = new THREE.DataTexture(o, S, S, THREE.RGFormat, THREE.UnsignedByteType); t.wrapT = THREE.RepeatWrapping; t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter; t.generateMipmaps = true; t.anisotropy = 4; t.needsUpdate = true; return t;
}
const CELL = { arrow: [64, 0, 128, 256], slow: [192, 0, 256, 256], drain: [448, 0, 64, 128], cover: [64, 256, 128, 128], oil: [64, 384, 128, 128], spots: [192, 256, 128, 128], fix: [192, 384, 128, 128], fix2: [320, 256, 192, 256] };
const PROF = [[-9.9, 0], [-6.6, .02], [-2.2, .03], [2.2, .03], [6.6, .02], [9.9, 0]], crown = d => { for (let i = 1; i < PROF.length; i++) if (d <= PROF[i][0]) { const [a, p] = PROF[i - 1], [b, q] = PROF[i]; return p + (q - p) * clamp((d - a) / (b - a), 0, 1); } return 0; };
const built = new Map();
// Every mark of a map, sorted along the road so that only the stretch near the car is drawn.
function roadGeo(T, map, tier) {
  const key = map + tier; if (built.has(key)) return built.get(key); const R = rng(map === 'ember' ? 911 : 407), st = T.st, L = T.L, list = [], o = {};
  // the road mesh is straight between its cross-sections: lie on those, not on the smooth curve
  const on = (s, d) => { const q = s / st, i = Math.floor(q + 1e-6), t = q - i, A = ((i % T.n) + T.n) % T.n, B = (A + 1) % T.n, y = crown(d) + .008, f = k => [T.x[k] + Math.cos(T.h[k]) * d, T.y[k] - d * Math.sin(T.b[k]) + y, T.z[k] - Math.sin(T.h[k]) * d], a = f(A), b = f(B); return a.map((v, k) => v + (b[k] - v) * t); };
  const wrap = s => T.mod(s + L / 2) - L / 2, blocked = (s0, s1, d0, d1) => T.rampAt.some(r => { const a = wrap(s0 - r.s); return a < r.len + 3 && a + (s1 - s0) > -5 && d0 < r.d + r.w + .4 && d1 > r.d - r.w - .4; }) || (wrap(s0) < 4 && wrap(s0) + (s1 - s0) > -.6), flag = s => T.f[Math.floor(T.mod(s) / st) % T.n];
  const piece = (s0, s1, v, ix) => list.push({ s: T.mod(s0), v, ix });
  // flat picture: middle, size along the road, size across, cell, mirrored, turned round
  const put = (s, d, len, wid, c, { flip = 0, back = 0, a = 1 } = {}) => {
    const s0 = s - len / 2, s1 = s + len / 2, d0 = d - wid / 2, d1 = d + wid / 2; if (d0 < -9.8 || d1 > 9.8 || blocked(s0, s1, d0, d1)) return false; const [cx, cy, cw, ch] = CELL[c], S = [s0], D = [d0]; for (let k = Math.floor(s0 / st) + 1; k * st < s1 - .01; k++) if (k * st > s0 + .01) S.push(k * st); S.push(s1); for (const [p] of PROF) if (p > d0 + .02 && p < d1 - .02) D.push(p); D.push(d1);
    const v = [], ix = [], W = D.length; S.forEach((e, i) => D.forEach((f, j) => { let u = (d1 - f) / wid, w = 1 - (e - s0) / len; if (back) { u = 1 - u; w = 1 - w; } if (flip) u = 1 - u; v.push([on(e, f), (cx + 1 + u * (cw - 2)) / 512, (cy + 1 + w * (ch - 2)) / 512, f, e, a]); if (i && j) { const q = i * W + j; ix.push(q - W, q - W - 1, q, q, q - W - 1, q - 1); } })); piece(s0, s1, v, ix); return true;
  };
  // a tyre mark: path d(u) from s0 to s1, fading in and out
  const mark = (s0, s1, path, wid, a) => { const v = [], ix = [], S = [s0]; for (let k = Math.floor(s0 / st) + 1; k * st < s1 - .1; k++) if (k * st > s0 + .1) S.push(k * st); S.push(s1); for (const e of S) { const d = path((e - s0) / (s1 - s0)); if (Math.abs(d) > 9.3 || blocked(e - 4, e + 4, d - .2, d + .2)) return false; } if (S.length < 3) return false; const p0 = R(); S.forEach((e, i) => { const u = (e - s0) / (s1 - s0), d = path(u), k = a * Math.min(1, u * 5, (1 - u) * 3), w = p0 + (e - s0) / 9; for (const q of [1, -1]) v.push([on(e, d + q * wid / 2), q > 0 ? .008 : .117, w, d, e, k]); if (i) { const q = i * 2; ix.push(q - 2, q - 1, q, q - 1, q + 1, q); } }); piece(s0, s1, v, ix); return true; };
  const pair = (s0, s1, path, a) => { const w = .24 + R() * .06, one = R() < .25; for (const e of one ? [R() < .5 ? 1 : -1] : [1, -1]) mark(s0, s1, u => path(u) + e * .82, w, a * (.75 + R() * .25)); };
  const kAt = s => T.at(s, o).k, more = [0, .6, 1, 1.4][tier];
  // corners: where the bend starts, its tightest point and its end
  const bends = []; { let i = 0; while (i < T.n) { if (Math.abs(T.k[i]) > .0038) { const g = Math.sign(T.k[i]), a = i; let m = i; while (i < T.n && T.k[i] * g > .0030) { if (Math.abs(T.k[i]) > Math.abs(T.k[m])) m = i; i++; } if (i - a > 5) bends.push({ a: a * st, m: m * st, b: i * st, k: Math.abs(T.k[m]), g }); } i++; } }
  for (const c of bends) {
    const hard = c.k > .0062, n = Math.round((hard ? 6 : 4) * more), m2 = Math.round((c.b - c.a) / (hard ? 24 : 38) * more);
    // braking: straight, dark, side by side with the lanes, ending where the bend begins
    for (let i = 0; i < n; i++) { const d = [-2.2, -6.6, -4.4][i % 3] + (R() - .5) * 1.5, e = c.a - 4 - R() * 34, len = 14 + R() * 26, dr = (R() - .5) * .8; pair(e - len, e, u => d + dr * u * u, .6 + R() * .4); }
    // through the corner: from the outside to the inside, then out again
    for (let i = 0; i < m2; i++) { const mid = R() < .5 ? c.m + (R() - .6) * 50 : c.a + R() * (c.b - c.a), len = 26 + R() * 40, dI = c.g * (1.5 + R() * 4.5) - 1.5, wide = c.g * (2 + R() * 2.5); pair(mid - len / 2, mid + len / 2, u => clamp(dI - wide * (2 * u - 1) ** 2, -8, 8), .45 + R() * .5); }
    // warnings painted for the forward lanes, and for the opposite lanes at the far end
    const warn = (s, lanes, back) => { for (const d of lanes) { const f = back ? -1 : 1, turn = back ? c.g > 0 : c.g < 0; for (let t = 0; t < 4; t++) if (put(s + f * (30 - t * 22), d, 6.8, 2, 'arrow', { flip: turn, back })) { if (hard) put(s + f * (8 - t * 22), d, 7.2, 2.9, 'slow', { back }); break; } } };
    if (c.k > .0048) { warn(c.a - 62, [-2.2, -6.6], 0); warn(c.b + 62, [2.2, 6.6], 1); }
  }
  // start grid: rubber laid by launches
  for (let i = 0; i < 8; i++) { const s = L - 9 - (i >> 1) * 9 - (i % 2) * 3, d = [-2.2, -6.6][i % 2]; for (const e of [1, -1]) mark(s - 1.4, s + 4.6 + R() * 3 - (i < 2 ? 3 : 0), () => d + e * .82, .30, .95); }
  // covers in the wheel-free middle of a lane, drains along the lower edge, repairs and drips
  for (let s = 70; s < L - 70; s += 95 + R() * 120) if (flag(s) === '0') put(s, [-6.6, -2.2, 2.2, 6.6][R() * 4 | 0] + (R() - .5) * .3, .84, .84, 'cover');
  for (let s = 30; s < L - 30; s += 38 + R() * 14) if (flag(s) !== '1') { const b = T.at(s, o).b, e = Math.abs(b) > .012 ? Math.sign(b) : R() < .5 ? 1 : -1; put(s, e * 9.28, .95, .46, 'drain'); }
  for (let s = 40; s < L - 40; s += (60 + R() * 90) / more) if ('01'.includes(flag(s))) { const big = R() < .4, d = [-6.6, -2.2, 2.2, 6.6][R() * 4 | 0] + (R() - .5) * 1.2; put(s, d, big ? 5 + R() * 5 : 1.6 + R() * 1.6, big ? 2.6 + R() * .6 : 1.4 + R() * .9, big ? 'fix2' : 'fix', { flip: R() < .5, back: R() < .5, a: .75 + R() * .25 }); }
  for (let s = 25; s < L - 25; s += (34 + R() * 70) / more) { const z = .7 + R() * 1.6; put(s, [-6.6, -2.2, 2.2, 6.6][R() * 4 | 0] + (R() - .5) * .7, z * (1.2 + R() * .8), z, R() < .5 ? 'oil' : 'spots', { flip: R() < .5, back: R() < .5, a: .6 + R() * .4 }); }
  list.sort((a, b) => a.s - b.s); const win = [0, 130, 170, 230][tier] + 70, n0 = list.length; for (let i = 0; i < n0 && list[i].s < win * 2; i++) list.push({ ...list[i], s: list[i].s + L }); // the first stretch again at the end, for the lap change
  let nv = 0, ni = 0; for (const q of list) { nv += q.v.length; ni += q.ix.length; } const P = new Float32Array(nv * 3), N = new Int8Array(nv * 4), uv = new Float32Array(nv * 2), aR = new Float32Array(nv * 4), I = new Uint32Array(ni), at = []; let a = 0, b = 0;
  for (const q of list) { at.push(q.s, b); for (const i of q.ix) I[b++] = a + i; for (const [p, u, w, d, s, k] of q.v) { P.set(p, a * 3); N[a * 4 + 1] = 127; uv[a * 2] = u; uv[a * 2 + 1] = w; aR.set([d, s, T.at(s, o).tun, k], a * 4); a++; } }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(P, 3)); g.setAttribute('normal', new THREE.BufferAttribute(N, 4, true)); g.setAttribute('uv', new THREE.BufferAttribute(uv, 2)); g.setAttribute('aR', new THREE.BufferAttribute(aR, 4)); g.setIndex(new THREE.BufferAttribute(I, 1)); const r = { g, at, ni, win, bends }; built.clear(); built.set(key, r); return r;
}
function roadMat(w, tier, col) {
  const F = [0, 130, 170, 230][tier], m = lit(new THREE.MeshLambertMaterial({ color: 0xffffff, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -8 }), {
    key: 'rdecal' + tier, uniforms: { uRd: { value: roadAtlas() } }, vpars: 'attribute vec4 aR;varying vec4 vRd;varying vec2 vRu;', vert: 'vRd=aR;vRu=uv;', pars: 'varying vec4 vRd;varying vec2 vRu;uniform sampler2D uRd;',
    map: `vec2 t=texture2D(uRd,vRu).rg;float d=vRd.x,s=vRd.y,ad=abs(d),vT=vRd.z;float al=t.g*vRd.w*(1.-smoothstep(${(F * .55).toFixed(1)},${F}.,length(vFogP)));vec3 c=vec3(t.r)*vec3(1.,1.,.96);
    ${w.wet || w.snow ? 'vec3 nA=texture2D(uNoise,vec2(d/37.,s/97.)).rgb;vec3 nB=texture2D(uNoise,vec2(d/9.,s/13.)).rgb;' : ''}
    ${w.wet ? `float wt=${w.wet.toFixed(2)}*(1.-vT);c*=1.-.45*wt;al*=1.-.65*wt*smoothstep(${w.wet > .9 ? '.40,.58' : '.55,.75'},nA.r*.5+nA.g*.3+nB.r*.25);` : ''}
    ${w.snow ? 'float ln=abs(abs(ad-4.4)-2.2);float sn=(1.-vT)*smoothstep(.42,.72,smoothstep(.3,2.2,ln)*.35+nA.g*.45+nB.r*.25+smoothstep(6.5,9.5,ad)*.6);al*=1.-sn;al*=mix(.55,1.,vT);' : ''}
    diffuseColor=vec4(c,al);gSun*=1.-smoothstep(.35,.65,vT);gAo*=1.-.93*vT;gAdd+=vT*vec3(${col.join(',')})*(.16+lampS(s)*2.1)*(1.-.35*ad/9.5);
    ${w.night ? '{float sd=s/64.;float f=(fract(sd)-.5)*64.;float side=mod(floor(sd),2.)*2.-1.;float q=f*f+(d-side*6.5)*(d-side*6.5);gAdd+=(1.-vT)*vec3(1.,.70,.38)*1.1/(1.+q*.018)*exp(-q*.0022);}' : ''}`
  }); return m;
}
ON.race.push(r => {
  const w = r.world, T = r.T, q = roadGeo(T, w.map, r.q.tier), m = new THREE.Mesh(q.g, roadMat(w.w, r.q.tier, w.lampCol.map(v => v.toFixed(2)))); m.frustumCulled = false; m.renderOrder = 1; m.receiveShadow = r.q.tier > 1; w.scene.add(m); r.marks = { m, q }; slide(r);
});
// draw only the marks near the car
function slide(r) {
  const { at, g, ni, win } = r.marks.q, L = r.T.L, e = r.my || r.order[0] || r.cars[0]; if (!e) return; let s = e.s; if (s < win) s += L; const f = x => { let a = 0, b = at.length / 2; while (a < b) { const c = (a + b) >> 1; if (at[c * 2] < x) a = c + 1; else b = c; } return a < at.length / 2 ? at[a * 2 + 1] : ni; }; const a = f(s - win), b = f(s + win); g.setDrawRange(a, Math.max(b - a, 3));
}
ON.frame.push(r => { if (r.marks) slide(r); });
ON.end.push(r => { live = false; if (r.marks) { r.marks.m.removeFromParent(); r.marks.m.material.dispose(); r.marks.q.g.dispose(); r.marks = null; } });
