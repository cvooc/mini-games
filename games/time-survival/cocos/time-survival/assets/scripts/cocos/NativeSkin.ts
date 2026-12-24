/**
 * Runtime atlas skin for the native Cocos screens.
 *
 * NativeSkin only creates decorative Sprite children using real frames from
 * NativeAtlas and reflows auxiliary panels for the live viewport. It never
 * renames, reparents or hides authored controls, and its sprites do not listen
 * for input. Call apply() after a scene/page becomes available and
 * setViewport() whenever the CSS viewport changes. All layout is computed on
 * demand from the supplied viewport; no logical height is cached at import.
 */
import * as ccNS from 'cc';
import { Color, Node, Sprite, UITransform } from 'cc';
import type { SpriteFrame } from 'cc';
import {
  clamp,
  computeGridLayout,
  computeNativeViewport,
  computePageLayout,
  normalizeViewport,
  rectToCocosCenter,
  responsiveColumns,
  type NativeViewport,
  type PageLayout,
  type Rect,
} from '../app/native-layout';
import {
  computeAuxModalLayout,
  computeAuxPanelLayout,
  type AuxCardInput,
  type AuxCardLayout,
  type AuxModalLayout,
  type AuxPanelLayout,
} from '../app/native-aux-layout';
import { GAME_DATA } from '../data/gameData';
import { achievementName, enemyName, heroName, mapObjectName, passiveName, skinVariantsForWeapon, upgradeName, weaponName } from '../app/i18n';
import { iconQueryIdForAchievement, iconQueryIdForEnemy, iconQueryIdForHero, iconQueryIdForLandmark, iconQueryIdForPassive, iconQueryIdForUpgrade, iconQueryIdForWeapon } from '../graphics/icons';
import { achievementCfgList, enemySlotIds, heroCfgList, mapObjectSlotIds, passiveSlotIds, upgradeCfgList } from '../app/viewModels';
import { semanticAuxButtonIcon, semanticSettingsRowIcon, semanticUpgradeIcon, U05_SEMANTIC_ICON } from '../app/native-icon-semantics';

export interface NativeSkinAtlas {
  frame(queryId: string): SpriteFrame | null;
  ready?: boolean;
}

export interface NativeSkinRoots {
  uiLayer?: Node | null;
  modalLayer?: Node | null;
  auxHost?: Node | null;
  nodes?: Node | Array<Node | null> | null;
  [key: string]: unknown;
}

export type NativeSkinRootsInput = NativeSkinRoots | Node | Array<Node | null> | null | undefined;

export interface SkinStats {
  ready: boolean;
  pages: number;
  sprites: number;
  missing: number;
}

export interface SkinIconOptions {
  role?: string;
  size?: number;
}

type ItemKind = 'art' | 'host' | 'item' | 'custom';

interface SkinItem {
  node: Node;
  parent: Node;
  atlasId: string;
  kind: ItemKind;
  role: string;
  page: string;
  size: number;
  host: Node | null;
  slot: string;
}

interface AuxSpec { icon: string; items: string[]; }

const MAIN_PAGES = ['BootPage', 'HomePage', 'StagePage', 'HeroPage', 'LoadingPage', 'BattleHud', 'UpgradePage', 'ChestPage', 'PausePage', 'SettlementPage'];
const AUX_PANELS = ['GrowthPanel', 'SettingsPanel', 'ProfilePanel', 'CodexPanel', 'AchievementsPanel', 'HowToPanel', 'EarlyUnlockPanel'];
const HEROES = ['hero_c01_wen_deng', 'hero_c02_shi_san', 'hero_c03_qing_he', 'hero_c04_a_zhi', 'hero_c05_sword_apprentice', 'hero_c06_outlaw_gunner'];
const WEAPON_ICONS = ['weapon_w01_lantern', 'weapon_w02_coin_dart', 'weapon_w03_soul_bell', 'weapon_w04_peach_sword', 'passive_p01_candle_wick', 'passive_p02_wind_chime'];
const UPGRADE_ICONS = ['upgrade01_eternal_lamp_oil', 'upgrade02_spring_revival', 'upgrade03_paper_talisman', 'upgrade04_night_walking_boots', U05_SEMANTIC_ICON, 'upgrade06_wide_paper_lampshade'];
const ACH_ICONS = ['ach_a01_first_dawn', 'ach_a02_hundred_eyes_ended', 'ach_a03_spark_on_wick', 'ach_a04_third_watch_awake', 'ach_a05_mid_graveyard_fog', 'ui_achievement_trophy'];
const AUX_SPEC: Record<string, AuxSpec> = {
  GrowthPanel: { icon: 'ui_growth', items: UPGRADE_ICONS },
  SettingsPanel: { icon: 'ui_settings', items: ['ui_music', 'ui_sfx', 'ui_help', 'ui_timer', 'ui_coin', 'ui_close'] },
  ProfilePanel: { icon: 'ui_profile', items: ['hero_c01_wen_deng', 'ui_stats', 'ui_coin', 'ui_timer', 'ui_achievement_seal', 'ui_map'] },
  CodexPanel: { icon: 'ui_codex', items: WEAPON_ICONS },
  AchievementsPanel: { icon: 'ui_achievement_trophy', items: ACH_ICONS },
  HowToPanel: { icon: 'ui_manual', items: ['ui_weapon_slot', 'ui_passive_slot', 'ui_evolvable', 'ui_treasure_chest', 'ui_timer', 'ui_boss_warning'] },
  EarlyUnlockPanel: { icon: 'ui_new_unlock', items: ['ui_lock', 'ui_new_unlock', 'ui_weapon_slot', 'ui_hero', 'ui_revive', 'ui_coin'] },
};

const BUTTON_ICONS: Record<string, string> = {
  BackButton: 'ui_back', RetryButton: 'ui_resume', StartButton: 'ui_arrow_right',
  GrowthButton: 'ui_growth', SettingsButton: 'ui_settings', AchievementsButton: 'ui_achievement_trophy',
  CodexButton: 'ui_codex', HowToButton: 'ui_manual', ProfileButton: 'ui_profile', EarlyUnlockButton: 'ui_new_unlock',
  ConfirmButton: 'ui_confirm', CancelButton: 'ui_close', PauseButton: 'ui_pause', ResumeButton: 'ui_resume',
  RerollButton: 'ui_reroll', SkipButton: 'ui_skip', ReviveButton: 'ui_revive', GiveUpButton: 'ui_close',
  ConfirmRevive: 'ui_confirm', CancelRevive: 'ui_close', ContinueEndless: 'ui_arrow_right', EndRun: 'ui_confirm',
  HomeButton: 'ui_home', HomeButton2: 'ui_home', AgainButton: 'ui_resume', PrimaryButton: 'ui_confirm', SecondaryButton: 'ui_close',
};

const LABEL_ICONS: Record<string, string> = {
  HpLabel: 'ui_heart', GoldLabel: 'ui_coin', TimerLabel: 'ui_timer', LevelLabel: 'ui_arrow_up', WeaponLabel: 'ui_weapon_slot', AnnounceLabel: 'ui_boss_warning',
};

