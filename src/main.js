// Boot, input, screens, persistence and the frame loop.
import { Game, DT, W, H, MODS } from './sim.js';
import { Renderer, COLORS } from './render.js';
import { Audio } from './audio.js';
import { CORES, UPGRADES, upgradeById } from './upgrades.js';
import { botInput, botChoose } from './bot.js';
import { dailySeed, hashString } from './rng.js';
const SEEDWORD = (new URLSearchParams(location.search).get('seed') || '').replace(/[^a-z0-9-]/gi, '').slice(0, 24).toUpperCase();
import { ICONS } from './icons.js';
import { FINAL_WAVE } from './waves.js';
import { Post } from './post.js';
import { FEATS, SKINS, evalFeats, skinsFor } from './feats.js';

const $ = (s) => document.querySelector(s);
const canvas = $('#c');
const R = new Renderer(canvas);
if (!new URLSearchParams(location.search).has('nogl')) { R.post = Post.create(canvas); if (R.post) R.post.on = true; }
const A = new Audio();

// ---------- persistence ----------
const SAVE_KEY = 'echoloop.v1';
const DEFAULT_SAVE = { best: 0, bestWave: 0, wins: 0, runs: 0, unlocked: { pulse: true }, daily: {}, core: 'pulse',
  perf: null,
  settings: { master: 0.8, music: 0.7, sfx: 0.8, autofire: true, reduceShake: false, assist: false, showFps: false, muted: false }, seenTutorial: false };
let save = loadSave();
function loadSave() {
  try { const s = JSON.parse(localStorage.getItem(SAVE_KEY)); if (s) return { ...DEFAULT_SAVE, ...s, settings: { ...DEFAULT_SAVE.settings, ...s.settings }, unlocked: { pulse: true, ...s.unlocked } }; } catch {}
  return structuredClone(DEFAULT_SAVE);
}
function persist() { try { localStorage.setItem(SAVE_KEY, JSON.stringify(save)); } catch {} }

// ---------- OpenGame SDK (only when hosted on OpenGame, so other hosts never probe localhost) ----------
let og = null;
const hostedOnOpenGame = /(^|\.)opengame\.(gg|io)$/.test(location.hostname) || new URLSearchParams(location.search).has('og');
if (hostedOnOpenGame) {
  const s = document.createElement('script');
  s.src = 'vendor/opengame.js';
  s.onload = async () => {
    try {
      og = window.OpenGame && window.OpenGame.og;
      if (!og) return;
      await og.init();
      og.ready();
      og.onPause((p) => { if (p && state === 'play') pauseGame(); A.suspend(p); });
      og.audio?.onHostMute?.((m) => A.setMuted(m || save.settings.muted));
    } catch (e) { console.warn('OpenGame SDK unavailable', e); }
  };
  document.head.appendChild(s);
}
function submitScore(sum) {
  if (!og || sum.daily || (game && (game.assist || game.mods.size)) || SEEDWORD) return;
  try {
    og.leaderboard('score').submit(sum.score).catch(() => {});
    og.leaderboard('waves').submit(sum.wave).catch(() => {});
  } catch {}
}

// ---------- state ----------
let state = 'title';            // title | play | upgrade | pause | over
let game = null;                // the real run
let attract = null;             // demo run behind the menus
let selCore = save.unlocked[save.core] ? save.core : 'pulse';
let mode = 'std';
let upgradeAt = 0, overAt = 0, inputLockUntil = 0;
const keys = new Set();
const mouse = { x: innerWidth / 2, y: innerHeight / 2, down: false, right: false };
let dashQueued = false;

function show(id) {
  for (const el of document.querySelectorAll('.screen')) el.classList.toggle('show', el.id === id);
  document.body.classList.toggle('menu', id !== null);
}

