import type { MassClass } from '../registry';
export type { MassClass } from '../registry';
/** Public semantic hit-feedback input types (docs/21 §7.2). No content IDs, no rule mutations. */
export type ImpactClass = 'light' | 'medium' | 'heavy';
export type ImpactTier = 0 | 1 | 2 | 3;
export type HitFlag = 'dot' | 'multi' | 'repeat' | 'kill';
export interface HitFeedbackInput {
  readonly tick: number; readonly hitSeq: number; readonly targetKey: string; readonly amount: number;
  /** Defaults to HF1 when omitted/unknown (docs/21 §4.1). */
  readonly impactClass?: ImpactClass;
  readonly flags?: readonly HitFlag[];
  readonly x: number; readonly y: number;
  readonly massClass?: MassClass;
  readonly isPlayer?: boolean;
  /** Optional semantic feedback tag resolved only through the whitelist table. Unknown tags play no pixelfx instance. */
  readonly feedbackTag?: string;
  /** AOE primary target hint for same-frame multi-target hits. */
  readonly aoePrimary?: boolean;
  /** Whether the target is fading out (kill flash only allowed while fading). */
  readonly fading?: boolean;
  /** Explicit small-repeat hint for damage-number merging. */
  readonly smallRepeat?: boolean;
}
