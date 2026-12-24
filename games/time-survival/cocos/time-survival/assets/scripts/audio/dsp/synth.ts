/**
 * Deterministic procedural voice synthesizer (pure TypeScript -> PCM).
 * A VoiceSpec is a small stack of additive tone and filtered-noise layers with
 * ADSR envelopes, glides, vibrato, tremolo, grain gates and optional reverb.
 * The same spec, sample rate and seed always renders identical samples.
 */

import { TAU, centsToRatio, clamp, clamp01, expLerp } from './math';
import { Prng, deriveSeed } from './prng';
import {
  adsrLevel, allocatePcm, finalizePcm, framesForMs, pcmBytes, type AdsrShape, type Pcm,
} from './pcm';
import { applyReverb, type ReverbOptions } from './reverb';

export type WaveShape = 'sine' | 'triangle' | 'soft' | 'saw' | 'reed' | 'bell' | 'metal' | 'flute';

export interface ToneLayer extends AdsrShape {
  kind: 'tone';
  wave?: WaveShape;
  freqHz: number;
  freqEndHz?: number;
  amp?: number;
  vibratoHz?: number;
  vibratoCents?: number;
  vibDelayMs?: number;
  tremoloHz?: number;
  tremoloDepth?: number;
  detuneCents?: number;
  harmonics?: number;
  phaseOffset?: number;
  pan?: number;
  /** Optional start offset inside the voice in milliseconds (for staggered bursts/echoes). */
  delayMs?: number;
}

export type NoiseColor = 'white' | 'pink' | 'brown';
export type NoiseFilterMode = 'lowpass' | 'bandpass' | 'highpass';

export interface NoiseLayer extends AdsrShape {
  kind: 'noise';
  color?: NoiseColor;
  amp?: number;
  filterHz?: number;
  filterEndHz?: number;
  filterMode?: NoiseFilterMode;
  resonance?: number;
  ampLfoHz?: number;
  ampLfoDepth?: number;
  grainHz?: number;
  grainMs?: number;
  grainMin?: number;
  grainMax?: number;
  pan?: number;
  /** Optional start offset inside the voice in milliseconds. */
  delayMs?: number;
}

export type LayerSpec = ToneLayer | NoiseLayer;

export interface VoiceSpec {
  /** Nominal voice length in milliseconds (loop closure preserves this exact length). */
  durationMs: number;
  loop?: boolean;
  loopCrossfadeMs?: number;
  layers: LayerSpec[];
  /** Reverb wet amount (number) or full options. */
  reverb?: number | ReverbOptions;
  /** Output trim in dB (typically <= 0). */
  gain?: number;
  fadeInMs?: number;
  fadeOutMs?: number;
  /** Force two channels even without panned layers (music/ambience). */
  stereo?: boolean;
  normalizePeak?: number;
}

export interface RenderVoiceOptions {
  sampleRate: number;
  seed: number;
}

const BELL_RATIOS = [1, 2.01, 2.98, 4.13, 5.43, 6.79];
const BELL_AMPS = [1, 0.5, 0.33, 0.22, 0.14, 0.1];
const METAL_RATIOS = [1, 1.47, 2.09, 2.56, 3.27, 4.31];
const METAL_AMPS = [1, 0.6, 0.45, 0.3, 0.22, 0.15];
const SOFT_AMPS = [1, 0.32, 0.14, 0.06];

function toneSample(
  wave: WaveShape, phase: number, freq: number, sampleRate: number, harmonics: number, tSec: number,
): number {
  switch (wave) {
    case 'triangle':
      return (2 / Math.PI) * Math.asin(Math.sin(TAU * phase));
    case 'saw':
      return 2 * (phase - Math.floor(phase)) - 1;
    case 'soft': {
      let sum = 0;
      const limit = Math.min(harmonics, SOFT_AMPS.length);
      for (let h = 1; h <= limit; h += 1) {
        if (freq * h >= sampleRate * 0.45) break;
        sum += SOFT_AMPS[h - 1] * Math.sin(TAU * phase * h);
      }
      return sum;
    }
    case 'reed': {
      let sum = 0;
      for (let h = 1; h <= harmonics; h += 1) {
        if (freq * h >= sampleRate * 0.45) break;
        const amp = (h % 2 === 1 ? 1 : 0.34) / Math.pow(h, 1.15);
        sum += amp * Math.sin(TAU * phase * h + h * 0.17);
      }
      return sum * 0.78;
    }
    case 'flute': {
      let sum = 0;
      const amps = [1, 0.2, 0.07, 0.03];
      const limit = Math.min(harmonics, amps.length);
      for (let h = 1; h <= limit; h += 1) {
        if (freq * h >= sampleRate * 0.45) break;
        sum += amps[h - 1] * Math.sin(TAU * phase * h);
      }
      return sum;
    }
    case 'bell':
    case 'metal': {
      const ratios = wave === 'bell' ? BELL_RATIOS : METAL_RATIOS;
      const amps = wave === 'bell' ? BELL_AMPS : METAL_AMPS;
      let sum = 0;
      const limit = Math.min(harmonics, ratios.length);
      for (let k = 0; k < limit; k += 1) {
        const partialFreq = freq * ratios[k];
        if (partialFreq >= sampleRate * 0.45) break;
        const decay = Math.exp(-tSec * (1.7 + k * (wave === 'bell' ? 1.45 : 1.9)));
        sum += amps[k] * decay * Math.sin(TAU * phase * ratios[k] + k * 0.6);
      }
      return sum;
    }
    case 'sine':
    default:
      return Math.sin(TAU * phase);
  }
}

