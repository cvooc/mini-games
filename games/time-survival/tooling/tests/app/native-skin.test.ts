import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it, vi } from 'vitest';

const cc = vi.hoisted(() => {
  class FakeColor {
    r: number; g: number; b: number; a: number;
    constructor(r = 0, g = 0, b = 0, a = 255) { this.r = r; this.g = g; this.b = b; this.a = a; }
  }
  class FakeRect {
    x: number; y: number; width: number; height: number;
    constructor(x = 0, y = 0, width = 0, height = 0) { this.x = x; this.y = y; this.width = width; this.height = height; }
  }
  class FakeSize {
    width: number; height: number;
    constructor(width = 0, height = 0) { this.width = width; this.height = height; }
  }
  class FakeVec2 {
    x: number; y: number;
    constructor(x = 0, y = 0) { this.x = x; this.y = y; }
  }
  class FakeTexture2D {
    static Filter = { NEAREST: 0 };
    image: unknown = null;
    minFilter = 0; magFilter = 0;
    setFilters(min: number, mag: number) { this.minFilter = min; this.magFilter = mag; }
  }
  class FakeSpriteFrame {
    texture: FakeTexture2D | null = null;
    rect: FakeRect | null = null;
    originalSize: FakeSize | null = null;
    offset: FakeVec2 | null = null;
    packable = true;
  }
  class FakeUITransform {
    node: FakeNode | null = null;
    width = 0; height = 0; anchorX = 0.5; anchorY = 0.5;
    setContentSize(w: number, h: number) { this.width = w; this.height = h; }
    setAnchorPoint(x: number, y: number) { this.anchorX = x; this.anchorY = y; }
  }
  class FakeSprite {
    static SizeMode = { CUSTOM: 0 };
    static Type = { SIMPLE: 0 };
    node: FakeNode | null = null;
    spriteFrame: unknown = null;
    sizeMode = 0; type = 0; color: FakeColor | null = null;
  }
  class FakeLabel { string = ''; }
  class FakeNode {
    name: string; parent: FakeNode | null = null; children: FakeNode[] = [];
    active = true; destroyed = false; components: unknown[] = [];
    position = { x: 0, y: 0, z: 0 };
    // Real Cocos new Node() starts on DEFAULT (1<<30), while authored scene nodes
    // and the Canvas camera live on UI_2D (1<<25). Model that difference explicitly.
    layer: number;
    constructor(name = 'Node', layer = 1073741824) { this.name = name; this.layer = layer; }
    addChild(child: FakeNode) {
      if (child.parent) child.removeFromParent();
      child.parent = this; this.children.push(child); return child;
    }
    addComponent(Ctor: new () => unknown) {
      let found = this.components.find((c) => c instanceof Ctor);
      if (!found) { found = new Ctor(); (found as { node?: unknown }).node = this; this.components.push(found); }
      return found;
    }
    getComponent(Ctor: new () => unknown) { return this.components.find((c) => c instanceof Ctor) ?? null; }
    setPosition(x: number, y: number, z = 0) { this.position.x = x; this.position.y = y; this.position.z = z; return this; }
    setSiblingIndex(index: number) {
      const p = this.parent; if (!p) return;
      const at = p.children.indexOf(this); if (at < 0) return;
      p.children.splice(at, 1);
      p.children.splice(Math.max(0, Math.min(index, p.children.length)), 0, this);
    }
    removeFromParent() {
      if (!this.parent) return;
      const at = this.parent.children.indexOf(this); if (at >= 0) this.parent.children.splice(at, 1);
      this.parent = null;
    }
    destroy() { this.destroyed = true; this.removeFromParent(); return true; }
  }
  /** Mirrors Cocos 3.8 ScrollView's positive, top-down vertical offsets. */
  class FakeScrollView {
    node: FakeNode | null = null;
    enabled = true; horizontal = true; vertical = true; inertia = true; elastic = true; cancelInnerEvents = true;
    private _content: FakeNode | null = null;
    private contentUI(): FakeUITransform | null | undefined { return this._content?.getComponent(FakeUITransform) as FakeUITransform | null | undefined; }
    get content() { return this._content; }
    set content(value: FakeNode | null) { this._content = value; this._calculateBoundary(); }
    getMaxScrollOffset() {
      const view = this.node?.getComponent(FakeUITransform) as FakeUITransform | null | undefined;
      const content = this.contentUI();
      if (!view || !content) return new FakeVec2(0, 0);
      return new FakeVec2(Math.max(0, content.width - view.width), Math.max(0, content.height - view.height));
    }
    // Like Cocos 3.8, read the offset from live content/view boundaries after anchors.
    // Moving content.position directly (as a reflow/placeLocal does) therefore changes it.
    getScrollOffset() {
      const view = this.node?.getComponent(FakeUITransform) as FakeUITransform | null | undefined;
      const content = this.contentUI();
      if (!view || !this._content || !content) return new FakeVec2(0, 0);
      const contentTop = this._content.position.y + (1 - content.anchorY) * content.height;
      const viewTop = view.height * (1 - view.anchorY);
      return new FakeVec2(0, contentTop - viewTop);
    }
    scrollToOffset(offset: FakeVec2, _time?: number, _attenuated?: boolean) {
      const max = this.getMaxScrollOffset().y;
      this.place(Math.max(0, Math.min(max, Number(offset?.y) || 0)));
    }
    stopAutoScroll() {}
    _calculateBoundary() {
      const max = this.getMaxScrollOffset().y;
      this.place(Math.max(0, Math.min(max, this.getScrollOffset().y)));
    }
    private place(offsetY: number) {
      const view = this.node?.getComponent(FakeUITransform) as FakeUITransform | null | undefined;
      const content = this.contentUI();
      if (!view || !this._content || !content) return;
      const viewTop = view.height * (1 - view.anchorY);
      // Larger Cocos local Y is up-screen: scrolling down moves the content upward.
      this._content.setPosition(0, viewTop + offsetY - (1 - content.anchorY) * content.height, 0);
    }
  }
  return { FakeColor, FakeRect, FakeSize, FakeVec2, FakeTexture2D, FakeSpriteFrame, FakeUITransform, FakeSprite, FakeLabel, FakeNode, FakeScrollView };
});

vi.mock('cc', () => ({
  Color: cc.FakeColor, Node: cc.FakeNode, Sprite: cc.FakeSprite, UITransform: cc.FakeUITransform, Label: cc.FakeLabel,
  Rect: cc.FakeRect, Size: cc.FakeSize, Vec2: cc.FakeVec2, Texture2D: cc.FakeTexture2D, SpriteFrame: cc.FakeSpriteFrame,
  ScrollView: cc.FakeScrollView,
}));

import type { ImageAsset, Node } from 'cc';
import { NativeAtlas } from '../../../cocos/time-survival/assets/scripts/cocos/NativeAtlas';
import { NativeSkin, semanticAuxRowIcon, type NativeSkinRootsInput, type SkinStats } from '../../../cocos/time-survival/assets/scripts/cocos/NativeSkin';
import { computeNativeViewport, computePageLayout, type NativeViewport, type Rect } from '../../../cocos/time-survival/assets/scripts/app/native-layout';
import { achievementName, enemyName, heroName, mapObjectName, passiveName, skinVariantsForWeapon, upgradeName, weaponName } from '../../../cocos/time-survival/assets/scripts/app/i18n';
import { achievementCfgList, enemySlotIds, heroCfgList, mapObjectSlotIds, passiveSlotIds, upgradeCfgList } from '../../../cocos/time-survival/assets/scripts/app/viewModels';
import { iconQueryIdForAchievement, iconQueryIdForEnemy, iconQueryIdForHero, iconQueryIdForLandmark, iconQueryIdForPassive, iconQueryIdForUpgrade, iconQueryIdForWeapon } from '../../../cocos/time-survival/assets/scripts/graphics/icons';

const ATLAS_PATH = resolve(process.cwd(), 'cocos/time-survival/assets/resources/graphics/pixel-atlas.json');
const runtimeAtlas = JSON.parse(readFileSync(ATLAS_PATH, 'utf8')) as { sprites: Record<string, unknown> };
const REAL_IDS = new Set(Object.keys(runtimeAtlas.sprites));
type FNode = InstanceType<typeof cc.FakeNode>;
type FUI = InstanceType<typeof cc.FakeUITransform>;
type FSprite = InstanceType<typeof cc.FakeSprite>;
type FFrame = InstanceType<typeof cc.FakeSpriteFrame>;

/** Bridge the deliberately small Cocos test doubles to the public runtime types. */
function asRoots(roots: unknown): NativeSkinRootsInput { return roots as NativeSkinRootsInput; }
function asFakeNode(node: unknown): FNode { return node as FNode; }
function asNode(node: FNode): Node { return node as unknown as Node; }

function makeAtlas() {
  const native = new NativeAtlas(runtimeAtlas, {} as unknown as ImageAsset);
  const requests: string[] = [];
  const atlas = {
    get ready() { return native.ready; },
    frame(queryId: string) {
      requests.push(queryId);
      return native.frame(queryId);
    },
  };
  return { atlas, requests, native };
}

