/**
 * Procedural audio service for time-survival.
 *
 * Integration (all platform APIs stay behind the injected backend factory):
 *
 *   import { createAudioService, createWebAudioBackend } from '../audio/index';
 *   const audio = createAudioService({
 *     createBackend: () => createWebAudioBackend(platformContext), // context owned by the platform layer
 *     seed: 12345,            // optional session seed (deterministic synthesis/music)
 *     musicEnabled: true,     // optional initial toggles (resetSession also accepts them)
 *     sfxEnabled: true,
 *   });
 *   audio.showScreen('UI01'); // routes zone music/ambience; call again on every page change
 *   audio.unlock();           // first pointer/key gesture; lazy-creates backend + resumes context
 *   audio.emit({ key: 'UI_TAP' });          // one event (validated; never throws)
 *   audio.emitMany(eventsThisFrame);        // priority-ordered admission (P0 first)
 *   audio.tick();             // every frame; schedules BGM phrases, pruning, duck ramps, bus gains
 *   audio.pause(); audio.resume();           // pause overlay (music/ambience keep playing)
 *   audio.suspend(); audio.restore();        // host hidden / visible (stops voices, resumes phrase offset)
 *   audio.setMusicEnabled(on); audio.setSfxEnabled(on); // settings toggles
 *   audio.getDiagnostics();
 *
 * All events use the stable keys/types of ./contract. Unknown keys, missing IDs
 * and malformed payloads are counted (invalidEvents) and dropped; there is no
 * generic fallback timbre. Missing backend/context capabilities degrade to
 * silent no-ops with diagnostics, never exceptions into gameplay code.
 */

import {
  AUDIO_EVENT_KEYS, CHEST_IDS, ENEMY_IDS, ENEMY_SFX_KEYS, ITEM_IDS, LEVEL_EVENT_KEYS, MAP_IDS, MAP_OBJECT_IDS,
  MUSIC_EVENT_KEYS, SCREEN_IDS, SPECIAL_SOURCE_IDS, UI_EVENT_KEYS, WARNING_EVENT_KEYS, WEAPON_SOURCE_IDS,
  isAmbienceEventKey, isBgmEventKey, isStingEventKey, priorityOfEventKey,
  type AudioEvent, type AudioPriority, type ChestId, type ChestSfxEvent, type EnemyId, type EnemyPhaseEvent, type EnemySfxEvent,
  type ItemId, type ItemPickupEvent, type LevelEventKey, type MapId, type MapObjectId, type MusicEventKey,
  type ResultOutcome, type ScreenId, type ShowScreenOptions, type SpecialTriggerEvent, type StingEventKey, type UiEventKey,
  type UiToggleEvent, type WarningEventKey, type WarningSfxEvent, type WeaponLoopStartEvent, type WeaponLoopStopEvent,
  type WeaponSfxEvent, type WeaponSkinId, type WeaponSourceId, type WorldSfxEvent, type PlayerSfxEvent, type PickupSfxEvent, type LevelSfxEvent, type MusicSfxEvent, type UiSfxEvent,
} from './contract';
import type { AudioBackend, AudioBus, PlayOptions, VoiceHandle } from './backend';
import { AUDIO_BUSES } from './backend';
import {
  resolveChestCue, resolveEnemyCue, resolveItemCue, resolveLevelCue, resolvePickupCue, resolvePlayerCue, resolveSpecialCue,
  resolveUiCue, resolveWarningCue, resolveWeaponEventCue, resolveWorldObjectCue,
} from './cues';
import type { ResolvedCue } from './recipes';
import { estimateVoiceBytes, renderVoice } from './dsp/synth';
import { clamp, clamp01, dbToGain } from './dsp/math';
import { deriveSeed } from './dsp/prng';
import { PcmCache } from './cache';
import { AUDIO_LIMITS, type AudioLimitsOverrides, type ResolvedAudioLimits } from './limits';
import { isMusicTrackId, MUSIC_TRACK_IDS, renderMusicPhrase, renderSting, type MusicPhrase, type MusicTrackId, type StingId } from './music';
import { AMBIENCE_BED_IDS, isAmbienceBedId, renderAmbienceLoop, type AmbienceBedId, type AmbienceLoop } from './ambience';

// ---------------------------------------------------------------------------
// Public option / diagnostics types
// ---------------------------------------------------------------------------

export interface AudioServiceOptions {
  /** Called lazily on first unlock (and at most once more after a context failure rebuild). */
  createBackend: () => AudioBackend | null | undefined;
  /** Session seed; drives deterministic DSP noise and generative music. */
  seed?: number;
  musicEnabled?: boolean;
  sfxEnabled?: boolean;
  limits?: AudioLimitsOverrides;
}

export interface ResetSessionOptions { musicEnabled?: boolean; sfxEnabled?: boolean; }

export interface AudioDiagnostics {
  readonly available: boolean;
  readonly reason: string;
  readonly sampleRate: number;
  readonly unlocked: boolean;
  readonly suspended: boolean;
  /** Last native backend state observed ('running' / 'suspended' / ...), or null when the backend cannot report it. */
  readonly contextState: string | null;
  readonly paused: boolean;
  readonly musicEnabled: boolean;
  readonly sfxEnabled: boolean;
  readonly screen: ScreenId | null;
  readonly mapId: MapId | null;
  /** Foreground voices (one-shots + weapon loops) currently admitted. */
  readonly activeVoices: number;
  /** 6 buckets [P0..P5]; foreground slots are P0–P4 (music/ambience are tracked separately). */
  readonly activeByPriority: readonly number[];
  readonly loopCount: number;
  readonly retainedLoopCount: number;
  readonly dropped: Readonly<Record<string, number>>;
  readonly droppedTotal: number;
  readonly merged: number;
  readonly preemptions: number;
  readonly preemptedP0: number;
  readonly playbackStopped: boolean;
  readonly invalidEvents: number;
  readonly renderCount: number;
  readonly renderErrors: number;
  readonly refusedRenders: number;
  readonly cacheEntries: number;
  readonly cacheBytes: number;
  readonly cacheHits: number;
  readonly cacheMisses: number;
  readonly cacheLimitBytes: number;
  readonly renderByteLimit: number;
  readonly music: {
    readonly bgm: MusicTrackId | null;
    readonly ambience: AmbienceBedId | null;
    readonly phraseIndex: number;
    readonly phraseOffsetSec: number;
    readonly phraseDurationSec: number;
    readonly bars: number;
    readonly scheduledNext: boolean;
    readonly playing: boolean;
    readonly ambiencePlaying: boolean;
    readonly sting: StingId | null;
  };
  readonly duckDepth: number;
  readonly contextRebuilds: number;
  readonly backendErrors: number;
  readonly resumeFailures: number;
  readonly disposed: boolean;
}

export interface AudioService {
  readonly diagnostics: AudioDiagnostics;
  unlock(): void;
  emit(event: AudioEvent): boolean;
  emitMany(events: readonly AudioEvent[]): number;
  showScreen(screenId: ScreenId, options?: ShowScreenOptions): void;
  pause(): void;
  resume(): void;
  suspend(): void;
  restore(): void;
  setMusicEnabled(enabled: boolean): void;
  setSfxEnabled(enabled: boolean): void;
  tick(): void;
  resetSession(options?: ResetSessionOptions): void;
  resetRound(): void;
  dispose(): void;
  getDiagnostics(): AudioDiagnostics;
}

// ---------------------------------------------------------------------------
// Internal state shapes
// ---------------------------------------------------------------------------

interface ActiveVoice {
  id: number;
  key: string;
  priority: AudioPriority;
  bus: 'sfx' | 'ui';
  loop: boolean;
  handle: VoiceHandle | null;
  startedAt: number;
  endsAt: number;
  order: number;
  loopDefId?: string;
  finished: boolean;
}

interface LoopDef {
  instanceId: string;
  sourceId: WeaponSourceId;
  skinId?: WeaponSkinId;
  variant: string;
  priority: AudioPriority;
  state: 'active' | 'paused' | 'suspended';
  voiceId: number | null;
  order: number;
}

interface MusicState {
  trackId: MusicTrackId;
  phraseIndex: number;
  seed: number;
  pcm: Float32Array;
  durationSec: number;
  bars: number;
  startedAt: number;
  handle: VoiceHandle | null;
  needsResume: boolean;
  pausedOffsetSec: number;
  /** True once the phrase's source finished naturally (or was retired at its boundary). */
  ended: boolean;
}

interface ScheduledNext {
  handle: VoiceHandle | null;
  startAt: number;
  state: MusicState;
}

interface AmbienceState {
  bedId: AmbienceBedId;
  pcm: Float32Array;
  durationSec: number;
  startedAt: number;
  handle: VoiceHandle | null;
  needsResume: boolean;
  pausedOffsetSec: number;
}

interface StingState { key: StingId; handle: VoiceHandle | null; endedAt: number; }

const MENU_SCREENS: readonly ScreenId[] = ['UI01', 'UI02', 'UI03', 'UI04', 'UI05', 'UI06', 'UI07', 'UI08', 'UI09', 'UI10', 'UI11', 'UI12', 'UI18'];
const RUN_SCREENS: readonly ScreenId[] = ['UI13', 'UI14', 'UI15', 'UI16'];
type ScreenZone = 'menu' | 'run' | 'result';

const BGM_FOR_MAP: Record<MapId, MusicTrackId> = { M01: 'M01', M02: 'M02', M03: 'M03' };
const AMB_FOR_MAP: Record<MapId, AmbienceBedId> = { M01: 'M01', M02: 'M02', M03: 'M03' };
const AMB_FOR_BGM: Record<MusicTrackId, AmbienceBedId> = { MAIN: 'MAIN', M01: 'M01', M02: 'M02', M03: 'M03' };
const PRIORITY_TRIM: readonly number[] = [1, 0.94, 0.86, 0.8, 0.72, 1];
const SCHEDULE_LEAD_SEC = 0.35;

