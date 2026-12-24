/**
 * Weapon / special-weapon cue recipes (docs/19 weapon family; docs/12 §7.2 listening signatures).
 * Every source has a distinct cast and hit cue; sustained weapons also expose a loop recipe
 * selected by WPN_LOOP_START. W10/WE10 resolve two perceptually different voicings (skin A default, B).
 */

import type { WeaponSourceId } from '../contract';
import type { VoiceSpec } from '../dsp/synth';
import {
  breath, boom, chime, delayed, grain, hum, layers, pluck, pulse, ring, strike, sweep, voice, whoosh, zip,
} from '../recipes/families';
import { cue, type ResolvedCue, type WeaponSkin, weaponVariantOf, weaponSkinOf } from '../recipes';

type WeaponBuilder = (skin: WeaponSkin) => VoiceSpec;

const noSkin = (build: () => VoiceSpec): WeaponBuilder => () => build();
const rev = { reverb: 0.08 };

/** Cast cues: WPN_CAST. Warm lamp/wood/paper/copper palette for early weapons; mechanical/air for W10–W17. */
export const WEAPON_CAST_BUILDERS: Record<WeaponSourceId, WeaponBuilder> = {
  W01: noSkin(() => voice(240, layers(
    whoosh({ durMs: 240, filterStart: 420, filterEnd: 1500, color: 'pink', resonance: 1.2, amp: 0.8, attackMs: 55, releaseMs: 140 }),
    hum({ durMs: 220, freqHz: 118, endHz: 172, wave: 'soft', amp: 0.6, harmonics: 5, attackMs: 30, releaseMs: 110 }),
  ), { gain: -3, ...rev })),
  W02: noSkin(() => voice(150, layers(
    chime({ durMs: 120, freqHz: 2349, wave: 'sine', harmonics: 2, amp: 0.8 }),
    delayed(chime({ durMs: 110, freqHz: 3136, wave: 'sine', harmonics: 2, amp: 0.55 }), 20),
    strike({ durMs: 60, noiseAmp: 0.25, filterHz: 4200, filterMode: 'highpass', bodyAmp: 0, decayMs: 10, releaseMs: 20 }),
  ), { gain: -6, reverb: 0.05 })),
  W03: noSkin(() => voice(480, layers(
    ring({ durMs: 460, freqHz: 523, wave: 'bell', amp: 0.9 }),
    chime({ durMs: 300, freqHz: 1046, wave: 'sine', harmonics: 2, amp: 0.35 }),
  ), { gain: -3, reverb: 0.18 })),
  W04: noSkin(() => voice(300, layers(
    whoosh({ durMs: 280, filterStart: 650, filterEnd: 2300, color: 'pink', amp: 0.8, attackMs: 40, releaseMs: 130 }),
    zip({ durMs: 200, startHz: 480, endHz: 900, wave: 'triangle', amp: 0.35, airAmp: 0.12 }),
    pluck({ durMs: 180, freqHz: 392, wave: 'triangle', amp: 0.35 }),
  ), { gain: -4, ...rev })),
  W05: noSkin(() => voice(420, layers(
    grain({ durMs: 420, grainHz: 20, grainMs: 8, color: 'brown', filterHz: 1400, amp: 0.8, attackMs: 25, releaseMs: 150 }),
    hum({ durMs: 280, freqHz: 140, wave: 'soft', harmonics: 4, amp: 0.6, attackMs: 90, releaseMs: 120 }),
    breath({ durMs: 350, filterHz: 700, filterEndHz: 300, color: 'pink', amp: 0.3, attackMs: 60, releaseMs: 200 }),
  ), { gain: -5, reverb: 0.1 })),
  W06: noSkin(() => voice(220, layers(
    whoosh({ durMs: 120, filterStart: 900, filterEnd: 2200, color: 'pink', amp: 0.7, attackMs: 18, releaseMs: 60 }),
    delayed(whoosh({ durMs: 100, filterStart: 1100, filterEnd: 2600, color: 'pink', amp: 0.5, attackMs: 14, releaseMs: 50 }), 70),
    delayed(whoosh({ durMs: 90, filterStart: 1300, filterEnd: 2800, color: 'pink', amp: 0.38, attackMs: 12, releaseMs: 45 }), 130),
  ), { gain: -5, ...rev })),
  W07: noSkin(() => voice(480, layers(
    hum({ durMs: 460, freqHz: 82.4, wave: 'soft', harmonics: 6, amp: 0.8, attackMs: 90, releaseMs: 150 }),
    hum({ durMs: 420, freqHz: 123.5, wave: 'soft', amp: 0.3, attackMs: 110, releaseMs: 140 }),
    breath({ durMs: 440, filterHz: 500, filterEndHz: 220, color: 'brown', amp: 0.55, attackMs: 70, releaseMs: 180 }),
  ), { gain: -5, reverb: 0.12 })),
  W08: noSkin(() => voice(320, layers(
    grain({ durMs: 120, grainHz: 55, grainMs: 4, color: 'white', filterMode: 'bandpass', filterHz: 3200, amp: 0.5, attackMs: 5, sustain: 1, releaseMs: 20 }),
    delayed(strike({ durMs: 240, freqHz: 130, wave: 'triangle', bodyAmp: 0.6, noiseAmp: 0.55, filterHz: 1300, decayMs: 40, releaseMs: 100 }), 95),
    delayed(boom({ durMs: 220, startHz: 100, endHz: 44, bodyAmp: 0.45, noiseAmp: 0.3, clickAmp: 0, filterHz: 900, decayMs: 90, releaseMs: 90 }), 95),
  ), { gain: -4, reverb: 0.06 })),
  W09: noSkin(() => voice(200, layers(
    zip({ durMs: 180, startHz: 700, endHz: 2300, wave: 'reed', amp: 0.55, airAmp: 0.2 }),
    chime({ durMs: 160, freqHz: 1568, wave: 'sine', harmonics: 2, amp: 0.4 }),
  ), { gain: -5, reverb: 0.12 })),
  W10: (skin) => (skin === 'B'
    ? voice(210, layers(
        chime({ durMs: 80, freqHz: 1318, wave: 'flute', harmonics: 3, amp: 0.5, attackMs: 6, releaseMs: 50 }),
        delayed(chime({ durMs: 80, freqHz: 1568, wave: 'flute', harmonics: 3, amp: 0.42, attackMs: 6, releaseMs: 50 }), 55),
        delayed(chime({ durMs: 80, freqHz: 1865, wave: 'flute', harmonics: 3, amp: 0.36, attackMs: 6, releaseMs: 50 }), 105),
        whoosh({ durMs: 170, filterStart: 2400, filterEnd: 3400, color: 'pink', amp: 0.45, attackMs: 20, releaseMs: 90 }),
        delayed(pulse({ durMs: 60, freqHz: 2637, wave: 'sine', amp: 0.18, clickAmp: 0, clickFilterHz: 3000, decayMs: 40 }), 60),
      ), { gain: -5, ...rev })
    : voice(230, layers(
        pulse({ durMs: 70, freqHz: 330, wave: 'reed', amp: 0.75, clickAmp: 0.35, clickFilterHz: 2600, decayMs: 46 }),
        delayed(pulse({ durMs: 70, freqHz: 360, wave: 'reed', amp: 0.7, clickAmp: 0.3, clickFilterHz: 2500, decayMs: 46 }), 65),
        delayed(pulse({ durMs: 70, freqHz: 330, wave: 'reed', amp: 0.65, clickAmp: 0.3, clickFilterHz: 2400, decayMs: 46 }), 130),
        breath({ durMs: 180, filterHz: 1400, color: 'white', filterMode: 'bandpass', amp: 0.16, attackMs: 20, releaseMs: 100 }),
      ), { gain: -5 })),
  W11: noSkin(() => voice(300, layers(
    boom({ durMs: 280, startHz: 140, endHz: 60, bodyAmp: 0.7, noiseAmp: 0.65, filterHz: 900, decayMs: 110, releaseMs: 120 }),
    whoosh({ durMs: 240, filterStart: 900, filterEnd: 350, color: 'pink', amp: 0.4, attackMs: 15, releaseMs: 160 }),
    delayed(whoosh({ durMs: 200, filterStart: 1100, filterEnd: 300, color: 'pink', amp: 0.3, attackMs: 15, releaseMs: 140 }), 15),
  ), { gain: -3, reverb: 0.06 })),
  W12: noSkin(() => voice(340, layers(
    sweep({ durMs: 160, freqHz: 220, endHz: 900, wave: 'soft', harmonics: 5, amp: 0.6, attackMs: 10, decayMs: 40, sustain: 0.5, releaseMs: 60 }),
    breath({ durMs: 150, filterHz: 1500, filterEndHz: 3000, color: 'white', filterMode: 'bandpass', amp: 0.35, attackMs: 20, releaseMs: 60 }),
    delayed(strike({ durMs: 160, wave: 'triangle', noiseAmp: 0.9, filterHz: 4200, filterMode: 'highpass', bodyAmp: 0, decayMs: 24, releaseMs: 80 }), 170),
  ), { gain: -4, reverb: 0.1 })),
  W13: noSkin(() => voice(520, layers(
    boom({ durMs: 500, startHz: 100, endHz: 36, bodyAmp: 0.9, noiseAmp: 0.5, filterHz: 600, decayMs: 180, releaseMs: 180 }),
    zip({ durMs: 200, startHz: 180, endHz: 90, wave: 'saw', amp: 0.25, airAmp: 0.15 }),
    delayed(strike({ durMs: 120, noiseAmp: 0.3, filterHz: 700, bodyAmp: 0.3, decayMs: 40, releaseMs: 50 }), 40),
  ), { gain: -3, ...rev })),
  W14: noSkin(() => voice(220, layers(
    hum({ durMs: 180, freqHz: 880, endHz: 760, wave: 'soft', harmonics: 4, amp: 0.6, attackMs: 12, releaseMs: 90 }),
    delayed(hum({ durMs: 160, freqHz: 1320, endHz: 1140, wave: 'soft', harmonics: 3, amp: 0.25, attackMs: 12, releaseMs: 80 }), 10),
    breath({ durMs: 180, filterHz: 1800, filterEndHz: 1200, color: 'pink', amp: 0.2, attackMs: 15, releaseMs: 100 }),
  ), { gain: -6 })),
  W15: noSkin(() => voice(330, layers(
    zip({ durMs: 150, startHz: 950, endHz: 240, wave: 'reed', amp: 0.5, airAmp: 0.35, filterMode: 'bandpass' }),
    whoosh({ durMs: 150, filterStart: 1600, filterEnd: 600, color: 'pink', amp: 0.35, attackMs: 12, releaseMs: 80 }),
    delayed(strike({ durMs: 190, freqHz: 220, wave: 'triangle', bodyAmp: 0.55, noiseAmp: 0.35, filterHz: 1100, decayMs: 26, releaseMs: 70 }), 160),
  ), { gain: -5, ...rev })),
  W16: noSkin(() => voice(430, layers(
    pulse({ durMs: 70, freqHz: 220, wave: 'reed', amp: 0.5, clickAmp: 0.3, decayMs: 45 }),
    delayed(strike({ durMs: 180, freqHz: 180, wave: 'triangle', bodyAmp: 0.6, noiseAmp: 0.45, filterHz: 1300, decayMs: 28, releaseMs: 70 }), 40),
    delayed(zip({ durMs: 180, startHz: 320, endHz: 150, wave: 'saw', amp: 0.3, airAmp: 0.2 }), 70),
    delayed(hum({ durMs: 300, freqHz: 150, endHz: 110, wave: 'soft', amp: 0.35, attackMs: 30, releaseMs: 120 }), 110),
    delayed(strike({ durMs: 130, freqHz: 210, wave: 'triangle', bodyAmp: 0.45, noiseAmp: 0.3, filterHz: 1400, decayMs: 22, releaseMs: 60 }), 300),
  ), { gain: -5, ...rev })),
  W17: noSkin(() => voice(620, layers(
    sweep({ durMs: 300, freqHz: 800, endHz: 2400, wave: 'flute', harmonics: 3, amp: 0.45, attackMs: 25, releaseMs: 90, vibratoHz: 18, vibratoCents: 18 }),
    delayed(sweep({ durMs: 280, freqHz: 900, endHz: 2800, wave: 'flute', harmonics: 3, amp: 0.38, attackMs: 25, releaseMs: 90, vibratoHz: 16, vibratoCents: 16 }), 90),
    delayed(sweep({ durMs: 280, freqHz: 1900, endHz: 480, wave: 'soft', harmonics: 4, amp: 0.38, attackMs: 40, releaseMs: 120 }), 260),
    breath({ durMs: 620, filterHz: 2400, filterEndHz: 1200, color: 'pink', amp: 0.2, attackMs: 40, releaseMs: 200 }),
  ), { gain: -5, reverb: 0.12 })),

  // --- evolved weapons ---
  WE01: noSkin(() => voice(620, layers(
    hum({ durMs: 600, freqHz: 196, wave: 'soft', harmonics: 5, amp: 0.55, attackMs: 90, releaseMs: 200, tremoloHz: 3.2, tremoloDepth: 0.18 }),
    hum({ durMs: 600, freqHz: 294, wave: 'soft', harmonics: 4, amp: 0.4, attackMs: 110, releaseMs: 200, tremoloHz: 4.4, tremoloDepth: 0.16 }),
    hum({ durMs: 580, freqHz: 392, wave: 'flute', harmonics: 3, amp: 0.28, attackMs: 140, releaseMs: 190, tremoloHz: 2.6, tremoloDepth: 0.2 }),
    whoosh({ durMs: 500, filterStart: 500, filterEnd: 1900, color: 'pink', amp: 0.3, attackMs: 100, releaseMs: 260 }),
  ), { gain: -3, reverb: 0.16 })),
  WE02: noSkin(() => voice(560, layers(
    chime({ durMs: 140, freqHz: 1568, wave: 'sine', harmonics: 2, amp: 0.5, pan: -0.5 }),
    delayed(chime({ durMs: 140, freqHz: 1976, wave: 'sine', harmonics: 2, amp: 0.48, pan: 0.4 }), 70),
    delayed(chime({ durMs: 140, freqHz: 2349, wave: 'sine', harmonics: 2, amp: 0.46, pan: -0.3 }), 140),
    delayed(chime({ durMs: 140, freqHz: 2637, wave: 'sine', harmonics: 2, amp: 0.44, pan: 0.5 }), 210),
    delayed(chime({ durMs: 130, freqHz: 3136, wave: 'sine', harmonics: 2, amp: 0.4, pan: -0.45 }), 280),
    delayed(chime({ durMs: 130, freqHz: 3520, wave: 'sine', harmonics: 2, amp: 0.36, pan: 0.35 }), 350),
    grain({ durMs: 540, grainHz: 10, grainMs: 5, color: 'white', filterMode: 'bandpass', filterHz: 3800, resonance: 2, amp: 0.3, attackMs: 40, releaseMs: 140 }),
  ), { gain: -4, reverb: 0.12 })),
  WE03: noSkin(() => voice(720, layers(
    ring({ durMs: 680, freqHz: 330, wave: 'bell', amp: 0.9 }),
    delayed(ring({ durMs: 600, freqHz: 494, wave: 'bell', amp: 0.35 }), 40),
    hum({ durMs: 260, freqHz: 220, wave: 'soft', harmonics: 4, amp: 0.25, attackMs: 20, releaseMs: 140 }),
  ), { gain: -3, reverb: 0.22 })),
  WE04: noSkin(() => voice(430, layers(
    whoosh({ durMs: 350, filterStart: 520, filterEnd: 2500, color: 'pink', amp: 0.65, pan: -0.6, attackMs: 30, releaseMs: 170 }),
    delayed(whoosh({ durMs: 350, filterStart: 520, filterEnd: 2500, color: 'pink', amp: 0.65, pan: 0.6, attackMs: 30, releaseMs: 170 }), 35),
    zip({ durMs: 220, startHz: 600, endHz: 1300, wave: 'triangle', amp: 0.5, airAmp: 0.2 }),
    delayed(boom({ durMs: 180, startHz: 120, endHz: 60, bodyAmp: 0.35, noiseAmp: 0.2, clickAmp: 0.1, filterHz: 800, decayMs: 80, releaseMs: 70 }), 180),
  ), { gain: -3, reverb: 0.14 })),
  WE05: noSkin(() => voice(900, layers(
    grain({ durMs: 900, grainHz: 18, grainMs: 9, color: 'brown', filterHz: 1500, amp: 0.65, attackMs: 40, sustain: 0.8, releaseMs: 240 }),
    hum({ durMs: 880, freqHz: 110, wave: 'soft', harmonics: 5, amp: 0.5, attackMs: 120, releaseMs: 220, tremoloHz: 4.2, tremoloDepth: 0.18 }),
    hum({ durMs: 880, freqHz: 165, wave: 'soft', harmonics: 4, amp: 0.36, attackMs: 140, releaseMs: 220, tremoloHz: 3.1, tremoloDepth: 0.16 }),
    hum({ durMs: 860, freqHz: 220, wave: 'flute', harmonics: 3, amp: 0.28, attackMs: 180, releaseMs: 220 }),
    breath({ durMs: 800, filterHz: 600, filterEndHz: 1100, color: 'pink', amp: 0.22, attackMs: 200, releaseMs: 240 }),
  ), { gain: -4, reverb: 0.18 })),
  WE06: noSkin(() => voice(520, layers(
    whoosh({ durMs: 140, filterStart: 2600, filterEnd: 1000, color: 'pink', amp: 0.45, pan: -0.55, attackMs: 15, releaseMs: 70 }),
    delayed(whoosh({ durMs: 140, filterStart: 2400, filterEnd: 900, color: 'pink', amp: 0.45, pan: 0.55, attackMs: 15, releaseMs: 70 }), 60),
    delayed(whoosh({ durMs: 150, filterStart: 2200, filterEnd: 800, color: 'pink', amp: 0.45, pan: -0.3, attackMs: 15, releaseMs: 80 }), 120),
    delayed(whoosh({ durMs: 150, filterStart: 2000, filterEnd: 700, color: 'pink', amp: 0.45, pan: 0.3, attackMs: 15, releaseMs: 80 }), 185),
    delayed(whoosh({ durMs: 150, filterStart: 1800, filterEnd: 600, color: 'pink', amp: 0.45, pan: 0, attackMs: 15, releaseMs: 90 }), 250),
    delayed(strike({ durMs: 150, freqHz: 1318, wave: 'triangle', bodyAmp: 0.4, noiseAmp: 0.6, filterHz: 2600, decayMs: 24, releaseMs: 80, pan: -0.2 }), 270),
    delayed(strike({ durMs: 150, freqHz: 1568, wave: 'triangle', bodyAmp: 0.4, noiseAmp: 0.6, filterHz: 2900, decayMs: 24, releaseMs: 80, pan: 0.25 }), 300),
    delayed(chime({ durMs: 140, freqHz: 1318, wave: 'sine', harmonics: 2, amp: 0.3, pan: -0.3 }), 320),
    delayed(chime({ durMs: 140, freqHz: 1568, wave: 'sine', harmonics: 2, amp: 0.3, pan: 0.3 }), 360),
    grain({ durMs: 500, grainHz: 30, grainMs: 5, color: 'white', filterMode: 'bandpass', filterHz: 3000, amp: 0.25, attackMs: 60, releaseMs: 140 }),
  ), { gain: -4, reverb: 0.14 })),
  WE07: noSkin(() => voice(950, layers(
    hum({ durMs: 900, freqHz: 55, wave: 'soft', harmonics: 6, amp: 0.7, attackMs: 140, releaseMs: 260, tremoloHz: 1.7, tremoloDepth: 0.22 }),
    hum({ durMs: 900, freqHz: 82.5, wave: 'soft', harmonics: 5, amp: 0.45, attackMs: 160, releaseMs: 260, tremoloHz: 2.3, tremoloDepth: 0.18 }),
    delayed(hum({ durMs: 860, freqHz: 110, wave: 'soft', harmonics: 4, amp: 0.32, attackMs: 200, releaseMs: 240 }), 30),
    breath({ durMs: 800, filterHz: 300, filterEndHz: 900, color: 'brown', amp: 0.4, attackMs: 120, releaseMs: 260 }),
  ), { gain: -4, reverb: 0.22 })),
  WE08: noSkin(() => voice(560, layers(
    strike({ durMs: 200, freqHz: 150, wave: 'triangle', bodyAmp: 0.55, noiseAmp: 0.5, filterHz: 1600, decayMs: 38, releaseMs: 90 }),
    delayed(strike({ durMs: 200, freqHz: 130, wave: 'triangle', bodyAmp: 0.55, noiseAmp: 0.5, filterHz: 1300, decayMs: 38, releaseMs: 90 }), 55),
    delayed(strike({ durMs: 200, freqHz: 110, wave: 'triangle', bodyAmp: 0.55, noiseAmp: 0.5, filterHz: 1100, decayMs: 38, releaseMs: 90 }), 110),
    delayed(boom({ durMs: 340, startHz: 110, endHz: 48, bodyAmp: 0.55, noiseAmp: 0.4, filterHz: 900, decayMs: 120, releaseMs: 140 }), 70),
    delayed(boom({ durMs: 280, startHz: 90, endHz: 42, bodyAmp: 0.45, noiseAmp: 0.35, filterHz: 750, decayMs: 100, releaseMs: 120 }), 180),
    grain({ durMs: 500, grainHz: 34, grainMs: 7, color: 'white', filterMode: 'bandpass', filterHz: 2800, amp: 0.45, attackMs: 20, sustain: 0.8, releaseMs: 160 }),
  ), { gain: -3, reverb: 0.1 })),
  WE09: noSkin(() => voice(520, layers(
    ring({ durMs: 200, freqHz: 880, wave: 'metal', amp: 0.45, pan: -0.5 }),
    delayed(ring({ durMs: 220, freqHz: 1046, wave: 'metal', amp: 0.45, pan: 0.4 }), 55),
    delayed(ring({ durMs: 220, freqHz: 1318, wave: 'metal', amp: 0.45, pan: -0.35 }), 110),
    delayed(ring({ durMs: 240, freqHz: 1568, wave: 'metal', amp: 0.42, pan: 0.5 }), 170),
    delayed(ring({ durMs: 240, freqHz: 1760, wave: 'metal', amp: 0.4, pan: -0.45 }), 230),
    delayed(ring({ durMs: 260, freqHz: 2093, wave: 'metal', amp: 0.38, pan: 0.25 }), 290),
    delayed(ring({ durMs: 260, freqHz: 2637, wave: 'metal', amp: 0.34, pan: 0 }), 350),
    whoosh({ durMs: 400, filterStart: 500, filterEnd: 2600, color: 'pink', amp: 0.35, attackMs: 60, releaseMs: 200 }),
  ), { gain: -3, reverb: 0.2 })),
  WE10: (skin) => (skin === 'B'
    ? voice(460, layers(
        chime({ durMs: 80, freqHz: 1568, wave: 'flute', harmonics: 3, amp: 0.32, pan: -0.4, releaseMs: 40 }),
        delayed(chime({ durMs: 80, freqHz: 1760, wave: 'flute', harmonics: 3, amp: 0.32, pan: 0.35, releaseMs: 40 }), 40),
        delayed(chime({ durMs: 80, freqHz: 1976, wave: 'flute', harmonics: 3, amp: 0.32, pan: -0.3, releaseMs: 40 }), 80),
        delayed(chime({ durMs: 80, freqHz: 2217, wave: 'flute', harmonics: 3, amp: 0.32, pan: 0.45, releaseMs: 40 }), 120),
        delayed(chime({ durMs: 80, freqHz: 2349, wave: 'flute', harmonics: 3, amp: 0.32, pan: -0.45, releaseMs: 40 }), 160),
        delayed(chime({ durMs: 80, freqHz: 2637, wave: 'flute', harmonics: 3, amp: 0.32, pan: 0.4, releaseMs: 40 }), 200),
        delayed(chime({ durMs: 80, freqHz: 2960, wave: 'flute', harmonics: 3, amp: 0.3, pan: -0.35, releaseMs: 40 }), 240),
        delayed(chime({ durMs: 80, freqHz: 3136, wave: 'flute', harmonics: 3, amp: 0.3, pan: 0.3, releaseMs: 40 }), 280),
        delayed(chime({ durMs: 80, freqHz: 3520, wave: 'flute', harmonics: 3, amp: 0.28, pan: -0.25, releaseMs: 40 }), 320),
        whoosh({ durMs: 400, filterStart: 2200, filterEnd: 3600, color: 'pink', amp: 0.4, attackMs: 50, releaseMs: 180 }),
        grain({ durMs: 420, grainHz: 40, grainMs: 4, color: 'white', filterMode: 'bandpass', filterHz: 3600, amp: 0.3, attackMs: 30, releaseMs: 140 }),
      ), { gain: -4, reverb: 0.1 })
    : voice(430, layers(
        pulse({ durMs: 64, freqHz: 294, wave: 'reed', amp: 0.65, clickAmp: 0.35, clickFilterHz: 2600, decayMs: 44, pan: -0.3 }),
        delayed(pulse({ durMs: 64, freqHz: 330, wave: 'reed', amp: 0.65, clickAmp: 0.35, clickFilterHz: 2600, decayMs: 44, pan: 0.3 }), 42),
        delayed(pulse({ durMs: 64, freqHz: 392, wave: 'reed', amp: 0.65, clickAmp: 0.35, clickFilterHz: 2700, decayMs: 44, pan: -0.25 }), 84),
        delayed(pulse({ durMs: 64, freqHz: 330, wave: 'reed', amp: 0.65, clickAmp: 0.3, clickFilterHz: 2500, decayMs: 44, pan: 0.25 }), 126),
        delayed(pulse({ durMs: 64, freqHz: 392, wave: 'reed', amp: 0.65, clickAmp: 0.3, clickFilterHz: 2600, decayMs: 44, pan: -0.2 }), 168),
        delayed(pulse({ durMs: 64, freqHz: 440, wave: 'reed', amp: 0.65, clickAmp: 0.3, clickFilterHz: 2700, decayMs: 44, pan: 0.2 }), 210),
        delayed(pulse({ durMs: 64, freqHz: 392, wave: 'reed', amp: 0.65, clickAmp: 0.3, clickFilterHz: 2600, decayMs: 44, pan: -0.15 }), 252),
        delayed(pulse({ durMs: 64, freqHz: 440, wave: 'reed', amp: 0.65, clickAmp: 0.3, clickFilterHz: 2700, decayMs: 44, pan: 0.15 }), 294),
        delayed(pulse({ durMs: 110, freqHz: 147, wave: 'reed', amp: 0.55, clickAmp: 0.25, clickFilterHz: 1400, decayMs: 80 }), 30),
        delayed(ring({ durMs: 230, freqHz: 587, wave: 'metal', amp: 0.3 }), 30),
        whoosh({ durMs: 300, filterStart: 500, filterEnd: 2600, color: 'pink', amp: 0.28, attackMs: 40, releaseMs: 140 }),
      ), { gain: -4, ...rev })),
  WE11: noSkin(() => voice(440, layers(
    whoosh({ durMs: 350, filterStart: 1200, filterEnd: 280, color: 'pink', amp: 0.55, pan: -0.65, attackMs: 20, releaseMs: 180 }),
    delayed(whoosh({ durMs: 350, filterStart: 1200, filterEnd: 280, color: 'pink', amp: 0.55, pan: 0.65, attackMs: 20, releaseMs: 180 }), 20),
    boom({ durMs: 400, startHz: 170, endHz: 52, bodyAmp: 0.5, noiseAmp: 0.55, filterHz: 1100, decayMs: 150, releaseMs: 160 }),
    delayed(strike({ durMs: 140, freqHz: 180, wave: 'triangle', bodyAmp: 0.35, noiseAmp: 0.35, filterHz: 1500, decayMs: 14, releaseMs: 70 }), 130),
    delayed(strike({ durMs: 140, freqHz: 220, wave: 'triangle', bodyAmp: 0.35, noiseAmp: 0.32, filterHz: 1700, decayMs: 14, releaseMs: 70 }), 185),
    delayed(strike({ durMs: 140, freqHz: 260, wave: 'triangle', bodyAmp: 0.35, noiseAmp: 0.3, filterHz: 1900, decayMs: 14, releaseMs: 70 }), 235),
    grain({ durMs: 420, grainHz: 18, grainMs: 8, color: 'brown', filterHz: 1200, amp: 0.3, attackMs: 30, releaseMs: 160 }),
  ), { gain: -3, reverb: 0.1 })),
  WE12: noSkin(() => voice(760, layers(
    hum({ durMs: 720, freqHz: 1320, wave: 'soft', harmonics: 4, amp: 0.55, attackMs: 18, releaseMs: 180, tremoloHz: 14, tremoloDepth: 0.12 }),
    hum({ durMs: 700, freqHz: 990, wave: 'soft', harmonics: 3, amp: 0.3, attackMs: 18, releaseMs: 180 }),
    delayed(chime({ durMs: 300, freqHz: 1760, wave: 'sine', harmonics: 2, amp: 0.25 }), 60),
    delayed(chime({ durMs: 280, freqHz: 2093, wave: 'sine', harmonics: 2, amp: 0.22, pan: 0.4 }), 190),
    delayed(chime({ durMs: 300, freqHz: 1568, wave: 'sine', harmonics: 2, amp: 0.22, pan: -0.4 }), 320),
    whoosh({ durMs: 260, filterStart: 1200, filterEnd: 3000, color: 'pink', amp: 0.25, attackMs: 40, releaseMs: 120 }),
  ), { gain: -4, reverb: 0.16 })),
  WE13: noSkin(() => voice(700, layers(
    boom({ durMs: 280, startHz: 100, endHz: 44, bodyAmp: 0.6, noiseAmp: 0.45, filterHz: 700, decayMs: 120, releaseMs: 130 }),
    delayed(boom({ durMs: 280, startHz: 90, endHz: 40, bodyAmp: 0.58, noiseAmp: 0.42, filterHz: 650, decayMs: 120, releaseMs: 130 }), 90),
    delayed(boom({ durMs: 280, startHz: 80, endHz: 36, bodyAmp: 0.56, noiseAmp: 0.4, filterHz: 600, decayMs: 120, releaseMs: 130 }), 180),
    delayed(boom({ durMs: 200, startHz: 140, endHz: 70, bodyAmp: 0.35, noiseAmp: 0.3, filterHz: 1000, decayMs: 90, releaseMs: 90 }), 160),
    delayed(boom({ durMs: 200, startHz: 120, endHz: 58, bodyAmp: 0.35, noiseAmp: 0.3, filterHz: 900, decayMs: 90, releaseMs: 90 }), 250),
    delayed(boom({ durMs: 200, startHz: 100, endHz: 48, bodyAmp: 0.35, noiseAmp: 0.3, filterHz: 800, decayMs: 90, releaseMs: 90 }), 340),
    grain({ durMs: 600, grainHz: 22, grainMs: 8, color: 'brown', filterHz: 800, amp: 0.25, attackMs: 20, sustain: 0.7, releaseMs: 180 }),
  ), { gain: -3, reverb: 0.12 })),
  WE14: noSkin(() => voice(560, layers(
    sweep({ durMs: 420, freqHz: 520, endHz: 760, wave: 'soft', harmonics: 5, amp: 0.45, attackMs: 40, releaseMs: 140, pan: -0.45, tremoloHz: 5, tremoloDepth: 0.25 }),
    sweep({ durMs: 420, freqHz: 760, endHz: 520, wave: 'soft', harmonics: 5, amp: 0.45, attackMs: 40, releaseMs: 140, pan: 0.45, tremoloHz: 3.6, tremoloDepth: 0.25 }),
    hum({ durMs: 500, freqHz: 660, wave: 'soft', harmonics: 4, amp: 0.25, attackMs: 60, releaseMs: 160 }),
    whoosh({ durMs: 400, filterStart: 600, filterEnd: 1600, color: 'pink', amp: 0.25, attackMs: 80, releaseMs: 160 }),
  ), { gain: -4, reverb: 0.12 })),
  WE15: noSkin(() => voice(520, layers(
    zip({ durMs: 160, startHz: 1000, endHz: 260, wave: 'reed', amp: 0.45, airAmp: 0.3, pan: -0.4 }),
    delayed(zip({ durMs: 160, startHz: 900, endHz: 240, wave: 'reed', amp: 0.45, airAmp: 0.3, pan: 0.4 }), 85),
    delayed(zip({ durMs: 160, startHz: 1100, endHz: 280, wave: 'reed', amp: 0.45, airAmp: 0.3, pan: -0.2 }), 170),
    delayed(strike({ durMs: 150, freqHz: 210, wave: 'triangle', bodyAmp: 0.5, noiseAmp: 0.35, filterHz: 1000, decayMs: 24, releaseMs: 70, pan: -0.3 }), 110),
    delayed(strike({ durMs: 150, freqHz: 180, wave: 'triangle', bodyAmp: 0.5, noiseAmp: 0.35, filterHz: 950, decayMs: 24, releaseMs: 70, pan: 0.3 }), 195),
    delayed(strike({ durMs: 160, freqHz: 240, wave: 'triangle', bodyAmp: 0.5, noiseAmp: 0.35, filterHz: 1100, decayMs: 24, releaseMs: 70 }), 280),
    whoosh({ durMs: 380, filterStart: 1700, filterEnd: 500, color: 'pink', amp: 0.3, attackMs: 30, releaseMs: 160 }),
  ), { gain: -4, reverb: 0.12 })),
  WE16: noSkin(() => voice(560, layers(
    strike({ durMs: 220, freqHz: 120, wave: 'triangle', bodyAmp: 0.7, noiseAmp: 0.45, filterHz: 900, decayMs: 40, releaseMs: 110 }),
    delayed(strike({ durMs: 220, freqHz: 96, wave: 'triangle', bodyAmp: 0.6, noiseAmp: 0.42, filterHz: 800, decayMs: 40, releaseMs: 110 }), 65),
    delayed(boom({ durMs: 400, startHz: 100, endHz: 46, bodyAmp: 0.45, noiseAmp: 0.3, filterHz: 800, decayMs: 150, releaseMs: 140 }), 60),
    delayed(hum({ durMs: 520, freqHz: 70, wave: 'soft', harmonics: 6, amp: 0.4, attackMs: 40, releaseMs: 180 }), 60),
    grain({ durMs: 520, grainHz: 16, grainMs: 8, color: 'brown', filterHz: 800, amp: 0.25, attackMs: 40, releaseMs: 160 }),
  ), { gain: -4, reverb: 0.1 })),
  WE17: noSkin(() => voice(1200, layers(
    sweep({ durMs: 300, freqHz: 700, endHz: 1800, wave: 'flute', harmonics: 3, amp: 0.35, attackMs: 40, releaseMs: 100, pan: -0.5, vibratoHz: 15, vibratoCents: 14 }),
    delayed(sweep({ durMs: 300, freqHz: 760, endHz: 1900, wave: 'flute', harmonics: 3, amp: 0.35, attackMs: 40, releaseMs: 100, pan: -0.2, vibratoHz: 16, vibratoCents: 14 }), 70),
    delayed(sweep({ durMs: 300, freqHz: 820, endHz: 2000, wave: 'flute', harmonics: 3, amp: 0.35, attackMs: 40, releaseMs: 100, pan: 0.2, vibratoHz: 15, vibratoCents: 14 }), 140),
    delayed(sweep({ durMs: 300, freqHz: 880, endHz: 2100, wave: 'flute', harmonics: 3, amp: 0.35, attackMs: 40, releaseMs: 100, pan: 0.5, vibratoHz: 17, vibratoCents: 14 }), 210),
    delayed(sweep({ durMs: 320, freqHz: 1600, endHz: 700, wave: 'flute', harmonics: 3, amp: 0.4, attackMs: 50, releaseMs: 140 }), 260),
    delayed(boom({ durMs: 340, startHz: 130, endHz: 44, bodyAmp: 0.6, noiseAmp: 0.45, filterHz: 800, decayMs: 130, releaseMs: 150, pan: -0.4 }), 380),
    delayed(boom({ durMs: 340, startHz: 120, endHz: 42, bodyAmp: 0.6, noiseAmp: 0.45, filterHz: 760, decayMs: 130, releaseMs: 150, pan: 0.4 }), 470),
    delayed(boom({ durMs: 340, startHz: 110, endHz: 40, bodyAmp: 0.6, noiseAmp: 0.45, filterHz: 720, decayMs: 130, releaseMs: 150, pan: -0.2 }), 560),
    delayed(boom({ durMs: 340, startHz: 100, endHz: 38, bodyAmp: 0.62, noiseAmp: 0.45, filterHz: 680, decayMs: 130, releaseMs: 150, pan: 0.2 }), 650),
    delayed(boom({ durMs: 440, startHz: 85, endHz: 34, bodyAmp: 0.72, noiseAmp: 0.5, filterHz: 600, decayMs: 170, releaseMs: 180 }), 560),
    delayed(boom({ durMs: 380, startHz: 95, endHz: 38, bodyAmp: 0.55, noiseAmp: 0.4, filterHz: 640, decayMs: 150, releaseMs: 160, pan: -0.3 }), 720),
    grain({ durMs: 900, grainHz: 18, grainMs: 9, color: 'brown', filterHz: 1100, amp: 0.3, attackMs: 80, sustain: 0.7, releaseMs: 240 }),
  ), { gain: -3, reverb: 0.16 })),
};

