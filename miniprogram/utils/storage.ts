import type { Account, BillRecord, Budget, RecurringRule, Setting } from '../types';
import { CURRENT_SCHEMA_VERSION, makeSchemaMeta, migratePayload } from './migration';
import type { MigrationPayload } from './migration';

export const STORAGE_KEYS = {
  records: 'jj:records',
  accounts: 'jj:accounts',
  budgets: 'jj:budgets',
  recurring: 'jj:recurring',
  settings: 'jj:settings',
  schema: 'jj:schemaVersion',
  syncCursor: 'jj:syncCursor',
} as const;

export interface StorageAdapter {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export const wxStorageAdapter: StorageAdapter = {
  getItem: (key) => {
    try {
      return (wx.getStorageSync(key) as string | null | undefined) ?? null;
    } catch {
      return null;
    }
  },
  setItem: (key, value) => {
    wx.setStorageSync(key, value);
  },
  removeItem: (key) => {
    wx.removeStorageSync(key);
  },
};

let adapter: StorageAdapter = wxStorageAdapter;

export function setStorageAdapter(next: StorageAdapter): void {
  adapter = next;
}

export function readRaw(key: string): string | null {
  return adapter.getItem(key);
}

export function writeRaw(key: string, value: string): void {
  adapter.setItem(key, value);
}

export function readJSON<T>(key: string, fallback: T): T {
  const raw = adapter.getItem(key);
  if (raw === null) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export function writeJSON<T>(key: string, value: T): void {
  adapter.setItem(key, JSON.stringify(value));
}

export function readAllRecords(): BillRecord[] {
  return readJSON<BillRecord[]>(STORAGE_KEYS.records, []);
}

export function loadRecords(): BillRecord[] {
  return readAllRecords().filter((r) => !r.isDeleted);
}

export function saveRecords(records: BillRecord[]): void {
  writeJSON(STORAGE_KEYS.records, records);
}

export function readAllAccounts(): Account[] {
  return readJSON<Account[]>(STORAGE_KEYS.accounts, []);
}

export function loadAccounts(): Account[] {
  return readAllAccounts()
    .filter((a) => !a.isDeleted)
    .sort((a, b) => a.sortOrder - b.sortOrder);
}

export function saveAccounts(accounts: Account[]): void {
  writeJSON(STORAGE_KEYS.accounts, accounts);
}

export function readAllBudgets(): Budget[] {
  return readJSON<Budget[]>(STORAGE_KEYS.budgets, []);
}

export function loadBudgets(): Budget[] {
  return readAllBudgets().filter((b) => !b.isDeleted);
}

export function saveBudgets(budgets: Budget[]): void {
  writeJSON(STORAGE_KEYS.budgets, budgets);
}

export function readAllRecurring(): RecurringRule[] {
  return readJSON<RecurringRule[]>(STORAGE_KEYS.recurring, []);
}

export function loadRecurring(): RecurringRule[] {
  return readAllRecurring().filter((r) => !r.isDeleted);
}

export function saveRecurring(rules: RecurringRule[]): void {
  writeJSON(STORAGE_KEYS.recurring, rules);
}

export function getSetting<T>(key: string, fallback: T): T {
  const all = readJSON<Setting[]>(STORAGE_KEYS.settings, []);
  const found = all.find((s) => s.key === key);
  return found ? (found.value as T) : fallback;
}

export function setSetting<T>(key: string, value: T): void {
  const all = readJSON<Setting[]>(STORAGE_KEYS.settings, []);
  const idx = all.findIndex((s) => s.key === key);
  const entry: Setting<T> = { _id: idx >= 0 ? all[idx]._id : key, key, value };
  if (idx >= 0) {
    all[idx] = entry;
  } else {
    all.push(entry);
  }
  writeJSON(STORAGE_KEYS.settings, all);
}

export function runMigrationsIfNeeded(): number {
  const meta = readJSON<{ schemaVersion: number }>(STORAGE_KEYS.schema, {
    schemaVersion: 0,
  });
  const payload: MigrationPayload = {
    schemaVersion: meta.schemaVersion,
    accounts: readJSON<Partial<Account>[]>(STORAGE_KEYS.accounts, []),
    records: readJSON<Partial<BillRecord>[]>(STORAGE_KEYS.records, []),
    budgets: readJSON<Partial<Budget>[]>(STORAGE_KEYS.budgets, []),
    recurring: readJSON<Partial<RecurringRule>[]>(STORAGE_KEYS.recurring, []),
  };
  const migrated = migratePayload(payload);
  if (meta.schemaVersion !== CURRENT_SCHEMA_VERSION) {
    writeJSON(STORAGE_KEYS.accounts, migrated.accounts ?? []);
    writeJSON(STORAGE_KEYS.records, migrated.records ?? []);
    writeJSON(STORAGE_KEYS.budgets, migrated.budgets ?? []);
    writeJSON(STORAGE_KEYS.recurring, migrated.recurring ?? []);
    writeJSON(STORAGE_KEYS.schema, makeSchemaMeta());
  }
  return CURRENT_SCHEMA_VERSION;
}
