/* ゲーム画面: 描画 / 入力 / HUD */
(() => {
  'use strict';
  const S = window.Shared, App = window.App, C = S.CONST, T = S.T;
  let MAP = S.DEFAULT_MAP; // いま遊んでいるマップ(部屋の設定で切り替わる)
  let world = S.makeWorld(MAP);
  const $ = (id) => document.getElementById(id);
  const esc = App.esc;
  const cv = $('cv'), ctx = cv.getContext('2d');
  const miniCv = $('mini'), miniCtx = miniCv.getContext('2d');
  const bigCv = $('bigMapCv'), bigCtx = bigCv.getContext('2d');

  // ---------- アイコン ----------
  const IMG = {};
  ['crystal', 'powder', 'stamina', 'arrow', 'blessing', 'invis', 'gps', 'cross', 'bow', 'axe', 'stun'].forEach((k) => {
    const im = new Image(); im.src = `icons/${k}.png`; IMG[k] = im;
  });
  const itemDef = (id) => S.ITEMS[id] || S.WEAPONS[id];

  // ---------- 状態 ----------
  const G = {
    active: false, running: false, snap: null, me: { x: 125, y: 125, aim: 0 }, ph: 'countdown', day: 0,
    pl: new Map(), zb: new Map(), fx: [], keys: {}, mouse: { x: 0, y: 0 }, aim: 0, showRange: false,
    atkSrc: new Set(), atkTimer: null, lastSent: null, lastSentAt: 0, lastSnapAt: 0, gps: null,
    cssW: 0, cssH: 0, ts: 20, dpr: 1, lastT: 0, phaseTotal: 120, slotKey: '', invKey: '', detailIdx: -1, shopOpen: false,
    mapDirty: true, ghost: false, popups: [],
  };

  // ---------- 全体マップ(事前描画) ----------
  const base = document.createElement('canvas'); base.width = 250; base.height = 250;
  const MINI_COL = {
    [T.ROAD]: [58, 61, 74], [T.WALL]: [220, 212, 196], [T.FLOOR]: [200, 182, 148], [T.GRASS]: [47, 93, 55], [T.PLAZA]: [150, 139, 125],
    [T.SHOP1]: [192, 80, 77], [T.SHOP2]: [74, 127, 192], [T.SHOP3]: [199, 162, 60], [T.SHOP4]: [74, 160, 122], [T.TREE]: [28, 74, 40],
    [T.WOOD]: [185, 131, 77], [T.SIDEWALK]: [119, 116, 125], [T.FIELD]: [60, 129, 66],
    [T.WATER]: [47, 111, 184], [T.COBBLE]: [125, 123, 128], [T.BRICKG]: [166, 90, 70], [T.ROCK]: [110, 112, 118], [T.STONEW]: [150, 153, 162], [T.BRICKW]: [181, 84, 58], [T.BUSH]: [22, 100, 48],
  };
  function buildBase() {
    const bc = base.getContext('2d'), img = bc.createImageData(250, 250);
    for (let i = 0; i < 250 * 250; i++) { const c = MINI_COL[MAP.tiles[i]] || [0, 0, 0]; img.data[i * 4] = c[0]; img.data[i * 4 + 1] = c[1]; img.data[i * 4 + 2] = c[2]; img.data[i * 4 + 3] = 255; }
    bc.putImageData(img, 0, 0);
  }
  buildBase();
  function applyMap(data) {
    let map = S.DEFAULT_MAP;
    if (data) { const r = S.buildCustomMap(data); if (r.ok) map = r.map; }
    MAP = map; world = S.makeWorld(map); buildBase();
  }

  // ---------- サイズ ----------
  function resize() {
    const vw = window.innerWidth, vh = window.innerHeight;
    const ts = Math.min(vw / C.VIEW_W, vh / C.VIEW_H);
    G.cssW = Math.floor(ts * C.VIEW_W); G.cssH = Math.floor(ts * C.VIEW_H);
    G.ts = G.cssW / C.VIEW_W;
    G.dpr = Math.min(2, window.devicePixelRatio || 1);
    cv.style.width = G.cssW + 'px'; cv.style.height = G.cssH + 'px';
    cv.width = Math.floor(G.cssW * G.dpr); cv.height = Math.floor(G.cssH * G.dpr);
  }
  window.addEventListener('resize', resize);

  // ---------- 開始/終了 ----------
  const Game = (window.Game = {});
  Game.start = function () {
    if (G.active) return;
    G.active = true; G.snap = null; G.pl.clear(); G.zb.clear(); G.fx = []; G.keys = {}; G.atkSrc.clear(); G.gps = null; G.ghost = false;
    G.slotKey = ''; G.invKey = ''; G.showRange = false;
    $('fade').className = 'fade'; $('feed').innerHTML = ''; $('toasts').innerHTML = '';
    $('ghostBanner').classList.add('hidden');
    for (const id of ['invPanel', 'shopPanel', 'rosterPanel', 'alivePanel', 'bigMap']) $(id).classList.add('hidden');
    const R = S.ROLES[App.role];
    if (R) { const h = $('hudRole'); h.textContent = `${R.name}(${R.team})`; h.style.color = R.color; }
    $('keyHelp').classList.remove('gone'); setTimeout(() => $('keyHelp').classList.add('gone'), 16000);
    resize();
    if (!G.running) { G.running = true; G.lastT = performance.now(); requestAnimationFrame(frame); }
  };
  Game.setMapData = applyMap;
  Game.stop = function () {
    G.active = false;
    stopAttackRepeat();
  };
  Game.fadeOut = function (ms, cb) {
    const f = $('fade'); f.style.transitionDuration = ms + 'ms'; f.classList.add('go');
    setTimeout(() => { cb(); f.className = 'fade'; f.style.transitionDuration = ''; }, ms + 50);
  };

  // ---------- 通知類 ----------
  Game.toast = function (text, kind) {
    const el = document.createElement('div'); el.className = 'toast ' + (kind || ''); el.textContent = text;
    const box = $('toasts'); box.appendChild(el);
    while (box.children.length > 5) box.removeChild(box.firstChild);
    setTimeout(() => el.remove(), kind === 'result' ? 12000 : 4200);
  };
  Game.goldPlus = function (n) { G.popups.push({ txt: `+${n}G`, t0: performance.now(), x: G.me.x, y: G.me.y - 0.8, c: '#ffe27a' }); };
  Game.banner = function (text, kind) {
    const b = $('banner'); b.textContent = text; b.style.color = kind === 'night' ? '#aab4ff' : '#ffd45e';
    b.classList.remove('show'); void b.offsetWidth; b.classList.add('show');
  };
  Game.deathFeed = function (m) {
    const el = document.createElement('div'); el.innerHTML = `<span style="display:inline-block;width:10px;height:10px;border-radius:3px;background:${App.colorHex(m.color)};margin-right:6px;border:1px solid #fff"></span>${esc(m.name)} が倒された`;
    $('feed').appendChild(el); setTimeout(() => el.remove(), 9000);
    if (!$('rosterPanel').classList.contains('hidden')) renderRoster();
  };
  Game.onDied = function () { G.ghost = true; $('ghostBanner').classList.remove('hidden'); closePanels(); };
  Game.showAlive = function (list) {
    const p = $('alivePanel');
    p.innerHTML = `<div class="panel-head"><h3>🌫 霊媒の粉 ― 生存者</h3><button class="x" data-close="alivePanel">✕</button></div>` +
      list.map((q) => `<div class="rrow"><div class="swatch" style="background:${App.colorHex(q.color)}"></div><div class="nm">${esc(q.name)}</div></div>`).join('') + `<div class="muted" style="margin-top:6px">現在 ${list.length} 人が生存しています</div>`;
    p.classList.remove('hidden');
    clearTimeout(G.aliveTimer); G.aliveTimer = setTimeout(() => p.classList.add('hidden'), 12000);
  };

  // ---------- スナップショット ----------
  Game.onSnapshot = function (s) {
    if (!G.active) return;
    const first = !G.snap;
    G.snap = s; G.ph = s.ph; G.day = s.day;
    const me = s.me;
    if (me.role) App.role = me.role;
    if (first) { G.me.x = me.x; G.me.y = me.y; }
    // 位置の補正
    const dx = me.x - G.me.x, dy = me.y - G.me.y, err = Math.hypot(dx, dy);
    const moving = G.input && (G.input.mx || G.input.my) && !me.stun;
    if (err > 3 || !me.alive && err > 6) { G.me.x = me.x; G.me.y = me.y; }
    else if (!moving || me.stun) { G.me.x += dx * 0.35; G.me.y += dy * 0.35; }
    else { G.me.x += dx * 0.03; G.me.y += dy * 0.03; }
    G.ghost = !me.alive;
    $('ghostBanner').classList.toggle('hidden', me.alive);
    // 他プレイヤー
    const seen = new Set();
    for (const q of s.pl) {
      seen.add(q.i);
      let e = G.pl.get(q.i);
      if (!e) { e = { x: q.x, y: q.y, aim: q.a }; G.pl.set(q.i, e); }
      Object.assign(e, { tx: q.x, ty: q.y, taim: q.a, hp: q.hp, w: q.w, st: q.st, ch: q.ch });
    }
    for (const k of [...G.pl.keys()]) if (!seen.has(k)) G.pl.delete(k);
    const zs = new Set();
    for (const z of s.z) {
      zs.add(z.i);
      let e = G.zb.get(z.i);
      if (!e) { e = { x: z.x, y: z.y, a: z.a }; G.zb.set(z.i, e); }
      Object.assign(e, { tx: z.x, ty: z.y, ta: z.a, hp: z.hp, st: z.st });
    }
    for (const k of [...G.zb.keys()]) if (!zs.has(k)) G.zb.delete(k);
    G.gps = s.gps;
    updateHud();
  };
  // サーバーからのエフェクトは、スナップショットを待たずに届く(自分の近接攻撃は押した瞬間に自分で出しているので除く)
  Game.onFx = function (list) {
    if (!G.active) return;
    const now = performance.now();
    for (const f of list) {
      if (f.k === 'swing' && f.i === App.you) continue;
      f.t0 = now; G.fx.push(f);
    }
    if (G.fx.length > 80) G.fx.splice(0, G.fx.length - 80);
  };

  // ---------- HUD ----------
  const fmtTime = (sec) => { sec = Math.max(0, Math.ceil(sec)); return `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}`; };
  let lastPh = '';
  function updateHud() {
    const s = G.snap, me = s.me;
    const isNight = s.ph === 'night';
    if (s.ph !== lastPh) {
      lastPh = s.ph;
      const st = App.room && App.room.settings;
      G.phaseTotal = s.ph === 'morning' ? (st ? st.morning : s.left) : s.ph === 'night' ? (st ? st.night : s.left) : s.left;
    }
    G.phaseTotal = Math.max(G.phaseTotal, s.left);
    if (s.ph === 'countdown') {
      $('phaseText').textContent = 'まもなく開始…'; $('gaugeFill').style.width = '100%'; $('gaugeNum').textContent = '';
      $('countdown').classList.remove('hidden'); $('countdown').textContent = Math.max(1, Math.ceil(s.left));
    } else {
      $('countdown').classList.add('hidden');
      $('phaseText').textContent = `${isNight ? '☾ 夜' : '☀ 朝'}${s.day}日目`;
      $('gaugeFill').style.width = Math.max(0, Math.min(100, (s.left / G.phaseTotal) * 100)) + '%';
      $('gaugeNum').textContent = fmtTime(s.left);
    }
    document.querySelector('.gauge').classList.toggle('night', isNight);
    $('goldNum').textContent = me.gold;
    $('hpFill').style.width = (me.hp / C.HP) * 100 + '%'; $('hpText').textContent = `${Math.ceil(me.hp)}/${C.HP}`;
    $('stFill').style.width = (me.stam / C.STAM) * 100 + '%'; $('stText').textContent = me.inf > 0 ? '∞' : `${me.stam.toFixed(1)}/${C.STAM}`;
    // ステータスチップ
    const chips = [];
    if (me.invis > 0) chips.push(`👻 透明 ${Math.ceil(me.invis)}s`);
    if (me.gpsT > 0) chips.push(`📡 GPS ${Math.ceil(me.gpsT)}s`);
    if (me.inf > 0) chips.push(`🍚 スタミナ∞ ${Math.ceil(me.inf)}s`);
    if (me.blessed) chips.push('✨ 神の加護(夜)');
    if (me.stun > 0) chips.push(`⚡ スタン ${Math.ceil(me.stun)}s`);
    if (s.ph === 'night' && App.role === 'fox') chips.push('🦊 夜は無敵');
    const ck = chips.join('|');
    if (ck !== G.chipKey) { G.chipKey = ck; $('chips').innerHTML = chips.map((c) => `<span class="chip">${c}</span>`).join(''); }
    // 武器欄
    const arrows = me.items.filter((i) => i.id === 'arrow').reduce((a, b) => a + b.n, 0);
    const sk = me.weapons.join(',') + '|' + me.slot + '|' + arrows;
    if (sk !== G.slotKey) {
      G.slotKey = sk;
      $('slots').innerHTML = me.weapons.map((w, i) => `<div class="wslot ${i === me.slot ? 'sel' : ''}"><span class="k">${i + 1}</span>${w ? `<img src="icons/${S.WEAPONS[w].icon}.png">` : '<span class="fist">素手</span>'}${w === 'bow' ? `<span class="n">×${arrows}</span>` : ''}</div>`).join('');
    }
    const ik = JSON.stringify(me.items) + me.gold;
    if (ik !== G.invKey) { G.invKey = ik; if (!$('invPanel').classList.contains('hidden')) renderInv(); }
    if (G.detailIdx >= 0) renderDetail();
    if (G.shopOpen) { renderShop(); if (nearestDealerDist() > C.DEALER_RANGE + 1.8) closeShop(); }
    if (!$('rosterPanel').classList.contains('hidden')) renderRoster();
  }

  // ---------- 持ち物 ----------
  function renderInv() {
    const me = G.snap.me;
    $('invCount').textContent = me.items.length; $('invGold').textContent = me.gold;
    let h = '';
    for (let i = 0; i < 6; i++) {
      const it = me.items[i];
      if (!it) { h += '<div class="islot empty"><span class="nm">―</span></div>'; continue; }
      const d = S.ITEMS[it.id];
      h += `<div class="islot" data-i="${i}" title="右クリックで詳細"><img src="icons/${d.icon}.png">${it.n > 1 ? `<span class="cnt">×${it.n}</span>` : ''}<span class="nm">${d.name}</span></div>`;
    }
    $('invGrid').innerHTML = h;
  }
  $('invGrid').addEventListener('contextmenu', (e) => {
    e.preventDefault();
    const el = e.target.closest('.islot[data-i]'); if (!el) return;
    G.detailIdx = +el.dataset.i; renderDetail();
  });
  function blockInfo() {
    const bi = world.blockAt(G.me.x, G.me.y);
    const owner = bi >= 0 && App.room ? App.room.players.find((p) => p.color === bi) : null;
    return { bi, owner };
  }
  function renderDetail() {
    const box = $('itemDetail'), me = G.snap.me, it = me.items[G.detailIdx];
    if (!it) { G.detailIdx = -1; box.classList.add('hidden'); return; }
    const d = S.ITEMS[it.id];
    let warn = '', canUse = true;
    if (d.needsBlock) {
      const { bi, owner } = blockInfo();
      if (bi < 0) { warn = 'イメージカラーブロックの上で使用してください'; canUse = false; }
      else if (!owner) { warn = 'このブロックの持ち主はいません'; canUse = false; }
      else if (it.id === 'crystal' && owner.id === App.you) { warn = '自分自身は占えません。他の人のブロックの上で使用してください'; canUse = false; }
      else warn = `対象: ${owner.name}(${S.COLORS[bi].name})`;
    }
    if (it.id === 'arrow') { canUse = false; warn = '弓を持って攻撃すると自動で使われます'; }
    if (!me.alive || me.stun > 0) canUse = false;
    box.classList.remove('hidden');
    const key = `${G.detailIdx}|${it.id}|${warn}|${canUse}`;
    if (box.dataset.key === key) return;
    box.dataset.key = key;
    box.innerHTML = `<h4><img src="icons/${d.icon}.png">${d.name}${it.n > 1 ? ` ×${it.n}` : ''}</h4><p>${d.desc}</p>${warn ? `<div class="warnline">${warn}</div>` : ''}<div class="acts"><button class="btn small primary" id="dUse" ${canUse ? '' : 'disabled'}>使う</button><button class="btn small" id="dDrop">捨てる</button><button class="btn small ghost" id="dClose">閉じる</button></div>`;
    $('dUse').onclick = () => { App.send({ t: 'use', idx: G.detailIdx }); closeDetail(); };
    $('dDrop').onclick = () => { App.send({ t: 'drop', idx: G.detailIdx }); closeDetail(); };
    $('dClose').onclick = closeDetail;
  }
  function closeDetail() { G.detailIdx = -1; const b = $('itemDetail'); b.classList.add('hidden'); b.dataset.key = ''; }
  $('btnDropGold').onclick = () => { const v = Math.floor(+$('goldAmount').value); if (v > 0) App.send({ t: 'dropGold', amount: v }); };
  function toggleInv() {
    const p = $('invPanel');
    if (p.classList.contains('hidden')) { G.invKey = ''; renderInv(); closeShop(); p.classList.remove('hidden'); } else { p.classList.add('hidden'); closeDetail(); }
  }

  // ---------- ショップ ----------
  function nearestDealerDist() {
    let best = 1e9;
    for (const d of MAP.dealers) best = Math.min(best, Math.hypot(d.x - G.me.x, d.y - G.me.y));
    return best;
  }
  Game.openShop = function () { $('invPanel').classList.add('hidden'); closeDetail(); G.shopOpen = true; renderShop(); $('shopPanel').classList.remove('hidden'); };
  function closeShop() { G.shopOpen = false; $('shopPanel').classList.add('hidden'); }
  function renderShop() {
    const me = G.snap.me, full = me.items.length >= C.ITEM_MAX;
    $('shopGold').textContent = me.gold;
    const card = (id, d, isW) => {
      let dis = me.gold < d.price || full, label = '購入';
      if (isW && me.weapons.includes(id)) { dis = true; label = '所持済'; }
      else if (isW && !me.weapons.includes(null)) { dis = true; label = '武器欄いっぱい'; }
      else if (full) label = '持ち物いっぱい';
      else if (me.gold < d.price) label = 'Gが足りない';
      return `<div class="sitem"><img src="icons/${d.icon}.png"><div class="info"><div class="nm">${d.name}</div><div class="ds">${d.desc}</div></div><div class="buy"><div class="pr">${d.price}G</div><button class="btn small primary" data-buy="${id}" ${dis ? 'disabled' : ''}>${label}</button></div></div>`;
    };
    const items = Object.entries(S.ITEMS).map(([id, d]) => card(id, d, false)).join('');
    const weps = Object.entries(S.WEAPONS).filter(([, d]) => !d.wolfOnly || App.role === 'wolf').map(([id, d]) => card(id, d, true)).join('');
    const html = `<h4>アイテム</h4><div class="shop-grid">${items}</div><h4>武器</h4><div class="shop-grid">${weps}</div>`;
    const body = $('shopBody');
    if (body.dataset.h !== html) { body.dataset.h = html; body.innerHTML = html; }
  }
  $('shopBody').addEventListener('click', (e) => { const b = e.target.closest('[data-buy]'); if (b && !b.disabled) App.send({ t: 'buy', id: b.dataset.buy }); });

  // ---------- 名簿 / マップ ----------
  function renderRoster() {
    const r = App.room; if (!r) return;
    const notes = (G.snap && G.snap.me.notes) || {};
    $('rosterPanel').innerHTML = `<h3>プレイヤー名簿</h3>` + r.players.map((p) => {
      const dead = App.dead.has(p.color);
      return `<div class="rrow ${dead ? 'dead' : ''}"><div class="swatch" style="background:${App.colorHex(p.color)}"></div><div class="nm">${esc(p.name)}${p.id === App.you ? '(あなた)' : ''}</div>${notes[p.id] ? `<span class="tagres">占い:${notes[p.id]}</span>` : ''}<div class="cn">${S.COLORS[p.color].name}${dead ? ' ✝' : ''}</div></div>`;
    }).join('');
  }
  function closePanels() { $('invPanel').classList.add('hidden'); closeDetail(); closeShop(); $('bigMap').classList.add('hidden'); }

  function drawMapOn(c, size) {
    c.imageSmoothingEnabled = false;
    c.clearRect(0, 0, size, size);
    c.drawImage(base, 0, 0, size, size);
    const k = size / 250;
    // ブロック
    const used = new Map((App.room ? App.room.players : []).map((p) => [p.color, p]));
    for (const b of MAP.blocks) { c.fillStyle = App.colorHex(b.ci); c.globalAlpha = used.has(b.ci) ? 1 : 0.35; c.fillRect(b.x * k, b.y * k, Math.max(3, 3 * k), Math.max(3, 3 * k)); }
    c.globalAlpha = 1;
    // 売人
    c.fillStyle = '#ffd54a'; c.strokeStyle = '#000'; c.lineWidth = 1;
    for (const d of MAP.dealers) { const x = d.x * k, y = d.y * k, r = Math.max(3, 3.2 * k); c.beginPath(); c.moveTo(x, y - r); c.lineTo(x + r, y); c.lineTo(x, y + r); c.lineTo(x - r, y); c.closePath(); c.fill(); c.stroke(); }
    // GPS
    if (G.gps) for (const q of G.gps) {
      const p = App.room && App.room.players.find((z) => z.id === q.i); if (!p) continue;
      c.fillStyle = App.colorHex(p.color); c.strokeStyle = '#fff'; c.lineWidth = 1.5; c.beginPath(); c.arc(q.x * k, q.y * k, Math.max(3.5, 3 * k), 0, 7); c.fill(); c.stroke();
    }
    // 自分
    const meP = App.room && App.room.players.find((z) => z.id === App.you);
    c.fillStyle = meP ? App.colorHex(meP.color) : '#fff'; c.strokeStyle = '#fff'; c.lineWidth = 2;
    c.beginPath(); c.arc(G.me.x * k, G.me.y * k, Math.max(4, 3.4 * k), 0, 7); c.fill(); c.stroke();
    if (size < 300) { c.strokeStyle = 'rgba(255,255,255,.8)'; c.lineWidth = 1; c.strokeRect((G.me.x - C.VIEW_W / 2) * k, (G.me.y - C.VIEW_H / 2) * k, C.VIEW_W * k, C.VIEW_H * k); }
  }

  // ---------- 入力 ----------
  G.input = { mx: 0, my: 0, dash: false };
  const typing = (e) => e.target && (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA');
  const weaponNow = () => (G.snap ? G.snap.me.weapons[G.snap.me.slot] : null);

  // 近接攻撃は、クリックした瞬間にこちらの画面でも斬撃を出す(サーバーの返事を待たない)
  function predictSwing() {
    const s = G.snap; if (!s || !s.me.alive || s.me.stun > 0) return;
    const w = weaponNow();
    if (w === 'bow' || w === 'stun') return;
    const now = performance.now(), cd = w ? 800 : 600;
    if (now - (G.lastSwingAt || 0) < cd - 40) return;
    G.lastSwingAt = now;
    G.fx.push({ k: 'swing', x: G.me.x, y: G.me.y, a: G.aim, r: w ? C.MELEE_WEAPON : C.MELEE_FIST, w: w || 'fist', t0: now, self: 1 });
  }
  function sendAtk(d) { if (d === 'down') predictSwing(); App.send({ t: 'atk', d, aim: G.aim }); }
  function stopAttackRepeat() { if (G.atkTimer) { clearInterval(G.atkTimer); G.atkTimer = null; } G.atkSrc.clear(); }
  function atkDown(src) {
    if (!G.active || !G.snap || !G.snap.me.alive || (G.ph !== 'morning' && G.ph !== 'night')) return;
    if (G.atkSrc.has(src)) return;
    const first = G.atkSrc.size === 0;
    G.atkSrc.add(src);
    if (!first) return;
    sendAtk('down');
    if (weaponNow() !== 'bow') G.atkTimer = setInterval(() => { if (weaponNow() !== 'bow') sendAtk('down'); }, 120);
  }
  function atkUp(src) {
    if (!G.atkSrc.has(src)) return;
    G.atkSrc.delete(src);
    if (G.atkSrc.size === 0) { if (G.atkTimer) { clearInterval(G.atkTimer); G.atkTimer = null; } sendAtk('up'); }
  }

  function updateAimFromMouse() {
    const r = cv.getBoundingClientRect();
    G.aim = Math.atan2(G.mouse.y - (r.top + r.height / 2), G.mouse.x - (r.left + r.width / 2));
  }
  window.addEventListener('mousemove', (e) => { G.mouse.x = e.clientX; G.mouse.y = e.clientY; if (G.active) updateAimFromMouse(); });
  cv.addEventListener('mousedown', (e) => {
    if (!G.active) return;
    G.mouse.x = e.clientX; G.mouse.y = e.clientY; updateAimFromMouse();
    if (e.button === 0) atkDown('mouse');
    else if (e.button === 2) G.showRange = !G.showRange;
    e.preventDefault();
  });
  window.addEventListener('mouseup', (e) => { if (e.button === 0) atkUp('mouse'); });
  $('game').addEventListener('contextmenu', (e) => e.preventDefault());

  window.addEventListener('keydown', (e) => {
    if (!G.active || typing(e)) { if (G.active && e.key === 'Escape') closePanels(); return; }
    const k = e.key.toLowerCase();
    if (e.key === 'Tab') { e.preventDefault(); if ($('rosterPanel').classList.contains('hidden')) { renderRoster(); $('rosterPanel').classList.remove('hidden'); } return; }
    if (e.repeat) { if (['w', 'a', 's', 'd', ' '].includes(k)) e.preventDefault(); return; }
    if (['w', 'a', 's', 'd', ' ', 'arrowup', 'arrowdown', 'arrowleft', 'arrowright'].includes(k)) { G.keys[k] = true; e.preventDefault(); return; }
    switch (k) {
      case 'e': if (G.snap && G.snap.me.alive) toggleInv(); break;
      case 'q': $('bigMap').classList.toggle('hidden'); break;
      case 'f': if (G.shopOpen) closeShop(); else App.send({ t: 'interact' }); break;
      case 'r': atkDown('key'); break;
      case 'c': G.showRange = !G.showRange; break;
      case '1': case '2': case '3': { const n = +k - 1; App.send({ t: 'slot', n }); if (G.snap) { G.snap.me.slot = n; G.slotKey = ''; updateHud(); } break; }
      case 'escape': closePanels(); break;
    }
  });
  window.addEventListener('keyup', (e) => {
    const k = e.key.toLowerCase();
    if (e.key === 'Tab') { $('rosterPanel').classList.add('hidden'); return; }
    delete G.keys[k];
    if (k === 'r') atkUp('key');
  });
  window.addEventListener('blur', () => { G.keys = {}; stopAttackRepeat(); if (G.active) sendAtk('up'); });

  function readInput() {
    const k = G.keys;
    let mx = (k.d || k.arrowright ? 1 : 0) - (k.a || k.arrowleft ? 1 : 0);
    let my = (k.s || k.arrowdown ? 1 : 0) - (k.w || k.arrowup ? 1 : 0);
    const len = Math.hypot(mx, my); if (len > 0) { mx /= len; my /= len; }
    return { mx, my, dash: !!k[' '] };
  }
  setInterval(() => {
    if (!G.active) return;
    G.input = readInput();
    const i = G.input, l = G.lastSent, now = performance.now();
    const changed = !l || l.mx !== i.mx || l.my !== i.my || l.dash !== i.dash;
    const aimMoved = !l || Math.abs(Math.atan2(Math.sin(G.aim - l.aim), Math.cos(G.aim - l.aim))) > 0.04;
    if (changed || (aimMoved && now - G.lastSentAt > 60) || now - G.lastSentAt > 1000) {
      App.send({ t: 'in', mx: +i.mx.toFixed(3), my: +i.my.toFixed(3), dash: i.dash, aim: +G.aim.toFixed(3) });
      G.lastSent = { ...i, aim: G.aim }; G.lastSentAt = now;
    }
  }, 33);

  // ---------- 描画ヘルパー ----------
  const PAL = {
    [T.ROAD]: ['#3b3e4a', '#3d404c', '#393c47', '#3e414d'], [T.SIDEWALK]: ['#77747d', '#7b7881', '#726f78', '#7e7b84'],
    [T.GRASS]: ['#2f5d37', '#2c5834', '#326339', '#2e5b36'], [T.TREE]: ['#2f5d37', '#2c5834', '#326339', '#2e5b36'],
    [T.FIELD]: ['#3c8142', '#3a7d40', '#3e8545', '#3b7f42'], [T.FLOOR]: ['#cdb894', '#c9b48f', '#d1bc98', '#cbb690'],
    [T.WOOD]: ['#b9834d', '#b27c47', '#bf8953', '#b68050'],
    [T.WATER]: ['#2f6fb8', '#2c6bb2', '#3274be', '#2e6db5'], [T.COBBLE]: ['#7d7b80', '#85838a', '#77757b', '#807e84'],
    [T.BRICKG]: ['#a65a46', '#a05540', '#ac5f4a', '#a3584a'],
  };
  const ROOF = { [T.SHOP1]: '#c0504d', [T.SHOP2]: '#4a7fc0', [T.SHOP3]: '#c7a23c', [T.SHOP4]: '#4aa07a', [T.WALL]: '#e6dfcf', [T.STONEW]: '#9a9da6', [T.BRICKW]: '#b5543a' };
  const FRONT = { [T.SHOP1]: '#7d2a2a', [T.SHOP2]: '#27487a', [T.SHOP3]: '#7a6218', [T.SHOP4]: '#256146', [T.WALL]: '#a89f8d', [T.STONEW]: '#5f626b', [T.BRICKW]: '#7a3524' };
  const AWN = [['#e8564f', '#fff'], ['#4f8fe8', '#fff'], ['#f0b53a', '#fff'], ['#3fbf8a', '#fff']];
  const solid = (x, y) => world.isSolidTile(x, y);

  function shade(hex, f) {
    const n = parseInt(hex.slice(1), 16);
    const r = Math.min(255, ((n >> 16) & 255) * f) | 0, g = Math.min(255, ((n >> 8) & 255) * f) | 0, b = Math.min(255, (n & 255) * f) | 0;
    return `rgb(${r},${g},${b})`;
  }
  const outlineFor = (hex) => (hex === '#f3f3f3' ? '#777' : hex === '#26282c' ? '#cfcfcf' : '#111');

  // ---------- メイン描画 ----------
  let tmr = 0;
  function frame(now) {
    if (!G.running) return;
    requestAnimationFrame(frame);
    if (!G.active) { return; }
    const dt = Math.min(0.1, (now - G.lastT) / 1000); G.lastT = now; tmr = now;
    if (!G.snap) return;
    step(dt);
    render(now);
  }

  function step(dt) {
    const s = G.snap, me = s.me;
    const canMove = s.ph === 'morning' || s.ph === 'night';
    const i = G.input;
    if (canMove && (i.mx || i.my) && me.stun <= 0) {
      let speed = C.WALK;
      if (!me.alive) speed = C.GHOST_SPEED;
      else if (i.dash && (me.stam > 0.05 || me.inf > 0)) speed = C.DASH;
      world.slide(G.me, i.mx * speed * dt, i.my * speed * dt, C.RADIUS);
    }
    const f = 1 - Math.exp(-dt * 16);
    for (const e of G.pl.values()) { e.x += (e.tx - e.x) * f; e.y += (e.ty - e.y) * f; let da = Math.atan2(Math.sin(e.taim - e.aim), Math.cos(e.taim - e.aim)); e.aim += da * f; }
    for (const e of G.zb.values()) { e.x += (e.tx - e.x) * f; e.y += (e.ty - e.y) * f; e.a = e.ta; }
    updateAimFromMouse();
  }

  function render(now) {
    const ts = G.ts, W = G.cssW, H = G.cssH;
    ctx.setTransform(G.dpr, 0, 0, G.dpr, 0, 0);
    ctx.fillStyle = '#05060c'; ctx.fillRect(0, 0, W, H);
    const cx = G.me.x, cy = G.me.y;
    const sx = (x) => (x - cx) * ts + W / 2, sy = (y) => (y - cy) * ts + H / 2;
    const x0 = Math.floor(cx - C.VIEW_W / 2 - 1), x1 = Math.ceil(cx + C.VIEW_W / 2 + 1), y0 = Math.floor(cy - C.VIEW_H / 2 - 1), y1 = Math.ceil(cy + C.VIEW_H / 2 + 1);
    const night = G.ph === 'night';

    // --- タイル ---
    for (let ty = y0; ty <= y1; ty++) for (let tx = x0; tx <= x1; tx++) {
      if (tx < 0 || ty < 0 || tx >= 250 || ty >= 250) continue;
      const t0 = world.tileAt(tx, ty), px = sx(tx), py = sy(ty);
      // 木・岩・ブッシュの下には地面を描く
      const t = (t0 === T.TREE || t0 === T.ROCK || t0 === T.BUSH) ? (MAP.ground[ty * 250 + tx] || T.GRASS) : t0;
      const hsh = S.hash2(tx, ty, 1);
      if (PAL[t]) { ctx.fillStyle = PAL[t][(hsh * 4) | 0]; ctx.fillRect(px, py, ts + 1, ts + 1); }
      else if (t === T.PLAZA) { ctx.fillStyle = (tx + ty) & 1 ? '#8c8174' : '#968b7d'; ctx.fillRect(px, py, ts + 1, ts + 1); }
      else if (ROOF[t]) {
        ctx.fillStyle = ROOF[t]; ctx.fillRect(px, py, ts + 1, ts + 1);
        if (t !== T.WALL) { ctx.fillStyle = 'rgba(0,0,0,.08)'; if ((tx + ty) & 1) ctx.fillRect(px, py, ts + 1, ts + 1); }
        if (!solid(tx, ty + 1)) { ctx.fillStyle = FRONT[t]; ctx.fillRect(px, py + ts * 0.55, ts + 1, ts * 0.45 + 1); }
      }
      // 地面の装飾
      if (t === T.ROAD && hsh > 0.985) { ctx.fillStyle = 'rgba(255,255,255,.07)'; ctx.fillRect(px + ts * .2, py + ts * .4, ts * .5, ts * .08); }
      if (t === T.SIDEWALK) { ctx.strokeStyle = 'rgba(0,0,0,.18)'; ctx.lineWidth = 1; ctx.strokeRect(px + .5, py + .5, ts, ts); }
      if (t === T.WOOD) { ctx.fillStyle = 'rgba(0,0,0,.12)'; ctx.fillRect(px, py + ts - 1, ts, 1); if (tx % 12 === 0) { ctx.fillStyle = 'rgba(255,255,255,.6)'; ctx.fillRect(px, py, 2, ts); } }
      if (t === T.FIELD && ty % 6 < 3) { ctx.fillStyle = 'rgba(255,255,255,.05)'; ctx.fillRect(px, py, ts + 1, ts + 1); }
      if (t === T.FLOOR) { ctx.fillStyle = 'rgba(0,0,0,.06)'; ctx.fillRect(px, py + ts - 1, ts, 1); ctx.fillRect(px + ts - 1, py, 1, ts); }
      if (t === T.WATER) { const wv = Math.sin(now / 700 + tx * 0.8 + ty * 0.6); ctx.fillStyle = `rgba(255,255,255,${0.07 + 0.06 * wv})`; ctx.fillRect(px + ts * .1, py + ts * (.35 + .1 * wv), ts * .6, Math.max(1, ts * .07)); }
      if (t === T.COBBLE) { ctx.strokeStyle = 'rgba(0,0,0,.25)'; ctx.lineWidth = 1; ctx.beginPath(); ctx.arc(px + ts * .3, py + ts * .3, ts * .26, 0, 7); ctx.arc(px + ts * .72, py + ts * .68, ts * .24, 0, 7); ctx.stroke(); }
      if (t === T.BRICKG) { ctx.fillStyle = 'rgba(0,0,0,.22)'; ctx.fillRect(px, py + ts * .5 - .5, ts, 1); ctx.fillRect(px + (ty & 1 ? ts * .25 : ts * .75), py, 1, ts * .5); ctx.fillRect(px + (ty & 1 ? ts * .75 : ts * .25), py + ts * .5, 1, ts * .5); }
      if (t === T.STONEW || t === T.BRICKW) { ctx.strokeStyle = 'rgba(0,0,0,.28)'; ctx.lineWidth = 1; ctx.strokeRect(px + .5, py + .5, ts, ts * .5); ctx.strokeRect(px + .5 + (tx & 1 ? ts * .5 : 0), py + ts * .5, ts * .5, ts * .5); }
      if (t0 === T.TREE) { ctx.fillStyle = '#5b3a1e'; ctx.fillRect(px + ts * .42, py + ts * .5, ts * .16, ts * .4); }
      if (t0 === T.ROCK) {
        ctx.fillStyle = 'rgba(0,0,0,.3)'; ctx.beginPath(); ctx.ellipse(px + ts * .5, py + ts * .85, ts * .42, ts * .13, 0, 0, 7); ctx.fill();
        ctx.fillStyle = '#80848c'; ctx.strokeStyle = '#3d4047'; ctx.lineWidth = 1.5;
        ctx.beginPath(); ctx.moveTo(px + ts * .1, py + ts * .85); ctx.lineTo(px + ts * .05, py + ts * .5); ctx.lineTo(px + ts * .3, py + ts * .15); ctx.lineTo(px + ts * .7, py + ts * .12); ctx.lineTo(px + ts * .95, py + ts * .5); ctx.lineTo(px + ts * .9, py + ts * .85); ctx.closePath(); ctx.fill(); ctx.stroke();
        ctx.fillStyle = 'rgba(255,255,255,.3)'; ctx.beginPath(); ctx.moveTo(px + ts * .3, py + ts * .2); ctx.lineTo(px + ts * .65, py + ts * .18); ctx.lineTo(px + ts * .5, py + ts * .45); ctx.lineTo(px + ts * .22, py + ts * .5); ctx.fill();
      }
    }
    // 商店の正面(日よけ・看板・窓・ドア)
    for (const b of (MAP.buildings || [])) {
      if (b.x1 < x0 || b.x0 > x1 || b.y1 < y0 || b.y0 > y1) continue;
      const w = b.x1 - b.x0 + 1, px = sx(b.x0), py = sy(b.y1 - 1);
      const aw = AWN[b.kind];
      ctx.fillStyle = '#262a3a'; ctx.fillRect(px, py, w * ts, 2 * ts);
      for (let i = 0; i < w; i++) { ctx.fillStyle = i & 1 ? aw[1] : aw[0]; ctx.fillRect(px + i * ts, py, ts + 1, ts * 0.6); }
      ctx.fillStyle = 'rgba(0,0,0,.25)'; ctx.fillRect(px, py + ts * .6, w * ts, ts * .12);
      ctx.fillStyle = '#fff6d8'; ctx.font = `800 ${ts * 0.62}px sans-serif`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText(b.name, px + (w * ts) / 2, py + ts * 1.0);
      const doorX = b.x0 + Math.floor(w / 2);
      for (let i = 1; i < w - 1; i++) {
        const gx = b.x0 + i;
        if (Math.abs(gx - doorX) <= 0) { ctx.fillStyle = '#6a4222'; ctx.fillRect(sx(gx) + ts * .1, py + ts * 1.15, ts * .8, ts * .85); }
        else { ctx.fillStyle = (gx + b.y0) % 3 ? '#ffd88a' : '#9fd3ff'; ctx.fillRect(sx(gx) + ts * .15, py + ts * 1.2, ts * .7, ts * .55); }
      }
    }

    // --- イメージカラーブロック ---
    const players = App.room ? App.room.players : [];
    const byColor = new Map(players.map((p) => [p.color, p]));
    const pulse = 0.55 + 0.25 * Math.sin(now / 350);
    for (const b of MAP.blocks) {
      if (b.x + 3 < x0 || b.x > x1 || b.y + 3 < y0 || b.y > y1) continue;
      const hex = App.colorHex(b.ci), p = byColor.get(b.ci), px = sx(b.x), py = sy(b.y);
      ctx.save();
      ctx.globalAlpha = p ? 1 : 0.35;
      ctx.fillStyle = hex; ctx.fillRect(px, py, 3 * ts, 3 * ts);
      ctx.strokeStyle = 'rgba(255,255,255,.75)'; ctx.lineWidth = 2; ctx.strokeRect(px + 1, py + 1, 3 * ts - 2, 3 * ts - 2);
      ctx.restore();
      if (p) {
        ctx.fillStyle = 'rgba(0,0,0,.55)'; ctx.font = `700 ${ts * .42}px sans-serif`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        ctx.fillStyle = hex === '#f3f3f3' || hex === '#f6d51f' || hex === '#9be22b' || hex === '#4fd3f2' ? 'rgba(0,0,0,.6)' : 'rgba(255,255,255,.85)';
        ctx.fillText(p.name, px + 1.5 * ts, py + 1.5 * ts, 2.8 * ts);
      }
    }

    // --- 墓・ドロップ ---
    const view = (x, y, m) => x > x0 - (m || 1) && x < x1 + (m || 1) && y > y0 - (m || 1) && y < y1 + (m || 1);
    if (G.snap.co) for (const c of G.snap.co) {
      const px = sx(c.x), py = sy(c.y);
      ctx.fillStyle = 'rgba(0,0,0,.35)'; ctx.beginPath(); ctx.ellipse(px, py + ts * .35, ts * .38, ts * .14, 0, 0, 7); ctx.fill();
      ctx.fillStyle = '#9a9aa6'; ctx.beginPath(); ctx.moveTo(px - ts * .3, py + ts * .35); ctx.lineTo(px - ts * .3, py - ts * .15); ctx.arc(px, py - ts * .15, ts * .3, Math.PI, 0); ctx.lineTo(px + ts * .3, py + ts * .35); ctx.fill();
      ctx.fillStyle = App.colorHex(c.color); ctx.fillRect(px - ts * .3, py + ts * .2, ts * .6, ts * .1);
      ctx.fillStyle = '#333'; ctx.fillRect(px - ts * .04, py - ts * .3, ts * .08, ts * .3); ctx.fillRect(px - ts * .14, py - ts * .22, ts * .28, ts * .07);
      label(c.name, px, py - ts * .55, 0.5, 'rgba(255,255,255,.75)');
    }
    for (const d of G.snap.dr) {
      const px = sx(d.x), py = sy(d.y), bob = Math.sin(now / 300 + d.id) * ts * .05;
      ctx.fillStyle = 'rgba(0,0,0,.3)'; ctx.beginPath(); ctx.ellipse(px, py + ts * .3, ts * .3, ts * .1, 0, 0, 7); ctx.fill();
      if (d.kind === 'gold') {
        ctx.fillStyle = '#f2c22e'; ctx.strokeStyle = '#8a6200'; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(px, py + bob, ts * .3, 0, 7); ctx.fill(); ctx.stroke();
        ctx.fillStyle = '#7a5200'; ctx.font = `900 ${ts * .38}px sans-serif`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText('G', px, py + bob + 1);
        if (d.amount > 1) label(`${d.amount}G`, px, py - ts * .55, 0.5, '#ffe27a');
      } else {
        ctx.fillStyle = 'rgba(255,255,255,.18)'; ctx.beginPath(); ctx.arc(px, py + bob, ts * .42, 0, 7); ctx.fill();
        const im = IMG[S.ITEMS[d.item.id].icon]; if (im.complete) ctx.drawImage(im, px - ts * .38, py + bob - ts * .38, ts * .76, ts * .76);
        if (d.item.n > 1) label(`×${d.item.n}`, px + ts * .3, py + ts * .3, 0.45, '#ffe08a');
      }
    }

    // --- 売人 ---
    for (const d of MAP.dealers) {
      if (!view(d.x, d.y, 3)) continue;
      const px = sx(d.x), py = sy(d.y);
      ctx.fillStyle = 'rgba(0,0,0,.35)'; ctx.beginPath(); ctx.ellipse(px, py + ts * .55, ts * .7, ts * .22, 0, 0, 7); ctx.fill();
      ctx.fillStyle = '#7b4a24'; ctx.fillRect(px - ts * 1.2, py + ts * .15, ts * 2.4, ts * .75);
      for (let i = 0; i < 6; i++) { ctx.fillStyle = i & 1 ? '#fff' : '#d33a3a'; ctx.fillRect(px - ts * 1.2 + i * ts * .4, py + ts * .05, ts * .4 + 1, ts * .22); }
      ctx.fillStyle = '#4a2b8c'; ctx.beginPath(); ctx.arc(px, py - ts * .2, ts * .42, 0, 7); ctx.fill(); ctx.strokeStyle = '#111'; ctx.lineWidth = 2; ctx.stroke();
      ctx.fillStyle = '#ffd54a'; ctx.beginPath(); ctx.ellipse(px, py - ts * .45, ts * .62, ts * .2, 0, 0, 7); ctx.fill(); ctx.fillRect(px - ts * .3, py - ts * .75, ts * .6, ts * .35);
      ctx.fillStyle = '#fff'; ctx.fillRect(px - ts * .18, py - ts * .2, ts * .08, ts * .08); ctx.fillRect(px + ts * .1, py - ts * .2, ts * .08, ts * .08);
      label('売人', px, py - ts * 1.1, 0.6, '#ffd54a');
      if (Math.hypot(d.x - G.me.x, d.y - G.me.y) <= C.DEALER_RANGE && !G.ghost) label('[F] 取引', px, py - ts * 1.6, 0.55, '#fff');
    }

    // --- ゾンビ ---
    for (const z of G.zb.values()) {
      if (!view(z.x, z.y)) continue;
      const px = sx(z.x), py = sy(z.y);
      ctx.fillStyle = 'rgba(0,0,0,.35)'; ctx.beginPath(); ctx.ellipse(px, py + ts * .3, ts * .35, ts * .12, 0, 0, 7); ctx.fill();
      ctx.fillStyle = z.st ? '#8aa0a0' : '#5c8a3f'; ctx.strokeStyle = '#1d3314'; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(px, py, ts * .38, 0, 7); ctx.fill(); ctx.stroke();
      const ca = Math.cos(z.a), sa = Math.sin(z.a);
      ctx.fillStyle = '#6fa04c'; ctx.beginPath(); ctx.arc(px + ca * ts * .5 - sa * ts * .22, py + sa * ts * .5 + ca * ts * .22, ts * .12, 0, 7); ctx.arc(px + ca * ts * .5 + sa * ts * .22, py + sa * ts * .5 - ca * ts * .22, ts * .12, 0, 7); ctx.fill();
      ctx.fillStyle = '#ff3b3b'; ctx.beginPath(); ctx.arc(px + ca * ts * .18 - sa * ts * .12, py + sa * ts * .18 + ca * ts * .12, ts * .05, 0, 7); ctx.arc(px + ca * ts * .18 + sa * ts * .12, py + sa * ts * .18 - ca * ts * .12, ts * .05, 0, 7); ctx.fill();
      for (let i = 0; i < 2; i++) { ctx.fillStyle = i < z.hp ? '#ff5a5a' : '#442'; ctx.fillRect(px - ts * .2 + i * ts * .22, py - ts * .55, ts * .18, ts * .07); }
    }

    // --- プレイヤー(y順) ---
    const list = [];
    const meP = players.find((p) => p.id === App.you);
    const sm = G.snap.me;
    list.push({ self: true, x: G.me.x, y: G.me.y, aim: G.aim, color: meP ? meP.color : 0, name: meP ? meP.name : '', hp: sm.hp, w: sm.weapons[sm.slot] || '', st: sm.stun > 0, ch: sm.ch, alive: sm.alive, invis: sm.invis > 0 });
    for (const [id, e] of G.pl) { const p = players.find((q) => q.id === id); if (p) list.push({ x: e.x, y: e.y, aim: e.aim, color: p.color, name: p.name, hp: e.hp, w: e.w, st: e.st, ch: e.ch, alive: true }); }
    list.sort((a, b) => a.y - b.y);
    for (const e of list) drawPerson(e, sx, sy, ts, now);

    // --- エフェクト ---
    drawFx(now, sx, sy, ts);

    // --- 木の葉 ---
    for (let ty = y0; ty <= y1; ty++) for (let tx = x0; tx <= x1; tx++) {
      if (world.tileAt(tx, ty) !== T.TREE) continue;
      const px = sx(tx) + ts / 2, py = sy(ty) + ts * .35;
      ctx.fillStyle = '#1b4a2a'; ctx.beginPath(); ctx.arc(px, py, ts * .95, 0, 7); ctx.fill();
      ctx.fillStyle = '#24603a'; ctx.beginPath(); ctx.arc(px - ts * .2, py - ts * .2, ts * .6, 0, 7); ctx.fill();
      ctx.fillStyle = '#2f7a49'; ctx.beginPath(); ctx.arc(px - ts * .3, py - ts * .3, ts * .28, 0, 7); ctx.fill();
    }

    // --- ブッシュ(中に入ると外から見えない。入っている本人には半透明) ---
    const inBush = world.isBush(G.me.x, G.me.y);
    ctx.save(); ctx.globalAlpha = inBush ? 0.55 : 1;
    for (let ty = y0; ty <= y1; ty++) for (let tx = x0; tx <= x1; tx++) {
      if (world.tileAt(tx, ty) !== T.BUSH) continue;
      const px = sx(tx) + ts / 2, py = sy(ty) + ts / 2, hh = S.hash2(tx, ty, 77);
      ctx.fillStyle = '#16582c'; ctx.beginPath(); ctx.arc(px, py, ts * .66, 0, 7); ctx.fill();
      ctx.fillStyle = '#1f7a3c'; ctx.beginPath(); ctx.arc(px - ts * .12, py - ts * .1, ts * .5, 0, 7); ctx.fill();
      ctx.fillStyle = '#2f9a52'; ctx.beginPath(); ctx.arc(px - ts * .22 + hh * ts * .2, py - ts * .22, ts * .2, 0, 7); ctx.fill();
      if (hh > .8) { ctx.fillStyle = '#ff7a9a'; ctx.beginPath(); ctx.arc(px + ts * .2, py + ts * .15, ts * .07, 0, 7); ctx.fill(); }
    }
    ctx.restore();

    // --- 攻撃範囲 ---
    if (G.showRange && sm.alive) drawRange(sx, sy, ts);

    // --- 夜の暗がり ---
    if (night) {
      const g = ctx.createRadialGradient(W / 2, H / 2, ts * 7, W / 2, H / 2, ts * 29);
      g.addColorStop(0, 'rgba(6,8,34,0.28)'); g.addColorStop(1, 'rgba(3,4,20,0.86)');
      ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
    } else if (G.ph === 'countdown') { ctx.fillStyle = 'rgba(0,0,0,.15)'; ctx.fillRect(0, 0, W, H); }

    // --- ブロックの光(生死にかかわらず参加者) ---
    ctx.save(); ctx.globalCompositeOperation = 'lighter';
    for (const b of MAP.blocks) {
      if (!byColor.has(b.ci) || b.x + 3 < x0 - 2 || b.x > x1 + 2 || b.y + 3 < y0 - 2 || b.y > y1 + 2) continue;
      const hex = App.colorHex(b.ci);
      ctx.shadowColor = hex; ctx.shadowBlur = ts * (1.4 + .6 * Math.sin(now / 400)); ctx.strokeStyle = hex; ctx.globalAlpha = pulse; ctx.lineWidth = ts * .14;
      ctx.strokeRect(sx(b.x) - ts * .08, sy(b.y) - ts * .08, 3 * ts + ts * .16, 3 * ts + ts * .16);
    }
    ctx.restore();

    // --- 名前・HP ---
    for (const e of list) {
      if (!e.alive && !e.self) continue;
      const px = sx(e.x), py = sy(e.y);
      label(e.name, px, py - ts * 1.28, 0.55, e.self ? '#ffe08a' : '#fff');
      const w = ts * 1.3, hp = Math.max(0, e.hp) / C.HP;
      ctx.fillStyle = 'rgba(0,0,0,.65)'; ctx.fillRect(px - w / 2 - 1, py - ts * 1.08, w + 2, ts * .2);
      ctx.fillStyle = hp > .5 ? '#4ade80' : hp > .25 ? '#facc15' : '#ef4444'; ctx.fillRect(px - w / 2, py - ts * 1.06, w * hp, ts * .16);
      label(`${Math.ceil(e.hp)}`, px + w / 2 + ts * .3, py - ts * .97, 0.4, '#fff');
    }
    // GPS表示
    if (G.gps) for (const q of G.gps) {
      const p = players.find((z) => z.id === q.i); if (!p) continue;
      const px = sx(q.x), py = sy(q.y), hex = App.colorHex(p.color);
      if (px > 10 && px < W - 10 && py > 10 && py < H - 10) {
        ctx.strokeStyle = hex; ctx.lineWidth = 3; ctx.beginPath(); ctx.arc(px, py, ts * (.75 + .1 * Math.sin(now / 200)), 0, 7); ctx.stroke();
        label(p.name, px, py + ts * 1.1, 0.45, hex);
      } else {
        const ang = Math.atan2(py - H / 2, px - W / 2), ex = Math.max(20, Math.min(W - 20, px)), ey = Math.max(20, Math.min(H - 20, py));
        ctx.save(); ctx.translate(ex, ey); ctx.rotate(ang); ctx.fillStyle = hex; ctx.strokeStyle = '#fff'; ctx.lineWidth = 2;
        ctx.beginPath(); ctx.moveTo(10, 0); ctx.lineTo(-8, -8); ctx.lineTo(-8, 8); ctx.closePath(); ctx.fill(); ctx.stroke(); ctx.restore();
      }
    }
    // ポップアップ文字
    G.popups = G.popups.filter((p) => now - p.t0 < 1000);
    for (const p of G.popups) { const a = (now - p.t0) / 1000; ctx.globalAlpha = 1 - a; label(p.txt, sx(p.x), sy(p.y) - a * ts, 0.7, p.c); ctx.globalAlpha = 1; }

    // ミニマップ
    drawMapOn(miniCtx, 180);
    if (!$('bigMap').classList.contains('hidden')) drawMapOn(bigCtx, 760);
  }

  function label(text, x, y, scale, color) {
    const fs = Math.max(10, G.ts * scale);
    ctx.font = `800 ${fs}px "Hiragino Kaku Gothic ProN","Yu Gothic",Meiryo,sans-serif`;
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.lineJoin = 'round'; ctx.lineWidth = Math.max(3, fs * .22); ctx.strokeStyle = 'rgba(0,0,0,.85)';
    ctx.strokeText(text, x, y); ctx.fillStyle = color; ctx.fillText(text, x, y);
  }

  function drawPerson(e, sx, sy, ts, now) {
    const px = sx(e.x), py = sy(e.y), hex = App.colorHex(e.color), r = ts * 0.42;
    ctx.save();
    if (e.self && !e.alive) {
      // ゴースト
      ctx.globalAlpha = .6; ctx.fillStyle = '#e8ecff';
      ctx.beginPath(); ctx.arc(px, py - ts * .05, r, Math.PI, 0); ctx.lineTo(px + r, py + r); for (let i = 0; i < 4; i++) ctx.lineTo(px + r - (i + .5) * r / 2, py + r * (i & 1 ? 1 : .65)); ctx.lineTo(px - r, py + r); ctx.closePath(); ctx.fill();
      ctx.fillStyle = '#334'; ctx.beginPath(); ctx.arc(px - r * .35, py - r * .1, r * .14, 0, 7); ctx.arc(px + r * .35, py - r * .1, r * .14, 0, 7); ctx.fill();
      ctx.restore(); return;
    }
    if (e.self && e.invis) ctx.globalAlpha = .35;
    ctx.fillStyle = 'rgba(0,0,0,.4)'; ctx.beginPath(); ctx.ellipse(px, py + r * .8, r * .95, r * .35, 0, 0, 7); ctx.fill();
    const ca = Math.cos(e.aim), sa = Math.sin(e.aim);
    // 体
    ctx.fillStyle = hex; ctx.strokeStyle = outlineFor(hex); ctx.lineWidth = 2.5;
    ctx.beginPath(); ctx.arc(px, py, r, 0, 7); ctx.fill(); ctx.stroke();
    ctx.fillStyle = 'rgba(255,255,255,.25)'; ctx.beginPath(); ctx.arc(px - r * .3, py - r * .35, r * .45, 0, 7); ctx.fill();
    // 顔(向き)
    ctx.fillStyle = '#ffe0c2'; ctx.beginPath(); ctx.arc(px + ca * r * .25, py + sa * r * .25, r * .62, 0, 7); ctx.fill(); ctx.strokeStyle = outlineFor(hex); ctx.lineWidth = 1.5; ctx.stroke();
    ctx.fillStyle = '#222';
    const ex = ca * r * .5, ey = sa * r * .5, ox = -sa * r * .22, oy = ca * r * .22;
    ctx.beginPath(); ctx.arc(px + ex + ox, py + ey + oy, r * .09, 0, 7); ctx.arc(px + ex - ox, py + ey - oy, r * .09, 0, 7); ctx.fill();
    // 手と武器
    let swing = 0;
    for (const f of G.fx) if (f.k === 'swing' && Math.abs(f.x - e.x) < .6 && Math.abs(f.y - e.y) < .6) { const t = (now - f.t0) / 180; if (t < 1) swing = Math.sin(t * Math.PI) * 0.9; }
    const hang = e.aim + 0.7 - swing * 1.4;
    const hx = px + Math.cos(hang) * r * 1.15, hy = py + Math.sin(hang) * r * 1.15;
    ctx.fillStyle = '#ffe0c2'; ctx.strokeStyle = '#333'; ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.arc(hx, hy, r * .3, 0, 7); ctx.fill(); ctx.stroke();
    ctx.beginPath(); ctx.arc(px + Math.cos(e.aim - .7) * r * 1.15, py + Math.sin(e.aim - .7) * r * 1.15, r * .3, 0, 7); ctx.fill(); ctx.stroke();
    if (e.w) {
      const im = IMG[S.WEAPONS[e.w].icon];
      if (im.complete) {
        ctx.save(); ctx.translate(hx + ca * ts * .25, hy + sa * ts * .25); ctx.rotate(e.aim + Math.PI / 4 + (e.w === 'bow' ? -Math.PI / 4 : 0) - swing);
        const sz = ts * 1.0; ctx.drawImage(im, -sz / 2, -sz / 2, sz, sz); ctx.restore();
      }
    }
    if (e.st) {
      ctx.globalAlpha = 1; ctx.fillStyle = '#ffe14a'; ctx.font = `900 ${ts * .6}px sans-serif`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText('⚡', px + Math.cos(now / 150) * ts * .4, py - ts * .7);
    }
    if (e.ch) {
      ctx.globalAlpha = .9; ctx.strokeStyle = '#fff'; ctx.lineWidth = 2; ctx.setLineDash([6, 6]);
      ctx.beginPath(); ctx.moveTo(px, py); ctx.lineTo(px + ca * ts * 4, py + sa * ts * 4); ctx.stroke(); ctx.setLineDash([]);
    }
    ctx.restore();
  }

  function drawFx(now, sx, sy, ts) {
    G.fx = G.fx.filter((f) => now - f.t0 < 900);
    for (const f of G.fx) {
      const a = now - f.t0;
      if (f.k === 'swing' && a < 260) {
        // 自分から前方へ、弧を描く斬撃を一回飛ばす
        const t = a / 260, ease = 1 - (1 - t) * (1 - t);
        const px = sx(f.x), py = sy(f.y), R = f.r * ts * (0.18 + 0.82 * ease);
        const th = 0.95 - 0.35 * t, thick = ts * (0.95 - 0.55 * t);
        const col = f.w === 'axe' ? '255,120,120' : f.w === 'cross' ? '255,240,150' : '235,245,255';
        const ca = Math.cos(f.a), sa = Math.sin(f.a);
        const p1x = px + Math.cos(f.a - th) * R, p1y = py + Math.sin(f.a - th) * R, p2x = px + Math.cos(f.a + th) * R, p2y = py + Math.sin(f.a + th) * R;
        const chord = R * Math.cos(th), ro = R + thick / 2, ri = Math.max(chord + 1, R - thick / 2);
        const co = 2 * ro - chord, ci = 2 * ri - chord;
        ctx.save(); ctx.globalAlpha = Math.pow(1 - t, 0.8); ctx.fillStyle = `rgba(${col},0.95)`;
        ctx.shadowColor = `rgba(${col},1)`; ctx.shadowBlur = ts * 0.9;
        ctx.beginPath(); ctx.moveTo(p1x, p1y);
        ctx.quadraticCurveTo(px + ca * co, py + sa * co, p2x, p2y);
        ctx.quadraticCurveTo(px + ca * ci, py + sa * ci, p1x, p1y);
        ctx.closePath(); ctx.fill(); ctx.restore();
      } else if (f.k === 'shot' && a < 260) {
        const t = a / 260; ctx.save(); ctx.globalAlpha = 1 - t; ctx.lineCap = 'round';
        ctx.strokeStyle = f.w === 'stun' ? '#6ab7ff' : '#fff3c0'; ctx.lineWidth = f.w === 'stun' ? ts * .25 : ts * .5;
        ctx.shadowColor = ctx.strokeStyle; ctx.shadowBlur = 12;
        ctx.beginPath(); ctx.moveTo(sx(f.x1), sy(f.y1)); ctx.lineTo(sx(f.x2), sy(f.y2)); ctx.stroke();
        if (f.w === 'stun') { ctx.lineWidth = 2; ctx.strokeStyle = '#fff'; ctx.beginPath(); const L = Math.hypot(f.x2 - f.x1, f.y2 - f.y1), n = Math.ceil(L * 2), ux = (f.x2 - f.x1) / (L || 1), uy = (f.y2 - f.y1) / (L || 1); ctx.moveTo(sx(f.x1), sy(f.y1)); for (let i = 1; i <= n; i++) { const o = (i & 1 ? 1 : -1) * .25; ctx.lineTo(sx(f.x1 + ux * i * .5 - uy * o), sy(f.y1 + uy * i * .5 + ux * o)); } ctx.stroke(); }
        ctx.restore();
      } else if (f.k === 'dmg') {
        const t = a / 800; if (t >= 1) continue; ctx.globalAlpha = 1 - t;
        label(f.n >= 99 ? 'KO!' : `-${f.n}`, sx(f.x), sy(f.y) - ts * (.9 + t), f.n >= 99 ? .8 : .65, f.n >= 99 ? '#ff6a3d' : '#ff5a5a'); ctx.globalAlpha = 1;
      } else if (f.k === 'zhit' && a < 200) {
        ctx.save(); ctx.globalAlpha = 1 - a / 200; ctx.strokeStyle = '#ff7070'; ctx.lineWidth = ts * .12; const px = sx(f.x) + Math.cos(f.a) * ts * .9, py = sy(f.y) + Math.sin(f.a) * ts * .9;
        ctx.beginPath(); ctx.moveTo(px - ts * .25, py - ts * .25); ctx.lineTo(px + ts * .25, py + ts * .25); ctx.moveTo(px + ts * .25, py - ts * .25); ctx.lineTo(px - ts * .25, py + ts * .25); ctx.stroke(); ctx.restore();
      } else if (f.k === 'stun' && a < 600) {
        ctx.save(); ctx.globalAlpha = 1 - a / 600; ctx.strokeStyle = '#7fc4ff'; ctx.lineWidth = 3; ctx.beginPath(); ctx.arc(sx(f.x), sy(f.y), ts * (.5 + a / 600 * .9), 0, 7); ctx.stroke(); ctx.restore();
      }
    }
  }

  function drawRange(sx, sy, ts) {
    const w = weaponNow(), px = sx(G.me.x), py = sy(G.me.y);
    ctx.save(); ctx.fillStyle = 'rgba(255,255,255,.14)'; ctx.strokeStyle = 'rgba(255,255,255,.7)'; ctx.lineWidth = 2; ctx.setLineDash([8, 6]);
    if (w === 'bow' || w === 'stun') {
      const len = world.rayLength(G.me.x, G.me.y, G.aim, w === 'bow' ? C.BOW_RANGE : C.STUN_RANGE) * ts, hw = ts * (w === 'bow' ? C.BOW_HALF_W : C.STUN_HALF_W);
      ctx.translate(px, py); ctx.rotate(G.aim); ctx.fillStyle = w === 'stun' ? 'rgba(106,183,255,.18)' : 'rgba(255,243,192,.16)';
      ctx.fillRect(0, -hw, len, hw * 2); ctx.strokeRect(0, -hw, len, hw * 2);
    } else {
      const rr = (w ? C.MELEE_WEAPON : C.MELEE_FIST) * ts;
      ctx.beginPath(); ctx.moveTo(px, py); ctx.arc(px, py, rr, G.aim - Math.PI / 3, G.aim + Math.PI / 3); ctx.closePath(); ctx.fill(); ctx.stroke();
    }
    ctx.restore();
  }
})();