const SCREEN_SET = new Set<string>(SCREEN_IDS);
const WEAPON_SET = new Set<string>(WEAPON_SOURCE_IDS);
const SPECIAL_SET = new Set<string>(SPECIAL_SOURCE_IDS);
const ENEMY_SET = new Set<string>(ENEMY_IDS);
const ITEM_SET = new Set<string>(ITEM_IDS);
const CHEST_SET = new Set<string>(CHEST_IDS);
const MAP_OBJECT_SET = new Set<string>(MAP_OBJECT_IDS);
const MAP_SET = new Set<string>(MAP_IDS);
const WARNING_KEY_SET = new Set<string>(WARNING_EVENT_KEYS);
const ENEMY_KEY_SET = new Set<string>(ENEMY_SFX_KEYS);
const UI_KEY_SET = new Set<string>(UI_EVENT_KEYS);
const LEVEL_KEY_SET = new Set<string>(LEVEL_EVENT_KEYS);
const MUSIC_KEY_SET = new Set<string>(MUSIC_EVENT_KEYS);
const ALL_KEY_SET = new Set<string>(AUDIO_EVENT_KEYS);
const SKIN_SET = new Set<string>(['SKIN_W10_A', 'SKIN_W10_B']);
const TRAILING_ID_SET = new Set<string>(['CHEST_SPAWN', 'CHEST_OPEN', 'CHEST_EVOLVE', 'WORLD_HIT', 'WORLD_BREAK', 'WORLD_USE', 'BGM_MAIN', 'BGM_M01', 'BGM_M02', 'BGM_M03', 'AMB_MAIN', 'AMB_M01', 'AMB_M02', 'AMB_M03', 'STG_VICTORY', 'STG_DEFEAT']);

function resolveLimits(overrides?: AudioLimitsOverrides): ResolvedAudioLimits {
  const o = overrides ?? {};
  const perPriority = [0, 1, 2, 3, 4, 5].map((i) => {
    const raw = o.perPriority?.[i] ?? AUDIO_LIMITS.perPriority[i];
    return Number.isFinite(raw) ? Math.max(0, Math.floor(raw)) : AUDIO_LIMITS.perPriority[i];
  });
  const num = (v: number | undefined, fallback: number, min: number): number => {
    const n = v ?? fallback;
    return Number.isFinite(n) ? Math.max(min, n) : fallback;
  };
  return {
    maxActiveVoices: Math.floor(num(o.maxActiveVoices, AUDIO_LIMITS.maxActiveVoices, 1)),
    perPriority,
    perKey: Math.floor(num(o.perKey, AUDIO_LIMITS.perKey, 1)),
    perLoopSource: Math.floor(num(o.perLoopSource, AUDIO_LIMITS.perLoopSource, 1)),
    mergeWindowMs: num(o.mergeWindowMs, AUDIO_LIMITS.mergeWindowMs, 0),
    duckDb: num(o.duckDb, AUDIO_LIMITS.duckDb, 0),
    duckAttackMs: num(o.duckAttackMs, AUDIO_LIMITS.duckAttackMs, 1),
    duckReleaseMs: num(o.duckReleaseMs, AUDIO_LIMITS.duckReleaseMs, 1),
    cacheBytes: Math.floor(num(o.cacheBytes, AUDIO_LIMITS.cacheBytes, 0)),
    renderBytes: Math.floor(num(o.renderBytes, AUDIO_LIMITS.renderBytes, 1024)),
    minSampleRate: num(o.minSampleRate, AUDIO_LIMITS.minSampleRate, 1),
    maxSampleRate: num(o.maxSampleRate, AUDIO_LIMITS.maxSampleRate, 1000),
  };
}

function isThenable(value: unknown): value is PromiseLike<unknown> {
  return (typeof value === 'object' || typeof value === 'function') && value !== null && typeof (value as { then?: unknown }).then === 'function';
}

function validateBackend(backend: AudioBackend, limits: ResolvedAudioLimits): string | null {
  const sr = backend.sampleRate;
  if (!Number.isFinite(sr)) return 'invalid-sample-rate';
  if (sr < limits.minSampleRate || sr > limits.maxSampleRate) return 'unsupported-sample-rate';
  if (typeof backend.nowSec !== 'function' || typeof backend.play !== 'function' || typeof backend.setBusGain !== 'function') return 'invalid-backend';
  const supported = backend.capabilities?.supportedSampleRates;
  if (supported !== undefined) {
    if (!Array.isArray(supported) || supported.length === 0) return 'invalid-backend';
    if (!supported.includes(sr)) return 'unsupported-sample-rate';
  }
  return null;
}

function zoneOfScreen(id: ScreenId): ScreenZone {
  if (RUN_SCREENS.includes(id)) return 'run';
  if (id === 'UI17') return 'result';
  return 'menu';
}

function downmixMono(channels: Float32Array[]): Float32Array {
  if (channels.length === 1) return channels[0];
  if (channels.length === 0) return new Float32Array(0);
  const frames = channels[0].length;
  const out = new Float32Array(frames);
  const scale = 1 / channels.length;
  for (const channel of channels) {
    const n = Math.min(frames, channel.length);
    for (let i = 0; i < n; i += 1) out[i] += channel[i] * scale;
  }
  return out;
}

// ---------------------------------------------------------------------------
// Engine implementation
// ---------------------------------------------------------------------------

class AudioEngine implements AudioService {
  private readonly limits: ResolvedAudioLimits;
  private readonly seed: number;
  private backend: AudioBackend | null = null;
  private cache: PcmCache | null = null;
  private backendAttempted = false;
  private unlocked = false;
  private available = false;
  private reason = 'idle';
  private disposed = false;
  private musicEnabled: boolean;
  private sfxEnabled: boolean;
  private paused = false;
  private suspended = false;
  private contextRunning = false;
  private contextState: string | null = null;
  private unsubscribeState: (() => void) | null = null;
  private resumeInFlight = false;
  private resumeToken = 0;
  private playbackStopped = false;
  private resumeFailures = 0;
  private backendErrors = 0;
  private internalErrors = 0;
  private contextRebuilds = 0;
  private invalidEvents = 0;
  private renderCount = 0;
  private renderErrors = 0;
  private refusedRenders = 0;
  private merged = 0;
  private preemptions = 0;
  private preemptedP0 = 0;
  private dropped: Record<string, number> = {};
  private sampleRate = 0;
  private lastNow = 0;
  private lastTickAt: number | null = null;
  private duckDepth = 0;
  private duckHoldUntil = 0;
  private lastBusGains: Record<AudioBus, number> = { sfx: -1, ui: -1, music: -1 };

  private active: ActiveVoice[] = [];
  private loopDefs = new Map<string, LoopDef>();
  private lastPlayedAt = new Map<string, number>();
  private voiceSeq = 0;
  private orderSeq = 0;
  private loopOrderSeq = 0;

  private screen: ScreenId | null = null;
  private mapId: MapId | null = null;
  private lastMapId: MapId = 'M01';
  private roundActive = false;
  private roundCounter = 0;
  private roundSeed = 0;
  private resultStingPlayed = false;
  private resultOutcome: ResultOutcome = 'victory';
  private desiredBgm: MusicTrackId | null = null;
  private desiredAmbience: AmbienceBedId | null = null;
  private musicState: MusicState | null = null;
  private scheduledNext: ScheduledNext | null = null;
  private ambienceState: AmbienceState | null = null;
  private stingState: StingState | null = null;

  constructor(private readonly options: AudioServiceOptions) {
    this.limits = resolveLimits(options.limits);
    const seed = options.seed;
    this.seed = Number.isFinite(seed) ? Math.floor(seed as number) : 0x51a7ec;
    this.musicEnabled = options.musicEnabled !== false;
    this.sfxEnabled = options.sfxEnabled !== false;
  }

  get diagnostics(): AudioDiagnostics { return this.getDiagnostics(); }

  // ---- lifecycle / backend startup ----------------------------------------

  private initializeBackend(): boolean {
    if (this.backend) return true;
    if (this.backendAttempted) return false;
    this.backendAttempted = true;
    let created: AudioBackend | null | undefined;
    try {
      created = this.options.createBackend();
    } catch {
      this.degrade('backend-create-failed');
      return false;
    }
    if (!created || typeof created !== 'object') {
      this.degrade('backend-unavailable');
      return false;
    }
    const problem = validateBackend(created, this.limits);
    if (problem) {
      try {
        const closed = created.close?.();
        if (isThenable(closed)) closed.then(() => undefined, () => undefined);
      } catch { /* ignore */ }
      this.degrade(problem);
      return false;
    }
    this.backend = created;
    this.available = true;
    this.reason = 'ok';
    this.sampleRate = created.sampleRate;
    this.cache = new PcmCache(this.limits.cacheBytes, this.limits.renderBytes);
    this.lastNow = 0;
    this.lastTickAt = null;
    this.duckDepth = 0;
    this.duckHoldUntil = 0;
    this.lastBusGains = { sfx: -1, ui: -1, music: -1 };
    this.attachContextState(created);
    this.applyBusGains(true);
    return true;
  }

