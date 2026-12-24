import { afterEach, describe, expect, it, vi } from 'vitest';
import { createAudioService } from '../../../cocos/time-survival/assets/scripts/audio/index';
import type { AudioBackend, AudioDiagnostics, AudioLimitsOverrides, AudioService, ScreenId } from '../../../cocos/time-survival/assets/scripts/audio/index';
import { FakeBackend, deferred, flush } from './helpers';

const SR = 16000;
const opened: AudioService[] = [];

afterEach(() => {
  for (const service of opened.splice(0)) service.dispose();
});

interface Harness {
  service: AudioService;
  backend: FakeBackend;
  factory: ReturnType<typeof vi.fn>;
}

function makeService(options: {
  backend?: FakeBackend;
  sampleRate?: number;
  seed?: number;
  limits?: AudioLimitsOverrides;
  factory?: () => AudioBackend | null | undefined;
} = {}): Harness {
  const backend = options.backend ?? new FakeBackend({ sampleRate: options.sampleRate ?? SR });
  const factory = vi.fn(options.factory ?? (() => backend as AudioBackend | null | undefined));
  const service = createAudioService({ createBackend: factory, seed: options.seed ?? 24601, limits: options.limits });
  opened.push(service);
  return { service, backend, factory };
}

function unlocked(options: Parameters<typeof makeService>[0] = {}): Harness {
  const harness = makeService(options);
  harness.service.unlock();
  return harness;
}

function unlockedAtScreen(screen: ScreenId, options: Parameters<typeof makeService>[0] = {}): Harness {
  const harness = makeService(options);
  harness.service.showScreen(screen);
  harness.service.unlock();
  return harness;
}

function liveMusic(backend: FakeBackend) {
  return backend.livePlays().filter((p) => p.options.bus === 'music' && !p.options.loop);
}

function liveLoops(backend: FakeBackend) {
  return backend.livePlays().filter((p) => p.options.loop);
}

function close(a: number, b: number, eps = 1e-6): boolean {
  return Math.abs(a - b) <= eps;
}

