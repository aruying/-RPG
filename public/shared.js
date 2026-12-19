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

  const T = { ROAD: 0, WALL: 1, FLOOR: 2, GRASS: 3, PLAZA: 4, SHOP1: 5, SHOP2: 6, SHOP3: 7, SHOP4: 8, TREE: 9, WOOD: 10, SIDEWALK: 11, FIELD: 12 };
  const SOLID = new Uint8Array(32);
  [T.WALL, T.SHOP1, T.SHOP2, T.SHOP3, T.SHOP4, T.TREE].forEach((t) => (SOLID[t] = 1));

  const CONST = {
    HP: 10, STAM: 5, WALK: 5, DASH: 10, RADIUS: 0.35, GHOST_SPEED: 8,
    DASH_COST: 1, REGEN_DELAY: 5, REGEN_RATE: 0.5, // 2秒で1回復
    ZOMBIE: { HP: 2, ATK: 1, SPEED: 3, PER_PLAYER: 15, HIT_CD: 1.0, RANGE: 1.1, AGGRO: 14 },
    RANGED: 15, MELEE: 1.9, ITEM_MAX: 6, WEAPON_SLOTS: 3,
    ROLE_TIME: 30, COUNTDOWN: 5, DEALER_RANGE: 3.2, PICKUP_RANGE: 2.2,
    VIEW_W: 48, VIEW_H: 27,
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

    return { W, H, tiles, dealers, blocks, buildings, school: { sch, gym } };
  }

  const MAP = buildMap();

  function tileAt(x, y) {
    if (x < 0 || y < 0 || x >= W || y >= H) return T.WALL;
    return MAP.tiles[y * W + x];
  }
  function isSolidTile(x, y) { return SOLID[tileAt(x, y)] === 1; }
  function collides(x, y, r) {
    const x0 = Math.floor(x - r), x1 = Math.floor(x + r), y0 = Math.floor(y - r), y1 = Math.floor(y + r);
    for (let ty = y0; ty <= y1; ty++) for (let tx = x0; tx <= x1; tx++) if (isSolidTile(tx, ty)) return true;
    return false;
  }
  function slide(e, dx, dy, r) {
    const nx = e.x + dx;
    if (!collides(nx, e.y, r)) e.x = nx;
    const ny = e.y + dy;
    if (!collides(e.x, ny, r)) e.y = ny;
  }
  function blockAt(x, y) {
    for (const b of MAP.blocks) if (x >= b.x && x < b.x + 3 && y >= b.y && y < b.y + 3) return b.ci;
    return -1;
  }
  // 壁を考慮した直線の到達距離
  function rayLength(x, y, ang, maxLen) {
    const sx = Math.cos(ang), sy = Math.sin(ang);
    for (let d = 0.25; d <= maxLen; d += 0.25) if (isSolidTile(Math.floor(x + sx * d), Math.floor(y + sy * d))) return d - 0.25;
    return maxLen;
  }

  return { W, H, COLORS, T, SOLID, CONST, ITEMS, WEAPONS, ROLES, MAP, CENTER, PLAZA_R, hash2, tileAt, isSolidTile, collides, slide, blockAt, rayLength };
});
