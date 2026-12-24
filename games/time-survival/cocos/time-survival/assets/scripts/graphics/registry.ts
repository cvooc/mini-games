/** Stable visual key -> query_id / scale / anchor / layer / motion profile bindings. Pure data, no row_id, no branches on content IDs. */
import type { AnchorKind, PaintLayer } from './contract';
import type { HeroMotionKey } from './motion/hero-profiles';
import type { SpriteStore } from './atlas';

export type MassClass = 'light' | 'normal' | 'heavy' | 'boss';
export interface VisualBinding {
  readonly key: string;
  readonly queryId: string;
  /** Battlefield integer scale or UI slot scale; never render-only fractional scales for units. */
  readonly scale: number;
  readonly anchor: AnchorKind;
  readonly layer: PaintLayer;
  readonly motionProfile?: HeroMotionKey;
  readonly mass?: MassClass;
  readonly aliases?: readonly string[];
}

function binding(key: string, queryId: string, scale: number, anchor: AnchorKind, layer: PaintLayer, extra: Partial<VisualBinding> = {}): VisualBinding {
  return Object.freeze({ key, queryId, scale, anchor, layer, ...extra, aliases: Object.freeze([...(extra.aliases ?? []), queryId]) });
}

// ---------------------------------------------------------------------------
// Atlas-backed catalog bindings (docs/14). Values below are the single source
// for runtime manifest generation and all UI/binding lookups. No row_id here.
// ---------------------------------------------------------------------------

const WEAPON_SPECS: readonly (readonly [key: string, queryId: string])[] = [
  ['W01', 'weapon_w01_lantern'], ['WE01', 'weapon_we01_everlantern'],
  ['W02', 'weapon_w02_coin_dart'], ['WE02', 'weapon_we02_thousand_coin_rain'],
  ['W03', 'weapon_w03_soul_bell'], ['WE03', 'weapon_we03_dustless_bell'],
  ['W04', 'weapon_w04_peach_sword'], ['WE04', 'weapon_we04_night_breaker'],
  ['W05', 'weapon_w05_censer'], ['WE05', 'weapon_we05_ten_mile_incense'],
  ['W06', 'weapon_w06_paper_crane'], ['WE06', 'weapon_we06_crane_return'],
  ['W07', 'weapon_w07_ink_ward'], ['WE07', 'weapon_we07_ink_sea'],
  ['W08', 'weapon_w08_firecracker'], ['WE08', 'weapon_we08_thunder_fire'],
  ['W09', 'weapon_w09_flying_sword'], ['WE09', 'weapon_we09_myriad_sword_tenet'],
  ['W10A', 'weapon_w10a_machine_gun'], ['WE10A', 'weapon_we10a_bullet_storm'],
  ['W10B', 'weapon_w10b_flying_needle'], ['WE10B', 'weapon_we10b_pear_needle_rain'],
  ['W11', 'weapon_w11_shotgun'], ['WE11', 'weapon_we11_storm_shotgun'],
  ['W12', 'weapon_w12_sniper'], ['WE12', 'weapon_we12_star_piercer'],
  ['W13', 'weapon_w13_cannon'], ['WE13', 'weapon_we13_repeating_cannon'],
  ['W14', 'weapon_w14_laser_gun'], ['WE14', 'weapon_we14_light_wheel'],
  ['W15', 'weapon_w15_hook_spear'], ['WE15', 'weapon_we15_chain_traction'],
  ['W16', 'weapon_w16_machine_turret'], ['WE16', 'weapon_we16_heavy_turret'],
  ['W17', 'weapon_w17_rocket_launcher'], ['WE17', 'weapon_we17_saturation_strike'],
];

const PASSIVE_SPECS: readonly (readonly [key: string, queryId: string])[] = [
  ['P01', 'passive_p01_candle_wick'], ['P02', 'passive_p02_wind_chime'],
  ['P03', 'passive_p03_tuning_mallet'], ['P04', 'passive_p04_cinnabar'],
  ['P05', 'passive_p05_long_incense'], ['P06', 'passive_p06_paper_fuse'],
  ['P07', 'passive_p07_inkstone'], ['P08', 'passive_p08_oil_pot'],
  ['SI01', 'card_si01_sword_momentum'], ['SI02', 'card_si02_sword_domain'],
  ['SI03', 'card_si03_sword_speed'], ['SI04', 'card_si04_sword_heart'],
];

