// Canvas 2D renderer: additive neon glow sprites, a spring-mass warp grid, pooled particles,
// trauma-based screen shake and an in-canvas HUD. Reads Game state; never mutates it.
import { W, H, REC_LEN, DT, WAVE_TIME, distToSeg } from './sim.js';
import { isBossWave } from './waves.js';

export const COLORS = {
  drifter: '#ff8a3d', dart: '#ffe14d', splitter: '#ff4fa3', mini: '#ff7ac1', wraith: '#d6c4ff',
  spitter: '#6dff8a', bulwark: '#5c8cff', orb: '#9fe8ff', warden: '#ff5c5c', paradox: '#ff3df0',
  bomber: '#ff5a2a', sniper: '#ff2e63', archivist: '#ffd23f',
};
const TAU = Math.PI * 2;
const MAX_P = 2600;

function hexToRgb(h) { const n = parseInt(h.slice(1), 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; }
export function echoColor(hue, l = 66) { return `hsl(${hue},100%,${l}%)`; }

export class Renderer {
  constructor(canvas) {
    this.c = canvas;
    this.ctx = canvas.getContext('2d', { alpha: false, desynchronized: true });
    this.glows = new Map();
    this.shake = 0; this.flash = 0; this.flashColor = '255,40,80';
    this.texts = [];
    this.banner = null;
    this.trail = []; // player recent path
    // particles: struct of arrays
    this.pn = 0;
    this.px = new Float32Array(MAX_P); this.py = new Float32Array(MAX_P); this.pvx = new Float32Array(MAX_P); this.pvy = new Float32Array(MAX_P);
    this.pl = new Float32Array(MAX_P); this.pml = new Float32Array(MAX_P); this.ps = new Float32Array(MAX_P); this.pk = new Uint8Array(MAX_P);
    this.pc = new Array(MAX_P).fill('#fff'); this.pd = new Float32Array(MAX_P);
    this.rings = [];
    this.lasers = []; this.rewindLine = null; this.cam = { x: 0, y: 0 }; this.after = []; this.standT = 0;
    // warp grid
    this.gs = 50; this.gc = Math.round(W / this.gs) + 1; this.gr = Math.round(H / this.gs) + 1;
    const n = this.gc * this.gr;
    this.gdx = new Float32Array(n); this.gdy = new Float32Array(n); this.gvx = new Float32Array(n); this.gvy = new Float32Array(n);
    this.time = 0;
    this.quality = 1; this.renderScale = 1;
    this.resize();
  }

  resize() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    let w = Math.max(320, window.innerWidth), h = Math.max(240, window.innerHeight);
    let scale = dpr * (this.renderScale || 1);
    // keep the backbuffer under ~3.2 MP so ultrawide/QHD stay smooth on laptops
    const mp = w * h * scale * scale;
    if (mp > 3.2e6) scale *= Math.sqrt(3.2e6 / mp);
    this.c.width = Math.round(w * scale); this.c.height = Math.round(h * scale);
    this.c.style.width = w + 'px'; this.c.style.height = h + 'px';
    this.cssW = w; this.cssH = h; this.bufScale = scale;
    const margin = 40;
    this.view = Math.min(this.c.width / (W + margin * 2), this.c.height / (H + margin * 2 + 50 * scale));
    this.ox = (this.c.width - W * this.view) / 2;
    this.oy = (this.c.height - H * this.view) / 2 + 18 * scale;
    this.vignette = null; this.bgDirty = true;
  }

  // map a CSS-pixel point to world coordinates (for mouse aim)
  toWorld(cx, cy) { return [(cx * this.bufScale - this.ox) / this.view, (cy * this.bufScale - this.oy) / this.view]; }

  glow(color, r = 32) {
    const key = color + r;
    let g = this.glows.get(key);
    if (!g) {
      g = document.createElement('canvas'); g.width = g.height = r * 2;
      const x = g.getContext('2d');
      const grad = x.createRadialGradient(r, r, 0, r, r, r);
      const [R, G, B] = color.startsWith('#') ? hexToRgb(color) : [255, 255, 255];
      grad.addColorStop(0, `rgba(${R},${G},${B},0.9)`);
      grad.addColorStop(0.25, `rgba(${R},${G},${B},0.35)`);
      grad.addColorStop(1, `rgba(${R},${G},${B},0)`);
      x.fillStyle = grad; x.fillRect(0, 0, r * 2, r * 2);
      this.glows.set(key, g);
    }
    return g;
  }
  hglow(hue) { return this.glow(hslHex(hue), 32); }

  // ---------- effects input ----------
  addShake(a) { this.shake = Math.min(1, this.shake + a); }
  particle(kind, x, y, vx, vy, life, size, color, drag = 3) {
    if (this.pn >= MAX_P * this.quality) return;
    const i = this.pn++;
    this.px[i] = x; this.py[i] = y; this.pvx[i] = vx; this.pvy[i] = vy; this.pl[i] = life; this.pml[i] = life;
    this.ps[i] = size; this.pk[i] = kind; this.pc[i] = color; this.pd[i] = drag;
  }
  burst(x, y, color, n, speed = 300, life = 0.5, size = 2) {
    for (let i = 0; i < n; i++) {
      const a = Math.random() * TAU, s = speed * (0.3 + Math.random() * 0.9);
      this.particle(0, x, y, Math.cos(a) * s, Math.sin(a) * s, life * (0.5 + Math.random() * 0.8), size, color);
    }
  }
  puff(x, y, color, n, speed = 80, life = 0.6, size = 18) {
    for (let i = 0; i < n; i++) {
      const a = Math.random() * TAU, s = speed * Math.random();
      this.particle(1, x, y, Math.cos(a) * s, Math.sin(a) * s, life * (0.6 + Math.random() * 0.6), size * (0.6 + Math.random() * 0.8), color, 2);
    }
  }
  ring(x, y, color, r0, r1, life, width = 4) { this.rings.push({ x, y, color, r0, r1, life, ml: life, width }); }
  text(x, y, str, color, size = 18, life = 0.8) { this.texts.push({ x, y, str, color, size, life, ml: life }); if (this.texts.length > 40) this.texts.shift(); }
  warp(x, y, force, radius) {
    const gs = this.gs, r2 = radius * radius;
    const c0 = Math.max(0, Math.floor((x - radius) / gs)), c1 = Math.min(this.gc - 1, Math.ceil((x + radius) / gs));
    const r0 = Math.max(0, Math.floor((y - radius) / gs)), r1 = Math.min(this.gr - 1, Math.ceil((y + radius) / gs));
    for (let r = r0; r <= r1; r++) for (let c = c0; c <= c1; c++) {
      const i = r * this.gc + c, gx = c * gs + this.gdx[i], gy = r * gs + this.gdy[i];
      const dx = gx - x, dy = gy - y, d2 = dx * dx + dy * dy;
      if (d2 < r2 && d2 > 1) { const d = Math.sqrt(d2), f = force * (1 - d / radius) / d; this.gvx[i] += dx * f; this.gvy[i] += dy * f; }
    }
  }
  setBanner(title, sub, color = '#4ff6ff', life = 2.2) { this.banner = { title, sub, color, life, ml: life }; }

  // React to sim events with visuals. Audio has its own consumer.
  handle(ev, g) {
    switch (ev.type) {
      case 'shoot': {
        if (ev.owner === 'p') { const a = ev.a; this.particle(1, ev.x + Math.cos(a) * 20, ev.y + Math.sin(a) * 20, 0, 0, 0.06, 14, g.coreColor || '#4ff6ff', 0); }
        break;
      }
      case 'hit': {
        const col = COLORS[ev.kind] || '#fff';
        this.burst(ev.x, ev.y, ev.by === 'tether' ? '#ffffff' : col, ev.crit ? 7 : 3, ev.crit ? 420 : 260, 0.25, 2);
        if (ev.crit) { this.text(ev.x, ev.y - 16, 'CRIT', '#fff27a', 14, 0.5); }
        this.warp(ev.x, ev.y, 30, 60);
        break;
      }
      case 'kill': {
        const col = COLORS[ev.kind] || '#fff', big = ev.r > 20;
        this.burst(ev.x, ev.y, col, big ? 40 : 18, big ? 520 : 380, 0.6, big ? 3 : 2.2);
        this.burst(ev.x, ev.y, '#ffffff', big ? 10 : 5, 300, 0.25, 1.6);
        this.puff(ev.x, ev.y, col, big ? 6 : 3, 60, 0.5, ev.r * 1.6);
        this.ring(ev.x, ev.y, col, ev.r * 0.5, ev.r * (big ? 5 : 3.2), big ? 0.5 : 0.32, big ? 5 : 3);
        this.warp(ev.x, ev.y, big ? 420 : 200, big ? 260 : 140);
        this.addShake(big ? 0.3 : 0.07);
        { const now = this.time; this.mk = (now - (this.mkT || -9) < 0.3) ? (this.mk || 1) + 1 : 1; this.mkT = now;
          const MK = { 3: 'TRIPLE', 4: 'QUAD', 5: 'PENTA', 7: 'MASSACRE', 10: 'TIME STORM' };
          if (MK[this.mk]) { this.text(ev.x, ev.y - 40, MK[this.mk], '#ff4fd8', 26 + this.mk * 1.5, 1.0); this.addShake(0.15); this.flash = Math.max(this.flash, 0.08); this.flashColor = '255,79,216'; }
          if (ev.combo && ev.combo % 12 === 0) { this.ring(ev.x, ev.y, '#fff27a', 10, 260, 0.45, 4); this.text(ev.x, ev.y - 64, `CHAIN ${ev.combo}`, '#fff27a', 24, 1.1); this.warp(ev.x, ev.y, 600, 300); } }
        if (ev.pts >= 10) this.text(ev.x, ev.y - 10, '+' + ev.pts, ev.combo >= 6 ? '#fff27a' : '#ffffffcc', ev.pts >= 50 ? 20 : 14, 0.7);
        break;
      }
      case 'dissolve': this.puff(ev.x, ev.y, COLORS[ev.kind] || '#fff', 4, 40, 0.7, ev.r * 1.4); this.burst(ev.x, ev.y, '#8be9ff', 6, 120, 0.6, 1.5); break;
      case 'block': this.burst(ev.x, ev.y, '#9fc0ff', 4, 220, 0.18, 1.8); break;
      case 'wallHit': this.burst(ev.x, ev.y, ev.owner === 'e' ? '#c9a2ff' : '#7ff8ff', 3, 160, 0.2, 1.5); this.warp(ev.x, ev.y, 18, 50); break;
      case 'bounce': this.burst(ev.x, ev.y, '#ffffff', 5, 200, 0.2, 1.6); break;
      case 'resonate': this.ring(ev.x, ev.y, '#ffffff', 6, 46, 0.25, 3); this.burst(ev.x, ev.y, '#fff27a', 8, 300, 0.3, 2); break;
      case 'hurt':
        this.addShake(0.75); this.flash = 0.45; this.flashColor = '255,40,80';
        this.burst(ev.x, ev.y, '#ff4060', 30, 500, 0.6, 2.6); this.ring(ev.x, ev.y, '#ff4060', 10, 220, 0.45, 6);
        this.warp(ev.x, ev.y, 700, 320);
        if (ev.brake) { this.ring(ev.x, ev.y, '#8be9ff', 20, 240, 0.8, 3); this.text(ev.x, ev.y - 40, 'TIME BRAKE', '#8be9ff', 18, 1); }
        break;
      case 'death':
        this.addShake(1); this.flash = 0.8; this.flashColor = '255,255,255';
        this.burst(ev.x, ev.y, g.coreColor || '#4ff6ff', 120, 800, 1.4, 3); this.ring(ev.x, ev.y, '#ffffff', 10, 700, 1.1, 8);
        this.warp(ev.x, ev.y, 1600, 600);
        break;
      case 'dash': this.ring(ev.x, ev.y, g.coreColor || '#4ff6ff', 8, 50, 0.25, 3); this.warp(ev.x, ev.y, -160, 140); break;
      case 'nova': this.ring(ev.x, ev.y, '#b8f7ff', 10, ev.r, 0.4, 5); this.warp(ev.x, ev.y, 380, ev.r * 1.4); this.addShake(0.05); break;
      case 'pickup': this.particle(1, ev.x, ev.y, 0, 0, 0.18, 16, '#8bffcf', 0); break;
      case 'spawn': this.ring(ev.x, ev.y, COLORS[ev.kind] || '#fff', 90, 10, 0.6, 2); break;
      case 'spit': this.burst(ev.x, ev.y, COLORS.spitter, 6, 160, 0.25, 2); break;
      case 'dartGo': this.burst(ev.x, ev.y, COLORS.dart, 8, 200, 0.25, 2); break;
      case 'echoLost':
        this.burst(ev.x, ev.y, echoColor(ev.hue), 50, 500, 0.9, 2.4); this.ring(ev.x, ev.y, echoColor(ev.hue), 10, 160, 0.5, 4);
        if (ev.cause !== 'stand') this.text(ev.x, ev.y - 30, `ECHO ${ev.n} ERASED`, echoColor(ev.hue), 18, 1.4); this.addShake(0.3);
        break;
      case 'waveStart': {
        const n = ev.n;
        const sub = ev.boss ? (ev.boss === 'warden' ? 'THE WARDEN — break 4 shield orbs to expose its core' : 'THE PARADOX — it remembers you too')
          : ev.echoes ? `${ev.echoes} echo${ev.echoes > 1 ? 'es' : ''} fight beside you` : 'Survive 20 seconds. This run becomes your first echo.';
        const INTRO_TXT = { dart: 'NEW: DARTS lock a lane, then dash down it', wraith: 'NEW: WRAITHS hunt your echoes, not you', spitter: 'NEW: SPITTERS keep distance and fire triples',
          bomber: 'NEW: BOMBERS arm next to you — or shoot them inside a crowd', splitter: 'NEW: SPLITTERS burst into three', bulwark: 'NEW: BULWARKS block from the front. Flank them with echoes.',
          sniper: 'NEW: SNIPERS track you with a laser — move when it locks' };
        const bossSub = { archivist: 'THE ARCHIVIST — it rewrites your history' };
        this.setBanner(ev.boss ? 'BOSS' : `WAVE ${n}`, bossSub[ev.boss] || (ev.intro ? INTRO_TXT[ev.intro] : sub), ev.boss ? '#ff5c7a' : '#4ff6ff', ev.intro ? 3.0 : 2.4);
        this.trail.length = 0;
        for (const e of g.echoes) {
          const col = echoColor(e.hue);
          this.ring(e.x, e.y, col, 140, 14, 1.0, 3);
          this.text(e.x, e.y - 34, `ECHO ${e.n}`, col, 15, 1.6);
        }
        break;
      }
      case 'waveEnd': this.flash = 0.25; this.flashColor = '120,250,255'; this.warp(W / 2, H / 2, 600, 900);
        this.setBanner('LOOP RECORDED', `ECHO ${g.echoesMade} will replay everything you just did`, '#ff6bd6', 1.6); break;
      case 'bossSpawn': { const BI = { warden: ['THE WARDEN', 'Keeper of the first loop · break its orbs'], paradox: ['THE PARADOX', 'It wears your old loops'], archivist: ['THE ARCHIVIST', 'It rewrites your history'] };
        const bi = BI[ev.kind]; if (bi) this.cine = { t: 0, name: bi[0], sub: bi[1], col: COLORS[ev.kind] || '#ff5c7a' }; this.banner = null; }
        this.addShake(0.6); this.ring(ev.x, ev.y, COLORS[ev.kind], 300, 20, 1.4, 6); break;
      case 'bossPhase': this.addShake(0.7); this.flash = 0.35; this.flashColor = '255,80,200'; this.ring(ev.x, ev.y, '#ffffff', 20, 500, 0.7, 6); this.warp(ev.x, ev.y, 1200, 500);
        if (ev.phase === 2 && g.boss && g.boss.type === 'paradox') this.setBanner('YOUR PAST TURNS', 'Mirrored echoes now hunt you', '#ff3df0', 2.2);
        break;
      case 'shieldDown': this.ring(ev.x, ev.y, '#ffffff', 40, 260, 0.5, 6); this.text(ev.x, ev.y - 80, 'CORE EXPOSED', '#fff27a', 24, 1.6); this.addShake(0.35); break;
      case 'shieldUp': this.ring(ev.x, ev.y, COLORS.orb, 200, 60, 0.5, 4); break;
      case 'bossDown':
        this.addShake(1); this.flash = 0.7; this.flashColor = '255,255,255';
        for (let k = 0; k < 4; k++) this.ring(ev.x, ev.y, k % 2 ? '#ffffff' : COLORS[ev.kind], 20, 300 + k * 180, 0.8 + k * 0.25, 7);
        this.burst(ev.x, ev.y, COLORS[ev.kind], 220, 900, 1.6, 3.5); this.warp(ev.x, ev.y, 2400, 900);
        break;
      case 'teleportWarn': this.ring(ev.x, ev.y, COLORS.paradox, 120, 10, 0.6, 3); break;
      case 'teleport': this.burst(ev.x, ev.y, COLORS.paradox, 40, 400, 0.5, 2.5); this.burst(ev.tx, ev.ty, '#ffffff', 40, 400, 0.5, 2.5); this.warp(ev.tx, ev.ty, 700, 300); break;
      case 'rewind':
        this.ring(ev.fx, ev.fy, '#b8f7ff', 10, ev.r, 0.45, 5); this.burst(ev.fx, ev.fy, '#b8f7ff', 30, 420, 0.5, 2.2);
        this.ring(ev.tx, ev.ty, '#ffffff', 90, 8, 0.35, 3); this.warp(ev.fx, ev.fy, 700, 260); this.addShake(0.25);
        this.rewindLine = { fx: ev.fx, fy: ev.fy, tx: ev.tx, ty: ev.ty, t: 0.35 }; this.flash = 0.18; this.flashColor = '150,240,255';
        break;
      case 'heal': case 'bossHeal': { const p = g.player; this.ring(p.x, p.y, '#ff5c8a', 60, 6, 0.45, 4); this.burst(p.x, p.y, '#ff5c8a', 24, 220, 0.6, 2); this.text(p.x, p.y - 34, '+1 ♥', '#ff8fb0', 22, 1.2); break; }
      case 'swap': {
        const col = echoColor(ev.hue);
        this.ring(ev.fx, ev.fy, col, 10, ev.r, 0.4, 5); this.burst(ev.fx, ev.fy, col, 26, 380, 0.5, 2.2);
        this.ring(ev.tx, ev.ty, '#ffffff', 70, 6, 0.3, 3); this.burst(ev.tx, ev.ty, '#ffffff', 16, 300, 0.4, 2);
        this.rewindLine = { fx: ev.fx, fy: ev.fy, tx: ev.tx, ty: ev.ty, t: 0.35 }; this.warp(ev.tx, ev.ty, 600, 240); this.addShake(0.2);
        for (let k = 0; k <= 6; k++) { const f = k / 6; this.after.push({ x: ev.fx + (ev.tx - ev.fx) * f, y: ev.fy + (ev.ty - ev.fy) * f, a: g.player.aim, t: 0.25 + f * 0.25, ml: 0.5, col }); }
        this.flash = Math.max(this.flash, 0.12); this.flashColor = '200,140,255';
        this.text(ev.tx, ev.ty - 30, 'SWAP', col, 18, 0.6); break;
      }
      case 'echoCombo': {
        const ch = ev.chain, col = ch >= 3 ? '#fff27a' : '#d9a6ff';
        this.comboCall = { t: 0, life: 1.6, title: ch > 1 ? `ECHO COMBO x${ch}` : 'ECHO COMBO', sub: `${ev.kills} kills · swap -${ev.refund.toFixed(1).replace(/\.0$/, '')}s · +${ev.bonus}`, col };
        this.ring(ev.x, ev.y, col, 14, 120 + ch * 30, 0.4, 4); this.flash = Math.max(this.flash, 0.1); this.flashColor = '217,166,255';
        break;
      }
      case 'lastStand': {
        const col = echoColor(ev.hue);
        this.ring(ev.x, ev.y, '#ffffff', 10, 340, 0.8, 8); this.burst(ev.ex, ev.ey, col, 90, 700, 1.1, 3); this.warp(ev.x, ev.y, 1400, 420);
        this.flash = 0.6; this.flashColor = '255,255,255'; this.addShake(0.8);
        // the echo shatters and its pieces fly into you
        for (let k = 0; k < 24; k++) { const a = k / 24 * TAU; this.particle(0, ev.ex + Math.cos(a) * 20, ev.ey + Math.sin(a) * 20, (ev.x - ev.ex) * 1.6 + Math.cos(a) * 120, (ev.y - ev.ey) * 1.6 + Math.sin(a) * 120, 0.6, 3, col); }
        this.ring(ev.ex, ev.ey, col, 60, 4, 0.5, 4); this.after.push({ x: ev.ex, y: ev.ey, a: 0, t: 1.2, ml: 1.2, col, big: true });
        this.standT = 1.6;
        this.setBanner('LAST STAND', `Echo ${ev.n} died in your place`, col, 2.0); break;
      }
      case 'explode': this.ring(ev.x, ev.y, '#ffb347', 10, ev.r, 0.4, 6); this.burst(ev.x, ev.y, '#ff7a2a', 40, 520, 0.6, 2.6); this.puff(ev.x, ev.y, '#ff5a2a', 6, 80, 0.5, 40); this.warp(ev.x, ev.y, 900, 260); this.addShake(0.35); break;
      case 'bombArm': this.ring(ev.x, ev.y, '#ff5a2a', 100, 100, 0.75, 2); break;
      case 'laser': this.lasers.push({ x: ev.x, y: ev.y, a: ev.a, t: 0.25 }); this.addShake(0.2); break;
      case 'absorb': this.ring(ev.x, ev.y, '#ffffff', 4, 28, 0.2, 2); break;
      case 'martyr': this.ring(ev.x, ev.y, echoColor(ev.hue), 10, ev.r, 0.5, 7); this.burst(ev.x, ev.y, echoColor(ev.hue), 60, 600, 0.8, 2.6); this.warp(ev.x, ev.y, 1100, 320); this.addShake(0.45); break;
      case 'beamOn': this.addShake(0.15); break;
      case 'comboEnd': if (ev.combo >= 12) this.text(g.player.x, g.player.y - 50, `${ev.combo} CHAIN`, '#fff27a', 22, 1.2); break;
    }
  }

  // ---------- frame ----------
  frame(g, dt, opts = {}) {
    const ctx = this.ctx, v = this.view;
    this.time += dt;
    this.stepFx(g, dt);
    const cw = this.c.width, ch = this.c.height;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalCompositeOperation = 'source-over';
    ctx.globalAlpha = 1;
    ctx.fillStyle = '#03040b';
    ctx.fillRect(0, 0, cw, ch);
    const sh = this.shake * this.shake * 22 * (opts.reduceShake ? 0.3 : 1);
    const sx = (Math.random() * 2 - 1) * sh, sy = (Math.random() * 2 - 1) * sh;
    const p0 = g.player;
    const tx = g.phase === 'wave' ? Math.cos(p0.aim) * 10 + (p0.x - W / 2) * -0.012 : 0, ty = g.phase === 'wave' ? Math.sin(p0.aim) * 10 + (p0.y - H / 2) * -0.012 : 0;
    this.cam.x += (tx - this.cam.x) * Math.min(1, dt * 4); this.cam.y += (ty - this.cam.y) * Math.min(1, dt * 4);
    ctx.setTransform(v, 0, 0, v, this.ox + (sx - this.cam.x) * v, this.oy + (sy - this.cam.y) * v);

    const P = this.profOn ? performance.now.bind(performance) : null, T0 = P && P();
    // arena floor + nebula, painted into a quarter-res layer and blitted once (6 full-screen fills -> 1)
    if (!this.bg) { this.bg = document.createElement('canvas'); this.bg.width = W / 4; this.bg.height = H / 4; this.bgx = this.bg.getContext('2d'); }
    // low-quality tier: the nebula drifts very slowly, so repaint the quarter-res layer every 3rd frame only
    this.bgN = (this.bgN || 0) + 1;
    const bgKey = `${g.boss ? 1 : 0}:${Math.floor((g.wave - 1) / 3)}`;
    if (this.quality > 0.55 || this.bgN % 3 === 1 || bgKey !== this.bgKey || this.bgDirty) { this.bgKey = bgKey; this.bgDirty = false;
    { const bx = this.bgx; bx.setTransform(0.25, 0, 0, 0.25, 0, 0); bx.globalCompositeOperation = 'source-over';
      if (!this.floorGrad) { this.floorGrad = bx.createRadialGradient(W / 2, H / 2, 50, W / 2, H / 2, W * 0.7); this.floorGrad.addColorStop(0, '#0b1030'); this.floorGrad.addColorStop(1, '#05060f'); }
      bx.fillStyle = this.floorGrad; bx.fillRect(0, 0, W, H); bx.globalCompositeOperation = 'lighter'; this.drawNebula(bx, g); }
    }
    ctx.drawImage(this.bg, 0, 0, W, H);

    ctx.globalCompositeOperation = 'lighter';
    this.drawGrid(ctx, g);
    const T1 = P && P();
    this.drawBorder(ctx, g);
    if (g.phase !== 'intro' || true) {
      this.drawTrails(ctx, g);
      this.drawTethers(ctx, g);
      this.drawHazards(ctx, g, dt);
      this.drawShards(ctx, g);
      this.drawEchoes(ctx, g);
      this.drawEnemies(ctx, g);
      this.drawBullets(ctx, g);
      if (g.phase !== 'dead') this.drawPlayer(ctx, g);
    }
    const T2 = P && P();
    this.drawParticles(ctx);
    ctx.globalCompositeOperation = 'source-over';
    this.drawTexts(ctx);
    const T3 = P && P();

    // screen space
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    const usePost = this.post && this.post.on && this.quality > 0.45;
    if (!usePost && this.quality > 0.6 && !opts.noBloom) this.bloom(ctx, cw, ch);
    if (!usePost) this.drawVignette(ctx);
    const T4 = P && P();
    if (this.flash > 0) {
      ctx.fillStyle = `rgba(${this.flashColor},${Math.min(0.5, this.flash * 0.6)})`;
      ctx.fillRect(0, 0, cw, ch);
    }
    if (!opts.noHud) this.drawHud(ctx, g);
    if (this.banner && !opts.noHud) this.drawBanner(ctx);
    if (this.cine) this.drawCine(ctx, cw, ch, dt);
    if (this.comboCall && !opts.noHud) this.drawComboCall(ctx, cw, ch, dt);
    if (this.standT > 0) { // Last Stand: desaturating white veil + heartbeat ring
      this.standT -= dt; const k = this.standT / 1.6;
      ctx.globalCompositeOperation = 'saturation'; ctx.globalAlpha = k * 0.8; ctx.fillStyle = '#808080'; ctx.fillRect(0, 0, cw, ch);
      ctx.globalCompositeOperation = 'source-over'; ctx.globalAlpha = 1;
    }
    const T5 = P && P();
    if (this.post) { const wantPost = this.quality > 0.45 && !this.lowFx; if (this.post.on !== wantPost) this.post.setVisible(wantPost); if (this.post.on) this.post.draw(dt, this.shake + this.flash); }
    if (P) { const T6 = P(); if (!(this.post && this.post.on)) this.ctx.getImageData(0, 0, 1, 1); // force the 2D raster so its cost is measured
      const T7 = P(), pr = this.prof || (this.prof = { bg: [], world: [], fx: [], bloom: [], hud: [], post: [], raster: [] });
      pr.bg.push(T1 - T0); pr.world.push(T2 - T1); pr.fx.push(T3 - T2); pr.bloom.push(T4 - T3); pr.hud.push(T5 - T4); pr.post.push(T6 - T5); pr.raster.push(T7 - T6); }
  }
  // Echo Combo callout: big centered title in the upper third, punchy overshoot scale + glow burst.
  drawComboCall(ctx, cw, ch, dt) {
    const c = this.comboCall; c.t += dt;
    if (c.t > c.life) { this.comboCall = null; return; }
    const ui = Math.max(0.6, Math.min(1.6, ch / 720));
    const inT = Math.min(1, c.t / 0.28), outT = Math.max(0, Math.min(1, (c.life - c.t) / 0.35));
    // overshoot ease
    const e = 1 + 2.2 * Math.pow(inT - 1, 3) + 1.2 * Math.pow(inT - 1, 2);
    const scale = (0.4 + 0.6 * e) * (1 + 0.08 * (1 - outT));
    const cx = cw / 2, cy = ch * 0.27 - (1 - outT) * 20 * ui;
    ctx.save();
    ctx.globalAlpha = outT;
    ctx.translate(cx, cy); ctx.scale(scale, scale);
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    const size = 64 * ui;
    ctx.font = `900 ${size}px system-ui, "Segoe UI", sans-serif`;
    // glow burst: strongest right after the pop
    const glow = 28 + 40 * Math.max(0, 1 - c.t / 0.5);
    ctx.shadowColor = c.col; ctx.shadowBlur = glow * ui;
    ctx.lineWidth = 10 * ui; ctx.strokeStyle = 'rgba(5,4,20,0.85)'; ctx.lineJoin = 'round';
    ctx.strokeText(c.title, 0, 0);
    ctx.fillStyle = '#ffffff'; ctx.fillText(c.title, 0, 0);
    ctx.shadowBlur = glow * 0.6 * ui; ctx.fillStyle = c.col; ctx.fillText(c.title, 0, 0);
    ctx.shadowBlur = 0;
    // side streaks
    const w = ctx.measureText(c.title).width / 2, st = (60 + 120 * inT) * ui;
    ctx.strokeStyle = c.col; ctx.lineWidth = 3 * ui; ctx.globalAlpha = outT * 0.8;
    for (const sgn of [-1, 1]) { ctx.beginPath(); ctx.moveTo(sgn * (w + 18 * ui), 0); ctx.lineTo(sgn * (w + 18 * ui + st), 0); ctx.stroke(); }
    ctx.globalAlpha = outT;
    ctx.font = `800 ${22 * ui}px system-ui, "Segoe UI", sans-serif`;
    ctx.lineWidth = 6 * ui; ctx.strokeText(c.sub, 0, size * 0.78);
    ctx.fillStyle = '#ffffff'; ctx.fillText(c.sub, 0, size * 0.78);
    ctx.restore();
    ctx.globalAlpha = 1; ctx.textBaseline = 'alphabetic';
  }

  // Boss intro: letterbox bars + name card, ~2.6 s.
  drawCine(ctx, cw, ch, dt) {
    const c = this.cine; c.t += dt; const T = 2.6;
    if (c.t > T) { this.cine = null; return; }
    const k = Math.min(1, c.t / 0.35, (T - c.t) / 0.4), bar = ch * 0.11 * k;
    ctx.fillStyle = '#000'; ctx.fillRect(0, 0, cw, bar); ctx.fillRect(0, ch - bar, cw, bar);
    const u = ch / 900, x = cw / 2, y = ch * 0.42, slide = (1 - Math.min(1, c.t / 0.5)) * 120 * u;
    ctx.globalAlpha = k; ctx.textAlign = 'center';
    ctx.fillStyle = c.col; ctx.fillRect(x - 260 * u * k, y + 18 * u, 520 * u * k, 3 * u);
    ctx.font = `900 ${84 * u}px system-ui, sans-serif`; ctx.shadowColor = c.col; ctx.shadowBlur = 30 * u;
    ctx.fillStyle = '#ffffff'; ctx.fillText(c.name, x - slide, y);
    ctx.shadowBlur = 0; ctx.font = `700 ${24 * u}px system-ui, sans-serif`; ctx.fillStyle = c.col; ctx.fillText(c.sub.toUpperCase(), x + slide, y + 56 * u);
    ctx.globalAlpha = 1;
  }
  setRenderScale(s) { s = Math.max(0.3, Math.min(1, s)); if (Math.abs(s - this.renderScale) < 0.01) return; this.renderScale = s; this.resize(); }

  stepFx(g, dt) {
    this.shake = Math.max(0, this.shake - dt * 1.8);
    this.flash = Math.max(0, this.flash - dt * 1.6);
    if (this.banner) { this.banner.life -= dt; if (this.banner.life <= 0) this.banner = null; }
    // particles
    let n = this.pn;
    for (let i = 0; i < n; i++) {
      this.pl[i] -= dt;
      if (this.pl[i] <= 0) {
        n--;
        this.px[i] = this.px[n]; this.py[i] = this.py[n]; this.pvx[i] = this.pvx[n]; this.pvy[i] = this.pvy[n];
        this.pl[i] = this.pl[n]; this.pml[i] = this.pml[n]; this.ps[i] = this.ps[n]; this.pk[i] = this.pk[n]; this.pc[i] = this.pc[n]; this.pd[i] = this.pd[n];
        i--; continue;
      }
      const d = Math.exp(-this.pd[i] * dt);
      this.pvx[i] *= d; this.pvy[i] *= d;
      this.px[i] += this.pvx[i] * dt; this.py[i] += this.pvy[i] * dt;
    }
    this.pn = n;
    for (const r of this.rings) r.life -= dt;
    this.rings = this.rings.filter(r => r.life > 0);
    for (const t of this.texts) { t.life -= dt; t.y -= 40 * dt; }
    this.texts = this.texts.filter(t => t.life > 0);
    // grid springs
    const k = 38, damp = Math.exp(-5.5 * dt);
    const N = this.gdx.length;
    for (let i = 0; i < N; i++) {
      this.gvx[i] = (this.gvx[i] - this.gdx[i] * k * dt) * damp;
      this.gvy[i] = (this.gvy[i] - this.gdy[i] * k * dt) * damp;
      this.gdx[i] += this.gvx[i] * dt; this.gdy[i] += this.gvy[i] * dt;
    }
    // player moves leave a gentle wake in the grid
    const p = g.player;
    if (g.phase === 'wave' && Math.abs(p.vx) + Math.abs(p.vy) > 50) this.warp(p.x, p.y, -6, 70);
    if (g.phase === 'wave') {
      this.trail.push(p.x, p.y);
      if (this.trail.length > 240) this.trail.splice(0, 2);
      // engine exhaust
      const sp = Math.hypot(p.vx, p.vy);
      if (sp > 60 && Math.random() < 0.7) {
        const a = Math.atan2(p.vy, p.vx) + Math.PI + (Math.random() - 0.5) * 0.6;
        this.particle(0, p.x + Math.cos(a) * 10, p.y + Math.sin(a) * 10, Math.cos(a) * 160, Math.sin(a) * 160, 0.25, 1.6, g.coreColor || '#4ff6ff');
      }
    }
  }

  // Slow drifting colour clouds behind the grid; palette shifts with the wave and with bosses.
  drawNebula(ctx, g) {
    const t = this.time * 0.05;
    const pal = g.boss ? ['#ff2a55', '#7a1bff', '#ff3df0'] : [['#1b5cff', '#00c2ff', '#7a1bff'], ['#00c2ff', '#00ff9d', '#1b5cff'], ['#7a1bff', '#ff3df0', '#1b5cff']][Math.floor((g.wave - 1) / 3) % 3];
    ctx.globalAlpha = 0.13;
    for (let i = 0; i < 5; i++) {
      const x = W * (0.5 + 0.42 * Math.sin(t * (1 + i * 0.3) + i * 2.1)), y = H * (0.5 + 0.4 * Math.cos(t * (0.8 + i * 0.25) + i * 1.3));
      const r = 380 + 120 * Math.sin(t * 2 + i);
      ctx.drawImage(this.glow(pal[i % 3], 64), x - r, y - r, r * 2, r * 2);
    }
    ctx.globalAlpha = 1;
  }

  drawGrid(ctx, g) {
    const gs = this.gs, gc = this.gc, gr = this.gr;
    const intensity = 0.15 + Math.min(0.12, g.echoes.length * 0.03);
    ctx.lineWidth = 1.2;
    ctx.strokeStyle = `rgba(70,120,255,${intensity})`;
    ctx.beginPath();
    for (let r = 0; r < gr; r++) {
      for (let c = 0; c < gc; c++) {
        const i = r * gc + c, x = c * gs + this.gdx[i], y = r * gs + this.gdy[i];
        if (c === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
      }
    }
    for (let c = 0; c < gc; c++) {
      for (let r = 0; r < gr; r++) {
        const i = r * gc + c, x = c * gs + this.gdx[i], y = r * gs + this.gdy[i];
        if (r === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
      }
    }
    ctx.stroke();
  }

  drawBorder(ctx, g) {
    const t = this.time;
    const col = g.boss ? '255,80,120' : '80,230,255';
    ctx.lineWidth = 3;
    ctx.strokeStyle = `rgba(${col},${0.55 + Math.sin(t * 3) * 0.15})`;
    ctx.strokeRect(0, 0, W, H);
    ctx.lineWidth = 12;
    ctx.strokeStyle = `rgba(${col},0.07)`;
    ctx.strokeRect(-4, -4, W + 8, H + 8);
    // wave progress runs around the border
    if (g.phase === 'wave' && !isBossWave(g.wave)) {
      const f = Math.min(1, g.waveT / (g.waveDur || WAVE_TIME)), per = 2 * (W + H), L = per * f;
      ctx.lineWidth = 4; ctx.strokeStyle = 'rgba(160,255,255,0.8)';
      ctx.beginPath(); ctx.moveTo(0, 0);
      const pts = [[W, 0], [W, H], [0, H], [0, 0]]; let acc = 0, px = 0, py = 0;
      for (const [x, y] of pts) {
        const seg = Math.hypot(x - px, y - py);
        if (acc + seg >= L) { const k = (L - acc) / seg; ctx.lineTo(px + (x - px) * k, py + (y - py) * k); break; }
        ctx.lineTo(x, y); acc += seg; px = x; py = y;
      }
      ctx.stroke();
    }
  }

  drawTrails(ctx, g) {
    // the path you are recording right now (your next echo)
    const tr = this.trail;
    if (tr.length > 4) {
      ctx.lineWidth = 2; ctx.lineCap = 'round';
      const n = tr.length / 2;
      for (let i = 1; i < n; i++) {
        const a = i / n;
        ctx.strokeStyle = `rgba(120,240,255,${a * 0.22})`;
        ctx.beginPath(); ctx.moveTo(tr[(i - 1) * 2], tr[(i - 1) * 2 + 1]); ctx.lineTo(tr[i * 2], tr[i * 2 + 1]); ctx.stroke();
      }
    }
    for (const t of g.trails) {
      const gl = this.glow('#ff9a3d');
      const s = t.r * 2.4 * (0.6 + t.t * 0.4);
      ctx.globalAlpha = Math.min(1, t.t);
      ctx.drawImage(gl, t.x - s, t.y - s, s * 2, s * 2);
    }
    ctx.globalAlpha = 1;
  }

  drawTethers(ctx, g) {
    const segs = g.tetherSegments();
    if (!segs.length) return;
    const t = this.time, lvl = g.stats.tether;
    for (const s of segs) {
      const [ax, ay, bx, by, chain] = s;
      const len = Math.hypot(bx - ax, by - ay);
      if (len < 2) continue;
      const nx = -(by - ay) / len, ny = (bx - ax) / len;
      // outer glow
      ctx.lineCap = 'round';
      ctx.strokeStyle = chain ? 'rgba(255,120,240,0.16)' : 'rgba(80,240,255,0.18)';
      ctx.lineWidth = 16 + lvl * 5;
      ctx.beginPath(); ctx.moveTo(ax, ay); ctx.lineTo(bx, by); ctx.stroke();
      // jittery electric core
      ctx.strokeStyle = chain ? 'rgba(255,170,250,0.85)' : 'rgba(190,255,255,0.9)';
      ctx.lineWidth = 1.5 + lvl;
      ctx.beginPath(); ctx.moveTo(ax, ay);
      const steps = Math.max(4, Math.floor(len / 28));
      for (let i = 1; i < steps; i++) {
        const k = i / steps, j = Math.sin(t * 40 + i * 7.3) * (5 + lvl * 2) * Math.sin(k * Math.PI);
        ctx.lineTo(ax + (bx - ax) * k + nx * j, ay + (by - ay) * k + ny * j);
      }
      ctx.lineTo(bx, by); ctx.stroke();
    }
  }

  drawHazards(ctx, g, dt) {
    const t = this.time;
    for (const bm of g.beams) {
      const ex = bm.x + Math.cos(bm.a) * 2400, ey = bm.y + Math.sin(bm.a) * 2400;
      ctx.lineCap = 'round';
      if (bm.state === 0) { ctx.strokeStyle = `rgba(255,210,63,${0.25 + 0.25 * Math.sin(t * 30)})`; ctx.lineWidth = 2; ctx.setLineDash([14, 10]); ctx.beginPath(); ctx.moveTo(bm.x, bm.y); ctx.lineTo(ex, ey); ctx.stroke(); ctx.setLineDash([]); }
      else if (bm.state === 1) {
        ctx.strokeStyle = 'rgba(255,190,60,0.22)'; ctx.lineWidth = 46; ctx.beginPath(); ctx.moveTo(bm.x, bm.y); ctx.lineTo(ex, ey); ctx.stroke();
        ctx.strokeStyle = 'rgba(255,230,140,0.85)'; ctx.lineWidth = 12 + Math.sin(t * 50) * 2; ctx.beginPath(); ctx.moveTo(bm.x, bm.y); ctx.lineTo(ex, ey); ctx.stroke();
        ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 3; ctx.beginPath(); ctx.moveTo(bm.x, bm.y); ctx.lineTo(ex, ey); ctx.stroke();
      }
    }
    for (const e of g.enemies) if (e.type === 'sniper' && e.state === 1 && e.spawnT <= 0) {
      const locked = e.stateT <= 0.6;
      ctx.strokeStyle = locked ? `rgba(255,255,255,${0.6 + 0.4 * Math.sin(t * 60)})` : 'rgba(255,46,99,0.45)'; ctx.lineWidth = locked ? 2.5 : 1.2;
      ctx.beginPath(); ctx.moveTo(e.x, e.y); ctx.lineTo(e.x + Math.cos(e.face) * 2400, e.y + Math.sin(e.face) * 2400); ctx.stroke();
    }
    for (const l of this.lasers) {
      l.t -= dt; const k = Math.max(0, l.t / 0.25);
      ctx.strokeStyle = `rgba(255,46,99,${0.5 * k})`; ctx.lineWidth = 24 * k; ctx.beginPath(); ctx.moveTo(l.x, l.y); ctx.lineTo(l.x + Math.cos(l.a) * 2400, l.y + Math.sin(l.a) * 2400); ctx.stroke();
      ctx.strokeStyle = `rgba(255,255,255,${k})`; ctx.lineWidth = 4 * k; ctx.stroke();
    }
    this.lasers = this.lasers.filter(l => l.t > 0);
    if (g.ghost && g.ghost.on > 0) {
      const gh = g.ghost;
      ctx.globalAlpha = gh.on * 0.8; ctx.drawImage(this.glow('#ffd23f', 32), gh.x - 34, gh.y - 34, 68, 68);
      ctx.globalAlpha = gh.on; ctx.strokeStyle = '#ffd23f'; ctx.lineWidth = 2.5; this.shipPath(ctx, gh.x, gh.y, g.player.aim, 14); ctx.stroke();
      ctx.font = 'bold 11px system-ui, sans-serif'; ctx.textAlign = 'center'; ctx.fillStyle = '#ffd23f'; ctx.fillText('YOU, 1.5s AGO', gh.x, gh.y - 22);
      ctx.globalAlpha = 1;
    }
    for (const af of this.after) {
      af.t -= dt; if (af.t <= 0) continue; const k = af.t / af.ml;
      ctx.globalAlpha = k * 0.7; ctx.strokeStyle = af.col; ctx.lineWidth = 2;
      this.shipPath(ctx, af.x, af.y, af.a, af.big ? 14 + (1 - k) * 30 : 13); ctx.stroke();
      ctx.drawImage(this.glow(af.col, 32), af.x - 22, af.y - 22, 44, 44);
    }
    ctx.globalAlpha = 1; this.after = this.after.filter(a => a.t > 0);
    if (this.rewindLine) {
      const r = this.rewindLine; r.t -= dt;
      ctx.strokeStyle = `rgba(184,247,255,${Math.max(0, r.t / 0.35)})`; ctx.lineWidth = 6; ctx.setLineDash([4, 8]);
      ctx.beginPath(); ctx.moveTo(r.fx, r.fy); ctx.lineTo(r.tx, r.ty); ctx.stroke(); ctx.setLineDash([]);
      if (r.t <= 0) this.rewindLine = null;
    }
  }

  drawShards(ctx, g) {
    const gl = this.glow('#5dffc0', 16);
    ctx.fillStyle = '#d8fff0';
    for (const s of g.shards) {
      const blink = s.t > 11 ? (Math.sin(s.t * 20) > 0 ? 1 : 0.25) : 1;
      ctx.globalAlpha = blink;
      ctx.drawImage(gl, s.x - 14, s.y - 14, 28, 28);
      const r = 4, a = s.t * 4;
      ctx.beginPath();
      ctx.moveTo(s.x + Math.cos(a) * r, s.y + Math.sin(a) * r);
      ctx.lineTo(s.x + Math.cos(a + 2.1) * r * 0.6, s.y + Math.sin(a + 2.1) * r * 0.6);
      ctx.lineTo(s.x + Math.cos(a + Math.PI) * r, s.y + Math.sin(a + Math.PI) * r);
      ctx.lineTo(s.x + Math.cos(a + 4.2) * r * 0.6, s.y + Math.sin(a + 4.2) * r * 0.6);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
  }

  shipPath(ctx, x, y, a, r) {
    ctx.beginPath();
    ctx.moveTo(x + Math.cos(a) * r * 1.35, y + Math.sin(a) * r * 1.35);
    ctx.lineTo(x + Math.cos(a + 2.35) * r, y + Math.sin(a + 2.35) * r);
    ctx.lineTo(x + Math.cos(a + Math.PI) * r * 0.45, y + Math.sin(a + Math.PI) * r * 0.45);
    ctx.lineTo(x + Math.cos(a - 2.35) * r, y + Math.sin(a - 2.35) * r);
    ctx.closePath();
  }

  drawEchoes(ctx, g) {
    const playing = g.phase === 'wave';
    for (const e of g.echoes) {
      const col = echoColor(e.hue), hex = hslHex(e.hue);
      // future path preview: where this echo will be over the next 1.2 s
      if (playing) {
        const i0 = Math.floor(g.waveT / DT);
        ctx.fillStyle = col;
        for (let k = 6; k <= 72; k += 6) {
          const i = (i0 + k) % e.len;
          ctx.globalAlpha = 0.35 * (1 - k / 80);
          ctx.fillRect(e.rec.x[i] - 1.5, e.rec.y[i] - 1.5, 3, 3);
        }
        // afterimages
        for (let k = 3; k <= 12; k += 3) {
          const i = (i0 - k + e.len) % e.len;
          ctx.globalAlpha = 0.12 * (1 - k / 14);
          ctx.strokeStyle = col; ctx.lineWidth = 2;
          this.shipPath(ctx, e.rec.x[i], e.rec.y[i], e.rec.a[i], 13); ctx.stroke();
        }
      }
      const flick = 0.75 + Math.sin(this.time * 9 + e.n) * 0.12;
      ctx.globalAlpha = 0.8 * flick;
      ctx.drawImage(this.glow(hex, 32), e.x - 38, e.y - 38, 76, 76);
      ctx.globalAlpha = flick;
      ctx.strokeStyle = col; ctx.lineWidth = 2.6;
      this.shipPath(ctx, e.x, e.y, e.aim, 14); ctx.stroke();
      ctx.globalAlpha = 0.4; ctx.fillStyle = col; ctx.fill();
      ctx.globalAlpha = 0.9;
      ctx.font = 'bold 11px system-ui, sans-serif'; ctx.textAlign = 'center';
      ctx.fillText(String(e.n), e.x, e.y - 22);
      // threatened by a wraith?
      for (const en of g.enemies) if (en.type === 'wraith' && en.target === e.id) {
        const d = Math.hypot(en.x - e.x, en.y - e.y);
        if (d < 260) { ctx.strokeStyle = '#ff6b9a'; ctx.globalAlpha = 0.5 + 0.5 * Math.sin(this.time * 18); ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(e.x, e.y, 24, 0, TAU); ctx.stroke(); }
      }
    }
    for (const s of g.shadows) {
      ctx.globalAlpha = 0.6;
      ctx.drawImage(this.glow('#ff2050', 32), s.x - 30, s.y - 30, 60, 60);
      ctx.globalAlpha = 1; ctx.strokeStyle = '#ff5c8a'; ctx.lineWidth = 2.2;
      this.shipPath(ctx, s.x, s.y, Math.atan2(g.player.y - s.y, g.player.x - s.x), 13); ctx.stroke();
    }
    ctx.globalAlpha = 1;
  }

  drawEnemies(ctx, g) {
    const t = this.time, p = g.player;
    for (const e of g.enemies) {
      const col = COLORS[e.type] || '#fff';
      if (e.spawnT > 0) {
        const k = Math.max(0, e.spawnT / 0.75);
        ctx.strokeStyle = col; ctx.globalAlpha = 0.8 * (1 - k * 0.5); ctx.lineWidth = 2;
        ctx.setLineDash([6, 6]); ctx.lineDashOffset = -t * 40;
        ctx.beginPath(); ctx.arc(e.x, e.y, e.r * (1 + k * 2.5), 0, TAU); ctx.stroke();
        ctx.setLineDash([]); ctx.globalAlpha = 1;
        continue;
      }
      const hit = e.flash > 0;
      const glowR = e.r * (e.boss ? 3.4 : 3);
      ctx.globalAlpha = e.type === 'wraith' ? 0.4 + 0.2 * Math.sin(t * 7 + e.id) : 0.75;
      ctx.drawImage(this.glow(col), e.x - glowR, e.y - glowR, glowR * 2, glowR * 2);
      ctx.globalAlpha = 1;
      ctx.strokeStyle = hit ? '#ffffff' : col;
      ctx.fillStyle = hit ? 'rgba(255,255,255,0.85)' : col.length === 7 ? col + '33' : col;
      ctx.lineWidth = e.boss ? 4 : 2.5;
      const r = e.r, x = e.x, y = e.y;
      switch (e.type) {
        case 'drifter': {
          const a = t * 2 + e.id;
          poly(ctx, x, y, r, 4, a); ctx.fill(); ctx.stroke();
          poly(ctx, x, y, r * 0.45, 4, -a); ctx.stroke();
          break;
        }
        case 'mini': poly(ctx, x, y, r, 4, t * 5 + e.id); ctx.fill(); ctx.stroke(); break;
        case 'dart': {
          const a = e.face;
          if (e.state === 1) { // telegraph lane
            ctx.strokeStyle = `rgba(255,225,77,${0.25 + 0.35 * Math.sin(t * 30)})`; ctx.lineWidth = r * 1.4;
            ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + Math.cos(a) * 270, y + Math.sin(a) * 270); ctx.stroke();
            ctx.lineWidth = 2.5; ctx.strokeStyle = hit ? '#fff' : col;
          }
          ctx.beginPath();
          ctx.moveTo(x + Math.cos(a) * r * 1.6, y + Math.sin(a) * r * 1.6);
          ctx.lineTo(x + Math.cos(a + 2.6) * r, y + Math.sin(a + 2.6) * r);
          ctx.lineTo(x + Math.cos(a + Math.PI) * r * 0.2, y + Math.sin(a + Math.PI) * r * 0.2);
          ctx.lineTo(x + Math.cos(a - 2.6) * r, y + Math.sin(a - 2.6) * r);
          ctx.closePath(); ctx.fill(); ctx.stroke();
          break;
        }
        case 'splitter': {
          poly(ctx, x, y, r, 4, Math.PI / 4 + Math.sin(t * 2 + e.id) * 0.3); ctx.fill(); ctx.stroke();
          for (let k = 0; k < 3; k++) { const a = t * 1.5 + k * 2.094; poly(ctx, x + Math.cos(a) * r * 0.42, y + Math.sin(a) * r * 0.42, r * 0.28, 4, a); ctx.stroke(); }
          break;
        }
        case 'wraith': {
          ctx.globalAlpha = 0.6 + 0.3 * Math.sin(t * 7 + e.id);
          ctx.beginPath();
          for (let k = 0; k <= 16; k++) {
            const a = (k / 16) * TAU, rr = r * (1 + 0.18 * Math.sin(a * 5 + t * 8));
            k ? ctx.lineTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr) : ctx.moveTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr);
          }
          ctx.fill(); ctx.stroke();
          ctx.globalAlpha = 1; ctx.fillStyle = '#ff6b9a';
          const ang = Math.atan2(e.vy, e.vx);
          ctx.beginPath(); ctx.arc(x + Math.cos(ang) * r * 0.35, y + Math.sin(ang) * r * 0.35, 3.5, 0, TAU); ctx.fill();
          break;
        }
        case 'spitter': {
          poly(ctx, x, y, r, 6, t * 0.8 + e.id); ctx.fill(); ctx.stroke();
          if (e.state === 1) { ctx.globalAlpha = 0.8; ctx.drawImage(this.glow('#ffffff'), x - r * 2, y - r * 2, r * 4, r * 4); ctx.globalAlpha = 1; }
          ctx.beginPath(); ctx.arc(x, y, r * 0.35, 0, TAU); ctx.stroke();
          break;
        }
        case 'bomber': {
          const armed = e.state === 1, pulse = armed ? 1 + 0.25 * Math.sin(t * 40) : 1;
          ctx.beginPath(); ctx.arc(x, y, r * pulse, 0, TAU); ctx.fill(); ctx.stroke();
          for (let k = 0; k < 6; k++) { const a = t * 3 + k * 1.047; ctx.beginPath(); ctx.moveTo(x + Math.cos(a) * r, y + Math.sin(a) * r); ctx.lineTo(x + Math.cos(a) * r * 1.45, y + Math.sin(a) * r * 1.45); ctx.stroke(); }
          if (armed) { ctx.strokeStyle = `rgba(255,90,42,${0.5 + 0.5 * Math.sin(t * 40)})`; ctx.lineWidth = 3; ctx.beginPath(); ctx.arc(x, y, 100 * (1 - e.stateT / 0.75), 0, TAU); ctx.stroke(); }
          break;
        }
        case 'sniper': {
          const a = e.face || 0;
          poly(ctx, x, y, r, 3, a); ctx.fill(); ctx.stroke();
          ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + Math.cos(a) * r * 1.9, y + Math.sin(a) * r * 1.9); ctx.lineWidth = 4; ctx.stroke(); ctx.lineWidth = 2.5;
          break;
        }
        case 'archivist': {
          const a = t * 0.4;
          poly(ctx, x, y, r, 12, a); ctx.fill(); ctx.stroke();
          ctx.setLineDash([10, 8]); ctx.lineDashOffset = t * 40; ctx.beginPath(); ctx.arc(x, y, r * 0.72, 0, TAU); ctx.stroke(); ctx.setLineDash([]);
          // tape reels
          for (const sx of [-1, 1]) { ctx.beginPath(); ctx.arc(x + sx * r * 0.36, y, r * 0.22, 0, TAU); ctx.stroke(); for (let k = 0; k < 3; k++) { const q = -t * 4 * sx + k * 2.09; ctx.beginPath(); ctx.moveTo(x + sx * r * 0.36, y); ctx.lineTo(x + sx * r * 0.36 + Math.cos(q) * r * 0.2, y + Math.sin(q) * r * 0.2); ctx.stroke(); } }
          ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.arc(x, y + r * 0.45, 5 + 2 * Math.sin(t * 8), 0, TAU); ctx.fill();
          break;
        }
        case 'bulwark': {
          poly(ctx, x, y, r, 8, t * 0.3); ctx.fill(); ctx.stroke();
          ctx.lineWidth = 7; ctx.strokeStyle = hit ? '#fff' : '#a8c4ff';
          ctx.beginPath(); ctx.arc(x, y, r + 9, e.face - 1.0, e.face + 1.0); ctx.stroke();
          ctx.lineWidth = 2.5;
          break;
        }
        case 'orb': {
          ctx.beginPath(); ctx.arc(x, y, r, 0, TAU); ctx.fill(); ctx.stroke();
          if (e.parent && !e.parent.dead && e.parent.shielded) {
            ctx.strokeStyle = 'rgba(159,232,255,0.35)'; ctx.lineWidth = 2;
            ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(e.parent.x, e.parent.y); ctx.stroke();
          }
          break;
        }
        case 'warden': {
          const a = t * 0.6;
          poly(ctx, x, y, r, 8, a); ctx.fill(); ctx.stroke();
          poly(ctx, x, y, r * 0.66, 8, -a * 1.5); ctx.stroke();
          ctx.fillStyle = e.shielded ? '#9fe8ff' : '#ffffff';
          ctx.beginPath(); ctx.arc(x, y, r * (e.shielded ? 0.22 : 0.32 + 0.05 * Math.sin(t * 20)), 0, TAU); ctx.fill();
          if (e.shielded) { ctx.strokeStyle = 'rgba(159,232,255,0.5)'; ctx.lineWidth = 3; ctx.beginPath(); ctx.arc(x, y, r + 14, 0, TAU); ctx.stroke(); }
          break;
        }
        case 'paradox': {
          const a = t;
          for (let k = 0; k < 3; k++) { poly(ctx, x, y, r * (1 - k * 0.25), 3, a * (k % 2 ? -1 : 1) + k); ctx.stroke(); }
          ctx.fillStyle = '#ffffff'; ctx.beginPath(); ctx.arc(x, y, 10 + 4 * Math.sin(t * 9), 0, TAU); ctx.fill();
          if (e.tpTarget) { ctx.strokeStyle = 'rgba(255,61,240,0.6)'; ctx.setLineDash([8, 8]); ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(e.tpTarget.x, e.tpTarget.y); ctx.stroke(); ctx.setLineDash([]); }
          break;
        }
      }
      if (e.tetherFx > 0) { e.tetherFx -= 1 / 60; ctx.globalAlpha = 0.6; ctx.drawImage(this.glow('#ffffff', 16), x - r, y - r, r * 2, r * 2); ctx.globalAlpha = 1; }
      if (!e.boss && e.hp < e.maxHp && e.maxHp > 8) {
        ctx.fillStyle = 'rgba(255,255,255,0.15)'; ctx.fillRect(x - r, y + r + 6, r * 2, 3);
        ctx.fillStyle = col; ctx.fillRect(x - r, y + r + 6, r * 2 * Math.max(0, e.hp / e.maxHp), 3);
      }
    }
  }

  drawBullets(ctx, g) {
    const core = g.coreColor || '#4ff6ff';
    const pg = this.glow(core, 16);
    for (const b of g.bullets) {
      const isE = b.owner === 'e';
      const sp = Math.hypot(b.vx, b.vy) || 1, ux = b.vx / sp, uy = b.vy / sp;
      const len = Math.min(26, sp * 0.022) + b.r;
      const gr = b.r * (b.res ? 5 : 3.6);
      ctx.globalAlpha = isE ? 0.5 : 0.8;
      ctx.drawImage(isE ? this.glow('#c48bff', 16) : b.res ? this.glow('#fff27a', 16) : pg, b.x - gr, b.y - gr, gr * 2, gr * 2);
      ctx.globalAlpha = 1;
      ctx.strokeStyle = isE ? '#e4ccff' : b.res ? '#fffbd0' : '#e9ffff';
      ctx.lineWidth = b.r * 0.9; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(b.x - ux * len, b.y - uy * len); ctx.lineTo(b.x, b.y); ctx.stroke();
    }
    const eg = this.glow('#ff3a6a', 16), bg = this.glow('#ff9d2e', 16);
    for (const b of g.ebullets) {
      const s = b.r * 3.2;
      ctx.drawImage(b.kind === 'big' ? bg : eg, b.x - s, b.y - s, s * 2, s * 2);
      ctx.fillStyle = '#fff0f4';
      ctx.beginPath(); ctx.arc(b.x, b.y, b.r * 0.55, 0, TAU); ctx.fill();
    }
  }

  drawPlayer(ctx, g) {
    const p = g.player, col = g.coreColor || '#4ff6ff';
    if (g.phase === 'intro') {
      const k = Math.max(0, g.phaseT / 1.25);
      ctx.strokeStyle = col; ctx.globalAlpha = 0.7; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.arc(p.x, p.y, 20 + k * 120, 0, TAU); ctx.stroke(); ctx.globalAlpha = 1;
    }
    const blink = p.inv > 0 && g.phase === 'wave' && Math.floor(this.time * 20) % 2 === 0;
    ctx.globalAlpha = blink ? 0.35 : 0.9;
    ctx.drawImage(this.glow(col, 32), p.x - 40, p.y - 40, 80, 80);
    ctx.globalAlpha = blink ? 0.4 : 1;
    ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 2.5;
    this.shipPath(ctx, p.x, p.y, p.aim, 14);
    ctx.fillStyle = col; ctx.fill(); ctx.stroke();
    if (p.synced > 0) { p.synced -= 1 / 60; ctx.strokeStyle = 'rgba(255,242,122,0.7)'; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(p.x, p.y, 30, 0, TAU); ctx.stroke(); }
    // dash cooldown ring
    if (p.dashCd > 0) {
      ctx.strokeStyle = 'rgba(255,255,255,0.35)'; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.arc(p.x, p.y, 24, -Math.PI / 2, -Math.PI / 2 + TAU * (1 - p.dashCd / 0.9)); ctx.stroke();
    }
    ctx.globalAlpha = 1;
    // magnet radius hint while shards are around
    if (g.shards.length) { ctx.strokeStyle = 'rgba(93,255,192,0.08)'; ctx.lineWidth = 1; ctx.beginPath(); ctx.arc(p.x, p.y, g.stats.magnet, 0, TAU); ctx.stroke(); }
  }

  drawParticles(ctx) {
    for (let i = 0; i < this.pn; i++) {
      const life = this.pl[i] / this.pml[i];
      if (this.pk[i] === 0) {
        ctx.globalAlpha = Math.min(1, life * 1.4);
        ctx.strokeStyle = this.pc[i]; ctx.lineWidth = this.ps[i];
        ctx.beginPath(); ctx.moveTo(this.px[i], this.py[i]);
        ctx.lineTo(this.px[i] - this.pvx[i] * 0.03, this.py[i] - this.pvy[i] * 0.03); ctx.stroke();
      } else {
        const s = this.ps[i] * (0.6 + 0.4 * life);
        ctx.globalAlpha = life * 0.7;
        ctx.drawImage(this.glow(this.pc[i]), this.px[i] - s, this.py[i] - s, s * 2, s * 2);
      }
    }
    for (const r of this.rings) {
      const k = 1 - r.life / r.ml, rr = r.r0 + (r.r1 - r.r0) * (1 - (1 - k) * (1 - k));
      ctx.globalAlpha = (1 - k) * 0.9; ctx.strokeStyle = r.color; ctx.lineWidth = r.width * (1 - k * 0.6);
      ctx.beginPath(); ctx.arc(r.x, r.y, Math.max(0.1, rr), 0, TAU); ctx.stroke();
    }
    ctx.globalAlpha = 1;
  }

  drawTexts(ctx) {
    ctx.textAlign = 'center';
    for (const t of this.texts) {
      const k = t.life / t.ml;
      ctx.globalAlpha = Math.min(1, k * 2);
      ctx.font = `800 ${t.size}px system-ui, "Segoe UI", sans-serif`;
      ctx.fillStyle = t.color;
      ctx.fillText(t.str, t.x, t.y);
    }
    ctx.globalAlpha = 1;
  }

  // Cheap bloom: downsample the frame twice (1/4 then 1/8) with smoothing and add it back.
  // No ctx.filter, so it stays fast and light on integrated GPUs.
  bloom(ctx, cw, ch) {
    const w1 = Math.max(1, Math.ceil(cw / 4)), h1 = Math.max(1, Math.ceil(ch / 4));
    const w2 = Math.max(1, Math.ceil(cw / 10)), h2 = Math.max(1, Math.ceil(ch / 10));
    if (!this.b1 || this.b1.width !== w1 || this.b1.height !== h1) {
      this.b1 = document.createElement('canvas'); this.b1.width = w1; this.b1.height = h1; this.b1x = this.b1.getContext('2d');
      this.b2 = document.createElement('canvas'); this.b2.width = w2; this.b2.height = h2; this.b2x = this.b2.getContext('2d');
    }
    this.b1x.globalCompositeOperation = 'copy'; this.b1x.imageSmoothingQuality = 'low';
    this.b1x.drawImage(this.c, 0, 0, w1, h1);
    this.b2x.globalCompositeOperation = 'copy'; this.b2x.imageSmoothingQuality = 'medium';
    this.b2x.drawImage(this.b1, 0, 0, w2, h2);
    ctx.globalCompositeOperation = 'lighter';
    ctx.imageSmoothingQuality = 'high';
    ctx.globalAlpha = 0.16; ctx.drawImage(this.b1, 0, 0, cw, ch);
    ctx.globalAlpha = 0.5; ctx.drawImage(this.b2, 0, 0, cw, ch);
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
  }

  drawVignette(ctx) {
    const cw = this.c.width, ch = this.c.height;
    if (!this.vignette) {
      const v = document.createElement('canvas'); v.width = 256; v.height = 256;
      const x = v.getContext('2d');
      const gr = x.createRadialGradient(128, 128, 60, 128, 128, 182);
      gr.addColorStop(0, 'rgba(0,0,0,0)'); gr.addColorStop(1, 'rgba(0,0,0,0.75)');
      x.fillStyle = gr; x.fillRect(0, 0, 256, 256);
      this.vignette = v;
    }
    ctx.drawImage(this.vignette, 0, 0, cw, ch);
  }

  drawHud(ctx, g) {
    const s = this.bufScale, p = g.player;
    const ui = Math.max(0.75, Math.min(1.6, this.c.height / (900 * s))) * s;
    ctx.textBaseline = 'alphabetic';
    // hearts
    const hx = 26 * ui, hy = 34 * ui;
    for (let i = 0; i < g.stats.maxHp; i++) {
      const full = i < p.hp;
      heart(ctx, hx + i * 30 * ui, hy, 11 * ui, full ? '#ff4f7a' : 'rgba(255,255,255,0.15)', full);
    }
    // wave + timer
    ctx.textAlign = 'center'; ctx.fillStyle = '#e8fbff';
    ctx.font = `800 ${22 * ui}px system-ui, "Segoe UI", sans-serif`;
    const cx = this.c.width / 2;
    const wl = g.endless ? `ENDLESS ${g.wave}` : `WAVE ${g.wave}/12`;
    ctx.fillText(wl, cx, 32 * ui);
    if (g.mods && g.mods.size) { ctx.font = `800 ${11 * ui}px system-ui, sans-serif`; ctx.fillStyle = '#ff6bd6'; ctx.fillText([...g.mods].map(m => m.toUpperCase()).join(' · ') + ` · SCORE ×${g.scoreMul.toFixed(1)}`, cx, 68 * ui); }
    if (g.phase === 'wave' && !isBossWave(g.wave)) {
      const left = Math.max(0, (g.waveDur || WAVE_TIME) - g.waveT);
      ctx.font = `600 ${14 * ui}px system-ui, sans-serif`; ctx.fillStyle = left < 4 ? '#fff27a' : 'rgba(232,251,255,0.7)';
      ctx.fillText(left.toFixed(1) + 's until this loop becomes ECHO ' + (g.echoesMade + 1), cx, 52 * ui);
      // REC tally light: the game is always taping you
      const on = Math.sin(this.time * 6) > -0.3, rx = 22 * ui, ry = 64 * ui;
      ctx.fillStyle = on ? '#ff2d55' : 'rgba(255,45,85,0.3)'; ctx.beginPath(); ctx.arc(rx, ry, 6 * ui, 0, TAU); ctx.fill();
      ctx.textAlign = 'left'; ctx.font = `800 ${13 * ui}px system-ui, sans-serif`; ctx.fillStyle = '#ff6b85';
      ctx.fillText('REC', rx + 12 * ui, ry + 5 * ui); ctx.textAlign = 'center';
    }
    // score + multiplier
    ctx.textAlign = 'right'; ctx.fillStyle = '#ffffff';
    ctx.font = `800 ${24 * ui}px system-ui, sans-serif`;
    ctx.fillText(g.score.toLocaleString('en-US'), this.c.width - 26 * ui, 34 * ui);
    ctx.font = `700 ${14 * ui}px system-ui, sans-serif`;
    if (g.combo > 1) {
      ctx.fillStyle = g.mult > 1 ? '#fff27a' : 'rgba(255,255,255,0.7)';
      ctx.fillText(`${g.combo} chain  x${g.mult.toFixed(1)}`, this.c.width - 26 * ui, 54 * ui);
      ctx.fillStyle = 'rgba(255,242,122,0.6)';
      ctx.fillRect(this.c.width - 26 * ui - 120 * ui * (g.comboT / 2.2), 60 * ui, 120 * ui * (g.comboT / 2.2), 3 * ui);
    }
    ctx.fillStyle = '#5dffc0'; ctx.font = `700 ${14 * ui}px system-ui, sans-serif`;
    ctx.fillText(`◆ ${g.bank}`, this.c.width - 26 * ui, 82 * ui);
    // rewind charge (bottom-right)
    {
      const cd = Math.max(0, p.rewindCd), full = g.rewindCooldown(), k = 1 - cd / full;
      const rx = this.c.width - 46 * ui, ry = this.c.height - 46 * ui, rr = 18 * ui;
      ctx.strokeStyle = 'rgba(255,255,255,0.15)'; ctx.lineWidth = 4 * ui; ctx.beginPath(); ctx.arc(rx, ry, rr, 0, TAU); ctx.stroke();
      ctx.strokeStyle = cd <= 0 ? '#b8f7ff' : 'rgba(184,247,255,0.6)'; ctx.beginPath(); ctx.arc(rx, ry, rr, -Math.PI / 2, -Math.PI / 2 + TAU * k); ctx.stroke();
      ctx.fillStyle = cd <= 0 ? '#ffffff' : 'rgba(255,255,255,0.5)'; ctx.font = `800 ${12 * ui}px system-ui, sans-serif`; ctx.textAlign = 'center';
      ctx.fillText('Q', rx, ry + 4 * ui); ctx.font = `700 ${10 * ui}px system-ui, sans-serif`; ctx.fillText('REWIND', rx, ry - rr - 6 * ui);
    }
    // phase swap charge (left of rewind); violet arc while the echo-combo window is open
    if (g.echoes.length) {
      const cd = Math.max(0, p.swapCd), k = 1 - cd / 9;
      const rx = this.c.width - 104 * ui, ry = this.c.height - 46 * ui, rr = 18 * ui;
      ctx.strokeStyle = 'rgba(255,255,255,0.15)'; ctx.lineWidth = 4 * ui; ctx.beginPath(); ctx.arc(rx, ry, rr, 0, TAU); ctx.stroke();
      ctx.strokeStyle = cd <= 0 ? '#d9a6ff' : 'rgba(217,166,255,0.6)'; ctx.beginPath(); ctx.arc(rx, ry, rr, -Math.PI / 2, -Math.PI / 2 + TAU * Math.max(0, k)); ctx.stroke();
      if (g.swapWin > 0) { ctx.strokeStyle = '#fff27a'; ctx.lineWidth = 2 * ui; ctx.beginPath(); ctx.arc(rx, ry, rr + 5 * ui, -Math.PI / 2, -Math.PI / 2 + TAU * (g.swapWin / 2.5)); ctx.stroke();
        ctx.fillStyle = '#fff27a'; ctx.font = `800 ${11 * ui}px system-ui, sans-serif`; ctx.textAlign = 'center'; ctx.fillText(String(g.swapKills), rx, ry - rr - 18 * ui); }
      ctx.fillStyle = cd <= 0 ? '#ffffff' : 'rgba(255,255,255,0.5)'; ctx.font = `800 ${12 * ui}px system-ui, sans-serif`; ctx.textAlign = 'center';
      ctx.fillText('C', rx, ry + 4 * ui); ctx.font = `700 ${10 * ui}px system-ui, sans-serif`; ctx.fillText('SWAP', rx, ry - rr - 6 * ui);
      ctx.textAlign = 'left';
    }
    if (p.hp === 1 && g.phase === 'wave') {
      ctx.fillStyle = `rgba(255,30,70,${0.08 + 0.07 * Math.sin(this.time * 7)})`; ctx.fillRect(0, 0, this.c.width, this.c.height);
    }
    // echo roster bottom-left
    ctx.textAlign = 'left';
    ctx.font = `700 ${13 * ui}px system-ui, sans-serif`;
    const by = this.c.height - 22 * ui;
    ctx.fillStyle = 'rgba(232,251,255,0.6)';
    ctx.fillText(`ECHOES ${g.echoes.length}/${g.stats.maxEchoes}`, 26 * ui, by);
    g.echoes.forEach((e, i) => {
      ctx.fillStyle = echoColor(e.hue);
      ctx.beginPath(); ctx.arc(26 * ui + 120 * ui + i * 22 * ui, by - 5 * ui, 7 * ui, 0, TAU); ctx.fill();
    });
    // boss bar
    if (g.boss && g.boss.spawnT <= 0) {
      const b = g.boss, w = Math.min(this.c.width * 0.5, 700 * ui), x = cx - w / 2, y = this.c.height - 40 * ui;
      ctx.fillStyle = 'rgba(255,255,255,0.12)'; ctx.fillRect(x, y, w, 10 * ui);
      ctx.fillStyle = b.shielded ? '#9fe8ff' : COLORS[b.type]; ctx.fillRect(x, y, w * Math.max(0, b.hp / b.maxHp), 10 * ui);
      ctx.textAlign = 'center'; ctx.fillStyle = '#fff'; ctx.font = `800 ${14 * ui}px system-ui, sans-serif`;
      const tag = b.type === 'archivist' ? `THE ARCHIVIST · ${['', 'ERASE BEAMS', 'REWRITE: your past hunts you', 'FINAL DRAFT'][b.phase]}` : b.type === 'warden' ? (b.shielded ? 'THE WARDEN · SHIELDED (break orbs)' : 'THE WARDEN · CORE EXPOSED') : `THE PARADOX · PHASE ${b.phase}`;
      ctx.fillText(tag, cx, y - 8 * ui);
    }
  }

  drawBanner(ctx) {
    const b = this.banner, s = this.bufScale;
    const ui = Math.max(0.75, Math.min(1.6, this.c.height / (900 * s))) * s;
    const k = b.life / b.ml, inA = Math.min(1, (1 - k) * 6), outA = Math.min(1, b.life * 2.5);
    const a = Math.min(inA, outA);
    const cx = this.c.width / 2, cy = this.c.height * 0.3;
    ctx.globalAlpha = a;
    ctx.textAlign = 'center';
    ctx.fillStyle = 'rgba(0,0,0,0.35)'; ctx.fillRect(0, cy - 60 * ui, this.c.width, 96 * ui);
    ctx.font = `900 ${58 * ui}px system-ui, "Segoe UI", sans-serif`;
    ctx.fillStyle = b.color;
    const off = (1 - inA) * 60 * ui;
    ctx.fillText(b.title, cx - off, cy);
    ctx.font = `600 ${17 * ui}px system-ui, sans-serif`;
    ctx.fillStyle = '#e8fbff';
    ctx.fillText(b.sub, cx + off, cy + 26 * ui);
    ctx.globalAlpha = 1;
  }
}

