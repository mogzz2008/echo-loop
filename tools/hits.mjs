import { Game } from '../src/sim.js';
import { botInput, botChoose } from '../src/bot.js';
const skill = +(process.argv[2] || 0.35);
const hitsBy = {}, killsBy = {};
for (let s = 1; s <= 10; s++) {
  const g = new Game({ seed: s * 31 });
  for (let i = 0; i < 900 * 60; i++) {
    if (g.phase === 'upgrade') { g.choose(botChoose(g)); }
    if (g.phase === 'dead' || g.phase === 'victory') break;
    g.update(1 / 60, botInput(g, skill));
    for (const ev of g.events) if (ev.type === 'hurt') hitsBy[g.wave] = (hitsBy[g.wave] || 0) + 1;
    g.events.length = 0;
  }
}
console.log('hits per wave (10 runs)', hitsBy);
