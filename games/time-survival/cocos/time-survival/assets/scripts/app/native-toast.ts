/**
 * Pure toast state machine and text measurement for the mobile shell.
 * No cc/DOM dependency: NativeApp feeds viewport/real frame time and applies
 * the returned visual numbers to the scene ToastLabel node.
 */
export type ToastPhase = 'hidden' | 'entering' | 'holding' | 'exiting';
export type ToastEnqueueResult = 'queued' | 'merged' | 'dropped' | 'stale' | 'empty';

export interface ToastViewport { width: number; height: number; safeTop?: number; safeBottom?: number }
export interface ToastMetrics {
  width: number; height: number; lines: string[]; lineCount: number; long: boolean;
  fontSize: number; lineHeight: number; paddingX: number; paddingY: number; maxWidth: number;
}
export interface ToastMeasureOptions {
  maxWidth?: number; fontSize?: number; lineHeight?: number; paddingX?: number; paddingY?: number;
}
export interface ToastVisual {
  phase: ToastPhase; visible: boolean; scope: string; rawText: string; text: string; lines: string[];
  x: number; y: number; targetY: number; width: number; height: number;
  opacity: number; progress: number; offsetY: number; slideDistance: number;
  holdRemainingMs: number; reducedMotion: boolean; queueLength: number;
  fontSize: number; lineHeight: number;
}
export interface ToastTicket { scope: string; epoch: number }
export interface ToastEnqueueOptions { ticket?: ToastTicket; holdMs?: number; longHoldMs?: number; enterMs?: number; exitMs?: number }
export interface ToastDebugState {
  phase: ToastPhase; baseScope: string; modalScope: string | null; activeScope: string;
  queueLength: number; baseQueueLength: number; modalQueueLength: number; activeText: string;
  holdRemainingMs: number; reducedMotion: boolean; visible: boolean; entering: boolean;
}
export interface ReducedMotionEnv {
  __TIME_SURVIVAL_REDUCED_MOTION__?: boolean;
  matchMedia?: (query: string) => { matches?: boolean } | null;
}

export const TOAST_ENTER_MS = 120;
export const TOAST_EXIT_MS = 120;
export const TOAST_HOLD_MS = 2400;
export const TOAST_LONG_HOLD_MS = 3200;
export const TOAST_MERGE_MS = 500;
export const TOAST_MAX_QUEUE = 8;
export const TOAST_MAX_WIDTH = 620;
export const TOAST_MIN_WIDTH = 96;
export const TOAST_FONT_SIZE = 24;
export const TOAST_LINE_HEIGHT = 34;
export const TOAST_PADDING_X = 18;
export const TOAST_PADDING_Y = 10;
export const TOAST_TOP_GAP = 12;
export const TOAST_SIDE_MARGIN = 32;
/** Permanent read-only notification band (2 lines + breathing room) reserved below safeTop. */
export const TOAST_BAND_BASE_HEIGHT = 112;

const FULL_WIDTH_RANGES: ReadonlyArray<readonly [number, number]> = [
  [0x1100, 0x115f], [0x2e80, 0x303e], [0x3041, 0x33ff], [0x3400, 0x4dbf],
  [0x4e00, 0x9fff], [0xa000, 0xa4cf], [0xac00, 0xd7a3], [0xf900, 0xfaff],
  [0xfe30, 0xfe4f], [0xff00, 0xff60], [0xffe0, 0xffe6], [0x1f300, 0x1faff],
  [0x20000, 0x3fffd],
];

export function isFullWidthCodePoint(cp: number): boolean {
  for (let i = 0; i < FULL_WIDTH_RANGES.length; i += 1) {
    const r = FULL_WIDTH_RANGES[i];
    if (cp >= r[0] && cp <= r[1]) return true;
  }
  return false;
}

/** Conservative advance width in em units for the system UI font. */
export function glyphAdvanceEm(ch: string): number {
  const cp = ch.codePointAt(0) ?? 0;
  if (isFullWidthCodePoint(cp)) return 1;
  if (cp === 0x20 || cp === 0x09) return 0.32;
  if (cp === 0xa0) return 0.32;
  if (cp >= 0x30 && cp <= 0x39) return 0.58;
  if (cp >= 0x41 && cp <= 0x5a) return 0.68;
  if (cp >= 0x61 && cp <= 0x7a) return 0.56;
  if (cp >= 0x21 && cp <= 0x7e) return 0.5;
  if (cp >= 0x2000 && cp <= 0x206f) return 1;
  return 0.78;
}

