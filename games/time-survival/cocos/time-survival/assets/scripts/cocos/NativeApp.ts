/** NativeApp — Cocos-native application controller for 时痕幸存者.
 * All pages are editable scene nodes under Canvas/GameHost/UILayer; the battle world is a set of pooled
 * Cocos Sprite/Graphics nodes under BattleLayer; modals live in ModalLayer. No DOM canvas/button is created. */
import { Button, Color, director, Graphics, ImageAsset, JsonAsset, Label, Node, ResolutionPolicy, UITransform, Vec3, view, resources, EventTouch } from 'cc';
import { LocalAccountBackend, settingsOrDefaults } from '../app/localBackend';
import { ACCOUNT_POLICY } from '../app/policy';
import { AdRewardService } from '../core/account/ad-reward-service';
import { MockAdPort } from '../platform/mock-ad-port';
import { createAudioSafe, type AudioHolder } from '../app/audioSafe';
import { GAME_DATA } from '../data/gameData';
import { createRunSimulation, createSimContent } from '../core/sim/index';
import { getMetaRuntime, metaRunResources } from '../app/metaAuthority';
import { adName, fmtClock, fmtInt, heroName, passiveName, stageName, weaponNameForHero } from '../app/i18n';
import * as vm from '../app/viewModels';
import { startDisplayNamesLoad, DISPLAY_NAMES_RESOURCE_PATH, type DisplayNamesPending } from '../app/displayNamesRuntime';
import { chestResultDisplay, settlementUnlockNames, upgradeCardDisplay } from '../app/runDisplayText';
import { NativeAtlas } from './NativeAtlas';
import { NativeWorld } from './NativeWorld';
import { NativeAuxPages } from './NativeAuxPages';
import { NativeSkin } from './NativeSkin';
import { sampleJoystick } from '../app/native-joystick';
import { friendlyStorageFailureNotice, nativeAnnouncementText, nativeButtonPalette } from '../app/native-feedback';
import { computeNativeViewport, type NativeViewport } from './NativeViewport';
import { readNativeViewport } from '../app/native-safe-area';
import { layoutNativeScene } from './NativePageLayout';
import { ToastController, detectReducedMotion, TOAST_FONT_SIZE } from '../app/native-toast';
import { textWidth as measureToastLineWidth, buildHudSlotViews, HUD_WEAPON_SLOTS, HUD_PASSIVE_SLOTS, HUD_BACKDROP_ALPHA } from '../app/native-page-plan';

export interface NativeRoots { battleLayer: Node; uiLayer: Node; modalLayer: Node }

export type NativeSceneKey = 'BootScene' | 'HomeScene' | 'StageScene' | 'HeroScene' | 'LoadingScene' | 'BattleScene' | 'UpgradeScene' | 'ChestScene' | 'PauseScene' | 'SettlementScene' | 'GrowthScene' | 'SettingsScene' | 'ProfileScene' | 'HowToScene' | 'CodexScene' | 'AchievementsScene' | 'EarlyUnlockScene';
export type NativeAuxPage = 'growth' | 'settings' | 'profile' | 'howto' | 'codex' | 'achievements' | 'earlyUnlock';
export const NATIVE_SCENE_NAMES: readonly NativeSceneKey[] = ['BootScene', 'HomeScene', 'StageScene', 'HeroScene', 'LoadingScene', 'BattleScene', 'UpgradeScene', 'ChestScene', 'PauseScene', 'SettlementScene', 'GrowthScene', 'SettingsScene', 'ProfileScene', 'HowToScene', 'CodexScene', 'AchievementsScene', 'EarlyUnlockScene'];
const SCREEN_SCENE: Record<MainScreen, NativeSceneKey> = { Boot: 'BootScene', Home: 'HomeScene', Stage: 'StageScene', Hero: 'HeroScene', Loading: 'LoadingScene', Battle: 'BattleScene', Upgrade: 'UpgradeScene', Chest: 'ChestScene', Pause: 'PauseScene', Settlement: 'SettlementScene' };
const AUX_SCENE: Record<NativeAuxPage, NativeSceneKey> = { growth: 'GrowthScene', settings: 'SettingsScene', profile: 'ProfileScene', howto: 'HowToScene', codex: 'CodexScene', achievements: 'AchievementsScene', earlyUnlock: 'EarlyUnlockScene' };
function auxSceneFor(page: string | null): NativeSceneKey { return page && page in AUX_SCENE ? AUX_SCENE[page as NativeAuxPage] : 'GrowthScene'; }

type MainScreen = 'Boot' | 'Home' | 'Stage' | 'Hero' | 'Loading' | 'Battle' | 'Upgrade' | 'Chest' | 'Pause' | 'Settlement';
type Screen = MainScreen | 'Aux';

const PAGE_NAMES: Record<MainScreen, string> = {
  Boot: 'BootPage', Home: 'HomePage', Stage: 'StagePage', Hero: 'HeroPage', Loading: 'LoadingPage',
  Battle: 'BattleHud', Upgrade: 'UpgradePage', Chest: 'ChestPage', Pause: 'PausePage', Settlement: 'SettlementPage',
};
const ALL_PAGES = ['BootPage', 'HomePage', 'StagePage', 'HeroPage', 'LoadingPage', 'BattleHud', 'UpgradePage', 'ChestPage', 'PausePage', 'SettlementPage'];
const UI_SCREEN: Record<MainScreen, string> = {
  Boot: 'UI01', Home: 'UI03', Stage: 'UI04', Hero: 'UI05', Loading: 'UI12', Battle: 'UI13', Upgrade: 'UI14', Chest: 'UI15', Pause: 'UI16', Settlement: 'UI17',
};
const AUX_PAGE_UI: Record<string, string> = { growth: 'UI06', achievements: 'UI07', codex: 'UI08', howto: 'UI09', settings: 'UI10', profile: 'UI11', earlyUnlock: 'UI18' };
const AUX_PANEL_NAMES = ['GrowthPanel', 'SettingsPanel', 'ProfilePanel', 'CodexPanel', 'AchievementsPanel', 'HowToPanel', 'EarlyUnlockPanel'];
const FIXED_DT = 1 / 60;
const MAX_STEPS = 5;
const ATLAS_PATH = 'graphics/pixel-atlas';
const ACCENT_BUTTONS = new Set(['StartButton', 'ConfirmButton', 'AgainButton', 'ReviveButton', 'RetryButton', 'ResumeButton', 'ConfirmChestButton', 'ConfirmReviveButton', 'ContinueEndlessButton', 'PrimaryButton']);
const HUD_TEXT: Record<string, string> = { HpLabel: 'HpLabel', TimerLabel: 'TimerLabel', KillsLabel: 'KillsLabel', LevelLabel: 'LevelLabel', GoldLabel: 'GoldLabel', WeaponLabel: 'WeaponLabel', AnnounceLabel: 'AnnounceLabel' };

function nowMs(): number { return typeof performance !== 'undefined' && performance.now ? performance.now() : Date.now(); }
function errText(e: unknown): string { return e instanceof Error ? e.message : String(e); }

export class NativeApp {
  roots: NativeRoots;
  sceneKey: NativeSceneKey;
  private attached = false;
  private transitioning = false;
  private pendingSceneKey: NativeSceneKey | null = null;
  private viewport: NativeViewport | null = null;
  private skin: NativeSkin | null = null;
  private inputLayer: Node | null = null;
  private viewportInstalled = false;
  private resizeHandler: (() => void) | null = null;
  private sceneLoadSeq = 0;
  private pages: Record<string, Node | null> = {};
  private worldLayerNode: Node | null = null;
  private deathPanel: Node | null = null;
  private victoryChoice: Node | null = null;
  private reviveConfirm: Node | null = null;
  private toastNode: Node | null = null;
  private joystickRoot: Node | null = null;
  private joystickKnob: Node | null = null;
  private atlas: NativeAtlas | null = null;
  private pendingDisplayNames: DisplayNamesPending | null = null;
  private world: NativeWorld | null = null;
  private auxHost: Node | null = null;
  private aux: NativeAuxPages | null = null;
  private auxPage: string | null = null;
  private backend: LocalAccountBackend | null = null;
  private adService: AdRewardService | null = null;
  private adPort: MockAdPort | null = null;
  private adFlowOpen = false;
  private adConfirmBusy = false;
  private adUnsub: (() => void) | null = null;
  private adRunToken = 0;
  private saveUnsub: (() => void) | null = null;
  private settlementInFlight = false;
  private settlementFailed = false;
  private settlementSaved = false;
  private settlementQueued = false;
  private settlementBusy = false;
  private settlementCommands: any[] | null = null;
  private settlementMutationId = '';
  private settlementMessage = '';
  private audio: AudioHolder | null = null;
  private simContent: ReturnType<typeof createSimContent> | null = null;
  private sim: any = null;
  private snap: any = null;
  screen: Screen = 'Boot';
  private bootStarted = false;
  private bootDone = false;
  private ready = false;
  private disposed = false;
  private bootMode: 'none' | 'loading' | 'onboarding' | 'error' = 'none';
  private fatalError: string | null = null;
  private loadElapsed = 0;
  private loadPrepared = false;
  private loadError: string | null = null;
  private pendingStageId = '';
  private pendingHeroId = '';
  private selectedStageId: string | null = null;
  private selectedHeroId: string | null = null;
  private runId = '';
  runStageId = '';
  runHeroId = '';
  private runEvents: any[] = [];
  private runTrackerEvents: any[] = [];
  private runSeq = 0;
  private acc = 0;
  private finishing = false;
  private lastResult: any = null;
  private lastNewUnlocks: any[] = [];
  private toastUntil = 0;
  private toastText = '';
  private toastCtl = new ToastController({ width: 720, height: 1280, safeTop: 0, safeBottom: 0 });
  private toastBand = 112;
  private toastReserveApplied = -1;
  private toastModalKey: string | null = null;
  private toastStyleKey = '';
  private hudNodesReady = false;
  private hudSlotKeys: Record<string, string> = {};
  private hudIconKeys: Record<string, string> = {};
  private desiredText = new WeakMap<Node, string>();
  private layoutDirty = false;
  private moveX = 0;
  private moveY = 0;
  private joyId: number | null = null;
  private joyOx = 0;
  private joyOy = 0;
  private joyActive = false;
  private statTicks = 0;

  constructor(roots: NativeRoots, initialScene: NativeSceneKey = 'BootScene') {
    this.roots = roots;
    this.sceneKey = initialScene;
    this.worldLayerNode = roots.battleLayer;
  }

  // ------------------------------------------------------------------ boot
  async boot(): Promise<void> {
    if (this.bootStarted) return;
    this.bootStarted = true;
    this.installDevHook();
    this.installViewportListener();
    this.applyViewport();
    this.setText('BootPage', 'Status', '正在载入资源……');
    await this.loadAtlas();
    await this.loadDisplayNames();
    if (this.disposed) return;
    this.setupWorld();
    this.installSkin();
    try {
      this.backend = new LocalAccountBackend({ devMock: true, policy: ACCOUNT_POLICY });
      this.setupRewardedAds();
      this.saveUnsub = this.backend.subscribeSave((st: any) => this.onSaveStatus(st));
      await this.backend.load();
    } catch (e) {
      console.warn('[TimeSurvival] archive load failed', e);
      this.showBootError('档案读取失败，请检查本机存档后重试。');
      return;
    }
    if (this.disposed) return;
    this.setupAuxPages();
    this.audio = createAudioSafe();
    try { this.audio.applySettings(true, true); } catch (_e) { /* optional audio */ }
    this.continueAfterLoad();
    this.bootDone = true;
    this.hideDebugStats();
  }

  // ------------------------------------------------------------ persistent scene host
  /** Attach the currently active native scene to this persistent controller. State lives here, not on nodes. */
  public attachScene(roots: NativeRoots, key: NativeSceneKey): void {
    if (this.disposed) return;
    if (this.attached && this.roots === roots && this.sceneKey === key) return;
    if (this.attached) this.cleanupSceneBindings(this.roots);
    this.roots = roots;
    this.sceneKey = key;
    this.worldLayerNode = roots.battleLayer;
    this.attached = true; this.transitioning = false; this.pendingSceneKey = null; this.sceneLoadSeq += 1;
    this.bindSceneNodes();
    // A new scene supplies a fresh authored ToastLabel; never inherit the previous label's style cache.
    this.toastStyleKey = '';
    this.applyViewport();
    this.paintUi(true);
    this.bindButtons();
    this.installInput();
    this.setupWorld();
    this.setupAuxPages();
    if (this.bootDone || this.bootMode !== 'none') this.restoreCurrentScreen();
    this.installSkin();
  }

  /** Called by GameHost.onDestroy during a normal scene switch. Keeps app state and shared services alive. */
  public detachScene(roots: NativeRoots): void {
    if (!this.attached || this.roots !== roots) return;
    // GameHost.onDestroy runs while the old scene is already tearing its nodes down.
    // Destroying skin children again here creates cocos "destroy a object twice" warnings;
    // drop references only and let the engine own scene-node destruction.
    this.cleanupSceneBindings(roots, false);
    this.attached = false;
  }

  public isDisposed(): boolean { return this.disposed; }
  public isTransitioning(): boolean { return this.transitioning; }
  public getViewport(): NativeViewport | null { return this.viewport; }

  private bindSceneNodes(): void {
    const ui = this.roots.uiLayer; const modal = this.roots.modalLayer; const battle = this.roots.battleLayer;
    for (const name of ALL_PAGES) this.pages[name] = ui.getChildByName(name) ?? null;
    this.deathPanel = modal.getChildByName('DeathOfferPanel') ?? null;
    this.victoryChoice = modal.getChildByName('VictoryChoicePanel') ?? null;
    this.reviveConfirm = modal.getChildByName('ReviveConfirmPanel') ?? null;
    this.toastNode = modal.getChildByName('ToastLabel') ?? null;
    this.auxHost = ui.getChildByName('AuxPagesHost') ?? null;
    this.joystickRoot = battle.getChildByName('JoystickRoot') ?? null;
    this.joystickKnob = this.joystickRoot?.getChildByName('JoystickKnob') ?? null;
    this.inputLayer = battle;
  }

