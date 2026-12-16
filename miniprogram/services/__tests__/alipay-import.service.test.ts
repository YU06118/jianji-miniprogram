import {
  ALIPAY_PROFILES,
  buildAlipayPreview,
  locateAlipayHeader,
  normalizeAlipayDate,
} from '../alipay-import.service';
import { ErrorCode, splitCsvLine } from '../wechat-import.service';

const CLASSIC_HEADER =
  '交易号,商家订单号,交易创建时间,付款时间,最近修改时间,交易来源地,类型,交易对方,商品名称,金额（元）,收/支,交易状态,服务费（元）,成功退款（元）,备注,资金状态';

function classicRow(
  txn: string,
  time: string,
  type: string,
  party: string,
  product: string,
  amount: string,
  direction: string,
  status: string,
  refund: string = '0.00'
): string {
  return [
    txn,
    'm1',
    time,
    time,
    time,
    '支付宝',
    type,
    party,
    product,
    amount,
    direction,
    status,
    '0.00',
    refund,
    '',
    '已支出',
  ].join(',');
}

describe('alipay-import.service', () => {
  it('经典版表头定位与日期归一', () => {
    const rows = splitCsvLine(`支付宝交易记录明细查询\n${CLASSIC_HEADER}\n`);
    const located = locateAlipayHeader(rows);
    expect(located?.index).toBe(1);
    expect(located?.profile.id).toBe('alipay-classic');
    expect(normalizeAlipayDate('2026/1/5 12:30:00')).toBe('2026-01-05');
    expect(normalizeAlipayDate('2026年03月08日')).toBe('2026-03-08');
    expect(normalizeAlipayDate('2026-13-01')).toBeNull();
    expect(ALIPAY_PROFILES.map((p) => p.id)).toContain('alipay-compact');
  });

  it('解析支出收入、关闭中性、退款与错误行', () => {
    const text = [
      '支付宝交易记录明细查询',
      CLASSIC_HEADER,
      classicRow(
        't1',
        '2026-01-02 09:00:00',
        '餐饮美食',
        '学校食堂',
        '午餐',
        '15.50',
        '支出',
        '交易成功'
      ),
      classicRow(
        't2',
        '2026-01-03 10:00:00',
        '工资',
        '某公司',
        '一月工资',
        '5000.00',
        '收入',
        '交易成功'
      ),
      classicRow(
        't3',
        '2026-01-04 11:00:00',
        '日用百货',
        '超市',
        '纸巾',
        '30.00',
        '支出',
        '交易关闭'
      ),
      classicRow(
        't4',
        '2026-01-05 12:00:00',
        '交通出行',
        '打车',
        '快车',
        '20.00',
        '支出',
        '交易成功',
        '5.00'
      ),
      'bad-date-line',
      '',
    ].join('\n');
    const preview = buildAlipayPreview({
      text,
      existingTxnIds: new Set<string>(),
      existingBuckets: new Map<string, number>(),
    });
    expect(preview.ok).toBe(true);
    expect(preview.added).toBe(3);
    expect(preview.neutral).toBe(1);
    expect(preview.errorRows).toBe(1);
    const expense = preview.rows.find((r) => r.txnId === 't1');
    expect(expense?.amountInCents).toBe(1550);
    expect(expense?.categoryId).toBe('preset-0');
    const refunded = preview.rows.find((r) => r.txnId === 't4');
    expect(refunded?.amountInCents).toBe(1500);
    expect(refunded?.amountCentsOriginal).toBe(2000);
    const income = preview.rows.find((r) => r.txnId === 't2');
    expect(income?.direction).toBe('income');
    expect(income?.categoryId).toBe('preset-6');
    expect(preview.monthRange).toBe('2026-01-02 → 2026-01-05');
  });

  it('单号去重与重复批次计数', () => {
    const text = [
      CLASSIC_HEADER,
      classicRow(
        'dup-1',
        '2026-02-01 08:00:00',
        '餐饮',
        '食堂',
        '早餐',
        '8.00',
        '支出',
        '交易成功'
      ),
      classicRow(
        'new-1',
        '2026-02-02 08:00:00',
        '餐饮',
        '食堂',
        '早餐',
        '8.00',
        '支出',
        '交易成功'
      ),
    ].join('\n');
    const preview = buildAlipayPreview({
      text,
      existingTxnIds: new Set<string>(['dup-1']),
      existingBuckets: new Map<string, number>(),
      fromPaste: true,
    });
    expect(preview.ok).toBe(true);
    expect(preview.added).toBe(1);
    expect(preview.skippedByTxnId).toBe(1);
    expect(preview.rows[0].txnId).toBe('new-1');
  });

  it('精简版表头与未知表头', () => {
    const text = [
      '交易时间,交易分类,交易对方,对方账号,商品说明,收/支,金额,收/付款方式,交易状态,交易订单号,商家订单号,备注',
      '2026-03-01 10:00:00,餐饮美食,面馆,a@b,牛肉面,支出,22.00,余额宝,交易成功,A-1,M-1,',
    ].join('\n');
    const compact = buildAlipayPreview({
      text,
      existingTxnIds: new Set<string>(),
      existingBuckets: new Map<string, number>(),
    });
    expect(compact.ok).toBe(true);
    expect(compact.rows[0].amountInCents).toBe(2200);
    expect(compact.rows[0].categoryId).toBe('preset-0');

    const unknown = buildAlipayPreview({
      text: 'a,b,c\n1,2,3',
      existingTxnIds: new Set<string>(),
      existingBuckets: new Map<string, number>(),
    });
    expect(unknown.ok).toBe(false);
    expect(unknown.code).toBe(ErrorCode.HEADER_UNRECOGNIZED);
  });
});
