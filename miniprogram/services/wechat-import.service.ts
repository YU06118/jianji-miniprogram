import type { BillTableRow, ParsedBillTable } from './bill-table.types';

export const ErrorCode = {
  NO_FILE: 'NO_FILE',
  UNSUPPORTED_ZIP: 'UNSUPPORTED_ZIP',
  UNSUPPORTED_FILE_TYPE: 'UNSUPPORTED_FILE_TYPE',
  ENCODING_UNSUPPORTED: 'ENCODING_UNSUPPORTED',
  HEADER_UNRECOGNIZED: 'HEADER_UNRECOGNIZED',
  CONTENT_INCOMPLETE: 'CONTENT_INCOMPLETE',
  NO_IMPORTABLE_ROW: 'NO_IMPORTABLE_ROW',
  NO_VALID_ROW: 'NO_VALID_ROW',
  NO_ACCOUNTABLE_ROW: 'NO_ACCOUNTABLE_ROW',
  PARSE_ABORTED: 'PARSE_ABORTED',
  WRITE_FAILED: 'WRITE_FAILED',
  ROLLBACK_FAILED: 'ROLLBACK_FAILED',
  PDF_ENCRYPTED: 'PDF_ENCRYPTED',
  PDF_SCANNED: 'PDF_SCANNED',
  PDF_HEADER_UNRECOGNIZED: 'PDF_HEADER_UNRECOGNIZED',
  PDF_PARSE_FAILED: 'PDF_PARSE_FAILED',
  PDF_NO_ROWS: 'PDF_NO_ROWS',
  EXCEL_PARSE_FAILED: 'EXCEL_PARSE_FAILED',
  FILE_TOO_LARGE: 'FILE_TOO_LARGE',
  STORAGE_LIMIT: 'STORAGE_LIMIT',
} as const;

export type ErrorCode = (typeof ErrorCode)[keyof typeof ErrorCode];

export const FAILURE_COPY: Readonly<Record<ErrorCode, string>> = {
  NO_FILE: '未选择文件',
  UNSUPPORTED_ZIP: '不支持压缩包，请先解压',
  UNSUPPORTED_FILE_TYPE: '不支持该文件类型',
  ENCODING_UNSUPPORTED: '文件编码不支持',
  HEADER_UNRECOGNIZED: '不像微信或支付宝账单，检查文件',
  CONTENT_INCOMPLETE: '内容不完整，请重新复制',
  NO_IMPORTABLE_ROW: '这批都已记过',
  NO_VALID_ROW: '有无法识别的交易行',
  NO_ACCOUNTABLE_ROW: '没有可入账的有效交易',
  PARSE_ABORTED: '解析中断，未写入任何数据',
  WRITE_FAILED: '写入失败，已回滚',
  ROLLBACK_FAILED: '回滚失败，请检查账本',
  PDF_ENCRYPTED: '加密 PDF 暂不支持',
  PDF_SCANNED: '扫描或图片 PDF 暂不支持',
  PDF_HEADER_UNRECOGNIZED: '仅支持微信交易明细证明',
  PDF_PARSE_FAILED: 'PDF 解析失败，请重试',
  PDF_NO_ROWS: '未找到可导入的交易',
  EXCEL_PARSE_FAILED: 'Excel 解析失败，请检查文件',
  FILE_TOO_LARGE: '文件过大，请分批导出',
  STORAGE_LIMIT: '本地账本空间不足，请先备份',
};

export const WECHAT_HEADER_TOKENS: readonly string[] = [
  '交易时间',
  '交易类型',
  '交易对方',
  '商品',
  '收/支',
  '金额(元)',
  '支付方式',
  '当前状态',
  '交易单号',
  '商户单号',
  '备注',
];

export const HEADER_HIT_MIN = 3;

export const HEADER_REQUIRED_TOKENS: readonly string[] = [
  '交易时间',
  '金额(元)',
  '当前状态',
  '交易单号',
];

export const NEUTRAL_DIRECTION_TOKENS: readonly string[] = ['/', '-', '—', '', '不计收支'];
export const INCOME_TOKEN = '收入';
export const EXPENSE_TOKEN = '支出';

