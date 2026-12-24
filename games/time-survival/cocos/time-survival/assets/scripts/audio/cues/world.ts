/**
 * Feedback, pickup, chest, world-object and player cue recipes.
 * Data tables keyed by stable ids (items, chests, map objects) provide the per-content
 * timbre parameters; builders below are parameter driven, never generic fallbacks.
 */

import type { ChestId, ItemId, MapObjectId } from '../contract';
import type { LayerSpec, NoiseColor, WaveShape } from '../dsp/synth';
import {
  boom, breath, chime, delayed, grain, hum, layers, pluck, pulse, ring, strike, sweep, voice, whoosh, zip,
} from '../recipes/families';
import { cue, type ResolvedCue } from '../recipes';

// ---------------------------------------------------------------------------
// Player, pickups, items
// ---------------------------------------------------------------------------

export const PLAYER_KEYS = ['PLAYER_HURT', 'PLAYER_REVIVE'] as const;
export const PICKUP_KEYS = ['PICKUP_XP', 'PICKUP_GOLD', 'PICKUP_ITEM'] as const;

export function resolvePlayerCue(key: 'PLAYER_HURT' | 'PLAYER_REVIVE'): ResolvedCue {
  if (key === 'PLAYER_HURT') {
    return cue('player.hurt', voice(230, layers(
      boom({ durMs: 220, startHz: 130, endHz: 54, bodyAmp: 0.7, noiseAmp: 0.4, filterHz: 480, decayMs: 80, releaseMs: 90, clickAmp: 0.1 }),
      strike({ durMs: 170, freqHz: 164, wave: 'soft', bodyAmp: 0.35, noiseAmp: 0.45, noiseColor: 'brown', filterHz: 340, decayMs: 34, releaseMs: 80 }),
      breath({ durMs: 200, filterHz: 420, filterEndHz: 220, color: 'pink', amp: 0.3, attackMs: 6, releaseMs: 110 }),
    ), { gain: -4 }) );
  }
  return cue('player.revive', voice(820, layers(
    sweep({ durMs: 720, freqHz: 196, endHz: 392, wave: 'soft', harmonics: 4, amp: 0.45, attackMs: 160, releaseMs: 240, vibratoHz: 4.4, vibratoCents: 16 }),
    hum({ durMs: 760, freqHz: 261.6, wave: 'flute', harmonics: 3, amp: 0.26, attackMs: 220, releaseMs: 260 }),
    delayed(chime({ durMs: 380, freqHz: 523.25, wave: 'sine', harmonics: 3, amp: 0.34 }), 140),
    delayed(chime({ durMs: 380, freqHz: 659.25, wave: 'sine', harmonics: 3, amp: 0.3 }), 270),
    delayed(chime({ durMs: 420, freqHz: 783.99, wave: 'sine', harmonics: 3, amp: 0.3 }), 400),
    breath({ durMs: 700, filterHz: 600, filterEndHz: 1800, color: 'pink', filterMode: 'bandpass', amp: 0.22, attackMs: 180, releaseMs: 240 }),
  ), { gain: -4, reverb: 0.16 }));
}

export function resolvePickupCue(key: 'PICKUP_XP' | 'PICKUP_GOLD'): ResolvedCue {
  if (key === 'PICKUP_XP') {
    return cue('pickup.xp', voice(80, layers(
      chime({ durMs: 75, freqHz: 1760, wave: 'sine', harmonics: 2, amp: 0.55, attackMs: 1.5, releaseMs: 30 }),
      delayed(chime({ durMs: 70, freqHz: 2637, wave: 'sine', harmonics: 2, amp: 0.4 }), 10),
    ), { gain: -10 }));
  }
  return cue('pickup.gold', voice(140, layers(
    chime({ durMs: 110, freqHz: 2093, wave: 'sine', harmonics: 3, amp: 0.46 }),
    delayed(chime({ durMs: 120, freqHz: 2637, wave: 'sine', harmonics: 3, amp: 0.42 }), 28),
    delayed(ring({ durMs: 130, freqHz: 3136, wave: 'metal', amp: 0.22 }), 52),
  ), { gain: -8, reverb: 0.06 }));
}

