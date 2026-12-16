import { CURRENT_SCHEMA_VERSION, migratePayload } from '../migration';

describe('migratePayload', () => {
  it('v0 老数据补齐 v1 字段', () => {
    const old = {
      schemaVersion: 0,
      accounts: [{ _id: 'a1', name: '餐饮' }],
      records: [{ _id: 'r1', amountInCents: 100, date: '2026-01-01' }],
      budgets: [{ _id: 'b1', month: '2026-01', accountId: null }],
    };
    const result = migratePayload(old);
    expect(result.schemaVersion).toBe(CURRENT_SCHEMA_VERSION);
    const account = result.accounts?.[0];
    expect(account?.type).toBe('expense');
    expect(account?.isDeleted).toBe(false);
    const record = result.records?.[0];
    expect(record?.images).toEqual([]);
    expect(typeof record?.createdAtMs).toBe('number');
    expect(typeof record?.updatedAtMs).toBe('number');
  });

  it('不丢已有字段（含自定义扩展字段）', () => {
    const old = {
      schemaVersion: 0,
      accounts: [{ _id: 'a1', name: '餐饮', customField: 'keep-me' }],
      records: [],
      budgets: [],
    };
    const result = migratePayload(old);
    expect((result.accounts?.[0] as { customField?: string }).customField).toBe('keep-me');
  });

  it('幂等：连续两次迁移结果等价', () => {
    const input = {
      accounts: [{ _id: 'a1', name: '餐饮' }],
      records: [{ _id: 'r1', amountInCents: 100, date: '2026-01-01' }],
    };
    const first = migratePayload(input);
    const second = migratePayload(first);
    expect(second).toEqual(first);
  });

  it('已是目标版本时不重复补字段', () => {
    const input = {
      schemaVersion: CURRENT_SCHEMA_VERSION,
      accounts: [{ _id: 'a1', name: '餐饮' }],
    };
    const result = migratePayload(input);
    expect(result.accounts).toEqual(input.accounts);
  });

  it('遇到更高版本数据原样保留，避免丢字段', () => {
    const future = { schemaVersion: 99, unknownField: 'keep' };
    const result = migratePayload(future);
    expect(result).toEqual(future);
  });

  it('v1 老预算补齐墓碑与毫秒时间戳（v2）', () => {
    const old = {
      schemaVersion: 1,
      accounts: [],
      records: [],
      budgets: [
        {
          _id: 'b1',
          month: '2026-01',
          accountId: null,
          amountInCents: 100000,
          createdAt: '2026-01-01T00:00:00.000Z',
          updatedAt: '2026-01-02T00:00:00.000Z',
        },
      ],
    };
    const result = migratePayload(old);
    expect(result.schemaVersion).toBe(CURRENT_SCHEMA_VERSION);
    const budget = result.budgets?.[0];
    expect(budget?.isDeleted).toBe(false);
    expect(budget?.createdAtMs).toBe(Date.parse('2026-01-01T00:00:00.000Z'));
    expect(budget?.updatedAtMs).toBe(Date.parse('2026-01-02T00:00:00.000Z'));
    expect(budget?.amountInCents).toBe(100000);
  });

  it('v1 已打墓碑的预算迁移后仍为墓碑', () => {
    const old = {
      schemaVersion: 1,
      budgets: [
        {
          _id: 'b1',
          month: '2026-01',
          accountId: null,
          amountInCents: 100000,
          isDeleted: true,
          updatedAtMs: 1767225600000,
        },
      ],
    };
    const budget = migratePayload(old).budgets?.[0];
    expect(budget?.isDeleted).toBe(true);
    expect(budget?.updatedAtMs).toBe(1767225600000);
  });

  it('v2 迁移幂等：连续两次迁移预算等价', () => {
    const once = migratePayload({
      schemaVersion: 1,
      budgets: [{ _id: 'b1', month: '2026-01', amountInCents: 1 }],
    });
    const twice = migratePayload(once);
    expect(twice.budgets).toEqual(once.budgets);
  });

  it('v3 迁移补 parentId、tags 并归一周期规则', () => {
    const result = migratePayload({
      schemaVersion: 2,
      accounts: [{ _id: 'a1', name: '餐饮', type: 'expense' }],
      records: [{ _id: 'r1', amountInCents: 100, date: '2026-01-01', tags: [' 吃饭 ', '吃饭'] }],
      recurring: [{ _id: 'rc1', amountInCents: 1000, dayOfMonth: 99, startMonth: '2026-01' }],
    });
    expect(result.schemaVersion).toBe(CURRENT_SCHEMA_VERSION);
    expect(result.accounts?.[0].parentId).toBeNull();
    expect(result.records?.[0].tags).toEqual(['吃饭']);
    expect(result.recurring?.[0].dayOfMonth).toBe(31);
    expect(result.recurring?.[0].enabled).toBe(true);
    expect(result.recurring?.[0].isDeleted).toBe(false);
    const twice = migratePayload(result);
    expect(twice).toEqual(result);
  });
});
