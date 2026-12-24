/** World-layer screen-shake schedule (docs/21 §6.1). Pure visual state; never reads rules or RNG. */
export const SHAKE_MAX_AMPLITUDE = 3;
export interface ShakeOffset { readonly x: number; readonly y: number }
const ZERO: ShakeOffset = Object.freeze({ x: 0, y: 0 });
const SIGNS: readonly number[] = [1, -1, 1, -1, 1, -1, 1];

export class ScreenShake {
  private activeAmp = 0; private activeTicks = 0; private activeStart = 0;
  private pendingAmp = 0; private pendingTicks = 0; private hasPending = false;
  get maxAmp(): number { return this.activeAmp; }
  get active( ): boolean { return this.activeTicks > 0; }
  /** Aggregate same-frame requests: keep the larger amplitude and the longer duration, never sum. */
  request(amplitude: number, ticks: number): void {
    if (!(amplitude > 0) || !(ticks > 0)) return;
    const amp = Math.min(SHAKE_MAX_AMPLITUDE, amplitude);
    const n = Math.max(1, Math.round(ticks));
    this.pendingAmp = this.hasPending ? Math.max(this.pendingAmp, amp) : amp;
    this.pendingTicks = this.hasPending ? Math.max(this.pendingTicks, n) : n;
    this.hasPending = true;
  }
  /** Commit pending requests at the tick boundary. A request arriving during an active shake merges into it (max amplitude, max duration), not stacked. */
  advance(tick: number): void {
    if (!this.hasPending) return;
    const pa = this.pendingAmp; const pt = this.pendingTicks;
    this.hasPending = false; this.pendingAmp = 0; this.pendingTicks = 0;
    if (this.activeTicks > 0 && tick >= this.activeStart && tick < this.activeStart + this.activeTicks) {
      this.activeAmp = Math.max(this.activeAmp, pa);
      this.activeTicks = Math.max(this.activeTicks, pt);
      return;
    }
    this.activeStart = tick; this.activeAmp = pa; this.activeTicks = pt;
  }
  /** docs/21 §6: round(amp × (1−i/N) × dir[i]), axis alternates per tick; the last tick is always exactly zero. */
  offset(tick: number, enabled = true): ShakeOffset {
    if (!enabled || this.activeTicks <= 0) return ZERO;
    const i = tick - this.activeStart;
    if (i < 0 || i >= this.activeTicks) return ZERO;
    if (i === this.activeTicks - 1) return ZERO;
    const mag = Math.round(this.activeAmp * (1 - i / this.activeTicks) * (SIGNS[i % SIGNS.length] ?? 1));
    if (mag === 0) return ZERO;
    return (i % 2 === 0) ? Object.freeze({ x: mag, y: 0 }) : Object.freeze({ x: 0, y: mag });
  }
  reset(): void { this.activeAmp = 0; this.activeTicks = 0; this.activeStart = 0; this.hasPending = false; this.pendingAmp = 0; this.pendingTicks = 0; }
}
