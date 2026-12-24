/**
 * Interface and level-up cue recipes.
 * Material palette: bamboo/wood knocks, paper page turns, small copper bells and
 * a muffled seal stamp for achievements. No electronic beeps or chiptune waves.
 */

import type { LevelEventKey, UiEventKey } from '../contract';
import type { LayerSpec, ToneLayer } from '../dsp/synth';
import { boom, breath, chime, delayed, grain, hum, layers, pluck, pulse, ring, strike, sweep, voice, whoosh, zip } from '../recipes/families';
import { cue, type ResolvedCue } from '../recipes';

export const INTERFACE_UI_KEYS: readonly UiEventKey[] = [
  'UI_TAP', 'UI_CONFIRM', 'UI_CANCEL', 'UI_OPEN', 'UI_CLOSE',
  'UI_TOGGLE', 'UI_ERROR', 'UI_REWARD', 'UI_ACHIEVEMENT', 'UI_PURCHASE',
];
export const LEVEL_KEYS: readonly LevelEventKey[] = ['LVL_UP', 'LVL_PICK', 'LVL_REROLL', 'LVL_SKIP', 'LVL_BANISH'];

const bambooKnock = (durMs: number, freqHz: number, amp: number, pan = 0): LayerSpec[] =>
  strike({ durMs, freqHz, endHz: freqHz * 0.92, wave: 'triangle', bodyAmp: 0.46 * amp, noiseAmp: 0.3 * amp, noiseColor: 'brown', filterHz: 1250, decayMs: Math.min(30, durMs * 0.4), releaseMs: durMs * 0.45, pan });

const pageTurn = (durMs: number, startHz: number, endHz: number, amp: number): LayerSpec[] =>
  zip({ durMs, startHz, endHz, wave: 'soft', amp: 0.3 * amp, airAmp: 0.56 * amp, filterMode: 'bandpass', resonance: 1.2 });

const copperBell = (durMs: number, freqHz: number, amp: number, pan = 0): ToneLayer =>
  chime({ durMs, freqHz, wave: 'sine', harmonics: 4, amp: 0.36 * amp, attackMs: 3, releaseMs: durMs * 0.55, pan });

const paperMuyu = (durMs: number, freqHz: number, amp: number): LayerSpec[] =>
  pulse({ durMs, freqHz, endHz: freqHz * 0.88, wave: 'triangle', amp: 0.42 * amp, clickAmp: 0.16 * amp, clickFilterHz: 1700, decayMs: Math.min(22, durMs * 0.35) });

