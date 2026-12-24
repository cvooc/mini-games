/**
 * Enemy cue recipes (docs/19 enemy events; docs/12 §7.4/7.5 listening signatures).
 * Eighteen material voices are described by data records; the same generator serves
 * every cue key with a distinct envelope/timbre, and elites/bosses add ordered phase layers.
 * No event is silently mapped to a generic fallback: unknown ids return null.
 */

import { ENEMY_SFX_KEYS, type EnemyId, type EnemySfxKey } from '../contract';
import { clamp } from '../dsp/math';
import type { LayerSpec, NoiseColor, WaveShape } from '../dsp/synth';
import {
  boom, breath, chime, delayed, grain, hum, layers, pluck, pulse, ring, strike, sweep, voice, whoosh, zip,
} from '../recipes/families';
import { cue, type ResolvedCue } from '../recipes';

export type EnemyMaterial =
  | 'wisp' | 'moth' | 'paper' | 'stone' | 'clay' | 'mask' | 'spore' | 'ink' | 'bellpuppet'
  | 'wax' | 'iron' | 'shadow' | 'gong' | 'coffin' | 'tower' | 'eyes' | 'ape' | 'watcher';

export type EnemyCueMode = 'telegraph' | 'attack' | 'hit' | 'death' | 'auraStart' | 'auraStop' | 'phase';
export type EnemyImpact = 'light' | 'heavy' | 'flutter' | 'shriek' | 'drip';

export interface EnemyParams {
  /** Signature fundamental (bell/cast/chime centre for metallic enemies). */
  readonly material: EnemyMaterial;
  readonly hz: number;
  readonly wave: WaveShape;
  readonly color: NoiseColor;
  readonly airHz: number;
  readonly airEndHz: number;
  readonly air: number;
  readonly reverb: number;
  /** Duration scale relative to the cue key's base duration. */
  readonly dur: number;
  readonly impact: EnemyImpact;
  readonly elite?: boolean;
  readonly boss?: boolean;
}

/**
 * Per-enemy timbre data. Distinct rows are required by docs/12 §7.4/7.5; the listening
 * descriptions live there and this table is the runtime synthesis parameterisation.
 */
export const ENEMY_DESIGNS: Record<EnemyId, EnemyParams> = {
  E01: { material: 'wisp', hz: 118, wave: 'soft', color: 'pink', airHz: 520, airEndHz: 260, air: 0.55, reverb: 0.2, dur: 1, impact: 'light' },
  E02: { material: 'moth', hz: 220, wave: 'flute', color: 'white', airHz: 2600, airEndHz: 3200, air: 0.4, reverb: 0.08, dur: 0.8, impact: 'flutter' },
  E03: { material: 'paper', hz: 140, wave: 'reed', color: 'white', airHz: 2400, airEndHz: 3000, air: 0.35, reverb: 0.1, dur: 1, impact: 'shriek' },
  E04: { material: 'stone', hz: 88, wave: 'soft', color: 'brown', airHz: 480, airEndHz: 300, air: 0.3, reverb: 0.12, dur: 1.15, impact: 'heavy' },
  E05: { material: 'clay', hz: 78, wave: 'soft', color: 'pink', airHz: 1200, airEndHz: 900, air: 0.3, reverb: 0.1, dur: 1.05, impact: 'heavy' },
  E06: { material: 'mask', hz: 96, wave: 'soft', color: 'pink', airHz: 900, airEndHz: 1400, air: 0.22, reverb: 0.2, dur: 1.1, impact: 'shriek' },
  E07: { material: 'spore', hz: 82, wave: 'sine', color: 'white', airHz: 2400, airEndHz: 850, air: 0.42, reverb: 0.12, dur: 1.15, impact: 'drip' },
  E08: { material: 'ink', hz: 65, wave: 'saw', color: 'pink', airHz: 1800, airEndHz: 420, air: 0.5, reverb: 0.08, dur: 0.95, impact: 'drip' },
  E09: { material: 'bellpuppet', hz: 660, wave: 'bell', color: 'brown', airHz: 1400, airEndHz: 1100, air: 0.2, reverb: 0.16, dur: 1, impact: 'light' },
  E10: { material: 'wax', hz: 140, wave: 'soft', color: 'pink', airHz: 900, airEndHz: 700, air: 0.3, reverb: 0.08, dur: 1.2, impact: 'drip' },
  E11: { material: 'iron', hz: 110, wave: 'saw', color: 'brown', airHz: 700, airEndHz: 500, air: 0.3, reverb: 0.18, dur: 1.35, impact: 'heavy' },
  E12: { material: 'shadow', hz: 260, wave: 'sine', color: 'brown', airHz: 2600, airEndHz: 400, air: 0.3, reverb: 0.12, dur: 0.9, impact: 'light' },
  EL01: { material: 'gong', hz: 156, wave: 'bell', color: 'pink', airHz: 700, airEndHz: 420, air: 0.25, reverb: 0.24, dur: 1.2, impact: 'heavy', elite: true },
  EL02: { material: 'coffin', hz: 84, wave: 'triangle', color: 'brown', airHz: 700, airEndHz: 280, air: 0.35, reverb: 0.22, dur: 1.25, impact: 'heavy', elite: true },
  EL03: { material: 'tower', hz: 147, wave: 'bell', color: 'brown', airHz: 500, airEndHz: 260, air: 0.2, reverb: 0.32, dur: 1.3, impact: 'heavy', elite: true },
  B01: { material: 'eyes', hz: 98, wave: 'soft', color: 'pink', airHz: 1600, airEndHz: 2400, air: 0.25, reverb: 0.22, dur: 1.25, impact: 'flutter', boss: true },
  B02: { material: 'ape', hz: 76, wave: 'saw', color: 'brown', airHz: 520, airEndHz: 260, air: 0.5, reverb: 0.24, dur: 1.3, impact: 'heavy', boss: true },
  B03: { material: 'watcher', hz: 131, wave: 'bell', color: 'pink', airHz: 900, airEndHz: 1200, air: 0.2, reverb: 0.3, dur: 1.3, impact: 'heavy', boss: true },
};

