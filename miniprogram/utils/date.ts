
export const UTC8_OFFSET_MS = 8 * 60 * 60 * 1000;

export const DAY_MS = 24 * 60 * 60 * 1000;

export function toUTC8Date(input: number | string | Date): Date {
  let ms: number;
  if (input instanceof Date) {
    ms = input.getTime();
  } else if (typeof input === 'number') {
    ms = input;
  } else {
    ms = Date.parse(input);
  }
  if (!Number.isFinite(ms)) {
    throw new Error(`Invalid date input: ${String(input)}`);
  }
  return new Date(ms + UTC8_OFFSET_MS);
}

export function todayISO8(nowMs: number = Date.now()): string {
  return dateToISO8(nowMs);
}

export function dateToISO8(ms: number): string {
  const d = toUTC8Date(ms);
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, '0');
  const day = String(d.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function monthOf(ms: number = Date.now()): string {
  return dateToISO8(ms).slice(0, 7);
}

export function monthOfDate(date: string): string {
  return date.slice(0, 7);
}

export function startOfDayMs(date: string): number {
  const [y, m, d] = date.split('-').map(Number);

  return Date.UTC(y, m - 1, d, 0, 0, 0, 0) - UTC8_OFFSET_MS;
}

export function endOfDayMs(date: string): number {
  return startOfDayMs(date) + DAY_MS;
}

export function shiftMonth(month: string, delta: number): string {
  const [y, m] = month.split('-').map(Number);
  const total = y * 12 + (m - 1) + delta;
  const ny = Math.floor(total / 12);
  const nm = ((total % 12) + 12) % 12;
  return `${String(ny).padStart(4, '0')}-${String(nm + 1).padStart(2, '0')}`;
}

export function isLeapYear(year: number): boolean {
  return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
}

export function daysInMonth(year: number, month: number): number {
  if (month < 1 || month > 12) {
    throw new Error(`Invalid month: ${month}`);
  }
  if (month === 2) {
    return isLeapYear(year) ? 29 : 28;
  }
  return [4, 6, 9, 11].includes(month) ? 30 : 31;
}

export function clampDayToMonth(year: number, month: number, day: number): number {
  return Math.min(day, daysInMonth(year, month));
}

export interface DateParts {
  year: number;
  month: number;
  day: number;
}

export function clampSelectableDate(
  year: number,
  month: number,
  day: number,
  minYear: number,
  max: DateParts,
): DateParts {
  if (year < minYear) return { year: minYear, month: 1, day: 1 };
  if (year > max.year) return { ...max };
  if (year === max.year) {
    if (month > max.month) return { ...max };
    if (month === max.month && day > max.day) {
      return { year, month, day: max.day };
    }
  }
  const safeMonth = Math.min(12, Math.max(1, month));
  return { year, month: safeMonth, day: Math.min(Math.max(1, day), daysInMonth(year, safeMonth)) };
}

export function nowISOWithMs(nowMs: number = Date.now()): { iso: string; ms: number } {
  return { iso: new Date(nowMs).toISOString(), ms: nowMs };
}

export function isValidDate(date: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return false;
  const [y, m, d] = date.split('-').map(Number);
  if (m < 1 || m > 12) return false;
  return d >= 1 && d <= daysInMonth(y, m);
}

export function isValidMonth(month: string): boolean {
  if (!/^\d{4}-\d{2}$/.test(month)) return false;
  const m = Number(month.slice(5, 7));
  return m >= 1 && m <= 12;
}
