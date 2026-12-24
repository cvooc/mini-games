/**
 * Real-browser autoplay driver for the Cocos Web build of time-survival.
 *
 * Safety: this driver only uses real pointer/touch input through the browser and reads
 * __TIME_SURVIVAL__.getState()/getHitRegions()/getObservation() as observation.
 * It never calls startSolo/dev* (and installs a guard that throws/logs if anything tries).
 * The full S01 run uses the natural 600s clock with no time acceleration/skip of any kind.
 */
import type { Page } from 'playwright';
import type { AppState, BattleObservation, HitRegion, ObservedCard, ObservedResult, Vec2, ViewportState } from './types';
import {
  clientToLogical, inJoystickArea, joystickBase, joystickTarget, logicalToClient,
  regionTapPoint, regionVisibleFraction, resolveGeometry, type Geometry,
} from './geometry';
import { chooseAim, chooseBattleMove, headingStaysOnWalkable, hpRatioOf, quantizeDir8, rankCards, shouldRetarget, type MoveOptions, type MoveMode, type WalkRect } from './policy';
import { OnlineWallLearner } from './navigation';
import { solidHeadingAllowed, type SolidObstacle } from './solids';
import { RunReporter, auditLayout as summarizeLayout, sanitizeFilePart } from './reporter';

export type TransportKind = 'mouse' | 'touch';

export interface PointerTransport {
  readonly kind: TransportKind;
  down(p: Vec2): Promise<void>;
  move(p: Vec2): Promise<void>;
  up(): Promise<void>;
  tap(p: Vec2, holdMs: number): Promise<void>;
}

class MouseTransport implements PointerTransport {
  readonly kind = 'mouse' as const;
  constructor(private readonly page: Page) {}
  async down(p: Vec2): Promise<void> { await this.page.mouse.move(p.x, p.y); await this.page.mouse.down(); }
  async move(p: Vec2): Promise<void> { await this.page.mouse.move(p.x, p.y, { steps: 1 }); }
  async up(): Promise<void> { await this.page.mouse.up(); }
  async tap(p: Vec2, holdMs: number): Promise<void> {
    await this.page.mouse.move(p.x, p.y);
    await this.page.mouse.down();
    await this.page.waitForTimeout(Math.max(10, holdMs));
    await this.page.mouse.up();
  }
}

/** Real touch input through Chromium CDP touch events, which the browser turns into pointer/touch events. */
class TouchTransport implements PointerTransport {
  readonly kind = 'touch' as const;
  private cdp: any = null;
  constructor(private readonly page: Page) {}
  private async client(): Promise<any> {
    if (this.cdp) return this.cdp;
    const ctx = this.page.context();
    const newCDP = (ctx as unknown as { newCDPSession?: (p: Page) => Promise<any> }).newCDPSession;
    if (typeof newCDP !== 'function') throw new Error('TouchTransport requires Chromium CDP (newCDPSession unavailable)');
    this.cdp = await newCDP.call(ctx, this.page);
    return this.cdp;
  }
  private async send(type: 'touchStart' | 'touchMove' | 'touchEnd', points: Array<Record<string, number>>): Promise<void> {
    const cdp = await this.client();
    await cdp.send('Input.dispatchTouchEvent', { type, touchPoints: points });
  }
  async down(p: Vec2): Promise<void> { await this.send('touchStart', [{ x: p.x, y: p.y, id: 1, radiusX: 4, radiusY: 4, force: 1 }]); }
  async move(p: Vec2): Promise<void> { await this.send('touchMove', [{ x: p.x, y: p.y, id: 1, radiusX: 4, radiusY: 4, force: 1 }]); }
  async up(): Promise<void> { await this.send('touchEnd', []); }
  async tap(p: Vec2, holdMs: number): Promise<void> {
    await this.send('touchStart', [{ x: p.x, y: p.y, id: 1, radiusX: 4, radiusY: 4, force: 1 }]);
    await this.page.waitForTimeout(Math.max(10, holdMs));
    await this.send('touchEnd', []);
  }
}

export interface AutoplayOptions {
  reporter: RunReporter;
  transport?: TransportKind;
  route?: string;
  stageId?: string;
  heroId?: string;
  /** Maximum wall time for the whole run once battle starts (default 14 min, enough for the 600s S01 limit in real time). */
  maxWallMs?: number;
  controlIntervalMs?: number;
  heartbeatMs?: number;
  screenshotIntervalMs?: number;
  /** Hold duration for taps (real pointer down -> up). */
  tapHoldMs?: number;
  pollMs?: number;
  /** Require read-only observation while running (set true for the full run). */
  requireObservation?: boolean;
  moveOptions?: MoveOptions;
  /** Research opt-in: feed online motion-learned contacts into soft wall risk (default off). */
  onlineWallRisk?: boolean;
  /** Research opt-in: hard heading guard using learned contacts only, independent of soft wall risk (default off). */
  wallGuard?: boolean;
  /** Static walkable-ground rectangles from the stage map; prevents steering into interior map walls. Candidate is opt-in until approved. */
  walkRects?: readonly WalkRect[];
  /** Explicit static solid colliders in runtime world-centre coordinates. Opt-in; policy hard-filters swept headings when supplied. */
  solidObstacles?: readonly SolidObstacle[];
}

export interface DriverClockAudit {
  runningWallMs: number;
  gameAdvanceMs: number;
  maxInstantRatio: number;
  maxSampleGameDeltaMs: number;
  maxSampleWallDeltaMs: number;
  maxGapIgnored: number;
  /** Per-interval observed sim-time/wall-time ratios for distribution-based real-time auditing. */
  sampleRatios: number[];
}

export interface UpgradeLogEntry {
  n: number;
  wallMs: number;
  gameTime: number | null;
  hpRatio: number;
  weaponCount: number;
  passiveCount: number;
  pendingBefore: number | null;
  chosenIndex: number;
  chosenKey: string;
  chosenTitle: string;
  chosenKind: string;
  chosenScore: number;
  chosenReason: string;
  options: Array<{ index: number; key: string; title: string; kind: string; tag: string | null; score: number; reason: string; chosen: boolean }>;
}

export interface ChestLogEntry {
  n: number;
  wallMs: number;
  gameTime: number | null;
  chestResult: unknown;
}

export interface DriverStats {
  transport: TransportKind;
  screenshots: number;
  taps: number;
  joystickStarts: number;
  joystickMoves: number;
  joystickReleases: number;
  modalTaps: number;
  upgradeTapRetries: number;
  upgradesChosen: number;
  upgradeLog: UpgradeLogEntry[];
  chestsConfirmed: number;
  chestLog: ChestLogEntry[];
  deathOffers: number;
  deathGiveUps: number;
  modalsDismissed: number;
  pauseResumes: number;
  heartbeats: number;
  modes: Record<string, number>;
  wallContactsLearned: number;
  aimTicks: number;
  aimStrikes: number;
  movedDistance: number;
  movingTicks: number;
  movementConfirmed: boolean;
  firstMoveAtWallMs: number | null;
  attackEvidence: string | null;
  attackEvidenceAtWallMs: number | null;
  kills: number;
  level: number | null;
  gold: number;
  maxEnemiesObserved: number;
  hpRatioMin: number;
  gameTimeStart: number | null;
  gameTimeLast: number | null;
  gameTimeMax: number;
  bossSeenAtTime: number | null;
  lowHpFirstAtTime: number | null;
  weapons: string[];
  passives: string[];
  playerPos: { x: number; y: number } | null;
  lastHeartbeat: Record<string, unknown> | null;
  lastError: string | null;
  clock: DriverClockAudit;
  result: ObservedResult | null;
}

export interface AutoplayOutcome {
  outcome: 'victory' | 'failed';
  wallMs: number;
  gameTime: number;
  finalState: AppState | null;
  result: ObservedResult | null;
}

export interface RegionTarget { region: HitRegion; point: Vec2; geom: Geometry; state: AppState; before: { ui: string | null; modal: string | null; runStatus: string | null }; }

function finiteNumber(n: unknown): n is number { return typeof n === 'number' && Number.isFinite(n); }
function round(n: number, digits = 2): number { const m = 10 ** digits; return Math.round(n * m) / m; }
function slimState(s: AppState): Record<string, unknown> {
  return {
    ready: s.ready, bootDone: s.bootDone, ui: s.ui, modal: s.modal, modalVariant: s.modalVariant ?? null,
    runStatus: s.runStatus ?? null, time: finiteNumber(s.time) ? round(s.time, 2) : s.time ?? null,
    hp: s.player ? round(s.player.hp, 1) : null, maxHp: s.player ? round(s.player.maxHp, 1) : null,
    enemies: s.enemies ?? null, level: s.level ?? s.player?.level ?? null, kills: s.kills ?? null, gold: s.gold ?? null,
    cards: s.cards ?? null, chest: s.chest ?? null, deathOffer: s.deathOffer ?? null, error: s.error ?? null,
    stageId: s.stageId ?? null, heroId: s.heroId ?? null, viewport: s.viewport,
  };
}
function cardsSignature(cards: ObservedCard[] | undefined): string {
  if (!Array.isArray(cards) || cards.length === 0) return '';
  return cards.map(c => [c.key, c.kind, c.itemId ?? '', c.title ?? '', c.tag ?? ''].join('|')).join('||');
}
function normalizeRegions(raw: unknown): HitRegion[] {
  const arr = Array.isArray(raw) ? raw : (raw && typeof raw === 'object' && Array.isArray((raw as { regions?: unknown[] }).regions) ? (raw as { regions: unknown[] }).regions : []);
  const out: HitRegion[] = [];
  for (const x of arr) {
    if (!x || typeof x !== 'object') continue;
    const r = x as Partial<HitRegion>;
    if (typeof r.id !== 'string' || !finiteNumber(r.x) || !finiteNumber(r.y) || !finiteNumber(r.w) || !finiteNumber(r.h)) continue;
    out.push({ id: r.id, x: r.x, y: r.y, w: r.w, h: r.h, cx: finiteNumber(r.cx) ? r.cx : r.x + r.w / 2, cy: finiteNumber(r.cy) ? r.cy : r.y + r.h / 2 });
  }
  return out;
}
function isUpgradeState(s: AppState): boolean { return s.runStatus === 'upgrade' || s.ui === 'UI14'; }

