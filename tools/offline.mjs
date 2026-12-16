// Offline check: unzip the built ZIP, serve it on localhost only, abort every non-local request,
// load the title, start a run, play ~25 s with the autopilot, and report any blocked/external requests or errors.
import { chromium } from 'playwright-core';
import { spawn, execFileSync } from 'node:child_process';
import fs from 'node:fs';
const zip = process.argv[2] || '../echo-loop-dist.zip';
const dir = '/tmp/echo-offline-' + process.pid;
fs.mkdirSync(dir); execFileSync('python3', ['-m', 'zipfile', '-e', zip, dir]);
const root = fs.existsSync(dir + '/index.html') ? dir : dir + '/' + fs.readdirSync(dir)[0];
console.log('index.html at root:', fs.existsSync(root + '/index.html'));
const PORT = 8810 + Math.floor(Math.random() * 30);
const srv = spawn(process.execPath, ['tools/serve.mjs', root, String(PORT)], { stdio: 'ignore' });
await new Promise(r => setTimeout(r, 400));
const b = await chromium.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', headless: true });
const external = [], failed = [], errs = [];
try {
  const ctx = await b.newContext({ viewport: { width: 1280, height: 720 } });
  await ctx.route('**/*', (route) => { const u = route.request().url(); if (u.startsWith(`http://localhost:${PORT}/`) || u.startsWith('data:') || u.startsWith('blob:')) return route.continue(); external.push(u); route.abort('internetdisconnected'); });
  const p = await ctx.newPage(); p.setDefaultTimeout(90000);
  p.on('pageerror', e => errs.push(String(e))); p.on('console', m => m.type() === 'error' && errs.push(m.text()));
  p.on('requestfailed', r => failed.push(r.url() + ' ' + (r.failure() && r.failure().errorText)));
  const t0 = Date.now();
  await p.goto(`http://localhost:${PORT}/index.html?autoplay`);
  await p.waitForFunction(() => window.__echo && window.__echo.state === 'title');
  const titleMs = Date.now() - t0;
  const titleVisible = await p.evaluate(() => !!document.querySelector('#title.show, .screen.show'));
  await p.evaluate(() => window.__echo.startRun());
  await p.waitForTimeout(25000);
  const st = await p.evaluate(() => ({ state: window.__echo.state, wave: window.__echo.game && window.__echo.game.wave, phase: window.__echo.game && window.__echo.game.phase }));
  await p.keyboard.press('Escape');
  await p.screenshot({ path: 'shots/offline.png' });
  console.log(JSON.stringify({ titleMs, titleVisible, st, external, failed, errs }));
} finally { await b.close(); srv.kill(); }
