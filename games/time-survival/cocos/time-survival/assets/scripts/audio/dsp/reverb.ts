/**
 * Small Schroeder-style reverb (4 parallel feedback combs + 2 series allpasses
 * per channel). Pure float DSP, no WebAudio nodes, deterministic and allocation-bounded.
 */

import { clamp } from './math';
import type { Pcm } from './pcm';

const COMB_DELAY_MS = [29.7, 37.1, 41.1, 43.7];
const ALLPASS_DELAY_MS = [5.0, 1.7];
const STEREO_OFFSET_MS = 1.9;

export interface ReverbOptions {
  /** Wet mix 0..1; 0 bypasses the effect. */
  wet?: number;
  /** RT60-like decay in seconds. */
  decaySec?: number;
  /** Room size multiplier (0.3–3). */
  size?: number;
  /** Stereo spread between channel delay sets (ms). */
  spreadMs?: number;
}

export function applyReverb(channels: Pcm, sampleRate: number, options: ReverbOptions = {}): Pcm {
  const wet = clamp(options.wet ?? 0, 0, 1);
  if (wet <= 0) return channels.map((channel) => Float32Array.from(channel));
  const decaySec = clamp(options.decaySec ?? 0.6, 0.03, 16);
  const size = clamp(options.size ?? 1, 0.25, 3);
  const spread = clamp(options.spreadMs ?? STEREO_OFFSET_MS, 0, 8);

  return channels.map((input, channelIndex) => {
    const out = new Float32Array(input.length);
    const offsetMs = channelIndex * spread;
    const combBuffers: Float32Array[] = [];
    const combPositions: number[] = [];
    const combFeedback: number[] = [];
    for (let c = 0; c < COMB_DELAY_MS.length; c += 1) {
      const delaySamples = Math.max(1, Math.round((COMB_DELAY_MS[c] * size + offsetMs) * sampleRate / 1000));
      combBuffers.push(new Float32Array(delaySamples));
      combPositions.push(0);
      // keep feedback below 0.985 so the tail always dies out
      combFeedback.push(Math.min(0.985, Math.pow(10, (-3 * (delaySamples / sampleRate)) / decaySec)));
    }
    const apBuffers: Float32Array[] = [];
    const apPositions: number[] = [];
    const apGain = 0.62;
    for (let a = 0; a < ALLPASS_DELAY_MS.length; a += 1) {
      const delaySamples = Math.max(1, Math.round((ALLPASS_DELAY_MS[a] * (0.7 + size * 0.3) + offsetMs) * sampleRate / 1000));
      apBuffers.push(new Float32Array(delaySamples));
      apPositions.push(0);
    }

    for (let n = 0; n < input.length; n += 1) {
      const x = Number.isFinite(input[n]) ? input[n] : 0;
      let combSum = 0;
      for (let c = 0; c < combBuffers.length; c += 1) {
        const buffer = combBuffers[c];
        const pos = combPositions[c];
        const delayed = buffer[pos];
        buffer[pos] = x + delayed * combFeedback[c];
        combPositions[c] = (pos + 1) % buffer.length;
        combSum += delayed;
      }
      let y = combSum * 0.25;
      for (let a = 0; a < apBuffers.length; a += 1) {
        const buffer = apBuffers[a];
        const pos = apPositions[a];
        const buffered = buffer[pos];
        const allpassOut = buffered - y * apGain;
        buffer[pos] = y + buffered * apGain;
        apPositions[a] = (pos + 1) % buffer.length;
        y = allpassOut;
      }
      const mixed = x + y * wet;
      out[n] = Number.isFinite(mixed) ? mixed : 0;
    }
    return out;
  });
}