const UPGRADE_SPECS: readonly (readonly [key: string, queryId: string])[] = [
  ['U01', 'upgrade01_eternal_lamp_oil'], ['U02', 'upgrade02_spring_revival'],
  ['U03', 'upgrade03_paper_talisman'], ['U04', 'upgrade04_night_walking_boots'],
  ['U05', 'upgrade05_finger_flame'], ['U06', 'upgrade06_wide_paper_lampshade'],
  ['U07', 'upgrade07_wind_listening_ear'], ['U08', 'upgrade08_calming_incense'],
  ['U09', 'upgrade09_fate_spark_ring'], ['U10', 'upgrade10_coin_lamp_bowl'],
  ['U11', 'upgrade11_wick_continuation'], ['U12', 'upgrade12_bitter_night_tea'],
];

const ACHIEVEMENT_SPECS: readonly (readonly [key: string, queryId: string])[] = [
  ['A01', 'ach_a01_first_dawn'], ['A02', 'ach_a02_hundred_eyes_ended'],
  ['A03', 'ach_a03_spark_on_wick'], ['A04', 'ach_a04_third_watch_awake'],
  ['A05', 'ach_a05_mid_graveyard_fog'], ['A06', 'ach_a06_mountain_imp_slain'],
  ['A07', 'ach_a07_break_three_banes'], ['A08', 'ach_a08_graveyard_dawn'],
  ['A09', 'ach_a09_twin_lanterns_bright'], ['A10', 'ach_a10_five_relics'],
  ['A11', 'ach_a11_unscathed_vigil'], ['A12', 'ach_a12_lamp_relit'],
  ['A13', 'ach_a13_hairline_dawn'], ['A14', 'ach_a14_shadows_dispelled'],
  ['A15', 'ach_a15_mountain_imp_calm'], ['A16', 'ach_a16_faceless_high_crown'],
  ['A17', 'ach_a17_bell_triple_ring'], ['A18', 'ach_a18_three_thunders'],
  ['A19', 'ach_a19_thousand_evils_retreat'], ['A20', 'ach_a20_plain_lantern_vigil'],
  ['A21', 'ach_a21_one_weapon_apex'], ['A22', 'ach_a22_incense_cloud'],
  ['A23', 'ach_a23_three_lamps_alight'], ['A24', 'ach_a24_bell_tower_daybreak'],
  ['A25', 'ach_a25_three_weapons_summit'], ['A26', 'ach_a26_choice_crossroads'],
  ['A27', 'ach_a27_alley_find'], ['A28', 'ach_a28_will_o_wisp_way'],
  ['A29', 'ach_a29_clocktower_tracks'], ['A30', 'ach_a30_old_lamp_rekindled'],
  ['A31', 'ach_a31_votive_reply'], ['A32', 'ach_a32_sky_lantern_gift'],
  ['A33', 'ach_a33_ten_thousand_lamp_oil'], ['A34', 'ach_a34_lanterns_fill_alley'],
  ['A35', 'ach_a35_bell_echo'], ['A36', 'ach_a36_everlasting_lightwheel'],
];

export const UI_ICON_IDS: readonly string[] = Object.freeze([
  'ui_title_emblem', 'ui_pause', 'ui_resume', 'ui_settings', 'ui_help', 'ui_back', 'ui_close', 'ui_confirm',
  'ui_lock', 'ui_arrow_right', 'ui_arrow_up', 'ui_home', 'ui_codex', 'ui_achievement_scroll',
  'ui_achievement_seal', 'ui_achievement_trophy', 'ui_stats', 'ui_profile', 'ui_manual', 'ui_music',
  'ui_sfx', 'ui_sfx_muted', 'ui_coin', 'ui_revive', 'ui_heart', 'ui_reroll', 'ui_skip', 'ui_banish',
  'ui_weapon_slot', 'ui_passive_slot', 'ui_evolvable', 'ui_treasure_chest', 'ui_timer', 'ui_hero',
  'ui_growth', 'ui_map', 'ui_boss_warning', 'ui_new_unlock',
]);
export const TERRAIN_ICON_IDS: readonly string[] = Object.freeze([
  'world_m01_ground_wet_slab', 'world_m01_wall_gray_brick', 'world_m01_roof_dark_tile',
  'world_m02_ground_grass', 'world_m02_ground_earth', 'world_m03_ground_wood',
  'world_m03_wall_bronze_green', 'world_m03_void_shaft',
]);
export const WEAPON_ICON_IDS: readonly string[] = Object.freeze(WEAPON_SPECS.map(([, id]) => id));
export const PASSIVE_ICON_IDS: readonly string[] = Object.freeze(PASSIVE_SPECS.map(([, id]) => id));
export const UPGRADE_ICON_IDS: readonly string[] = Object.freeze(UPGRADE_SPECS.map(([, id]) => id));
export const ACHIEVEMENT_ICON_IDS: readonly string[] = Object.freeze(ACHIEVEMENT_SPECS.map(([, id]) => id));

