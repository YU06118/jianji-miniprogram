import { setStorageAdapter, STORAGE_KEYS, readAllAccounts } from '../../utils/storage';
import type { StorageAdapter } from '../../utils/storage';
import {
  buildPresetAccounts,
  ensurePresetAccounts,
  createAccount,
  deleteAccount,
  updateAccount,
  reorderAccounts,
  listAccounts,
} from '../category.service';
import type { Account } from '../../types';

function memoryAdapter(): StorageAdapter {
  const data = new Map<string, string>();
  return {
    getItem: (k) => data.get(k) ?? null,
    setItem: (k, v) => data.set(k, v),
    removeItem: (k) => data.delete(k),
  };
}

describe('category.service', () => {
  let adapter: ReturnType<typeof memoryAdapter>;

  beforeEach(() => {
    adapter = memoryAdapter();
    setStorageAdapter(adapter);
    adapter.setItem(STORAGE_KEYS.accounts, '[]');
  });

  function seedPresets(updatedAt = '2020-01-01T00:00:00.000Z'): Account[] {
    const presets = buildPresetAccounts(updatedAt);
    adapter.setItem(STORAGE_KEYS.accounts, JSON.stringify(presets));
    return presets;
  }

  it('预设 8 项分类，6 支出 2 收入（按 Q7）', () => {
    const presets = buildPresetAccounts();
    expect(presets).toHaveLength(8);
    expect(presets.filter((a) => a.type === 'expense')).toHaveLength(6);
    expect(presets.filter((a) => a.type === 'income')).toHaveLength(2);
    expect(presets.every((a) => a.builtIn)).toBe(true);
  });

  it('Q7 固化名称清单：餐饮/交通/购物/居住/娱乐/医疗（支出）+ 工资/理财（收入）', () => {
    const presets = buildPresetAccounts();
    expect(presets.map((a) => a.name)).toEqual([
      '餐饮',
      '交通',
      '购物',
      '居住',
      '娱乐',
      '医疗',
      '工资',
      '理财',
    ]);
    expect(presets.slice(0, 6).every((a) => a.type === 'expense')).toBe(true);
    expect(presets.slice(6).every((a) => a.type === 'income')).toBe(true);
    expect(presets.every((a) => a.builtIn === true && a.isDeleted === false)).toBe(true);
  });

  it('初始化幂等', () => {
    const first = ensurePresetAccounts();
    const second = ensurePresetAccounts();
    expect(second).toEqual(first);
  });

  it('新增自定义分类并可选删除', () => {
    createAccount({ name: '宠物', type: 'expense', icon: '🐱', color: '#8B7BE8' });
    const custom = listAccounts().find((a) => a.name === '宠物');
    expect(custom?.builtIn).toBe(false);
    expect(deleteAccount(custom!._id)).toBe(true);
    expect(listAccounts().find((a) => a.name === '宠物')).toBeUndefined();
  });

  it('BUG-01 回归：连续删除两条自定义分类，墓碑都保留', () => {
    createAccount({ name: '宠物', type: 'expense', icon: '🐱', color: '#8B7BE8' });
    createAccount({ name: '健身', type: 'expense', icon: '🏋', color: '#8B7BE8' });
    const pets = listAccounts().find((a) => a.name === '宠物')!;
    const gym = listAccounts().find((a) => a.name === '健身')!;
    expect(deleteAccount(pets._id)).toBe(true);
    expect(deleteAccount(gym._id)).toBe(true);
    expect(deleteAccount(pets._id)).toBe(false);
    const stored = JSON.parse(adapter.getItem(STORAGE_KEYS.accounts) ?? '[]') as Array<{
      isDeleted: boolean;
    }>;
    expect(stored.filter((a) => a.isDeleted)).toHaveLength(2);
    expect(listAccounts().some((a) => a.name === '宠物')).toBe(false);
    expect(listAccounts().some((a) => a.name === '健身')).toBe(false);
  });

  it('预设分类拒绝删除', () => {
    const presets = ensurePresetAccounts();
    expect(deleteAccount(presets[0]._id)).toBe(false);
  });

  it('同类型重排写回 sortOrder，跨类型不踩号（P2-7）', () => {
    const presets = seedPresets();
    const expenseIds = presets
      .filter((a) => a.type === 'expense')
      .map((a) => a._id)
      .reverse();
    reorderAccounts(expenseIds);

    expect(listAccounts('expense').map((a) => a.name)).toEqual([
      '医疗',
      '娱乐',
      '居住',
      '购物',
      '交通',
      '餐饮',
    ]);
    expect(listAccounts('income').map((a) => a.name)).toEqual(['工资', '理财']);
    expect(listAccounts().map((a) => a.name)).toEqual([
      '医疗',
      '娱乐',
      '居住',
      '购物',
      '交通',
      '餐饮',
      '工资',
      '理财',
    ]);
  });

  it('重排后全局 sortOrder 唯一且升序', () => {
    const presets = seedPresets();
    reorderAccounts(
      presets
        .filter((a) => a.type === 'income')
        .map((a) => a._id)
        .reverse()
    );
    reorderAccounts(
      presets
        .filter((a) => a.type === 'expense')
        .map((a) => a._id)
        .reverse()
    );

    const orders = listAccounts().map((a) => a.sortOrder);
    expect(new Set(orders).size).toBe(orders.length);
    expect(orders).toEqual([0, 1, 2, 3, 4, 5, 6, 7]);
  });

  it('只有 sortOrder 变化的账号更新 updatedAt（云同步才知道顺序变了）', () => {
    const seeded = seedPresets();
    reorderAccounts(
      seeded
        .filter((a) => a.type === 'expense')
        .map((a) => a._id)
        .reverse()
    );

    const after = new Map(readAllAccounts().map((a) => [a._id, a]));
    const changed = seeded.filter((a) => after.get(a._id)!.sortOrder !== a.sortOrder);
    const untouched = seeded.filter((a) => after.get(a._id)!.sortOrder === a.sortOrder);
    expect(changed.length).toBeGreaterThan(0);
    expect(untouched.length).toBeGreaterThan(0);
    changed.forEach((a) => expect(after.get(a._id)!.updatedAt).not.toBe(a.updatedAt));
    untouched.forEach((a) => expect(after.get(a._id)!.updatedAt).toBe(a.updatedAt));
  });

  it('忽略未知 id 与墓碑 id，不影响未删除账号的顺序', () => {
    const presets = seedPresets();
    const pets = createAccount({ name: '宠物', type: 'expense', icon: '🐱', color: '#8B7BE8' });
    deleteAccount(pets._id);
    const expenseIds = presets.filter((a) => a.type === 'expense').map((a) => a._id);

    reorderAccounts(['ghost-id', pets._id, ...expenseIds]);

    const orders = readAllAccounts()
      .filter((a) => !a.isDeleted)
      .map((a) => a.sortOrder)
      .sort((a, b) => a - b);
    expect(orders).toEqual([0, 1, 2, 3, 4, 5, 6, 7]);
    expect(listAccounts().some((a) => a.name === '宠物')).toBe(false);
  });
});

