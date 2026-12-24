/**
 * Generative BGM phrases and stings.
 * Each phrase is a deterministic function of (track recipe, session seed, phrase
 * index, sample rate). Harmony, melodic contour, density, register, ornaments
 * and sparse percussion vary across phrase indices, so the music is not a short
 * fixed loop. A phrase is mono PCM and stays under the 2 MiB render unit cap for
 * the whole supported sample-rate range (96 kHz uses one bar per phrase).
 */

import { isFiniteNumber, midiToHz, TAU } from '../dsp/math';
import { Prng, deriveSeed } from '../dsp/prng';
import { applyReverb } from '../dsp/reverb';
import { finalizePcm, type Pcm } from '../dsp/pcm';
import { RENDER_BYTE_LIMIT } from '../limits';
import { PENTATONIC_MINOR, beatToSec, degreeToMidi } from './theory';

export const MUSIC_TRACK_IDS = ['MAIN', 'M01', 'M02', 'M03'] as const;
export type MusicTrackId = (typeof MUSIC_TRACK_IDS)[number];
export type StingId = 'STG_VICTORY' | 'STG_DEFEAT';

export function isMusicTrackId(value: string): value is MusicTrackId {
  return (MUSIC_TRACK_IDS as readonly string[]).includes(value);
}

type Timbre = 'pluck' | 'flute' | 'sound' | 'bell' | 'wood' | 'pad' | 'bass' | 'drum';

interface TimbreProfile {
  ratios: readonly number[];
  amps: readonly number[];
  attackSec: number;
  decaySec: number;
  sustain: number;
  releaseSec: number;
  bend?: number;
  brightDecay?: number;
}

const TIMBRES: Record<Timbre, TimbreProfile> = {
  pluck: { ratios: [1, 2, 3, 4, 5], amps: [1, 0.42, 0.2, 0.1, 0.05], attackSec: 0.006, decaySec: 0.32, sustain: 0.02, releaseSec: 0.09, brightDecay: 2.6 },
  flute: { ratios: [1, 2, 3, 4], amps: [1, 0.22, 0.08, 0.03], attackSec: 0.055, decaySec: 0.4, sustain: 0.72, releaseSec: 0.16, brightDecay: 0.6 },
  sound: { ratios: [1, 2, 3, 4], amps: [1, 0.3, 0.12, 0.05], attackSec: 0.03, decaySec: 0.3, sustain: 0.45, releaseSec: 0.2, brightDecay: 0.8 },
  bell: { ratios: [1, 2.01, 2.76, 4.07, 5.4], amps: [1, 0.4, 0.26, 0.14, 0.08], attackSec: 0.004, decaySec: 0.85, sustain: 0.03, releaseSec: 0.28, brightDecay: 1.4 },
  wood: { ratios: [1, 2.4, 3.8], amps: [1, 0.36, 0.14], attackSec: 0.002, decaySec: 0.085, sustain: 0.015, releaseSec: 0.045, bend: 0.22, brightDecay: 4 },
  pad: { ratios: [1, 1.005, 2, 3, 4], amps: [1, 0.62, 0.24, 0.1, 0.04], attackSec: 0.28, decaySec: 0.9, sustain: 0.72, releaseSec: 0.42, brightDecay: 0.25 },
  bass: { ratios: [1, 2, 3], amps: [1, 0.24, 0.08], attackSec: 0.025, decaySec: 0.5, sustain: 0.55, releaseSec: 0.2, brightDecay: 1.2 },
  drum: { ratios: [1, 1.9, 2.8], amps: [1, 0.3, 0.1], attackSec: 0.003, decaySec: 0.16, sustain: 0.02, releaseSec: 0.09, bend: 0.65, brightDecay: 3 },
};

interface NoteSpec {
  timbre: Timbre;
  beat: number;
  durBeats: number;
  freqHz?: number;
  midi?: number;
  amp: number;
  vibratoHz?: number;
  vibratoCents?: number;
  detuneCents?: number;
}

interface PulseSpec { beat: number; timbre: Timbre; degree: number; durBeats: number; amp: number; }