export function resolveUiCue(key: UiEventKey): ResolvedCue | null {
  switch (key) {
    case 'UI_TAP':
      return cue('ui.tap', voice(85, layers(
        bambooKnock(70, 660, 0.72),
        pulse({ durMs: 40, freqHz: 1320, wave: 'sine', amp: 0.1, clickAmp: 0.08, decayMs: 12 }),
      ), { gain: -9 }));
    case 'UI_CONFIRM':
      return cue('ui.confirm', voice(260, layers(
        bambooKnock(90, 587.33, 0.72),
        delayed(bambooKnock(100, 880, 0.66, 0.12), 58),
        delayed(copperBell(230, 1046.5, 0.62, -0.1), 64),
        paperMuyu(55, 1174.66, 0.34),
      ), { gain: -8, reverb: 0.07 }));
    case 'UI_CANCEL':
      return cue('ui.cancel', voice(180, layers(
        bambooKnock(100, 523.25, 0.62),
        delayed(bambooKnock(130, 392, 0.58, -0.12), 54),
        breath({ durMs: 150, filterHz: 1100, filterEndHz: 520, color: 'pink', filterMode: 'lowpass', amp: 0.16, attackMs: 10, releaseMs: 90 }),
      ), { gain: -9 }));
    case 'UI_OPEN':
      return cue('ui.open', voice(230, layers(
        pageTurn(170, 700, 1900, 1),
        delayed(bambooKnock(75, 784, 0.42, 0.15), 115),
        delayed(copperBell(170, 1568, 0.3, 0.2), 140),
      ), { gain: -11, reverb: 0.06 }));
    case 'UI_CLOSE':
      return cue('ui.close', voice(200, layers(
        pageTurn(150, 1800, 620, 0.9),
        delayed(strike({ durMs: 90, freqHz: 294, wave: 'triangle', bodyAmp: 0.36, noiseAmp: 0.22, noiseColor: 'brown', filterHz: 720, decayMs: 26, releaseMs: 44, pan: -0.1 }), 60),
      ), { gain: -11 }));
    case 'UI_TOGGLE':
      return cue('ui.toggle', voice(100, layers(
        bambooKnock(60, 987.77, 0.66),
        delayed(pulse({ durMs: 55, freqHz: 1318.5, wave: 'sine', amp: 0.24, clickAmp: 0.1, decayMs: 16 }), 22),
        delayed(copperBell(120, 1760, 0.26), 26),
      ), { gain: -9 }));
    case 'UI_ERROR':
      return cue('ui.error', voice(260, layers(
        bambooKnock(110, 233.08, 0.78),
        delayed(bambooKnock(120, 185, 0.72, 0), 92),
        hum({ durMs: 180, freqHz: 138.59, wave: 'soft', harmonics: 3, amp: 0.24, attackMs: 10, releaseMs: 80, tremoloHz: 18, tremoloDepth: 0.3 }),
        grain({ durMs: 160, grainHz: 34, grainMs: 4, color: 'brown', filterMode: 'bandpass', filterHz: 600, amp: 0.16, attackMs: 8, releaseMs: 70 }),
      ), { gain: -7 }));
    case 'UI_REWARD':
      return cue('ui.reward', voice(560, layers(
        copperBell(320, 783.99, 0.66, -0.2),
        delayed(copperBell(320, 1046.5, 0.62, 0.15), 78),
        delayed(copperBell(360, 1318.5, 0.58, 0), 158),
        delayed(bambooKnock(70, 880, 0.3), 20),
        grain({ durMs: 480, grainHz: 22, grainMs: 5, color: 'white', filterMode: 'bandpass', filterHz: 3600, amp: 0.14, attackMs: 50, releaseMs: 180 }),
      ), { gain: -7, reverb: 0.12 }));
    case 'UI_ACHIEVEMENT':
      return cue('ui.achievement', voice(640, layers(
        boom({ durMs: 190, startHz: 108, endHz: 62, bodyAmp: 0.5, noiseAmp: 0.34, noiseColor: 'brown', filterHz: 340, decayMs: 50, releaseMs: 100, clickAmp: 0.18 }),
        breath({ durMs: 130, filterHz: 900, filterEndHz: 400, color: 'pink', filterMode: 'lowpass', amp: 0.26, attackMs: 4, releaseMs: 70 }),
        delayed(copperBell(420, 523.25, 0.68, -0.15), 118),
        delayed(copperBell(420, 659.25, 0.55, 0.15), 142),
        delayed(copperBell(480, 1046.5, 0.42, 0), 166),
        delayed(pageTurn(200, 900, 2600, 0.5), 220),
        grain({ durMs: 400, grainHz: 20, grainMs: 5, color: 'white', filterMode: 'bandpass', filterHz: 3200, amp: 0.12, attackMs: 80, releaseMs: 160 }),
      ), { gain: -5, reverb: 0.16 }));
    case 'UI_PURCHASE':
      return cue('ui.purchase', voice(420, layers(
        bambooKnock(80, 698.46, 0.6),
        delayed(ring({ durMs: 200, freqHz: 2093, wave: 'metal', amp: 0.42 }), 55),
        delayed(ring({ durMs: 220, freqHz: 2637, wave: 'metal', amp: 0.36, pan: 0.18 }), 108),
        delayed(copperBell(300, 1046.5, 0.5, -0.15), 170),
        delayed(pluck({ durMs: 280, freqHz: 523.25, wave: 'soft', amp: 0.3 }), 176),
        grain({ durMs: 340, grainHz: 24, grainMs: 5, color: 'white', filterMode: 'bandpass', filterHz: 4200, amp: 0.12, attackMs: 40, releaseMs: 140 }),
      ), { gain: -8, reverb: 0.1 }));
    default:
      return null;
  }
}

