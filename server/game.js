'use strict';
const Shared = require('../public/shared.js');
const { COLORS, CONST, ITEMS, WEAPONS } = Shared;

const TICK = 30;
const DT = 1 / TICK;
const SNAP_EVERY = 2;
const VX = 36, VY = 21; // 送信範囲(画面64x36より少し広め)

const round2 = (v) => Math.round(v * 100) / 100;
const dist2 = (a, b) => (a.x - b.x) * (a.x - b.x) + (a.y - b.y) * (a.y - b.y);

function limitsFor(n) {
  return {
    maxWolves: n >= 10 ? 4 : n >= 8 ? 3 : n >= 5 ? 2 : 1,
    maxMads: n >= 10 ? 3 : n >= 8 ? 2 : n >= 5 ? 1 : 0,
    foxAvailable: n >= 5,
  };
}

function cleanName(s, fallback) {
  s = String(s == null ? '' : s).replace(/[\u0000-\u001f\u007f<>]/g, '').trim().slice(0, 10);
  return s || fallback;
}

class Room {
  constructor(code, server) {
    this.code = code;
    this.server = server;
    this.players = new Map();
    this.nextId = 1;
    this.hostId = null;
    this.settings = { morning: 120, night: 180, wolves: 1, mads: 0, fox: true };
    this.customData = null; // 自作マップの保存データ(nullなら標準マップ)
    this.map = Shared.DEFAULT_MAP;
    this.world = Shared.makeWorld(this.map);
    this.resetGameState();
    this.phase = 'lobby';
    this.emptySince = null;
  }

  resetGameState() {
    this.phase = 'lobby';
    this.now = 0;
    this.phaseEnd = 0;
    this.day = 0;
    this.zombies = [];
    this.drops = [];
    this.corpses = [];
    this.fx = [];
    this.nextEntity = 1;
    this.tickCount = 0;
    this.needWinCheck = false;
    this.result = null;
  }

  // ---------- ロビー ----------
  freeColor(pref) {
    const used = new Set([...this.players.values()].map((p) => p.color));
    if (pref != null && !used.has(pref)) return pref;
    for (let i = 0; i < COLORS.length; i++) if (!used.has(i)) return i;
    return 0;
  }

  addPlayer(ws, name) {
    const id = this.nextId++;
    const p = {
      id, token: Math.random().toString(36).slice(2) + Math.random().toString(36).slice(2),
      ws, name: cleanName(name, `プレイヤー${id}`), color: this.freeColor(), connected: true, dcAt: 0,
    };
    this.players.set(id, p);
    if (this.hostId == null) this.hostId = id;
    return p;
  }

  removePlayer(p) {
    this.players.delete(p.id);
    if (this.hostId === p.id) {
      const next = [...this.players.values()].find((q) => q.connected) || [...this.players.values()][0];
      this.hostId = next ? next.id : null;
    }
  }

  roomInfo() {
    const n = this.players.size;
    const lim = limitsFor(n);
    return {
      code: this.code, phase: this.phase, hostId: this.hostId,
      players: [...this.players.values()].map((p) => ({ id: p.id, name: p.name, color: p.color, connected: p.connected })),
      settings: this.settings, limits: lim,
      map: { name: this.map.name, custom: !!this.customData },
    };
  }

  broadcastRoom() {
    const info = this.roomInfo();
    for (const p of this.players.values()) this.send(p, { t: 'room', you: p.id, ...info });
  }

  send(p, msg) {
    if (p.ws && p.ws.readyState === 1) {
      try { p.ws.send(JSON.stringify(msg)); } catch (e) { /* ignore */ }
    }
  }
  broadcast(msg) { for (const p of this.players.values()) this.send(p, msg); }
  toast(p, text, kind) { this.send(p, { t: 'toast', text, kind: kind || 'info' }); }

  setSettings(p, s) {
    if (p.id !== this.hostId || this.phase !== 'lobby' || !s) return;
    const num = (v, lo, hi, d) => { v = Math.round(Number(v)); return Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : d; };
    const st = this.settings;
    if ('morning' in s) st.morning = num(s.morning, 10, 300, st.morning);
    if ('night' in s) st.night = num(s.night, 10, 300, st.night);
    if ('wolves' in s) st.wolves = num(s.wolves, 1, 4, st.wolves);
    if ('mads' in s) st.mads = num(s.mads, 0, 3, st.mads);
    if ('fox' in s) st.fox = !!s.fox;
    this.broadcastRoom();
  }