  /** Subscribe to native context transitions when the backend exposes them; never required. */
  private attachContextState(b: AudioBackend): void {
    this.unsubscribeState = null;
    this.contextState = null;
    try {
      const initial = typeof b.state === 'function' ? b.state() : undefined;
      if (typeof initial === 'string') {
        this.contextState = initial;
        this.contextRunning = initial === 'running';
      }
      if (typeof b.onStateChange === 'function') {
        const off = b.onStateChange((state: string) => {
          if (this.disposed || this.backend !== b || typeof state !== 'string') return;
          this.applyContextState(state);
        });
        if (typeof off === 'function') this.unsubscribeState = off;
      }
      // Re-read after subscribing so a transition between the first read and the subscription is not lost.
      const current = typeof b.state === 'function' ? b.state() : undefined;
      if (typeof current === 'string') {
        this.contextState = current;
        this.contextRunning = current === 'running';
      }
    } catch {
      this.backendErrors += 1;
    }
  }

  private detachContextState(): void {
    const off = this.unsubscribeState;
    this.unsubscribeState = null;
    this.contextState = null;
    if (!off) return;
    try { off(); } catch { this.backendErrors += 1; }
  }

  /** Apply an observed native context state. Only 'running' counts as usable; everything else is treated as not running. */
  private applyContextState(state: string): void {
    this.contextState = state;
    if (this.disposed) return;
    if (state === 'running') {
      const wasRunning = this.contextRunning;
      this.contextRunning = true;
      if (this.resumeInFlight) return;
      if (!this.backend || !this.available || !this.unlocked || this.suspended) return;
      if (this.playbackStopped) {
        // The native context recovered (implicit resume); continue the retained phrase offsets.
        this.playbackStopped = false;
        this.restorePlayback();
      } else if (!wasRunning) {
        this.ensureTracksDesired();
      }
      return;
    }
    this.contextRunning = false;
    if (!this.backend || !this.available || !this.unlocked || this.suspended) return;
    if (this.playbackStopped || this.resumeInFlight) return;
    // Implicit context suspension/interruption (OS, audio focus, phone call): snapshot playback and stay stopped until it runs again.
    this.capturePlayback(this.readNow());
    this.resumeToken += 1;
    this.resumeInFlight = false;
    this.playbackStopped = true;
  }

  /** Poll the real context state when the backend can report it (also catches missed statechange events). */
  private observeContextState(): void {
    const b = this.backend;
    if (!b || typeof b.state !== 'function') return;
    let state: unknown;
    try { state = b.state(); } catch { this.backendErrors += 1; return; }
    if (typeof state === 'string') this.applyContextState(state);
  }

  private degrade(reason: string): void {
    this.detachContextState();
    this.available = false;
    this.reason = reason;
    this.backend = null;
    this.cache = null;
    this.contextRunning = false;
    this.resumeInFlight = false;
    this.active = [];
    this.loopDefs.clear();
    this.musicState = null;
    this.scheduledNext = null;
    this.ambienceState = null;
    this.stingState = null;
    this.lastTickAt = null;
    this.duckDepth = 0;
  }

  /** Called when a live backend call throws during play. Stops voices, keeps state for one safe rebuild on restore(). */
  private failContext(): void {
    const b = this.backend;
    this.resumeToken += 1;
    this.detachContextState();
    if (b) {
      for (const v of this.active) this.safeStop(v.handle);
      try {
        const closed = b.close?.();
        if (isThenable(closed)) closed.then(() => undefined, () => undefined);
      } catch { /* ignore */ }
    }
    this.available = false;
    this.reason = 'backend-play-failed';
    this.backend = null;
    this.contextRunning = false;
    this.resumeInFlight = false;
    this.playbackStopped = true;
    const now = this.lastNow;
    for (const v of this.active) {
      if (v.loopDefId) {
        const def = this.loopDefs.get(v.loopDefId);
        if (def) { def.voiceId = null; if (def.state === 'active') def.state = 'suspended'; }
      }
    }
    this.active = [];
    if (this.musicState) {
      const m = this.musicState;
      m.pausedOffsetSec = clamp(now - m.startedAt, 0, Math.max(0, m.durationSec - 0.005));
      this.safeStop(m.handle);
      m.handle = null;
      m.needsResume = true;
    }
    if (this.scheduledNext) {
      this.safeStop(this.scheduledNext.handle);
      this.scheduledNext = null;
    }
    if (this.ambienceState) {
      const a = this.ambienceState;
      a.pausedOffsetSec = a.durationSec > 0 ? (((now - a.startedAt) % a.durationSec) + a.durationSec) % a.durationSec : 0;
      this.safeStop(a.handle);
      a.handle = null;
      a.needsResume = true;
    }
    this.stopSting();
    this.lastTickAt = null;
    this.duckDepth = 0;
    this.degradeKind = 'context';
  }

  private degradeKind: 'init' | 'context' | null = null;

  private onResumeFailure(): void {
    this.resumeFailures += 1;
    this.contextRunning = false;
    if (!this.backend || this.suspended) return;
    // Optimistically started voices are rolled back to resumable state; nothing auto-retries.
    for (const v of this.active) this.safeStop(v.handle);
    for (const v of this.active) {
      if (v.loopDefId) {
        const def = this.loopDefs.get(v.loopDefId);
        if (def) { def.voiceId = null; if (def.state === 'active') def.state = 'suspended'; }
      }
    }
    this.active = [];
    const now = this.lastNow;
    if (this.musicState) {
      const m = this.musicState;
      if (m.handle) {
        this.safeStop(m.handle);
        m.handle = null;
        m.pausedOffsetSec = clamp(now - m.startedAt, 0, Math.max(0, m.durationSec - 0.005));
        m.needsResume = true;
      }
    }
    if (this.scheduledNext) { this.safeStop(this.scheduledNext.handle); this.scheduledNext = null; }
    if (this.ambienceState?.handle) {
      const a = this.ambienceState;
      this.safeStop(a.handle);
      a.handle = null;
      a.pausedOffsetSec = a.durationSec > 0 ? (((now - a.startedAt) % a.durationSec) + a.durationSec) % a.durationSec : 0;
      a.needsResume = true;
    }
    this.stopSting();
    this.playbackStopped = true;
    this.lastTickAt = null;
  }

  private requestResume(onSuccess?: () => void): void {
    const b = this.backend;
    if (!b) return;
    if (typeof b.resume !== 'function') {
      this.contextRunning = true;
      this.resumeInFlight = false;
      onSuccess?.();
      return;
    }
    const token = ++this.resumeToken;
    this.resumeInFlight = true;
    const done = (): void => {
      if (token !== this.resumeToken || this.disposed) return;
      this.resumeInFlight = false;
      let observed: string | undefined;
      const b = this.backend;
      if (b && typeof b.state === 'function') {
        try { const s = b.state(); if (typeof s === 'string') observed = s; } catch { this.backendErrors += 1; }
      }
      if (observed !== undefined && observed !== 'running') {
        // resume() settled but the real context is not running (still suspended/interrupted/closed): wait for a state transition or a new gesture.
        this.contextState = observed;
        this.contextRunning = false;
        if (this.available && this.unlocked && !this.suspended) this.playbackStopped = true;
        return;
      }
      if (observed === 'running') this.contextState = observed;
      this.contextRunning = true;
      onSuccess?.();
    };
    const fail = (): void => {
      if (token !== this.resumeToken || this.disposed) return;
      this.resumeInFlight = false;
      this.onResumeFailure();
    };
    try {
      const result = b.resume();
      if (isThenable(result)) result.then(done, fail); else done();
    } catch {
      fail();
    }
  }

  unlock(): void {
    if (this.disposed) return;
    if (!this.backend) {
      if (!this.initializeBackend()) return;
    }
    const wasSuspended = this.suspended;
    const wasStopped = this.playbackStopped;
    this.unlocked = true;
    // A user gesture is a foreground signal: it lifts an app-level suspend as well as unlocking the context.
    this.suspended = false;
    this.observeContextState();
    if (!this.available) return;
    if (this.contextRunning) {
      if (wasSuspended || wasStopped || this.playbackStopped) {
        this.playbackStopped = false;
        this.restorePlayback();
      } else {
        this.ensureTracksDesired();
      }
    } else if (!this.resumeInFlight) {
      this.requestResume(() => {
        if (this.disposed || this.suspended || !this.available) return;
        this.playbackStopped = false;
        this.restorePlayback();
      });
    }
    this.applyBusGains(false);
  }

  // ---- public events -------------------------------------------------------

  emit(event: AudioEvent): boolean {
    if (this.disposed) return false;
    this.tick();
    try {
      if (!this.validateEvent(event)) { this.invalidEvents += 1; return false; }
      return this.processEvent(event);
    } catch {
      this.internalErrors += 1;
      return false;
    }
  }

  emitMany(events: readonly AudioEvent[]): number {
    if (this.disposed || !Array.isArray(events)) return 0;
    this.tick();
    const ordered: Array<{ event: AudioEvent; index: number; priority: AudioPriority }> = [];
    for (let i = 0; i < events.length; i += 1) {
      const ev: unknown = events[i];
      if (!this.validateEvent(ev)) { this.invalidEvents += 1; continue; }
      ordered.push({ event: ev, index: i, priority: priorityOfEventKey(ev.key) });
    }
    ordered.sort((a, b) => a.priority - b.priority || a.index - b.index);
    let accepted = 0;
    for (const item of ordered) {
      try {
        if (this.processEvent(item.event)) accepted += 1;
      } catch {
        this.internalErrors += 1;
      }
    }
    return accepted;
  }

