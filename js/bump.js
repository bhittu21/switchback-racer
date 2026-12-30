// Bump mapping: fine relief for cars, road, tunnel walls, concrete and rock. One small texture made here is shared by all of it:
// r,g = slope of stone chips, b = height of the chips, a = distance to the nearest crack. Its mip levels average to flat, so detail fades out by itself with distance.
import { THREE, rng } from './core.js';
import { ON } from './plug.js';
let tx = null;
export function bumpTex() {
  if (tx) return tx; const n = 256, h = new Float32Array(n * n), cr = new Float32Array(n * n), o = new Uint8Array(n * n * 4), R = rng(4711);
  const cells = m => Array.from({ length: m * m }, () => [.12 + R() * .76, .12 + R() * .76, R()]);
  const near = (P, m, x, y) => { const ix = Math.floor(x), iy = Math.floor(y); let a = 9, b = 9, k = 0; for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) { const c = P[((iy + j + m) % m) * m + (ix + i + m) % m], u = ix + i + c[0] - x, v = iy + j + c[1] - y, d = u * u + v * v; if (d < a) { b = a; a = d; k = c[2]; } else if (d < b) b = d; } return [Math.sqrt(a), Math.sqrt(b), k]; };
  const A = cells(38), C = cells(6), W = Math.PI * 2 / n;
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const k = j * n + i, [a, b, c] = near(A, 38, i / n * 38, j / n * 38); h[k] = Math.min(1, (b - a) * 2.2) * (.35 + .65 * c) + R() * .10;
    const wx = Math.sin(j * W * 5 + i * W * 2) * .10 + Math.sin(j * W * 13) * .045, wy = Math.sin(i * W * 4 - j * W * 3) * .10 + Math.sin(i * W * 11) * .045, q = near(C, 6, (i / n * 6 + wx + 6) % 6, (j / n * 6 + wy + 6) % 6); cr[k] = Math.min(1, (q[1] - q[0]) * 2);
  }
  const s = v => Math.max(0, Math.min(255, Math.round(v * 80 + 127.5)));
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) { const k = j * n + i, q = k * 4; o[q] = s(h[j * n + (i + 1) % n] - h[j * n + (i + n - 1) % n]); o[q + 1] = s(h[(j + 1) % n * n + i] - h[(j + n - 1) % n * n + i]); o[q + 2] = Math.min(1, h[k]) * 255; o[q + 3] = cr[k] * 255; }
  tx = new THREE.DataTexture(o, n, n); tx.wrapS = tx.wrapT = THREE.RepeatWrapping; tx.minFilter = THREE.LinearMipmapLinearFilter; tx.magFilter = THREE.LinearFilter; tx.generateMipmaps = true; tx.anisotropy = 4; tx.needsUpdate = true; return tx;
}
// half-size, two-channel copy of a normal picture, for phones (0.7 MB instead of 5.6)
const small = new WeakMap();
export function smallNormal(t) {
  if (small.has(t)) return small.get(t); const n = 512, c = document.createElement('canvas'); c.width = c.height = n; const g = c.getContext('2d', { willReadFrequently: true }); g.save(); if (t.flipY) { g.translate(0, n); g.scale(1, -1); } g.drawImage(t.image, 0, 0, n, n); g.restore(); const p = g.getImageData(0, 0, n, n).data, o = new Uint8Array(n * n * 2); for (let i = 0; i < n * n; i++) { o[i * 2] = p[i * 4]; o[i * 2 + 1] = p[i * 4 + 1]; }
  const x = new THREE.DataTexture(o, n, n, THREE.RGFormat); x.wrapS = x.wrapT = THREE.RepeatWrapping; x.minFilter = THREE.LinearMipmapLinearFilter; x.magFilter = THREE.LinearFilter; x.generateMipmaps = true; x.anisotropy = 2; x.unpackAlignment = 1; x.needsUpdate = true; small.set(t, x); return x;
}

