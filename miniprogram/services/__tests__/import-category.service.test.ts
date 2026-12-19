import { setStorageAdapter, saveRecords, readAllRecords, getSetting } from '../../utils/storage';
import { buildPresetAccounts } from '../category.service';
import {
  CURRENT_IMPORT_CATEGORY_RULE_VERSION,
  IMPORT_CATEGORY_RULE_VERSION_KEY,
  reclassifyImportedRecordsOnce,
} from '../import-category.service';
import type { BillRecord } from '../../types';

type TestRecord = BillRecord & { wechatTxnId?: string };

function record(overrides: Partial<TestRecord>): BillRecord {
  return {
    _id: 'r1',
    accountId: 'preset-2',
    type: 'expense',
    amountInCents: 1000,
    note: '',
    date: '2026-05-01',
    images: [],
    isDeleted: false,
    createdAt: '2026-05-01T00:00:00.000Z',
    updatedAt: '2026-05-01T00:00:00.000Z',
    createdAtMs: 1,
    updatedAtMs: 1,
    ...overrides,
  };
}

describe('import-category.service 一次性重分类', () => {
  let store: Map<string, string>;

  beforeEach(() => {
    store = new Map();
    setStorageAdapter({
      getItem: (key) => store.get(key) ?? null,
      setItem: (key, value) => {
        store.set(key, value);
      },
      removeItem: (key) => {
        store.delete(key);
      },
    });
  });

  it('只重分类带交易单号且仍为购物兜底的导入记录', () => {
    saveRecords([
      record({ _id: 'food', note: '老地方盐田肠粉', wechatTxnId: 'T1' }),
      record({ _id: 'fun', note: 'Sapphire Entertainment (HK) Co., L', wechatTxnId: 'T2' }),
      record({ _id: 'still', note: '未知商家', wechatTxnId: 'T3' }),
      record({ _id: 'manual', note: '老地方盐田肠粉' }),
      record({ _id: 'edited', note: '老地方盐田肠粉', accountId: 'preset-4', wechatTxnId: 'T4' }),
      record({ _id: 'income', note: '未知收入', wechatTxnId: 'T5', type: 'income' }),
      record({ _id: 'deleted', note: '老地方盐田肠粉', wechatTxnId: 'T6', isDeleted: true }),
    ]);

    const changed = reclassifyImportedRecordsOnce(1000);
    expect(changed).toBe(3);
    const byId = new Map(readAllRecords().map((r) => [r._id, r]));
    expect(byId.get('food')?.accountId).toBe('preset-0');
    expect(byId.get('fun')?.accountId).toBe('preset-4');
    expect(byId.get('still')?.accountId).toBe('preset-2');
    expect(byId.get('manual')?.accountId).toBe('preset-2');
    expect(byId.get('edited')?.accountId).toBe('preset-4');
    expect(byId.get('income')?.accountId).toBe('preset-6');
    expect(byId.get('deleted')?.accountId).toBe('preset-2');
    expect(byId.get('deleted')?.updatedAtMs).toBe(1);
    expect(byId.get('food')?.updatedAtMs).toBe(1000);
    expect(getSetting<number>(IMPORT_CATEGORY_RULE_VERSION_KEY, 0)).toBe(
      CURRENT_IMPORT_CATEGORY_RULE_VERSION
    );
    expect(buildPresetAccounts().some((a) => a._id === 'preset-0')).toBe(true);
  });

  it('版本号已应用时不再改动', () => {
    saveRecords([record({ _id: 'food', note: '老地方盐田肠粉', wechatTxnId: 'T1' })]);
    expect(reclassifyImportedRecordsOnce(1000)).toBe(1);
    expect(reclassifyImportedRecordsOnce(2000)).toBe(0);
    expect(readAllRecords()[0]?.accountId).toBe('preset-0');
  });
});