const KEY_TO_MODE: Record<EnemySfxKey, EnemyCueMode> = {
  ENM_TELEGRAPH: 'telegraph', ENM_ATTACK: 'attack', ENM_HIT: 'hit', ENM_DEATH: 'death',
  ENM_AURA_START: 'auraStart', ENM_AURA_STOP: 'auraStop', ENM_PHASE: 'phase',
};

const BASE_DURATION: Record<EnemyCueMode, number> = {
  telegraph: 320, attack: 380, hit: 130, death: 640, auraStart: 420, auraStop: 340, phase: 520,
};
const MODE_PITCH: Record<EnemyCueMode, number> = {
  telegraph: 0.86, attack: 1, hit: 1.42, death: 0.72, auraStart: 1.12, auraStop: 0.9, phase: 1.25,
};

interface SigCtx {
  readonly p: EnemyParams;
  readonly durMs: number;
  readonly pitch: number;
  readonly mode: EnemyCueMode;
}

const sc = (refMs: number, durMs: number): number => Math.max(12, (refMs * durMs) / 400);

const SIGNATURES: Record<EnemyMaterial, (c: SigCtx) => LayerSpec[]> = {
  wisp: ({ p, durMs, pitch }) => layers(
    hum({ durMs, freqHz: p.hz * pitch, endHz: p.hz * pitch * 0.9, wave: 'soft', harmonics: 4, amp: 0.55, attackMs: durMs * 0.16, releaseMs: durMs * 0.3, vibratoHz: 2.2, vibratoCents: 24, tremoloHz: 1.3, tremoloDepth: 0.2 }),
    breath({ durMs: durMs * 0.95, color: 'pink', filterHz: p.airHz, filterEndHz: p.airEndHz, filterMode: 'bandpass', resonance: 1.1, amp: p.air, attackMs: durMs * 0.14, releaseMs: durMs * 0.3 }),
    delayed(pulse({ durMs: sc(110, durMs), freqHz: p.hz * 2.6 * pitch, wave: 'soft', amp: 0.18, clickAmp: 0.12, clickFilterHz: 900, decayMs: 26 }), durMs * 0.2),
    delayed(pulse({ durMs: sc(100, durMs), freqHz: p.hz * 2.3 * pitch, wave: 'soft', amp: 0.13, clickAmp: 0.1, clickFilterHz: 800, decayMs: 22 }), durMs * 0.55),
  ),
  moth: ({ p, durMs, pitch }) => layers(
    grain({ durMs, grainHz: 34, grainMs: 4, color: 'white', filterMode: 'bandpass', filterHz: 2600, amp: 0.5, attackMs: 30, releaseMs: durMs * 0.2, grainMin: 0.25, grainMax: 1 }),
    hum({ durMs: durMs * 0.95, freqHz: p.hz * pitch, endHz: p.hz * pitch * 0.86, wave: 'flute', harmonics: 3, amp: 0.25, attackMs: 40, releaseMs: durMs * 0.2, vibratoHz: 26, vibratoCents: 18 }),
    delayed(grain({ durMs: durMs * 0.85, grainHz: 22, grainMs: 6, color: 'pink', filterMode: 'bandpass', filterHz: 4200, amp: 0.25, attackMs: 20, releaseMs: durMs * 0.2, grainMin: 0.3, grainMax: 1 }), durMs * 0.1),
  ),
  paper: ({ p, durMs, pitch }) => layers(
    zip({ durMs: sc(150, durMs), startHz: 900 * pitch, endHz: 320 * pitch, wave: 'reed', amp: 0.3, airAmp: 0.35, filterMode: 'bandpass', resonance: 1.8, releaseMs: 40 }),
    delayed(sweep({ durMs: sc(160, durMs), freqHz: p.hz * 9 * pitch, endHz: p.hz * 15 * pitch, wave: 'reed', harmonics: 6, amp: 0.42, attackMs: 10, releaseMs: 70, vibratoHz: 14, vibratoCents: 22 }), durMs * 0.38),
    grain({ durMs: durMs * 0.8, grainHz: 16, grainMs: 5, color: 'white', filterMode: 'bandpass', filterHz: 3000, amp: 0.22, attackMs: 40, releaseMs: durMs * 0.25 }),
  ),
  stone: ({ p, durMs, pitch }) => layers(
    grain({ durMs: durMs * 0.55, grainHz: 15, grainMs: 9, color: 'brown', filterHz: 480, amp: 0.5, attackMs: durMs * 0.15, releaseMs: durMs * 0.2 }),
    hum({ durMs: durMs * 0.5, freqHz: p.hz * pitch, endHz: p.hz * pitch * 0.8, wave: 'soft', harmonics: 4, amp: 0.35, attackMs: durMs * 0.2, releaseMs: durMs * 0.2 }),
    delayed(boom({ durMs: sc(150, durMs), startHz: 96 * pitch, endHz: 46 * pitch, bodyAmp: 0.55, noiseAmp: 0.25, filterHz: 280, decayMs: sc(60, durMs), releaseMs: sc(90, durMs), clickAmp: 0 }), durMs * 0.16),
    delayed(boom({ durMs: sc(140, durMs), startHz: 86 * pitch, endHz: 42 * pitch, bodyAmp: 0.45, noiseAmp: 0.2, filterHz: 240, decayMs: sc(55, durMs), releaseMs: sc(80, durMs), clickAmp: 0 }), durMs * 0.5),
  ),
  clay: ({ p, durMs, pitch }) => layers(
    hum({ durMs: durMs * 0.8, freqHz: p.hz * pitch, endHz: p.hz * pitch * 1.35, wave: 'soft', harmonics: 4, amp: 0.5, attackMs: durMs * 0.35, releaseMs: durMs * 0.2, vibratoHz: 3.2, vibratoCents: 30 }),
    grain({ durMs: durMs * 0.7, grainHz: 18, grainMs: 6, color: 'white', filterMode: 'bandpass', filterHz: 1200, amp: 0.32, attackMs: durMs * 0.25, releaseMs: durMs * 0.15 }),
    delayed(boom({ durMs: sc(170, durMs), startHz: 110 * pitch, endHz: 54 * pitch, bodyAmp: 0.4, noiseAmp: 0.35, filterHz: 600, decayMs: sc(70, durMs), releaseMs: sc(80, durMs), clickAmp: 0.15 }), durMs * 0.4),
  ),
  mask: ({ p, durMs, pitch }) => layers(
    hum({ durMs, freqHz: p.hz * pitch, wave: 'soft', harmonics: 7, amp: 0.55, attackMs: durMs * 0.2, releaseMs: durMs * 0.25, vibratoHz: 4.5, vibratoCents: 22, tremoloHz: 2.3, tremoloDepth: 0.14 }),
    hum({ durMs: durMs * 0.95, freqHz: p.hz * 1.5 * pitch, wave: 'soft', harmonics: 5, amp: 0.32, attackMs: durMs * 0.25, releaseMs: durMs * 0.25, vibratoHz: 3.1, vibratoCents: 18 }),
    hum({ durMs: durMs * 0.9, freqHz: p.hz * 3.35 * pitch, endHz: p.hz * 3.75 * pitch, wave: 'flute', harmonics: 3, amp: 0.2, attackMs: durMs * 0.3, releaseMs: durMs * 0.2, tremoloHz: 6.5, tremoloDepth: 0.35 }),
    breath({ durMs: durMs * 0.9, color: 'pink', filterHz: 900, filterEndHz: 1400, filterMode: 'bandpass', amp: p.air, attackMs: durMs * 0.3, releaseMs: durMs * 0.2 }),
  ),
  spore: ({ p, durMs, pitch }) => layers(
    sweep({ durMs: durMs * 0.7, freqHz: 70 * pitch, endHz: 140 * pitch, wave: 'soft', harmonics: 4, amp: 0.5, attackMs: durMs * 0.45, releaseMs: durMs * 0.2 }),
    breath({ durMs, color: 'white', filterHz: p.airHz, filterEndHz: p.airEndHz, filterMode: 'bandpass', resonance: 1.6, amp: p.air, attackMs: durMs * 0.3, releaseMs: durMs * 0.25 }),
    grain({ durMs: durMs * 0.8, grainHz: 9, grainMs: 12, color: 'pink', filterMode: 'bandpass', filterHz: 1500, amp: 0.3, attackMs: durMs * 0.2, releaseMs: durMs * 0.2 }),
    delayed(pulse({ durMs: sc(120, durMs), freqHz: p.hz * 1.5 * pitch, wave: 'sine', amp: 0.25, clickAmp: 0, decayMs: 60 }), durMs * 0.35),
  ),
  ink: ({ p, durMs, pitch }) => layers(
    hum({ durMs, freqHz: 65 * pitch, endHz: 88 * pitch, wave: 'saw', harmonics: 5, amp: 0.4, attackMs: durMs * 0.15, releaseMs: durMs * 0.25, tremoloHz: 5, tremoloDepth: 0.25 }),
    breath({ durMs, color: 'pink', filterHz: p.airHz, filterEndHz: p.airEndHz, filterMode: 'bandpass', resonance: 1.4, amp: p.air, attackMs: durMs * 0.12, releaseMs: durMs * 0.3 }),
    grain({ durMs: durMs * 0.9, grainHz: 8, grainMs: 8, color: 'brown', filterHz: 600, amp: 0.3, attackMs: durMs * 0.1, releaseMs: durMs * 0.25 }),
    delayed(zip({ durMs: sc(150, durMs), startHz: 420 * pitch, endHz: 160 * pitch, wave: 'saw', amp: 0.22, airAmp: 0.25 }), durMs * 0.2),
    delayed(zip({ durMs: sc(120, durMs), startHz: 380 * pitch, endHz: 140 * pitch, wave: 'saw', amp: 0.18, airAmp: 0.2 }), durMs * 0.5),
  ),
  bellpuppet: ({ p, durMs, pitch }) => layers(
    ring({ durMs: durMs * 0.9, freqHz: p.hz * pitch, wave: 'bell', amp: 0.6, vibratoHz: 17, vibratoCents: 38 }),
    delayed(ring({ durMs: durMs * 0.8, freqHz: p.hz * 1.337 * pitch, wave: 'metal', amp: 0.45, vibratoHz: 19, vibratoCents: 42 }), durMs * 0.16),
    delayed(ring({ durMs: durMs * 0.7, freqHz: p.hz * 1.5 * pitch, wave: 'metal', amp: 0.35, vibratoHz: 21, vibratoCents: 36 }), durMs * 0.32),
    delayed(pulse({ durMs: sc(90, durMs), freqHz: 240 * pitch, wave: 'soft', amp: 0.2, clickAmp: 0.15, clickFilterHz: 700, decayMs: 40 }), durMs * 0.08),
    grain({ durMs: durMs * 0.8, grainHz: 14, grainMs: 6, color: 'brown', filterHz: 900, amp: 0.2, attackMs: 20, releaseMs: durMs * 0.2 }),
  ),
  wax: ({ p, durMs, pitch }) => layers(
    hum({ durMs, freqHz: p.hz * pitch, endHz: p.hz * pitch * 0.66, wave: 'soft', harmonics: 5, amp: 0.5, attackMs: durMs * 0.3, releaseMs: durMs * 0.3, tremoloHz: 2.1, tremoloDepth: 0.3 }),
    grain({ durMs: durMs * 0.95, grainHz: 6, grainMs: 30, color: 'pink', filterMode: 'bandpass', filterHz: 900, amp: 0.4, attackMs: durMs * 0.2, releaseMs: durMs * 0.25 }),
    delayed(sweep({ durMs: durMs * 0.6, freqHz: 520 * pitch, endHz: 140 * pitch, wave: 'soft', harmonics: 3, amp: 0.35, attackMs: 20, releaseMs: durMs * 0.3 }), durMs * 0.25),
    delayed(pulse({ durMs: sc(160, durMs), freqHz: 300 * pitch, endHz: 180 * pitch, wave: 'sine', amp: 0.25, clickAmp: 0.05, decayMs: 80 }), durMs * 0.45),
  ),
  iron: ({ p, durMs, pitch }) => layers(
    sweep({ durMs: durMs * 0.75, freqHz: p.hz * pitch, endHz: p.hz * 0.86 * pitch, wave: 'saw', harmonics: 8, amp: 0.4, attackMs: durMs * 0.25, releaseMs: durMs * 0.25, vibratoHz: 5.5, vibratoCents: 16 }),
    ring({ durMs: durMs * 0.9, freqHz: p.hz * 2.9 * pitch, wave: 'metal', amp: 0.32, detuneCents: 14 }),
    delayed(boom({ durMs: durMs * 0.6, startHz: 78 * pitch, endHz: 36 * pitch, bodyAmp: 0.6, noiseAmp: 0.3, filterHz: 380, decayMs: durMs * 0.25, releaseMs: durMs * 0.2, clickAmp: 0 }), durMs * 0.3),
    grain({ durMs: durMs * 0.7, grainHz: 11, grainMs: 8, color: 'brown', filterHz: 700, amp: 0.28, attackMs: 30, releaseMs: durMs * 0.2 }),
  ),
  shadow: ({ p, durMs, pitch }) => layers(
    sweep({ durMs: durMs * 0.5, freqHz: p.hz * 9.2 * pitch, endHz: p.hz * 3.46 * pitch, wave: 'sine', harmonics: 2, amp: 0.4, attackMs: durMs * 0.3, releaseMs: durMs * 0.12 }),
    breath({ durMs, color: 'brown', filterHz: p.airHz, filterEndHz: p.airEndHz, filterMode: 'bandpass', amp: p.air, attackMs: durMs * 0.1, releaseMs: durMs * 0.2 }),
    delayed(pulse({ durMs: sc(70, durMs), freqHz: p.hz * 7.3 * pitch, wave: 'reed', amp: 0.3, clickAmp: 0.1, clickFilterHz: 3000, decayMs: 34 }), durMs * 0.5),
    delayed(chime({ durMs: sc(120, durMs), freqHz: p.hz * 10.1 * pitch, wave: 'sine', harmonics: 2, amp: 0.24 }), durMs * 0.56),
  ),
  gong: ({ p, durMs, pitch }) => layers(
    ring({ durMs: durMs * 0.95, freqHz: p.hz * pitch, wave: 'bell', amp: 0.7, detuneCents: -6 }),
    delayed(ring({ durMs: durMs * 0.85, freqHz: p.hz * 1.32 * pitch, wave: 'bell', amp: 0.42 }), durMs * 0.08),
    hum({ durMs: durMs * 0.9, freqHz: p.hz * 0.7 * pitch, wave: 'soft', harmonics: 5, amp: 0.35, attackMs: durMs * 0.25, releaseMs: durMs * 0.25, vibratoHz: 2.1, vibratoCents: 22 }),
    delayed(pulse({ durMs: sc(80, durMs), freqHz: 520 * pitch, wave: 'soft', amp: 0.3, clickAmp: 0.22, clickFilterHz: 1200, decayMs: 30 }), durMs * 0.28),
    delayed(pulse({ durMs: sc(80, durMs), freqHz: 470 * pitch, wave: 'soft', amp: 0.26, clickAmp: 0.2, clickFilterHz: 1100, decayMs: 30 }), durMs * 0.52),
    breath({ durMs: durMs * 0.9, color: 'pink', filterHz: 700, filterEndHz: 420, filterMode: 'bandpass', amp: 0.25, attackMs: durMs * 0.2, releaseMs: durMs * 0.3 }),
  ),
  coffin: ({ p, durMs, pitch }) => layers(
    zip({ durMs: durMs * 0.42, startHz: 420 * pitch, endHz: 180 * pitch, wave: 'triangle', amp: 0.3, airAmp: 0.35, filterMode: 'bandpass', resonance: 1.4 }),
    delayed(zip({ durMs: durMs * 0.35, startHz: 360 * pitch, endHz: 160 * pitch, wave: 'triangle', amp: 0.26, airAmp: 0.3 }), durMs * 0.22),
    boom({ durMs: durMs * 0.7, startHz: 96 * pitch, endHz: 38 * pitch, bodyAmp: 0.55, noiseAmp: 0.5, filterHz: 350, decayMs: durMs * 0.3, releaseMs: durMs * 0.2, clickAmp: 0 }),
    delayed(whoosh({ durMs: durMs * 0.45, filterStart: 700, filterEnd: 280, color: 'pink', amp: 0.35, attackMs: 20, releaseMs: durMs * 0.2 }), durMs * 0.15),
    delayed(whoosh({ durMs: durMs * 0.4, filterStart: 650, filterEnd: 320, color: 'pink', amp: 0.3, attackMs: 20, releaseMs: durMs * 0.2 }), durMs * 0.4),
    grain({ durMs: durMs * 0.8, grainHz: 8, grainMs: 12, color: 'brown', filterHz: 650, amp: 0.3, attackMs: 20, releaseMs: durMs * 0.2 }),
  ),
  tower: ({ p, durMs, pitch }) => layers(
    ring({ durMs, freqHz: p.hz * pitch, wave: 'bell', amp: 0.75, attackMs: 2 }),
    delayed(ring({ durMs: durMs * 0.9, freqHz: p.hz * 1.5 * pitch, wave: 'bell', amp: 0.35 }), durMs * 0.04),
    hum({ durMs: durMs * 0.95, freqHz: p.hz * 0.5 * pitch, wave: 'soft', harmonics: 6, amp: 0.38, attackMs: durMs * 0.2, releaseMs: durMs * 0.3 }),
    delayed(chime({ durMs: sc(180, durMs), freqHz: 1568 * pitch, wave: 'sine', harmonics: 2, amp: 0.14 }), durMs * 0.38),
    delayed(chime({ durMs: sc(160, durMs), freqHz: 1976 * pitch, wave: 'sine', harmonics: 2, amp: 0.1 }), durMs * 0.6),
    breath({ durMs: durMs * 0.95, color: 'brown', filterHz: 500, filterEndHz: 260, filterMode: 'bandpass', amp: p.air, attackMs: durMs * 0.3, releaseMs: durMs * 0.3 }),
  ),
  eyes: ({ p, durMs, pitch }) => layers(
    hum({ durMs, freqHz: p.hz * pitch, wave: 'soft', harmonics: 6, amp: 0.45, attackMs: durMs * 0.2, releaseMs: durMs * 0.25, tremoloHz: 2.6, tremoloDepth: 0.16 }),
    hum({ durMs: durMs * 0.9, freqHz: p.hz * 2 * pitch, wave: 'soft', harmonics: 4, amp: 0.26, attackMs: durMs * 0.25, releaseMs: durMs * 0.25 }),
    grain({ durMs: durMs * 0.9, grainHz: 24, grainMs: 6, color: 'pink', filterMode: 'bandpass', filterHz: 1800, amp: 0.34, attackMs: durMs * 0.15, releaseMs: durMs * 0.25, grainMin: 0.25, grainMax: 1 }),
    breath({ durMs: durMs * 0.9, color: 'pink', filterHz: 1400, filterEndHz: 2400, filterMode: 'bandpass', amp: p.air, attackMs: durMs * 0.3, releaseMs: durMs * 0.25 }),
    delayed(chime({ durMs: durMs * 0.3, freqHz: 2349 * pitch, wave: 'sine', harmonics: 2, amp: 0.14, vibratoHz: 9, vibratoCents: 24 }), durMs * 0.25),
    delayed(chime({ durMs: durMs * 0.3, freqHz: 2637 * pitch, wave: 'sine', harmonics: 2, amp: 0.12, vibratoHz: 11, vibratoCents: 22 }), durMs * 0.45),
  ),
  ape: ({ p, durMs, pitch }) => layers(
    boom({ durMs: durMs * 0.55, startHz: 105 * pitch, endHz: 55 * pitch, bodyAmp: 0.65, noiseAmp: 0.35, filterHz: 280, decayMs: durMs * 0.2, releaseMs: durMs * 0.15, clickAmp: 0 }),
    delayed(boom({ durMs: durMs * 0.45, startHz: 90 * pitch, endHz: 48 * pitch, bodyAmp: 0.5, noiseAmp: 0.3, filterHz: 240, decayMs: durMs * 0.16, releaseMs: durMs * 0.12, clickAmp: 0 }), durMs * 0.28),
    grain({ durMs: durMs * 0.85, grainHz: 26, grainMs: 5, color: 'brown', filterHz: 1000, amp: 0.36, attackMs: durMs * 0.15, releaseMs: durMs * 0.2 }),
    breath({ durMs: durMs * 0.45, color: 'brown', filterHz: 520, filterEndHz: 260, filterMode: 'bandpass', resonance: 1.5, amp: p.air, attackMs: durMs * 0.08, releaseMs: durMs * 0.2 }),
    hum({ durMs: durMs * 0.8, freqHz: p.hz * pitch, wave: 'saw', harmonics: 6, amp: 0.26, attackMs: durMs * 0.2, releaseMs: durMs * 0.2 }),
  ),
  watcher: ({ p, durMs, pitch }) => layers(
    pulse({ durMs: sc(120, durMs), freqHz: 130 * pitch, wave: 'soft', amp: 0.35, clickAmp: 0.2, clickFilterHz: 650, decayMs: 46 }),
    delayed(pulse({ durMs: sc(110, durMs), freqHz: 118 * pitch, wave: 'soft', amp: 0.3, clickAmp: 0.18, clickFilterHz: 600, decayMs: 42 }), durMs * 0.3),
    ring({ durMs: durMs * 0.95, freqHz: p.hz * pitch, wave: 'bell', amp: 0.62 }),
    delayed(ring({ durMs: durMs * 0.85, freqHz: p.hz * 1.5 * pitch, wave: 'bell', amp: 0.36 }), durMs * 0.12),
    hum({ durMs: durMs * 0.9, freqHz: p.hz * 0.5 * pitch, wave: 'soft', harmonics: 5, amp: 0.32, attackMs: durMs * 0.25, releaseMs: durMs * 0.25 }),
    breath({ durMs: durMs * 0.8, color: 'pink', filterHz: 900, filterEndHz: 1200, filterMode: 'bandpass', amp: p.air, attackMs: durMs * 0.25, releaseMs: durMs * 0.25 }),
  ),
};

