/** 独立 QA：以 docs/02 权威表格为期望，与真实 config/*.json 交叉比对；不复刻实现。 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
const root = resolve(__dirname, '../../..');
const cfg = (name: string): any => JSON.parse(readFileSync(resolve(root, `config/${name}.json`), 'utf8'));
const doc = readFileSync(resolve(root, 'docs/02-属性与数值设计.md'), 'utf8').split(/\r?\n/);
function between(start: string, end: string): string[] { const a = doc.findIndex(l => l.startsWith(start)); const b = doc.findIndex((l, i) => i > a && l.startsWith(end)); expect(a, `找不到章节 ${start}`).toBeGreaterThanOrEqual(0); expect(b, `找不到章节 ${end}`).toBeGreaterThan(a); return doc.slice(a + 1, b); }
function cells(line: string): string[] { return line.split('|').slice(1, -1).map(s => s.trim()); }
function rows(block: string[], pattern: RegExp): string[][] { return block.filter(l => l.startsWith('|')).map(cells).filter(c => pattern.test(c[0] ?? '')); }
function num(s: string): number { const m = s.replace(/−/g, '-').match(/-?\d+(?:\.\d+)?/); if (!m) throw new Error(`无法从文档取值: ${s}`); return Number(m[0]); }
const close = (a: number, b: number) => expect(a).toBeCloseTo(b, 6);

describe('QA config × docs/02 权威表交叉检查', () => {
  it('目录数量与配置数组一致：17基础+17进化、12被动、18敌人、6英雄、3关卡、3地图、36成就，ID唯一', () => {
    const weapons = cfg('weapons').weapons as any[]; const passives = cfg('passives').passives as any[]; const enemies = cfg('enemies').enemies as any[];
    const stages = cfg('stages').stages as any[]; const maps = cfg('maps').maps as any[]; const heroes = cfg('heroes').heroes as any[]; const ach = cfg('achievements').achievements as any[];
    expect(weapons.filter(w => w.form === 'base').map(w => w.id).sort()).toEqual(Array.from({length:17}, (_,i) => `W${String(i+1).padStart(2,'0')}`));
    expect(weapons.filter(w => w.form === 'evolved').map(w => w.id).sort()).toEqual(Array.from({length:17}, (_,i) => `WE${String(i+1).padStart(2,'0')}`));
    expect(passives).toHaveLength(12); expect(passives.filter(p => p.kind === 'general')).toHaveLength(8); expect(passives.filter(p => p.kind === 'exclusive')).toHaveLength(4);
    // config keeps stable historical IDs (EL02/EL03/B02/B03 are disabled by docs/02 v0.17); only EL01/B01 are active in stages.
    expect(enemies).toHaveLength(18); expect(enemies.filter(e => e.tier === 'normal')).toHaveLength(12); expect(enemies.filter(e => e.tier === 'elite')).toHaveLength(3); expect(enemies.filter(e => e.tier === 'boss')).toHaveLength(3);
    expect(stages.map(s => s.id)).toEqual(['S01','S02','S03']); expect(stages.map(s => s.map_id)).toEqual(['M01','M02','M03']);
    expect(maps.map(m => m.id)).toEqual(['M01','M02','M03']); expect(heroes.map(h => h.id)).toEqual(['C01','C02','C03','C04','C05','C06']);
    expect(ach).toHaveLength(36); expect(ach.filter(a => a.hidden_before_unlock).map(a => a.id), 'docs/08 36项仅A30隐藏').toEqual(['A30']);
    for (const [name, list] of Object.entries({weapons, passives, enemies, stages, maps, heroes, ach})) expect(new Set(list.map(x => x.id)).size, `${name} ID 重复`).toBe(list.length);
  });

  it('17基础武器 D1/冷却 与 docs/02 §3.2 每行逐项相等', () => {
    const conf = cfg('weapons').weapons as any[]; const docRows = rows(between('### 3.2 基础武器 L1 数据', '### 3.3 基础武器里程碑'), /^W\d\d$/);
    expect(docRows).toHaveLength(17); let checked = 0;
    for (const r of docRows) { const w = conf.find(x => x.id === r[0]); expect(w, `weapons.json 缺失${r[0]}`).toBeDefined(); expect(w.form).toBe('base'); close(w.levels[0].base_damage, num(r[1])); close(w.levels[0].cooldown_seconds, num(r[2])); checked++; }
    expect(checked).toBe(17);
  });

  it('17进化武器伤害/冷却与 docs/02 §3.4 每行逐项相等且为单等级', () => {
    const conf = cfg('weapons').weapons as any[]; const docRows = rows(between('### 3.4 进化武器数据', '## 4. 敌人数值'), /^WE\d\d$/);
    expect(docRows).toHaveLength(17); let checked = 0;
    for (const r of docRows) { const w = conf.find(x => x.id === r[0]); expect(w, `weapons.json 缺失${r[0]}`).toBeDefined(); expect(w.form).toBe('evolved'); expect(w.level_cap).toBe(1); expect(w.levels).toHaveLength(1); close(w.levels[0].base_damage, num(r[2])); close(w.levels[0].cooldown_seconds, num(r[3])); checked++; }
    expect(checked).toBe(17);
  });

  it('普通12/现行精英EL01/BossB01 基础生命、伤害、移速、护甲、经验、金币与 docs/02 §4 逐项相等', () => {
    const conf = cfg('enemies').enemies as any[];
    const normal = rows(between('### 4.1 普通敌人', '### 4.2 精英'), /^E\d\d$/); expect(normal).toHaveLength(12);
    for (const r of normal) { const e = conf.find(x => x.id === r[0])!; expect(e, `缺敌人${r[0]}`).toBeDefined(); const b = e.base_stats; close(b.hp, num(r[1])); close(b.damage, num(r[2])); close(b.move_speed_px_s, num(r[3])); close(b.armor, num(r[4])); close(b.xp, num(r[5])); const m = r[6].match(/(\d+)%\s*\/\s*(\d+)/)!; expect(m).not.toBeNull(); expect(b.gold_drop.chance_pct).toBe(Number(m[1])); expect(b.gold_drop.amount).toBe(Number(m[2])); }
    const elite = rows(between('### 4.2 精英', '### 4.3 Boss'), /^EL\d\d$/); expect(elite).toHaveLength(1); expect(elite.map(r => r[0])).toEqual(['EL01']);
    for (const r of elite) { const e = conf.find(x => x.id === r[0])!; expect(e).toBeDefined(); const b = e.base_stats; close(b.hp, num(r[1])); close(b.damage, num(r[2])); close(b.move_speed_px_s, num(r[3])); close(b.armor, num(r[4])); close(b.xp, num(r[5])); close(b.gold_drop.amount, num(r[6])); expect(b.gold_drop.chance_pct).toBe(100); }
    const boss = rows(between('### 4.3 Boss', '## 5. 掉落、拾取与宝箱'), /^B\d\d$/); expect(boss).toHaveLength(1); expect(boss.map(r => r[0])).toEqual(['B01']);
    for (const r of boss) { const e = conf.find(x => x.id === r[0])!; expect(e).toBeDefined(); const b = e.base_stats; close(b.hp, num(r[2])); close(b.damage, num(r[3])); close(b.move_speed_px_s, num(r[4])); close(b.armor, num(r[5])); close(b.xp, num(r[6])); close(b.gold_drop.amount, num(r[7])); expect(b.gold_drop.chance_pct).toBe(100); }
  });

  it('P01–P08 每级累计效果与 docs/02 §7.1 的表一致（含P06数量、P07冷却）', () => {
    const conf = cfg('passives').passives as any[]; const docRows = rows(between('### 7.1 被动道具 P01–P08', 'P06 的数量加成是累加的'), /^P\d\d$/);
    expect(docRows).toHaveLength(8);
    for (const r of docRows) { const p = conf.find(x => x.id === r[0])!; expect(p).toBeDefined(); expect(p.levels).toHaveLength(4);
      for (let i = 0; i < 4; i++) { const eff = p.levels[i].effects as any[]; const col = r[2 + i];
        const percent = col.match(/[+−-]\s*(\d+)%/); expect(percent, `${r[0]} L${i+1}文档百分比`).not.toBeNull();
        const isP06 = r[0] === 'P06'; const isP07 = r[0] === 'P07';
        const primary = eff.find(e => e.attribute === (isP06 ? 'ATTR_DURATION' : isP07 ? 'ATTR_COOLDOWN' : eff[0].attribute));
        expect(primary, `${r[0]} L${i+1}主效果`).toBeDefined();
        const expectedMagnitude = Number(percent![1]) / 100;
        expect(Math.abs(Number(primary.value)), `${r[0]} L${i+1} ${col}`).toBeCloseTo(expectedMagnitude, 8);
        if (isP06) { const amt = eff.find(e => e.attribute === 'ATTR_AMOUNT'); expect(amt, 'P06 L' + (i+1) + '数量').toBeDefined(); expect(amt.operation).toBe('add_flat'); expect(amt.value).toBe([1,1,2,2][i]); }
      }
    }
  });

  it('S01–S03 时限/地图/统一修正与可选 Boss 时刻沿用 docs/02 §6 表（v0.17 仅主题差异）', () => {
    const conf = cfg('stages').stages as any[];
    const docRows = rows(between('## 6. 关卡数值与目标', '## 7. 成长数值'), /^S\d\d$/); expect(docRows).toHaveLength(3);
    expect(docRows.map(r => r[0])).toEqual(['S01','S02','S03']);
    for (const r of docRows) {
      const s = conf.find(x => x.id === r[0])!; expect(s, `stages.json 缺失${r[0]}`).toBeDefined();
      expect(s.map_id, `${r[0]}地图`).toBe(r[1]);
      const dm = r[2].match(/^(\d+)s\s*\/\s*(\d+):(\d+)$/); expect(dm, `${r[0]}时限列: ${r[2]}`).not.toBeNull();
      const seconds = Number(dm![1]); expect(seconds).toBe(Number(dm![2]) * 60 + Number(dm![3]));
      expect(s.time_limit_s, `${r[0]}时限`).toBe(seconds); expect(s.time_limit_s, `${r[0]} v0.17 统一20分钟`).toBe(1200);
      // docs/02 §6 v0.17: no per-stage target level or multipliers; S02/S03 say 同上.
      expect(r[3]).toBe('无此设定'); expect(s.target_level ?? null).toBeNull();
      const modified = r[4] === '同上' ? docRows[0][4] : r[4];
      expect(modified, `${r[0]}统一×1.00修正`).toMatch(/×1\.00/);
      expect(s.modifiers.enemy_hp_multiplier).toBe(1); expect(s.modifiers.enemy_damage_multiplier).toBe(1);
      expect(s.modifiers.enemy_move_speed_multiplier).toBe(1); expect(s.modifiers.xp_multiplier).toBe(1); expect(s.modifiers.gold_multiplier).toBe(1);
      expect(s.reward_multipliers).toEqual({ xp: 1, gold: 1 });
      const enc = r[5] === '同上' ? docRows[0][5] : r[5];
      expect(enc, `${r[0]}可用编成与Boss列`).toContain('E01–E12'); expect(enc).toContain('EL01'); expect(enc).toContain('B01');
      expect(s.elite_id, `${r[0]}精英`).toBe('EL01');
      expect(s.boss.id, `${r[0]}Boss`).toBe('B01'); expect(s.boss_id).toBe('B01');
      expect(s.boss.spawn_at_s, `${r[0]}Boss时刻`).toBe(17 * 60 + 30); expect(s.boss.spawn_at_s).toBe(1050);
    }
    // v0.17 DEC-32: all three stages share duration, timeline, wave table and multipliers.
    for (const get of [(s: any) => s.time_limit_s, (s: any) => JSON.stringify(s.modifiers), (s: any) => JSON.stringify(s.waves), (s: any) => JSON.stringify(s.events)]) expect(new Set(conf.map(get)).size).toBe(1);
  });
});