  private cleanupSceneBindings(roots: NativeRoots, disposeSkin = true): void {
    try { if (this.joyId !== null) this.joystickReset(); } catch (_e) { /* */ }
    const layer = this.inputLayer ?? roots.battleLayer;
    try { layer.off(Node.EventType.TOUCH_START, this.onTouchStart, this); } catch (_e) { /* */ }
    try { layer.off(Node.EventType.TOUCH_MOVE, this.onTouchMove, this); } catch (_e) { /* */ }
    try { layer.off(Node.EventType.TOUCH_END, this.onTouchEnd, this); } catch (_e) { /* */ }
    try { layer.off(Node.EventType.TOUCH_CANCEL, this.onTouchEnd, this); } catch (_e) { /* */ }
    try { this.aux?.dispose(); } catch (_e) { /* */ }
    this.aux = null; this.auxHost = null;
    if (disposeSkin) { try { this.skin?.dispose(); } catch (_e) { /* */ } }
    this.skin = null;
    this.world = null;
    for (const name of ALL_PAGES) this.pages[name] = null;
    this.deathPanel = null; this.victoryChoice = null; this.reviveConfirm = null; this.toastNode = null;
    this.hudNodesReady = false; this.hudSlotKeys = {}; this.hudIconKeys = {}; this.toastStyleKey = '';
    this.joystickRoot = null; this.joystickKnob = null; this.inputLayer = null;
  }

  /** Single transition path: real director.loadScene(SceneName); shared state stays in this instance. */
  private requestScene(target: NativeSceneKey): void {
    if (this.disposed) return;
    if (target === this.sceneKey && !this.transitioning) return;
    if (this.transitioning && this.pendingSceneKey === target) return;
    this.pendingSceneKey = target; this.transitioning = true;
    const seq = ++this.sceneLoadSeq;
    let accepted = false;
    try {
      accepted = director.loadScene(target, (err: Error | null) => {
        if (seq !== this.sceneLoadSeq || this.disposed) return;
        if (err) { console.warn('[TimeSurvival] scene load failed ' + target + ': ' + errText(err)); this.transitioning = false; this.pendingSceneKey = null; }
      });
    } catch (e) { console.warn('[TimeSurvival] scene load threw ' + target + ': ' + errText(e)); accepted = false; }
    if (!accepted) { this.transitioning = false; this.pendingSceneKey = null; console.warn('[TimeSurvival] scene load rejected ' + target); }
  }

  private installViewportListener(): void {
    if (this.viewportInstalled) return;
    this.viewportInstalled = true;
    const g = globalThis as any;
    if (typeof g.addEventListener === 'function') {
      this.resizeHandler = () => { this.applyViewport(); };
      g.addEventListener('resize', this.resizeHandler);
      if (g.visualViewport && typeof g.visualViewport.addEventListener === 'function') g.visualViewport.addEventListener('resize', this.resizeHandler);
    }
  }

  /** Recompute the logical W/H from the real CSS aspect, resize roots in place, then reflow + restyle. */
  public applyViewport(): void {
    if (this.disposed || !this.attached) return;
    const vp = readNativeViewport(computeNativeViewport, globalThis);
    this.viewport = vp;
    this.toastCtl.setViewport({ width: vp.width, height: vp.height, safeTop: vp.safeTop, safeBottom: vp.safeBottom });
    this.toastCtl.setReducedMotion(detectReducedMotion(globalThis as any));
    this.toastBand = this.toastCtl.getReservedBandHeight();
    try { view.setDesignResolutionSize(vp.width, vp.height, ResolutionPolicy.SHOW_ALL); } catch (_e) { /* tests */ }
    this.ensureHudBackdrop();
    layoutNativeScene({ uiLayer: this.roots.uiLayer, modalLayer: this.roots.modalLayer }, vp, { toastBandHeight: this.toastBand });
    this.world?.setViewport(vp);
    this.paintUi(false);
    this.paintHudBars();
    this.applyToastVisual();
    try { this.skin?.setViewport(vp); } catch (_e) { /* */ }
  }

  private installSkin(): void {
    if (!this.atlas || !this.atlas.ready) return;
    try { this.skin?.dispose(); } catch (_e) { /* */ }
    const vp = this.viewport ?? readNativeViewport(computeNativeViewport, globalThis);
    this.hudIconKeys = {};
    try {
      this.skin = new NativeSkin(this.atlas, { uiLayer: this.roots.uiLayer, modalLayer: this.roots.modalLayer, auxHost: this.auxHost }, vp);
      this.skin.apply();
    } catch (e) { console.warn('[TimeSurvival] skin apply failed: ' + errText(e)); this.skin = null; }
    // Icons become live children after apply; relayout once so labels reserve their icon slots.
    this.layoutDirty = true;
    this.relayoutCurrent(false);
  }

  /** After a fresh scene node tree has attached, repaint the screen state onto its widgets. */
  private restoreCurrentScreen(): void {
    if (this.screen === 'Aux') {
      const wanted = this.auxPage ?? 'growth'; this.auxPage = wanted;
      if (this.auxHost) this.auxHost.active = true;
      if (this.aux) { try { this.aux.open(wanted); } catch (e) { console.warn('[TimeSurvival] aux restore failed: ' + errText(e)); } }
      for (const n of [this.deathPanel, this.victoryChoice, this.reviveConfirm]) if (n) n.active = false;
      this.syncToastScope();
      return;
    }
    switch (this.screen) {
      case 'Boot':
        this.setScreen('Boot');
        if (this.bootMode === 'onboarding') { this.setText('BootPage', 'Status', '欢迎来到时痕世界。\n点击下方按钮开始你的第一次冒险。'); this.setButtonLabel('BootPage', 'RetryButton', '进入游戏'); this.setInteractable('BootPage', 'RetryButton', true); }
        else if (this.bootMode === 'error' && this.fatalError) this.showBootError(this.fatalError);
        else this.setText('BootPage', 'Status', '正在载入资源……');
        break;
      case 'Home': this.setScreen('Home'); this.refreshHome(); break;
      case 'Stage': this.openStage(); break;
      case 'Hero': this.openHero(); break;
      case 'Loading': this.setScreen('Loading'); this.renderLoading(); break;
      case 'Battle': this.setScreen('Battle'); this.refreshHud(); this.world?.sync(this.snap, true, this.runHeroId); break;
      case 'Upgrade': this.showUpgrade(); break;
      case 'Chest': this.showChest(); break;
      case 'Pause': this.setScreen('Pause'); break;
      case 'Settlement': if (this.lastResult) this.showSettlement(this.lastResult); else this.setScreen('Settlement'); break;
      default: break;
    }
  }

  private renderLoading(): void {
    if (this.loadError) {
      this.setText('LoadingPage', 'Title', '载入失败');
      this.setText('LoadingPage', 'Hint', this.loadError + '\n点击返回重新选择。');
      this.setInteractable('LoadingPage', 'BackButton', true);
    } else {
      this.setText('LoadingPage', 'Title', '载入中…');
      this.setText('LoadingPage', 'Hint', stageName(this.pendingStageId) + ' · ' + heroName(this.pendingHeroId) + '\n正在准备战场……');
      this.setInteractable('LoadingPage', 'BackButton', false);
    }
  }

  private onWindowResize(): void { this.applyViewport(); }

  private onAuxNavigate(page: string): void {
    this.auxPage = page;
    // Each auxiliary page is its own toast scope; queued toasts from the previous page must not leak.
    this.syncToastScope();
    const target = auxSceneFor(page);
    if (target !== this.sceneKey) this.requestScene(target);
  }
  private hideDebugStats(): void {
    try {
      const g = globalThis as any;
      if (g.cc?.profiler?.hideStats) g.cc.profiler.hideStats();
      if (g.cc?.debug?.setDisplayStats) g.cc.debug.setDisplayStats(false);
    } catch (_e) { /* preview harness only */ }
  }

  private continueAfterLoad(): void {
    const be = this.backend; if (!be) return;
    const phase = be.getPhase();
    if (phase === 'onboarding') {
      this.bootMode = 'onboarding'; this.ready = true; this.fatalError = null;
      this.setScreen('Boot');
      this.setText('BootPage', 'Status', '欢迎来到时痕世界。\n点击下方按钮开始你的第一次冒险。');
      this.setButtonLabel('BootPage', 'RetryButton', '进入游戏');
      this.setInteractable('BootPage', 'RetryButton', true);
      return;
    }
    if (phase !== 'ready') { console.warn('[TimeSurvival] archive unavailable', be.getLoadError() || phase); this.showBootError('档案读取失败，请检查本机存档后重试。'); return; }
    this.ready = true; this.fatalError = null;
    this.goHome();
  }

  private showBootError(message: string): void {
    this.bootMode = 'error'; this.ready = false; this.fatalError = message;
    this.setScreen('Boot');
    this.setText('BootPage', 'Status', message + '\n请检查后再试。');
    this.setButtonLabel('BootPage', 'RetryButton', '重试');
    this.setInteractable('BootPage', 'RetryButton', true);
  }

  /** Loads the design-owned display-name JSON resource before any page text is rendered; falls back to the generated bundle on failure. */
  private async loadDisplayNames(): Promise<void> {
    const pending = startDisplayNamesLoad(async () => {
      const asset = await this.loadAsset<JsonAsset>(DISPLAY_NAMES_RESOURCE_PATH, JsonAsset);
      if (!asset || asset.json == null) throw new Error('resource unavailable: ' + DISPLAY_NAMES_RESOURCE_PATH);
      return asset.json;
    });
    this.pendingDisplayNames = pending;
    const outcome = await pending.result;
    if (this.pendingDisplayNames === pending) this.pendingDisplayNames = null;
    if (this.disposed) return;
    if (outcome.status === 'loaded') console.info('[TimeSurvival] Display names loaded from Cocos resources.');
    else console.warn('[TimeSurvival] Display names fallback to embedded bundle: ' + (outcome.status === 'cancelled' ? 'cancelled' : outcome.status + ' - ' + outcome.reason));
  }

  private async loadAtlas(): Promise<void> {
    try {
      const [json, image] = await Promise.all([this.loadAsset<JsonAsset>(ATLAS_PATH, JsonAsset), this.loadAsset<ImageAsset>(ATLAS_PATH, ImageAsset)]);
      this.atlas = new NativeAtlas(json ? json.json : null, image ?? null);
    } catch (e) {
      this.atlas = new NativeAtlas(null, null);
      console.warn('[TimeSurvival] atlas load failed: ' + errText(e));
    }
  }

  private loadAsset<T>(path: string, type: any): Promise<T | null> {
    return new Promise((resolve) => {
      try {
        resources.load(path, type, (err: Error | null, asset: any) => resolve(err || !asset ? null : asset as T));
      } catch (_e) { resolve(null); }
    });
  }

  private setupWorld(): void {
    const wl = this.roots.battleLayer;
    const root = wl.getChildByName('WorldRoot');
    const grid = root?.getChildByName('GroundGrid') ?? null;
    if (!root) { if (this.sceneKey === 'BattleScene') console.warn('[TimeSurvival] missing BattleLayer/WorldRoot'); return; }
    const get = (n: string): Node | null => root.getChildByName(n) ?? null;
    const guideLayer = get('ChestGuideLayer');
    const tpl = { root, grid, player: get('Template_Player'), enemy: get('Template_Enemy'), pickup: get('Template_Pickup'), chest: get('Template_Chest'), projectile: get('Template_Projectile'), zone: get('Template_Zone'), tile: get('Template_Tile'), groundLayer: get('GroundLayer'), decalLayer: get('DecalLayer'), sceneryLayer: get('SceneryLayer'), guideLayer, guide: guideLayer?.getChildByName('Template_ChestGuide') ?? null };
    if (!tpl.player || !tpl.enemy || !tpl.pickup || !tpl.chest || !tpl.projectile || !tpl.zone || !tpl.grid) { console.warn('[TimeSurvival] missing template node'); }
    if (!tpl.tile || !tpl.groundLayer || !tpl.decalLayer || !tpl.sceneryLayer) { console.warn('[TimeSurvival] missing themed world layer'); }
    const built = {
      root, grid: tpl.grid ?? root, player: tpl.player ?? root, enemy: tpl.enemy ?? root, pickup: tpl.pickup ?? root,
      chest: tpl.chest ?? root, projectile: tpl.projectile ?? root, zone: tpl.zone ?? root,
      tile: tpl.tile, groundLayer: tpl.groundLayer, decalLayer: tpl.decalLayer, sceneryLayer: tpl.sceneryLayer,
      guideLayer: tpl.guideLayer, guide: tpl.guide,
    };
    this.world = new NativeWorld(built as any, this.atlas);
    try { this.world.setViewport(this.viewport ?? computeNativeViewport()); this.world.hide(); } catch (_e) { /* */ }
  }

  private snapshot(): any { return this.backend ? this.backend.getSnapshot() : {}; }
  private phase(): string { return this.backend ? this.backend.getPhase() : 'loading'; }

  private setupAuxPages(): void {
    const backend = this.backend;
    if (!backend || !this.auxHost || this.aux) return;
    const comp = this.auxHost.getComponent(NativeAuxPages) as NativeAuxPages | null;
    if (!comp) { console.warn('[TimeSurvival] NativeAuxPages component missing on AuxPagesHost'); return; }
    this.aux = comp;
    try {
      comp.attach({
        backend,
        adService: this.adService,
        adPort: this.adPort,
        onToast: (message: string) => this.toast(message),
        onRefresh: () => { if (this.backend) this.refreshHome(); },
        onClose: () => this.onAuxClosed(),
        onPageChange: (page: any) => { this.auxPage = page ? String(page) : null; },
        onNavigate: (page: any) => this.onAuxNavigate(String(page)),
      });
    } catch (e) { console.warn('[TimeSurvival] aux pages attach failed: ' + errText(e)); }
  }

  private onAuxClosed(): void {
    this.auxPage = null;
    if (this.screen === 'Aux') this.goHome();
  }

