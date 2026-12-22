import type { BillRecord, CompatInfo } from '../../types';
import {
  writeExportFile,
  shareExportFile,
  copyExportJsonToClipboard,
  chooseImportFile,
  readImportFile,
  applyImport,
  exportFileName,
} from '../../services/data-io.service';
import type { ShareResult } from '../../services/data-io.service';
import type { ImportValidateResult } from '../../services/import.service';
import {
  ErrorCode,
  FAILURE_COPY,
  applyWechatImport,
  normalizeMerchant,
  bucketKey,
} from '../../services/wechat-import.service';
import type { PreviewResult, Candidate } from '../../services/wechat-import.service';
import {
  classifyBillExtension,
  decodeCsvBytes,
  getBillFileExtension,
  isBillFileTooLarge,
  previewBillBytes,
  previewCsvText,
  resolveEmptyPreviewMessage,
  wouldExceedStorage,
} from '../../services/bill-import.service';
import type { BillPreviewOutcome, BillPreviewContext } from '../../services/bill-import.service';
import { EXCEL_COLUMN_MAPPINGS_KEY } from '../../services/generic-import.service';
import type {
  GenericColumnMapping,
  GenericMappingCandidate,
} from '../../services/generic-import.service';
import { readAllRecords, readAllAccounts, loadBudgets, saveRecords } from '../../utils/storage';
import { createId } from '../../utils/id';
import { getThemeBootstrap } from '../../utils/nav';
import { playPageEnter } from '../../utils/page-transition';
import { showErrorToast, showSuccessToast, reportError } from '../../utils/logger';

let isImporting = false;

type ImportedRecord = BillRecord & {
  wechatTxnId?: string;
  originalCents?: number;
};

type PreviewSummary = Omit<PreviewResult, 'rows'>;

interface MapRow {
  field: 'date' | 'amount' | 'direction' | 'merchant' | 'category' | 'txnId';
  label: string;
  options: string[];
  value: number;
}

interface ImportBases {
  existingTxnIds: Set<string>;
  existingBuckets: Map<string, number>;
}

function buildDedupeBases(records: readonly BillRecord[]): ImportBases {
  const txnIds = new Set<string>();
  const buckets = new Map<string, number>();
  for (const record of records) {
    if (record.isDeleted) continue;
    const extra = record as ImportedRecord;
    if (extra.wechatTxnId) txnIds.add(extra.wechatTxnId);
    const key = bucketKey({
      date: record.date,
      amountCentsOriginal: extra.originalCents ?? record.amountInCents,
      merchant: normalizeMerchant(record.note),
      categoryId: record.accountId,
    });
    buckets.set(key, (buckets.get(key) ?? 0) + 1);
  }
  return { existingTxnIds: txnIds, existingBuckets: buckets };
}

const MAPPING_FIELDS = [
  'date',
  'amount',
  'direction',
  'merchant',
  'category',
  'note',
  'product',
  'type',
  'txnId',
] as const;

function isValidMapping(value: unknown): value is GenericColumnMapping {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const record = value as Record<string, unknown>;
  return MAPPING_FIELDS.every((field) => typeof record[field] === 'number');
}

function readSavedMappings(): Record<string, GenericColumnMapping> {
  try {
    const raw = wx.getStorageSync(EXCEL_COLUMN_MAPPINGS_KEY);
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
    const saved: Record<string, GenericColumnMapping> = {};
    for (const [signature, value] of Object.entries(raw as Record<string, unknown>)) {
      if (isValidMapping(value)) saved[signature] = value;
    }
    return saved;
  } catch {
    return {};
  }
}

function readFileBytes(filePath: string): Promise<Uint8Array> {
  return new Promise<Uint8Array>((resolve, reject) => {
    wx.getFileSystemManager().readFile({
      filePath,
      success: (res) => resolve(new Uint8Array(res.data as ArrayBuffer)),
      fail: (err) => reject(err),
    });
  });
}

function chooseBillFile(): Promise<{ path: string; name: string; size: number } | null> {
  return new Promise((resolve) => {
    wx.chooseMessageFile({
      count: 1,
      type: 'file',
      extension: ['csv', 'xlsx', 'xls', 'pdf'],
      success: (res) => {
        const file = res.tempFiles[0];
        resolve(file ? { path: file.path, name: file.name, size: file.size ?? 0 } : null);
      },
      fail: (err) => {
        const msg = typeof err?.errMsg === 'string' ? err.errMsg : '';
        if (!msg.toLowerCase().includes('cancel')) reportError('chooseBillFile', err);
        resolve(null);
      },
    });
  });
}