export interface ItemTone { hz: number; ratio: number; wave: 'sine' | 'soft' | 'flute'; shards: number; air: number; }
export const ITEM_TONES: Record<ItemId, ItemTone> = {
  ITEM01: { hz: 880, ratio: 1.5, wave: 'sine', shards: 2, air: 0.12 },
  ITEM02: { hz: 1046.5, ratio: 1.335, wave: 'soft', shards: 3, air: 0.14 },
  ITEM03: { hz: 698.5, ratio: 1.498, wave: 'flute', shards: 2, air: 0.2 },
  ITEM04: { hz: 783.99, ratio: 1.26, wave: 'soft', shards: 3, air: 0.1 },
  ITEM05: { hz: 1174.7, ratio: 1.5, wave: 'sine', shards: 4, air: 0.16 },
};

export function resolveItemCue(itemId: ItemId): ResolvedCue | null {
  const t = ITEM_TONES[itemId];
  if (!t) return null;
  const parts: LayerSpec[][] = [];
  for (let i = 0; i < t.shards; i++) {
    const hz = t.hz * Math.pow(t.ratio, i * 0.5);
    parts.push([delayed(chime({ durMs: 240 - i * 16, freqHz: hz, wave: t.wave, harmonics: 3, amp: 0.42 - i * 0.05, pan: t.shards > 2 ? (i % 2 === 0 ? -0.2 : 0.2) : 0 }), i * 46)]);
  }
  return cue(`item.${itemId}`, voice(220 + t.shards * 46, layers(
    ...parts,
    delayed(sweep({ durMs: 110, freqHz: t.hz * 0.75, endHz: t.hz, wave: t.wave, harmonics: 3, amp: 0.24, attackMs: 8, releaseMs: 50 }), 0),
    delayed(grain({ durMs: 320, grainHz: 20, grainMs: 6, color: 'white', filterMode: 'bandpass', filterHz: 3400, amp: t.air, attackMs: 30, releaseMs: 100 }), 20),
  ), { gain: -6, reverb: 0.12 }));
}

// ---------------------------------------------------------------------------
// Chests
// ---------------------------------------------------------------------------

export const CHEST_KEYS = ['CHEST_SPAWN', 'CHEST_OPEN', 'CHEST_EVOLVE'] as const;