const TITLE_ICONS: Record<string, string> = {
  BootPage: 'ui_title_emblem', HomePage: 'ui_title_emblem', StagePage: 'ui_map', HeroPage: 'ui_hero', LoadingPage: 'ui_timer',
  UpgradePage: 'ui_growth', ChestPage: 'ui_treasure_chest', PausePage: 'ui_pause', SettlementPage: 'ui_achievement_trophy',
  GrowthPanel: 'ui_growth', SettingsPanel: 'ui_settings', ProfilePanel: 'ui_profile', CodexPanel: 'ui_codex',
  AchievementsPanel: 'ui_achievement_trophy', HowToPanel: 'ui_manual', EarlyUnlockPanel: 'ui_new_unlock',
  DeathOfferPanel: 'ui_revive', VictoryChoicePanel: 'ui_achievement_trophy', ReviveConfirmPanel: 'ui_revive', AuxModal: 'ui_title_emblem',
};

const STAGE_ART = ['boss_b01_myriad_eye_shadow', 'boss_b02_mountain_mandrill', 'boss_b03_faceless_watchman'];
const ROOT_ART: Record<string, string[]> = {
  BootPage: ['ui_title_emblem'],
  HomePage: HEROES,
  StagePage: STAGE_ART,
  HeroPage: ['ui_title_emblem', 'hero_c06_outlaw_gunner'],
  LoadingPage: ['ui_timer'],
  BattleHud: [],
  UpgradePage: ['ui_weapon_slot', 'ui_passive_slot', 'ui_evolvable'],
  ChestPage: ['chest01_closed_votive_chest', 'ui_treasure_chest'],
  PausePage: ['ui_pause'],
  SettlementPage: ['ui_achievement_trophy', 'ui_achievement_seal'],
};

const PIXEL_SIZES = [16, 32, 48, 64, 96, 128];
function pixelFit(limit: number): number {
  let best = 16;
  for (const n of PIXEL_SIZES) if (n <= limit) best = n;
  return best;
}

function childrenOf(node: Node | null | undefined): Node[] {
  if (!node) return [];
  try { return (node as unknown as { children?: Node[] }).children ?? []; } catch { return []; }
}
function childNamed(node: Node | null | undefined, name: string): Node | null {
  for (const c of childrenOf(node)) if (c.name === name) return c;
  return null;
}
function isNodeValue(value: unknown): value is Node {
  return !!value && typeof value === 'object' && typeof (value as { addChild?: unknown }).addChild === 'function' && 'children' in (value as object);
}
function uiOf(node: Node): UITransform | null {
  try { return node.getComponent(UITransform) ?? null; } catch { return null; }
}
function nodeSize(node: Node): { width: number; height: number } {
  const ui = uiOf(node);
  if (!ui) return { width: 0, height: 0 };
  const structural = ui as unknown as { width?: number; height?: number };
  const width = Number.isFinite(structural.width) ? structural.width as number : 0;
  const height = Number.isFinite(structural.height) ? structural.height as number : 0;
  return { width, height };
}
function setSize(node: Node, width: number, height: number): void {
  const ui = uiOf(node);
  if (!ui) return;
  try { ui.setContentSize(width, height); return; } catch { /* structural test double */ }
  const structural = ui as unknown as { width?: number; height?: number };
  structural.width = width; structural.height = height;
}
const HELPER_PREFIX = 'AuxLayout_';
const AUX_DIRTY_EVENT = 'aux-layout-dirty';

function ccAny(key: string): any { return (ccNS as unknown as Record<string, unknown>)[key]; }
function nodeActive(node: Node | null | undefined): boolean {
  if (!node) return false;
  try { return (node as unknown as { active?: boolean }).active !== false; } catch { return true; }
}
/** Button.interactable is independent from node.active: disabled actions keep their text/geometry. */
function nodeButtonEnabled(node: Node | null | undefined): boolean {
  if (!node) return false;
  try {
    const ButtonCtor = ccAny('Button');
    if (!ButtonCtor || typeof node.getComponent !== 'function') return true;
    const button = node.getComponent(ButtonCtor) as unknown as { interactable?: unknown } | null;
    return !button || button.interactable !== false;
  } catch { return true; }
}
function nodeText(node: Node | null | undefined): string {
  if (!node) return '';
  try {
    const LabelCtor = ccAny('Label');
    if (LabelCtor) {
      const surfaces: Array<Node | null> = [node, childNamed(node, 'Label')];
      for (const surface of surfaces) {
        if (!surface) continue;
        const label = surface.getComponent(LabelCtor) as unknown as { string?: unknown } | null;
        if (label && typeof label.string === 'string') return label.string;
      }
    }
  } catch { /* structural test double without Label */ }
  return '';
}
function childLabelNode(host: Node): Node | null { return childNamed(host, 'Label'); }
function moveNode(node: Node, parent: Node): void {
  try {
    const old = (node as unknown as { parent?: Node | null }).parent ?? null;
    if (old === parent) return;
    if (old && typeof (old as unknown as { removeChild?: unknown }).removeChild === 'function') (old as unknown as { removeChild: (n: Node) => void }).removeChild(node);
    else if (typeof (node as unknown as { removeFromParent?: unknown }).removeFromParent === 'function') (node as unknown as { removeFromParent: () => void }).removeFromParent();
  } catch { /* already detached */ }
  parent.addChild(node);
}

/** A label paired with the icon resolved from its stable config ID. Never a display-name -> icon literal table. */
interface SemanticIconChoice { name: string; icon: string; }

function uniqueSemanticIcon(choices: readonly SemanticIconChoice[], rowName: string): string | null {
  const wanted = rowName.replace(/\s+/g, '');
  if (!wanted) return null;
  let found: string | null = null;
  for (const choice of choices) {
    if (!choice.icon || choice.name.replace(/\s+/g, '') !== wanted) continue;
    if (found === null) found = choice.icon;
    else if (found !== choice.icon) return null; // Ambiguous name: do not guess another identity's art.
  }
  return found;
}

function upgradeIconChoices(): SemanticIconChoice[] {
  return upgradeCfgList().map(row => { const id = String(row.id); return { name: upgradeName(id), icon: semanticUpgradeIcon(id) ?? '' }; });
}
function heroIconChoices(): SemanticIconChoice[] {
  return heroCfgList().map(row => { const id = String(row.id); return { name: heroName(id), icon: iconQueryIdForHero(id) ?? '' }; });
}
function achievementIconChoices(): SemanticIconChoice[] {
  return achievementCfgList().map(row => { const id = String(row.id); return { name: achievementName(id), icon: iconQueryIdForAchievement(id) ?? '' }; });
}
function weaponIconChoices(): SemanticIconChoice[] {
  const rows: any[] = (GAME_DATA as any).weapons?.weapons ?? [];
  const choices: SemanticIconChoice[] = [];
  for (const row of rows) {
    const id = String(row?.id ?? '').trim(); if (!id) continue;
    choices.push({ name: weaponName(id), icon: iconQueryIdForWeapon(id) ?? '' });
    // W10/WE10 use the same code ID with two distinct skins and two distinct sprites.
    for (const skinId of skinVariantsForWeapon(id)) {
      choices.push({ name: weaponName(id, skinId), icon: iconQueryIdForWeapon(id, skinId) ?? '' });
    }
  }
  return choices;
}
function passiveIconChoices(): SemanticIconChoice[] {
  return passiveSlotIds().map(id => ({ name: passiveName(id), icon: iconQueryIdForPassive(id) ?? '' }));
}
function enemyIconChoices(): SemanticIconChoice[] {
  return enemySlotIds().map(id => ({ name: enemyName(id), icon: iconQueryIdForEnemy(id) ?? '' }));
}
function mapObjectIconChoices(): SemanticIconChoice[] {
  return mapObjectSlotIds().map(id => ({ name: mapObjectName(id), icon: iconQueryIdForLandmark(id) ?? '' }));
}

