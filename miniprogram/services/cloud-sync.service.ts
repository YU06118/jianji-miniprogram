
import type { Account, BillRecord, Budget } from '../types';
import { mergeByUpdatedAt, pendingUploads } from './sync-merge.service';
import {
  readAllRecords,
  readAllAccounts,
  loadBudgets,
  saveRecords,
  saveAccounts,
  saveBudgets,
  getSetting,
  setSetting,
} from '../utils/storage';
import { reportError } from '../utils/logger';

const SYNC_ENABLED_KEY = 'cloudSyncEnabled';

export interface SyncStatus {
  enabled: boolean;
  lastSyncAt: number;
  lastError: string;
}

export function isSyncEnabled(): boolean {
  return getSetting<boolean>(SYNC_ENABLED_KEY, false) === true;
}

export function setSyncEnabled(enabled: boolean): void {
  setSetting(SYNC_ENABLED_KEY, enabled);
}

export function getSyncStatus(): SyncStatus {
  return {
    enabled: isSyncEnabled(),
    lastSyncAt: getSetting<number>('cloudSyncLastAt', 0),
    lastError: getSetting<string>('cloudSyncLastError', ''),
  };
}

export interface SyncPayload {
  accounts: Account[];
  records: BillRecord[];
  budgets: Budget[];
}

export function collectLocalPayload(): SyncPayload {
  return {
    accounts: readAllAccounts(),
    records: readAllRecords(),
    budgets: loadBudgets(),
  };
}

export function applyRemotePayload(payload: SyncPayload): void {
  const local = collectLocalPayload();
  const accounts = mergeByUpdatedAt(local.accounts, payload.accounts).merged;
  const records = mergeByUpdatedAt(local.records, payload.records).merged;
  const budgets = mergeByUpdatedAt(local.budgets, payload.budgets).merged;

  saveAccounts(accounts);
  saveRecords(records);
  saveBudgets(budgets);
}

export async function syncOnce(): Promise<boolean> {
  if (!isSyncEnabled()) return false;
  try {
    const local = collectLocalPayload();

    const probeRes = await wx.cloud.callFunction({
      name: 'sync',
      data: { action: 'probe' },
    });
    const probe = probeRes.result as { success: boolean; cursor?: SyncPayload };
    if (!probe?.success || !probe.cursor) {
      throw new Error('拉取远端游标失败');
    }

    const uploads = {
      accounts: pendingUploads(local.accounts, probe.cursor.accounts),
      records: pendingUploads(local.records, probe.cursor.records),
      budgets: pendingUploads(local.budgets, probe.cursor.budgets),
    };

    const res = await wx.cloud.callFunction({
      name: 'sync',
      data: { action: 'sync', payload: uploads },
    });
    const result = res.result as { success: boolean; payload?: SyncPayload };
    if (!result?.success || !result.payload) {
      throw new Error('云端返回失败');
    }
    applyRemotePayload(result.payload);
    setSetting('cloudSyncLastAt', Date.now());
    setSetting('cloudSyncLastError', '');
    return true;
  } catch (error) {
    reportError('cloudSync', error);
    setSetting('cloudSyncLastError', error instanceof Error ? error.message : '同步失败');
    return false; 
  }
}

export function initCloudIfNeeded(): void {
  if (!isSyncEnabled()) return;
  if (!wx.cloud) return;
  try {
    wx.cloud.init({ traceUser: true });
  } catch (error) {
    reportError('cloudInit', error);
  }
}
