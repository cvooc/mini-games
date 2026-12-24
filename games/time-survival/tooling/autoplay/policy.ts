/**
 * Pure decision policies for the real-browser autoplay driver.
 * No DOM, Playwright or runtime dependencies, so everything here is unit-testable.
 */
import type { BattleObservation, ObservedCard, ObservedEnemy, Vec2 } from './types';
import { solidHeadingClearance, solidHeadingAllowed, type SolidObstacle } from './solids';

export type MoveMode = 'flee' | 'kite' | 'hunt' | 'pickup' | 'chest' | 'roam' | 'wall' | 'orbit' | 'retreat';

export interface MoveDecision extends Vec2 {
  /** Desired world-space movement direction (unit length), or 0,0 when nothing to do. */
  mode: MoveMode;
  reason: string;
  score: number;
  /** Diagnostics: nearest enemy clearance (surface-to-surface) before moving, if any. */
  nearestClearance: number | null;
}

export interface MoveOptions {
  /** How far ahead to evaluate candidate positions (world units). */
  lookahead?: number;
  /** Speed multiplier used for enemy interception prediction (seconds of enemy travel). */
  enemyPredictionSeconds?: number;
  /** Online collision samples learned by the driver from real movement feedback. */
  contacts?: NavContact[];
  /** Wall-clock milliseconds for contact expiry (defaults to Date.now()). */
  nowMs?: number;
  contactTtlMs?: number;
}

/** A locally observed blocking plane learned from real player displacement, not from map internals. */
export interface NavContact {
  /** Contact point on the blocking surface. */
  x: number; y: number;
  /** Outward normal (away from the walkable space, into the obstacle/wall). */
  nx: number; ny: number;
  /** Wall-clock timestamp when observed. */
  at: number;
}

/**
 * Penalty for steering beyond a recently contacted blocking plane. Tangential motion along the
 * plane stays free, which lets the driver slide around corners and out of dead ends. Purely
 * observation-driven: no map or runtime internals are read.
 */
export function wallRiskAt(point: Vec2, contacts: NavContact[] | undefined, nowMs: number, ttlMs = 15000, tangentialRange = 150): number {
  if (!contacts || contacts.length === 0) return 0;
  let risk = 0;
  for (const c of contacts) {
    if (!finite(c.x) || !finite(c.y) || !finite(c.nx) || !finite(c.ny)) continue;
    const age = nowMs - c.at;
    if (age < 0 || age > ttlMs) continue;
    const rx = point.x - c.x, ry = point.y - c.y;
    const ahead = rx * c.nx + ry * c.ny;
    if (ahead <= -12) continue;
    const along = Math.abs(rx * -c.ny + ry * c.nx);
    if (along > tangentialRange) continue;
    const decay = Math.max(0.35, 1 - age / ttlMs);
    const plane = Math.max(0, ahead + 12) * 9;
    const lateral = 90 * Math.max(0, 1 - along / tangentialRange);
    risk += (plane + lateral) * decay;
  }
  return risk;
}

export interface WallHeadingGuardOptions {
  /** Contacts older than this are ignored (same freshness window as soft wall risk). */
  ttlMs?: number;
  /** Local tangential support around each observed contact; unlike a full map plane this is finite. */
  lateralRange?: number;
  /** How far ahead a heading is predicted before it would touch the blocking plane. */
  lookaheadSeconds?: number;
  /** Normal components below this are sliding/tangent motion, not pushing into the obstacle. */
  minIntoNormal?: number;
}

/**
 * Hard local obstacle guard for a joystick heading. A contact records where the player's centre
 * was actually stopped, plus the observed outward normal. A heading is blocked when it pushes
 * measurably into that normal and would reach the observed blocking plane within the short
 * look-ahead. Tangent/away headings remain free so the controller can slide around corners.
 *
 * This is deliberately observation-only and local (bounded live time and tangential extent); no
 * map polygons or runtime fields are read. Returns the blocking contact, or null when allowed.
 */
export function blockingWallForHeading(
  player: Vec2, dir: Vec2, contacts: NavContact[] | undefined, nowMs: number, radius = 14, options: WallHeadingGuardOptions = {},
): NavContact | null {
  if (!contacts || contacts.length === 0 || !finite(player.x) || !finite(player.y) || !finite(dir.x) || !finite(dir.y)) return null;
  const dl = Math.hypot(dir.x, dir.y);
  if (dl < 1e-6) return null;
  const dx = dir.x / dl, dy = dir.y / dl;
  const speed = 160;
  const ttl = finite(options.ttlMs) ? options.ttlMs! : 15000;
  const lateralRange = finite(options.lateralRange) ? options.lateralRange! : 260;
  const lookahead = finite(options.lookaheadSeconds) ? options.lookaheadSeconds! : 0.40;
  const minInto = finite(options.minIntoNormal) ? options.minIntoNormal! : 0.12;
  const pad = finite(radius) ? Math.max(10, radius) : 14;
  for (const c of contacts) {
    if (!finite(c.x) || !finite(c.y) || !finite(c.nx) || !finite(c.ny)) continue;
    const nl = Math.hypot(c.nx, c.ny);
    if (nl < 1e-6) continue;
    const age = nowMs - c.at;
    if (age < 0 || age > ttl) continue;
    const nx = c.nx / nl, ny = c.ny / nl;
    const into = dx * nx + dy * ny;
    if (into <= minInto) continue;
    const rx = player.x - c.x, ry = player.y - c.y;
    const alongNormal = rx * nx + ry * ny;
    const alongTangent = Math.abs(rx * -ny + ry * nx);
    if (alongTangent > lateralRange) continue;
    // The recorded centre lay at alongNormal = -pad. Predict closing the gap along the normal;
    // any measurable inward push from contact immediately counts, regardless of decay.
    const predicted = alongNormal + speed * lookahead * into;
    if (predicted > -pad + 0.5) return c;
  }
  return null;
}

const DIRS16: Vec2[] = Array.from({ length: 16 }, (_, i) => {
  const a = (i / 16) * Math.PI * 2;
  return { x: Math.cos(a), y: Math.sin(a) };
});

function clamp(n: number, lo: number, hi: number): number { return Math.max(lo, Math.min(hi, n)); }
function finite(n: unknown): n is number { return typeof n === 'number' && Number.isFinite(n); }

export function hpRatioOf(obs: BattleObservation | null | undefined): number {
  const p = obs?.player;
  if (!p || !finite(p.maxHp) || p.maxHp <= 0) return 1;
  return clamp((finite(p.hp) ? p.hp : p.maxHp) / p.maxHp, 0, 1);
}

interface RiskContext {
  playerRadius: number;
  playerHpRatio: number;
  enemies: ObservedEnemy[];
  riskScale: number;
  predictionSeconds: number;
  avoidEnemyCount?: number;
}

function enemyWeight(e: ObservedEnemy): number {
  let w = e.category === 'boss' ? 1.7 : e.category === 'elite' ? 1.35 : 1;
  if (e.enhanced) w *= 1.15;
  if (Array.isArray(e.statuses) && e.statuses.includes('charging')) w *= 1.4;
  return w;
}