  private openAux(page: string): void {
    if (this.screen !== 'Home' || AUX_PANEL_NAMES.indexOf({ growth: 'GrowthPanel', settings: 'SettingsPanel', profile: 'ProfilePanel', howto: 'HowToPanel', codex: 'CodexPanel', achievements: 'AchievementsPanel', earlyUnlock: 'EarlyUnlockPanel' }[page] ?? '') < 0) { this.toast('该功能暂不可用'); return; }
    this.auxPage = page;
    this.screen = 'Aux';
    for (const name of ALL_PAGES) { const n = this.page(name); if (n) n.active = false; }
    if (this.deathPanel) this.deathPanel.active = false;
    if (this.victoryChoice) this.victoryChoice.active = false;
    if (this.reviveConfirm) this.reviveConfirm.active = false;
    if (this.auxHost) this.auxHost.active = false;
    this.syncToastScope();
    this.requestScene(auxSceneFor(page));
  }

  // ------------------------------------------------------------------ UI helpers
  private page(name: string): Node | null { return this.pages[name] ?? null; }
  private child(pageName: string, child: string): Node | null { return this.page(pageName)?.getChildByName(child) ?? null; }
  private labelOf(pageName: string, child: string): Label | null { return this.child(pageName, child)?.getComponent(Label) ?? null; }
  /** Assign authored Label text and remember that geometry must be measured again. */
  private setLabelString(l: Label | null, text: string): void {
    if (!l) return;
    const value = String(text ?? '');
    const node = l.node;
    // Same copy must not overwrite the wrapped Label.string written by layout.
    if (this.desiredText.get(node) === value) return;
    this.desiredText.set(node, value);
    (node as any).__nativeRawText = value;
    l.string = value;
    this.layoutDirty = true;
  }
  private setText(pageName: string, child: string, text: string): void { this.setLabelString(this.labelOf(pageName, child), text); }
  private setPanelText(panel: Node | null, child: string, text: string): void { this.setLabelString(panel?.getChildByName(child)?.getComponent(Label) ?? null, text); }
  private setPanelButton(panel: Node | null, button: string, text: string, on: boolean): void {
    const n = panel?.getChildByName(button); if (!n) return;
    const l = n.getChildByName('Label')?.getComponent(Label) ?? null; this.setLabelString(l, text);
    const b = n.getComponent(Button); if (b) b.interactable = on;
    this.paintNativeButton(n);
  }
  private setButtonLabel(pageName: string, button: string, text: string): void { this.setLabelString(this.child(pageName, button)?.getChildByName('Label')?.getComponent(Label) ?? null, text); }
  /** Re-measure labels whose strings changed since the last paint, including loading/error states. */
  private flushLayout(): void {
    if (!this.attached || !this.viewport || this.disposed || !this.layoutDirty) return;
    this.layoutDirty = false;
    this.relayoutCurrent(false);
  }
  private setInteractable(pageName: string, button: string, on: boolean): void {
    const n = this.child(pageName, button); const b = n?.getComponent(Button); if (!n || !b) return;
    b.interactable = on;
    this.paintNativeButton(n);
  }
  private bind(pageName: string, button: string, handler: () => void): void {
    const page = this.page(pageName); if (!page) return;
    const n = page.getChildByName(button); if (!n) { console.warn('[TimeSurvival] missing button ' + pageName + '/' + button); return; }
    n.on('click', handler, this);
  }

  private setScreen(next: MainScreen): void {
    this.screen = next;
    for (const p of ALL_PAGES) {
      const n = this.page(p); if (n) n.active = p === PAGE_NAMES[next];
    }
    if (this.deathPanel) this.deathPanel.active = false;
    if (this.victoryChoice) this.victoryChoice.active = false;
    if (this.reviveConfirm) this.reviveConfirm.active = false;
    const target = SCREEN_SCENE[next];
    if (this.attached && target !== this.sceneKey) this.requestScene(target);
    this.syncToastScope();
  }

  /** Keep the native modal/route scopes in step with the actual active nodes. */
  private syncToastScope(): void {
    if (this.disposed) return;
    const route = this.screen === 'Aux' ? 'Aux:' + (this.auxPage ?? '') : (this.screen ?? '');
    if (this.toastCtl.getBaseScope() !== route) { this.toastCtl.setRouteScope(route, nowMs()); this.toastModalKey = null; }
    const modal = this.reviveConfirm?.active ? 'reviveConfirm' : this.victoryChoice?.active ? 'victoryChoice' : this.deathPanel?.active ? 'deathOffer' : null;
    if (modal) {
      if (this.toastModalKey !== modal) { this.toastCtl.openModalScope(modal); this.toastModalKey = modal; }
    } else if (this.toastModalKey) {
      this.toastCtl.closeModalScope(this.toastModalKey); this.toastModalKey = null;
    }
  }

  private toast(text: string, ms?: number): void {
    const clean = String(text ?? '').trim(); if (!clean) return;
    // Capture the user-visible scope synchronously; async work validates this ticket later.
    this.syncToastScope();
    this.toastCtl.enqueue(clean, nowMs(), { ticket: this.toastCtl.captureTicket(), ...(ms !== undefined ? { holdMs: ms} : {}) });
    this.applyToastVisual();
  }

  /** Paint the controlled toast on its dedicated, non-interactive ModalLayer node. */
  private applyToastVisual(): void {
    const node = this.toastNode;
    const visual = this.toastCtl.getVisual();
    const band = this.toastCtl.getReservedBandHeight();
    if (band !== this.toastBand) { this.toastBand = band; if (this.viewport) this.relayoutCurrent(false); }
    const reserve = visual.visible ? this.toastBand : 0;
    if (reserve !== this.toastReserveApplied) {
      this.toastReserveApplied = reserve;
      try { this.skin?.setToastReserve(reserve); } catch (_e) { /* */ }
    }
    this.toastText = visual.visible ? visual.rawText : '';
    if (!node) return;
    node.active = visual.visible;
    if (!visual.visible) { this.toastStyleKey = ''; return; }
    const l = node.getComponent(Label), u = node.getComponent(UITransform);
    if (l) {
      const key = visual.rawText + '|' + visual.width + '|' + visual.height + '|' + visual.fontSize;
      if (key !== this.toastStyleKey) {
        l.string = visual.text; l.fontSize = visual.fontSize || TOAST_FONT_SIZE; l.lineHeight = visual.lineHeight;
        l.enableWrapText = false; l.overflow = Label.Overflow.CLAMP; l.horizontalAlign = Label.HorizontalAlign.CENTER; l.verticalAlign = Label.VerticalAlign.CENTER;
        this.toastStyleKey = key;
      }
      l.color = new Color(l.color.r, l.color.g, l.color.b, Math.round(255 * Math.max(0, Math.min(1, visual.opacity))));
    }
    if (u) u.setContentSize(Math.max(visual.width, visual.lines.reduce((m, s) => Math.max(m, measureToastLineWidth(s, visual.fontSize)), 0) + 24), visual.height);
    node.setPosition(visual.x, visual.y, 0);
  }

  /** Re-run the active screen's geometry after text or toast-band changes; no visibility reset. */
  private relayoutCurrent(resetVisibility = false): void {
    if (!this.attached || !this.viewport || this.disposed) return;
    this.ensureHudBackdrop();
    layoutNativeScene({ uiLayer: this.roots.uiLayer, modalLayer: this.roots.modalLayer }, this.viewport, { toastBandHeight: this.toastBand });
    this.paintUi(resetVisibility);
    this.paintHudBars();
    try {
      this.skin?.setViewport(this.viewport);
      this.toastReserveApplied = this.toastCtl.getVisual().visible ? this.toastBand : 0;
      this.skin?.setToastReserve(this.toastReserveApplied);
    } catch (_e) { /* */ }
  }

  /** Repaint on every interactability change so disabled controls are visibly muted. */
  private paintNativeButton(n: Node): void {
    const btn = n.getComponent(Button);
    if (!btn) return;
    btn.transition = Button.Transition.NONE;
    const ui = n.getComponent(UITransform); if (!ui) return;
    const w = ui.contentSize.width, h = ui.contentSize.height;
    let g = n.getComponent(Graphics); if (!g) g = n.addComponent(Graphics);
    g.clear();
    const palette = nativeButtonPalette(ACCENT_BUTTONS.has(n.name), btn.interactable !== false);
    g.fillColor = new Color(palette.fillR, palette.fillG, palette.fillB, palette.fillA);
    g.roundRect(-w / 2, -h / 2, w, h, Math.min(18, h / 2));
    g.fill();
    g.lineWidth = 2; g.strokeColor = new Color(255, 255, 255, palette.strokeA);
    g.roundRect(-w / 2, -h / 2, w, h, Math.min(18, h / 2));
    g.stroke();
  }

  private paintUi(resetVisibility = true): void {
    const walk = (n: Node, fn: (child: Node) => void): void => { fn(n); for (const c of n.children) walk(c, fn); };
    const dims = (n: Node): { w: number; h: number } => { const u = n.getComponent(UITransform); return { w: u?.contentSize.width ?? 720, h: u?.contentSize.height ?? 1280 }; };
    const paintButton = (n: Node): void => this.paintNativeButton(n);
    for (const name of ALL_PAGES) {
      const page = this.page(name); if (!page) continue;
      if (name !== 'BattleHud') {
        const bg = page.getComponent(Graphics) ?? page.addComponent(Graphics);
        bg.clear();
        bg.fillColor = name === 'Upgrade' || name === 'Chest' || name === 'Pause' ? new Color(10, 14, 20, 196) : new Color(14, 18, 26, 255);
        const d = dims(page); bg.rect(-d.w / 2, -d.h / 2, d.w, d.h); bg.fill();
      }
      walk(page, paintButton);
    }
    const hud = this.page('BattleHud');
    if (hud) {
      this.ensureHudBackdrop();
      this.paintHudBackdrop();
      let g = hud.getComponent(Graphics); if (!g) g = hud.addComponent(Graphics);
      g.clear(); g.fillColor = new Color(8, 12, 16, 130);
      const hd = dims(hud);
      let bgH = 240;
      for (const child of hud.children) {
        if (!child.activeInHierarchy) continue;
        const cu = child.getComponent(UITransform); if (!cu) continue;
        const bottom = hd.h / 2 - child.position.y + cu.height / 2;
        if (Number.isFinite(bottom)) bgH = Math.max(bgH, bottom + 14);
      }
      bgH = Math.min(hd.h, Math.ceil(bgH));
      g.rect(-hd.w / 2, hd.h / 2 - bgH, hd.w, bgH); g.fill();
    }
    for (const modal of [this.deathPanel, this.victoryChoice, this.reviveConfirm]) {
      if (!modal) continue;
      const g = modal.getComponent(Graphics) ?? modal.addComponent(Graphics);
      const md = dims(modal);
      g.clear(); g.fillColor = new Color(4, 8, 12, 190); g.rect(-md.w / 2, -md.h / 2, md.w, md.h); g.fill();
      walk(modal, paintButton);
    }
    if (this.auxHost) {
      for (const name of AUX_PANEL_NAMES) {
        const panel = this.auxHost.getChildByName(name); if (!panel) continue;
        const bg = panel.getComponent(Graphics) ?? panel.addComponent(Graphics);
        const pd = dims(panel);
        bg.clear(); bg.fillColor = new Color(14, 18, 26, 255); bg.rect(-pd.w / 2, -pd.h / 2, pd.w, pd.h); bg.fill();
        walk(panel, paintButton);
        if (resetVisibility) panel.active = false;
      }
      const auxModal = this.auxHost.getChildByName('AuxModal');
      if (auxModal) {
        const bg = auxModal.getComponent(Graphics) ?? auxModal.addComponent(Graphics);
        const amd = dims(auxModal);
        bg.clear(); bg.fillColor = new Color(4, 8, 12, 205); bg.rect(-amd.w / 2, -amd.h / 2, amd.w, amd.h); bg.fill();
        walk(auxModal, paintButton);
        if (resetVisibility) auxModal.active = false;
      }
    }
    if (this.joystickRoot) {
      const base = this.joystickRoot.getChildByName('JoystickBase');
      const bg = base?.getComponent(Graphics) ?? base?.addComponent(Graphics);
      if (bg) { bg.clear(); bg.fillColor = new Color(255, 255, 255, 36); bg.circle(0, 0, 70); bg.fill(); bg.lineWidth = 3; bg.strokeColor = new Color(255, 255, 255, 110); bg.circle(0, 0, 70); bg.stroke(); }
      const kg = this.joystickKnob?.getComponent(Graphics) ?? this.joystickKnob?.addComponent(Graphics);
      if (kg) { kg.clear(); kg.fillColor = new Color(255, 214, 150, 210); kg.circle(0, 0, 28); kg.fill(); }
      if (resetVisibility) this.joystickRoot.active = false;
    }
  }

  private bindButtons(): void {
    this.bind('BootPage', 'RetryButton', () => { void this.onBootButton(); });
    this.bind('HomePage', 'StartButton', () => this.openStage());
    this.bind('HomePage', 'GrowthButton', () => this.openAux('growth'));
    this.bind('HomePage', 'SettingsButton', () => this.openAux('settings'));
    this.bind('HomePage', 'AchievementsButton', () => this.openAux('achievements'));
    this.bind('HomePage', 'CodexButton', () => this.openAux('codex'));
    this.bind('HomePage', 'HowToButton', () => this.openAux('howto'));
    this.bind('HomePage', 'ProfileButton', () => this.openAux('profile'));
    this.bind('HomePage', 'EarlyUnlockButton', () => this.openAux('earlyUnlock'));
    this.bind('StagePage', 'BackButton', () => { this.setScreen('Home'); this.refreshHome(); });
    for (let i = 0; i < 3; i += 1) this.bind('StagePage', 'StageButton' + i, () => this.onStageClick(i));
    this.bind('HeroPage', 'BackButton', () => this.openStage());
    for (let i = 0; i < 6; i += 1) this.bind('HeroPage', 'HeroButton' + i, () => this.onHeroClick(i));
    this.bind('HeroPage', 'ConfirmButton', () => this.onConfirmHero());
    this.bind('LoadingPage', 'BackButton', () => this.cancelLoading());
    this.bind('BattleHud', 'PauseButton', () => this.openPause());
    for (let i = 0; i < 3; i += 1) this.bind('UpgradePage', 'CardButton' + i, () => this.onChooseCard(i));
    this.bind('UpgradePage', 'RerollButton', () => this.onReroll());
    this.bind('UpgradePage', 'SkipButton', () => this.onSkip());
    this.bind('ChestPage', 'ConfirmButton', () => this.onConfirmChest());
    this.bind('PausePage', 'ResumeButton', () => this.resumeBattle());
    this.bind('PausePage', 'HomeButton', () => { this.abandonRun(); this.goHome(); });
    this.bind('SettlementPage', 'AgainButton', () => this.onAgain());
    this.bind('SettlementPage', 'HomeButton', () => { this.goHome(); });
    this.bind('SettlementPage', 'RetryButton', () => { void this.retrySettlementSave(); });
    if (this.deathPanel) {
      this.deathPanel.getChildByName('ReviveButton')?.on('click', () => this.onRevive(), this);
      this.deathPanel.getChildByName('GiveUpButton')?.on('click', () => this.onGiveUpDeathOffer(), this);
    }
    this.victoryChoice?.getChildByName('ContinueEndlessButton')?.on('click', () => this.continueEndless(), this);
    this.victoryChoice?.getChildByName('EndRunButton')?.on('click', () => this.endRun(), this);
    this.reviveConfirm?.getChildByName('ConfirmReviveButton')?.on('click', () => this.onConfirmRevive(), this);
    this.reviveConfirm?.getChildByName('CancelReviveButton')?.on('click', () => this.onCancelRevive(), this);
  }

