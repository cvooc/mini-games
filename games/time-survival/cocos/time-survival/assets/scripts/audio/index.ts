/**
 * Procedural audio subsystem for time-survival (doc 19, DEC-22).
 *
 * Zero audio files: all SFX, UI cues, BGM, stings and ambience are synthesized at
 * runtime as PCM by deterministic TypeScript DSP and played through an explicit,
 * injectable AudioBackend port. No DOM globals are read inside the engine.
 *
 * Typical Cocos/app integration:
 *   import { createAudioService, createWebAudioBackend } from '../audio/index';
 *   const audio = createAudioService({
 *     createBackend: () => createWebAudioBackend(platformContext), // context owned by the platform layer
 *   });
 *   audio.resetSession({ musicEnabled, sfxEnabled });
 *   audio.showScreen('UI01');        // every page change; routes zone music/ambience
 *   audio.unlock();                  // first user gesture; lazy backend + context.resume()
 *   audio.emit({ key: 'UI_TAP' });   // or audio.emitMany(events) per frame
 *   audio.tick();                    // every frame: phrase scheduling, voice prune, duck ramp
 *   audio.pause(); audio.resume();   // pause overlay (music/ambience continue)
 *   audio.suspend(); audio.restore();// app hide/show (voices stop; phrase resumes at offset)
 *   audio.setMusicEnabled(on); audio.setSfxEnabled(on);
 *   audio.getDiagnostics();          // availability/reason, active/dropped counters, music state
 *
 * The app-facing wrapper can statically import this barrel; it is a single ES
 * module and uses no dynamic import/chunk URL.
 */

export { createAudioService } from './engine';
export type { AudioService, AudioDiagnostics, AudioServiceOptions, ResetSessionOptions } from './engine';

export { createWebAudioBackend } from './backends/web';
export type { WebAudioBackendOptions, AudioContextLike, AudioBufferLike, AudioBufferSourceLike, GainNodeLike } from './backends/web';
export { createWechatAudioBackend, WECHAT_SUPPORTED_SAMPLE_RATES } from './backends/wechat';
export { createDouyinAudioBackend, DOUYIN_SUPPORTED_SAMPLE_RATES } from './backends/douyin';
export type { AudioBackend, AudioBackendCapabilities, AudioBus, PlayOptions, VoiceHandle } from './backend';
export { AUDIO_BUSES } from './backend';

export * from './contract';
export { AUDIO_LIMITS, RENDER_BYTE_LIMIT, CACHE_BYTE_LIMIT } from './limits';
export type { AudioLimits, AudioLimitsOverrides } from './limits';
export { PcmCache } from './cache';
export type { PcmCacheStats } from './cache';
export {
  MUSIC_TRACK_IDS, renderMusicPhrase, renderSting,
} from './music';
export type { MusicTrackId, StingId, MusicPhrase, MusicPhraseOptions, StingOptions, StingResult } from './music';
export { AMBIENCE_BED_IDS, renderAmbienceLoop } from './ambience';
export type { AmbienceBedId, AmbienceLoop } from './ambience';
export type { MusicEventKey, BgmEventKey, AmbienceEventKey, StingEventKey } from './contract';
