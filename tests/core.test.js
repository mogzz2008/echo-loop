import test from 'node:test';
import assert from 'node:assert/strict';
import { Game, W, H, DT, REC_LEN, distToSeg, angDiff } from '../src/sim.js';
import { RNG, dailySeed } from '../src/rng.js';
import { UPGRADES, rollOffer, applyUpgrade, baseStats, CORES } from '../src/upgrades.js';
import { buildWave, isBossWave, bossFor, WAVE_TIME, waveTime } from '../src/waves.js';
import { runBot } from '../src/bot.js';

const idle = { mx: 0, my: 0, ax: W / 2 + 100, ay: H / 2, fire: false };
function stepUntil(g, pred, input = idle, max = 60 * 120) {
  for (let i = 0; i < max && !pred(g); i++) { g.update(DT, typeof input === 'function' ? input(g) : input); g.events.length = 0; }
  return pred(g);
}

test('rng is deterministic per seed', () => {
  const a = new RNG(42), b = new RNG(42), c = new RNG(43);
  const sa = [a.next(), a.next(), a.next()], sb = [b.next(), b.next(), b.next()];
  assert.deepEqual(sa, sb);
  assert.notDeepEqual(sa, [c.next(), c.next(), c.next()]);
  for (let i = 0; i < 1000; i++) { const v = a.next(); assert.ok(v >= 0 && v < 1); }
});

test('daily seed is stable for a date and differs across dates', () => {
  const d1 = dailySeed(new Date(Date.UTC(2026, 11, 5, 3))), d2 = dailySeed(new Date(Date.UTC(2026, 11, 5, 22)));
  const d3 = dailySeed(new Date(Date.UTC(2026, 11, 6, 3)));
  assert.equal(d1.seed, d2.seed);
  assert.notEqual(d1.seed, d3.seed);
});

test('waves: bosses on 4, 8 and 12, budgets grow, schedule sorted', () => {
  assert.ok(isBossWave(4) && isBossWave(8) && isBossWave(12) && !isBossWave(5));
  assert.equal(bossFor(4), 'warden');
  assert.equal(bossFor(8), 'paradox');
  assert.equal(bossFor(12), 'archivist');
  const count = n => buildWave(n, new RNG(7)).spawns.reduce((s, p) => s + p.count, 0);
  assert.ok(count(7) > count(2), 'later waves spawn more');
  const w = buildWave(3, new RNG(1));
  for (let i = 1; i < w.spawns.length; i++) assert.ok(w.spawns[i].t >= w.spawns[i - 1].t);
  assert.ok(w.spawns[0].t < 1, 'action starts within the first second');
});

test('upgrade offers are distinct, valid and respect max level / requirements', () => {
  const rng = new RNG(9);
  for (let k = 0; k < 200; k++) {
    const stats = baseStats(), levels = {};
    const offer = rollOffer(rng, stats, levels, 3, 1 + (k % 10));
    assert.equal(new Set(offer).size, offer.length);
    assert.ok(!offer.includes('chain'), 'chain requires tether');
  }
  const stats = baseStats(), levels = {};
  for (let i = 0; i < 5; i++) assert.equal(applyUpgrade(stats, levels, 'rapid'), true);
  assert.equal(applyUpgrade(stats, levels, 'rapid'), false, 'capped at max');
  for (let k = 0; k < 50; k++) assert.ok(!rollOffer(rng, stats, levels, 3, 5).includes('rapid'));
});

test('early offers always include an echo upgrade so the core mechanic is discovered', () => {
  for (let s = 1; s < 60; s++) {
    const offer = rollOffer(new RNG(s), baseStats(), {}, 3, 1);
    assert.ok(offer.some(id => UPGRADES.find(u => u.id === id).tag === 'echo'), `seed ${s}: ${offer}`);
  }
});

test('cores: each has distinct stats and Lance starts with a tether', () => {
  assert.equal(CORES.length, 3);
  assert.equal(baseStats('lance').tether, 1);
  assert.ok(baseStats('scatter').shots > baseStats('pulse').shots);
});

