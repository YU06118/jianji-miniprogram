import type { Account, BillRecord, Budget, RecurringRule, Setting } from '../types';
import { CURRENT_SCHEMA_VERSION, makeSchemaMeta, migratePayload } from './migration';
import type { MigrationPayload } from './migration';
import { utf8ByteLength } from './utf8';

export const STORAGE_KEYS = {
  records: 'jj:records',
  accounts: 'jj:accounts',
  budgets: 'jj:budgets',
  recurring: 'jj:recurring',
  settings: 'jj:settings',
  schema: 'jj:schemaVersion',
  syncCursor: 'jj:syncCursor',
} as const;

export const MAX_RECORDS_BYTES = 10 * 1024 * 1024;
const RECORDS_CHUNK_BYTES = 768 * 1024;
const RECORDS_CHUNK_PREFIX = 'jj:records:chunk:';
const RECORDS_MAX_CHUNKS = 64;
const JOURNAL_FILE_NAME = 'jj-records-journal.json';

interface RecordsShardManifest {
  __jjRecordsSharded: true;
  gen: string;
  chunks: number;
}

export class RecordsStorageError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'RecordsStorageError';
  }
}

export interface StorageAdapter {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
  /** 将旧账本暂存到不占 10MB storage 配额的本地文件，用于先释放旧分片再写新分片 */
  getJournal?(): string | null;
  setJournal?(text: string): void;
  clearJournal?(): void;
  listKeys?(): string[];
}

function journalPath(): string | null {
  try {
    if (typeof wx === 'undefined') return null;
    const wxEnv = wx.env as { USER_DATA_PATH?: string } | undefined;
    if (!wxEnv || !wxEnv.USER_DATA_PATH) return null;
    if (!wx.getFileSystemManager) return null;
    return `${wxEnv.USER_DATA_PATH}/${JOURNAL_FILE_NAME}`;
  } catch {
    return null;
  }
}