export const REFUND_FULL_TOKEN = '已全额退款';
export const REFUND_PARTIAL_TOKEN = '退款';
export const REFUND_AMOUNT_RE = /[¥￥]\s*([\d,]+(?:\.\d{1,2})?)/;

export const KNOWN_STATUS_TOKENS: readonly string[] = [
  '支付成功',
  '充值完成',
  '已存入零钱',
  '已到账',
  '对方已收钱',
  '提现已到账',
  '已转账',
  '已收钱',
  '对方已退还',
];

export const DECLARED_TOTAL_RE = /共\s*(\d+)\s*笔记录/;
export const DECLARED_INCOME_RE = /收入[：:]\s*(\d+)\s*笔\s*([\d,]+(?:\.\d{1,2})?)?\s*元?/;
export const DECLARED_EXPENSE_RE = /支出[：:]\s*(\d+)\s*笔\s*([\d,]+(?:\.\d{1,2})?)?\s*元?/;
export const DECLARED_NEUTRAL_RE = /中性交易[：:]\s*(\d+)\s*笔\s*([\d,]+(?:\.\d{1,2})?)?\s*元?/;

export const DATE_TOKEN_RE = /\d{4}-\d{2}-\d{2}/g;
export const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function stripZeroWidth(raw: string): string {
  return raw
    .replace(/\u200B/g, '')
    .replace(/\u200C/g, '')
    .replace(/\u200D/g, '')
    .replace(/\uFEFF/g, '');
}

export interface CategoryRule {
  id: string;
  exact: readonly string[];
  contains: readonly string[];
}

// 兜底必须是真实存在的预设分类（preset-2 购物）：未命中规则的交易多为一般商户消费，
// 语义上最接近；此前用的历史账号 ID 不在预设清单里，会归集成「未分类」。
export const FALLBACK_CATEGORY_ID = 'preset-2';

export const CATEGORY_RULES: readonly CategoryRule[] = [
  {
    id: 'preset-0',
    exact: ['餐饮'],
    contains: ['餐饮', '食堂', '餐厅', '外卖', '美食', '饭店', '菜馆'],
  },
  {
    id: 'preset-1',
    exact: ['交通'],
    contains: [
      '交通',
      '公交',
      '地铁',
      '打车',
      '滴滴',
      '出租',
      '加油',
      '停车',
      '高铁',
      '火车',
      '机票',
    ],
  },
  {
    id: 'preset-2',
    exact: ['购物'],
    contains: ['购物', '淘宝', '京东', '拼多多', '超市', '商场', '服饰', '女装', '外套'],
  },
  { id: 'preset-3', exact: ['居住'], contains: ['居住', '房租', '水电', '燃气', '物业', '宽带'] },
  {
    id: 'preset-4',
    exact: ['娱乐'],
    contains: ['娱乐', '电影', '游戏', 'KTV', '音乐', '视频', '会员'],
  },
  { id: 'preset-5', exact: ['医疗'], contains: ['医疗', '医院', '药店', '诊所', '挂号'] },
  { id: 'preset-6', exact: ['工资'], contains: ['工资', '薪资', '薪酬'] },
  { id: 'preset-7', exact: ['理财'], contains: ['理财', '基金', '股票', '零钱通', '理财通'] },
];

export const MAPPED_CATEGORY_IDS: readonly string[] = Array.from(
  new Set([...CATEGORY_RULES.map((r) => r.id), FALLBACK_CATEGORY_ID])
);

export function classify(transactionType: string, product: string, merchant: string): string {
  const type = transactionType.trim();
  for (const rule of CATEGORY_RULES) {
    if (rule.exact.some((word) => type === word)) return rule.id;
  }
  const haystack = `${type} ${product} ${merchant}`;
  for (const rule of CATEGORY_RULES) {
    if (rule.contains.some((word) => haystack.includes(word))) return rule.id;
  }
  return FALLBACK_CATEGORY_ID;
}

export interface CsvRow {
  fields: string[];

  index: number;

  error?: 'UNCLOSED_QUOTE';
}

