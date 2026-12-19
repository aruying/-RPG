/* サーバーとクライアントで共有する定数・マップ生成・当たり判定 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.Shared = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const W = 250, H = 250;

  const COLORS = [
    { id: 'red', name: '赤', hex: '#e53935' },
    { id: 'blue', name: '青', hex: '#1e63e9' },
    { id: 'green', name: '緑', hex: '#1faa4b' },
    { id: 'yellow', name: '黄', hex: '#f6d51f' },
    { id: 'black', name: '黒', hex: '#26282c' },
    { id: 'white', name: '白', hex: '#f3f3f3' },
    { id: 'orange', name: 'オレンジ', hex: '#fb8c00' },
    { id: 'pink', name: 'ピンク', hex: '#ff6fae' },
    { id: 'lime', name: '黄緑', hex: '#9be22b' },
    { id: 'cyan', name: '水色', hex: '#4fd3f2' },
    { id: 'brown', name: '茶', hex: '#8d5a35' },
    { id: 'purple', name: '紫', hex: '#8e44d6' },
  ];

  // SIDEWALK = コンクリート、WOOD = 木の板、SHOP1〜4 = 家/商店の屋根、WALL = 学校の壁
  const T = { ROAD: 0, WALL: 1, FLOOR: 2, GRASS: 3, PLAZA: 4, SHOP1: 5, SHOP2: 6, SHOP3: 7, SHOP4: 8, TREE: 9, WOOD: 10, SIDEWALK: 11, FIELD: 12, WATER: 13, COBBLE: 14, BRICKG: 15, ROCK: 16, STONEW: 17, BRICKW: 18, BUSH: 19 };
  const SOLID = new Uint8Array(32); // 歩けない
  [T.WALL, T.SHOP1, T.SHOP2, T.SHOP3, T.SHOP4, T.TREE, T.WATER, T.ROCK, T.STONEW, T.BRICKW].forEach((t) => (SOLID[t] = 1));
  const RAYSOLID = SOLID.slice(); // 弾を止める(水の上は弾が通る)
  RAYSOLID[T.WATER] = 0;

  const CONST = {
    HP: 10, STAM: 5, WALK: 5, DASH: 10, RADIUS: 0.35, GHOST_SPEED: 8,
    DASH_COST: 1, REGEN_DELAY: 5, REGEN_RATE: 1, // 1秒で1回復
    ZOMBIE: { HP: 2, ATK: 1, SPEED: 3, PER_PLAYER: 15, HIT_CD: 1.0, RANGE: 1.1, AGGRO: 14 },
    MELEE_FIST: 3.7, MELEE_WEAPON: 4.0, // 近接攻撃の届く距離(旧 1.7 / 2.0 に +2m)
    BOW_RANGE: 20, BOW_HALF_W: 0.25, STUN_RANGE: 15, STUN_HALF_W: 0.55, // 弓は20m・幅0.5マス / スタン
    ITEM_MAX: 6, WEAPON_SLOTS: 3,
    ROLE_TIME: 30, COUNTDOWN: 5, DEALER_RANGE: 3.2, PICKUP_RANGE: 2.2,
    VIEW_W: 64, VIEW_H: 36,
  };

  const ITEMS = {
    crystal: { name: '水晶玉', price: 8, icon: 'crystal', needsBlock: true, desc: '広場の誰かのイメージカラーのブロックの上に乗って使うと、その人を占える。' },
    powder: { name: '霊媒の粉', price: 5, icon: 'powder', desc: '使うと、今生存している人の名前の一覧を表示する。' },
    stamina: { name: 'スタミナ丼', price: 3, icon: 'stamina', desc: 'スタミナを15秒間無限に使える。' },
    arrow: { name: '矢', price: 2, icon: 'arrow', desc: '弓で攻撃するときに1本消費する。(同じ欄に最大6本まで)' },
    blessing: { name: '神の加護', price: 5, icon: 'blessing', needsBlock: true, desc: '広場のイメージカラーブロックの上で使うと、その人を無敵にできる。(その日の夜の間)' },
    invis: { name: '透明水', price: 6, icon: 'invis', desc: '30秒間、他のプレイヤーから見えなくなる。' },
    gps: { name: 'GPS', price: 6, icon: 'gps', desc: '30秒間、全員の位置をマップとゲーム画面に表示する。' },
  };
  const WEAPONS = {
    cross: { name: '十字架', price: 4, icon: 'cross', desc: '誰かに当たると消える。狐を一撃で倒せる。', kind: 'melee' },
    bow: { name: '弓', price: 3, icon: 'bow', desc: '矢を消費して15m先まで直線攻撃。当たれば一撃。攻撃ボタンを離した瞬間に発射。', kind: 'ranged' },
    axe: { name: '斧', price: 5, icon: 'axe', wolfOnly: true, desc: '人狼だけが購入できる。相手を一撃で倒せるが、一度振ると消える。', kind: 'melee' },
    stun: { name: 'スタン', price: 4, icon: 'stun', desc: '15m先まで直線攻撃。当たると相手を3秒間動けなくする。', kind: 'ranged' },
  };

  const ROLES = {
    wolf: { name: '人狼', team: '人狼陣営', win: '市民陣営をすべて倒すことで勝利となる。', ability: '売人から斧を購入することができる。', color: '#e0334c' },
    citizen: { name: '市民', team: '市民陣営', win: '人狼をすべて倒すことで勝利となる。', ability: '特になし。', color: '#4aa3ff' },
    mad: { name: '狂人', team: '人狼陣営', win: '市民陣営をすべて倒すことで勝利となる。', ability: '占い結果が市民と表示される。', color: '#b04be0' },
    fox: { name: '狐', team: '第三陣営', win: '人狼陣営か市民陣営が勝利条件を満たしたとき生存していたら、単独勝利となる。', ability: '夜中は無敵。十字架で攻撃されると朝夜関係なく死ぬ。占い結果は狐と表示される。', color: '#f0a030' },
  };

  const SHOP_NAMES = ['八百屋', 'ラーメン', '書店', '薬局', 'カフェ', '花屋', 'パン屋', '酒屋', '電器店', '雑貨', '寿司', '床屋', '文具店', '洋服店'];

  function hash2(x, y, s) {
    let n = (Math.imul(x | 0, 374761393) + Math.imul(y | 0, 668265263) + Math.imul(s | 0, 1442695041)) | 0;
    n = Math.imul(n ^ (n >>> 13), 1274126177);
    n = n ^ (n >>> 16);
    return (n >>> 0) / 4294967296;
  }

  const CENTER = { x: 125, y: 125 };
  const PLAZA_R = 21.5;

  function buildMap() {
    const tiles = new Uint8Array(W * H);
    const buildings = [];
    const idx = (x, y) => y * W + x;
    const inb = (x, y) => x >= 0 && y >= 0 && x < W && y < H;
    const set = (x, y, t) => { if (inb(x, y)) tiles[idx(x, y)] = t; };
    const get = (x, y) => (inb(x, y) ? tiles[idx(x, y)] : T.WALL);
    const rect = (x0, y0, x1, y1, t) => { for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) set(x, y, t); };

    const dealers = [
      { x: 30.5, y: 43.5 }, // 左上(校庭)
      { x: 222.5, y: 45.5 }, // 右上(商店街)
      { x: 30.5, y: 232.5 }, // 左下(商店街)
      { x: 222.5, y: 225.5 }, // 右下(商店街)
      { x: 125.5, y: 125.5 }, // 中央(広場)
    ];
    const avoidRects = dealers.map((d) => [Math.floor(d.x) - 7, Math.floor(d.y) - 7, Math.floor(d.x) + 7, Math.floor(d.y) + 7]);
    const park = [6, 160, 56, 215];
    avoidRects.push(park);

    // ---- 学校(左上) ----
    rect(1, 1, 104, 102, T.GRASS);
    rect(68, 52, 98, 96, T.FIELD);
    const sch = [10, 10, 90, 34];
    const gym = [10, 52, 60, 86];
    rect(sch[0], sch[1], sch[2], sch[3], T.WALL);
    rect(sch[0] + 1, sch[1] + 1, sch[2] - 1, sch[3] - 1, T.FLOOR);
    const wx = [];
    for (let i = 0; i <= 6; i++) wx.push(10 + Math.round((i * 80) / 6));
    for (let i = 0; i <= 6; i++) {
      for (let y = 11; y <= 19; y++) set(wx[i], y, T.WALL);
      for (let y = 25; y <= 33; y++) set(wx[i], y, T.WALL);
    }
    for (let x = 10; x <= 90; x++) { set(x, 20, T.WALL); set(x, 24, T.WALL); }
    for (let i = 0; i < 6; i++) {
      const cx = Math.floor((wx[i] + wx[i + 1]) / 2);
      set(cx, 20, T.FLOOR); set(cx + 1, 20, T.FLOOR);
      set(cx, 24, T.FLOOR); set(cx + 1, 24, T.FLOOR);
      set(cx, 34, T.FLOOR); set(cx + 1, 34, T.FLOOR);
    }
    for (let y = 21; y <= 23; y++) { set(10, y, T.FLOOR); set(90, y, T.FLOOR); }
    // 体育館
    rect(gym[0], gym[1], gym[2], gym[3], T.WALL);
    rect(gym[0] + 1, gym[1] + 1, gym[2] - 1, gym[3] - 1, T.WOOD);
    for (let x = 33; x <= 36; x++) set(x, gym[1], T.WOOD);
    for (let y = 66; y <= 69; y++) set(gym[2], y, T.WOOD);
    // 校庭の木
    for (let y = 2; y <= 100; y++) for (let x = 2; x <= 103; x++) {
      if (get(x, y) !== T.GRASS) continue;
      const nearB = (x >= sch[0] - 3 && x <= sch[2] + 3 && y >= sch[1] - 3 && y <= sch[3] + 3) || (x >= gym[0] - 3 && x <= gym[2] + 3 && y >= gym[1] - 3 && y <= gym[3] + 3);
      if (nearB) continue;
      if (avoidRects.some((r) => x >= r[0] && x <= r[2] && y >= r[1] && y <= r[3])) continue;
      if (hash2(x, y, 11) < 0.012) set(x, y, T.TREE);
    }

    // ---- 公園(左下) ----
    rect(park[0], park[1], park[2], park[3], T.GRASS);
    rect(30, park[1], 32, park[3], T.SIDEWALK);
    rect(park[0], 186, park[2], 188, T.SIDEWALK);
    for (let y = park[1]; y <= park[3]; y++) for (let x = park[0]; x <= park[2]; x++) {
      if (get(x, y) === T.GRASS && hash2(x, y, 23) < 0.045) set(x, y, T.TREE);
    }

    // ブッシュ(3x3、入ると外から見えない)
    for (const [bx, by] of [[9, 164], [40, 170], [12, 198], [44, 203], [20, 175]]) {
      for (let yy = 0; yy < 3; yy++) for (let xx = 0; xx < 3; xx++) set(bx + xx, by + yy, T.BUSH);
    }

    // ---- 商店街 ----
    const hitsAvoid = (x0, y0, x1, y1) => avoidRects.some((r) => !(x1 < r[0] || x0 > r[2] || y1 < r[1] || y0 > r[3]));
    function district(x0, y0, x1, y1, seed) {
      let y = y0 + 4, row = 0;
      while (y + 8 < y1) {
        const bh = 8 + Math.floor(hash2(row, seed, 1) * 3);
        let x = x0 + 4 + Math.floor(hash2(row, seed, 2) * 4), col = 0;
        while (x + 8 < x1) {
          const bw = 9 + Math.floor(hash2(col, row * 7 + seed, 3) * 7);
          const ex = Math.min(x + bw - 1, x1 - 3);
          const ey = y + bh - 1;
          if (ex - x >= 7 && !hitsAvoid(x - 1, y - 1, ex + 1, ey + 1)) {
            for (let yy = y - 1; yy <= ey + 1; yy++) for (let xx = x - 1; xx <= ex + 1; xx++) if (get(xx, yy) === T.ROAD) set(xx, yy, T.SIDEWALK);
            const kind = Math.floor(hash2(x, y, 5) * 4);
            rect(x, y, ex, ey, T.SHOP1 + kind);
            buildings.push({ x0: x, y0: y, x1: ex, y1: ey, kind, name: SHOP_NAMES[Math.floor(hash2(x, y, 9) * SHOP_NAMES.length)] });
          }
          x += bw + 5; col++;
        }
        y += bh + 6; row++;
      }
    }
    district(150, 2, 248, 100, 101);
    district(150, 150, 248, 248, 202);
    district(4, 150, 100, 248, 303);
    // 広場の周りの通り沿いにも少しだけ店を置く
    district(104, 150, 148, 248, 404);
    district(104, 2, 148, 100, 505);

    // ---- 広場 ----
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const dx = x + 0.5 - CENTER.x, dy = y + 0.5 - CENTER.y;
      if (dx * dx + dy * dy <= PLAZA_R * PLAZA_R) set(x, y, T.PLAZA);
    }
    // 外周の壁
    for (let i = 0; i < W; i++) { set(i, 0, T.WALL); set(i, H - 1, T.WALL); }
    for (let i = 0; i < H; i++) { set(0, i, T.WALL); set(W - 1, i, T.WALL); }

    // ---- イメージカラーブロック(3x3 x 12) ----
    const blocks = [];
    for (let i = 0; i < 12; i++) {
      const a = (-90 + i * 30) * Math.PI / 180;
      const cx = Math.round(CENTER.x + 13.5 * Math.cos(a));
      const cy = Math.round(CENTER.y + 13.5 * Math.sin(a));
      blocks.push({ ci: i, x: cx - 1, y: cy - 1, cx: cx + 0.5, cy: cy + 0.5 });
    }

    const ground = Uint8Array.from(tiles);
    for (let i = 0; i < ground.length; i++) if (ground[i] === T.TREE || ground[i] === T.BUSH) ground[i] = T.GRASS;
    return { W, H, tiles, ground, dealers, blocks, buildings, school: { sch, gym }, custom: false, name: '標準マップ' };
  }

  const DEFAULT_MAP = buildMap();

  // ---- マップごとの当たり判定(部屋ごとに別のマップを使えるように、worldにまとめる) ----
  function makeWorld(map) {
    const mw = map.W, mh = map.H, tiles = map.tiles;
    const tileAt = (x, y) => (x < 0 || y < 0 || x >= mw || y >= mh ? T.WALL : tiles[y * mw + x]);
    const isSolidTile = (x, y) => SOLID[tileAt(x, y)] === 1;
    const isBush = (x, y) => tileAt(Math.floor(x), Math.floor(y)) === T.BUSH;
    const collides = (x, y, r) => {
      const x0 = Math.floor(x - r), x1 = Math.floor(x + r), y0 = Math.floor(y - r), y1 = Math.floor(y + r);
      for (let ty = y0; ty <= y1; ty++) for (let tx = x0; tx <= x1; tx++) if (SOLID[tileAt(tx, ty)] === 1) return true;
      return false;
    };
    const slide = (e, dx, dy, r) => {
      const nx = e.x + dx;
      if (!collides(nx, e.y, r)) e.x = nx;
      const ny = e.y + dy;
      if (!collides(e.x, ny, r)) e.y = ny;
    };
    const blockAt = (x, y) => {
      for (const b of map.blocks) if (x >= b.x && x < b.x + 3 && y >= b.y && y < b.y + 3) return b.ci;
      return -1;
    };
    const rayLength = (x, y, ang, maxLen) => {
      const sx = Math.cos(ang), sy = Math.sin(ang);
      for (let d = 0.25; d <= maxLen; d += 0.25) if (RAYSOLID[tileAt(Math.floor(x + sx * d), Math.floor(y + sy * d))] === 1) return d - 0.25;
      return maxLen;
    };
    return { map, tileAt, isSolidTile, isBush, collides, slide, blockAt, rayLength };
  }

  // ---- カスタムマップ ----
  const GROUND_IDS = [T.GRASS, T.SIDEWALK, T.WATER, T.COBBLE, T.BRICKG, T.WOOD]; // 草/コンクリート/水/丸石/レンガ/木の板
  const GROUND_OK = new Uint8Array(32);
  GROUND_IDS.concat([T.PLAZA, T.FLOOR]).forEach((t) => (GROUND_OK[t] = 1));
  const OBJ_OK = new Uint8Array(32);
  [T.SHOP1, T.SHOP2, T.SHOP3, T.SHOP4, T.TREE, T.ROCK, T.STONEW, T.BRICKW, T.BUSH, T.WALL].forEach((t) => (OBJ_OK[t] = 1));
  const EDIT = { SCHOOL_MIN: 12, DEALER_MIN: 3, DEALER_MAX: 10, HOUSE_MIN: 2, BUSH_SIZE: 3 };
  const BASE = 97; // 'a'
  const idToChar = (id) => String.fromCharCode(BASE + id);

  function rleEncode(str) {
    let out = '', i = 0;
    while (i < str.length) {
      let j = i;
      while (j < str.length && str[j] === str[i]) j++;
      out += str[i] + (j - i).toString(36) + ';';
      i = j;
    }
    return out;
  }
  function rleDecode(str, expect) {
    if (typeof str !== 'string' || str.length > 700000) return null;
    const parts = str.split(';');
    const out = [];
    let total = 0;
    for (const part of parts) {
      if (!part) continue;
      const n = parseInt(part.slice(1), 36);
      if (!(n > 0)) return null;
      total += n;
      if (total > expect) return null;
      out.push(part[0].repeat(n));
    }
    const res = out.join('');
    return res.length === expect ? res : null;
  }

  function makeBlocks() {
    const blocks = [];
    for (let i = 0; i < 12; i++) {
      const a = (-90 + i * 30) * Math.PI / 180;
      const cx = Math.round(CENTER.x + 13.5 * Math.cos(a));
      const cy = Math.round(CENTER.y + 13.5 * Math.sin(a));
      blocks.push({ ci: i, x: cx - 1, y: cy - 1, cx: cx + 0.5, cy: cy + 0.5 });
    }
    return blocks;
  }
  const inPlaza = (x, y) => { const dx = x + 0.5 - CENTER.x, dy = y + 0.5 - CENTER.y; return dx * dx + dy * dy <= PLAZA_R * PLAZA_R; };

  // 保存データ {name, g(地面のRLE), o(障害物のRLE), d:[[x,y],...]} から遊べるマップを作る。検証もここで行う。
  function buildCustomMap(data) {
    try {
      if (!data || typeof data !== 'object') return { ok: false, error: 'マップデータがありません' };
      const g = rleDecode(data.g, W * H), o = rleDecode(data.o, W * H);
      if (g === null || o === null) return { ok: false, error: 'マップデータが壊れています' };
      const ground = new Uint8Array(W * H), tiles = new Uint8Array(W * H);
      for (let i = 0; i < W * H; i++) {
        const gi = g.charCodeAt(i) - BASE, oi = o.charCodeAt(i) - BASE;
        if (!(gi >= 0 && gi < 32 && GROUND_OK[gi])) return { ok: false, error: 'マップデータに不正な地面があります' };
        if (oi !== 0 && !(oi > 0 && oi < 32 && OBJ_OK[oi])) return { ok: false, error: 'マップデータに不正な障害物があります' };
        ground[i] = gi; tiles[i] = oi || gi;
      }
      // 広場を中央に必ず置く
      for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (inPlaza(x, y)) { ground[y * W + x] = T.PLAZA; tiles[y * W + x] = T.PLAZA; }
      // 外周は壁
      for (let i = 0; i < W; i++) { tiles[i] = T.WALL; tiles[(H - 1) * W + i] = T.WALL; }
      for (let i = 0; i < H; i++) { tiles[i * W] = T.WALL; tiles[i * W + W - 1] = T.WALL; }
      // 売人
      const d = data.d;
      if (!Array.isArray(d) || d.length < EDIT.DEALER_MIN || d.length > EDIT.DEALER_MAX) return { ok: false, error: `売人は${EDIT.DEALER_MIN}〜${EDIT.DEALER_MAX}体にしてください(いま${Array.isArray(d) ? d.length : 0}体)` };
      const dealers = [], seen = new Set();
      for (const q of d) {
        const x = Array.isArray(q) ? Math.floor(q[0]) : NaN, y = Array.isArray(q) ? Math.floor(q[1]) : NaN;
        if (!(x > 0 && y > 0 && x < W - 1 && y < H - 1)) return { ok: false, error: '売人の位置が不正です' };
        if (SOLID[tiles[y * W + x]]) return { ok: false, error: '売人が障害物や水の上にいます' };
        if (seen.has(y * W + x)) return { ok: false, error: '売人が同じ場所に重なっています' };
        seen.add(y * W + x);
        dealers.push({ x: x + 0.5, y: y + 0.5 });
      }
      // 広場から歩いて行けるか
      const reach = new Uint8Array(W * H), stack = [CENTER.y * W + CENTER.x];
      reach[stack[0]] = 1;
      while (stack.length) {
        const c = stack.pop(), cx = c % W, cy = (c / W) | 0;
        for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
          const nx = cx + dx, ny = cy + dy;
          if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
          const ni = ny * W + nx;
          if (reach[ni] || SOLID[tiles[ni]]) continue;
          reach[ni] = 1; stack.push(ni);
        }
      }
      for (const q of dealers) if (!reach[Math.floor(q.y) * W + Math.floor(q.x)]) return { ok: false, error: '広場から歩いて行けない売人がいます(壁や水で囲まれています)' };
      const name = String(data.name == null ? 'マイマップ' : data.name).replace(/[\u0000-\u001f<>]/g, '').trim().slice(0, 16) || 'マイマップ';
      return { ok: true, map: { W, H, tiles, ground, dealers, blocks: makeBlocks(), buildings: [], custom: true, name } };
    } catch (e) {
      return { ok: false, error: 'マップデータを読み込めませんでした' };
    }
  }

  return { W, H, COLORS, T, SOLID, RAYSOLID, CONST, ITEMS, WEAPONS, ROLES, CENTER, PLAZA_R, EDIT, GROUND_IDS, BASE, idToChar,
    MAP: DEFAULT_MAP, DEFAULT_MAP, hash2, makeWorld, buildCustomMap, rleEncode, rleDecode, makeBlocks, inPlaza };
});
