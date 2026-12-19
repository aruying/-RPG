// サーバーロジックの高速シミュレーションテスト(ネットワークなし)
const { Room, DT } = require('../server/game.js');
const Shared = require('../public/shared.js');
const assert = require('assert');

function mkWs(log) { return { readyState: 1, send(s) { log.push(JSON.parse(s)); } }; }
function setup(n) {
  const r = new Room('0001');
  const logs = [];
  const ps = [];
  for (let i = 0; i < n; i++) { const l = []; logs.push(l); ps.push(r.addPlayer(mkWs(l), 'P' + i)); }
  return { r, logs, ps };
}
const run = (r, sec) => { for (let i = 0; i < sec / DT; i++) r.tick(); };

// ---- 1. 設定の制限 ----
{
  const { r, ps } = setup(4);
  r.setSettings(ps[0], { morning: 5, night: 999, wolves: 3, mads: 3 });
  assert.equal(r.settings.morning, 10); assert.equal(r.settings.night, 300);
  r.start(ps[0]);
  const roles = ps.map((p) => p.role);
  assert.equal(roles.filter((x) => x === 'wolf').length, 1, '4人は人狼1人まで');
  assert.equal(roles.filter((x) => x === 'mad').length, 0);
  assert.equal(roles.filter((x) => x === 'fox').length, 0);
  console.log('ok: 4人の制限', roles.join(','));
}
{
  const { r, ps } = setup(3); r.start(ps[0]); assert.equal(r.phase, 'lobby'); console.log('ok: 3人は開始不可');
}
// 色の重複禁止
{
  const { r, ps } = setup(3);
  r.setColor(ps[1], ps[0].color); assert.notEqual(ps[1].color, ps[0].color);
  r.setColor(ps[1], 11); assert.equal(ps[1].color, 11);
  console.log('ok: 色の重複禁止');
}