export const wxStorageAdapter: StorageAdapter = {
  getItem: (key) => {
    try {
      const value = wx.getStorageSync(key) as unknown;
      return typeof value === 'string' && value.length > 0 ? value : null;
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
  getJournal: () => {
    const path = journalPath();
    if (!path) return null;
    try {
      const text = wx.getFileSystemManager().readFileSync(path, 'utf8');
      return typeof text === 'string' && text.length > 0 ? text : null;
    } catch {
      return null;
    }
  },
  setJournal: (text) => {
    const path = journalPath();
    if (!path) throw new RecordsStorageError('本地文件系统不可用');
    wx.getFileSystemManager().writeFileSync(path, text, 'utf8');
  },
  clearJournal: () => {
    const path = journalPath();
    if (!path) return;
    try {
      wx.getFileSystemManager().unlinkSync(path);
    } catch {
      return;
    }
  },
  listKeys: () => {
    try {
      return wx.getStorageInfoSync().keys;
    } catch {
      return [];
    }
  },
};

let adapter: StorageAdapter = wxStorageAdapter;

export function setStorageAdapter(next: StorageAdapter): void {
  adapter = next;
  journalProbeDone = false;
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

function recordsChunkKey(gen: string, index: number): string {
  return `${RECORDS_CHUNK_PREFIX}${gen}:${index}`;
}

function parseShardManifest(raw: string): RecordsShardManifest | null {
  if (!raw.includes('__jjRecordsSharded')) return null;
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return null;
    const value = parsed as Partial<RecordsShardManifest>;
    if (value.__jjRecordsSharded !== true) return null;
    if (typeof value.gen !== 'string' || value.gen.length === 0) return null;
    if (typeof value.chunks !== 'number' || !Number.isInteger(value.chunks)) return null;
    if (value.chunks <= 0 || value.chunks > RECORDS_MAX_CHUNKS) return null;
    return value as RecordsShardManifest;
  } catch {
    return null;
  }
}

function removeRawSafe(key: string): void {
  try {
    adapter.removeItem(key);
  } catch {
    return;
  }
}

function removeShardChunks(manifest: RecordsShardManifest): void {
  for (let i = 0; i < manifest.chunks; i += 1) {
    removeRawSafe(recordsChunkKey(manifest.gen, i));
  }
}

function cleanupOrphanChunks(active: RecordsShardManifest | null): void {
  let keys: string[] | undefined;
  try {
    keys = adapter.listKeys?.();
  } catch {
    return;
  }
  if (!keys) return;
  const activeKeys = new Set<string>();
  if (active) {
    for (let i = 0; i < active.chunks; i += 1) {
      activeKeys.add(recordsChunkKey(active.gen, i));
    }
  }
  for (const key of keys) {
    if (key.startsWith(RECORDS_CHUNK_PREFIX) && !activeKeys.has(key)) {
      removeRawSafe(key);
    }
  }
}

function splitUtf8Chunks(text: string, maxBytes: number): string[] {
  const chunks: string[] = [];
  let start = 0;
  let bytes = 0;
  let index = 0;
  while (index < text.length) {
    const code = text.charCodeAt(index);
    let width = 1;
    let size = code < 0x80 ? 1 : code < 0x800 ? 2 : 3;
    if (code >= 0xd800 && code <= 0xdbff && index + 1 < text.length) {
      const next = text.charCodeAt(index + 1);
      if (next >= 0xdc00 && next <= 0xdfff) {
        width = 2;
        size = 4;
      }
    }
    if (bytes + size > maxBytes && index > start) {
      chunks.push(text.slice(start, index));
      start = index;
      bytes = 0;
    }
    bytes += size;
    index += width;
  }
  if (start < text.length) chunks.push(text.slice(start));
  return chunks;
}

interface ParsedLedger {
  kind: 'empty' | 'array' | 'sharded';
  records: BillRecord[];
  raw: string | null;
  text: string;
  manifest?: RecordsShardManifest;
  chunkTexts?: string[];
}

function readLedgerStrict(): ParsedLedger {
  const raw = adapter.getItem(STORAGE_KEYS.records);
  if (raw === null) {
    return { kind: 'empty', records: [], raw: null, text: '[]' };
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new RecordsStorageError('本地账本数据损坏（无法解析）');
  }
  if (Array.isArray(parsed)) {
    return {
      kind: 'array',
      records: parsed as BillRecord[],
      raw,
      text: raw,
    };
  }
  const manifest = parseShardManifest(raw);
  if (!manifest) throw new RecordsStorageError('本地账本数据损坏（清单无效）');
  const parts: string[] = [];
  for (let i = 0; i < manifest.chunks; i += 1) {
    const chunk = adapter.getItem(recordsChunkKey(manifest.gen, i));
    if (chunk === null) {
      throw new RecordsStorageError('本地账本数据损坏（分片缺失）');
    }
    parts.push(chunk);
  }
  const text = parts.join('');
  let records: unknown;
  try {
    records = JSON.parse(text);
  } catch {
    throw new RecordsStorageError('本地账本数据损坏（分片无法解析）');
  }
  if (!Array.isArray(records)) {
    throw new RecordsStorageError('本地账本数据损坏（格式无效）');
  }
  return {
    kind: 'sharded',
    records: records as BillRecord[],
    raw,
    text,
    manifest,
    chunkTexts: parts,
  };
}

function writeFreshLedger(records: BillRecord[]): void {
  const text = JSON.stringify(records);
  if (utf8ByteLength(text) < RECORDS_CHUNK_BYTES) {
    adapter.setItem(STORAGE_KEYS.records, text);
    cleanupOrphanChunks(null);
    return;
  }
  const chunks = splitUtf8Chunks(text, RECORDS_CHUNK_BYTES);
  const gen = newGeneration();
  const written: string[] = [];
  try {
    for (let i = 0; i < chunks.length; i += 1) {
      const key = recordsChunkKey(gen, i);
      adapter.setItem(key, chunks[i] ?? '');
      written.push(key);
    }
    const manifest: RecordsShardManifest = {
      __jjRecordsSharded: true,
      gen,
      chunks: chunks.length,
    };
    adapter.setItem(STORAGE_KEYS.records, JSON.stringify(manifest));
  } catch (error) {
    for (const key of written) removeRawSafe(key);
    throw error;
  }
  cleanupOrphanChunks({ __jjRecordsSharded: true, gen, chunks: chunks.length });
}

let journalProbeDone = false;

function readJournalSafe(): string | null {
  try {
    return adapter.getJournal?.() ?? null;
  } catch {
    return null;
  }
}

function parseJournalRecords(journal: string): BillRecord[] | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(journal);
  } catch {
    return null;
  }
  return Array.isArray(parsed) ? (parsed as BillRecord[]) : null;
}

