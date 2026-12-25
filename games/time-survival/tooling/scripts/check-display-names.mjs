#!/usr/bin/env node
// Read-only single-source guard for display names and player-visible copy.
// Usage: node tooling/scripts/check-display-names.mjs [--json] [--names-only] [--max-list N] [--help]
// Exit code: 0 = JSON integrity OK and no unexplained docs leak; 1 = integrity error or unexplained leak.
// No file is written. docs/10 (historical ledger), docs/14 (generated design material) and docs/README.md (lead-owned entry index) are listed separately as scoped exemptions; docs 00–22 otherwise, including 17/18, are in scope.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url));
const GAME_ROOT = path.resolve(SCRIPT_DIR, '../..');
const JSON_PATH = path.join(GAME_ROOT, 'design/display-names.json');
const DOCS_ROOT = path.join(GAME_ROOT, 'docs');

let args = process.argv.slice(2);
let jsonMode = false, namesOnly = false, maxList = 200;
for (let i = 0; i < args.length; i++) {
  if (args[i] === '--json') jsonMode = true;
  else if (args[i] === '--names-only') namesOnly = true;
  else if (args[i] === '--help' || args[i] === '-h') {
    console.log('用法: node tooling/scripts/check-display-names.mjs [--json] [--names-only] [--max-list N]\n只读校验 design/display-names.json 的结构与唯一性，并扫描 docs/**/*.md 中残留的显示名、标题或短描述。\n豁免文件: docs/10（历史台账）、docs/14（素材设计生成资料）、docs/README.md（入口索引，Lead 维护）；单列计数，不使校验失败。其余 docs 00–22（含17/18）均须无残留。\n普通语言白名单见脚本 ORDINARY_LANGUAGE；--names-only 只扫名称字段。');
    process.exit(0);
  } else if (args[i] === '--max-list') maxList = Number(args[++i]);
  else { console.error('未知参数: ' + args[i]); process.exit(2); }
}

// These words double as ordinary Chinese/mechanics language in prose. They stay visible
// when genuinely used as generic wording, not as a quotation of the display field.
const ORDINARY_LANGUAGE = {
  '范围': '通用属性/范围语义（也是 ATTR_AREA 的属性简名）',
  '数量': '通用数量语义（也是 ATTR_AMOUNT 的属性简名）',
  '冷却': '通用冷却语义（也是 ATTR_COOLDOWN 的属性简名）',
  '护甲': '通用防护语义（也是 ATTR_ARMOR 的属性简名）',
  '手气': '通用口语（也是 ATTR_LUCK 的属性简名）',
  '福气': '普通吉祥用语与货币 colloquial 称呼（也是 terms.currency / ITEM02 短名）',
  '宝匣': '通用器物类别词（具体两类以 CHEST01/CHEST02 标示）',
  '精英': '通用敌人类别词（EL01 用 ID 标示）',
  '出发': '普通动词（也是 terms.runStart 的备选文案）',
  '元气上限': '通用属性语义（也是 ATTR_MAX_HP 的属性简名）',
  '元气回复': '通用属性语义（也是 ATTR_RECOVERY 的属性简名）',
  '飞行速度': '通用属性语义（也是 ATTR_PROJECTILE_SPEED 的属性简名）',
  '留场时间': '通用属性语义（也是 ATTR_DURATION 的属性简名）',
  '出手距离': '通用属性语义（也是 ATTR_ATTACK_RANGE 的属性简名）',
  '出手速度': '通用属性语义（也是 ATTR_ATTACK_SPEED 的属性简名）',
  '加码': '通用风险语义（也是 ATTR_CURSE 的属性简名）'
};

const EXPECTED_GROUPS = {
  heroes: 6, weapons: 17, weapon_evolutions: 17, passives: 8, exclusive_passives: 4,
  upgrades: 12, enemies: 14, items: 3, chests: 2, map_objects: 4, maps: 3, stages: 3,
  cosmetics: 1, attributes: 18, resources: 3, statuses: 4, traits: 6,
  achievement_categories: 5, achievements: 36
};
const EXEMPT_FILES = new Set([
  'docs/10-待定项与变更记录.md',
  'docs/14-素材设计.md',
  'docs/README.md'
]);
const EXEMPT_REASON = 'scoped exemption: historical ledger / generated design material / lead-owned entry index; listed with counts, not treated as current wording';