// ---------- title ----------
function buildTitle() {
  const box = $('#cores'); box.innerHTML = '';
  for (const c of CORES) {
    const unlocked = !!save.unlocked[c.id];
    const b = document.createElement('button');
    b.className = 'core' + (c.id === selCore ? ' sel' : '') + (unlocked ? '' : ' locked');
    b.style.setProperty('--c', c.color);
    b.innerHTML = `<b>${c.name}</b><span>${unlocked ? c.blurb : 'Locked — ' + c.unlock.text}</span>`;
    b.onclick = () => { if (!unlocked) { A.play({ type: 'uiBad' }); return; } selCore = c.id; save.core = c.id; persist(); A.play({ type: 'ui' }); buildTitle(); };
    box.appendChild(b);
  }
  const d = dailySeed();
  $('#dailyKey').textContent = d.key;
  for (const m of document.querySelectorAll('.mode')) m.classList.toggle('sel', m.dataset.mode === mode);
  const feats = save.feats || {}; save.mods = save.mods || {};
  $('#mods').innerHTML = MODS.map(m => { const ok = !!feats[m.needFeat], on = ok && save.mods[m.id];
    return `<button class="modc${on ? ' on' : ''}${ok ? '' : ' locked'}" data-mod="${m.id}" title="${m.desc}">${m.name} <b>×${m.mul}</b>${ok ? '' : ' <small>🔒 ' + (m.needFeat === 'loop' ? 'win a run' : m.needFeat === 'warden' ? 'beat the Warden' : 'beat the Paradox') + '</small>'}</button>`; }).join('');
  for (const b of document.querySelectorAll('#mods .modc')) b.onclick = () => { const m = MODS.find(x => x.id === b.dataset.mod); if (!feats[m.needFeat]) { A.play({ type: 'uiBad' }); toast(m.desc); return; } save.mods[m.id] = !save.mods[m.id]; persist(); A.play({ type: 'ui' }); toast(`${m.name} ${save.mods[m.id] ? 'ON' : 'off'} — ${m.desc}`); buildTitle(); };
  const db = save.daily[d.key];
  $('#bestLine').textContent = save.runs
    ? `Best ${save.best.toLocaleString('en-US')} · furthest wave ${save.bestWave}${save.wins ? ` · ${save.wins} win${save.wins > 1 ? 's' : ''}` : ''}${db ? ` · today's daily ${db.toLocaleString('en-US')}` : ''}`
    : 'First loop. Survive 12 waves and burn the Archivist.';
}
for (const m of document.querySelectorAll('.mode')) m.onclick = () => { mode = m.dataset.mode; A.init(); A.play({ type: 'ui' }); buildTitle(); };

function toTitle() {
  buildFeats();
  state = 'title'; game = null;
  show('title'); buildTitle();
  A.setMuffle(false); A.setMusic('title', 0);
  newAttract();
}
function newAttract() { attract = new Game({ seed: (Math.random() * 1e9) >>> 0, core: CORES[Math.floor(Math.random() * 3)].id }); attract.coreColor = '#4ff6ff'; }

// ---------- run ----------
function startRun() {
  A.init();
  const d = dailySeed();
  const seed = mode === 'daily' ? d.seed : SEEDWORD ? hashString('seed:' + SEEDWORD) : (Math.random() * 1e9) >>> 0;
  const mods = mode === 'daily' ? [] : MODS.filter(m => (save.mods || {})[m.id] && (save.feats || {})[m.needFeat]).map(m => m.id);
  game = new Game({ seed, core: selCore, daily: mode === 'daily', assist: !!save.settings.assist, mods });
  game.coreColor = (CORES.find(c => c.id === selCore) || CORES[0]).color;
  const skin = SKINS.find(k => k.id === save.skin);
  if (skin && skin.color && Object.keys(save.feats || {}).length >= skin.need) game.coreColor = skin.color;
  R.trail.length = 0;
  state = 'play';
  show(null);
  inputLockUntil = performance.now() + 250;
  A.setMuffle(false);
  if (SEEDWORD) hint(`Seeded challenge ${SEEDWORD}: same waves and upgrade offers for everyone with this link`, 4500);
  else if (!save.seenTutorial) hint('Auto-fire is ON · move with WASD · aim with the mouse · SPACE to dash', 6000);
}

function pauseGame() { if (state !== 'play') return; state = 'pause'; show('pause'); A.setMuffle(true); }
function resumeGame() { if (state !== 'pause') return; state = 'play'; show(null); A.setMuffle(false); inputLockUntil = performance.now() + 150; }

let hintT = 0;
function hint(text, ms = 3000) { const h = $('#hint'); h.textContent = text; h.classList.add('show'); clearTimeout(hintT); hintT = setTimeout(() => h.classList.remove('show'), ms); }
function toast(text, ms = 2200) { const t = $('#toast'); t.textContent = text; t.classList.add('show'); setTimeout(() => t.classList.remove('show'), ms); }

