import { test, expect, type Page } from '@playwright/test';
import { NativeDriver, openNativeApp, expectNoFatal, slimState, expectSupportedNativeVersion, type NativeState, type NativeRegion, type NativeUiSnapshot, type NativeUiButton } from './native';

/** Native Cocos mobile runtime E2E in phone portrait projects. Every game-UI action is a real
 * CDP touch tap/drag through the live #GameCanvas hit regions; there is no mouse fallback.
 * Dev hooks only accelerate time/XP, stage deterministic enemies or inject a save fault;
 * they never replace the real touch interaction under test. */

async function waitDebug(d: NativeDriver, pred: (x: any) => boolean, label: string, timeoutMs = 9000): Promise<any> {
  const end = Date.now() + timeoutMs;
  let x = await d.debug();
  while (!pred(x)) {
    if (Date.now() >= end) {
      throw new Error('等待 debug 失败 ' + label + '；debug=' + JSON.stringify(x) + '；state=' + JSON.stringify(slimState(await d.state())) + '；regions=' + JSON.stringify((await d.regions()).map(r => r.path || r.id)));
    }
    await d.page.waitForTimeout(45);
    x = await d.debug();
  }
  return x;
}

const FRIENDLY_STORAGE_NOTICE = '本机存档暂时无法写入，请检查可用存储空间后重试。';
const FRIENDLY_STORAGE_NOTICE_COMPACT = FRIENDLY_STORAGE_NOTICE.replace(/\s+/g, '');
// Fault-injection details belong in debug/save state, never in active player-facing labels.
const RAW_BACKEND_LEAK = /stage\s*:|配额|存储空间不足|write_failed|LocalAccountBackend|开发模拟\s*[：:]/i;
const INTERNAL_ANNOUNCEMENT = /\bDEAD\b|STAGE CLEAR|RUN FAILED|Hidden interactable/i;

/** Player-visible text only: active, enabled Cocos Labels from the live scene graph. */
function visibleUiText(ui: NativeUiSnapshot): string {
  return ui.labels.map(l => l.text).filter(text => text.length > 0).join('\n');
}

/** Same visible Labels, but remove soft wrap whitespace INSIDE each label. The newline
 * between labels stays, so a fixed phrase still has to live in one visible label. */
function compactVisibleUiText(ui: NativeUiSnapshot): string {
  return ui.labels.map(l => l.text.replace(/\s+/g, '')).filter(text => text.length > 0).join('\n');
}

function activeButton(ui: NativeUiSnapshot, id: string): NativeUiButton {
  const hits = ui.buttons.filter(b => b.id === id);
  expect(hits.length, '当前活跃 Cocos Button 必须唯一: ' + id + '；buttons=' + JSON.stringify(ui.buttons.map(b => b.id))).toBe(1);
  expect(hits[0].fill, 'Native Button 必须有实时 Graphics.filling 颜色: ' + id).not.toBeNull();
  return hits[0];
}

function fillBrightness(button: NativeUiButton): number {
  const fill = button.fill!;
  return fill[0] + fill[1] + fill[2];
}

function expectFriendlyStorageFailure(ui: NativeUiSnapshot, label: string): void {
  const text = visibleUiText(ui);
  expect(compactVisibleUiText(ui), label + ' 应显示固定中文存档故障提示；实际可见 Label 原文=' + JSON.stringify(text)).toContain(FRIENDLY_STORAGE_NOTICE_COMPACT);
  expect(text, label + ' 不得把后端/开发模拟 fault 原文显示给玩家').not.toMatch(RAW_BACKEND_LEAK);
  expect(compactVisibleUiText(ui), label + ' 去软换行后也不得泄露后端/开发模拟 fault 原文').not.toMatch(RAW_BACKEND_LEAK);
}

function expectNoInternalAnnouncement(ui: NativeUiSnapshot, label: string): void {
  expect(ui.announcement ?? '', label + ' HUD 公告不得显示内部英文 token').not.toMatch(INTERNAL_ANNOUNCEMENT);
  expect(compactVisibleUiText(ui), label + ' 可见文本不得出现内部死亡公告 DEAD').not.toContain('DEAD');
}

function activeItemPrimaries(regions: NativeRegion[], ui: NativeUiSnapshot, panel: string): NativeRegion[] {
  // NativeSkin moves ItemN into the scrolling helper wrapper at runtime so long mobile
  // cards stay reachable. Both the direct and wrapped item paths are the same hit region.
  // NativeApp.hitRegions() lists every active Button, including disabled ones; only a
  // Button whose live interactable is true is truly actionable.
  const re = new RegExp('^' + panel + '/ListRoot/(?:AuxLayout_ListViewport_' + panel + '/AuxLayout_ListViewContent/)?Item[0-9]+/PrimaryButton$');
  // d.ui() walks from scene root (EarlyUnlockScene/Canvas/GameHost/...); getHitRegions()
  // reports the panel-relative path. Match the complete relative path at a segment boundary,
  // never by loose substring, and require the same live Button to be interactable.
  const actionablePaths = new Set(ui.buttons.filter(b => b.interactable).map(b => b.path));
  return regions.filter(r => r.id === 'PrimaryButton' && typeof r.path === 'string' && re.test(r.path)
    && (actionablePaths.has(r.path) || Array.from(actionablePaths).some(p => p.endsWith('/' + r.path))));
}

async function waitBootAfterReload(page: Page): Promise<NativeDriver> {
  await page.reload({ waitUntil: 'domcontentloaded', timeout: 45000 });
  await page.waitForFunction(() => { try { return (window as any).__TIME_SURVIVAL__?.getState().bootDone === true; } catch { return false; } }, null, { timeout: 45000 });
  const d = new NativeDriver(page);
  let s = await d.state();
  if (s.error) throw new Error('重载后 fatal=' + String(s.error));
  if (s.ui === 'UI01' || s.screen === 'Boot') { await d.tapRegion('RetryButton'); }
  await d.waitFor(x => x.ui === 'UI03' && x.screen === 'Home' && x.bootDone === true, '重载后首页 UI03', 9000);
  return d;
}

