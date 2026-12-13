// Lets the autopilot play the real build and grabs screenshots over time (visual review).
import { chromium } from 'playwright-core';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import { waitForMemory } from './memguard.mjs';
const PORT = 9137 + Math.floor(Math.random() * 300);
const srv = spawn(process.execPath, ['tools/serve.mjs', '.', String(PORT)], { stdio: 'ignore' });
await new Promise(r => setTimeout(r, 400));
fs.mkdirSync('shots', { recursive: true });
await waitForMemory(+(process.env.MIN_MEM_MB || 3000));
const browser = await chromium.launch({ executablePath: process.env.CHROME || undefined, headless: true });
const page = await browser.newPage({ viewport: { width: 1600, height: 900 } });
page.on('pageerror', e => console.log('pageerror', e.message));
await page.goto(`http://localhost:${PORT}/index.html?autoplay`);
await page.waitForFunction(() => window.__echo && window.__echo.state === 'title');
await page.keyboard.press('Enter');
const t0 = Date.now();
let n = 0;
const until = +(process.argv[2] || 150) * 1000;
while (Date.now() - t0 < until) {
  await page.waitForTimeout(9000);
  const s = await page.evaluate(() => { const g = window.__echo.game; return g ? { st: window.__echo.state, w: g.wave, p: g.phase, e: g.echoes.length, en: g.enemies.length, hp: g.player.hp, up: Object.keys(g.levels).join('+') } : null; });
  console.log(JSON.stringify(s));
  await page.screenshot({ path: `shots/cap-${String(++n).padStart(2, '0')}.png` });
  if (s && s.st === 'over') break;
}
await browser.close(); srv.kill();
