// Autopilot used by the title-screen attract mode and by the headless balance tests.
import { W, H } from './sim.js';

export function botInput(g, skill = 1) {
  const p = g.player;
  let tgt = null, bd = Infinity;
  for (const e of g.enemies) {
    if (e.spawnT > 0) continue;
    let d = ((e.x - p.x) ** 2 + (e.y - p.y) ** 2) * (e.type === 'wraith' ? 0.5 : 1);
    if (e.boss) d *= e.shielded ? 4 : 0.08;
    if (e.type === 'orb') d *= 0.35;
    if (d < bd) { bd = d; tgt = e; }
  }
  let ax = W / 2, ay = H / 2;
  if (tgt) {
    const d = Math.sqrt(bd), lead = d / g.stats.bulletSpeed;
    ax = tgt.x + tgt.vx * lead * skill; ay = tgt.y + tgt.vy * lead * skill;
    if (skill < 1) { // sloppy human-ish aim: wobble around the target
      const err = (1 - skill) * 0.5 * Math.sin(g.time * 3.1 + p.x * 0.01), a = Math.atan2(ay - p.y, ax - p.x) + err, d = Math.sqrt(bd);
      ax = p.x + Math.cos(a) * d; ay = p.y + Math.sin(a) * d;
    }
  }
  // steering: flee enemies and bullets, orbit the arena centre
  let mx = 0, my = 0, danger = 0;
  for (const e of g.enemies) {
    const dx = p.x - e.x, dy = p.y - e.y, d2 = dx * dx + dy * dy + 1;
    const rr = (e.r + 120) ** 2;
    if (d2 < rr * 4 * skill) { const w = rr / d2; mx += dx * w / 60; my += dy * w / 60; }
  }
  for (const b of g.ebullets) {
    const dx = p.x - b.x, dy = p.y - b.y, d2 = dx * dx + dy * dy + 1;
    if (d2 < 140 * 140) {
      // dodge perpendicular to bullet velocity
      const vl = Math.hypot(b.vx, b.vy) || 1;
      const side = Math.sign(dx * -b.vy / vl + dy * b.vx / vl) || 1;
      mx += -b.vy / vl * side * 3000 / d2 * 40 * skill; my += b.vx / vl * side * 3000 / d2 * 40 * skill;
      if (d2 < 45 * 45) danger++;
    }
  }
  const cx = W / 2 - p.x, cy = H / 2 - p.y;
  mx += cx / 500 + (-cy / 900); my += cy / 500 + (cx / 900);
  const l = Math.hypot(mx, my) || 1;
  mx /= l; my /= l;
  const dash = skill > 0.5 && (danger > 0 || bd < 40 * 40) && p.dashCd <= 0;
  return { mx, my, ax, ay, fire: true, dash };
}

// Prefer echo synergies, then damage.
const PREF = ['tether', 'resonance', 'heavy', 'rapid', 'twin', 'persist', 'echopower', 'nova', 'chain', 'vital', 'pierce', 'homing'];
export function botChoose(g) {
  let best = 0, bs = 99;
  g.offer.forEach((id, i) => { const s = PREF.indexOf(id); const v = s < 0 ? 50 : s; if (v < bs) { bs = v; best = i; } });
  if (g.player.hp <= 2) g.mend();
  return best;
}

export function runBot(GameCls, opts = {}, maxSeconds = 600) {
  const g = new GameCls(opts);
  const dt = 1 / 60;
  for (let i = 0; i < maxSeconds * 60; i++) {
    if (g.phase === 'upgrade') g.choose(botChoose(g));
    if (g.phase === 'dead' || g.phase === 'victory') break;
    g.update(dt, botInput(g, opts.skill ?? 1));
    g.events.length = 0;
  }
  return g;
}
