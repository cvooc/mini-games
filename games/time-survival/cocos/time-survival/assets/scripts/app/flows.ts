/** Runtime orchestration mixed onto CanvasApp: run preparation, deterministic fixed-step sim, achievements fallback, ad flow. */
import { GAME_DATA } from '../data/gameData';
import { createRunSimulation, createSimContent } from '../core/sim/index';
import { tr, fmtClock, fmtInt, heroName, stageName, enemyName, itemName, achievementName, achievementTitle, upgradeName } from './i18n';
import * as vm from './viewModels';
import { adEligible } from './policy';
import type { AdFlowState } from './pagesTypes';
import type { AccountCommand, AchievementUnlock } from '../core/account/commands';
import { getMetaRuntime, metaRunResources, effectiveUpgradeLevels } from './metaAuthority';
import type { AchievementEvent, WeaponLoadoutEntry, PassiveLoadoutEntry } from '../core/meta/achievements';

const REWARD_KEYS: [string, keyof PendingRewards][] = [['shared_weapons','weaponIds'],['passives','passiveIds'],['stages','stageIds']];
interface PendingRewards { weaponIds?: string[]; passiveIds?: string[]; stageIds?: string[]; titleIds?: string[]; cosmeticIds?: string[]; }
export function rewardBundleFor(cfg: any, achievementId: string): PendingRewards {
  const config = getMetaRuntime().achievements.byId[achievementId];
  if (config) {
    const r = config.reward; const out: PendingRewards = {};
    if (r.title) out.titleIds = [achievementId];
    if (r.appearance.length) out.cosmeticIds = r.appearance.slice();
    if (r.unlocks.stages.length) out.stageIds = r.unlocks.stages.slice();
    if (r.unlocks.sharedWeapons.length) out.weaponIds = r.unlocks.sharedWeapons.slice();
    if (r.unlocks.passives.length) out.passiveIds = r.unlocks.passives.slice();
    return out;
  }
  return {};
}

export function runResources(snap: any): { reroll: number; skip: number; banish: number } {
  return metaRunResources(snap);
}
export function permanentUpgradesFor(snap: any): Record<string, number> {
  return effectiveUpgradeLevels(snap);
}

function ensureSimContent(app: any): any {
  if (app.simContent) return app.simContent;
  const maps = GAME_DATA.maps?.maps ?? [];
  app.simContent = createSimContent({
    heroes: GAME_DATA.heroes?.heroes ?? [], weapons: GAME_DATA.weapons?.weapons ?? [],
    passives: [...(GAME_DATA.passives?.passives ?? []), ...((GAME_DATA.passives as any)?.exclusive_passives ?? [])],
    enemies: [...(GAME_DATA.enemies?.enemies ?? []), ...((GAME_DATA.enemies as any)?.elites ?? []), ...((GAME_DATA.enemies as any)?.bosses ?? [])],
    stages: GAME_DATA.stages?.stages ?? [], maps, items: GAME_DATA.items ?? {},
    progression: (GAME_DATA as any).progression ?? {}, texts: (GAME_DATA as any).texts ?? {},
  });
  return app.simContent;
}

function nextSeed(app: any): number {
  if (typeof app.options.seed === 'number' && Number.isFinite(app.options.seed)) return (app.options.seed + (app._runSeq ?? 0) * 7919) >>> 0;
  app._runSeq = (app._runSeq ?? 0) + 1;
  return ((Date.now() & 0x7fffffff) ^ (app._runSeq * 2654435761)) >>> 0;
}
export function prepareRunFor(app: any, stageId: string, heroId: string): any {
  const snap = app.backend.getSnapshot();
  const heroCfg = app.heroCfg(heroId); if (!heroCfg) throw new Error('英雄配置缺失：' + heroId);
  if (!app.stageCfg(stageId)) throw new Error('关卡配置缺失：' + stageId);
  const bound: string[] = [...(((GAME_DATA.progression as any)?.default_account_unlocks?.hero_bound_weapons_not_in_account_unlock) ?? [])];
  const unlockedWeapons = Array.from(new Set([...(snap.unlockedWeaponIds ?? []), ...(heroCfg.weapon_pool ?? []).filter((id: string) => bound.includes(id))]));
  const content = ensureSimContent(app);
  const startingAttributes = getMetaRuntime().startingAttributesFor(snap, heroId);
  const sim = createRunSimulation({
    seed: nextSeed(app), stageId, heroId, content,
    unlockedWeapons, resources: runResources(snap), startingAttributes, startingWeapon: heroCfg.starting_weapon,
  });
  return sim;
}

export function startLoadingRunFor(app: any, stageId: string, heroId: string, origin: string): void {
  const now = performance.now();
  app.loading = { stageId, heroId, origin, startedAt: now, minMs: 400, prepared: false, error: null, progress: 0, sim: null };
  app.deathOfferVisible = false; app.upgradeUi = null; app.chestUi = null; app.settlement = null; app.settlementResultKey = ''; app.snap = null; app.sim = null;
}
export function updateLoadingRuntime(app: any, now: number): void {
  const L = app.loading; if (!L) return;
  const top = app.router.top;
  if (!top || top.ui !== 'UI12') { app.loading = null; return; }
  const elapsed = now - L.startedAt;
  L.progress = Math.min(100, Math.round((elapsed / L.minMs) * 100));
  if (!L.prepared && elapsed >= 40 && !L.error) {
    L.prepared = true;
    try {
      if (app.backend.getLoadError && app.backend.devFaults.loadFail) throw new Error('开发模式故障注入：载入失败');
      L.sim = prepareRunFor(app, L.stageId, L.heroId);
    } catch (e) { L.error = e instanceof Error ? e.message : String(e); }
  }
  if (elapsed >= Math.max(L.minMs, 400) && L.prepared) {
    if (L.error) {
      if (!app._loadErrorShown) { app._loadErrorShown = true; app.openModal('MD07', 'load_failed', { message: L.error, retryLoad: true }); }
      return;
    }
    app._loadErrorShown = false;
    const sim = L.sim; if (!sim) return;
    app.loading = null; app.sim = sim; app.snap = sim.snapshot();
    app.runId = 'run-' + Date.now().toString(36) + '-' + Math.floor(Math.random() * 1e6).toString(36);
    app.runStageId = L.stageId; app.runHeroId = L.heroId; app.runOrigin = L.origin;
app.runStats = { evolvedBase: new Set(), maxHeld: 0, bossBeforeD: new Set(), elites: new Set(), reviveUsed: false, playerHits: 0, damageTaken: false, item05Count: 0, chestsOpened: { CHEST01: 0, CHEST02: 0 }, chestsPicked: 0, moDestroyed: {} as Record<string, number>, resourceUsed: { reroll: 0, skip: 0, banish: 0 }, maxBaseLvl6: new Set(), passivesMax: new Set(), lastChestIds: [] };
    app.runStats = { evolvedBase: new Set(), maxHeld: 0, bossBeforeD: new Set(), elites: new Set(), reviveUsed: false, playerHits: 0, damageTaken: false, item05Count: 0, chestsOpened: { CHEST01: 0, CHEST02: 0 }, chestsPicked: 0, moDestroyed: {} as Record<string, number>, resourceUsed: { reroll: 0, skip: 0, banish: 0 }, maxBaseLvl6: new Set(), passivesMax: new Set(), lastChestIds: [], metaEvents: [] as AchievementEvent[] };
    app._lastRunStatus = app.snap.status; app._seenSyncAt = 0; app._lastSeenSig = ''; app.accumulator = 0; app._lastSimAt = now; app._tutorialShownThisRun = false; app._ignoreSeenTutorialOnce = false;
    app.router.replaceTop({ ui: 'UI13', params: { stageId: L.stageId, heroId: L.heroId } });
    app.backend.submit([{ type: 'RECORD_RUN_ENTRY', stageId: L.stageId, heroId: L.heroId }]);
    app.backend.setCombatActive(true);
    try { app.audio.resetRound(); } catch { /* */ }
    app.afterRouteChange();
    collectRunStats(app, app.snap);
    refreshOverlays(app, now);
  }
}

