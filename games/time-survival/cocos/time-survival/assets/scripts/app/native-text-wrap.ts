/** Shared CJK/Latin line breaker: intact numbers/Lv/percent/units, kinsoku punctuation, brackets, no single-char last line. Pure TS. */
export type WrapGlyphWidth = (codePoint: number, fontSize: number) => number;
const OPENERS = new Set(['（', '(', '【', '[', '《', '「', '『', '〈', '〔', '｛', '{', '“', '‘']);
const CLOSERS = new Set(['）', ')', '】', ']', '》', '」', '』', '〉', '〕', '｝', '}', '”', '’']);
const CLOSING_PUNCT = new Set<string>(Array.from(CLOSERS).concat(['，', ',', '。', '.', '、', '；', ';', '：', ':', '？', '?', '！', '!', '%', '％', '…', '—', '～', '·']));
const UNIT_WORDS = ['金币', '分钟', '小时', '经验', '生命', '攻击', '速度', '护盾', '伤害', '秒', '级', '层', '个', '次', '件', '倍', '点', '分', '天', '年', '名', '枚', '页', '帧', '槽', '把'];
const ASCII_RUN = /[A-Za-z0-9_+\-./:%#@&×~=^]/;

/** Base tokens: ASCII/number runs (including Lv.3, 250%, 20:00 and signed numbers) stay whole; numeric runs bind a trailing unit. */
export function tokenizeWrapAtoms(paragraph: string): string[] {
  const chars = Array.from(String(paragraph ?? '')); const out: string[] = []; let i = 0;
  while (i < chars.length) {
    const ch = chars[i]!;
    if (ch === ' ' || ch === '\t') { let j = i + 1; while (j < chars.length && (chars[j] === ' ' || chars[j] === '\t')) j += 1; out.push(chars.slice(i, j).join('')); i = j; continue; }
    const signed = (ch === '+' || ch === '-' || ch === '×') && /[A-Za-z0-9]/.test(chars[i + 1] ?? '');
    if (/[A-Za-z0-9]/.test(ch) || signed) {
      let j = i + 1; while (j < chars.length && ASCII_RUN.test(chars[j]!)) j += 1;
      let text = chars.slice(i, j).join('');
      if (/[0-9]/.test(text)) {
        let k = j; let gap = '';
        while (k < chars.length && (chars[k] === ' ' || chars[k] === '\t')) { gap += chars[k]; k += 1; }
        const rest = chars.slice(k, k + 3).join('');
        const unit = UNIT_WORDS.find((u) => rest.startsWith(u));
        if (unit && gap.length <= 1) { text += gap + unit; j = k + unit.length; }
      }
      out.push(text); i = j; continue;
    }
    out.push(ch); i += 1;
  }
  return out;
}

function buildUnits(paragraph: string, measure: (s: string) => number, limit: number): string[] {
  const tokens = tokenizeWrapAtoms(paragraph); const merged: string[] = []; let i = 0;
  while (i < tokens.length) {
    const t = tokens[i]!;
    if (OPENERS.has(t)) {
      let depth = 0; let close = -1;
      for (let j = i; j < tokens.length; j += 1) {
        if (OPENERS.has(tokens[j]!)) depth += 1; else if (CLOSERS.has(tokens[j]!)) { depth -= 1; if (depth === 0) { close = j; break; } }
      }
      if (close > i) {
        const span = tokens.slice(i, close + 1).join('');
        if (measure(span) <= limit) { merged.push(span); i = close + 1; continue; }
      }
    }
    merged.push(t); i += 1;
  }
  const units: string[] = []; let pendingOpen = '';
  for (const t of merged) {
    if (OPENERS.has(t)) { pendingOpen += t; continue; }
    if (pendingOpen) { units.push(pendingOpen + t); pendingOpen = ''; continue; }
    if (CLOSING_PUNCT.has(t) && units.length > 0) { units[units.length - 1] += t; continue; }
    units.push(t);
  }
  if (pendingOpen) units.push(pendingOpen);
  // Keep Lv level ranges together (Lv.3 → Lv.4) as one semantic chip, even when punctuation is attached.
  const LV_PREFIX = /^Lv\.[0-9]+/;
  const glued: string[] = [];
  for (let k = 0; k < units.length; k += 1) {
    const t = units[k]!;
    if (LV_PREFIX.test(t)) {
      let j = k + 1; while (j < units.length && /^[ \t]+$/.test(units[j]!)) j += 1;
      const arrow = units[j];
      if (arrow === '→' || arrow === '->') {
        j += 1; while (j < units.length && /^[ \t]+$/.test(units[j]!)) j += 1;
        if (j < units.length && LV_PREFIX.test(units[j]!)) {
          const range = t + ' ' + arrow + ' ' + units[j]!;
          if (measure(range) <= limit) { glued.push(range); k = j; continue; }
          // Too wide even alone: keep each level whole and break after the arrow instead of splitting 'Lv.4'.
          glued.push(t + ' ' + arrow); glued.push(units[j]!); k = j; continue;
        }
      }
    }
    glued.push(t);
  }
  return glued;
}

export function wrapStableText(text: string, fontSize: number, maxWidth: number, glyphWidth: WrapGlyphWidth): string[] {
  const fs = Number.isFinite(fontSize) ? Math.max(1, fontSize) : 1;
  const limit = Math.max(fs, Number.isFinite(maxWidth) ? maxWidth : fs);
  const cache = new Map<string, number>();
  const measure = (s: string): number => { const hit = cache.get(s); if (hit !== undefined) return hit; let w = 0; for (const ch of s) w += glyphWidth(ch.codePointAt(0) ?? 0, fs); cache.set(s, w); return w; };
  const result: string[] = [];
  for (const para of String(text ?? '').split(/\r?\n/)) {
    if (!para) { result.push(''); continue; }
    const units = buildUnits(para, measure, limit);
    const lines: string[][] = []; let line: string[] = []; let used = 0;
    const trim = (ls: string[]): string[] => { let a = 0, b = ls.length; while (a < b && /^[ \t]+$/.test(ls[a]!)) a += 1; while (b > a && /^[ \t]+$/.test(ls[b - 1]!)) b -= 1; return ls.slice(a, b); };
    const push = (): void => { const t = trim(line); lines.push(t); line = []; used = 0; };
    for (const unit of units) {
      const white = /^[ \t]+$/.test(unit);
      if (white && line.length === 0) continue;
      const uw = measure(unit);
      if (white) {
        if (used + uw > limit) { push(); continue; }
        line.push(unit); used += uw; continue;
      }
      if (uw > limit) {
        if (line.length) push();
        let piece = ''; let pw = 0;
        for (const ch of unit) {
          const cw = glyphWidth(ch.codePointAt(0) ?? 0, fs);
          if (piece && pw + cw > limit) { lines.push([piece]); piece = ''; pw = 0; }
          piece += ch; pw += cw;
        }
        if (piece) { line = [piece]; used = pw; }
        continue;
      }
      if (line.length && used + uw > limit) push();
      line.push(unit); used += uw;
    }
    if (line.length || lines.length === 0) push();
    const visible = (ls: string[]): string => ls.join('').replace(/\s+/g, '');
    if (lines.length > 1) {
      const last = lines[lines.length - 1]!; const prev = lines[lines.length - 2]!;
      const prevVisible = trim(prev).filter((u) => !/^[ \t]+$/.test(u));
      if (Array.from(visible(last)).length === 1 && prevVisible.length >= 3) {
        const candidate = prevVisible[prevVisible.length - 1]!;
        if (measure(candidate) + measure(visible(last)) <= limit) {
          const idx = prev.lastIndexOf(candidate);
          if (idx > 0) { prev.splice(idx); last.unshift(candidate); }
        }
      }
    }
    for (const ls of lines) result.push(ls.join('').replace(/^[ \t]+|[ \t]+$/g, ''));
  }
  return result.length ? result : [''];
}