export class AutoplayDriver {
  readonly page: Page;
  readonly reporter: RunReporter;
  readonly transport: PointerTransport;
  readonly transportKind: TransportKind;
  readonly route: string;
  readonly stageId: string;
  readonly heroId: string;
  private readonly canvas = () => this.page.locator('#time-survival-canvas');

  readonly controlIntervalMs: number;
  readonly heartbeatMs: number;
  readonly screenshotIntervalMs: number;
  readonly tapHoldMs: number;
  readonly pollMs: number;
  readonly moveOptions: MoveOptions;
  private requireObservation = true;
  private navDone = false;
  private observationSeen = false;

  private held = false;
  private heldBase: Vec2 | null = null;
  private heldDir: Vec2 | null = null;
  private heldAt = 0;
  private lastSteerAt = 0;
  private heldGeomSig = '';
  private geomSig = '';
  private lastGeometry: Geometry | null = null;
  private lastRect: { x: number; y: number; width: number; height: number } | null = null;

  private lastState: AppState | null = null;
  private lastObs: BattleObservation | null = null;
  private lastFinalState: AppState | null = null;
  private lastOutcome: 'idle' | 'running' | 'victory' | 'failed' | 'deadline' | 'error' = 'idle';
  private lastError: string | null = null;
  private lastPlayerPos: Vec2 | null = null;
  private lastPlayerPosWall = 0;
  private readonly wallLearner = new OnlineWallLearner();
  private readonly onlineWallRisk: boolean;
  private readonly wallGuard: boolean;
  private readonly walkRects?: readonly WalkRect[];
  private readonly solidObstacles?: readonly SolidObstacle[];
  private homeAnchor: Vec2 | null = null;
  private prevSteerDir: Vec2 | null = null;
  private orbitSign = 1;
  private guardedFunctions: string[] = [];

  readonly stats: DriverStats = {
    transport: 'mouse', screenshots: 0, taps: 0, joystickStarts: 0, joystickMoves: 0, joystickReleases: 0,
    modalTaps: 0, upgradeTapRetries: 0, upgradesChosen: 0, upgradeLog: [], chestsConfirmed: 0, chestLog: [],
    deathOffers: 0, deathGiveUps: 0, modalsDismissed: 0, pauseResumes: 0, heartbeats: 0, modes: {},
    movedDistance: 0, movingTicks: 0, movementConfirmed: false, firstMoveAtWallMs: null, wallContactsLearned: 0, aimTicks: 0, aimStrikes: 0,
    attackEvidence: null, attackEvidenceAtWallMs: null, kills: 0, level: null, gold: 0, maxEnemiesObserved: 0,
    hpRatioMin: 1, gameTimeStart: null, gameTimeLast: null, gameTimeMax: 0, bossSeenAtTime: null,
    lowHpFirstAtTime: null, weapons: [], passives: [], playerPos: null, lastHeartbeat: null, lastError: null,
    clock: { runningWallMs: 0, gameAdvanceMs: 0, maxInstantRatio: 0, maxSampleGameDeltaMs: 0, maxSampleWallDeltaMs: 0, maxGapIgnored: 0, sampleRatios: [] },
    result: null,
  };

  constructor(page: Page, options: AutoplayOptions) {
    if (!options || !options.reporter) throw new Error('AutoplayDriver requires options.reporter');
    this.page = page;
    this.reporter = options.reporter;
    this.transportKind = options.transport ?? 'mouse';
    this.transport = this.transportKind === 'touch' ? new TouchTransport(page) : new MouseTransport(page);
    this.stats.transport = this.transportKind;
    this.route = options.route ?? '/';
    this.stageId = options.stageId ?? 'S01';
    this.heroId = options.heroId ?? 'C01';
    this.controlIntervalMs = options.controlIntervalMs ?? 70;
    this.heartbeatMs = options.heartbeatMs ?? 1000;
    this.screenshotIntervalMs = options.screenshotIntervalMs ?? 120000;
    this.tapHoldMs = options.tapHoldMs ?? 70;
    this.pollMs = options.pollMs ?? 45;
    this.moveOptions = options.moveOptions ?? {};
    this.requireObservation = options.requireObservation ?? false;
    this.onlineWallRisk = options.onlineWallRisk === true;
    this.wallGuard = options.wallGuard === true;
    this.walkRects = options.walkRects;
    this.solidObstacles = options.solidObstacles;
  }

  // ---------------------------------------------------------------- read-only observation
  async getState(): Promise<AppState> {
    const s = await this.page.evaluate(() => {
      const h = (window as unknown as { __TIME_SURVIVAL__?: { getState?: () => unknown } }).__TIME_SURVIVAL__;
      if (!h || typeof h.getState !== 'function') throw new Error('__TIME_SURVIVAL__.getState is unavailable');
      return h.getState();
    });
    this.lastState = s as AppState;
    return s as AppState;
  }

  async getHitRegions(): Promise<HitRegion[]> {
    const raw = await this.page.evaluate(() => {
      const h = (window as unknown as { __TIME_SURVIVAL__?: { getHitRegions?: () => unknown } }).__TIME_SURVIVAL__;
      if (!h || typeof h.getHitRegions !== 'function') throw new Error('__TIME_SURVIVAL__.getHitRegions is unavailable');
      return h.getHitRegions();
    });
    return normalizeRegions(raw);
  }

  async getObservation(): Promise<BattleObservation | null> {
    const raw = await this.page.evaluate(() => {
      const h = (window as unknown as { __TIME_SURVIVAL__?: { getObservation?: () => unknown } }).__TIME_SURVIVAL__;
      if (!h || typeof h.getObservation !== 'function') return null;
      return h.getObservation();
    });
    if (!raw || typeof raw !== 'object') return null;
    const o = raw as { snapshot?: unknown; battle?: unknown; observation?: unknown };
    const candidates = [o.snapshot, o.battle, o.observation, raw];
    const found = candidates.find(c => c && typeof c === 'object' && ('player' in (c as object) || 'enemies' in (c as object) || 'cards' in (c as object)));
    if (!found) return null;
    this.observationSeen = true;
    return found as BattleObservation;
  }

  async getDebug(): Promise<unknown> {
    return this.page.evaluate(() => {
      const h = (window as unknown as { __TIME_SURVIVAL__?: { getDebug?: () => unknown } }).__TIME_SURVIVAL__;
      return h && typeof h.getDebug === 'function' ? h.getDebug() : null;
    });
  }

  /** Guard forbidden dev-prefixed and startSolo helpers on the page so accidental use fails and is recorded. Read-only methods stay intact. */
  async installCheatGuard(): Promise<string[]> {
    const guarded = await this.page.evaluate(() => {
      const w = window as unknown as { __TIME_SURVIVAL__?: Record<string, unknown>; __AUTOPLAY_AUDIT__?: { guarded: string[]; cheatAttempts: string[] } };
      const h = w.__TIME_SURVIVAL__;
      if (!h) throw new Error('__TIME_SURVIVAL__ missing while installing guard');
      const audit = w.__AUTOPLAY_AUDIT__ ?? (w.__AUTOPLAY_AUDIT__ = { guarded: [], cheatAttempts: [] });
      for (const key of Object.keys(h)) {
        if (!(key === 'startSolo' || key.startsWith('dev'))) continue;
        if (typeof h[key] !== 'function') continue;
        if (!audit.guarded.includes(key)) {
          h[key] = function guardedForbidden(this: unknown, ..._args: unknown[]): never {
            audit.cheatAttempts.push(key);
            throw new Error('autoplay read-only guard: ' + key + ' is forbidden');
          };
          audit.guarded.push(key);
        }
      }
      return audit.guarded.slice();
    });
    this.guardedFunctions = Array.isArray(guarded) ? guarded : [];
    await this.reporter.event('cheat_guard_installed', { guardedFunctions: this.guardedFunctions });
    return this.guardedFunctions;
  }

  async getCheatAttempts(): Promise<string[]> {
    try {
      return await this.page.evaluate(() => {
        const w = window as unknown as { __AUTOPLAY_AUDIT__?: { cheatAttempts?: unknown } };
        const a = w.__AUTOPLAY_AUDIT__;
        return a && Array.isArray(a.cheatAttempts) ? a.cheatAttempts.slice() : [];
      });
    } catch { return []; }
  }

  /** Screenshot helper: increments audit counter and records file name without aborting the run if capture fails. */
  async capture(name: string): Promise<string | null> {
    try {
      const p = await this.reporter.screenshot(this.page, name);
      this.stats.screenshots++;
      return p;
    } catch (e) {
      await this.reporter.event('screenshot_failed', { name, message: e instanceof Error ? e.message : String(e) });
      return null;
    }
  }

  /** Logical geometry resolved from live state + canvas bounding rect (after layout settles). */
  async geometryFor(state?: AppState): Promise<Geometry> {
    const st = state ?? await this.getState();
    const rect = await this.canvas().boundingBox();
    if (!rect || rect.width <= 0 || rect.height <= 0) throw new Error('time-survival canvas bounding box unavailable');
    const g = resolveGeometry(st.viewport as ViewportState, { x: rect.x, y: rect.y, width: rect.width, height: rect.height });
    const sig = [g.viewport.cssWidth, g.viewport.cssHeight, g.viewport.width, g.viewport.height, g.viewport.scale, g.viewport.safeTop, g.viewport.safeBottom, g.viewport.presented ? 1 : 0,
      rect.x, rect.y, rect.width, rect.height].map(v => typeof v === 'number' ? Math.round(v * 1000) / 1000 : v).join('|');
    this.lastGeometry = g;
    this.lastRect = { x: rect.x, y: rect.y, width: rect.width, height: rect.height };
    this.geomSig = sig;
    return g;
  }

