import {
  saveRecords,
  readAllRecords,
  readAllBudgets,
  readAllRecurring,
  saveBudgets,
  saveRecurring,
  setStorageAdapter,
} from '../../utils/storage';
import type { StorageAdapter } from '../../utils/storage';
import type { Account, BillRecord, Budget, RecurringRule } from '../../types';
import {
  applyRemotePayload,
  autoSyncIfDue,
  getSyncStatus,
  initCloudIfNeeded,
  setSyncEnabled,
  syncOnce,
} from '../cloud-sync.service';

interface CallParam {
  name: string;
  data: {
    action?: string;
    payload?: {
      accounts?: Account[];
      records?: BillRecord[];
      budgets?: Budget[];
      recurring?: RecurringRule[];
    };
  };
}

interface SyncPayloadLike {
  accounts: Account[];
  records: BillRecord[];
  budgets: Budget[];
  recurring: RecurringRule[];
}

const g = globalThis as unknown as {
  wx?: { cloud: { init: jest.Mock; callFunction: jest.Mock } };
};

function memoryAdapter(): StorageAdapter {
  const data = new Map<string, string>();
  return {
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => data.set(key, value),
    removeItem: (key) => data.delete(key),
  };
}

function setCloud(callFunction: jest.Mock): jest.Mock {
  const init = jest.fn();
  g.wx = { cloud: { init, callFunction } };
  return init;
}

function callParam(callFunction: jest.Mock, index: number): CallParam {
  const call = callFunction.mock.calls[index] as unknown[];
  return call[0] as CallParam;
}

// 按顺序消费的步骤队列：模拟 probe → sync 两次调用
function queue(...steps: Array<() => Promise<unknown>>): jest.Mock {
  let cursor = 0;
  return jest.fn(() => {
    const step = steps[Math.min(cursor, steps.length - 1)];
    cursor += 1;
    return step();
  });
}

function okProbe(payload: Partial<SyncPayloadLike> = {}): () => Promise<unknown> {
  return () =>
    Promise.resolve({
      result: {
        success: true,
        cursor: { accounts: [], records: [], budgets: [], recurring: [], ...payload },
      },
    });
}

function okSync(
  payload: Partial<SyncPayloadLike> = {},
  extra: Record<string, unknown> = {}
): () => Promise<unknown> {
  return () =>
    Promise.resolve({
      result: {
        success: true,
        payload: { accounts: [], records: [], budgets: [], recurring: [], ...payload },
        ...extra,
      },
    });
}

function makeRecord(id: string, updatedAtMs: number, note = ''): BillRecord {
  return {
    _id: id,
    accountId: 'a1',
    type: 'expense',
    amountInCents: 100,
    note,
    date: '2026-12-11',
    images: [],
    isDeleted: false,
    createdAt: '2026-12-11T00:00:00.000Z',
    updatedAt: '2026-12-11T00:00:00.000Z',
    createdAtMs: updatedAtMs,
    updatedAtMs,
  };
}

// 用 as 断言避免依赖 types 里是否已加 isDeleted/createdAtMs/updatedAtMs 字段
function makeBudget(id: string, updatedAtMs: number, isDeleted: boolean): Budget {
  return {
    _id: id,
    month: '2026-12',
    accountId: null,
    amountInCents: 10000,
    isDeleted,
    createdAt: '2026-12-11T00:00:00.000Z',
    updatedAt: '2026-12-11T00:00:00.000Z',
    createdAtMs: updatedAtMs,
    updatedAtMs,
  } as Budget;
}

function makeRule(id: string, updatedAtMs: number, isDeleted = false): RecurringRule {
  return {
    _id: id,
    type: 'expense',
    accountId: 'a1',
    amountInCents: 1000,
    note: '房租',
    dayOfMonth: 5,
    startMonth: '2026-01',
    endMonth: null,
    enabled: true,
    isDeleted,
    createdAt: '2026-12-11T00:00:00.000Z',
    updatedAt: '2026-12-11T00:00:00.000Z',
    createdAtMs: updatedAtMs,
    updatedAtMs,
  };
}

beforeEach(() => {
  setStorageAdapter(memoryAdapter());
  setSyncEnabled(true);
  jest.spyOn(console, 'error').mockImplementation(() => undefined);
});

