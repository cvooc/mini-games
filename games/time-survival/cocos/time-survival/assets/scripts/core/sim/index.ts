/** Deterministic headless run simulation for one stage (fixed 1/60 s ticks, no engine/DOM/storage imports). */
import type {
  RunSimulation, RunSnapshot, MoveInput, RunStatus, UpgradeCardView, ChestResultView, RunResultView,
  RunEventView, PlayerView, EnemyView, ProjectileView, PickupView, ZoneView, ObstacleView, ChestView,
  StartingAttributes, StartingAttributeKey, RunMode, EndlessView, ChestGuidanceView, VictoryOfferView,
} from './contract';
import { createBuiltinContent } from './content';
import type {
  SimContent, WeaponDef, WeaponPattern, EnemyDef, EnemyBehavior, StageDef, WaveRow, MapDef, HeroDef,
  MapObstacleDef, ItemDef, PassiveDef,
} from './content';
import { trainingDefs, ENDLESS_RULES, DEFAULT_TRAINING } from './training';
import type { TrainingDef, RunAttributeKey } from './training';

export * from './contract';
export { createBuiltinContent, createSimContent, createSimContentFromConfig } from './content';
export type { SimContent, SimContentSources, WeaponDef, PassiveDef, EnemyDef, StageDef, MapDef, HeroDef } from './content';

const TICK = 1 / 60;
const PLAYER_BASE_SPEED = 160;
/** Fallback pickup radius (docs/02 ATTR_PICKUP_RADIUS). A loaded items config may override the base. */
const DEFAULT_PICKUP_RADIUS = 160;
const MAX_PICKUP_RADIUS = 240;
const MAX_HP_CAP = 2500;
function pickupRadiusBaseFrom(content: SimContent): number {
  const rules = content.itemsConfig?.sharedDropRules as { pickup_radius?: { base_px?: unknown } } | undefined;
  const base = Number(rules?.pickup_radius?.base_px);
  return Number.isFinite(base) && base > 0 ? base : DEFAULT_PICKUP_RADIUS;
}

// Optional adapter-facing fields. They are read structurally so the simulation stays usable with
// the hand-built content objects even while content-world's raw-config adapter evolves.
type MapRect = { x: number; y: number; w: number; h: number };
type MapObstacleDefExt = MapObstacleDef & { rx?: number; ry?: number; solid?: boolean; destructible?: boolean };
type MapDefExt = MapDef & { walkableRects?: MapRect[]; blockedRects?: MapRect[] };
type ItemDefExt = ItemDef & { healAmount?: number; nukeDamage?: number; nukeCooldown?: number; nukeCooldownHeal?: number };
type WeaponLevelExt = { level?: number; baseDamage?: number; cooldownSeconds?: number };
type WeaponDefExt = WeaponDef & { levels?: WeaponLevelExt[] };
type PassiveRawEffect = { attribute?: string; operation?: string; channel?: string; value?: number; per_level_term?: number };
type PassiveLevelExt = { level?: number; effects?: PassiveRawEffect[] };
type PassiveDefExt = PassiveDef & { levels?: PassiveLevelExt[] };

export interface RunSimulationOptions {
  seed: number;
  stageId: string;
  heroId?: string;
  content?: SimContent;
  unlockedWeapons?: string[];
  resources?: Partial<{ reroll: number; skip: number; banish: number }>;
  permanentUpgrades?: Record<string, number>;
  /**
   * Canonical run-start attributes (typically MetaRuntime.startingAttributesFor).
   * When supplied, these 16 values replace both built-in hero global traits and permanentUpgrades
   * as the sole initial baseline; in-run passives still layer on top. Hero-local weapon traits
   * (e.g. CHAIN damage / GUN cooldown) remain in effect. Omit to keep the built-in baseline.
   */
  startingAttributes?: StartingAttributes;
  /** Optional override for tests / tools; normally the hero's starting weapon. */
  startingWeapon?: string | null;
}

export interface RunSimulationDebug {
  debugGrantXp(amount: number): void;
  debugGrantWeapon(id: string, level?: number): void;
  debugGrantPassive(id: string, level?: number): void;
  debugClearWeapons(): void;
  debugSetTime(seconds: number): void;
  debugSetPlayerPos(x: number, y: number): void;
  debugSpawnEnemy(typeId: string, x?: number, y?: number, opts?: { enhanced?: boolean; hp?: number; damage?: number; speed?: number }): number;
  debugClearEnemies(): void;
  debugKillAllEnemies(): void;
  debugSpawnChest(kind: 'CHEST01' | 'CHEST02', x?: number, y?: number): number;
  debugGodMode(on: boolean): void;
  debugSetSpawning(on: boolean): void;
  debugProjectiles(): Record<string, any>[];
  /** Test-only: place a pickup (value defaults to 1 for ITEM01/ITEM02, 0 otherwise). */
  debugAddPickup(typeId: string, x?: number, y?: number, value?: number): number;
  debugState(): Record<string, any>;
}
export type SimulationHandle = RunSimulation & RunSimulationDebug;

class Rng {
  state: number;
  constructor(seed: number) {
    this.state = (Number.isFinite(seed) ? Math.floor(seed) : 1) >>> 0;
    if (this.state === 0) this.state = 0x9e3779b9;
  }
  next(): number {
    let t = (this.state = (this.state + 0x6d2b79f5) | 0);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }
  range(a: number, b: number): number { return a + (b - a) * this.next(); }
  int(a: number, b: number): number { return a + Math.floor(this.next() * (b - a + 1)); }
  chance(p: number): boolean { return this.next() < p; }
  pick<T>(arr: T[]): T { return arr[Math.floor(this.next() * arr.length)]; }
  weighted(entries: { value: string; weight: number }[]): string | null {
    let total = 0;
    for (const e of entries) total += e.weight;
    if (total <= 0) return null;
    let r = this.next() * total;
    for (const e of entries) { r -= e.weight; if (r < 0) return e.value; }
    return entries[entries.length - 1]?.value ?? null;
  }
}

const clamp = (v: number, a: number, b: number): number => (v < a ? a : v > b ? b : v);
const norm2 = (x: number, y: number): [number, number] => { const l = Math.hypot(x, y); return l > 1e-9 ? [x / l, y / l] : [0, 0]; };
const r2 = (v: number): number => Math.round(v * 100) / 100;

const STARTING_ATTRIBUTE_KEYS: readonly StartingAttributeKey[] = [
  'ATTR_MAX_HP', 'ATTR_RECOVERY', 'ATTR_ARMOR', 'ATTR_MOVE_SPEED',
  'ATTR_MIGHT', 'ATTR_AREA', 'ATTR_PROJECTILE_SPEED', 'ATTR_DURATION',
  'ATTR_AMOUNT', 'ATTR_COOLDOWN', 'ATTR_LUCK', 'ATTR_XP_GAIN',
  'ATTR_GREED', 'ATTR_CURSE', 'ATTR_PICKUP_RADIUS', 'ATTR_REVIVAL',
];
const STARTING_ATTRIBUTE_RANGES: Readonly<Record<StartingAttributeKey, readonly [number, number]>> = {
  ATTR_MAX_HP: [1, Infinity], ATTR_RECOVERY: [0, Infinity], ATTR_ARMOR: [0, 20], ATTR_MOVE_SPEED: [60, 160],
  ATTR_MIGHT: [0, 300], ATTR_AREA: [0, 250], ATTR_PROJECTILE_SPEED: [0, 220], ATTR_DURATION: [0, 250],
  ATTR_AMOUNT: [0, 4], ATTR_COOLDOWN: [40, Infinity], ATTR_LUCK: [0, 200], ATTR_XP_GAIN: [0, Infinity],
  ATTR_GREED: [0, Infinity], ATTR_CURSE: [0, 150], ATTR_PICKUP_RADIUS: [0, 240], ATTR_REVIVAL: [0, 1],
};

/** Validate and copy an external snapshot once so later caller mutations cannot affect the run. */
function copyStartingAttributes(input: StartingAttributes): Readonly<Record<StartingAttributeKey, number>> {
  if (typeof input !== 'object' || input === null || Array.isArray(input)) {
    throw new TypeError('startingAttributes must be an object with all 16 ATTR_* values');
  }
  const src = input as unknown as Record<string, unknown>;
  const out = {} as Record<StartingAttributeKey, number>;
  for (const key of STARTING_ATTRIBUTE_KEYS) {
    if (!Object.prototype.hasOwnProperty.call(src, key)) throw new TypeError('startingAttributes.' + key + ' is required');
    const value = src[key];
    if (typeof value !== 'number' || !Number.isFinite(value)) throw new TypeError('startingAttributes.' + key + ' must be a finite number');
    const [lo, hi] = STARTING_ATTRIBUTE_RANGES[key];
    out[key] = clamp(value, lo, hi);
  }
  return out;
}

interface Stats {
  mightPct: number; areaPct: number; projSpeedPct: number; durationPct: number; amount: number;
  cooldownPct: number; luckPct: number; greedPct: number; xpGainPct: number; cursePct: number;
  pickupRadius: number; recovery: number; armor: number; movePct: number; revival: number;
  attackRangePct: number; attackSpeedPct: number;
}
interface WeaponState { id: string; level: number; cooldown: number; def: WeaponDef; }
interface PassiveState { id: string; level: number; }

interface PlayerState {
  x: number; y: number; radius: number; hp: number; maxHp: number; invulnerable: number;
  level: number; xp: number; xpNeed: number; facingX: number; facingY: number; moveX: number; moveY: number; moving: boolean;
  gold: number; kills: number; reroll: number; skip: number; banish: number; revives: number;
  weapons: WeaponState[]; passives: PassiveState[]; stats: Stats;
  training: Record<string, number>;
  slowUntil: number; slowPct: number;
}
interface EnemyState {
  id: number; typeId: string; def: EnemyDef; category: 'normal' | 'elite' | 'boss'; x: number; y: number; radius: number;
  hp: number; maxHp: number; damage: number; armor: number; speed: number; xp: number; goldChance: number; goldAmount: number;
  facingX: number; facingY: number; hitFlash: number; enhanced: boolean; age: number; dead: boolean;
  mode: string; modeUntil: number; aiT: number; ai2T: number; ai3T: number; ai4T: number; farT: number;
  hasteUntil: number; slowUntil: number; slowPct: number; stunUntil: number; vulnUntil: number; auraUntil: number; auraBonus: number;
  chargeX: number; chargeY: number; splitChild: boolean;
}
interface Proj {
  id: number; owner: 'player' | 'enemy'; kind: string; x: number; y: number; vx: number; vy: number; radius: number; angle: number;
  age: number; life: number; damage: number; pierceLeft: number; hitIds: number[]; sourceId: string; data: Record<string, any>; dead: boolean;
}
interface ZoneState {
  id: number; kind: string; owner: 'player' | 'enemy'; x: number; y: number; radius: number; angle: number; length: number; width: number;
  age: number; ttl: number; tickEvery: number; tickT: number; damage: number; data: Record<string, any>; dead: boolean;
}
interface PickupState { id: number; typeId: string; x: number; y: number; radius: number; value: number; age: number; /** Once inside the pickup radius XP/gold keep flying even if the player leaves. */ attracted: boolean; /** A capped non-chest consumable merged into this stack after landing inside the pickup radius. */ pendingTrigger: boolean; dead: boolean; }
interface ChestState { id: number; chestId: string; kind: 'CHEST01' | 'CHEST02'; x: number; y: number; radius: number; opened: boolean; }
interface ObstacleState {
  id: number; typeId: 'MO01' | 'MO02' | 'MO03' | 'MO04' | 'obstacle'; x: number; y: number; w: number; h: number; r: number;
  rx?: number; ry?: number;
  hp: number; maxHp: number; active: boolean; solid: boolean; destructible: boolean; dead: boolean;
  streamed?: boolean; cellKey?: string;
  cooldownUntil: number; chargeT: number;
}
interface CardCandidate { kind: 'weapon' | 'passive' | 'training'; itemId: string; weight: number; nextLevel: number; tag: 'new' | 'upgrade'; }
interface CardInternal extends UpgradeCardView { candidate?: CardCandidate; }
interface Scheduled { at: number; run: () => void; }

