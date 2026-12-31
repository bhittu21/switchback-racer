// Online play without a game server.
//  - Net:  a named channel. Slow, dependable events go through relays; fast car state goes browser to browser (WebRTC),
//          and falls back to the relays when two networks refuse a direct link.
//  - Room: lobby, 8-seat cap, shared clock, start signal and automatic change of host.
import { CONFIG } from './config.js';
const AB = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'; // no look-alikes: 31^6 = 887 million codes
export const makeCode = () => { const o = []; while (o.length < 6) for (const b of crypto.getRandomValues(new Uint8Array(12))) if (b < 248 && o.length < 6) o.push(AB[b % 31]); return o.join(''); };
export const cleanCode = s => (s || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6);
const uid = () => [...crypto.getRandomValues(new Uint8Array(6))].map(b => b.toString(16).padStart(2, '0')).join('');
const enc = new TextEncoder(), dec = new TextDecoder(), sub = crypto.subtle;
export const sha = async s => { if (!sub) return ''; return [...new Uint8Array(await sub.digest('SHA-256', enc.encode(s)))].map(b => b.toString(16).padStart(2, '0')).join(''); };
export const isUnlimited = async s => !!s && (await sha('switchback:' + s.trim().toUpperCase())) === CONFIG.unlimitedHash;

// a phone that was asleep or changed network reconnects at once instead of waiting for its next try
const alive = new Set(), revive = l => alive.add(l), wake = () => { for (const l of alive) if (l.dead) alive.delete(l); else if (!l.up && l.ws?.readyState !== 0) { clearTimeout(l.rt); l.tries = 0; l.connect(); } };
if (typeof addEventListener === 'function') { addEventListener('online', wake); globalThis.document?.addEventListener('visibilitychange', () => document.hidden || wake()); }
// --- smallest useful MQTT 3.1.1 client (QoS 0 over WebSocket) ---
class Mqtt {
  constructor(url, topic, onmsg, onup) { Object.assign(this, { url, topic, onmsg, onup }); this.up = false; this.dead = false; this.tries = 0; revive(this); this.connect(); }
  static pkt(h, ...parts) { let n = parts.reduce((a, p) => a + p.length, 0), len = [], x = n; do { let b = x & 127; x >>= 7; if (x) b |= 128; len.push(b); } while (x); const o = new Uint8Array(1 + len.length + n); o[0] = h; o.set(len, 1); let k = 1 + len.length; for (const p of parts) { o.set(p, k); k += p.length; } return o; }
  static str(s) { const b = enc.encode(s), o = new Uint8Array(b.length + 2); o[0] = b.length >> 8; o[1] = b.length & 255; o.set(b, 2); return o; }
  connect() {
    if (this.dead) return; let ws; try { ws = new WebSocket(this.url, 'mqtt'); } catch { return; } this.ws = ws; ws.binaryType = 'arraybuffer'; let buf = new Uint8Array(0);
    ws.onopen = () => ws.send(Mqtt.pkt(0x10, Mqtt.str('MQTT'), new Uint8Array([4, 2, 0, 30]), Mqtt.str('sb' + uid())));
    ws.onmessage = e => {
      this.heard = performance.now(); const d = new Uint8Array(e.data), t = new Uint8Array(buf.length + d.length); t.set(buf); t.set(d, buf.length); buf = t;
      for (; ;) { let n = 0, m = 0, i = 1, b; if (buf.length < 2) return; do { if (i >= buf.length) return; b = buf[i++]; n |= (b & 127) << m; m += 7; } while (b & 128); if (buf.length < i + n) return; const h = buf[0] >> 4, p = buf.subarray(i, i + n);
        if (h === 2) { if (p[1] === 0) ws.send(Mqtt.pkt(0x82, new Uint8Array([0, 1]), Mqtt.str(this.topic), new Uint8Array([0]))); else ws.close(); }
        else if (h === 9) { this.up = true; this.tries = 0; this.onup?.(); clearInterval(this.ka); this.ka = setInterval(() => { if (performance.now() - this.heard > 9000) return ws.close(); if (ws.readyState === 1) ws.send(new Uint8Array([0xc0, 0])); }, 3000); }
        else if (h === 3) { const tl = p[0] * 256 + p[1]; this.onmsg(p.slice(2 + tl)); } buf = buf.slice(i + n); }
    };
    ws.onclose = () => { this.up = false; clearInterval(this.ka); if (!this.dead && this.ws === ws) this.rt = setTimeout(() => this.connect(), Math.min(1200 * ++this.tries, 12000)); }; ws.onerror = () => { };
  }
  pub(b) { if (this.up && this.ws.readyState === 1 && this.ws.bufferedAmount < 65536) this.ws.send(Mqtt.pkt(0x30, Mqtt.str(this.topic), b)); }
  close() { this.dead = true; clearInterval(this.ka); try { this.ws?.close(); } catch { } }
}

