// Visual check of title hook strip, Phase Swap and Last Stand effects.
import { chromium } from 'playwright-core';
import { spawn } from 'node:child_process';
import { waitForMemory } from './memguard.mjs';
await waitForMemory(+(process.env.MIN_MEM_MB || 2500));
const PORT = 8690 + Math.floor(Math.random() * 30);
const srv = spawn(process.execPath, ['tools/serve.mjs', '.', String(PORT)], { stdio: 'ignore' });
await new Promise(r => setTimeout(r, 400));
const b = await chromium.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', headless: true });
try {
  const p = await b.newPage({ viewport: { width: 1280, height: 720 } }); p.setDefaultTimeout(90000);
  const errs = []; p.on('pageerror', e => errs.push(String(e))); p.on('console', m => m.type() === 'error' && errs.push(m.text()));
  await p.goto(`http://localhost:${PORT}/index.html?hq`);
  await p.waitForFunction(() => window.__echo && window.__echo.state === 'title');
  await p.waitForTimeout(1500); await p.screenshot({ path: 'shots/v5-title.png' });
  await p.evaluate(() => { window.__echo.startRun(); const g = window.__echo.game; g.player.inv = 99; });
  await p.waitForFunction(() => window.__echo.game.echoes.length === 0 && window.__echo.state === 'upgrade', null, { timeout: 90000 }).catch(() => {});
  await p.evaluate(() => window.__echo.pick(0));
  await p.waitForFunction(() => window.__echo.game.phase === 'wave' && window.__echo.game.echoes.length === 1);
  await p.waitForTimeout(3000);
  await p.evaluate(() => { const g = window.__echo.game, ec = g.echoes[0]; g.player.swapCd = 0; g.phaseSwap({ ax: ec.x, ay: ec.y }); });
  await p.waitForTimeout(120); await p.screenshot({ path: 'shots/v5-swap.png' });
  await p.waitForTimeout(800);
  await p.evaluate(() => { const g = window.__echo.game; g.player.hp = 1; g.player.inv = 0; g.player.dashT = 0; g.hurtPlayer(g.player.x + 10, g.player.y); });
  await p.waitForTimeout(250); await p.screenshot({ path: 'shots/v5-laststand.png' });
  console.log(JSON.stringify({ errs, phase: await p.evaluate(() => window.__echo.game.phase) }));
} finally { await b.close(); srv.kill(); }
