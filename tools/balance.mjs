import { Game } from '../src/sim.js';
import { runBot } from '../src/bot.js';
const core = process.argv[2] || 'pulse';
const res = [];
for (let s = 1; s <= 12; s++) {
  const t = Date.now();
  const g = runBot(Game, { seed: s * 7919, core }, 600);
  const sm = g.summary();
  res.push(sm.wave);
  console.log(`seed ${s} ${g.phase} wave ${sm.wave} kills ${sm.kills} score ${sm.score} echoShare ${sm.echoShare}% lost ${sm.echoesLost} ups ${Object.keys(sm.levels).join(',')} ${Date.now() - t}ms`);
}
console.log(core, 'mean wave', (res.reduce((a, b) => a + b, 0) / res.length).toFixed(2));