afterEach(() => {
  g.wx = undefined;
  jest.restoreAllMocks();
});

describe('initCloudIfNeeded — 冷启动初始化（P1-10）', () => {
  it('wx.cloud 不存在时降级为 false，syncOnce 报 cloud_init', async () => {
    g.wx = undefined;
    expect(initCloudIfNeeded()).toBe(false);

    const outcome = await syncOnce();
    expect(outcome.ok).toBe(false);
    expect(outcome.message).toContain('cloud_init');
  });

  it('init 抛错时降级为 false，不阻断记账', () => {
    const init = jest.fn(() => {
      throw new Error('init failed');
    });
    g.wx = { cloud: { init, callFunction: jest.fn() } };
    expect(initCloudIfNeeded()).toBe(false);
  });

  it('已开启同步时幂等初始化：多次调用最多 init 一次', () => {
    const init = setCloud(jest.fn());
    expect(initCloudIfNeeded()).toBe(true);
    expect(initCloudIfNeeded()).toBe(true);
    expect(init.mock.calls.length).toBe(1);
  });
});

describe('syncOnce — 服务端错误原因透出（P1-11）', () => {
  it('probe 返回 success:false 时把 code 与服务端原文写进 lastError', async () => {
    const callFunction = jest.fn().mockResolvedValue({
      result: { success: false, code: 'collection_missing', message: '云端集合未创建' },
    });
    setCloud(callFunction);

    const outcome = await syncOnce();
    expect(outcome.ok).toBe(false);
    expect(outcome.message).toContain('云端集合未创建');
    expect(outcome.message).toContain('collection_missing');
    expect(outcome.message).toContain('accounts / records / budgets');
    expect(getSyncStatus().lastError).toBe(outcome.message);
  });

  it('sync 阶段返回 success:false 时同样保留原因，不再压成「云端返回失败」', async () => {
    const callFunction = queue(okProbe(), () =>
      Promise.resolve({
        result: {
          success: false,
          code: 'db_error',
          message: '云端数据库错误：collection.set 失败',
        },
      })
    );
    setCloud(callFunction);

    const outcome = await syncOnce();
    expect(outcome.ok).toBe(false);
    expect(outcome.message).toContain('collection.set 失败');
    expect(outcome.message).toContain('db_error');
    expect(getSyncStatus().lastError).toContain('collection.set 失败');
  });

  it('未拿到 OPENID（unauthorized）时给出身份排查提示', async () => {
    const callFunction = jest.fn().mockResolvedValue({
      result: { success: false, code: 'unauthorized', message: '云函数未获取到用户身份' },
    });
    setCloud(callFunction);

    const outcome = await syncOnce();
    expect(outcome.message).toContain('unauthorized');
    expect(outcome.message).toContain('AppID');
  });

  it('云函数调用超时（reject）归类为 timeout 并保留 errMsg', async () => {
    const callFunction = jest
      .fn()
      .mockRejectedValue({ errMsg: 'cloud.callFunction:fail request timeout' });
    setCloud(callFunction);

    const outcome = await syncOnce();
    expect(outcome.ok).toBe(false);
    expect(outcome.message).toContain('timeout');
    expect(outcome.message).toContain('request timeout');
    expect(outcome.message).toContain('调用超时');
    expect(getSyncStatus().lastError).toBe(outcome.message);
  });

  it('回执缺少 payload 时按 empty_result 报错，不写入本地', async () => {
    const callFunction = queue(okProbe(), () => Promise.resolve({ result: { success: true } }));
    setCloud(callFunction);
    saveRecords([makeRecord('r1', 100, 'keep')]);

    const outcome = await syncOnce();
    expect(outcome.ok).toBe(false);
    expect(outcome.message).toContain('empty_result');
    expect(readAllRecords()).toHaveLength(1);
    expect(readAllRecords()[0].note).toBe('keep');
  });

  it('callFunction 回执为字符串等非法结构时同样报 empty_result', async () => {
    const callFunction = jest.fn().mockResolvedValue({ result: 'oops' });
    setCloud(callFunction);

    const outcome = await syncOnce();
    expect(outcome.ok).toBe(false);
    expect(outcome.message).toContain('empty_result');
  });
});

