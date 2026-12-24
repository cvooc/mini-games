/**
 * Procedural ambience beds (doc 12 §4.1/§6, doc 19 §6).
 * One continuous mono loop per map coordinate, each assembled from 2–4 internal
 * layers (steady base + sparse garnish + optional low bed). Sparse events use
 * seeded positions; modulation cycles are integer multiples of the loop so the
 * bed closes seamlessly through the loop crossfade. No audio files involved.
 */

import { clamp, expLerp, TAU } from '../dsp/math';
import { Prng, deriveSeed } from '../dsp/prng';
import { finalizePcm, framesForMs, type Pcm } from '../dsp/pcm';
import { RENDER_BYTE_LIMIT } from '../limits';

export const AMBIENCE_BED_IDS = ['MAIN', 'M01', 'M02', 'M03'] as const;
export type AmbienceBedId = (typeof AMBIENCE_BED_IDS)[number];

export function isAmbienceBedId(value: string): value is AmbienceBedId {
  return (AMBIENCE_BED_IDS as readonly string[]).includes(value);
}

export interface AmbienceLoop {
  bedId: AmbienceBedId;
  sampleRate: number;
  /** Mono PCM, finalized and loop-closed; length equals nominal duration. */
  pcm: Float32Array;
  durationSec: number;
  loop: true;
  layers: readonly string[];
}

interface BedDesign {
  layers: readonly string[];
  crossfadeMs: number;
}

const BED_DESIGNS: Record<AmbienceBedId, BedDesign> = {
  MAIN: { layers: ['rain-hush', 'lamp-wick-pops', 'eave-chimes', 'low-air'], crossfadeMs: 260 },
  M01: { layers: ['tile-rain-wash', 'wet-drips', 'far-geng-drum', 'paper-curtain-rustle'], crossfadeMs: 220 },
  M02: { layers: ['leaf-wind', 'banner-flaps', 'dry-grass-and-ghostfire-hum', 'night-bird'], crossfadeMs: 300 },
  M03: { layers: ['hollow-tower-wind', 'corridor-creaks', 'high-drips', 'low-groan-and-lamp-pop'], crossfadeMs: 320 },
};

const TARGET_LOOP_SEC = 4.7;

export function renderAmbienceLoop(bedId: AmbienceBedId, sampleRate: number, seed: number): AmbienceLoop {
  const design = BED_DESIGNS[bedId];
  if (!design) throw new RangeError(`unknown ambience bed: ${String(bedId)}`);
  if (!Number.isFinite(sampleRate) || sampleRate < 8000 || sampleRate > 200000) throw new RangeError('invalid sample rate');
  const maxFrames = Math.floor(RENDER_BYTE_LIMIT / 4);
  const crossFrames = framesForMs(sampleRate, design.crossfadeMs);
  const nominalFrames = Math.max(Math.floor(0.5 * sampleRate), Math.min(Math.floor(TARGET_LOOP_SEC * sampleRate), maxFrames - crossFrames - 8));
  const totalFrames = nominalFrames + crossFrames;
  const loopSec = nominalFrames / sampleRate;
  const rawFrames = totalFrames;
  const buffer = new Float32Array(rawFrames);
  const rng = new Prng(deriveSeed(seed, 'ambience', bedId, nominalFrames));

  switch (bedId) {
    case 'MAIN': buildMain(buffer, sampleRate, loopSec, rng); break;
    case 'M01': buildM01(buffer, sampleRate, loopSec, rng); break;
    case 'M02': buildM02(buffer, sampleRate, loopSec, rng); break;
    case 'M03': buildM03(buffer, sampleRate, loopSec, rng); break;
    default: break;
  }

  const wet: Pcm = [buffer];
  const pcm = finalizePcm(wet, sampleRate, {
    loop: true, loopCrossfadeMs: design.crossfadeMs,
    normalizePeak: 0.5, gainDb: -7, ceiling: 0.9, fadeInMs: 10, fadeOutMs: 14,
  })[0];
  return { bedId, sampleRate, pcm, durationSec: pcm.length / sampleRate, loop: true, layers: design.layers };
}

// ---------------------------------------------------------------------------
// Bed builders (seeded, no hard-coded map/gameplay branching in the engine)
// ---------------------------------------------------------------------------