function impactAccent(p: EnemyParams, durMs: number, pitch: number): LayerSpec[] {
  switch (p.impact) {
    case 'light':
      return layers(
        strike({ durMs: Math.min(300, durMs), freqHz: p.hz * 1.5 * pitch, wave: p.wave, bodyAmp: 0.35, noiseAmp: 0.45, filterHz: Math.min(5000, p.airHz), filterMode: 'bandpass', decayMs: 36, releaseMs: 80 }),
        zip({ durMs: Math.min(260, durMs), startHz: p.hz * 2.2 * pitch, endHz: p.hz * 0.9 * pitch, wave: 'soft', amp: 0.22, airAmp: 0.25 }),
      );
    case 'heavy':
      return layers(
        boom({ durMs: Math.min(420, durMs), startHz: p.hz * 0.95 * pitch, endHz: p.hz * 0.36 * pitch, bodyAmp: 0.65, noiseAmp: 0.45, filterHz: 520, decayMs: Math.min(150, durMs * 0.35), releaseMs: Math.min(140, durMs * 0.3), clickAmp: 0.15 }),
        strike({ durMs: Math.min(170, durMs), wave: 'triangle', noiseAmp: 0.4, filterHz: 700, bodyAmp: 0, decayMs: 30, releaseMs: 60 }),
      );
    case 'flutter':
      return layers(
        whoosh({ durMs: Math.min(360, durMs), filterStart: p.airHz * 1.25, filterEnd: p.airHz * 0.4, color: 'pink', amp: 0.5, attackMs: 40, releaseMs: 140 }),
        grain({ durMs: Math.min(340, durMs), grainHz: 36, grainMs: 5, color: 'white', filterMode: 'bandpass', filterHz: Math.min(5000, p.airHz * 1.1), amp: 0.3, attackMs: 20, releaseMs: 100 }),
      );
    case 'shriek':
      return layers(
        sweep({ durMs: Math.min(320, durMs), freqHz: p.hz * 1.6 * pitch, endHz: p.hz * 2.8 * pitch, wave: 'reed', harmonics: 6, amp: 0.48, attackMs: 14, releaseMs: 110, vibratoHz: 15, vibratoCents: 20 }),
        strike({ durMs: Math.min(120, durMs), noiseAmp: 0.4, filterHz: Math.min(5000, p.airHz * 1.3), filterMode: 'highpass', bodyAmp: 0, decayMs: 16, releaseMs: 40 }),
      );
    case 'drip':
      return layers(
        sweep({ durMs: Math.min(360, durMs), freqHz: p.hz * 3.2 * pitch, endHz: p.hz * 0.9 * pitch, wave: 'soft', harmonics: 4, amp: 0.35, attackMs: 30, releaseMs: 150 }),
        breath({ durMs: Math.min(340, durMs), color: 'pink', filterHz: 1700, filterEndHz: 500, filterMode: 'bandpass', resonance: 1.6, amp: 0.4, attackMs: 20, releaseMs: 140 }),
        boom({ durMs: Math.min(260, durMs), startHz: 120 * pitch, endHz: 58 * pitch, bodyAmp: 0.35, noiseAmp: 0.2, filterHz: 600, decayMs: 90, releaseMs: 80, clickAmp: 0 }),
      );
  }
}