// the site's own relay; same shape as Mqtt
class SiteRelay {
  constructor(topic, onmsg, onup) { Object.assign(this, { topic, onmsg, onup }); this.tries = 0; revive(this); this.connect(); }
  connect() {
    if (this.dead) return; const u = new URL(CONFIG.relay, location.href); u.protocol = u.protocol === 'http:' ? 'ws:' : 'wss:'; u.searchParams.set('t', this.topic); u.searchParams.set('app', 'switchback'); let ws; try { ws = new WebSocket(u); } catch { return; } this.ws = ws; ws.binaryType = 'arraybuffer';
    ws.onopen = () => { this.up = true; this.tries = 0; this.onup(); clearInterval(this.ka); this.heard = performance.now(); this.ka = setInterval(() => { if (performance.now() - this.heard > 9000) return ws.close(); if (ws.readyState === 1) ws.send('k'); }, 3000); }; ws.onmessage = e => { this.heard = performance.now(); if (typeof e.data !== 'string') this.onmsg(new Uint8Array(e.data)); };
    ws.onclose = () => { this.up = false; clearInterval(this.ka); if (!this.dead && this.ws === ws) this.rt = setTimeout(() => this.connect(), Math.min(150 * ++this.tries ** 2, 10000)); }; ws.onerror = () => { };
  }
  pub(b) { if (this.up && this.ws.readyState === 1 && this.ws.bufferedAmount < 65536) this.ws.send(b); }
  close() { this.dead = true; clearInterval(this.ka); try { this.ws?.close(); } catch { } }
}
let noRoom = false;
export class Net {
  constructor(name) { this.name = name; this.id = uid(); this.h = {}; this.peers = new Map(); this.seq = 0; this.seen = new Map(); this.outq = []; this.ready = false; this.lastSlow = 0; }
  on(t, f) { this.h[t] = f; return this; }
  // resolves true once any transport is up
  async open(ms = 6000) {
    if (window.claude?.use) { // played inside Claude: use the page's own live room
      if (noRoom) return false;
      const room = await Promise.race([window.claude.use('room'), new Promise(r => setTimeout(() => r(null), ms))]).catch(() => null); if (!room) noRoom = true; if (!room || this.closed) return false;
      try { this.nr = await room.join(this.name.toLowerCase().replace(/[^a-z0-9_.-]/g, '-')); } catch { return false; } if (this.closed) { this.nr.leave(); return false; }
      this.unsub = this.nr.onPeers(c => { for (const p of [...c.joined, ...c.updated]) if (!p.sameTab) { const v = p.presence; for (const m of Array.isArray(v.q) ? v.q : []) this.take(m); if (v.s) this.take(v.s); } }, () => { this.ready = false; }); this.ready = true; return true;
    }
    if (!('WebSocket' in window)) return false; const key = await sha('topic:' + this.name); this.key = sub ? await sub.importKey('raw', await sub.digest('SHA-256', enc.encode('key:' + this.name)), 'AES-GCM', false, ['encrypt', 'decrypt']) : null; if (this.closed) return false;
    return new Promise(res => { const T = setTimeout(() => res(this.ready), ms), topic = `${CONFIG.topic}/${key.slice(0, 32) || this.name}`; const up = () => { this.ready = true; clearTimeout(T); setTimeout(() => res(true), 350); }; this.links = CONFIG.brokers.map(u => new Mqtt(u, topic, b => this.recv(b), up)); if (CONFIG.relay && key && /^http/.test(location.protocol)) this.links.push(new SiteRelay(key.slice(0, 32), b => this.recv(b), up)); });
  }
  async recv(b) { try { let t; if (this.key) t = await sub.decrypt({ name: 'AES-GCM', iv: b.slice(0, 12) }, this.key, b.slice(12)); else t = b; this.take(JSON.parse(dec.decode(t))); } catch { /* not for us */ } }
  async raw(m) { const j = JSON.stringify(m); if (m.y !== '_rtc' && j.length < 15000) for (const [id, p] of this.peers) if (p.dc?.readyState === 'open' && (!m.to || m.to === id) && p.dc.bufferedAmount < 60000) try { p.dc.send(j); } catch { } let b = enc.encode(j); if (this.key) { const iv = crypto.getRandomValues(new Uint8Array(12)), c = new Uint8Array(await sub.encrypt({ name: 'AES-GCM', iv }, this.key, b)); b = new Uint8Array(12 + c.length); b.set(iv); b.set(c, 12); } this.links?.forEach(l => l.pub(b)); }
  take(m) {
    if (!m || typeof m !== 'object' || typeof m.f !== 'string' || m.f === this.id || this.closed || (m.to && m.to !== this.id)) return; let s = this.seen.get(m.f); if (!s) this.seen.set(m.f, s = { st: 0, ev: new Set() });
    if (m.y === 's') { if (m.n <= s.st) return; s.st = m.n; } else { if (s.ev.has(m.n)) return; s.ev.add(m.n); if (s.ev.size > 400) s.ev = new Set([...s.ev].slice(-200)); }
    if (m.y === 'lobby') { if (m.n < (s.ln || 0)) return; s.ln = m.n; } // an old room message that arrives late must not restart a race
    const p = this.peers.get(m.f); if (p) { p.last = performance.now(); if (Array.isArray(m.z) && m.z.includes(this.id)) { p.df ||= p.last; p.dl = p.last; } else if (p.df && !(p.last - p.dl < 1500)) p.df = 0; } if (m.y === '_rtc') return this.signal(m.f, m.d); this.h[m.y]?.(m.d, m.f);
  }
  deaf() { const n = performance.now(), z = []; for (const [id, p] of this.peers) if (p.dc?.readyState === 'open' && n - (p.rx || 0) > 2000) z.push(id); return z.length ? z : undefined; }
  send(y, d, to) { const m = { f: this.id, n: ++this.seq, y, d, z: this.deaf() }; if (to) m.to = to; if (this.nr) { const now = performance.now(); this.outq.push([now, m]); this.outq = this.outq.filter(q => now - q[0] < 3500).slice(-14); while (JSON.stringify(this.outq).length > 2600 && this.outq.length > 1) this.outq.shift(); this.nr.presence({ q: this.outq.map(q => q[1]) }).catch(() => { }); } else this.raw(m); }
  // unreliable latest-value state
  state(d) {
    const m = { f: this.id, n: ++this.seq, y: 's', d, z: this.deaf() }; if (this.nr) return void this.nr.presence({ s: m }).catch(() => { }); const now = performance.now(); let miss = !this.peers.size, j;
    // a direct link counts only while something comes back through it; until then the relays carry the same news
    for (const p of this.peers.values()) if (p.dc?.readyState === 'open') { if (now - (p.rx || 0) > 2000 || now - (p.dl || -1e9) < 2500) miss = true; if (p.dc.bufferedAmount < 20000) p.dc.send(j ??= JSON.stringify(m)); } else miss = true;
    if (miss && this.peers.size && now - this.lastSlow > (this.peers.size > 12 ? 250 : 125)) { this.lastSlow = now; this.raw(m); }
  }
  // keep direct links to the people in the room
  link(ids) {
    for (const [id, p] of this.peers) if (!ids.includes(id)) { p.pc?.close(); this.peers.delete(id); }
    for (const id of ids) if (id !== this.id && !this.peers.has(id)) { const p = { last: performance.now() }; this.peers.set(id, p); if (!this.nr && window.RTCPeerConnection && this.peers.size <= 14 && this.id < id) this.offer(id, p); }
    this.mend ??= setInterval(() => this.repair(), 2000);
  }
  // an introduction that got lost, or a link that went quiet (phone changed from wifi to mobile data), is made again
  repair() { if (this.nr || !window.RTCPeerConnection || this.peers.size > 14) return; const n = performance.now(); for (const [id, p] of this.peers) { if (this.id > id) continue; const open = p.dc?.readyState === 'open', quiet = open && (n - (p.rx || p.ot) > 7000 || (p.df && n - p.dl < 2500 && n - p.df > 5000)) && n - p.last < 2500; if ((!open || quiet) && n - (p.ot || 0) > Math.min(8000 + 4000 * (p.re || 0), 30000)) { p.re = (p.re || 0) + 1; try { p.pc?.close(); } catch { } this.offer(id, p); } } }
  pc(id, p) { const pc = p.pc = new RTCPeerConnection({ iceServers: CONFIG.ice }); p.wait ??= []; pc.onicecandidate = e => e.candidate && this.send('_rtc', { c: e.candidate.toJSON() }, id); pc.ondatachannel = e => this.dc(p, e.channel); pc.onconnectionstatechange = () => { if (pc.connectionState === 'failed' && p.pc === pc) p.ot = -1e5; }; return pc; }
  dc(p, c) { p.dc = c; c.onopen = () => { p.re = 0; p.rx = performance.now(); }; c.onmessage = e => { p.rx = performance.now(); try { const m = JSON.parse(e.data); if (m.y !== '_rtc' && this.peers.get(m.f) === p) this.take(m); } catch { } }; }
  async offer(id, p) { p.ot = performance.now(); try { const pc = this.pc(id, p); this.dc(p, pc.createDataChannel('s', { ordered: false, maxRetransmits: 0 })); await pc.setLocalDescription(); this.send('_rtc', { s: pc.localDescription.toJSON() }, id); } catch { } }
  async signal(id, d) {
    let p = this.peers.get(id); if (!p) this.peers.set(id, p = { last: performance.now() }); try {
      if (d.s) { if (d.s.type === 'offer') { p.pc?.close(); this.pc(id, p); } await p.pc.setRemoteDescription(d.s); if (d.s.type === 'offer') { await p.pc.setLocalDescription(); this.send('_rtc', { s: p.pc.localDescription.toJSON() }, id); } const W = p.wait || []; p.wait = []; for (const c of W) await p.pc.addIceCandidate(c).catch(() => { }); }
      else if (d.c) { if (p.pc?.remoteDescription) await p.pc.addIceCandidate(d.c); else (p.wait ??= []).push(d.c); }
    } catch { }
  }
  direct() { let n = 0; for (const p of this.peers.values()) if (p.dc?.readyState === 'open') n++; return n; }
  close() { this.closed = true; clearInterval(this.mend); this.unsub?.(); this.nr?.leave?.().catch(() => { }); for (const p of this.peers.values()) p.pc?.close(); setTimeout(() => this.links?.forEach(l => l.close()), 250); }
}

