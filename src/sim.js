// Echo Loop core simulation. No DOM, no canvas, no audio: everything here is testable in Node.
// The renderer and audio read state and consume `events`.
import { RNG } from './rng.js';
import { baseStats, rollOffer, applyUpgrade, upgradeById } from './upgrades.js';
import { buildWave, WAVE_TIME, FINAL_WAVE, hpScale, isBossWave, waveTime } from './waves.js';
export const HIST = 150; // 2.5 s of player positions for Rewind and the Archivist's shadow

export const W = 1600, H = 900, DT = 1 / 60;
export const REC_LEN = Math.ceil(WAVE_TIME / DT);
export { WAVE_TIME, FINAL_WAVE, waveTime };

export const ENEMY = {
  drifter: { hp: 4, r: 15, speed: 118, score: 10, shard: 1 },
  dart: { hp: 3, r: 13, speed: 70, score: 15, shard: 1 },
  splitter: { hp: 9, r: 22, speed: 72, score: 25, shard: 2 },
  mini: { hp: 1.3, r: 9, speed: 175, score: 5, shard: 0 },
  wraith: { hp: 7, r: 16, speed: 128, score: 30, shard: 2 },
  spitter: { hp: 9, r: 17, speed: 95, score: 30, shard: 2 },
  bulwark: { hp: 30, r: 26, speed: 58, score: 60, shard: 4 },
  orb: { hp: 6, r: 13, speed: 0, score: 20, shard: 1 },
  bomber: { hp: 3, r: 14, speed: 150, score: 20, shard: 1 },
  sniper: { hp: 9, r: 16, speed: 80, score: 40, shard: 3 },
  warden: { hp: 180, r: 56, speed: 70, score: 1500, shard: 30 },
  paradox: { hp: 280, r: 60, speed: 90, score: 4000, shard: 60 },
  archivist: { hp: 440, r: 64, speed: 0, score: 9000, shard: 80 },
};

const PLAYER_R = 13, PLAYER_HIT_R = 9;

// Unlockable run modifiers: harder or stranger loops for a bigger score.
export const MODS = [
  { id: 'glass', name: 'Glass Loop', desc: 'One heart. Every hit is a Last Stand or the end.', mul: 2, needFeat: 'warden' },
  { id: 'mirror', name: 'Mirror Loop', desc: 'Odd echoes replay your loops mirrored left-right.', mul: 1.3, needFeat: 'paradox' },
  { id: 'storm', name: 'Echo Storm', desc: '+2 echo slots, enemies have 35% more HP.', mul: 1.5, needFeat: 'loop' },
];
export function modScoreMul(mods = []) { return MODS.filter(m => mods.includes(m.id)).reduce((a, m) => a * m.mul, 1); }

export class Game {
  constructor({ seed = 1, core = 'pulse', daily = false, assist = false, mods = [] } = {}) {
    this.seed = seed; this.core = core; this.daily = daily; this.assist = assist;
    this.mods = new Set(mods); this.scoreMul = modScoreMul(mods);
    this.rng = new RNG(seed);
    this.offerRng = new RNG((seed ^ 0x9e3779b9) >>> 0);
    this.stats = baseStats(core);
    if (assist) this.stats.maxHp += 2;
    if (this.mods.has('glass')) this.stats.maxHp = 1;
    if (this.mods.has('storm')) this.stats.maxEchoes += 2;
    this.levels = {};
    this.player = { x: W / 2, y: H / 2, vx: 0, vy: 0, r: PLAYER_R, hp: this.stats.maxHp, aim: 0, fireCd: 0,
      inv: 0, dashT: 0, dashCd: 0, dashDx: 1, dashDy: 0, novaT: 2, firing: false, rewindCd: 0, swapCd: 0 };
    this.hx = new Float32Array(HIST); this.hy = new Float32Array(HIST); this.hi = 0; this.hn = 0;
    this.swapWin = 0; this.swapKills = 0; this.swapChain = 0;
    this.feats = { resonates: 0, tetherKills: 0, rewinds: 0, bombKills: 0, wavesNoHit: 0, hitThisWave: false, absorbed: 0, maxEchoes: 0 };
    this.beams = []; this.ghost = null;
    this.echoes = []; this.enemies = []; this.bullets = []; this.ebullets = []; this.shards = []; this.trails = [];
    this.shadows = [];
    this.events = [];
    this.score = 0; this.kills = 0; this.combo = 0; this.comboT = 0; this.bestCombo = 0;
    this.bank = 0; this.rerolls = 0; this.echoesLost = 0; this.echoesMade = 0;
    this.dmgBy = { player: 0, echo: 0, tether: 0, other: 0 };
    this.time = 0; this.slowT = 0; this.hitstop = 0;
    this.nextId = 1; this.endless = false; this.offer = []; this.boss = null;
    this.phase = 'intro';
    this.startWave(1);
  }

  get mult() { return Math.min(5, 1 + Math.floor(this.combo / 6) * 0.5); }
  emit(type, data = {}) { this.events.push({ type, ...data }); }

  startWave(n) {
    this.wave = n;
    const spec = buildWave(n, this.rng);
    this.queue = spec.spawns;
    this.pendingBoss = spec.boss;
    this.boss = null;
    this.waveT = 0; this.waveDur = waveTime(n);
    this.phase = 'intro'; this.phaseT = 1.25;
    const p = this.player;
    p.x = W / 2; p.y = H / 2; p.vx = p.vy = 0; p.inv = 1.4; p.dashT = 0; p.novaT = 2.5;
    this.rec = { x: new Float32Array(REC_LEN), y: new Float32Array(REC_LEN), a: new Float32Array(REC_LEN), f: new Uint8Array(REC_LEN), len: 0 };
    for (const e of this.echoes) { e.fireCd = 0; e.novaT = 2.5 + e.slot * 0.4; this.placeEcho(e); }
    this.shadows = [];
    this.trails = [];
    this.beams = []; this.ghost = null;
    this.hn = 0; this.feats.hitThisWave = false; this.healedWave = false;
    this.feats.maxEchoes = Math.max(this.feats.maxEchoes, this.echoes.length);
    // Boss waves open with a free heart so a boss is a test, not an attrition wall.
    if (spec.boss && p.hp < this.stats.maxHp) { p.hp++; this.emit('bossHeal', {}); }
    this.emit('waveStart', { n, boss: spec.boss, echoes: this.echoes.length, intro: spec.intro });
  }

  placeEcho(e) {
    const i = Math.floor(this.waveT / DT) % e.len;
    e.px = e.x; e.py = e.y;
    e.x = e.rec.x[i]; e.y = e.rec.y[i]; e.aim = e.rec.a[i]; e.firing = e.rec.f[i] === 1;
    if (this.mods.has('mirror') && e.n % 2 === 1) { e.x = W - e.x; e.aim = Math.PI - e.aim; } // odd echoes replay mirrored
  }