// Structures share the foot anchor and are sized by the docs/14 display plan.
const STRUCTURE_SPECS = [
  ['world_m01_landmark_lamp_stand', 6], ['world_m01_landmark_watchtower_gate', 12],
  ['world_m01_landmark_south_paifang', 10], ['world_m01_landmark_paper_shop', 10],
  ['world_m01_landmark_old_well', 8], ['world_m01_obstacle_low_barrier', 6],
  ['world_m01_obstacle_pillar', 4], ['world_m01_obstacle_ring_barrier', 6],
  ['world_m01_obstacle_bollard', 4], ['world_m01_obstacle_wall_buttress', 6],
  ['world_m02_landmark_old_locust_tree', 12], ['world_m02_landmark_stone_pavilion', 12],
  ['world_m02_landmark_nameless_stele', 6], ['world_m02_landmark_seven_banners', 8],
  ['world_m02_landmark_twin_mounds', 10], ['world_m02_obstacle_island_mound', 6],
  ['world_m02_obstacle_stone_pillar', 4], ['world_m02_obstacle_dead_trunk', 5],
  ['world_m02_obstacle_broken_column', 5], ['world_m02_obstacle_entry_pillar', 6],
  ['world_m02_obstacle_ruined_wall', 6], ['world_m02_decor_small_gravestone', 3],
  ['world_m02_decor_broken_gravestone', 3], ['world_m02_decor_small_paper_streamer', 3],
  ['world_m02_decor_dry_grass_flower', 3], ['world_m03_landmark_bronze_emblem', 6],
  ['world_m03_landmark_bell_trigger_platform', 10], ['world_m03_landmark_south_stair_lantern', 5],
  ['world_m03_landmark_broken_stairs', 10], ['world_m03_landmark_north_bell_window', 12],
  ['world_m03_obstacle_pillar', 4], ['world_m03_obstacle_broken_beam', 5],
  ['world_m03_obstacle_low_dais', 6], ['world_m03_obstacle_railing', 4],
] as const;
export const STRUCTURE_ICON_IDS: readonly string[] = Object.freeze(STRUCTURE_SPECS.map(([id]) => id));

// Traces: decal_* are tiled on the ground; atmos_* are centred ambient accents.
const TRACE_SPECS: readonly (readonly [queryId: string, scale: number, anchor: AnchorKind, layer: PaintLayer])[] = [
  ['world_m01_decal_puddle_warm_reflection', 4, 'top-left', 'decals'],
  ['world_m01_decal_puddle_rain_ripples', 4, 'top-left', 'decals'],
  ['world_m01_decal_paper_ash', 4, 'top-left', 'decals'],
  ['world_m01_decal_damp_moss_stain', 4, 'top-left', 'decals'],
  ['world_m01_decal_faded_door_couplet', 4, 'top-left', 'decals'],
  ['world_m01_decal_old_shop_sign', 4, 'top-left', 'decals'],
  ['world_m01_decal_peeling_wallpaper', 4, 'top-left', 'decals'],
  ['world_m01_atmos_rain_streak', 3, 'center', 'fx'],
  ['world_m01_atmos_falling_droplet', 3, 'center', 'fx'],
  ['world_m01_atmos_water_splash', 3, 'center', 'fx'],
  ['world_m01_atmos_ripple_ring', 3, 'center', 'fx'],
  ['world_m01_atmos_hanging_water_bead', 3, 'center', 'fx'],
  ['world_m02_decal_locust_roots_shadow', 4, 'top-left', 'decals'],
  ['world_m02_atmos_mist_wisp', 3, 'center', 'fx'],
  ['world_m03_decal_dust_plaster', 4, 'top-left', 'decals'],
  ['world_m03_decal_wood_splinters', 4, 'top-left', 'decals'],
  ['world_m03_decal_verdigris_dust', 4, 'top-left', 'decals'],
  ['world_m03_decal_lamp_oil_stain', 4, 'top-left', 'decals'],
  ['world_m03_atmos_moon_dust', 3, 'center', 'fx'],
  ['world_m03_atmos_moonlight_pool', 3, 'center', 'fx'],
];
export const TRACE_ICON_IDS: readonly string[] = Object.freeze(TRACE_SPECS.map(([id]) => id));

