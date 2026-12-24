/** Static content model + authoritative built-in defaults for the headless run simulation.
 * Pure data only: no engine logic, no Cocos/DOM imports. Values trace docs/02, 04, 05, 06.
 * The config adapter (createSimContent) can overlay runtime config files when present.
 */
import { DEFAULT_TRAINING } from './training';

export type WeaponPattern =
  | 'arc' | 'straight' | 'orbit' | 'boomerang' | 'zone' | 'orbit-bomb' | 'aura'
  | 'bomb' | 'ricochet' | 'burst' | 'fan' | 'ray' | 'bounce-bomb' | 'beam'
  | 'hook' | 'turret' | 'missile';

/** Per-level weapon numbers authored in config/weapons.json. baseDamage already includes the level coefficient. */
export interface WeaponLevelDef {
  level: number;
  baseDamage: number;
  cooldownSeconds: number;
  damageCoefficient: number;
  cooldownCoefficient: number;
}

export interface WeaponDef {
  id: string;
  name: string;
  baseId: string;
  maxLevel: number; // 6 for base weapons, 0 for evolved (single level)
  evolved: boolean;
  pattern: WeaponPattern;
  evolvesTo?: string;
  evolvesFrom?: string;
  evolveWith: string[];
  evolveAny?: boolean;
  damage: number;
  cooldown: number;
  count: number;
  radius: number;
  speed: number;
  duration: number;
  pierce: number;
  amountScaling: boolean;
  tags: string[];
  description: string;
  /** Optional per-level numeric table (base 6 entries, evolved 1 entry). */
  levels?: WeaponLevelDef[];
  nameKey?: string;
  /** Raw semantic tags from config (engine-facing tags such as CHAIN/GUN stay in tags). */
  configTags?: string[];
  params?: Record<string, unknown>;
  milestones?: Record<string, unknown>;
  evolutionRequirement?: Record<string, unknown>;
  source?: 'builtin' | 'config';
}

export type PassiveEffectKey =
  | 'might' | 'projectileSpeed' | 'area' | 'luck' | 'duration' | 'durationAmount'
  | 'cooldown' | 'greed' | 'w09Damage' | 'w09Area' | 'w09ProjSpeed' | 'w09Cooldown';

export interface PassiveLevelEffectDef {
  type?: string;
  attribute?: string;
  channel?: string;
  operation?: string;
  value?: number;
  unit?: string;
  [key: string]: unknown;
}

export interface PassiveLevelDef {
  level: number;
  effects: PassiveLevelEffectDef[];
}

export interface PassiveDef {
  id: string;
  name: string;
  effect: PassiveEffectKey;
  /** Level-1 percentage points (kept for compatibility; per-level tables live in levels). */
  perLevel: number;
  maxLevel: number;
  exclusive: boolean;
  description: string;
  /** Raw per-level effects from config/passives.json. */
  levels?: PassiveLevelDef[];
  nameKey?: string;
  kind?: string;
  pairing?: Record<string, unknown>;
  source?: 'builtin' | 'config';
}

export type EnemyCategory = 'normal' | 'elite' | 'boss';
export type EnemyBehavior =
  | 'chase' | 'strafe' | 'charge' | 'slow' | 'splitter' | 'ranged' | 'zone-setter'
  | 'arc' | 'buffer' | 'trail' | 'tank' | 'teleport'
  | 'elite-aoe' | 'elite-charge' | 'elite-ring'
  | 'boss-b01' | 'boss-b02' | 'boss-b03';

export interface EnemyDef {
  id: string;
  name: string;
  category: EnemyCategory;
  hp: number;
  damage: number;
  speed: number;
  armor: number;
  xp: number;
  /** conditional gold drop probability (0..1); elites/bosses are guaranteed their goldAmount */
  goldChance: number;
  goldAmount: number;
  radius: number;
  behavior: EnemyBehavior;
  description: string;
  tier?: EnemyCategory;
  nameKey?: string;
  behaviorTags?: string[];
  behaviors?: Record<string, unknown>;
  telegraph?: Record<string, unknown>;
  sizeClass?: string;
  appearsInStages?: string[];
  collisionRadiusPx?: number | null;
  goldDrop?: { type: string; chancePct: number; amount: number };
  forms?: Record<string, unknown>;
  chestDrops?: unknown;
  defeatRewards?: Record<string, unknown>;
  notes?: string;
  source?: 'builtin' | 'config';
}

export interface WaveRow {
  start: number;
  end: number;
  target: number;
  weights: Record<string, number>;
}

export interface ScriptedWave {
  from: number;
  to: number;
  ids: string[];
}

export interface StageModifiers {
  hp: number; damage: number; speed: number; xp: number; gold: number;
}

export interface StageEventDef {
  id: string;
  type: string;
  at_s: number;
  at_time?: string;
  [key: string]: unknown;
}

export interface StageDef {
  id: string;
  name: string;
  displayNameKey?: string;
  mapId: string;
  duration: number;
  bossId: string;
  bossTime: number;
  eliteId: string;
  /** normal elite arrival times (seconds) */
  eliteTimes: number[];
  /** enhanced elite arrival time; also the guaranteed CHEST02 event */
  enhancedEliteTime: number;
  /** guaranteed CHEST02 event time (4:00 in all three stages) */
  chestTime: number;
  waves: WaveRow[];
  scripted: ScriptedWave[];
  modifiers: StageModifiers;
  /** Raw stage events (spawns, chests, formation waves, boss, clear). */
  events?: StageEventDef[];
  rewardMultipliers?: { xp: number; gold: number; [key: string]: number };
  allowedEnemyIds?: string[];
  targetLevel?: { min: number; max: number };
  /** Authoritative per-minute base alive targets from stages.json (arrays such as S01 [14,22,...,84,60]). */
  quotaCurveBase?: number[];
  quotaCurveNote?: string;
  notes?: string;
  source?: 'builtin' | 'config';
}