// ---- road ----------------------------------------------------------------
// The surface height is described in road space (d across, s along); its slope bG then bends the normal, the headlights and the tunnel lamps alike.
export const road = (w, tier) => ({
  pars: `uniform sampler2D uBt;vec2 bG=vec2(0.);vec2 bE=vec2(1.,0.);float bTk=0.;float bRo=0.;`,
  // after all colours of the road are known (c, cr, tar, lane, gPaint, gPud, s, d, ad, nA, nB; sn in snow)
  map: `{vec2 dX=dFdx(vR),dY=dFdy(vR);float fp=max(length(dX),length(dY)),dry=1.-gPud;
    vec4 bf=texture2D(uBt,vR/1.55),bc=texture2D(uBt,vec2(d*.94+s*.34,s*.94-d*.34)/7.3);
    bTk=smoothstep(.62,.12,abs(lane-.84));float cover=${w.snow ? 'clamp(sn*1.2,0.,1.)' : '0.'};
    float crk=smoothstep(.075,.012,bc.a)*smoothstep(.58,.70,nA.g*.75+nB.b*.25)*.85*(1.-cover)*(1.-gPaint*.5);
    float pd=abs(fract(d/3.1)-.5)*3.1,ps=abs(fract(s/23.)-.5)*23.;float edge=patchy*max(smoothstep(1.47,1.51,pd),smoothstep(11.40,11.44,ps))*(1.-cover);
    float lip=smoothstep(.21,.13,bc.a)*smoothstep(.07,.12,bc.a)*smoothstep(.62,.72,nA.g*.75+nB.b*.25)*smoothstep(.08,.02,fp);c*=(1.-.55*crk)*(1.-.45*edge)*(1.+.16*lip*(1.-cover));
    c*=mix(1.,.70+.62*bf.b,(1.-.45*bTk)*(1.-cover)*(1.-.6*max(tar,edge))*(1.-.6*gPaint));
    float rb=step(8.93,ad)*step(ad,9.28)*(1.-cover)*(1.-vT)*smoothstep(.30,.10,fp);float rq=sin(s*20.944);c*=1.-.28*rb*(.5-.5*rq);
    float H=.012*gPaint*wear+${w.snow ? '.045*sn' : '0.'};
    ${w.snow ? `float sc=sn*(1.-sn)*4.;float tp=sc*bTk;c*=1.+(bc.b-.45)*.16*cover;float ch=sin((s+abs(fract(d*3.)-.5)*.5)*44.)*smoothstep(.10,.03,fp);c*=1.-.16*sc*(1.-bf.b)-.10*tp*(.5-.5*ch);c=mix(c,c*vec3(.80,.79,.78),sc*.5);` : ''}
    float dt=dX.x*dY.y-dX.y*dY.x;dt=abs(dt)<1e-9?1e-9:dt;float hx=dFdx(H),hy=dFdy(H);vec2 gm=vec2(hx*dY.y-hy*dX.y,hy*dX.x-hx*dY.x)/dt;gm*=min(1.,.7/max(length(gm),1e-4));
    float am=(1.-.55*bTk)*(1.-.7*gPaint)*(1.-.75*max(tar,edge))*dry;
    bG=((bf.rg*2.-1.)*${tier > 1 ? '.32' : '.40'}+(bc.rg*2.-1.)*.12)*am${w.snow ? '*(1.+.2*cover)' : ''}+gm*dry+vec2(0.,rb*cos(s*20.944)*.45);
    vec2 e=(dFdx(vFogP).xz*dY.y-dFdy(vFogP).xz*dX.y)/dt;bE=e/max(length(e),1e-4);
    bRo=.10-${w.wet > .2 ? '.24' : '.07'}*bTk*(1.-cover)-${w.wet > .2 ? '.24' : '.06'}*max(tar,edge)*(1.-cover)+.10*crk;
    float cz=fract(s/11.)*11.-7.7;vec2 cw=max(vec2(length(vec2(dX.x,dY.x)),length(vec2(dX.y,dY.y)))*.6,.006);float cat=smoothstep(.05+cw.x,.05-cw.x,abs(ad-4.4))*smoothstep(.05+cw.y,.05-cw.y,abs(cz))*min(1.,.05/cw.x)*min(1.,.08/cw.y)*(1.-cover);c=mix(c,vec3(.85,.84,.78),cat*.8);gAdd+=cat*headL(vW)*9.;
    float lz=(.5-fract(s/16.))*16.;gAdd*=1.+vT*clamp(-bG.y*lz/4.5,-.6,1.1);diffuseColor.rgb=c;}`,
  rough: `roughnessFactor=clamp(roughnessFactor+bRo*(1.-gPud)${w.wet > .9 ? '*.35' : ''},${w.wet > .2 || w.snow ? '.05' : '.58'},1.);`,
  normal: `{vec2 g=bE*bG.x+vec2(-bE.y,bE.x)*bG.y;${w.rain ? `vec2 wr=texture2D(uBt,vW.xz/3.1+uTime*vec2(.11,.07)).rg-texture2D(uBt,vW.zx/4.3-uTime*vec2(.05,.09)).gr;g+=wr*.10*gPud*(1.-vT)/(1.+length(vFogP)*.06);` : ''}normal=normalize(normal-(viewMatrix*vec4(g.x,0.,g.y,0.)).xyz);}`,
  // headlights lie flat on the road, so every stone and seam catches them
  end: `if(uHeadI>0.){vec2 l=uHeadP.xz-vW.xz;float q=length(l);vec2 g=bE*bG.x+vec2(-bE.y,bE.x)*bG.y;reflectedLight.indirectDiffuse+=diffuseColor.rgb*headL(vW)*clamp(-dot(g,l)/max(q,.1)*min(q/.7,5.),-.75,1.3);}`
});

