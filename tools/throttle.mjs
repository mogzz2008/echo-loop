// Weak-laptop stand-in: 1920x1080 with CPU throttled 4x (CDP Emulation.setCPUThrottlingRate), software rendering.
// Reports fps / quality / render scale every 2 s, for a first visit and a return visit (saved perf).
import { chromium } from 'playwright-core';
import { spawn } from 'node:child_process';
import { waitForMemory } from './memguard.mjs';
await waitForMemory(+(process.env.MIN_MEM_MB || 1500));
const RATE = +(process.env.RATE || 4), SECS = +(process.env.SECS || 30);
const PORT = 18790 + Math.floor(Math.random() * 300);
const srv = spawn(process.execPath, ['tools/serve.mjs', '.', String(PORT)], { stdio: 'ignore' });
await new Promise(r => setTimeout(r, 400));
const b = await chromium.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', headless: true, args: process.env.PLAIN ? [] : process.env.SWGL ? ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--in-process-gpu'] : ['--disable-webgl'] });
async function run(label, storage) {
  const ctx = await b.newContext({ viewport: { width: 1920, height: 1080 }, storageState: storage });
  const p = await ctx.newPage(); p.setDefaultTimeout(120000);
  const cdp = await ctx.newCDPSession(p); await cdp.send('Emulation.setCPUThrottlingRate', { rate: RATE });
  const t0 = Date.now();
  await p.goto(`http://localhost:${PORT}/index.html?autoplay`);
  await p.waitForFunction(() => window.__echo && window.__echo.state === 'title');
  const loadMs = Date.now() - t0;
  await p.evaluate(() => { window.__echo.startRun(); window.__echo.game.startWave(7); window.__echo.game.player.inv = 1e9; });
  const s = [], t1 = Date.now();
  while (Date.now() - t1 < SECS * 1000) { await p.waitForTimeout(2000); s.push(await p.evaluate(() => { const R = window.__echo.R; return `${Math.round(window.__echo.fps())}fps q${R.quality.toFixed(2)} s${R.renderScale.toFixed(2)}${R.lowFx ? " lowFx" : ""}${R.post && R.post.on ? " post" : ""}`; })); }
  const saved = await p.evaluate(() => localStorage.getItem('echoloop.v1'));
  const st = await ctx.storageState();
  await ctx.close();
  console.log(`${label} load ${loadMs} ms | ` + s.map((x, i) => `${(i + 1) * 2}s ${x}`).join(' | '));
  return st;
}
try {
  const st = await run(`first visit (CPU x${RATE})`, undefined);
  await run(`return visit (CPU x${RATE})`, st);
} finally { await b.close(); srv.kill(); }