// ---------- upgrade screen ----------
const RAR_COL = { common: '#4ff6ff', rare: '#ffb547', epic: '#ff3df0' };
const TAG_NAME = { gun: 'GUN', echo: 'ECHO', body: 'BODY' };
function openUpgrade() {
  state = 'upgrade';
  show('upgrade');
  A.setMuffle(true);
  inputLockUntil = performance.now() + 380;
  const g = game;
  const newest = g.echoes[0];
  $('#upTitle').textContent = `WAVE ${g.wave} SURVIVED`;
  $('#upSub').innerHTML = newest ? `That loop is now <b style="color:hsl(${newest.hue},100%,66%)">Echo ${newest.n}</b>. Next wave it replays your exact moves and fights beside you.` +
    (g.echoes.length >= g.stats.maxEchoes && g.echoesMade > g.stats.maxEchoes ? ' (Oldest echo faded — take <b>Long Memory</b> to keep more.)' : '') : 'Choose an upgrade.';
  renderCards();
}
function renderCards() {
  const g = game, box = $('#cards');
  box.innerHTML = '';
  g.offer.forEach((id, i) => {
    const u = upgradeById(id), lv = g.levels[id] || 0;
    const b = document.createElement('button');
    b.className = 'card'; b.style.setProperty('--c', RAR_COL[u.rarity]);
    b.innerHTML = `<span class="key">${i + 1}</span><span class="tagc">${TAG_NAME[u.tag]}</span>
      <span style="color:${RAR_COL[u.rarity]}">${ICONS[u.icon] || ''}</span>
      <span class="rar">${u.rarity.toUpperCase()}</span><span class="nm">${u.name}</span><span class="ds">${u.text(lv)}</span>
      <span class="lv">${lv ? `Level ${lv} → ${lv + 1}` : 'New'} · max ${u.max}</span>`;
    b.onclick = () => pick(i);
    box.appendChild(b);
  });
  const rc = g.rerollCost(), mc = g.mendCost();
  $('#rerollCost').textContent = `◆${rc}`; $('#mendCost').textContent = `◆${mc}`;
  $('#reroll').disabled = g.bank < rc;
  $('#mend').disabled = g.bank < mc || g.player.hp >= g.stats.maxHp;
  $('#bank').textContent = `◆ ${g.bank} shards`;
  const build = Object.entries(g.levels).map(([id, l]) => `${upgradeById(id).name}${l > 1 ? ' ×' + l : ''}`);
  $('#build').textContent = build.length ? 'Build: ' + build.join(' · ') : '';
}
function pick(i) {
  if (state !== 'upgrade' || performance.now() < inputLockUntil) return;
  const id = game.offer[i];
  if (!id || !game.choose(i)) return;
  A.play({ type: 'upgrade' });
  state = 'play'; show(null); A.setMuffle(false);
  inputLockUntil = performance.now() + 200;
  const u = upgradeById(id);
  if (u.tag === 'echo' && !save.seenTutorial) hint(id === 'tether' ? 'Tether beams burn anything between you and your echoes' : id === 'resonance' ? 'Shoot THROUGH an echo to split your bullet' : 'Echo upgrade taken', 4000);
}
$('#reroll').onclick = () => { if (game && game.reroll()) { A.play({ type: 'ui' }); renderCards(); } else A.play({ type: 'uiBad' }); };
$('#mend').onclick = () => { if (game && game.mend()) { A.play({ type: 'ui' }); renderCards(); } else A.play({ type: 'uiBad' }); };