const clip = (s, n) => String(s ?? '').replace(/[^\p{L}\p{N} _.\-]/gu, '').slice(0, n);
const safeP = p => ({ id: clip(p.id, 16), name: clip(p.name, 14) || 'Racer', car: clip(p.car, 12), paint: (p.paint | 0) & 7 });
export class Room {
  constructor(me) { this.me = me; this.players = []; this.set = {}; this.phase = 'lobby'; this.max = CONFIG.maxPlayers; this.off = 0; this.rt = []; this.cb = {}; this.ready = new Set(); }
  now() { return Date.now() + this.off; } // wall clock: keeps running while a phone sleeps
  get host() { return this.hid === this.net?.id; }
  get id() { return this.net?.id; }
  // a host that has just woken up is out of date: it says nothing for a moment and lets a newer host keep the room
  get dozed() { const n = performance.now(); return n - (this.bt || n) > 8000 || n < (this.doze || 0); }
  bind(net) {
    this.net = net;
    net.on('hello', (d, f) => { if (!this.host) return; let p = this.players.find(q => q.id === f); const fresh = !p; if (!p) { if (this.players.length >= this.max) return net.send('full', 0, f); p = { id: f }; this.players.push(p); if (this.public && this.phase === 'lobby') this.cd = Math.min(this.cd, this.players.length >= this.max ? this.now() + 4000 : Math.max(this.cd, this.now() + 12000)); this.cb.note?.(`${clip(d.name, 14) || 'A racer'} joined`); } Object.assign(p, safeP({ ...d, id: f }), { t: performance.now() }); if (fresh || this.players.length <= 16) this.push(); })
      .on('full', () => this.fail?.('full'))
      .on('lobby', (d, f) => { if (f === this.vf && d.v <= this.vn) return; this.vf = f; this.vn = d.v; if (this.host) { const a = d.players?.length || 0, b = this.players.length; if (!(this.dozed || a > b || (a === b && f < this.id))) return; this.doze = 0; this.rt = []; this.pings = 0; } const list = (Array.isArray(d.players) ? d.players : []).slice(0, 400).map(safeP), mine = list.some(p => p.id === this.id); if (!mine && !this.joining) { this.hid = f; this.hseen = performance.now(); return void net.send('hello', this.me); } if (!mine) return; this.hid = f; this.gone = 0; this.hseen = performance.now(); if (d.ph === 'race') for (const p of this.players) if (p.id !== this.id && !list.some(q => q.id === p.id)) this.cb.left?.(p.id, p.name); this.players = list; this.set = d.set || {}; this.max = d.max; this.public = !!d.pub; this.cd = d.cd; net.link(list.map(p => p.id)); const was = this.phase; this.phase = d.ph; this.joined?.(); this.sync(); if (d.ph === 'race' && d.st) this.maybeStart(d.st); if (d.at && this.start && !this.goAt) { this.goAt = d.at; this.cb.go?.(d.at); } if (was === 'race' && d.ph === 'lobby') { this.start = null; this.goAt = 0; } this.cb.lobby?.(); })
      .on('ping', (d, f) => this.host && net.send('pong', { a: d, b: this.now() }, f)).on('pong', d => { const n = Date.now(), r = n - d.a; if (!(r >= 0 && r < 20000)) return; this.rt.push([r, d.b + r / 2 - n]); if (this.rt.length > 9) this.rt.shift(); this.off = this.rt.reduce((a, b) => b[0] < a[0] ? b : a)[1]; })
      .on('rdy', (d, f) => { this.ready.add(f); const p = this.players.find(q => q.id === f); if (p) p.t = performance.now(); }).on('ldg', (d, f) => { const p = this.players.find(q => q.id === f); if (p) { p.t = performance.now(); p.dl = clip(d, 3) | 0; } }).on('bye', (d, f) => this.drop(f)).on('s', (d, f) => this.cb.state?.(d, f)).on('ev', (d, f) => this.cb.event?.(d, f));
    this.tick = setInterval(() => this.beat(), 1000);
  }
  sync() { if (this.host) return; const n = performance.now(); if (!this.ls || n - this.ls > (this.pings > 6 ? 5000 : 700)) { this.ls = n; this.pings = (this.pings || 0) + 1; this.net.send('ping', Date.now(), this.hid); } }
  beat() {
    const n = performance.now(); // this device itself was asleep or busy loading: what it missed says nothing about the others
    if (this.host && this.players.length > 1 && n - (this.bt || n) > 8000 && !(this.phase === 'race' && !this.goAt)) this.doze = n + 3000;
    if (n - (this.bt || n) > 2600) { this.hseen = n; this.players.forEach(p => p.t = n); this.rt = []; this.pings = 0; } this.bt = n; const loading = this.phase === 'race' && !this.goAt;
    if (this.host) { for (const p of [...this.players]) if (p.id !== this.id) { const q = this.net.peers.get(p.id), seen = Math.max(p.t || 0, q?.last || 0); if (n - seen > (this.phase === 'race' && !this.ready.has(p.id) && this.start?.grid.some(g => g.id === p.id) ? 60000 : 15000)) this.drop(p.id); } this.push(); if (this.phase === 'race' && this.start && !this.goAt) { const who = this.start.grid.filter(g => !g.bot).map(g => g.id); if (who.every(i => i === this.id ? this.meReady : this.ready.has(i) || !this.players.some(p => p.id === i)) || (this.meReady && (this.skip || n - this.startT > 90000))) { this.goAt = this.now() + 6500; this.push(); this.cb.go?.(this.goAt); } } if (this.public && this.phase === 'lobby' && this.cd && this.now() > this.cd) this.launch(); this.cb.beat?.(); }
    else if (this.hid) { this.net.send('hello', this.me, this.hid); if (this.phase === 'race' && this.start && !this.goAt) this.net.send(...(this.meReady ? ['rdy', 0] : ['ldg', Math.round((this.cb.frac?.() || 0) * 100)])); const L = this.gone ? 0 : loading ? 45000 : this.phase === 'race' ? 9000 : 12000; if (n - this.hseen > L) { const q = this.players.filter(p => p.id !== this.hid), G = this.phase === 'race' && this.start?.grid; if (G) { const r = p => G.some(g => g.id === p.id) ? 0 : 1; q.sort((a, b) => r(a) - r(b)); } if (q[0]?.id === this.id || n - this.hseen > L + 5000) { this.players = q; this.hid = this.id; this.gone = 0; this.startT = n; if (this.phase === 'race' && this.cb.idle?.()) this.toLobby(); if (this.public && !this.pubNet) this.advertise(); this.players.forEach(p => p.t = n); if (this.public) this.cd = this.now() + 12000; this.cb.note?.('You are now the host'); this.push(); this.cb.lobby?.(); } } }
  }
  push() { if (!this.host || this.dozed) return; const L = this.players.map(({ id, name, car, paint }) => ({ id, name, car, paint })); this.net.send('lobby', { v: this.ver = (this.ver || 0) + 1, players: L, set: this.set, max: this.max, ph: this.phase, pub: this.public ? 1 : 0, cd: this.cd, st: this.phase === 'race' ? this.start : null, at: this.goAt || 0 }); this.net.link(L.map(p => p.id)); this.cb.lobby?.(); }
  drop(id) { const p = this.players.find(q => q.id === id); if (!p) return; this.players = this.players.filter(q => q.id !== id); this.cb.left?.(id, p.name); if (this.host) this.push(); if (id === this.hid) { this.gone = 1; this.hseen = performance.now(); } }
  async create({ code, pub = false, unlimited = false, set }) { const net = new Net('room-' + code); this.code = code; this.public = pub; this.unlimited = unlimited; this.max = unlimited ? 9999 : CONFIG.maxPlayers; this.set = set; this.bind(net); const ok = await net.open(); this.online = ok; this.hid = net.id; this.players = [{ ...safeP({ ...this.me, id: net.id }) }]; if (pub) this.cd = this.now() + 20000; this.push(); return ok; }
  async join(code) {
    const net = new Net('room-' + code); this.code = code; this.joining = true; this.bind(net); if (!await net.open(15000)) { this.leave(); return 'offline'; } this.online = true;
    const r = await new Promise(res => { this.fail = res; this.joined = () => res('ok'); net.send('hello', this.me); const iv = setInterval(() => net.send('hello', this.me), 900); setTimeout(() => { clearInterval(iv); res('none'); }, 9000); this._iv = iv; }); clearInterval(this._iv); this.joining = false; this.fail = this.joined = null; if (r !== 'ok') this.leave(); return r;
  }
  // host: freeze the grid and tell everyone to load
  launch() { if (!this.host || this.phase === 'race') return; const grid = this.players.map(({ id, name, car, paint }) => ({ id, name, car, paint })); const st = this.cb.build(grid); this.start = st; this.phase = 'race'; this.ready.clear(); this.goAt = 0; this.skip = 0; this.players.forEach(p => { p.dl = 0; p.t = performance.now(); }); this.meReady = false; this.startT = performance.now(); this.push(); this.cb.start?.(st); }
  maybeStart(st) { if (this.start?.seed === st.seed) return; this.start = st; this.ready.clear(); this.skip = 0; this.goAt = 0; this.meReady = false; if (st.grid.some(g => g.id === this.id)) this.cb.start?.(st); else this.cb.spectate?.(); }
  // who are we still waiting for
  waiting() { return this.start && !this.goAt ? this.players.filter(p => p.id !== this.id && !this.ready.has(p.id) && this.start.grid.some(g => g.id === p.id)) : []; }
  loaded() { this.meReady = true; if (!this.host) this.net.send('rdy', 0); else this.beat(); }
  toLobby() { this.meReady = false; if (this.host) { this.phase = 'lobby'; this.start = null; this.goAt = 0; if (this.public) this.cd = this.now() + 15000; this.push(); } }
  leave() { if (this.net && !this.net.closed) { this.net.send('bye', 0); this.net.close(); } clearInterval(this.tick); this.pubNet?.close(); this.hid = null; }
  // public matchmaking: listen for open games, join the fullest, otherwise open one
  static async quick(me, set, cbs, say) {
    const pub = new Net('public-lobby'), open = new Map(); pub.on('open', (d) => { if (typeof d.c === 'string') open.set(d.c, { ...d, t: performance.now() }); }); say('Looking for open races…'); const ok = await pub.open(5000); if (ok) await new Promise(r => setTimeout(r, 2600));
    const best = [...open.values()].filter(o => o.n < CONFIG.maxPlayers && !o.r).sort((a, b) => b.n - a.n || (a.c < b.c ? -1 : 1)); for (const o of best.slice(0, 2)) { const r = new Room(me); Object.assign(r.cb, cbs(r)); say('Joining a race…'); if (await r.join(cleanCode(o.c)) === 'ok') { pub.close(); return r; } }
    const r = new Room(me); Object.assign(r.cb, cbs(r)); say('Opening a new race…'); const code = makeCode(); await r.create({ code, pub: true, set }); r.advertise(pub, open); return r;
  }
  advertise(pub, open = new Map()) {
    const r = this; if (!pub) { pub = new Net('public-lobby'); pub.on('open', d => { if (typeof d.c === 'string') open.set(d.c, { ...d, t: performance.now() }); }); pub.open(); }
    r.pubNet = pub; const beat = r.cb.beat = () => { if (r.phase === 'lobby' || r.phase === 'race') pub.send('open', { c: r.code, n: r.players.length, r: r.phase === 'race' ? 1 : 0 }); if (r.phase === 'lobby' && r.players.length === 1) { const n = performance.now(), o = [...open.values()].find(o => !o.r && n - o.t < 3000 && o.n < 8 && (o.n > 1 || o.c < r.code) && o.c !== r.code); if (o) { r.cb.beat = null; open.delete(o.c); Promise.resolve(r.cb.merge?.(o.c)).catch(() => { }).then(() => { if (!r.net.closed) r.cb.beat = beat; }); } } };
  }
}