function add(parent: FNode, name: string, w = 0, h = 0, x = 0, y = 0): FNode {
  const n = new cc.FakeNode(name, 33554432); parent.addChild(n);
  const ui = n.addComponent(cc.FakeUITransform) as FUI; ui.setContentSize(w, h); n.setPosition(x, y, 0);
  if (name === 'Label' || name.endsWith('Label')) n.addComponent(cc.FakeLabel);
  return n;
}
type FLabel = InstanceType<typeof cc.FakeLabel>;
function setText(node: FNode, text: string): FNode { (node.getComponent(cc.FakeLabel) as FLabel).string = text; return node; }
function find(root: FNode, name: string): FNode | null {
  const q: FNode[] = [root];
  while (q.length) { const n = q.shift()!; if (n.name === name) return n; for (const c of n.children) q.push(c); }
  return null;
}
function must(root: FNode, name: string): FNode { const n = find(root, name); if (!n) throw new Error('missing node ' + name); return n; }
function ui(n: FNode): FUI { return n.getComponent(cc.FakeUITransform) as FUI; }
function spriteOf(n: FNode): FSprite | null { return n.getComponent(cc.FakeSprite) as FSprite | null; }
function wh(n: FNode) { const u = ui(n); return { width: u.width, height: u.height }; }
function rectOf(n: FNode, vp: NativeViewport): Rect {
  // Accumulate ancestor anchors: cards/body content now live inside clipped scroll viewports.
  let wx = 0; let wy = 0; let at: FNode | null = n;
  while (at) { wx += at.position.x; wy += at.position.y; at = at.parent; }
  const u = ui(n); const { width, height } = u;
  return { x: vp.width / 2 + wx - width * u.anchorX, y: vp.height / 2 - wy - height * (1 - u.anchorY), width, height };
}
function localRect(n: FNode, hostW: number, hostH: number): Rect { const { width, height } = wh(n); return { x: n.position.x - width / 2 + hostW / 2, y: hostH / 2 - n.position.y - height / 2, width, height }; }
function inside(inner: Rect, outer: Rect, eps = 0.02): boolean {
  return inner.x >= outer.x - eps && inner.y >= outer.y - eps && inner.x + inner.width <= outer.x + outer.width + eps && inner.y + inner.height <= outer.y + outer.height + eps;
}
function overlaps(a: Rect, b: Rect, eps = 0.01): boolean {
  return a.x < b.x + b.width - eps && a.x + a.width > b.x + eps && a.y < b.y + b.height - eps && a.y + a.height > b.y + eps;
}
function walk(root: FNode): FNode[] { const out: FNode[] = []; const q: FNode[] = [root]; while (q.length) { const n = q.shift()!; out.push(n); for (const c of n.children) q.push(c); } return out; }

const MAIN = ['BootPage', 'HomePage', 'StagePage', 'HeroPage', 'LoadingPage', 'BattleHud', 'UpgradePage', 'ChestPage', 'PausePage', 'SettlementPage'];
const AUX = ['GrowthPanel', 'SettingsPanel', 'ProfilePanel', 'CodexPanel', 'AchievementsPanel', 'HowToPanel', 'EarlyUnlockPanel'];

function buildAuxItem(item: FNode, designedH: number) {
  add(item, 'NameLabel', 330, 30, -145, 30);
  add(item, 'MetaLabel', 260, 24, 170, 30);
  add(item, 'BodyLabel', 350, 32, -145, -6);
  add(item, 'StateLabel', 250, 32, 175, -8);
  const p = add(item, 'PrimaryButton', 190, 30, -95, -38); add(p, 'Label', 160, 24);
  const s = add(item, 'SecondaryButton', 190, 30, 115, -38); add(s, 'Label', 160, 24);
  if (designedH < 0) throw new Error('bad fixture');
}

function configureAuxTexts(uiLayer: FNode, modalLayer: FNode): void {
  const titles: Record<string, string> = { GrowthPanel: '成长', SettingsPanel: '设置', ProfilePanel: '个人档案', CodexPanel: '图鉴', AchievementsPanel: '成就', HowToPanel: '玩法说明', EarlyUnlockPanel: '提前解锁' };
  const tabTexts = ['● 武器 5/34', '○ 被动 2/12', '○ 敌人 3/14', '○ 地图物件 0/2'];
  for (const name of AUX) {
    const panel = must(uiLayer, name);
    setText(must(panel, 'TitleLabel'), titles[name]);
    setText(must(panel, 'SummaryLabel'), '金币 1280 · 已强化 2/12 · 每日额外金币 今日剩余 3/5（每次 30 金币） · 开发模拟广告（非真实平台）');
    for (let i = 0; i < 4; i += 1) setText(must(must(panel, 'Tab' + i), 'Label'), tabTexts[i]);
    const list = must(panel, 'ListRoot');
    for (let i = 0; i < 6; i += 1) {
      const item = must(list, 'Item' + i);
      setText(must(item, 'NameLabel'), i === 0 ? '额外灯火与余烬增益强化' : '强化条目 ' + (i + 1));
      setText(must(item, 'MetaLabel'), 'L' + (i + 1) + '/6 · 已启用 · 本地进度');
      setText(must(item, 'BodyLabel'), '当前：灯火伤害 +12% | 下级：160 金币 · 灯火伤害 +18% | 第 2 阶 · 开 · 公告与加成在下一局生效');
      setText(must(item, 'StateLabel'), '金币差额 ' + (80 + i * 7));
      setText(must(must(item, 'PrimaryButton'), 'Label'), i === 0 ? '购买 L3 · 160 金币' : '购买下一级');
      setText(must(must(item, 'SecondaryButton'), 'Label'), '关闭或重置强化');
    }
    setText(must(must(panel, 'PrevButton'), 'Label'), '上一页');
    setText(must(must(panel, 'NextButton'), 'Label'), '下一页');
    setText(must(must(panel, 'BackButton'), 'Label'), '返回');
    setText(must(must(panel, 'ConfirmButton'), 'Label'), '每日额外金币（开发模拟）');
    setText(must(must(panel, 'CancelButton'), 'Label'), '取消');
  }
  const modal = must(modalLayer, 'AuxModal');
  setText(must(modal, 'TitleLabel'), '确认购买强化');
  setText(must(modal, 'BodyLabel'), '将花费 160 金币，把「额外灯火与余烬增益强化」提升到 L3。\n效果：灯火伤害 +18%，下一局生效。\n确认后才会扣款并立即存档；取消不会扣减金币。\n'.repeat(18));
  setText(must(must(modal, 'PrimaryButton'), 'Label'), '确认购买');
  setText(must(must(modal, 'SecondaryButton'), 'Label'), '取消');
}

