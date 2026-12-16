import { setStorageAdapter, STORAGE_KEYS, readAllRecords } from '../../utils/storage';
import type { StorageAdapter } from '../../utils/storage';
import type { RecurringRule } from '../../types';
import {
  buildRecurringRecordId,
  createRecurring,
  deleteRecurring,
  getRecurring,
  listRecurring,
  materializeDueRecurring,
  updateRecurring,
} from '../recurring.service';

function memoryAdapter(): StorageAdapter {
  const data = new Map<string, string>();
  return {
    getItem: (k) => data.get(k) ?? null,
    setItem: (k, v) => data.set(k, v),
    removeItem: (k) => data.delete(k),
  };
}

describe('recurring.service', () => {
  let adapter: ReturnType<typeof memoryAdapter>;

  beforeEach(() => {
    adapter = memoryAdapter();
    setStorageAdapter(adapter);
    adapter.setItem(STORAGE_KEYS.accounts, JSON.stringify([{ _id: 'a1', name: '餐饮' }]));
    adapter.setItem(STORAGE_KEYS.records, '[]');
    adapter.setItem(STORAGE_KEYS.recurring, '[]');
  });

  it('创建、更新、列表与逻辑删除', () => {
    const rule = createRecurring({
      type: 'expense',
      accountId: 'a1',
      amountInCents: 150000,
      note: ' 房租 ',
      dayOfMonth: 5,
      startMonth: '2026-01',
    });
    expect(rule.note).toBe('房租');
    expect(listRecurring()).toHaveLength(1);
    const updated = updateRecurring(rule._id, { amountInCents: 160000, dayOfMonth: 10 });
    expect(updated?.amountInCents).toBe(160000);
    expect(updated?.dayOfMonth).toBe(10);
    expect(deleteRecurring(rule._id)).toBe(true);
    expect(getRecurring(rule._id)).toBeNull();
    expect(deleteRecurring(rule._id)).toBe(false);
  });

  it('校验金额、日期、月份与结束月份', () => {
    expect(() =>
      createRecurring({
        type: 'expense',
        accountId: 'a1',
        amountInCents: -1,
        note: '',
        dayOfMonth: 1,
      })
    ).toThrow();
    expect(() =>
      createRecurring({
        type: 'expense',
        accountId: 'a1',
        amountInCents: 100,
        note: '',
        dayOfMonth: 32,
      })
    ).toThrow();
    expect(() =>
      createRecurring({
        type: 'expense',
        accountId: 'a1',
        amountInCents: 100,
        note: '',
        dayOfMonth: 1,
        startMonth: '2026-05',
        endMonth: '2026-04',
      })
    ).toThrow();
  });

  it('materializeDueRecurring 从开始月生成到当天，未来日期跳过', () => {
    const rule = createRecurring({
      type: 'expense',
      accountId: 'a1',
      amountInCents: 3000,
      note: '订阅',
      dayOfMonth: 31,
      startMonth: '2026-01',
    });
    const created = materializeDueRecurring('2026-03-15');
    expect(created.map((r) => r.date)).toEqual(['2026-01-31', '2026-02-28']);
    expect(created[0]._id).toBe(buildRecurringRecordId(rule._id, '2026-01'));
    expect(created[1].note).toBe('订阅');
    expect(readAllRecords()).toHaveLength(2);
  });

  it('重复执行幂等，墓碑也不再生', () => {
    const rule = createRecurring({
      type: 'expense',
      accountId: 'a1',
      amountInCents: 3000,
      note: '订阅',
      dayOfMonth: 15,
      startMonth: '2026-01',
    });
    expect(materializeDueRecurring('2026-02-20')).toHaveLength(2);
    expect(materializeDueRecurring('2026-02-20')).toHaveLength(0);
    const all = readAllRecords().map((r) =>
      r._id === buildRecurringRecordId(rule._id, '2026-01') ? { ...r, isDeleted: true } : r
    );
    adapter.setItem(STORAGE_KEYS.records, JSON.stringify(all));
    expect(materializeDueRecurring('2026-02-20')).toHaveLength(0);
    const march = materializeDueRecurring('2026-03-15');
    expect(march.map((r) => r.date)).toEqual(['2026-03-15']);
  });

  it('遵守 endMonth 与 enabled，并跳过已删除分类', () => {
    createRecurring({
      type: 'expense',
      accountId: 'a1',
      amountInCents: 1000,
      note: '',
      dayOfMonth: 1,
      startMonth: '2026-01',
      endMonth: '2026-02',
    });
    createRecurring({
      type: 'expense',
      accountId: 'a1',
      amountInCents: 1000,
      note: '',
      dayOfMonth: 1,
      startMonth: '2026-01',
      enabled: false,
    });
    createRecurring({
      type: 'expense',
      accountId: 'missing',
      amountInCents: 1000,
      note: '',
      dayOfMonth: 1,
      startMonth: '2026-01',
    });
    const created = materializeDueRecurring('2026-03-15');
    expect(created.map((r) => r.date)).toEqual(['2026-01-01', '2026-02-01']);
  });

  it('materializeDueRecurring 忽略非法日期', () => {
    expect(materializeDueRecurring('2026-02-30')).toEqual([]);
  });

  it('类型定义可被索引（编译期检查）', () => {
    const sample: Partial<RecurringRule> = { enabled: true };
    expect(sample.enabled).toBe(true);
  });
});
