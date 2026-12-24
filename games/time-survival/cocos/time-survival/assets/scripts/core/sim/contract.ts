/** Public headless run-simulation contract (owned by the lead; implementation in ./). */
export type Vec2 = { x: number; y: number };
export type RunStatus = 'running' | 'upgrade' | 'chest' | 'dead-offer' | 'victory' | 'failed';

export interface MoveInput { x: number; y: number; }

/** Canonical normalized run-start attribute keys (same units as MetaRuntime's AttrMap). */
export type StartingAttributeKey =
  | 'ATTR_MAX_HP' | 'ATTR_RECOVERY' | 'ATTR_ARMOR' | 'ATTR_MOVE_SPEED'
  | 'ATTR_MIGHT' | 'ATTR_AREA' | 'ATTR_PROJECTILE_SPEED' | 'ATTR_DURATION'
  | 'ATTR_AMOUNT' | 'ATTR_COOLDOWN' | 'ATTR_LUCK' | 'ATTR_XP_GAIN'
  | 'ATTR_GREED' | 'ATTR_CURSE' | 'ATTR_PICKUP_RADIUS' | 'ATTR_REVIVAL';
/** Read-only snapshot of all 16 ATTR_* run-start values. */
export type StartingAttributes = Readonly<Record<StartingAttributeKey, number>>;

/** `training` is a generic in-run attribute card; it never changes hero weapon/passive pools. */
export type UpgradeCardKind = 'weapon' | 'passive' | 'training' | 'heal' | 'gold';
export interface UpgradeCardView {
  key: string;
  kind: UpgradeCardKind;
  itemId: string | null;
  title: string;
  subtitle: string;
  description: string;
  tag: 'new' | 'upgrade' | 'fallback';
  nextLevel: number | null;
}

export interface ChestResultView {
  chestId: string;
  kind: 'CHEST01' | 'CHEST02';
  evolutions: { from: string; to: string; title: string }[];
  upgrades: { itemId: string; title: string; level: number }[];
  goldConversions: number;
  extraText: string[];
}

export interface RunResultView {
  outcome: 'victory' | 'failed';
  mode: RunMode;
  timeSurvived: number;
  duration: number;
  kills: number;
  level: number;
  earnedGold: number;
  totalGold: number; // earned + rewards before account multipliers
  heroId: string;
  stageId: string;
  usedRevive: boolean;
  usedAdRevive: boolean;
  elapsedMs?: number;
  endlessTime?: number;
}

export interface RunEventView {
  id: number;
  type: 'hit' | 'player-hit' | 'enemy-death' | 'elite-death' | 'boss-death' | 'pickup' | 'level-up' | 'chest' | 'evolve' | 'weapon-fire' | 'explosion' | 'heal' | 'victory' | 'failed' | 'revive' | 'stage-event';
  x: number; y: number;
  amount?: number;
  key?: string;
  heavy?: boolean;
  radius?: number;
}

export interface PlayerView {
  x: number; y: number; radius: number;
  hp: number; maxHp: number; invulnerable: number;
  level: number; xp: number; xpNeed: number;
  facing: Vec2; moveDir: Vec2; moving: boolean;
  gold: number; kills: number;
  resources: { reroll: number; skip: number; banish: number };
  revives: number;
  weapons: { id: string; level: number; cooldown: number; cooldownMax: number }[];
  passives: { id: string; level: number }[];
  /** Stacks of generic training cards by ATTR_* key. */
  training: Record<string, number>;
  stats: Record<string, number>;
}

export interface EnemyView {
  id: number; typeId: string; category: 'normal' | 'elite' | 'boss';
  x: number; y: number; radius: number; hp: number; maxHp: number; speed: number;
  facing: Vec2; hitFlash: number; statuses: string[];
  enhanced?: boolean; spawnAge?: number;
}
export interface ProjectileView { id: number; owner: 'player' | 'enemy'; kind: string; x: number; y: number; radius: number; angle?: number; }
export interface PickupView { id: number; typeId: string; x: number; y: number; radius: number; }
/** Serializable geometry for an instantaneous attack snapshot. Other zones keep their legacy kind/age/ttl shape and omit these fields. */
export interface ZoneView {
  id: number; kind: string; x: number; y: number; radius: number;
  /** For shape='cone', the centre direction in radians (atan2(dy, dx), screen coords); 0 for a full circle. */
  angle?: number; length?: number; width?: number; owner: 'player' | 'enemy'; age: number; ttl: number;
  /** Render geometry of an instantaneous hit; untouched by legacy/time-based zones. */
  shape?: 'circle' | 'cone';
  /** Half of the angular span, in radians (full circle = PI). */
  halfAngle?: number;
  fullCircle?: boolean;
  instant?: boolean;
}
export interface ObstacleView { id: number; typeId: 'MO01' | 'MO02' | 'MO03' | 'MO04' | 'obstacle'; x: number; y: number; w: number; h: number; r: number; hp?: number; maxHp?: number; active?: boolean; }
export type RunMode = 'stage' | 'endless';
export interface EndlessView {
  active: boolean; elapsed: number; cycle: number; targetAlive: number;
  strengthHp: number; strengthDamage: number;
}
/** Direction and screen-edge guide for a still-unopened chest; coordinates use the 720x1280 logical viewport. */
export interface ChestGuidanceView {
  chestId: string; x: number; y: number; playerX: number; playerY: number;
  dx: number; dy: number; distance: number; dirX: number; dirY: number;
  onScreen: boolean; offscreen: boolean;
  screenX: number; screenY: number; edgeX: number; edgeY: number;
}
export interface ChestView { id: number; chestId: string; kind: 'CHEST01' | 'CHEST02'; x: number; y: number; radius: number; opened: boolean; guidance?: ChestGuidanceView; }
export interface VictoryOfferView { kind: 'victory'; canEnd: true; canContinueEndless: true; }

export interface RunSnapshot {
  status: RunStatus;
  mode: RunMode;
  ended: boolean;
  offer: VictoryOfferView | null;
  endless: EndlessView;
  stageId: string; stageName: string; mapId: string; heroId: string; heroName: string;
  time: number; duration: number; bossTimer: number;
  cameraX: number; cameraY: number;
  world: { width: number; height: number; infinite: boolean };
  player: PlayerView;
  enemies: EnemyView[];
  projectiles: ProjectileView[];
  pickups: PickupView[];
  zones: ZoneView[];
  obstacles: ObstacleView[];
  chests: ChestView[];
  chestGuides: ChestGuidanceView[];
  cards: UpgradeCardView[];
  rerollCost: number; skipRefund: number;
  pendingUpgrades: number;
  chestResult: ChestResultView | null;
  result: RunResultView | null;
  events: RunEventView[];
  announcement: string | null;
  adReviveAvailable: boolean;
}

export interface RunSimulation {
  readonly seed: number;
  /** Advance exactly one 1/60 s logic tick when status === 'running'. */
  tick(input: MoveInput): void;
  snapshot(): RunSnapshot;
  chooseCard(key: string): void;
  reroll(): void;
  skip(): void;
  banish(key: string): void;
  confirmChest(): void;
  /** Called only after AD01 reward has been durably saved; resumes without resetting timeline. */
  applyAdRevive(): void;
  giveUpDeathOffer(): void;
  markResultSaved(totalGold: number): void;
  /** Choose to finish after reaching the time limit; keeps the victory snapshot for settlement. */
  endRun(): void;
  /** After a time-limit victory, continue in escalating endless mode from the same run state. */
  continueEndless(): void;
  /** Deterministic tuning/test hook for the shared training pool. */
  debugGrantTraining(attributeKey: string, stacks?: number): void;
}