  // ホストがマップを選ぶ(data=null で標準マップ)
  chooseMap(p, data) {
    if (p.id !== this.hostId || this.phase !== 'lobby') return;
    if (!data) {
      this.customData = null; this.map = Shared.DEFAULT_MAP;
    } else {
      const r = Shared.buildCustomMap(data);
      if (!r.ok) { this.send(p, { t: 'mapResult', ok: false, error: r.error }); return; }
      this.customData = data; this.map = r.map;
    }
    this.world = Shared.makeWorld(this.map);
    this.send(p, { t: 'mapResult', ok: true, name: this.map.name });
    this.broadcastRoom();
  }

  setColor(p, ci) {
    if (this.phase !== 'lobby') return;
    ci = Math.round(Number(ci));
    if (!(ci >= 0 && ci < COLORS.length)) return;
    for (const q of this.players.values()) if (q !== p && q.color === ci) { this.toast(p, 'その色は他の人が使っています', 'warn'); return; }
    p.color = ci;
    this.broadcastRoom();
  }

  setName(p, name) {
    if (this.phase !== 'lobby') return;
    p.name = cleanName(name, p.name);
    this.broadcastRoom();
  }

  // ---------- 開始・役職 ----------
  start(p) {
    if (p.id !== this.hostId || this.phase !== 'lobby') return;
    const list = [...this.players.values()].filter((q) => q.connected);
    if (list.length < 4) { this.toast(p, '4人以上集まらないと開始できません', 'warn'); return; }
    // 切断中の人は除外
    for (const q of [...this.players.values()]) if (!q.connected) this.removePlayer(q);
    const n = this.players.size;
    const lim = limitsFor(n);
    const wolves = Math.min(Math.max(1, this.settings.wolves), lim.maxWolves);
    const mads = Math.min(this.settings.mads, lim.maxMads);
    const fox = lim.foxAvailable && this.settings.fox && Math.random() < 0.5;
    const roles = [];
    for (let i = 0; i < wolves; i++) roles.push('wolf');
    for (let i = 0; i < mads; i++) roles.push('mad');
    if (fox) roles.push('fox');
    while (roles.length < n) roles.push('citizen');
    for (let i = roles.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [roles[i], roles[j]] = [roles[j], roles[i]]; }

    this.resetGameState();
    this.zombieSeq = 0;
    let k = 0;
    for (const q of this.players.values()) {
      q.role = roles[k++];
      q.alive = true;
      q.hp = CONST.HP; q.stam = CONST.STAM; q.gold = 0;
      q.items = []; q.weapons = [null, null, null]; q.slot = 0;
      q.aim = 0; q.input = { mx: 0, my: 0, dash: false };
      q.stunUntil = 0; q.invisUntil = 0; q.gpsUntil = 0; q.infStamUntil = 0; q.protectNight = -1;
      q.lastDash = -99; q.atkReadyAt = 0; q.charging = false; q.roleDone = false; q.notes = {};
      const b = this.map.blocks[q.color];
      q.x = b.cx; q.y = b.cy;
      q.lastSeq = 0;
    }
    this.phase = 'roles';
    this.phaseEnd = this.now + CONST.ROLE_TIME;
    for (const q of this.players.values()) { this.sendMap(q); this.sendRole(q); }
    this.broadcastRoom();
  }

  sendMap(q) { this.send(q, { t: 'mapData', data: this.customData }); }

  sendRole(q) {
    this.send(q, { t: 'roles', role: q.role, left: Math.max(0, this.phaseEnd - this.now), total: this.players.size, done: [...this.players.values()].filter((x) => x.roleDone).length });
  }

  roleDone(p) {
    if (this.phase !== 'roles') return;
    p.roleDone = true;
    const done = [...this.players.values()].filter((x) => x.roleDone).length;
    this.broadcast({ t: 'roleProg', done, total: this.players.size });
  }

  toCountdown() {
    this.phase = 'countdown';
    this.phaseEnd = this.now + CONST.COUNTDOWN;
    this.broadcast({ t: 'phase', phase: 'countdown' });
  }