// ---- tunnel lining, concrete, guard rail ----------------------------------
// h = height along the wall, vR.y = metres along the road
export const tunnel = ember => ({
  map: `{float lz=(.5-fract(vR.y/16.))*16.;float tl=lz/(abs(lz)+3.);vec2 q=vec2(h,vR.y);
    vec3 c2=texture2D(uC,(q+vec2(.05,.07*tl))/6.).rgb;float rel=(texture2D(uC,q/6.).g-c2.g)*${ember ? '5.5' : '3.2'};
    float fw=fwidth(vR.y),fh=fwidth(h);c*=clamp(1.+rel,.45,1.7);
    ${ember ? '' : `float ju=(fract(vR.y/4.)-.5)*4.;ju=abs(ju)-2.;float jv=abs(fract((h+.05)/1.5)-.5)*1.5-.75;
    float a=smoothstep(.035+fw,.0,-ju)*min(1.,.07/fw),b=smoothstep(.03+fh,.0,-jv)*min(1.,.06/fh);float lip=smoothstep(.12+fw,.05,-ju)*min(1.,.1/fw)-a;
    vec2 bo=vec2(abs(abs(ju)-.28)*1.,abs(abs(jv)-.22));float bl=smoothstep(.055+max(fw,fh),.03,length(bo))*min(1.,.05/max(fw,fh));
    c*=(1.-.62*max(a,b))*(1.+.22*max(lip,0.))*(1.-.5*bl);c*=1.-.22*smoothstep(.55,.95,texture2D(uNoise,vec2(vR.y/3.1,h/29.)).g+.18*a);`}
    diffuseColor.rgb=c;}`
});
export const concrete = `{float u=vW.x+vW.z,fu=fwidth(u),fv=fwidth(vW.y);float a=2.-abs(fract(u/4.)-.5)*4.,b=1.25-abs(fract(vW.y/2.5)-.5)*2.5;float j=max(smoothstep(.03+fu,0.,a)*min(1.,.06/max(fu,1e-4)),smoothstep(.03+fv,0.,b)*min(1.,.06/max(fv,1e-4)));float dr=texture2D(uNoise,vec2(u/2.3,vW.y/31.)).g;diffuseColor.rgb*=(1.-.5*j)*(1.-.30*smoothstep(.55,.8,dr));}`;
// overlapping rail sections: a dark step every post, dull zinc in between
export const rail = st => ({ vpars: 'varying vec2 vRl;', vert: 'vRl=uv;', pars: 'varying vec2 vRl;', map: `{float s=vRl.y/${st.toFixed(5)},f=fwidth(s);float j=smoothstep(.012+f,.0,abs(fract(s+.5)-.5))*min(1.,.02/max(f,1e-4));vec3 z=texture2D(uNoise,vec2(vRl.y/1.9,vW.y/1.3)).rgb;diffuseColor.rgb*=(1.-.6*j)*(.80+.34*z.g);}` });
// ---- mountain rock on phones: one real normal read close to the road plus a second, five times larger, for the big faces
export const rock = S => `if(cd<260.){vec2 rx=dFdx(ur)/${S},ry=dFdy(ur)/${S};vec2 a=textureGrad(uRockN,ur/${S},rx,ry).rg*2.-1.,b=textureGrad(uRockN,ur/${S}/5.3,rx/5.3,ry/5.3).rg*2.-1.;gBr=(a*1.1+b*1.0)*(1.-gFl)*(1.-smoothstep(120.,260.,cd));}`;
export const rockN = `{vec3 tg=mix(vec3(1.,0.,0.),vec3(0.,0.,1.),step(.5,bx));nw=normalize(nw*mix(vec3(1.25,1.,1.25),vec3(1.),gFl)+tg*gBr.x+vec3(0.,gBr.y,0.));}`;