test('a wave records the player path and becomes an echo that replays it exactly', () => {
  const g = new Game({ seed: 11 });
  // move in a known pattern during wave 1
  const path = (gg) => ({ mx: Math.cos(gg.waveT * 2), my: Math.sin(gg.waveT * 2), ax: 0, ay: 0, fire: true });
  stepUntil(g, gg => gg.phase === 'wave');
  g.player.hp = 99; // survive regardless
  stepUntil(g, gg => gg.phase === 'upgrade', path);
  assert.equal(g.echoes.length, 1);
  const e = g.echoes[0];
  assert.ok(e.len > (waveTime(1) / DT) * 0.95, 'nearly a full recording');
  const sample = 300, rx = e.rec.x[sample], ry = e.rec.y[sample];
  g.choose(0);
  stepUntil(g, gg => gg.phase === 'wave');
  // advance to the same tick of the new wave
  stepUntil(g, gg => Math.floor(gg.waveT / DT) >= sample, idle);
  assert.ok(Math.abs(e.x - rx) < 1e-3 && Math.abs(e.y - ry) < 1e-3, 'echo is where you were');
});

test('echo slots are capped and the oldest fades', () => {
  const g = new Game({ seed: 3 });
  g.player.hp = 999;
  g.stats.maxEchoes = 2;
  for (let w = 0; w < 3; w++) {
    stepUntil(g, gg => gg.phase === 'wave');
    g.waveT = WAVE_TIME - 0.05;
    stepUntil(g, gg => gg.phase === 'upgrade');
    assert.equal(g.phase, 'upgrade');
    const nonEcho = g.offer.findIndex(id => id !== 'persist' && id !== 'vital');
    g.choose(Math.max(0, nonEcho));
  }
  assert.equal(g.echoesMade, 3);
  assert.equal(g.echoes.length, 2, 'oldest faded');
  assert.equal(g.echoes[0].n, 3, 'newest first');
});

test('player shots damage and kill enemies, kills drop shards and score', () => {
  const g = new Game({ seed: 5 });
  stepUntil(g, gg => gg.phase === 'wave');
  g.queue = [];
  const e = g.makeEnemy('drifter', g.player.x + 200, g.player.y, 0);
  e.speed = 0;
  stepUntil(g, gg => gg.kills > 0, { mx: 0, my: 0, ax: e.x, ay: e.y, fire: true }, 600);
  assert.equal(g.kills, 1);
  assert.ok(g.score > 0);
  assert.ok(g.shards.length >= 1 || g.bank >= 1);
});

test('getting hit costs a heart, grants invulnerability, and death ends the run', () => {
  const g = new Game({ seed: 2 });
  stepUntil(g, gg => gg.phase === 'wave');
  const hp = g.player.hp;
  g.player.inv = 0;
  g.hurtPlayer(g.player.x + 5, g.player.y);
  assert.equal(g.player.hp, hp - 1);
  assert.ok(g.player.inv > 1);
  g.player.hp = 1; g.player.inv = 0;
  g.hurtPlayer(g.player.x + 5, g.player.y);
  assert.equal(g.phase, 'dead');
  assert.ok(g.events.some(ev => ev.type === 'death'));
});

test('dash grants i-frames and moves fast', () => {
  const g = new Game({ seed: 2 });
  stepUntil(g, gg => gg.phase === 'wave');
  const x0 = g.player.x;
  g.update(DT, { ...idle, mx: 1, dash: true });
  for (let i = 0; i < 9; i++) g.update(DT, { ...idle, mx: 1 });
  assert.ok(g.player.x - x0 > 120, 'dash covers ground');
  assert.ok(g.player.dashCd > 0);
});

test('tether beams damage enemies crossing the line between you and an echo', () => {
  const g = new Game({ seed: 8, core: 'lance' });
  stepUntil(g, gg => gg.phase === 'wave');
  g.waveT = WAVE_TIME - 0.02; g.player.hp = 99;
  stepUntil(g, gg => gg.phase === 'upgrade', { mx: 1, my: 0, ax: 0, ay: 0, fire: false });
  g.choose(0);
  stepUntil(g, gg => gg.phase === 'wave');
  g.queue = [];
  const ec = g.echoes[0];
  const e = g.makeEnemy('bulwark', (g.player.x + ec.x) / 2, (g.player.y + ec.y) / 2, 0);
  e.speed = 0; const hp0 = e.hp;
  g.applyTethers(0.5);
  assert.ok(e.hp < hp0, 'tether hurt the enemy');
  assert.ok(distToSeg(0, 5, -10, 0, 10, 0) === 5);
});