function renderToneLayer(layer: ToneLayer, frames: number, sampleRate: number, durSec: number): Float32Array {
  const out = new Float32Array(frames);
  const freqStart = Math.max(0.01, Number.isFinite(layer.freqHz) ? layer.freqHz : 0.01);
  const freqEnd = Number.isFinite(layer.freqEndHz) ? (layer.freqEndHz as number) : freqStart;
  const wave: WaveShape = layer.wave ?? 'sine';
  const harmonics = Math.max(1, Math.min(24, Math.floor(layer.harmonics ?? 8)));
  const amp = layer.amp ?? 1;
  const detune = centsToRatio(layer.detuneCents ?? 0);
  const vibratoHz = layer.vibratoHz ?? 0;
  const vibratoCents = layer.vibratoCents ?? 0;
  const vibDelay = Math.max(0, (layer.vibDelayMs ?? 0) / 1000);
  const tremoloHz = layer.tremoloHz ?? 0;
  const tremoloDepth = clamp01(layer.tremoloDepth ?? 0);
  let phase = layer.phaseOffset ?? 0;

  for (let i = 0; i < frames; i += 1) {
    const t = i / sampleRate;
    const u = durSec > 0 ? t / durSec : 0;
    let freq = expLerp(freqStart, freqEnd, clamp01(u));
    if (vibratoHz > 0 && vibratoCents !== 0 && t >= vibDelay) {
      freq *= centsToRatio(vibratoCents * Math.sin(TAU * vibratoHz * (t - vibDelay)));
    }
    freq *= detune;
    freq = clamp(freq, 0.01, sampleRate * 0.45);
    let sample = toneSample(wave, phase, freq, sampleRate, harmonics, t);
    if (tremoloHz > 0 && tremoloDepth > 0) {
      sample *= 1 - tremoloDepth * 0.5 * (1 - Math.cos(TAU * tremoloHz * t));
    }
    sample *= amp * adsrLevel(t, durSec, layer);
    out[i] = sample;
    phase += freq / sampleRate;
  }
  return out;
}

function renderNoiseLayer(layer: NoiseLayer, frames: number, sampleRate: number, durSec: number, seed: number, layerIndex: number): Float32Array {
  const out = new Float32Array(frames);
  const rng = new Prng(deriveSeed(seed, 'noise-layer', layerIndex));
  const amp = layer.amp ?? 1;
  const color: NoiseColor = layer.color ?? 'white';
  const hasFilter = layer.filterHz !== undefined && layer.filterHz > 0;
  const filterStart = layer.filterHz ?? sampleRate * 0.2;
  const filterEnd = layer.filterEndHz ?? filterStart;
  const filterMode: NoiseFilterMode = layer.filterMode ?? 'lowpass';
  const damping = clamp(1 / Math.max(0.3, layer.resonance ?? 1), 0.2, 4);
  let low = 0;
  let band = 0;
  let lastBrown = 0;
  let pink0 = 0;
  let pink1 = 0;
  let pink2 = 0;

  let grainEnv: Float32Array | null = null;
  const grainHz = layer.grainHz ?? 0;
  if (grainHz > 0) {
    grainEnv = new Float32Array(frames);
    const grainRng = new Prng(deriveSeed(seed, 'grain-layer', layerIndex));
    const grainSec = Math.max(0.0005, (layer.grainMs ?? 6) / 1000);
    const tauSamples = Math.max(1, grainSec * sampleRate);
    const grainSpan = Math.max(1, Math.round(tauSamples * 6));
    const count = Math.max(1, Math.round(grainHz * durSec));
    const grainMin = layer.grainMin ?? 0.35;
    const grainMax = layer.grainMax ?? 1;
    for (let g = 0; g < count; g += 1) {
      const startSec = ((g + grainRng.next() * 0.85) / count) * durSec;
      const start = Math.max(0, Math.min(frames - 1, Math.floor(startSec * sampleRate)));
      const gain = grainMin + (grainMax - grainMin) * grainRng.next();
      const end = Math.min(frames, start + grainSpan);
      for (let i = start; i < end; i += 1) {
        grainEnv[i] += gain * Math.exp(-(i - start) / tauSamples);
      }
    }
  }

  const ampLfoHz = layer.ampLfoHz ?? 0;
  const ampLfoDepth = clamp01(layer.ampLfoDepth ?? 0);

  for (let i = 0; i < frames; i += 1) {
    const t = i / sampleRate;
    const white = rng.bipolar();
    let sample: number;
    if (color === 'pink') {
      pink0 = 0.99765 * pink0 + white * 0.099046;
      pink1 = 0.963 * pink1 + white * 0.2965164;
      pink2 = 0.57 * pink2 + white * 1.0526913;
      sample = (pink0 + pink1 + pink2 + white * 0.1848) * 0.16;
    } else if (color === 'brown') {
      lastBrown = (lastBrown + 0.02 * white) / 1.02;
      sample = lastBrown * 3.4;
    } else {
      sample = white;
    }
    if (grainEnv) sample *= grainEnv[i];
    if (hasFilter) {
      const u = durSec > 0 ? clamp01(t / durSec) : 0;
      const fc = clamp(expLerp(filterStart, filterEnd, u), 20, sampleRate * 0.2);
      const f = 2 * Math.sin((Math.PI * fc) / sampleRate);
      low += f * band;
      const high = sample - low - damping * band;
      band += f * high;
      sample = filterMode === 'highpass' ? high : filterMode === 'bandpass' ? band : low;
    }
    if (ampLfoHz > 0 && ampLfoDepth > 0) {
      sample *= 1 - ampLfoDepth * 0.5 * (1 - Math.cos(TAU * ampLfoHz * t));
    }
    sample *= amp * adsrLevel(t, durSec, layer);
    out[i] = sample;
  }
  return out;
}