function recoverFromJournalText(journal: string): BillRecord[] | null {
  const records = parseJournalRecords(journal);
  if (records === null) return null;
  try {
    // 恢复前先清掉残留账本与分片，避免旧清单指向不存在的新分片，也回收孤儿分片腾出配额
    const stale = adapter.getItem(STORAGE_KEYS.records);
    if (stale !== null) {
      const staleManifest = parseShardManifest(stale);
      if (staleManifest) removeShardChunks(staleManifest);
    }
    removeRawSafe(STORAGE_KEYS.records);
    cleanupOrphanChunks(null);
    writeFreshLedger(records);
    adapter.clearJournal?.();
    journalProbeDone = true;
    return records;
  } catch {
    return null;
  }
}

function tryRecoverFromJournal(): BillRecord[] | null {
  const journal = readJournalSafe();
  if (journal === null) return null;
  if (parseJournalRecords(journal) === null) {
    try {
      adapter.clearJournal?.();
    } catch {
      // 无效日志清理失败不影响后续读取
    }
    return null;
  }
  return recoverFromJournalText(journal);
}

export function readAllRecords(): BillRecord[] {
  try {
    const state = readLedgerStrict();
    if (!journalProbeDone) {
      const journal = readJournalSafe();
      if (journal !== null) {
        // 崩溃可能发生在清理清单之后、提交新清单之前：此时按空账本读到 null，需要先用日志恢复
        if (state.kind === 'empty') {
          const recovered = recoverFromJournalText(journal);
          if (recovered) return recovered;
          // 日志本身有效但写回失败（如配额不足）时必须保留唯一副本并允许下次重试
          if (parseJournalRecords(journal) !== null) return state.records;
        }
        try {
          adapter.clearJournal?.();
        } catch {
          // 清理陈旧日志失败不影响读取
        }
      }
      journalProbeDone = true;
    }
    return state.records;
  } catch {
    const recovered = tryRecoverFromJournal();
    if (recovered) return recovered;
    return [];
  }
}

export function loadRecords(): BillRecord[] {
  return readAllRecords().filter((r) => !r.isDeleted);
}

