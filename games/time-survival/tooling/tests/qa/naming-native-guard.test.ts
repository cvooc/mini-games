/** Native presentation guard: player-visible names must come from display names, never raw stable IDs. */
import { describe, expect, it } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const packageRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const scriptsRoot = path.join(packageRoot, 'cocos', 'time-survival', 'assets', 'scripts');
const nativeDir = path.join(scriptsRoot, 'cocos');
const readScript = (...parts: string[]): string => readFileSync(path.join(nativeDir, ...parts), 'utf8');

/** Stable content IDs that must never be shown as explanatory prose. */
const STABLE_ID = /\b(?:AD\d{2}|ATTR_[A-Z_]+|STATUS_[A-Z_]+|RES_[A-Z_]+|TRAIT_[A-Z_]+|WE\d{2}|W\d{2}|EL\d{2}|E\d{2}|B\d{2}|A\d{2}|P\d{2}|SI\d{2}|U\d{2}|C\d{2}|M\d{2}|S\d{2}|MO\d{2}|ITEM\d{2}|CHEST\d{2}|COS\d{2})\b/;
const LITERAL = /'([^'\\\n]|\\.)*'|"([^"\\\n]|\\.)*"|\x60([^\x60\\]|\\.)*\x60/g;

/** Extract single/double-quoted and template literals (the source is ordinary TS, not a parser product). */
function playerFacingLiterals(source: string): Array<{ line: number; text: string }> {
  const out: Array<{ line: number; text: string }> = [];
  LITERAL.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = LITERAL.exec(source)) !== null) {
    const text = match[0];
    if (!STABLE_ID.test(text) || !/[\u4e00-\u9fff]/.test(text)) continue;
    let line = 1;
    for (let i = 0; i < match.index; i++) if (source.charCodeAt(i) === 10) line++;
    out.push({ line, text: text.replace(/\s+/g, ' ').slice(0, 240) });
  }
  return out;
}

function walkTs(dir: string): string[] {
  const files: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) files.push(...walkTs(full));
    else if (entry.name.endsWith('.ts') && entry.name !== 'names.ts') files.push(full);
  }
  return files;
}

describe('native naming guard', () => {
  it('keeps stable IDs out of Chinese player-facing string literals in app and Cocos UI', () => {
    const leaks: string[] = [];
    for (const file of walkTs(scriptsRoot)) {
      const rel = path.relative(scriptsRoot, file).split(String.fromCharCode(92)).join('/');
      if (rel.startsWith('core/') || rel.startsWith('data/') || rel.startsWith('graphics/') || rel.startsWith('audio/')) {
        continue;
      }
      const source = readFileSync(file, 'utf8');
      const hits = playerFacingLiterals(source);
      for (const hit of hits) {
        leaks.push(rel + ':' + hit.line + ' ' + hit.text);
      }
    }
    expect(leaks).toEqual([]);
  });

  it('NativeApp uses the display-name helpers for ads, revival, chests, settlement and upgrades', () => {
    const native = readScript('NativeApp.ts');
    expect(native).toContain("upgradeCardDisplay(c, this.runHeroId, this.snap)");
    expect(native).toContain("chestResultDisplay(cr, this.runHeroId)");
    expect(native).toContain("settlementUnlockNames(this.lastNewUnlocks)");
    expect(native.includes('（AD01）')).toBe(false);
    expect(native.includes('（AD04）')).toBe(false);
  });

  it('NativeAuxPages resolves ads, titles and upgrades without raw-ID fallbacks', () => {
    const aux = readScript('NativeAuxPages.ts');
    expect(aux).toContain('adName,');
    expect(aux).toContain('upgradeName,');
    expect(aux).toContain("adName('AD04')");
    expect(aux).toContain("upgradeName(m.id)");
    expect(aux).toContain("achievementTitle(m.id)");
    expect(aux).toContain("achievementTitle(achievementId)");
    expect(aux.includes('return t || achievementId')).toBe(false);
    expect(aux.includes('catch (_e) { return achievementId; }')).toBe(false);
    expect(aux.includes('return c ? c.name : id')).toBe(false);
    expect(aux.includes('if (!snap) return id;')).toBe(false);
    expect(aux.includes('? c.name : m.id')).toBe(false);
    expect(aux.includes('? this.titleFor(snap, m.id) : m.id')).toBe(false);
    expect(aux.includes('AD04 今日剩余')).toBe(false);
    expect(aux.includes('AD04（')).toBe(false);
  });
});
