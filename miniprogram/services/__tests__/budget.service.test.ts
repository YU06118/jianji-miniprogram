import { setStorageAdapter, STORAGE_KEYS, loadBudgets, readAllBudgets } from '../../utils/storage';
import type { StorageAdapter } from '../../utils/storage';
import {
  upsertBudget,
  getBudget,
  budgetsOfMonth,
  computeProgress,
  removeBudget,
  WARNING_RATIO,
  copyBudgetsFromPreviousMonth,
  dailyAllowance,
} from '../budget.service';
import type { BillRecord, Budget, Account } from '../../types';

function memoryAdapter(): StorageAdapter {
  const data = new Map<string, string>();
  return {
    getItem: (k) => data.get(k) ?? null,
    setItem: (k, v) => data.set(k, v),
    removeItem: (k) => data.delete(k),
  };
}

function makeRecord(
  month: string,
  amountInCents: number,
  accountId = 'a1',
  isDeleted = false
): BillRecord {
  return {
    _id: `r-${Math.random().toString(36).slice(2)}`,
    accountId,
    type: 'expense',
    amountInCents,
    note: '',
    date: `${month}-15`,
    images: [],
    isDeleted,
    createdAt: '',
    updatedAt: '',
    createdAtMs: 0,
    updatedAtMs: 0,
  };
}

function makeBudget(
  month: string,
  accountId: string | null,
  amountInCents: number,
  isDeleted = false
): Budget {
  return {
    _id: `b-${month}-${accountId ?? 'all'}-${Math.random().toString(36).slice(2, 6)}`,
    month,
    accountId,
    amountInCents,
    isDeleted,
    createdAt: '',
    updatedAt: '',
    createdAtMs: 0,
    updatedAtMs: 0,
  };
}

const accounts: Account[] = [
  {
    _id: 'a1',
    name: '餐饮',
    type: 'expense',
    icon: '',
    color: '',
    sortOrder: 0,
    builtIn: true,
    isDeleted: false,
    createdAt: '',
    updatedAt: '',
  },
];

