// Chrome trace of a throttled run: aggregates main-thread time by category and lists long frames.
import { chromium } from 'playwright-core';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
const RATE = +(process.env.RATE || 2), SECS = +(process.env.SECS || 10);
const PORT = 8860 + Math.floor(Math.random() * 30);
const srv = spawn(process.execPath, ['tools/serve.mjs', '.', String(PORT)], { stdio: 'ignore' });
await new Promise(r => setTimeout(r, 400));
const b = await chromium.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', headless: true, args: process.env.SWGL ? ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--in-process-gpu'] : ['--disable-webgl'] });
try {
  const p = await b.newPage({ viewport: { width: 1920, height: 1080 } }); p.setDefaultTimeout(120000);
  const cdp = await p.context().newCDPSession(p);
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: RATE });
  await p.goto(`http://localhost:${PORT}/index.html?autoplay${process.env.HQ ? '&hq' : ''}`);
  await p.waitForFunction(() => window.__echo && window.__echo.state === 'title');
  await p.evaluate((w) => { window.__echo.startRun(); window.__echo.game.startWave(w); window.__echo.game.player.inv = 1e9; }, +(process.env.WAVE || 7));
  await p.waitForTimeout(4000);
  await b.startTracing(p, { categories: ['devtools.timeline', 'disabled-by-default-devtools.timeline', 'blink', 'cc', 'gpu', 'disabled-by-default-devtools.timeline.frame'] });
  const fps = [];
  for (let i = 0; i < SECS; i++) { await p.waitForTimeout(1000); fps.push(await p.evaluate(() => Math.round(window.__echo.fps()))); }
  const buf = await b.stopTracing();
  const ev = JSON.parse(buf.toString()).traceEvents;
  fs.writeFileSync(`/tmp/echo-trace-${RATE}.json`, buf);
  // main thread = thread with most FunctionCall/Paint events
  const threads = {};
  for (const e of ev) if (e.ph === 'X' && e.dur) { const k = e.pid + ':' + e.tid; (threads[k] ||= { name: '', tot: 0, by: {} }); threads[k].tot += e.dur; threads[k].by[e.name] = (threads[k].by[e.name] || 0) + e.dur; }
  const meta = {}; for (const e of ev) if (e.ph === 'M' && e.name === 'thread_name') meta[e.pid + ':' + e.tid] = e.args.name;
  console.log('fps', fps.join(','), JSON.stringify(await p.evaluate(() => { const R = window.__echo.R; return { q: R.quality, s: R.renderScale, w: R.c.width, post: !!(R.post && R.post.on) }; })));
  for (const [k, t] of Object.entries(threads).sort((a, b) => b[1].tot - a[1].tot).slice(0, 4)) {
    console.log('thread', meta[k] || k, (t.tot / 1000).toFixed(0) + 'ms');
    Object.entries(t.by).sort((a, b) => b[1] - a[1]).slice(0, 10).forEach(([n, d]) => console.log('   ', (d / 1000).toFixed(0).padStart(6) + 'ms', n));
  }
} finally { await b.close(); srv.kill(); }