// ---------- fixed-step simulation ----------
const EIGHT: Array<[number, number]> = [[1,0],[0.70710678,0.70710678],[0,1],[-0.70710678,0.70710678],[-1,0],[-0.70710678,-0.70710678],[0,-1],[0.70710678,-0.70710678]];
function moveVector(app: any): { x: number; y: number } {
  const j = app.joystick; if (!j || !j.active) return { x: 0, y: 0 };
  const dx = j.cx - j.ox, dy = j.cy - j.oy; const len = Math.hypot(dx, dy);
  if (len <= 8) return { x: 0, y: 0 };
  const idx = ((Math.round(Math.atan2(dy, dx) / (Math.PI / 4)) % 8) + 8) % 8;
  const v = EIGHT[idx]!; return { x: v[0], y: v[1] };
}
export function stepSimulationRuntime(app: any, now: number): void {
  if (!app.sim) return;
  const top = app.router.top; const hidden = typeof document !== 'undefined' && document.hidden;
if (!top || top.ui !== 'UI13' || app.modal || app.deathOfferVisible || hidden || app.snap?.status !== 'running') { app.accumulator = 0; app._lastSimAt = now; return; }
  const dt = Math.min(0.1, Math.max(0, (now - (app._lastSimAt || now)) / 1000)); app._lastSimAt = now; app.accumulator += dt;
  let steps = 0; let latest: any = null;
  // Fixed 1/60 s steps consumed from the real-time accumulator (at most 5 per frame).
  while (app.accumulator >= 1 / 60 && steps < 5) {
    const mv = moveVector(app);
    try { app.sim.tick(mv); } catch (e) { app.fatalError = '模拟失败：' + (e instanceof Error ? e.message : String(e)); app.accumulator = 0; return; }
    app.accumulator -= 1 / 60; steps += 1;
    latest = app.sim.snapshot();
    if (latest.status !== 'running') { app.accumulator = 0; break; }
  }
  if (latest) { app.snap = latest; collectRunStats(app, app.snap); refreshOverlays(app, now); syncSeenRuntime(app, now); }
  try { app.audio.tick(); } catch { /* */ }
}
export function refreshRun(app: any, now = performance.now()): void {
  if (!app.sim) return; try { app.snap = app.sim.snapshot(); } catch { return; }
  collectRunStats(app, app.snap); refreshOverlays(app, now); syncSeenRuntime(app, now);
}
function setEqSet(target: Set<string>, ids: string[]): boolean { let added = false; for (const id of ids) if (!target.has(id)) { target.add(id); added = true; } return added; }
function addCounts(target: Record<string, number>, id: string, n: number): void { target[id] = (target[id] ?? 0) + n; }
function collectRunStats(app: any, s: any): void {
  const st = app.runStats; if (!st || !s) return; const p = s.player;
  const weapons = p.weapons ?? []; st.maxHeld = Math.max(st.maxHeld, weapons.length);
  const evoBases = new Set<string>(); const evoCount = new Set<string>();
  for (const w of weapons) {
    const cfg = (GAME_DATA.weapons?.weapons ?? []).find((x: any) => x.id === w.id);
    if (String(w.id).startsWith('WE')) { evoCount.add(w.id); const base = (GAME_DATA.weapons?.weapons ?? []).find((x: any) => x.evolution_id === w.id); if (base) { evoBases.add(base.id); st.maxBaseLvl6.add(base.id); } }
    else if (cfg && cfg.form === 'base' && w.level >= 6) { st.maxBaseLvl6.add(w.id); }
  }
  setEqSet(st.evolvedBase, Array.from(evoBases)); st.evolvedCount = evoCount.size;
  for (const ps of p.passives ?? []) { const cfg = (GAME_DATA.passives?.passives ?? []).find((x: any) => x.id === ps.id); if (cfg && ps.level >= Number(cfg.max_level ?? 4)) st.passivesMax.add(ps.id); }
  for (const ev of s.events ?? []) {
    const metaEvents: AchievementEvent[] = st.metaEvents ?? (st.metaEvents = []);
    const evKey = String(ev.key ?? '');
    if (ev.type === 'enemy-death' || ev.type === 'elite-death') { if (evKey) metaEvents.push({ kind: 'enemy_killed', enemyId: evKey }); }
    if (ev.type === 'boss-death' && evKey) {
      const beforeD = s.time < (s.duration ?? 600) - 0.001;
      metaEvents.push({ kind: 'enemy_killed', enemyId: evKey }, { kind: 'boss_defeated', stageId: app.runStageId, bossId: evKey, beforeD });
    }
    if (ev.type === 'evolve' && evKey) {
      const base = (GAME_DATA.weapons?.weapons ?? []).find((w: any) => w.evolution_id === evKey);
      metaEvents.push(base ? { kind: 'weapon_evolved', weaponId: evKey, baseWeaponId: String(base.id) } : { kind: 'weapon_evolved', weaponId: evKey });
    }
    if (ev.type === 'player-hit') metaEvents.push({ kind: 'damage_taken', source: 'enemy_damage' });
    if (ev.type === 'revive') metaEvents.push({ kind: 'revived', source: evKey === 'AD01' ? 'AD01' : 'ATTR_REVIVAL' });
    if (ev.type === 'chest' && /^CHEST0[12]$/.test(evKey)) metaEvents.push({ kind: 'chest_opened', chestId: evKey });
    if (ev.type === 'explosion' && evKey === 'ITEM05') metaEvents.push({ kind: 'item_effect', itemId: 'ITEM05', effect: 'damage_to_enemies_and_clear_enemy_projectiles' });
    if (ev.type === 'explosion' && /^MO\d+$/.test(evKey)) metaEvents.push({ kind: 'map_object_destroyed', stageId: app.runStageId, objectId: evKey, instanceId: String(ev.id ?? ''), byPlayer: true });
    if (ev.type === 'stage-event' && evKey === 'MO03') metaEvents.push({ kind: 'map_object_triggered', stageId: app.runStageId, objectId: 'MO03', instanceId: String(ev.id ?? metaEvents.length) });
    if (ev.type === 'stage-event' && evKey === 'MO04') metaEvents.push({ kind: 'hidden_object_touched', stageId: app.runStageId, objectId: 'MO04' });
    if (ev.type === 'player-hit') { st.playerHits += 1; st.damageTaken = true; }
    if (ev.type === 'revive') st.reviveUsed = true;
    if (ev.type === 'enemy-death' || ev.type === 'elite-death' || ev.type === 'boss-death') {
      const key = String(ev.key ?? ev.enemyId ?? ev.targetId ?? '');
      if (key) { if (ev.type === 'elite-death' || /^EL/.test(key)) st.elites.add(key); if (ev.type === 'boss-death' || /^B/.test(key)) { if (s.time < (s.duration ?? 600) - 0.001) st.bossBeforeD.add(key); } }
    }
    if (ev.type === 'chest') { const key = String(ev.key ?? ''); if (/^CHEST0[12]$/.test(key)) st.chestsOpened[key] = (st.chestsOpened[key] ?? 0) + 1; else if (key) { st.chestsPicked += 1; addCounts(st.chestsOpened, key, 1); } }
    if (ev.type === 'explosion' || ev.type === 'pickup') { /* tracked from snapshot deltas below */ }
  }
  // Chest open detection from snapshot results: count picked chests that disappeared while chestResult was active.
  if (s.status === 'chest' && s.chestResult && s.chestResult.chestId) {
    if (!st._lastChestResultKey || st._lastChestResultKey !== s.chestResult.chestId + ':' + (s.chests?.length ?? 0)) { st._lastChestResultKey = s.chestResult.chestId + ':' + (s.chests?.length ?? 0); st.chestsOpened[s.chestResult.kind] = (st.chestsOpened[s.chestResult.kind] ?? 0) + 1; }
  }
  const obstacles = s.obstacles ?? []; const aliveMO: Record<string, number> = {};
  for (const o of obstacles) if (o.active !== false && /^MO/.test(String(o.typeId))) aliveMO[o.typeId] = (aliveMO[o.typeId] ?? 0) + 1;
  if (st._prevMO) for (const id of Object.keys(st._prevMO)) { const diff = Math.max(0, st._prevMO[id] - (aliveMO[id] ?? 0)); if (diff > 0 && st._prevMOKilled !== undefined) addCounts(st.moDestroyed, id, diff); }
  if (st._prevMO === undefined) st._prevMO = { ...aliveMO }; else { if (st._prevMO) for (const id of Object.keys(aliveMO)) { if ((st._prevMO[id] ?? 0) - (aliveMO[id] ?? 0) > 0) addCounts(st.moDestroyed, id, (st._prevMO[id] ?? 0) - (aliveMO[id] ?? 0)); } st._prevMO = { ...aliveMO }; }
}

