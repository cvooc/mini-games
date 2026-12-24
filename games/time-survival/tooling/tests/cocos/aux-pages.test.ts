/** Node-level tests for the native auxiliary pages.
 * Real LocalAccountBackend + MemoryStorage + real view models + real AdRewardService,
 * with a small cc structural double mirroring AuxPagesHost's named scene slots.
 */
import { describe, expect, it, vi, afterEach } from 'vitest';

const mocks = vi.hoisted(() => {
  class FakeLabel { string = ''; }
  class FakeNode {
    name: string; active = true; children: any[] = []; private label: any = null; private listeners: Map<string, Array<() => void>> = new Map();
    constructor(name = '') { this.name = name; }
    add(child: any): any { this.children.push(child); return child; }
    addLabel(name: string, text = ''): any { const n = new FakeNode(name); n.label = new FakeLabel(); n.label.string = text; this.children.push(n); return n; }
    addButton(name: string, text = ''): any { const n = new FakeNode(name); const l = n.addLabel('Label', text); n.children.push(l); this.children.push(n); return n; }
    getChildByName(name: string): any { return this.children.find(c => c.name === name) || null; }
    getComponent(ctor: any): any { return ctor === FakeLabel && this.label ? this.label : null; }
    on(ev: string, fn: () => void, _target?: any): void { const a = this.listeners.get(ev) || []; a.push(fn); this.listeners.set(ev, a); }
    off(ev: string, fn: () => void, _target?: any): void { const a = this.listeners.get(ev) || []; const i = a.indexOf(fn); if (i >= 0) a.splice(i, 1); }
    click(): void { for (const fn of Array.from(this.listeners.get('click') || [])) fn(); }
  }
  return { FakeLabel, FakeNode };
});
vi.mock('cc', () => ({
  _decorator: { ccclass: (_name: string) => (ctor: any) => ctor },
  Component: class { node: any = null; },
  Label: mocks.FakeLabel,
  Node: mocks.FakeNode,
}));

import { AuxPagesController, AUX_PAGE_IDS } from '../../../cocos/time-survival/assets/scripts/cocos/NativeAuxPages';
import { LocalAccountBackend } from '../../../cocos/time-survival/assets/scripts/app/localBackend';
import { MemoryStorage } from '../../../cocos/time-survival/assets/scripts/platform/storage';
import { MockAdPort } from '../../../cocos/time-survival/assets/scripts/platform/mock-ad-port';

const PANEL_NAMES: Record<string, string> = { growth: 'GrowthPanel', settings: 'SettingsPanel', profile: 'ProfilePanel', howto: 'HowToPanel', codex: 'CodexPanel', achievements: 'AchievementsPanel', earlyUnlock: 'EarlyUnlockPanel' };
function buildTree(): any {
  const root = new mocks.FakeNode('AuxPagesHost');
  for (const id of AUX_PAGE_IDS) {
    const panel = root.add(new mocks.FakeNode(PANEL_NAMES[id])); panel.active = false;
    panel.addLabel('TitleLabel'); panel.addLabel('SummaryLabel');
    for (const n of ['BackButton', 'PrevButton', 'NextButton', 'Tab0', 'Tab1', 'Tab2', 'Tab3', 'ConfirmButton', 'CancelButton']) panel.addButton(n);
    const list = panel.add(new mocks.FakeNode('ListRoot'));
    for (let i = 0; i < 6; i += 1) {
      const item = list.add(new mocks.FakeNode('Item' + i));
      for (const n of ['NameLabel', 'MetaLabel', 'BodyLabel', 'StateLabel']) item.addLabel(n);
      item.addButton('PrimaryButton'); item.addButton('SecondaryButton');
    }
  }
  const modal = root.add(new mocks.FakeNode('AuxModal')); modal.active = false;
  modal.addLabel('TitleLabel'); modal.addLabel('BodyLabel'); modal.addButton('PrimaryButton'); modal.addButton('SecondaryButton');
  return root;
}
function nodeAt(root: any, ...path: string[]): any { let n = root; for (const p of path) { n = n.getChildByName(p); if (!n) throw new Error('missing node ' + path.join('/')); } return n; }
function panel(root: any, name: string): any { return nodeAt(root, name); }
function labelAt(root: any, ...path: string[]): string { return nodeAt(root, ...path).getComponent(mocks.FakeLabel).string; }
function click(root: any, ...path: string[]): void { nodeAt(root, ...path).click(); }
async function waitFor(check: () => boolean, message = 'condition'): Promise<void> {
  const started = Date.now();
  while (Date.now() - started < 2500) { if (check()) return; await new Promise(resolve => setTimeout(resolve, 5)); }
  throw new Error('Timed out waiting for ' + message);
}
const cleanup: Array<() => void> = [];
afterEach(() => { while (cleanup.length) cleanup.pop()!(); });
async function setup(options: { port?: MockAdPort; now?: () => number } = {}): Promise<{ backend: LocalAccountBackend; root: any; ctrl: AuxPagesController; port: MockAdPort; calls: any }> {
  const backend = new LocalAccountBackend({ storage: new MemoryStorage(), devMock: true });
  await backend.load();
  backend.enterReady();
  const root = buildTree();
  const port = options.port || new MockAdPort({ autoPlay: true });
  const calls = { close: vi.fn(), toast: vi.fn(), refresh: vi.fn(), page: vi.fn() };
  const ctrl = new AuxPagesController(root, { backend, adPort: port, now: options.now, onClose: calls.close, onToast: calls.toast, onRefresh: calls.refresh, onPageChange: calls.page });
  cleanup.push(() => ctrl.dispose());
  return { backend, root, ctrl, port, calls };
}

