// Auto-quality convergence at 1920x1080 on software rendering: samples fps/scale/quality every 2 s for 30 s.
import { chromium } from 'playwright-core';
import { spawn } from 'node:child_process';
import { waitForMemory } from './memguard.mjs';
await waitForMemory(+(process.env.MIN_MEM_MB || 2500));
const PORT = 8770 + Math.floor(Math.random() * 30);
const srv = spawn(process.execPath, ['tools/serve.mjs', '.', String(PORT)], { stdio: 'ignore' });
await new Promise(r => setTimeout(r, 400));
const b = await chromium.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', headless: true, args: process.env.SWGL ? ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] : ['--disable-webgl'] });
try {
  const p = await b.newPage({ viewport: { width: 1920, height: 1080 } }); p.setDefaultTimeout(90000);
  await p.goto(`http://localhost:${PORT}/index.html?autoplay`);
  await p.waitForFunction(() => window.__echo && window.__echo.state === 'title');
  await p.evaluate(() => { window.__echo.startRun(); window.__echo.game.startWave(7); window.__echo.game.player.inv = 1e9; });
  const t0 = Date.now(), samples = [];
  while (Date.now() - t0 < 30000) { await p.waitForTimeout(2000); samples.push(await p.evaluate(() => { const R = window.__echo.R; return `${Math.round(window.__echo.fps())}fps q${R.quality.toFixed(2)} s${R.renderScale.toFixed(2)} ${R.c.width}x${R.c.height}`; })); }
  console.log(samples.map((s, i) => `${(i + 1) * 2}s ${s}`).join('\n'));
} finally { await b.close(); srv.kill(); }
