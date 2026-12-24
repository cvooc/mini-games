/** Scalar DSP math helpers shared by the procedural audio subsystem. */

export const TAU = Math.PI * 2;

export function clamp(value: number, min: number, max: number): number {
  return value < min ? min : value > max ? max : value;
}

export function clamp01(value: number): number {
  return clamp(value, 0, 1);
}

export function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

export function expLerp(a: number, b: number, t: number): number {
  if (a <= 0 || b <= 0) return lerp(a, b, t);
  return a * Math.pow(b / a, t);
}

export function dbToGain(db: number): number {
  return Math.pow(10, db / 20);
}

export function gainToDb(gain: number): number {
  return gain <= 0 ? -Infinity : 20 * Math.log10(gain);
}

/** Smooth raised-cosine ramp value at normalized position t in [0, 1]. */
export function raisedCosine(t: number): number {
  const c = clamp01(t);
  return 0.5 - 0.5 * Math.cos(Math.PI * c);
}

export function smoothstep(t: number): number {
  const c = clamp01(t);
  return c * c * (3 - 2 * c);
}

export function midiToHz(midi: number): number {
  return 440 * Math.pow(2, (midi - 69) / 12);
}

export function centsToRatio(cents: number): number {
  return Math.pow(2, cents / 1200);
}

export function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

/** Parabolic soft clip: identity up to knee, asymptotically bounded by ceiling. */
export function softClip(sample: number, knee: number, ceiling: number): number {
  const magnitude = Math.abs(sample);
  if (!Number.isFinite(magnitude)) return 0;
  if (magnitude <= knee) return sample;
  const span = Math.max(1e-6, ceiling - knee);
  const limited = knee + span * Math.tanh((magnitude - knee) / span);
  return sample < 0 ? -Math.min(ceiling, limited) : Math.min(ceiling, limited);
}