// ---------- game over / victory ----------
function openOver(victory) {
  state = 'over';
  const sum = game.summary();
  save.runs++;
  const newBest = sum.score > save.best;
  save.best = Math.max(save.best, sum.score);
  save.bestWave = Math.max(save.bestWave, sum.wave);
  if (victory) save.wins++;
  const unlocks = [];
  for (const c of CORES) if (c.unlock && !save.unlocked[c.id] && save.bestWave >= c.unlock.wave) { save.unlocked[c.id] = true; unlocks.push(c.name); }
  save.feats = save.feats || {};
  const before = Object.keys(save.feats).length;
  const newFeats = evalFeats(sum, victory, save.feats);
  for (const id of newFeats) save.feats[id] = Date.now();
  const after = Object.keys(save.feats).length;
  for (const k of SKINS) if (k.need > before && k.need <= after) unlocks.push('ship colour ' + k.name);
  if (newFeats.length) setTimeout(() => A.play({ type: 'upgrade' }), 400);
  if (sum.daily) { const k = dailySeed().key; save.daily[k] = Math.max(save.daily[k] || 0, sum.score); }
  save.seenTutorial = true;
  persist();
  submitScore(sum);
  $('#overTitle').textContent = victory ? 'LOOP CLOSED' : 'LOOP BROKEN';
  $('#overTitle').style.color = victory ? '#fff27a' : '';
  $('#overSub').textContent = victory ? 'You burned the Archive. Your echoes carried ' + sum.echoShare + '% of the damage.' :
    `Wave ${sum.wave}${sum.wave >= 5 ? '' : ' — echoes get stronger the longer you survive'}. Your echoes dealt ${sum.echoShare}% of the damage.`;
  const st = [
    ['SCORE', sum.score.toLocaleString('en-US'), newBest], ['WAVE', sum.endless ? `${sum.wave} (endless)` : sum.wave], ['KILLS', sum.kills],
    ['BEST CHAIN', sum.bestCombo], ['ECHOES MADE', sum.echoesMade], ['ECHOES ERASED', sum.echoesLost],
  ];
  $('#stats').innerHTML = st.map(([k, v, hl]) => `<div class="stat${hl ? ' hl' : ''}"><b>${v}</b><span>${k}${hl ? ' · NEW BEST' : ''}</span></div>`).join('');
  $('#unlockLine').textContent = unlocks.length ? `Unlocked: ${unlocks.join(', ')}` : '';
  $('#featLine').innerHTML = newFeats.length ? 'NEW FEAT' + (newFeats.length > 1 ? 'S' : '') + ': ' + newFeats.map(id => `<b>${FEATS.find(f => f.id === id).name}</b>`).join(' · ') + ` <span>(${after}/${FEATS.length})</span>` : '';
  $('#endless').style.display = victory ? '' : 'none';
  $('#challenge').onclick = () => {
    const word = SEEDWORD || ['NEON', 'ECHO', 'LOOP', 'GHOST', 'PULSE', 'VOID'][Math.random() * 6 | 0] + '-' + (Math.random() * 9000 + 1000 | 0);
    const url = location.origin + location.pathname + '?seed=' + word;
    (navigator.clipboard ? navigator.clipboard.writeText(url) : Promise.reject()).then(() => toast('Challenge link copied: ' + word), () => toast(url));
    A.play({ type: 'ui' });
  };
  show('over');
  A.setMusic('over', 0);
  inputLockUntil = performance.now() + 700;
}
$('#retry').onclick = () => { if (performance.now() >= inputLockUntil) startRun(); };
$('#toTitle').onclick = () => toTitle();
$('#endless').onclick = () => {
  if (!game || !game.continueEndless()) return;
  openUpgrade();
};
$('#play').onclick = () => startRun();
$('#resume').onclick = () => resumeGame();
$('#restart').onclick = () => startRun();
$('#quit').onclick = () => toTitle();

// ---------- settings ----------
let settingsReturn = 'title';
function openSettings(from) { settingsReturn = from; show('settings'); syncSettings(); }
$('#openSettings').onclick = () => openSettings('title');
$('#openCredits').onclick = () => { settingsReturn = 'title'; show('credits'); };
function buildFeats() {
  const have = save.feats || {}, n = Object.keys(have).length;
  $('#featCount').textContent = `${n}/${FEATS.length}`;
  $('#featList').innerHTML = FEATS.map(f => `<div class="feat${have[f.id] ? ' got' : ''}"><b>${have[f.id] ? '★' : '☆'} ${f.name}</b><span>${f.desc}</span></div>`).join('');
  $('#skinList').innerHTML = SKINS.map(k => { const ok = n >= k.need, sel = (save.skin || 'core') === k.id;
    return `<button class="skin${sel ? ' sel' : ''}${ok ? '' : ' locked'}" data-skin="${k.id}" style="--c:${k.color || '#4ff6ff'}"><i></i>${k.name}${ok ? '' : ` · ${k.need} feats`}</button>`; }).join('');
  for (const b of document.querySelectorAll('#skinList .skin')) b.onclick = () => { const k = SKINS.find(x => x.id === b.dataset.skin); if (n < k.need) { A.play({ type: 'uiBad' }); return; } save.skin = k.id; persist(); A.play({ type: 'ui' }); buildFeats(); };
}
$('#openFeats').onclick = () => { settingsReturn = 'title'; buildFeats(); show('feats'); };
for (const b of document.querySelectorAll('.closeOverlay')) b.onclick = () => { if (settingsReturn === 'title') { show('title'); } else show(settingsReturn); };
function syncSettings() {
  for (const el of document.querySelectorAll('[data-set]')) {
    const k = el.dataset.set;
    if (el.type === 'checkbox') el.checked = !!save.settings[k]; else el.value = save.settings[k];
  }
}
for (const el of document.querySelectorAll('[data-set]')) {
  el.addEventListener('input', () => {
    const k = el.dataset.set;
    save.settings[k] = el.type === 'checkbox' ? el.checked : parseFloat(el.value);
    applySettings(); persist();
  });
}
function applySettings() {
  const s = save.settings;
  A.vol = { master: s.master, music: s.music, sfx: s.sfx };
  A.setMuted(s.muted);
}
// pause screen gets a compact settings link
{
  const box = document.querySelector('#pause .settings-inline');
  const b = document.createElement('button'); b.className = 'link'; b.textContent = 'Settings';
  b.onclick = () => openSettings('pause'); box.appendChild(b);
}

