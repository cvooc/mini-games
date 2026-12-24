/** Pure joystick mapping shared by the native Cocos host and unit tests. */
export interface AxisInput { x: number; y: number; }

/**
 * Convert a Cocos UI-space drag delta into the simulation's unit axis input.
 * Cocos UI y grows upward, whereas the simulation world y grows downward.
 * The returned vector is quantised to one of eight directions and clipped to unit length.
 */
export function joystickDirection(dx: number, dy: number, deadzone = 8): AxisInput {
  const length = Math.hypot(dx, dy);
  if (!Number.isFinite(length) || length <= deadzone) return { x: 0, y: 0 };
  const sector = Math.round(Math.atan2(dy, dx) / (Math.PI / 4));
  const angle = sector * (Math.PI / 4);
  const x = Math.round(Math.cos(angle)) || 0;
  const y = -Math.round(Math.sin(angle)) || 0;
  return { x, y };
}

/** Clamp the visual stick knob to a circular travel radius. */
export function joystickKnobOffset(dx: number, dy: number, cap = 70): AxisInput {
  const length = Math.hypot(dx, dy);
  if (!Number.isFinite(length) || length <= 0) return { x: 0, y: 0 };
  const scale = Math.min(1, Math.max(0, cap) / length);
  const round = (n: number): number => Math.round(n * 1e6) / 1e6 || 0;
  return { x: round(dx * scale), y: round(dy * scale) };
}

/**
 * Map an existing simulation-space movement vector to an upward-positive UI vector.
 * Used by read-only diagnostics and tests that compare a touch drag with observed motion.
 */
export function simulationToUiVector(x: number, y: number): AxisInput {
  return { x, y: -y };
}