type ScanState = 'start' | 'plain' | 'quoted' | 'afterQuote';

export function splitCsvLine(input: string): CsvRow[] {
  const text = input.charCodeAt(0) === 0xfeff ? input.slice(1) : input;
  const rows: CsvRow[] = [];
  let fields: string[] = [];
  let field = '';
  let state: ScanState = 'start';
  let unclosed = false;

  const pushField = (): void => {
    fields.push(field);
    field = '';
    state = 'start';
  };
  const pushRow = (): void => {
    pushField();
    rows.push({
      fields,
      index: rows.length,
      ...(unclosed ? { error: 'UNCLOSED_QUOTE' as const } : {}),
    });
    fields = [];
    unclosed = false;
  };

  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];

    if (state === 'quoted') {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i += 1;
        } else {
          state = 'afterQuote';
        }
      } else {
        field += ch;
      }
      continue;
    }

    if (ch === ',') {
      pushField();
      continue;
    }
    if (ch === '\r' || ch === '\n') {
      if (ch === '\r' && text[i + 1] === '\n') i += 1;
      pushRow();
      continue;
    }
    if (ch === '"' && state === 'start') {
      state = 'quoted';
      continue;
    }
    if (ch === '"' && state === 'afterQuote') {
      field += '"';
      state = 'quoted';
      continue;
    }
    field += ch;
    state = 'plain';
  }

  if (state === 'quoted') unclosed = true;
  if (field.length > 0 || fields.length > 0 || state !== 'start' || unclosed) pushRow();
  return rows;
}

export function normalizeHeader(raw: string): string {
  return raw
    .replace(/[\s\u00A0\u3000]/g, '')
    .replace(/（/g, '(')
    .replace(/）/g, ')');
}

export function normalizeMerchant(raw: string): string {
  return stripZeroWidth(raw)
    .replace(/\u3000/g, ' ')
    .trim();
}

export function isLossyNumericTxnId(raw: string): boolean {
  return /^\d+(?:\.\d+)?e[+-]?\d+$/i.test(raw.trim());
}

export function locateHeader(rows: readonly CsvRow[]): number {
  const tokens = new Set(WECHAT_HEADER_TOKENS.map(normalizeHeader));
  for (let i = 0; i < rows.length; i += 1) {
    const row = rows[i];
    if (row.error) continue;
    const line = row.fields.join(',');
    if (line.includes(':') || line.includes('：')) continue;
    let hits = 0;
    for (const field of row.fields) {
      if (tokens.has(normalizeHeader(field))) hits += 1;
    }
    if (hits >= HEADER_HIT_MIN) return i;
  }
  return -1;
}

export function parseAmountToCents(raw: string): number | null {
  const s = raw
    .replace(/[¥￥]/g, '')
    .replace(/,/g, '')
    .replace(/[\s\u00A0\u3000]/g, '');
  if (!/^\d+(\.\d{1,2})?$/.test(s)) return null;
  const dot = s.indexOf('.');
  const intPart = dot < 0 ? s : s.slice(0, dot);
  const fracPart = dot < 0 ? '' : s.slice(dot + 1);
  const centsText = intPart + fracPart.padEnd(2, '0');
  const cents = Number(centsText);
  return Number.isSafeInteger(cents) && cents >= 0 ? cents : null;
}

export interface Candidate {
  txnId?: string;
  date: string;

  amountCentsOriginal: number;

  amountInCents: number;
  merchant: string;
  categoryId: string;
  direction: 'income' | 'expense';
  rawIndex: number;
}

export function bucketKey(
  item: Pick<Candidate, 'date' | 'amountCentsOriginal' | 'merchant' | 'categoryId'>
): string {
  return `${item.date}|${item.amountCentsOriginal}|${normalizeMerchant(item.merchant)}|${item.categoryId}`;
}

export interface DedupeInput {
  candidates: readonly Candidate[];
  existingTxnIds: ReadonlySet<string>;
  existingBuckets: ReadonlyMap<string, number>;
}

export interface DedupeResult {
  accepted: Candidate[];
  skippedByTxnId: number;
  skippedByCount: number;
}

