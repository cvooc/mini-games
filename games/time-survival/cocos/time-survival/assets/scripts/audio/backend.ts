/**
 * Minimal audio backend port.
 * The engine owns synthesis, event mapping, mixing policy, limits and degradation.
 * Platform adapters only translate these calls to the documented common subset
 * (buffer creation, buffer source playback, bus gain nodes and context lifecycle).
 */

export type AudioBus = 'sfx' | 'ui' | 'music';
export const AUDIO_BUSES: readonly AudioBus[] = ['sfx', 'ui', 'music'];

export interface AudioBackendCapabilities {
  /** Adapter name, e.g. 'web', 'wechat', 'douyin'. */
  readonly name: string;
  /** Sample rates known to be accepted; omit for any positive rate. */
  readonly supportedSampleRates?: readonly number[];
}

export interface PlayOptions {
  bus: AudioBus;
  /** Linear voice trim (already includes engine priority trims and bus mixing policy). */
  gain: number;
  loop: boolean;
  /** Start offset inside the PCM buffer, seconds. */
  offsetSec?: number;
  /** Absolute backend clock time to start, seconds. */
  whenSec?: number;
  /** Invoked once when a non-loop voice finishes naturally. */
  onEnded?: () => void;
}

export interface VoiceHandle {
  stop(): void;
}

export interface AudioBackend {
  readonly sampleRate: number;
  readonly capabilities?: AudioBackendCapabilities;
  /** Monotonic audio clock in seconds. */
  nowSec(): number;
  play(pcm: Float32Array, options: PlayOptions): VoiceHandle;
  setBusGain(bus: AudioBus, gain: number): void;
  resume?(): void | Promise<void>;
  suspend?(): void | Promise<void>;
  close?(): void | Promise<void>;
  /**
   * Last observed platform context state ('running' / 'suspended' / ...), when the
   * adapter can read it. Optional: adapters without state reporting keep the
   * engine's request-driven fallback lifecycle.
   */
  state?(): string | undefined;
  /**
   * Subscribe to native context state transitions (for example AudioContext
   * `statechange`). Returns an unsubscribe function when subscribed.
   */
  onStateChange?(listener: (state: string) => void): (() => void) | void;
}