  private processEvent(event: AudioEvent): boolean {
    const key = event.key;
    if (isStingEventKey(key)) return this.onStingEvent(key as StingId);
    if (isBgmEventKey(key)) return this.onBgmEvent(key);
    if (isAmbienceEventKey(key)) return this.onAmbienceEvent(key);
    if (key === 'WPN_LOOP_STOP') return this.onLoopStop(event as WeaponLoopStopEvent);

    if (this.suspended) { this.recordDrop('suppressed-suspended'); return false; }
    if (!this.unlocked || !this.backend || !this.available || this.playbackStopped) { this.recordDrop('suppressed-unavailable'); return false; }
    if (this.paused && !key.startsWith('UI_')) { this.recordDrop('suppressed-paused'); return false; }
    if (!this.sfxEnabled) { this.recordDrop('suppressed-sfx-disabled'); return false; }
    if (key === 'WPN_LOOP_START') return this.onLoopStart(event as WeaponLoopStartEvent);

    const cue = this.resolveCue(event);
    if (!cue) { this.invalidEvents += 1; this.recordDrop('invalid-resolve'); return false; }
    const now = this.readNow();
    const identity = this.mergeIdentity(event, cue.recipeId, cue.variant);
    const last = this.lastPlayedAt.get(identity);
    if (last !== undefined) {
      const ageMs = (now - last) * 1000;
      if (ageMs >= 0 && ageMs < this.limits.mergeWindowMs) { this.merged += 1; return false; }
    }
    const priority = priorityOfEventKey(key);
    let sameKeyActive = 0;
    for (const v of this.active) if (!v.loop && v.key === key) sameKeyActive += 1;
    if (sameKeyActive >= this.limits.perKey) { this.recordDrop('per-key-cap'); return false; }
    if (!this.enforceAdmission(priority)) return false;
    const pcm = this.renderCue(cue);
    if (!pcm) return false;
    const voice = this.playForeground(pcm, key, priority, false, now, undefined);
    if (!voice) return false;
    this.lastPlayedAt.set(identity, now);
    if (priority === 0) {
      const durSec = pcm.length / Math.max(1, this.sampleRate);
      this.duckHoldUntil = Math.max(this.duckHoldUntil, now + durSec + 0.12);
    }
    return true;
  }

  private resolveCue(e: AudioEvent): ResolvedCue | null {
    const key = e.key;
    if (key === 'WPN_CAST' || key === 'WPN_HIT') {
      const ev = e as WeaponSfxEvent;
      return resolveWeaponEventCue(key, ev.sourceId, ev.skinId);
    }
    if (key === 'SI_TRIGGER') return resolveSpecialCue((e as SpecialTriggerEvent).sourceId);
    if (ENEMY_KEY_SET.has(key)) {
      const ev = e as EnemySfxEvent | EnemyPhaseEvent;
      return resolveEnemyCue(key as EnemySfxEvent['key'], ev.enemyId, ev.phase ?? 0);
    }
    if (WARNING_KEY_SET.has(key)) {
      const ev = e as WarningSfxEvent;
      return resolveWarningCue(key as WarningEventKey, { ringIndex: ev.ringIndex, phase: ev.phase });
    }
    if (key === 'PLAYER_HURT' || key === 'PLAYER_REVIVE') return resolvePlayerCue(key);
    if (key === 'PICKUP_XP' || key === 'PICKUP_GOLD') return resolvePickupCue(key);
    if (key === 'PICKUP_ITEM') return resolveItemCue((e as ItemPickupEvent).itemId);
    if (key === 'CHEST_SPAWN' || key === 'CHEST_OPEN' || key === 'CHEST_EVOLVE') {
      const ev = e as ChestSfxEvent;
      return resolveChestCue(key, ev.chestId ?? 'CHEST01');
    }
    if (key === 'WORLD_HIT' || key === 'WORLD_BREAK' || key === 'WORLD_USE') {
      const ev = e as WorldSfxEvent;
      return resolveWorldObjectCue(key, ev.objectId);
    }
    if (key === 'UI_TAP' || key === 'UI_CONFIRM' || key === 'UI_CANCEL' || key === 'UI_OPEN' || key === 'UI_CLOSE' || key === 'UI_TOGGLE' || key === 'UI_ERROR' || key === 'UI_REWARD' || key === 'UI_ACHIEVEMENT' || key === 'UI_PURCHASE') {
      return resolveUiCue(key as UiEventKey);
    }
    if (LEVEL_KEY_SET.has(key)) return resolveLevelCue(key as LevelEventKey);
    return null;
  }

  private mergeIdentity(e: AudioEvent, recipeId: string, variant: string): string {
    const key = e.key;
    let detail = '';
    if (key === 'WPN_CAST' || key === 'WPN_HIT') detail = (e as WeaponSfxEvent).sourceId;
    else if (key === 'SI_TRIGGER') detail = (e as SpecialTriggerEvent).sourceId;
    else if (ENEMY_KEY_SET.has(key)) {
      const ev = e as EnemySfxEvent | EnemyPhaseEvent;
      detail = `${ev.enemyId}|${ev.phase ?? 0}`;
    } else if (WARNING_KEY_SET.has(key)) {
      const ev = e as WarningSfxEvent;
      detail = `${ev.sourceId ?? ''}|${ev.ringIndex ?? ''}|${ev.phase ?? ''}`;
    } else if (key === 'PICKUP_ITEM') detail = (e as ItemPickupEvent).itemId;
    else if (key === 'CHEST_SPAWN' || key === 'CHEST_OPEN' || key === 'CHEST_EVOLVE') detail = (e as ChestSfxEvent).chestId ?? '';
    else if (key === 'WORLD_HIT' || key === 'WORLD_BREAK' || key === 'WORLD_USE') detail = (e as WorldSfxEvent).objectId;
    else if (key === 'UI_TOGGLE') detail = String((e as UiToggleEvent).on);
    return `${key}|${detail}|${recipeId}|${variant}`;
  }

  // ---- loops ---------------------------------------------------------------

  private onLoopStart(ev: WeaponLoopStartEvent): boolean {
    const cue = resolveWeaponEventCue('WPN_LOOP_START', ev.sourceId, ev.skinId, ev.sourceId);
    if (!cue) { this.recordDrop('loop-unsupported'); return false; }
    const now = this.readNow();
    const variant = cue.variant;
    const instanceId = ev.instanceId;
    // Restarting the same instance replaces the old definition/voice.
    const existing = this.loopDefs.get(instanceId);
    if (existing) {
      const prevVoice = this.active.find((v) => v.id === existing.voiceId);
      if (prevVoice) this.removeVoice(prevVoice, true, true);
      this.loopDefs.delete(instanceId);
    }
    // Same source+variant loop cap: stop the oldest definitions.
    const sameSource = Array.from(this.loopDefs.values()).filter((d) => d.sourceId === ev.sourceId && d.variant === variant).sort((a, b) => a.order - b.order);
    while (sameSource.length >= this.limits.perLoopSource) {
      const oldest = sameSource.shift();
      if (!oldest) break;
      this.killLoopDef(oldest.instanceId);
    }
    const pcm = this.renderCue(cue);
    if (!pcm) return false;
    if (!this.enforceAdmission(3)) return false;
    const def: LoopDef = {
      instanceId, sourceId: ev.sourceId, skinId: ev.skinId, variant, priority: 3,
      state: 'active', voiceId: null, order: ++this.loopOrderSeq,
    };
    const voice = this.playForeground(pcm, 'WPN_LOOP_START', 3, true, now, instanceId);
    if (!voice) return false;
    def.voiceId = voice.id;
    this.loopDefs.set(instanceId, def);
    return true;
  }

  private onLoopStop(ev: WeaponLoopStopEvent): boolean {
    if (this.disposed) return false;
    const def = this.loopDefs.get(ev.instanceId);
    if (def) {
      if (def.voiceId !== null) {
        const v = this.active.find((x) => x.id === def.voiceId);
        if (v) this.removeVoice(v, true, false);
      }
      this.loopDefs.delete(ev.instanceId);
    }
    if (ev.sourceId !== undefined) {
      // Stop any orphaned voice for the same instance even if the definition was lost.
      for (const v of [...this.active]) {
        if (v.loop && v.loopDefId === undefined && v.key === 'WPN_LOOP_START') {
          // No definition id stored on orphan; nothing to match safely.
          void v;
        }
      }
    }
    return true;
  }

  private killLoopDef(instanceId: string): void {
    const def = this.loopDefs.get(instanceId);
    if (!def) return;
    if (def.voiceId !== null) {
      const v = this.active.find((x) => x.id === def.voiceId);
      if (v) {
        v.loopDefId = undefined;
        this.removeVoice(v, true, false);
      }
    }
    this.loopDefs.delete(instanceId);
  }

  private restoreRetainedLoops(): void {
    if (!this.backend || !this.available) return;
    const defs = Array.from(this.loopDefs.values()).sort((a, b) => a.order - b.order);
    for (const def of defs) {
      if (def.state === 'active') {
        const stillActive = def.voiceId !== null && this.active.some((v) => v.id === def.voiceId);
        if (stillActive) continue;
      }
      if (this.paused) { def.state = this.paused ? 'paused' : def.state; def.voiceId = null; continue; }
      if (!this.sfxEnabled) { def.voiceId = null; continue; }
      const cue = resolveWeaponEventCue('WPN_LOOP_START', def.sourceId, def.skinId, def.sourceId);
      if (!cue) { this.loopDefs.delete(def.instanceId); continue; }
      const pcm = this.renderCue(cue);
      if (!pcm) { this.loopDefs.delete(def.instanceId); continue; }
      if (!this.enforceAdmission(3)) { def.voiceId = null; continue; }
      const now = this.readNow();
      const voice = this.playForeground(pcm, 'WPN_LOOP_START', 3, true, now, def.instanceId);
      if (voice) { def.state = 'active'; def.voiceId = voice.id; } else { this.loopDefs.delete(def.instanceId); }
    }
  }

  // ---- admission / voice management ---------------------------------------

