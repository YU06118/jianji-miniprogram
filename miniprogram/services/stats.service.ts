import type { Account, BillRecord, CategoryRatio, MonthSummary } from '../types';
import { monthOfDate } from '../utils/date';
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
    byAccount.set(r.accountId, (byAccount.get(r.accountId) ?? 0) + r.amountInCents);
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