  /** Layout audit for responsive tests and reports. */
  async auditLayout(expectedRegions: string[] = [], extraChecks: Array<{ name: string; pass: boolean; detail?: string }> = []): Promise<Record<string, unknown>> {
    const state = await this.getState();
    const geom = await this.geometryFor(state);
    const regions = await this.getHitRegions();
    const checks = [...extraChecks];
    for (const id of expectedRegions) {
      const r = regions.find(x => x.id === id);
      const frac = r ? regionVisibleFraction(r, geom) : 0;
      checks.push({ name: 'region.' + id, pass: Boolean(r && frac > 0.6), detail: r ? 'visible=' + round(frac, 2) : 'missing' });
    }
    const summary = summarizeLayout({
      canvas: this.lastRect,
      viewport: state.viewport,
      checks,
    });
    return {
      ...summary,
      regions: regions.map(r => ({ id: r.id, x: round(r.x, 1), y: round(r.y, 1), w: round(r.w, 1), h: round(r.h, 1), visibleFraction: round(regionVisibleFraction(r, geom), 2) })),
      geometry: { scale: round(geom.scale, 4), offsetX: round(geom.offsetX, 2), offsetY: round(geom.offsetY, 2), cssScaleX: round(geom.cssScaleX, 4), cssScaleY: round(geom.cssScaleY, 4), visibleLogical: geom.visibleLogical },
    };
  }

  // ---------------------------------------------------------------- waiting / tapping
  async waitForState(predicate: (s: AppState) => boolean, label: string, timeoutMs = 8000): Promise<AppState> {
    const start = Date.now();
    let last: AppState | null = null;
    let lastErr = '';
    while (Date.now() - start < timeoutMs) {
      try { last = await this.getState(); if (predicate(last)) return last; lastErr = ''; }
      catch (e) { lastErr = e instanceof Error ? e.message : String(e); }
      await this.page.waitForTimeout(this.pollMs);
    }
    let ids = '';
    try { ids = (await this.getHitRegions()).map(r => r.id).slice(0, 30).join(','); } catch { /* ignore */ }
    await this.capture('error_wait_' + sanitizeFilePart(label));
    throw new Error('waitForState(' + label + ') timeout ' + timeoutMs + 'ms; state=' + (last ? JSON.stringify(slimState(last)) : 'null') + '; regions=' + ids + (lastErr ? '; lastErr=' + lastErr : ''));
  }

  async waitForRegion(id: string, timeoutMs = 5000): Promise<RegionTarget> {
    const start = Date.now();
    let lastIds: string[] = [];
    let last: AppState | null = null;
    while (Date.now() - start < timeoutMs) {
      last = await this.getState();
      const geom = await this.geometryFor(last);
      const regions = await this.getHitRegions();
      lastIds = regions.map(r => r.id);
      const r = regions.find(x => x.id === id);
      if (r) {
        const point = regionTapPoint(r, geom, 4);
        if (point) return { region: r, point, geom, state: last, before: { ui: last.ui, modal: last.modal, runStatus: last.runStatus ?? null } };
      }
      await this.page.waitForTimeout(this.pollMs);
    }
    await this.capture('error_region_' + sanitizeFilePart(id));
    throw new Error('waitForRegion(' + id + ') timeout ' + timeoutMs + 'ms; state=' + (last ? JSON.stringify(slimState(last)) : 'null') + '; regions=' + lastIds.join(','));
  }

  /**
   * Real pointer/touch tap on the declared center of a hit region, converted from logical
   * coordinates through canvas rect + live viewport (never hard-coded pixels).
   */
  async tapRegion(id: string, opts: { timeoutMs?: number; settleMs?: number; required?: boolean; inset?: number; holdMs?: number } = {}): Promise<RegionTarget | null> {
    const timeoutMs = opts.timeoutMs ?? 5000;
    const settleMs = opts.settleMs ?? 140;
    const inset = opts.inset ?? 4;
    const required = opts.required ?? true;
    const holdMs = opts.holdMs ?? this.tapHoldMs;
    const start = Date.now();
    let lastIds: string[] = [];
    let last: AppState | null = null;
    for (;;) {
      last = await this.getState();
      const geom = await this.geometryFor(last);
      const regions = await this.getHitRegions();
      lastIds = regions.map(r => r.id);
      const r = regions.find(x => x.id === id);
      if (r) {
        const point = regionTapPoint(r, geom, inset);
        if (point) {
          if (this.held) await this.releaseJoystick('before_tap_' + id);
          const before = { ui: last.ui, modal: last.modal, runStatus: last.runStatus ?? null };
          await this.transport.tap(point, holdMs);
          this.stats.taps++;
          const logical = clientToLogical(point, geom);
          await this.reporter.event('tap', {
            id, holdMs, client: { x: round(point.x, 1), y: round(point.y, 1) }, logical: { x: round(logical.x, 1), y: round(logical.y, 1) },
            region: { x: round(r.x, 1), y: round(r.y, 1), w: round(r.w, 1), h: round(r.h, 1) },
            before, transport: this.transportKind,
          });
          if (settleMs > 0) await this.page.waitForTimeout(settleMs);
          return { region: r, point, geom, state: last, before };
        }
      }
      if (Date.now() - start >= timeoutMs) {
        if (!required) return null;
        await this.capture('error_tap_' + sanitizeFilePart(id));
        throw new Error('tapRegion(' + id + ') not tappable within ' + timeoutMs + 'ms; state=' + (last ? JSON.stringify(slimState(last)) : 'null') + '; regions=' + lastIds.join(','));
      }
      await this.page.waitForTimeout(this.pollMs);
    }
  }

  /** Tap a region repeatedly until a state predicate holds (handles lock windows/async transitions). */
  async tapUntil(id: string, done: (s: AppState) => boolean, label: string, timeoutMs = 5000, maxTaps = 5): Promise<AppState> {
    const start = Date.now();
    let last = await this.getState();
    let taps = 0;
    while (Date.now() - start < timeoutMs) {
      if (done(last)) return last;
      const remaining = timeoutMs - (Date.now() - start);
      const res = await this.tapRegion(id, { timeoutMs: Math.min(1000, Math.max(120, remaining)), settleMs: 180, required: false });
      if (!res) { await this.page.waitForTimeout(60); last = await this.getState(); continue; }
      taps++;
      last = await this.getState();
      if (done(last)) return last;
      await this.page.waitForTimeout(220);
      last = await this.getState();
      if (done(last)) return last;
      if (taps >= maxTaps) break;
    }
    let ids: string[] = [];
    try { ids = (await this.getHitRegions()).map(r => r.id).slice(0, 30); } catch { /* ignore */ }
    await this.capture('error_tapuntil_' + sanitizeFilePart(label));
    throw new Error('tapUntil(' + id + ', ' + label + ') failed after ' + taps + ' taps; state=' + JSON.stringify(slimState(last)) + '; regions=' + ids.join(','));
  }

  // ---------------------------------------------------------------- navigation (real UI clicks)
  async openApp(): Promise<void> {
    await this.page.goto(this.route, { waitUntil: 'domcontentloaded', timeout: 30000 });
    await this.page.waitForFunction(() => {
      const h = (window as unknown as { __TIME_SURVIVAL__?: { getState?: () => { bootDone?: boolean } } }).__TIME_SURVIVAL__;
      try { return Boolean(h && typeof h.getState === 'function' && h.getState().bootDone === true); } catch { return false; }
    }, undefined, { timeout: 30000 });
    await this.installCheatGuard();
    const st = await this.getState();
    await this.reporter.event('app_boot', { state: slimState(st), route: this.route, transport: this.transportKind });
  }

  /** Fresh visitor path using only real taps: privacy modal -> offline -> start -> S01 -> hero -> launch confirm -> loading -> battle. */
  async navigateToBattle(stageId = this.stageId, heroId = this.heroId): Promise<AppState> {
    let st = await this.getState();
    await this.reporter.event('nav_step', { step: 'boot_state', state: slimState(st) });
    // Privacy notice on first boot must be opened and closed via real taps.
    if (st.ui === 'UI02') {
      if (st.modal === 'MD05') {
        await this.tapUntil('modal_close', s => s.modal === null, 'initial privacy close', 3000);
      }
      await this.tapUntil('ui02_privacy', s => s.modal === 'MD05', 'privacy link opens MD05', 4000);
      await this.reporter.event('nav_step', { step: 'privacy_modal_opened', modal: 'MD05' });
      await this.tapUntil('modal_close', s => s.modal === null, 'privacy close', 3000);
      await this.reporter.event('nav_step', { step: 'privacy_closed' });
      await this.tapUntil('ui02_offline', s => s.ui === 'UI03' && s.modal === null, 'offline enter -> UI03', 5000);
      await this.reporter.event('nav_step', { step: 'home_ui03' });
    } else if (st.ui !== 'UI03') {
      throw new Error('unexpected fresh UI: ' + JSON.stringify(slimState(st)));
    }
    await this.page.waitForTimeout(120);
    await this.capture('nav_ui03_home');
    await this.tapUntil('ui03_start', s => s.ui === 'UI04', 'start -> UI04', 5000);
    await this.page.waitForTimeout(140);
    await this.capture('nav_ui04_stage_select');
    // Current runtime advances UI04 -> UI05 on the stage-card tap itself; older flow exposed a separate ui04_cta.
    // Support both without skipping any UI: tap the card, then either tap ui04_cta if it is still offered or continue on UI05.
    const cardTap = await this.tapRegion('ui04_card_' + stageId, { timeoutMs: 3500, settleMs: 0, required: false });
    if (!cardTap) {
      // Some builds may preselect S01 and skip the card press; require ui04_cta to be present in that case.
      await this.waitForRegion('ui04_cta', 3000);
    }
    let afterCard = await this.getState();
    if (afterCard.ui === 'UI04' && !afterCard.modal && !cardTap) {
      await this.page.waitForTimeout(220);
      st = await this.tapUntil('ui04_cta', s => s.ui !== 'UI04' && s.modal === null, 'stage CTA -> UI05', 6000);
    } else if (afterCard.ui === 'UI04' && !afterCard.modal) {
      // Wait briefly to see whether tapping the stage card auto-advances to UI05 or exposes the continue CTA.
      const waitStart = Date.now();
      let ctaSeen = false;
      while (Date.now() - waitStart < 2200) {
        const cur = await this.getState();
        if (cur.modal || cur.ui !== 'UI04') { afterCard = cur; break; }
        try { const rs = await this.getHitRegions(); if (rs.some(r => r.id === 'ui04_cta')) { ctaSeen = true; break; } } catch { /* ignore transient */ }
        await this.page.waitForTimeout(50);
      }
      if (ctaSeen) {
        await this.page.waitForTimeout(180);
        st = await this.tapUntil('ui04_cta', s => s.ui !== 'UI04' && s.modal === null, 'stage CTA -> UI05', 6000);
      }
    }
    if (afterCard.modal) await this.handleModal(afterCard);
    await this.waitForState(s => s.ui === 'UI05' || s.modal !== null, 'hero select UI05', 5000);
    await this.page.waitForTimeout(160);
    await this.capture('nav_ui05_hero_select');
    await this.tapRegion('ui05_body_' + heroId, { timeoutMs: 3500, settleMs: 240 });
    await this.waitForRegion('ui05_cta', 4000);
    await this.page.waitForTimeout(220);
    st = await this.tapUntil('ui05_cta', s => s.modal !== null || (s.ui !== 'UI05' && s.ui !== null), 'ready CTA -> launch confirm/loading', 5000);
    if (st.modal) {
      if (st.modal !== 'MD01' || st.modalVariant !== 'launch_confirm') {
        throw new Error('expected MD01 launch_confirm after ready CTA, got ' + JSON.stringify(slimState(st)));
      }
      await this.reporter.event('launch_confirm_shown', { state: slimState(st) });
      await this.handleModal(st);
    }
    const finalState = await this.waitForState(s => s.ui === 'UI13' && s.runStatus === 'running' && s.player !== null && s.player !== undefined, 'battle running UI13', 30000);
    this.navDone = true;
    await this.reporter.event('nav_complete', { state: slimState(finalState), stageId, heroId });
    return finalState;
  }