function buildScene() {
  const uiLayer = new cc.FakeNode('UILayer', 33554432); (uiLayer.addComponent(cc.FakeUITransform) as FUI).setContentSize(720, 1280);
  const modalLayer = new cc.FakeNode('ModalLayer', 33554432); (modalLayer.addComponent(cc.FakeUITransform) as FUI).setContentSize(720, 1280);
  for (const name of MAIN) {
    const root = add(uiLayer, name, 720, 1280);
    if (name !== 'BattleHud') add(root, 'TitleLabel', 520, 64, 0, 540);
  }
  const boot = must(uiLayer, 'BootPage');
  add(add(boot, 'StartButton', 460, 104, 0, -240), 'Label', 420, 72);
  const home = must(uiLayer, 'HomePage');
  for (const [i, n] of ['StartButton', 'GrowthButton', 'SettingsButton', 'AchievementsButton', 'CodexButton', 'HowToButton', 'ProfileButton', 'EarlyUnlockButton'].entries()) {
    add(add(home, n, 440, 68, 0, -180 - i * 80), 'Label', 380, 46);
  }
  for (let i = 0; i < 6; i += 1) add(add(home, 'HeroButton' + i, 300, 110, -160 + (i % 3) * 160, 300 - Math.floor(i / 3) * 130), 'Label', 220, 46);
  const stage = must(uiLayer, 'StagePage');
  for (let i = 0; i < 3; i += 1) add(add(stage, 'StageButton' + i, 560, 160, 0, 300 - i * 190), 'Label', 480, 64);
  add(add(must(uiLayer, 'HeroPage'), 'BackButton', 180, 64, 0, -540), 'Label', 140, 44);
  add(add(must(uiLayer, 'LoadingPage'), 'RetryButton', 220, 64, 0, -300), 'Label', 180, 44);
  add(add(must(uiLayer, 'LoadingPage'), 'RerollButton', 220, 64, 0, -380), 'Label', 180, 44);
  add(add(must(uiLayer, 'LoadingPage'), 'SkipButton', 220, 64, 0, -460), 'Label', 180, 44);
  const hud = must(uiLayer, 'BattleHud');
  add(hud, 'HpLabel', 300, 44); add(hud, 'GoldLabel', 220, 40); add(hud, 'TimerLabel', 180, 40);
  add(hud, 'LevelLabel', 140, 40); add(hud, 'WeaponLabel', 240, 40); add(hud, 'AnnounceLabel', 500, 50);
  add(add(hud, 'PauseButton', 111, 54), 'Label', 80, 40);
  const upgrade = must(uiLayer, 'UpgradePage');
  for (let i = 0; i < 3; i += 1) add(add(upgrade, 'CardButton' + i, 220, 300, -230 + i * 230, 100), 'Label', 170, 70);
  add(add(must(uiLayer, 'ChestPage'), 'OpenChestButton', 360, 180, 0, 0), 'Label', 300, 70);
  const pause = must(uiLayer, 'PausePage');
  for (const [i, n] of ['ResumeButton', 'GiveUpButton', 'BackButton', 'HomeButton'].entries()) add(add(pause, n, 380, 76, 0, 180 - i * 100), 'Label', 300, 50);
  const settle = must(uiLayer, 'SettlementPage');
  for (const [i, n] of ['RetryButton', 'AgainButton', 'HomeButton2', 'ContinueEndless', 'EndRun'].entries()) add(add(settle, n, 380, 76, 0, 140 - i * 94), 'Label', 300, 50);
  const auxHost = add(uiLayer, 'AuxPagesHost', 720, 1280);
  for (const [pi, name] of AUX.entries()) {
    const panel = add(auxHost, name, 720, 1280);
    add(panel, 'TitleLabel', 620, 66, 0, 554); add(panel, 'SummaryLabel', 650, 52, 0, 478);
    const tabs = ['Tab0', 'Tab1', 'Tab2', 'Tab3'];
    for (const [i, tab] of tabs.entries()) add(add(panel, tab, 142, 50, -258 + i * 160, 402), 'Label', 110, 34);
    const list = add(panel, 'ListRoot', 720, 1280);
    for (let i = 0; i < 6; i += 1) buildAuxItem(add(list, 'Item' + i, 660, 112, 0, 310 - i * 118), 112 + pi * 0);
    for (const [i, n] of ['PrevButton', 'NextButton'].entries()) add(add(panel, n, 260, 58, i === 0 ? -180 : 180, -424), 'Label', 200, 38);
    for (const [i, n] of ['BackButton', 'ConfirmButton', 'CancelButton'].entries()) add(add(panel, n, [160, 210, 150][i], 60, [-254, 0, 254][i], -534), 'Label', 120, 38);
  }
  const modal = add(modalLayer, 'AuxModal', 720, 1280);
  add(modal, 'TitleLabel', 600, 72, 0, 310); add(modal, 'BodyLabel', 620, 280, 0, 120);
  add(add(modal, 'PrimaryButton', 440, 96, 0, -90), 'Label', 360, 60);
  add(add(modal, 'SecondaryButton', 440, 96, 0, -220), 'Label', 360, 60);
  for (const name of ['DeathOfferPanel', 'VictoryChoicePanel', 'ReviveConfirmPanel']) {
    const panel = add(modalLayer, name, 720, 1280); add(panel, 'TitleLabel', 520, 64); add(add(panel, 'PrimaryButton', 420, 88, 0, -80), 'Label', 340, 50);
    for (const [bi, buttonName] of ['ReviveButton', 'ConfirmRevive', 'CancelRevive'].entries()) add(add(panel, buttonName, 300, 72, -320 + bi * 320, -220), 'Label', 220, 46);
  }
  configureAuxTexts(uiLayer, modalLayer);
  return { uiLayer, modalLayer, auxHost, roots: { uiLayer, modalLayer, auxHost } };
}

function expectDecoNodes(root: FNode) {
  const deco = walk(root).filter((n) => n.name.startsWith('Skin'));
  for (const n of deco) {
    const sp = spriteOf(n); expect(sp, n.name + ' must carry a real Sprite component').not.toBeNull();
    const frame = sp!.spriteFrame as FFrame | null;
    expect(frame, n.name + ' must bind a NativeAtlas SpriteFrame').toBeInstanceOf(cc.FakeSpriteFrame);
    expect(frame!.texture).toBeInstanceOf(cc.FakeTexture2D);
    expect(frame!.texture!.minFilter).toBe(0); expect(frame!.texture!.magFilter).toBe(0);
    expect(frame!.rect).not.toBeNull(); expect(frame!.rect!.width).toBe(16); expect(frame!.rect!.height).toBe(16);
    expect(frame!.originalSize).toMatchObject({ width: 16, height: 16 });
    expect(frame!.packable).toBe(false);
  }
  return deco;
}

