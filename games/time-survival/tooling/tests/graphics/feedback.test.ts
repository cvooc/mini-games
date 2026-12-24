import { describe, expect, it } from 'vitest';
import { FakeCtx, atlasImage } from './fake-ctx';
import { SKIN01 } from '../../../cocos/time-survival/assets/scripts/graphics/theme/skin01';
import { GraphicsError, type PixelBridge, type PixelImageData } from '../../../cocos/time-survival/assets/scripts/graphics/contract';
import { parseAtlasIndex, type AtlasIndex } from '../../../cocos/time-survival/assets/scripts/graphics/atlas';
import { HitFeedbackManager, FEEDBACK_TIERS, HIT_FEEDBACK_COOLDOWN_TICKS, MASS_FACTORS, FX_HOLD_TICKS_MAX, FX_STOP_FADE_TICKS, PIXELFX_CONCURRENCY_MAX, PIXELFX_LARGE_MAX, PIXELFX_MEMORY_LIMIT, PIXELFX_SCRATCH_BYTES, PULSE_TICKS, PULSE_SCALE_KEYS, HOLD_SCALE_X_FACTOR, REBOUND_FIRST_FACTOR, REBOUND_SECOND_FACTOR } from '../../../cocos/time-survival/assets/scripts/graphics/pixelfx/adapter';
import type { HitFeedbackInput } from '../../../cocos/time-survival/assets/scripts/graphics/pixelfx/adapter';
import { PIXELFX_IDS, PIXELFX_MODULES, SEMANTIC_FX_TAGS, VENDOR_POLICY, PIXELFX_UPSTREAM, PIXELFX_LARGE_BYTES, PIXELFX_NORMAL_BYTES, isWhitelistedPixelFx, getPixelFxModule, resolveSemanticFxTag } from '../../../cocos/time-survival/assets/scripts/graphics/pixelfx/whitelist';
import { buildWhiteSilhouettePixels, createSilhouetteCache, readTilePixels, SILHOUETTE_BYTES, SILHOUETTE_CACHE_CAP } from '../../../cocos/time-survival/assets/scripts/graphics/pixelfx/silhouette';
import { drawPixelFx } from '../../../cocos/time-survival/assets/scripts/graphics/pixelfx/recipes';
import { ScreenShake, SHAKE_MAX_AMPLITUDE } from '../../../cocos/time-survival/assets/scripts/graphics/fx/shake';
import { DamageNumberPool, damageJitter, DAMAGE_NUMBER_CAP, DAMAGE_NUMBER_LIFETIME_TICKS, DAMAGE_NUMBER_RISE_PX, DAMAGE_NUMBER_START_OFFSET_PX, DAMAGE_NUMBER_FADE_TICKS, DAMAGE_NUMBER_MERGE_TICKS, DAMAGE_NUMBER_JITTER } from '../../../cocos/time-survival/assets/scripts/graphics/fx/damage-numbers';
import { drawTelegraph } from '../../../cocos/time-survival/assets/scripts/graphics/fx/telegraph';
import { DustPool, DUST_POOL_CAPACITY, DUST_LIFE_TICKS, deterministicHash } from '../../../cocos/time-survival/assets/scripts/graphics/fx/particles';

const hit = (over: Partial<HitFeedbackInput> = {}): HitFeedbackInput => { const merged: HitFeedbackInput = { tick: 0, hitSeq: 1, targetKey: 'target_a', amount: 12, impactClass: 'light', x: 100, y: 200, ...over }; if (merged.feedbackTag === 'unknown') { const copy: { -readonly [K in keyof HitFeedbackInput]: HitFeedbackInput[K] } = { ...merged }; delete copy.feedbackTag; return copy; } return merged; };
const near = (a: number, b: number) => expect(a).toBeCloseTo(b, 9);

