/**
 * FULL S01 natural real-time acceptance for the v0.17 native Cocos build.
 *
 * Opt-in and intentionally expensive: it plays the natural 20:00 S01 duration with no acceleration,
 * skip, resource injection, or early force-kill. Enable with FULL_PLAYTHROUGH=1.
 * Only real mouse (default) or CDP touch (PLAYTHROUGH_TRANSPORT=touch) input drives the real UI
 * hit regions. A pre-boot guard exposes ONLY getState/getHitRegions/getDebug/getObservation and
 * records/denies every dev-prefixed/startSolo call. Natural death is given up honestly (no ad revive) and
 * fails the natural-victory gate; it is never reported as a clear.
 *
 * Reports go to QA_NATIVE_OUT_DIR or tooling/reports/native-final/full-s01-* (events.jsonl,
 * summary.json, screenshots/*.png). The first run is smokeable without weakening the real run by
 * setting FULL_PLAYTHROUGH_MAX_WALL_MS for a short diagnostic only.
 */
import { test, expect, type Page } from '@playwright/test';
import path from 'node:path';
import { NativeDriver, type NativeRegion, type NativeState, openNativeApp } from './native';
import { RunReporter, makeRunId, PACKAGE_ROOT } from '../autoplay/reporter';
import { chooseAim, chooseBattleMove, hpRatioOf, quantizeDir8, rankCards, type MoveMode } from '../autoplay/policy';

const FULL = process.env.FULL_PLAYTHROUGH === '1';
const TRANSPORT: 'mouse' | 'touch' = process.env.PLAYTHROUGH_TRANSPORT === 'touch' ? 'touch' : 'mouse';
const DEFAULT_MAX_WALL_MS = 1_350_000;

class RealJoystick {
  private down = false;
  private key = '';
  private cdp: any = null;
  constructor(private readonly page: Page, private readonly transport: 'mouse' | 'touch', private readonly cx: number, private readonly cy: number, private readonly mag: number) {}
  private async client(): Promise<any> {
    if (!this.cdp) this.cdp = await this.page.context().newCDPSession(this.page);
    return this.cdp;
  }
  private tp(x: number, y: number): Record<string, number> { return { x, y, id: 1, radiusX: 6, radiusY: 6, force: 1 }; }
  async steer(dir: { x: number; y: number }): Promise<void> {
    const len = Math.hypot(dir.x, dir.y) || 1;
    const ux = dir.x / len, uy = dir.y / len;
    const key = Math.round(ux * 100) + ',' + Math.round(uy * 100);
    const tx = this.cx + ux * this.mag, ty = this.cy - uy * this.mag;
    if (this.transport === 'touch') {
      const cdp = await this.client();
      if (!this.down) {
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [this.tp(this.cx, this.cy)] });
        this.down = true; this.key = '';
        await this.page.waitForTimeout(22);
      }
      if (key !== this.key) {
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [this.tp(tx, ty)] });
        this.key = key;
      }
    } else {
      if (!this.down) {
        await this.page.mouse.move(this.cx, this.cy);
        await this.page.mouse.down();
        this.down = true; this.key = '';
        await this.page.waitForTimeout(22);
      }
      if (key !== this.key) {
        await this.page.mouse.move(tx, ty, { steps: 2 });
        this.key = key;
      }
    }
  }
  async release(): Promise<void> {
    if (!this.down) return;
    if (this.transport === 'touch') {
      const cdp = await this.client();
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    } else {
      await this.page.mouse.up();
    }
    this.down = false; this.key = '';
  }
}

async function waitDebug(d: NativeDriver, pred: (x: Record<string, any>) => boolean, label: string, timeoutMs = 6500): Promise<Record<string, any>> {
  const end = Date.now() + timeoutMs;
  let dbg = await d.debug();
  while (!pred(dbg)) {
    if (Date.now() >= end) throw new Error('等待失败 ' + label + '；debug=' + JSON.stringify(dbg));
    await d.page.waitForTimeout(50);
    dbg = await d.debug();
  }
  return dbg;
}

function quantile(sorted: number[], p: number): number {
  if (sorted.length === 0) return 0;
  return sorted[Math.min(sorted.length - 1, Math.max(0, Math.ceil(p * sorted.length) - 1))];
}

// Playwright's global retain-on-failure trace grows to >1 GB on a multi-minute real run and saving it
// during post-failure teardown can exceed the default timeout. This suite already records its own
// RunReporter logs/events/JSON/screenshots; tracing is diagnostic only, so disable it at file scope.
test.use({ trace: 'off' });

