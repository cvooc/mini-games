/** Six hero feel profiles: pure presentation data from docs/20 §3.1 (no rule values, no ID branches). */
export type HeroMotionKey = 'c01' | 'c02' | 'c03' | 'c04' | 'c05' | 'c06';
export type DustKind = 'fine-puff' | 'heavy-chunk' | 'light-puff' | 'paper-scrap' | 'spirit-ring' | 'dust-puff';
export interface HeroMotionProfile {
  readonly key: HeroMotionKey;
  /** Step-beat period T in 60 Hz visual ticks. */
  readonly periodTicks: number;
  /** Peak stretch along the movement axis during lift-off (fraction, e.g. 0.12 = +12%). */
  readonly stretch: number;
  /** Landing compression magnitude (fraction, e.g. 0.10 = compress to 90%). */
  readonly squash: number;
  /** Number of overshoot peaks around 1.0 after landing. */
  readonly rebounds: number;
  /** Peak visual lift in logical pixels (shadow stays at the logical foot position). */
  readonly hopPx: number;
  /** Afterimage layer count; 0 disables the history queue entirely. */
  readonly afterimageLayers: number;
  /** Afterimage time span in milliseconds (converted to visual ticks at 60 Hz). */
  readonly afterimageMs: number;
  readonly dustKind: DustKind;
  readonly dustCount: number;
  /** Maximum visual tilt in degrees. */
  readonly tiltDeg: number;
}

export const HERO_MOTION_PROFILES: Readonly<Record<HeroMotionKey, HeroMotionProfile>> = Object.freeze({
  c01: Object.freeze({ key: 'c01', periodTicks: 18, stretch: 0.12, squash: 0.10, rebounds: 2, hopPx: 4, afterimageLayers: 1, afterimageMs: 70, dustKind: 'fine-puff', dustCount: 2, tiltDeg: 4 }),
  c02: Object.freeze({ key: 'c02', periodTicks: 28, stretch: 0.04, squash: 0.18, rebounds: 1, hopPx: 1, afterimageLayers: 0, afterimageMs: 0, dustKind: 'heavy-chunk', dustCount: 4, tiltDeg: 1.5 }),
  c03: Object.freeze({ key: 'c03', periodTicks: 20, stretch: 0.10, squash: 0.08, rebounds: 2, hopPx: 3, afterimageLayers: 1, afterimageMs: 90, dustKind: 'light-puff', dustCount: 1, tiltDeg: 5 }),
  c04: Object.freeze({ key: 'c04', periodTicks: 14, stretch: 0.16, squash: 0.14, rebounds: 3, hopPx: 6, afterimageLayers: 2, afterimageMs: 120, dustKind: 'paper-scrap', dustCount: 2, tiltDeg: 8 }),
  c05: Object.freeze({ key: 'c05', periodTicks: 18, stretch: 0.08, squash: 0.06, rebounds: 1, hopPx: 2, afterimageLayers: 1, afterimageMs: 60, dustKind: 'spirit-ring', dustCount: 1, tiltDeg: 2 }),
  c06: Object.freeze({ key: 'c06', periodTicks: 24, stretch: 0.07, squash: 0.12, rebounds: 2, hopPx: 2, afterimageLayers: 1, afterimageMs: 80, dustKind: 'dust-puff', dustCount: 2, tiltDeg: 4 }),
});

export const HERO_MOTION_KEYS: readonly HeroMotionKey[] = ['c01', 'c02', 'c03', 'c04', 'c05', 'c06'];
export function isHeroMotionKey(v: string): v is HeroMotionKey { return Object.prototype.hasOwnProperty.call(HERO_MOTION_PROFILES, v); }