/** Hit cues: WPN_HIT. Brighter and shorter than cast for player-owned sources. */
export const WEAPON_HIT_BUILDERS: Record<WeaponSourceId, WeaponBuilder> = {
  W01: noSkin(() => voice(130, layers(
    pluck({ durMs: 130, freqHz: 262, wave: 'soft', harmonics: 4, amp: 0.8 }),
    breath({ durMs: 120, filterHz: 900, filterEndHz: 500, color: 'pink', amp: 0.35, attackMs: 4, releaseMs: 60 }),
  ), { gain: -6 })),
  W02: noSkin(() => voice(90, layers(
    pulse({ durMs: 70, freqHz: 1760, wave: 'reed', amp: 0.6, clickAmp: 0.2, decayMs: 40 }),
    chime({ durMs: 80, freqHz: 2637, wave: 'sine', harmonics: 2, amp: 0.35 }),
  ), { gain: -7 })),
  W03: noSkin(() => voice(220, layers(
    ring({ durMs: 200, freqHz: 784, wave: 'bell', amp: 0.8 }),
    pluck({ durMs: 160, freqHz: 392, wave: 'soft', amp: 0.35 }),
  ), { gain: -5, reverb: 0.1 })),
  W04: noSkin(() => voice(170, layers(
    strike({ durMs: 170, freqHz: 294, wave: 'triangle', bodyAmp: 0.7, noiseAmp: 0.5, filterHz: 1400, decayMs: 30, releaseMs: 70 }),
    pluck({ durMs: 120, freqHz: 587, wave: 'triangle', amp: 0.4 }),
  ), { gain: -5 })),
  W05: noSkin(() => voice(170, layers(
    pluck({ durMs: 160, freqHz: 330, wave: 'soft', amp: 0.7 }),
    grain({ durMs: 140, grainHz: 24, grainMs: 5, color: 'white', filterMode: 'bandpass', filterHz: 2000, amp: 0.3 }),
  ), { gain: -7 })),
  W06: noSkin(() => voice(110, layers(
    strike({ durMs: 100, freqHz: 880, wave: 'triangle', bodyAmp: 0.35, noiseAmp: 0.55, filterHz: 2800, filterMode: 'bandpass', decayMs: 18, releaseMs: 50 }),
    breath({ durMs: 100, filterHz: 1000, filterEndHz: 2500, color: 'white', filterMode: 'bandpass', amp: 0.4, attackMs: 4, releaseMs: 50 }),
  ), { gain: -7 })),
  W07: noSkin(() => voice(180, layers(
    pluck({ durMs: 170, freqHz: 110, wave: 'triangle', amp: 0.7 }),
    breath({ durMs: 160, filterHz: 520, filterEndHz: 180, color: 'brown', amp: 0.5, attackMs: 6, releaseMs: 80 }),
  ), { gain: -7 })),
  W08: noSkin(() => voice(120, layers(
    strike({ durMs: 110, freqHz: 180, wave: 'triangle', bodyAmp: 0.35, noiseAmp: 0.6, filterHz: 2200, decayMs: 20, releaseMs: 50 }),
    grain({ durMs: 100, grainHz: 40, grainMs: 4, color: 'white', filterMode: 'bandpass', filterHz: 2600, amp: 0.4, attackMs: 2, releaseMs: 40 }),
  ), { gain: -6 })),
  W09: noSkin(() => voice(190, layers(
    ring({ durMs: 170, freqHz: 1318, wave: 'metal', amp: 0.6 }),
    chime({ durMs: 140, freqHz: 2093, wave: 'sine', harmonics: 2, amp: 0.3 }),
  ), { gain: -6, reverb: 0.12 })),
  W10: (skin) => (skin === 'B'
    ? voice(90, layers(
        pulse({ durMs: 60, freqHz: 2217, wave: 'sine', amp: 0.32, clickAmp: 0.1, clickFilterHz: 4000, decayMs: 30 }),
        breath({ durMs: 90, filterHz: 3200, filterEndHz: 4200, color: 'white', filterMode: 'highpass', amp: 0.4, attackMs: 2, releaseMs: 40 }),
      ), { gain: -7 })
    : voice(80, layers(
        pulse({ durMs: 50, freqHz: 520, wave: 'reed', amp: 0.6, clickAmp: 0.25, clickFilterHz: 3000, decayMs: 30 }),
        strike({ durMs: 50, freqHz: 900, wave: 'triangle', bodyAmp: 0.2, noiseAmp: 0.25, filterHz: 2600, decayMs: 8, releaseMs: 24 }),
      ), { gain: -7 })),
  W11: noSkin(() => voice(160, layers(
    strike({ durMs: 150, freqHz: 110, wave: 'triangle', bodyAmp: 0.75, noiseAmp: 0.5, filterHz: 800, decayMs: 30, releaseMs: 70 }),
    boom({ durMs: 140, startHz: 90, endHz: 55, bodyAmp: 0.35, noiseAmp: 0.2, clickAmp: 0, filterHz: 700, decayMs: 60, releaseMs: 60 }),
  ), { gain: -5 })),
  W12: noSkin(() => voice(180, layers(
    zip({ durMs: 140, startHz: 2600, endHz: 900, wave: 'reed', amp: 0.55, airAmp: 0.25 }),
    pluck({ durMs: 160, freqHz: 330, wave: 'triangle', amp: 0.5 }),
    strike({ durMs: 70, noiseAmp: 0.4, filterHz: 3800, filterMode: 'highpass', bodyAmp: 0, decayMs: 12, releaseMs: 30 }),
  ), { gain: -5 })),
  W13: noSkin(() => voice(420, layers(
    boom({ durMs: 250, startHz: 110, endHz: 55, bodyAmp: 0.65, noiseAmp: 0.4, filterHz: 800, decayMs: 100, releaseMs: 120 }),
    delayed(boom({ durMs: 250, startHz: 88, endHz: 46, bodyAmp: 0.5, noiseAmp: 0.35, filterHz: 700, decayMs: 90, releaseMs: 120 }), 120),
    delayed(boom({ durMs: 180, startHz: 70, endHz: 40, bodyAmp: 0.4, noiseAmp: 0.3, filterHz: 600, decayMs: 70, releaseMs: 90 }), 230),
  ), { gain: -4, reverb: 0.1 })),
  W14: noSkin(() => voice(120, layers(
    pulse({ durMs: 90, freqHz: 1174, wave: 'sine', amp: 0.45, clickAmp: 0.08, decayMs: 50 }),
    chime({ durMs: 90, freqHz: 1760, wave: 'sine', harmonics: 2, amp: 0.28 }),
  ), { gain: -7 })),
  W15: noSkin(() => voice(200, layers(
    ring({ durMs: 170, freqHz: 440, wave: 'metal', amp: 0.5 }),
    strike({ durMs: 170, freqHz: 196, wave: 'triangle', bodyAmp: 0.55, noiseAmp: 0.4, filterHz: 900, decayMs: 22, releaseMs: 70 }),
    delayed(zip({ durMs: 120, startHz: 500, endHz: 300, wave: 'reed', amp: 0.22, airAmp: 0.15 }), 30),
  ), { gain: -6 })),
  W16: noSkin(() => voice(110, layers(
    pulse({ durMs: 70, freqHz: 440, wave: 'reed', amp: 0.5, clickAmp: 0.25, decayMs: 40 }),
    strike({ durMs: 90, freqHz: 180, wave: 'triangle', bodyAmp: 0.4, noiseAmp: 0.4, filterHz: 1500, decayMs: 12, releaseMs: 40 }),
  ), { gain: -6 })),
  W17: noSkin(() => voice(480, layers(
    boom({ durMs: 420, startHz: 140, endHz: 46, bodyAmp: 0.8, noiseAmp: 0.6, filterHz: 900, decayMs: 140, releaseMs: 160 }),
    delayed(boom({ durMs: 300, startHz: 100, endHz: 40, bodyAmp: 0.5, noiseAmp: 0.4, filterHz: 600, decayMs: 110, releaseMs: 120 }), 140),
  ), { gain: -4, reverb: 0.1 })),
  WE01: noSkin(() => voice(300, layers(
    chime({ durMs: 280, freqHz: 660, wave: 'sine', harmonics: 3, amp: 0.6 }),
    hum({ durMs: 260, freqHz: 330, wave: 'soft', harmonics: 3, amp: 0.4, attackMs: 14, releaseMs: 120 }),
  ), { gain: -5, reverb: 0.12 })),
  WE02: noSkin(() => voice(180, layers(
    sweep({ durMs: 140, freqHz: 880, endHz: 2200, wave: 'sine', harmonics: 2, amp: 0.7, attackMs: 4, releaseMs: 80 }),
    delayed(chime({ durMs: 110, freqHz: 2637, wave: 'sine', harmonics: 2, amp: 0.4 }), 40),
    delayed(chime({ durMs: 100, freqHz: 3136, wave: 'sine', harmonics: 2, amp: 0.35 }), 90),
  ), { gain: -6, reverb: 0.08 })),
  WE03: noSkin(() => voice(360, layers(
    ring({ durMs: 330, freqHz: 440, wave: 'bell', amp: 0.85 }),
    pluck({ durMs: 180, freqHz: 1318, wave: 'soft', amp: 0.35 }),
    hum({ durMs: 160, freqHz: 220, wave: 'soft', harmonics: 3, amp: 0.35, releaseMs: 90 }),
  ), { gain: -5, reverb: 0.14 })),
  WE04: noSkin(() => voice(300, layers(
    ring({ durMs: 260, freqHz: 392, wave: 'metal', amp: 0.6 }),
    delayed(strike({ durMs: 170, freqHz: 110, wave: 'triangle', bodyAmp: 0.4, noiseAmp: 0.4, filterHz: 900, decayMs: 50, releaseMs: 90 }), 120),
    delayed(pluck({ durMs: 140, freqHz: 1174, wave: 'soft', amp: 0.25 }), 60),
  ), { gain: -4, reverb: 0.12 })),
  WE05: noSkin(() => voice(260, layers(
    pluck({ durMs: 180, freqHz: 220, wave: 'soft', harmonics: 4, amp: 0.7 }),
    delayed(pluck({ durMs: 200, freqHz: 330, wave: 'soft', harmonics: 4, amp: 0.55 }), 20),
    grain({ durMs: 240, grainHz: 20, grainMs: 5, color: 'white', filterMode: 'bandpass', filterHz: 1800, amp: 0.3 }),
  ), { gain: -6, reverb: 0.12 })),
  WE06: noSkin(() => voice(240, layers(
    strike({ durMs: 180, freqHz: 1568, wave: 'triangle', bodyAmp: 0.4, noiseAmp: 0.6, filterHz: 2600, decayMs: 26, releaseMs: 80 }),
    whoosh({ durMs: 180, filterStart: 1200, filterEnd: 2600, color: 'pink', amp: 0.4, attackMs: 12, releaseMs: 90 }),
    delayed(boom({ durMs: 160, startHz: 150, endHz: 70, bodyAmp: 0.35, noiseAmp: 0.3, clickAmp: 0, filterHz: 900, decayMs: 60, releaseMs: 70 }), 70),
  ), { gain: -5, reverb: 0.08 })),
  WE07: noSkin(() => voice(260, layers(
    pluck({ durMs: 240, freqHz: 82, wave: 'triangle', amp: 0.75 }),
    breath({ durMs: 200, filterHz: 400, filterEndHz: 140, color: 'brown', amp: 0.5, attackMs: 8, releaseMs: 110 }),
    delayed(ring({ durMs: 160, freqHz: 220, wave: 'metal', amp: 0.25 }), 60),
  ), { gain: -6, reverb: 0.14 })),
  WE08: noSkin(() => voice(180, layers(
    strike({ durMs: 170, freqHz: 200, wave: 'triangle', bodyAmp: 0.4, noiseAmp: 0.65, filterHz: 2400, decayMs: 26, releaseMs: 70 }),
    boom({ durMs: 150, startHz: 120, endHz: 55, bodyAmp: 0.35, noiseAmp: 0.2, clickAmp: 0, filterHz: 800, decayMs: 60, releaseMs: 60 }),
  ), { gain: -5 })),
  WE09: noSkin(() => voice(240, layers(
    ring({ durMs: 220, freqHz: 1046, wave: 'metal', amp: 0.45, pan: -0.3 }),
    delayed(ring({ durMs: 220, freqHz: 1318, wave: 'metal', amp: 0.45, pan: 0.3 }), 25),
    delayed(chime({ durMs: 160, freqHz: 2637, wave: 'sine', harmonics: 2, amp: 0.3 }), 35),
  ), { gain: -6, reverb: 0.14 })),
  WE10: (skin) => (skin === 'B'
    ? voice(110, layers(
        pulse({ durMs: 60, freqHz: 2637, wave: 'sine', amp: 0.3, clickAmp: 0.05, clickFilterHz: 4000, decayMs: 34 }),
        chime({ durMs: 80, freqHz: 3136, wave: 'flute', harmonics: 3, amp: 0.3 }),
        breath({ durMs: 100, filterHz: 3000, filterEndHz: 4200, color: 'white', filterMode: 'highpass', amp: 0.3, attackMs: 2, releaseMs: 44 }),
      ), { gain: -7 })
    : voice(100, layers(
        pulse({ durMs: 65, freqHz: 587, wave: 'reed', amp: 0.5, clickAmp: 0.25, clickFilterHz: 3000, decayMs: 36 }),
        ring({ durMs: 80, freqHz: 880, wave: 'metal', amp: 0.25 }),
      ), { gain: -6 })),
  WE11: noSkin(() => voice(250, layers(
    boom({ durMs: 230, startHz: 120, endHz: 48, bodyAmp: 0.6, noiseAmp: 0.5, filterHz: 900, decayMs: 90, releaseMs: 100 }),
    delayed(strike({ durMs: 110, freqHz: 220, wave: 'triangle', bodyAmp: 0.25, noiseAmp: 0.3, filterHz: 1600, decayMs: 16, releaseMs: 60 }), 70),
    delayed(strike({ durMs: 110, freqHz: 280, wave: 'triangle', bodyAmp: 0.25, noiseAmp: 0.25, filterHz: 1900, decayMs: 16, releaseMs: 60 }), 130),
  ), { gain: -4 })),
  WE12: noSkin(() => voice(380, layers(
    chime({ durMs: 220, freqHz: 2637, wave: 'sine', harmonics: 3, amp: 0.38 }),
    sweep({ durMs: 320, freqHz: 1320, endHz: 990, wave: 'soft', harmonics: 4, amp: 0.45, attackMs: 8, releaseMs: 140 }),
    delayed(chime({ durMs: 200, freqHz: 3136, wave: 'sine', harmonics: 2, amp: 0.25, pan: 0.5 }), 130),
    delayed(chime({ durMs: 220, freqHz: 1976, wave: 'sine', harmonics: 2, amp: 0.22, pan: -0.5 }), 240),
  ), { gain: -5, reverb: 0.14 })),
  WE13: noSkin(() => voice(380, layers(
    boom({ durMs: 220, startHz: 120, endHz: 56, bodyAmp: 0.6, noiseAmp: 0.4, filterHz: 800, decayMs: 90, releaseMs: 100 }),
    delayed(boom({ durMs: 240, startHz: 96, endHz: 46, bodyAmp: 0.55, noiseAmp: 0.4, filterHz: 700, decayMs: 100, releaseMs: 110 }), 140),
    delayed(boom({ durMs: 240, startHz: 80, endHz: 40, bodyAmp: 0.5, noiseAmp: 0.35, filterHz: 600, decayMs: 100, releaseMs: 110 }), 250),
  ), { gain: -4, reverb: 0.1 })),
  WE14: noSkin(() => voice(220, layers(
    chime({ durMs: 200, freqHz: 880, wave: 'sine', harmonics: 3, amp: 0.4, pan: -0.3 }),
    delayed(chime({ durMs: 200, freqHz: 1174, wave: 'sine', harmonics: 3, amp: 0.4, pan: 0.3 }), 20),
    pulse({ durMs: 80, freqHz: 880, wave: 'sine', amp: 0.3, clickAmp: 0.06, decayMs: 46 }),
  ), { gain: -6, reverb: 0.1 })),
  WE15: noSkin(() => voice(280, layers(
    ring({ durMs: 200, freqHz: 392, wave: 'metal', amp: 0.45 }),
    delayed(ring({ durMs: 190, freqHz: 523, wave: 'metal', amp: 0.4 }), 55),
    strike({ durMs: 180, freqHz: 220, wave: 'triangle', bodyAmp: 0.5, noiseAmp: 0.35, filterHz: 900, decayMs: 24, releaseMs: 70 }),
  ), { gain: -5, reverb: 0.08 })),
  WE16: noSkin(() => voice(230, layers(
    boom({ durMs: 170, startHz: 150, endHz: 60, bodyAmp: 0.65, noiseAmp: 0.5, filterHz: 900, decayMs: 70, releaseMs: 80 }),
    delayed(boom({ durMs: 170, startHz: 130, endHz: 52, bodyAmp: 0.55, noiseAmp: 0.4, filterHz: 800, decayMs: 70, releaseMs: 80 }), 55),
    delayed(strike({ durMs: 120, noiseAmp: 0.35, filterHz: 1500, bodyAmp: 0.25, decayMs: 16, releaseMs: 60 }), 40),
  ), { gain: -4 })),
  WE17: noSkin(() => voice(520, layers(
    boom({ durMs: 420, startHz: 130, endHz: 46, bodyAmp: 0.65, noiseAmp: 0.5, filterHz: 900, decayMs: 140, releaseMs: 160 }),
    delayed(boom({ durMs: 240, startHz: 110, endHz: 42, bodyAmp: 0.6, noiseAmp: 0.45, filterHz: 760, decayMs: 100, releaseMs: 120 }), 280),
  ), { gain: -4, reverb: 0.1 })),
};

