import { describe, expect, it } from 'vitest';
import { joystickDirection, joystickKnobOffset, simulationToUiVector } from '../../../cocos/time-survival/assets/scripts/app/native-control';

describe('native joystick axis mapping', () => {
  it('maps a drag toward the top of the screen to negative simulation y', () => {
    expect(joystickDirection(0, 60)).toEqual({ x: 0, y: -1 });
    expect(simulationToUiVector(0, -1).y).toBeGreaterThan(0);
  });
  it('covers all eight directions in deterministic order', () => {
    const cases: Array<[number, number, number, number]> = [[80,0,1,0],[80,80,1,-1],[0,80,0,-1],[-80,80,-1,-1],[-80,0,-1,0],[-80,-80,-1,1],[0,-80,0,1],[80,-80,1,1]];
    for (const [dx,dy,x,y] of cases) expect(joystickDirection(dx,dy), dx+','+dy).toEqual({x,y});
  });
  it('uses the nearest octant and ignores magnitudes for the axis vector', () => {
    expect(joystickDirection(100, 26)).toEqual({ x: 1, y: 0 });
    expect(joystickDirection(100, 55)).toEqual({ x: 1, y: -1 });
    expect(joystickDirection(40, 100)).toEqual({ x: 0, y: -1 });
    expect(joystickDirection(-20, -100)).toEqual({ x: 0, y: 1 });
  });
  it('returns neutral for the deadzone and invalid samples', () => {
    expect(joystickDirection(0, 0)).toEqual({ x: 0, y: 0 });
    expect(joystickDirection(6, 5, 8)).toEqual({ x: 0, y: 0 });
    expect(joystickDirection(Number.NaN, 20)).toEqual({ x: 0, y: 0 });
    expect(joystickDirection(Infinity, 0)).toEqual({ x: 0, y: 0 });
    expect(joystickDirection(0, 20, 25)).toEqual({ x: 0, y: 0 });
  });
  it('keeps the knob on its circular rail and never emits negative zero', () => {
    expect(joystickKnobOffset(0, 0)).toEqual({ x: 0, y: 0 });
    expect(joystickKnobOffset(10, 0, 70)).toEqual({ x: 10, y: 0 });
    const knob = joystickKnobOffset(300, 400, 70);
    expect(knob).toEqual({ x: 42, y: 56 });
    expect(Math.hypot(knob.x, knob.y)).toBe(70);
    const d = joystickDirection(0, -30);
    expect(Object.is(d.x, -0)).toBe(false);
    expect(Object.is(d.y, -0)).toBe(false);
  });
});