function syncOverlayRoute(app: any, status: string): void {
  const tu = app.router.top?.ui; const want = status === 'upgrade' ? 'UI14' : status === 'chest' ? 'UI15' : null;
  if (want) {
    if (tu === want) return;
    if (tu === 'UI14' || tu === 'UI15') { app.pop(); if (app.router.top?.ui === want) return; }
    if (app.router.top?.ui === 'UI13') app.push({ ui: want });
  } else if (tu === 'UI14' || tu === 'UI15') { app.pop(); }
}
export function refreshOverlays(app: any, now: number): void {
  const s = app.snap; if (!s || !app.sim) return; const prev = app._lastRunStatus; const status = s.status;
  if (status === 'upgrade' && prev !== 'upgrade') app.upgradeUi = { openedAt: now, tutorialAt: now, lockUntil: now + 180, rerollLockUntil: 0, selecting: false };
  if (status === 'upgrade' && prev === 'upgrade' && !app.upgradeUi) app.upgradeUi = { openedAt: now, tutorialAt: now, lockUntil: now + 180, rerollLockUntil: 0, selecting: false };
  if (status === 'chest' && prev !== 'chest') app.chestUi = { openedAt: now, lockUntil: now + 180, confirmLockUntil: now + 500, confirming: false };
  if (status === 'chest' && prev === 'chest' && !app.chestUi) app.chestUi = { openedAt: now, lockUntil: now + 180, confirmLockUntil: now + 500, confirming: false };
  if (status === 'dead-offer') { app.deathOfferVisible = true; } else { app.deathOfferVisible = false; }
  if (status === 'running') { app.upgradeUi = null; app.chestUi = null; }
  try { syncOverlayRoute(app, status); } catch (e) { app.toastShow('界面切换失败：' + (e instanceof Error ? e.message : String(e))); }
  if ((status === 'victory' || status === 'failed') && s.result) { if (!app.settlement && !app._finishingRun) finishRunRuntime(app, now); }
  app._lastRunStatus = status;
}