/** Row semantics (stable config ID via canonical display name, not slot index) pick the current atlas icon. */
export function semanticAuxRowIcon(panelName: string, rowName: string, index: number, selectedTab = ''): string {
  const n = rowName.replace(/\s+/g, '');
  const tab = selectedTab.replace(/\s+/g, '');
  if ((panelName === 'CodexPanel' || panelName === 'AchievementsPanel') && n === '???') return 'ui_lock';
  if (panelName === 'GrowthPanel') return uniqueSemanticIcon(upgradeIconChoices(), rowName) || 'ui_growth';
  if (panelName === 'EarlyUnlockPanel') {
    const weapons = tab.includes('武器') ? uniqueSemanticIcon(weaponIconChoices(), rowName) : null;
    const heroes = tab.includes('英雄') ? uniqueSemanticIcon(heroIconChoices(), rowName) : null;
    if (weapons || heroes) {
      return weapons && heroes && weapons !== heroes ? 'ui_new_unlock' : (weapons || heroes || 'ui_new_unlock');
    }
    if (!tab) {
      const w = uniqueSemanticIcon(weaponIconChoices(), rowName);
      const h = uniqueSemanticIcon(heroIconChoices(), rowName);
      return w && h && w !== h ? 'ui_new_unlock' : (w || h || 'ui_new_unlock');
    }
    return 'ui_new_unlock';
  }
  if (panelName === 'CodexPanel') {
    if (tab.includes('地图物件')) return uniqueSemanticIcon(mapObjectIconChoices(), rowName) || 'ui_codex';
    if (tab.includes('敌人')) return uniqueSemanticIcon(enemyIconChoices(), rowName) || 'ui_codex';
    if (tab.includes('被动')) return uniqueSemanticIcon(passiveIconChoices(), rowName) || 'ui_codex';
    if (tab.includes('武器')) return uniqueSemanticIcon(weaponIconChoices(), rowName) || 'ui_codex';
    return 'ui_codex';
  }
  if (panelName === 'AchievementsPanel') return uniqueSemanticIcon(achievementIconChoices(), rowName) || 'ui_achievement_trophy';
  if (panelName === 'SettingsPanel') {
    const semantic = semanticSettingsRowIcon(rowName);
    if (semantic) return semantic;
  }
  if (panelName === 'ProfilePanel') {
    if (n === '称号' || n.includes('称号')) return 'ui_achievement_seal';
    if (n.includes('总金币')) return 'ui_coin';
    if (n.includes('成就')) return 'ui_achievement_trophy';
    if (n.includes('图鉴')) return 'ui_codex';
    if (n.includes('隐私')) return 'ui_lock';
    if (index === 0) return 'hero_c01_wen_deng';
  }
  if (panelName === 'HowToPanel') {
    if (n.includes('移动') || n.includes('攻击')) return 'ui_hero';
    if (n.includes('规则') || n.includes('通关') || n.includes('20:00')) return 'ui_timer';
    if (n.includes('升级')) return 'ui_evolvable';
    if (n.includes('武器')) return 'ui_weapon_slot';
    if (n.includes('宝箱')) return 'ui_treasure_chest';
    if (n.includes('局外成长')) return 'ui_growth';
    if (n.includes('暂停')) return 'ui_pause';
    if (n.includes('广告')) return 'ui_timer';
  }
  const spec = AUX_SPEC[panelName];
  if (!spec) return 'ui_growth';
  return spec.items[((index % spec.items.length) + spec.items.length) % spec.items.length] || spec.items[0] || 'ui_growth';
}

interface AuxContainerBinding {
  key: string;
  viewport: Node;
  content: Node;
  scrollView: any;
  host: Node;
  moved: Array<{ node: Node; parent: Node; index: number }>;
  pageKey: string;
}

export class NativeSkin {
  private readonly atlas: NativeSkinAtlas | null;
  private readonly roots: NativeSkinRootsInput;
  private viewport: NativeViewport;
  private insets: { top?: number; bottom?: number } | null = null;
  private toastReserve = 0;
  private items: SkinItem[] = [];
  private bound: Node[] = [];
  private missing = 0;
  private boundPages = 0;
  private disposed = false;
  private readonly bindings = new Map<string, AuxContainerBinding>();
  private readonly dirtyTargets: Node[] = [];
  private readonly titleTextAfterIcon = new Set<Node>();
  private readonly cardLayouts = new Map<Node, AuxCardLayout>();
  private readonly itemSpriteByHost = new Map<Node, SkinItem>();
  private readonly onAuxLayoutDirty = (...args: unknown[]): void => {
    if (this.disposed) return;
    const page = typeof args[0] === 'string' ? args[0] : undefined;
    this.layoutAll(page);
  };

  constructor(atlas: NativeSkinAtlas | null, roots: NativeSkinRootsInput, viewport?: Partial<NativeViewport> | null) {
    this.atlas = atlas;
    this.roots = roots;
    const base = computeNativeViewport(720, 1280);
    this.viewport = normalizeViewport({ ...base, ...(viewport ?? {}) } as NativeViewport);
  }

  /** Re-scan supplied roots, build missing decorations once and layout them. */
  apply(): SkinStats {
    if (this.disposed) return this.stats();
    const candidates = this.collectSceneNodes();
    const candidateSet = new Set(candidates);
    const changed = candidates.length !== this.bound.length || this.bound.some(n => !candidateSet.has(n));
    if (changed) {
      this.teardownAuxRuntime();
      this.removeAllItems();
      this.bound = candidates;
      this.missing = 0;
      this.build(candidates);
    }
    this.layoutAll();
    return this.stats();
  }

  /** Live viewport update from window resize / rotation. */
  setViewport(viewport: Partial<NativeViewport>, insets?: { top?: number; bottom?: number } | null): SkinStats {
    if (this.disposed) return this.stats();
    const hasViewportSafe = !!viewport && (Object.prototype.hasOwnProperty.call(viewport, 'safeTop') || Object.prototype.hasOwnProperty.call(viewport, 'safeBottom'));
    if (hasViewportSafe) this.insets = null;
    else if (insets !== undefined) this.insets = insets;
    const merged = { ...this.viewport, ...(viewport ?? {}) } as NativeViewport;
    this.viewport = normalizeViewport(merged);
    this.layoutAll();
    return this.stats();
  }