export function dedupe(input: DedupeInput): DedupeResult {
  const accepted: Candidate[] = [];
  const batchTxnIds = new Set<string>();
  const seenInBatch = new Map<string, number>();
  let skippedByTxnId = 0;
  let skippedByCount = 0;

  for (const candidate of input.candidates) {
    if (candidate.txnId) {
      if (input.existingTxnIds.has(candidate.txnId) || batchTxnIds.has(candidate.txnId)) {
        skippedByTxnId += 1;
        continue;
      }
      batchTxnIds.add(candidate.txnId);
      accepted.push(candidate);
      continue;
    }
    const key = bucketKey(candidate);
    const n = (seenInBatch.get(key) ?? 0) + 1;
    if (n <= (input.existingBuckets.get(key) ?? 0)) {
      skippedByCount += 1;
    } else {
      accepted.push(candidate);
    }
    seenInBatch.set(key, n);
  }

  return { accepted, skippedByTxnId, skippedByCount };
}

export interface DeclaredCounts {
  total?: number;
  income?: number;
  expense?: number;
  neutral?: number;
  incomeAmount?: number;
  expenseAmount?: number;
  neutralAmount?: number;
}

export interface PreviewDifference {
  category: 'income' | 'expense' | 'neutral' | 'refund' | 'total';
  declaredCount?: number;
  parsedCount: number;
  declaredAmount?: number;
  parsedAmount?: number;
}

export interface PreviewResult {
  ok: boolean;
  code?: ErrorCode;

  rows: readonly Candidate[];
  added: number;
  skippedByTxnId: number;
  skippedByCount: number;
  neutral: number;
  refundFull: number;
  errorRows: number;
  declared: DeclaredCounts;
  monthRange?: string;
  selfChecked: boolean;
  differences: PreviewDifference[];

  fromPaste: boolean;
}

export interface BuildPreviewInput {
  text: string;
  existingTxnIds: ReadonlySet<string>;
  existingBuckets: ReadonlyMap<string, number>;
  fromPaste?: boolean;
}

function readDeclaredFromLines(lines: readonly string[]): DeclaredCounts {
  const declared: DeclaredCounts = {};
  for (const line of lines) {
    const total = DECLARED_TOTAL_RE.exec(line);
    if (total) declared.total = Number(total[1]);
    const income = DECLARED_INCOME_RE.exec(line);
    if (income) {
      declared.income = Number(income[1]);
      if (income[2]) declared.incomeAmount = parseAmountToCents(income[2]) ?? undefined;
    }
    const expense = DECLARED_EXPENSE_RE.exec(line);
    if (expense) {
      declared.expense = Number(expense[1]);
      if (expense[2]) declared.expenseAmount = parseAmountToCents(expense[2]) ?? undefined;
    }
    const neutral = DECLARED_NEUTRAL_RE.exec(line);
    if (neutral) {
      declared.neutral = Number(neutral[1]);
      if (neutral[2]) declared.neutralAmount = parseAmountToCents(neutral[2]) ?? undefined;
    }
  }
  return declared;
}

function readMonthRangeFromLines(lines: readonly string[]): string | undefined {
  for (const line of lines) {
    const matches = line.match(DATE_TOKEN_RE);
    if (matches && matches.length >= 2) return `${matches[0]} → ${matches[1]}`;
  }
  return undefined;
}

const EMPTY_PREVIEW = (code: ErrorCode, fromPaste: boolean): PreviewResult => ({
  ok: false,
  code,
  rows: [],
  added: 0,
  skippedByTxnId: 0,
  skippedByCount: 0,
  neutral: 0,
  refundFull: 0,
  errorRows: 0,
  declared: {},
  selfChecked: false,
  differences: [],
  fromPaste,
});

function tableFromRows(
  rows: readonly CsvRow[],
  headerIndex: number,
  source: ParsedBillTable['source']
): ParsedBillTable {
  const headerRow = rows[headerIndex];
  const headerFields = headerRow ? headerRow.fields.slice() : [];
  const dataRows: BillTableRow[] = rows.slice(headerIndex + 1).map((row) => ({
    fields: row.fields.slice(),
    index: row.index,
    ...(row.error ? { error: row.error } : {}),
  }));
  return {
    headers: headerFields,
    rows: dataRows,
    prelude: rows.slice(0, headerIndex).map((row) => row.fields.join(' ')),
    source,
  };
}