/** Risk of standing/moving at a world point. Higher = more dangerous. */
export function enemyRiskAt(point: Vec2, ctx: RiskContext): number {
  let risk = 0;
  const pr = Math.max(0, ctx.playerRadius);
  for (const e of ctx.enemies) {
    if (!finite(e.x) || !finite(e.y)) continue;
    const er = Math.max(0, finite(e.radius) ? e.radius : 12);
    const buffer = er + pr;
    let dx = point.x - e.x, dy = point.y - e.y;
    let dist = Math.hypot(dx, dy);
    const clearanceNow = dist - buffer;
    // Predict a homing enemy intercepting the candidate point.
    const speed = finite(e.speed) ? Math.max(0, e.speed) : 0;
    let px = e.x, py = e.y;
    if (speed > 0 && dist > 1e-6) {
      const travel = Math.min(dist, speed * ctx.predictionSeconds);
      px += (dx / dist) * travel;
      py += (dy / dist) * travel;
    }
    dx = point.x - px; dy = point.y - py; dist = Math.hypot(dx, dy);
    const clearancePred = dist - buffer;
    const w = enemyWeight(e) * ctx.riskScale;
    const nowTerm = 120 * Math.exp(-Math.max(0, clearanceNow) / 55) + (clearanceNow <= 0 ? 480 * w : 0);
    const predTerm = 80 * Math.exp(-Math.max(0, clearancePred) / 50) + (clearancePred <= 0 ? 320 * w : 0);
    risk += w * (nowTerm + predTerm);
  }
  // Hostile telegraph zones: treat their full radius as a danger circle.
  for (const z of ctx.zonesHint ?? []) {
    if (z.owner !== 'enemy') continue;
    const r = Math.max(0, finite(z.radius) ? z.radius : 0) + pr + 18;
    const d = Math.hypot(point.x - z.x, point.y - z.y);
    if (d < r) risk += 220 * ctx.riskScale * (1 - d / Math.max(1, r)) + 80;
  }
  // Enemy projectiles: approximate a short flight ahead along their angle when present.
  for (const p of ctx.projectilesHint ?? []) {
    if (p.owner !== 'enemy') continue;
    const r = Math.max(0, finite(p.radius) ? p.radius : 6) + pr + 16;
    const d0 = Math.hypot(point.x - p.x, point.y - p.y);
    if (d0 < r) risk += 140 * ctx.riskScale * (1 - d0 / Math.max(1, r)) + 40;
    if (finite(p.angle)) {
      const ax = p.x + Math.cos(p.angle) * 120, ay = p.y + Math.sin(p.angle) * 120;
      const d1 = Math.hypot(point.x - ax, point.y - ay);
      if (d1 < r) risk += 90 * ctx.riskScale * (1 - d1 / Math.max(1, r));
    }
  }
  return risk;
}

// The risk context optionally carries zone/projectile hints without widening the public enemy-only signature.
interface RiskContext {
  zonesHint?: {
    owner?: 'player' | 'enemy'; x: number; y: number; radius: number;
  }[];
  projectilesHint?: { owner?: 'player' | 'enemy'; x: number; y: number; radius: number; angle?: number }[];
}

export function pickupWeight(typeId: string, hpRatio: number): number {
  switch (typeId) {
    case 'ITEM03': return hpRatio < 0.8 ? 1.9 : 0.75; // healing
    case 'ITEM01': return 1.15; // experience
    case 'ITEM05': return 1.15; // rare/experience variant
    case 'ITEM04': return 1.0;
    case 'ITEM06': return 0.9;
    case 'ITEM02': return 0.55; // gold
    default: return 0.85;
  }
}

/**
 * Steering policy: sample 16 directions around the player and pick the best trade-off between
 * enemy clearance, pickups, evolution/regular chests, arena bounds and a gentle roam bias.
 * At healthy HP the player orbits at a preferred clearance so auto-weapons stay in range;
 * at low HP the clearance target and risk weight rise sharply (flee/heal priority).
 */