  private async onBootButton(): Promise<void> {
    if (this.bootMode === 'onboarding' && this.backend) {
      const res = this.backend.submit([{ type: 'SET_SETTING', key: 'onboarded', value: true } as any]);
      if (!res.ok) { this.toast('无法保存，请重试'); return; }
      this.backend.enterReady();
      this.ready = true; this.goHome(); return;
    }
    if (this.bootMode === 'error' && this.backend) {
      this.setText('BootPage', 'Status', '正在重新读取档案……');
      try { await this.backend.retryLoad(); } catch (e) { console.warn('[TimeSurvival] archive retry failed', e); this.showBootError('档案读取失败，请检查本机存档后重试。'); return; }
      if (this.backend.getPhase() === 'unreadable' && this.backend.getPhase() !== 'ready') { /* fallthrough */ }
      this.continueAfterLoad(); return;
    }
  }

  // ------------------------------------------------------------------ pages
  private goHome(): void {
    if (this.aux) { try { this.aux.close(); } catch (_e) { /* controller may already be closed */ } }
    this.auxPage = null;
    this.abandonRun();
    this.setScreen('Home');
    this.refreshHome();
  }

  private refreshHome(): void {
    const s = this.snapshot();
    this.setText('HomePage', 'GoldLabel', '金币 ' + fmtInt(Number(s.gold) || 0) + ' · 已通关 ' + (Number(s.clears) || 0) + ' 次');
    this.setText('HomePage', 'HeroLabel', '上次出战：' + heroName(String(s.lastHeroId || 'C01')) + ' · ' + stageName(String(s.lastStageId || 'S01')));
    this.setText('HomePage', 'Subtitle', '单指拖动 · 自动战斗 · 20 分钟生存');
    this.setText('HomePage', 'Footer', '离线可玩 · 移动端原生场景');
  }

  private openStage(): void {
    const s = this.snapshot();
    if (!this.selectedStageId) this.selectedStageId = vm.currentStage(s);
    const cards = vm.buildStageCards(s, this.selectedStageId);
    for (let i = 0; i < 3; i += 1) {
      const node = this.child('StagePage', 'StageButton' + i); const c = cards[i];
      if (node) node.active = Boolean(c);
      if (!c) continue;
      this.setButtonLabel('StagePage', 'StageButton' + i, c.name + '  ·  ' + c.statusLabel + '\n' + c.timeLabel);
      this.setInteractable('StagePage', 'StageButton' + i, c.unlocked);
    }
    this.setText('StagePage', 'Hint', '三张主题战场共享 20:00 时间线：到达即通关，首领为可选目标。\n点击已解锁主题进入英雄选择。');
    this.setScreen('Stage');
  }

  private onStageClick(i: number): void {
    const cards = vm.buildStageCards(this.snapshot(), this.selectedStageId);
    const c = cards[i]; if (!c) return;
    if (!c.unlocked) { this.toast(c.lockLabel || c.statusLabel || '尚未解锁'); return; }
    this.selectedStageId = c.id;
    this.openHero();
  }

  private openHero(): void {
    const s = this.snapshot();
    if (!this.selectedStageId) this.selectedStageId = vm.currentStage(s);
    if (!this.selectedHeroId) this.selectedHeroId = vm.defaultHeroSelection(s, this.selectedStageId) ?? null;
    const cards = vm.buildHeroCards(s, this.selectedHeroId);
    for (let i = 0; i < 6; i += 1) {
      const node = this.child('HeroPage', 'HeroButton' + i); const c = cards[i];
      if (node) node.active = Boolean(c);
      if (!c) continue;
      // Each authored line is a semantic sentence (name / state + action); wrap/shrink keeps each phrase intact.
    const state = c.statusLabel + (c.buttonLabel ? ' · ' + c.buttonLabel : '') + (c.selected ? ' ✓' : '');
    this.setButtonLabel('HeroPage', 'HeroButton' + i, c.name + '\n' + state);
      this.setInteractable('HeroPage', 'HeroButton' + i, c.enabled);
    }
    const sel = cards.find((c: any) => c.id === this.selectedHeroId) ?? null;
    this.setText('HeroPage', 'Hint', sel ? sel.trait + (sel.conditionLabel ? '\n' + sel.conditionLabel : '') : '请选择一名英雄');
    const canConfirm = Boolean(sel && sel.owned);
    this.setInteractable('HeroPage', 'ConfirmButton', canConfirm);
    this.setButtonLabel('HeroPage', 'ConfirmButton', canConfirm ? '确认出战 · ' + (sel ? sel.name : '') : '请选择已拥有的英雄');
    this.setScreen('Hero');
  }

  private onHeroClick(i: number): void {
    const cards = vm.buildHeroCards(this.snapshot(), this.selectedHeroId);
    const c = cards[i]; if (!c) return;
    if (c.owned) { this.selectedHeroId = c.id; this.openHero(); return; }
    this.toast(c.conditionLabel || c.statusLabel || '尚未解锁');
  }

  private onConfirmHero(): void {
    const cards = vm.buildHeroCards(this.snapshot(), this.selectedHeroId);
    const c = cards.find((x: any) => x.id === this.selectedHeroId);
    if (!this.selectedStageId || !c || !c.owned) { this.toast('请选择已拥有的英雄'); return; }
    try { this.audio?.unlock(); } catch (_e) { /* optional audio */ }
    this.beginLoading(this.selectedStageId, c.id);
  }

  // ------------------------------------------------------------------ loading + run
  private beginLoading(stageId: string, heroId: string): void {
    this.resetSettlementState();
    this.pendingStageId = stageId; this.pendingHeroId = heroId;
    this.loadElapsed = 0; this.loadPrepared = false; this.loadError = null;
    this.sim = null; this.snap = null; this.lastResult = null; this.lastNewUnlocks = [];
    this.setText('LoadingPage', 'Title', '载入中…');
    this.setText('LoadingPage', 'Hint', stageName(stageId) + ' · ' + heroName(heroId) + '\n正在准备战场……');
    this.setInteractable('LoadingPage', 'BackButton', true);
    this.setScreen('Loading');
  }

  private cancelLoading(): void {
    if (this.loadError) { this.loadError = null; this.openHero(); return; }
    this.toast('正在进入战场，请稍候…');
  }

  private prepareSim(): void {
    const s = this.snapshot();
    const heroCfg = vm.heroCfgList().find((h: any) => h.id === this.pendingHeroId);
    if (!heroCfg) throw new Error('英雄配置缺失：' + this.pendingHeroId);
    if (!vm.stageCfgList().some((x: any) => x.id === this.pendingStageId)) throw new Error('关卡配置缺失：' + this.pendingStageId);
    if (!this.simContent) {
      this.simContent = createSimContent({
        heroes: (GAME_DATA as any).heroes?.heroes ?? [], weapons: (GAME_DATA as any).weapons?.weapons ?? [],
        passives: [...((GAME_DATA as any).passives?.passives ?? []), ...((GAME_DATA as any).passives?.exclusive_passives ?? [])],
        enemies: [...((GAME_DATA as any).enemies?.enemies ?? []), ...((GAME_DATA as any).enemies?.elites ?? []), ...((GAME_DATA as any).enemies?.bosses ?? [])],
        stages: (GAME_DATA as any).stages?.stages ?? [], maps: (GAME_DATA as any).maps?.maps ?? [], items: (GAME_DATA as any).items ?? {},
        progression: (GAME_DATA as any).progression ?? {}, texts: (GAME_DATA as any).texts ?? {},
      });
    }
    const bound: string[] = [...((((GAME_DATA as any).progression?.default_account_unlocks?.hero_bound_weapons_not_in_account_unlock) as string[] | undefined) ?? [])];
    const unlockedWeapons: string[] = Array.from(new Set<string>([...((s.unlockedWeaponIds as string[]) ?? []), ...(((heroCfg.weapon_pool as string[]) ?? []).filter((id: string) => bound.includes(id)))]));
    const startingAttributes = getMetaRuntime().startingAttributesFor(s, this.pendingHeroId);
    this.runSeq += 1;
    const runViewport = this.viewport ?? computeNativeViewport();
    try { (this.simContent as any).viewport = { width: runViewport.width, height: runViewport.height }; } catch (_e) { /* viewport is the sim content contract */ }
    const seed = (((Date.now() & 0x7fffffff) ^ (this.runSeq * 2654435761)) >>> 0);
    this.sim = createRunSimulation({
      seed, stageId: this.pendingStageId, heroId: this.pendingHeroId, content: this.simContent,
      unlockedWeapons, resources: metaRunResources(s), startingAttributes, startingWeapon: heroCfg.starting_weapon,
    });
  }

  private enterBattle(): void {
    const sim = this.sim; if (!sim) return;
    this.resetSettlementState();
    this.adRunToken += 1; this.adFlowOpen = false; this.adConfirmBusy = false;
    try { this.adService?.close(); } catch (_e) { /* fresh run */ }
    this.snap = sim.snapshot();
    this.runId = 'run-' + Date.now().toString(36) + '-' + Math.floor(Math.random() * 1e6).toString(36);
    this.runStageId = this.pendingStageId; this.runHeroId = this.pendingHeroId;
    this.runEvents = []; this.runTrackerEvents = [];
    this.ingestEvents(this.snap);
    if (this.backend) {
      try { this.backend.submit([{ type: 'RECORD_RUN_ENTRY', stageId: this.runStageId, heroId: this.runHeroId } as any]); } catch (_e) { /* non-fatal */ }
      try { this.backend.setCombatActive(true); } catch (_e) { /* */ }
    }
    try { this.audio?.showScreen('UI13'); this.audio?.emit('STG_START'); } catch (_e) { /* */ }
    this.acc = 0; this.joystickReset();
    this.setScreen('Battle');
    this.refreshHud();
    this.world?.sync(this.snap, true, this.runHeroId);
  }

  private routeFromStatus(): void {
    const st = this.snap?.status;
    if (st === 'upgrade') this.showUpgrade();
    else if (st === 'chest') this.showChest();
    else if (st === 'dead-offer') {
      if (this.screen !== 'Battle') this.setScreen('Battle');
      if (this.reviveConfirm?.active) {
        if (this.deathPanel) this.deathPanel.active = false;
      } else if (this.deathPanel) {
        const canRevive = this.snap?.adReviveAvailable !== false;
        this.deathPanel.active = true;
        this.setPanelText(this.deathPanel, 'Body', canRevive
          ? '生命归零。观看一次激励视频可原地复活（当前为开发模拟，不会产生真实广告请求）。'
          : '生命归零。本局复活机会已用尽，可以放弃本局并结算。');
        this.setPanelButton(this.deathPanel, 'ReviveButton', canRevive ? '观看广告复活' : '复活机会已用尽', canRevive);
      }
    } else if (st === 'victory') {
      if (this.snap?.ended === true) this.finishRun();
      else if (this.screen !== 'Settlement') this.showVictoryChoice();
    } else if (st === 'failed') {
      this.finishRun();
    } else if (st === 'running') {
      if (this.screen === 'Upgrade' || this.screen === 'Chest') this.setScreen('Battle');
      if (this.deathPanel) this.deathPanel.active = false;
      if (this.victoryChoice) this.victoryChoice.active = false;
      if (this.reviveConfirm) this.reviveConfirm.active = false;
    }
  }

  private afterAction(): void {
    if (!this.sim) return;
    this.snap = this.sim.snapshot();
    this.ingestEvents(this.snap);
    this.routeFromStatus();
    this.refreshHud();
    this.world?.sync(this.snap, this.screen === 'Battle' || this.screen === 'Upgrade' || this.screen === 'Chest' || this.screen === 'Pause', this.runHeroId);
  }

  /** Separate measured slots on an upgrade card; never concatenate tag, title, level and effect into one label. */
  private ensureCardSlot(button: Node, name: string, template: Label | null): Label {
    let n = button.getChildByName(name);
    const created = !n;
    if (!n) { n = new Node(name); button.addChild(n); }
    // Dynamic children inherit the authored card's UI_2D layer; DEFAULT-layer nodes are never rendered.
    n.layer = button.layer;
    let l = n.getComponent(Label);
    if (!l) l = n.addComponent(Label);
    if (!n.getComponent(UITransform)) n.addComponent(UITransform);
    if (created) {
      l.fontSize = 28; l.lineHeight = 38;
      l.color = template?.color ?? Color.WHITE.clone();
      l.horizontalAlign = Label.HorizontalAlign.LEFT; l.verticalAlign = Label.VerticalAlign.TOP;
      l.enableWrapText = false; l.overflow = Label.Overflow.CLAMP;
    }
    return l;
  }

