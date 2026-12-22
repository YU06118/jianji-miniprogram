import {
  classify,
  dedupe,
  ErrorCode,
  isLossyNumericTxnId,
  normalizeHeader,
  normalizeMerchant,
  parseAmountToCents,
} from './wechat-import.service';
import type { BuildPreviewInput, Candidate, CsvRow, PreviewResult } from './wechat-import.service';

export type GenericField =
  'date' | 'amount' | 'direction' | 'merchant' | 'category' | 'note' | 'product' | 'type' | 'txnId';

export interface GenericColumnMapping {
  date: number;
  amount: number;
  direction: number;
  merchant: number;
  category: number;
  note: number;
  product: number;
  type: number;
  txnId: number;
}

export interface GenericCategoryOption {
  id: string;
  name: string;
}

export interface GenericPreviewOptions {
  categories?: readonly GenericCategoryOption[];
}

export interface GenericMappingCandidate {
  headerIndex: number;
  headers: string[];
  signature: string;
  suggestion: GenericColumnMapping;
}

export const GENERIC_FIELD_ALIASES: Readonly<Record<GenericField, readonly string[]>> = {
  date: [
    '交易时间',
    '交易日期',
    '时间',
    '日期',
    '记账日期',
    '消费时间',
    '消费日期',
    '付款时间',
    '支付时间',
    '交易创建时间',
    '创建时间',
    '发生时间',
    '发生日期',
    '入账时间',
  ],
  amount: ['金额(元)', '金额', '交易金额', '消费金额', '收支金额', '发生金额', '发生额'],
  direction: ['收/支', '收支', '收支类型', '收支方向', '交易方向', '收付方向', '收付', '方向'],
  merchant: [
    '交易对方',
    '对方',
    '对方名称',
    '交易对象',
    '商户',
    '商户名称',
    '商家',
    '商家名称',
    '交易商户',
    '收款方',
    '付款方',
  ],
  category: ['分类', '类别', '交易分类', '收支分类', '分类名称', '类别名称', '账目分类'],
  note: ['备注', '说明', '摘要', '用途', '附言', '备注说明'],
  product: ['商品', '商品名称', '商品说明', '商品描述', '消费内容'],
  type: ['交易类型', '类型'],
  txnId: [
    '交易单号',
    '交易号',
    '订单号',
    '交易订单号',
    '商户单号',
    '订单编号',
    '流水号',
    '交易流水号',
    '单号',
  ],
};

export const EXCEL_COLUMN_MAPPINGS_KEY = 'jj:excelColumnMappings';
export const GENERIC_SOURCE_LABEL = 'Excel 表格';

const FIELD_ORDER: readonly GenericField[] = [
  'date',
  'amount',
  'direction',
  'merchant',
  'category',
  'note',
  'product',
  'type',
  'txnId',
];

const HEADER_SCAN_ROWS = 30;

const INCOME_TOKENS = ['收入', '收', '入', '贷', '转入', '收款', '进账', '入账'];
const EXPENSE_TOKENS = ['支出', '支', '出', '借', '转出', '付款', '消费', '出账'];
const NEUTRAL_TOKENS = ['/', '／', '-', '—', '不计收支', '其他'];

function emptyMapping(): GenericColumnMapping {
  return {
    date: -1,
    amount: -1,
    direction: -1,
    merchant: -1,
    category: -1,
    note: -1,
    product: -1,
    type: -1,
    txnId: -1,
  };
}

function trimTrailingEmpty(headers: readonly string[]): string[] {
  let last = headers.length - 1;
  while (last >= 0 && headers[last].trim() === '') last -= 1;
  return headers.slice(0, last + 1);
}

function firstNonEmpty(...cells: string[]): string {
  for (const cell of cells) {
    if (cell !== '' && cell !== '/') return cell;
  }
  return '';
}

export function genericHeaderSignature(headers: readonly string[]): string {
  const normalized = headers.map(normalizeHeader);
  let last = normalized.length - 1;
  while (last >= 0 && normalized[last] === '') last -= 1;
  return normalized.slice(0, last + 1).join('|');
}

export function mappingFromHeader(fields: readonly string[]): GenericColumnMapping {
  const mapping = emptyMapping();
  const occupied = new Set<number>();
  const normalized = fields.map(normalizeHeader);
  for (const field of FIELD_ORDER) {
    const aliases = GENERIC_FIELD_ALIASES[field].map(normalizeHeader);
    for (let i = 0; i < normalized.length; i += 1) {
      if (occupied.has(i)) continue;
      if (aliases.includes(normalized[i])) {
        mapping[field] = i;
        occupied.add(i);
        break;
      }
    }
  }
  return mapping;
}