function buildMain(buf: Float32Array, sr: number, loopSec: number, rng: Prng): void {
  // 1) restrained rain hush + soft low air
  noiseBed(buf, sr, rng, { amp: 0.34, color: 'pink', mode: 'lowpass', hz: 1350, resonance: 0.9, cycles: [1, 3], depth: 0.2 });
  noiseBed(buf, sr, rng, { amp: 0.07, color: 'white', mode: 'bandpass', hz: 5200, resonance: 1.0, cycles: [2, 5], depth: 0.22 });
  noiseBed(buf, sr, rng, { amp: 0.12, color: 'brown', mode: 'lowpass', hz: 190, resonance: 0.8, cycles: [1], depth: 0.15 });
  // 2) sparse lamp-wick pops and tiny sizzle
  const pops = 5 + Math.floor(rng.next() * 3);
  for (let i = 0; i < pops; i += 1) {
    const t = ((i + 0.15 + rng.next() * 0.7) / pops) * loopSec;
    addPop(buf, sr, t, 1500 + rng.next() * 1600, 0.085 + rng.next() * 0.055, 0.012 + rng.next() * 0.02, rng);
  }
  for (let i = 0; i < 2; i += 1) {
    const t = (0.2 + rng.next() * 0.55) * loopSec;
    sizzle(buf, sr, t, 0.05 + rng.next() * 0.025, 0.07 + rng.next() * 0.05, rng);
  }
  // 3) eave wind chimes, sparse and quiet
  const chimeCount = 2 + Math.floor(rng.next() * 2);
  const chimePitches = [1568, 1760, 2093, 2349, 2637];
  for (let i = 0; i < chimeCount; i += 1) {
    const t = (0.08 + ((i + rng.next() * 0.65) / chimeCount) * 0.9) * loopSec;
    addChime(buf, sr, t, chimePitches[Math.floor(rng.next() * chimePitches.length)], 0.075 + rng.next() * 0.03, 0.8 + rng.next() * 0.4);
  }
}

function buildM01(buf: Float32Array, sr: number, loopSec: number, rng: Prng): void {
  // 1) rain on tiles: bright band-limit drizzle over a low wash
  noiseBed(buf, sr, rng, { amp: 0.26, color: 'white', mode: 'bandpass', hz: 3300, resonance: 1.05, cycles: [1, 4], depth: 0.18 });
  noiseBed(buf, sr, rng, { amp: 0.16, color: 'pink', mode: 'lowpass', hz: 760, resonance: 0.85, cycles: [2, 3], depth: 0.15 });
  // 2) wet drips from eaves and gutters
  const drips = 9 + Math.floor(rng.next() * 4);
  for (let i = 0; i < drips; i += 1) {
    const t = ((i + rng.next() * 0.8) / drips) * loopSec;
    addDrip(buf, sr, t, 720 + rng.next() * 620, 0.11 + rng.next() * 0.07, 0.05 + rng.next() * 0.05, rng);
  }
  // 3) distant geng drum, sparse (1–2 soft beats), never a heavy bell
  const drumCount = 1 + (rng.next() < 0.55 ? 1 : 0);
  for (let i = 0; i < drumCount; i += 1) {
    const t = (0.12 + i * 0.48 + rng.next() * 0.15) * loopSec;
    addDrum(buf, sr, t, 78 + rng.next() * 10, 0.2, 0.32, 0.035);
  }
  // 4) old wooden sign / paper curtain rustle and short creak
  for (let i = 0; i < 4; i += 1) {
    const t = (0.1 + rng.next() * 0.8) * loopSec;
    addFlap(buf, sr, t, 520 + rng.next() * 500, 0.075 + rng.next() * 0.045, 0.07 + rng.next() * 0.08, rng);
  }
  addCreak(buf, sr, 0.34 * loopSec, 190, 250, 0.3, 0.12);
  addCreak(buf, sr, 0.72 * loopSec, 150, 132, 0.24, 0.085);
}

