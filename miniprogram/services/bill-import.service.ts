import { ErrorCode, FAILURE_COPY } from './wechat-import.service';
import type { ErrorCode as ErrorCodeType, PreviewResult } from './wechat-import.service';
import {
  buildFlexibleWechatPreviewFromRows,
  buildPreview,
  buildWechatPreviewFromRows,
  buildWechatPreviewFromTable,
} from './wechat-import.service';
import { buildAlipayPreview, buildAlipayPreviewFromRows } from './alipay-import.service';
import {
  buildGenericPreviewAt,
  buildGenericPreviewFromRows,
  buildMappingCandidate,
  findSavedMappingMatch,
  genericHeaderSignature,
  GENERIC_SOURCE_LABEL,
  locateGenericHeader,
} from './generic-import.service';
import type {
  GenericCategoryOption,
  GenericColumnMapping,
  GenericMappingCandidate,
  GenericPreviewOptions,
} from './generic-import.service';
import { parseWechatPdf } from './pdf-import.service';
import { parseXls } from './xls-parser';
import { parseXlsxSheets } from './xlsx-parser';
import type { CsvRow } from './wechat-import.service';
import type { SpreadsheetWorkbook } from './spreadsheet.types';
import { MAX_RECORDS_BYTES } from '../utils/storage';
import { decodeGbkBytes } from '../utils/gbk';
import { decodeUtf8, utf8ByteLength } from '../utils/utf8';

export const MAX_BILL_FILE_BYTES = 8 * 1024 * 1024;
export const MAX_STORAGE_BYTES = MAX_RECORDS_BYTES;

export interface BillPreviewContext {
  existingTxnIds: ReadonlySet<string>;
  existingBuckets: ReadonlyMap<string, number>;
  categories?: readonly GenericCategoryOption[];
  savedMappings?: Readonly<Record<string, GenericColumnMapping>>;
}

export interface GenericMappingOverride {
  headerIndex: number;
  signature: string;
  mapping: GenericColumnMapping;
}

export interface BillPreviewOutcome {
  ok: boolean;
  code?: ErrorCodeType;
  preview?: PreviewResult;
  sourceLabel: string;
  mapping?: GenericMappingCandidate;
}

export function getBillFileExtension(fileName: string): string {
  const parts = fileName.toLowerCase().split('.');
  return parts.length > 1 ? (parts[parts.length - 1] ?? '') : '';
}

export function classifyBillExtension(fileName: string): ErrorCodeType | null {
  const ext = getBillFileExtension(fileName);
  if (ext === 'csv' || ext === 'xlsx' || ext === 'xls' || ext === 'pdf') return null;
  if (ext === 'zip') return ErrorCode.UNSUPPORTED_ZIP;
  return ErrorCode.UNSUPPORTED_FILE_TYPE;
}

export function isBillFileTooLarge(size: number): boolean {
  return size > MAX_BILL_FILE_BYTES;
}

export function wouldExceedStorage(records: readonly unknown[]): boolean {
  return utf8ByteLength(JSON.stringify(records)) >= MAX_STORAGE_BYTES;
}

export function decodeGbk(bytes: Uint8Array): string | null {
  if (typeof globalThis !== 'undefined') {
    const globalScope = globalThis as unknown as {
      TextDecoder?: new (label: string) => { decode(input: Uint8Array): string };
    };
    const Decoder = globalScope.TextDecoder;
    if (Decoder) {
      for (const label of ['gbk', 'gb18030']) {
        try {
          const text = new Decoder(label).decode(bytes);
          if (text && !text.includes('\uFFFD')) return text;
        } catch {
          continue;
        }
      }
    }
  }
  return decodeGbkBytes(bytes);
}

export function decodeCsvBytes(bytes: Uint8Array): string {
  const offset = bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf ? 3 : 0;
  const body = bytes.subarray(offset);
  const utf8 = decodeUtf8(body);
  if (!utf8.includes('\uFFFD')) return utf8;
  const gbk = decodeGbk(body);
  if (gbk !== null) return gbk;
  throw new Error(FAILURE_COPY[ErrorCode.ENCODING_UNSUPPORTED]);
}

