# Combat & Progression Config — Source and Validation Note

Task: `content-combat` / `tree-644e7b6513d5ef45` (task-1). Scope: normalized machine-readable config only; **no runtime logic, no tests, no docs/, no `config/heroes.json`, no Cocos editor/MCP changes**.

## Delivered files

| File | Counts | Main authority |
| --- | --- | --- |
| `config/weapons.json` | 34 weapons: W01–W17 (L1–L6) + WE01–WE17 (single level), 17 evolution pairs | docs/02 v0.9.0 §2–§3; docs/03 v0.6 §1–§5 (mechanism/targeting/edge rules); docs/12 only via keys |
| `config/passives.json` | 12 passives: P01–P08 (general) + SI01–SI04 (C05 exclusive), each L1–L4 | docs/02 §3.5, §7.1, §7.1.1; docs/03 §1.4/§1.6; docs/11 §2.6 |
| `config/upgrades.json` | 12 upgrades U01–U12, 45 purchasable levels, 6,170 gold full price | docs/02 §7.2; docs/07 §4.2 (toggle/refund/snapshot/U12 tier flags) |
| `config/achievements.json` | 36 achievements A01–A36, 24 trigger kinds, 1 hidden (A30) | docs/08 v0.5.0 §2–§5; docs/02 §1.2/§7.5; docs/12 §8 only via name/title keys |
| `config/progression.json` | 16 attributes, 3 in-run resources, 6 heroes' starting values/traits, XP, weapon level/cooldown coefficients, enemy growth, draft, slots, chests/fallback, AD01–AD04, statuses, curse, caps, §8 budgets | docs/02 §1–§3, §5, §7, §8; docs/07; docs/08; docs/11 |

All five files are UTF-8 JSON, root `schema_version: 1`, stable ID arrays, and use `name_key`/`title_key` instead of display names. Chinese neutral rule summaries and original achievement condition prose are audit fields only; runtime should read structured fields.

## Schema quick map

- **weapons.json**: `global_rules`, `evolution_pairs[17]`, `weapons[34]`. Each weapon: `id, form("base"|"evolved"), weapon_line, evolution_id/evolved_from, evolution_requirement, tags, damage_type, damage_unit, base_damage_d1, base_cooldown_seconds, levels[], amount_scaling, affected_attributes[], milestones{}, params{}`. Base `levels[]` L1–L6 include `base_damage`, `damage_coefficient`, `cooldown_coefficient`, `cooldown_seconds`; evolved has one L1 row (coeff 1.0). `milestones` keyed `"2","4","6"` (+ W09 `"5"`) with structured deltas/from-to values. `params` carries targeting, flight, hit/retarget rules, decay, chain, caps, status application and all mechanic-specific parameters (~1.9k chars per weapon incl. params).
- **passives.json**: `passives[12]` with `kind("general"|"exclusive"), levels[4]{level,effects[]}, pairing{paired_weapon_ids,evolution_target_ids,evolution_threshold}, applicability{current_release_heroes, source_of_truth, account_unlock}, costs`. P01–P06/P08 are global `ATTR_*` additive modifiers; P06 also carries cumulative amount +1/+1/+2/+2; P07 is additive cooldown reduction; SI01–SI04 are local W09_LINE multipliers only (SI04 cooldown term 1−0.06×level) and never write global attributes.
- **upgrades.json**: `upgrades[12]{id,max_level,base_price,costs[],total_cost,levels[]{level,cost,cumulative_cost,effects[]},effect_per_level[],max_level_effect[],refundable,toggleable,per_tier_toggle}`; `economy_rules` defines purchase (cost(cᵢ)=base×i), 100% instant refund resets level, whole-item toggle keeps levels/cost, U12 per-tier toggle, snapshot between runs, U12 effective-curve, and 6,170/1,500/7,670 collection totals.
- **achievements.json**: `achievements[36]{id,name_key,title_key,category_id,condition_text_zh,trigger{kind,...explicit params},hidden_before_unlock,reward{title,appearance[],unlocks{stages,shared_weapons,passives,hero_eligibility},resource_caps_bonus,numeric_rewards},reward_apply_timing}`; top-level `hidden_policy`, `reward_policy`, `judgement_rules`, `event_hooks_ref`. Every qualifying trigger carries explicit `scope` and counts; all rewards are normalized even when empty. A36 is `all_other_achievements{requiredIds:A01–A35,count:35}` and grants appearance COS01; A09/A24 each grant +1 cap to all three resources; A30 alone is hidden and its pre-unlock UI contract is in `hidden_policy`.
- **progression.json**: `precision_and_stacking, attributes.list[16]+cap, resources.list[3], player_base, heroes[6]{initial_max_hp,starting_attributes(16 final merged values),traits[]}, xp, weapon_level_coefficients, passive_level_coefficients, slots, enemy_growth, draft, upgrade_fallback, chests, ads{AD01..AD04,common_rules}, status_effects, curse, default_account_unlocks, achievement_system_coupling, caps{gameplay[],performance_implementation_budgets_02_s8{}}, timing_and_other_constants`.

