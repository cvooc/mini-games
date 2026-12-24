import { describe, expect, it } from 'vitest';
import {
  ToastController, TOAST_BAND_BASE_HEIGHT, TOAST_ENTER_MS, TOAST_EXIT_MS, TOAST_HOLD_MS,
  TOAST_LONG_HOLD_MS, TOAST_MAX_QUEUE, TOAST_MAX_WIDTH, TOAST_MERGE_MS, detectReducedMotion,
  measureToast, wrapToastLines,
} from '../../../cocos/time-survival/assets/scripts/app/native-toast';

const VIEW = { width: 720, height: 1480, safeTop: 40, safeBottom: 20 };

describe('toast text measurement', () => {
  it('sizes a short single-line toast to its text instead of a fixed wide box', () => {
    const m = measureToast('已保存', { viewportWidth: 720 });
    expect(m.lineCount).toBe(1);
    expect(m.lines).toEqual(['已保存']);
    expect(m.width).toBe(3 * 24 + 36);
    expect(m.width).toBeLessThan(TOAST_MAX_WIDTH);
    expect(m.height).toBe(34 + 20);
    expect(m.long).toBe(false);
  });

  it('wraps long Chinese without dropping code points and marks it long', () => {
    const raw = '无法继续这次操作，请检查网络连接后重试。当前奖励仍然保留，不会重复扣除，也不会丢失已经保存的进度。请稍候再试一次。';
    const m = measureToast(raw, { viewportWidth: 720 });
    expect(m.lineCount).toBeGreaterThan(2);
    expect(m.long).toBe(true);
    expect(m.width).toBeLessThanOrEqual(TOAST_MAX_WIDTH);
    expect(m.height).toBe(m.lineCount * 34 + 20);
    expect(m.lines.join('')).toBe(raw);
    expect(m.lines.join('\n')).not.toContain('…');
  });

  it('preserves explicit newlines and splits an unbroken ASCII token without truncation', () => {
    const raw = '第一行\n第二行\n' + 'A'.repeat(80);
    const m = measureToast(raw, { viewportWidth: 720 });
    expect(m.lines[0]).toBe('第一行');
    expect(m.lines[1]).toBe('第二行');
    expect(m.long).toBe(true);
    expect(m.lines.slice(2).join('')).toBe('A'.repeat(80));
    expect(m.width).toBeLessThanOrEqual(TOAST_MAX_WIDTH);
  });

  it('narrows to a narrow viewport content width', () => {
    const m = measureToast('这是一条需要折行的提示文字', { viewportWidth: 360 });
    expect(m.maxWidth).toBeLessThanOrEqual(296);
    expect(m.width).toBeLessThanOrEqual(m.maxWidth);
    expect(m.lines.join('')).toBe('这是一条需要折行的提示文字');
  });

  it('handles empty and whitespace text safely', () => {
    expect(wrapToastLines('   ', 300)).toEqual(['']);
    const m = measureToast('', { viewportWidth: 720 });
    expect(m.lineCount).toBe(1);
    expect(m.width).toBe(96);
  });
});

