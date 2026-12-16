// Local feats (achievements) and the cosmetic ship colours they unlock. Pure functions: tested in node.
export const FEATS = [
  { id: 'first', name: 'First Echo', desc: 'Finish wave 1 and meet yourself.', test: (s) => s.wave >= 2 },
  { id: 'warden', name: 'Shieldbreaker', desc: 'Defeat the Warden (wave 4).', test: (s) => s.wave >= 5 },
  { id: 'paradox', name: 'Paradox Resolved', desc: 'Defeat the Paradox (wave 8).', test: (s) => s.wave >= 9 },
  { id: 'loop', name: 'Loop Closed', desc: 'Defeat the Archivist and win a run.', test: (s, v) => v },
  { id: 'choir', name: 'Echo Choir', desc: 'Fight with 3 echoes at once.', test: (s) => s.feats.maxEchoes >= 3 },
  { id: 'ghost', name: 'Untouchable', desc: 'Clear 3 waves in one run without being hit.', test: (s) => s.feats.wavesNoHit >= 3 },
  { id: 'thief', name: 'Time Thief', desc: 'Rewind 8 times in one run.', test: (s) => s.feats.rewinds >= 8 },
  { id: 'chain', name: 'Chain Reaction', desc: 'Kill 6 enemies with bomber blasts in one run.', test: (s) => s.feats.bombKills >= 6 },
  { id: 'web', name: 'Spider Web', desc: 'Kill 25 enemies with tether beams in one run.', test: (s) => s.feats.tetherKills >= 25 },
  { id: 'res', name: 'Resonance', desc: 'Split 40 shots through your echoes in one run.', test: (s) => s.feats.resonates >= 40 },
  { id: 'aegis', name: 'Bodyguards', desc: 'Have echoes absorb 30 enemy bullets in one run.', test: (s) => s.feats.absorbed >= 30 },
  { id: 'carry', name: 'Carried', desc: 'Echoes and tethers deal 50% of your damage in a run.', test: (s) => s.echoShare >= 50 && s.wave >= 5 },
  { id: 'swap', name: 'Body Double', desc: 'Phase Swap into your echoes 10 times in one run.', test: (s) => (s.feats.swaps || 0) >= 10 },
  { id: 'stand', name: 'They Died For You', desc: 'Survive a Last Stand and still clear the wave.', test: (s) => (s.feats.lastStands || 0) >= 1 && s.wave >= 3 },
  { id: 'endless', name: 'Beyond the Loop', desc: 'Reach endless wave 15.', test: (s) => s.endless && s.wave >= 15 },
];
export const SKINS = [
  { id: 'core', name: 'Core colour', need: 0, color: null },
  { id: 'gold', name: 'Echo Gold', need: 3, color: '#ffd23f' },
  { id: 'rose', name: 'Paradox Rose', need: 6, color: '#ff4fd8' },
  { id: 'lime', name: 'Tether Lime', need: 9, color: '#9dff4f' },
  { id: 'white', name: 'Archive White', need: 12, color: '#f4fbff' },
];
export function evalFeats(sum, victory, have = {}) {
  return FEATS.filter(f => !have[f.id] && f.test(sum, victory)).map(f => f.id);
}
export function skinsFor(count) { return SKINS.filter(s => count >= s.need); }
