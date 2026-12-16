import type { Account, BillRecord } from '../../types';
import { setStorageAdapter, STORAGE_KEYS } from '../../utils/storage';
import type { StorageAdapter } from '../../utils/storage';
import {
  categoryRatios,
  monthlyTrend,
  recordsOfMonth,
  summarizeMonth,
  comparePreviousMonth,
  dailyAverageExpense,
  topExpenseRecords,
  monthDailyTotals,
  buildCalendarCells,
} from '../stats.service';

function makeRecord(
  overrides: Partial<BillRecord> & { date: string; amountInCents: number }
): BillRecord {
  return {
    _id: Math.random().toString(36).slice(2),
    accountId: 'acc-food',
    type: 'expense',
    note: '',
    images: [],
    isDeleted: false,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    createdAtMs: 0,
    updatedAtMs: 0,
    ...overrides,
  };
}

const records: BillRecord[] = [
  makeRecord({ date: '2026-01-05', amountInCents: 1200 }),
  makeRecord({ date: '2026-01-31', amountInCents: 800, accountId: 'acc-transport' }),
  makeRecord({ date: '2026-01-10', amountInCents: 50000, type: 'income' }),
  makeRecord({ date: '2026-02-01', amountInCents: 300 }),
  makeRecord({ date: '2026-01-20', amountInCents: 999, isDeleted: true }),
];

const accounts: Account[] = [
  {
    _id: 'acc-food',
    name: '餐饮',
    type: 'expense',
    icon: '🍚',
    color: '#8B7BE8',
    sortOrder: 0,
    builtIn: true,
    isDeleted: false,
    createdAt: '',
    updatedAt: '',
  },
  {
    _id: 'acc-transport',
    name: '交通',
    type: 'expense',
    icon: '🚌',
    color: '#5E4FB5',
    sortOrder: 1,
    builtIn: true,
    isDeleted: false,
    createdAt: '',
    updatedAt: '',
  },
];

describe('recordsOfMonth', () => {
  it('按月份过滤且不串月', () => {
    expect(recordsOfMonth(records, '2026-01')).toHaveLength(3);
    expect(recordsOfMonth(records, '2026-02')).toHaveLength(1);
    expect(recordsOfMonth(records, '2026-03')).toHaveLength(0);
  });

  it('过滤软删除记录', () => {
    expect(recordsOfMonth(records, '2026-01').some((r) => r.isDeleted)).toBe(false);
  });
});

describe('summarizeMonth', () => {
  it('收支汇总与结余（整数分）', () => {
    const summary = summarizeMonth(records, '2026-01');
    expect(summary.incomeInCents).toBe(50000);
    expect(summary.expenseInCents).toBe(2000);
    expect(summary.balanceInCents).toBe(48000);
  });

  it('空月返回全 0', () => {
    const summary = summarizeMonth(records, '2026-03');
    expect(summary.incomeInCents).toBe(0);
    expect(summary.expenseInCents).toBe(0);
    expect(summary.balanceInCents).toBe(0);
  });
});

describe('categoryRatios', () => {
  it('按金额降序且占比为 0~1', () => {
    const ratios = categoryRatios(records, accounts, '2026-01');
    expect(ratios[0].accountId).toBe('acc-food');
    expect(ratios[0].ratio).toBeCloseTo(0.6);
    expect(ratios[1].ratio).toBeCloseTo(0.4);
    expect(ratios.reduce((s, r) => s + r.ratio, 0)).toBeCloseTo(1);
  });

  it('未知分类回退为「未分类」', () => {
    const withUnknown = [
      ...records,
      makeRecord({ date: '2026-01-11', amountInCents: 100, accountId: 'unknown' }),
    ];
    const ratios = categoryRatios(withUnknown, accounts, '2026-01');
    expect(ratios.some((r) => r.name === '未分类')).toBe(true);
  });
});