export function measureLineEm(text: string): number {
  let em = 0;
  for (const ch of text) em += glyphAdvanceEm(ch);
  return em;
}

function splitLongToken(token: string, maxWidth: number, fontSize: number, out: string[]): string {
  let current = '';
  let currentW = 0;
  for (const ch of token) {
    const w = glyphAdvanceEm(ch) * fontSize;
    if (currentW + w > maxWidth && current.length > 0) {
      out.push(current);
      current = '';
      currentW = 0;
    }
    current += ch;
    currentW += w;
  }
  return current;
}

/** Explicit word/CJK-aware wrapping. Never truncates: returns every code point. */
export function wrapToastLines(text: string, maxWidth: number, fontSize = TOAST_FONT_SIZE): string[] {
  const safeWidth = Math.max(fontSize * 2, Math.floor(Number(maxWidth) || 0));
  const normalized = String(text ?? '').replace(/\r\n?/g, '\n').replace(/\t/g, '  ').trim();
  if (normalized.length === 0) return [''];
  const lines: string[] = [];
  const paragraphs = normalized.split('\n');
  for (let pi = 0; pi < paragraphs.length; pi += 1) {
    const paragraph = paragraphs[pi];
    if (paragraph.length === 0) { lines.push(''); continue; }
    const tokens: string[] = [];
    let word = '';
    for (const ch of paragraph) {
      const cp = ch.codePointAt(0) ?? 0;
      const wide = isFullWidthCodePoint(cp) || cp === 0x20;
      if (wide) {
        if (word) { tokens.push(word); word = ''; }
        tokens.push(ch);
      } else {
        word += ch;
      }
    }
    if (word) tokens.push(word);
    let current = '';
    let currentW = 0;
    for (const token of tokens) {
      const tw = measureLineEm(token) * fontSize;
      if (token === ' ') {
        if (current.length === 0) continue;
        if (currentW + tw <= safeWidth) { current += token; currentW += tw; }
        else { lines.push(current.trimEnd()); current = ''; currentW = 0; }
        continue;
      }
      if (currentW + tw <= safeWidth) {
        current += token; currentW += tw;
      } else if (tw <= safeWidth) {
        if (current.length > 0) { lines.push(current.trimEnd()); current = ''; currentW = 0; }
        current = token; currentW = tw;
      } else {
        if (current.length > 0) { lines.push(current.trimEnd()); current = ''; currentW = 0; }
        const remainder = splitLongToken(token, safeWidth, fontSize, lines);
        current = remainder; currentW = measureLineEm(remainder) * fontSize;
      }
    }
    lines.push(current.trimEnd());
  }
  return lines;
}

export function measureToast(text: string, options: ToastMeasureOptions & { viewportWidth?: number } = {}): ToastMetrics {
  const fontSize = options.fontSize ?? TOAST_FONT_SIZE;
  const lineHeight = options.lineHeight ?? Math.round(fontSize * TOAST_LINE_HEIGHT / TOAST_FONT_SIZE);
  const paddingX = options.paddingX ?? TOAST_PADDING_X;
  const paddingY = options.paddingY ?? TOAST_PADDING_Y;
  const viewportWidth = options.viewportWidth ?? 720;
  const defaultMax = Math.min(TOAST_MAX_WIDTH, viewportWidth - 2 * TOAST_SIDE_MARGIN);
  const maxWidth = Math.max(TOAST_MIN_WIDTH, Math.floor(options.maxWidth ?? defaultMax));
  const contentMax = Math.max(1, maxWidth - 2 * paddingX);
  const normalized = String(text ?? '').replace(/\r\n?/g, '\n').trim();
  const lines = wrapToastLines(normalized, contentMax, fontSize);
  let widestEm = 0;
  for (const line of lines) widestEm = Math.max(widestEm, measureLineEm(line));
  const width = Math.max(TOAST_MIN_WIDTH, Math.min(maxWidth, Math.ceil(widestEm * fontSize + 2 * paddingX)));
  const height = lines.length * lineHeight + 2 * paddingY;
  const plainLength = Array.from(normalized.replace(/\n/g, '')).length;
  const long = lines.length > 2 || plainLength > 52;
  return { width, height, lines, lineCount: lines.length, long, fontSize, lineHeight, paddingX, paddingY, maxWidth };
}

