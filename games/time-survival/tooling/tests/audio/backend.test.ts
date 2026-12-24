import { describe, expect, it, vi } from 'vitest';
import { createWebAudioBackend } from '../../../cocos/time-survival/assets/scripts/audio/backends/web';
import { createWechatAudioBackend, WECHAT_SUPPORTED_SAMPLE_RATES } from '../../../cocos/time-survival/assets/scripts/audio/backends/wechat';
import { createDouyinAudioBackend, DOUYIN_SUPPORTED_SAMPLE_RATES } from '../../../cocos/time-survival/assets/scripts/audio/backends/douyin';
import type { AudioBackend } from '../../../cocos/time-survival/assets/scripts/audio';

interface FakeBuffer {
  sampleRate: number;
  length: number;
  numberOfChannels: number;
  duration: number;
  channel: Float32Array;
  copyCalls: number;
  copyToChannel?: (source: Float32Array, channel: number, offset?: number) => void;
  getChannelData?: (channel: number) => Float32Array;
}

interface FakeSource {
  buffer: FakeBuffer | null;
  loop: boolean;
  loopStart: number;
  loopEnd: number;
  onended: (() => void) | null;
  connected: unknown[];
  disconnected: number;
  startCalls: (number | undefined)[][];
  stopCalls: number;
  connect(dest: unknown): unknown;
  disconnect(): void;
  start(...args: (number | undefined)[]): void;
  stop(when?: number): void;
}

interface FakeGain {
  gain: { value: number };
  connected: unknown[];
  disconnected: number;
  connect(dest: unknown): unknown;
  disconnect(): void;
}

function createFakeContext(opts: { writer?: 'copy' | 'view' | 'none'; sampleRate?: number; startThrows?: boolean; lifecycle?: boolean } = {}) {
  const sampleRate = opts.sampleRate ?? 48000;
  const buffers: FakeBuffer[] = [];
  const sources: FakeSource[] = [];
  const gains: FakeGain[] = [];
  const context = {
    sampleRate,
    currentTime: 2.5,
    destination: { kind: 'destination' },
    resumeCalls: 0,
    suspendCalls: 0,
    closeCalls: 0,
    createBuffer(numberOfChannels: number, length: number, sr: number): FakeBuffer {
      const channel = new Float32Array(length);
      const buf: FakeBuffer = { sampleRate: sr, length, numberOfChannels, duration: length / sr, channel, copyCalls: 0 };
      const writer = opts.writer ?? 'copy';
      if (writer === 'copy') {
        buf.copyToChannel = (source, channelNumber, offset = 0) => {
          expect(channelNumber).toBe(0);
          expect(source.length).toBe(length);
          expect(offset).toBe(0);
          buf.copyCalls += 1;
          channel.set(source);
        };
      } else if (writer === 'view') {
        buf.getChannelData = (channelNumber) => {
          expect(channelNumber).toBe(0);
          return channel;
        };
      }
      buffers.push(buf);
      return buf;
    },
    createBufferSource(): FakeSource {
      const src: FakeSource = {
        buffer: null, loop: false, loopStart: 0, loopEnd: 0, onended: null,
        connected: [], disconnected: 0, startCalls: [], stopCalls: 0,
        connect(dest) { src.connected.push(dest); return dest; },
        disconnect() { src.disconnected += 1; },
        start(...args: (number | undefined)[]) {
          if (opts.startThrows) throw new Error('start failed');
          src.startCalls.push(args);
        },
        stop() { src.stopCalls += 1; },
      };
      sources.push(src);
      return src;
    },
    createGain(): FakeGain {
      const g: FakeGain = {
        gain: { value: 0 },
        connected: [], disconnected: 0,
        connect(dest) { g.connected.push(dest); return dest; },
        disconnect() { g.disconnected += 1; },
      };
      gains.push(g);
      return g;
    },
  };
  if (opts.lifecycle !== false) {
    (context as Record<string, unknown>).resume = () => { context.resumeCalls += 1; return Promise.resolve(); };
    (context as Record<string, unknown>).suspend = () => { context.suspendCalls += 1; return Promise.resolve(); };
    (context as Record<string, unknown>).close = () => { context.closeCalls += 1; return Promise.resolve(); };
  }
  return { context, buffers, sources, gains };
}