  // ---------------------------------------------------------------- joystick & low-level gestures
  async releaseJoystick(reason = 'manual'): Promise<void> {
    if (!this.held) return;
    try { await this.transport.up(); }
    finally {
      this.prevSteerDir = null; this.held = false; this.heldBase = null; this.heldDir = null; this.heldAt = 0;
      this.stats.joystickReleases++;
      try { await this.reporter.event('joystick_release', { reason, wallMs: this.reporter.elapsedMs() }); } catch { /* ignore logging error */ }
    }
  }

  /** Hold a real joystick drag in the given direction for durationMs, then release. Useful for quick motion/responsiveness checks. */
  async moveWithJoystick(dir: Vec2, durationMs: number): Promise<void> {
    const st = await this.getState();
    const geom = await this.geometryFor(st);
    if (this.held) await this.releaseJoystick('restart_moveWithJoystick');
    const base = joystickBase(geom);
    if (!inJoystickArea(base, geom)) throw new Error('joystick base outside allowed area');
    const targetLogical = joystickTarget(base, dir, geom);
    await this.transport.down(logicalToClient(base, geom));
    this.held = true; this.heldBase = base; this.heldDir = { ...dir }; this.heldAt = Date.now(); this.lastSteerAt = Date.now(); this.heldGeomSig = this.geomSig;
    this.stats.joystickStarts++;
    await this.transport.move(logicalToClient(targetLogical, geom));
    this.stats.joystickMoves++;
    await this.reporter.event('joystick_drag', { baseLogical: base, targetLogical: { x: round(targetLogical.x, 1), y: round(targetLogical.y, 1) }, dir, durationMs, transport: this.transportKind });
    await this.page.waitForTimeout(Math.max(16, durationMs));
    await this.releaseJoystick('moveWithJoystick_end');
  }

  /** Generic real drag in logical coordinates (for testing scrolling etc.). */
  async dragLogical(from: Vec2, to: Vec2, steps = 8, stepDelayMs = 16): Promise<void> {
    if (this.held) await this.releaseJoystick('restart_dragLogical');
    const st = await this.getState();
    const geom = await this.geometryFor(st);
    const p0 = logicalToClient(from, geom);
    await this.transport.down(p0);
    this.held = false;
    this.stats.joystickStarts++;
    try {
      for (let i = 1; i <= steps; i++) {
        const t = i / steps;
        const p = logicalToClient({ x: from.x + (to.x - from.x) * t, y: from.y + (to.y - from.y) * t }, geom);
        await this.transport.move(p);
        if (stepDelayMs > 0) await this.page.waitForTimeout(stepDelayMs);
      }
      await this.transport.up();
    } catch (e) {
      try { await this.transport.up(); } catch { /* ignore */ }
      throw e;
    }
    this.stats.joystickMoves++;
    await this.reporter.event('drag_logical', { from: { x: round(from.x, 1), y: round(from.y, 1) }, to: { x: round(to.x, 1), y: round(to.y, 1) }, steps, transport: this.transportKind });
  }

  /** Optional normal pause/resume check: taps HUD pause and Continue via real input (no cheat). */
  async pauseAndResumeOnce(): Promise<boolean> {
    await this.tapRegion('hud_pause', { timeoutMs: 2000, settleMs: 200 });
    const paused = await this.waitForState(s => s.ui === 'UI16' || s.runStatus === 'paused', 'paused UI16', 3000);
    await this.reporter.event('paused_ui16', { state: slimState(paused) });
    await this.tapUntil('ui16_continue', s => s.ui === 'UI13' && s.runStatus === 'running', 'resume from pause', 4000);
    this.stats.pauseResumes++;
    return true;
  }

  // ---------------------------------------------------------------- modal handling
  private modalTargets(modal: string, variant: string): string[] {
    if (modal === 'MD01') {
      if (variant === 'launch_confirm') return ['modal_confirm'];
      // Never confirm restart/exit/logout/reset from automation: cancel keeps the current state.
      return ['modal_cancel', 'modal_close'];
    }
    if (modal === 'MD02' || modal === 'MD03' || modal === 'MD04' || modal === 'MD08') return ['modal_cancel', 'modal_close'];
    if (modal === 'MD05') return ['modal_close', 'modal_confirm'];
    if (modal === 'MD09') return ['modal_cancel', 'modal_close']; // never confirm/watch an ad from automation
    if (modal === 'MD06') return ['modal_confirm', 'modal_close'];
    if (modal === 'MD07') {
      if (variant === 'save_failed') return ['modal_confirm', 'modal_cancel', 'modal_close'];
      return ['modal_confirm', 'modal_cancel', 'modal_close'];
    }
    return ['modal_close', 'modal_cancel'];
  }

  private async handleModal(initial?: AppState): Promise<void> {
    if (this.held) await this.releaseJoystick('modal');
    const st0 = initial ?? await this.getState();
    if (!st0.modal) return;
    const modal = st0.modal;
    const variant = String(st0.modalVariant ?? '');
    if (modal === 'MD09') {
      await this.reporter.event('unexpected_ad_modal', { variant, state: slimState(st0) });
    }
    const targets = this.modalTargets(modal, variant);
    const start = Date.now();
    let attempts = 0;
    let lastTarget = '';
    let changed = false;
    while (Date.now() - start < 6500) {
      const st = await this.getState();
      if (!st.modal || st.modal !== modal || (variant && st.modalVariant && st.modalVariant !== variant)) { changed = true; break; }
      const regions = await this.getHitRegions();
      const geom = await this.geometryFor(st);
      let attemptTargets = targets;
      // MD07 save_failed: retry save twice; if the backend keeps failing, dismiss via Cancel ("Continue") without granting anything.
      if (modal === 'MD07' && variant === 'save_failed' && attempts >= 2) attemptTargets = ['modal_cancel', 'modal_close'];
      if (modal === 'MD01' && variant === 'launch_confirm') attemptTargets = ['modal_confirm'];
      const target = attemptTargets.find(id => {
        const r = regions.find(x => x.id === id);
        return Boolean(r && regionTapPoint(r, geom, 6));
      });
      if (!target) { await this.page.waitForTimeout(120); continue; }
      lastTarget = target;
      const res = await this.tapRegion(target, { timeoutMs: 250, settleMs: 0, required: false });
      if (!res) { await this.page.waitForTimeout(120); continue; }
      attempts++; this.stats.modalTaps++;
      // Wait for lock (180ms) + async close/transition (e.g. launch confirm pushes UI12).
      const waitUntil = Date.now() + 900;
      while (Date.now() < waitUntil) {
        await this.page.waitForTimeout(100);
        const after = await this.getState();
        if (!after.modal || after.modal !== modal || (variant && after.modalVariant && after.modalVariant !== variant)) { changed = true; break; }
      }
      if (changed) break;
      if (attempts >= 8) break;
    }
    if (!changed) {
      const last = await this.getState();
      await this.capture('error_modal_' + sanitizeFilePart(modal + '_' + variant));
      throw new Error('modal ' + modal + '/' + variant + ' could not be dismissed; lastTarget=' + lastTarget + '; state=' + JSON.stringify(slimState(last)));
    }
    this.stats.modalsDismissed++;
    await this.reporter.event('modal_handled', { modal, variant, target: lastTarget, attempts, modalTapsTotal: this.stats.modalTaps });
  }

