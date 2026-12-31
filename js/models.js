// Loads the scanned rocks and the car models (glTF, meshopt-compressed).
import { THREE } from './core.js';
import { GLTFLoader } from '../lib/GLTFLoader.js';
import { MeshoptDecoder } from '../lib/meshopt_decoder.module.js';
const L = new GLTFLoader(); L.setMeshoptDecoder(MeshoptDecoder); const cache = new Map();
// All downloads go through the loader in tools/boot.js (part of index.html): stamped per file, counted, and retried on weak connections.
const LD = globalThis.SB_LOAD, stamp = u => u + '?v=' + (globalThis.SB_VERSION || 'dev');
export async function load(url) { if (LD) return LD.take(url); let e; for (let i = 0; i < 4; i++) { try { const q = await fetch(stamp(url)); if (q.ok) return new Uint8Array(await q.arrayBuffer()); e = new Error(url + ' ' + q.status); if (q.status === 404) break; } catch (x) { e = x; } await new Promise(f => setTimeout(f, 500 * 2 ** i)); } throw e; }
export const gltf = url => { if (!cache.has(url)) { const p = load(url).then(b => L.parseAsync(b.buffer, '')).then(g => { g.scene.updateMatrixWorld(true); return g; }); p.catch(() => cache.delete(url)); cache.set(url, p); } return cache.get(url); };
// geometry as plain floats, with the node transform applied
export function flat(mesh, extra) {
  const s = mesh.geometry, g = new THREE.BufferGeometry(), M = extra ? extra.clone().multiply(mesh.matrixWorld) : mesh.matrixWorld;
  for (const k of ['position', 'normal', 'uv', 'color']) { const a = s.attributes[k]; if (!a) continue; const o = new Float32Array(a.count * a.itemSize); for (let i = 0; i < a.count; i++) for (let c = 0; c < a.itemSize; c++) o[i * a.itemSize + c] = a.getComponent(i, c); g.setAttribute(k, new THREE.BufferAttribute(o, a.itemSize)); }
  if (s.index) g.setIndex(new THREE.BufferAttribute(s.index.array.slice(), 1)); g.applyMatrix4(M); return g;
}