test('wraiths erase echoes on contact', () => {
  const g = new Game({ seed: 4 });
  g.player.hp = 99;
  stepUntil(g, gg => gg.phase === 'wave');
  g.waveT = WAVE_TIME - 0.02;
  stepUntil(g, gg => gg.phase === 'upgrade');
  g.choose(0);
  stepUntil(g, gg => gg.phase === 'wave');
  g.queue = [];
  const ec = g.echoes[0];
  g.makeEnemy('wraith', ec.x + 10, ec.y, 0);
  stepUntil(g, gg => gg.echoes.length === 0, idle, 120);
  assert.equal(g.echoes.length, 0);
  assert.equal(g.echoesLost, 1);
});

test('resonance: a shot through an echo splits', () => {
  const g = new Game({ seed: 6 });
  g.stats.resonance = 1;
  g.echoes.push({ id: 999, n: 1, x: 500, y: 450, rec: { x: new Float32Array(10).fill(500), y: new Float32Array(10).fill(450), a: new Float32Array(10), f: new Uint8Array(10) }, len: 10, hue: 0, slot: 0, fireCd: 9, novaT: 9 });
  g.phase = 'wave';
  g.bullets.push({ id: 1, x: 490, y: 450, vx: 600, vy: 0, dmg: 1, r: 5, pierce: 0, bounce: 0, life: 1, owner: 'p', hits: [], res: false });
  g.updateBullets(DT);
  assert.equal(g.bullets.length, 3);
  assert.ok(g.bullets.every(b => b.res));
});

test('warden shield opens after 4 orbs break, then regrows', () => {
  const g = new Game({ seed: 12 });
  g.player.hp = 999;
  g.startWave(4);
  stepUntil(g, gg => gg.boss && gg.boss.spawnT <= 0 && gg.boss.orbsAlive === 6, idle, 600);
  const b = g.boss;
  g.update(DT, idle);
  assert.ok(b.shielded);
  const orbs = g.enemies.filter(e => e.type === 'orb').slice(0, 4);
  for (const o of orbs) g.kill(o);
  g.update(DT, idle); g.update(DT, idle);
  assert.equal(b.shielded, false);
  assert.ok(b.exposedT > 0);
  for (let i = 0; i < 60 * 7.5; i++) { g.player.inv = 9; g.update(DT, idle); }
  assert.equal(b.orbsAlive, 6);
});

test('balance: a strong autopilot usually reaches the late game and sometimes wins (pulse)', () => {
  let late = 0, wins = 0;
  for (let s = 1; s <= 8; s++) {
    const g = runBot(Game, { seed: s * 101 }, 900);
    if (g.wave >= 6) late++;
    if (g.phase === 'victory') wins++;
  }
  assert.ok(late >= 5, `reached wave 6 in ${late}/8`);
  assert.ok(wins >= 1 && wins <= 7, `wins ${wins}/8 (should be possible but not guaranteed)`);
});

test('a long run keeps entity counts bounded (no leaks)', () => {
  const g = runBot(Game, { seed: 77 }, 300);
  assert.ok(g.bullets.length < 800 && g.ebullets.length < 800 && g.enemies.length < 200 && g.shards.length < 400);
  assert.ok(Number.isFinite(g.player.x) && Number.isFinite(g.score));
});

test('angDiff wraps', () => {
  assert.ok(Math.abs(angDiff(Math.PI - 0.1, -Math.PI + 0.1) + 0.2) < 1e-9);
});