## Key transcription semantics / guards against double-application

- `levels[].base_damage` is already `D1 × damage_coefficient` (evolved fixed). `base_damage_d1` is the L1 anchor; apply **one** representation, never both. Cooldowns are stored both as derived `cooldown_seconds` and `cooldown_coefficient`.
- Attribute percentages are stored as fractions (`1.0 = 100%`, `+0.10 = +10%`). Flat attributes: `ATTR_AMOUNT` (+0..+4), `ATTR_PICKUP_RADIUS` (160..240 px), `ATTR_REVIVAL` (0..1). Cooldown reductions are positive additive reduction terms, final `ATTR_COOLDOWN = max(0.40, 1 − Σreduction)`.
- `heroes[].starting_attributes` are final merged opening values. C02's `ATTR_MAX_HP=120` already contains its +20 trait (must not be added again); C04/C05/C06 max HP 90/95/110 are final; C02 armor +1 yes. C05 ×1.15 damage and C06 ×0.90 cooldown are local multipliers (W09_LINE / GUN tags) and do not enter `ATTR_*`.
- Gaps between draft fallback and chest fallback are preserved separately: draft candidates <3 → ITEM03 (heal 25) and gold +30 cards; insufficient random upgrade reward → ~60 gold per upgrade. Chest01 luck thresholds 1.25→25% / 1.50→50% extra 1 upgrade; CHEST02 first resolves all legal evolutions, otherwise 2 upgrades or equivalent gold.
- Weapon tags: `GUN` exactly W10–W17 + WE10–WE17 (16); `W09_LINE` only W09 + WE09; `DIRECTIONAL` base W01/W02/W04/W08 plus evolved WE02/WE04 inherit directional release (explicit in params). W09 evolution explicit exception: W09 L6 + any one SI01–SI04 L4, no consumption; all others base L6 + paired passive L4.

## Actual validation performed (2026-12-23, local workspace; Node v26.8.1 present)

1. `JSON.parse` of all five files: passed.
2. Cross-check script (ephemeral `node -e`, no file left in repo):
   - All 34 weapon IDs set and L1/L2–L6 damage & cooldown arithmetic against docs/02 §3.2/§3.4 tables: passed; 17 base × 6 levels, 17 evolved × 1; every base has 2/4/6 milestone keys (W09 also 5), every evolved has none; passive↔weapon pairing back-references both directions passed.
   - Tag sets GUN/W09_LINE/DIRECTIONAL passed. Core numeric param spot-checks for all 34 weapons (range/count/speed/duration/radius/cost of specific mechanics) passed; W12/WE12 refraction, W13/WE13 bounce, WE13 echo, WE17 second wave, W16/WE16 turret constants checked.
   - Passives 12×4 levels; P06 amount [1,1,2,2]; P07 cdr [.06,.12,.18,.24]; SI01 [1.1..1.4]; SI04 [.94,.88,.82,.76] passed.
   - Upgrades: all 12 max levels/costs/totals match docs/02 §7.2; cost(i)=base×i; totals sum to 6,170 passed.
   - Achievements: 36 sequential IDs; 24 distinct trigger kinds; kind→ID groups checked; every trigger has kind/scope; all reward keys/lists normalized; hidden ids=[A30]; appearance ids=[A36]; A36 requiredIds count 35; A09/A24 caps; hero eligibility C02/A04, C03/A09, C04/A10, C05/A21, C06/A23; A08 stage/weapons/passives; passed.
   - Progression: 16 attrs, 3 resources, heroes align to heroes.json ids/default ownership; samples for XP and enemy growth match docs; coefficients match; default shared weapons/passives; passed.
3. Final output line: `FINAL VALIDATION PASSED: 5 JSON files, counts 34 weapons / 12 passives / 12 upgrades(45 levels, 6170 gold) / 36 achievements(24 kinds, 1 hidden) / 16 attrs + 3 resources; all cross-file schema/pairing/reward checks ok`.

