import type { Account, BillRecord, Budget, SchemaMeta } from '../types';
import { TOKEN_ACCENT } from './tokens';

export const CURRENT_SCHEMA_VERSION = 2;

export interface MigrationPayload {
  schemaVersion?: number;
  accounts?: Partial<Account>[];
  records?: Partial<BillRecord>[];
  budgets?: Partial<Budget>[];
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
  migrated.schemaVersion = target;
  return migrated;
}

export function makeSchemaMeta(version: number = CURRENT_SCHEMA_VERSION): SchemaMeta {
  return { schemaVersion: version, migratedAt: new Date().toISOString() };
}