export function createRunSimulation(opts: RunSimulationOptions): SimulationHandle {
  const content: SimContent = opts.content ?? createBuiltinContent();
  const trainingCatalog: TrainingDef[] = trainingDefs((content as { progression?: unknown }).progression);
  const pickupRadiusBase = pickupRadiusBaseFrom(content);
  const stage: StageDef = content.stages[opts.stageId];
  if (!stage) throw new Error('Unknown stage: ' + opts.stageId);
  const mapDef = content.maps[stage.mapId] as MapDefExt;
  if (!mapDef) throw new Error('Unknown map: ' + stage.mapId);
  // Infinite worlds keep fixed world coordinates; the legacy width/height are advisory only.
  // Synthetic bounded maps from older callers remain bounded unless explicitly marked infinite.
  const infiniteWorld = (mapDef as { infinite?: boolean; world?: { infinite?: boolean } }).infinite === true
    || (mapDef as { world?: { infinite?: boolean } }).world?.infinite === true;
  const rawWalkRects = Array.isArray(mapDef.walkableRects) ? mapDef.walkableRects : [];
  const walkRects: MapRect[] = rawWalkRects.length > 0
    ? rawWalkRects.filter(r => Number.isFinite(r.x) && Number.isFinite(r.y) && Number.isFinite(r.w) && Number.isFinite(r.h) && r.w > 0 && r.h > 0)
    : [{ x: 0, y: 0, w: mapDef.width, h: mapDef.height }];
  const blockedRects: MapRect[] = (Array.isArray(mapDef.blockedRects) ? mapDef.blockedRects : [])
    .filter(r => Number.isFinite(r.x) && Number.isFinite(r.y) && Number.isFinite(r.w) && Number.isFinite(r.h) && r.w > 0 && r.h > 0);
  const heroId = opts.heroId && content.heroes[opts.heroId] ? opts.heroId : Object.keys(content.heroes)[0];
  const hero: HeroDef = content.heroes[heroId];
  if (!hero) throw new Error('No heroes in content');
  const starting = opts.startingAttributes === undefined ? null : copyStartingAttributes(opts.startingAttributes);
  const rng = new Rng(opts.seed);
  const viewW = content.viewport.width, viewH = content.viewport.height;
  const unlocked = new Set<string>(opts.unlockedWeapons ?? content.defaultUnlockedWeapons ?? []);
  const shared = new Set<string>(content.sharedWeapons ?? []);
  const upgrades: Record<string, number> = {};
  const U_MAX: Record<string, number> = { U01: 5, U02: 5, U03: 3, U04: 4, U05: 5, U06: 4, U07: 3, U08: 4, U09: 3, U10: 3, U11: 1, U12: 5 };
  for (const k of Object.keys(U_MAX)) upgrades[k] = clamp(Math.floor(opts.permanentUpgrades?.[k] ?? 0), 0, U_MAX[k]);

  // ------------------------------------------------------------------ state
  let status: RunStatus = 'running';
  let mode: RunMode = 'stage';
  let ended = false;
  let offer: VictoryOfferView | null = null;
  let time = 0;
  let stepIndex = 0;
  let uid = 1;
  let curseDelta = 0;
  let godMode = false;
  let usedAdRevive = false;
  let adReviveOffered = false;
  let usedRevive = false;
  let pendingUpgrades = 0;
  let rerollCost = 1;
  let skipRefund = 0;
  let announcement: string | null = null;
  let announceUntil = 0;
  let result: RunResultView | null = null;
  let chestResult: ChestResultView | null = null;
  let endlessStartedAt = 0;
  let nextEndlessEliteAt = 0;
  let nextEndlessBossAt = 0;
  let cards: CardInternal[] = [];
  let cardSeq = 0;
  let offerSerial = 0;
  let lastOfferExcluded: string[] = [];
  const banned = new Set<string>();
  const events: RunEventView[] = [];
  const enemies: EnemyState[] = [];
  const projectiles: Proj[] = [];
  const zones: ZoneState[] = [];
  const pickups: PickupState[] = [];
  const chests: ChestState[] = [];
  const scheduled: Scheduled[] = [];
  const obstacles: ObstacleState[] = [];
  const timeline: { at: number; kind: 'elite' | 'enhanced-elite' | 'chest' | 'boss' | 'scripted'; typeId?: string; done: boolean }[] = [];

  const player: PlayerState = {
    x: mapDef.spawnX, y: mapDef.spawnY, radius: content.playerRadius, hp: 100, maxHp: 100, invulnerable: 0,
    level: 1, xp: 0, xpNeed: 5, facingX: 1, facingY: 0, moveX: 0, moveY: 0, moving: false,
    gold: 0, kills: 0, reroll: Math.max(0, Math.floor(opts.resources?.reroll ?? 0)),
    skip: Math.max(0, Math.floor(opts.resources?.skip ?? 0)), banish: Math.max(0, Math.floor(opts.resources?.banish ?? 0)),
    revives: 0, weapons: [], passives: [], training: {},
    stats: { mightPct: 100, areaPct: 100, projSpeedPct: 100, durationPct: 100, amount: 0, cooldownPct: 100, luckPct: 100, greedPct: 100, xpGainPct: 100, cursePct: 100, pickupRadius: pickupRadiusBase, recovery: 0, armor: 0, movePct: 100, revival: 0, attackRangePct: 100, attackSpeedPct: 100 },
    slowUntil: 0, slowPct: 0,
  };

  for (const d of mapDef.obstacles) {
    const od = d as MapObstacleDefExt;
    // Legacy hand-built content has no explicit flags: keep its historical defaults. The raw-map
    // adapter sets these explicitly (static solids are never destructible; MO01/MO02 are soft).
    const legacySolid = d.typeId === 'obstacle' || d.typeId === 'MO01' || d.typeId === 'MO02';
    const legacyDestructible = d.typeId === 'MO01' || d.typeId === 'MO02' || d.typeId === 'obstacle';
    obstacles.push({
      id: uid++, typeId: d.typeId, x: d.x, y: d.y, w: d.w, h: d.h, r: d.r, rx: od.rx, ry: od.ry,
      hp: d.hp || 0, maxHp: d.hp || 0,
      active: d.typeId !== 'MO04', solid: od.solid ?? legacySolid,
      destructible: od.destructible ?? legacyDestructible,
      dead: false, cooldownUntil: 0, chargeT: 0,
    });
  }

  // ------------------------------------------------------------------ helpers
  function emit(type: RunEventView['type'], x: number, y: number, extra?: Partial<RunEventView>): void {
    const ev: RunEventView = { id: uid++, type, x, y, ...(extra ?? {}) };
    events.push(ev);
  }
  function grantWeapon(id: string, level = 1): void {
    const def = content.weapons[id];
    if (!def) return;
    const ex = player.weapons.find(w => w.id === id);
    if (ex) { ex.level = def.evolved ? 1 : Math.min(def.maxLevel || 6, Math.max(ex.level, level)); ex.def = def; return; }
    player.weapons.push({ id, level: def.evolved ? 1 : clamp(level, 1, def.maxLevel || 6), cooldown: 0.15, def });
  }
  function grantPassive(id: string, level = 1): void {
    const def = content.passives[id];
    if (!def) return;
    const ex = player.passives.find(p => p.id === id);
    if (ex) ex.level = Math.min(def.maxLevel || 4, Math.max(ex.level, level));
    else player.passives.push({ id, level: clamp(level, 1, def.maxLevel || 4) });
  }
  function passiveLevel(id: string): number { return player.passives.find(p => p.id === id)?.level ?? 0; }
  function passiveLevelByEffect(effect: string): number {
    let n = 0;
    for (const p of player.passives) { const def = content.passives[p.id]; if (def && def.effect === effect) n += p.level; }
    return n;
  }

  function rebuildBaseStats(): void {
    let might = 100, area = 100, proj = 100, duration = 100, amount = 0, cdRed = 0, luck = 0, greed = 0, xpGain = 0, curse = 0;
    for (const p of player.passives) {
      const def = content.passives[p.id] as PassiveDefExt | undefined;
      if (!def) continue;
      const lv = p.level;
      // Config-backed passives expose the exact per-level effect table. Consume it first so
      // data-driven or non-linear level curves never silently inherit the built-in linear fallback.
      const lev = Array.isArray(def.levels) ? (def.levels[lv - 1] ?? def.levels.find(x => x.level === lv)) : undefined;
      if (lev && Array.isArray(lev.effects)) {
        let consumed = false;
        for (const fx of lev.effects) {
          const val = Number(fx.value);
          if (!Number.isFinite(val)) continue;
          if (fx.operation === 'add_percent') {
            switch (fx.attribute) {
              case 'ATTR_MIGHT': might += val * 100; consumed = true; break;
              case 'ATTR_PROJECTILE_SPEED': proj += val * 100; consumed = true; break;
              case 'ATTR_AREA': area += val * 100; consumed = true; break;
              case 'ATTR_LUCK': luck += val * 100; consumed = true; break;
              case 'ATTR_DURATION': duration += val * 100; consumed = true; break;
              case 'ATTR_GREED': greed += val * 100; consumed = true; break;
              case 'ATTR_XP_GAIN': xpGain += val * 100; consumed = true; break;
              case 'ATTR_CURSE': curse += val * 100; consumed = true; break;
              default: break;
            }
          } else if (fx.operation === 'add_cooldown_reduction') {
            cdRed += val * 100; consumed = true;
          } else if (fx.operation === 'add_flat' && fx.attribute === 'ATTR_AMOUNT') {
            amount += val; consumed = true;
          } else if (fx.operation === 'add_flat' && fx.attribute === 'ATTR_CURSE') {
            curse += val; consumed = true;
          }
        }
        // Exclusive cards carry scope/channel multipliers rather than global attributes;
        // they are applied by exclusiveMultiplier()/chain multipliers in the weapon pipeline.
        if (consumed || lev.effects.some(fx => typeof fx.channel === 'string')) continue;
      }
      switch (def.effect) {
        case 'might': might += def.perLevel * lv; break;
        case 'projectileSpeed': proj += def.perLevel * lv; break;
        case 'area': area += def.perLevel * lv; break;
        case 'luck': luck += def.perLevel * lv; break;
        case 'duration': duration += def.perLevel * lv; break;
        case 'durationAmount': duration += def.perLevel * lv; amount += lv >= 3 ? 2 : lv >= 1 ? 1 : 0; break;
        case 'cooldown': cdRed += def.perLevel * lv; break;
        case 'greed': greed += def.perLevel * lv; break;
        default: break;
      }
    }
    const s = player.stats;
    if (starting) {
      // The canonical snapshot already contains hero global traits and U-level upgrades. Add only
      // the in-run passive deltas above, then apply the same docs/02 caps/floors. Local weapon
      // traits (CHAIN damage, GUN cooldown) are applied separately in the weapon pipeline.
      s.mightPct = Math.min(300, starting.ATTR_MIGHT + (might - 100));
      s.areaPct = Math.min(250, starting.ATTR_AREA + (area - 100));
      s.projSpeedPct = Math.min(220, starting.ATTR_PROJECTILE_SPEED + (proj - 100));
      s.durationPct = Math.min(250, starting.ATTR_DURATION + (duration - 100));
      s.amount = Math.min(4, starting.ATTR_AMOUNT + amount);
      s.cooldownPct = Math.max(40, starting.ATTR_COOLDOWN - cdRed);
      s.luckPct = Math.min(200, starting.ATTR_LUCK + luck);
      s.greedPct = starting.ATTR_GREED + greed;
      s.xpGainPct = starting.ATTR_XP_GAIN + xpGain;
      s.cursePct = Math.min(150, starting.ATTR_CURSE + curse);
      s.recovery = starting.ATTR_RECOVERY;
      s.armor = starting.ATTR_ARMOR;
      s.movePct = starting.ATTR_MOVE_SPEED;
      s.pickupRadius = starting.ATTR_PICKUP_RADIUS;
      s.revival = starting.ATTR_REVIVAL;
      curseDelta = (s.cursePct - 100) / 100;
      return;
    }
    might += upgrades.U05 * 5; proj += upgrades.U07 * 5; area += upgrades.U06 * 5; luck += upgrades.U09 * 5; greed += upgrades.U10 * 5; xpGain += upgrades.U10 * 5;
    const t = hero.traits ?? {};
    if (t.areaMul) area += (t.areaMul - 1) * 100;
    if (t.durationMul) duration += (t.durationMul - 1) * 100;
    if (t.xpGainMul) xpGain += (t.xpGainMul - 1) * 100;
    if (t.amount) amount += t.amount;
    curse = upgrades.U12 * 10;
    s.mightPct = Math.min(300, might); s.areaPct = Math.min(250, area); s.projSpeedPct = Math.min(220, proj);
    s.durationPct = Math.min(250, duration); s.amount = Math.min(4, amount);
    s.cooldownPct = Math.max(40, 100 - cdRed - upgrades.U08 * 3);
    s.luckPct = Math.min(200, 100 + luck); s.greedPct = 100 + greed; s.xpGainPct = 100 + xpGain;
    s.cursePct = Math.min(150, 100 + curse); s.recovery = upgrades.U02 * 0.2; s.armor = (hero.armor ?? 0) + upgrades.U03;
    s.movePct = Math.min(160, 100 + upgrades.U04 * 3); s.pickupRadius = Math.min(MAX_PICKUP_RADIUS, pickupRadiusBase * (1 + 0.1 * upgrades.U09)); s.revival = upgrades.U11 > 0 ? 1 : 0;
    curseDelta = (s.cursePct - 100) / 100;
  }
  // Generic training is layered onto the existing hero/meta/passive baseline. It never mutates
  // hero pools or replaces starting attributes; every stat still passes through the docs/02 caps.
  function rebuildStats(): void {
    rebuildBaseStats();
    const t = player.training;
    const n = (id: RunAttributeKey): number => t[id] ?? 0;
    const per = (id: RunAttributeKey): number => trainingCatalog.find(d => d.id === id)?.perStack ?? 0;
    const s = player.stats;
    s.mightPct = Math.min(300, s.mightPct + n('ATTR_MIGHT') * per('ATTR_MIGHT'));
    s.areaPct = Math.min(250, s.areaPct + n('ATTR_AREA') * per('ATTR_AREA'));
    s.projSpeedPct = Math.min(220, s.projSpeedPct + n('ATTR_PROJECTILE_SPEED') * per('ATTR_PROJECTILE_SPEED'));
    s.durationPct = Math.min(250, s.durationPct + n('ATTR_DURATION') * per('ATTR_DURATION'));
    s.amount = Math.min(4, s.amount + n('ATTR_AMOUNT') * per('ATTR_AMOUNT'));
    s.cooldownPct = Math.max(40, s.cooldownPct - n('ATTR_COOLDOWN') * per('ATTR_COOLDOWN'));
    s.luckPct = Math.min(200, s.luckPct + n('ATTR_LUCK') * per('ATTR_LUCK'));
    s.xpGainPct = Math.min(500, s.xpGainPct + n('ATTR_XP_GAIN') * per('ATTR_XP_GAIN'));
    s.greedPct = Math.min(500, s.greedPct + n('ATTR_GREED') * per('ATTR_GREED'));
    s.cursePct = Math.min(150, s.cursePct + n('ATTR_CURSE') * per('ATTR_CURSE'));
    s.pickupRadius = Math.min(MAX_PICKUP_RADIUS, s.pickupRadius + n('ATTR_PICKUP_RADIUS') * per('ATTR_PICKUP_RADIUS'));
    s.recovery += n('ATTR_RECOVERY') * per('ATTR_RECOVERY');
    s.armor = Math.min(20, s.armor + n('ATTR_ARMOR') * per('ATTR_ARMOR'));
    s.movePct = Math.min(160, s.movePct + n('ATTR_MOVE_SPEED') * per('ATTR_MOVE_SPEED'));
    s.revival = Math.min(1, s.revival + n('ATTR_REVIVAL') * per('ATTR_REVIVAL'));
    s.attackRangePct = Math.min(250, 100 + n('ATTR_ATTACK_RANGE') * per('ATTR_ATTACK_RANGE'));
    s.attackSpeedPct = Math.min(220, 100 + n('ATTR_ATTACK_SPEED') * per('ATTR_ATTACK_SPEED'));
    curseDelta = (s.cursePct - 100) / 100;
    const target = maxHpNow();
    if (target > player.maxHp) player.hp = Math.min(target, player.hp + (target - player.maxHp));
    else if (target < player.maxHp) player.hp = Math.min(player.hp, target);
    player.maxHp = target;
  }
  function trainingAvailable(def: TrainingDef): boolean {
    if ((player.training[def.id] ?? 0) >= def.maxStacks) return false;
    const s = player.stats;
    switch (def.attribute) {
      case 'ATTR_MAX_HP': return player.maxHp < MAX_HP_CAP - 1e-9;
      case 'ATTR_ARMOR': return s.armor < 20 - 1e-9;
      case 'ATTR_MOVE_SPEED': return s.movePct < 160 - 1e-9;
      case 'ATTR_MIGHT': return s.mightPct < 300 - 1e-9;
      case 'ATTR_AREA': return s.areaPct < 250 - 1e-9;
      case 'ATTR_PROJECTILE_SPEED': return s.projSpeedPct < 220 - 1e-9;
      case 'ATTR_DURATION': return s.durationPct < 250 - 1e-9;
      case 'ATTR_AMOUNT': return s.amount < 4;
      case 'ATTR_COOLDOWN': return s.cooldownPct > 40 + 1e-9;
      case 'ATTR_LUCK': return s.luckPct < 200 - 1e-9;
      case 'ATTR_XP_GAIN': return s.xpGainPct < 500 - 1e-9;
      case 'ATTR_GREED': return s.greedPct < 500 - 1e-9;
      case 'ATTR_CURSE': return s.cursePct < 150 - 1e-9;
      case 'ATTR_PICKUP_RADIUS': return s.pickupRadius < MAX_PICKUP_RADIUS - 1e-9;
      case 'ATTR_REVIVAL': return s.revival < 1 - 1e-9;
      case 'ATTR_ATTACK_RANGE': return s.attackRangePct < 250 - 1e-9;
      case 'ATTR_ATTACK_SPEED': return s.attackSpeedPct < 220 - 1e-9;
      default: return true; // MAX_HP / RECOVERY are bounded by maxStacks
    }
  }
  function applyTraining(id: string): boolean {
    const def = trainingCatalog.find(d => d.id === id);
    if (!def || !trainingAvailable(def)) return false;
    const prevRevival = player.stats.revival;
    player.training[id] = (player.training[id] ?? 0) + 1;
    rebuildStats();
    if (player.stats.revival > prevRevival) player.revives += player.stats.revival - prevRevival;
    return true;
  }
  function maxHpNow(): number {
    const base = starting ? starting.ATTR_MAX_HP : hero.hp + upgrades.U01 * 10;
    const per = trainingCatalog.find(d => d.id === 'ATTR_MAX_HP')?.perStack ?? 0;
    return Math.min(MAX_HP_CAP, base + (player.training.ATTR_MAX_HP ?? 0) * per);
  }
  function xpNeedFor(level: number): number {
    if (level < 10) return 5 + 5 * (level - 1);
    if (level < 20) return 60 + 10 * (level - 10);
    if (level < 30) return 180 + 15 * (level - 20);
    return 330 + 20 * (level - 30);
  }
  function weaponLevelInfo(def: WeaponDef, level: number): WeaponLevelExt | null {
    const levels = (def as WeaponDefExt).levels;
    if (!Array.isArray(levels) || levels.length === 0) return null;
    const info = levels[Math.max(0, Math.min(levels.length - 1, Math.floor(level) - 1))];
    return info && Number.isFinite(info.baseDamage) && Number.isFinite(info.cooldownSeconds) ? info : null;
  }
  // Local scaling channels from exclusive passives (SI*). Config levels carry the complete
  // multiplier at that level (e.g. 1.1 -> 1.4, 0.94 -> 0.76), so multiply current-level values only.
  function exclusiveMultiplier(channel: string): number | null {
    let mul = 1, found = false;
    for (const p of player.passives) {
      const def = content.passives[p.id] as PassiveDefExt | undefined;
      if (!def || !Array.isArray(def.levels)) continue;
      const lev = def.levels[p.level - 1] ?? def.levels.find(x => x.level === p.level);
      for (const fx of lev?.effects ?? []) {
        if (fx.channel !== channel) continue;
        const v = Number(fx.value);
        if (Number.isFinite(v) && v > 0) { mul *= v; found = true; }
      }
    }
    return found ? mul : null;
  }
  function isChainWeapon(def: WeaponDef): boolean { return def.tags.includes('CHAIN'); }
  function weaponLevelDamageMul(w: WeaponState): number { return w.def.evolved ? 1 : 1 + 0.12 * (w.level - 1); }
  function weaponRawDamage(w: WeaponState, base?: number): number {
    const info = weaponLevelInfo(w.def, w.level);
    let rawBase: number;
    if (info) {
      rawBase = base === undefined
        ? info.baseDamage!
        : base * (info.baseDamage! / Math.max(1e-9, (w.def as WeaponDefExt).levels![0].baseDamage!));
    } else rawBase = (base ?? w.def.damage) * weaponLevelDamageMul(w);
    let v = rawBase * (player.stats.mightPct / 100);
    if (isChainWeapon(w.def)) {
      v *= (hero.traits?.w09DamageMul ?? 1) * (exclusiveMultiplier('damage_multiplier') ?? (1 + 0.10 * passiveLevelByEffect('w09Damage')));
    }
    return v;
  }
  function chainAreaMul(def: WeaponDef): number { return isChainWeapon(def) ? (exclusiveMultiplier('area_multiplier') ?? (1 + 0.10 * passiveLevelByEffect('w09Area'))) : 1; }
  function chainProjMul(def: WeaponDef): number { return isChainWeapon(def) ? (exclusiveMultiplier('projectile_speed_multiplier') ?? (1 + 0.10 * passiveLevelByEffect('w09ProjSpeed'))) : 1; }
  function weaponCooldownFor(w: WeaponState): number {
    const def = w.def;
    const info = weaponLevelInfo(def, w.level);
    let cd = info ? info.cooldownSeconds! : def.cooldown * (def.evolved ? 1 : (w.level >= 5 ? 0.8464 : w.level >= 3 ? 0.92 : 1));
    cd *= player.stats.cooldownPct / 100;
    if (isChainWeapon(def)) {
      const ex = exclusiveMultiplier('cooldown_multiplier');
      cd *= ex === null ? Math.max(0.2, 1 - 0.06 * passiveLevelByEffect('w09Cooldown')) : Math.max(0.2, ex);
    }
    if (def.tags.includes('GUN')) cd *= hero.traits?.gunCooldownMul ?? 1;
    // Player-level attack speed affects every weapon after local cooldown rules; the only
    // final floor is 0.25s (ATTR_COOLDOWN's own floor stays 40%).
    cd *= 100 / Math.max(1, player.stats.attackSpeedPct ?? 100);
    return Math.max(0.25, cd);
  }
  function effArea(def: WeaponDef): number { return (player.stats.areaPct / 100) * chainAreaMul(def); }
  function effProj(def: WeaponDef): number { return (player.stats.projSpeedPct / 100) * chainProjMul(def); }
  function effDur(): number { return player.stats.durationPct / 100; }
  /** Player-level attack reach multiplier; stacks on top of weapon-local/area geometry for all player weapons. */
  function effAttackReach(): number { return Math.max(0.01, (player.stats.attackRangePct ?? 100) / 100); }
  function effReachDistance(base: number): number { return base * effAttackReach(); }
  function addAnnouncement(text: string, seconds = 3): void { announcement = text; announceUntil = time + seconds; }

  function addEventFanfare(): void { /* reserved */ }

  // ------------------------------------------------------------------ snapshot helpers
  function getBossTimer(): number { return Math.max(0, r2(stage.bossTime - time)); }
  function endlessState(): EndlessView {
    if (mode !== 'endless') return { active: false, elapsed: 0, cycle: 0, targetAlive: 0, strengthHp: 1, strengthDamage: 1 };
    const elapsed = Math.max(0, time - endlessStartedAt);
    const cycle = Math.floor(elapsed / ENDLESS_RULES.intervalSeconds + 1e-9);
    return {
      active: true, elapsed: r2(elapsed), cycle,
      targetAlive: Math.min(ENDLESS_RULES.targetCap, Math.round(ENDLESS_RULES.targetBase * Math.pow(ENDLESS_RULES.targetGrowth, cycle))),
      strengthHp: r2(Math.min(ENDLESS_RULES.hpCap, Math.pow(ENDLESS_RULES.hpGrowth, cycle))),
      strengthDamage: r2(Math.min(ENDLESS_RULES.damageCap, Math.pow(ENDLESS_RULES.damageGrowth, cycle))),
    };
  }

  // ------------------------------------------------------------------ level up / draft
  function baseCandidatePool(): CardCandidate[] {
    const out: CardCandidate[] = [];
    const heroPool = new Set(hero.weaponPool ?? []);
    for (const id of heroPool) {
      if (id.startsWith('WE') || banned.has(id)) continue;
      const def = content.weapons[id]; if (!def || def.evolved) continue;
      const ex = player.weapons.find(w => w.id === id);
      if (ex) { if (!ex.def.evolved && ex.level < 6) out.push({ kind: 'weapon', itemId: id, weight: 120, nextLevel: ex.level + 1, tag: 'upgrade' }); }
      else if (player.weapons.length < 5 && (!shared.has(id) || unlocked.has(id))) out.push({ kind: 'weapon', itemId: id, weight: 100, nextLevel: 1, tag: 'new' });
    }
    const passivePool = new Set<string>([...(hero.passivePool ?? []), ...(hero.exclusiveCards ?? [])]);
    for (const id of passivePool) {
      if (banned.has(id)) continue;
      const def = content.passives[id]; if (!def) continue;
      const ex = player.passives.find(p => p.id === id);
      if (ex) { if (ex.level < def.maxLevel) out.push({ kind: 'passive', itemId: id, weight: 120, nextLevel: ex.level + 1, tag: 'upgrade' }); }
      else if (player.passives.length < 4) out.push({ kind: 'passive', itemId: id, weight: 100, nextLevel: 1, tag: 'new' });
    }
    // Shared training pool: independent of hero weapon/passive pools and slots. Entries leave
    // as soon as the corresponding attribute reaches its configured cap.
    for (const def of trainingCatalog) {
      if (banned.has(def.id) || !trainingAvailable(def)) continue;
      const stacks = player.training[def.id] ?? 0;
      out.push({ kind: 'training', itemId: def.id, weight: 40, nextLevel: stacks + 1, tag: stacks === 0 ? 'new' : 'upgrade' });
    }
    return out;
  }
  function makeFallback(kind: 'heal' | 'gold'): CardInternal {
    return kind === 'heal'
      ? { key: 'c' + (cardSeq++), kind: 'heal', itemId: null, title: '恢复 25 生命', subtitle: '兜底奖励', description: '恢复 25 点生命，不超过生命上限。', tag: 'fallback', nextLevel: null }
      : { key: 'c' + (cardSeq++), kind: 'gold', itemId: null, title: '获得 30 金币', subtitle: '兜底奖励', description: '获得 30 金币。', tag: 'fallback', nextLevel: null };
  }
  function drawCards(excludeItemIds: string[] = []): CardInternal[] {
    const excluded = new Set(excludeItemIds);
    let pool = baseCandidatePool().filter(c => !excluded.has(c.itemId));
    const picked: CardCandidate[] = [];
    for (let i = 0; i < 3 && pool.length > 0; i++) {
      let total = 0; for (const c of pool) total += c.weight;
      let r = rng.next() * total; let idx = 0;
      for (let j = 0; j < pool.length; j++) { r -= pool[j].weight; if (r < 0) { idx = j; break; } idx = j; }
      picked.push(pool[idx]); pool.splice(idx, 1);
    }
    const out: CardInternal[] = [];
    for (const c of picked) {
      if (c.kind === 'training') {
        // Rules layer stays neutral: the presentation layer resolves title, progress copy
        // and description from kind/itemId/nextLevel/player.training via the naming table.
        out.push({
          key: 'c' + (cardSeq++), kind: 'training', itemId: c.itemId,
          title: '', subtitle: '', description: '',
          tag: c.tag, nextLevel: c.nextLevel, candidate: c,
        });
        continue;
      }
      const def = c.kind === 'weapon' ? content.weapons[c.itemId] : content.passives[c.itemId];
      const isNew = c.tag === 'new';
      out.push({
        key: 'c' + (cardSeq++), kind: c.kind, itemId: c.itemId,
        title: def?.name ?? '',
        subtitle: (c.kind === 'weapon' ? '武器' : '被动') + (isNew ? ' · 新获得' : ' · Lv.' + (c.nextLevel - 1) + '→' + c.nextLevel),
        description: def?.description ?? '',
        tag: c.tag, nextLevel: c.nextLevel, candidate: c,
      });
    }
    const fallbackKinds: ('heal' | 'gold')[] = ['heal', 'gold'];
    let fi = 0;
    while (out.length < 3) {
      out.push(makeFallback(fallbackKinds[fi % 2])); fi++;
    }
    return out;
  }
  function openUpgrade(): void {
    status = 'upgrade';
    lastOfferExcluded = [];
    offerSerial++;
    cards = drawCards([]);
  }
  function processLevelUps(): void {
    while (player.xp >= player.xpNeed) {
      player.xp -= player.xpNeed;
      player.level++;
      player.xpNeed = xpNeedFor(player.level);
      pendingUpgrades++;
      emit('level-up', player.x, player.y, { amount: player.level });
    }
    skipRefund = Math.floor(0.25 * player.xpNeed);
  }
  function gainXp(baseAmount: number): void {
    if (baseAmount <= 0) return;
    const amount = Math.floor(baseAmount * (player.stats.xpGainPct / 100));
    player.xp += amount;
    processLevelUps();
    if (status === 'running' && pendingUpgrades > 0) openUpgrade();
  }
  function addRawXp(amount: number): void {
    player.xp += amount;
    processLevelUps();
  }

  function applyCard(c: UpgradeCardView): void {
    if (c.kind === 'heal') { healPlayer(25); return; }
    if (c.kind === 'gold') { player.gold += 30; return; }
    if (!c.itemId) return;
    if (c.kind === 'training') { applyTraining(c.itemId); return; }
    if (c.kind === 'weapon') {
      const ex = player.weapons.find(w => w.id === c.itemId);
      if (ex) ex.level = Math.min(ex.def.maxLevel || 6, ex.level + 1);
      else grantWeapon(c.itemId, 1);
    } else if (c.kind === 'passive') {
      const ex = player.passives.find(p => p.id === c.itemId);
      if (ex) ex.level = Math.min(content.passives[c.itemId]?.maxLevel ?? 4, ex.level + 1);
      else grantPassive(c.itemId, 1);
      rebuildStats();
    }
  }
  function chooseCard(key: string): void {
    if (status !== 'upgrade' || pendingUpgrades <= 0) return;
    const c = cards.find(x => x.key === key);
    if (!c) return;
    applyCard(c);
    pendingUpgrades--;
    if (pendingUpgrades > 0) openUpgrade(); else { cards = []; lastOfferExcluded = []; if (mode === 'stage' && time >= stage.duration - 1e-9) finishRun('victory'); else status = 'running'; }
  }
  function reroll(): void {
    if (status !== 'upgrade' || pendingUpgrades <= 0) return;
    if (player.reroll < rerollCost) return;
    player.reroll -= rerollCost;
    const cur = cards.map(c => c.itemId).filter((x): x is string => !!x);
    const prev = new Set(lastOfferExcluded);
    const ex = Array.from(new Set([...cur, ...prev]));
    cards = drawCards(ex);
    lastOfferExcluded = cards.map(c => c.itemId).filter((x): x is string => !!x);
  }
  function skip(): void {
    if (status !== 'upgrade' || pendingUpgrades <= 0 || player.skip <= 0) return;
    player.skip -= 1;
    pendingUpgrades -= 1;
    const refund = Math.floor(0.25 * player.xpNeed);
    addRawXp(refund);
    if (pendingUpgrades > 0) openUpgrade(); else { cards = []; lastOfferExcluded = []; if (mode === 'stage' && time >= stage.duration - 1e-9) finishRun('victory'); else status = 'running'; }
  }
  function banish(key: string): void {
    if (status !== 'upgrade' || pendingUpgrades <= 0 || player.banish <= 0) return;
    const c = cards.find(x => x.key === key);
    // Training and fallback cards cannot be banished (docs/02 §7.4): no resource spend, offer unchanged.
    if (!c || (c.kind !== 'weapon' && c.kind !== 'passive') || !c.itemId) return;
    player.banish -= 1;
    banned.add(c.itemId);
    const cur = cards.map(x => x.itemId).filter((x): x is string => !!x);
    const next = drawCards(cur);
    cards = next;
    lastOfferExcluded = next.map(x => x.itemId).filter((x): x is string => !!x);
  }

  // ------------------------------------------------------------------ result
  function finishRun(outcome: 'victory' | 'failed'): void {
    if (status === 'victory' || status === 'failed') return;
    status = outcome;
    ended = outcome === 'failed';
    offer = outcome === 'victory' ? { kind: 'victory', canEnd: true, canContinueEndless: true } : null;
    cards = [];
    chestResult = null;
    announcement = outcome === 'victory' ? 'STAGE CLEAR' : 'RUN FAILED';
    announceUntil = time + 5;
    result = {
      outcome, timeSurvived: r2(time), duration: stage.duration, kills: player.kills, level: player.level,
      earnedGold: player.gold, totalGold: player.gold, heroId, stageId: stage.id,
      usedRevive, usedAdRevive, mode,
    };
    if (mode === 'endless') result.endlessTime = r2(Math.max(0, time - endlessStartedAt));
    emit(outcome === 'victory' ? 'victory' : 'failed', player.x, player.y, { amount: r2(time) });
  }
  function endRun(): void {
    if (status !== 'victory' || ended) return;
    ended = true;
  }
  function continueEndless(): void {
    if (status !== 'victory' || ended || mode !== 'stage') return;
    mode = 'endless';
    status = 'running';
    ended = false;
    offer = null;
    result = null;
    chestResult = null;
    cards = [];
    endlessStartedAt = stage.duration;
    nextEndlessEliteAt = time + ENDLESS_RULES.enhancedEliteEverySeconds;
    nextEndlessBossAt = time + ENDLESS_RULES.bossEverySeconds;
    spawnCd = 0;
    addAnnouncement('无尽模式 · 试炼升级', 3);
    emit('stage-event', player.x, player.y, { key: 'endless-start' });
  }
  function markResultSaved(totalGold: number): void {
    if (result) result.totalGold = Math.max(0, Math.floor(totalGold));
  }

    // ------------------------------------------------------------------ damage & status
  let nextItem05Use = 0;
  let nextItem05DropAt = 0;
  let nextMercyAt = 60;

  interface HitOpts {
    weaponId?: string; slowPct?: number; slowDur?: number; stun?: number; vulnDur?: number;
    auraBonus?: number; auraDur?: number; knock?: number; heavy?: boolean; hitsObstacles?: boolean; maxTargets?: number;
  }

  function applySlow(e: EnemyState, pct: number, dur: number): void {
    const real = e.category === 'boss' ? Math.min(0.2, pct) : pct;
    if (time >= e.slowUntil) { e.slowPct = real; e.slowUntil = time + dur; }
    else if (real >= e.slowPct) { e.slowPct = real; e.slowUntil = Math.max(e.slowUntil, time + dur); }
  }
  function applyStun(e: EnemyState, dur: number): void {
    if (e.category === 'boss' || !(dur > 0)) return;
    let d = dur;
    if (e.category === 'elite') d *= 0.5;
    if (e.def.behavior === 'slow' || e.def.behavior === 'tank') d *= 0.5;
    e.stunUntil = Math.max(e.stunUntil, time + d);
  }
  function applyVulnerability(e: EnemyState, dur: number): void { e.vulnUntil = Math.max(e.vulnUntil, time + dur); }
  function applyAuraBonus(e: EnemyState, bonus: number, dur: number): void {
    e.auraBonus = Math.max(time < e.auraUntil ? e.auraBonus : 0, Math.min(0.4, bonus));
    e.auraUntil = Math.max(e.auraUntil, time + dur);
  }
  function knockEnemy(e: EnemyState, dx: number, dy: number, dist: number): void {
    if (!(dist > 0) || e.category === 'boss') return;
    let mul = 1;
    if (e.category === 'elite') mul = 0.5;
    if (e.def.behavior === 'slow' || e.def.behavior === 'tank') mul *= 0.5;
    const [nx, ny] = norm2(dx, dy);
    if (nx === 0 && ny === 0) return;
    moveEntity(e, nx * dist * mul, ny * dist * mul, e.radius);
  }
  function pullEnemy(e: EnemyState, dist: number): void {
    const dx = player.x - e.x, dy = player.y - e.y; const d = Math.hypot(dx, dy);
    if (d < 1) return;
    const step = Math.min(dist * (e.category === 'boss' ? 0 : e.category === 'elite' ? 0.35 : 1), Math.max(0, d - 36 - e.radius));
    if (step > 0) moveEntity(e, (dx / d) * step, (dy / d) * step, e.radius);
  }

  function hitEnemy(e: EnemyState, raw: number, opts: HitOpts = {}): 'none' | 'alive' | 'dead' {
    if (e.dead) return 'none';
    let mult = 1;
    if (time < e.vulnUntil) mult += 0.15;
    if (time < e.auraUntil) mult += e.auraBonus;
    mult = Math.min(1.4, mult);
    const dmg = Math.max(1, Math.floor(raw * mult - e.armor));
    e.hp -= dmg;
    e.hitFlash = 0.1;
    emit('hit', e.x, e.y, { amount: dmg, ...(opts.weaponId ? { key: opts.weaponId } : {}), ...(opts.heavy ? { heavy: true } : {}) });
    if (e.hp <= 0) { killEnemy(e, opts.weaponId); return 'dead'; }
    if (opts.slowPct && opts.slowDur) applySlow(e, opts.slowPct, opts.slowDur);
    if (opts.stun) applyStun(e, opts.stun);
    if (opts.vulnDur) applyVulnerability(e, opts.vulnDur);
    if (opts.auraBonus && opts.auraDur) applyAuraBonus(e, opts.auraBonus, opts.auraDur);
    if (opts.knock) knockEnemy(e, e.x - player.x, e.y - player.y, opts.knock);
    if (e.def.behavior === 'arc') e.hasteUntil = Math.max(e.hasteUntil, time + 1.0);
    return 'alive';
  }

  function circleObstacle(x: number, y: number, r: number, o: ObstacleState): boolean {
    if (o.rx !== undefined && o.ry !== undefined && o.rx > 0 && o.ry > 0) {
      const ex = (x - o.x) / (o.rx + r), ey = (y - o.y) / (o.ry + r);
      return ex * ex + ey * ey < 1;
    }
    if (o.w > 0 || o.h > 0) {
      const nx = clamp(x, o.x - o.w / 2, o.x + o.w / 2);
      const ny = clamp(y, o.y - o.h / 2, o.y + o.h / 2);
      const dx = x - nx, dy = y - ny;
      return dx * dx + dy * dy < r * r;
    }
    return Math.hypot(x - o.x, y - o.y) < r + o.r;
  }
  function hitsSolid(x: number, y: number, r: number): boolean {
    for (const o of obstacles) { if (!o.dead && o.solid && circleObstacle(x, y, r, o)) return true; }
    return false;
  }
  /** Pure hash so streamed theme scenery is deterministic and never consumes gameplay RNG. */
  function hashDecor(gx: number, gy: number, salt: number): number {
    let h = Math.imul(gx | 0, 374761393) ^ Math.imul(gy | 0, 668265263) ^ Math.imul(salt | 0, 2246822519);
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    h ^= h >>> 16;
    return (h >>> 0) / 4294967296;
  }
  function mapDecorSalt(): number {
    let h = 2166136261;
    const key = mapDef.id + ':' + (opts.seed | 0);
    for (let i = 0; i < key.length; i++) h = Math.imul(h ^ key.charCodeAt(i), 16777619);
    return h | 0;
  }
  interface StreamedDecorConfig { cell: number; density: number; jitter: number; radius: number; range: number; removeRange: number; clearSpawn: number; margin: number; salt: number; }
  function streamedDecorConfig(): StreamedDecorConfig | null {
    if (!infiniteWorld) return null;
    const cfg = mapDef.streamingDecor;
    if (!cfg || cfg.enabled === false) return null;
    const cell = Math.max(120, cfg.cellPx || 400);
    const radius = Math.max(8, cfg.radiusPx ?? 22);
    // Cover the complete offscreen spawn rectangle (including the cell containing a spawn point)
    // as well as the viewport, so a future streamed solid can never appear under a spawned enemy.
    const spawnReach = Math.hypot((viewW / 2) * 1.25, (viewH / 2) * 1.25) + cell * Math.SQRT1_2;
    const range = Math.max(Math.hypot(viewW / 2, viewH / 2), cfg.streamMarginPx ?? 900, spawnReach);
    return {
      cell, radius, range,
      density: clamp((cfg.densityPct ?? 40) / 100, 0, 1),
      jitter: cell * clamp((cfg.jitterPct ?? 22) / 100, 0, 0.45),
      removeRange: Math.max(range + radius, cfg.removeMarginPx ?? 1100),
      clearSpawn: cfg.spawnClearPx ?? 240,
      margin: 8,
      salt: mapDecorSalt(),
    };
  }
  /** Deterministic would-be streamed decor for a grid cell, or null if the cell is empty/reserved. */
  function streamedDecorCandidate(gx: number, gy: number, cfg: StreamedDecorConfig): { x: number; y: number; r: number } | null {
    if (hashDecor(gx, gy, cfg.salt) >= cfg.density) return null;
    const cx = (gx + 0.5) * cfg.cell, cy = (gy + 0.5) * cfg.cell;
    const x = cx + (hashDecor(gx, gy, cfg.salt ^ 0x51f15e) * 2 - 1) * cfg.jitter;
    const y = cy + (hashDecor(gx, gy, cfg.salt ^ 0x2f6a31) * 2 - 1) * cfg.jitter;
    if (Math.hypot(x - mapDef.spawnX, y - mapDef.spawnY) < cfg.clearSpawn) return null;
    for (const fixed of mapDef.obstacles) {
      if (fixed.typeId === 'MO03' || fixed.typeId === 'MO04' || fixed.solid) {
        if (Math.hypot(fixed.x - x, fixed.y - y) < (fixed.r || 60) + cfg.radius + 90) return null;
      }
    }
    return { x, y, r: cfg.radius };
  }
  /** Whether a deterministic streamed solid would materialize on top of an entity placed at x/y. */
  function wouldOverlapStreamedDecor(x: number, y: number, entityR: number): boolean {
    const cfg = streamedDecorConfig();
    if (!cfg) return false;
    const reach = entityR + cfg.radius + cfg.margin;
    const x0 = Math.floor((x - reach) / cfg.cell), x1 = Math.floor((x + reach) / cfg.cell);
    const y0 = Math.floor((y - reach) / cfg.cell), y1 = Math.floor((y + reach) / cfg.cell);
    for (let gx = x0; gx <= x1; gx++) for (let gy = y0; gy <= y1; gy++) {
      const c = streamedDecorCandidate(gx, gy, cfg);
      if (c && Math.hypot(c.x - x, c.y - y) < c.r + entityR + cfg.margin) return true;
    }
    return false;
  }
  /** Camera-neighbourhood streaming of sparse solid theme scenery; non-lootable and never one-time objects. */
  function syncStreamedObstacles(): void {
    const cfg = streamedDecorConfig();
    if (!cfg) return;
    const { cell, radius, range, removeRange, margin } = cfg;
    for (let i = obstacles.length - 1; i >= 0; i--) {
      const o = obstacles[i];
      if (!o.streamed) continue;
      if (o.dead || Math.hypot(o.x - player.x, o.y - player.y) > removeRange) obstacles.splice(i, 1);
    }
    const minGx = Math.floor((player.x - range) / cell), maxGx = Math.floor((player.x + range) / cell);
    const minGy = Math.floor((player.y - range) / cell), maxGy = Math.floor((player.y + range) / cell);
    for (let gx = minGx; gx <= maxGx; gx++) for (let gy = minGy; gy <= maxGy; gy++) {
      const cx = (gx + 0.5) * cell, cy = (gy + 0.5) * cell;
      if (Math.hypot(cx - player.x, cy - player.y) > range) continue;
      const key = gx + ',' + gy;
      if (obstacles.some(o => !o.dead && o.cellKey === key)) continue;
      const c = streamedDecorCandidate(gx, gy, cfg);
      if (!c) continue;
      // Defer a theme solid while any live actor, chest or pickup occupies its footprint; the next
      // streaming pass retries it. Geometry thus never materializes invisibly onto active gameplay.
      const occupied = Math.hypot(c.x - player.x, c.y - player.y) < c.r + player.radius + margin
        || enemies.some(e => !e.dead && Math.hypot(c.x - e.x, c.y - e.y) < c.r + e.radius + margin)
        || chests.some(ch => !ch.opened && Math.hypot(c.x - ch.x, c.y - ch.y) < c.r + ch.radius + margin)
        || pickups.some(pk => !pk.dead && Math.hypot(c.x - pk.x, c.y - pk.y) < c.r + pk.radius + margin);
      if (occupied) continue;
      obstacles.push({
        id: uid++, typeId: 'obstacle', x: c.x, y: c.y, w: 0, h: 0, r: radius, hp: 0, maxHp: 0,
        active: true, solid: true, destructible: false, dead: false, cooldownUntil: 0, chargeT: 0,
        streamed: true, cellKey: key,
      });
    }
  }
  // Walkable regions and blocked regions are specified as x/y/w/h top-left rectangles in world
  // pixels. Membership is tested at the entity centre so adjacent union regions join without a
  // radius-sized crack; circular/rectangular solids still use full body-radius collision.
  function inWalkableArea(x: number, y: number): boolean {
    // Infinite worlds have continuous rendered ground: no region union, leg holes, or outer wall.
    if (infiniteWorld) return true;
    let inside = false;
    for (const r of walkRects) {
      if (x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h) { inside = true; break; }
    }
    if (!inside) return false;
    for (const r of blockedRects) {
      if (x > r.x && x < r.x + r.w && y > r.y && y < r.y + r.h) return false;
    }
    return true;
  }
  function insideWorld(x: number, y: number, margin = 0): boolean {
    return infiniteWorld || (x >= margin && y >= margin && x <= mapDef.width - margin && y <= mapDef.height - margin);
  }
  function clampWorldX(x: number, margin: number): number { return infiniteWorld ? x : clamp(x, margin, Math.max(margin, mapDef.width - margin)); }
  function clampWorldY(y: number, margin: number): number { return infiniteWorld ? y : clamp(y, margin, Math.max(margin, mapDef.height - margin)); }
  function isWalkable(x: number, y: number, r = 0): boolean {
    if (!insideWorld(x, y, r)) return false;
    if (!inWalkableArea(x, y)) return false;
    return !hitsSolid(x, y, r);
  }
  function moveEntity(ent: { x: number; y: number }, dx: number, dy: number, r: number): boolean {
    let blocked = false;
    const nx = clampWorldX(ent.x + dx, r);
    if (isWalkable(nx, ent.y, r)) ent.x = nx; else blocked = true;
    const ny = clampWorldY(ent.y + dy, r);
    if (isWalkable(ent.x, ny, r)) ent.y = ny; else blocked = true;
    return blocked;
  }
  function camera(): { x: number; y: number } {
    if (infiniteWorld) return { x: player.x, y: player.y };
    return { x: clamp(player.x, viewW / 2, Math.max(viewW / 2, mapDef.width - viewW / 2)), y: clamp(player.y, viewH / 2, Math.max(viewH / 2, mapDef.height - viewH / 2)) };
  }
  function findNearestEnemy(x: number, y: number, maxDist: number, exclude?: Set<number> | number[]): EnemyState | null {
    const ex = exclude instanceof Set ? exclude : new Set<number>(exclude ?? []);
    let best: EnemyState | null = null; let bd = maxDist * maxDist;
    for (const e of enemies) {
      if (e.dead || ex.has(e.id)) continue;
      const d2 = (e.x - x) * (e.x - x) + (e.y - y) * (e.y - y);
      if (d2 <= bd) { bd = d2; best = e; }
    }
    return best;
  }
  function aliveEnemyCount(): number { let n = 0; for (const e of enemies) if (!e.dead) n++; return n; }

  function damageObstacle(o: ObstacleState, raw: number, weaponId?: string): void {
    if (!o.destructible || o.dead) return;
    o.hp -= Math.max(1, Math.floor(raw));
    if (o.hp <= 0) { o.hp = 0; destroyObstacle(o, weaponId); }
  }
  function hitObstaclesCircle(x: number, y: number, r: number, raw: number, weaponId?: string): void {
    for (const o of obstacles) {
      if (o.dead || !o.destructible) continue;
      const bound = o.w > 0 || o.h > 0 ? Math.hypot(o.w / 2, o.h / 2) * 0.8 : o.r;
      if (Math.hypot(o.x - x, o.y - y) <= r + bound) damageObstacle(o, raw, weaponId);
    }
  }
  function hitCircle(x: number, y: number, r: number, raw: number, opts: HitOpts = {}): number {
    let hits = 0; let targets = 0;
    for (const e of enemies) {
      if (e.dead) continue;
      const rr = r + e.radius;
      if ((e.x - x) * (e.x - x) + (e.y - y) * (e.y - y) > rr * rr) continue;
      hitEnemy(e, raw, opts); hits++; targets++;
      if (opts.maxTargets && targets >= opts.maxTargets) break;
    }
    if (opts.hitsObstacles !== false) hitObstaclesCircle(x, y, r, raw, opts.weaponId);
    return hits;
  }
  function pointSegDistSq(px: number, py: number, x1: number, y1: number, x2: number, y2: number): number {
    const vx = x2 - x1, vy = y2 - y1;
    const l2 = vx * vx + vy * vy;
    let t = l2 > 0 ? ((px - x1) * vx + (py - y1) * vy) / l2 : 0;
    t = clamp(t, 0, 1);
    const qx = x1 + vx * t, qy = y1 + vy * t;
    return (px - qx) * (px - qx) + (py - qy) * (py - qy);
  }
  function hitLine(x1: number, y1: number, x2: number, y2: number, width: number, raw: number, opts: HitOpts = {}): EnemyState[] {
    const hit: EnemyState[] = []; const half = width / 2;
    for (const e of enemies) {
      if (e.dead) continue;
      const rr = half + e.radius;
      if (pointSegDistSq(e.x, e.y, x1, y1, x2, y2) <= rr * rr) { hitEnemy(e, raw, opts); hit.push(e); }
    }
    if (opts.hitsObstacles !== false) {
      for (const o of obstacles) {
        if (o.dead || !o.destructible) continue;
        const bound = o.w > 0 || o.h > 0 ? Math.hypot(o.w / 2, o.h / 2) * 0.8 : o.r;
        const rr = half + bound;
        if (pointSegDistSq(o.x, o.y, x1, y1, x2, y2) <= rr * rr) damageObstacle(o, raw, opts.weaponId);
      }
    }
    return hit;
  }
  function hitCone(x: number, y: number, dx: number, dy: number, range: number, halfAngle: number, raw: number, opts: HitOpts = {}): number {
    const [ux, uy] = norm2(dx, dy); if (ux === 0 && uy === 0) return 0;
    let n = 0;
    for (const e of enemies) {
      if (e.dead) continue;
      const ex = e.x - x, ey = e.y - y; const d = Math.hypot(ex, ey);
      if (d > range + e.radius) continue;
      if (d < 1e-6) { hitEnemy(e, raw, opts); n++; continue; }
      const cos = (ex * ux + ey * uy) / d;
      const ang = Math.acos(clamp(cos, -1, 1));
      if (ang <= halfAngle + Math.atan2(e.radius, Math.max(1, d))) { hitEnemy(e, raw, opts); n++; }
    }
    if (opts.hitsObstacles !== false) {
      for (const o of obstacles) {
        if (o.dead || !o.destructible) continue;
        const [ox, oy] = [o.x - x, o.y - y]; const d = Math.hypot(ox, oy);
        const bound = o.w > 0 || o.h > 0 ? Math.hypot(o.w / 2, o.h / 2) * 0.8 : o.r;
        if (d > range + bound) continue;
        if (d < 1e-6 || Math.acos(clamp((ox * ux + oy * uy) / d, -1, 1)) <= halfAngle + Math.atan2(bound, Math.max(1, d))) damageObstacle(o, raw, opts.weaponId);
      }
    }
    return n;
  }

  // ------------------------------------------------------------------ loot
  /** XP/gold are data-driven auto-attract pickups; the legacy built-ins act as fallback for hand-built content. */
  function autoAttracts(typeId: string): boolean {
    const def = content.items[typeId];
    if (def?.autoAttract !== undefined) return def.autoAttract === true;
    return typeId === 'ITEM01' || typeId === 'ITEM02';
  }
  /** Chest containers (ITEM06/CHEST01/CHEST02) never auto-trigger: the player must contact them. */
  function isChestContainer(typeId: string): boolean {
    const def = content.items[typeId];
    if (def?.kind !== undefined) return def.kind === 'chest_container';
    return typeId === 'ITEM06';
  }
  function addPickup(typeId: string, x: number, y: number, value: number): PickupState | null {
    let target: PickupState | null = null;
    for (const p of pickups) {
      if (p.dead || p.typeId !== typeId) continue;
      if (!target) target = p;
      const d2 = (p.x - x) * (p.x - x) + (p.y - y) * (p.y - y);
      const td2 = (target.x - x) * (target.x - x) + (target.y - y) * (target.y - y);
      if (d2 < td2) target = p;
    }
    if (pickups.length >= 300) {
      // Merge: never exceed the pickup cap. Prefer same type (xp and gold merge), never chests.
      if (target) {
        const R = player.stats.pickupRadius;
        const targetInRange = Math.hypot(target.x - player.x, target.y - player.y) <= R;
        const newDropInRange = Math.hypot(x - player.x, y - player.y) <= R;
        target.value += value;
        // A new drop that lands inside the radius must still fly in even if its merge target was outside.
        if (autoAttracts(typeId)) {
          if (targetInRange || newDropInRange) target.attracted = true;
        } else if (!isChestContainer(typeId) && (targetInRange || newDropInRange)) {
          // Preserve the one-shot trigger when a capped consumable drop lands inside the radius.
          target.pendingTrigger = true;
        }
        return target;
      }
      return null;
    }
    const def = content.items[typeId];
    const pk: PickupState = { id: uid++, typeId, x: clampWorldX(x, 10), y: clampWorldY(y, 10), radius: def?.radius ?? 8, value, age: 0, attracted: false, pendingTrigger: false, dead: false };
    pickups.push(pk);
    return pk;
  }
  function dropXp(x: number, y: number, baseValue: number): void {
    addPickup('ITEM01', x + rng.range(-10, 10), y + rng.range(-10, 10), baseValue);
  }
  function dropGold(x: number, y: number, baseAmount: number): void {
    if (baseAmount <= 0) return;
    addPickup('ITEM02', x + rng.range(-10, 10), y + rng.range(-10, 10), baseAmount);
  }
  function dropLoot(kind: 'ITEM03' | 'ITEM04' | 'ITEM05', x: number, y: number): void {
    addPickup(kind, x + rng.range(-14, 14), y + rng.range(-14, 14), 0);
  }
  function spawnChest(kind: 'CHEST01' | 'CHEST02', x: number, y: number): ChestState {
    let cx = clampWorldX(x, 40), cy = clampWorldY(y, 40);
    if (!isWalkable(cx, cy, 12)) {
      // Deterministic ring search (8 directions × several distances) from the requested point.
      // If even that fails on a malformed map, keep the clamped point rather than dropping the chest.
      let found = false;
      for (const dist of [46, 92, 150, 220, 320]) {
        for (let k = 0; k < 8 && !found; k++) {
          const a = (k * Math.PI) / 4;
          const tx = clampWorldX(cx + Math.cos(a) * dist, 40);
          const ty = clampWorldY(cy + Math.sin(a) * dist, 40);
          if (isWalkable(tx, ty, 12)) { cx = tx; cy = ty; found = true; }
        }
        if (found) break;
      }
    }
    const id = uid++;
    const ch: ChestState = { id, chestId: 'CH-' + id, kind, x: cx, y: cy, radius: content.chestRadius, opened: false };
    chests.push(ch);
    return ch;
  }
  function healPlayer(amount: number): void {
    if (status === 'victory' || status === 'failed') return;
    const before = player.hp;
    player.hp = Math.min(player.maxHp, player.hp + amount);
    const delta = player.hp - before;
    if (delta > 0.01) emit('heal', player.x, player.y, { amount: Math.round(delta) });
  }

  // ------------------------------------------------------------------ enemy death & obstacle destruction
  function splitChildId(parentType: string): string | null {
    for (const k of Object.keys(content.enemies)) if (k.startsWith(parentType + '_')) return k;
    return null;
  }
  function killEnemy(e: EnemyState, weaponId?: string): void {
    if (e.dead) return;
    e.dead = true; e.hp = 0; player.kills++;
    const cat = e.category;
    emit(cat === 'boss' ? 'boss-death' : cat === 'elite' ? 'elite-death' : 'enemy-death', e.x, e.y,
      { amount: e.xp, key: e.typeId, ...(cat !== 'normal' ? { heavy: true } : {}) });
    dropXp(e.x, e.y, e.xp);
    if (cat !== 'normal' || rng.chance(Math.min(0.5, e.goldChance))) dropGold(e.x, e.y, Math.max(1, e.goldAmount));
    if (cat === 'elite') spawnChest('CHEST01', e.x, e.y);
    if (e.enhanced) spawnChest('CHEST01', e.x + 44, e.y + 20);
    if (cat === 'boss') spawnChest('CHEST02', e.x, e.y);
    if (e.def.behavior === 'splitter' && !e.splitChild) {
      const cid = splitChildId(e.typeId);
      if (cid) for (let i = 0; i < 2; i++) spawnEnemy(cid, e.x + (i === 0 ? -16 : 16), e.y + (i === 0 ? -8 : 8), { splitChild: true });
    }
    if (e.def.behavior === 'zone-setter') spawnEnemyZone(e.x, e.y, 90, 3, e.damage * 0.5);
  }
  function destroyObstacle(o: ObstacleState, _weaponId?: string): void {
    if (o.dead) return;
    o.dead = true; o.active = false;
    emit('explosion', o.x, o.y, { radius: o.typeId === 'MO02' ? 120 : 30, key: o.typeId });
    if (o.typeId === 'MO01') {
      dropXp(o.x, o.y, 3 * stage.modifiers.xp * (1 + curseDelta));
      dropGold(o.x, o.y, Math.max(1, Math.floor(rng.int(1, 3) * stage.modifiers.gold * (1 + curseDelta))));
      const luck = player.stats.luckPct / 100;
      if (rng.chance(Math.min(0.5, 0.05 * luck))) dropLoot('ITEM03', o.x, o.y);
      if (rng.chance(Math.min(0.5, 0.01 * luck))) dropLoot('ITEM04', o.x, o.y);
      if (time >= nextItem05DropAt && rng.chance(Math.min(0.5, 0.005 * luck))) { nextItem05DropAt = time + 90; dropLoot('ITEM05', o.x, o.y); }
    } else if (o.typeId === 'MO02') {
      dropXp(o.x, o.y, 5 * stage.modifiers.xp * (1 + curseDelta));
      if (rng.chance(0.1)) dropGold(o.x, o.y, 2);
      hitCircle(o.x, o.y, 120, 30, { weaponId: 'MO02', knock: 120, heavy: true });
    }
  }

  // ------------------------------------------------------------------ enemy spawn
  function spawnPoint(minDistFromPlayer = 0): { x: number; y: number } {
    const cam = camera();
    const halfW = viewW / 2, halfH = viewH / 2;
    const limitX = halfW * 1.25, limitY = halfH * 1.25;
    // 02 §8 / 06 §1.3: regular spawn points live inside the 1.25× viewport rectangle
    // but outside the current viewport, away from solids/MO03 plates and never within
    // minDistFromPlayer. 12 px margin accounts for the enemy's visible silhouette.
    const margin = 12;
    const valid = (x: number, y: number): boolean => {
      if (!insideWorld(x, y, 24)) return false;
      const dx = Math.abs(x - cam.x), dy = Math.abs(y - cam.y);
      if (dx > limitX || dy > limitY) return false;
      if (dx <= halfW + margin && dy <= halfH + margin) return false;
      if (hitsSolid(x, y, 18)) return false;
      if (!isWalkable(x, y, 18)) return false;
      if (wouldOverlapStreamedDecor(x, y, 80)) return false;
      for (const o of obstacles) if (!o.dead && o.typeId === 'MO03' && Math.hypot(x - o.x, y - o.y) < o.r + 18) return false;
      if (Math.hypot(x - player.x, y - player.y) < minDistFromPlayer) return false;
      return true;
    };
    let last = { x: clampWorldX(cam.x + viewW * 0.6, 20), y: cam.y };
    for (let i = 0; i < 80; i++) {
      const x = cam.x + rng.range(-limitX, limitX), y = cam.y + rng.range(-limitY, limitY);
      if (valid(x, y)) return { x, y };
      last = { x, y };
    }
    // Deterministic grid fallback: only used if all random samples are blocked (e.g. tiny/crowded maps).
    const candidates: { x: number; y: number; d: number }[] = [];
    const step = 32;
    for (let yy = cam.y - limitY; yy <= cam.y + limitY; yy += step) {
      for (let xx = cam.x - limitX; xx <= cam.x + limitX; xx += step) {
        if (valid(xx, yy)) candidates.push({ x: xx, y: yy, d: Math.hypot(xx - player.x, yy - player.y) });
      }
    }
    if (candidates.length > 0) { candidates.sort((a, b) => b.d - a.d); return { x: candidates[0].x, y: candidates[0].y }; }
    // Fully enclosed viewport on a malformed map: surface the best sampled point rather than crashing.
    return last;
  }
  function initAI(e: EnemyState): void {
    const b = e.def.behavior;
    e.mode = 'walk'; e.modeUntil = 0; e.aiT = time + 1.5; e.ai2T = time + 4; e.ai3T = time + 5; e.ai4T = time + 8;
    switch (b) {
      case 'charge': e.aiT = time + 1.2 + rng.range(0, 1.5); break;
      case 'ranged': e.aiT = time + 1.5; break;
      case 'zone-setter': e.aiT = time + 2.5 + rng.range(0, 1.5); break;
      case 'buffer': e.aiT = time + 2; break;
      case 'trail': e.aiT = time + 1.2; break;
      case 'teleport': e.aiT = time + 2.5 + rng.range(0, 1); break;
      case 'elite-aoe': e.aiT = time + 2.5; e.ai2T = time + 5; break;
      case 'elite-charge': e.aiT = time + 2.5 + rng.range(0, 1); break;
      case 'elite-ring': e.aiT = time + 2; e.ai2T = time + 4.5; break;
      case 'boss-b01': e.aiT = time + 2; e.ai2T = time + 5; break;
      case 'boss-b02': e.aiT = time + 3; e.ai2T = time + 4; e.ai3T = time + 2; break;
      case 'boss-b03': e.aiT = time + 2; e.ai2T = time + 4; e.ai3T = time + 5; e.ai4T = time + 10; break;
      default: break;
    }
  }
  function spawnEnemy(typeId: string, x: number, y: number, opts: { enhanced?: boolean; hp?: number; damage?: number; speed?: number; splitChild?: boolean; priority?: boolean } = {}): EnemyState | null {
    const def = content.enemies[typeId]; if (!def) return null;
    if (aliveEnemyCount() >= 220) {
      if (!opts.priority) return null;
      // Authoritative timeline events (4:00 elite/chest beat, scripted waves, boss) must not be
      // silently dropped at the hard cap: evict the oldest normal enemy without rewards to make room.
      let victim: EnemyState | null = null;
      for (const o of enemies) if (!o.dead && o.category === 'normal' && (!victim || o.id < victim.id)) victim = o;
      if (!victim) return null;
      victim.dead = true;
    }
    const enhanced = !!opts.enhanced;
    const isBoss = def.category === 'boss';
    const m = time / 60;
    let hpMul = isBoss ? 1 : 1 + 0.05 * m + 0.02 * m * m;
    let dmgMul = isBoss ? 1 : 1 + 0.035 * m;
    let spdMul = isBoss ? 1 : Math.min(1.25, 1 + 0.008 * m);
    if (mode === 'endless') {
      const es = endlessState();
      hpMul *= es.strengthHp;
      dmgMul *= es.strengthDamage;
      spdMul *= Math.min(ENDLESS_RULES.speedCap, 1 + ENDLESS_RULES.speedStep * es.cycle);
    }
    const hp = Math.max(1, Math.round(def.hp * hpMul * stage.modifiers.hp * (1 + curseDelta) * (enhanced ? 1.3 : 1)));
    const damage = def.damage * dmgMul * stage.modifiers.damage * (enhanced ? 1.2 : 1);
    const speed = def.speed * spdMul * stage.modifiers.speed * (isBoss ? (1 + curseDelta) : (1 + curseDelta / 2));
    const e: EnemyState = {
      id: uid++, typeId, def, category: def.category, x: clampWorldX(x, 12), y: clampWorldY(y, 12), radius: def.radius,
      hp: opts.hp ?? hp, maxHp: opts.hp ?? hp, damage: opts.damage ?? damage, armor: def.armor, speed: opts.speed ?? speed,
      xp: def.xp * stage.modifiers.xp * (1 + curseDelta),
      goldChance: Math.min(0.5, def.goldChance * player.stats.luckPct / 100),
      goldAmount: Math.max(1, Math.floor(def.goldAmount * stage.modifiers.gold * (1 + curseDelta))),
      facingX: 1, facingY: 0, hitFlash: 0, enhanced, age: 0, dead: false,
      mode: 'walk', modeUntil: 0, aiT: 0, ai2T: 0, ai3T: 0, ai4T: 0, farT: 0,
      hasteUntil: 0, slowUntil: 0, slowPct: 0, stunUntil: 0, vulnUntil: 0, auraUntil: 0, auraBonus: 0,
      chargeX: 0, chargeY: 0, splitChild: !!opts.splitChild,
    };
    initAI(e);
    enemies.push(e);
    return e;
  }
  function spawnEnemyZone(x: number, y: number, radius: number, ttl: number, dmg: number): void {
    addZone({ kind: 'enemy-zone', owner: 'enemy', x, y, radius, ttl, tickEvery: 0.5, tickT: 0, damage: dmg });
  }
  function enemyBullet(e: EnemyState, angle: number, speed: number, radius = 8): void {
    let count = 0; for (const p of projectiles) if (!p.dead && p.owner === 'enemy') count++;
    if (count >= 120) {
      const idx = projectiles.findIndex(p => !p.dead && p.owner === 'enemy');
      if (idx >= 0) projectiles[idx].dead = true;
    }
    projectiles.push({
      id: uid++, owner: 'enemy', kind: 'enemy-bullet', x: e.x, y: e.y, vx: Math.cos(angle) * speed, vy: Math.sin(angle) * speed,
      radius, angle, age: 0, life: 5, damage: e.damage, pierceLeft: 0, hitIds: [], sourceId: e.typeId, data: {}, dead: false,
    });
  }

  // ------------------------------------------------------------------ chest
  function chestEvolutionEligible(def: WeaponDef): boolean {
    if (!def.evolvesTo || def.evolved) return false;
    const req = def.evolveWith ?? [];
    if (req.length === 0) return false;
    return req.some(id => passiveLevel(id) >= 4);
  }
  function autoUpgradeOne(): { itemId: string; title: string; level: number } | null {
    const pool = baseCandidatePool().filter(c => c.kind !== 'training');
    const pick = rng.weighted(pool.map(c => ({ value: c.itemId + '|' + c.kind, weight: c.weight })));
    if (!pick) return null;
    const [itemId, kind] = pick.split('|');
    if (kind === 'weapon') {
      const ex = player.weapons.find(w => w.id === itemId);
      if (ex) ex.level = Math.min(ex.def.maxLevel || 6, ex.level + 1); else grantWeapon(itemId, 1);
      const def = content.weapons[itemId];
      emit('stage-event', player.x, player.y, { key: 'auto-upgrade:' + itemId });
      return { itemId, title: def?.name ?? '', level: player.weapons.find(w => w.id === itemId)?.level ?? 1 };
    }
    const ex = player.passives.find(p => p.id === itemId);
    if (ex) ex.level = Math.min(content.passives[itemId]?.maxLevel ?? 4, ex.level + 1); else grantPassive(itemId, 1);
    rebuildStats();
    emit('stage-event', player.x, player.y, { key: 'auto-upgrade:' + itemId });
    return { itemId, title: content.passives[itemId]?.name ?? '', level: player.passives.find(p => p.id === itemId)?.level ?? 1 };
  }
  function evolveWeapon(w: WeaponState): WeaponDef | null {
    const nd = w.def.evolvesTo ? content.weapons[w.def.evolvesTo] : undefined;
    if (!nd) return null;
    const idx = player.weapons.indexOf(w);
    const oldId = w.id;
    if (idx >= 0) player.weapons[idx] = { id: nd.id, level: 1, cooldown: 0, def: nd };
    for (const p of projectiles) if (!p.dead && p.owner === 'player' && p.sourceId === oldId) p.dead = true;
    for (const z of zones) if (!z.dead && z.owner === 'player' && (z.data.weaponId === oldId || z.kind === 'orbit' || z.kind === 'orbit-bomb')) {
      if (z.data.weaponId === oldId) z.dead = true;
    }
    rebuildStats();
    emit('evolve', player.x, player.y, { key: nd.id, amount: 1 });
    return nd;
  }
  function computeChestResult(kind: 'CHEST01' | 'CHEST02', chestId: string): ChestResultView {
    const res: ChestResultView = { chestId, kind, evolutions: [], upgrades: [], goldConversions: 0, extraText: [] };
    if (kind === 'CHEST02') {
      const eligible = player.weapons.filter(w => !w.def.evolved && w.level >= 6 && chestEvolutionEligible(w.def));
      for (const w of [...eligible]) {
        const from = w.id; const nd = evolveWeapon(w);
        if (nd) res.evolutions.push({ from, to: nd.id, title: nd.name });
      }
      if (res.evolutions.length === 0) {
        for (let i = 0; i < 2; i++) {
          const u = autoUpgradeOne();
          if (u) res.upgrades.push(u); else { player.gold += 60; res.goldConversions += 60; }
        }
        res.extraText.push('无可进化武器：转为 2 次自动升级');
      } else {
        res.extraText.push('已进化所有满足条件的武器');
      }
    } else {
      let pulls = 1;
      const luck = player.stats.luckPct;
      if (luck >= 150) { if (rng.chance(0.5)) pulls++; }
      else if (luck >= 125) { if (rng.chance(0.25)) pulls++; }
      for (let i = 0; i < pulls; i++) {
        const u = autoUpgradeOne();
        if (u) res.upgrades.push(u); else { player.gold += 60; res.goldConversions += 60; }
      }
      if (res.goldConversions > 0) res.extraText.push('无可升级项：每次转为 60 金币');
    }
    return res;
  }
  function openChest(ch: ChestState): void {
    if (ch.opened) return;
    ch.opened = true;
    const idx = chests.indexOf(ch);
    if (idx >= 0) chests.splice(idx, 1);
    status = 'chest';
    cards = [];
    chestResult = computeChestResult(ch.kind, ch.chestId);
    emit('chest', ch.x, ch.y, { key: ch.kind, amount: chestResult.upgrades.length + chestResult.evolutions.length });
  }
  function confirmChest(): void {
    if (status !== 'chest') return;
    chestResult = null;
    if (pendingUpgrades > 0) openUpgrade(); else { status = 'running'; cards = []; }
    if (mode === 'stage' && time >= stage.duration - 1e-9) finishRun('victory');
  }

  // ------------------------------------------------------------------ pickup collection
  function collectPickup(pk: PickupState): void {
    if (pk.dead) return;
    pk.dead = true;
    emit('pickup', pk.x, pk.y, { key: pk.typeId, amount: pk.value });
    const cfg = (content.items[pk.typeId] ?? {}) as ItemDefExt;
    const positive = (v: number | undefined, fallback: number): number => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : fallback);
    const nonNegative = (v: number | undefined, fallback: number): number => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : fallback);
    if (pk.typeId === 'ITEM01') { gainXp(pk.value); return; }
    if (pk.typeId === 'ITEM02') { player.gold += Math.floor(pk.value * (player.stats.greedPct / 100)); return; }
    if (pk.typeId === 'ITEM03') { healPlayer(positive(cfg.healAmount, 25)); return; }
    if (pk.typeId === 'ITEM04') {
      let xpSum = 0, goldSum = 0;
      for (const q of pickups) {
        if (q.dead || q.id === pk.id) continue;
        if (q.typeId === 'ITEM01') { q.dead = true; xpSum += q.value; emit('pickup', q.x, q.y, { key: q.typeId, amount: q.value }); }
        else if (q.typeId === 'ITEM02') { q.dead = true; goldSum += q.value; emit('pickup', q.x, q.y, { key: q.typeId, amount: q.value }); }
      }
      if (goldSum > 0) player.gold += Math.floor(goldSum * (player.stats.greedPct / 100));
      if (xpSum > 0) gainXp(xpSum);
      return;
    }
    if (pk.typeId === 'ITEM05') {
      if (time >= nextItem05Use) {
        nextItem05Use = time + positive(cfg.nukeCooldown, 90);
        const cam = camera();
        for (const e of [...enemies]) {
          if (e.dead) continue;
          if (Math.abs(e.x - cam.x) <= viewW / 2 + e.radius && Math.abs(e.y - cam.y) <= viewH / 2 + e.radius) hitEnemy(e, positive(cfg.nukeDamage, 100), { weaponId: 'ITEM05', heavy: true });
        }
        for (const p of projectiles) if (!p.dead && p.owner === 'enemy') p.dead = true;
        emit('explosion', player.x, player.y, { radius: viewW * 0.9, key: 'ITEM05' });
      } else healPlayer(nonNegative(cfg.nukeCooldownHeal, 10));
      return;
    }
    if (pk.typeId === 'ITEM06') {
      // Generic chest pickup: pauses immediately and resolves as CHEST01, or CHEST02 when
      // spawned with value >= 2 (boss/evolution chest drop). Chests do not linger or magnetize.
      const chest = spawnChest(pk.value >= 2 ? 'CHEST02' : 'CHEST01', pk.x, pk.y);
      openChest(chest);
      return;
    }
  }

    // ------------------------------------------------------------------ projectile / zone factories
  function addProjectile(init: {
    owner: 'player' | 'enemy'; kind: string; x: number; y: number; vx: number; vy: number; damage: number; life: number;
    radius?: number; angle?: number; pierceLeft?: number; sourceId?: string; data?: Record<string, any>;
  }): Proj {
    for (let i = projectiles.length - 1; i >= 0; i--) if (projectiles[i].dead) projectiles.splice(i, 1);
    let live = 0;
    for (const q of projectiles) if (!q.dead && q.owner === init.owner) live++;
    if (init.owner === 'player' && live >= 300) {
      let worst = -1, score = -1;
      for (let i = 0; i < projectiles.length; i++) {
        const q = projectiles[i]; if (q.owner !== 'player') continue;
        const s = Math.hypot(q.x - player.x, q.y - player.y) + q.age * 30;
        if (s > score) { score = s; worst = i; }
      }
      if (worst >= 0) projectiles.splice(worst, 1);
    } else if (init.owner === 'enemy' && live >= 120) {
      const idx = projectiles.findIndex(q => q.owner === 'enemy');
      if (idx >= 0) projectiles.splice(idx, 1);
    }
    const p: Proj = {
      id: uid++, owner: init.owner, kind: init.kind, x: init.x, y: init.y, vx: init.vx, vy: init.vy,
      radius: init.radius ?? 6, angle: init.angle ?? Math.atan2(init.vy, init.vx), age: 0, life: init.life,
      damage: init.damage, pierceLeft: init.pierceLeft ?? 0, hitIds: [], sourceId: init.sourceId ?? '', data: init.data ?? {}, dead: false,
    };
    projectiles.push(p);
    return p;
  }

  function addZone(init: {
    kind: string; owner: 'player' | 'enemy'; x: number; y: number; radius?: number; angle?: number; length?: number; width?: number;
    ttl: number; tickEvery?: number; tickT?: number; damage?: number; data?: Record<string, any>;
  }): ZoneState {
    for (let i = zones.length - 1; i >= 0; i--) if (zones[i].dead) zones.splice(i, 1);
    if (init.kind === 'beam') {
      let beams = 0, oldestBeam = -1;
      for (let i = 0; i < zones.length; i++) if (zones[i].kind === 'beam') { beams++; if (oldestBeam < 0) oldestBeam = i; }
      if (beams >= 4 && oldestBeam >= 0) zones.splice(oldestBeam, 1);
    }
    while (zones.length >= 40) {
      let idx = -1;
      // Arc zones are instantaneous hit snapshots with no ticking damage. Recycle them first so
      // the extra L6 weak-sweep snapshot never crowds out a persistent damage zone.
      for (let i = 0; i < zones.length; i++) if (zones[i].kind === 'arc') { idx = i; break; }
      if (idx < 0) for (let i = 0; i < zones.length; i++) if (zones[i].kind !== 'beam') { idx = i; break; }
      if (idx < 0) idx = 0;
      zones.splice(idx, 1);
    }
    const z: ZoneState = {
      id: uid++, kind: init.kind, owner: init.owner, x: init.x, y: init.y, radius: init.radius ?? 0, angle: init.angle ?? 0,
      length: init.length ?? 0, width: init.width ?? 0, age: 0, ttl: init.ttl, tickEvery: init.tickEvery ?? 0,
      tickT: init.tickT ?? 0, damage: init.damage ?? 0, data: init.data ?? {}, dead: false,
    };
    zones.push(z);
    return z;
  }

  function weaponCount(w: WeaponState): number {
    const def = w.def, lvl = w.level;
    let n = def.count;
    if (!def.evolved) {
      switch (def.pattern) {
        case 'straight': n = [1, 2, 2, 2, 2, 3][lvl - 1]; break;
        case 'orbit': n = [2, 3, 3, 3, 3, 4][lvl - 1]; break;
        case 'boomerang': n = [1, 1, 1, 1, 1, 2][lvl - 1]; break;
        case 'zone': n = [2, 3, 3, 3, 3, 3][lvl - 1]; break;
        case 'orbit-bomb': n = [1, 2, 2, 2, 2, 3][lvl - 1]; break;
        case 'bomb': n = [1, 1, 1, 2, 2, 2][lvl - 1]; break;
        case 'ricochet': n = [1, 1, 1, 1, 1, 3][lvl - 1]; break;
        case 'burst': n = [3, 4, 4, 4, 4, 4][lvl - 1]; break;
        case 'fan': n = [5, 7, 7, 7, 7, 10][lvl - 1]; break;
        case 'missile': n = [3, 4, 4, 4, 4, 4][lvl - 1]; break;
        case 'arc': case 'aura': case 'ray': case 'beam': case 'bounce-bomb': case 'hook': n = 1; break;
        case 'turret': n = 1; break;
        default: break;
      }
    }
    if (def.amountScaling) n += player.stats.amount;
    return Math.max(1, Math.floor(n));
  }

  function playerShot(kind: string, angle: number, speed: number, damage: number, life: number, radius: number, sourceId: string, data: Record<string, any>, pierce = 0): Proj {
    return addProjectile({
      owner: 'player', kind, x: player.x, y: player.y, vx: Math.cos(angle) * speed, vy: Math.sin(angle) * speed,
      damage, life, radius, angle, pierceLeft: pierce, sourceId, data,
    });
  }

  function explodeBombAt(x: number, y: number, radius: number, raw: number, fire?: { ttl: number; damage: number; radius: number }): void {
    emit('explosion', x, y, { radius, key: 'bomb' });
    hitCircle(x, y, radius, raw, { weaponId: 'bomb', heavy: true });
    if (fire && fire.ttl > 0) {
      addZone({ kind: 'fire', owner: 'player', x, y, radius: fire.radius, ttl: fire.ttl, tickEvery: 0.5, tickT: 0, damage: fire.damage });
    }
  }

  function scheduleBounceBomb(w: WeaponState, raw: number, radius: number, decay: number, bouncesLeft: number, targetId: number | null, x: number, y: number, exploded: Set<number>, evolved: boolean): void {
    let tx = x, ty = y;
    const tgt = targetId !== null ? enemies.find(e => !e.dead && e.id === targetId) : null;
    if (tgt) { tx = tgt.x; ty = tgt.y; }
    emit('explosion', tx, ty, { radius, key: w.id, heavy: true });
    const hitIds: number[] = [];
    for (const e of enemies) {
      if (e.dead || exploded.has(e.id)) continue;
      const rr = radius + e.radius;
      if ((e.x - tx) * (e.x - tx) + (e.y - ty) * (e.y - ty) <= rr * rr) hitIds.push(e.id);
    }
    for (const id of hitIds) {
      const e = enemies.find(q => q.id === id);
      if (e && !e.dead) { hitEnemy(e, raw, { weaponId: w.id, heavy: true }); exploded.add(id); }
    }
    hitObstaclesCircle(tx, ty, radius, raw, w.id);
    if (evolved) {
      schedule(time + 0.4, () => {
        emit('explosion', tx, ty, { radius: radius * 0.7, key: w.id });
        hitCircle(tx, ty, radius * 0.7, raw * 0.5, { weaponId: w.id });
      });
    }
    if (bouncesLeft > 0) {
      const next = findNearestEnemy(tx, ty, effReachDistance(w.def.speed), exploded);
      if (next) {
        const dx = next.x - tx, dy = next.y - ty; const d = Math.hypot(dx, dy) || 1;
        const nx = tx + (dx / d) * Math.min(d, 26), ny = ty + (dy / d) * Math.min(d, 26);
        schedule(time + 0.18, () => scheduleBounceBomb(w, raw * decay, radius, decay, bouncesLeft - 1, next.id, nx, ny, exploded, evolved));
      }
    }
  }

  function scheduleRay(w: WeaponState, raw: number, aimAngle: number, charge: number): void {
    const def = w.def; const lvl = w.level;
    const reach = effAttackReach();
    const len = def.radius * effArea(def) * reach;
    const width = def.evolved ? 32 : (lvl >= 4 ? 36 : 24);
    const refractRatio = def.evolved ? 0.7 : 0.4;
    const refractLenFactor = def.evolved ? 1 : 0.346;
    const rays = weaponCount(w);
    for (let i = 0; i < rays; i++) {
      const a = aimAngle + (i - (rays - 1) / 2) * 0.14;
      addZone({ kind: 'ray-charge', owner: 'player', x: player.x, y: player.y, angle: a, length: len, width, ttl: charge, data: { weaponId: w.id } });
    }
    schedule(time + charge, () => {
      if (status !== 'running') return;
      for (let i = 0; i < rays; i++) {
        const a = aimAngle + (i - (rays - 1) / 2) * 0.14;
        const x1 = player.x, y1 = player.y; const x2 = x1 + Math.cos(a) * len, y2 = y1 + Math.sin(a) * len;
        addZone({ kind: 'ray', owner: 'player', x: x1, y: y1, angle: a, length: len, width, ttl: 0.14, data: { weaponId: w.id } });
        const hits = hitLine(x1, y1, x2, y2, width, raw, { weaponId: w.id });
        if (i === 0 && (def.evolved || lvl >= 6)) {
          let first: EnemyState | null = null; let bd = 1e9;
          for (const e of hits) if (!e.dead) { const dd = (e.x - x1) ** 2 + (e.y - y1) ** 2; if (dd < bd) { bd = dd; first = e; } }
          if (!first) first = hits[0] ?? null;
          if (first) {
            const ox = first.x, oy = first.y;
            const rl = def.evolved ? 420 * reach : len * 0.8;
            for (const sgn of [-1, 1]) {
              const ra = a + sgn * Math.PI / 4;
              addZone({ kind: 'ray', owner: 'player', x: ox, y: oy, angle: ra, length: rl, width: Math.max(10, width * 0.6), ttl: 0.14, data: { weaponId: w.id, refract: true } });
              hitLine(ox, oy, ox + Math.cos(ra) * rl, oy + Math.sin(ra) * rl, Math.max(10, width * 0.6), raw * refractRatio, { weaponId: w.id });
            }
          }
        }
      }
    });
  }

  function spawnMissile(w: WeaponState, raw: number, angle: number, targetId: number | null, heavy: boolean, radiusMul: number): void {
    const def = w.def;
    const a = angle;
    addProjectile({
      owner: 'player', kind: 'missile', x: player.x + Math.cos(a) * 16, y: player.y + Math.sin(a) * 16,
      vx: Math.cos(a) * def.speed * effProj(def), vy: Math.sin(a) * def.speed * effProj(def), damage: raw * (heavy ? 1.5 : 1),
      life: def.duration * effDur() * effAttackReach(), radius: 10, angle: a, sourceId: w.id,
      data: { homing: true, targetId, homingSpeed: def.speed * effProj(def), missile: true, radius: def.radius * effArea(def) * effAttackReach() * radiusMul * (heavy ? 1.3 : 1), second: !!def.evolved },
    });
  }

  // ------------------------------------------------------------------ weapon firing: every pattern has a distinct effect pipeline
  function fireWeapon(w: WeaponState): void {
    const def = w.def, lvl = w.level;
    const raw = weaponRawDamage(w);
    const reach = effAttackReach();
    // Every player weapon's reach/effect geometry receives player-level attack range on top of its
    // existing AREA scaling; projectile travel uses reach * life while speed/cooldown stay independent.
    const area = effArea(def) * reach;
    const pm = effProj(def);
    const dur = effDur();
    const [fx, fy] = norm2(player.facingX, player.facingY);
    const fAng = Math.atan2(fy || 0.0001, fx || 0.0001);
    const tgt = findNearestEnemy(player.x, player.y, effReachDistance(1800));
    const aimAng = tgt ? Math.atan2(tgt.y - player.y, tgt.x - player.x) : fAng;
    emit('weapon-fire', player.x, player.y, { key: w.id, amount: lvl });
    const cnt = weaponCount(w);
    switch (def.pattern) {
      case 'arc': {
        if (def.evolved) {
          hitCircle(player.x, player.y, def.radius * area, raw, { weaponId: w.id });
          addZone({ kind: 'arc', owner: 'player', x: player.x, y: player.y, radius: def.radius * area, angle: 0, ttl: 0.22, data: { weaponId: w.id, full: true, shape: 'circle', halfAngle: Math.PI, fullCircle: true, instant: true } });
        } else {
          const range = def.radius * area * (lvl >= 4 ? 170 / 140 : 1);
          const half = (lvl >= 2 ? 110 : 90) * Math.PI / 360;
          const weakHalf = 30 * Math.PI / 180;
          hitCone(player.x, player.y, fx, fy, range, half, raw, { weaponId: w.id });
          if (lvl >= 6) hitCone(player.x, player.y, -fx, -fy, range, weakHalf, raw * 0.6, { weaponId: w.id });
          addZone({ kind: 'arc', owner: 'player', x: player.x, y: player.y, radius: range, angle: fAng, ttl: 0.22, data: { weaponId: w.id, half, shape: 'cone', halfAngle: half, fullCircle: false, instant: true } });
          if (lvl >= 6) addZone({ kind: 'arc', owner: 'player', x: player.x, y: player.y, radius: range, angle: fAng + Math.PI, ttl: 0.22, data: { weaponId: w.id, weakSweep: true, half: weakHalf, shape: 'cone', halfAngle: weakHalf, fullCircle: false, instant: true } });
        }
        break;
      }
      case 'straight': {
        const spread = def.evolved ? 30 * Math.PI / 180 : (lvl >= 6 ? 30 * Math.PI / 180 : 6 * Math.PI / 180);
        const pierce = def.pierce + (!def.evolved && lvl >= 4 ? 1 : 0);
        for (let i = 0; i < cnt; i++) {
          const a = fAng + ((cnt === 1 ? 0 : i / (cnt - 1) - 0.5) * spread);
          playerShot(def.evolved ? 'straight-evo' : 'straight', a, def.speed * pm, raw, def.duration * dur * reach, 6, w.id,
            { homing: false, bounceOnPierce: def.evolved }, pierce);
        }
        break;
      }
      case 'orbit': {
        const orbitRadius = def.radius * area * (!def.evolved && lvl >= 4 ? 1.2 : 1);
        const speedMul = !def.evolved && lvl >= 6 ? 1.15 : 1;
        const angular = (def.speed * speedMul * pm) / orbitRadius;
        const ttl = def.duration * dur;
        for (let i = 0; i < cnt; i++) {
          const a = (Math.PI * 2 * i) / cnt;
          addZone({
            kind: 'orbit', owner: 'player', x: player.x + Math.cos(a) * orbitRadius, y: player.y + Math.sin(a) * orbitRadius,
            radius: 16 * area, ttl, tickEvery: 0.5, damage: raw,
            data: { weaponId: w.id, angle: a, angularSpeed: angular, orbitRadius, unitR: 16 * area, stun: def.evolved ? 0.25 : 0 },
          });
        }
        break;
      }
      case 'boomerang': {
        const outDur = def.duration * dur * reach * 0.45;
        for (let i = 0; i < cnt; i++) {
          let a = fAng;
          if (def.evolved) a = aimAng + (i - (cnt - 1) / 2) * 0.18;
          else if (i === 1) a = fAng + Math.PI;
          else if (i > 1) a = fAng + (i - 1) * 0.22;
          const p = playerShot('boomerang', a, def.speed * pm, raw, def.duration * dur * reach, 10, w.id, {
            boomerang: true, outDur, returnSpeed: def.speed * pm * 1.12, returnBonus: def.evolved ? 1.5 : lvl >= 4 ? 1.3 : 1,
            vulnDur: def.evolved ? 2 : 0, speed: def.speed * pm,
          }, def.pierce);
          p.data.phase = 'out';
        }
        break;
      }
      case 'zone': {
        const radius = def.radius * area * (!def.evolved && lvl >= 4 ? 1.15 : 1);
        const ttl = def.duration * dur * (!def.evolved && lvl >= 6 ? 1.3 : 1);
        const dropRange = effReachDistance(600);
        const alive = enemies.filter(e => !e.dead && Math.hypot(e.x - player.x, e.y - player.y) <= dropRange
          && !zones.some(z => !z.dead && z.owner === 'player' && z.kind === 'zone' && Math.hypot(e.x - z.x, e.y - z.y) <= z.radius + e.radius));
        for (let i = 0; i < cnt; i++) {
          let zx: number, zy: number;
          if (alive.length > 0) { const e = rng.pick(alive); zx = e.x + rng.range(-18, 18); zy = e.y + rng.range(-18, 18); }
          else {
            const a = rng.range(0, Math.PI * 2), d = rng.range(120 * reach, 300 * reach);
            zx = player.x + Math.cos(a) * d; zy = player.y + Math.sin(a) * d;
            for (let k = 0; k < 24 && !isWalkable(zx, zy, 20); k++) {
              const aa = rng.range(0, Math.PI * 2), dd = rng.range(120 * reach, 300 * reach);
              zx = player.x + Math.cos(aa) * dd; zy = player.y + Math.sin(aa) * dd;
            }
          }
          if (infiniteWorld) { zx = clampWorldX(zx, 20); zy = clampWorldY(zy, 20); } else { zx = clamp(zx, 20, mapDef.width - 20); zy = clamp(zy, 20, mapDef.height - 20); }
          addZone({ kind: 'zone', owner: 'player', x: zx, y: zy, radius, ttl, tickEvery: 0.5, tickT: 0, damage: raw, data: { weaponId: w.id, slowPct: def.evolved ? 0.2 : 0, slowDur: 0.6, slow: true } });
        }
        break;
      }
      case 'orbit-bomb': {
        if (def.evolved) {
          for (let i = 0; i < cnt; i++) {
            const a = aimAng + (Math.PI * 2 * i) / cnt;
            addProjectile({
              owner: 'player', kind: 'seeker-orb', x: player.x, y: player.y, vx: Math.cos(a) * 100, vy: Math.sin(a) * 100,
              damage: raw, life: def.duration * dur * reach, radius: 12, angle: a, sourceId: w.id,
              data: { homing: true, seekSpeed: def.speed * pm, explodeRadius: def.radius * area, targetId: null },
            });
          }
        } else {
          const orbitRadius = def.radius * area * (lvl >= 4 ? 1.15 : 1);
          const angular = (def.speed * pm) / orbitRadius;
          const ttl = def.duration * dur;
          for (let i = 0; i < cnt; i++) {
            const a = (Math.PI * 2 * i) / cnt;
            addZone({
              kind: 'orbit-bomb', owner: 'player', x: player.x + Math.cos(a) * orbitRadius, y: player.y + Math.sin(a) * orbitRadius,
              radius: 18 * area, ttl, tickEvery: 0.5, damage: raw,
              data: { weaponId: w.id, angle: a, angularSpeed: angular, orbitRadius, unitR: 18 * area, raw, explodeRadius: lvl >= 6 ? 80 * area : 0, explodeRatio: 0.5 },
            });
          }
        }
        break;
      }
      case 'aura': {
        const radius = def.radius * area;
        const slowPct = def.evolved ? 0.35 : lvl >= 4 ? 0.3 : 0.2;
        const opts: HitOpts = { weaponId: w.id, slowPct, slowDur: 0.9 };
        if (def.evolved) { opts.auraBonus = 0.15; opts.auraDur = 1.0; }
        else if (lvl >= 6) { opts.auraBonus = 0.10; opts.auraDur = 1.0; }
        hitCircle(player.x, player.y, radius, raw, opts);
        addZone({ kind: 'aura', owner: 'player', x: player.x, y: player.y, radius, ttl: 0.3, data: { weaponId: w.id } });
        break;
      }
      case 'bomb': {
        if (def.evolved) {
          for (let i = 0; i < cnt; i++) {
            const dropRange = effReachDistance(600);
            const alive = enemies.filter(e => !e.dead && Math.hypot(e.x - player.x, e.y - player.y) <= dropRange
              && !zones.some(z => !z.dead && z.owner === 'player' && z.kind === 'fire' && Math.hypot(e.x - z.x, e.y - z.y) <= z.radius + e.radius));
            const e = alive.length > 0 ? alive[(i * 3 + Math.floor(rng.next() * alive.length)) % alive.length] : null;
            const fallbackAngle = fAng + (i - (cnt - 1) / 2) * 0.4;
            let bx = e ? e.x : player.x + Math.cos(fallbackAngle) * rng.range(110, 220) * reach;
            let by = e ? e.y : player.y + Math.sin(fallbackAngle) * rng.range(110, 220) * reach;
            if (!e) for (let k = 0; k < 24 && !isWalkable(bx, by, 20); k++) {
              const aa = rng.range(0, Math.PI * 2), dd = rng.range(120 * reach, 300 * reach);
              bx = player.x + Math.cos(aa) * dd; by = player.y + Math.sin(aa) * dd;
            }
            schedule(time + 0.18, () => {
              if (status !== 'running') return;
              explodeBombAt(bx, by, def.radius * area, raw, { ttl: def.duration * dur, damage: 8 * (player.stats.mightPct / 100), radius: def.radius * area });
            });
          }
        } else {
          for (let i = 0; i < cnt; i++) {
            const a = fAng + (cnt === 1 ? 0 : (i - (cnt - 1) / 2) * 0.28);
            addProjectile({
              owner: 'player', kind: 'bomb', x: player.x, y: player.y, vx: Math.cos(a) * def.speed * pm, vy: Math.sin(a) * def.speed * pm,
              damage: raw, life: def.duration * reach, radius: 9, angle: a, sourceId: w.id,
              data: { bomb: true, radius: def.radius * area, fireL6: lvl >= 6 },
            });
          }
        }
        break;
      }
      case 'ricochet': {
        const bounces = def.evolved ? 4 : 2 + (lvl >= 2 ? 1 : 0);
        const bounceRange = (def.evolved ? 240 : 220) * reach;
        const bigSmall = def.evolved || lvl >= 4;
        const bonus = (def.evolved || lvl >= 5) ? 0.15 : 0;
        const cap = def.evolved ? 0.9 : 0.6;
        for (let i = 0; i < cnt; i++) {
          const a = def.evolved ? (Math.PI * 2 * i) / cnt : aimAng + (cnt > 1 ? (i - (cnt - 1) / 2) * (20 * Math.PI / 180) : 0);
          const isBig = bigSmall ? (def.evolved ? i % 2 === 0 : true) : false;
          const rad = bigSmall ? (isBig ? 42 : 19.6) : 23;
          const spd = def.speed * pm * (isBig ? 0.85 : 1);
          const p = addProjectile({
            owner: 'player', kind: 'ricochet', x: player.x, y: player.y, vx: Math.cos(a) * spd, vy: Math.sin(a) * spd,
            damage: raw, life: def.duration * dur * reach, radius: rad, angle: a, sourceId: w.id,
            data: { homing: !def.evolved, targetId: tgt ? tgt.id : null, speed: spd, ricochet: true, bounceRange, bouncesLeft: bounces, bonus, cap, bounceCount: 0, bigSmall, big: isBig, allTargets: def.evolved, hitTimes: {}, hitWindow: def.evolved ? 0.5 : 0, bounceNo: 0, baseDamage: raw, bigSpeed: def.speed * pm * 0.85, smallSpeed: def.speed * pm * 1.35 },
          });
          if (def.evolved) p.data.homingAfter = 0.12;
        }
        break;
      }
      case 'burst': {
        const interval = def.evolved ? def.duration / Math.max(1, cnt) : 0.06;
        const pierce = def.pierce + (!def.evolved && lvl >= 4 ? 1 : 0);
        const shots = cnt;
        const fireOne = (): void => {
          if (status !== 'running') return;
          const tt = findNearestEnemy(player.x, player.y, effReachDistance(1500));
          const a = tt ? Math.atan2(tt.y - player.y, tt.x - player.x) : fAng;
          addProjectile({
            owner: 'player', kind: 'burst-bullet', x: player.x, y: player.y, vx: Math.cos(a) * def.speed * pm, vy: Math.sin(a) * def.speed * pm,
            damage: raw, life: def.duration * dur * reach + 0.25, radius: 5, angle: a, sourceId: w.id, pierceLeft: pierce,
            data: { homing: true, targetId: tt ? tt.id : null, homingSpeed: def.speed * pm },
          });
        };
        for (let i = 0; i < shots; i++) schedule(time + i * interval, fireOne);
        if (!def.evolved && lvl >= 6) for (let i = 0; i < 3; i++) schedule(time + 0.3 + i * 0.06, fireOne);
        break;
      }
      case 'fan': {
        const spread = (def.evolved ? 90 : lvl >= 4 ? 70 : 50) * Math.PI / 180;
        const knock = def.evolved ? 60 : lvl >= 4 ? 60 : 40;
        let pellets = cnt;
        const extraCenter = !def.evolved && lvl >= 6 ? 3 : 0;
        const total = pellets + extraCenter;
        for (let i = 0; i < total; i++) {
          let off: number;
          if (i < pellets) off = pellets > 1 ? (i / (pellets - 1) - 0.5) * spread : 0;
          else off = (i - pellets - 1) * 0.03;
          const a = aimAng + off;
          addProjectile({
            owner: 'player', kind: 'fan-pellet', x: player.x, y: player.y, vx: Math.cos(a) * def.speed * pm, vy: Math.sin(a) * def.speed * pm,
            damage: raw, life: def.duration * dur * reach, radius: 6, angle: a, sourceId: w.id,
            data: { fan: true, knock, splitOnKill: def.evolved, isChild: false, childSpeed: def.speed * pm, childLife: def.duration * dur * 0.7 * reach },
          });
        }
        break;
      }
      case 'ray': {
        const charge = def.evolved ? def.duration : (lvl >= 2 ? 0.7 : 0.8);
        scheduleRay(w, raw, aimAng, charge);
        break;
      }
      case 'bounce-bomb': {
        const radius = def.radius * area;
        const decay = def.evolved ? 0.85 : (lvl >= 6 ? 0.85 : 0.8);
        const bounces = def.evolved ? 5 : (2 + (lvl >= 2 ? 1 : 0) + (lvl >= 6 ? 1 : 0));
        for (let i = 0; i < cnt; i++) {
          const tt = i === 0 ? tgt : findNearestEnemy(player.x, player.y, effReachDistance(600), tgt ? [tgt.id] : undefined);
          const target = tt ?? tgt;
          if (target) {
            schedule(time + 0.3 + i * 0.08, () => {
              if (status !== 'running') return;
              scheduleBounceBomb(w, raw, radius, decay, bounces, target.id, target.x, target.y, new Set<number>(), def.evolved);
            });
            addZone({ kind: 'warning', owner: 'player', x: target.x, y: target.y, radius, ttl: 0.3, data: { weaponId: w.id } });
          } else {
            schedule(time + 0.3, () => { if (status === 'running') scheduleBounceBomb(w, raw, radius, decay, bounces, null, player.x + Math.cos(aimAng) * 160 * reach, player.y + Math.sin(aimAng) * 160 * reach, new Set<number>(), def.evolved); });
          }
        }
        break;
      }
      case 'beam': {
        const width = def.evolved ? 22 : (lvl >= 4 ? 26 : 18);
        const ttl = def.duration * dur;
        const len = def.radius * area;
        if (def.evolved) {
          const beams = Math.min(4, cnt);
          for (let i = 0; i < beams; i++) {
            const a = aimAng + (Math.PI * 2 * i) / beams;
            addZone({ kind: 'beam', owner: 'player', x: player.x, y: player.y, radius: 0, angle: a, length: len, width, ttl, tickEvery: 0.1, tickT: 0, damage: raw, data: { weaponId: w.id, mode: 'rotate', spin: (Math.PI * 2) / ttl } });
          }
        } else {
          const alive = enemies.filter(e => !e.dead).sort((a, b) => (a.x - player.x) ** 2 + (a.y - player.y) ** 2 - ((b.x - player.x) ** 2 + (b.y - player.y) ** 2));
          const makeBeam = (targetId: number | null, dmg: number): void => {
            addZone({ kind: 'beam', owner: 'player', x: player.x, y: player.y, radius: 0, angle: aimAng, length: len, width, ttl, tickEvery: 0.1, tickT: 0, damage: dmg, data: { weaponId: w.id, mode: 'lock', targetId, length: len } });
          };
          makeBeam(alive[0]?.id ?? null, raw);
          for (let i = 1; i < cnt; i++) makeBeam(alive[i]?.id ?? null, raw);
          if (lvl >= 6 && alive.length > 0) makeBeam(alive[1]?.id ?? alive[0].id, raw * 0.5);
        }
        break;
      }
      case 'hook': {
        const chainLeft = def.evolved ? 2 : 0;
        const pull = def.evolved ? 150 : 120 + (lvl >= 2 ? 30 : 0);
        const stun = def.evolved || lvl >= 6 ? 0.5 : 0;
        for (let i = 0; i < cnt; i++) {
          const excluded = new Set<number>();
          for (let j = 0; j < i; j++) excluded.add(-1);
          let tt: EnemyState | null = null;
          let bestD = 1e9;
          for (const e of enemies) { if (e.dead) continue; const dd = (e.x - player.x) ** 2 + (e.y - player.y) ** 2; if (dd < bestD) { bestD = dd; tt = e; } }
          const a = tt ? Math.atan2(tt.y - player.y, tt.x - player.x) : fAng;
          addProjectile({
            owner: 'player', kind: 'hook', x: player.x, y: player.y, vx: Math.cos(a) * def.speed * pm, vy: Math.sin(a) * def.speed * pm,
            damage: raw, life: 1.2 * reach, radius: 9, angle: a, sourceId: w.id,
            data: { hook: true, chainLeft, chainRange: (def.evolved ? 160 : 120) * reach, pull, stun, range: def.radius * area, travelled: 0, speed: def.speed * pm, raw },
          });
        }
        break;
      }
      case 'turret': {
        const ttl = def.duration * dur;
        const range = def.radius * area;
        const fireEvery = def.evolved ? 0.6 : (lvl >= 4 ? 0.5 : 0.6);
        let activeTurrets = 0; let oldest: ZoneState | null = null;
        for (const z of zones) if (!z.dead && z.kind === 'turret') { activeTurrets++; if (!oldest) oldest = z; }
        if (activeTurrets >= 4 && oldest) {
          oldest.age = 0; oldest.ttl = ttl;
          oldest.data.raw = raw; oldest.data.fireEvery = fireEvery;
          oldest.data.nextShot = time + 0.2;
          oldest.data.weaponId = w.id;
          oldest.radius = range;
        } else {
          for (let i = 0; i < cnt; i++) {
            const ox = (i - (cnt - 1) / 2) * 34; const oy = i % 2 === 0 ? 0 : 18;
            addZone({
              kind: 'turret', owner: 'player', x: player.x + ox, y: player.y + oy, radius: range, ttl, data: {
                weaponId: w.id, raw, range, fireEvery, nextShot: time + 0.25, shots: 0, pierce: def.evolved ? 0 : (lvl >= 6 ? 2 : 0),
                enhancedEvery4: !def.evolved && lvl >= 6, dual: def.evolved, blast: def.evolved ? 30 * (player.stats.mightPct / 100) : 0,
                blastRadius: 80 * area, bulletSpeed: def.speed * pm, bulletLife: 1.2 * reach, bulletKind: 'turret-bullet', isChild: true,
              },
            });
          }
        }
        break;
      }
      case 'missile': {
        const targeted: number[] = [];
        for (let i = 0; i < cnt; i++) {
          const heavy = !def.evolved && lvl >= 6 && i === cnt - 1;
          const a0 = aimAng + (i - (cnt - 1) / 2) * 0.28;
          const delay = 0.35;
          schedule(time + delay, () => {
            if (status !== 'running') return;
            let tt = findNearestEnemy(player.x, player.y, effReachDistance(2400), targeted);
            if (!tt) tt = findNearestEnemy(player.x, player.y, effReachDistance(2400));
            if (tt) targeted.push(tt.id);
            spawnMissile(w, raw, a0, tt ? tt.id : null, heavy, 1);
          });
        }
        break;
      }
      default:
        hitCircle(player.x, player.y, 100 * reach, raw, { weaponId: w.id });
        break;
    }
  }

    // ------------------------------------------------------------------ scheduled callbacks
  function schedule(at: number, run: () => void): void { scheduled.push({ at, run }); }
  function runScheduled(): void {
    let guard = 0;
    while (guard++ < 5000) {
      let idx = -1; let bestAt = Infinity;
      for (let i = 0; i < scheduled.length; i++) {
        if (scheduled[i].at <= time + 1e-9 && scheduled[i].at < bestAt) { bestAt = scheduled[i].at; idx = i; }
      }
      if (idx < 0) break;
      const s = scheduled[idx]; scheduled.splice(idx, 1);
      s.run();
      if (status !== 'running') break;
    }
  }

  function clearEnemyProjectiles(radius: number): void {
    for (const p of projectiles) if (p.owner === 'enemy' && !p.dead) { if (Math.hypot(p.x - player.x, p.y - player.y) <= radius) p.dead = true; }
  }

  // ------------------------------------------------------------------ player hurt / revive state machine
  function hurtPlayer(raw: number): boolean {
    if (status !== 'running') return false;
    if (godMode) return false;
    if (player.invulnerable > 0) return false;
    const dmg = Math.max(1, Math.floor(raw - player.stats.armor));
    player.hp -= dmg;
    player.invulnerable = 0.5;
    emit('player-hit', player.x, player.y, { amount: dmg });
    if (player.hp <= 0) {
      if (player.revives > 0) {
        player.revives--; usedRevive = true;
        player.hp = Math.floor(player.maxHp * 0.5);
        player.invulnerable = 1.5;
        clearEnemyProjectiles(250);
        emit('revive', player.x, player.y, { amount: player.hp });
      } else {
        player.hp = 0;
        status = 'dead-offer';
        cards = []; chestResult = null;
        announcement = 'DEAD';
        announceUntil = time + 5;
        emit('stage-event', player.x, player.y, { key: 'dead-offer' });
      }
    }
    return true;
  }
  function applyAdRevive(): void {
    if (status !== 'dead-offer' || usedAdRevive) return;
    usedAdRevive = true; usedRevive = true;
    player.hp = Math.floor(player.maxHp * 0.5);
    player.invulnerable = 1.5;
    clearEnemyProjectiles(250);
    cards = [];
    announcement = null;
    announceUntil = 0;
    emit('revive', player.x, player.y, { amount: player.hp, key: 'AD01' });
    if (mode === 'stage' && time >= stage.duration - 1e-9) { time = stage.duration; finishRun('victory'); } else status = 'running';
  }
  function giveUpDeathOffer(): void {
    if (status !== 'dead-offer') return;
    finishRun('failed');
  }

  function dropObstacleLootByPreference(o: ObstacleState): void { /* drops handled in destroyObstacle */ }

  // ------------------------------------------------------------------ zones (player + enemy)
  function expireZone(z: ZoneState): void {
    if (z.kind === 'orbit-bomb' && z.data.explodeRadius > 0) {
      emit('explosion', z.x, z.y, { radius: z.data.explodeRadius, key: z.data.weaponId });
      hitCircle(z.x, z.y, z.data.explodeRadius, z.data.raw * z.data.explodeRatio, { weaponId: z.data.weaponId, heavy: true });
    } else if (z.kind === 'turret' && z.data.blast > 0) {
      emit('explosion', z.x, z.y, { radius: z.data.blastRadius, key: z.data.weaponId });
      hitCircle(z.x, z.y, z.data.blastRadius, z.data.blast, { weaponId: z.data.weaponId });
    }
  }
  function updateZones(dt: number): void {
    for (const z of [...zones]) {
      if (z.dead) continue;
      z.age += dt;
      let ticked = false;
      if (z.tickEvery > 0) { z.tickT += dt; while (z.tickT >= z.tickEvery - 1e-9) { z.tickT -= z.tickEvery; ticked = true; } }
      switch (z.kind) {
        case 'orbit': {
          z.data.angle += z.data.angularSpeed * dt;
          z.x = player.x + Math.cos(z.data.angle) * z.data.orbitRadius;
          z.y = player.y + Math.sin(z.data.angle) * z.data.orbitRadius;
          if (ticked) {
            const opts: HitOpts = { weaponId: z.data.weaponId };
            if (z.data.stun > 0) opts.stun = z.data.stun;
            hitCircle(z.x, z.y, z.radius * 1.25, z.damage, opts);
          }
          break;
        }
        case 'orbit-bomb': {
          z.data.angle += z.data.angularSpeed * dt;
          z.x = player.x + Math.cos(z.data.angle) * z.data.orbitRadius;
          z.y = player.y + Math.sin(z.data.angle) * z.data.orbitRadius;
          if (ticked) hitCircle(z.x, z.y, z.radius * 1.25, z.damage, { weaponId: z.data.weaponId });
          break;
        }
        case 'zone': {
          if (ticked) {
            const opts: HitOpts = { weaponId: z.data.weaponId };
            if (z.data.slowPct > 0) { opts.slowPct = z.data.slowPct; opts.slowDur = z.data.slowDur ?? 0.6; }
            hitCircle(z.x, z.y, z.radius, z.damage, opts);
          }
          break;
        }
        case 'fire': {
          if (ticked) hitCircle(z.x, z.y, z.radius, z.damage, { weaponId: 'fire' });
          break;
        }
        case 'aura': {
          z.x = player.x; z.y = player.y;
          break;
        }
        case 'beam': {
          z.x = player.x; z.y = player.y;
          if (z.data.mode === 'lock') {
            let tt: EnemyState | null = null;
            if (z.data.targetId != null) tt = enemies.find(e => !e.dead && e.id === z.data.targetId) ?? null;
            if (!tt) tt = findNearestEnemy(player.x, player.y, effReachDistance(900));
            if (tt) { z.data.targetId = tt.id; z.angle = Math.atan2(tt.y - player.y, tt.x - player.x); }
            z.length = z.data.length;
          } else {
            z.angle += z.data.spin * dt;
          }
          if (ticked) {
            const ex = z.x + Math.cos(z.angle) * z.length, ey = z.y + Math.sin(z.angle) * z.length;
            hitLine(z.x, z.y, ex, ey, z.width, z.damage, { weaponId: z.data.weaponId });
          }
          break;
        }
        case 'turret': {
          if (time >= z.data.nextShot) {
            const tt = findNearestEnemy(z.x, z.y, z.radius);
            if (tt) {
              z.data.shots = (z.data.shots || 0) + 1;
              const shots = z.data.dual ? 2 : 1;
              const fourth = !!z.data.enhancedEvery4 && z.data.shots % 4 === 0;
              for (let k = 0; k < shots; k++) {
                const a = Math.atan2(tt.y - z.y, tt.x - z.x) + (shots > 1 ? (k - 0.5) * 0.06 : 0);
                const sp = z.data.bulletSpeed;
                addProjectile({
                  owner: 'player', kind: 'turret-bullet', x: z.x, y: z.y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp,
                  damage: z.data.raw * (fourth ? 1.5 : 1), life: z.data.bulletLife, radius: 5, angle: a, sourceId: z.data.weaponId,
                  pierceLeft: fourth ? 2 : z.data.pierce,
                  data: { homing: true, targetId: tt.id, homingSpeed: sp },
                });
              }
              z.data.nextShot = time + z.data.fireEvery;
            }
          }
          break;
        }
        case 'enemy-zone': {
          if (ticked && Math.hypot(player.x - z.x, player.y - z.y) <= z.radius + player.radius) hurtPlayer(z.damage);
          break;
        }
        case 'slow-trail': {
          if (Math.hypot(player.x - z.x, player.y - z.y) <= z.radius + player.radius) {
            player.slowUntil = Math.max(player.slowUntil, time + 0.15);
            player.slowPct = Math.max(player.slowPct, z.data.slowPct ?? 0.2);
          }
          break;
        }
        default: break;
      }
      if (z.age >= z.ttl - 1e-9) { z.dead = true; expireZone(z); }
    }
  }

  // ------------------------------------------------------------------ projectile updates
  function explodeMissile(p: Proj): void {
    emit('explosion', p.x, p.y, { radius: p.data.radius, key: p.sourceId, heavy: true });
    hitCircle(p.x, p.y, p.data.radius, p.damage, { weaponId: p.sourceId, heavy: true });
    if (p.data.second) {
      const sx = p.x, sy = p.y, r = p.data.radius * 0.7, d = p.damage * 0.7;
      schedule(time + 0.6, () => {
        if (status !== 'running') return;
        emit('explosion', sx, sy, { radius: r, key: p.sourceId });
        hitCircle(sx, sy, r, d, { weaponId: p.sourceId });
      });
    }
  }
  function spawnFanChildren(p: Proj, e: EnemyState): void {
    const speed = p.data.childSpeed ?? 600, life = p.data.childLife ?? 0.3;
    for (let k = 0; k < 2; k++) {
      const t = findNearestEnemy(e.x, e.y, effReachDistance(320));
      let a = t ? Math.atan2(t.y - e.y, t.x - e.x) : p.angle + Math.PI / 2;
      a += k === 0 ? -0.18 : 0.18;
      addProjectile({
        owner: 'player', kind: 'fan-child', x: e.x, y: e.y, vx: Math.cos(a) * speed, vy: Math.sin(a) * speed,
        damage: p.damage * 0.5, life, radius: 5, angle: a, sourceId: p.sourceId,
        data: { fan: true, knock: 0, isChild: true, splitOnKill: false },
      });
    }
  }
  function bounceRicochet(p: Proj, e: EnemyState): void {
    const data = p.data;
    const exclude = new Set<number>();
    if (data.hitWindow > 0) {
      data.hitTimes[e.id] = time;
      for (const k of Object.keys(data.hitTimes)) if (time - data.hitTimes[k] < data.hitWindow) exclude.add(Number(k));
    } else {
      p.hitIds.push(e.id);
      for (const id of p.hitIds) exclude.add(id);
    }
    if (data.bouncesLeft > 0) {
      const next = findNearestEnemy(e.x, e.y, data.bounceRange, exclude);
      if (next) {
        data.bouncesLeft--;
        data.targetId = next.id; data.homing = true; data.homingAfter = 0; data.returning = false;
        if (data.bigSmall) { data.big = !data.big; p.radius = data.big ? 42 : 19.6; data.speed = data.big ? data.bigSpeed : data.smallSpeed; }
        if (data.bonus > 0) { data.bounceNo = (data.bounceNo ?? 0) + 1; p.damage = data.baseDamage * (1 + Math.min(data.cap, data.bonus * data.bounceNo)); }
        const a = Math.atan2(next.y - p.y, next.x - p.x);
        p.vx = Math.cos(a) * data.speed; p.vy = Math.sin(a) * data.speed; p.angle = a;
        return;
      }
    }
    data.returning = true; data.homing = false;
  }

  function updatePlayerProjectiles(dt: number): void {
    for (const p of [...projectiles]) {
      if (p.dead || p.owner !== 'player') continue;
      const data = p.data;
      p.age += dt;
      if (p.kind === 'bomb') {
        p.x += p.vx * dt; p.y += p.vy * dt;
        let boom = p.age >= p.life - 1e-9;
        if (!boom) for (const o of obstacles) if (!o.dead && o.solid && circleObstacle(p.x, p.y, p.radius, o)) { boom = true; break; }
        if (boom) {
          p.dead = true;
          const fire = data.fireL6 ? { ttl: 1.5, damage: p.damage * 0.3, radius: data.radius * 0.8 } : undefined;
          explodeBombAt(p.x, p.y, data.radius, p.damage, fire);
        }
        continue;
      }
      if (p.kind === 'missile') {
        let t = data.targetId != null ? enemies.find(e => !e.dead && e.id === data.targetId) ?? null : null;
        if (!t) t = findNearestEnemy(p.x, p.y, effReachDistance(1600));
        if (t) data.targetId = t.id;
        const sp = Math.hypot(p.vx, p.vy) || 400;
        if (t) { const a = Math.atan2(t.y - p.y, t.x - p.x); p.vx = Math.cos(a) * sp; p.vy = Math.sin(a) * sp; p.angle = a; }
        p.x += p.vx * dt; p.y += p.vy * dt;
        if ((t && Math.hypot(t.x - p.x, t.y - p.y) <= t.radius + 14) || p.age >= p.life - 1e-9) {
          p.dead = true; explodeMissile(p);
        }
        continue;
      }
      if (p.kind === 'seeker-orb') {
        let t = data.targetId != null ? enemies.find(e => !e.dead && e.id === data.targetId) ?? null : null;
        if (!t) t = findNearestEnemy(p.x, p.y, effReachDistance(1500));
        if (t) data.targetId = t.id;
        const sp = data.seekSpeed ?? 320;
        if (t) { const a = Math.atan2(t.y - p.y, t.x - p.x); p.vx = Math.cos(a) * sp; p.vy = Math.sin(a) * sp; p.angle = a; }
        p.x += p.vx * dt; p.y += p.vy * dt;
        if ((t && Math.hypot(t.x - p.x, t.y - p.y) <= t.radius + 14) || p.age >= p.life - 1e-9) {
          p.dead = true;
          emit('explosion', p.x, p.y, { radius: data.explodeRadius, key: p.sourceId });
          hitCircle(p.x, p.y, data.explodeRadius, p.damage, { weaponId: p.sourceId, heavy: true });
        }
        continue;
      }
      if (p.kind === 'boomerang') {
        if (data.phase === 'out' && p.age >= data.outDur) { data.phase = 'back'; p.hitIds = []; }
        if (data.phase === 'back') {
          const dx = player.x - p.x, dy = player.y - p.y; const d = Math.hypot(dx, dy);
          if (d < player.radius + 14) { p.dead = true; continue; }
          const a = Math.atan2(dy, dx); p.vx = Math.cos(a) * data.returnSpeed; p.vy = Math.sin(a) * data.returnSpeed; p.angle = a;
        }
        p.x += p.vx * dt; p.y += p.vy * dt;
      } else {
        const homingAllowed = data.homing && !(data.ricochet && data.homingAfter && p.age < data.homingAfter);
        if (homingAllowed) {
          let t = data.targetId != null ? enemies.find(e => !e.dead && e.id === data.targetId) ?? null : null;
          if (!t) t = findNearestEnemy(p.x, p.y, effReachDistance(1600));
          if (t) {
            data.targetId = t.id;
            const a = Math.atan2(t.y - p.y, t.x - p.x);
            const sp = data.speed ?? data.homingSpeed ?? Math.hypot(p.vx, p.vy);
            p.vx = Math.cos(a) * sp; p.vy = Math.sin(a) * sp; p.angle = a;
          }
        } else if (data.returning) {
          const dx = player.x - p.x, dy = player.y - p.y; const dd = Math.hypot(dx, dy);
          if (dd < player.radius + 14) { p.dead = true; continue; }
          const a = Math.atan2(dy, dx); const sp = data.speed ?? Math.hypot(p.vx, p.vy);
          p.vx = Math.cos(a) * sp; p.vy = Math.sin(a) * sp; p.angle = a;
        }
        p.x += p.vx * dt; p.y += p.vy * dt;
      }
      if (!infiniteWorld && (p.x < -200 || p.y < -200 || p.x > mapDef.width + 200 || p.y > mapDef.height + 200)) { p.dead = true; continue; }
      if (p.age >= p.life - 1e-9) { p.dead = true; continue; }

      if (p.kind === 'hook') {
        if (data.rangeLeft == null) data.rangeLeft = data.range;
        data.rangeLeft -= data.speed * dt;
        if (data.rangeLeft <= 0) { p.dead = true; continue; }
        for (const e of [...enemies]) {
          if (e.dead || p.hitIds.includes(e.id)) continue;
          const rr = p.radius + e.radius;
          if ((e.x - p.x) ** 2 + (e.y - p.y) ** 2 > rr * rr) continue;
          p.hitIds.push(e.id);
          hitEnemy(e, p.damage, { weaponId: p.sourceId });
          pullEnemy(e, data.pull);
          let next: EnemyState | null = null;
          if (data.chainLeft > 0) next = findNearestEnemy(e.x, e.y, data.chainRange, p.hitIds);
          if (next) {
            data.chainLeft--;
            const a = Math.atan2(next.y - p.y, next.x - p.x);
            p.vx = Math.cos(a) * data.speed; p.vy = Math.sin(a) * data.speed; p.angle = a;
            data.rangeLeft = data.chainRange ?? effReachDistance(160);
          } else {
            if (data.stun) applyStun(e, data.stun);
            p.dead = true;
          }
          break;
        }
        continue;
      }

      const isBackBoom = p.kind === 'boomerang' && data.phase === 'back';
      for (const e of [...enemies]) {
        if (p.dead) break;
        if (e.dead) continue;
        if (data.ricochet) {
          if (data.hitWindow > 0) { const t0 = data.hitTimes[e.id]; if (t0 !== undefined && time - t0 < data.hitWindow) continue; }
          else if (p.hitIds.includes(e.id)) continue;
        } else if (p.hitIds.includes(e.id)) continue;
        const rr = p.radius + e.radius;
        if ((e.x - p.x) ** 2 + (e.y - p.y) ** 2 > rr * rr) continue;
        const rawHit = p.damage * (isBackBoom ? (data.returnBonus ?? 1) : 1);
        const opts: HitOpts = { weaponId: p.sourceId };
        if (data.knock) opts.knock = data.knock;
        if (isBackBoom && data.vulnDur) opts.vulnDur = data.vulnDur;
        const res = hitEnemy(e, rawHit, opts);
        if (!data.ricochet) p.hitIds.push(e.id);
        if (res === 'dead' && data.splitOnKill && !data.isChild) spawnFanChildren(p, e);
        if (data.ricochet) {
          bounceRicochet(p, e);
        } else if (data.bounceOnPierce) {
          if (p.pierceLeft > 0) p.pierceLeft--;
          else if (!data.bounced) {
            data.bounced = true;
            const next = findNearestEnemy(e.x, e.y, effReachDistance(120), p.hitIds);
            if (next) {
              const a = Math.atan2(next.y - p.y, next.x - p.x); const sp = Math.hypot(p.vx, p.vy);
              p.vx = Math.cos(a) * sp; p.vy = Math.sin(a) * sp; p.angle = a;
            } else p.dead = true;
          } else p.dead = true;
        } else {
          if (p.pierceLeft > 0) {
            p.pierceLeft--;
            if (data.homing) {
              const nx = findNearestEnemy(e.x, e.y, effReachDistance(1600), p.hitIds);
              if (nx) data.targetId = nx.id;
            }
          } else p.dead = true;
        }
      }
      if (p.dead) continue;
      for (const o of obstacles) {
        if (o.dead || !o.destructible) continue;
        if (circleObstacle(p.x, p.y, p.radius, o)) { damageObstacle(o, p.damage, p.sourceId); p.dead = true; break; }
      }
    }
  }

  function updateEnemyProjectiles(dt: number): void {
    for (const p of [...projectiles]) {
      if (p.dead || p.owner !== 'enemy') continue;
      p.age += dt;
      p.x += p.vx * dt; p.y += p.vy * dt;
      if (p.age >= p.life || (!infiniteWorld && (p.x < -40 || p.y < -40 || p.x > mapDef.width + 40 || p.y > mapDef.height + 40))) { p.dead = true; continue; }
      if (player.invulnerable > 0) continue;
      const rr = p.radius + player.radius;
      if ((p.x - player.x) ** 2 + (p.y - player.y) ** 2 <= rr * rr) {
        const dmg = p.damage; p.dead = true;
        hurtPlayer(dmg);
        if (status !== 'running') break;
      }
    }
  }

    // ------------------------------------------------------------------ enemy behaviour (one switch per archetype)
  let spawnCd = 0;
  let spawnerEnabled = true;
  function nearPoint(minR: number, maxR: number, r = 14): { x: number; y: number } {
    for (let i = 0; i < 28; i++) {
      const a = rng.range(0, Math.PI * 2); const d = rng.range(minR, maxR);
      const x = clampWorldX(player.x + Math.cos(a) * d, r);
      const y = clampWorldY(player.y + Math.sin(a) * d, r);
      if (isWalkable(x, y, r)) return { x, y };
    }
    return { x: player.x, y: player.y };
  }
  function teleportEnemyTo(e: EnemyState, x: number, y: number): void {
    const tx = clampWorldX(x, e.radius), ty = clampWorldY(y, e.radius);
    if (isWalkable(tx, ty, e.radius)) { e.x = tx; e.y = ty; return; }
    for (let i = 0; i < 16; i++) {
      const a = rng.range(0, Math.PI * 2), d = rng.range(24, 150);
      const nx = clampWorldX(tx + Math.cos(a) * d, e.radius);
      const ny = clampWorldY(ty + Math.sin(a) * d, e.radius);
      if (isWalkable(nx, ny, e.radius)) { e.x = nx; e.y = ny; return; }
    }
    e.x = tx; e.y = ty;
  }
  function summonNear(e: EnemyState, typeId: string, count: number, dist: number): void {
    for (let i = 0; i < count; i++) {
      const a = rng.range(0, Math.PI * 2), d = rng.range(dist * 0.7, dist * 1.3);
      let x = clampWorldX(e.x + Math.cos(a) * d, 20), y = clampWorldY(e.y + Math.sin(a) * d, 20);
      if (!isWalkable(x, y, 14)) { const p = nearPoint(30, 80, 14); x = p.x; y = p.y; }
      spawnEnemy(typeId, x, y);
    }
  }

  function updateEnemies(dt: number): void {
    for (const e of enemies) {
      if (e.dead) continue;
      if (e.hitFlash > 0) e.hitFlash = Math.max(0, e.hitFlash - dt);
      e.age += dt;
      if (time < e.stunUntil) continue;
      const dx = player.x - e.x, dy = player.y - e.y; const dist = Math.hypot(dx, dy) || 1e-6; const ux = dx / dist, uy = dy / dist;
      e.facingX = ux; e.facingY = uy;
      let spd = e.speed * (time < e.hasteUntil ? 1.3 : 1);
      if (time < e.slowUntil) spd *= (1 - e.slowPct); else e.slowPct = 0;
      const b = e.def.behavior;
      const chase = (): void => { moveEntity(e, ux * spd * dt, uy * spd * dt, e.radius); };
      switch (b) {
        case 'chase': chase(); break;
        case 'strafe': {
          const sign = e.id % 2 === 0 ? 1 : -1;
          const [mx, my] = norm2(ux * 0.6 - uy * sign * 0.9, uy * 0.6 + ux * sign * 0.9);
          moveEntity(e, mx * spd * dt, my * spd * dt, e.radius);
          break;
        }
        case 'charge': {
          if (e.mode === 'windup') { if (time >= e.modeUntil) { e.mode = 'dash'; e.modeUntil = time + 0.4; } }
          else if (e.mode === 'dash') {
            moveEntity(e, e.chargeX * 300 * stage.modifiers.speed * dt, e.chargeY * 300 * stage.modifiers.speed * dt, e.radius);
            if (time >= e.modeUntil) { e.mode = 'walk'; e.aiT = time + 3; }
          } else {
            chase();
            if (time >= e.aiT && dist < 520) { e.mode = 'windup'; e.modeUntil = time + 0.6; e.chargeX = ux; e.chargeY = uy; }
          }
          break;
        }
        case 'slow': case 'tank': case 'splitter': case 'arc': default: {
          if (b === 'arc') {
            const a = Math.atan2(uy, ux) + Math.sin(e.age * 4 + e.id) * 0.7;
            moveEntity(e, Math.cos(a) * spd * dt, Math.sin(a) * spd * dt, e.radius);
          } else { chase(); }
          break;
        }
        case 'ranged': {
          if (dist < 260) moveEntity(e, -ux * spd * dt, -uy * spd * dt, e.radius);
          else if (dist > 340) chase();
          else { const sign = e.id % 2 === 0 ? 1 : -1; moveEntity(e, -uy * sign * spd * 0.5 * dt, ux * sign * spd * 0.5 * dt, e.radius); }
          if (time >= e.aiT) { e.aiT = time + 3; enemyBullet(e, Math.atan2(dy, dx), 260, 7); }
          break;
        }
        case 'zone-setter': {
          chase();
          if (time >= e.aiT) { e.aiT = time + 6; spawnEnemyZone(player.x, player.y, 90, 3, e.damage * 0.5); }
          break;
        }
        case 'buffer': {
          chase();
          if (time >= e.aiT) {
            e.aiT = time + 4;
            for (const o of enemies) if (!o.dead && o.id !== e.id && Math.hypot(o.x - e.x, o.y - e.y) <= 160) o.hasteUntil = Math.max(o.hasteUntil, time + 2.5);
          }
          break;
        }
        case 'trail': {
          chase();
          if (time >= e.aiT) { e.aiT = time + 1.5; addZone({ kind: 'slow-trail', owner: 'enemy', x: e.x, y: e.y, radius: 45, ttl: 2.5, data: { slowPct: 0.2 } }); }
          break;
        }
        case 'teleport': {
          chase();
          if (time >= e.aiT) { e.aiT = time + 4; teleportEnemyTo(e, e.x + ux * 160, e.y + uy * 160); }
          break;
        }
        case 'elite-aoe': {
          chase();
          if (time >= e.aiT) {
            e.aiT = time + 6;
            emit('explosion', e.x, e.y, { radius: 100, key: e.typeId });
            if (dist <= 100 + player.radius) hurtPlayer(e.damage);
          }
          if (time >= e.ai2T) { e.ai2T = time + 12; summonNear(e, 'E02', 3, 70); }
          break;
        }
        case 'elite-charge': {
          if (e.mode === 'windup') { if (time >= e.modeUntil) { e.mode = 'dash'; e.modeUntil = time + 0.5; } }
          else if (e.mode === 'dash') {
            const bx = e.x, by = e.y;
            moveEntity(e, e.chargeX * 380 * stage.modifiers.speed * dt, e.chargeY * 380 * stage.modifiers.speed * dt, e.radius);
            const moved = Math.hypot(e.x - bx, e.y - by);
            const intended = 380 * stage.modifiers.speed * dt;
            if (moved < intended * 0.45) {
              e.mode = 'walk'; e.aiT = time + 4.5; e.stunUntil = time + 1;
              addZone({ kind: 'slow-trail', owner: 'enemy', x: e.x, y: e.y, radius: 40, ttl: 2.5, data: { slowPct: 0.25 } });
            } else if (time >= e.modeUntil) {
              e.mode = 'walk'; e.aiT = time + 4.5;
              addZone({ kind: 'slow-trail', owner: 'enemy', x: e.x, y: e.y, radius: 40, ttl: 2.5, data: { slowPct: 0.25 } });
            }
          } else {
            chase();
            if (time >= e.aiT && dist < 600) { e.mode = 'windup'; e.modeUntil = time + 0.8; e.chargeX = ux; e.chargeY = uy; }
          }
          break;
        }
        case 'elite-ring': {
          chase();
          if (time >= e.aiT) { e.aiT = time + 4; for (let i = 0; i < 12; i++) enemyBullet(e, (Math.PI * 2 * i) / 12, 170, 8); }
          if (time >= e.ai2T) {
            e.ai2T = time + 8;
            const a = rng.range(0, Math.PI * 2);
            teleportEnemyTo(e, player.x + Math.cos(a) * 200, player.y + Math.sin(a) * 200);
          }
          break;
        }
        case 'boss-b01': {
          chase();
          if (time >= e.aiT) { e.aiT = time + 4; const off = rng.range(0, Math.PI * 2); for (let i = 0; i < 8; i++) enemyBullet(e, off + (Math.PI * 2 * i) / 8, 160, 9); }
          if (time >= e.ai2T) { e.ai2T = time + 10; summonNear(e, 'E02', 4, 70); }
          if (dist > 500) { e.farT += dt; if (e.farT > 3) { e.farT = 0; const a = rng.range(0, Math.PI * 2); teleportEnemyTo(e, player.x + Math.cos(a) * 240, player.y + Math.sin(a) * 240); } }
          else e.farT = 0;
          break;
        }
        case 'boss-b02': {
          const dashSpd = 400 * stage.modifiers.speed;
          if (e.mode === 'windup') { if (time >= e.modeUntil) { e.mode = 'dash'; e.modeUntil = time + 0.45; } }
          else if (e.mode === 'dash') {
            moveEntity(e, e.chargeX * dashSpd * dt, e.chargeY * dashSpd * dt, e.radius);
            if (time >= e.modeUntil) { e.mode = 'walk'; e.aiT = time + 6; }
          } else {
            chase();
            if (time >= e.aiT) { e.mode = 'windup'; e.modeUntil = time + 0.7; e.chargeX = ux; e.chargeY = uy; }
          }
          if (time >= e.ai2T) {
            e.ai2T = time + 8;
            const px = player.x, py = player.y;
            addZone({ kind: 'telegraph', owner: 'enemy', x: px, y: py, radius: 140, ttl: 0.8, data: { weaponId: e.typeId } });
            schedule(time + 0.8, () => {
              if (status !== 'running') return;
              emit('explosion', px, py, { radius: 140, key: e.typeId });
              if (Math.hypot(player.x - px, player.y - py) <= 140 + player.radius) hurtPlayer(e.damage * 1.5);
            });
          }
          if (time >= e.ai3T) {
            e.ai3T = time + 5;
            const base = Math.atan2(dy, dx);
            for (let i = 0; i < 6; i++) enemyBullet(e, base + (i - 2.5) * (70 * Math.PI / 180) / 5, 220, 8);
          }
          break;
        }
        case 'boss-b03': {
          const p2 = e.hp < e.maxHp * 0.5;
          const m = p2 ? 0.75 : 1;
          chase();
          if (time >= e.aiT) { e.aiT = time + 4 * m; for (let i = 0; i < 8; i++) { enemyBullet(e, (Math.PI * 2 * i) / 8, 160, 8); enemyBullet(e, (Math.PI * 2 * (i + 0.5)) / 8, 160, 8); } }
          if (time >= e.ai2T) {
            e.ai2T = time + 8 * m;
            const px = player.x, py = player.y;
            addZone({ kind: 'telegraph', owner: 'enemy', x: px, y: py, radius: 100, ttl: 1.2, data: { weaponId: e.typeId } });
            schedule(time + 1.2, () => {
              if (status !== 'running' || e.dead) return;
              const a = rng.range(0, Math.PI * 2);
              teleportEnemyTo(e, player.x + Math.cos(a) * 110, player.y + Math.sin(a) * 110);
            });
          }
          if (time >= e.ai3T) { e.ai3T = time + 12 * m; summonNear(e, 'E03', 3, 70); }
          if (p2 && time >= e.ai4T) { e.ai4T = time + 15 * m; summonNear(e, 'E12', 2, 70); }
          break;
        }
      }
    }
  }

  function resolveContact(): void {
    for (const e of enemies) {
      if (e.dead) continue;
      if (player.invulnerable > 0) break;
      const rr = player.radius + e.radius;
      if ((e.x - player.x) ** 2 + (e.y - player.y) ** 2 <= rr * rr) {
        const landed = hurtPlayer(e.damage);
        if (landed && status === 'running' && e.def.behavior === 'slow') {
          player.slowUntil = Math.max(player.slowUntil, time + 1.2); player.slowPct = Math.max(player.slowPct, 0.2);
        }
        if (status !== 'running') break;
      }
    }
  }

  function updateObstacleMechanics(dt: number): void {
    for (const o of obstacles) {
      if (o.dead) continue;
      if (o.typeId === 'MO03') {
        const d = Math.hypot(player.x - o.x, player.y - o.y);
        if (d <= o.r + player.radius) {
          o.chargeT += dt;
          if (o.chargeT >= 0.5 && time >= o.cooldownUntil) {
            o.chargeT = 0; o.cooldownUntil = time + 45;
            emit('explosion', o.x, o.y, { radius: 500, key: 'MO03' });
            emit('stage-event', o.x, o.y, { key: 'MO03' });
            for (const e of [...enemies]) {
              if (e.dead || Math.hypot(e.x - o.x, e.y - o.y) > 500 + e.radius) continue;
              hitEnemy(e, 30, { weaponId: 'MO03', heavy: true });
              // 02 §5.4: MO03 hurts bosses but never stuns them.
              if (!e.dead && e.category !== 'boss') applyStun(e, 1.5);
            }
          }
        } else o.chargeT = 0;
      } else if (o.typeId === 'MO04') {
        if (!o.active && Math.hypot(player.x - o.x, player.y - o.y) <= o.r + player.radius + 4) {
          o.active = true;
          emit('stage-event', o.x, o.y, { key: 'MO04' });
          addAnnouncement('Hidden interactable discovered', 3);
        }
      }
    }
  }

  function updatePickups(dt: number): void {
    const R = player.stats.pickupRadius;
    for (const pk of [...pickups]) {
      if (pk.dead) continue;
      pk.age += dt;
      const dx = player.x - pk.x, dy = player.y - pk.y;
      let d = Math.hypot(dx, dy);
      if (autoAttracts(pk.typeId)) {
        // Attraction is sticky: once inside the radius the drop finishes flying in even if the player moves away.
        if (!pk.attracted && d <= R) pk.attracted = true;
        if (pk.attracted && d > 0.001) {
          const step = Math.min(d, 420 * dt);
          pk.x += (dx / d) * step; pk.y += (dy / d) * step;
          d = Math.hypot(player.x - pk.x, player.y - pk.y);
        }
      } else if (!isChestContainer(pk.typeId) && (d <= R || pk.pendingTrigger)) {
        // Non-chest consumables trigger once on entering the radius; collectPickup marks them dead atomically.
        pk.pendingTrigger = false;
        collectPickup(pk);
        if (status !== 'running') break;
        continue;
      }
      if (d <= player.radius + pk.radius) {
        collectPickup(pk);
        if (status !== 'running') break;
      }
    }
  }

  function checkMercy(): void {
    if (time < nextMercyAt) return;
    if (player.hp > 0 && player.hp < player.maxHp * 0.3) {
      let ex: PickupState | null = null;
      for (const pk of pickups) if (!pk.dead && pk.typeId === 'ITEM03') { ex = pk; break; }
      const pt = nearPoint(55, 80, 12);
      if (ex) { ex.x = pt.x; ex.y = pt.y; } else addPickup('ITEM03', pt.x, pt.y, 0);
      emit('stage-event', pt.x, pt.y, { key: 'mercy:ITEM03' });
      nextMercyAt = time + 60;
    } else {
      nextMercyAt = time + 1;
    }
  }

  function triggerTimeline(): void {
    for (const ev of timeline) {
      if (ev.done || time + 1e-9 < ev.at) continue;
      ev.done = true;
      if (ev.kind === 'chest') {
        const pt = nearPoint(70, 140, 30);
        spawnChest('CHEST02', pt.x, pt.y);
        emit('stage-event', pt.x, pt.y, { key: 'chest:CHEST02' });
        addAnnouncement('4:00 进化宝箱已出现', 3);
      } else if (ev.kind === 'enhanced-elite') {
        const pt = spawnPoint(420);
        spawnEnemy(stage.eliteId, pt.x, pt.y, { enhanced: true, priority: true });
        emit('stage-event', pt.x, pt.y, { key: 'enhanced-elite:' + stage.eliteId });
      } else if (ev.kind === 'elite') {
        const pt = spawnPoint(420);
        spawnEnemy(stage.eliteId, pt.x, pt.y, { priority: true });
        emit('stage-event', pt.x, pt.y, { key: 'elite:' + stage.eliteId });
      } else if (ev.kind === 'boss') {
        const pt = spawnPoint(420);
        spawnEnemy(stage.bossId, pt.x, pt.y, { enhanced: false, priority: true });
        emit('stage-event', pt.x, pt.y, { key: 'boss:' + stage.bossId });
        addAnnouncement('首领出现', 3);
      } else if (ev.kind === 'scripted' && ev.typeId) {
        const pt = spawnPoint(380);
        spawnEnemy(ev.typeId, pt.x, pt.y, { priority: true });
        emit('stage-event', pt.x, pt.y, { key: 'scripted:' + ev.typeId });
      }
    }
  }

  function updateSpawner(dt: number): void {
    if (!spawnerEnabled) return;
    spawnCd -= dt;
    if (spawnCd > 0) return;
    const alive = aliveEnemyCount();
    let weights: Record<string, number> = {};
    let target = 0;
    let cadence = 0.12;
    if (mode === 'endless') {
      const es = endlessState();
      // Base target formula is exposed in snapshot; actual target also receives curse and
      // remains under the soft cap. Hard cap 220 is enforced by spawnEnemy(priority).
      target = Math.min(180, Math.round(es.targetAlive * (1 + curseDelta)));
      const lastRow = stage.waves[stage.waves.length - 1];
      weights = lastRow ? lastRow.weights : {};
      cadence = Math.max(0.045, 0.12 - Math.min(0.075, es.cycle * 0.006));
      if (time + 1e-9 >= nextEndlessEliteAt) {
        const pt = spawnPoint(360);
        spawnEnemy(stage.eliteId, pt.x, pt.y, { enhanced: true, priority: true });
        emit('stage-event', pt.x, pt.y, { key: 'endless-elite:' + stage.eliteId });
        nextEndlessEliteAt = time + ENDLESS_RULES.enhancedEliteEverySeconds;
        spawnCd = 0.05;
        return;
      }
      if (stage.bossId && time + 1e-9 >= nextEndlessBossAt) {
        const pt = spawnPoint(420);
        spawnEnemy(stage.bossId, pt.x, pt.y, { priority: true });
        emit('stage-event', pt.x, pt.y, { key: 'endless-boss:' + stage.bossId });
        nextEndlessBossAt = time + ENDLESS_RULES.bossEverySeconds;
        spawnCd = 0.05;
        return;
      }
    } else {
      let row: WaveRow | null = null;
      for (const r of stage.waves) if (time >= r.start - 1e-9 && time < r.end - 1e-9) { row = r; break; }
      if (!row) { spawnCd = 0.1; return; }
      weights = row.weights;
      target = Math.min(180, Math.round(row.target * (1 + curseDelta)));
    }
    if (alive < target && alive < 180) {
      const entries = Object.keys(weights).filter(id => !!content.enemies[id]).map(id => ({ value: id, weight: weights[id] }));
      const typeId = rng.weighted(entries);
      if (typeId) { const pt = spawnPoint(); spawnEnemy(typeId, pt.x, pt.y); }
      spawnCd = cadence;
    } else spawnCd = 0.05;
  }

  function cleanupDead(): void {
    for (let i = projectiles.length - 1; i >= 0; i--) if (projectiles[i].dead) projectiles.splice(i, 1);
    for (let i = enemies.length - 1; i >= 0; i--) if (enemies[i].dead) enemies.splice(i, 1);
    for (let i = zones.length - 1; i >= 0; i--) if (zones[i].dead) zones.splice(i, 1);
    for (let i = pickups.length - 1; i >= 0; i--) if (pickups[i].dead) pickups.splice(i, 1);
    for (let i = obstacles.length - 1; i >= 0; i--) if (obstacles[i].dead) obstacles.splice(i, 1);
  }

  function tick(input: MoveInput): void {
    if (status !== 'running') return;
    const dt = TICK;
    stepIndex++;
    time = Math.round((time + dt) * 1e6) / 1e6;
    syncStreamedObstacles();
    if (announcement && time >= announceUntil) announcement = null;
    if (player.invulnerable > 0) player.invulnerable = Math.max(0, player.invulnerable - dt);
    if (player.stats.recovery > 0 && player.hp < player.maxHp) player.hp = Math.min(player.maxHp, player.hp + player.stats.recovery * dt);
    if (time >= player.slowUntil) player.slowPct = 0;

    let ix = input && typeof input.x === 'number' && Number.isFinite(input.x) ? input.x : 0;
    let iy = input && typeof input.y === 'number' && Number.isFinite(input.y) ? input.y : 0;
    const il = Math.hypot(ix, iy);
    if (il > 1) { ix /= il; iy /= il; }
    player.moveX = ix; player.moveY = iy; player.moving = Math.hypot(ix, iy) > 1e-6;
    if (player.moving) {
      const l = Math.hypot(ix, iy) || 1; const nx = ix / l, ny = iy / l;
      player.facingX = nx; player.facingY = ny;
      const spd = PLAYER_BASE_SPEED * (player.stats.movePct / 100) * (time < player.slowUntil ? 1 - player.slowPct : 1);
      moveEntity(player, nx * spd * dt, ny * spd * dt, player.radius);
    }

    for (const w of player.weapons) {
      w.cooldown -= dt;
      if (w.cooldown <= 0) { fireWeapon(w); w.cooldown = weaponCooldownFor(w); }
    }
    runScheduled();
    if (status !== 'running') { cleanupDead(); return; }
    updatePlayerProjectiles(dt);
    updateZones(dt);
    if (status !== 'running') { cleanupDead(); return; }
    runScheduled();
    if (status !== 'running') { cleanupDead(); return; }
    updateEnemies(dt);
    if (status !== 'running') { cleanupDead(); return; }
    updateEnemyProjectiles(dt);
    if (status !== 'running') { cleanupDead(); return; }
    resolveContact();
    if (status !== 'running') { cleanupDead(); return; }
    updateObstacleMechanics(dt);
    if (status !== 'running') { cleanupDead(); return; }
    updatePickups(dt);
    if ((status as RunStatus) === 'upgrade' && mode === 'stage' && time >= stage.duration - 1e-9) { time = stage.duration; finishRun('victory'); cleanupDead(); return; }
    if (status !== 'running') { cleanupDead(); return; }
    for (const ch of chests) {
      if (ch.opened) continue;
      const rr = player.radius + ch.radius;
      if ((player.x - ch.x) ** 2 + (player.y - ch.y) ** 2 <= rr * rr) { openChest(ch); break; }
    }
    if ((status as RunStatus) === 'chest' && mode === 'stage' && time >= stage.duration - 1e-9) { time = stage.duration; finishRun('victory'); cleanupDead(); return; }
    if (status !== 'running') { cleanupDead(); return; }
    if (mode === 'stage' && time >= stage.duration - 1e-9) { time = stage.duration; finishRun('victory'); cleanupDead(); return; }
    checkMercy();
    triggerTimeline();
    if (status !== 'running') { cleanupDead(); return; }
    updateSpawner(dt);
    cleanupDead();
  }

  // ------------------------------------------------------------------ snapshot [fresh object each call, events drained once]
  function chestGuidanceFor(ch: ChestState, cam: { x: number; y: number }): ChestGuidanceView {
    const dx = ch.x - player.x, dy = ch.y - player.y;
    const distance = Math.hypot(dx, dy);
    const dirX = distance > 1e-9 ? dx / distance : 0;
    const dirY = distance > 1e-9 ? dy / distance : 0;
    const screenX = ch.x - cam.x + viewW / 2, screenY = ch.y - cam.y + viewH / 2;
    const onScreen = screenX >= 0 && screenX <= viewW && screenY >= 0 && screenY <= viewH;
    // Project along the player→chest screen ray until it meets the safe-edge rectangle.
    // Clamping the two axes independently would pin an off-axis target to a corner and
    // show the wrong direction on the edge marker.
    const centerX = viewW / 2, centerY = viewH / 2;
    const vx = screenX - centerX, vy = screenY - centerY;
    const marginX = Math.min(40, viewW / 2), marginY = Math.min(40, viewH / 2);
    let t = 1;
    if (vx > 1e-9) t = Math.min(t, (viewW - marginX - centerX) / vx);
    else if (vx < -1e-9) t = Math.min(t, (marginX - centerX) / vx);
    if (vy > 1e-9) t = Math.min(t, (viewH - marginY - centerY) / vy);
    else if (vy < -1e-9) t = Math.min(t, (marginY - centerY) / vy);
    t = clamp(t, 0, 1);
    const edgeX = centerX + vx * t, edgeY = centerY + vy * t;
    return {
      chestId: ch.chestId, x: ch.x, y: ch.y, playerX: player.x, playerY: player.y,
      dx, dy, distance, dirX, dirY, onScreen, offscreen: !onScreen,
      screenX, screenY, edgeX, edgeY,
    };
  }
  function snapshot(): RunSnapshot {
    const cam = camera();
    const ev = events.splice(0, events.length);
    const enemyViews: EnemyView[] = [];
    for (const e of enemies) {
      if (e.dead) continue;
      const sts: string[] = [];
      if (time < e.slowUntil) sts.push('slow');
      if (time < e.stunUntil) sts.push('stun');
      if (time < e.vulnUntil) sts.push('vulnerable');
      if (time < e.hasteUntil) sts.push('haste');
      if (e.mode === 'windup' || e.mode === 'dash') sts.push('charging');
      const v: EnemyView = {
        id: e.id, typeId: e.typeId, category: e.category, x: e.x, y: e.y, radius: e.radius, hp: Math.max(0, e.hp), maxHp: e.maxHp,
        speed: e.speed, facing: { x: e.facingX, y: e.facingY }, hitFlash: e.hitFlash, statuses: sts, spawnAge: e.age,
      };
      if (e.enhanced) v.enhanced = true;
      enemyViews.push(v);
    }
    const projViews: ProjectileView[] = projectiles.filter(p => !p.dead).map(p => ({ id: p.id, owner: p.owner, kind: p.kind, x: p.x, y: p.y, radius: p.radius, angle: p.angle }));
    const pickupViews: PickupView[] = pickups.filter(p => !p.dead).map(p => ({ id: p.id, typeId: p.typeId, x: p.x, y: p.y, radius: p.radius }));
    const zoneViews: ZoneView[] = zones.filter(z => !z.dead).map(z => {
      const v: ZoneView = {
        id: z.id, kind: z.kind, x: z.x, y: z.y, radius: z.radius, angle: z.angle, length: z.length, width: z.width,
        owner: z.owner, age: z.age, ttl: z.ttl,
      };
      // Copy only plain serializable geometry primitives: the snapshot never exposes ZoneState.data.
      const d = z.data as { shape?: unknown; halfAngle?: unknown; fullCircle?: unknown; instant?: unknown } | undefined;
      if (d) {
        if (d.shape === 'circle' || d.shape === 'cone') v.shape = d.shape;
        if (typeof d.halfAngle === 'number' && Number.isFinite(d.halfAngle)) v.halfAngle = d.halfAngle;
        if (typeof d.fullCircle === 'boolean') v.fullCircle = d.fullCircle;
        if (typeof d.instant === 'boolean') v.instant = d.instant;
      }
      return v;
    });
    const obstacleViews: ObstacleView[] = obstacles.filter(o => !o.dead).map(o => ({
      id: o.id, typeId: o.typeId, x: o.x, y: o.y, w: o.w, h: o.h, r: o.r,
      hp: o.maxHp > 0 ? Math.max(0, o.hp) : undefined, maxHp: o.maxHp > 0 ? o.maxHp : undefined, active: o.active,
    }));
    const chestViews: ChestView[] = [];
    const chestGuides: ChestGuidanceView[] = [];
    for (const c of chests) {
      if (c.opened) continue;
      const guidance = chestGuidanceFor(c, cam);
      chestViews.push({ id: c.id, chestId: c.chestId, kind: c.kind, x: c.x, y: c.y, radius: c.radius, opened: false, guidance });
      chestGuides.push({ ...guidance });
    }
    const cardViews: UpgradeCardView[] = cards.map(c => ({ key: c.key, kind: c.kind, itemId: c.itemId, title: c.title, subtitle: c.subtitle, description: c.description, tag: c.tag, nextLevel: c.nextLevel }));
    const pv: PlayerView = {
      x: player.x, y: player.y, radius: player.radius, hp: Math.max(0, player.hp), maxHp: player.maxHp, invulnerable: player.invulnerable,
      level: player.level, xp: player.xp, xpNeed: player.xpNeed, facing: { x: player.facingX, y: player.facingY }, moveDir: { x: player.moveX, y: player.moveY },
      moving: player.moving, gold: player.gold, kills: player.kills, resources: { reroll: player.reroll, skip: player.skip, banish: player.banish },
      revives: player.revives,
      weapons: player.weapons.map(w => ({ id: w.id, level: w.level, cooldown: w.cooldown, cooldownMax: weaponCooldownFor(w) })),
      passives: player.passives.map(p => ({ id: p.id, level: p.level })),
      training: { ...player.training },
      stats: { ...player.stats },
    };
    let cr: ChestResultView | null = null;
    if (chestResult) {
      cr = { chestId: chestResult.chestId, kind: chestResult.kind, evolutions: chestResult.evolutions.map(e => ({ ...e })), upgrades: chestResult.upgrades.map(u => ({ ...u })), goldConversions: chestResult.goldConversions, extraText: [...chestResult.extraText] };
    }
    const rv: RunResultView | null = result ? { ...result } : null;
    return {
      status, mode, ended, offer: offer ? { ...offer } : null, endless: endlessState(),
      stageId: stage.id, stageName: stage.name ?? stage.id, mapId: stage.mapId ?? '', heroId, heroName: hero.name ?? heroId,
      time, duration: stage.duration, bossTimer: getBossTimer(), cameraX: cam.x, cameraY: cam.y, world: { width: mapDef.width, height: mapDef.height, infinite: infiniteWorld },
      player: pv, enemies: enemyViews, projectiles: projViews, pickups: pickupViews, zones: zoneViews, obstacles: obstacleViews, chests: chestViews, chestGuides,
      cards: cardViews, rerollCost, skipRefund, pendingUpgrades, chestResult: cr, result: rv, events: ev, announcement,
      adReviveAvailable: status === 'dead-offer' && !usedAdRevive,
    };
  }

  // ------------------------------------------------------------------ debug/test hooks (not used by gameplay)
  function debugGrantXp(amount: number): void {
    if (amount <= 0) return;
    addRawXp(amount);
    if (status === 'running' && pendingUpgrades > 0) openUpgrade();
  }
  function debugGrantWeapon(id: string, level = 1): void { grantWeapon(id, level); rebuildStats(); }
  function debugGrantPassive(id: string, level = 1): void { grantPassive(id, level); rebuildStats(); }
  function debugClearWeapons(): void {
    player.weapons.length = 0;
    for (const p of projectiles) if (p.owner === 'player') p.dead = true;
    for (const z of zones) if (z.owner === 'player') z.dead = true;
    cleanupDead();
  }
  function debugSetTime(seconds: number): void {
    const t = mode === 'endless' ? Math.max(0, seconds) : clamp(seconds, 0, stage.duration);
    time = Math.round(t * 1e6) / 1e6; stepIndex = Math.round(time * 60); spawnCd = 0; nextMercyAt = time + 1;
    for (const ev of timeline) if (ev.at < time - 1e-9) ev.done = true;
  }
  function debugSetPlayerPos(x: number, y: number): void { player.x = clampWorldX(x, player.radius); player.y = clampWorldY(y, player.radius); syncStreamedObstacles(); }
  function debugSpawnEnemy(typeId: string, x?: number, y?: number, opts: { enhanced?: boolean; hp?: number; damage?: number; speed?: number } = {}): number {
    let px = x, py = y;
    if (px === undefined || py === undefined) { const pt = nearPoint(70, 120, 16); px = px ?? pt.x; py = py ?? pt.y; }
    const e = spawnEnemy(typeId, px, py, opts);
    return e ? e.id : -1;
  }
  function debugClearEnemies(): void { enemies.length = 0; }
  function debugKillAllEnemies(): void { for (const e of [...enemies]) if (!e.dead) hitEnemy(e, 1e9, { weaponId: 'debug' }); }
  function debugSpawnChest(kind: 'CHEST01' | 'CHEST02', x?: number, y?: number): number {
    const ch = spawnChest(kind, x ?? player.x + 36, y ?? player.y);
    return ch.id;
  }
  function debugGrantTraining(attributeKey: string, stacks = 1): void {
    const count = Math.max(0, Math.floor(stacks));
    for (let i = 0; i < count; i++) if (!applyTraining(attributeKey)) break;
  }
  function debugAddPickup(typeId: string, x?: number, y?: number, value?: number): number {
    // For ITEM06, value 1 (or default 0) opens CHEST01 and value >= 2 opens CHEST02.
    const v = value ?? (typeId === 'ITEM01' || typeId === 'ITEM02' ? 1 : 0);
    const pk = addPickup(typeId, x ?? player.x, y ?? player.y, v);
    return pk ? pk.id : -1;
  }
  function debugGodMode(on: boolean): void { godMode = on; }
  function debugSetSpawning(on: boolean): void { spawnerEnabled = on; }
  function debugProjectiles(): Record<string, any>[] {
    return projectiles.filter(p => !p.dead && p.owner === 'player').map(p => ({ id: p.id, kind: p.kind, age: p.age, x: p.x, y: p.y, vx: p.vx, vy: p.vy, damage: p.damage, bouncesLeft: p.data.bouncesLeft, hitIds: p.hitIds.length, homing: p.data.homing, returning: p.data.returning, targetId: p.data.targetId, phase: p.data.phase, hitTimes: p.data.hitTimes ? Object.keys(p.data.hitTimes).length : 0, life: p.life }));
  }
  function debugState(): Record<string, any> {
    return { time, stepIndex, status, mode, ended, enemyCount: enemies.length, projectileCount: projectiles.length, zoneCount: zones.length, pickupCount: pickups.length, chestCount: chests.length, obstacleCount: obstacles.length, streamedObstacleCount: obstacles.filter(o => o.streamed).length, scheduledCount: scheduled.length, pendingUpgrades, cardCount: cards.length, nextItem05Use, spawnCd, adReviveOffered, usedRevive, usedAdRevive, godMode, curseDelta };
  }

  // ------------------------------------------------------------------ initialization
  rebuildStats();
  player.maxHp = maxHpNow();
  player.hp = player.maxHp;
  player.revives = player.stats.revival;
  player.xpNeed = xpNeedFor(1);
  const startWeapon = opts.startingWeapon !== undefined ? opts.startingWeapon : hero.startingWeapon;
  if (startWeapon) grantWeapon(startWeapon, 1);
  rebuildStats();
  for (const t of stage.eliteTimes ?? []) timeline.push({ at: t, kind: 'elite', done: false });
  if (stage.enhancedEliteTime > 0) timeline.push({ at: stage.enhancedEliteTime, kind: 'enhanced-elite', typeId: stage.eliteId, done: false });
  if (stage.chestTime > 0) timeline.push({ at: stage.chestTime, kind: 'chest', done: false });
  if (stage.bossId && stage.bossTime > 0) timeline.push({ at: stage.bossTime, kind: 'boss', typeId: stage.bossId, done: false });
  for (const sc of stage.scripted ?? []) {
    const n = sc.ids.length; if (n === 0) continue;
    for (let i = 0; i < n; i++) timeline.push({ at: sc.from + ((sc.to - sc.from) * i) / n, kind: 'scripted', typeId: sc.ids[i], done: false });
  }
  timeline.sort((a, b) => a.at - b.at);
  syncStreamedObstacles();

  const handle: SimulationHandle = {
    seed: opts.seed, tick, snapshot, chooseCard, reroll, skip, banish, confirmChest, applyAdRevive, giveUpDeathOffer, markResultSaved,
    endRun, continueEndless, debugGrantTraining,
    debugGrantXp, debugGrantWeapon, debugGrantPassive, debugClearWeapons, debugSetTime, debugSetPlayerPos, debugSpawnEnemy,
    debugClearEnemies, debugKillAllEnemies, debugSpawnChest, debugGodMode, debugSetSpawning, debugProjectiles, debugAddPickup, debugState,
  };
  return handle;
}