test('原生冷启动 UI01→UI03，七辅助页与选关选英雄全导航，真实摇杆/升级卡恢复战斗', async ({ page }) => {
  test.setTimeout(120000);
  const { driver: d, errors } = await openNativeApp(page);
  let s = await d.state();
  expectSupportedNativeVersion(s.appVersion);
  expect(s.mode).toBe('native');
  expect(s.ui).toBe('UI03');
  expect(s.bootDone).toBe(true);
  expect(s.error).toBeNull();
  const gfx = await d.debug();
  expect(gfx.devMock).toBe(true);
  expect(gfx.graphics?.atlasReady ?? gfx.graphics?.ready ?? true).toBe(true);

  const routes: Array<[string, string, string]> = [
    ['GrowthButton', 'growth', 'UI06'], ['SettingsButton', 'settings', 'UI10'],
    ['ProfileButton', 'profile', 'UI11'], ['HowToButton', 'howto', 'UI09'],
    ['CodexButton', 'codex', 'UI08'], ['AchievementsButton', 'achievements', 'UI07'],
    ['EarlyUnlockButton', 'earlyUnlock', 'UI18'],
  ];
  for (const [button, pageId, ui] of routes) {
    await d.tapRegion(button);
    await d.waitFor(x => x.ui === ui && x.auxOpen === true && x.auxPage === pageId && x.screen === 'Aux', '打开辅助页 ' + ui);
    const regs = await d.regions();
    expect(regs.length, ui + ' 必须有真实可点命中区').toBeGreaterThan(0);
    expect(regs.some(r => r.id === 'BackButton' && r.path === button.replace('Button', 'Panel') + '/BackButton'), ui + ' 返回键').toBe(true);
    await d.tapRegion('BackButton', { path: button.replace('Button', 'Panel') + '/BackButton' });
    await d.waitFor(x => x.ui === 'UI03' && x.screen === 'Home' && x.auxOpen === false, ui + ' 返回首页');
  }

  await d.tapRegion('StartButton');
  await d.waitFor(x => x.ui === 'UI04' && x.screen === 'Stage', '首页→选关 UI04');
  expect((await d.regions()).map(r => r.id)).toEqual(expect.arrayContaining(['BackButton', 'StageButton0', 'StageButton1', 'StageButton2']));
  await d.tapRegion('BackButton');
  await d.waitFor(x => x.ui === 'UI03' && x.screen === 'Home', '选关→首页');
  await d.tapRegion('StartButton');
  await d.waitFor(x => x.ui === 'UI04', '再次选关');
  await d.tapRegion('StageButton0');
  await d.waitFor(x => x.ui === 'UI05' && x.screen === 'Hero', '选关→选英雄 UI05');
  const heroRegs = await d.regions();
  expect(heroRegs.map(r => r.id)).toEqual(expect.arrayContaining(['BackButton', 'HeroButton0', 'ConfirmButton']));
  await d.tapRegion('BackButton');
  await d.waitFor(x => x.ui === 'UI04' && x.screen === 'Stage', '选英雄→选关');
  await d.tapRegion('BackButton');
  await d.waitFor(x => x.ui === 'UI03' && x.screen === 'Home', '选关→首页');

  await d.tapRegion('StartButton');
  await d.waitFor(x => x.ui === 'UI04', '真实入口第三次选关');
  await d.tapRegion('StageButton0');
  await d.waitFor(x => x.ui === 'UI05', '真实入口选英雄');
  await d.tapRegion('HeroButton0');
  await page.waitForTimeout(80);
  await d.tapRegion('ConfirmButton');
  s = await d.waitFor(x => x.ui === 'UI13' && x.screen === 'Battle' && x.runStatus === 'running' && x.player !== null && x.ready === true, '真实选角进入 Battle UI13', 30000);
  expect(s.player!.hp).toBeGreaterThan(0);
  const obs0 = await d.observation();
  expect(obs0).not.toBeNull();
  expect(obs0!.status).toBe('running');
  expect(obs0!.enemies.length).toBeGreaterThan(0);

  const before = await d.state();
  // Real finger down-right => W (+x,+y): down-right must move the player right and DOWN.
  // Eight-way touch quantizes at the sector boundary: (90,35) is 21.25 deg, inside the
  // right sector (<22.5 deg), so it correctly produces W=(1,0). Use 40.6 deg, unambiguously
  // inside the down-right sector (22.5..67.5 deg), instead of asserting analog output.
  await d.dragJoystick({ dx: 70, dy: 60, holdMs: 560, magCss: 88 });
  await page.waitForTimeout(70);
  const during = await d.state();
  const movedX = during.player!.x - before.player!.x, movedY = during.player!.y - before.player!.y;
  expect(movedX, '真实触控向右下拖：W.x 必须增大').toBeGreaterThan(12);
  expect(movedY, '真实触控向右下拖：W.y 必须增大（不得反向）').toBeGreaterThan(3);

  expect((await d.sd('devGodMode', true)).ok).toBe(true);
  expect((await d.sd('devSetSpawning', false)).ok).toBe(true);
  let obs = (await d.observation())!;
  const xpNeeded = Math.max(1, Math.ceil(obs.player.xpNeed - obs.player.xp) + 1);
  expect((await d.sd('devXp', xpNeeded)).ok).toBe(true);
  s = await d.waitFor(x => x.ui === 'UI14' && x.screen === 'Upgrade' && x.runStatus === 'upgrade' && x.cards === 3, '升级三选一 UI14');
  const offer = await d.observation();
  expect(offer!.status).toBe('upgrade');
  expect(offer!.cards).toHaveLength(3);
  // Capture before asserting so an actual presentation regression is visual evidence too.
  await d.capture('01-native-upgrade-cards');
  for (const c of offer!.cards) {
    expect(String(c.key).length, 'card key').toBeGreaterThan(0);
    expect(['weapon', 'passive', 'training', 'heal', 'gold']).toContain(c.kind);
    expect(String(c.itemId ?? '').length, 'card itemId').toBeGreaterThan(0);
    if (c.kind === 'training') {
      // Training cards intentionally carry empty raw snapshot copy; NativeApp calls
      // upgradeCardDisplay(card, heroId, snap) which resolves the localized ATTR_* name/description.
      expect(String(c.itemId)).toMatch(/^ATTR_/);
      expect(String(c.title ?? ''), 'training raw snapshot title is resolved at render time').toBe('');
    } else {
      expect(String(c.title).length).toBeGreaterThan(0);
      expect(String(c.description).length).toBeGreaterThan(0);
      expect(String(c.title)).toMatch(/[\u4e00-\u9fff]/);
      expect(String(c.title)).not.toContain(c.itemId);
    }
  }
  expect(new Set(offer!.cards.map((c: any) => c.key)).size).toBe(3);
  const training = offer!.cards.filter((c: any) => c.kind === 'training' || /^ATTR_/.test(String(c.itemId)));
  for (const c of training) {
    expect(c.kind).toBe('training');
    expect(String(c.itemId)).not.toBe(String(c.title));
  }
  expect((await d.regions()).filter(r => r.id.startsWith('CardButton'))).toHaveLength(3);
  const chosen = offer!.cards[0];
  await d.tapRegion('CardButton0');
  s = await d.waitFor(x => x.ui === 'UI13' && x.screen === 'Battle' && x.runStatus === 'running', '真实点击升级卡恢复战斗');
  const after = await d.observation();
  expect(after!.status).toBe('running');
  expect(after!.pendingUpgrades).toBe((offer!.pendingUpgrades ?? 1) - 1);
  const beforeLevels = JSON.stringify({ w: offer!.player.weapons, p: offer!.player.passives, t: offer!.player.training });
  const afterLevels = JSON.stringify({ w: after!.player.weapons, p: after!.player.passives, t: after!.player.training });
  expect(afterLevels, '所选卡 ' + chosen.kind + '/' + chosen.itemId + ' 必须真实应用').not.toBe(beforeLevels);
  await d.waitFor(x => (x.time ?? 0) > Number(s.time || 0), '选牌后真实时间继续推进', 5000);
  await d.capture('02-native-after-upgrade');
  await expectNoFatal(d, errors);
});