  // ---------- main step ----------
  update(dt, input) {
    this.time += dt;
    if (this.hitstop > 0) { this.hitstop -= dt; return; }
    if (this.phase === 'upgrade' || this.phase === 'dead' || this.phase === 'victory') return;
    const p = this.player;
    if (input) p.aim = Math.atan2(input.ay - p.y, input.ax - p.x);
    if (this.phase === 'intro') {
      this.phaseT -= dt;
      if (this.phaseT <= 0) { this.phase = 'wave'; this.emit('waveGo', { n: this.wave }); }
      return;
    }
    let sdt = dt;
    if (this.slowT > 0) { this.slowT -= dt; sdt = dt * 0.35; }
    this.waveT += sdt;

    while (this.queue.length && this.queue[0].t <= this.waveT) this.spawnPack(this.queue.shift());
    if (this.pendingBoss && this.waveT >= 1.0) { this.spawnBoss(this.pendingBoss); this.pendingBoss = null; }

    this.updatePlayer(sdt, input || {});
    this.record();
    for (const e of this.echoes) this.updateEcho(e, sdt);
    this.updateShadows(sdt);
    this.updateBullets(sdt);
    this.updateEnemies(sdt);
    this.updateEnemyBullets(sdt);
    this.applyTethers(sdt);
    this.updateNova(sdt);
    this.updateTrails(sdt);
    this.updateShards(sdt);
    if (this.comboT > 0) { this.comboT -= sdt; if (this.comboT <= 0) { if (this.combo >= 6) this.emit('comboEnd', { combo: this.combo }); this.combo = 0; } }

    if (this.phase !== 'wave') return;
    const bossWave = isBossWave(this.wave);
    if (!bossWave && this.waveT >= this.waveDur) this.endWave();
    else if (bossWave && !this.pendingBoss && !this.boss) {
      this.bossDeadT = (this.bossDeadT || 0) + sdt;
      if (this.bossDeadT > 1.6) { this.bossDeadT = 0; this.endWave(); }
    }
  }

  // ---------- player ----------
  updatePlayer(dt, input) {
    const p = this.player, s = this.stats;
    let mx = input.mx || 0, my = input.my || 0;
    const ml = Math.hypot(mx, my);
    if (ml > 1) { mx /= ml; my /= ml; }
    p.dashCd -= dt; p.inv -= dt;
    if (input.dash && p.dashCd <= 0 && p.dashT <= 0) {
      let dx = mx, dy = my;
      if (ml < 0.1) { dx = Math.cos(p.aim); dy = Math.sin(p.aim); }
      const l = Math.hypot(dx, dy) || 1;
      p.dashDx = dx / l; p.dashDy = dy / l; p.dashT = 0.17; p.dashCd = 0.9; p.inv = Math.max(p.inv, 0.24);
      this.emit('dash', { x: p.x, y: p.y, dx: p.dashDx, dy: p.dashDy });
    }
    if (p.dashT > 0) {
      p.dashT -= dt;
      p.vx = p.dashDx * 1150; p.vy = p.dashDy * 1150;
      if (s.dashTrail) this.trails.push({ x: p.x, y: p.y, t: 1.3, r: 22 });
    } else {
      const k = Math.min(1, 16 * dt);
      p.vx += (mx * s.moveSpeed - p.vx) * k;
      p.vy += (my * s.moveSpeed - p.vy) * k;
    }
    p.x = clamp(p.x + p.vx * dt, p.r, W - p.r);
    p.y = clamp(p.y + p.vy * dt, p.r, H - p.r);
    // history ring buffer (Rewind + Archivist shadow)
    this.hx[this.hi] = p.x; this.hy[this.hi] = p.y; this.hi = (this.hi + 1) % HIST; this.hn = Math.min(HIST, this.hn + 1);
    p.rewindCd -= dt;
    if (input.rewind && p.rewindCd <= 0 && this.hn >= 30) this.rewind();
    p.swapCd -= dt;
    if (this.swapWin > 0) { this.swapWin -= dt; if (this.swapWin <= 0) this.closeSwapWindow(); }
    if (input.swap && p.swapCd <= 0 && this.echoes.length && this.phase === 'wave') this.phaseSwap(input);
    p.firing = !!input.fire;
    p.fireCd -= dt;
    if (p.firing && p.fireCd <= 0) {
      this.fire(p, p.aim, 1, 'p');
      p.fireCd = Math.max(p.fireCd, -0.05) + 1 / s.fireRate;
    }
  }

  // Phase Swap: trade places with one of your echoes (the one nearest your aim). Your old position
  // collapses into a time-scar, and the echo you swapped into answers with a ring of shots.
  phaseSwap(input) {
    const p = this.player;
    let best = null, bd = Infinity;
    for (const ec of this.echoes) { const d = Math.hypot(ec.x - (input.ax ?? p.x), ec.y - (input.ay ?? p.y)); if (d < bd) { bd = d; best = ec; } }
    if (!best) return;
    const fx = p.x, fy = p.y;
    if (this.swapWin > 0) this.closeSwapWindow();
    p.x = best.x; p.y = best.y; p.vx = p.vy = 0; p.inv = Math.max(p.inv, 0.35); p.dashT = 0;
    p.swapCd = 9;
    // Echo Combo: kills in the 2.5 s after a swap count toward a combo that refunds swap cooldown.
    this.swapWin = 2.5; this.swapKills = 0; 
    const r = 95, dmg = 4 * hpScale(this.wave);
    for (const e of this.enemies) if (!e.dead && e.spawnT <= 0 && Math.hypot(e.x - fx, e.y - fy) < r + e.r) this.damage(e, dmg, 'echo');
    for (let k = 0; k < 8; k++) this.fire(best, k * Math.PI / 4 + this.time, this.stats.echoPower * 0.7, 'e');
    this.ebullets = this.ebullets.filter(b => (b.x - p.x) ** 2 + (b.y - p.y) ** 2 > 70 * 70);
    this.feats.swaps = (this.feats.swaps || 0) + 1;
    this.emit('swap', { fx, fy, tx: p.x, ty: p.y, hue: best.hue, r });
  }

  // Echo Combo: 3+ kills within 2.5 s of a Phase Swap = ECHO COMBO. Refunds 1.5 s of swap cooldown
  // (+0.5 s per chained combo, max 3 s) and pays a bonus. Missing a combo resets the chain.
  closeSwapWindow() {
    this.swapWin = 0;
    const k = this.swapKills; this.swapKills = 0;
    if (k < 3) { this.swapChain = 0; return; }
    this.swapChain++;
    const refund = Math.min(this.player.swapCd, Math.min(3, 1 + 0.5 * this.swapChain));
    this.player.swapCd -= refund;
    const bonus = Math.round(100 * k * this.swapChain * this.scoreMul);
    this.score += bonus;
    this.feats.echoCombos = (this.feats.echoCombos || 0) + 1;
    this.emit('echoCombo', { kills: k, chain: this.swapChain, refund, bonus, x: this.player.x, y: this.player.y });
  }

  rewindCooldown() { return 8 * Math.pow(0.7, this.stats.quickRewind || 0); }

  // Snap back to where you were ~2 s ago. Leaves a time-scar blast where you left.
  rewind() {
    const p = this.player;
    const back = Math.min(this.hn - 1, 120);
    const j = (this.hi - 1 - back + HIST * 2) % HIST;
    const fx = p.x, fy = p.y;
    p.x = this.hx[j]; p.y = this.hy[j]; p.vx = p.vy = 0;
    p.inv = Math.max(p.inv, 0.45); p.dashT = 0;
    p.rewindCd = this.rewindCooldown();
    this.hn = 1; this.hx[(this.hi - 1 + HIST) % HIST] = p.x; this.hy[(this.hi - 1 + HIST) % HIST] = p.y;
    const r = 110 + 50 * (this.stats.quickRewind || 0), dmg = (3 + 4 * (this.stats.quickRewind || 0)) * hpScale(this.wave);
    for (const e of this.enemies) {
      if (e.dead || e.spawnT > 0) continue;
      const d = Math.hypot(e.x - fx, e.y - fy);
      if (d < r + e.r) this.damage(e, dmg, 'other');
    }
    this.ebullets = this.ebullets.filter(b => (b.x - p.x) ** 2 + (b.y - p.y) ** 2 > 90 * 90);
    this.feats.rewinds++;
    this.emit('rewind', { fx, fy, tx: p.x, ty: p.y, r });
  }

