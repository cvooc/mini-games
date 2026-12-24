import { describe, expect, it } from 'vitest';
import { createRunSimulation, createSimContent } from '../../../cocos/time-survival/assets/scripts/core/sim/index';
import { GAME_DATA } from '../../../cocos/time-survival/assets/scripts/data/gameData';
import { getMetaRuntime } from '../../../cocos/time-survival/assets/scripts/app/metaAuthority';
import { chooseAim, chooseBattleMove, chooseUpgrade, headingStaysOnWalkable, hpRatioOf, quantizeDir8, type WalkRect } from '../../autoplay/policy';
import { solidHeadingAllowed, solidObstaclesFromSimObstacles } from '../../autoplay/solids';
import type { BattleObservation, Vec2 } from '../../autoplay/types';

// Diagnostic policy evaluation only: uses the public createRunSimulation API, never browser/dev hooks.
// It is NOT browser acceptance evidence. Production content, canonical C01 starting attributes and a
// fresh account's zero resource caps mirror app/flows.ts. Candidate terrain validity is always enabled
// here for policy comparison; the real-browser driver accepts the same rects explicitly via walkRects.
type PickupCounter = { item01: number; item02: number; item03: number; item04: number; item05: number; item06: number; xp: number };
interface SimMetrics { seed: number; outcome: string; time: number; hp: number; kills: number; level: number; weapons: string[]; passives: string[]; upgrades: string[]; modes: Record<string, number>; minHp: number; lowHpFrom: number | null; xpAtEnd: number; pickupsEnd: number; pickupsByKindEnd: Record<string, number>; xpUncollectedEnd: number; heals: number; healEvents: string[]; damageTaken: number; hitEvents: string[]; collected: PickupCounter; aimTicks: number; aimReasons: Record<string, number>; consecutiveFleeMax: number; milestones: string[]; chestsOpened: string[]; chestsEnd: string[]; solids: number; solidBlockedRows: number; solidFallbackTicks: number; stuckTicks: number; maxConsecutiveStuckTicks: number; stuckEpisodes: string[] }

function emptyPickups(): PickupCounter { return { item01: 0, item02: 0, item03: 0, item04: 0, item05: 0, item06: 0, xp: 0 }; }

let productionContent: ReturnType<typeof createSimContent> | null = null;
function gameContent(): ReturnType<typeof createSimContent> {
  if (!productionContent) {
    productionContent = createSimContent({
      heroes: GAME_DATA.heroes?.heroes ?? [], weapons: GAME_DATA.weapons?.weapons ?? [],
      passives: [...(GAME_DATA.passives?.passives ?? []), ...(GAME_DATA.passives?.exclusive_passives ?? [])],
      enemies: [...(GAME_DATA.enemies?.enemies ?? []), ...(GAME_DATA.enemies?.elites ?? []), ...(GAME_DATA.enemies?.bosses ?? [])],
      stages: GAME_DATA.stages?.stages ?? [], maps: GAME_DATA.maps?.maps ?? [], items: GAME_DATA.items ?? {},
    });
  }
  return productionContent;
}