/** Sustained weapon loops started through WPN_LOOP_START and stopped through WPN_LOOP_STOP. */
export const WEAPON_LOOP_BUILDERS: Partial<Record<WeaponSourceId, WeaponBuilder>> = {
  W05: noSkin(() => voice(1400, layers(
    hum({ durMs: 1400, freqHz: 130, wave: 'soft', harmonics: 5, amp: 0.55, attackMs: 80, releaseMs: 160, tremoloHz: 5, tremoloDepth: 0.25 }),
    hum({ durMs: 1400, freqHz: 196, wave: 'flute', harmonics: 3, amp: 0.22, attackMs: 90, releaseMs: 160 }),
    grain({ durMs: 1400, grainHz: 16, grainMs: 9, color: 'brown', filterHz: 900, amp: 0.55, attackMs: 80, sustain: 1, releaseMs: 160 }),
  ), { loop: true, loopCrossfadeMs: 45, gain: -8, reverb: 0.05 })),
  WE05: noSkin(() => voice(2000, layers(
    hum({ durMs: 2000, freqHz: 110, wave: 'soft', harmonics: 5, amp: 0.5, attackMs: 120, releaseMs: 180, tremoloHz: 3.5, tremoloDepth: 0.22 }),
    hum({ durMs: 2000, freqHz: 165, wave: 'soft', harmonics: 4, amp: 0.34, attackMs: 120, releaseMs: 180, tremoloHz: 2.3, tremoloDepth: 0.18 }),
    hum({ durMs: 2000, freqHz: 220, wave: 'flute', harmonics: 3, amp: 0.24, attackMs: 130, releaseMs: 180 }),
    grain({ durMs: 2000, grainHz: 12, grainMs: 10, color: 'brown', filterHz: 800, amp: 0.42, attackMs: 100, sustain: 1, releaseMs: 180 }),
  ), { loop: true, loopCrossfadeMs: 50, gain: -8, reverb: 0.16 })),
  W07: noSkin(() => voice(1500, layers(
    hum({ durMs: 1500, freqHz: 73.4, wave: 'soft', harmonics: 6, amp: 0.6, attackMs: 100, releaseMs: 170, tremoloHz: 4, tremoloDepth: 0.2 }),
    hum({ durMs: 1500, freqHz: 110, wave: 'soft', harmonics: 4, amp: 0.32, attackMs: 110, releaseMs: 170 }),
    breath({ durMs: 1500, filterHz: 450, filterEndHz: 300, color: 'brown', amp: 0.35, attackMs: 100, sustain: 0.9, releaseMs: 170, ampLfoHz: 3, ampLfoDepth: 0.3 }),
  ), { loop: true, loopCrossfadeMs: 45, gain: -8, reverb: 0.06 })),
  WE07: noSkin(() => voice(2400, layers(
    hum({ durMs: 2400, freqHz: 55, wave: 'soft', harmonics: 6, amp: 0.62, attackMs: 140, releaseMs: 200, tremoloHz: 1.7, tremoloDepth: 0.28 }),
    hum({ durMs: 2400, freqHz: 82.5, wave: 'soft', harmonics: 5, amp: 0.48, attackMs: 140, releaseMs: 200, tremoloHz: 2.5, tremoloDepth: 0.22 }),
    hum({ durMs: 2400, freqHz: 110, wave: 'soft', harmonics: 4, amp: 0.34, attackMs: 150, releaseMs: 200 }),
    breath({ durMs: 2400, filterHz: 300, filterEndHz: 180, color: 'brown', amp: 0.4, attackMs: 120, sustain: 0.9, releaseMs: 200, ampLfoHz: 1.9, ampLfoDepth: 0.35 }),
  ), { loop: true, loopCrossfadeMs: 55, gain: -8, reverb: 0.14 })),
  W08: noSkin(() => voice(1200, layers(
    grain({ durMs: 1200, grainHz: 22, grainMs: 10, color: 'white', filterMode: 'bandpass', filterHz: 2600, amp: 0.8, attackMs: 60, sustain: 1, releaseMs: 150 }),
    hum({ durMs: 1200, freqHz: 62, wave: 'soft', harmonics: 5, amp: 0.35, attackMs: 80, releaseMs: 150, tremoloHz: 6, tremoloDepth: 0.25 }),
    breath({ durMs: 1200, filterHz: 900, filterEndHz: 600, color: 'pink', amp: 0.3, attackMs: 80, sustain: 1, releaseMs: 150 }),
  ), { loop: true, loopCrossfadeMs: 45, gain: -8, reverb: 0.04 })),
  WE08: noSkin(() => voice(1800, layers(
    grain({ durMs: 1800, grainHz: 28, grainMs: 9, color: 'white', filterMode: 'bandpass', filterHz: 2900, amp: 0.75, attackMs: 70, sustain: 1, releaseMs: 170 }),
    grain({ durMs: 1800, grainHz: 11, grainMs: 14, color: 'brown', filterHz: 700, amp: 0.45, attackMs: 80, sustain: 1, releaseMs: 170 }),
    hum({ durMs: 1800, freqHz: 68, wave: 'soft', harmonics: 6, amp: 0.4, attackMs: 90, releaseMs: 170, tremoloHz: 5, tremoloDepth: 0.22 }),
    breath({ durMs: 1600, filterHz: 800, filterEndHz: 500, color: 'pink', amp: 0.28, attackMs: 90, sustain: 1, releaseMs: 170 }),
  ), { loop: true, loopCrossfadeMs: 50, gain: -8, reverb: 0.06 })),
  W14: noSkin(() => voice(700, layers(
    hum({ durMs: 700, freqHz: 740, wave: 'soft', harmonics: 4, amp: 0.55, attackMs: 50, releaseMs: 120, tremoloHz: 8, tremoloDepth: 0.1 }),
    hum({ durMs: 700, freqHz: 1480, wave: 'soft', harmonics: 3, amp: 0.22, attackMs: 50, releaseMs: 120 }),
    hum({ durMs: 700, freqHz: 1109, wave: 'flute', harmonics: 3, amp: 0.12, attackMs: 50, releaseMs: 120 }),
  ), { loop: true, loopCrossfadeMs: 45, gain: -9 })),
  WE14: noSkin(() => voice(1000, layers(
    hum({ durMs: 1000, freqHz: 587, wave: 'soft', harmonics: 5, amp: 0.5, attackMs: 60, releaseMs: 140, tremoloHz: 5, tremoloDepth: 0.25, pan: -0.45 }),
    hum({ durMs: 1000, freqHz: 493.9, wave: 'soft', harmonics: 5, amp: 0.45, attackMs: 60, releaseMs: 140, tremoloHz: 3.6, tremoloDepth: 0.22, pan: 0.45 }),
    hum({ durMs: 1000, freqHz: 1174, wave: 'flute', harmonics: 3, amp: 0.15, attackMs: 60, releaseMs: 140, tremoloHz: 2.1, tremoloDepth: 0.3 }),
  ), { loop: true, loopCrossfadeMs: 55, gain: -9, reverb: 0.08 })),
  W16: noSkin(() => voice(1100, layers(
    hum({ durMs: 1100, freqHz: 110, wave: 'soft', harmonics: 6, amp: 0.5, attackMs: 70, releaseMs: 150 }),
    hum({ durMs: 1100, freqHz: 165, wave: 'soft', harmonics: 5, amp: 0.3, attackMs: 70, releaseMs: 150 }),
    hum({ durMs: 1100, freqHz: 220, wave: 'soft', harmonics: 4, amp: 0.18, attackMs: 70, releaseMs: 150 }),
    grain({ durMs: 1100, grainHz: 7, grainMs: 12, color: 'brown', filterHz: 650, amp: 0.45, attackMs: 60, sustain: 1, releaseMs: 150 }),
  ), { loop: true, loopCrossfadeMs: 45, gain: -9, reverb: 0.04 })),
  WE16: noSkin(() => voice(1700, layers(
    hum({ durMs: 1700, freqHz: 55, wave: 'soft', harmonics: 6, amp: 0.55, attackMs: 100, releaseMs: 180 }),
    hum({ durMs: 1700, freqHz: 82.5, wave: 'soft', harmonics: 5, amp: 0.4, attackMs: 100, releaseMs: 180 }),
    hum({ durMs: 1700, freqHz: 110, wave: 'soft', harmonics: 4, amp: 0.3, attackMs: 100, releaseMs: 180, tremoloHz: 2.4, tremoloDepth: 0.2 }),
    grain({ durMs: 1700, grainHz: 8, grainMs: 14, color: 'brown', filterHz: 650, amp: 0.4, attackMs: 90, sustain: 1, releaseMs: 180 }),
  ), { loop: true, loopCrossfadeMs: 50, gain: -8, reverb: 0.08 })),
};