  startMorning(day) {
    this.phase = 'morning';
    this.day = day;
    this.zombies = [];
    this.phaseEnd = this.now + this.settings.morning;
    if (day > 1) for (const p of this.players.values()) if (p.alive) p.hp = Math.min(CONST.HP, p.hp + 5);
    this.broadcast({ t: 'banner', text: `朝${day}日目`, kind: 'morning' });
  }

  startNight() {
    this.phase = 'night';
    this.phaseEnd = this.now + this.settings.night;
    this.spawnZombies();
    this.broadcast({ t: 'banner', text: `夜${this.day}日目`, kind: 'night' });
  }

  spawnZombies() {
    const count = this.players.size * CONST.ZOMBIE.PER_PLAYER;
    const alive = [...this.players.values()].filter((p) => p.alive);
    for (let i = 0; i < count; i++) {
      for (let tries = 0; tries < 25; tries++) {
        const x = 2 + Math.random() * (this.map.W - 4), y = 2 + Math.random() * (this.map.H - 4);
        if (this.world.collides(x, y, 0.4)) continue;
        if (alive.some((p) => dist2(p, { x, y }) < 15 * 15)) continue;
        this.zombies.push({ id: this.nextEntity++, x, y, hp: CONST.ZOMBIE.HP, a: Math.random() * 6.28, hitAt: 0, stunUntil: 0, thinkAt: Math.random() * 0.3, target: null, wander: Math.random() * 6.28, wanderUntil: 0, blockedT: 0 });
        break;
      }
    }
  }

  // ---------- 進行 ----------
  tick() {
    if (this.phase === 'lobby') return;
    this.now += DT;
    this.tickCount++;
    if (this.phase === 'roles') {
      const all = [...this.players.values()].every((p) => p.roleDone || !p.connected);
      if (this.now >= this.phaseEnd || all) this.toCountdown();
      return;
    }
    if (this.phase === 'ended') return;
    if (this.phase === 'countdown') {
      if (this.now >= this.phaseEnd) this.startMorning(1);
    } else {
      this.simulate();
      if (this.phase === 'ended') return;
      if (this.now >= this.phaseEnd) {
        if (this.phase === 'morning') this.startNight();
        else this.startMorning(this.day + 1);
      }
    }
    if (this.tickCount % SNAP_EVERY === 0) this.sendSnapshots();
  }

  isInvincible(p, bypassFox) {
    if (!p.alive) return true;
    if (p.protectNight === this.day && this.phase === 'night') return true;
    if (!bypassFox && p.role === 'fox' && this.phase === 'night') return true;
    return false;
  }

  simulate() {
    const now = this.now;
    for (const p of this.players.values()) {
      if (!p.connected && p.alive && Date.now() - p.dcAt > 60000) { this.kill(p, null); continue; }
      this.updatePlayer(p, now);
    }
    this.updateZombies(now);
    if (this.needWinCheck) { this.needWinCheck = false; this.checkWin(); }
  }

  updatePlayer(p, now) {
    if (!p.alive) {
      const m = p.input;
      const len = Math.hypot(m.mx, m.my);
      if (len > 0.01) this.world.slide(p, (m.mx / len) * CONST.GHOST_SPEED * DT, (m.my / len) * CONST.GHOST_SPEED * DT, CONST.RADIUS);
      return;
    }
    const stunned = p.stunUntil > now;
    if (stunned) { p.charging = false; }
    const inf = p.infStamUntil > now;
    const m = p.input;
    let len = Math.hypot(m.mx, m.my);
    const moving = len > 0.01 && !stunned;
    let speed = CONST.WALK;
    if (moving && m.dash) {
      p.lastDash = now;
      if (inf || p.stam > 0) { speed = CONST.DASH; if (!inf) p.stam = Math.max(0, p.stam - CONST.DASH_COST * DT); }
    } else if (now - p.lastDash >= CONST.REGEN_DELAY) {
      p.stam = Math.min(CONST.STAM, p.stam + CONST.REGEN_RATE * DT);
    }
    if (moving) this.world.slide(p, (m.mx / len) * speed * DT, (m.my / len) * speed * DT, CONST.RADIUS);
  }

  // aからbまでの間に壁・障害物がないか(あれば攻撃は通らない。水の上は通る)
  hasLine(a, b) {
    const dx = b.x - a.x, dy = b.y - a.y, d = Math.hypot(dx, dy);
    if (d < 0.5) return true;
    return this.world.rayLength(a.x, a.y, Math.atan2(dy, dx), d) >= d - 0.01;
  }