  // ---------------------------------------------------------------- upgrade selection (real tap on card)
  private async handleUpgrade(): Promise<void> {
    if (this.held) await this.releaseJoystick('upgrade');
    const start = Date.now();
    let regions: HitRegion[] = [];
    let geom: Geometry | null = null;
    let obs: BattleObservation | null = null;
    let cards: ObservedCard[] = [];
    let ready = false;
    while (Date.now() - start < 6000) {
      const st = await this.getState();
      if (st.modal) { await this.handleModal(st); continue; }
      if (!isUpgradeState(st)) return;
      regions = await this.getHitRegions();
      geom = await this.geometryFor(st);
      obs = await this.getObservation();
      cards = Array.isArray(obs?.cards) ? obs!.cards! : [];
      const cardRegions = regions.filter(r => /^ui14_card_\d+$/.test(r.id));
      if (cardRegions.length > 0 && (cards.length > 0 || !this.requireObservation)) { ready = true; break; }
      await this.page.waitForTimeout(40);
    }
    if (!ready || !geom) {
      const st = await this.getState();
      if (!isUpgradeState(st)) return;
      await this.capture('error_upgrade_not_ready');
      throw new Error('upgrade overlay did not expose tappable card regions/observation within timeout; state=' + JSON.stringify(slimState(st)) + '; regions=' + regions.map(r => r.id).join(','));
    }
    const hpRatio = hpRatioOf(obs);
    const weaponCount = obs?.player?.weapons?.length ?? 0;
    const passiveCount = obs?.player?.passives?.length ?? 0;
    const pendingBefore = finiteNumber(obs?.pendingUpgrades) ? obs!.pendingUpgrades! : null;
    interface Candidate { index: number; key: string; score: number; reason: string; card: ObservedCard | null; }
    let ranked: Candidate[];
    if (cards.length > 0) {
      ranked = rankCards(cards, { hpRatio, weaponCount, passiveCount, weaponIds: (obs?.player?.weapons ?? []).map(w => w.id) }).map(x => ({ index: x.index, key: x.key, score: x.score, reason: x.reason, card: x.card }));
    } else {
      const idx = regions.map(r => /^ui14_card_(\d+)$/.exec(r.id)).filter(Boolean).map(m => Number(m![1])).filter(n => Number.isFinite(n)).sort((a, b) => a - b);
      ranked = Array.from(new Set(idx)).map(i => ({ index: i, key: 'ui14_card_' + i, score: 0, reason: 'fallback_no_observation', card: null }));
    }
    if (ranked.length === 0) {
      await this.capture('error_upgrade_no_cards');
      throw new Error('upgrade overlay has no ranked cards; regions=' + regions.map(r => r.id).join(','));
    }
    const beforeSig = cardsSignature(cards);
    const n = this.stats.upgradesChosen + 1;

    // Pick the highest-ranked card whose hit region is actually visible/tappable (not clipped under the bottom bar/scroll viewport).
    const selectTarget = (rs: HitRegion[], g: Geometry) => {
      // Only the fixed footer actions bound the scroll viewport. Per-card banish buttons live
      // inside the list near the top of each row and must not be mistaken for the footer top.
      const barTopCandidates = rs.filter(r => r.id === 'ui14_skip' || r.id === 'ui14_reroll').map(r => r.y);
      const barTop = barTopCandidates.length ? Math.min(...barTopCandidates) : g.viewport.height - g.viewport.safeBottom - 160;
      const scroll = rs.find(r => r.id === 'UI14_scroll') ?? rs.find(r => /ui14_scroll/i.test(r.id));
      const clip = { y0: scroll ? scroll.y : -Infinity, y1: Math.min(barTop, scroll ? scroll.y + scroll.h : barTop) };
      for (const c of ranked) {
        const r = rs.find(x => x.id === 'ui14_card_' + c.index);
        if (!r) continue;
        const point = regionTapPoint(r, g, 8);
        if (!point) continue;
        const lp = clientToLogical(point, g);
        if (lp.y < clip.y0 - 1 || lp.y > clip.y1 - 1) continue;
      return { candidate: c, region: r, point, logical: lp, clip };
      }
      return null;
    };

    let chosen: Candidate | null = null;
    let advanced = false;
    for (let attempt = 1; attempt <= 3 && !advanced; attempt++) {
      const st = await this.getState();
      if (!isUpgradeState(st)) { advanced = true; break; }
      regions = await this.getHitRegions();
      geom = await this.geometryFor(st);
      const selected = selectTarget(regions, geom);
      if (!selected) {
        await this.capture('error_upgrade_card_clipped');
        throw new Error('no ranked upgrade card is tappable (all clipped?); ranked=' + ranked.map(c => c.index).join(',') + '; regions=' + JSON.stringify(regions.map(r => ({ id: r.id, x: round(r.x, 1), y: round(r.y, 1), w: round(r.w, 1), h: round(r.h, 1) }))));
      }
      chosen = selected.candidate;
      if (attempt === 1) await this.capture('upgrade_' + String(n).padStart(2, '0') + '_options');
      await this.tapRegion('ui14_card_' + chosen.index, { timeoutMs: 900, settleMs: 0, required: false, inset: 8 });
      await this.page.waitForTimeout(120);
      const checkUntil = Date.now() + 1200;
      while (Date.now() < checkUntil) {
        const after = await this.getState();
        if (after.modal) { advanced = true; break; }
        if (!isUpgradeState(after)) { advanced = true; break; }
        const afterObs = await this.getObservation();
        if (afterObs) {
          const afterCards = Array.isArray(afterObs.cards) ? afterObs.cards : [];
          const afterPending = finiteNumber(afterObs.pendingUpgrades) ? afterObs.pendingUpgrades : null;
          if (pendingBefore !== null && afterPending !== null && afterPending < pendingBefore) { advanced = true; break; }
          const afterSig = cardsSignature(afterCards);
          if (afterCards.length > 0 && afterSig !== beforeSig) { advanced = true; break; }
          if (cards.length > 0 && afterCards.length === 0 && afterObs.pendingUpgrades === 0) { advanced = true; break; }
        }
        await this.page.waitForTimeout(50);
      }
      if (!advanced) {
        this.stats.upgradeTapRetries++;
        await this.reporter.event('upgrade_tap_retry', { attempt, cardIndex: chosen.index, wallMs: this.reporter.elapsedMs() });
        await this.page.waitForTimeout(180);
      }
    }
    if (!advanced || !chosen) {
      await this.capture('error_upgrade_tap_ignored');
      const st = await this.getState();
      throw new Error('upgrade card tap was not accepted after retries; chosen=' + (chosen ? chosen.index : 'null') + '; state=' + JSON.stringify(slimState(st)));
    }

    const chosenCard = chosen.card;
    this.stats.upgradesChosen++;
    const entry: UpgradeLogEntry = {
      n, wallMs: this.reporter.elapsedMs(), gameTime: finiteNumber(obs?.time) ? round(obs!.time!, 2) : (finiteNumber(this.lastState?.time) ? round(Number(this.lastState!.time), 2) : null),
      hpRatio: round(hpRatio, 3), weaponCount, passiveCount, pendingBefore,
      chosenIndex: chosen.index, chosenKey: chosen.key,
      chosenTitle: chosenCard?.title ?? chosenCard?.key ?? ('card_' + chosen.index),
      chosenKind: chosenCard?.kind ?? 'unknown', chosenScore: round(chosen.score, 1), chosenReason: chosen.reason,
      options: ranked.map(c => ({
        index: c.index, key: c.key, title: c.card?.title ?? c.key, kind: c.card?.kind ?? 'unknown', tag: c.card?.tag ?? null,
        score: round(c.score, 1), reason: c.reason, chosen: c.index === chosen!.index,
      })),
    };
    this.stats.upgradeLog.push(entry);
    await this.reporter.event('upgrade_choice', { ...entry });
  }

  // ---------------------------------------------------------------- chest overlay (real confirm tap)
  private async handleChest(): Promise<void> {
    if (this.held) await this.releaseJoystick('chest');
    const beforeObs = await this.getObservation();
    const chestResult = beforeObs?.chestResult ?? null;
    const n = this.stats.chestsConfirmed + 1;
    await this.capture('chest_' + String(n).padStart(2, '0') + '_presented');
    await this.reporter.event('chest_presented', { n, time: finiteNumber(beforeObs?.time) ? round(beforeObs!.time!, 2) : null, chestResult });
    let confirmed = false;
    const start = Date.now();
    while (Date.now() - start < 8000) {
      const st = await this.getState();
      if (st.modal) { await this.handleModal(st); continue; }
      if (!(st.runStatus === 'chest' || st.ui === 'UI15')) { confirmed = true; break; }
      const res = await this.tapRegion('ui15_confirm', { timeoutMs: 1000, settleMs: 0, required: false });
      if (res) {
        await this.page.waitForTimeout(260);
        const after = await this.getState();
        if (!(after.runStatus === 'chest' || after.ui === 'UI15')) { confirmed = true; break; }
      } else {
        await this.page.waitForTimeout(80);
      }
    }
    if (!confirmed) {
      const st = await this.getState();
      if (st.runStatus === 'chest' || st.ui === 'UI15') {
        await this.capture('error_chest_confirm_stuck');
        throw new Error('chest confirm tap did not close overlay; state=' + JSON.stringify(slimState(st)));
      }
    }
    this.stats.chestsConfirmed++;
    const entry: ChestLogEntry = { n, wallMs: this.reporter.elapsedMs(), gameTime: finiteNumber(beforeObs?.time) ? round(beforeObs!.time!, 2) : null, chestResult };
    this.stats.chestLog.push(entry);
    await this.reporter.event('chest_confirmed', { ...entry });
  }

  // ---------------------------------------------------------------- natural death offer (never watch an ad)
  private async handleDeathOffer(): Promise<void> {
    if (this.held) await this.releaseJoystick('death_offer');
    const st = await this.getState();
    this.stats.deathOffers++;
    await this.reporter.event('death_offer', { state: slimState(st), note: 'Only death_give_up is tapped; ad revive is never triggered by automation.' });
    await this.capture('death_offer_' + String(this.stats.deathOffers).padStart(2, '0'));
    if (st.modal) { await this.handleModal(st); return; }
    const start = Date.now();
    let clicked = 0;
    while (Date.now() - start < 7000) {
      const s = await this.getState();
      if (s.modal) { await this.handleModal(s); continue; }
      if (!s.deathOffer && s.runStatus !== 'dead-offer') break;
      const res = await this.tapRegion('death_give_up', { timeoutMs: 900, settleMs: 240, required: false });
      if (res) {
        clicked++; this.stats.deathGiveUps++;
        await this.reporter.event('death_give_up_clicked', { attempt: clicked, time: finiteNumber(s.time) ? round(s.time!, 2) : null, note: 'ad revive not clicked' });
        await this.page.waitForTimeout(160);
      } else {
        await this.page.waitForTimeout(90);
      }
    }
    if (!clicked) {
      await this.capture('error_death_give_up_missing');
      throw new Error('death offer appeared but death_give_up could not be tapped; state=' + JSON.stringify(slimState(await this.getState())));
    }
  }

