/**
 * Presentation-only readable prose for configuration descriptions and achievement conditions.
 * Configs retain stable IDs for rule lookup; players must never see ATTR_*, AD01, W09, S03, ... .
 * Every stable ID is resolved through the single display-name bundle (data/names.ts).
 * Unknown IDs warn once inside resolveId and fall back to the neutral placeholder, never the raw ID.
 */
import { resolveId } from '../data/names';

// Longest/most-specific prefixes first; the surrounding prefix is preserved by the replace callback.
const STABLE_ID_PATTERN = 'ATTR_[A-Z0-9_]+|CHEST\\d{2}|ITEM\\d{2}|COS\\d{2}|WE\\d{2}|EL\\d{2}|MO\\d{2}|SI\\d{2}|AD\\d{2}|W\\d{2}|B\\d{2}|A\\d{2}|S\\d{2}|M\\d{2}|U\\d{2}|P\\d{2}|E\\d{2}';
const STABLE_ID_GLOBAL = new RegExp('(^|[^A-Za-z0-9_])(?:' + STABLE_ID_PATTERN + ')(?![A-Za-z0-9_])', 'g');
const STABLE_ID_CAPTURE = new RegExp('(^|[^A-Za-z0-9_])(' + STABLE_ID_PATTERN + ')(?![A-Za-z0-9_])', 'g');
const LEVEL_ABBREV = /(^|[^A-Za-z0-9_])L(\d+)(?![A-Za-z0-9_])/g;

/**
 * Replace stable IDs in rule prose with their design display names.
 * Examples: `AD01` → 失败前复活, `ATTR_REVIVAL` → 复活, `WE09/W09` → design names, `L6` → Lv.6.
 * Formatting backticks around replaced IDs are dropped so delivered prose is plain text.
 */
export function humanizeStableIds(text: string | null | undefined): string {
  if (typeof text !== 'string' || !text) return '';
  const withNames = text.replace(STABLE_ID_CAPTURE, (whole, prefix: string, token: string) => prefix + resolveId(token).name);
  return withNames
    .replace(/`/g, '')
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/\*\*/g, '')
    .replace(LEVEL_ABBREV, (_whole, prefix: string, digits: string) => prefix + 'Lv.' + digits);
}

/** Failsafe predicate used by tests/tools: does this visible line still contain a raw stable code? */
export function containsRawStableId(text: string | null | undefined): boolean {
  if (typeof text !== 'string' || !text) return false;
  STABLE_ID_GLOBAL.lastIndex = 0;
  return STABLE_ID_GLOBAL.test(text) || /(^|[^A-Za-z0-9_])L\d+(?![A-Za-z0-9_])/.test(text);
}