describe('docs/21 HF tier data and squash deformation', () => {
  it('pins HF0-HF3 tables, mass factors, caps and constants', () => {
    expect(FEEDBACK_TIERS).toHaveLength(4); expect(FEEDBACK_TIERS[0]).toEqual({ flashTicks: 0, flashAlpha: 0, squash: 0, holdTicks: 0, rebounds: 0, fxHoldTicks: 0, shakeAmp: 0, shakeTicks: 0 });
    expect(FEEDBACK_TIERS[1]).toMatchObject({ flashTicks: 1, flashAlpha: 0.65, squash: 0.04, holdTicks: 1, rebounds: 1, fxHoldTicks: 1, shakeAmp: 1, shakeTicks: 3 });
    expect(FEEDBACK_TIERS[2]).toMatchObject({ flashTicks: 1, flashAlpha: 0.8, squash: 0.08, holdTicks: 2, rebounds: 2, fxHoldTicks: 2, shakeAmp: 2, shakeTicks: 5 });
    expect(FEEDBACK_TIERS[3]).toMatchObject({ flashTicks: 2, flashAlpha: 0.85, squash: 0.14, holdTicks: 3, rebounds: 2, fxHoldTicks: 3, shakeAmp: 3, shakeTicks: 7 });
    expect(HIT_FEEDBACK_COOLDOWN_TICKS).toBe(6); expect(MASS_FACTORS).toEqual({ light: 1, normal: 1, heavy: 0.6, boss: 0.35 }); expect(FX_HOLD_TICKS_MAX).toBe(4);
    expect(PIXELFX_CONCURRENCY_MAX).toBe(8); expect(PIXELFX_LARGE_MAX).toBe(2); expect(PIXELFX_MEMORY_LIMIT).toBe(4 * 1024 * 1024); expect(PIXELFX_SCRATCH_BYTES).toBe(1024 * 1024);
    expect(FX_STOP_FADE_TICKS).toBe(6); expect(PULSE_TICKS).toBe(3); expect(PULSE_SCALE_KEYS).toEqual([1, 1.06, 1]); expect(HOLD_SCALE_X_FACTOR).toBe(0.55); expect(REBOUND_FIRST_FACTOR).toBe(0.45); expect(REBOUND_SECOND_FACTOR).toBe(-0.2);
  });
  it('HF1/HF2/HF3 hold, rebound peaks, overshoot ticks then expiry', () => {
    for (const [tier, cls] of [[1, 'light'], [2, 'medium'], [3, 'heavy']] as const) {
      const m = new HitFeedbackManager(); const spec = FEEDBACK_TIERS[tier]!; const s = spec.squash;
      m.submit(hit({ impactClass: cls, feedbackTag: 'unknown-tag' })); m.advance(0);
      expect(m.stats.fullFeedback).toBe(1);
      for (let t = 0; t < spec.holdTicks; t++) {
        const p = m.targetPose('target_a', t)!; expect(p.squashActive).toBe(true); near(p.squashX, 1 + HOLD_SCALE_X_FACTOR * s); near(p.squashY, 1 - s);
      }
      const h = spec.holdTicks; const d1 = REBOUND_FIRST_FACTOR * s;
      let p = m.targetPose('target_a', h)!; expect(p.squashActive).toBe(true); near(p.squashY, 1 + d1); near(p.squashX, 1 - HOLD_SCALE_X_FACTOR * d1);
      expect(m.targetPose('target_a', h + 1)!.squashActive).toBe(false);
      if (spec.rebounds >= 2) {
        const d2 = REBOUND_SECOND_FACTOR * s; p = m.targetPose('target_a', h + 2)!; expect(p.squashActive).toBe(true); near(p.squashY, 1 + d2); near(p.squashX, 1 - HOLD_SCALE_X_FACTOR * d2);
        expect(m.targetPose('target_a', h + 3)!.squashActive).toBe(false);
      } else {
        // HF1 has a single rebound peak; its following overshoot tick is identity and the pose ends.
        expect(m.targetPose('target_a', h + 2)!.squashActive).toBe(false);
      }
      const endTick = Math.max(h + 2 * spec.rebounds, PULSE_TICKS);
      m.advance(endTick - 1); expect(m.targetPose('target_a', endTick - 1)).not.toBeNull();
      m.advance(endTick); expect(m.targetPose('target_a', endTick)).toBeNull();
    }
    expect(new HitFeedbackManager().targetPose('nobody')).toBeNull();
  });
  it('applies impactClass mapping, missing class default HF1, dot/multi/repeat suppression and kill rules', () => {
    const m = new HitFeedbackManager(); m.submit(hit({ hitSeq: 1, targetKey: 't_default', feedbackTag: 'unknown' })); m.advance(0);
    near(m.targetPose('t_default', 0)!.squashY, 0.96);
    m.submit(hit({ tick: 1, hitSeq: 2, targetKey: 't_dot', impactClass: 'heavy', flags: ['dot'], feedbackTag: 'unknown' }));
    m.submit(hit({ tick: 1, hitSeq: 3, targetKey: 't_multi', impactClass: 'heavy', flags: ['multi'], feedbackTag: 'unknown' }));
    m.submit(hit({ tick: 1, hitSeq: 4, targetKey: 't_repeat', impactClass: 'heavy', flags: ['repeat'], feedbackTag: 'unknown' })); m.advance(1);
    for (const k of ['t_dot', 't_multi', 't_repeat']) { expect(m.targetPose(k, 1)).toBeNull(); }
    expect(m.stats.fullFeedback).toBe(1); expect(m.stats.minorHits).toBe(3); expect(m.damageNumbers.activeNumbers).toBe(4);
    m.submit(hit({ tick: 2, hitSeq: 5, targetKey: 't_kill', impactClass: 'heavy', flags: ['kill'], feedbackTag: 'unknown' })); m.advance(2);
    // Non-fading kills receive no lingering pose; their damage number is still shown.
    expect(m.targetPose('t_kill', 2)).toBeNull();
    expect(m.stats.killHits).toBe(1); expect(m.damageNumbers.snapshot().find((n) => n.targetKey === 't_kill')!.value).toBe(12);
    m.submit(hit({ tick: 3, hitSeq: 6, targetKey: 't_kill_fade', impactClass: 'heavy', flags: ['kill'], fading: true, feedbackTag: 'unknown' })); m.advance(3);
    const p = m.targetPose('t_kill_fade', 3)!; expect(p.squashActive).toBe(false); expect(p.flashActive).toBe(true); expect(m.stats.killHits).toBe(2);
  });
  it('masses scale squash depth only; player hits use flash + shake and no squash', () => {
    for (const [mass, factor] of [['light', 1], ['normal', 1], ['heavy', 0.6], ['boss', 0.35]] as const) {
      const m = new HitFeedbackManager(); m.submit(hit({ targetKey: 'boss_x', impactClass: 'heavy', massClass: mass, feedbackTag: 'unknown' })); m.advance(0);
      const s = 0.14 * factor; near(m.targetPose('boss_x', 0)!.squashY, 1 - s);
    }
    const m = new HitFeedbackManager(); m.submit(hit({ targetKey: 'player', isPlayer: true, impactClass: 'heavy', feedbackTag: 'unknown' })); m.advance(0);
    const p = m.targetPose('player', 0)!; expect(p.squashActive).toBe(false); expect(p.flashActive).toBe(true); near(p.flashAlpha, 0.75);
    expect(m.stats.playerHits).toBe(1); expect(m.stats.fxSpawned).toBe(0); expect(m.worldOffset(0)).toEqual({ x: 2, y: 0 });
  });
});

