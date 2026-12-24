/**
 * PCM utilities: allocation, deterministic finishing (DC block, normalization,
 * soft ceiling, edge fades, seamless loop closure) and sample-accurate mixing.
 * Pcm is channel-major: every channel array has the same frame count.
 */

import { clamp01, dbToGain, raisedCosine, softClip, smoothstep } from './math';

export type Pcm = Float32Array[];

export const DEFAULT_FADE_IN_MS = 5;
export const DEFAULT_FADE_OUT_MS = 5;
export const DEFAULT_CEILING = 0.98;
export const DEFAULT_KNEE = 0.86;
export const DEFAULT_NORMALIZE_PEAK = 0.82;

export function framesForMs(sampleRate: number, durationMs: number): number {
  return Math.max(1, Math.round((sampleRate * durationMs) / 1000));
}

export function allocatePcm(frames: number, channels: 1 | 2 = 1): Pcm {
  const count = Math.max(1, Math.floor(frames));
  const out: Pcm = [];
  for (let ch = 0; ch < channels; ch += 1) out.push(new Float32Array(count));
  return out;
}

export function pcmBytes(channels: readonly Float32Array[]): number {
  let bytes = 0;
  for (const channel of channels) bytes += channel.byteLength;
  return bytes;
}

export function peakAbs(channels: readonly Float32Array[]): number {
  let peak = 0;
  for (const channel of channels) {
    for (let i = 0; i < channel.length; i += 1) {
      const v = Math.abs(channel[i]);
      if (v > peak) peak = v;
    }
  }
  return peak;
}

export function rms(channels: readonly Float32Array[]): number {
  let sum = 0;
  let count = 0;
  for (const channel of channels) {
    for (let i = 0; i < channel.length; i += 1) {
      const v = channel[i];
      sum += v * v;
    }
    count += channel.length;
  }
  return count > 0 ? Math.sqrt(sum / count) : 0;
}

/** Replace non-finite samples with zero (defensive; synthesis should not emit them). */
export function sanitizePcm(channels: Pcm): void {
  for (const channel of channels) {
    for (let i = 0; i < channel.length; i += 1) {
      if (!Number.isFinite(channel[i])) channel[i] = 0;
    }
  }
}

/** Add source into target starting at frameOffset. Out-of-range parts are clipped. */
export function mixInto(
  target: readonly Float32Array[],
  source: readonly Float32Array[],
  frameOffset: number,
  gain = 1,
): void {
  const channelCount = Math.min(target.length, source.length);
  for (let ch = 0; ch < channelCount; ch += 1) {
    const dst = target[ch];
    const src = source[ch];
    const start = Math.max(0, Math.floor(frameOffset));
    const end = Math.min(dst.length, start + src.length);
    for (let i = start; i < end; i += 1) dst[i] += src[i - start] * gain;
  }
}

/** Mandatory short edge fades; also guarantees first and last sample are exactly zero. */
export function applyEdgeFades(channels: Pcm, fadeInFrames: number, fadeOutFrames: number): void {
  for (const channel of channels) {
    const frames = channel.length;
    const inFrames = Math.min(Math.max(0, Math.floor(fadeInFrames)), frames);
    const outFrames = Math.min(Math.max(0, Math.floor(fadeOutFrames)), frames);
    for (let i = 0; i < inFrames; i += 1) {
      channel[i] *= raisedCosine((i + 0.5) / Math.max(1, inFrames));
    }
    for (let i = 0; i < outFrames; i += 1) {
      channel[frames - 1 - i] *= raisedCosine((i + 0.5) / Math.max(1, outFrames));
    }
    channel[0] = 0;
    channel[frames - 1] = 0;
  }
}

/** One-pole DC blocker. Cutoff ~12 Hz keeps bass while removing offset. */
export function dcBlock(channels: Pcm, sampleRate: number): void {
  const r = Math.exp((-2 * Math.PI * 12) / sampleRate);
  for (const channel of channels) {
    let previousInput = 0;
    let previousOutput = 0;
    for (let i = 0; i < channel.length; i += 1) {
      const x = channel[i];
      const y = x - previousInput + r * previousOutput;
      previousInput = x;
      previousOutput = y;
      channel[i] = y;
    }
  }
}

/**
 * Close a loop by crossfading the extra rendered tail into the head.
 * Input has frames + crossfadeFrames samples; output has frames samples.
 */