  record() {
    const i = Math.min(REC_LEN - 1, Math.floor(this.waveT / DT));
    const p = this.player, r = this.rec;
    r.x[i] = p.x; r.y[i] = p.y; r.a[i] = p.aim; r.f[i] = p.firing ? 1 : 0;
    // fill any skipped index (can't happen at fixed dt, but keeps the tape gap-free)
    for (let j = r.len; j < i; j++) { r.x[j] = p.x; r.y[j] = p.y; r.a[j] = p.aim; r.f[j] = r.f[i]; }
    r.len = Math.max(r.len, i + 1);
  }

  fire(src, angle, power, owner) {
    const s = this.stats;
    if (s.synchrony) {
      const p = this.player;
      let near = false;
      if (owner === 'p') { for (const e of this.echoes) if ((e.x - p.x) ** 2 + (e.y - p.y) ** 2 < 95 * 95) { near = true; break; } }
      else near = (src.x - p.x) ** 2 + (src.y - p.y) ** 2 < 95 * 95;
      if (near) { power *= 1 + 0.4 * s.synchrony; src.synced = 0.15; }
    }
    const n = s.shots;
    for (let i = 0; i < n; i++) {
      let a = angle;
      if (n > 1) a += (i / (n - 1) - 0.5) * s.spread;
      else a += (this.rng.next() - 0.5) * s.spread * 0.5;
      a += (this.rng.next() - 0.5) * 0.03;
      const sp = s.bulletSpeed * (0.96 + this.rng.next() * 0.08);
      this.bullets.push({
        id: this.nextId++, x: src.x + Math.cos(a) * 16, y: src.y + Math.sin(a) * 16,
        vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, dmg: s.dmg * power, r: s.bulletSize * (owner === 'e' ? 0.85 : 1),
        pierce: s.pierce, bounce: s.bounce, life: s.range, owner, hits: [], res: false,
      });
    }
    this.emit('shoot', { owner, x: src.x, y: src.y, a: angle });
  }

  // ---------- echoes ----------
  updateEcho(e, dt) {
    this.placeEcho(e);
    e.fireCd -= dt;
    if (e.firing && e.fireCd <= 0) {
      this.fire(e, e.aim, this.stats.echoPower, 'e');
      e.fireCd = Math.max(e.fireCd, -0.05) + 1 / (this.stats.fireRate * this.stats.echoFireMult);
    }
  }

  // Paradox boss: mirrored copies of your own past loops, firing at you.
  updateShadows(dt) {
    for (const sh of this.shadows) {
      const i = Math.floor(this.waveT / DT) % sh.rec.len;
      sh.x = W - sh.rec.x[i]; sh.y = H - sh.rec.y[i];
      sh.fireT -= dt;
      if (sh.fireT <= 0) {
        sh.fireT = 1.5;
        const a = Math.atan2(this.player.y - sh.y, this.player.x - sh.x);
        this.enemyShot(sh.x, sh.y, a, 230, 'shadow');
      }
    }
  }

  // ---------- bullets ----------
  updateBullets(dt) {
    const s = this.stats;
    const bs = this.bullets;
    for (let bi = bs.length - 1; bi >= 0; bi--) {
      const b = bs[bi];
      if (s.homing) {
        let best = null, bd = 280 * 280;
        for (const e of this.enemies) {
          if (e.spawnT > 0) continue;
          const d = (e.x - b.x) ** 2 + (e.y - b.y) ** 2;
          if (d < bd && !b.hits.includes(e.id)) { bd = d; best = e; }
        }
        if (best) {
          const cur = Math.atan2(b.vy, b.vx), want = Math.atan2(best.y - b.y, best.x - b.x);
          const turn = clamp(angDiff(want, cur), -1, 1) * s.homing * 3.2 * dt;
          const sp = Math.hypot(b.vx, b.vy), na = cur + turn;
          b.vx = Math.cos(na) * sp; b.vy = Math.sin(na) * sp;
        }
      }
      b.x += b.vx * dt; b.y += b.vy * dt; b.life -= dt;
      let dead = b.life <= 0;
      if (b.x < 0 || b.x > W || b.y < 0 || b.y > H) {
        if (b.bounce > 0) {
          b.bounce--;
          if (b.x < 0 || b.x > W) { b.vx = -b.vx; b.x = clamp(b.x, 0, W); }
          if (b.y < 0 || b.y > H) { b.vy = -b.vy; b.y = clamp(b.y, 0, H); }
          b.hits.length = 0;
          this.emit('bounce', { x: b.x, y: b.y });
        } else { dead = true; this.emit('wallHit', { x: clamp(b.x, 0, W), y: clamp(b.y, 0, H), owner: b.owner }); }
      }
      if (!dead && b.owner === 'p' && s.resonance && !b.res) {
        for (const e of this.echoes) {
          if ((e.x - b.x) ** 2 + (e.y - b.y) ** 2 < 30 * 30) {
            b.res = true; b.dmg *= 1.3; b.r += 1.5; b.life += 0.15;
            const a = Math.atan2(b.vy, b.vx), sp = Math.hypot(b.vx, b.vy);
            const extra = s.resonance >= 2 ? [-0.5, -0.25, 0.25, 0.5] : [-0.3, 0.3];
            for (const off of extra) {
              bs.push({ id: this.nextId++, x: b.x, y: b.y, vx: Math.cos(a + off) * sp, vy: Math.sin(a + off) * sp,
                dmg: b.dmg * 0.7, r: b.r - 1, pierce: b.pierce, bounce: b.bounce, life: b.life, owner: 'p', hits: [], res: true });
            }
            this.feats.resonates++;
            this.emit('resonate', { x: b.x, y: b.y });
            break;
          }
        }
      }
      if (!dead) {
        for (const e of this.enemies) {
          if (e.spawnT > 0 || e.dead) continue;
          const rr = e.r + b.r;
          const dx = e.x - b.x, dy = e.y - b.y;
          if (dx * dx + dy * dy > rr * rr || b.hits.includes(e.id)) continue;
          if (e.type === 'bulwark') {
            const fromA = Math.atan2(b.y - e.y, b.x - e.x);
            if (Math.abs(angDiff(fromA, e.face)) < 1.0) { this.emit('block', { x: b.x, y: b.y }); dead = true; break; }
          }
          if (e.shielded) { this.emit('block', { x: b.x, y: b.y }); dead = true; break; }
          let dmg = b.dmg, crit = false;
          if (this.rng.next() < s.crit) { dmg *= 2.5; crit = true; }
          this.damage(e, dmg, b.owner === 'e' ? 'echo' : 'player', crit, b.vx, b.vy);
          if (b.pierce > 0) { b.pierce--; b.hits.push(e.id); }
          else { dead = true; break; }
        }
      }
      if (dead) { bs[bi] = bs[bs.length - 1]; bs.pop(); }
    }
  }

