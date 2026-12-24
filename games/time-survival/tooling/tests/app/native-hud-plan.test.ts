/** Pure mobile planner contracts: text wrapping, button touch sizing, upgrade slots, HUD slot views. */
import { describe, expect, it } from 'vitest';
import { buildHudSlotViews, hudPassiveFrame, hudWeaponFrame, HUD_BACKDROP_ALPHA, HUD_BACKDROP_PADDING_BOTTOM, HUD_PASSIVE_SLOTS, HUD_PASSIVE_SLOT_FRAME, HUD_WEAPON_SLOTS, HUD_WEAPON_SLOT_FRAME, measureNativeText, planButton, planHudBackdrop, planUpgradeCard, rectsOverlap, textWidth, wrapNativeText } from '../../../cocos/time-survival/assets/scripts/app/native-page-plan';

describe('native mobile text measurement', () => {
  it('explicitly wraps long CJK and ASCII copy without truncating or overflowing the width', () => {
    const text = '进化：九霄神火铃、万丈业火轮\n\n抵达 20:00 · 试炼完成；无尽模式不再自动通关，倒下后按实际成绩结算。' + 'EverlastingLanternReach'.repeat(4);
    const fs = 28; const maxW = 240; const lines = wrapNativeText(text, maxW, fs);
    expect(lines.length).toBeGreaterThan(4);
    for (const line of lines) expect(textWidth(line, fs)).toBeLessThanOrEqual(maxW + 0.01);
    expect(lines.filter((l) => l === '').length).toBe(1); // authored paragraph break survives
    const strip = (s: string) => s.replace(/\s+/g, '');
    expect(strip(lines.join(''))).toBe(strip(text));
    const measured = measureNativeText(text, maxW, fs, 38);
    expect(measured.height).toBe(measured.lines.length * 38 + 4);
    expect(measured.text).toBe(measured.lines.join('\n'));
    expect(measured.width).toBeLessThanOrEqual(maxW + 0.01);
  });

  it('keeps short copy on one line and lets longer copy grow height rather than shrinking to fit', () => {
    const short = measureNativeText('跳过', 400, 30, 40); const long = measureNativeText('跳过（+240 经验）并继续', 128, 30, 40);
    expect(short.lines).toHaveLength(1); expect(long.lines.length).toBeGreaterThan(1);
    expect(long.fontSize).toBe(30); expect(long.height).toBeGreaterThan(short.height);
  });
});

describe('planButton slots and touch floor', () => {
  it.each(['进入游戏', '刷新强化（前三次免费，之后每次递增费用）', 'Continue Endless Trial With A Very Long Label Without Spaces'])('reserves separate icon and label slots above 96px: %s', (text) => {
    const w = 328; const p = planButton(text, w, 96, 30, 40);
    expect(p.height).toBeGreaterThanOrEqual(96); expect(p.icon.w).toBe(32); expect(p.icon.h).toBe(32);
    expect(p.label.x).toBeGreaterThanOrEqual(p.icon.x + p.icon.w + 8);
    expect(rectsOverlap(p.icon, p.label)).toBe(false);
    expect(p.label.x + p.label.w).toBeLessThanOrEqual(w + 0.01);
    expect(p.label.y).toBeGreaterThanOrEqual(0); expect(p.label.y + p.label.h).toBeLessThanOrEqual(p.height + 0.01);
    const m = measureNativeText(text, p.label.w, 30, 40);
    expect(p.label.h).toBe(m.height); expect(p.height).toBe(Math.max(96, Math.round(m.height + 24)));
  });
});

describe('planUpgradeCard independent slots', () => {
  const sample = { width: 656, title: '千机连弩 · 额外弹道与穿透强化', tag: '【升级】', level: 'Lv.3 → Lv.4 · 机械连弩', description: '每次装填额外发射两枚穿透箭矢；对同一目标可重复命中，并提升 18% 伤害。', value: '伤害 +18%' };
  it('never overlaps title/tag/level/value/description and keeps the 32px icon in its own left strip', () => {
    const p = planUpgradeCard(sample); const s = p.slots;
    const rs = [s.title, s.tag, s.level, s.value, s.description];
    for (let i = 0; i < rs.length; i += 1) for (let j = i + 1; j < rs.length; j += 1) expect(rectsOverlap(rs[i], rs[j]), i + '/' + j).toBe(false);
    for (const r of rs) { expect(r.x).toBeGreaterThanOrEqual(66); expect(rectsOverlap(r, s.icon)).toBe(false); expect(r.x + r.w).toBeLessThanOrEqual(p.width + 0.01); }
    expect(s.icon.x + s.icon.w).toBeLessThanOrEqual(66); expect(s.icon.x).toBeGreaterThanOrEqual(0);
    expect(s.title.h).toBeGreaterThanOrEqual(44); expect(s.description.h).toBeGreaterThanOrEqual(38);
    expect(p.height).toBeGreaterThan(150); expect(p.height).toBeGreaterThanOrEqual(s.description.y + s.description.h + 10);
  });
  it('grows the card with longer copy instead of clipping it', () => {
    const short = planUpgradeCard({ ...sample, description: '伤害提升。' }); const long = planUpgradeCard({ ...sample, description: sample.description.repeat(3) });
    expect(long.height).toBeGreaterThan(short.height); expect(long.slots.description.h).toBeGreaterThan(short.slots.description.h);
    expect(long.slots.title.h).toBe(short.slots.title.h); // unrelated slots unchanged
  });
});