describe('syncOnce — 正常与部分成功', () => {
  it('只上传本地胜出的条目，并剥离回执里的 _openid（P1-12 / P2-19）', async () => {
    saveRecords([makeRecord('r1', 200, 'local')]);

    const remoteRecord = { ...makeRecord('r1', 100, 'remote'), _openid: 'o1' } as BillRecord;
    const callFunction = queue(
      okProbe({ records: [remoteRecord] }),
      okSync(
        { records: [remoteRecord] },
        { report: { records: { accepted: 1, rejected: 0, invalidId: 0, failed: 0 } } }
      )
    );
    setCloud(callFunction);

    const outcome = await syncOnce();
    expect(outcome.ok).toBe(true);
    expect(outcome.partial).toBe(false);

    const upload = callParam(callFunction, 1);
    expect(upload.data.action).toBe('sync');
    expect(upload.data.payload?.records).toHaveLength(1);
    expect(upload.data.payload?.records?.[0].note).toBe('local');
    expect(upload.data.payload?.accounts).toHaveLength(0);

    const stored = readAllRecords();
    expect(stored[0].note).toBe('local');
    expect(stored[0]).not.toHaveProperty('_openid');
    expect(getSyncStatus().lastError).toBe('');
    expect(getSyncStatus().lastSyncAt).toBeGreaterThan(0);
  });

  it('云端回执里的远端新增记录会写回本地', async () => {
    const callFunction = queue(
      okProbe(),
      okSync({ records: [{ ...makeRecord('r2', 300, 'cloud'), _openid: 'o1' } as BillRecord] })
    );
    setCloud(callFunction);

    const outcome = await syncOnce();
    expect(outcome.ok).toBe(true);
    const stored = readAllRecords();
    expect(stored.map((r) => r._id)).toEqual(['r2']);
    expect(stored[0]).not.toHaveProperty('_openid');
  });

  it('部分成功：写入失败条目数进 lastError，但仍应用回传 payload（P1-14）', async () => {
    saveRecords([makeRecord('r1', 200, 'local')]);
    const callFunction = queue(
      okProbe(),
      okSync(
        { records: [{ ...makeRecord('r2', 300, 'cloud'), _openid: 'o1' } as BillRecord] },
        {
          failed: ['r1'],
          report: { records: { accepted: 0, rejected: 0, invalidId: 0, failed: 1 } },
        }
      )
    );
    setCloud(callFunction);

    const outcome = await syncOnce();
    expect(outcome.ok).toBe(true);
    expect(outcome.partial).toBe(true);
    expect(outcome.message).toContain('部分同步');
    expect(outcome.message).toContain('1 条写入云端失败');
    expect(getSyncStatus().lastError).toBe(outcome.message);
    expect(
      readAllRecords()
        .map((r) => r._id)
        .sort()
    ).toEqual(['r1', 'r2']);
  });

  it('云端拒绝的 _id 也计入提示，避免静默半同步', async () => {
    saveRecords([makeRecord('r1', 200, 'local')]);
    const callFunction = queue(okProbe(), okSync({}, { rejected: ['r1'], invalidId: [''] }));
    setCloud(callFunction);

    const outcome = await syncOnce();
    expect(outcome.ok).toBe(true);
    expect(outcome.partial).toBe(true);
    expect(outcome.message).toContain('2 条被云端拒绝');
  });

  it('预算墓碑必须上传，否则删除后云端旧预算会复活（P1-9）', async () => {
    saveBudgets([makeBudget('b1', 300, true)]);
    const callFunction = queue(okProbe(), okSync());
    setCloud(callFunction);

    const outcome = await syncOnce();
    expect(outcome.ok).toBe(true);
    const upload = callParam(callFunction, 1);
    expect(upload.data.payload?.budgets?.map((b) => b._id)).toEqual(['b1']);
    expect(upload.data.payload?.budgets?.[0].isDeleted).toBe(true);
  });

  it('本地 _id 非法的记录不再上传（P1-13）', async () => {
    saveRecords([makeRecord('', 200, 'dirty'), makeRecord('r1', 200, 'ok')]);
    const callFunction = queue(okProbe(), okSync());
    setCloud(callFunction);

    const outcome = await syncOnce();
    expect(outcome.ok).toBe(true);
    expect(outcome.partial).toBe(true);
    expect(outcome.message).toContain('1 条记录缺少有效 _id');
    const upload = callParam(callFunction, 1);
    expect(upload.data.payload?.records?.map((r) => r._id)).toEqual(['r1']);
    expect(getSyncStatus().lastWarn).toContain('1 条记录缺少有效 _id');
    expect(readAllRecords()).toHaveLength(2);
  });
});