  private enforceAdmission(priority: AudioPriority): boolean {
    const capP = this.limits.perPriority[priority] ?? this.limits.maxActiveVoices;
    const atPriority = this.active.filter((v) => v.priority === priority);
    if (atPriority.length >= capP) {
      if (priority === 0 && atPriority.length > 0) {
        const victim = atPriority.reduce((a, b) => (a.order <= b.order ? a : b));
        this.preemptedP0 += 1;
        this.preemptions += 1;
        this.removeVoice(victim, true, true);
      } else {
        this.recordDrop('priority-cap');
        return false;
      }
    }
    if (this.active.length >= this.limits.maxActiveVoices) {
      let victim: ActiveVoice | null = null;
      for (const v of this.active) {
        if (v.priority <= priority) continue;
        if (!victim || v.priority > victim.priority || (v.priority === victim.priority && v.order < victim.order)) victim = v;
      }
      if (!victim) { this.recordDrop('voice-cap'); return false; }
      this.preemptions += 1;
      this.removeVoice(victim, true, true);
    }
    return true;
  }

  private removeVoice(v: ActiveVoice, stop: boolean, removeDef: boolean): void {
    const index = this.active.indexOf(v);
    if (index >= 0) this.active.splice(index, 1);
    if (v.finished) return;
    v.finished = true;
    if (stop) this.safeStop(v.handle);
    v.handle = null;
    if (removeDef && v.loopDefId) {
      const def = this.loopDefs.get(v.loopDefId);
      if (def && def.voiceId === v.id) this.loopDefs.delete(v.loopDefId);
    }
  }

  private onVoiceEnded(voiceId: number): void {
    const v = this.active.find((x) => x.id === voiceId);
    if (!v) return;
    v.finished = true;
    v.handle = null;
    this.removeVoice(v, false, false);
  }

  private safeStop(handle: VoiceHandle | null): void {
    if (!handle) return;
    try { handle.stop(); } catch { this.backendErrors += 1; }
  }

  private playForeground(pcm: Float32Array, key: string, priority: AudioPriority, loop: boolean, now: number, loopDefId: string | undefined): ActiveVoice | null {
    const b = this.backend;
    if (!b) return null;
    const bus: 'sfx' | 'ui' = key.startsWith('UI_') ? 'ui' : 'sfx';
    const id = ++this.voiceSeq;
    const voice: ActiveVoice = {
      id, key, priority, bus, loop, handle: null, startedAt: now,
      endsAt: loop ? Number.POSITIVE_INFINITY : now + pcm.length / this.sampleRate,
      order: ++this.orderSeq, loopDefId, finished: false,
    };
    const options: PlayOptions = {
      bus, gain: PRIORITY_TRIM[priority] ?? 0.75, loop,
      onEnded: () => this.onVoiceEnded(id),
    };
    let handle: VoiceHandle;
    try {
      handle = b.play(pcm, options);
      if (!handle || typeof handle.stop !== 'function') throw new TypeError('backend.play returned an invalid handle');
    } catch {
      this.backendErrors += 1;
      this.recordDrop('backend-error');
      this.failContext();
      return null;
    }
    voice.handle = handle;
    this.active.push(voice);
    if (voice.finished) this.removeVoice(voice, false, false);
    return voice;
  }

  private clearForeground(keepLoopDefs: boolean): void {
    for (const v of [...this.active]) {
      const def = v.loopDefId ? this.loopDefs.get(v.loopDefId) : undefined;
      this.removeVoice(v, true, false);
      if (def && def.voiceId === v.id) {
        def.voiceId = null;
        if (keepLoopDefs) def.state = this.suspended ? 'suspended' : 'paused';
      }
    }
    this.active = [];
    if (!keepLoopDefs) this.loopDefs.clear();
    this.lastPlayedAt.clear();
  }

  private pruneVoices(now: number): void {
    for (const v of [...this.active]) {
      if (v.finished) continue;
      if (!v.loop && now >= v.endsAt) {
        v.finished = true;
        v.handle = null;
        const idx = this.active.indexOf(v);
        if (idx >= 0) this.active.splice(idx, 1);
      }
    }
  }

  // ---- synthesis rendering -------------------------------------------------

  private renderCue(cue: ResolvedCue): Float32Array | null {
    const b = this.backend;
    const cache = this.cache;
    if (!b || !cache) return null;
    const sr = b.sampleRate;
    const key = `${cue.recipeId}|${cue.variant}|${sr}`;
    const cached = cache.get(key);
    if (cached) return cached;
    try {
      const estimate = estimateVoiceBytes(cue.spec, sr);
      if (!Number.isFinite(estimate) || estimate <= 0 || estimate > this.limits.renderBytes) {
        this.refusedRenders += 1;
        this.recordDrop('render-budget');
        return null;
      }
      const dspSeed = deriveSeed(this.seed, 'voice', cue.recipeId, cue.variant, sr);
      const rendered = renderVoice(cue.spec, { sampleRate: sr, seed: dspSeed });
      this.renderCount += 1;
      const mono = downmixMono(rendered);
      if (mono.byteLength === 0 || mono.byteLength > this.limits.renderBytes) {
        this.refusedRenders += 1;
        this.recordDrop('render-budget');
        return null;
      }
      cache.set(key, mono);
      return mono;
    } catch {
      this.renderErrors += 1;
      this.recordDrop('render-error');
      return null;
    }
  }

  // ---- controls ------------------------------------------------------------

  pause(): void {
    if (this.disposed) return;
    this.paused = true;
    if (!this.backend || !this.available) return;
    this.clearForeground(true);
  }

  resume(): void {
    if (this.disposed) return;
    const wasPaused = this.paused;
    this.paused = false;
    if (!this.backend || !this.available || !this.unlocked || this.suspended || this.playbackStopped) return;
    if (wasPaused) this.restoreRetainedLoops();
  }

  suspend(): void {
    if (this.disposed || this.suspended) return;
    this.suspended = true;
    const b = this.backend;
    this.capturePlayback(this.readNow());
    this.resumeToken += 1;
    this.resumeInFlight = false;
    if (b) {
      try {
        const result = b.suspend?.();
        if (isThenable(result)) {
          this.contextRunning = false;
          result.then(() => undefined, () => { this.backendErrors += 1; });
        } else if (typeof b.suspend === 'function') {
          this.contextRunning = false;
        }
      } catch {
        this.backendErrors += 1;
      }
    }
  }

  /** Snapshot live playback into resumable offsets and stop backend sources (app suspend or implicit context loss). */
  private capturePlayback(now: number): void {
    this.stopSting();
    for (const v of this.active) this.safeStop(v.handle);
    for (const v of this.active) {
      if (v.loopDefId) {
        const def = this.loopDefs.get(v.loopDefId);
        if (def) { def.voiceId = null; def.state = 'suspended'; }
      }
    }
    this.active = [];
    this.lastPlayedAt.clear();
    if (this.musicState && this.musicState.handle) {
      const m = this.musicState;
      m.pausedOffsetSec = clamp(now - m.startedAt, 0, Math.max(0, m.durationSec - 0.005));
      this.safeStop(m.handle);
      m.handle = null;
      m.needsResume = true;
    }
    if (this.scheduledNext) {
      this.safeStop(this.scheduledNext.handle);
      this.scheduledNext = null;
    }
    if (this.ambienceState && this.ambienceState.handle) {
      const a = this.ambienceState;
      a.pausedOffsetSec = a.durationSec > 0 ? (((now - a.startedAt) % a.durationSec) + a.durationSec) % a.durationSec : 0;
      this.safeStop(a.handle);
      a.handle = null;
      a.needsResume = true;
    }
    this.lastTickAt = null;
    this.duckDepth = 0;
  }

  restore(): void {
    if (this.disposed) return;
    const wasSuspended = this.suspended;
    this.suspended = false;
    // Context failure rebuild: at most once, at this safe time.
    if (!this.backend && this.unlocked && this.degradeKind === 'context' && this.contextRebuilds === 0) {
      this.contextRebuilds += 1;
      this.backendAttempted = false;
      this.resumeToken += 1;
      if (!this.initializeBackend()) return;
      this.degradeKind = null;
      this.unlocked = true;
      if (this.contextRunning) {
        this.playbackStopped = false;
        this.restorePlayback();
        return;
      }
      this.contextRunning = false;
      this.requestResume(() => {
        if (this.disposed || this.suspended || !this.available) return;
        this.playbackStopped = false;
        this.restorePlayback();
      });
      return;
    }
    if (!this.backend || !this.available || !this.unlocked) return;
    this.observeContextState();
    if (!this.available) return;
    if (this.contextRunning) {
      if (wasSuspended || this.playbackStopped) {
        this.playbackStopped = false;
        this.restorePlayback();
      } else {
        this.applyBusGains(false);
      }
      return;
    }
    if (this.resumeInFlight) return;
    this.requestResume(() => {
      if (this.disposed || this.suspended || !this.available) return;
      this.playbackStopped = false;
      this.restorePlayback();
    });
  }

  private restorePlayback(): void {
    if (this.disposed || this.suspended || !this.backend || !this.available || !this.unlocked) return;
    const now = this.readNow();
    this.restoreRetainedLoops();
    if (this.musicState && this.musicState.needsResume) {
      const m = this.musicState;
      const offset = clamp(m.pausedOffsetSec, 0, Math.max(0, m.durationSec - 0.005));
      if (this.scheduledNext) { this.safeStop(this.scheduledNext.handle); this.scheduledNext = null; }
      const handle = this.playBackendHandle(m.pcm, {
        bus: 'music', gain: 1, loop: false, offsetSec: offset, whenSec: now,
        onEnded: () => this.onMusicEnded(m),
      });
      if (!handle) return;
      m.handle = handle;
      m.startedAt = now - offset;
      m.needsResume = false;
      m.pausedOffsetSec = 0;
      m.ended = false;
      this.scheduledNext = null;
    }
    if (this.ambienceState && this.ambienceState.needsResume) {
      const a = this.ambienceState;
      const offset = a.durationSec > 0 ? a.pausedOffsetSec % a.durationSec : 0;
      const handle = this.playBackendHandle(a.pcm, { bus: 'music', gain: 1, loop: true, offsetSec: offset, whenSec: now });
      if (!handle) return;
      a.handle = handle;
      a.startedAt = now - offset;
      a.needsResume = false;
      a.pausedOffsetSec = 0;
    }
    this.lastTickAt = null;
    this.ensureTracksDesired();
    this.applyBusGains(true);
  }

