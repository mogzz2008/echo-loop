// Procedural audio: every sound and the whole soundtrack are synthesized with WebAudio at runtime.
// The music is layered: each echo you have alive adds an instrument, so your past selves are literally your band.
const NOTE = n => 440 * Math.pow(2, (n - 69) / 12);
// A minor: Am F C G (MIDI roots)
const PROG = [[57, 60, 64], [53, 57, 60], [48, 52, 55], [55, 59, 62]];
const LEAD = [76, 74, 72, 69, 72, 74, 76, 79, 81, 79, 76, 74, 72, 74, 69, 67];

export class Audio {
  constructor() {
    this.ctx = null; this.enabled = true;
    this.vol = { master: 0.8, music: 0.7, sfx: 0.8 };
    this.layers = 0; this.mode = 'title'; this.muffled = false;
    this.step = 0; this.nextT = 0; this.last = {};
    this.bpm = 124;
  }

  now() { return this._t != null ? this._t : this.ctx.currentTime; }
  init(offline) {
    if (this.ctx && !offline) { if (this.ctx.state === 'suspended') this.ctx.resume(); return; }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC && !offline) return;
    const c = this.ctx = offline || new AC();
    this.master = c.createGain();
    const comp = c.createDynamicsCompressor();
    comp.threshold.value = -14; comp.ratio.value = 4; comp.attack.value = 0.004; comp.release.value = 0.2;
    this.master.connect(comp); comp.connect(c.destination);
    this.musicBus = c.createGain(); this.sfxBus = c.createGain();
    this.musicFilter = c.createBiquadFilter(); this.musicFilter.type = 'lowpass'; this.musicFilter.frequency.value = 18000;
    this.musicBus.connect(this.musicFilter); this.musicFilter.connect(this.master);
    this.sfxBus.connect(this.master);
    // feedback delay for the "echo" feel
    this.delay = c.createDelay(1); this.delay.delayTime.value = 60 / this.bpm * 0.75;
    this.fb = c.createGain(); this.fb.gain.value = 0.32;
    this.delaySend = c.createGain(); this.delaySend.gain.value = 0.25;
    const dl = c.createBiquadFilter(); dl.type = 'lowpass'; dl.frequency.value = 3200;
    this.delaySend.connect(this.delay); this.delay.connect(dl); dl.connect(this.fb); this.fb.connect(this.delay); dl.connect(this.musicBus);
    const len = c.sampleRate;
    this.noise = c.createBuffer(1, len, c.sampleRate);
    const d = this.noise.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    this.applyVolume();
    this.nextT = c.currentTime + 0.1;
    if (!offline) this.timer = setInterval(() => this.schedule(), 25);
  }

  applyVolume() {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    this.master.gain.setTargetAtTime(this.enabled ? this.vol.master : 0, t, 0.05);
    this.musicBus.gain.setTargetAtTime(this.vol.music * 0.55, t, 0.05);
    this.sfxBus.gain.setTargetAtTime(this.vol.sfx * 0.7, t, 0.05);
  }
  setMuted(m) { this.enabled = !m; this.applyVolume(); }
  suspend(on) { if (!this.ctx) return; on ? this.ctx.suspend() : this.ctx.resume(); }

  setMusic(mode, layers = this.layers) {
    this.mode = mode; this.layers = layers;
    if (this.ctx) this.delaySend.gain.setTargetAtTime(0.15 + Math.min(4, layers) * 0.08, this.now(), 0.3);
  }
  setMuffle(on) {
    this.muffled = on;
    if (this.ctx) this.musicFilter.frequency.setTargetAtTime(on ? 700 : 18000, this.ctx.currentTime, 0.15);
  }

  // Deterministic offline render for trailers: timeline = [{t, ev} | {t, music: [mode, layers]}].
  async renderOffline(timeline, dur, sr = 48000) {
    const oc = new OfflineAudioContext(2, Math.ceil(dur * sr), sr);
    this.enabled = true; this.init(oc);
    const stepDur = 60 / this.bpm / 4; let step = 0, nt = 0.05, i = 0;
    const tl = timeline.slice().sort((a, b) => a.t - b.t);
    while (nt < dur || i < tl.length) {
      if (i < tl.length && (tl[i].t <= nt || nt >= dur)) {
        const it = tl[i++]; this._t = it.t;
        if (it.music) this.setMusic(it.music[0], it.music[1]); else if (it.t < dur - 0.05) this.play(it.ev);
      } else { this._t = nt; this.playStep(step, nt); step = (step + 1) % 256; nt += stepDur; }
    }
    this._t = null;
    const buf = await oc.startRendering();
    const L = buf.getChannelData(0), R = buf.getChannelData(1), n = L.length;
    const out = new Int16Array(n * 2);
    for (let k = 0; k < n; k++) { out[2 * k] = Math.max(-1, Math.min(1, L[k])) * 32767; out[2 * k + 1] = Math.max(-1, Math.min(1, R[k])) * 32767; }
    return out;
  }

  // ---------- music ----------
  schedule() {
    const c = this.ctx;
    if (!c || c.state !== 'running') return;
    const stepDur = 60 / this.bpm / 4;
    if (this.nextT < c.currentTime - 0.2) this.nextT = c.currentTime + 0.05;
    while (this.nextT < c.currentTime + 0.12) {
      this.playStep(this.step, this.nextT);
      this.step = (this.step + 1) % 256;
      this.nextT += stepDur;
    }
  }

  playStep(s, t) {
    const bar = Math.floor(s / 16) % 4, st = s % 16, chord = PROG[bar];
    const m = this.mode, L = this.layers;
    if (m === 'off') return;
    if (m === 'title' || m === 'over') {
      if (st === 0) this.pad(chord, t, 60 / this.bpm * 4, 0.05);
      if (st % 4 === 2) this.pluck(NOTE(chord[(st / 4 | 0) % 3] + 12), t, 0.035, 0.5);
      return;
    }
    const boss = m === 'boss';
    // layer 0: kick + bass
    if (st % 4 === 0) this.kick(t, boss ? 0.95 : 0.8);
    if (st % 2 === 0) this.bass(NOTE(chord[0] - 24 + (st % 8 === 6 ? 12 : 0)), t, boss);
    // layer 1: hats + clap
    if (L >= 1 || boss) {
      if (st % 2 === 1) this.hat(t, st % 4 === 3 ? 0.06 : 0.035);
      if (st === 4 || st === 12) this.clap(t);
    }
    // layer 2: arpeggio through the delay
    if (L >= 2 || boss) this.pluck(NOTE(chord[st % 3] + 12 + (st % 6 === 5 ? 12 : 0)), t, 0.05, 0.35, true);
    // layer 3: pad
    if ((L >= 3 || boss) && st === 0) this.pad(chord, t, 60 / this.bpm * 4, 0.045);
    // layer 4: lead motif
    if (L >= 4 && st % 4 === 0) this.lead(NOTE(LEAD[((bar * 4) + st / 4) % 16]), t);
  }

  env(g, t, a, peak, dec) {
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(peak, t + a);
    g.gain.exponentialRampToValueAtTime(0.0001, t + a + dec);
  }
  osc(type, freq, t, dur, peak, dest, a = 0.005) {
    const c = this.ctx, o = c.createOscillator(), g = c.createGain();
    o.type = type; o.frequency.setValueAtTime(freq, t);
    this.env(g, t, a, peak, dur);
    o.connect(g); g.connect(dest || this.sfxBus);
    o.start(t); o.stop(t + a + dur + 0.05);
    return o;
  }
  noiseHit(t, dur, peak, type, freq, q = 1, dest) {
    const c = this.ctx, s = c.createBufferSource(), f = c.createBiquadFilter(), g = c.createGain();
    s.buffer = this.noise; s.playbackRate.value = 0.8 + Math.random() * 0.4;
    f.type = type; f.frequency.setValueAtTime(freq, t); f.Q.value = q;
    this.env(g, t, 0.003, peak, dur);
    s.connect(f); f.connect(g); g.connect(dest || this.sfxBus);
    s.start(t, Math.random() * 0.5); s.stop(t + dur + 0.05);
    return f;
  }
  kick(t, v) {
    const o = this.osc('sine', 150, t, 0.32, v, this.musicBus, 0.002);
    o.frequency.exponentialRampToValueAtTime(42, t + 0.18);
  }
  bass(f, t, boss) {
    const c = this.ctx, o = c.createOscillator(), g = c.createGain(), lp = c.createBiquadFilter();
    o.type = 'sawtooth'; o.frequency.value = f;
    lp.type = 'lowpass'; lp.frequency.setValueAtTime(boss ? 1400 : 900, t); lp.frequency.exponentialRampToValueAtTime(160, t + 0.14); lp.Q.value = 6;
    this.env(g, t, 0.004, 0.22, 0.16);
    o.connect(lp); lp.connect(g); g.connect(this.musicBus);
    o.start(t); o.stop(t + 0.25);
  }
  hat(t, v) { this.noiseHit(t, 0.04, v, 'highpass', 8000, 1, this.musicBus); }
  clap(t) { this.noiseHit(t, 0.12, 0.16, 'bandpass', 1800, 1.2, this.musicBus); }
  pluck(f, t, v, dur, delayed) {
    const c = this.ctx, o = c.createOscillator(), g = c.createGain();
    o.type = 'triangle'; o.frequency.value = f;
    this.env(g, t, 0.004, v * 2.2, dur * 0.6);
    o.connect(g); g.connect(this.musicBus);
    if (delayed) g.connect(this.delaySend);
    o.start(t); o.stop(t + dur);
  }
  pad(chord, t, dur, v) {
    const c = this.ctx, g = c.createGain(), lp = c.createBiquadFilter();
    lp.type = 'lowpass'; lp.frequency.value = 1500;
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(v, t + dur * 0.3); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    lp.connect(g); g.connect(this.musicBus); g.connect(this.delaySend);
    for (const n of chord) for (const det of [-7, 7]) {
      const o = c.createOscillator(); o.type = 'sawtooth'; o.frequency.value = NOTE(n); o.detune.value = det;
      o.connect(lp); o.start(t); o.stop(t + dur + 0.05);
    }
  }
  lead(f, t) {
    const c = this.ctx, o = c.createOscillator(), g = c.createGain(), v = c.createOscillator(), vg = c.createGain();
    o.type = 'square'; o.frequency.value = f;
    v.frequency.value = 6; vg.gain.value = 4; v.connect(vg); vg.connect(o.frequency);
    this.env(g, t, 0.01, 0.05, 0.4);
    const lp = c.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 2600;
    o.connect(lp); lp.connect(g); g.connect(this.musicBus); g.connect(this.delaySend);
    o.start(t); v.start(t); o.stop(t + 0.5); v.stop(t + 0.5);
  }

  // ---------- sfx ----------
  ok(key, gap) {
    const now = this.now();
    if (this.last[key] && now - this.last[key] < gap) return false;
    this.last[key] = now; return true;
  }
  play(ev) {
    const c = this.ctx;
    if (!c || c.state !== 'running') return;
    const t = this.now() + 0.005;
    switch (ev.type) {
      case 'shoot':
        if (ev.owner === 'p') { if (!this.ok('shoot', 0.05)) return; const o = this.osc('square', 880 + Math.random() * 120, t, 0.06, 0.05); o.frequency.exponentialRampToValueAtTime(300, t + 0.06); }
        else { if (!this.ok('eshoot', 0.09)) return; const o = this.osc('triangle', 620 + Math.random() * 80, t, 0.07, 0.03); o.frequency.exponentialRampToValueAtTime(240, t + 0.07); }
        break;
      case 'hit': if (!this.ok('hit', 0.035)) return; this.noiseHit(t, 0.05, ev.crit ? 0.25 : 0.12, 'bandpass', ev.crit ? 4200 : 2400, 2); break;
      case 'kill': {
        if (!this.ok('kill', 0.03)) return;
        const pitch = 1 + Math.min(1.5, (ev.combo || 0) * 0.03);
        const o = this.osc('sawtooth', 320 * pitch, t, 0.18, 0.12); o.frequency.exponentialRampToValueAtTime(60, t + 0.18);
        this.noiseHit(t, ev.r > 20 ? 0.45 : 0.2, ev.r > 20 ? 0.4 : 0.2, 'lowpass', ev.r > 20 ? 1200 : 2600);
        break;
      }
      case 'pickup': { if (!this.ok('pick', 0.03)) return; const f = 900 * Math.pow(2, Math.min(24, (ev.combo || 0)) / 24); this.osc('sine', f, t, 0.08, 0.06); break; }
      case 'hurt': {
        const o = this.osc('sawtooth', 160, t, 0.4, 0.45); o.frequency.exponentialRampToValueAtTime(40, t + 0.4);
        this.noiseHit(t, 0.35, 0.5, 'lowpass', 900);
        if (ev.brake) { const o2 = this.osc('sine', 1200, t, 0.9, 0.12); o2.frequency.exponentialRampToValueAtTime(200, t + 0.9); }
        break;
      }
      case 'dash': { const f = this.noiseHit(t, 0.2, 0.25, 'bandpass', 600, 2); f.frequency.exponentialRampToValueAtTime(3500, t + 0.18); break; }
      case 'nova': { const o = this.osc('sine', 90, t, 0.5, 0.35); o.frequency.exponentialRampToValueAtTime(30, t + 0.5); this.noiseHit(t, 0.3, 0.18, 'lowpass', 600); break; }
      case 'resonate': if (!this.ok('res', 0.06)) return; this.osc('sine', 1320, t, 0.12, 0.06); this.osc('sine', 1980, t, 0.12, 0.04); break;
      case 'block': if (!this.ok('block', 0.05)) return; this.osc('square', 180, t, 0.04, 0.06); break;
      case 'bounce': if (!this.ok('bounce', 0.05)) return; this.osc('sine', 1600, t, 0.05, 0.04); break;
      case 'spit': this.osc('square', 220, t, 0.12, 0.06).frequency.exponentialRampToValueAtTime(500, t + 0.1); break;
      case 'dartGo': if (!this.ok('dart', 0.08)) return; { const f = this.noiseHit(t, 0.25, 0.15, 'bandpass', 2000, 4); f.frequency.exponentialRampToValueAtTime(400, t + 0.25); } break;
      case 'echoLost': for (const f of [2200, 2770, 3300]) this.osc('sine', f * (0.98 + Math.random() * 0.04), t + Math.random() * 0.05, 0.6, 0.06); this.noiseHit(t, 0.4, 0.2, 'highpass', 5000); break;
      case 'waveStart': { const f = this.noiseHit(t, 1.1, 0.12, 'bandpass', 300, 3); f.frequency.exponentialRampToValueAtTime(5000, t + 1.1); break; }
      case 'waveGo': this.osc('square', NOTE(69), t, 0.15, 0.06); this.osc('square', NOTE(76), t + 0.08, 0.2, 0.06); break;
      case 'waveEnd': [0, 4, 7, 12].forEach((n, i) => this.osc('triangle', NOTE(69 + n), t + i * 0.07, 0.4, 0.1)); break;
      case 'upgrade': [0, 7, 12, 16, 19].forEach((n, i) => this.osc('triangle', NOTE(64 + n), t + i * 0.05, 0.35, 0.09)); break;
      case 'echoJoin': [0, 3, 7, 10].forEach((n, i) => { const o = this.osc('sine', NOTE(81 + n), t + i * 0.09, 0.9, 0.05); }); break;
      case 'bossSpawn': case 'bossPhase': { const o = this.osc('sawtooth', 70, t, 1.4, 0.4, null, 0.2); o.frequency.exponentialRampToValueAtTime(35, t + 1.4); this.noiseHit(t, 1.2, 0.25, 'lowpass', 400); break; }
      case 'shieldDown': [0, 5, 12].forEach((n, i) => this.osc('square', NOTE(72 + n), t + i * 0.05, 0.25, 0.07)); break;
      case 'shieldUp': this.osc('sine', 400, t, 0.4, 0.1).frequency.exponentialRampToValueAtTime(900, t + 0.4); break;
      case 'teleportWarn': this.osc('sine', 300, t, 0.5, 0.07).frequency.exponentialRampToValueAtTime(1500, t + 0.5); break;
      case 'bossDown': case 'death': {
        const o = this.osc('sawtooth', 200, t, 1.6, 0.5); o.frequency.exponentialRampToValueAtTime(25, t + 1.6);
        this.noiseHit(t, 1.6, 0.6, 'lowpass', 1600);
        break;
      }
      case 'victory': [0, 4, 7, 12, 16, 19, 24].forEach((n, i) => this.osc('triangle', NOTE(60 + n), t + i * 0.1, 0.8, 0.1)); break;
      case 'ui': this.osc('sine', 1200, t, 0.05, 0.05); break;
      case 'rewind': { const o = this.osc('sawtooth', 1800, t, 0.45, 0.12, null, 0.02); o.frequency.exponentialRampToValueAtTime(120, t + 0.4); const f = this.noiseHit(t, 0.4, 0.2, 'bandpass', 6000, 3); f.frequency.exponentialRampToValueAtTime(300, t + 0.4); this.osc('sine', 60, t + 0.32, 0.3, 0.3); break; }
      case 'bombArm': if (!this.ok('arm', 0.1)) return; [0, 0.18, 0.33, 0.45, 0.55, 0.63, 0.7].forEach((d) => this.osc('square', 1400, t + d, 0.04, 0.05)); break;
      case 'explode': { if (!this.ok('boom', 0.05)) return; const o = this.osc('sine', 120, t, 0.6, 0.45); o.frequency.exponentialRampToValueAtTime(30, t + 0.5); this.noiseHit(t, 0.5, 0.35, 'lowpass', 1400); break; }
      case 'sniperAim': if (!this.ok('aim', 0.2)) return; this.osc('sine', 500, t, 1.5, 0.04).frequency.linearRampToValueAtTime(1500, t + 1.5); break;
      case 'laser': { const o = this.osc('sawtooth', 2400, t, 0.3, 0.14); o.frequency.exponentialRampToValueAtTime(200, t + 0.28); this.noiseHit(t, 0.15, 0.2, 'highpass', 3000); break; }
      case 'beamOn': { const o = this.osc('sawtooth', 55, t, 2.6, 0.12, null, 0.1); this.osc('square', 110.5, t, 2.6, 0.04, null, 0.1); break; }
      case 'heal': case 'bossHeal': [0, 4, 7].forEach((n, i) => this.osc('sine', NOTE(76 + n), t + i * 0.06, 0.4, 0.07)); break;
      case 'swap': { const o = this.osc('triangle', 300, t, 0.25, 0.12); o.frequency.exponentialRampToValueAtTime(1800, t + 0.12); this.noiseHit(t, 0.15, 0.15, 'bandpass', 3000, 3); break; }
      case 'lastStand': { [12, 7, 3, 0].forEach((n, i) => this.osc('triangle', NOTE(69 + n), t + i * 0.09, 0.8, 0.1)); const o = this.osc('sine', 80, t, 1.2, 0.4); o.frequency.exponentialRampToValueAtTime(30, t + 1.1); break; }
      case 'absorb': if (!this.ok('abs', 0.05)) return; this.osc('triangle', 2600, t, 0.08, 0.05); break;
      case 'martyr': { [0, 7, 12].forEach((n, i) => this.osc('triangle', NOTE(57 + n), t + i * 0.04, 0.7, 0.08)); this.noiseHit(t, 0.4, 0.25, 'lowpass', 900); break; }
      case 'uiBad': this.osc('square', 140, t, 0.12, 0.06); break;
    }
  }
}
