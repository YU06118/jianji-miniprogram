/**
 * 通用账单预览：解析结果 → 去重 → 与官方汇总自校验。
 *
 * 复用微信模块已有的 dedupe / bucketKey / 声明行正则，保证两种账单的去重口径完全一致：
 *   有单号 → 按单号去重；无单号 → 按「日期 + 原始金额 + 商户 + 分类」计数对齐。
 */

import {
  DECLARED_EXPENSE_RE,
  DECLARED_INCOME_RE,
  DECLARED_NEUTRAL_RE,
  DECLARED_TOTAL_RE,
  ErrorCode,
  dedupe,
  parseAmountToCents,
} from '../wechat-import.service';
import type { DeclaredCounts, PreviewDifference, PreviewResult } from '../wechat-import.service';
import { parseAlipay, resolveAlipayColumns } from './adapters/alipay';
import type { BillTable } from './types';

export interface BuildBillPreviewInput {
  table: BillTable;
  existingTxnIds: ReadonlySet<string>;
  existingBuckets: ReadonlyMap<string, number>;
  /** 格式层统计出的列数不匹配行 */
  malformed?: number;
  /** 表头之外的说明行（含页脚汇总），用于读取官方声明笔数 */
  declaredLines?: readonly (readonly string[])[];
  fromPaste?: boolean;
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

function readDeclared(lines: readonly (readonly string[])[]): DeclaredCounts {
  const declared: DeclaredCounts = {};
  for (const fields of lines) {
    const line = fields.join(' ');
    const total = DECLARED_TOTAL_RE.exec(line);
    if (total) declared.total = Number(total[1]);
    const income = DECLARED_INCOME_RE.exec(line);
    if (income) {
      declared.income = Number(income[1]);
      if (income[2]) declared.incomeAmount = parseAmountToCents(income[2]) ?? undefined;
    }
    // 「不计收支：N 笔」里也含「支出：N 笔」，必须先排除，否则会把中性交易算成支出
    const isNeutralLine = line.includes('不计收支') || line.includes('不计入');
    if (!isNeutralLine) {
      const expense = DECLARED_EXPENSE_RE.exec(line);
      if (expense) {
        declared.expense = Number(expense[1]);
        if (expense[2]) declared.expenseAmount = parseAmountToCents(expense[2]) ?? undefined;
      }
    }
    const neutral = DECLARED_NEUTRAL_RE.exec(line);
    if (neutral) {
      declared.neutral = Number(neutral[1]);
      if (neutral[2]) declared.neutralAmount = parseAmountToCents(neutral[2]) ?? undefined;
    }
  }
  return declared;
}

function monthRangeOf(dates: readonly string[]): string | undefined {
  if (dates.length === 0) return undefined;
  const sorted = [...dates].sort();
  const first = sorted[0];
  const last = sorted[sorted.length - 1];
  return first === last ? first : `${first} → ${last}`;
}

export function buildAlipayPreview(input: BuildBillPreviewInput): PreviewResult {
  const fromPaste = input.fromPaste === true;
  const table = input.table;
  if (!resolveAlipayColumns(table.headers)) {
    return emptyPreview(ErrorCode.HEADER_UNRECOGNIZED, fromPaste);
  }

  const outcome = parseAlipay(table, input.malformed ?? 0);
  const deduped = dedupe({
    candidates: outcome.candidates,
    existingTxnIds: input.existingTxnIds,
    existingBuckets: input.existingBuckets,
  });

  const declared = fromPaste ? {} : readDeclared(input.declaredLines ?? []);
  const differences: PreviewDifference[] = [];
  let selfChecked = true;

  if (!fromPaste && declared.total !== undefined) {
    const keys: Array<'income' | 'expense' | 'neutral'> = ['income', 'expense', 'neutral'];
    for (const key of keys) {
      const declaredCount = declared[key];
      const parsedCount = outcome.parsedCount[key];
      const declaredAmount = declared[`${key}Amount`];
      const parsedAmount = outcome.parsedAmount[key];
      const mismatch =
        (declaredCount !== undefined && declaredCount !== parsedCount) ||
        (declaredAmount !== undefined && declaredAmount !== parsedAmount);
      if (mismatch) {
        selfChecked = false;
        differences.push({
          category: key,
          ...(declaredCount !== undefined ? { declaredCount } : {}),
          parsedCount,
          ...(declaredAmount !== undefined ? { declaredAmount } : {}),
          parsedAmount,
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
  }

  const dates = deduped.accepted.map((item) => item.date);
  const monthRange = monthRangeOf(dates);

  return {
    ok: true,
    rows: deduped.accepted,
    added: deduped.accepted.length,
    skippedByTxnId: deduped.skippedByTxnId,
    skippedByCount: deduped.skippedByCount,
    neutral: outcome.neutral,
    refundFull: outcome.refundFull,
    errorRows: outcome.errorRows,
    declared,
    ...(monthRange ? { monthRange } : {}),
    selfChecked,
    differences,
    fromPaste,
  };
}

/** 供页面判断「这份表到底是不是支付宝」用，避免重复解析。 */
export function isAlipayTable(table: BillTable): boolean {
  return resolveAlipayColumns(table.headers) !== null;
}