  /** Reserve the live Toast band above auxiliary content; zero restores the normal safe area. */
  setToastReserve(height: number): void {
    if (this.disposed) return;
    const safe = Number.isFinite(height) ? Math.max(0, height) : 0;
    const next = Math.min(safe, this.viewport.height * 0.3);
    if (next === this.toastReserve) return;
    this.toastReserve = next;
    this.layoutAll();
  }

  stats(): SkinStats {
    return { ready: !!this.atlas?.ready, pages: this.boundPages, sprites: this.items.length, missing: this.missing };
  }

  /** Decorative nodes owned by this skin (diagnostics and tests only). */
  decorationNames(): string[] { return this.items.map(i => i.node.name); }

  /**
   * Override/create a crisp atlas icon on any live control (for example a
   * selected upgrade card). The host keeps its name, parent and hit area.
   */
  setNodeIcon(host: Node | null | undefined, queryId: string | null | undefined, options: SkinIconOptions = {}): Node | null {
    if (!host || this.disposed) return null;
    const role = options.role ?? 'default';
    const slot = 'custom:' + role;
    const existing = this.items.find(i => i.kind === 'custom' && i.host === host && i.slot === slot);
    if (existing && existing.atlasId === (queryId ?? '')) return existing.node;
    if (existing) this.destroyItem(existing);
    if (!queryId) return null;
    const added = this.addSprite(host, 'SkinIcon_' + queryId, queryId, options.size ?? 32, 'custom', host.name + ':' + role, host.name, host, slot);
    this.layoutAll();
    return added ? added.node : null;
  }

  /** Destroy every Sprite created by this skin; authored nodes are untouched. */
  dispose(): void {
    if (this.disposed) return;
    this.teardownAuxRuntime();
    this.removeAllItems();
    this.bound = [];
    this.boundPages = 0;
    this.disposed = true;
  }

  private collectSceneNodes(): Node[] {
    const seeds: Node[] = [];
    const addSeed = (value: unknown): void => { if (isNodeValue(value) && !seeds.includes(value)) seeds.push(value); };
    const input = this.roots;
    if (Array.isArray(input)) for (const v of input) addSeed(v);
    else if (isNodeValue(input)) addSeed(input);
    else if (input && typeof input === 'object') {
      for (const v of Object.values(input)) {
        if (Array.isArray(v)) for (const inner of v) addSeed(inner);
        else addSeed(v);
      }
    }
    const out: Node[] = [];
    const seen = new Set<Node>();
    const queue: Array<{ n: Node; depth: number }> = seeds.map(n => ({ n, depth: 0 }));
    while (queue.length) {
      const current = queue.shift()!;
      if (seen.has(current.n)) continue;
      seen.add(current.n);
      if (!current.n.name.startsWith(HELPER_PREFIX)) out.push(current.n);
      if (current.depth >= 8) continue;
      // Never treat skin-owned Sprite nodes as authored hosts on a later apply:
      // their names contain icon words (growth, codex, ...) and must stay opaque.
      for (const c of childrenOf(current.n)) {
        if (!seen.has(c) && !c.name.startsWith('Skin')) queue.push({ n: c, depth: current.depth + 1 });
      }
    }
    return out;
  }

  private findNamed(nodes: Node[], name: string): Node | null {
    for (const n of nodes) if (n.name === name) return n;
    return null;
  }

  private build(nodes: Node[]): void {
    let pages = 0;
    const allPages = [...MAIN_PAGES, ...AUX_PANELS, 'AuxModal', 'DeathOfferPanel', 'VictoryChoicePanel', 'ReviveConfirmPanel'];
    for (const name of allPages) if (this.findNamed(nodes, name)) pages += 1;
    this.boundPages = pages;
    // Root-level pixel art accents, placed at the top-safe band behind content.
    for (const pageName of Object.keys(ROOT_ART)) {
      const root = this.findNamed(nodes, pageName);
      if (!root) continue;
      const art = ROOT_ART[pageName];
      art.forEach((id, index) => {
        this.addSprite(root, 'SkinArt_' + pageName + '_' + index, id, 64, 'art', pageName + ':' + index, pageName, null, String(index));
      });
    }
    for (const name of allPages) {
      const root = this.findNamed(nodes, name);
      if (!root) continue;
      const title = childNamed(root, 'TitleLabel');
      const titleIcon = TITLE_ICONS[name];
      if (title && titleIcon) this.addSprite(title, 'SkinIcon_' + titleIcon, titleIcon, 48, 'host', 'title', name, title, 'title');
      if (AUX_SPEC[name]) {
        const spec = AUX_SPEC[name];
        const list = childNamed(root, 'ListRoot');
        for (let i = 0; i < 6; i += 1) {
          const item = childNamed(list, 'Item' + i);
          if (!item) continue;
          const id = spec.items[i % spec.items.length];
          const added = this.addSprite(item, 'SkinItem_' + name + '_' + i, id, 32, 'item', name + ':' + i, name, item, String(i));
          if (added) this.itemSpriteByHost.set(item, added);
        }
      }
    }
    // Control-level icons: real atlas pixels on buttons and HUD labels.
    for (const node of nodes) {
      const name = node.name;
      if (LABEL_ICONS[name]) {
        this.addSprite(node, 'SkinIcon_' + LABEL_ICONS[name], LABEL_ICONS[name], 32, 'host', 'hud', name, node, 'label');
        continue;
      }
      if (name.startsWith('Tab')) continue;
      const parent = node.parent ?? null;
      const parentName = parent?.name ?? '';
      if ((name === 'PrimaryButton' || name === 'SecondaryButton' || name === 'ConfirmButton' || name === 'CancelButton') && parentName.startsWith('Item')) continue;
      let icon: string | undefined = BUTTON_ICONS[name];
      if (name.startsWith('HeroButton')) icon = HEROES[Number(name.slice('HeroButton'.length)) % HEROES.length];
      else if (name.startsWith('StageButton')) icon = ['ui_map', 'ui_timer', 'ui_heart'][Number(name.slice('StageButton'.length)) % 3];
      else if (name.startsWith('CardButton')) icon = UPGRADE_ICONS[Number(name.slice('CardButton'.length)) % 3];
      // Page roots, panels, hosts, labels and tabs are containers, never icon hosts.
      // Loose-name matching is only for real controls ending in Button (the old unchecked
      // lookup stamped a stray 32x32 icon at the left edge of Home/Growth/Profile).
      const isRootOrContainer = /(?:Page|Panel|Host|Label|ListRoot)$/.test(name) || allPages.indexOf(name) >= 0;
      if (!icon && !isRootOrContainer && name.endsWith('Button')) icon = this.iconForLooseName(name.toLowerCase());
      if (icon) this.addSprite(node, 'SkinIcon_' + icon, icon, 40, 'host', 'button', node.name, node, 'left');
    }
    this.bindDirtyTargets(nodes);
  }

