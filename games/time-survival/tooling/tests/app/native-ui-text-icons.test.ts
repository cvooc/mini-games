import { describe, expect, it } from 'vitest';
import { tokenizeWrapAtoms, wrapStableText } from '../../../cocos/time-survival/assets/scripts/app/native-text-wrap';
import { BUTTON_MIN_FONT_SIZE, glyphWidth, planButton, textWidth, wrapNativeText } from '../../../cocos/time-survival/assets/scripts/app/native-page-plan';
import { semanticAuxButtonIcon, semanticSettingsRowIcon, semanticUpgradeIcon, U05_SEMANTIC_ICON } from '../../../cocos/time-survival/assets/scripts/app/native-icon-semantics';
import { iconQueryIdForUpgrade } from '../../../cocos/time-survival/assets/scripts/graphics/icons';

const narrow = (cp: number, fs: number) => glyphWidth(String.fromCodePoint(cp), fs);
const strip = (s: string) => s.replace(/\s+/g, '');
describe('stable mobile text wrapping', () => {
  it('keeps numeric/Lv/percent/unit tokens whole instead of splitting a number across lines', () => {
    const atoms = tokenizeWrapAtoms('冷却 0.55 秒，伤害 +18%，Lv.3 → Lv.4');
    expect(atoms).toContain('0.55 秒');
    expect(atoms).toContain('+18%');
    expect(atoms.join('')).toBe('冷却 0.55 秒，伤害 +18%，Lv.3 → Lv.4');
    const text = '冷却 0.55 秒，伤害提升 18%，升级 Lv.3 → Lv.4，消耗 160 金币。';
    for (const width of [90, 120, 160, 220]) {
      const lines = wrapNativeText(text, width, 24);
      expect(lines.join('').replace(/\s+/g, '')).toBe(strip(text));
      expect(lines.some(l => l.includes('0.55 秒')), '0.55 秒 @' + width + ' ' + JSON.stringify(lines)).toBe(true);
      expect(lines.some(l => l.includes('18%')), '18% @' + width).toBe(true);
      expect(lines.some(l => l.includes('Lv.3')), 'Lv.3 token @' + width).toBe(true);
      expect(lines.some(l => l.includes('Lv.4')), 'Lv.4 token @' + width).toBe(true);
      if (textWidth('Lv.3 → Lv.4，', 24) <= width) expect(lines.some(l => l.includes('Lv.3 → Lv.4')), 'Lv range @' + width).toBe(true);
      for (const line of lines) expect(textWidth(line, 24)).toBeLessThanOrEqual(width + 0.01);
    }
  });
  it('keeps closing punctuation and short parenthetical groups readable, and avoids a one-character last line', () => {
    const lines = wrapNativeText('可雇用（未取得资格），继续守夜。', 144, 24);
    expect(lines.join('').replace(/\s+/g, '')).toBe('可雇用（未取得资格），继续守夜。');
    for (const line of lines) {
      expect(line).not.toMatch(/^[，。、；：！？）》】」』]/);
    }
    const group = wrapNativeText('可雇用（未取得资格）', 24 * 8, 24);
    expect(group.some(l => l.includes('（未取得资格）')), JSON.stringify(group)).toBe(true);
    const balanced = wrapStableText('灯火伤害', 24, 72, (_cp, fs) => fs);
    expect(balanced).toEqual(['灯火', '伤害']);
  });
  it('wraps authored lines without dropping copy and handles long runs', () => {
    const copy = '达成条件：在任意一局中开启 2 个普通宝箱。\n奖励：称号与 30 金币。\n进度：1/2';
    const lines = wrapNativeText(copy, 140, 24);
    expect(lines.join('').replace(/\s+/g, '')).toBe(strip(copy));
    expect(lines).not.toContain('|');
    const long = wrapStableText('ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789', 24, 120, narrow);
    expect(long.join('')).toBe('ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789');
    expect(long.length).toBeGreaterThan(1);
    for (const line of long) expect(textWidth(line, 24)).toBeLessThanOrEqual(120.01);
  });
});

