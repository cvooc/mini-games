import { describe, expect, it } from 'vitest';
import { MUSIC_TRACK_IDS, isMusicTrackId, renderMusicPhrase, renderSting } from '../../../cocos/time-survival/assets/scripts/audio/music';
import { AMBIENCE_BED_IDS, isAmbienceBedId, renderAmbienceLoop } from '../../../cocos/time-survival/assets/scripts/audio/ambience';
import { RENDER_BYTE_LIMIT } from '../../../cocos/time-survival/assets/scripts/audio/limits';
import { peakAbs, rms } from '../../../cocos/time-survival/assets/scripts/audio/dsp/pcm';

function fingerprint(pcm: Float32Array): string {
  let h1 = 2166136261;
  let h2 = 5381;
  for (let i = 0; i < pcm.length; i += 7) {
    const v = Math.round(pcm[i] * 100000) | 0;
    h1 = Math.imul(h1 ^ v, 16777619);
    h2 = (Math.imul(h2, 33) + v) | 0;
  }
  return h1 + ':' + h2;
}

describe('generative music', () => {
  it('renders all four session/map tracks with bounded, finalized, varied phrases', () => {
    expect([...MUSIC_TRACK_IDS]).toEqual(['MAIN', 'M01', 'M02', 'M03']);
    expect(isMusicTrackId('M01')).toBe(true);
    expect(isMusicTrackId('M99')).toBe(false);
    const hashes = new Set<string>();
    const bpms = new Set<number>();
    for (const trackId of MUSIC_TRACK_IDS) {
      const fingerprints: string[] = [];
      for (let phraseIndex = 0; phraseIndex < 8; phraseIndex += 1) {
        const phrase = renderMusicPhrase({ trackId, sampleRate: 44100, seed: 20261223, phraseIndex });
        expect(phrase.trackId).toBe(trackId);
        expect(phrase.phraseIndex).toBe(phraseIndex);
        expect(phrase.pcm.length).toBe(Math.max(1, Math.floor(phrase.durationSec * 44100)));
        expect(phrase.pcm.byteLength).toBeLessThanOrEqual(RENDER_BYTE_LIMIT);
        expect(phrase.bpm).toBeGreaterThan(45);
        expect(phrase.bpm).toBeLessThan(110);
        expect(phrase.bars).toBeGreaterThanOrEqual(1);
        expect(phrase.beats).toBeGreaterThanOrEqual(3);
        expect(peakAbs([phrase.pcm])).toBeLessThanOrEqual(0.95 + 1e-6);
        expect(peakAbs([phrase.pcm]), trackId + '#' + phraseIndex + ' peak').toBeGreaterThan(0.08);
        expect(rms([phrase.pcm]), trackId + '#' + phraseIndex + ' rms').toBeGreaterThan(0.008);
        expect(phrase.pcm[0]).toBe(0);
        expect(phrase.pcm[phrase.pcm.length - 1]).toBe(0);
        for (let i = 0; i < phrase.pcm.length; i += 997) expect(Number.isFinite(phrase.pcm[i])).toBe(true);
        fingerprints.push(fingerprint(phrase.pcm));
        hashes.add(trackId + ':' + fingerprints[phraseIndex]);
        bpms.add(phrase.bpm);
      }
      // variation at least every 4 bars: all 8 phrases distinct, including the second A/B cycle
      expect(new Set(fingerprints).size, trackId).toBe(8);
      expect(fingerprints[0]).not.toBe(fingerprints[4]);
      expect(fingerprints[1]).not.toBe(fingerprints[5]);
      const again = renderMusicPhrase({ trackId, sampleRate: 44100, seed: 20261223, phraseIndex: 5 });
      expect(fingerprint(again.pcm)).toBe(fingerprints[5]);
      const otherSeed = renderMusicPhrase({ trackId, sampleRate: 44100, seed: 77, phraseIndex: 5 });
      expect(fingerprint(otherSeed.pcm)).not.toBe(fingerprints[5]);
    }
    expect(hashes.size).toBe(MUSIC_TRACK_IDS.length * 8);
    expect(bpms.size).toBe(MUSIC_TRACK_IDS.length);
  });

  it('keeps rendered phrases inside the 2 MiB unit cap at every supported sample rate', () => {
    for (const sampleRate of [22050, 44100, 48000, 96000]) {
      for (const trackId of MUSIC_TRACK_IDS) {
        const phrase = renderMusicPhrase({ trackId, sampleRate, seed: 5, phraseIndex: 2 });
        expect(phrase.pcm.byteLength, trackId + '@' + sampleRate).toBeLessThanOrEqual(RENDER_BYTE_LIMIT);
        expect(phrase.pcm.length).toBeGreaterThanOrEqual(Math.floor(0.25 * sampleRate));
        expect(peakAbs([phrase.pcm])).toBeLessThanOrEqual(0.95 + 1e-6);
        expect(rms([phrase.pcm]), trackId + '@' + sampleRate + ' rms').toBeGreaterThan(0.004);
      }
    }
  });

  it('rejects invalid music inputs', () => {
    expect(() => renderMusicPhrase({ trackId: 'NOPE' as never, sampleRate: 48000, seed: 1, phraseIndex: 0 })).toThrow(RangeError);
    expect(() => renderMusicPhrase({ trackId: 'MAIN', sampleRate: 100, seed: 1, phraseIndex: 0 })).toThrow(RangeError);
    expect(() => renderMusicPhrase({ trackId: 'MAIN', sampleRate: 48000, seed: 1, phraseIndex: -1 })).toThrow(RangeError);
    expect(() => renderMusicPhrase({ trackId: 'MAIN', sampleRate: 48000, seed: Number.NaN, phraseIndex: 0 })).toThrow(RangeError);
  });

  it('renders distinct deterministically synthesized victory/defeat stings', () => {
    const victory = renderSting('STG_VICTORY', { sampleRate: 48000, seed: 12 });
    const victory2 = renderSting('STG_VICTORY', { sampleRate: 48000, seed: 12 });
    const defeat = renderSting('STG_DEFEAT', { sampleRate: 48000, seed: 12 });
    expect(victory.key).toBe('STG_VICTORY');
    expect(defeat.key).toBe('STG_DEFEAT');
    expect(victory.pcm).toEqual(victory2.pcm);
    expect(fingerprint(victory.pcm)).not.toBe(fingerprint(defeat.pcm));
    for (const sting of [victory, defeat]) {
      expect(sting.durationSec).toBeGreaterThan(1.5);
      expect(sting.durationSec).toBeLessThan(5);
      expect(sting.pcm.byteLength).toBeLessThanOrEqual(RENDER_BYTE_LIMIT);
      expect(peakAbs([sting.pcm])).toBeLessThanOrEqual(0.95 + 1e-6);
      expect(peakAbs([sting.pcm])).toBeGreaterThan(0.1);
      expect(rms([sting.pcm])).toBeGreaterThan(0.01);
      expect(sting.pcm[0]).toBe(0);
      expect(sting.pcm[sting.pcm.length - 1]).toBe(0);
    }
    expect(victory.durationSec).not.toBeCloseTo(defeat.durationSec, 2);
  });
});

