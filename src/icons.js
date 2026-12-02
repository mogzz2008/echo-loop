// Inline SVG glyphs for upgrade cards (drawn here, no external assets).
const S = (body) => `<svg viewBox="0 0 64 64" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round">${body}</svg>`;
export const ICONS = {
  rapid: S('<path d="M10 22h30M10 32h38M10 42h30"/><path d="M44 16l12 16-12 16"/>'),
  heavy: S('<circle cx="32" cy="32" r="14"/><circle cx="32" cy="32" r="5" fill="currentColor"/><path d="M32 6v8M32 50v8M6 32h8M50 32h8"/>'),
  twin: S('<path d="M8 32l18-6M8 32l18 6"/><path d="M26 26l30-12M26 38l30 12M26 32h30"/>'),
  pierce: S('<path d="M6 32h52"/><path d="M48 24l10 8-10 8"/><circle cx="22" cy="32" r="7"/><circle cx="38" cy="32" r="7"/>'),
  velocity: S('<path d="M8 20h18M4 32h26M8 44h18"/><path d="M34 18l20 14-20 14z"/>'),
  bounce: S('<path d="M6 54L26 14l20 40L58 20"/><path d="M4 58h56"/>'),
  homing: S('<path d="M8 50c10-30 30-30 40-10"/><path d="M42 34l6 6 6-8"/><circle cx="52" cy="16" r="6"/>'),
  crit: S('<path d="M34 4L18 34h12L26 60 46 26H34z"/>'),
  tether: S('<circle cx="12" cy="44" r="7"/><circle cx="52" cy="20" r="7"/><path d="M18 40l6-8 4 6 6-10 4 6 8-10"/>'),
  chain: S('<circle cx="12" cy="48" r="6"/><circle cx="32" cy="14" r="6"/><circle cx="52" cy="48" r="6"/><path d="M15 43l14-24M35 19l14 24M18 48h28"/>'),
  resonance: S('<circle cx="30" cy="32" r="9"/><path d="M4 32h17"/><path d="M39 32h20M39 30l18-12M39 34l18 12"/>'),
  persist: S('<path d="M10 46c0-18 12-28 22-28s22 10 22 28"/><path d="M18 46c0-10 6-16 14-16s14 6 14 16"/><circle cx="32" cy="46" r="4" fill="currentColor"/>'),
  echopower: S('<path d="M20 18l20 14-20 14z" opacity=".4"/><path d="M30 18l20 14-20 14z"/>'),
  nova: S('<circle cx="32" cy="32" r="6" fill="currentColor"/><circle cx="32" cy="32" r="16"/><circle cx="32" cy="32" r="26" stroke-dasharray="6 6"/>'),
  vital: S('<path d="M32 52S10 38 10 24c0-8 6-13 12-13 5 0 8 3 10 7 2-4 5-7 10-7 6 0 12 5 12 13 0 14-22 28-22 28z"/><path d="M32 24v14M25 31h14"/>'),
  magnet: S('<path d="M16 12v20a16 16 0 0032 0V12"/><path d="M16 12h8v20a8 8 0 0016 0V12h8"/>'),
  speed: S('<path d="M6 40h14M10 30h14"/><path d="M28 46l26-14-26-14 6 14z"/>'),
  dashtrail: S('<path d="M50 32l-12-8v16z" fill="currentColor"/><path d="M6 32h28" stroke-dasharray="4 5"/><path d="M12 22c4 4 4 16 0 20M22 24c3 3 3 13 0 16"/>'),
  brake: S('<circle cx="32" cy="34" r="20"/><path d="M32 34V22M32 34l8 6"/><path d="M26 8h12M32 8v6"/>'),
};