describe('HUD five weapon and four passive slot views', () => {
  it('always emits the fixed slot grid; empty slots have semantic copy and generic art fallback', () => {
    expect(HUD_WEAPON_SLOTS).toBe(5); expect(HUD_PASSIVE_SLOTS).toBe(4);
    const w = buildHudSlotViews('weapon', [{ id: 'W01', level: 3 }, { id: 'WE17', level: 1 }], 5, (id) => id + ' 武器');
    const p = buildHudSlotViews('passive', [{ id: 'P08', level: 2 }], 4, () => '琉璃灯盏');
    expect(w.map((v) => v.index)).toEqual([0, 1, 2, 3, 4]); expect(p.map((v) => v.index)).toEqual([0, 1, 2, 3]);
    expect(w[0]).toEqual({ index: 0, empty: false, text: 'W01 武器 Lv.3', iconFrame: 'weapon_w01_lantern' });
    expect(w[1].iconFrame).toBe('weapon_we17_saturation_strike');
    expect(w[2]).toEqual({ index: 2, empty: true, text: '空槽', iconFrame: HUD_WEAPON_SLOT_FRAME });
    expect(p[0]).toEqual({ index: 0, empty: false, text: '琉璃灯盏 Lv.2', iconFrame: 'passive_p08_oil_pot' });
    expect(p[3]).toEqual({ index: 3, empty: true, text: '空槽', iconFrame: HUD_PASSIVE_SLOT_FRAME });
  });
  it('maps skin variants and evolved frames to real runtime atlas keys, unknown ids to generic slots', () => {
    expect(hudWeaponFrame('W10A')).toBe('weapon_w10a_machine_gun'); expect(hudWeaponFrame('w10b')).toBe('weapon_w10b_flying_needle');
    expect(hudWeaponFrame('WE10B')).toBe('weapon_we10b_pear_needle_rain'); expect(hudWeaponFrame('WE01')).toBe('weapon_we01_everlantern');
    expect(hudWeaponFrame('missing')).toBe(HUD_WEAPON_SLOT_FRAME); expect(hudPassiveFrame('P05')).toBe('passive_p05_long_incense');
    expect(hudPassiveFrame(null)).toBe(HUD_PASSIVE_SLOT_FRAME);
    const zero = buildHudSlotViews('passive', [{ id: 'P01', level: 0 }], 4, (id) => id + '灯芯');
    expect(zero[0].text).toBe('P01灯芯'); expect(zero[0].empty).toBe(false);
  });
});

describe('HUD backdrop solver', () => {
  it('starts at the safe top and ends 14px below the measured HUD bottom, never covering the full screen', () => {
    const p = planHudBackdrop(720, 1480, 48, 50, 520);
    expect(p).toEqual({ x: 0, y: 48, width: 720, height: 486, contentBottom: 520, safeTop: 48, safeBottom: 50 });
    expect(HUD_BACKDROP_PADDING_BOTTOM).toBe(14);
    expect(p.y + p.height).toBe(534); // 520 measured content bottom + 14 padding
    expect(p.height).toBeLessThan(1480 - 48 - 50);
    expect(HUD_BACKDROP_ALPHA / 255).toBeGreaterThanOrEqual(0.9);
  });
  it('grows with wrapped HUD rows and shifts with safeTop / toast reserve', () => {
    const base = planHudBackdrop(720, 1480, 48, 40, 520);
    const tallerRows = planHudBackdrop(720, 1480, 48, 40, 615); // additional wrapped row/announcement
    expect(tallerRows.height).toBeGreaterThan(base.height);
    expect(tallerRows.height - base.height).toBe(95);
    const reserved = planHudBackdrop(720, 1480, 48, 40, 588); // toast reserve pushed every HUD row down
    expect(reserved.height - base.height).toBe(68);
    expect(reserved.y + reserved.height - (base.y + base.height)).toBe(68);
    const notched = planHudBackdrop(720, 1480, 72, 40, 544); // HUD rows moved 24px down with safeTop
    expect(notched.y).toBe(72); expect(notched.height).toBe(base.height);
    expect(notched.y + notched.height).toBe(base.y + base.height + 24);
  });
  it('clamps to the bottom safe boundary and guards non-finite inputs', () => {
    const clamped = planHudBackdrop(720, 700, 48, 80, 650);
    expect(clamped.y).toBe(48); expect(clamped.y + clamped.height).toBe(620); // H - safeBottom
    expect(clamped.height).toBe(572);
    const guarded = planHudBackdrop(720, 1480, Number.NaN, -10, Number.NaN);
    expect(guarded.y).toBe(0); expect(guarded.safeBottom).toBe(0); expect(guarded.height).toBe(14);
  });
});
