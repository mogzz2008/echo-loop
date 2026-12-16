// Frame-cost ladder at 1920x1080 on software rendering (no GPU): measures each auto-quality step,
// 2D path and WebGL (SwiftShader) path, with per-section medians. Proves where the governor lands under 16.7 ms.
import { chromium } from 'playwright-core';
import { spawn } from 'node:child_process';
import { waitForMemory } from './memguard.mjs';
await waitForMemory(+(process.env.MIN_MEM_MB || 2500));
const PORT = 8740 + Math.floor(Math.random() * 30);
const srv = spawn(process.execPath, ['tools/serve.mjs', '.', String(PORT)], { stdio: 'ignore' });
await new Promise(r => setTimeout(r, 400));
const GL = process.env.SWGL ? ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] : ['--disable-webgl'];
const b = await chromium.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', headless: true, args: GL });
const med = a => { const s = [...a].sort((x, y) => x - y); return s[s.length >> 1]; };
const rows = [];
try {
  const p = await b.newPage({ viewport: { width: 1920, height: 1080 } }); p.setDefaultTimeout(90000);
  const errs = []; p.on('pageerror', e => errs.push(String(e)));
  await p.goto(`http://localhost:${PORT}/index.html?autoplay&hq`);
  await p.waitForFunction(() => window.__echo && window.__echo.state === 'title');
  await p.evaluate(() => { window.__echo.startRun(); window.__echo.game.startWave(7); });
  await p.waitForTimeout(5000);
  for (const [q, sc] of [[1, 1], [0.85, 1], [0.7, 1], [0.55, 1], [0.55, 0.9], [0.55, 0.8], [0.55, 0.7], [0.55, 0.6], [0.4, 0.6]]) {
    const r = await p.evaluate(([q, sc]) => new Promise(res => { const R = window.__echo.R, g = window.__echo.game; R.quality = q; R.setRenderScale(sc); g.player.inv = 99;
      setTimeout(() => { R.prof = null; R.profOn = true; setTimeout(() => { R.profOn = false; res({ prof: R.prof, buf: R.c.width + 'x' + R.c.height, post: !!(R.post && R.post.on), n: g.enemies.length + g.ebullets.length + g.bullets.length }); }, 2500); }, 500); }), [q, sc]);
    const sec = Object.fromEntries(Object.entries(r.prof).map(([k, v]) => [k, +med(v).toFixed(2)]));
    const total = +Object.values(sec).reduce((a, c) => a + c, 0).toFixed(2);
    rows.push({ quality: q, scale: sc, buf: r.buf, fx: r.post ? 'WebGL' : '2D', entities: r.n, totalMs: total, fits60: total <= 16.7, ...sec });
  }
  console.log(JSON.stringify({ rows, errs }));
} finally { await b.close(); srv.kill(); }