  damage(e, dmg, by, crit = false, kx = 0, ky = 0) {
    if (e.dead) return;
    e.hp -= dmg; e.flash = 0.08;
    this.dmgBy[by] = (this.dmgBy[by] || 0) + Math.min(dmg, e.hp + dmg);
    if (kx || ky) {
      const l = Math.hypot(kx, ky) || 1, kb = e.boss ? 0 : 55 / (e.r / 12);
      e.vx += kx / l * kb; e.vy += ky / l * kb;
    }
    if (by !== 'tether' || this.rng.next() < 0.15) this.emit('hit', { x: e.x, y: e.y, crit, by, kind: e.type, dmg });
    if (e.hp <= 0) { if (by === 'tether') this.feats.tetherKills++; this.kill(e); }
  }

  kill(e, reward = true) {
    if (e.dead) return;
    e.dead = true;
    const def = ENEMY[e.type];
    if (reward) {
      this.kills++;
      this.combo++; this.comboT = 2.2; this.bestCombo = Math.max(this.bestCombo, this.combo);
      if (this.stats.bloodloop && this.combo === 30 && !this.healedWave && this.player.hp < this.stats.maxHp) { this.player.hp++; this.healedWave = true; this.emit('heal', { x: this.player.x, y: this.player.y }); }
      const pts = Math.round(def.score * this.mult * this.scoreMul);
      this.score += pts;
      for (let i = 0; i < def.shard; i++) {
        const a = this.rng.next() * Math.PI * 2, sp = 60 + this.rng.next() * 140;
        this.shards.push({ x: e.x, y: e.y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, v: 1, t: 0 });
      }
      this.emit('kill', { x: e.x, y: e.y, kind: e.type, r: e.r, pts, combo: this.combo });
      if (this.swapWin > 0) this.swapKills++;
    } else this.emit('dissolve', { x: e.x, y: e.y, kind: e.type, r: e.r });
    if (e.type === 'splitter' && reward) {
      for (let i = 0; i < 3; i++) {
        const a = i * 2.094 + this.rng.next();
        const m = this.makeEnemy('mini', e.x + Math.cos(a) * 14, e.y + Math.sin(a) * 14, 0);
        m.vx = Math.cos(a) * 260; m.vy = Math.sin(a) * 260;
      }
    }
    if (e.type === 'bulwark') this.hitstop = Math.max(this.hitstop, 0.04);
    if (e.type === 'bomber' && !e.blown) this.explode(e, reward ? false : false);
    if (e.boss) {
      this.boss = null; this.hitstop = 0.28; this.slowT = 1.6;
      for (const o of this.enemies) if (!o.dead && o !== e) this.kill(o, o.type !== 'orb');
      this.ebullets.length = 0; this.shadows = []; this.beams = []; this.ghost = null;
      this.emit('bossDown', { x: e.x, y: e.y, kind: e.type });
    }
    if (e.parent && e.type === 'orb') e.parent.orbsAlive = Math.max(0, e.parent.orbsAlive - 1);
  }

  // Bomber blast. hurtsPlayer only when it detonates on its own.
  explode(e, hurtsPlayer) {
    e.blown = true;
    const R = 100;
    for (const o of this.enemies) {
      if (o === e || o.dead || o.spawnT > 0 || o.boss) continue;
      if (Math.hypot(o.x - e.x, o.y - e.y) < R + o.r) { if (!o.dead) { this.damage(o, 8 * hpScale(this.wave), 'other'); if (o.dead) this.feats.bombKills++; } }
    }
    const p = this.player;
    if (hurtsPlayer && Math.hypot(p.x - e.x, p.y - e.y) < R && p.inv <= 0 && p.dashT <= 0) this.hurtPlayer(e.x, e.y);
    this.emit('explode', { x: e.x, y: e.y, r: R });
  }

  // ---------- enemies ----------
  makeEnemy(type, x, y, spawnT = 0.7) {
    const d = ENEMY[type];
    const hp = d.hp * hpScale(this.wave) * (this.daily ? 1.05 : 1) * (this.mods.has('storm') ? 1.35 : 1);
    const e = { id: this.nextId++, type, x, y, vx: 0, vy: 0, r: d.r, hp, maxHp: hp, speed: d.speed * (1.08 + Math.min(0.3, this.wave * 0.02)),
      spawnT, t: this.rng.next() * 10, state: 0, stateT: 0, flash: 0, face: 0, boss: false, dead: false, tetherFx: 0 };
    this.enemies.push(e);
    return e;
  }

  spawnPack(sp) {
    const p = this.player;
    let type = sp.type;
    if (type === 'wraith' && this.echoes.length === 0) type = 'drifter';
    let edge = sp.edge;
    const edgePos = (ed) => {
      const t = this.rng.range(0.12, 0.88);
      return ed === 0 ? [W * t, 50] : ed === 1 ? [W - 50, H * t] : ed === 2 ? [W * t, H - 50] : [50, H * t];
    };
    let [cx, cy] = edgePos(edge);
    if (Math.hypot(cx - p.x, cy - p.y) < 300) { edge = (edge + 2) % 4; [cx, cy] = edgePos(edge); }
    for (let i = 0; i < sp.count; i++) {
      const x = clamp(cx + this.rng.range(-70, 70), 30, W - 30), y = clamp(cy + this.rng.range(-70, 70), 30, H - 30);
      const e = this.makeEnemy(type, x, y, 0.75 + i * 0.07);
      e.face = Math.atan2(p.y - y, p.x - x);
    }
    this.emit('spawn', { x: cx, y: cy, kind: type, count: sp.count });
  }

  spawnBoss(kind) {
    const b = this.makeEnemy(kind, W / 2, kind === 'archivist' ? H / 2 : 150, 1.6);
    b.boss = true; b.phase = 1; b.orbsAlive = 0; b.exposedT = 0; b.fireT = 0.6; b.subT = 4; b.angle = 0; b.tpT = 4;
    this.boss = b;
    if (kind === 'warden') this.spawnOrbs(b);
    this.emit('bossSpawn', { kind, x: b.x, y: b.y });
  }

  spawnOrbs(b) {
    const n = 6;
    for (let i = 0; i < n; i++) {
      const o = this.makeEnemy('orb', b.x, b.y, 0.5);
      o.parent = b; o.orbA = (i / n) * Math.PI * 2;
    }
    b.orbsAlive = n;
  }

  enemyShot(x, y, a, speed, kind = 'orb') {
    if (this.assist) speed *= 0.82;
    this.ebullets.push({ x, y, vx: Math.cos(a) * speed, vy: Math.sin(a) * speed, r: kind === 'big' ? 11 : 7, life: 7, kind });
  }

