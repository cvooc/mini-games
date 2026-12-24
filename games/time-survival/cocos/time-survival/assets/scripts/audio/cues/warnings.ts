/**
 * Warning cue recipes (docs/19 §5.2 WARN_*; docs/12 §7.4 and 13 semantics).
 * Every warning has a distinctive onset band and time shape; ENM_TELEGRAPH never replaces them.
 * WARN_RING accepts ringIndex (pitch rises per ordered ring) and phase; all are P0 in the mixer.
 */

import type { WarningEventKey } from '../contract';
import type { VoiceSpec } from '../dsp/synth';
import {
  breath, boom, chime, delayed, grain, hum, layers, pulse, ring, sweep, voice, whoosh, zip,
} from '../recipes/families';
import { cue, type ResolvedCue } from '../recipes';

export interface WarningContext {
  /** 0-based ring wave index for WARN_RING; pitch rises strictly with the index. */
  ringIndex?: number;
  /** Optional phase/step number (0-based) for cues that repeat. */
  phase?: number;
}

const ringPitch = (idx: number): number => 523.25 * Math.pow(2, Math.min(7, Math.max(0, Math.round(idx))) / 12);

function warningSpec(key: WarningEventKey, ctx: WarningContext): { spec: VoiceSpec; variant: string } | null {
  const ph = Math.min(4, Math.max(0, Math.round(ctx.phase ?? 0)));
  switch (key) {
    case 'WARN_DANGER': return { variant: ph ? `p${ph}` : '', spec: voice(300, layers(
      pulse({ durMs: 90, freqHz: 880 * (1 + ph * 0.03), wave: 'reed', amp: 0.6, clickAmp: 0.2, clickFilterHz: 2400, decayMs: 40 }),
      delayed(pulse({ durMs: 100, freqHz: 660 * (1 + ph * 0.03), wave: 'reed', amp: 0.55, clickAmp: 0.18, clickFilterHz: 2200, decayMs: 48 }), 115),
      hum({ durMs: 270, freqHz: 330, wave: 'soft', harmonics: 4, amp: 0.22, attackMs: 20, releaseMs: 110 }),
    ), { gain: -4 }) };
    case 'WARN_CHARGE': {
      const attacks = [0, 150, 255, 330];
      return { variant: ph ? `p${ph}` : '', spec: voice(470, layers(
        sweep({ durMs: 430, freqHz: 210 * (1 + ph * 0.03), endHz: 900 * (1 + ph * 0.03), wave: 'reed', harmonics: 5, amp: 0.5, attackMs: 20, releaseMs: 80 }),
        ...attacks.map((d, i) => delayed(pulse({ durMs: 60, freqHz: 620 + i * 90, wave: 'reed', amp: 0.28 + i * 0.06, clickAmp: 0.14, clickFilterHz: 2600, decayMs: 26 }), d)),
      ), { gain: -4, reverb: 0.08 }) };
    }
    case 'WARN_RING': {
      const hz = ringPitch(ctx.ringIndex ?? 0);
      const idx = Math.round(ctx.ringIndex ?? 0);
      return { variant: `ring${idx}`, spec: voice(520, layers(
        ring({ durMs: 480, freqHz: hz, wave: 'bell', amp: 0.62 }),
        whoosh({ durMs: 430, filterStart: 500, filterEnd: 2400, color: 'pink', amp: 0.34, attackMs: 28, releaseMs: 160 }),
        delayed(ring({ durMs: 420, freqHz: hz * 1.5, wave: 'metal', amp: 0.36 }), 80),
      ), { gain: -3, reverb: 0.16 }) };
    }
    case 'WARN_TELEPORT': return { variant: ph ? `p${ph}` : '', spec: voice(420, layers(
      sweep({ durMs: 260, freqHz: 2400, endHz: 760, wave: 'sine', harmonics: 3, amp: 0.5, attackMs: 40, releaseMs: 70, vibratoHz: 18, vibratoCents: 28 }),
      breath({ durMs: 400, filterHz: 3000, filterEndHz: 900, color: 'white', filterMode: 'bandpass', amp: 0.3, attackMs: 30, releaseMs: 130 }),
      delayed(chime({ durMs: 130, freqHz: 3136, wave: 'sine', harmonics: 2, amp: 0.32 }), 270),
    ), { gain: -5 }) };
    case 'WARN_SUMMON': return { variant: ph ? `p${ph}` : '', spec: voice(560, layers(
      hum({ durMs: 520, freqHz: 147, endHz: 220, wave: 'soft', harmonics: 5, amp: 0.5, attackMs: 120, releaseMs: 160, tremoloHz: 5, tremoloDepth: 0.22 }),
      delayed(chime({ durMs: 220, freqHz: 440, wave: 'sine', harmonics: 3, amp: 0.35 }), 0),
      delayed(chime({ durMs: 220, freqHz: 587, wave: 'sine', harmonics: 3, amp: 0.35 }), 140),
      delayed(chime({ durMs: 260, freqHz: 784, wave: 'sine', harmonics: 3, amp: 0.38 }), 280),
      breath({ durMs: 500, filterHz: 600, filterEndHz: 1200, color: 'pink', filterMode: 'bandpass', amp: 0.22, attackMs: 160, releaseMs: 160 }),
    ), { gain: -4, reverb: 0.14 }) };
    case 'WARN_ARRIVAL': return { variant: ph ? `p${ph}` : '', spec: voice(900, layers(
      boom({ durMs: 700, startHz: 98, endHz: 40, bodyAmp: 0.7, noiseAmp: 0.35, filterHz: 420, decayMs: 240, releaseMs: 220, clickAmp: 0.12 }),
      delayed(ring({ durMs: 820, freqHz: 110, wave: 'bell', amp: 0.5 }), 30),
      delayed(chime({ durMs: 380, freqHz: 392, wave: 'sine', harmonics: 3, amp: 0.3 }), 90),
      delayed(chime({ durMs: 380, freqHz: 523, wave: 'sine', harmonics: 3, amp: 0.26 }), 230),
      delayed(chime({ durMs: 400, freqHz: 784, wave: 'sine', harmonics: 3, amp: 0.22 }), 370),
      whoosh({ durMs: 600, filterStart: 320, filterEnd: 1500, color: 'brown', amp: 0.3, attackMs: 180, releaseMs: 240 }),
    ), { gain: -2, reverb: 0.24 }) };
    case 'WARN_CHEST': return { variant: ph ? `p${ph}` : '', spec: voice(700, layers(
      chime({ durMs: 320, freqHz: 1046.5, wave: 'sine', harmonics: 3, amp: 0.42, pan: -0.3 }),
      delayed(chime({ durMs: 320, freqHz: 1318.5, wave: 'sine', harmonics: 3, amp: 0.42 }), 95),
      delayed(chime({ durMs: 360, freqHz: 1568, wave: 'sine', harmonics: 3, amp: 0.44, pan: 0.3 }), 190),
      delayed(chime({ durMs: 420, freqHz: 2093, wave: 'sine', harmonics: 2, amp: 0.34 }), 285),
      delayed(ring({ durMs: 440, freqHz: 523.25, wave: 'bell', amp: 0.3 }), 190),
      grain({ durMs: 640, grainHz: 22, grainMs: 5, color: 'white', filterMode: 'bandpass', filterHz: 3600, amp: 0.24, attackMs: 40, releaseMs: 200 }),
      boom({ durMs: 200, startHz: 130, endHz: 62, bodyAmp: 0.3, noiseAmp: 0.2, clickAmp: 0, filterHz: 600, decayMs: 70, releaseMs: 70 }),
    ), { gain: -3, reverb: 0.16 }) };
    case 'WARN_COUNTDOWN': {
      const pitch = 1 + ph * 0.04;
      return { variant: ph ? `p${ph}` : '', spec: voice(620, layers(
        ...([0, 160, 320] as const).map((d, i) => delayed(pulse({ durMs: 80, freqHz: (1046 + i * 4) * pitch, wave: 'triangle', amp: 0.42, clickAmp: 0.35, clickFilterHz: 3200, decayMs: 30 }), d)),
        delayed(pulse({ durMs: 150, freqHz: 1568 * pitch, wave: 'triangle', amp: 0.55, clickAmp: 0.3, clickFilterHz: 3400, decayMs: 60 }), 480),
        delayed(chime({ durMs: 240, freqHz: 2093 * pitch, wave: 'sine', harmonics: 2, amp: 0.28 }), 480),
        hum({ durMs: 560, freqHz: 261.6, wave: 'soft', harmonics: 3, amp: 0.14, attackMs: 180, releaseMs: 160 }),
      ), { gain: -4, reverb: 0.06 }) };
    }
    default: return null;
  }
}

export const WARNING_KEYS: readonly WarningEventKey[] = [
  'WARN_DANGER', 'WARN_CHARGE', 'WARN_RING', 'WARN_TELEPORT', 'WARN_SUMMON', 'WARN_ARRIVAL', 'WARN_CHEST', 'WARN_COUNTDOWN',
];

/** Resolve a warning cue; ringIndex/phase change pitch and the cache variant, unknown keys return null. */
export function resolveWarningCue(key: WarningEventKey, ctx: WarningContext = {}): ResolvedCue | null {
  const built = warningSpec(key, ctx);
  if (!built) return null;
  return cue(`warn.${key}`, built.spec, built.variant);
}
