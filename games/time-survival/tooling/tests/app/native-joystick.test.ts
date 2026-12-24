/**
 * Regression: real NativeApp.localTouch points are UI-space with y up.
 * Dragging a finger up the screen must move the player up in simulation space
 * (negative y), and the knob offset follows the finger (positive UI y).
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { sampleJoystick, isInsideJoystickDeadzone, JOYSTICK_KNOB_RADIUS } from '../../../cocos/time-survival/assets/scripts/app/native-joystick';

describe('NativeApp touch coordinates -> simulation joystick', () => {
  it('drags up (UI y grows) to sim (0,-1) and keeps the knob with the finger', () => {
    const start = { x: 0, y: 0 };
    const frame = sampleJoystick(start, { x: 0, y: 60 });
    expect(frame.move).toEqual({ x: 0, y: -1 });
    expect(frame.knob).toEqual({ x: 0, y: 60 });
    expect(frame.deadzone).toBe(false);
  });

  it('drags down to sim (0,+1), and left/right to negative/positive sim x', () => {
    const o = { x: 0, y: 0 };
    expect(sampleJoystick(o, { x: 0, y: -60 }).move).toEqual({ x: 0, y: 1 });
    expect(sampleJoystick(o, { x: -60, y: 0 }).move).toEqual({ x: -1, y: 0 });
    expect(sampleJoystick(o, { x: 60, y: 0 }).move).toEqual({ x: 1, y: 0 });
    const diagonal = sampleJoystick(o, { x: -60, y: -60 }).move;
    expect(diagonal.x).toBeCloseTo(-Math.SQRT1_2, 10);
    expect(diagonal.y).toBeCloseTo(Math.SQRT1_2, 10);
    expect(Math.hypot(diagonal.x, diagonal.y)).toBeCloseTo(1, 10);
    expect(sampleJoystick(o, { x: 30, y: 30 }).move.y).toBeCloseTo(-Math.SQRT1_2, 10);
  });

  it('works for real converted local points offset from the layer origin', () => {
    // localTouch(): convertToNodeSpaceAR on a 720x1280 battle layer with 0.5 anchors.
    // Touching at UI (360,800) yields about (0,-560); dragging up 70 yields (0,-490).
    const origin = { x: -8, y: -560 };
    const current = { x: -8, y: -490 };
    expect(sampleJoystick(origin, current).move).toEqual({ x: 0, y: -1 });
    expect(sampleJoystick(origin, current).knob).toEqual({ x: 0, y: 70 });
  });

  it('keeps a zero vector inside the 8px deadzone and neutralises the knob', () => {
    const o = { x: 10, y: 20 };
    expect(sampleJoystick(o, { x: 10, y: 28 })).toEqual({ move: { x: 0, y: 0 }, knob: { x: 0, y: 0 }, deadzone: true });
    expect(sampleJoystick(o, { x: 10, y: 29 }).move).toEqual({ x: 0, y: -1 });
    expect(sampleJoystick(o, { x: 19, y: 20 }).move).toEqual({ x: 1, y: 0 });
    expect(isInsideJoystickDeadzone(o, { x: 10, y: 28 })).toBe(true);
    expect(isInsideJoystickDeadzone(o, { x: 10, y: 29 })).toBe(false);
  });

  it('clamps the knob to the 70px circular rail without changing the move octant', () => {
    const frame = sampleJoystick({ x: 0, y: 0 }, { x: 300, y: -400 });
    expect(frame.move.x).toBeCloseTo(Math.SQRT1_2, 10);
    expect(frame.move.y).toBeCloseTo(Math.SQRT1_2, 10);
    expect(Math.hypot(frame.move.x, frame.move.y)).toBeCloseTo(1, 10);
    expect(frame.knob).toEqual({ x: 42, y: -56 });
    expect(Math.hypot(frame.knob.x, frame.knob.y)).toBe(JOYSTICK_KNOB_RADIUS);
  });

  it('neutralises non-finite samples instead of leaking NaN into the sim', () => {
    const frame = sampleJoystick({ x: 0, y: 0 }, { x: Number.NaN, y: 50 });
    expect(frame.move).toEqual({ x: 0, y: 0 });
    expect(frame.knob).toEqual({ x: 0, y: 0 });
    expect(frame.deadzone).toBe(true);
  });
});

describe('NativeApp production touch path wiring', () => {
  const source = readFileSync(resolve(process.cwd(), 'cocos/time-survival/assets/scripts/cocos/NativeApp.ts'), 'utf8');
  it('onTouchMove delegates to sampleJoystick and no longer keeps the inverted formula', () => {
    const start = source.indexOf('private onTouchMove(e: EventTouch): void {');
    expect(start).toBeGreaterThan(0);
    const end = source.indexOf('private onTouchEnd(e: EventTouch): void {', start);
    const body = source.slice(start, end);
    expect(body).toContain('sampleJoystick({ x: this.joyOx, y: this.joyOy }, this.localTouch(e))');
    expect(body).toContain('this.moveX = frame.move.x; this.moveY = frame.move.y;');
    expect(body).toContain('this.joystickKnob.setPosition(frame.knob.x, frame.knob.y, 0);');
    expect(body).not.toContain('Math.atan2');
    expect(body).not.toContain('Math.cos');
    expect(body).not.toContain('Math.sin');
  });
});
