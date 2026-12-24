import { describe, it, expect } from 'vitest';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

// Cocos Creator 3.8.8's ES5 loose Babel pass rewrites `[...iterable]` into
// `[].concat(iterable)`. Arrays are fine, but Set/MapIterator/strings become a
// one-element array in the real Web build while Node/Vitest tests stay green.
// Keep this static guard plus the built-bundle Chrome smoke in the release gate.
const here = dirname(fileURLToPath(import.meta.url));
const scripts = resolve(here, '../../../cocos/time-survival/assets/scripts');
function walk(dir: string): string[] {
  return readdirSync(dir).flatMap((entry) => {
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) return /(?:vendor|node_modules)/.test(entry) ? [] : walk(full);
    return entry.endsWith('.ts') && !entry.endsWith('.d.ts') ? [full] : [];
  });
}
function stripComments(source: string): string {
  return source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:'])\/\/[^\n]*/g, '$1');
}
describe('Cocos loose-spread build compatibility', () => {
  it('never bracket-spreads a Set, Map, or iterator in runtime TypeScript', () => {
    const bad: string[] = [];
    for (const file of walk(scripts)) {
      const source = stripComments(readFileSync(file, 'utf8'));
      const rel = relative(scripts, file);
      const direct = /\[\s*\.\.\.\s*(?:new\s+Set(?:\s*<[^>]*>)?\s*\(|[^\]\n;]*?\.(?:values|keys|entries)\s*\(\s*\))/g;
      for (const m of source.matchAll(direct)) {
        const line = source.slice(0, m.index ?? 0).split('\n').length;
        bad.push(`${rel}:${line}: ${m[0].slice(0, 100)}`);
      }
      const iterables = new Set<string>();
      for (const m of source.matchAll(/\b([A-Za-z_$][\w$]*)\s*(?::[^=;\n]+)?=\s*new\s+(?:Set|Map)\b/g)) iterables.add(m[1]!);
      for (const m of source.matchAll(/\b([A-Za-z_$][\w$]*)\s*:\s*(?:Readonly|Mutable)?(?:Set|Map)<[^>\n]+>/g)) iterables.add(m[1]!);
      for (const m of source.matchAll(/\[\s*\.\.\.\s*(?:this\.)?([A-Za-z_$][\w$]*)/g)) {
        if (!iterables.has(m[1]!)) continue;
        const line = source.slice(0, m.index ?? 0).split('\n').length;
        bad.push(`${rel}:${line}: ${m[0]} (${m[1]} assigned/typed Set or Map)`);
      }
    }
    expect(bad).toEqual([]);
  });
});