function fail(error) { console.error(error); process.exit(1); }

let raw, j;
try { raw = fs.readFileSync(JSON_PATH, 'utf8'); j = JSON.parse(raw); }
catch (e) { console.error('JSON 读取/解析失败: ' + e.message); process.exit(1); }

const errors = [];
const check = (ok, msg) => { if (!ok) errors.push(msg); };
const isNonEmptyString = (v) => typeof v === 'string' && v.length > 0;
const visibleTextIssues = [];
function badText(s, where) {
  if (typeof s !== 'string' || s.length === 0) visibleTextIssues.push(where + ': 必须是非空字符串');
  else if (s !== s.trim()) visibleTextIssues.push(where + ': 有首尾空白');
  else if (/[\u0000-\u001f\u007f]/.test(s)) visibleTextIssues.push(where + ': 有控制字符');
  else if (s.includes('\n') || s.includes('\r')) visibleTextIssues.push(where + ': 有多行文本');
}

check(j && j.schemaVersion === 2, 'schemaVersion 必须是 2');
check(j.id === 'time-survival-display-names', 'id 必须是 time-survival-display-names');
check(j.locale === 'zh-CN', 'locale 必须是 zh-CN');
check(typeof j.namingVersion === 'string' && /^v0\.22\.\d+$/.test(j.namingVersion), 'namingVersion 必须是 v0.22.x');
check(/^\d{4}-\d{2}-\d{2}$/.test(String(j.updatedAt)), 'updatedAt 必须是 YYYY-MM-DD');
check(j.authority === 'design/display-names.json', 'authority 必须指向 design/display-names.json');
if (errors.length) fail(errors.join('\n'));

badText(j.description, 'description');
check(Array.isArray(j.notes), 'notes 必须是数组');
check(Array.isArray(j.groupOrder), 'groupOrder 必须是数组');
check(j.groups && typeof j.groups === 'object' && !Array.isArray(j.groups), 'groups 必须是对象');
const order = j.groupOrder || [];
check(new Set(order).size === order.length, 'groupOrder 有重复键');
check(order.length === Object.keys(EXPECTED_GROUPS).length, 'groupOrder 长度应为 ' + Object.keys(EXPECTED_GROUPS).length);
for (const g of order) {
  check(j.groups && Object.prototype.hasOwnProperty.call(j.groups, g), 'groupOrder 键在 groups 缺失: ' + g);
  const count = j.groups && j.groups[g] ? Object.keys(j.groups[g]).length : -1;
  check(count === EXPECTED_GROUPS[g], 'groups.' + g + ' 计数 ' + count + ' 应为 ' + EXPECTED_GROUPS[g]);
}
for (const g of Object.keys(EXPECTED_GROUPS)) check(order.includes(g), 'groupOrder 缺少 ' + g);
check(j.groupLabels && Object.keys(j.groupLabels).length === order.length && order.every(g => isNonEmptyString(j.groupLabels[g])), 'groupLabels 必须与 groupOrder 同键且非空');