export function chooseMove(obs: BattleObservation | null | undefined, options: MoveOptions = {}): MoveDecision {
  const player = obs?.player;
  if (!player || !finite(player.x) || !finite(player.y)) {
    return { x: 0, y: 0, mode: 'roam', reason: 'no player observation', score: 0, nearestClearance: null };
  }
  const lookahead = options.lookahead ?? 96;
  const hpRatio = hpRatioOf(obs);
  const lowHp = hpRatio < 0.4;
  const midHp = hpRatio < 0.7;
  const playerRadius = Math.max(0, finite(player.radius) ? player.radius : 14);
  const enemies = Array.isArray(obs?.enemies) ? obs!.enemies! : [];
  const pickups = Array.isArray(obs?.pickups) ? obs!.pickups! : [];
  const chests = Array.isArray(obs?.chests) ? obs!.chests! : [];
  const riskScale = lowHp ? 2.4 : hpRatio < 0.6 ? 1.4 : 1;
  const riskCtx: RiskContext = {
    playerRadius, playerHpRatio: hpRatio, enemies, riskScale,
    predictionSeconds: options.enemyPredictionSeconds ?? 0.26,
    zonesHint: Array.isArray(obs?.zones) ? obs!.zones! : [],
    projectilesHint: Array.isArray(obs?.projectiles) ? obs!.projectiles! : [],
  };
  const world = obs?.world && finite(obs.world.width) && finite(obs.world.height) ? obs.world : null;
  const time = finite(obs?.time) ? obs!.time! : 0;
  const nowMs = options.nowMs ?? Date.now();
  const contacts = options.contacts;

  // Nearest enemy clearance at the player's current position.
  let nearestClearance: number | null = null;
  for (const e of enemies) {
    const c = Math.hypot(player.x - e.x, player.y - e.y) - (e.radius + playerRadius);
    if (nearestClearance === null || c < nearestClearance) nearestClearance = c;
  }
  if (lowHp && nearestClearance !== null && nearestClearance < 30) {
    // Extra emergency weight already applied through riskScale; no state needed.
  }

  // Target clearance: while healthy, actively close to just inside the starting fan's reach so it
  // can land hits; when hurt, keep a much wider buffer and disengage.
  const targetClearance = lowHp ? 460 : midHp ? 230 : 92;
  // Seek radius shrinks under threat so the player does not dive into a crowd for loot.
  const seekRadius = lowHp ? 190 : 330;
  const chestRadius = 520;

  // Gentle roam target around the arena center to break ties and avoid idling.
  const center = world ? { x: world.width / 2, y: world.height / 2 } : { x: player.x, y: player.y };
  const roamR = world ? Math.min(world.width, world.height) * 0.28 : 0;
  const roamTarget = { x: center.x + Math.cos(time * 0.11) * roamR, y: center.y + Math.sin(time * 0.11) * roamR };
  let rdx = roamTarget.x - player.x, rdy = roamTarget.y - player.y;
  const rlen = Math.hypot(rdx, rdy);
  if (rlen > 1e-6) { rdx /= rlen; rdy /= rlen; } else { rdx = Math.cos(time * 0.3); rdy = Math.sin(time * 0.3); }

  let best: { dir: Vec2; score: number; mode: MoveMode; reason: string } | null = null;
  const margin = 96;
  for (const dir of DIRS16) {
    const cand = { x: player.x + dir.x * lookahead, y: player.y + dir.y * lookahead };
    const mid = { x: player.x + dir.x * lookahead * 0.5, y: player.y + dir.y * lookahead * 0.5 };
    const risk = enemyRiskAt(cand, riskCtx) + 0.45 * enemyRiskAt(mid, riskCtx);
    const wall = wallRiskAt(cand, contacts, nowMs, options.contactTtlMs) + 0.5 * wallRiskAt(mid, contacts, nowMs, options.contactTtlMs);
    // Safety factor dampens loot greed when the candidate is exposed.
    const safe = 180 / (180 + risk);

    // Engagement pull: drift back toward the nearest enemy only while at a healthy distance.
    let engage = 0;
    if (!lowHp && enemies.length > 0) {
      let minClear = Infinity;
      for (const e of enemies) {
        const c = Math.hypot(cand.x - e.x, cand.y - e.y) - (e.radius + playerRadius);
        if (c < minClear) minClear = c;
      }
      // Healthy: a firm closing pull beats passive drift and keeps enemies in fan range instead of
      // running to a wall forever. Hurt: only the gentler closing pull above applies.
      if (minClear > targetClearance) {
        const slope = hpRatio >= 0.7 ? 1.45 : 0.55;
        engage = -Math.min(340, slope * (minClear - targetClearance));
      }
      // When already closer than the target, risk handles repulsion; no extra term.
    } else if (lowHp && nearestClearance !== null) {
      // Low health: reward every extra unit of distance from the nearest enemy.
      let minClear = Infinity;
      for (const e of enemies) {
        const c = Math.hypot(cand.x - e.x, cand.y - e.y) - (e.radius + playerRadius);
        if (c < minClear) minClear = c;
      }
      engage = Math.min(60, 0.3 * Math.max(0, minClear - Math.max(0, nearestClearance)));
    }

    // Pickups: prefer healables at low HP; dampened by danger.
    let loot = 0;
    let bestPickupWeight = 0;
    for (const p of pickups) {
      const d = Math.hypot(cand.x - p.x, cand.y - p.y);
      if (d >= seekRadius) continue;
      const w = pickupWeight(p.typeId, hpRatio) * (lowHp && p.typeId !== 'ITEM03' ? 0.45 : 1);
      const g = w * 58 * (1 - d / seekRadius);
      loot += g;
      if (w > bestPickupWeight) bestPickupWeight = w;
    }
    // Chests: CHEST02 evolution chest is highest priority when reasonably safe.
    let chestGain = 0;
    let chestKind = '';
    for (const ch of chests) {
      if (ch.opened) continue;
      const d = Math.hypot(cand.x - ch.x, cand.y - ch.y);
      if (d >= chestRadius) continue;
      const w = ch.kind === 'CHEST02' ? 185 : 90;
      const g = w * (1 - d / chestRadius);
      if (g > chestGain) { chestGain = g; chestKind = ch.kind; }
    }
    const lootTotal = (loot + chestGain) * safe;

    // Arena bounds: stay away from walls so we never get cornered.
    let boundary = 0;
    if (world) {
      if (cand.x < margin) boundary -= (margin - cand.x) / margin * 420;
      if (cand.y < margin) boundary -= (margin - cand.y) / margin * 420;
      if (cand.x > world.width - margin) boundary -= (cand.x - (world.width - margin)) / margin * 420;
      if (cand.y > world.height - margin) boundary -= (cand.y - (world.height - margin)) / margin * 420;
      if (cand.x < 0 || cand.y < 0 || cand.x > world.width || cand.y > world.height) boundary -= 900;
    }

    // Small roam bias keeps us moving at all times; it never overrides threats/loot.
    const roam = 4.5 * (dir.x * rdx + dir.y * rdy);
    // Slight preference for continuing the current movement direction reduces jitter.
    const md = player as { moveDir?: Vec2 };
    const momentum = md.moveDir && finite(md.moveDir.x) && finite(md.moveDir.y) && Math.hypot(md.moveDir.x, md.moveDir.y) > 0.1
      ? 3 * (dir.x * md.moveDir.x + dir.y * md.moveDir.y) : 0;

    const score = -risk - wall + engage + lootTotal + boundary + roam + momentum;
    let mode: MoveMode = 'kite';
    let reason = 'maintain clearance';
    if (chestGain > 0 && chestGain * safe >= 30 && -risk + engage + chestGain * safe + boundary > -risk + engage + boundary) {
      mode = 'chest'; reason = 'approach ' + chestKind + ' chest';
    }
    if (loot > 0 && loot * safe >= 8 && lootTotal >= chestGain * safe) {
      mode = bestPickupWeight >= 1.5 ? 'pickup' : 'pickup';
      reason = bestPickupWeight >= 1.5 ? 'heal pickup + loot' : 'collect pickups';
    }
    if (risk > 55 * riskScale) {
      mode = lowHp ? 'flee' : 'kite';
      reason = lowHp ? 'low hp: maximize enemy clearance' : 'evade nearby enemies';
      if (chestGain * safe > risk * 0.7) { mode = 'chest'; reason = 'grab chest while evading'; }
      else if (loot * safe > risk * 0.7) { mode = 'pickup'; reason = 'grab pickup while evading'; }
    }
    if (!lowHp && !midHp && nearestClearance !== null && nearestClearance > targetClearance && risk < 70) {
      mode = 'hunt'; reason = 'close distance into weapon range';
      if (chestGain * safe > 60) { mode = 'chest'; reason = 'grab nearby chest'; }
      else if (loot * safe > 55) { mode = 'pickup'; reason = 'collect nearby loot while closing'; }
    }
    if (wall > 24 && wall > risk) { mode = 'wall'; reason = 'slide along learned obstacle/wall or step back'; }
    if (risk < 1 && loot === 0 && chestGain === 0) { mode = 'roam'; reason = 'roam toward next contact'; }
    if (!best || score > best.score + 1e-9) best = { dir, score, mode, reason };
  }
  if (!best) return { x: 0, y: 0, mode: 'roam', reason: 'no directions', score: 0, nearestClearance };
  return { x: best.dir.x, y: best.dir.y, mode: best.mode, reason: best.reason, score: Math.round(best.score * 100) / 100, nearestClearance };
}

export interface CardScoreContext {
  hpRatio?: number;
  weaponCount?: number;
  passiveCount?: number;
  /** Ids of weapons currently held, from the public battle observation (used for synergy-aware picks). */
  weaponIds?: string[];
}

export interface ScoredCard {
  index: number;
  key: string;
  score: number;
  reason: string;
  card: ObservedCard;
}

/** Survival-oriented preference for passive cards, grounded in config/passives.json effect attributes (heuristic only). */
const PASSIVE_PREFERENCE: Record<string, number> = {
  P07: 18, // cooldown reduction: more frequent auto attacks + defenses
  P01: 16, // might: faster kills
  P06: 12, // amount + duration
  P03: 10, // area
  P05: 8,  // duration
  P02: 6,  // projectile speed
  P04: 4,  // luck
  P08: 2,  // greed
};

/** Weapons whose projectile/unit count is increased by the quantity stat granted by P06. */
const AMOUNT_SCALING_WEAPONS = new Set([
  'W02', 'W03', 'W04', 'W05', 'W06', 'W08', 'W09', 'W10', 'W11', 'W12', 'W13', 'W14', 'W15', 'W16', 'W17',
]);

export function scoreCard(card: ObservedCard, ctx: CardScoreContext = {}): { score: number; reason: string } {
  const hp = clamp(ctx.hpRatio ?? 1, 0, 1);
  const kind = card.kind;
  const tag = card.tag ?? '';
  if (kind === 'heal') {
    // Healing is the strongest emergency pick, and still fine when scratched.
    if (hp < 0.45) return { score: 165 + (0.45 - hp) * 100, reason: 'emergency heal' };
    if (hp < 0.85) return { score: 118 + (0.85 - hp) * 40, reason: 'sustain heal' };
    return { score: 26, reason: 'minor heal at high hp' };
  }
  if (kind === 'weapon') {
    let s = 74;
    let reason = 'weapon';
    if (tag === 'upgrade') { s += 24; reason = 'weapon level-up (evolution progress)'; }
    else if (tag === 'new') {
      const wc = ctx.weaponCount ?? 0;
      if (wc >= 5) { s -= 12; reason = 'extra weapon with full slots'; }
      else {
        s += 12;
        reason = 'new weapon for more auto dps';
        // Prefer acquiring an independent auto-targeting weapon early over another level of the
        // starting directional fan; W01 only hits where the movement joystick points.
        if ((card.itemId ?? '') !== 'W01' && wc < 3) { s += 20; reason = 'new auto-target weapon early'; }
      }
    }
    if (hp < 0.35) s -= 14; // stay alive first
    return { score: s, reason };
  }
  if (kind === 'passive') {
    const item = card.itemId ?? '';
    let s = 58 + (PASSIVE_PREFERENCE[item] ?? (/^SI/.test(item) ? 8 : 0));
    if (tag === 'upgrade') s += 10;
    // Quantity/duration is an immediate survivability and hit-rate multiplier whenever the current
    // loadout contains weapons whose count scales with quantity (e.g. straight shots and homing bursts).
    if (item === 'P06') {
      const owned = new Set(ctx.weaponIds ?? []);
      let scaling = 0;
      for (const id of owned) if (AMOUNT_SCALING_WEAPONS.has(id)) scaling++;
      if (scaling > 0) { s += 24 + Math.min(2, scaling - 1) * 6; }
      else if (owned.has('W01')) s += 4; // longer swing window
    }
    if (hp < 0.4) s += 6;
    return { score: s, reason: 'passive ' + (item || 'unknown') + ' (' + (tag || 'upgrade') + ')' };
  }
  if (kind === 'gold') {
    return { score: hp < 0.5 ? 8 : 24, reason: 'gold fallback' };
  }
  return { score: 12, reason: 'unknown card fallback' };
}

