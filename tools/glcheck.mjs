// Quick WebGL post-FX correctness check (SwiftShader): post active, no GL/console errors, screenshot.
import { chromium } from 'playwright-core';
import { spawn } from 'node:child_process';
import { waitForMemory } from './memguard.mjs';
await waitForMemory(+(process.env.MIN_MEM_MB || 2500));
const PORT = 8650 + Math.floor(Math.random() * 40);
const srv = spawn(process.execPath, ['tools/serve.mjs', '.', String(PORT)], { stdio: 'ignore' });
await new Promise(r => setTimeout(r, 400));
const b = await chromium.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', headless: true, args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
try {
  const p = await b.newPage({ viewport: { width: 1024, height: 640 } });
  const errs = []; p.on('pageerror', e => errs.push(String(e))); p.on('console', m => m.type() === 'error' && errs.push(m.text()));
  await p.goto(`http://localhost:${PORT}/index.html?autoplay&hq`);
  await p.waitForFunction(() => window.__echo && window.__echo.state === 'title');
  await p.evaluate(() => window.__echo.startRun());
  await p.waitForTimeout(5000);
  const r = await p.evaluate(() => ({ post: !!(window.__echo.R.post && window.__echo.R.post.on), glErr: window.__echo.R.post ? window.__echo.R.post.gl.getError() : -1, fps: Math.round(window.__echo.fps()) }));
  await p.screenshot({ path: 'shots/v3-gl.png' });
  await p.evaluate(() => { localStorage.setItem('echoloop.v1', JSON.stringify({ ...JSON.parse(localStorage.getItem('echoloop.v1') || '{}'), feats: { first: 1, warden: 1, choir: 1, thief: 1 } })); });
  await p.goto(`http://localhost:${PORT}/index.html?nogl`);
  await p.waitForFunction(() => window.__echo && window.__echo.state === 'title');
  await p.click('#openFeats'); await p.waitForTimeout(400);
  await p.screenshot({ path: 'shots/v3-feats.png' });
  console.log(JSON.stringify({ ...r, errs }));
} finally { await b.close(); srv.kill(); }
