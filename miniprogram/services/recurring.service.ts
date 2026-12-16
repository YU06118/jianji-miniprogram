import type { BillRecord, RecurringRule, RecordType } from '../types';
import { daysInMonth, isValidDate, nowISOWithMs, shiftMonth, todayISO8 } from '../utils/date';
import { createId } from '../utils/id';
import {
  loadAccounts,
  loadRecurring,
  readAllRecords,
  readAllRecurring,
  saveRecords,
  saveRecurring,
} from '../utils/storage';

export interface RecurringInput {
  type: RecordType;
  accountId: string;
  amountInCents: number;
  note: string;
  dayOfMonth: number;
  startMonth?: string;
  endMonth?: string | null;
  enabled?: boolean;
}

function isValidMonth(month: string): boolean {
  return /^\d{4}-\d{2}$/.test(month);
}

function validateRule(input: {
  type: RecordType;
  amountInCents: number;
  dayOfMonth: number;
  startMonth: string;
  endMonth: string | null;
}): void {
  if (input.type !== 'income' && input.type !== 'expense') {
    throw new Error('类型非法');
  }
  if (!Number.isSafeInteger(input.amountInCents) || input.amountInCents < 0) {
    throw new Error('金额必须为非负整数分');
  }
  if (!Number.isInteger(input.dayOfMonth) || input.dayOfMonth < 1 || input.dayOfMonth > 31) {
    throw new Error('每月记账日必须在 1 到 31 之间');
  }
  if (!isValidMonth(input.startMonth)) throw new Error('开始月份格式非法');
  if (input.endMonth !== null) {
    if (!isValidMonth(input.endMonth)) throw new Error('结束月份格式非法');
    if (input.endMonth < input.startMonth) throw new Error('结束月份不能早于开始月份');
  }
}

export function createRecurring(input: RecurringInput): RecurringRule {
  const startMonth = input.startMonth ?? todayISO8().slice(0, 7);
  const endMonth = input.endMonth ?? null;
  validateRule({
    type: input.type,
    amountInCents: input.amountInCents,
    dayOfMonth: input.dayOfMonth,
    startMonth,
    endMonth,
  });
  const nowMs = Date.now();
  const now = new Date(nowMs).toISOString();
  const rule: RecurringRule = {
    _id: createId('rc'),
    type: input.type,
    accountId: input.accountId,
    amountInCents: input.amountInCents,
    note: input.note.trim(),
    dayOfMonth: input.dayOfMonth,
    startMonth,
    endMonth,
    enabled: input.enabled !== false,
    isDeleted: false,
    createdAt: now,
    updatedAt: now,
    createdAtMs: nowMs,
    updatedAtMs: nowMs,
  };
  saveRecurring([...readAllRecurring(), rule]);
  return rule;
}

export function updateRecurring(id: string, patch: Partial<RecurringInput>): RecurringRule | null {
  const all = readAllRecurring();
  const idx = all.findIndex((r) => r._id === id);
  if (idx < 0 || all[idx].isDeleted) return null;
  const current = all[idx];
  const next = {
    ...current,
    ...patch,
    note: patch.note !== undefined ? patch.note.trim() : current.note,
    startMonth: patch.startMonth ?? current.startMonth,
    endMonth: patch.endMonth !== undefined ? patch.endMonth : current.endMonth,
    enabled: patch.enabled !== undefined ? patch.enabled : current.enabled,
  };
  validateRule({
    type: next.type,
    amountInCents: next.amountInCents,
    dayOfMonth: next.dayOfMonth,
    startMonth: next.startMonth,
    endMonth: next.endMonth,
  });
  const nowMs = Date.now();
  const updated: RecurringRule = {
    ...next,
    updatedAt: new Date(nowMs).toISOString(),
    updatedAtMs: nowMs,
  };
  all[idx] = updated;
  saveRecurring(all);
  return updated;
}

export function deleteRecurring(id: string): boolean {
  const all = readAllRecurring();
  const idx = all.findIndex((r) => r._id === id);
  if (idx < 0 || all[idx].isDeleted) return false;
  const nowMs = Date.now();
  all[idx] = {
    ...all[idx],
    isDeleted: true,
    updatedAt: new Date(nowMs).toISOString(),
    updatedAtMs: nowMs,
  };
  saveRecurring(all);
  return true;
}

export function getRecurring(id: string): RecurringRule | null {
  return loadRecurring().find((r) => r._id === id) ?? null;
}

export function listRecurring(): RecurringRule[] {
  return loadRecurring().sort((a, b) => b.createdAtMs - a.createdAtMs);
}

export function buildRecurringRecordId(ruleId: string, month: string): string {
  return `rec-rc-${ruleId}-${month}`;
}

export function materializeDueRecurring(todayISO: string = todayISO8()): BillRecord[] {
  if (!isValidDate(todayISO)) return [];
  const todayMonth = todayISO.slice(0, 7);
  const activeAccounts = new Set(loadAccounts().map((a) => a._id));
  const allRecords = readAllRecords();
  const existingIds = new Set(allRecords.map((r) => r._id));
  const created: BillRecord[] = [];
  const rules = loadRecurring();
  rules.forEach((rule) => {
    if (!rule.enabled || !activeAccounts.has(rule.accountId)) return;
    if (!isValidMonth(rule.startMonth) || rule.startMonth > todayMonth) return;
    if (rule.endMonth !== null && rule.endMonth < rule.startMonth) return;
    let month = rule.startMonth;
    while (month <= todayMonth) {
      if (rule.endMonth !== null && month > rule.endMonth) break;
      const recordId = buildRecurringRecordId(rule._id, month);
      if (existingIds.has(recordId)) {
        month = shiftMonth(month, 1);
        continue;
      }
      const [year, monthNumber] = month.split('-').map(Number);
      const day = Math.min(rule.dayOfMonth, daysInMonth(year, monthNumber));
      const date = `${month}-${String(day).padStart(2, '0')}`;
      if (date > todayISO) break;
      const now = nowISOWithMs();
      const record: BillRecord = {
        _id: recordId,
        accountId: rule.accountId,
        type: rule.type,
        amountInCents: rule.amountInCents,
        note: rule.note,
        date,
        images: [],
        isDeleted: false,
        createdAt: now.iso,
        updatedAt: now.iso,
        createdAtMs: now.ms,
        updatedAtMs: now.ms,
      };
      existingIds.add(recordId);
      created.push(record);
      month = shiftMonth(month, 1);
    }
  });
  if (created.length > 0) {
    saveRecords([...created, ...allRecords]);
  }
  return created;
}
