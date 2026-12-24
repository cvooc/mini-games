import { describe, expect, it } from 'vitest';
import { centsToRatio, clamp, clamp01, dbToGain, expLerp, gainToDb, isFiniteNumber, lerp, midiToHz, raisedCosine, smoothstep, softClip } from '../../../cocos/time-survival/assets/scripts/audio/dsp/math';
import { Prng, deriveSeed, hash32 } from '../../../cocos/time-survival/assets/scripts/audio/dsp/prng';
import { applyEdgeFades, closeLoop, dcBlock, finalizePcm, framesForMs, peakAbs, rms } from '../../../cocos/time-survival/assets/scripts/audio/dsp/pcm';
import { applyReverb } from '../../../cocos/time-survival/assets/scripts/audio/dsp/reverb';
import { estimateVoiceBytes, estimateVoiceChannels, renderVoice, type VoiceSpec } from '../../../cocos/time-survival/assets/scripts/audio/dsp/synth';
import { PcmCache } from '../../../cocos/time-survival/assets/scripts/audio/cache';

const noiseSpec: VoiceSpec = {
  durationMs: 240,
  gain: -3,
  reverb: 0.12,
  layers: [
    { kind: 'noise', color: 'pink', amp: 0.7, filterHz: 520, filterEndHz: 1900, filterMode: 'bandpass', resonance: 1.5, attackMs: 4, decayMs: 40, sustain: 0.6, releaseMs: 40, grainHz: 28, grainMs: 5 },
    { kind: 'tone', wave: 'bell', freqHz: 523.25, amp: 0.3, attackMs: 2, decayMs: 80, sustain: 0.1, releaseMs: 50, delayMs: 30 },
  ],
};

describe('deterministic math + PRNG', () => {
  it('has stable hash / deriveSeed values and independent streams', () => {
    expect(hash32('a', 1, 'b')).toBe(hash32('a', 1, 'b'));
    expect(hash32('a', 1, 'b')).not.toBe(hash32('a', 2, 'b'));
    expect(deriveSeed(7, 'voice', 'x', 48000)).toBe(deriveSeed(7, 'voice', 'x', 48000));
    expect(deriveSeed(7, 'voice', 'x', 44100)).not.toBe(deriveSeed(7, 'voice', 'x', 48000));
    const a = new Prng(1234);
    const b = new Prng(1234);
    const c = new Prng(1235);
    const d = new Prng(99);
    let sawDifferent = false;
    for (let i = 0; i < 200; i += 1) {
      const va = a.next();
      const vb = b.next();
      const vc = c.next();
      expect(va).toBe(vb);
      expect(va).toBeGreaterThanOrEqual(0);
      expect(va).toBeLessThan(1);
      if (vc !== va) sawDifferent = true;
      const bi = d.bipolar();
      expect(bi).toBeGreaterThanOrEqual(-1);
      expect(bi).toBeLessThanOrEqual(1);
    }
    expect(sawDifferent).toBe(true);
    expect(c.range(5, 9)).toBeGreaterThanOrEqual(5);
    expect(c.range(5, 9)).toBeLessThanOrEqual(9);
  });

  it('keeps level helpers numerically sound', () => {
    expect(clamp(3, 0, 1)).toBe(1);
    expect(clamp01(-2)).toBe(0);
    expect(lerp(2, 4, 0.5)).toBe(3);
    expect(expLerp(100, 400, 0.5)).toBeCloseTo(200, 6);
    expect(dbToGain(0)).toBeCloseTo(1, 12);
    expect(dbToGain(-6)).toBeCloseTo(0.501187, 5);
    expect(gainToDb(dbToGain(-12))).toBeCloseTo(-12, 8);
    expect(raisedCosine(0)).toBe(0);
    expect(raisedCosine(1)).toBe(1);
    expect(smoothstep(0.5)).toBeCloseTo(0.5, 12);
    expect(midiToHz(69)).toBeCloseTo(440, 9);
    expect(centsToRatio(1200)).toBeCloseTo(2, 6);
    expect(isFiniteNumber(1)).toBe(true);
    expect(isFiniteNumber(Number.NaN)).toBe(false);
    expect(softClip(5, 0.86, 0.98)).toBeLessThanOrEqual(0.98);
    expect(softClip(-5, 0.86, 0.98)).toBeGreaterThanOrEqual(-0.98);
    expect(softClip(0.2, 0.86, 0.98)).toBeCloseTo(0.2, 12);
  });
});