  private iconForLooseName(lower: string): string | undefined {
    if (lower.includes('growth')) return 'ui_growth';
    if (lower.includes('achievement')) return 'ui_achievement_trophy';
    if (lower.includes('codex')) return 'ui_codex';
    if (lower.includes('howto') || lower.includes('manual')) return 'ui_manual';
    if (lower.includes('profile')) return 'ui_profile';
    if (lower.includes('unlock')) return 'ui_new_unlock';
    if (lower.includes('setting')) return 'ui_settings';
    if (lower.includes('reroll')) return 'ui_reroll';
    if (lower.includes('skip')) return 'ui_skip';
    if (lower.includes('resume')) return 'ui_resume';
    if (lower.includes('pause')) return 'ui_pause';
    if (lower.includes('retry') || lower.includes('again')) return 'ui_resume';
    if (lower.includes('giveup')) return 'ui_close';
    if (lower.includes('revive')) return 'ui_revive';
    if (lower.includes('endless')) return 'ui_arrow_right';
    if (lower.includes('home')) return 'ui_home';
    if (lower.includes('start')) return 'ui_arrow_right';
    return undefined;
  }

  private addSprite(parent: Node, name: string, atlasId: string, size: number, kind: ItemKind, role: string, page: string, host: Node | null, slot: string): SkinItem | null {
    let frame: SpriteFrame | null = null;
    try { frame = this.atlas?.frame(atlasId) ?? null; } catch { frame = null; }
    if (!frame) { this.missing += 1; return null; }
    try {
      const node = new Node(name);
      // Runtime-created nodes default to Layers.Enum.DEFAULT; authored UI lives on UI_2D.
      // The Canvas camera only renders UI_2D, so without inheriting the host layer an
      // otherwise valid Sprite/SpriteFrame is active but never rasterized.
      node.layer = parent.layer;
      const ui = node.addComponent(UITransform);
      if (ui) { ui.setAnchorPoint(0.5, 0.5); ui.setContentSize(size, size); }
      const sprite = node.addComponent(Sprite);
      if (sprite) {
        sprite.spriteFrame = frame;
        try { sprite.sizeMode = Sprite.SizeMode.CUSTOM; } catch { /* older editor stub */ }
        try { sprite.type = Sprite.Type.SIMPLE; } catch { /* older editor stub */ }
        sprite.color = new Color(255, 255, 255, 255);
      }
      parent.addChild(node);
      if (typeof node.setSiblingIndex === 'function') node.setSiblingIndex(0);
      const item: SkinItem = { node, parent, atlasId, kind, role, page, size, host, slot };
      this.items.push(item);
      if (kind === 'item' && host) this.itemSpriteByHost.set(host, item);
      return item;
    } catch {
      this.missing += 1;
      return null;
    }
  }

  private destroyItem(item: SkinItem): void {
    const index = this.items.indexOf(item);
    if (index >= 0) this.items.splice(index, 1);
    if (item.kind === 'item' && item.host && this.itemSpriteByHost.get(item.host) === item) this.itemSpriteByHost.delete(item.host);
    try {
      if (typeof item.node.removeFromParent === 'function') item.node.removeFromParent();
      if (typeof item.node.destroy === 'function') item.node.destroy();
    } catch { /* already destroyed with scene */ }
  }

  private removeAllItems(): void {
    for (const item of [...this.items]) this.destroyItem(item);
    this.items = [];
    this.itemSpriteByHost.clear();
  }

  private pageLayout(): PageLayout {
    const base = computePageLayout(this.viewport, this.insets ?? undefined);
    if (this.toastReserve <= 0) return base;
    // The toast band includes the device safe inset and includes all of it.
    return computePageLayout(this.viewport, { top: base.safeTop + this.toastReserve, bottom: base.safeBottom });
  }

  private layoutAll(_pageName?: string): void {
    const page = this.pageLayout();
    const nodes = this.bound;
    this.cardLayouts.clear();
    this.titleTextAfterIcon.clear();
    for (const panelName of AUX_PANELS) {
      const panel = this.findNamed(nodes, panelName);
      if (panel) this.layoutAuxPanel(panel, panelName, page);
    }
    const modal = this.findNamed(nodes, 'AuxModal');
    if (modal) this.layoutAuxModal(modal, page);
    for (const item of this.items) this.layoutItem(item, page);
  }

  private layoutItem(item: SkinItem, page: PageLayout): void {
    const vp = page.viewport;
    if (item.kind === 'art') {
      const ids = ROOT_ART[item.page] ?? [];
      const index = Number(item.slot);
      const count = Math.max(1, ids.length);
      const wide = vp.width > vp.height;
      const size = item.page === 'BootPage' ? 96 : 64;
      const gap = item.page === 'HomePage' ? clamp((Math.min(vp.width - 80, 560) - size * count) / Math.max(1, count - 1), 6, 24) : 14;
      const rowWidth = size * count + gap * (count - 1);
      const x = (vp.width - rowWidth) / 2 + index * (size + gap);
      const y = (this.insets?.top ?? page.safeTop) + (wide ? 6 : 10);
      this.placeInParent(item.node, { x, y, width: size, height: size }, vp);
      return;
    }
    const host = item.host; if (!host) return;
    if (item.kind === 'item') {
      const card = this.cardLayouts.get(host);
      if (!card) return;
      const { width, height } = nodeSize(host);
      const x = -width / 2 + card.icon.x + card.icon.size / 2;
      const y = height / 2 - card.icon.y - card.icon.size / 2;
      this.placeLocal(item.node, x, y, card.icon.size, card.icon.size);
      return;
    }
    if (item.slot === 'title' && this.titleTextAfterIcon.has(host)) return;
    const { width, height } = nodeSize(host);
    const target = item.kind === 'custom' ? item.size : 40;
    const allowed = Math.min(target, width > 0 ? width * 0.34 : target, height > 0 ? height * 0.72 : target);
    const size = pixelFit(Math.max(16, allowed));
    let x = 0;
    if (width > 0) {
      const pad = item.slot === 'title' ? clamp(width * 0.025, 4, 14) : clamp(width * 0.07, 10, 20);
      x = -width / 2 + pad + size / 2;
    }
    this.placeLocal(item.node, x, 0, size, size);
  }

  private placeLocal(node: Node, x: number, y: number, width: number, height: number): void {
    setSize(node, width, height);
    try { node.setPosition(x, y, 0); } catch { /* test double */ }
  }

  private placeInParent(node: Node, rect: Rect, vp: NativeViewport): void {
    const p = rectToCocosCenter(rect, vp);
    this.placeLocal(node, p.x, p.y, rect.width, rect.height);
  }

  private setAnchor(node: Node, x: number, y: number): void {
    const ui = uiOf(node); if (!ui) return;
    try { (ui as unknown as { setAnchorPoint: (x: number, y: number) => void }).setAnchorPoint(x, y); } catch {
      const structural = ui as unknown as { anchorX?: number; anchorY?: number };
      structural.anchorX = x; structural.anchorY = y;
    }
  }

  private makeHelper(name: string, layer: number): Node {
    const node = new Node(name);
    try { node.layer = layer; } catch { /* test double */ }
    try {
      const uiConstructor = ccAny('UITransform') as typeof UITransform | undefined;
      if (uiConstructor) {
        const ui = node.getComponent(uiConstructor) ?? node.addComponent(uiConstructor);
        if (ui) ui.setAnchorPoint(0.5, 0.5);
      }
    } catch { /* test double without UITransform */ }
    return node;
  }

