/** Cue resolvers: stable event keys -> deterministic synthesis specs. */
export * from './interface';
export * from './world';
export { resolveWeaponEventCue, resolveSpecialCue } from './weapons';
export { resolveEnemyCue } from './enemies';
export { resolveWarningCue, WARNING_KEYS } from './warnings';
export type { WarningContext } from './warnings';
