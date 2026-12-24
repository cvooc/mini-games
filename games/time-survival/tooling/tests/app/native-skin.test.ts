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
  return { FakeColor, FakeRect, FakeSize, FakeVec2, FakeTexture2D, FakeSpriteFrame, FakeUITransform, FakeSprite, FakeNode };
});

vi.mock('cc', () => ({
  Color: cc.FakeColor, Node: cc.FakeNode, Sprite: cc.FakeSprite, UITransform: cc.FakeUITransform,
  Rect: cc.FakeRect, Size: cc.FakeSize, Vec2: cc.FakeVec2, Texture2D: cc.FakeTexture2D, SpriteFrame: cc.FakeSpriteFrame,
}));

import type { ImageAsset, Node } from 'cc';
import { NativeAtlas } from '../../../cocos/time-survival/assets/scripts/cocos/NativeAtlas';
import { NativeSkin, type NativeSkinRootsInput, type SkinStats } from '../../../cocos/time-survival/assets/scripts/cocos/NativeSkin';
import { computeNativeViewport, computePageLayout, type NativeViewport, type Rect } from '../../../cocos/time-survival/assets/scripts/app/native-layout';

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
  const ui = n.addComponent(cc.FakeUITransform) as FUI; ui.setContentSize(w, h); n.setPosition(x, y, 0); return n;
}
function find(root: FNode, name: string): FNode | null {
  const q: FNode[] = [root];
  while (q.length) { const n = q.shift()!; if (n.name === name) return n; for (const c of n.children) q.push(c); }
  return null;
}
function must(root: FNode, name: string): FNode { const n = find(root, name); if (!n) throw new Error('missing node ' + name); return n; }
function ui(n: FNode): FUI { return n.getComponent(cc.FakeUITransform) as FUI; }
function spriteOf(n: FNode): FSprite | null { return n.getComponent(cc.FakeSprite) as FSprite | null; }
function wh(n: FNode) { const u = ui(n); return { width: u.width, height: u.height }; }
function rectOf(n: FNode, vp: NativeViewport): Rect { const { width, height } = wh(n); return { x: n.position.x + vp.width / 2 - width / 2, y: vp.height / 2 - n.position.y - height / 2, width, height }; }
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

