/**
 * WebAudio-shape adapter for the minimal common subset.
 * Accepts an injected context only (no global lookups). Works with the standard
 * AudioContext and with the platform contexts that expose createBuffer /
 * createBufferSource / createGain / destination / currentTime / sampleRate.
 *
 * Each voice becomes one pre-rendered AudioBuffer (mono PCM) routed through a
 * per-bus GainNode. Bus gains are set as plain values by the engine; voices are
 * never faded or automated individually.
 */

import type { AudioBackend, AudioBackendCapabilities, AudioBus, PlayOptions, VoiceHandle } from '../backend';
import { clamp01 } from '../dsp/math';

export interface AudioBufferLike {
  readonly sampleRate: number;
  readonly length: number;
  readonly numberOfChannels: number;
  readonly duration?: number;
  copyToChannel?(source: Float32Array, channelNumber: number, bufferOffset?: number): void;
  getChannelData?(channel: number): Float32Array;
}

export interface AudioBufferSourceLike {
  buffer: AudioBufferLike | null;
  loop: boolean;
  loopStart: number;
  loopEnd: number;
  connect(destination: unknown): unknown;
  disconnect?(): void;
  start(when?: number, offset?: number): void;
  stop(when?: number): void;
  onended: (() => void) | null;
}

export interface GainNodeLike {
  readonly gain: { value: number };
  connect(destination: unknown): unknown;
  disconnect?(): void;
}

export interface AudioContextLike {
  readonly sampleRate: number;
  readonly currentTime: number;
  readonly destination: unknown;
  /** Optional WebAudio state ('running' / 'suspended' / 'interrupted' / 'closed'). */
  readonly state?: string;
  onstatechange?: ((...args: any[]) => void) | null;
  createBuffer(numberOfChannels: number, length: number, sampleRate: number): AudioBufferLike;
  createBufferSource(): AudioBufferSourceLike;
  createGain(): GainNodeLike;
  resume?(): void | Promise<void>;
  suspend?(): void | Promise<void>;
  close?(): void | Promise<void>;
}

export interface WebAudioBackendOptions {
  name?: string;
  supportedSampleRates?: readonly number[];
}

interface BusNodes {
  gain: GainNodeLike;
  target: number;
}