/** Rank all cards (stable by index) and return the best pick. */
export function rankCards(cards: ObservedCard[], ctx: CardScoreContext = {}): ScoredCard[] {
  return cards.map((card, index) => {
    const { score, reason } = scoreCard(card, ctx);
    return { index, key: card.key, score, reason, card };
  }).sort((a, b) => (b.score - a.score) || (a.index - b.index));
}

export function chooseUpgrade(cards: ObservedCard[], ctx: CardScoreContext = {}): ScoredCard | null {
  const ranked = rankCards(cards, ctx);
  return ranked[0] ?? null;
}

/** Simple hysteresis helper for deciding whether to move the pointer target for a new direction. */
export function shouldRetarget(prev: Vec2 | null, next: Vec2, minAngleRad = 0.2): boolean {
  if (!prev) return true;
  const pl = Math.hypot(prev.x, prev.y), nl = Math.hypot(next.x, next.y);
  if (pl < 1e-6 || nl < 1e-6) return true;
  const dot = clamp((prev.x * next.x + prev.y * next.y) / (pl * nl), -1, 1);
  return Math.acos(dot) >= minAngleRad;
}

export interface AimOptions {
  /** Start steering toward the target this many seconds before the swing readies. */
  leadSeconds?: number;
  /** Maximum center distance for approaching a target before the swing becomes ready. */
  approachRange?: number;
  /** Maximum center distance at which an already-ready swing is worth steering for. */
  strikeRange?: number;
  /** Start aligning the straight-shot weapon this many seconds before its cooldown expires. */
  straightLeadSeconds?: number;
  /** Maximum forward range for straight-shot aim alignment. */
  straightRange?: number;
  contacts?: NavContact[];
  nowMs?: number;
  /** Required predicted body clearance while steering to face a target (px, default 24). */
  safetyMargin?: number;
}

export interface AimDecision {
  active: boolean;
  dir: Vec2;
  targetId?: number;
  dist?: number;
  cooldown?: number;
  /** Which directional weapon this alignment was computed for. */
  weaponId?: string;
  reason: string;
}

/**
 * The starting fan weapon only hits in a frontal 90-degree cone oriented by movement direction.
 * The app quantizes joystick input into eight directions, so aim with the same eight directions.
 * Near swing readiness, face the most rewarding enemy cluster; otherwise keep kiting.
 * This is a pure policy using only the public observation (weapon cooldown / enemy positions).
 */
export function aimHeadingSafe(obs: BattleObservation | null | undefined, dir: Vec2, options: AimOptions = {}): boolean {
  const p = obs?.player;
  if (!p || !finite(p.x) || !finite(p.y) || !finite(dir.x) || !finite(dir.y) || Math.hypot(dir.x, dir.y) < 1e-6) return false;
  const pr = Math.max(0, finite(p.radius) ? p.radius : 14);
  const speed = 160; // actual base walk speed of the browser driver's joystick
  const margin = Math.max(0, finite(options.safetyMargin) ? options.safetyMargin! : 24);
  const enemies = Array.isArray(obs?.enemies) ? obs!.enemies! : [];
  // Only look through the facing lead window. Once the shot is released the bot is free to
  // kite away; a full-horizon test would forbid aiming at every target inside fan range.
  for (const h of [0.08, 0.16, 0.24]) {
    const cx = p.x + dir.x * speed * h, cy = p.y + dir.y * speed * h;
    for (const e of enemies) {
      if (!finite(e.x) || !finite(e.y)) continue;
      const er = Math.max(0, finite(e.radius) ? e.radius : 12);
      let tx = p.x - e.x, ty = p.y - e.y;
      const d = Math.hypot(tx, ty);
      if (d > 1e-6) { tx /= d; ty /= d; } else { tx = 1; ty = 0; }
      let es = Math.max(0, finite(e.speed) ? e.speed : 65);
      const statuses = Array.isArray(e.statuses) ? e.statuses! : [];
      // Chargers become much faster than their listed walk speed once committed; keep a
      // conservative intercept so facing a ready fan never steers into their rush lane.
      if (statuses.includes('charging')) es *= 3.2;
      const travel = Math.min(d, es * h);
      const clearance = Math.hypot(cx - (e.x + tx * travel), cy - (e.y + ty * travel)) - er - pr;
      if (clearance < margin) return false;
    }
    const zones = Array.isArray(obs?.zones) ? obs!.zones! : [];
    for (const z of zones) {
      if (z.owner !== 'enemy' || !finite(z.x) || !finite(z.y) || !finite(z.radius)) continue;
      if (Math.hypot(cx - z.x, cy - z.y) - z.radius - pr < 12) return false;
    }
    const projectiles = Array.isArray(obs?.projectiles) ? obs!.projectiles! : [];
    for (const b of projectiles) {
      if (b.owner !== 'enemy' || !finite(b.x) || !finite(b.y)) continue;
      if (Math.hypot(cx - b.x, cy - b.y) - (finite(b.radius) ? b.radius! : 6) - pr < 12) return false;
    }
  }
  return true;
}