export function resolveChestCue(key: 'CHEST_SPAWN' | 'CHEST_OPEN' | 'CHEST_EVOLVE', chestId: ChestId = 'CHEST01'): ResolvedCue | null {
  if (!['CHEST01', 'CHEST02'].includes(chestId)) return null;
  const rich = chestId === 'CHEST02';
  const p = rich ? 1.122 : 1;
  if (key === 'CHEST_SPAWN') {
    return cue('chest.spawn', voice(rich ? 780 : 580, layers(
      zip({ durMs: 180, startHz: 420 * p, endHz: 300 * p, wave: 'triangle', amp: 0.28, airAmp: 0.35, filterMode: 'bandpass', resonance: 1.4 }),
      delayed(boom({ durMs: 260, startHz: 120, endHz: 60, bodyAmp: 0.5, noiseAmp: 0.25, filterHz: 700, decayMs: 90, releaseMs: 90, clickAmp: 0.12 }), 100),
      delayed(chime({ durMs: 300, freqHz: 1174.7 * p, wave: 'sine', harmonics: 3, amp: 0.36, pan: -0.25 }), 140),
      delayed(chime({ durMs: 320, freqHz: 1568 * p, wave: 'sine', harmonics: 3, amp: 0.34 }), 220),
      delayed(chime({ durMs: 340, freqHz: 2093 * p, wave: 'sine', harmonics: 3, amp: 0.3, pan: 0.25 }), 300),
      grain({ durMs: rich ? 620 : 400, grainHz: 26, grainMs: 5, color: 'white', filterMode: 'bandpass', filterHz: 4200, amp: rich ? 0.28 : 0.16, attackMs: 40, releaseMs: 180 }),
      rich ? delayed(ring({ durMs: 520, freqHz: 523.25, wave: 'bell', amp: 0.3 }), 180) : null,
      rich ? delayed(chime({ durMs: 360, freqHz: 2637, wave: 'sine', harmonics: 2, amp: 0.26 }), 380) : null,
    ), { gain: -4, reverb: rich ? 0.18 : 0.12 }), chestId);
  }
  if (key === 'CHEST_OPEN') {
    const notes = [659.25, 783.99, 987.77, 1174.7, 1568];
    return cue('chest.open', voice(rich ? 820 : 640, layers(
      zip({ durMs: 220, startHz: 360 * p, endHz: 760 * p, wave: 'triangle', amp: 0.28, airAmp: 0.32, filterMode: 'bandpass', resonance: 1.5 }),
      delayed(pulse({ durMs: 90, freqHz: 280 * p, wave: 'soft', amp: 0.25, clickAmp: 0.18, clickFilterHz: 1100, decayMs: 40 }), 70),
      ...notes.map((f, i) => delayed(chime({ durMs: 340, freqHz: f * p, wave: 'sine', harmonics: 3, amp: 0.36 - i * 0.03, pan: i % 2 === 0 ? -0.25 : 0.25 }), 150 + i * 62)),
      grain({ durMs: rich ? 700 : 520, grainHz: 24, grainMs: 5, color: 'white', filterMode: 'bandpass', filterHz: 3800, amp: rich ? 0.26 : 0.16, attackMs: 60, releaseMs: 200 }),
      rich ? delayed(chime({ durMs: 460, freqHz: 2093, wave: 'sine', harmonics: 3, amp: 0.28 }), 480) : null,
      rich ? delayed(ring({ durMs: 480, freqHz: 659.25, wave: 'bell', amp: 0.24 }), 260) : null,
    ), { gain: -4, reverb: rich ? 0.17 : 0.12 }), chestId);
  }
  if (key === 'CHEST_EVOLVE') {
    const notes = [523.25, 659.25, 783.99, 1046.5, 1318.5, 1568, 2093];
    const dur = rich ? 1250 : 1000;
    return cue('chest.evolve', voice(dur, layers(
      boom({ durMs: 420, startHz: 110, endHz: 52, bodyAmp: 0.5, noiseAmp: 0.3, filterHz: 650, decayMs: 150, releaseMs: 160, clickAmp: 0.08 }),
      hum({ durMs: 760, freqHz: 196 * p, endHz: 294 * p, wave: 'soft', harmonics: 5, amp: 0.38, attackMs: 120, releaseMs: 260, tremoloHz: 5, tremoloDepth: 0.16 }),
      whoosh({ durMs: 620, filterStart: 500, filterEnd: 2600, color: 'pink', amp: 0.3, attackMs: 180, releaseMs: 220 }),
      ...notes.map((f, i) => delayed(chime({ durMs: 520, freqHz: f * p, wave: 'sine', harmonics: 4, amp: 0.4 - i * 0.025, pan: i % 2 === 0 ? -0.35 : 0.35 }), 80 + i * 78)),
      delayed(ring({ durMs: 760, freqHz: 392 * p, wave: 'bell', amp: 0.34 }), 60),
      delayed(ring({ durMs: 660, freqHz: 523.25 * p, wave: 'bell', amp: 0.28 }), 230),
      delayed(grain({ durMs: dur - 160, grainHz: 30, grainMs: 5, color: 'white', filterMode: 'bandpass', filterHz: 4400, amp: rich ? 0.3 : 0.2, attackMs: 80, releaseMs: 260 }), 100),
      rich ? delayed(chime({ durMs: 560, freqHz: 2637, wave: 'sine', harmonics: 3, amp: 0.3 }), 620) : null,
      rich ? delayed(chime({ durMs: 520, freqHz: 3136, wave: 'sine', harmonics: 2, amp: 0.24 }), 760) : null,
    ), { gain: -3, reverb: rich ? 0.2 : 0.15 }), chestId);
  }
  return null;
}

// ---------------------------------------------------------------------------
// World objects (map object ids -> material table; no id branches in the builder)
// ---------------------------------------------------------------------------

export const WORLD_KEYS = ['WORLD_HIT', 'WORLD_BREAK', 'WORLD_USE'] as const;
export type WorldMaterial = 'wood' | 'paper' | 'stone' | 'bronze';

export const WORLD_OBJECT_MATERIALS: Record<MapObjectId, WorldMaterial> = {
  MO01: 'wood',
  MO02: 'paper',
  MO03: 'stone',
  MO04: 'bronze',
};

interface MaterialProfile {
  hz: number; wave: WaveShape; color: NoiseColor; filterHz: number; body: number; noise: number;
  ringRatio: number; airHz: number;
}
const MATERIALS: Record<WorldMaterial, MaterialProfile> = {
  wood: { hz: 196, wave: 'triangle', color: 'brown', filterHz: 950, body: 0.65, noise: 0.45, ringRatio: 0, airHz: 1100 },
  paper: { hz: 392, wave: 'soft', color: 'white', filterHz: 3200, body: 0.2, noise: 0.75, ringRatio: 0, airHz: 2600 },
  stone: { hz: 110, wave: 'triangle', color: 'brown', filterHz: 520, body: 0.55, noise: 0.5, ringRatio: 0, airHz: 600 },
  bronze: { hz: 523.25, wave: 'bell', color: 'pink', filterHz: 1800, body: 0.3, noise: 0.3, ringRatio: 1.5, airHz: 1600 },
};