export function finishRunRuntime(app: any, now = performance.now()): void {
  if (app._finishingRun) return; app._finishingRun = true;
  try {
    let s = app.snap; if (!s || !s.result) { s = app.sim.snapshot(); app.snap = s; }
    const r = s.result; if (!r) { app._finishingRun = false; return; }
    app.settlement = r; app.settlementResultKey = app.runId; app.settlementPersisted = false; app.deathOfferVisible = false; app.upgradeUi = null; app.chestUi = null; app.joystick = null;
    try { app.audio.emit(r.outcome === 'victory' ? 'STG_VICTORY' : 'STG_DEFEAT'); } catch { /* */ }
    const outcome = r.outcome === 'victory' ? 'clear' : 'failed';
    const runtime = getMetaRuntime(); const account = app.backend.getSnapshot(); const unlockedAt = Date.now();
    const stageId = String(r.stageId ?? app.runStageId); const heroId = String(r.heroId ?? app.runHeroId);
    const tracker = runtime.createRunTracker({ runId: app.runId, stageId, heroId });
    const context = { account, unlockedAt };
    const earlyUnlocks: AchievementUnlock[] = [];
    const applyTracked = (event: AchievementEvent): void => {
      const evaluation = tracker.apply(event, context);
      for (let i = 0; i < evaluation.unlocks.length; i += 1) earlyUnlocks.push(evaluation.unlocks[i]);
    };
    const st = app.runStats ?? {};
    for (const event of (st.metaEvents ?? []) as AchievementEvent[]) applyTracked(event);
    const weapons: WeaponLoadoutEntry[] = (s.player?.weapons ?? []).map((w: any) => ({
      weaponId: String(w.id), form: String(w.id).startsWith('WE') ? 'evolved' : 'base', level: Math.max(0, Number(w.level ?? 0)),
    }));
    const passives: PassiveLoadoutEntry[] = (s.player?.passives ?? []).map((p: any) => ({ passiveId: String(p.id), level: Math.max(0, Number(p.level ?? 0)) }));
    applyTracked({ kind: 'loadout_changed', weapons, passives });
    applyTracked({ kind: 'time_reached', seconds: Math.max(0, Number(r.timeSurvived ?? 0)) });
    const used = st.resourceUsed ?? {};
    for (const [key, resourceId] of [['reroll', 'RES_REROLL'], ['skip', 'RES_SKIP'], ['banish', 'RES_BANISH']] as Array<[string, string]>) {
      const count = Math.max(0, Math.floor(Number(used[key] ?? 0)));
      for (let i = 0; i < count; i += 1) applyTracked({ kind: 'resource_used', resourceId });
    }
    const settlement = tracker.settle({ outcome, earnedGold: Math.max(0, Math.floor(r.earnedGold ?? 0)), unlockedAt, account, hp: Number(s.player?.hp ?? 0), maxHp: Math.max(1, Number(s.player?.maxHp ?? 1)) });
    if (!settlement.ok) { app._achievementError = settlement.message; app.toastShow('结算保存失败：' + settlement.message); app._finishingRun = false; return; }
    const unlocks = settlement.newUnlocks.map((u: any) => ({ ...u, id: u.achievementId, cfg: (GAME_DATA.achievements?.achievements ?? []).find((a: any) => a.id === u.achievementId) }));
    let commands: AccountCommand[] = settlement.commands as AccountCommand[];
    if (earlyUnlocks.length > 0 && !settlement.duplicate) {
      const merged: AchievementUnlock[] = []; const seen: Record<string, boolean> = {};
      const addUnlock = (unlock: AchievementUnlock): void => { if (!seen[unlock.achievementId]) { seen[unlock.achievementId] = true; merged.push(unlock); } };
      for (let i = 0; i < earlyUnlocks.length; i += 1) addUnlock(earlyUnlocks[i]);
      const rest: AccountCommand[] = [];
      for (let i = 0; i < commands.length; i += 1) {
        const command = commands[i];
        if (command.type === 'UNLOCK_ACHIEVEMENTS') { for (let j = 0; j < command.unlocks.length; j += 1) addUnlock(command.unlocks[j]); }
        else rest.push(command);
      }
      commands = rest;
      if (merged.length > 0) commands.push({ type: 'UNLOCK_ACHIEVEMENTS', resultId: app.runId, unlocks: merged });
    }
    const res = app.backend.submit(commands, { mutationId: 'settle-' + app.runId });
    if (!res.ok) { app.toastShow('结算保存失败：' + res.message); app._finishingRun = false; return; }
    app.settlementsNewUnlocks = unlocks;
    try { app.sim.markResultSaved(Math.max(0, Math.floor(r.totalGold ?? r.earnedGold ?? 0))); } catch { /* */ }
    app.backend.setCombatActive(false);
    app.router.reset([{ ui: 'UI03' }, { ui: 'UI04' }, { ui: 'UI05' }, { ui: 'UI17', params: { resultKey: app.runId } }]);
    app.afterRouteChange();
    app.backend.enterSafePoint();
  } finally { app._finishingRun = false; }
}

function ownedWeaponLevels(p: any): Map<string, number> { const m = new Map<string, number>(); for (const w of p.weapons ?? []) m.set(String(w.id), Number(w.level ?? 0)); return m; }
function usedResources(app: any): number { const u = app.runStats?.resourceUsed ?? {}; return ['reroll','skip','banish'].filter(k => (u[k] ?? 0) > 0).length; }
function evaluateAchievementsRuntime(app: any, s: any, r: any): any[] {
  const snap = app.backend.getSnapshot(); const st = app.runStats ?? {}; const cleared = r.outcome === 'victory'; const stageId = r.stageId ?? app.runStageId;
  const out: any[] = [];
  for (const cfg of GAME_DATA.achievements?.achievements ?? []) {
    if (snap.achievements?.[cfg.id]) continue; const t = cfg.trigger ?? {}; let ok = false;
    switch (t.kind) {
      case 'stage_clear': ok = cleared && (!t.stageId || t.stageId === stageId); break;
      case 'time_reached': ok = Number(r.timeSurvived ?? 0) >= Number(t.seconds ?? 0) - 0.05 && (!t.stageId || t.stageId === stageId); break;
      case 'boss_defeated': ok = !!(t.bossId && st.bossBeforeD?.has(t.bossId)) && (!t.stageId || t.stageId === stageId); break;
      case 'weapons_evolved': ok = (st.evolvedBase?.size ?? st.evolvedCount ?? 0) >= Number(t.count ?? 1); break;
      case 'elites_defeated': { const req: string[] = t.enemyIds ?? []; ok = req.length > 0 ? req.every(id => st.elites?.has(id)) : (st.elites?.size ?? 0) >= Number(t.count ?? 0); break; }
      case 'weapons_held': { const p = s.player; const ws = p.weapons ?? []; if (t.evolvedOnly) ok = ws.filter((w: any) => String(w.id).startsWith('WE')).length >= Number(t.count ?? 0); else ok = ws.length >= Number(t.count ?? 0); break; }
      case 'weapons_at_level': ok = (st.maxBaseLvl6?.size ?? 0) >= Number(t.count ?? 0); break;
      case 'passives_at_max_level': ok = (st.passivesMax?.size ?? 0) >= Number(t.count ?? 0); break;
      case 'kills': ok = Number(r.kills ?? 0) >= Number(t.count ?? 0); break;
      case 'clear_no_damage': ok = cleared && !st.damageTaken; break;
      case 'revived_and_cleared': ok = cleared && Boolean(st.reviveUsed); break;
      case 'clear_hp_at_most_pct': ok = cleared && (s.player.hp / Math.max(1, s.player.maxHp)) <= Number(t.pct ?? 0) / 100 + 1e-9; break;
      case 'boss_defeated_no_revive': ok = !!(t.bossId && st.bossBeforeD?.has(t.bossId)) && !st.reviveUsed; break;
      case 'map_object_triggers': { const c = t.objectId === 'MO03' ? 0 : (st.moDestroyed?.[t.objectId] ?? 0); ok = t.objectId === 'MO03' ? false : c >= Number(t.count ?? 0); break; }
      case 'map_objects_destroyed': ok = (st.moDestroyed?.[t.objectId] ?? 0) >= Number(t.count ?? 0); break;
      case 'chests_opened': ok = (st.chestsOpened?.[t.chestId] ?? 0) >= Number(t.count ?? 0); break;
      case 'used_resources_all': ok = usedResources(app) >= 3; break;
      case 'lifetime_gold_earned': ok = Number(snap.totalGoldEarned ?? 0) >= Number(t.amount ?? 0); break;
      case 'item_effects': ok = (st.item05Count ?? 0) >= Number(t.count ?? 0); break;
      case 'clear_without_chests': ok = cleared && (st.chestsPicked ?? 0) === 0 && !(st.chestsOpened?.CHEST01 > 0) && !(st.chestsOpened?.CHEST02 > 0); break;
      default: ok = false;
    }
    if (ok) out.push({ id: cfg.id, cfg });
  }
  // A36 depends on all other 35 achievements including ones unlocked in this very evaluation.
  const a36 = (GAME_DATA.achievements?.achievements ?? []).find((a: any) => a.trigger?.kind === 'all_other_achievements');
  if (a36 && !snap.achievements?.[a36.id] && !out.some((u: any) => u.id === a36.id)) {
    const ids: string[] = a36.trigger.requiredIds ?? []; const have = new Set<string>([...Object.keys(snap.achievements ?? {}), ...out.map((u: any) => u.id)]); if (ids.length > 0 && ids.every(id => have.has(id))) out.push({ id: a36.id, cfg: a36 });
  }
  return out;
}