export interface MapRectDef {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface MapObstacleDef {
  typeId: 'MO01' | 'MO02' | 'MO03' | 'MO04' | 'obstacle';
  x: number;
  y: number;
  w: number;
  h: number;
  r: number;
  hp: number;
  /** Ellipse semi-axes (when both present the obstacle is an ellipse centred at x,y). */
  rx?: number;
  ry?: number;
  solid?: boolean;
  destructible?: boolean;
  instanceId?: string;
}

export interface MapDef {
  id: string;
  name: string;
  displayNameKey?: string;
  themeName?: string;
  width: number;
  height: number;
  spawnX: number;
  spawnY: number;
  obstacles: MapObstacleDef[];
  /** Infinite ground/camera mode; legacy width/height become advisory reference dimensions. */
  infinite?: boolean;
  /** Deterministic sparse theme scenery streamed around the camera (solid, non-lootable). */
  streamingDecor?: StreamingDecorConfig;
  /** Walkable region rectangles in top-left world coordinates. */
  walkableRects?: MapRectDef[];
  /** Blocked rectangles subtracted from walkableRects. */
  blockedRects?: MapRectDef[];
  spawnFacing?: string;
  spawnAnchor?: string;
  camera?: Record<string, unknown>;
  spawnEdges?: unknown[];
  landmarks?: unknown[];
  themeTokens?: Record<string, unknown>;
  collisionModel?: Record<string, unknown>;
  source?: 'builtin' | 'config';
}

export interface StreamingDecorConfig {
  enabled: boolean; cellPx: number; densityPct: number; jitterPct: number; radiusPx: number;
  spawnClearPx: number; streamMarginPx: number; removeMarginPx: number;
}

export interface HeroDef {
  id: string;
  name: string;
  hp: number;
  armor: number;
  startingWeapon: string;
  weaponPool: string[];
  passivePool: string[];
  exclusiveCards: string[];
  skins: Record<string, string>;
  enabled?: boolean;
  defaultOwned?: boolean;
  qualificationAchievement?: string | null;
  hireCost?: number;
  nameKey?: string;
  source?: 'builtin' | 'config';
  traits: {
    xpGainMul?: number;
    areaMul?: number;
    durationMul?: number;
    amount?: number;
    w09DamageMul?: number;
    gunCooldownMul?: number;
  };
}

export interface ItemDef {
  id: string;
  name: string;
  radius: number;
  description: string;
  kind?: string;
  nameKey?: string;
  autoAttract?: boolean;
  effect?: Record<string, unknown>;
  healAmount?: number;
  nukeDamage?: number;
  nukeCooldown?: number;
  nukeCooldownHeal?: number;
  sources?: unknown;
  config?: Record<string, unknown>;
}

export interface ItemsConfigSnapshot {
  pickups: Record<string, unknown>[];
  chests: Record<string, unknown>[];
  mapObjects: Record<string, unknown>[];
  sharedDropRules?: Record<string, unknown>;
  conditionalDropRules?: unknown;
  mercy?: unknown;
  cooldownsAndCaps?: unknown;
  levelUpCardRules?: unknown;
  enemyDropTables?: unknown;
}

export interface SimContent {
  schemaVersion: number;
  heroes: Record<string, HeroDef>;
  weapons: Record<string, WeaponDef>;
  passives: Record<string, PassiveDef>;
  enemies: Record<string, EnemyDef>;
  stages: Record<string, StageDef>;
  maps: Record<string, MapDef>;
  items: Record<string, ItemDef>;
  /** ids of shared base weapons owned by default (W01,W02,W10) */
  defaultUnlockedWeapons: string[];
  /** shared base weapons that require unlock (W01–W08, W10); hero-bound weapons are always usable by a hero whose pool lists them */
  sharedWeapons: string[];
  viewport: { width: number; height: number };
  playerRadius: number;
  xpOrbRadius: number;
  chestRadius: number;
  /** Parsed runtime-facing chests/map objects/drop rules from config/items.json. */
  itemsConfig?: ItemsConfigSnapshot;
  /** Authoritative config/progression.json (training catalog, caps, endless tuning). */
  progression?: Record<string, any>;
}

const HERO_POOL = ['W01','W02','W03','W04','W05','W06','W07','W08','W10'];
const PASSIVE_POOL = ['P01','P02','P03','P04','P05','P06','P07','P08'];

function round6(v: number): number { return Math.round(v * 1e6) / 1e6; }

/** Built-in fallback tables mirror the legacy closed-form growth: +12% damage / level, cooldown x0.92 at L3 and x0.8464 from L5. */
function builtinBaseLevels(damage: number, cooldown: number): WeaponLevelDef[] {
  const out: WeaponLevelDef[] = [];
  for (let level = 1; level <= 6; level++) {
    const damageCoefficient = round6(1 + 0.12 * (level - 1));
    const cooldownCoefficient = level >= 5 ? 0.8464 : level >= 3 ? 0.92 : 1;
    out.push({
      level,
      baseDamage: round6(damage * damageCoefficient),
      cooldownSeconds: round6(cooldown * cooldownCoefficient),
      damageCoefficient,
      cooldownCoefficient,
    });
  }
  return out;
}

function builtinEvolvedLevels(damage: number, cooldown: number): WeaponLevelDef[] {
  return [{ level: 1, baseDamage: damage, cooldownSeconds: cooldown, damageCoefficient: 1, cooldownCoefficient: 1 }];
}

function baseWeapon(id: string, name: string, pattern: WeaponPattern, damage: number, cooldown: number, count: number,
  radius: number, speed: number, duration: number, pierce: number, amountScaling: boolean,
  evolveWith: string[], description: string, extra?: Partial<WeaponDef>): WeaponDef {
  const n = Number(id.slice(1));
  return {
    id, name, baseId: id, maxLevel: 6, evolved: false, pattern,
    evolveWith, damage, cooldown, count, radius, speed, duration, pierce, amountScaling,
    tags: n >= 10 ? ['GUN'] : [], description, levels: builtinBaseLevels(damage, cooldown), source: 'builtin', ...extra,
  };
}

function evoWeapon(id: string, name: string, from: string, evolvesFrom: string, pattern: WeaponPattern, damage: number, cooldown: number,
  count: number, radius: number, speed: number, duration: number, pierce: number, amountScaling: boolean, description: string): WeaponDef {
  const n = Number(id.slice(2));
  return {
    id, name, baseId: from, maxLevel: 0, evolved: true, pattern,
    evolvesFrom, evolveWith: [], damage, cooldown, count, radius, speed, duration, pierce, amountScaling,
    tags: n >= 10 ? ['GUN'] : [], description, levels: builtinEvolvedLevels(damage, cooldown), source: 'builtin',
  };
}

const BUILT_WEAPONS: Record<string, WeaponDef> = {};
(function buildWeapons() {
  const b: WeaponDef[] = [
    baseWeapon('W01', '扇形扫击', 'arc', 12, 1.20, 1, 140, 0, 0.25, 999, false, ['P01'], '向移动方向扫出近身扇形；L2 拓宽，L4 延长射程，L6 追加背后弱扫。'),
    baseWeapon('W02', '直线弹丸', 'straight', 6, 0.55, 1, 0, 650, 0.80, 1, true, ['P02'], '沿移动方向发射有限穿透直线弹丸；L6 三向齐射。'),
    baseWeapon('W03', '环绕单位', 'orbit', 8, 3.00, 2, 90, 180, 3.00, 999, true, ['P03'], '环绕单位持续接触伤害；同体重击间隔 0.5 秒。'),
    baseWeapon('W04', '往返投射物', 'boomerang', 14, 2.00, 1, 0, 520, 1.60, 3, true, ['P04'], '投出后折返，去程与回程均可命中；L6 追加反向投射物。'),
    baseWeapon('W05', '随机落点持续区', 'zone', 6, 3.50, 2, 60, 0, 2.50, 999, true, ['P05'], '在敌人附近落下持续区，每 0.5 秒一跳。'),
    baseWeapon('W06', '环绕到期爆炸', 'orbit-bomb', 8, 3.20, 1, 160, 260, 4.00, 999, true, ['P06'], '环绕单位；L6 消失时爆炸。'),
    baseWeapon('W07', '近身光环', 'aura', 5, 0.80, 1, 85, 0, 0, 999, false, ['P07'], '贴身光环反复伤害并减速；L6 使光环内敌人易伤。'),
    baseWeapon('W08', '延时爆炸物', 'bomb', 15, 2.40, 1, 70, 380, 1.00, 999, true, ['P08'], '沿移动方向投出爆炸物；L6 爆炸后留下火地。'),
    baseWeapon('W09', '回旋索敌', 'ricochet', 10, 1.30, 1, 420, 440, 2.50, 999, true, ['SI01','SI02','SI03','SI04'], '索敌回旋弹射体，命中后在附近未命中目标间弹射，弹尽返回。', { evolveAny: true, tags: ['CHAIN'] }),
    baseWeapon('W10', '连发短束', 'burst', 3, 0.90, 3, 360, 700, 0.55, 0, true, ['P01'], '对最近目标连发追踪弹丸；L6 追加第二轮。'),
    baseWeapon('W11', '扇形弹丸', 'fan', 5, 1.25, 5, 240, 620, 0.45, 0, true, ['P02'], '朝最近目标扇形齐射并击退。'),
    baseWeapon('W12', '蓄力贯穿射线', 'ray', 30, 2.20, 1, 520, 0, 0.80, 999, true, ['P03'], '蓄力后放出直线贯穿射线；L6 追加两条折射副射线。'),
    baseWeapon('W13', '弹跳爆弹', 'bounce-bomb', 22, 2.60, 1, 80, 360, 0.60, 999, true, ['P04'], '锁定落点爆炸后向附近未命中目标弹跳，逐跳衰减。'),
    baseWeapon('W14', '持续光束', 'beam', 3, 2.80, 1, 360, 0, 1.50, 999, true, ['P05'], '锁定最近目标持续照射，每 0.1 秒结算；L6 追加副光束。'),
    baseWeapon('W15', '牵引钩索', 'hook', 8, 2.00, 1, 320, 600, 0.35, 1, true, ['P06'], '命中后把敌人拉向玩家，牵引路径上可触发碰撞伤害。'),
    baseWeapon('W16', '固定炮台', 'turret', 5, 5.00, 1, 280, 650, 8.00, 0, true, ['P07'], '在原地部署固定炮台独立索敌射击；L6 每第 4 发强化。'),
    baseWeapon('W17', '制导导弹', 'missile', 10, 2.60, 3, 60, 380, 2.00, 999, true, ['P08'], '先等角外散，延迟后各自锁定不同目标并爆炸。'),
  ];
  const ev: WeaponDef[] = [
    evoWeapon('WE01', '扇形扫击·进化', 'WE01', 'W01', 'arc', 24, 1.10, 1, 180, 0, 0.30, 999, false, '以英雄为圆心的全周扫击，360° 命中全部敌人。'),
    evoWeapon('WE02', '直线弹丸·进化', 'WE02', 'W02', 'straight', 9, 0.45, 5, 0, 700, 0.90, 2, true, '五枚扇形弹丸；穿透后向附近敌人弹射一次。'),
    evoWeapon('WE03', '环绕单位·进化', 'WE03', 'W03', 'orbit', 14, 2.60, 4, 110, 200, 4.00, 999, true, '四个环绕单位，命中附带 0.25 秒定身。'),
    evoWeapon('WE04', '往返投射物·进化', 'WE04', 'W04', 'boomerang', 22, 1.60, 2, 0, 560, 1.80, 5, true, '两枚往返投射物；回程伤害 +50%，命中施加易伤。'),
    evoWeapon('WE05', '随机落点持续区·进化', 'WE05', 'W05', 'zone', 9, 3.00, 3, 80, 0, 4.00, 999, true, '三个减速持续区，每 0.5 秒一跳。'),
    evoWeapon('WE06', '环绕到期爆炸·进化', 'WE06', 'W06', 'orbit-bomb', 14, 2.80, 3, 70, 340, 5.00, 999, true, '追踪敌人的环绕单位，命中或到期时爆炸。'),
    evoWeapon('WE07', '近身光环·进化', 'WE07', 'W07', 'aura', 9, 0.60, 1, 120, 0, 0, 999, false, '更大更快的光环，减速 35% 并使敌人受到伤害 +15%。'),
    evoWeapon('WE08', '延时爆炸物·进化', 'WE08', 'W08', 'bomb', 24, 1.80, 2, 90, 0, 2.00, 999, true, '两道即时落点爆炸并留下火地，每跳 8 点。'),
    evoWeapon('WE09', '回旋索敌·进化', 'WE09', 'W09', 'ricochet', 9, 1.20, 8, 480, 480, 3.00, 999, true, '八枚环形回旋弹射体，大小交替，可多次弹射。'),
    evoWeapon('WE10', '连发短束·进化', 'WE10', 'W10', 'burst', 4, 0.80, 8, 420, 800, 0.70, 2, true, '0.7 秒内均匀打出 8 发穿透弹链，逐发索敌。'),
    evoWeapon('WE11', '扇形弹丸·进化', 'WE11', 'W11', 'fan', 6, 1.05, 12, 280, 700, 0.50, 0, true, '12 枚宽扇面弹丸；击杀分裂出两枚 50% 伤害子霰弹。'),
    evoWeapon('WE12', '蓄力贯穿射线·进化', 'WE12', 'W12', 'ray', 44, 1.90, 1, 600, 0, 0.60, 999, true, '主干射线命中后向两侧各折射一条 45° 副射线。'),
    evoWeapon('WE13', '弹跳爆弹·进化', 'WE13', 'W13', 'bounce-bomb', 30, 2.20, 1, 100, 400, 0.50, 999, true, '可弹跳 5 次，每次爆炸后原点追加延迟余爆。'),
    evoWeapon('WE14', '持续光束·进化', 'WE14', 'W14', 'beam', 4, 2.60, 2, 420, 0, 1.80, 999, true, '两条反向光束匀速旋转 360°，每 0.1 秒一跳。'),
    evoWeapon('WE15', '牵引钩索·进化', 'WE15', 'W15', 'hook', 12, 1.80, 3, 380, 650, 0.40, 999, true, '三条钩索，各可连锁至 160 px 内最多 3 个目标。'),
    evoWeapon('WE16', '固定炮台·进化', 'WE16', 'W16', 'turret', 7, 4.50, 2, 320, 700, 10.0, 0, true, '双管固定炮台，每轮 2 发，到期爆炸 30 点。'),
    evoWeapon('WE17', '制导导弹·进化', 'WE17', 'W17', 'missile', 14, 2.20, 5, 70, 420, 2.50, 999, true, '五枚导弹，首次爆炸后标记落点 0.6 秒再落第二波。'),
  ];
  for (const x of [...b, ...ev]) BUILT_WEAPONS[x.id] = x;
  BUILT_WEAPONS.WE09.tags = ['CHAIN'];
  for (const w of ev) {
    if (w.evolvesFrom && BUILT_WEAPONS[w.evolvesFrom]) BUILT_WEAPONS[w.evolvesFrom].evolvesTo = w.id;
  }
})();

const BUILT_PASSIVES: Record<string, PassiveDef> = {
  P01: { id: 'P01', name: '威力强化', effect: 'might', perLevel: 10, maxLevel: 4, exclusive: false, description: '威力 +10% / 级' },
  P02: { id: 'P02', name: '弹速强化', effect: 'projectileSpeed', perLevel: 10, maxLevel: 4, exclusive: false, description: '弹速 +10% / 级' },
  P03: { id: 'P03', name: '范围强化', effect: 'area', perLevel: 10, maxLevel: 4, exclusive: false, description: '范围 +10% / 级' },
  P04: { id: 'P04', name: '幸运强化', effect: 'luck', perLevel: 10, maxLevel: 4, exclusive: false, description: '幸运 +10% / 级' },
  P05: { id: 'P05', name: '持续强化', effect: 'duration', perLevel: 10, maxLevel: 4, exclusive: false, description: '持续 +10% / 级' },
  P06: { id: 'P06', name: '持续与数量', effect: 'durationAmount', perLevel: 10, maxLevel: 4, exclusive: false, description: '持续 +10% / 级；L1/L2 数量 +1，L3/L4 数量 +2' },
  P07: { id: 'P07', name: '冷却缩减', effect: 'cooldown', perLevel: 6, maxLevel: 4, exclusive: false, description: '冷却 -6% / 级' },
  P08: { id: 'P08', name: '贪婪强化', effect: 'greed', perLevel: 10, maxLevel: 4, exclusive: false, description: '金币获取 +10% / 级' },
  SI01: { id: 'SI01', name: 'W09 威力', effect: 'w09Damage', perLevel: 10, maxLevel: 4, exclusive: true, description: 'W09/WE09 伤害 +10% / 级' },
  SI02: { id: 'SI02', name: 'W09 范围', effect: 'w09Area', perLevel: 10, maxLevel: 4, exclusive: true, description: 'W09/WE09 范围 +10% / 级' },
  SI03: { id: 'SI03', name: 'W09 弹速', effect: 'w09ProjSpeed', perLevel: 10, maxLevel: 4, exclusive: true, description: 'W09/WE09 弹速 +10% / 级' },
  SI04: { id: 'SI04', name: 'W09 冷却', effect: 'w09Cooldown', perLevel: 6, maxLevel: 4, exclusive: true, description: 'W09/WE09 冷却 -6% / 级' },
};

function enemy(id: string, name: string, category: EnemyCategory, hp: number, damage: number, speed: number, armor: number,
  xp: number, goldChance: number, goldAmount: number, radius: number, behavior: EnemyBehavior, description: string): EnemyDef {
  return { id, name, category, hp, damage, speed, armor, xp, goldChance, goldAmount, radius, behavior, description };
}

const BUILT_ENEMIES: Record<string, EnemyDef> = {};
(function buildEnemies() {
  const list: EnemyDef[] = [
    enemy('E01', '基础追击者', 'normal', 18, 8, 55, 0, 1, 0.05, 1, 14, 'chase', '直线追击'),
    enemy('E02', '快速绕行者', 'normal', 10, 6, 110, 0, 1, 0.04, 1, 12, 'strafe', '快速绕行'),
    enemy('E03', '蓄力冲锋者', 'normal', 28, 12, 70, 0, 2, 0.06, 1, 15, 'charge', '蓄力 0.6 秒后直冲 0.4 秒，冷却 3 秒'),
    enemy('E04', '缓慢重甲', 'normal', 90, 14, 35, 2, 4, 0.10, 2, 20, 'slow', '缓慢推进，击退与定身抗性'),
    enemy('E05', '分裂体', 'normal', 36, 9, 60, 0, 2, 0.05, 1, 16, 'splitter', '死亡分裂为 2 个派生单位'),
    enemy('E06', '远程射手', 'normal', 30, 10, 60, 0, 3, 0.08, 2, 14, 'ranged', '保持约 300 px，每 3 秒发射敌方弹道'),
    enemy('E07', '区域施放者', 'normal', 45, 10, 20, 0, 3, 0.08, 1, 16, 'zone-setter', '每 6 秒生成伤害区域，死亡时也释放'),
    enemy('E08', '弧线绕行者', 'normal', 22, 8, 80, 0, 2, 0.05, 1, 13, 'arc', '绕行为主，受击后短时加速'),
    enemy('E09', '加速光环', 'normal', 55, 8, 50, 1, 4, 0.10, 2, 17, 'buffer', '周期性使附近敌人加速'),
    enemy('E10', '减速带', 'normal', 50, 9, 65, 0, 3, 0.07, 1, 16, 'trail', '留下减速带'),
    enemy('E11', '重甲推进', 'normal', 120, 18, 40, 5, 5, 0.15, 3, 22, 'tank', '高护甲，击退与定身抗性'),
    enemy('E12', '瞬移者', 'normal', 24, 14, 70, 0, 3, 0.06, 1, 14, 'teleport', '每 4 秒朝玩家瞬移 160 px'),
    enemy('E05_MINI', 'E05 派生单位', 'normal', 8, 5, 90, 0, 1, 0, 0, 10, 'chase', 'E05 死亡分裂出的派生单位'),
    enemy('EL01', '精英·区域', 'elite', 180, 16, 60, 2, 20, 1, 30, 30, 'elite-aoe', '6 秒范围攻击；12 秒召唤 3 个 E02'),
    enemy('EL02', '精英·冲锋', 'elite', 260, 20, 55, 3, 30, 1, 40, 32, 'elite-charge', '0.8 秒蓄力直线冲锋；撞墙眩晕；留下减速带'),
    enemy('EL03', '精英·环形弹幕', 'elite', 360, 24, 50, 4, 40, 1, 50, 34, 'elite-ring', '4 秒环形弹幕；8 秒瞬移 200'),
    enemy('B01', '首领·环弹', 'boss', 1800, 20, 45, 3, 100, 1, 150, 52, 'boss-b01', '4 秒 8 枚环形慢弹；10 秒召唤 4 个 E02；玩家距离过远时瞬移'),
    enemy('B02', '首领·冲锋', 'boss', 4200, 28, 55, 5, 200, 1, 250, 58, 'boss-b02', '直线冲锋；8 秒跃起范围攻击；5 秒 6 枚扇形弹'),
    enemy('B03', '首领·终焉', 'boss', 7500, 35, 50, 6, 400, 1, 500, 62, 'boss-b03', '两圈环弹；预警传送；召唤；二阶段加速'),
  ];
  for (const e of list) BUILT_ENEMIES[e.id] = e;
})();

function row(start: number, end: number, target: number, weights: Record<string, number>): WaveRow {
  return { start, end, target, weights };
}

function buildStages(): Record<string, StageDef> {
  // Built-in fallback mirrors config/stages.json v0.17: all stages are 20:00 and share the
  // locked minute rows, optional B01 at 17:30 and one-time event timeline.
  const waves: WaveRow[] = [
    row(0, 60, 8, {"E01": 70, "E02": 30}),
    row(60, 120, 12, {"E01": 55, "E02": 45}),
    row(120, 180, 16, {"E01": 40, "E02": 60}),
    row(180, 240, 20, {"E01": 25, "E02": 55, "E03": 20}),
    row(240, 300, 26, {"E01": 15, "E02": 45, "E03": 25, "E04": 15}),
    row(300, 360, 30, {"E01": 10, "E02": 35, "E03": 25, "E04": 20, "E05": 10}),
    row(360, 420, 36, {"E02": 20, "E03": 25, "E04": 25, "E05": 20, "E06": 10}),
    row(420, 480, 40, {"E02": 10, "E03": 20, "E04": 25, "E05": 25, "E06": 20}),
    row(480, 540, 46, {"E03": 15, "E04": 20, "E05": 25, "E06": 20, "E07": 20}),
    row(540, 600, 52, {"E03": 10, "E04": 15, "E05": 20, "E06": 25, "E07": 20, "E08": 10}),
    row(600, 660, 58, {"E04": 10, "E05": 20, "E06": 20, "E07": 20, "E08": 15, "E09": 5, "E10": 10}),
    row(660, 720, 62, {"E04": 10, "E05": 15, "E06": 20, "E07": 20, "E08": 15, "E09": 10, "E10": 10}),
    row(720, 780, 68, {"E05": 10, "E06": 15, "E07": 20, "E08": 15, "E09": 15, "E10": 15, "E11": 10}),
    row(780, 840, 74, {"E06": 10, "E07": 15, "E08": 20, "E09": 15, "E10": 15, "E11": 15, "E12": 10}),
    row(840, 900, 80, {"E06": 10, "E07": 15, "E08": 15, "E09": 20, "E10": 15, "E11": 15, "E12": 10}),
    row(900, 960, 84, {"E07": 10, "E08": 15, "E09": 20, "E10": 20, "E11": 20, "E12": 15}),
    row(960, 1020, 90, {"E07": 5, "E08": 10, "E09": 20, "E10": 20, "E11": 25, "E12": 20}),
    row(1020, 1080, 96, {"E08": 5, "E09": 20, "E10": 20, "E11": 25, "E12": 30}),
    row(1080, 1140, 102, {"E09": 15, "E10": 20, "E11": 30, "E12": 35}),
    row(1140, 1200, 110, {"E09": 10, "E10": 20, "E11": 30, "E12": 40}),
  ];
  const scripted = [{ from: 180, to: 200, ids: ['E03', 'E03', 'E03', 'E03', 'E03', 'E03'] }, { from: 360, to: 380, ids: ['E03', 'E03', 'E03', 'E03', 'E03', 'E03'] }, { from: 600, to: 620, ids: ['E03', 'E03', 'E03', 'E03', 'E03', 'E03'] }, { from: 840, to: 860, ids: ['E03', 'E03', 'E03', 'E03', 'E03', 'E03'] }, { from: 1020, to: 1040, ids: ['E03', 'E03', 'E03', 'E03', 'E03', 'E03'] }];
  const make = (id: string, mapId: string): StageDef => ({
    id, name: id, mapId, duration: 1200, bossId: 'B01', bossTime: 1050,
    eliteId: 'EL01', eliteTimes: [180, 420, 660], enhancedEliteTime: 240, chestTime: 240,
    waves: waves.map(w => ({ start: w.start, end: w.end, target: w.target, weights: { ...w.weights } })),
    scripted: scripted.map(s => ({ from: s.from, to: s.to, ids: [...s.ids] })),
    modifiers: { hp: 1, damage: 1, speed: 1, xp: 1, gold: 1 },
  });
  return { S01: make('S01', 'M01'), S02: make('S02', 'M02'), S03: make('S03', 'M03') };
}

function mo(typeId: MapObstacleDef['typeId'], x: number, y: number, r: number, hp = 0): MapObstacleDef {
  return { typeId, x, y, w: 0, h: 0, r, hp };
}
function block(x: number, y: number, w: number, h: number): MapObstacleDef {
  return { typeId: 'obstacle', x, y, w, h, r: 0, hp: 0 };
}

function buildMaps(): Record<string, MapDef> {
  const m03: MapObstacleDef[] = [
    // Mirror config/maps.json M03: each bell has a solid circular body and a separate
    // flush, walkable trigger platform. The body is non-lootable theme scenery.
    { typeId: 'obstacle', x: 130, y: 1800, w: 0, h: 0, r: 55, hp: 0, solid: true, destructible: false },
    mo('MO03', 300, 1800, 60),
    { typeId: 'obstacle', x: 1800, y: 130, w: 0, h: 0, r: 55, hp: 0, solid: true, destructible: false },
    mo('MO03', 1800, 300, 60),
    { typeId: 'obstacle', x: 3470, y: 1800, w: 0, h: 0, r: 55, hp: 0, solid: true, destructible: false },
    mo('MO03', 3300, 1800, 60),
    mo('MO04', 320, 3430, 70),
  ];
  const streamingDecor = (): StreamingDecorConfig => ({ enabled: true, cellPx: 400, densityPct: 40, jitterPct: 22, radiusPx: 22, spawnClearPx: 240, streamMarginPx: 900, removeMarginPx: 1100 });
  return {
    M01: { id: 'M01', name: 'M01', width: 3600, height: 2400, spawnX: 1800, spawnY: 1200, infinite: true, streamingDecor: streamingDecor(), obstacles: [] },
    M02: { id: 'M02', name: 'M02', width: 4000, height: 2600, spawnX: 2000, spawnY: 1300, infinite: true, streamingDecor: streamingDecor(), obstacles: [] },
    M03: { id: 'M03', name: 'M03', width: 3600, height: 3600, spawnX: 1800, spawnY: 3380, infinite: true, streamingDecor: streamingDecor(), obstacles: m03 },
  };
}

const BUILT_HEROES: Record<string, HeroDef> = {
  C01: { id: 'C01', name: 'C01', hp: 100, armor: 0, startingWeapon: 'W01', weaponPool: HERO_POOL.slice(), passivePool: PASSIVE_POOL.slice(), exclusiveCards: [], skins: {}, traits: { xpGainMul: 1.1 } },
  C02: { id: 'C02', name: 'C02', hp: 120, armor: 1, startingWeapon: 'W03', weaponPool: HERO_POOL.slice(), passivePool: PASSIVE_POOL.slice(), exclusiveCards: [], skins: {}, traits: {} },
  C03: { id: 'C03', name: 'C03', hp: 100, armor: 0, startingWeapon: 'W05', weaponPool: HERO_POOL.slice(), passivePool: PASSIVE_POOL.slice(), exclusiveCards: [], skins: {}, traits: { areaMul: 1.1, durationMul: 1.1 } },
  C04: { id: 'C04', name: 'C04', hp: 90, armor: 0, startingWeapon: 'W06', weaponPool: HERO_POOL.slice(), passivePool: PASSIVE_POOL.slice(), exclusiveCards: [], skins: {}, traits: { amount: 1 } },
  C05: { id: 'C05', name: 'C05', hp: 95, armor: 0, startingWeapon: 'W09', weaponPool: ['W09'], passivePool: [], exclusiveCards: ['SI01','SI02','SI03','SI04'], skins: {}, traits: { w09DamageMul: 1.15 } },
  C06: { id: 'C06', name: 'C06', hp: 110, armor: 0, startingWeapon: 'W10', weaponPool: ['W10','W11','W12','W13','W14','W15','W16','W17'], passivePool: PASSIVE_POOL.slice(), exclusiveCards: [], skins: {}, traits: { gunCooldownMul: 0.9 } },
};

const BUILT_ITEMS: Record<string, ItemDef> = {
  ITEM01: { id: 'ITEM01', name: '经验球', radius: 8, description: '提供经验，自动吸附，同屏过多时合并', kind: 'xp_orb', autoAttract: true },
  ITEM02: { id: 'ITEM02', name: '金币', radius: 8, description: '立即入账的局外货币', kind: 'gold', autoAttract: true },
  ITEM03: { id: 'ITEM03', name: '治疗', radius: 12, description: '恢复 25 点生命', kind: 'heal', healAmount: 25 },
  ITEM04: { id: 'ITEM04', name: '磁吸', radius: 12, description: '收取场上全部经验球与金币', kind: 'collect_all' },
  ITEM05: { id: 'ITEM05', name: '清屏', radius: 12, description: '对屏幕内敌人造成 100 点伤害并清除敌方弹道', kind: 'screen_nuke', nukeDamage: 100, nukeCooldown: 90, nukeCooldownHeal: 10 },
  ITEM06: { id: 'ITEM06', name: '宝箱', radius: 30, description: '普通宝箱或进化宝箱', kind: 'chest_container' },
};

function cloneJson<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

export function createBuiltinContent(): SimContent {
  const passives = cloneJson(BUILT_PASSIVES);
  for (const key of Object.keys(passives)) {
    if (!passives[key].levels) passives[key].levels = buildLegacyPassiveLevels(passives[key]);
  }
  return {
    schemaVersion: 1,
    heroes: cloneJson(BUILT_HEROES),
    weapons: cloneJson(BUILT_WEAPONS),
    passives,
    enemies: cloneJson(BUILT_ENEMIES),
    stages: buildStages(),
    maps: buildMaps(),
    items: cloneJson(BUILT_ITEMS),
    defaultUnlockedWeapons: ['W01', 'W02', 'W10'],
    sharedWeapons: ['W01', 'W02', 'W03', 'W04', 'W05', 'W06', 'W07', 'W08', 'W10'],
    viewport: { width: 720, height: 1280 },
    playerRadius: 14,
    xpOrbRadius: 8,
    chestRadius: 30,
    progression: { training: { catalog: DEFAULT_TRAINING.map(d => ({ ...d })) } },
  };
}

/** Shape accepted by the config adapter. Every member is optional; missing members fall back to the built-in docs tables. */
export interface SimContentSources {
  weapons?: unknown;
  passives?: unknown;
  enemies?: unknown;
  maps?: unknown;
  stages?: unknown;
  items?: unknown;
  heroes?: unknown;
  texts?: unknown;
  progression?: unknown;
}

/** Raised when a supplied config section has an unusable shape or value. Messages always include the failing config path. */
export class ContentConfigError extends Error {
  readonly path: string;
  constructor(path: string, message: string) {
    super('[content-config] ' + path + ': ' + message);
    this.name = 'ContentConfigError';
    this.path = path;
    Object.setPrototypeOf(this, ContentConfigError.prototype);
  }
}

type JsonObject = Record<string, unknown>;

function valueKind(v: unknown): string {
  if (v === null) return 'null';
  if (Array.isArray(v)) return 'array';
  return typeof v;
}

function fail(path: string, message: string): never {
  throw new ContentConfigError(path, message);
}

function isObject(v: unknown): v is JsonObject {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function reqObject(v: unknown, path: string): JsonObject {
  if (!isObject(v)) fail(path, 'expected object, got ' + valueKind(v));
  return v;
}

function reqArray(v: unknown, path: string): unknown[] {
  if (!Array.isArray(v)) fail(path, 'expected array, got ' + valueKind(v));
  return v;
}

function reqString(v: unknown, path: string): string {
  if (typeof v !== 'string' || v.length === 0) fail(path, 'expected non-empty string, got ' + valueKind(v));
  return v;
}

function reqNumber(v: unknown, path: string): number {
  if (typeof v !== 'number' || !Number.isFinite(v)) fail(path, 'expected finite number, got ' + valueKind(v) + ' ' + String(v));
  return v;
}

function reqInteger(v: unknown, path: string, min: number): number {
  const n = reqNumber(v, path);
  if (!Number.isInteger(n) || n < min) fail(path, 'expected integer >= ' + min + ', got ' + String(v));
  return n;
}

function optNumber(v: unknown, path: string, fallback: number): number {
  if (v === undefined) return fallback;
  return reqNumber(v, path);
}

function optString(v: unknown, path: string, fallback: string): string {
  if (v === undefined) return fallback;
  return reqString(v, path);
}

function optBoolean(v: unknown, path: string, fallback: boolean): boolean {
  if (v === undefined) return fallback;
  if (typeof v !== 'boolean') fail(path, 'expected boolean, got ' + valueKind(v));
  return v;
}

function optInteger(v: unknown, path: string, fallback: number, min: number): number {
  if (v === undefined) return fallback;
  return reqInteger(v, path, min);
}

function stringArray(v: unknown, path: string): string[] {
  const arr = reqArray(v, path);
  return arr.map((entry, i) => reqString(entry, path + '[' + i + ']'));
}

/** Reads a raw wrapper (for example { weapons: [...] }) or an already-flattened array. Multiple wrapper keys are concatenated. */
function collectRecords(raw: unknown, kind: string, wrapperKeys: string[]): unknown[] | undefined {
  if (raw === undefined || raw === null) return undefined;
  if (Array.isArray(raw)) return raw;
  if (!isObject(raw)) fail(kind, 'expected array or object, got ' + valueKind(raw));
  const out: unknown[] = [];
  let found = false;
  for (const key of wrapperKeys) {
    const value = raw[key];
    if (value === undefined || value === null) continue;
    const list = reqArray(value, kind + '.' + key);
    found = true;
    for (const entry of list) out.push(entry);
  }
  if (!found) fail(kind, 'expected an array or an object with one of: ' + wrapperKeys.join(', '));
  return out;
}

// ---------------------------------------------------------------------------
// Weapons
// ---------------------------------------------------------------------------

function parseWeapons(raw: unknown): Record<string, WeaponDef> {
  const list = collectRecords(raw, 'weapons', ['weapons']);
  if (!list) fail('weapons', 'missing weapons data');
  if (list.length === 0) fail('weapons', 'expected at least one weapon entry');
  const out = cloneJson(BUILT_WEAPONS);
  const seen: Record<string, boolean> = {};
  for (let i = 0; i < list.length; i++) {
    const entryPath = 'weapons[' + i + ']';
    const o = reqObject(list[i], entryPath);
    const id = reqString(o.id, entryPath + '.id');
    const path = 'weapons[' + id + ']';
    if (seen[id]) fail(path, 'duplicate weapon id');
    seen[id] = true;
    const builtin = BUILT_WEAPONS[id];
    if (!builtin) fail(path, 'unknown weapon id: no builtin pattern metadata exists for this id');
    const def = cloneJson(builtin);

    if (o.name !== undefined) def.name = reqString(o.name, path + '.name');
    if (o.name_key !== undefined) def.nameKey = reqString(o.name_key, path + '.name_key');

    let evolved = def.evolved;
    if (o.form !== undefined) {
      const form = reqString(o.form, path + '.form');
      if (form !== 'base' && form !== 'evolved') fail(path + '.form', "expected 'base' or 'evolved', got " + form);
      evolved = form === 'evolved';
    }
    if (o.evolved !== undefined) {
      if (typeof o.evolved !== 'boolean') fail(path + '.evolved', 'expected boolean, got ' + valueKind(o.evolved));
      evolved = o.evolved;
    }
    def.evolved = evolved;
    if (evolved) {
      const from = optString(o.evolved_from, path + '.evolved_from', builtin.evolvesFrom ?? builtin.baseId);
      def.evolvesFrom = from;
      def.baseId = from;
      if (o.level_cap !== undefined) {
        const cap = reqInteger(o.level_cap, path + '.level_cap', 1);
        if (cap !== 1) fail(path + '.level_cap', 'evolved weapons are single-level; expected level_cap 1, got ' + cap);
        def.maxLevel = 0;
      } else if (o.maxLevel !== undefined) {
        def.maxLevel = reqInteger(o.maxLevel, path + '.maxLevel', 0);
      } else if (o.form !== undefined) {
        def.maxLevel = 0;
      }
    } else {
      def.baseId = id;
      delete def.evolvesFrom;
      if (o.level_cap !== undefined) def.maxLevel = reqInteger(o.level_cap, path + '.level_cap', 1);
      else if (o.maxLevel !== undefined) def.maxLevel = reqInteger(o.maxLevel, path + '.maxLevel', 1);
      else if (o.form !== undefined) def.maxLevel = 6;
    }

    if (o.levels !== undefined) {
      const rawLevels = reqArray(o.levels, path + '.levels');
      if (rawLevels.length === 0) fail(path + '.levels', 'expected at least one level entry');
      const levels: WeaponLevelDef[] = [];
      for (let j = 0; j < rawLevels.length; j++) {
        const lp = path + '.levels[' + j + ']';
        const lo = reqObject(rawLevels[j], lp);
        const level = reqInteger(lo.level, lp + '.level', 1);
        if (level !== j + 1) fail(lp + '.level', 'levels must be ordered 1..N without gaps or duplicates; expected ' + (j + 1) + ', got ' + level);
        const baseDamage = reqNumber(lo.base_damage, lp + '.base_damage');
        if (baseDamage < 0) fail(lp + '.base_damage', 'must be >= 0, got ' + baseDamage);
        const cooldownSeconds = reqNumber(lo.cooldown_seconds, lp + '.cooldown_seconds');
        if (cooldownSeconds <= 0) fail(lp + '.cooldown_seconds', 'must be > 0, got ' + cooldownSeconds);
        const damageCoefficient = optNumber(lo.damage_coefficient, lp + '.damage_coefficient', 1);
        const cooldownCoefficient = optNumber(lo.cooldown_coefficient, lp + '.cooldown_coefficient', 1);
        levels.push({ level, baseDamage, cooldownSeconds, damageCoefficient, cooldownCoefficient });
      }
      if (evolved && levels.length !== 1) fail(path + '.levels', 'evolved weapons require exactly one level entry, got ' + levels.length);
      def.levels = levels;
      def.damage = levels[0].baseDamage;
      def.cooldown = levels[0].cooldownSeconds;
    } else {
      // Legacy scalar overlay (kept for small synthetic configs). Real configs always provide levels[].
      let touched = false;
      const scalarKeys: Array<'damage' | 'cooldown' | 'count' | 'radius' | 'speed' | 'duration' | 'pierce'> =
        ['damage', 'cooldown', 'count', 'radius', 'speed', 'duration', 'pierce'];
      for (const key of scalarKeys) {
        if (o[key] !== undefined) {
          const value = reqNumber(o[key], path + '.' + key);
          if (value < 0) fail(path + '.' + key, 'must be >= 0, got ' + value);
          if (key === 'cooldown' && value <= 0) fail(path + '.cooldown', 'must be > 0, got ' + value);
          def[key] = value;
          touched = true;
        }
      }
      if (touched) {
        def.levels = evolved ? builtinEvolvedLevels(def.damage, def.cooldown) : builtinBaseLevels(def.damage, def.cooldown);
        def.damage = def.levels[0].baseDamage;
        def.cooldown = def.levels[0].cooldownSeconds;
      }
    }

    if (o.tags !== undefined) {
      const tags = stringArray(o.tags, path + '.tags');
      def.configTags = tags.slice();
      // Engine-facing semantic tags are derived from config tags. Raw WE10 has a bullet-chain 'CHAIN' tag
      // that must not be confused with the W09/WE09 ricochet lineage, which is identified by W09_LINE.
      const engineTags: string[] = [];
      if (tags.indexOf('W09_LINE') >= 0) engineTags.push('CHAIN');
      if (tags.indexOf('GUN') >= 0) engineTags.push('GUN');
      def.tags = engineTags;
    }
    if (o.params !== undefined && o.params !== null) def.params = cloneJson(reqObject(o.params, path + '.params'));
    if (o.milestones !== undefined && o.milestones !== null) def.milestones = cloneJson(reqObject(o.milestones, path + '.milestones'));

    if (o.evolution_requirement !== undefined && o.evolution_requirement !== null) {
      const req = reqObject(o.evolution_requirement, path + '.evolution_requirement');
      def.evolutionRequirement = cloneJson(req);
      if (!evolved) {
        const exclusive = req.exclusive_passive_any_of;
        if (exclusive !== undefined) {
          def.evolveWith = stringArray(exclusive, path + '.evolution_requirement.exclusive_passive_any_of');
          def.evolveAny = true;
        } else if (req.passive_id !== undefined && req.passive_id !== null) {
          def.evolveWith = [reqString(req.passive_id, path + '.evolution_requirement.passive_id')];
          def.evolveAny = req.any_of === true;
        } else if (req.passive_ids !== undefined) {
          def.evolveWith = stringArray(req.passive_ids, path + '.evolution_requirement.passive_ids');
          def.evolveAny = req.any_of === true;
        }
      }
    }
    if (o.source !== undefined) { /* source is adapter metadata, never read from raw config */ }
    def.source = 'config';
    out[id] = def;
  }

  // Wire evolution links from the parsed table, then let explicit evolution_pairs in the raw wrapper add/override links.
  for (const id of Object.keys(out)) delete out[id].evolvesTo;
  for (const id of Object.keys(out)) {
    const def = out[id];
    if (def.evolved && def.evolvesFrom && out[def.evolvesFrom]) out[def.evolvesFrom].evolvesTo = id;
  }
  if (isObject(raw) && raw.evolution_pairs !== undefined) {
    const pairs = reqArray(raw.evolution_pairs, 'weapons.evolution_pairs');
    for (let i = 0; i < pairs.length; i++) {
      const pp = 'weapons.evolution_pairs[' + i + ']';
      const pair = reqObject(pairs[i], pp);
      const baseId = reqString(pair.base_weapon_id, pp + '.base_weapon_id');
      const evolvedId = reqString(pair.evolved_weapon_id, pp + '.evolved_weapon_id');
      if (!out[baseId]) fail(pp + '.base_weapon_id', 'unknown base weapon id ' + baseId);
      if (!out[evolvedId]) fail(pp + '.evolved_weapon_id', 'unknown evolved weapon id ' + evolvedId);
      out[baseId].evolvesTo = evolvedId;
    }
  }
  return out;
}

// ---------------------------------------------------------------------------
// Passives
// ---------------------------------------------------------------------------

const GENERAL_ATTR_TO_EFFECT: Record<string, PassiveEffectKey> = {
  ATTR_MIGHT: 'might',
  ATTR_PROJECTILE_SPEED: 'projectileSpeed',
  ATTR_AREA: 'area',
  ATTR_LUCK: 'luck',
  ATTR_DURATION: 'duration',
  ATTR_COOLDOWN: 'cooldown',
  ATTR_GREED: 'greed',
};

const EXCLUSIVE_CHANNEL_TO_EFFECT: Record<string, PassiveEffectKey> = {
  damage_multiplier: 'w09Damage',
  area_multiplier: 'w09Area',
  projectile_speed_multiplier: 'w09ProjSpeed',
  cooldown_multiplier: 'w09Cooldown',
};

function classifyPassiveEffects(path: string, effects: PassiveLevelEffectDef[]): { effect: PassiveEffectKey; perLevel: number } {
  const primary = effects[0];
  if (!primary) fail(path, 'expected at least one effect');
  if (primary.channel !== undefined) {
    const effect = EXCLUSIVE_CHANNEL_TO_EFFECT[primary.channel];
    if (!effect) fail(path + '.channel', 'unknown exclusive passive channel ' + primary.channel);
    const value = reqNumber(primary.value, path + '.value');
    return { effect, perLevel: value * 100 };
  }
  if (primary.attribute !== undefined) {
    const mapped = GENERAL_ATTR_TO_EFFECT[primary.attribute];
    if (!mapped) fail(path + '.attribute', 'unknown passive attribute ' + primary.attribute);
    let effect: PassiveEffectKey = mapped;
    if (primary.attribute === 'ATTR_DURATION') {
      for (const eff of effects) if (eff.attribute === 'ATTR_AMOUNT') effect = 'durationAmount';
    }
    const value = reqNumber(primary.value, path + '.value');
    return { effect, perLevel: value * 100 };
  }
  fail(path, "unrecognized passive effect: expected an 'attribute' (ATTR_*) or 'channel'");
}

/** Validates every configured level effect, not only the first-level template used for legacy metadata. */
function validatePassiveLevelEffect(path: string, effect: Record<string, unknown>): void {
  const channel = effect.channel;
  const attribute = effect.attribute;
  if (channel !== undefined) {
    if (attribute !== undefined) fail(path, "effect cannot declare both 'channel' and 'attribute'");
    if (typeof channel !== 'string' || !EXCLUSIVE_CHANNEL_TO_EFFECT[channel]) {
      fail(path + '.channel', 'unknown exclusive passive channel ' + String(channel));
    }
    reqNumber(effect.value, path + '.value');
    return;
  }
  if (attribute !== undefined) {
    if (typeof attribute !== 'string' || (!GENERAL_ATTR_TO_EFFECT[attribute] && attribute !== 'ATTR_AMOUNT')) {
      fail(path + '.attribute', 'unknown passive attribute ' + String(attribute));
    }
    reqNumber(effect.value, path + '.value');
    return;
  }
  fail(path, "unrecognized passive effect: expected an 'attribute' (ATTR_*) or 'channel'");
}

/** Rebuilds raw per-level effects for built-ins and legacy scalar passives using the same fallback curve as docs/02. */
function buildLegacyPassiveLevels(def: PassiveDef): PassiveLevelDef[] {
  const levels: PassiveLevelDef[] = [];
  const generalAttr: Partial<Record<PassiveEffectKey, string>> = {
    might: 'ATTR_MIGHT', projectileSpeed: 'ATTR_PROJECTILE_SPEED', area: 'ATTR_AREA', luck: 'ATTR_LUCK',
    duration: 'ATTR_DURATION', durationAmount: 'ATTR_DURATION', cooldown: 'ATTR_COOLDOWN', greed: 'ATTR_GREED',
  };
  for (let level = 1; level <= def.maxLevel; level++) {
    const effects: PassiveLevelEffectDef[] = [];
    if (!def.exclusive) {
      const attr = generalAttr[def.effect];
      if (!attr) fail('passives[' + def.id + '].effect', 'cannot build legacy levels for unknown general effect ' + def.effect);
      effects.push({
        attribute: attr,
        operation: def.effect === 'cooldown' ? 'add_cooldown_reduction' : 'add_percent',
        value: (def.perLevel * level) / 100,
        unit: 'fraction',
      });
      if (def.effect === 'durationAmount') {
        effects.push({ attribute: 'ATTR_AMOUNT', operation: 'add_flat', value: level >= 3 ? 2 : 1, unit: 'count_units' });
      }
    } else {
      const channelByEffect: Partial<Record<PassiveEffectKey, string>> = {
        w09Damage: 'damage_multiplier', w09Area: 'area_multiplier', w09ProjSpeed: 'projectile_speed_multiplier', w09Cooldown: 'cooldown_multiplier',
      };
      const channel = channelByEffect[def.effect];
      if (!channel) fail('passives[' + def.id + '].effect', 'cannot build legacy levels for unknown exclusive effect ' + def.effect);
      const subtractive = def.effect === 'w09Cooldown';
      effects.push({
        channel,
        operation: subtractive ? 'local_multiplier_subtractive_term' : 'local_multiplier_additive_term',
        value: subtractive ? 1 - (def.perLevel * level) / 100 : 1 + (def.perLevel * level) / 100,
        per_level_term: def.perLevel / 100,
        unit: 'local_multiplier',
      });
    }
    levels.push({ level, effects });
  }
  return levels;
}

function parsePassives(raw: unknown): Record<string, PassiveDef> {
  const list = collectRecords(raw, 'passives', ['passives', 'exclusive_passives']);
  if (!list) fail('passives', 'missing passives data');
  if (list.length === 0) fail('passives', 'expected at least one passive entry');
  const out = cloneJson(BUILT_PASSIVES);
  const seen: Record<string, boolean> = {};
  for (let i = 0; i < list.length; i++) {
    const entryPath = 'passives[' + i + ']';
    const o = reqObject(list[i], entryPath);
    const id = reqString(o.id, entryPath + '.id');
    const path = 'passives[' + id + ']';
    if (seen[id]) fail(path, 'duplicate passive id');
    seen[id] = true;
    const builtin = BUILT_PASSIVES[id];
    if (!builtin && o.levels === undefined) fail(path, 'unknown passive id: levels[] is required for a new passive');
    const def: PassiveDef = builtin ? cloneJson(builtin) : {
      id, name: id, effect: 'might', perLevel: 0, maxLevel: 4, exclusive: false, description: '',
    };

    if (o.name !== undefined) def.name = reqString(o.name, path + '.name');
    if (o.name_key !== undefined) def.nameKey = reqString(o.name_key, path + '.name_key');
    if (o.kind !== undefined) {
      const kind = reqString(o.kind, path + '.kind');
      if (kind !== 'general' && kind !== 'exclusive') fail(path + '.kind', "expected 'general' or 'exclusive', got " + kind);
      def.kind = kind;
      def.exclusive = kind === 'exclusive';
    } else if (o.exclusive !== undefined) {
      if (typeof o.exclusive !== 'boolean') fail(path + '.exclusive', 'expected boolean, got ' + valueKind(o.exclusive));
      def.exclusive = o.exclusive;
    }
    if (o.level_cap !== undefined) def.maxLevel = reqInteger(o.level_cap, path + '.level_cap', 1);
    else if (o.maxLevel !== undefined) def.maxLevel = reqInteger(o.maxLevel, path + '.maxLevel', 1);
    if (o.pairing !== undefined && o.pairing !== null) def.pairing = cloneJson(reqObject(o.pairing, path + '.pairing'));

    if (o.levels !== undefined) {
      const rawLevels = reqArray(o.levels, path + '.levels');
      if (rawLevels.length === 0) fail(path + '.levels', 'expected at least one level entry');
      const levels: PassiveLevelDef[] = [];
      for (let j = 0; j < rawLevels.length; j++) {
        const lp = path + '.levels[' + j + ']';
        const lo = reqObject(rawLevels[j], lp);
        const level = reqInteger(lo.level, lp + '.level', 1);
        if (level !== j + 1) fail(lp + '.level', 'levels must be ordered 1..N without gaps or duplicates; expected ' + (j + 1) + ', got ' + level);
        const rawEffects = reqArray(lo.effects, lp + '.effects');
        if (rawEffects.length === 0) fail(lp + '.effects', 'expected at least one effect');
        const effects: PassiveLevelEffectDef[] = [];
        for (let k = 0; k < rawEffects.length; k++) {
          const ep = lp + '.effects[' + k + ']';
          const eo = reqObject(rawEffects[k], ep);
          validatePassiveLevelEffect(ep, eo);
          const eff = cloneJson(eo) as PassiveLevelEffectDef;
          if (eo.per_level_term !== undefined) reqNumber(eo.per_level_term, ep + '.per_level_term');
          effects.push(eff);
        }
        levels.push({ level, effects });
      }
      const first = classifyPassiveEffects(path + '.levels[0].effects[0]', levels[0].effects);
      def.effect = first.effect;
      def.perLevel = first.perLevel;
      def.levels = levels;
    } else {
      let touched = false;
      if (o.effect !== undefined) {
        const effect = reqString(o.effect, path + '.effect');
        const allowed: Record<PassiveEffectKey, boolean> = {
          might: true, projectileSpeed: true, area: true, luck: true, duration: true, durationAmount: true,
          cooldown: true, greed: true, w09Damage: true, w09Area: true, w09ProjSpeed: true, w09Cooldown: true,
        };
        if (!allowed[effect as PassiveEffectKey]) fail(path + '.effect', 'unknown passive effect ' + effect);
        def.effect = effect as PassiveEffectKey;
        touched = true;
      }
      if (o.perLevel !== undefined) { def.perLevel = reqNumber(o.perLevel, path + '.perLevel'); touched = true; }
      if (touched) def.levels = buildLegacyPassiveLevels(def);
    }
    if (!def.levels) def.levels = buildLegacyPassiveLevels(def);
    def.source = 'config';
    out[id] = def;
  }
  return out;
}

// ---------------------------------------------------------------------------
// Enemies
// ---------------------------------------------------------------------------

function deriveEnemyBehavior(category: EnemyCategory, tags: string[], path: string): EnemyBehavior {
  const has = (tag: string): boolean => tags.indexOf(tag) >= 0;
  if (category === 'normal') {
    if (has('heavy_armor')) return 'tank';
    if (has('slow_advance')) return 'slow';
    if (has('direct_chaser')) return 'chase';
    if (has('circling_chaser')) return 'strafe';
    if (has('charger')) return 'charge';
    if (has('splitter')) return 'splitter';
    if (has('ranged')) return 'ranged';
    if (has('hazard_spawner')) return 'zone-setter';
    if (has('arc_chaser')) return 'arc';
    if (has('buffer') || has('aura')) return 'buffer';
    if (has('slow_trail')) return 'trail';
    if (has('tank')) return 'tank';
    if (has('blink')) return 'teleport';
    fail(path + '.behavior_tags', 'no normal-enemy behavior matches tags [' + tags.join(', ') + ']');
  }
  if (category === 'elite') {
    if (has('area_slam')) return 'elite-aoe';
    if (has('charger')) return 'elite-charge';
    if (has('ring_barrage')) return 'elite-ring';
    fail(path + '.behavior_tags', 'no elite behavior matches tags [' + tags.join(', ') + ']');
  }
  if (has('double_ring_barrage') || has('low_hp_phase')) return 'boss-b03';
  if (has('fan_barrage') || has('leap_slam')) return 'boss-b02';
  if (has('ring_barrage')) return 'boss-b01';
  fail(path + '.behavior_tags', 'no boss behavior matches tags [' + tags.join(', ') + ']');
}

function parseEnemies(raw: unknown): Record<string, EnemyDef> {
  const list = collectRecords(raw, 'enemies', ['enemies', 'elites', 'bosses']);
  if (!list) fail('enemies', 'missing enemies data');
  if (list.length === 0) fail('enemies', 'expected at least one enemy entry');
  const out = cloneJson(BUILT_ENEMIES);
  const seen: Record<string, boolean> = {};
  for (let i = 0; i < list.length; i++) {
    const entryPath = 'enemies[' + i + ']';
    const o = reqObject(list[i], entryPath);
    const id = reqString(o.id, entryPath + '.id');
    const path = 'enemies[' + id + ']';
    if (seen[id]) fail(path, 'duplicate enemy id');
    seen[id] = true;
    const builtin = BUILT_ENEMIES[id];
    const def: EnemyDef = builtin ? cloneJson(builtin) : {
      id, name: id, category: 'normal', hp: 0, damage: 0, speed: 0, armor: 0, xp: 0,
      goldChance: 0, goldAmount: 0, radius: 12, behavior: 'chase', description: '',
    };

    if (o.name !== undefined) def.name = reqString(o.name, path + '.name');
    if (o.display_name_key !== undefined) def.nameKey = reqString(o.display_name_key, path + '.display_name_key');

    let category: EnemyCategory = builtin ? (builtin.tier ?? builtin.category) : 'normal';
    if (o.tier !== undefined) {
      const tier = reqString(o.tier, path + '.tier');
      if (tier !== 'normal' && tier !== 'elite' && tier !== 'boss') fail(path + '.tier', "expected 'normal', 'elite' or 'boss', got " + tier);
      category = tier;
    } else if (o.category !== undefined) {
      const legacyCategory = reqString(o.category, path + '.category');
      if (legacyCategory !== 'normal' && legacyCategory !== 'elite' && legacyCategory !== 'boss') fail(path + '.category', 'expected normal, elite or boss');
      category = legacyCategory;
    }
    def.tier = category;
    def.category = category;

    if (o.base_stats !== undefined) {
      const stats = reqObject(o.base_stats, path + '.base_stats');
      def.hp = reqNumber(stats.hp, path + '.base_stats.hp');
      def.damage = reqNumber(stats.damage, path + '.base_stats.damage');
      def.speed = reqNumber(stats.move_speed_px_s, path + '.base_stats.move_speed_px_s');
      def.armor = reqNumber(stats.armor, path + '.base_stats.armor');
      def.xp = reqNumber(stats.xp, path + '.base_stats.xp');
      if (def.hp <= 0) fail(path + '.base_stats.hp', 'must be > 0, got ' + def.hp);
      if (def.damage < 0) fail(path + '.base_stats.damage', 'must be >= 0, got ' + def.damage);
      if (def.speed < 0) fail(path + '.base_stats.move_speed_px_s', 'must be >= 0, got ' + def.speed);
      if (def.armor < 0) fail(path + '.base_stats.armor', 'must be >= 0, got ' + def.armor);
      if (def.xp < 0) fail(path + '.base_stats.xp', 'must be >= 0, got ' + def.xp);
      const drop = reqObject(stats.gold_drop, path + '.base_stats.gold_drop');
      const type = reqString(drop.type, path + '.base_stats.gold_drop.type');
      const amount = reqNumber(drop.amount, path + '.base_stats.gold_drop.amount');
      if (amount < 0) fail(path + '.base_stats.gold_drop.amount', 'must be >= 0, got ' + amount);
      if (type === 'guaranteed') {
        const chancePct = optNumber(drop.chance_pct, path + '.base_stats.gold_drop.chance_pct', 100);
        if (chancePct < 0 || chancePct > 100) fail(path + '.base_stats.gold_drop.chance_pct', 'must be within 0..100, got ' + chancePct);
        def.goldChance = 1;
        def.goldAmount = amount;
        def.goldDrop = { type, chancePct, amount };
      } else if (type === 'conditional') {
        const chancePct = reqNumber(drop.chance_pct, path + '.base_stats.gold_drop.chance_pct');
        if (chancePct < 0 || chancePct > 100) fail(path + '.base_stats.gold_drop.chance_pct', 'must be within 0..100, got ' + chancePct);
        def.goldChance = chancePct / 100;
        def.goldAmount = amount;
        def.goldDrop = { type, chancePct, amount };
      } else {
        fail(path + '.base_stats.gold_drop.type', "expected 'conditional' or 'guaranteed', got " + type);
      }
    } else {
      // Legacy scalar enemy fields (probability is 0..1 here).
      if (o.hp !== undefined) { def.hp = reqNumber(o.hp, path + '.hp'); if (def.hp <= 0) fail(path + '.hp', 'must be > 0'); }
      if (o.damage !== undefined) { def.damage = reqNumber(o.damage, path + '.damage'); if (def.damage < 0) fail(path + '.damage', 'must be >= 0'); }
      if (o.speed !== undefined) { def.speed = reqNumber(o.speed, path + '.speed'); if (def.speed < 0) fail(path + '.speed', 'must be >= 0'); }
      if (o.armor !== undefined) { def.armor = reqNumber(o.armor, path + '.armor'); if (def.armor < 0) fail(path + '.armor', 'must be >= 0'); }
      if (o.xp !== undefined) { def.xp = reqNumber(o.xp, path + '.xp'); if (def.xp < 0) fail(path + '.xp', 'must be >= 0'); }
      if (o.goldChance !== undefined) {
        def.goldChance = reqNumber(o.goldChance, path + '.goldChance');
        if (def.goldChance < 0 || def.goldChance > 1) fail(path + '.goldChance', 'must be within 0..1, got ' + def.goldChance);
      }
      if (o.goldAmount !== undefined) { def.goldAmount = reqNumber(o.goldAmount, path + '.goldAmount'); if (def.goldAmount < 0) fail(path + '.goldAmount', 'must be >= 0'); }
    }

    if (o.behavior_tags !== undefined) {
      def.behaviorTags = stringArray(o.behavior_tags, path + '.behavior_tags');
      def.behavior = deriveEnemyBehavior(category, def.behaviorTags, path);
    } else if (!builtin) {
      fail(path + '.behavior_tags', 'required for a new enemy id');
    }
    if (o.behaviors !== undefined) def.behaviors = cloneJson(reqObject(o.behaviors, path + '.behaviors'));
    if (o.telegraph !== undefined) def.telegraph = cloneJson(reqObject(o.telegraph, path + '.telegraph'));
    if (o.size_class !== undefined) def.sizeClass = reqString(o.size_class, path + '.size_class');
    if (o.appears_in_stages !== undefined) def.appearsInStages = stringArray(o.appears_in_stages, path + '.appears_in_stages');
    if (o.forms !== undefined) def.forms = cloneJson(reqObject(o.forms, path + '.forms'));
    if (o.chest_drops !== undefined) def.chestDrops = cloneJson(o.chest_drops);
    if (o.defeat_rewards !== undefined) def.defeatRewards = cloneJson(reqObject(o.defeat_rewards, path + '.defeat_rewards'));
    if (o.notes !== undefined && o.notes !== null) def.notes = reqString(o.notes, path + '.notes');

    if (o.collision_radius_px !== undefined) {
      if (o.collision_radius_px === null) def.collisionRadiusPx = null;
      else {
        const radius = reqNumber(o.collision_radius_px, path + '.collision_radius_px');
        if (radius <= 0) fail(path + '.collision_radius_px', 'must be > 0 or null, got ' + radius);
        def.collisionRadiusPx = radius;
        def.radius = radius;
      }
    }
    if (o.radius !== undefined && o.collision_radius_px === undefined) {
      const radius = reqNumber(o.radius, path + '.radius');
      if (radius <= 0) fail(path + '.radius', 'must be > 0, got ' + radius);
      def.radius = radius;
    }
    if (o.description !== undefined) def.description = reqString(o.description, path + '.description');
    def.source = 'config';
    out[id] = def;
  }
  return out;
}

// ---------------------------------------------------------------------------
// Stages
// ---------------------------------------------------------------------------

function parseStages(raw: unknown): Record<string, StageDef> {
  const list = collectRecords(raw, 'stages', ['stages']);
  if (!list) fail('stages', 'missing stages data');
  if (list.length === 0) fail('stages', 'expected at least one stage entry');
  const out = buildStages();
  const seen: Record<string, boolean> = {};
  for (let i = 0; i < list.length; i++) {
    const entryPath = 'stages[' + i + ']';
    const o = reqObject(list[i], entryPath);
    const id = reqString(o.id, entryPath + '.id');
    const path = 'stages[' + id + ']';
    if (seen[id]) fail(path, 'duplicate stage id');
    seen[id] = true;
    const builtin = out[id];
    const def: StageDef = builtin ?? {
      id, name: id, mapId: '', duration: 0, bossId: '', bossTime: 0, eliteId: '',
      eliteTimes: [], enhancedEliteTime: 0, chestTime: 0, waves: [], scripted: [], modifiers: { hp: 1, damage: 1, speed: 1, xp: 1, gold: 1 },
    };

    if (o.name !== undefined) def.name = reqString(o.name, path + '.name');
    if (o.display_name_key !== undefined) def.displayNameKey = reqString(o.display_name_key, path + '.display_name_key');
    if (o.time_limit_s !== undefined) {
      def.duration = reqNumber(o.time_limit_s, path + '.time_limit_s');
      if (def.duration <= 0) fail(path + '.time_limit_s', 'must be > 0, got ' + def.duration);
    } else if (o.duration !== undefined) {
      def.duration = reqNumber(o.duration, path + '.duration');
      if (def.duration <= 0) fail(path + '.duration', 'must be > 0, got ' + def.duration);
    } else if (!builtin) fail(path + '.time_limit_s', 'required for a new stage');
    if (o.map_id !== undefined) def.mapId = reqString(o.map_id, path + '.map_id');
    else if (o.mapId !== undefined) def.mapId = reqString(o.mapId, path + '.mapId');
    else if (!builtin) fail(path + '.map_id', 'required for a new stage');
    if (!def.mapId) fail(path + '.map_id', 'must be a non-empty stage map id');

    if (o.boss !== undefined && o.boss !== null) {
      const boss = reqObject(o.boss, path + '.boss');
      def.bossId = reqString(boss.id, path + '.boss.id');
      def.bossTime = reqNumber(boss.spawn_at_s, path + '.boss.spawn_at_s');
      if (def.bossTime < 0) fail(path + '.boss.spawn_at_s', 'must be >= 0, got ' + def.bossTime);
    } else if (o.boss === null) {
      def.bossId = '';
      def.bossTime = 0;
    } else {
      if (o.boss_id !== undefined) def.bossId = reqString(o.boss_id, path + '.boss_id');
      else if (o.bossId !== undefined) def.bossId = reqString(o.bossId, path + '.bossId');
      if (o.boss_time_s !== undefined) def.bossTime = reqNumber(o.boss_time_s, path + '.boss_time_s');
      else if (o.bossTime !== undefined) def.bossTime = reqNumber(o.bossTime, path + '.bossTime');
    }
    if (o.elite_id !== undefined) def.eliteId = reqString(o.elite_id, path + '.elite_id');
    else if (o.eliteId !== undefined) def.eliteId = reqString(o.eliteId, path + '.eliteId');
    else if (!builtin) fail(path + '.elite_id', 'required for a new stage');

    if (o.events !== undefined) {
      const rawEvents = reqArray(o.events, path + '.events');
      const events: StageEventDef[] = [];
      const eventIds: Record<string, boolean> = {};
      for (let j = 0; j < rawEvents.length; j++) {
        const ep = path + '.events[' + j + ']';
        const eo = reqObject(rawEvents[j], ep);
        const eid = reqString(eo.id, ep + '.id');
        if (eventIds[eid]) fail(ep + '.id', 'duplicate event id ' + eid);
        eventIds[eid] = true;
        const etype = reqString(eo.type, ep + '.type');
        const at = reqNumber(eo.at_s, ep + '.at_s');
        if (at < 0) fail(ep + '.at_s', 'must be >= 0, got ' + at);
        if (eo.at_time !== undefined) reqString(eo.at_time, ep + '.at_time');
        const copy = cloneJson(eo) as StageEventDef;
        copy.id = eid; copy.type = etype; copy.at_s = at;
        events.push(copy);
      }
      def.events = events;
      const eliteTimes: number[] = [];
      let enhanced = 0;
      let chest = 0;
      const scripted: ScriptedWave[] = [];
      for (let j = 0; j < events.length; j++) {
        const ev = events[j];
        const basePath = path + '.events[' + ev.id + ']';
        if (ev.type === 'elite_spawn') {
          const form = ev.form === undefined ? 'normal' : reqString(ev.form, basePath + '.form');
          if (form === 'normal') eliteTimes.push(ev.at_s);
          else if (form === 'enhanced') { if (enhanced === 0) enhanced = ev.at_s; }
          else fail(basePath + '.form', "expected 'normal' or 'enhanced', got " + form);
        } else if (ev.type === 'fixed_chest_spawn') {
          if (chest === 0) chest = ev.at_s;
        } else if (ev.type === 'formation_wave') {
          const win = reqObject(ev.window, basePath + '.window');
          const from = reqNumber(win.start_s, basePath + '.window.start_s');
          const to = reqNumber(win.end_s, basePath + '.window.end_s');
          if (to < from) fail(basePath + '.window.end_s', 'must be >= window.start_s');
          const ids: string[] = [];
          // Aggregate group counts by enemy id, preserving first-seen order for ties.
          const groupCounts: { id: string; count: number }[] = [];
          const pushGroups = (groupsRaw: unknown, gp: string): void => {
            const groups = reqArray(groupsRaw, gp);
            if (groups.length === 0) fail(gp, 'expected at least one enemy group');
            for (let g = 0; g < groups.length; g++) {
              const group = reqObject(groups[g], gp + '[' + g + ']');
              const enemyId = reqString(group.enemy_id, gp + '[' + g + '].enemy_id');
              const count = reqInteger(group.count, gp + '[' + g + '].count', 1);
              const existing = groupCounts.find((entry) => entry.id === enemyId);
              if (existing) existing.count += count;
              else groupCounts.push({ id: enemyId, count });
            }
          };
          if (ev.enemies !== undefined) pushGroups(ev.enemies, basePath + '.enemies');
          else if (ev.spawn_groups !== undefined) pushGroups(ev.spawn_groups, basePath + '.spawn_groups');
          else if (ev.enemy_id !== undefined) {
            const enemyId = reqString(ev.enemy_id, basePath + '.enemy_id');
            const count = reqInteger(ev.count === undefined ? 1 : ev.count, basePath + '.count', 1);
            groupCounts.push({ id: enemyId, count });
          } else fail(basePath, 'formation_wave requires enemies, spawn_groups or enemy_id');
          // Distribute groups proportionally across the formation window (smooth weighted round-robin over the
          // configured counts); ties keep config order. This avoids spawning one whole group before another
          // and preserves the hand-authored S03 E09:1 / E12:2 pacing without any enemy-id branches.
          const remaining = groupCounts.map((entry) => entry.count);
          const totalCount = remaining.reduce((sum, count) => sum + count, 0);
          for (let n = 0; n < totalCount; n++) {
            let best = -1;
            for (let i = 0; i < groupCounts.length; i++) {
              if (remaining[i] <= 0) continue;
              if (best < 0 || remaining[i] * groupCounts[best].count > remaining[best] * groupCounts[i].count) best = i;
            }
            ids.push(groupCounts[best].id);
            remaining[best] -= 1;
          }
          scripted.push({ from, to, ids });
        }
      }
      eliteTimes.sort((a, b) => a - b);
      def.eliteTimes = eliteTimes;
      def.enhancedEliteTime = enhanced;
      def.chestTime = chest;
      def.scripted = scripted;
    } else {
      if (o.eliteTimes !== undefined) {
        const rawTimes = reqArray(o.eliteTimes, path + '.eliteTimes');
        def.eliteTimes = rawTimes.map((v, j) => reqNumber(v, path + '.eliteTimes[' + j + ']'));
      }
      if (o.enhancedEliteTime !== undefined) def.enhancedEliteTime = reqNumber(o.enhancedEliteTime, path + '.enhancedEliteTime');
      if (o.chestTime !== undefined) def.chestTime = reqNumber(o.chestTime, path + '.chestTime');
      if (o.scripted !== undefined) {
        const rawScripted = reqArray(o.scripted, path + '.scripted');
        def.scripted = rawScripted.map((entry, j) => {
          const sp = path + '.scripted[' + j + ']';
          const so = reqObject(entry, sp);
          return {
            from: reqNumber(so.from, sp + '.from'),
            to: reqNumber(so.to, sp + '.to'),
            ids: stringArray(so.ids, sp + '.ids'),
          };
        });
      }
    }

    if (o.waves !== undefined) {
      const rawWaves = reqArray(o.waves, path + '.waves');
      if (rawWaves.length === 0) fail(path + '.waves', 'expected at least one wave row');
      const rows: WaveRow[] = [];
      for (let j = 0; j < rawWaves.length; j++) {
        const wp = path + '.waves[' + j + ']';
        const wo = reqObject(rawWaves[j], wp);
        const start = reqNumber(wo.start_s, wp + '.start_s');
        const end = reqNumber(wo.end_s, wp + '.end_s');
        if (start < 0) fail(wp + '.start_s', 'must be >= 0, got ' + start);
        if (end <= start) fail(wp + '.end_s', 'must be > start_s (' + start + '), got ' + end);
        const weightsRaw = reqObject(wo.weights_pct, wp + '.weights_pct');
        const weightKeys = Object.keys(weightsRaw);
        if (weightKeys.length === 0) fail(wp + '.weights_pct', 'expected at least one enemy weight');
        const weights: Record<string, number> = {};
        let sum = 0;
        for (const key of weightKeys) {
          const value = reqNumber(weightsRaw[key], wp + '.weights_pct.' + key);
          if (value < 0) fail(wp + '.weights_pct.' + key, 'weight must be >= 0, got ' + value);
          weights[key] = value;
          sum += value;
        }
        if (sum <= 0) fail(wp + '.weights_pct', 'sum of enemy weights must be > 0');
        const segsRaw = reqArray(wo.quota_segments, wp + '.quota_segments');
        if (segsRaw.length === 0) fail(wp + '.quota_segments', 'expected at least one quota segment');
        for (let k = 0; k < segsRaw.length; k++) {
          const sp = wp + '.quota_segments[' + k + ']';
          const so = reqObject(segsRaw[k], sp);
          const segStart = reqNumber(so.start_s, sp + '.start_s');
          const segEnd = reqNumber(so.end_s, sp + '.end_s');
          const target = reqNumber(so.base_alive_target, sp + '.base_alive_target');
          if (segEnd <= segStart) fail(sp + '.end_s', 'must be > start_s (' + segStart + '), got ' + segEnd);
          if (segStart < start || segEnd > end) fail(sp, 'segment [' + segStart + ', ' + segEnd + '] must lie inside wave [' + start + ', ' + end + ']');
          if (target < 0) fail(sp + '.base_alive_target', 'must be >= 0, got ' + target);
          rows.push({ start: segStart, end: segEnd, target, weights: cloneJson(weights) });
        }
      }
      def.waves = rows;
    } else if (!builtin) fail(path + '.waves', 'required for a new stage');

    if (o.modifiers !== undefined) {
      const m = reqObject(o.modifiers, path + '.modifiers');
      const prev = def.modifiers;
      const pick = (keys: string[], fallback: number, label: string): number => {
        for (const key of keys) {
          if (m[key] !== undefined) {
            const value = reqNumber(m[key], path + '.modifiers.' + key);
            if (value <= 0) fail(path + '.modifiers.' + key, label + ' multiplier must be > 0, got ' + value);
            return value;
          }
        }
        return fallback;
      };
      def.modifiers = {
        hp: pick(['enemy_hp_multiplier', 'hp'], prev.hp, 'HP'),
        damage: pick(['enemy_damage_multiplier', 'damage'], prev.damage, 'damage'),
        speed: pick(['enemy_move_speed_multiplier', 'speed'], prev.speed, 'speed'),
        xp: pick(['xp_multiplier', 'xp'], prev.xp, 'XP'),
        gold: pick(['gold_multiplier', 'gold'], prev.gold, 'gold'),
      };
    }
    if (o.reward_multipliers !== undefined) {
      const rm = reqObject(o.reward_multipliers, path + '.reward_multipliers');
      const prev = def.rewardMultipliers ?? { xp: def.modifiers.xp, gold: def.modifiers.gold };
      def.rewardMultipliers = {
        xp: optNumber(rm.xp, path + '.reward_multipliers.xp', prev.xp),
        gold: optNumber(rm.gold, path + '.reward_multipliers.gold', prev.gold),
      };
    } else if (!def.rewardMultipliers) {
      def.rewardMultipliers = { xp: def.modifiers.xp, gold: def.modifiers.gold };
    }
    if (o.allowed_enemy_ids !== undefined) def.allowedEnemyIds = stringArray(o.allowed_enemy_ids, path + '.allowed_enemy_ids');
    if (o.target_level === null) {
      delete def.targetLevel;
    } else if (o.target_level !== undefined) {
      const tl = reqObject(o.target_level, path + '.target_level');
      const min = reqNumber(tl.min, path + '.target_level.min');
      const max = reqNumber(tl.max, path + '.target_level.max');
      if (max < min) fail(path + '.target_level', 'max must be >= min');
      def.targetLevel = { min, max };
    }
    if (o.quota_curve_base !== undefined) {
      if (!Array.isArray(o.quota_curve_base)) fail(path + '.quota_curve_base', 'expected array of per-minute base alive targets, got ' + valueKind(o.quota_curve_base));
      def.quotaCurveBase = (o.quota_curve_base as unknown[]).map((value, index) => {
        const n = reqNumber(value, path + '.quota_curve_base[' + index + ']');
        if (n < 0) fail(path + '.quota_curve_base[' + index + ']', 'must be >= 0, got ' + n);
        return n;
      });
    }
    if (o.quota_curve_note !== undefined) def.quotaCurveNote = reqString(o.quota_curve_note, path + '.quota_curve_note');
    if (o.notes !== undefined && o.notes !== null) def.notes = reqString(o.notes, path + '.notes');
    def.source = 'config';
    out[id] = def;
  }
  return out;
}

// ---------------------------------------------------------------------------
// Maps
// ---------------------------------------------------------------------------

function parseMaps(raw: unknown): Record<string, MapDef> {
  const list = collectRecords(raw, 'maps', ['maps']);
  if (!list) fail('maps', 'missing maps data');
  if (list.length === 0) fail('maps', 'expected at least one map entry');
  const out = buildMaps();
  const seen: Record<string, boolean> = {};
  for (let i = 0; i < list.length; i++) {
    const entryPath = 'maps[' + i + ']';
    const o = reqObject(list[i], entryPath);
    const id = reqString(o.id, entryPath + '.id');
    const path = 'maps[' + id + ']';
    if (seen[id]) fail(path, 'duplicate map id');
    seen[id] = true;
    const builtin = out[id];
    const def: MapDef = builtin ?? { id, name: id, width: 0, height: 0, spawnX: 0, spawnY: 0, obstacles: [] };

    if (o.name !== undefined) def.name = reqString(o.name, path + '.name');
    if (o.display_name_key !== undefined) def.displayNameKey = reqString(o.display_name_key, path + '.display_name_key');
    if (o.theme_name !== undefined) def.themeName = reqString(o.theme_name, path + '.theme_name');

    let width = def.width;
    let height = def.height;
    if (o.world !== undefined) {
      const world = reqObject(o.world, path + '.world');
      width = reqNumber(world.width, path + '.world.width');
      height = reqNumber(world.height, path + '.world.height');
      if (world.infinite !== undefined) def.infinite = world.infinite === true;
    } else {
      if (o.width !== undefined) width = reqNumber(o.width, path + '.width');
      if (o.height !== undefined) height = reqNumber(o.height, path + '.height');
    }
    if (width <= 0 || height <= 0) fail(path, 'world width/height must both be > 0, got ' + width + 'x' + height);
    def.width = width;
    def.height = height;

    let spawnX = def.spawnX;
    let spawnY = def.spawnY;
    if (o.spawn !== undefined) {
      const spawn = reqObject(o.spawn, path + '.spawn');
      spawnX = reqNumber(spawn.x, path + '.spawn.x');
      spawnY = reqNumber(spawn.y, path + '.spawn.y');
      if (spawn.facing !== undefined) def.spawnFacing = reqString(spawn.facing, path + '.spawn.facing');
      if (spawn.anchor !== undefined) def.spawnAnchor = reqString(spawn.anchor, path + '.spawn.anchor');
    } else {
      if (o.spawnX !== undefined) spawnX = reqNumber(o.spawnX, path + '.spawnX');
      if (o.spawnY !== undefined) spawnY = reqNumber(o.spawnY, path + '.spawnY');
      if (!builtin) fail(path + '.spawn', 'required for a new map');
    }
    if (spawnX < 0 || spawnX > width || spawnY < 0 || spawnY > height) {
      fail(path + '.spawn', 'spawn (' + spawnX + ', ' + spawnY + ') must be inside world ' + width + 'x' + height);
    }
    def.spawnX = spawnX;
    def.spawnY = spawnY;

    const hasRawGeometry = o.walkable_geometry !== undefined || o.collision !== undefined || o.objects !== undefined;
    if (hasRawGeometry) {
      const obstacles: MapObstacleDef[] = [];
      const walkable: MapRectDef[] = [];
      const blocked: MapRectDef[] = [];
      if (o.walkable_geometry !== undefined) {
        const wg = reqObject(o.walkable_geometry, path + '.walkable_geometry');
        const rawRegions = reqArray(wg.regions, path + '.walkable_geometry.regions');
        if (rawRegions.length === 0) fail(path + '.walkable_geometry.regions', 'expected at least one walkable region');
        for (let j = 0; j < rawRegions.length; j++) {
          const rp = path + '.walkable_geometry.regions[' + j + ']';
          const ro = reqObject(rawRegions[j], rp);
          const x = reqNumber(ro.x, rp + '.x');
          const y = reqNumber(ro.y, rp + '.y');
          const rw = reqNumber(ro.width, rp + '.width');
          const rh = reqNumber(ro.height, rp + '.height');
          if (rw <= 0 || rh <= 0) fail(rp, 'region width/height must both be > 0, got ' + rw + 'x' + rh);
          walkable.push({ x, y, w: rw, h: rh });
        }
        if (wg.blocked_regions !== undefined) {
          const rawBlocked = reqArray(wg.blocked_regions, path + '.walkable_geometry.blocked_regions');
          for (let j = 0; j < rawBlocked.length; j++) {
            const bp = path + '.walkable_geometry.blocked_regions[' + j + ']';
            const bo = reqObject(rawBlocked[j], bp);
            const rects = reqArray(bo.rects, bp + '.rects');
            for (let k = 0; k < rects.length; k++) {
              const rp = bp + '.rects[' + k + ']';
              const ro = reqObject(rects[k], rp);
              const x = reqNumber(ro.x, rp + '.x');
              const y = reqNumber(ro.y, rp + '.y');
              const rw = reqNumber(ro.width, rp + '.width');
              const rh = reqNumber(ro.height, rp + '.height');
              if (rw <= 0 || rh <= 0) fail(rp, 'blocked rect width/height must both be > 0, got ' + rw + 'x' + rh);
              blocked.push({ x, y, w: rw, h: rh });
            }
          }
        }
      }
      def.walkableRects = walkable;
      def.blockedRects = blocked;

      if (o.collision !== undefined) {
        const collision = reqObject(o.collision, path + '.collision');
        def.collisionModel = cloneJson(collision);
        if (collision.solid_obstacles !== undefined) {
          const solids = reqArray(collision.solid_obstacles, path + '.collision.solid_obstacles');
          for (let j = 0; j < solids.length; j++) {
            const sp = path + '.collision.solid_obstacles[' + j + ']';
            const so = reqObject(solids[j], sp);
            const shape = reqString(so.shape, sp + '.shape');
            const obstacleId = so.id === undefined ? undefined : reqString(so.id, sp + '.id');
            if (shape === 'rounded_rect') {
              const x = reqNumber(so.x, sp + '.x');
              const y = reqNumber(so.y, sp + '.y');
              const w = reqNumber(so.width, sp + '.width');
              const h = reqNumber(so.height, sp + '.height');
              if (w <= 0 || h <= 0) fail(sp, 'rounded_rect width/height must both be > 0, got ' + w + 'x' + h);
              const item: MapObstacleDef = { typeId: 'obstacle', x: x + w / 2, y: y + h / 2, w, h, r: 0, hp: 0, solid: true, destructible: false };
              if (obstacleId !== undefined) item.instanceId = obstacleId;
              obstacles.push(item);
            } else if (shape === 'circle') {
              const cx = reqNumber(so.cx, sp + '.cx');
              const cy = reqNumber(so.cy, sp + '.cy');
              const radius = reqNumber(so.radius, sp + '.radius');
              if (radius <= 0) fail(sp + '.radius', 'must be > 0, got ' + radius);
              const item: MapObstacleDef = { typeId: 'obstacle', x: cx, y: cy, w: 0, h: 0, r: radius, hp: 0, solid: true, destructible: false };
              if (obstacleId !== undefined) item.instanceId = obstacleId;
              obstacles.push(item);
            } else if (shape === 'ellipse') {
              const cx = reqNumber(so.cx, sp + '.cx');
              const cy = reqNumber(so.cy, sp + '.cy');
              const rx = reqNumber(so.rx, sp + '.rx');
              const ry = reqNumber(so.ry, sp + '.ry');
              if (rx <= 0 || ry <= 0) fail(sp, 'ellipse rx/ry must both be > 0, got ' + rx + 'x' + ry);
              const item: MapObstacleDef = { typeId: 'obstacle', x: cx, y: cy, w: 0, h: 0, r: Math.max(rx, ry), hp: 0, solid: true, destructible: false, rx, ry };
              if (obstacleId !== undefined) item.instanceId = obstacleId;
              obstacles.push(item);
            } else {
              fail(sp + '.shape', "unknown solid obstacle shape '" + shape + "' (expected rounded_rect, circle or ellipse)");
            }
          }
        }
      }

      if (o.objects !== undefined) {
        const objects = reqObject(o.objects, path + '.objects');
        const readPlacements = (key: 'MO01' | 'MO02'): void => {
          if (objects[key] === undefined) return;
          const op = path + '.objects.' + key;
          const spec = reqObject(objects[key], op);
          const count = spec.count === undefined ? undefined : reqInteger(spec.count, op + '.count', 0);
          if (spec.placements === undefined) {
            if (count !== undefined && count > 0) fail(op + '.placements', 'required when count > 0');
            return;
          }
          const placements = reqArray(spec.placements, op + '.placements');
          if (count !== undefined && placements.length !== count) fail(op + '.placements', 'expected ' + count + ' entries to match count, got ' + placements.length);
          for (let j = 0; j < placements.length; j++) {
            const pp = op + '.placements[' + j + ']';
            const po = reqObject(placements[j], pp);
            const x = reqNumber(po.x, pp + '.x');
            const y = reqNumber(po.y, pp + '.y');
            const item: MapObstacleDef = key === 'MO01'
              ? { typeId: 'MO01', x, y, w: 0, h: 0, r: 14, hp: 20, solid: false, destructible: true }
              : { typeId: 'MO02', x, y, w: 0, h: 0, r: 16, hp: 30, solid: false, destructible: true };
            if (po.id !== undefined) item.instanceId = reqString(po.id, pp + '.id');
            obstacles.push(item);
          }
        };
        readPlacements('MO01');
        readPlacements('MO02');

        if (objects.MO03 !== undefined) {
          const op = path + '.objects.MO03';
          const spec = reqObject(objects.MO03, op);
          const count = spec.count === undefined ? undefined : reqInteger(spec.count, op + '.count', 0);
          if (spec.positions === undefined) {
            if (count !== undefined && count > 0) fail(op + '.positions', 'required when count > 0');
          } else {
            const positions = reqArray(spec.positions, op + '.positions');
            if (count !== undefined && positions.length !== count) fail(op + '.positions', 'expected ' + count + ' entries to match count, got ' + positions.length);
            for (let j = 0; j < positions.length; j++) {
              const pp = op + '.positions[' + j + ']';
              const po = reqObject(positions[j], pp);
              const body = reqObject(po.body_center, pp + '.body_center');
              const bx = reqNumber(body.x, pp + '.body_center.x');
              const by = reqNumber(body.y, pp + '.body_center.y');
              const bodyR = reqNumber(po.body_radius_px, pp + '.body_radius_px');
              if (bodyR <= 0) fail(pp + '.body_radius_px', 'must be > 0, got ' + bodyR);
              const bodyItem: MapObstacleDef = { typeId: 'obstacle', x: bx, y: by, w: 0, h: 0, r: bodyR, hp: 0, solid: true, destructible: false };
              if (po.instance_id !== undefined) bodyItem.instanceId = reqString(po.instance_id, pp + '.instance_id') + ':body';
              obstacles.push(bodyItem);
              const platform = reqObject(po.trigger_platform, pp + '.trigger_platform');
              const center = reqObject(platform.center, pp + '.trigger_platform.center');
              const cx = reqNumber(center.x, pp + '.trigger_platform.center.x');
              const cy = reqNumber(center.y, pp + '.trigger_platform.center.y');
              const pw = platform.width === undefined ? 120 : reqNumber(platform.width, pp + '.trigger_platform.width');
              const ph = platform.height === undefined ? 120 : reqNumber(platform.height, pp + '.trigger_platform.height');
              if (pw <= 0 || ph <= 0) fail(pp + '.trigger_platform', 'platform width/height must both be > 0');
              const item: MapObstacleDef = { typeId: 'MO03', x: cx, y: cy, w: 0, h: 0, r: Math.max(pw, ph) / 2, hp: 0, solid: false, destructible: false };
              if (po.instance_id !== undefined) item.instanceId = reqString(po.instance_id, pp + '.instance_id');
              obstacles.push(item);
            }
          }
        }
        if (objects.MO04 !== undefined) {
          const op = path + '.objects.MO04';
          const spec = reqObject(objects.MO04, op);
          const count = spec.count === undefined ? undefined : reqInteger(spec.count, op + '.count', 0);
          if (spec.instance === undefined) {
            if (count !== undefined && count > 0) fail(op + '.instance', 'required when count > 0');
          } else {
            const instance = reqObject(spec.instance, op + '.instance');
            const position = reqObject(instance.position, op + '.instance.position');
            const x = reqNumber(position.x, op + '.instance.position.x');
            const y = reqNumber(position.y, op + '.instance.position.y');
            const radius = optNumber(instance.interaction_radius_px, op + '.instance.interaction_radius_px', 70);
            if (radius <= 0) fail(op + '.instance.interaction_radius_px', 'must be > 0, got ' + radius);
            const item: MapObstacleDef = { typeId: 'MO04', x, y, w: 0, h: 0, r: radius, hp: 0, solid: false, destructible: false };
            if (instance.instance_id !== undefined) item.instanceId = reqString(instance.instance_id, op + '.instance.instance_id');
            obstacles.push(item);
          }
        }
      }
      def.obstacles = obstacles;
    }

    if (o.camera !== undefined) def.camera = cloneJson(reqObject(o.camera, path + '.camera'));
    if (o.spawn_edges !== undefined) def.spawnEdges = cloneJson(reqArray(o.spawn_edges, path + '.spawn_edges'));
    if (o.landmarks !== undefined) def.landmarks = cloneJson(reqArray(o.landmarks, path + '.landmarks'));
    if (o.theme_tokens !== undefined) def.themeTokens = cloneJson(reqObject(o.theme_tokens, path + '.theme_tokens'));
    if (o.streaming_decor !== undefined) {
      const sp = path + '.streaming_decor';
      const sd = reqObject(o.streaming_decor, sp);
      def.streamingDecor = {
        enabled: sd.enabled !== false,
        cellPx: optNumber(sd.cell_px, sp + '.cell_px', 400),
        densityPct: optNumber(sd.density_pct, sp + '.density_pct', 40),
        jitterPct: optNumber(sd.jitter_pct, sp + '.jitter_pct', 22),
        radiusPx: optNumber(sd.radius_px, sp + '.radius_px', 22),
        spawnClearPx: optNumber(sd.spawn_clear_px, sp + '.spawn_clear_px', 240),
        streamMarginPx: optNumber(sd.stream_margin_px, sp + '.stream_margin_px', 900),
        removeMarginPx: optNumber(sd.remove_margin_px, sp + '.remove_margin_px', 1100),
      };
    }
    def.source = 'config';
    out[id] = def;
  }
  return out;
}

// ---------------------------------------------------------------------------
// Heroes
// ---------------------------------------------------------------------------

function parseHeroes(raw: unknown): Record<string, HeroDef> {
  const list = collectRecords(raw, 'heroes', ['heroes']);
  if (!list) fail('heroes', 'missing heroes data');
  if (list.length === 0) fail('heroes', 'expected at least one hero entry');
  const out = cloneJson(BUILT_HEROES);
  const seen: Record<string, boolean> = {};
  for (let i = 0; i < list.length; i++) {
    const entryPath = 'heroes[' + i + ']';
    const o = reqObject(list[i], entryPath);
    const id = reqString(o.id, entryPath + '.id');
    const path = 'heroes[' + id + ']';
    if (seen[id]) fail(path, 'duplicate hero id');
    seen[id] = true;
    const builtin = BUILT_HEROES[id];
    const def: HeroDef = builtin ? cloneJson(builtin) : {
      id, name: id, hp: 100, armor: 0, startingWeapon: '', weaponPool: [], passivePool: [], exclusiveCards: [], skins: {}, traits: {},
    };

    if (o.name !== undefined) def.name = reqString(o.name, path + '.name');
    if (o.name_key !== undefined) def.nameKey = reqString(o.name_key, path + '.name_key');
    if (o.enabled !== undefined) {
      if (typeof o.enabled !== 'boolean') fail(path + '.enabled', 'expected boolean, got ' + valueKind(o.enabled));
      def.enabled = o.enabled;
    }
    if (o.default_owned !== undefined) {
      if (typeof o.default_owned !== 'boolean') fail(path + '.default_owned', 'expected boolean, got ' + valueKind(o.default_owned));
      def.defaultOwned = o.default_owned;
    }
    if (o.qualification_achievement !== undefined) {
      if (o.qualification_achievement === null) def.qualificationAchievement = null;
      else def.qualificationAchievement = reqString(o.qualification_achievement, path + '.qualification_achievement');
    }
    if (o.hire_cost !== undefined) {
      def.hireCost = reqNumber(o.hire_cost, path + '.hire_cost');
      if (def.hireCost < 0) fail(path + '.hire_cost', 'must be >= 0, got ' + def.hireCost);
    }
    if (o.starting_weapon !== undefined) def.startingWeapon = reqString(o.starting_weapon, path + '.starting_weapon');
    else if (o.startingWeapon !== undefined) def.startingWeapon = reqString(o.startingWeapon, path + '.startingWeapon');
    if (!def.startingWeapon) fail(path + '.starting_weapon', 'required (no built-in starting weapon fallback for this hero)');

    if (o.weapon_pool !== undefined) def.weaponPool = stringArray(o.weapon_pool, path + '.weapon_pool');
    else if (o.weaponPool !== undefined) def.weaponPool = stringArray(o.weaponPool, path + '.weaponPool');
    if (o.passive_pool !== undefined) def.passivePool = stringArray(o.passive_pool, path + '.passive_pool');
    else if (o.passivePool !== undefined) def.passivePool = stringArray(o.passivePool, path + '.passivePool');
    if (o.exclusive_cards !== undefined) def.exclusiveCards = stringArray(o.exclusive_cards, path + '.exclusive_cards');
    else if (o.exclusiveCards !== undefined) def.exclusiveCards = stringArray(o.exclusiveCards, path + '.exclusiveCards');
    if (o.skins !== undefined) {
      const rawSkins = reqObject(o.skins, path + '.skins');
      const skins: Record<string, string> = {};
      for (const key of Object.keys(rawSkins)) skins[key] = reqString(rawSkins[key], path + '.skins.' + key);
      def.skins = skins;
    }
    if (o.hp !== undefined) {
      def.hp = reqNumber(o.hp, path + '.hp');
      if (def.hp <= 0) fail(path + '.hp', 'must be > 0, got ' + def.hp);
    }
    if (o.armor !== undefined) {
      def.armor = reqNumber(o.armor, path + '.armor');
      if (def.armor < 0) fail(path + '.armor', 'must be >= 0, got ' + def.armor);
    }
    if (o.traits !== undefined) def.traits = cloneJson(reqObject(o.traits, path + '.traits')) as HeroDef['traits'];
    def.source = 'config';
    out[id] = def;
  }
  return out;
}

// ---------------------------------------------------------------------------
// Items, chests, map objects and drop metadata
// ---------------------------------------------------------------------------

function parseItems(raw: unknown, base: SimContent): void {
  if (raw === undefined || raw === null) return;
  if (!isObject(raw)) fail('items', 'expected raw items config object, got ' + valueKind(raw));
  if (Object.keys(raw).length === 0) return; // flows.ts passes {} when the optional config section is absent
  const recognized = ['pickups', 'chests', 'map_objects', 'enemy_drop_tables', 'shared_drop_rules'];
  if (!recognized.some(key => raw[key] !== undefined)) {
    fail('items', 'expected items config keys (pickups, chests, map_objects, enemy_drop_tables, shared_drop_rules)');
  }

  const pickupSnapshots: Record<string, unknown>[] = [];
  if (raw.pickups !== undefined) {
    const pickups = reqArray(raw.pickups, 'items.pickups');
    for (let i = 0; i < pickups.length; i++) {
      const pp = 'items.pickups[' + i + ']';
      const p = reqObject(pickups[i], pp);
      const id = reqString(p.id, pp + '.id');
      const path = 'items.pickups[' + id + ']';
      if (pickupSnapshots.some(x => x.id === id)) fail(path, 'duplicate pickup id');
      const existing = base.items[id];
      const def: ItemDef = existing ? cloneJson(existing) : { id, name: id, radius: 12, description: '' };
      if (p.name !== undefined) def.name = reqString(p.name, path + '.name');
      if (p.display_name_key !== undefined) def.nameKey = reqString(p.display_name_key, path + '.display_name_key');
      if (p.kind !== undefined) def.kind = reqString(p.kind, path + '.kind');
      if (p.radius !== undefined) {
        def.radius = reqNumber(p.radius, path + '.radius');
        if (def.radius <= 0) fail(path + '.radius', 'must be > 0, got ' + def.radius);
      }
      if (p.description !== undefined) def.description = reqString(p.description, path + '.description');
      if (p.auto_attract !== undefined) {
        if (typeof p.auto_attract !== 'boolean') fail(path + '.auto_attract', 'expected boolean, got ' + valueKind(p.auto_attract));
        def.autoAttract = p.auto_attract;
      }
      let effect: JsonObject | undefined;
      if (p.effect !== undefined) {
        effect = reqObject(p.effect, path + '.effect');
        def.effect = cloneJson(effect);
      }
      if (p.sources !== undefined) def.sources = cloneJson(p.sources);

      if (def.kind === 'heal') {
        if (!effect) fail(path + '.effect', 'required for a heal pickup');
        def.healAmount = reqNumber(effect.heal_amount, path + '.effect.heal_amount');
        if (def.healAmount < 0) fail(path + '.effect.heal_amount', 'must be >= 0, got ' + def.healAmount);
      } else if (effect && effect.heal_amount !== undefined) {
        def.healAmount = reqNumber(effect.heal_amount, path + '.effect.heal_amount');
        if (def.healAmount < 0) fail(path + '.effect.heal_amount', 'must be >= 0, got ' + def.healAmount);
      }
      if (def.kind === 'screen_nuke') {
        if (!effect) fail(path + '.effect', 'required for a screen_nuke pickup');
        def.nukeDamage = reqNumber(effect.damage, path + '.effect.damage');
        if (def.nukeDamage < 0) fail(path + '.effect.damage', 'must be >= 0, got ' + def.nukeDamage);
        if (p.trigger_limit !== undefined) {
          const limit = reqObject(p.trigger_limit, path + '.trigger_limit');
          def.nukeCooldown = reqNumber(limit.window_s, path + '.trigger_limit.window_s');
          if (def.nukeCooldown <= 0) fail(path + '.trigger_limit.window_s', 'must be > 0, got ' + def.nukeCooldown);
        }
        if (p.on_cooldown_pickup_effect !== undefined) {
          const onCd = reqObject(p.on_cooldown_pickup_effect, path + '.on_cooldown_pickup_effect');
          if (onCd.heal_amount !== undefined) {
            def.nukeCooldownHeal = reqNumber(onCd.heal_amount, path + '.on_cooldown_pickup_effect.heal_amount');
            if (def.nukeCooldownHeal < 0) fail(path + '.on_cooldown_pickup_effect.heal_amount', 'must be >= 0, got ' + def.nukeCooldownHeal);
          }
        }
      }
      def.config = cloneJson(p);
      base.items[id] = def;
      pickupSnapshots.push(cloneJson(p));
    }
  }

  const snapshot: ItemsConfigSnapshot = { pickups: pickupSnapshots, chests: [], mapObjects: [] };
  if (raw.chests !== undefined) {
    const chests = reqArray(raw.chests, 'items.chests');
    for (let i = 0; i < chests.length; i++) {
      const cp = 'items.chests[' + i + ']';
      const chest = reqObject(chests[i], cp);
      reqString(chest.id, cp + '.id');
      snapshot.chests.push(cloneJson(chest));
    }
  }
  if (raw.map_objects !== undefined) {
    const objects = reqArray(raw.map_objects, 'items.map_objects');
    for (let i = 0; i < objects.length; i++) {
      const op = 'items.map_objects[' + i + ']';
      const object = reqObject(objects[i], op);
      reqString(object.id, op + '.id');
      snapshot.mapObjects.push(cloneJson(object));
    }
  }
  if (raw.shared_drop_rules !== undefined) snapshot.sharedDropRules = cloneJson(reqObject(raw.shared_drop_rules, 'items.shared_drop_rules'));
  if (raw.conditional_drop_rules !== undefined) snapshot.conditionalDropRules = cloneJson(reqObject(raw.conditional_drop_rules, 'items.conditional_drop_rules'));
  if (raw.mercy !== undefined) snapshot.mercy = cloneJson(reqObject(raw.mercy, 'items.mercy'));
  if (raw.cooldowns_and_caps !== undefined) snapshot.cooldownsAndCaps = cloneJson(reqObject(raw.cooldowns_and_caps, 'items.cooldowns_and_caps'));
  if (raw.level_up_card_rules_referenced !== undefined) snapshot.levelUpCardRules = cloneJson(reqObject(raw.level_up_card_rules_referenced, 'items.level_up_card_rules_referenced'));
  if (raw.enemy_drop_tables !== undefined) snapshot.enemyDropTables = cloneJson(reqObject(raw.enemy_drop_tables, 'items.enemy_drop_tables'));
  base.itemsConfig = snapshot;

  if (base.items.ITEM01) base.xpOrbRadius = base.items.ITEM01.radius;
  if (base.items.ITEM06) base.chestRadius = base.items.ITEM06.radius;
}

/**
 * Builds the run-simulation content from the authoritative raw config files. Missing sections fall back to
 * the built-in docs tables (also used by headless unit tests); a supplied section is parsed strictly and
 * throws ContentConfigError with a config path when its shape or values are unusable.
 */
export function createSimContent(sources?: SimContentSources): SimContent {
  const base = createBuiltinContent();
  if (sources === undefined || sources === null) return base;
  if (!isObject(sources)) fail('sources', 'expected object, got ' + valueKind(sources));
  if (sources.weapons !== undefined && sources.weapons !== null) base.weapons = parseWeapons(sources.weapons);
  if (sources.passives !== undefined && sources.passives !== null) base.passives = parsePassives(sources.passives);
  if (sources.enemies !== undefined && sources.enemies !== null) base.enemies = parseEnemies(sources.enemies);
  if (sources.stages !== undefined && sources.stages !== null) base.stages = parseStages(sources.stages);
  if (sources.maps !== undefined && sources.maps !== null) base.maps = parseMaps(sources.maps);
  if (sources.heroes !== undefined && sources.heroes !== null) base.heroes = parseHeroes(sources.heroes);
  if (sources.items !== undefined && sources.items !== null) parseItems(sources.items, base);
  if (sources.progression !== undefined && sources.progression !== null) base.progression = cloneJson(sources.progression);
  return base;
}

export const createSimContentFromConfig = createSimContent;
export { BUILT_WEAPONS, BUILT_PASSIVES, BUILT_ENEMIES, BUILT_HEROES };