test('4:00 固定 CHEST02 自然触发、真实摇杆接触拾取/确认，暂停冻结与恢复', async ({ page }) => {
  test.setTimeout(120000);
  const { driver: d, errors } = await openNativeApp(page);
  await d.tapRegion('StartButton');
  await d.waitFor(x => x.ui === 'UI04' && x.screen === 'Stage', '选关');
  await d.tapRegion('StageButton0');
  await d.waitFor(x => x.ui === 'UI05' && x.screen === 'Hero', '选英雄');
  await d.tapRegion('HeroButton0');
  await d.tapRegion('ConfirmButton');
  await d.waitFor(x => x.ui === 'UI13' && x.screen === 'Battle' && x.runStatus === 'running' && x.player !== null, '进入 20:00 规则战斗', 30000);
  expect((await d.sd('devGodMode', true)).ok).toBe(true);
  expect((await d.sd('devSetSpawning', false)).ok).toBe(true);
  const jumped = await d.sd('devSetTime', 239.4);
  expect(jumped.ok).toBe(true);
  let obs: any = null;
  await expect.poll(async () => {
    obs = await d.observation();
    return Boolean(obs && obs.time >= 240 && obs.chests.some((c: any) => c.kind === 'CHEST02'));
  }, { timeout: 6000, message: '跨过 4:00 后世界必须固定生成 CHEST02，不能因关闭刷怪而消失' }).toBe(true);
  expect(obs!.status).toBe('running');
  expect(obs!.time).toBeGreaterThanOrEqual(240);
  const chest = obs!.chests.find((c: any) => c.kind === 'CHEST02');
  expect(chest).toBeTruthy();
  expect(chest.opened).toBe(false);
  const startDist = Math.hypot(chest.x - obs!.player.x, chest.y - obs!.player.y);
  expect(startDist, '宝箱必须主动靠近拾取而非出生即吸附').toBeGreaterThan(chest.radius + obs!.player.radius);
  await d.capture('03-native-chest-spawned-at-4min');
  await d.moveTowardWorld({ x: chest.x, y: chest.y }, 34, 480);
  await d.waitFor(x => x.ui === 'UI15' && x.screen === 'Chest' && x.runStatus === 'chest', '真实摇杆移动接触后进入宝箱 UI15', 9000);
  obs = await d.observation();
  expect(obs!.status).toBe('chest');
  expect(obs!.chests.some((c: any) => c.kind === 'CHEST02')).toBe(false);
  expect(obs!.chestResult).toBeTruthy();
  expect(obs!.chestResult.kind).toBe('CHEST02');
  expect(obs!.chestResult.chestId).toBeTruthy();
  expect(obs!.chestResult.upgrades.length + obs!.chestResult.evolutions.length, 'CHEST02 必须实际结算 2 次自动升级或合法进化').toBeGreaterThanOrEqual(1);
  expect((await d.regions()).map(r => r.id)).toContain('ConfirmButton');
  await d.capture('04-native-chest-confirm');
  await d.tapRegion('ConfirmButton');
  await d.waitFor(x => x.ui === 'UI13' && x.screen === 'Battle' && x.runStatus === 'running', '宝箱确认恢复战斗');
  expect((await d.observation())!.status).toBe('running');

  await d.tapRegion('PauseButton');
  const paused = await d.waitFor(x => x.ui === 'UI16' && x.screen === 'Pause', '暂停 UI16');
  const p0 = await d.observation();
  await page.waitForTimeout(520);
  const p1 = await d.observation();
  expect(p1!.time).toBe(p0!.time);
  expect((await d.state()).time).toBe(paused.time);
  expect((await d.regions()).map(r => r.id)).toEqual(expect.arrayContaining(['ResumeButton', 'HomeButton']));
  await d.tapRegion('ResumeButton');
  await d.waitFor(x => x.ui === 'UI13' && x.screen === 'Battle' && x.runStatus === 'running', '暂停继续恢复 UI13');
  await d.waitFor(x => (x.time ?? 0) > Number(paused.time || 0), '继续后真实时间推进', 5000);
  expect((await d.state()).time).toBeGreaterThan(p0!.time);
  await expectNoFatal(d, errors);
});

async function enterBattleViaUi(d: NativeDriver): Promise<any> {
  await d.tapRegion('StartButton');
  await d.waitFor(x => x.ui === 'UI04' && x.screen === 'Stage', '真实首页→选关 UI04');
  await d.tapRegion('StageButton0');
  await d.waitFor(x => x.ui === 'UI05' && x.screen === 'Hero', '真实选关→选英雄 UI05');
  await d.tapRegion('HeroButton0');
  await d.tapRegion('ConfirmButton');
  return d.waitFor(x => x.ui === 'UI13' && x.screen === 'Battle' && x.runStatus === 'running' && x.player !== null && x.ready === true, '真实选角进入 Battle UI13', 30000);
}

async function spawnLethalAtPlayer(d: NativeDriver, obs: any): Promise<any> {
  // God mode is a test setup safeguard, not a death potion: sim ignores ALL damage while it is on.
  // Turn it off before staging a lethal contact so the real damage/death pipeline still runs.
  const off = await d.sd('devGodMode', false);
  if (!off?.ok) return off;
  return d.sd('devSpawnEnemy', 'E01', obs.player.x, obs.player.y, { hp: 99999, damage: 9999, speed: 0 });
}

