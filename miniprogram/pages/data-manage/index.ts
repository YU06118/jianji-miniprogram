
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
  buildPreview,
  applyWechatImport,
  normalizeMerchant,
  bucketKey,
} from '../../services/wechat-import.service';
import type { PreviewResult, Candidate } from '../../services/wechat-import.service';
import {
  HEADER_HIT_MIN,
  WECHAT_HEADER_TOKENS,
  normalizeHeader,
} from '../../services/wechat-import.service';
import {
  PENDING_FORMAT_COPY,
  UNKNOWN_BILL_COPY,
  UNSUPPORTED_PDF_COPY,
  buildAlipayPreview,
  decodeBytes,
  matchAlipayHeader,
  scanCsv,
} from '../../services/import';
import { readAllRecords, readAllAccounts, loadBudgets, saveRecords } from '../../utils/storage';
import { createId } from '../../utils/id';
import { getThemeBootstrap } from '../../utils/nav';
import { playPageEnter } from '../../utils/page-transition';
import { showErrorToast, showSuccessToast, reportError } from '../../utils/logger';

let isImporting = false;

type ImportedRecord = BillRecord & {
  /** 通用导入单号；wechatTxnId 为历史字段，保留以兼容已导入数据 */
  importTxnId?: string;
  wechatTxnId?: string;
  originalCents?: number;
};

interface ImportBases {
  txnIds: Set<string>;
  buckets: Map<string, number>;
}

function buildDedupeBases(records: readonly BillRecord[]): ImportBases {
  const txnIds = new Set<string>();
  const buckets = new Map<string, number>();
  for (const record of records) {
    if (record.isDeleted) continue;
    const extra = record as ImportedRecord;
    const txnId = extra.importTxnId ?? extra.wechatTxnId;
    if (txnId) txnIds.add(txnId);
    const key = bucketKey({
      date: record.date,
      amountCentsOriginal: extra.originalCents ?? record.amountInCents,
      merchant: normalizeMerchant(record.note),
      categoryId: record.accountId,
    });
    buckets.set(key, (buckets.get(key) ?? 0) + 1);
  }
  return { txnIds, buckets };
}

function formatCents(cents: number): string {
  const sign = cents < 0 ? '-' : '';
  const abs = Math.abs(cents);
  return `${sign}${Math.trunc(abs / 100)}.${String(abs % 100).padStart(2, '0')}`;
}

const WECHAT_TOKEN_SET = new Set(WECHAT_HEADER_TOKENS.map((token) => normalizeHeader(token)));

/** 仅用于区分「不是账单」与「不是微信账单」，不参与解析 */
function matchWechatHeader(row: readonly string[]): boolean {
  let hits = 0;
  for (const field of row) {
    if (WECHAT_TOKEN_SET.has(normalizeHeader(field))) hits += 1;
  }
  return hits >= HEADER_HIT_MIN;
}

/** 读原始字节，编码判定交给解码层（UTF-8 / GBK 自动识别） */
function readBillBytes(filePath: string): Promise<Uint8Array> {
  return new Promise<Uint8Array>((resolve, reject) => {
    wx.getFileSystemManager().readFile({
      filePath,
      success: (res) => resolve(new Uint8Array(res.data as ArrayBuffer)),
      fail: (err) => reject(err),
    });
  });
}