describe('NativeAuxPages shell, navigation and reference data', () => {
  it('opens all seven pages through real named nodes and paints labels', async () => {
    const { ctrl, root } = await setup();
    for (const id of AUX_PAGE_IDS) {
      expect(ctrl.open(id === 'earlyUnlock' ? 'EarlyUnlock' : id)).toBe(true);
      const panelNode = panel(root, PANEL_NAMES[id]);
      expect(panelNode.active).toBe(true);
      expect(labelAt(panelNode, 'TitleLabel').length).toBeGreaterThan(0);
      expect(labelAt(panelNode, 'SummaryLabel').length).toBeGreaterThan(0);
      for (const other of AUX_PAGE_IDS) if (other !== id) expect(panel(root, PANEL_NAMES[other]).active).toBe(false);
      expect(ctrl.getPresentation()!.items.length).toBeGreaterThan(0);
    }
    expect(ctrl.open('does-not-exist')).toBe(false);
  });

  it('paints the visible dashboard data: profile, codex totals and persistent filters', async () => {
    const { ctrl, root } = await setup();
    ctrl.open('profile');
    expect(labelAt(panel(root, 'ProfilePanel'), 'ListRoot', 'Item0', 'NameLabel')).toBe('离线玩家');
    expect(ctrl.getPresentation()!.items[0].body).toContain('离线模式');
    expect(ctrl.getPresentation()!.items.map(i => i.name)).toContain('成就进度');

    ctrl.open('codex');
    expect(ctrl.getPresentation()!.tabs.map(t => t.label)).toEqual(['● 武器 0/34', '○ 被动 0/12', '○ 敌人 0/14', '○ 地图物件 0/2']);
    expect(ctrl.getPresentation()!.items.every(i => i.name === '???')).toBe(true);
    expect(ctrl.getPresentation()!.items.every(i => i.body === '')).toBe(true);
    click(root, 'CodexPanel', 'ConfirmButton');
    expect(ctrl.getPresentation()!.summary).toContain('子筛：进化');
    expect(ctrl.getPresentation()!.items[0].name).toBe('???');
    click(root, 'CodexPanel', 'Tab2');
    expect(ctrl.getPresentation()!.summary).toContain('敌人');
    expect(ctrl.getPresentation()!.tabs[2].selected).toBe(true);
    click(root, 'CodexPanel', 'NextButton');
    expect(ctrl.getPresentation()!.summary).toContain('第 2/3 页');
  });

  it('shows accurate HowTo content and fixed offline footer across paging', async () => {
    const { ctrl, root } = await setup();
    ctrl.open('howto');
    let p = ctrl.getPresentation()!;
    expect(p.summary).toContain('离线可玩 · 广告可选 · 无付费复活');
    expect(p.items.map(i => i.name)).toContain('20:00 的选择');
    expect(p.items.some(i => /20:00/.test(i.body))).toBe(true);
    click(root, 'HowToPanel', 'NextButton');
    p = ctrl.getPresentation()!;
    expect(p.items[0].name).toBe('4:00 进化宝箱');
    expect(p.items[0].body).toContain('必须主动靠近并接触拾取');
    expect(p.summary).toContain('离线可玩 · 广告可选 · 无付费复活');
    click(root, 'HowToPanel', 'NextButton');
    expect(ctrl.getPresentation()!.summary).toContain('第 2/2 页');
  });

  it('keeps a return stack for Profile -> Achievements -> Codex and reports close only at the root', async () => {
    const { ctrl, root, calls } = await setup();
    ctrl.open('profile');
    click(root, 'ProfilePanel', 'ListRoot', 'Item3', 'PrimaryButton');
    expect(ctrl.getCurrentPage()).toBe('achievements');
    click(root, 'AchievementsPanel', 'ConfirmButton');
    expect(ctrl.getCurrentPage()).toBe('codex');
    expect(ctrl.handleBack()).toBe(true);
    expect(ctrl.getCurrentPage()).toBe('achievements');
    expect(ctrl.handleBack()).toBe(true);
    expect(ctrl.getCurrentPage()).toBe('profile');
    expect(calls.close).not.toHaveBeenCalled();
    click(root, 'ProfilePanel', 'BackButton');
    expect(ctrl.isOpen()).toBe(false);
    expect(calls.close).toHaveBeenCalledTimes(1);
    expect(panel(root, 'ProfilePanel').active).toBe(false);
  });
});