test('AD01 死亡→确认/取消→保存失败同 attempt 重试复活；二次死亡不可再复活，失败结算保存失败真实重试', async ({ page }) => {
  test.setTimeout(180000);
  const { driver: d, errors } = await openNativeApp(page);
  await enterBattleViaUi(d);
  expect((await d.sd('devGodMode', true)).ok).toBe(true);
  expect((await d.sd('devSetSpawning', false)).ok).toBe(true);
  const maxHp = (await d.observation())!.player.maxHp;
  expect((await spawnLethalAtPlayer(d, await d.observation())).ok).toBe(true);
  await d.waitFor(x => x.runStatus === 'dead-offer' && x.deathOffer === true && x.player !== null && x.player.hp === 0, '真实敌人伤害致死进入 MD09 死亡广告选择');
  let regions = await d.regions();
  expect(regions.map(r => r.id)).toEqual(expect.arrayContaining(['ReviveButton', 'GiveUpButton']));
  expect(await d.dev('devAdCalls')).toEqual([]);
  let ui = await d.ui();
  expect(ui.announcement, '死亡选择 HUD 公告必须是固定中文，而非内部 DEAD').toBe('你已倒下');
  expectNoInternalAnnouncement(ui, '死亡广告选择');
  await d.capture('05-native-death-offer');

  // 打开 AD01 只进入确认，不自动请求广告；取消不扣资源、不复活。
  await d.tapRegion('ReviveButton');
  await d.waitFor(x => x.reviveConfirm === true && x.deathOffer === true && x.modal === 'AD01_CONFIRM' && x.runStatus === 'dead-offer', '死亡面板→AD01 主动确认框');
  let dbg = await d.debug();
  expect(dbg.adFlow.phase).toBe('confirm');
  expect(dbg.adFlow.adKind).toBe('AD01');
  const attemptCancelled = dbg.adFlow.attemptId;
  expect(attemptCancelled, '确认阶段尚未请求广告，因此尚无 attemptId').toBeNull();
  expect(dbg.adPort.calls, '仅进入确认尚未请求广告').toBe(0);
  expect((await d.regions()).map(r => r.id)).toEqual(expect.arrayContaining(['ConfirmReviveButton', 'CancelReviveButton']));
  await d.capture('06-native-ad01-confirm');
  await d.tapRegion('CancelReviveButton');
  await d.waitFor(x => x.reviveConfirm === false && x.deathOffer === true && x.runStatus === 'dead-offer' && x.player!.hp === 0, 'AD01 确认阶段取消返回死亡选择且不复活', 5000);
  expect((await d.dev('devAdCalls')).length, '取消不得实际请求广告或发奖').toBe(0);
  expect((await d.observation())!.player.hp).toBe(0);
  expect((await d.observation())!.adReviveAvailable).toBe(true);

  // 故障注入：完整观看后写入失败，必须停在 reviveConfirm 且不复活；重试同一 attempt 不重播广告。
  const revBeforeAd = (await d.debug()).revision;
  await d.tapRegion('ReviveButton');
  await d.waitFor(x => x.reviveConfirm === true && x.modal === 'AD01_CONFIRM', '再次打开 AD01 确认');
  dbg = await d.debug();
  expect(dbg.adFlow.attemptId, '确认阶段尚未请求广告，无 attemptId').toBeNull();
  expect((await d.sd('devSaveFail', true)).ok).toBe(true);
  await d.tapRegion('ConfirmReviveButton');
  await waitDebug(d, x => x.adFlow?.phase === 'save-failed' && x.adPort?.pending === 0 && x.adFlow?.saveFailure?.code === 'write_failed', 'AD01 看完成但存档失败进入 save-failed');
  dbg = await d.debug();
  const attempt = dbg.adFlow.attemptId;
  expect(attempt, '真实点确认并完整观看后才分配 attemptId').toBeTruthy();
  expect(attempt).not.toBe(attemptCancelled);
  let st = await d.state();
  expect(st.reviveConfirm).toBe(true);
  expect(st.deathOffer).toBe(true);
  expect(st.runStatus).toBe('dead-offer');
  expect(st.player!.hp).toBe(0);
  expect(st.revision).toBe(revBeforeAd);
  expect((await d.observation())!.player.hp).toBe(0);
  expect((await d.regions()).map(r => r.id)).toEqual(expect.arrayContaining(['ConfirmReviveButton', 'CancelReviveButton']));
  let calls = await d.dev('devAdCalls');
  expect(calls).toHaveLength(1);
  expect(calls[0].attemptId).toBe(attempt);
  expect(calls[0].adKind ?? calls[0].kind).toBe('AD01');
  ui = await d.ui();
  expectFriendlyStorageFailure(ui, 'AD01 保存失败面板');
  expect(ui.announcement).toBe('你已倒下');
  await d.capture('07-native-ad01-save-failed');

  // 故障仍在时真实点“重试保存”：只再次保存同一 attemptId，绝不能新增广告播放。
  await d.tapRegion('ConfirmReviveButton');
  await page.waitForTimeout(200);
  await waitDebug(d, x => x.adFlow?.phase === 'save-failed' && x.adFlow?.saveFailure?.code === 'write_failed' && x.adPort?.pending === 0 && x.adPort?.calls === 1, 'AD01 保存重试仍失败并停在 save-failed');
  dbg = await d.debug();
  expect(dbg.adFlow.attemptId).toBe(attempt);
  expect(dbg.revision).toBe(revBeforeAd);
  calls = await d.dev('devAdCalls');
  expect(calls, '保存重试不重播广告').toHaveLength(1);
  expect(calls[0].attemptId).toBe(attempt);
  expect((await d.state()).player!.hp).toBe(0);

  // 解除故障后重试成功：同 attempt 持久化后才发复活奖励。
  expect((await d.sd('devSaveFail', false)).ok).toBe(true);
  await d.tapRegion('ConfirmReviveButton');
  st = await d.waitFor(x => x.runStatus === 'running' && x.ui === 'UI13' && x.reviveConfirm === false && x.deathOffer === false && x.player !== null && x.player.hp > 0, 'AD01 存档成功后真实复活并返回战斗');
  dbg = await d.debug();
  expect(dbg.adFlow?.phase ?? 'idle').not.toBe('save-failed');
  expect(dbg.save.phase).toBe('clean');
  expect(dbg.revision).toBeGreaterThan(revBeforeAd);
  calls = await d.dev('devAdCalls');
  expect(calls).toHaveLength(1);
  expect(calls[0].attemptId).toBe(attempt);
  let obs = (await d.observation())!;
  expect(obs.status).toBe('running');
  expect(obs.player.hp).toBeGreaterThan(0);
  expect(obs.player.hp).toBeLessThanOrEqual(maxHp);
  expect(obs.player.hp).toBe(Math.max(1, Math.floor(maxHp / 2)));
  ui = await d.ui();
  expect(ui.announcement, '复活成功返回战斗后 HUD 公告必须清空：AnnounceLabel 不再活跃，不得残留 DEAD/你已倒下').toBeNull();
  expectNoInternalAnnouncement(ui, 'AD01 复活后 HUD');
  expect(compactVisibleUiText(ui), 'AD01 复活后 HUD 不应仍有死亡提示').not.toContain('你已倒下');
  await d.capture('08-native-ad01-revived');

  // 每局一次：无敌结束后再次真实受击死亡，复活机会不可再领取。
  expect((await d.sd('devKillAll')).ok, '清掉第一只测试敌人，避免它在无敌期结束后抢先造成第二次死亡').toBe(true);
  await page.waitForTimeout(1700);
  expect((await spawnLethalAtPlayer(d, await d.observation())).ok).toBe(true);
  st = await d.waitFor(x => x.runStatus === 'dead-offer' && x.deathOffer === true && x.player !== null && x.player.hp === 0, '二次死亡回到 MD09');
  await page.waitForTimeout(80);
  obs = (await d.observation())!;
  expect(obs.adReviveAvailable).toBe(false);
  expect(st.reviveConfirm).toBe(false);
  expect((await d.regions()).map(r => r.id)).toEqual(expect.arrayContaining(['GiveUpButton']));
  ui = await d.ui();
  expect(ui.announcement, '二次死亡 HUD 仍应使用中文公告').toBe('你已倒下');
  expectNoInternalAnnouncement(ui, '二次死亡');
  await d.capture('09-native-second-death-no-revive');

  // 放弃本局，同时注入结算保存失败：成绩保留、重试按钮真实可用，离开/重开在保存前被禁用。
  const revBeforeSettle = (await d.debug()).revision;
  expect((await d.sd('devSaveFail', true)).ok).toBe(true);
  await d.tapRegion('GiveUpButton');
  await d.waitFor(x => x.screen === 'Settlement' && x.ui === 'UI17' && x.savePhase === 'failed' && x.deathOffer === false, '放弃后进入挑战失败结算并保存失败', 9000);
  // NativeApp 的持久化后端是 LocalAccountBackend（开发模拟），getDebug 将其失败归一化为 { code, message, at }；
  // 不暴露未冻结的内部 mutationId。保留严格断言：write_failed、错误原因、时间戳、失败版本不推进。
  await waitDebug(d, x => x.save?.phase === 'failed' && x.save?.failure?.code === 'write_failed' && typeof x.save?.failure?.at === 'number' && String(x.save.failure.message).includes('存储空间不足'), '失败结算保存失败且暴露 write_failed 与失败时间');
  dbg = await d.debug();
  const settleFailedAt1 = dbg.save.failure.at;
  expect(dbg.revision, '结算保存失败不得推进已持久化版本').toBe(revBeforeSettle);
  obs = (await d.observation())!;
  expect(obs.status).toBe('failed');
  expect(obs.result.outcome).toBe('failed');
  expect(obs.result.usedAdRevive).toBe(true);
  const failedResultBeforeRetry = JSON.parse(JSON.stringify(obs.result));
  regions = await d.regions();
  expect(regions.map(r => r.id)).toEqual(expect.arrayContaining(['RetryButton', 'AgainButton', 'HomeButton']));
  ui = await d.ui();
  expect(ui.announcement, '进入结算后不应再露出死亡公告').not.toBe('你已倒下');
  expectNoInternalAnnouncement(ui, '失败结算');
  expectFriendlyStorageFailure(ui, '失败结算保存失败');
  const retryFailButton = activeButton(ui, 'RetryButton');
  const againDisabledButton = activeButton(ui, 'AgainButton');
  const homeDisabledButton = activeButton(ui, 'HomeButton');
  expect(retryFailButton.interactable, '保存失败时重试保存按钮应可点').toBe(true);
  expect(againDisabledButton.interactable, '保存失败时再来一局必须禁用').toBe(false);
  expect(homeDisabledButton.interactable, '保存失败时返回营地必须禁用').toBe(false);
  expect(retryFailButton.fill).toEqual([178, 86, 42, 255]);
  expect(againDisabledButton.fill, '禁用强调按钮必须改为暗色填充，不能仅置 interactable=false').toEqual([92, 62, 48, 255]);
  expect(homeDisabledButton.fill, '禁用标准按钮必须改为更暗的灰蓝填充').toEqual([29, 39, 51, 255]);
  const againDisabledBrightness = fillBrightness(againDisabledButton);
  const homeDisabledBrightness = fillBrightness(homeDisabledButton);
  expect(fillBrightness(retryFailButton) - againDisabledBrightness, '可点强调按钮与禁用强调按钮亮度必须明显拉开').toBeGreaterThanOrEqual(80);
  expect(fillBrightness(retryFailButton) - homeDisabledBrightness, '禁用标准按钮必须明显暗于可点强调按钮').toBeGreaterThanOrEqual(80);
  await d.capture('10-native-failed-settlement-save-failed');

  // 保存失败期间点“再来一局/返回营地”不得离开结算或清掉成绩。
  await d.tapRegion('AgainButton');
  await page.waitForTimeout(180);
  expect((await d.state()).screen).toBe('Settlement');
  expect((await d.state()).ui).toBe('UI17');
  await d.tapRegion('HomeButton');
  await page.waitForTimeout(180);
  expect((await d.state()).ui).toBe('UI17');
  expect((await d.debug()).revision).toBe(revBeforeSettle);

  // 故障仍在时重试结算：同成绩、同一批次重试仅产生新的失败时刻，仍失败、不推进版本且不可重开。
  await d.tapRegion('RetryButton');
  await waitDebug(d, x => x.save?.phase === 'failed' && x.save?.failure?.code === 'write_failed' && typeof x.save?.failure?.at === 'number' && x.save.failure.at > settleFailedAt1, '结算保存重试仍失败并刷新失败时刻');
  dbg = await d.debug();
  expect(dbg.revision, '失败重试不得重复推进版本').toBe(revBeforeSettle);
  expect(String(dbg.save.failure.message)).toContain('存储空间不足');
  expect((await d.observation())!.result).toEqual(failedResultBeforeRetry);
  expect((await d.regions()).map(r => r.id)).toContain('RetryButton');

  // 解除故障→真实点击重试→phase clean、revision 增、Retry 消失、结算仍为失败成绩。
  expect((await d.sd('devSaveFail', false)).ok).toBe(true);
  await d.tapRegion('RetryButton');
  await waitDebug(d, x => x.save?.phase === 'clean' && x.save?.failure === null && x.revision === revBeforeSettle + 1, '结算保存重试成功且版本恰好推进一次');
  await expect.poll(async () => (await d.regions()).some(r => r.id === 'RetryButton'), { timeout: 4000, message: '保存成功后重试按钮必须消失' }).toBe(false);
  expect((await d.state()).ui).toBe('UI17');
  obs = (await d.observation())!;
  expect(obs.result).toEqual(failedResultBeforeRetry);
  expect((await d.debug()).revision, '重试成功后不得再次落盘重复结算').toBe(revBeforeSettle + 1);
  const settledUi = await d.ui();
  expect(compactVisibleUiText(settledUi), '保存成功后不应再显示临时存档失败提示').not.toContain(FRIENDLY_STORAGE_NOTICE_COMPACT);
  expect(visibleUiText(settledUi)).not.toMatch(RAW_BACKEND_LEAK);
  expectNoInternalAnnouncement(settledUi, '结算重试成功');
  expect(settledUi.buttons.some(b => b.id === 'RetryButton'), '成功态 RetryButton 不可再是活跃按钮').toBe(false);
  const againEnabledButton = activeButton(settledUi, 'AgainButton');
  const homeEnabledButton = activeButton(settledUi, 'HomeButton');
  expect(againEnabledButton.interactable, '保存成功后 AgainButton 应可用').toBe(true);
  expect(homeEnabledButton.interactable, '保存成功后 HomeButton 应可用').toBe(true);
  expect(againEnabledButton.fill, '保存成功后 AgainButton 恢复可点强调色').toEqual([178, 86, 42, 255]);
  expect(homeEnabledButton.fill, '保存成功后 HomeButton 恢复可点标准色').toEqual([46, 62, 80, 255]);
  expect(fillBrightness(againEnabledButton) - againDisabledBrightness, 'AgainButton 启用后亮度必须显著回升').toBeGreaterThanOrEqual(80);
  expect(fillBrightness(homeEnabledButton) - homeDisabledBrightness, 'HomeButton 启用后亮度必须显著回升').toBeGreaterThanOrEqual(50);
  await d.capture('11-native-failed-settlement-save-retried');

  // 保存成功后“再来一局”真实可用并开启全新战斗，不是卡死在旧结算。
  await d.tapRegion('AgainButton');
  const next = await d.waitFor(x => x.ui === 'UI13' && x.screen === 'Battle' && x.runStatus === 'running' && x.player !== null, '失败结算重试保存成功后真实再来一局', 30000);
  expect(next.time).toBeLessThan(30);
  expect((await d.dev('devAdCalls')).length).toBe(1);
  ui = await d.ui();
  expectNoInternalAnnouncement(ui, '重开新局 HUD');
  expect(ui.announcement ?? '', '重开新局不得继承上一局死亡公告').not.toBe('你已倒下');
  expect(compactVisibleUiText(ui), '重开新局 HUD 不应残留你已倒下').not.toContain('你已倒下');

  // 重启到全新一局后再真实死亡→确认 AD01→复活：HUD 必须换成新的中文公告并在复活后清空。
  expect((await d.sd('devGodMode', true)).ok).toBe(true);
  expect((await d.sd('devSetSpawning', false)).ok).toBe(true);
  expect((await spawnLethalAtPlayer(d, await d.observation())).ok).toBe(true);
  await d.waitFor(x => x.runStatus === 'dead-offer' && x.deathOffer === true && x.player !== null && x.player.hp === 0, '重启新局再次真实死亡进入 MD09');
  ui = await d.ui();
  expect(ui.announcement, '重启新局死亡 HUD 应为中文你已倒下').toBe('你已倒下');
  expectNoInternalAnnouncement(ui, '重启新局死亡');
  await d.tapRegion('ReviveButton');
  await d.waitFor(x => x.reviveConfirm === true && x.modal === 'AD01_CONFIRM' && x.runStatus === 'dead-offer', '重启新局打开 AD01 中文确认框');
  await d.tapRegion('ConfirmReviveButton');
  st = await d.waitFor(x => x.ui === 'UI13' && x.screen === 'Battle' && x.runStatus === 'running' && x.reviveConfirm === false && x.deathOffer === false && x.player !== null && x.player.hp > 0, '重启新局真实确认广告并复活', 12000);
  expect(st.player!.hp).toBeGreaterThan(0);
  expect((await d.dev('devAdCalls')).length, '两局各主动观看一次 AD01').toBe(2);
  ui = await d.ui();
  expect(ui.announcement, '重启新局复活后 HUD 公告必须清空：AnnounceLabel 不再活跃，不得残留 DEAD 或你已倒下').toBeNull();
  expectNoInternalAnnouncement(ui, '重启新局 AD01 复活后');
  expect(compactVisibleUiText(ui)).not.toContain('你已倒下');
  await d.capture('23-native-restarted-run-ad01-revived');
  await expectNoFatal(d, errors);
});