describe('toast state machine timing', () => {
  it('starts above the safe area and slides down with fade-in over 120ms, then holds', () => {
    const c = new ToastController(VIEW);
    c.setRouteScope('home', 0);
    expect(c.enqueue('常规提示', 0)).toBe('queued');
    const first = c.getVisual();
    expect(first.phase).toBe('entering');
    expect(first.visible).toBe(true);
    expect(first.opacity).toBe(0);
    expect(first.offsetY).toBeGreaterThan(0);
    // The whole rect starts above the screen top (UI y = H/2 is the top edge).
    // The bottom edge of the sliding rect starts at the screen top (UI y=H/2), i.e. wholly above it.
    expect(first.y - first.height / 2).toBeCloseTo(VIEW.height / 2, 5);
    expect(first.targetY).toBe(VIEW.height / 2 - VIEW.safeTop - 12 - first.height / 2);
    expect(first.targetY + first.height / 2).toBe(VIEW.height / 2 - VIEW.safeTop - 12);

    c.tick(60);
    const mid = c.getVisual();
    expect(mid.phase).toBe('entering');
    expect(mid.progress).toBeCloseTo(0.5, 5);
    expect(mid.opacity).toBeGreaterThan(0.8);
    expect(mid.offsetY).toBeGreaterThan(0);
    expect(mid.offsetY).toBeLessThan(first.offsetY);
    expect(mid.y).toBeLessThan(first.y);
    expect(mid.holdRemainingMs).toBe(0);

    c.tick(60);
    const held = c.getVisual();
    expect(held.phase).toBe('holding');
    expect(held.y).toBe(held.targetY);
    expect(held.offsetY).toBe(0);
    expect(held.opacity).toBe(1);
    expect(held.holdRemainingMs).toBe(TOAST_HOLD_MS);

    // Hold timing starts when entering completes, not when enqueue happened.
    c.tick(TOAST_HOLD_MS - 1);
    expect(c.getVisual().phase).toBe('holding');
    c.tick(1);
    expect(c.getVisual().phase).toBe('exiting');
    c.tick(60);
    const exitMid = c.getVisual();
    expect(exitMid.phase).toBe('exiting');
    expect(exitMid.offsetY).toBeGreaterThan(0);
    expect(exitMid.y).toBeGreaterThan(exitMid.targetY);
    expect(exitMid.opacity).toBeLessThan(1);
    expect(exitMid.opacity).toBeGreaterThan(0);
    c.tick(60);
    const done = c.getVisual();
    expect(done.phase).toBe('hidden');
    expect(done.visible).toBe(false);
    expect(done.opacity).toBe(0);
  });

  it('uses 3200ms hold for long (>2 lines) messages and keeps full text visible', () => {
    const c = new ToastController(VIEW);
    c.setRouteScope('home', 0);
    const longText = '长消息第一行\n长消息第二行\n长消息第三行：这一整段必须完整保留，不允许缩写或省略号，也不能截断结尾。';
    c.enqueue(longText, 0);
    expect(c.getVisual().lines.length).toBeGreaterThan(2);
    c.tick(TOAST_ENTER_MS);
    const held = c.getVisual();
    expect(held.phase).toBe('holding');
    expect(held.holdRemainingMs).toBe(TOAST_LONG_HOLD_MS);
    expect(held.text.replace(/\n/g, '')).toContain('不能截断结尾');
    c.tick(TOAST_HOLD_MS + 500);
    expect(c.getVisual().phase).toBe('holding');
    c.tick(TOAST_LONG_HOLD_MS - TOAST_HOLD_MS - 500 - 1);
    expect(c.getVisual().phase).toBe('holding');
    c.tick(1);
    expect(c.getVisual().phase).toBe('exiting');
  });

  it('reserves a taller notification band only for tall toasts and stays below safeTop', () => {
    const c = new ToastController(VIEW);
    c.setRouteScope('home', 0);
    expect(c.getReservedBandHeight()).toBe(VIEW.safeTop + TOAST_BAND_BASE_HEIGHT);
    expect(c.getReservedBandHeight()).toBeGreaterThanOrEqual(VIEW.safeTop + TOAST_BAND_BASE_HEIGHT);
    c.enqueue('第一行\n第二行\n第三行\n第四行\n第五行\n第六行\n第七行', 0);
    const v = c.getVisual();
    const band = c.getReservedBandHeight();
    expect(band).toBeGreaterThan(VIEW.safeTop + TOAST_BAND_BASE_HEIGHT);
    expect(band).toBeGreaterThanOrEqual(VIEW.safeTop + 12 + v.height + 12);
    const bottomFromTop = VIEW.height / 2 - (v.targetY - v.height / 2) + v.offsetY;
    expect(bottomFromTop).toBeGreaterThanOrEqual(VIEW.safeTop);
    expect(VIEW.safeTop + band).toBeGreaterThanOrEqual(VIEW.safeTop + 12 + v.height + 12);
  });

  it('keeps queue FIFO, caps active + pending at 8, and only enters the next after full exit', () => {
    const c = new ToastController(VIEW);
    c.setRouteScope('battle', 0);
    expect(c.enqueue('消息0', 0)).toBe('queued');
    for (let i = 1; i < TOAST_MAX_QUEUE; i += 1) expect(c.enqueue(`消息${i}`, i)).toBe('queued');
    expect(c.enqueue('消息8', 20)).toBe('dropped');
    expect(c.getDebugState().queueLength).toBe(TOAST_MAX_QUEUE - 1);
    c.tick(TOAST_ENTER_MS);
    expect(c.getVisual().phase).toBe('holding');
    c.tick(TOAST_HOLD_MS);
    expect(c.getVisual().phase).toBe('exiting');
    expect(c.getVisual().rawText).toBe('消息0');
    c.tick(TOAST_EXIT_MS - 1);
    expect(c.getVisual().phase).toBe('exiting');
    c.tick(1);
    const next = c.getVisual();
    expect(next.phase).toBe('entering');
    expect(next.rawText).toBe('消息1');
    expect(next.opacity).toBe(0);
    // Drain and verify FIFO order with no skipped entries.
    const seen: string[] = [next.rawText];
    for (let n = 0; n < 20; n += 1) {
      c.tick(TOAST_ENTER_MS + TOAST_HOLD_MS + TOAST_EXIT_MS);
      const cur = c.getVisual();
      if (cur.phase === 'hidden') break;
      if (cur.phase === 'entering') seen.push(cur.rawText);
    }
    expect(seen).toEqual(['消息1', '消息2', '消息3', '消息4', '消息5', '消息6', '消息7']);
  });

  it('merges identical text submitted within 500ms but accepts it at/after the boundary', () => {
    const c = new ToastController(VIEW);
    c.setRouteScope('battle', 1000);
    expect(c.enqueue('网络异常', 1000)).toBe('queued');
    expect(c.enqueue('网络异常', 1100)).toBe('merged');
    expect(c.enqueue('网络异常', 1499)).toBe('merged');
    expect(c.getDebugState().queueLength).toBe(0);
    expect(c.enqueue('网络异常', 1500)).toBe('queued');
    expect(c.getDebugState().queueLength).toBe(1);
    expect(c.enqueue('另一条提示', 1501)).toBe('queued');
    expect(c.getDebugState().queueLength).toBe(2);
    expect(c.enqueue('   ', 1502)).toBe('empty');
  });
});