export function closeLoop(channels: Pcm, crossfadeFrames: number): Pcm {
  const closed: Pcm = [];
  for (const raw of channels) {
    const frames = raw.length;
    if (crossfadeFrames <= 0 || crossfadeFrames >= frames) {
      closed.push(raw);
      continue;
    }
    const outFrames = frames - crossfadeFrames;
    const out = new Float32Array(outFrames);
    out.set(raw.subarray(0, outFrames));
    // Blend the extra tail (raw[outFrames + i]) into the head (raw[i]) with a
    // raised-cosine fade, so wrap-around raw[outFrames - 1] -> out[0] is
    // continuous: out[0] starts at the tail continuation raw[outFrames].
    for (let i = 0; i < crossfadeFrames; i += 1) {
      const t = (i + 0.5) / crossfadeFrames;
      const blend = 0.5 - 0.5 * Math.cos(Math.PI * t);
      const tail = raw[outFrames + i];
      out[i] = raw[i] * blend + tail * (1 - blend);
    }
    closed.push(out);
  }
  return closed;
}

export interface FinalizeOptions {
  gainDb?: number;
  fadeInMs?: number;
  fadeOutMs?: number;
  normalizePeak?: number;
  loop?: boolean;
  loopCrossfadeMs?: number;
  ceiling?: number;
  knee?: number;
  /** Disable normalization for callers that already control level (used only in tests). */
  skipNormalize?: boolean;
}

/**
 * Complete signal chain: sanitize -> DC block -> optional loop closure ->
 * deterministic peak normalization -> recipe gain -> soft ceiling -> ≥5 ms fades.
 * Output is always finite, bounded by the ceiling (0.98 by default) and silent at both ends.
 */
export function finalizePcm(input: Pcm, sampleRate: number, options: FinalizeOptions = {}): Pcm {
  const ceiling = options.ceiling ?? DEFAULT_CEILING;
  const knee = Math.min(options.knee ?? DEFAULT_KNEE, ceiling);
  let channels: Pcm = input.map((channel) => Float32Array.from(channel));

  sanitizePcm(channels);
  dcBlock(channels, sampleRate);

  if (options.loop) {
    const crossfadeFrames = framesForMs(sampleRate, options.loopCrossfadeMs ?? 25);
    channels = closeLoop(channels, crossfadeFrames);
  }

  if (!options.skipNormalize) {
    const target = options.normalizePeak ?? DEFAULT_NORMALIZE_PEAK;
    const peak = peakAbs(channels);
    if (peak > 1e-7) {
      const scale = target / peak;
      for (const channel of channels) {
        for (let i = 0; i < channel.length; i += 1) channel[i] *= scale;
      }
    }
  }

  const gain = dbToGain(options.gainDb ?? 0);
  for (const channel of channels) {
    for (let i = 0; i < channel.length; i += 1) {
      channel[i] = softClip(channel[i], knee, ceiling) * gain;
    }
  }
  // gain is normally <= 0 dB; if a recipe boosts, re-apply the ceiling once.
  for (const channel of channels) {
    for (let i = 0; i < channel.length; i += 1) {
      channel[i] = softClip(channel[i], knee, ceiling);
    }
  }

  const fadeIn = framesForMs(sampleRate, options.fadeInMs ?? DEFAULT_FADE_IN_MS);
  const fadeOut = framesForMs(sampleRate, options.fadeOutMs ?? DEFAULT_FADE_OUT_MS);
  applyEdgeFades(channels, fadeIn, fadeOut);
  return channels;
}

export interface AdsrShape {
  attackMs?: number;
  decayMs?: number;
  sustain?: number;
  releaseMs?: number;
}

/**
 * ADSR envelope evaluated at absolute seconds within a voice of total duration durSec.
 * Release always lands exactly at durSec; long attacks/decays are allowed to overlap it.
 */
export function adsrLevel(tSec: number, durSec: number, shape: AdsrShape): number {
  if (tSec <= 0) return 0;
  if (tSec >= durSec || durSec <= 0) return 0;
  const a = Math.max(0, (shape.attackMs ?? 4) / 1000);
  const d = Math.max(0, (shape.decayMs ?? 40) / 1000);
  const s = clamp01(shape.sustain ?? 0.6);
  const r = Math.max(0.0005, (shape.releaseMs ?? Math.min(60, Math.max(5, durSec * 100)) / 1000));
  const relStart = Math.max(a, durSec - r);

  let level: number;
  if (tSec < a) level = smoothstep(tSec / a);
  else if (tSec < a + d && d > 0) level = s + (1 - s) * (1 - smoothstep((tSec - a) / d));
  else level = s;

  if (tSec >= relStart) {
    const preRelease = relStart > a && d > 0 && relStart < a + d
      ? s + (1 - s) * (1 - smoothstep((relStart - a) / d))
      : relStart <= a ? smoothstep(relStart / Math.max(1e-9, a)) : s;
    const releaseT = (tSec - relStart) / Math.max(1e-6, durSec - relStart);
    level = preRelease * (1 - raisedCosine(releaseT));
  }
  return clamp01(level);
}
