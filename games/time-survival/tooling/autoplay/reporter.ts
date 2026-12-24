/** Append-only audit reporter: events.jsonl, screenshots and a final summary.json. Node-only; no Playwright runtime import. */
import { appendFile, mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';

// Playwright transpiles tooling imports to CommonJS (where __dirname exists); Vitest runs this as ESM.
// Avoid import.meta so the same reporter works in both real-browser specs and unit tests.
const HERE = typeof __dirname === 'string' ? __dirname : path.resolve(process.cwd(), 'tooling', 'autoplay');
export const PACKAGE_ROOT = path.resolve(HERE, '..', '..');
export const DEFAULT_REPORT_ROOT = path.join(PACKAGE_ROOT, 'tooling', 'reports', 'autoplay');

export interface ScreenshotTarget {
  screenshot(options: { path: string; type?: 'png'; caret?: 'hide' | 'initial'; timeout?: number }): Promise<unknown>;
}

export interface AuditEvent {
  seq: number;
  at: string;
  wallMs: number;
  kind: string;
  data?: Record<string, unknown>;
}

export interface ReporterOptions {
  outDir?: string;
  runId?: string;
  rootDir?: string;
  meta?: Record<string, unknown>;
}

export function makeRunId(prefix = 'run'): string {
  const d = new Date();
  const p = (n: number, w = 2) => String(n).padStart(w, '0');
  const stamp = d.getFullYear() + p(d.getMonth() + 1) + p(d.getDate()) + '-' + p(d.getHours()) + p(d.getMinutes()) + p(d.getSeconds());
  const rand = Math.random().toString(36).slice(2, 7);
  return prefix + '-' + stamp + '-' + rand;
}

export function sanitizeFilePart(name: string): string {
  return String(name).replace(/[^A-Za-z0-9._-]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 80) || 'shot';
}

export class RunReporter {
  readonly outDir: string;
  readonly runId: string;
  readonly eventsPath: string;
  readonly summaryPath: string;
  readonly screenshotsDir: string;
  private seq = 0;
  private startedAtMs: number;
  private screenshots: string[] = [];
  private writeChain: Promise<void> = Promise.resolve();
  private dirReady: Promise<void>;

  constructor(opts: ReporterOptions = {}) {
    this.runId = opts.runId ?? makeRunId('autoplay');
    const root = opts.rootDir ?? DEFAULT_REPORT_ROOT;
    this.outDir = opts.outDir ?? path.join(root, this.runId);
    this.eventsPath = path.join(this.outDir, 'events.jsonl');
    this.summaryPath = path.join(this.outDir, 'summary.json');
    this.screenshotsDir = path.join(this.outDir, 'screenshots');
    this.startedAtMs = Date.now();
    this.dirReady = mkdir(this.screenshotsDir, { recursive: true }).then(() => undefined);
    this.dirReady.catch(() => undefined);
  }

  async init(): Promise<void> {
    await this.dirReady;
    await writeFile(this.eventsPath, '', 'utf8');
  }

  /** Append one JSONL line immediately (persisted even if the run later crashes). */
  event(kind: string, data?: Record<string, unknown>): Promise<void> {
    const ev: AuditEvent = { seq: ++this.seq, at: new Date().toISOString(), wallMs: Date.now() - this.startedAtMs, kind };
    if (data !== undefined) ev.data = data;
    let line: string;
    try { line = JSON.stringify(ev) + '\n'; } catch { line = JSON.stringify({ seq: ev.seq, at: ev.at, wallMs: ev.wallMs, kind, data: { serializationError: true } }) + '\n'; }
    this.writeChain = this.writeChain.then(() => appendFile(this.eventsPath, line, 'utf8')).catch(() => undefined);
    return this.writeChain;
  }

  /** Capture a PNG under screenshots/ and record it in the event log. */
  async screenshot(target: ScreenshotTarget, name: string): Promise<string> {
    await this.dirReady;
    const file = path.join(this.screenshotsDir, sanitizeFilePart(name).replace(/\.png$/i, '') + '.png');
    await target.screenshot({ path: file, type: 'png', caret: 'hide', timeout: 15000 });
    this.screenshots.push(file);
    await this.event('screenshot', { name: path.basename(file) });
    return file;
  }

  listScreenshots(): string[] { return [...this.screenshots]; }
  elapsedMs(): number { return Date.now() - this.startedAtMs; }

  /** Write summary.json (replaces any previous summary). */
  async writeSummary(summary: Record<string, unknown>): Promise<string> {
    await this.dirReady;
    await this.writeChain;
    const payload = { runId: this.runId, outDir: this.outDir, startedAt: new Date(this.startedAtMs).toISOString(), finishedAt: new Date().toISOString(), wallMs: this.elapsedMs(), events: this.seq, screenshots: this.listScreenshots().map(p => path.relative(this.outDir, p).replace(/\\/g, '/')), ...summary };
    await writeFile(this.summaryPath, JSON.stringify(payload, null, 2) + '\n', 'utf8');
    return this.summaryPath;
  }
}

export interface ViewerAuditInput {
  canvas: { x: number; y: number; width: number; height: number } | null;
  viewport: { cssWidth: number; cssHeight: number; width: number; height: number; scale: number; safeTop: number; safeBottom: number; presented: boolean };
  checks: { name: string; pass: boolean; detail?: string }[];
}
/** Summarize responsive layout invariants for audit output. */
export function auditLayout(input: ViewerAuditInput): Record<string, unknown> {
  const vp = input.viewport;
  // Portrait (width/height <= 0.75): fill width, dynamic logical height clamped 960..1900.
  // Non-portrait: fitted presentation of the 720x1280 reference stage centered in CSS pixels.
  const expectPresented = vp.cssWidth / Math.max(1, vp.cssHeight) > 0.75;
  const expectedScale = expectPresented ? Math.min(vp.cssWidth / 720, vp.cssHeight / 1280) : vp.cssWidth / 720;
  const expectedLogicalH = expectPresented ? 1280 : Math.min(1900, Math.max(960, vp.cssHeight / Math.max(1e-6, expectedScale)));
  const logicalH = vp.scale > 0 ? vp.cssHeight / vp.scale : 0;
  const info = {
    canvasFillsCss: Boolean(input.canvas && Math.abs(input.canvas.width - vp.cssWidth) <= 1.5 && Math.abs(input.canvas.height - vp.cssHeight) <= 1.5),
    logicalWidthOk: vp.width === 720,
    logicalHeightOk: vp.height >= 960 && vp.height <= 1900,
    presentedMatchesAspect: vp.presented === expectPresented,
    logicalHeightMatchesMode: Math.abs((expectPresented ? logicalH : vp.height) - expectedLogicalH) <= 2,
    // Name kept for reports/tests; checks the mode-appropriate expected scale (width-only portrait, fit for presented).
    scaleMatchesWidth: Math.abs(vp.scale - expectedScale) <= 0.005,
    safeAreaSane: vp.safeTop >= 24 && vp.safeTop <= 180 && vp.safeBottom >= 16 && vp.safeBottom <= 120,
  };
  const allChecks = [...input.checks, ...Object.entries(info).map(([name, pass]) => ({ name: 'layout.' + name, pass }))];
  return { viewport: vp, canvas: input.canvas, info, checks: allChecks, pass: allChecks.every(c => c.pass) };
}
