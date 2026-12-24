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
const UPGRADE_ICONS = ['upgrade01_eternal_lamp_oil', 'upgrade02_spring_revival', 'upgrade03_paper_talisman', 'upgrade04_night_walking_boots', 'upgrade05_finger_flame', 'upgrade06_wide_paper_lampshade'];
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

export class NativeSkin {
  private readonly atlas: NativeSkinAtlas | null;
  private readonly roots: NativeSkinRootsInput;
  private viewport: NativeViewport;
  private insets: { top?: number; bottom?: number } | null = null;
  private items: SkinItem[] = [];
  private bound: Node[] = [];
  private missing = 0;
  private boundPages = 0;
  private disposed = false;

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
    const changed = candidates.length !== this.bound.length || candidates.some((n, i) => n !== this.bound[i]);
    if (changed) {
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
      seen.add(current.n); out.push(current.n);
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
          this.addSprite(item, 'SkinItem_' + name + '_' + i, id, 32, 'item', name + ':' + i, name, item, String(i));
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
      if (!icon) icon = this.iconForLooseName(name.toLowerCase());
      if (icon) this.addSprite(node, 'SkinIcon_' + icon, icon, 40, 'host', 'button', node.name, node, 'left');
    }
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
      return item;
    } catch {
      this.missing += 1;
      return null;
    }
  }

  private destroyItem(item: SkinItem): void {
    const index = this.items.indexOf(item);
    if (index >= 0) this.items.splice(index, 1);
    try {
      if (typeof item.node.removeFromParent === 'function') item.node.removeFromParent();
      if (typeof item.node.destroy === 'function') item.node.destroy();
    } catch { /* already destroyed with scene */ }
  }

  private removeAllItems(): void {
    for (const item of [...this.items]) this.destroyItem(item);
    this.items = [];
  }

  private pageLayout(): PageLayout {
    return computePageLayout(this.viewport, this.insets ?? undefined);
  }

  private layoutAll(): void {
    const page = this.pageLayout();
    const nodes = this.bound;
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
      const size = item.page === 'BootPage' ? 96 : (item.page === 'HomePage' ? 64 : 64);
      const gap = item.page === 'HomePage' ? clamp((Math.min(vp.width - 80, 560) - size * count) / Math.max(1, count - 1), 6, 24) : 14;
      const rowWidth = size * count + gap * (count - 1);
      const x = (vp.width - rowWidth) / 2 + index * (size + gap);
      const y = (this.insets?.top ?? page.safeTop) + (wide ? 6 : 10);
      this.placeInParent(item.node, { x, y, width: size, height: size }, vp);
      return;
    }
    if (item.kind === 'item') {
      const host = item.host; if (!host) return;
      const { width, height } = nodeSize(host);
      const size = pixelFit(Math.min(48, Math.max(16, height * 0.45)));
      const padX = clamp(width * 0.03, 10, 18);
      const x = -width / 2 + padX + size / 2;
      this.placeLocal(item.node, x, 0, size, size);
      return;
    }
    const host = item.host; if (!host) return;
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

  private layoutAuxPanel(panel: Node, panelName: string, page: PageLayout): void {
    const vp = page.viewport;
    setSize(panel, vp.width, vp.height);
    try { panel.setPosition(0, 0, 0); } catch { /* test double */ }
    const header = page.header;
    const summaryH = clamp(header.height * 0.25, 30, 46);
    const tabH = clamp(header.height * 0.28, 38, 52);
    const titleH = clamp(header.height * 0.36, 38, 66);
    const titleW = Math.min(header.width - 8, 640);
    const title = childNamed(panel, 'TitleLabel');
    if (title) this.placeInParent(title, { x: (vp.width - titleW) / 2, y: header.y + header.height * 0.21 - titleH / 2, width: titleW, height: titleH }, vp);
    const summaryW = Math.min(header.width - 8, 650);
    const summary = childNamed(panel, 'SummaryLabel');
    if (summary) this.placeInParent(summary, { x: (vp.width - summaryW) / 2, y: header.y + header.height * 0.54 - summaryH / 2, width: summaryW, height: summaryH }, vp);
    const tabRowW = Math.min(header.width, 720);
    const tabGap = clamp(tabRowW * 0.018, 6, 12);
    const tabW = (tabRowW - tabGap * 3) / 4;
    for (let i = 0; i < 4; i += 1) {
      const tab = childNamed(panel, 'Tab' + i);
      if (!tab) continue;
      this.placeInParent(tab, { x: (vp.width - tabRowW) / 2 + i * (tabW + tabGap), y: header.y + header.height * 0.855 - tabH / 2, width: tabW, height: tabH }, vp);
    }
    const list = childNamed(panel, 'ListRoot');
    if (list) {
      setSize(list, vp.width, vp.height);
      try { list.setPosition(0, 0, 0); } catch { /* test double */ }
      const columns = responsiveColumns(page.body.width, { preferred: 3, minCardWidth: 340, gap: 14 });
      const grid = computeGridLayout(6, page.body, { columns, gap: 14, rowGap: 10, maxCardHeight: 132, maxCardWidth: 680 });
      for (let i = 0; i < 6; i += 1) {
        const item = childNamed(list, 'Item' + i);
        if (!item || !grid.cells[i]) continue;
        const rect = grid.cells[i];
        const p = rectToCocosCenter(rect, vp);
        setSize(item, rect.width, rect.height);
        try { item.setPosition(p.x, p.y, 0); } catch { /* test double */ }
        this.layoutAuxItemContents(item, rect.width, rect.height);
      }
    }
    setSize(panel, vp.width, vp.height);
    // Footer controls: pager row and action row stay above the bottom safe area.
    const footer = page.footer;
    const padX = clamp(footer.width * 0.02, 4, 12);
    const rowH = clamp(footer.height * 0.31, 48, 60);
    const bottomY = footer.y + footer.height - clamp(footer.height * 0.05, 4, 10) - rowH / 2;
    const pagerY = bottomY - rowH - clamp(footer.height * 0.045, 4, 10);
    const centerX = vp.width / 2;
    const backW = clamp(footer.width * 0.25, 104, 176);
    const confirmW = clamp(footer.width * 0.4, 170, 300);
    const cancelW = clamp(footer.width * 0.22, 96, 160);
    const gap = 10;
    const bottomTotal = backW + confirmW + cancelW + gap * 2;
    const bx = centerX - bottomTotal / 2;
    this.placeButton(childNamed(panel, 'BackButton'), bx + backW / 2, bottomY, backW, rowH, vp);
    this.placeButton(childNamed(panel, 'ConfirmButton'), bx + backW + gap + confirmW / 2, bottomY, confirmW, rowH, vp);
    this.placeButton(childNamed(panel, 'CancelButton'), bx + backW + gap + confirmW + gap + cancelW / 2, bottomY, cancelW, rowH, vp);
    const pagerW = clamp(footer.width * 0.28, 150, 260);
    const pagerGap = clamp(footer.width * 0.02, 8, 16);
    const pagerShift = pagerW / 2 + pagerGap / 2;
    this.placeButton(childNamed(panel, 'PrevButton'), centerX - pagerShift, pagerY, pagerW, rowH, vp);
    this.placeButton(childNamed(panel, 'NextButton'), centerX + pagerShift, pagerY, pagerW, rowH, vp);
    void padX; void panelName;
  }

  private placeButton(node: Node | null, centerX: number, centerY: number, width: number, height: number, vp: NativeViewport): void {
    if (!node) return;
    this.placeInParent(node, { x: centerX - width / 2, y: centerY - height / 2, width, height }, vp);
  }

  private layoutAuxItemContents(item: Node, width: number, height: number): void {
    const padX = clamp(width * 0.03, 10, 18);
    const iconSize = pixelFit(Math.min(48, Math.max(16, height * 0.45)));
    const reserve = iconSize + 8;
    const left = -width / 2 + padX + reserve;
    const right = width / 2 - padX;
    const innerW = Math.max(40, right - left);
    const topPad = clamp(height * 0.06, 4, 8);
    const bottomPad = clamp(height * 0.07, 4, 8);
    const rowGap = clamp(height * 0.05, 3, 6);
    const topH = clamp(height * 0.25, 20, 28);
    // Keep the authored 24px button label fully inside the tactile hit box.
    const buttonH = clamp(height * 0.27, 26, 32);
    const topCenter = height / 2 - topPad - topH / 2;
    const buttonCenter = -height / 2 + bottomPad + buttonH / 2;
    const middleTop = topCenter - topH / 2;
    const middleBottom = buttonCenter + buttonH / 2;
    const middleH = Math.max(16, middleTop - middleBottom);
    const middleCenter = (middleTop + middleBottom) / 2;
    const gap = clamp(innerW * 0.025, 4, 12);
    const nameW = (innerW - gap) * 0.48;
    const metaW = innerW - gap - nameW;
    this.placeLocalChild(item, 'NameLabel', left + nameW / 2, topCenter, nameW, topH);
    this.placeLocalChild(item, 'MetaLabel', left + nameW + gap + metaW / 2, topCenter, metaW, topH);
    const bodyW = (innerW - gap) * 0.55;
    const stateW = innerW - gap - bodyW;
    this.placeLocalChild(item, 'BodyLabel', left + bodyW / 2, middleCenter, bodyW, middleH);
    this.placeLocalChild(item, 'StateLabel', left + bodyW + gap + stateW / 2, middleCenter, stateW, middleH);
    const primaryW = (innerW - gap) * 0.55;
    const secondaryW = innerW - gap - primaryW;
    this.placeLocalChild(item, 'PrimaryButton', left + primaryW / 2, buttonCenter, primaryW, buttonH);
    this.placeLocalChild(item, 'SecondaryButton', left + primaryW + gap + secondaryW / 2, buttonCenter, secondaryW, buttonH);
  }

  private placeLocalChild(parent: Node, name: string, x: number, y: number, width: number, height: number): void {
    const child = childNamed(parent, name);
    if (child) this.placeLocal(child, x, y, width, height);
  }

  private layoutAuxModal(modal: Node, page: PageLayout): void {
    const vp = page.viewport;
    setSize(modal, vp.width, vp.height);
    try { modal.setPosition(0, 0, 0); } catch { /* test double */ }
    const availH = Math.max(280, vp.height - page.safeTop - page.safeBottom - page.gutter * 2);
    const dialogW = Math.min(640, vp.width - page.gutter * 2);
    const dialogH = Math.min(620, availH);
    const dialogX = (vp.width - dialogW) / 2;
    const dialogY = (vp.height - dialogH) / 2;
    const padX = clamp(dialogW * 0.07, 16, 44);
    const titleH = clamp(dialogH * 0.11, 40, 68);
    const topPad = clamp(dialogH * 0.045, 10, 26);
    const buttonH = clamp(dialogH * 0.145, 44, 86);
    const bottomPad = clamp(dialogH * 0.05, 10, 26);
    const gap = clamp(dialogH * 0.022, 6, 12);
    const innerW = dialogW - padX * 2;
    const title = childNamed(modal, 'TitleLabel');
    if (title) this.placeInParent(title, { x: dialogX + padX, y: dialogY + topPad, width: innerW, height: titleH }, vp);
    const secondY = dialogY + dialogH - bottomPad - buttonH;
    const firstY = secondY - gap - buttonH;
    const bodyY = dialogY + topPad + titleH + gap;
    const bodyH = Math.max(30, firstY - gap - bodyY);
    const body = childNamed(modal, 'BodyLabel');
    if (body) this.placeInParent(body, { x: dialogX + padX, y: bodyY, width: innerW, height: bodyH }, vp);
    const buttonW = Math.min(440, innerW);
    const buttonX = (vp.width - buttonW) / 2;
    const primary = childNamed(modal, 'PrimaryButton'); if (primary) this.placeInParent(primary, { x: buttonX, y: firstY, width: buttonW, height: buttonH }, vp);
    const secondary = childNamed(modal, 'SecondaryButton'); if (secondary) this.placeInParent(secondary, { x: buttonX, y: secondY, width: buttonW, height: buttonH }, vp);
  }
}