test('rewind snaps the player back ~2s, sets cooldown and leaves a blast', () => {
  const g = new Game({ seed: 5 });
  stepUntil(g, (g) => g.phase === 'wave');
  g.queue = []; g.enemies = [];
  const x0 = g.player.x;
  stepUntil(g, () => false, { ...idle, mx: 1 }, 120);
  assert.ok(g.player.x > x0 + 100);
  const en = g.makeEnemy('bulwark', g.player.x + 30, g.player.y, 0);
  const hp0 = en.hp, evs = [];
  g.update(DT, { ...idle, rewind: true });
  evs.push(...g.events);
  assert.ok(Math.abs(g.player.x - x0) < 40, `rewound to ${g.player.x} vs ${x0}`);
  assert.ok(g.player.rewindCd > 7);
  assert.ok(evs.some(e => e.type === 'rewind'));
  assert.ok(en.hp < hp0 || en.dead);
});

test('bomber arms next to the player and its blast hurts', () => {
  const g = new Game({ seed: 6 });
  stepUntil(g, (g) => g.phase === 'wave');
  g.queue = []; g.enemies = []; g.player.inv = 0;
  (g.makeEnemy('bomber', g.player.x + 70, g.player.y, 0));
  const hp0 = g.player.hp;
  let armed = false, boom = false;
  for (let i = 0; i < 120; i++) { g.update(DT, idle); for (const e of g.events) { if (e.type === 'bombArm') armed = true; if (e.type === 'explode') boom = true; } g.events.length = 0; }
  assert.ok(armed && boom);
  assert.ok(g.player.hp < hp0);
});

test('archivist spawns on wave 12, gains a history ghost in phase 2', () => {
  const g = new Game({ seed: 7 });
  g.startWave(12);
  assert.ok(stepUntil(g, (g) => g.boss && g.boss.type === 'archivist', idle, 60 * 10));
  g.player.inv = 999;
  g.boss.hp = g.boss.maxHp * 0.6;
  stepUntil(g, () => false, idle, 180);
  assert.ok(g.ghost, 'ghost exists');
  assert.ok(g.beams.length >= 2);
});

test('new echo upgrades exist and stack within limits', () => {
  for (const id of ['synchrony', 'aegis', 'martyr', 'decoy', 'quickrewind']) assert.ok(UPGRADES.find(u => u.id === id), id);
  assert.ok(UPGRADES.length >= 24);
});

test('feats evaluate from a run summary and unlock skins by count', async () => {
  const { FEATS, evalFeats, skinsFor } = await import('../src/feats.js');
  const g = runBot(Game, { seed: 31, skill: 1 }, 900);
  const sum = g.summary();
  const got = evalFeats(sum, g.phase === 'victory', {});
  assert.ok(got.includes('first'));
  assert.equal(evalFeats(sum, false, Object.fromEntries(got.map(id => [id, 1]))).length, 0);
  assert.equal(skinsFor(0).length, 1); assert.equal(skinsFor(FEATS.length).length, 5);
});

test('assist mode adds hearts and slows enemy shots; seeded runs are reproducible', () => {
  const a = new Game({ seed: 3, assist: true }), n = new Game({ seed: 3 });
  assert.equal(a.stats.maxHp, n.stats.maxHp + 2);
  a.enemyShot(0, 0, 0, 100); n.enemyShot(0, 0, 0, 100);
  assert.ok(a.ebullets[0].vx < n.ebullets[0].vx);
  const r1 = runBot(Game, { seed: 4242, skill: 0.8 }, 120), r2 = runBot(Game, { seed: 4242, skill: 0.8 }, 120);
  assert.equal(r1.score, r2.score);
});

test('first loops are short so the first echo arrives fast', () => {
  assert.equal(waveTime(1), 12); assert.equal(waveTime(2), 16); assert.equal(waveTime(5), WAVE_TIME);
  const g = new Game({ seed: 9 });
  let t = 0; while (g.echoes.length === 0 && t < 60 * 30) { if (g.phase === 'upgrade') g.choose(0); g.update(DT, { ...idle, fire: true }); g.events.length = 0; t++; }
  assert.ok(g.echoes.length === 1 && t / 60 < 18, `first echo after ${(t / 60).toFixed(1)} s`);
});