  updateEnemies(dt) {
    const p = this.player;
    const es = this.enemies;
    for (const e of es) {
      if (e.dead) continue;
      e.t += dt; e.flash -= dt;
      if (e.spawnT > 0) { e.spawnT -= dt; continue; }
      const dxp = p.x - e.x, dyp = p.y - e.y, dp = Math.hypot(dxp, dyp) || 1;
      let tx = 0, ty = 0, accel = 3;
      switch (e.type) {
        case 'drifter': {
          if (this.stats.decoy && this.echoes.length) { const tg = this.nearestEcho(e); if (tg && (tg.x - e.x) ** 2 + (tg.y - e.y) ** 2 < dp * dp) { const dx = tg.x - e.x, dy = tg.y - e.y, d = Math.hypot(dx, dy) || 1; tx = dx / d * e.speed; ty = dy / d * e.speed; break; } }
          const w = Math.sin(e.t * 2.3 + e.id) * 0.5;
          tx = (dxp / dp) * e.speed + (-dyp / dp) * e.speed * w; ty = (dyp / dp) * e.speed + (dxp / dp) * e.speed * w;
          break;
        }
        case 'mini': tx = dxp / dp * e.speed; ty = dyp / dp * e.speed; accel = 4; break;
        case 'splitter': tx = dxp / dp * e.speed; ty = dyp / dp * e.speed; accel = 1.5; break;
        case 'dart': {
          e.stateT -= dt;
          if (e.state === 0) { // aim
            e.face = Math.atan2(dyp, dxp);
            tx = dxp / dp * e.speed; ty = dyp / dp * e.speed;
            if (e.stateT <= 0) { e.state = 1; e.stateT = 0.85; }
          } else if (e.state === 1) { // telegraph (frozen, line shows)
            tx = 0; ty = 0; accel = 8;
            if (e.stateT <= 0) { e.state = 2; e.stateT = 0.42; this.emit('dartGo', { x: e.x, y: e.y }); }
          } else if (e.state === 2) { // dash
            tx = Math.cos(e.face) * 640; ty = Math.sin(e.face) * 640; accel = 30;
            if (e.stateT <= 0) { e.state = 0; e.stateT = 0.9 + this.rng.next() * 0.6; }
          }
          break;
        }
        case 'wraith': {
          let tgt = null, bd = Infinity;
          for (const ec of this.echoes) { const d = (ec.x - e.x) ** 2 + (ec.y - e.y) ** 2; if (d < bd) { bd = d; tgt = ec; } }
          if (!tgt) tgt = p;
          const dx = tgt.x - e.x, dy = tgt.y - e.y, d = Math.hypot(dx, dy) || 1;
          tx = dx / d * e.speed; ty = dy / d * e.speed; accel = 2.2;
          e.target = tgt === p ? null : tgt.id;
          if (tgt !== p && d < e.r + 14) { this.eraseEcho(tgt); this.kill(e, false); continue; }
          break;
        }
        case 'spitter': {
          const want = 330;
          const s = dp > want + 40 ? 1 : dp < want - 40 ? -1 : 0;
          const strafe = Math.sin(e.t * 0.7 + e.id) > 0 ? 1 : -1;
          tx = (dxp / dp) * e.speed * s + (-dyp / dp) * e.speed * 0.6 * strafe;
          ty = (dyp / dp) * e.speed * s + (dxp / dp) * e.speed * 0.6 * strafe;
          e.stateT -= dt;
          if (e.state === 0 && e.stateT <= 0) { e.state = 1; e.stateT = 0.5; }
          else if (e.state === 1 && e.stateT <= 0) {
            const a = Math.atan2(dyp, dxp);
            for (const off of [-0.18, 0, 0.18]) this.enemyShot(e.x, e.y, a + off, 250);
            this.emit('spit', { x: e.x, y: e.y });
            e.state = 0; e.stateT = 1.6 + this.rng.next() * 1.0;
          }
          break;
        }
        case 'bomber': {
          e.stateT -= dt;
          if (e.state === 0) {
            tx = dxp / dp * e.speed; ty = dyp / dp * e.speed; accel = 3.5;
            if (dp < 115) { e.state = 1; e.stateT = 0.75; this.emit('bombArm', { x: e.x, y: e.y }); }
          } else {
            tx = 0; ty = 0; accel = 6;
            if (e.stateT <= 0) { this.explode(e, true); this.kill(e, false); continue; }
          }
          break;
        }
        case 'sniper': {
          const want = 560;
          const sgn = dp > want + 60 ? 1 : dp < want - 60 ? -1 : 0;
          e.stateT -= dt;
          if (e.state === 0) { // reposition
            tx = dxp / dp * e.speed * sgn; ty = dyp / dp * e.speed * sgn;
            if (e.stateT <= 0) { e.state = 1; e.stateT = 1.7; this.emit('sniperAim', { x: e.x, y: e.y }); }
          } else if (e.state === 1) { // tracking laser, locks for the last 0.45 s
            tx = 0; ty = 0; accel = 6;
            if (e.stateT > 0.6) e.face = Math.atan2(dyp, dxp);
            if (e.stateT <= 0) {
              const ex = e.x + Math.cos(e.face) * 2400, ey = e.y + Math.sin(e.face) * 2400;
              if (p.inv <= 0 && p.dashT <= 0 && distToSeg(p.x, p.y, e.x, e.y, ex, ey) < PLAYER_HIT_R + 8) this.hurtPlayer(e.x, e.y);
              this.emit('laser', { x: e.x, y: e.y, a: e.face });
              e.state = 0; e.stateT = 2.4 + this.rng.next();
            }
          }
          break;
        }
        case 'bulwark': {
          e.face += clamp(angDiff(Math.atan2(dyp, dxp), e.face), -1.1 * dt, 1.1 * dt);
          tx = dxp / dp * e.speed; ty = dyp / dp * e.speed; accel = 1.2;
          break;
        }
        case 'orb': {
          const b = e.parent;
          if (!b || b.dead) { this.kill(e, false); continue; }
          e.orbA += dt * (b.phase >= 2 ? 1.6 : 1.0);
          e.x = b.x + Math.cos(e.orbA) * 96; e.y = b.y + Math.sin(e.orbA) * 96;
          continue;
        }
        case 'warden': this.updateWarden(e, dt); continue;
        case 'paradox': this.updateParadox(e, dt); continue;
        case 'archivist': this.updateArchivist(e, dt); continue;
      }
      e.vx += (tx - e.vx) * Math.min(1, accel * dt);
      e.vy += (ty - e.vy) * Math.min(1, accel * dt);
      e.x += e.vx * dt; e.y += e.vy * dt;
      e.x = clamp(e.x, e.r, W - e.r); e.y = clamp(e.y, e.r, H - e.r);
      this.contact(e, dp);
    }
    // soft separation so packs read as individuals
    for (let i = 0; i < es.length; i++) {
      const a = es[i];
      if (a.dead || a.spawnT > 0 || a.boss || a.type === 'orb') continue;
      for (let j = i + 1; j < es.length; j++) {
        const b = es[j];
        if (b.dead || b.spawnT > 0 || b.boss || b.type === 'orb') continue;
        const dx = b.x - a.x, dy = b.y - a.y, rr = a.r + b.r;
        const d2 = dx * dx + dy * dy;
        if (d2 < rr * rr && d2 > 0.01) {
          const d = Math.sqrt(d2), push = (rr - d) * 0.5 / d;
          a.x -= dx * push; a.y -= dy * push; b.x += dx * push; b.y += dy * push;
        }
      }
    }
    if (es.some(e => e.dead)) this.enemies = es.filter(e => !e.dead);
  }

  contact(e, dp) {
    const p = this.player;
    if (dp < e.r + PLAYER_HIT_R && p.inv <= 0 && p.dashT <= 0) this.hurtPlayer(e.x, e.y);
  }

