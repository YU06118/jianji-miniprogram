import type { Account, RecordType } from '../types';
import { createId } from '../utils/id';
import { loadAccounts, readAllAccounts, saveAccounts } from '../utils/storage';
import {
  TOKEN_ACCENT,
  TOKEN_BRAND,
  TOKEN_INCOME,
  TOKEN_PURPLE_2,
  TOKEN_PURPLE_3,
} from '../utils/tokens';

export const PRESET_ACCOUNTS: ReadonlyArray<{
  name: string;
  type: RecordType;
  icon: string;
  color: string;
}> = [
  { name: '餐饮', type: 'expense', icon: '🍚', color: TOKEN_ACCENT },
  { name: '交通', type: 'expense', icon: '🚌', color: TOKEN_PURPLE_2 },
  { name: '购物', type: 'expense', icon: '🛍', color: TOKEN_PURPLE_3 },
  { name: '居住', type: 'expense', icon: '🏠', color: TOKEN_BRAND },
  { name: '娱乐', type: 'expense', icon: '🎮', color: TOKEN_ACCENT },
  { name: '医疗', type: 'expense', icon: '💊', color: TOKEN_PURPLE_2 },
  { name: '工资', type: 'income', icon: '💰', color: TOKEN_INCOME },
  { name: '理财', type: 'income', icon: '📈', color: TOKEN_INCOME },
];

export function buildPresetAccounts(now: string = new Date().toISOString()): Account[] {
  return PRESET_ACCOUNTS.map((preset, index) => ({
    _id: `preset-${index}`,
    name: preset.name,
    type: preset.type,
    icon: preset.icon,
    color: preset.color,
    sortOrder: index,
    builtIn: true,
    isDeleted: false,
    createdAt: now,
    updatedAt: now,
  }));
}

export function ensurePresetAccounts(): Account[] {
  const existing = loadAccounts();
  if (existing.length > 0) return existing;

  const tombstones = readAllAccounts();
  const presets = buildPresetAccounts();
  saveAccounts([...presets, ...tombstones]);
  return presets;
}

export function listAccounts(type?: RecordType): Account[] {
  const all = loadAccounts();
  return type ? all.filter((a) => a.type === type) : all;
}

export function createAccount(input: {
  name: string;
  type: RecordType;
  icon: string;
  color: string;
}): Account {
  const all = readAllAccounts();
  const activeCount = all.filter((a) => !a.isDeleted).length;
  const now = new Date().toISOString();
  const account: Account = {
    _id: createId('acc'),
    name: input.name.trim(),
    type: input.type,
    icon: input.icon || 'circle',
    color: input.color || TOKEN_ACCENT,
    sortOrder: activeCount,
    builtIn: false,
    isDeleted: false,
    createdAt: now,
    updatedAt: now,
  };
  saveAccounts([...all, account]);
  return account;
}

export function updateAccount(
  id: string,
  patch: Partial<Pick<Account, 'name' | 'icon' | 'color'>>
): void {
  const all = readAllAccounts();
  const idx = all.findIndex((a) => a._id === id);
  if (idx < 0 || all[idx].isDeleted) return;
  all[idx] = { ...all[idx], ...patch, updatedAt: new Date().toISOString() };
  saveAccounts(all);
}

export function deleteAccount(id: string): boolean {
  const all = readAllAccounts();
  const idx = all.findIndex((a) => a._id === id);
  if (idx < 0 || all[idx].builtIn || all[idx].isDeleted) return false;
  all[idx] = { ...all[idx], isDeleted: true, updatedAt: new Date().toISOString() };
  saveAccounts(all);
  return true;
}

const TYPE_ORDER: readonly RecordType[] = ['expense', 'income'];

// 页面只提交当前类型的 id，因此按类型分段重编号：支出占 0..n-1，收入接在后面，
// 保证全局 sortOrder 唯一升序，未提交的类型保持原有相对顺序。
export function reorderAccounts(ids: string[]): void {
  const all = readAllAccounts();
  const orderMap = new Map(ids.map((id, index) => [id, index]));
  const now = new Date().toISOString();
  let cursor = 0;
  TYPE_ORDER.forEach((type) => {
    const active = all.filter((a) => !a.isDeleted && a.type === type);
    const rank = (a: Account): number => orderMap.get(a._id) ?? ids.length + a.sortOrder;
    active
      .sort((a, b) => rank(a) - rank(b) || a.sortOrder - b.sortOrder || a._id.localeCompare(b._id))
      .forEach((a) => {
        const next = cursor;
        cursor += 1;
        if (a.sortOrder === next) return;
        a.sortOrder = next;
        a.updatedAt = now;
      });
  });
  saveAccounts(all);
}
