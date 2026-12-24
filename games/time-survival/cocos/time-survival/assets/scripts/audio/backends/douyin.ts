/** Douyin adapter: thin capability wrapper over the shared WebAudio-shape backend. */

import type { AudioBackend } from '../backend';
import { createWebAudioBackend, type AudioContextLike, type WebAudioBackendOptions } from './web';

export const DOUYIN_SUPPORTED_SAMPLE_RATES = [22050, 44100] as const;

export function createDouyinAudioBackend(context: AudioContextLike, options: WebAudioBackendOptions = {}): AudioBackend {
  return createWebAudioBackend(context, {
    ...options,
    name: 'douyin',
    supportedSampleRates: options.supportedSampleRates ?? DOUYIN_SUPPORTED_SAMPLE_RATES,
  });
}
