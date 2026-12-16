# ECHO LOOP

**Every wave you survive becomes a ghost that replays your exact moves — and fights beside you.**

A neon twin-stick survival game made for **OpenGame Game Jam #1** (Nov 18 – Dec 18, 2026). Genre track: **Shooter & survival**.

▶ **Play the preview:** https://mogzz2008.github.io/echo-loop/

![Echo Loop](docs/shot-boss.png)

## The idea

Each wave lasts 20 seconds. When it ends, the game has recorded everything you did — every step, every aim, every shot — and turns it into an **echo**. Next wave, that echo replays your run move-for-move beside you, firing your gun. Survive again and you have two. Then three.

So you are always playing two games at once: surviving *this* wave, and choreographing a teammate for *every wave after it*.

- **Tether Beams** link you to your echoes with a burning line. Your old paths become laser fences — route yourself so the beams sweep the arena.
- **Resonance** splits any shot you fire *through* an echo. Line up with your past to multiply your damage.
- **Echo Chain**, **Loop Nova**, **Vivid Echoes** and **Long Memory** build on it.
- **Wraiths** ignore you and hunt your echoes. If one touches an echo, that echo is erased for good. Protect your past.
- **The Warden** (wave 5) hides behind 6 shield orbs — break 4 to open a 6-second window on its core. Tether beams cut straight through the shield.
- **The Paradox** (wave 10) remembers you too: in phase 2 it summons mirrored copies of *your own echoes* that hunt you.
- **The music is your band:** each echo alive adds an instrument layer (hats, arpeggio, pad, lead). A full squad sounds like a full track.

## How to play

| Action | Keys |
|---|---|
| Move | WASD / arrow keys |
| Aim | Mouse |
| Fire | Auto-fire (toggle with **F**) or hold left click |
| Dash (brief invulnerability) | Space, Shift or right-click |
| Pick upgrade | Click a card or press 1 / 2 / 3 · **R** reroll · **H** mend |
| Pause | Esc / P · **M** mute |

Survive 12 waves and beat the Warden (4), the Paradox (8) and the Archivist (12), which sends your own past after you, to close the loop. Then keep going in **Endless**, or try today's **Daily Loop** (same seed for everyone that day).

## Depth

- 26 upgrades (incl. echo synergies: Synchrony, Echo Aegis, Last Words, Decoy Loop, Paradox Engine, Overclock, Blood Loop) across Gun / Echo / Body, with rarities and stacking levels; shards dropped by enemies pay for rerolls and healing.
- **Rewind** (Q / middle-click / LB): snap back ~2 s along your own path, leaving a damaging time-scar where you left. 8 s cooldown.
- 10 enemy types, one new type introduced per wave with a callout: drifters, darts, wraiths, spitters, bombers, splitters, bulwarks, snipers and more.
- **13 feats** (local achievements) unlock 4 ship colours.
- **WebGL post-FX**: bloom, impact chromatic aberration, vignette, scanlines and grain, with an automatic Canvas 2D fallback (`?nogl` forces it).
- **Seeded challenges**: the game-over screen copies a `?seed=WORD` link; everyone with it gets the same waves and upgrade offers. Plus a Daily Loop.
- **Assist mode** (Settings): +2 hearts and slower enemy shots; assist and seeded scores are not posted to leaderboards.
- **Auto quality**: a frame-time governor thins particles, then lowers render resolution (to 60%) to hold 60 fps on weak hardware, and recovers when there is headroom. `?hq` disables it.
- **Phase Swap** (C/X, pad Y): trade places with the echo nearest your aim. **Echo Combo**: land 3+ kills within 2.5 s of a swap to chain combos, refund swap cooldown and score a bonus. **Last Stand**: once per run, your newest echo dies in your place.
- **Run modifiers** (unlocked by feats, score multipliers): Glass Loop (1 heart, ×2), Mirror Loop (odd echoes replay mirrored, ×1.3), Echo Storm (+2 echo slots, tougher enemies, ×1.5).
- **FPS overlay**: press <kbd>`</kbd> or tick Settings → Show FPS for fps, frame time, render scale and FX path.
- Hold **R** to restart instantly. Gamepad supported (left stick move, right stick aim, RT fire, A dash, LB rewind).
- 3 cores (starting weapons): **Pulse** (rapid), **Scatter** (shotgun, unlocks at wave 5), **Lance** (piercing rail + tether, unlocks at wave 8).
- 8 enemy types with distinct behaviours (chasers, telegraphed dashers, ranged spitters, splitters, shielded bulwarks that must be flanked — echoes are great at flanking — and echo-hunting wraiths) plus 2 multi-phase bosses.
- Combo chains and score multiplier, local best scores, Daily Loop seed, Endless mode with scaling.

## Tech

- Plain JavaScript ES modules + Canvas 2D. **No engine, no build step required, no external assets** — ~180 KB total.
- All art is drawn in code at runtime: additive glow sprites, a spring-mass warp grid that ripples with every explosion, pooled particles, shockwave rings, a cheap two-step bloom, trauma-based screen shake and hit-stop.
- All audio is synthesized live with the Web Audio API: SFX plus a layered procedural soundtrack with a feedback delay that grows with your echo count.
- Fixed 60 Hz deterministic simulation (`src/sim.js`) with no DOM dependency, so it is unit-tested in Node and driven by an autopilot (`src/bot.js`) for balance runs and the title-screen attract mode.
- Responds to window resizes; backbuffer is capped (~3.2 MP) so QHD/ultrawide stay smooth on laptops; particle density adapts if the frame rate drops.
- Loads the OpenGame SDK (`vendor/opengame.js`, Apache-2.0) only when hosted on OpenGame, for `ready()`, pause/mute and leaderboards.

## Development

```bash
npm install          # only installs playwright-core for the smoke test
npm test             # 18 unit tests: recording/replay, echoes, tethers, resonance, wraiths, bosses, balance, leaks
npm run smoke        # headless Chromium: boot, play, upgrade, pause, bosses, resize to 1024x640 / 3440x1440 / 1366x768, game over
npm run balance      # autopilot runs 12 seeded games and prints how far each got
npm run serve        # static server on http://localhost:8137
npm run build        # copies just the game files into dist/ (what OpenGame uploads)
```

## Credits

Design, code, art and music: **Mohammad Hoque** (made with AI coding assistance during the jam).
Everything is original and generated in code. OpenGame SDK © OpenGame, Apache-2.0 (see `vendor/OPENGAME-SDK-LICENSE.txt`).

## License

MIT (game code). See `LICENSE`.

## Screenshots

| | |
|---|---|
| ![Title](docs/shot-title.png) | ![Upgrade](docs/shot-upgrade.png) |
| ![The Paradox](docs/shot-paradox.png) | ![The Warden](docs/shot-boss.png) |