// Map-object icons are the shared visualization for MO01-MO04 in the codex.
// Their short aliases replace the old hard-coded thumbnail names.
const WORLD_OBJECT_BINDINGS: readonly VisualBinding[] = Object.freeze([
  binding('world_mo01_icon', 'world_mo01_icon', 4, 'center', 'ui', { aliases: ['MO01', 'WORLD_MO01_ICON'] }),
  binding('world_mo01_scene_lit', 'world_mo01_scene_lit', 6, 'foot', 'ground'),
  binding('world_mo01_scene_broken_base', 'world_mo01_scene_broken_base', 6, 'foot', 'ground'),
  binding('world_mo02_icon', 'world_mo02_icon', 4, 'center', 'ui', { aliases: ['MO02', 'WORLD_MO02_ICON'] }),
  binding('world_mo02_scene_float', 'world_mo02_scene_float', 4, 'center', 'ground'),
  binding('world_mo02_fx_burst_ring', 'world_mo02_fx_burst_ring', 5, 'center', 'fx'),
  binding('world_mo03_icon', 'world_mo03_icon', 4, 'center', 'ui', { aliases: ['MO03', 'WORLD_MO03_ICON'] }),
  binding('world_mo03_scene_bell', 'world_mo03_scene_bell', 8, 'foot', 'ground'),
  binding('world_mo03_scene_stand', 'world_mo03_scene_stand', 6, 'foot', 'ground'),
  binding('world_mo04_icon', 'world_mo04_icon', 4, 'center', 'ui', { aliases: ['MO04', 'WORLD_MO04_ICON'] }),
  binding('world_mo04_scene', 'world_mo04_scene', 5, 'foot', 'ground'),
  binding('world_mo_shared_glow', 'world_mo_shared_glow', 8, 'center', 'fx'),
]);
export const WORLD_OBJECT_ICON_IDS: readonly string[] = Object.freeze([
  'world_mo01_icon', 'world_mo01_scene_lit', 'world_mo01_scene_broken_base',
  'world_mo02_icon', 'world_mo02_scene_float', 'world_mo02_fx_burst_ring',
  'world_mo03_icon', 'world_mo03_scene_bell', 'world_mo03_scene_stand',
  'world_mo04_icon', 'world_mo04_scene', 'world_mo_shared_glow',
]);

const CATALOG_VISUAL_BINDINGS: readonly VisualBinding[] = Object.freeze([
  ...WEAPON_SPECS.map(([key, queryId]) => binding(key, queryId, 3, 'center', 'ui')),
  ...PASSIVE_SPECS.map(([key, queryId]) => binding(key, queryId, 3, 'center', 'ui')),
  ...UPGRADE_SPECS.map(([key, queryId]) => binding(key, queryId, 5, 'center', 'ui')),
  ...ACHIEVEMENT_SPECS.map(([key, queryId]) => binding(key, queryId, 4, 'center', 'ui')),
  ...UI_ICON_IDS.map((queryId) => binding(queryId, queryId, 3, 'center', 'ui')),
  ...TERRAIN_ICON_IDS.map((queryId) => binding(queryId, queryId, 4, 'top-left', 'ground')),
  ...STRUCTURE_SPECS.map(([queryId, scale]) => binding(queryId, queryId, scale, 'foot', 'ground')),
  ...TRACE_SPECS.map(([queryId, scale, anchor, layer]) => binding(queryId, queryId, scale, anchor, layer)),
  ...WORLD_OBJECT_BINDINGS,
]);

