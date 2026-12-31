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
  async function run(p, e, low) {
    let err; for (let i = 0; i < 6; i++) {
      const ac = new AbortController(); let T; const alive = () => { clearTimeout(T); T = setTimeout(() => ac.abort(), 20000); };
      try {
        alive(); const q = await fetch(url(p), { signal: ac.signal, priority: low ? 'low' : 'auto' }); if (!q.ok) { err = new Error(p + ' ' + q.status); if (q.status === 404) i = 9; throw err; }
        let out; if (q.body?.getReader) { const R = q.body.getReader(), L = []; let n = 0; for (; ;) { const { done, value } = await R.read(); if (done) break; alive(); L.push(value); n += value.length; e.got = n; } out = new Uint8Array(n); n = 0; for (const c of L) { out.set(c, n); n += c.length; } } else out = new Uint8Array(await q.arrayBuffer());
        clearTimeout(T); e.got = out.length; e.done = 1; return out;
      } catch (x) { clearTimeout(T); err = x; e.got = 0; if (navigator.onLine === false) await Promise.race([new Promise(f => addEventListener('online', f, { once: true })), wait(60000)]); else if (i < 5) await wait(Math.min(500 * 2 ** i, 5000)); }
    } e.bad = 1; throw err;
  }
  const get = (p, low) => { let e = M.get(p); if (!e || !e.p) { M.set(p, e = { got: 0, size: F[p]?.[0] || 0, done: e?.done || 0 }); e.p = run(p, e, low); e.p.catch(() => { e.p = null; }); } return e.p; };
  const take = async p => { const b = await get(p); const e = M.get(p); if (e) e.p = null; return b; }; // handed over once, then forgotten
  // ---- what each part of the game needs
  const Q = n => 'assets/q/' + n + '.bin', S = n => 'assets/s/' + n + '.bin', A = n => 'assets/' + n;
  const TK = ['sedan', 'hatch', 'suv', 'wagon', 'pickup', 'van', 'bus', 'truck'];
  const lists = {
    map: m => [A(m + '.json'), A(m + '-h.bin'), A(m + '-f.bin'), A(m + '-m.bin'), ...(m === 'ember' ? ['cliff', 'cliff_n', 'soil', 'soil_n'] : ['rock', 'rock_n', 'grass', 'grass_n', 'mead', 'trees2', 'trees2_n']).map(Q), ...(m === 'ember' ? [S('sand')] : []), ...['scree', 'road', 'road_n', 'bush', 'bush_n'].map(Q), ...['conc', 'snow', 'tuft'].map(S), A('noise.bin'), A('water_n.bin'), A('cloud3d.bin'), A(`m/rock_${m === 'ember' ? 'e' : 's'}.glb`)],
    cars: ids => ids.map(c => A(`m/${c}.glb`)), traffic: () => TK.map(k => A(`m/t_${k}.glb`)), cabin: c => [A(`m/cock_${c === 'kestrel' ? 'k' : 'g'}.glb`), A('leather_n.bin')]
  };
  // ---- seconds left
  let st = null, code = 0, codeAll = globalThis.SB_CODE || 0, speed = 0, tick = 0;
  const count = L => { let a = 0, g = 0; for (const p of L) { const s = F[p]?.[0] || 0, e = M.get(p); a += s; g += e ? e.done ? s : Math.min(e.got, s) : 0; } return [g, a]; };
  function stage(o) { // { files, kind, code }
    const L = $('load'); L.classList.remove('off'); L.classList.add('on'); clearTimeout(hide); const c = navigator.connection; if (!speed && c?.downlink) speed = c.downlink * 1e6 / 8 * .7;
    st = { files: [], kind: 'race', msg: '', ...o, t0: now(), h: [], shown: null, at: now(), ready: 0, lastTxt: '' }; st.prep = ls.get('prep.' + st.kind, st.kind === 'menu' ? 5 : 3.5); $('first').hidden = !(st.kind === 'menu' && !ls.get('been', 0)); show(1); clearInterval(tick); tick = setInterval(step, 120); step();
  }
  function step() {
    if (!st || st.fail) return; let [g, a] = count(st.files); if (st.code) { a += codeAll; g += Math.min(code, codeAll); } const t = now(), H = st.h; H.push([t, g]); while (H.length > 2 && t - H[0][0] > 4000) H.shift();
    const dt = (t - H[0][0]) / 1000, dg = g - H[0][1]; if (dt > .7 && dg > 60000 && g < a) { const v = dg / dt; speed = st.meas ? speed * .8 + v * .2 : v; st.meas = 1; }
    if (g >= a && !st.ready) st.ready = t; const prep = st.ready ? st.prep - (t - st.ready) / 1000 : st.prep, est = speed ? (a - g) / speed + Math.max(prep, 0) : null;
    if (est !== null) { const d = (t - st.at) / 1000; if (st.shown === null) st.shown = est; else { st.shown -= d; const gap = est - st.shown; if (gap > Math.max(3, st.shown * .25)) st.shown = est; else st.shown += gap * Math.min(1, d * .6); } } st.at = t;
    const s = st.shown === null ? null : Math.ceil(st.shown), slow = st.ready && prep <= .4; let n = '', u;
    if (st.msg) u = st.msg; else if (g < a && navigator.onLine === false) u = 'You are offline. Waiting for the connection…'; else if (s === null) u = 'Checking your connection…'; else if (slow || s < 1) u = 'Almost there…'; else if (s >= 100) { n = Math.ceil(s / 60) + ''; u = 'minutes left'; } else { n = s + ''; u = s === 1 ? 'second left' : 'seconds left'; }
    const k = n + u; if (k !== st.lastTxt) { st.lastTxt = k; $('etaN').textContent = n; $('etaU').textContent = u; }
    const mb = x => (x / 1e6).toFixed(1); $('lmb').textContent = g < a ? `Downloading ${mb(g)} of ${mb(a)} MB` : st.kind === 'menu' ? 'Download done. Building the mountain' : 'Building the race';
    const f = a ? g / a : 1; st.f = Math.max(st.f || 0, f * .82 + (st.ready ? .17 * (1 - Math.exp(-(t - st.ready) / 1000 / Math.max(st.prep, 1) * 1.6)) : 0)); $('lbar').style.transform = `scaleX(${st.f.toFixed(4)})`;
  }
  let hide = 0;
  function done() { if (!st) return; if (st.ready) ls.set('prep.' + st.kind, +Math.min(25, Math.max(.5, (now() - st.ready) / 1000)).toFixed(1)); if (st.kind === 'menu') ls.set('been', 1); clearInterval(tick); st = null; $('lbar').style.transform = 'scaleX(1)'; $('load').classList.add('off'); hide = setTimeout(() => { $('load').classList.remove('on'); show(0); }, 700); }
  function fail(m) { if (!st) stage({ kind: 'x' }); st.fail = 1; clearInterval(tick); $('load').classList.remove('off'); $('load').classList.add('on', 'bad'); $('etaN').textContent = ''; $('etaU').textContent = m; $('lmb').textContent = ''; }
  // ---- moving pictures from the game, one at a time; the next is fetched only while the current one is on screen
  const N = 7; let idx = ls.get('been', 0) ? Math.random() * N | 0 : 0, pT = 0, on = 0;
  async function shot() { const im = new Image(), k = idx++ % N; im.alt = ''; im.className = 'k' + k % 3; im.decoding = 'async'; im.fetchPriority = 'high'; im.src = url(`assets/load/${k + 1}.webp`); try { await im.decode(); } catch { pT = on ? setTimeout(shot, 4000) : 0; return; } if (!on) return; on = 2; const B = $('shots'); B.append(im); void im.offsetWidth; im.classList.add('in'); const old = [...B.children].slice(0, -1); setTimeout(() => old.forEach(o => o.remove()), 1000); pT = setTimeout(shot, 4200); }
  let tT = 0; const tips = matchMedia('(pointer:coarse)').matches ? ['Keep steering into a fast corner and the car drifts by itself. Drifting refills nitro.', 'Pass close to traffic for a near-miss nitro bonus.', 'Hit a rival with nitro on to knock them out.', 'Hit the yellow ramps flat out. Air time fills nitro too.', 'In rain the road shines, and grip drops a little.', 'Tap Cam to change the view. The driver’s seat is two taps away.'] : ['Hold a steering key and tap Space to slide. Drifting refills nitro.', 'Pass close to traffic for a near-miss nitro bonus.', 'Hit a rival with nitro on to knock them out.', 'Hit the yellow ramps flat out. Air time fills nitro too.', 'In rain the road shines, and grip drops a little.', 'Press C to change camera, or V for the TV view.'];
  let ti = Math.random() * 6 | 0; const tip = () => { $('tip').textContent = tips[ti++ % 6]; tT = setTimeout(tip, 5200); };
  function show(v) { if (v && on) return; clearTimeout(pT); clearTimeout(tT); on = v ? 1 : 0; if (v) { shot(); tip(); } else $('shots').replaceChildren(); }
  try { new PerformanceObserver(L => { for (const e of L.getEntries()) if (/\/(js|lib)\/[^?]+\.js/.test(e.name) || /\/css\//.test(e.name)) code += e.encodedBodySize || 0; }).observe({ type: 'resource', buffered: true }); } catch { }
  globalThis.SB_LOAD = { get, take, stage, done, fail, lists, url, get frac() { return st?.f || 0; }, codeDone() { code = codeAll; }, has: p => !!(M.get(p)?.p || M.get(p)?.done), left: L => { const [g, a] = count(L); return speed ? (a - g) / speed : a > g ? 99 : 0; }, get speed() { return speed; }, F };
  const car = ls.get('car', 'kestrel'), files = [...lists.map('serpent'), ...lists.cars([F[A(`m/${car}.glb`)] ? car : 'kestrel'])];
  stage({ files, kind: 'menu', code: 1 }); for (const p of files) get(p, 1);
})();
