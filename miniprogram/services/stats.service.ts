import type { Account, BillRecord, CategoryRatio, MonthSummary } from '../types';
import { daysInMonth, monthOfDate, shiftMonth } from '../utils/date';
import { ratioOf, sumCents } from '../utils/money';
import { TOKEN_ACCENT } from '../utils/tokens';

export function activeRecords(records: BillRecord[]): BillRecord[] {
  return records.filter((r) => !r.isDeleted);
}

export function recordsOfMonth(records: BillRecord[], month: string): BillRecord[] {
  return activeRecords(records).filter((r) => monthOfDate(r.date) === month);
}

export function summarizeMonth(records: BillRecord[], month: string): MonthSummary {
  const list = recordsOfMonth(records, month);
  const incomeInCents = sumCents(
    list.filter((r) => r.type === 'income').map((r) => r.amountInCents)
  );
  const expenseInCents = sumCents(
    list.filter((r) => r.type === 'expense').map((r) => r.amountInCents)
  );
  return {
    month,
    incomeInCents,
    expenseInCents,
    balanceInCents: incomeInCents - expenseInCents,
  };
}

export function categoryRatios(
  records: BillRecord[],
  accounts: Account[],
  month: string,
  type: 'income' | 'expense' = 'expense'
): CategoryRatio[] {
  const list = recordsOfMonth(records, month).filter((r) => r.type === type);
  const total = sumCents(list.map((r) => r.amountInCents));
  const accountMap = new Map<string, Account>();
  accounts.filter((a) => !a.isDeleted).forEach((a) => accountMap.set(a._id, a));
  const byAccount = new Map<string, number>();
  list.forEach((r) => {
    const acc = accountMap.get(r.accountId);
    let targetId = r.accountId;
    if (acc && acc.parentId) {
      const parent = accountMap.get(acc.parentId);
      if (parent) targetId = parent._id;
    }
    byAccount.set(targetId, (byAccount.get(targetId) ?? 0) + r.amountInCents);
  });
  return Array.from(byAccount.entries())
    .map(([accountId, amountInCents]) => {
      const acc = accountMap.get(accountId);
      return {
        accountId,
        name: acc?.name ?? '未分类',
        color: acc?.color ?? TOKEN_ACCENT,
        amountInCents,
        ratio: ratioOf(amountInCents, total),
      };
    })
    .sort((a, b) => b.amountInCents - a.amountInCents);
}

export interface MonthComparison {
  month: string;
  previousMonth: string;
  currentExpenseInCents: number;
  previousExpenseInCents: number;
  deltaInCents: number;
  percent: number | null;
}

export function comparePreviousMonth(records: BillRecord[], month: string): MonthComparison {
  const previousMonth = shiftMonth(month, -1);
  const currentExpenseInCents = summarizeMonth(records, month).expenseInCents;
  const previousExpenseInCents = summarizeMonth(records, previousMonth).expenseInCents;
  const deltaInCents = currentExpenseInCents - previousExpenseInCents;
  return {
    month,
    previousMonth,
    currentExpenseInCents,
    previousExpenseInCents,
    deltaInCents,
    percent: previousExpenseInCents > 0 ? deltaInCents / previousExpenseInCents : null,
  };
}

export function dailyAverageExpense(
  records: BillRecord[],
  month: string,
  todayISO: string
): number {
  const [year, monthNumber] = month.split('-').map(Number);
  const todayMonth = todayISO.slice(0, 7);
  let divisor = 0;
  if (month === todayMonth) divisor = Number(todayISO.slice(8, 10));
  else if (month < todayMonth) divisor = daysInMonth(year, monthNumber);
  const total = summarizeMonth(records, month).expenseInCents;
  if (divisor <= 0 || total <= 0) return 0;
  return Math.round(total / divisor);
}

export function topExpenseRecords(
  records: BillRecord[],
  month: string,
  limit: number = 5
): BillRecord[] {
  return recordsOfMonth(records, month)
    .filter((r) => r.type === 'expense')
    .sort((a, b) => {
      if (a.amountInCents !== b.amountInCents) return b.amountInCents - a.amountInCents;
      if (a.date !== b.date) return a.date > b.date ? -1 : 1;
      return b.createdAtMs - a.createdAtMs;
    })
    .slice(0, Math.max(0, limit));
}

export interface DayTotal {
  date: string;
  day: number;
  expenseInCents: number;
  incomeInCents: number;
  count: number;
}

export function monthDailyTotals(records: BillRecord[], month: string): DayTotal[] {
  const [year, monthNumber] = month.split('-').map(Number);
  const totalDays = daysInMonth(year, monthNumber);
  const totals: DayTotal[] = [];
  for (let day = 1; day <= totalDays; day += 1) {
    const date = `${month}-${String(day).padStart(2, '0')}`;
    totals.push({ date, day, expenseInCents: 0, incomeInCents: 0, count: 0 });
  }
  const index = new Map(totals.map((t) => [t.date, t]));
  recordsOfMonth(records, month).forEach((r) => {
    const bucket = index.get(r.date);
    if (!bucket) return;
    bucket.count += 1;
    if (r.type === 'expense') bucket.expenseInCents += r.amountInCents;
    else bucket.incomeInCents += r.amountInCents;
  });
  return totals;
}

export interface CalendarCell {
  date: string;
  day: number;
  expenseInCents: number;
  level: number;
}

export function buildCalendarCells(month: string, totals: DayTotal[]): CalendarCell[] {
  const [year, monthNumber] = month.split('-').map(Number);
  const totalDays = daysInMonth(year, monthNumber);
  const firstWeekday = new Date(year, monthNumber - 1, 1).getDay();
  const offset = (firstWeekday + 6) % 7;
  const totalMap = new Map(totals.map((t) => [t.date, t]));
  const maxExpense = totals.reduce((max, t) => Math.max(max, t.expenseInCents), 0);
  const cells: CalendarCell[] = [];
  for (let i = 0; i < offset; i += 1) {
    cells.push({ date: '', day: 0, expenseInCents: 0, level: 0 });
  }
  for (let day = 1; day <= totalDays; day += 1) {
    const date = `${month}-${String(day).padStart(2, '0')}`;
    const amount = totalMap.get(date)?.expenseInCents ?? 0;
    let level = 0;
    if (amount > 0 && maxExpense > 0) {
      level = Math.min(4, Math.max(1, Math.ceil((amount / maxExpense) * 4)));
    }
    cells.push({ date, day, expenseInCents: amount, level });
  }
  while (cells.length % 7 !== 0) {
    cells.push({ date: '', day: 0, expenseInCents: 0, level: 0 });
  }
  return cells;
}

export function monthlyTrend(
  records: BillRecord[],
  endMonth: string,
  months: number
): MonthSummary[] {
  const result: MonthSummary[] = [];
  const [y, m] = endMonth.split('-').map(Number);
  for (let i = months - 1; i >= 0; i -= 1) {
    const total = y * 12 + (m - 1) - i;
    const yy = Math.floor(total / 12);
    const mm = ((total % 12) + 12) % 12;
    const month = `${String(yy).padStart(4, '0')}-${String(mm + 1).padStart(2, '0')}`;
    result.push(summarizeMonth(records, month));
  }
  return result;
}
