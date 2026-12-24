import { describe, expect, it, vi } from 'vitest';
import { createAudioSafe } from '../../../cocos/time-survival/assets/scripts/app/audioSafe';
import { createWebAudioBackend } from '../../../cocos/time-survival/assets/scripts/audio/index';

interface SafeBuffer {
  sampleRate: number;
  length: number;
  numberOfChannels: number;
  channel: Float32Array;
  copyToChannel(source: Float32Array, channelNumber: number): void;
}

interface SafeSource {
  buffer: SafeBuffer | null;
  loop: boolean;
  loopStart: number;
  loopEnd: number;
  onended: (() => void) | null;
  started: boolean;
  startArgs: (number | undefined)[];
  stopCalls: number;
  connect(destination: unknown): unknown;
  disconnect(): void;
  start(when?: number, offset?: number): void;
  stop(when?: number): void;
}

interface SafeGain {
  gain: { value: number };
  connect(destination: unknown): unknown;
  disconnect(): void;
}

/** Minimal DOM-free WebAudio-like context with observable native state transitions. */
class SafeContext {
  currentTime = 0;
  destination: unknown = {};
  state: string | undefined = 'suspended';
  onstatechange: ((...args: any[]) => void) | null = null;
  resumeCalls = 0;
  suspendCalls = 0;
  closeCalls = 0;
  sources: SafeSource[] = [];
  gains: SafeGain[] = [];
  constructor(readonly sampleRate = 8000) {}

  createBuffer(numberOfChannels: number, length: number, sampleRate: number): SafeBuffer {
    const buffer: SafeBuffer = {
      sampleRate, length, numberOfChannels, channel: new Float32Array(0),
      copyToChannel(source: Float32Array, channelNumber: number): void {
        expect(channelNumber).toBe(0);
        buffer.channel = source.slice();
      },
    };
    return buffer;
  }

  createBufferSource(): SafeSource {
    const source: SafeSource = {
      buffer: null, loop: false, loopStart: 0, loopEnd: 0, onended: null,
      started: false, startArgs: [], stopCalls: 0,
      connect(destination: unknown) { return destination; },
      disconnect() { /* no-op */ },
      start(when?: number, offset?: number) { source.started = true; source.startArgs = [when, offset]; },
      stop() { source.stopCalls += 1; },
    };
    this.sources.push(source);
    return source;
  }

  createGain(): SafeGain {
    const gain: SafeGain = {
      gain: { value: 1 },
      connect(destination: unknown) { return destination; },
      disconnect() { /* no-op */ },
    };
    this.gains.push(gain);
    return gain;
  }

  private notify(): void { if (typeof this.onstatechange === 'function') this.onstatechange(); }
  resume(): Promise<void> { this.resumeCalls += 1; this.state = 'running'; this.notify(); return Promise.resolve(); }
  suspend(): Promise<void> { this.suspendCalls += 1; this.state = 'suspended'; this.notify(); return Promise.resolve(); }
  close(): Promise<void> { this.closeCalls += 1; this.state = 'closed'; this.notify(); return Promise.resolve(); }
  advance(seconds: number): void { this.currentTime += seconds; }
}

async function settle(): Promise<void> {
  for (let i = 0; i < 4; i += 1) await Promise.resolve();
}