describe('syncOnce — 存储配额（P2-20）', () => {
  it('写回超过 10MB 时显式报错，不伪装成同步成功', async () => {
    const huge = makeRecord('r1', 300, 'x'.repeat(10 * 1024 * 1024 + 10000));
    const callFunction = queue(
      okProbe(),
      okSync({ records: [{ ...huge, _openid: 'o1' } as BillRecord] })
    );
    setCloud(callFunction);

    const outcome = await syncOnce();
    expect(outcome.ok).toBe(false);
    expect(outcome.message).toContain('storage_limit');
    expect(outcome.message).toContain('10MB');
    expect(getSyncStatus().lastError).toContain('storage_limit');
    expect(readAllRecords()).toHaveLength(0);
    expect(getSyncStatus().lastSyncAt).toBe(0);
  });

  it('1MB 到 10MB 之间的账本可写回并读回', async () => {
    const note = 'x'.repeat(1024 * 1024 + 20000);
    const remote = { ...makeRecord('r1', 300, note), _openid: 'o1' } as BillRecord;
    setCloud(queue(okProbe(), okSync({ records: [remote] })));

    const outcome = await syncOnce();
    expect(outcome.ok).toBe(true);
    const stored = readAllRecords();
    expect(stored).toHaveLength(1);
    expect(stored[0].note.length).toBe(note.length);
  });

  it('写回中途失败且单项恢复再抛错时，其余字段仍逐项回滚', () => {
    const data = new Map<string, string>();
    let failBudgets = false;
    let failRecordsRollback = false;
    const adapter: StorageAdapter = {
      getItem: (key) => data.get(key) ?? null,
      setItem: (key, value) => {
        if (key === 'jj:budgets' && failBudgets) {
          failBudgets = false;
          throw new Error('budgets write failed');
        }
        if (key === 'jj:records' && !failBudgets && failRecordsRollback) {
          failRecordsRollback = false;
          throw new Error('records rollback failed');
        }
        data.set(key, value);
      },
      removeItem: (key) => data.delete(key),
    };
    setStorageAdapter(adapter);
    saveRecords([makeRecord('local-r', 200, 'local')]);
    saveBudgets([makeBudget('local-b', 200, false)]);
    failBudgets = true;
    failRecordsRollback = true;

    expect(() =>
      applyRemotePayload({
        accounts: [],
        records: [makeRecord('remote-r', 300, 'remote')],
        budgets: [makeBudget('remote-b', 300, false)],
        recurring: [],
      })
    ).toThrow(/写回本地存储失败/);
    expect(readAllBudgets().map((b) => b._id)).toEqual(['local-b']);
    expect(readAllRecurring()).toEqual([]);
    expect(
      readAllRecords()
        .map((r) => r._id)
        .sort()
    ).toEqual(['local-r', 'remote-r']);
  });

  it('回写成功但同步状态设置写入失败时仍返回成功，不让同步 Promise 拒绝', async () => {
    const data = new Map<string, string>();
    let failSettings = false;
    const adapter: StorageAdapter = {
      getItem: (key) => data.get(key) ?? null,
      setItem: (key, value) => {
        if (key === 'jj:settings' && failSettings) throw new Error('settings quota full');
        data.set(key, value);
      },
      removeItem: (key) => data.delete(key),
    };
    setStorageAdapter(adapter);
    setSyncEnabled(true);
    failSettings = true;
    const remote = { ...makeRecord('r2', 300, 'cloud'), _openid: 'o1' } as BillRecord;
    setCloud(queue(okProbe(), okSync({ records: [remote] })));

    const outcome = await syncOnce();
    expect(outcome.ok).toBe(true);
    expect(readAllRecords().map((r) => r._id)).toEqual(['r2']);
  });
});