// Reconcile seen flags from the current run and record only newly encountered IDs (monotonic, local).
export function syncSeenRuntime(app: any, now: number): void {
  if (!app.sim || !app.snap) return; if (now - (app._seenSyncAt || 0) < 450) return; app._seenSyncAt = now;
  const s = app.snap; const seen = app.backend.getSnapshot().seen ?? {}; const batches: Array<{ kind: any; ids: string[] }> = [];
  const add = (kind: any, have: string[] | undefined, found: Set<string>) => { const fresh = Array.from(found).filter(id => id && !(have ?? []).includes(id)); if (fresh.length) batches.push({ kind, ids: fresh }); };
  const p = s.player ?? {}; const weapons = new Set<string>(); const baseByEvo: Record<string,string> = {}; for (const w of GAME_DATA.weapons?.weapons ?? []) { if (w.evolution_id) baseByEvo[w.evolution_id] = w.id; }
  for (const w of p.weapons ?? []) { const id = String(w.id ?? ''); if (id.startsWith('W') || id.startsWith('WE')) { weapons.add(id); if (baseByEvo[id]) { /* evolved id recorded separately as seen WE */ } } }
  add('weapons', seen.weapons, weapons);
  const passives = new Set<string>(); for (const ps of p.passives ?? []) if (ps.id) passives.add(String(ps.id)); add('passives', seen.passives, passives);
  const enemies = new Set<string>(); for (const e of s.enemies ?? []) if (e.typeId) enemies.add(String(e.typeId)); add('enemies', seen.enemies, enemies);
  const mos = new Set<string>(); for (const o of s.obstacles ?? []) if (o.typeId && String(o.typeId).startsWith('MO')) mos.add(String(o.typeId)); add('mapObjects', seen.mapObjects, mos);
  const skins = new Set<string>(); const fam = app.runHeroId === 'C06' ? 'SKIN_W10_A' : 'SKIN_W10_B'; const holds10 = Array.from(weapons).some(id => /^W10$|^WE10$/.test(id)); if (holds10) skins.add(fam); add('skinVariants', seen.skinVariants, skins);
  if (batches.length === 0) return;
  const cmds: AccountCommand[] = batches.map(b => ({ type: 'RECORD_SEEN', kind: b.kind, ids: b.ids }));
  app.backend.submit(cmds);
}