describe('procedural ambience beds', () => {
  it('renders 4 distinct layered loop beds with nominal length and seam fades', () => {
    expect([...AMBIENCE_BED_IDS]).toEqual(['MAIN', 'M01', 'M02', 'M03']);
    expect(isAmbienceBedId('M03')).toBe(true);
    expect(isAmbienceBedId('M1')).toBe(false);
    const fingerprints = new Set<string>();
    const layerLists = new Set<string>();
    for (const bedId of AMBIENCE_BED_IDS) {
      const loop = renderAmbienceLoop(bedId, 48000, 31415);
      expect(loop.bedId).toBe(bedId);
      expect(loop.loop).toBe(true);
      expect(loop.sampleRate).toBe(48000);
      expect(loop.layers.length).toBeGreaterThanOrEqual(2);
      expect(loop.layers.length).toBeLessThanOrEqual(4);
      expect(new Set(loop.layers).size).toBe(loop.layers.length);
      expect(loop.pcm.length).toBe(Math.floor(loop.durationSec * 48000));
      expect(loop.pcm.byteLength).toBeLessThanOrEqual(RENDER_BYTE_LIMIT);
      expect(loop.durationSec).toBeGreaterThan(0.5);
      expect(loop.durationSec).toBeLessThanOrEqual(5);
      expect(peakAbs([loop.pcm])).toBeLessThanOrEqual(0.9 + 1e-6);
      expect(peakAbs([loop.pcm])).toBeGreaterThan(0.08);
      expect(rms([loop.pcm])).toBeGreaterThan(0.01);
      expect(loop.pcm[0]).toBe(0);
      expect(loop.pcm[loop.pcm.length - 1]).toBe(0);
      // steady base layer remains active near the end (fade-out is only ~14ms, not the whole bed)
      const tailRms = rms([loop.pcm.subarray(loop.pcm.length - 9600, loop.pcm.length - 960)]);
      expect(tailRms, bedId).toBeGreaterThan(0.004);
      const again = renderAmbienceLoop(bedId, 48000, 31415);
      expect(again.pcm).toEqual(loop.pcm);
      const other = renderAmbienceLoop(bedId, 48000, 27182);
      expect(fingerprint(other.pcm)).not.toBe(fingerprint(loop.pcm));
      fingerprints.add(fingerprint(loop.pcm));
      layerLists.add(loop.layers.join('|'));
    }
    expect(fingerprints.size).toBe(4);
    expect(layerLists.size).toBe(4);
  });

  it('keeps ambience loops within the unit budget at 44.1 kHz and 22.05 kHz', () => {
    for (const sampleRate of [22050, 44100]) {
      for (const bedId of AMBIENCE_BED_IDS) {
        const loop = renderAmbienceLoop(bedId, sampleRate, 8);
        expect(loop.pcm.byteLength).toBeLessThanOrEqual(RENDER_BYTE_LIMIT);
        expect(loop.durationSec).toBeGreaterThan(1);
        expect(peakAbs([loop.pcm])).toBeLessThanOrEqual(0.9 + 1e-6);
        expect(rms([loop.pcm])).toBeGreaterThan(0.008);
      }
    }
    expect(() => renderAmbienceLoop('X01' as never, 48000, 1)).toThrow(RangeError);
    expect(() => renderAmbienceLoop('MAIN', 100, 1)).toThrow(RangeError);
  });
});
