import { afterEach, describe, expect, it, vi } from 'vitest';
import { createAudioService } from '../../../cocos/time-survival/assets/scripts/audio/index';
import type { AudioService } from '../../../cocos/time-survival/assets/scripts/audio/index';
import { FakeBackend } from './helpers';
import type { FakePlay } from './helpers';

const SR = 8000;

/** FakeBackend with the optional native-context state surface the web adapter exposes. */
class StatefulBackend extends FakeBackend {
  ctxState = 'suspended';
  listeners = new Set<(state: string) => void>();
  stateSubscribes = 0;
  stateUnsubscribes = 0;
  constructor() {
    super({ sampleRate: SR });
    this.resumeImpl = () => { this.setState('running'); };
    this.suspendImpl = () => { this.setState('suspended'); };
  }
  state(): string { return this.ctxState; }
  onStateChange(listener: (state: string) => void): () => void {
    this.stateSubscribes += 1;
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
      this.stateUnsubscribes += 1;
    };
  }
  setState(state: string): void {
    this.ctxState = state;
    for (const listener of [...this.listeners]) listener(state);
  }
  /** Change the context state without firing statechange (exercises tick polling). */
  silentState(state: string): void { this.ctxState = state; }
}

const opened: AudioService[] = [];
afterEach(() => { for (const service of opened.splice(0)) service.dispose(); });

function create(backend: StatefulBackend): { service: AudioService; factory: ReturnType<typeof vi.fn> } {
  const factory = vi.fn(() => backend);
  const service = createAudioService({ createBackend: factory, seed: 24601 });
  opened.push(service);
  return { service, factory };
}

function liveMusic(backend: FakeBackend): FakePlay[] {
  return backend.livePlays().filter((p) => p.options.bus === 'music' && !p.options.loop);
}
function liveLoops(backend: FakeBackend): FakePlay[] {
  return backend.livePlays().filter((p) => p.options.loop);
}
function musicPlays(backend: FakeBackend): FakePlay[] {
  return backend.plays.filter((p) => p.options.bus === 'music' && !p.options.loop);
}