// Stable ID uniqueness (keys across all named groups; prefixes/keys cannot collide).
const groupKeyCounts = new Map();
for (const g of order) {
  const entries = j.groups?.[g] || {};
  for (const [id, v] of Object.entries(entries)) {
    groupKeyCounts.set(id, (groupKeyCounts.get(id) || 0) + 1);
    if (!v || typeof v !== 'object' || Array.isArray(v)) { errors.push('groups.' + g + '.' + id + ' 必须是对象'); continue; }
    badText(v.name, 'groups.' + g + '.' + id + '.name');
    if ('description' in v) badText(v.description, 'groups.' + g + '.' + id + '.description');
    if ('title' in v) badText(v.title, 'groups.' + g + '.' + id + '.title');
  }
}
for (const [id, n] of groupKeyCounts) if (n !== 1) errors.push('稳定 ID 在命名组中重复: ' + id + ' ×' + n);
check(groupKeyCounts.size === Object.values(EXPECTED_GROUPS).reduce((a, b) => a + b, 0), '命名组稳定 ID 总数应为 ' + Object.values(EXPECTED_GROUPS).reduce((a, b) => a + b, 0));
for (const id of ['A01', 'A36']) check(Boolean(j.groups.achievements?.[id]), '缺少成就 ' + id);
check(j.groups.achievements?.A30?.hiddenBeforeUnlock === true, 'A30.hiddenBeforeUnlock 必须为 true');
check(j.groups.achievements?.A36?.appearance === 'COS01', 'A36.appearance 必须为 COS01');
try { JSON.parse(JSON.stringify(j)); } catch (e) { errors.push('JSON 不能往返序列化: ' + e.message); }
badText(j.groupLabels && j.groupLabels.heroes, 'groupLabels.heroes(非显示名)');

// terms / labels / skins / training
check(j.terms && Object.keys(j.terms).length === 24, 'terms 应为 24 键');
for (const [k, v] of Object.entries(j.terms || {})) {
  if (!v || typeof v !== 'object') { errors.push('terms.' + k + ' 必须是对象'); continue; }
  badText(v.text, 'terms.' + k + '.text'); badText(v.usage, 'terms.' + k + '.usage');
}
check(j.labels && Object.keys(j.labels).length === 12, 'labels 应为 12 键');
const labelCats = {};
for (const [k, v] of Object.entries(j.labels || {})) {
  if (!v || typeof v !== 'object') { errors.push('labels.' + k + ' 必须是对象'); continue; }
  labelCats[v.category] = (labelCats[v.category] || 0) + 1;
  badText(v.name, 'labels.' + k + '.name'); badText(v.usage, 'labels.' + k + '.usage');
}
check(labelCats.page === 3 && labelCats.action === 8 && labelCats.guide === 1, 'labels 分类计数应为 page3/action8/guide1');
check(j.skins && Object.keys(j.skins).length === 2, 'skins 应为 2');
for (const [k, v] of Object.entries(j.skins || {})) {
  for (const f of ['label', 'baseName', 'evolvedName']) badText(v && v[f], 'skins.' + k + '.' + f);
  check(v && ['A', 'B'].includes(v.family), 'skins.' + k + '.family 必须为 A/B');
  check(Array.isArray(v?.heroes) && v.heroes.length > 0, 'skins.' + k + '.heroes 必须非空');
}
check(j.skins?.SKIN_W10_A?.family === 'A' && j.skins?.SKIN_W10_B?.family === 'B', 'W10/WE10 双表现皮 A/B 家族缺失');
check(j.training && typeof j.training === 'object', 'training 必须是对象');
badText(j.training?.titleTemplate, 'training.titleTemplate'); badText(j.training?.subtitleTemplate, 'training.subtitleTemplate');
check(j.training?.titleTemplate === '练手 · {name}' && j.training?.subtitleTemplate === '已练 {level} 回', 'training 模板占位符契约变化');
check(j.training?.cards && Object.keys(j.training.cards).length === 18, 'training.cards 应为 18');
const attrKeys = new Set(Object.keys(j.groups.attributes || {}));
const trainKeys = new Set(Object.keys(j.training.cards || {}));
check(attrKeys.size === 18 && [...attrKeys].every(k => trainKeys.has(k)) && [...trainKeys].every(k => attrKeys.has(k)), 'training.cards 键必须恰好等于 18 个 attributes 键');
for (const [k, v] of Object.entries(j.training.cards || {})) {
  badText(v && v.name, 'training.cards.' + k + '.name'); badText(v && v.description, 'training.cards.' + k + '.description');
}
check(j.history && typeof j.history === 'object', 'history 必须是对象');
const hist = j.history || {};
check(Object.keys(hist.retiredEnemies || {}).length === 4, 'history.retiredEnemies 应为 4');
check(Object.keys(hist.debugItems || {}).length === 3, 'history.debugItems 应为 3');
check(Object.keys(hist.ads || {}).length === 4, 'history.ads 应为 4');
check(Object.keys(hist.lifecycle || {}).length === 7, 'history.lifecycle 应为 7');
for (const k of Object.keys(hist.lifecycle || {})) check(Object.prototype.hasOwnProperty.call(hist.lifecycle, k), 'lifecycle 缺失 ' + k);
for (const [id, v] of Object.entries(hist.retiredEnemies || {})) {
  badText(v?.name, 'history.retiredEnemies.' + id + '.name');
  check(hist.lifecycle?.[id] === 'retired_definition_only', 'history.lifecycle.' + id + ' 必须为 retired_definition_only');
}
for (const [id, v] of Object.entries(hist.debugItems || {})) {
  badText(v?.name, 'history.debugItems.' + id + '.name');
  check(hist.lifecycle?.[id] === 'debug_only_retained_definition', 'history.lifecycle.' + id + ' 必须为 debug_only_retained_definition');
}
for (const [id, v] of Object.entries(hist.ads || {})) {
  badText(v?.name, 'history.ads.' + id + '.name'); badText(v?.legacyButtonOrNote, 'history.ads.' + id + '.legacyButtonOrNote');
  check(v?.firstReleaseEnabled === false, 'history.ads.' + id + '.firstReleaseEnabled 必须为 false');
}
for (const id of Object.keys(hist.lifecycle || {})) check(Object.prototype.hasOwnProperty.call(hist.retiredEnemies || {}, id) || Object.prototype.hasOwnProperty.call(hist.debugItems || {}, id), 'lifecycle 无对应历史 ID: ' + id);
check(Object.keys(hist.retiredEnemies || {}).includes('EL02') && Object.keys(hist.retiredEnemies || {}).includes('B03'), '历史退役敌人 ID 边界变化');
badText(hist.exposure, 'history.exposure');
for (const [id, v] of Object.entries(hist.ads || {})) check(v && v.firstReleaseEnabled === false, 'history.ads.' + id + '.firstReleaseEnabled 必须为 false');