function buildM02(buf: Float32Array, sr: number, loopSec: number, rng: Prng): void {
  // 1) long wind through locust leaves, broad and open
  noiseBed(buf, sr, rng, { amp: 0.3, color: 'pink', mode: 'bandpass', hz: 640, hzEnd: 880, resonance: 1.35, cycles: [1, 2], depth: 0.32 });
  noiseBed(buf, sr, rng, { amp: 0.11, color: 'white', mode: 'bandpass', hz: 2500, resonance: 1.2, cycles: [1, 3], depth: 0.34 });
  // 2) paper banners flapping in wind
  const flaps = 6 + Math.floor(rng.next() * 3);
  for (let i = 0; i < flaps; i += 1) {
    const t = ((i + 0.1 + rng.next() * 0.75) / flaps) * loopSec;
    addFlap(buf, sr, t, 620 + rng.next() * 520, 0.12 + rng.next() * 0.08, 0.07 + rng.next() * 0.07, rng);
  }
  // 3) dry grass hiss + soft ghostfire low hum
  noiseBed(buf, sr, rng, { amp: 0.085, color: 'white', mode: 'bandpass', hz: 5200, resonance: 1.15, cycles: [3, 7], depth: 0.3 });
  noiseBed(buf, sr, rng, { amp: 0.13, color: 'brown', mode: 'lowpass', hz: 240, resonance: 0.9, cycles: [1], depth: 0.2 });
  addGroan(buf, sr, 0.42 * loopSec, 92, 86, 0.16, 1.4, 0.09);
  // 4) occasional night bird (quiet; not tied to any frame animation)
  addBirdCall(buf, sr, 0.24 * loopSec, rng, 0.055, 3);
  addBirdCall(buf, sr, 0.73 * loopSec, rng, 0.045, 2);
  // sparse dry grass ticks
  for (let i = 0; i < 7; i += 1) {
    const t = rng.next() * loopSec;
    addPop(buf, sr, t, 2400 + rng.next() * 2200, 0.03 + rng.next() * 0.02, 0.008 + rng.next() * 0.01, rng);
  }
}

function buildM03(buf: Float32Array, sr: number, loopSec: number, rng: Prng): void {
  // 1) hollow tower wind with long resonant cavity colour
  noiseBed(buf, sr, rng, { amp: 0.26, color: 'pink', mode: 'bandpass', hz: 430, hzEnd: 520, resonance: 2.1, cycles: [1, 2], depth: 0.28 });
  noiseBed(buf, sr, rng, { amp: 0.16, color: 'brown', mode: 'lowpass', hz: 210, resonance: 1.0, cycles: [1, 3], depth: 0.2 });
  // 2) wooden corridor creaks and one distant knock
  addCreak(buf, sr, 0.14 * loopSec, 168, 214, 0.36, 0.13);
  addCreak(buf, sr, 0.56 * loopSec, 124, 104, 0.42, 0.11);
  addPop(buf, sr, 0.83 * loopSec, 520, 0.075, 0.03, rng);
  // 3) high drips from the bell chamber
  const drips = 7 + Math.floor(rng.next() * 3);
  for (let i = 0; i < drips; i += 1) {
    const t = ((i + rng.next() * 0.85) / drips) * loopSec;
    addDrip(buf, sr, t, 1250 + rng.next() * 950, 0.085 + rng.next() * 0.06, 0.045 + rng.next() * 0.04, rng);
  }
  // 4) soft low groan + tiny old-lamp pop (no continuous big bronze bell)
  addGroan(buf, sr, 0.36 * loopSec, 112, 96, 0.22, 1.9, 0.1);
  addPop(buf, sr, 0.08 * loopSec, 1700, 0.075, 0.018, rng);
  addPop(buf, sr, 0.91 * loopSec, 2100, 0.06, 0.014, rng);
}

// ---------------------------------------------------------------------------
// Noise beds (colored noise -> modulated state-variable filter)
// ---------------------------------------------------------------------------

interface NoiseBedOptions {
  amp: number;
  color: 'white' | 'pink' | 'brown';
  mode: 'lowpass' | 'bandpass' | 'highpass';
  hz: number;
  hzEnd?: number;
  resonance: number;
  /** Integer modulation cycles across the loop for slow movement. */
  cycles: readonly number[];
  depth: number;
}

function noiseBed(buf: Float32Array, sr: number, rng: Prng, o: NoiseBedOptions): void {
  const total = buf.length;
  const loopSec = total / sr;
  const phases = o.cycles.map(() => rng.range(0, TAU));
  const norm = 1 / Math.max(1, o.cycles.length);
  const q = 1 / Math.max(0.4, o.resonance);
  let pink0 = 0, pink1 = 0, pink2 = 0, brown = 0;
  let low = 0, band = 0;
  for (let i = 0; i < total; i += 1) {
    const t = i / sr;
    const white = rng.bipolar();
    let colored: number;
    if (o.color === 'white') colored = white * 0.6;
    else if (o.color === 'pink') {
      pink0 = 0.99765 * pink0 + white * 0.099046;
      pink1 = 0.963 * pink1 + white * 0.2965164;
      pink2 = 0.57 * pink2 + white * 1.0526913;
      colored = (pink0 + pink1 + pink2 + white * 0.1848) * 0.22;
    } else {
      brown = (brown + 0.02 * white) / 1.02;
      colored = brown * 3.5;
    }
    let mod = 0;
    for (let k = 0; k < o.cycles.length; k += 1) mod += Math.sin(TAU * o.cycles[k] * (t / loopSec) + phases[k]);
    mod *= norm;
    const base = o.hzEnd === undefined ? o.hz : expLerp(o.hz, o.hzEnd, i / total);
    const fc = clamp(base * (1 + mod * o.depth), 30, sr * 0.14);
    const f = 2 * Math.sin((Math.PI * fc) / sr);
    low += f * band;
    const high = colored - low - q * band;
    band += f * high;
    const out = o.mode === 'lowpass' ? low : o.mode === 'bandpass' ? band : high;
    buf[i] += out * o.amp * (1 + mod * 0.08);
  }
}

