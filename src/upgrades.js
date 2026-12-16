// Upgrade and core (starting loadout) definitions. Pure data + pure functions.

export const CORES = [
  {
    id: 'pulse', name: 'PULSE', color: '#4ff6ff', unlock: null,
    blurb: 'Balanced rapid-fire core. Steady and forgiving.',
    stats: { fireRate: 6.5, dmg: 1, shots: 1, spread: 0.08, pierce: 0, bulletSpeed: 900, range: 0.85, bulletSize: 5 },
  },
  {
    id: 'scatter', name: 'SCATTER', color: '#ffb547', unlock: { wave: 5, text: 'Reach wave 5' },
    blurb: 'Five-pellet burst. Brutal up close, weak at range.',
    stats: { fireRate: 2.6, dmg: 0.9, shots: 5, spread: 0.55, pierce: 0, bulletSpeed: 820, range: 0.5, bulletSize: 4 },
  },
  {
    id: 'lance', name: 'LANCE', color: '#c48bff', unlock: { wave: 8, text: 'Reach wave 8' },
    blurb: 'Slow piercing rail. Starts with a tether beam.',
    stats: { fireRate: 2.2, dmg: 3.2, shots: 1, spread: 0, pierce: 3, bulletSpeed: 1500, range: 0.9, bulletSize: 6, tether: 1 },
  },
];

export function baseStats(coreId = 'pulse') {
  const core = CORES.find(c => c.id === coreId) || CORES[0];
  return {
    fireRate: 6, dmg: 1, shots: 1, spread: 0.08, pierce: 0, bulletSpeed: 900, range: 0.85, bulletSize: 5,
    bounce: 0, tether: 0, chain: 0, resonance: 0, maxEchoes: 3, echoPower: 0.6, echoFireMult: 1,
    dashTrail: 0, magnet: 90, maxHp: 6, nova: 0, homing: 0, timeBrake: 0, moveSpeed: 330, crit: 0.05,
    bloodloop: 0, synchrony: 0, martyr: 0, aegis: 0, decoy: 0, quickRewind: 0,
    ...core.stats,
  };
}