describe('toast reduced motion', () => {
  it('detects the media query and an explicit override without DOM access', () => {
    expect(detectReducedMotion({})).toBe(false);
    expect(detectReducedMotion({ matchMedia: (q: string) => ({ matches: q.includes('prefers-reduced-motion: reduce') }) })).toBe(true);
    expect(detectReducedMotion({ matchMedia: () => ({ matches: false }) })).toBe(false);
    expect(detectReducedMotion({ __TIME_SURVIVAL_REDUCED_MOTION__: true })).toBe(true);
    expect(detectReducedMotion(null)).toBe(false);
  });

  it('fades in/out in place for the same durations and does not change hold or queue timing', () => {
    const normal = new ToastController(VIEW);
    const reduced = new ToastController(VIEW);
    normal.setRouteScope('battle', 0);
    reduced.setRouteScope('battle', 0);
    normal.enqueue('提示一', 0); normal.enqueue('提示二', 1);
    reduced.enqueue('提示一', 0); reduced.enqueue('提示二', 1);
    reduced.setReducedMotion(true);
    for (const c of [normal, reduced]) {
      const first = c.getVisual();
      if (c === normal) expect(first.offsetY).toBeGreaterThan(0);
      if (c === reduced) expect(first.offsetY).toBe(0);
      c.tick(60);
      const mid = c.getVisual();
      expect(mid.opacity).toBeGreaterThan(0);
      expect(mid.opacity).toBeLessThan(1);
    }
    expect(reduced.getVisual().y).toBe(reduced.getVisual().targetY);
    expect(reduced.getVisual().offsetY).toBe(0);
    expect(reduced.getReservedBandHeight()).toBe(normal.getReservedBandHeight());
    for (const c of [normal, reduced]) c.tick(60);
    expect(normal.getVisual().phase).toBe('holding');
    expect(reduced.getVisual().phase).toBe('holding');
    expect(normal.getVisual().holdRemainingMs).toBe(reduced.getVisual().holdRemainingMs);
    for (const c of [normal, reduced]) c.tick(TOAST_HOLD_MS + TOAST_EXIT_MS / 2);
    const nExit = normal.getVisual();
    const rExit = reduced.getVisual();
    expect(nExit.phase).toBe('exiting');
    expect(rExit.phase).toBe('exiting');
    expect(rExit.y).toBe(rExit.targetY);
    expect(rExit.offsetY).toBe(0);
    expect(rExit.opacity).toBeCloseTo(nExit.opacity, 5);
    for (const c of [normal, reduced]) c.tick(TOAST_EXIT_MS / 2);
    expect(reduced.getVisual().rawText).toBe('提示二');
    expect(reduced.getVisual().phase).toBe('entering');
    expect(reduced.getVisual().y).toBe(reduced.getVisual().targetY);
  });
});

