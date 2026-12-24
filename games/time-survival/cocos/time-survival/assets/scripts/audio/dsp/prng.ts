/** Deterministic, non-cryptographic PRNG helpers. Never touches the gameplay RNG. */

export const HASH_FNV_OFFSET = 0x811c9dc5;
export const HASH_FNV_PRIME = 0x01000193;

/** FNV-1a 32-bit hash over a stable list of string/number parts. */
export function hash32(...parts: Array<string | number>): number {
  let hash = HASH_FNV_OFFSET;
  const text = parts.join('|');
  for (let i = 0; i < text.length; i += 1) {
    hash ^= text.charCodeAt(i) & 0xff;
    hash = Math.imul(hash, HASH_FNV_PRIME);
    hash ^= (text.charCodeAt(i) >>> 8) & 0xff;
  }
  hash ^= hash >>> 16;
  hash = Math.imul(hash, 0x85ebca6b);
  hash ^= hash >>> 13;
  hash = Math.imul(hash, 0xc2b2ae35);
  hash ^= hash >>> 16;
  return hash >>> 0;
}

/** xorshift32 generator: tiny, fast and deterministic across engines. */
export class Prng {
  private state: number;

  constructor(seed: number) {
    const s = (seed >>> 0) || 0x9e3779b9;
    this.state = s;
    // warm up so nearby seeds diverge quickly
    this.nextUint32();
    this.nextUint32();
  }

  nextUint32(): number {
    let x = this.state;
    x ^= x << 13;
    x ^= x >>> 17;
    x ^= x << 5;
    this.state = x >>> 0;
    return this.state;
  }

  /** Uniform float in [0, 1). */
  next(): number {
    return this.nextUint32() / 4294967296;
  }

  /** Uniform float in [-1, 1). */
  bipolar(): number {
    return this.next() * 2 - 1;
  }

  range(min: number, max: number): number {
    return min + (max - min) * this.next();
  }
}

/** Derive an independent 32-bit seed from a base seed and labels. */
export function deriveSeed(baseSeed: number, ...labels: Array<string | number>): number {
  return hash32(baseSeed >>> 0, ...labels);
}