test('phase swap moves you onto an echo; last stand spends an echo instead of your life once', () => {
  const g = new Game({ seed: 12 });
  stepUntil(g, (g) => g.wave === 2 && g.phase === 'wave', (g) => { if (g.phase === 'upgrade') g.choose(0); return { ...idle, fire: true }; }, 60 * 40);
  g.queue = []; g.enemies = [];
  const ec = g.echoes[0]; stepUntil(g, () => false, idle, 30);
  let evs = []; g.update(DT, { ...idle, ax: ec.x, ay: ec.y, swap: true }); evs = g.events.splice(0);
  assert.ok(evs.some(e => e.type === 'swap'));
  assert.ok(Math.hypot(g.player.x - ec.x, g.player.y - ec.y) < 30);
  assert.ok(g.player.swapCd > 8);
  g.player.hp = 1; g.player.inv = 0; g.hurtPlayer(g.player.x + 10, g.player.y);
  assert.equal(g.player.hp, 1); assert.equal(g.echoes.length, 0); assert.notEqual(g.phase, 'dead');
  g.player.inv = 0; g.hurtPlayer(g.player.x + 10, g.player.y);
  assert.equal(g.phase, 'dead');
});

test('run modifiers: glass = 1 heart, storm = +2 echo slots and tougher enemies, mirror flips odd echoes, scores scale', async () => {
  const { MODS, modScoreMul } = await import('../src/sim.js');
  assert.equal(MODS.length, 3);
  const glass = new Game({ seed: 2, mods: ['glass'] }); assert.equal(glass.stats.maxHp, 1); assert.equal(glass.scoreMul, 2);
  const storm = new Game({ seed: 2, mods: ['storm'] }), base = new Game({ seed: 2 });
  assert.equal(storm.stats.maxEchoes, base.stats.maxEchoes + 2);
  assert.ok(storm.makeEnemy('drifter', 0, 0).hp > base.makeEnemy('drifter', 0, 0).hp);
  assert.equal(modScoreMul(['glass', 'storm']), 3);
  const m = new Game({ seed: 2, mods: ['mirror'] });
  const rec = { x: new Float32Array(10).fill(100), y: new Float32Array(10).fill(50), a: new Float32Array(10), f: new Uint8Array(10) };
  const e = { rec, len: 10, n: 1 }; m.placeEcho(e); assert.equal(e.x, W - 100);
  const e2 = { rec, len: 10, n: 2 }; m.placeEcho(e2); assert.equal(e2.x, 100);
});

test('echo combo: 3+ kills within 2.5 s of a phase swap refund swap cooldown and chain; fewer kills reset the chain', () => {
  const g = new Game({ seed: 12 });
  stepUntil(g, (g) => g.wave === 2 && g.phase === 'wave', (g) => { if (g.phase === 'upgrade') g.choose(0); return { ...idle, fire: true }; }, 60 * 40);
  g.queue = []; g.enemies = []; g.events.length = 0;
  const ec = g.echoes[0];
  const doSwap = () => { g.player.swapCd = 0; g.update(DT, { ...idle, ax: ec.x, ay: ec.y, swap: true }); };
  const fakeKills = (n) => { for (let i = 0; i < n; i++) { g.swapKills++; } };
  doSwap();
  assert.ok(g.swapWin > 2);
  // simulate kills inside the window by counting through kill(): use swapKills directly then expire
  g.swapKills = 3;
  const before = g.player.swapCd, score0 = g.score;
  for (let i = 0; i < 60 * 3 && g.swapWin > 0; i++) g.update(DT, idle);
  const evs = g.events.splice(0);
  assert.ok(evs.some(e => e.type === 'echoCombo' && e.chain === 1));
  assert.equal(g.swapChain, 1);
  assert.ok(g.score > score0);
  // cooldown after window: before - 2.5 s elapsed - 3 s refund
  assert.ok(g.player.swapCd < before - 2.5 - 1.2, `cd ${g.player.swapCd} before ${before}`);
  doSwap(); g.swapKills = 4;
  for (let i = 0; i < 60 * 3 && g.swapWin > 0; i++) g.update(DT, idle);
  assert.equal(g.swapChain, 2);
  doSwap(); g.swapKills = 1;
  for (let i = 0; i < 60 * 3 && g.swapWin > 0; i++) g.update(DT, idle);
  assert.equal(g.swapChain, 0);
});