// ---------- input ----------
addEventListener('keydown', (e) => {
  if (e.repeat && !['KeyW', 'KeyA', 'KeyS', 'KeyD'].includes(e.code)) { keys.add(e.code); return; }
  keys.add(e.code);
  A.init();
  if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.code)) e.preventDefault();
  const k = e.code;
  if (state === 'play') {
    if (k === 'Space' || k === 'ShiftLeft' || k === 'ShiftRight') dashQueued = true;
    if (k === 'KeyQ' || k === 'KeyE') rewindQueued = true;
    if (k === 'KeyC' || k === 'KeyX') swapQueued = true;
    if (k === 'KeyR' && !e.repeat) restartHoldAt = performance.now();
    if (k === 'Escape' || k === 'KeyP') pauseGame();
  } else if (state === 'pause') {
    if (k === 'Escape' || k === 'KeyP') resumeGame();
  } else if (state === 'title') {
    if ((k === 'Enter' || k === 'Space') && $('#title').classList.contains('show')) { e.preventDefault(); startRun(); }
  } else if (state === 'upgrade') {
    if (k === 'Digit1' || k === 'Numpad1') pick(0);
    if (k === 'Digit2' || k === 'Numpad2') pick(1);
    if (k === 'Digit3' || k === 'Numpad3') pick(2);
    if (k === 'KeyR') $('#reroll').click();
    if (k === 'KeyH') $('#mend').click();
  } else if (state === 'over') {
    if (performance.now() < inputLockUntil) return;
    if (k === 'Enter' || k === 'Space' || k === 'KeyR') { e.preventDefault(); startRun(); }
    if (k === 'KeyE' && $('#endless').style.display !== 'none') $('#endless').click();
    if (k === 'Escape') toTitle();
  }
  if (k === 'Backquote') { save.settings.showFps = !save.settings.showFps; persist(); syncSettings(); }
  if (k === 'KeyM') { save.settings.muted = !save.settings.muted; applySettings(); persist(); toast(save.settings.muted ? 'Sound off' : 'Sound on'); }
  if (k === 'KeyF') { save.settings.autofire = !save.settings.autofire; persist(); toast('Auto-fire ' + (save.settings.autofire ? 'ON' : 'OFF — hold left click to fire')); }
});
addEventListener('keyup', (e) => { keys.delete(e.code); if (e.code === 'KeyR') restartHoldAt = 0; });
let rewindQueued = false, swapQueued = false, restartHoldAt = 0;
// gamepad: left stick move, right stick aim, RT fire, A/RB dash, LB/X rewind, Start pause
const pad = { prev: [], active: false };
function readPad() {
  const gp = navigator.getGamepads ? [...navigator.getGamepads()].find(Boolean) : null;
  if (!gp) return null;
  const b = (i) => !!(gp.buttons[i] && gp.buttons[i].pressed), edge = (i) => b(i) && !pad.prev[i];
  const dz = (v) => Math.abs(v) < 0.2 ? 0 : v;
  const out = { mx: dz(gp.axes[0] || 0), my: dz(gp.axes[1] || 0), rx: dz(gp.axes[2] || 0), ry: dz(gp.axes[3] || 0),
    fire: b(7) || b(5), dash: edge(0) || edge(5), rewind: edge(4) || edge(2), swap: edge(3), start: edge(9), a: edge(0), b1: edge(1), x: edge(2), y: edge(3) };
  if (out.mx || out.my || out.rx || out.ry || gp.buttons.some(x => x.pressed)) pad.active = true;
  pad.prev = gp.buttons.map(x => x.pressed);
  return out;
}
addEventListener('mousemove', (e) => { mouse.x = e.clientX; mouse.y = e.clientY; });
canvas.addEventListener('mousedown', (e) => {
  A.init();
  if (e.button === 0) mouse.down = true;
  if (e.button === 2) { mouse.right = true; if (state === 'play') dashQueued = true; }
  if (e.button === 1) { e.preventDefault(); mouse.middle = true; }
});
addEventListener('mouseup', (e) => { if (e.button === 0) mouse.down = false; if (e.button === 2) mouse.right = false; if (e.button === 1) mouse.middle = false; });
addEventListener('contextmenu', (e) => e.preventDefault());
addEventListener('blur', () => { keys.clear(); mouse.down = false; pauseGame(); });
document.addEventListener('visibilitychange', () => { if (document.hidden) pauseGame(); });
addEventListener('resize', () => R.resize());
addEventListener('pointerdown', () => A.init(), { once: false });

