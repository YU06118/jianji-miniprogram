import type { Account, BillRecord, Budget } from '../types';
import { monthOfDate } from '../utils/date';
import { loadBudgets, readAllBudgets, saveBudgets } from '../utils/storage';
import { createId } from '../utils/id';

export const WARNING_RATIO = 0.8;

function findSameSpot(budgets: Budget[], month: string, accountId: string | null): number {
  return budgets.findIndex((b) => b.month === month && b.accountId === accountId);
}

export function upsertBudget(
  month: string,
  accountId: string | null,
  amountInCents: number
): Budget {
  if (!/^\d{4}-\d{2}$/.test(month)) throw new Error('月份格式非法');
  if (!Number.isSafeInteger(amountInCents) || amountInCents < 0) {
    throw new Error('预算金额必须为非负整数分');
  }
  const all = readAllBudgets();
  const idx = findSameSpot(all, month, accountId);
  const nowMs = Date.now();
  const now = new Date(nowMs).toISOString();
  if (idx >= 0) {
    // 同月同分类的墓碑原地复活，不新增第二条文档
    all[idx] = { ...all[idx], amountInCents, isDeleted: false, updatedAt: now, updatedAtMs: nowMs };
    saveBudgets(all);
    return all[idx];
  }
  const budget: Budget = {
    _id: createId('bud'),
    month,
    accountId,
    amountInCents,
    isDeleted: false,
    createdAt: now,
    updatedAt: now,
    createdAtMs: nowMs,
    updatedAtMs: nowMs,
  };
  saveBudgets([...all, budget]);
  return budget;
}

export function removeBudget(month: string, accountId: string | null): boolean {
  const all = readAllBudgets();
  const idx = findSameSpot(all, month, accountId);
  if (idx < 0 || all[idx].isDeleted) return false;
  // 打墓碑：云同步需要看到「删除」这条变更，否则远端会把它合并回来
  const nowMs = Date.now();
  all[idx] = {
    ...all[idx],
    isDeleted: true,
    updatedAt: new Date(nowMs).toISOString(),
    updatedAtMs: nowMs,
  };
  saveBudgets(all);
  return true;
}

export function budgetsOfMonth(month: string): Budget[] {
  return loadBudgets().filter((b) => b.month === month);
}

export function getBudget(month: string, accountId: string | null): Budget | null {
  return loadBudgets().find((b) => b.month === month && b.accountId === accountId) ?? null;
}

export interface BudgetProgress {
  accountId: string | null;
  name: string;
  color: string;
  budgetInCents: number;
  spentInCents: number;
  remainInCents: number;
  ratio: number;
  warning: boolean;
  over: boolean;
}

export function computeProgress(
  month: string,
  records: BillRecord[],
  accounts: Account[],
  budgets: Budget[]
): BudgetProgress[] {
  const monthBudgets = budgets.filter((b) => b.month === month && !b.isDeleted);
  const spent = records.filter(
    (r) => !r.isDeleted && r.type === 'expense' && monthOfDate(r.date) === month
  );
  const accountMap = new Map(accounts.filter((a) => !a.isDeleted).map((a) => [a._id, a]));
  const totalSpent = spent.reduce((sum, r) => sum + r.amountInCents, 0);

  return monthBudgets.map((b) => {
    const isTotal = b.accountId === null;
    const spentInCents = isTotal
      ? totalSpent
      : spent
          .filter((r) => r.accountId === b.accountId)
          .reduce((sum, r) => sum + r.amountInCents, 0);
    const ratio = b.amountInCents > 0 ? spentInCents / b.amountInCents : 0;
    const acc = b.accountId ? accountMap.get(b.accountId) : undefined;
    return {
      accountId: b.accountId,
      name: isTotal ? '本月总预算' : (acc?.name ?? '已删除分类'),
      color: isTotal ? '' : (acc?.color ?? ''),
      budgetInCents: b.amountInCents,
      spentInCents,
      remainInCents: b.amountInCents - spentInCents,
      ratio,
      warning: ratio >= WARNING_RATIO && ratio < 1,
      over: ratio >= 1,
    };
  });
}
