/** Native auxiliary pages: Growth, Settings, Profile, Codex, Achievements, HowTo, EarlyUnlock.
 * The view-model is derived from the real AccountSnapshot. All writes go through
 * LocalAccountBackend / AdRewardService; no visual-only fake state is kept here.
 * Scene shell (AuxPagesHost) is edited in Cocos Creator; this controller only
 * looks up named nodes and writes Label/active state.
 */
import * as ccNS from 'cc';
import { _decorator, Component, Label, Node } from 'cc';
import type { LocalAccountBackend } from '../app/localBackend';
import { settingsOrDefaults } from '../app/localBackend';
import { ACCOUNT_POLICY } from '../app/policy';
import {
  buildAchievementCards,
  buildUpgradeCards,
  ad04RemainingToday,
  localDateKey,
  upgradeOwnedPaid,
  codexPassiveSlots,
  codexEnemySlots,
  codexMapObjectSlots,
  codexWeaponSlots,
  type AchievementCardModel,
  type CodexSlot,
  type SnapshotLike,
  type UpgradeCardModel,
} from '../app/viewModels';
import {
  achievementTitle,
  adName,
  enemyName,
  heroName,
  mapObjectName,
  passiveName,
  upgradeEffectText,
  upgradeName,
  weaponName,
} from '../app/i18n';
import { getMetaRuntime } from '../app/metaAuthority';
import { AdRewardService, type AdRewardView } from '../core/account/ad-reward-service';
import { MockAdPort } from '../platform/mock-ad-port';
import { GAME_DATA } from '../data/gameData';
import { friendlyStorageFailureNotice } from '../app/native-feedback';

const { ccclass } = _decorator;

export const AUX_PAGE_IDS = ['growth', 'settings', 'profile', 'howto', 'codex', 'achievements', 'earlyUnlock'] as const;
export type AuxPageId = typeof AUX_PAGE_IDS[number];

const PANEL_NAMES: Record<AuxPageId, string> = {
  growth: 'GrowthPanel',
  settings: 'SettingsPanel',
  profile: 'ProfilePanel',
  howto: 'HowToPanel',
  codex: 'CodexPanel',
  achievements: 'AchievementsPanel',
  earlyUnlock: 'EarlyUnlockPanel',
};
const PAGE_TITLES: Record<AuxPageId, string> = {
  growth: '成长', settings: '设置', profile: '个人档案', howto: '玩法说明', codex: '图鉴', achievements: '成就', earlyUnlock: '提前解锁',
};
const PAGE_SIZE = 6;
const MOCK_AD_NOTICE = '开发模拟广告（非真实平台）';

type SettingKey = 'music' | 'sfx' | 'screenShake' | 'damageNumbers' | 'highContrast';
const SETTING_ROWS: readonly { key: SettingKey; label: string; desc: string }[] = [
  { key: 'music', label: '音乐', desc: '立即静音或恢复背景音乐与环境声。' },
  { key: 'sfx', label: '音效', desc: '立即静音或恢复武器音效与按钮音。' },
  { key: 'screenShake', label: '屏幕震动', desc: '关闭后不再震动画面，命中反馈仍保留。' },
  { key: 'damageNumbers', label: '伤害数字', desc: '关闭后不画伤害数字，判定与预警不受影响。' },
  { key: 'highContrast', label: '高对比描边', desc: '为敌人、弹道与预警增加高对比描边。' },
];

interface RenderItem {
  name: string;
  meta: string;
  body: string;
  state: string;
  primary: string;
  secondary: string;
  primaryEnabled: boolean;
  secondaryEnabled: boolean;
}
interface RenderView {
  summary: string;
  tabs: { label: string; selected: boolean }[];
  items: RenderItem[];
  page: number;
  pages: number;
  prev: boolean;
  next: boolean;
  confirm: { label: string } | null;
  cancel: { label: string } | null;
}
interface ModalView {
  title: string;
  body: string;
  primary: string;
  secondary: string;
  primaryActive: boolean;
  secondaryActive: boolean;
}

type ModalState =
  | { kind: 'confirm-purchase'; id: string; targetLevel: number; cost: number }
  | { kind: 'confirm-disable'; id: string }
  | { kind: 'confirm-refund'; id: string; refund: number }
  | { kind: 'confirm-equip'; id: string }
  | { kind: 'confirm-reset-1' }
  | { kind: 'confirm-reset-2' }
  | { kind: 'error'; title: string; body: string }
  | { kind: 'ad' };

export interface AuxHostOptions {
  /** Real LocalAccountBackend owned by the app host. */
  backend: LocalAccountBackend;
  /** Reuse the host's existing AdRewardService (optional); otherwise the controller owns a MockAdPort-backed one. */
  adService?: AdRewardService | null;
  adPort?: MockAdPort | null;
  now?: () => number;
  onToast?: (message: string) => void;
  onRefresh?: () => void;
  onClose?: () => void;
  onPageChange?: (page: AuxPageId | null) => void;
  /** Host scene router hook: called after an in-page cross-link navigates. */
  onNavigate?: (page: AuxPageId) => void;
}
export type AuxAttachOptions = AuxHostOptions;

const HOWTO_PAGES: readonly (readonly { name: string; body: string }[])[] = [
  [
    { name: '移动与攻击', body: '在画面下方区域单指拖动，角色按拖动方向移动，松手即停。武器会自动攻击，没有攻击键。' },
    { name: '一局规则', body: '一局统一为 20:00，三个主题关卡只是地图外观与地形不同，规则数值相同。' },
    { name: '到达即通关', body: '到达 20:00 且存活即通关。最终首领是可选挑战，不是通关门槛。' },
    { name: '20:00 的选择', body: '到达时限后可选择结束本局并结算，也可继续无尽模式；无尽不是通关前置。' },
    { name: '升级三选一', body: '升级时从三张卡牌中选择一张，选择后立即生效。' },
    { name: '武器与被动', body: '最多携带 5 件武器与 4 件被动。武器可升到 L6，满足条件后可进化为更强的最终形态。' },
  ],
  [
    { name: '4:00 进化宝箱', body: '每局到 4:00 必定出现一个进化宝箱，必须主动靠近并接触拾取，不会自动吸附。' },
    { name: '精英与宝箱', body: '强化精英出现与击杀只额外提供普通宝箱，不影响进化宝箱的固定出现。' },
    { name: '局外成长', body: '用金币在成长页购买永久强化。关闭的强化不会在下一局生效，退款会退还该强化全部实付金币。' },
    { name: '暂停与存档', body: '右上角可暂停；切到后台或失去焦点会先暂停。进度只保存在本机，没有云存档。' },
    { name: '离线与广告', body: '核心内容完全可离线游玩。广告是玩家主动选择的激励视频，失败或未看完不会发放奖励。' },
    { name: '提示', body: '可以从设置管理存档。开始下一局前，先确认当前装备与强化状态。' },
  ],
];

function normPage(raw: string): AuxPageId | null {
  const s = String(raw ?? '').replace(/[\s_-]/g, '').toLowerCase();
  for (const id of AUX_PAGE_IDS) if (id.toLowerCase() === s || PANEL_NAMES[id].toLowerCase() === s + 'panel') return id;
  if (s === 'howtostart' || s === 'guide') return 'howto';
  return null;
}
function findNode(root: Node | null | undefined, name: string): Node | null {
  if (!root) return null;
  const direct = root.getChildByName(name) as unknown as Node | null;
  if (direct) return direct;
  const children = (root as unknown as { children?: Node[] }).children;
  if (!children) return null;
  for (let i = 0; i < children.length; i += 1) {
    const found = findNode(children[i], name);
    if (found) return found;
  }
  return null;
}
function labelComp(node: Node | null | undefined): Label | null {
  if (!node) return null;
  try {
    const direct = node.getComponent(Label) as unknown as Label | null;
    if (direct) return direct;
    const child = node.getChildByName('Label') as unknown as Node | null;
    if (child) return child.getComponent(Label) as unknown as Label | null;
  } catch (_e) { /* detached node */ }
  return null;
}
function setText(node: Node | null | undefined, text: string): void {
  const label = labelComp(node);
  if (label) label.string = String(text ?? '');
}
type AuxLabelRole = 'pageTitle' | 'summary' | 'tab' | 'itemName' | 'itemMeta' | 'itemBody' | 'itemState' | 'itemButton' | 'footerButton' | 'pagerButton' | 'modalTitle' | 'modalBody' | 'modalButton';
const AUX_LABEL_STYLE: Record<AuxLabelRole, { size: number; line: number; align: number; wrap: boolean }> = {
  pageTitle: { size: 48, line: 60, align: 0, wrap: false },
  summary: { size: 24, line: 34, align: 1, wrap: true },
  tab: { size: 26, line: 36, align: 1, wrap: true },
  itemName: { size: 30, line: 40, align: 0, wrap: true },
  itemMeta: { size: 26, line: 34, align: 2, wrap: true },
  itemBody: { size: 26, line: 36, align: 0, wrap: true },
  itemState: { size: 26, line: 34, align: 2, wrap: true },
  itemButton: { size: 28, line: 36, align: 1, wrap: true },
  footerButton: { size: 28, line: 36, align: 1, wrap: true },
  pagerButton: { size: 28, line: 36, align: 1, wrap: true },
  modalTitle: { size: 40, line: 52, align: 0, wrap: true },
  modalBody: { size: 28, line: 40, align: 0, wrap: true },
  modalButton: { size: 30, line: 40, align: 1, wrap: true },
};
/** Apply explicit, non-shrinking text boxes. The old scene defaults were SHRINK at 16–24px, which
 * hid overflow by silently shrinking key copy instead of wrapping it. CLAMP + wrap is sized by
 * NativeSkin's measuring layout; no Label is allowed to shrink below these readable floors. */