export function resolveEmptyPreviewMessage(
  preview: Pick<
    PreviewResult,
    'skippedByTxnId' | 'skippedByCount' | 'errorRows' | 'neutral' | 'refundFull'
  >
): string {
  if (preview.skippedByTxnId + preview.skippedByCount > 0) {
    return FAILURE_COPY[ErrorCode.NO_IMPORTABLE_ROW];
  }
  if (preview.errorRows > 0) return FAILURE_COPY[ErrorCode.NO_VALID_ROW];
  return FAILURE_COPY[ErrorCode.NO_ACCOUNTABLE_ROW];
}

function fail(code: ErrorCodeType, sourceLabel: string): BillPreviewOutcome {
  return { ok: false, code, sourceLabel };
}

function trimTrailingEmpty(headers: readonly string[]): string[] {
  let last = headers.length - 1;
  while (last >= 0 && headers[last].trim() === '') last -= 1;
  return headers.slice(0, last + 1);
}

export function previewCsvText(
  text: string,
  ctx: BillPreviewContext,
  fromPaste: boolean
): BillPreviewOutcome {
  const input = {
    text,
    existingTxnIds: ctx.existingTxnIds,
    existingBuckets: ctx.existingBuckets,
    fromPaste,
  };
  const wechat = buildPreview(input);
  if (wechat.ok) {
    return { ok: true, preview: wechat, sourceLabel: fromPaste ? '粘贴文本' : '微信账单' };
  }
  if (wechat.code !== ErrorCode.HEADER_UNRECOGNIZED) {
    return fail(wechat.code ?? ErrorCode.PARSE_ABORTED, fromPaste ? '粘贴文本' : '账单');
  }
  const alipay = buildAlipayPreview(input);
  if (alipay.ok) {
    return { ok: true, preview: alipay, sourceLabel: fromPaste ? '粘贴文本' : '支付宝账单' };
  }
  return fail(alipay.code ?? ErrorCode.HEADER_UNRECOGNIZED, fromPaste ? '粘贴文本' : '账单');
}

function previewSpreadsheetRows(
  rawRows: string[][],
  ctx: BillPreviewContext,
  extension: string,
  override?: GenericMappingOverride
): BillPreviewOutcome {
  const rows: CsvRow[] = rawRows.map((fields, index) => ({ fields, index }));
  const input = {
    text: '',
    existingTxnIds: ctx.existingTxnIds,
    existingBuckets: ctx.existingBuckets,
  };
  const options: GenericPreviewOptions = { categories: ctx.categories };
  const source = extension === 'xls' ? 'xls' : 'xlsx';
  const wechat = buildWechatPreviewFromRows(rows, input, source);
  if (wechat.ok) return { ok: true, preview: wechat, sourceLabel: '微信账单' };
  if (wechat.code !== ErrorCode.HEADER_UNRECOGNIZED) {
    return fail(wechat.code ?? ErrorCode.PARSE_ABORTED, '账单');
  }
  const flexible = buildFlexibleWechatPreviewFromRows(rows, input, source);
  if (flexible.ok) return { ok: true, preview: flexible, sourceLabel: '微信账单' };
  if (flexible.code !== ErrorCode.HEADER_UNRECOGNIZED) {
    return fail(flexible.code ?? ErrorCode.PARSE_ABORTED, '账单');
  }
  const alipay = buildAlipayPreviewFromRows(rows, input);
  if (alipay.ok) return { ok: true, preview: alipay, sourceLabel: '支付宝账单' };
  if (alipay.code && alipay.code !== ErrorCode.HEADER_UNRECOGNIZED) {
    return fail(alipay.code, '账单');
  }

  if (override) {
    const headerRow = rows[override.headerIndex];
    if (headerRow) {
      const headers = trimTrailingEmpty(headerRow.fields.map((field) => field.trim()));
      if (genericHeaderSignature(headers) === override.signature) {
        const generic = buildGenericPreviewAt(
          rows,
          override.headerIndex,
          override.mapping,
          input,
          options
        );
        if (generic.ok) return { ok: true, preview: generic, sourceLabel: GENERIC_SOURCE_LABEL };
        return fail(generic.code ?? ErrorCode.HEADER_UNRECOGNIZED, '账单');
      }
    }
  }

  const saved = findSavedMappingMatch(rows, ctx.savedMappings);
  if (saved) {
    const generic = buildGenericPreviewAt(rows, saved.headerIndex, saved.mapping, input, options);
    if (generic.ok) return { ok: true, preview: generic, sourceLabel: GENERIC_SOURCE_LABEL };
    if (generic.code !== ErrorCode.HEADER_UNRECOGNIZED) {
      return fail(generic.code ?? ErrorCode.PARSE_ABORTED, '账单');
    }
  }

  if (locateGenericHeader(rows) >= 0) {
    const generic = buildGenericPreviewFromRows(rows, input, options);
    if (generic.ok) return { ok: true, preview: generic, sourceLabel: GENERIC_SOURCE_LABEL };
    if (generic.code !== ErrorCode.HEADER_UNRECOGNIZED) {
      return fail(generic.code ?? ErrorCode.PARSE_ABORTED, '账单');
    }
  }

  const candidate = buildMappingCandidate(rows);
  if (candidate) {
    return {
      ok: false,
      code: ErrorCode.HEADER_UNRECOGNIZED,
      sourceLabel: '账单',
      mapping: candidate,
    };
  }
  return fail(alipay.code ?? ErrorCode.HEADER_UNRECOGNIZED, '账单');
}

