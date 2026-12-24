import type { AudioBackend, AudioBackendCapabilities, AudioBus, PlayOptions, VoiceHandle } from '../../../cocos/time-survival/assets/scripts/audio/backend';

export interface FakePlay {
  seq: number;
  pcm: Float32Array;
  options: PlayOptions;
  handle: FakeHandle;
  playTime: number;
  startedAt: number;
  endsAt: number;
  stopped: boolean;
  ended: boolean;
  stopCalls: number;
}

export class FakeHandle implements VoiceHandle {
  stopCalls = 0;
  constructor(private readonly backend: FakeBackend, readonly seq: number) {}
  stop(): void {
    const rec = this.backend.plays.find((p) => p.seq === this.seq);
    this.stopCalls += 1;
    if (rec && !rec.stopped) {
      rec.stopped = true;
      rec.stopCalls += 1;
    }
  }
}

export class FakeBackend implements AudioBackend {
  sampleRate: number;
  capabilities: AudioBackendCapabilities;
  time = 0;
  plays: FakePlay[] = [];
  busGains: Record<AudioBus, number> = { sfx: 1, ui: 1, music: 1 };
  busGainHistory: Array<{ time: number; bus: AudioBus; gain: number }> = [];
  resumeCalls = 0;
  suspendCalls = 0;
  closeCalls = 0;
  resumeImpl: () => void | Promise<void> = () => undefined;
  suspendImpl: () => void | Promise<void> = () => undefined;
  closeImpl: () => void | Promise<void> = () => undefined;
  throwOnPlay = false;
  private seq = 0;
  private closed = false;

  constructor(options: { sampleRate?: number; capabilities?: AudioBackendCapabilities } = {}) {
    this.sampleRate = options.sampleRate ?? 48000;
    this.capabilities = options.capabilities ?? { name: 'fake' };
  }

  nowSec(): number { return this.time; }

  play(pcm: Float32Array, options: PlayOptions): VoiceHandle {
    if (this.throwOnPlay || this.closed) throw new Error('fake backend play failure');
    const seq = ++this.seq;
    const handle = new FakeHandle(this, seq);
    const offset = options.offsetSec ?? 0;
    const startedAt = Math.max(options.whenSec ?? this.time, this.time);
    const duration = pcm.length / this.sampleRate - offset;
    const rec: FakePlay = {
      seq, pcm, options, handle, playTime: this.time, startedAt,
      endsAt: options.loop ? Number.POSITIVE_INFINITY : startedAt + Math.max(0, duration),
      stopped: false, ended: false, stopCalls: 0,
    };
    this.plays.push(rec);
    return handle;
  }

  setBusGain(bus: AudioBus, gain: number): void {
    this.busGains[bus] = gain;
    this.busGainHistory.push({ time: this.time, bus, gain });
  }

  resume(): void | Promise<void> { this.resumeCalls += 1; return this.resumeImpl(); }
  suspend(): void | Promise<void> { this.suspendCalls += 1; return this.suspendImpl(); }
  close(): void | Promise<void> { this.closeCalls += 1; this.closed = true; return this.closeImpl(); }

  /** Advance fake audio clock, firing natural onEnded for due one-shot voices. */
  advance(sec: number): void {
    this.time = Math.round((this.time + sec) * 1e6) / 1e6;
    for (const p of this.plays) {
      if (!p.stopped && !p.ended && !p.options.loop && p.endsAt <= this.time) {
        p.ended = true;
        p.options.onEnded?.();
      }
    }
  }

  livePlays(): FakePlay[] {
    return this.plays.filter((p) => !p.stopped && !p.ended);
  }
}

export function deferred<T = void>(): { promise: Promise<T>; resolve: (value: T) => void; reject: (reason: unknown) => void } {
  let resolve!: (value: T) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<T>((res, rej) => { resolve = res; reject = rej; });
  return { promise, resolve, reject };
}

export async function flush(): Promise<void> {
  await Promise.resolve();
  await Promise.resolve();
  await Promise.resolve();
}
