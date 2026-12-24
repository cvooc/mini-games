/** Pure display feedback regressions for QA observations: disabled buttons, leaked engine tokens, raw storage errors. */
import { describe, expect, it } from 'vitest';
import { friendlyStorageFailureNotice, nativeAnnouncementText, nativeButtonPalette } from '../../../cocos/time-survival/assets/scripts/app/native-feedback';

describe('native feedback presentation policy', () => {
  it('keeps interactive accent and standard colors distinct from their muted disabled states', () => {
    const accent = nativeButtonPalette(true, true);
    const standard = nativeButtonPalette(false, true);
    const disabledAccent = nativeButtonPalette(true, false);
    const disabledStandard = nativeButtonPalette(false, false);
    expect(accent).toEqual({ fillR: 178, fillG: 86, fillB: 42, fillA: 255, strokeA: 34 });
    expect(standard).toEqual({ fillR: 46, fillG: 62, fillB: 80, fillA: 255, strokeA: 34 });
    expect(disabledAccent).not.toEqual(accent);
    expect(disabledStandard).not.toEqual(standard);
    expect(disabledAccent.fillR).toBeLessThan(accent.fillR);
    expect(disabledAccent.fillG).toBeLessThan(accent.fillG);
    expect(disabledStandard.fillR).toBeLessThan(standard.fillR);
    expect(disabledStandard.fillA).toBe(255);
    expect(disabledAccent.strokeA).toBeLessThan(accent.strokeA);
    expect(disabledStandard.strokeA).toBeLessThan(standard.strokeA);
    expect(nativeButtonPalette(true, true)).not.toBe(accent);
  });

  it.each([['DEAD', '你已倒下'], ['STAGE CLEAR', '试炼完成'], ['RUN FAILED', '挑战失败'], ['Hidden interactable discovered', '发现隐藏交互物'], ['  DEAD  ', '你已倒下'], ['4:00 进化宝箱已出现', '4:00 进化宝箱已出现'], ['首领出现', '首领出现']])('renders engine announcement %j as %j', (raw, publicText) => {
    expect(nativeAnnouncementText(raw)).toBe(publicText);
  });

  it('never leaks unknown ASCII/debug tokens or non-string values into the HUD', () => {
    for (const raw of ['DEBUG_KILL_ALL', 'STAGE CLEAR INTERNAL', 'toString', '__proto__', '', '   ', null, undefined, 42, {}, ['DEAD']]) expect(nativeAnnouncementText(raw)).toBe('');
  });

  it('masks injected backend diagnostics behind the same actionable storage notice', () => {
    const injected = 'stage: 开发模拟：存储空间不足（配额错误）';
    const notice = friendlyStorageFailureNotice(injected);
    expect(notice).toBe('本机存档暂时无法写入，请检查可用存储空间后重试。');
    expect(notice).not.toContain('stage');
    expect(notice).not.toContain('开发模拟');
    expect(notice).not.toContain('配额');
    expect(friendlyStorageFailureNotice()).toBe(notice);
  });
});