function keyExtras(key: EnemySfxKey, p: EnemyParams, durMs: number, pitch: number, phase: number): LayerSpec[] {
  const out: LayerSpec[] = [];
  if (p.material === 'ink' && (key === 'ENM_PHASE' || key === 'ENM_ATTACK' || key === 'ENM_TELEGRAPH')) {
    const step = Math.max(44, 96 - phase * 12);
    for (let i = 0; i < 4; i++) {
      out.push(...delayed(pulse({ durMs: 46, freqHz: p.hz * (1.4 + i * 0.22) * pitch, wave: 'saw', amp: 0.22, clickAmp: 0.1, clickFilterHz: 1500, decayMs: 30 }), Math.min(durMs * 0.72, durMs * 0.2 + i * step)));
    }
  }
  if (p.material === 'spore' && key === 'ENM_DEATH') {
    out.push(...delayed(boom({ durMs: durMs * 0.6, startHz: 130, endHz: 48, bodyAmp: 0.6, noiseAmp: 0.6, filterHz: 900, decayMs: 150, releaseMs: 150 }), durMs * 0.12));
  }
  if (key === 'ENM_PHASE') {
    const mult = p.boss ? 3 : p.elite ? 2 : 1.5;
    out.push(delayed(ring({ durMs: durMs * 0.6, freqHz: p.hz * mult * pitch, wave: 'bell', amp: 0.24 }), durMs * 0.3));
  }
  if (p.elite || p.boss) {
    out.push(delayed(chime({ durMs: durMs * 0.35, freqHz: p.hz * 4 * pitch, wave: 'sine', harmonics: 2, amp: 0.1 }), durMs * 0.45));
  }
  return out;
}