describe('toast route and modal scopes', () => {
  it('hides and pauses the background queue during a modal, keeps modal toasts separate, and resumes base on close', () => {
    const c = new ToastController(VIEW);
    c.setRouteScope('battle', 0);
    c.enqueue('普通提示A', 0);
    c.enqueue('普通提示B', 1);
    c.tick(120);
    expect(c.getVisual().phase).toBe('holding');
    expect(c.getVisual().rawText).toBe('普通提示A');

    c.openModalScope('death-offer');
    expect(c.getVisual().visible).toBe(false);
    expect(c.getVisual().phase).toBe('hidden');
    // Background timer must not advance while the modal covers it.
    c.tick(100000);
    expect(c.getDebugState().baseQueueLength).toBe(1);
    expect(c.getDebugState().activeScope).toBe('death-offer');

    c.enqueue('模态内提示', 100);
    c.tick(TOAST_ENTER_MS);
    expect(c.getVisual().rawText).toBe('模态内提示');
    expect(c.getVisual().phase).toBe('holding');

    c.closeModalScope('death-offer');
    const resumed = c.getVisual();
    expect(resumed.rawText).toBe('普通提示A');
    expect(resumed.phase).toBe('holding');
    expect(resumed.holdRemainingMs).toBe(TOAST_HOLD_MS);
    c.tick(TOAST_HOLD_MS);
    expect(c.getVisual().phase).toBe('exiting');
    expect(c.getVisual().rawText).toBe('普通提示A');
    c.tick(TOAST_EXIT_MS);
    expect(c.getVisual().rawText).toBe('普通提示B');
    expect(c.getVisual().phase).toBe('entering');
    // Dismissed modal toast must never leak into the background queue.
    for (let i = 0; i < 4; i += 1) c.tick(TOAST_ENTER_MS + TOAST_HOLD_MS + TOAST_EXIT_MS);
    expect(c.getVisual().rawText).not.toBe('模态内提示');
  });

  it('pauses a base entering animation mid-flight while modal is open and resumes it', () => {
    const c = new ToastController(VIEW);
    c.setRouteScope('battle', 0);
    c.enqueue('正在入场', 0);
    c.tick(60);
    const before = c.getVisual();
    c.openModalScope('victory-choice');
    c.tick(500);
    expect(c.getVisual().visible).toBe(false);
    c.closeModalScope('victory-choice');
    const after = c.getVisual();
    expect(after.phase).toBe('entering');
    expect(after.offsetY).toBeCloseTo(before.offsetY, 5);
    c.tick(60);
    expect(c.getVisual().phase).toBe('holding');
  });

  it('closing a modal clears its own animation and queue', () => {
    const c = new ToastController(VIEW);
    c.setRouteScope('battle', 0);
    c.openModalScope('revive-confirm');
    c.enqueue('模态一', 0); c.enqueue('模态二', 1);
    c.tick(60);
    c.closeModalScope('revive-confirm');
    expect(c.getVisual().visible).toBe(false);
    c.tick(10000);
    expect(c.getVisual().visible).toBe(false);
    expect(c.getDebugState().queueLength).toBe(0);
  });

  it('route change clears old queues/animations and rejects stale async deliveries', () => {
    const c = new ToastController(VIEW);
    c.setRouteScope('battle', 0);
    const battleTicket = c.captureTicket();
    c.enqueue('战斗提示', 0); c.enqueue('队列提示', 1);
    c.tick(60);
    c.setRouteScope('settlement', 2);
    expect(c.getVisual().visible).toBe(false);
    expect(c.getDebugState().queueLength).toBe(0);
    expect(c.enqueue('旧页异步错误', 3, { ticket: battleTicket })).toBe('stale');
    c.tick(5000);
    expect(c.getVisual().visible).toBe(false);

    const settlementTicket = c.captureTicket();
    c.setRouteScope('settlement', 10);
    expect(c.enqueue('同页', 11, { ticket: settlementTicket })).toBe('queued');
    c.openModalScope('settlement-confirm');
    expect(c.enqueue('误投背景', 12, { ticket: settlementTicket })).toBe('stale');
    expect(c.getVisual().visible).toBe(false);
    c.closeModalScope('settlement-confirm');
    expect(c.getVisual().rawText).toBe('同页');
  });

  it('closes the modal scope on a same-route re-scope while preserving the paused base queue', () => {
    const c = new ToastController(VIEW);
    c.setRouteScope('battle', 0);
    c.enqueue('普通提示', 0);
    c.tick(TOAST_ENTER_MS);
    c.openModalScope('death-offer');
    c.enqueue('模态提示', 1);
    expect(c.setRouteScope('battle', 2)).toBe(true);
    expect(c.getDebugState().modalScope).toBeNull();
    expect(c.getDebugState().baseQueueLength).toBe(0);
    const resumed = c.getVisual();
    expect(resumed.visible).toBe(true);
    expect(resumed.rawText).toBe('普通提示');
    expect(resumed.phase).toBe('holding');
    c.tick(TOAST_HOLD_MS + TOAST_EXIT_MS);
    expect(c.getVisual().visible).toBe(false);
  });

  it('clearing a scope advances its epoch so old async tickets cannot revive it', () => {
    const c = new ToastController(VIEW);
    c.setRouteScope('battle', 0);
    const oldTicket = c.captureTicket();
    c.enqueue('旧提示', 1);
    c.clearScope();
    expect(c.enqueue('过期异步', 2, { ticket: oldTicket })).toBe('stale');
    expect(c.getVisual().visible).toBe(false);
    const fresh = c.captureTicket();
    expect(fresh.epoch).toBeGreaterThan(oldTicket.epoch);
    expect(c.enqueue('新提示', 3, { ticket: fresh })).toBe('queued');
    // Clearing an explicit background scope works the same way.
    c.openModalScope('death-offer');
    c.clearScope('battle');
    expect(c.enqueue('旧背景异步', 4, { ticket: fresh })).toBe('stale');
    c.closeModalScope('death-offer');
    expect(c.getVisual().visible).toBe(false);
  });

  it('sanitises non-finite/negative timings to finite defaults and keeps explicit zero', () => {
    const c = new ToastController(VIEW);
    c.setRouteScope('battle', 0);
    c.enqueue('异常时长', 0, { holdMs: Number.NaN, longHoldMs: -50, enterMs: Number.POSITIVE_INFINITY, exitMs: -1 });
    c.tick(TOAST_ENTER_MS);
    expect(c.getVisual().phase).toBe('holding');
    expect(c.getVisual().holdRemainingMs).toBe(TOAST_HOLD_MS);
    c.tick(TOAST_HOLD_MS);
    expect(c.getVisual().phase).toBe('exiting');
    c.tick(TOAST_EXIT_MS - 1);
    expect(c.getVisual().phase).toBe('exiting');
    c.tick(1);
    expect(c.getVisual().visible).toBe(false);
    c.enqueue('立即显示与退出', 10, { enterMs: 0, holdMs: 0, exitMs: 0 });
    c.tick(0);
    expect(c.getVisual().phase).toBe('holding');
    c.tick(0);
    expect(c.getVisual().phase).toBe('exiting');
    c.tick(0);
    expect(c.getVisual().visible).toBe(false);
  });

  it('does not burn multiple queued toasts when one huge dt arrives after suspension', () => {
    const c = new ToastController(VIEW);
    c.setRouteScope('battle', 0);
    c.enqueue('第一条', 0); c.enqueue('第二条', 1); c.enqueue('第三条', 2);
    c.tick(100000);
    expect(c.getVisual().visible).toBe(true);
    expect(c.getVisual().rawText).toBe('第二条');
    expect(c.getVisual().phase).toBe('entering');
    expect(c.getVisual().progress).toBe(0);
    expect(c.getDebugState().queueLength).toBe(1);
    // The first frame(s) of the new toast must still receive its full animation/hold.
    c.tick(TOAST_ENTER_MS - 1);
    expect(c.getVisual().rawText).toBe('第二条');
    expect(c.getVisual().phase).toBe('entering');
    c.tick(1);
    expect(c.getVisual().phase).toBe('holding');
    expect(c.getVisual().holdRemainingMs).toBe(TOAST_HOLD_MS);
  });
});
