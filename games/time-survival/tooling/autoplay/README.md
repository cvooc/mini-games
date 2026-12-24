# Real-time playthrough / responsive autoplay tooling

This folder contains the reusable browser automation driver, geometry, survival/card policies and audit reporter for `time-survival`. It is acceptance tooling only: it does not modify game runtime code or inject game state.

## Safety and observation contract

- Navigation, joystick movement, card/chest/pause/settlement controls use real Playwright mouse clicks or CDP touch events against the live `getHitRegions()` rectangles mapped through the canvas bounding rect and the live `viewport` (dynamic logical height, scale, safe insets, presented letterbox offsets).
- Only read-only hooks are observed: `getState()`, `getHitRegions()`, `getObservation()` and optional debug-region listings. Forbidden developer hooks (`startSolo`, time skip, spawn/god/resource helpers, etc.) are never called and are guarded; audited attempts must be zero.
- A full S01 run is one uninterrupted natural real-time run. No acceleration, time skip, early force-kill or auto-retry is used. Natural death/clear are both terminal; failure/deadline outcomes are written honestly. The default full wall allowance is 14 minutes; it is not a gameplay timeout timer.
- The driver only taps the give-up control on death; it never taps the ad-revive control. Destructive/unknown confirm dialogs are cancelled; normal optional pause/resume is supported.

## Files

- `geometry.ts`: canvas-rect to logical/client conversion, visible-region center tap points, joystick area/base/target projection, path interpolation.
- `policy.ts`: deterministic movement, aim and upgrade-card policies. Orbit/kite at safe distance, collect pickups/chests when safe, release anchor and flee toward the widest clearance at low HP or when crowded; straight-shot alignment for W02 etc.; card ranking with healing emergency priority and weapon/passive synergies.
- `navigation.ts`: pure online motion-feedback learner for blocking wall planes (stall/tangent/normal evidence). Offline-experimental: the driver's learned-wall soft risk and hard guard are both opt-in and off by default.
- `solids.ts`: pure static-solid representation (world-centre rounded rectangles, circles, ellipses) plus conservative swept-body clearance. `solidObstaclesFromSimObstacles` only admits explicitly solid, live obstacles; it does not guess that ordinary snapshot entries are walls.
- `driver.ts`: state waits, real pointer/touch tap and drag, joystick control loop, navigation, modal cancellation, upgrade card choice, chest confirmation, death/settlement handling, JSONL event/report summary and real-time clock audit. The battle loop controls actual joystick input in short intervals and keeps the pointer held while steering; it never moves game state directly.
- `reporter.ts`: per-run directory, append-only `events.jsonl`, `summary.json`, `screenshots/*.png`, layout audits.
- `types.ts`: shared read-only observation and viewport types.

## Commands (run from the game directory)

```powershell
# pure TypeScript driver/policy/reporter/geometry tests, no browser required
pnpm exec vitest run --config tooling/vitest.config.ts tooling/tests/app/autoplay-core.test.ts
pnpm exec vitest run --config tooling/vitest.config.ts tooling/tests/app/autoplay-navigation.test.ts
pnpm exec vitest run --config tooling/vitest.config.ts tooling/tests/app/autoplay-solids.test.ts
pnpm exec tsc -p tooling/tsconfig.json --noEmit

# offline policy diagnosis only (public simulation API, NOT browser acceptance): production content/C01/fresh resources
$env:AUTOPLAY_SIM_SWEEP='20261223,20261224,20261225,20261226,20261227,20261228,20261229,20261230,20261231,20261232,20261233,20261234,20261235,20261236,20261237,20261238,20261239'
pnpm exec vitest run --config tooling/vitest.config.ts tooling/tests/app/autoplay-offline-sim.test.ts

# quick real-browser responsive/pointer/touch acceptance: 7 aspects/safe-area scenarios
pnpm exec playwright test --config tooling/playwright.config.ts tooling/e2e/playthrough-responsive.spec.ts

# ONE heavy natural S01 real-time run (opt-in; roughly 10-11 real minutes)
$env:FULL_PLAYTHROUGH='1'
pnpm exec playwright test --config tooling/playwright.config.ts tooling/e2e/playthrough-full.spec.ts
```

Optional full-run env:

- `PLAYTHROUGH_TRANSPORT=mouse` selects real mouse instead of default real touch (CDP), both target the same live responsive viewport.
- `PLAYTHROUGH_ROUTE=/` routes the web entry; `PW_BASE_URL` points Playwright at an alternate already-serving build.
- `PLAYTHROUGH_MAX_WALL_MS` can shorten a diagnostic/debug deadline, but a shortened run is NOT a formal full acceptance and its expected deadline error must not be reported as death or success. Official evidence uses the default allowance and a fresh report.
- `AUTOPLAY_ROUTE` selects the entry for the responsive scenarios.

## Candidate strategy / limits

- **Static terrain validity (implemented, explicit opt-in):** `AutoplayOptions.walkRects` passes static walkable rectangles from the stage map into the movement policy. Headings whose short travel segment leaves the walkable union are rejected; safe CHEST02 approach also obeys them. The offline diagnostic always supplies production `M01.walkableRects`; the full spec currently does not pass the option pending Lead review. Default driver behavior without the option is unchanged.
- **Solid-obstacle hard filter (implemented, explicit opt-in, candidate not enabled in full spec):** `AutoplayOptions.solidObstacles` supplies static solids in runtime centre coordinates; `chooseBattleMove` rejects headings whose forward swept body (radius plus 3.5px margin over 0.72s at the movement speed) intersects a solid, including its approach to a safe chest pickup. If every heading is blocked it chooses the deterministic maximum remaining free travel instead of freezing. The final facing override in the battle loop is also gated by terrain validity and solid clearance, so an attack cannot steer the joystick back into a wall. Non-solid obstacle snapshots are never inferred to be walls; callers must map the stage's actual solid configuration.
  - Offline diagnostic supplied production `M01.obstacles`: 17 fixed seeds, identical production content/public simulation API, no browser. Terrain-only baseline: 0/17 wins, mean 225.14s, stuck in 17/17 seeds (15,879 total stalled ticks, longest contiguous 684 ticks). With the hard filter and aim gate: 1/17 win (seed 20261229, 600s, HP33, Lv19, 1033 kills, W01:6/W10:6/W02:5), mean 311.87s, zero stalled ticks in all 17 seeds, CHEST02 opened in 10/17 seeds. This eliminates measured motion pinning but does not achieve stable survival; early deaths remain and candidate cannot be represented as a pass. Full logs and caveats: `tooling/reports/autoplay/candidate-report-20261224-0245-solid-sweep.md`.
- **Role of offline runs:** the offline diagnostic uses the real production content/hero starting attributes and public simulation API, never dev hooks or browser state. It measures only policy quality. It is not real-time browser acceptance; the official natural full S01 browser acceptance remains unmet until a real run settles with a valid natural-clear report.
- **Rejected research, not enabled:** hard/soft learned-wall feedback, all-mode aiming, and safety-filtered W01 attacks during retreat were explored offline. Safe-W01 won 3/17 seeds while shortening many deployments; stricter margins degraded outcomes. Those candidate branches are not in the current policy/harness. Temporary research env switches were removed; only `AUTOPLAY_SIM_SEED`, `AUTOPLAY_SIM_SECONDS`, `AUTOPLAY_SIM_SWEEP` and `AUTOPLAY_SIM_TRACE` remain for offline diagnosis.

Each invocation writes a fresh folder under `tooling/reports/autoplay/` (`full-s01-*` or `responsive-*`). `events.jsonl` is UTF-8 NDJSON with monotonic sequence/wall clock plus periodic gameplay heartbeats and screenshots. `summary.json` is UTF-8 JSON with final outcome, safety audit, live-input evidence, natural-time ratio/sample quantiles and upgrade/chest/pause/death events. On Windows, read reports with UTF-8-aware tools (Node `fs.readFileSync(..., "utf8")`, `Get-Content -Encoding utf8`, the `read` tool); legacy console output may display Chinese mojibake without corrupting the files.

## Full-run gates (summary fields)

The Playwright full spec checks safety (no forbidden hooks/god/time-skip/resource injection/force-kill/ad revive), real transport and movement confirmation, navigation via live regions, upgrades accepted, settlement outcome consistent with the final screen, no page/console errors, and real-time integrity. Real-time samples must agree in aggregate (ratio 0.85-1.25), with median/quantile bounds and a single OS-scheduling outlier allowance; a sustained acceleration would fail. Diagnostics with `PLAYTHROUGH_MAX_WALL_MS` are expected to fail the settlement gate with outcome `error` deadline. Natural death before 10:00 is recorded as a real failed/non-clear outcome, not converted to success.

Reports are evidence only. A heavy run passes only when the full spec exits 0 and the summary records a natural settlement/clear (e.g. victory at 10:00) consistent with its screenshot and safety/clock audits.