function poly(ctx, x, y, r, n, a) {
  ctx.beginPath();
  for (let i = 0; i < n; i++) { const t = a + (i / n) * TAU; i ? ctx.lineTo(x + Math.cos(t) * r, y + Math.sin(t) * r) : ctx.moveTo(x + Math.cos(t) * r, y + Math.sin(t) * r); }
  ctx.closePath();
}
function heart(ctx, x, y, r, col, full) {
  ctx.beginPath();
  ctx.moveTo(x, y + r * 0.9);
  ctx.bezierCurveTo(x - r * 1.6, y - r * 0.1, x - r * 0.7, y - r * 1.3, x, y - r * 0.4);
  ctx.bezierCurveTo(x + r * 0.7, y - r * 1.3, x + r * 1.6, y - r * 0.1, x, y + r * 0.9);
  ctx.fillStyle = col; ctx.fill();
  if (full) { ctx.strokeStyle = '#ffd0dc'; ctx.lineWidth = 1.5; ctx.stroke(); }
}
export function hslHex(h, s = 100, l = 66) {
  s /= 100; l /= 100;
  const k = n => (n + h / 30) % 12, a = s * Math.min(l, 1 - l);
  const f = n => Math.round(255 * (l - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)))));
  return '#' + [f(0), f(8), f(4)].map(v => v.toString(16).padStart(2, '0')).join('');
}