  setMusicEnabled(enabled: boolean): void {
    if (this.disposed) return;
    this.musicEnabled = Boolean(enabled);
    this.applyBusGains(false);
  }

  setSfxEnabled(enabled: boolean): void {
    if (this.disposed) return;
    const on = Boolean(enabled);
    if (!on) {
      // Stop foreground voices and forget loops; suspended/paused definitions are cleared too.
      this.clearForeground(false);
      this.lastPlayedAt.clear();
    }
    this.sfxEnabled = on;
    this.applyBusGains(false);
  }

  private applyBusGains(force: boolean): void {
    const b = this.backend;
    if (!b) return;
    let musicGain = 0;
    if (this.musicEnabled) musicGain = dbToGain(-this.limits.duckDb * this.duckDepth);
    const sfxGain = this.sfxEnabled ? 1 : 0;
    const target: Record<AudioBus, number> = { music: clamp01(musicGain), sfx: sfxGain, ui: sfxGain };
    for (const bus of AUDIO_BUSES) {
      const next = target[bus];
      if (!force && Math.abs(this.lastBusGains[bus] - next) <= 1e-5) continue;
      this.lastBusGains[bus] = next;
      try { b.setBusGain(bus, next); } catch { this.backendErrors += 1; }
    }
  }

  tick(): void {
    if (this.disposed) return;
    const b = this.backend;
    if (!b || !this.available || !this.unlocked) return;
    if (this.suspended) return;
    try {
      this.observeContextState();
      if (this.suspended || !this.available || !this.contextRunning || this.playbackStopped) return;
      const now = this.readNow();
      this.pruneVoices(now);
      this.updateMusic(now);
      this.updateDuck(now);
      this.applyBusGains(false);
    } catch {
      this.internalErrors += 1;
    }
  }

  private readNow(): number {
    const b = this.backend;
    if (!b) return this.lastNow;
    try {
      const t = b.nowSec();
      if (Number.isFinite(t) && t >= 0) this.lastNow = t;
    } catch {
      this.backendErrors += 1;
    }
    return this.lastNow;
  }

  private updateDuck(now: number): void {
    const dt = this.lastTickAt === null ? 0 : Math.max(0, now - this.lastTickAt);
    this.lastTickAt = now;
    const target = now < this.duckHoldUntil ? 1 : 0;
    if (target > this.duckDepth) {
      this.duckDepth = Math.min(target, this.duckDepth + dt / (this.limits.duckAttackMs / 1000));
    } else if (target < this.duckDepth) {
      this.duckDepth = Math.max(target, this.duckDepth - dt / (this.limits.duckReleaseMs / 1000));
    }
  }

  // ---- screen routing / round management -----------------------------------

  showScreen(screenId: ScreenId, options?: ShowScreenOptions): void {
    if (this.disposed) return;
    if (!SCREEN_SET.has(screenId)) { this.invalidEvents += 1; return; }
    if (this.screen === screenId) {
      if (screenId === 'UI17') return;
      if (RUN_SCREENS.includes(screenId)) {
        const nextMap = options?.mapId;
        if (nextMap !== undefined && MAP_SET.has(nextMap) && nextMap !== this.mapId) {
          this.enterRun(nextMap, screenId);
        }
      }
      return;
    }
    const newZone = zoneOfScreen(screenId);
    if (newZone === 'run') {
      const prevZone = this.screen === null ? null : zoneOfScreen(this.screen);
      if (prevZone === 'run') {
        // In-run pages and overlays (HUD/level-up/chest/pause) share one
        // uninterrupted round: only an explicit valid map change starts over.
        const requested = options?.mapId;
        if (requested !== undefined && MAP_SET.has(requested) && requested !== this.mapId) {
          this.enterRun(requested, screenId);
        } else {
          this.screen = screenId;
        }
        return;
      }
      const requested = options?.mapId;
      const map = requested !== undefined && MAP_SET.has(requested) ? requested : (this.lastMapId ?? 'M01');
      this.enterRun(map, screenId);
      return;
    }
    if (newZone === 'result') {
      this.screen = screenId;
      this.enterResult(options?.outcome ?? 'victory');
      return;
    }
    // menu
    const prev = this.screen;
    this.screen = screenId;
    if (prev === null || zoneOfScreen(prev) !== 'menu') {
      this.enterMenu();
      this.screen = screenId;
    }
  }

  private preScreenTransition(): void {
    const now = this.readNow();
    void now;
    for (const v of [...this.active]) this.removeVoice(v, true, false);
    this.active = [];
    this.loopDefs.clear();
    this.lastPlayedAt.clear();
  }

  private enterRun(mapId: MapId, screenId: ScreenId): void {
    this.preScreenTransition();
    this.clearMusic();
    this.clearAmbience();
    this.stopSting();
    this.resultStingPlayed = false;
    this.roundCounter += 1;
    this.roundActive = true;
    this.mapId = mapId;
    this.lastMapId = mapId;
    this.roundSeed = deriveSeed(this.seed, 'round', this.roundCounter, mapId);
    this.screen = screenId;
    this.desiredBgm = BGM_FOR_MAP[mapId];
    this.desiredAmbience = AMB_FOR_MAP[mapId];
    if (!this.backend || !this.available || !this.unlocked || this.suspended || this.playbackStopped) return;
    this.startMusicTrack(this.desiredBgm, this.roundSeed);
    this.startAmbience(this.desiredAmbience);
  }

  private enterResult(outcome: ResultOutcome): void {
    this.preScreenTransition();
    this.clearMusic();
    this.clearAmbience();
    this.stopSting();
    this.roundActive = false;
    this.desiredBgm = null;
    this.desiredAmbience = null;
    this.resultOutcome = outcome;
    this.resultStingPlayed = true; // consumed once per result visit, even if currently unavailable/suspended
    this.playSting(outcome === 'defeat' ? 'STG_DEFEAT' : 'STG_VICTORY');
  }

  private enterMenu(): void {
    this.preScreenTransition();
    this.clearMusic();
    this.clearAmbience();
    this.stopSting();
    this.roundActive = false;
    this.mapId = null;
    this.desiredBgm = 'MAIN';
    this.desiredAmbience = 'MAIN';
    this.resultStingPlayed = false;
    if (!this.backend || !this.available || !this.unlocked || this.suspended || this.playbackStopped) return;
    this.startMusicTrack('MAIN', this.seed);
    this.startAmbience('MAIN');
  }

  resetRound(): void {
    if (this.disposed) return;
    // Alias that clears an old run only; menu/result music is left untouched.
    if (!this.roundActive) return;
    this.preScreenTransition();
    this.clearMusic();
    this.clearAmbience();
    this.stopSting();
    this.desiredBgm = null;
    this.desiredAmbience = null;
    this.roundActive = false;
    this.mapId = null;
    this.screen = null;
  }

  resetSession(options?: ResetSessionOptions): void {
    if (this.disposed) return;
    this.preScreenTransition();
    this.clearMusic();
    this.clearAmbience();
    this.stopSting();
    this.roundActive = false;
    this.roundCounter = 0;
    this.roundSeed = 0;
    this.mapId = null;
    this.resultStingPlayed = false;
    this.paused = false;
    if (options?.musicEnabled !== undefined) this.musicEnabled = Boolean(options.musicEnabled);
    else this.musicEnabled = true;
    if (options?.sfxEnabled !== undefined) this.sfxEnabled = Boolean(options.sfxEnabled);
    else this.sfxEnabled = true;
    this.duckDepth = 0;
    this.duckHoldUntil = 0;
    this.lastTickAt = null;
    this.lastPlayedAt.clear();
    this.loopDefs.clear();
    // Restart music for the current page from phrase 0 (if any).
    if (this.screen === null) return;
    const zone = zoneOfScreen(this.screen);
    if (zone === 'menu') {
      this.desiredBgm = 'MAIN';
      this.desiredAmbience = 'MAIN';
      if (this.running()) { this.startMusicTrack('MAIN', this.seed); this.startAmbience('MAIN'); }
    } else if (zone === 'run' && this.unlocked) {
      const map = this.lastMapId;
      this.roundCounter += 1;
      this.roundActive = true;
      this.mapId = map;
      this.roundSeed = deriveSeed(this.seed, 'round', this.roundCounter, map);
      this.desiredBgm = BGM_FOR_MAP[map];
      this.desiredAmbience = AMB_FOR_MAP[map];
      if (this.running()) {
        this.startMusicTrack(this.desiredBgm, this.roundSeed);
        this.startAmbience(this.desiredAmbience);
      }
    } else if (zone === 'result') {
      this.desiredBgm = null;
      this.desiredAmbience = null;
      this.resultStingPlayed = true;
      if (this.running()) this.playSting(this.resultOutcome === 'defeat' ? 'STG_DEFEAT' : 'STG_VICTORY');
    }
    this.applyBusGains(false);
  }

  private running(): boolean {
    return !!this.backend && this.available && this.unlocked && !this.suspended && !this.playbackStopped;
  }

