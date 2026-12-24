/** Pooled deterministic dust/afterimage-support particles from docs/20 §3.2. Pure Canvas primitives; no RNG, no images. */
import type { Ctx2D } from '../contract';
import type { DustKind } from '../motion/hero-profiles';
import type { ThemeTokens } from '../theme/skin01';

export interface DustParticle {
  active: boolean; kind: DustKind; x: number; y: number; startTick: number; lifeTicks: number; vx: number; vy: number; size: number; seed: number;
}
export const DUST_POOL_CAPACITY = 96;
export const DUST_LIFE_TICKS = 18;

function hash01(seed: number, salt: number): number {
  let h = (Math.imul(seed | 0, 0x9e3779b1) ^ Math.imul(salt | 0, 0x85ebca6b)) >>> 0;
  h = Math.imul(h ^ (h >>> 15), 0xc2b2ae35) >>> 0; h ^= h >>> 16;
  return (h >>> 0) / 0x100000000;
}
export function deterministicHash(seed: number, salt: number): number { return hash01(seed, salt); }

export class DustPool {
  private readonly particles: DustParticle[];
  private cursor = 0;
  emitted = 0;
  constructor(readonly capacity = DUST_POOL_CAPACITY) {
    this.particles = [];
    for (let i = 0; i < capacity; i++) this.particles.push({ active: false, kind: 'fine-puff', x: 0, y: 0, startTick: 0, lifeTicks: 0, vx: 0, vy: 0, size: 0, seed: 0 });
  }
  emit(kind: DustKind, count: number, x: number, y: number, tick: number, seed: number, reducedMotion = false): number {
    const n = reducedMotion ? Math.floor(Math.max(0, count) / 2) : Math.max(0, Math.floor(count));
    if (n <= 0) return 0;
    let made = 0;
    for (let i = 0; i < n; i++) {
      const p = this.particles[this.cursor]!; this.cursor = (this.cursor + 1) % this.capacity;
      const a = hash01(seed + i, tick + 1) * Math.PI * 2;
      const speed = 0.25 + hash01(seed + i, 17) * 0.55;
      p.active = true; p.kind = kind; p.x = Math.round(x); p.y = Math.round(y); p.startTick = tick;
      p.lifeTicks = kind === 'spirit-ring' ? 24 : kind === 'paper-scrap' ? 22 : DUST_LIFE_TICKS;
      p.vx = Math.cos(a) * speed * (kind === 'heavy-chunk' ? 0.5 : 1); p.vy = -Math.abs(Math.sin(a)) * speed - (kind === 'spirit-ring' ? 0.45 : 0.15);
      p.size = kind === 'heavy-chunk' ? 4 : kind === 'paper-scrap' ? 3 : kind === 'spirit-ring' ? 5 : 2;
      p.seed = (seed + i) | 0; made++; this.emitted++;
    }
    return made;
  }
  activeCount(tick: number): number { let n = 0; for (const p of this.particles) if (p.active && tick >= p.startTick && tick - p.startTick < p.lifeTicks) n++; return n; }
  render(ctx: Ctx2D, tick: number, theme: ThemeTokens): number {
    let drawn = 0;
    for (const p of this.particles) {
      if (!p.active) continue;
      const age = tick - p.startTick;
      if (age < 0 || age >= p.lifeTicks) { p.active = false; continue; }
      const u = age / p.lifeTicks; const alpha = Math.max(0, 1 - u) * 0.8;
      const x = Math.round(p.x + p.vx * age * 1.6); const y = Math.round(p.y + p.vy * age * 1.6);
      const s = Math.max(1, Math.round(p.size * (p.kind === 'spirit-ring' ? 1 + u * 0.8 : 1 - u * 0.35)));
      ctx.save(); ctx.globalAlpha = ctx.globalAlpha * alpha; ctx.globalCompositeOperation = 'source-over';
      if (p.kind === 'paper-scrap' || p.kind === 'heavy-chunk') {
        ctx.fillStyle = p.kind === 'paper-scrap' ? theme.colors.paper : theme.colors.dust;
        ctx.fillRect(x - (s >> 1), y - (s >> 1), s, s);
      } else if (p.kind === 'spirit-ring') {
        ctx.strokeStyle = theme.colors.spirit; ctx.lineWidth = 1; ctx.beginPath(); ctx.arc(x, y, s, 0, Math.PI * 2); ctx.stroke();
      } else {
        ctx.fillStyle = p.kind === 'light-puff' ? theme.colors.white : theme.colors.dust;
        ctx.fillRect(x, y, s, s);
      }
      ctx.restore(); drawn++;
    }
    return drawn;
  }
  reset(): void { for (const p of this.particles) p.active = false; this.cursor = 0; this.emitted = 0; }
}
