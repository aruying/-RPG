/* マップエディター(250x250) */
(() => {
  'use strict';
  const S = window.Shared, T = S.T, E = S.EDIT, W = 250, H = 250, CEN = S.CENTER;
  const $ = (id) => document.getElementById(id);
  const RGB = window.MapStore.RGB;

  // ---------- ツール ----------
  const GROUND_TOOLS = [
    { id: 'g_grass', label: '草', kind: 'ground', tile: T.GRASS },
    { id: 'g_concrete', label: 'コンクリート', kind: 'ground', tile: T.SIDEWALK },
    { id: 'g_water', label: '水', sub: '歩けない(弾は通る)', kind: 'ground', tile: T.WATER },
    { id: 'g_cobble', label: '丸石', kind: 'ground', tile: T.COBBLE },
    { id: 'g_brick', label: 'レンガ', kind: 'ground', tile: T.BRICKG },
    { id: 'g_wood', label: '木の板', kind: 'ground', tile: T.WOOD },
  ];
  const OBJ_TOOLS = [
    { id: 'o_house', label: '家', sub: `${E.HOUSE_MIN}×${E.HOUSE_MIN}以上 / ドラッグで範囲`, kind: 'house', tile: T.SHOP1 },
    { id: 'o_tree', label: '木', kind: 'obj', tile: T.TREE },
    { id: 'o_rock', label: '岩', kind: 'obj', tile: T.ROCK },
    { id: 'o_stone', label: '石の壁', kind: 'obj', tile: T.STONEW },
    { id: 'o_brickw', label: 'レンガの壁', kind: 'obj', tile: T.BRICKW },
    { id: 'o_bush', label: 'ブッシュ', sub: '3×3 / 入ると外から見えない', kind: 'bush', tile: T.BUSH },
    { id: 'o_school', label: '学校', sub: `${E.SCHOOL_MIN}×${E.SCHOOL_MIN}以上 / ドラッグで範囲`, kind: 'school', tile: T.WALL },
  ];
  const INT_TOOLS = [{ id: 'i_dealer', label: '売人', sub: `${E.DEALER_MIN}〜${E.DEALER_MAX}体 / クリックで置く・消す`, kind: 'dealer', rgb: [255, 213, 74] }];
  const OTHER_TOOLS = [{ id: 'x_erase', label: '消しゴム', sub: '障害物・売人を消す', kind: 'erase', rgb: [60, 60, 72] }];
  const ALL = [].concat(GROUND_TOOLS, OBJ_TOOLS, INT_TOOLS, OTHER_TOOLS);
  const toolRgb = (t) => t.rgb || RGB[t.tile];

  // ---------- 状態 ----------
  const st = {
    ground: new Uint8Array(W * H), objs: new Uint8Array(W * H), dealers: [],
    tool: ALL[0], brush: 3, shape: 'brush', zoom: 3, ox: 0, oy: 0, undo: [],
    hover: null, drag: null, pan: null, space: false, dirty: false, dealerN: 5, inited: false, stroke: null, msgTimer: null,
  };
  const off = document.createElement('canvas'); off.width = W; off.height = H;
  const offCtx = off.getContext('2d'), offImg = offCtx.createImageData(W, H);
  const cv = $('edCv'), ctx = cv.getContext('2d');
  let cw = 100, ch = 100, dpr = 1, needDraw = true, running = false;

  const idx = (x, y) => y * W + x;
  const inMap = (x, y) => x >= 0 && y >= 0 && x < W && y < H;
  const locked = (x, y) => x < 1 || y < 1 || x >= W - 1 || y >= H - 1 || S.inPlaza(x, y);
  const tileOf = (i) => st.objs[i] || st.ground[i];
  const walkable = (i) => !S.SOLID[tileOf(i)];
  const dealerIdx = (x, y) => st.dealers.findIndex((d) => d[0] === x && d[1] === y);

  function say(text, kind) {
    const el = $('edMsg'); el.textContent = text; el.className = 'ed-msg ' + (kind || '');
    clearTimeout(st.msgTimer); if (text) st.msgTimer = setTimeout(() => { el.textContent = ''; }, 6000);
  }

  // ---------- 基本操作 ----------
  function stampPlaza() {
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (S.inPlaza(x, y)) { st.ground[idx(x, y)] = T.PLAZA; st.objs[idx(x, y)] = 0; }
    st.dealers = st.dealers.filter((d) => !S.inPlaza(d[0], d[1]));
  }
  function newMap() {
    st.ground.fill(T.GRASS); st.objs.fill(0); st.dealers = []; stampPlaza(); st.undo = [];
  }
  function snapshot() { return { g: st.ground.slice(), o: st.objs.slice(), d: st.dealers.map((d) => d.slice()) }; }
  function pushUndo() { st.undo.push(snapshot()); if (st.undo.length > 40) st.undo.shift(); st.dirty = true; }
  function undo() {
    const s = st.undo.pop();
    if (!s) { say('これ以上戻せません'); return; }
    st.ground = s.g; st.objs = s.o; st.dealers = s.d; refresh(); say('元に戻しました');
  }
  function refresh() { renderOff(); needDraw = true; updateRight(); }

  function renderOff() {
    const d = offImg.data;
    for (let i = 0; i < W * H; i++) {
      const x = i % W, y = (i / W) | 0;
      let c = RGB[tileOf(i)] || [0, 0, 0];
      if (x === 0 || y === 0 || x === W - 1 || y === H - 1) c = [30, 30, 40];
      d[i * 4] = c[0]; d[i * 4 + 1] = c[1]; d[i * 4 + 2] = c[2]; d[i * 4 + 3] = 255;
    }
    offCtx.putImageData(offImg, 0, 0);
  }

  // ---------- 塗る ----------
  function removeDealerAt(x, y) { const k = dealerIdx(x, y); if (k >= 0) st.dealers.splice(k, 1); }
  function applyTile(tool, x, y) {
    if (!inMap(x, y) || locked(x, y)) return;
    const i = idx(x, y);
    if (tool.kind === 'ground') {
      if (tool.tile === T.WATER) { st.objs[i] = 0; removeDealerAt(x, y); }
      st.ground[i] = tool.tile;
    } else if (tool.kind === 'obj') {
      if (st.ground[i] === T.WATER) return;
      st.objs[i] = tool.tile; removeDealerAt(x, y);
    } else if (tool.kind === 'erase') {
      st.objs[i] = 0; removeDealerAt(x, y);
    }
  }
  function brushRect(cx, cy, n) {
    const x0 = cx - Math.floor((n - 1) / 2), y0 = cy - Math.floor((n - 1) / 2);
    return [x0, y0, x0 + n - 1, y0 + n - 1];
  }
  function fillRect(tool, x0, y0, x1, y1) {
    for (let y = Math.min(y0, y1); y <= Math.max(y0, y1); y++) for (let x = Math.min(x0, x1); x <= Math.max(x0, x1); x++) applyTile(tool, x, y);
  }
  function line(tool, a, b) { // 隙間が空かないよう補間
    let x = a[0], y = a[1];
    const dx = Math.abs(b[0] - x), dy = Math.abs(b[1] - y), sx = x < b[0] ? 1 : -1, sy = y < b[1] ? 1 : -1;
    let err = dx - dy;
    for (let n = 0; n < 1000; n++) {
      const r = brushRect(x, y, st.brush); fillRect(tool, r[0], r[1], r[2], r[3]);
      if (x === b[0] && y === b[1]) break;
      const e2 = 2 * err;
      if (e2 > -dy) { err -= dy; x += sx; }
      if (e2 < dx) { err += dx; y += sy; }
    }
  }
  function rectOk(x0, y0, x1, y1) {
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
      if (!inMap(x, y) || locked(x, y)) return '広場・マップの端には置けません';
      if (st.ground[idx(x, y)] === T.WATER) return '水の上には置けません';
    }
    return '';
  }
  function placeHouse(x0, y0, x1, y1) {
    const w = x1 - x0 + 1, h = y1 - y0 + 1;
    if (w < E.HOUSE_MIN || h < E.HOUSE_MIN) { say(`家は${E.HOUSE_MIN}×${E.HOUSE_MIN}以上の大きさにしてください(いま${w}×${h})`, 'err'); return false; }
    const bad = rectOk(x0, y0, x1, y1); if (bad) { say(bad, 'err'); return false; }
    pushUndo();
    const kind = [T.SHOP1, T.SHOP2, T.SHOP3, T.SHOP4][Math.floor(Math.random() * 4)];
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) { st.objs[idx(x, y)] = kind; removeDealerAt(x, y); }
    return true;
  }
  function placeBush(cx, cy) {
    const x0 = cx - 1, y0 = cy - 1, x1 = cx + 1, y1 = cy + 1;
    const bad = rectOk(x0, y0, x1, y1); if (bad) { say(bad, 'err'); return false; }
    pushUndo();
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) { st.objs[idx(x, y)] = T.BUSH; removeDealerAt(x, y); }
    return true;
  }
  // 学校: 外壁+入口+廊下と教室(大きいほど教室が増える)
  function genSchool(w, h) {
    const m = new Uint8Array(w * h);
    const set = (x, y, v) => { if (x >= 0 && y >= 0 && x < w && y < h) m[y * w + x] = v; };
    for (let x = 0; x < w; x++) { set(x, 0, 1); set(x, h - 1, 1); }
    for (let y = 0; y < h; y++) { set(0, y, 1); set(w - 1, y, 1); }
    if (w >= 20 && h >= 14) {
      const mid = Math.floor(h / 2), n = Math.max(2, Math.floor((w - 2) / 9));
      for (let x = 1; x < w - 1; x++) { set(x, mid - 2, 1); set(x, mid + 2, 1); }
      for (let dy = -1; dy <= 1; dy++) { set(0, mid + dy, 0); set(w - 1, mid + dy, 0); }
      for (let i = 1; i < n; i++) {
        const px = Math.round(1 + (i * (w - 2)) / n);
        for (let y = 1; y <= mid - 3; y++) set(px, y, 1);
        for (let y = mid + 3; y <= h - 2; y++) set(px, y, 1);
      }
      for (let i = 0; i < n; i++) {
        const x0 = Math.round(1 + (i * (w - 2)) / n), x1 = Math.round(1 + ((i + 1) * (w - 2)) / n), cx = Math.floor((x0 + x1) / 2);
        set(cx, mid - 2, 0); set(cx + 1, mid - 2, 0); set(cx, mid + 2, 0); set(cx + 1, mid + 2, 0);
        if (i === Math.floor(n / 2)) { set(cx, h - 1, 0); set(cx + 1, h - 1, 0); set(cx, 0, 0); set(cx + 1, 0, 0); }
      }
    } else {
      const cx = Math.floor(w / 2) - 1, cy = Math.floor(h / 2) - 1;
      for (let d = 0; d < 2; d++) { set(cx + d, 0, 0); set(cx + d, h - 1, 0); set(0, cy + d, 0); set(w - 1, cy + d, 0); }
    }
    return m;
  }
  function placeSchool(x0, y0, x1, y1) {
    const w = x1 - x0 + 1, h = y1 - y0 + 1;
    if (w < E.SCHOOL_MIN || h < E.SCHOOL_MIN) { say(`学校は${E.SCHOOL_MIN}×${E.SCHOOL_MIN}以上の大きさにしてください(いま${w}×${h})`, 'err'); return false; }
    const bad = rectOk(x0, y0, x1, y1); if (bad) { say(bad, 'err'); return false; }
    pushUndo();
    const m = genSchool(w, h);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const i = idx(x0 + x, y0 + y);
      st.ground[i] = T.FLOOR; st.objs[i] = m[y * w + x] ? T.WALL : 0; removeDealerAt(x0 + x, y0 + y);
    }
    return true;
  }
  function toggleDealer(x, y) {
    const k = dealerIdx(x, y);
    if (k >= 0) { pushUndo(); st.dealers.splice(k, 1); return true; }
    if (locked(x, y)) { say('広場の中・マップの端には売人を置けません', 'err'); return false; }
    if (!walkable(idx(x, y))) { say('障害物や水の上には置けません', 'err'); return false; }
    if (st.dealers.length >= E.DEALER_MAX) { say(`売人は最大${E.DEALER_MAX}体までです`, 'err'); return false; }
    pushUndo(); st.dealers.push([x, y]); return true;
  }

  // ---------- 入力 ----------
  const tileFromEvent = (e) => {
    const r = cv.getBoundingClientRect();
    return [Math.floor((e.clientX - r.left - st.ox) / st.zoom), Math.floor((e.clientY - r.top - st.oy) / st.zoom)];
  };
  cv.addEventListener('contextmenu', (e) => e.preventDefault());
  cv.addEventListener('pointerdown', (e) => {
    cv.setPointerCapture(e.pointerId);
    if (e.button === 2 || e.button === 1 || st.space) { st.pan = { sx: e.clientX, sy: e.clientY, ox: st.ox, oy: st.oy }; return; }
    if (e.button !== 0) return;
    const t = tileFromEvent(e), tool = st.tool, k = tool.kind;
    if (!inMap(t[0], t[1])) return;
    if (k === 'dealer') { if (toggleDealer(t[0], t[1])) refresh(); return; }
    if (k === 'bush') { if (placeBush(t[0], t[1])) { say('ブッシュを置きました', 'ok'); refresh(); } return; }
    if (k === 'house' || k === 'school' || st.shape === 'rect') { st.drag = { a: t, b: t, tool }; needDraw = true; return; }
    pushUndo(); st.stroke = { last: t }; line(tool, t, t); refresh();
  });
  cv.addEventListener('pointermove', (e) => {
    const t = tileFromEvent(e); st.hover = t;
    if (st.pan) { st.ox = st.pan.ox + (e.clientX - st.pan.sx); st.oy = st.pan.oy + (e.clientY - st.pan.sy); clampView(); needDraw = true; return; }
    if (st.drag) { st.drag.b = t; }
    else if (st.stroke) { line(st.tool, st.stroke.last, t); st.stroke.last = t; renderOff(); }
    updateInfo(t); needDraw = true;
  });
  function endPointer() {
    if (st.pan) { st.pan = null; return; }
    if (st.drag) {
      const d = st.drag; st.drag = null;
      const x0 = Math.min(d.a[0], d.b[0]), x1 = Math.max(d.a[0], d.b[0]), y0 = Math.min(d.a[1], d.b[1]), y1 = Math.max(d.a[1], d.b[1]);
      const k = d.tool.kind;
      if (k === 'house') { if (placeHouse(x0, y0, x1, y1)) say('家を置きました', 'ok'); }
      else if (k === 'school') { if (placeSchool(x0, y0, x1, y1)) say('学校を置きました(外壁・入口・廊下・教室を自動で作ります)', 'ok'); }
      else { pushUndo(); fillRect(d.tool, x0, y0, x1, y1); }
      refresh(); return;
    }
    if (st.stroke) { st.stroke = null; refresh(); }
  }
  cv.addEventListener('pointerup', endPointer);
  cv.addEventListener('pointercancel', endPointer);
  cv.addEventListener('pointerleave', () => { st.hover = null; needDraw = true; });
  cv.addEventListener('wheel', (e) => {
    e.preventDefault();
    const r = cv.getBoundingClientRect(), mx = e.clientX - r.left, my = e.clientY - r.top;
    const nz = Math.max(1.5, Math.min(28, st.zoom * (e.deltaY < 0 ? 1.15 : 1 / 1.15)));
    st.ox = mx - ((mx - st.ox) / st.zoom) * nz; st.oy = my - ((my - st.oy) / st.zoom) * nz; st.zoom = nz;
    clampView(); needDraw = true;
  }, { passive: false });
  window.addEventListener('keydown', (e) => {
    if (App.screen !== 'editor') return;
    const typing = e.target && (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA');
    if (typing) return;
    if (e.key === ' ') { st.space = true; e.preventDefault(); }
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') { e.preventDefault(); undo(); }
  });
  window.addEventListener('keyup', (e) => { if (e.key === ' ') st.space = false; });

  function clampView() {
    const mw = W * st.zoom, mh = H * st.zoom, pad = 60;
    st.ox = Math.min(cw - pad, Math.max(pad - mw, st.ox)); st.oy = Math.min(ch - pad, Math.max(pad - mh, st.oy));
  }
  function fitView() {
    st.zoom = Math.max(1.5, Math.min(cw, ch) / W);
    st.ox = (cw - W * st.zoom) / 2; st.oy = (ch - H * st.zoom) / 2;
  }
  function resize() {
    const box = cv.parentElement.getBoundingClientRect();
    if (box.width < 10) return;
    cw = box.width; ch = box.height; dpr = Math.min(2, window.devicePixelRatio || 1);
    cv.width = Math.floor(cw * dpr); cv.height = Math.floor(ch * dpr); needDraw = true;
  }
  window.addEventListener('resize', () => { if (App.screen === 'editor') resize(); });

  // ---------- 描画 ----------
  const TOOLNAME = {};
  ALL.forEach((t) => { if (t.tile != null) TOOLNAME[t.tile] = t.label; });
  const TILENAME = { [T.PLAZA]: '広場', [T.FLOOR]: '学校の床', [T.WALL]: '学校の壁', [T.SHOP1]: '家', [T.SHOP2]: '家', [T.SHOP3]: '家', [T.SHOP4]: '家' };
  function nameOfTile(tile) { return TILENAME[tile] || TOOLNAME[tile] || ''; }
  function updateInfo(t) {
    const el = $('edInfo');
    if (!t || !inMap(t[0], t[1])) { el.textContent = `ツール: ${st.tool.label}　ズーム ×${st.zoom.toFixed(1)}`; return; }
    const i = idx(t[0], t[1]);
    el.textContent = `(${t[0]}, ${t[1]}) ${nameOfTile(tileOf(i))}${locked(t[0], t[1]) ? '【編集不可】' : ''}　ツール: ${st.tool.label}　ズーム ×${st.zoom.toFixed(1)}`;
  }

  function draw() {
    const z = st.zoom;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = '#05060c'; ctx.fillRect(0, 0, cw, ch);
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(off, st.ox, st.oy, W * z, H * z);
    const x0 = Math.max(0, Math.floor(-st.ox / z)), y0 = Math.max(0, Math.floor(-st.oy / z));
    const x1 = Math.min(W - 1, Math.ceil((cw - st.ox) / z)), y1 = Math.min(H - 1, Math.ceil((ch - st.oy) / z));
    const px = (x) => st.ox + x * z, py = (y) => st.oy + y * z;
    // 木・岩・ブッシュなどの絵(拡大時)
    if (z >= 6) {
      for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
        const o = st.objs[idx(x, y)]; if (!o) continue;
        const cx = px(x) + z / 2, cy = py(y) + z / 2;
        if (o === T.TREE) { ctx.fillStyle = '#16542a'; ctx.beginPath(); ctx.arc(cx, cy, z * .42, 0, 7); ctx.fill(); ctx.fillStyle = '#2a8a48'; ctx.beginPath(); ctx.arc(cx - z * .1, cy - z * .1, z * .2, 0, 7); ctx.fill(); }
        else if (o === T.ROCK) { ctx.fillStyle = '#868a93'; ctx.beginPath(); ctx.arc(cx, cy + z * .05, z * .4, 0, 7); ctx.fill(); ctx.fillStyle = 'rgba(255,255,255,.35)'; ctx.beginPath(); ctx.arc(cx - z * .12, cy - z * .12, z * .14, 0, 7); ctx.fill(); }
        else if (o === T.BUSH) { ctx.fillStyle = '#1d7a3c'; ctx.beginPath(); ctx.arc(cx, cy, z * .5, 0, 7); ctx.fill(); ctx.fillStyle = '#2f9a52'; ctx.beginPath(); ctx.arc(cx - z * .15, cy - z * .15, z * .2, 0, 7); ctx.fill(); }
        else if (o === T.STONEW || o === T.BRICKW) { ctx.strokeStyle = 'rgba(0,0,0,.3)'; ctx.strokeRect(px(x) + .5, py(y) + .5, z, z / 2); }
      }
    }
    // グリッド
    if (z >= 9) {
      ctx.strokeStyle = 'rgba(255,255,255,.09)'; ctx.lineWidth = 1; ctx.beginPath();
      for (let x = x0; x <= x1 + 1; x++) { ctx.moveTo(px(x) + .5, py(y0)); ctx.lineTo(px(x) + .5, py(y1 + 1)); }
      for (let y = y0; y <= y1 + 1; y++) { ctx.moveTo(px(x0), py(y) + .5); ctx.lineTo(px(x1 + 1), py(y) + .5); }
      ctx.stroke();
    }
    // 広場(編集不可)とイメージカラーブロック
    ctx.strokeStyle = 'rgba(255,255,255,.85)'; ctx.setLineDash([6, 4]); ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(px(CEN.x + .5), py(CEN.y + .5), S.PLAZA_R * z, 0, 7); ctx.stroke(); ctx.setLineDash([]);
    for (const b of S.makeBlocks()) { ctx.fillStyle = S.COLORS[b.ci].hex; ctx.fillRect(px(b.x), py(b.y), 3 * z, 3 * z); ctx.strokeStyle = 'rgba(255,255,255,.8)'; ctx.lineWidth = 1; ctx.strokeRect(px(b.x) + .5, py(b.y) + .5, 3 * z, 3 * z); }
    if (z >= 4) { ctx.fillStyle = 'rgba(255,255,255,.9)'; ctx.font = `800 ${Math.max(11, z * 2.2)}px sans-serif`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText('広場', px(CEN.x + .5), py(CEN.y + .5)); }
    // 売人
    for (const d of st.dealers) {
      const cx = px(d[0]) + z / 2, cy = py(d[1]) + z / 2, r = Math.max(5, z * .75);
      ctx.fillStyle = '#ffd54a'; ctx.strokeStyle = '#000'; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.moveTo(cx, cy - r); ctx.lineTo(cx + r, cy); ctx.lineTo(cx, cy + r); ctx.lineTo(cx - r, cy); ctx.closePath(); ctx.fill(); ctx.stroke();
    }
    // ホバー・ドラッグのプレビュー
    const tool = st.tool, k = tool.kind;
    const box = (xa, ya, xb, yb, color, label) => {
      ctx.strokeStyle = color; ctx.lineWidth = 2; ctx.fillStyle = color.replace('1)', '.18)');
      ctx.fillRect(px(xa), py(ya), (xb - xa + 1) * z, (yb - ya + 1) * z); ctx.strokeRect(px(xa), py(ya), (xb - xa + 1) * z, (yb - ya + 1) * z);
      if (label) { ctx.fillStyle = '#fff'; ctx.font = '800 13px sans-serif'; ctx.textAlign = 'left'; ctx.textBaseline = 'bottom'; ctx.strokeStyle = '#000'; ctx.lineWidth = 3; ctx.strokeText(label, px(xa), py(ya) - 2); ctx.fillText(label, px(xa), py(ya) - 2); }
    };
    if (st.drag) {
      const d = st.drag, xa = Math.min(d.a[0], d.b[0]), xb = Math.max(d.a[0], d.b[0]), ya = Math.min(d.a[1], d.b[1]), yb = Math.max(d.a[1], d.b[1]);
      const w = xb - xa + 1, h = yb - ya + 1;
      const need = d.tool.kind === 'school' ? E.SCHOOL_MIN : d.tool.kind === 'house' ? E.HOUSE_MIN : 1;
      const okSize = w >= need && h >= need;
      box(xa, ya, xb, yb, okSize ? 'rgba(120,255,160,1)' : 'rgba(255,120,120,1)', `${w}×${h}${okSize ? '' : `(最小 ${need}×${need})`}`);
    } else if (st.hover && inMap(st.hover[0], st.hover[1]) && !st.pan) {
      const [hx, hy] = st.hover;
      if (k === 'bush') box(hx - 1, hy - 1, hx + 1, hy + 1, 'rgba(120,255,160,1)');
      else if (k === 'dealer' || k === 'house' || k === 'school') box(hx, hy, hx, hy, 'rgba(255,255,255,1)');
      else { const r = brushRect(hx, hy, st.shape === 'rect' ? 1 : st.brush); box(r[0], r[1], r[2], r[3], 'rgba(255,255,255,1)'); }
    }
  }
  function loop() {
    if (!running) return;
    requestAnimationFrame(loop);
    if (needDraw && App.screen === 'editor') { needDraw = false; draw(); }
  }

  // ---------- 左パレット ----------
  function buildPalette() {
    const box = $('edPalette'); box.innerHTML = '';
    const group = (title, list) => {
      const h = document.createElement('div'); h.className = 'ed-grp'; h.textContent = title; box.appendChild(h);
      for (const t of list) {
        const b = document.createElement('button'); b.className = 'ed-tool'; b.dataset.id = t.id;
        const c = toolRgb(t) || [80, 80, 80];
        b.innerHTML = `<span class="ed-sw" style="background:rgb(${c[0]},${c[1]},${c[2]})"></span><span>${t.label}${t.sub ? `<small>${t.sub}</small>` : ''}</span>`;
        b.onclick = () => selectTool(t);
        box.appendChild(b);
      }
    };
    group('地面', GROUND_TOOLS); group('障害物', OBJ_TOOLS); group('インタラクト', INT_TOOLS); group('その他', OTHER_TOOLS);
    selectTool(st.tool);
  }
  function selectTool(t) {
    st.tool = t;
    for (const b of $('edPalette').querySelectorAll('.ed-tool')) b.classList.toggle('on', b.dataset.id === t.id);
    updateInfo(st.hover); updateRight(); needDraw = true;
  }

  // ---------- 右パネル ----------
  function buildRight() {
    $('edRight').innerHTML = `
      <h4>描き方</h4>
      <div class="ed-seg" id="edShape"><button data-s="brush">ブラシ</button><button data-s="rect">四角で塗る</button></div>
      <div id="edBrushRow"><div class="ed-row"><span>大きさ</span><b id="edBrushVal">3</b></div><input type="range" id="edBrush" min="1" max="15" value="3"></div>
      <h4>ランダム</h4>
      <button class="btn small" id="edRandTerrain">ランダム地形(地面を自動生成)</button>
      <button class="btn small" id="edRandAll">ランダムMAP作成(全部自動)</button>
      <div class="ed-row"><span>売人の数</span><input type="number" id="edDealerN" min="3" max="10" value="5"></div>
      <button class="btn small" id="edRandDealers">ランダム売人配置</button>
      <h4>売人</h4><div id="edCount" class="ed-count"></div>
      <h4>その他</h4>
      <button class="btn small ghost" id="edClear">まっさらにする</button>
      <h4>保存したマップ</h4><div id="edSaved"></div>`;
    for (const b of $('edShape').querySelectorAll('button')) b.onclick = () => { st.shape = b.dataset.s; updateRight(); needDraw = true; };
    $('edBrush').oninput = (e) => { st.brush = +e.target.value; $('edBrushVal').textContent = st.brush + '×' + st.brush; needDraw = true; };
    $('edDealerN').onchange = (e) => { st.dealerN = Math.max(E.DEALER_MIN, Math.min(E.DEALER_MAX, Math.round(+e.target.value) || 5)); e.target.value = st.dealerN; };
    $('edRandTerrain').onclick = () => { pushUndo(); randomTerrain(); refresh(); say('地面をランダムに作りました', 'ok'); };
    $('edRandAll').onclick = () => { pushUndo(); randomAll(); refresh(); };
    $('edRandDealers').onclick = () => { pushUndo(); if (!randomDealers(st.dealerN)) st.undo.pop(); refresh(); };
    $('edClear').onclick = () => { pushUndo(); st.ground.fill(T.GRASS); st.objs.fill(0); st.dealers = []; stampPlaza(); refresh(); say('まっさらにしました(元に戻せます)'); };
  }
  function updateRight() {
    if (!$('edShape')) return;
    for (const b of $('edShape').querySelectorAll('button')) b.classList.toggle('on', b.dataset.s === st.shape);
    const brushable = ['ground', 'obj', 'erase'].includes(st.tool.kind);
    $('edShape').style.opacity = brushable ? 1 : .4; $('edBrushRow').style.display = brushable && st.shape === 'brush' ? '' : 'none';
    const n = st.dealers.length, ok = n >= E.DEALER_MIN && n <= E.DEALER_MAX;
    const c = $('edCount'); c.textContent = `${n} 体 ${ok ? '✓' : `(${E.DEALER_MIN}〜${E.DEALER_MAX}体にしてください)`}`; c.className = 'ed-count ' + (ok ? 'good' : 'bad');
    renderSaved();
  }
  function renderSaved() {
    const box = $('edSaved'); if (!box) return;
    const list = window.MapStore.list();
    const key = JSON.stringify(list.map((m) => [m.name, m.updated]));
    if (box.dataset.key === key) return;
    box.dataset.key = key; box.innerHTML = list.length ? '' : '<div class="muted">まだありません。作ったら「保存」を押してください。</div>';
    for (const m of list) {
      const row = document.createElement('div'); row.className = 'ed-saved';
      const c = document.createElement('canvas'); window.MapStore.previewData(c, window.MapStore.toData(m));
      const nm = document.createElement('div'); nm.className = 'nm'; nm.textContent = m.name; nm.title = '読み込む';
      const del = document.createElement('button'); del.textContent = '✕'; del.title = '削除';
      c.onclick = nm.onclick = () => loadSaved(m);
      del.onclick = () => { if (confirm(`「${m.name}」を削除しますか?`)) { window.MapStore.remove(m.name); box.dataset.key = ''; renderSaved(); } };
      row.appendChild(c); row.appendChild(nm); row.appendChild(del); box.appendChild(row);
    }
  }

  // ---------- 保存・読み込み ----------
  function toData() {
    let g = '', o = '';
    const gs = new Array(W * H), os = new Array(W * H);
    for (let i = 0; i < W * H; i++) { gs[i] = S.idToChar(st.ground[i]); os[i] = st.objs[i] ? S.idToChar(st.objs[i]) : 'a'; }
    g = gs.join(''); o = os.join('');
    return { name: $('edName').value.trim(), g: S.rleEncode(g), o: S.rleEncode(o), d: st.dealers.map((d) => [d[0], d[1]]) };
  }
  function save() {
    const data = toData();
    if (!data.name) { say('マップ名を入れてください', 'err'); $('edName').focus(); return; }
    if (data.name === '標準マップ') { say('その名前は使えません。別の名前にしてください', 'err'); return; }
    const r = S.buildCustomMap(data);
    if (!r.ok) { say(r.error, 'err'); return; }
    const res = window.MapStore.save(data);
    if (!res.ok) { say(res.error, 'err'); return; }
    st.dirty = false; $('edSaved').dataset.key = ''; updateRight();
    say(res.overwritten ? `「${data.name}」を上書き保存しました。ルームの「ゲーム設定」で選べます` : `「${data.name}」を保存しました。ルームの「ゲーム設定」で選べます`, 'ok');
  }
  function loadSaved(m) {
    if (st.dirty && !confirm('保存していない変更があります。読み込むと失われます。よろしいですか?')) return;
    const g = S.rleDecode(m.g, W * H), o = S.rleDecode(m.o, W * H);
    if (g === null || o === null) { say('このマップは読み込めませんでした', 'err'); return; }
    for (let i = 0; i < W * H; i++) { st.ground[i] = g.charCodeAt(i) - S.BASE; st.objs[i] = o.charCodeAt(i) - S.BASE; }
    st.dealers = (m.d || []).map((d) => [d[0], d[1]]); st.undo = []; st.dirty = false;
    $('edName').value = m.name; stampPlaza(); refresh(); say(`「${m.name}」を読み込みました`, 'ok');
  }

  // ---------- ランダム生成 ----------
  function vnoise(x, y, seed) {
    const xi = Math.floor(x), yi = Math.floor(y), xf = x - xi, yf = y - yi, sm = (t) => t * t * (3 - 2 * t);
    const a = S.hash2(xi, yi, seed), b = S.hash2(xi + 1, yi, seed), c = S.hash2(xi, yi + 1, seed), d = S.hash2(xi + 1, yi + 1, seed);
    const u = sm(xf), v = sm(yf);
    return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
  }
  const fbm = (x, y, seed) => vnoise(x, y, seed) * 0.55 + vnoise(x * 2, y * 2, seed + 11) * 0.3 + vnoise(x * 4, y * 4, seed + 23) * 0.15;
  const rnd = (a, b) => a + Math.floor(Math.random() * (b - a + 1));

  function randomTerrain() {
    const seed = rnd(1, 1e9), seed2 = rnd(1, 1e9);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const v = fbm(x / 38, y / 38, seed), m = fbm(x / 13, y / 13, seed2);
      let g = T.GRASS;
      if (v > 0.64) g = T.WATER; else if (v > 0.6) g = T.COBBLE;
      else if (m > 0.8) g = T.COBBLE; else if (m < 0.14) g = T.BRICKG; else if (m > 0.74 && m < 0.77) g = T.WOOD;
      st.ground[idx(x, y)] = g;
    }
    // 道路(コンクリート)。水の上は木の橋にする。広場を必ず通る
    const roads = [];
    for (let i = 0; i < rnd(2, 4); i++) roads.push({ h: true, p: rnd(15, 235) });
    for (let i = 0; i < rnd(2, 4); i++) roads.push({ h: false, p: rnd(15, 235) });
    roads.push({ h: true, p: rnd(118, 132) }, { h: false, p: rnd(118, 132) });
    for (const r of roads) for (let a = 1; a < 249; a++) for (let w = 0; w < 3; w++) {
      const x = r.h ? a : r.p + w, y = r.h ? r.p + w : a, i = idx(x, y);
      st.ground[i] = st.ground[i] === T.WATER ? T.WOOD : T.SIDEWALK;
    }
    for (let i = 0; i < W * H; i++) if (st.objs[i] && st.ground[i] === T.WATER) st.objs[i] = 0;
    stampPlaza();
  }

  const nearPlaza = (x, y, m) => { const dx = x + .5 - CEN.x, dy = y + .5 - CEN.y; return dx * dx + dy * dy <= (S.PLAZA_R + m) * (S.PLAZA_R + m); };
  const plain = (g) => g === T.GRASS || g === T.COBBLE || g === T.BRICKG;
  function areaFree(x0, y0, x1, y1, margin) {
    for (let y = y0 - margin; y <= y1 + margin; y++) for (let x = x0 - margin; x <= x1 + margin; x++) {
      if (x < 2 || y < 2 || x > W - 3 || y > H - 3) return false;
      const i = idx(x, y);
      if (st.objs[i]) return false;
      if (x >= x0 && x <= x1 && y >= y0 && y <= y1) { if (!plain(st.ground[i]) || nearPlaza(x, y, 2)) return false; }
    }
    return true;
  }
  function randomAll() {
    st.objs.fill(0); st.dealers = [];
    randomTerrain();
    // 学校を1つ
    for (let n = 0; n < 80; n++) {
      const w = rnd(E.SCHOOL_MIN + 2, 26), h = rnd(E.SCHOOL_MIN + 2, 22), x0 = rnd(4, W - w - 4), y0 = rnd(4, H - h - 4);
      if (!areaFree(x0, y0, x0 + w - 1, y0 + h - 1, 2)) continue;
      const m = genSchool(w, h);
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const i = idx(x0 + x, y0 + y); st.ground[i] = T.FLOOR; st.objs[i] = m[y * w + x] ? T.WALL : 0; }
      break;
    }
    // 家
    let houses = 0;
    for (let n = 0; n < 700 && houses < 55; n++) {
      const w = rnd(3, 9), h = rnd(3, 8), x0 = rnd(3, W - w - 3), y0 = rnd(3, H - h - 3);
      if (!areaFree(x0, y0, x0 + w - 1, y0 + h - 1, 1)) continue;
      const kind = [T.SHOP1, T.SHOP2, T.SHOP3, T.SHOP4][rnd(0, 3)];
      for (let y = y0; y < y0 + h; y++) for (let x = x0; x < x0 + w; x++) st.objs[idx(x, y)] = kind;
      houses++;
    }
    // 壁(柵)
    for (let n = 0; n < 12; n++) {
      const hz = Math.random() < .5, len = rnd(8, 26), x0 = rnd(5, W - 30), y0 = rnd(5, H - 30), tile = Math.random() < .5 ? T.STONEW : T.BRICKW;
      for (let a = 0; a < len; a++) { const x = hz ? x0 + a : x0, y = hz ? y0 : y0 + a, i = idx(x, y); if (!st.objs[i] && plain(st.ground[i]) && !nearPlaza(x, y, 2)) st.objs[i] = tile; }
    }
    // ブッシュ(3x3)
    for (let n = 0, put = 0; n < 200 && put < 16; n++) {
      const x0 = rnd(4, W - 7), y0 = rnd(4, H - 7);
      if (!areaFree(x0, y0, x0 + 2, y0 + 2, 1) || st.ground[idx(x0, y0)] !== T.GRASS) continue;
      for (let y = y0; y < y0 + 3; y++) for (let x = x0; x < x0 + 3; x++) st.objs[idx(x, y)] = T.BUSH;
      put++;
    }
    // 木(森) と 岩
    const fs = rnd(1, 1e9);
    for (let y = 2; y < H - 2; y++) for (let x = 2; x < W - 2; x++) {
      const i = idx(x, y); if (st.objs[i] || nearPlaza(x, y, 2)) continue;
      const g = st.ground[i];
      if (g === T.GRASS) { const p = fbm(x / 9, y / 9, fs) > 0.62 ? 0.3 : 0.01; if (Math.random() < p) st.objs[i] = T.TREE; else if (Math.random() < 0.004) st.objs[i] = T.ROCK; }
      else if (g === T.COBBLE && Math.random() < 0.004) st.objs[i] = T.ROCK;
    }
    stampPlaza();
    const ok = randomDealers(rnd(E.DEALER_MIN, E.DEALER_MAX), true);
    say(ok ? 'ランダムMAPを作りました(気に入らなければ「元に戻す」やもう一度押してください)' : 'ランダムMAPの売人を置けませんでした', ok ? 'ok' : 'err');
  }

  function reachable() {
    const seen = new Uint8Array(W * H), stack = [idx(CEN.x, CEN.y)]; seen[stack[0]] = 1;
    while (stack.length) {
      const c = stack.pop(), cx = c % W, cy = (c / W) | 0;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const nx = cx + dx, ny = cy + dy; if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
        const ni = idx(nx, ny); if (seen[ni] || !walkable(ni)) continue; seen[ni] = 1; stack.push(ni);
      }
    }
    return seen;
  }
  function randomDealers(n, quiet) {
    n = Math.max(E.DEALER_MIN, Math.min(E.DEALER_MAX, n));
    const seen = reachable(), cand = [];
    for (let y = 3; y < H - 3; y++) for (let x = 3; x < W - 3; x++) if (seen[idx(x, y)] && !locked(x, y) && !nearPlaza(x, y, 1)) cand.push([x, y]);
    if (cand.length < n) { say('売人を置ける場所が足りません(広場から歩ける場所を増やしてください)', 'err'); return false; }
    const chosen = [cand[rnd(0, cand.length - 1)]];
    while (chosen.length < n) {
      let best = null, bd = -1;
      for (let k = 0; k < 60; k++) {
        const c = cand[rnd(0, cand.length - 1)];
        const d = Math.min(...chosen.map((q) => Math.hypot(q[0] - c[0], q[1] - c[1])));
        if (d > bd) { bd = d; best = c; }
      }
      chosen.push(best);
    }
    st.dealers = chosen.map((c) => [c[0], c[1]]);
    if (!quiet) say(`売人を${n}体、ランダムに置きました`, 'ok');
    return true;
  }

  // ---------- 開く・閉じる ----------
  function open() {
    if (!st.inited) {
      st.inited = true; newMap(); buildPalette(); buildRight(); renderOff();
      $('edBack').onclick = () => { if (st.dirty && !confirm('保存していない変更があります。ホームに戻りますか?')) return; App.show('home'); };
      $('edSave').onclick = save; $('edUndo').onclick = undo;
      $('edName').addEventListener('keydown', (e) => { if (e.key === 'Enter') save(); });
      $('edName').addEventListener('input', () => { st.dirty = true; });
    }
    App.show('editor');
    resize(); fitView(); updateRight(); updateInfo(null);
    if (!running) { running = true; requestAnimationFrame(loop); }
    needDraw = true;
    say('ツールを選んで、マップをドラッグして描きます。売人は3体以上置いてください。');
  }
  window.Editor = { open, _state: st, _api: { randomAll, randomTerrain, randomDealers, save, placeSchool, placeHouse, placeBush, toggleDealer, toData, refresh } };
})();