  // ---------------------------------------------------------------- main real-time autoplay loop
  /**
   * Learn local blocking planes online from how the real eight-way joystick moves the player.
   * No map data or simulation internals are consulted. A sustained stall reveals the pushed-into
   * normal. Sliding along a wall makes the actual displacement direction differ from the intended
   * eight-way direction: the actual direction is the wall tangent and the lost component points
   * into the wall, giving its outward normal. Two consecutive matching samples are required.
   */
  private async learnWallsFromMotion(pos: Vec2, radius: number, nowTick: number, wallStart: number): Promise<void> {
    if (!this.held) return;
    const observed = this.wallLearner.observe(pos, radius, nowTick);
    if (!observed || !observed.learned) return;
    const { contact } = observed;
    this.stats.wallContactsLearned++;
    await this.reporter.event('wall_contact_learned', {
      wallMs: nowTick - wallStart, contact: { x: round(contact.x, 1), y: round(contact.y, 1), nx: round(contact.nx, 2), ny: round(contact.ny, 2) },
      player: { x: round(pos.x, 1), y: round(pos.y, 1) }, learned: this.stats.wallContactsLearned,
    });
  }

  private async heartbeat(wallStart: number, nowTick: number, state: AppState, obs: BattleObservation | null, gameT: number, hpRatio: number, mode: string, dir: Vec2): Promise<void> {
    this.stats.heartbeats++;
    const p = obs?.player ?? null;
    const nearestEnemies = p && Array.isArray(obs?.enemies)
      ? obs!.enemies!.map(e => ({ id: e.id, typeId: e.typeId, x: e.x, y: e.y, d: Math.hypot(e.x - p.x, e.y - p.y), hp: e.hp, speed: e.speed })).sort((a, b) => a.d - b.d).slice(0, 4).map(e => ({ id: e.id, typeId: e.typeId, x: round(e.x, 1), y: round(e.y, 1), d: round(e.d, 1), hp: e.hp, speed: e.speed }))
      : [];
    const payload: Record<string, unknown> = {
      wallMs: nowTick - wallStart, t: round((nowTick - wallStart) / 1000, 1), time: round(gameT, 2),
      hp: p && finiteNumber(p.hp) ? round(p.hp, 1) : null, maxHp: p && finiteNumber(p.maxHp) ? round(p.maxHp, 1) : null, hpRatio: round(hpRatio, 2),
      level: p?.level ?? state.level ?? null, kills: state.kills ?? null, gold: state.gold ?? null,
      enemies: obs?.enemies?.length ?? state.enemies ?? null, nearestEnemies, projectiles: obs?.projectiles?.length ?? null, pickups: obs?.pickups?.length ?? null,
      zones: obs?.zones?.length ?? null, unopenedChests: Array.isArray(obs?.chests) ? obs!.chests!.filter(c => !c.opened).map(c => c.kind ?? c.chestId ?? 'CHEST') : null,
      mode, dir: { x: round(dir.x, 2), y: round(dir.y, 2) },
      player: p ? { x: round(p.x, 1), y: round(p.y, 1) } : null,
      weapons: Array.isArray(p?.weapons) ? p!.weapons!.map(w => (w.id ?? '?') + ':' + (w.level ?? '?')) : null,
      weaponState: Array.isArray(p?.weapons) ? p!.weapons!.map(w => ({ id: w.id, cooldown: finiteNumber(w.cooldown) ? round(w.cooldown!, 3) : null, max: finiteNumber(w.cooldownMax) ? round(w.cooldownMax!, 3) : null })) : null,
      passives: Array.isArray(p?.passives) ? p!.passives!.map(w => (w.id ?? '?') + ':' + (w.level ?? '?')) : null,
      held: this.held,
    };
    this.stats.lastHeartbeat = payload;
    await this.reporter.event('heartbeat', payload);
  }

  private async settleOutcome(): Promise<void> {
    const obs = await this.getObservation();
    const state = await this.getState();
    const res = obs?.result ?? null;
    let outcome: 'victory' | 'failed';
    if (res && (res.outcome === 'victory' || res.outcome === 'failed')) outcome = res.outcome;
    else if (state.runStatus === 'victory') outcome = 'victory';
    else outcome = 'failed';
    this.lastOutcome = outcome;
    this.lastFinalState = state;
    this.lastObs = obs;
    this.stats.result = res;
    if (finiteNumber(obs?.time)) { this.stats.gameTimeLast = obs!.time!; this.stats.gameTimeMax = Math.max(this.stats.gameTimeMax, obs!.time!); }
    await this.reporter.event('settlement', { outcome, result: res, state: slimState(state), time: finiteNumber(obs?.time) ? obs!.time : state.time ?? null });
    await this.capture('settlement_' + outcome);
  }

  /** Run the real-time battle loop until natural victory/failed, or throw on deadline/error. */
  async runFull(opts: { maxWallMs?: number } = {}): Promise<AutoplayOutcome> {
    const maxWallMs = opts.maxWallMs ?? 840000;
    this.requireObservation = true;
    this.lastOutcome = 'running';
    this.lastError = null;
    const wallStart = Date.now();
    const wallDeadline = wallStart + maxWallMs;
    try {
      if (!this.navDone) await this.navigateToBattle();
      const battleStart = Date.now();
      this.lastOutcome = 'running';
      await this.autoplayLoop(wallDeadline, battleStart);
      // autoplayLoop mutates lastOutcome through settleOutcome(); read it as a wider current value for TS.
      const outcome = this.lastOutcome as string;
      if (outcome !== 'victory' && outcome !== 'failed') throw new Error('autoplay loop exited without terminal outcome: ' + outcome);
      const finalState = this.lastFinalState ?? await this.getState();
      return {
        outcome, wallMs: Date.now() - wallStart,
        gameTime: finiteNumber(this.lastObs?.time) ? this.lastObs!.time! : (finiteNumber(finalState.time) ? Number(finalState.time) : 0),
        finalState, result: this.stats.result ?? this.lastObs?.result ?? null,
      };
    } catch (e) {
      this.lastError = e instanceof Error ? e.message : String(e);
      if (this.lastOutcome === 'running' || this.lastOutcome === 'idle') this.lastOutcome = 'error';
      this.stats.lastError = this.lastError;
      try { await this.releaseJoystick('error'); } catch { /* ignore */ }
      try { this.lastFinalState = this.lastState ?? await this.getState(); } catch { /* ignore */ }
      try { await this.capture('error_state'); } catch { /* ignore */ }
      try { await this.reporter.event('run_error', { message: this.lastError, outcome: this.lastOutcome }); } catch { /* ignore */ }
      throw e;
    } finally {
      try { await this.releaseJoystick('finally'); } catch { /* ignore */ }
    }
  }