function childLabel(host: FNode): FNode {
  const label = host.children.find((c) => c.name === 'Label');
  if (!label) throw new Error('missing button label for ' + host.name);
  return label;
}
function expectLabelInsideButton(button: FNode): void {
  const shape = wh(button); const inner = localRect(childLabel(button), shape.width, shape.height);
  expect(inner.width).toBeGreaterThan(0); expect(inner.height).toBeGreaterThan(0);
  expect(inside(inner, { x: 0, y: 0, width: shape.width, height: shape.height })).toBe(true);
}
function expectPanelLayout(skin: NativeSkin, scene: ReturnType<typeof buildScene>, vp: NativeViewport) {
  void skin;
  const safe: Rect = { x: 0, y: vp.safeTop, width: vp.width, height: vp.height - vp.safeTop - vp.safeBottom };
  for (const name of AUX) {
    const panel = must(scene.uiLayer, name);
    expect(rectOf(panel, vp)).toEqual({ x: 0, y: 0, width: vp.width, height: vp.height });
    const titleNode = must(panel, 'TitleLabel'); const title = rectOf(titleNode, vp);
    const summaryNode = must(panel, 'SummaryLabel'); const summary = rectOf(summaryNode, vp);
    expect(inside(title, safe)).toBe(true); expect(inside(summary, safe)).toBe(true);
    expect(title.width).toBeGreaterThan(0); expect(title.height).toBeGreaterThan(0);
    expect(title.width).toBeGreaterThan(vp.width * 0.5); // a wide text slot, not the old centred box
    expect(overlaps(title, summary)).toBe(false);
    // The title icon owns a dedicated left slot; the label starts after it and they never share pixels.
    const titleIconNode = titleNode.children.find((c) => c.name.startsWith('SkinIcon_'));
    expect(titleIconNode, name + ' deduplicated title icon').toBeTruthy();
    const titleIcon = rectOf(titleIconNode!, vp);
    expect(titleIcon.width).toBe(48); expect(inside(titleIcon, safe)).toBe(true);
    expect(overlaps(title, titleIcon)).toBe(false); expect(titleIcon.x + titleIcon.width + 2).toBeLessThanOrEqual(title.x);
    const tabs = ['Tab0', 'Tab1', 'Tab2', 'Tab3'].map((n) => must(panel, n)).filter((n) => n.active !== false);
    const tabRects = tabs.map((n) => rectOf(n, vp));
    for (const [i, tab] of tabs.entries()) {
      const r = tabRects[i];
      expect(inside(r, safe)).toBe(true); expect(r.width).toBeGreaterThanOrEqual(88); expect(r.height).toBeGreaterThanOrEqual(88);
      expect(overlaps(r, title)).toBe(false); expect(overlaps(r, summary)).toBe(false);
      expectLabelInsideButton(tab);
      for (let j = 0; j < i; j += 1) expect(overlaps(tabRects[j], r)).toBe(false);
    }
    if (tabRects.length) expect(tabRects[0].y).toBeGreaterThanOrEqual(summary.y + summary.height - 0.02);
    // The scroll viewport is inside the safe area and below all fixed header content.
    const list = must(panel, 'ListRoot'); expect(rectOf(list, vp)).toEqual({ x: 0, y: 0, width: vp.width, height: vp.height });
    const view = must(panel, 'AuxLayout_ListViewport_' + name); const viewRect = rectOf(view, vp);
    const content = must(view, 'AuxLayout_ListViewContent'); const contentRect = rectOf(content, vp);
    expect(viewRect.width).toBeGreaterThan(0); expect(viewRect.height).toBeGreaterThan(0); expect(inside(viewRect, safe)).toBe(true);
    for (const r of [title, summary, ...tabRects]) expect(overlaps(viewRect, r)).toBe(false);
    expect(viewRect.y).toBeGreaterThanOrEqual(summary.y + summary.height - 0.02);
    expect(contentRect.width).toBeCloseTo(viewRect.width, 2); expect(contentRect.x).toBeCloseTo(viewRect.x, 2); expect(contentRect.y).toBeCloseTo(viewRect.y, 2);
    expect(contentRect.height).toBeGreaterThan(viewRect.height);
    expect(wh(content).height).toBeGreaterThan(wh(view).height);
    const cells: Rect[] = [];
    for (let i = 0; i < 6; i += 1) {
      const item = must(content, 'Item' + i); const cell = rectOf(item, vp); cells.push(cell);
      // Scrolled content is clipped by the viewport, so cards below the fold live inside content (not the safe viewport) by design.
      expect(inside(cell, contentRect)).toBe(true);
      for (let j = 0; j < i; j += 1) expect(overlaps(cells[j], cell)).toBe(false);
      const { width: w, height: h } = wh(item);
      const box = { x: 0, y: 0, width: w, height: h };
      const icon = must(item, 'SkinItem_' + name + '_' + i); const ir = localRect(icon, w, h);
      expect(ir.width).toBe(48); expect(ir.height).toBe(48); expect(inside(ir, box)).toBe(true);
      expect(Math.abs(ir.x - 16)).toBeLessThanOrEqual(0.02); // fixed iconSlot inset, text never starts inside it
      const names = ['NameLabel', 'MetaLabel', 'BodyLabel', 'StateLabel', 'PrimaryButton', 'SecondaryButton'];
      const fieldRects = names.map((n) => localRect(must(item, n), w, h));
      for (const [k, r] of fieldRects.entries()) {
        expect(r.width).toBeGreaterThan(0); expect(r.height).toBeGreaterThan(0);
        expect(inside(r, box)).toBe(true); expect(overlaps(r, ir)).toBe(false);
        expect(r.x).toBeGreaterThanOrEqual(ir.x + ir.width + 8);
        for (let j = 0; j < k; j += 1) expect(overlaps(fieldRects[j], r), name + ' card field collision ' + names[j] + '/' + names[k]).toBe(false);
      }
      expect(fieldRects[4].height).toBeGreaterThanOrEqual(96);
      expect(fieldRects[5].height).toBeGreaterThanOrEqual(88);
      expect(fieldRects[4].width).toBeGreaterThanOrEqual(88); expect(fieldRects[5].width).toBeGreaterThanOrEqual(88);
      expectLabelInsideButton(must(item, 'PrimaryButton')); expectLabelInsideButton(must(item, 'SecondaryButton'));
    }
    expect(cells[5].y + cells[5].height).toBeGreaterThan(viewRect.y + viewRect.height); // last card reachable by scrolling
    expect(cells[5].y + cells[5].height).toBeLessThanOrEqual(contentRect.y + contentRect.height + 0.02);
    const footerButtons = ['BackButton', 'PrevButton', 'NextButton', 'ConfirmButton', 'CancelButton'].map((n) => must(panel, n)).filter((n) => n.active !== false);
    const footerRects = footerButtons.map((n) => rectOf(n, vp));
    for (const [i, b] of footerButtons.entries()) {
      const r = footerRects[i]; expect(inside(r, safe)).toBe(true);
      expect(r.width).toBeGreaterThanOrEqual(88); expect(r.height).toBeGreaterThanOrEqual(88);
      if (b.name === 'ConfirmButton') expect(r.height).toBeGreaterThanOrEqual(96);
      expect(overlaps(r, viewRect)).toBe(false); expect(r.y).toBeGreaterThanOrEqual(viewRect.y + viewRect.height - 0.02);
      expectLabelInsideButton(b);
      for (let j = 0; j < i; j += 1) expect(overlaps(footerRects[j], r)).toBe(false);
    }
  }
  const modal = must(scene.modalLayer, 'AuxModal'); expect(rectOf(modal, vp)).toEqual({ x: 0, y: 0, width: vp.width, height: vp.height });
  const mTitleNode = must(modal, 'TitleLabel'); const mTitle = rectOf(mTitleNode, vp);
  const mBody = must(modal, 'BodyLabel'); const mBodyRect = rectOf(mBody, vp);
  const mViewport = must(modal, 'AuxLayout_ModalBodyViewport'); const mViewRect = rectOf(mViewport, vp);
  const mContent = must(mViewport, 'AuxLayout_ModalBodyContent'); const mContentRect = rectOf(mContent, vp);
  const mPrimary = must(modal, 'PrimaryButton'); const mPrimaryRect = rectOf(mPrimary, vp);
  const mSecondary = must(modal, 'SecondaryButton'); const mSecondaryRect = rectOf(mSecondary, vp);
  const modalTitleIcon = mTitleNode.children.find((c) => c.name.startsWith('SkinIcon_'));
  expect(modalTitleIcon, 'deduplicated modal title icon').toBeTruthy();
  const modalTitleIconRect = rectOf(modalTitleIcon!, vp);
  for (const r of [mTitle, mViewRect, mPrimaryRect, mSecondaryRect, modalTitleIconRect]) { expect(inside(r, safe)).toBe(true); expect(r.width).toBeGreaterThan(0); expect(r.height).toBeGreaterThan(0); }
  expect(overlaps(mTitle, mViewRect)).toBe(false); expect(overlaps(mTitle, mPrimaryRect)).toBe(false); expect(overlaps(mTitle, mSecondaryRect)).toBe(false);
  expect(overlaps(mViewRect, mPrimaryRect)).toBe(false); expect(overlaps(mViewRect, mSecondaryRect)).toBe(false);
  expect(overlaps(mPrimaryRect, mSecondaryRect)).toBe(false); expect(overlaps(mTitle, modalTitleIconRect)).toBe(false);
  expect(mPrimaryRect.height).toBeGreaterThanOrEqual(96); expect(mSecondaryRect.height).toBeGreaterThanOrEqual(88);
  expect(mPrimaryRect.width).toBeGreaterThanOrEqual(88); expect(mSecondaryRect.width).toBeGreaterThanOrEqual(88);
  expectLabelInsideButton(mPrimary); expectLabelInsideButton(mSecondary);
  expect(inside(mBodyRect, mContentRect)).toBe(true); // the complete body text lives in scrollable content
  expect(mContentRect.height).toBeGreaterThan(mViewRect.height); // long modal body is scrollable, not clipped in a fixed box
  expect(mContentRect.y).toBeCloseTo(mViewRect.y, 2); expect(mContentRect.width).toBeCloseTo(mViewRect.width, 2);
  expect(mPrimaryRect.y).toBeGreaterThanOrEqual(mViewRect.y + mViewRect.height - 0.02);
  expect(mSecondaryRect.y).toBeGreaterThan(mPrimaryRect.y + mPrimaryRect.height - 0.02);
}

