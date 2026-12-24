#!/usr/bin/env node
/**
 * Builds the strictly typed display-name module and the runtime-loadable JSON
 * resource from the single design source (DEC-29):
 *   design/display-names.json  ->  assets/scripts/data/names.ts
 *                              ->  assets/resources/data/display-names.json
 *
 * Usage (from games/time-survival):
 *   node tooling/scripts/build-names.mjs            write generated artifacts
 *   node tooling/scripts/build-names.mjs --check    verify generated artifacts are in sync (exit 1 when stale)
 *
 * The design source lives OUTSIDE the Cocos project. Do not edit the generated
 * files by hand. The runtime JSON copy is for resources.load('data/display-names', JsonAsset);
 * names.ts carries the same bundle so synchronous lookups work before/without loading it.
 */
import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs';
import { dirname, resolve, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const gameRoot = resolve(here, '../..');
const sourceFile = resolve(gameRoot, 'design/display-names.json');
const outModule = resolve(gameRoot, 'cocos/time-survival/assets/scripts/data/names.ts');
const outResource = resolve(gameRoot, 'cocos/time-survival/assets/resources/data/display-names.json');

const CONTENT_ORDER = ['heroes','weapons','weapon_evolutions','passives','exclusive_passives','upgrades','achievements','enemies','elites','bosses','items','chests','map_objects','maps','stages','cosmetics'];
const EXTRA_ORDER = ['attributes','resources','statuses','traits','achievement_categories','ads'];
const ALL_ORDER = [...CONTENT_ORDER, ...EXTRA_ORDER];
const TYPE_NAMES = {
  heroes: 'HeroId', weapons: 'WeaponId', weapon_evolutions: 'WeaponEvolutionId', passives: 'PassiveId',
  exclusive_passives: 'ExclusivePassiveId', upgrades: 'UpgradeId', achievements: 'AchievementId',
  enemies: 'EnemyId', elites: 'EliteId', bosses: 'BossId', items: 'ItemId', chests: 'ChestId',
  map_objects: 'MapObjectId', maps: 'MapId', stages: 'StageId', cosmetics: 'CosmeticId',
  attributes: 'AttributeId', resources: 'ResourceId', statuses: 'StatusId', traits: 'TraitId',
  achievement_categories: 'AchievementCategoryId', ads: 'AdId',
};

function fail(message) {
  console.error('[build-names] ' + message);
  process.exit(1);
}

if (!existsSync(sourceFile)) fail('missing design source ' + relative(gameRoot, sourceFile));
let doc;
try {
  doc = JSON.parse(readFileSync(sourceFile, 'utf8'));
} catch (error) {
  fail('design source is not valid JSON: ' + (error && error.message ? error.message : String(error)));
}

// ---------- validate the design source before emitting anything ----------
const problems = [];
function nonEmptyString(v) { return typeof v === 'string' && v.trim().length > 0; }
if (!doc || typeof doc !== 'object' || Array.isArray(doc)) fail('design source must be a JSON object');
if (doc.schemaVersion !== 1) problems.push('schemaVersion must be 1');
for (const field of ['locale', 'authority', 'updatedAt', 'placeholder']) if (!nonEmptyString(doc[field])) problems.push(field + ' must be a non-empty string');
if (!doc.groups || typeof doc.groups !== 'object' || Array.isArray(doc.groups)) problems.push('groups must be an object');
else {
  for (const cat of ALL_ORDER) {
    const group = doc.groups[cat];
    if (!group || typeof group !== 'object' || Array.isArray(group)) { problems.push('groups.' + cat + ' must be an object'); continue; }
    const ids = Object.keys(group);
    if (ids.length === 0) problems.push('groups.' + cat + ' is empty');
    for (const id of ids) {
      const v = group[id];
      if (cat === 'achievements') {
        if (!v || typeof v !== 'object' || typeof v.name !== 'string' || !v.name.trim()) problems.push('achievements.' + id + '.name is missing');
        if (!v || typeof v !== 'object' || typeof v.title !== 'string' || !v.title.trim()) problems.push('achievements.' + id + '.title is missing');
        if (!v || typeof v !== 'object' || !(typeof v.category === 'string' && doc.groups.achievement_categories && Object.prototype.hasOwnProperty.call(doc.groups.achievement_categories, v.category))) problems.push('achievements.' + id + '.category is not an achievement_categories key');
      } else if (typeof v === 'string') {
        if (!v.trim()) problems.push(cat + '.' + id + ' is blank');
      } else if (v && typeof v === 'object' && !Array.isArray(v)) {
        const sub = Object.keys(v);
        if (sub.length === 0) problems.push(cat + '.' + id + ' has no skin names');
        for (const s of sub) if (typeof v[s] !== 'string' || !v[s].trim()) problems.push(cat + '.' + id + '.' + s + ' is blank');
      } else problems.push(cat + '.' + id + ' must be a string (or skin map)');
    }
  }
  for (const cat of Object.keys(doc.groups)) if (!ALL_ORDER.includes(cat)) problems.push('groups has unknown category ' + cat);
  const seen = new Map();
  for (const cat of ALL_ORDER) for (const id of Object.keys(doc.groups[cat] || {})) {
    if (seen.has(id)) problems.push('duplicate stable id ' + id + ' in ' + cat + ' and ' + seen.get(id));
    else seen.set(id, cat);
  }
}
if (!doc.skins || typeof doc.skins !== 'object') problems.push('skins must be an object');
else for (const [sid, skin] of Object.entries(doc.skins)) {
  for (const field of ['label', 'family', 'baseWeapon', 'evolvedWeapon']) if (!nonEmptyString(skin[field])) problems.push('skins.' + sid + '.' + field + ' is missing');
  if (!Array.isArray(skin.heroes)) problems.push('skins.' + sid + '.heroes must be an array');
}
if (!doc.terms || typeof doc.terms !== 'object' || Array.isArray(doc.terms)) problems.push('terms must be an object');
if (!doc.training || typeof doc.training !== 'object' || Array.isArray(doc.training)) problems.push('training must be an object');
else {
  for (const [field, token] of [['titleTemplate', '{name}'], ['subtitleTemplate', '{level}']]) {
    const value = doc.training[field];
    if (!nonEmptyString(value)) problems.push('training.' + field + ' must be a non-empty string');
    else if (!value.includes(token)) problems.push('training.' + field + ' must contain ' + token);
  }
  const descriptions = doc.training.descriptions;
  if (!descriptions || typeof descriptions !== 'object' || Array.isArray(descriptions)) problems.push('training.descriptions must be an object');
  else {
    const attributeIds = Object.keys((doc.groups && doc.groups.attributes) || {});
    for (const id of attributeIds) if (!nonEmptyString(descriptions[id])) problems.push('training.descriptions.' + id + ' is missing');
    for (const id of Object.keys(descriptions)) if (!attributeIds.includes(id)) problems.push('training.descriptions has unknown attribute ' + id);
    for (const [id, text] of Object.entries(descriptions)) if (nonEmptyString(text) && text.includes(id)) problems.push('training.descriptions.' + id + ' must not repeat the stable ID');
  }
}
if (problems.length) fail('invalid design source: ' + problems.slice(0, 20).join('; ') + (problems.length > 20 ? ' ...' : ''));

// ---------- generate names.ts ----------
const json = JSON.stringify(doc, null, 2);
const lines = [];
const push = (...xs) => lines.push(...xs);
push('/* AUTO-GENERATED by tooling/scripts/build-names.mjs - do not edit by hand. */');
push('/* Source: games/time-survival/design/display-names.json (the unique display-name design source, DEC-29). */');
push('/* The same bundle is copied to assets/resources/data/display-names.json for resources.load. */');
push('/* Re-run: node tooling/scripts/build-names.mjs  |  Verify: node tooling/scripts/build-names.mjs --check */');
push('');
push('export const DISPLAY_NAMES = ' + json + ' as const;');
push('');
push('export type DisplayNamesBundle = typeof DISPLAY_NAMES;');
push('type IdOf<K extends NameCategory> = keyof (typeof DISPLAY_NAMES.groups)[K];');
push('export type NameCategory = keyof DisplayNamesBundle["groups"];');
push('export const CONTENT_NAME_CATEGORIES = ' + JSON.stringify(CONTENT_ORDER) + ' as const;');
push('export type ContentNameCategory = (typeof CONTENT_NAME_CATEGORIES)[number];');
push('export const NAME_CATEGORY_ORDER = ' + JSON.stringify(ALL_ORDER) + ' as const;');
push('');
for (const cat of ALL_ORDER) push('export type ' + TYPE_NAMES[cat] + ' = IdOf<"' + cat + '">;');
push('export type ContentNameId = ' + CONTENT_ORDER.map((c) => TYPE_NAMES[c]).join(' | ') + ';');
push('export type DisplayNameId = ' + ALL_ORDER.map((c) => TYPE_NAMES[c]).join(' | ') + ';');
push('export type SkinId = keyof typeof DISPLAY_NAMES.skins;');
push('export type TermKey = keyof typeof DISPLAY_NAMES.terms;');
push('export type TrainingAttributeId = keyof typeof DISPLAY_NAMES.training.descriptions;');
push('');
push('export interface NameLookupOptions {');
push('  /** Skin family for W10/WE10 (SKIN_W10_A / SKIN_W10_B). Unknown skin falls back to the default family with a warning. */');
push('  skin?: string | null;');
push('  /** Hero whose skin family should resolve W10/WE10 automatically (C06 -> A, C01-C04 -> B). */');
push('  heroId?: string | null;');
push('}');
push('');
push('export interface NameResolution {');
push('  ok: boolean;');
push('  id: string;');
push('  category: NameCategory | null;');
push('  /** Always displayable, never a raw stable ID. Unknown IDs resolve to the neutral placeholder. */');
push('  name: string;');
push('  /** Diagnostic only (never shown to players); set when a fallback was used. */');
push('  warning: string | null;');
push('  /** Achievement title when category is achievements. */');
push('  title?: string;');
push('  /** Achievement category key when category is achievements. */');
push('  achievementCategory?: string;');
push('  /** Cosmetic ID referenced by achievement reward, if any. */');
push('  appearance?: string | null;');
push('  /** Skin family actually used for a skin-dependent weapon name. */');
push('  skin?: string;');
push('}');
push('');
push('export interface RegistrationResult { ok: boolean; errors: string[]; }');
push('');
push('type LooseRecord = Record<string, unknown>;');
push('function isRecord(v: unknown): v is LooseRecord { return typeof v === "object" && v !== null && !Array.isArray(v); }');
push('let active: DisplayNamesBundle = DISPLAY_NAMES;');
push('const warned = new Set<string>();');
push('');
push('/** Reset to the generated bundle and forget once-per-key warnings (tests/diagnostics). */');
push('export function resetDisplayNames(): void { active = DISPLAY_NAMES; warned.clear(); }');
push('/** The bundle currently in use (embedded by default, or the last registered runtime resource). */');
push('export function getDisplayNames(): DisplayNamesBundle { return active; }');
push('/** Whether a stable ID has an entry in the given category (no warning). */');
push('export function hasDisplayName(category: NameCategory, id: string): boolean {');
push('  const group = (active.groups as unknown as LooseRecord)[category];');
push('  return isRecord(group) && Object.prototype.hasOwnProperty.call(group, id);');
push('}');
push('/** Find the category that owns a globally unique stable ID, or null when unknown (no warning). */');
push('export function findNameCategory(id: string): NameCategory | null {');
push('  for (const category of NAME_CATEGORY_ORDER) if (hasDisplayName(category, id)) return category;');
push('  return null;');
push('}');
push('');
push('function warnOnce(key: string, message: string): void {');
push('  if (warned.has(key)) return;');
push('  warned.add(key);');
push('  if (typeof console !== "undefined" && typeof console.warn === "function") console.warn(message);');
push('}');
push('function unresolved(category: NameCategory | null, id: string, detail?: string): NameResolution {');
push('  const warning = "[display-names] missing display name for " + (category ?? "unknown category") + " id 「" + id + "」" + (detail ? " (" + detail + ")" : "") + "; showing neutral placeholder";');
push('  warnOnce("missing:" + (category ?? "?") + ":" + id + ":" + (detail ?? ""), warning);');
push('  return { ok: false, id, category, name: active.placeholder, warning };');
push('}');
push('');
push('/** Resolve one stable ID in a category. Unknown IDs warn once and return a neutral placeholder (never the raw ID). */');
push('export function resolveName(category: NameCategory, id: string, options: NameLookupOptions = {}): NameResolution {');
push('  const key = typeof id === "string" ? id.trim() : "";');
push('  if (!(NAME_CATEGORY_ORDER as readonly string[]).includes(category)) return unresolved(null, key, "unknown category " + String(category));');
push('  const group = (active.groups as unknown as Record<string, LooseRecord>)[category];');
push('  if (!isRecord(group) || !Object.prototype.hasOwnProperty.call(group, key)) return unresolved(category, key);');
push('  const raw: unknown = group[key];');
push('  if (category === "achievements") {');
push('    if (!isRecord(raw) || typeof raw.name !== "string" || !raw.name.trim()) return unresolved(category, key);');
push('    const title = typeof raw.title === "string" && raw.title.trim() ? raw.title : raw.name;');
push('    return { ok: true, id: key, category, name: raw.name, warning: null, title,');
push('      achievementCategory: typeof raw.category === "string" ? raw.category : undefined,');
push('      appearance: typeof raw.appearance === "string" ? raw.appearance : null };');
push('  }');
push('  if (typeof raw === "string") {');
push('    if (!raw.trim()) return unresolved(category, key);');
push('    return { ok: true, id: key, category, name: raw, warning: null };');
push('  }');
push('  if (isRecord(raw)) {');
push('    const names: Record<string, string> = {};');
push('    for (const [skinKey, value] of Object.entries(raw)) if (typeof value === "string" && value.trim()) names[skinKey] = value;');
push('    const skinIds = Object.keys(names);');
push('    if (skinIds.length === 0) return unresolved(category, key);');
push('    let requested = typeof options.skin === "string" ? options.skin.trim() : "";');
push('    if (!requested && typeof options.heroId === "string" && options.heroId) requested = getSkinForWeapon(key, options.heroId) ?? "";');
push('    let warning: string | null = null;');
push('    let chosen = requested && names[requested] ? requested : "";');
push('    if (!chosen) {');
push('      chosen = skinIds[0] as string;');
push('      if (requested) { warning = "[display-names] no name for " + key + " skin 「" + requested + "」; falling back to " + chosen; warnOnce("skin:" + key + ":" + requested, warning); }');
push('    }');
push('    return { ok: true, id: key, category, name: names[chosen] as string, warning, skin: chosen };');
push('  }');
push('  return unresolved(category, key);');
push('}');
push('');
push('/** Resolve a globally unique stable ID without knowing its category. Unknown IDs warn once and return a neutral placeholder (never the raw ID). */');
push('export function resolveId(id: string, options: NameLookupOptions = {}): NameResolution {');
push('  const key = typeof id === "string" ? id.trim() : "";');
push('  const category = findNameCategory(key);');
push('  if (!category) return unresolved(null, key);');
push('  return resolveName(category, key, options);');
push('}');
push('');
push('/** Display text by category. Never throws; unknown IDs return the neutral placeholder and warn once. */');
push('export function getDisplayName(category: NameCategory, id: string, options: NameLookupOptions = {}): string {');
push('  return resolveName(category, id, options).name;');
push('}');
push('/** Display text for a globally unique stable ID (category found automatically). */');
push('export function getDisplayNameForId(id: string, options: NameLookupOptions = {}): string {');
push('  return resolveId(id, options).name;');
push('}');
push('');
push('export interface FormatNameOptions extends NameLookupOptions {');
push('  /** Achievement contexts: return the equippable achievement title instead of the achievement name. */');
push('  useTitle?: boolean;');
push('}');
push('/** UI text formatter: like getDisplayName, optionally returning an achievement title. */');
push('export function formatName(category: NameCategory, id: string, options: FormatNameOptions = {}): string {');
push('  const res = resolveName(category, id, options);');
push('  if (res.ok && options.useTitle && res.title) return res.title;');
push('  return res.name;');
push('}');
push('/** Achievement title (title field, e.g. A30 -> 守灯旧人); placeholder for unknown IDs. */');
push('export function getAchievementTitle(id: string): string {');
push('  const res = resolveName("achievements", id);');
push('  return res.ok && res.title ? res.title : res.name;');
push('}');
push('');
push('/** Skin family ID (SKIN_W10_A for hero C06, SKIN_W10_B for C01-C04) or null when the hero has no family for that weapon. */');
push('export function getSkinForWeapon(weaponId: string, heroId: string | null | undefined): string | null {');
push('  if (!heroId) return null;');
push('  const skins = active.skins as unknown as Record<string, LooseRecord>;');
push('  for (const [skinId, skin] of Object.entries(skins)) {');
push('    if (!isRecord(skin) || !Array.isArray(skin.heroes)) continue;');
push('    if (skin.heroes.includes(heroId) && (skin.baseWeapon === weaponId || skin.evolvedWeapon === weaponId)) return skinId;');
push('  }');
push('  return null;');
push('}');
push('export function getSkinLabel(skinId: string): string {');
push('  const skin = (active.skins as unknown as LooseRecord)[skinId];');
push('  if (isRecord(skin) && typeof skin.label === "string" && skin.label.trim()) return skin.label;');
push('  warnOnce("skin-label:" + skinId, "[display-names] missing skin label for " + skinId + "; showing neutral placeholder");');
push('  return active.placeholder;');
push('}');
push('export function getSkinFamily(skinId: string): string | null {');
push('  const skin = (active.skins as unknown as LooseRecord)[skinId];');
push('  if (isRecord(skin) && typeof skin.family === "string") return skin.family;');
push('  warnOnce("skin-family:" + skinId, "[display-names] missing skin family for " + skinId);');
push('  return null;');
push('}');
push('/** Skin IDs usable by a weapon/evolution (empty for names without a skin family). */');
push('export function getSkinVariantsForWeapon(weaponId: string): string[] {');
push('  const out: string[] = [];');
push('  for (const [skinId, skin] of Object.entries(active.skins as unknown as Record<string, LooseRecord>)) {');
push('    if (isRecord(skin) && (skin.baseWeapon === weaponId || skin.evolvedWeapon === weaponId)) out.push(skinId);');
push('  }');
push('  return out;');
push('}');
push('/** Human-readable group label from groupLabels (never a raw category key). */');
push('export function getGroupLabel(category: NameCategory): string {');
push('  const labels = active.groupLabels as unknown as LooseRecord;');
push('  const label = isRecord(labels) ? labels[category] : undefined;');
push('  if (typeof label === "string" && label.trim()) return label;');
push('  warnOnce("group-label:" + category, "[display-names] missing group label for " + category);');
push('  return active.placeholder;');
push('}');
push('/** Display term from docs/12 section 9 (e.g. currency -> 灯油); neutral placeholder when unknown. */');
push('export function getTerm(key: string): string {');
push('  const terms = active.terms as unknown as LooseRecord;');
push('  const value = terms[key];');
push('  if (typeof value === "string" && value.trim()) return value;');
push('  warnOnce("term:" + key, "[display-names] missing term 「" + key + "」; showing neutral placeholder");');
push('  return active.placeholder;');
push('}');
push('');
push('/** Training card copy from training.descriptions; unknown attributes warn once and show the neutral placeholder. */');
push('export function getTrainingDescription(id: string): string {');
push('  const descriptions = active.training.descriptions as unknown as LooseRecord;');
push('  const value = descriptions[id];');
push('  if (typeof value === "string" && value.trim()) return value;');
push('  warnOnce("training-description:" + id, "[display-names] missing training description for attribute 「" + id + "」; showing neutral placeholder");');
push('  return active.placeholder;');
push('}');
push('/** Training card title: design titleTemplate with {name} resolved from the attributes group. */');
push('export function formatTrainingTitle(id: string): string {');
push('  const res = resolveName("attributes", id);');
push('  const template = active.training.titleTemplate;');
push('  return template.includes("{name}") ? template.split("{name}").join(res.name) : res.name;');
push('}');
push('/** Training progress line: design subtitleTemplate with {level} replaced by current trained stacks. */');
push('export function formatTrainingSubtitle(level: number): string {');
push('  const stacks = typeof level === "number" && Number.isFinite(level) ? Math.max(0, Math.floor(level)) : 0;');
push('  const template = active.training.subtitleTemplate;');
push('  if (!template.includes("{level}")) return active.placeholder;');
push('  return template.split("{level}").join(String(stacks));');
push('}');
push('');
push('/** Validate and adopt a runtime display-names resource (schemaVersion 1). Invalid bundles are rejected and the current bundle stays active. */');
push('export function registerDisplayNames(candidate: unknown): RegistrationResult {');
push('  const errors: string[] = [];');
push('  if (!isRecord(candidate)) return { ok: false, errors: ["[display-names] bundle is not an object"] };');
push('  if (candidate.schemaVersion !== 1) errors.push("schemaVersion must be 1");');
push('  if (typeof candidate.placeholder !== "string" || !candidate.placeholder.trim()) errors.push("placeholder must be a non-empty string");');
push('  const groups = candidate.groups;');
push('  if (!isRecord(groups)) errors.push("groups is missing");');
push('  else {');
push('    for (const category of NAME_CATEGORY_ORDER) {');
push('      const group = groups[category];');
push('      if (!isRecord(group)) { errors.push("groups." + category + " is missing"); continue; }');
push('      const ids = Object.keys(group);');
push('      if (ids.length === 0) errors.push("groups." + category + " is empty");');
push('      for (const id of ids) {');
push('        const value = group[id];');
push('        if (category === "achievements") {');
push('          if (!isRecord(value) || typeof value.name !== "string" || !value.name.trim()) errors.push("achievements." + id + ".name is missing");');
push('        } else if (typeof value === "string") {');
push('          if (!value.trim()) errors.push(category + "." + id + " is blank");');
push('        } else if (isRecord(value)) {');
push('          for (const [skinKey, sub] of Object.entries(value)) if (typeof sub !== "string" || !sub.trim()) errors.push(category + "." + id + "." + skinKey + " is blank");');
push('        } else errors.push(category + "." + id + " has an invalid type");');
push('      }');
push('    }');
push('    for (const key of Object.keys(groups)) if (!(NAME_CATEGORY_ORDER as readonly string[]).includes(key)) errors.push("groups has unknown category " + key);');
push('  }');
push('  if (!isRecord(candidate.skins)) errors.push("skins is missing");');
push('  if (!isRecord(candidate.terms)) errors.push("terms is missing");');
push("  const training = candidate.training;");
push("  if (!isRecord(training)) errors.push(\"training is missing\");");
push("  else {");
push("    const trainingRecord = training as LooseRecord;");
push("    if (typeof trainingRecord.titleTemplate !== \"string\" || !trainingRecord.titleTemplate.includes(\"{name}\")) errors.push(\"training.titleTemplate must contain {name}\");");
push("    if (typeof trainingRecord.subtitleTemplate !== \"string\" || !trainingRecord.subtitleTemplate.includes(\"{level}\")) errors.push(\"training.subtitleTemplate must contain {level}\");");
push("    const descriptions = trainingRecord.descriptions;");
push("    if (!isRecord(descriptions)) errors.push(\"training.descriptions is missing\");");
push("    else {");
push("      const attrs = isRecord(groups) && isRecord(groups.attributes) ? groups.attributes : {};");
push("      for (const id of Object.keys(attrs)) {");
push("        const text = descriptions[id];");
push("        if (typeof text !== \"string\" || !text.trim()) errors.push(\"training.descriptions.\" + id + \" is missing\");");
push("      }");
push("      for (const id of Object.keys(descriptions)) if (!Object.prototype.hasOwnProperty.call(attrs, id)) errors.push(\"training.descriptions has unknown attribute \" + id);");
push("    }");
push("  }");
push("  if (errors.length > 0) return { ok: false, errors };");
push('  active = candidate as unknown as DisplayNamesBundle;');
push('  warned.clear();');
push('  return { ok: true, errors: [] };');
push('}');
push('');
const moduleSource = lines.join('\n');

// ---------- emit ----------
const resourceSource = json + '\n';
const check = process.argv.includes('--check');
const stale = [];
function isStale(file, wanted) {
  if (!existsSync(file)) return true;
  try { return readFileSync(file, 'utf8') !== wanted; } catch { return true; }
}
if (isStale(outModule, moduleSource)) stale.push(relative(gameRoot, outModule).replaceAll('\\', '/'));
if (isStale(outResource, resourceSource)) stale.push(relative(gameRoot, outResource).replaceAll('\\', '/'));
if (check) {
  if (stale.length) {
    console.error('[build-names] generated artifacts are stale: ' + stale.join(', ') + ' - run node tooling/scripts/build-names.mjs');
    process.exit(1);
  }
  console.log('[build-names] up to date: names.ts + resources/data/display-names.json match design/display-names.json');
} else {
  mkdirSync(dirname(outModule), { recursive: true });
  mkdirSync(dirname(outResource), { recursive: true });
  writeFileSync(outModule, moduleSource, 'utf8');
  writeFileSync(outResource, resourceSource, 'utf8');
  console.log('[build-names] wrote ' + relative(gameRoot, outModule).replaceAll('\\', '/') + ' (' + Buffer.byteLength(moduleSource) + ' bytes) and ' + relative(gameRoot, outResource).replaceAll('\\', '/') + ' (' + Buffer.byteLength(resourceSource) + ' bytes)');
  console.log('[build-names] stable IDs: ' + ALL_ORDER.map((c) => c + '=' + Object.keys(doc.groups[c]).length).join(', '));
}