function runPolicy(seed: number, maxSeconds = 610, trace = false): SimMetrics {
  const meta = getMetaRuntime();
  const defaults = meta.accountDefaults();
  const freshAccount = { upgrades: {}, achievements: {}, ownedWeaponIds: [], ownedHeroIds: [], unlockedWeaponIds: (defaults.starterWeaponIds ?? []).slice(), unlockedStageIds: (defaults.starterStageIds ?? []).slice() } as any;
  const startingAttributes = meta.startingAttributesFor(freshAccount, 'C01');
  const caps = meta.runInitResources(freshAccount).resources;
  const resources = { reroll: caps.RES_REROLL, skip: caps.RES_SKIP, banish: caps.RES_BANISH };
  if (trace) console.log('SIM_META_START ' + JSON.stringify({ hp: startingAttributes.ATTR_MAX_HP, might: startingAttributes.ATTR_MIGHT, cooldown: startingAttributes.ATTR_COOLDOWN, move: startingAttributes.ATTR_MOVE_SPEED, pickup: startingAttributes.ATTR_PICKUP_RADIUS, unlocked: freshAccount.unlockedWeaponIds, resources }));
  const sim = createRunSimulation({ seed, stageId: 'S01', heroId: 'C01', content: gameContent(), startingAttributes, resources, unlockedWeapons: freshAccount.unlockedWeaponIds, startingWeapon: 'W01' });
  let obs = sim.snapshot();
  // Static map layout only. No runtime state is written: the policy respects the same walkable union
  // that the production simulation uses (the old builtin fallback had only a rectangular arena).
  const walkRects: readonly WalkRect[] = ((gameContent() as any).maps?.M01?.walkableRects ?? []) as WalkRect[];
  // Explicit production solid geometry: runtime-centre rectangles/circle from the same map that
  // createRunSimulation consumed. Snapshot views omit the solid flag, so the static map is used.
  const solidObstacles = solidObstaclesFromSimObstacles((gameContent() as any).maps?.M01?.obstacles);
  if (trace) console.log('SIM_TERRAIN rects=' + JSON.stringify(walkRects) + ' solids=' + solidObstacles.length + ' ' + JSON.stringify(solidObstacles));
  const holdTicks = 4; // the driver refreshes its real joystick at ~65ms; 4 fixed ticks ~=66.7ms
  let anchor: Vec2 | null = null, prevDir: Vec2 | null = null, mode = 'orbit';
  const modes: Record<string, number> = {}, upgrades: string[] = [], aimReasons: Record<string, number> = {};
  let minHp = obs.player.hp, lowHpFrom: number | null = null, heals = 0, damageTaken = 0, lastHp = minHp, aimTicks = 0;
  const healEvents: string[] = [], hitEvents: string[] = [], chestsOpened: string[] = [];
  const collected = emptyPickups(), milestones: string[] = [];
  let fleeRun = 0, fleeMax = 0, ticks = 0, nextMilestone = 15;
  let dir: Vec2 = { x: 1, y: 0 };
  let solidBlockedRows = 0, solidFallbackTicks = 0;
  // Motion feedback: a tick is stuck when nonzero real joystick input yields <25% of the nominal
  // 160px/s displacement. Contiguous stuck runs expose wall pinning regardless of its cause.
  const nominalTickMove = 160 / 60, stuckThreshold = nominalTickMove * 0.25;
  let stuckTicks = 0, maxConsecutiveStuckTicks = 0, stuckRun = 0, stuckRunPos: Vec2 | null = null;
  const stuckEpisodes: string[] = [];
  while (ticks < maxSeconds * 60) {
    obs = sim.snapshot();
    const view = obs as unknown as BattleObservation;
    if (obs.status === 'victory' || obs.status === 'failed') break;
    if (obs.status === 'dead-offer') { sim.giveUpDeathOffer(); continue; } // never auto-revive, even offline
    if (obs.status === 'chest') { sim.confirmChest(); continue; }
    if (obs.status === 'upgrade') {
      const pick = chooseUpgrade(obs.cards, { hpRatio: hpRatioOf(view), weaponCount: obs.player.weapons.length, passiveCount: obs.player.passives.length, weaponIds: obs.player.weapons.map(w => w.id) });
      if (!pick) throw new Error('upgrade without candidates');
      upgrades.push(obs.time.toFixed(1) + ':' + pick.card.itemId + (pick.card.tag === 'new' ? '*' : '+') + '(' + pick.score + ',' + pick.reason + ')');
      sim.chooseCard(pick.key);
      continue;
    }
    if (ticks % holdTicks === 0) {
      if (!anchor) anchor = { x: obs.player.x, y: obs.player.y };
      const dec = chooseBattleMove(view, { anchor, homeRadius: 230, prevDir, orbitSign: 1, walkRects, solidObstacles, onScored: rows => {
        let blocked = 0, open = 0;
        for (const row of rows) {
          if (row.terrainBlocked) continue;
          if (row.solidBlocked) blocked++; else open++;
        }
        solidBlockedRows += blocked;
        if (blocked > 0 && open === 0) solidFallbackTicks++;
      } });
      const aim = chooseAim(view, {});
      const aimKey = aim.active ? 'active:' + (aim.weaponId ?? 'unknown') : aim.reason;
      aimReasons[aimKey] = (aimReasons[aimKey] ?? 0) + 1;
      // Current production policy: directional facing only while already safely orbiting or approaching a chest.
      const aimDir = aim.active ? quantizeDir8(aim.dir) : null;
      const aimOnTerrain = aimDir !== null && headingStaysOnWalkable(obs.player.x, obs.player.y, aimDir, 160, walkRects);
      const aimClearOfSolids = aimDir !== null && solidHeadingAllowed(obs.player, aimDir, solidObstacles, { bodyRadius: obs.player.radius ?? 14 });
      // An aim heading replaces movement for the held interval; it must obey the same fixed-world travel gates.
      const mayAim = aim.active && aimDir !== null && aimOnTerrain && aimClearOfSolids && hpRatioOf(view) > 0 && (dec.mode === 'orbit' || dec.mode === 'chest');
      const chosenMode = mayAim ? 'aim' : dec.mode;
      if (mayAim) { dir = aimDir!; aimTicks++; } else dir = quantizeDir8({ x: dec.x, y: dec.y });
      prevDir = { ...dir }; mode = chosenMode;
      modes[mode] = (modes[mode] ?? 0) + 1;
      if (mode === 'flee' || mode === 'retreat') { fleeRun++; fleeMax = Math.max(fleeMax, fleeRun); } else fleeRun = 0;
    }
    const beforeTick = obs.player;
    sim.tick(dir); ticks++;
    const now = sim.snapshot();
    const tickMove = Math.hypot(now.player.x - beforeTick.x, now.player.y - beforeTick.y);
    const stalledThisTick = now.status === 'running' && now.player.hp > 0 && tickMove < stuckThreshold;
    if (stalledThisTick) {
      if (stuckRun === 0) stuckRunPos = { x: beforeTick.x, y: beforeTick.y };
      stuckRun++; stuckTicks++; if (stuckRun > maxConsecutiveStuckTicks) maxConsecutiveStuckTicks = stuckRun;
    } else if (stuckRun > 0) {
      if (stuckRun >= 2) stuckEpisodes.push('t' + (now.time - stuckRun / 60).toFixed(2) + '-' + now.time.toFixed(2) + ' ticks=' + stuckRun + ' pos=(' + stuckRunPos!.x.toFixed(1) + ',' + stuckRunPos!.y.toFixed(1) + ')');
      stuckRun = 0;
    }
    if (now.player.hp < lastHp - 1e-6) damageTaken += lastHp - now.player.hp;
    if (now.player.hp > lastHp + 1e-6) heals += now.player.hp - lastHp;
    for (const ev of now.events) {
      if (ev.type === 'player-hit') hitEvents.push('t' + now.time.toFixed(2) + ' dmg' + (ev.amount ?? 0) + ' hp=' + now.player.hp.toFixed(0) + ' pos=(' + now.player.x.toFixed(0) + ',' + now.player.y.toFixed(0) + ')');
      else if (ev.type === 'heal') healEvents.push('t' + now.time.toFixed(2) + ' heal' + (ev.amount ?? 0) + ' hp=' + now.player.hp.toFixed(0));
      else if (ev.type === 'stage-event' && (ev.key ?? '').startsWith('mercy')) healEvents.push('t' + now.time.toFixed(2) + ' mercy-spawn hp=' + now.player.hp.toFixed(0));
      else if (ev.type === 'chest') chestsOpened.push('t' + now.time.toFixed(2) + ' ' + (ev.key ?? '?') + ' rewards=' + (ev.amount ?? 0));
      else if (ev.type === 'pickup') {
        const key = ev.key ?? '';
        if (key === 'ITEM01') { collected.item01++; collected.xp += ev.amount ?? 0; } else if (key === 'ITEM02') collected.item02++; else if (key === 'ITEM03') collected.item03++; else if (key === 'ITEM04') collected.item04++; else if (key === 'ITEM05') collected.item05++; else if (key === 'ITEM06') collected.item06++;
      }
    }
    lastHp = now.player.hp; minHp = Math.min(minHp, now.player.hp);
    if (lowHpFrom === null && now.player.hp / now.player.maxHp < 0.48) lowHpFrom = now.time;
    if (now.time >= nextMilestone) {
      const line = 't' + nextMilestone + ' hp' + now.player.hp.toFixed(0) + ' lv' + now.player.level + ' k' + now.player.kills + ' en' + now.enemies.length + ' ' + now.player.weapons.map(w => w.id + ':' + w.level).join('/') + ' ' + mode;
      milestones.push(line); if (trace) console.log('SIM_TICK ' + line); nextMilestone += 15;
    }
  }
  const result = sim.snapshot();
  const pickupsByKindEnd: Record<string, number> = {};
  for (const q of result.pickups) pickupsByKindEnd[q.typeId] = (pickupsByKindEnd[q.typeId] ?? 0) + 1;
  if (stuckRun >= 2) stuckEpisodes.push('t' + (result.time - stuckRun / 60).toFixed(2) + '-' + result.time.toFixed(2) + ' ticks=' + stuckRun + ' pos=(' + stuckRunPos!.x.toFixed(1) + ',' + stuckRunPos!.y.toFixed(1) + ')');
  if (trace) console.log('SIM_SOLIDS_RUN solids=' + solidObstacles.length + ' solidBlockedRows=' + solidBlockedRows + ' fallbackTicks=' + solidFallbackTicks + ' stuckTicks=' + stuckTicks + ' maxConsecutive=' + maxConsecutiveStuckTicks + ' stuckEpisodes=' + JSON.stringify(stuckEpisodes));
  return { seed, outcome: result.status, time: result.time, hp: result.player.hp, kills: result.player.kills, level: result.player.level, weapons: result.player.weapons.map(w => w.id + ':' + w.level), passives: result.player.passives.map(p => p.id + ':' + p.level), upgrades, modes, minHp, lowHpFrom, xpAtEnd: result.player.xp, pickupsEnd: result.pickups.length, pickupsByKindEnd, xpUncollectedEnd: collected.xp, heals, healEvents, damageTaken, hitEvents, collected, aimTicks, aimReasons, consecutiveFleeMax: fleeMax, milestones, chestsOpened, chestsEnd: result.chests.filter(c => !c.opened).map(c => c.kind + '@' + c.x.toFixed(0) + ',' + c.y.toFixed(0)), solids: solidObstacles.length, solidBlockedRows, solidFallbackTicks, stuckTicks, maxConsecutiveStuckTicks, stuckEpisodes };
}

describe('offline policy evaluation (diagnostic only, public simulation API)', () => {
  it('replays the production candidate without browser hooks', () => {
    const seed = Number(process.env.AUTOPLAY_SIM_SEED || 20261223);
    const seconds = Number(process.env.AUTOPLAY_SIM_SECONDS || 610);
    const trace = process.env.AUTOPLAY_SIM_TRACE === '1';
    const sweep = (process.env.AUTOPLAY_SIM_SWEEP || '').split(',').filter(Boolean).map(Number);
    if (sweep.length > 0) {
      for (const s of sweep) {
        const m = runPolicy(s, seconds);
        console.log('POLICY_SIM_SWEEP ' + JSON.stringify(m));
      }
      return;
    }
    const m = runPolicy(seed, seconds, trace);
    console.log('POLICY_SIM_RESULT ' + JSON.stringify(m));
    expect(m.time).toBeGreaterThan(0);
  }, 300000);
});