export function resolveLevelCue(key: LevelEventKey): ResolvedCue | null {
  switch (key) {
    case 'LVL_UP':
      return cue('level.up', voice(700, layers(
        whoosh({ durMs: 360, filterStart: 380, filterEnd: 2600, color: 'pink', amp: 0.26, attackMs: 120, releaseMs: 150 }),
        delayed(copperBell(300, 523.25, 0.62, -0.25), 40),
        delayed(copperBell(320, 659.25, 0.58, 0.2), 112),
        delayed(copperBell(340, 783.99, 0.54, -0.1), 184),
        delayed(copperBell(380, 1046.5, 0.5, 0.15), 256),
        delayed(bambooKnock(70, 1046.5, 0.3), 60),
        grain({ durMs: 560, grainHz: 24, grainMs: 5, color: 'white', filterMode: 'bandpass', filterHz: 3800, amp: 0.14, attackMs: 90, releaseMs: 200 }),
      ), { gain: -5, reverb: 0.14 }));
    case 'LVL_PICK':
      return cue('level.pick', voice(400, layers(
        pluck({ durMs: 260, freqHz: 523.25, endHz: 659.25, wave: 'soft', harmonics: 4, amp: 0.52 }),
        delayed(copperBell(290, 1046.5, 0.5, 0.15), 50),
        delayed(bambooKnock(75, 880, 0.36, -0.1), 88),
        grain({ durMs: 320, grainHz: 22, grainMs: 5, color: 'white', filterMode: 'bandpass', filterHz: 3400, amp: 0.12, attackMs: 40, releaseMs: 140 }),
      ), { gain: -6, reverb: 0.1 }));
    case 'LVL_REROLL':
      return cue('level.reroll', voice(380, layers(
        pageTurn(120, 1500, 900, 0.9),
        pageTurn(120, 900, 1600, 0.9),
        delayed(pageTurn(130, 1200, 2100, 0.9), 110),
        delayed(bambooKnock(65, 783.99, 0.46), 70),
        delayed(bambooKnock(65, 987.77, 0.44, 0.12), 190),
        delayed(copperBell(220, 1318.5, 0.42), 230),
      ), { gain: -8, reverb: 0.08 }));
    case 'LVL_SKIP':
      return cue('level.skip', voice(330, layers(
        bambooKnock(95, 440, 0.58),
        delayed(bambooKnock(110, 329.63, 0.52, 0.1), 80),
        sweep({ durMs: 220, freqHz: 392, endHz: 196, wave: 'soft', harmonics: 3, amp: 0.28, attackMs: 20, releaseMs: 120 }),
        delayed(copperBell(180, 659.25, 0.26, -0.15), 110),
        breath({ durMs: 240, filterHz: 900, filterEndHz: 420, color: 'pink', amp: 0.18, attackMs: 24, releaseMs: 130 }),
      ), { gain: -8 }));
    case 'LVL_BANISH':
      return cue('level.banish', voice(520, layers(
        sweep({ durMs: 280, freqHz: 740, endHz: 196, wave: 'soft', harmonics: 4, amp: 0.36, attackMs: 16, releaseMs: 180 }),
        whoosh({ durMs: 380, filterStart: 2600, filterEnd: 340, color: 'brown', amp: 0.34, attackMs: 60, releaseMs: 220 }),
        boom({ durMs: 260, startHz: 120, endHz: 62, bodyAmp: 0.44, noiseAmp: 0.24, filterHz: 480, decayMs: 80, releaseMs: 140, clickAmp: 0.06 }),
        delayed(copperBell(300, 392, 0.42, -0.2), 130),
        delayed(copperBell(280, 293.66, 0.34, 0.2), 210),
        grain({ durMs: 440, grainHz: 26, grainMs: 6, color: 'pink', filterMode: 'bandpass', filterHz: 1400, amp: 0.18, attackMs: 50, releaseMs: 200 }),
      ), { gain: -6, reverb: 0.16 }));
    default:
      return null;
  }
}