describe('audio service lifecycle and degradation', () => {
  it('is lazy until unlock, plays through the injected port, and disposes idempotently', () => {
    const { service, backend, factory } = makeService();
    expect(factory).not.toHaveBeenCalled();
    let diag = service.diagnostics;
    expect(diag).toMatchObject({ available: false, reason: 'idle', unlocked: false, screen: null, activeVoices: 0, renderCount: 0 });
    expect(service.emit({ key: 'UI_TAP' })).toBe(false);
    expect(backend.plays).toHaveLength(0);
    service.showScreen('UI03');
    expect(factory).not.toHaveBeenCalled();
    expect(backend.plays).toHaveLength(0);
    service.unlock();
    expect(factory).toHaveBeenCalledTimes(1);
    expect(backend.resumeCalls).toBe(1);
    diag = service.diagnostics;
    expect(diag).toMatchObject({ available: true, reason: 'ok', unlocked: true, sampleRate: SR, screen: 'UI03', activeVoices: 0 });
    expect(diag.music.bgm).toBe('MAIN');
    expect(diag.music.ambience).toBe('MAIN');
    expect(diag.music.phraseIndex).toBe(0);
    expect(diag.music.playing).toBe(true);
    expect(diag.music.ambiencePlaying).toBe(true);
    expect(diag.music.phraseDurationSec).toBeGreaterThan(4);
    expect(diag.music.bars).toBeGreaterThanOrEqual(2);
    // unlocked = music phrase + ambience bed; both go to the shared music bus.
    expect(backend.plays).toHaveLength(2);
    expect(backend.plays[0].options).toMatchObject({ bus: 'music', loop: false, gain: 1 });
    expect(backend.plays[1].options).toMatchObject({ bus: 'music', loop: true, gain: 1 });
    expect(backend.busGains).toEqual({ sfx: 1, ui: 1, music: 1 });
    expect(diag.renderCount).toBe(2);
    // A second unlock is a no-op: no extra backend, resume or playback.
    service.unlock();
    expect(factory).toHaveBeenCalledTimes(1);
    expect(backend.resumeCalls).toBe(1);
    expect(backend.plays).toHaveLength(2);
    // UI cue: rendered once, cached, routed to the UI bus at P4 trim (0.72).
    expect(service.emit({ key: 'UI_TAP' })).toBe(true);
    expect(backend.plays).toHaveLength(3);
    expect(backend.plays[2].options).toMatchObject({ bus: 'ui', loop: false, gain: 0.72 });
    expect(backend.plays[2].pcm.length).toBeGreaterThan(100);
    expect(backend.plays[2].pcm).toBeInstanceOf(Float32Array);
    diag = service.diagnostics;
    expect(diag.activeVoices).toBe(1);
    expect(diag.activeByPriority).toEqual([0, 0, 0, 0, 1, 0]);
    expect(diag.renderCount).toBe(3);
    expect(diag.cacheEntries).toBe(1);
    expect(diag.cacheMisses).toBe(1);
    expect(diag.cacheHits).toBe(0);
    // Same identity within the 40 ms merge window is coalesced without a new play.
    expect(service.emit({ key: 'UI_TAP' })).toBe(false);
    expect(backend.plays).toHaveLength(3);
    expect(service.diagnostics.merged).toBe(1);
    expect(service.diagnostics.cacheMisses).toBe(1);
    service.dispose();
    expect(backend.closeCalls).toBe(1);
    diag = service.diagnostics;
    expect(diag).toMatchObject({ available: false, reason: 'disposed', disposed: true });
    expect(service.emit({ key: 'UI_TAP' })).toBe(false);
    service.unlock();
    service.tick();
    service.dispose();
    expect(factory).toHaveBeenCalledTimes(1);
    expect(backend.closeCalls).toBe(1);
  });

  it('degrades cleanly for missing/throwing factories, invalid sample rates, unsupported caps and malformed backends', () => {
    const nullFactory = vi.fn(() => null);
    const sNull = createAudioService({ createBackend: nullFactory });
    opened.push(sNull);
    expect(() => sNull.unlock()).not.toThrow();
    expect(sNull.diagnostics).toMatchObject({ available: false, reason: 'backend-unavailable', unlocked: false });
    sNull.tick(); sNull.pause(); sNull.resume(); sNull.restore(); sNull.suspend();
    expect(sNull.emit({ key: 'UI_TAP' })).toBe(false);
    sNull.unlock();
    expect(nullFactory).toHaveBeenCalledTimes(1);
    expect(sNull.diagnostics.activeVoices).toBe(0);

    const throwing = vi.fn(() => { throw new Error('no audio on this platform'); });
    const sThrow = createAudioService({ createBackend: throwing });
    opened.push(sThrow);
    expect(() => sThrow.unlock()).not.toThrow();
    expect(throwing).toHaveBeenCalledTimes(1);
    expect(sThrow.diagnostics).toMatchObject({ available: false, reason: 'backend-create-failed' });
    expect(sThrow.emit({ key: 'UI_TAP' })).toBe(false);
    expect(() => sThrow.dispose()).not.toThrow();

    const nanHarness = makeService({ backend: new FakeBackend({ sampleRate: Number.NaN }) });
    nanHarness.service.unlock();
    expect(nanHarness.service.diagnostics).toMatchObject({ available: false, reason: 'invalid-sample-rate' });
    expect(nanHarness.backend.plays).toHaveLength(0);
    expect(nanHarness.backend.closeCalls).toBe(1);

    const low = makeService({ backend: new FakeBackend({ sampleRate: 7999 }) });
    low.service.unlock();
    expect(low.service.diagnostics).toMatchObject({ available: false, reason: 'unsupported-sample-rate' });
    expect(low.backend.closeCalls).toBe(1);

    const capped = makeService({ backend: new FakeBackend({ sampleRate: 48000, capabilities: { name: 'capped', supportedSampleRates: [22050, 44100] } }) });
    capped.service.unlock();
    expect(capped.service.diagnostics).toMatchObject({ available: false, reason: 'unsupported-sample-rate' });
    expect(capped.backend.plays).toHaveLength(0);
    expect(capped.backend.closeCalls).toBe(1);

    const malformed = { sampleRate: 48000, capabilities: { name: 'broken' } } as unknown as AudioBackend;
    const bad = createAudioService({ createBackend: () => malformed });
    opened.push(bad);
    expect(() => bad.unlock()).not.toThrow();
    expect(bad.diagnostics).toMatchObject({ available: false, reason: 'invalid-backend' });
    expect(() => bad.showScreen('UI13')).not.toThrow();
    expect(bad.diagnostics.available).toBe(false);
  });
});

