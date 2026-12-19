/* 自作マップの保存(ブラウザ内)と、小さなプレビュー描画 */
(() => {
  'use strict';
  const S = window.Shared, T = S.T;
  const KEY = 'wwrpg_maps_v1', MAX = 15;

  // 全体マップ用の色
  const RGB = {
    [T.ROAD]: [58, 61, 74], [T.WALL]: [220, 212, 196], [T.FLOOR]: [200, 182, 148], [T.GRASS]: [62, 130, 70], [T.PLAZA]: [150, 139, 125],
    [T.SHOP1]: [192, 80, 77], [T.SHOP2]: [74, 127, 192], [T.SHOP3]: [199, 162, 60], [T.SHOP4]: [74, 160, 122], [T.TREE]: [28, 84, 44],
    [T.WOOD]: [185, 131, 77], [T.SIDEWALK]: [150, 150, 156], [T.FIELD]: [60, 129, 66],
    [T.WATER]: [47, 111, 184], [T.COBBLE]: [125, 123, 128], [T.BRICKG]: [166, 90, 70], [T.ROCK]: [110, 112, 118],
    [T.STONEW]: [150, 153, 162], [T.BRICKW]: [181, 84, 58], [T.BUSH]: [22, 100, 48],
  };

  function load() {
    try { const a = JSON.parse(localStorage.getItem(KEY) || '[]'); return Array.isArray(a) ? a : []; } catch (e) { return []; }
  }
  function persist(a) {
    try { localStorage.setItem(KEY, JSON.stringify(a)); return true; } catch (e) { return false; }
  }

  // tiles: 250*250 のタイルID配列(見た目の色で描く)
  function previewTiles(canvas, tiles, dealers) {
    canvas.width = 250; canvas.height = 250;
    const c = canvas.getContext('2d'), img = c.createImageData(250, 250);
    for (let i = 0; i < 250 * 250; i++) {
      const col = RGB[tiles[i]] || [0, 0, 0];
      img.data[i * 4] = col[0]; img.data[i * 4 + 1] = col[1]; img.data[i * 4 + 2] = col[2]; img.data[i * 4 + 3] = 255;
    }
    c.putImageData(img, 0, 0);
    c.fillStyle = '#ffd54a';
    for (const d of dealers || []) c.fillRect((d.x != null ? Math.floor(d.x) : d[0]) - 2, (d.y != null ? Math.floor(d.y) : d[1]) - 2, 5, 5);
  }

  window.MapStore = {
    RGB, MAX,
    list() { return load().sort((a, b) => (b.updated || 0) - (a.updated || 0)); },
    toData(entry) { return { name: entry.name, g: entry.g, o: entry.o, d: entry.d }; },
    save(data) {
      const arr = load();
      const entry = { name: data.name, g: data.g, o: data.o, d: data.d, updated: Date.now() };
      const idx = arr.findIndex((m) => m.name === data.name);
      if (idx >= 0) arr[idx] = entry;
      else {
        if (arr.length >= MAX) return { ok: false, error: `保存できるマップは${MAX}個までです。使わないマップを削除してください。` };
        arr.push(entry);
      }
      if (!persist(arr)) return { ok: false, error: 'ブラウザに保存できませんでした(保存容量がいっぱいか、保存が禁止されています)' };
      return { ok: true, overwritten: idx >= 0 };
    },
    remove(name) { persist(load().filter((m) => m.name !== name)); },
    has(name) { return load().some((m) => m.name === name); },
    previewTiles,
    // 保存データ → プレビュー
    previewData(canvas, data) {
      const r = S.buildCustomMap(data);
      if (r.ok) previewTiles(canvas, r.map.tiles, r.map.dealers);
    },
  };
})();