  private attachScroll(viewport: Node, content: Node): any {
    let scrollView: any = null;
    try {
      const MaskCtor = ccAny('Mask');
      if (MaskCtor) {
        const mask = viewport.addComponent(MaskCtor);
        if (mask) (mask as unknown as { type?: number }).type = 0;
      }
    } catch { /* optional in structural tests */ }
    try {
      const ScrollViewCtor = ccAny('ScrollView');
      if (ScrollViewCtor) {
        scrollView = viewport.addComponent(ScrollViewCtor);
        if (scrollView) {
          scrollView.content = content;
          scrollView.horizontal = false;
          scrollView.vertical = true;
          scrollView.inertia = false;
          scrollView.elastic = false;
          scrollView.cancelInnerEvents = true;
          // onEnable ran when addComponent created an empty ScrollView. Re-run
          // its enable hooks now that content exists so content/view size events
          // are registered and its first boundary is measured from the real
          // viewport instead of the freshly created zero-sized helper node.
          scrollView.enabled = false;
          scrollView.enabled = true;
        }
      }
    } catch { /* optional in structural tests */ }
    return scrollView;
  }

  /** Re-measure after our measure pass has changed viewport/content sizes. */
  private refreshScrollGeometry(scrollView: any): void {
    if (!scrollView) return;
    try {
      if (typeof scrollView._calculateBoundary === 'function') scrollView._calculateBoundary();
    } catch { /* optional in structural tests */ }
  }

  private scrollTo(binding: AuxContainerBinding, y: number): void {
    if (!binding.scrollView) return;
    try {
      const Vec2Ctor = ccAny('Vec2');
      const offset = Vec2Ctor ? new Vec2Ctor(0, y) : { x: 0, y };
      binding.scrollView.scrollToOffset(offset, 0, false);
    } catch { /* structural mock or not yet active */ }
  }

  private applyScroll(binding: AuxContainerBinding, maxOffset: number, pageKey: string, previousOffset?: number | null): void {
    const previous = binding.pageKey;
    const same = previous === pageKey;
    let y = 0;
    if (same && binding.scrollView) {
      // Re-layout resets the content to the top before this call. Use the offset
      // captured before that reset when supplied; getScrollOffset() in Cocos is
      // derived from the live content position, not stored inside ScrollView.
      if (typeof previousOffset === 'number' && Number.isFinite(previousOffset)) {
        y = previousOffset;
      } else {
        try {
          const offset = binding.scrollView.getScrollOffset();
          y = Number(offset && offset.y) || 0;
        } catch { y = 0; }
      }
      // Cocos offsets are distances from the top edge, so they are positive.
      y = clamp(y, 0, maxOffset);
    }
    binding.pageKey = pageKey;
    this.scrollTo(binding, y);
  }

  private bindDirtyTargets(nodes: Node[]): void {
    for (const node of nodes) {
      if (AUX_PANELS.indexOf(node.name) < 0 && node.name !== 'AuxModal') continue;
      try {
        const n = node as unknown as { on?: (event: string, callback: (...args: unknown[]) => void, target?: unknown) => void };
        if (typeof n.on === 'function') {
          n.on.call(node, AUX_DIRTY_EVENT, this.onAuxLayoutDirty, this);
          this.dirtyTargets.push(node);
        }
      } catch { /* structural node double */ }
    }
  }

  private teardownAuxRuntime(): void {
    for (const binding of this.bindings.values()) {
      try { if (binding.scrollView && typeof binding.scrollView.stopAutoScroll === 'function') binding.scrollView.stopAutoScroll(); } catch { /* optional */ }
      for (const moved of binding.moved) {
        try {
          moveNode(moved.node, moved.parent);
          const setIndex = (moved.node as unknown as { setSiblingIndex?: (i: number) => void }).setSiblingIndex;
          if (typeof setIndex === 'function') setIndex.call(moved.node, moved.index);
        } catch { /* structural double */ }
      }
      try {
        const vp = binding.viewport as unknown as { removeFromParent?: () => void };
        if (typeof vp.removeFromParent === 'function') vp.removeFromParent();
        else if (binding.viewport.parent) binding.viewport.parent.removeChild(binding.viewport);
      } catch { /* already detached */ }
      try { binding.viewport.destroy(); } catch { /* structural double */ }
    }
    this.bindings.clear();
    for (const node of this.dirtyTargets) {
      try {
        const n = node as unknown as { off?: (event: string, callback: (...args: unknown[]) => void, target?: unknown) => void };
        if (typeof n.off === 'function') n.off.call(node, AUX_DIRTY_EVENT, this.onAuxLayoutDirty, this);
      } catch { /* ignore */ }
    }
    this.dirtyTargets.length = 0;
    this.titleTextAfterIcon.clear();
    this.cardLayouts.clear();
  }

  private ensureListViewport(panelName: string, list: Node, plan: AuxPanelLayout, vp: NativeViewport, pageKey: string, itemNodes: Array<Node | null>): AuxContainerBinding {
    const key = 'list:' + panelName;
    let binding = this.bindings.get(key);
    if (binding && (binding.viewport as unknown as { parent?: Node | null }).parent !== list) binding = undefined;
    if (!binding) {
      const viewport = this.makeHelper('AuxLayout_ListViewport_' + panelName, list.layer);
      list.addChild(viewport);
      const content = this.makeHelper('AuxLayout_ListViewContent', list.layer);
      this.setAnchor(content, 0.5, 1);
      viewport.addChild(content);
      const moved: AuxContainerBinding['moved'] = [];
      for (const item of itemNodes) {
        if (!item) continue;
        const idx = childrenOf(list).indexOf(item);
        if (idx >= 0) moved.push({ node: item, parent: list, index: idx });
      }
      for (const m of moved) moveNode(m.node, content);
      binding = { key, viewport, content, scrollView: null, host: list, moved, pageKey: '' };
      this.bindings.set(key, binding);
    }
    // Read the live offset before placeLocal moves the content back to the top.
    let previousOffset: number | null = null;
    if (binding.scrollView && binding.pageKey === pageKey) {
      try {
        const offset = binding.scrollView.getScrollOffset();
        if (Number.isFinite(Number(offset && offset.y))) previousOffset = Number(offset.y);
      } catch { previousOffset = null; }
    }
    const p = rectToCocosCenter(plan.listViewport, vp);
    this.placeLocal(binding.viewport, p.x, p.y, plan.listViewport.width, plan.listViewport.height);
    this.placeLocal(binding.content, 0, plan.listViewport.height / 2, plan.listContent.width, plan.listContent.height);
    // Attach after the first measurement: the ScrollView content setter and
    // enable hooks must see real viewport/content sizes for their boundaries.
    if (!binding.scrollView) binding.scrollView = this.attachScroll(binding.viewport, binding.content);
    this.refreshScrollGeometry(binding.scrollView);
    this.applyScroll(binding, plan.maxOffset, pageKey, previousOffset);
    return binding;
  }