export function estimateVoiceChannels(spec: VoiceSpec): 1 | 2 {
  if (spec.stereo) return 2;
  for (const layer of spec.layers) {
    if (layer.pan !== undefined && layer.pan !== 0) return 2;
  }
  return 1;
}

/** Expected rendered bytes at a sample rate (used by the engine render-budget guard). */
export function estimateVoiceBytes(spec: VoiceSpec, sampleRate: number): number {
  const frames = framesForMs(sampleRate, spec.durationMs) + (spec.loop ? framesForMs(sampleRate, spec.loopCrossfadeMs ?? 25) : 0);
  return frames * 4 * estimateVoiceChannels(spec);
}

/** Render a VoiceSpec into finalized PCM channels. Throws only for an invalid sample rate. */
export function renderVoice(spec: VoiceSpec, options: RenderVoiceOptions): Pcm {
  const { sampleRate, seed } = options;
  if (!Number.isFinite(sampleRate) || sampleRate < 8000 || sampleRate > 192000) {
    throw new RangeError('sampleRate out of supported range 8000..192000');
  }
  if (!Number.isFinite(spec.durationMs) || spec.durationMs <= 0) {
    throw new RangeError('durationMs must be a positive finite number');
  }
  const nominalFrames = framesForMs(sampleRate, spec.durationMs);
  const frames = nominalFrames + (spec.loop ? framesForMs(sampleRate, spec.loopCrossfadeMs ?? 25) : 0);
  const durSec = frames / sampleRate;
  const channelCount = estimateVoiceChannels(spec);
  const mix = allocatePcm(frames, channelCount);

  spec.layers.forEach((layer, layerIndex) => {
    const delayFrames = Math.min(frames - 1, Math.max(0, Math.round(((layer.delayMs ?? 0) / 1000) * sampleRate)));
    const localFrames = frames - delayFrames;
    const localDur = localFrames / sampleRate;
    const mono = layer.kind === 'tone'
      ? renderToneLayer(layer, localFrames, sampleRate, localDur)
      : renderNoiseLayer(layer, localFrames, sampleRate, localDur, seed, layerIndex);
    const pan = clamp(layer.pan ?? 0, -1, 1);
    if (channelCount === 1) {
      const target = mix[0];
      for (let i = 0; i < localFrames; i += 1) target[delayFrames + i] += mono[i];
    } else {
      const leftGain = pan === 0 ? 0.7071067811865476 : Math.cos(((pan + 1) * Math.PI) / 4);
      const rightGain = pan === 0 ? 0.7071067811865476 : Math.sin(((pan + 1) * Math.PI) / 4);
      const left = mix[0];
      const right = mix[1];
      for (let i = 0; i < localFrames; i += 1) {
        const s = mono[i];
        left[delayFrames + i] += s * leftGain;
        right[delayFrames + i] += s * rightGain;
      }
    }
  });

  let channels = mix;
  if (spec.reverb !== undefined) {
    const reverbOptions: ReverbOptions = typeof spec.reverb === 'number' ? { wet: spec.reverb } : spec.reverb;
    channels = applyReverb(channels, sampleRate, reverbOptions);
  }

  return finalizePcm(channels, sampleRate, {
    gainDb: clamp(spec.gain ?? 0, -36, 6),
    fadeInMs: spec.fadeInMs,
    fadeOutMs: spec.fadeOutMs,
    normalizePeak: spec.normalizePeak,
    loop: spec.loop === true,
    loopCrossfadeMs: spec.loopCrossfadeMs ?? 25,
  });
}

/** Byte estimate for diagnostics/tests without rendering. */
export function estimateSpecBytes(spec: VoiceSpec, sampleRate: number): number {
  return estimateVoiceBytes(spec, sampleRate);
}

export { pcmBytes };
