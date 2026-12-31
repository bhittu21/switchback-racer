// Loading screen and downloads. tools/stamp.mjs copies this file into index.html, so it runs before any other file arrives.
// It starts every download the menu needs at once, counts the bytes, and shows how many seconds are left.
(() => {
  const F = globalThis.SB_FILES || {}, $ = i => document.getElementById(i), now = () => performance.now(), M = new Map(), wait = ms => new Promise(f => setTimeout(f, ms));
  const ls = { get(k, d) { try { const v = localStorage.getItem('switchback.' + k); return v === null ? d : JSON.parse(v); } catch { return d; } }, set(k, v) { try { localStorage.setItem('switchback.' + k, JSON.stringify(v)); } catch { } } };
  const url = p => p + '?v=' + (F[p]?.[1] || globalThis.SB_VERSION || 'dev');
  { // same layout rule as the game (phones held upright are turned), so the loading screen never jumps
    const a = $('app'), iw = innerWidth, ih = innerHeight, t = matchMedia('(pointer:coarse)').matches || (navigator.maxTouchPoints > 1 && /Mobi|Android|iPad|iPhone/i.test(navigator.userAgent)), rot = t && ih > iw, W = rot ? ih : iw, H = rot ? iw : ih;
    a.style.width = W + 'px'; a.style.height = H + 'px'; if (rot) a.style.transform = `translateX(${iw}px) rotate(90deg)`; a.dataset.rot = rot ? 1 : ''; a.classList.toggle('short', H < 560); a.classList.toggle('narrow', W < 640); a.classList.toggle('slim', W < 720); a.classList.toggle('touch', t);
  }
  // ---- downloads: one copy of each file, counted while it arrives, tried again when a weak connection drops or stalls
  let bytes = 0;
  async function run(p, e, low) {
    let err; for (let i = 0; i < 6; i++) {
      const ac = new AbortController(); let T; const alive = () => { clearTimeout(T); T = setTimeout(() => ac.abort(), 20000); };
      try {
        alive(); const q = await fetch(url(p), { signal: ac.signal, priority: low ? 'low' : 'high' }); if (!q.ok) { err = new Error(p + ' ' + q.status); if (q.status === 404) i = 9; throw err; }
        let out; if (q.body?.getReader) { const R = q.body.getReader(), L = []; let n = 0; for (; ;) { const { done, value } = await R.read(); if (done) break; alive(); L.push(value); n += value.length; bytes += value.length; e.got = n; } out = new Uint8Array(n); n = 0; for (const c of L) { out.set(c, n); n += c.length; } } else out = new Uint8Array(await q.arrayBuffer());
        clearTimeout(T); e.got = out.length; e.done = 1; return out;
      } catch (x) { clearTimeout(T); err = x; e.got = 0; if (navigator.onLine === false) await Promise.race([new Promise(f => addEventListener('online', f, { once: true })), wait(60000)]); else if (i < 5) await wait(Math.min(500 * 2 ** i, 5000)); }
    } e.bad = 1; throw err;
  }
  // A queue instead of everything at once: few files share the line, the most wanted go first, and a file that somebody is waiting for jumps ahead.
  // order: 0 wanted right now, 1 the menu, 2 the other cars, 3 sharp pictures, 4 traffic, cabins, sounds, 5 the second map
  const line = []; let act = 0, held = 0, ready = 0; // until the menu is open, its program has the line almost to itself
  function pump() { for (; ;) { let b = -1; for (let i = 0; i < line.length; i++) if (!(held && line[i].pr > 1) && (b < 0 || line[i].pr < line[b].pr)) b = i; if (b < 0 || act >= (!ready ? 2 : line[b].pr < 1 ? 9 : 6)) return; const e = line.splice(b, 1)[0]; act++; run(e.path, e, e.pr > 0).then(e.ok, e.no).finally(() => { act--; pump(); }); } }
  const get = (p, pr = 1) => { let e = M.get(p); if (e?.p) { if (pr < e.pr) { e.pr = pr; pump(); } return e.p; } M.set(p, e = { path: p, pr, got: 0, done: e?.done || 0 }); e.p = new Promise((f, r) => { e.ok = f; e.no = r; }); e.p.catch(() => { e.p = null; }); line.push(e); pump(); return e.p; };
  const take = async p => { const b = await get(p, 0); const e = M.get(p); if (e) e.p = null; return b; }; // handed over once, then forgotten
  // ---- what each part of the game needs
  const Q = n => 'assets/q/' + n + '.bin', S = n => 'assets/s/' + n + '.bin', A = n => 'assets/' + n;
  const TK = ['sedan', 'hatch', 'suv', 'wagon', 'pickup', 'van', 'bus', 'truck'];
  const lists = {
    map: m => [A(m + '.json'), A(m + '-h.bin'), A(m + '-f.bin'), A(m + '-m.bin'), ...(m === 'ember' ? ['cliff', 'cliff_n', 'soil', 'soil_n'] : ['rock', 'rock_n', 'grass', 'grass_n', 'mead', 'trees2', 'trees2_n']).map(Q), ...(m === 'ember' ? [S('sand')] : []), ...['scree', 'road', 'road_n', 'bush', 'bush_n'].map(Q), ...['conc', 'snow', 'tuft'].map(S), A('noise.bin'), A('water_n.bin'), A('cloud3d.bin'), A(`m/rock_${m === 'ember' ? 'e' : 's'}.glb`)],
    cars: ids => ids.map(c => A(`m/${c}.glb`)), traffic: () => TK.map(k => A(`m/t_${k}.glb`)), sounds: () => Object.keys(F).filter(f => f.startsWith('assets/a/')), cabin: c => [A(`m/cock_${c === 'kestrel' ? 'k' : 'g'}.glb`), A('leather_n.bin')]
  };
  // ---- speed and seconds left. Speed = what really arrived during the last seconds; the clock steps once per second.
  let code = 0, codeAll = globalThis.SB_CODE || 0, speed = 0, st = null, pop = null, dry = 0; const H = [];
  const size = p => F[p]?.[0] || 0, count = L => { let a = 0, g = 0; for (const p of L) { const s = size(p), e = M.get(p); a += s; g += e ? e.done ? s : Math.min(e.got, s) : 0; } return [g, a]; };
  function measure() {
    const t = now(), B = bytes; H.push([t, B]); while (H.length > 2 && t - H[0][0] > 5000) H.shift(); const dt = (t - H[0][0]) / 1000, dg = B - H[0][1];
    if (dt >= 1.4 && dg > 0 && act) { const v = dg / dt; speed = speed ? speed * .5 + v * .5 : v; } dry = act && H.length > 12 && B === H[H.length - 12][1] ? 1 : 0; if (!act) H.length = 0;
  }
  // one step per second: normally exactly one less; when the line got faster or slower the number follows in small steps
  const clock = (o, left) => { const h = o.h ||= [], t = now(); h.push([t, left]); while (h.length > 2 && t - h[0][0] > 6000) h.shift(); const span = (t - h[0][0]) / 1000, own = (h[0][1] - left) / span, est = span > 1.8 && own > speed * .25 ? left / own : speed ? left / speed : null; // how fast these very files come; others may share the line
    if (est === null) return null; if (o.v == null) o.v = est; else { o.v = Math.max(o.v - (now() - o.at) / 1000, 0); const g = est - o.v; o.v += Math.abs(g) > Math.max(4, o.v * .4) ? g * .6 : g * .2; } o.at = now(); return Math.max(1, Math.round(o.v)); };
  const mb = x => (x / 1e6).toFixed(1), say = n => n >= 60 ? [`${n / 60 | 0}:${String(n % 60).padStart(2, '0')}`, 'minutes left'] : [String(n), n === 1 ? 'second left' : 'seconds left'];
  const rate = () => speed < 95e4 ? `${Math.max(10, Math.round(speed / 1e4) * 10)} KB per second` : `${mb(speed)} MB per second`;
  const put = (id, t) => { const e = $(id); if (e.textContent !== t) e.textContent = t; }, state = () => navigator.onLine === false ? 'You are offline. Waiting for the connection…' : dry ? 'Your connection has stopped. Waiting for it…' : '';
  let beat = 0, lastS = 0; const run4 = () => { beat ||= setInterval(() => { measure(); const t = now(), sec = t - lastS > 990; if (sec) lastS = t - lastS > 1400 ? t : lastS + 1000; if (st) step(sec); if (pop) popStep(sec); if (!st && !pop && !act) { clearInterval(beat); beat = 0; } }, 250); };
  // the full screen, before a race
  function stage(o) { const L = $('load'); L.classList.remove('off'); L.classList.add('on'); clearTimeout(hide); st = { files: [], kind: 'race', f: 0, ...o }; st.files.forEach(f => { const e = M.get(f); if (e?.p && e.pr > 0) { e.pr = 0; } }); pump(); show(1); paint(); run4(); step(1); }
  function step(sec) {
    if (st.fail) return; const [g, a] = count(st.files), wait = g < a && st.kind !== 'menu', x = state(); if (sec || st.was !== wait) { const n = wait ? clock(st, a - g) : null, [N, U] = n ? say(n) : ['', wait ? 'Measuring your speed…' : st.kind === 'menu' ? 'Opening the menu…' : 'Getting the track ready…']; put('etaN', x && wait ? '' : N); put('etaU', x && wait ? x : U); } st.was = wait;
    put('lmb', wait ? `${mb(g)} of ${mb(a)} MB` + (speed && !state() ? ` at ${rate()}` : '') : ''); const f = st.kind === 'menu' ? Math.min(code / (codeAll || 1), 1) : a ? g / a : 1; st.f = Math.max(st.f, f); $('lbar').style.transform = `scaleX(${st.f.toFixed(4)})`; $('load').classList.toggle('build', !wait);
  }
  // the pop-up over the menu, for everything else
  function popup(files) { ready = 1; H.length = 0; speed = 0; pump(); pop = { files, f: 0, t: now(), big: !ls.get('small', 0) }; run4(); }
  function popStep(sec) {
    const P = $('dl'), [g, a] = count(pop.files), left = a - g; if (left <= 0) { if (!pop.end) { pop.end = now(); put('dlN', ''); put('dlU', 'Everything is ready'); put('dlM', `${mb(a)} MB downloaded`); put('dlP', '100%'); $('dlB').style.transform = 'scaleX(1)'; P.classList.add('full'); ls.set('been', 1); } else if (now() - pop.end > 1500) { pop = null; P.classList.remove('on'); } return; }
    if (!P.classList.contains('on')) { if (now() - pop.t < (ls.get('been', 0) ? 5000 : 700) || (speed && left / speed < 1.5)) return; P.classList.add('on'); paint(); sec = 1; } P.classList.toggle('mini', !pop.big);
    if (sec) { const n = clock(pop, left), x = state(), [N, U] = n ? say(n) : ['', 'Measuring your speed…']; put('dlN', x ? '' : N); put('dlU', x || U); }
    pop.f = Math.max(pop.f, g / a); put('dlM', `${mb(g)} of ${mb(a)} MB` + (speed && !state() ? ` at ${rate()}` : '')); put('dlP', Math.floor(pop.f * 100) + '%'); $('dlB').style.transform = `scaleX(${pop.f.toFixed(4)})`;
  }
  function paint() { if (paint.on) return; const b = $('dlH'); if (!b) return; paint.on = 1; b.onclick = () => { if (pop) { pop.big = false; popStep(1); } }; $('dl').onclick = e => { if (pop && !pop.big && e.target !== b) { pop.big = true; popStep(1); } }; }
  let hide = 0;
  function done(keep) { if (!st) return; st = null; $('lbar').style.transform = 'scaleX(1)'; $('load').classList.add('off'); hide = setTimeout(() => { $('load').classList.remove('on'); }, 600); if (!keep) show(0); }
  function fail(m) { if (!st) stage({ kind: 'x' }); st.fail = 1; pop = null; $('dl')?.classList.remove('on'); $('load').classList.remove('off'); $('load').classList.add('on', 'bad'); $('etaN').textContent = ''; $('etaU').textContent = m; $('lmb').textContent = ''; }
  // ---- moving pictures from the game, one at a time; the next is fetched only while the current one is on screen
  const N = 7; let idx = ls.get('been', 0) ? Math.random() * N | 0 : 0, pT = 0, on = 0;
  async function shot() { const im = new Image(), k = idx++ % N; im.alt = ''; im.className = 'k' + k % 3; im.decoding = 'async'; im.fetchPriority = 'high'; im.src = url(`assets/load/${k + 1}.webp`); try { await im.decode(); } catch { pT = on ? setTimeout(shot, 4000) : 0; return; } if (!on) return; on = 2; const B = $('shots'); B.append(im); void im.offsetWidth; im.classList.add('in'); const old = [...B.children].slice(0, -1); setTimeout(() => old.forEach(o => o.remove()), 1000); pT = setTimeout(shot, 4200); }
  let tT = 0; const tips = matchMedia('(pointer:coarse)').matches ? ['Keep steering into a fast corner and the car drifts by itself. Drifting refills nitro.', 'Pass close to traffic for a near-miss nitro bonus.', 'Hit a rival with nitro on to knock them out.', 'Hit the yellow ramps flat out. Air time fills nitro too.', 'In rain the road shines, and grip drops a little.', 'Tap Cam to change the view. The driver’s seat is two taps away.'] : ['Hold a steering key and tap Space to slide. Drifting refills nitro.', 'Pass close to traffic for a near-miss nitro bonus.', 'Hit a rival with nitro on to knock them out.', 'Hit the yellow ramps flat out. Air time fills nitro too.', 'In rain the road shines, and grip drops a little.', 'Press C to change camera, or V for the TV view.'];
  let ti = Math.random() * 6 | 0; const tip = () => { $('tip').textContent = tips[ti++ % 6]; tT = setTimeout(tip, 5200); };
  function show(v) { $('shots').classList.toggle('on', !!v); if (v && on) return; clearTimeout(pT); clearTimeout(tT); on = v ? 1 : 0; if (v) { shot(); tip(); } else setTimeout(() => { if (!on) $('shots').replaceChildren(); }, 600); }
  try { new PerformanceObserver(L => { for (const e of L.getEntries()) if (/\/(js|lib)\/[^?]+\.js/.test(e.name) || /\/css\//.test(e.name)) code += e.encodedBodySize || 0; }).observe({ type: 'resource', buffered: true }); } catch { }
  globalThis.SB_LOAD = { get, take, stage, done, fail, lists, url, popup, slides: show, F, get frac() { if (!st) return 0; const [g, a] = count(st.files); return a ? g / a : 1; }, codeDone() { code = codeAll; }, has: p => !!(M.get(p)?.p || M.get(p)?.done), have: p => !!M.get(p)?.done, pct: p => { const [g, a] = count([p]); return a ? g / a : 1; }, left: L => { const [g, a] = count(L); return speed ? (a - g) / speed : a > g ? 99 : 0; }, hold(v) { held = v; pump(); }, get speed() { return speed; }, get busy() { return act > 0; } };
  const car = ls.get('car', 'kestrel'), files = [...lists.cars([F[A(`m/${car}.glb`)] ? car : 'kestrel']), ...lists.map('serpent')];
  stage({ kind: 'menu' }); for (const p of files) get(p, 1);
})();