export function locateGenericHeader(rows: readonly CsvRow[]): number {
  let best = -1;
  let bestScore = -1;
  const limit = Math.min(rows.length, HEADER_SCAN_ROWS);
  for (let i = 0; i < limit; i += 1) {
    const row = rows[i];
    if (row.error) continue;
    const line = row.fields.join(',');
    if (line.includes(':') || line.includes('：')) continue;
    const mapping = mappingFromHeader(row.fields);
    if (mapping.date < 0 || mapping.amount < 0) continue;
    const score = FIELD_ORDER.filter((field) => mapping[field] >= 0).length;
    if (score > bestScore) {
      bestScore = score;
      best = i;
    }
  }
  return best;
}

export function suggestGenericHeaderRow(rows: readonly CsvRow[]): number {
  let best = -1;
  let bestCount = 0;
  const limit = Math.min(rows.length, HEADER_SCAN_ROWS);
  for (let i = 0; i < limit; i += 1) {
    const row = rows[i];
    if (row.error) continue;
    const count = row.fields.filter((field) => field.trim() !== '').length;
    if (count > bestCount) {
      bestCount = count;
      best = i;
    }
  }
  return bestCount >= 2 ? best : -1;
}

export function buildMappingCandidate(rows: readonly CsvRow[]): GenericMappingCandidate | null {
  const headerIndex = suggestGenericHeaderRow(rows);
  if (headerIndex < 0) return null;
  const headers = trimTrailingEmpty(rows[headerIndex].fields.map((field) => field.trim()));
  return {
    headerIndex,
    headers,
    signature: genericHeaderSignature(headers),
    suggestion: mappingFromHeader(headers),
  };
}

export function findSavedMappingMatch(
  rows: readonly CsvRow[],
  saved: Readonly<Record<string, GenericColumnMapping>> | undefined
): { headerIndex: number; mapping: GenericColumnMapping } | null {
  if (!saved) return null;
  const limit = Math.min(rows.length, HEADER_SCAN_ROWS);
  for (let i = 0; i < limit; i += 1) {
    const row = rows[i];
    if (row.error) continue;
    const headers = trimTrailingEmpty(row.fields.map((field) => field.trim()));
    const signature = genericHeaderSignature(headers);
    const mapping = saved[signature];
    if (!mapping) continue;
    if (mapping.date < 0 || mapping.amount < 0 || mapping.date === mapping.amount) continue;
    if (mapping.date >= headers.length || mapping.amount >= headers.length) continue;
    return { headerIndex: i, mapping };
  }
  return null;
}

function validCalendarDate(y: number, m: number, d: number): boolean {
  const time = Date.UTC(y, m - 1, d);
  const check = new Date(time);
  return check.getUTCFullYear() === y && check.getUTCMonth() === m - 1 && check.getUTCDate() === d;
}