/** Special weapon activation cues (SI_TRIGGER): clear sword chime plus a paper-tag rustle tail. */
export const SPECIAL_BUILDERS: Record<'SI01' | 'SI02' | 'SI03' | 'SI04', () => VoiceSpec> = {
  SI01: () => voice(380, layers(
    zip({ durMs: 160, startHz: 760, endHz: 2100, wave: 'reed', amp: 0.5, airAmp: 0.2 }),
    delayed(ring({ durMs: 280, freqHz: 1174, wave: 'metal', amp: 0.45 }), 10),
    delayed(grain({ durMs: 380, grainHz: 38, grainMs: 5, color: 'white', filterMode: 'bandpass', filterHz: 2800, amp: 0.38, attackMs: 40, sustain: 1, releaseMs: 80 }), 10),
  ), { gain: -5, reverb: 0.12 }),
  SI02: () => voice(420, layers(
    zip({ durMs: 150, startHz: 700, endHz: 2200, wave: 'reed', amp: 0.48, airAmp: 0.2 }),
    delayed(zip({ durMs: 140, startHz: 900, endHz: 2400, wave: 'reed', amp: 0.4, airAmp: 0.18, pan: 0.3 }), 70),
    delayed(chime({ durMs: 260, freqHz: 1568, wave: 'sine', harmonics: 3, amp: 0.4 }), 40),
    delayed(grain({ durMs: 380, grainHz: 42, grainMs: 5, color: 'white', filterMode: 'bandpass', filterHz: 3100, amp: 0.35, attackMs: 40, sustain: 1, releaseMs: 80 }), 40),
  ), { gain: -5, reverb: 0.12 }),
  SI03: () => voice(430, layers(
    zip({ durMs: 170, startHz: 800, endHz: 1900, wave: 'reed', amp: 0.45, airAmp: 0.18 }),
    delayed(ring({ durMs: 230, freqHz: 1318, wave: 'metal', amp: 0.4, pan: -0.25 }), 20),
    delayed(ring({ durMs: 230, freqHz: 1760, wave: 'metal', amp: 0.35, pan: 0.25 }), 40),
    delayed(grain({ durMs: 400, grainHz: 32, grainMs: 6, color: 'pink', filterMode: 'bandpass', filterHz: 2400, amp: 0.36, attackMs: 40, sustain: 1, releaseMs: 90 }), 30),
  ), { gain: -5, reverb: 0.14 }),
  SI04: () => voice(480, layers(
    zip({ durMs: 160, startHz: 850, endHz: 2300, wave: 'reed', amp: 0.45, airAmp: 0.18 }),
    delayed(chime({ durMs: 240, freqHz: 1318, wave: 'sine', harmonics: 3, amp: 0.38 }), 20),
    delayed(chime({ durMs: 240, freqHz: 1568, wave: 'sine', harmonics: 3, amp: 0.34, pan: 0.2 }), 80),
    delayed(chime({ durMs: 240, freqHz: 2093, wave: 'sine', harmonics: 3, amp: 0.32, pan: -0.2 }), 140),
    delayed(grain({ durMs: 430, grainHz: 34, grainMs: 6, color: 'pink', filterMode: 'bandpass', filterHz: 2700, amp: 0.36, attackMs: 50, sustain: 1, releaseMs: 100 }), 50),
  ), { gain: -5, reverb: 0.15 }),
};