function buildWechatPreviewInternal(
  table: ParsedBillTable,
  input: BuildPreviewInput,
  strictStandard: boolean
): PreviewResult {
  const fromPaste = input.fromPaste === true;
  try {
    const header = table.headers.map(normalizeHeader);
    const indexOf = (token: string): number => header.indexOf(normalizeHeader(token));
    const iTime = indexOf('交易时间');
    const iType = indexOf('交易类型');
    const iParty = indexOf('交易对方');
    const iProduct = indexOf('商品');
    const iDirection = indexOf('收/支');
    const iAmount = indexOf('金额(元)');
    const iStatus = indexOf('当前状态');
    const iTxn = indexOf('交易单号');
    if (strictStandard) {
      if ([iTime, iType, iParty, iProduct, iAmount, iStatus, iTxn].some((i) => i < 0)) {
        return EMPTY_PREVIEW(ErrorCode.HEADER_UNRECOGNIZED, fromPaste);
      }
    } else if ([iTime, iParty, iDirection, iAmount].some((i) => i < 0)) {
      return EMPTY_PREVIEW(ErrorCode.HEADER_UNRECOGNIZED, fromPaste);
    }

    const declared = fromPaste ? {} : readDeclaredFromLines(table.prelude);
    const monthRange = fromPaste ? undefined : readMonthRangeFromLines(table.prelude);
    const candidates: Candidate[] = [];
    let neutral = 0;
    let refundFull = 0;
    let errorRows = 0;
    const parsedCount = { income: 0, expense: 0, neutral: 0 };
    const parsedAmount = { income: 0, expense: 0, neutral: 0, refund: 0 };

    for (const row of table.rows) {
      if (row.error || row.fields.length !== header.length) {
        errorRows += 1;
        continue;
      }
      const fields = row.fields;
      if (fields.every((field) => field.trim() === '')) continue;
      const fieldAt = (index: number): string => (index >= 0 ? (fields[index] ?? '') : '');
      const date = fieldAt(iTime).trim().slice(0, 10);
      if (!DATE_RE.test(date)) {
        errorRows += 1;
        continue;
      }
      const original = parseAmountToCents(fieldAt(iAmount));
      if (original === null) {
        errorRows += 1;
        continue;
      }
      const directionRaw = iDirection < 0 ? '' : fieldAt(iDirection).trim();
      const statusRaw = iStatus < 0 ? '' : fieldAt(iStatus).trim();
      const direction: 'income' | 'expense' | 'neutral' =
        directionRaw === INCOME_TOKEN
          ? 'income'
          : directionRaw === EXPENSE_TOKEN
            ? 'expense'
            : 'neutral';

      let writeAmount = original;
      if (statusRaw.includes(REFUND_FULL_TOKEN)) {
        refundFull += 1;
        parsedCount[direction] += 1;
        parsedAmount[direction] += original;
        parsedAmount.refund += original;
        continue;
      }
      if (statusRaw.includes(REFUND_PARTIAL_TOKEN)) {
        const match = REFUND_AMOUNT_RE.exec(statusRaw);
        if (!match) {
          errorRows += 1;
          continue;
        }
        const refundCents = parseAmountToCents(match[1]);
        if (refundCents === null) {
          errorRows += 1;
          continue;
        }
        writeAmount = original - refundCents;
        if (writeAmount <= 0) {
          refundFull += 1;
          parsedCount[direction] += 1;
          parsedAmount[direction] += original;
          parsedAmount.refund += original;
          continue;
        }
      } else if (
        iStatus >= 0 &&
        !KNOWN_STATUS_TOKENS.includes(statusRaw) &&
        direction !== 'neutral'
      ) {
        errorRows += 1;
        continue;
      }

      if (direction === 'neutral') {
        neutral += 1;
        parsedCount.neutral += 1;
        parsedAmount.neutral += original;
        continue;
      }

      parsedCount[direction] += 1;
      parsedAmount[direction] += original;

      const rawTxnId = iTxn >= 0 ? fieldAt(iTxn).trim() : '';
      const txnId =
        rawTxnId && rawTxnId !== '/' && rawTxnId.trim().length > 0 && !isLossyNumericTxnId(rawTxnId)
          ? rawTxnId
          : undefined;
      const rawMerchant = fieldAt(iParty);
      const product = fieldAt(iProduct);
      const merchant = normalizeMerchant(
        rawMerchant && rawMerchant !== '/' ? rawMerchant : product
      );

      candidates.push({
        ...(txnId ? { txnId } : {}),
        date,
        amountCentsOriginal: original,
        amountInCents: writeAmount,
        merchant,
        categoryId: classify(fieldAt(iType), product, merchant),
        direction,
        rawIndex: row.index,
      });
    }

    const deduped = dedupe({
      candidates,
      existingTxnIds: input.existingTxnIds,
      existingBuckets: input.existingBuckets,
    });
    const added = deduped.accepted.length;

    const differences: PreviewDifference[] = [];
    let selfChecked = true;
    if (!fromPaste && declared.total !== undefined) {
      const checks: Array<{
        key: 'income' | 'expense' | 'neutral';
        label: 'income' | 'expense' | 'neutral';
      }> = [
        { key: 'income', label: 'income' },
        { key: 'expense', label: 'expense' },
        { key: 'neutral', label: 'neutral' },
      ];
      for (const check of checks) {
        const declaredCount = declared[check.key];
        const parsedN = parsedCount[check.key];
        const declaredAmount = declared[`${check.key}Amount`];
        const parsedM = parsedAmount[check.key];
        const mismatch =
          (declaredCount !== undefined && declaredCount !== parsedN) ||
          (declaredAmount !== undefined && declaredAmount !== parsedM);
        if (mismatch) {
          selfChecked = false;
          differences.push({
            category: check.label,
            ...(declaredCount !== undefined ? { declaredCount } : {}),
            parsedCount: parsedN,
            ...(declaredAmount !== undefined ? { declaredAmount } : {}),
            parsedAmount: parsedM,
          });
        }
      }
      const declaredTotal =
        declared.income && declared.expense && declared.neutral
          ? declared.income + declared.expense + declared.neutral
          : undefined;
      if (declaredTotal !== undefined && declaredTotal !== declared.total) {
        selfChecked = false;
        differences.push({
          category: 'total',
          declaredCount: declared.total,
          parsedCount: declaredTotal,
        });
      }
      if (refundFull > 0) {
        differences.push({
          category: 'refund',
          parsedCount: refundFull,
          parsedAmount: parsedAmount.refund,
        });
      }
    }

    return {
      ok: true,
      rows: deduped.accepted,
      added,
      skippedByTxnId: deduped.skippedByTxnId,
      skippedByCount: deduped.skippedByCount,
      neutral,
      refundFull,
      errorRows,
      declared,
      ...(monthRange ? { monthRange } : {}),
      selfChecked,
      differences,
      fromPaste,
    };
  } catch {
    return EMPTY_PREVIEW(ErrorCode.PARSE_ABORTED, fromPaste);
  }
}

