import { describe, expect, it } from 'vitest';
import { createAudioService, createWebAudioBackend } from '../../../cocos/time-survival/assets/scripts/audio/index';
import { FakeBackend } from './helpers';

describe('audio smoke', () => {
  it('unlocks lazily, plays UI cues and completes', () => {
    const fake = new FakeBackend();
    let created = 0;
    const audio = createAudioService({ createBackend: () => { created += 1; return fake as any; }, seed: 7 });
    expect(created).toBe(0);
    expect(audio.diagnostics.available).toBe(false);
    audio.showScreen('UI02');
    audio.unlock();
    expect(created).toBe(1);
    expect(audio.diagnostics.available).toBe(true);
    expect(audio.emit({ key: 'UI_TAP' })).toBe(true);
    expect(fake.plays.some((p) => p.options.bus === 'ui')).toBe(true);
    fake.advance(2);
    audio.tick();
    expect(audio.getDiagnostics().unlocked).toBe(true);
    audio.dispose();
    expect(audio.diagnostics.disposed).toBe(true);
    expect(typeof createWebAudioBackend).toBe('function');
  });
});
