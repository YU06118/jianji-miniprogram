import type { Account, BillRecord } from '../../types';
import { setStorageAdapter, STORAGE_KEYS } from '../storage';
import type { StorageAdapter } from '../storage';
import { updateAccount } from '../../services/category.service';
import { queryRecords, PAGE_SIZE } from '../../services/record.service';
import { setReduceMotion } from '../motion';
import { TOKEN_ACCENT } from '../tokens';

jest.mock('../../services/record.service', () => {
  const actual = jest.requireActual('../../services/record.service');
  return { ...actual, queryRecords: jest.fn() };
});

interface ViewGroupLike {
  date: string;
  expenseCents: number;
  incomeCents: number;
  expenseText: string;
  incomeText: string;
  hasIncome: boolean;
  records: Array<{ _id: string; name: string; amountText: string; enterDelay?: number }>;
}

interface PageConfigLike {
  data: Record<string, unknown>;
  onShow(): void;
  refresh(): void;
  buildViewGroups(records: BillRecord[], animate?: boolean): ViewGroupLike[];
  onReachBottom(): void;
}

interface MockPageThis {
  data: Record<string, unknown>;
  accountMap: Record<string, Account>;
  buildViewGroups(records: BillRecord[], animate?: boolean): ViewGroupLike[];
  setData(patch: Record<string, unknown>): void;
  refresh(): void;
}

let captured: PageConfigLike | null = null;

beforeAll(() => {
  (globalThis as unknown as { Page: (config: PageConfigLike) => void }).Page = (config) => {
    captured = config;
  };
  (globalThis as unknown as { getApp: () => { globalData: { lastTabSwitchAt: number } } }).getApp =
    () => ({
      globalData: { lastTabSwitchAt: 0 },
    });
  require('../../pages/index/index');
});

beforeEach(() => {
  jest.clearAllMocks();
});

function applyPatch(data: Record<string, unknown>, patch: Record<string, unknown>): void {
  Object.keys(patch).forEach((key) => {
    const value = patch[key];
    const match = /^groups\[(\d+)\](?:\.([A-Za-z]+))?$/.exec(key);
    if (!match) {
      data[key] = value;
      return;
    }
    const index = Number(match[1]);
    const field = match[2];
    const groups = data.groups as ViewGroupLike[];
    if (field) {
      (groups[index] as unknown as Record<string, unknown>)[field] = value;
    } else {
      groups[index] = value as ViewGroupLike;
    }
  });
}

function makeRecord(
  index: number,
  date: string,
  amountInCents = 100,
  type: 'income' | 'expense' = 'expense'
): BillRecord {
  return {
    _id: `r-${index}`,
    accountId: 'acc-1',
    type,
    amountInCents,
    note: '',
    date,
    images: [],
    isDeleted: false,
    createdAt: '2026-11-26T00:00:00.000Z',
    updatedAt: '2026-11-26T00:00:00.000Z',
    createdAtMs: index,
    updatedAtMs: index,
  };
}

function makeAccount(id: string, name: string): Account {
  return {
    _id: id,
    name,
    type: 'expense',
    icon: '🍚',
    color: TOKEN_ACCENT,
    sortOrder: 0,
    builtIn: false,
    isDeleted: false,
    createdAt: '',
    updatedAt: '',
  };
}

function memoryAdapter(): StorageAdapter & { data: Map<string, string> } {
  const data = new Map<string, string>();
  return {
    data,
    getItem: (k) => data.get(k) ?? null,
    setItem: (k, v) => data.set(k, v),
    removeItem: (k) => data.delete(k),
  };
}

function makeContext(config: PageConfigLike, groups: ViewGroupLike[]): MockPageThis {
  const ctx = {
    data: { page: 0, hasMore: true, loading: false, groups, currentMonth: '2026-11' },
    accountMap: {},
  } as unknown as MockPageThis;
  ctx.buildViewGroups = (records) =>
    (config.buildViewGroups as (this: MockPageThis, list: BillRecord[]) => ViewGroupLike[]).call(
      ctx,
      records
    );
  ctx.setData = (patch) => applyPatch(ctx.data, patch);
  ctx.refresh = () => (config.refresh as (this: MockPageThis) => void).call(ctx);
  return ctx;
}