describe('PCM finishing, bounds, fades and loops', () => {
  it('DC-blocks, sanitizes, normalizes, soft-limits and fades both ends', () => {
    const sr = 48000;
    const frames = sr;
    const input = new Float32Array(frames);
    for (let i = 0; i < frames; i += 1) input[i] = 0.4 + 0.6 * Math.sin((2 * Math.PI * 220 * i) / sr);
    input[100] = Number.NaN;
    input[200] = Number.POSITIVE_INFINITY;
    input[300] = -100;
    const out = finalizePcm([input], sr, { gainDb: -1 })[0];
    expect(out.length).toBe(frames);
    let finite = true;
    let sum = 0;
    let peak = 0;
    for (let i = 0; i < frames; i += 1) {
      if (!Number.isFinite(out[i])) finite = false;
      sum += out[i];
      peak = Math.max(peak, Math.abs(out[i]));
    }
    expect(finite).toBe(true);
    expect(peak).toBeLessThanOrEqual(0.98);
    expect(peak).toBeLessThanOrEqual(0.82 * dbToGain(-1) + 1e-6);
    expect(Math.abs(sum / frames)).toBeLessThan(0.02);
    expect(out[0]).toBe(0);
    expect(out[frames - 1]).toBe(0);
    // edge fade is monotonic-ish in the first 5 ms and significantly below mid level
    expect(Math.abs(out[10])).toBeLessThan(0.25);
  });

  it('hard ceiling holds even with positive gain and disabled normalization', () => {
    const frames = 600;
    const input = new Float32Array(frames);
    for (let i = 0; i < frames; i += 1) input[i] = Math.sin((2 * Math.PI * 40 * i) / 48000) * 3;
    const out = finalizePcm([input], 48000, { skipNormalize: true, gainDb: 12, ceiling: 0.9, knee: 0.8, fadeInMs: 3, fadeOutMs: 3 })[0];
    expect(peakAbs([out])).toBeLessThanOrEqual(0.9 + 1e-6);
    expect(out[0]).toBe(0);
    expect(out[frames - 1]).toBe(0);
    expect(peakAbs([out])).toBeGreaterThan(0.8);
  });

  it('closes loops to the exact nominal frame count with a continuous wrap', () => {
    const raw = new Float32Array(1000 + 100);
    for (let i = 0; i < raw.length; i += 1) raw[i] = Math.sin((2 * Math.PI * 5 * i) / 1000) * 0.8 + 0.2;
    const closed = closeLoop([raw], 100)[0];
    expect(closed.length).toBe(1000);
    expect(Math.abs(closed[0] - raw[1000])).toBeLessThan(0.05);
    expect(Math.abs(closed[999] - closed[0])).toBeLessThan(0.06);
    expect(Math.abs(closed[50] - raw[50])).toBeLessThan(0.25);
  });

  it('loop-rendered voices keep nominal length across sample rates and stay seamless/faded', () => {
    for (const sr of [22050, 44100, 48000]) {
      const spec: VoiceSpec = { durationMs: 180, loop: true, loopCrossfadeMs: 20, layers: noiseSpec.layers };
      const rendered = renderVoice(spec, { sampleRate: sr, seed: 99 });
      expect(rendered.length).toBe(1);
      expect(rendered[0].length).toBe(framesForMs(sr, 180));
      expect(rendered[0][0]).toBe(0);
      expect(rendered[0][rendered[0].length - 1]).toBe(0);
      expect(peakAbs(rendered)).toBeLessThanOrEqual(0.98);
      expect(rms(rendered)).toBeGreaterThan(0.01);
    }
  });
});

