/** Every colour, spring, duration and strength used by the visual layer. Change the look here. */
export type RGB = readonly [number, number, number];
export type SpringSpec = readonly [stiffness: number, damping: number];

export const COLOR = {
  chips: '#ffb43a', mult: '#67bcff', cash: '#4bdc92', danger: '#ff5c4b', rose: '#ff6f9c', cream: '#fff3da',
} as const;
export const rgb = (hex: string): RGB => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255) as unknown as RGB;

export const SPRING = {
  position: [300, 20], rotation: [220, 14], scale: [400, 18], tilt: [260, 20], drag: [900, 46],
} as const satisfies Record<string, SpringSpec>;

export const MOTION = {
  hoverScale: 1.08, hoverRise: 14, selectRise: 32, pressScale: 0.96, spread: 12,
  dragTilt: 18, hoverTilt: 12, swayDeg: 1.3, swayPx: 2, perspective: 720,
  dealGap: 0.06, discardGap: 0.04, flip: 0.28, leave: 0.5,
  /** Milliseconds a window takes to turn over and leave. Keep it in step with `flipout` in window.css. */
  windowOut: 210,
  punch: 1.25, punchDeg: 6, punchMs: 200,
} as const;

/** Milliseconds at normal speed. */
export const BEAT = {
  gather: 420, slam: 380, blocked: 1100, step: 300, stepMin: 70, stepDecay: 0.94,
  clash: 300, freeze: 60, total: 640, bank: 340, settle: 260, boss: 1900, shutter: 250, trail: 230,
} as const;

/** Upper bounds of the four impact tiers, as a share of the target. */
export const TIER = [0.25, 1, 5] as const;
export const tierOf = (ratio: number): 0 | 1 | 2 | 3 => (ratio < TIER[0] ? 0 : ratio < TIER[1] ? 1 : ratio <= TIER[2] ? 2 : 3);
/** What each impact tier sets off. */
export const IMPACT = [
  { shake: 0.12, sparks: 14, embers: 0, confetti: 0, rings: 0, heat: 0.25, flash: 0 },
  { shake: 0.34, sparks: 46, embers: 10, confetti: 0, rings: 1, heat: 0.55, flash: 0 },
  { shake: 0.58, sparks: 90, embers: 50, confetti: 0, rings: 2, heat: 0.9, flash: 0.14 },
  { shake: 0.85, sparks: 150, embers: 90, confetti: 110, rings: 3, heat: 1, flash: 0.22 },
] as const;

export const EFFECTS = {
  low: { particles: 120, shineFps: 0, flames: false },
  medium: { particles: 280, shineFps: 20, flames: true },
  high: { particles: 500, shineFps: 30, flames: true },
} as const;
export type Effects = keyof typeof EFFECTS;

/** Three colours of linear light for the flowing table background: depth, body and filament. */
export type MoodName = 'calm' | 'dusk' | 'boss' | 'shop' | 'win' | 'lose';
export const PALETTE: Record<MoodName, readonly [RGB, RGB, RGB]> = {
  calm: [[0.006, 0.014, 0.045], [0.01, 0.06, 0.15], [0.08, 0.5, 0.95]],
  dusk: [[0.026, 0.009, 0.04], [0.16, 0.035, 0.12], [1.2, 0.42, 0.1]],
  boss: [[0.02, 0.003, 0.006], [0.11, 0.006, 0.014], [1.1, 0.08, 0.05]],
  shop: [[0.006, 0.026, 0.03], [0.015, 0.12, 0.1], [1.0, 0.62, 0.14]],
  win: [[0.045, 0.02, 0.005], [0.26, 0.11, 0.012], [1.5, 1.0, 0.35]],
  lose: [[0.01, 0.012, 0.018], [0.03, 0.036, 0.055], [0.16, 0.2, 0.3]],
};

/** Live switches, copied from the player's settings. */
export const look = { motion: true, flashes: true, shake: 0.8, speed: 1, effects: 'high' as Effects };