test.describe('S01 full natural 20-minute real-time playthrough (native Cocos heavy suite)', () => {
  test.use({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1, hasTouch: true, isMobile: true });
  test.skip(!FULL, 'Heavy natural 20-minute S01 suite: set FULL_PLAYTHROUGH=1 to run it.');

  test('S01/C01 real pointer navigation, natural live survival, training/upgrades, fixed CHEST02, natural 20:00 victory and persisted settlement', async ({ page }, testInfo) => {
    test.setTimeout(32 * 60 * 1000);
    const rawMax = Number(process.env.FULL_PLAYTHROUGH_MAX_WALL_MS || DEFAULT_MAX_WALL_MS);
    const maxWallMs = Number.isFinite(rawMax) && rawMax > 0 ? rawMax : DEFAULT_MAX_WALL_MS;
    const outRoot = process.env.QA_NATIVE_OUT_DIR || path.join(PACKAGE_ROOT, 'tooling', 'reports', 'native-final');
    const reporter = new RunReporter({ runId: makeRunId('full-s01'), rootDir: outRoot });
    await reporter.init();

    // Install the read-only guard before any page script runs. Production normally assigns the
    // hook once; any forbidden dev*/startSolo call is recorded and throws instead of mutating state.
    await page.addInitScript(() => {
      const w = window as any;
      const audit = { forbidAttempts: [] as string[], guarded: [] as string[], hookInstalls: 0 };
      w.__FULL_PLAYTHROUGH_GUARD__ = audit;
      const allowed = new Set(['getState', 'getHitRegions', 'getDebug', 'getObservation']);
      let current: any = null;
      function wrapHook(raw: any): any {
        audit.hookInstalls++;
        return new Proxy(raw, {
          get(target: any, prop: string | symbol, receiver: any): any {
            const v = Reflect.get(target, prop, receiver);
            if (typeof v === 'function' && typeof prop === 'string') {
              if (allowed.has(prop)) return v.bind(target);
              if (!audit.guarded.includes(prop)) audit.guarded.push(prop);
              return function guardedForbidden(): never {
                audit.forbidAttempts.push(prop);
                throw new Error('full playthrough read-only guard: ' + prop + ' is forbidden');
              };
            }
            return v;
          },
          set(target: any, prop: string | symbol): boolean {
            audit.forbidAttempts.push('set:' + String(prop));
            return true;
          },
        });
      }
      Object.defineProperty(w, '__TIME_SURVIVAL__', {
        configurable: true,
        enumerable: true,
        get() { return current; },
        set(v: any) { current = v && typeof v === 'object' ? wrapHook(v) : v; },
      });
    });

    const pageErrors: Array<{ message: string; atWallMs: number }> = [];
    const consoleErrors: Array<{ text: string; atWallMs: number }> = [];
    page.on('pageerror', e => { const row = { message: e.message, atWallMs: reporter.elapsedMs() }; pageErrors.push(row); void reporter.event('pageerror', row); });
    page.on('console', m => { if (m.type() === 'error') { const row = { text: m.text(), atWallMs: reporter.elapsedMs() }; consoleErrors.push(row); void reporter.event('console_error', row); } });

    await reporter.event('full_playthrough_config', {
      stageId: 'S01', heroId: 'C01', transport: TRANSPORT, route: '/',
      naturalRealTime: true, timeAcceleration: false, timeSkip: false, resourceInjection: false, godMode: false,
      maxWallMs, expectedNaturalDurationSeconds: 1200,
      note: 'One natural 1x live run using real UI input; only four read-only runtime hooks are reachable through a pre-boot Proxy guard.',
    });

    let runError: unknown = null;
    let summaryPath: string | null = null;
    let summaryBody: Record<string, unknown> | null = null;
    let guard: { forbidAttempts: string[]; guarded: string[]; hookInstalls: number } = { forbidAttempts: [], guarded: [], hookInstalls: 0 };
    const totalStart = Date.now();
    let totalWallMs = 0;
    let battleStartWall = 0;
    let battleWallMs = 0;
    let victoryChoiceWall = 0;
    let outcomeMode = 'incomplete';
    let finalState: Record<string, any> | null = null;
    let terminalObs: Record<string, any> | null = null;
    let replayStarted = false;
    let replayStartTime: number | null = null;
    let deathOfferSeen = false;
    let chest02Seen = false;
    let chest02SeenAt: Record<string, unknown> | null = null;
    let chest02Confirmed = false;
    let chestGuidesMax = 0;
    let chestGuideTicks = 0;
    let chestKindsSeen: string[] = [];
    let victoryChoiceRegions: string[] = [];
    let victorySettlementRegions: string[] = [];
    let upgradeOffers = 0;
    let upgradesChosen = 0;
    let trainingOffers = 0;
    let trainingPicks = 0;
    let chestOffersSeen = 0;
    let aimTicks = 0;
    let stallRotations = 0;
    let movementSamples = 0;
    let movementDistance = 0;
    let attackEvidence: string | null = null;
    let maxKills = 0;
    let minHpRatio = 1;
    let maxEnemiesSeen = 0;
    let eventsObserved = 0;
    let tickCount = 0;
    let telemetryCount = 0;
    const modeCounts: Record<string, number> = {};
    const eventTypeCounts: Record<string, number> = {};
    const pickedCards: Array<Record<string, unknown>> = [];
    const chestsConfirmed: Array<Record<string, unknown>> = [];
    const clockRatios: number[] = [];
    const clockAnomalies: Array<Record<string, unknown>> = [];
    let clockTotalGame = 0;
    let clockTotalWall = 0;
    const unexpectedStates: Array<Record<string, unknown>> = [];
    const timeline: Array<Record<string, unknown>> = [];
    let anchor: { x: number; y: number } | null = null;
    let lastPolicyDir: { x: number; y: number } | null = null;
    let prevSteer: { x: number; y: number } | null = null;
    let prevClock: { t: number; wall: number } | null = null;
    let prevPos: { x: number; y: number } | null = null;
    let lastProgressPos: { x: number; y: number } | null = null;
    let lastProgressAt = 0;
    let overrideDir: { x: number; y: number } | null = null;
    let overrideUntil = 0;
    let lastTelemetryAt = 0;
    let unknownSince = 0;
    let lastModeLogged = '';
    let lastModeLoggedAt = 0;

    try {
      const opened = await openNativeApp(page, { transport: TRANSPORT, reporter });
      const d = opened.driver;
      const errors = opened.errors;
      const geo = await d.geometry();
      const joy = new RealJoystick(page, TRANSPORT, geo.box.x + geo.box.width / 2, geo.box.y + geo.box.height / 2, Math.max(52, 100 * geo.scale));

      await d.capture('00_native_landing');
      const landing = await d.state();
      if (!landing.ready || landing.ui !== 'UI03' || landing.screen !== 'Home') throw new Error('首页未就绪: ' + JSON.stringify(landing));
      if (landing.appVersion !== '0.18.0-native') throw new Error('非原生最终构建: ' + String(landing.appVersion));

      // Real UI navigation: UI03 -> UI04 S01 -> UI05 C01 -> Confirm -> UI13.
      await d.tapRegion('StartButton');
      await d.waitFor(x => x.ui === 'UI04' && x.screen === 'Stage', '真实点击开始进入选关 UI04');
      await d.tapRegion('StageButton0');
      await d.waitFor(x => x.ui === 'UI05' && x.screen === 'Hero', '真实选 S01 进入选英雄 UI05');
      await d.tapRegion('HeroButton0');
      await d.capture('01_native_hero_selected');
      await d.tapRegion('ConfirmButton');
      let st = await d.waitFor(x => x.ui === 'UI13' && x.screen === 'Battle' && x.runStatus === 'running' && x.player !== null, '真实确认进入 S01/C01 战斗 UI13', 30000);
      const initialObs = await d.observation();
      if (!initialObs || initialObs.stageId !== 'S01' || initialObs.heroId !== 'C01' || initialObs.status !== 'running') throw new Error('开局观察不符: ' + JSON.stringify({ st, obs: initialObs && { stage: initialObs.stageId, hero: initialObs.heroId, status: initialObs.status } }));
      battleStartWall = Date.now();
      await d.capture('02_native_battle_started');

      let firstTelemetryCaptured = false;

      const settleVictory = async (): Promise<void> => {
        await d.capture('10_victory_choice_20min');
        victoryChoiceRegions = (await d.regions()).map(r => r.id);
        const beforeChoiceDbg = await d.debug();
        const revAtVictoryChoice = Number(beforeChoiceDbg.revision);
        if (beforeChoiceDbg.save?.phase !== 'clean') throw new Error('胜利选择前存档非 clean: ' + JSON.stringify(beforeChoiceDbg.save));
        await reporter.event('natural_victory_choice', { battleWallMs: Date.now() - battleStartWall, revision: revAtVictoryChoice, regions: victoryChoiceRegions });
        await d.tapRegion('EndRunButton');
        await d.waitFor(x => x.ui === 'UI17' && x.screen === 'Settlement' && x.victoryChoice === false, '真实点击结束本局进入 UI17', 10000);
        const dbg = await waitDebug(d, x => x.save?.phase === 'clean' && Number(x.revision) > revAtVictoryChoice, '自然胜利结算已保存且版本递增');
        finalState = { ...(await d.state()) };
        terminalObs = { ...(await d.observation())! };
        victorySettlementRegions = (await d.regions()).map(r => r.id);
        if (victorySettlementRegions.includes('RetryButton')) throw new Error('保存成功后不应显示 RetryButton');
        if (!victorySettlementRegions.includes('AgainButton') || !victorySettlementRegions.includes('HomeButton')) throw new Error('结算缺少 GoAgain/Home: ' + JSON.stringify(victorySettlementRegions));
        await d.capture('11_victory_settlement_ui17');
        await reporter.event('natural_victory_settled', { result: terminalObs.result, revision: dbg.revision, save: dbg.save, regions: victorySettlementRegions });
        await d.tapRegion('AgainButton');
        const next = await d.waitFor(x => x.ui === 'UI13' && x.screen === 'Battle' && x.runStatus === 'running' && x.player !== null && x.runMode === 'stage', '胜利结算后真实再来一局', 30000);
        replayStarted = true;
        replayStartTime = Number(next.time);
        await d.capture('12_same_build_replay_started');
        outcomeMode = 'completed-victory';
      };

      const handleUpgrade = async (): Promise<void> => {
        await d.waitFor(x => x.ui === 'UI14' && x.screen === 'Upgrade' && x.runStatus === 'upgrade' && x.cards === 3, '真实升级三选一 UI14');
        const obs: Record<string, any> = (await d.observation())!;
        if (obs.status !== 'upgrade' || !Array.isArray(obs.cards) || obs.cards.length !== 3) throw new Error('升级观察不完整: status=' + String(obs.status) + ' cards=' + JSON.stringify(obs.cards));
        upgradeOffers++;
        const offerKeys = obs.cards.map((c: any) => String(c.key));
        for (const c of obs.cards) if (c.kind === 'training') trainingOffers++;
        const name = 'upgrade_' + String(upgradeOffers).padStart(2, '0') + '_t' + Math.floor(Number(obs.time));
        await d.capture(name);
        const cardRegions = (await d.regions()).filter(r => r.id.startsWith('CardButton')).map(r => r.id).sort();
        for (const id of ['CardButton0', 'CardButton1', 'CardButton2']) if (!cardRegions.includes(id)) throw new Error('升级命中区缺少 ' + id + ': ' + JSON.stringify(cardRegions));
        const hpRatio = hpRatioOf(obs as any);
        const ranked = rankCards(obs.cards as any, { hpRatio, weaponCount: obs.player.weapons.length, passiveCount: obs.player.passives.length, weaponIds: obs.player.weapons.map((w: any) => String(w.id)) });
        // Training is a bounded but meaningful preference so the run naturally exercises generic
        // all-attribute growth; survival still prioritises emergency heal / new auto weapon / upgrades.
        const scored = ranked.map(r => ({ ...r, adjusted: Number(r.score) + (r.card.kind === 'training' ? 55 : 0) })).sort((a, b) => (b.adjusted - a.adjusted) || (a.index - b.index));
        const chosen = scored[0];
        const levelBefore = JSON.stringify({ w: obs.player.weapons, p: obs.player.passives, t: obs.player.training, hp: obs.player.hp, gold: obs.player.gold });
        await d.tapRegion('CardButton' + chosen.index);
        let afterObs: Record<string, any> | null = null;
        let changed = false;
        for (let i = 0; i < 35; i++) {
          await page.waitForTimeout(55);
          afterObs = (await d.observation()) as Record<string, any> | null;
          if (!afterObs) continue;
          if (afterObs.status !== 'upgrade' || JSON.stringify(afterObs.cards.map((c: any) => String(c.key))) !== JSON.stringify(offerKeys)) { changed = true; break; }
        }
        if (!changed || !afterObs) throw new Error('真实点击 CardButton' + chosen.index + ' 后升级状态未推进: ' + JSON.stringify({ chosen: chosen.card, after: afterObs && afterObs.cards }));
        let applied = false;
        const kind = String(chosen.card.kind);
        const itemId = String(chosen.card.itemId ?? '');
        if (kind === 'training') {
          const before = Number(obs.player.training[itemId] ?? 0), after = Number(afterObs.player.training[itemId] ?? 0);
          applied = after === before + 1;
        } else if (kind === 'weapon') {
          const before = obs.player.weapons.find((w: any) => w.id === itemId), after = afterObs.player.weapons.find((w: any) => w.id === itemId);
          applied = Boolean(after) && (!before || Number(after.level) > Number(before.level));
        } else if (kind === 'passive') {
          const before = obs.player.passives.find((p: any) => p.id === itemId), after = afterObs.player.passives.find((p: any) => p.id === itemId);
          applied = Boolean(after) && (!before || Number(after.level) > Number(before.level));
        } else {
          applied = JSON.stringify({ w: afterObs.player.weapons, p: afterObs.player.passives, t: afterObs.player.training, hp: afterObs.player.hp, gold: afterObs.player.gold }) !== levelBefore;
        }
        const record = {
          offer: upgradeOffers, time: Number(obs.time), index: chosen.index, key: chosen.card.key, kind, itemId,
          tag: chosen.card.tag, nextLevel: chosen.card.nextLevel, score: chosen.score, adjusted: chosen.adjusted, reason: chosen.reason,
          ranked: ranked.map(r => ({ index: r.index, kind: r.card.kind, itemId: r.card.itemId, score: r.score, reason: r.reason })),
          applied, afterStatus: afterObs.status,
        };
        pickedCards.push(record);
        await reporter.event('card_picked', record);
        if (!applied) throw new Error('选牌点击后构筑/资源未实际生效: ' + JSON.stringify(record));
        upgradesChosen++;
        if (kind === 'training') trainingPicks++;
      };

      const handleChest = async (): Promise<void> => {
        await d.waitFor(x => x.ui === 'UI15' && x.screen === 'Chest' && x.runStatus === 'chest', '真实接触进入宝箱 UI15');
        const obs: Record<string, any> = (await d.observation())!;
        const cr = obs.chestResult;
        if (!cr) throw new Error('宝箱 UI15 缺少 chestResult: ' + JSON.stringify({ status: obs.status, time: obs.time }));
        chestOffersSeen++;
        await d.capture('chest_' + String(chestOffersSeen).padStart(2, '0') + '_' + String(cr.kind) + '_t' + Math.floor(Number(obs.time)));
        await d.tapRegion('ConfirmButton');
        await d.waitFor(x => (x.ui === 'UI13' && x.runStatus === 'running') || x.runStatus === 'upgrade', '宝箱确认后恢复战斗或进入升级', 7000);
        const record = {
          time: Number(obs.time), kind: String(cr.kind), chestId: String(cr.chestId), tag: cr.tag ?? null,
          evolutions: Array.isArray(cr.evolutions) ? cr.evolutions : [], upgrades: Array.isArray(cr.upgrades) ? cr.upgrades : [],
          goldConversions: cr.goldConversions ?? null, extraText: cr.extraText ?? [],
        };
        chestsConfirmed.push(record);
        if (record.kind === 'CHEST02') chest02Confirmed = true;
        await reporter.event('chest_confirmed', record);
      };

      while (true) {
        if (Date.now() > battleStartWall + maxWallMs) throw new Error('自然局墙钟超时（未取得通关）: battleWallMs=' + (Date.now() - battleStartWall));
        const state: NativeState = await d.state();
        const obs: Record<string, any> | null = (await d.observation()) as Record<string, any> | null;
        if (!obs) throw new Error('观察缺失: state=' + JSON.stringify(state));
        tickCount++;
        if (state.error) throw new Error('运行 fatal error=' + String(state.error));
        if (obs.status === 'error') throw new Error('sim status error: ' + JSON.stringify(obs.events));

        if (state.ui === 'UI17' || obs.ended === true) {
          await joy.release().catch(() => undefined);
          prevClock = null;
          finalState = { ...state };
          terminalObs = { ...obs };
          outcomeMode = obs.status === 'victory' || obs.result?.outcome === 'victory' ? 'completed-victory' : 'failed';
          break;
        }

        if (state.victoryChoice === true || obs.status === 'victory') {
          await joy.release(); prevClock = null;
          victoryChoiceWall = Date.now();
          await settleVictory();
          break;
        }

        if (obs.status === 'dead-offer' || state.deathOffer) {
          await joy.release(); prevClock = null;
          deathOfferSeen = true;
          const offerName = 'death_offer_t' + Math.floor(Number(obs.time));
          await d.capture(offerName);
          await reporter.event('natural_death_offer', { time: obs.time, hp: obs.player?.hp, kills: obs.player?.kills, level: obs.player?.level, battleWallMs: Date.now() - battleStartWall, choice: 'GiveUpButton (no ad revive)' });
          await d.tapRegion('GiveUpButton');
          await d.waitFor(x => x.ui === 'UI17' && x.screen === 'Settlement', '自然死亡后诚实放弃进入失败结算', 10000);
          finalState = { ...(await d.state()) };
          terminalObs = { ...(await d.observation())! };
          outcomeMode = 'failed';
          break;
        }

        if (obs.status === 'upgrade' || state.ui === 'UI14' || state.runStatus === 'upgrade') {
          await joy.release(); prevClock = null; prevPos = null; lastProgressPos = null; overrideDir = null;
          await handleUpgrade();
          prevClock = null; prevPos = null; lastProgressPos = null; overrideDir = null;
          unknownSince = 0;
          await page.waitForTimeout(85);
          continue;
        }

        if (obs.status === 'chest' || state.ui === 'UI15' || state.runStatus === 'chest') {
          await joy.release(); prevClock = null; prevPos = null; lastProgressPos = null; overrideDir = null;
          await handleChest();
          prevClock = null; prevPos = null; lastProgressPos = null; overrideDir = null;
          unknownSince = 0;
          await page.waitForTimeout(85);
          continue;
        }

        if (obs.status === 'running' && state.ui === 'UI13' && state.runStatus === 'running' && obs.player) {
          unknownSince = 0;
          const wall = Date.now();
          const gameTime = Number(obs.time);
          if (prevClock) {
            const dg = gameTime - prevClock.t;
            const dw = (wall - prevClock.wall) / 1000;
            if (dg < -1e-6 || dw <= 0) {
              clockAnomalies.push({ t: gameTime, dg, dw, wall });
            } else {
              clockRatios.push(dg / dw);
              clockTotalGame += dg;
              clockTotalWall += dw;
              if (dg / dw > 2.5) await reporter.event('clock_outlier', { time: gameTime, dg, dw, ratio: dg / dw, battleWallMs: wall - battleStartWall });
            }
          }
          prevClock = { t: gameTime, wall };
          const player = obs.player;
          const hpRatio = hpRatioOf(obs as any);
          if (hpRatio < minHpRatio) minHpRatio = hpRatio;
          maxKills = Math.max(maxKills, Number(obs.player.kills) || 0);
          if (Array.isArray(obs.enemies)) {
            maxEnemiesSeen = Math.max(maxEnemiesSeen, obs.enemies.length);
            if (!attackEvidence && obs.enemies.some((e: any) => Number.isFinite(e.hp) && Number.isFinite(e.maxHp) && e.hp < e.maxHp)) attackEvidence = 'enemy_hp_reduced';
          }
          if (!attackEvidence && maxKills > 0) attackEvidence = 'kills';
          if (Array.isArray(obs.events)) {
            eventsObserved += obs.events.length;
            for (const ev of obs.events) {
              const k = String(ev?.type ?? ev?.kind ?? ev?.name ?? 'unknown');
              eventTypeCounts[k] = (eventTypeCounts[k] ?? 0) + 1;
            }
          }
          if (Array.isArray(obs.chests)) {
            for (const ch of obs.chests) {
              const kind = String(ch.kind);
              if (!chestKindsSeen.includes(kind)) {
                chestKindsSeen.push(kind);
                await reporter.event('chest_seen', { kind, time: gameTime, battleWallMs: wall - battleStartWall, x: ch.x, y: ch.y, guidance: ch.guidance ?? null });
              }
              if (kind === 'CHEST02' && !chest02Seen) {
                chest02Seen = true;
                chest02SeenAt = { time: gameTime, battleWallMs: wall - battleStartWall, x: ch.x, y: ch.y, playerX: player.x, playerY: player.y, distance: Math.round(Math.hypot(ch.x - player.x, ch.y - player.y)), guidance: ch.guidance ?? null };
                await reporter.event('chest02_spawned', chest02SeenAt);
              }
            }
          }
          const guidesLen = Array.isArray(obs.chestGuides) ? obs.chestGuides.length : 0;
          if (guidesLen > 0) { chestGuideTicks++; chestGuidesMax = Math.max(chestGuidesMax, guidesLen); }

          if (!anchor) anchor = { x: Number(player.x), y: Number(player.y) };
          if (prevPos) {
            const step = Math.hypot(Number(player.x) - prevPos.x, Number(player.y) - prevPos.y);
            if (step > 0.05) { movementDistance += step; movementSamples++; }
          }
          if (!lastProgressPos) { lastProgressPos = { x: Number(player.x), y: Number(player.y) }; lastProgressAt = wall; }
          else {
            const prog = Math.hypot(Number(player.x) - lastProgressPos.x, Number(player.y) - lastProgressPos.y);
            if (prog > 3) { lastProgressPos = { x: Number(player.x), y: Number(player.y) }; lastProgressAt = wall; }
            else if (wall - lastProgressAt > 650 && !overrideDir) {
              const base = prevSteer ?? lastPolicyDir ?? { x: 1, y: 0 };
              overrideDir = { x: -base.y, y: base.x };
              overrideUntil = wall + 480;
              stallRotations++;
              lastProgressAt = wall; lastProgressPos = { x: Number(player.x), y: Number(player.y) };
              await reporter.event('unstuck_rotate', { time: gameTime, battleWallMs: wall - battleStartWall, base, overrideDir });
            }
          }
          prevPos = { x: Number(player.x), y: Number(player.y) };

          const dec = chooseBattleMove(obs as any, { anchor, homeRadius: 230, prevDir: lastPolicyDir ?? undefined, orbitSign: 1, nowMs: wall });
          let dir = quantizeDir8({ x: Number(dec.x), y: Number(dec.y) });
          let mode: string = dec.mode;
          if (overrideDir && wall < overrideUntil) {
            dir = overrideDir;
            mode = 'stall-unstuck';
          } else {
            overrideDir = null;
            const aim = chooseAim(obs as any, { nowMs: wall });
            if (aim.active && (dec.mode === 'orbit' || dec.mode === 'chest') && hpRatio > 0) {
              dir = quantizeDir8(aim.dir);
              mode = 'aim';
              aimTicks++;
            }
          }
          lastPolicyDir = { x: Number(dec.x), y: Number(dec.y) };
          prevSteer = { x: dir.x, y: dir.y };
          modeCounts[mode] = (modeCounts[mode] ?? 0) + 1;
          if (mode !== lastModeLogged && wall - lastModeLoggedAt >= 900) {
            lastModeLogged = mode; lastModeLoggedAt = wall;
            await reporter.event('policy_mode', { mode, policyMode: dec.mode, hpRatio: Math.round(hpRatio * 100) / 100, time: gameTime, dir, reason: mode === 'aim' ? 'direction fan aimed at target cluster' : dec.reason });
          }
          await joy.steer(dir);

          if (wall - lastTelemetryAt >= 5000) {
            lastTelemetryAt = wall;
            telemetryCount++;
            const row = {
              telemetry: telemetryCount, time: Math.round(gameTime * 100) / 100, battleWallMs: wall - battleStartWall,
              hp: player.hp, maxHp: player.maxHp, level: player.level, kills: player.kills, gold: obs.gold ?? player.gold,
              enemies: Array.isArray(obs.enemies) ? obs.enemies.length : 0, x: Math.round(player.x), y: Math.round(player.y),
              weapons: player.weapons.map((w: any) => w.id + ':L' + w.level), passives: player.passives.map((p: any) => p.id + ':L' + p.level),
              training: { ...player.training }, mode, ratio: clockRatios.length ? Math.round((clockRatios[clockRatios.length - 1] ?? 0) * 1000) / 1000 : null,
              chests: Array.isArray(obs.chests) ? obs.chests.map((c: any) => c.kind) : [],
            };
            timeline.push(row);
            await reporter.event('telemetry', row);
            if (!firstTelemetryCaptured) {
              firstTelemetryCaptured = true;
              await d.capture('03_native_natural_battle_running');
            }
          }
          const spent = Date.now() - wall;
          if (spent < 210) await page.waitForTimeout(210 - spent);
          continue;
        }

        if (unknownSince === 0) unknownSince = Date.now();
        const row = { ui: state.ui, screen: state.screen, status: obs.status, runStatus: state.runStatus, time: obs.time, modal: state.modal, reviveConfirm: state.reviveConfirm };
        if (unexpectedStates.length < 8) unexpectedStates.push(row);
        if (Date.now() - unknownSince > 15000) throw new Error('未识别的原生战斗状态持续 15 秒: ' + JSON.stringify(row));
        await page.waitForTimeout(80);
      }

      totalWallMs = Date.now() - totalStart;
      if (battleStartWall > 0 && battleWallMs === 0) battleWallMs = (victoryChoiceWall > 0 ? victoryChoiceWall : Date.now()) - battleStartWall;
      guard = await page.evaluate(() => {
        const a = (window as any).__FULL_PLAYTHROUGH_GUARD__;
        return { forbidAttempts: a?.forbidAttempts?.slice() ?? [], guarded: a?.guarded?.slice() ?? [], hookInstalls: Number(a?.hookInstalls ?? 0) };
      });
      const errState = await d.state();
      if (errState.error) throw new Error('结束状态含 app error: ' + String(errState.error));
      if (errors.length > 0 || pageErrors.length > 0 || consoleErrors.length > 0) {
        await reporter.event('browser_errors', { errors, pageErrors, consoleErrors });
      }
    } catch (e) {
      runError = e;
      try { await reporter.event('full_playthrough_exception', { message: e instanceof Error ? (e.stack || e.message) : String(e), wallMs: Date.now() - totalStart, outcomeMode, battleWallMs: battleStartWall > 0 ? Date.now() - battleStartWall : null }); } catch { /* preserve original error */ }
      try { await page.mouse.up().catch(() => undefined); } catch { /* best-effort real pointer release */ }
      try { await reporter.screenshot(page, '99_exception_state'); } catch { /* page may be gone */ }
      try {
        guard = await page.evaluate(() => {
          const a = (window as any).__FULL_PLAYTHROUGH_GUARD__;
          return { forbidAttempts: a?.forbidAttempts?.slice() ?? [], guarded: a?.guarded?.slice() ?? [], hookInstalls: Number(a?.hookInstalls ?? 0) };
        });
      } catch { /* keep default */ }
    } finally {
      try {
        if (totalWallMs === 0) totalWallMs = Date.now() - totalStart;
        const sorted = [...clockRatios].sort((a, b) => a - b);
        const realTime = {
          ratio: clockTotalWall > 0 ? clockTotalGame / clockTotalWall : 0,
          ratioP95: quantile(sorted, 0.95),
          ratioP99: quantile(sorted, 0.99),
          ratioSampleCount: sorted.length,
          maxInstantRatio: sorted.length ? sorted[sorted.length - 1] : 0,
          minInstantRatio: sorted.length ? sorted[0] : 0,
          ratiosAbove2: sorted.filter(r => r > 2).length,
          ratiosAbove1_5: sorted.filter(r => r > 1.5).length,
          ratiosBelow0_5: sorted.filter(r => r < 0.5).length,
          totalGameDeltaSeconds: Math.round(clockTotalGame * 1000) / 1000,
          totalWallDeltaSeconds: Math.round(clockTotalWall * 1000) / 1000,
          anomalies: clockAnomalies.slice(0, 20),
        };
        const finalResult = terminalObs?.result ?? null;
        summaryBody = {
          kind: 'full-playthrough',
          scenario: {
            stageId: 'S01', heroId: 'C01', transport: TRANSPORT, route: '/', nativeCocosUi: true,
            naturalRealTime: true, timeAcceleration: false, timeSkip: false, resourceInjection: false, godMode: false,
            maxWallMs, expectedNaturalDurationSeconds: 1200, selectedVictoryAction: 'EndRunButton',
          },
          outcome: outcomeMode,
          runError: runError ? (runError instanceof Error ? (runError.stack || runError.message) : String(runError)) : null,
          resultSummary: finalResult,
          wallMs: totalWallMs,
          battleWallMs,
          gameTime: terminalObs?.time ?? null,
          pageErrors, consoleErrors,
          safety: {
            forbiddenHookUsage: guard.forbidAttempts.length > 0,
            cheatAttempts: guard.forbidAttempts,
            guardedHookMethods: guard.guarded,
            hookInstalls: guard.hookInstalls,
            allowedReadonlyMethods: ['getState', 'getHitRegions', 'getDebug', 'getObservation'],
            godMode: false, timeSkip: false, timeAcceleration: false, resourceInjection: false, forceKilled: false, adReviveClicked: false,
            gaveUpOnNaturalDeath: deathOfferSeen,
          },
          stats: {
            transport: TRANSPORT, wallClockNatural: true,
            movementConfirmed: movementSamples > 0 && movementDistance > 20,
            movementSamples, movementDistance: Math.round(movementDistance * 10) / 10,
            attackEvidence, killsAtMax: maxKills, attacksEventTypes: Object.keys(eventTypeCounts).filter(k => /hit|damage|attack|kill|death/i.test(k)),
            upgradesChosen, upgradeOffers, trainingOffers, trainingPicks,
            chestsOfferedSeen: chestOffersSeen, chestsConfirmed: chestsConfirmed.length, chest02Seen, chest02Confirmed, chestGuidesMax, chestGuideTicks,
            aimTicks, stallRotations, modes: modeCounts, tickCount, telemetryCount,
            realTime,
            reachedVictoryChoice: victoryChoiceWall > 0,
            victoryChoiceWallMs: victoryChoiceWall > 0 ? victoryChoiceWall - battleStartWall : null,
            replayStarted, replayStartTime,
            minHpRatio: Math.round(minHpRatio * 1000) / 1000, maxEnemiesSeen, eventsObserved,
            eventTypeCounts, unexpectedStates: unexpectedStates.slice(0, 12),
          },
          terminal: {
            state: finalState ? { ui: finalState.ui, screen: finalState.screen, phase: finalState.phase, runStatus: finalState.runStatus, runMode: finalState.runMode, time: finalState.time, hp: finalState.player?.hp, maxHp: finalState.player?.maxHp, victoryChoice: finalState.victoryChoice, deathOffer: finalState.deathOffer, error: finalState.error ?? null } : null,
            observation: terminalObs ? { status: terminalObs.status, mode: terminalObs.mode, ended: terminalObs.ended, time: terminalObs.time, duration: terminalObs.duration, offer: terminalObs.offer, result: terminalObs.result, training: terminalObs.player?.training, weapons: terminalObs.player?.weapons, passives: terminalObs.player?.passives } : null,
            victoryChoiceRegions, victorySettlementRegions,
          },
          witnesses: { chest02SeenAt, chestsConfirmed, pickedCards, timeline, screenshots: reporter.listScreenshots().map(p => path.relative(reporter.outDir, p).replace(/\\/g, '/')) },
        };
        summaryPath = await reporter.writeSummary(summaryBody);
        await reporter.event('full_playthrough_summary_written', { summaryPath, outcome: outcomeMode });
        try { await testInfo.attach('summary.json', { path: summaryPath, contentType: 'application/json' }); } catch { /* attachment optional */ }
        try { await testInfo.attach('events.jsonl', { path: reporter.eventsPath, contentType: 'application/x-ndjson' }); } catch { /* attachment optional */ }
        const shots = reporter.listScreenshots();
        const finalShot = shots.find(p => p.includes('11_victory_settlement')) || shots.find(p => p.includes('99_exception')) || shots[shots.length - 1];
        if (finalShot) { try { await testInfo.attach('final-screenshot', { path: finalShot, contentType: 'image/png' }); } catch { /* attachment optional */ } }
        console.log('[full-s01] report=' + summaryPath + ' outcome=' + outcomeMode + ' battleWallMs=' + battleWallMs + ' gameTime=' + String(terminalObs?.time ?? null) + ' error=' + (runError ? String(runError) : 'none'));
      } catch (summaryErr) {
        if (!runError) runError = summaryErr;
      }
    }

    if (runError) throw runError;
    expect(summaryBody, 'summary must be written').not.toBeNull();
    const s = summaryBody as Record<string, any>;
    const safety = s.safety as Record<string, any>;
    const stats = s.stats as Record<string, any>;
    const rt = stats.realTime as Record<string, any>;
    const terminal = s.terminal as Record<string, any>;

    // Hard natural-run gates. A shorter diagnostic FULL_PLAYTHROUGH_MAX_WALL_MS run cannot pass these.
    expect(guard.forbidAttempts, 'zero forbidden hook attempts intercepted by guard').toEqual([]);
    expect(guard.hookInstalls, 'production installed the native hook exactly once under wrapper').toBe(1);
    expect(safety.forbiddenHookUsage, 'no forbidden runtime hook usage').toBe(false);
    expect(safety.godMode, 'godMode not used').toBe(false);
    expect(safety.timeSkip, 'timeSkip not used').toBe(false);
    expect(safety.timeAcceleration, 'time acceleration not used').toBe(false);
    expect(safety.resourceInjection, 'resource injection not used').toBe(false);
    expect(safety.forceKilled, 'no early force-kill').toBe(false);
    expect(safety.adReviveClicked, 'no ad revive clicked').toBe(false);
    expect(stats.transport, 'real input transport').toBe(TRANSPORT);
    expect(stats.movementSamples, 'observed real-joystick movement samples').toBeGreaterThan(50);
    expect(stats.movementDistance, 'observed movement distance').toBeGreaterThan(100);
    expect(stats.attackEvidence, 'auto-attack evidence observed').toBeTruthy();
    expect(stats.killsAtMax, 'natural kills by automatic weapons').toBeGreaterThan(0);
    expect(stats.upgradesChosen, 'real upgrade card clicks applied').toBeGreaterThan(0);
    expect(stats.trainingOffers, 'wide pool naturally offered generic training cards').toBeGreaterThan(0);
    expect(stats.trainingPicks, 'natural run selected and applied training growth').toBeGreaterThan(0);
    expect(stats.chestsConfirmed, 'real contact/confirmation of chests').toBeGreaterThan(0);
    expect(stats.chest02Seen, 'fixed 4:00 CHEST02 naturally spawned').toBe(true);
    expect(stats.chest02Confirmed, 'fixed CHEST02 naturally approached, contacted and confirmed').toBe(true);
    expect(safety.gaveUpOnNaturalDeath, 'no natural death given up').toBe(false);
    expect(stats.reachedVictoryChoice, 'natural 20:00 victory choice reached').toBe(true);
    expect(s.terminal.observation.status, 'terminal status is natural victory').toBe('victory');
    expect(s.terminal.observation.ended, 'after EndRunButton, terminal is ended').toBe(true);
    expect(s.terminal.observation.result, 'terminal result present').toMatchObject({ outcome: 'victory', duration: 1200, usedAdRevive: false });
    expect(s.terminal.observation.result.timeSurvived, 'natural run survived the full duration').toBeGreaterThanOrEqual(1200);
    expect(s.terminal.state.ui, 'settlement UI17 shown').toBe('UI17');
    expect(s.terminal.state.error ?? null, 'no app error at settlement').toBeNull();
    expect(terminal.victoryChoiceRegions, 'both victory actions rendered').toEqual(expect.arrayContaining(['ContinueEndlessButton', 'EndRunButton']));
    expect(terminal.victorySettlementRegions, 'successful settlement actions rendered').toEqual(expect.arrayContaining(['AgainButton', 'HomeButton']));
    expect(terminal.victorySettlementRegions, 'clean save no retry').not.toContain('RetryButton');
    expect(stats.replayStarted, 'AgainButton really started a new run').toBe(true);
    expect(stats.replayStartTime, 'new run starts from zero time').toBeLessThan(30);

    // Natural wall-clock and game-clock audit: aggregate + quantiles must show real 1x time.
    expect(rt.ratio, 'aggregate observed game/wall time ratio stays natural 1x lower bound').toBeGreaterThanOrEqual(0.85);
    expect(rt.ratio, 'aggregate observed game/wall time ratio stays natural 1x upper bound').toBeLessThanOrEqual(1.25);
    expect(rt.ratioP95, '95% running intervals natural speed').toBeLessThanOrEqual(1.2);
    expect(rt.ratioP99, '99% running intervals natural speed').toBeLessThanOrEqual(1.3);
    expect(rt.ratioSampleCount, 'enough live intervals to audit the clock').toBeGreaterThan(100);
    expect(rt.maxInstantRatio, 'single-interval outlier ceiling').toBeLessThanOrEqual(2.5);
    expect(rt.ratiosAbove2, 'at most one isolated scheduling transient above 2x').toBeLessThanOrEqual(1);
    expect(s.battleWallMs, 'battle wall-clock duration is natural ~20 minutes').toBeGreaterThanOrEqual(1_185_000);
    expect(s.gameTime, 'game time reaches 20:00').toBeGreaterThanOrEqual(1200);
    expect(s.gameTime, 'game time does not overshoot natural finish').toBeLessThanOrEqual(1225);
    expect(s.runError ?? null, 'no runtime error').toBeNull();
    expect(pageErrors, 'no uncaught page errors during full natural run').toEqual([]);
    expect(consoleErrors, 'no console errors during full natural run').toEqual([]);
  });
});
