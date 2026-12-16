import { buildExportPayload, validateImport } from './import.service';
import {
  CURRENT_SCHEMA_VERSION,
  migratePayload,
  normalizeBudgets,
  normalizeRecurringRules,
} from '../utils/migration';
import {
  readAllRecords,
  readAllAccounts,
  readAllBudgets,
  readAllRecurring,
  saveRecords,
  saveAccounts,
  saveBudgets,
  saveRecurring,
} from '../utils/storage';
import { reportError } from '../utils/logger';
import { normalizeTags } from '../utils/tags';

export function exportFileName(): string {
  const d = new Date();
  const pad = (n: number): string => String(n).padStart(2, '0');
  return `简记备份-${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}.json`;
}

export function buildExportFromStorage(): ReturnType<typeof buildExportPayload> {
  return buildExportPayload(
    readAllAccounts(),
    readAllRecords(),
    readAllBudgets(),
    CURRENT_SCHEMA_VERSION,
    readAllRecurring()
  );
}

export function writeExportFile(): string {
  const fs = wx.getFileSystemManager();
  const filePath = `${wx.env.USER_DATA_PATH}/${exportFileName()}`;
  fs.writeFileSync(filePath, JSON.stringify(buildExportFromStorage(), null, 2), 'utf8');
  return filePath;
}

export type ShareFailReason = 'success' | 'cancel' | 'unsupported' | 'invalid-path' | 'unknown';

export interface ShareResult {
  ok: boolean;
  reason: ShareFailReason;
  filePath: string;

  errMsg: string;
}

export function classifyShareError(errMsg: string): ShareFailReason {
  const msg = errMsg.toLowerCase();
  if (msg.includes('cancel')) return 'cancel';
  if (
    msg.includes('not supported') ||
    msg.includes('notsupported') ||
    msg.includes('can only be invoked by user tap gesture') ||
    (msg.includes('sharefilemessage') && msg.includes('permission'))
  ) {
    return 'unsupported';
  }
  if (
    msg.includes('file not exist') ||
    msg.includes('filenotfound') ||
    msg.includes('no such file') ||
    msg.includes('invalid path')
  ) {
    return 'invalid-path';
  }
  return 'unknown';
}

export function shareExportFile(filePath: string, fileName: string): Promise<ShareResult> {
  return new Promise<ShareResult>((resolve) => {
    wx.shareFileMessage({
      filePath,
      fileName,
      success: () => resolve({ ok: true, reason: 'success', filePath, errMsg: '' }),
      fail: (err) => {
        const errMsg = typeof err?.errMsg === 'string' ? err.errMsg : String(err ?? '');

        console.error('[JJ] shareFileMessage fail', errMsg);
        resolve({
          ok: false,
          reason: classifyShareError(errMsg),
          filePath,
          errMsg,
        });
      },
    });
  });
}

export function copyExportJsonToClipboard(): Promise<boolean> {
  return new Promise<boolean>((resolve) => {
    const data = JSON.stringify(buildExportFromStorage(), null, 2);
    wx.setClipboardData({
      data,
      success: () => resolve(true),
      fail: (err) => {
        console.error('[JJ] setClipboardData fail', String(err?.errMsg ?? err));
        resolve(false);
      },
    });
  });
}

export function readImportFile(filePath: string): ReturnType<typeof validateImport> {
  try {
    const text = wx.getFileSystemManager().readFileSync(filePath, 'utf8') as string;
    const parsed: unknown = JSON.parse(text);
    const migrated = migratePayload(parsed as Parameters<typeof migratePayload>[0]);
    return validateImport(migrated);
  } catch (error) {
    reportError('readImportFile', error);
    return {
      valid: false,
      errors: ['文件读取或解析失败'],
      accounts: [],
      records: [],
      budgets: [],
      recurring: [],
    };
  }
}

export function applyImport(result: ReturnType<typeof validateImport>): boolean {
  if (!result.valid) return false;

  const backup = {
    accounts: readAllAccounts(),
    records: readAllRecords(),
    budgets: readAllBudgets(),
    recurring: readAllRecurring(),
  };
  try {
    saveAccounts(result.accounts);
    saveRecords(
      result.records.map((r) => ({
        ...r,
        tags: normalizeTags(r.tags),
      }))
    );
    // 旧备份可能没有墓碑字段，落盘前补齐，避免读回时被当成硬删除
    saveBudgets(normalizeBudgets(result.budgets));
    saveRecurring(normalizeRecurringRules(result.recurring ?? []));
    return true;
  } catch (error) {
    reportError('applyImport', error);

    saveAccounts(backup.accounts);
    saveRecords(backup.records);
    saveBudgets(backup.budgets);
    saveRecurring(backup.recurring);
    return false;
  }
}

export function chooseImportFile(): Promise<string | null> {
  return new Promise<string | null>((resolve) => {
    wx.chooseMessageFile({
      count: 1,
      type: 'file',
      extension: ['json'],
      success: (res) => resolve(res.tempFiles[0]?.path ?? null),
      fail: (err) => {
        reportError('chooseMessageFile', err);
        resolve(null);
      },
    });
  });
}
