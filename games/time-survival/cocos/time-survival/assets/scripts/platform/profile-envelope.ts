/**
 * Versioned JSON envelope for persisted account data. The checksum is a fast
 * non-cryptographic integrity check (two seeded FNV-1a passes) that detects
 * torn/corrupt rows; local storage is not an adversarial security boundary.
 */
export const PROFILE_ENVELOPE_FORMAT = 'time-survival-profile';
export const PROFILE_ENVELOPE_VERSION = 1;

export type ProfileEnvelopeKind = 'snapshot' | 'cleared';

export interface ProfileEnvelope {
  format: string;
  kind: ProfileEnvelopeKind;
  schemaVersion: number;
  checksum: string;
  data: unknown;
}

function hex8(value: number): string {
  let text = (value >>> 0).toString(16);
  while (text.length < 8) text = '0' + text;
  return text;
}

function fnv1a(text: string, seed: number): number {
  let hash = seed >>> 0;
  for (let i = 0; i < text.length; i += 1) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash >>> 0;
}

/** Deterministic integrity fingerprint of JSON data (checksum only, not a signature). */
export function computeProfileChecksum(data: unknown): string {
  let text: string;
  try {
    const json = JSON.stringify(data);
    text = json === undefined ? 'undefined' : json;
  } catch {
    return 'unserialisable';
  }
  return hex8(fnv1a(text, 0x811c9dc5)) + hex8(fnv1a('ts-profile:' + text, 0x9e3779b1));
}

export function encodeProfileEnvelope(kind: ProfileEnvelopeKind, schemaVersion: number, data: unknown): string {
  const envelope: ProfileEnvelope = {
    format: PROFILE_ENVELOPE_FORMAT,
    kind,
    schemaVersion,
    checksum: computeProfileChecksum(data),
    data,
  };
  return JSON.stringify(envelope);
}

export interface DecodedProfileEnvelopeOk {
  readonly ok: true;
  readonly envelope: ProfileEnvelope;
}
export interface DecodedProfileEnvelopeFailure {
  readonly ok: false;
  readonly issue: string;
}
export type DecodedProfileEnvelope = DecodedProfileEnvelopeOk | DecodedProfileEnvelopeFailure;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function decodeProfileEnvelope(text: string): DecodedProfileEnvelope {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return { ok: false, issue: 'invalid_json' };
  }
  if (!isRecord(parsed)) return { ok: false, issue: 'envelope_not_object' };
  if (parsed.format !== PROFILE_ENVELOPE_FORMAT) return { ok: false, issue: 'envelope_unknown_format' };
  const kind = parsed.kind;
  if (kind !== 'snapshot' && kind !== 'cleared') return { ok: false, issue: 'envelope_invalid_kind' };
  const schemaVersion = parsed.schemaVersion;
  if (typeof schemaVersion !== 'number' || !Number.isSafeInteger(schemaVersion) || schemaVersion < 1) {
    return { ok: false, issue: 'envelope_invalid_schemaVersion' };
  }
  if (typeof parsed.checksum !== 'string') return { ok: false, issue: 'envelope_invalid_checksum' };
  const data = parsed.data;
  if (kind === 'cleared' && data !== null) return { ok: false, issue: 'cleared_must_have_null_data' };
  if (kind === 'snapshot' && !isRecord(data)) return { ok: false, issue: 'snapshot_data_not_object' };
  const expected = computeProfileChecksum(data);
  if (parsed.checksum !== expected) return { ok: false, issue: 'checksum_mismatch' };
  return {
    ok: true,
    envelope: { format: PROFILE_ENVELOPE_FORMAT, kind, schemaVersion, checksum: parsed.checksum, data },
  };
}
