import type { Account, BillRecord, Budget, RecurringRule } from '../types';
import {
  readAllRecords,
  readAllAccounts,
  readAllBudgets,
  readAllRecurring,
  saveRecords,
  saveAccounts,
  saveBudgets,
  saveRecurring,
  getSetting,
  setSetting,
  STORAGE_KEYS,
  MAX_RECORDS_BYTES,
} from '../utils/storage';
import { isValidDocId, mergeByUpdatedAt, pendingUploads, stripOwner } from './sync-merge.service';
import type { Syncable } from './sync-merge.service';
import { utf8ByteLength } from '../utils/utf8';

const SYNC_ENABLED_KEY = 'cloudSyncEnabled';
const LAST_AT_KEY = 'cloudSyncLastAt';
const LAST_ERROR_KEY = 'cloudSyncLastError';
const LAST_WARN_KEY = 'cloudSyncLastWarn';
const LAST_AUTO_ATTEMPT_KEY = 'cloudSyncLastAutoAttemptAt';

export const AUTO_SYNC_MIN_INTERVAL_MS = 10 * 60 * 1000;

// 账本超过 1MB 时分片存储，上限提升到 10MB；其他单 key 仍受微信 1MB 限制
const SINGLE_KEY_LIMIT_BYTES = 1024 * 1024;
const SINGLE_KEY_WARN_BYTES = Math.floor(SINGLE_KEY_LIMIT_BYTES * 0.9);
const RECORDS_WARN_BYTES = Math.floor(MAX_RECORDS_BYTES * 0.9);

const CODE_HINT: Record<string, string> = {
  unauthorized: '云函数拿不到用户身份，请确认小程序 AppID 与云开发环境已绑定',
  unknown_action: '云端云函数版本过旧，请重新上传部署 cloudfunctions/sync',
  collection_missing: '请在云开发控制台创建 accounts / records / budgets / recurring 四个集合',
  bad_payload: '上传数据结构不正确，请关闭云同步后重新开启',
  db_error: '云端数据库操作失败，请稍后重试',
  timeout: '调用超时，请检查网络或云开发资源配额',
  network: '无法连接云开发，请检查网络后重试',
  empty_result: '云端未返回数据，请重新部署 sync 云函数',
  cloud_init: '云开发初始化失败，请确认已开通云开发',
  storage_limit: '本地账本已超 10MB 上限，或单项数据超过 1MB，请导出备份后清理历史记录',
  storage_quota: '本地存储空间不足，请清理后重试',
  local: '客户端异常',
};

class SyncFailure extends Error {
  readonly code: string;

  constructor(code: string, message: string) {
    super(message);
    this.code = code;
    this.name = 'SyncFailure';
  }
}

interface SyncReportBucket {
  accepted: number;
  rejected: number;
  invalidId: number;
  failed: number;
}

interface CloudSyncResponse {
  success?: boolean;
  code?: string;
  message?: string;
  error?: string;
  cursor?: unknown;
  payload?: unknown;
  report?: Record<string, SyncReportBucket>;
  rejected?: string[];
  invalidId?: string[];
  failed?: string[];
}

export interface SyncStatus {
  enabled: boolean;
  lastSyncAt: number;
  lastError: string;
  lastWarn: string;
}

export interface SyncPayload {
  accounts: Account[];
  records: BillRecord[];
  budgets: Budget[];
  recurring: RecurringRule[];
}

export interface SyncOutcome {
  ok: boolean;
  partial: boolean;
  message: string;
}

export interface ApplyResult {
  warn: string;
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
    lastSyncAt: getSetting<number>(LAST_AT_KEY, 0),
    lastError: getSetting<string>(LAST_ERROR_KEY, ''),
    lastWarn: getSetting<string>(LAST_WARN_KEY, ''),
  };
}

// 预算必须同步墓碑，否则删除后云端旧预算会合并回来（P1-9）
export function collectLocalPayload(): SyncPayload {
  return {
    accounts: stripOwner(readAllAccounts()),
    records: stripOwner(readAllRecords()),
    budgets: stripOwner(readAllBudgets()),
    recurring: stripOwner(readAllRecurring()),
  };
}

function errorText(error: unknown): string {
  if (error instanceof Error) return error.message;
  if (typeof error === 'string') return error;
  if (error && typeof error === 'object' && 'errMsg' in error) {
    const message = (error as { errMsg?: unknown }).errMsg;
    if (typeof message === 'string') return message;
  }
  return '';
}

// 把「机器码 + 服务端原文」拼成用户能自助排查的一句话
function humanize(code: string, detail: string): string {
  const body = detail.trim().length > 0 ? detail.trim() : '同步失败';
  const hint = CODE_HINT[code] ?? '';
  return hint.length > 0 ? `${body}（${code}：${hint}）` : `${body}（${code}）`;
}

function failureOf(response: CloudSyncResponse): SyncFailure {
  const code =
    typeof response.code === 'string' && response.code.length > 0 ? response.code : 'db_error';
  const message =
    typeof response.message === 'string' && response.message.length > 0
      ? response.message
      : typeof response.error === 'string'
        ? response.error
        : '';
  return new SyncFailure(code, message);
}