describe('cooldown, same-frame grouping, AOE secondary and restart', () => {
  it('gives full feedback once per target per 6 ticks; cooldown hits still show real damage numbers', () => {
    const m = new HitFeedbackManager(); m.submit(hit({ tick: 0, hitSeq: 1, feedbackTag: 'unknown' })); m.advance(0);
    for (let t = 1; t < 6; t++) { m.submit(hit({ tick: t, hitSeq: t + 1, amount: t, feedbackTag: 'unknown' })); m.advance(t); }
    expect(m.stats.fullFeedback).toBe(1); expect(m.stats.minorHits).toBe(5); expect(m.stats.fxSpawned).toBe(1);
    expect(m.damageNumbers.activeNumbers).toBe(6);
    m.submit(hit({ tick: 6, hitSeq: 100, amount: 77, feedbackTag: 'unknown' })); m.advance(6);
    expect(m.stats.fullFeedback).toBe(2); expect(m.targetPose('target_a', 6)!.squashActive).toBe(true); near(m.targetPose('target_a', 6)!.squashY, 0.96);
  });
  it('merges same-frame hits per target using the highest tier and keeps a larger previous squash depth', () => {
    const m = new HitFeedbackManager();
    m.submit(hit({ tick: 0, hitSeq: 4, impactClass: 'light', feedbackTag: 'unknown' })); m.submit(hit({ tick: 0, hitSeq: 5, impactClass: 'heavy', amount: 30, feedbackTag: 'unknown' })); m.advance(0);
    expect(m.stats.submitted).toBe(2); expect(m.stats.fullFeedback).toBe(1); near(m.targetPose('target_a', 0)!.squashY, 0.86);
    m.submit(hit({ tick: 6, hitSeq: 10, impactClass: 'light', amount: 5, feedbackTag: 'unknown' })); m.advance(6);
    // At tick 6 the prior HF3 hold is over but its rebound window (7 ticks) is active; a fresh HF1 hit restarts hold with the larger depth.
    near(m.targetPose('target_a', 6)!.squashY, 0.86); expect(m.targetPose('target_a', 7)!.squashActive).toBe(true); expect(m.stats.fullFeedback).toBe(2);
    const n = new HitFeedbackManager(); n.submit(hit({ impactClass: 'light', feedbackTag: 'unknown' })); n.advance(0);
    n.submit(hit({ tick: 6, hitSeq: 2, impactClass: 'heavy', feedbackTag: 'unknown' })); n.advance(6);
    near(n.targetPose('target_a', 6)!.squashY, 0.86);
  });
  it('handles same-frame multi-target AOE with exactly one primary full feedback; secondaries flash-only', () => {
    const m = new HitFeedbackManager();
    m.submit(hit({ tick: 0, hitSeq: 1, targetKey: 'aoe_a', feedbackTag: 'unknown' }));
    m.submit(hit({ tick: 0, hitSeq: 2, targetKey: 'aoe_b', aoePrimary: true, impactClass: 'medium', feedbackTag: 'unknown' }));
    m.submit(hit({ tick: 0, hitSeq: 3, targetKey: 'aoe_c', impactClass: 'heavy', feedbackTag: 'unknown' })); m.advance(0);
    expect(m.stats.fullFeedback).toBe(1); expect(m.stats.nonPrimaryHits).toBe(2); expect(m.stats.fxSpawned).toBe(1);
    const primary = m.targetPose('aoe_b', 0)!; expect(primary.squashActive).toBe(true); near(primary.squashY, 0.92); expect(primary.flashActive).toBe(true);
    for (const k of ['aoe_a', 'aoe_c']) { const p = m.targetPose(k, 0)!; expect(p.squashActive).toBe(false); expect(p.flashActive).toBe(true); expect(p.flashMode).toBe('pulse'); }
    expect(m.damageNumbers.activeNumbers).toBe(3);
    m.submit(hit({ tick: 1, hitSeq: 4, targetKey: 'aoe_a', feedbackTag: 'unknown' })); m.advance(1);
    expect(m.stats.fullFeedback).toBe(1); expect(m.stats.minorHits).toBe(1); // secondary AOE consumed that target's cooldown
  });
  it('a kill secondary only flashes when fading; it never receives squash', () => {
    const m = new HitFeedbackManager(); m.submit(hit({ tick: 0, hitSeq: 1, targetKey: 'p' }));
    m.submit(hit({ tick: 0, hitSeq: 2, targetKey: 's1', impactClass: 'heavy', flags: ['kill'], fading: true }));
    m.submit(hit({ tick: 0, hitSeq: 3, targetKey: 's2', impactClass: 'heavy', flags: ['kill'], fading: false })); m.advance(0);
    expect(m.targetPose('s1', 0)).toMatchObject({ squashActive: false, flashActive: true }); expect(m.targetPose('s2', 0)).toBeNull();
  });
});

