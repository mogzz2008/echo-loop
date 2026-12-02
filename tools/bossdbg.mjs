import { Game } from '../src/sim.js';
import { botInput, botChoose } from '../src/bot.js';
const g = new Game({ seed: 7919 });
let i = 0;
const dmg = {};
for (; i < 400 * 60; i++) {
  if (g.phase === 'upgrade') g.choose(botChoose(g));
  if (g.wave > 5) break;
  g.update(1 / 60, botInput(g));
  for (const ev of g.events) if (ev.type === 'hit' || ev.type === 'block') { const k = ev.type + ':' + (ev.kind || ''); dmg[k] = (dmg[k] || 0) + 1; }
  g.events.length = 0;
  if (g.wave === 5 && i % 600 === 0 && g.boss) console.log((g.waveT).toFixed(0), 'hp', g.boss.hp.toFixed(0), 'orbs', g.boss.orbsAlive, 'shielded', g.boss.shielded, 'enemies', g.enemies.length, 'bullets', g.bullets.length);
}
console.log(dmg, g.stats.fireRate, g.stats.dmg);