// Each upgrade: id, name, tag, rarity, max stacks, icon (glyph key for the renderer), text(level) and apply(stats).
export const UPGRADES = [
  { id: 'rapid', name: 'Overclock', tag: 'gun', rarity: 'common', max: 5, icon: 'rapid',
    text: () => '+22% fire rate', apply: s => { s.fireRate *= 1.22; } },
  { id: 'heavy', name: 'Heavy Rounds', tag: 'gun', rarity: 'common', max: 5, icon: 'heavy',
    text: () => '+30% damage, bigger bullets', apply: s => { s.dmg *= 1.3; s.bulletSize += 1; } },
  { id: 'twin', name: 'Split Barrel', tag: 'gun', rarity: 'rare', max: 3, icon: 'twin',
    text: () => '+1 projectile per shot', apply: s => { s.shots += 1; s.spread = Math.max(s.spread, 0.14) + 0.06; s.dmg *= 0.9; } },
  { id: 'pierce', name: 'Phase Tips', tag: 'gun', rarity: 'common', max: 4, icon: 'pierce',
    text: () => 'Bullets pierce +1 enemy', apply: s => { s.pierce += 1; } },
  { id: 'velocity', name: 'Rail Coils', tag: 'gun', rarity: 'common', max: 3, icon: 'velocity',
    text: () => '+25% bullet speed and range', apply: s => { s.bulletSpeed *= 1.25; s.range *= 1.15; } },
  { id: 'bounce', name: 'Ricochet', tag: 'gun', rarity: 'rare', max: 3, icon: 'bounce',
    text: () => 'Bullets bounce off walls +1', apply: s => { s.bounce += 1; s.range *= 1.2; } },
  { id: 'homing', name: 'Seeker Logic', tag: 'gun', rarity: 'rare', max: 3, icon: 'homing',
    text: () => 'Bullets curve toward enemies', apply: s => { s.homing += 1; } },
  { id: 'crit', name: 'Fault Lines', tag: 'gun', rarity: 'common', max: 4, icon: 'crit',
    text: () => '+10% critical hit chance (x2.5)', apply: s => { s.crit += 0.1; } },

  { id: 'tether', name: 'Tether Beam', tag: 'echo', rarity: 'epic', max: 3, icon: 'tether',
    text: l => l === 0 ? 'A burning beam links you to each echo' : 'Tether beams +60% damage, thicker', apply: s => { s.tether += 1; } },
  { id: 'chain', name: 'Echo Chain', tag: 'echo', rarity: 'rare', max: 2, icon: 'chain', requires: s => s.tether > 0,
    text: () => 'Echoes also beam to each other', apply: s => { s.chain += 1; } },
  { id: 'resonance', name: 'Resonance', tag: 'echo', rarity: 'epic', max: 2, icon: 'resonance',
    text: l => l === 0 ? 'Your shots that pass through an echo split in 3' : 'Resonant splits become 5', apply: s => { s.resonance += 1; } },
  { id: 'persist', name: 'Long Memory', tag: 'echo', rarity: 'rare', max: 3, icon: 'persist',
    text: () => '+1 echo slot (more echoes at once)', apply: s => { s.maxEchoes += 1; } },
  { id: 'echopower', name: 'Vivid Echoes', tag: 'echo', rarity: 'common', max: 4, icon: 'echopower',
    text: () => 'Echo shots +35% damage, +20% fire rate', apply: s => { s.echoPower *= 1.35; s.echoFireMult *= 1.2; } },
  { id: 'nova', name: 'Loop Nova', tag: 'echo', rarity: 'rare', max: 3, icon: 'nova',
    text: l => l === 0 ? 'You and every echo pulse a shockwave every 5s' : 'Nova pulses faster and harder', apply: s => { s.nova += 1; } },
  { id: 'overclock', name: 'Overclock', tag: 'echo', rarity: 'common', max: 3, icon: 'echopower',
    text: () => 'Echoes fire 20% faster', apply: s => { s.echoFireMult *= 1.2; } },
  { id: 'bloodloop', name: 'Blood Loop', tag: 'body', rarity: 'rare', max: 1, icon: 'vital',
    text: () => 'A 30-kill chain restores 1 heart (once per wave)', apply: s => { s.bloodloop = 1; } },
  { id: 'synchrony', name: 'Synchrony', tag: 'echo', rarity: 'rare', max: 2, icon: 'synchrony',
    text: () => 'Fly close to an echo: you both hit +40% harder', apply: s => { s.synchrony += 1; } },
  { id: 'aegis', name: 'Echo Aegis', tag: 'echo', rarity: 'epic', max: 2, icon: 'aegis',
    text: l => l === 0 ? 'Echoes absorb enemy bullets' : 'Absorbed bullets fire back, 2.6x faster', apply: s => { s.aegis += 1; } },
  { id: 'martyr', name: 'Last Words', tag: 'echo', rarity: 'common', max: 2, icon: 'martyr',
    text: () => 'An erased echo detonates in a huge blast', apply: s => { s.martyr += 1; } },
  { id: 'decoy', name: 'Decoy Loop', tag: 'echo', rarity: 'rare', max: 1, icon: 'decoy',
    text: () => 'Drifters chase whichever is closer: you or an echo', apply: s => { s.decoy += 1; } },

  { id: 'quickrewind', name: 'Paradox Engine', tag: 'body', rarity: 'rare', max: 2, icon: 'quickrewind',
    text: () => 'Rewind recharges 30% faster and leaves a bigger blast', apply: s => { s.quickRewind += 1; } },
  { id: 'vital', name: 'Vital Core', tag: 'body', rarity: 'common', max: 3, icon: 'vital',
    text: () => '+1 max heart and heal 1', apply: s => { s.maxHp += 1; } , heal: 1 },
  { id: 'magnet', name: 'Shard Magnet', tag: 'body', rarity: 'common', max: 3, icon: 'magnet',
    text: () => '+60% pickup radius', apply: s => { s.magnet *= 1.6; } },
  { id: 'speed', name: 'Thrusters', tag: 'body', rarity: 'common', max: 3, icon: 'speed',
    text: () => '+12% move speed', apply: s => { s.moveSpeed *= 1.12; } },
  { id: 'dashtrail', name: 'Afterburn Dash', tag: 'body', rarity: 'rare', max: 2, icon: 'dashtrail',
    text: () => 'Dashing leaves a burning trail', apply: s => { s.dashTrail += 1; } },
  { id: 'brake', name: 'Time Brake', tag: 'body', rarity: 'rare', max: 2, icon: 'brake',
    text: () => 'When hit: slow time and blast enemies away', apply: s => { s.timeBrake += 1; } },
];

const RARITY_WEIGHT = { common: 10, rare: 5.5, epic: 2.6 };

export function upgradeById(id) { return UPGRADES.find(u => u.id === id); }

// Offer `n` distinct upgrades the player can still take. Guarantees at least one echo-tagged card
// in the first offers so the core mechanic is discovered early.
export function rollOffer(rng, stats, levels, n = 3, wave = 1) {
  const pool = UPGRADES.filter(u => (levels[u.id] || 0) < u.max && (!u.requires || u.requires(stats)));
  const picks = [];
  const weights = pool.map(u => RARITY_WEIGHT[u.rarity] * (u.tag === 'echo' && wave <= 3 ? 1.6 : 1));
  while (picks.length < n && pool.length) {
    let total = weights.reduce((a, b) => a + b, 0);
    let r = rng.next() * total, i = 0;
    for (; i < pool.length; i++) { r -= weights[i]; if (r <= 0) break; }
    i = Math.min(i, pool.length - 1);
    picks.push(pool[i]);
    pool.splice(i, 1); weights.splice(i, 1);
  }
  if (wave <= 2 && !picks.some(p => p.tag === 'echo')) {
    const echoOpts = UPGRADES.filter(u => u.tag === 'echo' && (levels[u.id] || 0) < u.max && (!u.requires || u.requires(stats)) && !picks.includes(u));
    if (echoOpts.length && picks.length) picks[picks.length - 1] = echoOpts[Math.floor(rng.next() * echoOpts.length)];
  }
  return picks.map(u => u.id);
}

export function applyUpgrade(stats, levels, id) {
  const u = upgradeById(id);
  if (!u) throw new Error('unknown upgrade ' + id);
  if ((levels[id] || 0) >= u.max) return false;
  u.apply(stats);
  levels[id] = (levels[id] || 0) + 1;
  return true;
}