for (const msg of [...errors, ...visibleTextIssues]) fail('显示名 JSON 校验失败:\n- ' + [...new Set([...errors, ...visibleTextIssues])].join('\n- '));

// ---------- Token derivation (only visible fields) ----------
const tokens = new Map(); // exact string -> {kind:'name'|'copy', sources:Set, length}
function addToken(rawText, kind, source) {
  if (typeof rawText !== 'string') return;
  const t = rawText.trim();
  if (t.length < 2) return; // one-character alternatives such as 你 are too generic to match; no one-char display names exist
  if (!/[\u3400-\u9fff]/.test(t)) return;
  let rec = tokens.get(t);
  if (!rec) { rec = { kind, sources: new Set() }; tokens.set(t, rec); }
  if (kind === 'copy' && rec.kind === 'name') rec.kind = 'copy';
  rec.sources.add(source);
}
function addSplit(rawText, kind, source, separators) {
  if (typeof rawText !== 'string') return;
  addToken(rawText, kind, source);
  for (let part of rawText.split(separators)) {
    part = part.trim().replace(/^[A-Za-z][：:]\s*/, '').replace(/[「」『』《》“”"'。；;，,]+$/u, '').trim();
    if (part.length >= 2) addToken(part, kind, source);
  }
}
for (const g of order) {
  for (const [id, v] of Object.entries(j.groups[g])) {
    addToken(v.name, 'name', 'groups.' + g + '.' + id + '.name');
    if (v.title && v.title !== v.name) addToken(v.title, 'name', 'groups.' + g + '.' + id + '.title');
    if (v.description) addToken(v.description, 'copy', 'groups.' + g + '.' + id + '.description');
  }
}
for (const [k, v] of Object.entries(j.terms)) addSplit(v.text, 'name', 'terms.' + k + '.text', /[／/；;→]/u);
for (const [k, v] of Object.entries(j.labels)) addToken(v.name, 'name', 'labels.' + k + '.name');
for (const [k, v] of Object.entries(j.skins)) {
  addSplit(v.label, 'name', 'skins.' + k + '.label', /→/u);
  addToken(v.baseName, 'name', 'skins.' + k + '.baseName');
  addToken(v.evolvedName, 'name', 'skins.' + k + '.evolvedName');
}
for (const [k, v] of Object.entries(j.training.cards)) {
  addToken(v.name, 'name', 'training.cards.' + k + '.name');
  addToken(v.description, 'copy', 'training.cards.' + k + '.description');
}
for (const [id, v] of Object.entries(hist.retiredEnemies || {})) addToken(v.name, 'name', 'history.retiredEnemies.' + id + '.name');
for (const [id, v] of Object.entries(hist.debugItems || {})) addToken(v.name, 'name', 'history.debugItems.' + id + '.name');
for (const [id, v] of Object.entries(hist.ads || {})) {
  addToken(v.name, 'name', 'history.ads.' + id + '.name');
  addToken(v.legacyButtonOrNote, 'copy', 'history.ads.' + id + '.legacyButtonOrNote');
}
const allTokens = [...tokens.entries()].filter(([, v]) => !namesOnly || v.kind !== 'copy');
const tokenByLen = [...allTokens].sort((a, b) => b[0].length - a[0].length);
const maxLen = tokenByLen.reduce((m, [t]) => Math.max(m, t.length), 0);

// ---------- Docs scan ----------
function walk(dir) {
  const out = [];
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, e.name);
    if (e.isDirectory()) out.push(...walk(full));
    else if (e.isFile() && e.name.toLowerCase().endsWith('.md')) out.push(full);
  }
  return out;
}
const docFiles = walk(DOCS_ROOT).sort((a, b) => a.localeCompare(b, 'en'));
const leaks = []; // unexplained name/copy occurrences
const exemptLeaks = [];
const whiteHits = {}; // token -> count in non-exempt docs
let whiteTotal = 0;
const files = [];
const seenNames = new Set(tokenByLen.filter(([, v]) => v.kind === 'name').map(([t]) => t));
const seenCopy = new Set(tokenByLen.filter(([, v]) => v.kind === 'copy').map(([t]) => t));