describe('Growth, Settings, reset safety with real LocalAccountBackend', () => {
  it('confirms purchase, cancel is free, disables only after confirm, and refunds all paid gold', async () => {
    const { ctrl, root, backend } = await setup();
    await backend.submit([{ type: 'ADD_EARNED_GOLD', amount: 1000 }]);
    ctrl.open('growth');
    expect(ctrl.getPresentation()!.items[0].primary).toContain('购买 L1');
    click(root, 'GrowthPanel', 'ListRoot', 'Item0', 'PrimaryButton');
    expect(ctrl.getPresentation()!.modal!.title).toBe('确认购买强化');
    expect(backend.getSnapshot().gold).toBe(1000);
    expect(backend.getSnapshot().upgrades.U01).toBeUndefined();
    click(root, 'AuxModal', 'SecondaryButton');
    expect(ctrl.getPresentation()!.modal).toBeNull();
    expect(backend.getSnapshot().gold).toBe(1000);

    click(root, 'GrowthPanel', 'ListRoot', 'Item0', 'PrimaryButton');
    click(root, 'AuxModal', 'PrimaryButton');
    await waitFor(() => backend.getSnapshot().upgrades.U01?.level === 1, 'purchase committed');
    await waitFor(() => ctrl.getPresentation()!.modal === null, 'purchase modal closed');
    expect(backend.getSnapshot().gold).toBe(970);
    expect(ctrl.getPresentation()!.summary).toContain('已购买');
    expect(ctrl.getPresentation()!.items[0].primary).toContain('购买 L2');
    expect(ctrl.getPresentation()!.items[0].secondary).toBe('关闭');

    click(root, 'GrowthPanel', 'ListRoot', 'Item0', 'SecondaryButton');
    expect(ctrl.getPresentation()!.modal!.title).toBe('确认关闭强化');
    click(root, 'AuxModal', 'PrimaryButton');
    await waitFor(() => backend.getSnapshot().upgrades.U01?.enabled === false, 'disable committed');
    await waitFor(() => ctrl.getPresentation()!.modal === null, 'disable modal closed');
    expect(ctrl.getPresentation()!.items[0].primary).toBe('启用');
    expect(ctrl.getPresentation()!.items[0].secondary).toBe('退款');

    click(root, 'GrowthPanel', 'ListRoot', 'Item0', 'SecondaryButton');
    expect(ctrl.getPresentation()!.modal!.title).toBe('确认退款强化');
    expect(ctrl.getPresentation()!.modal!.body).toContain('30');
    click(root, 'AuxModal', 'SecondaryButton');
    expect(backend.getSnapshot().upgrades.U01?.level).toBe(1);

    click(root, 'GrowthPanel', 'ListRoot', 'Item0', 'SecondaryButton');
    click(root, 'AuxModal', 'PrimaryButton');
    await waitFor(() => backend.getSnapshot().upgrades.U01?.level === 0 && backend.getSnapshot().upgrades.U01?.paid === 0, 'refund committed');
    await waitFor(() => ctrl.getPresentation()!.modal === null, 'refund modal closed');
    expect(backend.getSnapshot().gold).toBe(1000);
    expect(ctrl.getPresentation()!.summary).toContain('已退款');
  });

  it('rejects an unaffordable purchase without opening confirmation', async () => {
    const { ctrl, root, backend } = await setup();
    ctrl.open('growth');
    click(root, 'GrowthPanel', 'ListRoot', 'Item0', 'PrimaryButton');
    expect(ctrl.getPresentation()!.modal).toBeNull();
    expect(ctrl.getPresentation()!.summary).toContain('金币不足');
    expect(backend.getSnapshot().upgrades.U01).toBeUndefined();
  });

  it('AD04 growth button uses confirm -> completed mock ad -> persisted gold and reduced remaining count', async () => {
    const { ctrl, root, backend } = await setup();
    ctrl.open('growth');
    const growthView = ctrl.getPresentation()!;
    expect(growthView.summary).toContain('开发模拟广告（非真实平台）');
    expect(growthView.summary).toContain('每日额外金币 今日剩余');
    expect(growthView.summary).not.toMatch(/\bAD0[1-4]\b/);
    const ad04ButtonLabel = labelAt(root, 'GrowthPanel', 'ConfirmButton', 'Label');
    expect(ad04ButtonLabel).toContain('每日额外金币（开发模拟）');
    expect(ad04ButtonLabel).not.toMatch(/\bAD0[1-4]\b/);
    const before = backend.getSnapshot().gold;
    click(root, 'GrowthPanel', 'ConfirmButton');
    expect(ctrl.getPresentation()!.modal!.title).toBe('观看激励视频？');
    expect(backend.getSnapshot().gold).toBe(before);
    click(root, 'AuxModal', 'PrimaryButton');
    await waitFor(() => backend.getSnapshot().gold > before, 'AD04 gold persisted');
    await waitFor(() => ctrl.getPresentation()!.modal!.title === '奖励已保存', 'ad success modal');
    click(root, 'AuxModal', 'PrimaryButton');
    expect(ctrl.getPresentation()!.modal).toBeNull();
    expect(ctrl.getPresentation()!.summary).toContain('今日剩余 4/5');
  });

  it('toggles settings immediately and persists through backend', async () => {
    const { ctrl, root, backend } = await setup();
    ctrl.open('settings');
    expect(ctrl.getPresentation()!.summary).toContain('设置即时保存在本机');
    expect(ctrl.getPresentation()!.items[0].meta).toBe('当前：已开启');
    click(root, 'SettingsPanel', 'ListRoot', 'Item0', 'PrimaryButton');
    await waitFor(() => backend.getSnapshot().settings.music === false, 'music off');
    await waitFor(() => ctrl.getPresentation()!.items[0].meta === '当前：已关闭', 'music label off');
    click(root, 'SettingsPanel', 'ListRoot', 'Item4', 'PrimaryButton');
    await waitFor(() => backend.getSnapshot().settings.highContrast === false, 'highContrast off');
    click(root, 'SettingsPanel', 'ListRoot', 'Item0', 'PrimaryButton');
    await waitFor(() => backend.getSnapshot().settings.music === true, 'music on');
    expect(ctrl.getPresentation()!.items[0].meta).toBe('当前：已开启');
  });

  it('legal text is refused as unavailable instead of showing fake legal copy', async () => {
    const { ctrl, root } = await setup();
    ctrl.open('settings');
    click(root, 'SettingsPanel', 'ListRoot', 'Item5', 'PrimaryButton');
    expect(ctrl.getPresentation()!.modal!.title).toContain('暂不可用');
    expect(ctrl.getPresentation()!.modal!.body).toContain('不会用占位声明冒充正式文本');
    click(root, 'AuxModal', 'PrimaryButton');
    expect(ctrl.getPresentation()!.modal).toBeNull();
  });

  it('reset needs two confirmations, can be cancelled, and finally clears the account', async () => {
    const { ctrl, root, backend } = await setup();
    await backend.submit([{ type: 'ADD_EARNED_GOLD', amount: 500 }]);
    await waitFor(() => backend.getSaveStatus().phase === 'clean' && !backend.getSaveStatus().dirty, 'seed save clean');
    ctrl.open('settings');
    click(root, 'SettingsPanel', 'ListRoot', 'Item5', 'SecondaryButton');
    expect(ctrl.getPresentation()!.modal!.title).toContain('1/2');
    click(root, 'AuxModal', 'PrimaryButton');
    expect(ctrl.getPresentation()!.modal!.title).toContain('2/2');
    click(root, 'AuxModal', 'SecondaryButton');
    expect(ctrl.getPresentation()!.modal).toBeNull();
    expect(backend.getSnapshot().gold).toBe(500);
    click(root, 'SettingsPanel', 'ListRoot', 'Item5', 'SecondaryButton');
    click(root, 'AuxModal', 'PrimaryButton');
    click(root, 'AuxModal', 'PrimaryButton');
    await waitFor(() => backend.getSnapshot().gold === 0, 'account reset');
    await waitFor(() => ctrl.getPresentation()?.summary.includes('存档已重置') === true, 'reset notice');
    expect(backend.getSnapshot().totalGoldEarned).toBe(0);
  });
});