/** 选账单文件：csv / txt 可直接解析，xlsx / zip / pdf 给出明确的下一步指引 */
function chooseBillFile(): Promise<{ path: string; name: string } | null> {
  return new Promise((resolve) => {
    wx.chooseMessageFile({
      count: 1,
      type: 'file',
      extension: ['csv', 'txt', 'xlsx', 'xls', 'zip', 'pdf'],
      success: (res) => {
        const file = res.tempFiles[0];
        resolve(file ? { path: file.path, name: file.name } : null);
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
    /** 覆盖确认弹窗（mode=cover） */
    coverShow: false,
    coverRecordCount: 0,
    coverAccountCount: 0,
    /** 微信账单预览弹窗（mode=merge） */
    mergeShow: false,
    preview: null as PreviewResult | null,
    previewTitle: '微信账单',
    expanded: false,
    pasteMode: false,
    pasteText: '',
    importing: false,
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

  // ===== JSON 备份：覆盖语义 =====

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

  /** 选 JSON → 校验 → 覆盖确认弹窗（mode=cover）→ 整体覆盖 */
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

  // ===== 微信 / 支付宝账单：合并语义 =====

  /** 粘贴兜底：textarea 是主路径，剪贴板仅一键填入 */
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

  /** 统一预览入口：错误码转提示，0 新增转提示，否则弹预览层 */
  presentPreview(preview: PreviewResult, title: string): void {
    if (!preview.ok) {
      const code = preview.code ?? ErrorCode.HEADER_UNRECOGNIZED;
      if (preview.fromPaste && code === ErrorCode.HEADER_UNRECOGNIZED) {
        showErrorToast(FAILURE_COPY[ErrorCode.CONTENT_INCOMPLETE]);
      } else {
        showErrorToast(FAILURE_COPY[code]);
      }
      return;
    }
    if (preview.added === 0) {
      showErrorToast(FAILURE_COPY[ErrorCode.NO_IMPORTABLE_ROW]);
      return;
    }
    this.setData({
      mergeShow: true,
      preview,
      previewTitle: title,
      expanded: false,
    });
  },

  showPreview(text: string, fromPaste: boolean): void {
    const bases = buildDedupeBases(readAllRecords());
    const preview = buildPreview({
      text,
      existingTxnIds: bases.txnIds,
      existingBuckets: bases.buckets,
      fromPaste,
    });
    this.presentPreview(
      preview,
      preview.monthRange ? `微信账单 ${preview.monthRange}` : '微信账单',
    );
  },

  /**
   * 通用账单导入：CSV / 文本 → 自动判编码 → 自动判来源。
   * 先认支付宝（支付宝表头无「交易单号」，不会误判微信），再落回微信。
   */
  async onImportBill(): Promise<void> {
    if (isImporting) return;
    const picked = await chooseBillFile();
    if (!picked) return;

    const ext = picked.name.toLowerCase().split('.').pop() ?? '';
    if (ext === 'pdf') {
      showErrorToast(UNSUPPORTED_PDF_COPY);
      return;
    }
    if (ext === 'xlsx' || ext === 'xls' || ext === 'zip') {
      showErrorToast(PENDING_FORMAT_COPY);
      return;
    }
    if (ext !== 'csv' && ext !== 'txt') {
      showErrorToast(FAILURE_COPY[ErrorCode.UNSUPPORTED_FILE_TYPE]);
      return;
    }

    let text: string;
    try {
      text = decodeBytes(await readBillBytes(picked.path)).text;
    } catch (error) {
      reportError('readBillBytes', error, FAILURE_COPY[ErrorCode.PARSE_ABORTED]);
      return;
    }

    const alipay = scanCsv(text, matchAlipayHeader, picked.name);
    if (alipay.table) {
      const bases = buildDedupeBases(readAllRecords());
      const preview = buildAlipayPreview({
        table: alipay.table,
        malformed: alipay.malformed,
        declaredLines: [...alipay.preamble, ...alipay.tail],
        existingTxnIds: bases.txnIds,
        existingBuckets: bases.buckets,
      });
      this.presentPreview(
        preview,
        preview.monthRange ? `支付宝账单 ${preview.monthRange}` : '支付宝账单',
      );
      return;
    }

    if (!scanCsv(text, matchWechatHeader, picked.name).table) {
      showErrorToast(UNKNOWN_BILL_COPY);
      return;
    }
    this.showPreview(text, false);
  },

  onToggleExpand(): void {
    this.setData({ expanded: !this.data.expanded });
  },

  onMergeCancel(): void {
    this.setData({ mergeShow: false, preview: null, pasteMode: false });
  },

  /** 确认后写 preview 快照：一次 saveRecords + 笔数校验 + 失败回滚 */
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
        ...(candidate.txnId ? { importTxnId: candidate.txnId } : {}),
      });
      const candidates = preview.rows as readonly Candidate[];
      const result = applyWechatImport({
        currentRecords: current,
        rows: candidates,
        expectedAdded: preview.added,
        saveRecords: (records) => saveRecords(records as BillRecord[]),
        readRecords: () => readAllRecords(),
        makeRecord,
      });
      if (!result.ok) {
        showErrorToast(FAILURE_COPY[result.code ?? ErrorCode.WRITE_FAILED]);
        return;
      }
      showSuccessToast(`导入 ${result.actualAdded} 笔`);
      this.setData({ mergeShow: false, preview: null, pasteMode: false });
      try {
        this.refreshCounts();
      } catch (error) {
        // 刷新失败不影响导入结果（W-3.6）
        console.error('[JJ] refreshCounts after import failed', error);
      }
    } catch (error) {
      reportError('wechatImport', error, FAILURE_COPY[ErrorCode.PARSE_ABORTED]);
    } finally {
      isImporting = false;
      this.setData({ importing: false });
    }
  },

  /** 展开层文案：差异按分类列，格式统一 */
  formatCents(cents: number): string {
    return formatCents(cents);
  },

  goToCloud(): void {
    wx.navigateTo({ url: '/subpackages/cloud/pages/settings/index' });
  },
});