  nearestTarget(p, range, arcCos, ang) {
    let best = null, bd = range * range;
    const check = (e, isZ) => {
      const dx = e.x - p.x, dy = e.y - p.y;
      const d2 = dx * dx + dy * dy;
      if (d2 > bd) return;
      if (!this.hasLine(p, e)) return; // 壁や障害物の向こうには届かない
      if (d2 > 1e-6) {
        const d = Math.sqrt(d2);
        if ((dx * Math.cos(ang) + dy * Math.sin(ang)) / d < arcCos) return;
      }
      best = { e, isZ }; bd = d2;
    };
    for (const q of this.players.values()) if (q !== p && q.alive) check(q, false);
    for (const z of this.zombies) check(z, true);
    return best;
  }

  // 直線攻撃の当たり判定 (最初に当たった対象を返す)
  rayTarget(p, ang, maxLen, halfW) {
    const len = this.world.rayLength(p.x, p.y, ang, maxLen);
    const sx = Math.cos(ang), sy = Math.sin(ang);
    let best = null, bt = len + 1;
    const test = (e, isZ) => {
      const rx = e.x - p.x, ry = e.y - p.y;
      const t = rx * sx + ry * sy;
      if (t < 0 || t > len) return;
      const perp = Math.abs(rx * sy - ry * sx);
      if (perp <= halfW && t < bt) { best = { e, isZ }; bt = t; }
    };
    for (const q of this.players.values()) if (q !== p && q.alive) test(q, false);
    for (const z of this.zombies) test(z, true);
    return { target: best, len: best ? bt : len };
  }

  attack(p, phase, aim) {
    if (!['countdown', 'morning', 'night'].includes(this.phase) || this.phase === 'countdown') return;
    if (typeof aim === 'number' && Number.isFinite(aim)) p.aim = aim;
    if (!p.alive) return;
    const now = this.now;
    const w = p.weapons[p.slot];
    if (w === 'bow') {
      if (phase === 'down') { if (p.stunUntil <= now) p.charging = true; return; }
      if (phase === 'up') {
        if (!p.charging) return;
        p.charging = false;
        if (p.stunUntil > now || now < p.atkReadyAt) return;
        const ai = p.items.findIndex((i) => i.id === 'arrow');
        if (ai < 0) { this.toast(p, '矢がありません', 'warn'); return; }
        this.consumeItem(p, ai);
        p.atkReadyAt = now + 0.8;
        this.fireRay(p, 'bow');
      }
      return;
    }
    if (phase !== 'down') return;
    if (p.stunUntil > now || now < p.atkReadyAt) return;
    if (w === 'stun') { p.atkReadyAt = now + 1.0; this.fireRay(p, 'stun'); return; }
    this.melee(p, w);
  }

  fireRay(p, kind) {
    const bow = kind === 'bow';
    const { target, len } = this.rayTarget(p, p.aim, bow ? CONST.BOW_RANGE : CONST.STUN_RANGE, bow ? CONST.BOW_HALF_W : CONST.STUN_HALF_W);
    this.emitFx({ k: 'shot', i: p.id, w: kind, x1: round2(p.x), y1: round2(p.y), x2: round2(p.x + Math.cos(p.aim) * len), y2: round2(p.y + Math.sin(p.aim) * len) });
    if (!target) return;
    const { e, isZ } = target;
    if (kind === 'bow') {
      if (isZ) this.hurtZombie(e, 99, p); else this.damagePlayer(e, 99, p, {});
    } else if (kind === 'stun') {
      if (isZ) e.stunUntil = this.now + 3;
      else if (!this.isInvincible(e, false)) { e.stunUntil = this.now + 3; e.charging = false; this.emitFx({ k: 'stun', x: round2(e.x), y: round2(e.y) }); }
    }
  }

