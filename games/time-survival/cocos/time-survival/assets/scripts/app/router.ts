/** Pure route-stack helpers mirroring docs/13 §8 (no DOM, unit-testable). */
export type UiId = 'UI01'|'UI02'|'UI03'|'UI04'|'UI05'|'UI06'|'UI07'|'UI08'|'UI09'|'UI10'|'UI11'|'UI12'|'UI13'|'UI14'|'UI15'|'UI16'|'UI17'|'UI18';
export interface RouteFrame {
  ui: UiId;
  mode?: string; // UI02: onboarding|link; UI04: start|change; UI05: select|quick; UI12: start|again|restart
  params?: Record<string, unknown>;
}
export const ALL_UIS: UiId[] = ['UI01','UI02','UI03','UI04','UI05','UI06','UI07','UI08','UI09','UI10','UI11','UI12','UI13','UI14','UI15','UI16','UI17','UI18'];

export class Router {
  private frames: RouteFrame[] = [];
  get stack(): readonly RouteFrame[] { return this.frames; }
  get top(): RouteFrame | undefined { return this.frames[this.frames.length - 1]; }
  get depth(): number { return this.frames.length; }
  reset(frames: RouteFrame[]): void { this.frames = frames.map((f) => ({ ...f })); }
  push(frame: RouteFrame): void { this.frames.push({ ...frame, params: frame.params ? { ...frame.params } : undefined }); }
  pop(): RouteFrame | undefined { return this.frames.pop(); }
  replaceTop(frame: RouteFrame): void {
    if (this.frames.length === 0) this.frames.push({ ...frame });
    else this.frames[this.frames.length - 1] = { ...frame };
  }
  /** Replace the whole stack; returns the previous frames (handy for saved scroll state). */
  snapshot(): RouteFrame[] { return this.frames.map((f) => ({ ...f, params: f.params ? { ...f.params } : undefined })); }
  findTop(ui: UiId): number { for (let i = this.frames.length - 1; i >= 0; i--) if (this.frames[i].ui === ui) return i; return -1; }
}

export type ModalKind = 'MD01'|'MD02'|'MD03'|'MD04'|'MD05'|'MD06'|'MD07'|'MD08'|'MD09';
export interface ModalSpec {
  kind: ModalKind;
  variant?: string;
  data?: Record<string, unknown>;
  openedAt: number;
}

/** Stack rules for modals: only MD07 may sit on top of another modal. */
export function canOpenModal(current: ModalSpec | null, next: ModalKind): boolean {
  if (!current) return true;
  return next === 'MD07';
}

export function clampScroll(offset: number, contentHeight: number, viewHeight: number): number {
  const content = Number.isFinite(contentHeight) ? contentHeight : 0;
  const view = Number.isFinite(viewHeight) ? viewHeight : 0;
  const raw = Number.isFinite(offset) ? offset : 0;
  return Math.max(0, Math.min(Math.max(0, content - view), raw));
}

/** Hit testing must respect that the topmost registered region wins (later regions are above earlier ones). */
