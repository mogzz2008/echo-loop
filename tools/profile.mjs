// Per-section frame cost at 1080p in headless Chrome (software raster: upper bound vs real GPUs),
// plus the auto-quality governor's steady state without ?hq.
import { chromium } from 'playwright-core';
import { spawn } from 'node:child_process';
import { waitForMemory } from './memguard.mjs';
await waitForMemory(+(process.env.MIN_MEM_MB || 3000));
const PORT = 8600 + Math.floor(Math.random() * 40);
const srv = spawn(process.execPath, ['tools/serve.mjs', '.', String(PORT)], { stdio: 'ignore' });
await new Promise(r => setTimeout(r, 400));
const GL = process.env.SWGL ? ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] : [];
const b = await chromium.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', headless: true, args: GL });
const med = a => { const s = [...a].sort((x, y) => x - y); return +s[s.length >> 1].toFixed(2); };
const out = {};
try {
  for (const q of (process.argv[2] || '&hq,').split(',')) {
    const p = await b.newPage({ viewport: { width: 1920, height: 1080 } });
    const errs = []; p.on('pageerror', e => errs.push(String(e)));
    await p.goto(`http://localhost:${PORT}/index.html?autoplay${q}`);
    await p.waitForFunction(() => window.__echo && window.__echo.state === 'title');
    await p.evaluate(() => { window.__echo.startRun(); const g = window.__echo.game; g.startWave(7); });
    if (q.includes('low')) await p.evaluate(() => { window.__echo.R.quality = 0.5; window.__echo.R.setRenderScale(0.6); });
    if (q.includes('nopost')) await p.evaluate(() => { window.__echo.R.quality = 0.4; });
    await p.waitForTimeout(q.includes('hq') ? 4000 : 20000);
    const r = await p.evaluate(() => new Promise(res => { const R = window.__echo.R; R.prof = null; R.profOn = true;
      const gaps = []; let last = performance.now();
      const loop = (t) => { gaps.push(t - last); last = t; if (gaps.length < 150) requestAnimationFrame(loop); else { R.profOn = false; res({ prof: R.prof, gaps, quality: R.quality, renderScale: R.renderScale, buf: R.c.width + 'x' + R.c.height, post: !!(R.post && R.post.on), enemies: window.__echo.game.enemies.length }); } };
      requestAnimationFrame(loop); }));
    const sec = Object.fromEntries(Object.entries(r.prof).map(([k, v]) => [k, med(v)]));
    const total = Object.values(sec).reduce((a, c) => a + c, 0);
    out[q || 'default(governor)'] = { sectionsMs: sec, totalMs: +total.toFixed(2), frameIntervalMedianMs: med(r.gaps), quality: r.quality, renderScale: r.renderScale, buf: r.buf, post: r.post, enemies: r.enemies, errs };
    await p.screenshot({ path: `shots/v4-1080${q.replace(/&/g, '-')}.png` });
    await p.close();
  }
} finally { await b.close(); srv.kill(); }
console.log(JSON.stringify(out, null, 1));