describe('BUG-ALL-01 · 跨页同日小计重算', () => {
  it('同日 25 条：第一页 20 条 20.00 + 上拉 5 条 5.00 → 小计 25.00', () => {
    const config = captured as PageConfigLike;
    const date = '2026-11-26';
    const first = Array.from({ length: PAGE_SIZE }, (_, i) => makeRecord(i, date));
    const second = Array.from({ length: 5 }, (_, i) => makeRecord(PAGE_SIZE + i, date));
    const groups = config.buildViewGroups(first);
    expect(groups).toHaveLength(1);
    expect(groups[0].expenseText).toBe('20.00');

    (queryRecords as jest.Mock).mockReturnValue(second);
    const ctx = makeContext(config, groups);
    (config.onReachBottom as (this: MockPageThis) => void).call(ctx);

    const result = ctx.data.groups as ViewGroupLike[];
    expect(result).toHaveLength(1);
    expect(result[0].records).toHaveLength(25);
    expect(result[0].expenseText).toBe('25.00');
    expect(result[0].incomeCents).toBe(0);
    expect(result[0].hasIncome).toBe(false);
    expect(ctx.data.page).toBe(1);
    expect(ctx.data.loading).toBe(false);
  });

  it('P1-2 回归：跨页同日混合收支，收入不并进支出、不用字符串往返', () => {
    const config = captured as PageConfigLike;
    const date = '2026-11-26';
    const first = [makeRecord(0, date, 100), makeRecord(1, date, 500000, 'income')];
    const second = [makeRecord(2, date, 200), makeRecord(3, date, 10000, 'income')];
    const groups = config.buildViewGroups(first);
    expect(groups[0].expenseText).toBe('1.00');
    expect(groups[0].incomeText).toBe('5000.00');
    expect(groups[0].hasIncome).toBe(true);

    (queryRecords as jest.Mock).mockReturnValue(second);
    const ctx = makeContext(config, groups);
    (config.onReachBottom as (this: MockPageThis) => void).call(ctx);

    const result = ctx.data.groups as ViewGroupLike[];
    expect(result[0].records).toHaveLength(4);
    expect(result[0].expenseCents).toBe(300);
    expect(result[0].expenseText).toBe('3.00');
    expect(result[0].incomeCents).toBe(510000);
    expect(result[0].incomeText).toBe('5100.00');
    expect(result[0].hasIncome).toBe(true);
  });

  it('跨页不同日：追加为新分组，不误改旧组小计', () => {
    const config = captured as PageConfigLike;
    const groups = config.buildViewGroups(
      Array.from({ length: 3 }, (_, i) => makeRecord(i, '2026-11-26'))
    );
    const nextDay = [makeRecord(3, '2026-11-25')];

    (queryRecords as jest.Mock).mockReturnValue(nextDay);
    const ctx = makeContext(config, groups);
    (config.onReachBottom as (this: MockPageThis) => void).call(ctx);

    const result = ctx.data.groups as ViewGroupLike[];
    expect(result).toHaveLength(2);
    expect(result[0].expenseText).toBe('3.00');
    expect(result[1].date).toBe('2026-11-25');
    expect(result[1].expenseText).toBe('1.00');
  });

  it('无更多数据：只置 hasMore=false，不动分组', () => {
    const config = captured as PageConfigLike;
    const groups = config.buildViewGroups([makeRecord(0, '2026-11-26')]);

    (queryRecords as jest.Mock).mockReturnValue([]);
    const ctx = makeContext(config, groups);
    (config.onReachBottom as (this: MockPageThis) => void).call(ctx);

    expect(ctx.data.hasMore).toBe(false);
    expect(ctx.data.loading).toBe(false);
    expect((ctx.data.groups as ViewGroupLike[])[0].expenseText).toBe('1.00');
  });
});

describe('首页分类映射与刷新', () => {
  it('P1-4 回归：每次刷新按最新分类重建映射，改名后不再显示旧名称', () => {
    const config = captured as PageConfigLike;
    const adapter = memoryAdapter();
    setStorageAdapter(adapter);
    adapter.setItem(STORAGE_KEYS.accounts, JSON.stringify([makeAccount('acc-1', '餐饮')]));
    (queryRecords as jest.Mock).mockReturnValue([makeRecord(0, '2026-11-26')]);

    const ctx = makeContext(config, []);
    ctx.refresh();
    expect((ctx.data.groups as ViewGroupLike[])[0].records[0].name).toBe('餐饮');

    updateAccount('acc-1', { name: '外卖' });
    ctx.refresh();
    expect(ctx.accountMap['acc-1'].name).toBe('外卖');
    expect((ctx.data.groups as ViewGroupLike[])[0].records[0].name).toBe('外卖');
  });

  it('P1-4 回归：分类被删除后，旧记录回退为「未分类」而不是旧名称', () => {
    const config = captured as PageConfigLike;
    const adapter = memoryAdapter();
    setStorageAdapter(adapter);
    adapter.setItem(STORAGE_KEYS.accounts, JSON.stringify([makeAccount('acc-1', '餐饮')]));
    (queryRecords as jest.Mock).mockReturnValue([makeRecord(0, '2026-11-26')]);

    const ctx = makeContext(config, []);
    ctx.refresh();
    expect((ctx.data.groups as ViewGroupLike[])[0].records[0].name).toBe('餐饮');

    adapter.setItem(STORAGE_KEYS.accounts, JSON.stringify([]));
    ctx.refresh();
    expect((ctx.data.groups as ViewGroupLike[])[0].records[0].name).toBe('未分类');
  });

  it('P1 列表入场：只给前 8 条错峰延迟，减少动效时全部关闭', () => {
    const config = captured as PageConfigLike;
    setStorageAdapter(memoryAdapter());
    const records = Array.from({ length: 10 }, (_, i) => makeRecord(i, '2026-11-26'));
    const ctx = makeContext(config, []);
    const groups = (
      config.buildViewGroups as (
        this: MockPageThis,
        list: BillRecord[],
        animate?: boolean
      ) => ViewGroupLike[]
    ).call(ctx, records, true);
    expect(groups[0].records.map((r) => r.enterDelay)).toEqual([
      0, 34, 68, 102, 136, 170, 204, 238, -1, -1,
    ]);

    setReduceMotion(true);
    const reduced = (
      config.buildViewGroups as (
        this: MockPageThis,
        list: BillRecord[],
        animate?: boolean
      ) => ViewGroupLike[]
    ).call(ctx, records, true);
    expect(reduced[0].records.every((r) => r.enterDelay === -1)).toBe(true);
  });

  it('P2-1 回归：首次 onShow 不重复刷新，从其它页返回时刷新', () => {
    const config = captured as PageConfigLike;
    const ctx = makeContext(config, []);
    let refreshes = 0;
    ctx.refresh = () => {
      refreshes += 1;
    };
    const onShow = config.onShow as (this: MockPageThis) => void;
    onShow.call(ctx);
    expect(refreshes).toBe(0);
    onShow.call(ctx);
    expect(refreshes).toBe(1);
  });
});