  updateWarden(b, dt) {
    const p = this.player;
    // Shield rhythm: break 4 of 6 orbs -> 6 s exposed window -> orbs regrow.
    if (b.exposedT > 0) {
      b.exposedT -= dt; b.shielded = false;
      if (b.exposedT <= 0) {
        for (const o of this.enemies) if (o.parent === b && !o.dead) this.kill(o, false);
        this.spawnOrbs(b); this.emit('shieldUp', { x: b.x, y: b.y });
      }
    } else if (b.orbsAlive <= 2 && b.spawnT <= 0) {
      b.exposedT = 7; b.shielded = false; this.hitstop = Math.max(this.hitstop, 0.08);
      this.emit('shieldDown', { x: b.x, y: b.y });
      // first break refunds a heart: a learning boss, not an attrition wall
      if (!b.gaveHeart) { b.gaveHeart = true; if (p.hp < this.stats.maxHp) { p.hp++; this.emit('heal', { x: p.x, y: p.y }); } }
    } else b.shielded = true;
    if (b.phase === 1 && b.hp < b.maxHp * 0.55) { b.phase = 2; this.hitstop = 0.15; this.emit('bossPhase', { x: b.x, y: b.y, phase: 2 }); }
    const cx = W / 2 + Math.cos(b.t * 0.35) * 380, cy = H / 2 + Math.sin(b.t * 0.7) * 170;
    b.vx += ((cx - b.x) * 0.9 - b.vx) * Math.min(1, dt * 1.5); b.vy += ((cy - b.y) * 0.9 - b.vy) * Math.min(1, dt * 1.5);
    b.x += b.vx * dt; b.y += b.vy * dt;
    b.fireT -= dt; b.subT -= dt;
    if (b.fireT <= 0) {
      const arms = b.phase === 1 ? 2 : 3;
      b.angle += 0.33;
      for (let k = 0; k < arms; k++) this.enemyShot(b.x, b.y, b.angle + k * Math.PI * 2 / arms, 170);
      b.fireT = b.phase === 1 ? 0.3 : 0.2;
    }
    if (b.subT <= 0) {
      if (b.phase === 2) {
        for (let k = 0; k < 12; k++) this.enemyShot(b.x, b.y, k * Math.PI / 6 + b.t, 160, 'big');
        this.spawnPack({ type: "drifter", count: 2, edge: this.rng.int(0, 3) });
      }
      b.subT = b.phase === 1 ? 8 : 6;
    }
    this.contact(b, Math.hypot(p.x - b.x, p.y - b.y));
  }

  updateParadox(b, dt) {
    const p = this.player;
    if (b.phase === 1 && b.hp < b.maxHp * 0.6) {
      b.phase = 2; this.hitstop = 0.18;
      // Your own past loops, mirrored, turn against you.
      this.shadows = this.echoes.slice(0, 3).map((ec, i) => ({ rec: ec.rec, x: 0, y: 0, fireT: 1 + i * 0.5, hue: ec.hue }));
      if (!this.shadows.length) this.shadows = [{ rec: this.rec, x: 0, y: 0, fireT: 1, hue: 0 }];
      this.emit('bossPhase', { x: b.x, y: b.y, phase: 2 });
    }
    if (b.phase === 2 && b.hp < b.maxHp * 0.25) { b.phase = 3; this.hitstop = 0.18; this.emit('bossPhase', { x: b.x, y: b.y, phase: 3 }); }
    b.tpT -= dt; b.fireT -= dt; b.subT -= dt;
    if (b.tpT <= 0.6 && !b.tpTarget) {
      let tx, ty, tries = 0;
      do { tx = this.rng.range(160, W - 160); ty = this.rng.range(140, H - 140); tries++; } while (Math.hypot(tx - p.x, ty - p.y) < 330 && tries < 20);
      b.tpTarget = { x: tx, y: ty };
      this.emit('teleportWarn', { x: tx, y: ty });
    }
    if (b.tpT <= 0) {
      this.emit('teleport', { x: b.x, y: b.y, tx: b.tpTarget.x, ty: b.tpTarget.y });
      b.x = b.tpTarget.x; b.y = b.tpTarget.y; b.tpTarget = null;
      b.tpT = b.phase === 3 ? 3 : 4.2;
      // ring on arrival
      const n = b.phase === 3 ? 20 : 12;
      for (let k = 0; k < n; k++) this.enemyShot(b.x, b.y, k * Math.PI * 2 / n, 180, 'big');
    }
    if (b.fireT <= 0) {
      const a = Math.atan2(p.y - b.y, p.x - b.x);
      const fan = b.phase === 1 ? 5 : 7;
      for (let k = 0; k < fan; k++) this.enemyShot(b.x, b.y, a + (k - (fan - 1) / 2) * 0.16, 270);
      b.fireT = b.phase === 3 ? 1.1 : 1.8;
    }
    if (b.phase === 3) {
      b.angle = (b.angle || 0) + dt * 2.2;
      if (b.subT <= 0) { for (const s of [0, Math.PI]) this.enemyShot(b.x, b.y, b.angle + s, 200); b.subT = 0.09; }
    } else if (b.subT <= 0) {
      this.spawnPack({ type: this.rng.pick(['drifter', 'dart', 'wraith']), count: 3, edge: this.rng.int(0, 3) });
      b.subT = 6;
    }
    b.x += Math.sin(b.t * 1.3) * 20 * dt; b.y += Math.cos(b.t * 1.1) * 20 * dt;
    this.contact(b, Math.hypot(p.x - b.x, p.y - b.y));
  }

  nearestEcho(from) {
    let best = null, bd = Infinity;
    for (const ec of this.echoes) { const d = (ec.x - from.x) ** 2 + (ec.y - from.y) ** 2; if (d < bd) { bd = d; best = ec; } }
    return best;
  }

  // Final boss: rotating erase-beams, a shadow that walks your own path 1.5 s behind you, and echo hunters.
  updateArchivist(b, dt) {
    const p = this.player;
    const f = b.hp / b.maxHp;
    if (b.phase === 1 && f < 0.66) { b.phase = 2; this.hitstop = 0.18; this.ghost = { x: p.x, y: p.y, on: 0 }; this.emit('bossPhase', { x: b.x, y: b.y, phase: 2 }); }
    if (b.phase === 2 && f < 0.33) { b.phase = 3; this.hitstop = 0.18; this.emit('bossPhase', { x: b.x, y: b.y, phase: 3 }); }
    b.x = W / 2 + Math.sin(b.t * 0.3) * 160; b.y = H / 2 + Math.sin(b.t * 0.47) * 90;
    // beams: warn 1.1 s (thin), live 2.6 s, rest 1.2 s
    const nBeams = b.phase === 1 ? 2 : b.phase === 2 ? 3 : 4;
    if (!this.beams.length || this.beams.length !== nBeams) {
      this.beams = Array.from({ length: nBeams }, (_, i) => ({ a: (b.angle || 0) + i * Math.PI * 2 / nBeams, state: 0, t: 1.1 }));
    }
    const spin = (b.phase === 3 ? 0.62 : 0.42) * (Math.floor(b.t / 9) % 2 ? -1 : 1);
    b.angle = (b.angle || 0) + spin * dt;
    for (let i = 0; i < this.beams.length; i++) {
      const bm = this.beams[i];
      bm.a = b.angle + i * Math.PI * 2 / this.beams.length; bm.x = b.x; bm.y = b.y;
      bm.t -= dt;
      if (bm.t <= 0) { bm.state = (bm.state + 1) % 3; bm.t = [1.1, 2.6, 1.2][bm.state]; if (bm.state === 1) this.emit('beamOn', { x: b.x, y: b.y }); }
      bm.x = b.x; bm.y = b.y;
      if (bm.state === 1 && p.inv <= 0 && p.dashT <= 0) {
        const ex = b.x + Math.cos(bm.a) * 2400, ey = b.y + Math.sin(bm.a) * 2400;
        if (distToSeg(p.x, p.y, b.x + Math.cos(bm.a) * b.r, b.y + Math.sin(bm.a) * b.r, ex, ey) < PLAYER_HIT_R + 9) this.hurtPlayer(b.x, b.y);
      }
    }
    // the ghost follows your exact path 1.5 s behind
    if (this.ghost) {
      const back = 90;
      if (this.hn > back) {
        const j = (this.hi - 1 - back + HIST * 2) % HIST;
        this.ghost.x = this.hx[j]; this.ghost.y = this.hy[j]; this.ghost.on = Math.min(1, this.ghost.on + dt);
        if (this.ghost.on >= 1 && p.inv <= 0 && p.dashT <= 0 && Math.hypot(p.x - this.ghost.x, p.y - this.ghost.y) < 22) this.hurtPlayer(this.ghost.x, this.ghost.y);
      } else this.ghost.on = 0;
    }
    b.fireT -= dt; b.subT -= dt;
    if (b.fireT <= 0) {
      const a = Math.atan2(p.y - b.y, p.x - b.x);
      for (let k = -1; k <= 1; k++) this.enemyShot(b.x, b.y, a + k * 0.22, 240);
      b.fireT = b.phase === 3 ? 1.1 : 1.6;
    }
    if (b.subT <= 0) {
      if (b.phase >= 2) { for (let k = 0; k < 18; k++) this.enemyShot(b.x, b.y, k * Math.PI / 9 + b.t, 165, 'big'); }
      if (b.phase === 3 && this.echoes.length) this.spawnPack({ type: 'wraith', count: 2, edge: this.rng.int(0, 3) });
      else this.spawnPack({ type: this.rng.pick(['drifter', 'bomber', 'dart']), count: 3, edge: this.rng.int(0, 3) });
      b.subT = b.phase === 3 ? 4.5 : 6;
    }
    this.contact(b, Math.hypot(p.x - b.x, p.y - b.y));
  }

