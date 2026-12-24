/** Small music-theory helpers shared by generative BGM tracks and stings. */

export const PENTATONIC_MINOR = [0, 3, 5, 7, 10] as const;
export const PENTATONIC_MAJOR = [0, 2, 4, 7, 9] as const;

/** MIDI note for a possibly negative/overflowing scale degree. */
export function degreeToMidi(rootMidi: number, scale: readonly number[], degree: number): number {
  const n = scale.length;
  const oct = Math.floor(degree / n);
  const idx = ((degree % n) + n) % n;
  return rootMidi + oct * 12 + scale[idx];
}

/** Stack of chord tones (scale degrees) relative to a chord root degree. */
export function chordDegrees(rootDegree: number, size = 3, step = 2): number[] {
  const out: number[] = [];
  for (let i = 0; i < size; i += 1) out.push(rootDegree + i * step);
  return out;
}

/** Deterministic rhythmic slot: beat -> seconds using a slow swing on off-beats. */
export function beatToSec(beat: number, bpm: number, swing = 0): number {
  const whole = Math.floor(beat);
  const frac = beat - whole;
  const swung = swing > 0 && Math.abs(frac - 0.5) < 1e-6 ? 0.5 + swing * 0.25 : frac;
  return ((whole + swung) * 60) / bpm;
}