// ?autoplay lets the built-in autopilot play the real game (trailer capture and smoke tests).
const HQ = new URLSearchParams(location.search).has('hq');
// Weak-laptop memory: reuse the quality the governor settled on last visit (if within 14 days), unless ?hq.
let perfDirty = false, perfSavedAt = 0, recBlock = 0, scaleCap = 1; // recBlock: after a quality drop, skip the next 2 recovery windows; scaleCap: do not climb back to a render scale that already proved too slow this session
if (!HQ && save.perf && Date.now() - (save.perf.at || 0) < 14 * 864e5) {
  const q = +save.perf.q, sc = +save.perf.s;
  if (q >= 0.35 && q <= 1) R.quality = q;
  if (sc >= 0.35 && sc < 1) { R.setRenderScale(sc); scaleCap = R.renderScale; }
  if (save.perf.fx) R.lowFx = true;
}
const AUTOPLAY = new URLSearchParams(location.search).has('autoplay');
function readInput() {
  if (AUTOPLAY && game) return botInput(game, 1);
  const k = (c) => keys.has(c);
  const mx = (k('KeyD') || k('ArrowRight') ? 1 : 0) - (k('KeyA') || k('ArrowLeft') ? 1 : 0);
  const my = (k('KeyS') || k('ArrowDown') ? 1 : 0) - (k('KeyW') || k('ArrowUp') ? 1 : 0);
  const [ax, ay] = R.toWorld(mouse.x, mouse.y);
  const locked = performance.now() < inputLockUntil;
  const inp = { mx, my, ax, ay, fire: !locked && (save.settings.autofire || mouse.down), dash: dashQueued, rewind: rewindQueued || mouse.middle, swap: swapQueued };
  dashQueued = false; rewindQueued = false; swapQueued = false;
  const gp = readPad();
  if (gp && game) {
    if (gp.mx || gp.my) { inp.mx = gp.mx; inp.my = gp.my; }
    if (gp.rx || gp.ry) { const p = game.player; inp.ax = p.x + gp.rx * 200; inp.ay = p.y + gp.ry * 200; }
    if (gp.fire) inp.fire = !locked; inp.dash = inp.dash || gp.dash; inp.rewind = inp.rewind || gp.rewind; inp.swap = inp.swap || (state === 'play' && gp.swap);
    if (gp.start) pauseGame();
  }
  if (restartHoldAt && performance.now() - restartHoldAt > 600 && state === 'play') { restartHoldAt = 0; startRun(); }
  return inp;
}