  melee(p, w) {
    const now = this.now;
    const range = w ? CONST.MELEE_WEAPON : CONST.MELEE_FIST;
    p.atkReadyAt = now + (w ? 0.8 : 0.6);
    this.emitFx({ k: 'swing', i: p.id, x: round2(p.x), y: round2(p.y), a: round2(p.aim), r: range, w: w || 'fist' });
    const t = this.nearestTarget(p, range, 0.5, p.aim);
    if (w === 'axe') {
      // 当たり外れに関わらず一度振ると消える
      p.weapons[p.slot] = null;
      if (t) { if (t.isZ) this.hurtZombie(t.e, 99, p); else this.damagePlayer(t.e, 99, p, {}); }
      return;
    }
    if (!t) return;
    if (w === 'cross') {
      if (t.isZ) { this.hurtZombie(t.e, 1, p); return; }
      const fox = t.e.role === 'fox';
      const ok = this.damagePlayer(t.e, fox ? 99 : 1, p, { bypassFox: fox });
      if (ok) p.weapons[p.slot] = null; // 誰かに当てたら消える
      return;
    }
    if (t.isZ) this.hurtZombie(t.e, 1, p); else this.damagePlayer(t.e, 1, p, {});
  }

  damagePlayer(t, dmg, src, opts) {
    if (this.isInvincible(t, opts && opts.bypassFox)) return false;
    t.hp -= dmg;
    this.emitFx({ k: 'dmg', x: round2(t.x), y: round2(t.y), n: Math.min(dmg, 99) });
    if (t.hp <= 0) this.kill(t, src);
    return true;
  }

  hurtZombie(z, dmg, src) {
    z.hp -= dmg;
    this.emitFx({ k: 'dmg', x: round2(z.x), y: round2(z.y), n: Math.min(dmg, 99) });
    if (z.hp <= 0) {
      z.dead = true;
      this.zombies = this.zombies.filter((q) => q !== z);
      if (src && src.alive && Math.random() < 0.6) { src.gold += 1; this.send(src, { t: 'gold', n: 1 }); }
    }
  }

  kill(p, killer) {
    if (!p.alive) return;
    p.alive = false; p.hp = 0; p.charging = false;
    this.corpses.push({ x: round2(p.x), y: round2(p.y), color: p.color, name: p.name });
    // 持ち物をその場に落とす
    const spill = (kind, extra) => {
      const a = Math.random() * 6.28, r = 0.4 + Math.random() * 0.8;
      let x = p.x + Math.cos(a) * r, y = p.y + Math.sin(a) * r;
      if (this.world.collides(x, y, 0.2)) { x = p.x; y = p.y; }
      this.drops.push({ id: this.nextEntity++, kind, x: round2(x), y: round2(y), ...extra });
    };
    if (p.gold > 0) { spill('gold', { amount: p.gold }); p.gold = 0; }
    for (const it of p.items) spill('item', { item: { id: it.id, n: it.n || 1 } });
    p.items = []; p.weapons = [null, null, null];
    this.send(p, { t: 'died' });
    this.needWinCheck = true;
  }

  checkWin() {
    if (['ended', 'lobby', 'roles'].includes(this.phase)) return;
    const ps = [...this.players.values()];
    const alive = (r) => ps.filter((p) => p.alive && p.role === r).length;
    const wolves = alive('wolf'), citizens = alive('citizen'), fox = alive('fox');
    const citWin = wolves === 0, wolfWin = citizens === 0;
    if (!citWin && !wolfWin) return;
    let winner;
    if (citWin && wolfWin) winner = fox > 0 ? 'fox' : 'draw';
    else winner = fox > 0 ? 'fox' : citWin ? 'citizen' : 'wolf';
    const winners = ps.filter((p) => {
      if (winner === 'fox') return p.role === 'fox' && p.alive;
      if (winner === 'citizen') return p.role === 'citizen';
      if (winner === 'wolf') return p.role === 'wolf' || p.role === 'mad';
      return false;
    }).map((p) => p.id);
    const cause = citWin && wolfWin ? '全滅' : citWin ? '人狼がすべて倒された' : '市民がすべて倒された';
    this.phase = 'ended';
    this.zombies = [];
    this.result = {
      winner, winners, cause, day: this.day,
      players: ps.map((p) => ({ id: p.id, name: p.name, color: p.color, role: p.role, alive: p.alive })),
    };
    this.broadcast({ t: 'end', fadeMs: 2000, result: this.result });
  }

  backToLobby(p) {
    if (p.id !== this.hostId || this.phase !== 'ended') return;
    for (const q of [...this.players.values()]) if (!q.connected) this.removePlayer(q);
    this.resetGameState();
    this.broadcastRoom();
  }