export function detectReducedMotion(env?: ReducedMotionEnv | null): boolean {
  const source = (env === undefined ? (globalThis as unknown as ReducedMotionEnv) : env);
  if (!source) return false;
  try {
    if (source.__TIME_SURVIVAL_REDUCED_MOTION__ === true) return true;
    if (typeof source.matchMedia === 'function') {
      const query = source.matchMedia('(prefers-reduced-motion: reduce)');
      return query?.matches === true;
    }
  } catch { /* capability missing: keep animation path */ }
  return false;
}

interface ActiveToast {
  id: number; text: string; phase: 'entering' | 'holding' | 'exiting'; elapsed: number;
  holdMs: number; holdOverride: number | null; longOverride: number | null; enterMs: number; exitMs: number;
}
interface QueuedToast {
  text: string; enterMs?: number; exitMs?: number; holdMs?: number; longHoldMs?: number;
}
interface ScopeState {
  epoch: number; queue: QueuedToast[]; active: ActiveToast | null;
  recentText: string | null; recentAt: number;
}

export class ToastController {
  private viewport: Required<ToastViewport> = { width: 720, height: 1280, safeTop: 0, safeBottom: 0 };
  private baseScope = '';
  private modalScope: string | null = null;
  private scopes = new Map<string, ScopeState>();
  private nextEpoch = 1;
  private nextId = 1;
  private reducedMotion = false;

  constructor(viewport?: ToastViewport) {
    if (viewport) this.setViewport(viewport);
  }

  setViewport(viewport: ToastViewport): void {
    const width = Number.isFinite(viewport.width) && viewport.width > 0 ? viewport.width : 720;
    const height = Number.isFinite(viewport.height) && viewport.height > 0 ? viewport.height : 1280;
    const safeTop = Math.max(0, Math.min(height * 0.3, Number(viewport.safeTop) || 0));
    const safeBottom = Math.max(0, Math.min(height * 0.3, Number(viewport.safeBottom) || 0));
    this.viewport = { width, height, safeTop, safeBottom };
  }

  getViewport(): Required<ToastViewport> { return { ...this.viewport }; }

  setReducedMotion(flag: boolean): void {
    this.reducedMotion = flag === true;
  }

  isReducedMotion(): boolean { return this.reducedMotion; }

  getBaseScope(): string { return this.baseScope; }
  getModalScope(): string | null { return this.modalScope; }
  getActiveScope(): string { return this.modalScope !== null ? this.modalScope : this.baseScope; }

  private ensureScope(scope: string): ScopeState {
    let state = this.scopes.get(scope);
    if (!state) {
      state = { epoch: this.nextEpoch, queue: [], active: null, recentText: null, recentAt: -Infinity };
      this.nextEpoch += 1;
      this.scopes.set(scope, state);
    }
    return state;
  }

  /** Switches the foreground route. A different route clears every old scope; same route with an open modal closes its modal scope. */
  setRouteScope(next: string, nowMs = 0): boolean {
    const key = String(next ?? '');
    let changed = false;
    if (key !== this.baseScope) {
      this.scopes.clear();
      this.modalScope = null;
      this.baseScope = key;
      this.ensureScope(key);
      changed = true;
    } else if (this.modalScope !== null) {
      this.scopes.delete(this.modalScope);
      this.modalScope = null;
      changed = true;
    }
    // Dedup timestamp is relative to the trimmed now; leaving it at 0 lets the first enqueue pass.
    void nowMs;
    return changed;
  }

  openModalScope(key: string): void {
    const next = String(key ?? '');
    if (this.modalScope === next) return;
    if (this.modalScope !== null) this.scopes.delete(this.modalScope);
    this.modalScope = next;
    this.ensureScope(next);
  }

  closeModalScope(key?: string): void {
    if (this.modalScope === null) return;
    if (key !== undefined && key !== this.modalScope) return;
    this.scopes.delete(this.modalScope);
    this.modalScope = null;
  }

  /** Clears all queues, animations and scopes (scene detach / hard reset). */
  reset(baseScope = ''): void {
    this.scopes.clear();
    this.modalScope = null;
    this.baseScope = baseScope;
    if (baseScope) this.ensureScope(baseScope);
  }

