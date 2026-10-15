// Abyssal Oath 3D — shared tuning. Deterministic values, one place.
export const PALETTE = {
  obsidian: 0x050505,
  stone: 0x0d0d10,
  blackMetal: 0x131316,
  blood: 0x8b0000,
  ritual: 0xd00000,
  ember: 0xff2a1a,
  bone: 0xe6e0d5
};

// Quality tiers: particle draw counts + pixel-ratio caps.
export const TIERS = {
  high: { dpr: 2, storm: 6000, spiral: 420 },
  medium: { dpr: 1.5, storm: 2600, spiral: 220 },
  low: { dpr: 1, storm: 900, spiral: 120 }
};
export const TIER_ORDER = ["high", "medium", "low"];

// Scroll-driven camera path: [scrollT, cameraPos, lookAt].
export const WAYPOINTS = [
  [0.0, [0, 3.4, 49], [0, 5.5, 28]],
  [0.18, [0, 3.1, 43.5], [0, 5, 18]],
  [0.38, [0, 2.9, 30], [0, 4.5, 6]],
  [0.55, [0, 2.7, 16], [-1, 4, -4]],
  [0.72, [0, 2.7, 4.5], [0, 4.5, -8]],
  [0.88, [0, 3.1, -5], [0, 4, -20]],
  [1.0, [0, 3.6, -11], [0, 4, -28]]
];

export const FOG_DENSITY = 0.03;
export const RITE_ORDER = ["NULL", "ENTROPY", "VOID", "OATH", "ABYSS"];