/** Resolve the full cue for a weapon event; returns null when a loop was requested for a source without a loop recipe. */
export function resolveWeaponEventCue(
  key: 'WPN_CAST' | 'WPN_HIT' | 'WPN_LOOP_START',
  sourceId: WeaponSourceId,
  skinId?: string,
  loopSourceId: string = sourceId,
): ResolvedCue | null {
  const skin = weaponSkinOf(loopSourceId, skinId);
  if (key === 'WPN_CAST') return cue(`weapon.${sourceId}.cast`, WEAPON_CAST_BUILDERS[sourceId](skin), weaponVariantOf(sourceId, skinId));
  if (key === 'WPN_HIT') return cue(`weapon.${sourceId}.hit`, WEAPON_HIT_BUILDERS[sourceId](skin), weaponVariantOf(sourceId, skinId));
  const builder = WEAPON_LOOP_BUILDERS[loopSourceId as WeaponSourceId];
  if (!builder) return null;
  return cue(`weapon.${loopSourceId}.loop`, builder(skin), weaponVariantOf(loopSourceId, skinId));
}

export function resolveSpecialCue(sourceId: 'SI01' | 'SI02' | 'SI03' | 'SI04'): ResolvedCue {
  return cue(`special.${sourceId}`, SPECIAL_BUILDERS[sourceId]());
}
