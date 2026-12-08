/**
 * 支付宝账单适配器。
 *
 * 支付宝导出的 CSV 是 GBK 编码，列名与微信完全不同：
 *   微信：交易时间 / 交易类型 / 交易对方 / 商品 / 收-支 / 金额(元) / 当前状态 / 交易单号
 *   支付宝：交易时间 / 交易分类 / 交易对方 / 商品说明 / 收-支 / 金额 / 交易状态 / 交易订单号
 *
 * 两版支付宝账单并存（旧版以「交易号 + 交易创建时间」为主键，新版以「交易订单号 + 交易时间」为主键），
 * 所以列名用别名表兼容，不写死某一种。
 */

import {
  DATE_RE,
  classify,
  normalizeHeader,
  normalizeMerchant,
  parseAmountToCents,
} from '../../wechat-import.service';
import type { Candidate } from '../../wechat-import.service';
import { emptyOutcome } from '../types';
import type { BillTable, ParseOutcome } from '../types';

const TIME_ALIASES = ['交易时间', '交易创建时间', '付款时间'];
const TYPE_ALIASES = ['交易分类', '类型'];
const PARTY_ALIASES = ['交易对方', '对方账号'];
const PRODUCT_ALIASES = ['商品说明', '商品名称'];
const DIRECTION_ALIASES = ['收/支', '收支'];
const AMOUNT_ALIASES = ['金额', '金额（元）', '金额(元)'];
const STATUS_ALIASES = ['交易状态', '资金状态'];
const TXN_ALIASES = ['交易订单号', '交易号', '商家订单号'];
const REFUND_ALIASES = ['成功退款（元）', '成功退款', '退款金额'];

const REFUND_TOKENS = ['退款成功', '已全额退款', '全额退款', '已退款'];
const CLOSED_TOKENS = ['交易关闭', '已关闭', '等待付款', '已取消', '交易失败', '已失效'];
const SUCCESS_TOKENS = [
  '交易成功',
  '支付成功',
  '已收钱',
  '已收款',
  '收款成功',
  '充值完成',
  '提现成功',
  '转账成功',
  '已存入零钱',
  '已到账',
  '还款成功',
];

/**
 * 表头识别。
 * 支付宝与微信都有「收/支」列，靠「交易单号 / 当前状态」把微信排除，
 * 再靠支付宝独有列名（交易订单号 / 交易号 / 交易分类 / 商品说明）确认。
 */
export function matchAlipayHeader(row: readonly string[]): boolean {
  const set = new Set(row.map(normalizeHeader));
  const has = (token: string): boolean => set.has(normalizeHeader(token));
  if (has('交易单号') || has('当前状态')) return false;
  if (!has('收/支')) return false;
  return has('交易订单号') || has('交易号') || has('交易分类') || has('商品说明') || has('商品名称');
}

function pickColumn(headers: readonly string[], aliases: readonly string[]): number {
  for (const alias of aliases) {
    const index = headers.indexOf(normalizeHeader(alias));
    if (index >= 0) return index;
  }
  return -1;
}

interface AlipayColumns {
  time: number;
  type: number;
  party: number;
  product: number;
  direction: number;
  amount: number;
  status: number;
  txn: number;
  refund: number;
}

/** 必需列为 时间 / 金额 / 收-支，其余可选。缺必需列返回 null。 */
export function resolveAlipayColumns(headers: readonly string[]): AlipayColumns | null {
  const columns: AlipayColumns = {
    time: pickColumn(headers, TIME_ALIASES),
    type: pickColumn(headers, TYPE_ALIASES),
    party: pickColumn(headers, PARTY_ALIASES),
    product: pickColumn(headers, PRODUCT_ALIASES),
    direction: pickColumn(headers, DIRECTION_ALIASES),
    amount: pickColumn(headers, AMOUNT_ALIASES),
    status: pickColumn(headers, STATUS_ALIASES),
    txn: pickColumn(headers, TXN_ALIASES),
    refund: pickColumn(headers, REFUND_ALIASES),
  };
  if (columns.time < 0 || columns.amount < 0 || columns.direction < 0) return null;
  return columns;
}

function containsAny(text: string, tokens: readonly string[]): boolean {
  return tokens.some((token) => text.includes(token));
}

function readCell(row: readonly string[], index: number): string {
  return index >= 0 && index < row.length ? row[index].trim() : '';
}

/**
 * 解析表体。
 * @param malformed 格式层已经判定为列数不匹配的行数
 */
export function parseAlipay(table: BillTable, malformed: number): ParseOutcome {
  const outcome = emptyOutcome();
  outcome.errorRows += malformed;

  const columns = resolveAlipayColumns(table.headers);
  if (!columns) {
    outcome.errorRows += table.rows.length;
    return outcome;
  }

  table.rows.forEach((row, index) => {
    const date = readCell(row, columns.time).slice(0, 10);
    if (!DATE_RE.test(date)) {
      outcome.errorRows += 1;
      return;
    }

    const original = parseAmountToCents(readCell(row, columns.amount));
    if (original === null || original <= 0) {
      outcome.errorRows += 1;
      return;
    }

    const status = readCell(row, columns.status);
    if (status && containsAny(status, CLOSED_TOKENS)) {
      outcome.closed += 1;
      return;
    }

    const directionRaw = readCell(row, columns.direction);
    const direction: 'income' | 'expense' | 'neutral' =
      directionRaw === '收入' ? 'income' : directionRaw === '支出' ? 'expense' : 'neutral';

    const refundCents = parseAmountToCents(readCell(row, columns.refund)) ?? 0;
    let writeAmount = original;

    if (status && containsAny(status, REFUND_TOKENS)) {
      if (refundCents > 0 && refundCents < original) {
        writeAmount = original - refundCents;
      } else {
        outcome.refundFull += 1;
        outcome.parsedAmount.refund += original;
        return;
      }
    } else if (refundCents > 0 && refundCents < original) {
      writeAmount = original - refundCents;
    }

    if (direction === 'neutral') {
      outcome.neutral += 1;
      outcome.parsedCount.neutral += 1;
      outcome.parsedAmount.neutral += original;
      return;
    }

    // 状态列存在但不是已知成功态，一律记异常行：宁可少记，不可错记
    if (status && !containsAny(status, SUCCESS_TOKENS)) {
      outcome.errorRows += 1;
      return;
    }

    const txnRaw = readCell(row, columns.txn);
    const txnId = txnRaw && txnRaw !== '/' ? txnRaw : undefined;
    const party = readCell(row, columns.party);
    const product = readCell(row, columns.product);
    const merchant = normalizeMerchant(party || product) || '未知';

    const candidate: Candidate = {
      ...(txnId ? { txnId } : {}),
      date,
      amountCentsOriginal: original,
      amountInCents: writeAmount,
      merchant,
      categoryId: classify(readCell(row, columns.type), product, merchant),
      direction,
      rawIndex: index,
    };

    outcome.parsedCount[direction] += 1;
    outcome.parsedAmount[direction] += original;
    outcome.candidates.push(candidate);
  });

  return outcome;
}