function modeAccent(p: EnemyParams, mode: EnemyCueMode, durMs: number, pitch: number): LayerSpec[] {
  switch (mode) {
    case 'telegraph':
      return layers(
        sweep({ durMs: durMs * 0.85, freqHz: p.hz * 1.1 * pitch, endHz: p.hz * 1.35 * pitch, wave: 'sine', harmonics: 2, amp: 0.2, attackMs: durMs * 0.5, releaseMs: durMs * 0.25 }),
        breath({ durMs: durMs * 0.8, color: 'pink', filterHz: p.airHz * 1.2, filterEndHz: p.airHz * 1.7, filterMode: 'bandpass', amp: 0.2, attackMs: durMs * 0.45, releaseMs: durMs * 0.2 }),
      );
    case 'attack':
      return impactAccent(p, durMs, pitch);
    case 'hit':
      return layers(
        strike({ durMs: Math.min(110, durMs), freqHz: p.hz * 2.3 * pitch, wave: p.wave === 'reed' ? 'triangle' : p.wave === 'bell' ? 'soft' : p.wave, bodyAmp: 0.3, noiseAmp: 0.4, filterHz: Math.min(6000, p.airHz * 1.2), filterMode: p.impact === 'heavy' ? 'lowpass' : 'bandpass', decayMs: 22, releaseMs: 44 }),
        pluck({ durMs: Math.min(120, durMs), freqHz: p.hz * 2.8 * pitch, wave: 'soft', amp: 0.3 }),
      );
    case 'death':
      return layers(
        sweep({ durMs: durMs * 0.8, freqHz: p.hz * 1.2 * pitch, endHz: p.hz * 0.38 * pitch, wave: 'soft', harmonics: 4, amp: 0.35, attackMs: 20, releaseMs: durMs * 0.35 }),
        breath({ durMs: durMs * 0.8, color: 'pink', filterHz: p.airHz, filterEndHz: p.airHz * 0.4, filterMode: 'bandpass', amp: 0.28, attackMs: 30, releaseMs: durMs * 0.35 }),
      );
    case 'auraStart':
      return layers(
        sweep({ durMs: durMs * 0.7, freqHz: p.hz * 0.9 * pitch, endHz: p.hz * 1.6 * pitch, wave: 'soft', harmonics: 4, amp: 0.32, attackMs: durMs * 0.35, releaseMs: durMs * 0.2 }),
        chime({ durMs: durMs * 0.7, freqHz: p.hz * 2 * pitch, wave: 'sine', harmonics: 3, amp: 0.26 }),
      );
    case 'auraStop':
      return layers(
        sweep({ durMs: durMs * 0.7, freqHz: p.hz * 1.5 * pitch, endHz: p.hz * 0.8 * pitch, wave: 'soft', harmonics: 4, amp: 0.3, attackMs: durMs * 0.1, releaseMs: durMs * 0.35 }),
        chime({ durMs: durMs * 0.6, freqHz: p.hz * 2 * pitch, endHz: p.hz * 1.5 * pitch, wave: 'sine', harmonics: 3, amp: 0.22 }),
      );
    case 'phase':
      return layers(
        ring({ durMs: durMs * 0.8, freqHz: (p.hz > 300 ? p.hz * 0.75 : p.hz * 2) * pitch, wave: 'metal', amp: 0.35 }),
        delayed(sweep({ durMs: durMs * 0.6, freqHz: p.hz * 1.6 * pitch, endHz: p.hz * 0.8 * pitch, wave: 'reed', harmonics: 5, amp: 0.3, attackMs: 10, releaseMs: durMs * 0.3 }), durMs * 0.18),
      );
  }
}