// ---------- frame loop ----------
let last = performance.now(), acc = 0, fpsAvg = 60, lowFrames = 0, highFrames = 0;
function consume(g, withAudio) {
  for (const ev of g.events) {
    R.handle(ev, g);
    if (!withAudio) continue;
    A.play(ev);
    if (ev.type === 'waveStart') {
      A.setMusic(ev.boss ? 'boss' : 'game', ev.echoes);
      if (ev.n === 2 && !save.seenRewind) { save.seenRewind = true; persist(); setTimeout(() => hint('That ghost is YOU from wave 1. Press C to SWAP places with it · Q to REWIND 2 s.', 5500), 1600); }
      if (ev.n === 3 && !save.seenTether && game && game.stats.tether) { save.seenTether = true; persist(); setTimeout(() => hint('Enemies crossing the beam between you and an echo get shredded.', 4500), 1600); }
      if (ev.echoes) setTimeout(() => A.play({ type: 'echoJoin' }), 250);
    }
    if (ev.type === 'waveEnd') upgradeAt = performance.now() + 900;
    if (ev.type === 'victory') overAt = performance.now() + 1800;
    if (ev.type === 'death') overAt = performance.now() + 1100;
    if (ev.type === 'echoLost' && ev.cause === 'wraith') hint(`A Wraith erased Echo ${ev.n}. Shoot Wraiths before they reach your echoes.`, 3500);
  }
  g.events.length = 0;
}

const fpsEl = $('#fps'); let fpsShownAt = 0, workMs = 0;
function tick(now) {
  requestAnimationFrame(tick);
  const tw0 = performance.now();
  try { tickInner(now); } finally {
    workMs = workMs * 0.9 + (performance.now() - tw0) * 0.1;
    if (save.settings.showFps) { if (now - fpsShownAt > 250) { fpsShownAt = now; fpsEl.hidden = false;
      fpsEl.textContent = `${fpsAvg.toFixed(0)} fps · ${workMs.toFixed(1)} ms/frame · ${R.c.width}×${R.c.height} (${Math.round(R.renderScale * 100)}%) · q ${R.quality.toFixed(2)} · ${R.post && R.post.on ? 'WebGL FX' : '2D FX'}${HQ ? ' · hq' : ''}`; } }
    else if (!fpsEl.hidden) fpsEl.hidden = true;
  }
}
function tickInner(now) {
  let dt = Math.min(0.1, (now - last) / 1000);
  last = now;
  fpsAvg = fpsAvg * 0.95 + (1 / Math.max(dt, 1e-3)) * 0.05;
  // adaptive quality: thin particles if the machine struggles
  // Auto quality governor: holds ~60 fps on weak hardware. Step 1 thins particles/bloom, step 2 lowers
  // the backbuffer resolution (down to 60%). Recovers when there is headroom again.
  if (!HQ && !document.hidden) {
    // remember the settled quality so the next visit on a weak laptop starts there instead of re-converging
    if (perfDirty && now - perfSavedAt > 4000) { perfDirty = false; perfSavedAt = now; save.perf = { q: R.quality, s: R.renderScale, fx: R.lowFx ? 1 : 0, at: Date.now() }; persist(); }
    if (fpsAvg < 55) { lowFrames++; highFrames = 0; } else if (fpsAvg > 58) { highFrames++; lowFrames = 0; }
    // very slow machines (<35 fps) converge fast: big steps every 0.5 s instead of small steps every 1.5 s
    const slowM = fpsAvg < 35;
    if (lowFrames > (slowM ? 30 : 90)) { lowFrames = 0;
      if (R.quality > 0.55) R.quality = slowM ? 0.55 : Math.max(0.35, R.quality - 0.15);
      else if (!R.lowFx && R.post && R.post.ok) R.lowFx = true; // step 2: drop the WebGL post pass (its canvas upload is the costly part) for the plain 2D output
      else if (R.renderScale > 0.36) R.setRenderScale(Math.max(0.35, R.renderScale - (slowM ? 0.15 : 0.1))); perfDirty = true; recBlock = 2; scaleCap = R.renderScale; }
    if (highFrames > 300 && recBlock > 0) { highFrames = 0; recBlock--; }
    else if (highFrames > 300) { highFrames = 0; perfDirty = true; if (R.renderScale < 1 && R.renderScale + 0.1 <= scaleCap + 0.001) R.setRenderScale(R.renderScale + 0.1); else if (R.renderScale < 1) { /* tried this scale before and it was too slow */ } else if (R.lowFx && scaleCap >= 1) R.lowFx = false; else if (R.quality < 1 && scaleCap >= 1) R.quality = Math.min(1, R.quality + 0.15); }
  }
  if (state !== 'play') {
    const gp = readPad();
    if (gp) {
      if ((state === 'title' || (state === 'over' && performance.now() >= inputLockUntil)) && (gp.a || gp.start)) startRun();
      else if (state === 'upgrade') { if (gp.x) pick(0); else if (gp.a) pick(1); else if (gp.b1) pick(2); else if (gp.y) $('#reroll').click(); }
      else if (state === 'pause' && (gp.start || gp.a)) resumeGame();
    }
  }

  if (state === 'title' || (state === 'over' && !game)) {
    if (attract) {
      if (attract.phase === 'upgrade') attract.choose(botChoose(attract));
      if (attract.phase === 'dead' || attract.phase === 'victory' || attract.wave > 4) newAttract();
      attract.update(DT, botInput(attract));
      attract.update(DT, botInput(attract));
      consume(attract, false);
      R.frame(attract, dt, { noHud: true, reduceShake: true });
    }
    return;
  }
  const g = game;
  if (state === 'play') {
    acc += dt;
    let steps = 0;
    while (acc >= DT && steps < 6) {
      g.update(DT, readInput());
      acc -= DT; steps++;
    }
    if (steps === 6) acc = 0;
    consume(g, true);
    if (g.phase === 'upgrade' && upgradeAt && now >= upgradeAt) { upgradeAt = 0; openUpgrade(); if (AUTOPLAY) setTimeout(() => { inputLockUntil = 0; pick(botChoose(g)); }, 1200); }
    if ((g.phase === 'dead' || g.phase === 'victory') && overAt && now >= overAt) { overAt = 0; openOver(g.phase === 'victory'); }
  }
  R.frame(g, state === 'play' ? dt : dt * 0.25, { reduceShake: save.settings.reduceShake });
}