// ---- cars ------------------------------------------------------------------
const TREAD = .92, SIDE = .72; // roughness that marks tyre rubber (see param.js)
Promise.resolve().then(() => ON.geo.push((id, L, sp) => { // (after the wheels are made) half width of the tyre, for the tread pattern
  const g = L[0].wheel; if (!g) return; const p = g.attributes.position, m = g.attributes.aMR; let w = 0; for (let i = 0; i < p.count; i++) if (Math.abs(m.getX(i) - TREAD) < .004) w = Math.max(w, Math.abs(p.getX(i))); sp.bw = w || .15;
}));
ON.car.push((m) => { const sp = m.geo.sp; m.bmW = m.mats[5].userData.bw = new THREE.Vector4(1, sp.R, sp.bw || .15, 1); });
ON.carFrame.push((race, e) => { if (e.model?.bmW) e.model.bmW.w = Math.max(0, 1 - Math.abs(e.v || 0) / 14); }); // wheel lettering blurs away as it spins
const FLAT = new THREE.Vector4(0, 1, 1, 1);
const PARS = `varying vec3 vBp;varying vec3 vBn;uniform sampler2D uBt;uniform vec4 uBw;vec3 bmG=vec3(0.);float bmF=0.;
float bmH(vec2 p){return fract(sin(dot(p,vec2(12.9898,78.233)))*43758.5453);}
vec3 bmN(vec3 N,vec3 G,float fd){vec3 sx=dFdx(-vViewPosition),sy=dFdy(-vViewPosition),a=cross(sy,N),b=cross(N,sx);float dt=dot(sx,a)*fd;vec3 g=sign(dt)*(dot(G,dFdx(vBp))*a+dot(G,dFdy(vBp))*b);vec3 r=abs(dt)*N-g;float l=dot(r,r);return l>1e-16?r/sqrt(l):N;}`;
// flat coordinates on the side of the car that faces most this way
const FACE = `vec3 ba=abs(vBn);bool by=ba.y>.62,bx_=!by&&ba.x>ba.z;vec2 bu=by?vBp.xz:bx_?vBp.zy:vBp.xy;float bf=length(fwidth(vBp));`;
const PAINT = `{${FACE}if(bf<.012){vec2 g=(textureGrad(uBt,bu/.42,by?dFdx(vBp.xz)/.42:bx_?dFdx(vBp.zy)/.42:dFdx(vBp.xy)/.42,by?dFdy(vBp.xz)/.42:bx_?dFdy(vBp.zy)/.42:dFdy(vBp.xy)/.42).rg*2.-1.)*.014*smoothstep(.012,.004,bf);bmG=by?vec3(g.x,0.,g.y):bx_?vec3(0.,g.y,g.x):vec3(g,0.);
  bmF=(bmH(floor(bu*340.))-.5)*2.*smoothstep(.0032,.0011,bf);}}`;