export function chooseAim(obs: BattleObservation | null | undefined, options: AimOptions = {}): AimDecision {
  const p = obs?.player;
  const inactive: AimDecision = { active: false, dir: { x: 0, y: 0 }, reason: 'no directional weapon ready' };
  if (!p || !finite(p.x) || !finite(p.y)) return inactive;
  // Only reserve critical health for pure survival steering; at moderate health the bot still
  // needs its directional starter to land hits, gain XP and earn emergency heal cards.
  if (hpRatioOf(obs) <= 0) return { active: false, dir: { x: 0, y: 0 }, reason: 'dead: no facing needed' };
  const weapons = Array.isArray(p.weapons) ? p.weapons! : [];
  const enemies = Array.isArray(obs?.enemies) ? obs!.enemies! : [];
  const nowMs = options.nowMs ?? Date.now();
  const blocked = (dir: Vec2, probeDist: number): boolean => !!options.contacts && options.contacts.length > 0 &&
    wallRiskAt({ x: p.x + dir.x * probeDist, y: p.y + dir.y * probeDist }, options.contacts, nowMs) > 140;
  const fan = weapons.find(w => w.id === 'W01' && finite(w.cooldown));
  const lead = options.leadSeconds ?? 0.19;
  if (fan && finite(fan.cooldown) && fan.cooldown! <= lead) {
    const strikeRange = options.strikeRange ?? 139;
    const approachRange = options.approachRange ?? 139;
    const limit = fan.cooldown! <= 0.06 ? strikeRange : approachRange;
    // Candidate clusters: an eight-way direction is scored by total enemy weight inside the expected fan.
    let best: { dir: Vec2; target: ObservedEnemy; dist: number; reward: number; hits: number } | null = null;
    for (const target of enemies) {
      if (!finite(target.x) || !finite(target.y)) continue;
      const dx = target.x - p.x, dy = target.y - p.y;
      const d = Math.hypot(dx, dy);
      if (d < 1e-6 || d > limit) continue;
      const dir = quantizeDir8({ x: dx / d, y: dy / d });
      if (!aimHeadingSafe(obs, dir, options)) continue;
      let reward = 0, hits = 0;
      for (const e of enemies) {
        if (!finite(e.x) || !finite(e.y)) continue;
        const ex = e.x - p.x, ey = e.y - p.y;
        const ed = Math.hypot(ex, ey);
        if (ed > 142 + (finite(e.radius) ? e.radius! * 0.5 : 0) || ed < 1e-6) continue;
        const cos = (ex * dir.x + ey * dir.y) / ed;
        if (cos < 0.64) continue; // about 50 degrees: 90-degree fan with a small quantization margin
        const w = (e.category === 'boss' ? 3 : e.category === 'elite' ? 2 : 1) * (finite(e.hp) ? Math.min(30, Math.max(4, e.hp!)) : 12);
        reward += w;
        hits++;
      }
      // Slight preference for nearer targets when clusters are equally valuable.
      reward += Math.max(0, 20 - d * 0.1);
      if (!best || reward > best.reward + 0.01 || (Math.abs(reward - best.reward) <= 0.01 && d < best.dist)) best = { dir, target, dist: d, reward, hits };
    }
    if (best) {
      const probeDist = best.dist <= 92 ? 24 : Math.min(44, Math.max(24, best.dist - 64));
      if (blocked(best.dir, probeDist)) {
        return { active: false, dir: { x: 0, y: 0 }, targetId: best.target.id, dist: best.dist, cooldown: fan.cooldown, weaponId: 'W01', reason: 'learned wall blocks swing direction' };
      }
      return { active: true, dir: best.dir, targetId: best.target.id, dist: best.dist, cooldown: fan.cooldown, weaponId: 'W01', reason: 'face nearest enemy cluster as W01 swing readies (' + best.hits + ' in fan)' };
    }
  }
  // W02 fires a narrow straight projectile along the movement direction. Every cooldown, choose the
  // eight-way heading whose corridor actually contains enemies (quantization error is respected).
  const straight = weapons.find(w => w.id === 'W02' && finite(w.cooldown));
  const straightLead = options.straightLeadSeconds ?? 0.14;
  if (straight && finite(straight.cooldown) && straight.cooldown! <= straightLead) {
    const range = options.straightRange ?? 500;
    let best: { dir: Vec2; target: ObservedEnemy; dist: number; reward: number; hits: number } | null = null;
    for (const dir of DIRS8) {
      if (!aimHeadingSafe(obs, dir, options)) continue;
      let reward = 0, hits = 0, nearest = Infinity, target: ObservedEnemy | null = null;
      for (const e of enemies) {
        if (!finite(e.x) || !finite(e.y)) continue;
        const rx = e.x - p.x, ry = e.y - p.y;
        const forward = rx * dir.x + ry * dir.y;
        if (forward < 4 || forward > range) continue;
        const lateral = Math.abs(rx * dir.y - ry * dir.x);
        const tolerance = (finite(e.radius) ? e.radius! : 12) + 14;
        if (lateral > tolerance) continue;
        const w = (e.category === 'boss' ? 3 : e.category === 'elite' ? 2 : 1) * (finite(e.hp) ? Math.min(30, Math.max(4, e.hp!)) : 12);
        reward += w * (1 - 0.45 * lateral / tolerance);
        hits++;
        if (forward < nearest) { nearest = forward; target = e; }
      }
      if (!target || hits === 0) continue;
      reward += Math.max(0, 20 - nearest * 0.03);
      if (!best || reward > best.reward + 0.01 || (Math.abs(reward - best.reward) <= 0.01 && nearest < best.dist)) best = { dir, target, dist: nearest, reward, hits };
    }
    if (best) {
      const probeDist = best.dist <= 92 ? 24 : Math.min(44, Math.max(24, best.dist - 64));
      if (blocked(best.dir, probeDist)) {
        return { active: false, dir: { x: 0, y: 0 }, targetId: best.target.id, dist: best.dist, cooldown: straight.cooldown, weaponId: 'W02', reason: 'learned wall blocks straight-shot heading' };
      }
      return { active: true, dir: best.dir, targetId: best.target.id, dist: best.dist, cooldown: straight.cooldown, weaponId: 'W02', reason: 'align W02 straight projectile with enemies on the eight-way grid (' + best.hits + ' in corridor)' };
    }
  }
  return inactive;
}

const DIRS8: Vec2[] = Array.from({ length: 8 }, (_, i) => {
  const a = (i * Math.PI) / 4;
  return { x: Math.cos(a), y: Math.sin(a) };
});

/** Snap a desired direction to the joystick's eight-way movement grid. */
export function quantizeDir8(dir: Vec2): Vec2 {
  if (!finite(dir.x) || !finite(dir.y) || Math.hypot(dir.x, dir.y) < 1e-9) return { x: 1, y: 0 };
  const idx = Math.round(Math.atan2(dir.y, dir.x) / (Math.PI / 4));
  return DIRS8[((idx % 8) + 8) % 8];
}

/** Top-left axis-aligned walkable rectangle in world pixels (static map layout, not runtime state). */
export interface WalkRect { x: number; y: number; w: number; h: number }

/** True when the point lies in the union of supplied walkable ground rectangles. */
export function isOnWalkableGround(x: number, y: number, walkRects: readonly WalkRect[] | undefined): boolean {
  if (!walkRects || walkRects.length === 0) return true;
  for (const r of walkRects) {
    if (finite(r.x) && finite(r.y) && finite(r.w) && finite(r.h) && w_inside(x, y, r)) return true;
  }
  return false;
}
function w_inside(x: number, y: number, r: WalkRect): boolean {
  const eps = 0.01; // tolerate floating-point landing on a shared boundary
  return x >= r.x - eps && x <= r.x + r.w + eps && y >= r.y - eps && y <= r.y + r.h + eps;
}

/** A heading is usable when every point of its short travel segment stays on walkable ground. */
export function headingStaysOnWalkable(x: number, y: number, dir: Vec2, speed: number, walkRects: readonly WalkRect[] | undefined): boolean {
  if (!walkRects || walkRects.length === 0) return true;
  for (const h of [0.08, 0.16, 0.24, 0.36, 0.52, 0.72]) {
    if (!isOnWalkableGround(x + dir.x * speed * h, y + dir.y * speed * h, walkRects)) return false;
  }
  return true;
}

export interface BattleMoveOptions {
  /** Static walkable union. When supplied, the controller never steers into non-walkable map walls. */
  walkRects?: readonly WalkRect[];
  /** Explicit static solid colliders in runtime WORLD CENTRE coordinates (rect/circle/ellipse). */
  solidObstacles?: readonly SolidObstacle[];
  /** Extra forward braking margin for the solid swept-circle filter (default 3.5 world px). */
  solidMargin?: number;
  /** Starting/home area centre; the driver passes the first observed player position. */
  anchor?: Vec2;
  /** Preferred orbit radius around the anchor (world px). */
  homeRadius?: number;
  /** Previous eight-way steering direction, used for gentle continuity. */
  prevDir?: Vec2 | null;
  /** +1 clockwise on screen (x right, y down); -1 reverses the orbit. */
  orbitSign?: number;
  /** Optional timing overrides, mostly for deterministic unit tests. */
  walkSpeed?: number;
  contacts?: NavContact[];
  /** Motion-learned contacts used only by the optional hard heading guard and safe approach. Never feeds soft wall risk. */
  guardContacts?: NavContact[];
  nowMs?: number;
  /** Hard constraint on learned blocking planes. Default off here; the driver enables it independently of soft wall risk. */
  wallGuard?: boolean;
  /** Directional persistence while breaking away from a crowd or low health. */
  retreatMomentum?: number;
  zones?: BattleObservation['zones'];
  projectiles?: BattleObservation['projectiles'];
  obstacles?: BattleObservation['obstacles'];
  /** Optional read-only diagnostic hook used by offline tuning traces. */
  onScored?: (rows: MoveCandidateScore[]) => void;
}