const pcm = new Float32Array(4800);
for (let i = 0; i < pcm.length; i += 1) pcm[i] = Math.sin(i * 0.05) * 0.5;
const baseOptions = { bus: 'ui' as const, gain: 1, loop: false };

describe('web-shape AudioBackend adapter', () => {
  it('creates three plain-value bus gains wired to the destination', () => {
    const { context, gains } = createFakeContext({ lifecycle: false });
    const backend = createWebAudioBackend(context);
    expect(backend.sampleRate).toBe(48000);
    expect(backend.capabilities).toEqual({ name: 'web' });
    expect(gains.length).toBe(3);
    for (const g of gains) {
      expect(g.gain.value).toBe(1);
      expect(g.connected).toEqual([context.destination]);
      expect(Object.keys(g.gain)).toEqual(['value']); // no WebAudio param automation used
    }
    backend.setBusGain('sfx', 0.42);
    expect(gains[0].gain.value).toBe(0.42);
    backend.setBusGain('sfx', 0.42);
    backend.setBusGain('music', 0);
    expect(gains[2].gain.value).toBe(0);
    backend.setBusGain('ui', 5);
    expect(gains[1].gain.value).toBe(1);
    backend.setBusGain('ui', Number.NaN);
    expect(gains[1].gain.value).toBe(0);
    expect(typeof backend.resume).toBe('function');
    expect(backend.resume?.()).toBeUndefined(); // no context.resume -> no-op
    expect(backend.suspend?.()).toBeUndefined();
  });

  it('plays mono PCM through buffer -> buffer source -> chosen bus gain', () => {
    const { context, buffers, sources, gains } = createFakeContext({ writer: 'copy', lifecycle: false });
    const backend = createWebAudioBackend(context, { name: 'custom' });
    expect(backend.capabilities?.name).toBe('custom');
    const handle = backend.play(pcm, { ...baseOptions, bus: 'sfx', loop: false });
    expect(buffers.length).toBe(1);
    expect(buffers[0].sampleRate).toBe(48000);
    expect(buffers[0].length).toBe(pcm.length);
    expect(buffers[0].numberOfChannels).toBe(1);
    expect(buffers[0].copyCalls).toBe(1);
    expect(Array.from(buffers[0].channel.subarray(0, pcm.length))).toEqual(Array.from(pcm));
    const src = sources[0];
    expect(src.buffer).toBe(buffers[0]);
    expect(src.loop).toBe(false);
    expect(src.connected[0]).toBe(gains[0]);
    expect(src.startCalls).toEqual([[]]); // immediate: start() with no args
    // handle.stop is idempotent and detaches onended before stopping
    handle.stop();
    handle.stop();
    expect(src.stopCalls).toBe(1);
    expect(src.disconnected).toBe(1);
    expect(src.onended).toBeNull();
  });

  it('falls back to getChannelData when copyToChannel is absent', () => {
    const { context, buffers } = createFakeContext({ writer: 'view', lifecycle: false });
    const backend = createWebAudioBackend(context);
    backend.play(pcm, { ...baseOptions, bus: 'music' });
    expect(Array.from(buffers[0].channel.subarray(0, pcm.length))).toEqual(Array.from(pcm));
  });

  it('throws when the buffer exposes neither channel-write method', () => {
    const { context, sources } = createFakeContext({ writer: 'none', lifecycle: false });
    const backend = createWebAudioBackend(context);
    expect(() => backend.play(pcm, baseOptions)).toThrow(/channel data/i);
    expect(sources.length).toBe(0);
    expect(() => backend.play(new Float32Array(0), baseOptions)).toThrow(RangeError);
  });

  it('schedules starts, offsets and loop regions with clamped values', () => {
    const { context, sources } = createFakeContext({ writer: 'view', lifecycle: false });
    const backend = createWebAudioBackend(context);
    context.currentTime = 4;
    backend.play(pcm, { bus: 'sfx', gain: 1, loop: false, whenSec: 4.5, offsetSec: 0.025 });
    expect(sources[0].startCalls).toEqual([[4.5, 0.025]]);
    backend.play(pcm, { bus: 'sfx', gain: 1, loop: false, whenSec: 1, offsetSec: -3 });
    expect(sources[1].startCalls).toEqual([[]]);
    backend.play(pcm, { bus: 'sfx', gain: 1, loop: false, offsetSec: 99 });
    const dur = pcm.length / 48000;
    expect(sources[2].startCalls).toEqual([[4, dur - 1 / 48000]]);
    backend.play(pcm, { bus: 'sfx', gain: 1, loop: true, offsetSec: dur * 2.5 });
    expect(sources[3].loop).toBe(true);
    expect(sources[3].loopStart).toBe(0);
    expect(sources[3].loopEnd).toBeCloseTo(dur, 12);
    expect(sources[4 - 1].startCalls[0][0]).toBeCloseTo(4, 12);
    expect(sources[3].startCalls[0][1]).toBeCloseTo(dur * 0.5, 10);
    backend.play(pcm, { bus: 'sfx', gain: 1, loop: false, whenSec: Number.NaN });
    expect(sources[4].startCalls).toEqual([[]]);
  });

  it('routes onended once and keeps stop silent', () => {
    const { context, sources } = createFakeContext({ writer: 'view', lifecycle: false });
    const backend = createWebAudioBackend(context);
    const ended = vi.fn();
    backend.play(pcm, { bus: 'sfx', gain: 1, loop: false, onEnded: ended });
    const src = sources[0];
    src.onended?.();
    src.onended?.();
    expect(ended).toHaveBeenCalledTimes(1);
    const ended2 = vi.fn();
    const h2 = backend.play(pcm, { bus: 'sfx', gain: 1, loop: false, onEnded: ended2 });
    h2.stop();
    expect(sources[1].onended).toBeNull();
    expect(ended2).not.toHaveBeenCalled();
  });

  it('cleans up if source.start throws', () => {
    const { context, sources } = createFakeContext({ writer: 'view', lifecycle: false, startThrows: true });
    const backend = createWebAudioBackend(context);
    expect(() => backend.play(pcm, baseOptions)).toThrow('start failed');
    expect(sources[0].onended).toBeNull();
    expect(sources[0].disconnected).toBe(1);
  });

  it('delegates lifecycle and closes idempotently', async () => {
    const { context, gains } = createFakeContext();
    const backend = createWebAudioBackend(context);
    await backend.resume?.();
    await backend.suspend?.();
    expect(context.resumeCalls).toBe(1);
    expect(context.suspendCalls).toBe(1);
    await backend.close?.();
    await backend.close?.();
    expect(context.closeCalls).toBe(1);
    expect(gains.every((g) => g.disconnected === 1)).toBe(true);
    expect(() => backend.play(pcm, baseOptions)).toThrow(/closed/);
  });

  it('validates the injected context shape', () => {
    expect(() => createWebAudioBackend(null as never)).toThrow(TypeError);
    expect(() => createWebAudioBackend({ sampleRate: 0 } as never)).toThrow(RangeError);
    expect(() => createWebAudioBackend({ sampleRate: 48000 } as never)).toThrow(TypeError);
  });
});