  // ---------- ゾンビ ----------
  updateZombies(now) {
    if (this.phase !== 'night') return;
    const Z = CONST.ZOMBIE;
    const targets = [...this.players.values()].filter((p) => p.alive);
    for (const z of this.zombies) {
      if (z.stunUntil > now) continue;
      z.thinkAt -= DT;
      if (z.thinkAt <= 0) {
        z.thinkAt = 0.3;
        let best = null, bd = Z.AGGRO * Z.AGGRO;
        for (const p of targets) {
          if (p.invisUntil > now) continue;
          const d = dist2(z, p);
          if (d > 9 && this.world.isBush(p.x, p.y)) continue; // ブッシュの中は近づかないと気づかれない
          if (d < bd) { bd = d; best = p; }
        }
        z.target = best;
      }
      let dirx = 0, diry = 0;
      if (z.target && z.target.alive) {
        const dx = z.target.x - z.x, dy = z.target.y - z.y;
        const d = Math.hypot(dx, dy);
        z.a = Math.atan2(dy, dx);
        if (d <= Z.RANGE && this.hasLine(z, z.target)) {
          if (now >= z.hitAt) {
            z.hitAt = now + Z.HIT_CD;
            this.emitFx({ k: 'zhit', x: round2(z.x), y: round2(z.y), a: round2(z.a) });
            this.damagePlayer(z.target, Z.ATK, null, {});
          }
          continue;
        }
        dirx = dx / d; diry = dy / d;
      } else {
        if (now > z.wanderUntil) { z.wander = Math.random() * 6.28; z.wanderUntil = now + 1.5 + Math.random() * 3; }
        if (Math.random() < 0.5) continue; // ゆっくり徘徊
        dirx = Math.cos(z.wander); diry = Math.sin(z.wander);
      }
      // 壁にぶつかったら角度をずらす
      const step = Z.SPEED * DT;
      const px = z.x, py = z.y;
      const base = Math.atan2(diry, dirx);
      const tryAngles = z.blockedT > 0 ? [z.sideDir || 1.2, -(z.sideDir || 1.2)] : [0, 0.8, -0.8, 1.6, -1.6];
      let moved = false;
      for (const off of tryAngles) {
        const a = base + off;
        const nx = z.x + Math.cos(a) * step, ny = z.y + Math.sin(a) * step;
        if (!this.world.collides(nx, ny, 0.35)) { z.x = nx; z.y = ny; moved = true; if (off === 0) z.blockedT = Math.max(0, z.blockedT - DT); break; }
      }
      if (!moved || (Math.abs(z.x - px) + Math.abs(z.y - py)) < step * 0.3) {
        z.blockedT = 0.6; z.sideDir = (Math.random() < 0.5 ? 1 : -1) * 1.4;
      } else if (z.blockedT > 0) z.blockedT -= DT;
      if (z.target) z.a = Math.atan2(z.target.y - z.y, z.target.x - z.x); else z.a = base;
    }
  }

  // ---------- アイテム ----------
  consumeItem(p, idx) {
    const it = p.items[idx];
    if (!it) return;
    if (it.n && it.n > 1) it.n--; else p.items.splice(idx, 1);
  }

  nearDealer(p) {
    return this.map.dealers.some((d) => dist2(p, d) <= CONST.DEALER_RANGE * CONST.DEALER_RANGE);
  }

  inGame() { return this.phase === 'morning' || this.phase === 'night'; }

  buy(p, id) {
    if (!this.inGame() || !p.alive) return;
    if (!this.nearDealer(p)) { this.toast(p, '売人の近くでしか買えません', 'warn'); return; }
    if (p.items.length >= CONST.ITEM_MAX) { this.toast(p, 'アイテム欄がいっぱいで取引できません', 'warn'); return; }
    const isW = Object.prototype.hasOwnProperty.call(WEAPONS, id);
    const isI = Object.prototype.hasOwnProperty.call(ITEMS, id);
    if (!isW && !isI) return;
    const def = isW ? WEAPONS[id] : ITEMS[id];
    if (def.wolfOnly && p.role !== 'wolf') { this.toast(p, 'それは買えません', 'warn'); return; }
    if (p.gold < def.price) { this.toast(p, 'Gが足りません', 'warn'); return; }
    if (isW) {
      if (p.weapons.includes(id)) { this.toast(p, 'その武器はすでに持っています', 'warn'); return; }
      const slot = p.weapons.indexOf(null);
      if (slot < 0) { this.toast(p, '武器欄がいっぱいです', 'warn'); return; }
      p.weapons[slot] = id;
    } else {
      if (id === 'arrow') {
        const st = p.items.find((i) => i.id === 'arrow' && i.n < 6);
        if (st) st.n++; else p.items.push({ id: 'arrow', n: 1 });
      } else p.items.push({ id, n: 1 });
    }
    p.gold -= def.price;
    this.toast(p, `${def.name}を購入しました`, 'ok');
  }