describe('resume failures and recovery', () => {
  it('contains an async resume rejection, rolls back optimistic voices, and retries only on a later unlock', async () => {
    const { service, backend } = makeService();
    service.showScreen('UI03');
    const pending = deferred<void>();
    backend.resumeImpl = () => pending.promise;
    expect(() => service.unlock()).not.toThrow();
    expect(backend.resumeCalls).toBe(1);
    // No tracks may start until the async resume succeeds.
    expect(backend.plays).toHaveLength(0);
    expect(service.diagnostics.music.playing).toBe(false);
    pending.reject(new Error('autoplay policy'));
    await flush();
    let diag = service.diagnostics;
    expect(diag).toMatchObject({ available: true, unlocked: true, resumeFailures: 1, playbackStopped: true, activeVoices: 0 });
    expect(diag.music.playing).toBe(false);
    expect(diag.music.ambiencePlaying).toBe(false);
    expect(backend.livePlays()).toHaveLength(0);
    // No automatic retry loop, and no uncaught playback while stopped.
    backend.time = 0.5;
    service.tick();
    await flush();
    expect(backend.resumeCalls).toBe(1);
    expect(service.emit({ key: 'UI_TAP' })).toBe(false);
    expect(backend.resumeCalls).toBe(1);
    expect(service.diagnostics.dropped['suppressed-unavailable']).toBeGreaterThanOrEqual(1);
    // The next unlock gesture retries resume and restores the desired menu audio.
    backend.resumeImpl = () => Promise.resolve();
    service.unlock();
    await flush();
    expect(backend.resumeCalls).toBe(2);
    diag = service.diagnostics;
    expect(diag.resumeFailures).toBe(1);
    expect(diag.playbackStopped).toBe(false);
    expect(diag.music.playing).toBe(true);
    expect(diag.music.ambiencePlaying).toBe(true);
    expect(backend.livePlays()).toHaveLength(2);
  });

  it('contains a synchronous resume throw without starting orphan playback', () => {
    const { service, backend } = makeService();
    service.showScreen('UI03');
    backend.resumeImpl = () => { throw new Error('resume exploded'); };
    expect(() => service.unlock()).not.toThrow();
    const diag = service.diagnostics;
    expect(diag).toMatchObject({ available: true, unlocked: true, resumeFailures: 1, playbackStopped: true });
    expect(diag.music.playing).toBe(false);
    expect(backend.plays).toHaveLength(0);
    expect(backend.resumeCalls).toBe(1);
    service.dispose();
  });

  it('restores the same phrase at its saved offset when restore() rejects, then retries on the next restore', async () => {
    const { service, backend } = unlockedAtScreen('UI03');
    const firstMusic = liveMusic(backend)[0];
    expect(firstMusic).toBeDefined();
    backend.advance(2);
    service.tick();
    expect(service.diagnostics.music.phraseOffsetSec).toBeCloseTo(2, 2);
    const pending = deferred<void>();
    backend.resumeImpl = () => pending.promise;
    service.suspend();
    expect(backend.suspendCalls).toBe(1);
    backend.time = 7;
    service.restore();
    expect(backend.resumeCalls).toBe(2);
    // Still waiting for resume: nothing is playing yet.
    expect(backend.livePlays()).toHaveLength(0);
    expect(service.diagnostics.suspended).toBe(false);
    pending.reject(new Error('still locked'));
    await flush();
    let diag = service.diagnostics;
    expect(diag).toMatchObject({ resumeFailures: 1, playbackStopped: true, suspended: false });
    expect(diag.music.playing).toBe(false);
    expect(diag.music.phraseOffsetSec).toBeCloseTo(2, 2);
    expect(backend.livePlays()).toHaveLength(0);
    backend.resumeImpl = () => undefined;
    service.restore();
    expect(backend.resumeCalls).toBe(3);
    diag = service.diagnostics;
    expect(diag.playbackStopped).toBe(false);
    expect(diag.music.playing).toBe(true);
    expect(diag.music.phraseIndex).toBe(0);
    expect(diag.music.phraseOffsetSec).toBeCloseTo(2, 2);
    const resumed = liveMusic(backend);
    expect(resumed).toHaveLength(1);
    expect(resumed[0].pcm).toBe(firstMusic.pcm);
    expect(resumed[0].options.offsetSec).toBeCloseTo(2, 2);
    expect(resumed[0].options.whenSec).toBeCloseTo(7, 5);
  });
});
