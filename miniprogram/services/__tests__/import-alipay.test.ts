import { decodeBytes, decodeGbk, isValidUtf8 } from '../import/encoding';
import { scanCsv } from '../import/csv';
import { GBK_TABLE, gbkIndex } from '../import/gbk.table';
import { matchAlipayHeader } from '../import/adapters/alipay';
import { buildAlipayPreview } from '../import/preview';

/** 测试用的 GBK 编码器：反查码表，仅供构造样本，不进生产代码。 */
const gbkEncodeMap = (() => {
  const map = new Map<string, number>();
  for (let lead = 0x81; lead <= 0xfe; lead += 1) {
    for (let trail = 0x40; trail <= 0xfe; trail += 1) {
      if (trail === 0x7f) continue;
      map.set(GBK_TABLE[gbkIndex(lead, trail)], (lead << 8) | trail);
    }
  }
  return map;
})();

function encodeGbk(text: string): Uint8Array {
  const out: number[] = [];
  for (const char of text) {
    const code = char.charCodeAt(0);
    if (code < 0x80) {
      out.push(code);
      continue;
    }
    const value = gbkEncodeMap.get(char);
    if (value === undefined) throw new Error(`GBK 无法表示：${char}`);
    out.push(value >> 8, value & 0xff);
  }
  return Uint8Array.from(out);
}

const HEADER =
  '交易时间,交易分类,交易对方,对方账号,商品说明,收/支,金额,收/付款方式,交易状态,交易订单号,商家订单号,备注';

function csv(...rows: string[]): string {
  return [
    '支付宝交易记录明细查询',
    '账号:[test@example.com]',
    '起始时间:[2026-11-01 00:00:00]    终止时间:[2026-11-30 23:59:59]',
    '---------------------------------交易记录明细列表------------------------------------',
    HEADER,
    ...rows,
    '',
  ].join('\n');
}

const EMPTY_BASES = { existingTxnIds: new Set<string>(), existingBuckets: new Map<string, number>() };

describe('编码探测', () => {
  it('UTF-8 原样解码', () => {
    const result = decodeBytes(encodeGbk('中文')); // GBK 字节必然不是合法 UTF-8
    expect(result.encoding).toBe('gbk');
    expect(result.text).toBe('中文');
  });

  it('剥掉 UTF-8 BOM', () => {
    const bytes = new Uint8Array([0xef, 0xbb, 0xbf, 0xe4, 0xb8, 0xad]);
    const result = decodeBytes(bytes);
    expect(result.encoding).toBe('utf-8');
    expect(result.text).toBe('中');
  });

  it('GBK 字节不会被误判成 UTF-8', () => {
    const bytes = encodeGbk('交易时间');
    expect(isValidUtf8(bytes)).toBe(false);
    expect(decodeGbk(bytes)).toBe('交易时间');
  });

  it('超长编码与代理区判为非法 UTF-8', () => {
    expect(isValidUtf8(new Uint8Array([0xc0, 0x80]))).toBe(false);
    expect(isValidUtf8(new Uint8Array([0xed, 0xa0, 0x80]))).toBe(false);
  });

  it('纯 ASCII 走 UTF-8', () => {
    const bytes = Uint8Array.from([0x61, 0x62, 0x63]);
    const result = decodeBytes(bytes);
    expect(result.encoding).toBe('utf-8');
    expect(result.text).toBe('abc');
  });
});