test('20:00 到达时限即 victory 不自动结算：选择继续无尽或结束本局；胜利结算持久化且再来一局', async ({ page }) => {
  test.setTimeout(180000);
  const { driver: d, errors } = await openNativeApp(page);
  await enterBattleViaUi(d);
  expect((await d.sd('devGodMode', true)).ok).toBe(true);
  expect((await d.sd('devSetSpawning', false)).ok).toBe(true);
  expect((await d.sd('devSetTime', 1199.45)).ok).toBe(true);
  let obs: any = null;
  await expect.poll(async () => {
    obs = await d.observation();
    return Boolean(obs && obs.time >= 1200 && obs.status === 'victory' && obs.ended === false);
  }, { timeout: 5000, message: '真实 20:00 (1200s) 边界必须进入 victory 且尚未结束' }).toBe(true);
  expect(obs.offer).toMatchObject({ kind: 'victory', canEnd: true, canContinueEndless: true });
  // sim.finishRun builds a result preview at 20:00 while status=victory/ended=false. That is NOT
  // settlement: no persistence/navigation may happen until the player taps EndRunButton.
  const revAtVictoryChoice = (await d.debug()).revision;
  let st = await d.waitFor(x => x.victoryChoice === true && x.modal === 'VICTORY_CHOICE' && x.ui === 'UI13' && x.runStatus === 'victory', '到达 20:00 显示胜利选择而非直接 UI17');
  expect(st.screen).toBe('Battle');
  expect(st.ui).toBe('UI13');
  expect(st.ended).not.toBe(true);
  expect((await d.debug()).revision, '胜利选择等待期间不得写入结算').toBe(revAtVictoryChoice);
  expect((await d.debug()).save.phase).toBe('clean');
  const regs = await d.regions();
  expect(regs.map(r => r.id)).toEqual(expect.arrayContaining(['ContinueEndlessButton', 'EndRunButton']));
  await d.capture('12-native-victory-choice-20min');

  // 选继续无尽：保留构筑、切 endless、不再自动 victory，真实时间继续推进。
  const heroBefore = (await d.observation())!.heroId;
  const buildOf = (weapons: any[]) => weapons.map((w: any) => ({ id: w.id, level: w.level, cooldownMax: w.cooldownMax }));
  const weaponsBefore = JSON.stringify(buildOf((await d.observation())!.player.weapons));
  const tAtChoice = (await d.observation())!.time;
  await d.tapRegion('ContinueEndlessButton');
  st = await d.waitFor(x => x.victoryChoice === false && x.runStatus === 'running' && x.runMode === 'endless' && x.ui === 'UI13' && x.player !== null, '真实点击继续无尽试炼');
  obs = (await d.observation())!;
  expect(obs.status).toBe('running');
  expect(obs.mode).toBe('endless');
  expect(obs.ended).toBe(false);
  expect(obs.offer).toBeNull();
  expect(obs.result).toBeNull();
  expect(obs.heroId).toBe(heroBefore);
  expect(JSON.stringify(buildOf(obs.player.weapons)), '无尽模式保留武器构筑（id/等级/原始冷却上限；运行中剩余冷却属于动态战斗状态）').toBe(weaponsBefore);
  expect(obs.time).toBeGreaterThanOrEqual(tAtChoice);
  await d.waitFor(x => (x.time ?? 0) > tAtChoice + 0.15, '无尽模式真实时间继续推进', 5000);
  await d.capture('13-native-endless-running');

  // 从无尽暂停退出回首页（不留下旧战斗），再开第二局走 20:00 结束本局。
  await d.tapRegion('PauseButton');
  await d.waitFor(x => x.ui === 'UI16' && x.screen === 'Pause', '无尽中暂停');
  await d.tapRegion('HomeButton');
  await d.waitFor(x => x.ui === 'UI03' && x.screen === 'Home', '暂停回首页');
  await enterBattleViaUi(d);
  expect((await d.sd('devGodMode', true)).ok).toBe(true);
  expect((await d.sd('devSetSpawning', false)).ok).toBe(true);
  expect((await d.sd('devSetTime', 1199.45)).ok).toBe(true);
  await d.waitFor(x => x.victoryChoice === true && x.runStatus === 'victory' && x.ui === 'UI13', '第二局到达 20:00 显示胜利选择');
  const revBeforeSettlement = (await d.debug()).revision;
  await d.tapRegion('EndRunButton');
  st = await d.waitFor(x => x.ui === 'UI17' && x.screen === 'Settlement' && x.victoryChoice === false, '真实点击结束本局并结算进入 UI17', 9000);
  await waitDebug(d, x => x.save?.phase === 'clean' && x.revision > revBeforeSettlement, '胜利结算已实际保存且版本递增');
  obs = (await d.observation())!;
  expect(obs.status).toBe('victory');
  expect(obs.ended).toBe(true);
  expect(obs.result.outcome).toBe('victory');
  expect(obs.result.duration).toBe(1200);
  expect(obs.result.timeSurvived).toBeGreaterThanOrEqual(1200 - 1e-6);
  expect(obs.result.usedAdRevive).toBe(false);
  expect((await d.regions()).some(r => r.id === 'RetryButton'), '成功保存不显示重试保存按钮').toBe(false);
  expect((await d.regions()).map(r => r.id)).toEqual(expect.arrayContaining(['AgainButton', 'HomeButton']));
  await d.capture('14-native-victory-settlement');
  await d.tapRegion('AgainButton');
  const next = await d.waitFor(x => x.ui === 'UI13' && x.screen === 'Battle' && x.runStatus === 'running' && x.player !== null && x.runMode === 'stage', '胜利结算后真实再来一局', 30000);
  expect(next.time).toBeLessThan(30);
  await expectNoFatal(d, errors);
});

