// CPU profile of a throttled 1080p run (software rendering). Prints top self-time functions.
import { chromium } from 'playwright-core';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
const RATE = +(process.env.RATE || 2), SECS = +(process.env.SECS || 15);
const PORT = 8830 + Math.floor(Math.random() * 30);
const srv = spawn(process.execPath, ['tools/serve.mjs', '.', String(PORT)], { stdio: 'ignore' });
await new Promise(r => setTimeout(r, 400));
const b = await chromium.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', headless: true, args: ['--disable-webgl'] });
try {
  const p = await b.newPage({ viewport: { width: 1920, height: 1080 } }); p.setDefaultTimeout(120000);
  const cdp = await p.context().newCDPSession(p);
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: RATE });
  await p.goto(`http://localhost:${PORT}/index.html?autoplay${process.env.HQ ? '&hq' : ''}`);
  await p.waitForFunction(() => window.__echo && window.__echo.state === 'title');
  await p.evaluate(() => { window.__echo.startRun(); window.__echo.game.startWave(7); window.__echo.game.player.inv = 1e9; });
  await p.waitForTimeout(3000);
  await cdp.send('Profiler.enable'); await cdp.send('Profiler.setSamplingInterval', { interval: 200 }); await cdp.send('Profiler.start');
  const fps = [];
  for (let i = 0; i < SECS; i++) { await p.waitForTimeout(1000); fps.push(await p.evaluate(() => Math.round(window.__echo.fps()))); }
  const { profile } = await cdp.send('Profiler.stop');
  fs.writeFileSync(`/tmp/echo-prof-${RATE}.cpuprofile`, JSON.stringify(profile));
  const byId = new Map(profile.nodes.map(n => [n.id, n]));
  const total = profile.samples.length;
  const self = new Map();
  for (const s of profile.samples) { const n = byId.get(s); const cf = n.callFrame; const key = `${cf.functionName || '(anon)'} ${(cf.url || '').split('/').pop()}:${cf.lineNumber + 1}`; self.set(key, (self.get(key) || 0) + 1); }
  console.log('fps', fps.join(','), 'state', JSON.stringify(await p.evaluate(() => { const R = window.__echo.R; return { q: R.quality, s: R.renderScale, w: R.c.width }; })));
  [...self.entries()].sort((a, b) => b[1] - a[1]).slice(0, 30).forEach(([k, v]) => console.log((100 * v / total).toFixed(1).padStart(5) + '%', k));
} finally { await b.close(); srv.kill(); }
