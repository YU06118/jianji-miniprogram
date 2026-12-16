export type RecordType = 'income' | 'expense';

export interface Account {
  _id: string;
  name: string;
  type: RecordType;
  icon: string;
  color: string;
  sortOrder: number;
  builtIn: boolean;
  isDeleted: boolean;
  createdAt: string;
  updatedAt: string;
  parentId?: string | null;
}

export interface BillRecord {
  _id: string;
  accountId: string;
  type: RecordType;
  amountInCents: number;
  note: string;
  date: string;
  images: string[];
  tags?: string[];
  isDeleted: boolean;
  createdAt: string;
  updatedAt: string;
  createdAtMs: number;
  updatedAtMs: number;
}

export interface Budget {
  _id: string;
  month: string;
  accountId: string | null;
  amountInCents: number;
  isDeleted: boolean;
  createdAt: string;
  updatedAt: string;
  createdAtMs: number;
  updatedAtMs: number;
}

export interface RecurringRule {
  _id: string;
  type: RecordType;
  accountId: string;
  amountInCents: number;
  note: string;
  dayOfMonth: number;
  startMonth: string;
  endMonth: string | null;
  enabled: boolean;
  isDeleted: boolean;
  createdAt: string;
  updatedAt: string;
  createdAtMs: number;
  updatedAtMs: number;
}

export interface Setting<T = unknown> {
  _id: string;
  key: string;
  value: T;
}

export interface SchemaMeta {
  schemaVersion: number;
  migratedAt: string;
}

export interface MonthSummary {
  month: string;
  incomeInCents: number;
  expenseInCents: number;
  balanceInCents: number;
}

export interface CategoryRatio {
  accountId: string;
  name: string;
  color: string;
  amountInCents: number;
  ratio: number;
}

export interface CloudResult<T = unknown> {
  code: number;
  message: string;
  data: T | null;
}

export interface SyncPullInput {
  cursor: number;
  limit: number;
}

export interface SyncPullOutput {
  records: BillRecord[];
  nextCursor: number;
  hasMore: boolean;
}

export interface SyncPushInput {
  records: BillRecord[];
}

export interface SyncPushOutput {
  accepted: number;
  rejected: string[];
}

export interface ImportCheckResult {
  valid: boolean;
  errors: string[];
  recordCount: number;
}

export interface CompatInfo {
  platform: string;
  sdkVersion: string;
  glassSupported: boolean;
  rootClass: string;
}