describe('damage numbers / shake / telegraph / dust pools', () => {
  it('damage numbers spawn from real values, merge dot/multi/repeat/smallRepeat in place within 60 ticks, and expire after 27', () => {
    expect(DAMAGE_NUMBER_CAP).toBe(60); expect(DAMAGE_NUMBER_LIFETIME_TICKS).toBe(27); expect(DAMAGE_NUMBER_RISE_PX).toBe(20); expect(DAMAGE_NUMBER_START_OFFSET_PX).toBe(8); expect(DAMAGE_NUMBER_FADE_TICKS).toBe(9); expect(DAMAGE_NUMBER_MERGE_TICKS).toBe(60); expect(DAMAGE_NUMBER_JITTER).toBe(4);
    const pool = new DamageNumberPool(); const base = { tick: 0, hitSeq: 7, targetKey: 'mob', amount: 10.4, x: 100, y: 200 };
    const first = pool.spawn(base); expect(first.merged).toBe(false); expect(first.recycled).toBe(false); expect(first.number!.value).toBe(10); expect(pool.activeNumbers).toBe(1);
    const flag = pool.spawn({ ...base, tick: 5, hitSeq: 8, amount: 3.6, flags: ['dot'] }); expect(flag.merged).toBe(true); expect(flag.number).toBe(first.number); expect(flag.number!.value).toBe(14); expect(pool.activeNumbers).toBe(1);
    expect(pool.snapshot()[0]!.hitSeq).toBe(8); expect(pool.snapshot()[0]!.spawnTick).toBe(0); expect(pool.mergedCount).toBe(1);
    for (const flags of [['multi'], ['repeat']] as const) { const r = pool.spawn({ ...base, tick: 6, amount: 1, flags }); expect(r.merged).toBe(true); }
    expect(pool.spawn({ ...base, tick: 7, amount: 2, smallRepeat: true }).merged).toBe(true); expect(pool.snapshot()[0]!.value).toBe(18);
    const late = pool.spawn({ ...base, tick: 60, amount: 5, flags: ['dot'] }); expect(late.merged).toBe(false); expect(pool.activeNumbers).toBe(2);
    pool.update(26); expect(pool.activeNumbers).toBe(2); pool.update(27); expect(pool.activeNumbers).toBe(1); pool.update(60); expect(pool.activeNumbers).toBe(1);
    expect(pool.spawn(base, false)).toEqual({ number: null, merged: false, recycled: false }); expect(pool.droppedForDisabled).toBe(1); pool.reset(); expect(pool.activeNumbers).toBe(0); expect(pool.createdCount).toBe(0);
  });
  it('caps live damage numbers at 60 and deterministically recycles the oldest slot', () => {
    const pool = new DamageNumberPool(); for (let i = 0; i < DAMAGE_NUMBER_CAP; i++) { pool.spawn({ tick: i, hitSeq: i + 1, targetKey: 't' + i, amount: i + 1, x: i, y: 0 }); }
    expect(pool.activeNumbers).toBe(60); expect(pool.createdCount).toBe(60);
    const a = pool.spawn({ tick: 60, hitSeq: 999, targetKey: 'new_a', amount: 999, x: 0, y: 0 }); expect(a.recycled).toBe(true); expect(pool.recycledCount).toBe(1); expect(pool.activeNumbers).toBe(60);
    const b = pool.spawn({ tick: 60, hitSeq: 1000, targetKey: 'new_b', amount: 1000, x: 0, y: 0 }); expect(b.recycled).toBe(true);
    expect(pool.snapshot().some((n) => n.targetKey === 't0')).toBe(false); expect(pool.snapshot().some((n) => n.targetKey === 't1')).toBe(false);
    expect(pool.snapshot().some((n) => n.targetKey === 't2')).toBe(true); expect(pool.activeNumbers).toBe(60);
  });
  it('draws damage numbers with theme font/stroke/fill, deterministic jitter, rise/fade and visual-only disable', () => {
    const pool = new DamageNumberPool(); const seq = 42; const jitter = damageJitter(seq); expect(Number.isInteger(jitter)).toBe(true); expect(jitter).toBeGreaterThanOrEqual(-4); expect(jitter).toBeLessThanOrEqual(4); expect(damageJitter(seq)).toBe(jitter);
    pool.spawn({ tick: 0, hitSeq: seq, targetKey: 't', amount: 42, x: 100, y: 200 });
    const ctx = new FakeCtx(); expect(pool.render(ctx, 0, SKIN01)).toBe(1);
    const fill = ctx.texts.find((t) => t.kind === 'fill')!; const stroke = ctx.texts.find((t) => t.kind === 'stroke')!;
    expect(fill.text).toBe('42'); expect(stroke.text).toBe('42'); expect(fill.font).toBe('bold ' + SKIN01.sizes.fontSm + 'px ' + SKIN01.fontFamily);
    expect(fill.x).toBe(Math.round(100 + jitter)); expect(fill.y).toBe(192); expect(stroke.y).toBe(fill.y); expect(fill.color).toBe(SKIN01.colors.damage); expect(stroke.color).toBe(SKIN01.colors.damageStroke); expect(fill.alpha).toBe(1);
    const ctxMid = new FakeCtx(); pool.render(ctxMid, 13, SKIN01); const mid = ctxMid.texts.find((t) => t.kind === 'fill')!; expect(mid.y).toBe(Math.round(200 - 8 - 10)); near(mid.alpha, 1);
    const ctxFade = new FakeCtx(); pool.render(ctxFade, 21, SKIN01); const fade = ctxFade.texts.find((t) => t.kind === 'fill')!; near(fade.alpha, 1 - 3 / 9);
    const ctxOff = new FakeCtx(); expect(pool.render(ctxOff, 21, SKIN01, false)).toBe(0); expect(ctxOff.texts).toHaveLength(0);
    expect(ctx.globalAlpha).toBe(1); expect(ctx.globalCompositeOperation).toBe('source-over'); pool.update(27); expect(pool.activeNumbers).toBe(0); const ctxGone = new FakeCtx(); expect(pool.render(ctxGone, 27, SKIN01)).toBe(0);
  });
  it('ScreenShake caps amplitude, alternates axes, decays to zero and merges same-frame requests by max', () => {    expect(SHAKE_MAX_AMPLITUDE).toBe(3); const sh = new ScreenShake(); expect(sh.offset(0)).toEqual({ x: 0, y: 0 });
    sh.request(0, 5); sh.request(-2, 5); sh.request(1, 0); sh.advance(0); expect(sh.active).toBe(false);
    // Same-frame requests keep max amplitude and max duration (3 px, 3 ticks), never sum.
    sh.request(1, 3); sh.request(99, 2); sh.advance(0); expect(sh.maxAmp).toBe(3); expect(sh.active).toBe(true);
    expect(sh.offset(0)).toEqual({ x: 3, y: 0 }); expect(sh.offset(1)).toEqual({ x: 0, y: -2 }); expect(sh.offset(2)).toEqual({ x: 0, y: 0 }); expect(sh.offset(3)).toEqual({ x: 0, y: 0 }); expect(sh.offset(0, false)).toEqual({ x: 0, y: 0 });
    // A request during the active window merges into it: amplitude max(3,1)=3, duration max(3,10)=10, same start tick 0.
    sh.request(1, 10); sh.advance(1); expect(sh.offset(1)).toEqual({ x: 0, y: -3 }); expect(sh.offset(2)).toEqual({ x: 2, y: 0 }); expect(sh.offset(9)).toEqual({ x: 0, y: 0 }); expect(sh.offset(10)).toEqual({ x: 0, y: 0 });
    // After expiry a new request starts a fresh window at tick 11.
    sh.request(2, 6); sh.advance(11); expect(sh.offset(11)).toEqual({ x: 2, y: 0 }); expect(sh.offset(12)).toEqual({ x: 0, y: -2 }); expect(sh.offset(11, false)).toEqual({ x: 0, y: 0 }); sh.reset(); expect(sh.active).toBe(false); expect(sh.offset(11)).toEqual({ x: 0, y: 0 });
  });
    it('applies manager world offsets with UI10 off zeroing only the offset; renderWorld uses camera + offset', () => {
    const m = new HitFeedbackManager(); m.submit(hit({ impactClass: 'heavy', feedbackTag: 'unknown' })); m.advance(0);
    expect(m.worldOffset(0)).toEqual({ x: 3, y: 0 }); expect(m.worldOffset(1)).toEqual({ x: 0, y: -3 }); expect(m.worldOffset(3)).toEqual({ x: 0, y: -2 }); expect(m.worldOffset(6)).toEqual({ x: 0, y: 0 });
    m.setSettings({ screenShake: false }); expect(m.worldOffset(1)).toEqual({ x: 0, y: 0 }); expect(m.shake.active).toBe(true);
    const ctx = new FakeCtx(); m.renderWorld(ctx, { x: 10, y: 20 }, 1); expect(ctx.ops).toContain('translate:-10,-20');
    m.setSettings({ screenShake: true }); const ctx2 = new FakeCtx(); m.setSettings({ damageNumbers: false }); m.renderWorld(ctx2, { x: 10, y: 20 }, 1); expect(ctx2.ops).toContain('translate:-10,-23'); expect(ctx2.texts).toHaveLength(0);
    m.setSettings({ damageNumbers: true }); const ctx3 = new FakeCtx(); m.renderWorld(ctx3, { x: 10, y: 20 }, 0); expect(ctx3.ops).toContain('translate:-7,-20'); expect(ctx3.texts.some((t) => t.kind === 'fill' && t.text === '12')).toBe(true);
  });
  it('draws telegraph shapes, dust particles and all 17 pixel recipes with the minimal Canvas2D subset', () => {
    for (const shape of ['circle', 'cone', 'rect', 'line'] as const) {
      const ctx = new FakeCtx(); drawTelegraph(ctx, { shape, x: 10, y: 20, radius: 30, width: 20, height: 10, x2: 50, y2: 60, progress: 0.5, danger: shape === 'circle' }, SKIN01);
      expect(ctx.ops.length).toBeGreaterThan(3); expect(ctx.globalAlpha).toBe(1); expect(ctx.globalCompositeOperation).toBe('source-over');
    }
    expect(DUST_POOL_CAPACITY).toBe(96); expect(DUST_LIFE_TICKS).toBe(18); expect(deterministicHash(7, 3)).toBe(deterministicHash(7, 3));
    const dust = new DustPool(); const n = dust.emit('paper-scrap', 3, 20, 30, 5, 99); expect(n).toBeGreaterThan(0); expect(dust.activeCount(5)).toBeGreaterThan(0); expect(dust.activeCount(100)).toBe(0);
    const ctx = new FakeCtx(); expect(dust.render(ctx, 5, SKIN01)).toBeGreaterThan(0); expect(ctx.images).toHaveLength(0); dust.reset(); expect(dust.activeCount(5)).toBe(0);
    for (const id of PIXELFX_IDS) {
      const c = new FakeCtx(); const info = getPixelFxModule(id); const age = Math.min(3, info.durationTicks - 1); drawPixelFx(c, id, 120, 200, age, info.durationTicks, 12345, SKIN01); expect(c.ops.length).toBeGreaterThan(1); expect(c.images).toHaveLength(0);
      const c2 = new FakeCtx(); drawPixelFx(c2, id, 120, 200, age, info.durationTicks, 12345, SKIN01); expect(c2.ops).toEqual(c.ops);
    }
  });
});