function scanLine(line, fileRel, lineNo) {
  let i = 0;
  while (i < line.length) {
    let best = null;
    const lim = Math.min(maxLen, line.length - i);
    for (let l = lim; l >= 2; l--) {
      const sub = line.slice(i, i + l);
      if (tokens.has(sub) && (!namesOnly || tokens.get(sub).kind !== 'copy')) { best = sub; break; }
    }
    if (!best) { i++; continue; }
    const info = tokens.get(best);
    const exempt = EXEMPT_FILES.has(fileRel);
    const rec = { file: fileRel, line: lineNo, column: i + 1, token: best, kinds: [...info.sources].map(s => s.includes('.description') || s.includes('.legacyButtonOrNote') ? 'copy' : 'name').filter((x, idx, a) => a.indexOf(x) === idx), sources: [...info.sources].slice(0, 8) };
    if (info.kind === 'name' && ORDINARY_LANGUAGE[best]) {
      // An explicit generic wording occurrence. Still counted/reportable, never silently dropped.
      if (!exempt) { whiteHits[best] = (whiteHits[best] || 0) + 1; whiteTotal++; }
    } else if (exempt) {
      exemptLeaks.push(rec);
    } else {
      leaks.push(rec);
    }
    i += best.length;
  }
}
for (const f of docFiles) {
  const rel = path.relative(GAME_ROOT, f).replaceAll('\\', '/');
  const text = fs.readFileSync(f, 'utf8');
  const lines = text.split(/\r?\n/);
  let before = leaks.length;
  let beforeEx = exemptLeaks.length;
  for (let n = 0; n < lines.length; n++) scanLine(lines[n], rel, n + 1);
  files.push({ file: rel, exempt: EXEMPT_FILES.has(rel), lineCount: lines.length, findings: leaks.length - before, exemptFindings: exemptLeaks.length - beforeEx });
}