  private showUpgrade(): void {
    const cards: any[] = Array.isArray(this.snap?.cards) ? this.snap.cards : [];
    for (let i = 0; i < 3; i += 1) {
      const node = this.child('UpgradePage', 'CardButton' + i); const c = cards[i];
      if (node) node.active = Boolean(c);
      if (!c || !node) continue;
      const tag = c.tag === 'new' ? '【新】' : c.tag === 'upgrade' ? '【升级】' : '【补给】';
      const display = upgradeCardDisplay(c, this.runHeroId, this.snap);
      const buttonName = 'CardButton' + i;
      const template = node.getChildByName('Label')?.getComponent(Label) ?? null;
      this.setButtonLabel('UpgradePage', buttonName, display.title);
      this.setLabelString(this.ensureCardSlot(node, 'UpgradeTagLabel', template), tag);
      this.setLabelString(this.ensureCardSlot(node, 'UpgradeLevelLabel', template), display.subtitle ?? '');
      this.setLabelString(this.ensureCardSlot(node, 'UpgradeDescLabel', template), display.description ?? '');
      this.setInteractable('UpgradePage', buttonName, true);
    }
    const res = this.snap?.player?.resources ?? {};
    const count = (value: unknown): number => Math.max(0, Math.floor(Number(value ?? 0) || 0));
    const rerollCost = count(this.snap?.rerollCost), rerollLeft = count(res.reroll);
    const skipRefund = count(this.snap?.skipRefund), skipLeft = count(res.skip), banishLeft = count(res.banish);
    // Affordance follows the same resource gate as the simulator. A zero-balance
    // control stays readable but muted and non-interactable instead of silently doing nothing.
    const canReroll = rerollLeft >= rerollCost;
    const canSkip = skipLeft > 0;
    this.setButtonLabel('UpgradePage', 'RerollButton', canReroll ? '刷新强化（消耗 ' + rerollCost + '）' : '刷新强化（次数不足）');
    this.setButtonLabel('UpgradePage', 'SkipButton', canSkip ? '跳过（获得 +' + skipRefund + ' 经验）' : '跳过（次数不足）');
    this.setInteractable('UpgradePage', 'RerollButton', canReroll);
    this.setInteractable('UpgradePage', 'SkipButton', canSkip);
    this.setText('UpgradePage', 'Hint', '选择一张强化  ·  可用：刷新 ' + rerollLeft + ' / 跳过 ' + skipLeft + ' / 放逐 ' + banishLeft);
    this.setScreen('Upgrade');
  }

  private onChooseCard(i: number): void {
    const c = this.snap?.cards?.[i]; if (!c || !this.sim) return;
    try { this.sim.chooseCard(c.key); } catch (e) { console.warn('[TimeSurvival] choose card failed', e); this.toast('操作未能完成，请稍后重试。'); return; }
    this.afterAction();
  }

  private onReroll(): void {
    if (!this.sim) return;
    const res = this.snap?.player?.resources ?? {};
    if (Math.max(0, Math.floor(Number(res.reroll ?? 0) || 0)) < Math.max(0, Math.floor(Number(this.snap?.rerollCost ?? 0) || 0))) { this.toast('刷新次数不足'); return; }
    try { this.sim.reroll(); } catch (e) { console.warn('[TimeSurvival] reroll failed', e); this.toast('操作未能完成，请稍后重试。'); return; }
    this.afterAction();
  }

  private onSkip(): void {
    if (!this.sim) return;
    const res = this.snap?.player?.resources ?? {};
    if (Math.max(0, Math.floor(Number(res.skip ?? 0) || 0)) <= 0) { this.toast('跳过次数不足'); return; }
    try { this.sim.skip(); } catch (e) { console.warn('[TimeSurvival] skip failed', e); this.toast('操作未能完成，请稍后重试。'); return; }
    this.afterAction();
  }

  private showChest(): void {
    const cr = this.snap?.chestResult ?? {};
    const lines: string[] = ['宝箱开启！'];
    const chest = chestResultDisplay(cr, this.runHeroId);
    if (chest.evolutions.length) lines.push('进化：' + chest.evolutions.join('、'));
    if (chest.upgrades.length) lines.push('升级：' + chest.upgrades.join('、'));
    if (chest.goldConversions > 0) lines.push('金币：+' + fmtInt(chest.goldConversions));
    for (const extra of chest.extraText) lines.push(extra);
    this.setText('ChestPage', 'Body', lines.join('\n'));
    this.setScreen('Chest');
  }

  private onConfirmChest(): void {
    if (!this.sim) return;
    try { this.sim.confirmChest(); } catch (e) { console.warn('[TimeSurvival] confirm chest failed', e); this.toast('操作未能完成，请稍后重试。'); return; }
    this.afterAction();
  }

  /** DEC-32: reaching the stage duration never settles silently — the player chooses to end or continue endless. */
  private showVictoryChoice(): void {
    if (this.screen !== 'Battle') this.setScreen('Battle');
    const s = this.snap; if (!s) return;
    const offer = s.offer ?? {};
    const p = s.player ?? {};
    this.setPanelText(this.victoryChoice, 'Title', '抵达 20:00 · 试炼完成');
    this.setPanelText(this.victoryChoice, 'Body', [
      '坚持时间  ' + fmtClock(Math.floor(Number(s.time) || 0)),
      '击杀数量  ' + fmtInt(Number(p.kills) || 0),
      '达到等级  Lv.' + String(p.level ?? 1),
      '本局金币  +' + fmtInt(Number(p.gold) || 0),
      '',
      '结束本局：按当前成绩结算并返回。',
      '继续无尽：保留当前构筑继续挑战；无尽模式不再自动通关，倒下后结算。',
    ].join('\n'));
    this.setPanelButton(this.victoryChoice, 'ContinueEndlessButton', '继续无尽试炼', offer.canContinueEndless !== false);
    this.setPanelButton(this.victoryChoice, 'EndRunButton', '结束本局并结算', offer.canEnd !== false);
    if (this.victoryChoice) this.victoryChoice.active = true;
  }

  private continueEndless(): void {
    if (!this.sim || this.snap?.status !== 'victory' || this.snap?.ended === true) return;
    if (this.snap?.offer?.canContinueEndless === false) return;
    try { this.sim.continueEndless(); } catch (e) { console.warn('[TimeSurvival] continue endless failed', e); this.toast('操作未能完成，请稍后重试。'); return; }
    if (this.victoryChoice) this.victoryChoice.active = false;
    this.afterAction();
  }

  private endRun(): void {
    if (!this.sim || this.snap?.status !== 'victory' || this.snap?.ended === true) return;
    if (this.snap?.offer?.canEnd === false) return;
    try { this.sim.endRun(); } catch (e) { console.warn('[TimeSurvival] end run failed', e); this.toast('操作未能完成，请稍后重试。'); return; }
    if (this.victoryChoice) this.victoryChoice.active = false;
    this.afterAction();
  }

  private openPause(): void {
    if (this.screen !== 'Battle' || this.snap?.status !== 'running') return;
    this.joystickReset(); this.setScreen('Pause');
  }

  private resumeBattle(): void {
    if (!this.sim) return;
    this.setScreen('Battle');
    this.refreshHud();
  }

  // ------------------------------------------------------------------ rewarded ads (AD01)
  private setupRewardedAds(): void {
    if (!this.backend || this.adService) return;
    this.adPort = new MockAdPort({ autoPlay: true });
    const be = this.backend;
    const account: any = {
      getSnapshot: () => be.getSnapshot(),
      getPhase: () => be.getPhase(),
      commitExclusive: (commands: any, options: any) => be.commitExclusive(commands, options),
    };
    this.adService = new AdRewardService({ account, adPort: this.adPort, policy: ACCOUNT_POLICY as any });
    this.adUnsub = this.adService.subscribe((view: any) => {
      if (this.adFlowOpen && this.reviveConfirm?.active) this.renderReviveConfirm(view);
    });
  }

  private adReasonText(reason: string | null | undefined): string {
    const map: Record<string, string> = {
      ad_already_redeemed: '本局的复活奖励已经领取',
      ad_daily_limit: '今日激励视频次数已达上限',
      not_ready: '账号尚未就绪，请稍后再试',
      ad_unavailable: '激励视频暂不可用',
      invalid_target: '当前没有可复活的战斗',
      invalid_kind: '广告类型不受支持',
      cancelled: '已取消观看，未发放奖励',
      completed: '观看已完成',
      save_failed: '奖励已看完，但写入存档失败',
      ad_error: '广告加载出现异常',
      attempt_mismatch: '广告回执不匹配，未发放奖励',
      failed: '广告播放失败，未完整观看',
      timeout: '广告播放超时，未完整观看',
      unknown: '广告未确认完整观看',
      previous_save_failed: '先前的存档尚未保存，请重试保存后再来',
      transaction_locked: '另一笔奖励正在保存，请稍后再试',
      invalid_attempt: '广告回执无效',
      expired: '广告回执已过期',
    };
    if (!reason) return '当前未满足观看条件';
    return map[reason] ?? ('广告暂不可用（' + reason + '）');
  }

  /** Renders every phase of the AD01 confirmation/view/save flow. Only a persisted success may revive. */
  private renderReviveConfirm(view: any): void {
    const panel = this.reviveConfirm; if (!panel) return;
    const phase = String(view?.phase ?? 'idle');
    if (phase === 'confirm') {
      this.setPanelText(panel, 'Title', '确认观看「' + adName('AD01') + '」？');
      this.setPanelText(panel, 'Body', '激励视频由你自愿选择观看。\n当前为开发模拟（不产生真实广告请求）：完整观看并经发奖服务写入存档后，才会原地复活。\n每局仅可复活一次；取消或未看完不发奖、不消耗资源。');
      this.setPanelButton(panel, 'ConfirmReviveButton', '确认观看并复活', true);
      this.setPanelButton(panel, 'CancelReviveButton', '取消', true);
    } else if (phase === 'loading' || phase === 'playing') {
      this.setPanelText(panel, 'Title', '正在播放激励视频…');
      this.setPanelText(panel, 'Body', '开发模拟广告播放中。\n请等待完整观看回执；只有回执完成且奖励保存成功，才会原地复活。\n中途取消或播放失败不会发放任何奖励。');
      this.setPanelButton(panel, 'ConfirmReviveButton', '播放中…', false);
      this.setPanelButton(panel, 'CancelReviveButton', '取消观看', true);
    } else if (phase === 'saving') {
      this.setPanelText(panel, 'Title', '正在保存复活奖励…');
      this.setPanelText(panel, 'Body', '视频已完整观看，正在把复活奖励写入存档。\n此阶段不会重复播放广告；保存成功前不会复活。');
      this.setPanelButton(panel, 'ConfirmReviveButton', '保存中…', false);
      this.setPanelButton(panel, 'CancelReviveButton', '请稍候', false);
    } else if (phase === 'save-failed') {
      this.setPanelText(panel, 'Title', '奖励保存失败 · 尚未复活');
      this.setPanelText(panel, 'Body', '视频已完整观看，但复活奖励写入存档失败。\n重试保存会复用同一 attemptId，不会重播广告；放弃奖励则不发放、不复活。\n' + friendlyStorageFailureNotice(view?.saveFailure?.message ?? view?.message));
      this.setPanelButton(panel, 'ConfirmReviveButton', '重试保存（不重看广告）', true);
      this.setPanelButton(panel, 'CancelReviveButton', '放弃奖励', true);
    } else if (phase === 'ad-failed') {
      this.setPanelText(panel, 'Title', '未完成观看 · 未发放奖励');
      this.setPanelText(panel, 'Body', '未收到有效的完整观看回执：' + this.adReasonText(view?.reason) + '。\n没有扣除任何资源，也没有复活。\n可以重试观看一条新的广告（新的 attemptId），或取消返回。');
      this.setPanelButton(panel, 'ConfirmReviveButton', '重试观看广告', true);
      this.setPanelButton(panel, 'CancelReviveButton', '取消', true);
    }
  }

  /** MD09 → explicit confirmation → AdRewardService eligibility check. No reward is granted just by opening. */
  private onRevive(): void {
    if (!this.sim || this.snap?.status !== 'dead-offer') return;
    if (this.snap?.adReviveAvailable === false) { this.toast('本局复活机会已用尽'); return; }
    if (!this.adService || !this.backend) { this.toast('广告服务尚未就绪，请稍后重试'); return; }
    this.adRunToken += 1;
    const view = this.adService.open('AD01', this.runId);
    if (view.phase !== 'confirm' || !view.eligible) {
      this.toast('无法观看复活广告：' + this.adReasonText(view.reason));
      if (view.reason === 'ad_already_redeemed') this.setPanelButton(this.deathPanel, 'ReviveButton', '复活机会已用尽', false);
      return;
    }
    this.adFlowOpen = true;
    if (this.deathPanel) this.deathPanel.active = false;
    if (this.reviveConfirm) this.reviveConfirm.active = true;
    this.renderReviveConfirm(view);
  }

  private onConfirmRevive(): void {
    if (!this.sim || !this.adService || !this.adFlowOpen || this.adConfirmBusy) return;
    if (this.snap?.status !== 'dead-offer') return;
    const view = this.adService.getView();
    let pending: Promise<any> | null = null;
    this.adConfirmBusy = true;
    const token = this.adRunToken;
    try {
      if (view.phase === 'confirm') pending = this.adService.confirm();
      else if (view.phase === 'ad-failed') pending = this.adService.retryAd();
      else if (view.phase === 'save-failed') pending = this.adService.retrySave();
      else { this.adConfirmBusy = false; return; }
    } catch (e) { console.warn('[TimeSurvival] ad confirm start failed', e); this.adConfirmBusy = false; this.toast('广告流程暂时无法继续，请稍后重试。'); return; }
    this.renderReviveConfirm(this.adService.getView());
    void pending.then((res: any) => {
      if (this.disposed || token !== this.adRunToken) return;
      this.adConfirmBusy = false;
      if (!this.adFlowOpen) return;
      const v = this.adService!.getView();
      if ((res && res.ok) || v.phase === 'success') { this.finishAdRevive(); return; }
      if (v.phase === 'ad-failed' || v.phase === 'save-failed') {
        this.renderReviveConfirm(v);
        this.toast(v.phase === 'ad-failed' ? '未完整观看，未发放复活奖励' : '奖励保存失败，可重试保存');
        return;
      }
      this.adFlowOpen = false;
      if (this.reviveConfirm) this.reviveConfirm.active = false;
      this.routeFromStatus();
    }).catch((e: any) => {
      if (this.disposed || token !== this.adRunToken) return;
      this.adConfirmBusy = false;
      console.warn('[TimeSurvival] ad confirm failed', e);
      this.toast('广告流程暂时无法继续，请稍后重试。');
      const v = this.adService?.getView();
      if (v) this.renderReviveConfirm(v);
    });
  }