describe('audioSafe facade', () => {
  it('replays a pre-gesture screen and starts playback on the first unlock', async () => {
    const context = new SafeContext();
    const factory = vi.fn(() => context);
    const audio = createAudioSafe({ createContext: factory, seed: 24601 });
    audio.applySettings(true, true);
    audio.showScreen('UI03');
    expect(audio.diagnostics()).toMatchObject({ ready: false, pending: true, music: true, sfx: true });
    expect(factory).not.toHaveBeenCalled();

    audio.unlock();
    await settle();
    expect(factory).toHaveBeenCalledTimes(1);
    expect(context.resumeCalls).toBe(1);
    const d = audio.diagnostics();
    expect(d).toMatchObject({
      ready: true, available: true, unlocked: true, contextState: 'running', screen: 'UI03', renderCount: 2,
    });
    expect(d.music).toMatchObject({ bgm: 'MAIN', ambience: 'MAIN', phraseIndex: 0, playing: true, ambiencePlaying: true });
    expect(context.sources.filter((s) => s.started && !s.loop)).toHaveLength(1);
    expect(context.sources.filter((s) => s.started && s.loop)).toHaveLength(1);

    audio.showScreen('UI04');
    expect(audio.diagnostics().screen).toBe('UI04');
    expect(audio.diagnostics().music.playing).toBe(true);

    audio.dispose();
    audio.dispose();
    expect(audio.diagnostics()).toMatchObject({ ready: false, pending: false, disposed: true });
    expect(context.closeCalls).toBe(1);
    audio.unlock();
    expect(factory).toHaveBeenCalledTimes(1);
  });

  it('applies settings chosen before the first gesture to the created backend', async () => {
    const context = new SafeContext();
    const audio = createAudioSafe({ createContext: () => context });
    audio.applySettings(false, true);
    audio.showScreen('UI03');
    audio.unlock();
    await settle();
    const d = audio.diagnostics();
    expect(d.musicEnabled).toBe(false);
    expect(d.sfxEnabled).toBe(true);
    expect(context.gains[0].gain.value).toBe(1); // sfx
    expect(context.gains[1].gain.value).toBe(1); // ui
    expect(context.gains[2].gain.value).toBe(0); // music muted before backend existed

    audio.applySettings(true, true);
    expect(context.gains[2].gain.value).toBe(1);
    expect(audio.diagnostics().musicEnabled).toBe(true);
    audio.dispose();
  });

  it('degrades without throwing when no WebAudio context is available', () => {
    const audio = createAudioSafe({ createContext: () => null });
    audio.showScreen('UI03');
    expect(() => audio.unlock()).not.toThrow();
    const d = audio.diagnostics();
    expect(d.ready).toBe(true);
    expect(d.available).toBe(false);
    expect(d.unlocked).toBe(false);
    expect(d.reason).toBe('backend-unavailable');
    expect(d.screen).toBe('UI03');
    expect(d.music.playing).toBe(false);
    expect(() => {
      audio.tick(); audio.pause(); audio.resume(); audio.suspend(); audio.restore();
      audio.showScreen('UI04'); audio.emit('UI_TAP'); audio.dispose(); audio.dispose();
    }).not.toThrow();
    expect(audio.diagnostics().disposed).toBe(true);

    // Default context lookup in a DOM-less environment must degrade, not throw.
    const bare = createAudioSafe();
    expect(() => bare.unlock()).not.toThrow();
    expect(bare.diagnostics().available).toBe(false);
    bare.dispose();
  });
});

describe('web adapter context state observation', () => {
  it('reads state, forwards statechange, and restores the previous handler on unsubscribe', () => {
    const context = new SafeContext();
    const backend = createWebAudioBackend(context);
    expect(backend.state?.()).toBe('suspended');
    const seen: string[] = [];
    const previous = (): void => { seen.push('previous'); };
    context.onstatechange = previous;
    const off = backend.onStateChange?.((state) => seen.push(state));
    expect(typeof off).toBe('function');
    expect(context.onstatechange).not.toBe(previous);

    context.state = 'running';
    context.onstatechange?.();
    expect(seen).toEqual(['running']);
    context.state = 'interrupted';
    context.onstatechange?.();
    expect(seen).toEqual(['running', 'interrupted']);

    off?.();
    expect(context.onstatechange).toBe(previous);
    context.state = 'running';
    context.onstatechange?.();
    expect(seen).toEqual(['running', 'interrupted', 'previous']);
    context.onstatechange = null;
  });

  it('stops notifying after close and reports no state surface for legacy contexts', async () => {
    const context = new SafeContext();
    const backend = createWebAudioBackend(context);
    const seen: string[] = [];
    const off = backend.onStateChange?.((state) => seen.push(state));
    await backend.close?.();
    expect(seen).toEqual([]);
    off?.();
    expect(context.onstatechange).toBeNull();

    const legacy = new SafeContext();
    legacy.state = undefined;
    delete (legacy as unknown as Record<string, unknown>).onstatechange;
    const legacyBackend = createWebAudioBackend(legacy);
    expect(legacyBackend.state?.()).toBeUndefined();
    expect(legacyBackend.onStateChange?.(() => undefined)).toBeUndefined();
  });
});