describe('budget.service upsert', () => {
  let adapter: ReturnType<typeof memoryAdapter>;

  beforeEach(() => {
    adapter = memoryAdapter();
    setStorageAdapter(adapter);
    adapter.setItem(STORAGE_KEYS.budgets, '[]');
  });

  it('新增预算并读回', () => {
    upsertBudget('2026-01', null, 100000);
    expect(getBudget('2026-01', null)?.amountInCents).toBe(100000);
  });

  it('同月同分类 upsert 幂等，不产生重复', () => {
    upsertBudget('2026-01', null, 100000);
    upsertBudget('2026-01', null, 200000);
    expect(budgetsOfMonth('2026-01')).toHaveLength(1);
    expect(getBudget('2026-01', null)?.amountInCents).toBe(200000);
  });

  it('按月隔离', () => {
    upsertBudget('2026-01', null, 100000);
    upsertBudget('2026-02', null, 200000);
    expect(budgetsOfMonth('2026-01')).toHaveLength(1);
    expect(budgetsOfMonth('2026-03')).toHaveLength(0);
  });

  it('L1 回归：清除预算后不再显示，但不留下 0 元预算', () => {
    upsertBudget('2026-01', null, 100000);
    expect(removeBudget('2026-01', null)).toBe(true);
    expect(getBudget('2026-01', null)).toBeNull();
    expect(budgetsOfMonth('2026-01')).toHaveLength(0);
    expect(loadBudgets()).toHaveLength(0);

    expect(removeBudget('2026-01', null)).toBe(false);

    expect(computeProgress('2026-01', [], accounts, budgetsOfMonth('2026-01'))).toHaveLength(0);
  });

  it('P1-9 回归：删除改为打墓碑，readAllBudgets 保留、loadBudgets 不含', () => {
    upsertBudget('2026-01', null, 100000);
    upsertBudget('2026-01', 'preset-0', 50000);
    removeBudget('2026-01', null);

    expect(loadBudgets()).toHaveLength(1);
    const all = readAllBudgets();
    expect(all).toHaveLength(2);
    const tombstone = all.find((b) => b.accountId === null);
    expect(tombstone?.isDeleted).toBe(true);
    expect(tombstone?.updatedAtMs).toBeGreaterThan(0);
    expect(tombstone?.updatedAt).toBe(new Date(tombstone!.updatedAtMs).toISOString());
    expect(budgetsOfMonth('2026-01').map((b) => b.accountId)).toEqual(['preset-0']);
  });

  it('重复删除幂等：不改动墓碑数量，第二次返回 false', () => {
    upsertBudget('2026-01', null, 100000);
    expect(removeBudget('2026-01', null)).toBe(true);
    const first = readAllBudgets()[0];
    expect(removeBudget('2026-01', null)).toBe(false);
    const second = readAllBudgets()[0];
    expect(readAllBudgets()).toHaveLength(1);
    expect(second.updatedAtMs).toBe(first.updatedAtMs);
  });

  it('删除后重新设置：复活同一条文档为未删除，而不是造出第二条', () => {
    const before = upsertBudget('2026-01', null, 100000);
    removeBudget('2026-01', null);

    const revived = upsertBudget('2026-01', null, 300000);

    expect(revived._id).toBe(before._id);
    expect(revived.isDeleted).toBe(false);
    expect(revived.createdAt).toBe(before.createdAt);
    expect(revived.updatedAtMs).toBeGreaterThanOrEqual(before.updatedAtMs);
    expect(readAllBudgets()).toHaveLength(1);
    expect(budgetsOfMonth('2026-01')).toHaveLength(1);
    expect(getBudget('2026-01', null)?.amountInCents).toBe(300000);
  });

  it('upsert 刷新 updatedAt 与 updatedAtMs（云同步据此判定本地更新）', () => {
    upsertBudget('2026-01', null, 100000);
    const stale = readAllBudgets().map((b) => ({ ...b, updatedAt: '', updatedAtMs: 0 }));
    adapter.setItem(STORAGE_KEYS.budgets, JSON.stringify(stale));

    upsertBudget('2026-01', null, 200000);

    const updated = readAllBudgets()[0];
    expect(updated.updatedAtMs).toBeGreaterThan(0);
    expect(updated.updatedAt).toBe(new Date(updated.updatedAtMs).toISOString());
  });

  it('拒绝非法参数', () => {
    expect(() => upsertBudget('2026-1', null, 100)).toThrow();
    expect(() => upsertBudget('2026-01', null, -1)).toThrow();
    expect(() => upsertBudget('2026-01', null, 1.5)).toThrow();
  });
});

describe('computeProgress', () => {
  const month = '2026-01';

  it('总预算汇总全部分类支出，分类预算只汇总本分类', () => {
    const records = [makeRecord(month, 6000, 'a1'), makeRecord(month, 4000, 'a2')];
    const budgets: Budget[] = [makeBudget(month, null, 20000), makeBudget(month, 'a1', 10000)];
    const progress = computeProgress(month, records, accounts, budgets);
    expect(progress.find((p) => p.accountId === null)?.spentInCents).toBe(10000);
    expect(progress.find((p) => p.accountId === 'a1')?.spentInCents).toBe(6000);
  });

  it('预警阈值 80% 与超支判定', () => {
    const budgets: Budget[] = [makeBudget(month, null, 10000)];
    const warn = computeProgress(month, [makeRecord(month, 8500)], accounts, budgets)[0];
    expect(WARNING_RATIO).toBe(0.8);
    expect(warn.warning).toBe(true);
    expect(warn.over).toBe(false);
    expect(warn.remainInCents).toBe(1500);

    const over = computeProgress(month, [makeRecord(month, 12000)], accounts, budgets)[0];
    expect(over.over).toBe(true);
    expect(over.warning).toBe(false);
    expect(over.remainInCents).toBe(-2000);
  });

  it('软删除记录不计入支出', () => {
    const records = [makeRecord(month, 5000, 'a1', false), makeRecord(month, 3000, 'a1', true)];
    const budgets: Budget[] = [makeBudget(month, null, 10000)];
    expect(computeProgress(month, records, accounts, budgets)[0].spentInCents).toBe(5000);
  });

  it('墓碑预算不参与进度计算（即使被调用方直接传入全量）', () => {
    const budgets: Budget[] = [makeBudget(month, null, 10000, true), makeBudget(month, 'a1', 5000)];
    const progress = computeProgress(month, [], accounts, budgets);
    expect(progress).toHaveLength(1);
    expect(progress[0].accountId).toBe('a1');
  });

  it('空分组：无预算返回空数组', () => {
    expect(computeProgress(month, [], accounts, [])).toHaveLength(0);
  });
});

