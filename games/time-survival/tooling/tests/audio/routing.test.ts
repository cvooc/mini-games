import { afterEach, describe, expect, it } from 'vitest';
import { createAudioService } from '../../../cocos/time-survival/assets/scripts/audio/index';
import type { AudioService } from '../../../cocos/time-survival/assets/scripts/audio/index';
import { FakeBackend } from './helpers';

const SR = 16000;
const opened: AudioService[] = [];

afterEach(() => {
  for (const service of opened.splice(0)) service.dispose();
});

function makeService(seed = 5150): { service: AudioService; backend: FakeBackend } {
  const backend = new FakeBackend({ sampleRate: SR });
  const service = createAudioService({ createBackend: () => backend, seed });
  opened.push(service);
  return { service, backend };
}

function samePcm(a: Float32Array, b: Float32Array): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i += 1) if (a[i] !== b[i]) return false;
  return true;
}

function close(a: number, b: number, eps = 1e-6): boolean {
  return Math.abs(a - b) <= eps;
}

describe('screens, generative tracks and one-shot results', () => {
  it('keeps menu music across menu pages and honours explicit AMB_*, BGM_* and one-shot STG_* events', () => {
    const { service, backend } = makeService();
    service.showScreen('UI03');
    expect(backend.plays.length).toBe(0);
    expect(service.diagnostics.screen).toBe('UI03');
    service.unlock();
    let live = backend.livePlays();
    expect(live.length).toBe(2);
    const menuMusic = live.find((p) => !p.options.loop)!;
    const menuAmb = live.find((p) => p.options.loop)!;
    expect(menuMusic.options.bus).toBe('music');
    expect(menuMusic.options.loop).toBe(false);
    expect(menuMusic.options.gain).toBe(1);
    expect(menuAmb.options.bus).toBe('music');
    expect(menuAmb.options.loop).toBe(true);
    expect(menuAmb.options.gain).toBe(1);
    let d = service.getDiagnostics();
    expect(d.available).toBe(true);
    expect(d.screen).toBe('UI03');
    expect(d.music.bgm).toBe('MAIN');
    expect(d.music.ambience).toBe('MAIN');
    expect(d.music.phraseIndex).toBe(0);
    expect(d.music.phraseOffsetSec).toBe(0);
    expect(d.music.playing).toBe(true);
    expect(d.music.ambiencePlaying).toBe(true);
    expect(d.music.sting).toBeNull();
    // Music/ambience beds are outside the foreground voice pool; only cues and stings use it.
    expect(d.activeVoices).toBe(0);
    expect(d.activeByPriority).toEqual([0, 0, 0, 0, 0, 0]);

    // Moving between menu pages is not a zone change: nothing restarts.
    service.showScreen('UI10');
    d = service.getDiagnostics();
    expect(d.screen).toBe('UI10');
    expect(d.music.bgm).toBe('MAIN');
    expect(backend.plays.length).toBe(2);
    expect(menuMusic.stopped).toBe(false);
    expect(menuAmb.stopped).toBe(false);

    // AMB_* swaps only the ambience bed; the BGM phrase keeps playing.
    expect(service.emit({ key: 'AMB_M02' })).toBe(true);
    expect(menuAmb.stopped).toBe(true);
    expect(menuMusic.stopped).toBe(false);
    let ambM02 = backend.livePlays().find((p) => p.options.loop)!;
    expect(ambM02).toBeDefined();
    expect(ambM02.options.bus).toBe('music');
    expect(ambM02.pcm).not.toBe(menuAmb.pcm);
    d = service.getDiagnostics();
    expect(d.music.bgm).toBe('MAIN');
    expect(d.music.ambience).toBe('M02');
    expect(d.music.phraseIndex).toBe(0);
    expect(d.music.playing).toBe(true);
    expect(d.music.ambiencePlaying).toBe(true);
    const afterAmb = backend.plays.length;
    expect(service.emit({ key: 'AMB_M02' })).toBe(true);
    expect(backend.plays.length).toBe(afterAmb);
    expect(ambM02.stopped).toBe(false);

    // BGM_* swaps the track and its paired ambience as one unit; same key is idempotent.
    const beforeBgm = backend.plays.length;
    expect(service.emit({ key: 'BGM_M02' })).toBe(true);
    expect(backend.plays.length).toBe(beforeBgm + 2);
    expect(menuMusic.stopped).toBe(true);
    expect(ambM02.stopped).toBe(true);
    live = backend.livePlays();
    const m02Music = live.find((p) => !p.options.loop)!;
    const m02Amb = live.find((p) => p.options.loop)!;
    expect(m02Music.options.bus).toBe('music');
    expect(m02Amb.options.bus).toBe('music');
    expect(samePcm(m02Music.pcm, menuMusic.pcm)).toBe(false);
    expect(samePcm(m02Amb.pcm, menuAmb.pcm)).toBe(false);
    d = service.getDiagnostics();
    expect(d.music.bgm).toBe('M02');
    expect(d.music.ambience).toBe('M02');
    expect(d.music.playing).toBe(true);
    expect(d.music.ambiencePlaying).toBe(true);
    expect(service.emit({ key: 'BGM_M02' })).toBe(true);
    expect(backend.plays.length).toBe(beforeBgm + 2);
    expect(m02Music.stopped).toBe(false);
    expect(m02Amb.stopped).toBe(false);

    expect(service.emit({ key: 'BGM_MAIN' })).toBe(true);
    expect(m02Music.stopped).toBe(true);
    expect(m02Amb.stopped).toBe(true);
    live = backend.livePlays();
    expect(live.length).toBe(2);
    const restoredMusic = live.find((p) => !p.options.loop)!;
    const restoredAmb = live.find((p) => p.options.loop)!;
    expect(samePcm(restoredMusic.pcm, menuMusic.pcm)).toBe(true);
    d = service.getDiagnostics();
    expect(d.music.bgm).toBe('MAIN');
    expect(d.music.ambience).toBe('MAIN');
    expect(d.music.playing).toBe(true);
    expect(d.music.ambiencePlaying).toBe(true);

    // Outside UI17 a sting is a one-shot on the music bus, idempotent while ringing.
    const beforeSting = backend.plays.length;
    expect(service.emit({ key: 'STG_VICTORY' })).toBe(true);
    expect(backend.plays.length).toBe(beforeSting + 1);
    const victory = backend.plays[backend.plays.length - 1];
    expect(victory.options.bus).toBe('music');
    expect(victory.options.loop).toBe(false);
    expect(victory.options.gain).toBe(1);
    expect(victory.pcm.length).toBeGreaterThan(SR);
    d = service.getDiagnostics();
    expect(d.music.sting).toBe('STG_VICTORY');
    expect(d.music.bgm).toBe('MAIN');
    expect(d.music.playing).toBe(true);
    expect(restoredMusic.stopped).toBe(false);
    expect(service.emit({ key: 'STG_VICTORY' })).toBe(true);
    expect(backend.plays.length).toBe(beforeSting + 1);
    expect(service.diagnostics.music.sting).toBe('STG_VICTORY');
    // After natural completion the same sting can ring again (not on the result page).
    backend.advance(victory.pcm.length / SR + 0.01);
    service.tick();
    d = service.getDiagnostics();
    expect(victory.ended).toBe(true);
    expect(d.music.sting).toBeNull();
    expect(d.music.playing).toBe(true);
    expect(service.emit({ key: 'STG_VICTORY' })).toBe(true);
    expect(backend.plays.length).toBe(beforeSting + 2);
    const second = backend.plays[backend.plays.length - 1];
    expect(second.stopped).toBe(false);
    expect(service.getDiagnostics().music.sting).toBe('STG_VICTORY');
    expect(service.emit({ key: 'STG_DEFEAT' })).toBe(true);
    expect(second.stopped).toBe(true);
    expect(backend.plays.length).toBe(beforeSting + 3);
    const defeat = backend.plays[backend.plays.length - 1];
    expect(defeat.options.bus).toBe('music');
    expect(defeat.options.loop).toBe(false);
    expect(samePcm(defeat.pcm, second.pcm)).toBe(false);
    expect(service.getDiagnostics().music.sting).toBe('STG_DEFEAT');
    expect(backend.plays[beforeSting - 2].stopped).toBe(false); // BGM survives the sting
  });

  it('shares one round across run pages, reseeds map changes, and consumes the result sting exactly once', () => {
    const { service, backend } = makeService(8675309);
    service.showScreen('UI03');
    service.unlock();
    const opening = backend.livePlays();
    expect(opening.length).toBe(2);
    const menuMusic = opening.find((p) => !p.options.loop)!;
    const menuAmb = opening.find((p) => p.options.loop)!;

    // First entry from the menu needs an explicit map (or falls back to M01).
    service.showScreen('UI13', { mapId: 'M02' });
    expect(menuMusic.stopped).toBe(true);
    expect(menuAmb.stopped).toBe(true);
    let live = backend.livePlays();
    expect(live.length).toBe(2);
    const runMusic = live.find((p) => !p.options.loop)!;
    const runAmb = live.find((p) => p.options.loop)!;
    expect(runMusic.options.bus).toBe('music');
    expect(runAmb.options.bus).toBe('music');
    expect(samePcm(runMusic.pcm, menuMusic.pcm)).toBe(false);
    expect(samePcm(runAmb.pcm, menuAmb.pcm)).toBe(false);
    let d = service.getDiagnostics();
    expect(d.screen).toBe('UI13');
    expect(d.music.bgm).toBe('M02');
    expect(d.music.ambience).toBe('M02');
    expect(d.music.phraseIndex).toBe(0);
    expect(d.music.playing).toBe(true);
    expect(d.music.ambiencePlaying).toBe(true);
    expect(d.music.sting).toBeNull();
    const enteredOnce = backend.plays.length;

    // HUD, level-up, chest result and pause overlays remain the same round.
    for (const screen of ['UI14', 'UI15', 'UI16', 'UI14', 'UI13'] as const) {
      service.showScreen(screen);
      expect(service.diagnostics.screen).toBe(screen);
      expect(service.diagnostics.music.bgm).toBe('M02');
      expect(backend.plays.length).toBe(enteredOnce);
      expect(runMusic.stopped).toBe(false);
      expect(runAmb.stopped).toBe(false);
    }
    expect(service.diagnostics.music.phraseIndex).toBe(0);
    service.showScreen('UI14', { mapId: 'M02' });
    expect(backend.plays.length).toBe(enteredOnce);
    expect(runMusic.stopped).toBe(false);

    // An explicit different map starts a new round, even from a run page.
    service.showScreen('UI14', { mapId: 'M03' });
    expect(backend.plays.length).toBe(enteredOnce + 2);
    expect(runMusic.stopped).toBe(true);
    expect(runAmb.stopped).toBe(true);
    live = backend.livePlays();
    const m3aMusic = live.find((p) => !p.options.loop)!;
    const m3aAmb = live.find((p) => p.options.loop)!;
    d = service.getDiagnostics();
    expect(d.screen).toBe('UI14');
    expect(d.music.bgm).toBe('M03');
    expect(d.music.ambience).toBe('M03');
    expect(samePcm(m3aMusic.pcm, runMusic.pcm)).toBe(false);
    expect(samePcm(m3aAmb.pcm, runAmb.pcm)).toBe(false);

    // A detour to M01 and back to M03 produces a different round seed, not a replay.
    service.showScreen('UI15', { mapId: 'M01' });
    expect(m3aMusic.stopped).toBe(true);
    expect(m3aAmb.stopped).toBe(true);
    expect(service.diagnostics.music.bgm).toBe('M01');
    expect(service.diagnostics.music.ambience).toBe('M01');
    const liveM1 = backend.livePlays();
    expect(liveM1.length).toBe(2);
    service.showScreen('UI16', { mapId: 'M03' });
    live = backend.livePlays();
    const m3bMusic = live.find((p) => !p.options.loop)!;
    const m3bAmb = live.find((p) => p.options.loop)!;
    d = service.getDiagnostics();
    expect(d.screen).toBe('UI16');
    expect(d.music.bgm).toBe('M03');
    expect(d.music.ambience).toBe('M03');
    expect(samePcm(m3bMusic.pcm, m3aMusic.pcm)).toBe(false);
    // The same map bed re-derives from the new round seed instead of replaying cached PCM.
    expect(m3bAmb.pcm).not.toBe(m3aAmb.pcm);
    expect(samePcm(m3bAmb.pcm, m3aAmb.pcm)).toBe(false);

    // Entering the result page clears run loops/cues and plays one sting.
    expect(service.emit({ key: 'WPN_LOOP_START', sourceId: 'W05', instanceId: 'run-loop' })).toBe(true);
    expect(service.emit({ key: 'WPN_CAST', sourceId: 'W02' })).toBe(true);
    const beforeResult = backend.plays.length;
    const activeBeforeResult = backend.livePlays();
    expect(activeBeforeResult.length).toBe(4); // BGM + ambience + weapon loop + cast
    service.showScreen('UI17', { outcome: 'victory' });
    expect(backend.plays.length).toBe(beforeResult + 1);
    for (const p of activeBeforeResult) expect(p.stopped).toBe(true);
    const victorySting = backend.plays[backend.plays.length - 1];
    expect(victorySting.options.bus).toBe('music');
    expect(victorySting.options.loop).toBe(false);
    expect(victorySting.options.gain).toBe(1);
    d = service.getDiagnostics();
    expect(d.screen).toBe('UI17');
    expect(d.music.bgm).toBeNull();
    expect(d.music.ambience).toBeNull();
    expect(d.music.playing).toBe(false);
    expect(d.music.ambiencePlaying).toBe(false);
    expect(d.music.phraseIndex).toBe(0);
    expect(d.music.sting).toBe('STG_VICTORY');
    // Background music, ambience loops and result stings are outside the foreground voice pool.
    expect(d.activeVoices).toBe(0);
    expect(d.activeByPriority).toEqual([0, 0, 0, 0, 0, 0]);
    expect(d.loopCount).toBe(0);
    expect(backend.livePlays().length).toBe(1);
    backend.advance(0.5);
    service.tick();
    expect(victorySting.stopped).toBe(false);
    expect(service.diagnostics.music.sting).toBe('STG_VICTORY');

    // Re-showing UI17 or re-emitting a sting never replays it during this visit.
    service.showScreen('UI17', { outcome: 'defeat' });
    expect(backend.plays.length).toBe(beforeResult + 1);
    expect(service.diagnostics.music.sting).toBe('STG_VICTORY');
    expect(service.emit({ key: 'STG_VICTORY' })).toBe(true);
    expect(service.emit({ key: 'STG_DEFEAT' })).toBe(true);
    expect(backend.plays.length).toBe(beforeResult + 1);
    expect(service.diagnostics.music.sting).toBe('STG_VICTORY');
    expect(victorySting.stopped).toBe(false);

    // Even after the sting naturally ends, the result page stays quiet and consumed.
    backend.advance(victorySting.pcm.length / SR + 0.1);
    service.tick();
    d = service.getDiagnostics();
    expect(victorySting.ended).toBe(true);
    expect(d.music.sting).toBeNull();
    expect(d.music.bgm).toBeNull();
    expect(d.music.playing).toBe(false);
    expect(d.music.ambiencePlaying).toBe(false);
    expect(backend.livePlays().length).toBe(0);
    expect(backend.plays.length).toBe(beforeResult + 1);
    expect(service.emit({ key: 'STG_VICTORY' })).toBe(true);
    expect(service.emit({ key: 'STG_DEFEAT' })).toBe(true);
    service.showScreen('UI17');
    service.tick();
    expect(backend.plays.length).toBe(beforeResult + 1);
    expect(service.diagnostics.music.sting).toBeNull();
    expect(service.diagnostics.music.playing).toBe(false);

    // Returning to the menu re-arms the main bed; menu pages keep it alive.
    service.showScreen('UI06');
    expect(backend.plays.length).toBe(beforeResult + 3);
    live = backend.livePlays();
    expect(live.length).toBe(2);
    const backMenuMusic = live.find((p) => !p.options.loop)!;
    const backMenuAmb = live.find((p) => p.options.loop)!;
    d = service.getDiagnostics();
    expect(d.screen).toBe('UI06');
    expect(d.music.bgm).toBe('MAIN');
    expect(d.music.ambience).toBe('MAIN');
    expect(d.music.playing).toBe(true);
    expect(d.music.ambiencePlaying).toBe(true);
    expect(d.music.phraseIndex).toBe(0);
    expect(d.music.sting).toBeNull();
    expect(samePcm(backMenuMusic.pcm, menuMusic.pcm)).toBe(true);
    expect(samePcm(backMenuAmb.pcm, menuAmb.pcm)).toBe(true);
    service.showScreen('UI10');
    expect(backend.plays.length).toBe(beforeResult + 3);
    expect(backMenuMusic.stopped).toBe(false);

    // Re-entering a run from the menu without a map uses the last map and a fresh round seed.
    service.showScreen('UI13');
    expect(backend.plays.length).toBe(beforeResult + 5);
    expect(backMenuMusic.stopped).toBe(true);
    expect(backMenuAmb.stopped).toBe(true);
    live = backend.livePlays();
    const m3cMusic = live.find((p) => !p.options.loop)!;
    d = service.getDiagnostics();
    expect(d.screen).toBe('UI13');
    expect(d.music.bgm).toBe('M03');
    expect(d.music.ambience).toBe('M03');
    expect(samePcm(m3cMusic.pcm, m3aMusic.pcm)).toBe(false);
    expect(samePcm(m3cMusic.pcm, m3bMusic.pcm)).toBe(false);
  });

  it('routes UI17 defeat outcome to STG_DEFEAT and never resurrects a cleared run', () => {
    const { service, backend } = makeService(42);
    service.showScreen('UI15');
    service.unlock();
    let d = service.getDiagnostics();
    expect(d.screen).toBe('UI15');
    expect(d.music.bgm).toBe('M01');
    expect(d.music.ambience).toBe('M01');
    expect(service.emit({ key: 'WPN_LOOP_START', sourceId: 'W05', instanceId: 'last-loop' })).toBe(true);
    const runHandles = backend.livePlays();
    expect(runHandles.length).toBe(3);
    const before = backend.plays.length;
    service.showScreen('UI17', { outcome: 'defeat' });
    expect(backend.plays.length).toBe(before + 1);
    for (const p of runHandles) expect(p.stopped).toBe(true);
    const sting = backend.plays[backend.plays.length - 1];
    expect(sting.options.bus).toBe('music');
    expect(sting.options.loop).toBe(false);
    d = service.getDiagnostics();
    expect(d.screen).toBe('UI17');
    expect(d.music.sting).toBe('STG_DEFEAT');
    expect(d.music.bgm).toBeNull();
    expect(d.music.ambience).toBeNull();
    expect(d.music.playing).toBe(false);
    expect(d.music.ambiencePlaying).toBe(false);
    expect(d.loopCount).toBe(0);
    expect(d.retainedLoopCount).toBe(0);
    expect(backend.livePlays().length).toBe(1);
    // resetRound only clears an active run; result state (and its one-shot) is untouched.
    service.resetRound();
    expect(service.diagnostics.screen).toBe('UI17');
    expect(service.diagnostics.music.sting).toBe('STG_DEFEAT');
    expect(backend.plays.length).toBe(before + 1);
    expect(sting.stopped).toBe(false);
    // The result sting does not auto-repeat after finishing.
    backend.advance(sting.pcm.length / SR + 0.05);
    service.tick();
    expect(service.diagnostics.music.sting).toBeNull();
    expect(backend.plays.length).toBe(before + 1);
    // Toggling SFX does not affect the ringing result sting on the music bus.
    service.setSfxEnabled(false);
    expect(sting.stopped).toBe(false);
    expect(backend.busGains.music).toBe(1);
    expect(backend.busGains.sfx).toBe(0);
    expect(backend.busGains.ui).toBe(0);
  });

  it('resetSession restores defaults, clears voices and restarts music phrase 0 for the current page', () => {
    const { service, backend } = makeService(777);
    service.showScreen('UI13', { mapId: 'M02' });
    service.unlock();
    let d = service.getDiagnostics();
    expect(d.music.bgm).toBe('M02');
    expect(d.music.ambience).toBe('M02');
    expect(d.music.playing).toBe(true);
    expect(d.music.ambiencePlaying).toBe(true);
    const run1 = backend.livePlays();
    expect(run1.length).toBe(2);
    const run1Music = run1.find((p) => !p.options.loop)!;
    expect(service.emit({ key: 'WPN_LOOP_START', sourceId: 'W05', instanceId: 'session-loop' })).toBe(true);
    expect(service.emit({ key: 'WPN_CAST', sourceId: 'W02' })).toBe(true);
    backend.advance(1.3);
    service.tick();
    expect(close(service.diagnostics.music.phraseOffsetSec, 1.3)).toBe(true);
    const beforeReset = backend.plays.length;
    const activeBefore = backend.livePlays();
    // BGM + ambience + weapon loop remain; the short cast cue ended naturally during the advance.
    expect(activeBefore.length).toBe(3);
    expect(backend.plays.slice(-4).some((p) => p.ended && !p.stopped)).toBe(true);
    service.setSfxEnabled(false);
    service.pause();
    backend.advance(2);
    service.tick();
    service.resetSession();
    for (const p of activeBefore) expect(p.stopped || p.ended).toBe(true);
    expect(backend.plays.length).toBe(beforeReset + 2); // fresh BGM phrase 0 + ambience bed
    d = service.getDiagnostics();
    expect(d.screen).toBe('UI13');
    expect(d.paused).toBe(false);
    expect(d.musicEnabled).toBe(true);
    expect(d.sfxEnabled).toBe(true);
    expect(d.duckDepth).toBe(0);
    expect(d.loopCount).toBe(0);
    expect(d.retainedLoopCount).toBe(0);
    expect(d.music.bgm).toBe('M02');
    expect(d.music.ambience).toBe('M02');
    expect(d.music.phraseIndex).toBe(0);
    expect(close(d.music.phraseOffsetSec, 0)).toBe(true);
    expect(d.music.playing).toBe(true);
    expect(d.music.ambiencePlaying).toBe(true);
    const liveAfter = backend.livePlays();
    expect(liveAfter.length).toBe(2);
    const run2Music = liveAfter.find((p) => !p.options.loop)!;
    const run2Amb = liveAfter.find((p) => p.options.loop)!;
    expect(run2Music.pcm).not.toBe(run1Music.pcm);
    // A reset session re-derives the first round for this map, so the score restarts identically.
    expect(samePcm(run2Music.pcm, run1Music.pcm)).toBe(true);
    expect(samePcm(run2Amb.pcm, run1.find((p) => p.options.loop)!.pcm)).toBe(true);
    expect(backend.busGains).toEqual({ sfx: 1, ui: 1, music: 1 });
    // The session reset dropped the paused/sfx-disabled suppression and old loop.
    expect(service.emit({ key: 'UI_TAP' })).toBe(true);
    expect(backend.plays[backend.plays.length - 1].options.bus).toBe('ui');
    expect(service.emit({ key: 'WPN_LOOP_STOP', sourceId: 'W05', instanceId: 'session-loop' })).toBe(true);
    expect(service.diagnostics.loopCount).toBe(0);

    // resetSession can select disabled buses; music still advances silently and can be unmuted.
    const beforeQuiet = backend.plays.length;
    service.resetSession({ musicEnabled: false, sfxEnabled: false });
    expect(backend.plays.length).toBe(beforeQuiet + 2);
    d = service.getDiagnostics();
    expect(d.musicEnabled).toBe(false);
    expect(d.sfxEnabled).toBe(false);
    expect(d.music.bgm).toBe('M02');
    expect(d.music.playing).toBe(true);
    expect(backend.busGains.music).toBe(0);
    expect(backend.busGains.sfx).toBe(0);
    expect(backend.busGains.ui).toBe(0);
    expect(service.emit({ key: 'PLAYER_HURT' })).toBe(false);
    service.setMusicEnabled(true);
    expect(backend.busGains.music).toBe(1);
    expect(service.diagnostics.music.playing).toBe(true);
    expect(service.emit({ key: 'WPN_LOOP_START', sourceId: 'W05', instanceId: 'still-disabled' })).toBe(false);
    expect(service.diagnostics.dropped['suppressed-sfx-disabled']).toBeGreaterThanOrEqual(2);
    service.setSfxEnabled(true);
    expect(backend.busGains).toEqual({ sfx: 1, ui: 1, music: 1 });
    expect(backend.livePlays().length).toBe(2); // re-enabling never replays the dropped loop

    // Leaving the run and resetting again on the menu restarts the MAIN song from phrase 0.
    service.showScreen('UI03');
    d = service.getDiagnostics();
    expect(d.music.bgm).toBe('MAIN');
    expect(d.music.ambience).toBe('MAIN');
    const countMenu = backend.plays.length;
    const menuLive = backend.livePlays();
    expect(menuLive.length).toBe(2);
    expect(service.emit({ key: 'WPN_LOOP_START', sourceId: 'W05', instanceId: 'menu-loop' })).toBe(true);
    expect(service.emit({ key: 'UI_TAP' })).toBe(true);
    backend.advance(0.9);
    service.tick();
    const activeMenu = backend.livePlays();
    // BGM + ambience + weapon loop survive; the short UI_TAP cue finished naturally during the advance.
    expect(activeMenu.length).toBe(3);
    expect(service.diagnostics.music.phraseOffsetSec).toBeGreaterThan(0.8);
    service.resetSession();
    for (const p of activeMenu) expect(p.stopped).toBe(true);
    expect(backend.plays.length).toBe(countMenu + 4); // loop + tap + two restarted beds
    d = service.getDiagnostics();
    expect(d.screen).toBe('UI03');
    expect(d.music.bgm).toBe('MAIN');
    expect(d.music.phraseIndex).toBe(0);
    expect(close(d.music.phraseOffsetSec, 0)).toBe(true);
    expect(d.music.playing).toBe(true);
    expect(d.music.ambiencePlaying).toBe(true);
    expect(d.loopCount).toBe(0);
    expect(backend.livePlays().length).toBe(2);
    // resetRound is a no-op on the menu.
    service.resetRound();
    expect(service.diagnostics.screen).toBe('UI03');
    expect(service.diagnostics.music.playing).toBe(true);
    expect(backend.livePlays().length).toBe(2);
    // The next run starts from the reset round counter: first round of M02 again.
    service.showScreen('UI13');
    expect(service.diagnostics.music.bgm).toBe('M02');
    expect(service.diagnostics.music.ambience).toBe('M02');
    const nextRoundMusic = backend.livePlays().find((p) => !p.options.loop)!;
    expect(samePcm(nextRoundMusic.pcm, run1Music.pcm)).toBe(true);
  });

  it('clears an active run to an idle screen on resetRound and then stays idempotent', () => {
    const { service, backend } = makeService(99);
    service.showScreen('UI13', { mapId: 'M03' });
    service.unlock();
    expect(service.emit({ key: 'WPN_LOOP_START', sourceId: 'W05', instanceId: 'clear-me' })).toBe(true);
    const live = backend.livePlays();
    expect(live.length).toBe(3);
    const n = backend.plays.length;
    service.resetRound();
    for (const p of live) expect(p.stopped).toBe(true);
    let d = service.getDiagnostics();
    expect(d.screen).toBeNull();
    expect(d.music.bgm).toBeNull();
    expect(d.music.ambience).toBeNull();
    expect(d.music.playing).toBe(false);
    expect(d.music.ambiencePlaying).toBe(false);
    expect(d.music.phraseIndex).toBe(0);
    expect(d.activeVoices).toBe(0);
    expect(d.loopCount).toBe(0);
    expect(d.retainedLoopCount).toBe(0);
    expect(backend.livePlays().length).toBe(0);
    expect(backend.plays.length).toBe(n);
    service.resetRound();
    backend.advance(3);
    service.tick();
    expect(backend.plays.length).toBe(n);
    expect(service.diagnostics.screen).toBeNull();
    expect(service.emit({ key: 'WPN_LOOP_STOP', sourceId: 'W05', instanceId: 'clear-me' })).toBe(true);
    expect(service.emit({ key: 'WPN_CAST', sourceId: 'W01' })).toBe(true); // audio still usable as a desktop
    expect(backend.plays.length).toBe(n + 1);
    expect(backend.plays[backend.plays.length - 1].options.bus).toBe('sfx');
    // A fresh run after resetRound starts M03 from the last map with a new round seed.
    service.showScreen('UI13');
    d = service.getDiagnostics();
    expect(d.screen).toBe('UI13');
    expect(d.music.bgm).toBe('M03');
    expect(d.music.ambience).toBe('M03');
    expect(d.music.playing).toBe(true);
    expect(d.music.ambiencePlaying).toBe(true);
    // A fresh run only has background music/ambience; they are not foreground voice-pool entries.
    expect(d.activeVoices).toBe(0);
    expect(backend.livePlays().length).toBe(2);
  });
});
