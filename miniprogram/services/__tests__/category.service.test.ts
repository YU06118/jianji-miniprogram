
import { setStorageAdapter, STORAGE_KEYS } from '../../utils/storage';
import type { StorageAdapter } from '../../utils/storage';
import {
  buildPresetAccounts,
  ensurePresetAccounts,
  createAccount,
  updateAccount,
  deleteAccount,
  reorderAccounts,
  listAccounts,
  sanitizeIconImage,
  MAX_ICON_IMAGE_LENGTH,
} from '../category.service';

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
      '餐饮', '交通', '购物', '居住', '娱乐', '医疗', '工资', '理财',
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
    const stored = JSON.parse(adapter.getItem(STORAGE_KEYS.accounts) ?? '[]') as Array<{ isDeleted: boolean }>;
    expect(stored.filter((a) => a.isDeleted)).toHaveLength(2);
    expect(listAccounts().some((a) => a.name === '宠物')).toBe(false);
    expect(listAccounts().some((a) => a.name === '健身')).toBe(false);
  });

  it('预设分类拒绝删除', () => {
    const presets = ensurePresetAccounts();
    expect(deleteAccount(presets[0]._id)).toBe(false);
  });

  it('排序写回 sortOrder', () => {
    const presets = ensurePresetAccounts();
    const reversed = presets.map((a) => a._id).reverse();
    reorderAccounts(reversed);
    expect(listAccounts()[0]._id).toBe(reversed[0]);
  });

  it('图片图标：只接受 png/jpeg dataURL，非法或超长一律清空', () => {
    const png = 'data:image/png;base64,iVBORw0KGgo=';
    expect(sanitizeIconImage(png)).toBe(png);
    expect(sanitizeIconImage('data:image/jpeg;base64,/9j/4AAQ')).toBe(
      'data:image/jpeg;base64,/9j/4AAQ',
    );
    expect(sanitizeIconImage('https://example.com/a.png')).toBe('');
    expect(sanitizeIconImage('data:text/html;base64,PHNjcmlwdD4=')).toBe('');
    expect(sanitizeIconImage(`data:image/png;base64,${'A'.repeat(MAX_ICON_IMAGE_LENGTH)}`)).toBe('');
  });

  it('新增分类可带图片图标，编辑可替换和清除', () => {
    const png = 'data:image/png;base64,iVBORw0KGgo=';
    const account = createAccount({
      name: '宠物',
      type: 'expense',
      icon: '🐱',
      iconImage: png,
      color: '#8B7BE8',
    });
    expect(account.iconImage).toBe(png);
    expect(listAccounts().find((a) => a._id === account._id)?.iconImage).toBe(png);

    const jpeg = 'data:image/jpeg;base64,/9j/4AAQ';
    updateAccount(account._id, { iconImage: jpeg });
    expect(listAccounts().find((a) => a._id === account._id)?.iconImage).toBe(jpeg);

    updateAccount(account._id, { iconImage: '' });
    expect(listAccounts().find((a) => a._id === account._id)?.iconImage).toBe('');
  });

  it('非法图片图标不会写进存储', () => {
    const account = createAccount({
      name: '宠物',
      type: 'expense',
      icon: '🐱',
      iconImage: 'data:text/html;base64,PHNjcmlwdD4=',
      color: '#8B7BE8',
    });
    expect(account.iconImage).toBe('');
    expect(listAccounts().find((a) => a._id === account._id)?.iconImage).toBe('');
  });
});
