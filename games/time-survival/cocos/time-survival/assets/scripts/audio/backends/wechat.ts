/** WeChat adapter: thin capability wrapper over the shared WebAudio-shape backend. */

import type { AudioBackend } from '../backend';
import { createWebAudioBackend, type AudioContextLike, type WebAudioBackendOptions } from './web';

export const WECHAT_SUPPORTED_SAMPLE_RATES = [44100, 48000] as const;

export function createWechatAudioBackend(context: AudioContextLike, options: WebAudioBackendOptions = {}): AudioBackend {
  return createWebAudioBackend(context, {
    ...options,
    name: 'wechat',
    supportedSampleRates: options.supportedSampleRates ?? WECHAT_SUPPORTED_SAMPLE_RATES,
  });
}