  clearScope(scope?: string): void {
    const target = scope ?? this.getActiveScope();
    const state = this.scopes.get(target);
    if (state) {
      // Invalidate in-flight tickets before dropping the queue so async work cannot revive this scope.
      state.epoch += 1;
      this.nextEpoch = Math.max(this.nextEpoch, state.epoch + 1);
      state.queue = []; state.active = null; state.recentText = null; state.recentAt = -Infinity;
    }
  }

  captureTicket(): ToastTicket {
    const scope = this.getActiveScope();
    const state = this.ensureScope(scope);
    return { scope, epoch: state.epoch };
  }

  private holdFor(text: string, holdOverride: number | null, longOverride: number | null): number {
    if (holdOverride !== null) return holdOverride;
    const metrics = measureToast(text, { viewportWidth: this.viewport.width });
    if (metrics.long) return longOverride !== null ? longOverride : TOAST_LONG_HOLD_MS;
    return TOAST_HOLD_MS;
  }

  private durationOr(value: number | undefined, fallback: number): number {
    return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : fallback;
  }

  private promote(scope: string): void {
    const state = this.ensureScope(scope);
    if (state.active || state.queue.length === 0) return;
    const item = state.queue.shift() as QueuedToast;
    const holdOverride = typeof item.holdMs === 'number' && Number.isFinite(item.holdMs) && item.holdMs >= 0 ? item.holdMs : null;
    const longOverride = typeof item.longHoldMs === 'number' && Number.isFinite(item.longHoldMs) && item.longHoldMs >= 0 ? item.longHoldMs : null;
    state.active = {
      id: this.nextId++, text: item.text, phase: 'entering', elapsed: 0,
      holdMs: this.holdFor(item.text, holdOverride, longOverride), holdOverride, longOverride,
      enterMs: this.durationOr(item.enterMs, TOAST_ENTER_MS), exitMs: this.durationOr(item.exitMs, TOAST_EXIT_MS),
    };
  }

  enqueue(text: string, nowMs: number, options: ToastEnqueueOptions = {}): ToastEnqueueResult {
    const normalized = String(text ?? '').replace(/\r\n?/g, '\n').replace(/\t/g, '  ').trim();
    if (normalized.length === 0) return 'empty';
    const activeScope = this.getActiveScope();
    if (options.ticket && (options.ticket.scope !== activeScope || options.ticket.epoch !== this.ensureScope(activeScope).epoch)) {
      return 'stale';
    }
    const state = this.ensureScope(activeScope);
    const now = Number.isFinite(nowMs) ? nowMs : 0;
    if (state.recentText === normalized && now - state.recentAt >= 0 && now - state.recentAt < TOAST_MERGE_MS) {
      return 'merged';
    }
    // Cap the whole scope queue including the currently displayed toast at 8.
    if (state.queue.length + (state.active ? 1 : 0) >= TOAST_MAX_QUEUE) return 'dropped';
    state.queue.push({
      text: normalized, enterMs: options.enterMs, exitMs: options.exitMs,
      holdMs: options.holdMs, longHoldMs: options.longHoldMs,
    });
    state.recentText = normalized;
    state.recentAt = now;
    if (!state.active) this.promote(activeScope);
    return 'queued';
  }

  /** Advances only the foreground scope using real elapsed milliseconds. */
  tick(dtMs: number): void {
    const scope = this.getActiveScope();
    const state = this.ensureScope(scope);
    if (!state.active) this.promote(scope);
    let remaining = Number.isFinite(dtMs) && dtMs > 0 ? dtMs : 0;
    let guard = 0;
    if (!state.active) return;
    // Apply new options to a freshly promoted item (promote runs with defaults).
    while (state.active && guard < 64) {
      guard += 1;
      const active = state.active;
      if (active.phase === 'entering') {
        const left = Math.max(0, active.enterMs - active.elapsed);
        if (remaining < left) { active.elapsed += remaining; remaining = 0; break; }
        remaining -= left;
        active.elapsed = 0;
        active.phase = 'holding';
        active.holdMs = this.holdFor(active.text, active.holdOverride, active.longOverride);
        if (remaining === 0) break;
        continue;
      }
      if (active.phase === 'holding') {
        const left = Math.max(0, active.holdMs - active.elapsed);
        if (remaining < left) { active.elapsed += remaining; remaining = 0; break; }
        remaining -= left;
        active.elapsed = 0;
        active.phase = 'exiting';
        if (remaining === 0) break;
        continue;
      }
      const left = Math.max(0, active.exitMs - active.elapsed);
      if (remaining < left) { active.elapsed += remaining; remaining = 0; break; }
      remaining -= left;
      state.active = null;
      this.promote(scope);
      // A suspended/background frame may only finish the toast it was showing.
      // Never carry its leftover budget into the next queued toast, even when that
      // item was promoted at the exact exit boundary.
      break;
    }
  }