  /** Called only after AdRewardService confirms the reward was persisted. */
  private finishAdRevive(): void {
    this.adRunToken += 1;
    this.adFlowOpen = false;
    this.adConfirmBusy = false;
    try { this.adService?.close(); } catch (_e) { /* reset view after persisted reward */ }
    if (this.reviveConfirm) this.reviveConfirm.active = false;
    if (this.deathPanel) this.deathPanel.active = false;
    if (!this.sim || this.snap?.status !== 'dead-offer') { this.routeFromStatus(); return; }
    try { this.sim.applyAdRevive(); } catch (e) { console.warn('[TimeSurvival] revive failed', e); this.toast('复活暂时未能完成，请稍后重试。'); return; }
    this.toast('复活成功 · 奖励已保存');
    this.afterAction();
  }

  private onCancelRevive(): void {
    this.adRunToken += 1;
    this.adFlowOpen = false;
    this.adConfirmBusy = false;
    const svc = this.adService;
    if (svc) {
      const phase = svc.getView().phase;
      try {
        if (phase === 'save-failed') svc.giveUp();
        else if (phase === 'confirm' || phase === 'loading' || phase === 'playing') svc.cancel();
        else svc.close();
      } catch (_e) { /* cancellation is best effort; reward is never granted here */ }
    }
    if (this.reviveConfirm) this.reviveConfirm.active = false;
    if (this.deathPanel) this.deathPanel.active = false;
    if (this.sim && this.snap?.status === 'dead-offer') this.routeFromStatus();
  }

  private onGiveUpDeathOffer(): void {
    if (!this.sim || this.snap?.status !== 'dead-offer') return;
    this.adRunToken += 1;
    this.adFlowOpen = false;
    this.adConfirmBusy = false;
    try {
      const phase = this.adService?.getView().phase;
      if (phase === 'confirm' || phase === 'loading' || phase === 'playing') this.adService?.cancel();
      else if (phase !== 'save-failed') this.adService?.close();
    } catch (_e) { /* */ }
    try { this.sim.giveUpDeathOffer(); } catch (e) { console.warn('[TimeSurvival] give up failed', e); this.toast('操作未能完成，请稍后重试。'); return; }
    if (this.deathPanel) this.deathPanel.active = false;
    this.afterAction();
  }

  private abandonRun(): void {
    try { this.backend?.setCombatActive(false); } catch (_e) { /* */ }
    this.sim = null; this.snap = null; this.moveX = 0; this.moveY = 0; this.joyActive = false;
    this.joystickReset();
    this.world?.hide();
    if (this.deathPanel) this.deathPanel.active = false;
    if (this.victoryChoice) this.victoryChoice.active = false;
    if (this.reviveConfirm) this.reviveConfirm.active = false;
    this.resetSettlementState();
  }

  // ------------------------------------------------------------------ settlement
  private ingestEvents(s: any): void {
    const evs: any[] = Array.isArray(s?.events) ? s.events : [];
    for (const ev of evs) {
      this.runEvents.push(ev); if (this.runEvents.length > 600) this.runEvents.shift();
      const type = String(ev.type ?? ''); const key = String(ev.key ?? '');
      if (type === 'enemy-death' || type === 'elite-death') { if (key) this.runTrackerEvents.push({ kind: 'enemy_killed', enemyId: key }); }
      else if (type === 'boss-death' && key) { this.runTrackerEvents.push({ kind: 'enemy_killed', enemyId: key }, { kind: 'boss_defeated', stageId: this.runStageId, bossId: key, beforeD: Number(s.time) < Number(s.duration ?? 1200) - 0.001 }); }
      else if (type === 'evolve' && key) this.runTrackerEvents.push({ kind: 'weapon_evolved', weaponId: key });
      else if (type === 'player-hit') this.runTrackerEvents.push({ kind: 'damage_taken', source: 'enemy_damage' });
      else if (type === 'revive') this.runTrackerEvents.push({ kind: 'revived', source: key === 'AD01' ? 'AD01' : 'ATTR_REVIVAL' });
      else if (type === 'chest' && /^CHEST0[12]$/.test(key)) this.runTrackerEvents.push({ kind: 'chest_opened', chestId: key });
    }
  }

  private resetSettlementState(): void {
    this.settlementInFlight = false;
    this.settlementFailed = false;
    this.settlementSaved = false;
    this.settlementQueued = false;
    this.settlementCommands = null;
    this.settlementMutationId = '';
    this.settlementMessage = '';
    this.finishing = false;
  }

  /**
   * Builds the settlement command batch exactly once, then tracks the real asynchronous
   * persistence result. While saving/failed the same run (sim + snapshot + batch) is kept;
   * a failed save never discards the run and can only be retried with the same mutationId.
   */
  private finishRun(): void {
    if (this.settlementInFlight || this.settlementSaved || this.settlementFailed) return;
    const s = this.snap; const r = s?.result; if (!r) return;
    if (this.deathPanel) this.deathPanel.active = false;
    if (this.victoryChoice) this.victoryChoice.active = false;
    if (this.reviveConfirm) this.reviveConfirm.active = false;
    if (!this.settlementCommands) {
      try { this.audio?.emit(r.outcome === 'victory' ? 'STG_VICTORY' : 'STG_DEFEAT'); } catch (_e) { /* */ }
      const outcome = r.outcome === 'victory' ? 'clear' : 'failed';
      const runtime = getMetaRuntime(); const account = this.snapshot(); const unlockedAt = Date.now();
      const stageId = String(r.stageId ?? this.runStageId); const heroId = String(r.heroId ?? this.runHeroId);
      let settlement: any = null;
      try {
        const tracker = runtime.createRunTracker({ runId: this.runId, stageId, heroId });
        const context = { account, unlockedAt };
        for (const ev of this.runTrackerEvents) { try { tracker.apply(ev, context); } catch (_e) { /* individual event failures are non-fatal */ } }
        const weapons = ((s.player?.weapons ?? []) as any[]).map((w: any) => ({ weaponId: String(w.id), form: String(w.id).startsWith('WE') ? 'evolved' : 'base', level: Math.max(0, Number(w.level ?? 0)) }));
        const passives = ((s.player?.passives ?? []) as any[]).map((p: any) => ({ passiveId: String(p.id), level: Math.max(0, Number(p.level ?? 0)) }));
        try { tracker.apply({ kind: 'loadout_changed', weapons, passives } as any, context); } catch (_e) { /* */ }
        try { tracker.apply({ kind: 'time_reached', seconds: Math.max(0, Number(r.timeSurvived ?? 0)) } as any, context); } catch (_e) { /* */ }
        settlement = tracker.settle({ outcome, earnedGold: Math.max(0, Math.floor(r.earnedGold ?? 0)), unlockedAt, account, hp: Number(s.player?.hp ?? 0), maxHp: Math.max(1, Number(s.player?.maxHp ?? 1)) } as any);
      } catch (e) { console.warn('[TimeSurvival] settlement tracking failed: ' + errText(e)); }
      this.lastResult = r;
      this.settlementMutationId = 'settle-' + this.runId;
      this.lastNewUnlocks = settlement && settlement.ok && Array.isArray(settlement.newUnlocks) ? settlement.newUnlocks : [];
      if (settlement && settlement.ok && Array.isArray(settlement.commands)) {
        this.settlementCommands = settlement.commands;
      } else {
        this.settlementFailed = true;
        this.settlementMessage = String(settlement?.message ?? '结算规则未能生成可保存记录');
        this.joystickReset();
        this.showSettlement(r);
        return;
      }
    }
    this.settlementInFlight = true;
    this.settlementFailed = false;
    this.settlementSaved = false;
    this.settlementQueued = false;
    this.settlementMessage = '正在保存结算…';
    this.joystickReset();
    this.showSettlement(r);
    this.submitSettlementBatch();
  }

  private submitSettlementBatch(): void {
    const be = this.backend; const cmds = this.settlementCommands;
    if (!be || !cmds) { this.handleSettlementFailure('缺少可保存的结算记录'); return; }
    this.settlementInFlight = true;
    this.settlementFailed = false;
    this.settlementMessage = '正在保存结算…';
    this.showSettlement(this.lastResult);
    this.settlementQueued = true;
    let res: any;
    try { res = be.submit(cmds as any, { mutationId: this.settlementMutationId }); }
    catch (e) { this.settlementQueued = false; this.handleSettlementFailure(errText(e)); return; }
    if (!res || !res.ok) { this.settlementQueued = false; this.handleSettlementFailure(String(res?.message ?? '结算提交被拒绝')); return; }
    const st = be.getSaveStatus();
    if (st.phase === 'clean') this.handleSettlementSaved();
    else if (st.phase === 'failed') this.handleSettlementFailure(st.failure?.message ?? '无法写入本机存档');
    // pending / saving / retrying: wait for onSaveStatus, never mark saved early.
  }

  private onSaveStatus(st: any): void {
    if (!this.settlementInFlight || this.settlementSaved || !st) return;
    const phase = String(st.phase ?? '');
    if (phase === 'clean') { this.handleSettlementSaved(); return; }
    if (phase === 'failed') { this.handleSettlementFailure(String(st.failure?.message ?? '无法写入本机存档')); return; }
    if (this.screen === 'Settlement' && this.settlementQueued) {
      this.settlementMessage = phase === 'retrying' ? '保存失败，正在自动重试…' : phase === 'saving' ? '正在保存结算…' : '等待保存结算…';
      this.showSettlement(this.lastResult);
    }
  }

  private handleSettlementSaved(): void {
    if (this.settlementSaved) return;
    this.settlementSaved = true;
    this.settlementInFlight = false;
    this.settlementQueued = false;
    this.settlementFailed = false;
    this.settlementMessage = '';
    const r = this.lastResult;
    try { this.sim?.markResultSaved(Math.max(0, Math.floor(Number(r?.totalGold ?? r?.earnedGold ?? 0)))); } catch (_e) { /* */ }
    try { this.backend?.setCombatActive(false); } catch (_e) { /* */ }
    this.sim = null;
    this.joystickReset();
    this.showSettlement(r);
    this.toast('结算已保存');
  }

  private handleSettlementFailure(message: string): void {
    if (this.settlementSaved) return;
    this.settlementFailed = true;
    this.settlementInFlight = false;
    this.settlementMessage = message || '无法写入本机存档';
    try { this.backend?.setCombatActive(false); } catch (_e) { /* */ }
    if (this.lastResult) this.showSettlement(this.lastResult);
  }

  /** Retry the failed head batch through backend.retrySave(); same mutationId, never rebuild/replay rules. */
  private async retrySettlementSave(): Promise<void> {
    if (!this.backend || this.settlementInFlight || this.settlementSaved || !this.settlementCommands) return;
    if (!this.settlementQueued) { this.submitSettlementBatch(); return; }
    this.settlementInFlight = true;
    this.settlementFailed = false;
    this.settlementMessage = '正在重试保存结算…';
    this.showSettlement(this.lastResult);
    try {
      const out: any = await this.backend.retrySave();
      if (this.disposed) return;
      if (out && out.ok && out.saveStatus && out.saveStatus.phase === 'clean') this.handleSettlementSaved();
      else if (this.settlementInFlight) this.handleSettlementFailure(String(out?.saveStatus?.failure?.message ?? '仍无法写入存档，请稍后再试'));
    } catch (e) {
      if (!this.disposed && this.settlementInFlight) this.handleSettlementFailure(errText(e));
    }
  }

  private showSettlement(r: any): void {
    if (!r) return;
    const victory = r.outcome === 'victory';
    const s = this.snapshot();
    const saved = this.settlementSaved;
    const failed = this.settlementFailed;
    const canRetry = failed && Boolean(this.settlementCommands);
    this.setText('SettlementPage', 'Title', victory ? '通关成功' : '挑战失败');
    const lines = [
      '坚持时间  ' + fmtClock(Math.floor(Number(r.timeSurvived ?? 0))),
      '击杀数量  ' + fmtInt(Number(r.kills ?? 0)),
      '达到等级  Lv.' + String(r.level ?? 0),
      '本局获得金币  +' + fmtInt(Number(r.earnedGold ?? 0)),
      '当前持有金币  ' + fmtInt(Number(s.gold ?? r.totalGold ?? 0)),
    ];
    if (this.lastNewUnlocks.length > 0) lines.push('新成就：' + settlementUnlockNames(this.lastNewUnlocks).join('、'));
    if (saved) lines.push('结算已保存。');
    else if (canRetry) lines.push('结算保存失败：' + friendlyStorageFailureNotice(this.settlementMessage) + '\n本局成绩仍保留，请点击“重试保存结算”。');
    else if (failed) lines.push('结算记录生成失败：本局结算暂时无法保存，请返回首页后重试。');
    else lines.push(this.settlementMessage || '正在保存结算…');
    this.setText('SettlementPage', 'Body', lines.join('\n'));
    this.setButtonLabel('SettlementPage', 'RetryButton', '重试保存结算');
    const retry = this.child('SettlementPage', 'RetryButton');
    if (retry) retry.active = canRetry;
    this.setInteractable('SettlementPage', 'RetryButton', canRetry);
    const leaveOk = saved || (failed && !this.settlementCommands);
    this.setInteractable('SettlementPage', 'AgainButton', leaveOk);
    this.setInteractable('SettlementPage', 'HomeButton', leaveOk);
    this.setScreen('Settlement');
    this.world?.hide();
  }

  private onAgain(): void {
    const st = this.runStageId || 'S01'; const hid = this.runHeroId || 'C01';
    this.beginLoading(st, hid);
  }

  // ------------------------------------------------------------------ input / joystick
  private installInput(): void {
    const layer = this.roots.battleLayer;
    layer.on(Node.EventType.TOUCH_START, this.onTouchStart, this);
    layer.on(Node.EventType.TOUCH_MOVE, this.onTouchMove, this);
    layer.on(Node.EventType.TOUCH_END, this.onTouchEnd, this);
    layer.on(Node.EventType.TOUCH_CANCEL, this.onTouchEnd, this);
  }