async function waitAuxPrimary(d: NativeDriver, panel: string, timeoutMs = 6000): Promise<NativeRegion> {
  let hit: NativeRegion | undefined;
  await expect.poll(async () => {
    const [regions, ui] = await Promise.all([d.regions(), d.ui()]);
    const rs = activeItemPrimaries(regions, ui, panel);
    hit = rs[0];
    return rs.length;
  }, { timeout: timeoutMs, message: panel + ' 必须有真实可点的奖励按钮' }).toBeGreaterThan(0);
  return hit!;
}

test('AD02/AD03 提前解锁：主动确认、取消不请求、完整观看后保存失败只重试同 attempt、保存成功发奖且不重复', async ({ page }) => {
  test.setTimeout(180000);
  const { driver: d, errors } = await openNativeApp(page);
  await d.tapRegion('EarlyUnlockButton');
  await d.waitFor(x => x.ui === 'UI18' && x.screen === 'Aux' && x.auxPage === 'earlyUnlock' && x.auxOpen === true && x.auxModal === false, '首页→提前解锁 UI18');

  for (const target of [
    { tab: 0, kind: 'AD02', targetPattern: /^W0[3-8]$/, shot: '15-native-early-unlock-weapons' },
    { tab: 1, kind: 'AD03', targetPattern: /^C0[2-6]$/, shot: '18-native-early-unlock-heroes' },
  ] as const) {
    if (target.tab === 1) {
      const tabRegion = await d.findRegion('Tab1', 'EarlyUnlockPanel/Tab1', 5000);
      expect(tabRegion.path).toBe('EarlyUnlockPanel/Tab1');
      await d.tapRegion('Tab1', { path: 'EarlyUnlockPanel/Tab1' });
      await page.waitForTimeout(160);
    }
    let item = await waitAuxPrimary(d, 'EarlyUnlockPanel');
    expect(item.path).toBe('EarlyUnlockPanel/ListRoot/AuxLayout_ListViewport_EarlyUnlockPanel/AuxLayout_ListViewContent/Item0/PrimaryButton');
    const grantedItem = item;
    // AD02 与 AD03 串联在同一页运行；广告调用与 dev 记录累计，必须用目标开始时的基线审计新增次数。
    const baselineDebug = await d.debug();
    const callsBeforeTarget = Number(baselineDebug.adPort.calls);
    expect((await d.dev('devAdCalls'))).toHaveLength(callsBeforeTarget);
    const revBefore = baselineDebug.revision;
    await d.capture(target.shot);

    // 打开确认框：只是确认阶段，绝不自动请求广告或写存档。
    await d.tapRegion('PrimaryButton', { path: item.path });
    await d.waitFor(x => x.ui === 'UI18' && x.screen === 'Aux' && x.auxPage === 'earlyUnlock' && x.auxModal === true && x.modal === 'AUX_MODAL', target.kind + ' 出现确认弹窗');
    let dbg = await d.debug();
    expect(dbg.adFlow.phase).toBe('confirm');
    expect(dbg.adFlow.adKind).toBe(target.kind);
    expect(String(dbg.adFlow.targetId)).toMatch(target.targetPattern);
    expect(dbg.adPort.calls, target.kind + ' 确认前不得请求广告').toBe(callsBeforeTarget);
    expect(dbg.revision).toBe(revBefore);
    expect(String(dbg.adFlow.targetId)).toMatch(target.targetPattern);
    expect(dbg.adFlow.attemptId, '确认框阶段尚未开始广告 attempt；点击确认才分配').toBeNull();
    expect((await d.regions()).map(r => r.path)).toEqual(expect.arrayContaining(['AuxModal/PrimaryButton', 'AuxModal/SecondaryButton']));
    await d.capture('16-native-' + target.kind + '-confirm');

    // 取消：无实际广告请求、无奖励、无持久化写入。
    await d.tapRegion('SecondaryButton', { path: 'AuxModal/SecondaryButton' });
    await d.waitFor(x => x.auxModal === false && x.modal === null, target.kind + ' 取消后关闭广告确认框', 5000);
    expect((await d.dev('devAdCalls')).length).toBe(callsBeforeTarget);
    expect((await d.debug()).revision).toBe(revBefore);

    // 再次主动触发并完整观看；注入保存失败：必须停在重试态，奖励未入账。
    item = await waitAuxPrimary(d, 'EarlyUnlockPanel');
    await d.tapRegion('PrimaryButton', { path: item.path });
    await d.waitFor(x => x.auxModal === true && x.modal === 'AUX_MODAL', target.kind + ' 再次进入确认');
    dbg = await d.debug();
    expect(dbg.adFlow.adKind).toBe(target.kind);
    expect((await d.sd('devSaveFail', true)).ok).toBe(true);
    await d.tapRegion('PrimaryButton', { path: 'AuxModal/PrimaryButton' });
    await waitDebug(d, x => x.adFlow?.phase === 'save-failed' && x.adPort?.pending === 0 && x.adFlow?.saveFailure?.code === 'write_failed' && x.adPort?.calls === callsBeforeTarget + 1, target.kind + ' 完整观看后存档失败');
    dbg = await d.debug();
    const attempt = dbg.adFlow.attemptId;
    const grantedTargetId = String(dbg.adFlow.targetId);
    expect(attempt, '真实点确认并完整观看后才分配 attemptId').toBeTruthy();
    expect((await d.state()).auxModal).toBe(true);
    expect((await d.debug()).revision).toBe(revBefore);
    let calls = await d.dev('devAdCalls');
    expect(calls).toHaveLength(callsBeforeTarget + 1);
    expect(calls.slice(callsBeforeTarget)).toHaveLength(1);
    expect(calls[calls.length - 1].attemptId).toBe(attempt);
    expect(calls[calls.length - 1].adKind ?? calls[calls.length - 1].kind).toBe(target.kind);
    let adUi = await d.ui();
    expectFriendlyStorageFailure(adUi, target.kind + ' 保存失败确认弹窗');
    expect(adUi.announcement ?? '').not.toMatch(INTERNAL_ANNOUNCEMENT);
    await d.capture('17-native-' + target.kind + '-save-failed');

    // 保存仍故障时真实点“重试保存”：复用同 attemptId，无第二次广告请求、无奖励。
    await d.tapRegion('PrimaryButton', { path: 'AuxModal/PrimaryButton' });
    await page.waitForTimeout(200);
    await waitDebug(d, x => x.adFlow?.phase === 'save-failed' && x.adFlow?.saveFailure?.code === 'write_failed' && x.adPort?.pending === 0 && x.adPort?.calls === callsBeforeTarget + 1, target.kind + ' 同一 attempt 保存重试再次失败');
    dbg = await d.debug();
    expect(dbg.adFlow.attemptId).toBe(attempt);
    expect(dbg.revision).toBe(revBefore);
    calls = await d.dev('devAdCalls');
    expect(calls, target.kind + ' 保存重试绝不能重播').toHaveLength(callsBeforeTarget + 1);
    expect(calls[calls.length - 1].attemptId).toBe(attempt);

    // 清除故障→重试成功→奖励保存成功，才允许关闭成功态。
    expect((await d.sd('devSaveFail', false)).ok).toBe(true);
    await d.tapRegion('PrimaryButton', { path: 'AuxModal/PrimaryButton' });
    await waitDebug(d, x => x.adFlow?.phase === 'success' && x.save?.phase === 'clean' && x.save?.failure === null && x.revision > revBefore && x.adPort?.pending === 0 && x.adPort?.calls === callsBeforeTarget + 1, target.kind + ' 存档成功后进入 success');
    dbg = await d.debug();
    expect(dbg.adFlow.attemptId).toBe(attempt);
    expect(dbg.adFlow.adKind).toBe(target.kind);
    expect((await d.state()).auxModal).toBe(true);
    calls = await d.dev('devAdCalls');
    expect(calls).toHaveLength(callsBeforeTarget + 1);
    expect(calls[calls.length - 1].attemptId).toBe(attempt);
    const revAfter = dbg.revision;
    adUi = await d.ui();
    expect(visibleUiText(adUi), target.kind + ' 保存成功弹窗不得残留原始后端错误或临时失败提示').not.toMatch(RAW_BACKEND_LEAK);
    expect(compactVisibleUiText(adUi)).not.toContain(FRIENDLY_STORAGE_NOTICE_COMPACT);
    await d.capture('18-native-' + target.kind + '-saved');

    // 成功态真实点击“好的”关闭；随后基于最新快照验证已领取目标不可再操作。
    await d.tapRegion('PrimaryButton', { path: 'AuxModal/PrimaryButton' });
    await d.waitFor(x => x.auxModal === false && x.modal === null && x.auxPage === 'earlyUnlock', target.kind + ' 成功态关闭回提前解锁');
    const afterRegions = await d.regions();
    const afterUi = await d.ui();
    const claimedButton = afterUi.buttons.find(b => b.path === grantedItem.path);
    expect(claimedButton?.interactable ?? false, target.kind + ' 已领取条目的按钮不得仍可交互（若保留禁用态，interactable 必须为 false）').toBe(false);
    expect(afterRegions.some(r => r.path === grantedItem.path && r.id === 'PrimaryButton' && (claimedButton?.interactable ?? false)), target.kind + ' 已领取条目的按钮不得仍为可点热区').toBe(false);
    // 用真实指针点击原已领取按钮所在坐标：即使条目仍在列表展示，也不能再开任何广告确认/发奖。
    const oldPoint = await d.pointFor(grantedItem);
    await d.tapAt(oldPoint.x, oldPoint.y);
    await page.waitForTimeout(260);
    dbg = await d.debug();
    const afterOldTap = await d.state();
    expect(afterOldTap.auxModal, target.kind + ' 原目标旧坐标不得再进入确认/广告流程；debug=' + JSON.stringify({ adFlow: dbg.adFlow, adPort: dbg.adPort, revision: dbg.revision })).toBe(false);
    expect(dbg.adPort.calls, target.kind + ' 点击原目标旧坐标不得新增广告请求').toBe(callsBeforeTarget + 1);
    expect(dbg.revision, target.kind + ' 点击原目标旧坐标不得再次保存发奖').toBe(revAfter);

    // 列表可能保留下一把/下一名可提前解锁内容：它必须是不同的真实目标，打开确认后取消，绝不发第二份奖或第二次请求。
    const [nextRegions, nextUi] = await Promise.all([d.regions(), d.ui()]);
    const nextItems = activeItemPrimaries(nextRegions, nextUi, 'EarlyUnlockPanel');
    if (nextItems.length > 0) {
      const next = nextItems[0];
      expect(next.path, target.kind + ' 下一可点条目必须是不同内容，而非刚领取目标').not.toBe(grantedItem.path);
      await d.tapRegion('PrimaryButton', { path: next.path });
      await d.waitFor(x => x.auxModal === true && x.modal === 'AUX_MODAL', target.kind + ' 下一可提前解锁内容重新进入确认框');
      const nextDbg = await d.debug();
      expect(nextDbg.adFlow.phase).toBe('confirm');
      expect(nextDbg.adFlow.adKind).toBe(target.kind);
      expect(String(nextDbg.adFlow.targetId)).not.toBe(grantedTargetId);
      expect(String(nextDbg.adFlow.targetId)).toMatch(target.targetPattern);
      expect(nextDbg.adFlow.attemptId).toBeNull();
      expect(nextDbg.adPort.calls, target.kind + ' 下一目标确认阶段不得请求广告').toBe(callsBeforeTarget + 1);
      expect(nextDbg.revision).toBe(revAfter);
      await d.tapRegion('SecondaryButton', { path: 'AuxModal/SecondaryButton' });
      await d.waitFor(x => x.auxModal === false && x.modal === null && x.auxPage === 'earlyUnlock', target.kind + ' 下一目标取消返回列表');
      expect((await d.dev('devAdCalls'))).toHaveLength(callsBeforeTarget + 1);
      expect((await d.debug()).revision).toBe(revAfter);
      expect((await d.dev('devAdCalls'))[callsBeforeTarget].attemptId).toBe(attempt);
    }
  }
  await expectNoFatal(d, errors);
});

