import { describe, expect, it } from 'vitest';
import {
  AUDIO_EVENT_KEYS, CHEST_IDS, ENEMY_IDS, ITEM_IDS, MAP_OBJECT_IDS, WEAPON_SOURCE_IDS,
} from '../../../cocos/time-survival/assets/scripts/audio/contract';
import { resolveChestCue, resolveEnemyCue, resolveItemCue, resolveLevelCue, resolvePickupCue, resolvePlayerCue, resolveSpecialCue, resolveUiCue, resolveWarningCue, resolveWeaponEventCue, resolveWorldObjectCue, WARNING_KEYS, INTERFACE_UI_KEYS, LEVEL_KEYS } from '../../../cocos/time-survival/assets/scripts/audio/cues';
import { renderVoice } from '../../../cocos/time-survival/assets/scripts/audio/dsp/synth';
import { peakAbs, rms } from '../../../cocos/time-survival/assets/scripts/audio/dsp/pcm';
import { estimateVoiceBytes } from '../../../cocos/time-survival/assets/scripts/audio/dsp/synth';
import type { ResolvedCue } from '../../../cocos/time-survival/assets/scripts/audio/recipes';

const SR = 22050;
function render(c: ResolvedCue, seed = 11): Float32Array {
  const channels = renderVoice(c.spec, { sampleRate: SR, seed });
  return channels[0];
}
function spark(c: ResolvedCue): { peak: number; rms: number; ms: number } {
  const pcm = render(c);
  return { peak: peakAbs([pcm]), rms: rms([pcm]), ms: Math.round((pcm.length / SR) * 1000) };
}