function styleLabel(node: Node | null | undefined, role: AuxLabelRole): void {
  const label = labelComp(node) as unknown as Record<string, unknown> | null;
  if (!label) return;
  const style = AUX_LABEL_STYLE[role];
  try {
    label.fontSize = style.size;
    label.lineHeight = style.line;
    label.enableWrapText = style.wrap;
    label.overflow = 1;
    label.horizontalAlign = style.align;
    label.verticalAlign = 1;
  } catch (_e) { /* test doubles without engine label fields */ }
}
function emitAuxLayoutDirty(node: Node | null | undefined): void {
  if (!node) return;
  try { const n = node as unknown as { emit?: (event: string) => void }; if (typeof n.emit === 'function') n.emit('aux-layout-dirty'); } catch (_e) { /* not an event node */ }
}
type AuxButtonPart = { interactable?: boolean };
function buttonPart(node: Node | null | undefined): AuxButtonPart | null {
  if (!node) return null;
  try {
    const ButtonCtor = (ccNS as unknown as Record<string, unknown>).Button as (new () => unknown) | undefined;
    if (!ButtonCtor) return null;
    return (node.getComponent(ButtonCtor as never) as unknown as AuxButtonPart | null) ?? null;
  } catch (_e) { return null; }
}
function buttonIsEnabled(node: Node | null | undefined): boolean {
  const part = buttonPart(node);
  return !part || part.interactable !== false;
}
/** `present` controls visibility and `enabled` controls interactivity. A disabled
 * action must stay on screen with its copy so players can see why it is unavailable. */
function setButton(node: Node | null | undefined, text: string, present: boolean, enabled: boolean = present): void {
  if (!node) return;
  const shown = !!present;
  node.active = shown;
  const part = buttonPart(node);
  if (part) part.interactable = shown && !!enabled;
  if (!shown) return;
  const labNode = findNode(node, 'Label') || node;
  const label = labelComp(labNode) || labelComp(node);
  if (label) label.string = String(text ?? '');
}
function asAny(v: unknown): any { return v as any; }
/** Never show backend diagnostics in the auxiliary pages: only stable player-facing recovery copy. */
function failedSaveNotice(prefix: string, _detail?: unknown): string { return prefix + '。' + friendlyStorageFailureNotice(_detail); }
function activeEnemyIds(): Set<string> {
  const out = new Set<string>();
  try {
    const data = asAny(GAME_DATA);
    const defs: any[] = Array.isArray(data.enemies?.enemies) ? data.enemies.enemies : [];
    const allIds: string[] = defs.map((d: any) => String(d.id));
    const resolve = (raw: unknown): string | null => {
      const key = String(raw ?? '').trim().toUpperCase();
      if (!key) return null;
      if (allIds.indexOf(key) >= 0) return key;
      const digits = key.replace(/[^0-9]/g, '');
      const prefix = key.replace(/[0-9]/g, '');
      if (!digits) return null;
      const padded = prefix + digits.padStart(2, '0');
      return allIds.indexOf(padded) >= 0 ? padded : null;
    };
    const stages: any[] = Array.isArray(data.stages?.stages) ? data.stages.stages : [];
    for (const stage of stages) {
      const allowed = Array.isArray(stage.allowed_enemy_ids) ? stage.allowed_enemy_ids : [];
      for (const raw of allowed) { const id = resolve(raw); if (id) out.add(id); }
      const elite = resolve(stage.elite_id); if (elite) out.add(elite);
      const boss = resolve(stage.boss_id); if (boss) out.add(boss);
    }
  } catch (_e) { /* caller treats empty config as missing */ }
  return out;
}
function activeMapObjectIds(): Set<string> {
  const out = new Set<string>();
  try {
    const maps: any[] = Array.isArray(asAny(GAME_DATA).maps?.maps) ? asAny(GAME_DATA).maps.maps : [];
    for (const map of maps) {
      const objs = map && typeof map.objects === 'object' && map.objects ? map.objects : {};
      for (const id of Object.keys(objs)) {
        const cfg = objs[id];
        if (cfg && Number(cfg.count) > 0) out.add(id);
      }
    }
  } catch (_e) { /* missing config */ }
  return out;
}
function activeWeaponIds(evolved: boolean): Set<string> {
  const out = new Set<string>();
  try {
    const list: any[] = Array.isArray(asAny(GAME_DATA).weapons?.weapons) ? asAny(GAME_DATA).weapons.weapons : [];
    for (const w of list) {
      const id = String(w.id ?? '');
      if (!id) continue;
      const isEvolved = String(w.form ?? '').toLowerCase() === 'evolution' || String(w.form ?? '').toLowerCase() === 'evolved';
      if (isEvolved === evolved) out.add(id);
    }
  } catch (_e) { /* missing config */ }
  return out;
}
function activePassiveIds(): Set<string> {
  const out = new Set<string>();
  try {
    const list: any[] = Array.isArray(asAny(GAME_DATA).passives?.passives) ? asAny(GAME_DATA).passives.passives : [];
    for (const p of list) if (p && p.id) out.add(String(p.id));
  } catch (_e) { /* missing config */ }
  return out;
}
function tabSummary(label: string, seen: number, total: number, selected: boolean): { label: string; selected: boolean } {
  return { label: (selected ? '● ' : '○ ') + label + ' ' + seen + '/' + total, selected };
}
/** Translate ad-policy reason codes before they reach a player-facing label; unknown codes stay hidden. */
function adReasonText(reason: string): string {
  switch (reason) {
    case 'ad_daily_limit': return '今日广告次数已用完';
    case 'ad_already_redeemed': return '该奖励已经领取';
    case 'already_owned': return '已拥有该内容';
    case 'already_qualified': return '已取得资格';
    case 'ad_not_eligible': return '该内容不在本期可选范围';
    default: return '';
  }
}
function paged<T>(list: readonly T[], rawPage: number): { rows: T[]; page: number; pages: number } {
  const pages = Math.max(1, Math.ceil(list.length / PAGE_SIZE));
  const page = Math.min(Math.max(0, Math.floor(Number(rawPage) || 0)), pages - 1);
  return { rows: list.slice(page * PAGE_SIZE, page * PAGE_SIZE + PAGE_SIZE), page, pages };
}
function emptyItem(): RenderItem {
  return { name: '', meta: '', body: '', state: '', primary: '', secondary: '', primaryEnabled: false, secondaryEnabled: false };
}

/** Pure-ish view controller over an editable node shell. No DOM, no content-ID branches. */
export class AuxPagesController {
  private readonly root: Node;
  private readonly options: AuxHostOptions;
  private current: AuxPageId | null = null;
  private stack: AuxPageId[] = [];
  private tabIndex: Record<AuxPageId, number> = { growth: 0, settings: 0, profile: 0, howto: 0, codex: 0, achievements: 0, earlyUnlock: 0 };
  private pageIndex: Record<AuxPageId, number> = { growth: 0, settings: 0, profile: 0, howto: 0, codex: 0, achievements: 0, earlyUnlock: 0 };
  private codexSub = 0;
  private notice = '';
  private modal: ModalState | null = null;
  private modalBusy = false;
  private adFlow = false;
  private adService: AdRewardService | null = null;
  private ownsAdService = false;
  private adUnsub: (() => void) | null = null;
  private backendUnsub: (() => void) | null = null;
  private bindings: { node: Node; handler: () => void }[] = [];
  private bound = new Set<Node>();
  private lastView: RenderView | null = null;
  private inRefresh = false;
  private disposed = false;

  constructor(root: Node, options: AuxHostOptions) {
    this.root = root;
    this.options = options;
    if (options.adService) {
      this.adService = options.adService;
      try { this.adUnsub = this.adService.subscribe(() => { if (!this.disposed && this.adFlow) this.refresh(); }); } catch (_e) { /* optional observable */ }
    }
    try {
      const unsub = options.backend.subscribe(() => { if (!this.disposed) this.refresh(); });
      if (typeof unsub === 'function') this.backendUnsub = unsub;
    } catch (_e) { /* a fake/test backend may not be observable */ }
    this.bindEvents();
  }

  public isOpen(): boolean { return this.current !== null; }
  public getCurrentPage(): AuxPageId | null { return this.current; }
  public getPresentation(): { page: AuxPageId | null; summary: string; tabs: { label: string; selected: boolean }[]; items: RenderItem[]; modal: ModalView | null } | null {
    if (!this.current || !this.lastView) return null;
    return { page: this.current, summary: this.lastView.summary, tabs: this.lastView.tabs, items: this.lastView.items, modal: this.modal ? this.modalView(this.modal) : null };
  }

