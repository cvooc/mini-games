/**
 * Independent v0.17 native-scenes gate:
 * - authored scenes exist as real serialized Cocos scene assets (not only Main.scene)
 * - GameHost / persistent NativeApp uses director.loadScene and survives detach/reattach
 * - World layer strategy puts ground/decal/scenery below gameplay actors
 * - runtime viewport remains dynamic in portrait and landscape
 * - NativeSkin consumes real NativeAtlas frames for hero and UI icons
 */
import { readFileSync, readdirSync, statSync, existsSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';

const cc = vi.hoisted(() => {
  class FakeColor { static WHITE = new FakeColor(255,255,255,255); r:number;g:number;b:number;a:number; constructor(r=0,g=0,b=0,a=255){this.r=r;this.g=g;this.b=b;this.a=a;} }
  class FakeVec2 { x:number;y:number; constructor(x=0,y=0){this.x=x;this.y=y;} }
  class FakeVec3 { x:number;y:number;z:number; constructor(x=0,y=0,z=0){this.x=x;this.y=y;this.z=z;} }
  class FakeSize { width:number;height:number; constructor(w=0,h=0){this.width=w;this.height=h;} }
  class FakeRect { x:number;y:number;width:number;height:number; constructor(x=0,y=0,w=0,h=0){this.x=x;this.y=y;this.width=w;this.height=h;} }
  class FakeImageAsset { width=256; height=256; }
  class FakeJsonAsset { json: unknown = null; }
  class FakeTexture2D { static Filter = { NEAREST: 0, LINEAR: 1 }; image: unknown = null; setFilters(): void {} }
  class FakeSpriteFrame { texture: unknown=null; rect: unknown=null; originalSize: unknown=null; offset: unknown=null; packable=true; }
  class FakeUITransform {
    static __name='UITransform'; node: FakeNode | null = null; width=0; height=0; anchorX=0.5; anchorY=0.5;
    contentSize = { width: 0, height: 0 };
    setContentSize(w:number,h:number){ this.width=w; this.height=h; this.contentSize.width=w; this.contentSize.height=h; }
    setAnchorPoint(x:number,y:number){ this.anchorX=x; this.anchorY=y; }
  }
  class FakeSprite { static __name='Sprite'; static SizeMode={CUSTOM:0,RAW:2}; static Type={SIMPLE:0}; node: FakeNode|null=null; spriteFrame:unknown=null; sizeMode=0; type=0; color: FakeColor|null=null; }
  class FakeLabel { static __name='Label'; static Overflow={NONE:0,CLAMP:1,SHRINK:2,RESIZE_HEIGHT:3}; node: FakeNode|null=null; string=''; overflow=0; fontSize=24; lineHeight=28; color: FakeColor|null=null; }
  class FakeButton { static __name='Button'; static Transition={NONE:0,COLOR:1,SCALE:2}; static EventType={CLICK:'click'}; node: FakeNode|null=null; interactable=true; transition=0; }
  class FakeGraphics { static __name='Graphics'; node: FakeNode|null=null; fillColor: FakeColor|null=null; strokeColor: FakeColor|null=null; lineWidth=1; clear(){} rect(){} roundRect(){} fill(){} stroke(){} circle(){} moveTo(){} lineTo(){} strokeColorSet(){} }
  class FakeNode {
    static EventType = { TOUCH_START:'touch-start', TOUCH_MOVE:'touch-move', TOUCH_END:'touch-end', TOUCH_CANCEL:'touch-cancel', CLICK:'click' };
    name:string; parent: FakeNode|null=null; children: FakeNode[]=[]; active=true; destroyed=false; components: any[]=[];
    position={x:0,y:0,z:0}; scale={x:1,y:1,z:1}; private listeners = new Map<string, Function[]>();
    constructor(name='Node'){this.name=name;}
    get activeInHierarchy(): boolean { let n: FakeNode|null=this; while(n){ if(!n.active) return false; n=n.parent;} return true; }
    addChild(child: FakeNode){ if(child.parent) child.removeFromParent(); child.parent=this; this.children.push(child); return child; }
    addComponent(Ctor: any){ let c=this.components.find(x=>x instanceof Ctor); if(!c){ c=new Ctor(); c.node=this; this.components.push(c);} return c; }
    getComponent(Ctor: any){ if(typeof Ctor==='string') return this.components.find(c=>c.constructor.__name===Ctor.replace(/^cc\./,'')) ?? null; return this.components.find(c=>c instanceof Ctor) ?? null; }
    setPosition(x:number,y:number,z=0){this.position.x=x;this.position.y=y;this.position.z=z;return this;}
    setScale(x:number,y:number,z=1){this.scale.x=x;this.scale.y=y;this.scale.z=z;return this;}
    setSiblingIndex(index:number){const p=this.parent;if(!p)return;const at=p.children.indexOf(this);if(at<0)return;p.children.splice(at,1);p.children.splice(Math.max(0,Math.min(index,p.children.length)),0,this);}
    removeFromParent(){if(!this.parent)return;const p=this.parent;const i=p.children.indexOf(this);if(i>=0)p.children.splice(i,1);this.parent=null;}
    destroy(){this.destroyed=true;this.removeFromParent();return true;}
    getChildByName(name:string){return this.children.find(c=>c.name===name) ?? null;}
    on(ev:string,fn:Function,target?:unknown){const a=this.listeners.get(ev) ?? [];a.push(fn.bind(target ?? this));this.listeners.set(ev,a);}
    off(ev:string,fn:Function,_target?:unknown){const a=this.listeners.get(ev) ?? [];const idx=a.findIndex(x=>x.name===fn.name);if(idx>=0)a.splice(idx,1);}
    emit(ev:string,...args:unknown[]){for(const fn of this.listeners.get(ev) ?? [])fn(...args);}
    getComponentInChildren(Ctor:any){for(const c of this.children){const x=c.getComponent(Ctor);if(x)return x;}return null;}
    getComponentsInChildren(Ctor:any){const out:any[]=[];const w=(n:FakeNode)=>{const x=n.getComponent(Ctor);if(x)out.push(x);for(const c of n.children)w(c);};w(this);return out;}
  }
  const loadCalls: Array<{name:string; cb:Function|null}> = [];
  const designCalls: Array<{w:number;h:number;policy:number}> = [];
  const editorNames = { ImageAsset: FakeImageAsset, Rect: FakeRect, Size: FakeSize, SpriteFrame: FakeSpriteFrame, Texture2D: FakeTexture2D, Vec2: FakeVec2, Vec3: FakeVec3, Button: FakeButton, Color: FakeColor, Graphics: FakeGraphics, JsonAsset: FakeJsonAsset, Label: FakeLabel, Node: FakeNode, UITransform: FakeUITransform, Sprite: FakeSprite, _decorator:{ccclass:()=>((c:any)=>c)}, Component: class { node: FakeNode|null=null; },};
  const stubs: Record<string, any> = {
    ...editorNames,
    ResolutionPolicy: { SHOW_ALL: 2, EXACT_FIT: 0, NO_BORDER: 1, FIXED_WIDTH: 3, FIXED_HEIGHT: 4 },
    HorizontalTextAlignment: { LEFT:0,CENTER:1,RIGHT:2 }, math: { clamp: (v:number,a:number,b:number)=>Math.max(a,Math.min(b,v)) },
    VerticalTextAlignment: { TOP:0,CENTER:1,BOTTOM:2 },
    director: { loadScene(name:string, cb?:Function){ loadCalls.push({name,cb:cb ?? null}); return true; } },
    view: { setDesignResolutionSize(w:number,h:number,policy:number){ designCalls.push({w,h,policy}); }, setCanvasSize(){} },
    resources: { load(){ /* deliberately unresolved: boots until loader; tests stay deterministic */ } },
    EventTouch: class {},
    instantiate(tpl: FakeNode){ return new FakeNode(tpl?.name ?? 'Instance'); },
  };
  return { ...stubs, loadCalls, designCalls, FakeNode, FakeImageAsset, FakeSprite, FakeSpriteFrame, FakeUITransform, FakeButton, FakeLabel, FakeColor };
});
vi.mock('cc', () => ({ ...cc, __esModule: true }));

import type { ImageAsset as CocosImageAsset, Node as CocosNode } from 'cc';
import { NativeApp, NATIVE_SCENE_NAMES, acquireNativeApp, detachNativeApp, disposeSharedNativeApp, getSharedNativeApp, resolveNativeSceneKey, type NativeRoots } from '../../../cocos/time-survival/assets/scripts/cocos/NativeApp';
import { NativeAtlas } from '../../../cocos/time-survival/assets/scripts/cocos/NativeAtlas';
import { NativeSkin } from '../../../cocos/time-survival/assets/scripts/cocos/NativeSkin';
import { computeNativeViewport } from '../../../cocos/time-survival/assets/scripts/app/native-layout';

function asRoots(r: { uiLayer: FNode; battleLayer: FNode; modalLayer: FNode }): NativeRoots { return r as unknown as NativeRoots; }
function asNode(n: FNode): CocosNode { return n as unknown as CocosNode; }
function asImage(n: object): CocosImageAsset { return n as unknown as CocosImageAsset; }

const ASSETS = resolve(process.cwd(), 'cocos/time-survival/assets');
const RUNTIME_ATLAS = resolve(ASSETS, 'resources/graphics/pixel-atlas.json');
type FNode = InstanceType<typeof cc.FakeNode>;
type FUITransform = InstanceType<typeof cc.FakeUITransform>;

const EXPECTED_PAGE: Record<string, string> = {
  BootScene:'BootPage', HomeScene:'HomePage', StageScene:'StagePage', HeroScene:'HeroPage', LoadingScene:'LoadingPage',
  BattleScene:'BattleHud', UpgradeScene:'UpgradePage', ChestScene:'ChestPage', PauseScene:'PausePage', SettlementScene:'SettlementPage',
  GrowthScene:'GrowthPanel', SettingsScene:'SettingsPanel', ProfileScene:'ProfilePanel', HowToScene:'HowToPanel', CodexScene:'CodexPanel',
  AchievementsScene:'AchievementsPanel', EarlyUnlockScene:'EarlyUnlockPanel',
};
function walkFiles(dir: string): string[] { const out: string[] = []; for (const name of readdirSync(dir)) { const p = join(dir, name); if (statSync(p).isDirectory()) out.push(...walkFiles(p)); else out.push(p); } return out; }
function scenePath(key: string): string { return resolve(ASSETS, 'scenes', key + '.scene'); }
function sceneData(key: string): any[] { return JSON.parse(readFileSync(scenePath(key), 'utf8')); }
function refIndex(v: any): number | null { return v && typeof v === 'object' && typeof v.__id__ === 'number' ? v.__id__ : null; }
function nodeMap(data: any[]): Map<string, any> { const m = new Map<string, any>(); data.forEach((o, i) => { if (o?.__type__ === 'cc.Node') m.set(o._name, { ...o, __index: i }); }); return m; }
function childNodeNames(data: any[], node: any): string[] { return (node?._children ?? []).map((r: any) => data[refIndex(r)!]?._name).filter(Boolean); }
function componentTypes(data: any[], node: any): string[] { return (node?._components ?? []).map((r: any) => data[refIndex(r)!]?.__type__).filter(Boolean); }
function makeNode(name: string, w = 0, h = 0, x = 0, y = 0): FNode { const n = new cc.FakeNode(name); const ui = n.addComponent(cc.FakeUITransform); ui.setContentSize(w,h); n.setPosition(x,y,0); return n; }
function addNode(parent: FNode, name: string, w=0, h=0, x=0, y=0): FNode { const n=makeNode(name,w,h,x,y); parent.addChild(n); return n; }
function walkNodes(root: FNode): FNode[] { const out:FNode[]=[];const q:FNode[]=[root];while(q.length){const n=q.shift()!;out.push(n);for(const c of n.children)q.push(c);}return out; }
function fakeRoots() {
  const uiLayer = makeNode('UILayer',720,1280); const battleLayer = makeNode('BattleLayer',720,1280); const modalLayer = makeNode('ModalLayer',720,1280);
  return { uiLayer, battleLayer, modalLayer };
}
afterEach(() => { try { disposeSharedNativeApp(); } catch { /* best effort */ } delete (globalThis as any).innerWidth; delete (globalThis as any).innerHeight; delete (globalThis as any).devicePixelRatio; cc.loadCalls.length = 0; cc.designCalls.length = 0; vi.restoreAllMocks(); });

describe('native scene assets and registry (DEC-28)', () => {
  it('ships every screen as a real serialized Cocos scene with unique UUID metadata, not just Main.scene', () => {
    const files = walkFiles(ASSETS).filter(p => p.endsWith('.scene'));
    const available = new Set(files.map(p => p.slice(0, -'.scene'.length).split(/[\\/]/).pop()));
    const missing = NATIVE_SCENE_NAMES.filter(k => !available.has(k));
    expect(missing, 'missing native scene assets: ' + missing.join(', ')).toEqual([]);
    expect(new Set(NATIVE_SCENE_NAMES).size).toBe(17);
    const uuids = new Set<string>();
    for (const key of NATIVE_SCENE_NAMES) {
      const p = scenePath(key); const mp = p + '.meta';
      expect(existsSync(p), p).toBe(true); expect(existsSync(mp), mp).toBe(true);
      const meta = JSON.parse(readFileSync(mp, 'utf8'));
      expect(meta.importer).toBe('scene'); expect(meta.uuid).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/);
      expect(uuids.has(meta.uuid), 'duplicate scene UUID ' + meta.uuid).toBe(false); uuids.add(meta.uuid);
      const data = sceneData(key); const nodes = nodeMap(data);
      expect(data[0].__type__).toBe('cc.SceneAsset'); expect(data[1].__type__).toBe('cc.Scene'); expect(data[1]._name).toBe(key);
      const names = new Set(nodes.keys());
      for (const required of ['Canvas','Camera','GameHost','BattleLayer','UILayer','ModalLayer']) expect(names.has(required), key + ' missing node ' + required).toBe(true);
      expect(childNodeNames(data, nodes.get('Canvas')).sort()).toEqual(expect.arrayContaining(['Camera','GameHost']));
      expect(childNodeNames(data, nodes.get('GameHost')).sort()).toEqual(expect.arrayContaining(['BattleLayer','UILayer','ModalLayer']));
      const hostTypes = componentTypes(data, nodes.get('GameHost'));
      expect(hostTypes.some(t => !String(t).startsWith('cc.')), key + ' GameHost must carry the custom GameHost script component').toBe(true);
      const expectedPage = EXPECTED_PAGE[key];
      expect(names.has(expectedPage), key + ' must author page root ' + expectedPage).toBe(true);
    }
  });

  it('maps each main route and auxiliary page to its native scene and no longer relies on Main subnode switching', () => {
    const src = readFileSync(resolve(ASSETS, 'scripts/cocos/NativeApp.ts'), 'utf8');
    expect(src).toMatch(/export const NATIVE_SCENE_NAMES: readonly NativeSceneKey\[\] = \[.*'BootScene'.*'EarlyUnlockScene'\]/s);
    const main: Record<string,string> = { Boot:'BootScene',Home:'HomeScene',Stage:'StageScene',Hero:'HeroScene',Loading:'LoadingScene',Battle:'BattleScene',Upgrade:'UpgradeScene',Chest:'ChestScene',Pause:'PauseScene',Settlement:'SettlementScene' };
    for (const [screen,key] of Object.entries(main)) expect(src).toMatch(new RegExp('\\b' + screen + ":\\s*'" + key + "'"));
    const aux: Record<string,string> = { growth:'GrowthScene',settings:'SettingsScene',profile:'ProfileScene',howto:'HowToScene',codex:'CodexScene',achievements:'AchievementsScene',earlyUnlock:'EarlyUnlockScene' };
    for (const [page,key] of Object.entries(aux)) expect(src).toMatch(new RegExp('\\b' + page + ":\\s*'" + key + "'"));
    expect(src).toContain('director.loadScene(target');
    expect(src).not.toMatch(/director\.getScene\(/);
    for (const key of NATIVE_SCENE_NAMES) {
      expect(resolveNativeSceneKey(key)).toBe(key);
      expect(resolveNativeSceneKey(key.replace(/Scene$/, ''))).toBe(key);
    }
    expect(resolveNativeSceneKey('Main')).toBe('BootScene');
    expect(resolveNativeSceneKey('UnknownPlace')).toBeNull();
  });

  it('keeps one persistent NativeApp across detach/director reattachment and preserves viewport state', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const rootsA = fakeRoots(); const rootsB = fakeRoots();
    const app = acquireNativeApp(asRoots(rootsA), 'HomeScene');
    expect(app).toBeInstanceOf(NativeApp); expect(getSharedNativeApp()).toBe(app);
    expect(app!.sceneKey).toBe('HomeScene'); expect(app!.isDisposed()).toBe(false);
    const hook = (globalThis as any).__TIME_SURVIVAL__;
    expect(hook && typeof hook.getState === 'function' && typeof hook.getHitRegions === 'function').toBe(true);
    detachNativeApp(asRoots(rootsA));
    expect(app!.isDisposed()).toBe(false);
    const again = acquireNativeApp(asRoots(rootsB), 'BattleScene');
    expect(again).toBe(app); expect(again!.sceneKey).toBe('BattleScene'); expect(again!.roots).toBe(rootsB);
    // Cross-screen flow requests a real director.loadScene with a persistent callback guard.
    (again as any).requestScene('PauseScene');
    expect(cc.loadCalls.at(-1)?.name).toBe('PauseScene');
    expect(again!.isTransitioning()).toBe(true);
    expect(cc.loadCalls.at(-1)?.cb).toBeTypeOf('function');
    cc.loadCalls.at(-1)!.cb!(null);
    // Real director.loadScene replaces the scene; its new GameHost reattaches the same app.
    detachNativeApp(asRoots(rootsB));
    const rootsC = fakeRoots();
    const resumed = acquireNativeApp(asRoots(rootsC), 'PauseScene');
    expect(resumed).toBe(app); expect(resumed!.sceneKey).toBe('PauseScene');
    expect(resumed!.isTransitioning()).toBe(false);
    // Dynamic landscape viewport on the live persistent app.
    (globalThis as any).innerWidth = 844; (globalThis as any).innerHeight = 390; (globalThis as any).devicePixelRatio = 2;
    resumed!.applyViewport();
    const land = again!.getViewport()!;
    expect(land.landscape).toBe(true); expect(land.width).toBeGreaterThan(960); expect(land.height).toBe(720);
    expect(cc.designCalls.at(-1)).toEqual({ w: land.width, h: land.height, policy: 2 });
    // And back to tall portrait without rebuilding the controller.
    (globalThis as any).innerWidth = 390; (globalThis as any).innerHeight = 844; (globalThis as any).devicePixelRatio = 2;
    resumed!.applyViewport();
    const port = again!.getViewport()!;
    expect(port.portrait).toBe(true); expect(port.width).toBe(720); expect(port.height).toBeGreaterThan(1500);
    expect(computeNativeViewport(390,844,2).height).toBeLessThanOrEqual(2400);
    warn.mockRestore();
  });

  it('keeps GameHost teardown detach-only and places ground/decal/scenery below gameplay actors', () => {
    const host = readFileSync(resolve(ASSETS, 'scripts/app/GameHost.ts'), 'utf8');
    expect(host).toContain('acquireNativeApp(this.roots, sceneName)');
    expect(host).toContain('detachNativeApp(this.roots)');
    expect(host).not.toContain('disposeSharedNativeApp');
    expect(host).toContain('setCanvasSize(width, height)');
    const world = readFileSync(resolve(ASSETS, 'scripts/cocos/NativeWorld.ts'), 'utf8');
    expect(world).toMatch(/const order: Array<Node \| null \| undefined> = \[this\.tpl\.grid, this\.tpl\.groundLayer, this\.tpl\.decalLayer, this\.tpl\.sceneryLayer\]/);
    expect(world).toMatch(/n\.setSiblingIndex\(index\)/);
    expect(world.indexOf('this.enforceZOrder()', world.indexOf('constructor'))).toBeGreaterThan(-1);
    // Authored serialized BattleLayer/WorldRoot must contain the backdrop and all actor templates for the runtime strategy.
    for (const key of ['BattleScene']) {
      if (!existsSync(scenePath(key))) continue;
      const data = sceneData(key); const nodes = nodeMap(data);
      const wr = nodes.get('WorldRoot'); expect(wr, key + ' missing WorldRoot').toBeTruthy();
      const children = childNodeNames(data, wr);
      for (const child of ['GroundGrid','GroundLayer','DecalLayer','SceneryLayer','Template_Player','Template_Enemy']) expect(children, key + '/' + child).toContain(child);
    }
  });
});

