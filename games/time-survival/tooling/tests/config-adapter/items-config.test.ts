/** v0.17 配置回归：items.json 的当前来源/停用定义、直接结算与训练卡规则必须与 02 §5/§7.4 一致。 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const root = resolve(__dirname, '../../..');

interface Pickup {
  id: string;
  sources: string[];
  source_status?: string;
  effect: { type: string; heal_amount?: number; damage?: number; collects?: string[]; does_not_collect?: string[] };
  contained_chest_ids?: string[];
  occupies_resource_bar?: boolean;
  trigger_limit?: { window_s: number; max_successful_effects_per_window: number };
  on_cooldown_pickup_effect?: { type: string; heal_amount: number };
}
interface Chest {
  id: string;
  sources: { event: string; count: number; unconditional?: boolean; independent_of_enhanced_elite_defeat?: boolean; boss_ids?: string[] }[];
  reward: {
    random_upgrade_draws?: number | { base: number; bonus_draw_chance_by_luck: { min_luck_pct: number; extra_draws: number; chance_pct: number }[] };
    if_no_evolvable_weapon?: { random_upgrade_draws: number; random_upgrade_draws_fixed: boolean; luck_affects_draw_count: boolean };
    luck_affects_evolution?: boolean;
    draws_training_cards?: boolean;
    insufficient_candidates_conversion?: { gold_per_upgrade: number; direct_meta_currency_credit: boolean; creates_pickup_entity: boolean };
  };
}
interface MapObject {
  id: string;
  lifecycle: string;
  spawns_in_current_maps: boolean;
  drops: unknown;
  legacy_retired_drops?: unknown;
  trigger?: {
    channel_s?: number;
    effect?: { radius_px?: number; damage?: number; elite_stun_duration_s?: number; boss_takes_damage?: boolean; boss_immune_to_stun?: boolean };
    per_instance_cooldown_s?: number;
    once_per_run?: boolean;
    combat_reward?: unknown;
  };
}
interface EnemyDrop {
  xp_orbs: { guaranteed: number };
  gold: { type: string; chance_pct?: number; amount_per_drop?: number };
  chest?: { chest_id?: string; count?: number; forms?: Record<string, number>; legacy_retired_forms?: Record<string, number> };
  lifecycle: string;
}
interface ItemsConfig {
  pickups: Pickup[];
  chests: Chest[];
  map_objects: MapObject[];
  enemy_drop_tables: Record<string, EnemyDrop>;
  enemy_drop_table_lifecycle: { active_ids: string[]; retired_definition_only_ids: string[] };
  conditional_drop_rules: { applied_enemy_ids: string[]; produced_pickup_id: string; luck_cap_pct: number; guaranteed_drops_not_affected: boolean };
  mercy: { check_interval_s: number; trigger_hp_pct_below: number; enabled_after_s: number; max_pending_on_field: number; stacking: boolean; drop_item_id: string };
  cooldowns_and_caps: {
    ITEM05_definition_status: string;
    chest_gold_conversion_per_upgrade: number;
    chest_gold_conversion_is_direct_no_ITEM02_entity: boolean;
    upgrade_fallback_cards: { when: string; fallback_cards_are_pickup_entities: boolean; enters_pool: boolean; cards: { type: string; applies_as?: string }[] };
  };
  level_up_card_rules_referenced: {
    choice_count: number;
    new_item_weight: number;
    owned_upgrade_weight: number;
    training_card_weight: number;
    training_cards: { attribute_count: number; initially_all_eligible: boolean; max_one_candidate_per_attribute_per_draw: boolean };
    fallback_requires_all_legal_weapon_passive_and_available_training_candidates_exhausted: boolean;
    skip_triggers_fallback: boolean;
    chests_draw_training_cards: boolean;
  };
}

const config = JSON.parse(readFileSync(resolve(root, 'config/items.json'), 'utf8')) as ItemsConfig;
const pickup = (id: string): Pickup => {
  const found = config.pickups.find((entry) => entry.id === id);
  if (!found) throw new Error(`missing pickup ${id}`);
  return found;
};
const chest = (id: string): Chest => {
  const found = config.chests.find((entry) => entry.id === id);
  if (!found) throw new Error(`missing chest ${id}`);
  return found;
};
const mapObject = (id: string): MapObject => {
  const found = config.map_objects.find((entry) => entry.id === id);
  if (!found) throw new Error(`missing map object ${id}`);
  return found;
};
const normalIds = Array.from({ length: 12 }, (_, index) => `E${String(index + 1).padStart(2, '0')}`);

describe('items.json v0.17 来源与效果契约', () => {
  it('仅 ITEM01/02/03 有当前自然来源；ITEM04/05/06 仅保留调试定义且不生成实体', () => {
    expect(config.pickups.map((entry) => entry.id)).toEqual(['ITEM01', 'ITEM02', 'ITEM03', 'ITEM04', 'ITEM05', 'ITEM06']);
    expect(pickup('ITEM01').sources).toEqual(['all_enemies']);
    expect(pickup('ITEM02').sources).toEqual(['enemies']);
    expect(pickup('ITEM03').sources).toEqual(['mercy_drop']);
    for (const id of ['ITEM01', 'ITEM02', 'ITEM03']) expect(pickup(id).source_status).toBe('active');
    for (const id of ['ITEM04', 'ITEM05', 'ITEM06']) {
      expect(pickup(id).sources).toEqual([]);
      expect(pickup(id).source_status).toBe('debug_only_retained_definition');
    }
    expect(pickup('ITEM01').effect.type).toBe('grant_xp');
    expect(pickup('ITEM02').effect.type).toBe('grant_meta_currency_gold');
    expect(pickup('ITEM03').effect).toMatchObject({ type: 'heal_hp', heal_amount: 25 });
    expect(pickup('ITEM04').effect).toMatchObject({ collects: ['ITEM01', 'ITEM02'], does_not_collect: ['ITEM03', 'ITEM04', 'ITEM05', 'ITEM06'] });
    expect(pickup('ITEM05').effect).toMatchObject({ damage: 100 });
    expect(pickup('ITEM05').trigger_limit).toMatchObject({ window_s: 90, max_successful_effects_per_window: 1 });
    expect(pickup('ITEM05').on_cooldown_pickup_effect).toMatchObject({ type: 'heal_hp', heal_amount: 10 });
    expect(pickup('ITEM06').contained_chest_ids).toEqual(['CHEST01', 'CHEST02']);
    expect(pickup('ITEM06').occupies_resource_bar).toBe(false);
  });

  it('MO01/MO02 仅保留退役定义且不掉落；当前仅 M03 的 MO03×3 / MO04×1 生效', () => {
    for (const id of ['MO01', 'MO02']) {
      const entry = mapObject(id);
      expect(entry.lifecycle).toBe('retired_definition_only');
      expect(entry.spawns_in_current_maps).toBe(false);
      expect(entry.drops).toBeNull();
      expect(entry.legacy_retired_drops).toBeTruthy();
    }
    expect(mapObject('MO03')).toMatchObject({ lifecycle: 'active', spawns_in_current_maps: true });
    expect(mapObject('MO03').trigger?.effect).toMatchObject({ radius_px: 500, damage: 30, elite_stun_duration_s: 0.75, boss_takes_damage: true, boss_immune_to_stun: true });
    expect(mapObject('MO03').trigger).toMatchObject({ channel_s: 0.5, per_instance_cooldown_s: 45 });
    expect(mapObject('MO04')).toMatchObject({ lifecycle: 'active', spawns_in_current_maps: true });
    expect(mapObject('MO04').trigger).toMatchObject({ once_per_run: true, combat_reward: null });
  });

  it('活跃掉落表仅 E01–E12/EL01/B01；退役 EL02/EL03/B02/B03 保留数值但不参与当前时间线', () => {
    expect(config.enemy_drop_table_lifecycle.active_ids).toEqual([...normalIds, 'EL01', 'B01']);
    expect(config.enemy_drop_table_lifecycle.retired_definition_only_ids).toEqual(['EL02', 'EL03', 'B02', 'B03']);
    expect(Object.keys(config.enemy_drop_tables)).toHaveLength(18);
    expect(normalIds.map((id) => config.enemy_drop_tables[id]?.xp_orbs.guaranteed)).toEqual([1, 1, 2, 4, 2, 3, 3, 2, 4, 3, 5, 3]);
    for (const id of normalIds) expect(config.enemy_drop_tables[id]?.lifecycle).toBe('active');
    const el01 = config.enemy_drop_tables.EL01;
    expect(el01).toMatchObject({ lifecycle: 'active', xp_orbs: { guaranteed: 20 }, gold: { type: 'guaranteed', amount_per_drop: 30 } });
    expect(el01?.chest).toMatchObject({ chest_id: 'CHEST01', count: 1, forms: { normal_3_00_7_00_11_00: 1, enhanced_4_00: 1 } });
    expect(config.enemy_drop_tables.B01).toMatchObject({ lifecycle: 'active', xp_orbs: { guaranteed: 100 }, gold: { type: 'guaranteed', amount_per_drop: 150 } });
    for (const id of ['EL02', 'EL03', 'B02', 'B03']) expect(config.enemy_drop_tables[id]?.lifecycle).toBe('retired_definition_only');
    for (const id of ['EL02', 'EL03']) {
      expect(config.enemy_drop_tables[id]?.chest?.forms).toBeUndefined();
      expect(config.enemy_drop_tables[id]?.chest?.legacy_retired_forms).toBeTruthy();
    }
  });

  it('幸运只作用于普通怪条件金币与 CHEST01 额外抽取；宝箱/兜底直接结算不发实体且不抽训练卡', () => {
    expect(config.conditional_drop_rules).toMatchObject({
      applied_enemy_ids: normalIds,
      produced_pickup_id: 'ITEM02',
      luck_cap_pct: 50,
      guaranteed_drops_not_affected: true,
    });
    const chest01 = chest('CHEST01');
    expect(chest01.sources.map((source) => source.event)).toEqual([
      'elite_defeat at 3:00 normal form',
      'elite_defeat at 7:00 normal form',
      'elite_defeat at 11:00 normal form',
      'elite_defeat at 4:00 enhanced form',
    ]);
    expect(chest01.reward.random_upgrade_draws).toMatchObject({
      base: 1,
      bonus_draw_chance_by_luck: [
        { min_luck_pct: 125, extra_draws: 1, chance_pct: 25 },
        { min_luck_pct: 150, extra_draws: 1, chance_pct: 50 },
      ],
    });
    expect(chest01.reward.draws_training_cards).toBe(false);
    expect(chest01.reward.insufficient_candidates_conversion).toMatchObject({ gold_per_upgrade: 60, direct_meta_currency_credit: true, creates_pickup_entity: false });
    const chest02 = chest('CHEST02');
    expect(chest02.sources[0]).toMatchObject({ event: '4:00 fixed event-point generation', count: 1, unconditional: true, independent_of_enhanced_elite_defeat: true });
    expect(chest02.sources[1]?.boss_ids).toEqual(['B01']);
    expect(chest02.reward.if_no_evolvable_weapon).toMatchObject({ random_upgrade_draws: 2, random_upgrade_draws_fixed: true, luck_affects_draw_count: false });
    expect(chest02.reward.luck_affects_evolution).toBe(false);
    expect(chest02.reward.draws_training_cards).toBe(false);
    expect(chest02.reward.insufficient_candidates_conversion).toMatchObject({ gold_per_upgrade: 60, direct_meta_currency_credit: true, creates_pickup_entity: false });
  });

  it('怜悯、升级三选一与耗尽兜底匹配 02 §5.3/§7.4', () => {
    expect(config.mercy).toMatchObject({ check_interval_s: 60, trigger_hp_pct_below: 30, enabled_after_s: 60, max_pending_on_field: 1, stacking: false, drop_item_id: 'ITEM03' });
    expect(config.cooldowns_and_caps).toMatchObject({ ITEM05_definition_status: 'debug_only_no_natural_source', chest_gold_conversion_per_upgrade: 60, chest_gold_conversion_is_direct_no_ITEM02_entity: true });
    expect(config.cooldowns_and_caps.upgrade_fallback_cards).toMatchObject({ fallback_cards_are_pickup_entities: false, enters_pool: false });
    expect(config.cooldowns_and_caps.upgrade_fallback_cards.cards).toMatchObject([
      { type: 'ITEM03', heal_hp: 25, applies_as: 'direct_heal_no_ITEM03_pickup_entity' },
      { type: 'gold', amount: 30, applies_as: 'direct_meta_currency_gold_no_ITEM02_pickup_entity' },
    ]);
    expect(config.cooldowns_and_caps.upgrade_fallback_cards.when).toMatch(/training cards are exhausted/i);
    expect(config.level_up_card_rules_referenced).toMatchObject({
      choice_count: 3,
      new_item_weight: 100,
      owned_upgrade_weight: 120,
      training_card_weight: 40,
      training_cards: { attribute_count: 18, initially_all_eligible: true, max_one_candidate_per_attribute_per_draw: true },
      fallback_requires_all_legal_weapon_passive_and_available_training_candidates_exhausted: true,
      skip_triggers_fallback: false,
      chests_draw_training_cards: false,
    });
  });
});
