// 実サーバーにWebSocketでボットを接続して、部屋作成→参加→開始→戦闘→決着まで通すテスト
const { spawn } = require('child_process');
const WebSocket = require('ws');
const PORT = 3111;
const srv = spawn('node', ['server/index.js'], { env: { ...process.env, PORT }, stdio: 'inherit' });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
function bot(name) {
  const b = { name, msgs: [], snap: null, ended: null };
  b.ws = new WebSocket('ws://localhost:' + PORT);
  b.ready = new Promise((r) => b.ws.on('open', r));
  b.send = (o) => b.ws.send(JSON.stringify(o));
  b.ws.on('message', (d) => {
    const m = JSON.parse(d); b.msgs.push(m);
    if (m.t === 'room') b.room = m;
    if (m.t === 'roles') b.role = m.role;
    if (m.t === 's') b.snap = m;
    if (m.t === 'end') b.ended = m.result;
  });
  return b;
}
(async () => {
  await sleep(600);
  const bots = ['A', 'B', 'C', 'D', 'E', 'F'].map(bot);
  await Promise.all(bots.map((b) => b.ready));
  bots[0].send({ t: 'create', name: 'ホスト' }); await sleep(200);
  const code = bots[0].room.code; console.log('room', code);
  bots[1].send({ t: 'join', code: '9999', name: 'x' }); await sleep(100);
  console.log('wrong code ->', bots[1].msgs.find((m) => m.t === 'error').text);
  for (let i = 1; i < 6; i++) bots[i].send({ t: 'join', code, name: 'Bot' + i });
  await sleep(300);
  console.log('players', bots[0].room.players.length, 'host', bots[0].room.hostId, 'limits', JSON.stringify(bots[0].room.limits));
  bots[0].send({ t: 'settings', s: { morning: 10, night: 10, wolves: 2, mads: 1, fox: true } });
  bots[3].send({ t: 'settings', s: { wolves: 4 } }); // 非ホストは無視される
  await sleep(100);
  bots[2].send({ t: 'setColor', color: bots[0].room.players[0].color }); // 重複→拒否
  bots[0].send({ t: 'start' }); await sleep(300);
  console.log('roles', bots.map((b) => b.role).join(','));
  bots.forEach((b) => b.send({ t: 'roleDone' })); await sleep(5500);
  bots.forEach((b) => b.send({ t: 'in', mx: Math.random() * 2 - 1, my: Math.random() * 2 - 1, dash: true, aim: Math.random() * 6 }));
  await sleep(1500);
  const s = bots[0].snap; console.log('phase', s.ph, 'day', s.day, 'me', JSON.stringify({ x: s.me.x, y: s.me.y, hp: s.me.hp }));
  const wolf = bots.find((b) => b.role === 'wolf');
  // 夜まで待ってスナップのサイズ確認
  await sleep(9500);
  const sn = bots[0].snap; console.log('phase', sn.ph, 'zombies in view', sn.z.length, 'snapshot bytes ~', JSON.stringify(sn).length);
  // 全員で殴り続ける
  for (let i = 0; i < 80 && !bots[0].ended; i++) { bots.forEach((b) => { b.send({ t: 'atk', d: 'down', aim: Math.random() * 6.28 }); b.send({ t: 'in', mx: Math.random() * 2 - 1, my: Math.random() * 2 - 1, dash: false, aim: 0 }); }); await sleep(250); }
  console.log('banners', bots[0].msgs.filter((m) => m.t === 'banner').map((m) => m.text).join(' / '));
  // 切断→再接続
  const b = bots[5]; const tok = b.msgs.find((m) => m.t === 'hello');
  b.ws.close(); await sleep(300);
  const nb = bot('re'); await nb.ready; nb.send({ t: 'resume', token: tok.token, code }); await sleep(300);
  console.log('resume ok', nb.msgs.some((m) => m.t === 'hello'));
  bots.forEach((x) => { try { x.ws.close(); } catch (e) {} }); nb.ws.close();
  srv.kill(); process.exit(0);
})().catch((e) => { console.error(e); srv.kill(); process.exit(1); });