  useItem(p, idx) {
    if (!this.inGame() || !p.alive || p.stunUntil > this.now) return;
    const it = p.items[idx];
    if (!it) return;
    const def = ITEMS[it.id];
    const now = this.now;
    const ownerOfBlock = () => {
      const bi = this.world.blockAt(p.x, p.y);
      if (bi < 0) { this.toast(p, 'イメージカラーブロックの上で使用してください', 'warn'); return null; }
      const owner = [...this.players.values()].find((q) => q.color === bi);
      if (!owner) { this.toast(p, 'このブロックの持ち主はいません', 'warn'); return null; }
      return owner;
    };
    switch (it.id) {
      case 'crystal': {
        const o = ownerOfBlock(); if (!o) return;
        if (o === p) { this.toast(p, '自分自身は占えません', 'warn'); return; }
        const label = o.role === 'wolf' ? '人狼' : o.role === 'fox' ? '狐' : '市民';
        p.notes[o.id] = label;
        this.consumeItem(p, idx);
        this.toast(p, `占い結果:${o.name} は「${label}」です`, 'result');
        break;
      }
      case 'blessing': {
        const o = ownerOfBlock(); if (!o) return;
        if (!o.alive) { this.toast(p, 'その人はすでに死亡しています', 'warn'); return; }
        o.protectNight = this.day;
        this.consumeItem(p, idx);
        this.toast(p, `${o.name}に神の加護を与えました(夜${this.day}日目の間、無敵)`, 'ok');
        if (o !== p) this.toast(o, '誰かから神の加護を受けた…', 'ok');
        break;
      }
      case 'powder': {
        const list = [...this.players.values()].filter((q) => q.alive).map((q) => ({ name: q.name, color: q.color }));
        this.consumeItem(p, idx);
        this.send(p, { t: 'aliveList', list });
        break;
      }
      case 'stamina': p.infStamUntil = now + 15; this.consumeItem(p, idx); this.toast(p, 'スタミナ無限(15秒)', 'ok'); break;
      case 'invis': p.invisUntil = now + 30; this.consumeItem(p, idx); this.toast(p, '透明化(30秒)', 'ok'); break;
      case 'gps': p.gpsUntil = now + 30; this.consumeItem(p, idx); this.toast(p, 'GPS起動(30秒)', 'ok'); break;
      case 'arrow': this.toast(p, '矢は弓で攻撃すると自動で使われます', 'info'); break;
      default: if (!def) return;
    }
  }

  dropItem(p, idx) {
    if (!this.inGame() || !p.alive) return;
    const it = p.items[idx];
    if (!it) return;
    p.items.splice(idx, 1);
    this.drops.push({ id: this.nextEntity++, kind: 'item', x: round2(p.x), y: round2(p.y), item: { id: it.id, n: it.n || 1 }, noPickupBy: p.id, noPickupUntil: this.now + 1.0 });
  }

  dropGold(p, amount) {
    if (!this.inGame() || !p.alive) return;
    amount = Math.floor(Number(amount));
    if (!(amount > 0)) return;
    amount = Math.min(amount, p.gold);
    if (amount <= 0) return;
    p.gold -= amount;
    this.drops.push({ id: this.nextEntity++, kind: 'gold', x: round2(p.x), y: round2(p.y), amount, noPickupBy: p.id, noPickupUntil: this.now + 1.0 });
  }