// ---------------------------------------------------------------------------
// Sparse event grains (all bounded in time and amplitude)
// ---------------------------------------------------------------------------

function addPop(buf: Float32Array, sr: number, tSec: number, freqHz: number, amp: number, durSec: number, rng: Prng): void {
  const start = Math.floor(tSec * sr);
  const count = Math.min(buf.length - start, Math.floor((durSec + 0.012) * sr));
  if (count <= 0) return;
  const attack = Math.max(1, Math.floor(0.0015 * sr));
  for (let i = 0; i < count; i += 1) {
    const t = i / sr;
    const attackEnv = i < attack ? i / attack : 1;
    const decayEnv = Math.exp(-t / Math.max(0.003, durSec * 0.42));
    const body = Math.sin(TAU * freqHz * t * (1 - 0.15 * t / Math.max(0.01, durSec))) + 0.35 * Math.sin(TAU * freqHz * 2.7 * t);
    const grit = rng.bipolar() * 0.45;
    buf[start + i] += (body + grit) * attackEnv * decayEnv * amp;
  }
}

function sizzle(buf: Float32Array, sr: number, tSec: number, amp: number, durSec: number, rng: Prng): void {
  const start = Math.floor(tSec * sr);
  const count = Math.min(buf.length - start, Math.floor(durSec * sr));
  if (count <= 0) return;
  let lp = 0;
  for (let i = 0; i < count; i += 1) {
    const t = i / sr;
    const env = Math.pow(Math.sin(Math.PI * i / count), 1.4) * Math.exp(-t * 6);
    const white = rng.bipolar();
    lp += 0.45 * (white - lp);
    const hiss = white - lp;
    buf[start + i] += hiss * env * amp * (0.6 + 0.4 * Math.sin(TAU * 38 * t));
  }
}

function addDrip(buf: Float32Array, sr: number, tSec: number, freqHz: number, amp: number, durSec: number, rng: Prng): void {
  const start = Math.floor(tSec * sr);
  const count = Math.min(buf.length - start, Math.floor((durSec + 0.03) * sr));
  if (count <= 0) return;
  const rise = 1.12 + rng.next() * 0.3;
  const attack = Math.max(1, Math.floor(0.002 * sr));
  let phase = 0;
  for (let i = 0; i < count; i += 1) {
    const t = i / sr;
    const bend = 1 + (rise - 1) * Math.min(1, t / 0.028);
    phase += (TAU * freqHz * bend) / sr;
    const env = (i < attack ? i / attack : 1) * Math.exp(-t / Math.max(0.012, durSec * 0.36));
    buf[start + i] += (Math.sin(phase) + 0.28 * Math.sin(2.01 * phase)) * env * amp;
  }
  // tiny splash noise
  const splash = Math.min(buf.length - start, Math.floor(0.03 * sr));
  for (let i = 0; i < splash; i += 1) {
    buf[start + i] += rng.bipolar() * Math.exp(-i / (0.008 * sr)) * amp * 0.22;
  }
}

function addChime(buf: Float32Array, sr: number, tSec: number, freqHz: number, amp: number, decaySec: number): void {
  const start = Math.floor(tSec * sr);
  const count = Math.min(buf.length - start, Math.floor((decaySec * 2.6 + 0.05) * sr));
  if (count <= 0) return;
  const ratios = [1, 2.01, 2.76, 4.07];
  const amps = [1, 0.42, 0.26, 0.12];
  const attack = Math.max(1, Math.floor(0.002 * sr));
  for (let i = 0; i < count; i += 1) {
    const t = i / sr;
    const env = (i < attack ? i / attack : 1) * Math.exp(-t / Math.max(0.05, decaySec * 0.4));
    let s = 0;
    for (let k = 0; k < ratios.length; k += 1) s += amps[k] * Math.sin(TAU * freqHz * ratios[k] * t) * Math.exp(-t * k * 0.9);
    buf[start + i] += s * env * amp;
  }
}

