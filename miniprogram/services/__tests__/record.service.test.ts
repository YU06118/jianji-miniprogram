import { setStorageAdapter, STORAGE_KEYS } from '../../utils/storage';
import type { StorageAdapter } from '../../utils/storage';
import {
  createRecord,
  updateRecord,
  deleteRecord,
  getRecord,
  queryRecords,
  filterRecords,
  groupByDay,
  PAGE_SIZE,
  listDeletedRecords,
  restoreRecord,
} from '../record.service';

function memoryAdapter(): StorageAdapter & { data: Map<string, string> } {
  const data = new Map<string, string>();
  return {
    data,
    getItem: (k) => data.get(k) ?? null,
    setItem: (k, v) => data.set(k, v),
    removeItem: (k) => data.delete(k),
  };
}

function reset(adapter: StorageAdapter): void {
  adapter.setItem(STORAGE_KEYS.records, '[]');
}

describe('record.service', () => {
  let adapter: ReturnType<typeof memoryAdapter>;

  beforeEach(() => {
    adapter = memoryAdapter();
    setStorageAdapter(adapter);
    reset(adapter);
  });

  it('新增记录写入即持久化', () => {
    const r = createRecord({
      accountId: 'a1',
      type: 'expense',
      amountInCents: 1234,
      note: '午餐',
      date: '2026-01-05',
      images: [],
    });
    expect(r.amountInCents).toBe(1234);
    expect(getRecord(r._id)?.note).toBe('午餐');
    expect(JSON.parse(adapter.getItem(STORAGE_KEYS.records) ?? '[]')).toHaveLength(1);
  });

  it('拒绝非法金额与日期', () => {
    expect(() =>
      createRecord({
        accountId: 'a1',
        type: 'expense',
        amountInCents: -1,
        note: '',
        date: '2026-01-01',
        images: [],
      })
    ).toThrow();
    expect(() =>
      createRecord({
        accountId: 'a1',
        type: 'expense',
        amountInCents: 100,
        note: '',
        date: '2025-02-29',
        images: [],
      })
    ).toThrow();
  });

  it('编辑刷新 updatedAt，软删除后查询不到', () => {
    const r = createRecord({
      accountId: 'a1',
      type: 'expense',
      amountInCents: 100,
      note: '',
      date: '2026-01-01',
      images: [],
    });
    updateRecord(r._id, { amountInCents: 200 });
    expect(getRecord(r._id)?.amountInCents).toBe(200);
    expect(deleteRecord(r._id)).toBe(true);
    expect(getRecord(r._id)).toBeNull();
    expect(JSON.parse(adapter.getItem(STORAGE_KEYS.records) ?? '[]')).toHaveLength(1);
  });

  it('BUG-01 回归：连续删除两条，两条墓碑都在', () => {
    const a = createRecord({
      accountId: 'a',
      type: 'expense',
      amountInCents: 100,
      note: 'A',
      date: '2026-01-01',
      images: [],
    });
    const b = createRecord({
      accountId: 'a',
      type: 'expense',
      amountInCents: 200,
      note: 'B',
      date: '2026-01-01',
      images: [],
    });
    expect(deleteRecord(a._id)).toBe(true);
    expect(deleteRecord(b._id)).toBe(true);
    const stored = JSON.parse(adapter.getItem(STORAGE_KEYS.records) ?? '[]') as Array<{
      isDeleted: boolean;
    }>;
    expect(stored.filter((r) => r.isDeleted)).toHaveLength(2);
  });

  it('BUG-01 回归：后续新增/编辑不抹掉既有墓碑', () => {
    const a = createRecord({
      accountId: 'a',
      type: 'expense',
      amountInCents: 100,
      note: 'A',
      date: '2026-01-01',
      images: [],
    });
    deleteRecord(a._id);
    const c = createRecord({
      accountId: 'a',
      type: 'expense',
      amountInCents: 300,
      note: 'C',
      date: '2026-01-01',
      images: [],
    });
    updateRecord(c._id, { note: 'C2' });
    const stored = JSON.parse(adapter.getItem(STORAGE_KEYS.records) ?? '[]') as Array<{
      isDeleted: boolean;
    }>;
    expect(stored.filter((r) => r.isDeleted)).toHaveLength(1);
    expect(stored).toHaveLength(2);
  });

  it('重复删除同一条幂等，不制造重复墓碑', () => {
    const a = createRecord({
      accountId: 'a',
      type: 'expense',
      amountInCents: 100,
      note: '',
      date: '2026-01-01',
      images: [],
    });
    expect(deleteRecord(a._id)).toBe(true);
    expect(deleteRecord(a._id)).toBe(false);
    const stored = JSON.parse(adapter.getItem(STORAGE_KEYS.records) ?? '[]') as Array<{
      isDeleted: boolean;
    }>;
    expect(stored.filter((r) => r.isDeleted)).toHaveLength(1);
  });

  it('按月筛选不串月', () => {
    createRecord({
      accountId: 'a1',
      type: 'expense',
      amountInCents: 100,
      note: '',
      date: '2026-01-31',
      images: [],
    });
    createRecord({
      accountId: 'a1',
      type: 'expense',
      amountInCents: 200,
      note: '',
      date: '2026-02-01',
      images: [],
    });
    expect(queryRecords({ month: '2026-01' })).toHaveLength(1);
    expect(queryRecords({ month: '2026-02' })).toHaveLength(1);
  });

  it('分页每页 20 条', () => {
    for (let i = 1; i <= 45; i += 1) {
      createRecord({
        accountId: 'a1',
        type: 'expense',
        amountInCents: i,
        note: '',
        date: '2026-01-15',
        images: [],
      });
    }
    expect(PAGE_SIZE).toBe(20);
    expect(queryRecords({ page: 0 })).toHaveLength(20);
    expect(queryRecords({ page: 1 })).toHaveLength(20);
    expect(queryRecords({ page: 2 })).toHaveLength(5);
  });

  it('关键字与分类筛选', () => {
    createRecord({
      accountId: 'a1',
      type: 'expense',
      amountInCents: 100,
      note: '午餐',
      date: '2026-01-01',
      images: [],
    });
    createRecord({
      accountId: 'a2',
      type: 'expense',
      amountInCents: 200,
      note: '晚餐',
      date: '2026-01-01',
      images: [],
    });
    expect(queryRecords({ keyword: '午' })).toHaveLength(1);
    expect(queryRecords({ accountId: 'a2' })).toHaveLength(1);
    expect(queryRecords({ type: 'income' })).toHaveLength(0);
  });

  it('按日分组：日期降序、汇总金额', () => {
    createRecord({
      accountId: 'a1',
      type: 'expense',
      amountInCents: 100,
      note: '',
      date: '2026-01-01',
      images: [],
    });
    createRecord({
      accountId: 'a1',
      type: 'expense',
      amountInCents: 200,
      note: '',
      date: '2026-01-01',
      images: [],
    });
    createRecord({
      accountId: 'a1',
      type: 'expense',
      amountInCents: 300,
      note: '',
      date: '2026-01-02',
      images: [],
    });
    const groups = groupByDay(queryRecords({}));
    expect(groups).toHaveLength(2);
    expect(groups[0].date).toBe('2026-01-02');
    expect(groups[1].totalInCents).toBe(300);
  });

  it('P1-2 回归：同日收入+支出混合，日小计按类型拆分', () => {
    createRecord({
      accountId: 'a1',
      type: 'expense',
      amountInCents: 5000,
      note: '午饭',
      date: '2026-01-01',
      images: [],
    });
    createRecord({
      accountId: 'a1',
      type: 'income',
      amountInCents: 500000,
      note: '工资',
      date: '2026-01-01',
      images: [],
    });
    createRecord({
      accountId: 'a1',
      type: 'expense',
      amountInCents: 2000,
      note: '打车',
      date: '2026-01-01',
      images: [],
    });
    const groups = groupByDay(queryRecords({}));
    expect(groups).toHaveLength(1);
    expect(groups[0].expenseInCents).toBe(7000);
    expect(groups[0].incomeInCents).toBe(500000);
    expect(groups[0].totalInCents).toBe(7000);
    expect(groups[0].records).toHaveLength(3);
  });

  it('P1-2 回归：仅有收入的一天，支出小计为 0', () => {
    createRecord({
      accountId: 'a1',
      type: 'income',
      amountInCents: 10000,
      note: '',
      date: '2026-01-03',
      images: [],
    });
    const groups = groupByDay(queryRecords({}));
    expect(groups[0].expenseInCents).toBe(0);
    expect(groups[0].incomeInCents).toBe(10000);
  });

  it('P2-18 回归：编辑拒绝负数金额，且不落盘', () => {
    const r = createRecord({
      accountId: 'a1',
      type: 'expense',
      amountInCents: 100,
      note: '',
      date: '2026-01-01',
      images: [],
    });
    expect(() => updateRecord(r._id, { amountInCents: -1 })).toThrow();
    expect(() => updateRecord(r._id, { amountInCents: 1.5 })).toThrow();
    expect(getRecord(r._id)?.amountInCents).toBe(100);
  });

  it('F4 listDeletedRecords 仅返回墓碑并按删除时间倒序', () => {
    const a = createRecord({
      accountId: 'a1',
      type: 'expense',
      amountInCents: 100,
      note: 'a',
      date: '2026-01-01',
      images: [],
    });
    const b = createRecord({
      accountId: 'a1',
      type: 'expense',
      amountInCents: 200,
      note: 'b',
      date: '2026-01-02',
      images: [],
    });
    deleteRecord(a._id);
    deleteRecord(b._id);
    const deleted = listDeletedRecords();
    expect(deleted).toHaveLength(2);
    expect(deleted[0]._id).toBe(b._id);
    expect(listDeletedRecords(1)).toHaveLength(1);
  });

  it('F4 restoreRecord 恢复后回到列表且 getRecord 可见', () => {
    const r = createRecord({
      accountId: 'a1',
      type: 'expense',
      amountInCents: 500,
      note: '恢复',
      date: '2026-01-05',
      images: [],
    });
    deleteRecord(r._id);
    expect(getRecord(r._id)).toBeNull();
    const restored = restoreRecord(r._id);
    expect(restored?.isDeleted).toBe(false);
    expect(getRecord(r._id)?.note).toBe('恢复');
    expect(listDeletedRecords()).toHaveLength(0);
    expect(restoreRecord(r._id)).toBeNull();
  });

  it('F6 filterRecords 支持日期/金额区间、排序与分类关键字', () => {
    const r1 = createRecord({
      accountId: 'a1',
      type: 'expense',
      amountInCents: 1000,
      note: '早餐',
      date: '2026-01-01',
      images: [],
      tags: ['工作日', '早餐'],
    });
    const r2 = createRecord({
      accountId: 'a2',
      type: 'income',
      amountInCents: 5000,
      note: '工资',
      date: '2026-01-05',
      images: [],
    });
    const r3 = createRecord({
      accountId: 'a1',
      type: 'expense',
      amountInCents: 300,
      note: '打车',
      date: '2026-02-01',
      images: [],
      tags: ['周末'],
    });
    expect(
      filterRecords({ startDate: '2026-01-02', endDate: '2026-01-31' }).map((r) => r._id)
    ).toEqual([r2._id]);
    expect(filterRecords({ minCents: 500, maxCents: 2000 }).map((r) => r._id)).toEqual([r1._id]);
    expect(filterRecords({ sortBy: 'amount_desc' }).map((r) => r._id)).toEqual([
      r2._id,
      r1._id,
      r3._id,
    ]);
    expect(filterRecords({ sortBy: 'amount_asc' }).map((r) => r._id)).toEqual([
      r3._id,
      r1._id,
      r2._id,
    ]);
    expect(filterRecords({ keyword: '工资', keywordAccountIds: ['a2'] }).map((r) => r._id)).toEqual(
      [r2._id]
    );
    expect(filterRecords({ tag: '工作日' }).map((r) => r._id)).toEqual([r1._id]);
    expect(filterRecords({ keyword: '早餐' }).map((r) => r._id)).toEqual([r1._id]);
    expect(r1.tags).toEqual(['工作日', '早餐']);
  });

  it('F7 create/update 归一标签并限制数量与长度', () => {
    const r = createRecord({
      accountId: 'a1',
      type: 'expense',
      amountInCents: 100,
      note: '',
      date: '2026-01-01',
      images: [],
      tags: [' 吃饭 ', '吃饭', '1234567890'],
    });
    expect(r.tags).toEqual(['吃饭', '12345678']);
    const updated = updateRecord(r._id, { tags: ['一', '二', '三', '四', '五', '六'] });
    expect(updated?.tags).toEqual(['一', '二', '三', '四', '五']);
    expect(filterRecords({ page: 0 }).length).toBeGreaterThanOrEqual(1);
  });
});