  eraseEcho(ec, cause = 'wraith') {
    const i = this.echoes.indexOf(ec);
    if (i < 0) return;
    this.echoes.splice(i, 1);
    this.echoesLost++;
    if (this.stats.martyr) {
      const R = 170 + 30 * this.stats.martyr;
      for (const o of this.enemies) if (!o.dead && o.spawnT <= 0 && Math.hypot(o.x - ec.x, o.y - ec.y) < R + o.r) this.damage(o, 10 * this.stats.martyr * hpScale(this.wave), 'echo');
      this.emit('martyr', { x: ec.x, y: ec.y, r: R, hue: ec.hue });
    }
    this.emit('echoLost', { x: ec.x, y: ec.y, hue: ec.hue, n: ec.n, cause });
  }

  updateEnemyBullets(dt) {
    const p = this.player, eb = this.ebullets;
    for (let i = eb.length - 1; i >= 0; i--) {
      const b = eb[i];
      b.x += b.vx * dt; b.y += b.vy * dt; b.life -= dt;
      let dead = b.life <= 0 || b.x < -20 || b.x > W + 20 || b.y < -20 || b.y > H + 20;
      if (!dead && this.stats.aegis) {
        for (const ec of this.echoes) {
          if ((ec.x - b.x) ** 2 + (ec.y - b.y) ** 2 < 26 * 26) {
            dead = true; this.feats.absorbed++;
            if (this.stats.aegis >= 2) this.bullets.push({ id: this.nextId++, x: b.x, y: b.y, vx: -b.vx * 2.6, vy: -b.vy * 2.6, dmg: this.stats.dmg * 1.5, r: 6, pierce: 1, bounce: 0, life: 1, owner: 'e', hits: [], res: true });
            this.emit('absorb', { x: b.x, y: b.y, hue: ec.hue });
            break;
          }
        }
      }
      if (!dead && p.inv <= 0 && p.dashT <= 0) {
        const rr = b.r * 0.8 + PLAYER_HIT_R;
        if ((b.x - p.x) ** 2 + (b.y - p.y) ** 2 < rr * rr) { this.hurtPlayer(b.x, b.y); dead = true; }
      }
      if (dead) { eb[i] = eb[eb.length - 1]; eb.pop(); }
    }
  }

  hurtPlayer(fx, fy) {
    const p = this.player, s = this.stats;
    p.hp -= 1; p.inv = 1.1; this.hitstop = 0.09; this.feats.hitThisWave = true;
    const a = Math.atan2(p.y - fy, p.x - fx);
    p.vx = Math.cos(a) * 520; p.vy = Math.sin(a) * 520;
    if (this.combo >= 6) this.emit('comboEnd', { combo: this.combo });
    this.combo = 0; this.comboT = 0;
    for (const e of this.enemies) {
      if (e.boss || e.type === 'orb') continue;
      const dx = e.x - p.x, dy = e.y - p.y, d = Math.hypot(dx, dy) || 1;
      if (d < 170) { e.vx += dx / d * 520; e.vy += dy / d * 520; }
      if (s.timeBrake && d < 230) this.damage(e, 3 * s.timeBrake * hpScale(this.wave), 'other');
    }
    if (s.timeBrake) {
      this.slowT = 0.8 + 0.5 * s.timeBrake;
      this.ebullets = this.ebullets.filter(b => Math.hypot(b.x - p.x, b.y - p.y) > 240);
    }
    // Last Stand: once per run, your newest echo dies in your place.
    if (p.hp <= 0 && this.echoes.length && !this.lastStandUsed) {
      this.lastStandUsed = true;
      const ec = this.echoes[this.echoes.length - 1];
      this.eraseEcho(ec, 'stand');
      p.hp = 1; p.inv = 2.2; this.hitstop = 0.25; this.slowT = Math.max(this.slowT || 0, 1.0);
      this.ebullets = this.ebullets.filter(b => Math.hypot(b.x - p.x, b.y - p.y) > 320);
      this.feats.lastStands = (this.feats.lastStands || 0) + 1;
      this.emit('lastStand', { x: p.x, y: p.y, ex: ec.x, ey: ec.y, hue: ec.hue, n: ec.n });
    }
    this.emit('hurt', { x: p.x, y: p.y, hp: p.hp, brake: s.timeBrake > 0 });
    if (p.hp <= 0) { this.phase = 'dead'; this.hitstop = 0; this.slowT = 0; this.emit('death', { x: p.x, y: p.y, score: this.score, wave: this.wave }); }
  }

  // ---------- echo powers ----------
  tetherSegments() {
    const s = this.stats, segs = [];
    if (!s.tether || this.phase !== 'wave') return segs;
    const p = this.player;
    for (const e of this.echoes) segs.push([p.x, p.y, e.x, e.y, 0]);
    if (s.chain) {
      for (let i = 0; i + 1 < this.echoes.length; i++) segs.push([this.echoes[i].x, this.echoes[i].y, this.echoes[i + 1].x, this.echoes[i + 1].y, 1]);
      if (s.chain >= 2 && this.echoes.length >= 3) { const a = this.echoes[0], b = this.echoes[this.echoes.length - 1]; segs.push([a.x, a.y, b.x, b.y, 1]); }
    }
    return segs;
  }

  tetherDps() { return this.stats.tether ? 9 * (1 + 0.6 * (this.stats.tether - 1)) * (1 + 0.05 * this.wave) : 0; }