  /** Open a top-level auxiliary page (clears the internal navigation stack). */
  public open(raw: string): boolean {
    if (this.disposed) return false;
    const page = normPage(raw);
    if (!page) { this.options.onToast?.('未知页面：' + String(raw)); return false; }
    this.cancelPendingAd();
    this.stack = [];
    this.current = page;
    this.notice = '';
    this.modal = null;
    this.modalBusy = false;
    this.bindEvents();
    this.refresh();
    this.options.onPageChange?.(page);
    return true;
  }

  /** Internal navigation keeps a return stack for Profile -> Achievements/Codex etc. */
  private navigate(page: AuxPageId): void {
    if (!this.current || this.current === page) return;
    this.stack.push(this.current);
    this.current = page;
    this.notice = '';
    this.refresh();
    this.options.onPageChange?.(page);
    this.options.onNavigate?.(page);
  }

  /** Hide the overlay without calling onClose (host calls this before goHome to avoid a loop). */
  public close(): void {
    this.cancelPendingAd();
    this.current = null;
    this.stack = [];
    this.notice = '';
    this.modal = null;
    this.modalBusy = false;
    this.lastView = null;
    for (const id of AUX_PAGE_IDS) { const p = findNode(this.root, PANEL_NAMES[id]); if (p) p.active = false; }
    const modal = findNode(this.root, 'AuxModal'); if (modal) modal.active = false;
    this.options.onPageChange?.(null);
  }

  /** System/page back: dismiss modal, else pop stack, else hide and notify onClose. Returns true if consumed. */
  public handleBack(): boolean {
    if (!this.current) return false;
    if (this.modal) {
      if (this.modalBusy) return true;
      if (this.modal.kind === 'ad') this.adCancel();
      else { this.modal = null; this.refresh(); }
      return true;
    }
    if (this.stack.length > 0) {
      const prev = this.stack.pop() as AuxPageId;
      this.current = prev; this.notice = ''; this.refresh(); this.options.onPageChange?.(prev);
      return true;
    }
    this.close();
    this.options.onClose?.();
    return true;
  }
  public back(): boolean { return this.handleBack(); }

  public refresh(): void {
    if (this.disposed || this.inRefresh) return;
    this.inRefresh = true;
    try {
      if (this.modal?.kind === 'ad' && this.adService && this.adService.getView().phase === 'idle') { this.modal = null; this.adFlow = false; }
      this.bindEvents();
      for (const id of AUX_PAGE_IDS) {
        const p = findNode(this.root, PANEL_NAMES[id]);
        if (p) p.active = id === this.current;
      }
      if (this.current) {
        const snap = this.readSnapshot();
        const view = snap ? this.buildView(this.current, snap) : this.unavailableView(this.current);
        this.lastView = view;
        this.paintPage(this.current, view);
        this.paintModal();
      } else this.paintModal();
      this.options.onRefresh?.();
    } finally { this.inRefresh = false; }
  }