interface TrackDef {
  bpm: number;
  rootMidi: number;
  scale: readonly number[];
  barsPerPhrase: number;
  /** progressions[p][bar] = chord root scale degree; progression index = phraseIndex % length. */
  progressions: readonly (readonly number[])[];
  density: number;
  lead: Timbre;
  pad: Timbre;
  padAmp: number;
  bassAmp: number;
  leadAmp: number;
  pulseAmp: number;
  pulses: readonly PulseSpec[];
  swing: number;
  reverbWet: number;
  reverbDecay: number;
  /** Bell or flute colour used on sparse accents. */
  accent?: Timbre;
  accentEvery?: number;
}

const TRACKS: Record<MusicTrackId, TrackDef> = {
  MAIN: {
    bpm: 72, rootMidi: 62, scale: PENTATONIC_MINOR, barsPerPhrase: 2,
    progressions: [[0, 3], [0, 4], [0, 3], [3, 1]],
    density: 0.5, lead: 'pluck', pad: 'pad', padAmp: 0.2, bassAmp: 0.34, leadAmp: 0.32, pulseAmp: 0.12,
    pulses: [{ beat: 1.5, timbre: 'wood', degree: 2, durBeats: 0.2, amp: 0.55 }, { beat: 2.5, timbre: 'wood', degree: 1, durBeats: 0.2, amp: 0.7 }, { beat: 3.75, timbre: 'wood', degree: 2, durBeats: 0.2, amp: 0.45 }],
    swing: 0.07, reverbWet: 0.17, reverbDecay: 0.95, accent: 'bell', accentEvery: 2,
  },
  M01: {
    bpm: 86, rootMidi: 57, scale: PENTATONIC_MINOR, barsPerPhrase: 2,
    progressions: [[0, 3], [0, 1], [0, 4], [3, 0]],
    density: 0.6, lead: 'pluck', pad: 'pad', padAmp: 0.13, bassAmp: 0.38, leadAmp: 0.33, pulseAmp: 0.17,
    pulses: [{ beat: 0, timbre: 'wood', degree: 0, durBeats: 0.2, amp: 0.8 }, { beat: 1.5, timbre: 'wood', degree: 2, durBeats: 0.2, amp: 0.55 }, { beat: 2.5, timbre: 'wood', degree: 1, durBeats: 0.2, amp: 0.65 }, { beat: 3.5, timbre: 'wood', degree: 3, durBeats: 0.2, amp: 0.5 }],
    swing: 0.11, reverbWet: 0.13, reverbDecay: 0.6, accent: 'bell', accentEvery: 3,
  },
  M02: {
    bpm: 65, rootMidi: 52, scale: PENTATONIC_MINOR, barsPerPhrase: 2,
    progressions: [[0, 4], [0, 3], [0, 1], [0, 4]],
    density: 0.36, lead: 'flute', pad: 'pad', padAmp: 0.18, bassAmp: 0.42, leadAmp: 0.31, pulseAmp: 0.2,
    pulses: [{ beat: 0, timbre: 'drum', degree: 0, durBeats: 0.5, amp: 0.8 }, { beat: 2.5, timbre: 'drum', degree: -1, durBeats: 0.4, amp: 0.55 }, { beat: 3.5, timbre: 'wood', degree: 1, durBeats: 0.2, amp: 0.45 }],
    swing: 0.03, reverbWet: 0.25, reverbDecay: 1.35, accent: 'bell', accentEvery: 2,
  },
  M03: {
    bpm: 59, rootMidi: 55, scale: PENTATONIC_MINOR, barsPerPhrase: 2,
    progressions: [[0, 3], [0, 4], [0, 1], [3, 0]],
    density: 0.3, lead: 'flute', pad: 'pad', padAmp: 0.19, bassAmp: 0.4, leadAmp: 0.28, pulseAmp: 0.13,
    pulses: [{ beat: 1.5, timbre: 'wood', degree: 2, durBeats: 0.25, amp: 0.5 }, { beat: 3.5, timbre: 'wood', degree: 0, durBeats: 0.25, amp: 0.45 }],
    swing: 0.02, reverbWet: 0.27, reverbDecay: 1.7, accent: 'bell', accentEvery: 2,
  },
};

