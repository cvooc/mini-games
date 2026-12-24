/**
 * Audio event contract for the time-survival game (doc 19 §5.2 / §7).
 * Pure types + key tables; no platform or content behaviour lives here.
 * Stable keys only: callers map gameplay/UI semantics onto these events.
 */

export const SCREEN_IDS = [
  'UI01', 'UI02', 'UI03', 'UI04', 'UI05', 'UI06', 'UI07', 'UI08', 'UI09',
  'UI10', 'UI11', 'UI12', 'UI13', 'UI14', 'UI15', 'UI16', 'UI17', 'UI18',
] as const;
export type ScreenId = (typeof SCREEN_IDS)[number];

export const MAP_IDS = ['M01', 'M02', 'M03'] as const;
export type MapId = (typeof MAP_IDS)[number];
export type ResultOutcome = 'victory' | 'defeat';

export const WEAPON_SOURCE_IDS = [
  'W01', 'W02', 'W03', 'W04', 'W05', 'W06', 'W07', 'W08', 'W09', 'W10',
  'W11', 'W12', 'W13', 'W14', 'W15', 'W16', 'W17',
  'WE01', 'WE02', 'WE03', 'WE04', 'WE05', 'WE06', 'WE07', 'WE08', 'WE09', 'WE10',
  'WE11', 'WE12', 'WE13', 'WE14', 'WE15', 'WE16', 'WE17',
] as const;
export type WeaponSourceId = (typeof WEAPON_SOURCE_IDS)[number];

/** Optional skin selection; only W10/WE10 have distinct A/B voicings (doc 19 §5.2). */
export type WeaponSkinId = 'SKIN_W10_A' | 'SKIN_W10_B';

export const SPECIAL_SOURCE_IDS = ['SI01', 'SI02', 'SI03', 'SI04'] as const;
export type SpecialSourceId = (typeof SPECIAL_SOURCE_IDS)[number];

export const ENEMY_IDS = [
  'E01', 'E02', 'E03', 'E04', 'E05', 'E06', 'E07', 'E08', 'E09', 'E10', 'E11', 'E12',
  'EL01', 'EL02', 'EL03', 'B01', 'B02', 'B03',
] as const;
export type EnemyId = (typeof ENEMY_IDS)[number];

export const ITEM_IDS = ['ITEM01', 'ITEM02', 'ITEM03', 'ITEM04', 'ITEM05'] as const;
export type ItemId = (typeof ITEM_IDS)[number];
export const CHEST_IDS = ['CHEST01', 'CHEST02'] as const;
export type ChestId = (typeof CHEST_IDS)[number];
export const MAP_OBJECT_IDS = ['MO01', 'MO02', 'MO03', 'MO04'] as const;
export type MapObjectId = (typeof MAP_OBJECT_IDS)[number];

export const WARNING_EVENT_KEYS = [
  'WARN_DANGER', 'WARN_CHARGE', 'WARN_RING', 'WARN_TELEPORT', 'WARN_SUMMON',
  'WARN_ARRIVAL', 'WARN_CHEST', 'WARN_COUNTDOWN',
] as const;
export type WarningEventKey = (typeof WARNING_EVENT_KEYS)[number];

export const UI_EVENT_KEYS = [
  'UI_TAP', 'UI_CONFIRM', 'UI_CANCEL', 'UI_OPEN', 'UI_CLOSE', 'UI_TOGGLE',
  'UI_ERROR', 'UI_REWARD', 'UI_ACHIEVEMENT', 'UI_PURCHASE',
] as const;
export type UiEventKey = (typeof UI_EVENT_KEYS)[number];

export const LEVEL_EVENT_KEYS = ['LVL_UP', 'LVL_PICK', 'LVL_REROLL', 'LVL_SKIP', 'LVL_BANISH'] as const;
export type LevelEventKey = (typeof LEVEL_EVENT_KEYS)[number];

export const WEAPON_SFX_KEYS = ['WPN_CAST', 'WPN_HIT', 'WPN_LOOP_START', 'WPN_LOOP_STOP'] as const;
export type WeaponSfxKey = (typeof WEAPON_SFX_KEYS)[number];
export const ENEMY_SFX_KEYS = [
  'ENM_TELEGRAPH', 'ENM_ATTACK', 'ENM_HIT', 'ENM_DEATH', 'ENM_AURA_START',
  'ENM_AURA_STOP', 'ENM_PHASE',
] as const;
export type EnemySfxKey = (typeof ENEMY_SFX_KEYS)[number];
export const PLAYER_SFX_KEYS = ['PLAYER_HURT', 'PLAYER_REVIVE'] as const;
export const PICKUP_SFX_KEYS = ['PICKUP_XP', 'PICKUP_GOLD', 'PICKUP_ITEM'] as const;
export const CHEST_SFX_KEYS = ['CHEST_SPAWN', 'CHEST_OPEN', 'CHEST_EVOLVE'] as const;
export const WORLD_SFX_KEYS = ['WORLD_HIT', 'WORLD_BREAK', 'WORLD_USE'] as const;
export const SPECIAL_SFX_KEYS = ['SI_TRIGGER'] as const;

export const MUSIC_EVENT_KEYS = [
  'BGM_MAIN', 'BGM_M01', 'BGM_M02', 'BGM_M03', 'AMB_MAIN', 'AMB_M01', 'AMB_M02', 'AMB_M03',
  'STG_VICTORY', 'STG_DEFEAT',
] as const;
export type MusicEventKey = (typeof MUSIC_EVENT_KEYS)[number];
export type BgmEventKey = 'BGM_MAIN' | 'BGM_M01' | 'BGM_M02' | 'BGM_M03';
export type AmbienceEventKey = 'AMB_MAIN' | 'AMB_M01' | 'AMB_M02' | 'AMB_M03';
export type StingEventKey = 'STG_VICTORY' | 'STG_DEFEAT';

