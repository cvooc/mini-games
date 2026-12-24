import { createRunSimulation, type SimulationHandle, type RunSimulationOptions, type RunSnapshot } from '../../../cocos/time-survival/assets/scripts/core/sim/index';

export function makeSim(over: Partial<RunSimulationOptions> = {}): SimulationHandle {
  return createRunSimulation({ seed: 20261223, stageId: 'S01', heroId: 'C02', ...over });
}

/** Advance n ticks with a constant input, stopping early if the run leaves `running`. */
export function tickN(sim: SimulationHandle, n: number, input = { x: 0, y: 0 }): RunSnapshot {
  for (let i = 0; i < n; i++) { sim.tick(input); if (sim.snapshot().status !== 'running') break; }
  return sim.snapshot();
}

/** Resolve modal state (upgrade/chest) by taking the first card / confirming, never the dead-offer. */
export function dismissModals(sim: SimulationHandle): RunSnapshot {
  let s = sim.snapshot();
  for (let guard = 0; guard < 200; guard++) {
    if (s.status === 'upgrade') { sim.chooseCard(s.cards[0]?.key ?? ''); }
    else if (s.status === 'chest') { sim.confirmChest(); }
    else break;
    s = sim.snapshot();
  }
  return s;
}

export function snapshotAt(sim: SimulationHandle, ticks: number, input = { x: 0, y: 0 }): RunSnapshot {
  let s = sim.snapshot();
  for (let i = 0; i < ticks; i++) { sim.tick(input); s = sim.snapshot(); if (s.status === 'upgrade' || s.status === 'chest') s = dismissModals(sim); }
  return s;
}

export function eventKeys(s: RunSnapshot): string[] {
  return s.events.map(e => e.key ?? e.type);
}

/** A deterministic off-screen harmless dummy position near the player start. */
export const DUMMY = { x: 1800, y: 1200 };