  private localTouch(e: EventTouch): { x: number; y: number } {
    const ui = e.getUILocation();
    try {
      const ut = this.roots.battleLayer.getComponent(UITransform) as any;
      // UI world coordinates have +y up. Express the touch in the live battle layer's centre-origin space.
      if (ut && typeof ut.convertToNodeSpaceAR === 'function') { const v = ut.convertToNodeSpaceAR(new Vec3(ui.x, ui.y, 0)); return { x: v.x, y: v.y }; }
      const vp = this.viewport ?? readNativeViewport(computeNativeViewport, globalThis);
      return { x: ui.x - vp.width / 2, y: ui.y - vp.height / 2 };
    } catch (_e) { return { x: 0, y: 0 }; }
  }

  private onTouchStart(e: EventTouch): void {
    if (this.screen !== 'Battle' || this.snap?.status !== 'running') return;
    if (this.joyId !== null) return;
    this.joyId = e.getID();
    const p = this.localTouch(e); this.joyOx = p.x; this.joyOy = p.y; this.joyActive = true;
    if (this.joystickRoot) { this.joystickRoot.setPosition(this.joyOx, this.joyOy, 0); this.joystickRoot.active = true; }
    if (this.joystickKnob) this.joystickKnob.setPosition(0, 0, 0);
    this.moveX = 0; this.moveY = 0;
  }

  private onTouchMove(e: EventTouch): void {
    if (this.joyId === null || e.getID() !== this.joyId) return;
    // localTouch() is UI-space (y up); sampleJoystick maps it once to sim space (y down).
    const frame = sampleJoystick({ x: this.joyOx, y: this.joyOy }, this.localTouch(e));
    this.moveX = frame.move.x; this.moveY = frame.move.y;
    if (this.joystickKnob) this.joystickKnob.setPosition(frame.knob.x, frame.knob.y, 0);
  }

  private onTouchEnd(e: EventTouch): void {
    if (this.joyId === null || e.getID() !== this.joyId) return;
    this.joystickReset();
  }

  private joystickReset(): void {
    this.joyId = null; this.joyActive = false; this.moveX = 0; this.moveY = 0;
    if (this.joystickRoot) this.joystickRoot.active = false;
    if (this.joystickKnob) this.joystickKnob.setPosition(0, 0, 0);
  }

  // ------------------------------------------------------------------ frame loop
  update(dt: number): void {
    if (this.disposed || !this.bootDone) return;
    const delta = Math.max(0, Math.min(0.1, dt || 0));
    this.syncToastScope();
    this.toastCtl.setReducedMotion(detectReducedMotion(globalThis as any));
    this.toastCtl.tick(Math.max(0, dt || 0) * 1000);
    this.applyToastVisual();
    if (this.screen === 'Loading') {
      this.loadElapsed += delta * 1000;
      if (!this.loadPrepared && this.loadElapsed >= 40) {
        this.loadPrepared = true;
        try { this.prepareSim(); } catch (e) { console.error('[TimeSurvival] battle init failed', e); this.loadError = '战斗暂时无法开始，请返回后重试。'; }
      }
      if (this.loadElapsed >= 400 && this.loadPrepared) {
        if (this.loadError) {
          this.setText('LoadingPage', 'Title', '载入失败');
          this.setText('LoadingPage', 'Hint', this.loadError + '\n点击返回重新选择。');
          this.loadElapsed = 0; this.loadPrepared = false;
        } else if (this.sim) this.enterBattle();
      }
      this.flushLayout();
      return;
    }
    if (this.screen === 'Battle' && this.sim && this.snap?.status === 'running') {
      this.acc += delta;
      let steps = 0;
      while (this.acc >= FIXED_DT && steps < MAX_STEPS) {
        this.acc -= FIXED_DT; steps += 1; this.statTicks += 1;
        try { this.sim.tick({ x: this.moveX, y: this.moveY }); } catch (e) { console.error('[TimeSurvival] sim tick failed', e); this.toast('战斗出现异常，请稍后重试。'); break; }
        this.snap = this.sim.snapshot();
        this.ingestEvents(this.snap);
        if (this.snap.status !== 'running') break;
      }
      if (this.acc > FIXED_DT * MAX_STEPS) this.acc = 0;
      if (this.snap.status !== 'running') { this.routeFromStatus(); }
    }
    if (this.screen === 'Battle' || this.screen === 'Upgrade' || this.screen === 'Chest' || this.screen === 'Pause') {
      this.world?.sync(this.snap, true, this.runHeroId);
      this.refreshHud();
    }
    try { this.audio?.tick(); } catch (_e) { /* optional audio */ }
    this.flushLayout();
  }

  /** Create the independent HUD slots and meter nodes once per attached scene. */
  /** Dedicated bottom-most, non-interactive BattleHud scrim (never a Button or input blocker). */
  private ensureHudBackdrop(): Node | null {
    const hud = this.page('BattleHud'); if (!hud) return null;
    let n = hud.getChildByName('HudBackdrop');
    if (!n) {
      n = new Node('HudBackdrop');
      const layer = (hud as any).layer; if (layer !== undefined) (n as any).layer = layer;
      hud.addChild(n);
    }
    try { if ((hud as any).layer !== undefined) (n as any).layer = (hud as any).layer; } catch (_e) { /* test doubles */ }
    if (!n.getComponent(UITransform)) n.addComponent(UITransform);
    const kids: any = (hud as any).children;
    if (Array.isArray(kids) && kids[0] !== n && typeof (n as any).setSiblingIndex === 'function') {
      try { (n as any).setSiblingIndex(0); } catch (_e) { /* test doubles */ }
    }
    // If created after a layout pass, adopt its recorded plan immediately.
    const plan: any = (hud as any).__hudBackdropPlan; const vp = this.viewport; const u = n.getComponent(UITransform);
    if (plan && vp && u) {
      const w = Math.max(0, Number(plan.width) || 0), h = Math.max(0, Number(plan.height) || 0);
      u.setContentSize(w, h);
      try { n.setPosition((Number(plan.x) || 0) + w / 2 - vp.width / 2, vp.height / 2 - ((Number(plan.y) || 0) + h / 2), 0); (n as any).active = h > 0; } catch (_e) { /* test doubles */ }
    }
    return n;
  }

  /** Opaque-enough deep scrim below all HUD siblings; non-interactive Graphics only. */
  private paintHudBackdrop(): void {
    const hud = this.page('BattleHud'); if (!hud) return;
    const n = hud.getChildByName('HudBackdrop'); if (!n) return;
    const u = n.getComponent(UITransform); const g = n.getComponent(Graphics) ?? n.addComponent(Graphics); if (!g) return;
    g.clear(); if (!u) return;
    const w = Number(u.contentSize?.width ?? 0), h = Number(u.contentSize?.height ?? 0);
    if (!(w > 0) || !(h > 0)) return;
    g.fillColor = new Color(8, 12, 16, HUD_BACKDROP_ALPHA);
    g.rect(-w / 2, -h / 2, w, h); g.fill();
  }

  private ensureHudNodes(): void {
    if (this.hudNodesReady) return; const hud = this.page('BattleHud'); if (!hud) return;
    this.ensureHudBackdrop();
    const layer = (hud as any).layer;
    const ensure = (name: string, kind: 'label' | 'bar'): Node => {
      let n = hud.getChildByName(name);
      if (!n) { n = new Node(name); if (layer !== undefined) n.layer = layer; hud.addChild(n); }
      if (!n.getComponent(UITransform)) n.addComponent(UITransform);
      if (kind === 'label' && !n.getComponent(Label)) n.addComponent(Label);
      if (kind === 'bar' && !n.getComponent(Graphics)) n.addComponent(Graphics);
      return n;
    };
    for (let i = 0; i < HUD_WEAPON_SLOTS; i += 1) ensure('HudWeaponSlot' + i + 'Label', 'label');
    for (let i = 0; i < HUD_PASSIVE_SLOTS; i += 1) ensure('HudPassiveSlot' + i + 'Label', 'label');
    ensure('HudHpBar', 'bar'); ensure('HudXpBar', 'bar');
    this.hudNodesReady = true;
  }

  private setHudBarRatio(name: string, ratio: number): void {
    const n = this.child('BattleHud', name); if (!n) return;
    const next = Math.max(0, Math.min(1, Number.isFinite(ratio) ? ratio : 0));
    if ((n as any).__hudBarRatio === next) return;
    (n as any).__hudBarRatio = next; this.layoutDirty = true;
  }

  /** Draw live HP/XP meters into their own Graphics nodes (never into labels). */
  private paintHudBars(): void {
    const hud = this.page('BattleHud'); if (!hud) return;
    const bars: Array<[string, number, number, number]> = [['HudHpBar', 196, 76, 72], ['HudXpBar', 214, 158, 72]];
    for (const [name, r, g, b] of bars) {
      const n = hud.getChildByName(name); if (!n) continue; const u = n.getComponent(UITransform); const gfx = n.getComponent(Graphics); if (!u || !gfx) continue;
      const w = u.contentSize.width, h = u.contentSize.height; if (!(w > 0) || !(h > 0)) continue;
      const ratio = Math.max(0, Math.min(1, Number((n as any).__hudBarRatio) || 0));
      try {
        gfx.clear(); gfx.fillColor = new Color(24, 33, 43, 230); gfx.roundRect(-w / 2, -h / 2, w, h, h / 2); gfx.fill();
        const fw = w * ratio; if (fw > 0.5) { gfx.fillColor = new Color(r, g, b, 245); gfx.roundRect(-w / 2, -h / 2, fw, h, Math.min(h / 2, fw / 2)); gfx.fill(); }
      } catch (_e) { /* headless doubles need no rasterizer */ }
    }
  }

  private syncHudIcon(slot: string, node: Node, frame: string): void {
    if (this.hudIconKeys[slot] === frame || !this.skin) return;
    try { this.skin.setNodeIcon(node, frame, { role: 'hud-' + slot, size: 32 }); } catch (_e) { return; }
    this.hudIconKeys[slot] = frame; this.layoutDirty = true;
  }

  /** Five weapon and four passive slots are individual icon + name/level Labels; never one concatenated summary. */
  private syncHudSlots(p: any): void {
    const groups: Array<{ kind: 'weapon' | 'passive'; items: any[]; count: number; prefix: string; nameOf: (id: string) => string }> = [
      { kind: 'weapon', items: Array.isArray(p.weapons) ? p.weapons : [], count: HUD_WEAPON_SLOTS, prefix: 'HudWeaponSlot', nameOf: (id: string) => weaponNameForHero(id, this.runHeroId) },
      { kind: 'passive', items: Array.isArray(p.passives) ? p.passives : [], count: HUD_PASSIVE_SLOTS, prefix: 'HudPassiveSlot', nameOf: (id: string) => passiveName(id) },
    ];
    for (const group of groups) {
      const views = buildHudSlotViews(group.kind, group.items, group.count, group.nameOf);
      for (const view of views) {
        const node = this.child('BattleHud', group.prefix + view.index + 'Label'); if (!node) continue;
        const slot = group.prefix + view.index; const key = view.text + '|' + (view.empty ? '1' : '0');
        if (this.hudSlotKeys[slot] !== key) {
          this.hudSlotKeys[slot] = key; const l = node.getComponent(Label);
          this.setLabelString(l, view.text);
          if (l && (l as any).color) { try { l.color = view.empty ? new Color(142, 154, 168, 210) : new Color(242, 234, 214, 255); } catch (_e) { /* doubles */ } }
        }
        this.syncHudIcon(slot, node, view.iconFrame);
      }
    }
  }

  private refreshHud(): void {
    const s = this.snap; if (!s || !s.player) return; const p = s.player;
    this.ensureHudNodes();
    this.setText('BattleHud', 'HpLabel', '生命 ' + Math.max(0, Math.ceil(Number(p.hp) || 0)) + ' / ' + Math.ceil(Number(p.maxHp) || 0));
    this.setText('BattleHud', 'TimerLabel', fmtClock(Math.floor(Number(s.time) || 0)));
    this.setText('BattleHud', 'KillsLabel', '击杀 ' + fmtInt(Number(p.kills) || 0));
    this.setText('BattleHud', 'LevelLabel', 'Lv.' + String(p.level ?? 1) + '  ·  经验 ' + Math.floor(Number(p.xp) || 0) + '/' + Math.floor(Number(p.xpNeed) || 0));
    this.setText('BattleHud', 'GoldLabel', '金币 ' + fmtInt(Number(p.gold) || 0));
    // Retire the authored single-string summary node; the five slot Labels and icons replace it.
    const legacy = this.child('BattleHud', 'WeaponLabel');
    if (legacy && legacy.active) { legacy.active = false; this.layoutDirty = true; }
    const announce = nativeAnnouncementText(s.announcement); const annNode = this.child('BattleHud', 'AnnounceLabel');
    if (annNode) { const want = Boolean(announce); if (annNode.active !== want) { annNode.active = want; this.layoutDirty = true; } }
    this.setText('BattleHud', 'AnnounceLabel', announce);
    this.syncHudSlots(p);
    const maxHp = Number(p.maxHp) || 0; this.setHudBarRatio('HudHpBar', maxHp > 0 ? (Number(p.hp) || 0) / maxHp : 0);
    const need = Number(p.xpNeed) || 0; this.setHudBarRatio('HudXpBar', need > 0 ? (Number(p.xp) || 0) / need : 0);
  }