  dispose(): void {
    if (this.disposed) return;
    this.preScreenTransition();
    this.stopSting();
    this.stopMusicHandles();
    this.stopAmbienceHandle();
    this.musicState = null;
    this.scheduledNext = null;
    this.ambienceState = null;
    this.stingState = null;
    this.desiredBgm = null;
    this.desiredAmbience = null;
    this.resumeToken += 1;
    this.detachContextState();
    const b = this.backend;
    this.backend = null;
    this.cache = null;
    this.available = false;
    this.reason = 'disposed';
    this.disposed = true;
    if (b) {
      try {
        const closed = b.close?.();
        if (isThenable(closed)) closed.then(() => undefined, () => undefined);
      } catch { /* ignore */ }
    }
  }

  // ---- music / ambience / stings -------------------------------------------

  private onBgmEvent(key: MusicEventKey): boolean {
    const suffix = key.slice(4);
    if (isMusicTrackId(suffix)) {
      const track = suffix as MusicTrackId;
      const amb = AMB_FOR_BGM[track];
      const sameDesired = this.desiredBgm === track && this.desiredAmbience === amb;
      const musicAlive = (this.musicState?.trackId === track && (!!this.musicState.handle || this.musicState.needsResume || this.musicState.ended))
        || (this.scheduledNext?.state.trackId === track && (!!this.scheduledNext.handle || this.scheduledNext.state.ended));
      const ambAlive = this.ambienceState?.bedId === amb && !!this.ambienceState.handle && !this.ambienceState.needsResume;
      this.desiredBgm = track;
      this.desiredAmbience = amb;
      if (sameDesired && musicAlive && ambAlive) return true; // idempotent same key
      if (this.screen === 'UI17') this.resultStingPlayed = true;
      this.stopSting();
      if (!this.backend || !this.available || !this.unlocked || this.suspended || this.playbackStopped) return true;
      const seed = this.seedForTrack(track);
      this.startMusicTrack(track, seed);
      this.startAmbience(amb);
      return true;
    }
    if (key.startsWith('STG_')) {
      const sting: StingId = key === 'STG_DEFEAT' ? 'STG_DEFEAT' : 'STG_VICTORY';
      return this.onStingEvent(sting);
    }
    return false;
  }

  private onAmbienceEvent(key: MusicEventKey): boolean {
    const suffix = key.slice(4);
    if (!isAmbienceBedId(suffix)) return false;
    const bed = suffix as AmbienceBedId;
    const alive = this.ambienceState?.bedId === bed && !!this.ambienceState.handle && !this.ambienceState.needsResume;
    if (this.desiredAmbience === bed && (alive || !this.running())) { this.desiredAmbience = bed; return true; }
    this.desiredAmbience = bed;
    if (!this.running()) return true;
    this.startAmbience(bed);
    return true;
  }

  private onStingEvent(sting: StingId): boolean {
    if (this.disposed) return false;
    if (this.suspended) { this.recordDrop('suppressed-suspended'); return false; }
    if (!this.unlocked || !this.backend || !this.available || this.playbackStopped) { this.recordDrop('suppressed-unavailable'); return false; }
    if (this.screen === 'UI17' && this.resultStingPlayed) {
      return true; // one-shot per result visit, never replayed on the result page
    }
    if (this.stingState && this.stingState.key === sting && this.stingState.handle) {
      return true; // same sting already ringing; one-shot until it finishes or screen changes
    }
    return this.playSting(sting);
  }

  private playSting(key: StingId): boolean {
    const b = this.backend;
    if (!b || !this.available || !this.unlocked || this.suspended || this.playbackStopped) return false;
    this.stopSting();
    if (!this.musicEnabled) return true; // mute state: consume the one-shot silently
    try {
      const sr = b.sampleRate;
      const result = renderSting(key, { sampleRate: sr, seed: deriveSeed(this.seed, 'sting-seed', key) });
      this.renderCount += 1;
      if (result.pcm.byteLength === 0 || result.pcm.byteLength > this.limits.renderBytes) {
        this.refusedRenders += 1;
        this.recordDrop('render-budget');
        return false;
      }
      const now = this.readNow();
      let handle: VoiceHandle | null = null;
      handle = this.playBackendHandle(result.pcm, {
        bus: 'music', gain: 1, loop: false, whenSec: now,
        onEnded: () => {
          if (handle && this.stingState && this.stingState.handle === handle) this.stingState = null;
        },
      });
      if (!handle) return false;
      this.stingState = { key, handle, endedAt: now + result.durationSec };
      return true;
    } catch {
      this.renderErrors += 1;
      this.recordDrop('render-error');
      return false;
    }
  }

  private stopSting(): void {
    if (!this.stingState) return;
    this.safeStop(this.stingState.handle);
    this.stingState = null;
  }

  private seedForTrack(track: MusicTrackId): number {
    if (this.roundActive && this.mapId && track === BGM_FOR_MAP[this.mapId]) return this.roundSeed;
    return this.seed;
  }

  private startMusicTrack(track: MusicTrackId, seed: number): void {
    this.stopMusicHandles();
    this.musicState = null;
    this.scheduledNext = null;
    const b = this.backend;
    if (!b || !this.available || !this.unlocked || this.suspended || this.playbackStopped) return;
    try {
      const phrase = renderMusicPhrase({ trackId: track, sampleRate: b.sampleRate, seed, phraseIndex: 0 });
      this.renderCount += 1;
      if (phrase.pcm.byteLength === 0 || phrase.pcm.byteLength > this.limits.renderBytes) {
        this.refusedRenders += 1;
        this.recordDrop('render-budget');
        return;
      }
      const now = this.readNow();
      const state = this.beginMusicPhrase(track, seed, phrase, now, now);
      if (state) this.musicState = state;
    } catch {
      this.renderErrors += 1;
      this.recordDrop('render-error');
    }
  }

  /** Start one rendered music phrase now or schedule it at an absolute clock time. */
  private beginMusicPhrase(track: MusicTrackId, seed: number, phrase: MusicPhrase, startedAt: number, whenSec: number): MusicState | null {
    let state: MusicState | null = null;
    const handle = this.playBackendHandle(phrase.pcm, {
      bus: 'music', gain: 1, loop: false, whenSec,
      onEnded: () => { if (state) this.onMusicEnded(state); },
    });
    if (!handle) return null;
    state = {
      trackId: track, phraseIndex: phrase.phraseIndex, seed, pcm: phrase.pcm, durationSec: phrase.durationSec, bars: phrase.bars,
      startedAt, handle, needsResume: false, pausedOffsetSec: 0, ended: false,
    };
    return state;
  }

  /** Natural end of a music source: clear the retired handle so diagnostics/restore never treat it as playing. */
  private onMusicEnded(state: MusicState): void {
    if (state.ended) return;
    if (state !== this.musicState && this.scheduledNext?.state !== state) return;
    state.ended = true;
    state.handle = null;
    if (this.scheduledNext && this.scheduledNext.state === state) this.scheduledNext.handle = null;
  }

  private promoteScheduledMusic(now: number): void {
    const next = this.scheduledNext;
    if (!next) return;
    if (now < next.startAt - 0.002 && !next.state.ended) return;
    this.scheduledNext = null;
    if (this.musicState) {
      const prev = this.musicState;
      this.safeStop(prev.handle);
      prev.handle = null;
      prev.ended = true;
    }
    next.state.handle = next.handle;
    if (!next.handle) next.state.ended = true;
    this.musicState = next.state;
  }

  private stopMusicHandles(): void {
    if (this.musicState) { this.safeStop(this.musicState.handle); this.musicState.handle = null; }
    if (this.scheduledNext) { this.safeStop(this.scheduledNext.handle); this.scheduledNext.handle = null; }
  }

  private clearMusic(): void {
    this.stopMusicHandles();
    this.musicState = null;
    this.scheduledNext = null;
  }

  private updateMusic(now: number): void {
    const b = this.backend;
    if (!b || !this.available) return;
    this.promoteScheduledMusic(now);
    const cur = this.musicState;
    if (!cur) return;
    try {
      const endAt = cur.startedAt + cur.durationSec;
      if (!cur.ended && now < endAt) {
        if (this.scheduledNext || now < endAt - SCHEDULE_LEAD_SEC) return;
        // Pre-render and schedule the next phrase so the boundary is continuous.
        const phrase: MusicPhrase = renderMusicPhrase({ trackId: cur.trackId, sampleRate: b.sampleRate, seed: cur.seed, phraseIndex: cur.phraseIndex + 1 });
        this.renderCount += 1;
        if (phrase.pcm.byteLength === 0 || phrase.pcm.byteLength > this.limits.renderBytes) {
          this.refusedRenders += 1;
          this.recordDrop('render-budget');
          return;
        }
        const scheduled = this.beginMusicPhrase(cur.trackId, cur.seed, phrase, endAt, endAt);
        if (!scheduled) return;
        this.scheduledNext = { handle: scheduled.handle, startAt: endAt, state: scheduled };
        return;
      }
      // Ended naturally (onEnded cleared the handle) or the clock ran past its end while ticks were not delivered.
      if (this.scheduledNext) return;
      if (cur.handle) { this.safeStop(cur.handle); cur.handle = null; }
      cur.ended = true;
      const phrase: MusicPhrase = renderMusicPhrase({ trackId: cur.trackId, sampleRate: b.sampleRate, seed: cur.seed, phraseIndex: cur.phraseIndex + 1 });
      this.renderCount += 1;
      if (phrase.pcm.byteLength === 0 || phrase.pcm.byteLength > this.limits.renderBytes) {
        this.refusedRenders += 1;
        this.recordDrop('render-budget');
        return;
      }
      const state = this.beginMusicPhrase(cur.trackId, cur.seed, phrase, now, now);
      if (!state) return;
      this.musicState = state;
      this.scheduledNext = null;
    } catch {
      this.renderErrors += 1;
      this.recordDrop('render-error');
    }
  }

