/**
 * Config adapter regression tests (task-12).
 * Real config/*.json is the product input. These tests prove every section is consumed rather than
 * silently falling back to the built-in tables, and that invalid supplied sections fail loudly.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  createSimContent, createSimContentFromConfig, BUILT_WEAPONS, BUILT_HEROES, BUILT_PASSIVES, BUILT_ENEMIES,
  ContentConfigError, type SimContentSources,
} from '../../../cocos/time-survival/assets/scripts/core/sim/content';
import { createRunSimulation, type SimulationHandle } from '../../../cocos/time-survival/assets/scripts/core/sim/index';

const projectRoot = resolve(__dirname, '../../..');
function load(name: string): any { return JSON.parse(readFileSync(resolve(projectRoot, `config/${name}.json`), 'utf8')); }
function clone<T>(value: T): T { return JSON.parse(JSON.stringify(value)) as T; }
// Raw config JSON is untyped input to the adapter; `any` keeps assertions on its snake_case fields type-safe.
function realSources(): any {
  return { weapons: load('weapons'), passives: load('passives'), enemies: load('enemies'), stages: load('stages'), maps: load('maps'), heroes: load('heroes'), items: load('items') };
}
function simWith(content: ReturnType<typeof createSimContent>, stageId = 'S01', heroId = 'C01'): SimulationHandle {
  return createRunSimulation({ seed: 0x0c0f16, stageId, heroId, content });
}
function expectConfigError(fn: () => unknown, pathPart: string, messagePart?: string): void {
  try { fn(); } catch (error) {
    expect(error).toBeInstanceOf(ContentConfigError);
    const err = error as ContentConfigError;
    expect(err.name).toBe('ContentConfigError');
    expect(err.path).toContain(pathPart);
    expect(err.message).toContain('[content-config]');
    if (messagePart !== undefined) expect(err.message).toContain(messagePart);
    return;
  }
  throw new Error('Expected ContentConfigError containing path ' + pathPart);
}

describe('createSimContent real config ingestion', () => {
  const sources = realSources();
  const content = createSimContent(sources);

  it('loads every authoritative section with real counts', () => {
    expect(Object.keys(content.weapons).sort()).toEqual([...Array.from({ length: 17 }, (_, i) => 'W' + String(i + 1).padStart(2, '0')), ...Array.from({ length: 17 }, (_, i) => 'WE' + String(i + 1).padStart(2, '0'))].sort());
    expect(Object.keys(content.passives).sort()).toEqual(['P01','P02','P03','P04','P05','P06','P07','P08','SI01','SI02','SI03','SI04']);
    expect(Object.keys(content.enemies).sort()).toEqual(['B01','B02','B03','E01','E02','E03','E04','E05','E05_MINI','E06','E07','E08','E09','E10','E11','E12','EL01','EL02','EL03']);
    expect(Object.keys(content.stages).sort()).toEqual(['S01','S02','S03']);
    expect(Object.keys(content.maps).sort()).toEqual(['M01','M02','M03']);
    expect(Object.keys(content.heroes).sort()).toEqual(['C01','C02','C03','C04','C05','C06']);
    expect(Object.keys(content.items).sort()).toEqual(['ITEM01','ITEM02','ITEM03','ITEM04','ITEM05','ITEM06']);
    expect(content.itemsConfig).toBeDefined();
    expect(content.itemsConfig!.chests).toHaveLength(2);
    expect(content.itemsConfig!.mapObjects).toHaveLength(4);
    expect(Object.keys(content.itemsConfig!.enemyDropTables ?? {})).toHaveLength(18);
    expect(createSimContentFromConfig).toBe(createSimContent);
  });

  it('weapons: maps every base/evolved level table and evolution pair from config', () => {
    expect(sources.weapons!.weapons).toHaveLength(34);
    for (const raw of sources.weapons!.weapons) {
      const def = content.weapons[raw.id];
      expect(def.source, raw.id).toBe('config');
      expect(def.nameKey, raw.id).toBe(raw.name_key);
      expect(def.evolved, raw.id).toBe(raw.form === 'evolved');
      expect(def.maxLevel, raw.id).toBe(raw.form === 'evolved' ? 0 : raw.level_cap);
      expect(def.levels?.map((x: any) => x.level), raw.id).toEqual(raw.levels.map((x: any) => x.level));
      raw.levels.forEach((level: any, index: number) => {
        expect(def.levels![index].baseDamage, raw.id + ' L' + level.level).toBe(level.base_damage);
        expect(def.levels![index].cooldownSeconds, raw.id + ' L' + level.level).toBe(level.cooldown_seconds);
      });
      expect(def.damage, raw.id).toBe(raw.levels[0].base_damage);
      expect(def.cooldown, raw.id).toBe(raw.levels[0].cooldown_seconds);
      if (raw.form === 'base') expect(def.levels, raw.id).toHaveLength(raw.level_cap);
      else expect(def.levels, raw.id).toHaveLength(1);
      for (const pair of sources.weapons!.evolution_pairs) {
        if (pair.base_weapon_id === raw.id) expect(def.evolvesTo, raw.id).toBe(pair.evolved_weapon_id);
        if (pair.evolved_weapon_id === raw.id) { expect(def.evolvesFrom, raw.id).toBe(pair.base_weapon_id); expect(content.weapons[pair.base_weapon_id].evolvesTo, raw.id).toBe(raw.id); }
      }
    }
    // CHAIN is W09-line only; WE10's raw CHAIN tag means chain-fire and must not inherit W09 scaling.
    expect(content.weapons.W10.configTags).not.toContain('CHAIN');
    expect(content.weapons.WE10.configTags).toContain('CHAIN');
    expect(content.weapons.W10.tags).not.toContain('CHAIN');
    expect(content.weapons.W10.tags).toContain('GUN');
    expect(content.weapons.W09.tags).toContain('CHAIN');
    expect(content.weapons.WE09.tags).toContain('CHAIN');
    expect(content.weapons.WE10.tags).not.toContain('CHAIN');
    expect(content.weapons.WE10.tags).toContain('GUN');
    expect(content.weapons.W01.evolveWith).toEqual(['P01']);
    expect(content.weapons.W09.evolveWith).toEqual(['SI01','SI02','SI03','SI04']);
    expect(content.weapons.W09.evolveAny).toBe(true);
    expect(content.weapons.WE01.evolvesFrom).toBe('W01');
    expect(content.weapons.W01.params).toEqual(sources.weapons!.weapons.find((w: any) => w.id === 'W01').params);
  });

  it('passives: maps general attributes and exclusive local channels for all 12 cards and levels', () => {
    expect(sources.passives!.passives).toHaveLength(12);
    const effectsByPassive: Record<string, string[]> = { P01: ['might'], P02: ['projectileSpeed'], P03: ['area'], P04: ['luck'], P05: ['duration'], P06: ['durationAmount'], P07: ['cooldown'], P08: ['greed'], SI01: ['w09Damage'], SI02: ['w09Area'], SI03: ['w09ProjSpeed'], SI04: ['w09Cooldown'] };
    for (const raw of sources.passives!.passives) {
      const def = content.passives[raw.id];
      expect(def.source, raw.id).toBe('config');
      expect(def.kind, raw.id).toBe(raw.kind);
      expect(def.exclusive, raw.id).toBe(raw.kind === 'exclusive');
      expect(def.effect, raw.id).toBe(effectsByPassive[raw.id][0]);
      expect(def.maxLevel, raw.id).toBe(raw.level_cap);
      expect(def.pairing, raw.id).toEqual(raw.pairing);
      expect(def.levels?.map((x: any) => x.level), raw.id).toEqual(raw.levels.map((x: any) => x.level));
      raw.levels.forEach((level: any, index: number) => {
        expect(def.levels![index].effects, raw.id + ' L' + level.level).toEqual(level.effects);
      });
    }
    expect(content.passives.P01.levels![0].effects[0].value).toBeCloseTo(0.1, 9);
    expect(content.passives.P07.levels![3].effects[0]).toMatchObject({ attribute: 'ATTR_COOLDOWN', operation: 'add_cooldown_reduction', value: 0.24 });
    expect(content.passives.SI01.levels![3].effects[0]).toMatchObject({ channel: 'damage_multiplier', value: 1.4, per_level_term: 0.1 });
    expect(content.passives.SI04.levels![0].effects[0].channel).toBe('cooldown_multiplier');
    expect(content.passives.P06.levels![2].effects.map((x: any) => x.attribute)).toEqual(['ATTR_DURATION', 'ATTR_AMOUNT']);
  });

  it('enemies: maps all 18 base stat blocks, tiers, behavior tags and drops; keeps split-child template', () => {
    expect(sources.enemies!.enemies).toHaveLength(18);
    for (const raw of sources.enemies!.enemies) {
      const def = content.enemies[raw.id];
      const bs = raw.base_stats;
      expect(def.source, raw.id).toBe('config');
      expect(def.nameKey, raw.id).toBe(raw.display_name_key);
      expect(def.category, raw.id).toBe(raw.tier);
      expect(def.tier, raw.id).toBe(raw.tier);
      expect(def.hp, raw.id).toBe(bs.hp);
      expect(def.damage, raw.id).toBe(bs.damage);
      expect(def.speed, raw.id).toBe(bs.move_speed_px_s);
      expect(def.armor, raw.id).toBe(bs.armor);
      expect(def.xp, raw.id).toBe(bs.xp);
      expect(def.goldAmount, raw.id).toBe(bs.gold_drop.amount);
      expect(def.goldChance, raw.id).toBe(bs.gold_drop.type === 'guaranteed' ? 1 : bs.gold_drop.chance_pct / 100);
      expect(def.goldDrop, raw.id).toEqual({ type: bs.gold_drop.type, chancePct: bs.gold_drop.chance_pct, amount: bs.gold_drop.amount });
      expect(def.behaviorTags, raw.id).toEqual(raw.behavior_tags);
      expect(def.behaviors, raw.id).toEqual(raw.behaviors);
      expect(def.telegraph, raw.id).toEqual(raw.telegraph);
      expect(def.appearsInStages, raw.id).toEqual(raw.appears_in_stages);
      expect(def.sizeClass, raw.id).toBe(raw.size_class);
      expect(def.behavior, raw.id).toBeTruthy();
      expect(def.radius, raw.id).toBeGreaterThan(0);
      if (raw.collision_radius_px === null) { expect(def.collisionRadiusPx, raw.id).toBeNull(); } else { expect(def.radius, raw.id).toBe(raw.collision_radius_px); }
    }
    expect(content.enemies.E01).toMatchObject({ hp: 18, damage: 8, speed: 55, armor: 0, xp: 1, behavior: 'chase', category: 'normal' });
    expect(content.enemies.EL01).toMatchObject({ hp: 180, damage: 16, speed: 60, armor: 2, xp: 20, category: 'elite', behavior: 'elite-aoe' });
    expect(content.enemies.B02).toMatchObject({ hp: 4200, damage: 28, speed: 55, armor: 5, xp: 200, category: 'boss', behavior: 'boss-b02' });
    expect(content.enemies.E05_MINI).toBeDefined();
    expect(content.enemies.E05_MINI.source).not.toBe('config');
    expect(content.enemies.E05_MINI.hp).toBe(8);
  });

  it('stages: maps timeline, boss/chest/elite/formation events, quota rows, weights and modifiers from config', () => {
    expect(sources.stages!.stages).toHaveLength(3);
    for (const raw of sources.stages!.stages) {
      const def = content.stages[raw.id];
      expect(def.source, raw.id).toBe('config');
      expect(def.mapId, raw.id).toBe(raw.map_id);
      expect(def.displayNameKey, raw.id).toBe(raw.display_name_key);
      expect(def.duration, raw.id).toBe(raw.time_limit_s);
      expect(def.bossId, raw.id).toBe(raw.boss.id);
      expect(def.bossTime, raw.id).toBe(raw.boss.spawn_at_s);
      // v0.17 DEC-32: unified 20:00 stages; B01 is an optional reward target at 17:30.
      expect(def.duration, raw.id).toBe(1200);
      expect(def.bossTime, raw.id).toBe(1050);
      expect(def.bossTime, raw.id).toBe(raw.time_limit_s - 150);
      expect(def.eliteId, raw.id).toBe(raw.elite_id);
      expect(def.modifiers, raw.id).toEqual({ hp: raw.modifiers.enemy_hp_multiplier, damage: raw.modifiers.enemy_damage_multiplier, speed: raw.modifiers.enemy_move_speed_multiplier, xp: raw.modifiers.xp_multiplier, gold: raw.modifiers.gold_multiplier });
      expect(def.rewardMultipliers, raw.id).toEqual(raw.reward_multipliers);
      expect(def.allowedEnemyIds, raw.id).toEqual(raw.allowed_enemy_ids);
      // v0.17 removes per-stage target levels: a null config field leaves the optional runtime field absent.
      expect(raw.target_level, raw.id).toBeNull();
      expect(def.targetLevel, raw.id).toBeUndefined();
      expect(def.quotaCurveBase, raw.id).toEqual(raw.quota_curve_base);
      expect(def.quotaCurveNote, raw.id).toBe(raw.quota_curve_note);
      expect(def.events, raw.id).toEqual(raw.events);
      const normalElites = raw.events.filter((e: any) => e.type === 'elite_spawn' && e.form === 'normal').map((e: any) => e.at_s).sort((a: number, b: number) => a - b);
      expect(def.eliteTimes, raw.id).toEqual(normalElites);
      expect(def.enhancedEliteTime, raw.id).toBe(raw.events.find((e: any) => e.type === 'elite_spawn' && e.form === 'enhanced').at_s);
      expect(def.chestTime, raw.id).toBe(raw.events.find((e: any) => e.type === 'fixed_chest_spawn').at_s);
      expect(def.chestTime, raw.id).toBe(240);
      expect(def.enhancedEliteTime, raw.id).toBe(240);
      const formationEvents = raw.events.filter((e: any) => e.type === 'formation_wave');
      expect(def.scripted, raw.id).toHaveLength(formationEvents.length);
      formationEvents.forEach((ev: any, i: number) => {
        const expectedCounts: Record<string, number> = {}; let expectedTotal = 0;
        if (ev.enemy_id !== undefined) { expectedCounts[ev.enemy_id] = ev.count ?? 1; expectedTotal = ev.count ?? 1; }
        for (const g of ev.enemies ?? ev.spawn_groups ?? []) { expectedCounts[g.enemy_id] = (expectedCounts[g.enemy_id] ?? 0) + (g.count ?? 1); expectedTotal += g.count ?? 1; }
        const actualCounts: Record<string, number> = {};
        for (const id of def.scripted[i].ids) actualCounts[id] = (actualCounts[id] ?? 0) + 1;
        expect(def.scripted[i], raw.id).toMatchObject({ from: ev.window.start_s, to: ev.window.end_s });
        expect(def.scripted[i].ids, raw.id).toHaveLength(expectedTotal);
        expect(actualCounts, raw.id).toEqual(expectedCounts);
      });
      const expectedRows: any[] = [];
      for (const wave of raw.waves) for (const seg of wave.quota_segments) expectedRows.push({ start: seg.start_s, end: seg.end_s, target: seg.base_alive_target, weights: wave.weights_pct });
      expect(def.waves, raw.id).toEqual(expectedRows);
    }
    // v0.17 DEC-32: S01-S03 share one 20-minute timeline and the same 20-row wave table; stage differences are theme-only.
    const scripted = [180, 360, 600, 840, 1020].map(from => ({ from, to: from + 20, ids: ['E03','E03','E03','E03','E03','E03'] }));
    for (const id of ['S01', 'S02', 'S03']) {
      expect(content.stages[id].waves, id).toHaveLength(20);
      expect(content.stages[id].scripted, id).toEqual(scripted);
      expect(content.stages[id].eliteTimes, id).toEqual([180, 420, 660]);
      expect(content.stages[id].eliteId, id).toBe('EL01');
      expect(content.stages[id].enhancedEliteTime, id).toBe(240);
      expect(content.stages[id].chestTime, id).toBe(240);
      expect(content.stages[id].bossId, id).toBe('B01');
      expect(content.stages[id].bossTime, id).toBe(1050);
      expect(content.stages[id].modifiers, id).toEqual({ hp: 1, damage: 1, speed: 1, xp: 1, gold: 1 });
      expect(content.stages[id].rewardMultipliers, id).toEqual({ xp: 1, gold: 1 });
    }
    expect(content.stages.S01.waves[0]).toMatchObject({ start: 0, end: 60, target: 8, weights: { E01: 70, E02: 30 } });
    expect(content.stages.S03.waves[19]).toMatchObject({ start: 1140, end: 1200, target: 110, weights: { E09: 10, E10: 20, E11: 30, E12: 40 } });
  });

  it('maps: maps world, spawn, walkable/blocked rectangles, solid shapes and destructible/interactive objects', () => {
    expect(sources.maps!.maps).toHaveLength(3);
    for (const raw of sources.maps!.maps) {
      const def = content.maps[raw.id];
      expect(def.source, raw.id).toBe('config');
      expect({ width: def.width, height: def.height, infinite: def.infinite }, raw.id).toEqual({ width: raw.world.width, height: raw.world.height, infinite: raw.world.infinite });
      expect(def.infinite, raw.id).toBe(true);
      expect({ x: def.spawnX, y: def.spawnY }, raw.id).toEqual({ x: raw.spawn.x, y: raw.spawn.y });
      expect(def.walkableRects, raw.id).toEqual(raw.walkable_geometry.regions.map((r: any) => ({ x: r.x, y: r.y, w: r.width, h: r.height })));
      const blocked: any[] = []; for (const region of raw.walkable_geometry.blocked_regions ?? []) for (const r of region.rects) blocked.push({ x: r.x, y: r.y, w: r.width, h: r.height });
      expect(def.blockedRects, raw.id).toEqual(blocked);
      expect(def.collisionModel, raw.id).toEqual(raw.collision);
      expect(def.camera, raw.id).toEqual(raw.camera);
      expect(def.spawnEdges, raw.id).toEqual(raw.spawn_edges);
      expect(def.themeTokens, raw.id).toEqual(raw.theme_tokens);
      expect(def.streamingDecor, raw.id).toEqual({
        enabled: raw.streaming_decor.enabled, cellPx: raw.streaming_decor.cell_px, densityPct: raw.streaming_decor.density_pct,
        jitterPct: raw.streaming_decor.jitter_pct, radiusPx: raw.streaming_decor.radius_px, spawnClearPx: raw.streaming_decor.spawn_clear_px,
        streamMarginPx: raw.streaming_decor.stream_margin_px, removeMarginPx: raw.streaming_decor.remove_margin_px,
      });
      const solids = raw.collision.solid_obstacles;
      const countObjects = (key: string) => raw.objects[key]?.count ?? 0;
      // Each MO03 position contributes a solid body obstacle plus its trigger-platform obstacle.
      const expectedTotal = raw.collision.solid_obstacles.length + countObjects('MO01') + countObjects('MO02') + countObjects('MO03') * 2 + countObjects('MO04');
      expect(def.obstacles, raw.id).toHaveLength(expectedTotal);
      expect(def.obstacles.filter((o: any) => o.typeId === 'obstacle').length, raw.id).toBe(solids.length + countObjects('MO03'));
      expect(def.obstacles.filter((o: any) => o.typeId === 'MO01').length, raw.id).toBe(countObjects('MO01'));
      expect(def.obstacles.filter((o: any) => o.typeId === 'MO02').length, raw.id).toBe(countObjects('MO02'));
      expect(def.obstacles.filter((o: any) => o.typeId === 'MO03').length, raw.id).toBe(countObjects('MO03'));
      expect(def.obstacles.filter((o: any) => o.typeId === 'MO04').length, raw.id).toBe(countObjects('MO04'));
      for (const o of def.obstacles) {
        expect(Number.isFinite(o.x) && Number.isFinite(o.y) && Number.isFinite(o.r), raw.id + ' obstacle coords').toBe(true);
        expect(o.x >= 0 && o.x <= def.width && o.y >= 0 && o.y <= def.height, raw.id + ' obstacle in bounds').toBe(true);
        if (o.typeId === 'obstacle') { expect(o.solid).toBe(true); expect(o.destructible).toBe(false); }
        if (o.typeId === 'MO01') { expect(o).toMatchObject({ r: 14, hp: 20, solid: false, destructible: true }); }
        if (o.typeId === 'MO02') { expect(o).toMatchObject({ r: 16, hp: 30, solid: false, destructible: true }); }
        if (o.typeId === 'MO03') { expect(o).toMatchObject({ r: 60, hp: 0, solid: false, destructible: false }); }
        if (o.typeId === 'MO04') { expect(o).toMatchObject({ r: 70, hp: 0, solid: false, destructible: false }); }
      }
    }
    // v0.17 DEC-29: all three maps are infinite open ground. The one walkable rect is a local reference patch only.
    const expectedStreaming = { enabled: true, cellPx: 400, densityPct: 40, jitterPct: 22, radiusPx: 22, spawnClearPx: 240, streamMarginPx: 900, removeMarginPx: 1100 };
    expect(content.maps.M01).toMatchObject({ width: 3600, height: 2400, spawnX: 1800, spawnY: 1260, infinite: true, streamingDecor: expectedStreaming });
    expect(content.maps.M01.walkableRects).toEqual([{ x: 0, y: 0, w: 3600, h: 2400 }]);
    expect(content.maps.M01.obstacles).toHaveLength(0);
    expect(content.maps.M02).toMatchObject({ width: 4000, height: 2600, spawnX: 2000, spawnY: 1300, infinite: true, streamingDecor: expectedStreaming });
    expect(content.maps.M02.walkableRects).toEqual([{ x: 0, y: 0, w: 4000, h: 2600 }]);
    expect(content.maps.M02.obstacles).toHaveLength(0);
    expect(content.maps.M03).toMatchObject({ width: 3600, height: 3600, spawnX: 1800, spawnY: 3380, infinite: true, streamingDecor: expectedStreaming });
    expect(content.maps.M03.walkableRects).toEqual([{ x: 0, y: 0, w: 3600, h: 3600 }]);
    expect(content.maps.M03.blockedRects).toHaveLength(0);
    expect(content.maps.M03.obstacles).toHaveLength(7);
    // MO03 gameplay center is the trigger platform center; the circular body is a separate solid obstacle.
    expect(content.maps.M03.obstacles.filter((o: any) => o.typeId === 'MO03').map((o: any) => [o.x, o.y])).toEqual([[300,1800],[1800,300],[3300,1800]]);
    expect(content.maps.M03.obstacles.filter((o: any) => o.typeId === 'MO03').map((o: any) => o.instanceId)).toEqual(['MO03_W','MO03_N','MO03_E']);
    expect(content.maps.M03.obstacles.filter((o: any) => o.typeId === 'obstacle' && o.r === 55).map((o: any) => [o.x, o.y])).toEqual([[130,1800],[1800,130],[3470,1800]]);
    expect(content.maps.M03.obstacles.find((o: any) => o.typeId === 'MO04')).toMatchObject({ x: 320, y: 3430, r: 70, solid: false, destructible: false });
  });

  it('heroes and items: maps real hero pools, ownership metadata, pickup effects, chests, map objects and drop tables', () => {
    expect(sources.heroes!.heroes).toHaveLength(6);
    for (const raw of sources.heroes!.heroes) {
      const def = content.heroes[raw.id];
      expect(def.source, raw.id).toBe('config');
      expect(def.enabled, raw.id).toBe(raw.enabled);
      expect(def.defaultOwned, raw.id).toBe(raw.default_owned);
      expect(def.qualificationAchievement, raw.id).toBe(raw.qualification_achievement);
      expect(def.hireCost, raw.id).toBe(raw.hire_cost);
      expect(def.startingWeapon, raw.id).toBe(raw.starting_weapon);
      expect(def.weaponPool, raw.id).toEqual(raw.weapon_pool);
      expect(def.passivePool, raw.id).toEqual(raw.passive_pool);
      expect(def.exclusiveCards, raw.id).toEqual(raw.exclusive_cards);
      expect(def.skins, raw.id).toEqual(raw.skins);
    }
    expect(content.heroes.C01).toMatchObject({ startingWeapon: 'W01', defaultOwned: true, qualificationAchievement: null, hireCost: 0 });
    expect(content.heroes.C04.qualificationAchievement).toBe('A10');
    expect(content.heroes.C05.passivePool).toEqual([]);
    expect(content.heroes.C05.exclusiveCards).toEqual(['SI01','SI02','SI03','SI04']);
    expect(content.heroes.C06.weaponPool).toEqual(['W10','W11','W12','W13','W14','W15','W16','W17']);
    expect(content.heroes.C01.skins).toEqual({ W10: 'SKIN_W10_B' });

    expect(sources.items!.pickups).toHaveLength(6);
    // Raw pickups do not carry a radius; the built-in defaults remain the documented runtime radii.
    expect(content.items.ITEM01.radius).toBe(8);
    expect(content.xpOrbRadius).toBe(content.items.ITEM01.radius);
    expect(content.chestRadius).toBe(content.items.ITEM06.radius);
    expect(content.items.ITEM06.radius).toBe(30);
    expect(content.items.ITEM03).toMatchObject({ kind: 'heal', healAmount: 25, nameKey: 'ITEM03' });
    expect(content.items.ITEM04).toMatchObject({ kind: 'collect_all' });
    expect(content.items.ITEM04.autoAttract).toBeUndefined();
    expect(content.items.ITEM05).toMatchObject({ kind: 'screen_nuke', nukeDamage: 100, nukeCooldown: 90, nukeCooldownHeal: 10 });
    expect(content.items.ITEM05.config).toEqual(sources.items!.pickups.find((p: any) => p.id === 'ITEM05'));
    expect(content.items.ITEM01.autoAttract).toBe(sources.items!.pickups.find((p: any) => p.id === 'ITEM01').auto_attract);
    expect(content.itemsConfig!.pickups).toEqual(sources.items!.pickups);
    expect(content.itemsConfig!.chests).toEqual(sources.items!.chests);
    expect(content.itemsConfig!.mapObjects).toEqual(sources.items!.map_objects);
    expect(content.itemsConfig!.enemyDropTables).toEqual(sources.items!.enemy_drop_tables);
    expect(content.itemsConfig!.sharedDropRules).toEqual(sources.items!.shared_drop_rules);
    expect(content.itemsConfig!.mercy).toEqual(sources.items!.mercy);
    expect(content.itemsConfig!.cooldownsAndCaps).toEqual(sources.items!.cooldowns_and_caps);
    expect(content.itemsConfig!.conditionalDropRules).toEqual(sources.items!.conditional_drop_rules);
  });

  it('real content drives createRunSimulation snapshots for all three stages', () => {
    for (const [stageId, mapId] of [['S01','M01'],['S02','M02'],['S03','M03']] as const) {
      const sim = simWith(content, stageId);
      const s = sim.snapshot();
      const rawStage = sources.stages!.stages.find((x: any) => x.id === stageId);
      const rawMap = sources.maps!.maps.find((x: any) => x.id === mapId);
      expect(s.stageId).toBe(stageId);
      expect(s.duration).toBe(rawStage.time_limit_s);
      // Snapshot world exposes only the live bounds + infinite flag; advisory config notes stay adapter metadata.
      expect(s.world).toEqual({ width: rawMap.world.width, height: rawMap.world.height, infinite: true });
      expect([s.player.x, s.player.y]).toEqual([rawMap.spawn.x, rawMap.spawn.y]);
      // Infinite maps additionally stream deterministic solid theme scenery around the camera. debugState separates it from fixture obstacles.
      const streamed = sim.debugState().streamedObstacleCount;
      expect(s.obstacles).toHaveLength(content.maps[mapId].obstacles.length + streamed);
      expect(s.obstacles.filter((o: any) => o.typeId === 'MO01')).toHaveLength(rawMap.objects.MO01.count);
      expect(s.obstacles.filter((o: any) => o.typeId === 'MO03')).toHaveLength(rawMap.objects.MO03.count);
      expect(s.obstacles.filter((o: any) => o.typeId === 'MO04')).toHaveLength(rawMap.objects.MO04.count);
      expect(s.obstacles.filter((o: any) => o.typeId === 'obstacle').length - streamed).toBe(rawMap.collision.solid_obstacles.length + rawMap.objects.MO03.count);
      expect(s.obstacles.filter((o: any) => o.typeId === 'obstacle' && o.r === 55)).toHaveLength(mapId === 'M03' ? 3 : 0);
      expect(s.obstacles.filter((o: any) => o.typeId === 'obstacle' && o.r === 22).length).toBe(streamed);
    }
  });
});

describe('config mutations are observable through createSimContent and runtime snapshots', () => {
  it('weapon level curves: each configured level changes cooldownMax and actual hit damage in sim', () => {
    const raw = load('weapons');
    const w01 = raw.weapons.find((w: any) => w.id === 'W01');
    [111, 222, 333, 444, 555, 666].forEach((dmg, i) => { w01.levels[i].base_damage = dmg; w01.levels[i].cooldown_seconds = 1.5 + i; });
    const content = createSimContent({ weapons: raw });
    for (const level of [1, 3, 6]) {
      const sim = simWith(content);
      sim.debugGrantWeapon('W01', level);
      sim.debugSetSpawning(false);
      const p = sim.snapshot().player;
      const weapon = p.weapons.find((w: any) => w.id === 'W01')!;
      expect(weapon.level).toBe(level);
      expect(weapon.cooldownMax).toBeCloseTo(1.5 + level - 1, 6);
      const targetHp = 5000;
      sim.debugSpawnEnemy('E01', p.x + 30, p.y, { hp: targetHp, speed: 0 });
      let minHp = targetHp;
      for (let i = 0; i < 180; i++) { sim.tick({ x: 0, y: 0 }); const e = sim.snapshot().enemies.find((x: any) => x.typeId === 'E01'); if (e) minHp = Math.min(minHp, e.hp); }
      const expectedDamage = 111 * level;
      expect(minHp).toBeLessThanOrEqual(targetHp - expectedDamage + 0.01);
      expect(minHp).toBeGreaterThanOrEqual(targetHp - expectedDamage * 2 - 0.01);
    }
  });

  it('passive level effects: a changed L3 value drives areaPct and cooldownPct in snapshot', () => {
    const raw = load('passives');
    const p03 = raw.passives.find((p: any) => p.id === 'P03');
    p03.levels[2].effects[0].value = 0.37;
    const content = createSimContent({ passives: raw });
    const sim = simWith(content);
    sim.debugGrantPassive('P03', 3);
    expect(sim.snapshot().player.stats.areaPct).toBeCloseTo(137, 6);
    const raw2 = load('passives');
    const p07 = raw2.passives.find((p: any) => p.id === 'P07');
    p07.levels[1].effects[0].value = 0.33;
    const content2 = createSimContent({ passives: raw2 });
    const sim2 = simWith(content2);
    sim2.debugGrantPassive('P07', 2);
    expect(sim2.snapshot().player.stats.cooldownPct).toBeCloseTo(67, 6);
  });

  it('exclusive passive channel values drive chain-weapon cooldown in snapshot', () => {
    const raw = load('passives');
    const si04 = raw.passives.find((p: any) => p.id === 'SI04');
    si04.levels[0].effects[0].value = 0.5;
    const content = createSimContent({ passives: raw });
    const sim = simWith(content, 'S01', 'C05');
    sim.debugGrantPassive('SI04', 1);
    sim.debugGrantWeapon('W09', 1);
    const w = sim.snapshot().player.weapons.find((x: any) => x.id === 'W09')!;
    expect(w.cooldownMax).toBeCloseTo(1.3 * 0.5, 5);
  });

  it('enemy stats: changed hp/speed/collision radius reaches spawned enemy snapshot (normal, elite, boss)', () => {
    const raw = load('enemies');
    const e03 = raw.enemies.find((e: any) => e.id === 'E03');
    e03.base_stats.hp = 4321; e03.base_stats.move_speed_px_s = 123; e03.collision_radius_px = 33;
    const elite = raw.enemies.find((e: any) => e.id === 'EL01');
    elite.base_stats.hp = 7654;
    const boss = raw.enemies.find((e: any) => e.id === 'B03');
    boss.base_stats.hp = 98765; boss.base_stats.move_speed_px_s = 77;
    const content = createSimContent({ enemies: raw });
    const sim = simWith(content);
    sim.debugSetSpawning(false);
    const p = sim.snapshot().player;
    sim.debugSpawnEnemy('E03', p.x + 100, p.y);
    const n = sim.snapshot().enemies.find((e: any) => e.typeId === 'E03')!;
    expect(n.maxHp).toBe(4321);
    expect(n.hp).toBe(4321);
    expect(n.speed).toBe(123);
    expect(n.radius).toBe(33);
    sim.debugSpawnEnemy('EL01', p.x + 160, p.y);
    expect(sim.snapshot().enemies.find((e: any) => e.typeId === 'EL01')!.maxHp).toBe(7654);
    sim.debugSpawnEnemy('B03', p.x + 200, p.y);
    const b = sim.snapshot().enemies.find((e: any) => e.typeId === 'B03')!;
    expect(b.maxHp).toBe(98765);
    expect(b.speed).toBe(77);
  });

  it('stage timeline and duration: changed S02 limit and S03 boss schedule are consumed', () => {
    const raw = load('stages');
    const s02 = raw.stages.find((s: any) => s.id === 'S02');
    s02.time_limit_s = 745;
    s02.modifiers.enemy_hp_multiplier = 2.5;
    const s03 = raw.stages.find((s: any) => s.id === 'S03');
    s03.time_limit_s = 930; s03.boss.spawn_at_s = 840;
    const content = createSimContent({ stages: raw });
    expect(content.stages.S02.duration).toBe(745);
    expect(content.stages.S02.modifiers.hp).toBe(2.5);
    expect(simWith(content, 'S02').snapshot().duration).toBe(745);
    const sim3 = simWith(content, 'S03');
    expect(sim3.snapshot().duration).toBe(930);
    sim3.debugGodMode(true); sim3.debugSetSpawning(false);
    // debugSetTime marks earlier timeline entries as already done, so approach the event by ticking across it.
    sim3.debugSetTime(839.90); for (let i = 0; i < 4; i++) sim3.tick({ x: 0, y: 0 });
    expect(sim3.snapshot().enemies.some((e: any) => e.typeId === 'B01')).toBe(false);
    for (let i = 0; i < 3; i++) sim3.tick({ x: 0, y: 0 });
    expect(sim3.snapshot().enemies.some((e: any) => e.typeId === 'B01')).toBe(true);
  });

  it('map geometry changes drive runtime collision and obstacle snapshots', () => {
    const raw = load('maps');
    const m01 = raw.maps.find((m: any) => m.id === 'M01');
    const before = m01.collision.solid_obstacles.length;
    expect(before).toBe(0);
    m01.collision.solid_obstacles.push(
      { id: 'TEST_WALL', shape: 'rounded_rect', x: 995, y: 1240, width: 40, height: 40, radius: 0 },
      { id: 'TEST_PILLAR', shape: 'circle', cx: 1200, cy: 1200, radius: 30 },
      { id: 'TEST_ELLIPSE', shape: 'ellipse', cx: 1400, cy: 1200, rx: 70, ry: 40 },
    );
    // The concise v0.17 object table has count 0 and no placements array; add both consistently.
    m01.objects.MO01.count = 1;
    m01.objects.MO01.placements = [{ id: 'TEST_LAMP', x: 1500, y: 1200 }];
    m01.streaming_decor.density_pct = 63;
    const content = createSimContent({ maps: raw });
    expect(content.maps.M01.streamingDecor?.densityPct).toBe(63);
    expect(content.maps.M01.obstacles).toHaveLength(4);
    const sim = simWith(content);
    const s = sim.snapshot();
    const streamed = sim.debugState().streamedObstacleCount;
    expect(s.obstacles).toHaveLength(4 + streamed);
    const wall = s.obstacles.find((o: any) => o.typeId === 'obstacle' && o.x === 1015 && o.y === 1260)!;
    expect(wall).toMatchObject({ w: 40, h: 40, r: 0 });
    expect(s.obstacles.find((o: any) => o.typeId === 'obstacle' && o.x === 1200 && o.y === 1200 && o.r === 30)).toMatchObject({ w: 0, h: 0, r: 30 });
    expect(s.obstacles.find((o: any) => o.typeId === 'obstacle' && o.x === 1400 && o.y === 1200)).toMatchObject({ w: 0, h: 0, r: 70 });
    const lamp = s.obstacles.find((o: any) => o.typeId === 'MO01' && o.x === 1500 && o.y === 1200)!;
    expect(lamp).toMatchObject({ r: 14, hp: 20, maxHp: 20 });
  });

  it('infinite world lets the player leave the local reference rectangle without an invisible wall', () => {
    const raw = load('maps');
    const m01 = raw.maps.find((m: any) => m.id === 'M01');
    expect(m01.world.infinite).toBe(true);
    m01.collision.solid_obstacles = []; m01.objects = {};
    m01.streaming_decor.enabled = false;
    m01.spawn.x = 1800; m01.spawn.y = 1200;
    const content = createSimContent({ maps: raw });
    expect(content.maps.M01.infinite).toBe(true);
    const sim = simWith(content);
    sim.debugGodMode(true); sim.debugSetSpawning(false);
    const start = sim.snapshot().player;
    expect([start.x, start.y]).toEqual([1800, 1200]);
    for (let i = 0; i < 600; i++) sim.tick({ x: 0, y: 1 });
    const p = sim.snapshot().player;
    // DEC-29: the 3600x2400 rect is only a local reference, not a collision bound. 10s of full-speed southward movement crosses it.
    expect(p.x).toBeCloseTo(1800, 6);
    expect(p.y).toBeGreaterThan(2400);
    expect(sim.snapshot().world).toEqual({ width: 3600, height: 2400, infinite: true });
    expect(sim.debugState().streamedObstacleCount).toBe(0);
  });

  it('hero, pickup and map-object effects: changed values reach content and runtime snapshots', () => {
    const heroes = load('heroes'); const c01 = heroes.heroes.find((h: any) => h.id === 'C01');
    c01.id = 'C01'; // keep id stable; change only behavior-relevant pools and ownership metadata
    c01.weapon_pool = ['W01','W02']; c01.hire_cost = 77; c01.default_owned = false;
    let content = createSimContent({ heroes });
    expect(content.heroes.C01.weaponPool).toEqual(['W01','W02']);
    expect(content.heroes.C01.hireCost).toBe(77);
    expect(content.heroes.C01.defaultOwned).toBe(false);
    const itemsRaw = load('items');
    const it3 = itemsRaw.pickups.find((p: any) => p.id === 'ITEM03'); it3.effect.heal_amount = 41; it3.radius = 17;
    const it5 = itemsRaw.pickups.find((p: any) => p.id === 'ITEM05'); it5.effect.damage = 123; it5.trigger_limit.window_s = 55; it5.on_cooldown_pickup_effect.heal_amount = 13;
    content = createSimContent({ items: itemsRaw });
    expect(content.items.ITEM03.healAmount).toBe(41);
    expect(content.items.ITEM05).toMatchObject({ nukeDamage: 123, nukeCooldown: 55, nukeCooldownHeal: 13 });
    const sim2 = simWith(content); sim2.debugSetSpawning(false);
    const p = sim2.snapshot().player;
    sim2.debugSpawnEnemy('E01', p.x + 200, p.y, { hp: 500 });
    const before = sim2.snapshot().enemies.find((e: any) => e.typeId === 'E01')!.hp;
    sim2.debugAddPickup('ITEM05', p.x, p.y);
    for (let i = 0; i < 10; i++) sim2.tick({ x: 0, y: 0 });
    const after = sim2.snapshot().enemies.find((e: any) => e.typeId === 'E01')?.hp ?? 0;
    expect(before).toBe(500);
    expect(after).toBeLessThanOrEqual(500 - 123 + 0.01);
  });
});

describe('strict failure diagnostics and isolation', () => {
  it('builtin-only call preserves original builtin tables and does not mutate exported constants', () => {
    const initialW = clone(BUILT_WEAPONS.W01); const initialH = clone(BUILT_HEROES.C01); const initialP = clone(BUILT_PASSIVES.P01); const initialE = clone(BUILT_ENEMIES.E01);
    const a = createSimContent(); const b = createSimContent();
    a.weapons.W01.damage = 9999; a.heroes.C01.hp = 1; a.passives.P01.perLevel = 99; a.enemies.E01.hp = 777;
    expect(b.weapons.W01.damage).toBe(initialW.damage);
    expect(BUILT_WEAPONS.W01.damage).toBe(initialW.damage);
    expect(BUILT_HEROES.C01.hp).toBe(initialH.hp);
    expect(BUILT_PASSIVES.P01.perLevel).toBe(initialP.perLevel);
    expect(BUILT_ENEMIES.E01.hp).toBe(initialE.hp);
    expect(b.heroes.C01.hp).toBe(initialH.hp);
    const raw = realSources(); const c = createSimContent(raw); const d = createSimContent(raw);
    expect(c.weapons.W01.levels).toEqual(d.weapons.W01.levels);
    expect(c.weapons.W01.levels).not.toBe(d.weapons.W01.levels);
    c.weapons.W01.levels![0].baseDamage = -1;
    expect(d.weapons.W01.levels![0].baseDamage).toBe(raw.weapons!.weapons[0].levels[0].base_damage);
  });

  it('rejects invalid weapon levels, unknown ids and evolved multi-level tables with config paths', () => {
    const raw = load('weapons');
    const w = raw.weapons.find((x: any) => x.id === 'W01'); w.levels[1].base_damage = 'oops';
    expectConfigError(() => createSimContent({ weapons: raw }), 'weapons[W01].levels[1].base_damage');
    const raw2 = load('weapons'); raw2.weapons[0].id = 'WX_UNKNOWN'; expectConfigError(() => createSimContent({ weapons: raw2 }), 'weapons[WX_UNKNOWN]', 'unknown weapon id');
    const raw3 = load('weapons'); const evo = raw3.weapons.find((x: any) => x.id === 'WE01'); evo.levels.push(clone(evo.levels[0])); expectConfigError(() => createSimContent({ weapons: raw3 }), 'weapons[WE01].levels');
    const raw4 = load('weapons'); raw4.weapons.find((x: any) => x.id === 'W01').levels[0].cooldown_seconds = 0; expectConfigError(() => createSimContent({ weapons: raw4 }), 'weapons[W01].levels[0].cooldown_seconds');
  });

  it('rejects malformed passive, enemy, stage and map payloads instead of silently falling back', () => {
    const p = load('passives'); p.passives.find((x: any) => x.id === 'P01').levels[0].effects[0].value = 'bad'; expectConfigError(() => createSimContent({ passives: p }), 'passives[P01].levels[0].effects[0].value');
    const p2 = load('passives'); p2.passives.find((x: any) => x.id === 'P01').levels[1].effects[0].attribute = 'ATTR_NOPE'; expectConfigError(() => createSimContent({ passives: p2 }), 'passives[P01].levels[1].effects[0].attribute', 'ATTR_NOPE');
    const e = load('enemies'); e.enemies.find((x: any) => x.id === 'E01').base_stats.hp = -3; expectConfigError(() => createSimContent({ enemies: e }), 'enemies[E01].base_stats.hp');
    const e2 = load('enemies'); e2.enemies[0].tier = 'mythic'; expectConfigError(() => createSimContent({ enemies: e2 }), 'enemies[E01].tier', 'mythic');
    const s = load('stages'); const s01 = s.stages.find((x: any) => x.id === 'S01'); s01.waves[0].weights_pct = { E01: 0 }; expectConfigError(() => createSimContent({ stages: s }), 'stages[S01].waves[0].weights_pct');
    const s2 = load('stages'); s2.stages.find((x: any) => x.id === 'S01').time_limit_s = 0; expectConfigError(() => createSimContent({ stages: s2 }), 'stages[S01].time_limit_s');
    const s3 = load('stages'); const s03 = s3.stages.find((x: any) => x.id === 'S03'); s03.boss.spawn_at_s = 'soon'; expectConfigError(() => createSimContent({ stages: s3 }), 'stages[S03].boss.spawn_at_s');
    const s4 = load('stages'); const seg = s4.stages.find((x: any) => x.id === 'S01').waves[0].quota_segments[0]; seg.end_s = 999; expectConfigError(() => createSimContent({ stages: s4 }), 'quota_segments');
    const m = load('maps'); m.maps.find((x: any) => x.id === 'M01').spawn.x = 99999; expectConfigError(() => createSimContent({ maps: m }), 'maps[M01].spawn');
    const m2 = load('maps'); m2.maps.find((x: any) => x.id === 'M01').collision.solid_obstacles.push({ id: 'BAD_SHAPE', shape: 'triangle', cx: 0, cy: 0, radius: 10 }); expectConfigError(() => createSimContent({ maps: m2 }), 'maps[M01].collision.solid_obstacles[0].shape', 'triangle');
    const m3 = load('maps'); m3.maps.find((x: any) => x.id === 'M01').objects.MO01.count += 1; expectConfigError(() => createSimContent({ maps: m3 }), 'objects.MO01.placements');
  });

  it('rejects malformed hero and item payloads; accepts optional missing sections', () => {
    const h = load('heroes'); h.heroes.find((x: any) => x.id === 'C05').passive_pool = 'P01'; expectConfigError(() => createSimContent({ heroes: h }), 'heroes[C05].passive_pool');
    const h2 = load('heroes'); h2.heroes[0].starting_weapon = ''; expectConfigError(() => createSimContent({ heroes: h2 }), 'heroes[C01].starting_weapon');
    const items = load('items'); items.pickups.find((x: any) => x.id === 'ITEM03').effect.heal_amount = 'lots'; expectConfigError(() => createSimContent({ items }), 'items.pickups[ITEM03].effect.heal_amount');
    const items2 = load('items'); items2.pickups.find((x: any) => x.id === 'ITEM05').trigger_limit.window_s = 0; expectConfigError(() => createSimContent({ items: items2 }), 'items.pickups[ITEM05].trigger_limit.window_s');
    expectConfigError(() => createSimContent({ items: { pickups: 'not-array' } }), 'items.pickups');
    expectConfigError(() => createSimContent({ items: { nope: [] } }), 'items');
    expectConfigError(() => createSimContent({ stages: [] }), 'stages');
    const partial = createSimContent({ items: {} } as SimContentSources);
    expect(partial.items.ITEM05.nukeDamage).toBe(100);
    const partial2 = createSimContent({ maps: { maps: [{ id: 'M01', width: 3700 }] } } as unknown as SimContentSources);
    expect(partial2.maps.M01.width).toBe(3700);
    expect(partial2.maps.M02.width).toBe(4000);
  });
});