  private async autoplayLoop(wallDeadline: number, wallStart: number): Promise<void> {
    let prevSample: { wall: number; game: number } | null = null;
    const clock: DriverClockAudit = this.stats.clock;
    let lastHeartbeatAt = 0;
    let lastPeriodicShotAt = Date.now();
    let lastMode = '';
    let lastModeLogAt = 0;
    let bossLogged = false;
    let lowHpLogged = false;
    let chestPendingLogged = false;
    let noObsLogged = false;
    let pauseRetries = 0;
    this.lastPlayerPos = null; this.lastPlayerPosWall = 0;
    this.wallLearner.reset();
    this.homeAnchor = null; this.prevSteerDir = null; this.orbitSign = 1;
    let aimWasActive = false;
    let lastAimWeapon: string | null = null;
    let wallPauseCount = 0;

    for (;;) {
      const now = Date.now();
      if (now >= wallDeadline) {
        this.lastOutcome = 'deadline';
        await this.releaseJoystick('deadline');
        if (this.lastState) this.lastFinalState = this.lastState;
        await this.reporter.event('deadline', { wallMs: now - wallStart, maxWallMs: wallDeadline - wallStart, state: this.lastState ? slimState(this.lastState) : null, lastHeartbeat: this.stats.lastHeartbeat });
        await this.capture('deadline_state');
        throw new Error('autoplay deadline reached after ' + (wallDeadline - wallStart) + 'ms without settlement; last state=' + (this.lastState ? JSON.stringify(slimState(this.lastState)) : 'null'));
      }
      let state: AppState;
      try { state = await this.getState(); }
      catch (e) {
        // transient evaluate failure while page navigates/reloads? try briefly then fail honestly
        await this.page.waitForTimeout(100);
        try { state = await this.getState(); } catch (e2) { throw new Error('getState failed during battle: ' + (e2 instanceof Error ? e2.message : String(e2))); }
      }
      this.lastState = state;
      if (state.error) throw new Error('app reported error state: ' + String(state.error));

      if (state.modal) {
        if (this.held) await this.releaseJoystick('modal');
        prevSample = null;
        await this.handleModal(state);
        continue;
      }
      const status = String(state.runStatus ?? '');
      const ui = String(state.ui ?? '');
      if (status === 'upgrade' || ui === 'UI14') {
        if (this.held) await this.releaseJoystick('upgrade');
        prevSample = null;
        await this.handleUpgrade();
        continue;
      }
      if (status === 'chest' || ui === 'UI15') {
        if (this.held) await this.releaseJoystick('chest');
        prevSample = null;
        await this.handleChest();
        continue;
      }
      if (state.deathOffer || status === 'dead-offer') {
        if (this.held) await this.releaseJoystick('death_offer');
        prevSample = null;
        await this.handleDeathOffer();
        continue;
      }
      if (status === 'victory' || status === 'failed' || ui === 'UI17') {
        if (this.held) await this.releaseJoystick('settlement');
        prevSample = null;
        await this.settleOutcome();
        return;
      }
      if (status === 'paused' || ui === 'UI16') {
        if (this.held) await this.releaseJoystick('paused');
        prevSample = null;
        pauseRetries++;
        if (pauseRetries > 3) throw new Error('battle stuck on pause UI16: continue not accepted');
        const res = await this.tapRegion('ui16_continue', { timeoutMs: 1500, settleMs: 180, required: false });
        if (res) this.stats.pauseResumes++;
        else await this.page.waitForTimeout(80);
        continue;
      }
      if (ui === 'UI12' || !state.ready) {
        await this.page.waitForTimeout(80);
        continue;
      }
      if (ui !== 'UI13' || (status && status !== 'running')) {
        await this.capture('error_unexpected_state');
        throw new Error('unexpected state during battle loop: ' + JSON.stringify(slimState(state)));
      }
      pauseRetries = 0;
      const nowTick = Date.now();
      // Give the renderer a moment to accept a fresh joystick press before reading observation.
      let obs: BattleObservation | null = null;
      try { obs = await this.getObservation(); }
      catch { obs = null; }
      if (!obs) {
        if (!noObsLogged) { noObsLogged = true; await this.reporter.event('observation_unavailable', { requireObservation: this.requireObservation }); }
        if (this.requireObservation) throw new Error('read-only getObservation() is unavailable while battle is running');
      }
      if (obs) this.lastObs = obs;
      const player = obs?.player ?? null;
      const gameT = finiteNumber(obs?.time) ? obs!.time! : (finiteNumber(state.time) ? Number(state.time) : 0);

      if (this.stats.gameTimeStart === null) this.stats.gameTimeStart = gameT;
      this.stats.gameTimeLast = gameT;
      if (gameT > this.stats.gameTimeMax) this.stats.gameTimeMax = gameT;
      // Clock audit: only consecutive running samples count; overlays reset prevSample.
      if (prevSample && nowTick - prevSample.wall <= 1500) {
        const dw = nowTick - prevSample.wall;
        const dg = (gameT - prevSample.game) * 1000;
        if (dw > 0 && dg >= 0) {
          clock.runningWallMs += dw;
          clock.gameAdvanceMs += dg;
          clock.maxInstantRatio = Math.max(clock.maxInstantRatio, dg / dw);
          clock.sampleRatios.push(dg / dw);
          clock.maxSampleGameDeltaMs = Math.max(clock.maxSampleGameDeltaMs, dg);
          clock.maxSampleWallDeltaMs = Math.max(clock.maxSampleWallDeltaMs, dw);
        }
      } else if (prevSample) {
        clock.maxGapIgnored++;
      }
      prevSample = { wall: nowTick, game: gameT };

      // Player tracking & motion evidence.
      let currentPos: Vec2 | null = null;
      if (player && finiteNumber(player.x) && finiteNumber(player.y)) {
        const pos = { x: player.x, y: player.y };
        currentPos = pos;
        if (this.lastPlayerPos && nowTick - this.lastPlayerPosWall <= 500) {
          const d = Math.hypot(pos.x - this.lastPlayerPos.x, pos.y - this.lastPlayerPos.y);
          if (d < 300) {
            this.stats.movedDistance += d;
            if (d > 1.5) this.stats.movingTicks++;
          }
        }
        this.lastPlayerPos = pos; this.lastPlayerPosWall = nowTick;
        this.stats.playerPos = { x: round(pos.x, 1), y: round(pos.y, 1) };
      }
      if (!this.held) this.wallLearner.clearInput();
      if (currentPos && player) await this.learnWallsFromMotion(currentPos, finiteNumber(player.radius) ? player.radius : 14, nowTick, wallStart);
      const hpRatio = hpRatioOf(obs);
      if (obs) {
        if (hpRatio < this.stats.hpRatioMin) this.stats.hpRatioMin = hpRatio;
        if (Array.isArray(obs.enemies)) this.stats.maxEnemiesObserved = Math.max(this.stats.maxEnemiesObserved, obs.enemies.length);
        if (obs.player) {
          if (finiteNumber(obs.player.level)) this.stats.level = obs.player.level;
          if (Array.isArray(obs.player.weapons)) this.stats.weapons = obs.player.weapons.map(w => (w.id ?? '?') + ':' + (w.level ?? '?'));
          if (Array.isArray(obs.player.passives)) this.stats.passives = obs.player.passives.map(w => (w.id ?? '?') + ':' + (w.level ?? '?'));
        }
      }
      if (finiteNumber(state.kills)) this.stats.kills = Math.max(this.stats.kills, state.kills);
      if (finiteNumber(state.gold)) this.stats.gold = state.gold;
      if (finiteNumber(state.level)) this.stats.level = state.level;
      // Attack evidence: weapon auto-attack should visibly reduce enemy HP or kill enemies.
      if (!this.stats.attackEvidence) {
        let damaged = false;
        if (Array.isArray(obs?.enemies)) {
          damaged = obs!.enemies!.some(e => finiteNumber(e.hp) && finiteNumber(e.maxHp) && e.hp < e.maxHp);
        }
        if (damaged) {
          this.stats.attackEvidence = 'enemy_hp_reduced';
          this.stats.attackEvidenceAtWallMs = nowTick - wallStart;
          await this.reporter.event('attack_evidence', { kind: 'enemy_hp_reduced', time: round(gameT, 2), wallMs: nowTick - wallStart });
        } else if (this.stats.kills > 0) {
          this.stats.attackEvidence = 'kills';
          this.stats.attackEvidenceAtWallMs = nowTick - wallStart;
          await this.reporter.event('attack_evidence', { kind: 'kills', kills: this.stats.kills, time: round(gameT, 2), wallMs: nowTick - wallStart });
        }
      }

      // Choose movement policy. Aim first when the directional fan is about to swing; otherwise
      // kite around the home area / retreat along the widest clearance channel using real 8-way joystick cells.
      let dir: Vec2 = { x: 1, y: 0 };
      let mode: MoveMode | 'aim' | 'unknown';
      let reason: string;
      if (obs && player) {
        if (!this.homeAnchor) this.homeAnchor = { x: player.x, y: player.y };
        const dec = chooseBattleMove(obs, {
          anchor: this.homeAnchor, homeRadius: 230, prevDir: this.prevSteerDir, orbitSign: this.orbitSign,
          walkRects: this.walkRects,
          solidObstacles: this.solidObstacles,
          // Candidate 4 guard-only trial scored 8/17 and was rolled back: both learned-wall uses stay off by default.
          contacts: this.onlineWallRisk ? this.wallLearner.contacts : undefined,
          guardContacts: this.wallGuard ? this.wallLearner.contacts : undefined, nowMs: nowTick, wallGuard: this.wallGuard,
        });
        // Only face enemies while healthy and already in orbit/chest posture. Flee/retreat/pickup-heal
        // keep their movement heading: a directional weapon never drags a pressured hero inward.
        const aim = chooseAim(obs, { nowMs: nowTick });
        // Facing overrides the movement heading, so the final chosen aim heading must also obey the
        // same hard terrain/solid travel constraints as the survival heading. Without this gate an aim
        // override could steer straight into a wall/solid for the entire held-joystick interval.
        const aimDir = aim.active ? quantizeDir8(aim.dir) : null;
        const aimOnTerrain = aimDir !== null && headingStaysOnWalkable(player.x, player.y, aimDir, 160, this.walkRects);
        const aimClearOfSolids = aimDir !== null && (!this.solidObstacles || solidHeadingAllowed({ x: player.x, y: player.y }, aimDir, this.solidObstacles, { bodyRadius: finiteNumber(player.radius) ? player.radius : 14 }));
        const mayAim = aim.active && aimDir !== null && aimOnTerrain && aimClearOfSolids && hpRatio > 0 && (dec.mode === 'orbit' || dec.mode === 'chest');
        if (mayAim) {
          dir = aimDir!; mode = 'aim'; reason = aim.reason;
          this.stats.aimTicks++;
          const aimKey = aim.weaponId ?? 'W01';
          if (!aimWasActive || lastAimWeapon !== aimKey) {
            aimWasActive = true; lastAimWeapon = aimKey;
            this.stats.aimStrikes++;
            await this.reporter.event('aim_strike', {
              wallMs: nowTick - wallStart, time: round(gameT, 2), targetId: aim.targetId, dist: aim.dist !== undefined ? round(aim.dist, 1) : null,
              cooldown: aim.cooldown !== undefined ? round(aim.cooldown, 3) : null, weaponId: aimKey, dir: { x: round(dir.x, 2), y: round(dir.y, 2) },
            });
          }
        } else {
          aimWasActive = false; lastAimWeapon = null;
          if (!finiteNumber(dec.x) || !finiteNumber(dec.y) || Math.hypot(dec.x, dec.y) < 1e-6) {
            const a = nowTick / 900;
            dir = quantizeDir8({ x: Math.cos(a), y: Math.sin(a) }); mode = 'roam'; reason = 'policy_zero_fallback';
          } else {
            dir = quantizeDir8({ x: dec.x, y: dec.y }); mode = dec.mode;
            reason = aim.active ? 'survival steering priority: ' + dec.reason : dec.reason;
          }
        }
      } else {
        const a = nowTick / 900;
        dir = quantizeDir8({ x: Math.cos(a), y: Math.sin(a) }); mode = 'roam'; reason = 'blind_circle_no_observation';
      }
      this.prevSteerDir = { ...dir };
      const modeKey = String(mode);
      this.stats.modes[modeKey] = (this.stats.modes[modeKey] ?? 0) + 1;
      if (modeKey !== lastMode && nowTick - lastModeLogAt >= 700) {
        lastMode = modeKey; lastModeLogAt = nowTick;
        await this.reporter.event('policy_mode', { mode: modeKey, reason, hpRatio: round(hpRatio, 2), time: round(gameT, 2), dir: { x: round(dir.x, 2), y: round(dir.y, 2) } });
      }

      // Drive the real joystick via pointer/touch events.
      const geom = await this.geometryFor(state);
      const sig = this.geomSig;
      if (this.held && this.heldGeomSig !== sig) await this.releaseJoystick('geometry_changed');
      if (!this.held) {
        const base = joystickBase(geom);
        if (!inJoystickArea(base, geom)) throw new Error('joystick base outside allowed area: ' + JSON.stringify(base));
        const baseClient = logicalToClient(base, geom);
        const targetLogical = joystickTarget(base, dir, geom);
        const targetClient = logicalToClient(targetLogical, geom);
        await this.transport.down(baseClient);
        this.held = true;
        this.heldGeomSig = sig; this.heldBase = base; this.heldDir = { ...dir }; this.heldAt = nowTick; this.lastSteerAt = nowTick;
        await this.transport.move(targetClient);
        wallPauseCount = 0;
        this.stats.joystickStarts++;
        this.stats.joystickMoves++;
        await this.reporter.event('joystick_start', {
          baseLogical: { x: round(base.x, 1), y: round(base.y, 1) }, targetLogical: { x: round(targetLogical.x, 1), y: round(targetLogical.y, 1) },
          dir: { x: round(dir.x, 2), y: round(dir.y, 2) }, mode: modeKey, time: round(gameT, 2), wallMs: nowTick - wallStart,
          viewport: { width: geom.viewport.width, height: geom.viewport.height, cssWidth: geom.cssWidth, cssHeight: geom.cssHeight, scale: round(geom.scale, 4) },
        });
      } else {
        const changed = shouldRetarget(this.heldDir, dir, 0.16);
        if (changed || nowTick - this.lastSteerAt >= 220) {
          const targetLogical = joystickTarget(this.heldBase!, dir, geom);
          await this.transport.move(logicalToClient(targetLogical, geom));
          this.heldDir = { ...dir }; this.lastSteerAt = nowTick;
          this.stats.joystickMoves++;
        }
      }
      if (currentPos && this.held) {
        const hd = this.heldDir ?? dir;
        this.wallLearner.record(currentPos, hd, nowTick);
      }

      // Confirm the real pointer/touch drag is actually moving the player.
      if (!this.stats.movementConfirmed && (obs?.player?.moving === true || this.stats.movedDistance > 14)) {
        this.stats.movementConfirmed = true;
        this.stats.firstMoveAtWallMs = nowTick - wallStart;
        await this.reporter.event('movement_confirmed', { method: obs?.player?.moving === true ? 'player.moving' : 'position_delta', wallMs: nowTick - wallStart, time: round(gameT, 2), movedDistance: round(this.stats.movedDistance, 1) });
      }
      if (this.held && nowTick - this.heldAt > 3500 && !this.stats.movementConfirmed && this.stats.movedDistance < 5) {
        await this.capture('error_joystick_no_motion');
        throw new Error('real joystick drag did not move the player within 3.5s; last player=' + JSON.stringify(player) + '; observation=' + (obs ? 'available' : 'missing'));
      }
      if (finiteNumber(obs?.player?.moving) && obs!.player!.moving === false && !this.stats.movementConfirmed && this.held) {
        // First tick after pointerdown may still report false; only fail after generous tick count below.
      }

      // Milestones (screenshots/events).
      if (obs && Array.isArray(obs.enemies) && !bossLogged) {
        const boss = obs.enemies.find(e => e.category === 'boss');
        if (boss) {
          bossLogged = true; this.stats.bossSeenAtTime = round(gameT, 2);
          await this.reporter.event('boss_seen', { time: round(gameT, 2), typeId: boss.typeId, id: boss.id, x: round(boss.x, 1), y: round(boss.y, 1), hp: finiteNumber(boss.hp) ? round(boss.hp, 0) : null });
          await this.capture('boss_t' + Math.round(gameT));
        }
      }
      if (hpRatio < 0.3 && gameT > 2 && !lowHpLogged) {
        lowHpLogged = true; this.stats.lowHpFirstAtTime = round(gameT, 2);
        await this.reporter.event('low_hp', { time: round(gameT, 2), hpRatio: round(hpRatio, 3), hp: obs?.player ? round(obs.player.hp, 1) : null, maxHp: obs?.player ? round(obs.player.maxHp, 1) : null, enemies: obs?.enemies?.length ?? null, player: this.stats.playerPos });
        await this.capture('low_hp_t' + Math.round(gameT));
      }
      if (!chestPendingLogged && gameT >= 255 && Array.isArray(obs?.chests)) {
        const evo = obs!.chests!.filter(c => c.kind === 'CHEST02');
        if (evo.length > 0 && evo.every(c => !c.opened)) {
          chestPendingLogged = true;
          await this.reporter.event('evolution_chest_pending', { time: round(gameT, 2), player: this.stats.playerPos, chests: evo.map(c => ({ id: c.id, kind: c.kind, x: round(c.x, 1), y: round(c.y, 1), opened: c.opened })) });
        }
      }

      // Heartbeat + periodic screenshot.
      if (nowTick - lastHeartbeatAt >= this.heartbeatMs) {
        lastHeartbeatAt = nowTick;
        await this.heartbeat(wallStart, nowTick, state, obs, gameT, hpRatio, modeKey, dir);
        if (this.screenshotIntervalMs > 0 && nowTick - lastPeriodicShotAt >= this.screenshotIntervalMs) {
          lastPeriodicShotAt = nowTick;
          await this.capture('battle_t' + String(Math.round(gameT)).padStart(3, '0') + 's');
        }
      }

      const elapsed = Date.now() - nowTick;
      const wait = this.controlIntervalMs - elapsed;
      if (wait > 0) await this.page.waitForTimeout(wait);
    }
  }

