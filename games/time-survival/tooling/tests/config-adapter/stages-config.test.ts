/** v0.17 配置回归：S01–S03 共用 06 §2 的 20 行波次/事件时刻与 20:00 胜利规则，不再带旧分关时限或退役敌人。 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const root = resolve(__dirname, '../../..');

interface StageEvent {
  id: string;
  type: string;
  at_s: number;
  at_time: string;
  enemy_id?: string;
  form?: string;
  count?: number;
  chest_id?: string;
  boss_id?: string;
  optional_reward_target?: boolean;
  clear_gate?: boolean;
  unconditional?: boolean;
  dependent_on_elite_defeat?: boolean;
  within_minute_quota?: boolean;
  does_not_increase_alive_target?: boolean;
  window?: { start_s: number; end_s: number; window_s: number };
  chest_drop_on_defeat?: { chest_id: string; count: number };
}
interface Stage {
  id: string;
  map_id: string;
  time_limit_s: number;
  time_limit_mmss: string;
  wave_count: number;
  target_level: number | null;
  boss: { id: string; spawn_at_s: number; at_time: string; optional_reward_target: boolean; clear_gate: boolean };
  modifiers: Record<string, number>;
  reward_multipliers: Record<string, number>;
  allowed_enemy_ids: string[];
  elite_id: string;
  boss_id: string;
  start_clear_rule: string;
  quota_curve_base: number[];
  events: StageEvent[];
  waves: { start_s: number; end_s: number; weights_pct: Record<string, number>; quota_segments: { start_s: number; end_s: number; base_alive_target: number }[] }[];
}
interface StagesConfig {
  stages: Stage[];
  shared_rules: {
    reach_D_clears: string;
    offscreen_attack_rule: string;
    enemy_events: { fixed_times: string; chest_drops: Record<string, string> };
    summon_rules: string;
  };
}

const config = JSON.parse(readFileSync(resolve(root, 'config/stages.json'), 'utf8')) as StagesConfig;
const stages = config.stages;
const normalIds = Array.from({ length: 12 }, (_, index) => `E${String(index + 1).padStart(2, '0')}`);

/** docs/06 §2.2 统一分钟波次表：权重合计 100，基础存活目标 20 行。 */
const AUTHORITATIVE_MINUTES: { target: number; weights: Record<string, number> }[] = [
  { target: 8, weights: { E01: 70, E02: 30 } },
  { target: 12, weights: { E01: 55, E02: 45 } },
  { target: 16, weights: { E01: 40, E02: 60 } },
  { target: 20, weights: { E01: 25, E02: 55, E03: 20 } },
  { target: 26, weights: { E01: 15, E02: 45, E03: 25, E04: 15 } },
  { target: 30, weights: { E01: 10, E02: 35, E03: 25, E04: 20, E05: 10 } },
  { target: 36, weights: { E02: 20, E03: 25, E04: 25, E05: 20, E06: 10 } },
  { target: 40, weights: { E02: 10, E03: 20, E04: 25, E05: 25, E06: 20 } },
  { target: 46, weights: { E03: 15, E04: 20, E05: 25, E06: 20, E07: 20 } },
  { target: 52, weights: { E03: 10, E04: 15, E05: 20, E06: 25, E07: 20, E08: 10 } },
  { target: 58, weights: { E04: 10, E05: 20, E06: 20, E07: 20, E08: 15, E09: 5, E10: 10 } },
  { target: 62, weights: { E04: 10, E05: 15, E06: 20, E07: 20, E08: 15, E09: 10, E10: 10 } },
  { target: 68, weights: { E05: 10, E06: 15, E07: 20, E08: 15, E09: 15, E10: 15, E11: 10 } },
  { target: 74, weights: { E06: 10, E07: 15, E08: 20, E09: 15, E10: 15, E11: 15, E12: 10 } },
  { target: 80, weights: { E06: 10, E07: 15, E08: 15, E09: 20, E10: 15, E11: 15, E12: 10 } },
  { target: 84, weights: { E07: 10, E08: 15, E09: 20, E10: 20, E11: 20, E12: 15 } },
  { target: 90, weights: { E07: 5, E08: 10, E09: 20, E10: 20, E11: 25, E12: 20 } },
  { target: 96, weights: { E08: 5, E09: 20, E10: 20, E11: 25, E12: 30 } },
  { target: 102, weights: { E09: 15, E10: 20, E11: 30, E12: 35 } },
  { target: 110, weights: { E09: 10, E10: 20, E11: 30, E12: 40 } },
];

