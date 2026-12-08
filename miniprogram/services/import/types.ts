/**
 * 账单导入的统一中间结构。
 *
 * 分层约定：
 *   格式层（csv / xlsx / zip）只负责把文件变成 BillTable；
 *   语义层（adapters/*）只负责把 BillTable 变成 Candidate[]。
 * 新增一种格式不需要改动语义层，新增一家账单来源不需要改动格式层。
 */

import type { Candidate } from '../wechat-import.service';

/** 已归一化表头的二维表。列宽固定，行内字段数与 headers 等长。 */
export interface BillTable {
  /** 表头，已做归一化（去空白、全角括号转半角） */
  headers: readonly string[];
  /** 数据行 */
  rows: readonly (readonly string[])[];
  /** 来源文件名，用于提示文案 */
  sourceName: string;
}

/** 语义层解析结果：纯统计，不写库。 */
export interface ParseOutcome {
  candidates: Candidate[];
  /** 不计收支（余额宝转入转出、还款等） */
  neutral: number;
  /** 全额退款或退款后净额为 0 */
  refundFull: number;
  /** 无法识别的行 */
  errorRows: number;
  /** 交易关闭 / 已取消 / 等待付款 */
  closed: number;
  parsedCount: { income: number; expense: number; neutral: number };
  parsedAmount: { income: number; expense: number; neutral: number; refund: number };
}

export function emptyOutcome(): ParseOutcome {
  return {
    candidates: [],
    neutral: 0,
    refundFull: 0,
    errorRows: 0,
    closed: 0,
    parsedCount: { income: 0, expense: 0, neutral: 0 },
    parsedAmount: { income: 0, expense: 0, neutral: 0, refund: 0 },
  };
}
