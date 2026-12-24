/**
 * Twelve reusable synthesis families (doc 19 §5.3) returning layer fragments.
 * Cue tables compose these fragments into dedicated VoiceSpecs; no family is a
 * generic fallback for unknown events. Every builder is pure and parameter-driven
 * so skin/data variants share machinery without content-ID branches here.
 */

import type { NoiseColor, NoiseFilterMode, NoiseLayer, ToneLayer, LayerSpec, VoiceSpec, WaveShape } from '../dsp/synth';
import type { ReverbOptions } from '../dsp/reverb';

export type { LayerSpec } from '../dsp/synth';

export interface PluckOptions {
  durMs: number; freqHz: number; wave?: WaveShape; amp?: number; attackMs?: number; decayMs?: number; sustain?: number; releaseMs?: number; pan?: number; endHz?: number; vibratoHz?: number; vibratoCents?: number; detuneCents?: number; harmonics?: number;
}
export function pluck(o: PluckOptions): ToneLayer {
  const dur = Math.max(10, o.durMs);
  return {
    kind: 'tone', wave: o.wave ?? 'sine', freqHz: o.freqHz, freqEndHz: o.endHz, amp: o.amp ?? 1,
    attackMs: o.attackMs ?? 1.5, decayMs: o.decayMs ?? Math.min(160, dur * 0.45), sustain: o.sustain ?? 0.08,
    releaseMs: o.releaseMs ?? Math.min(90, Math.max(8, dur * 0.35)), pan: o.pan, vibratoHz: o.vibratoHz, vibratoCents: o.vibratoCents,
    detuneCents: o.detuneCents, harmonics: o.harmonics,
  };
}

export interface StrikeOptions {
  durMs: number; freqHz?: number; wave?: WaveShape; bodyAmp?: number; noiseColor?: NoiseColor; noiseAmp?: number; filterHz?: number; filterMode?: NoiseFilterMode; decayMs?: number; releaseMs?: number; pan?: number; grainHz?: number; grainMs?: number; endHz?: number;
}
export function strike(o: StrikeOptions): LayerSpec[] {
  const dur = Math.max(10, o.durMs);
  const decay = o.decayMs ?? Math.min(70, dur * 0.3);
  const layers: LayerSpec[] = [];
  if (o.freqHz !== undefined && (o.bodyAmp ?? 0.8) > 0) {
    layers.push({ kind: 'tone', wave: o.wave ?? 'triangle', freqHz: o.freqHz, freqEndHz: o.endHz ?? o.freqHz * 0.6, amp: o.bodyAmp ?? 0.8, attackMs: 0.6, decayMs: decay, sustain: 0.03, releaseMs: o.releaseMs ?? 12, pan: o.pan });
  }
  if ((o.noiseAmp ?? 0.7) > 0) {
    layers.push({ kind: 'noise', color: o.noiseColor ?? 'white', amp: o.noiseAmp ?? 0.7, filterHz: o.filterHz ?? 1800, filterMode: o.filterMode ?? 'lowpass', resonance: 0.9, attackMs: 0.4, decayMs: decay, sustain: 0.02, releaseMs: o.releaseMs ?? 10, grainHz: o.grainHz, grainMs: o.grainMs, pan: o.pan });
  }
  return layers;
}

export interface SweepOptions {
  durMs: number; freqHz: number; endHz: number; wave?: WaveShape; amp?: number; attackMs?: number; decayMs?: number; sustain?: number; releaseMs?: number; vibratoHz?: number; vibratoCents?: number; harmonics?: number; pan?: number; tremoloHz?: number; tremoloDepth?: number;
}
export function sweep(o: SweepOptions): ToneLayer {
  const dur = Math.max(10, o.durMs);
  return {
    kind: 'tone', wave: o.wave ?? 'sine', freqHz: o.freqHz, freqEndHz: o.endHz, amp: o.amp ?? 1,
    attackMs: o.attackMs ?? Math.min(12, dur * 0.08), decayMs: o.decayMs ?? dur * 0.2, sustain: o.sustain ?? 0.62,
    releaseMs: o.releaseMs ?? Math.min(60, Math.max(8, dur * 0.25)), vibratoHz: o.vibratoHz, vibratoCents: o.vibratoCents, harmonics: o.harmonics, pan: o.pan, tremoloHz: o.tremoloHz, tremoloDepth: o.tremoloDepth,
  };
}