describe('stages.json v0.17 统一关卡规则', () => {
  it('S01–S03 统一 20:00/1200 s、B01 17:30 可选奖励目标、无分关修正与退役引用', () => {
    expect(stages.map((stage) => [stage.id, stage.map_id])).toEqual([['S01', 'M01'], ['S02', 'M02'], ['S03', 'M03']]);
    const serialized = JSON.stringify(stages);
    expect(serialized).not.toMatch(/B02|B03|EL02|EL03/);
    for (const stage of stages) {
      expect(stage).toMatchObject({
        time_limit_s: 1200,
        time_limit_mmss: '20:00',
        wave_count: 20,
        target_level: null,
        elite_id: 'EL01',
        boss_id: 'B01',
        boss: { id: 'B01', spawn_at_s: 1050, at_time: '17:30', optional_reward_target: true, clear_gate: false },
      });
      expect(stage.allowed_enemy_ids).toEqual(normalIds);
      expect(Object.values(stage.modifiers)).toEqual([1, 1, 1, 1, 1]);
      expect(stage.reward_multipliers).toEqual({ xp: 1, gold: 1 });
      expect(stage.start_clear_rule).toMatch(/20:00/);
      expect(stage.start_clear_rule).toMatch(/B01/);
      expect(stage.start_clear_rule).toMatch(/optional/);
      expect(stage.start_clear_rule).toMatch(/not required/);
      expect(stage.start_clear_rule).not.toMatch(/10:00|12:00|15:00|B02|B03/);
      expect(stage.quota_curve_base).toEqual(AUTHORITATIVE_MINUTES.map((minute) => minute.target));
      expect(stage.waves).toHaveLength(20);
      for (const [index, wave] of stage.waves.entries()) {
        const minute = AUTHORITATIVE_MINUTES[index]!;
        expect(wave.start_s, `${stage.id} minute ${index} start`).toBe(index * 60);
        expect(wave.end_s, `${stage.id} minute ${index} end`).toBe(index * 60 + 60);
        expect(wave.weights_pct, `${stage.id} ${index} minute weights`).toEqual(minute.weights);
        expect(Object.values(wave.weights_pct).reduce((sum, weight) => sum + weight, 0), `${stage.id} minute ${index} weight sum`).toBe(100);
        expect(wave.quota_segments, `${stage.id} minute ${index} quota`).toEqual([{ start_s: index * 60, end_s: index * 60 + 60, base_alive_target: minute.target }]);
      }
    }
    expect(stages[1]?.waves).toEqual(stages[0]?.waves);
    expect(stages[2]?.waves).toEqual(stages[0]?.waves);
  });

  it('统一事件时间线：3 普通/4 强化 EL01、4:00 固定 CHEST02、5 次 E03×6 阵形尖峰、17:30 可选 B01', () => {
    for (const stage of stages) {
      expect(stage.events, `${stage.id} total events`).toHaveLength(11);
      const elites = stage.events.filter((event) => event.type === 'elite_spawn');
      expect(elites.map((event) => ({ at_s: event.at_s, at_time: event.at_time, form: event.form, enemy_id: event.enemy_id, count: event.count }))).toEqual([
        { at_s: 180, at_time: '3:00', form: 'normal', enemy_id: 'EL01', count: 1 },
        { at_s: 240, at_time: '4:00', form: 'enhanced', enemy_id: 'EL01', count: 1 },
        { at_s: 420, at_time: '7:00', form: 'normal', enemy_id: 'EL01', count: 1 },
        { at_s: 660, at_time: '11:00', form: 'normal', enemy_id: 'EL01', count: 1 },
      ]);
      for (const elite of elites) expect(elite.chest_drop_on_defeat).toMatchObject({ chest_id: 'CHEST01', count: 1 });
      const formations = stage.events.filter((event) => event.type === 'formation_wave');
      expect(formations.map((event) => [event.at_s, event.at_time, event.enemy_id, event.count])).toEqual([
        [180, '3:00', 'E03', 6],
        [360, '6:00', 'E03', 6],
        [600, '10:00', 'E03', 6],
        [840, '14:00', 'E03', 6],
        [1020, '17:00', 'E03', 6],
      ]);
      for (const formation of formations) {
        expect(formation).toMatchObject({ window: { start_s: formation.at_s, end_s: formation.at_s + 20, window_s: 20 }, within_minute_quota: true, does_not_increase_alive_target: true });
      }
      const chests = stage.events.filter((event) => event.type === 'fixed_chest_spawn');
      expect(chests).toMatchObject([{ at_s: 240, at_time: '4:00', chest_id: 'CHEST02', count: 1, unconditional: true, dependent_on_elite_defeat: false }]);
      const bosses = stage.events.filter((event) => event.type === 'boss_spawn');
      expect(bosses).toMatchObject([{ at_s: 1050, at_time: '17:30', boss_id: 'B01', optional_reward_target: true, clear_gate: false }]);
    }
    expect(stages[1]?.events).toEqual(stages[0]?.events);
    expect(stages[2]?.events).toEqual(stages[0]?.events);
  });

  it('共享说明不再含旧 2:00/6:00 精英、B03/EL03 或 D−1:30 首领规则', () => {
    const shared = JSON.stringify(config.shared_rules);
    expect(shared).not.toMatch(/B02|B03|EL02|EL03|2:00 first|D−1:30|D-1:30|normal_elite_2_00/);
    expect(config.shared_rules.enemy_events.fixed_times).toMatch(/3:00 first normal elite/);
    expect(config.shared_rules.enemy_events.fixed_times).toMatch(/7:00 second normal elite/);
    expect(config.shared_rules.enemy_events.fixed_times).toMatch(/11:00 third normal elite/);
    expect(config.shared_rules.enemy_events.fixed_times).toMatch(/17:30 optional boss/);
    expect(config.shared_rules.enemy_events.chest_drops).toHaveProperty('normal_elite_3_00_7_00_11_00');
    expect(config.shared_rules.enemy_events.chest_drops).toHaveProperty('boss_17_30');
    expect(config.shared_rules.summon_rules).not.toMatch(/B03|EL03/);
  });
});
