/** Pure route-stack / modal-stack rules from docs/13 §8 (no DOM, no Cocos imports). */
import { describe, it, expect } from 'vitest';
import { Router, canOpenModal, clampScroll, ALL_UIS } from '../../../cocos/time-survival/assets/scripts/app/router';
import type { ModalKind, ModalSpec } from '../../../cocos/time-survival/assets/scripts/app/router';

describe('Router stack', () => {
  it('pushes, replaces and pops frames with immutable snapshots', () => {
    const r = new Router();
    r.reset([{ ui: 'UI03' }, { ui: 'UI04', mode: 'start' }, { ui: 'UI05', params: { stageId: 'S01' } }]);
    expect(r.depth).toBe(3);
    expect(r.top?.ui).toBe('UI05');
    expect(r.findTop('UI04')).toBe(1);
    expect(r.findTop('UI17')).toBe(-1);
    const snap = r.snapshot();
    snap[2]!.params!.stageId = 'HACK';
    snap.pop();
    expect(r.top?.params?.stageId).toBe('S01');
    expect(r.depth).toBe(3);
    r.replaceTop({ ui: 'UI13' });
    expect(r.stack.map((f) => f.ui)).toEqual(['UI03', 'UI04', 'UI13']);
    const popped = r.pop();
    expect(popped?.ui).toBe('UI13');
    expect(r.top?.ui).toBe('UI04');
  });

  it('replaces an empty stack by pushing, and reset replaces every frame', () => {
    const r = new Router();
    r.replaceTop({ ui: 'UI01' });
    expect(r.stack).toEqual([{ ui: 'UI01', params: undefined }]);
    r.push({ ui: 'UI04', mode: 'start' });
    r.reset([{ ui: 'UI03' }, { ui: 'UI04', mode: 'start' }, { ui: 'UI05' }]);
    expect(r.stack.map((f) => f.ui)).toEqual(['UI03', 'UI04', 'UI05']);
    expect(r.stack[1]!.mode).toBe('start');
  });

  it('supports every UI page ID and the restart/again/settlement back stacks from docs/13', () => {
    expect(ALL_UIS).toHaveLength(18);
    const r = new Router();
    // pause: [UI03, UI04, UI05, UI13, UI16]; continue pops back to UI13.
    r.reset([{ ui: 'UI03' }, { ui: 'UI04' }, { ui: 'UI05' }, { ui: 'UI13' }, { ui: 'UI16' }]);
    expect(r.pop()?.ui).toBe('UI16');
    expect(r.top?.ui).toBe('UI13');
    // restart_run resets base [UI03,UI04,UI05] + UI12.
    r.reset([{ ui: 'UI03' }, { ui: 'UI04' }, { ui: 'UI05' }, { ui: 'UI12', mode: 'restart' }]);
    expect(r.top?.mode).toBe('restart');
    // settlement pushes UI07 then returns to UI17.
    r.push({ ui: 'UI17' }); r.push({ ui: 'UI07' });
    expect(r.pop()?.ui).toBe('UI07'); expect(r.top?.ui).toBe('UI17');
  });
});

describe('Modal stack rules', () => {
  it('allows a modal over nothing, and only MD07 may stack over another modal', () => {
    const base: ModalSpec = { kind: 'MD01', openedAt: 0 };
    expect(canOpenModal(null, 'MD01')).toBe(true);
    expect(canOpenModal(null, 'MD09')).toBe(true);
    expect(canOpenModal(base, 'MD07')).toBe(true);
    for (const k of ['MD01','MD08','MD09'] as ModalKind[]) expect(canOpenModal(base, k)).toBe(false);
    const save = { kind: 'MD07', openedAt: 1 } as ModalSpec;
    expect(canOpenModal(save, 'MD07')).toBe(true);
    expect(canOpenModal(save, 'MD01')).toBe(false);
  });
});

describe('clampScroll', () => {
  it('clamps to [0, contentHeight - viewHeight] and treats short content as zero', () => {
    expect(clampScroll(-50, 1000, 400)).toBe(0);
    expect(clampScroll(123, 1000, 400)).toBe(123);
    expect(clampScroll(9999, 1000, 400)).toBe(600);
    expect(clampScroll(10, 200, 400)).toBe(0);
    expect(clampScroll(Number.NaN, 1000, 400)).toBe(0);
  });
});