/** Every stable cue key in one list (coverage tests walk this). */
export const AUDIO_EVENT_KEYS = [
  ...WEAPON_SFX_KEYS, ...SPECIAL_SFX_KEYS, ...ENEMY_SFX_KEYS, ...WARNING_EVENT_KEYS,
  ...PLAYER_SFX_KEYS, ...PICKUP_SFX_KEYS, ...CHEST_SFX_KEYS, ...WORLD_SFX_KEYS,
  ...UI_EVENT_KEYS, ...LEVEL_EVENT_KEYS, ...MUSIC_EVENT_KEYS,
] as const;
export type AudioEventKey = (typeof AUDIO_EVENT_KEYS)[number];

// ---- Event union: required content IDs stay typed, optional tuning fields are permissive ----

export interface WeaponSfxEvent {
  key: 'WPN_CAST' | 'WPN_HIT';
  sourceId: WeaponSourceId;
  skinId?: WeaponSkinId;
}
export interface WeaponLoopStartEvent {
  key: 'WPN_LOOP_START';
  sourceId: WeaponSourceId;
  skinId?: WeaponSkinId;
  instanceId: string;
}
export interface WeaponLoopStopEvent {
  key: 'WPN_LOOP_STOP';
  sourceId?: WeaponSourceId;
  skinId?: WeaponSkinId;
  instanceId: string;
}
export interface SpecialTriggerEvent {
  key: 'SI_TRIGGER';
  sourceId: SpecialSourceId;
}
export interface EnemySfxEvent {
  key: Exclude<EnemySfxKey, 'ENM_PHASE'>;
  enemyId: EnemyId;
  phase?: number;
}
export interface EnemyPhaseEvent {
  key: 'ENM_PHASE';
  enemyId: EnemyId;
  /** Optional phase index (0-based) used by elite/boss recipes to vary the usable telegraph layer. */
  phase?: number;
}
export interface WarningSfxEvent {
  key: WarningEventKey;
  sourceId?: string;
  ringIndex?: number;
  phase?: number;
}
export interface PlayerSfxEvent { key: 'PLAYER_HURT' | 'PLAYER_REVIVE'; }
export interface PickupSfxEvent { key: 'PICKUP_XP' | 'PICKUP_GOLD'; }
export interface ItemPickupEvent { key: 'PICKUP_ITEM'; itemId: ItemId; }
export interface ChestSfxEvent { key: 'CHEST_SPAWN' | 'CHEST_OPEN' | 'CHEST_EVOLVE'; chestId?: ChestId; }
export interface WorldSfxEvent { key: 'WORLD_HIT' | 'WORLD_BREAK' | 'WORLD_USE'; objectId: MapObjectId; }
export interface UiSfxEvent {
  key: Exclude<UiEventKey, 'UI_TOGGLE'>;
}
export interface UiToggleEvent { key: 'UI_TOGGLE'; on: boolean; }
export interface LevelSfxEvent {
  key: LevelEventKey;
}
export interface MusicSfxEvent { key: MusicEventKey; }

export type AudioEvent =
  | WeaponSfxEvent
  | WeaponLoopStartEvent
  | WeaponLoopStopEvent
  | SpecialTriggerEvent
  | EnemySfxEvent
  | EnemyPhaseEvent
  | WarningSfxEvent
  | PlayerSfxEvent
  | PickupSfxEvent
  | ItemPickupEvent
  | ChestSfxEvent
  | WorldSfxEvent
  | UiSfxEvent
  | UiToggleEvent
  | LevelSfxEvent
  | MusicSfxEvent;

export interface ShowScreenOptions {
  /** Required only while inside a run zone (UI13–UI16); defaults to the last map or M01. */
  mapId?: MapId;
  /** Result screen music choice (UI17); defaults to victory. */
  outcome?: ResultOutcome;
}

/** Priority classes: 0 warning, 1 enemy windup/attack, 2 enemy feedback, 3 player weapon, 4 feedback/UI, 5 music. */
export type AudioPriority = 0 | 1 | 2 | 3 | 4 | 5;

/** Generic priority rule by event key family (doc 19 §7). */
export function priorityOfEventKey(key: string): AudioPriority {
  if (key.startsWith('WARN_')) return 0;
  if (key === 'ENM_TELEGRAPH' || key === 'ENM_ATTACK') return 1;
  if (key.startsWith('ENM_')) return 2;
  if (key.startsWith('WPN_') || key === 'SI_TRIGGER') return 3;
  if (key.startsWith('BGM_') || key.startsWith('AMB_') || key.startsWith('STG_')) return 5;
  return 4;
}

export function isMusicEventKey(key: string): key is MusicEventKey {
  return (MUSIC_EVENT_KEYS as readonly string[]).includes(key);
}

export function isBgmEventKey(key: string): key is BgmEventKey {
  return key === 'BGM_MAIN' || key === 'BGM_M01' || key === 'BGM_M02' || key === 'BGM_M03';
}

export function isAmbienceEventKey(key: string): key is AmbienceEventKey {
  return key === 'AMB_MAIN' || key === 'AMB_M01' || key === 'AMB_M02' || key === 'AMB_M03';
}

export function isStingEventKey(key: string): key is StingEventKey {
  return key === 'STG_VICTORY' || key === 'STG_DEFEAT';
}