describe('F10 二级分类', () => {
  let adapter: ReturnType<typeof memoryAdapter>;

  beforeEach(() => {
    adapter = memoryAdapter();
    setStorageAdapter(adapter);
    adapter.setItem(STORAGE_KEYS.accounts, JSON.stringify(buildPresetAccounts()));
  });

  it('创建子分类并归组显示在父分类之后', () => {
    const child = createAccount({
      name: '早餐',
      type: 'expense',
      icon: '🥐',
      color: '#8B7BE8',
      parentId: 'preset-0',
    });
    expect(child.parentId).toBe('preset-0');
    const names = listAccounts('expense').map((a) => a.name);
    expect(names[0]).toBe('餐饮');
    expect(names[1]).toBe('早餐');
  });

  it('拒绝跨类型、三级、不存在或自身的父分类', () => {
    expect(() =>
      createAccount({
        name: '错误',
        type: 'expense',
        icon: 'x',
        color: '#8B7BE8',
        parentId: 'preset-6',
      })
    ).toThrow();
    expect(() =>
      createAccount({
        name: '错误',
        type: 'expense',
        icon: 'x',
        color: '#8B7BE8',
        parentId: 'ghost',
      })
    ).toThrow();
    const child = createAccount({
      name: '早餐',
      type: 'expense',
      icon: '🥐',
      color: '#8B7BE8',
      parentId: 'preset-0',
    });
    expect(() =>
      createAccount({
        name: '三级',
        type: 'expense',
        icon: 'x',
        color: '#8B7BE8',
        parentId: child._id,
      })
    ).toThrow();
    expect(() => updateAccount(child._id, { parentId: child._id })).toThrow();
  });

  it('含子分类的父分类不能删除，也不能再设为二级分类', () => {
    const parent = createAccount({ name: '宠物', type: 'expense', icon: '🐱', color: '#8B7BE8' });
    const child = createAccount({
      name: '猫粮',
      type: 'expense',
      icon: '🐟',
      color: '#8B7BE8',
      parentId: parent._id,
    });
    expect(deleteAccount(parent._id)).toBe(false);
    expect(() => updateAccount(parent._id, { parentId: 'preset-0' })).toThrow();
    expect(deleteAccount(child._id)).toBe(true);
    expect(deleteAccount(parent._id)).toBe(true);
  });
});