// Complete single source for the runtime manifest: 34 battlefield + 208 catalog tiles.
const BATTLEFIELD_BINDINGS: readonly VisualBinding[] = Object.freeze([
  // Heroes: one 16x16 sprite each, battlefield x4 (64), foot/bottom edge anchor; feel profile only as data.
  binding('C01', 'hero_c01_wen_deng', 4, 'foot', 'player', { motionProfile: 'c01', mass: 'light', aliases: ['HERO_C01'] }),
  binding('C02', 'hero_c02_shi_san', 4, 'foot', 'player', { motionProfile: 'c02', mass: 'normal', aliases: ['HERO_C02'] }),
  binding('C03', 'hero_c03_qing_he', 4, 'foot', 'player', { motionProfile: 'c03', mass: 'light', aliases: ['HERO_C03'] }),
  binding('C04', 'hero_c04_a_zhi', 4, 'foot', 'player', { motionProfile: 'c04', mass: 'light', aliases: ['HERO_C04'] }),
  binding('C05', 'hero_c05_sword_apprentice', 4, 'foot', 'player', { motionProfile: 'c05', mass: 'normal', aliases: ['HERO_C05'] }),
  binding('C06', 'hero_c06_outlaw_gunner', 4, 'foot', 'player', { motionProfile: 'c06', mass: 'normal', aliases: ['HERO_C06'] }),
  // Enemies E01-E12: per-row scale plan from docs/14 §6.2.
  binding('E01', 'enemy_e01_wandering_soul', 4, 'foot', 'enemies', { mass: 'normal', aliases: ['ENEMY_E01'] }),
  binding('E02', 'enemy_e02_moth', 3, 'center', 'enemies', { mass: 'light', aliases: ['ENEMY_E02'] }),
  binding('E03', 'enemy_e03_paper_effigy', 3, 'foot', 'enemies', { mass: 'light', aliases: ['ENEMY_E03'] }),
  binding('E04', 'enemy_e04_stone_idol', 5, 'foot', 'enemies', { mass: 'heavy', aliases: ['ENEMY_E04'] }),
  binding('E05', 'enemy_e05_clay_dummy', 4, 'foot', 'enemies', { mass: 'normal', aliases: ['ENEMY_E05'] }),
  binding('E06', 'enemy_e06_nuo_mask', 4, 'center', 'enemies', { mass: 'normal', aliases: ['ENEMY_E06'] }),
  binding('E07', 'enemy_e07_corpse_bloom', 5, 'foot', 'enemies', { mass: 'normal', aliases: ['ENEMY_E07'] }),
  binding('E08', 'enemy_e08_grudge_shadow', 3, 'foot', 'enemies', { mass: 'light', aliases: ['ENEMY_E08'] }),
  binding('E09', 'enemy_e09_bronze_bell_puppet', 5, 'foot', 'enemies', { mass: 'heavy', aliases: ['ENEMY_E09'] }),
  binding('E10', 'enemy_e10_candle_weeper', 4, 'foot', 'enemies', { mass: 'normal', aliases: ['ENEMY_E10'] }),
  binding('E11', 'enemy_e11_iron_nuo', 5, 'foot', 'enemies', { mass: 'heavy', aliases: ['ENEMY_E11'] }),
  binding('E12', 'enemy_e12_shade', 4, 'foot', 'enemies', { mass: 'normal', aliases: ['ENEMY_E12'] }),
  binding('EL01', 'enemy_el01_night_watch_ghost', 6, 'foot', 'enemies', { mass: 'heavy', aliases: ['ENEMY_EL01'] }),
  binding('EL02', 'enemy_el02_coffin_haunter', 6, 'foot', 'enemies', { mass: 'heavy', aliases: ['ENEMY_EL02'] }),
  binding('EL03', 'enemy_el03_clocktower_herald', 6, 'foot', 'enemies', { mass: 'heavy', aliases: ['ENEMY_EL03'] }),
  binding('B01', 'boss_b01_myriad_eye_shadow', 8, 'foot', 'enemies', { mass: 'boss', aliases: ['BOSS_B01', 'ENEMY_B01'] }),
  binding('B02', 'boss_b02_mountain_mandrill', 8, 'foot', 'enemies', { mass: 'boss', aliases: ['BOSS_B02', 'ENEMY_B02'] }),
  binding('B03', 'boss_b03_faceless_watchman', 8, 'foot', 'enemies', { mass: 'boss', aliases: ['BOSS_B03', 'ENEMY_B03'] }),
  // Pickups / items: center anchor, x2-x3 per docs/14 §6.6.
  binding('ITEM01', 'item01_glimmer_light', 2, 'center', 'pickups', { aliases: ['PICKUP_ITEM01'] }),
  binding('ITEM02', 'item02_clay_oil_jug', 3, 'center', 'pickups', { aliases: ['PICKUP_ITEM02'] }),
  binding('ITEM03', 'item03_hot_soup_bowl', 3, 'center', 'pickups', { aliases: ['PICKUP_ITEM03'] }),
  binding('ITEM04', 'item04_soul_bell', 3, 'center', 'pickups', { aliases: ['PICKUP_ITEM04'] }),
  binding('ITEM05', 'item05_thunder_talisman', 3, 'center', 'pickups', { aliases: ['PICKUP_ITEM05'] }),
  binding('ITEM06', 'item06_lamp_chest', 3, 'center', 'pickups', { aliases: ['PICKUP_ITEM06'] }),
  // Chests: closed/open are separate static query_ids, never frames of one animation.
  binding('CHEST01_CLOSED', 'chest01_closed_votive_chest', 3, 'foot', 'enemies', { aliases: ['CHEST01:CLOSED'] }),
  binding('CHEST01_OPEN', 'chest01_open_votive_chest', 3, 'foot', 'enemies', { aliases: ['CHEST01:OPEN'] }),
  binding('CHEST02_CLOSED', 'chest02_closed_sky_lantern_box', 3, 'foot', 'enemies', { aliases: ['CHEST02:CLOSED'] }),
  binding('CHEST02_OPEN', 'chest02_open_sky_lantern_box', 3, 'foot', 'enemies', { aliases: ['CHEST02:OPEN'] }),
]);