  public dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    for (const b of this.bindings) { try { b.node.off('click', b.handler, this); } catch (_e) { /* node gone */ } }
    this.bindings = []; this.bound.clear();
    try { this.backendUnsub?.(); } catch (_e) { /* noop */ }
    this.backendUnsub = null;
    try { this.adUnsub?.(); } catch (_e) { /* noop */ }
    this.adUnsub = null;
    if (this.ownsAdService && this.adService) { try { this.adService.close(); } catch (_e) { /* noop */ } }
    this.adService = null;
    this.modal = null; this.current = null; this.lastView = null;
  }

  // ---------------------------------------------------------------- data/view
  private readSnapshot(): SnapshotLike | null {
    try { const s = this.options.backend.getSnapshot(); return s ? (s as unknown as SnapshotLike) : null; } catch (_e) { return null; }
  }
  private backendPhase(): string {
    try { return typeof this.options.backend.getPhase === 'function' ? String(this.options.backend.getPhase()) : ''; } catch (_e) { return ''; }
  }
  private saveSuffix(): string {
    try {
      const st: any = typeof this.options.backend.getSaveStatus === 'function' ? this.options.backend.getSaveStatus() : null;
      if (st && (st.failure || st.phase === 'failed' || st.phase === 'save_failed' || st.md07Visible)) return ' | 存档保存异常，请稍后重试';
    } catch (_e) { /* noop */ }
    return '';
  }
  private withNotice(summary: string): string { return (this.notice ? this.notice + ' | ' : '') + summary + this.saveSuffix(); }
  private notify(msg: string): void { this.notice = msg; try { this.options.onToast?.(msg); } catch (_e) { /* noop */ } }
  private recoverNotice(msg: string): void { this.notice = msg; }

  private unavailableView(page: AuxPageId): RenderView {
    const phase = this.backendPhase();
    const failed = phase === 'load_failed' || phase === 'unreadable';
    return { summary: failed ? '本地存档无法读取（' + phase + '）。请返回并重试。' : '正在读取本地存档…', tabs: [], items: [], page: 0, pages: 1, prev: false, next: false, confirm: null, cancel: null };
  }

  private buildView(page: AuxPageId, snap: SnapshotLike): RenderView {
    switch (page) {
      case 'growth': return this.buildGrowth(snap);
      case 'settings': return this.buildSettings(snap);
      case 'profile': return this.buildProfile(snap);
      case 'howto': return this.buildHowto(snap);
      case 'codex': return this.buildCodex(snap);
      case 'achievements': return this.buildAchievements(snap);
      case 'earlyUnlock': return this.buildEarlyUnlock(snap);
    }
  }

  private buildGrowth(snap: SnapshotLike): RenderView {
    const cards = buildUpgradeCards(snap);
    const pg = paged(cards, this.pageIndex.growth);
    this.pageIndex.growth = pg.page;
    const owned = cards.filter(c => c.level > 0).length;
    const today = localDateKey(new Date(this.options.now ? this.options.now() : Date.now()));
    const policy: any = getMetaRuntime().accountPolicy();
    const limit = Number(policy.ad04DailyLimit ?? 5);
    const remaining = ad04RemainingToday(snap, today, limit);
    const adGold = Number(policy.ad04Gold ?? 0);
    const items: RenderItem[] = [];
    for (const c of pg.rows) items.push(this.growthItem(c));
    const summary = this.withNotice('金币 ' + Math.round(Number(snap.gold) || 0) + ' · 已强化 ' + owned + '/' + cards.length + ' · ' + adName('AD04') + ' 今日剩余 ' + remaining + '/' + limit + (adGold > 0 ? '（每次 ' + adGold + ' 金币）' : '') + ' · ' + MOCK_AD_NOTICE);
    return { summary, tabs: [], items, page: pg.page, pages: pg.pages, prev: pg.page > 0, next: pg.page < pg.pages - 1,
      confirm: cards.length > 0 && remaining > 0 ? { label: adName('AD04') + '（开发模拟）' } : null, cancel: null };
  }
  private growthItem(c: UpgradeCardModel): RenderItem {
    let primary = ''; let primaryEnabled = false; let secondary = ''; let secondaryEnabled = false;
    if (c.level > 0 && !c.enabled) {
      primary = '启用'; primaryEnabled = true;
      secondary = '退款'; secondaryEnabled = true;
    } else if (c.maxed) {
      primary = '已满级'; primaryEnabled = false;
      secondary = c.level > 0 ? '关闭' : ''; secondaryEnabled = c.level > 0;
    } else {
      primary = '购买 L' + (c.level + 1) + ' · ' + (c.nextCost ?? 0) + ' 金币';
      primaryEnabled = c.shortfall <= 0;
      secondary = c.level > 0 ? '关闭' : ''; secondaryEnabled = c.level > 0;
    }
    // buildUpgradeCards deliberately leaves the legacy effect strings empty. Read the
    // readable config-backed effect here and never join empty fields or dangling separators.
    const effect = upgradeEffectText(c.id, c.level > 0 ? c.level : null).trim();
    const tiers = c.hasTiers ? c.tiers.map(t => t.label).join(' / ') : '';
    const body = [effect ? '效果：' + effect : '', tiers].filter(part => part.length > 0).join('\n');
    const metaState = c.level === 0 ? '未购买' : (c.enabled ? '已启用' : '已关闭');
    let state: string;
    if (c.level > 0 && !c.enabled) state = '已关闭 · 需启用';
    else if (c.maxed) state = '已满级';
    else if (c.shortfall > 0) state = '金币差额 ' + c.shortfall;
    else state = c.level > 0 ? '金币足够' : '可购买';
    return { name: c.name, meta: 'L' + c.level + '/' + c.maxLevel + ' · ' + metaState, body, state, primary, secondary, primaryEnabled, secondaryEnabled };
  }
  private buildSettings(snap: SnapshotLike): RenderView {
    const cfg = settingsOrDefaults(snap as any);
    const items: RenderItem[] = [];
    for (const row of SETTING_ROWS) {
      const on = Boolean(cfg[row.key]);
      items.push({ name: row.label, meta: '当前：' + (on ? '已开启' : '已关闭'), body: row.desc, state: '', primary: on ? '点击关闭' : '点击开启', secondary: '', primaryEnabled: true, secondaryEnabled: false });
    }
    items.push({ name: '隐私与用户协议 / 重置存档', meta: '数据与隐私', body: '查看隐私与用户协议，或将本机存档重置为首次启动状态。', state: '谨慎操作', primary: '隐私与用户协议', secondary: '重置存档', primaryEnabled: true, secondaryEnabled: true });
    return { summary: this.withNotice('设置即时保存在本机 · 仅支持简体中文'), tabs: [], items, page: 0, pages: 1, prev: false, next: false, confirm: null, cancel: null };
  }
  private buildProfile(snap: SnapshotLike): RenderView {
    const cards = buildAchievementCards(snap);
    const codex = this.allCodexSlots(snap);
    const seen = codex.filter(c => c.seen).length;
    const achUnlocked = cards.filter(c => c.unlocked).length;
    const title = snap.equippedTitleId ? this.titleFor(snap, String(snap.equippedTitleId)) : '';
    const rawName = snap.login && typeof snap.login.displayName === 'string' ? snap.login.displayName.trim() : '';
    const name = rawName || '离线玩家';
    const summary = cards.length === 0 ? '配置错误：无法读取成就与图鉴配置' : '本地档案 · 成就 ' + achUnlocked + '/' + cards.length + ' · 图鉴 ' + seen + '/' + codex.length;
    const items: RenderItem[] = [];
    if (cards.length > 0) {
      items.push({ name, meta: '本机档案', body: '离线模式 · 进度仅保存在本机\n无平台登录，无云同步', state: '', primary: '', secondary: '', primaryEnabled: false, secondaryEnabled: false });
      items.push({ name: '称号', meta: snap.equippedTitleId ? '已装备' : '未装备', body: snap.equippedTitleId ? '当前称号：' + title : '还没有装备称号，可在成就页装备已获得的称号。', state: snap.equippedTitleId ? '使用中' : '', primary: '更换称号', secondary: '', primaryEnabled: true, secondaryEnabled: false });
      items.push({ name: '总金币', meta: Math.round(Number(snap.totalGoldEarned) || 0) + ' 累计', body: '当前持有 ' + Math.round(Number(snap.gold) || 0) + ' 金币 · 通关 ' + (Number(snap.clears) || 0) + ' 次', state: '', primary: '', secondary: '', primaryEnabled: false, secondaryEnabled: false });
      items.push({ name: '成就进度', meta: achUnlocked + '/' + cards.length, body: '已解锁的成就会发放称号与奖励；未解锁的隐藏成就不会泄露条件。', state: '', primary: '查看成就', secondary: '', primaryEnabled: true, secondaryEnabled: false });
      items.push({ name: '图鉴收集', meta: seen + '/' + codex.length, body: '只在遇到内容后记录；未遇到条目仅显示 ??? 与剪影占位。', state: '', primary: '查看图鉴', secondary: '', primaryEnabled: true, secondaryEnabled: false });
    }
    items.push({ name: '隐私与用户协议', meta: '只读', body: '查看本地适用的隐私与协议说明；未提供正式文本时将提示无法展示，不伪造内容。', state: '资料', primary: '查看协议', secondary: '', primaryEnabled: true, secondaryEnabled: false });
    return { summary: this.withNotice(summary), tabs: [], items: items.slice(0, PAGE_SIZE), page: 0, pages: 1, prev: false, next: false, confirm: null, cancel: null };
  }
  private buildHowto(_snap: SnapshotLike): RenderView {
    const pages = Math.max(1, HOWTO_PAGES.length);
    const page = Math.min(Math.max(0, this.pageIndex.howto), pages - 1);
    const pg = { rows: HOWTO_PAGES[page], page, pages };
    this.pageIndex.howto = pg.page;
    const items: RenderItem[] = [];
    for (const row of pg.rows as readonly any[]) items.push({ name: row.name, meta: '', body: row.body, state: '', primary: '', secondary: '', primaryEnabled: false, secondaryEnabled: false });
    return { summary: this.withNotice('第 ' + (pg.page + 1) + '/' + pg.pages + ' 页 · 离线可玩 · 广告可选 · 无付费复活'), tabs: [], items, page: pg.page, pages: pg.pages, prev: pg.page > 0, next: pg.page < pg.pages - 1, confirm: null, cancel: null };
  }

  private activeCodexCards(snap: SnapshotLike, tab: number, sub: number): CodexSlot[] {
    if (tab === 0) {
      const evolved = sub === 1; const filter = sub === 2;
      const base = codexWeaponSlots(snap, '', false);
      const evo = codexWeaponSlots(snap, '', true);
      const combined: CodexSlot[] = filter ? base.concat(evo) : (evolved ? evo : base);
      return combined.filter(s => s.seen === false || s.id);
    }
    if (tab === 1) {
      const allowed = activePassiveIds();
      return codexPassiveSlots(snap).filter(s => allowed.size === 0 || allowed.has(s.id));
    }
    if (tab === 2) {
      const allowed = activeEnemyIds();
      return codexEnemySlots(snap).filter(s => allowed.has(s.id));
    }
    const allowedMap = activeMapObjectIds();
    return codexMapObjectSlots(snap).filter(s => allowedMap.has(s.id));
  }
  private allCodexSlots(snap: SnapshotLike): CodexSlot[] {
    return this.activeCodexCards(snap, 0, 2).concat(this.activeCodexCards(snap, 1, 0), this.activeCodexCards(snap, 2, 0), this.activeCodexCards(snap, 3, 0));
  }
  private codexSeen(tab: number, sub: number, snap: SnapshotLike): { seen: number; total: number } {
    const list = this.activeCodexCards(snap, tab, sub);
    return { seen: list.filter(s => s.seen).length, total: list.length };
  }
  private buildCodex(snap: SnapshotLike): RenderView {
    const tab = Math.min(3, Math.max(0, this.tabIndex.codex));
    this.tabIndex.codex = tab;
    const totals = [0, 1, 2, 3].map(t => this.codexSeen(t, 0, snap));
    if (tab === 0) {
      // counts always cover all weapons, independent of the base/evolution subfilter
      totals[0] = this.codexSeen(0, 2, snap);
    }
    const tabs = ['武器', '被动', '敌人', '地图物件'].map((label, i) => tabSummary(label, totals[i].seen, totals[i].total, i === tab));
    if (totals.every(t => t.total === 0)) return { summary: '配置错误：未读取到图鉴配置', tabs: [], items: [], page: 0, pages: 1, prev: false, next: false, confirm: null, cancel: null };
    const list = this.activeCodexCards(snap, tab, tab === 0 ? this.codexSub : 0);
    // enforce id order inside weapons when "all" combines base + evolved
    const ordered = tab === 0 && this.codexSub === 2 ? list.slice().sort((a, b) => a.id < b.id ? -1 : a.id > b.id ? 1 : 0) : list;
    const pg = paged(ordered, this.pageIndex.codex);
    this.pageIndex.codex = pg.page;
    const items: RenderItem[] = pg.rows.map(slot => {
      const variants = slot.iconVariants || [];
      const seenVariants = variants.filter(v => v.seen);
      const seen = Boolean(slot.seen) && (variants.length === 0 || seenVariants.length > 0);
      if (!seen) return { name: '???', meta: '', body: '', state: '尚未遇到', primary: '', secondary: '', primaryEnabled: false, secondaryEnabled: false };
      const displayName = seenVariants.length > 0 ? seenVariants[seenVariants.length - 1].name : (slot.name || '???');
      const variantNote = seenVariants.length > 1 ? '已见外观：' + seenVariants.map(v => v.name).join(' / ') : '';
      return { name: displayName, meta: slot.kindLabel || (slot.isEvolution ? '进化武器' : '武器'), body: variantNote,
        state: '已遇到', primary: '', secondary: '', primaryEnabled: false, secondaryEnabled: false };
    });
    const subName = this.codexSub === 0 ? '基础' : this.codexSub === 1 ? '进化' : '全部';
    const summary = this.withNotice((['武器', '被动', '敌人', '地图物件'][tab] || '图鉴') + ' · 已遇 ' + totals[tab].seen + '/' + totals[tab].total + ' · 第 ' + (pg.page + 1) + '/' + pg.pages + ' 页' + (tab === 0 ? ' · 子筛：' + subName : ''));
    return { summary, tabs, items, page: pg.page, pages: pg.pages, prev: pg.page > 0, next: pg.page < pg.pages - 1,
      confirm: tab === 0 ? { label: '子筛：' + subName } : null, cancel: null };
  }

  private achievementRows(snap: SnapshotLike): AchievementCardModel[] {
    const all = buildAchievementCards(snap);
    const tab = Math.min(3, Math.max(0, this.tabIndex.achievements));
    if (tab === 0) return all;
    if (tab === 1) return all.filter(c => c.unlocked);
    if (tab === 2) return all.filter(c => !c.unlocked);
    return all.filter(c => c.canEquip);
  }
  private buildAchievements(snap: SnapshotLike): RenderView {
    const all = buildAchievementCards(snap);
    if (all.length === 0) return { summary: '配置错误：无法读取成就配置', tabs: [], items: [], page: 0, pages: 1, prev: false, next: false, confirm: null, cancel: null };
    const tab = Math.min(3, Math.max(0, this.tabIndex.achievements));
    const unlocked = all.filter(c => c.unlocked).length;
    const filters = ['全部', '已解锁', '未解锁', '可装备'];
    const tabs = filters.map((label, i) => ({ label: (i === tab ? '● ' : '○ ') + label, selected: i === tab }));
    const list = this.achievementRows(snap);
    const pg = paged(list, this.pageIndex.achievements);
    this.pageIndex.achievements = pg.page;
    const items: RenderItem[] = pg.rows.map(c => {
      const meta = c.hidden ? '隐藏成就' : (c.unlocked ? '已解锁' : '未解锁');
      const progress = c.progress && c.progress !== '未达成' && c.progress !== '已解锁' ? '进度：' + c.progress : '';
      const detail = [c.condition, c.reward, progress].filter(part => part.length > 0);
      const body = c.hidden ? '达成条件后揭晓' : detail.join('\n');
      return { name: c.hidden ? '???' : c.name, meta, body, state: c.hidden ? '' : (c.unlocked ? (c.equipped ? '使用中' : '可装备') : ''),
        primary: c.canEquip ? '装备称号' : '', secondary: '', primaryEnabled: Boolean(c.canEquip), secondaryEnabled: false };
    });
    const summary = this.withNotice('已解锁 ' + unlocked + '/' + all.length + ' · 第 ' + (pg.page + 1) + '/' + pg.pages + ' 页');
    return { summary, tabs, items, page: pg.page, pages: pg.pages, prev: pg.page > 0, next: pg.page < pg.pages - 1, confirm: { label: '打开图鉴' }, cancel: null };
  }

  private earlyCards(snap: SnapshotLike, tab: number): { id: string; kind: 'AD02' | 'AD03'; name: string; state: 'unlocked' | 'granted' | 'eligible' | 'ineligible' | 'qualified'; label: string; reason: string; body: string; canWatch: boolean }[] {
    const rt = getMetaRuntime();
    const today = localDateKey(new Date(this.options.now ? this.options.now() : Date.now()));
    const out: { id: string; kind: 'AD02' | 'AD03'; name: string; state: 'unlocked' | 'granted' | 'eligible' | 'ineligible' | 'qualified'; label: string; reason: string; body: string; canWatch: boolean }[] = [];
    if (tab === 0) {
      const weapons: any[] = Array.isArray(asAny(GAME_DATA).weapons?.weapons) ? asAny(GAME_DATA).weapons.weapons : [];
      for (const w of weapons) {
        const id = String(w.id ?? ''); if (!id || !rt.isAdWeaponEligible(id)) continue;
        if (snap.unlockedWeaponIds.indexOf(id) >= 0) { out.push({ id, kind: 'AD02', name: weaponName(id), state: 'unlocked', label: '已解锁', reason: '', body: '正常游玩已解锁这把共享基础武器。', canWatch: false }); continue; }
        if ((snap.ad?.grants?.weapons || []).indexOf(id) >= 0) { out.push({ id, kind: 'AD02', name: weaponName(id), state: 'granted', label: '已提前解锁', reason: '', body: '已通过激励视频提前解锁；不附赠被动。', canWatch: false }); continue; }
        const offer: any = rt.adOffer(snap as any, 'AD02', id, today);
        out.push({ id, kind: 'AD02', name: weaponName(id), state: offer?.eligible ? 'eligible' : 'ineligible', label: offer?.eligible ? '可提前解锁' : '暂不可用', reason: String(offer?.reason ?? ''), body: '提前解锁一把共享基础武器，不附赠被动。正常游玩仍可解锁。', canWatch: Boolean(offer?.eligible) });
      }
    } else {
      const heroes: any[] = Array.isArray(asAny(GAME_DATA).heroes?.heroes) ? asAny(GAME_DATA).heroes.heroes : [];
      for (const h of heroes) {
        const id = String(h.id ?? ''); if (!id || !rt.isAdHeroEligible(id)) continue;
        if ((snap.ad?.grants?.heroes || []).indexOf(id) >= 0) { out.push({ id, kind: 'AD03', name: heroName(id), state: 'granted', label: '已提前获得资格', reason: '', body: '已通过激励视频提前获得这名英雄的资格。', canWatch: false }); continue; }
        if (rt.isHeroQualified(snap as any, id)) { out.push({ id, kind: 'AD03', name: heroName(id), state: 'qualified', label: '已取得资格', reason: '', body: '已有正常取得资格；仍可按通常雇用规则雇用。', canWatch: false }); continue; }
        const offer: any = rt.adOffer(snap as any, 'AD03', id, today);
        out.push({ id, kind: 'AD03', name: heroName(id), state: offer?.eligible ? 'eligible' : 'ineligible', label: offer?.eligible ? '可提前获得' : '暂不可用', reason: String(offer?.reason ?? ''), body: '提前获得一名英雄的资格，正常雇用流程不变。', canWatch: Boolean(offer?.eligible) });
      }
    }
    return out;
  }
  private buildEarlyUnlock(snap: SnapshotLike): RenderView {
    const tab = this.tabIndex.earlyUnlock === 1 ? 1 : 0;
    const weapons = this.earlyCards(snap, 0); const heroes = this.earlyCards(snap, 1);
    if (weapons.length === 0 && heroes.length === 0) return { summary: '配置错误：没有可提前解锁的武器或英雄配置', tabs: [], items: [], page: 0, pages: 1, prev: false, next: false, confirm: null, cancel: null };
    const tabs = [ { label: (tab === 0 ? '● ' : '○ ') + '共享武器 ' + weapons.length, selected: tab === 0 }, { label: (tab === 1 ? '● ' : '○ ') + '英雄 ' + heroes.length, selected: tab === 1 } ];
    const list = tab === 0 ? weapons : heroes;
    const pg = paged(list, this.pageIndex.earlyUnlock);
    this.pageIndex.earlyUnlock = pg.page;
    const items: RenderItem[] = pg.rows.map(c => {
      const kind = c.kind === 'AD02' ? '共享基础武器' : '英雄资格';
      const reason = adReasonText(c.reason);
      const note = c.state === 'ineligible' && reason ? '暂不可用：' + reason : '';
      return { name: c.name, meta: kind, body: [c.body, note].filter(part => part.length > 0).join('\n'), state: c.canWatch ? c.label : '',
        primary: c.canWatch ? '看广告解锁' : c.label, secondary: '', primaryEnabled: c.canWatch, secondaryEnabled: false };
    });
    // A single data page still shows only what fits in the scroll viewport, so do
    // not label it like a one-page static list. State the page count only when
    // there really are several pages, and always make scrolling discoverable.
    const pageHint = pg.pages > 1 ? '第 ' + (pg.page + 1) + '/' + pg.pages + ' 页 · ' : '';
    const summary = this.withNotice(MOCK_AD_NOTICE + ' · 奖励仅在完整观看并保存成功后发放 · ' + pageHint + '共 ' + list.length + ' 张 · 上下滑动查看全部');
    return { summary, tabs, items, page: pg.page, pages: pg.pages, prev: pg.page > 0, next: pg.page < pg.pages - 1, confirm: null, cancel: null };
  }

  private titleFor(snap: SnapshotLike, achievementId: string): string {
    try {
      const card = buildAchievementCards(snap).find(c => c.id === achievementId);
      if (card && card.title) return card.title;
      const t = achievementTitle(achievementId);
      return t || '未解锁成就';
    } catch (_e) { return '未解锁成就'; }
  }

  // ---------------------------------------------------------------- painting
  private bindEvents(): void {
    for (const id of AUX_PAGE_IDS) {
      const panel = findNode(this.root, PANEL_NAMES[id]); if (!panel) continue;
      this.connect(findNode(panel, 'BackButton'), () => this.handleBack());
      this.connect(findNode(panel, 'PrevButton'), () => this.turnPage(-1));
      this.connect(findNode(panel, 'NextButton'), () => this.turnPage(1));
      for (let i = 0; i < 4; i += 1) this.connect(findNode(panel, 'Tab' + i), () => this.selectTab(i));
      this.connect(findNode(panel, 'ConfirmButton'), () => this.pageConfirm());
      this.connect(findNode(panel, 'CancelButton'), () => this.pageCancel());
      const list = findNode(panel, 'ListRoot'); if (!list) continue;
      for (let i = 0; i < PAGE_SIZE; i += 1) {
        const item = findNode(list, 'Item' + i); if (!item) continue;
        this.connect(findNode(item, 'PrimaryButton'), () => this.itemPrimary(i));
        this.connect(findNode(item, 'SecondaryButton'), () => this.itemSecondary(i));
      }
    }
    const modal = findNode(this.root, 'AuxModal');
    if (modal) {
      this.connect(findNode(modal, 'PrimaryButton'), () => this.modalPrimary());
      this.connect(findNode(modal, 'SecondaryButton'), () => this.modalSecondary());
    }
  }
  private connect(node: Node | null, handler: () => void): void {
    if (!node || this.bound.has(node)) return;
    const guarded = (): void => {
      if (this.disposed || this.inRefresh) return;
      if ((node as unknown as { active?: boolean }).active === false) return;
      if (!buttonIsEnabled(node)) return;
      handler();
    };
    try { node.on('click', guarded, this); this.bindings.push({ node, handler: guarded }); this.bound.add(node); } catch (_e) { /* not interactive in a test shell */ }
  }
  private paintPage(page: AuxPageId, view: RenderView): void {
    const panel = findNode(this.root, PANEL_NAMES[page]); if (!panel) return;
    setText(findNode(panel, 'TitleLabel'), PAGE_TITLES[page]);
    setText(findNode(panel, 'SummaryLabel'), view.summary);
    styleLabel(findNode(panel, 'TitleLabel'), 'pageTitle');
    styleLabel(findNode(panel, 'SummaryLabel'), 'summary');
    setButton(findNode(panel, 'BackButton'), '返回', true, true);
    // Multi-page views keep both pager controls laid out; the unavailable direction
    // is a visible disabled control, not a missing label or a dead gap.
    const pagerPresent = view.pages > 1;
    setButton(findNode(panel, 'PrevButton'), '上一页', pagerPresent, view.prev);
    setButton(findNode(panel, 'NextButton'), '下一页', pagerPresent, view.next);
    styleLabel(findNode(panel, 'BackButton'), 'footerButton');
    styleLabel(findNode(panel, 'PrevButton'), 'pagerButton');
    styleLabel(findNode(panel, 'NextButton'), 'pagerButton');
    for (let i = 0; i < 4; i += 1) {
      const tab = view.tabs[i];
      setButton(findNode(panel, 'Tab' + i), tab ? tab.label : '', Boolean(tab), Boolean(tab));
      styleLabel(findNode(panel, 'Tab' + i), 'tab');
    }
    setButton(findNode(panel, 'ConfirmButton'), view.confirm ? view.confirm.label : '', Boolean(view.confirm), Boolean(view.confirm));
    setButton(findNode(panel, 'CancelButton'), view.cancel ? view.cancel.label : '', Boolean(view.cancel), Boolean(view.cancel));
    styleLabel(findNode(panel, 'ConfirmButton'), 'footerButton');
    styleLabel(findNode(panel, 'CancelButton'), 'footerButton');
    const list = findNode(panel, 'ListRoot'); if (!list) return;
    for (let i = 0; i < PAGE_SIZE; i += 1) {
      const node = findNode(list, 'Item' + i); if (!node) continue;
      const it = view.items[i];
      node.active = Boolean(it);
      if (!it) continue;
      setText(findNode(node, 'NameLabel'), it.name);
      setText(findNode(node, 'MetaLabel'), it.meta);
      setText(findNode(node, 'BodyLabel'), it.body);
      setText(findNode(node, 'StateLabel'), it.state);
      const primaryPresent = String(it.primary ?? '').trim().length > 0;
      const secondaryPresent = String(it.secondary ?? '').trim().length > 0;
      setButton(findNode(node, 'PrimaryButton'), it.primary, primaryPresent, primaryPresent && it.primaryEnabled);
      setButton(findNode(node, 'SecondaryButton'), it.secondary, secondaryPresent, secondaryPresent && it.secondaryEnabled);
      styleLabel(findNode(node, 'NameLabel'), 'itemName');
      styleLabel(findNode(node, 'MetaLabel'), 'itemMeta');
      styleLabel(findNode(node, 'BodyLabel'), 'itemBody');
      styleLabel(findNode(node, 'StateLabel'), 'itemState');
      styleLabel(findNode(node, 'PrimaryButton'), 'itemButton');
      styleLabel(findNode(node, 'SecondaryButton'), 'itemButton');
    }
    emitAuxLayoutDirty(panel);
  }
  private paintModal(): void {
    const modalNode = findNode(this.root, 'AuxModal'); if (!modalNode) return;
    const view = this.modal ? this.modalView(this.modal) : null;
    modalNode.active = Boolean(view);
    if (!view) return;
    setText(findNode(modalNode, 'TitleLabel'), view.title);
    setText(findNode(modalNode, 'BodyLabel'), view.body);
    const primaryPresent = String(view.primary ?? '').trim().length > 0;
    const secondaryPresent = String(view.secondary ?? '').trim().length > 0;
    setButton(findNode(modalNode, 'PrimaryButton'), view.primary, primaryPresent, primaryPresent && view.primaryActive);
    setButton(findNode(modalNode, 'SecondaryButton'), view.secondary, secondaryPresent, secondaryPresent && view.secondaryActive);
    styleLabel(findNode(modalNode, 'TitleLabel'), 'modalTitle');
    styleLabel(findNode(modalNode, 'BodyLabel'), 'modalBody');
    styleLabel(findNode(modalNode, 'PrimaryButton'), 'modalButton');
    styleLabel(findNode(modalNode, 'SecondaryButton'), 'modalButton');
    emitAuxLayoutDirty(modalNode);
  }
  private modalView(m: ModalState): ModalView {
    const busy = this.modalBusy;
    switch (m.kind) {
      case 'ad': {
        const svc = this.adService; const v = svc ? svc.getView() : null;
        return v ? this.adModal(v) : { title: '广告不可用', body: '广告服务尚未就绪。', primary: '知道了', secondary: '', primaryActive: true, secondaryActive: false };
      }
      case 'confirm-purchase': {
        const c = buildUpgradeCards(this.readSnapshot() as SnapshotLike).find(x => x.id === m.id);
        const nm = c && c.name ? c.name : upgradeName(m.id);
        const after = c ? upgradeEffectText(c.id, m.targetLevel).trim() : '';
        return { title: '确认购买强化', body: '将花费 ' + m.cost + ' 金币，把「' + nm + '」提升到 L' + m.targetLevel + '。\n' + (after ? '效果：' + after + '\n' : '') + '确认后才会扣款并立即存档；取消不会扣减金币。', primary: '确认购买', secondary: '取消', primaryActive: !busy, secondaryActive: !busy };
      }
      case 'confirm-disable': return { title: '确认关闭强化', body: '关闭后「' + this.upgradeNameFor(m.id) + '」的全部效果会在下一局停止生效，已购买等级与金币仍保留。\n确认才会关闭并保存。', primary: '确认关闭', secondary: '取消', primaryActive: !busy, secondaryActive: !busy };
      case 'confirm-refund': return { title: '确认退款强化', body: '将退还「' + this.upgradeNameFor(m.id) + '」全部实付 ' + m.refund + ' 金币，并清除该强化的所有等级与效果。\n确认才会退款；取消不改变任何状态。', primary: '确认退款', secondary: '取消', primaryActive: !busy, secondaryActive: !busy };
      case 'confirm-equip': {
        const snap = this.readSnapshot(); const title = snap ? this.titleFor(snap, m.id) : achievementTitle(m.id);
        return { title: '装备称号', body: '将称号「' + title + '」设为当前展示称号？\n确认后才会写入并保存。', primary: '确认装备', secondary: '取消', primaryActive: !busy, secondaryActive: !busy };
      }
      case 'confirm-reset-1': return { title: '重置存档（1/2）', body: '将清除本机账号的全部进度、金币、强化、成就与图鉴记录，且无法恢复。\n是否继续？', primary: '继续', secondary: '取消', primaryActive: !busy, secondaryActive: !busy };
      case 'confirm-reset-2': return { title: '再次确认重置（2/2）', body: '再次确认：本机存档将回到首次启动状态，所有已购买强化、金币与收集记录永久清空。此操作不可撤销。', primary: '确认清空存档', secondary: '取消', primaryActive: !busy, secondaryActive: !busy };
      case 'error': return { title: m.title, body: m.body, primary: '知道了', secondary: '', primaryActive: !busy, secondaryActive: false };
    }
  }
  private upgradeNameFor(id: string): string {
    const snap = this.readSnapshot(); if (!snap) return upgradeName(id);
    const c = buildUpgradeCards(snap).find(x => x.id === id); return c && c.name ? c.name : upgradeName(id);
  }
  private adModal(v: AdRewardView): ModalView {
    const busy = this.modalBusy;
    const note = MOCK_AD_NOTICE + '。';
    switch (v.phase) {
      case 'confirm': return { title: '观看激励视频？', body: note + '\n' + (v.eligible ? '只有完整观看并由本地存档确认保存后才会发放奖励。广告不会自动播放，需要你主动确认。' : (v.message || v.reason || '当前不满足领取条件。')) + '\n点击「确认观看」才会请求广告。', primary: '确认观看', secondary: '取消', primaryActive: v.eligible && !busy, secondaryActive: !busy };
      case 'loading': return { title: '正在请求广告', body: note + '\n正在加载开发模拟广告。', primary: '加载中', secondary: '取消', primaryActive: false, secondaryActive: !busy };
      case 'playing': return { title: '广告播放中', body: note + '\n请完整观看开发模拟广告。', primary: '播放中', secondary: '取消', primaryActive: false, secondaryActive: !busy };
      case 'saving': return { title: '正在保存奖励', body: note + '\n正在确认并保存奖励，请稍候。', primary: '保存中', secondary: '', primaryActive: false, secondaryActive: false };
      case 'success': return { title: '奖励已保存', body: note + '\n' + (v.message || '奖励已到账。'), primary: '好的', secondary: '', primaryActive: !busy, secondaryActive: false };
      case 'ad-failed': return { title: '广告未完成', body: note + '\n' + (v.message || '未完整观看，本次不发奖，也不会扣除资源。'), primary: '重试新广告', secondary: '放弃', primaryActive: Boolean(v.canRetryAd) && !busy, secondaryActive: !busy };
      case 'save-failed': return { title: '奖励保存失败', body: note + '\n' + friendlyStorageFailureNotice((v.saveFailure && v.saveFailure.message) || v.message) + '\n将只重试保存同一笔奖励，不会重播广告。', primary: '重试保存', secondary: '放弃奖励', primaryActive: Boolean(v.canRetrySave) && !busy, secondaryActive: !busy };
      default: return { title: '广告', body: note + '\n点击取消返回。', primary: '', secondary: '返回', primaryActive: false, secondaryActive: !busy };
    }
  }

  // ---------------------------------------------------------------- ad flow
  private cancelPendingAd(): void {
    if (!this.adFlow && !this.adService) return;
    if (this.adFlow && this.adService) {
      try { const v = this.adService.getView(); if (v.phase === 'ad-failed' || v.phase === 'save-failed') this.adService.giveUp(); else if (v.phase !== 'idle' && v.phase !== 'success') this.adService.cancel(); this.adService.close(); } catch (_e) { /* noop */ }
    }
    this.adFlow = false;
  }
  private ensureAdService(): AdRewardService | null {
    if (this.adService) {
      if (!this.adUnsub) {
        try { this.adUnsub = this.adService.subscribe(() => { if (!this.disposed && this.adFlow) this.refresh(); }); } catch (_e) { /* optional observable */ }
      }
      return this.adService;
    }
    try {
      const port = this.options.adPort || new MockAdPort({ autoPlay: true });
      this.adService = new AdRewardService({ account: this.options.backend as any, adPort: port, policy: ACCOUNT_POLICY as any });
      this.ownsAdService = !this.options.adService;
      this.adUnsub = this.adService.subscribe(() => { if (!this.disposed && this.adFlow) this.refresh(); });
      return this.adService;
    } catch (_e) { this.notify('广告服务暂时不可用，请稍后重试。'); return null; }
  }
  private beginAd(kind: 'AD02' | 'AD03' | 'AD04', targetId: string | null): void {
    const svc = this.ensureAdService(); if (!svc) { this.refresh(); return; }
    let v: AdRewardView;
    try { v = svc.open(kind, targetId); } catch (_e) { this.notify('无法打开广告确认，请稍后重试。'); this.refresh(); return; }
    if (v.phase === 'confirm') { this.adFlow = true; this.modal = { kind: 'ad' }; this.refresh(); return; }
    if (v.phase !== 'idle') { this.adFlow = true; this.modal = { kind: 'ad' }; this.refresh(); return; }
    this.adFlow = false;
    this.modal = { kind: 'error', title: '暂时无法观看广告', body: MOCK_AD_NOTICE + '。\n' + (v.message || v.reason || '当前不满足领取条件。') };
    this.refresh();
  }
  private async adPrimary(): Promise<void> {
    const svc = this.adService; if (!svc || this.modalBusy) return;
    const v = svc.getView();
    if (v.phase === 'success') { try { svc.close(); } catch (_e) { /* noop */ } this.adFlow = false; this.modal = null; this.refresh(); return; }
    if (v.phase !== 'confirm' && v.phase !== 'ad-failed' && v.phase !== 'save-failed') return;
    if ((v.phase === 'confirm' && !v.eligible) || (v.phase === 'ad-failed' && !v.canRetryAd) || (v.phase === 'save-failed' && !v.canRetrySave)) return;
    this.modalBusy = true; this.refresh();
    try {
      if (v.phase === 'confirm') await svc.confirm();
      else if (v.phase === 'ad-failed') await svc.retryAd();
      else await svc.retrySave();
    } catch (_e) { this.notify('广告流程暂时无法继续，请稍后重试。'); }
    finally { this.modalBusy = false; if (!this.disposed) this.refresh(); }
  }
  private adCancel(): void {
    const svc = this.adService; if (!svc || this.modalBusy) return;
    const v = svc.getView();
    try {
      if (v.phase === 'confirm' || v.phase === 'loading' || v.phase === 'playing') svc.cancel();
      else if (v.phase === 'ad-failed' || v.phase === 'save-failed') svc.giveUp();
      else if (v.phase === 'idle' || v.phase === 'success') svc.close();
      const after = svc.getView();
      if (after.phase === 'idle' || after.phase === 'success') { try { svc.close(); } catch (_e) { /* noop */ } this.adFlow = false; this.modal = null; }
    } catch (_e) { this.notify('暂时无法取消，请稍后重试。'); }
    this.refresh();
  }

  // ---------------------------------------------------------------- page state
  private turnPage(delta: number): void {
    if (!this.current || !this.lastView) return;
    const max = this.lastView.pages - 1;
    const next = Math.min(Math.max(0, this.lastView.page + delta), max);
    if (next === this.lastView.page) return;
    this.pageIndex[this.current] = next; this.notice = ''; this.refresh();
  }
  private selectTab(index: number): void {
    if (!this.current || !this.lastView || index < 0 || index >= this.lastView.tabs.length) return;
    if (this.tabIndex[this.current] === index) return;
    this.tabIndex[this.current] = index; this.pageIndex[this.current] = 0; this.notice = ''; this.refresh();
  }
  private pageConfirm(): void {
    if (!this.current) return;
    if (this.current === 'growth') { this.beginAd('AD04', null); return; }
    if (this.current === 'codex') { this.codexSub = (this.codexSub + 1) % 3; this.pageIndex.codex = 0; this.notice = ''; this.refresh(); return; }
    if (this.current === 'achievements') { this.navigate('codex'); return; }
  }
  private pageCancel(): void {
    if (!this.current) return;
    if (this.current === 'codex') { this.navigate('achievements'); return; }
  }

  private itemPrimary(index: number): void {
    if (!this.current || !this.lastView || this.modal) return;
    void this.doItemPrimary(this.current, index);
  }
  private itemSecondary(index: number): void {
    if (!this.current || !this.lastView || this.modal) return;
    void this.doItemSecondary(this.current, index);
  }
  private currentRow<T>(list: readonly T[], pageIndex: number, index: number): T | null {
    const pg = paged(list, pageIndex); return pg.rows[index] || null;
  }
  private async doItemPrimary(page: AuxPageId, index: number): Promise<void> {
    try {
      if (page === 'growth') {
        const snap = this.readSnapshot(); if (!snap) return; const card = this.currentRow(buildUpgradeCards(snap), this.pageIndex.growth, index);
        if (!card) return;
        if (card.level > 0 && !card.enabled) { await this.submitEnabled(card.id, true); return; }
        if (card.maxed) { this.notify('「' + card.name + '」已满级'); this.refresh(); return; }
        if (card.nextCost === null) { this.notify('该强化已满级'); this.refresh(); return; }
        if (card.shortfall > 0) { this.notify('金币不足，还差 ' + card.shortfall + ' 金币'); this.refresh(); return; }
        this.modal = { kind: 'confirm-purchase', id: card.id, targetLevel: card.level + 1, cost: card.nextCost }; this.refresh(); return;
      }
      if (page === 'settings') {
        if (index >= 0 && index < SETTING_ROWS.length) { await this.toggleSetting(SETTING_ROWS[index].key); return; }
        if (index === 5) { this.showLegalUnavailable(); return; }
        return;
      }
      if (page === 'profile') {
        if (index === 1 || index === 3) { this.navigate('achievements'); return; }
        if (index === 4) { this.navigate('codex'); return; }
        if (index === 5) { this.showLegalUnavailable(); return; }
        return;
      }
      if (page === 'achievements') {
        const snap = this.readSnapshot(); if (!snap) return; const card = this.currentRow(this.achievementRows(snap), this.pageIndex.achievements, index);
        if (!card || !card.canEquip) return;
        this.modal = { kind: 'confirm-equip', id: card.id }; this.refresh(); return;
      }
      if (page === 'earlyUnlock') {
        const snap = this.readSnapshot(); if (!snap) return;
        const tab = this.tabIndex.earlyUnlock === 1 ? 1 : 0; const card = this.currentRow(this.earlyCards(snap, tab), this.pageIndex.earlyUnlock, index);
        if (!card) return;
        if (!card.canWatch) { this.notify('当前不可领取：' + (card.state === 'granted' ? '已提前解锁' : card.label)); this.refresh(); return; }
        const offer: any = getMetaRuntime().adOffer(snap as any, card.kind, card.id, localDateKey(new Date(this.options.now ? this.options.now() : Date.now())));
        if (!offer || !offer.eligible) { this.notify('状态已变化：' + String(offer?.reason ?? '当前不可观看')); this.refresh(); return; }
        this.beginAd(card.kind, card.id); return;
      }
    } catch (_e) { this.notify('操作失败，请稍后重试。'); this.refresh(); }
  }
  private async doItemSecondary(page: AuxPageId, index: number): Promise<void> {
    try {
      if (page === 'growth') {
        const snap = this.readSnapshot(); if (!snap) return; const card = this.currentRow(buildUpgradeCards(snap), this.pageIndex.growth, index);
        if (!card || card.level <= 0) return;
        if (card.enabled) { this.modal = { kind: 'confirm-disable', id: card.id }; this.refresh(); return; }
        const refund = upgradeOwnedPaid(snap, card.id);
        this.modal = { kind: 'confirm-refund', id: card.id, refund }; this.refresh(); return;
      }
      if (page === 'settings' && index === 5) { this.modal = { kind: 'confirm-reset-1' }; this.refresh(); return; }
    } catch (_e) { this.notify('操作失败，请稍后重试。'); this.refresh(); }
  }

  private showLegalUnavailable(): void {
    this.modal = { kind: 'error', title: '正式法律文本暂不可用', body: '当前内容包未提供正式的《隐私政策》与《用户协议》文本，因此无法在这里展示。\n本页面不会用占位声明冒充正式文本；请以正式发布版本的资料为准。' };
    this.refresh();
  }

  private async submitCommand(cmd: unknown): Promise<{ ok: boolean; message?: string }> {
    try {
      const res: any = await (this.options.backend.submit as any)([cmd]);
      if (res && res.ok === true) return { ok: true };
      return { ok: false };
    } catch (_e) { return { ok: false }; }
  }
  private async toggleSetting(key: SettingKey): Promise<void> {
    const snap = this.readSnapshot(); if (!snap) return;
    const before = Boolean(settingsOrDefaults(snap as any)[key]);
    const res = await this.submitCommand({ type: 'SET_SETTING', key, value: !before });
    if (res.ok) this.recoverNotice((SETTING_ROWS.find(r => r.key === key)?.label || key) + '已' + (!before ? '开启' : '关闭') + '并保存');
    else this.recoverNotice(failedSaveNotice('设置保存失败', res.message));
    this.refresh();
  }
  private async submitEnabled(id: string, enabled: boolean): Promise<void> {
    const res = await this.submitCommand({ type: 'SET_UPGRADE_ENABLED', upgradeId: id, enabled });
    if (res.ok) this.recoverNotice('强化已' + (enabled ? '启用' : '关闭'));
    else this.recoverNotice(failedSaveNotice('操作失败', res.message));
    this.refresh();
  }

  private async modalPrimary(): Promise<void> {
    const m = this.modal; if (!m || this.modalBusy) return;
    if (m.kind === 'ad') { void this.adPrimary(); return; }
    if (m.kind === 'error') { this.modal = null; this.refresh(); return; }
    this.modalBusy = true; this.refresh();
    try {
      if (m.kind === 'confirm-purchase') await this.confirmPurchase(m);
      else if (m.kind === 'confirm-disable') await this.confirmDisable(m.id);
      else if (m.kind === 'confirm-refund') await this.confirmRefund(m.id);
      else if (m.kind === 'confirm-equip') await this.confirmEquip(m.id);
      else if (m.kind === 'confirm-reset-1') { this.modal = { kind: 'confirm-reset-2' }; this.recoverNotice(''); }
      else if (m.kind === 'confirm-reset-2') await this.confirmReset();
    } catch (_e) { this.modal = null; this.recoverNotice('操作失败，请稍后重试。'); }
    finally { this.modalBusy = false; if (!this.disposed) this.refresh(); }
  }
  private async confirmPurchase(m: { id: string; targetLevel: number; cost: number }): Promise<void> {
    const snap = this.readSnapshot(); if (!snap) { this.modal = null; return; }
    const c = buildUpgradeCards(snap).find(x => x.id === m.id);
    if (!c || c.level + 1 !== m.targetLevel || c.nextCost !== m.cost || c.shortfall > 0 || c.enabled === false && c.level > 0) { this.modal = null; this.recoverNotice('强化状态已变化，请重新选择'); return; }
    const res = await this.submitCommand({ type: 'PURCHASE_UPGRADE', upgradeId: m.id, level: m.targetLevel, cost: m.cost });
    this.modal = null;
    this.recoverNotice(res.ok ? '已购买「' + c.name + '」至 L' + m.targetLevel + ' 并保存' : failedSaveNotice('购买失败', res.message));
  }
  private async confirmDisable(id: string): Promise<void> {
    const snap = this.readSnapshot(); if (!snap) { this.modal = null; return; }
    const c = buildUpgradeCards(snap).find(x => x.id === id);
    if (!c || c.level <= 0 || !c.enabled) { this.modal = null; this.recoverNotice('强化状态已变化，请重新选择'); return; }
    const res = await this.submitCommand({ type: 'SET_UPGRADE_ENABLED', upgradeId: id, enabled: false });
    this.modal = null;
    this.recoverNotice(res.ok ? '「' + c.name + '」已关闭并保存' : failedSaveNotice('关闭失败', res.message));
  }
  private async confirmRefund(id: string): Promise<void> {
    const snap = this.readSnapshot(); if (!snap) { this.modal = null; return; }
    const c = buildUpgradeCards(snap).find(x => x.id === id);
    if (!c || c.level <= 0 || c.enabled) { this.modal = null; this.recoverNotice('强化状态已变化，请重新选择'); return; }
    const res = await this.submitCommand({ type: 'REFUND_UPGRADE', upgradeId: id });
    this.modal = null;
    this.recoverNotice(res.ok ? '已退款「' + c.name + '」全部实付金币并保存' : failedSaveNotice('退款失败', res.message));
  }
  private async confirmEquip(id: string): Promise<void> {
    const snap = this.readSnapshot(); if (!snap) { this.modal = null; return; }
    const c = buildAchievementCards(snap).find(x => x.id === id);
    if (!c || !c.canEquip) { this.modal = null; this.recoverNotice('称号状态已变化，请重新选择'); return; }
    const res = await this.submitCommand({ type: 'EQUIP_TITLE', titleId: id });
    this.modal = null;
    this.recoverNotice(res.ok ? '已装备称号「' + c.title + '」并保存' : failedSaveNotice('装备失败', res.message));
  }
  private async confirmReset(): Promise<void> {
    let res: any;
    try { res = await this.options.backend.resetAccount(); } catch (_e) { res = { ok: false }; }
    this.modal = null;
    if (res && res.ok === true) this.recoverNotice('存档已重置；本机进度已清空');
    else this.recoverNotice(failedSaveNotice('重置失败', res && (res.message || res.code)));
  }
  private modalSecondary(): void {
    if (this.modalBusy || !this.modal) return;
    if (this.modal.kind === 'ad') { this.adCancel(); return; }
    if (this.modal.kind === 'error') return;
    this.modal = null; this.notice = ''; this.refresh();
  }
}

