// Wave composition. Pure: given a wave number and an RNG, returns a spawn schedule.

export const WAVE_TIME = 22;      // seconds a normal wave lasts
export const FINAL_WAVE = 10;     // beating the boss on this wave wins the run

export const ENEMY_COST = { drifter: 1, dart: 1.6, splitter: 3, wraith: 2.6, spitter: 3, bulwark: 5 };

export function isBossWave(n) { return n % 5 === 0; }
export function bossFor(n) { return (n / 5) % 2 === 1 ? 'warden' : 'paradox'; }

export function hpScale(n) {
  const base = 1 + 0.16 * (n - 1);
  return n > FINAL_WAVE ? base * Math.pow(1.13, n - FINAL_WAVE) : base;
}

function unlocked(n) {
  const t = ['drifter'];
  if (n >= 2) t.push('dart');
  if (n >= 3) t.push('wraith', 'splitter');
  if (n >= 4) t.push('spitter');
  if (n >= 6) t.push('bulwark');
  return t;
}

// Returns { boss: string|null, spawns: [{t, type, count, edge}] } sorted by t.
export function buildWave(n, rng) {
  const spawns = [];
  const boss = isBossWave(n) ? bossFor(n) : null;
  const types = unlocked(n);
  let budget = boss ? 10 + n * 2.6 : 16 + n * 9.5 + (n > FINAL_WAVE ? (n - FINAL_WAVE) * 6 : 0);
  const span = boss ? 40 : WAVE_TIME - 3;
  // Opening pack right away so the first second is already busy.
  const e0 = rng.int(0, 3);
  spawns.push({ t: boss ? 2.5 : 0.2, type: 'drifter', count: Math.min(7, 4 + Math.floor(n / 2)), edge: e0 });
  if (!boss) spawns.push({ t: 1.4, type: 'drifter', count: 3, edge: (e0 + 1) % 4 });
  budget -= 5;
  let t = 2.4;
  while (budget > 0) {
    // Later in the wave, spawns get denser.
    const type = rng.pick(types);
    const cost = ENEMY_COST[type];
    let count = type === 'drifter' ? rng.int(3, 6) : type === 'dart' ? rng.int(2, 4) : type === 'bulwark' ? 1 : rng.int(1, 2);
    count = Math.max(1, Math.min(count, Math.ceil(budget / cost)));
    const edge = rng.int(0, 3);
    spawns.push({ t, type, count, edge });
    budget -= cost * count;
    // pincers: from wave 3 some packs arrive from the opposite edge at the same time
    if (n >= 3 && budget > 0 && rng.chance(0.18 + Math.min(0.3, n * 0.025))) {
      spawns.push({ t: t + 0.15, type, count, edge: (edge + 2) % 4 });
      budget -= cost * count;
    }
    t += rng.range(0.9, 2.1) * (boss ? 2.2 : 1) * Math.max(0.45, 1 - n * 0.035);
    if (t > span) t = rng.range(2, span);
  }
  spawns.sort((a, b) => a.t - b.t);
  return { boss, spawns };
}
