/** Shared public types for the real-browser autoplay driver. Observation types are read-only views of __TIME_SURVIVAL__. */

export interface Vec2 { x: number; y: number }

export interface ViewportState {
  cssWidth: number;
  cssHeight: number;
  /** Logical viewport width (720 in portrait) and dynamic logical height (960..1900). */
  width: number;
  height: number;
  scale: number;
  safeTop: number;
  safeBottom: number;
  presented: boolean;
  /** Optional explicit canvas offsets (CanvasApp currently derives these; supported when exposed). */
  offsetX?: number;
  offsetY?: number;
}

export interface HitRegion {
  id: string;
  x: number;
  y: number;
  w: number;
  h: number;
  cx: number;
  cy: number;
}

export type RunStatus = 'running' | 'upgrade' | 'chest' | 'dead-offer' | 'victory' | 'failed';

export interface AppPlayerState {
  hp: number;
  maxHp: number;
  x: number;
  y: number;
  level: number;
}

export interface AppState {
  ready: boolean;
  bootDone?: boolean;
  ui: string | null;
  mode: string | null;
  modal: string | null;
  modalVariant?: string | null;
  phase?: string;
  runStatus?: RunStatus | string | null;
  time?: number | null;
  enemies?: number;
  player?: AppPlayerState | null;
  gold?: number;
  level?: number | null;
  kills?: number | null;
  chest?: boolean;
  cards?: number;
  deathOffer?: boolean;
  loading?: { stageId?: string; heroId?: string; origin?: string; error?: string | null; [key: string]: unknown } | null;
  error?: string | null;
  viewport: ViewportState;
  stageId?: string | null;
  heroId?: string | null;
  revision?: number;
  [key: string]: unknown;
}

export interface ObservedPlayer {
  x: number; y: number; radius: number;
  hp: number; maxHp: number; invulnerable?: number;
  level: number; xp?: number; xpNeed?: number;
  moving?: boolean;
  facing?: Vec2;
  moveDir?: Vec2;
  resources?: { reroll: number; skip: number; banish: number };
  revives?: number;
  weapons?: { id: string; level: number; cooldown?: number; cooldownMax?: number }[];
  passives?: { id: string; level: number }[];
  stats?: Record<string, number>;
}

export interface ObservedEnemy {
  id: number; typeId: string; category?: 'normal' | 'elite' | 'boss';
  x: number; y: number; radius: number;
  hp?: number; maxHp?: number; speed?: number;
  facing?: Vec2; hitFlash?: number;
  statuses?: string[];
  enhanced?: boolean; spawnAge?: number;
}

export interface ObservedProjectile {
  id: number; owner?: 'player' | 'enemy'; kind?: string;
  x: number; y: number; radius: number; angle?: number;
}

export interface ObservedPickup { id: number; typeId: string; x: number; y: number; radius?: number }

export interface ObservedZone {
  id: number; kind?: string; x: number; y: number; radius: number;
  angle?: number; length?: number; width?: number;
  owner?: 'player' | 'enemy'; age?: number; ttl?: number;
  shape?: 'circle' | 'cone'; halfAngle?: number; fullCircle?: boolean; instant?: boolean;
}

export interface ObservedObstacle {
  id: number; typeId?: string; x: number; y: number; w?: number; h?: number; r?: number;
  hp?: number; maxHp?: number; active?: boolean;
}

export interface ObservedChest {
  id: number; chestId?: string; kind: 'CHEST01' | 'CHEST02' | string;
  x: number; y: number; radius: number; opened: boolean;
}

export interface ObservedCard {
  key: string; kind: 'weapon' | 'passive' | 'heal' | 'gold' | string;
  itemId: string | null; title: string; subtitle?: string; description?: string;
  tag?: 'new' | 'upgrade' | 'fallback' | string; nextLevel?: number | null;
}

export interface ObservedResult {
  outcome: 'victory' | 'failed' | string;
  timeSurvived?: number; duration?: number; kills?: number; level?: number;
  earnedGold?: number; totalGold?: number; heroId?: string; stageId?: string;
  usedRevive?: boolean; usedAdRevive?: boolean;
}

/** JSON-safe copy of the simulation's latest snapshot. Never mutate it. */
export interface BattleObservation {
  status?: RunStatus | string;
  time?: number;
  duration?: number;
  bossTimer?: number;
  world?: { width: number; height: number };
  cameraX?: number; cameraY?: number;
  player?: ObservedPlayer | null;
  enemies?: ObservedEnemy[];
  projectiles?: ObservedProjectile[];
  pickups?: ObservedPickup[];
  zones?: ObservedZone[];
  obstacles?: ObservedObstacle[];
  chests?: ObservedChest[];
  cards?: ObservedCard[];
  pendingUpgrades?: number;
  rerollCost?: number;
  skipRefund?: number;
  chestResult?: unknown;
  result?: ObservedResult | null;
  [key: string]: unknown;
}

export interface TimeSurvivalHook {
  version?: number;
  getState(): AppState;
  getHitRegions(): HitRegion[];
  /** Lead-owned read-only observation (deep copy of app.snap). Optional so transport can degrade to getState for quick tests. */
  getObservation?(): BattleObservation | { snapshot?: BattleObservation; battle?: BattleObservation } | null;
  getDebug?(): unknown;
}