  private ensureModalBody(modal: Node, body: Node | null, plan: AuxModalLayout, vp: NativeViewport, pageKey: string): AuxContainerBinding {
    const key = 'modal:body';
    let binding = this.bindings.get(key);
    if (binding && (binding.viewport as unknown as { parent?: Node | null }).parent !== modal) binding = undefined;
    if (!binding) {
      const viewport = this.makeHelper('AuxLayout_ModalBodyViewport', modal.layer);
      modal.addChild(viewport);
      const content = this.makeHelper('AuxLayout_ModalBodyContent', modal.layer);
      this.setAnchor(content, 0.5, 1);
      viewport.addChild(content);
      const moved: AuxContainerBinding['moved'] = [];
      if (body) {
        const idx = childrenOf(modal).indexOf(body);
        moved.push({ node: body, parent: modal, index: idx >= 0 ? idx : 0 });
        moveNode(body, content);
      }
      binding = { key, viewport, content, scrollView: null, host: modal, moved, pageKey: '' };
      this.bindings.set(key, binding);
    }
    let previousOffset: number | null = null;
    if (binding.scrollView && binding.pageKey === pageKey) {
      try {
        const offset = binding.scrollView.getScrollOffset();
        if (Number.isFinite(Number(offset && offset.y))) previousOffset = Number(offset.y);
      } catch { previousOffset = null; }
    }
    const p = rectToCocosCenter(plan.bodyViewport, vp);
    this.placeLocal(binding.viewport, p.x, p.y, plan.bodyViewport.width, plan.bodyViewport.height);
    this.placeLocal(binding.content, 0, plan.bodyViewport.height / 2, plan.bodyContent.width, plan.bodyContent.height);
    if (!binding.scrollView) binding.scrollView = this.attachScroll(binding.viewport, binding.content);
    this.refreshScrollGeometry(binding.scrollView);
    this.applyScroll(binding, plan.maxOffset, pageKey, previousOffset);
    return binding;
  }

  private readCardInput(item: Node): AuxCardInput {
    const primaryNode = childNamed(item, 'PrimaryButton');
    const secondaryNode = childNamed(item, 'SecondaryButton');
    const primary = nodeText(primaryNode);
    const secondary = nodeText(secondaryNode);
    const primaryPresent = nodeActive(primaryNode) && primary.trim().length > 0;
    const secondaryPresent = nodeActive(secondaryNode) && secondary.trim().length > 0;
    return {
      name: nodeText(childNamed(item, 'NameLabel')),
      meta: nodeText(childNamed(item, 'MetaLabel')),
      body: nodeText(childNamed(item, 'BodyLabel')),
      state: nodeText(childNamed(item, 'StateLabel')),
      primary,
      secondary,
      primaryPresent, secondaryPresent,
      primaryEnabled: primaryPresent && nodeButtonEnabled(primaryNode),
      secondaryEnabled: secondaryPresent && nodeButtonEnabled(secondaryNode),
    };
  }

  private layoutAuxPanel(panel: Node, panelName: string, page: PageLayout): void {
    const vp = page.viewport;
    setSize(panel, vp.width, vp.height);
    try { panel.setPosition(0, 0, 0); } catch { /* test double */ }
    const title = childNamed(panel, 'TitleLabel');
    const summary = childNamed(panel, 'SummaryLabel');
    const tabNodes: Node[] = [];
    for (let i = 0; i < 4; i += 1) {
      const tab = childNamed(panel, 'Tab' + i);
      if (tab && nodeActive(tab)) tabNodes.push(tab);
    }
    const list = childNamed(panel, 'ListRoot');
    const existing = this.bindings.get('list:' + panelName);
    const itemNodes: Array<Node | null> = [];
    for (let i = 0; i < 6; i += 1) {
      let item = list ? childNamed(list, 'Item' + i) : null;
      if (!item && existing) item = childNamed(existing.content, 'Item' + i);
      itemNodes.push(item);
    }
    const activeIndexes: number[] = [];
    const cards: AuxCardInput[] = [];
    for (let i = 0; i < itemNodes.length; i += 1) {
      const item = itemNodes[i];
      if (item && nodeActive(item)) { activeIndexes.push(i); cards.push(this.readCardInput(item)); }
    }
    const back = childNamed(panel, 'BackButton');
    const prev = childNamed(panel, 'PrevButton');
    const next = childNamed(panel, 'NextButton');
    const confirm = childNamed(panel, 'ConfirmButton');
    const cancel = childNamed(panel, 'CancelButton');
    const active = { prev: nodeActive(prev), next: nodeActive(next), confirm: nodeActive(confirm), cancel: nodeActive(cancel), back: nodeActive(back) };
    const labels = {
      back: nodeText(back) || '返回', prev: nodeText(prev) || '上一页', next: nodeText(next) || '下一页',
      confirm: nodeText(confirm), cancel: nodeText(cancel) || '取消',
    };
    const tabTexts = tabNodes.map(nodeText);
    // The selected tab carries the controller's "●" marker; this gives rows their
    // category (e.g. EarlyUnlock weapons vs heroes) without reading private state.
    const selectedTab = tabTexts.find(t => t.includes('●')) ?? tabTexts.find(t => t.includes('▶')) ?? '';
    const plan = computeAuxPanelLayout({
      viewport: { width: vp.width, height: vp.height, safeTop: page.safeTop, safeBottom: page.safeBottom },
      title: nodeText(title), summary: nodeText(summary), tabs: tabTexts, items: cards, active, labels,
    });
    if (title) {
      this.placeInParent(title, plan.title, vp);
      this.titleTextAfterIcon.add(title);
      const icon = this.items.find(it => it.kind === 'host' && it.host === title && it.slot === 'title');
      if (icon) {
        const tc = rectToCocosCenter(plan.title, vp), ic = rectToCocosCenter(plan.titleIcon, vp);
        this.placeLocal(icon.node, ic.x - tc.x, ic.y - tc.y, plan.titleIcon.width, plan.titleIcon.height);
      }
    }
    if (summary) this.placeInParent(summary, plan.summary, vp);
    for (let i = 0; i < tabNodes.length && i < plan.tabs.length; i += 1) {
      const tab = tabNodes[i], rect = plan.tabs[i];
      this.placeInParent(tab, rect, vp);
      const lab = childLabelNode(tab);
      if (lab) this.placeLocal(lab, 0, 0, Math.max(20, rect.width - 16), Math.max(24, rect.height - 8));
    }
    if (list) {
      setSize(list, vp.width, vp.height);
      try { list.setPosition(0, 0, 0); } catch { /* test double */ }
      const pageKey = nodeText(title) + '|' + tabNodes.map(nodeText).join('|') + '|' + cards.map(c => c.name).join('|');
      this.ensureListViewport(panelName, list, plan, vp, pageKey, itemNodes);
      const contentW = plan.listContent.width;
      for (let k = 0; k < activeIndexes.length; k += 1) {
        const i = activeIndexes[k], item = itemNodes[i], rect = plan.items[k], card = plan.cards[k];
        if (!item || !rect || !card) continue;
        this.cardLayouts.set(item, card);
        this.placeLocal(item, rect.x + rect.width / 2 - contentW / 2, -(rect.y + rect.height / 2), rect.width, rect.height);
        this.layoutAuxCardContents(item, rect.width, rect.height, card);
        this.updateSemanticIcon(panelName, item, cards[k].name, i, selectedTab);
      }
    }
    const placeButton = (node: Node | null, rect: Rect | null): void => {
      if (!node || !rect) return;
      this.placeInParent(node, rect, vp);
      this.fitButtonLabel(node, rect.width, rect.height);
    };
    placeButton(back, plan.back); placeButton(prev, plan.prev); placeButton(next, plan.next);
    placeButton(confirm, plan.confirm); placeButton(cancel, plan.cancel);
    this.updateSemanticButtonIcon(confirm, semanticAuxButtonIcon(panelName, nodeText(confirm)));
    this.updateSemanticButtonIcon(cancel, semanticAuxButtonIcon(panelName, nodeText(cancel)));
  }

