'use strict';
const http = require('http');
const fs = require('fs');
const path = require('path');
const { WebSocketServer } = require('ws');
const { Room, TICK, cleanName } = require('./game.js');

const PORT = process.env.PORT || 3000;
const PUBLIC = path.join(__dirname, '..', 'public');
const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.png': 'image/png', '.svg': 'image/svg+xml', '.ico': 'image/x-icon', '.json': 'application/json', '.txt': 'text/plain; charset=utf-8',
};

const server = http.createServer((req, res) => {
  let url = decodeURIComponent((req.url || '/').split('?')[0]);
  if (url === '/healthz') { res.writeHead(200); res.end('ok'); return; }
  if (url === '/') url = '/index.html';
  const file = path.normalize(path.join(PUBLIC, url));
  if (!file.startsWith(PUBLIC)) { res.writeHead(403); res.end(); return; }
  fs.readFile(file, (err, data) => {
    if (err) { res.writeHead(404); res.end('Not found'); return; }
    res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-cache' });
    res.end(data);
  });
});

const wss = new WebSocketServer({ server, maxPayload: 700000 });
const rooms = new Map();

function newCode() {
  for (let i = 0; i < 200; i++) {
    const c = String(Math.floor(Math.random() * 10000)).padStart(4, '0');
    if (!rooms.has(c)) return c;
  }
  return null;
}

wss.on('connection', (ws) => {
  ws.isAlive = true;
  ws.on('pong', () => { ws.isAlive = true; });
  let room = null, me = null;
  const err = (text) => { try { ws.send(JSON.stringify({ t: 'error', text })); } catch (e) { /* */ } };

  const attach = (r, p) => {
    room = r; me = p; p.ws = ws; p.connected = true; p.dcAt = 0;
    ws.send(JSON.stringify({ t: 'hello', token: p.token, code: r.code, id: p.id }));
    r.broadcastRoom();
  };

  ws.on('message', (raw) => {
    let m;
    try { m = JSON.parse(raw); } catch (e) { return; }
    if (!m || typeof m !== 'object') return;
    switch (m.t) {
      case 'create': {
        if (room) return;
        const code = newCode();
        if (!code) return err('部屋を作れませんでした');
        const r = new Room(code, null);
        rooms.set(code, r);
        attach(r, r.addPlayer(ws, m.name));
        return;
      }
      case 'join': {
        if (room) return;
        const code = String(m.code || '').replace(/\D/g, '').padStart(4, '0').slice(-4);
        const r = rooms.get(code);
        if (!r) return err('その部屋コードの部屋は見つかりません');
        if (r.phase !== 'lobby') return err('その部屋はすでにゲーム中です');
        if (r.players.size >= 12) return err('その部屋は満員です(最大12人)');
        attach(r, r.addPlayer(ws, m.name));
        return;
      }
      case 'resume': {
        if (room) return;
        const r = rooms.get(String(m.code || ''));
        const p = r && [...r.players.values()].find((q) => q.token === m.token);
        if (!p) return ws.send(JSON.stringify({ t: 'resumeFail' }));
        if (p.ws && p.ws !== ws && p.ws.readyState === 1) { try { p.ws.close(); } catch (e) { /* */ } }
        attach(r, p);
        if (r.phase !== 'lobby') r.sendMap(p);
        if (r.phase === 'roles') r.sendRole(p);
        if (r.phase === 'ended' && r.result) r.send(p, { t: 'end', fadeMs: 0, result: r.result });
        return;
      }
    }
    if (!room || !me) return;
    const r = room, p = me;
    switch (m.t) {
      case 'setName': r.setName(p, m.name); break;
      case 'setColor': r.setColor(p, m.color); break;
      case 'settings': r.setSettings(p, m.s); break;
      case 'setMap': r.chooseMap(p, m.map || null); break;
      case 'start': r.start(p); break;
      case 'roleDone': r.roleDone(p); break;
      case 'in': {
        if (!p.input) return;
        const c = (v) => Math.max(-1, Math.min(1, Number(v) || 0));
        p.input = { mx: c(m.mx), my: c(m.my), dash: !!m.dash };
        if (typeof m.aim === 'number' && Number.isFinite(m.aim)) p.aim = m.aim;
        break;
      }
      case 'atk': if (p.weapons) r.attack(p, m.d, m.aim); break;
      case 'slot': if (p.weapons) r.setSlot(p, m.n); break;
      case 'interact': if (p.weapons) r.interact(p); break;
      case 'buy': if (p.weapons) r.buy(p, String(m.id)); break;
      case 'use': if (p.weapons) r.useItem(p, Math.round(Number(m.idx))); break;
      case 'drop': if (p.weapons) r.dropItem(p, Math.round(Number(m.idx))); break;
      case 'dropGold': if (p.weapons) r.dropGold(p, m.amount); break;
      case 'toLobby': r.backToLobby(p); break;
      case 'leave': leave(); break;
    }
  });

  function leave() {
    if (!room || !me) return;
    const r = room, p = me;
    room = null; me = null;
    if (r.phase === 'lobby' || r.phase === 'ended') {
      r.removePlayer(p);
      if (r.players.size === 0) rooms.delete(r.code); else r.broadcastRoom();
    } else {
      p.connected = false; p.dcAt = Date.now(); p.ws = null; p.leftForGood = true;
      if (p.alive) r.kill(p, null);
      r.broadcastRoom();
    }
  }

  ws.on('close', () => {
    if (!room || !me) return;
    const r = room, p = me;
    if (p.ws !== ws) return;
    p.connected = false; p.dcAt = Date.now(); p.ws = null;
    if (r.phase === 'lobby') r.broadcastRoom();
    else r.broadcastRoom();
    room = null; me = null;
  });
});

// ゲームループ
setInterval(() => { for (const r of rooms.values()) r.tick(); }, 1000 / TICK);

// 切断した人・空き部屋の掃除
setInterval(() => {
  const nowMs = Date.now();
  for (const [code, r] of rooms) {
    let changed = false;
    if (r.phase === 'lobby' || r.phase === 'ended') {
      for (const p of [...r.players.values()]) {
        if (!p.connected && nowMs - p.dcAt > 15000) { r.removePlayer(p); changed = true; }
      }
    }
    const anyone = [...r.players.values()].some((p) => p.connected);
    if (!anyone) {
      if (r.emptySince == null) r.emptySince = nowMs;
      if (nowMs - r.emptySince > 60000) { rooms.delete(code); continue; }
    } else r.emptySince = null;
    if (r.players.size === 0) { rooms.delete(code); continue; }
    if (changed) r.broadcastRoom();
  }
}, 2000);

// ハートビート
setInterval(() => {
  for (const ws of wss.clients) {
    if (!ws.isAlive) { ws.terminate(); continue; }
    ws.isAlive = false;
    try { ws.ping(); } catch (e) { /* */ }
  }
}, 25000);

server.listen(PORT, () => console.log(`人狼RPG server listening on http://localhost:${PORT}`));