  applyTethers(dt) {
    const segs = this.tetherSegments();
    if (!segs.length) return;
    const dps = this.tetherDps(), width = 7 + 3 * this.stats.tether;
    for (const e of this.enemies) {
      if (e.dead || e.spawnT > 0) continue;
      let hits = 0;
      for (const sg of segs) {
        if (distToSeg(e.x, e.y, sg[0], sg[1], sg[2], sg[3]) < e.r + width) hits++;
      }
      if (hits) {
        e.tetherFx = 0.1;
        this.damage(e, dps * dt * Math.min(hits, 3) * (e.type === 'wraith' ? 2 : 1) * (e.type === 'orb' ? 0.5 : 1), 'tether');
      }
    }
  }

  updateNova(dt) {
    const lvl = this.stats.nova;
    if (!lvl) return;
    const period = Math.max(2.4, 5 - lvl * 0.9), radius = 150 + lvl * 25, dmg = (2 + 2 * lvl) * hpScale(this.wave) * 0.8;
    const pulse = (src, by) => {
      for (const e of this.enemies) {
        if (e.dead || e.spawnT > 0) continue;
        const dx = e.x - src.x, dy = e.y - src.y, d = Math.hypot(dx, dy) || 1;
        if (d < radius + e.r) {
          if (!e.boss && e.type !== 'orb') { e.vx += dx / d * 380; e.vy += dy / d * 380; }
          this.damage(e, dmg, by);
        }
      }
      this.ebullets = this.ebullets.filter(b => (b.x - src.x) ** 2 + (b.y - src.y) ** 2 > radius * radius);
      this.emit('nova', { x: src.x, y: src.y, r: radius });
    };
    const p = this.player;
    p.novaT -= dt;
    if (p.novaT <= 0) { p.novaT = period; pulse(p, 'other'); }
    for (const e of this.echoes) { e.novaT -= dt; if (e.novaT <= 0) { e.novaT = period; pulse(e, 'echo'); } }
  }

  updateTrails(dt) {
    if (!this.trails.length) return;
    const dps = 14 * this.stats.dashTrail * (1 + 0.08 * this.wave);
    for (const t of this.trails) {
      t.t -= dt;
      for (const e of this.enemies) {
        if (e.dead || e.spawnT > 0) continue;
        if ((e.x - t.x) ** 2 + (e.y - t.y) ** 2 < (t.r + e.r) ** 2) this.damage(e, dps * dt / 3, 'other');
      }
    }
    this.trails = this.trails.filter(t => t.t > 0);
  }

  updateShards(dt) {
    const p = this.player, mag = this.stats.magnet;
    const ss = this.shards;
    for (let i = ss.length - 1; i >= 0; i--) {
      const s = ss[i];
      s.t += dt;
      const dx = p.x - s.x, dy = p.y - s.y, d = Math.hypot(dx, dy) || 1;
      if (d < mag || s.vacuum) {
        const pull = s.vacuum ? 2400 : 1600;
        s.vx += dx / d * pull * dt; s.vy += dy / d * pull * dt;
        s.vx *= 0.92; s.vy *= 0.92;
      } else { s.vx *= Math.pow(0.04, dt); s.vy *= Math.pow(0.04, dt); }
      s.x += s.vx * dt; s.y += s.vy * dt;
      if (d < 20) { this.bank += s.v; this.score += 5 * s.v; this.emit('pickup', { x: s.x, y: s.y, combo: this.combo }); ss[i] = ss[ss.length - 1]; ss.pop(); continue; }
      if (s.t > 14) { ss[i] = ss[ss.length - 1]; ss.pop(); }
    }
  }

  // ---------- wave flow ----------
  endWave() {
    if (!this.feats.hitThisWave) this.feats.wavesNoHit++;
    this.beams = []; this.ghost = null;
    for (const e of this.enemies) if (!e.dead) this.kill(e, false);
    this.enemies = [];
    this.ebullets = [];
    this.bullets = [];
    for (const s of this.shards) { this.bank += s.v; this.score += 5 * s.v; }
    this.shards = [];
    const bonus = Math.round(100 * this.wave * this.scoreMul);
    this.score += bonus;
    let newEcho = null;
    if (this.rec.len > 60) {
      this.echoesMade++;
      newEcho = { id: this.nextId++, n: this.echoesMade, rec: this.rec, len: this.rec.len, x: W / 2, y: H / 2, px: W / 2, py: H / 2,
        aim: 0, firing: false, fireCd: 0, novaT: 2.5, hue: (this.echoesMade * 67) % 360, slot: 0 };
      this.echoes.unshift(newEcho);
      while (this.echoes.length > this.stats.maxEchoes) {
        const old = this.echoes.pop();
        this.emit('echoFade', { n: old.n });
      }
      this.echoes.forEach((e, i) => { e.slot = i; });
    }
    this.emit('waveEnd', { n: this.wave, bonus, echo: newEcho ? newEcho.n : null });
    if (this.wave === FINAL_WAVE && !this.endless) {
      this.phase = 'victory';
      this.emit('victory', { score: this.score });
      return;
    }
    this.openUpgrade();
  }

  openUpgrade() {
    this.phase = 'upgrade';
    this.offer = rollOffer(this.offerRng, this.stats, this.levels, 3, this.wave);
  }

  continueEndless() {
    if (this.phase !== 'victory') return false;
    this.endless = true;
    this.openUpgrade();
    return true;
  }

  rerollCost() { return 6 + this.rerolls * 4; }
  mendCost() { return 18; }

  reroll() {
    if (this.phase !== 'upgrade' || this.bank < this.rerollCost()) return false;
    this.bank -= this.rerollCost(); this.rerolls++;
    this.offer = rollOffer(this.offerRng, this.stats, this.levels, 3, this.wave);
    return true;
  }

  mend() {
    const p = this.player;
    if (this.phase !== 'upgrade' || this.bank < this.mendCost() || p.hp >= this.stats.maxHp) return false;
    this.bank -= this.mendCost(); p.hp++;
    return true;
  }

  choose(i) {
    if (this.phase !== 'upgrade') return false;
    const id = this.offer[i];
    if (!id) return false;
    const before = this.stats.maxHp;
    applyUpgrade(this.stats, this.levels, id);
    const u = upgradeById(id);
    if (this.stats.maxHp > before) this.player.hp += this.stats.maxHp - before;
    if (u.heal) this.player.hp = Math.min(this.stats.maxHp, this.player.hp + u.heal - (this.stats.maxHp > before ? 1 : 0));
    this.player.hp = Math.min(this.player.hp, this.stats.maxHp);
    this.emit('upgrade', { id });
    this.startWave(this.wave + 1);
    return true;
  }

  summary() {
    const total = this.dmgBy.player + this.dmgBy.echo + this.dmgBy.tether + this.dmgBy.other || 1;
    return {
      score: this.score, wave: this.wave, kills: this.kills, bestCombo: this.bestCombo, echoesMade: this.echoesMade,
      feats: { ...this.feats }, echoesLost: this.echoesLost, echoShare: Math.round(100 * (this.dmgBy.echo + this.dmgBy.tether) / total),
      core: this.core, daily: this.daily, endless: this.endless, levels: { ...this.levels },
    };
  }
}

export function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }
export function angDiff(a, b) { let d = a - b; while (d > Math.PI) d -= Math.PI * 2; while (d < -Math.PI) d += Math.PI * 2; return d; }
export function distToSeg(px, py, ax, ay, bx, by) {
  const dx = bx - ax, dy = by - ay, l2 = dx * dx + dy * dy;
  let t = l2 ? ((px - ax) * dx + (py - ay) * dy) / l2 : 0;
  t = clamp(t, 0, 1);
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
}
