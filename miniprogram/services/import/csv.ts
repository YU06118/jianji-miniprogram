/**
 * CSV → BillTable。
 *
 * 复用微信账单模块里已经验证过的 RFC 4180 状态机（splitCsvLine），
 * 这里只负责「找表头 / 切出表体 / 统计异常行」，不做任何字段语义判断。
 */

import { normalizeHeader, splitCsvLine } from '../wechat-import.service';
import type { BillTable } from './types';

export type HeaderMatcher = (row: readonly string[]) => boolean;

export interface ScanResult {
  table: BillTable | null;
  /** 表头之前的说明行（各家账单的汇总数字都在这里） */
  preamble: readonly (readonly string[])[];
  /** 表头之后的所有行，含列数不匹配的汇总/页脚行 */
  tail: readonly (readonly string[])[];
  /** 列数与表头不一致的数据行（不含纯空行） */
  malformed: number;
}

function isBlankRow(fields: readonly string[]): boolean {
  return fields.every((field) => field.trim() === '');
}

/** 数据行必然含日期；页脚汇总行不含，用它把「格式错误」和「说明行」区分开 */
function looksLikeDataRow(fields: readonly string[]): boolean {
  return fields.some((field) => /\d{4}-\d{2}-\d{2}/.test(field));
}

/**
 * 扫描表头并切分表体。
 * @param matcher 判断某一行是否为表头，由各适配器提供
 */
export function scanCsv(text: string, matcher: HeaderMatcher, sourceName: string): ScanResult {
  const parsed = splitCsvLine(text);
  for (let i = 0; i < parsed.length; i += 1) {
    const row = parsed[i];
    if (row.error) continue;
    if (isBlankRow(row.fields)) continue;
    if (!matcher(row.fields)) continue;

    const headers = row.fields.map(normalizeHeader);
    const rows: string[][] = [];
    const tail: string[][] = [];
    let malformed = 0;

    for (let j = i + 1; j < parsed.length; j += 1) {
      const body = parsed[j];
      const fields = body.fields;
      const blank = isBlankRow(fields);
      tail.push(fields);
      if (body.error) {
        if (!blank && looksLikeDataRow(fields)) malformed += 1;
        continue;
      }
      if (blank) continue;
      if (fields.length !== headers.length) {
        // 页脚汇总行（共 N 笔记录 / 分隔线）列数天然不同，不能算作无法识别的数据行
        if (looksLikeDataRow(fields)) malformed += 1;
        continue;
      }
      rows.push(fields);
    }

    return {
      table: { headers, rows, sourceName },
      preamble: parsed.slice(0, i).map((item) => item.fields),
      tail,
      malformed,
    };
  }
  return { table: null, preamble: [], tail: [], malformed: 0 };
}