describe('synthesis determinism and shape', () => {
  it('renders identical PCM for identical seed/rate and differs across seeds', () => {
    const a = renderVoice(noiseSpec, { sampleRate: 44100, seed: 42 });
    const b = renderVoice(noiseSpec, { sampleRate: 44100, seed: 42 });
    const c = renderVoice(noiseSpec, { sampleRate: 44100, seed: 43 });
    expect(a).toEqual(b);
    expect(a.length).toBe(1);
    expect(a[0].length).toBe(framesForMs(44100, 240));
    let diff = 0;
    for (let i = 0; i < a[0].length; i += 13) diff += Math.abs(a[0][i] - c[0][i]);
    expect(diff).toBeGreaterThan(1);
    // stereo requested through a panned layer
    const stereoSpec: VoiceSpec = { ...noiseSpec, layers: [{ ...noiseSpec.layers[0], pan: 0.5 } as never] };
    expect(estimateVoiceChannels(stereoSpec)).toBe(2);
    const stereo = renderVoice(stereoSpec, { sampleRate: 48000, seed: 7 });
    expect(stereo.length).toBe(2);
    expect(estimateVoiceChannels(noiseSpec)).toBe(1);
  });

  it('keeps every cue under the 0.98 ceiling at all supported sample rates', () => {
    for (const sr of [22050, 44100, 48000]) {
      const rendered = renderVoice(noiseSpec, { sampleRate: sr, seed: 5 });
      expect(peakAbs(rendered)).toBeLessThanOrEqual(0.98 + 1e-7);
      expect(peakAbs(rendered)).toBeGreaterThan(0.05);
      expect(rendered[0][0]).toBe(0);
      expect(rendered[0][rendered[0].length - 1]).toBe(0);
      expect(estimateVoiceBytes(noiseSpec, sr)).toBeGreaterThan(0);
      expect(estimateVoiceBytes(noiseSpec, sr)).toBeLessThanOrEqual(2 * 1024 * 1024);
    }
  });

  it('rejects invalid sample rates explicitly', () => {
    expect(() => renderVoice(noiseSpec, { sampleRate: 100, seed: 1 })).toThrow(RangeError);
    expect(() => renderVoice(noiseSpec, { sampleRate: Number.NaN, seed: 1 })).toThrow(RangeError);
    expect(() => renderVoice({ ...noiseSpec, durationMs: 0 }, { sampleRate: 48000, seed: 1 })).toThrow(RangeError);
  });

  it('reverb is deterministic, length-preserving and finite', () => {
    const buf = new Float32Array(44100);
    for (let i = 0; i < buf.length; i += 1) buf[i] = Math.sin((2 * Math.PI * 440 * i) / 44100) * 0.4 * Math.exp(-i / 8000);
    const a = applyReverb([buf], 44100, { wet: 0.3, decaySec: 0.8, size: 1.2 });
    const b = applyReverb([buf], 44100, { wet: 0.3, decaySec: 0.8, size: 1.2 });
    expect(a).toEqual(b);
    expect(a[0].length).toBe(buf.length);
    for (const v of a[0]) expect(Number.isFinite(v)).toBe(true);
    expect(peakAbs(a)).toBeLessThan(2);
  });

  it('direct PCM utilities: edge fades zero both ends', () => {
    const buf = new Float32Array([1, 1, 1, 1, 1, 1, 1, 1, 1, 1]);
    applyEdgeFades([buf], 3, 3);
    expect(buf[0]).toBe(0);
    expect(buf[9]).toBe(0);
    const dc = new Float32Array(9600).fill(0.25);
    dcBlock([dc], 48000);
    expect(Math.abs(dc[9599])).toBeLessThan(0.01);
  });
});

describe('PCM LRU cache', () => {
  it('evicts least-recently-used entries and enforces byte limits', () => {
    const cache = new PcmCache(100, 80);
    const a = new Float32Array(10); // 40 B
    const b = new Float32Array(10);
    const c = new Float32Array(10);
    expect(cache.set('a', a)).toBe(true);
    expect(cache.set('b', b)).toBe(true);
    expect(cache.get('a')).toBe(a); // touch a -> b is now LRU
    expect(cache.set('c', c)).toBe(true);
    expect(cache.has('a')).toBe(true);
    expect(cache.has('c')).toBe(true);
    expect(cache.has('b')).toBe(false);
    const stats = cache.stats();
    expect(stats.entries).toBe(2);
    expect(stats.bytes).toBe(80);
    expect(stats.evictions).toBe(1);
    expect(stats.hits).toBe(1);
    expect(cache.set('huge', new Float32Array(21))).toBe(false);
    expect(cache.has('huge')).toBe(false);
    expect(cache.stats().rejected).toBeGreaterThanOrEqual(1);
    cache.clear();
    expect(cache.stats().entries).toBe(0);
    expect(cache.stats().bytes).toBe(0);
  });
});
