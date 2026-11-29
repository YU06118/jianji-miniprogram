
import type { Account, BillRecord, Budget } from '../types';
import { monthOfDate } from '../utils/date';
import { loadBudgets, saveBudgets } from '../utils/storage';
import { createId } from '../utils/id';

export const WARNING_RATIO = 0.8;

export function upsertBudget(month: string, accountId: string | null, amountInCents: number): Budget {
  if (!/^\d{4}-\d{2}$/.test(month)) throw new Error('月份格式非法');
  if (!Number.isSafeInteger(amountInCents) || amountInCents < 0) {
    throw new Error('预算金额必须为非负整数分');
  }
  const all = loadBudgets();
  const idx = all.findIndex((b) => b.month === month && b.accountId === accountId);
  const now = new Date().toISOString();
  if (idx >= 0) {
    all[idx] = { ...all[idx], amountInCents, updatedAt: now };
    saveBudgets(all);
    return all[idx];
  }
  const budget: Budget = {
    _id: createId('bud'),
    month,
    accountId,
    amountInCents,
    createdAt: now,
    updatedAt: now,
  };
  saveBudgets([...all, budget]);
  return budget;
}

export function removeBudget(month: string, accountId: string | null): boolean {
  const all = loadBudgets();
  const next = all.filter((b) => !(b.month === month && b.accountId === accountId));
  if (next.length === all.length) return false;
  saveBudgets(next);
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
  budgets: Budget[],
): BudgetProgress[] {
  const monthBudgets = budgets.filter((b) => b.month === month);
  const spent = records.filter((r) => !r.isDeleted && r.type === 'expense' && monthOfDate(r.date) === month);
  const accountMap = new Map(accounts.filter((a) => !a.isDeleted).map((a) => [a._id, a]));
  const totalSpent = spent.reduce((sum, r) => sum + r.amountInCents, 0);

  return monthBudgets.map((b) => {
    const isTotal = b.accountId === null;
    const spentInCents = isTotal
      ? totalSpent
      : spent.filter((r) => r.accountId === b.accountId).reduce((sum, r) => sum + r.amountInCents, 0);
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