// ---------- boot ----------
applySettings();
syncSettings();
toTitle();
const CAPTURE = new URLSearchParams(location.search).has('capture');
if (!CAPTURE) requestAnimationFrame((t) => { last = t; tick(t); });
// ?capture: deterministic frame-stepped mode for the trailer. The bot plays; frames advance only when asked.
if (CAPTURE) {
  document.querySelectorAll('.screen').forEach(s => s.classList.remove('show'));
  const st = document.createElement('style'); st.textContent = '.screen,#hint,#toast{display:none!important}'; document.head.appendChild(st);
  const cap = { frame: 0, timeline: [] };
  const run = (g, render) => {
    if (g.phase === 'upgrade') g.choose(botChoose(g));
    g.update(DT, botInput(g, 1));
    if (g.player.hp < 3) g.player.hp = 3;
    for (const ev of g.events) {
      if (render) {
        const t = cap.frame * DT;
        cap.timeline.push({ t, ev: JSON.parse(JSON.stringify(ev)) });
        if (ev.type === 'waveStart') { cap.timeline.push({ t, music: [ev.boss ? 'boss' : 'game', ev.echoes] }); if (ev.echoes) cap.timeline.push({ t: t + 0.25, ev: { type: 'echoJoin' } }); }
      }
      R.handle(ev, g);
    }
    g.events.length = 0;
  };
  window.__cap = {
    start(seed) { game = new Game({ seed }); state = 'play'; cap.frame = 0; cap.timeline = [{ t: 0, music: ['game', 0] }]; },
    // fast-forward (no rendering) until a wave is live, auto-picking upgrades
    ff(wave, extraSec = 0) { const g = game; let n = 0; while (!(g.wave >= wave && g.phase === 'wave') && n < 60 * 600) { run(g, false); n++; } for (let k = 0; k < extraSec * 60; k++) run(g, false); return { wave: g.wave, echoes: g.echoes.length, phase: g.phase, boss: g.boss && g.boss.type }; },
    // advance n frames without drawing (segmented capture: replay to a segment start in a fresh browser)
    skip(n) { for (let k = 0; k < n; k++) { run(game, true); cap.frame++; } return cap.frame; },
    step() { run(game, true); R.frame(game, DT, {}); cap.frame++; },
    setBoss(f) { if (game.boss) game.boss.hp = game.boss.maxHp * f; },
    timeline() { return cap.timeline; },
    info() { const g = game; return { wave: g.wave, phase: g.phase, echoes: g.echoes.length, boss: g.boss && g.boss.type, enemies: g.enemies.length }; },
    async audio(dur, tl) { const pcm = await A.renderOffline(tl || cap.timeline, dur); const u8 = new Uint8Array(pcm.buffer); let s = ''; for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000)); return btoa(s); },
  };
}
// test/automation hook (read-only snapshot)
window.__echo = { get state() { return state; }, get game() { return game; }, startRun, pick, fps: () => fpsAvg, R };