describe('audio lifecycle and real context state', () => {
  it('caches a pre-gesture screen and starts playback on the first unlock', () => {
    const backend = new StatefulBackend();
    const factory = vi.fn(() => backend);
    const service = createAudioService({ createBackend: factory, seed: 24601 });
    opened.push(service);

    service.showScreen('UI03');
    expect(factory).not.toHaveBeenCalled();
    expect(service.diagnostics.contextState).toBeNull();
    expect(service.diagnostics.screen).toBe('UI03');
    expect(service.diagnostics.music.playing).toBe(false);

    service.unlock();
    expect(factory).toHaveBeenCalledTimes(1);
    expect(backend.stateSubscribes).toBe(1);
    expect(backend.resumeCalls).toBe(1);
    const d = service.diagnostics;
    expect(d).toMatchObject({
      available: true, unlocked: true, suspended: false, paused: false, contextState: 'running',
      screen: 'UI03', playbackStopped: false, renderCount: 2,
    });
    expect(d.music).toMatchObject({
      bgm: 'MAIN', ambience: 'MAIN', phraseIndex: 0, playing: true, ambiencePlaying: true, scheduledNext: false,
    });
    expect(liveMusic(backend)).toHaveLength(1);
    expect(liveLoops(backend)).toHaveLength(1);

    service.dispose();
    expect(backend.stateUnsubscribes).toBe(1);
    backend.setState('suspended'); // must not revive or throw after dispose
    expect(service.diagnostics.disposed).toBe(true);
    expect(service.diagnostics.music.playing).toBe(false);
  });

  it('advances across several phrase boundaries without a gap when ticked every frame', () => {
    const backend = new StatefulBackend();
    backend.ctxState = 'running';
    const { service } = create(backend);
    service.showScreen('UI03');
    service.unlock();
    expect(backend.resumeCalls).toBe(0); // the native context was already running
    expect(service.diagnostics.music.playing).toBe(true);
    const duration = service.diagnostics.music.phraseDurationSec;
    expect(duration).toBeGreaterThan(4);

    const steps = Math.ceil((duration * 2 + 0.2) / 0.05);
    for (let i = 0; i < steps; i += 1) {
      backend.advance(0.05);
      service.tick();
      expect(service.diagnostics.music.playing).toBe(true);
    }
    expect(service.diagnostics.music.phraseIndex).toBeGreaterThanOrEqual(2);
    const plays = musicPlays(backend);
    expect(plays.length).toBeGreaterThanOrEqual(3);
    for (let i = 1; i < plays.length; i += 1) {
      expect(plays[i].options.whenSec).toBeCloseTo(plays[i - 1].endsAt, 5);
      expect(plays[i].startedAt).toBeCloseTo(plays[i - 1].endsAt, 5);
      // each following phrase was queued ahead of the boundary, not started late from a gap
      expect(plays[i].playTime).toBeLessThan(plays[i - 1].endsAt);
    }
    expect(liveLoops(backend)).toHaveLength(1);
    expect(service.diagnostics.music.playing).toBe(true);
  });

  it('recovers after ticks stop: natural end clears playing and the next tick restarts', () => {
    const backend = new StatefulBackend();
    backend.ctxState = 'running';
    const { service } = create(backend);
    service.showScreen('UI03');
    service.unlock();
    const duration = service.diagnostics.music.phraseDurationSec;
    const firstPlay = liveMusic(backend)[0];
    expect(firstPlay).toBeDefined();

    // No tick at all while the phrase runs out: the source ends naturally.
    backend.advance(duration + 0.5);
    expect(firstPlay.ended).toBe(true);
    let d = service.diagnostics;
    expect(d.music.playing).toBe(false);
    expect(d.music.scheduledNext).toBe(false);
    expect(liveMusic(backend)).toHaveLength(0);
    expect(d.music.phraseIndex).toBe(0);

    service.tick();
    d = service.diagnostics;
    expect(d.music.playing).toBe(true);
    expect(d.music.phraseIndex).toBe(1);
    expect(d.music.phraseOffsetSec).toBeLessThan(0.05);
    const restarted = liveMusic(backend);
    expect(restarted).toHaveLength(1);
    expect(restarted[0].startedAt).toBeCloseTo(duration + 0.5, 5);
    expect(restarted[0].options.whenSec).toBeCloseTo(duration + 0.5, 5);
    expect(restarted[0].pcm).not.toBe(firstPlay.pcm);

    backend.advance(0.05);
    service.tick();
    expect(service.diagnostics.music.playing).toBe(true);
    expect(service.diagnostics.music.phraseOffsetSec).toBeCloseTo(0.05, 5);
  });

  it('restores phrase offsets after app suspend, gesture unlock and restore', () => {
    const backend = new StatefulBackend();
    backend.ctxState = 'running';
    const { service } = create(backend);
    service.showScreen('UI03');
    service.unlock();
    backend.advance(1.25);
    service.tick();
    expect(service.diagnostics.music.phraseOffsetSec).toBeCloseTo(1.25, 5);
    const firstMusic = liveMusic(backend)[0];

    service.suspend();
    let d = service.diagnostics;
    expect(d.suspended).toBe(true);
    expect(d.music.playing).toBe(false);
    expect(d.music.ambiencePlaying).toBe(false);
    expect(d.activeVoices).toBe(0);
    expect(d.music.phraseOffsetSec).toBeCloseTo(1.25, 5);
    expect(backend.suspendCalls).toBe(1);
    expect(backend.livePlays()).toHaveLength(0);
    backend.advance(3);
    service.tick();
    expect(backend.livePlays()).toHaveLength(0);
    expect(service.diagnostics.music.phraseOffsetSec).toBeCloseTo(1.25, 5);

    service.unlock();
    d = service.diagnostics;
    expect(d.suspended).toBe(false);
    expect(d.contextState).toBe('running');
    expect(d.music.playing).toBe(true);
    expect(d.music.ambiencePlaying).toBe(true);
    expect(d.music.phraseIndex).toBe(0);
    expect(d.music.phraseOffsetSec).toBeCloseTo(1.25, 5);
    expect(backend.resumeCalls).toBe(1);
    let resumed = liveMusic(backend);
    expect(resumed).toHaveLength(1);
    expect(resumed[0].pcm).toBe(firstMusic.pcm);
    expect(resumed[0].options.offsetSec).toBeCloseTo(1.25, 5);
    expect(resumed[0].options.whenSec).toBeCloseTo(4.25, 5);
    expect(liveLoops(backend)).toHaveLength(1);

    backend.advance(1); // clock now 5.25
    service.tick();
    expect(service.diagnostics.music.phraseOffsetSec).toBeCloseTo(2.25, 5);
    service.suspend();
    backend.advance(1); // clock now 6.25
    service.restore();
    d = service.diagnostics;
    expect(d.suspended).toBe(false);
    expect(d.music.playing).toBe(true);
    expect(backend.resumeCalls).toBe(2);
    resumed = liveMusic(backend);
    expect(resumed).toHaveLength(1);
    expect(resumed[0].options.offsetSec).toBeCloseTo(2.25, 5);
    expect(resumed[0].options.whenSec).toBeCloseTo(6.25, 5);
  });

  it('snapshots on a native statechange suspend and auto-restores when the context runs again', () => {
    const backend = new StatefulBackend();
    backend.ctxState = 'running';
    const { service } = create(backend);
    service.showScreen('UI03');
    service.unlock();
    backend.advance(2);
    service.tick();
    expect(service.diagnostics.music.phraseOffsetSec).toBeCloseTo(2, 5);
    const firstMusic = liveMusic(backend)[0];

    backend.setState('suspended'); // implicit: OS/interruption, not the app's suspend()
    let d = service.diagnostics;
    expect(d.suspended).toBe(false);
    expect(d.playbackStopped).toBe(true);
    expect(d.contextState).toBe('suspended');
    expect(d.music.playing).toBe(false);
    expect(d.music.ambiencePlaying).toBe(false);
    expect(d.activeVoices).toBe(0);
    expect(d.music.phraseOffsetSec).toBeCloseTo(2, 5);
    expect(backend.livePlays()).toHaveLength(0);
    expect(backend.resumeCalls).toBe(0);

    backend.advance(3); // clock now 5
    service.tick();
    expect(backend.livePlays()).toHaveLength(0);
    expect(service.diagnostics.music.playing).toBe(false);
    expect(backend.resumeCalls).toBe(0);

    backend.setState('running');
    d = service.diagnostics;
    expect(d.playbackStopped).toBe(false);
    expect(d.music.playing).toBe(true);
    let resumed = liveMusic(backend);
    expect(resumed).toHaveLength(1);
    expect(resumed[0].pcm).toBe(firstMusic.pcm);
    expect(resumed[0].options.offsetSec).toBeCloseTo(2, 5);
    expect(resumed[0].options.whenSec).toBeCloseTo(5, 5);
    expect(liveLoops(backend)).toHaveLength(1);
    expect(backend.resumeCalls).toBe(0);

    // Missed statechange: tick polling must still see the real context state.
    backend.silentState('suspended');
    service.tick();
    expect(service.diagnostics.music.playing).toBe(false);
    expect(service.diagnostics.playbackStopped).toBe(true);
    expect(service.diagnostics.music.phraseOffsetSec).toBeCloseTo(2, 5);
    backend.advance(1); // clock now 6
    backend.silentState('running');
    service.tick();
    expect(service.diagnostics.music.playing).toBe(true);
    expect(service.diagnostics.playbackStopped).toBe(false);
    resumed = liveMusic(backend);
    expect(resumed).toHaveLength(1);
    expect(resumed[0].options.offsetSec).toBeCloseTo(2, 5);
    expect(resumed[0].options.whenSec).toBeCloseTo(6, 5);
  });

  it('does not trust a resolved resume() while the real context is still suspended', () => {
    const backend = new StatefulBackend(); // starts suspended
    backend.resumeImpl = () => undefined; // settles synchronously but leaves state suspended
    const { service } = create(backend);
    service.showScreen('UI03');
    service.unlock();
    expect(backend.resumeCalls).toBe(1);
    let d = service.diagnostics;
    expect(d).toMatchObject({ available: true, unlocked: true, contextState: 'suspended', playbackStopped: true });
    expect(d.music.playing).toBe(false);
    expect(liveMusic(backend)).toHaveLength(0);

    backend.setState('running');
    d = service.diagnostics;
    expect(d.contextState).toBe('running');
    expect(d.music.playing).toBe(true);
    expect(liveMusic(backend)).toHaveLength(1);
    expect(liveLoops(backend)).toHaveLength(1);
    expect(backend.resumeCalls).toBe(1);
  });

  it('waits for the real running state when resume() is pending, then restores', async () => {
    const backend = new StatefulBackend(); // starts suspended
    let release!: () => void;
    backend.resumeImpl = () => new Promise<void>((resolve) => { release = resolve; });
    const { service } = create(backend);
    service.showScreen('UI03');
    service.unlock();
    expect(backend.resumeCalls).toBe(1);
    expect(service.diagnostics.music.playing).toBe(false);
    expect(liveMusic(backend)).toHaveLength(0);

    backend.setState('running'); // native event arrives before the promise settles
    expect(service.diagnostics.contextState).toBe('running');
    expect(service.diagnostics.music.playing).toBe(false);
    expect(liveMusic(backend)).toHaveLength(0);

    expect(release).not.toBeNull();
    release?.();
    await Promise.resolve();
    await Promise.resolve();
    expect(service.diagnostics.music.playing).toBe(true);
    expect(liveMusic(backend)).toHaveLength(1);
    expect(liveLoops(backend)).toHaveLength(1);
    expect(backend.resumeCalls).toBe(1);
  });

  it('lets a user gesture resume an implicitly suspended context', () => {
    const backend = new StatefulBackend();
    backend.ctxState = 'running';
    const { service } = create(backend);
    service.showScreen('UI03');
    service.unlock();
    backend.advance(1);
    service.tick();
    backend.setState('suspended');
    expect(service.diagnostics.playbackStopped).toBe(true);
    expect(service.diagnostics.music.playing).toBe(false);
    expect(backend.resumeCalls).toBe(0);
    backend.advance(1); // clock now 2

    service.unlock(); // gesture
    expect(backend.resumeCalls).toBe(1);
    const d = service.diagnostics;
    expect(d.suspended).toBe(false);
    expect(d.playbackStopped).toBe(false);
    expect(d.music.playing).toBe(true);
    expect(d.contextState).toBe('running');
    const resumed = liveMusic(backend);
    expect(resumed).toHaveLength(1);
    expect(resumed[0].options.offsetSec).toBeCloseTo(1, 5);
    expect(resumed[0].options.whenSec).toBeCloseTo(2, 5);
  });
});
