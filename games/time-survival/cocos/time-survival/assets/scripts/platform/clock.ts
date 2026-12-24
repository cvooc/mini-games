/** Deterministic clock / local-date / week injection. No timers are scheduled here. */
import type { AccountSnapshot } from '../core/account/types';

export interface ClockPort {
  /** Epoch milliseconds. */
  now(): number;
}

export interface CalendarPort {
  /** Device-local calendar date for the timestamp, formatted YYYY-MM-DD. */
  dateKey(timestamp: number): string;
  /** Monday-based week identifier for the timestamp (YYYY-MM-DD of that local Monday). */
  weekKey(timestamp: number): string;
}

/** Manually controlled clock (tests, mock assembly). */
export class ManualClock implements ClockPort {
  private current: number;
  constructor(startMs = 1_700_000_000_000) {
    this.current = startMs;
  }
  now(): number {
    return this.current;
  }
  set(timestampMs: number): void {
    if (!Number.isFinite(timestampMs)) throw new RangeError('ManualClock.set requires a finite timestamp');
    this.current = timestampMs;
  }
  advance(deltaMs: number): void {
    if (!Number.isFinite(deltaMs)) throw new RangeError('ManualClock.advance requires a finite delta');
    this.current += deltaMs;
  }
}

export class SystemClock implements ClockPort {
  now(): number {
    return Date.now();
  }
}

function pad(value: number, width: number): string {
  let text = String(value);
  while (text.length < width) text = '0' + text;
  return text;
}

function isCanonicalYear(year: number): boolean {
  return Number.isInteger(year) && year >= 0 && year <= 9999;
}

function isoDate(year: number, monthOneBased: number, day: number): string {
  return pad(year, 4) + '-' + pad(monthOneBased, 2) + '-' + pad(day, 2);
}

function assertTimestamp(timestamp: number): void {
  if (typeof timestamp !== 'number' || !Number.isFinite(timestamp)) throw new RangeError('Timestamp must be a finite number');
}

/**
 * Fixed-offset deterministic calendar: local time = UTC + offsetMinutes.
 * No DST rules are applied, so repeated tests produce identical local dates.
 */
export class FixedOffsetCalendar implements CalendarPort {
  readonly offsetMinutes: number;
  constructor(offsetMinutes = 0) {
    if (!Number.isFinite(offsetMinutes)) throw new RangeError('FixedOffsetCalendar offsetMinutes must be finite');
    this.offsetMinutes = offsetMinutes;
  }
  private shifted(timestamp: number): Date {
    assertTimestamp(timestamp);
    return new Date(timestamp + this.offsetMinutes * 60_000);
  }
  dateKey(timestamp: number): string {
    const d = this.shifted(timestamp);
    const year = d.getUTCFullYear();
    if (!isCanonicalYear(year)) throw new RangeError('Timestamp year is out of supported range');
    return isoDate(year, d.getUTCMonth() + 1, d.getUTCDate());
  }
  weekKey(timestamp: number): string {
    const d = this.shifted(timestamp);
    const year = d.getUTCFullYear();
    if (!isCanonicalYear(year)) throw new RangeError('Timestamp year is out of supported range');
    const daysSinceMonday = (d.getUTCDay() + 6) % 7;
    const monday = new Date(Date.UTC(year, d.getUTCMonth(), d.getUTCDate() - daysSinceMonday));
    return isoDate(monday.getUTCFullYear(), monday.getUTCMonth() + 1, monday.getUTCDate());
  }
}

/** Host-local calendar using the runtime's timezone/DST rules. Imports no DOM APIs. */
export class HostLocalCalendar implements CalendarPort {
  dateKey(timestamp: number): string {
    assertTimestamp(timestamp);
    const d = new Date(timestamp);
    const year = d.getFullYear();
    if (!isCanonicalYear(year)) throw new RangeError('Timestamp year is out of supported range');
    return isoDate(year, d.getMonth() + 1, d.getDate());
  }
  weekKey(timestamp: number): string {
    assertTimestamp(timestamp);
    const d = new Date(timestamp);
    const year = d.getFullYear();
    if (!isCanonicalYear(year)) throw new RangeError('Timestamp year is out of supported range');
    const daysSinceMonday = (d.getDay() + 6) % 7;
    const monday = new Date(year, d.getMonth(), d.getDate() - daysSinceMonday);
    return isoDate(monday.getFullYear(), monday.getMonth() + 1, monday.getDate());
  }
}

/** Convenience view of the current local time for UI; pure derivation from injected ports. */
export interface LocalDateContext {
  readonly now: number;
  readonly localDate: string;
  readonly weekKey: string;
}

export function readLocalDateContext(clock: ClockPort, calendar: CalendarPort): LocalDateContext {
  const now = clock.now();
  return { now, localDate: calendar.dateKey(now), weekKey: calendar.weekKey(now) };
}

/** Re-exported type convenience for modules that define snapshot-based defaults. */
export type AccountSnapshotLike = Readonly<AccountSnapshot>;
