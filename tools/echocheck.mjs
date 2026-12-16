// Visual check of the Phase Swap charge meter and Echo Combo callout.
import { chromium } from 'playwright-core';
import { spawn } from 'node:child_process';
import { waitForMemory } from './memguard.mjs';
await waitForMemory(+(process.env.MIN_MEM_MB || 2500));
const PORT = 8730 + Math.floor(Math.random() * 30);
const srv = spawn(process.execPath, ['tools/serve.mjs', '.', String(PORT)], { stdio: 'ignore' });
await new Promise(r => setTimeout(r, 400));
const b = await chromium.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', headless: true });
try {
  const p = await b.newPage({ viewport: { width: 1280, height: 720 } }); p.setDefaultTimeout(90000);
  const errs = []; p.on('pageerror', e => errs.push(String(e)));
  await p.goto(`http://localhost:${PORT}/index.html?hq`);
  await p.waitForFunction(() => window.__echo && window.__echo.state === 'title');
  await p.evaluate(() => { window.__echo.startRun(); const g = window.__echo.game; g.echoes.push({ x: 500, y: 360, px: 500, py: 360, aim: 0, slot: 0, hue: 0, n: 1, fireCd: 0, novaT: 9, trail: [], hp: 3, alive: true, rec: { x: new Float32Array(4000).fill(500), y: new Float32Array(4000).fill(360), a: new Float32Array(4000), f: new Uint8Array(4000), len: 1200 } }); g.startWave(7); g.player.inv = 99; });
  await p.waitForFunction(() => window.__echo.game.echoes.length >= 1);
  await p.waitForTimeout(2500);
  await p.evaluate(() => { const g = window.__echo.game, ec = g.echoes[0]; g.player.swapCd = 0; g.phaseSwap({ ax: ec.x, ay: ec.y }); g.swapKills = 4; });
  await p.waitForTimeout(400); await p.screenshot({ path: 'shots/v7-swapmeter.png' });
  await p.evaluate(() => { const g = window.__echo.game; g.swapWin = 0.01; });
  await p.waitForTimeout(150); await p.screenshot({ path: 'shots/v8-echocombo.png' }); await p.waitForTimeout(200); await p.screenshot({ path: 'shots/v8-echocombo2.png' }); await p.waitForTimeout(300); await p.screenshot({ path: 'shots/v8-echocombo3.png' });
  console.log(JSON.stringify({ errs, chain: await p.evaluate(() => window.__echo.game.swapChain) }));
} finally { await b.close(); srv.kill(); }