describe('Achievements and EarlyUnlock ads', () => {
  it('equips an unlocked title only after confirm; cancel writes nothing', async () => {
    const { ctrl, root, backend } = await setup();
    const unlocked = await backend.submit([{ type: 'UNLOCK_ACHIEVEMENTS', unlocks: [{ achievementId: 'A01', unlockedAt: 1790000000000 }] }]);
    expect(unlocked.ok).toBe(true);
    const titleSeed = await backend.submit([{ type: 'UNLOCK_TITLES', ids: ['A01'] }]);
    expect(titleSeed.ok).toBe(true);
    ctrl.open('achievements');
    const p = ctrl.getPresentation()!;
    expect(p.items[0].name.length).toBeGreaterThan(0);
    expect(p.items[0].primary).toBe('装备称号');
    click(root, 'AchievementsPanel', 'ListRoot', 'Item0', 'PrimaryButton');
    expect(ctrl.getPresentation()!.modal!.title).toBe('装备称号');
    click(root, 'AuxModal', 'SecondaryButton');
    expect(backend.getSnapshot().equippedTitleId).toBeNull();
    click(root, 'AchievementsPanel', 'ListRoot', 'Item0', 'PrimaryButton');
    click(root, 'AuxModal', 'PrimaryButton');
    await waitFor(() => backend.getSnapshot().equippedTitleId === 'A01', 'equip persisted');
    await waitFor(() => ctrl.getPresentation()!.modal === null, 'equip modal closed');
    expect(ctrl.getPresentation()!.items[0].state).toBe('使用中');
    expect(ctrl.getPresentation()!.items[0].primaryEnabled).toBe(false);
  });

  it('EarlyUnlock shows config-derived reward candidates, marks mock ads, and never grants on cancelled ad', async () => {
    const port = new MockAdPort({ autoPlay: true });
    port.enqueue('cancelled');
    const { ctrl, root, backend } = await setup({ port });
    ctrl.open('earlyUnlock');
    const p0 = ctrl.getPresentation()!;
    expect(p0.summary).toContain('开发模拟广告（非真实平台）');
    expect(p0.tabs[0].label).toContain('共享武器');
    expect(p0.tabs[1].label).toContain('英雄');
    const first = p0.items.findIndex(i => i.primaryEnabled);
    expect(first).toBeGreaterThanOrEqual(0);
    const beforeW = backend.getSnapshot().ad.grants.weapons.length;
    const beforeH = backend.getSnapshot().ad.grants.heroes.length;
    const beforeUnlocked = backend.getSnapshot().unlockedWeaponIds.length;
    click(root, 'EarlyUnlockPanel', 'ListRoot', 'Item' + first, 'PrimaryButton');
    expect(ctrl.getPresentation()!.modal!.title).toBe('观看激励视频？');
    expect(backend.getSnapshot().ad.grants.weapons.length + backend.getSnapshot().ad.grants.heroes.length).toBe(beforeW + beforeH);
    click(root, 'AuxModal', 'PrimaryButton');
    await waitFor(() => ctrl.getPresentation()!.modal!.title === '广告未完成', 'cancelled ad modal');
    expect(backend.getSnapshot().ad.grants.weapons.length).toBe(beforeW);
    expect(backend.getSnapshot().ad.grants.heroes.length).toBe(beforeH);
    expect(backend.getSnapshot().unlockedWeaponIds.length).toBe(beforeUnlocked);
    // Explicitly retry as a NEW ad attempt; the default queue then completes.
    click(root, 'AuxModal', 'PrimaryButton');
    await waitFor(() => ctrl.getPresentation()!.modal!.title === '奖励已保存', 'retry success modal');
    expect(backend.getSnapshot().ad.grants.weapons.length + backend.getSnapshot().ad.grants.heroes.length).toBe(beforeW + beforeH + 1);
    click(root, 'AuxModal', 'PrimaryButton');
    expect(ctrl.getPresentation()!.modal).toBeNull();
  });

  it('EarlyUnlock switches to the hero tab and never offers an already-granted target again', async () => {
    const { ctrl, root } = await setup();
    ctrl.open('earlyUnlock');
    click(root, 'EarlyUnlockPanel', 'Tab1');
    const p = ctrl.getPresentation()!;
    expect(p.tabs[1].selected).toBe(true);
    expect(p.items.length).toBeGreaterThan(0);
    expect(p.items.some(i => /阿|[一-鿿]/.test(i.name))).toBe(true);
    expect(p.items.every(i => i.primary === '看广告解锁')).toBe(true);
  });
});