describe('pixelfx whitelist and vendor policy', () => {
  it('lists exactly the 17 MIT-whitelisted ids, semantic tag map and vendor constraints', () => {
    expect(PIXELFX_IDS).toHaveLength(17); expect(PIXELFX_MODULES).toHaveLength(17); expect(new Set(PIXELFX_IDS).size).toBe(17);
    expect(PIXELFX_UPSTREAM.repository).toContain('patch-gg/pixelfx'); expect(PIXELFX_UPSTREAM.commit).toHaveLength(40); expect(PIXELFX_UPSTREAM.license).toBe('MIT');
    expect(VENDOR_POLICY.upstreamVendored).toBe(true); expect(VENDOR_POLICY.forbidden).toContain('exported PNG'); expect(VENDOR_POLICY.requiredIfVendoring).toContain('LICENSE'); expect(VENDOR_POLICY.requiredIfVendoring).toContain('NOTICE');
    expect(PIXELFX_MODULES.filter((m) => m.large).length).toBe(5); for (const m of PIXELFX_MODULES) { expect(m.memoryBytes).toBe(m.large ? PIXELFX_LARGE_BYTES : PIXELFX_NORMAL_BYTES); expect(m.durationTicks).toBeGreaterThan(0); expect(isWhitelistedPixelFx(m.id)).toBe(true); }
    expect(isWhitelistedPixelFx('gallery/anything')).toBe(false); expect(() => getPixelFxModule('bogus/id' as never)).toThrow(/whitelist/);
    expect(Object.keys(SEMANTIC_FX_TAGS)).toHaveLength(17); for (const [tag, id] of Object.entries(SEMANTIC_FX_TAGS)) { expect(resolveSemanticFxTag(tag)).toBe(id); expect(PIXELFX_IDS).toContain(id); }
    expect(resolveSemanticFxTag('C01')).toBeNull(); expect(resolveSemanticFxTag('toString')).toBeNull(); expect(resolveSemanticFxTag(undefined)).toBeNull();
  });
});

class FakeBridge implements PixelBridge {
  surface = atlasImage(16, 16); created = 0; puts = 0; gets = 0; failCreate = false; failPut = false; failGet = false; lastPuts = 0; lastCreated: PixelImageData | null = null; lastGetArgs: number[] | null = null;
  createImageData(width: number, height: number): PixelImageData { this.created++; if (this.failCreate) throw new Error('createImageData unavailable'); return { width, height, data: new Uint8ClampedArray(width * height * 4) }; }
  putImageData(image: PixelImageData, x: number, y: number): void { this.puts++; if (this.failPut) throw new Error('putImageData unavailable'); this.lastPuts = (x + y) === 0 ? this.lastPuts + 1 : this.lastPuts; this.lastCreated = image; }
  getImageData(sx: number, sy: number, sw: number, sh: number): PixelImageData { this.gets++; this.lastGetArgs = [sx, sy, sw, sh]; if (this.failGet) throw new Error('getImageData unavailable'); const data = new Uint8ClampedArray(sw * sh * 4); for (let i = 0; i < sw * sh; i++) { data[i * 4] = 10; data[i * 4 + 1] = 20; data[i * 4 + 2] = 30; data[i * 4 + 3] = (i * 17) & 255; } return { width: sw, height: sh, data }; }
}
const testAtlas: AtlasIndex = parseAtlasIndex({ schemaVersion: 1, tileSize: 16, texture: 'pixel-atlas.png', width: 32, height: 16, sprites: { hero_a: { x: 16, y: 0, w: 16, h: 16 }, hero_b: { x: 0, y: 0, w: 16, h: 16 } } });

