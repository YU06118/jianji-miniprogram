
export type RecordType = 'income' | 'expense';

export interface Account {
  _id: string;
  name: string;
  type: RecordType;
  icon: string;
  /** 自定义图片图标（dataURL）。有值时优先于 icon 显示；为空则用 emoji/符号 */
  iconImage?: string;
  color: string;
  sortOrder: number;
  builtIn: boolean;
  isDeleted: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface BillRecord {
  _id: string;
  accountId: string;
  type: RecordType;
  amountInCents: number;
  note: string;
  date: string;
  images: string[];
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
  createdAt: string;
  updatedAt: string;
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