describe('NativeSkin responsive real-atlas decorations', () => {
  it('binds real pixel frames, preserves authored controls and reports zero missing frames', () => {
    const scene = buildScene(); const { atlas, requests, native } = makeAtlas();
    expect(native.ready).toBe(true);
    expect(native.size()).toBe(Object.keys(runtimeAtlas.sprites).length);
    expect(native.size()).toBeGreaterThanOrEqual(242);
    const skin = new NativeSkin(atlas, asRoots(scene.roots), computeNativeViewport(360, 640));
    const stats = skin.apply();
    expect(stats.ready).toBe(true); expect(stats.pages).toBe(21); expect(stats.missing).toBe(0);
    expect(native.missingIds()).toEqual([]);
    expect(requests.length).toBeGreaterThan(80);
    expect(requests.every((id) => REAL_IDS.has(id))).toBe(true);
    expect(stats.sprites).toBeGreaterThan(80);
    expect(skin.stats()).toEqual(stats);
    const deco = expectDecoNodes(scene.uiLayer).concat(expectDecoNodes(scene.modalLayer));
    expect(deco.length).toBe(stats.sprites);
    expect(skin.decorationNames().sort()).toEqual(deco.map((n) => n.name).sort());
    for (const id of ['hero_c01_wen_deng', 'hero_c02_shi_san', 'hero_c03_qing_he', 'hero_c04_a_zhi', 'hero_c05_sword_apprentice', 'hero_c06_outlaw_gunner', 'ui_title_emblem', 'ui_growth', 'ui_settings', 'ui_codex', 'ui_manual', 'ui_profile', 'ui_achievement_trophy', 'ui_coin', 'ui_heart', 'ui_pause', 'ui_timer', 'ui_treasure_chest', 'ui_new_unlock', 'chest01_closed_votive_chest', 'boss_b01_myriad_eye_shadow', 'weapon_w01_lantern', 'passive_p01_candle_wick']) {
      expect(requests, 'should request ' + id).toContain(id);
    }
    expect(requests.every((id) => REAL_IDS.has(id))).toBe(true);
    // Decorations are first children of their authored hosts, behind the original labels.
    const start = must(scene.uiLayer, 'StartButton');
    expect(start.name).toBe('StartButton'); expect(start.children[0].name).toBe('SkinIcon_ui_arrow_right');
    expect(start.children[1].name).toBe('Label'); expect(start.children[1].parent).toBe(start);
    expect(spriteOf(start.children[0])!.color).toMatchObject({ r: 255, g: 255, b: 255, a: 255 });
    expect(spriteOf(start.children[0])!.sizeMode).toBe(0); expect(spriteOf(start.children[0])!.type).toBe(0);
    expect(wh(start.children[0])).toEqual({ width: 32, height: 32 });
    // Regression for the v0.17 layer bug: valid Sprites/stats were not enough; new nodes
    // stayed on DEFAULT and were never rasterized by the UI_2D Canvas camera.
    for (const n of deco) {
      expect(n.layer, n.name + ' must inherit the authored camera-visible layer').toBe(33554432);
      expect(n.layer & 33554432).toBeGreaterThan(0);
    }
    const overlay = asFakeNode(skin.setNodeIcon(asNode(start), 'ui_coin', { role: 'test-layer' }));
    expect(overlay.layer).toBe(start.layer);
    skin.setNodeIcon(asNode(start), null, { role: 'test-layer' });
    // Host bounds stay untouched except the decoration; controls are never reparented or hidden.
    for (const hostName of ['StartButton', 'GrowthButton', 'SettingsButton', 'AchievementsButton', 'CodexButton', 'HowToButton', 'ProfileButton', 'EarlyUnlockButton', 'HpLabel', 'GoldLabel', 'TimerLabel', 'LevelLabel', 'WeaponLabel', 'AnnounceLabel', 'PauseButton', 'ResumeButton']) {
      expect(find(scene.uiLayer, hostName), hostName).not.toBeNull();
    }
    for (let i = 0; i < 6; i += 1) {
      const hero = must(scene.uiLayer, 'HeroButton' + i); const icon = hero.children[0];
      expect(icon.name).toBe('SkinIcon_' + ['hero_c01_wen_deng', 'hero_c02_shi_san', 'hero_c03_qing_he', 'hero_c04_a_zhi', 'hero_c05_sword_apprentice', 'hero_c06_outlaw_gunner'][i]);
      expect(icon.children.length).toBe(0); expect(hero.children.some((c) => c.name === 'Label')).toBe(true);
      expect(wh(icon).width).toBe(32);
    }
    // HUD icons live inside labels, not as replacement text nodes.
    expect(must(must(scene.uiLayer, 'HpLabel'), 'SkinIcon_ui_heart')).toBeTruthy();
    expect(must(must(scene.uiLayer, 'GoldLabel'), 'SkinIcon_ui_coin')).toBeTruthy();
    expect(must(must(scene.uiLayer, 'PauseButton'), 'SkinIcon_ui_pause')).toBeTruthy();
    // Main pages get a centered row at the current top-safe band.
    const home = rectOf(must(scene.uiLayer, 'HomePage'), computeNativeViewport(360, 640));
    expect(home.height).toBe(1280);
    const row = [0, 1, 2, 3, 4, 5].map((i) => rectOf(must(scene.uiLayer, 'SkinArt_HomePage_' + i), computeNativeViewport(360, 640)));
    for (const r of row) { expect(r.width).toBe(64); expect(r.height).toBe(64); expect(r.y).toBeGreaterThanOrEqual(10); expect(r.x).toBeGreaterThanOrEqual(0); expect(r.x + r.width).toBeLessThanOrEqual(720); }
    for (let i = 1; i < row.length; i += 1) expect(overlaps(row[i - 1], row[i])).toBe(false);
    // Every authored label still exists and decorations have no children/listeners.
    expect(walk(scene.uiLayer).filter((n) => n.name === 'TitleLabel').length).toBe(16);
    for (const n of deco) expect(n.children.length).toBe(0);
  });

  it('uses a lock icon for undiscovered Codex and hidden achievement rows', () => {
    const scene = buildScene(); const { atlas, native } = makeAtlas();
    const codex = must(scene.uiLayer, 'CodexPanel');
    setText(must(must(must(codex, 'ListRoot'), 'Item0'), 'NameLabel'), '???');
    setText(must(must(must(codex, 'ListRoot'), 'Item2'), 'NameLabel'), '???');
    const achievements = must(scene.uiLayer, 'AchievementsPanel');
    setText(must(must(must(achievements, 'ListRoot'), 'Item0'), 'NameLabel'), '???');
    const skin = new NativeSkin(atlas, asRoots(scene.roots), computeNativeViewport(360, 740, 2, { top: 24, bottom: 16 }));
    expect(skin.apply().missing).toBe(0);
    const lock = native.frame('ui_lock'); expect(lock).not.toBeNull();
    for (const name of ['SkinItem_CodexPanel_0', 'SkinItem_CodexPanel_2', 'SkinItem_AchievementsPanel_0']) {
      const icon = must(scene.uiLayer, name);
      expect(spriteOf(icon)!.spriteFrame, name + ' must not reveal a real reward icon').toBe(lock);
    }
    expect(spriteOf(must(scene.uiLayer, 'SkinItem_CodexPanel_1'))!.spriteFrame).not.toBe(lock);
  });

  it('scrolls each list and long modal body to its real end with positive top-down offsets', () => {
    type FScroll = InstanceType<typeof cc.FakeScrollView>;
    const scrollOf = (node: FNode): FScroll => {
      const view = node.getComponent(cc.FakeScrollView) as FScroll | null;
      if (!view) throw new Error('missing ScrollView on ' + node.name);
      return view;
    };
    const scene = buildScene(); const { atlas } = makeAtlas();
    const vp = computeNativeViewport(390, 844, 3, { top: 47, bottom: 34 });
    const skin = new NativeSkin(atlas, asRoots(scene.roots), vp); expect(skin.apply().missing).toBe(0);
    for (const panelName of AUX) {
      const panel = must(scene.uiLayer, panelName);
      const viewport = must(panel, 'AuxLayout_ListViewport_' + panelName);
      const content = must(viewport, 'AuxLayout_ListViewContent');
      const sv = scrollOf(viewport);
      expect(sv.content).toBe(content);
      expect(sv.horizontal).toBe(false); expect(sv.vertical).toBe(true);
      expect(sv.inertia).toBe(false); expect(sv.elastic).toBe(false);
      const viewRect = rectOf(viewport, vp); const contentRect = rectOf(content, vp);
      expect(contentRect.y).toBeCloseTo(viewRect.y, 2);
      expect(contentRect.height).toBeGreaterThan(viewRect.height);
      const max = sv.getMaxScrollOffset().y;
      expect(max).toBeGreaterThan(0);
      expect(max).toBeCloseTo(contentRect.height - viewRect.height, 2);
      expect(sv.getScrollOffset().y).toBe(0);
      // Drive the engine API rather than assuming content outside the Mask is reachable.
      sv.scrollToOffset(new cc.FakeVec2(0, max), 0, false);
      expect(sv.getScrollOffset().y).toBeCloseTo(max, 3);
      expect(rectOf(content, vp).y).toBeCloseTo(viewRect.y - max, 2);
      const last = must(content, 'Item5');
      expect(inside(rectOf(last, vp), viewRect)).toBe(true);
      expect(inside(rectOf(must(last, 'PrimaryButton'), vp), viewRect)).toBe(true);
      expect(inside(rectOf(must(last, 'SecondaryButton'), vp), viewRect)).toBe(true);
      // Same-page reflow re-measures boundaries but keeps the user's scrolled position.
      skin.setViewport(vp);
      expect(scrollOf(viewport).getScrollOffset().y).toBeCloseTo(max, 2);
      expect(inside(rectOf(must(content, 'Item5'), vp), rectOf(viewport, vp))).toBe(true);
    }
    const modal = must(scene.modalLayer, 'AuxModal');
    const viewport = must(modal, 'AuxLayout_ModalBodyViewport');
    const content = must(viewport, 'AuxLayout_ModalBodyContent');
    const body = must(content, 'BodyLabel');
    const sv = scrollOf(viewport);
    const max = sv.getMaxScrollOffset().y; expect(max).toBeGreaterThan(0);
    const viewBefore = rectOf(viewport, vp);
    const clippedBody = rectOf(body, vp);
    expect(clippedBody.y + clippedBody.height).toBeGreaterThan(viewBefore.y + viewBefore.height + 100);
    sv.scrollToOffset(new cc.FakeVec2(0, max), 0, false);
    expect(sv.getScrollOffset().y).toBeCloseTo(max, 3);
    const viewAfter = rectOf(viewport, vp);
    expect(rectOf(content, vp).y).toBeCloseTo(viewAfter.y - max, 2);
    // The full 3,644px body cannot fit in a 1,068px viewport; at the real end its bottom edge aligns with the viewport.
    const bottomBody = rectOf(body, vp);
    expect(bottomBody.y + bottomBody.height).toBeCloseTo(viewAfter.y + viewAfter.height, 2);
    expect(bottomBody.x).toBeGreaterThanOrEqual(viewAfter.x - 0.02);
    expect(bottomBody.x + bottomBody.width).toBeLessThanOrEqual(viewAfter.x + viewAfter.width + 0.02);
    const safe: Rect = { x: 0, y: vp.safeTop, width: vp.width, height: vp.height - vp.safeTop - vp.safeBottom };
    expect(inside(rectOf(must(modal, 'PrimaryButton'), vp), safe)).toBe(true);
    expect(inside(rectOf(must(modal, 'SecondaryButton'), vp), safe)).toBe(true);
    skin.setViewport(vp);
    expect(scrollOf(viewport).getScrollOffset().y).toBeCloseTo(max, 2);
    const bottomAfterReflow = rectOf(body, vp); const viewportAfterReflow = rectOf(viewport, vp);
    expect(bottomAfterReflow.y + bottomAfterReflow.height).toBeCloseTo(viewportAfterReflow.y + viewportAfterReflow.height, 2);
  });

  it('is idempotent across repeated apply calls and only reflows existing decorations', () => {
    const scene = buildScene(); const { atlas, requests } = makeAtlas();
    const skin = new NativeSkin(atlas, asRoots(scene.roots), computeNativeViewport(390, 844, 2, { top: 47, bottom: 34 }));
    const a = skin.apply(); const names = skin.decorationNames().slice(); const firstCount = walk(scene.uiLayer).length; const requestCount = requests.length;
    const b = skin.apply(); const c = skin.apply();
    expect(b).toEqual(a); expect(c).toEqual(a); expect(skin.decorationNames()).toEqual(names);
    expect(walk(scene.uiLayer).length).toBe(firstCount); expect(requests.length).toBe(requestCount);
    const card = must(scene.uiLayer, 'CardButton0'); expect(card.children.filter((n) => n.name.startsWith('Skin'))).toHaveLength(1);
  });

  it('lays out auxiliary panels, cards and modal inside live safe areas at 360x640', () => {
    const scene = buildScene(); const { atlas } = makeAtlas(); const vp = computeNativeViewport(360, 640);
    const skin = new NativeSkin(atlas, asRoots(scene.roots), vp); const stats = skin.apply();
    expect(stats.missing).toBe(0); expectPanelLayout(skin, scene, vp);
    // Narrow phone stacks cards in one column while fitting the taller body.
    const growth = must(scene.uiLayer, 'GrowthPanel'); const a = rectOf(must(growth, 'Item0'), vp); const b = rectOf(must(growth, 'Item1'), vp);
    expect(b.y).toBeGreaterThan(a.y + a.height); expect(Math.abs(a.x - b.x)).toBeLessThan(0.02);
    expect(a.width).toBeGreaterThan(300);
    // The title uses a wide left-aligned text slot after its dedicated icon rail (not the old centred box).
    const titleRect = rectOf(must(growth, 'TitleLabel'), vp);
    expect(titleRect.x).toBeGreaterThanOrEqual(96); expect(titleRect.x).toBeLessThan(112);
    expect(titleRect.width).toBeGreaterThan(500);
    expect(titleRect.y).toBeGreaterThanOrEqual(vp.safeTop);
  });

  it('reflows all content on tall, short and landscape viewports without stale 720x1280 assumptions', () => {
    const scene = buildScene(); const { atlas } = makeAtlas();
    const cases: Array<{ w: number; h: number; dpr: number; safe?: { top: number; bottom: number }; expectW: number; expectH: number }> = [
      { w: 360, h: 640, dpr: 1, expectW: 720, expectH: 1280 },
      { w: 390, h: 844, dpr: 2, safe: { top: 47, bottom: 34 }, expectW: 720, expectH: 1558.154 },
      { w: 412, h: 915, dpr: 2.625, safe: { top: 32, bottom: 24 }, expectW: 720, expectH: 1599.029 },
      { w: 360, h: 800, dpr: 2, expectW: 720, expectH: 1600 },
      { w: 768, h: 1024, dpr: 2, safe: { top: 24, bottom: 12 }, expectW: 720, expectH: 960 },
      { w: 1366, h: 768, dpr: 1, expectW: 1280.625, expectH: 720 },
    ];
    const first = computeNativeViewport(360, 640); const skin = new NativeSkin(atlas, asRoots(scene.roots), first);
    const initial = skin.apply(); expect(initial.missing).toBe(0);
    const seenTops = new Set<number>();
    for (const c of cases) {
      const vp = computeNativeViewport(c.w, c.h, c.dpr, c.safe);
      expect(vp.width).toBeCloseTo(c.expectW, 3); expect(vp.height).toBeCloseTo(c.expectH, 3);
      const stats = skin.setViewport(vp);
      expect(stats.sprites).toBe(initial.sprites); expect(stats.missing).toBe(0); expect(stats.pages).toBe(21);
      expectPanelLayout(skin, scene, vp);
      // Root art tracks the live top safe band instead of the original 1280 layout.
      const art = rectOf(must(scene.uiLayer, 'SkinArt_BootPage_0'), vp);
      expect(art.y).toBeGreaterThanOrEqual(vp.safeTop); expect(art.y).toBeLessThan(vp.safeTop + 30); seenTops.add(Math.round(vp.safeTop));
      const growth = must(scene.uiLayer, 'GrowthPanel'); const title = rectOf(must(growth, 'TitleLabel'), vp);
      expect(title.y).toBeGreaterThanOrEqual(computePageLayout(vp).safeTop);
      // Every icon sprite remains square and is drawn at an integer pixel multiple.
      for (const n of walk(scene.uiLayer).filter((x) => x.name.startsWith('Skin'))) { const s = wh(n); expect(s.width).toBe(s.height); expect([16, 32, 48, 64, 96].includes(s.width)).toBe(true); }
    }
    expect(seenTops.size).toBeGreaterThanOrEqual(2);
    // Wide viewport uses three columns and spreads cards horizontally inside the capped content.
    const wide = computeNativeViewport(1366, 768); skin.setViewport(wide);
    const cols = [0, 1, 2].map((i) => rectOf(must(must(scene.uiLayer, 'GrowthPanel'), 'Item' + i), wide));
    expect(cols[1].x).toBeGreaterThan(cols[0].x + cols[0].width); expect(cols[2].x).toBeGreaterThan(cols[1].x + cols[1].width);
    expect(Math.abs(cols[0].y - cols[1].y)).toBeLessThan(0.02); expect(Math.abs(cols[1].y - cols[2].y)).toBeLessThan(0.02);
    const row2 = rectOf(must(must(scene.uiLayer, 'GrowthPanel'), 'Item3'), wide); expect(row2.y).toBeGreaterThan(cols[0].y + cols[0].height); expect(Math.abs(row2.x - cols[0].x)).toBeLessThan(0.02);
    // Landscape root art is centered across the wider logical stage.
    const hero = rectOf(must(scene.uiLayer, 'SkinArt_HeroPage_0'), wide); expect(hero.x + hero.width / 2).toBeLessThan(wide.width / 2);
    const hero2 = rectOf(must(scene.uiLayer, 'SkinArt_HeroPage_1'), wide); expect(Math.abs((hero.x + hero2.x + hero2.width) / 2 - wide.width / 2)).toBeLessThan(0.02);
    expect(hero2.x - (hero.x + hero.width)).toBeGreaterThanOrEqual(6);
    // Shrinking back to 390x844 does not retain landscape cells or widths.
    const back = computeNativeViewport(390, 844, 2, { top: 47, bottom: 34 }); skin.setViewport(back); expectPanelLayout(skin, scene, back);
    const back0 = rectOf(must(must(scene.uiLayer, 'GrowthPanel'), 'Item0'), back); const back1 = rectOf(must(must(scene.uiLayer, 'GrowthPanel'), 'Item1'), back);
    expect(back1.y).toBeGreaterThan(back0.y + back0.height); expect(back0.width).toBeLessThan(660);
  });

  it('handles partial roots, missing children and absent atlases without throwing', () => {
    const hudOnly = new cc.FakeNode('UILayer', 33554432); const hud = add(hudOnly, 'BattleHud', 720, 1280); add(hud, 'HpLabel', 300, 44);
    const { atlas } = makeAtlas(); const skin = new NativeSkin(atlas, asRoots({ uiLayer: hudOnly }));
    const stats = skin.apply(); expect(stats.pages).toBe(1); expect(stats.missing).toBe(0); expect(stats.sprites).toBeGreaterThan(0);
    expect(must(must(hud, 'HpLabel'), 'SkinIcon_ui_heart')).toBeTruthy();
    skin.dispose();
    // Partial aux tree: no TitleLabel/ListRoot children still valid and AuxModal stays full-screen.
    const modalLayer = new cc.FakeNode('ModalLayer', 33554432); const aux = new cc.FakeNode('AuxPagesHost', 33554432);
    const partial = add(aux, 'GrowthPanel', 720, 1280); add(partial, 'SummaryLabel', 500, 40); add(partial, 'Item0', 600, 100);
    const bareModal = add(modalLayer, 'AuxModal', 720, 1280); add(bareModal, 'SecondaryButton', 400, 80);
    const vp = computeNativeViewport(360, 800); const s2 = new NativeSkin(atlas, asRoots({ uiLayer: aux, modalLayer }), vp); const r2 = s2.apply();
    expect(r2.missing).toBe(0); expect(r2.pages).toBe(2);
    expect(wh(bareModal)).toEqual({ width: vp.width, height: vp.height }); expect(bareModal.position).toEqual({ x: 0, y: 0, z: 0 });
    const sec = rectOf(must(bareModal, 'SecondaryButton'), vp); expect(inside(sec, { x: 0, y: vp.safeTop, width: vp.width, height: vp.height - vp.safeTop - vp.safeBottom })).toBe(true);
    // Missing atlas is reported by a tree that actually needs decoration, never silently claimed ready.
    const unavailable = new NativeSkin(null, asRoots({ uiLayer: hudOnly }), vp); const r3 = unavailable.apply();
    expect(r3.ready).toBe(false); expect(r3.sprites).toBe(0); expect(r3.missing).toBeGreaterThan(0);
    expect(() => unavailable.setViewport(vp)).not.toThrow(); expect(() => unavailable.dispose()).not.toThrow();
    // A tree with no renderable page-root icons (the old bug injected a phantom icon into ListRoot) now needs no frame.
    const emptyAtlas = new NativeSkin(null, asRoots({ uiLayer: aux }), vp); const r4 = emptyAtlas.apply();
    expect(r4.ready).toBe(false); expect(r4.sprites).toBe(0); expect(r4.missing).toBe(0);
    emptyAtlas.dispose();
  });

  it('supports live node icon overrides without touching hit-node identity or leaking sprites', () => {
    const scene = buildScene(); const { atlas } = makeAtlas(); const vp = computeNativeViewport(360, 640);
    const skin = new NativeSkin(atlas, asRoots(scene.roots), vp); const base = skin.apply();
    const host = must(scene.uiLayer, 'CardButton0'); const label = must(host, 'Label');
    const originalBase = must(host, 'SkinIcon_upgrade01_eternal_lamp_oil');
    const added = asFakeNode(skin.setNodeIcon(asNode(host), 'weapon_w04_peach_sword', { role: 'selected', size: 48 }));
    expect(added).toBeTruthy(); expect(added.name).toBe('SkinIcon_weapon_w04_peach_sword');
    expect(added.parent).toBe(host); expect(host.children[0]).toBe(added); expect(label.parent).toBe(host);
    const addedFrame = spriteOf(added)!.spriteFrame as FFrame;
    expect(addedFrame).toBeInstanceOf(cc.FakeSpriteFrame);
    const expectedFrame = runtimeAtlas.sprites['weapon_w04_peach_sword'] as { x: number; y: number; w: number; h: number };
    expect({ x: addedFrame.rect!.x, y: addedFrame.rect!.y, w: addedFrame.rect!.width, h: addedFrame.rect!.height }).toEqual(expectedFrame);
    expect(wh(added).width).toBe(48); expect(added.children.length).toBe(0);
    expect(skin.stats().sprites).toBe(base.sprites + 1); expect(skin.stats().missing).toBe(0);
    // Same id and role is a strict idempotent update.
    const again = asFakeNode(skin.setNodeIcon(asNode(host), 'weapon_w04_peach_sword', { role: 'selected', size: 48 })); expect(again).toBe(added); expect(skin.stats().sprites).toBe(base.sprites + 1);
    // Another role can coexist; replacing an id destroys only the previous custom sprite.
    const second = asFakeNode(skin.setNodeIcon(asNode(host), 'passive_p02_wind_chime', { role: 'selected', size: 40 })); expect(second).toBeTruthy();
    expect(added.destroyed).toBe(true); expect(skin.stats().sprites).toBe(base.sprites + 1);
    expect(originalBase.destroyed).toBe(false); expect(label.destroyed).toBe(false); expect(host.name).toBe('CardButton0');
    // Clearing removes only the custom layer.
    expect(skin.setNodeIcon(asNode(host), null, { role: 'selected' })).toBeNull(); expect(skin.stats().sprites).toBe(base.sprites); expect(second.destroyed).toBe(true);
    // Unknown ids never leave a broken Sprite behind.
    expect(skin.setNodeIcon(asNode(host), 'not_a_real_frame', { role: 'selected' })).toBeNull(); expect(skin.stats().missing).toBe(1); expect(skin.stats().sprites).toBe(base.sprites);
    expect(skin.setNodeIcon(null, 'ui_coin')).toBeNull();
  });

  it('dispose removes only skin-created nodes and leaves authored UI ready for reapply', () => {
    const scene = buildScene(); const { atlas } = makeAtlas(); const vp = computeNativeViewport(390, 844);
    const authoredBefore = walk(scene.uiLayer).length; const skin = new NativeSkin(atlas, asRoots(scene.roots), vp); const stats = skin.apply();
    const deco = expectDecoNodes(scene.uiLayer).concat(expectDecoNodes(scene.modalLayer)); expect(deco.length).toBe(stats.sprites);
    const start = must(scene.uiLayer, 'StartButton'); const label = must(start, 'Label');
    skin.dispose();
    expect(walk(scene.uiLayer).length).toBe(authoredBefore);
    for (const n of deco) { expect(n.destroyed || n.name.startsWith('Skin') === false).toBe(true); }
    expect(start.children).toEqual([label]); expect(label.destroyed).toBe(false); expect(start.name).toBe('StartButton');
    expect(skin.stats()).toEqual({ ready: true, pages: 0, sprites: 0, missing: 0 });
    expect(skin.decorationNames()).toEqual([]); expect(skin.apply().sprites).toBe(0); expect(skin.setViewport(vp).sprites).toBe(0);
    // A fresh skin instance can decorate the same authored tree again.
    const second = new NativeSkin(atlas, asRoots(scene.roots), vp); const stats2 = second.apply(); expect(stats2.sprites).toBe(stats.sprites); expect(stats2.missing).toBe(0);
    expect(stats2.pages).toBe(21);
  });

  it("reserves the live Toast band above auxiliary pages and restores the original safe area on clear", () => {
    const skin = new NativeSkin(null, asRoots(buildScene().roots), { width: 720, height: 1558, safeTop: 47, safeBottom: 34 });
    const before = (skin as unknown as { pageLayout(): { safeTop: number; header: { y: number; height: number } } }).pageLayout();
    skin.setToastReserve(112);
    const during = (skin as unknown as { pageLayout(): { safeTop: number; header: { y: number; height: number } } }).pageLayout();
    expect(during.safeTop).toBe(159);
    expect(during.header.y).toBeGreaterThan(before.header.y);
    expect(during.header.height).toBeLessThanOrEqual(before.header.height);
    skin.setToastReserve(Number.NaN);
    const after = (skin as unknown as { pageLayout(): { safeTop: number; header: { y: number; height: number } } }).pageLayout();
    expect(after).toEqual(before);
    skin.setToastReserve(100000); // never steals more than the layout's usable top band
    expect((skin as unknown as { pageLayout(): { safeTop: number } }).pageLayout().safeTop).toBeLessThanOrEqual(47 + 1558 * 0.3 + 0.001);
    skin.setToastReserve(0);
    expect((skin as unknown as { pageLayout(): unknown }).pageLayout()).toEqual(before);
    skin.dispose();
  });

  it('maps every real Growth, EarlyUnlock, Codex and achievement row from canonical identity, not its slot index', () => {
    // Pinned atlas keys prove the published names resolve to the intended art, not merely to some valid sprite.
    const growth: Array<[string, string]> = [
      ['长明灯油', 'upgrade01_eternal_lamp_oil'], ['回春诀', 'upgrade02_spring_revival'], ['护身符', 'upgrade03_paper_talisman'], ['夜行靴', 'upgrade04_night_walking_boots'],
      ['引火术', 'ach_a03_spark_on_wick'], ['广照灯罩', 'upgrade06_wide_paper_lampshade'], ['顺风耳', 'upgrade07_wind_listening_ear'], ['凝神香', 'upgrade08_calming_incense'],
      ['福缘聚魂', 'upgrade09_fate_spark_ring'], ['勤修聚财', 'upgrade10_coin_lamp_bowl'], ['续灯', 'upgrade11_wick_continuation'], ['苦夜', 'upgrade12_bitter_night_tea'],
    ];
    expect(upgradeCfgList()).toHaveLength(12);
    for (const [i, [name, key]] of growth.entries()) {
      expect(semanticAuxRowIcon('GrowthPanel', name, 11 - i), name).toBe(key);
      expect(REAL_IDS.has(key), key).toBe(true);
    }
    for (const row of upgradeCfgList()) {
      const id = String(row.id);
      expect(semanticAuxRowIcon('GrowthPanel', upgradeName(id), 11), id).toBe(id === 'U05' ? 'ach_a03_spark_on_wick' : iconQueryIdForUpgrade(id));
    }
    expect(semanticAuxRowIcon('GrowthPanel', '不存在的强化', 0)).toBe('ui_growth');
    expect(semanticAuxRowIcon('GrowthPanel', '  长明灯油  ', 3)).toBe('upgrade01_eternal_lamp_oil');

    const earlyWeapons: Array<[string, string]> = [
      ['镇魂铃', 'weapon_w03_soul_bell'], ['桃木剑', 'weapon_w04_peach_sword'], ['香炉', 'weapon_w05_censer'],
      ['纸鹤', 'weapon_w06_paper_crane'], ['墨障', 'weapon_w07_ink_ward'], ['爆竹', 'weapon_w08_firecracker'],
    ];
    for (const [i, [name, key]] of earlyWeapons.entries()) {
      expect(semanticAuxRowIcon('EarlyUnlockPanel', name, i, '● 共享基础武器 6'), name).toBe(key);
      expect(REAL_IDS.has(key), key).toBe(true);
      // The hero tab must not resolve a weapon name to either its old index icon or a hero icon.
      expect(semanticAuxRowIcon('EarlyUnlockPanel', name, i, '● 英雄 6'), name + ' on wrong tab').toBe('ui_new_unlock');
    }
    const heroes = heroCfgList(); expect(heroes).toHaveLength(6);
    for (const [i, row] of heroes.entries()) {
      const id = String(row.id), key = iconQueryIdForHero(id); expect(key, id).not.toBeNull(); expect(REAL_IDS.has(key!), id).toBe(true);
      expect(semanticAuxRowIcon('EarlyUnlockPanel', heroName(id), i, '● 英雄 6'), id).toBe(key);
      expect(semanticAuxRowIcon('EarlyUnlockPanel', heroName(id), i, '● 共享基础武器 6'), id + ' on wrong tab').toBe('ui_new_unlock');
    }
    expect(semanticAuxRowIcon('EarlyUnlockPanel', '香炉', 3)).toBe('weapon_w05_censer');
    expect(semanticAuxRowIcon('EarlyUnlockPanel', '不存在的解锁项', 3, '● 共享基础武器 6')).toBe('ui_new_unlock');

    // Codex: seen item resolves through the selected category, while ??? never leaks colour or art.
    for (const [name, key] of earlyWeapons) {
      expect(semanticAuxRowIcon('CodexPanel', name, 0, '● 武器 34/34'), name).toBe(key);
      expect(semanticAuxRowIcon('CodexPanel', name, 0, '● 敌人 14/14'), name + ' must not resolve in another category tab').toBe('ui_codex');
    }
    const variants = skinVariantsForWeapon('W10'); expect(variants.length).toBe(2);
    const variantKeys = variants.map(skin => iconQueryIdForWeapon('W10', skin));
    expect(new Set(variantKeys).size).toBe(2);
    for (const [i, skin] of variants.entries()) {
      expect(semanticAuxRowIcon('CodexPanel', weaponName('W10', skin), i, '● 武器 34/34'), skin).toBe(variantKeys[i]);
      expect(REAL_IDS.has(String(variantKeys[i])), skin).toBe(true);
    }
    const passiveSeen = passiveSlotIds().filter(id => !!iconQueryIdForPassive(id));
    const enemySeen = enemySlotIds().filter(id => !!iconQueryIdForEnemy(id));
    const mapsSeen = mapObjectSlotIds().filter(id => !!iconQueryIdForLandmark(id));
    expect(passiveSeen.length).toBeGreaterThanOrEqual(8); expect(enemySeen.length).toBeGreaterThanOrEqual(12); expect(mapsSeen.length).toBe(4);
    for (const id of passiveSeen) { const key = iconQueryIdForPassive(id)!; expect(semanticAuxRowIcon('CodexPanel', passiveName(id), 0, '○ 被动 12/12'), id).toBe(key); expect(REAL_IDS.has(key), key).toBe(true); }
    for (const id of enemySeen) { const key = iconQueryIdForEnemy(id)!; expect(semanticAuxRowIcon('CodexPanel', enemyName(id), 0, '○ 敌人 15/15'), id).toBe(key); expect(REAL_IDS.has(key), key).toBe(true); }
    for (const id of mapsSeen) { const key = iconQueryIdForLandmark(id)!; expect(semanticAuxRowIcon('CodexPanel', mapObjectName(id), 0, '○ 地图物件 4/4'), id).toBe(key); expect(REAL_IDS.has(key), key).toBe(true); }
    for (const tab of ['● 武器 0/34', '○ 被动 0/12', '○ 敌人 0/15', '○ 地图物件 0/4']) expect(semanticAuxRowIcon('CodexPanel', '???', 0, tab)).toBe('ui_lock');
    expect(semanticAuxRowIcon('CodexPanel', '还未见到的条目', 0, '● 武器 0/34')).toBe('ui_codex');
    expect(semanticAuxRowIcon('CodexPanel', '香炉', 0, '● 武器 1/34')).toBe('weapon_w05_censer');

    const achievements = achievementCfgList(); expect(achievements).toHaveLength(36);
    const names = new Set<string>();
    for (const [i, row] of achievements.entries()) {
      const id = String(row.id), name = achievementName(id), key = iconQueryIdForAchievement(id);
      expect(name, id).not.toBe(''); expect(key, id).not.toBeNull(); expect(REAL_IDS.has(String(key)), id).toBe(true);
      names.add(name);
      expect(semanticAuxRowIcon('AchievementsPanel', name, (i + 17) % 36), id).toBe(key);
    }
    expect(names.size).toBe(36);
    expect(semanticAuxRowIcon('AchievementsPanel', '???', 0)).toBe('ui_lock');
    expect(semanticAuxRowIcon('AchievementsPanel', '还未完成', 0)).toBe('ui_achievement_trophy');
  });

  it('updates visible row sprites when real names and the selected unlock tab change', () => {
    const scene = buildScene(); const { atlas, native } = makeAtlas();
    const growth = must(scene.uiLayer, 'GrowthPanel');
    const growthIds = ['U07', 'U08', 'U09', 'U10', 'U11', 'U12'];
    growthIds.forEach((id, i) => setText(must(must(must(growth, 'ListRoot'), 'Item' + i), 'NameLabel'), upgradeName(id)));
    const early = must(scene.uiLayer, 'EarlyUnlockPanel');
    setText(must(must(early, 'Tab0'), 'Label'), '● 共享基础武器 6'); setText(must(must(early, 'Tab1'), 'Label'), '○ 英雄 6');
    const weaponIds = ['W03', 'W04', 'W05', 'W06', 'W07', 'W08'];
    weaponIds.forEach((id, i) => setText(must(must(must(early, 'ListRoot'), 'Item' + i), 'NameLabel'), weaponName(id)));
    const codex = must(scene.uiLayer, 'CodexPanel');
    setText(must(must(codex, 'Tab0'), 'Label'), '● 武器 6/34');
    const seenIds = ['W05', 'W06', 'W07', 'W08', 'W03', 'W04'];
    seenIds.forEach((id, i) => setText(must(must(must(codex, 'ListRoot'), 'Item' + i), 'NameLabel'), weaponName(id)));
    const achievements = must(scene.uiLayer, 'AchievementsPanel');
    const achievementIds = achievementCfgList().slice(0, 6).map(row => String(row.id));
    achievementIds.forEach((id, i) => setText(must(must(must(achievements, 'ListRoot'), 'Item' + i), 'NameLabel'), achievementName(id)));
    const skin = new NativeSkin(atlas, asRoots(scene.roots), computeNativeViewport(360, 740, 2, { top: 24, bottom: 16 }));
    expect(skin.apply().missing).toBe(0);
    const frame = (key: string | null | undefined) => { expect(key).toBeTruthy(); return native.frame(String(key)); };
    growthIds.forEach((id, i) => expect(spriteOf(must(scene.uiLayer, 'SkinItem_GrowthPanel_' + i))!.spriteFrame, id).toBe(frame(iconQueryIdForUpgrade(id))));
    weaponIds.forEach((id, i) => expect(spriteOf(must(scene.uiLayer, 'SkinItem_EarlyUnlockPanel_' + i))!.spriteFrame, id).toBe(frame(iconQueryIdForWeapon(id))));
    seenIds.forEach((id, i) => expect(spriteOf(must(scene.uiLayer, 'SkinItem_CodexPanel_' + i))!.spriteFrame, id).toBe(frame(iconQueryIdForWeapon(id))));
    achievementIds.forEach((id, i) => expect(spriteOf(must(scene.uiLayer, 'SkinItem_AchievementsPanel_' + i))!.spriteFrame, id).toBe(frame(iconQueryIdForAchievement(id))));
    // Switching the active EarlyUnlock tab re-reads the same names as heroes without rebuilding the scene.
    setText(must(must(early, 'Tab0'), 'Label'), '○ 共享基础武器 6'); setText(must(must(early, 'Tab1'), 'Label'), '● 英雄 6');
    const heroIds = heroCfgList().map(row => String(row.id));
    heroIds.forEach((id, i) => setText(must(must(must(early, 'ListRoot'), 'Item' + i), 'NameLabel'), heroName(id)));
    expect(skin.apply().missing).toBe(0);
    heroIds.forEach((id, i) => expect(spriteOf(must(scene.uiLayer, 'SkinItem_EarlyUnlockPanel_' + i))!.spriteFrame, id).toBe(frame(iconQueryIdForHero(id))));
    skin.dispose();
  });

  it('rebinds footer icons from semantic action labels on initial layout and live relayout', () => {
    const scene = buildScene(); const { atlas, native } = makeAtlas();
    const growth = must(scene.uiLayer, 'GrowthPanel'); setText(must(must(growth, 'ConfirmButton'), 'Label'), '每日额外金币（开发模拟）');
    const codex = must(scene.uiLayer, 'CodexPanel'); setText(must(must(codex, 'ConfirmButton'), 'Label'), '子筛：基础');
    const achievements = must(scene.uiLayer, 'AchievementsPanel'); setText(must(must(achievements, 'ConfirmButton'), 'Label'), '确认');
    const skin = new NativeSkin(atlas, asRoots(scene.roots), computeNativeViewport(360, 740, 2, { top: 24, bottom: 16 }));
    expect(skin.apply().missing).toBe(0);
    const frameAt = (panel: FNode, icon: string) => spriteOf(must(must(panel, 'ConfirmButton'), 'SkinIcon_' + icon))!.spriteFrame;
    expect(frameAt(growth, 'ui_confirm')).toBe(native.frame('ui_coin'));
    expect(frameAt(codex, 'ui_confirm')).toBe(native.frame('ui_codex'));
    expect(frameAt(achievements, 'ui_confirm')).toBe(native.frame('ui_confirm'));
    // A real text refresh followed by layout updates the same decorative node, no rebuild or duplicate icon.
    setText(must(must(achievements, 'ConfirmButton'), 'Label'), '打开图鉴');
    skin.setViewport({ width: 390, height: 844, safeTop: 24, safeBottom: 16 });
    expect(frameAt(achievements, 'ui_confirm')).toBe(native.frame('ui_codex'));
    expect(walk(achievements).filter(n => n.name === 'SkinIcon_ui_confirm')).toHaveLength(1);
    skin.dispose();
  });
});
