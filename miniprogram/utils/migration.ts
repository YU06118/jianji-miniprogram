import type { Account, BillRecord, Budget, RecurringRule, SchemaMeta } from '../types';
import { normalizeTags } from './tags';
import { TOKEN_ACCENT } from './tokens';

export const CURRENT_SCHEMA_VERSION = 3;

export interface MigrationPayload {
  schemaVersion?: number;
  accounts?: Partial<Account>[];
  records?: Partial<BillRecord>[];
  budgets?: Partial<Budget>[];
  recurring?: Partial<RecurringRule>[];
  [key: string]: unknown;
}

function normalizeAccount(input: Partial<Account>): Account {
  const now = new Date().toISOString();
  return {
    ...input,
    _id: input._id ?? '',
    name: input.name ?? '未分类',
    type: input.type === 'income' ? 'income' : 'expense',
    icon: input.icon ?? 'circle',
    color: input.color ?? TOKEN_ACCENT,
    sortOrder: typeof input.sortOrder === 'number' ? input.sortOrder : 0,
    builtIn: input.builtIn === true,
    isDeleted: input.isDeleted === true,
    createdAt: input.createdAt ?? now,
    updatedAt: input.updatedAt ?? now,
  };
}

function normalizeRecord(input: Partial<BillRecord>): BillRecord {
  const now = Date.now();
  const updatedMs =
    typeof input.updatedAtMs === 'number'
      ? input.updatedAtMs
      : input.updatedAt
        ? Date.parse(input.updatedAt) || now
        : now;
  const createdMs =
    typeof input.createdAtMs === 'number'
      ? input.createdAtMs
      : input.createdAt
        ? Date.parse(input.createdAt) || now
        : now;
  return {
    ...input,
    _id: input._id ?? '',
    accountId: input.accountId ?? '',
    type: input.type === 'income' ? 'income' : 'expense',
    amountInCents: Number.isSafeInteger(input.amountInCents) ? (input.amountInCents as number) : 0,
    note: typeof input.note === 'string' ? input.note : '',
    date: typeof input.date === 'string' ? input.date : '',
    images: Array.isArray(input.images)
      ? input.images.filter((x): x is string => typeof x === 'string')
      : [],
    isDeleted: input.isDeleted === true,
    createdAt: input.createdAt ?? new Date(createdMs).toISOString(),
    updatedAt: input.updatedAt ?? new Date(updatedMs).toISOString(),
    createdAtMs: createdMs,
    updatedAtMs: updatedMs,
  };
}

function normalizeBudget(input: Partial<Budget>): Budget {
  const now = Date.now();
  const updatedMs =
    typeof input.updatedAtMs === 'number'
      ? input.updatedAtMs
      : input.updatedAt
        ? Date.parse(input.updatedAt) || now
        : now;
  const createdMs =
    typeof input.createdAtMs === 'number'
      ? input.createdAtMs
      : input.createdAt
        ? Date.parse(input.createdAt) || now
        : now;
  return {
    ...input,
    _id: input._id ?? '',
    month: typeof input.month === 'string' ? input.month : '',
    accountId: typeof input.accountId === 'string' ? input.accountId : null,
    amountInCents: Number.isSafeInteger(input.amountInCents) ? (input.amountInCents as number) : 0,
    isDeleted: input.isDeleted === true,
    createdAt: input.createdAt ?? new Date(createdMs).toISOString(),
    updatedAt: input.updatedAt ?? new Date(updatedMs).toISOString(),
    createdAtMs: createdMs,
    updatedAtMs: updatedMs,
  };
}

function normalizeTimestamps(input: {
  createdAt?: string;
  updatedAt?: string;
  createdAtMs?: number;
  updatedAtMs?: number;
}): {
  createdAt: string;
  updatedAt: string;
  createdAtMs: number;
  updatedAtMs: number;
} {
  const now = Date.now();
  const updatedMs =
    typeof input.updatedAtMs === 'number'
      ? input.updatedAtMs
      : input.updatedAt
        ? Date.parse(input.updatedAt) || now
        : now;
  const createdMs =
    typeof input.createdAtMs === 'number'
      ? input.createdAtMs
      : input.createdAt
        ? Date.parse(input.createdAt) || now
        : now;
  return {
    createdAt: input.createdAt ?? new Date(createdMs).toISOString(),
    updatedAt: input.updatedAt ?? new Date(updatedMs).toISOString(),
    createdAtMs: createdMs,
    updatedAtMs: updatedMs,
  };
}

function normalizeRecurringRule(input: Partial<RecurringRule>): RecurringRule {
  const stamps = normalizeTimestamps(input);
  const rawDay = Number(input.dayOfMonth);
  const day = Number.isFinite(rawDay) ? Math.min(31, Math.max(1, Math.round(rawDay))) : 1;
  return {
    ...input,
    _id: input._id ?? '',
    type: input.type === 'income' ? 'income' : 'expense',
    accountId: typeof input.accountId === 'string' ? input.accountId : '',
    amountInCents: Number.isSafeInteger(input.amountInCents) ? (input.amountInCents as number) : 0,
    note: typeof input.note === 'string' ? input.note : '',
    dayOfMonth: day,
    startMonth: typeof input.startMonth === 'string' ? input.startMonth : '',
    endMonth:
      typeof input.endMonth === 'string' && /^\d{4}-\d{2}$/.test(input.endMonth)
        ? input.endMonth
        : null,
    enabled: input.enabled !== false,
    isDeleted: input.isDeleted === true,
    ...stamps,
  };
}

export function normalizeRecurringRules(input: readonly Partial<RecurringRule>[]): RecurringRule[] {
  return input.map(normalizeRecurringRule);
}

export function normalizeBudgets(input: readonly Partial<Budget>[]): Budget[] {
  return input.map(normalizeBudget);
}

export function migratePayload(
  raw: MigrationPayload,
  target: number = CURRENT_SCHEMA_VERSION
): MigrationPayload {
  const current = typeof raw.schemaVersion === 'number' ? raw.schemaVersion : 0;
  if (current > target) {
    return { ...raw };
  }
  const migrated: MigrationPayload = { ...raw };
  if (current < 1) {
    migrated.accounts = (raw.accounts ?? []).map(normalizeAccount);
    migrated.records = (raw.records ?? []).map(normalizeRecord);
  }
  // v2：预算补墓碑标记与毫秒时间戳，供云同步比较，老数据默认未删除
  if (current < 2) {
    migrated.budgets = normalizeBudgets(raw.budgets ?? []);
  }
  if (current < 3) {
    migrated.accounts = (raw.accounts ?? []).map((a) => ({
      ...normalizeAccount(a),
      parentId: typeof a.parentId === 'string' && a.parentId.length > 0 ? a.parentId : null,
    }));
    migrated.records = (raw.records ?? []).map((r) => ({
      ...normalizeRecord(r),
      tags: normalizeTags(r.tags),
    }));
    migrated.recurring = normalizeRecurringRules(raw.recurring ?? []);
  }
  migrated.schemaVersion = target;
  return migrated;
}

export function makeSchemaMeta(version: number = CURRENT_SCHEMA_VERSION): SchemaMeta {
  return { schemaVersion: version, migratedAt: new Date().toISOString() };
}
