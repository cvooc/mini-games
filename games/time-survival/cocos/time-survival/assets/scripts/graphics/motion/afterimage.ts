/** Position history for afterimages (docs/20 §3.2): bounded ring, deterministic fade 0.30 -> 0.05, moving only. */
export interface AfterimageSample { readonly x: number; readonly y: number; readonly alpha: number; readonly lagTicks: number; readonly layer: number }

export class AfterimageHistory {
  private readonly xs: Float64Array;
  private readonly ys: Float64Array;
  private readonly capacity: number;
  private writeIndex = 0;
  private count = 0;
  private tick = 0;
  private lastSampleTick = 0;
  private readonly out: AfterimageSample[] = [];

  constructor(capacity: number) {
    this.capacity = Math.max(1, Math.floor(capacity));
    this.xs = new Float64Array(this.capacity); this.ys = new Float64Array(this.capacity);
  }

  reset(): void { this.writeIndex = 0; this.count = 0; this.tick = 0; this.out.length = 0; this.lastSampleTick = 0; }
  /** Record one logical position per visual tick (independent of render frame rate). */
  push(x: number, y: number, tick: number): void {
    if (tick !== this.tick) this.tick = tick;
    this.lastSampleTick = tick;
    this.xs[this.writeIndex] = x; this.ys[this.writeIndex] = y;
    this.writeIndex = (this.writeIndex + 1) % this.capacity;
    if (this.count < this.capacity) this.count++;
  }
  /** Position `lag` visual ticks ago, or null when history is too short. */
  atLag(lagTicks: number): { x: number; y: number } | null {
    if (lagTicks <= 0 || lagTicks > this.count - 1) return null;
    const index = (this.writeIndex - 1 - lagTicks + this.capacity * 4) % this.capacity;
    return { x: this.xs[index] as number, y: this.ys[index] as number };
  }
  /** Samples only while moving; layer 0 is nearest (alpha 0.30), last layer fades to 0.05. */
  sample(moving: boolean, layers: number, lagTicks: number): AfterimageSample[] {
    this.out.length = 0;
    if (!moving || layers <= 0) return this.out;
    for (let i = 0; i < layers; i++) {
      const lag = Math.max(1, lagTicks) * (i + 1);
      const pos = this.atLag(lag);
      if (!pos) continue;
      const t = layers === 1 ? 0 : i / (layers - 1);
      const alpha = layers === 1 ? 0.30 : 0.30 + (0.05 - 0.30) * t;
      this.out.push(Object.freeze({ x: pos.x, y: pos.y, alpha, lagTicks: lag, layer: i }));
    }
    return this.out;
  }
  get size(): number { return this.count; }
  get capacitySize(): number { return this.capacity; }
}

export function afterimageAlpha(layer: number, layers: number): number {
  if (layers <= 1) return 0.30;
  return 0.30 + (0.05 - 0.30) * Math.min(1, Math.max(0, layer / (layers - 1)));
}