  /** Build the audit summary (call after runFull in a finally block; reads cheat attempts from the page if possible). */
  async buildSummary(extra: Record<string, unknown> = {}): Promise<Record<string, unknown>> {
    let pageAudit: { guarded?: string[]; cheatAttempts?: string[] } | null = null;
    try {
      pageAudit = await this.page.evaluate(() => {
        const w = window as unknown as { __AUTOPLAY_AUDIT__?: { guarded?: string[]; cheatAttempts?: string[] } };
        const a = w.__AUTOPLAY_AUDIT__;
        return a ? { guarded: Array.isArray(a.guarded) ? a.guarded.slice() : [], cheatAttempts: Array.isArray(a.cheatAttempts) ? a.cheatAttempts.slice() : [] } : null;
      });
    } catch { /* page may have closed */ }
    const guarded = pageAudit?.guarded ?? this.guardedFunctions;
    const cheatAttempts = pageAudit?.cheatAttempts ?? [];
    const clock = this.stats.clock;
    const ratio = clock.runningWallMs > 0 ? clock.gameAdvanceMs / clock.runningWallMs : 0;
    const sortedRatios = clock.sampleRatios.slice().sort((a, b) => a - b);
    const pct = (q: number): number => sortedRatios.length === 0 ? 0 : sortedRatios[Math.min(sortedRatios.length - 1, Math.max(0, Math.ceil(q * sortedRatios.length) - 1))];
    const realTime = {
      gameAdvanceMs: round(clock.gameAdvanceMs, 1),
      runningWallMs: round(clock.runningWallMs, 1),
      ratio: round(ratio, 4),
      maxInstantRatio: round(clock.maxInstantRatio, 4),
      maxSampleGameDeltaMs: round(clock.maxSampleGameDeltaMs, 1),
      maxSampleWallDeltaMs: round(clock.maxSampleWallDeltaMs, 1),
      maxGapIgnored: clock.maxGapIgnored,
      ratioSampleCount: sortedRatios.length,
      ratioP50: round(pct(0.5), 4),
      ratioP95: round(pct(0.95), 4),
      ratioP99: round(pct(0.99), 4),
      ratiosAbove2: sortedRatios.filter(r => r > 2).length,
      note: 'Aggregate ratio and quantiles come from consecutive live running samples. A single maxInstantRatio spike (e.g. OS scheduling gap of a few hundred ms) is retained raw as a transient, not treated as cheating; sustained acceleration would move aggregate/quantiles or exceed the max outlier allowance.',
    };
    const stats = {
      ...this.stats,
      transport: this.transportKind,
      guardedFunctions: guarded,
      cheatAttempts,
      realTimeRatio: round(ratio, 4),
      realTime,
      movedDistance: round(this.stats.movedDistance, 1),
      hpRatioMin: round(this.stats.hpRatioMin, 3),
      gameTimeStart: this.stats.gameTimeStart === null ? null : round(this.stats.gameTimeStart, 2),
      gameTimeLast: this.stats.gameTimeLast === null ? null : round(this.stats.gameTimeLast, 2),
      gameTimeMax: round(this.stats.gameTimeMax, 2),
      maxEnemiesObserved: this.stats.maxEnemiesObserved,
      clock: undefined,
    };
    return {
      driver: {
        name: 'time-survival-autoplay-driver', version: 1, transport: this.transportKind,
        transportDetail: this.transportKind === 'touch' ? 'real touch via Chromium CDP Input.dispatchTouchEvent' : 'real pointer via Playwright mouse',
        stageId: this.stageId, heroId: this.heroId, route: this.route,
        observationRequired: this.requireObservation, observationAvailable: this.observationSeen,
      },
      outcome: this.lastOutcome,
      error: this.lastError,
      safety: {
        realBrowser: true, startSoloViaUi: this.navDone || this.stats.taps > 0,
        forbiddenHookUsage: false, devFunctionsGuarded: guarded, cheatAttempts,
        godMode: false, timeSkip: false, resourceInjection: false, adReviveClicked: false, forceKilled: false,
        note: 'All interaction uses real pointer/touch events on hit regions; only getState/getHitRegions/getObservation (read-only) are read.',
      },
      stats,
      result: this.stats.result ?? this.lastObs?.result ?? null,
      finalState: this.lastFinalState ? slimState(this.lastFinalState) : null,
      ...extra,
    };
  }
}
