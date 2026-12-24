/**
 * Explicit test/mock AdPort. Only wired by createMockPlatformRuntime; never used
 * by a production assembly and never presented as a real ad network.
 *
 * autoPlay=true (default): each loadAndShow resolves on the next microtask using
 *   the next queued script, or a completed result when the queue is empty.
 * autoPlay=false: each loadAndShow stays pending until resolvePending(...) is
 *   called; this models a platform dialog the user has not finished yet.
 */
import type { AdPort, AdOutcome, AdShowCallbacks, AdShowRequest, AdShowResult } from './ad-port';
import { isAdOutcome } from './ad-port';

export interface MockAdScript {
  outcome: AdOutcome;
  /** Simulates a stale callback: result echoes a different attemptId. */
  attemptId?: string;
  /** When set, loadAndShow rejects with Error(message) instead of resolving. */
  throwError?: string;
  /** Defaults to true: invokes callbacks.onPlaying before settling. */
  emitPlaying?: boolean;
}

export interface PendingMockAdResult {
  outcome?: AdOutcome;
  attemptId?: string;
  throwError?: string;
  emitPlaying?: boolean;
}

interface PendingMockAd {
  request: AdShowRequest;
  callbacks: AdShowCallbacks | undefined;
  resolve: (result: AdShowResult) => void;
  reject: (error: Error) => void;
}

export class MockAdPort implements AdPort {
  public autoPlay: boolean;
  public available = true;
  public readonly calls: AdShowRequest[] = [];
  public playingCount = 0;
  private readonly queue: MockAdScript[] = [];
  private readonly pending: PendingMockAd[] = [];
  private readonly availabilityChecks: boolean[] = [];

  constructor(options: { autoPlay?: boolean; available?: boolean } = {}) {
    this.autoPlay = options.autoPlay === undefined ? true : options.autoPlay;
    this.available = options.available === undefined ? true : options.available;
  }

  /** Queue a scripted result for the next automatic loadAndShow call. */
  enqueue(script: AdOutcome | MockAdScript): void {
    if (typeof script === 'string') {
      if (!isAdOutcome(script)) throw new RangeError('Unknown mock ad outcome: ' + script);
      this.queue.push({ outcome: script });
      return;
    }
    if (!isAdOutcome(script.outcome)) throw new RangeError('Unknown mock ad outcome: ' + String(script.outcome));
    this.queue.push({
      outcome: script.outcome,
      attemptId: script.attemptId,
      throwError: script.throwError,
      emitPlaying: script.emitPlaying,
    });
  }

  /** Queue several scripts at once. */
  enqueueAll(scripts: readonly (AdOutcome | MockAdScript)[]): void {
    for (let i = 0; i < scripts.length; i += 1) this.enqueue(scripts[i]);
  }

  /** Optionally scripts availability probe results returned in order, then falls back to `available`. */
  queueAvailability(...values: boolean[]): void {
    for (let i = 0; i < values.length; i += 1) this.availabilityChecks.push(values[i]);
  }

  async isAvailable(): Promise<boolean> {
    if (this.availabilityChecks.length > 0) return Boolean(this.availabilityChecks.shift());
    return this.available;
  }

  loadAndShow(request: AdShowRequest, callbacks?: AdShowCallbacks): Promise<AdShowResult> {
    this.calls.push(request);
    if (this.autoPlay) {
      const script: MockAdScript = this.queue.length > 0 ? this.queue.shift() as MockAdScript : { outcome: 'completed' };
      return this.settle(request, callbacks, script);
    }
    return new Promise<AdShowResult>((resolve, reject) => {
      this.pending.push({ request, callbacks, resolve, reject });
    });
  }

  private settle(
    request: AdShowRequest,
    callbacks: AdShowCallbacks | undefined,
    script: MockAdScript,
  ): Promise<AdShowResult> {
    if (script.emitPlaying !== false && callbacks !== undefined && callbacks.onPlaying !== undefined) {
      this.playingCount += 1;
      callbacks.onPlaying();
    }
    if (script.throwError !== undefined) return Promise.reject(new Error(script.throwError));
    return Promise.resolve({
      attemptId: script.attemptId === undefined ? request.attemptId : script.attemptId,
      outcome: script.outcome,
    });
  }

  /** Number of loadAndShow calls still awaiting an explicit manual result. */
  pendingCount(): number {
    return this.pending.length;
  }

  /**
   * Completes the oldest pending manual loadAndShow. Returns false when none is
   * pending. `result.outcome` defaults to 'completed'.
   */
  resolvePending(result: PendingMockAdResult = {}): boolean {
    const next = this.pending.shift();
    if (next === undefined) return false;
    if (result.throwError !== undefined) {
      next.reject(new Error(result.throwError));
      return true;
    }
    const outcome = result.outcome === undefined ? 'completed' : result.outcome;
    if (!isAdOutcome(outcome)) throw new RangeError('Unknown mock ad outcome: ' + String(outcome));
    if (result.emitPlaying !== false && next.callbacks !== undefined && next.callbacks.onPlaying !== undefined) {
      this.playingCount += 1;
      next.callbacks.onPlaying();
    }
    next.resolve({
      attemptId: result.attemptId === undefined ? next.request.attemptId : result.attemptId,
      outcome,
    });
    return true;
  }

  /** Discards queued scripts and pending manual resolvers (does not reject promises). */
  reset(): void {
    this.queue.length = 0;
    this.pending.length = 0;
    this.availabilityChecks.length = 0;
    this.calls.length = 0;
    this.playingCount = 0;
  }
}