/** Every enemy cue key the resolver supports. */
export const ENEMY_KEYS: readonly EnemySfxKey[] = ENEMY_SFX_KEYS;

/**
 * Resolve an enemy cue. Keys: ENM_TELEGRAPH (windup only; warning cues stay separate WARN_*),
 * ENM_ATTACK, ENM_HIT, ENM_DEATH, ENM_AURA_START, ENM_AURA_STOP, ENM_PHASE.
 * phase (0-based) raises pitch and selects a distinct seeded/cached variant for elite/boss transitions.
 */
export function resolveEnemyCue(key: EnemySfxKey, enemyId: EnemyId, phase = 0): ResolvedCue | null {
  const p = ENEMY_DESIGNS[enemyId];
  if (!p || !(key in KEY_TO_MODE)) return null;
  const mode = KEY_TO_MODE[key];
  const ph = clamp(phase, 0, 4);
  const durMs = Math.round(BASE_DURATION[mode] * p.dur);
  const pitch = MODE_PITCH[mode] * (1 + 0.06 * ph);
  const sig = SIGNATURES[p.material]({ p, durMs, pitch, mode });
  const acc = modeAccent(p, mode, durMs, pitch);
  const extra = keyExtras(key, p, durMs, pitch, ph);
  const reverb = Math.min(0.4, p.reverb + (mode === 'death' || mode === 'phase' ? 0.05 : 0));
  const spec = voice(durMs, [...sig, ...acc, ...extra], { gain: -3, reverb });
  return cue(`enemy.${enemyId}.${mode}`, spec, ph > 0 ? `phase${ph}` : '');
}