// ---------- Report ----------
const countsByGroup = Object.fromEntries(order.map(g => [g, Object.keys(j.groups[g]).length]));
const summary = {
  ok: leaks.length === 0,
  generatedAt: new Date().toISOString(),
  json: { path: 'design/display-names.json', schemaVersion: j.schemaVersion, namingVersion: j.namingVersion, bytes: Buffer.byteLength(raw, 'utf8'), countsByGroup, totals: { namedEntries: groupKeyCounts.size, groupCount: order.length, terms: Object.keys(j.terms).length, labels: Object.keys(j.labels).length, trainings: Object.keys(j.training.cards).length, skins: Object.keys(j.skins).length, history: { retiredEnemies: Object.keys(hist.retiredEnemies).length, debugItems: Object.keys(hist.debugItems).length, ads: Object.keys(hist.ads).length, lifecycle: Object.keys(hist.lifecycle).length } }, duplicateStableIds: 0, integrity: 'OK' },
  tokenModel: { names: seenNames.size, copy: seenCopy.size, total: allTokens.length, whitelist: ORDINARY_LANGUAGE, note: 'Longest-match scan, so a longer display phrase is not double-counted with a shorter substring.' },
  docs: { root: 'docs/**/*.md', files: files.length, cleanFiles: files.filter(f => !f.exempt && f.findings === 0).length, filesWithLeaks: files.filter(f => !f.exempt && f.findings > 0), unexplainedLeaks: leaks.length, whitelistedOccurrences: whiteTotal, whitelistedByToken: whiteHits, exemptFiles: files.filter(f => f.exempt) },
  exempt: { files: [...EXEMPT_FILES], reason: EXEMPT_REASON, occurrences: exemptLeaks.length },
  leaks,
  exemptOccurrences: exemptLeaks
};
if (jsonMode) console.log(JSON.stringify(summary, null, 2));
else {
  console.log('display-names.json: OK schemaVersion=' + j.schemaVersion + ' ' + j.namingVersion + '；19 组 166 条（' + Object.entries(countsByGroup).map(([k, v]) => k + '=' + v).join(', ') + '）；terms=' + Object.keys(j.terms).length + ' labels=' + Object.keys(j.labels).length + ' training=' + Object.keys(j.training.cards).length);
  console.log('tokens: name=' + seenNames.size + ' copy=' + seenCopy.size + '；docs=' + files.length + ' 文件，无未解释残留=' + (leaks.length === 0 ? '是' : '否') + '；未解释命中=' + leaks.length + '；白名单通用语言命中=' + whiteTotal + '；豁免文件单列=' + exemptLeaks.length + ' 处/' + EXEMPT_FILES.size + ' 文件');
  if (whiteTotal) console.log('白名单通用语言: ' + Object.entries(whiteHits).sort((a, b) => b[1] - a[1]).map(([k, v]) => k + '=' + v).join('，'));
  if (exemptLeaks.length) console.log('豁免（单列不计失败）: ' + files.filter(f => f.exempt).map(f => f.file + '=' + f.exemptFindings).join('；'));
  if (leaks.length) {
    console.log('未解释残留（最多列 ' + maxList + ' 条）:');
    for (const r of leaks.slice(0, maxList)) console.log('  ' + r.file + ':' + r.line + ':' + r.column + ' [' + r.kinds.join('/') + '] ' + JSON.stringify(r.token) + ' ← ' + r.sources.join(', '));
    if (leaks.length > maxList) console.log('  … 其余 ' + (leaks.length - maxList) + ' 条用 --json 查看');
  }
  console.log(leaks.length === 0 ? 'PASS: JSON 唯一性与 docs 扫描无未解释残留。' : 'FAIL: 请改用稳定 ID / 中性语义或按来源修正 JSON。');
}
process.exit(leaks.length === 0 ? 0 : 1);