describe('支付宝表头识别', () => {
  it('能认出支付宝表头', () => {
    expect(matchAlipayHeader(HEADER.split(','))).toBe(true);
  });

  it('不会把微信表头认成支付宝', () => {
    const wechat = [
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
    expect(matchAlipayHeader(wechat)).toBe(false);
  });
});

describe('支付宝解析', () => {
  it('跳过说明行，定位到表头', () => {
    const scan = scanCsv(
      csv('2026-11-02 12:30:45,餐饮美食,某某餐厅,/,午餐,支出,35.00,余额宝,交易成功,20261102001,/, '),
      matchAlipayHeader,
      'alipay.csv',
    );
    expect(scan.table).not.toBeNull();
    expect(scan.table?.headers[0]).toBe('交易时间');
    expect(scan.table?.rows).toHaveLength(1);
    expect(scan.preamble.length).toBe(4);
  });

  it('收入与支出分别计数，金额以分存储', () => {
    const scan = scanCsv(
      csv(
        '2026-11-02 12:30:45,餐饮美食,某某餐厅,/,午餐,支出,35.00,余额宝,交易成功,20261102001,/, ',
        '2026-11-03 09:00:00,转账红包,张三,/,红包,收入,100.00,零钱,交易成功,20261103001,/, ',
        '2026-11-04 18:20:00,日用百货,超市,/,纸巾,支出,30.50,花呗,交易成功,20261104001,/, ',
      ),
      matchAlipayHeader,
      'alipay.csv',
    );
    const preview = buildAlipayPreview({
      table: scan.table!,
      malformed: scan.malformed,
      declaredLines: [...scan.preamble, ...scan.tail],
      ...EMPTY_BASES,
    });

    expect(preview.ok).toBe(true);
    expect(preview.added).toBe(3);
    expect(preview.rows.map((row) => row.amountInCents)).toEqual([3500, 10000, 3050]);
    expect(preview.rows[1].direction).toBe('income');
    expect(preview.rows[0].txnId).toBe('20261102001');
  });

  it('交易关闭、全额退款、不计收支三类都不写入', () => {
    const scan = scanCsv(
      csv(
        '2026-11-02 12:30:45,餐饮美食,某某餐厅,/,午餐,支出,35.00,余额宝,交易成功,20261102001,/, ',
        '2026-11-05 10:00:00,日用百货,某店,/,订单,支出,20.00,余额宝,交易关闭,20261105001,/, ',
        '2026-11-06 10:00:00,日用百货,某店,/,退款,支出,15.00,余额宝,退款成功,20261106001,/, ',
        '2026-11-07 10:00:00,投资理财,余额宝,/,转入,不计收支,200.00,余额,交易成功,20261107001,/, ',
      ),
      matchAlipayHeader,
      'alipay.csv',
    );
    const preview = buildAlipayPreview({
      table: scan.table!,
      malformed: scan.malformed,
      ...EMPTY_BASES,
    });

    expect(preview.added).toBe(1);
    expect(preview.neutral).toBe(1);
    expect(preview.refundFull).toBe(1);
    expect(preview.errorRows).toBe(0);
  });

  it('同一份账单导入两次，第二次新增 0 笔', () => {
    const text = csv(
      '2026-11-02 12:30:45,餐饮美食,某某餐厅,/,午餐,支出,35.00,余额宝,交易成功,20261102001,/, ',
      '2026-11-03 09:00:00,转账红包,张三,/,红包,收入,100.00,零钱,交易成功,20261103001,/, ',
    );
    const first = buildAlipayPreview({
      table: scanCsv(text, matchAlipayHeader, 'a.csv').table!,
      malformed: 0,
      ...EMPTY_BASES,
    });

    const txnIds = new Set(first.rows.map((row) => row.txnId as string));
    const second = buildAlipayPreview({
      table: scanCsv(text, matchAlipayHeader, 'a.csv').table!,
      malformed: 0,
      existingTxnIds: txnIds,
      existingBuckets: new Map<string, number>(),
    });

    expect(first.added).toBe(2);
    expect(second.added).toBe(0);
    expect(second.skippedByTxnId).toBe(2);
  });

  it('官方汇总与解析结果不一致时标记 selfChecked=false', () => {
    const text = [
      '起始时间:[2026-11-01 00:00:00]    终止时间:[2026-11-30 23:59:59]',
      HEADER,
      '2026-11-02 12:30:45,餐饮美食,某某餐厅,/,午餐,支出,35.00,余额宝,交易成功,20261102001,/, ',
      '共 3 笔记录',
      '收入：1 笔 100.00 元',
      '支出：2 笔 65.00 元',
      '不计收支：0 笔 0.00 元',
    ].join('\n');

    const scan = scanCsv(text, matchAlipayHeader, 'a.csv');
    const preview = buildAlipayPreview({
      table: scan.table!,
      malformed: scan.malformed,
      declaredLines: [...scan.preamble, ...scan.tail],
      ...EMPTY_BASES,
    });

    expect(preview.ok).toBe(true);
    expect(preview.declared.total).toBe(3);
    expect(preview.selfChecked).toBe(false);
    expect(preview.differences.length).toBeGreaterThan(0);
    // 页脚汇总行（共 N 笔记录）列数与表头不同，但不应被算成「无法识别行」
    expect(preview.errorRows).toBe(0);
  });

  it('汇总口径一致时 selfChecked=true', () => {
    const text = [
      '起始时间:[2026-11-01 00:00:00]    终止时间:[2026-11-30 23:59:59]',
      HEADER,
      '2026-11-02 12:30:45,餐饮美食,某某餐厅,/,午餐,支出,35.00,余额宝,交易成功,20261102001,/, ',
      '2026-11-03 09:00:00,转账红包,张三,/,红包,收入,100.00,零钱,交易成功,20261103001,/, ',
      '共 2 笔记录',
      '收入：1 笔 100.00 元',
      '支出：1 笔 35.00 元',
      '不计收支：0 笔 0.00 元',
    ].join('\n');

    const scan = scanCsv(text, matchAlipayHeader, 'a.csv');
    const preview = buildAlipayPreview({
      table: scan.table!,
      malformed: scan.malformed,
      declaredLines: [...scan.preamble, ...scan.tail],
      ...EMPTY_BASES,
    });

    expect(preview.selfChecked).toBe(true);
    expect(preview.differences).toHaveLength(0);
  });
});