function classifyCallError(error: unknown): SyncFailure {
  const text = errorText(error);
  const code = /timeout|超时|timed?\s*out/i.test(text) ? 'timeout' : 'network';
  return new SyncFailure(code, text.length > 0 ? text : '云函数调用失败');
}

function asArray<T>(value: unknown): T[] {
  return Array.isArray(value) ? (value as T[]) : [];
}

// 云端结构不可信：数组字段逐个兜底，避免脏回执把本地 storage 写成非数组
function normalizePayload(raw: unknown): SyncPayload {
  const source = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  return {
    accounts: asArray<Account>(source.accounts),
    records: asArray<BillRecord>(source.records),
    budgets: asArray<Budget>(source.budgets),
    recurring: asArray<RecurringRule>(source.recurring),
  };
}

function plannedBytes(label: string, value: unknown, limitBytes: number): number {
  const text = JSON.stringify(value);
  const bytes = utf8ByteLength(typeof text === 'string' ? text : '');
  if (bytes >= limitBytes) {
    const mb = (bytes / 1024 / 1024).toFixed(2);
    const limitMb = Math.round(limitBytes / 1024 / 1024);
    throw new SyncFailure(
      'storage_limit',
      `${label} 写回需要约 ${mb}MB，超过 ${limitMb}MB 上限，已中止写回（云端数据仍保留）`
    );
  }
  return bytes;
}

export function applyRemotePayload(payload: SyncPayload): ApplyResult {
  const local = collectLocalPayload();
  const accounts = mergeByUpdatedAt(local.accounts, stripOwner(payload.accounts)).merged;
  const records = mergeByUpdatedAt(local.records, stripOwner(payload.records)).merged;
  const budgets = mergeByUpdatedAt(local.budgets, stripOwner(payload.budgets)).merged;
  const recurring = mergeByUpdatedAt(local.recurring, stripOwner(payload.recurring)).merged;

  // 先全部估算再写，避免超限时只写进去一半
  const recordBytes = plannedBytes(STORAGE_KEYS.records, records, MAX_RECORDS_BYTES);
  const otherSizes = [
    plannedBytes(STORAGE_KEYS.accounts, accounts, SINGLE_KEY_LIMIT_BYTES),
    plannedBytes(STORAGE_KEYS.budgets, budgets, SINGLE_KEY_LIMIT_BYTES),
    plannedBytes(STORAGE_KEYS.recurring, recurring, SINGLE_KEY_LIMIT_BYTES),
  ];

  try {
    saveAccounts(accounts);
    saveRecords(records);
    saveBudgets(budgets);
    saveRecurring(recurring);
  } catch (error) {
    // 写回失败时尽量把已写入的账本/账户等恢复到合并前，避免半套云端数据；
    // 逐项恢复，避免前一项恢复抛错导致后面的字段没有回滚。
    const failedRestore: string[] = [];
    const restore = (label: string, fn: () => void): void => {
      try {
        fn();
      } catch {
        failedRestore.push(label);
      }
    };
    restore('账本', () => saveRecords(local.records));
    restore('账户', () => saveAccounts(local.accounts));
    restore('预算', () => saveBudgets(local.budgets));
    restore('周期规则', () => saveRecurring(local.recurring));
    const rollbackSuffix =
      failedRestore.length > 0 ? `；回滚未完成：${failedRestore.join('、')}` : '';
    throw new SyncFailure(
      'storage_quota',
      `写回本地存储失败：${errorText(error)}${rollbackSuffix}`
    );
  }

  const warns: string[] = [];
  if (recordBytes >= RECORDS_WARN_BYTES) {
    warns.push(
      `本地记录已占用约 ${(recordBytes / 1024 / 1024).toFixed(2)}MB，接近账本 10MB 上限，建议导出备份后清理历史记录`
    );
  }
  if (otherSizes.some((size) => size >= SINGLE_KEY_WARN_BYTES)) {
    warns.push('本地其他数据接近单 key 1MB 上限，建议导出备份后清理历史记录');
  }
  return { warn: warns.join('；') };
}

function safeSetSetting<T>(key: string, value: T): void {
  try {
    setSetting(key, value);
  } catch (error) {
    // 账本写满等场景下状态设置失败不能反过来让同步 Promise 拒绝或页面卡住
    console.error('[JJ][cloudSync] setting write failed', key, errorText(error));
  }
}

function pickUploadable<T extends Syncable>(items: T[]): { items: T[]; skipped: number } {
  const valid: T[] = [];
  let skipped = 0;
  items.forEach((item) => {
    if (isValidDocId(item._id)) valid.push(item);
    else skipped += 1;
  });
  return { items: valid, skipped };
}