function composeDate(
  y: number,
  m: number,
  d: number,
  hh: number,
  mm: number,
  ss: number
): string | null {
  if (m < 1 || m > 12 || d < 1 || d > 31) return null;
  if (hh >= 24 || mm >= 60 || ss >= 60) return null;
  if (!validCalendarDate(y, m, d)) return null;
  return `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

export function normalizeGenericDate(raw: string): string | null {
  const text = raw.trim();
  const dash =
    /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})(?:[ T](\d{1,2}):(\d{1,2})(?::(\d{1,2}))?)?$/.exec(text);
  if (dash) {
    return composeDate(
      Number(dash[1]),
      Number(dash[2]),
      Number(dash[3]),
      Number(dash[4] ?? 0),
      Number(dash[5] ?? 0),
      Number(dash[6] ?? 0)
    );
  }
  const cn = /^(\d{4})年(\d{1,2})月(\d{1,2})日(?:\s+(\d{1,2}):(\d{1,2})(?::(\d{1,2}))?)?$/.exec(
    text
  );
  if (cn) {
    return composeDate(
      Number(cn[1]),
      Number(cn[2]),
      Number(cn[3]),
      Number(cn[4] ?? 0),
      Number(cn[5] ?? 0),
      Number(cn[6] ?? 0)
    );
  }
  const compact = /^(\d{4})(\d{2})(\d{2})$/.exec(text);
  if (compact) {
    return composeDate(Number(compact[1]), Number(compact[2]), Number(compact[3]), 0, 0, 0);
  }
  return null;
}

export function parseGenericAmount(raw: string): { cents: number; negative: boolean } | null {
  let text = raw
    .trim()
    .replace(/[¥￥$]/g, '')
    .replace(/[,，]/g, '')
    .replace(/[\s\u00A0\u3000]/g, '');
  let negative = false;
  const paren = /^[(（](.+)[)）]$/.exec(text);
  if (paren) {
    text = paren[1];
    negative = true;
  } else if (text.startsWith('-') || text.startsWith('\u2212')) {
    text = text.slice(1);
    negative = true;
  } else if (text.startsWith('+')) {
    text = text.slice(1);
  }
  const cents = parseAmountToCents(text);
  if (cents === null) return null;
  return { cents, negative: negative && cents > 0 };
}

export function resolveGenericDirection(
  raw: string,
  negative: boolean
): 'income' | 'expense' | 'neutral' | null {
  const text = raw.trim();
  if (text === '') return negative ? 'expense' : 'income';
  if (INCOME_TOKENS.includes(text)) return 'income';
  if (EXPENSE_TOKENS.includes(text)) return 'expense';
  if (NEUTRAL_TOKENS.includes(text)) return 'neutral';
  return null;
}

function emptyPreview(code: ErrorCode, fromPaste: boolean): PreviewResult {
  return {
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
  };
}

function matchCategory(
  categories: readonly GenericCategoryOption[] | undefined,
  cell: string
): string | undefined {
  if (!categories || cell === '') return undefined;
  const exact = categories.find((option) => option.name.trim() === cell);
  if (exact) return exact.id;
  if (cell.length >= 2) {
    const contains = categories.find(
      (option) => option.name.includes(cell) || cell.includes(option.name.trim())
    );
    if (contains) return contains.id;
  }
  return undefined;
}

export function buildGenericPreviewAt(
  rows: readonly CsvRow[],
  headerIndex: number,
  mapping: GenericColumnMapping,
  input: BuildPreviewInput,
  options?: GenericPreviewOptions
): PreviewResult {
  const fromPaste = input.fromPaste === true;
  try {
    const headerRow = rows[headerIndex];
    const headerLen = headerRow ? headerRow.fields.length : 0;
    const valid =
      headerIndex >= 0 &&
      headerIndex < rows.length &&
      mapping.date >= 0 &&
      mapping.amount >= 0 &&
      mapping.date !== mapping.amount &&
      mapping.date < headerLen &&
      mapping.amount < headerLen;
    if (!valid) return emptyPreview(ErrorCode.HEADER_UNRECOGNIZED, fromPaste);

    const candidates: Candidate[] = [];
    const dates: string[] = [];
    let neutral = 0;
    let errorRows = 0;

    for (let i = headerIndex + 1; i < rows.length; i += 1) {
      const row = rows[i];
      if (row.error) {
        errorRows += 1;
        continue;
      }
      const fieldAt = (index: number): string =>
        index >= 0 ? (row.fields[index] ?? '').trim() : '';
      if (row.fields.every((field) => field.trim() === '')) continue;

      const date = normalizeGenericDate(fieldAt(mapping.date));
      if (!date) {
        errorRows += 1;
        continue;
      }
      const amount = parseGenericAmount(fieldAt(mapping.amount));
      if (!amount) {
        errorRows += 1;
        continue;
      }
      if (amount.cents === 0) {
        neutral += 1;
        continue;
      }

      const directionRaw = mapping.direction >= 0 ? fieldAt(mapping.direction) : '';
      const direction = resolveGenericDirection(directionRaw, amount.negative);
      if (direction === null) {
        errorRows += 1;
        continue;
      }
      if (direction === 'neutral') {
        neutral += 1;
        continue;
      }

      const merchant = normalizeMerchant(
        firstNonEmpty(fieldAt(mapping.merchant), fieldAt(mapping.product), fieldAt(mapping.note))
      );
      const product = fieldAt(mapping.product);
      const type = fieldAt(mapping.type);

      const rawTxnId = fieldAt(mapping.txnId);
      const txnId =
        rawTxnId && rawTxnId !== '/' && !isLossyNumericTxnId(rawTxnId) ? rawTxnId : undefined;

      const categoryCell = mapping.category >= 0 ? fieldAt(mapping.category) : '';
      const categoryId =
        matchCategory(options?.categories, categoryCell) ??
        classify(type, product, merchant, direction);

      dates.push(date);
      candidates.push({
        ...(txnId ? { txnId } : {}),
        date,
        amountCentsOriginal: amount.cents,
        amountInCents: amount.cents,
        merchant,
        categoryId,
        direction,
        rawIndex: row.index,
      });
    }

    const deduped = dedupe({
      candidates,
      existingTxnIds: input.existingTxnIds,
      existingBuckets: input.existingBuckets,
    });
    const range = dates.length > 0 ? `${dates[0]} → ${dates[dates.length - 1]}` : undefined;
    return {
      ok: true,
      rows: deduped.accepted,
      added: deduped.accepted.length,
      skippedByTxnId: deduped.skippedByTxnId,
      skippedByCount: deduped.skippedByCount,
      neutral,
      refundFull: 0,
      errorRows,
      declared: {},
      ...(range ? { monthRange: range } : {}),
      selfChecked: true,
      differences: [],
      fromPaste,
    };
  } catch {
    return emptyPreview(ErrorCode.PARSE_ABORTED, fromPaste);
  }
}

export function buildGenericPreviewFromRows(
  rows: readonly CsvRow[],
  input: BuildPreviewInput,
  options?: GenericPreviewOptions
): PreviewResult {
  const fromPaste = input.fromPaste === true;
  const headerIndex = locateGenericHeader(rows);
  if (headerIndex < 0) return emptyPreview(ErrorCode.HEADER_UNRECOGNIZED, fromPaste);
  const mapping = mappingFromHeader(rows[headerIndex].fields);
  return buildGenericPreviewAt(rows, headerIndex, mapping, input, options);
}