/** Cocos component attached to Canvas/GameHost/UILayer/AuxPagesHost. */
@ccclass('NativeAuxPages')
export class NativeAuxPages extends Component {
  private controller: AuxPagesController | null = null;
  private hostOptions: AuxHostOptions | null = null;

  /** Called once by NativeApp after the AuxPagesHost node has its scene children. */
  public attach(host: AuxHostOptions): void {
    if (!host || !host.backend) throw new Error('NativeAuxPages.attach requires a host with backend');
    if (this.controller) this.controller.dispose();
    this.hostOptions = host;
    this.controller = new AuxPagesController(this.node, host);
  }
  /** Compatibility alias for callers that prefer init(). */
  public init(host: AuxHostOptions): void { this.attach(host); }
  public open(page: string): boolean { return this.controller ? this.controller.open(page) : false; }
  public refresh(): void { this.controller?.refresh(); }
  /** Hide only. Does not call onClose, so the host can goHome without a callback loop. */
  public close(): void { this.controller?.close(); }
  public back(): boolean { return this.controller ? this.controller.handleBack() : false; }
  public handleBack(): boolean { return this.back(); }
  public isOpen(): boolean { return this.controller ? this.controller.isOpen() : false; }
  public getCurrentPage(): AuxPageId | null { return this.controller ? this.controller.getCurrentPage() : null; }
  public getUiId(): string { return 'aux-pages'; }
  public getHitRegions(): unknown[] { return []; }
  public getPresentation(): ReturnType<AuxPagesController['getPresentation']> { return this.controller ? this.controller.getPresentation() : null; }
  public dispose(): void { if (this.controller) { this.controller.dispose(); this.controller = null; } }
  protected override onDestroy(): void { this.dispose(); }
}
