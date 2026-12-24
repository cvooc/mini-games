import { afterEach, describe, expect, it, vi } from 'vitest';
import { createAudioService } from '../../../cocos/time-survival/assets/scripts/audio/index';
import type { AudioService } from '../../../cocos/time-survival/assets/scripts/audio/index';
import { FakeBackend } from './helpers';

const SR = 16000;
const opened: AudioService[] = [];
afterEach(() => { for (const service of opened.splice(0)) service.dispose(); });

function unlockedAt(screen: 'UI03' | null = 'UI03') {
  const backend = new FakeBackend({ sampleRate: SR });
  const service = createAudioService({ createBackend: () => backend, seed: 424242 });
  opened.push(service);
  if (screen) service.showScreen(screen);
  service.unlock();
  return { service, backend };
}

function liveLoops(backend: FakeBackend) { return backend.livePlays().filter((p) => p.options.loop); }
function liveMusic(backend: FakeBackend) { return backend.livePlays().filter((p) => p.options.bus === 'music' && !p.options.loop); }

describe('loops, pause/resume and toggles', () => {
  it('tracks loop instances, restarts/evicts by source, rejects unsupported loops, and stops by exact instance', () => {
    const { service, backend } = unlockedAt(null);
    const start = (instanceId: string, sourceId = 'W05') => service.emit({ key: 'WPN_LOOP_START', sourceId: sourceId as 'W05', instanceId });
    const stop = (instanceId: string) => service.emit({ key: 'WPN_LOOP_STOP', sourceId: 'W05', instanceId });
    expect(start('a')).toBe(true);
    expect(backend.plays).toHaveLength(1);
    expect(backend.plays[0].options).toMatchObject({ bus: 'sfx', gain: 0.8, loop: true });
    expect(service.diagnostics).toMatchObject({ activeVoices: 1, loopCount: 1, retainedLoopCount: 0 });
    expect(service.diagnostics.activeByPriority[3]).toBe(1);
    // Restarting the same instance stops its old voice first.
    expect(start('a')).toBe(true);
    expect(backend.plays).toHaveLength(2);
    expect(backend.plays[0].stopped).toBe(true);
    expect(backend.plays[1].stopped).toBe(false);
    expect(service.diagnostics).toMatchObject({ activeVoices: 1, loopCount: 1 });
    expect(start('b')).toBe(true);
    expect(start('c')).toBe(true);
    expect(liveLoops(backend)).toHaveLength(3);
    expect(liveLoops(backend).map((p) => p.seq)).toEqual([backend.plays[1].seq, backend.plays[2].seq, backend.plays[3].seq]);
    // A fourth loop from the same source evicts the oldest definition (the restarted 'a').
    expect(start('d')).toBe(true);
    expect(backend.plays[1].stopped).toBe(true);
    expect(liveLoops(backend).map((p) => p.seq)).toEqual([backend.plays[2].seq, backend.plays[3].seq, backend.plays[4].seq]);
    expect(service.diagnostics).toMatchObject({ activeVoices: 3, loopCount: 3, retainedLoopCount: 0 });
    // A loop source without a loop recipe is rejected, not silently mapped to a one-shot.
    expect(start('bad', 'W01')).toBe(false);
    expect(service.diagnostics.dropped['loop-unsupported']).toBe(1);
    // Unknown stops are harmless; exact instance stops only the matching voice.
    expect(stop('ghost')).toBe(true);
    expect(liveLoops(backend)).toHaveLength(3);
    expect(stop('b')).toBe(true);
    expect(backend.plays[2].stopped).toBe(true);
    expect(liveLoops(backend).map((p) => p.seq)).toEqual([backend.plays[3].seq, backend.plays[4].seq]);
    expect(service.diagnostics).toMatchObject({ activeVoices: 2, loopCount: 2 });
    // The source cap is based on live definitions, so a freed slot can be reused.
    expect(start('e')).toBe(true);
    expect(liveLoops(backend)).toHaveLength(3);
    expect(backend.plays[3].stopped).toBe(false);
    expect(stop('e')).toBe(true);
    expect(service.diagnostics.loopCount).toBe(2);
  });

  it('pauses foreground voices and loops while music/ambience keep playing; resume restores only retained loops', () => {
    const { service, backend } = unlockedAt('UI03');
    const music = liveMusic(backend)[0];
    const ambience = liveLoops(backend)[0];
    expect(service.emit({ key: 'WPN_LOOP_START', sourceId: 'W05', instanceId: 'a' })).toBe(true);
    expect(service.emit({ key: 'WPN_LOOP_START', sourceId: 'W05', instanceId: 'b' })).toBe(true);
    expect(service.emit({ key: 'WPN_CAST', sourceId: 'W01' })).toBe(true);
    const loopAPlay = backend.plays.find((p) => p.options.loop && p.options.bus === 'sfx' && !p.stopped)!;
    const loopBPlay = backend.plays.find((p) => p.options.loop && p.options.bus === 'sfx' && !p.stopped && p.seq !== loopAPlay.seq)!;
    // Sanity: make sure we picked a and b, not the same or the ambience bed.
    expect(loopBPlay).toBeDefined();
    expect(loopBPlay.seq).not.toBe(loopAPlay.seq);
    loopBPlay.seq; // 'b' is the later of the two weapon loops
    const weaponLoops = backend.plays.filter((p) => p.options.loop && p.options.bus === 'sfx');
    expect(weaponLoops).toHaveLength(2);
    service.pause();
    let diag = service.diagnostics;
    expect(diag.paused).toBe(true);
    expect(diag.activeVoices).toBe(0);
    expect(diag.loopCount).toBe(0);
    expect(diag.retainedLoopCount).toBe(2);
    expect(diag.music.playing).toBe(true);
    expect(diag.music.ambiencePlaying).toBe(true);
    expect(music.stopped).toBe(false);
    expect(ambience.stopped).toBe(false);
    expect(weaponLoops.every((p) => p.stopped)).toBe(true);
    expect(backend.livePlays().map((p) => p.seq).sort()).toEqual([music.seq, ambience.seq].sort());
    const playCountPaused = backend.plays.length;
    service.pause();
    expect(backend.plays).toHaveLength(playCountPaused);
    // Non-UI events are suppressed while paused; UI feedback and loop stops remain accepted.
    expect(service.emit({ key: 'WPN_CAST', sourceId: 'W02' })).toBe(false);
    expect(service.emit({ key: 'WPN_LOOP_START', sourceId: 'W05', instanceId: 'z' })).toBe(false);
    expect(service.diagnostics.dropped['suppressed-paused']).toBeGreaterThanOrEqual(2);
    expect(service.emit({ key: 'WPN_LOOP_STOP', sourceId: 'W05', instanceId: 'b' })).toBe(true);
    expect(service.emit({ key: 'UI_TAP' })).toBe(true);
    expect(backend.livePlays()).toHaveLength(3); // music + ambience + the allowed UI cue
    diag = service.diagnostics;
    expect(diag.retainedLoopCount).toBe(1);
    expect(diag.paused).toBe(true);
    expect(backend.plays).toHaveLength(playCountPaused + 1);
    backend.advance(0.3);
    service.tick();
    diag = service.diagnostics;
    expect(diag.music.phraseOffsetSec).toBeCloseTo(0.3, 2);
    expect(diag.paused).toBe(true);
    // Resume: only 'a' comes back, at P3 trim; music never stopped; no cast/cue is replayed.
    const beforeResume = backend.plays.length;
    service.resume();
    expect(backend.plays).toHaveLength(beforeResume + 1);
    const restored = backend.plays[beforeResume];
    expect(restored.options).toMatchObject({ bus: 'sfx', gain: 0.8, loop: true });
    expect(restored.pcm).toBe(loopAPlay.pcm);
    diag = service.diagnostics;
    expect(diag.paused).toBe(false);
    expect(diag.loopCount).toBe(1);
    expect(diag.retainedLoopCount).toBe(0);
    expect(diag.music.playing).toBe(true);
    expect(music.stopped).toBe(false);
    expect(weaponLoops.find((p) => p !== loopAPlay)!.stopped).toBe(true);
    expect(liveLoops(backend).filter((p) => p.options.bus === 'sfx')).toHaveLength(1);
    const after = backend.plays.length;
    service.resume();
    expect(backend.plays).toHaveLength(after);
  });

  it('disables and re-enables SFX without replay; UI toggle cues use the UI bus', () => {
    const { service, backend } = unlockedAt('UI03');
    const music = liveMusic(backend)[0];
    expect(service.emit({ key: 'UI_TOGGLE', on: false })).toBe(true);
    expect(backend.plays.at(-1)!.options).toMatchObject({ bus: 'ui', gain: 0.72, loop: false });
    expect(service.diagnostics.sfxEnabled).toBe(true); // the cue alone does not change settings
    expect(service.emit({ key: 'WPN_LOOP_START', sourceId: 'W05', instanceId: 'loop' })).toBe(true);
    expect(service.emit({ key: 'WPN_CAST', sourceId: 'W01' })).toBe(true);
    const countBefore = backend.plays.length;
    service.setSfxEnabled(false);
    let diag = service.diagnostics;
    expect(diag.sfxEnabled).toBe(false);
    expect(diag.activeVoices).toBe(0);
    expect(diag.loopCount).toBe(0);
    expect(diag.retainedLoopCount).toBe(0);
    expect(diag.music.playing).toBe(true);
    expect(backend.busGains).toEqual({ sfx: 0, ui: 0, music: 1 });
    expect(music.stopped).toBe(false);
    expect(backend.plays.filter((p) => p.options.bus === 'sfx').every((p) => p.stopped)).toBe(true);
    expect(service.emit({ key: 'UI_TAP' })).toBe(false);
    expect(service.emit({ key: 'WPN_CAST', sourceId: 'W02' })).toBe(false);
    expect(service.emit({ key: 'WPN_LOOP_START', sourceId: 'W05', instanceId: 'new' })).toBe(false);
    expect(service.emit({ key: 'PLAYER_HURT' })).toBe(false);
    diag = service.diagnostics;
    expect(diag.dropped['suppressed-sfx-disabled']).toBeGreaterThanOrEqual(4);
    expect(backend.plays).toHaveLength(countBefore);
    service.setSfxEnabled(false);
    expect(backend.plays).toHaveLength(countBefore);
    service.setSfxEnabled(true);
    diag = service.diagnostics;
    expect(diag.sfxEnabled).toBe(true);
    expect(backend.busGains).toEqual({ sfx: 1, ui: 1, music: 1 });
    expect(backend.plays).toHaveLength(countBefore); // re-enabling never replays old voices
    expect(diag.activeVoices).toBe(0);
    expect(service.emit({ key: 'UI_TAP' })).toBe(true);
    expect(service.emit({ key: 'WPN_LOOP_START', sourceId: 'W05', instanceId: 'loop' })).toBe(true); // old loop definition was discarded
    expect(backend.plays).toHaveLength(countBefore + 2);
    // While paused, UI still works independent of SFX toggle state for P5 music; blurring UI when sfx off is checked above.
    service.setSfxEnabled(false);
    const paused = backend.plays.length;
    service.pause();
    service.setSfxEnabled(true);
    expect(backend.plays).toHaveLength(paused); // paused loop definition does not resurrect merely from enabling sfx
    service.resume();
  });

  it('keeps rendering and advancing BGM phrases while music is muted, applies bus gains only, and preserves ambience', () => {
    const { service, backend } = unlockedAt('UI03');
    const music0 = liveMusic(backend)[0];
    const ambience0 = liveLoops(backend)[0];
    const duration = service.diagnostics.music.phraseDurationSec;
    expect(backend.busGains.music).toBe(1);
    service.setMusicEnabled(false);
    let diag = service.diagnostics;
    expect(diag.musicEnabled).toBe(false);
    expect(diag.music.playing).toBe(true); // tracks keep playing while the music bus is muted
    expect(diag.music.ambiencePlaying).toBe(true);
    expect(backend.busGains.music).toBe(0);
    expect(backend.busGains.sfx).toBe(1);
    expect(music0.stopped).toBe(false);
    expect(ambience0.stopped).toBe(false);
    expect(backend.plays).toHaveLength(2);
    backend.advance(0.5);
    service.tick();
    expect(service.diagnostics.music.phraseOffsetSec).toBeCloseTo(0.5, 2);
    expect(backend.plays).toHaveLength(2);
    backend.advance(duration - 1.0); // now at duration - 0.5
    service.tick();
    expect(service.diagnostics.music.scheduledNext).toBe(false);
    backend.advance(0.2); // now at duration - 0.3: inside the scheduling lead
    service.tick();
    diag = service.diagnostics;
    expect(diag.music.phraseIndex).toBe(0);
    expect(diag.music.scheduledNext).toBe(true);
    expect(backend.plays).toHaveLength(3);
    expect(backend.plays[2].options).toMatchObject({ bus: 'music', loop: false, gain: 1 });
    expect(backend.plays[2].options.whenSec).toBeCloseTo(duration, 2);
    expect(backend.busGains.music).toBe(0);
    backend.advance(0.2);
    service.tick();
    expect(service.diagnostics.music.phraseIndex).toBe(0);
    expect(service.diagnostics.music.scheduledNext).toBe(true);
    backend.advance(0.1); // boundary; the scheduled phrase becomes current
    service.tick();
    diag = service.diagnostics;
    expect(diag.music.phraseIndex).toBe(1);
    expect(diag.music.scheduledNext).toBe(false);
    expect(diag.music.playing).toBe(true);
    expect(diag.music.ambiencePlaying).toBe(true);
    expect(diag.music.phraseOffsetSec).toBeLessThan(0.03);
    expect(backend.busGains.music).toBe(0);
    const scheduled = backend.plays[2];
    expect(scheduled.stopped).toBe(false);
    expect(scheduled.pcm.length).toBeGreaterThan(0);
    expect(ambience0.stopped).toBe(false);
    expect(backend.plays.filter((p) => p.options.loop)).toHaveLength(1); // ambience never restarted
    service.setMusicEnabled(true);
    diag = service.diagnostics;
    expect(diag.musicEnabled).toBe(true);
    expect(backend.busGains).toEqual({ sfx: 1, ui: 1, music: 1 });
    expect(backend.plays).toHaveLength(3); // unmuting does not restart either track
    expect(scheduled.pcm).not.toBe(music0.pcm);
  });
});

