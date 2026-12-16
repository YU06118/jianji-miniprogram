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
    parentId: null,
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
  const filtered = type ? all.filter((a) => a.type === type) : all;
  const top = filtered
    .filter((a) => !a.parentId)
    .sort((a, b) => a.sortOrder - b.sortOrder || a._id.localeCompare(b._id));
  const topIds = new Set(top.map((a) => a._id));
  const result: Account[] = [];
  top.forEach((parent) => {
    result.push(parent);
    filtered
      .filter((a) => a.parentId === parent._id)
      .sort((a, b) => a.sortOrder - b.sortOrder || a._id.localeCompare(b._id))
      .forEach((child) => result.push(child));
  });
  filtered
    .filter((a) => a.parentId && !topIds.has(a.parentId))
    .sort((a, b) => a.sortOrder - b.sortOrder || a._id.localeCompare(b._id))
    .forEach((orphan) => result.push(orphan));
  return result;
}

export function hasActiveChildren(parentId: string): boolean {
  return readAllAccounts().some((a) => !a.isDeleted && a.parentId === parentId);
}

function validateParent(all: Account[], parentId: string, type: RecordType, selfId: string): void {
  if (parentId === selfId) throw new Error('父分类不能是自身');
  const parent = all.find((a) => a._id === parentId && !a.isDeleted);
  if (!parent) throw new Error('父分类不存在');
  if (parent.type !== type) throw new Error('父分类类型不一致');
  if (parent.parentId) throw new Error('最多支持两级分类');
}

export function createAccount(input: {
  name: string;
  type: RecordType;
  icon: string;
  color: string;
  parentId?: string | null;
}): Account {
  const all = readAllAccounts();
  const parentId = input.parentId ? input.parentId : null;
  if (parentId) validateParent(all, parentId, input.type, '');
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
    parentId,
    createdAt: now,
    updatedAt: now,
  };
  saveAccounts([...all, account]);
  return account;
}

export function updateAccount(
  id: string,
  patch: Partial<Pick<Account, 'name' | 'icon' | 'color' | 'parentId'>>
): void {
  const all = readAllAccounts();
  const idx = all.findIndex((a) => a._id === id);
  if (idx < 0 || all[idx].isDeleted) return;
  const target = all[idx];
  const nextPatch: Partial<Pick<Account, 'name' | 'icon' | 'color' | 'parentId'>> = { ...patch };
  if (patch.parentId !== undefined) {
    const nextParent = patch.parentId ? patch.parentId : null;
    if (nextParent) {
      validateParent(all, nextParent, target.type, id);
      if (all.some((a) => !a.isDeleted && a.parentId === id)) {
        throw new Error('该分类含有子分类，不能设为二级分类');
      }
    }
    nextPatch.parentId = nextParent;
  }
  all[idx] = { ...target, ...nextPatch, updatedAt: new Date().toISOString() };
  saveAccounts(all);
}

export function deleteAccount(id: string): boolean {
  const all = readAllAccounts();
  const idx = all.findIndex((a) => a._id === id);
  if (idx < 0 || all[idx].builtIn || all[idx].isDeleted) return false;
  if (all.some((a) => !a.isDeleted && a.parentId === id)) return false;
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
