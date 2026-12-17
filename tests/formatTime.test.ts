import { describe, expect, test } from 'bun:test';
import {
  datetimeLocalValueToIso,
  formatDisplayTime,
  isoToDatetimeLocalValue,
} from '../src/ui/formatTime.ts';

describe('formatTime schedule conversion', () => {
  test('round-trips a local datetime-local value through ISO', () => {
    const local = '2026-06-15T14:30';
    const iso = datetimeLocalValueToIso(local);
    expect(iso).not.toBeNull();
    expect(iso).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}/);
    expect(isoToDatetimeLocalValue(iso ?? '')).toBe(local);
  });

  test('empty local value clears schedule', () => {
    expect(datetimeLocalValueToIso('')).toBeNull();
    expect(datetimeLocalValueToIso('   ')).toBeNull();
    expect(isoToDatetimeLocalValue('')).toBe('');
  });

  test('invalid local value throws', () => {
    expect(() => datetimeLocalValueToIso('not-a-date')).toThrow('Invalid schedule date/time');
  });

  test('formatDisplayTime keeps invalid strings', () => {
    expect(formatDisplayTime('not-iso')).toBe('not-iso');
  });
});