describe('suspension, ducking and backend faults', () => {
  it('suspend stops every voice and remembers phrase/ambience offsets and loop definitions; restore resumes without restart/replay', () => {
    const { service, backend } = unlockedAt('UI03');
    const music0 = liveMusic(backend)[0];
    const ambience0 = liveLoops(backend)[0];
    const duration = service.diagnostics.music.phraseDurationSec;
    const ambienceDuration = ambience0.pcm.length / SR;
    expect(service.emit({ key: 'WPN_LOOP_START', sourceId: 'W05', instanceId: 'keep' })).toBe(true);
    expect(service.emit({ key: 'WPN_LOOP_START', sourceId: 'W05', instanceId: 'drop' })).toBe(true);
    expect(service.emit({ key: 'WPN_CAST', sourceId: 'W01' })).toBe(true);
    backend.advance(1.25);
    service.tick();
    expect(service.diagnostics.music.phraseOffsetSec).toBeCloseTo(1.25, 2);
    const playsBefore = backend.plays.length;
    service.suspend();
    let diag = service.diagnostics;
    expect(diag.suspended).toBe(true);
    expect(diag.activeVoices).toBe(0);
    expect(diag.loopCount).toBe(0);
    expect(diag.retainedLoopCount).toBe(2);
    expect(diag.music.playing).toBe(false);
    expect(diag.music.ambiencePlaying).toBe(false);
    expect(diag.music.phraseIndex).toBe(0);
    expect(diag.music.phraseOffsetSec).toBeCloseTo(1.25, 2);
    expect(backend.suspendCalls).toBe(1);
    expect(backend.livePlays()).toHaveLength(0);
    // Active handles were stopped; a one-shot that already ended naturally counts as silent too.
    expect(backend.plays.every((p) => p.stopped || p.ended)).toBe(true);
    // Everything is suppressed while suspended except explicit loop stops.
    expect(service.emit({ key: 'UI_TAP' })).toBe(false);
    expect(service.emit({ key: 'PLAYER_HURT' })).toBe(false);
    expect(service.emit({ key: 'WPN_CAST', sourceId: 'W02' })).toBe(false);
    expect(service.emit({ key: 'WPN_LOOP_START', sourceId: 'W05', instanceId: 'new' })).toBe(false);
    expect(service.emit({ key: 'WPN_LOOP_STOP', sourceId: 'W05', instanceId: 'drop' })).toBe(true);
    expect(service.emit({ key: 'WPN_LOOP_STOP', sourceId: 'W05', instanceId: 'ghost' })).toBe(true);
    diag = service.diagnostics;
    expect(diag.retainedLoopCount).toBe(1);
    expect(diag.activeVoices).toBe(0);
    expect(diag.dropped['suppressed-suspended']).toBeGreaterThanOrEqual(4);
    expect(backend.plays).toHaveLength(playsBefore);
    // Host clock/audio time passes and ticks are no-ops while hidden.
    backend.advance(5);
    service.tick();
    expect(backend.plays).toHaveLength(playsBefore);
    // Restore: same phrase, saved offsets, only the retained loop; no dropped events replayed.
    service.restore();
    diag = service.diagnostics;
    expect(diag.suspended).toBe(false);
    expect(diag.music.playing).toBe(true);
    expect(diag.music.ambiencePlaying).toBe(true);
    expect(diag.music.phraseIndex).toBe(0);
    expect(diag.music.phraseOffsetSec).toBeCloseTo(1.25, 2);
    expect(diag.activeVoices).toBe(1);
    expect(diag.loopCount).toBe(1);
    expect(diag.retainedLoopCount).toBe(0);
    expect(backend.resumeCalls).toBe(2);
    expect(backend.plays).toHaveLength(playsBefore + 3); // music + ambience + kept loop
    expect(backend.plays.slice(playsBefore).every((p) => p.stopped === false)).toBe(true);
    const resumedMusic = liveMusic(backend);
    expect(resumedMusic).toHaveLength(1);
    expect(resumedMusic[0].pcm).toBe(music0.pcm);
    expect(resumedMusic[0].options.offsetSec).toBeCloseTo(1.25, 2);
    expect(resumedMusic[0].options.whenSec).toBeCloseTo(6.25, 5);
    const resumedLoops = liveLoops(backend);
    expect(resumedLoops).toHaveLength(2);
    const resumedAmbience = resumedLoops.find((p) => p.pcm === ambience0.pcm)!;
    expect(resumedAmbience).toBeDefined();
    expect(resumedAmbience.options.offsetSec).toBeCloseTo(1.25 % ambienceDuration, 3);
    expect(resumedAmbience.options.loop).toBe(true);
    const resumedWeaponLoop = resumedLoops.find((p) => p !== resumedAmbience)!;
    expect(resumedWeaponLoop.options).toMatchObject({ bus: 'sfx', gain: 0.8, loop: true });
    backend.advance(0.25);
    service.tick();
    diag = service.diagnostics;
    expect(diag.music.phraseOffsetSec).toBeCloseTo(1.5, 2);
    expect(diag.music.phraseIndex).toBe(0);
    // Loops scheduled phrase timing resumes from the host clock, not the frozen offset.
    expect(diag.music.phraseOffsetSec).toBeLessThan(duration);
    // Suspended with no remaining loops/ambience still restores cleanly.
    service.suspend();
    expect(service.emit({ key: 'WPN_LOOP_STOP', sourceId: 'W05', instanceId: 'keep' })).toBe(true);
    service.restore();
    expect(service.diagnostics.activeVoices).toBe(0);
    expect(service.diagnostics.music.playing).toBe(true);
  });

  it('ducks the music bus on P0 warnings with a 30 ms attack, hold, and 250 ms release; sfx/ui stay at unity', () => {
    const { service, backend } = unlockedAt('UI03');
    expect(service.diagnostics.duckDepth).toBe(0);
    expect(backend.busGains.music).toBe(1);
    expect(service.emit({ key: 'WARN_DANGER' })).toBe(true);
    const warning = backend.plays.at(-1)!;
    const warningDuration = warning.pcm.length / SR;
    const holdEnd = warningDuration + 0.12;
    backend.advance(0.015);
    service.tick();
    expect(service.diagnostics.duckDepth).toBeCloseTo(0.5, 2);
    expect(backend.busGains.music).toBeCloseTo(Math.pow(10, (-6 * 0.5) / 20), 4);
    expect(backend.busGains.sfx).toBe(1);
    expect(backend.busGains.ui).toBe(1);
    backend.advance(0.015);
    service.tick();
    expect(service.diagnostics.duckDepth).toBeCloseTo(1, 5);
    expect(backend.busGains.music).toBeCloseTo(Math.pow(10, -6 / 20), 4);
    expect(backend.busGains.music).toBeLessThan(0.51);
    expect(backend.busGains.music).toBeGreaterThan(0.5);
    let guard = 0;
    while (backend.time + 0.016 < holdEnd - 1e-9 && guard < 100) {
      backend.advance(0.016);
      service.tick();
      guard += 1;
      expect(service.diagnostics.duckDepth).toBeCloseTo(1, 5);
    }
    expect(guard).toBeGreaterThan(3);
    expect(backend.time + 0.016).toBeGreaterThanOrEqual(holdEnd - 1e-9);
    backend.advance(0.016);
    service.tick();
    let depth = service.diagnostics.duckDepth;
    expect(depth).toBeGreaterThan(0.8);
    expect(depth).toBeLessThan(1);
    expect(backend.busGains.music).toBeCloseTo(Math.pow(10, (-6 * depth) / 20), 4);
    let releaseSteps = 0;
    while (service.diagnostics.duckDepth > 0 && releaseSteps < 40) {
      backend.advance(0.016);
      service.tick();
      releaseSteps += 1;
    }
    expect(releaseSteps).toBeGreaterThanOrEqual(12);
    expect(releaseSteps).toBeLessThanOrEqual(16);
    expect(service.diagnostics.duckDepth).toBe(0);
    expect(backend.busGains.music).toBeCloseTo(1, 5);
    // Warnings do not consume the SFX/UI gains, and ducking never silences SFX.
    expect(backend.busGains.sfx).toBe(1);
    expect(backend.busGains.ui).toBe(1);
    expect(warning.stopped).toBe(false);
  });

  it('treats a backend.play failure as a contained context fault and rebuilds at most once on restore()', () => {
    const b1 = new FakeBackend({ sampleRate: SR });
    const b2 = new FakeBackend({ sampleRate: SR });
    const b3 = new FakeBackend({ sampleRate: SR });
    const backends = [b1, b2, b3];
    let created = 0;
    const factory = vi.fn(() => backends[created++] ?? null);
    const service = createAudioService({ createBackend: factory, seed: 99 });
    opened.push(service);
    service.showScreen('UI03');
    service.unlock();
    expect(factory).toHaveBeenCalledTimes(1);
    expect(b1.livePlays()).toHaveLength(2);
    b1.advance(0.5);
    service.tick();
    b1.throwOnPlay = true;
    expect(service.emit({ key: 'UI_CONFIRM' })).toBe(false);
    let diag = service.diagnostics;
    expect(diag.available).toBe(false);
    expect(diag.reason).toBe('backend-play-failed');
    expect(diag.backendErrors).toBe(1);
    expect(diag.dropped['backend-error']).toBe(1);
    expect(diag.playbackStopped).toBe(true);
    expect(diag.activeVoices).toBe(0);
    expect(diag.music.playing).toBe(false);
    expect(diag.contextRebuilds).toBe(0);
    expect(b1.closeCalls).toBe(1);
    expect(b1.livePlays()).toHaveLength(0);
    // Further events do not throw or touch the closed backend.
    expect(service.emit({ key: 'UI_TAP' })).toBe(false);
    expect(b1.plays).toHaveLength(2);
    // First restore rebuilds the backend at a safe time and resumes at the saved offsets.
    expect(() => service.restore()).not.toThrow();
    expect(factory).toHaveBeenCalledTimes(2);
    expect(created).toBe(2);
    diag = service.diagnostics;
    expect(diag.available).toBe(true);
    expect(diag.reason).toBe('ok');
    expect(diag.contextRebuilds).toBe(1);
    expect(diag.playbackStopped).toBe(false);
    expect(diag.music.playing).toBe(true);
    expect(diag.music.ambiencePlaying).toBe(true);
    expect(diag.music.phraseOffsetSec).toBeCloseTo(0.5, 2);
    expect(diag.activeVoices).toBe(0);
    expect(b2.resumeCalls).toBe(1);
    expect(b2.livePlays()).toHaveLength(2);
    const resumedMusic = liveMusic(b2)[0];
    expect(resumedMusic.pcm).toBe(b1.plays[0].pcm);
    expect(resumedMusic.options.offsetSec).toBeCloseTo(0.5, 2);
    expect(resumedMusic.options.whenSec).toBeCloseTo(0, 5);
    const resumedAmbience = liveLoops(b2)[0];
    expect(resumedAmbience.pcm).toBe(b1.plays[1].pcm);
    expect(resumedAmbience.options).toMatchObject({ bus: 'music', gain: 1, loop: true });
    expect(resumedAmbience.options.offsetSec).toBeCloseTo(0.5, 2);
    // The rebuilt backend is fully usable.
    expect(service.emit({ key: 'UI_CONFIRM' })).toBe(true);
    expect(b2.plays.at(-1)!.options).toMatchObject({ bus: 'ui', gain: 0.72 });
    // A second failure on the rebuilt backend closes it but does not trigger an endless rebuild loop.
    b2.throwOnPlay = true;
    expect(service.emit({ key: 'UI_TAP' })).toBe(false);
    diag = service.diagnostics;
    expect(diag.available).toBe(false);
    expect(diag.contextRebuilds).toBe(1);
    expect(diag.backendErrors).toBe(2);
    expect(b2.closeCalls).toBe(1);
    expect(() => service.restore()).not.toThrow();
    expect(factory).toHaveBeenCalledTimes(2);
    expect(b3.plays).toHaveLength(0);
    expect(b3.resumeCalls).toBe(0);
    expect(service.emit({ key: 'UI_OPEN' })).toBe(false);
    service.dispose();
    expect(b2.closeCalls).toBe(1); // already closed by failContext; dispose does not double-close it
  });
});
