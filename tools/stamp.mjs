// Run `node tools/stamp.mjs` after changing any file in js/, lib/, css/ or assets/.
// It writes one version number into index.html so browsers and hosts can never mix old and new files.
import { readFileSync, writeFileSync, readdirSync, statSync } from 'node:fs'; import { createHash } from 'node:crypto'; import { gzipSync } from 'node:zlib';
const files = d => readdirSync(d).sort().flatMap(f => statSync(d + '/' + f).isDirectory() ? files(d + '/' + f) : [d + '/' + f]);
const h = createHash('sha1'); for (const f of ['js', 'lib', 'css', 'fonts'].flatMap(files)) h.update(f).update(readFileSync(f)); const v = h.digest('hex').slice(0, 10);
const imports = { three: './lib/three.module.min.js?v=' + v }; for (const f of [...files('js'), ...files('lib')]) if (f.endsWith('.js')) imports['./' + f] = './' + f + '?v=' + v;
let s = readFileSync('index.html', 'utf8');
s = s.replace(/<script type="importmap">[\s\S]*?<\/script>/, '<script type="importmap">' + JSON.stringify({ imports }) + '</script>').replace(/<script>globalThis\.SB_VERSION=[^<]*<\/script>\n?/, '').replace('<script type="importmap">', '<script>globalThis.SB_VERSION="' + v + '"</script>\n<script type="importmap">').replace(/css\/style\.css(\?v=\w+)?/, 'css/style.css?v=' + v).replace(/src="js\/main\.js(\?v=\w+)?"/, 'src="js/main.js?v=' + v + '"');
// size and own version of every asset: a file that did not change stays in the player's cache after an update
const F = {}; for (const f of files('assets')) { const b = readFileSync(f); F[f] = [b.length, createHash('sha1').update(b).digest('hex').slice(0, 7)]; }
const js = files('js').concat(['lib/three.module.min.js', 'lib/three.core.min.js', 'lib/GLTFLoader.js', 'lib/meshopt_decoder.module.js', 'lib/BufferGeometryUtils.js', 'lib/fflate.js']), code = js.concat('css/style.css').reduce((a, f) => a + gzipSync(readFileSync(f)).length, 0);
const boot = readFileSync('tools/boot.js', 'utf8').replace(/^\s*\/\/.*$/gm, '').replace(/^\s+/gm, '').trim();
s = s.replace(/<script id="boot">[\s\S]*?<\/script>/, () => '<script id="boot">globalThis.SB_CODE=' + code + ';globalThis.SB_FILES=' + JSON.stringify(F) + ';\n' + boot + '</script>');
s = s.replace(/<link rel="modulepreload"[^>]*>\n?/g, '').replace('</head>', js.map(f => '<link rel="modulepreload" href="' + f + '?v=' + v + '">\n').join('') + '</head>');
writeFileSync('index.html', s); console.log('version', v);
