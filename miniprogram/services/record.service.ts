import type { BillRecord, RecordType } from '../types';
import { isValidDate, monthOfDate, nowISOWithMs } from '../utils/date';
import { createId } from '../utils/id';
import { loadRecords, readAllRecords, saveRecords } from '../utils/storage';
import { normalizeTags } from '../utils/tags';

export const PAGE_SIZE = 20;

export interface CreateRecordInput {
  accountId: string;
  type: RecordType;
  amountInCents: number;
  note: string;
  date: string;
  images: string[];
  tags?: string[];
}

export function createRecord(input: CreateRecordInput): BillRecord {
  if (!Number.isSafeInteger(input.amountInCents) || input.amountInCents < 0) {
    throw new Error('金额必须为非负整数分');
  }
  if (!isValidDate(input.date)) {
    throw new Error('日期非法');
  }
  const now = nowISOWithMs();
  const record: BillRecord = {
    _id: createId('rec'),
    accountId: input.accountId,
    type: input.type,
    amountInCents: input.amountInCents,
    note: input.note,
    date: input.date,
    images: input.images,
    tags: normalizeTags(input.tags),
    isDeleted: false,
    createdAt: now.iso,
    updatedAt: now.iso,
    createdAtMs: now.ms,
    updatedAtMs: now.ms,
  };
  const all = readAllRecords();
  saveRecords([record, ...all]);
  return record;
}

export function updateRecord(id: string, patch: Partial<CreateRecordInput>): BillRecord | null {
  const all = readAllRecords();
  const idx = all.findIndex((r) => r._id === id);
  if (idx < 0 || all[idx].isDeleted) return null;
  if (patch.date !== undefined && !isValidDate(patch.date)) {
    throw new Error('日期非法');
  }
  if (
    patch.amountInCents !== undefined &&
    (!Number.isSafeInteger(patch.amountInCents) || patch.amountInCents < 0)
  ) {
    throw new Error('金额必须为非负整数分');
  }
  const now = nowISOWithMs();
  const patchCopy: Partial<CreateRecordInput> = { ...patch };
  if (patchCopy.tags !== undefined) {
    patchCopy.tags = normalizeTags(patchCopy.tags);
  }
  const updated: BillRecord = {
    ...all[idx],
    ...patchCopy,
    updatedAt: now.iso,
    updatedAtMs: now.ms,
  };
  all[idx] = updated;
  saveRecords(all);
  return updated;
}

export function deleteRecord(id: string): boolean {
  const all = readAllRecords();
  const idx = all.findIndex((r) => r._id === id);
  if (idx < 0 || all[idx].isDeleted) return false;
  const now = nowISOWithMs();
  all[idx] = { ...all[idx], isDeleted: true, updatedAt: now.iso, updatedAtMs: now.ms };
  saveRecords(all);
  return true;
}

export function getRecord(id: string): BillRecord | null {
  return loadRecords().find((r) => r._id === id) ?? null;
}

export function listDeletedRecords(limit: number = 100): BillRecord[] {
  return readAllRecords()
    .filter((r) => r.isDeleted)
    .sort((a, b) => b.updatedAtMs - a.updatedAtMs)
    .slice(0, Math.max(0, limit));
}

export function restoreRecord(id: string): BillRecord | null {
  const all = readAllRecords();
  const idx = all.findIndex((r) => r._id === id);
  if (idx < 0 || !all[idx].isDeleted) return null;
  const now = nowISOWithMs();
  const restored: BillRecord = {
    ...all[idx],
    isDeleted: false,
    updatedAt: now.iso,
    updatedAtMs: now.ms,
  };
  all[idx] = restored;
  saveRecords(all);
  return restored;
}

export interface DayGroup {
  date: string;
  records: BillRecord[];
  expenseInCents: number;
  incomeInCents: number;
  /** 支出小计，与 expenseInCents 同值（保留旧字段名，避免既有调用点改动） */
  totalInCents: number;
}

export type RecordSort = 'date_desc' | 'amount_desc' | 'amount_asc';

export interface QueryOptions {
  month?: string;
  keyword?: string;
  accountId?: string;
  type?: RecordType;
  startDate?: string;
  endDate?: string;
  minCents?: number;
  maxCents?: number;
  sortBy?: RecordSort;
  tag?: string;
  keywordAccountIds?: string[];
  page?: number;
  pageSize?: number;
}

export function filterRecords(options: QueryOptions = {}): BillRecord[] {
  let list = loadRecords();
  if (options.month) list = list.filter((r) => monthOfDate(r.date) === options.month);
  if (options.type) list = list.filter((r) => r.type === options.type);
  if (options.accountId) list = list.filter((r) => r.accountId === options.accountId);
  if (options.startDate) list = list.filter((r) => r.date >= (options.startDate as string));
  if (options.endDate) list = list.filter((r) => r.date <= (options.endDate as string));
  if (typeof options.minCents === 'number' && Number.isFinite(options.minCents)) {
    const minCents = options.minCents;
    list = list.filter((r) => r.amountInCents >= minCents);
  }
  if (typeof options.maxCents === 'number' && Number.isFinite(options.maxCents)) {
    const maxCents = options.maxCents;
    list = list.filter((r) => r.amountInCents <= maxCents);
  }
  if (options.keyword && options.keyword.trim().length > 0) {
    const kw = options.keyword.trim().toLowerCase();
    const accountIds = new Set(options.keywordAccountIds ?? []);
    list = list.filter(
      (r) =>
        r.note.toLowerCase().includes(kw) ||
        accountIds.has(r.accountId) ||
        (r.tags ?? []).some((tag) => tag.toLowerCase().includes(kw))
    );
  }
  if (options.tag) {
    const tag = normalizeTags([options.tag])[0];
    if (tag) list = list.filter((r) => (r.tags ?? []).includes(tag));
  }
  const sortBy = options.sortBy ?? 'date_desc';
  list.sort((a, b) => {
    if (sortBy === 'amount_desc' || sortBy === 'amount_asc') {
      if (a.amountInCents !== b.amountInCents) {
        return sortBy === 'amount_desc'
          ? b.amountInCents - a.amountInCents
          : a.amountInCents - b.amountInCents;
      }
    }
    if (a.date !== b.date) return a.date > b.date ? -1 : 1;
    return b.createdAtMs - a.createdAtMs;
  });
  return list;
}

export function queryRecords(options: QueryOptions = {}): BillRecord[] {
  const list = filterRecords(options);
  const page = options.page ?? 0;
  const size = options.pageSize ?? PAGE_SIZE;
  return list.slice(page * size, (page + 1) * size);
}

export function groupByDay(records: BillRecord[]): DayGroup[] {
  const map = new Map<string, BillRecord[]>();
  records.forEach((r) => {
    const bucket = map.get(r.date) ?? [];
    bucket.push(r);
    map.set(r.date, bucket);
  });
  return Array.from(map.entries())
    .sort(([a], [b]) => (a > b ? -1 : 1))
    .map(([date, list]) => {
      const expenseInCents = list
        .filter((r) => r.type === 'expense')
        .reduce((sum, r) => sum + r.amountInCents, 0);
      const incomeInCents = list
        .filter((r) => r.type === 'income')
        .reduce((sum, r) => sum + r.amountInCents, 0);
      return { date, records: list, expenseInCents, incomeInCents, totalInCents: expenseInCents };
    });
}