// ---------- AD reward flow (dev mock ad backend; durable reward via account command) ----------
export function openAdFlowRuntime(app: any, kind: string, targetId: string | null, targetLabel: string): void {
  const snap = app.backend.getSnapshot(); const check = adEligible(snap, kind as any, targetId, app.todayLocal);
  if (!check.eligible) { app.toastShow(kind === 'AD04' ? '今日已领完或暂不可用' : '当前暂不可用'); return; }
  const state: AdFlowState = { kind: kind as any, targetId, targetLabel, state: 'confirm', attemptId: '', commands: null, message: '', at: performance.now() };
  app.adFlow = state; app._adOpenedAt = performance.now();
  app.openModal('MD09', 'ad_' + kind, { adKind: kind, targetId, targetLabel });
}
export function closeAdFlowRuntime(app: any): void {
  if (app._adTimer) { clearTimeout(app._adTimer); app._adTimer = 0; }
  const f = app.adFlow; if (f && ['saving','success'].includes(f.state)) { /* nothing to undo: unpersisted attempt does not grant */ }
  app.adFlow = null;
}
function completedAdCommands(app: any, f: AdFlowState): AccountCommand[] | null {
  if (f.commands && f.commands.length) return f.commands;
  const request = { attemptId: f.attemptId, adKind: f.kind, targetId: f.targetId, localDate: app.todayLocal, at: Date.now() };
  const runtime = getMetaRuntime();
  const planned = runtime.reduceAdAttemptResult(app.backend.getSnapshot(), request, { attemptId: f.attemptId, outcome: 'completed' });
  if (!planned.ok) { f.message = planned.message; return null; }
  f.commands = [planned.command as AccountCommand];
  return f.commands;
}
function finishAdSuccess(app: any, now: number): void {
  const f = app.adFlow; if (!f) return; f.state = 'success'; f.at = now; app.audio.emit('UI_REWARD');
  try {
if (f.kind === 'AD01' && app.sim && app.snap?.status === 'dead-offer') { app.sim.applyAdRevive(); app.deathOfferVisible = false; app.snap = app.sim.snapshot(); collectRunStats(app, app.snap); refreshOverlays(app, now); if (app.router.top?.ui === 'UI17' && app.modal && app.modal.kind === 'MD09') { app.closeModal(); app.toastShow(tr('ad.revived_clear', '复活后抵达时限，本局通关')); } }
    if (f.kind === 'AD04') app.toastShow('已获得金币并保存');
  } catch (e) { f.message = e instanceof Error ? e.message : String(e); }
}
export async function confirmAdFlowRuntime(app: any): Promise<void> {
  const f = app.adFlow; if (!f || f.state !== 'confirm') return;
  const check = adEligible(app.backend.getSnapshot(), f.kind, f.targetId, app.todayLocal);
  if (!check.eligible) { f.state = 'ad-failed'; f.message = '奖励当前不可领取（次数已用尽或状态已更新）'; app.audio.emit('UI_ERROR'); return; }
  if (f.kind !== 'AD04' && !app.devMock) { f.state = 'ad-failed'; f.message = '当前未接入激励视频能力'; return; }
  f.attemptId = 'ad-' + f.kind + '-' + Date.now().toString(36) + '-' + Math.floor(Math.random() * 1e6).toString(36);
  f.commands = null; f.at = performance.now(); f.state = 'loading'; app.audio.emit('UI_CONFIRM');
  app._adAdTimer = setTimeout(() => {
    if (app.adFlow !== f || app.disposed) return;
    if (!app.devMock) { f.state = 'ad-failed'; f.message = '平台广告不可用'; return; }
    f.state = 'playing'; f.at = performance.now(); app._adTimer = setTimeout(() => { if (app.adFlow !== f || app.disposed) return; playAdCompleted(app, f); }, 650);
  }, 180);
}
async function playAdCompleted(app: any, f: AdFlowState): Promise<void> {
  f.state = 'saving'; f.at = performance.now();
  try {
    const commands = completedAdCommands(app, f);
    if (!commands) { f.state = 'ad-failed'; app.audio.emit('UI_ERROR'); return; }
    const res = await app.backend.commitExclusive(commands, { mutationId: 'ad-save-' + f.attemptId });
    if (app.adFlow !== f) return;
    if (res.ok) { finishAdSuccess(app, performance.now()); }
    else { f.state = 'save-failed'; f.message = (res.message || '奖励保存失败') + '；奖励尚未发放，本次不重复播放广告，请重试保存同一笔奖励'; app.audio.emit('UI_ERROR'); }
  } catch (e) { if (app.adFlow === f) { f.state = 'save-failed'; f.message = (e instanceof Error ? e.message : String(e)) + '；奖励尚未发放'; } }
}
export async function retryAdSaveRuntime(app: any): Promise<void> {
  const f = app.adFlow; if (!f || f.state !== 'save-failed') return;
  f.state = 'saving'; f.at = performance.now(); f.message = '';
  try {
    const commands = completedAdCommands(app, f);
    if (!commands) { f.state = 'save-failed'; app.audio.emit('UI_ERROR'); return; }
    const res = await app.backend.commitExclusive(commands, { mutationId: 'ad-save-' + f.attemptId });
    if (app.adFlow !== f) return;
    if (res.ok) finishAdSuccess(app, performance.now());
    else { f.state = 'save-failed'; f.message = (res.message || '保存仍失败') + '；奖励尚未发放，可稍后重试同一笔保存'; }
  } catch (e) { f.state = 'save-failed'; f.message = (e instanceof Error ? e.message : String(e)) + '；奖励尚未发放'; }
}
export function retryAdPlayRuntime(app: any): void {
  const f = app.adFlow; if (!f || f.state !== 'ad-failed') return;
  // Explicit new attempt only by user click; never automatic replay.
  const keepKind = f.kind, keepTarget = f.targetId, keepLabel = f.targetLabel; app.adFlow = null; openAdFlowRuntime(app, keepKind, keepTarget, keepLabel);
}
export function updateAdFlowRuntime(app: any, _now: number): void { /* transitions driven by timers */ }

export function attachFlows(app: any): void {
  app.startLoadingRun = (stageId: string, heroId: string, origin: string) => startLoadingRunFor(app, stageId, heroId, origin);
  app.selectHero = (heroId: string) => { const snap = app.backend.getSnapshot(); if (!snap.ownedHeroIds?.includes(heroId)) return; const cfg = app.heroCfg(heroId); if (!cfg || cfg.enabled === false) return; app.selectedHeroId = heroId; app.audio.emit('UI_TAP'); };
  app.refreshRun = () => refreshRun(app);
  app.openAdFlow = (kind: string, targetId: string | null, label: string) => openAdFlowRuntime(app, kind, targetId, label);
  app.finishRun = () => finishRunRuntime(app);
  app.commitAdExclusive = async (commands: AccountCommand[], mutationId: string) => app.backend.commitExclusive(commands, { mutationId });
  app.chooseUpgrade = (key: string, index: number) => chooseUpgradeRuntime(app, key, index);
  app.rerollUpgrade = () => rerollUpgradeRuntime(app);
  app.skipUpgrade = () => skipUpgradeRuntime(app);
  app.banishUpgrade = (key: string, index: number) => banishUpgradeRuntime(app, key, index);
  app.confirmChestOnce = () => confirmChestOnceRuntime(app);
  app.requestUpgradeBuy = (id: string) => requestUpgradeBuyRuntime(app, id);
  app.confirmUpgradeBuy = (data: any) => confirmUpgradeBuyRuntime(app, data);
  app.confirmUpgradeRefund = (data: any) => confirmUpgradeRefundRuntime(app, data);
  app.requestUpgradeToggle = (id: string) => requestUpgradeToggleRuntime(app, id);
  app.requestUpgradeTierToggle = (id: string, tier: number) => requestUpgradeTierToggleRuntime(app, id, tier);
  app.applyUpgradeToggle = (id: string, enabled: boolean, fromModal: boolean) => applyUpgradeToggleRuntime(app, id, enabled, fromModal);
  app.applyUpgradeTierToggle = (id: string, tier: number, enabled: boolean, fromModal: boolean) => applyUpgradeTierToggleRuntime(app, id, tier, enabled, fromModal);
  app.playAgainFromSettlement = () => playAgainFromSettlementRuntime(app);
}

