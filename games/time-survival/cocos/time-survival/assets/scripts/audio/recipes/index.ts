/** Resolved cue shape shared by cue tables and the engine. */

import type { VoiceSpec } from '../dsp/synth';

export type WeaponSkin = 'A' | 'B';

export interface ResolvedCue {
  /** Stable recipe identifier, e.g. "weapon.W01.cast"; used for cache keys and seeds. */
  readonly recipeId: string;
  /** Non-default variant label (only W10/WE10 skin B differs); empty string for the default. */
  readonly variant: string;
  readonly loop: boolean;
  readonly spec: VoiceSpec;
}

export function cue(recipeId: string, spec: VoiceSpec, variant = ''): ResolvedCue {
  return { recipeId, variant, loop: spec.loop === true, spec };
}

/** Only W10/WE10 carry distinct A/B voicings; other sources always resolve to the default recipe. */
export function weaponSkinOf(sourceId: string, skinId?: string): WeaponSkin {
  if ((sourceId === 'W10' || sourceId === 'WE10') && skinId === 'SKIN_W10_B') return 'B';
  return 'A';
}

/** Variant label used in cache keys/seeds; default A is the empty variant. */
export function weaponVariantOf(sourceId: string, skinId?: string): string {
  return weaponSkinOf(sourceId, skinId) === 'B' ? 'SKIN_W10_B' : '';
}

export function resolveWeaponCue(
  sourceId: string, skinId: string | undefined, recipeId: string, spec: VoiceSpec,
): ResolvedCue {
  return cue(recipeId, spec, weaponVariantOf(sourceId, skinId));
}