describe('runtime NativeAtlas -> NativeSkin integration and dynamic hit regions', () => {
  it('binds every requested decoration to a real SpriteFrame from the runtime atlas, including hero and control icons', () => {
    const raw = JSON.parse(readFileSync(RUNTIME_ATLAS, 'utf8')) as { sprites: Record<string,{x:number;y:number;w:number;h:number}> };
    const atlas = new NativeAtlas(raw, asImage(new cc.FakeImageAsset()));
    expect(atlas.ready).toBe(true); expect(atlas.size()).toBeGreaterThanOrEqual(242);
    for (const id of ['hero_c01_wen_deng','hero_c02_shi_san','hero_c03_qing_he','hero_c04_a_zhi','hero_c05_sword_apprentice','hero_c06_outlaw_gunner','ui_title_emblem','ui_arrow_right','ui_confirm','ui_heart']) expect(atlas.frame(id), id).toBeTruthy();
    const ui = makeNode('UILayer',720,1280); const modal = makeNode('ModalLayer',720,1280);
    const home = addNode(ui,'HomePage',720,1280); addNode(home,'TitleLabel',660,110,0,400); addNode(home,'Footer',640,44,0,-574);
    for (const name of ['StartButton','GrowthButton','SettingsButton','AchievementsButton','CodexButton','HowToButton','ProfileButton','EarlyUnlockButton']) { const b=addNode(home,name,360,62); addNode(b,'Label',300,40); }
    for (let i=0;i<6;i++) addNode(home,'HeroButton'+i,300,100,0,200-i*90);
    const skin = new NativeSkin(atlas, { uiLayer: asNode(ui), modalLayer: asNode(modal), auxHost: null }, computeNativeViewport(390,844,2));
    const stats = skin.apply();
    expect(stats.missing).toBe(0); expect(stats.ready).toBe(true); expect(stats.pages).toBeGreaterThanOrEqual(1); expect(stats.sprites).toBeGreaterThan(0);
    const all = walkNodes(home).filter(n => n.getComponent(cc.FakeSprite));
    expect(all.length).toBeGreaterThan(0);
    for (const n of all) expect(n.getComponent(cc.FakeSprite)!.spriteFrame).toBeInstanceOf(cc.FakeSpriteFrame);
    const hero = all.find(n => n.name.includes('hero_c01_wen_deng'));
    expect(hero, 'HomePage must attach the real hero_c01 SpriteFrame').toBeTruthy();
    expect(hero!.getComponent(cc.FakeSprite)!.spriteFrame).toBe(atlas.frame('hero_c01_wen_deng'));
    const control = all.find(n => n.name.includes('ui_arrow_right'));
    expect(control, 'StartButton must attach a real ui icon SpriteFrame').toBeTruthy();
    expect((control!.getComponent(cc.FakeSprite)!.spriteFrame as any).texture).toBeTruthy();
    expect(atlas.frame('definitely_missing_frame')).toBeNull(); expect(atlas.missingIds()).toContain('definitely_missing_frame');
    skin.dispose();
  });

  it('getHitRegions reports logical bounds using dynamic viewport center and excludes inactive/hidden buttons', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const roots = fakeRoots();
    const boot = addNode(roots.uiLayer,'BootPage',720,1280);
    const btn = addNode(boot,'RetryButton',360,96); btn.addComponent(cc.FakeButton); addNode(btn,'Label',320,60);
    const hidden = addNode(boot,'HiddenButton',200,80); hidden.active=false; hidden.addComponent(cc.FakeButton);
    const app = new NativeApp(asRoots(roots),'BootScene') as any;
    app.attached = true; app.bindSceneNodes(); app.applyViewport();
    const regions = app.hitRegions();
    expect(regions.map((r:any)=>r.id)).toEqual(['RetryButton']);
    const region = regions[0]; const vp = app.getViewport();
    expect(region.w).toBe(360); expect(region.h).toBe(96);
    expect(region.cx).toBeGreaterThan(0); expect(region.cx).toBeLessThan(vp.width);
    expect(region.cy).toBeGreaterThan(0); expect(region.cy).toBeLessThan(vp.height);
    expect(region.x).toBeCloseTo(region.cx - 180, 6); expect(region.y).toBeCloseTo(region.cy - 48, 6);
    expect(region.x).toBeGreaterThanOrEqual(0); expect(region.y).toBeGreaterThanOrEqual(0);
    expect(region.x + region.w).toBeLessThanOrEqual(vp.width + 1e-6); expect(region.y + region.h).toBeLessThanOrEqual(vp.height + 1e-6);
    expect(regions.some((r:any)=>r.id==='HiddenButton')).toBe(false);
    app.dispose(); warn.mockRestore();
  });
});