describe('monthlyTrend', () => {
  it('近 6 个月含空月补零', () => {
    const trend = monthlyTrend(records, '2026-03', 6);
    expect(trend).toHaveLength(6);
    expect(trend[0].month).toBe('2025-10');
    expect(trend[5].month).toBe('2026-03');
    expect(trend[5].expenseInCents).toBe(0);
  });

  it('P1-1 回归：跨月数据各月独立汇总，不串月', () => {
    const list = [
      makeRecord({ date: '2025-11-05', amountInCents: 1000 }),
      makeRecord({ date: '2026-01-10', amountInCents: 2000 }),
      makeRecord({ date: '2026-03-02', amountInCents: 3000 }),
      makeRecord({ date: '2026-03-20', amountInCents: 500 }),
    ];
    const trend = monthlyTrend(list, '2026-03', 6);
    expect(trend.map((t) => t.month)).toEqual([
      '2025-10',
      '2025-11',
      '2025-12',
      '2026-01',
      '2026-02',
      '2026-03',
    ]);
    expect(trend.map((t) => t.expenseInCents)).toEqual([0, 1000, 0, 2000, 0, 3500]);
  });

  it('P1-1 回归：跨年窗口按自然月滚动', () => {
    const trend = monthlyTrend([], '2026-02', 6);
    expect(trend.map((t) => t.month)).toEqual([
      '2025-09',
      '2025-10',
      '2025-11',
      '2025-12',
      '2026-01',
      '2026-02',
    ]);
    expect(trend.every((t) => t.expenseInCents === 0 && t.incomeInCents === 0)).toBe(true);
  });

  it('P1-1 回归：混合收支按月分别汇总，趋势只看支出', () => {
    const list = [
      makeRecord({ date: '2026-01-05', amountInCents: 1200 }),
      makeRecord({ date: '2026-01-10', amountInCents: 50000, type: 'income' }),
      makeRecord({ date: '2026-02-03', amountInCents: 800, type: 'income' }),
    ];
    const trend = monthlyTrend(list, '2026-02', 2);
    expect(trend[0]).toEqual({
      month: '2026-01',
      incomeInCents: 50000,
      expenseInCents: 1200,
      balanceInCents: 48800,
    });
    expect(trend[1]).toEqual({
      month: '2026-02',
      incomeInCents: 800,
      expenseInCents: 0,
      balanceInCents: 800,
    });
  });

  it('P1-1 回归：软删除记录不计入趋势', () => {
    const list = [
      makeRecord({ date: '2026-03-01', amountInCents: 900 }),
      makeRecord({ date: '2026-03-02', amountInCents: 500, isDeleted: true }),
    ];
    expect(monthlyTrend(list, '2026-03', 1)[0].expenseInCents).toBe(900);
  });
});

function memoryAdapter(): StorageAdapter & { data: Map<string, string> } {
  const data = new Map<string, string>();
  return {
    data,
    getItem: (k) => data.get(k) ?? null,
    setItem: (k, v) => data.set(k, v),
    removeItem: (k) => data.delete(k),
  };
}

interface StatsPageConfig {
  data: Record<string, unknown>;
  onShow(): void;
  refresh(): void;
}

interface StatsPageThis {
  data: Record<string, unknown>;
  accountMap: Record<string, unknown>;
  setData(patch: Record<string, unknown>): void;
  refresh(): void;
}

describe('F2 统计补全', () => {
  it('comparePreviousMonth 计算环比差值，上月为 0 时 percent 为 null', () => {
    const feb = comparePreviousMonth(records, '2026-02');
    expect(feb.previousExpenseInCents).toBe(2000);
    expect(feb.currentExpenseInCents).toBe(300);
    expect(feb.deltaInCents).toBe(-1700);
    expect(feb.percent).toBeCloseTo(-0.85);
    const jan = comparePreviousMonth(records, '2026-01');
    expect(jan.previousExpenseInCents).toBe(0);
    expect(jan.percent).toBeNull();
  });

  it('dailyAverageExpense 当月按已过天数，历史月按整月，未来月为 0', () => {
    expect(dailyAverageExpense(records, '2026-01', '2026-01-10')).toBe(200);
    expect(dailyAverageExpense(records, '2026-01', '2026-02-15')).toBe(65);
    expect(dailyAverageExpense(records, '2026-03', '2026-02-15')).toBe(0);
    expect(dailyAverageExpense(records, '2026-01', '2026-01-10')).toBe(Math.round(2000 / 10));
  });

  it('topExpenseRecords 仅取当月支出，按金额降序并支持 limit', () => {
    const top = topExpenseRecords(records, '2026-01', 5);
    expect(top).toHaveLength(2);
    expect(top[0].amountInCents).toBe(1200);
    expect(top[1].amountInCents).toBe(800);
    expect(topExpenseRecords(records, '2026-01', 1)).toHaveLength(1);
  });
});