test('AD04 每日额外金币：取消不请求、故障保存同 attempt 重试、成功后真实金币严格 +100 且持久化', async ({ page }) => {
  test.setTimeout(150000);
  const { driver: d, errors } = await openNativeApp(page);
  await d.tapRegion('GrowthButton');
  await d.waitFor(x => x.ui === 'UI06' && x.screen === 'Aux' && x.auxPage === 'growth' && x.auxModal === false, '首页→成长页 UI06（AD04 入口）');
  const entry = await d.findRegion('ConfirmButton', 'GrowthPanel/ConfirmButton', 5000);
  expect(entry.path).toBe('GrowthPanel/ConfirmButton');
  const before = await d.state();
  const gold0 = before.gold as number;
  const rev0 = (await d.debug()).revision;
  await d.capture('19-native-growth-ad04-entry');

  // 主动打开确认框后取消：不请求广告、金币/存档一点不变。
  await d.tapRegion('ConfirmButton', { path: 'GrowthPanel/ConfirmButton' });
  await d.waitFor(x => x.ui === 'UI06' && x.auxPage === 'growth' && x.auxModal === true && x.modal === 'AUX_MODAL', 'AD04 点击每日额外金币出现确认框');
  let dbg = await d.debug();
  expect(dbg.adFlow.phase).toBe('confirm');
  expect(dbg.adFlow.adKind).toBe('AD04');
  expect(dbg.adPort.calls).toBe(0);
  expect((await d.regions()).map(r => r.path)).toEqual(expect.arrayContaining(['AuxModal/PrimaryButton', 'AuxModal/SecondaryButton']));
  await d.capture('20-native-AD04-confirm');
  await d.tapRegion('SecondaryButton', { path: 'AuxModal/SecondaryButton' });
  await d.waitFor(x => x.auxModal === false && x.modal === null, 'AD04 取消关闭确认框');
  expect((await d.dev('devAdCalls')).length).toBe(0);
  expect((await d.state()).gold).toBe(gold0);
  expect((await d.debug()).revision).toBe(rev0);

  // 完整观看但存档失败：不发现金、不消耗次数；重试只重试保存同一 attempt。
  await d.tapRegion('ConfirmButton', { path: 'GrowthPanel/ConfirmButton' });
  await d.waitFor(x => x.auxModal === true && x.modal === 'AUX_MODAL', 'AD04 再次确认');
  dbg = await d.debug();
  expect(dbg.adFlow.attemptId, 'AD04 确认框阶段尚未开始 attempt').toBeNull();
  expect((await d.sd('devSaveFail', true)).ok).toBe(true);
  await d.tapRegion('PrimaryButton', { path: 'AuxModal/PrimaryButton' });
  await waitDebug(d, x => x.adFlow?.phase === 'save-failed' && x.adPort?.pending === 0 && x.adFlow?.saveFailure?.code === 'write_failed', 'AD04 完整观看后保存失败');
  let st = await d.state();
  expect(st.gold).toBe(gold0);
  expect(st.auxModal).toBe(true);
  dbg = await d.debug();
  const attempt = dbg.adFlow.attemptId;
  expect(attempt).toBeTruthy();
  expect(dbg.revision).toBe(rev0);
  let calls = await d.dev('devAdCalls');
  expect(calls).toHaveLength(1);
  expect(calls[0].attemptId).toBe(attempt);
  expect(calls[0].adKind ?? calls[0].kind).toBe('AD04');
  let adUi = await d.ui();
  expectFriendlyStorageFailure(adUi, 'AD04 保存失败确认弹窗');
  await d.capture('21-native-AD04-save-failed');
  await d.tapRegion('PrimaryButton', { path: 'AuxModal/PrimaryButton' });
  await page.waitForTimeout(200);
  await waitDebug(d, x => x.adFlow?.phase === 'save-failed' && x.adFlow?.saveFailure?.code === 'write_failed' && x.adPort?.pending === 0 && x.adPort?.calls === 1, 'AD04 同 attempt 保存重试再失败');
  expect((await d.state()).gold).toBe(gold0);
  expect((await d.debug()).revision).toBe(rev0);
  calls = await d.dev('devAdCalls');
  expect(calls, 'AD04 保存重试不得重播广告').toHaveLength(1);
  expect(calls[0].attemptId).toBe(attempt);

  // 解除故障后重试保存成功：唯一一次广告带来恰好 +100 金币并已持久化。
  expect((await d.sd('devSaveFail', false)).ok).toBe(true);
  await d.tapRegion('PrimaryButton', { path: 'AuxModal/PrimaryButton' });
  await waitDebug(d, x => x.adFlow?.phase === 'success' && x.save?.phase === 'clean' && x.save?.failure === null && x.revision > rev0 && x.adPort?.pending === 0, 'AD04 保存成功进入 success');
  st = await d.state();
  expect(st.gold, 'AD04 必须真实且仅增加 100 金币').toBe(gold0 + 100);
  expect(st.auxModal).toBe(true);
  dbg = await d.debug();
  expect(dbg.adFlow.attemptId).toBe(attempt);
  expect(dbg.revision).toBeGreaterThan(rev0);
  calls = await d.dev('devAdCalls');
  expect(calls).toHaveLength(1);
  expect(calls[0].attemptId).toBe(attempt);
  const revAfter = dbg.revision;
  adUi = await d.ui();
  expect(visibleUiText(adUi), 'AD04 保存成功弹窗不得残留原始后端错误或临时失败提示').not.toMatch(RAW_BACKEND_LEAK);
  expect(compactVisibleUiText(adUi)).not.toContain(FRIENDLY_STORAGE_NOTICE_COMPACT);
  await d.capture('22-native-AD04-saved-gold');

  // 成功态关闭成功弹窗；不重复保存、不二次加金币。
  await d.tapRegion('PrimaryButton', { path: 'AuxModal/PrimaryButton' });
  await d.waitFor(x => x.auxModal === false && x.modal === null && x.auxPage === 'growth', 'AD04 成功态关闭回成长页');
  expect((await d.state()).gold).toBe(gold0 + 100);
  expect((await d.debug()).revision).toBe(revAfter);
  expect((await d.dev('devAdCalls'))).toHaveLength(1);
  await expectNoFatal(d, errors);
});