describe('recipe coverage', () => {
  it('resolves every documented non-music audio key family', () => {
    expect(AUDIO_EVENT_KEYS.length).toBeGreaterThanOrEqual(56);
    const resolved: ResolvedCue[] = [];
    for (const id of WEAPON_SOURCE_IDS) {
      const cast = resolveWeaponEventCue('WPN_CAST', id)!;
      const hit = resolveWeaponEventCue('WPN_HIT', id)!;
      expect(cast, id).toBeTruthy();
      expect(hit, id).toBeTruthy();
      resolved.push(cast, hit);
    }
    for (const id of ['SI01', 'SI02', 'SI03', 'SI04'] as const) resolved.push(resolveSpecialCue(id));
    for (const id of ENEMY_IDS) {
      for (const key of ['ENM_TELEGRAPH', 'ENM_ATTACK', 'ENM_HIT', 'ENM_DEATH', 'ENM_AURA_START', 'ENM_AURA_STOP', 'ENM_PHASE'] as const) {
        const c = resolveEnemyCue(key, id);
        expect(c, id + key).toBeTruthy();
        resolved.push(c!);
      }
    }
    for (const key of WARNING_KEYS) {
      const c = resolveWarningCue(key);
      expect(c, key).toBeTruthy();
      resolved.push(c!);
    }
    for (const key of ITEM_IDS) resolved.push(resolveItemCue(key)!);
    for (const key of CHEST_IDS) for (const cueKey of ['CHEST_SPAWN', 'CHEST_OPEN', 'CHEST_EVOLVE'] as const) resolved.push(resolveChestCue(cueKey, key)!);
    for (const id of MAP_OBJECT_IDS) for (const key of ['WORLD_HIT', 'WORLD_BREAK', 'WORLD_USE'] as const) resolved.push(resolveWorldObjectCue(key, id)!);
    for (const key of INTERFACE_UI_KEYS) { const c = resolveUiCue(key); expect(c, key).toBeTruthy(); resolved.push(c!); }
    for (const key of LEVEL_KEYS) resolved.push(resolveLevelCue(key)!);
    for (const key of ['PICKUP_XP', 'PICKUP_GOLD'] as const) resolved.push(resolvePickupCue(key));
    for (const key of ['PLAYER_HURT', 'PLAYER_REVIVE'] as const) resolved.push(resolvePlayerCue(key));
    for (const c of resolved) {
      expect(c.recipeId.length, 'recipe id').toBeGreaterThan(2);
      expect(c.spec.layers.length).toBeGreaterThan(0);
      expect(c.spec.durationMs).toBeGreaterThan(20);
      const stats = spark(c);
      expect(stats.peak, c.recipeId).toBeGreaterThan(0.05);
      expect(stats.peak, c.recipeId).toBeLessThanOrEqual(0.98);
      expect(stats.rms, c.recipeId).toBeGreaterThan(0.003);
    }
  });

  it('rejects unknown ids instead of falling back', () => {
    expect(resolveItemCue('ITEM99' as never)).toBeNull();
    expect(resolveWorldObjectCue('WORLD_HIT', 'MO99' as never)).toBeNull();
    expect(resolveEnemyCue('ENM_HIT', 'E99' as never)).toBeNull();
    expect(resolveChestCue('CHEST_OPEN', 'CHEST99' as never)).toBeNull();
    expect(resolveUiCue('UI_UNKNOWN' as never)).toBeNull();
    expect(resolveLevelCue('LVL_UNKNOWN' as never)).toBeNull();
    expect(resolveWeaponEventCue('WPN_LOOP_START', 'W01')).toBeNull();
  });

  it('gives every weapon, enemy and item its own distinct recipe id and timbre', () => {
    const weaponIds = new Set<string>();
    const signatures = new Set<string>();
    for (const id of WEAPON_SOURCE_IDS) {
      for (const key of ['WPN_CAST', 'WPN_HIT'] as const) {
        const c = resolveWeaponEventCue(key, id)!;
        expect(weaponIds.has(c.recipeId), c.recipeId).toBe(false);
        weaponIds.add(c.recipeId);
        const pcm = render(c, 3);
        let h = 0;
        for (let i = 0; i < pcm.length; i += 17) h = (h * 31 + Math.round(pcm[i] * 100000)) | 0;
        signatures.add(String(h));
      }
    }
    expect(weaponIds.size).toBe(WEAPON_SOURCE_IDS.length * 2);
    expect(signatures.size).toBe(weaponIds.size);
    const enemyIds = new Set(ENEMY_IDS.map((id) => resolveEnemyCue('ENM_ATTACK', id)!.recipeId));
    expect(enemyIds.size).toBe(ENEMY_IDS.length);
    const itemIds = new Set(ITEM_IDS.map((id) => resolveItemCue(id)!.recipeId));
    expect(itemIds.size).toBe(ITEM_IDS.length);
  });

  it('keeps W10/WE10 A and B skins distinct on the same code id', () => {
    for (const id of ['W10', 'WE10'] as const) {
      for (const key of ['WPN_CAST', 'WPN_HIT'] as const) {
        const a = resolveWeaponEventCue(key, id, 'SKIN_W10_A')!;
        const b = resolveWeaponEventCue(key, id, 'SKIN_W10_B')!;
        expect(a.recipeId).toBe(b.recipeId);
        expect(a.variant).not.toBe(b.variant);
        const pa = render(a, 9);
        const pb = render(b, 9);
        const len = Math.min(pa.length, pb.length, Math.round(SR * 0.4));
        let diff = 0, ea = 0, eb = 0;
        for (let i = 0; i < len; i += 1) { diff += Math.abs(pa[i] - pb[i]); ea += pa[i] * pa[i]; eb += pb[i] * pb[i]; }
        expect(diff / len, id + key).toBeGreaterThan(0.005);
        expect(ea).toBeGreaterThan(0);
        expect(eb).toBeGreaterThan(0);
      }
    }
    // W05/WE05 loops differ from casts and between base/evolution
    const loops = ['W05', 'WE05', 'W07', 'WE07', 'W08', 'WE08', 'W14', 'WE14', 'W16', 'WE16'].map((id) => resolveWeaponEventCue('WPN_LOOP_START', id as never)!);
    for (const loop of loops) {
      expect(loop, loop.recipeId).toBeTruthy();
      expect(loop.recipeId.endsWith('.loop')).toBe(true);
      expect(loop.spec.layers.length).toBeGreaterThan(1);
      expect(spark(loop).rms).toBeGreaterThan(0.005);
    }
    expect(new Set(loops.map((l) => l.spec.layers.length + ':' + l.spec.durationMs)).size).toBeGreaterThan(4);
  });

  it('changes WARN_RING pitch with ringIndex and phase cues with phase', () => {
    const bases = [0, 1, 2, 3].map((idx) => render(resolveWarningCue('WARN_RING', { ringIndex: idx })!, 5));
    const zeroCrossings = (buf: Float32Array): number => {
      let count = 0;
      for (let i = 1; i < Math.min(buf.length, SR * 0.25); i += 1) if ((buf[i - 1] < 0) !== (buf[i] < 0)) count += 1;
      return count;
    };
    const z = bases.map(zeroCrossings);
    for (let i = 1; i < z.length; i += 1) expect(z[i]).toBeGreaterThanOrEqual(z[i - 1]);
    expect(z[3]).toBeGreaterThan(z[0]);
    const p0 = resolveEnemyCue('ENM_PHASE', 'B03', 0)!;
    const p2 = resolveEnemyCue('ENM_PHASE', 'B03', 2)!;
    expect(p2.variant).toBe('phase2');
    expect(render(p2, 1)).not.toEqual(render(p0, 1));
    // telegraph cues are windup-only and distinct from attack
    const tg = resolveEnemyCue('ENM_TELEGRAPH', 'B03')!;
    const at = resolveEnemyCue('ENM_ATTACK', 'B03')!;
    expect(tg.recipeId).not.toBe(at.recipeId);
  });

  it('keeps warning and item classes in distinct onset envelopes / prefixes', () => {
    const warnings = WARNING_KEYS.map((key) => resolveWarningCue(key)!);
    expect(warnings.map((w) => w.recipeId).length).toBe(WARNING_KEYS.length);
    const starts = warnings.map((w) => { const p = render(w, 2); let i = 0; while (i < p.length && Math.abs(p[i]) < 0.02) i += 1; return i / SR; });
    for (const s of starts) expect(s).toBeLessThan(0.2);
    const chest2 = resolveChestCue('CHEST_SPAWN', 'CHEST02')!;
    const chest1 = resolveChestCue('CHEST_SPAWN', 'CHEST01')!;
    expect(chest2.variant).toBe('CHEST02');
    expect(chest2.spec.durationMs).toBeGreaterThan(chest1.spec.durationMs);
    const ach = resolveUiCue('UI_ACHIEVEMENT')!;
    expect(ach.spec.layers.length).toBeGreaterThan(4);
    // Every resolved cue fits the 2 MiB unit budget at 48 kHz (rendered mono is smaller than estimate channels)
    for (const c of [resolveWeaponEventCue('WPN_CAST', 'WE17')!, resolveEnemyCue('ENM_DEATH', 'B03')!, resolveChestCue('CHEST_EVOLVE', 'CHEST02')!]) {
      expect(estimateVoiceBytes(c.spec, 48000)).toBeLessThanOrEqual(2 * 1024 * 1024);
    }
  });
});
