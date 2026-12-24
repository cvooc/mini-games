/**
 * Mixing, admission and memory constants (doc 02 §8 audio budget, doc 19 §7).
 * These are implementation caps, not gameplay numbers.
 */

/** Hard byte ceiling for any single rendered PCM unit (temp or cache). */
export const RENDER_BYTE_LIMIT = 2 * 1024 * 1024;
/** Default byte ceiling for the rendered-PCM LRU cache. */
export const CACHE_BYTE_LIMIT = 16 * 1024 * 1024;

/** Numeric limits; overrides are ordinary numbers rather than literal defaults. */
export interface AudioLimits {
  maxActiveVoices: number;
  /** [P0, P1, P2, P3, P4, P5] concurrent voice caps per priority. */
  perPriority: readonly number[];
  perKey: number;
  perLoopSource: number;
  mergeWindowMs: number;
  duckDb: number;
  duckAttackMs: number;
  duckReleaseMs: number;
  cacheBytes: number;
  renderBytes: number;
  minSampleRate: number;
  maxSampleRate: number;
}

export const AUDIO_LIMITS: AudioLimits = {
  maxActiveVoices: 24,
  perPriority: [4, 4, 4, 4, 4, 4],
  perKey: 3,
  perLoopSource: 3,
  mergeWindowMs: 40,
  duckDb: 6,
  duckAttackMs: 30,
  duckReleaseMs: 250,
  cacheBytes: CACHE_BYTE_LIMIT,
  renderBytes: RENDER_BYTE_LIMIT,
  minSampleRate: 8000,
  maxSampleRate: 96000,
};

export type AudioLimitsOverrides = Partial<AudioLimits>;
export interface ResolvedAudioLimits {
  maxActiveVoices: number;
  perPriority: number[];
  perKey: number;
  perLoopSource: number;
  mergeWindowMs: number;
  duckDb: number;
  duckAttackMs: number;
  duckReleaseMs: number;
  cacheBytes: number;
  renderBytes: number;
  minSampleRate: number;
  maxSampleRate: number;
}
