// Headless smoke test: boots the game in Chromium, plays through the core flow, resizes,
// checks for console errors and writes screenshots to shots/.
import { chromium } from 'playwright-core';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import { waitForMemory } from './memguard.mjs';

const ROOT = process.argv[2] || '.';
const PORT = 8137 + Math.floor(Math.random() * 500);
const srv = spawn(process.execPath, ['tools/serve.mjs', ROOT, String(PORT)], { stdio: 'ignore' });
await new Promise(r => setTimeout(r, 400));
fs.mkdirSync('shots', { recursive: true });
const errors = [];
let ok = true;
const SLOW = !!process.env.SLOW, SLOWF = SLOW ? 2 : 1;
// screenshots are evidence, not checks: on a loaded box a capture timeout must not fail the smoke
async function shot(page, path) { try { await page.screenshot({ path, timeout: SLOW ? 90000 : 30000 }); } catch (e) { console.log('SKIP screenshot ' + path + ': ' + String(e.message).split('\n')[0]); } }
const check = (cond, msg) => { console.log((cond ? 'PASS ' : 'FAIL ') + msg); if (!cond) ok = false; };
await waitForMemory(+(process.env.MIN_MEM_MB || 3000));
const browser = await chromium.launch({ executablePath: process.env.CHROME || undefined, headless: true, args: ['--autoplay-policy=no-user-gesture-required', ...(process.env.SWGL ? ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] : ['--use-gl=angle', '--enable-gpu-rasterization'])] });
try {
  const page = await browser.newPage({ viewport: SLOW ? { width: 1280, height: 720 } : { width: 1920, height: 1080 } });
  page.setDefaultTimeout(SLOW ? 90000 : 30000);
  page.on('pageerror', e => errors.push('pageerror: ' + e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push('console: ' + m.text()); });
  const t0 = Date.now();
  await page.goto(`http://localhost:${PORT}/index.html`);
  await page.waitForFunction(() => window.__echo && window.__echo.state === 'title', null, { timeout: SLOW ? 90000 : 10000 });
  check(true, `title ready in ${Date.now() - t0} ms`);
  await page.waitForTimeout(1500 * SLOWF);
  await shot(page, 'shots/01-title.png');
  await page.keyboard.press('Enter');
  await page.waitForFunction(() => window.__echo.state === 'play');
  check(true, 'Enter starts a run');
  // play a little: strafe and sweep the mouse
  await page.mouse.move(1200, 400);
  await page.keyboard.down('KeyD');
  for (let i = 0; i < 12; i++) { await page.mouse.move(700 + Math.cos(i) * 500, 540 + Math.sin(i) * 300); await page.waitForTimeout(250 * SLOWF); if (i === 5) { await page.keyboard.up('KeyD'); await page.keyboard.down('KeyS'); } }
  await page.keyboard.up('KeyS');
  await page.keyboard.press('Space');
  await page.waitForTimeout(300 * SLOWF);
  await shot(page, 'shots/02-wave1.png');
  let s = await page.evaluate(() => ({ phase: window.__echo.game.phase, kills: window.__echo.game.kills, bullets: window.__echo.game.bullets.length, fps: window.__echo.fps() }));
  check(s.phase === 'wave', `in wave (kills ${s.kills}, bullets ${s.bullets}, fps ~${s.fps.toFixed(0)} in headless software GL)`);
  // fast-forward to the end of the wave
  await page.evaluate(() => { window.__echo.game.waveT = 21.9; });
  await page.waitForFunction(() => window.__echo.state === 'upgrade', null, { timeout: SLOW ? 90000 : 25000 });
  await page.waitForTimeout(700 * SLOWF);
  await shot(page, 'shots/03-upgrade.png');
  const offer = await page.evaluate(() => window.__echo.game.offer.slice());
  check(offer.length === 3, 'upgrade offers 3 cards: ' + offer.join(', '));
  await page.keyboard.press('Digit1');
  await page.waitForFunction(() => window.__echo.state === 'play');
  check(true, 'pressing 1 picks a card and starts wave 2');
  await page.waitForTimeout(3500 * SLOWF);
  s = await page.evaluate(() => ({ wave: window.__echo.game.wave, echoes: window.__echo.game.echoes.length }));
  check(s.wave === 2 && s.echoes === 1, `wave 2 has an echo (${s.echoes})`);
  await shot(page, 'shots/04-wave2-echo.png');
  // pause / resume
  await page.keyboard.press('Escape');
  await page.waitForFunction(() => window.__echo.state === 'pause');
  await shot(page, 'shots/05-pause.png');
  await page.keyboard.press('Escape');
  await page.waitForFunction(() => window.__echo.state === 'play');
  check(true, 'Esc pauses and resumes');
  // jump to the warden with a few echoes for a boss screenshot
  await page.evaluate(() => {
    const g = window.__echo.game;
    g.stats.tether = 1; g.stats.chain = 1; g.levels.tether = 1;
    const e0 = g.echoes[0];
    for (let k = 0; k < 2; k++) g.echoes.push({ ...e0, id: 1000 + k, n: 2 + k, hue: 120 + k * 90, slot: k + 1 });
    g.startWave(5);
  });
  await page.waitForTimeout(5500 * SLOWF);
  await shot(page, 'shots/06-warden.png');
  // resize to the small and ultrawide sizes the OpenGame playtest uses
  for (const [w, h] of [[1024, 640], [3440, 1440], [1366, 768]]) {
    await page.setViewportSize({ width: w, height: h });
    await page.waitForTimeout(600 * SLOWF);
    const dims = await page.evaluate(() => [document.querySelector('#c').width, document.querySelector('#c').height, innerWidth, innerHeight]);
    check(dims[2] === w && dims[3] === h && dims[0] > 0, `resize ${w}x${h} -> backbuffer ${dims[0]}x${dims[1]}`);
    await shot(page, `shots/07-resize-${w}x${h}.png`);
  }
  await page.setViewportSize(SLOW ? { width: 1280, height: 720 } : { width: 1920, height: 1080 });
  // paradox
  await page.evaluate(() => { const g = window.__echo.game; g.player.hp = 9; g.stats.maxHp = 9; g.startWave(10); });
  await page.waitForTimeout(4000 * SLOWF);
  await page.evaluate(() => { const g = window.__echo.game; if (g.boss) g.boss.hp = g.boss.maxHp * 0.55; });
  await page.waitForTimeout(2500 * SLOWF);
  await shot(page, 'shots/08-paradox.png');
  // death -> game over screen
  await page.evaluate(() => { const g = window.__echo.game; g.player.hp = 1; g.player.inv = 0; g.player.dashT = 0; g.hurtPlayer(g.player.x + 10, g.player.y); });
  await page.waitForFunction(() => window.__echo.state === 'over', null, { timeout: SLOW ? 90000 : 25000 });
  await page.waitForTimeout(500 * SLOWF);
  await shot(page, 'shots/09-over.png');
  check(true, 'death shows the game-over screen');
  await page.keyboard.press('Enter');
  await page.waitForFunction(() => window.__echo.state === 'play' && window.__echo.game.wave === 1);
  check(true, 'Enter restarts from game over');
  const heap = await page.evaluate(() => performance.memory ? Math.round(performance.memory.usedJSHeapSize / 1048576) : -1);
  check(heap < 300, `JS heap ${heap} MB`);
} catch (e) { ok = false; console.log('FAIL exception', e.message); }
finally {
  await browser.close();
  srv.kill();
}
check(errors.length === 0, 'no console/page errors' + (errors.length ? ': ' + errors.slice(0, 5).join(' | ') : ''));
console.log(ok ? 'SMOKE OK' : 'SMOKE FAILED');
process.exit(ok ? 0 : 1);
