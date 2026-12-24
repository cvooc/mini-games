/** Runtime geometry checks for the actual Node/Label mutations in NativePageLayout on mobile portrait viewports. */
import { describe, expect, it, vi } from 'vitest';
const cc = vi.hoisted(() => {
  class C { constructor(public r=0, public g=0, public b=0, public a=255) {} static WHITE = new C(); }
  class UIT { static __name='UITransform'; node: any=null; width=0; height=0; anchorX=0.5; anchorY=0.5; contentSize={width:0,height:0}; setContentSize(w:number,h:number){this.width=w;this.height=h;this.contentSize.width=w;this.contentSize.height=h;} setAnchorPoint(x:number,y:number){this.anchorX=x;this.anchorY=y;} }
  class Lab { static __name='Label'; static Overflow={NONE:0,CLAMP:1,SHRINK:2,RESIZE_HEIGHT:3}; static HorizontalAlign={LEFT:0,CENTER:1,RIGHT:2}; static VerticalAlign={TOP:0,CENTER:1,BOTTOM:2}; node:any=null; string=''; fontSize=24; lineHeight=28; overflow=0; enableWrapText=true; horizontalAlign=0; verticalAlign=0; color:any=new C(255,255,255,255); }
  class Btn { static __name='Button'; node:any=null; interactable=true; }
  class Gfx { static __name='Graphics'; node:any=null; clear(){} rect(){} roundRect(){} fill(){} }
  class N {
    name:string; parent:N|null=null; children:N[]=[]; active=true; layer=1; position={x:0,y:0,z:0}; components:any[]=[];
    constructor(name='Node'){this.name=name;}
    addChild(n:N){if(n.parent)n.removeFromParent();n.parent=this;this.children.push(n);return n;}
    removeFromParent(){if(!this.parent)return;const p=this.parent;const i=p.children.indexOf(this);if(i>=0)p.children.splice(i,1);this.parent=null;}
    addComponent(Ctor:any){const c=new Ctor();c.node=this;this.components.push(c);return c;}
    getComponent(Ctor:any){if(typeof Ctor==='string'){const n=Ctor.replace(/^cc\./,'');return this.components.find(c=>c.constructor.__name===n)??null;} return this.components.find(c=>c instanceof Ctor)??null;}
    getChildByName(name:string){return this.children.find(c=>c.name===name)??null;} setPosition(x:number,y:number,z=0){this.position.x=x;this.position.y=y;this.position.z=z;return this;}
    setSiblingIndex(i:number){const p=this.parent;if(!p)return;const at=p.children.indexOf(this);if(at<0)return;p.children.splice(at,1);p.children.splice(Math.max(0,Math.min(i,p.children.length)),0,this);}
  }
  return { C, UIT, Lab, Btn, Gfx, N };
});
vi.mock('cc', () => ({ ...cc, Node: cc.N, UITransform: cc.UIT, Label: cc.Lab, Button: cc.Btn, Graphics: cc.Gfx, Color: cc.C, __esModule: true }));
import { Label, Node, UITransform } from 'cc';
import { layoutNativeScene } from '../../../cocos/time-survival/assets/scripts/cocos/NativePageLayout';
import { BUTTON_MIN_FONT_SIZE, textWidth, wrapNativeText, measureNativeText } from '../../../cocos/time-survival/assets/scripts/app/native-page-plan';
import { computeNativeViewport } from '../../../cocos/time-survival/assets/scripts/app/native-layout';
type FNode = InstanceType<typeof cc.N>;
const RAW = '__nativeRawText';
function mk(parent: FNode | null, name: string): FNode { const n = new cc.N(name); n.addComponent(cc.UIT); if (parent) parent.addChild(n); return n; }
function lab(parent: FNode, name: string, text: string): FNode { const n = mk(parent, name); const l = n.addComponent(cc.Lab); l.string = text; (n as any)[RAW] = text; return n; }
function btn(parent: FNode, name: string, text: string): FNode { const n = mk(parent, name); n.addComponent(cc.Btn); lab(n, 'Label', text); return n; }
function updateText(n: FNode | null, text: string): void { if (!n) return; (n as any)[RAW] = text; (n.getComponent(cc.Lab) as any).string = text; }
const W = 720, M = 32;
function makeRoots() {
  const ui = mk(null, 'UILayer'); const modal = mk(null, 'ModalLayer');
  const page = (n: string) => mk(ui, n);
  const boot = page('BootPage'); lab(boot,'Title','时痕幸存者'); lab(boot,'Kicker','TRIALS OF TIME'); lab(boot,'Status','正在读取本机存档…'); btn(boot,'RetryButton','进入游戏'); lab(boot,'Hint','离线可玩 · 进度只保存在本机。');
  const home = page('HomePage'); lab(home,'Title','时痕幸存者'); lab(home,'Subtitle','单指拖动 · 自动战斗 · 20 分钟生存'); lab(home,'GoldLabel','金币 999,999 · 已通关 999 次'); lab(home,'HeroLabel','上次出战：太虚剑尊 · 黄泉古道'); btn(home,'StartButton','开始冒险');
  for (const n of ['GrowthButton','AchievementsButton','CodexButton','HowToButton','ProfileButton','SettingsButton','EarlyUnlockButton']) btn(home, n, ({GrowthButton:'成长',AchievementsButton:'成就',CodexButton:'图鉴',HowToButton:'玩法',ProfileButton:'档案',SettingsButton:'设置',EarlyUnlockButton:'提前解锁'})[n]!);
  lab(home,'Footer','离线可玩 · 移动端原生场景');
  const stage = page('StagePage'); btn(stage,'BackButton','返回'); lab(stage,'Title','选择主题'); lab(stage,'Hint','三张主题战场共享 20:00 时间线：到达即通关，首领为可选目标。\n点击已解锁主题进入英雄选择。');
  const stages = ['黄泉古道  ·  已解锁\n20:00 生存 · 初入忘川','修罗旧城  ·  已解锁\n20:00 生存 · 精英压境','幽冥深处  ·  尚未解锁\n20:00 生存 · 首领镇守'];
  stages.forEach((s,i)=>btn(stage,'StageButton'+i,s));
  const hero = page('HeroPage'); btn(hero,'BackButton','返回'); lab(hero,'Title','选择英雄'); lab(hero,'Hint','太虚剑尊：每第三次出剑附加一道穿透剑气；完整剑气需要蓄力。\n解锁条件：拥有该英雄或观看一次激励视频（每日限次）。');
  const heroes = ['太虚剑尊  ·  已拥有\n选择出战  ✓','机关师  ·  已拥有\n选择出战','持灯人  ·  尚未拥有\n观看视频解锁','青囊医者  ·  未解锁\n达成条件后可使用','玄铃司命  ·  已拥有\n选择出战','千机弩手  ·  未拥有\n提前解锁'];
  heroes.forEach((s,i)=>btn(hero,'HeroButton'+i,s)); btn(hero,'ConfirmButton','确认出战 · 太虚剑尊');
  const loading = page('LoadingPage'); lab(loading,'Title','载入中…'); lab(loading,'Hint','黄泉古道 · 太虚剑尊\n正在准备战场……'); btn(loading,'BackButton','返回');
  const hud = page('BattleHud');
  const hp = lab(hud,'HpLabel','生命 9999 / 9999'); const timer = lab(hud,'TimerLabel','19:59'); btn(hud,'PauseButton','暂停'); const lvl = lab(hud,'LevelLabel','Lv.24  ·  经验 99999/100000'); const kills = lab(hud,'KillsLabel','击杀 99,999'); const gold = lab(hud,'GoldLabel','金币 999,999'); const weapon = lab(hud,'WeaponLabel','旧武器汇总'); weapon.active=false; const ann = lab(hud,'AnnounceLabel','第四分钟：精英来袭'); ann.active=true;
  void hp; void timer; void lvl; void kills; void gold;
  const wnames = ['太平灯笼','落宝金钱镖','引魂铃','桃花剑','鎏金香炉','纸鹤','墨篆镇纸','爆竹','飞剑','太平灯笼·机关连弩'];
  for (let i=0;i<5;i+=1) { const n=lab(hud,'HudWeaponSlot'+i+'Label',wnames[i]+' Lv.'+(i+2)); const ic=mk(n,'SkinIcon_weapon_w01_lantern'); ic.addComponent(cc.UIT); }
  const pnames = ['烛芯','风铃','调音槌','朱砂','长香'];
  for (let i=0;i<4;i+=1) { const n=lab(hud,'HudPassiveSlot'+i+'Label',pnames[i]+' Lv.'+(i+1)); const ic=mk(n,'SkinIcon_passive_p01_candle_wick'); ic.addComponent(cc.UIT); }
  for (const nm of ['HudHpBar','HudXpBar']) { const n=mk(hud,nm); n.addComponent(cc.Gfx); }
  const up = page('UpgradePage'); lab(up,'Title','选择强化'); lab(up,'Hint','选择一张强化 · 剩余刷新 2 / 跳过 1 / 放逐 0'); btn(up,'RerollButton','刷新强化（20）'); btn(up,'SkipButton','跳过（+240 经验）');
  const cards = [
    ['十方剑域 · 飞剑数量与穿透强化','【升级】','Lv.3 → Lv.4 · 太虚剑尊专属进化路线','每轮飞剑额外释放两柄，并让剑气穿透额外两名敌人；升级后单次伤害提升 18%，持续输出间隔缩短 0.12 秒。'],
    ['玄元护体真诀 · 濒死回生','【新】','Lv.1 · 通用生存被动','生命首次降至零时消耗一层护盾并恢复 35% 最大生命；每 90 秒最多触发一次，本局最多触发两次。'],
    ['无字天书 · 经验与金币补给','【补给】','Lv.1 → Lv.2 · 本局补给','立刻获得 240 点经验与 50 金币；若当前等级已满则转为等值金币，不占用武器与被动槽位。'],
  ];
  cards.forEach((c,i)=>{ const b=btn(up,'CardButton'+i,c[0]); lab(b,'UpgradeTagLabel',c[1]); lab(b,'UpgradeLevelLabel',c[2]); lab(b,'UpgradeDescLabel',c[3]); });
  const chest = page('ChestPage'); lab(chest,'Title','获得宝箱'); lab(chest,'Body','宝箱开启！\n进化：十方剑域、永夜神火铃、无字天书\n升级：玄元护体真诀 Lv.2、机关连弩 Lv.3\n金币：+1,280\n额外奖励：所有已拥有基础武器在本局伤害提升 12%。'); btn(chest,'ConfirmButton','确认领取');
  const pause = page('PausePage'); lab(pause,'Title','已暂停'); btn(pause,'ResumeButton','继续战斗'); btn(pause,'HomeButton','返回主页'); lab(pause,'Hint','倒计时已暂停，当前构筑与本局进度会保留。\n返回主页将放弃本局，不保存未结算奖励。');
  const settle = page('SettlementPage'); lab(settle,'Title','通关成功'); lab(settle,'Body','坚持时间  20:00\n击杀数量  1,288\n达到等级  Lv.24\n本局获得金币  +2,480\n当前持有金币  128,960\n\n新成就解锁：初入忘川、百炼成钢、十方俱灭、金玉满堂、不灭金身\n结算已保存。'); btn(settle,'AgainButton','再来一局'); btn(settle,'HomeButton','返回主页'); btn(settle,'RetryButton','重试保存结算');
  const death = mk(modal,'DeathOfferPanel'); lab(death,'Title','生命归零'); lab(death,'Body','生命归零。观看一次激励视频可原地复活（当前为开发模拟，不会产生真实广告请求）。'); btn(death,'ReviveButton','观看广告复活'); btn(death,'GiveUpButton','放弃并结算');
  const victory = mk(modal,'VictoryChoicePanel'); lab(victory,'Title','抵达 20:00 · 试炼完成'); lab(victory,'Body','坚持时间  20:00\n击杀数量  1,288\n达到等级  Lv.24\n本局金币  +2,480\n\n结束本局：按当前成绩结算并返回。\n继续无尽：保留当前构筑继续挑战；无尽模式不再自动通关，倒下后结算。'); btn(victory,'ContinueEndlessButton','继续无尽试炼'); btn(victory,'EndRunButton','结束本局并结算');
  const revive = mk(modal,'ReviveConfirmPanel'); lab(revive,'Title','奖励保存失败 · 尚未复活'); lab(revive,'Body','视频已完整观看，但复活奖励写入存档失败。\n重试保存会复用同一 attemptId，不会重播广告；放弃奖励则不发放、不复活。\n本机存储暂时不可写：请检查可用空间或浏览器/平台存储权限后重试。当前成绩仍保留，不会丢失。'); btn(revive,'ConfirmReviveButton','重试保存（不重看广告）'); btn(revive,'CancelReviveButton','放弃奖励');
  return { ui, modal, pages: { boot, home, stage, hero, loading, hud, up, chest, pause, settle }, modals: { death, victory, revive }, cardButtons: [0,1,2].map(i=>up.getChildByName('CardButton'+i)) };
}
type Rect = { name:string; x:number; y:number; w:number; h:number };
function rectOf(n: FNode, root: FNode, W:number, H:number): Rect {
  let cx=0,cy=0,cur:FNode|null=n; while(cur && cur!==root){cx+=cur.position.x;cy+=cur.position.y;cur=cur.parent;}
  const u=n.getComponent(cc.UIT) as any; const w=u?.width??0,h=u?.height??0; return {name:n.name,x:W/2+cx-w/2,y:H/2-cy-h/2,w,h};
}
function overlap(a:Rect,b:Rect):boolean { return a.x < b.x+b.w-0.01 && a.x+a.w > b.x+0.01 && a.y < b.y+b.h-0.01 && a.y+a.h > b.y+0.01; }
function isAncestor(a:FNode,b:FNode):boolean { let p:FNode|null=b.parent; while(p){if(p===a)return true;p=p.parent;} return false; }
function visible(n:FNode,root:FNode):boolean { let cur:FNode|null=n; while(cur){if(!cur.active)return false;if(cur===root)return true;cur=cur.parent;} return false; }
function assertLayout(root:FNode, W:number, H:number, top:number, bottom:number, label:string):Rect[] {
  const active: FNode[]=[]; const walk=(n:FNode)=>{if(!n.active)return;const l=n.getComponent(cc.Lab) as any;if((l&&String(l.string).length>0)||n.getComponent(cc.Btn))active.push(n);for(const c of n.children)walk(c);}; walk(root);
  const rects=active.map(n=>rectOf(n,root,W,H));
  for(const [i,r] of rects.entries()){
    const n=active[i];
    expect(r.w,label+' '+n.name+' width').toBeGreaterThan(0); expect(r.h,label+' '+n.name+' height').toBeGreaterThan(0);
    expect(r.x,label+' '+n.name+' inside left').toBeGreaterThanOrEqual(-0.6); expect(r.x+r.w,label+' '+n.name+' inside right').toBeLessThanOrEqual(W+0.6);
    expect(r.y,label+' '+n.name+' above reserved top').toBeGreaterThanOrEqual(top-0.6); expect(r.y+r.h,label+' '+n.name+' above safe bottom').toBeLessThanOrEqual(bottom+0.6);
    const l=n.getComponent(cc.Lab) as any; if(l && l.string){
      expect(l.fontSize,label+' '+n.name+' readable min font').toBeGreaterThanOrEqual(22);
      const icon=(n.children as FNode[]).some(c=>String(c.name).startsWith('SkinIcon_')); const reserve=icon?56:0; const avail=Math.max(40,(icon?r.w-56:r.w));
      for(const line of String(l.string).split('\n')) expect(textWidth(line,l.fontSize),label+' '+n.name+' line within its own slot: '+line).toBeLessThanOrEqual(avail+0.6);
      expect(l.fontSize,label+' '+n.name+' reported font/line').toBeGreaterThanOrEqual(22);
      if(l.enableWrapText===false) expect(wrapNativeText((n as any)[RAW]??l.string,avail,l.fontSize).join('\n'),label+' '+n.name+' retains complete wrapped copy').toBe(l.string);
      expect(reserve).toBeLessThanOrEqual(r.w);
      // Text inside a Button must stay within that Button's grown host, not spill into the gap or next control.
      let hostNode:FNode|null=n.parent; while(hostNode&&hostNode!==root&&!hostNode.getComponent(cc.Btn))hostNode=hostNode.parent;
      if(hostNode&&hostNode!==root&&hostNode.getComponent(cc.Btn)){const h=rectOf(hostNode,root,W,H);expect(r.x,label+' '+n.name+' inside host left').toBeGreaterThanOrEqual(h.x-0.6);expect(r.x+r.w,label+' '+n.name+' inside host right').toBeLessThanOrEqual(h.x+h.w+0.6);expect(r.y,label+' '+n.name+' inside host top').toBeGreaterThanOrEqual(h.y-0.6);expect(r.y+r.h,label+' '+n.name+' inside host bottom').toBeLessThanOrEqual(h.y+h.h+0.6);}
    }
  }
  for(let i=0;i<active.length;i+=1)for(let j=i+1;j<active.length;j+=1){
    const a=active[i],b=active[j]; if(isAncestor(a,b)||isAncestor(b,a))continue;
    if(overlap(rects[i],rects[j])) throw new Error(label+' overlap '+a.name+' '+JSON.stringify(rects[i])+' vs '+b.name+' '+JSON.stringify(rects[j]));
  }
  return rects;
}
function assertReadableButtons(root:FNode, W:number, H:number, label:string):void {
  const walk=(n:FNode)=>{if(!n.active)return;const b=n.getComponent(cc.Btn);const l=b?n.getChildByName('Label'):null;if(b&&l){const host=rectOf(n,root,W,H);const il=l.getComponent(cc.Lab) as any;const iu=l.getComponent(cc.UIT) as any;expect(host.h,label+' '+n.name+' touch height').toBeGreaterThanOrEqual(88);expect(il.fontSize,label+' '+n.name+' readable font').toBeGreaterThanOrEqual(BUTTON_MIN_FONT_SIZE);expect(il.overflow).toBe(cc.Lab.Overflow.CLAMP);expect(il.enableWrapText).toBe(false);const raw=String((l as any)[RAW]??il.string);expect(il.string,label+' '+n.name+' keeps complete copy').toBe(wrapNativeText(raw,iu.width,il.fontSize).join('\n'));const rel=rectOf(l,n,host.w,host.h);expect(rel.x,label+' '+n.name+' clear of icon slot').toBeGreaterThanOrEqual(60);expect(rel.x+rel.w,label+' '+n.name+' within right padding').toBeLessThanOrEqual(host.w-12+0.01);expect(rel.y,label+' '+n.name+' label top').toBeGreaterThanOrEqual(-0.01);expect(rel.y+rel.h,label+' '+n.name+' label bottom').toBeLessThanOrEqual(host.h+0.01);}for(const c of n.children)walk(c);};walk(root);
}
const CASES: Array<[number,number,number,number]> = [[1480,94,68,112],[1558.15,94,68,112],[1560.56,94,68,112],[1480,0,0,112]];
const VP = (H:number, top:number, bottom:number) => ({ width:720, height:H, landscape:false, safeTop:top, safeBottom:bottom } as any);
describe('NativePageLayout mobile portrait runtime geometry', () => {
  it.each(CASES)('keeps every main page and dynamic modal readable and non-overlapping at 720x%s safe %s/%s', (H, st, sb, _band) => {
    const r=makeRoots(); const vp=VP(H,st,sb); layoutNativeScene({uiLayer:r.ui,modalLayer:r.modal} as any, vp, { toastBandHeight:112});
    const top=Math.max(st+112,112), bottom=H-sb;
    for(const [name,page] of Object.entries(r.pages)) assertLayout(page,W,H,top,bottom,name);
    for(const [name,panel] of Object.entries(r.modals)) assertLayout(panel,W,H,top,bottom,name);
  });
  it('reflows explicitly after dynamic HUD, upgrade, modal and settlement text updates (no stale slot sizes)', () => {
    const H=1480, st=94, sb=68; const vp=VP(H,st,sb), top=st+112, bottom=H-sb; const r=makeRoots(); layoutNativeScene({uiLayer:r.ui,modalLayer:r.modal} as any,vp,{toastBandHeight:112});
    // simulate NativeApp refreshHud changing strings in place, then a new layout pass
    updateText(r.pages.hud.getChildByName('HpLabel'),'生命 123 / 456'); updateText(r.pages.hud.getChildByName('GoldLabel'),'金币 12,345,678');
    updateText(r.pages.hud.getChildByName('HudWeaponSlot0Label'),'永夜神火铃·十方俱灭 Lv.6');
    updateText(r.pages.up.getChildByName('Hint'),'选择一张强化 · 剩余刷新 1 / 跳过 0 / 放逐 2（本局强化选择次数已用尽，仍可刷新或跳过）');
    updateText(r.pages.up.getChildByName('CardButton0')?.getChildByName('UpgradeDescLabel')??null,'重新改写后的长说明：额外释放两轮穿透飞剑，每柄飞剑造成 24 点伤害并附加灼烧；重复命中同一目标时伤害递减 15%，最低保留 40%。该效果会随等级提升继续成长。'.repeat(2));
    updateText(r.modals.revive.getChildByName('Body'),Array.from({length:9},(_,i)=>'第 '+(i+1)+' 行：长文案换行测试，说明保存重试不会重播广告。').join('\n'));
    updateText(r.pages.settle.getChildByName('Body'),Array.from({length:18},(_,i)=>'第 '+(i+1)+' 项：长结算明细与新成就说明，必须完整换行显示。').join('\n'));
    layoutNativeScene({uiLayer:r.ui,modalLayer:r.modal} as any,vp,{toastBandHeight:112});
    for(const nm of ['hud','up','settle'] as const) assertLayout(r.pages[nm],W,H,top,bottom,'reflow-'+nm);
    assertLayout(r.modals.revive,W,H,top,bottom,'reflow-revive');
    // Button host height follows content instead of keeping the old fixed height; Label has explicit wrapped lines.
    const card0=r.cardButtons[0]!; const desc0=card0.getChildByName('UpgradeDescLabel')!.getComponent(cc.Lab) as any; const title0=card0.getChildByName('Label')!.getComponent(cc.Lab) as any;
    expect(card0.getComponent(cc.UIT)!.height).toBeGreaterThan(150); expect(title0.string).not.toContain('【'); expect(desc0.string.split('\n').length).toBeGreaterThan(2);
    expect(title0.overflow).toBe(cc.Lab.Overflow.CLAMP); expect(title0.enableWrapText).toBe(false); // explicit line breaks, never SHRINK or truncated CLAMP wrapping
    expect(title0.fontSize).toBeGreaterThanOrEqual(26);
  });
  it('places the upgrade title/tag/level/description as separate wrapped Labels right of the icon slot', () => {
    const H=1480, st=0, sb=0; const r=makeRoots(); layoutNativeScene({uiLayer:r.ui,modalLayer:r.modal} as any,VP(H,st,sb),{toastBandHeight:112});
    for(const card of r.cardButtons){
      const c=rectOf(card!,r.pages.up,W,H); const title=rectOf(card!.getChildByName('Label')!,card!,c.w,c.h); const tag=rectOf(card!.getChildByName('UpgradeTagLabel')!,card!,c.w,c.h); const lvl=rectOf(card!.getChildByName('UpgradeLevelLabel')!,card!,c.w,c.h); const d=rectOf(card!.getChildByName('UpgradeDescLabel')!,card!,c.w,c.h);
      for(const r0 of [title,tag,lvl,d]){ expect(r0.x).toBeGreaterThan(52); expect(r0.x).toBeGreaterThanOrEqual(64.5); expect(r0.x+r0.w).toBeLessThanOrEqual(c.w-19); }
      for(const pair of [[title,tag],[tag,lvl],[lvl,d]]){ expect(pair[0].y+pair[0].h).toBeLessThanOrEqual(pair[1].y+0.01); }
      expect(d.y+d.h).toBeLessThanOrEqual(c.h);
      expect(title.h).toBeGreaterThanOrEqual(48); expect(d.h).toBeGreaterThanOrEqual(42);
    }
  });
  it.each([[360,740],[390,844],[430,932]] as const)('reflows the real disabled upgrade actions at %sx%s within the safe area with >=28px text and >=88px touch height', (cw,ch) => {
    const vp=computeNativeViewport(cw,ch,2,{top:44,bottom:34}); const W=vp.width,H=vp.height; const top=vp.safeTop+112,bottom=H-vp.safeBottom; const r=makeRoots(); const up=r.pages.up;
    updateText(up.getChildByName('RerollButton')?.getChildByName('Label')??null,'刷新强化（次数不足）');
    updateText(up.getChildByName('SkipButton')?.getChildByName('Label')??null,'跳过（次数不足）');
    updateText(up.getChildByName('Hint')??null,'选择一张强化  ·  可用：刷新 0 / 跳过 0 / 放逐 0');
    layoutNativeScene({uiLayer:r.ui,modalLayer:r.modal} as any,vp,{toastBandHeight:112});
    const tag=cw+'x'+ch; const rects=assertLayout(up,W,H,top,bottom,'disabled-upgrade-'+tag); assertReadableButtons(up,W,H,'disabled-upgrade-'+tag);
    const reroll=up.getChildByName('RerollButton')!, skip=up.getChildByName('SkipButton')!, hint=up.getChildByName('Hint')!;
    const rr=rects.find(x=>x.name==='RerollButton')!, sr=rects.find(x=>x.name==='SkipButton')!, hr=rectOf(hint,up,W,H);
    expect(rr.h).toBeGreaterThan(96); expect(sr.h).toBeGreaterThanOrEqual(96); expect(rr.y).toBe(sr.y);
    expect((reroll.getChildByName('Label')!.getComponent(cc.Lab) as any).fontSize).toBeGreaterThanOrEqual(28);
    expect((reroll.getChildByName('Label')!.getComponent(cc.Lab) as any).string.replace(/\n/g,'')).toBe('刷新强化（次数不足）');
    expect(rr.y+rr.h).toBeLessThanOrEqual(hr.y-12+0.01);
    for(const i of [0,1,2]){const cr=rectOf(r.cardButtons[i]!,up,W,H);expect(cr.y, tag+' card '+i+' below title').toBeGreaterThan(0);expect(cr.y+cr.h,tag+' card '+i+' above action row').toBeLessThanOrEqual(rr.y-10+0.01);}
  });
  it.each([[360,740],[390,844],[430,932]] as const)('keeps dense multi-line upgrade offers inside each card host at %sx%s without colliding with controls', (cw,ch) => {
    const vp=computeNativeViewport(cw,ch,2,{top:44,bottom:34}); const W=vp.width,H=vp.height; const top=vp.safeTop+112,bottom=H-vp.safeBottom; const r=makeRoots(); const up=r.pages.up;
    updateText(up.getChildByName('RerollButton')?.getChildByName('Label')??null,'刷新强化（次数不足）');
    updateText(up.getChildByName('SkipButton')?.getChildByName('Label')??null,'跳过（获得 +330 经验）');
    updateText(up.getChildByName('Hint')??null,'选择一张强化  ·  可用：刷新 0 / 跳过 2 / 放逐 1（可消耗次数不足时仍可查看备用补给）');
    for(let i=0;i<3;i+=1){const card=r.cardButtons[i]!;updateText(card.getChildByName('Label')??null,'十方剑域 · 飞剑数量与穿透强化 · 太虚剑尊专属进化路线');updateText(card.getChildByName('UpgradeLevelLabel')??null,'Lv.30 → Lv.31 · 太虚剑尊专属进化路线');updateText(card.getChildByName('UpgradeDescLabel')??null,['每轮飞剑额外释放两柄，并让剑气穿透额外两名敌人；升级后单次伤害提升 18%，持续输出间隔缩短 0.12 秒。重复命中同一目标时伤害递减 15%，最低保留 40%。持续 6 秒后重新蓄力。','生命首次降至零时消耗一层护盾并恢复 35% 最大生命；每 90 秒最多触发一次，本局最多触发两次。受击后获得 2 秒减伤，期间再次受击不会叠加护盾层数。','立刻获得 240 点经验与 50 金币；若当前等级已满则转为等值金币，不占用武器与被动槽位。额外补给会在下一个宝箱结算时保留，不会因刷新而丢失。'][i]!);}
    layoutNativeScene({uiLayer:r.ui,modalLayer:r.modal} as any,vp,{toastBandHeight:112});
    const tag=cw+'x'+ch; assertLayout(up,W,H,top,bottom,'dense-upgrade-'+tag); assertReadableButtons(up,W,H,'dense-upgrade-'+tag);
    const rr=rectOf(up.getChildByName('RerollButton')!,up,W,H);
    for(let i=0;i<3;i+=1){const card=r.cardButtons[i]!;const cr=rectOf(card,up,W,H);const d=rectOf(card.getChildByName('UpgradeDescLabel')!,card,cr.w,cr.h);expect(d.y+d.h,tag+' card '+i+' description within host').toBeLessThanOrEqual(cr.h+0.01);}
    expect(rectOf(up.getChildByName('SkipButton')!,up,W,H).y+rectOf(up.getChildByName('SkipButton')!,up,W,H).h).toBeLessThanOrEqual(rectOf(up.getChildByName('Hint')!,up,W,H).y);
    expect(rr.y).toBeGreaterThan(0);
  });
});
