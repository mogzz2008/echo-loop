// Wave composition. Pure: given a wave number and an RNG, returns a spawn schedule.

// The opening loops are short so the first echo shows up within ~15 s of pressing Play.
export const waveTime = (n) => n === 1 ? 12 : n === 2 ? 16 : WAVE_TIME;
export const WAVE_TIME = 20;      // seconds a normal wave lasts (and the length of each echo tape)
export const FINAL_WAVE = 12;     // beating the boss on this wave wins the run
export const BOSSES = ['warden', 'paradox', 'archivist'];

export const ENEMY_COST = { drifter: 1, dart: 1.6, splitter: 3, wraith: 2.6, spitter: 3, bulwark: 5, bomber: 2.2, sniper: 3.4 };

export function isBossWave(n) { return n % 4 === 0; }
export function bossFor(n) { return BOSSES[(n / 4 - 1) % 3]; }

export function hpScale(n) {
  const base = 1 + 0.17 * (n - 1);
  return n > FINAL_WAVE ? base * Math.pow(1.12, n - FINAL_WAVE) : base;
}

// Each wave introduces at most one new enemy so players learn them one at a time.
export const INTRO = { 2: 'dart', 3: 'wraith', 5: 'spitter', 6: 'bomber', 7: 'splitter', 9: 'bulwark', 10: 'sniper' };
function unlocked(n) {
  const t = ['drifter'];
  for (const [w, type] of Object.entries(INTRO)) if (n >= +w) t.push(type);
  return t;
}

// Returns { boss: string|null, spawns: [{t, type, count, edge}], intro: string|null } sorted by t.
export function buildWave(n, rng) {
  const spawns = [];
  const boss = isBossWave(n) ? bossFor(n) : null;
  const types = unlocked(n);
  const intro = boss ? null : INTRO[n] || null;
  let budget = boss ? 5 + n * 1.5 : 15 + n * 9 + (n > FINAL_WAVE ? (n - FINAL_WAVE) * 7 : 0);
  if (!boss && n <= 2) budget *= waveTime(n) / WAVE_TIME;
  const span = boss ? 40 : waveTime(n) - 2.5;
  const e0 = rng.int(0, 3);
  spawns.push({ t: boss ? 2.5 : 0.2, type: 'drifter', count: Math.min(7, 4 + Math.floor(n / 2)), edge: e0 });
  if (!boss) spawns.push({ t: 1.3, type: 'drifter', count: 3, edge: (e0 + 1) % 4 });
  budget -= 5;
  // the newly introduced enemy gets a clear solo showcase early in the wave
  if (intro) { spawns.push({ t: 2.6, type: intro, count: intro === 'bulwark' || intro === 'sniper' ? 1 : 2, edge: (e0 + 2) % 4 }); budget -= ENEMY_COST[intro] * 2; }
  let t = 3.2;
  let k = 0;
  while (budget > 0) {
    // escalate inside the wave: later packs come faster ("crescendo")
    const type = rng.pick(types);
    const cost = ENEMY_COST[type];
    let count = type === 'drifter' ? rng.int(3, 6) : type === 'dart' || type === 'bomber' ? rng.int(2, 4) : type === 'bulwark' || type === 'sniper' ? 1 : rng.int(1, 2);
    count = Math.max(1, Math.min(count, Math.ceil(budget / cost)));
    const edge = rng.int(0, 3);
    spawns.push({ t, type, count, edge });
    budget -= cost * count;
    if (n >= 3 && budget > 0 && rng.chance(0.18 + Math.min(0.3, n * 0.025))) {
      spawns.push({ t: t + 0.15, type, count, edge: (edge + 2) % 4 });
      budget -= cost * count;
    }
    const crescendo = boss ? 1 : 1.25 - Math.min(0.55, (t / span) * 0.6);
    t += rng.range(0.8, 1.9) * (boss ? 2.2 : crescendo) * Math.max(0.45, 1 - n * 0.03);
    if (t > span) t = rng.range(3, span);
    k++;
  }
  spawns.sort((a, b) => a.t - b.t);
  return { boss, spawns, intro };
}
