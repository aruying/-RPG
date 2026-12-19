/* 画面遷移・通信・ロビー/設定/役職/結果 */
(() => {
  'use strict';
  const S = window.Shared;
  const $ = (id) => document.getElementById(id);
  const App = (window.App = { ws: null, room: null, you: null, token: null, code: null, role: null, dead: new Set(), screen: 'home', wantResume: false });

  const LS = {
    get(k, d) { try { const v = localStorage.getItem(k); return v == null ? d : v; } catch (e) { return d; } },
    set(k, v) { try { localStorage.setItem(k, v); } catch (e) { /* */ } },
  };
  const SS = {
    get(k) { try { return sessionStorage.getItem(k); } catch (e) { return null; } },
    set(k, v) { try { sessionStorage.setItem(k, v); } catch (e) { /* */ } },
    del(k) { try { sessionStorage.removeItem(k); } catch (e) { /* */ } },
  };
  const colorHex = (i) => S.COLORS[i].hex;
  App.colorHex = colorHex;
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  App.esc = esc;

  function show(id) {
    App.screen = id;
    for (const el of document.querySelectorAll('.screen')) el.classList.toggle('active', el.id === id);
  }
  App.show = show;
  const openModal = (id) => $(id).classList.remove('hidden');
  const closeModal = (id) => $(id).classList.add('hidden');
  document.addEventListener('click', (e) => {
    const c = e.target.closest('[data-close]');
    if (c) { const id = c.getAttribute('data-close'); $(id).classList.add('hidden'); }
  });

  // ---------- 通信 ----------
  function serverUrl() {
    let u = LS.get('wwrpg_server', '') || (window.APP_CONFIG && window.APP_CONFIG.serverUrl) || '';
    u = u.trim();
    if (!u) {
      if (location.protocol === 'file:') return 'ws://localhost:3000';
      return (location.protocol === 'https:' ? 'wss://' : 'ws://') + location.host;
    }
    if (/^https?:\/\//.test(u)) return u.replace(/^http/, 'ws');
    if (!/^wss?:\/\//.test(u)) return 'wss://' + u;
    return u;
  }

  let connecting = null, retryTimer = null;
  function connect() {
    if (App.ws && App.ws.readyState === 1) return Promise.resolve();
    if (connecting) return connecting;
    connecting = new Promise((resolve, reject) => {
      let ws;
      try { ws = new WebSocket(serverUrl()); } catch (e) { connecting = null; reject(e); return; }
      const to = setTimeout(() => { try { ws.close(); } catch (e) { /* */ } }, 12000);
      ws.onopen = () => { clearTimeout(to); App.ws = ws; connecting = null; resolve(); };
      ws.onerror = () => { /* onclose で処理 */ };
      ws.onclose = () => {
        clearTimeout(to);
        if (connecting) { connecting = null; reject(new Error('connect failed')); }
        if (App.ws === ws) { App.ws = null; onDisconnected(); }
      };
      ws.onmessage = (ev) => { let m; try { m = JSON.parse(ev.data); } catch (e) { return; } handle(m); };
    });
    return connecting;
  }
  function send(o) { if (App.ws && App.ws.readyState === 1) App.ws.send(JSON.stringify(o)); }
  App.send = send;

  function onDisconnected() {
    if (App.screen === 'home') return;
    if (!App.token) { goHome('サーバーとの接続が切れました'); return; }
    $('connText').textContent = 'サーバーとの接続が切れました。再接続中…';
    $('connOverlay').classList.remove('hidden');
    clearTimeout(retryTimer);
    const tryResume = async () => {
      try {
        await connect();
        send({ t: 'resume', token: App.token, code: App.code });
      } catch (e) { retryTimer = setTimeout(tryResume, 2000); }
    };
    retryTimer = setTimeout(tryResume, 1000);
  }

  function goHome(msg) {
    App.room = null; App.token = null; App.code = null; App.you = null; App.colorEditing = undefined;
    SS.del('wwrpg_session');
    $('connOverlay').classList.add('hidden');
    if (window.Game) window.Game.stop();
    show('home');
    $('homeMsg').textContent = msg || '';
  }
  App.goHome = goHome;

  // ---------- 受信 ----------
  function handle(m) {
    switch (m.t) {
      case 'hello':
        App.token = m.token; App.code = m.code; App.you = m.id;
        SS.set('wwrpg_session', JSON.stringify({ token: m.token, code: m.code }));
        $('connOverlay').classList.add('hidden');
        break;
      case 'resumeFail': goHome('前の部屋には戻れませんでした'); break;
      case 'error':
        $('joinErr').textContent = m.text; $('homeMsg').textContent = m.text; break;
      case 'room': onRoom(m); break;
      case 'mapData': window.Game.setMapData(m.data); break;
      case 'fx': window.Game.onFx(m.fx); break;
      case 'mapResult': { const el = $('mapErr'); if (el) el.textContent = m.ok ? '' : m.error; break; }
      case 'roles': onRoles(m); break;
      case 'roleProg': $('roleProg').textContent = `${m.done} / ${m.total} 人が完了`; break;
      case 'phase': if (m.phase === 'countdown') { show('game'); window.Game.start(); } break;
      case 's': if (App.screen !== 'game' && App.screen !== 'result') { show('game'); window.Game.start(); } window.Game.onSnapshot(m); break;
      case 'banner': window.Game.banner(m.text, m.kind); break;
      case 'toast': window.Game.toast(m.text, m.kind); break;
      case 'gold': window.Game.goldPlus(m.n); break;
      case 'death': App.dead.add(m.color); window.Game.deathFeed(m); break;
      case 'died': window.Game.onDied(); break;
      case 'aliveList': window.Game.showAlive(m.list); break;
      case 'shop': window.Game.openShop(); break;
      case 'end': onEnd(m); break;
    }
  }

  function onRoom(m) {
    const prevPhase = App.room && App.room.phase;
    App.room = m; App.you = m.you;
    if (m.phase === 'lobby') {
      App.dead = new Set();
      if (App.screen !== 'lobby') {
        if (window.Game) window.Game.stop();
        show('lobby');
      }
      renderLobby();
      if (!$('modalSettings').classList.contains('hidden')) updateSettings();
    } else if (App.screen === 'lobby' && prevPhase === 'lobby') {
      closeModal('modalSettings');
    }
  }

  // ---------- ホーム ----------
  const titleEl = $('gameTitle');
  titleEl.value = LS.get('wwrpg_title', '人狼RPG') || '人狼RPG';
  document.title = titleEl.value;
  titleEl.addEventListener('input', () => { LS.set('wwrpg_title', titleEl.value); document.title = titleEl.value || '人狼RPG'; });
  titleEl.addEventListener('keydown', (e) => { if (e.key === 'Enter') titleEl.blur(); });

  const savedName = () => LS.get('wwrpg_name', '');

  $('btnCreate').onclick = async () => {
    $('homeMsg').textContent = '';
    $('connText').textContent = 'サーバーに接続中…'; $('connOverlay').classList.remove('hidden');
    try { await connect(); send({ t: 'create', name: savedName() }); } catch (e) { $('homeMsg').textContent = '接続できませんでした。接続先サーバーの設定を確認してください。'; }
    $('connOverlay').classList.add('hidden');
  };
  $('btnJoin').onclick = () => { $('joinErr').textContent = ''; $('joinCode').value = ''; openModal('modalJoin'); setTimeout(() => $('joinCode').focus(), 50); };
  $('btnMapEdit').onclick = () => window.Editor.open();
  $('btnRules').onclick = () => { $('rulesBody').innerHTML = rulesHtml(); openModal('modalRules'); };
  $('joinCode').addEventListener('input', () => { $('joinCode').value = $('joinCode').value.replace(/\D/g, '').slice(0, 4); $('joinErr').textContent = ''; });
  $('joinCode').addEventListener('keydown', (e) => { if (e.key === 'Enter') $('btnJoinGo').click(); });
  $('btnJoinGo').onclick = async () => {
    const code = $('joinCode').value;
    if (code.length !== 4) { $('joinErr').textContent = '4桁の数字を入力してください'; return; }
    try {
      await connect();
      send({ t: 'join', code, name: savedName() });
      // 成功すれば room メッセージでロビーに遷移する
      const off = setInterval(() => { if (App.screen === 'lobby') { closeModal('modalJoin'); clearInterval(off); } }, 100);
      setTimeout(() => clearInterval(off), 3000);
    } catch (e) { $('joinErr').textContent = '接続できませんでした。接続先サーバーの設定を確認してください。'; }
  };
  $('btnServer').onclick = () => { $('serverUrl').value = LS.get('wwrpg_server', ''); openModal('modalServer'); };
  $('btnServerSave').onclick = () => {
    LS.set('wwrpg_server', $('serverUrl').value.trim());
    closeModal('modalServer');
    if (App.ws) { try { App.ws.close(); } catch (e) { /* */ } App.ws = null; }
    $('homeMsg').textContent = '接続先を保存しました';
  };

  // ---------- ロビー ----------
  $('btnLeave').onclick = () => { send({ t: 'leave' }); goHome(''); };
  $('btnStart').onclick = () => send({ t: 'start' });
  $('btnSettings').onclick = () => { buildSettings(); updateSettings(); openModal('modalSettings'); };

  let nameTimer = null;
  function renderLobby() {
    const r = App.room;
    $('roomCode').textContent = r.code;
    const n = r.players.length;
    $('lobbyCount').textContent = `${n} / 12 人`;
    const host = r.hostId === App.you;
    $('btnStart').disabled = !(host && n >= 4);
    $('btnStart').textContent = host ? 'スタート' : 'ホストの開始待ち';
    $('startHint').textContent = n < 4 ? `あと${4 - n}人集まるとスタートできます(4〜12人)` : host ? '準備ができたらスタートを押してください' : 'ホストがスタートするのを待っています';
    $('btnSettings').textContent = host ? 'ゲーム設定' : 'ゲーム設定(確認)';

    const list = $('playerList');
    const active = document.activeElement;
    const hadFocus = active && active.id === 'myNameInput';
    const caret = hadFocus ? active.selectionStart : 0;
    const typed = hadFocus ? active.value : null;
    list.innerHTML = '';
    const sorted = [...r.players].sort((a, b) => (a.id === r.hostId ? -1 : b.id === r.hostId ? 1 : a.id - b.id));
    for (const p of sorted) {
      const row = document.createElement('div');
      row.className = 'prow' + (p.id === App.you ? ' me' : '') + (p.connected ? '' : ' off');
      const crown = `<div class="crown">${p.id === r.hostId ? '👑' : ''}</div>`;
      if (p.id === App.you) {
        const editing = App.colorEditing !== false;
        row.innerHTML = `${crown}<div class="me-edit"><div class="name-row"><input id="myNameInput" class="text-input" maxlength="10" value="${esc(typed != null ? typed : p.name)}" placeholder="名前"><button id="myColorBtn" class="colorbtn" title="押すとイメージカラーを変更できます"><span class="swatch" style="background:${colorHex(p.color)}"></span><span>${S.COLORS[p.color].name}</span><span class="pcolor">${editing ? '' : '▼ 変更'}</span></button></div>${editing ? '<div class="palette" id="palette"></div><div class="pal-actions"><span class="pcolor">イメージカラーを選んで「完了」を押してください</span><button id="btnColorDone" class="btn small primary">完了</button></div>' : ''}</div>`;
      } else {
        row.innerHTML = `${crown}<div class="pname">${esc(p.name)}${p.connected ? '' : '(切断中)'}</div><span class="pcolor">${S.COLORS[p.color].name}</span><div class="swatch" style="background:${colorHex(p.color)}"></div>`;
      }
      list.appendChild(row);
    }
    // パレット
    const pal = $('palette');
    const inp = $('myNameInput');
    $('myColorBtn').onclick = () => { App.colorEditing = App.colorEditing === false; renderLobby(); };
    if (pal) {
      $('btnColorDone').onclick = () => { App.colorEditing = false; renderLobby(); };
      const me = r.players.find((p) => p.id === App.you);
      const used = new Map(r.players.map((p) => [p.color, p.id]));
      S.COLORS.forEach((c, i) => {
        const d = document.createElement('div');
        const takenByOther = used.has(i) && used.get(i) !== App.you;
        d.className = 'pal' + (me && me.color === i ? ' sel' : '') + (takenByOther ? ' taken' : '');
        d.style.background = c.hex; d.title = c.name + (takenByOther ? '(使用中)' : '');
        d.onclick = () => { if (!takenByOther) send({ t: 'setColor', color: i }); };
        pal.appendChild(d);
      });
    }
    if (inp) {
      inp.addEventListener('input', () => {
        clearTimeout(nameTimer);
        nameTimer = setTimeout(() => { const v = inp.value.trim(); if (v) { LS.set('wwrpg_name', v); send({ t: 'setName', name: v }); } }, 350);
      });
      if (hadFocus) { inp.focus(); try { inp.setSelectionRange(caret, caret); } catch (e) { /* */ } }
    }
  }

  // ---------- ゲーム設定 ----------
  let settingsBuilt = false;
  const fmt = (s) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}(${s}秒)`;
  function buildSettings() {
    if (settingsBuilt) return;
    settingsBuilt = true;
    $('settingsBody').innerHTML = `
      <div class="set-row"><div class="lbl"><span>🗺 マップ</span><span class="val" id="vMap"></span></div><div class="maplist" id="mapList"></div><div class="err" id="mapErr"></div><div class="note" id="nMap"></div></div>
      <div class="set-row"><div class="lbl"><span>☀ 朝の時間</span><span class="val" id="vMorning"></span></div><input type="range" id="sMorning" min="10" max="300" step="5"></div>
      <div class="set-row"><div class="lbl"><span>☾ 夜の時間</span><span class="val" id="vNight"></span></div><input type="range" id="sNight" min="10" max="300" step="5"></div>
      <div class="set-row"><div class="lbl"><span>人狼の人数</span></div><div class="seg" id="sWolves"></div><div class="note" id="nWolves"></div></div>
      <div class="set-row"><div class="lbl"><span>狂人の人数</span></div><div class="seg" id="sMads"></div><div class="note" id="nMads"></div></div>
      <div class="set-row"><div class="lbl"><span>狐の有無</span></div><div class="seg" id="sFox"></div><div class="note" id="nFox"></div></div>`;
    let t = null;
    const push = (k, v) => { send({ t: 'settings', s: { [k]: v } }); };
    $('sMorning').addEventListener('input', (e) => { $('vMorning').textContent = fmt(+e.target.value); clearTimeout(t); t = setTimeout(() => push('morning', +e.target.value), 80); });
    $('sNight').addEventListener('input', (e) => { $('vNight').textContent = fmt(+e.target.value); clearTimeout(t); t = setTimeout(() => push('night', +e.target.value), 80); });
  }
  function renderMapList(host) {
    const r = App.room, cur = r.map || { name: '標準マップ', custom: false };
    $('vMap').textContent = cur.name;
    const box = $('mapList');
    if (!host) { box.innerHTML = ''; $('nMap').textContent = 'マップはホストが選びます'; return; }
    const saved = window.MapStore ? window.MapStore.list() : [];
    const items = [{ label: '標準マップ(学校と商店街)', custom: false, name: '標準マップ', data: null }]
      .concat(saved.map((m) => ({ label: m.name, custom: true, name: m.name, data: window.MapStore.toData(m) })));
    const key = JSON.stringify([cur, items.map((i) => i.name)]);
    if (box.dataset.key === key) return;
    box.dataset.key = key; box.innerHTML = '';
    for (const it of items) {
      const b = document.createElement('button');
      const sel = it.custom ? cur.custom && cur.name === it.name : !cur.custom;
      b.className = 'mapopt' + (sel ? ' on' : '');
      const cv = document.createElement('canvas'); cv.className = 'mapthumb';
      if (it.data) window.MapStore.previewData(cv, it.data); else window.MapStore.previewTiles(cv, S.DEFAULT_MAP.tiles, S.DEFAULT_MAP.dealers);
      const sp = document.createElement('span'); sp.textContent = it.label;
      b.appendChild(cv); b.appendChild(sp);
      b.onclick = () => { $('mapErr').textContent = ''; send({ t: 'setMap', map: it.data }); };
      box.appendChild(b);
    }
    $('nMap').textContent = saved.length ? 'ホーム画面の「MAPを作成」で作って保存したマップが、ここに並びます' : 'ホーム画面の「MAPを作成」で作って保存すると、ここで選べるようになります';
  }
  function seg(id, opts, cur, onPick, disabledAll) {
    const el = $(id); el.innerHTML = '';
    for (const o of opts) {
      const b = document.createElement('button');
      b.textContent = o.label; b.className = o.v === cur ? 'on' : ''; b.disabled = disabledAll || o.disabled;
      b.onclick = () => onPick(o.v);
      el.appendChild(b);
    }
  }
  function updateSettings() {
    const r = App.room; if (!r) return;
    const host = r.hostId === App.you, st = r.settings, lim = r.limits;
    const dragging = document.activeElement && (document.activeElement.id === 'sMorning' || document.activeElement.id === 'sNight');
    if (!dragging) {
      $('sMorning').value = st.morning; $('sNight').value = st.night;
      $('vMorning').textContent = fmt(st.morning); $('vNight').textContent = fmt(st.night);
    }
    $('sMorning').disabled = !host; $('sNight').disabled = !host;
    renderMapList(host);
    const wolves = Math.min(st.wolves, lim.maxWolves), mads = Math.min(st.mads, lim.maxMads);
    seg('sWolves', Array.from({ length: lim.maxWolves }, (_, i) => ({ v: i + 1, label: `${i + 1}人` })), wolves, (v) => send({ t: 'settings', s: { wolves: v } }), !host);
    seg('sMads', Array.from({ length: lim.maxMads + 1 }, (_, i) => ({ v: i, label: `${i}人` })), mads, (v) => send({ t: 'settings', s: { mads: v } }), !host);
    seg('sFox', [{ v: true, label: 'あり' }, { v: false, label: 'なし' }], lim.foxAvailable ? st.fox : false, (v) => send({ t: 'settings', s: { fox: v } }), !host || !lim.foxAvailable);
    $('nWolves').textContent = '5人以上で2人 / 8人以上で3人 / 10人以上で4人まで選べます';
    $('nMads').textContent = '5人以上で1人 / 8人以上で2人 / 10人以上で3人まで選べます';
    $('nFox').textContent = lim.foxAvailable ? '「あり」でも、実際に狐が入る確率は50%です' : '5人以上のときだけ設定できます';
    if (!host) $('nFox').textContent += '(ホストだけが変更できます)';
  }

  // ---------- 役職配布 ----------
  let roleTimerId = null;
  function onRoles(m) {
    App.role = m.role;
    const R = S.ROLES[m.role];
    show('roleScreen');
    const nm = $('roleName'); nm.textContent = R.name; nm.style.color = R.color;
    nm.style.animation = 'none'; void nm.offsetWidth; nm.style.animation = '';
    $('roleTeam').textContent = `(${R.team})`; $('roleTeam').style.color = R.color;
    $('roleWin').textContent = R.win; $('roleAbility').textContent = R.ability;
    $('btnRoleDone').disabled = false; $('btnRoleDone').textContent = '完了';
    $('roleProg').textContent = `${m.done || 0} / ${m.total} 人が完了`;
    const end = performance.now() + m.left * 1000;
    clearInterval(roleTimerId);
    const upd = () => { $('roleTimer').textContent = Math.max(0, Math.ceil((end - performance.now()) / 1000)); };
    upd(); roleTimerId = setInterval(upd, 250);
  }
  $('btnRoleDone').onclick = () => { send({ t: 'roleDone' }); $('btnRoleDone').disabled = true; $('btnRoleDone').textContent = '他の人を待っています…'; };

  // ---------- 結果 ----------
  function onEnd(m) {
    clearInterval(roleTimerId);
    const go = () => { showResult(m.result); window.Game.stop(); };
    if (App.screen === 'game' && m.fadeMs > 0) window.Game.fadeOut(m.fadeMs, go); else go();
  }
  function showResult(res) {
    show('result');
    const T = { citizen: ['市民陣営の勝利!', '#4aa3ff'], wolf: ['人狼陣営の勝利!', '#ff4d66'], fox: ['狐の単独勝利!', '#ffb347'], draw: ['引き分け', '#cfd4f5'] }[res.winner];
    const t = $('resultTitle'); t.textContent = T[0]; t.style.color = T[1];
    t.style.animation = 'none'; void t.offsetWidth; t.style.animation = '';
    $('resultCause').textContent = `${res.day}日目 ― ${res.cause}`;
    const win = new Set(res.winners);
    $('resultList').innerHTML = res.players.map((p) => {
      const R = S.ROLES[p.role];
      return `<div class="rrr ${win.has(p.id) ? 'win' : ''}"><div class="crownw">${win.has(p.id) ? '🏆' : ''}</div><div class="swatch" style="background:${colorHex(p.color)}"></div><div class="nm">${esc(p.name)}${p.id === App.you ? '(あなた)' : ''}</div><div class="rl" style="color:${R.color}">${R.name}</div><div class="st">${p.alive ? '生存' : '死亡'}</div></div>`;
    }).join('');
    updateResultBtn();
  }
  function updateResultBtn() {
    const host = App.room && App.room.hostId === App.you;
    $('btnToLobby').disabled = !host;
    $('btnToLobby').textContent = host ? 'ルームに戻る' : 'ホストの操作待ち…';
    $('resultHint').textContent = host ? '' : 'ホストが「ルームに戻る」を押すと、みんなロビーに戻ります';
  }
  $('btnToLobby').onclick = () => send({ t: 'toLobby' });

  // ---------- ルール説明 ----------
  function rulesHtml() {
    const ic = (k) => `<img src="icons/${k}.png" alt="">`;
    const items = Object.values(S.ITEMS).map((i) => `<tr><td>${ic(i.icon)} ${i.name}</td><td>${i.price}G</td><td>${i.desc}</td></tr>`).join('');
    const weps = Object.values(S.WEAPONS).map((i) => `<tr><td>${ic(i.icon)} ${i.name}</td><td>${i.price}G</td><td>${i.desc}</td></tr>`).join('');
    const roles = Object.values(S.ROLES).map((r) => `<tr><th style="color:${r.color}">${r.name}</th><td>${r.team}</td><td>${r.win}<br><span class="muted">${r.ability}</span></td></tr>`).join('');
    return `
      <p>4〜12人で遊ぶ、人狼 × アクションRPG。<b>朝</b>は街で準備、<b>夜</b>はゾンビが出現する危険な時間。自分の役職の勝利条件を目指して、仲間と(あるいは1人で)生き残ろう。</p>
      <h4>役職</h4><table><tr><th>役職</th><th>陣営</th><th>勝利条件 / 特殊効果</th></tr>${roles}</table>
      <h4>ゲームの流れ</h4>
      <p>役職を確認(30秒または全員「完了」)→ 広場の自分のカラーブロックから5秒カウントダウンでスタート → 朝→夜→朝→夜…と続き、どこかの陣営が勝利条件を満たすと終了します。<br>
      夜になると参加人数×15体のゾンビが出現し、朝になると消えます。ゾンビを倒すと60%の確率で1Gが手に入ります。夜から朝に変わるとHPが5回復します。</p>
      <h4>マップ</h4><p>標準マップは250×250マスの「学校と商店街」。中央の広場に12色のカラーブロックがあり、売人は四隅と中央にいます。校舎(1階)と体育館には入れますが、商店街の店には入れません。<br>
      ホーム画面の<b>「MAPを作成」</b>で自分だけのマップを作って保存でき、ホストが「ゲーム設定」で選ぶとみんなでそのマップで遊べます。<br>
      <b>ブッシュ</b>(3×3の茂み)に入ると、同じブッシュに入っている人以外からは見えなくなります。水の上は歩けませんが、矢や攻撃は通ります。</p>
      <h4>アイテム(売人から購入 / 最大6個)</h4><table><tr><th>名前</th><th>値段</th><th>効果</th></tr>${items}</table>
      <h4>武器(最大3つ)</h4><table><tr><th>名前</th><th>値段</th><th>効果</th></tr>${weps}</table>
      <h4>操作</h4>
      <p><kbd>W</kbd><kbd>A</kbd><kbd>S</kbd><kbd>D</kbd> 移動 / <kbd>Space</kbd> ダッシュ(スタミナ消費)/ <kbd>E</kbd> 持ち物 / <kbd>F</kbd> 売人と取引・アイテムを拾う / <kbd>Q</kbd> 全体マップ<br>
      <kbd>左クリック</kbd>または<kbd>R</kbd> 攻撃(弓は離した瞬間に発射。近接は約4m、弓は30m先まで届きます)/ <kbd>右クリック</kbd>または<kbd>C</kbd> 攻撃範囲の表示ON/OFF / <kbd>TAB</kbd> 名簿 / <kbd>1</kbd><kbd>2</kbd><kbd>3</kbd> 武器切り替え<br>
      キャラクターはマウスの方向を向き、その方向に攻撃します。持ち物の欄はアイテムを<b>右クリック</b>すると、効果の説明と「使う/捨てる」が出ます。</p>`;
  }

  // ---------- 起動 ----------
  window.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') for (const id of ['modalJoin', 'modalSettings', 'modalRules', 'modalServer']) closeModal(id);
  });
  const saved = SS.get('wwrpg_session');
  if (saved) {
    try {
      const s = JSON.parse(saved);
      App.token = s.token; App.code = s.code;
      $('connText').textContent = '前の部屋に再接続中…'; $('connOverlay').classList.remove('hidden');
      connect().then(() => send({ t: 'resume', token: s.token, code: s.code })).catch(() => goHome('接続できませんでした'));
    } catch (e) { SS.del('wwrpg_session'); }
  }
  // 結果画面でホストが変わった場合などにも対応
  setInterval(() => { if (App.screen === 'result') updateResultBtn(); }, 500);
})();