describe('F5 消费日历与 F10 二级分类汇总', () => {
  it('monthDailyTotals 按天汇总当月未删除记录', () => {
    const list = [
      makeRecord({ date: '2026-02-01', amountInCents: 100, createdAtMs: 1 }),
      makeRecord({ date: '2026-02-01', amountInCents: 200, createdAtMs: 2 }),
      makeRecord({ date: '2026-02-10', amountInCents: 500, type: 'income' }),
      makeRecord({ date: '2026-02-11', amountInCents: 999, isDeleted: true }),
    ];
    const totals = monthDailyTotals(list, '2026-02');
    expect(totals).toHaveLength(28);
    expect(totals[0]).toMatchObject({ date: '2026-02-01', expenseInCents: 300, count: 2 });
    expect(totals[9]).toMatchObject({ date: '2026-02-10', incomeInCents: 500, count: 1 });
    expect(totals[10].count).toBe(0);
  });

  it('buildCalendarCells 以周一为首列并分 0-4 级热力', () => {
    const totals = monthDailyTotals(
      [
        makeRecord({ date: '2026-02-01', amountInCents: 100 }),
        makeRecord({ date: '2026-02-02', amountInCents: 1000 }),
      ],
      '2026-02'
    );
    const cells = buildCalendarCells('2026-02', totals);
    expect(cells.length % 7).toBe(0);
    expect(cells.slice(0, 6).every((c) => c.day === 0)).toBe(true);
    expect(cells[6]).toMatchObject({ date: '2026-02-01', day: 1, level: 1 });
    expect(cells[7]).toMatchObject({ date: '2026-02-02', day: 2, level: 4 });
    expect(cells[8]).toMatchObject({ day: 3, level: 0 });
  });

  it('categoryRatios 将子分类支出汇总到父分类，孤儿回退自身', () => {
    const parent: Account = { ...accounts[0], _id: 'p1', name: '餐饮' };
    const child: Account = {
      ...accounts[0],
      _id: 'c1',
      name: '早餐',
      parentId: 'p1',
    };
    const orphan: Account = {
      ...accounts[0],
      _id: 'c2',
      name: '孤儿',
      parentId: 'ghost',
    };
    const list = [
      makeRecord({ date: '2026-03-01', amountInCents: 300, accountId: 'c1' }),
      makeRecord({ date: '2026-03-02', amountInCents: 200, accountId: 'c2' }),
    ];
    const ratios = categoryRatios(list, [parent, child, orphan], '2026-03');
    const byId = new Map(ratios.map((r) => [r.accountId, r]));
    expect(byId.get('p1')?.amountInCents).toBe(300);
    expect(byId.has('c1')).toBe(false);
    expect(byId.get('c2')?.amountInCents).toBe(200);
  });
});

describe('stats 页面数据口径（回归）', () => {
  let config: StatsPageConfig;
  let adapter: ReturnType<typeof memoryAdapter>;

  beforeAll(() => {
    (globalThis as unknown as { Page: (c: StatsPageConfig) => void }).Page = (c) => {
      config = c;
    };
    (
      globalThis as unknown as { getApp: () => { globalData: { lastTabSwitchAt: number } } }
    ).getApp = () => ({
      globalData: { lastTabSwitchAt: 0 },
    });
    require('../../pages/stats/index');
  });

  beforeEach(() => {
    adapter = memoryAdapter();
    setStorageAdapter(adapter);
    adapter.setItem(STORAGE_KEYS.accounts, JSON.stringify(accounts));
  });

  function makePage(currentMonth: string): StatsPageThis {
    const ctx = { data: { currentMonth }, accountMap: {} } as unknown as StatsPageThis;
    ctx.setData = (patch) => {
      Object.assign(ctx.data, patch);
    };
    ctx.refresh = () => (config.refresh as (this: StatsPageThis) => void).call(ctx);
    return ctx;
  }

  function seed(list: BillRecord[]): void {
    adapter.setItem(STORAGE_KEYS.records, JSON.stringify(list));
  }

  it('P1-1 回归：近 6 月趋势吃全量记录，跨月柱子不再恒为 0', () => {
    seed([
      makeRecord({ date: '2025-11-05', amountInCents: 1000 }),
      makeRecord({ date: '2026-01-10', amountInCents: 2000 }),
      makeRecord({ date: '2026-03-02', amountInCents: 3000 }),
    ]);
    const ctx = makePage('2026-03');
    ctx.refresh();
    const bars = ctx.data.barData as Array<{ label: string; value: number }>;
    expect(bars).toHaveLength(6);
    expect(bars.map((b) => b.value)).toEqual([0, 1000, 0, 2000, 0, 3000]);
    expect(ctx.data.expenseCents).toBe(3000);
    expect(ctx.data.empty).toBe(false);
  });

  it('P1-3 回归：仅有收入的月份，支出构成走空态', () => {
    seed([makeRecord({ date: '2026-03-01', amountInCents: 500000, type: 'income' })]);
    const ctx = makePage('2026-03');
    ctx.refresh();
    expect(ctx.data.empty).toBe(false);
    expect(ctx.data.hasExpense).toBe(false);
    expect(ctx.data.segments).toEqual([]);
    expect(ctx.data.ratios).toEqual([]);
    expect(ctx.data.incomeCents).toBe(500000);
  });

  it('P1-3 回归：有支出的月份正常出构成', () => {
    seed([
      makeRecord({ date: '2026-03-01', amountInCents: 1200 }),
      makeRecord({ date: '2026-03-02', amountInCents: 500000, type: 'income' }),
    ]);
    const ctx = makePage('2026-03');
    ctx.refresh();
    expect(ctx.data.hasExpense).toBe(true);
    expect((ctx.data.segments as unknown[]).length).toBe(1);
    expect(ctx.data.centerValue).toBe('12.00');
  });

  it('P2-1 回归：首次 onShow 不重复刷新，从其它页返回时刷新', () => {
    seed([]);
    const ctx = makePage('2026-03');
    let refreshes = 0;
    ctx.refresh = () => {
      refreshes += 1;
    };
    const onShow = config.onShow as (this: StatsPageThis) => void;
    onShow.call(ctx);
    expect(refreshes).toBe(0);
    onShow.call(ctx);
    expect(refreshes).toBe(1);
  });
});
