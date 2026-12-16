// Measures frame cost (sim+render CPU ms) and input-to-motion latency in headless Chrome, plus screenshots of v2 content.
import { chromium } from 'playwright-core';
import { waitForMemory } from './memguard.mjs';
import { spawn } from 'node:child_process';
await waitForMemory(3000);
const PORT = 8700 + Math.floor(Math.random() * 200);
const srv = spawn(process.execPath, ['tools/serve.mjs', '.', String(PORT)], { stdio: 'ignore' });
await new Promise(r => setTimeout(r, 400));
const url = `http://localhost:${PORT}/index.html`;
const browser = await chromium.launch({ executablePath: process.env.CHROME, headless: true, args: process.env.SWGL ? ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] : ['--use-gl=angle', '--enable-gpu-rasterization'] });
const out = {};
for (const [w, h, q] of [[1920, 1080, '&hq'], [1920, 1080, '&hq&nogl']]) {
  const page = await browser.newPage({ viewport: { width: w, height: h } });
  const errs = []; page.on('pageerror', e => errs.push(String(e))); page.on('console', m => m.type() === 'error' && errs.push(m.text()));
  await page.goto(url + '?autoplay' + q);
  await page.waitForFunction(() => window.__echo && window.__echo.state === 'title');
  await page.evaluate(() => window.__echo.startRun());
  for (const wave of [7, 12]) {
    await page.evaluate((n) => { const g = window.__echo.game; g.player.inv = 1e9; g.stats.maxHp = 99; g.player.hp = 99; for (let i = 0; i < 4; i++) g.echoes.length < 3 && g.endWave && 0; g.startWave(n); }, wave);
    await page.waitForTimeout(6000);
    const r = await page.evaluate(() => new Promise(res => {
      const R = window.__echo.R, g = window.__echo.game, orig = R.frame.bind(R), costs = [], gaps = []; let last = performance.now();
      R.frame = (...a) => { const t = performance.now(); orig(...a); costs.push(performance.now() - t); };
      const loop = (t) => { gaps.push(t - last); last = t; if (gaps.length < 180) requestAnimationFrame(loop); else { R.frame = orig; costs.sort((a, b) => a - b); gaps.sort((a, b) => a - b);
        res({ renderMsMedian: +costs[costs.length >> 1].toFixed(2), renderMsP95: +costs[Math.floor(costs.length * 0.95)].toFixed(2), rafFpsMedian: +(1000 / gaps[gaps.length >> 1]).toFixed(1), enemies: g.enemies.length, ebullets: g.ebullets.length, particles: R.parts ? R.parts.length : undefined }); } };
      requestAnimationFrame(loop);
    }));
    out[`${w}x${h}${q} wave ${wave} post=${await page.evaluate(() => !!(window.__echo.R.post && window.__echo.R.post.on))}`] = r;
    await page.screenshot({ path: `shots/v3-${w}${q}-w${wave}.png` });
  }
  out[`${w}x${h} errors`] = errs;
  await page.close();
}
{
  const page = await browser.newPage({ viewport: { width: 1366, height: 768 } });
  await page.goto(url); await page.waitForFunction(() => window.__echo && window.__echo.state === 'title');
  await page.keyboard.press('Enter');
  await page.waitForFunction(() => window.__echo.game && window.__echo.game.phase === 'wave', null, { timeout: 15000 });
  const lats = [];
  for (const key of ['KeyA', 'KeyD', 'KeyA', 'KeyD', 'KeyA']) {
    const l = await page.evaluate((key) => new Promise(res => {
      const g = window.__echo.game, v0 = g.player.vx, t0 = performance.now();
      dispatchEvent(new KeyboardEvent('keydown', { code: key }));
      const chk = () => { if (Math.abs(g.player.vx - v0) > 5) { dispatchEvent(new KeyboardEvent('keyup', { code: key })); res(performance.now() - t0); } else if (performance.now() - t0 > 500) res(-1); else requestAnimationFrame(chk); };
      requestAnimationFrame(chk);
    }), key);
    lats.push(+l.toFixed(1)); await page.waitForTimeout(300);
  }
  out['input keydown->player velocity ms'] = lats;
  await page.close();
}
console.log(JSON.stringify(out, null, 1));
await browser.close(); srv.kill();
