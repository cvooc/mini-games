import { afterEach, describe, expect, it } from 'vitest';
import { createAudioService } from '../../../cocos/time-survival/assets/scripts/audio/index';
import type { AudioEvent, AudioLimitsOverrides, AudioService } from '../../../cocos/time-survival/assets/scripts/audio/index';
import { FakeBackend } from './helpers';

const SR = 16000;
const opened: AudioService[] = [];
afterEach(() => { for (const service of opened.splice(0)) service.dispose(); });

function unlocked(options: { limits?: AudioLimitsOverrides } = {}) {
  const backend = new FakeBackend({ sampleRate: SR });
  const service = createAudioService({ createBackend: () => backend, seed: 77, limits: options.limits });
  opened.push(service);
  service.unlock();
  return { service, backend };
}

describe('audio admission and concurrency limits', () => {
  it('merges identical cues within the 40 ms window but keeps other identities and later cues', () => {
    const { service, backend } = unlocked();
    expect(service.emit({ key: 'UI_TAP' })).toBe(true);
    expect(service.emit({ key: 'UI_TAP' })).toBe(false);
    expect(service.emit({ key: 'UI_TAP' })).toBe(false);
    expect(service.emit({ key: 'UI_CONFIRM' })).toBe(true);
    expect(service.emit({ key: 'WPN_CAST', sourceId: 'W01' })).toBe(true);
    expect(service.emit({ key: 'WPN_CAST', sourceId: 'W02' })).toBe(true);
    expect(service.emit({ key: 'WPN_CAST', sourceId: 'W01' })).toBe(false);
    expect(backend.plays).toHaveLength(4); // UI_TAP, UI_CONFIRM, W01 cast, W02 cast
    expect(service.diagnostics.merged).toBe(3);
    // 20 ms later the same cue is still inside the window.
    backend.advance(0.02);
    service.tick();
    expect(service.emit({ key: 'UI_TAP' })).toBe(false);
    expect(service.diagnostics.merged).toBe(4);
    // After the window elapses the cue is admitted again and reuses cached PCM.
    backend.advance(0.05);
    service.tick();
    expect(service.emit({ key: 'UI_TAP' })).toBe(true);
    expect(backend.plays).toHaveLength(5);
    expect(service.diagnostics.merged).toBe(4);
    expect(backend.plays[4].pcm).toBe(backend.plays[0].pcm);
    expect(service.diagnostics.renderCount).toBe(4); // only one UI_TAP render
    expect(service.diagnostics.cacheHits).toBe(1);
  });

  it('orders emitMany by priority then arrival, excludes invalids, and rejects malformed payloads', () => {
    const { service, backend } = unlocked();
    const batch = [
      { key: 'UI_TAP' },
      { key: 'UI_CONFIRM' },
      { key: 'WPN_CAST', sourceId: 'W01' },
      { key: 'ENM_HIT', enemyId: 'E01' },
      { key: 'WARN_DANGER' },
      { key: 'NOT_A_REAL_KEY' },
      { key: 'ENM_HIT', enemyId: 'E99' },
      { key: 'WPN_CAST' },
      { key: 'UI_TOGGLE', on: 'yes' },
      { key: 'WARN_RING', ringIndex: 'first' },
    ] as unknown as AudioEvent[];
    expect(service.emitMany(batch)).toBe(5);
    expect(backend.plays.map((p) => p.options.bus)).toEqual(['sfx', 'sfx', 'sfx', 'ui', 'ui']);
    expect(backend.plays.map((p) => p.options.gain)).toEqual([1, 0.86, 0.8, 0.72, 0.72]);
    const diag = service.diagnostics;
    expect(diag.invalidEvents).toBe(5);
    expect(diag.activeByPriority).toEqual([1, 0, 1, 1, 2, 0]);
    expect(diag.activeVoices).toBe(5);
    expect(diag.dropped['invalid-resolve']).toBeUndefined();
    // emit() validates and reports false; it never throws on bad input.
    expect(() => service.emit({ key: 'WPN_CAST', sourceId: 'W99' } as unknown as AudioEvent)).not.toThrow();
    expect(service.emit({ key: 'WPN_CAST', sourceId: 'W99' } as unknown as AudioEvent)).toBe(false);
    expect(service.diagnostics.invalidEvents).toBe(7);
    expect(backend.plays).toHaveLength(5);
  });

  it('caps each priority at four; P4 drops overflow while P0 evicts its oldest voice', () => {
    const { service, backend } = unlocked();
    expect(service.emit({ key: 'UI_TAP' })).toBe(true);
    expect(service.emit({ key: 'UI_CONFIRM' })).toBe(true);
    expect(service.emit({ key: 'UI_OPEN' })).toBe(true);
    expect(service.emit({ key: 'UI_CLOSE' })).toBe(true);
    expect(service.emit({ key: 'UI_ERROR' })).toBe(false);
    let diag = service.diagnostics;
    expect(diag.activeByPriority).toEqual([0, 0, 0, 0, 4, 0]);
    expect(diag.dropped['priority-cap']).toBe(1);
    expect(diag.preemptions).toBe(0);
    // P1 overflow is dropped, never evicted.
    expect(service.emit({ key: 'ENM_TELEGRAPH', enemyId: 'E01' })).toBe(true);
    expect(service.emit({ key: 'ENM_TELEGRAPH', enemyId: 'E02' })).toBe(true);
    expect(service.emit({ key: 'ENM_TELEGRAPH', enemyId: 'E03' })).toBe(true);
    // ENM_TELEGRAPH is additionally capped at 3 concurrent voices per key; a fourth P1 cue uses ENM_ATTACK.
    expect(service.emit({ key: 'ENM_TELEGRAPH', enemyId: 'E04' })).toBe(false);
    expect(service.diagnostics.dropped['per-key-cap']).toBe(1);
    expect(service.emit({ key: 'ENM_ATTACK', enemyId: 'E04' })).toBe(true);
    expect(service.emit({ key: 'ENM_ATTACK', enemyId: 'E05' })).toBe(false);
    diag = service.diagnostics;
    expect(diag.activeByPriority).toEqual([0, 4, 0, 0, 4, 0]);
    expect(diag.dropped['priority-cap']).toBe(2);
    expect(diag.preemptions).toBe(0);
    // P0 is reserved for warnings: a fifth simultaneous warning replaces the oldest one.
    expect(service.emit({ key: 'WARN_DANGER' })).toBe(true);
    expect(service.emit({ key: 'WARN_CHARGE' })).toBe(true);
    expect(service.emit({ key: 'WARN_RING', ringIndex: 0 })).toBe(true);
    expect(service.emit({ key: 'WARN_TELEPORT' })).toBe(true);
    expect(service.emit({ key: 'WARN_SUMMON' })).toBe(true);
    diag = service.diagnostics;
    expect(diag.activeByPriority[0]).toBe(4);
    expect(diag.preemptedP0).toBe(1);
    expect(diag.preemptions).toBe(1);
    expect(diag.dropped['priority-cap']).toBe(2);
    const dangerPlays = backend.plays.filter((p) => p.options.gain === 1 && p.options.bus === 'sfx');
    expect(dangerPlays).toHaveLength(5); // 4 accepted warnings + 1 evicted P0; the fifth P1 overflow never played
    expect(dangerPlays[0].stopped).toBe(true);
    expect(dangerPlays[4].stopped).toBe(false);
    expect(backend.livePlays().some((p) => p.options.gain === 1 && p.seq === dangerPlays[0].seq)).toBe(false);
  });

  it('enforces a per-key ceiling of three before priority admission', () => {
    const { service, backend } = unlocked();
    expect(service.emit({ key: 'WPN_CAST', sourceId: 'W01' })).toBe(true);
    expect(service.emit({ key: 'WPN_CAST', sourceId: 'W02' })).toBe(true);
    expect(service.emit({ key: 'WPN_CAST', sourceId: 'W03' })).toBe(true);
    expect(service.emit({ key: 'WPN_CAST', sourceId: 'W04' })).toBe(false);
    let diag = service.diagnostics;
    expect(diag.dropped['per-key-cap']).toBe(1);
    expect(diag.activeByPriority[3]).toBe(3);
    expect(backend.plays).toHaveLength(3);
    // A different key of the same priority can still take the fourth P3 slot.
    expect(service.emit({ key: 'WPN_HIT', sourceId: 'W04' })).toBe(true);
    diag = service.diagnostics;
    expect(diag.activeByPriority[3]).toBe(4);
    expect(diag.dropped['per-key-cap']).toBe(1);
  });

  it('evicts the least important voice under maxActiveVoices and drops the cue when none is lower', () => {
    const { service, backend } = unlocked({ limits: { maxActiveVoices: 2, perPriority: [4, 4, 4, 4, 4, 4] } });
    expect(service.emit({ key: 'UI_TAP' })).toBe(true);
    expect(service.emit({ key: 'WPN_CAST', sourceId: 'W01' })).toBe(true);
    expect(backend.plays).toHaveLength(2);
    expect(service.diagnostics.activeVoices).toBe(2);
    // Full: incoming P2 evicts the lower-importance P4 voice.
    expect(service.emit({ key: 'ENM_HIT', enemyId: 'E01' })).toBe(true);
    expect(backend.plays[0].stopped).toBe(true);
    expect(service.diagnostics.preemptions).toBe(1);
    expect(service.diagnostics.activeByPriority).toEqual([0, 0, 1, 1, 0, 0]);
    // Incoming P0 evicts P3 (lowest importance among the residents).
    expect(service.emit({ key: 'WARN_DANGER' })).toBe(true);
    expect(backend.plays[1].stopped).toBe(true);
    expect(service.diagnostics.preemptions).toBe(2);
    expect(service.diagnostics.activeByPriority).toEqual([1, 0, 1, 0, 0, 0]);
    // Incoming P1 evicts P2.
    expect(service.emit({ key: 'ENM_TELEGRAPH', enemyId: 'E01' })).toBe(true);
    expect(backend.plays[2].stopped).toBe(true);
    expect(service.diagnostics.preemptions).toBe(3);
    expect(service.diagnostics.activeByPriority).toEqual([1, 1, 0, 0, 0, 0]);
    // Nothing is less important than P4, so it is dropped instead of evicting a warning.
    expect(service.emit({ key: 'UI_CONFIRM' })).toBe(false);
    const diag = service.diagnostics;
    expect(diag.dropped['voice-cap']).toBe(1);
    expect(diag.preemptions).toBe(3);
    expect(diag.activeVoices).toBe(2);
    expect(backend.plays).toHaveLength(5);
    expect(backend.livePlays().map((p) => p.seq)).toEqual([backend.plays[3].seq, backend.plays[4].seq]);
  });
});