export interface MusicPhraseOptions { trackId: MusicTrackId; sampleRate: number; seed: number; phraseIndex: number; }
export interface MusicPhrase {
  trackId: MusicTrackId;
  phraseIndex: number;
  sampleRate: number;
  /** Mono PCM, finalized: bounded, DC-free, silent first/last sample. */
  pcm: Float32Array;
  durationSec: number;
  bars: number;
  beats: number;
  bpm: number;
}

export const MAX_MUSIC_PHRASE_BYTES = RENDER_BYTE_LIMIT;

export function renderMusicPhrase(options: MusicPhraseOptions): MusicPhrase {
  const { trackId, sampleRate, seed, phraseIndex } = options;
  const def = TRACKS[trackId];
  if (!def) throw new RangeError(`unknown music track: ${String(trackId)}`);
  if (!Number.isFinite(sampleRate) || sampleRate < 8000 || sampleRate > 200000) throw new RangeError('invalid sample rate');
  if (!Number.isInteger(phraseIndex) || phraseIndex < 0) throw new RangeError('phraseIndex must be a non-negative integer');
  if (!isFiniteNumber(seed)) throw new RangeError('seed must be finite');

  const barSec = (4 * 60) / def.bpm;
  // Mono float32: 4 bytes per frame; clamp bars so one rendered phrase stays inside the 2 MiB unit cap.
  const maxFrames = Math.floor(RENDER_BYTE_LIMIT / 4);
  const maxBars = Math.max(1, Math.floor(maxFrames / sampleRate / barSec + 1e-9));
  const bars = Math.max(1, Math.min(def.barsPerPhrase, maxBars));
  const phraseSec = barSec * bars;
  const frames = Math.max(1, Math.floor(phraseSec * sampleRate));
  const buffer = new Float32Array(frames);
  const rng = new Prng(deriveSeed(seed, 'music', trackId, phraseIndex, bars));
  const prog = def.progressions[phraseIndex % def.progressions.length];
  const style = phraseIndex % 4;
  const densityMul = style === 0 ? 1 : style === 1 ? 0.86 : style === 2 ? 1.28 : 0.74;
  const events: NoteSpec[] = [];

  for (let bar = 0; bar < bars; bar += 1) {
    const barBeat = bar * 4;
    const chordRoot = prog[bar % prog.length];
    // Pad chord: open stack of scale degrees.
    for (const offset of [0, 2, 4]) {
      const degree = chordRoot + offset;
      events.push({
        timbre: def.pad, beat: barBeat, durBeats: 3.82,
        midi: degreeToMidi(def.rootMidi, def.scale, degree),
        amp: def.padAmp * (offset === 0 ? 1 : 0.72),
        detuneCents: offset === 0 ? -3 : 4,
      });
    }
    // Bass root and a sparse pickup.
    events.push({
      timbre: 'bass', beat: barBeat, durBeats: 1.55,
      midi: degreeToMidi(def.rootMidi - 12, def.scale, chordRoot),
      amp: def.bassAmp,
    });
    if ((phraseIndex + bar) % 2 === 0 || rng.next() < 0.45) {
      events.push({
        timbre: 'bass', beat: barBeat + 2.5, durBeats: 0.82,
        midi: degreeToMidi(def.rootMidi - 12, def.scale, chordRoot + 2),
        amp: def.bassAmp * 0.68,
      });
    }

    // Melodic walk over eight eighth-note slots with rests, holds and ornaments.
    let walk = Math.floor(rng.next() * 4) - 1; // integer scale degree walk (-1..2)
    let holdUntil = -1;
    let direction = style === 1 ? 1 : style === 3 ? -1 : 0;
    for (let slot = 0; slot < 8; slot += 1) {
      if (slot < holdUntil) continue;
      let probability = def.density * densityMul * (slot % 2 === 0 ? 1.08 : 0.74);
      if (slot === 0) probability = Math.max(probability, 0.9);
      if (slot === 7) probability *= 0.55;
      if (rng.next() > probability) { walk += rng.next() < 0.5 ? -1 : 1; continue; }
      const stepChoices = [-2, -1, -1, 1, 1, 2, 3, -3];
      const step = stepChoices[Math.floor(rng.next() * stepChoices.length)];
      walk = Math.max(-2, Math.min(7, walk + step + direction));
      let degree = chordRoot + walk;
      const onBeat = slot === 0 || slot === 4;
      if (onBeat && ((walk % 2) + 2) % 2 !== 0) degree -= walk > 0 ? 1 : -1;
      let midi = degreeToMidi(def.rootMidi + 12, def.scale, degree);
      if (style === 3) midi -= rng.next() < 0.32 ? 12 : 0;
      if (style === 1 && rng.next() < 0.28) midi += 12;
      midi = Math.max(def.rootMidi + 5, Math.min(def.rootMidi + 31, midi));
      const holdQuarter = onBeat && rng.next() < (style === 2 ? 0.2 : 0.42);
      const durBeats = holdQuarter ? (def.lead === 'flute' ? 1.72 : 1.48) : (def.lead === 'flute' ? 0.7 : 0.54);
      if (holdQuarter) holdUntil = slot + 2;
      const accent = slot === 0 ? 1.12 : slot % 2 === 0 ? 1 : 0.8;
      const amp = def.leadAmp * accent * (0.78 + rng.next() * 0.34);
      events.push({
        timbre: def.lead, beat: barBeat + slot * 0.5, durBeats,
        midi, amp,
        vibratoHz: def.lead === 'flute' ? 4.6 + rng.next() * 1.2 : 4.2,
        vibratoCents: def.lead === 'flute' ? 12 : 5,
      });
      // Ornament: a short grace answer around the melody on varied phrases.
      if (style === 2 && !onBeat && rng.next() < 0.3) {
        const ornamentDegree = degree + (rng.next() < 0.5 ? 1 : -1);
        events.push({
          timbre: 'pluck', beat: barBeat + slot * 0.5 + 0.5, durBeats: 0.34,
          midi: degreeToMidi(def.rootMidi + 12, def.scale, Math.max(0, ornamentDegree)),
          amp: def.leadAmp * 0.48,
        });
      }
    }

    // Sparse percussion pulse from the track palette; some pulses breathe out on late phrases.
    for (let i = 0; i < def.pulses.length; i += 1) {
      const pulse = def.pulses[i];
      if (style === 3 && i % 2 === 1 && rng.next() < 0.45) continue;
      if (pulse.timbre === 'drum') {
        const freqHz = 52 + rng.next() * 8; // low frame drum, fixed band
        events.push({ timbre: 'drum', beat: barBeat + pulse.beat, durBeats: pulse.durBeats, freqHz, amp: def.pulseAmp * pulse.amp * (0.82 + rng.next() * 0.25) });
      } else {
        const midi = degreeToMidi(def.rootMidi - 12, def.scale, chordRoot + pulse.degree);
        events.push({ timbre: pulse.timbre, beat: barBeat + pulse.beat, durBeats: pulse.durBeats, midi, amp: def.pulseAmp * pulse.amp * (0.8 + rng.next() * 0.3) });
      }
    }

    // Sparse bell accent (own bell, not a heavy enemy/tower bell) every few bars.
    if (def.accent && (phraseIndex + bar) % (def.accentEvery ?? 2) === 0) {
      const accentBeat = bar === 0 ? 2.5 : 3.0;
      events.push({
        timbre: def.accent, beat: barBeat + accentBeat, durBeats: 1.1,
        midi: degreeToMidi(def.rootMidi + 12, def.scale, chordRoot + 4) + (style === 1 ? 12 : 0),
        amp: def.leadAmp * 0.32,
      });
    }
  }

  for (const event of events) {
    const startSec = beatToSec(event.beat, def.bpm, def.swing);
    const durSec = (event.durBeats * 60) / def.bpm;
    const freqHz = event.freqHz ?? midiToHz(event.midi ?? 60);
    addNote(buffer, sampleRate, startSec, durSec, freqHz, event.timbre, event.amp, event.vibratoHz, event.vibratoCents, event.detuneCents);
  }

  const wet: Pcm = applyReverb([buffer], sampleRate, { wet: def.reverbWet, decaySec: def.reverbDecay, size: 1.1 });
  const pcm = finalizePcm(wet, sampleRate, {
    normalizePeak: 0.58, gainDb: -2.5, ceiling: 0.95, fadeInMs: 8, fadeOutMs: 14,
  })[0];
  return { trackId, phraseIndex, sampleRate, pcm, durationSec: pcm.length / sampleRate, bars, beats: bars * 4, bpm: def.bpm };
}