export const VISUAL_BINDINGS: readonly VisualBinding[] = Object.freeze([...BATTLEFIELD_BINDINGS, ...CATALOG_VISUAL_BINDINGS]);

export const REQUIRED_RUNTIME_QUERY_IDS: readonly string[] = Object.freeze(Array.from(new Set(VISUAL_BINDINGS.map((b) => b.queryId))).sort());

export interface VisualRegistry {
  resolve(key: string): VisualBinding | null;
  resolveChest(kind: string, opened: boolean): VisualBinding | null;
  all(): readonly VisualBinding[];
  requiredQueryIds(): readonly string[];
  missingIn(store: SpriteStore): string[];
  /** True when this query_id is referenced by at least one binding. */
  isReferenced(queryId: string): boolean;
}

export function createVisualRegistry(bindings: readonly VisualBinding[] = VISUAL_BINDINGS): VisualRegistry {
  const byKey = new Map<string, VisualBinding>();
  const queryIds = new Set<string>();
  for (const b of bindings) {
    const keys = [b.key, ...(b.aliases ?? [])];
    for (const k of keys) {
      const normalized = k.toUpperCase();
      if (byKey.has(normalized) && byKey.get(normalized) !== b) throw new Error('duplicate visual binding key ' + k);
      byKey.set(normalized, b);
    }
    queryIds.add(b.queryId);
  }
  const required = Array.from(queryIds).sort();
  return {
    resolve(key) { return byKey.get(key.toUpperCase()) ?? null; },
    resolveChest(kind, opened) {
      // Data-driven: strip an optional state suffix and resolve the registered closed/open binding key; no chest-ID branches.
      const base = kind.toUpperCase().replace(/[: _-]+(OPEN|CLOSED)$/, '');
      if (base.length === 0) return null;
      return byKey.get(base + '_' + (opened ? 'OPEN' : 'CLOSED')) ?? null;
    },
    all() { return bindings; },
    requiredQueryIds() { return required; },
    missingIn(store) { return store.findMissing(required); },
    isReferenced(queryId) { return queryIds.has(queryId); },
  };
}

export const DEFAULT_VISUAL_REGISTRY: VisualRegistry = createVisualRegistry();