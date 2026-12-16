// Frame-time breakdown probe: 1920x1080, CPU throttle RATE, reports fps + ms per section (bg/world/fx/bloom/hud/post/raster).
import { chromium } from 'playwright-core';
import { spawn } from 'node:child_process';
const RATE = +(process.env.RATE || 2), SECS = +(process.env.SECS || 20);
const PORT = 19190 + Math.floor(Math.random() * 300);
const srv = spawn(process.execPath, ['tools/serve.mjs', '.', String(PORT)], { stdio: 'ignore' });
await new Promise(r => setTimeout(r, 400));
const b = await chromium.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', headless: true, args: process.env.PLAIN ? [] : process.env.SWGL ? ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--in-process-gpu'] : ['--disable-webgl'] });
try {
  const p = await b.newPage({ viewport: { width: 1920, height: 1080 } }); p.setDefaultTimeout(120000);
  const cdp = await p.context().newCDPSession(p);
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: RATE });
  await p.goto(`http://localhost:${PORT}/index.html?autoplay${process.env.Q || ''}`);
  await p.waitForFunction(() => window.__echo && window.__echo.state === 'title');
  await p.evaluate(() => { window.__echo.startRun(); window.__echo.game.startWave(7); window.__echo.game.player.inv = 1e9; window.__echo.R.profOn = true; });
  if (process.env.NOPOST) await p.evaluate(() => { const R = window.__echo.R; if (R.post) { R.post.setVisible(false); R.post.on = false; } R.noPost = true; });
  if (process.env.SYNC) await p.evaluate((m) => { const P = window.__echo.R.post; if (P) { P.sync = true; if (m === 'noup') P.noUp = true; if (m === 'sub') P.subUp = true; } }, process.env.SYNC);
  if (process.env.LOCK) await p.evaluate((l) => { const [q, s] = l.split(',').map(Number); const R = window.__echo.R; R.quality = q; R.setRenderScale(s); }, process.env.LOCK);
  const avg = a => a.length ? (a.reduce((x, y) => x + y, 0) / a.length).toFixed(1) : '-';
  for (let i = 0; i < SECS; i += 2) {
    await p.waitForTimeout(2000);
    const r = await p.evaluate(() => { const R = window.__echo.R, pr = R.prof; const o = { fps: Math.round(window.__echo.fps()), q: R.quality, s: +R.renderScale.toFixed(2), w: R.c.width, post: !!(R.post && R.post.on), low: !!R.lowFx, pn: R.pn, up: R.post && R.post.upMs ? R.post.upMs.toFixed(1) : '-', fxg: R.post && R.post.fxMs ? R.post.fxMs.toFixed(1) : '-', pr: {} }; for (const k in pr) { o.pr[k] = pr[k].slice(); pr[k].length = 0; } return o; });
    console.log(`${i + 2}s ${r.fps}fps q${r.q} s${r.s} w${r.w} post${r.post ? 1 : 0}${r.low ? " lowFx" : ""} up${r.up} fxg${r.fxg} P${r.pn} | ` + Object.entries(r.pr).map(([k, v]) => `${k} ${avg(v)}`).join(' '));
  }
} finally { await b.close(); srv.kill(); }