export interface MoveCandidateScore {
  dir: Vec2; score: number; danger: number; hazard: number; exitClearance: number;
  escapeBonus: number; orbitBonus: number; momentum: number; pickupBonus: number;
  chestBonus: number; boundary: number; wallCost: number; anchorPenalty: number; retreat: boolean;
  /** True when a live learned blocking plane makes this heading push into a known wall. */
  wallBlocked?: boolean;
  /** True when this heading would leave the supplied walkable ground union. */
  terrainBlocked?: boolean;
  /** True when the swept body would reach a static solid inside the forward clearance horizon. */
  solidBlocked?: boolean;
  /** Body-clear travel ahead along this heading before first solid contact (Infinity = open). */
  solidFreeDistance?: number;
}

/**
 * Pick a joystick heading that makes progress towards an explicit objective (currently the
 * mandatory evolution chest) while keeping a hard predicted-clearance margin for the next ~0.43s.
 * Unlike the soft risk score this never trades body clearance for objective progress: if every
 * heading is unsafe it returns null and the caller keeps its survival behaviour for this tick.
 */
export function chooseSafeApproachDir(
  obs: BattleObservation | null | undefined,
  target: Vec2,
  options: { walkSpeed?: number; prevDir?: Vec2 | null; margin?: number; contacts?: NavContact[]; nowMs?: number; wallGuard?: boolean; walkRects?: readonly WalkRect[]; solidObstacles?: readonly SolidObstacle[]; solidMargin?: number } = {},
): Vec2 | null {
  const player = obs?.player;
  if (!player || !finite(player.x) || !finite(player.y) || !finite(target.x) || !finite(target.y)) return null;
  const pr = Math.max(0, finite(player.radius) ? player.radius : 14);
  const speed = options.walkSpeed ?? 160;
  const margin = finite(options.margin) ? Math.max(8, options.margin!) : 24;
  const enemies = Array.isArray(obs?.enemies) ? obs!.enemies! : [];
  const zones = Array.isArray(obs?.zones) ? obs!.zones! : [];
  const projectiles = Array.isArray(obs?.projectiles) ? obs!.projectiles! : [];
  const world = obs?.world && finite(obs.world.width) && finite(obs.world.height) && obs.world.width > 0 && obs.world.height > 0 ? obs.world : null;
  const horizons = [0.08, 0.16, 0.24, 0.33, 0.43];
  const solids = Array.isArray(options.solidObstacles) && options.solidObstacles.length > 0 ? options.solidObstacles : undefined;
  const dx = target.x - player.x;
  const dy = target.y - player.y;
  const dl = Math.hypot(dx, dy);
  const gx = dl > 1e-6 ? dx / dl : 0;
  const gy = dl > 1e-6 ? dy / dl : 0;
  let best: { dir: Vec2; progress: number; continuity: number } | null = null;
  for (const dir of DIRS8) {
    if (options.wallGuard === true && blockingWallForHeading(player, dir, options.contacts, options.nowMs ?? Date.now(), pr)) continue;
    // The committed chest approach may not tunnel toward a static solid: require the same swept
    // body clearance across its own maximum horizon, with the optional extra forward margin.
    if (solids && !solidHeadingAllowed(player, dir, solids, { bodyRadius: pr, margin: options.solidMargin, speed, horizonSeconds: horizons[horizons.length - 1] })) continue;
    let ok = true;
    for (const h of horizons) {
      const cx = player.x + dir.x * speed * h;
      const cy = player.y + dir.y * speed * h;
      if (!isOnWalkableGround(cx, cy, options.walkRects)) { ok = false; break; }
      if (world && (cx < pr || cx > world.width - pr || cy < pr || cy > world.height - pr)) { ok = false; break; }
      for (const e of enemies) {
        if (!finite(e.x) || !finite(e.y)) continue;
        const er = Math.max(0, finite(e.radius) ? e.radius : 12);
        const ddx = e.x - player.x;
        const ddy = e.y - player.y;
        const d = Math.hypot(ddx, ddy);
        if (d < 1e-6) { ok = false; break; }
        let es = Math.max(0, finite(e.speed) ? e.speed : 65);
        const statuses = Array.isArray(e.statuses) ? e.statuses! : [];
        if (statuses.includes('charging')) es = Math.max(es * 3.2, 300);
        const travel = Math.min(d, es * h);
        const ex = e.x - (ddx / d) * travel;
        const ey = e.y - (ddy / d) * travel;
        const clearance = Math.hypot(ex - cx, ey - cy) - er - pr;
        if (clearance < margin) { ok = false; break; }
      }
      if (!ok) break;
      for (const z of zones) {
        if (!finite(z.x) || !finite(z.y)) continue;
        const zr = Math.max(0, finite(z.radius) ? z.radius : 0);
        if (Math.hypot(z.x - cx, z.y - cy) - zr - pr < 10) { ok = false; break; }
      }
      if (!ok) break;
      for (const q of projectiles) {
        if (!finite(q.x) || !finite(q.y)) continue;
        const qr = Math.max(0, finite(q.radius) ? q.radius : 3);
        if (Math.hypot(q.x - cx, q.y - cy) - qr - pr < 18) { ok = false; break; }
      }
      if (!ok) break;
    }
    if (!ok) continue;
    const progress = dir.x * gx + dir.y * gy;
    const continuity = options.prevDir ? dir.x * options.prevDir.x + dir.y * options.prevDir.y : 0;
    // A committed approach must close distance; when none exists, survival logic opens a pocket.
    if (progress <= 1e-6) continue;
    if (!best || progress > best.progress + 1e-6 || (Math.abs(progress - best.progress) <= 1e-6 && continuity > best.continuity)) {
      best = { dir, progress, continuity };
    }
  }
  return best ? { x: best.dir.x, y: best.dir.y } : null;
}

/**
 * Battle movement controller for the directional starter fan.
 * It evaluates the same eight movement directions accepted by the joystick against short-horizon
 * homing-enemy intercepts, observed hazards, learned blocking planes, an orbit around the starting
 * area (so the hero keeps moving and does not get pinned in a corner) and nearby loot/chests.
 * Only public observation data plus online-learned contacts are used.
 */
