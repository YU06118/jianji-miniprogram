import { setStorageAdapter, STORAGE_KEYS } from '../../utils/storage';
import type { StorageAdapter } from '../../utils/storage';
import { buildExportFromStorage, applyImport, classifyShareError } from '../data-io.service';
import { validateImport } from '../import.service';
import { CURRENT_SCHEMA_VERSION } from '../../utils/migration';
import type { BillRecord, Budget, RecurringRule } from '../../types';

function memoryAdapter(): StorageAdapter {
  const data = new Map<string, string>();
  return {
    getItem: (k) => data.get(k) ?? null,
    setItem: (k, v) => data.set(k, v),
    removeItem: (k) => data.delete(k),
  };
}

let adapter: ReturnType<typeof memoryAdapter>;

beforeEach(() => {
  adapter = memoryAdapter();
  setStorageAdapter(adapter);
  adapter.setItem(STORAGE_KEYS.records, '[]');
  adapter.setItem(STORAGE_KEYS.accounts, '[]');
  adapter.setItem(STORAGE_KEYS.budgets, '[]');
  adapter.setItem(STORAGE_KEYS.recurring, '[]');
});

function tombstone(id: string): BillRecord {
  return {
    _id: id,
    accountId: 'a',
    type: 'expense',
    amountInCents: 100,
    note: 'deleted',
    date: '2026-01-01',
    images: [],
    isDeleted: true,
    createdAt: '',
    updatedAt: '',
    createdAtMs: 0,
    updatedAtMs: 0,
  };
}

function budgetTombstone(id: string): Budget {
  return {
    _id: id,
    month: '2026-01',
    accountId: null,
    amountInCents: 100000,
    isDeleted: true,
    createdAt: '',
    updatedAt: '',
    createdAtMs: 0,
    updatedAtMs: 0,
  };
}

describe('buildExportFromStorage', () => {
  it('导出包含软删除墓碑（防止云同步复活已删记录）', () => {
    adapter.setItem(STORAGE_KEYS.records, JSON.stringify([tombstone('r1')]));
    const payload = buildExportFromStorage();
    expect(payload.records).toHaveLength(1);
    expect(payload.records?.[0].isDeleted).toBe(true);
    expect(payload.schemaVersion).toBe(CURRENT_SCHEMA_VERSION);
  });

  it('导出包含预算墓碑（P1-9：备份恢复不能丢墓碑）', () => {
    adapter.setItem(STORAGE_KEYS.budgets, JSON.stringify([budgetTombstone('b1')]));
    const payload = buildExportFromStorage();
    expect(payload.budgets).toHaveLength(1);
    expect(payload.budgets?.[0].isDeleted).toBe(true);
  });

  it('F8 导出与导入包含周期规则墓碑', () => {
    const rule: RecurringRule = {
      _id: 'rc1',
      type: 'expense',
      accountId: 'a1',
      amountInCents: 1000,
      note: '房租',
      dayOfMonth: 5,
      startMonth: '2026-01',
      endMonth: null,
      enabled: false,
      isDeleted: true,
      createdAt: '',
      updatedAt: '',
      createdAtMs: 0,
      updatedAtMs: 300,
    };
    adapter.setItem(STORAGE_KEYS.recurring, JSON.stringify([rule]));
    const exported = buildExportFromStorage();
    expect(exported.recurring).toHaveLength(1);
    expect(exported.recurring?.[0].isDeleted).toBe(true);
    const valid = validateImport(exported);
    expect(valid.valid).toBe(true);
    expect(applyImport(valid)).toBe(true);
    const stored = JSON.parse(adapter.getItem(STORAGE_KEYS.recurring) ?? '[]') as RecurringRule[];
    expect(stored).toHaveLength(1);
    expect(stored[0]._id).toBe('rc1');
  });
});

describe('classifyShareError（第六阶段：分享失败分类）', () => {
  it.each([
    ['shareFileMessage:fail cancel', 'cancel'],
    ['shareFileMessage:fail not supported', 'unsupported'],
    ['shareFileMessage:fail can only be invoked by user TAP gesture', 'unsupported'],
    ['shareFileMessage:fail permission denied', 'unsupported'],
    ['shareFileMessage:fail file not exist', 'invalid-path'],
    ['shareFileMessage:fail invalid path', 'invalid-path'],
    ['shareFileMessage:fail some new error', 'unknown'],
  ])('%s -> %s', (errMsg, expected) => {
    expect(classifyShareError(errMsg)).toBe(expected);
  });
});

describe('applyImport', () => {
  it('校验失败不写入任何数据（整体回滚）', () => {
    const before = adapter.getItem(STORAGE_KEYS.records);
    const result = validateImport({ records: [{ _id: '', bad: true }] });
    expect(result.valid).toBe(false);
    expect(applyImport(result)).toBe(false);
    expect(adapter.getItem(STORAGE_KEYS.records)).toBe(before);
  });

  it('校验通过整体覆盖写入', () => {
    const payload = buildExportFromStorage();
    const valid = validateImport({ ...payload, records: [tombstone('r2')] });
    expect(applyImport(valid)).toBe(true);
    const stored = JSON.parse(adapter.getItem(STORAGE_KEYS.records) ?? '[]') as BillRecord[];
    expect(stored).toHaveLength(1);
    expect(stored[0]._id).toBe('r2');
  });

  it('预算墓碑导入后仍保留，旧备份缺字段被补齐为未删除', () => {
    const legacyBudget = { _id: 'b-old', month: '2026-02', accountId: null, amountInCents: 1000 };
    const result = validateImport({
      accounts: [],
      records: [],
      budgets: [budgetTombstone('b1'), legacyBudget],
    });
    expect(result.valid).toBe(true);
    expect(applyImport(result)).toBe(true);

    const stored = JSON.parse(adapter.getItem(STORAGE_KEYS.budgets) ?? '[]') as Budget[];
    expect(stored).toHaveLength(2);
    expect(stored.find((b) => b._id === 'b1')?.isDeleted).toBe(true);
    expect(stored.find((b) => b._id === 'b-old')?.isDeleted).toBe(false);
    expect(stored.find((b) => b._id === 'b-old')?.updatedAtMs).toBeGreaterThan(0);
  });
});
