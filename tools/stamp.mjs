// Run `node tools/stamp.mjs` after changing any file in js/, lib/, css/ or assets/.
// It writes one version number into index.html so browsers and hosts can never mix old and new files.
import { readFileSync, writeFileSync, readdirSync, statSync } from 'node:fs'; import { createHash } from 'node:crypto';
const files = d => readdirSync(d).sort().flatMap(f => statSync(d + '/' + f).isDirectory() ? files(d + '/' + f) : [d + '/' + f]);
const h = createHash('sha1'); for (const f of ['js', 'lib', 'css', 'assets', 'fonts'].flatMap(files)) h.update(f).update(readFileSync(f)); const v = h.digest('hex').slice(0, 10);
const imports = { three: './lib/three.module.min.js?v=' + v }; for (const f of [...files('js'), ...files('lib')]) if (f.endsWith('.js')) imports['./' + f] = './' + f + '?v=' + v;
let s = readFileSync('index.html', 'utf8');
s = s.replace(/<script type="importmap">[\s\S]*?<\/script>/, '<script type="importmap">' + JSON.stringify({ imports }) + '</script>').replace(/<script>globalThis\.SB_VERSION=[^<]*<\/script>\n?/, '').replace('<script type="importmap">', '<script>globalThis.SB_VERSION="' + v + '"</script>\n<script type="importmap">').replace(/css\/style\.css(\?v=\w+)?/, 'css/style.css?v=' + v).replace(/src="js\/main\.js(\?v=\w+)?"/, 'src="js/main.js?v=' + v + '"');
writeFileSync('index.html', s); console.log('version', v);
