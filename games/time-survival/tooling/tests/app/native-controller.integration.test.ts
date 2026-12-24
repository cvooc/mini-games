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
    convertToNodeSpaceAR(point: any){ return { x: point.x - this.width / 2, y: point.y - this.height / 2 }; }
    static __name='UITransform'; node: FakeNode | null = null; width=0; height=0; anchorX=0.5; anchorY=0.5;
    contentSize = { width: 0, height: 0 };
    setContentSize(w:number,h:number){ this.width=w; this.height=h; this.contentSize.width=w; this.contentSize.height=h; }
    setAnchorPoint(x:number,y:number){ this.anchorX=x; this.anchorY=y; }
  }
  class FakeSprite { static __name='Sprite'; static SizeMode={CUSTOM:0,RAW:2}; static Type={SIMPLE:0}; node: FakeNode|null=null; spriteFrame:unknown=null; sizeMode=0; type=0; color: FakeColor=new FakeColor(255,255,255,255); }
  class FakeLabel { static __name='Label'; static Overflow={NONE:0,CLAMP:1,SHRINK:2,RESIZE_HEIGHT:3}; static HorizontalAlign={LEFT:0,CENTER:1,RIGHT:2}; static VerticalAlign={TOP:0,CENTER:1,BOTTOM:2}; node: FakeNode|null=null; string=''; overflow=0; fontSize=24; lineHeight=28; enableWrapText=true; horizontalAlign=0; verticalAlign=0; color: FakeColor=new FakeColor(255,255,255,255); }
  class FakeButton { static __name='Button'; static Transition={NONE:0,COLOR:1,SCALE:2}; static EventType={CLICK:'click'}; node: FakeNode|null=null; interactable=true; transition=0; }
  class FakeGraphics { static __name='Graphics'; node: FakeNode|null=null; fillColor: FakeColor|null=null; strokeColor: FakeColor|null=null; lineWidth=1; lastRect: {x:number;y:number;w:number;h:number;r?:number}|null=null; fillCount=0; clear(){this.lastRect=null;this.fillCount=0;} rect(x:number,y:number,w:number,h:number){this.lastRect={x,y,w,h};} roundRect(x:number,y:number,w:number,h:number,r=0){this.lastRect={x,y,w,h,r};} fill(){this.fillCount+=1;} stroke(){} circle(){} moveTo(){} lineTo(){} strokeColorSet(){} }
  class FakeNode {
    layer=33554432;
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
import { afterEach, describe, expect, it, vi } from 'vitest';
vi.mock('cc', () => ({ ...cc, __esModule: true }));
import { NativeApp, type NativeRoots } from '../../../cocos/time-survival/assets/scripts/cocos/NativeApp';
import { HUD_BACKDROP_ALPHA, HUD_BACKDROP_PADDING_BOTTOM } from '../../../cocos/time-survival/assets/scripts/app/native-page-plan';
type FNode = InstanceType<typeof cc.FakeNode>;
function rawRoots() {
  const make=(name:string,w=720,h=1480)=>{const n=new cc.FakeNode(name);const u=n.addComponent(cc.FakeUITransform);u.setContentSize(w,h);return n;};
  const uiLayer=make('UILayer'); const battleLayer=make('BattleLayer'); const modalLayer=make('ModalLayer');
  const home=make('HomePage'); uiLayer.addChild(home);
  for(const [nm,text,fs,lh,y] of [['Title','时痕幸存者',52,64,300],['Footer','离线可玩 · 移动端原生场景',22,30,-650],['Subtitle','单指拖动 · 自动战斗',28,38,200]] as const){ const n=make(nm);const l=n.addComponent(cc.FakeLabel);l.string=text;l.fontSize=fs;l.lineHeight=lh;n.setPosition(0,y,0);home.addChild(n);}
  const toast=make('ToastLabel'); const tl=toast.addComponent(cc.FakeLabel); const tu=toast.getComponent(cc.FakeUITransform); toast.active=false; modalLayer.addChild(toast);
  return {uiLayer,battleLayer,modalLayer,home,toast,tl,tu};
}
function attachForTest(app: NativeApp, roots: any) { (app as any).attached=true; (app as any).bindSceneNodes(); app.applyViewport(); }
describe('NativeApp production integration: touch → sampleJoystick → sim input', () => {
  it('maps live UI-screen touches through battle UITransform into sim axes, deadzone, diagonal unit and clamped knob', () => {
    (globalThis as any).__TIME_SURVIVAL_SAFE_AREA__={top:0,bottom:0,left:0,right:0}; (globalThis as any).innerWidth=360; (globalThis as any).innerHeight=740; (globalThis as any).devicePixelRatio=2;
    const roots=rawRoots(); const root=roots.battleLayer.getChildByName('JoystickRoot') ?? (()=>{const n=new cc.FakeNode('JoystickRoot'); n.addComponent(cc.FakeUITransform); const k=new cc.FakeNode('JoystickKnob'); k.addComponent(cc.FakeUITransform); n.addChild(k); roots.battleLayer.addChild(n); return n;})(); const knob=root.getChildByName('JoystickKnob')!;
    const app=new NativeApp(roots as unknown as NativeRoots,'BattleScene'); attachForTest(app,roots); (app as any).installInput();
    expect(app.getViewport()!.width).toBe(720); expect(app.getViewport()!.height).toBe(1480);
    app.screen='Battle'; (app as any).bootDone=true; const captured:any[]=[]; (app as any).sim={tick:(v:any)=>captured.push({...v}),snapshot:()=>({status:'running',player:null})}; (app as any).snap={status:'running',player:null};
    const ev=(x:number,y:number,id=7)=>({getUILocation:()=>({x,y}),getID:()=>id});
    roots.battleLayer.emit('touch-start',ev(360,740)); expect(root.active).toBe(true); expect(root.position).toMatchObject({x:0,y:0});
    roots.battleLayer.emit('touch-move',ev(360,830)); app.update(1/60+1e-5); expect(captured.at(-1)).toEqual({x:0,y:-1}); expect(knob.position.y).toBeGreaterThan(0); // knob follows the finger upward in UI space expect(Math.hypot(knob.position.x,knob.position.y)).toBeLessThanOrEqual(70.001);
    roots.battleLayer.emit('touch-move',ev(360,640)); app.update(1/60+1e-5); expect(captured.at(-1)).toEqual({x:0,y:1}); expect(knob.position.y).toBeLessThan(0);
    roots.battleLayer.emit('touch-move',ev(270,740)); app.update(1/60+1e-5); expect(captured.at(-1)).toEqual({x:-1,y:0});
    roots.battleLayer.emit('touch-move',ev(450,740)); app.update(1/60+1e-5); expect(captured.at(-1)).toEqual({x:1,y:0});
    roots.battleLayer.emit('touch-move',ev(450,830)); app.update(1/60+1e-5); expect(captured.at(-1)!.x).toBeCloseTo(Math.SQRT1_2,6); expect(captured.at(-1)!.y).toBeCloseTo(-Math.SQRT1_2,6); expect(Math.hypot(captured.at(-1)!.x,captured.at(-1)!.y)).toBeCloseTo(1,6);
    roots.battleLayer.emit('touch-move',ev(363,741)); app.update(1/60+1e-5); expect(captured.at(-1)).toEqual({x:0,y:0}); expect(Math.hypot(knob.position.x,knob.position.y)).toBeLessThanOrEqual(12.001);
    roots.battleLayer.emit('touch-move',ev(620,1320)); app.update(1/60+1e-5); expect(Math.hypot(captured.at(-1)!.x,captured.at(-1)!.y)).toBeCloseTo(1,6); expect(captured.at(-1)!.y).toBeLessThan(0); expect(Math.hypot(knob.position.x,knob.position.y)).toBeLessThanOrEqual(70.001);
    roots.battleLayer.emit('touch-move',ev(100,100,99)); app.update(1/60+1e-5); expect(captured.at(-1)!.y).toBeLessThan(0); // unrelated finger ignored
    roots.battleLayer.emit('touch-end',ev(100,100)); expect(root.active).toBe(false); expect(knob.position).toMatchObject({x:0,y:0});
    delete (globalThis as any).__TIME_SURVIVAL_SAFE_AREA__; delete (globalThis as any).innerWidth; delete (globalThis as any).innerHeight; delete (globalThis as any).devicePixelRatio;
  });
});
describe('NativeApp production integration: Home footer', () => {
  it('renders neutral mobile copy without a stale development version tag', () => {
    const roots = rawRoots(); const app = new NativeApp(roots as unknown as NativeRoots, 'HomeScene'); attachForTest(app, roots);
    app.screen = 'Home'; (app as any).bootDone = true;
    (roots as any).home.getChildByName('Footer').getComponent(cc.FakeLabel).string = 'stale';
    (app as any).refreshHome();
    const footer = (roots as any).home.getChildByName('Footer').getComponent(cc.FakeLabel).string;
    expect(footer).toBe('离线可玩 · 移动端原生场景');
    expect(footer).not.toMatch(/v\d+\.\d+|Cocos/);
  });
});

describe('NativeApp production integration: ToastController drives real ToastLabel', () => {
  it('enters from above over 120ms, holds, exits over 120ms, updates authored label/transform each frame and obeys reduced motion', () => {
    (globalThis as any).__TIME_SURVIVAL_SAFE_AREA__={top:0,bottom:0,left:0,right:0}; (globalThis as any).innerWidth=360; (globalThis as any).innerHeight=740; (globalThis as any).devicePixelRatio=2;
    const roots=rawRoots(); const app=new NativeApp(roots as unknown as NativeRoots,'HomeScene'); attachForTest(app,roots); app.screen='Home'; (app as any).bootDone=true;
    const reserves: number[]=[]; (app as any).skin={setViewport:()=>undefined,setToastReserve:(h:number)=>reserves.push(h),stats:()=>({ready:false,pages:0,sprites:0,missing:0})};
    expect((app as any).devState().appVersion).toBe('0.19.0-native'); expect(roots.toast.active).toBe(false);
    // Long message must wrap explicitly rather than relying on a truncating single-line Label.
    const long='结算保存失败：本机存储暂时不可写，请检查可用空间或平台存储权限后重试。你的本局成绩仍保留，不会丢失。';
    (app as any).toast(long); expect(roots.toast.active).toBe(true); expect(reserves.at(-1)).toBe((app as any).toastBand); expect(reserves.at(-1)).toBeGreaterThan(112); let st=(app as any).devState(); expect(st.toast).toBe(long); expect(st.toastState.phase).toBe('entering'); expect(st.toastState.queueLength).toBe(0);
    const startY=roots.toast.position.y; app.update(0.06); st=(app as any).devState(); expect(st.toastState.phase).toBe('entering'); expect(st.toastState.entering).toBe(true); expect(st.toastRect!.opacity).toBeGreaterThan(0); expect(st.toastRect!.opacity).toBeLessThan(1); expect(roots.toast.position.y).toBeLessThan(startY); expect(roots.toast.position.y).toBeGreaterThan((app as any).toastCtl.getVisual().targetY); expect(roots.tl.string).toContain('\n'); expect(roots.tl.overflow).toBe(cc.FakeLabel.Overflow.CLAMP); expect(roots.tl.fontSize).toBe(24);
    app.update(0.06); st=(app as any).devState(); expect(st.toastState.phase).toBe('holding'); expect(st.toastRect!.opacity).toBe(1);
    app.update(3.20); st=(app as any).devState(); // multi-line long message holds 3200ms expect(st.toastState.phase).toBe('exiting'); expect(st.toastRect!.opacity).toBe(1);
    app.update(0.06); st=(app as any).devState(); expect(st.toastState.phase).toBe('exiting'); expect(st.toastRect!.opacity).toBeLessThan(1); expect(st.toastRect!.opacity).toBeGreaterThan(0); expect(st.toastState.entering).toBe(false);
    app.update(0.06); st=(app as any).devState(); expect(st.toastState.phase).toBe('hidden'); expect(st.toast).toBe(''); expect(st.toastRect).toBeNull(); expect(roots.toast.active).toBe(false); expect(reserves.at(-1)).toBe(0);
    // FIFO: second waits until first has fully exited, then enters; scope change clears old toast.
    (app as any).toast('第一条提示',100); app.update(0.12); expect((app as any).devState().toastState.phase).toBe('holding'); (app as any).toast('第二条提示',100); expect((app as any).devState().toastState.queueLength).toBe(1); app.update(0.100); expect((app as any).devState().toastState.phase).toBe('exiting'); app.update(0.120); expect((app as any).devState().toastState.activeText).toBe('第二条提示'); expect((app as any).devState().toastState.phase).toBe('entering'); app.update(0.12); expect((app as any).devState().toastState.phase).toBe('holding');
    const before=(app as any).toastBand; (app as any).screen='Aux'; (app as any).auxPage='growth'; app.update(0.016); const after=(app as any).devState(); expect(after.toastState.activeText).toBe(''); expect(after.toastState.phase).toBe('hidden'); expect(after.toastState.baseScope).toBe('Aux:growth'); expect((app as any).toastBand).toBe(before);
    // Reduced motion: fade only, never translate.
    (globalThis as any).__TIME_SURVIVAL_REDUCED_MOTION__=true; (app as any).toast('减少动态提示'); app.update(0.06); const tv=(app as any).devState(); expect(tv.toastState.reducedMotion).toBe(true); expect(tv.toastRect!.offsetY).toBe(0); expect((app as any).toastCtl.getVisual().offsetY).toBe(0); expect(tv.toastRect!.opacity).toBeGreaterThan(0); expect(tv.toastRect!.opacity).toBeLessThan(1);
    delete (globalThis as any).__TIME_SURVIVAL_REDUCED_MOTION__; delete (globalThis as any).__TIME_SURVIVAL_SAFE_AREA__; delete (globalThis as any).innerWidth; delete (globalThis as any).innerHeight; delete (globalThis as any).devicePixelRatio;
  });
});

describe('NativeApp production integration: upgrade resources drive real button affordance', () => {
  function upgradeRoots() {
    const roots = rawRoots();
    const page = new cc.FakeNode('UpgradePage');
    const ui = page.addComponent(cc.FakeUITransform); ui.setContentSize(720, 1480); roots.uiLayer.addChild(page);
    const child = (parent: FNode, name: string, text = '') => { const n = new cc.FakeNode(name); n.addComponent(cc.FakeUITransform); const l = n.addComponent(cc.FakeLabel); l.string = text; parent.addChild(n); return n; };
    const button = (name: string, text: string) => { const n = child(page, name); n.addComponent(cc.FakeButton); const l = child(n, 'Label', text).getComponent(cc.FakeLabel)!; return { n, l }; };
    for (let i = 0; i < 3; i += 1) { const c = button('CardButton' + i, '旧标题'); child(c.n, 'UpgradeTagLabel'); child(c.n, 'UpgradeLevelLabel'); child(c.n, 'UpgradeDescLabel'); }
    const reroll = button('RerollButton', '刷新强化（1）');
    const skip = button('SkipButton', '跳过（+2 经验）');
    child(page, 'Hint', '旧提示');
    return { roots, page, reroll, skip };
  }
  const cards = [
    { key: 'card-0', kind: 'heal', itemId: 'HEAL', title: '恢复 25 生命', subtitle: '兜底奖励', description: '在 S03 打开 CHEST01 恢复', nextLevel: 1, tag: 'new' },
    { key: 'card-1', kind: 'heal', itemId: 'HEAL', title: '恢复 100 生命', subtitle: '兜底奖励', description: '在 S03 打开 CHEST01 恢复', nextLevel: 1, tag: 'new' },
    { key: 'card-2', kind: 'heal', itemId: 'HEAL', title: '获得 20 金币', subtitle: '兜底奖励', description: '在 S03 打开 CHEST01 恢复', nextLevel: 1, tag: 'new' },
  ];
  it('mutes unavailable reroll/skip controls, explains balances without contradictory cost copy, and enables only with resources', () => {
    const fixture = upgradeRoots();
    const app = new NativeApp(fixture.roots as unknown as NativeRoots, 'UpgradeScene'); attachForTest(app, fixture.roots);
    app.screen = 'Upgrade';
    (app as any).snap = { status: 'upgrade', cards, rerollCost: 1, skipRefund: 2, player: { resources: { reroll: 0, skip: 0, banish: 0 }, weapons: [], passives: [], training: {} } };
    (app as any).showUpgrade();
    expect(fixture.reroll.n.getComponent(cc.FakeButton).interactable).toBe(false);
    expect(fixture.skip.n.getComponent(cc.FakeButton).interactable).toBe(false);
    expect(fixture.reroll.l.string).toContain('次数不足'); expect(fixture.reroll.l.string).not.toContain('消耗');
    expect(fixture.skip.l.string).toContain('次数不足'); expect(fixture.skip.l.string).not.toContain('经验');
    expect(fixture.page.getChildByName('Hint')!.getComponent(cc.FakeLabel).string).toContain('可用：刷新 0 / 跳过 0 / 放逐 0');
    expect(fixture.page.getChildByName('CardButton0')!.getChildByName('UpgradeDescLabel')!.getComponent(cc.FakeLabel).string.length).toBeGreaterThan(0);
    // A stale or programmatic call with no ticket must not reach the simulator.
    const calls: string[] = [];
    (app as any).sim = { reroll: () => calls.push('reroll'), skip: () => calls.push('skip') };
    (app as any).onReroll(); (app as any).onSkip(); expect(calls).toEqual([]);
    expect((app as any).devState().toastState.activeText).toBe('刷新次数不足');
    // One refresh ticket enables refresh only; one skip ticket enables skip; balances are not spent by mere display.
    (app as any).snap = { ...(app as any).snap, player: { resources: { reroll: 1, skip: 1, banish: 2 }, weapons: [], passives: [], training: {} } };
    (app as any).showUpgrade();
    expect(fixture.reroll.n.getComponent(cc.FakeButton).interactable).toBe(true);
    expect(fixture.skip.n.getComponent(cc.FakeButton).interactable).toBe(true);
    expect(fixture.reroll.l.string).toBe('刷新强化（消耗 1）');
    expect(fixture.skip.l.string).toBe('跳过（获得 +2 经验）');
    expect(fixture.page.getChildByName('Hint')!.getComponent(cc.FakeLabel).string).toContain('可用：刷新 1 / 跳过 1 / 放逐 2');
    expect((app as any).snap.player.resources).toEqual({ reroll: 1, skip: 1, banish: 2 });
  });
});

describe('NativeApp production integration: BattleHud scrim', () => {
  afterEach(() => {
    delete (globalThis as any).__TIME_SURVIVAL_SAFE_AREA__; delete (globalThis as any).innerWidth; delete (globalThis as any).innerHeight; delete (globalThis as any).devicePixelRatio;
  });
  function hudFixture() {
    const roots = rawRoots();
    const hud = new cc.FakeNode('BattleHud'); hud.layer = 33554432; const hu = hud.addComponent(cc.FakeUITransform); hu.setContentSize(720, 1480); roots.uiLayer.addChild(hud);
    const mk = (parent: FNode, name: string, text = '') => { const n = new cc.FakeNode(name); n.addComponent(cc.FakeUITransform); const l = n.addComponent(cc.FakeLabel); l.string = text; parent.addChild(n); return n; };
    const pause = mk(hud, 'PauseButton'); pause.addComponent(cc.FakeButton); mk(pause, 'Label', '暂停');
    for (const [name, text] of [['HpLabel', '生命 100 / 100'], ['TimerLabel', '00:00'], ['KillsLabel', '击杀 0'], ['LevelLabel', 'Lv.1  ·  经验 0/10'], ['GoldLabel', '金币 0'], ['AnnounceLabel', '']] as const) mk(hud, name, text);
    return { roots, hud };
  }
  const worldBottom = (hud: FNode, H: number): number => {
    let bottom = 0;
    for (const child of hud.children) {
      if (child.name === 'HudBackdrop' || !child.active) continue;
      const u = child.getComponent(cc.FakeUITransform); if (!u || !(u.height > 0)) continue;
      bottom = Math.max(bottom, H / 2 - (child.position.y - u.height / 2));
    }
    return bottom;
  };
  it('puts one non-interactive full-width scrim at sibling 0, tracks measured rows, safe area and toast reserve, and stays out of touch hit regions', () => {
    (globalThis as any).__TIME_SURVIVAL_SAFE_AREA__ = { top: 24, bottom: 20, left: 0, right: 0 }; (globalThis as any).innerWidth = 360; (globalThis as any).innerHeight = 740; (globalThis as any).devicePixelRatio = 2;
    const { roots, hud } = hudFixture();
    const app = new NativeApp(roots as unknown as NativeRoots, 'BattleScene'); attachForTest(app, roots);
    app.screen = 'Battle'; (app as any).bootDone = true;
    const snap: any = { status: 'running', time: 75, announcement: '', player: { hp: 88, maxHp: 100, gold: 12345, kills: 67, level: 4, xp: 50, xpNeed: 100, weapons: [{ id: 'W01', level: 3 }, { id: 'WE17', level: 1 }], passives: [{ id: 'P01', level: 2 }] } };
    (app as any).snap = snap; (app as any).refreshHud(); (app as any).flushLayout();
    const vp = app.getViewport()!; expect(vp.safeTop).toBe(48); expect(vp.safeBottom).toBe(40); expect(vp.height).toBe(1480);
    const scrim = hud.getChildByName('HudBackdrop')!; expect(scrim).toBeTruthy();
    expect(hud.children[0]).toBe(scrim); expect(scrim.parent).toBe(hud); expect(scrim.layer).toBe(hud.layer); expect(scrim.active).toBe(true);
    expect(scrim.getComponent(cc.FakeButton)).toBeNull(); expect(scrim.getComponent(cc.FakeUITransform)).toBeTruthy();
    let st = (app as any).devState(); let plan = st.hudBackdrop;
    expect(plan).toBeTruthy(); expect(plan.siblingIndex).toBe(0); expect(plan.hasButton).toBe(false); expect(plan.hasGraphics).toBe(true);
    expect(plan.x).toBe(0); expect(plan.width).toBe(720); expect(plan.y).toBe(vp.safeTop); expect(plan.safeBottom).toBe(vp.safeBottom);
    const measured = worldBottom(hud, vp.height);
    expect(plan.contentBottom).toBeCloseTo(measured, 3);
    expect(plan.height).toBeCloseTo(measured + HUD_BACKDROP_PADDING_BOTTOM - vp.safeTop, 3);
    expect(plan.y + plan.height).toBeGreaterThanOrEqual(measured + HUD_BACKDROP_PADDING_BOTTOM - 0.01);
    expect(plan.y + plan.height).toBeLessThan(vp.height - vp.safeBottom); // never a full-screen overlay
    const gfx: any = scrim.getComponent('cc.Graphics'); expect(gfx).toBeTruthy(); expect(gfx.fillColor.a).toBe(HUD_BACKDROP_ALPHA);
    expect(gfx.fillCount).toBeGreaterThanOrEqual(1); expect(gfx.lastRect).toEqual({ x: -vp.width / 2, y: -plan.height / 2, w: vp.width, h: plan.height });
    expect((app as any).hitRegions().some((r: any) => r.id === 'HudBackdrop' || String(r.path).includes('HudBackdrop'))).toBe(false);
    // A newly wrapped announcement row moves the actual HUD bottom and scrim end together.
    const base = { height: plan.height, contentBottom: plan.contentBottom };
    snap.announcement = '首领即将出现，请准备迎战；同时留意四周精英敌人的预警范围并保留生命值，及时移动到安全区域并持续输出。';
    (app as any).refreshHud(); (app as any).flushLayout(); st = (app as any).devState(); plan = st.hudBackdrop;
    expect(plan.contentBottom).toBeGreaterThan(base.contentBottom + 20); expect(plan.height).toBeGreaterThan(base.height + 20);
    expect(plan.contentBottom).toBeCloseTo(worldBottom(hud, vp.height), 3); expect(plan.y).toBe(vp.safeTop); expect(hud.children[0]).toBe(scrim);
    // A visible multi-line toast reserves a taller top band; every HUD row and the scrim shift down together.
    const beforeToast = { height: plan.height, band: (app as any).toastBand };
    (app as any).toast('结算保存失败：本机存储暂时不可写，请检查可用空间或存储权限后重试。你的本局成绩仍保留，请稍后重试保存结算，不要关闭游戏。');
    const afterToast = (app as any).devState(); const newBand = (app as any).toastBand;
    expect(afterToast.toastState.visible).toBe(true); expect(newBand).toBeGreaterThan(beforeToast.band);
    expect(afterToast.hudBackdrop.contentBottom).toBeCloseTo(plan.contentBottom + (newBand - beforeToast.band), 1);
    expect(afterToast.hudBackdrop.height - beforeToast.height).toBeCloseTo(newBand - beforeToast.band, 1);
    expect(afterToast.hudBackdrop.y).toBe(vp.safeTop); expect(hud.children[0]).toBe(scrim);
    // Changing the real safe top keeps the scrim anchored at safeTop and its bottom under the same rows.
    (app as any).toastCtl.reset('Battle');
    (globalThis as any).__TIME_SURVIVAL_SAFE_AREA__ = { top: 36, bottom: 20, left: 0, right: 0 };
    app.applyViewport();
    const notched = (app as any).devState();
    expect(notched.viewport.safeTop).toBe(vp.safeTop + 24); expect(notched.hudBackdrop.y).toBe(notched.viewport.safeTop);
    expect(notched.hudBackdrop.contentBottom).toBeCloseTo(worldBottom(hud, notched.viewport.height), 3);
    expect(notched.hudBackdrop.height).toBeCloseTo(notched.hudBackdrop.contentBottom + HUD_BACKDROP_PADDING_BOTTOM - notched.viewport.safeTop, 3);
    expect(notched.hudBackdrop.height).toBeGreaterThan(0);
    expect(hud.children[0]).toBe(scrim); expect(hud.children.filter((c: FNode) => c.name === 'HudBackdrop')).toHaveLength(1);
    (app as any).dispose();
  });
});
