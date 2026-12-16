import type { Account, BillRecord } from '../types';
import { ratioOf, sumCents } from '../utils/money';
import { TOKEN_ACCENT } from '../utils/tokens';
import { activeRecords } from './stats.service';

export interface AnnualMonthPoint {
  month: number;
  label: string;
  expenseInCents: number;
  incomeInCents: number;
}

export interface AnnualCategoryItem {
  accountId: string;
  name: string;
  color: string;
  amountInCents: number;
  ratio: number;
  count: number;
}

export interface AnnualDayItem {
  date: string;
  expenseInCents: number;
  count: number;
}

export interface AnnualReport {
  year: number;
  hasData: boolean;
  recordCount: number;
  expenseInCents: number;
  incomeInCents: number;
  balanceInCents: number;
  activeMonths: number;
  activeDays: number;
  monthlyAverageExpenseInCents: number;
  maxExpenseDay: AnnualDayItem | null;
  topCategory: AnnualCategoryItem | null;
  topCategories: AnnualCategoryItem[];
  monthly: AnnualMonthPoint[];
  topRecords: BillRecord[];
}

export function recordsOfYear(records: readonly BillRecord[], year: number): BillRecord[] {
  const prefix = `${String(year).padStart(4, '0')}-`;
  return activeRecords(records as BillRecord[]).filter((r) => r.date.startsWith(prefix));
}

export function buildAnnualReport(
  records: readonly BillRecord[],
  accounts: readonly Account[],
  year: number,
  todayISO?: string
): AnnualReport {
  const list = recordsOfYear(records, year);
  const expenseList = list.filter((r) => r.type === 'expense');
  const incomeList = list.filter((r) => r.type === 'income');
  const expenseInCents = sumCents(expenseList.map((r) => r.amountInCents));
  const incomeInCents = sumCents(incomeList.map((r) => r.amountInCents));

  const monthly: AnnualMonthPoint[] = [];
  for (let month = 1; month <= 12; month += 1) {
    const monthKey = `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}`;
    const monthRecords = list.filter((r) => r.date.startsWith(monthKey));
    monthly.push({
      month,
      label: `${month}月`,
      expenseInCents: sumCents(
        monthRecords.filter((r) => r.type === 'expense').map((r) => r.amountInCents)
      ),
      incomeInCents: sumCents(
        monthRecords.filter((r) => r.type === 'income').map((r) => r.amountInCents)
      ),
    });
  }
  const activeMonths = monthly.filter((m) => m.expenseInCents > 0 || m.incomeInCents > 0).length;

  const todayYear = todayISO ? Number(todayISO.slice(0, 4)) : null;
  const todayMonth = todayISO ? Number(todayISO.slice(5, 7)) : 12;
  const divisor = todayYear === year && todayMonth > 0 ? todayMonth : 12;
  const monthlyAverageExpenseInCents =
    activeMonths > 0 && divisor > 0 ? Math.round(expenseInCents / divisor) : 0;

  const dayMap = new Map<string, AnnualDayItem>();
  expenseList.forEach((r) => {
    const item = dayMap.get(r.date) ?? { date: r.date, expenseInCents: 0, count: 0 };
    item.expenseInCents += r.amountInCents;
    item.count += 1;
    dayMap.set(r.date, item);
  });
  const days = Array.from(dayMap.values()).sort((a, b) => {
    if (b.expenseInCents !== a.expenseInCents) return b.expenseInCents - a.expenseInCents;
    return a.date < b.date ? -1 : a.date > b.date ? 1 : 0;
  });
  const maxExpenseDay = days.length > 0 ? days[0] : null;

  const accountMap = new Map<string, Account>();
  accounts.filter((a) => !a.isDeleted).forEach((a) => accountMap.set(a._id, a));
  const categoryMap = new Map<string, AnnualCategoryItem>();
  expenseList.forEach((r) => {
    const acc = accountMap.get(r.accountId);
    let targetId = r.accountId;
    let targetAcc: Account | undefined = acc;
    if (acc && acc.parentId) {
      const parent = accountMap.get(acc.parentId);
      if (parent) {
        targetId = parent._id;
        targetAcc = parent;
      }
    }
    const existing = categoryMap.get(targetId);
    if (existing) {
      existing.amountInCents += r.amountInCents;
      existing.count += 1;
      return;
    }
    categoryMap.set(targetId, {
      accountId: targetId,
      name: targetAcc?.name ?? '未分类',
      color: targetAcc?.color ?? TOKEN_ACCENT,
      amountInCents: r.amountInCents,
      ratio: 0,
      count: 1,
    });
  });
  const topCategories = Array.from(categoryMap.values())
    .map((item) => ({ ...item, ratio: ratioOf(item.amountInCents, expenseInCents) }))
    .sort((a, b) => {
      if (b.amountInCents !== a.amountInCents) return b.amountInCents - a.amountInCents;
      return a.accountId < b.accountId ? -1 : a.accountId > b.accountId ? 1 : 0;
    });
  const topCategory = topCategories.length > 0 ? topCategories[0] : null;

  const topRecords = expenseList
    .slice()
    .sort((a, b) => {
      if (b.amountInCents !== a.amountInCents) return b.amountInCents - a.amountInCents;
      if (a.date !== b.date) return a.date > b.date ? -1 : 1;
      return b.createdAtMs - a.createdAtMs;
    })
    .slice(0, 5);

  return {
    year,
    hasData: list.length > 0,
    recordCount: list.length,
    expenseInCents,
    incomeInCents,
    balanceInCents: incomeInCents - expenseInCents,
    activeMonths,
    activeDays: new Set(list.map((r) => r.date)).size,
    monthlyAverageExpenseInCents,
    maxExpenseDay,
    topCategory,
    topCategories,
    monthly,
    topRecords,
  };
}