// ---------------------------------------------------------------------------
// Result stings (one-shot, played once on the result screen)
// ---------------------------------------------------------------------------

export interface StingOptions { sampleRate: number; seed: number; }
export interface StingResult { key: StingId; pcm: Float32Array; sampleRate: number; durationSec: number; }

export function renderSting(key: StingId, options: StingOptions): StingResult {
  const { sampleRate, seed } = options;
  if (key !== 'STG_VICTORY' && key !== 'STG_DEFEAT') throw new RangeError(`unknown sting: ${String(key)}`);
  if (!Number.isFinite(sampleRate) || sampleRate < 8000 || sampleRate > 200000) throw new RangeError('invalid sample rate');
  const rng = new Prng(deriveSeed(seed, 'sting', key));
  const durationSec = key === 'STG_VICTORY' ? 2.7 : 2.9;
  const frames = Math.max(1, Math.floor(durationSec * sampleRate));
  const buffer = new Float32Array(frames);
  const root = 62; // D4
  const scale = PENTATONIC_MINOR;

  if (key === 'STG_VICTORY') {
    addNote(buffer, sampleRate, 0, 0.5, midiToHz(degreeToMidi(root - 24, scale, 0)), 'bass', 0.5);
    addNote(buffer, sampleRate, 0, 1.9, midiToHz(degreeToMidi(root - 12, scale, 0)), 'pad', 0.24);
    addNote(buffer, sampleRate, 0, 1.9, midiToHz(degreeToMidi(root - 12, scale, 2)), 'pad', 0.18);
    addNote(buffer, sampleRate, 0.1, 1.7, midiToHz(degreeToMidi(root - 12, scale, 4)), 'pad', 0.16);
    const arp = [0, 2, 4, 5, 7, 8, 10];
    arp.forEach((degree, index) => {
      const t = 0.08 + index * 0.145;
      addNote(buffer, sampleRate, t, index === arp.length - 1 ? 1.15 : 0.52, midiToHz(degreeToMidi(root, scale, degree)), index === 0 ? 'pluck' : 'bell', 0.38 - index * 0.02);
      if (index % 2 === 1) addNote(buffer, sampleRate, t + 0.02, 0.4, midiToHz(degreeToMidi(root - 12, scale, degree)), 'pluck', 0.2);
    });
    addNote(buffer, sampleRate, 0.04, 0.6, 70, 'drum', 0.36);
    addNote(buffer, sampleRate, 1.22, 0.5, 64, 'drum', 0.24);
    for (let i = 0; i < 5; i += 1) {
      const deg = 4 + Math.floor(rng.next() * 5);
      addNote(buffer, sampleRate, 1.1 + i * 0.13 + rng.next() * 0.03, 0.4, midiToHz(degreeToMidi(root + 12, scale, deg)), 'bell', 0.17 + rng.next() * 0.08);
    }
  } else {
    addNote(buffer, sampleRate, 0, 2.1, 48, 'drum', 0.62);
    addNote(buffer, sampleRate, 0.02, 2.3, midiToHz(degreeToMidi(root - 24, scale, 3)), 'bass', 0.46);
    addNote(buffer, sampleRate, 0.1, 2.1, midiToHz(degreeToMidi(root - 12, scale, 0)), 'pad', 0.22);
    addNote(buffer, sampleRate, 0.15, 1.9, midiToHz(degreeToMidi(root - 12, scale, 2)), 'pad', 0.16);
    const fall = [7, 5, 4, 2, 0];
    fall.forEach((degree, index) => {
      const t = 0.2 + index * 0.38;
      addNote(buffer, sampleRate, t, index === fall.length - 1 ? 1.15 : 0.62, midiToHz(degreeToMidi(root, scale, degree)), 'flute', 0.36 - index * 0.025, 4.4 + index * 0.2, 16);
      if (index < 3) addNote(buffer, sampleRate, t + 0.04, 1.1, midiToHz(degreeToMidi(root - 12, scale, degree)), 'sound', 0.19);
    });
    for (let i = 0; i < 3; i += 1) {
      addNote(buffer, sampleRate, 0.9 + i * 0.42 + rng.next() * 0.05, 0.55, midiToHz(degreeToMidi(root - 24, scale, 0)), 'wood', 0.16 + rng.next() * 0.05);
    }
  }

  const wet: Pcm = applyReverb([buffer], sampleRate, { wet: 0.2, decaySec: 1.2, size: 1.2 });
  const pcm = finalizePcm(wet, sampleRate, { normalizePeak: 0.6, gainDb: -2, ceiling: 0.95, fadeInMs: 8, fadeOutMs: 40 })[0];
  return { key, pcm, sampleRate, durationSec: pcm.length / sampleRate };
}