async function callCloud(data: Record<string, unknown>): Promise<CloudSyncResponse> {
  let raw: unknown;
  try {
    raw = await wx.cloud.callFunction({ name: 'sync', data });
  } catch (error) {
    throw classifyCallError(error);
  }
  const result =
    raw && typeof raw === 'object' && 'result' in raw
      ? (raw as { result?: unknown }).result
      : undefined;
  if (!result || typeof result !== 'object')
    throw new SyncFailure('empty_result', '云端未返回数据');
  return result as CloudSyncResponse;
}

export async function syncOnce(): Promise<SyncOutcome> {
  if (inFlight) return inFlight;
  const task = runSyncOnce().finally(() => {
    if (inFlight === task) inFlight = null;
  });
  inFlight = task;
  return task;
}

let inFlight: Promise<SyncOutcome> | null = null;

async function runSyncOnce(): Promise<SyncOutcome> {
  if (!isSyncEnabled()) return { ok: false, partial: false, message: '云同步未开启' };
  try {
    if (!initCloudIfNeeded()) throw new SyncFailure('cloud_init', '云开发未初始化');

    const local = collectLocalPayload();
    const probe = await callCloud({ action: 'probe' });
    if (probe.success !== true) throw failureOf(probe);
    const cursor = normalizePayload(probe.cursor);

    const accounts = pickUploadable(pendingUploads(local.accounts, cursor.accounts));
    const records = pickUploadable(pendingUploads(local.records, cursor.records));
    const budgets = pickUploadable(pendingUploads(local.budgets, cursor.budgets));
    const recurring = pickUploadable(pendingUploads(local.recurring, cursor.recurring));
    const skipped = accounts.skipped + records.skipped + budgets.skipped + recurring.skipped;

    const response = await callCloud({
      action: 'sync',
      payload: {
        accounts: accounts.items,
        records: records.items,
        budgets: budgets.items,
        recurring: recurring.items,
      },
    });
    if (response.success !== true) throw failureOf(response);
    if (!response.payload || typeof response.payload !== 'object') {
      throw new SyncFailure('empty_result', '云端未回传合并结果');
    }

    const applied = applyRemotePayload(normalizePayload(response.payload));
    const buckets = response.report ? Object.values(response.report) : [];
    const accepted = buckets.reduce(
      (sum: number, bucket: SyncReportBucket) => sum + bucket.accepted,
      0
    );
    const rejected = (response.rejected ?? []).length + (response.invalidId ?? []).length;
    const failed = (response.failed ?? []).length;

    safeSetSetting(LAST_AT_KEY, Date.now());
    safeSetSetting(LAST_ERROR_KEY, '');
    safeSetSetting(LAST_WARN_KEY, '');

    const problems: string[] = [];
    if (failed > 0) problems.push(`${failed} 条写入云端失败`);
    if (rejected > 0) problems.push(`${rejected} 条被云端拒绝（_id 非法或归属其他账号）`);

    const warns: string[] = [];
    if (skipped > 0) warns.push(`本地 ${skipped} 条记录缺少有效 _id，已跳过上传`);
    if (applied.warn.length > 0) warns.push(applied.warn);

    if (problems.length > 0) {
      const head = buckets.length > 0 ? [`成功 ${accepted} 条`] : [];
      const message = `部分同步：${[...head, ...problems].join('，')}`;
      safeSetSetting(LAST_ERROR_KEY, message);
      return { ok: true, partial: true, message };
    }
    if (warns.length > 0) {
      const message = warns.join('；');
      safeSetSetting(LAST_WARN_KEY, message);
      return { ok: true, partial: true, message };
    }
    return { ok: true, partial: false, message: '同步完成' };
  } catch (error) {
    const failure =
      error instanceof SyncFailure ? error : new SyncFailure('local', errorText(error));
    console.error('[JJ][cloudSync]', failure.code, failure.message);
    const message = humanize(failure.code, failure.message);
    safeSetSetting(LAST_ERROR_KEY, message);
    safeSetSetting(LAST_WARN_KEY, '');
    return { ok: false, partial: false, message };
  }
}

export async function autoSyncIfDue(
  minIntervalMs: number = AUTO_SYNC_MIN_INTERVAL_MS
): Promise<SyncOutcome | null> {
  if (!isSyncEnabled()) return null;
  const now = Date.now();
  const lastSyncAt = getSetting<number>(LAST_AT_KEY, 0);
  if (lastSyncAt > 0 && now - lastSyncAt < minIntervalMs) return null;
  const lastAttempt = getSetting<number>(LAST_AUTO_ATTEMPT_KEY, 0);
  if (lastAttempt > 0 && now - lastAttempt < minIntervalMs) return null;
  safeSetSetting(LAST_AUTO_ATTEMPT_KEY, now);
  return syncOnce();
}

let cloudReady = false;

export function initCloudIfNeeded(): boolean {
  if (typeof wx === 'undefined' || !wx.cloud) {
    console.error('[JJ][cloudInit] wx.cloud 不可用');
    return false;
  }
  if (cloudReady) return true;
  if (!isSyncEnabled()) return false;
  try {
    wx.cloud.init({ traceUser: true });
    cloudReady = true;
  } catch (error) {
    console.error('[JJ][cloudInit]', errorText(error));
    return false;
  }
  return cloudReady;
}