SHA-256 (prefix/full for five deliverables):
- weapons.json `F15B86960CD6CE0E04ADE9C181C98134A12848C2D5755CD3FD3AAF18F02437A8`
- passives.json `C3DFED98F44128CC5191B819F24546983034E60A6C9834585CC6893FF5BC9885`
- upgrades.json `621D3C0955BC55F853A6C70171F9F2BB56AF61BA6E7F5DE250A83C2B9F914855`
- achievements.json `EB2DAC7326DA816818ABFEE637ECDBD6C30A199F7CB14DB65FBA231ED18776BA`
- progression.json `BD8C0F9443C30BE3555509BEAB5F998E2C8FC3A2EFACE7D5F503BDB7E4A1E896`

**Not verified / limits**: JSON parsing and static consistency only. No runtime code consumes these files yet; no gameplay simulation, Cocos runtime, UI, or device validation was run or claimed. Existing `config/heroes.json` was read only; docs were not edited by this task.

## Ambiguities / interpretations to confirm upstream (all flagged in JSON where applicable)

1. **W01 L6 backward fan arc**: docs give 60% damage and "behind" but no separate angle; encoded ratio .60/opposite direction with `same W01 fan rule`.
2. **WE02 fan angle** numeric not stated (5 fan projectiles from movement direction); `fan_angle_deg: null`, `fan_angle_note`.
3. **W04/WE04 pierce leg scope** (outbound vs both legs) not explicit; `pierce_extra` stored without leg restriction; both legs can hit stated.
4. **W08 L6 / WE08 fire-ground radius** not separately numeric; flagged as inheriting explosion radius (`radius_source` note).
5. **W09/WE09 area scope**: docs mark ATTR_AREA as applicable and SI02 as W09-line area, but do not enumerate whether hit radius / seek range / bounce range are each scaled; radii 28/42/19.6 recorded from §3.6 with scope notes. WE09's large/small radii are inherited from W09 L4 values (not restated in WE09 row), flagged.
6. **WE06 contact vs explosion**: row says 14 per hit and "explodes on hit or expiry", without a separate contact/explosion split; encoded as one 14-damage explosion hit per unit, flagged.
7. **Sparse evolved timing**: WE10 only gives 0.70 s for 8 shots (per-shot interval not given); W12/WE12 ATTR_AMOUNT extra-ray arrangement not described (only L6 side rays); WE14 per-beam phase/sweep angle not numeric (encoded opposite directions, total 360°, uniform, duration extends time with angular speed scaled down per §3.6). W14 max 4 beams incl secondary, WE16/W16 max 4 turrets refresh earliest are explicit and encoded.
8. **WE13 echo source**: 50% damage / 70% radius recorded as ratios of the current source explosion (`of:"source_explosion"`); whether source is current decayed explosion is implicit. Echo does not bounce or echo again (explicit).
9. **WE15 stun**: W15 L6 explicitly stuns 0.50 s at pull end; WE15 row/§3.6/03 do not list a pull-end stun, so `stun_on_pull_end: null` for WE15 (flag for upstream confirmation).
10. **CHEST02 luck**: docs say luck affects random rewards in it, but no separate extra-upgrade probability table for CHEST02 fallback; flagged. CHEST01 thresholds encoded exactly.
11. **U09 pickup radius**: "+10%/level" interpreted as additive percent of base 160 px (+16 px/level; +30% at L3 → 208 px), docs give no px example; flagged. Cap 240 px remains.
12. **Resource bonus start/cap** (A09/A24): docs say each adds +1 to each of reroll/skip/banish per-run cap and max 2; encoded starting available count = number of unlocked bonus sources (0..2) and cap likewise; U12 per-tier `tierEnabled[1..5]` / effective curse only enabled tiers follows docs/07 §4.2.
13. **Achievement evaluator semantics**: A21/A25 weapons reaching L6 are modeled as cumulative distinct base weapons in a run (A21 count 1, A25 count 3, `simultaneous:false`); A10/A23 are simultaneous held; A22 simultaneous 4 max-level passive cards includes SI (they are passive cards); A12 is at least one revival + clear; A35 requires all 3 distinct MO03 instances, A17 allows same instance repeats. If product intends A25 simultaneous, adjust `simultaneous` only.
14. **"cat" in task wording**: no cat/catalyst mechanic exists in docs/02, 03, 07, 08 or 11; only **curse** (`ATTR_CURSE`/U12) was found and fully encoded (`curse`, `upgrades.U12`, `progression.heroes/attributes`).
