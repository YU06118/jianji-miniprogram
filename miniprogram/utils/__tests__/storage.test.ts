import {
  MAX_RECORDS_BYTES,
  RecordsStorageError,
  STORAGE_KEYS,
  readAllRecords,
  saveRecords,
  setStorageAdapter,
} from '../storage';
import type { StorageAdapter } from '../storage';
import { utf8ByteLength } from '../utf8';
import type { BillRecord } from '../../types';

const SINGLE_KEY_LIMIT = 1024 * 1024;
const TOTAL_LIMIT = 10 * 1024 * 1024;

interface QuotaAdapterOptions {
  singleLimit?: number;
  totalLimit?: number;
  otherBytes?: number;
  withJournal?: boolean;
  withListKeys?: boolean;
}

interface QuotaAdapter extends StorageAdapter {
  data: Map<string, string>;
  journalText: () => string | null;
  storedBytes: () => number;
}

function quotaAdapter(options: QuotaAdapterOptions = {}): QuotaAdapter {
  const singleLimit = options.singleLimit ?? SINGLE_KEY_LIMIT;
  const totalLimit = options.totalLimit ?? TOTAL_LIMIT;
  const otherBytes = options.otherBytes ?? 0;
  let journal: string | null = null;
  const data = new Map<string, string>();

  const storedBytes = (): number => {
    let total = otherBytes;
    for (const value of data.values()) total += utf8ByteLength(value);
    return total;
  };

  const adapter: QuotaAdapter = {
    data,
    journalText: () => journal,
    storedBytes,
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => {
      const size = utf8ByteLength(value);
      if (size >= singleLimit) throw new Error('single key limit');
      const old = data.get(key);
      const oldSize = old === undefined ? 0 : utf8ByteLength(old);
      if (storedBytes() - oldSize + size > totalLimit) throw new Error('total storage limit');
      data.set(key, value);
    },
    removeItem: (key) => {
      data.delete(key);
    },
  };
  if (options.withJournal !== false) {
    adapter.getJournal = () => journal;
    adapter.setJournal = (text) => {
      journal = text;
    };
    adapter.clearJournal = () => {
      journal = null;
    };
  }
  if (options.withListKeys) {
    adapter.listKeys = () => [...data.keys()];
  }
  return adapter;
}

function makeRecord(id: string, note: string): BillRecord {
  return {
    _id: id,
    accountId: 'a1',
    type: 'expense',
    amountInCents: 100,
    note,
    date: '2026-12-19',
    images: [],
    isDeleted: false,
    createdAt: '2026-12-19T00:00:00.000Z',
    updatedAt: '2026-12-19T00:00:00.000Z',
    createdAtMs: 1,
    updatedAtMs: 1,
  };
}

function chunkKeys(adapter: QuotaAdapter): string[] {
  return [...adapter.data.keys()].filter((key) => key.startsWith('jj:records:chunk:'));
}

