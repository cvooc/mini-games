/** Real-value damage numbers (docs/21 §6.3, docs/02 §8): pooled, capped at 60, deterministic jitter, Canvas fillText/strokeText only. */
import type { Ctx2D } from '../contract';
import type { ThemeTokens } from '../theme/skin01';
import type { HitFlag } from '../pixelfx/types';

export const DAMAGE_NUMBER_CAP = 60;
export const DAMAGE_NUMBER_LIFETIME_TICKS = 27; // 0.45 s at 60 Hz
export const DAMAGE_NUMBER_RISE_PX = 20;
export const DAMAGE_NUMBER_START_OFFSET_PX = 8;
export const DAMAGE_NUMBER_FADE_TICKS = 9; // last 0.15 s
export const DAMAGE_NUMBER_MERGE_TICKS = 60; // 1 s
export const DAMAGE_NUMBER_JITTER = 4;

export interface DamageNumberSpawn {
  readonly tick: number; readonly hitSeq: number; readonly targetKey: string; readonly amount: number;
  readonly x: number; readonly y: number; readonly flags?: readonly HitFlag[]; readonly smallRepeat?: boolean;
}
export interface DamageNumber {
  id: number; targetKey: string; value: number; hitSeq: number; spawnTick: number; x: number; y: number; jitterX: number; active: boolean;
}
export interface DamageNumberSpawnResult { readonly number: DamageNumber | null; readonly merged: boolean; readonly recycled: boolean }

/** Deterministic integer hash → jitter in [-4, 4] px. */
export function damageJitter(hitSeq: number): number {
  let h = (hitSeq | 0) ^ 0x9e3779b9;
  h = Math.imul(h ^ (h >>> 16), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  h ^= h >>> 16;
  return ((h >>> 0) % (DAMAGE_NUMBER_JITTER * 2 + 1)) - DAMAGE_NUMBER_JITTER;
}
function needsMerge(hit: DamageNumberSpawn): boolean {
  if (hit.smallRepeat === true) return true;
  const f = hit.flags;
  return !!f && (f.includes('dot') || f.includes('multi') || f.includes('repeat'));
}

export class DamageNumberPool {
  private readonly pool: DamageNumber[] = [];
  private activeCount = 0;
  private nextId = 1;
  mergedCount = 0; recycledCount = 0; createdCount = 0; droppedForDisabled = 0;
  constructor() {
    for (let i = 0; i < DAMAGE_NUMBER_CAP; i++) this.pool.push({ id: 0, targetKey: '', value: 0, hitSeq: 0, spawnTick: 0, x: 0, y: 0, jitterX: 0, active: false });
  }
  get activeNumbers(): number { return this.activeCount; }
  snapshot(): DamageNumber[] { return this.pool.filter((n) => n.active); }
  /** Pure tick aging; numbers vanish after 27 ticks (0.45 s). */
  update(tick: number): void {
    for (const n of this.pool) {
      if (n.active && tick - n.spawnTick >= DAMAGE_NUMBER_LIFETIME_TICKS) { n.active = false; this.activeCount--; }
    }
  }
  spawn(hit: DamageNumberSpawn, enabled = true): DamageNumberSpawnResult {
    if (!enabled) { this.droppedForDisabled++; return { number: null, merged: false, recycled: false }; }
    const amount = Math.round(Number.isFinite(hit.amount) ? hit.amount : 0);
    if (needsMerge(hit)) {
      for (const n of this.pool) {
        if (n.active && n.targetKey === hit.targetKey && hit.tick - n.spawnTick < DAMAGE_NUMBER_MERGE_TICKS) {
          n.value += amount; n.hitSeq = hit.hitSeq; this.mergedCount++;
          return { number: n, merged: true, recycled: false };
        }
      }
    }
    let slot: DamageNumber | undefined; let recycled = false;
    for (const n of this.pool) if (!n.active) { slot = n; break; }
    if (!slot) {
      // Cap reached: recycle the oldest displayed number (deterministic tie-break by id).
      for (const n of this.pool) {
        if (!slot || n.spawnTick < slot.spawnTick || (n.spawnTick === slot.spawnTick && n.id < slot.id)) slot = n;
      }
      recycled = true; this.recycledCount++;
    } else { this.activeCount++; }
    if (!slot) return { number: null, merged: false, recycled: false };
    slot.id = this.nextId++; slot.targetKey = hit.targetKey; slot.value = amount; slot.hitSeq = hit.hitSeq;
    slot.spawnTick = hit.tick; slot.x = hit.x; slot.y = hit.y; slot.jitterX = damageJitter(hit.hitSeq); slot.active = true;
    this.createdCount++;
    return { number: slot, merged: false, recycled };
  }
  /** Draws with the injected world transform; UI10 off means nothing is drawn. */
  render(ctx: Ctx2D, tick: number, theme: ThemeTokens, enabled = true): number {
    if (!enabled) return 0;
    let drawn = 0;
    for (const n of this.pool) {
      if (!n.active) continue;
      const age = tick - n.spawnTick;
      if (age < 0 || age >= DAMAGE_NUMBER_LIFETIME_TICKS) continue;
      const progress = age / DAMAGE_NUMBER_LIFETIME_TICKS;
      const fadeStart = DAMAGE_NUMBER_LIFETIME_TICKS - DAMAGE_NUMBER_FADE_TICKS;
      const alpha = age > fadeStart ? Math.max(0, 1 - (age - fadeStart) / DAMAGE_NUMBER_FADE_TICKS) : 1;
      const x = Math.round(n.x + n.jitterX);
      const y = Math.round(n.y - DAMAGE_NUMBER_START_OFFSET_PX - DAMAGE_NUMBER_RISE_PX * Math.min(1, progress));
      ctx.save();
      ctx.globalCompositeOperation = 'source-over';
      ctx.globalAlpha = ctx.globalAlpha * alpha;
      ctx.font = 'bold ' + theme.sizes.fontSm + 'px ' + theme.fontFamily;
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.lineWidth = 3; ctx.lineJoin = 'round';
      ctx.strokeStyle = theme.colors.damageStroke; ctx.fillStyle = theme.colors.damage;
      const text = String(n.value);
      ctx.strokeText(text, x, y);
      ctx.fillText(text, x, y);
      ctx.restore();
      drawn++;
    }
    return drawn;
  }
  reset(): void {
    for (const n of this.pool) { n.active = false; n.id = 0; n.targetKey = ''; n.value = 0; n.hitSeq = 0; n.spawnTick = 0; n.x = 0; n.y = 0; n.jitterX = 0; }
    this.activeCount = 0; this.nextId = 1; this.mergedCount = 0; this.recycledCount = 0; this.createdCount = 0; this.droppedForDisabled = 0;
  }
}