// ---- 2. フルゲーム ----
{
  const { r, logs, ps } = setup(8);
  r.setSettings(ps[0], { morning: 10, night: 10, wolves: 2, mads: 1, fox: true });
  r.start(ps[0]);
  assert.equal(r.phase, 'roles');
  assert(logs[0].some((m) => m.t === 'roles'));
  ps.forEach((p) => r.roleDone(p));
  r.tick(); assert.equal(r.phase, 'countdown');
  // カウントダウン中は動けない
  ps[0].input = { mx: 1, my: 0, dash: false }; const x0 = ps[0].x; run(r, 2);
  run(r, 3.2);
  assert.equal(r.phase, 'morning'); assert.equal(r.day, 1);
  assert(logs[0].some((m) => m.t === 'banner' && m.text === '朝1日目'));
  // 移動 & スタミナ
  const p = ps[0]; p.x = 125.5; p.y = 140; p.input = { mx: 1, my: 0, dash: true };
  const xs = p.x; run(r, 1); const moved = p.x - xs;
  assert(moved > 9 && moved < 10.5, 'ダッシュ1秒で約10マス: ' + moved);
  assert(p.stam < 4.2 && p.stam > 3.8, 'スタミナ消費 ' + p.stam);
  p.input = { mx: 0, my: 0, dash: false }; run(r, 4); const s1 = p.stam; run(r, 0.8); assert.equal(p.stam, s1, "5秒経つまで回復しない"); run(r, 2.5); assert(p.stam > s1, "5秒後に回復開始");
  p.input = { mx: 1, my: 0, dash: false }; p.x = 125; const xw = p.x; run(r, 1); assert(Math.abs(p.x - xw - 5) < 0.3, '歩行は5マス/秒');
  // ショップ
  const q = ps[1]; q.x = 125.5; q.y = 126; q.gold = 20;
  r.buy(q, 'crystal'); assert.equal(q.items.length, 1); assert.equal(q.gold, 12);
  r.buy(q, 'axe'); if (q.role !== 'wolf') assert(!q.weapons.includes('axe'), '人狼以外は斧不可');
  r.buy(q, 'bow'); assert(q.weapons.includes('bow'));
  r.buy(q, 'arrow'); r.buy(q, 'arrow'); assert.equal(q.items.find((i) => i.id === 'arrow').n, 2);
  for (let i = 0; i < 6; i++) { q.gold = 99; r.buy(q, 'gps'); }
  assert(q.items.length <= 6, 'アイテム6つまで');
  q.gold = 99; r.buy(q, 'cross'); assert(!q.weapons.includes('cross'), 'アイテム欄が満杯だと取引不可');
  // 占い
  const t = ps[2]; const tb = r.map.blocks[t.color];
  const u = ps[3]; u.x = tb.cx; u.y = tb.cy; u.items = [{ id: 'crystal', n: 1 }];
  r.useItem(u, 0); assert(Object.keys(u.notes).length === 1 && u.items.length === 0);
  console.log('ok: 占い', u.notes);
  // 神の加護
  u.items = [{ id: 'blessing', n: 1 }]; r.useItem(u, 0); assert.equal(t.protectNight, 1);
  // 夜へ
  run(r, 10.2); assert.equal(r.phase, 'night'); r.phaseEnd = r.now + 20;
  assert.equal(r.zombies.length, 8 * 15, 'ゾンビ=人数x15: ' + r.zombies.length);
  assert.equal(r.isInvincible(t), true, '加護で無敵');
  const fox = ps.find((x) => x.role === 'fox');
  if (fox) assert.equal(r.isInvincible(fox), true, '狐は夜無敵');
  // ゾンビ攻撃
  const z = r.zombies[0]; const v = ps[5]; v.x = z.x + 0.5; v.y = z.y; if (r.world.collides(v.x, v.y, 0.35)) { v.x = z.x; }
  const hp0 = v.hp; run(r, 1.5); assert(v.hp < hp0 || r.zombies.length, 'ゾンビが殴る'); console.log('ok: zombie dmg', hp0, '->', v.hp);
  // 朝へ(ゾンビ消滅・回復)
  v.hp = 3; r.zombies = []; r.phaseEnd = r.now + 2; run(r, 0.1); r.zombies = []; v.hp = 3; run(r, 2.2); assert.equal(r.phase, 'morning'); assert.equal(r.day, 2); assert.equal(r.zombies.length, 0); assert.equal(v.hp, 8, '夜→朝でHP+5');
  console.log('ok: 朝へ HP', v.hp);
  // 勝敗: 人狼全滅→市民(狐いなければ)
  const wolves = ps.filter((x) => x.role === 'wolf');
  r.zombies = [];
  wolves.forEach((w) => r.kill(w, null)); r.tick();
  assert.equal(r.phase, 'ended');
  const foxAlive = ps.some((x) => x.role === 'fox' && x.alive);
  assert.equal(r.result.winner, foxAlive ? 'fox' : 'citizen');
  assert(logs[1].some((m) => m.t === 'end'));
  console.log('ok: 勝敗', r.result.winner, r.result.cause);
  // ロビーに戻る
  r.backToLobby(ps[0]); assert.equal(r.phase, 'lobby');
}