describe('storage records 10MB 分片与配额保护', () => {
  it('账本上限提升到 10MB，超过上限拒绝写入', () => {
    expect(MAX_RECORDS_BYTES).toBe(TOTAL_LIMIT);
    const adapter = quotaAdapter();
    setStorageAdapter(adapter);
    expect(() => saveRecords([makeRecord('r1', 'x'.repeat(TOTAL_LIMIT))])).toThrow(
      RecordsStorageError
    );
    expect(adapter.data.size).toBe(0);
  });

  it('超过单 key 1MB 的账本自动分片写入并完整读回', () => {
    const adapter = quotaAdapter({ withListKeys: true });
    setStorageAdapter(adapter);
    const records = [1, 2, 3, 4, 5].map((n) => makeRecord(`r${n}`, '账'.repeat(100000) + n));
    saveRecords(records);

    const stored = readAllRecords();
    expect(stored).toHaveLength(5);
    expect(stored.map((r) => r.note.length)).toEqual(records.map((r) => r.note.length));
    expect(adapter.getItem(STORAGE_KEYS.records)).toContain('__jjRecordsSharded');
    for (const value of adapter.data.values()) {
      expect(utf8ByteLength(value)).toBeLessThan(SINGLE_KEY_LIMIT);
    }
    expect(adapter.storedBytes()).toBeLessThan(TOTAL_LIMIT);
  });

  it('总配额 10MB 下用本地日志先释放旧分片，6MB 账本可改写为 6.5MB', () => {
    const adapter = quotaAdapter({ withListKeys: true });
    setStorageAdapter(adapter);
    const first = Array.from({ length: 12 }, (_, i) => makeRecord(`old-${i}`, 'x'.repeat(530000)));
    saveRecords(first);
    expect(adapter.storedBytes()).toBeGreaterThan(6 * 1024 * 1024);

    const second = [...first, makeRecord('new-1', 'x'.repeat(530000))];
    saveRecords(second);

    expect(readAllRecords()).toHaveLength(13);
    expect(readAllRecords()[12]._id).toBe('new-1');
    expect(adapter.journalText()).toBeNull();
    expect(adapter.storedBytes()).toBeLessThan(TOTAL_LIMIT);
    expect(chunkKeys(adapter).length).toBeGreaterThan(0);
  });

  it('新账本超出可用总配额时回滚旧账本并清理新分片与日志', () => {
    const adapter = quotaAdapter({ otherBytes: 2 * 1024 * 1024, withListKeys: true });
    setStorageAdapter(adapter);
    const oldRecords = Array.from({ length: 10 }, (_, i) =>
      makeRecord(`old-${i}`, 'a'.repeat(600000))
    );
    saveRecords(oldRecords);
    const beforeKeys = [...adapter.data.keys()].sort();

    const tooLarge = Array.from({ length: 15 }, (_, i) =>
      makeRecord(`new-${i}`, 'b'.repeat(600000))
    );
    expect(() => saveRecords(tooLarge)).toThrow();

    expect(readAllRecords().map((r) => r._id)).toEqual(oldRecords.map((r) => r._id));
    expect(adapter.journalText()).toBeNull();
    expect([...adapter.data.keys()].sort()).toEqual(beforeKeys);
  });

  it('缺少本地日志能力时，配额不足会失败且旧账本保持完整', () => {
    const adapter = quotaAdapter({ withJournal: false });
    setStorageAdapter(adapter);
    const oldRecords = Array.from({ length: 10 }, (_, i) =>
      makeRecord(`old-${i}`, 'a'.repeat(600000))
    );
    saveRecords(oldRecords);
    const next = Array.from({ length: 11 }, (_, i) => makeRecord(`next-${i}`, 'b'.repeat(600000)));
    expect(() => saveRecords(next)).toThrow();
    expect(readAllRecords().map((r) => r._id)).toEqual(oldRecords.map((r) => r._id));
  });

  it('分片缺失时不会静默覆盖旧账本，保存直接拒绝', () => {
    const adapter = quotaAdapter({ withJournal: false });
    setStorageAdapter(adapter);
    const records = [1, 2, 3, 4].map((n) => makeRecord(`r${n}`, '账'.repeat(100000)));
    saveRecords(records);
    const keys = chunkKeys(adapter);
    adapter.data.delete(keys[0]);
    const manifestBefore = adapter.getItem(STORAGE_KEYS.records);

    expect(readAllRecords()).toEqual([]);
    expect(() => saveRecords([makeRecord('small', '新数据')])).toThrow(RecordsStorageError);
    expect(adapter.getItem(STORAGE_KEYS.records)).toBe(manifestBefore);
    expect(chunkKeys(adapter)).toHaveLength(keys.length - 1);
  });

  it('存在本地日志时读取损坏账本会自动恢复旧数据', () => {
    const adapter = quotaAdapter();
    setStorageAdapter(adapter);
    const records = [1, 2, 3, 4].map((n) => makeRecord(`r${n}`, '账'.repeat(100000)));
    saveRecords(records);
    adapter.setJournal?.(JSON.stringify(records));
    const key = chunkKeys(adapter)[0];
    adapter.data.delete(key);

    const recovered = readAllRecords();
    expect(recovered.map((r) => r._id)).toEqual(records.map((r) => r._id));
    expect(adapter.journalText()).toBeNull();
    expect(readAllRecords().map((r) => r._id)).toEqual(records.map((r) => r._id));
  });

  it('提交新清单前崩溃（清单为空 + 日志存在）仍能恢复旧账本', () => {
    const adapter = quotaAdapter();
    setStorageAdapter(adapter);
    const records = [1, 2, 3].map((n) => makeRecord(`r${n}`, '账'.repeat(100000)));
    adapter.setJournal?.(JSON.stringify(records));
    adapter.data.delete(STORAGE_KEYS.records);

    expect(readAllRecords().map((r) => r._id)).toEqual(records.map((r) => r._id));
    expect(adapter.journalText()).toBeNull();
    expect(adapter.getItem(STORAGE_KEYS.records)).toContain('__jjRecordsSharded');
  });

  it('清理孤儿分片：旧 generation 残留会被回收', () => {
    const adapter = quotaAdapter({ withJournal: false, withListKeys: true });
    setStorageAdapter(adapter);
    adapter.setItem('jj:records:chunk:stale:0', '旧分片残留');
    saveRecords([makeRecord('r2', '小账单')]);
    expect(adapter.getItem('jj:records:chunk:stale:0')).toBeNull();
  });

  it('从分片降回小数据时写回单 key 并清理旧分片', () => {
    const adapter = quotaAdapter({ withListKeys: true });
    setStorageAdapter(adapter);
    saveRecords([makeRecord('r1', 'x'.repeat(1200000))]);
    expect(chunkKeys(adapter).length).toBeGreaterThan(1);

    saveRecords([makeRecord('r2', '小账单')]);
    expect(readAllRecords().map((r) => r._id)).toEqual(['r2']);
    expect(chunkKeys(adapter)).toHaveLength(0);
  });

  it('兼容已有的单 key 数组格式', () => {
    const adapter = quotaAdapter();
    setStorageAdapter(adapter);
    adapter.setItem(STORAGE_KEYS.records, JSON.stringify([makeRecord('legacy', '旧数据')]));
    expect(readAllRecords().map((r) => r._id)).toEqual(['legacy']);
  });

  it('日志恢复写回失败时保留唯一日志副本，且拒绝用新写入覆盖', () => {
    const adapter = quotaAdapter({ totalLimit: 600 * 1024 });
    setStorageAdapter(adapter);
    const oldRecords = [1, 2, 3, 4].map((n) => makeRecord(`old-${n}`, '账'.repeat(100000)));
    adapter.setJournal?.(JSON.stringify(oldRecords));
    adapter.data.delete(STORAGE_KEYS.records);

    expect(readAllRecords()).toEqual([]);
    expect(adapter.journalText()).toBe(JSON.stringify(oldRecords));
    expect(readAllRecords()).toEqual([]);
    expect(adapter.journalText()).toBe(JSON.stringify(oldRecords));
    expect(() => saveRecords([makeRecord('new', '新数据')])).toThrow(RecordsStorageError);
    expect(adapter.journalText()).toBe(JSON.stringify(oldRecords));
    expect(adapter.getItem(STORAGE_KEYS.records)).toBeNull();
  });

  it('崩溃留下旧清单 + 新分片孤儿时先清理孤儿再按日志恢复', () => {
    const adapter = quotaAdapter({
      otherBytes: 4 * 1024 * 1024,
      withListKeys: true,
    });
    setStorageAdapter(adapter);
    const oldRecords = Array.from({ length: 7 }, (_, i) =>
      makeRecord(`old-${i}`, 'x'.repeat(600000))
    );
    saveRecords(oldRecords);
    const manifest = adapter.getItem(STORAGE_KEYS.records) ?? '';
    for (const key of chunkKeys(adapter)) adapter.data.delete(key);
    adapter.setItem('jj:records:chunk:crash:0', 'z'.repeat(700000));
    adapter.setItem('jj:records:chunk:crash:1', 'z'.repeat(700000));
    adapter.setItem('jj:records:chunk:crash:2', 'z'.repeat(700000));
    adapter.setJournal?.(JSON.stringify(oldRecords));

    const recovered = readAllRecords();
    expect(recovered.map((r) => r._id)).toEqual(oldRecords.map((r) => r._id));
    expect(adapter.getItem('jj:records:chunk:crash:0')).toBeNull();
    expect(adapter.getItem('jj:records:chunk:crash:1')).toBeNull();
    expect(adapter.getItem('jj:records:chunk:crash:2')).toBeNull();
    expect(adapter.journalText()).toBeNull();
    expect(adapter.getItem(STORAGE_KEYS.records)).not.toBe(manifest);
  });

  it('从接近总配额的大账本降回小账本时先释放旧分片再写单 key', () => {
    const adapter = quotaAdapter({ otherBytes: Math.floor(5.5 * 1024 * 1024), withListKeys: true });
    setStorageAdapter(adapter);
    const oldRecords = Array.from({ length: 7 }, (_, i) =>
      makeRecord(`old-${i}`, 'x'.repeat(600000))
    );
    saveRecords(oldRecords);
    expect(adapter.storedBytes()).toBeGreaterThan(9.5 * 1024 * 1024);

    saveRecords([makeRecord('r2', '小账单')]);
    expect(readAllRecords().map((r) => r._id)).toEqual(['r2']);
    expect(chunkKeys(adapter)).toHaveLength(0);
    expect(adapter.journalText()).toBeNull();
    expect(adapter.storedBytes()).toBeLessThan(TOTAL_LIMIT);
  });

  it('空账本 + 有效日志时保存前先恢复旧账本，再正常覆盖为新数据', () => {
    const adapter = quotaAdapter();
    setStorageAdapter(adapter);
    const oldRecords = [makeRecord('old', '旧数据')];
    adapter.setJournal?.(JSON.stringify(oldRecords));
    adapter.data.delete(STORAGE_KEYS.records);

    saveRecords([makeRecord('new', '新数据')]);
    expect(readAllRecords().map((r) => r._id)).toEqual(['new']);
    expect(adapter.journalText()).toBeNull();
  });

  it('损坏日志会被清理且不阻塞读取', () => {
    const adapter = quotaAdapter();
    setStorageAdapter(adapter);
    adapter.setJournal?.('{not-json');
    expect(readAllRecords()).toEqual([]);
    expect(adapter.journalText()).toBeNull();
  });
});