export function chooseBattleMove(obs: BattleObservation | null | undefined, options: BattleMoveOptions = {}): MoveDecision {
  const player = obs?.player;
  if (!player || !finite(player.x) || !finite(player.y)) {
    return { x: 0, y: 0, mode: 'roam', reason: 'no player observation', score: 0, nearestClearance: null };
  }
  const hp = hpRatioOf(obs);
  const low = hp < 0.25;
  const hurt = hp < 0.72;
  const pr = Math.max(0, finite(player.radius) ? player.radius : 14);
  const speed = options.walkSpeed ?? 160;
  const enemies = Array.isArray(obs?.enemies) ? obs!.enemies! : [];
  const pickups = Array.isArray(obs?.pickups) ? obs!.pickups! : [];
  const chests = Array.isArray(obs?.chests) ? obs!.chests! : [];
  const nowMs = options.nowMs ?? Date.now();
  const wallGuard = options.wallGuard === true;
  // Keep the hard guard's observed planes separate from the optional soft-risk contacts.
  // Callers that only supply guardContacts cannot accidentally add a soft repulsion score.
  const guardContacts = wallGuard ? (options.guardContacts ?? options.contacts) : undefined;
  const anchor = options.anchor && finite(options.anchor.x) && finite(options.anchor.y) ? options.anchor : { x: player.x, y: player.y };
  const homeR = Math.max(120, options.homeRadius ?? 230);
  const sign = options.orbitSign === -1 ? -1 : 1;
  const world = obs?.world && finite(obs.world.width) && finite(obs.world.height) ? obs.world : null;
  const solids = Array.isArray(options.solidObstacles) && options.solidObstacles.length > 0 ? options.solidObstacles : undefined;

  let nearestClearance: number | null = null;
  let closeThreats = 0;
  let veryClose = 0;
  for (const e of enemies) {
    if (!finite(e.x) || !finite(e.y)) continue;
    const er = Math.max(0, finite(e.radius) ? e.radius : 12);
    const c = Math.hypot(player.x - e.x, player.y - e.y) - er - pr;
    if (nearestClearance === null || c < nearestClearance) nearestClearance = c;
    if (c < 80) closeThreats++;
    if (c < 40) veryClose++;
  }
  // Retreat posture: hurt + crowded, or critically low. Orbiting is a peacetime pattern; under pressure
  // the gradient maximises clearance along the widest escape channel instead.
  // Crowd/contact avoidance is not conditioned on being hurt: healthy heroes also need to
  // open a pocket instead of orbiting while two enemies close in or one is already touching.
  const retreat = low || closeThreats >= 2 || veryClose >= 1 || (hp < 0.78 && closeThreats >= 1) || (hp < 0.78 && nearestClearance !== null && nearestClearance < 70);

  // The scheduled evolution chest gets a committed approach: among only headings that keep a
  // hard predicted body/hazard clearance for the next few control intervals, take the one that
  // makes the most progress towards it. If no heading is safe this tick, survival logic moves.
  // The hard clearance filter is the safety guarantee, so critical-low is the only health gate.
  // A heuristic hp>=.48 gate previously locked heroes at 47 HP out of the mandatory chest forever.
  if (!low) {
    for (const ch of chests) {
      if (ch.opened || !finite(ch.x) || !finite(ch.y) || ch.kind !== 'CHEST02') continue;
      const approach = chooseSafeApproachDir(obs, { x: ch.x, y: ch.y }, { walkSpeed: speed, prevDir: options.prevDir, contacts: guardContacts, nowMs, wallGuard, walkRects: options.walkRects, solidObstacles: solids, solidMargin: options.solidMargin });
      if (approach) {
        const progress = (approach.x * (ch.x - player.x) + approach.y * (ch.y - player.y));
        return {
          x: approach.x, y: approach.y, mode: 'chest',
          reason: 'safe committed approach to CHEST02 (hard clearance margin, +' + progress.toFixed(1) + 'px progress)',
          score: progress, nearestClearance,
        };
      }
      break;
    }
  }

  // Ordinary chests are purely optional loot: only healthy, uncrowded heroes with free exits
  // may detour for them. CHEST02 above is already handled by the committed approach branch.
  let chaseChest: { x: number; y: number; kind: string } | null = null;
  const mandatoryChestSafe = hp >= 0.48 && !low && !retreat && closeThreats === 0 && veryClose === 0;
  const optionalChestSafe = hp >= 0.72 && !retreat && closeThreats === 0 && veryClose === 0;
  if (mandatoryChestSafe) {
    for (const ch of chests) {
      if (!ch.opened && finite(ch.x) && finite(ch.y) && ch.kind === 'CHEST02') { chaseChest = { x: ch.x, y: ch.y, kind: ch.kind }; break; }
    }
  }
  const pendingMandatoryChest = chests.some(ch => !ch.opened && finite(ch.x) && finite(ch.y) && ch.kind === 'CHEST02');
  // Do not detour for optional loot while the guaranteed evolution chest is still outstanding.
  if (!chaseChest && optionalChestSafe && !pendingMandatoryChest) {
    let bestD = 360;
    for (const ch of chests) {
      if (ch.opened || !finite(ch.x) || !finite(ch.y) || ch.kind === 'CHEST02') continue;
      const d = Math.hypot(ch.x - player.x, ch.y - player.y);
      if (d < bestD) { bestD = d; chaseChest = { x: ch.x, y: ch.y, kind: ch.kind }; }
    }
  }

  // Low health uses a slightly wider danger kernel and an explicit widest-exit term below.
  const tau = low ? 72 : hurt ? 52 : 44;
  const horizon = [0.18, 0.42, 0.72];
  const riskCtx: RiskContext = {
    playerRadius: pr, playerHpRatio: hp, enemies: [], riskScale: low ? 2 : 1, predictionSeconds: 0.2,
    zonesHint: options.zones ?? (Array.isArray(obs?.zones) ? obs!.zones! : []),
    projectilesHint: options.projectiles ?? (Array.isArray(obs?.projectiles) ? obs!.projectiles! : []),
  };

  let best: { dir: Vec2; score: number; mode: MoveMode; reason: string } | null = null;
  let bestAny: { dir: Vec2; score: number; mode: MoveMode; reason: string } | null = null;
  let bestSolidFallback: { entry: { dir: Vec2; score: number; mode: MoveMode; reason: string }; freeDistance: number } | null = null;
  const scoredRows: MoveCandidateScore[] = [];
  for (const dir of DIRS8) {
    // Data-driven hard constraint for actual solid map colliders. Travel is swept against the
    // hero's real body circle; the extra margin is demanded only ahead of the current position,
    // so a hero legally touching a collider can still move away or slide tangentially.
    const solidClearance = solids ? solidHeadingClearance(player, dir, solids, { bodyRadius: pr, margin: options.solidMargin, speed, horizonSeconds: horizon[horizon.length - 1] }) : null;
    const solidBlocked = solidClearance !== null && !solidClearance.allowed;
    const solidFreeDistance = solidClearance ? solidClearance.freeDistance : undefined;
    // Interior map walls are real blocking geometry, not a soft preference. A heading that exits
    // the walkable union stops producing displacement while enemy prediction still believes it
    // escaped; reject it outright so widest-exit scoring chooses an actual open lane.
    const terrainBlocked = !headingStaysOnWalkable(player.x, player.y, dir, speed, options.walkRects);
    if (terrainBlocked) {
      scoredRows.push({ dir, score: -Infinity, danger: Infinity, hazard: Infinity, exitClearance: -Infinity, escapeBonus: 0, orbitBonus: 0, momentum: 0, pickupBonus: 0, chestBonus: 0, boundary: 0, wallCost: 0, anchorPenalty: 0, retreat, terrainBlocked: true, solidBlocked, solidFreeDistance });
      continue;
    }
    // A joystick direction pointing out of the arena produces almost no movement at the wall, while
    // the unconstrained prediction below would believe the hero escaped. Never choose a heading
    // that cannot complete the next control response before hitting the boundary.
    if (world) {
      let room = Infinity;
      if (dir.x > 1e-6) room = Math.min(room, (world.width - pr - player.x) / dir.x);
      else if (dir.x < -1e-6) room = Math.min(room, (pr - player.x) / dir.x);
      if (dir.y > 1e-6) room = Math.min(room, (world.height - pr - player.y) / dir.y);
      else if (dir.y < -1e-6) room = Math.min(room, (pr - player.y) / dir.y);
      if (room < speed * 0.52) continue;
    }
    let danger = 0;
    let hazard = 0;
    let exitClearance = Infinity;
    // A known blocking plane is a hard movement constraint, not a soft score: widest-exit or loot
    // attraction must never make the joystick keep pushing into a wall the hero already hit.
    const wallBlocked = wallGuard && blockingWallForHeading(player, dir, guardContacts, nowMs, pr) !== null;
    for (const h of horizon) {
      let cx = player.x + dir.x * speed * h;
      let cy = player.y + dir.y * speed * h;
      if (world) {
        cx = clamp(cx, pr, world.width - pr);
        cy = clamp(cy, pr, world.height - pr);
      }
      for (const e of enemies) {
        if (!finite(e.x) || !finite(e.y)) continue;
        const er = Math.max(0, finite(e.radius) ? e.radius : 12);
        let tx = player.x - e.x, ty = player.y - e.y;
        const d = Math.hypot(tx, ty);
        if (d < 1e-6) { tx = 1; ty = 0; } else { tx /= d; ty /= d; }
        const es = Math.max(0, finite(e.speed) ? e.speed : 65);
        const travel = Math.min(d, es * h);
        const ex = e.x + tx * travel, ey = e.y + ty * travel;
        const clearance = Math.hypot(cx - ex, cy - ey) - er - pr;
        const w = enemyWeight(e);
        if (clearance <= 0) danger += w * (1050 + (-clearance) * 42);
        else danger += w * 440 * Math.exp(-clearance / tau);
        if (h === horizon[horizon.length - 1]) exitClearance = Math.min(exitClearance, clearance);
      }
      if (h > 0) hazard += 0.32 * enemyRiskAt({ x: cx, y: cy }, riskCtx);
    }
    danger = danger / horizon.length;
    hazard = hazard / (horizon.length - 1);
    // Under pressure, reward the direction with the most open exit rather than the least-bad density.
    let escapeBonus = 0;
    if (Number.isFinite(exitClearance)) {
      if (low) escapeBonus = 18 * clamp(exitClearance, -18, 190);
      else if (retreat) escapeBonus = 7 * clamp(exitClearance, -18, 190);
    }

    const candRaw = { x: player.x + dir.x * speed * 0.52, y: player.y + dir.y * speed * 0.52 };
    const cand = world ? { x: clamp(candRaw.x, pr, world.width - pr), y: clamp(candRaw.y, pr, world.height - pr) } : candRaw;
    const wall = wallRiskAt(cand, options.contacts, nowMs) + 0.55 * wallRiskAt({ x: player.x + dir.x * speed * 0.24, y: player.y + dir.y * speed * 0.24 }, options.contacts, nowMs);

    // Orbit around the home area, with a soft leash so the hero can never wander into remote corners.
    const rpx = player.x - anchor.x, rpy = player.y - anchor.y;
    const rp = Math.hypot(rpx, rpy);
    const rc = Math.hypot(cand.x - anchor.x, cand.y - anchor.y);
    let orbitBonus = 0;
    if (!retreat && rp > 18) {
      const tangent = { x: (-rpy / rp) * sign, y: (rpx / rp) * sign };
      orbitBonus = 13 * (dir.x * tangent.x + dir.y * tangent.y);
    }
    // Survival posture has NO leash: low-health escape and crowd-breaks may leave the home circle
    // completely. Only healthy orbiting is softly tethered.
    let anchorPenalty = 0;
    if (!chaseChest && !retreat) {
      const excess = Math.max(0, rc - homeR);
      anchorPenalty = (excess * 2.6 + Math.max(0, rc - (homeR + 60)) * 5.5) * 0.85;
    }
    // Moving toward a pickup; weaker when hurt unless it is a heal.
    let pickupBonus = 0;
    for (const pk of pickups) {
      if (!finite(pk.x) || !finite(pk.y)) continue;
      const d = Math.hypot(cand.x - pk.x, cand.y - pk.y);
      if (d >= 235) continue;
      const w = pickupWeight(pk.typeId, hp) * (low && pk.typeId !== 'ITEM03' ? 0.25 : 1);
      pickupBonus += w * (low && pk.typeId === 'ITEM03' ? 34 : 22) * (1 - d / 235);
    }
    pickupBonus = Math.min(low ? 70 : 46, pickupBonus);
    let chestBonus = 0;
    if (chaseChest) {
      const dNow = Math.hypot(player.x - chaseChest.x, player.y - chaseChest.y);
      const dCand = Math.hypot(cand.x - chaseChest.x, cand.y - chaseChest.y);
      // Chest approach is a bounded convenience bonus, never a survival override. The scheduled
      // evolution chest can pull through hurt health only after nearby threats have opened up.
      const chestScale = (chaseChest.kind === 'CHEST02' ? 1.6 : 1.1) * (hp >= 0.72 ? 1 : hp >= 0.55 ? 0.7 : 0.4);
      chestBonus = chestScale * (dNow - dCand);
    }
    let momentum = 0;
    if (options.prevDir && finite(options.prevDir.x) && finite(options.prevDir.y)) {
      momentum = (retreat ? (options.retreatMomentum ?? 5) : 8) * (dir.x * options.prevDir.x + dir.y * options.prevDir.y);
    }
    let boundary = 0;
    if (world) {
      // Boundary proximity is a hard survival constraint, not a soft wander preference: at low
      // health an inward attack-team can otherwise outscore a wall corner and pin the hero.
      const m = 96;
      if (cand.x < m) boundary -= (m - cand.x) * 160;
      if (cand.y < m) boundary -= (m - cand.y) * 160;
      if (cand.x > world.width - m) boundary -= (cand.x - (world.width - m)) * 160;
      if (cand.y > world.height - m) boundary -= (cand.y - (world.height - m)) * 160;
    }
    const score = -danger - hazard + escapeBonus - wall * 1.15 - anchorPenalty + orbitBonus + momentum + pickupBonus + chestBonus + boundary;
    scoredRows.push({ dir: { x: dir.x, y: dir.y }, score, danger, hazard, exitClearance, escapeBonus, orbitBonus, momentum, pickupBonus, chestBonus, boundary, wallCost: wall, anchorPenalty, retreat, wallBlocked, solidBlocked, solidFreeDistance });
    let mode: MoveMode = 'orbit';
    let reason = 'orbit home area at clearance ' + (nearestClearance === null ? 'n/a' : Math.round(nearestClearance));
    if (chaseChest) { mode = 'chest'; reason = 'approach ' + chaseChest.kind + ' chest'; }
    else if (retreat) {
      if (low && pickupBonus > 20) { mode = 'pickup'; reason = 'low hp: reach healing pickup while keeping escape clearance'; }
      else { mode = low ? 'flee' : 'retreat'; reason = low ? 'low hp: widest escape channel, no home leash' : 'crowded: open distance before re-engaging'; }
    }
    else if (pickupBonus > 17) { mode = 'pickup'; reason = 'sweep up nearby loot while orbiting'; }
    const entry = { dir, score, mode, reason };
    if (!bestAny || score > bestAny.score + 1e-9) bestAny = entry;
    if (solidBlocked) {
      // Every heading may be boxed in by nearby solids. Preserve a deterministic escape: first
      // the largest remaining (body-clear) travel distance, then the ordinary survival score.
      const free = solidFreeDistance ?? 0;
      if (!bestSolidFallback || free > bestSolidFallback.freeDistance + 1e-9 || (Math.abs(free - bestSolidFallback.freeDistance) <= 1e-9 && score > bestSolidFallback.entry.score + 1e-9)) {
        bestSolidFallback = { entry, freeDistance: free };
      }
    } else if (!wallBlocked && (!best || score > best.score + 1e-9)) best = entry;
  }
  options.onScored?.(scoredRows);
  // If every world-valid heading looks locally blocked (e.g. contradictory/partial feedback at a
  // narrow doorway), never freeze: retain the ordinary scored best so real pointer motion continues.
  if (!best && bestSolidFallback) {
    best = { ...bestSolidFallback.entry, reason: 'all headings blocked by solids; maximum remaining travel ' + bestSolidFallback.freeDistance.toFixed(1) + 'px: ' + bestSolidFallback.entry.reason };
  }
  if (!best) best = bestAny;
  if (!best) return { x: 0, y: 0, mode: 'roam', reason: 'no directions', score: 0, nearestClearance };
  return { x: best.dir.x, y: best.dir.y, mode: best.mode, reason: best.reason, score: Math.round(best.score * 100) / 100, nearestClearance };
}