describe('syncOnce — 未开启同步', () => {
  it('直接返回失败且不触网', async () => {
    const callFunction = jest.fn();
    setCloud(callFunction);
    setSyncEnabled(false);

    const outcome = await syncOnce();
    expect(outcome.ok).toBe(false);
    expect(outcome.message).toContain('未开启');
    expect(callFunction).not.toHaveBeenCalled();
  });
});

describe('F8/F9 周期同步、并发去重与自动同步节流', () => {
  it('F8 周期规则墓碑一并上传并写回本地', async () => {
    saveRecurring([makeRule('rc1', 300, true)]);
    const remote = { ...makeRule('rc2', 200), _openid: 'o1' } as RecurringRule;
    const callFunction = queue(okProbe(), okSync({ recurring: [remote] }));
    setCloud(callFunction);

    const outcome = await syncOnce();
    expect(outcome.ok).toBe(true);
    const upload = callParam(callFunction, 1);
    expect(upload.data.payload?.recurring?.map((r) => r._id)).toEqual(['rc1']);
    expect(upload.data.payload?.recurring?.[0].isDeleted).toBe(true);
    const stored = readAllRecurring();
    expect(stored.map((r) => r._id).sort()).toEqual(['rc1', 'rc2']);
    expect(stored.find((r) => r._id === 'rc2')).not.toHaveProperty('_openid');
  });

  it('F9 并发调用 syncOnce 复用同一个 in-flight 请求', async () => {
    let resolveProbe: ((value: unknown) => void) | null = null;
    const callFunction = jest.fn((param: CallParam) => {
      if (param.data.action === 'probe') {
        return new Promise((resolve) => {
          resolveProbe = resolve;
        });
      }
      return Promise.resolve({
        result: {
          success: true,
          payload: { accounts: [], records: [], budgets: [], recurring: [] },
        },
      });
    });
    setCloud(callFunction);
    const p1 = syncOnce();
    const p2 = syncOnce();
    expect(callFunction).toHaveBeenCalledTimes(1);
    expect(resolveProbe).not.toBeNull();
    resolveProbe!({
      result: { success: true, cursor: { accounts: [], records: [], budgets: [], recurring: [] } },
    });
    const [r1, r2] = await Promise.all([p1, p2]);
    expect(callFunction).toHaveBeenCalledTimes(2);
    expect(r1).toEqual(r2);
    expect(r1.ok).toBe(true);
  });

  it('F9 未开启同步时 autoSyncIfDue 不触发', async () => {
    const callFunction = jest.fn();
    setCloud(callFunction);
    setSyncEnabled(false);
    expect(await autoSyncIfDue()).toBeNull();
    expect(callFunction).not.toHaveBeenCalled();
  });

  it('F9 自动同步成功后短时间内不再重复触发', async () => {
    const callFunction = queue(okProbe(), okSync());
    setCloud(callFunction);
    const first = await autoSyncIfDue();
    expect(first?.ok).toBe(true);
    expect(callFunction).toHaveBeenCalledTimes(2);
    const second = await autoSyncIfDue();
    expect(second).toBeNull();
    expect(callFunction).toHaveBeenCalledTimes(2);
  });

  it('F9 失败后按尝试时间节流，超过窗口可重试', async () => {
    const now = 1_800_000_000_000;
    const nowSpy = jest.spyOn(Date, 'now').mockReturnValue(now);
    const callFunction = jest.fn().mockRejectedValue({ errMsg: 'request timeout' });
    setCloud(callFunction);
    const first = await autoSyncIfDue(600000);
    expect(first?.ok).toBe(false);
    expect(callFunction).toHaveBeenCalledTimes(1);
    const second = await autoSyncIfDue(600000);
    expect(second).toBeNull();
    expect(callFunction).toHaveBeenCalledTimes(1);
    nowSpy.mockReturnValue(now + 600000);
    const third = await autoSyncIfDue(600000);
    expect(third?.ok).toBe(false);
    expect(callFunction.mock.calls.length).toBeGreaterThan(1);
  });
});
