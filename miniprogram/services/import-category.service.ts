import type { BillRecord } from '../types';
import { getSetting, readAllRecords, saveRecords, setSetting } from '../utils/storage';
import { classify, FALLBACK_CATEGORY_ID } from './wechat-import.service';

type ImportedBillRecord = BillRecord & { wechatTxnId?: string };

export const IMPORT_CATEGORY_RULE_VERSION_KEY = 'jj:importCategoryRuleVersion';
export const CURRENT_IMPORT_CATEGORY_RULE_VERSION = 2;

// 旧版规则把大量商户统一落到「购物」。升级后仅对带交易单号的导入记录做一次重分类，
// 不碰手动记账，也不改用户已经手动调整到非「购物」的记录。
export function reclassifyImportedRecordsOnce(nowMs: number = Date.now()): number {
  const applied = getSetting<number>(IMPORT_CATEGORY_RULE_VERSION_KEY, 0);
  if (applied >= CURRENT_IMPORT_CATEGORY_RULE_VERSION) return 0;

  const all = readAllRecords() as ImportedBillRecord[];
  const nowIso = new Date(nowMs).toISOString();
  let changed = 0;
  const next = all.map((record): ImportedBillRecord => {
    if (record.isDeleted || !record.wechatTxnId || record.accountId !== FALLBACK_CATEGORY_ID) {
      return record;
    }
    const nextId = classify('', record.note, record.note, record.type);
    if (nextId === record.accountId) return record;
    changed += 1;
    return { ...record, accountId: nextId, updatedAt: nowIso, updatedAtMs: nowMs };
  });

  if (changed > 0) saveRecords(next);
  setSetting(IMPORT_CATEGORY_RULE_VERSION_KEY, CURRENT_IMPORT_CATEGORY_RULE_VERSION);
  return changed;
}