function addCreak(buf: Float32Array, sr: number, tSec: number, f0: number, f1: number, durSec: number, amp: number): void {
  const start = Math.floor(tSec * sr);
  const count = Math.min(buf.length - start, Math.floor(durSec * sr));
  if (count <= 0) return;
  let phase = 0;
  for (let i = 0; i < count; i += 1) {
    const u = i / count;
    const env = Math.pow(Math.sin(Math.PI * u), 1.5);
    // stick-slip wobble
    const wobble = 1 + 0.035 * Math.sin(TAU * 21 * (i / sr)) + 0.02 * Math.sin(TAU * 37 * (i / sr));
    const freq = expLerp(f0, f1, u) * wobble;
    phase += (TAU * freq) / sr;
    const tone = Math.sin(phase) + 0.34 * Math.sin(2 * phase + 0.4) + 0.16 * Math.sin(3 * phase);
    buf[start + i] += tone * env * amp;
  }
}

function addDrum(buf: Float32Array, sr: number, tSec: number, freqHz: number, amp: number, durSec: number, noiseAmp: number): void {
  const start = Math.floor(tSec * sr);
  const count = Math.min(buf.length - start, Math.floor(durSec * 2.4 * sr));
  if (count <= 0) return;
  let phase = 0;
  let lp = 0;
  for (let i = 0; i < count; i += 1) {
    const t = i / sr;
    const bend = 1 + 0.4 * Math.exp(-t * 26);
    phase += (TAU * freqHz * bend) / sr;
    const env = Math.min(1, t / 0.006) * Math.exp(-t / (durSec * 0.38));
    const noise = (i % 2 === 0 ? 1 : -1) * 0.4 + Math.sin(TAU * 173 * t) * 0.6;
    lp += 0.16 * (noise - lp);
    buf[start + i] += (Math.sin(phase) * 0.9 + lp * noiseAmp) * env * amp;
  }
}

function addFlap(buf: Float32Array, sr: number, tSec: number, freqHz: number, amp: number, durSec: number, rng: Prng): void {
  const start = Math.floor(tSec * sr);
  const count = Math.min(buf.length - start, Math.floor(durSec * sr));
  if (count <= 0) return;
  let low = 0, band = 0;
  const f = 2 * Math.sin((Math.PI * clamp(freqHz, 80, sr * 0.14)) / sr);
  const q = 0.8;
  for (let i = 0; i < count; i += 1) {
    const u = i / count;
    const env = Math.pow(Math.sin(Math.PI * u), 1.2) * Math.exp(-u * 1.4);
    low += f * band;
    const high = rng.bipolar() * 0.7 - low - q * band;
    band += f * high;
    buf[start + i] += band * env * amp;
  }
}

function addBirdCall(buf: Float32Array, sr: number, tSec: number, rng: Prng, amp: number, chirps: number): void {
  for (let c = 0; c < chirps; c += 1) {
    const start = Math.floor((tSec + c * (0.095 + rng.next() * 0.04)) * sr);
    const dur = 0.055 + rng.next() * 0.025;
    const count = Math.min(buf.length - start, Math.floor(dur * sr));
    if (count <= 0) continue;
    const base = 1950 + rng.next() * 380;
    const up = rng.next() < 0.5 ? 1 : -1;
    let phase = 0;
    for (let i = 0; i < count; i += 1) {
      const u = i / count;
      const env = Math.pow(Math.sin(Math.PI * u), 1.6);
      const freq = base * (1 + up * 0.32 * u + 0.08 * Math.sin(TAU * 34 * (i / sr)));
      phase += (TAU * freq) / sr;
      buf[start + i] += Math.sin(phase) * env * amp;
    }
  }
}

function addGroan(buf: Float32Array, sr: number, tSec: number, f0: number, f1: number, durSec: number, amp: number, wobble = 0.06): void {
  const start = Math.floor(tSec * sr);
  const count = Math.min(buf.length - start, Math.floor(durSec * sr));
  if (count <= 0) return;
  let phase = 0;
  for (let i = 0; i < count; i += 1) {
    const u = i / count;
    const env = Math.pow(Math.sin(Math.PI * u), 1.25);
    const freq = expLerp(f0, f1, u) * (1 + 0.02 * Math.sin(TAU * 3.1 * (i / sr)));
    phase += (TAU * freq) / sr;
    const tone = Math.sin(phase) + 0.2 * Math.sin(2 * phase) * Math.exp(-u) + wobble * Math.sin(3 * phase);
    buf[start + i] += tone * env * amp;
  }
}
