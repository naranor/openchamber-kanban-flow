export function formatDisplayTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) {
    return iso;
  }
  return date.toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
}

function pad2(value: number): string {
  return String(value).padStart(2, '0');
}

/** Convert stored ISO-8601 to a value accepted by `<input type="datetime-local">`. */
export function isoToDatetimeLocalValue(iso: string): string {
  const trimmed = iso.trim();
  if (trimmed === '') {
    return '';
  }
  const date = new Date(trimmed);
  if (Number.isNaN(date.getTime())) {
    return '';
  }
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}T${pad2(date.getHours())}:${pad2(date.getMinutes())}`;
}

/** Convert a datetime-local draft to ISO-8601 for persistence; empty → null. */
export function datetimeLocalValueToIso(localValue: string): string | null {
  const trimmed = localValue.trim();
  if (trimmed === '') {
    return null;
  }
  const ms = Date.parse(trimmed);
  if (Number.isNaN(ms)) {
    throw new Error('Invalid schedule date/time');
  }
  return new Date(ms).toISOString();
}