export interface PulseOptions {
  durMs: number; freqHz: number; amp?: number; wave?: WaveShape; clickAmp?: number; clickFilterHz?: number; decayMs?: number; releaseMs?: number; pan?: number; endHz?: number;
}
export function pulse(o: PulseOptions): LayerSpec[] {
  const dur = Math.max(8, o.durMs);
  const layers: LayerSpec[] = [{
    kind: 'tone', wave: o.wave ?? 'reed', freqHz: o.freqHz, freqEndHz: o.endHz ?? o.freqHz * 0.92, amp: o.amp ?? 1,
    attackMs: 0.5, decayMs: o.decayMs ?? Math.min(30, dur * 0.35), sustain: 0.12, releaseMs: o.releaseMs ?? Math.min(20, dur * 0.3), pan: o.pan, harmonics: 6,
  }];
  if ((o.clickAmp ?? 0.4) > 0) {
    layers.push({ kind: 'noise', color: 'white', amp: o.clickAmp ?? 0.4, filterHz: o.clickFilterHz ?? 2400, filterMode: 'bandpass', resonance: 1.3, attackMs: 0.2, decayMs: Math.min(6, dur * 0.2), sustain: 0.02, releaseMs: 4, pan: o.pan });
  }
  return layers;
}

export interface HumOptions {
  durMs: number; freqHz: number; endHz?: number; wave?: WaveShape; harmonics?: number; amp?: number; attackMs?: number; decayMs?: number; sustain?: number; releaseMs?: number; tremoloHz?: number; tremoloDepth?: number; vibratoHz?: number; vibratoCents?: number; detuneCents?: number; pan?: number; phaseOffset?: number;
}
export function hum(o: HumOptions): ToneLayer {
  const dur = Math.max(20, o.durMs);
  return {
    kind: 'tone', wave: o.wave ?? 'soft', freqHz: o.freqHz, freqEndHz: o.endHz, harmonics: o.harmonics ?? 5, amp: o.amp ?? 1,
    attackMs: o.attackMs ?? Math.min(60, dur * 0.25), decayMs: o.decayMs ?? Math.min(160, dur * 0.2), sustain: o.sustain ?? 0.82,
    releaseMs: o.releaseMs ?? Math.min(220, Math.max(15, dur * 0.3)), tremoloHz: o.tremoloHz, tremoloDepth: o.tremoloDepth,
    vibratoHz: o.vibratoHz, vibratoCents: o.vibratoCents, detuneCents: o.detuneCents, pan: o.pan, phaseOffset: o.phaseOffset,
  };
}

export interface BreathOptions {
  durMs: number; color?: NoiseColor; filterHz?: number; filterEndHz?: number; filterMode?: NoiseFilterMode; resonance?: number; amp?: number; attackMs?: number; decayMs?: number; sustain?: number; releaseMs?: number; grainHz?: number; grainMs?: number; ampLfoHz?: number; ampLfoDepth?: number; pan?: number;
}
export function breath(o: BreathOptions): NoiseLayer {
  const dur = Math.max(8, o.durMs);
  return {
    kind: 'noise', color: o.color ?? 'pink', filterHz: o.filterHz, filterEndHz: o.filterEndHz, filterMode: o.filterMode ?? 'lowpass',
    resonance: o.resonance ?? 0.9, amp: o.amp ?? 1, attackMs: o.attackMs ?? Math.min(40, dur * 0.2), decayMs: o.decayMs ?? dur * 0.2,
    sustain: o.sustain ?? 0.72, releaseMs: o.releaseMs ?? Math.min(120, Math.max(8, dur * 0.25)), grainHz: o.grainHz, grainMs: o.grainMs,
    ampLfoHz: o.ampLfoHz, ampLfoDepth: o.ampLfoDepth, pan: o.pan,
  };
}