describe('F3 预算助手', () => {
  let adapter: ReturnType<typeof memoryAdapter>;

  beforeEach(() => {
    adapter = memoryAdapter();
    setStorageAdapter(adapter);
    adapter.setItem(STORAGE_KEYS.accounts, JSON.stringify(accounts));
  });

  it('copyBudgetsFromPreviousMonth 沿用上月预算并跳过已存在项', () => {
    upsertBudget('2026-02', null, 50000);
    upsertBudget('2026-02', 'a1', 12000);
    const first = copyBudgetsFromPreviousMonth('2026-03');
    expect(first.copied).toBe(2);
    expect(first.skipped).toBe(0);
    expect(getBudget('2026-03', null)?.amountInCents).toBe(50000);
    expect(getBudget('2026-03', 'a1')?.amountInCents).toBe(12000);
    upsertBudget('2026-03', 'a1', 20000);
    const second = copyBudgetsFromPreviousMonth('2026-03');
    expect(second.copied).toBe(0);
    expect(second.skipped).toBe(2);
    expect(getBudget('2026-03', 'a1')?.amountInCents).toBe(20000);
  });

  it('copyBudgetsFromPreviousMonth 跳过已删除分类关联的预算', () => {
    upsertBudget('2026-02', null, 50000);
    upsertBudget('2026-02', 'missing-account', 12000);
    const result = copyBudgetsFromPreviousMonth('2026-03');
    expect(result.copied).toBe(1);
    expect(result.skipped).toBe(1);
    expect(getBudget('2026-03', 'missing-account')).toBeNull();
  });

  it('copyBudgetsFromPreviousMonth 拒绝非法月份', () => {
    expect(() => copyBudgetsFromPreviousMonth('2026-3')).toThrow();
  });

  it('dailyAllowance 当前月按剩余天数（含今天），历史月与未来月口径', () => {
    expect(dailyAllowance(30000, '2026-03', '2026-03-27')).toBe(6000);
    expect(dailyAllowance(30000, '2026-02', '2026-03-27')).toBe(0);
    expect(dailyAllowance(30000, '2026-04', '2026-03-27')).toBe(1000);
    expect(dailyAllowance(-100, '2026-03', '2026-03-27')).toBe(0);
  });

  it('F10 子分类支出计入父分类预算', () => {
    const parent: Account = { ...accounts[0], _id: 'p1', name: '餐饮' };
    const child: Account = { ...accounts[0], _id: 'c1', name: '早餐', parentId: 'p1' };
    const listAccounts = [parent, child];
    const records = [makeRecord('2026-03', 1000, 'p1'), makeRecord('2026-03', 5000, 'c1')];
    const budgets = [makeBudget('2026-03', 'p1', 10000)];
    const progress = computeProgress('2026-03', records, listAccounts, budgets);
    expect(progress[0].spentInCents).toBe(6000);
    expect(progress[0].remainInCents).toBe(4000);
  });
});