export function buildWechatPreviewFromTable(
  table: ParsedBillTable,
  input: BuildPreviewInput
): PreviewResult {
  return buildWechatPreviewInternal(table, input, false);
}

export function buildWechatPreviewFromRows(
  rows: readonly CsvRow[],
  input: BuildPreviewInput,
  source: ParsedBillTable['source'] = 'csv'
): PreviewResult {
  const fromPaste = input.fromPaste === true;
  try {
    const headerIndex = locateHeader(rows);
    if (headerIndex < 0) return EMPTY_PREVIEW(ErrorCode.HEADER_UNRECOGNIZED, fromPaste);
    return buildWechatPreviewInternal(tableFromRows(rows, headerIndex, source), input, true);
  } catch {
    return EMPTY_PREVIEW(ErrorCode.PARSE_ABORTED, fromPaste);
  }
}

const FLEXIBLE_HEADER_EXCLUSIONS: readonly string[] = [
  '交易号',
  '交易分类',
  '商品说明',
  '商品名称',
  '交易订单号',
  '商家订单号',
];

export function locateFlexibleWechatHeader(rows: readonly CsvRow[]): number {
  for (let i = 0; i < rows.length; i += 1) {
    const row = rows[i];
    if (!row || row.error) continue;
    const line = row.fields.join(',');
    if (line.includes(':') || line.includes('：')) continue;
    const normalized = row.fields.map(normalizeHeader);
    if (normalized.some((field) => FLEXIBLE_HEADER_EXCLUSIONS.includes(field))) continue;
    const has = (token: string): boolean => normalized.includes(normalizeHeader(token));
    if (!has('交易时间') || !has('交易对方') || !has('收/支') || !has('金额(元)')) continue;
    if (has('交易单号') || has('交易类型') || has('当前状态') || has('商品')) return i;
  }
  return -1;
}