export interface BoomOptions {
  durMs: number; startHz?: number; endHz?: number; bodyAmp?: number; noiseAmp?: number; filterHz?: number; noiseColor?: NoiseColor; decayMs?: number; clickAmp?: number; wave?: WaveShape; releaseMs?: number; pan?: number;
}
export function boom(o: BoomOptions): LayerSpec[] {
  const dur = Math.max(20, o.durMs);
  const layers: LayerSpec[] = [];
  if ((o.bodyAmp ?? 0.9) > 0) {
    layers.push({ kind: 'tone', wave: o.wave ?? 'triangle', freqHz: o.startHz ?? 120, freqEndHz: o.endHz ?? 42, amp: o.bodyAmp ?? 0.9, attackMs: 1.2, decayMs: o.decayMs ?? dur * 0.35, sustain: 0.28, releaseMs: o.releaseMs ?? Math.min(120, dur * 0.4), pan: o.pan, harmonics: 4 });
  }
  if ((o.noiseAmp ?? 0.7) > 0) {
    layers.push({ kind: 'noise', color: o.noiseColor ?? 'brown', filterHz: o.filterHz ?? 420, filterEndHz: Math.max(60, (o.filterHz ?? 420) * 0.35), filterMode: 'lowpass', resonance: 1.0, amp: o.noiseAmp ?? 0.7, attackMs: 1, decayMs: (o.decayMs ?? dur * 0.35) * 1.2, sustain: 0.2, releaseMs: o.releaseMs ?? Math.min(140, dur * 0.45), pan: o.pan });
  }
  if ((o.clickAmp ?? 0.25) > 0) {
    layers.push({ kind: 'noise', color: 'white', filterHz: 900, filterMode: 'lowpass', resonance: 0.8, amp: o.clickAmp ?? 0.25, attackMs: 0.3, decayMs: 18, sustain: 0.01, releaseMs: 6, pan: o.pan });
  }
  return layers;
}

export interface ZipOptions {
  durMs: number; startHz: number; endHz: number; wave?: WaveShape; amp?: number; airAmp?: number; filterMode?: NoiseFilterMode; resonance?: number; attackMs?: number; releaseMs?: number; pan?: number;
}
export function zip(o: ZipOptions): LayerSpec[] {
  const dur = Math.max(10, o.durMs);
  return [
    { kind: 'tone', wave: o.wave ?? 'saw', freqHz: o.startHz, freqEndHz: o.endHz, amp: o.amp ?? 0.8, attackMs: o.attackMs ?? 1.5, decayMs: dur * 0.3, sustain: 0.55, releaseMs: o.releaseMs ?? Math.min(30, dur * 0.25), pan: o.pan, harmonics: 6 },
    { kind: 'noise', color: 'pink', filterHz: o.startHz * 1.3, filterEndHz: o.endHz * 1.5, filterMode: o.filterMode ?? 'bandpass', resonance: o.resonance ?? 1.6, amp: o.airAmp ?? 0.32, attackMs: 1, decayMs: dur * 0.3, sustain: 0.45, releaseMs: o.releaseMs ?? Math.min(30, dur * 0.25), pan: o.pan },
  ];
}

export interface RingOptions {
  durMs: number; freqHz: number; wave?: 'bell' | 'metal'; amp?: number; attackMs?: number; decayMs?: number; sustain?: number; releaseMs?: number; pan?: number; detuneCents?: number; harmonics?: number; vibratoHz?: number; vibratoCents?: number; endHz?: number;
}
export function ring(o: RingOptions): ToneLayer {
  const dur = Math.max(20, o.durMs);
  return {
    kind: 'tone', wave: o.wave ?? 'bell', freqHz: o.freqHz, freqEndHz: o.endHz, amp: o.amp ?? 1, attackMs: o.attackMs ?? 1.2,
    decayMs: o.decayMs ?? dur * 0.3, sustain: o.sustain ?? 0.26, releaseMs: o.releaseMs ?? dur * 0.42, pan: o.pan, detuneCents: o.detuneCents,
    harmonics: o.harmonics ?? 6, vibratoHz: o.vibratoHz, vibratoCents: o.vibratoCents,
  };
}

export interface ChimeOptions {
  durMs: number; freqHz: number; wave?: 'sine' | 'soft' | 'flute'; amp?: number; pan?: number; decayMs?: number; attackMs?: number; releaseMs?: number; sustain?: number; endHz?: number; vibratoHz?: number; vibratoCents?: number; harmonics?: number; detuneCents?: number;
}
export function chime(o: ChimeOptions): ToneLayer {
  const dur = Math.max(20, o.durMs);
  return {
    kind: 'tone', wave: o.wave ?? 'soft', freqHz: o.freqHz, freqEndHz: o.endHz, amp: o.amp ?? 1, attackMs: o.attackMs ?? 1.5,
    decayMs: o.decayMs ?? dur * 0.25, sustain: o.sustain ?? 0.32, releaseMs: o.releaseMs ?? dur * 0.4, pan: o.pan,
    vibratoHz: o.vibratoHz, vibratoCents: o.vibratoCents, harmonics: o.harmonics ?? 4, detuneCents: o.detuneCents,
  };
}