describe('button plan readability and growth', () => {
  const icon = { x: 20, w: 32 };
  it('uses the 28px readable floor for one-line fitting and never shrinks below it', () => {
    expect(BUTTON_MIN_FONT_SIZE).toBe(28);
    // Label slot = width - icon/left inset (60) - padding (12) = 112; 4 wide chars are 120px @30, 112px @28.
    const p = planButton('刷新强化', 184, 88, 30, 40);
    expect(p.fontSize).toBe(28);
    expect(p.lines).toEqual(['刷新强化']);
    expect(textWidth(p.lines[0]!, p.fontSize)).toBeLessThanOrEqual(p.label.w + 0.01);
    expect(p.label.y).toBeGreaterThanOrEqual(0);
    expect(p.label.y + p.label.h).toBeLessThanOrEqual(p.height);
    expect(p.label.x).toBeGreaterThanOrEqual(icon.x + icon.w);
    const wider = planButton('未取得资格', 220, 88, 30, 40);
    expect(wider.fontSize).toBeGreaterThanOrEqual(BUTTON_MIN_FONT_SIZE);
    expect(wider.fontSize).toBeLessThanOrEqual(30);
    expect(wider.lines).toHaveLength(1);
    expect(textWidth(wider.lines[0]!, wider.fontSize)).toBeLessThanOrEqual(wider.label.w + 0.01);
  });
  it('wraps the real disabled-upgrade action at 30px and grows instead of dropping below 28px', () => {
    const raw = '刷新强化（次数不足）';
    for (const width of [220, 322, 330]) {
      const p = planButton(raw, width, 96, 30, 40);
      expect(p.fontSize).toBeGreaterThanOrEqual(28);
      expect(p.fontSize).toBe(30);
      expect(p.lines.length).toBeGreaterThan(1);
      expect(p.lines.join('')).toBe(raw);
      expect(p.height).toBeGreaterThan(96);
      for (const line of p.lines) expect(textWidth(line, p.fontSize)).toBeLessThanOrEqual(p.label.w + 0.01);
      expect(p.label.y).toBeGreaterThanOrEqual(0);
      expect(p.label.y + p.label.h).toBeLessThanOrEqual(p.height);
      expect(p.icon.y + p.icon.h).toBeLessThanOrEqual(p.height);
      expect(p.label.x).toBeGreaterThanOrEqual(p.icon.x + p.icon.w);
    }
  });
  it('never clips: long body copy wraps and the button grows above its minimum', () => {
    const p = planButton('升到 Lv.4 需要 160 金币；当前金币不足，还差 80 金币，继续守夜可自然获得。', 240, 72, 30, 40);
    // Shrinking cannot make the whole phrase fit, so keep the original 30px and add wrapped lines instead.
    expect(p.fontSize).toBe(30);
    expect(p.fontSize).toBeGreaterThanOrEqual(BUTTON_MIN_FONT_SIZE);
    expect(p.lines.length).toBeGreaterThan(1);
    expect(p.height).toBeGreaterThan(72);
    expect(p.label.h).toBe(p.lines.length * p.lineHeight + 4);
    expect(p.label.y + p.label.h).toBeLessThanOrEqual(p.height);
    expect(p.icon.y + p.icon.h).toBeLessThanOrEqual(p.height);
    const joined = p.lines.join('').replace(/\s+/g, '');
    expect(joined).toBe('升到Lv.4需要160金币；当前金币不足，还差80金币，继续守夜可自然获得。');
  });
});

describe('semantic icon bindings use only existing truthful runtime frames', () => {
  it('routes only U05 away from the pointer hand and preserves every other upgrade icon', () => {
    expect(U05_SEMANTIC_ICON).toBe('ach_a03_spark_on_wick');
    expect(semanticUpgradeIcon('U05')).toBe('ach_a03_spark_on_wick');
    expect(semanticUpgradeIcon(' u05 ')).toBe('ach_a03_spark_on_wick');
    for (const id of ['U01','U02','U03','U04','U06','U07','U08','U09','U10','U11','U12']) {
      const key = iconQueryIdForUpgrade(id); expect(key).toBeTruthy(); expect(semanticUpgradeIcon(id)).toBe(key); expect(semanticUpgradeIcon(id)).not.toBe('upgrade05_finger_flame');
    }
  });
  it('uses coin/codex for semantic footer commands and never leaves the generic confirm tick on them', () => {
    expect(semanticAuxButtonIcon('GrowthPanel', '每日额外金币（开发模拟）')).toBe('ui_coin');
    expect(semanticAuxButtonIcon('GrowthPanel', '确认')).toBeNull();
    expect(semanticAuxButtonIcon('AchievementsPanel', '打开图鉴')).toBe('ui_codex');
    expect(semanticAuxButtonIcon('CodexPanel', '子筛：基础')).toBe('ui_codex');
    expect(semanticAuxButtonIcon('CodexPanel', '筛选：进化')).toBe('ui_codex');
    expect(semanticAuxButtonIcon('CodexPanel', '取消')).toBeNull();
    for (const key of ['ui_coin', 'ui_codex']) expect(key).not.toBe('ui_confirm');
  });
  it('maps settings rows to truthful frames instead of the crown warning or another unrelated art', () => {
    const rows: Array<[string, string]> = [['背景音乐', 'ui_music'], ['音效音量', 'ui_sfx'], ['屏幕震动', 'ui_settings'], ['伤害数字', 'ui_stats'], ['高对比模式', 'ui_title_emblem'], ['隐私与用户协议', 'ui_lock'], ['重置存档', 'ui_lock']];
    for (const [label, key] of rows) expect(semanticSettingsRowIcon(label), label).toBe(key);
    expect(semanticSettingsRowIcon('屏幕震动')).not.toBe('ui_boss_warning');
    expect(semanticSettingsRowIcon('未知')).toBeNull();
  });
});