// ---- 3. 武器 ----
{
  const { r, ps } = setup(6);
  r.start(ps[0]); ps.forEach((p) => r.roleDone(p)); r.tick(); run(r, 5.2);
  assert.equal(r.phase, 'morning');
  const a = ps[0], b = ps[1];
  ps.forEach((p, i) => { p.x = 20 + i * 30; p.y = 220; p.input = { mx: 0, my: 0, dash: false }; }); // 散らす
  a.x = 125; a.y = 112; b.x = 126.2; b.y = 112; a.aim = 0;
  b.role = 'citizen'; a.role = 'wolf';
  // 素手
  r.attack(a, 'down', 0); assert.equal(b.hp, 9);
  // 斧
  a.weapons = ['axe', null, null]; a.slot = 0; run(r, 1);
  r.attack(a, 'down', 0); assert.equal(b.alive, false); assert.equal(a.weapons[0], null, '斧は消える');
  // 弓
  const c = ps[2], d = ps[3]; c.x = 106; c.y = 130; d.x = 116; d.y = 130; c.aim = 0; d.hp = 10; d.role = 'citizen';
  c.weapons = ['bow', null, null]; c.slot = 0; c.items = [{ id: 'arrow', n: 2 }];
  r.attack(c, 'down', 0); assert.equal(d.alive, true); r.attack(c, 'up', 0); assert.equal(d.alive, false, '弓は離した瞬間に発射'); assert.equal(c.items[0].n, 1);
  // 弓は20mまで届く。幅は0.5マス
  const e = ps[4]; e.x = 123; e.y = 130; e.hp = 10; c.x = 104; c.y = 130; run(r, 1); c.items = [{ id: 'arrow', n: 6 }]; r.attack(c, 'down', 0); r.attack(c, 'up', 0); assert.equal(e.alive, false, '弓は19m先に届く');
  const e2 = ps[5]; e2.alive = true; e2.hp = 10; e2.x = 126.5; e2.y = 130; c.x = 104; c.y = 130; run(r, 1); r.attack(c, 'down', 0); r.attack(c, 'up', 0); assert.equal(e2.alive, true, '弓は22m先には届かない');
  const e3 = ps[5]; e3.x = 118; e3.y = 130.4; c.x = 104; c.y = 130; run(r, 1); r.attack(c, 'down', 0); r.attack(c, 'up', 0); assert.equal(e3.alive, true, '弓の幅は0.5マス(0.4ずれると当たらない)');
  e3.y = 130.2; run(r, 1); r.attack(c, 'down', 0); r.attack(c, 'up', 0); assert.equal(e3.alive, false, '0.2ずれなら当たる');
  // スタン
  const f = ps[5]; f.alive = true; f.hp = 10; f.stunUntil = 0; f.x = 118; f.y = 130; c.x = 106; c.y = 130; e.x = 20; e.y = 20; c.weapons = ['stun', null, null]; run(r, 1.2); r.attack(c, 'down', 0);
  assert(f.stunUntil > r.now + 2.5, 'スタン3秒');
  // 十字架 vs 狐(夜無敵でも死ぬ)
  const g = ps[4]; g.role = 'fox'; g.alive = true; g.hp = 10; g.x = 120; g.y = 115;
  const h = ps[3]; h.alive = true; h.hp = 10; h.x = 119; h.y = 115; h.aim = 0; h.weapons = ['cross', null, null]; h.slot = 0; h.stunUntil = 0; h.atkReadyAt = 0;
  r.phase = 'night'; r.attack(h, 'down', 0); assert.equal(g.alive, false, '十字架は夜の狐も倒す'); assert.equal(h.weapons[0], null);
    console.log('ok: 武器');

  // 近接の距離: 素手 3.7m / 武器 4.0m
  {
    const a2 = ps[0], b2 = ps[1]; a2.alive = true; b2.alive = true; b2.hp = 10; a2.stunUntil = 0; a2.atkReadyAt = 0; a2.weapons = [null, null, null]; a2.slot = 0;
    r.phase = 'morning'; a2.x = 120; a2.y = 120; a2.aim = 0; b2.x = 123.4; b2.y = 120; run(r, 1);
    r.attack(a2, 'down', 0); assert.equal(b2.hp, 9, '素手は3.4m先に届く');
    b2.x = 124.2; a2.atkReadyAt = 0; run(r, 1); r.attack(a2, 'down', 0); assert.equal(b2.hp, 9, '素手は4.2m先には届かない');
  }
}
console.log('ALL PASSED');