  getVisual(): ToastVisual {
    const scope = this.getActiveScope();
    const state = this.scopes.get(scope);
    const active = state?.active ?? null;
    const queueLength = state ? state.queue.length : 0;
    const metrics = active
      ? measureToast(active.text, { viewportWidth: this.viewport.width })
      : measureToast('', { viewportWidth: this.viewport.width });
    const fontSize = metrics.fontSize;
    const lineHeight = metrics.lineHeight;
    const base = {
      scope, x: 0, width: metrics.width, height: metrics.height, fontSize, lineHeight,
      reducedMotion: this.reducedMotion, queueLength,
    };
    if (!active) {
      return {
        ...base, phase: 'hidden', visible: false, rawText: '', text: '', lines: [],
        y: 0, targetY: 0, opacity: 0, progress: 0, offsetY: 0, slideDistance: 0, holdRemainingMs: 0,
      };
    }
    const H = this.viewport.height;
    const topGap = TOAST_TOP_GAP;
    const toastTop = this.viewport.safeTop + topGap;
    const targetY = H / 2 - toastTop - metrics.height / 2;
    // Start with the whole toast above y=0 screen top, i.e. outside the safe region and band.
    const slideDistance = toastTop + metrics.height;
    const wrapped = metrics.lines.join('\n');
    let offsetY = 0;
    let opacity = 1;
    let progress = 1;
    let holdRemainingMs = 0;
    if (active.phase === 'entering') {
      const dur = Math.max(0, active.enterMs);
      const p = dur <= 0 ? 1 : Math.max(0, Math.min(1, active.elapsed / dur));
      const eased = 1 - Math.pow(1 - p, 4);
      progress = p;
      opacity = eased;
      offsetY = this.reducedMotion ? 0 : (1 - eased) * slideDistance;
    } else if (active.phase === 'holding') {
      progress = active.holdMs <= 0 ? 1 : Math.max(0, Math.min(1, active.elapsed / active.holdMs));
      holdRemainingMs = Math.max(0, active.holdMs - active.elapsed);
      offsetY = 0;
      opacity = 1;
    } else {
      const dur = Math.max(0, active.exitMs);
      const p = dur <= 0 ? 1 : Math.max(0, Math.min(1, active.elapsed / dur));
      const eased = p * p;
      progress = p;
      opacity = 1 - eased;
      offsetY = this.reducedMotion ? 0 : eased * slideDistance;
      holdRemainingMs = 0;
    }
    return {
      ...base, phase: active.phase, visible: true, rawText: active.text, text: wrapped, lines: metrics.lines,
      y: targetY + offsetY, targetY, opacity, progress, offsetY, slideDistance, holdRemainingMs,
    };
  }

  /** Total top inset (safeTop included) that page HUD, header, body and modal actions must clear. */
  getReservedBandHeight(): number {
    const visual = this.getVisual();
    const base = this.viewport.safeTop + TOAST_BAND_BASE_HEIGHT;
    if (!visual.visible) return base;
    return Math.max(base, this.viewport.safeTop + TOAST_TOP_GAP + visual.height + 12);
  }

  getDebugState(): ToastDebugState {
    const scope = this.getActiveScope();
    const state = this.scopes.get(scope);
    const baseState = this.scopes.get(this.baseScope);
    const modalState = this.modalScope !== null ? this.scopes.get(this.modalScope) : undefined;
    const visual = this.getVisual();
    return {
      phase: visual.phase, baseScope: this.baseScope, modalScope: this.modalScope, activeScope: scope,
      queueLength: state ? state.queue.length : 0,
      baseQueueLength: baseState ? baseState.queue.length : 0,
      modalQueueLength: modalState ? modalState.queue.length : 0,
      activeText: visual.visible ? visual.rawText : '',
      holdRemainingMs: visual.holdRemainingMs, reducedMotion: this.reducedMotion,
      visible: visual.visible, entering: visual.phase === 'entering',
    };
  }
}
