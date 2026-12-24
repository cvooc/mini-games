/** 配置一致性回归：关卡中的敌人引用必须使用 enemies.json 的权威稳定 ID（两段前导零）。 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const root = resolve(__dirname, '../../..');
const cfg = <T>(name: string): T => JSON.parse(readFileSync(resolve(root, `config/${name}.json`), 'utf8')) as T;

type EnemyTier = 'normal' | 'elite' | 'boss';
interface EnemyConfig { enemies: { id: string; tier: EnemyTier }[]; }
interface StageEvent { id: string; type: string; enemy_id?: string; elite_id?: string; boss_id?: string; }
interface StageWave { weights_pct: Record<string, number>; }
interface StageConfig {
  stages: {
    id: string;
    map_id: string;
    allowed_enemy_ids: string[];
    elite_id: string;
    boss_id: string;
    boss: { id: string };
    waves: StageWave[];
    events: StageEvent[];
  }[];
}
interface MapConfig { maps: { id: string }[]; }

const enemies = cfg<EnemyConfig>('enemies').enemies;
const stages = cfg<StageConfig>('stages').stages;
const maps = cfg<MapConfig>('maps').maps;
const idsByTier = (tier: EnemyTier): string[] => enemies.filter((enemy) => enemy.tier === tier).map((enemy) => enemy.id);
const normalIds = idsByTier('normal');
const eliteIds = idsByTier('elite');
const bossIds = idsByTier('boss');
const allEnemyIds = new Set(enemies.map((enemy) => enemy.id));

describe('config 一致性：stages × enemies / maps', () => {
  it('allowed_enemy_ids 与权威普通敌人 E01–E12 一致，无重复或非补零 ID', () => {
    const canonicalNormals = Array.from({ length: 12 }, (_, index) => `E${String(index + 1).padStart(2, '0')}`);
    expect(normalIds).toEqual(canonicalNormals);
    expect(stages.map((stage) => stage.id)).toEqual(['S01', 'S02', 'S03']);
    for (const stage of stages) {
      expect(new Set(stage.allowed_enemy_ids).size, `${stage.id} allowed_enemy_ids 重复`).toBe(stage.allowed_enemy_ids.length);
      expect(stage.allowed_enemy_ids, `${stage.id} allowed_enemy_ids 必须为权威普通敌人 ID`).toEqual(normalIds);
    }
  });

  it('精英、Boss、波次权重与事件引用均指向合法且分级匹配的敌人 ID', () => {
    const mapIds = new Set(maps.map((map) => map.id));
    const canonicalPatterns: Record<EnemyTier, RegExp> = { normal: /^E\d{2}$/, elite: /^EL\d{2}$/, boss: /^B\d{2}$/ };
    for (const [tier, ids] of [['normal', normalIds], ['elite', eliteIds], ['boss', bossIds]] as const) {
      for (const id of ids) expect(id, `${tier} 敌人 ID 必须补零为两段格式`).toMatch(canonicalPatterns[tier]);
    }
    for (const stage of stages) {
      expect(mapIds.has(stage.map_id), `${stage.id} map_id=${stage.map_id} 不存在于 maps.json`).toBe(true);
      expect(allEnemyIds.has(stage.elite_id), `${stage.id} elite_id=${stage.elite_id}`).toBe(true);
      expect(eliteIds, `${stage.id} elite_id 必须引用精英敌人`).toContain(stage.elite_id);
      expect(stage.boss_id, `${stage.id} boss_id 必须与 boss.id 一致`).toBe(stage.boss.id);
      expect(allEnemyIds.has(stage.boss_id), `${stage.id} boss_id=${stage.boss_id}`).toBe(true);
      expect(bossIds, `${stage.id} boss_id 必须引用 Boss 敌人`).toContain(stage.boss_id);
      expect(stage.waves.length, `${stage.id} 波次`).toBeGreaterThan(0);
      for (const [index, wave] of stage.waves.entries()) {
        expect(Object.keys(wave.weights_pct).length, `${stage.id} waves[${index}] 空权重`).toBeGreaterThan(0);
        for (const enemyId of Object.keys(wave.weights_pct)) {
          expect(stage.allowed_enemy_ids, `${stage.id} waves[${index}] 权重引用 ${enemyId} 不在 allowed_enemy_ids`).toContain(enemyId);
        }
      }
      for (const event of stage.events) {
        const where = `${stage.id} events[${event.id}]`;
        if (event.enemy_id !== undefined) {
          expect(allEnemyIds.has(event.enemy_id), `${where} enemy_id=${event.enemy_id} 不存在于 enemies.json`).toBe(true);
          if (event.type === 'elite_spawn') expect(eliteIds, `${where} enemy_id 必须为精英`).toContain(event.enemy_id);
          if (event.type === 'formation_wave') expect(stage.allowed_enemy_ids, `${where} enemy_id 必须为可用普通敌人`).toContain(event.enemy_id);
        }
        if (event.elite_id !== undefined) expect(eliteIds, `${where} elite_id`).toContain(event.elite_id);
        if (event.boss_id !== undefined) {
          expect(allEnemyIds.has(event.boss_id), `${where} boss_id=${event.boss_id} 不存在于 enemies.json`).toBe(true);
          expect(bossIds, `${where} boss_id 必须为 Boss`).toContain(event.boss_id);
        }
      }
    }
  });
});
