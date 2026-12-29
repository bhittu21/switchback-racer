// GPU erosion noise: water-cut gullies that follow the slope, added to the terrain normals once at load.
import { THREE } from './core.js';
export function erosionNormals(r, hTex, n, cell, half, size, { dTex = null, scale = 60, amp = 5, oct = 5, sharp = 1 }) {
  const rt = new THREE.WebGLRenderTarget(size, size, { depthBuffer: false, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter, anisotropy: 4 }), m = new THREE.ShaderMaterial({ depthTest: false, depthWrite: false, toneMapped: false, uniforms: { h: { value: hTex }, d: { value: dTex } }, vertexShader: 'varying vec2 v;void main(){v=uv;gl_Position=vec4(position.xy,0.,1.);}', fragmentShader: `precision highp float;varying vec2 v;uniform highp sampler2D h;uniform sampler2D d;
    vec2 hs(vec2 p){p=vec2(dot(p,vec2(127.1,311.7)),dot(p,vec2(269.5,183.3)));return fract(sin(p)*43758.5453)-.5;}
    float g(ivec2 p){return texelFetch(h,clamp(p,ivec2(0),ivec2(${n - 1})),0).r;}
    float hb(vec2 f){ivec2 a=ivec2(floor(f));vec2 u=fract(f);u=u*u*(3.-2.*u);return mix(mix(g(a),g(a+ivec2(1,0)),u.x),mix(g(a+ivec2(0,1)),g(a+ivec2(1,1)),u.x),u.y);}
    // stripes across the fall line, blended from jittered cells: x height, yz slope
    vec3 gully(vec2 p,vec2 across){vec2 c=floor(p),f=p-c;vec3 s=vec3(0.);float w=0.;for(int j=-1;j<=1;j++)for(int i=-1;i<=1;i++){vec2 o=vec2(float(i),float(j)),q=f-o-.5-hs(c+o)*.8;float k=exp(-dot(q,q)*2.6);float a=dot(q,across)*6.2831;s+=vec3(cos(a),-sin(a)*6.2831*across)*k;w+=k;}return s/w;}
    void main(){vec2 f=v*${n}.-.5;vec2 wp=f*${cell}.-${half}.;float e=1.;vec2 gr=vec2(hb(f+vec2(e,0.))-hb(f-vec2(e,0.)),hb(f+vec2(0.,e))-hb(f-vec2(0.,e)))/(2.*e*${cell}.);
      float sl=length(gr);float road=${dTex ? 'smoothstep(15.,44.,texture2D(d,v).r*127.5)' : '1.'};float mask=smoothstep(.16,.62,sl)*road;vec2 G=gr;float a=${amp.toFixed(2)},s=${scale.toFixed(1)},H=0.,A=0.;
      for(int o=0;o<${oct};o++){vec2 dn=G/max(length(G),.001);vec3 q=gully(wp/s+float(o)*17.3,vec2(-dn.y,dn.x));H+=q.x*a;A+=a;G+=q.yz*a/s*mask*${sharp.toFixed(2)};a*=.52;s*=.5;}
      gr=mix(gr,G,mask);vec3 N=normalize(vec3(-gr.x,1.,-gr.y));gl_FragColor=vec4(N*.5+.5,mix(.5,H/A*.5+.5,mask));}` });
  const q = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), m), sc = new THREE.Scene(); q.frustumCulled = false; sc.add(q); const p = r.getRenderTarget(); r.setRenderTarget(rt); r.render(sc, new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1)); r.setRenderTarget(p); m.dispose(); q.geometry.dispose(); return rt;
}
// Gerstner wave set: direction, length (m), height (m), steepness
export function waves(k, ember) { const L = ember ? [[.9, .3, 9, .035], [.4, -.8, 5.3, .022], [-.6, .5, 3.1, .012]] : [[.8, .6, 31, .15], [.25, .95, 19, .09], [.95, -.2, 11.5, .055], [-.5, .8, 6.7, .032], [.6, .75, 3.9, .018]]; return L.map(([x, z, l, a]) => { const n = Math.hypot(x, z), K = 6.28318 / l; return { x: x / n, z: z / n, k: K, a: a * k, w: Math.sqrt(9.81 * K) }; }); }
export const waveGLSL = W => `vec3 wave(vec2 p,float t,out vec3 n){vec3 o=vec3(0.);n=vec3(0.,1.,0.);float f,s,c;${W.map(w => `f=dot(p,vec2(${w.x.toFixed(4)},${w.z.toFixed(4)}))*${w.k.toFixed(4)}-t*${w.w.toFixed(4)};s=sin(f);c=cos(f);o+=vec3(${(w.x * w.a * .8).toFixed(4)}*c,${w.a.toFixed(4)}*s,${(w.z * w.a * .8).toFixed(4)}*c);n-=vec3(${(w.x * w.k * w.a).toFixed(5)}*c,${(w.k * w.a * .8).toFixed(5)}*s,${(w.z * w.k * w.a).toFixed(5)}*c);`).join('')}return o;}`;