describe('platform backend wrappers', () => {
  it('wechat wrapper declares its supported rate set while sharing the adapter', () => {
    expect([...WECHAT_SUPPORTED_SAMPLE_RATES]).toEqual([44100, 48000]);
    const { context, sources } = createFakeContext({ sampleRate: 44100, writer: 'view', lifecycle: false });
    const backend: AudioBackend = createWechatAudioBackend(context);
    expect(backend.sampleRate).toBe(44100);
    expect(backend.capabilities).toEqual({ name: 'wechat', supportedSampleRates: [44100, 48000] });
    backend.play(pcm, { ...baseOptions, bus: 'sfx' });
    expect(sources[0].buffer?.sampleRate).toBe(44100);
  });

  it('douyin wrapper declares 22050/44100 and passes overrides through', () => {
    expect([...DOUYIN_SUPPORTED_SAMPLE_RATES]).toEqual([22050, 44100]);
    const { context } = createFakeContext({ sampleRate: 22050, writer: 'view', lifecycle: false });
    const backend = createDouyinAudioBackend(context);
    expect(backend.sampleRate).toBe(22050);
    expect(backend.capabilities).toEqual({ name: 'douyin', supportedSampleRates: [22050, 44100] });
    const custom = createDouyinAudioBackend(context, { supportedSampleRates: [44100] });
    expect(custom.capabilities?.supportedSampleRates).toEqual([44100]);
  });
});