export function createWebAudioBackend(context: AudioContextLike, options: WebAudioBackendOptions = {}): AudioBackend {
  if (!context || typeof context !== 'object') throw new TypeError('audio context is required');
  const sampleRate = context.sampleRate;
  if (!Number.isFinite(sampleRate) || sampleRate <= 0) throw new RangeError('invalid context sampleRate');
  if (
    typeof context.createBuffer !== 'function'
    || typeof context.createBufferSource !== 'function'
    || typeof context.createGain !== 'function'
  ) {
    throw new TypeError('context lacks the required minimal audio subset');
  }

  const capabilities: AudioBackendCapabilities = {
    name: options.name ?? 'web',
    ...(options.supportedSampleRates ? { supportedSampleRates: [...options.supportedSampleRates] } : {}),
  };
  const destination = context.destination;
  const buses: Record<AudioBus, BusNodes> = {
    sfx: createBus(1),
    ui: createBus(1),
    music: createBus(1),
  };
  let closed = false;

  function createBus(initial: number): BusNodes {
    const gain = context.createGain();
    gain.gain.value = initial;
    gain.connect(destination);
    return { gain, target: initial };
  }

  return {
    sampleRate,
    capabilities,
    nowSec(): number {
      const t = context.currentTime;
      return Number.isFinite(t) && t > 0 ? t : 0;
    },
    setBusGain(bus: AudioBus, value: number): void {
      const node = buses[bus];
      if (!node) return;
      const next = clamp01(Number.isFinite(value) ? value : 0);
      if (next === node.target) return;
      node.target = next;
      node.gain.gain.value = next;
    },
    play(pcm: Float32Array, playOptions: PlayOptions): VoiceHandle {
      if (closed) throw new Error('audio backend is closed');
      if (!pcm || pcm.length === 0) throw new RangeError('empty PCM buffer');
      const bus = buses[playOptions.bus];
      if (!bus) throw new RangeError(`unknown audio bus: ${String(playOptions.bus)}`);
      const buffer = context.createBuffer(1, pcm.length, sampleRate);
      writeChannel(buffer, pcm);
      const source = context.createBufferSource();
      source.buffer = buffer;
      source.loop = playOptions.loop === true;
      const duration = pcm.length / sampleRate;
      if (source.loop) {
        source.loopStart = 0;
        source.loopEnd = duration;
      }
      source.connect(bus.gain);
      let ended = false;
      let stopped = false;
      const fireEnded = (): void => {
        if (ended) return;
        ended = true;
        if (typeof playOptions.onEnded === 'function') playOptions.onEnded();
      };
      source.onended = fireEnded;

      const now = this.nowSec();
      const whenSec = playOptions.whenSec;
      const scheduled = typeof whenSec === 'number' && Number.isFinite(whenSec) ? whenSec : now;
      const startAt = Math.max(scheduled, now);
      let offset = typeof playOptions.offsetSec === 'number' && Number.isFinite(playOptions.offsetSec) ? playOptions.offsetSec : 0;
      offset = Math.max(0, offset);
      if (source.loop) offset = offset % duration;
      else if (offset >= duration) offset = Math.max(0, duration - 1 / sampleRate);

      try {
        if (startAt > now + 1e-6 || offset > 0) source.start(startAt, offset);
        else source.start();
      } catch (error) {
        source.onended = null;
        try { source.disconnect?.(); } catch { /* ignore */ }
        throw error;
      }

      return {
        stop(): void {
          if (stopped) return;
          stopped = true;
          source.onended = null;
          try { source.stop(); } catch { /* already ended */ }
          try { source.disconnect?.(); } catch { /* ignore */ }
        },
      };
    },
    resume(): void | Promise<void> {
      if (closed || typeof context.resume !== 'function') return undefined;
      return context.resume();
    },
    suspend(): void | Promise<void> {
      if (closed || typeof context.suspend !== 'function') return undefined;
      return context.suspend();
    },
    state(): string | undefined {
      const s: unknown = (context as { state?: unknown }).state;
      return typeof s === 'string' ? s : undefined;
    },
    onStateChange(listener: (state: string) => void): (() => void) | void {
      if (closed || typeof listener !== 'function') return undefined;
      if (typeof (context as { state?: unknown }).state !== 'string') return undefined;
      if (!('onstatechange' in context) && typeof (context as { onstatechange?: unknown }).onstatechange === 'undefined') return undefined;
      let active = true;
      const target = context as { state?: unknown; onstatechange?: ((...args: any[]) => void) | null };
      const previous = target.onstatechange;
      const handler = (): void => {
        if (!active || closed) return;
        const s: unknown = target.state;
        if (typeof s === 'string') listener(s);
      };
      try {
        target.onstatechange = handler;
      } catch {
        return undefined;
      }
      return (): void => {
        if (!active) return;
        active = false;
        if (target.onstatechange === handler) {
          try { target.onstatechange = previous ?? null; } catch { /* ignore */ }
        }
      };
    },
    async close(): Promise<void> {
      if (closed) return;
      closed = true;
      for (const bus of Object.values(buses)) {
        try { bus.gain.disconnect?.(); } catch { /* ignore */ }
      }
      if (typeof context.close === 'function') await context.close();
    },
  };
}

function writeChannel(buffer: AudioBufferLike, pcm: Float32Array): void {
  if (typeof buffer.copyToChannel === 'function') {
    buffer.copyToChannel(pcm, 0);
    return;
  }
  if (typeof buffer.getChannelData === 'function') {
    const view = buffer.getChannelData(0);
    if (view && typeof view.set === 'function' && view.length >= pcm.length) {
      view.set(pcm);
      return;
    }
  }
  throw new Error('audio buffer does not accept channel data');
}