// ---------------------------------------------------------------------------
// Lightweight deterministic additive tone renderer shared by music and stings
// ---------------------------------------------------------------------------

function addNote(
  buffer: Float32Array,
  sampleRate: number,
  startSec: number,
  durSec: number,
  freqHz: number,
  timbre: Timbre,
  amp: number,
  vibratoHz?: number,
  vibratoCents?: number,
  detuneCents?: number,
): void {
  const profile = TIMBRES[timbre];
  if (!profile || buffer.length === 0) return;
  if (!Number.isFinite(startSec) || !Number.isFinite(durSec) || !Number.isFinite(freqHz) || !Number.isFinite(amp)) return;
  const start = Math.max(0, Math.floor(startSec * sampleRate));
  const release = Math.max(0.02, Math.min(profile.releaseSec, durSec * 0.8));
  const hold = Math.max(0.02, durSec);
  const totalFrames = Math.floor((hold + release) * sampleRate);
  const count = Math.min(totalFrames, buffer.length - start);
  if (count <= 0) return;
  const attack = Math.max(0.001, Math.min(profile.attackSec, hold * 0.8));
  const decay = profile.decaySec;
  const sustain = profile.sustain;
  const base = freqHz * (detuneCents ? Math.pow(2, detuneCents / 1200) : 1);
  const vibratoRatio = vibratoHz && vibratoCents ? Math.pow(2, vibratoCents / 1200) - 1 : 0;
  const vibratoPhase = 0.7;
  const bend = profile.bend ?? 0;
  let phase = 0;
  const invSr = 1 / sampleRate;
  for (let i = 0; i < count; i += 1) {
    const t = i * invSr;
    const vib = vibratoRatio > 0 && vibratoHz ? 1 + vibratoRatio * Math.sin(TAU * vibratoHz * t + vibratoPhase) * Math.min(1, t / 0.14) : 1;
    const bendFactor = bend > 0 ? 1 + bend * Math.exp(-t * 20) : 1;
    const freq = base * vib * bendFactor;
    phase += (TAU * freq) / sampleRate;
    let env: number;
    if (t < attack) {
      env = 0.5 - 0.5 * Math.cos((Math.PI * t) / attack);
    } else if (t < hold) {
      const td = t - attack;
      env = decay > 0 ? sustain + (1 - sustain) * Math.exp(-(3 * td) / decay) : 1;
    } else {
      const td = Math.max(0, hold - attack);
      const atHold = decay > 0 ? sustain + (1 - sustain) * Math.exp(-(3 * td) / decay) : 1;
      const rt = (t - hold) / release;
      env = atHold * (0.5 + 0.5 * Math.cos(Math.PI * Math.min(1, rt)));
    }
    let sample = 0;
    for (let k = 0; k < profile.ratios.length; k += 1) {
      const harmonicEnv = profile.brightDecay ? Math.exp(-t * profile.brightDecay * k * 0.6) : 1;
      sample += profile.amps[k] * harmonicEnv * Math.sin(phase * profile.ratios[k] + k * 0.37);
    }
    buffer[start + i] += sample * env * amp;
  }
}
