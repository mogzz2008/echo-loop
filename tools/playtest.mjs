// Simulated playtest: several human-like play styles; logs where runs die and what hits the player.
import { Game, DT } from '../src/sim.js';
import { botInput, botChoose } from '../src/bot.js';
const STYLES = {
  novice:     { skill: 0.35, react: 14, noDash: true, noRewind: true },
  novAssist:  { skill: 0.35, react: 14, noDash: true, noRewind: true, assist: true },
  cautious:   { skill: 0.6, react: 9, noRewind: true },
  aggressive: { skill: 0.8, react: 6, chase: 170 },
  gamepad:    { skill: 0.7, react: 7, aim8: true },
  expert:     { skill: 1, react: 3 },
  expertNoSwap: { skill: 1, react: 3, noSwap: true },
};
const N = +(process.argv[2] || 12), only = process.argv[3];
function cause(g) {
  const p = g.player; let best = 'other', bd = 1e9;
  for (const b of g.ebullets) { const d = Math.hypot(b.x - p.x, b.y - p.y); if (d < 50 && d < bd) { bd = d; best = 'bullet:' + (g.boss ? g.boss.type : 'enemy'); } }
  for (const e of g.enemies) { const d = Math.hypot(e.x - p.x, e.y - p.y) - e.r; if (d < 40 && d < bd) { bd = d; best = e.type; } }
  if (g.beams.some(b => b.state === 1)) best = bd > 30 ? 'beam' : best;
  return best;
}
for (const [name, st] of Object.entries(STYLES)) {
  if (only && only !== name) continue;
  const deaths = {}, hits = {}, causes = {}; let wins = 0, sumWave = 0, t20 = 0;
  for (let s = 1; s <= N; s++) {
    const g = new Game({ seed: s * 7919 + 3, assist: !!st.assist }); let held = null, k = 0;
    for (let i = 0; i < 60 * 900; i++) {
      if (g.phase === 'upgrade') g.choose(botChoose(g));
      if (g.phase === 'dead' || g.phase === 'victory') break;
      if (!held || k++ % st.react === 0) {
        held = botInput(g, st.skill);
        if (st.noDash) held.dash = false;
        if (st.noSwap) held.swap = false;
        if (st.noRewind) { held.rewind = false; held.swap = false; }
        if (st.aim8) { const p = g.player, a = Math.round(Math.atan2(held.ay - p.y, held.ax - p.x) / (Math.PI / 4)) * Math.PI / 4; held.ax = p.x + Math.cos(a) * 300; held.ay = p.y + Math.sin(a) * 300; }
        if (st.chase && g.enemies.length) { const p = g.player, e = g.enemies[0], d = Math.hypot(e.x - p.x, e.y - p.y); if (d > st.chase) { held.mx = (held.mx + (e.x - p.x) / d) / 2; held.my = (held.my + (e.y - p.y) / d) / 2; } }
      } else { held.dash = false; held.rewind = false; held.swap = false; }
      const hp = g.player.hp;
      g.update(DT, held);
      if (g.player.hp < hp) { hits[g.wave] = (hits[g.wave] || 0) + 1; const c = cause(g); causes[c] = (causes[c] || 0) + 1; }
      if (i === 60 * 21 && g.wave >= 1 && g.phase !== 'dead') t20++;
      g.events.length = 0;
    }
    if (g.phase === 'victory') wins++; else deaths[g.wave] = (deaths[g.wave] || 0) + 1;
    sumWave += g.wave;
  }
  console.log(`${name.padEnd(10)} wins ${wins}/${N}  avgWave ${(sumWave / N).toFixed(1)}  alive@20s ${t20}/${N}  deaths ${JSON.stringify(deaths)}`);
  console.log(`           hits/wave ${JSON.stringify(hits)}  causes ${JSON.stringify(Object.fromEntries(Object.entries(causes).sort((a, b) => b[1] - a[1])))}`);
}