function previewSpreadsheetWorkbooks(
  workbooks: readonly SpreadsheetWorkbook[],
  ctx: BillPreviewContext,
  extension: string,
  override?: GenericMappingOverride
): BillPreviewOutcome {
  let firstFail: BillPreviewOutcome | null = null;
  let firstEmpty: BillPreviewOutcome | null = null;
  let firstMapping: BillPreviewOutcome | null = null;
  for (const workbook of workbooks) {
    const outcome = previewSpreadsheetRows(workbook.rows, ctx, extension, override);
    if (outcome.ok) {
      if ((outcome.preview?.added ?? 0) > 0 || workbooks.length === 1) return outcome;
      if (!firstEmpty) firstEmpty = outcome;
      continue;
    }
    if (outcome.mapping && !firstMapping) firstMapping = outcome;
    if (!firstFail) firstFail = outcome;
  }
  return firstEmpty ?? firstMapping ?? firstFail ?? fail(ErrorCode.HEADER_UNRECOGNIZED, '账单');
}

export function previewBillBytes(
  fileName: string,
  bytes: Uint8Array,
  ctx: BillPreviewContext,
  override?: GenericMappingOverride
): BillPreviewOutcome {
  const ext = getBillFileExtension(fileName);
  if (bytes.length === 0) return fail(ErrorCode.NO_FILE, '账单');
  if (bytes.length > MAX_BILL_FILE_BYTES) return fail(ErrorCode.FILE_TOO_LARGE, '账单');
  if (ext === 'xlsx' || ext === 'xls') {
    let workbooks: SpreadsheetWorkbook[];
    try {
      workbooks = ext === 'xlsx' ? parseXlsxSheets(bytes) : [parseXls(bytes)];
    } catch {
      return fail(ErrorCode.EXCEL_PARSE_FAILED, '账单');
    }
    if (workbooks.length === 0) return fail(ErrorCode.EXCEL_PARSE_FAILED, '账单');
    return previewSpreadsheetWorkbooks(workbooks, ctx, ext, override);
  }
  if (ext === 'pdf') {
    try {
      const parsed = parseWechatPdf(bytes);
      if (!parsed.ok) return fail(parsed.code, '微信交易明细证明');
      const preview = buildWechatPreviewFromTable(parsed.table, {
        text: '',
        existingTxnIds: ctx.existingTxnIds,
        existingBuckets: ctx.existingBuckets,
      });
      if (!preview.ok) {
        return fail(preview.code ?? ErrorCode.PDF_HEADER_UNRECOGNIZED, '微信交易明细证明');
      }
      return { ok: true, preview, sourceLabel: '微信交易明细证明' };
    } catch {
      return fail(ErrorCode.PDF_PARSE_FAILED, '微信交易明细证明');
    }
  }
  if (ext === 'zip') return fail(ErrorCode.UNSUPPORTED_ZIP, '账单');
  return fail(ErrorCode.UNSUPPORTED_FILE_TYPE, '账单');
}