  private startAmbience(bedId: AmbienceBedId): void {
    this.stopAmbienceHandle();
    this.ambienceState = null;
    const b = this.backend;
    if (!b || !this.available || !this.unlocked || this.suspended || this.playbackStopped) return;
    try {
      const ambientSeed = this.roundActive && this.mapId && bedId === AMB_FOR_MAP[this.mapId]
        ? deriveSeed(this.seed, 'ambience-bed', bedId, this.roundCounter)
        : deriveSeed(this.seed, 'ambience-bed', bedId, 0);
      const loop: AmbienceLoop = renderAmbienceLoop(bedId, b.sampleRate, ambientSeed);
      this.renderCount += 1;
      if (loop.pcm.byteLength === 0 || loop.pcm.byteLength > this.limits.renderBytes) {
        this.refusedRenders += 1;
        this.recordDrop('render-budget');
        return;
      }
      const now = this.readNow();
      const handle = this.playBackendHandle(loop.pcm, { bus: 'music', gain: 1, loop: true, whenSec: now });
      if (!handle) return;
      this.ambienceState = {
        bedId, pcm: loop.pcm, durationSec: loop.durationSec, startedAt: now, handle, needsResume: false, pausedOffsetSec: 0,
      };
    } catch {
      this.renderErrors += 1;
      this.recordDrop('render-error');
    }
  }

  private stopAmbienceHandle(): void {
    if (this.ambienceState) { this.safeStop(this.ambienceState.handle); this.ambienceState.handle = null; }
  }

  private clearAmbience(): void {
    this.stopAmbienceHandle();
    this.ambienceState = null;
  }

  private ensureTracksDesired(): void {
    if (!this.running()) return;
    const wantBgm = this.desiredBgm;
    if (!wantBgm) {
      if (this.musicState || this.scheduledNext) this.clearMusic();
    } else if (!(this.musicState && this.musicState.trackId === wantBgm && (this.musicState.handle || this.musicState.needsResume || this.musicState.ended))) {
      this.startMusicTrack(wantBgm, this.seedForTrack(wantBgm));
    }
    const wantAmb = this.desiredAmbience;
    if (!wantAmb) {
      if (this.ambienceState) this.clearAmbience();
    } else if (!(this.ambienceState && this.ambienceState.bedId === wantAmb && (this.ambienceState.handle || this.ambienceState.needsResume))) {
      this.startAmbience(wantAmb);
    }
  }

  private playBackendHandle(pcm: Float32Array, options: PlayOptions): VoiceHandle | null {
    const b = this.backend;
    if (!b) return null;
    try {
      const handle = b.play(pcm, options);
      if (!handle || typeof handle.stop !== 'function') throw new TypeError('backend.play returned an invalid handle');
      return handle;
    } catch {
      this.backendErrors += 1;
      this.recordDrop('backend-error');
      this.failContext();
      return null;
    }
  }

  private recordDrop(reason: string): void {
    this.dropped[reason] = (this.dropped[reason] ?? 0) + 1;
  }

  // ---- validation + diagnostics -------------------------------------------

  private validateEvent(input: unknown): input is AudioEvent {
    if (typeof input !== 'object' || input === null) return false;
    const ev = input as Record<string, unknown>;
    const key = ev.key;
    if (typeof key !== 'string' || !ALL_KEY_SET.has(key)) return false;
    const optStr = (v: unknown): boolean => v === undefined || typeof v === 'string';
    const nonEmpty = (v: unknown): boolean => typeof v === 'string' && v.length > 0;
    const optFinite = (v: unknown): boolean => v === undefined || (typeof v === 'number' && Number.isFinite(v));
    const skin = (v: unknown): boolean => v === undefined || (typeof v === 'string' && SKIN_SET.has(v));
    const idIn = (v: unknown, set: Set<string>): boolean => typeof v === 'string' && set.has(v);
    if (key === 'WPN_CAST' || key === 'WPN_HIT') return idIn(ev.sourceId, WEAPON_SET) && skin(ev.skinId);
    if (key === 'WPN_LOOP_START') return idIn(ev.sourceId, WEAPON_SET) && skin(ev.skinId) && nonEmpty(ev.instanceId);
    if (key === 'WPN_LOOP_STOP') return nonEmpty(ev.instanceId) && (ev.sourceId === undefined || idIn(ev.sourceId, WEAPON_SET)) && skin(ev.skinId);
    if (key === 'SI_TRIGGER') return idIn(ev.sourceId, SPECIAL_SET);
    if (key === 'ENM_TELEGRAPH' || key === 'ENM_ATTACK' || key === 'ENM_HIT' || key === 'ENM_DEATH' || key === 'ENM_AURA_START' || key === 'ENM_AURA_STOP' || key === 'ENM_PHASE') {
      return idIn(ev.enemyId, ENEMY_SET) && optFinite(ev.phase);
    }
    if (WARNING_KEY_SET.has(key)) return optStr(ev.sourceId) && optFinite(ev.ringIndex) && optFinite(ev.phase);
    if (key === 'PLAYER_HURT' || key === 'PLAYER_REVIVE' || key === 'PICKUP_XP' || key === 'PICKUP_GOLD') return true;
    if (key === 'PICKUP_ITEM') return idIn(ev.itemId, ITEM_SET);
    if (key === 'CHEST_SPAWN' || key === 'CHEST_OPEN' || key === 'CHEST_EVOLVE') return ev.chestId === undefined || idIn(ev.chestId, CHEST_SET);
    if (key === 'WORLD_HIT' || key === 'WORLD_BREAK' || key === 'WORLD_USE') return idIn(ev.objectId, MAP_OBJECT_SET);
    if (key === 'UI_TOGGLE') return typeof ev.on === 'boolean';
    if (UI_KEY_SET.has(key) || LEVEL_KEY_SET.has(key) || MUSIC_KEY_SET.has(key)) return true;
    return false;
  }

  getDiagnostics(): AudioDiagnostics {
    const cacheStats = this.cache?.stats();
    const activeByPriority = [0, 0, 0, 0, 0, 0];
    for (const v of this.active) activeByPriority[v.priority] = (activeByPriority[v.priority] ?? 0) + 1;
    let loopCount = 0;
    for (const v of this.active) if (v.loop) loopCount += 1;
    let droppedTotal = 0;
    for (const value of Object.values(this.dropped)) droppedTotal += value;
    let retainedLoopCount = 0;
    for (const def of this.loopDefs.values()) if (def.voiceId === null || !this.active.some((v) => v.id === def.voiceId)) retainedLoopCount += 1;
    const m = this.musicState;
    const now = this.lastNow;
    const musicPlaying = !!m && !m.needsResume && (
      (!!m.handle && !m.ended)
      || (!!this.scheduledNext && !!this.scheduledNext.handle && !this.scheduledNext.state.ended)
    );
    return {
      available: this.available,
      reason: this.reason,
      sampleRate: this.sampleRate,
      unlocked: this.unlocked,
      suspended: this.suspended,
      contextState: this.contextState,
      paused: this.paused,
      musicEnabled: this.musicEnabled,
      sfxEnabled: this.sfxEnabled,
      screen: this.screen,
      mapId: this.mapId,
      activeVoices: this.active.length,
      activeByPriority,
      loopCount,
      retainedLoopCount,
      dropped: { ...this.dropped },
      droppedTotal,
      merged: this.merged,
      preemptions: this.preemptions,
      preemptedP0: this.preemptedP0,
      playbackStopped: this.playbackStopped,
      invalidEvents: this.invalidEvents,
      renderCount: this.renderCount,
      renderErrors: this.renderErrors,
      refusedRenders: this.refusedRenders,
      cacheEntries: cacheStats?.entries ?? 0,
      cacheBytes: cacheStats?.bytes ?? 0,
      cacheHits: cacheStats?.hits ?? 0,
      cacheMisses: cacheStats?.misses ?? 0,
      cacheLimitBytes: this.limits.cacheBytes,
      renderByteLimit: this.limits.renderBytes,
      music: {
        bgm: this.desiredBgm,
        ambience: this.desiredAmbience,
        phraseIndex: m ? m.phraseIndex : 0,
        phraseOffsetSec: m ? (m.needsResume ? m.pausedOffsetSec : clamp(now - m.startedAt, 0, m.durationSec)) : 0,
        phraseDurationSec: m ? m.durationSec : 0,
        bars: m ? m.bars : 0,
        scheduledNext: !!this.scheduledNext,
        playing: musicPlaying,
        ambiencePlaying: !!this.ambienceState && !!this.ambienceState.handle && !this.ambienceState.needsResume,
        sting: this.stingState ? this.stingState.key : null,
      },
      duckDepth: this.duckDepth,
      contextRebuilds: this.contextRebuilds,
      backendErrors: this.backendErrors,
      resumeFailures: this.resumeFailures,
      disposed: this.disposed,
    };
  }
}

/** Create the audio service. No backend/context work happens until unlock(). */
export function createAudioService(options: AudioServiceOptions): AudioService {
  return new AudioEngine(options);
}

// Referenced only to keep exported types discoverable for integration code.
export type { MusicTrackId, AmbienceBedId, StingId, EnemyId, ItemId, ChestId, MapObjectId, MapId, SpecialTriggerEvent, PlayerSfxEvent, PickupSfxEvent, LevelSfxEvent, MusicSfxEvent, UiSfxEvent, EnemySfxEvent, EnemyPhaseEvent };
void MUSIC_TRACK_IDS; void AMBIENCE_BED_IDS;