  interact(p) {
    if (!this.inGame() || !p.alive || p.stunUntil > this.now) return;
    if (this.nearDealer(p)) {
      if (p.items.length >= CONST.ITEM_MAX) { this.toast(p, 'アイテム欄がいっぱいで取引できません', 'warn'); return; }
      this.send(p, { t: 'shop', role: p.role });
      return;
    }
    let best = null, bd = CONST.PICKUP_RANGE * CONST.PICKUP_RANGE;
    for (const d of this.drops) {
      if (d.noPickupBy === p.id && this.now < d.noPickupUntil) continue;
      const q = dist2(p, d);
      if (q < bd) { bd = q; best = d; }
    }
    if (!best) return;
    if (best.kind === 'gold') {
      p.gold += best.amount;
      this.drops = this.drops.filter((d) => d !== best);
      this.toast(p, `${best.amount}Gを拾った`, 'ok');
    } else {
      if (p.items.length >= CONST.ITEM_MAX) { this.toast(p, 'アイテム欄がいっぱいで拾えません', 'warn'); return; }
      const def = ITEMS[best.item.id];
      if (best.item.id === 'arrow') {
        const st = p.items.find((i) => i.id === 'arrow' && i.n + best.item.n <= 6);
        if (st) st.n += best.item.n; else p.items.push({ id: 'arrow', n: best.item.n });
      } else p.items.push({ id: best.item.id, n: 1 });
      this.drops = this.drops.filter((d) => d !== best);
      this.toast(p, `${def.name}を拾った`, 'ok');
    }
  }

  setSlot(p, n) {
    n = Math.round(Number(n));
    if (!(n >= 0 && n < 3) || !p.weapons) return;
    if (p.slot !== n) p.charging = false;
    p.slot = n;
  }

  // エフェクトはスナップショットを待たず、その場で近くの人に送る(攻撃の見た目を即時にするため)
  emitFx(f) {
    for (const p of this.players.values()) {
      if (!p.connected) continue;
      if (f.k === 'shot' || (Math.abs(f.x - p.x) <= VX && Math.abs(f.y - p.y) <= VY)) this.send(p, { t: 'fx', fx: [f] });
    }
  }

  // ---------- スナップショット ----------
  sendSnapshots() {
    const now = this.now;
    for (const p of this.players.values()) {
      if (!p.connected) continue;
      const near = (e) => Math.abs(e.x - p.x) <= VX && Math.abs(e.y - p.y) <= VY;
      const others = [];
      const meInBush = p.alive && this.world.isBush(p.x, p.y);
      for (const q of this.players.values()) {
        if (q === p || !q.alive || q.invisUntil > now || !near(q)) continue;
        // ブッシュの中の人は、同じブッシュ(近く)に入っている人にしか見えない
        if (this.world.isBush(q.x, q.y) && !(meInBush && dist2(p, q) <= 16)) continue;
        others.push({ i: q.id, x: round2(q.x), y: round2(q.y), a: round2(q.aim), hp: round2(q.hp), w: q.weapons[q.slot] || '', st: q.stunUntil > now ? 1 : 0, ch: q.charging ? 1 : 0 });
      }
      const gps = p.gpsUntil > now
        ? [...this.players.values()].filter((q) => q !== p && q.alive).map((q) => ({ i: q.id, x: round2(q.x), y: round2(q.y) }))
        : null;
      const snap = {
        t: 's', ph: this.phase, left: round2(Math.max(0, this.phaseEnd - now)), day: this.day,
        me: {
          role: p.role, x: round2(p.x), y: round2(p.y), a: round2(p.aim), hp: round2(p.hp), stam: round2(p.stam), gold: p.gold,
          items: p.items, weapons: p.weapons, slot: p.slot, alive: p.alive, stun: p.stunUntil > now ? round2(p.stunUntil - now) : 0,
          invis: p.invisUntil > now ? round2(p.invisUntil - now) : 0, gpsT: p.gpsUntil > now ? round2(p.gpsUntil - now) : 0,
          inf: p.infStamUntil > now ? round2(p.infStamUntil - now) : 0,
          blessed: p.protectNight === this.day && this.day > 0 ? 1 : 0, ch: p.charging ? 1 : 0, notes: p.notes,
        },
        pl: others, gps,
        z: this.zombies.filter(near).map((z) => ({ i: z.id, x: round2(z.x), y: round2(z.y), a: round2(z.a), hp: z.hp, st: z.stunUntil > now ? 1 : 0 })),
        dr: this.drops.filter(near),
        co: this.corpses.filter(near),
        fx: [],
      };
      this.send(p, snap);
    }
  }
}

module.exports = { Room, limitsFor, cleanName, TICK, DT };