export interface GrainOptions {
  durMs: number; grainHz: number; grainMs: number; color?: NoiseColor; filterHz?: number; filterEndHz?: number; filterMode?: NoiseFilterMode; resonance?: number; amp?: number; attackMs?: number; releaseMs?: number; grainMin?: number; grainMax?: number; pan?: number; sustain?: number;
}
export function grain(o: GrainOptions): NoiseLayer {
  const dur = Math.max(10, o.durMs);
  return {
    kind: 'noise', color: o.color ?? 'white', amp: o.amp ?? 1, filterHz: o.filterHz, filterEndHz: o.filterEndHz, filterMode: o.filterMode ?? 'bandpass', resonance: o.resonance ?? 1.1,
    attackMs: o.attackMs ?? 1, decayMs: 10, sustain: o.sustain ?? 1, releaseMs: o.releaseMs ?? Math.min(30, dur * 0.2), grainHz: o.grainHz, grainMs: o.grainMs, grainMin: o.grainMin ?? 0.3, grainMax: o.grainMax ?? 1, pan: o.pan,
  };
}

export interface WhooshOptions {
  durMs: number; filterStart: number; filterEnd: number; color?: NoiseColor; resonance?: number; amp?: number; attackMs?: number; decayMs?: number; sustain?: number; releaseMs?: number; pan?: number; lfoHz?: number; lfoDepth?: number;
}
export function whoosh(o: WhooshOptions): NoiseLayer {
  const dur = Math.max(15, o.durMs);
  return {
    kind: 'noise', color: o.color ?? 'pink', filterHz: o.filterStart, filterEndHz: o.filterEnd, filterMode: 'bandpass', resonance: o.resonance ?? 1.5, amp: o.amp ?? 1,
    attackMs: o.attackMs ?? dur * 0.32, decayMs: o.decayMs ?? dur * 0.2, sustain: o.sustain ?? 0.55, releaseMs: o.releaseMs ?? dur * 0.35, pan: o.pan, ampLfoHz: o.lfoHz, ampLfoDepth: o.lfoDepth,
  };
}

export const FAMILY_NAMES = ['pluck', 'strike', 'sweep', 'pulse', 'hum', 'breath', 'boom', 'zip', 'ring', 'chime', 'grain', 'whoosh'] as const;
export type RecipeFamily = (typeof FAMILY_NAMES)[number];

export interface VoiceOptions {
  loop?: boolean;
  loopCrossfadeMs?: number;
  stereo?: boolean;
  gain?: number;
  reverb?: number | ReverbOptions;
  fadeInMs?: number;
  fadeOutMs?: number;
  normalizePeak?: number;
}

/** Offset a family layer or fragment set in time (milliseconds from voice start). */
export function delayed<T extends LayerSpec | LayerSpec[]>(item: T, delayMs: number): T {
  if (Array.isArray(item)) return item.map((layer) => ({ ...layer, delayMs })) as T;
  return { ...(item as LayerSpec), delayMs } as T;
}

/** Flatten layers/fragments into a single layer list (null/false entries skipped). */
export function layers(...parts: Array<LayerSpec | LayerSpec[] | false | null | undefined>): LayerSpec[] {
  const out: LayerSpec[] = [];
  for (const part of parts) {
    if (!part) continue;
    if (Array.isArray(part)) out.push(...part);
    else out.push(part);
  }
  return out;
}

/** Compose a finished VoiceSpec from a duration, layer fragments and options. */
export function voice(durationMs: number, parts: Array<LayerSpec | LayerSpec[] | false | null | undefined>, options: VoiceOptions = {}): VoiceSpec {
  const list = layers(...parts);
  if (list.length === 0) throw new Error('voice needs at least one layer');
  return {
    durationMs,
    layers: list,
    loop: options.loop,
    loopCrossfadeMs: options.loopCrossfadeMs,
    stereo: options.stereo,
    gain: options.gain,
    reverb: options.reverb,
    fadeInMs: options.fadeInMs,
    fadeOutMs: options.fadeOutMs,
    normalizePeak: options.normalizePeak,
  };
}
