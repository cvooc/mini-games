import type { StartingAttributeKey } from './contract';

/** In-run training rule keys. Display names live in design/display-names.json via the presentation layer. */
export type RunAttributeKey = StartingAttributeKey | 'ATTR_ATTACK_RANGE' | 'ATTR_ATTACK_SPEED';
export interface TrainingDef {
  id: RunAttributeKey;
  attribute: RunAttributeKey;
  perStack: number;
  unit: 'flat' | 'percent' | 'pctPoint' | 'px' | 'hpPerSec';
  maxStacks: number;
}

export const TRAINING_KEYS: readonly RunAttributeKey[] = [
  'ATTR_MAX_HP', 'ATTR_RECOVERY', 'ATTR_ARMOR', 'ATTR_MOVE_SPEED', 'ATTR_MIGHT', 'ATTR_AREA',
  'ATTR_PROJECTILE_SPEED', 'ATTR_DURATION', 'ATTR_AMOUNT', 'ATTR_COOLDOWN', 'ATTR_LUCK', 'ATTR_XP_GAIN',
  'ATTR_GREED', 'ATTR_CURSE', 'ATTR_PICKUP_RADIUS', 'ATTR_REVIVAL', 'ATTR_ATTACK_RANGE', 'ATTR_ATTACK_SPEED',
];

/** Rules-only fallback for config/progression.json `training.catalog`; paired with DEFAULT_TRAINING numeric values. */
export const DEFAULT_TRAINING: readonly TrainingDef[] = [
  { id: 'ATTR_MAX_HP', attribute: 'ATTR_MAX_HP', perStack: 20, unit: 'flat', maxStacks: 120 },
  { id: 'ATTR_RECOVERY', attribute: 'ATTR_RECOVERY', perStack: 0.15, unit: 'hpPerSec', maxStacks: 100 },
  { id: 'ATTR_ARMOR', attribute: 'ATTR_ARMOR', perStack: 1, unit: 'flat', maxStacks: 20 },
  { id: 'ATTR_MOVE_SPEED', attribute: 'ATTR_MOVE_SPEED', perStack: 2, unit: 'percent', maxStacks: 30 },
  { id: 'ATTR_MIGHT', attribute: 'ATTR_MIGHT', perStack: 4, unit: 'percent', maxStacks: 50 },
  { id: 'ATTR_AREA', attribute: 'ATTR_AREA', perStack: 3, unit: 'percent', maxStacks: 50 },
  { id: 'ATTR_PROJECTILE_SPEED', attribute: 'ATTR_PROJECTILE_SPEED', perStack: 3, unit: 'percent', maxStacks: 40 },
  { id: 'ATTR_DURATION', attribute: 'ATTR_DURATION', perStack: 3, unit: 'percent', maxStacks: 50 },
  { id: 'ATTR_AMOUNT', attribute: 'ATTR_AMOUNT', perStack: 1, unit: 'flat', maxStacks: 4 },
  { id: 'ATTR_COOLDOWN', attribute: 'ATTR_COOLDOWN', perStack: 3, unit: 'pctPoint', maxStacks: 20 },
  { id: 'ATTR_LUCK', attribute: 'ATTR_LUCK', perStack: 4, unit: 'percent', maxStacks: 25 },
  { id: 'ATTR_XP_GAIN', attribute: 'ATTR_XP_GAIN', perStack: 5, unit: 'percent', maxStacks: 80 },
  { id: 'ATTR_GREED', attribute: 'ATTR_GREED', perStack: 5, unit: 'percent', maxStacks: 80 },
  { id: 'ATTR_CURSE', attribute: 'ATTR_CURSE', perStack: 5, unit: 'percent', maxStacks: 10 },
  { id: 'ATTR_PICKUP_RADIUS', attribute: 'ATTR_PICKUP_RADIUS', perStack: 12, unit: 'px', maxStacks: 15 },
  { id: 'ATTR_REVIVAL', attribute: 'ATTR_REVIVAL', perStack: 1, unit: 'flat', maxStacks: 1 },
  { id: 'ATTR_ATTACK_RANGE', attribute: 'ATTR_ATTACK_RANGE', perStack: 4, unit: 'percent', maxStacks: 38 },
  { id: 'ATTR_ATTACK_SPEED', attribute: 'ATTR_ATTACK_SPEED', perStack: 3, unit: 'percent', maxStacks: 40 },
];

export interface EndlessRules {
  intervalSeconds: number; targetBase: number; targetGrowth: number; targetCap: number;
  hpGrowth: number; hpCap: number; damageGrowth: number; damageCap: number;
  speedStep: number; speedCap: number; enhancedEliteEverySeconds: number; bossEverySeconds: number;
}
export const ENDLESS_RULES: EndlessRules = {
  intervalSeconds: 60, targetBase: 110, targetGrowth: 1.05, targetCap: 160,
  hpGrowth: 1.08, hpCap: 80, damageGrowth: 1.04, damageCap: 6,
  speedStep: 0.02, speedCap: 1.5, enhancedEliteEverySeconds: 90, bossEverySeconds: 180,
};

/** Config owns numeric tuning when present; display metadata is intentionally not read here. */
export function trainingDefs(progression: unknown): TrainingDef[] {
  const raw = (progression as { training?: { catalog?: unknown } } | null | undefined)?.training?.catalog;
  if (!Array.isArray(raw)) return DEFAULT_TRAINING.map(d => ({ ...d }));
  const byId = new Map<string, Record<string, unknown>>();
  for (const item of raw) if (item && typeof item === 'object') {
    const rec = item as Record<string, unknown>;
    if (typeof rec.id === 'string') byId.set(rec.id, rec);
  }
  return DEFAULT_TRAINING.map(d => {
    const o = byId.get(d.id);
    if (!o) return { ...d };
    const perStack = typeof o.perStack === 'number' && Number.isFinite(o.perStack) && o.perStack > 0 ? o.perStack : d.perStack;
    const maxStacks = typeof o.maxStacks === 'number' && Number.isFinite(o.maxStacks) ? Math.max(1, Math.floor(o.maxStacks)) : d.maxStacks;
    return { ...d, perStack, maxStacks };
  });
}