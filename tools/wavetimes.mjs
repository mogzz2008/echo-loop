import { Game } from '../src/sim.js';
import { botInput, botChoose } from '../src/bot.js';
for (const seed of [6*7919, 10*7919, 1*7919]) {
  const g = new Game({ seed, core: process.argv[2] || 'pulse' });
  let last = 0, w = 1, out = [];
  for (let i = 0; i < 900 * 60; i++) {
    if (g.phase === 'upgrade') g.choose(botChoose(g));
    if (g.phase === 'dead' || g.phase === 'victory') break;
    g.update(1 / 60, botInput(g));
    g.events.length = 0;
    if (g.wave !== w) { out.push(`w${w}:${((i - last) / 60).toFixed(0)}s hp${g.player.hp}`); w = g.wave; last = i; }
  }
  const b = g.boss;
  console.log(seed, g.phase, out.join(' '), 'now w', g.wave, 'boss', b && `${b.type} hp ${b.hp.toFixed(0)}/${b.maxHp.toFixed(0)} orbs ${b.orbsAlive}`, 'enemies', g.enemies.length, 'queue', g.queue.length);
}
