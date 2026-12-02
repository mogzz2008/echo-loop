import { Game } from '../src/sim.js';
import { runBot } from '../src/bot.js';
for (const skill of [1, 0.6, 0.35]) {
  const waves = [];
  let wins = 0;
  for (let s = 1; s <= 10; s++) { const g = runBot(Game, { seed: s * 31, skill, core: process.argv[2] || 'pulse' }, 900); waves.push(g.wave); if (g.phase === 'victory') wins++; }
  console.log('skill', skill, 'waves', waves.join(','), 'wins', wins);
}