// ---------- upgrade overlay actions ----------
const UPGRADE_TUTORIAL_ID = 'tutorial_upgrade_cards';
function markUpgradeTutorial(app: any): void {
  if (app._ignoreSeenTutorialOnce) { app._ignoreSeenTutorialOnce = false; app._tutorialShownThisRun = true; return; }
  if (app.snap && (app.snap.tutorialSeenIds ?? []).includes(UPGRADE_TUTORIAL_ID)) { app._tutorialShownThisRun = true; return; }
  if (app._tutorialShownThisRun) return; app._tutorialShownThisRun = true;
  try { app.backend.submit([{ type: 'RECORD_TUTORIAL_SEEN', ids: [UPGRADE_TUTORIAL_ID] }]); app.snap = { ...(app.snap ?? {}), tutorialSeenIds: Array.from(new Set([...(app.snap?.tutorialSeenIds ?? []), UPGRADE_TUTORIAL_ID])) }; } catch { /* non-blocking */ }
}
function chooseUpgradeRuntime(app: any, key: string, _index: number): void {
  const s = app.snap; if (!s || s.status !== 'upgrade' || !app.sim) return; const now = performance.now(); const u = app.upgradeUi; if (u && now < (u.lockUntil ?? 0)) return;
  const card = (s.cards ?? []).find((c: any) => c.key === key); if (!card) return;
  if (u) { u.selecting = key; u.lockUntil = now + 180; }
  try { app.sim.chooseCard(key); } catch (e) { app.toastShow('选择失败：' + (e instanceof Error ? e.message : String(e))); if (u) u.selecting = false; return; }
  markUpgradeTutorial(app); try { app.audio.emit('LVL_PICK'); } catch { /* */ }
  refreshRun(app, now);
  if (app.upgradeUi) { app.upgradeUi.selecting = false; app.upgradeUi.lockUntil = now + 180; }
}
function rerollUpgradeRuntime(app: any): void {
  const s = app.snap; if (!s || s.status !== 'upgrade' || !app.sim) return; const now = performance.now(); const u = app.upgradeUi; if (u && (now < (u.lockUntil ?? 0) || now < (u.rerollLockUntil ?? 0) || u.retrying)) return;
  const p = s.player; const have = Number(p?.resources?.reroll ?? 0); const cost = Number(s.rerollCost ?? 0);
  if (have <= 0 || have < cost) { app.toastShow(tr('upgrade.reroll_empty', '重选次数不足')); try { app.audio.emit('UI_ERROR'); } catch { /* */ } return; }
  if (u) u.retrying = true;
  try { app.sim.reroll(); } catch (e) { app.toastShow('重选失败：' + (e instanceof Error ? e.message : String(e))); if (u) u.retrying = false; return; }
  if (app.runStats) app.runStats.resourceUsed.reroll = (app.runStats.resourceUsed.reroll ?? 0) + 1;
  markUpgradeTutorial(app); try { app.audio.emit('LVL_REROLL'); } catch { /* */ }
  refreshRun(app, now);
  if (app.upgradeUi) { app.upgradeUi.retrying = false; app.upgradeUi.lockUntil = now + 180; app.upgradeUi.rerollLockUntil = now + 250; }
}
function skipUpgradeRuntime(app: any): void {
  const s = app.snap; if (!s || s.status !== 'upgrade' || !app.sim) return; const now = performance.now(); const u = app.upgradeUi; if (u && (now < (u.lockUntil ?? 0) || u.retrying)) return;
  const have = Number(s.player?.resources?.skip ?? 0); if (have <= 0) { app.toastShow(tr('upgrade.skip_empty', '跳过次数不足')); try { app.audio.emit('UI_ERROR'); } catch { /* */ } return; }
  if (u) u.lockUntil = now + 180;
  try { app.sim.skip(); } catch (e) { app.toastShow('跳过失败：' + (e instanceof Error ? e.message : String(e))); refreshRun(app, now); return; }
  if (app.runStats) app.runStats.resourceUsed.skip = (app.runStats.resourceUsed.skip ?? 0) + 1;
  markUpgradeTutorial(app); try { app.audio.emit('LVL_SKIP'); } catch { /* */ }
  refreshRun(app, now);
  if (app.upgradeUi) app.upgradeUi.lockUntil = now + 180;
}
function banishUpgradeRuntime(app: any, key: string, _index: number): void {
  const s = app.snap; if (!s || s.status !== 'upgrade' || !app.sim) return; const now = performance.now(); const u = app.upgradeUi; if (u && now < (u.lockUntil ?? 0)) return;
  const card = (s.cards ?? []).find((c: any) => c.key === key); if (!card) return;
  const have = Number(s.player?.resources?.banish ?? 0);
  if (have <= 0) { app.toastShow(tr('upgrade.banish_empty', '放逐次数不足')); try { app.audio.emit('UI_ERROR'); } catch { /* */ } return; }
  if (card.kind !== 'weapon' && card.kind !== 'passive') { app.toastShow(tr('upgrade.banish_fallback', '兜底牌不可放逐')); try { app.audio.emit('UI_ERROR'); } catch { /* */ } return; }
  if (u) u.lockUntil = now + 180;
  try { app.sim.banish(key); } catch (e) { app.toastShow('放逐失败：' + (e instanceof Error ? e.message : String(e))); return; }
  if (app.runStats) app.runStats.resourceUsed.banish = (app.runStats.resourceUsed.banish ?? 0) + 1;
  markUpgradeTutorial(app); try { app.audio.emit('LVL_BANISH'); } catch { /* */ }
  refreshRun(app, now);
  if (app.upgradeUi) app.upgradeUi.lockUntil = now + 180;
}
function confirmChestOnceRuntime(app: any): void {
  const s = app.snap; if (!s || s.status !== 'chest' || !app.sim) return; const now = performance.now(); const c = app.chestUi; if (!c || c.confirming || now < (c.confirmLockUntil ?? 0) || now < (c.lockUntil ?? 0)) return;
  c.confirming = true;
  try { app.sim.confirmChest(); } catch (e) { c.confirming = false; app.toastShow('确认失败：' + (e instanceof Error ? e.message : String(e))); return; }
  try { app.audio.emit('UI_CONFIRM'); } catch { /* */ }
  refreshRun(app, now);
  if (app.chestUi === c) c.confirming = false;
}