const TRIM = `{${FACE}float dk=smoothstep(.07,.035,max(diffuseColor.r,max(diffuseColor.g,diffuseColor.b)));
  if(uBw.x>.5){if(abs(vMR.x-${TREAD})<.006||abs(vMR.x-${SIDE})<.006){float r=length(vBp.yz),th=atan(vBp.y,vBp.z),al=th*uBw.y;vec2 rd=vBp.yz/max(r,.01);
      if(ba.x<.55){float x=vBp.x/uBw.z,ax=abs(x),k=smoothstep(.030,.008,bf);float g1=(ax-.18)/.05,g2=(ax-.58)/.05;float gr=max(exp(-g1*g1),exp(-g2*g2));float ph=(al+ax*.055)*18.;float sq=abs(fract(ph)-.5)*2.;float sp=smoothstep(.72,.9,sq)*step(.24,ax)*k*uBw.w;
        diffuseColor.rgb=mix(diffuseColor.rgb*1.15,vec3(.002),max(gr*smoothstep(.05,.02,bf),sp));bmG=vec3(sign(x)*(g1*exp(-g1*g1)+g2*exp(-g2*g2))*-1.1*k,0.,0.);}
      else{float q=(r/uBw.y-.70)/.30,k=smoothstep(.016,.005,bf);float rg=sin(q*46.)*smoothstep(.02,.08,q)*smoothstep(.34,.28,q)+cos((q-.90)*70.)*smoothstep(.80,.84,q);bmG=vec3(0.,rd)*rg*.40*k;diffuseColor.rgb*=1.08;
        float seg=fract(th/6.2832*2.+.03);float ch=seg*44.;vec2 lc=vec2(fract(ch)*4.,(q-.44)/.26*5.);float on=step(ch,13.)*step(0.,lc.y)*step(lc.y,5.)*step(lc.x,3.);vec2 id=floor(lc);float bit=max(step(.42,bmH(id+floor(ch)*7.13)),step(id.x,.5));float lt=on*bit*uBw.w*smoothstep(.010,.004,bf);diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.16),lt*.75);
        float rib=sin(th*150.)*smoothstep(.74,.78,q)*smoothstep(.98,.92,q);bmG+=vec3(0.,-rd.y,rd.x)*rib*.5*k*uBw.w;}}}
  else if(dk>.01&&vMR.y<.5){
    if(vMR.x>.40&&vMR.x<.56){vec2 t=bu/.008;float k=dk*smoothstep(.006,.002,bf);vec2 c=floor(t),f=fract(t)-.5;float wp=step(2.,mod(c.x+c.y,4.));vec2 g=wp>.5?vec2(f.x*1.2,f.y*.15):vec2(f.x*.15,f.y*1.2);g*=.40*k;bmG=by?vec3(g.x,0.,g.y):bx_?vec3(0.,g.y,g.x):vec3(g,0.);diffuseColor.rgb+=k*(wp*.014-.003)*(1.-1.6*dot(f,f));roughnessFactor=mix(roughnessFactor,.34,k*.7);}
    else if(vMR.x>=.56&&ba.z>.45&&vBp.y<.95){vec2 t=vBp.xy/vec2(.034,.022);float k=dk*smoothstep(.016,.006,bf);t.x+=.5*mod(floor(t.y),2.);vec2 f=fract(t)-.5;float m=max(abs(f.x)*1.1,abs(f.y)+abs(f.x)*.35),wi=smoothstep(.36,.42,m);diffuseColor.rgb=mix(diffuseColor.rgb,mix(vec3(.0005),vec3(.030),wi),k);roughnessFactor=mix(roughnessFactor,mix(1.,.42,wi),k);bmG=vec3(f*wi*k*.7,0.);}
    else{float k=dk*smoothstep(.006,.002,bf);roughnessFactor=clamp(roughnessFactor+(bmH(floor(bu*420.))-.5)*.25*k,.05,1.);}}
}`;
ON.shade.push((sh, key, mat) => {
  if (key === 'glass') return; const paint = key.startsWith('paint'), after = (t, inc, add) => t.replace(`#include <${inc}>`, `#include <${inc}>\n${add}`), before = (t, inc, add) => t.replace(`#include <${inc}>`, `${add}\n#include <${inc}>`);
  sh.uniforms.uBt = { value: bumpTex() }; sh.uniforms.uBw = { value: mat.userData.bw || FLAT };
  sh.vertexShader = after(after(sh.vertexShader, 'common', 'varying vec3 vBp;varying vec3 vBn;'), 'begin_vertex', 'vBp=position;vBn=normal;');
  let f = after(sh.fragmentShader, 'common', PARS);
  f = before(f, 'normal_fragment_begin', paint ? PAINT : TRIM);
  f = after(f, 'normal_fragment_maps', paint ? (key === 'paintfalse' ? 'normal=bmN(normal,bmG,faceDirection);' : '') : 'if(dot(bmG,bmG)>1e-7)normal=bmN(normal,bmG,faceDirection);');
  if (key === 'painttrue') f = after(f, 'clearcoat_normal_fragment_maps', 'clearcoatNormal=bmN(clearcoatNormal,bmG*.8,faceDirection);');
  // rubber never sparkles: edge smoothing stretches values across the thin tread grooves
  if (!paint) { f = before(f, 'lights_fragment_begin', 'bool rub=uBw.x>.5&&vMR.x>.68;if(rub)material.diffuseColor=clamp(material.diffuseColor,vec3(0.),vec3(.075));'); f = after(f, 'lights_fragment_end', 'if(rub){reflectedLight.directSpecular=min(reflectedLight.directSpecular*.35,vec3(.05));reflectedLight.indirectSpecular=min(reflectedLight.indirectSpecular*.45,vec3(.035));}'); }
  // last guard: a broken pixel must never light up
  f = before(f, 'opaque_fragment', '{float s=dot(outgoingLight,vec3(1.));if(!(s<90.)||s<0.)outgoingLight=vec3(.02);' + (paint ? '' : 'if(rub)outgoingLight=min(outgoingLight,vec3(.16));') + '}');
  if (paint) f = before(f, 'lights_fragment_end', '{float g=1.+bmF*.30;reflectedLight.directSpecular*=g+max(bmF,0.)*.5;reflectedLight.indirectSpecular*=1.+bmF*.16;reflectedLight.directDiffuse*=1.+bmF*.12;}');
  sh.fragmentShader = f;
});