  // ------------------------------------------------------------------ dev hook (QA)
  private devState(): any {
    const s = this.snapshot(); const p = this.snap?.player ?? null;
    const victoryOn = Boolean(this.victoryChoice?.active);
    const reviveConfirmOn = Boolean(this.reviveConfirm?.active);
    const auxModalOn = this.screen === 'Aux' && Boolean(this.auxHost?.getChildByName('AuxModal')?.active);
    const uiId = this.screen === 'Aux' ? (AUX_PAGE_UI[this.auxPage ?? ''] ?? 'UI06') : (UI_SCREEN[this.screen as MainScreen] ?? 'UI01');
    const viewport = this.viewport ? { ...this.viewport } : { ...readNativeViewport(computeNativeViewport, globalThis) };
    const tv = this.toastCtl.getVisual();
    const toastRect = tv.visible ? { x: viewport.width / 2 + tv.x - tv.width / 2, y: viewport.height / 2 - tv.y - tv.height / 2, w: tv.width, h: tv.height, opacity: tv.opacity, phase: tv.phase, offsetY: tv.offsetY } : null;
    const hudNode = this.page('BattleHud'); const hudPlan: any = (hudNode as any)?.__hudBackdropPlan ?? null;
    const hudScrim = hudNode?.getChildByName('HudBackdrop') ?? null;
    const hudBackdrop = hudNode && hudPlan && hudScrim ? {
      ...hudPlan, siblingIndex: Array.isArray(hudNode.children) ? hudNode.children.indexOf(hudScrim) : -1,
      nodeActive: Boolean(hudScrim.active), layer: (hudScrim as any).layer ?? null,
      hasButton: Boolean(hudScrim.getComponent(Button)), hasGraphics: Boolean(hudScrim.getComponent(Graphics)),
    } : null;
    return {
      bootDone: this.bootDone, ready: this.ready, ui: uiId, mode: 'native', simAlive: Boolean(this.sim),
      auxOpen: Boolean(this.aux?.isOpen()), auxPage: this.auxPage, auxModal: auxModalOn,
      modal: this.deathPanel?.active ? 'MD09' : reviveConfirmOn ? 'AD01_CONFIRM' : victoryOn ? 'VICTORY_CHOICE' : auxModalOn ? 'AUX_MODAL' : null, modalVariant: null,
      victoryChoice: victoryOn, reviveConfirm: reviveConfirmOn, runMode: this.snap?.mode ?? null,
      offer: this.snap?.offer ? { ...this.snap.offer } : null,
      phase: this.phase(), runStatus: this.snap?.status ?? null, time: Number(this.snap?.time ?? 0), enemies: this.snap?.enemies?.length ?? 0,
      player: p ? { hp: p.hp, maxHp: p.maxHp, x: p.x, y: p.y, level: p.level } : null,
      gold: Number(s.gold ?? 0), level: p?.level ?? 0, kills: p?.kills ?? 0, achCount: Object.keys(s.achievements ?? {}).length,
      error: this.fatalError, stack: '', savePhase: this.backend?.getSaveStatus().phase ?? 'clean', save: this.backend?.getSaveStatus() ?? null,
      audio: null, deathOffer: Boolean(this.deathPanel?.active || reviveConfirmOn), adState: this.adService ? this.adService.getView() : null, chest: this.snap?.status === 'chest', cards: this.snap?.cards?.length ?? 0,
      loading: this.screen === 'Loading', toast: this.toastText, toastState: this.toastCtl.getDebugState(), toastRect, settings: settingsOrDefaults(s), revision: this.backend?.getPersistedRevision() ?? 0,
      viewport, stageId: this.runStageId, heroId: this.runHeroId, appVersion: '0.19.0-native', screen: this.screen,
      scene: this.sceneKey, sceneKey: this.sceneKey, transitioning: this.transitioning, pendingScene: this.pendingSceneKey, nativePages: Object.keys(this.pages).filter((k) => Boolean(this.pages[k])),
      nativeSkin: this.skin ? this.skin.stats() : null,
      hudBackdrop,
      graphics: this.graphicsDebug(),
    };
  }

  private graphicsDebug(): any {
    return { mode: 'cocos', scene: this.sceneKey, atlasReady: Boolean(this.atlas?.ready), atlasFrames: this.atlas?.size() ?? 0, missing: this.atlas?.missingIds() ?? [], world: this.world?.stats ?? null, fx: this.world?.fxStats ?? null, skin: this.skin ? this.skin.stats() : null };
  }

  private hitRegions(): any[] {
    const out: any[] = [];
    const vp = this.viewport ?? computeNativeViewport();
    const push = (n: Node, stop: Node, aux: boolean): void => {
      if (!n.activeInHierarchy) return;
      const ui = n.getComponent(UITransform); if (!ui) return;
      let wx = 0; let wy = 0; let ax = 1; let ay = 1; let cur: Node | null = n;
      while (cur && cur !== stop) { wx += cur.position.x * ax; wy += cur.position.y * ay; ax *= cur.scale.x; ay *= cur.scale.y; cur = cur.parent; }
      const w = ui.contentSize.width * Math.abs(ax); const h = ui.contentSize.height * Math.abs(ay);
      const cx = vp.width / 2 + wx; const cy = vp.height / 2 - wy;
      const parts: string[] = []; let pp: Node | null = n;
      while (pp && pp !== stop) { parts.unshift(pp.name); pp = pp.parent; }
      const region: any = { id: n.name, path: parts.join('/'), x: cx - w / 2, y: cy - h / 2, w, h, cx, cy };
      if (aux) region.aux = true;
      out.push(region);
    };
    const collect = (root: Node, stop: Node, aux: boolean): void => {
      const walk = (n: Node): void => {
        if (!n.activeInHierarchy) return;
        if (n !== root && n.getComponent(Button)) push(n, stop, aux);
        for (const ch of n.children) walk(ch);
      };
      walk(root);
    };
    if (this.screen === 'Aux') {
      if (this.auxHost) {
        const auxModal = this.auxHost.getChildByName('AuxModal');
        if (auxModal && auxModal.activeInHierarchy) { collect(auxModal, this.auxHost, true); return out; }
        for (const child of this.auxHost.children) {
          if (child.activeInHierarchy && AUX_PANEL_NAMES.indexOf(child.name) >= 0) collect(child, this.auxHost, true);
        }
      }
      return out;
    }
    const page = this.page(PAGE_NAMES[this.screen as MainScreen]); if (!page) return out;
    const mainModalOn = Boolean(this.deathPanel?.activeInHierarchy || this.victoryChoice?.activeInHierarchy || this.reviveConfirm?.activeInHierarchy);
    if (!mainModalOn) { for (const c of page.children) { if (c.activeInHierarchy && c.getComponent(Button)) push(c, page, false); } }
    for (const panel of [this.deathPanel, this.victoryChoice, this.reviveConfirm]) {
      if (!panel || !panel.activeInHierarchy) continue;
      for (const c of panel.children) { if (c.activeInHierarchy && c.getComponent(Button)) push(c, panel, false); }
    }
    return out;
  }

  private installDevHook(): void {
    const self = this;
    const hook: any = {
      version: 1,
      getState: () => self.devState(),
      getHitRegions: () => self.hitRegions(),
      getObservation: () => self.snap ? JSON.parse(JSON.stringify(self.snap)) : null,
      startSolo: (stageId?: string, heroId?: string) => self.devStartSolo(stageId, heroId),
      devXp: (n: number) => self.devSim('debugGrantXp', [n]),
      devSetTime: (n: number) => self.devSim('debugSetTime', [n]),
      devSpawnEnemy: (typeId: string, x?: number, y?: number, opts?: any) => self.devSim('debugSpawnEnemy', [typeId, x, y, opts]),
      devSpawnChest: (kind: string) => self.devSim('debugSpawnChest', [kind]),
      devKillAll: () => self.devSim('debugKillAllEnemies', []),
      devGodMode: (on: boolean) => self.devSim('debugGodMode', [on]),
      devSetSpawning: (on: boolean) => self.devSim('debugSetSpawning', [on]),
      devSetPlayerPos: (x: number, y: number) => self.devSim('debugSetPlayerPos', [x, y]),
      devSaveFail: (on: boolean) => { if (self.backend) self.backend.devFaults.saveFail = Boolean(on); return { ok: true, state: self.devState() }; },
      devAdAuto: (on: boolean) => { if (self.adPort) self.adPort.autoPlay = Boolean(on); return { ok: Boolean(self.adPort), autoPlay: self.adPort ? self.adPort.autoPlay : null }; },
      devAdEnqueue: (outcome: string) => { if (!self.adPort) return { ok: false }; self.adPort.enqueue(outcome as any); return { ok: true, pending: self.adPort.pendingCount() }; },
      devAdPending: () => self.adPort ? self.adPort.pendingCount() : 0,
      devAdResolve: (outcome: string) => self.adPort ? self.adPort.resolvePending({ outcome: outcome as any }) : false,
      devAdCalls: () => self.adPort ? self.adPort.calls.map((c: any) => ({ attemptId: c.attemptId, adKind: c.adKind, targetId: c.targetId })) : [],
      getDebug: () => ({ devMock: true, faults: self.backend?.devFaults ?? null, save: self.backend?.getSaveStatus() ?? null, revision: self.backend?.getPersistedRevision() ?? 0, adFlow: self.adService ? self.adService.getView() : null, adPort: self.adPort ? { autoPlay: self.adPort.autoPlay, pending: self.adPort.pendingCount(), calls: self.adPort.calls.length } : null, graphics: self.graphicsDebug() }),
      getGraphicsDebug: () => self.graphicsDebug(),
    };
    try { (globalThis as any).__TIME_SURVIVAL__ = hook; } catch (_e) { /* */ }
  }

  private devSim(method: string, args: any[]): any {
    if (!this.sim) return this.devState();
    try {
      if (typeof this.sim[method] !== 'function') return { ok: false, error: 'missing sim debug method ' + method, state: this.devState() };
      const out = this.sim[method](...args);
      this.snap = this.sim.snapshot(); this.ingestEvents(this.snap); this.routeFromStatus(); this.refreshHud(); this.world?.sync(this.snap, true, this.runHeroId);
      return { ok: true, result: out ?? null, state: this.devState() };
    } catch (e) { return { ok: false, error: errText(e), state: this.devState() }; }
  }

  private devStartSolo(stageId?: string, heroId?: string): boolean {
    try {
      if (!this.backend) return false;
      if (this.backend.getPhase() === 'onboarding') { this.backend.submit([{ type: 'SET_SETTING', key: 'onboarded', value: true } as any]); this.backend.enterReady(); }
      this.ready = true;
      const s = this.snapshot();
      const st = stageId || vm.currentStage(s); const hid = heroId || this.selectedHeroId || vm.defaultHeroSelection(s, st) || 'C01';
      this.selectedStageId = st; this.selectedHeroId = hid; this.pendingStageId = st; this.pendingHeroId = hid;
      this.prepareSim(); this.enterBattle(); return true;
    } catch (e) { this.toast('startSolo failed: ' + errText(e)); return false; }
  }

  // ------------------------------------------------------------------ teardown
  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    try { this.cleanupSceneBindings(this.roots); this.attached = false; } catch (_e) { /* */ }
    try { const g = globalThis as any; if (this.resizeHandler && typeof g.removeEventListener === 'function') g.removeEventListener('resize', this.resizeHandler); if (this.resizeHandler && g.visualViewport && typeof g.visualViewport.removeEventListener === 'function') g.visualViewport.removeEventListener('resize', this.resizeHandler); } catch (_e) { /* */ }
    try { this.pendingDisplayNames?.cancel(); } catch (_e) { /* teardown must not throw */ }
    this.pendingDisplayNames = null;
    try { (globalThis as any).__TIME_SURVIVAL__ = undefined; } catch (_e) { /* */ }
    try { this.aux?.dispose(); } catch (_e) { /* */ }
    this.aux = null;
    try { this.adUnsub?.(); } catch (_e) { /* */ }
    this.adUnsub = null;
    try { this.saveUnsub?.(); } catch (_e) { /* */ }
    this.saveUnsub = null;
    this.adFlowOpen = false; this.adConfirmBusy = false;
    try { this.adService?.close(); } catch (_e) { /* */ }
    try { this.backend?.setCombatActive(false); } catch (_e) { /* */ }
    try { this.sim = null; this.snap = null; } catch (_e) { /* */ }
    try { (this.roots.battleLayer as any).off(Node.EventType.TOUCH_START, this.onTouchStart, this); } catch (_e) { /* */ }
    try { (this.roots.battleLayer as any).off(Node.EventType.TOUCH_MOVE, this.onTouchMove, this); } catch (_e) { /* */ }
    try { (this.roots.battleLayer as any).off(Node.EventType.TOUCH_END, this.onTouchEnd, this); } catch (_e) { /* */ }
    try { (this.roots.battleLayer as any).off(Node.EventType.TOUCH_CANCEL, this.onTouchEnd, this); } catch (_e) { /* */ }
  }
}

/** Persistent controller shared across real scene loads. State and services survive director.loadScene. */
let sharedNativeApp: NativeApp | null = null;

export function resolveNativeSceneKey(sceneName?: string | null): NativeSceneKey | null {
  const raw = String(sceneName ?? '').trim();
  const short = raw.replace(/Scene$/, '');
  for (const key of NATIVE_SCENE_NAMES) {
    if (key === raw || key.replace(/Scene$/, '') === raw) return key;
  }
  if (short === 'Main' || raw === '' || raw === 'GameHost') return 'BootScene';
  return null;
}

/** Called from GameHost.onLoad: creates the lone app on first load, then attaches the new scene node tree. */
export function acquireNativeApp(roots: NativeRoots, sceneName?: string | null): NativeApp | null {
  const key = resolveNativeSceneKey(sceneName ?? roots.uiLayer?.scene?.name ?? roots.battleLayer?.scene?.name);
  if (!key) { console.warn('[TimeSurvival] unknown native scene: ' + String(sceneName)); return null; }
  if (!sharedNativeApp || sharedNativeApp.isDisposed()) {
    sharedNativeApp = new NativeApp(roots, key);
    sharedNativeApp.attachScene(roots, key);
    void sharedNativeApp.boot().catch((e) => console.error('[TimeSurvival] boot failed', e));
    return sharedNativeApp;
  }
  sharedNativeApp.attachScene(roots, key);
  return sharedNativeApp;
}

/** Called from GameHost.onDestroy during a normal scene switch; never disposes the persistent app. */
export function detachNativeApp(roots: NativeRoots): void {
  if (sharedNativeApp) sharedNativeApp.detachScene(roots);
}

export function getSharedNativeApp(): NativeApp | null { return sharedNativeApp; }

/** Explicit full teardown for tests/preview reloads, not used during screen transitions. */
export function disposeSharedNativeApp(): void {
  if (sharedNativeApp) { sharedNativeApp.dispose(); sharedNativeApp = null; }
}