export function resolveWorldObjectCue(
  key: 'WORLD_HIT' | 'WORLD_BREAK' | 'WORLD_USE', objectId: MapObjectId,
): ResolvedCue | null {
  const material = WORLD_OBJECT_MATERIALS[objectId];
  const m = material ? MATERIALS[material] : undefined;
  if (!m) return null;
  const base = `world.${material}`;
  if (key === 'WORLD_HIT') {
    return cue(`${base}.hit`, voice(170, layers(
      strike({ durMs: 160, freqHz: m.hz, wave: m.wave, bodyAmp: m.body, noiseAmp: m.noise, noiseColor: m.color, filterHz: m.filterHz, decayMs: 34, releaseMs: 70 }),
      mag(m.ringRatio) ? ring({ durMs: 150, freqHz: m.hz * m.ringRatio, wave: 'metal', amp: 0.3 }) : null,
      breath({ durMs: 140, filterHz: m.airHz, filterEndHz: m.airHz * 0.5, color: m.color, filterMode: 'bandpass', amp: 0.18, attackMs: 4, releaseMs: 60 }),
    ), { gain: -5 }), material);
  }
  if (key === 'WORLD_BREAK') {
    return cue(`${base}.break`, voice(480, layers(
      strike({ durMs: 300, freqHz: m.hz * 0.86, endHz: m.hz * 0.55, wave: m.wave, bodyAmp: m.body * 1.1, noiseAmp: m.noise * 1.2, noiseColor: m.color, filterHz: m.filterHz * 1.15, decayMs: 60, releaseMs: 120 }),
      delayed(strike({ durMs: 200, freqHz: m.hz * 1.33, wave: m.wave, bodyAmp: m.body * 0.55, noiseAmp: m.noise * 0.85, noiseColor: m.color, filterHz: m.filterHz * 1.4, decayMs: 40, releaseMs: 100, pan: 0.25 }), 70),
      boom({ durMs: 330, startHz: Math.min(180, m.hz), endHz: 48, bodyAmp: 0.42, noiseAmp: 0.35, noiseColor: m.color, filterHz: 500, decayMs: 110, releaseMs: 120, clickAmp: 0.1 }),
      grain({ durMs: 420, grainHz: 26, grainMs: 7, color: m.color, filterMode: 'bandpass', filterHz: Math.min(4200, m.airHz * 1.3), amp: 0.32, attackMs: 20, sustain: 0.8, releaseMs: 180 }),
      mag(m.ringRatio) ? delayed(ring({ durMs: 420, freqHz: m.hz * m.ringRatio * 0.8, wave: 'bell', amp: 0.36 }), 40) : null,
      mag(m.ringRatio) ? ring({ durMs: 360, freqHz: m.hz, wave: 'bell', amp: 0.34 }) : null,
    ), { gain: -4, reverb: 0.1 }), material);
  }
  if (key === 'WORLD_USE') {
    return cue(`${base}.use`, voice(460, layers(
      sweep({ durMs: 280, freqHz: m.hz * 0.75, endHz: m.hz * 1.5, wave: material === 'paper' ? 'flute' : material === 'bronze' ? 'soft' : m.wave, harmonics: 4, amp: 0.34, attackMs: 20, releaseMs: 130 }),
      delayed(chime({ durMs: 340, freqHz: m.hz * 2, wave: 'sine', harmonics: 3, amp: 0.36 }), 120),
      delayed(chime({ durMs: 340, freqHz: m.hz * 3, wave: 'sine', harmonics: 2, amp: 0.24 }), 210),
      delayed(strike({ durMs: 130, freqHz: m.hz, wave: m.wave, bodyAmp: m.body * 0.6, noiseAmp: m.noise * 0.6, noiseColor: m.color, filterHz: m.filterHz, decayMs: 26, releaseMs: 60 }), 0),
      mag(m.ringRatio) ? ring({ durMs: 420, freqHz: m.hz, wave: 'bell', amp: 0.34 }) : null,
      grain({ durMs: 360, grainHz: 20, grainMs: 6, color: m.color, filterMode: 'bandpass', filterHz: m.airHz, amp: 0.2, attackMs: 30, releaseMs: 120 }),
    ), { gain: -5, reverb: 0.12 }), material);
  }
  return null;
}

const mag = (v: number): boolean => v > 0;