describe('optional pixel bridge + white-flash silhouette fallback', () => {
  it('builds white RGB silhouettes preserving only source alpha and reads 16x16 tiles through the bridge', () => {
    const source = new Uint8ClampedArray(SILHOUETTE_BYTES); for (let i = 0; i < SILHOUETTE_BYTES / 4; i++) { source[i * 4] = 5; source[i * 4 + 1] = 6; source[i * 4 + 2] = 7; source[i * 4 + 3] = i & 255; }
    const white = buildWhiteSilhouettePixels(source); expect(white).toHaveLength(SILHOUETTE_BYTES); for (let i = 0; i < 256; i++) { expect(white[i * 4]).toBe(255); expect(white[i * 4 + 1]).toBe(255); expect(white[i * 4 + 2]).toBe(255); expect(white[i * 4 + 3]).toBe(i & 255); }
    expect(() => buildWhiteSilhouettePixels(new Uint8ClampedArray(4))).toThrow(RangeError);
    const bridge = new FakeBridge(); const px = readTilePixels(bridge, testAtlas, 'hero_a'); expect(px).not.toBeNull(); expect(bridge.lastGetArgs).toEqual([16, 0, 16, 16]); expect(readTilePixels(bridge, testAtlas, 'nope')).toBeNull();
    bridge.failGet = true; expect(readTilePixels(bridge, testAtlas, 'hero_a')).toBeNull(); expect(readTilePixels(null, testAtlas, 'hero_a')).toBeNull();
  });
  it('draws a cached white silhouette overlay with same anchor/scale/deformation and counts flashes', () => {
    const bridge = new FakeBridge(); const m = new HitFeedbackManager({ bridge, atlas: testAtlas }); expect(m.silhouette.status).toBe('ready');
    m.submit(hit({ impactClass: 'heavy', feedbackTag: 'unknown' })); m.advance(0);
    const pose = m.targetPose('target_a', 0)!; expect(pose.flashMode).toBe('silhouette'); expect(pose.flashActive).toBe(true); near(pose.flashAlpha, 0.85);
    const ctx = new FakeCtx(); const drew = m.flashOverlay(ctx, 'target_a', 'hero_a', 64, 120, { scale: 4, anchor: 'foot' });
    expect(drew).toBe(true); expect(ctx.images).toHaveLength(1); const im = ctx.images[0]!; expect(im.image).toBe(bridge.surface); expect(im).toMatchObject({ dx: 32, dy: 56, dw: 64, dh: 64, smoothing: false, composite: 'source-over' }); near(im.alpha, 0.85);
    expect(m.stats.silhouetteFlashes).toBe(1); expect(bridge.created).toBe(1); expect(bridge.puts).toBe(1); expect(m.silhouette.stats).toEqual({ status: 'ready', entries: 1, bytes: SILHOUETTE_BYTES });
    expect(bridge.lastCreated!.data[0]).toBe(255); expect(bridge.lastCreated!.data[1]).toBe(255); expect(bridge.lastCreated!.data[2]).toBe(255); expect(bridge.lastCreated!.data[3]).toBe(0); expect(bridge.lastCreated!.data[7]).toBe(17);
    const ctx2 = new FakeCtx(); expect(m.flashOverlay(ctx2, 'target_a', 'hero_a', 64, 120, { scale: 4 })).toBe(true); expect(bridge.created).toBe(1); expect(bridge.puts).toBe(2); expect(m.silhouette.stats.entries).toBe(1);
    m.advance(1); const ctx3 = new FakeCtx(); expect(m.flashOverlay(ctx3, 'target_a', 'hero_a', 64, 120, { scale: 4 })).toBe(true); expect(ctx3.images).toHaveLength(1);
    m.advance(2); expect(m.flashOverlay(new FakeCtx(), 'target_a', 'hero_a', 64, 120, { scale: 4 })).toBe(false); expect(m.flashOverlay(new FakeCtx(), 'unknown_target', 'hero_a', 0, 0, { scale: 4 })).toBe(false);
    expect(m.stats.silhouetteFlashes).toBe(3); expect(m.stats.pulseFallbacks).toBe(0);
  });
  it('bridge createImageData failure falls back to pulse ring and disables optional pixel FX without touching logic', () => {
    const bridge = new FakeBridge(); bridge.failCreate = true; const m = new HitFeedbackManager({ bridge, atlas: testAtlas });
    m.submit(hit({ impactClass: 'heavy', feedbackTag: 'unknown' })); m.advance(0); expect(m.activeFxCount).toBe(1); expect(m.stats.fxSpawned).toBe(1);
    const ctx = new FakeCtx(); expect(m.flashOverlay(ctx, 'target_a', 'hero_a', 64, 120, { scale: 4 })).toBe(false); expect(ctx.images).toHaveLength(0);
    expect(m.silhouette.status).toBe('failed'); expect(m.stats.pulseFallbacks).toBe(1); expect(m.stats.pixelfxDisabled).toBe(true); expect(m.activeFxCount).toBe(0); expect(m.fxMemoryBytes).toBe(PIXELFX_SCRATCH_BYTES);
    const pose = m.targetPose('target_a', 0)!; expect(pose.flashMode).toBe('pulse'); expect(pose.flashActive).toBe(true); expect(pose.pulseActive).toBe(true); near(pose.flashAlpha, 0.85);
    const c2 = new FakeCtx(); m.renderWorld(c2, { x: 0, y: 0 }, 0); expect(c2.images).toHaveLength(0); expect(c2.ops.some((o) => o.startsWith('arc:'))).toBe(true);
    expect(m.flashOverlay(new FakeCtx(), 'target_a', 'hero_a', 64, 120, { scale: 4 })).toBe(false);
    m.submit(hit({ tick: 6, hitSeq: 2, targetKey: 'new_mob', impactClass: 'heavy', feedbackTag: 'unknown' })); m.advance(6);
    expect(m.stats.fxSpawned).toBe(1); expect(m.activeFxCount).toBe(0); expect(m.targetPose('new_mob', 6)!.flashMode).toBe('pulse');
    m.reset(); expect(m.stats.pixelfxDisabled).toBe(false); expect(m.silhouette.status).toBe('failed'); expect(m.activeFxCount).toBe(0);
  });
  it('bridge getImageData failure falls back for this flash only and keeps pixel FX enabled', () => {
    const bridge = new FakeBridge(); bridge.failGet = true; const m = new HitFeedbackManager({ bridge, atlas: testAtlas });
    m.submit(hit({ impactClass: 'medium', feedbackTag: 'unknown' })); m.advance(0);
    expect(m.flashOverlay(new FakeCtx(), 'target_a', 'hero_a', 30, 40, { scale: 3 })).toBe(false);
    expect(m.stats.pulseFallbacks).toBe(1); expect(m.stats.pixelfxDisabled).toBe(false); expect(m.silhouette.status).toBe('ready'); expect(m.targetPose('target_a', 0)!.flashMode).toBe('pulse');
    expect(m.activeFxCount).toBe(1); const ctx = new FakeCtx(); m.renderWorld(ctx, { x: 0, y: 0 }, 0); expect(ctx.images).toHaveLength(0); expect(ctx.ops.some((o) => o.startsWith('arc:'))).toBe(true);
    m.advance(1); expect(m.flashOverlay(new FakeCtx(), 'target_a', 'hero_a', 30, 40, { scale: 3 })).toBe(false);
  });
  it('low-end/reduced-motion replace silhouette with pulse ring and zero FX holds on low-end', () => {
    const bridge = new FakeBridge(); const m = new HitFeedbackManager({ bridge, atlas: testAtlas, settings: { reducedMotion: true } });
    m.submit(hit({ impactClass: 'heavy', feedbackTag: 'unknown' })); m.advance(0);
    expect(m.targetPose('target_a', 0)!.flashMode).toBe('pulse'); expect(m.flashOverlay(new FakeCtx(), 'target_a', 'hero_a', 0, 0, { scale: 4 })).toBe(false); expect(m.activeFx()[0]!.holdTicks).toBe(3);
    expect(m.activeFx()[0]!.held).toBe(true); m.advance(2);
    const ctx = new FakeCtx(); m.renderWorld(ctx, { x: 0, y: 0 }, 2); expect(ctx.ops).toContain('arc:100,200,17');
    const low = new HitFeedbackManager({ bridge, atlas: testAtlas, settings: { lowEnd: true } }); low.submit(hit({ impactClass: 'heavy', feedbackTag: 'unknown' })); low.advance(0);
    expect(low.activeFx()[0]!.holdTicks).toBe(0); expect(low.targetPose('target_a', 0)!.flashMode).toBe('pulse'); expect(low.flashOverlay(new FakeCtx(), 'target_a', 'hero_a', 0, 0, { scale: 4 })).toBe(false);
    const toggle = new HitFeedbackManager({ bridge, atlas: testAtlas }); toggle.submit(hit({ impactClass: 'heavy', feedbackTag: 'unknown' })); toggle.advance(0); expect(toggle.targetPose('target_a', 0)!.flashMode).toBe('silhouette');
    toggle.setSettings({ lowEnd: true }); expect(toggle.targetPose('target_a', 0)!.flashMode).toBe('pulse'); expect(toggle.flashOverlay(new FakeCtx(), 'target_a', 'hero_a', 0, 0, { scale: 4 })).toBe(false);
    toggle.setSettings({ lowEnd: false }); expect(toggle.targetPose('target_a', 0)!.flashMode).toBe('silhouette'); expect(toggle.flashOverlay(new FakeCtx(), 'target_a', 'hero_a', 0, 0, { scale: 4 })).toBe(true);
  });
  it('caps the silhouette cache at 64 entries with LRU eviction and reuses cached images', () => {
    expect(SILHOUETTE_CACHE_CAP).toBe(64); const bridge = new FakeBridge(); const cache = createSilhouetteCache(bridge); const px = new Uint8ClampedArray(SILHOUETTE_BYTES).fill(255);
    expect(cache.getImage('q0', px)).toBe(bridge.surface); for (let i = 1; i < 65; i++) cache.getImage('q' + i, px);
    expect(cache.stats).toEqual({ status: 'ready', entries: 64, bytes: 64 * SILHOUETTE_BYTES }); expect(bridge.created).toBe(65);
    cache.getImage('q1', px); expect(bridge.created).toBe(65); expect(cache.getImage('q0', px)).toBe(bridge.surface); expect(bridge.created).toBe(66);
    expect(createSilhouetteCache(null).status).toBe('missing'); expect(createSilhouetteCache(null).getImage('q', px)).toBeNull(); cache.clear(); expect(cache.stats.entries).toBe(0);
  });
});

