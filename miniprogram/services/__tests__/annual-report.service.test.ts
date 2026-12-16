import type { Account, BillRecord } from '../../types';
import { buildAnnualReport, recordsOfYear } from '../annual-report.service';

function account(id: string, name: string, parentId?: string | null): Account {
  return {
    _id: id,
    name,
    type: 'expense',
    icon: '◉',
    color: '#111111',
    sortOrder: 0,
    builtIn: false,
    isDeleted: false,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    parentId: parentId ?? null,
  };
}

function record(
  id: string,
  date: string,
  amountInCents: number,
  type: 'income' | 'expense' = 'expense',
  accountId: string = 'food',
  extra: Partial<BillRecord> = {}
): BillRecord {
  return {
    _id: id,
    accountId,
    type,
    amountInCents,
    note: '',
    date,
    images: [],
    isDeleted: false,
    createdAt: `${date}T08:00:00.000Z`,
    updatedAt: `${date}T08:00:00.000Z`,
    createdAtMs: 1,
    updatedAtMs: 1,
    ...extra,
  };
}

describe('annual-report.service', () => {
  const accounts: Account[] = [
    account('food', '餐饮'),
    account('lunch', '午餐', 'food'),
    account('traffic', '交通'),
    account('salary', '工资'),
  ];

  it('按年过滤、软删排除与年度汇总', () => {
    const records = [
      record('r1', '2025-12-31', 999, 'expense'),
      record('r2', '2026-01-02', 1500, 'expense', 'lunch'),
      record('r3', '2026-01-02', 500, 'expense', 'food'),
      record('r4', '2026-02-10', 3000, 'expense', 'traffic'),
      record('r5', '2026-02-11', 8000, 'income', 'salary'),
      record('r6', '2026-03-01', 1000, 'expense', 'food', { isDeleted: true }),
    ];
    expect(recordsOfYear(records, 2026)).toHaveLength(4);
    const report = buildAnnualReport(records, accounts, 2026, '2026-06-15');
    expect(report.hasData).toBe(true);
    expect(report.recordCount).toBe(4);
    expect(report.expenseInCents).toBe(5000);
    expect(report.incomeInCents).toBe(8000);
    expect(report.balanceInCents).toBe(3000);
    expect(report.activeMonths).toBe(2);
    expect(report.monthlyAverageExpenseInCents).toBe(Math.round(5000 / 6));
    expect(report.activeDays).toBe(3);
    expect(report.maxExpenseDay?.date).toBe('2026-02-10');
    expect(report.maxExpenseDay?.expenseInCents).toBe(3000);
    expect(report.monthly).toHaveLength(12);
    expect(report.monthly[0].expenseInCents).toBe(2000);
    expect(report.monthly[1].incomeInCents).toBe(8000);
    expect(report.topRecords.map((r) => r._id)).toEqual(['r4', 'r2', 'r3']);
  });

  it('历史年份按 12 个月日均，且子分类汇总到父分类', () => {
    const records = [
      record('r1', '2025-05-01', 2000, 'expense', 'lunch'),
      record('r2', '2025-05-02', 1000, 'expense', 'food'),
      record('r3', '2025-06-01', 3000, 'expense', 'traffic'),
    ];
    const report = buildAnnualReport(records, accounts, 2025, '2026-06-15');
    expect(report.expenseInCents).toBe(6000);
    expect(report.monthlyAverageExpenseInCents).toBe(500);
    expect(report.topCategories[0].accountId).toBe('food');
    expect(report.topCategories[0].amountInCents).toBe(3000);
    expect(report.topCategories[0].count).toBe(2);
    expect(report.topCategories[0].ratio).toBeCloseTo(0.5);
    expect(report.topCategory?.name).toBe('餐饮');
  });

  it('空年份与孤儿分类回退', () => {
    const empty = buildAnnualReport([], accounts, 2024, '2026-06-15');
    expect(empty.hasData).toBe(false);
    expect(empty.expenseInCents).toBe(0);
    expect(empty.maxExpenseDay).toBeNull();
    expect(empty.topCategory).toBeNull();
    expect(empty.monthlyAverageExpenseInCents).toBe(0);

    const orphan = buildAnnualReport(
      [record('o1', '2026-04-01', 700, 'expense', 'ghost')],
      accounts,
      2026,
      '2026-04-20'
    );
    expect(orphan.topCategories[0].name).toBe('未分类');
    expect(orphan.topCategories[0].accountId).toBe('ghost');
  });

  it('并列金额排序稳定且大额同额按日期新者优先', () => {
    const records = [
      record('a', '2026-01-01', 1000, 'expense', 'food'),
      record('b', '2026-01-05', 1000, 'expense', 'food'),
      record('c', '2026-01-03', 1000, 'expense', 'traffic'),
    ];
    const report = buildAnnualReport(records, accounts, 2026, '2026-12-01');
    expect(report.topRecords.map((r) => r._id)).toEqual(['b', 'c', 'a']);
    expect(report.topCategories.map((c) => c.accountId)).toEqual(['food', 'traffic']);
    expect(report.maxExpenseDay?.date).toBe('2026-01-01');
  });
});