// ---------- permanent growth actions (account commands + MD02 confirmation) ----------
function upgradeStateOf(snap: any, id: string): { level: number; enabled: boolean; paid: number; tierEnabled: Record<string, boolean> } {
  const st = snap.upgrades?.[id]; return { level: Math.max(0, Number(st?.level ?? 0) || 0), enabled: st?.enabled !== false, paid: Math.max(0, Number(st?.paid ?? 0) || 0), tierEnabled: { ...(st?.tierEnabled ?? {}) } };
}
function requestUpgradeBuyRuntime(app: any, id: string): void {
  const cfg = app.upgradeCfg(id); if (!cfg) return; const snap = app.snapshot; const st = upgradeStateOf(snap, id); const max = vm.upgradeMaxLevel(id);
  if (st.level >= max) { app.toastShow(tr('growth.maxed', '已满级')); return; }
  const price = vm.upgradeNextCost(id, st.level); if (price === null) { app.toastShow(tr('growth.maxed', '已满级')); return; }
  const gold = Math.max(0, Number(snap.gold ?? 0)); const shortfall = Math.max(0, price - gold);
  if (shortfall > 0) { app.toastShow(tr('growth.no_gold', '金币不足，还差 ') + fmtInt(shortfall) + tr('growth.gold_unit', ' 金币')); try { app.audio.emit('UI_ERROR'); } catch { /* */ } return; }
  const nm = upgradeName(id);
  app.openModal('MD02', 'upgrade_buy', { upgradeId: id, cost: price, level: st.level + 1, title: tr('growth.confirm_buy_title', '确认购买强化'), body: nm + '：' + tr('growth.buy_level', '购买第 ') + (st.level + 1) + tr('growth.buy_level_cost', ' 级 · ') + fmtInt(price) + tr('growth.gold_unit', ' 金币') + '？' + tr('growth.buy_note', '购买后立即扣款，下一局生效。'), confirmLabel: tr('growth.confirm_buy', '确认购买') });
}
function confirmUpgradeBuyRuntime(app: any, data: any): void {
  const id = String(data?.upgradeId ?? ''); const cfg = app.upgradeCfg(id); if (!cfg) { app.closeModal(); return; }
  const snap = app.snapshot; const st = upgradeStateOf(snap, id); const max = vm.upgradeMaxLevel(id); const price = vm.upgradeNextCost(id, st.level);
  if (st.level >= max || price === null) { app.closeModal(); app.toastShow(tr('growth.changed', '状态已更新，请重试')); return; }
  if (Number(snap.gold ?? 0) < price) { app.closeModal(); app.toastShow(tr('growth.no_gold', '金币不足，还差 ') + fmtInt(price - Number(snap.gold ?? 0)) + tr('growth.gold_unit', ' 金币')); try { app.audio.emit('UI_ERROR'); } catch { /* */ } return; }
  const res = app.backend.submit([{ type: 'PURCHASE_UPGRADE', upgradeId: id, level: st.level + 1, cost: price }]);
  if (!res.ok) { app.toastShow(res.message || tr('growth.changed', '状态已更新，请重试')); try { app.audio.emit('UI_ERROR'); } catch { /* */ } app.closeModal(); return; }
  app.closeModal(); app.toastShow(tr('growth.buy_success', '购买成功，下一局生效')); try { app.audio.emit('UI_PURCHASE'); } catch { /* */ }
}
function confirmUpgradeRefundRuntime(app: any, data: any): void {
  const id = String(data?.upgradeId ?? ''); const snap = app.snapshot; const st = upgradeStateOf(snap, id); if (st.level <= 0) { app.closeModal(); app.toastShow(tr('growth.changed', '状态已更新，请重试')); return; }
  const res = app.backend.submit([{ type: 'REFUND_UPGRADE', upgradeId: id }]);
  if (!res.ok) { app.toastShow(res.message || tr('growth.changed', '状态已更新，请重试')); try { app.audio.emit('UI_ERROR'); } catch { /* */ } app.closeModal(); return; }
  app.closeModal(); app.toastShow(tr('growth.refund_success', '已退款，金币立即到账')); try { app.audio.emit('UI_PURCHASE'); } catch { /* */ }
}
function applyUpgradeToggleRuntime(app: any, id: string, enabled: boolean, fromModal: boolean): void {
  const snap = app.snapshot; const st = upgradeStateOf(snap, id); if (st.level <= 0) { app.toastShow(tr('growth.changed', '状态已更新，请重试')); return; }
  const res = app.backend.submit([{ type: 'SET_UPGRADE_ENABLED', upgradeId: id, enabled }]);
  if (!res.ok) { app.toastShow(res.message || tr('growth.changed', '状态已更新，请重试')); try { app.audio.emit('UI_ERROR'); } catch { /* */ } return; }
  if (fromModal) app.closeModal(); app.toastShow(enabled ? tr('growth.toggle_on_toast', '已开启，下一局生效') : tr('growth.toggle_off_toast', '已关闭，下一局生效')); try { app.audio.emit('UI_TOGGLE', { on: enabled }); } catch { /* */ }
}
function requestUpgradeToggleRuntime(app: any, id: string): void {
  const cfg = app.upgradeCfg(id); if (!cfg) return; if (cfg.per_tier_toggle) { app.toastShow(tr('growth.changed', '状态已更新，请重试')); return; } const st = upgradeStateOf(app.snapshot, id); if (st.level <= 0) return;
  if (st.enabled === false) { applyUpgradeToggleRuntime(app, id, true, false); return; }
  app.openModal('MD02', 'upgrade_toggle_off', { upgradeId: id, title: tr('growth.confirm_toggle_title', '确认关闭强化'), body: upgradeName(id) + '：' + tr('growth.toggle_off_body', '关闭后该强化在下一局不再生效，可随时重新开启；关闭不会退款。'), confirmLabel: tr('growth.confirm_toggle', '确认关闭') });
}
function tierActive(st: { tierEnabled: Record<string, boolean> }, tier: number): boolean { const a = st.tierEnabled[String(tier)]; const b = st.tierEnabled[tier as any]; return a !== false && b !== false; }
function applyUpgradeTierToggleRuntime(app: any, id: string, tier: number, enabled: boolean, fromModal: boolean): void {
  const snap = app.snapshot; const st = upgradeStateOf(snap, id); if (st.level < tier) { app.toastShow(tr('growth.changed', '状态已更新，请重试')); return; }
  const res = app.backend.submit([{ type: 'SET_UPGRADE_TIER_ENABLED', upgradeId: id, tier, enabled }]);
  if (!res.ok) { app.toastShow(res.message || tr('growth.changed', '状态已更新，请重试')); try { app.audio.emit('UI_ERROR'); } catch { /* */ } return; }
  if (fromModal) app.closeModal(); app.toastShow(enabled ? tr('growth.tier_on_toast', '已开启第 ') + tier + tr('growth.tier_on_suffix', ' 级，下一局生效') : tr('growth.tier_off_toast', '已关闭第 ') + tier + tr('growth.tier_off_suffix', ' 级，下一局生效')); try { app.audio.emit('UI_TOGGLE', { on: enabled }); } catch { /* */ }
}
function requestUpgradeTierToggleRuntime(app: any, id: string, tier: number): void {
  const st = upgradeStateOf(app.snapshot, id); if (st.level < tier) { app.toastShow(tr('growth.tier_not_bought', '尚未购买该等级')); return; }
  if (!tierActive(st, tier)) { applyUpgradeTierToggleRuntime(app, id, tier, true, false); return; }
  app.openModal('MD02', 'upgrade_tier_off', { upgradeId: id, tier, title: tr('growth.confirm_tier_title', '确认关闭该级效果'), body: upgradeName(id) + tr('growth.tier_label_mid', ' · 第 ') + tier + tr('growth.tier_off_body', ' 级：关闭后下一局起该级诅咒与收益加成一并停用，可随时重新开启；不会退款。'), confirmLabel: tr('growth.confirm_toggle', '确认关闭') });
}
function playAgainFromSettlementRuntime(app: any): void {
  const cur = app.settlement ?? app.snap?.result; const stageId = String(cur?.stageId ?? app.runStageId ?? 'S01'); const heroId = String(cur?.heroId ?? app.runHeroId ?? 'C01');
  app.audio.emit('UI_CONFIRM'); app.settlement = null; app.settlementResultKey = '';
  app.router.reset([{ ui: 'UI03' }, { ui: 'UI04' }, { ui: 'UI05' }, { ui: 'UI12', params: { stageId, heroId, origin: 'again' } }]);
  app.startLoadingRun(stageId, heroId, 'again'); app.afterRouteChange();
}