Page({
  data: {
    compat: null as CompatInfo | null,
    navSafeTop: 0,
    pageEnterSeq: 0,
    recordCount: 0,
    accountCount: 0,
    budgetCount: 0,

    coverShow: false,
    coverRecordCount: 0,
    coverAccountCount: 0,

    mergeShow: false,
    preview: null as PreviewSummary | null,
    previewTitle: '微信账单',
    expanded: false,
    pasteText: '',
    importing: false,

    mapShow: false,
    mapRows: [] as MapRow[],
  },

  onLoad(): void {
    this.setData(getThemeBootstrap());
    playPageEnter(this);
  },

  onShow(): void {
    this.refreshCounts();
  },

  refreshCounts(): void {
    const records = readAllRecords();
    this.setData({
      recordCount: records.filter((r) => !r.isDeleted).length,
      accountCount: readAllAccounts().filter((a) => !a.isDeleted).length,
      budgetCount: loadBudgets().length,
    });
  },

  async onExport(): Promise<void> {
    let filePath: string;
    try {
      filePath = writeExportFile();
    } catch (error) {
      showErrorToast(`导出失败：${error instanceof Error ? error.message : '本地文件写入失败'}`);
      return;
    }
    const result = await shareExportFile(filePath, exportFileName());
    if (result.ok) {
      showSuccessToast('备份文件已分享');
      return;
    }
    if (result.reason === 'cancel') {
      showSuccessToast('已取消分享，文件已保存到本地');
      return;
    }
    await this.showExportFallback(result);
  },

  async showExportFallback(result: ShareResult): Promise<void> {
    const reasonText =
      result.reason === 'unsupported'
        ? '当前环境不支持直接分享'
        : result.reason === 'invalid-path'
          ? '文件路径不合法，无法分享'
          : '分享未完成';
    const confirmed = await new Promise<boolean>((resolve) => {
      wx.showModal({
        title: '备份已保存到本地',
        content: `${reasonText}。文件路径：${result.filePath}\n可从聊天文件或文件管理器取回；也可复制 JSON 到剪贴板。`,
        confirmText: '复制 JSON',
        cancelText: '知道了',
        success: (res) => resolve(res.confirm),
        fail: () => resolve(false),
      });
    });
    if (!confirmed) return;
    const ok = await copyExportJsonToClipboard();
    if (!ok) showErrorToast('复制失败，请手动复制弹窗中的文件路径');
  },

  async onImport(): Promise<void> {
    if (isImporting) return;
    const path = await chooseImportFile();
    if (!path) return;
    const result = readImportFile(path);
    if (!result.valid) {
      showErrorToast(`文件校验失败：${result.errors[0] ?? '格式非法'}`);
      return;
    }
    this.pendingCoverImport = result;
    this.setData({
      coverShow: true,
      coverRecordCount: result.records.length,
      coverAccountCount: result.accounts.length,
    });
  },

  pendingCoverImport: null as ImportValidateResult | null,
  pendingPreviewRows: [] as readonly Candidate[],
  pendingBill: null as { fileName: string; bytes: Uint8Array; ctx: BillPreviewContext } | null,
  pendingCandidate: null as GenericMappingCandidate | null,

  onCoverCancel(): void {
    this.pendingCoverImport = null;
    this.setData({ coverShow: false });
  },

  onCoverConfirm(): void {
    const pending = this.pendingCoverImport;
    if (!pending) return;
    isImporting = true;
    try {
      if (applyImport(pending)) {
        showSuccessToast('导入成功');
        this.refreshCounts();
      } else {
        showErrorToast('导入失败，数据已回滚');
      }
    } finally {
      this.pendingCoverImport = null;
      this.setData({ coverShow: false });
      isImporting = false;
    }
  },

  async onImportWechat(): Promise<void> {
    if (isImporting) return;
    const picked = await chooseBillFile();
    if (!picked) return;
    const bad = classifyBillExtension(picked.name);
    if (bad) {
      showErrorToast(FAILURE_COPY[bad]);
      return;
    }
    if (isBillFileTooLarge(picked.size)) {
      showErrorToast(FAILURE_COPY[ErrorCode.FILE_TOO_LARGE]);
      return;
    }
    try {
      const bytes = await readFileBytes(picked.path);
      if (isBillFileTooLarge(bytes.length)) {
        showErrorToast(FAILURE_COPY[ErrorCode.FILE_TOO_LARGE]);
        return;
      }
      const ext = getBillFileExtension(picked.name);
      if (ext === 'csv') {
        const bases = buildDedupeBases(readAllRecords());
        const text = decodeCsvBytes(bytes);
        this.showPreviewOutcome(previewCsvText(text, bases, false), false);
      } else {
        const ctx = this.buildPreviewContext();
        this.pendingBill = { fileName: picked.name, bytes, ctx };
        this.showPreviewOutcome(previewBillBytes(picked.name, bytes, ctx), false);
      }
    } catch (error) {
      const message = error instanceof Error && error.message ? error.message : '';
      if (message) {
        showErrorToast(message);
      } else {
        reportError('readBillFile', error, FAILURE_COPY[ErrorCode.PARSE_ABORTED]);
      }
    }
  },

  onPasteInput(event: { detail: { value: string } }): void {
    this.setData({ pasteText: event.detail.value });
  },

  async onFillClipboard(): Promise<void> {
    try {
      const res = await new Promise<{ data: string }>((resolve, reject) => {
        wx.getClipboardData({ success: resolve, fail: reject });
      });
      this.setData({ pasteText: res.data });
    } catch (error) {
      reportError('getClipboardData', error, '剪贴板读取失败');
    }
  },

  onPreviewPaste(): void {
    const text = this.data.pasteText;
    if (!text.trim()) {
      showErrorToast(FAILURE_COPY[ErrorCode.NO_FILE]);
      return;
    }
    this.showPreview(text, true);
  },

  showPreview(text: string, fromPaste: boolean): void {
    const bases = buildDedupeBases(readAllRecords());
    this.showPreviewOutcome(previewCsvText(text, bases, fromPaste), fromPaste);
  },

  showPreviewOutcome(outcome: BillPreviewOutcome, fromPaste: boolean): void {
    this.pendingPreviewRows = [];
    if (!outcome.ok || !outcome.preview) {
      if (!fromPaste && outcome.mapping) {
        this.openMappingPanel(outcome.mapping);
        return;
      }
      const code = outcome.code ?? ErrorCode.HEADER_UNRECOGNIZED;
      if (fromPaste && code === ErrorCode.HEADER_UNRECOGNIZED) {
        showErrorToast(FAILURE_COPY[ErrorCode.CONTENT_INCOMPLETE]);
      } else {
        showErrorToast(FAILURE_COPY[code]);
      }
      return;
    }
    const preview = outcome.preview;
    if (preview.added === 0) {
      showErrorToast(resolveEmptyPreviewMessage(preview));
      return;
    }
    const { rows, ...summary } = preview;
    this.pendingPreviewRows = rows;
    this.setData({
      mergeShow: true,
      preview: summary,
      previewTitle: preview.monthRange
        ? `${outcome.sourceLabel} ${preview.monthRange}`
        : outcome.sourceLabel,
      expanded: false,
    });
  },

  onToggleExpand(): void {
    this.setData({ expanded: !this.data.expanded });
  },

  onMergeCancel(): void {
    this.pendingPreviewRows = [];
    this.setData({ mergeShow: false, preview: null });
  },

  buildPreviewContext(): BillPreviewContext {
    const bases = buildDedupeBases(readAllRecords());
    const categories = readAllAccounts()
      .filter((account) => !account.isDeleted)
      .map((account) => ({ id: account._id, name: account.name }));
    return {
      existingTxnIds: bases.existingTxnIds,
      existingBuckets: bases.existingBuckets,
      categories,
      savedMappings: readSavedMappings(),
    };
  },

  openMappingPanel(candidate: GenericMappingCandidate): void {
    const options = ['不指定', ...candidate.headers];
    const rows: MapRow[] = (
      [
        ['date', '日期列'],
        ['amount', '金额列'],
        ['direction', '收支列'],
        ['merchant', '商户列'],
        ['category', '分类列'],
        ['txnId', '单号列'],
      ] as Array<[MapRow['field'], string]>
    ).map(([field, label]) => ({
      field,
      label,
      options,
      value: candidate.suggestion[field] + 1,
    }));
    this.pendingCandidate = candidate;
    this.setData({ mapShow: true, mapRows: rows });
  },

  onMapPickChange(event: {
    currentTarget: { dataset: { field: string } };
    detail: { value: number };
  }): void {
    const field = event.currentTarget.dataset.field as MapRow['field'];
    const value = Number(event.detail.value);
    const rows = this.data.mapRows.map((row) => (row.field === field ? { ...row, value } : row));
    this.setData({ mapRows: rows });
  },

  onMapConfirm(): void {
    const pending = this.pendingBill;
    const candidate = this.pendingCandidate;
    if (!pending || !candidate) return;
    const at = (field: MapRow['field']): number => {
      const row = this.data.mapRows.find((item) => item.field === field);
      const selected = row ? row.value : 0;
      return selected === 0 ? -1 : selected - 1;
    };
    const date = at('date');
    const amount = at('amount');
    if (date < 0 || amount < 0 || date === amount) {
      showErrorToast('日期列和金额列需选择且不能重复');
      return;
    }
    const mapping: GenericColumnMapping = {
      ...candidate.suggestion,
      date,
      amount,
      direction: at('direction'),
      merchant: at('merchant'),
      category: at('category'),
      txnId: at('txnId'),
    };
    const outcome = previewBillBytes(pending.fileName, pending.bytes, pending.ctx, {
      headerIndex: candidate.headerIndex,
      signature: candidate.signature,
      mapping,
    });
    if (outcome.ok && outcome.preview) {
      if (outcome.preview.added > 0) {
        this.saveMapping(candidate.signature, mapping);
        this.pendingCandidate = null;
        this.setData({ mapShow: false });
        this.showPreviewOutcome(outcome, false);
      } else {
        showErrorToast(resolveEmptyPreviewMessage(outcome.preview));
      }
      return;
    }
    showErrorToast(FAILURE_COPY[outcome.code ?? ErrorCode.HEADER_UNRECOGNIZED]);
  },

  onMapCancel(): void {
    this.pendingBill = null;
    this.pendingCandidate = null;
    this.setData({ mapShow: false, mapRows: [] });
  },

  saveMapping(signature: string, mapping: GenericColumnMapping): void {
    try {
      const existing = readSavedMappings();
      wx.setStorageSync(EXCEL_COLUMN_MAPPINGS_KEY, { ...existing, [signature]: mapping });
    } catch {
      // 存储失败不阻塞导入
    }
  },

  onMergeConfirm(): void {
    const preview = this.data.preview;
    if (!preview || isImporting) return;
    isImporting = true;
    this.setData({ importing: true });
    try {
      const current = readAllRecords();
      const now = new Date().toISOString();
      const nowMs = Date.now();
      const makeRecord = (candidate: Candidate): ImportedRecord => ({
        _id: createId('r'),
        accountId: candidate.categoryId,
        type: candidate.direction,
        amountInCents: candidate.amountInCents,
        note: candidate.merchant,
        date: candidate.date,
        images: [],
        isDeleted: false,
        createdAt: now,
        updatedAt: now,
        createdAtMs: nowMs,
        updatedAtMs: nowMs,
        originalCents: candidate.amountCentsOriginal,
        ...(candidate.txnId ? { wechatTxnId: candidate.txnId } : {}),
      });
      const candidates = this.pendingPreviewRows;
      const result = applyWechatImport({
        currentRecords: current,
        rows: candidates,
        expectedAdded: preview.added,
        saveRecords: (records) => saveRecords(records as BillRecord[]),
        readRecords: () => readAllRecords(),
        makeRecord,
        guardRecords: (records) => !wouldExceedStorage(records),
      });
      if (!result.ok) {
        showErrorToast(FAILURE_COPY[result.code ?? ErrorCode.WRITE_FAILED]);
        return;
      }
      showSuccessToast(`导入 ${result.actualAdded} 笔`);
      this.pendingPreviewRows = [];
      this.setData({ mergeShow: false, preview: null });
      this.refreshCounts();
    } catch (error) {
      reportError('wechatImport', error, FAILURE_COPY[ErrorCode.PARSE_ABORTED]);
    } finally {
      isImporting = false;
      this.setData({ importing: false });
    }
  },

  goToCloud(): void {
    wx.navigateTo({ url: '/subpackages/cloud/pages/settings/index' });
  },
});