describe('visual-only FX hold, fade-stop and resource caps', () => {
  it('freezes contact frame for H ticks, continues without replay, reuses held redraws, and never changes the caller tick', () => {
    const m = new HitFeedbackManager(); const logicTicks: number[] = []; let logicTick = 0; const seenAges: number[] = [];
    for (let t = 0; t <= 12; t++) {
      if (t === 0) m.submit(hit({ tick: 0, hitSeq: 1, targetKey: 'mob', impactClass: 'medium', feedbackTag: 'unknown' }));
      logicTick++; logicTicks.push(logicTick); m.advance(t); const fx = m.activeFx();
      if (fx.length > 0) { seenAges.push(fx[0]!.age); expect(fx[0]!.fxId).toBe('impacts/blunt-hit'); expect(fx[0]!.held).toBe(fx[0]!.age === 0 && t < 2); const ctx = new FakeCtx(); m.renderWorld(ctx, { x: 0, y: 0 }, t); }
    }
    expect(logicTicks).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13]); expect(m.tick).toBe(12);
    expect(seenAges).toEqual([0, 0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10]); expect(m.activeFxCount).toBe(0);
    const stats = m.stats; expect(stats.fxReusedFrames).toBe(1); // held tick 1 reuses the contact frame drawn at tick 0
    // A ready silhouette bridge avoids pulse-ring redraw noise; damage numbers are off so only FX ops vary.
    const r = new HitFeedbackManager({ bridge: new FakeBridge(), atlas: testAtlas, settings: { damageNumbers: false } }); r.submit(hit({ impactClass: 'medium', feedbackTag: 'unknown' })); r.advance(0);
    const c = new FakeCtx(); r.renderWorld(c, { x: 0, y: 0 }, 0); const opsBeforeReuse = c.ops.length; r.renderWorld(c, { x: 0, y: 0 }, 0); // only save/translate/restore wrapper ops (3), no FX recipe ops
    expect(r.stats.fxReusedFrames).toBe(1); expect(c.ops.length - opsBeforeReuse).toBeLessThanOrEqual(3);
    r.advance(1); expect(r.activeFx()[0]).toMatchObject({ age: 0, held: true }); r.renderWorld(c, { x: 0, y: 0 }, 1); expect(r.stats.fxReusedFrames).toBe(2);
    r.advance(2); expect(r.activeFx()[0]).toMatchObject({ age: 1, held: false }); r.renderWorld(c, { x: 0, y: 0 }, 2); const len = c.ops.length; r.renderWorld(c, { x: 0, y: 0 }, 2); expect(c.ops.length).toBeGreaterThan(len); expect(r.stats.fxReusedFrames).toBe(2);
  });
  it('stopEffectsByTag fades only matching semantic FX over 6 ticks and ignores unknown tags', () => {
    const m = new HitFeedbackManager(); m.submit(hit({ impactClass: 'heavy', feedbackTag: 'ground-slam' })); m.advance(0);
    expect(m.activeFx()[0]).toMatchObject({ fxId: 'impacts/ground-slam', holdTicks: 3 }); expect(m.stopEffectsByTag('unknown-tag')).toBe(0);
    expect(m.stopEffectsByTag('critical-hit')).toBe(0); expect(m.stopEffectsByTag('ground-slam')).toBe(1); expect(m.stopEffectsByTag('ground-slam')).toBe(0);
    expect(m.stats.fxStopFades).toBe(1); expect(m.activeFx()[0]!.fadeOutAt).toBe(0); expect(m.largeFxCount).toBe(1);
    for (let t = 1; t < 6; t++) { m.advance(t); expect(m.activeFxCount).toBe(1); } m.advance(6); expect(m.activeFxCount).toBe(0); expect(m.largeFxCount).toBe(0); expect(m.fxMemoryBytes).toBe(PIXELFX_SCRATCH_BYTES);
  });
  it('kill FX are never held and low-end also unholds; unknown semantic tags or absent fx never consume slots', () => {
    const m = new HitFeedbackManager(); m.submit(hit({ impactClass: 'heavy', flags: ['kill'], fading: true, feedbackTag: 'ground-slam' })); m.advance(0);
    expect(m.activeFx()[0]).toMatchObject({ fxId: 'impacts/ground-slam', holdTicks: 0, held: false }); m.advance(1); expect(m.activeFx()[0]).toMatchObject({ age: 1 });
    const n = new HitFeedbackManager(); n.submit(hit({ targetKey: 'one', feedbackTag: 'unknown-tag' })); n.advance(0); expect(n.stats.fxSpawned).toBe(0); expect(n.activeFxCount).toBe(0);
    n.submit(hit({ tick: 1, hitSeq: 2, targetKey: 'two', impactClass: 'medium', feedbackTag: 'light-hit' })); n.advance(1);
    expect(n.stats.fxSpawned).toBe(1); expect(n.activeFxCount).toBe(1); expect(n.activeFx()[0]!.fxId).toBe('impacts/hit-spark');
    const low = new HitFeedbackManager({ settings: { lowEnd: true } }); low.submit(hit({ impactClass: 'heavy', feedbackTag: 'unknown' })); low.advance(0); expect(low.activeFx()[0]!.holdTicks).toBe(0);
  });
  it('bounds active FX to 8 with eviction of lowest priority then oldest and keeps memory under sub-budget', () => {
    expect(PIXELFX_CONCURRENCY_MAX).toBe(8); const m = new HitFeedbackManager();
    for (let t = 0; t < 8; t++) { m.submit(hit({ tick: t, hitSeq: t + 1, targetKey: 'm' + t, amount: t + 1, feedbackTag: 'unknown' })); m.advance(t); }
    expect(m.activeFxCount).toBe(8); expect(m.stats.fxSpawned).toBe(8); expect(m.stats.fxEvicted).toBe(0); expect(m.fxMemoryBytes).toBe(PIXELFX_SCRATCH_BYTES + 8 * PIXELFX_NORMAL_BYTES);
    m.submit(hit({ tick: 8, hitSeq: 20, targetKey: 'm8', feedbackTag: 'unknown' })); m.advance(8);
    expect(m.activeFxCount).toBe(8); expect(m.stats.fxSpawned).toBe(9); expect(m.stats.fxEvicted).toBe(1); expect(m.activeFx().map((f) => f.startTick)).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
    for (let t = 9; t < 30; t++) { m.submit(hit({ tick: t, hitSeq: 30 + t, targetKey: 'x' + t, feedbackTag: 'ground-slam' })); m.advance(t); expect(m.activeFxCount).toBeLessThanOrEqual(8); expect(m.largeFxCount).toBeLessThanOrEqual(2); expect(m.fxMemoryBytes).toBeLessThanOrEqual(PIXELFX_MEMORY_LIMIT); }
  });
  it('rejects optional large FX when two held large instances already exist, evicts a non-held large instead', () => {
    const m = new HitFeedbackManager(); m.submit(hit({ tick: 2, hitSeq: 10, targetKey: 'l2', impactClass: 'heavy', feedbackTag: 'plasma-explosion' }));
    m.submit(hit({ tick: 1, hitSeq: 9, targetKey: 'l1', impactClass: 'heavy', feedbackTag: 'plasma-explosion' }));
    m.submit(hit({ tick: 0, hitSeq: 1, targetKey: 'l0', impactClass: 'heavy', feedbackTag: 'plasma-explosion' }));
    m.advance(0); m.advance(1); m.advance(2);
    expect(m.largeFxCount).toBe(2); expect(m.stats.fxDropped).toBe(1); expect(m.stats.fxEvicted).toBe(0); expect(m.stats.fxSpawned).toBe(2); expect(m.activeFx().map((f) => f.startTick)).toEqual([0, 1]);
    m.submit(hit({ tick: 3, hitSeq: 11, targetKey: 'l3', impactClass: 'heavy', feedbackTag: 'small-explosion' })); m.advance(3);
    expect(m.largeFxCount).toBe(2); expect(m.stats.fxEvicted).toBe(1); expect(m.stats.fxDropped).toBe(1); expect(m.activeFx().map((f) => f.startTick)).toEqual([1, 3]); expect(m.activeFx().map((f) => f.fxId)).toEqual(['explosions/plasma-explosion', 'explosions/small-explosion']);
    expect(m.largeFxCount).toBeLessThanOrEqual(PIXELFX_LARGE_MAX);
  });
  it('deferred hits process on the due tick, bad inputs throw CONFIG_ERROR and reset clears visuals but keeps settings', () => {
    const m = new HitFeedbackManager(); expect(() => m.submit(hit({ amount: Number.NaN }))).toThrow(GraphicsError); expect(() => m.submit(hit({ x: Number.POSITIVE_INFINITY }))).toThrow(/CONFIG_ERROR|invalid/i); expect(() => m.advance(Number.NaN)).toThrow(GraphicsError);
    m.submit(hit({ tick: 5, hitSeq: 1, targetKey: 'later', feedbackTag: 'unknown' })); m.advance(4); expect(m.stats.submitted).toBe(1); expect(m.stats.fullFeedback).toBe(0); expect(m.damageNumbers.activeNumbers).toBe(0); expect(m.targetPose('later', 4)).toBeNull();
    m.advance(5); expect(m.stats.fullFeedback).toBe(1); expect(m.targetPose('later', 5)!.squashActive).toBe(true); expect(m.damageNumbers.activeNumbers).toBe(1);
    m.setSettings({ damageNumbers: false }); m.reset(); expect(m.tick).toBe(0); expect(m.damageNumbers.activeNumbers).toBe(0); expect(m.activeFxCount).toBe(0); expect(m.targetPose('later', 5)).toBeNull(); expect(m.stats.submitted).toBe(0); expect(m.getSettings()).toEqual({ screenShake: true, damageNumbers: false, reducedMotion: false, lowEnd: false });
  });
});