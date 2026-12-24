/**
 * Production touch-point adapter shared by NativeApp and its unit tests.
 * NativeApp.localTouch returns Cocos local UI coordinates (y grows upward);
 * the simulation move vector uses y growing downward. This is the single
 * adapter from a real touch drag to sim input and to the visual knob.
 */
import { joystickDirection, joystickKnobOffset, type AxisInput } from './native-control';

export interface TouchPoint { x: number; y: number; }
export interface JoystickFrame {
  /** Quantised simulation-space move: drag up -> (0,-1), drag down -> (0,+1). */
  move: AxisInput;
  /** UI-space knob offset, clamped to the circular rail, following the finger. */
  knob: AxisInput;
  /** True while the drag length is inside the deadzone (move and knob are zero). */
  deadzone: boolean;
}

export const JOYSTICK_DEADZONE = 8;
export const JOYSTICK_KNOB_RADIUS = 70;

/** Map UI-local touch origin/current (from NativeApp.localTouch) to sim move + knob. */
export function sampleJoystick(
  origin: TouchPoint,
  current: TouchPoint,
  options: { deadzone?: number; knobRadius?: number } = {},
): JoystickFrame {
  const dx = Number(current.x) - Number(origin.x);
  const dy = Number(current.y) - Number(origin.y);
  const deadzone = options.deadzone ?? JOYSTICK_DEADZONE;
  const knobRadius = options.knobRadius ?? JOYSTICK_KNOB_RADIUS;
  const rawMove = joystickDirection(dx, dy, deadzone);
  const moveLength = Math.hypot(rawMove.x, rawMove.y);
  // joystickDirection quantises to eight sectors; diagonal sectors are (±1,±1).
  // Convert them to true simulation unit vectors W so the sim receives a unit drive vector.
  const move: AxisInput = Number.isFinite(moveLength) && moveLength > 0 ? { x: rawMove.x / moveLength, y: rawMove.y / moveLength } : { x: 0, y: 0 };
  const inside = move.x === 0 && move.y === 0;
  const knob = joystickKnobOffset(dx, dy, knobRadius);
  return { move, knob: inside ? { x: 0, y: 0 } : knob, deadzone: inside };
}

/** True when a UI-local drag point lies inside the deadzone radius. */
export function isInsideJoystickDeadzone(origin: TouchPoint, current: TouchPoint, deadzone = JOYSTICK_DEADZONE): boolean {
  const dx = Number(current.x) - Number(origin.x);
  const dy = Number(current.y) - Number(origin.y);
  const length = Math.hypot(dx, dy);
  return !Number.isFinite(length) || length <= deadzone;
}