function expectPanelLayout(skin: NativeSkin, scene: ReturnType<typeof buildScene>, vp: NativeViewport) {
  const page = computePageLayout(vp);
  for (const name of AUX) {
    const panel = must(scene.uiLayer, name);
    expect(rectOf(panel, vp)).toEqual({ x: 0, y: 0, width: vp.width, height: vp.height });
    const title = rectOf(must(panel, 'TitleLabel'), vp); const summary = rectOf(must(panel, 'SummaryLabel'), vp);
    expect(inside(title, page.header)).toBe(true); expect(inside(summary, page.header)).toBe(true);
    expect(overlaps(title, summary)).toBe(false);
    const tabs = ['Tab0', 'Tab1', 'Tab2', 'Tab3'].map((n) => rectOf(must(panel, n), vp));
    for (let i = 0; i < tabs.length; i += 1) {
      expect(inside(tabs[i], page.header)).toBe(true); expect(overlaps(tabs[i], title)).toBe(false); expect(overlaps(tabs[i], summary)).toBe(false);
      if (i > 0) { expect(overlaps(tabs[i - 1], tabs[i])).toBe(false); expect(tabs[i].x).toBeGreaterThan(tabs[i - 1].x + tabs[i - 1].width - 0.02); }
    }
    const list = must(panel, 'ListRoot'); const listRect = rectOf(list, vp);
    expect(listRect).toEqual({ x: 0, y: 0, width: vp.width, height: vp.height });
    const cells: Rect[] = [];
    for (let i = 0; i < 6; i += 1) {
      const item = must(list, 'Item' + i); const cell = rectOf(item, vp); cells.push(cell);
      expect(inside(cell, page.body)).toBe(true);
      for (let j = 0; j < i; j += 1) expect(overlaps(cells[j], cell)).toBe(false);
      const { width: w, height: h } = wh(item);
      const icon = must(item, 'SkinItem_' + name + '_' + i); const ir = localRect(icon, w, h);
      expect(inside(ir, { x: 0, y: 0, width: w, height: h })).toBe(true);
      const padX = Math.min(18, Math.max(10, w * 0.03));
      expect(ir.x).toBeLessThan(w / 2); expect(ir.x).toBeGreaterThanOrEqual(padX - 0.02); expect(ir.x).toBeLessThanOrEqual(padX + 0.02); expect([16, 32, 48].includes(ir.width)).toBe(true);
      const nameNode = must(item, 'NameLabel'); const nr = localRect(nameNode, w, h);
      expect(overlaps(nr, ir)).toBe(false);
      const names = ['NameLabel', 'MetaLabel', 'BodyLabel', 'StateLabel', 'PrimaryButton', 'SecondaryButton'];
      const rects = names.map((n) => localRect(must(item, n), w, h));
      const box = { x: 0, y: 0, width: w, height: h };
      for (const r of rects) { expect(inside(r, box)).toBe(true); expect(r.width).toBeGreaterThan(0); expect(r.height).toBeGreaterThan(0); }
      expect(nr.x).toBeGreaterThanOrEqual(padX - 0.02);
      // Labels/buttons are compact, have gaps at the icon rail, and never collide.
      expect(overlaps(rects[0], rects[1])).toBe(false); expect(overlaps(rects[2], rects[3])).toBe(false); expect(overlaps(rects[4], rects[5])).toBe(false);
      expect(rects[1].x).toBeGreaterThan(nr.x + nr.width - 0.02);
      expect(rects[3].x).toBeGreaterThan(rects[2].x + rects[2].width - 0.02);
      expect(rects[5].x).toBeGreaterThan(rects[4].x + rects[4].width - 0.02);
      expect(overlaps(rects[0], rects[2])).toBe(false); expect(overlaps(rects[2], rects[4])).toBe(false);
      // Inner labels remain inside enlarged hit buttons.
      const pl = rectOf(must(must(item, 'PrimaryButton'), 'Label'), vp); const pb = rects[4];
      // localRect instead of viewport coordinates for nested buttons.
      const pbut = must(item, 'PrimaryButton'); const pui = wh(pbut);
      const innerP = localRect(must(pbut, 'Label'), pui.width, pui.height);
      expect(inside(innerP, { x: 0, y: 0, width: pui.width, height: pui.height })).toBe(true);
      expect(pl.width).toBeGreaterThan(0);
      expect(overlaps(rects[4], rects[0])).toBe(false); expect(overlaps(rects[4], rects[2])).toBe(false);
    }
    for (const [i, n] of ['PrevButton', 'NextButton', 'BackButton', 'ConfirmButton', 'CancelButton'].entries()) {
      const r = rectOf(must(panel, n), vp); expect(inside(r, page.footer)).toBe(true);
      expect(r.width).toBeGreaterThanOrEqual(48); expect(r.height).toBeGreaterThanOrEqual(48);
      void i;
    }
    const back = rectOf(must(panel, 'BackButton'), vp); const confirm = rectOf(must(panel, 'ConfirmButton'), vp); const cancel = rectOf(must(panel, 'CancelButton'), vp);
    expect(overlaps(back, confirm)).toBe(false); expect(overlaps(confirm, cancel)).toBe(false);
    const prev = rectOf(must(panel, 'PrevButton'), vp); const next = rectOf(must(panel, 'NextButton'), vp);
    expect(overlaps(prev, next)).toBe(false);
    for (const b of [back, confirm, cancel]) { expect(overlaps(b, prev)).toBe(false); expect(overlaps(b, next)).toBe(false); }
    const titleParts = title; const summaryParts = summary;
    expect(overlaps(titleParts, tabs[0])).toBe(false); expect(overlaps(summaryParts, tabs[0])).toBe(false);
  }
  const modal = must(scene.modalLayer, 'AuxModal');
  expect(rectOf(modal, vp)).toEqual({ x: 0, y: 0, width: vp.width, height: vp.height });
  const safe = { x: 0, y: page.safeTop, width: vp.width, height: vp.height - page.safeTop - page.safeBottom };
  const mNames = ['TitleLabel', 'BodyLabel', 'PrimaryButton', 'SecondaryButton'];
  const mRects = mNames.map((n) => rectOf(must(modal, n), vp));
  for (const r of mRects) { expect(inside(r, safe)).toBe(true); expect(r.width).toBeGreaterThan(0); expect(r.height).toBeGreaterThan(0); }
  for (let i = 0; i < mRects.length; i += 1) for (let j = i + 1; j < mRects.length; j += 1) expect(overlaps(mRects[i], mRects[j])).toBe(false);
  expect(mRects[0].y).toBeLessThan(mRects[1].y); expect(mRects[1].y).toBeLessThan(mRects[2].y); expect(mRects[2].y).toBeLessThan(mRects[3].y);
  for (const n of ['PrimaryButton', 'SecondaryButton']) { const node = must(modal, n); const p = wh(node); const inner = localRect(must(node, 'Label'), p.width, p.height); expect(inside(inner, { x: 0, y: 0, width: p.width, height: p.height })).toBe(true); }
  void skin;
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
    // Panel title/summary are centered in the current logical width.
    expect(Math.abs(must(growth, 'TitleLabel').position.x)).toBeLessThan(0.02);
    expect(Math.abs(must(growth, 'TitleLabel').position.y - (vp.height / 2 - (computePageLayout(vp).header.y + computePageLayout(vp).header.height * 0.21)))).toBeLessThan(1);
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
    // Missing atlas is reported, never silently claimed ready.
    const unavailable = new NativeSkin(null, asRoots({ uiLayer: aux }), vp); const r3 = unavailable.apply();
    expect(r3.ready).toBe(false); expect(r3.sprites).toBe(0); expect(r3.missing).toBeGreaterThan(0);
    expect(() => unavailable.setViewport(vp)).not.toThrow(); expect(() => unavailable.dispose()).not.toThrow();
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
});