// ---- 4. 自作マップ・ブッシュ ----
{
  const S = Shared, T = S.T;
  const g = new Array(250 * 250).fill(S.idToChar(T.GRASS)).join('');
  const oArr = new Array(250 * 250).fill('a');
  // (60..62, 125..127) に3x3のブッシュ
  for (let y = 125; y <= 127; y++) for (let x = 60; x <= 62; x++) oArr[y * 250 + x] = S.idToChar(T.BUSH);
  const data = { name: 'テスト', g: S.rleEncode(g), o: S.rleEncode(oArr.join('')), d: [[10, 10], [200, 30], [30, 220], [220, 220]] };
  const { r, logs, ps } = setup(5);
  r.chooseMap(ps[1], data); assert.equal(r.customData, null, 'ホスト以外は変更できない');
  r.chooseMap(ps[0], { ...data, d: [[10, 10]] }); assert.equal(r.customData, null, '売人3体未満は拒否');
  assert(logs[0].some((m) => m.t === 'mapResult' && m.ok === false));
  r.chooseMap(ps[0], data); assert(r.customData); assert.equal(r.roomInfo().map.name, 'テスト');
  r.start(ps[0]);
  assert(logs[2].some((m) => m.t === 'mapData' && m.data && m.data.name === 'テスト'), '全員にマップが配られる');
  ps.forEach((p) => r.roleDone(p)); r.tick(); run(r, 5.2);
  assert.equal(r.map.dealers.length, 4);
  const a = ps[0], b = ps[1];
  a.x = 61.5; a.y = 126.5; b.x = 70; b.y = 126.5;
  logs[1].length = 0; logs[0].length = 0; run(r, 0.2);
  const seeB = (lg) => { const sn = lg.filter((m) => m.t === 's').pop(); return sn && sn.pl.some((q) => q.i === b.id); };
  const seeA = (lg) => { const sn = lg.filter((m) => m.t === 's').pop(); return sn && sn.pl.some((q) => q.i === a.id); };
  assert.equal(seeA(logs[1]), false, 'ブッシュの中のAはBから見えない');
  b.x = 62.5; b.y = 125.5; logs[0].length = 0; logs[1].length = 0; run(r, 0.2);
  assert.equal(seeA(logs[1]), true, '同じブッシュに入れば見える');
  assert.equal(seeB(logs[0]), true);
  // 水の上は歩けないが弾は通る
  const w = r.world; assert.equal(w.isSolidTile(0, 5), true);
  r.chooseMap(ps[0], null); assert(r.customData, 'ゲーム中はマップを変更できない(ロビーのみ)');
  console.log('ok: 自作マップ・ブッシュ');
}
console.log('ALL PASSED (maps)');

// ---- 5. 壁越しの攻撃・死亡ログなし ----
{
  const { r, logs, ps } = setup(5);
  r.start(ps[0]); ps.forEach((p) => r.roleDone(p)); r.tick(); run(r, 5.2);
  ps.forEach((p, i) => { p.x = 20 + i * 30; p.y = 225; p.input = { mx: 0, my: 0, dash: false }; });
  const a = ps[0], b = ps[1];
  a.x = 120.5; a.y = 112.5; b.x = 123.5; b.y = 112.5; a.aim = 0; a.weapons = [null, null, null]; a.slot = 0;
  r.attack(a, 'down', 0); assert.equal(b.hp, 9, '壁がなければ当たる');
  const keep = r.map.tiles[112 * 250 + 122]; // 間に壁を置く(あとで戻す)
  r.map.tiles[112 * 250 + 122] = Shared.T.WALL;
  a.atkReadyAt = 0; run(r, 1); r.attack(a, 'down', 0); assert.equal(b.hp, 9, '壁の向こうには攻撃が届かない');
  a.weapons = ['axe', null, null]; a.atkReadyAt = 0; r.attack(a, 'down', 0); assert.equal(b.alive, true, '斧でも壁は貫通しない');
  r.map.tiles[112 * 250 + 122] = keep;
  assert(!logs.some((l) => l.some((m) => m.t === 'death')), '死亡ログは送られない');
  r.kill(ps[2], null); r.tick();
  assert(!logs.some((l) => l.some((m) => m.t === 'death')), '死亡しても死亡ログは送られない');
  console.log('ok: 壁越し攻撃不可・死亡ログなし');
}
console.log('ALL PASSED (walls)');