function newGeneration(): string {
  return `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
}

function writeLedgerWithJournal(old: ParsedLedger, text: string): void {
  const small = utf8ByteLength(text) < RECORDS_CHUNK_BYTES;
  const chunks = small ? [] : splitUtf8Chunks(text, RECORDS_CHUNK_BYTES);
  const gen = newGeneration();
  let journaled = false;
  if (adapter.setJournal) {
    try {
      adapter.setJournal(old.text);
      journaled = true;
    } catch {
      journaled = false;
    }
  }
  if (!journaled) {
    writeLedgerWithoutJournal(old, text, small, chunks, gen);
    return;
  }

  // 旧账本已完整落到本地文件，先释放 storage 旧分片，峰值不再需要 2 倍账本空间
  if (old.manifest) removeShardChunks(old.manifest);
  if (old.kind === 'array') removeRawSafe(STORAGE_KEYS.records);

  const written: string[] = [];
  try {
    if (small) {
      adapter.setItem(STORAGE_KEYS.records, text);
    } else {
      for (let i = 0; i < chunks.length; i += 1) {
        const key = recordsChunkKey(gen, i);
        adapter.setItem(key, chunks[i] ?? '');
        written.push(key);
      }
      const manifest: RecordsShardManifest = {
        __jjRecordsSharded: true,
        gen,
        chunks: chunks.length,
      };
      adapter.setItem(STORAGE_KEYS.records, JSON.stringify(manifest));
    }
  } catch (error) {
    for (const key of written) removeRawSafe(key);
    if (small) removeRawSafe(STORAGE_KEYS.records);
    const restored = restoreOldLedger(old);
    if (restored) {
      try {
        adapter.clearJournal?.();
      } catch {
        // 下次启动仍可按日志恢复
      }
    }
    throw error;
  }
  try {
    adapter.clearJournal?.();
  } catch {
    // 日志清理失败不影响本次已提交账本
  }
  journalProbeDone = true;
  if (small) {
    cleanupOrphanChunks(null);
  } else {
    cleanupOrphanChunks({ __jjRecordsSharded: true, gen, chunks: chunks.length });
  }
}

function restoreOldLedger(old: ParsedLedger): boolean {
  try {
    if (old.kind === 'array' && old.raw !== null) {
      adapter.setItem(STORAGE_KEYS.records, old.raw);
      return true;
    }
    if (old.kind === 'sharded' && old.manifest && old.raw !== null && old.chunkTexts) {
      for (let i = 0; i < old.manifest.chunks; i += 1) {
        adapter.setItem(recordsChunkKey(old.manifest.gen, i), old.chunkTexts[i] ?? '');
      }
      adapter.setItem(STORAGE_KEYS.records, old.raw);
      return true;
    }
    if (old.kind === 'empty') {
      removeRawSafe(STORAGE_KEYS.records);
      return true;
    }
  } catch {
    return false;
  }
  return false;
}

function writeLedgerWithoutJournal(
  old: ParsedLedger,
  text: string,
  small: boolean,
  chunks: string[],
  gen: string
): void {
  const written: string[] = [];
  try {
    if (small) {
      adapter.setItem(STORAGE_KEYS.records, text);
    } else {
      for (let i = 0; i < chunks.length; i += 1) {
        const key = recordsChunkKey(gen, i);
        adapter.setItem(key, chunks[i] ?? '');
        written.push(key);
      }
      const manifest: RecordsShardManifest = {
        __jjRecordsSharded: true,
        gen,
        chunks: chunks.length,
      };
      adapter.setItem(STORAGE_KEYS.records, JSON.stringify(manifest));
    }
  } catch (error) {
    for (const key of written) removeRawSafe(key);
    throw error;
  }
  if (old.manifest) removeShardChunks(old.manifest);
  if (small) {
    cleanupOrphanChunks(null);
  } else {
    cleanupOrphanChunks({ __jjRecordsSharded: true, gen, chunks: chunks.length });
  }
}

export function saveRecords(records: BillRecord[]): void {
  const text = JSON.stringify(records);
  const bytes = utf8ByteLength(text);
  if (bytes >= MAX_RECORDS_BYTES) {
    throw new RecordsStorageError('账本超过 10MB 上限');
  }

  // 写入前先确认旧账本可读，避免旧数据损坏时被新写入覆盖并删掉分片
  let old = readLedgerStrict();

  // 空账本 + 有效日志说明上次在提交新清单前中断：先恢复，恢复失败则拒绝覆盖唯一副本
  if (old.kind === 'empty') {
    const journal = readJournalSafe();
    if (journal !== null) {
      if (parseJournalRecords(journal) !== null) {
        const recovered = recoverFromJournalText(journal);
        if (!recovered) throw new RecordsStorageError('旧账本恢复失败，请先清理存储空间');
        old = readLedgerStrict();
      } else {
        try {
          adapter.clearJournal?.();
        } catch {
          // 无效日志清理失败不影响写入
        }
      }
    }
  }

  if (bytes < RECORDS_CHUNK_BYTES && old.kind !== 'sharded') {
    adapter.setItem(STORAGE_KEYS.records, text);
    try {
      adapter.clearJournal?.();
    } catch {
      // 清理失败不影响本次提交
    }
    journalProbeDone = true;
    cleanupOrphanChunks(null);
    return;
  }

  writeLedgerWithJournal(old, text);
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
    records: readAllRecords(),
    budgets: readJSON<Partial<Budget>[]>(STORAGE_KEYS.budgets, []),
    recurring: readJSON<Partial<RecurringRule>[]>(STORAGE_KEYS.recurring, []),
  };
  const migrated = migratePayload(payload);
  if (meta.schemaVersion !== CURRENT_SCHEMA_VERSION) {
    writeJSON(STORAGE_KEYS.accounts, migrated.accounts ?? []);
    saveRecords((migrated.records ?? []) as BillRecord[]);
    writeJSON(STORAGE_KEYS.budgets, migrated.budgets ?? []);
    writeJSON(STORAGE_KEYS.recurring, migrated.recurring ?? []);
    writeJSON(STORAGE_KEYS.schema, makeSchemaMeta());
  }
  return CURRENT_SCHEMA_VERSION;
}