  private layoutAuxCardContents(item: Node, width: number, height: number, card: AuxCardLayout): void {
    const placeField = (name: string, rect: Rect): void => {
      const node = childNamed(item, name);
      if (!node || rect.width <= 0 || rect.height <= 0) return;
      this.placeLocal(node, rect.x + rect.width / 2 - width / 2, height / 2 - (rect.y + rect.height / 2), rect.width, rect.height);
    };
    placeField('NameLabel', card.name); placeField('MetaLabel', card.meta);
    placeField('BodyLabel', card.body); placeField('StateLabel', card.state);
    const placeCardButton = (name: string, rect: Rect | null): void => {
      const node = childNamed(item, name); if (!node) return;
      if (!rect) { try { node.active = false; } catch { /* ignore */ } return; }
      this.placeLocal(node, rect.x + rect.width / 2 - width / 2, height / 2 - (rect.y + rect.height / 2), rect.width, rect.height);
      this.fitButtonLabel(node, rect.width, rect.height);
    };
    placeCardButton('PrimaryButton', card.primary); placeCardButton('SecondaryButton', card.secondary);
  }

  private fitButtonLabel(button: Node, width: number, height: number): void {
    const label = childLabelNode(button); if (!label) return;
    const withIcon = childrenOf(button).some(c => c.name.startsWith('SkinIcon_'));
    let x = 0, widthForText = Math.max(20, width - 24), heightForText = Math.max(20, height - 12);
    if (withIcon) {
      const size = pixelFit(Math.max(16, Math.min(40, width * 0.34, height * 0.72)));
      const pad = clamp(width * 0.07, 10, 20);
      const start = pad + size + 8;
      widthForText = Math.max(20, width - start - 10);
      x = -width / 2 + start + widthForText / 2;
    }
    this.placeLocal(label, x, 0, widthForText, heightForText);
  }

  private updateSemanticButtonIcon(button: Node | null, id: string | null): void {
    if (!button || !id) return;
    const item = this.items.find(it => it.kind === 'host' && it.role === 'button' && it.host === button && it.slot === 'left');
    if (!item || item.atlasId === id) return;
    let frame: SpriteFrame | null = null;
    try { frame = this.atlas?.frame(id) ?? null; } catch { frame = null; }
    if (!frame) return;
    try {
      const SpriteCtor = ccAny('Sprite');
      const sp = SpriteCtor ? item.node.getComponent(SpriteCtor) as unknown as { spriteFrame?: unknown } | null : null;
      if (sp) { sp.spriteFrame = frame; item.atlasId = id; }
    } catch { /* structural double */ }
  }

  private updateSemanticIcon(panelName: string, item: Node, name: string, index: number, selectedTab = ''): void {
    const sprite = this.itemSpriteByHost.get(item); if (!sprite) return;
    const id = semanticAuxRowIcon(panelName, name, index, selectedTab);
    if (id === sprite.atlasId) return;
    let frame: SpriteFrame | null = null;
    try { frame = this.atlas?.frame(id) ?? null; } catch { frame = null; }
    if (!frame) return;
    try {
      // The Sprite component lives on the skin-owned child; the item is only its host.
      const SpriteCtor = ccAny('Sprite'); const sp = SpriteCtor ? sprite.node.getComponent(SpriteCtor) as unknown as { spriteFrame?: unknown } | null : null;
      if (sp) { sp.spriteFrame = frame; sprite.atlasId = id; }
    } catch { /* structural double */ }
  }

  private layoutAuxModal(modal: Node, page: PageLayout): void {
    const vp = page.viewport;
    setSize(modal, vp.width, vp.height);
    try { modal.setPosition(0, 0, 0); } catch { /* test double */ }
    const title = childNamed(modal, 'TitleLabel');
    // After the first layout the body lives inside the scroll content; look it up there
    // too so a viewport change re-measures the same text instead of an empty string.
    const existingBody = this.bindings.get('modal:body');
    const body = childNamed(modal, 'BodyLabel') ?? (existingBody ? childNamed(existingBody.content, 'BodyLabel') : null);
    const primary = childNamed(modal, 'PrimaryButton');
    const secondary = childNamed(modal, 'SecondaryButton');
    const primaryPresent = nodeActive(primary) && nodeText(primary).trim().length > 0;
    const secondaryPresent = nodeActive(secondary) && nodeText(secondary).trim().length > 0;
    const plan = computeAuxModalLayout({
      viewport: { width: vp.width, height: vp.height, safeTop: page.safeTop, safeBottom: page.safeBottom },
      title: nodeText(title), body: nodeText(body), primary: nodeText(primary), secondary: nodeText(secondary),
      primaryPresent, secondaryPresent,
      primaryEnabled: primaryPresent && nodeButtonEnabled(primary),
      secondaryEnabled: secondaryPresent && nodeButtonEnabled(secondary),
    });
    if (title) {
      this.placeInParent(title, plan.title, vp);
      this.titleTextAfterIcon.add(title);
      const icon = this.items.find(it => it.kind === 'host' && it.host === title && it.slot === 'title');
      if (icon) {
        const tc = rectToCocosCenter(plan.title, vp), ic = rectToCocosCenter(plan.titleIcon, vp);
        this.placeLocal(icon.node, ic.x - tc.x, ic.y - tc.y, plan.titleIcon.width, plan.titleIcon.height);
      }
    }
    const signature = nodeActive(modal) ? ('modal|' + nodeText(title) + '|' + nodeText(body) + '|' + nodeText(primary) + '|' + nodeText(secondary)) : '__closed__';
    this.ensureModalBody(modal, body, plan, vp, signature);
    if (body) {
      const w = plan.bodyContent.width;
      this.placeLocal(body, plan.bodyText.x + plan.bodyText.width / 2 - w / 2, -(plan.bodyText.y + plan.bodyText.height / 2), plan.bodyText.width, plan.bodyText.height);
    }
    if (primary && plan.primary) { this.placeInParent(primary, plan.primary, vp); this.fitButtonLabel(primary, plan.primary.width, plan.primary.height); }
    if (secondary && plan.secondary) { this.placeInParent(secondary, plan.secondary, vp); this.fitButtonLabel(secondary, plan.secondary.width, plan.secondary.height); }
  }
}