export function buildFlexibleWechatPreviewFromRows(
  rows: readonly CsvRow[],
  input: BuildPreviewInput,
  source: ParsedBillTable['source'] = 'xlsx'
): PreviewResult {
  const fromPaste = input.fromPaste === true;
  try {
    const headerIndex = locateFlexibleWechatHeader(rows);
    if (headerIndex < 0) return EMPTY_PREVIEW(ErrorCode.HEADER_UNRECOGNIZED, fromPaste);
    return buildWechatPreviewInternal(tableFromRows(rows, headerIndex, source), input, false);
  } catch {
    return EMPTY_PREVIEW(ErrorCode.PARSE_ABORTED, fromPaste);
  }
}

export function buildPreview(input: BuildPreviewInput): PreviewResult {
  const fromPaste = input.fromPaste === true;
  try {
    const rows = splitCsvLine(input.text);
    const preview = buildWechatPreviewFromRows(rows, input, fromPaste ? 'paste' : 'csv');
    if (preview.ok || preview.code !== ErrorCode.HEADER_UNRECOGNIZED) return preview;
    const headerIndex = locateFlexibleWechatHeader(rows);
    if (headerIndex < 0) return preview;
    return buildWechatPreviewInternal(
      tableFromRows(rows, headerIndex, fromPaste ? 'paste' : 'csv'),
      input,
      false
    );
  } catch {
    return EMPTY_PREVIEW(ErrorCode.PARSE_ABORTED, fromPaste);
  }
}

export interface WriteInput<T> {
  currentRecords: readonly T[];
  rows: readonly Candidate[];
  expectedAdded: number;
  saveRecords: (records: readonly T[]) => void;
  readRecords: () => readonly T[];
  makeRecord: (candidate: Candidate) => T;
  guardRecords?: (records: readonly T[]) => boolean;
}

export interface WriteResult {
  ok: boolean;
  code?: (typeof ErrorCode)['WRITE_FAILED' | 'ROLLBACK_FAILED' | 'STORAGE_LIMIT'];
  actualAdded: number;
}

export function applyWechatImport<T>(input: WriteInput<T>): WriteResult {
  const backup = input.currentRecords.map((r) => ({ ...r }));
  const rowsToAdd = input.rows.map(input.makeRecord);
  if (input.guardRecords && !input.guardRecords([...backup, ...rowsToAdd])) {
    return { ok: false, code: ErrorCode.STORAGE_LIMIT, actualAdded: 0 };
  }
  try {
    input.saveRecords([...backup, ...rowsToAdd]);
    const after = input.readRecords();
    const actualAdded = after.length - backup.length;
    if (actualAdded !== input.expectedAdded) throw new Error('added mismatch');
    return { ok: true, actualAdded };
  } catch {
    try {
      input.saveRecords(backup);
    } catch {
      return { ok: false, code: ErrorCode.ROLLBACK_FAILED, actualAdded: 0 };
    }
    return { ok: false, code: ErrorCode.WRITE_FAILED, actualAdded: 0 };
  }
}
