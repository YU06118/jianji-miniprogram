// @ts-expect-error node 测试环境提供 fs 模块
import * as fs from 'fs';
// @ts-expect-error node 测试环境提供 path 模块
import * as path from 'path';
import {
  ErrorCode,
  FAILURE_COPY,
  WECHAT_HEADER_TOKENS,
  applyWechatImport,
  buildPreview,
} from '../wechat-import.service';
import type { Candidate } from '../wechat-import.service';
import {
  MAX_BILL_FILE_BYTES,
  MAX_STORAGE_BYTES,
  classifyBillExtension,
  decodeCsvBytes,
  previewBillBytes,
  previewCsvText,
  resolveEmptyPreviewMessage,
  wouldExceedStorage,
} from '../bill-import.service';
import {
  genericHeaderSignature,
  normalizeGenericDate,
  parseGenericAmount,
  resolveGenericDirection,
} from '../generic-import.service';
import { XLS_FIXTURE_BASE64 } from './xls-fixture';

function emptyCtx(): {
  existingTxnIds: Set<string>;
  existingBuckets: Map<string, number>;
} {
  return { existingTxnIds: new Set(), existingBuckets: new Map() };
}

function u16(value: number): number[] {
  return [value & 0xff, (value >>> 8) & 0xff];
}

function u32(value: number): number[] {
  return [value & 0xff, (value >>> 8) & 0xff, (value >>> 16) & 0xff, (value >>> 24) & 0xff];
}

function crc32(bytes: readonly number[]): number {
  let crc = 0xffffffff;
  for (const byte of bytes) {
    crc ^= byte & 0xff;
    for (let bit = 0; bit < 8; bit += 1) {
      crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
    }
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function utf8Encode(text: string): number[] {
  const out: number[] = [];
  for (let i = 0; i < text.length; i += 1) {
    const cp = text.codePointAt(i) ?? 0;
    if (cp > 0xffff) i += 1;
    if (cp < 0x80) {
      out.push(cp);
    } else if (cp < 0x800) {
      out.push(0xc0 | (cp >> 6), 0x80 | (cp & 0x3f));
    } else if (cp < 0x10000) {
      out.push(0xe0 | (cp >> 12), 0x80 | ((cp >> 6) & 0x3f), 0x80 | (cp & 0x3f));
    } else {
      out.push(
        0xf0 | (cp >> 18),
        0x80 | ((cp >> 12) & 0x3f),
        0x80 | ((cp >> 6) & 0x3f),
        0x80 | (cp & 0x3f)
      );
    }
  }
  return out;
}

function asciiBytes(text: string): Uint8Array {
  const out = new Uint8Array(text.length);
  for (let i = 0; i < text.length; i += 1) out[i] = text.charCodeAt(i) & 0xff;
  return out;
}

function buildStoredZip(entries: ReadonlyArray<{ name: string; text: string }>): Uint8Array {
  const local: number[] = [];
  const central: number[] = [];
  for (const entry of entries) {
    const nameBytes = utf8Encode(entry.name);
    const data = utf8Encode(entry.text);
    const checksum = crc32(data);
    const offset = local.length;
    local.push(
      ...u32(0x04034b50),
      ...u16(20),
      ...u16(0x0800),
      ...u16(0),
      ...u16(0),
      ...u16(0),
      ...u32(checksum),
      ...u32(data.length),
      ...u32(data.length),
      ...u16(nameBytes.length),
      ...u16(0),
      ...nameBytes,
      ...data
    );
    central.push(
      ...u32(0x02014b50),
      ...u16(20),
      ...u16(20),
      ...u16(0x0800),
      ...u16(0),
      ...u16(0),
      ...u16(0),
      ...u32(checksum),
      ...u32(data.length),
      ...u32(data.length),
      ...u16(nameBytes.length),
      ...u16(0),
      ...u16(0),
      ...u16(0),
      ...u16(0),
      ...u32(0),
      ...u32(offset),
      ...nameBytes
    );
  }
  const cdOffset = local.length;
  const eocd = [
    ...u32(0x06054b50),
    ...u16(0),
    ...u16(0),
    ...u16(entries.length),
    ...u16(entries.length),
    ...u32(central.length),
    ...u32(cdOffset),
    ...u16(0),
  ];
  return new Uint8Array([...local, ...central, ...eocd]);
}

function xmlEscape(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function colRef(index: number): string {
  let n = index + 1;
  let ref = '';
  while (n > 0) {
    const rem = (n - 1) % 26;
    ref = String.fromCharCode(65 + rem) + ref;
    n = Math.floor((n - 1) / 26);
  }
  return ref;
}

function buildXlsx(rows: readonly (readonly string[])[]): Uint8Array {
  const rowXml = rows
    .map((cells, r) => {
      const cellXml = cells
        .map(
          (value, c) =>
            `<c r="${colRef(c)}${r + 1}" t="inlineStr"><is><t xml:space="preserve">${xmlEscape(value)}</t></is></c>`
        )
        .join('');
      return `<row r="${r + 1}">${cellXml}</row>`;
    })
    .join('');
  const worksheet = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>${rowXml}</sheetData></worksheet>`;
  const workbook = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="账单" sheetId="1" r:id="rId1"/></sheets></workbook>`;
  const rels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/></Relationships>`;
  return buildStoredZip([
    { name: 'xl/workbook.xml', text: workbook },
    { name: 'xl/_rels/workbook.xml.rels', text: rels },
    { name: 'xl/worksheets/sheet1.xml', text: worksheet },
  ]);
}

function buildMultiSheetXlsx(
  sheets: ReadonlyArray<{ name: string; rows: readonly (readonly string[])[] }>
): Uint8Array {
  const sheetXmls = sheets.map((sheet) => {
    const rowXml = sheet.rows
      .map((cells, r) => {
        const cellXml = cells
          .map(
            (value, c) =>
              `<c r="${colRef(c)}${r + 1}" t="inlineStr"><is><t xml:space="preserve">${xmlEscape(value)}</t></is></c>`
          )
          .join('');
        return `<row r="${r + 1}">${cellXml}</row>`;
      })
      .join('');
    return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>${rowXml}</sheetData></worksheet>`;
  });
  const sheetTags = sheets
    .map(
      (sheet, i) => `<sheet name="${xmlEscape(sheet.name)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`
    )
    .join('');
  const workbook = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>${sheetTags}</sheets></workbook>`;
  const relTags = sheets
    .map(
      (_sheet, i) =>
        `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`
    )
    .join('');
  const rels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${relTags}</Relationships>`;
  return buildStoredZip([
    { name: 'xl/workbook.xml', text: workbook },
    { name: 'xl/_rels/workbook.xml.rels', text: rels },
    ...sheetXmls.map((text, i) => ({ name: `xl/worksheets/sheet${i + 1}.xml`, text })),
  ]);
}

function buildRawXlsx(rowXml: string): Uint8Array {
  const worksheet = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>${rowXml}</sheetData></worksheet>`;
  const workbook = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="账单" sheetId="1" r:id="rId1"/></sheets></workbook>`;
  const rels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/></Relationships>`;
  return buildStoredZip([
    { name: 'xl/workbook.xml', text: workbook },
    { name: 'xl/_rels/workbook.xml.rels', text: rels },
    { name: 'xl/worksheets/sheet1.xml', text: worksheet },
  ]);
}

const B64_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

function base64ToBytes(input: string): Uint8Array {
  const clean = input.replace(/[^A-Za-z0-9+/]/g, '');
  const out: number[] = [];
  for (let i = 0; i < clean.length; i += 4) {
    const a = B64_ALPHABET.indexOf(clean.charAt(i));
    const b = B64_ALPHABET.indexOf(clean.charAt(i + 1));
    const c = B64_ALPHABET.indexOf(clean.charAt(i + 2));
    const d = B64_ALPHABET.indexOf(clean.charAt(i + 3));
    out.push((a << 2) | (b >> 4));
    if (c >= 0) out.push(((b & 15) << 4) | (c >> 2));
    if (d >= 0) out.push(((c & 3) << 6) | d);
  }
  return new Uint8Array(out);
}

interface PdfLine {
  x: number;
  y: number;
  text: string;
}

function buildPdf(
  lines: readonly PdfLine[],
  opts: {
    encrypted?: boolean;
    encryptedHex?: boolean;
    translate?: [number, number];
    filter?: string;
  } = {}
): Uint8Array {
  const map = new Map<string, number>();
  for (const line of lines) {
    for (const ch of line.text) {
      if (!map.has(ch)) map.set(ch, map.size + 1);
    }
  }
  const bf = Array.from(map.entries())
    .map(
      ([ch, code]) =>
        `<${code.toString(16).padStart(4, '0').toUpperCase()}> <${ch
          .charCodeAt(0)
          .toString(16)
          .padStart(4, '0')
          .toUpperCase()}>`
    )
    .join('\n');
  const cmap = `/CIDInit /ProcSet findresource begin\n12 dict begin\nbegincmap\n/CMapName /Test def\n/CMapType 2 def\n1 begincodespacerange\n<0000> <FFFF>\nendcodespacerange\n${map.size} beginbfchar\n${bf}\nendbfchar\nendcmap\nCMapName currentdict /CMap defineresource pop\nend\nend`;
  let content = '';
  if (opts.translate) {
    content += `q 1 0 0 1 ${opts.translate[0]} ${opts.translate[1]} cm\n`;
  }
  for (const line of lines) {
    let hex = '';
    for (const ch of line.text) {
      const code = map.get(ch) ?? 0;
      hex += code.toString(16).padStart(4, '0').toUpperCase();
    }
    content += `BT /F1 10 Tf 1 0 0 1 ${line.x} ${line.y} Tm <${hex}> Tj ET\n`;
  }
  if (opts.translate) content += 'Q\n';
  const objects: string[] = [];
  objects.push('1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n');
  objects.push('2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n');
  objects.push(
    '3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 4 0 R >> >> /Contents 6 0 R >>\nendobj\n'
  );
  objects.push(
    '4 0 obj\n<< /Type /Font /Subtype /Type0 /BaseFont /Test /Encoding /Identity-H /ToUnicode 5 0 R >>\nendobj\n'
  );
  objects.push(`5 0 obj\n<< /Length ${cmap.length} >>\nstream\n${cmap}\nendstream\nendobj\n`);
  const contentDict = opts.filter
    ? `<< /Length ${content.length} /Filter /${opts.filter} >>`
    : `<< /Length ${content.length} >>`;
  objects.push(`6 0 obj\n${contentDict}\nstream\n${content}\nendstream\nendobj\n`);
  if (opts.encrypted || opts.encryptedHex) {
    objects[0] = '1 0 obj\n<< /Type /Catalog /Pages 2 0 R /Encrypt 7 0 R >>\nendobj\n';
    objects.push(
      opts.encryptedHex
        ? '7 0 obj\n<< /Filter /Standard /O <616263> /U <646566> >>\nendobj\n'
        : '7 0 obj\n<< /Filter /Standard /O (abc) /U (def) >>\nendobj\n'
    );
  }
  return asciiBytes(`%PDF-1.4\n${objects.join('')}%%EOF`);
}

const PDF_XS = [40, 160, 215, 270, 320, 375, 420, 490];

function wechatPdfLines(opts: { withMerchantCol?: boolean; noRows?: boolean } = {}): PdfLine[] {
  const withMerchant = opts.withMerchantCol !== false;
  const headers = [
    '交易单号',
    '交易时间',
    '交易类型',
    '收/支/其他',
    '交易方式',
    '金额(元)',
    '交易对方',
  ];
  if (withMerchant) headers.push('商户单号');
  const xs = withMerchant ? PDF_XS : PDF_XS.slice(0, 7);
  const lines: PdfLine[] = [
    { x: 40, y: 760, text: '微信支付交易明细证明' },
    { x: 40, y: 720, text: '交易时间段：2025-05-19 至 2025-05-22' },
  ];
  headers.forEach((header, index) => {
    lines.push({ x: xs[index] ?? 0, y: 650, text: header });
  });
  if (!opts.noRows) {
    const row = [
      '4200001234202505201234567890',
      '2025-05-20 12:30:00',
      '商户消费',
      '支出',
      '零钱',
      '12.34',
      '测试商户',
    ];
    if (withMerchant) row.push('M001');
    row.forEach((value, index) => {
      lines.push({ x: xs[index] ?? 0, y: 600, text: value });
    });
  }
  lines.push({ x: 40, y: 80, text: '说明：本证明仅用于用户本人核对交易明细' });
  return lines;
}

describe('1. 文件类型与大小保护', () => {
  it('允许 csv/xlsx/xls/pdf，拒绝 zip 与其他扩展名', () => {
    expect(classifyBillExtension('账单.csv')).toBeNull();
    expect(classifyBillExtension('账单.xlsx')).toBeNull();
    expect(classifyBillExtension('账单.xls')).toBeNull();
    expect(classifyBillExtension('证明.PDF')).toBeNull();
    expect(classifyBillExtension('账单.zip')).toBe(ErrorCode.UNSUPPORTED_ZIP);
    expect(classifyBillExtension('账单.txt')).toBe(ErrorCode.UNSUPPORTED_FILE_TYPE);
  });

  it('超过 8MB 文件在读取前拦截', () => {
    const outcome = previewBillBytes(
      '超大账单.csv',
      new Uint8Array(MAX_BILL_FILE_BYTES + 1),
      emptyCtx()
    );
    expect(outcome.ok).toBe(false);
    expect(outcome.code).toBe(ErrorCode.FILE_TOO_LARGE);
  });

  it('未知扩展名与损坏 Excel 返回对应错误码', () => {
    expect(previewBillBytes('账单.zip', new Uint8Array([1]), emptyCtx()).code).toBe(
      ErrorCode.UNSUPPORTED_ZIP
    );
    expect(previewBillBytes('账单.txt', new Uint8Array([1]), emptyCtx()).code).toBe(
      ErrorCode.UNSUPPORTED_FILE_TYPE
    );
    expect(previewBillBytes('坏表.xlsx', new Uint8Array([1, 2, 3]), emptyCtx()).code).toBe(
      ErrorCode.EXCEL_PARSE_FAILED
    );
    expect(previewBillBytes('坏表.xls', new Uint8Array([1, 2, 3]), emptyCtx()).code).toBe(
      ErrorCode.EXCEL_PARSE_FAILED
    );
  });
});

describe('2. Excel 导入', () => {
  it('标准 11 列微信账单 xlsx 可解析为预览', () => {
    const xlsx = buildXlsx([
      ['微信支付账单明细'],
      [...WECHAT_HEADER_TOKENS],
      [
        '2026-10-05 12:00:00',
        '商户消费',
        '测试商户',
        '测试商品',
        '支出',
        '12.34',
        '零钱',
        '支付成功',
        '4200000000000001',
        'M0001',
        '/',
      ],
    ]);
    const outcome = previewBillBytes('微信账单.xlsx', xlsx, emptyCtx());
    expect(outcome.ok).toBe(true);
    expect(outcome.sourceLabel).toBe('微信账单');
    const preview = outcome.preview;
    expect(preview).toBeDefined();
    if (!preview) return;
    expect(preview.added).toBe(1);
    expect(preview.rows[0]).toMatchObject({
      txnId: '4200000000000001',
      date: '2026-10-05',
      amountInCents: 1234,
      merchant: '测试商户',
      direction: 'expense',
    });
  });

  it('自定义精简表头 xlsx 按灵活规则导入', () => {
    const xlsx = buildXlsx([
      ['账本自定义模板'],
      ['交易时间', '收/支', '金额(元)', '交易对方', '交易类型', '交易单号'],
      ['2026-10-06 08:00:00', '收入', '100.00', '兼职', '兼职收入', 'CUSTOM001'],
    ]);
    const outcome = previewBillBytes('自定义模板.xlsx', xlsx, emptyCtx());
    expect(outcome.ok).toBe(true);
    const preview = outcome.preview;
    expect(preview?.added).toBe(1);
    expect(preview?.rows[0]).toMatchObject({
      txnId: 'CUSTOM001',
      date: '2026-10-06',
      amountInCents: 10000,
      merchant: '兼职',
      direction: 'income',
    });
  });

  it('旧版 .xls（BIFF8）中文表头与日期金额可解析', () => {
    const outcome = previewBillBytes('微信账单.xls', base64ToBytes(XLS_FIXTURE_BASE64), emptyCtx());
    expect(outcome.ok).toBe(true);
    expect(outcome.sourceLabel).toBe('微信账单');
    const preview = outcome.preview;
    expect(preview?.added).toBe(2);
    expect(preview?.rows[0]).toMatchObject({
      date: '2026-10-05',
      amountInCents: 1234,
      merchant: '测试商户',
      direction: 'expense',
    });
    expect(preview?.rows[0]?.txnId).toBeUndefined();
    expect(preview?.rows[1]).toMatchObject({
      date: '2026-10-06',
      amountInCents: 10000,
      merchant: '张三',
      direction: 'income',
    });
  });
});

describe('3. 微信支付交易明细证明 PDF 导入', () => {
  it('新版 8 列文字层 PDF 可解析并生成预览', () => {
    const outcome = previewBillBytes(
      '微信支付交易明细证明.pdf',
      buildPdf(wechatPdfLines()),
      emptyCtx()
    );
    expect(outcome.ok).toBe(true);
    expect(outcome.sourceLabel).toBe('微信交易明细证明');
    const preview = outcome.preview;
    expect(preview?.added).toBe(1);
    expect(preview?.monthRange).toBe('2025-05-19 → 2025-05-22');
    expect(preview?.rows[0]).toMatchObject({
      txnId: '4200001234202505201234567890',
      date: '2025-05-20',
      amountInCents: 1234,
      merchant: '测试商户',
      direction: 'expense',
    });
  });

  it('旧版 7 列（收/支/其他）PDF 同样支持', () => {
    const outcome = previewBillBytes(
      '旧版证明.pdf',
      buildPdf(wechatPdfLines({ withMerchantCol: false })),
      emptyCtx()
    );
    expect(outcome.ok).toBe(true);
    expect(outcome.preview?.added).toBe(1);
    expect(outcome.preview?.rows[0]?.amountInCents).toBe(1234);
  });

  it('扫描件、加密、非微信证明与无交易 PDF 返回明确错误码', () => {
    expect(previewBillBytes('扫描件.pdf', buildPdf([]), emptyCtx())).toMatchObject({
      ok: false,
      code: ErrorCode.PDF_SCANNED,
    });
    expect(
      previewBillBytes('加密.pdf', buildPdf(wechatPdfLines(), { encrypted: true }), emptyCtx())
    ).toMatchObject({ ok: false, code: ErrorCode.PDF_ENCRYPTED });
    expect(
      previewBillBytes(
        '普通文档.pdf',
        buildPdf([{ x: 40, y: 700, text: '普通文档内容' }]),
        emptyCtx()
      )
    ).toMatchObject({ ok: false, code: ErrorCode.PDF_HEADER_UNRECOGNIZED });
    expect(
      previewBillBytes('空证明.pdf', buildPdf(wechatPdfLines({ noRows: true })), emptyCtx())
    ).toMatchObject({ ok: false, code: ErrorCode.PDF_NO_ROWS });
  });
});

describe('4. CSV 兼容与灵活表头', () => {
  it('自定义表头 CSV 走灵活微信规则', () => {
    const text = [
      '交易时间,收/支,金额(元),交易对方,交易类型,交易单号',
      '2026-10-05 12:00:00,支出,12.34,测试商户,商户消费,F001',
    ].join('\n');
    const outcome = previewCsvText(text, emptyCtx(), false);
    expect(outcome.ok).toBe(true);
    expect(outcome.sourceLabel).toBe('微信账单');
    expect(outcome.preview?.added).toBe(1);
    expect(outcome.preview?.rows[0]?.amountInCents).toBe(1234);
  });

  it('支付宝精简表头 CSV 仍自动识别为支付宝账单', () => {
    const text = [
      '交易时间,交易分类,交易对方,商品说明,收/支,金额,交易订单号,交易状态',
      '2026-10-05 12:00:00,餐饮美食,测试餐厅,午饭,支出,25.00,ALI001,交易成功',
    ].join('\n');
    const outcome = previewCsvText(text, emptyCtx(), false);
    expect(outcome.ok).toBe(true);
    expect(outcome.sourceLabel).toBe('支付宝账单');
    expect(outcome.preview?.added).toBe(1);
    expect(outcome.preview?.rows[0]?.amountInCents).toBe(2500);
  });

  it('含全额退款行时声明金额校验计入原交易金额并保持自校验通过', () => {
    const header = WECHAT_HEADER_TOKENS.join(',');
    const text = [
      '微信支付账单明细',
      '共2笔记录',
      '收入：0笔 0.00元',
      '支出：2笔 80.00元',
      '中性交易：0笔 0.00元',
      header,
      '2026-10-05 12:00:00,商户消费,食堂,/,支出,¥65.00,零钱,已全额退款,R1,M1,/',
      '2026-10-06 12:00:00,商户消费,食堂,/,支出,¥15.00,零钱,支付成功,R2,M2,/',
    ].join('\n');
    const preview = buildPreview({
      text,
      existingTxnIds: new Set(),
      existingBuckets: new Map(),
    });
    expect(preview.ok).toBe(true);
    expect(preview.selfChecked).toBe(true);
    expect(preview.refundFull).toBe(1);
    expect(preview.added).toBe(1);
  });
});

describe('5. 本地存储容量保护', () => {
  it('写入前检查 10MB 上限，允许超过 1MB 的账单并拒绝超限写入', () => {
    expect(wouldExceedStorage([{ note: 'ok' }])).toBe(false);
    expect(wouldExceedStorage([{ note: 'x'.repeat(1024 * 1024 + 1024) }])).toBe(false);
    expect(wouldExceedStorage([{ note: 'x'.repeat(MAX_STORAGE_BYTES) }])).toBe(true);
    const candidate: Candidate = {
      txnId: 'G1',
      date: '2026-10-05',
      amountCentsOriginal: 100,
      amountInCents: 100,
      merchant: '测试',
      categoryId: 'preset-0',
      direction: 'expense',
      rawIndex: 1,
    };
    const saves: unknown[] = [];
    const result = applyWechatImport({
      currentRecords: [] as Array<{ marker: Candidate }>,
      rows: [candidate],
      expectedAdded: 1,
      saveRecords: (records) => {
        saves.push(records);
      },
      readRecords: () => [],
      makeRecord: (item) => ({ marker: item }),
      guardRecords: () => false,
    });
    expect(result).toEqual({ ok: false, code: ErrorCode.STORAGE_LIMIT, actualAdded: 0 });
    expect(saves).toHaveLength(0);
  });
});

describe('6. 交叉核验回归修复', () => {
  it('交易对方为财付通支付科技有限公司时不会截断后续交易', () => {
    const lines = wechatPdfLines();
    const row2 = [
      '4200001234202505201234567891',
      '2025-05-21 09:00:00',
      '零钱提现',
      '支出',
      '零钱',
      '5.00',
      '财付通支付科技有限公司',
      'M002',
    ];
    row2.forEach((value, index) => {
      lines.push({ x: PDF_XS[index] ?? 0, y: 560, text: value });
    });
    const row3 = [
      '4200001234202505201234567892',
      '2025-05-22 10:00:00',
      '商户消费',
      '支出',
      '零钱',
      '8.00',
      '后续商户',
      'M003',
    ];
    row3.forEach((value, index) => {
      lines.push({ x: PDF_XS[index] ?? 0, y: 520, text: value });
    });
    const outcome = previewBillBytes('微信支付交易明细证明.pdf', buildPdf(lines), emptyCtx());
    expect(outcome.ok).toBe(true);
    expect(outcome.preview?.added).toBe(3);
  });

  it('PDF 表头出现未知列时拒绝猜测列位', () => {
    const lines = wechatPdfLines();
    lines.push({ x: 540, y: 650, text: '备注' });
    expect(previewBillBytes('异常证明.pdf', buildPdf(lines), emptyCtx())).toMatchObject({
      ok: false,
      code: ErrorCode.PDF_HEADER_UNRECOGNIZED,
    });
  });

  it('加密 PDF 识别 hex 形式 /O /U 与 ObjStm 场景', () => {
    expect(
      previewBillBytes(
        '加密hex.pdf',
        buildPdf(wechatPdfLines(), { encryptedHex: true }),
        emptyCtx()
      )
    ).toMatchObject({ ok: false, code: ErrorCode.PDF_ENCRYPTED });
    const payload = asciiBytes(
      '%PDF-1.5\n1 0 obj\n<< /Type /Catalog /Encrypt 2 0 R >>\nendobj\n2 0 obj\n<< /Filter /Standard /O <abcd> /U <ef01> >>\nendobj\n'
    );
    expect(previewBillBytes('加密对象流.pdf', payload, emptyCtx())).toMatchObject({
      ok: false,
      code: ErrorCode.PDF_ENCRYPTED,
    });
  });

  it('PDF 支持 cm 平移变换与不支持 Filter 的错误码', () => {
    const moved = previewBillBytes(
      '平移证明.pdf',
      buildPdf(wechatPdfLines(), { translate: [20, -10] }),
      emptyCtx()
    );
    expect(moved.ok).toBe(true);
    expect(moved.preview?.added).toBe(1);
    const unsupported = previewBillBytes(
      '过滤证明.pdf',
      buildPdf(wechatPdfLines(), { filter: 'LZWDecode' }),
      emptyCtx()
    );
    expect(unsupported).toMatchObject({ ok: false, code: ErrorCode.PDF_PARSE_FAILED });
  });

  it('科学计数法交易单号不再作为真实单号参与去重', () => {
    const text = [
      '交易时间,收/支,金额(元),交易对方,交易类型,交易单号',
      '2026-10-05 12:00:00,支出,12.34,测试商户,商户消费,4.20000123420261e+27',
    ].join('\n');
    const outcome = previewCsvText(text, emptyCtx(), false);
    expect(outcome.ok).toBe(true);
    expect(outcome.preview?.added).toBe(1);
    expect(outcome.preview?.rows[0]?.txnId).toBeUndefined();
  });

  it('零新增预览按原因返回对应提示', () => {
    expect(
      resolveEmptyPreviewMessage({
        skippedByTxnId: 1,
        skippedByCount: 0,
        errorRows: 0,
        neutral: 0,
        refundFull: 0,
      })
    ).toBe('这批都已记过');
    expect(
      resolveEmptyPreviewMessage({
        skippedByTxnId: 0,
        skippedByCount: 0,
        errorRows: 2,
        neutral: 0,
        refundFull: 0,
      })
    ).toBe('有无法识别的交易行');
    expect(
      resolveEmptyPreviewMessage({
        skippedByTxnId: 0,
        skippedByCount: 0,
        errorRows: 0,
        neutral: 1,
        refundFull: 0,
      })
    ).toBe('没有可入账的有效交易');
  });

  it('GBK 编码 CSV 字节可解码并预览', () => {
    const bytes = base64ToBytes(
      'vbvS18qxvOQsytUv1qcsvfC27ijUqiksvbvS17bUt70svbvS18Dg0M0svbvS17WlusUKMjAyNi0xMC0wNSAxMjowMDowMCzWp7P2LDEyLjM0LLLiytTJzLunLMnMu6fP+7fRLEdCSzAwMQo='
    );
    const text = decodeCsvBytes(bytes);
    expect(text).toContain('测试商户');
    const outcome = previewCsvText(text, emptyCtx(), false);
    expect(outcome.ok).toBe(true);
    expect(outcome.preview?.added).toBe(1);
    expect(outcome.preview?.rows[0]?.merchant).toBe('测试商户');
  });

  it('Excel 超宽列（XFD）被拒绝为解析失败', () => {
    const worksheet = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData><row r="1"><c r="XFD1" t="inlineStr"><is><t>过宽</t></is></c></row></sheetData></worksheet>`;
    const workbook = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="账单" sheetId="1" r:id="rId1"/></sheets></workbook>`;
    const rels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/></Relationships>`;
    const bytes = buildStoredZip([
      { name: 'xl/workbook.xml', text: workbook },
      { name: 'xl/_rels/workbook.xml.rels', text: rels },
      { name: 'xl/worksheets/sheet1.xml', text: worksheet },
    ]);
    expect(previewBillBytes('过宽.xlsx', bytes, emptyCtx())).toMatchObject({
      ok: false,
      code: ErrorCode.EXCEL_PARSE_FAILED,
    });
  });

  it('多工作表 xlsx 自动跳过说明页并选中账单页', () => {
    const xlsx = buildMultiSheetXlsx([
      { name: '说明', rows: [['本文件为账单导出说明'], ['请勿修改格式']] },
      {
        name: '账单明细',
        rows: [
          [...WECHAT_HEADER_TOKENS],
          [
            '2026-10-05 12:00:00',
            '商户消费',
            '测试商户',
            '测试商品',
            '支出',
            '12.34',
            '零钱',
            '支付成功',
            '4200000000000009',
            'M0009',
            '/',
          ],
        ],
      },
    ]);
    const outcome = previewBillBytes('双表账单.xlsx', xlsx, emptyCtx());
    expect(outcome.ok).toBe(true);
    expect(outcome.preview?.added).toBe(1);
    expect(outcome.preview?.rows[0]?.txnId).toBe('4200000000000009');
  });

  it('xlsx 数值型科学计数法交易单号不会成为脏单号', () => {
    const headerCells = WECHAT_HEADER_TOKENS.map(
      (value, c) => `<c r="${colRef(c)}1" t="inlineStr"><is><t>${xmlEscape(value)}</t></is></c>`
    ).join('');
    const firstHalf = [
      '2026-10-05 12:00:00',
      '商户消费',
      '测试商户',
      '测试商品',
      '支出',
      '12.34',
      '零钱',
      '支付成功',
    ]
      .map(
        (value, c) => `<c r="${colRef(c)}2" t="inlineStr"><is><t>${xmlEscape(value)}</t></is></c>`
      )
      .join('');
    const tailCells = ['M0009', '/']
      .map(
        (value, c) =>
          `<c r="${colRef(c + 9)}2" t="inlineStr"><is><t>${xmlEscape(value)}</t></is></c>`
      )
      .join('');
    const rowXml = `<row r="1">${headerCells}</row><row r="2">${firstHalf}<c r="I2"><v>4.20000123420261E+27</v></c>${tailCells}</row>`;
    const outcome = previewBillBytes('数值单号.xlsx', buildRawXlsx(rowXml), emptyCtx());
    expect(outcome.ok).toBe(true);
    expect(outcome.preview?.added).toBe(1);
    expect(outcome.preview?.rows[0]?.txnId).toBeUndefined();
    expect(outcome.preview?.rows[0]?.amountInCents).toBe(1234);
  });

  it('真机缺少 TextDecoder 时使用内置码表解码 GBK', () => {
    const bytes = base64ToBytes(
      'vbvS18qxvOQsytUv1qcsvfC27ijUqiksvbvS17bUt70svbvS18Dg0M0svbvS17WlusUKMjAyNi0xMC0wNSAxMjowMDowMCzWp7P2LDEyLjM0LLLiytTJzLunLMnMu6fP+7fRLEdCSzAwMQo='
    );
    const descriptor = Object.getOwnPropertyDescriptor(globalThis, 'TextDecoder');
    Object.defineProperty(globalThis, 'TextDecoder', { value: undefined, configurable: true });
    try {
      const text = decodeCsvBytes(bytes);
      expect(text).toContain('测试商户');
      expect(previewCsvText(text, emptyCtx(), false).preview?.added).toBe(1);
    } finally {
      if (descriptor) Object.defineProperty(globalThis, 'TextDecoder', descriptor);
      else delete (globalThis as { TextDecoder?: unknown }).TextDecoder;
    }
  });
});

describe('7. 通用 Excel 表格导入', () => {
  it('日期归一化为 YYYY-MM-DD，非法日期返回 null', () => {
    expect(normalizeGenericDate('2026/10/5')).toBe('2026-10-05');
    expect(normalizeGenericDate('2026年10月5日')).toBe('2026-10-05');
    expect(normalizeGenericDate('2026.1.2 08:30')).toBe('2026-01-02');
    expect(normalizeGenericDate('20261005')).toBe('2026-10-05');
    expect(normalizeGenericDate('2026-10-05 12:00:00')).toBe('2026-10-05');
    expect(normalizeGenericDate('2026-02-30')).toBeNull();
    expect(normalizeGenericDate('2026-13-01')).toBeNull();
    expect(normalizeGenericDate('abc')).toBeNull();
    expect(normalizeGenericDate('')).toBeNull();
  });

  it('金额解析出分与正负号，非法金额返回 null', () => {
    expect(parseGenericAmount('¥1,234.50')).toEqual({ cents: 123450, negative: false });
    expect(parseGenericAmount('-12.34')).toEqual({ cents: 1234, negative: true });
    expect(parseGenericAmount('(12.34)')).toEqual({ cents: 1234, negative: true });
    expect(parseGenericAmount('12.345')).toBeNull();
    expect(parseGenericAmount('abc')).toBeNull();
    expect(parseGenericAmount('0')).toEqual({ cents: 0, negative: false });
  });

  it('收支方向按文字判定，留空按金额符号', () => {
    expect(resolveGenericDirection('收入', false)).toBe('income');
    expect(resolveGenericDirection('支出', true)).toBe('expense');
    expect(resolveGenericDirection('/', false)).toBe('neutral');
    expect(resolveGenericDirection('不计收支', false)).toBe('neutral');
    expect(resolveGenericDirection('', true)).toBe('expense');
    expect(resolveGenericDirection('', false)).toBe('income');
    expect(resolveGenericDirection('转入', false)).toBe('income');
    expect(resolveGenericDirection('乱写', false)).toBeNull();
  });

  it('别名表头 xlsx 按分类名精确匹配并生成预览', () => {
    const xlsx = buildXlsx([
      ['日期', '类别', '金额', '收支', '商户', '备注'],
      ['2026/10/5', '餐饮', '12.34', '支出', '示例餐厅', '午饭'],
      ['2026年10月6日 09:00:00', '工资', '5000.00', '收入', '示例公司', '10月工资'],
    ]);
    const ctx = {
      existingTxnIds: new Set<string>(),
      existingBuckets: new Map<string, number>(),
      categories: [
        { id: 'cat-food', name: '餐饮' },
        { id: 'cat-salary', name: '工资' },
      ],
    };
    const outcome = previewBillBytes('通用表格.xlsx', xlsx, ctx);
    expect(outcome.ok).toBe(true);
    expect(outcome.sourceLabel).toBe('Excel 表格');
    const preview = outcome.preview;
    expect(preview).toBeDefined();
    if (!preview) return;
    expect(preview.added).toBe(2);
    expect(preview.monthRange).toBe('2026-10-05 → 2026-10-06');
    expect(preview.rows[0]).toMatchObject({
      date: '2026-10-05',
      amountInCents: 1234,
      merchant: '示例餐厅',
      categoryId: 'cat-food',
      direction: 'expense',
    });
    expect(preview.rows[1]).toMatchObject({
      date: '2026-10-06',
      amountInCents: 500000,
      merchant: '示例公司',
      categoryId: 'cat-salary',
      direction: 'income',
    });
  });

  it('无收支列时按金额正负判方向，坏行计入 errorRows', () => {
    const xlsx = buildXlsx([
      ['日期', '金额', '商户'],
      ['2026-10-05', '88.00', '兼职'],
      ['2026-10-06', '-20.00', '买书'],
      ['2026-02-30', '10.00', '坏日期'],
      ['2026-10-07', '12.345', '坏金额'],
    ]);
    const outcome = previewBillBytes('无收支列.xlsx', xlsx, emptyCtx());
    expect(outcome.ok).toBe(true);
    expect(outcome.sourceLabel).toBe('Excel 表格');
    const preview = outcome.preview;
    expect(preview?.added).toBe(2);
    expect(preview?.errorRows).toBe(2);
    expect(preview?.rows[0]).toMatchObject({
      amountInCents: 8800,
      merchant: '兼职',
      direction: 'income',
    });
    expect(preview?.rows[1]).toMatchObject({
      amountInCents: 2000,
      merchant: '买书',
      direction: 'expense',
    });
  });

  it('无法自动识别时返回列映射候选，手动映射后重新预览成功', () => {
    const xlsx = buildXlsx([
      ['发生日', '钱数', '商家'],
      ['2026-10-05', '30.00', '便利店'],
      ['2026-10-06', '15.00', '水果店'],
    ]);
    const ctx = {
      existingTxnIds: new Set<string>(),
      existingBuckets: new Map<string, number>(),
    };
    const first = previewBillBytes('不认识表头.xlsx', xlsx, ctx);
    expect(first.ok).toBe(false);
    expect(first.code).toBe(ErrorCode.HEADER_UNRECOGNIZED);
    expect(first.mapping).toBeDefined();
    const candidate = first.mapping;
    if (!candidate) return;
    expect(candidate.headers).toEqual(['发生日', '钱数', '商家']);
    expect(candidate.headerIndex).toBe(0);

    const override = {
      headerIndex: candidate.headerIndex,
      signature: candidate.signature,
      mapping: { ...candidate.suggestion, date: 0, amount: 1, merchant: 2 },
    };
    const second = previewBillBytes('不认识表头.xlsx', xlsx, ctx, override);
    expect(second.ok).toBe(true);
    expect(second.sourceLabel).toBe('Excel 表格');
    expect(second.preview?.added).toBe(2);
  });

  it('已保存列映射按表头签名复用，空保存不阻断后续流程', () => {
    const xlsx = buildXlsx([
      ['日期', '金额', '商户'],
      ['2026-10-05', '20.00', '文具店'],
      ['2026-10-06', '-5.00', '饮料'],
    ]);
    const signature = genericHeaderSignature(['日期', '金额', '商户']);
    const savedMapping = {
      date: 0,
      amount: 1,
      direction: -1,
      merchant: 2,
      category: -1,
      note: -1,
      product: -1,
      type: -1,
      txnId: -1,
    };

    const hit = previewBillBytes('已保存映射.xlsx', xlsx, {
      existingTxnIds: new Set<string>(),
      existingBuckets: new Map<string, number>(),
      savedMappings: { [signature]: savedMapping },
    });
    expect(hit.ok).toBe(true);
    expect(hit.sourceLabel).toBe('Excel 表格');
    expect(hit.preview?.added).toBe(2);

    const miss = previewBillBytes('已保存映射.xlsx', xlsx, {
      existingTxnIds: new Set<string>(),
      existingBuckets: new Map<string, number>(),
      savedMappings: {},
    });
    expect(miss.ok).toBe(true);
    expect(miss.preview?.added).toBe(2);
  });

  it('带单号表格二次导入按单号跳过，单列文字返回无法识别且无映射', () => {
    const xlsx = buildXlsx([
      ['日期', '金额', '商户', '订单号'],
      ['2026-10-05', '12.34', '食堂', 'TXN001'],
      ['2026-10-06', '8.00', '便利店', 'TXN002'],
    ]);
    const first = previewBillBytes('带单号.xlsx', xlsx, emptyCtx());
    expect(first.ok).toBe(true);
    expect(first.preview?.added).toBe(2);
    const txnIds = (first.preview?.rows ?? []).map((row) => row.txnId ?? '');
    expect(txnIds).toEqual(['TXN001', 'TXN002']);

    const second = previewBillBytes('带单号.xlsx', xlsx, {
      existingTxnIds: new Set(txnIds),
      existingBuckets: new Map<string, number>(),
    });
    expect(second.ok).toBe(true);
    expect(second.preview?.added).toBe(0);
    expect(second.preview?.skippedByTxnId).toBe(2);

    const single = buildXlsx([['说明文字']]);
    const singleOutcome = previewBillBytes('单列文字.xlsx', single, emptyCtx());
    expect(singleOutcome.ok).toBe(false);
    expect(singleOutcome.code).toBe(ErrorCode.HEADER_UNRECOGNIZED);
    expect(singleOutcome.mapping).toBeUndefined();
  });

  it('模板文件可直接导入为微信账单', () => {
    // @ts-expect-error node 测试环境提供 __dirname
    const dirname = __dirname;
    const templatePath = path.resolve(dirname, '../../../小程序计划书/简记-账单导入模板.xlsx');
    const bytes = fs.readFileSync(templatePath);
    // 模板走微信标准层，monthRange 只取表头前说明行，模板无说明行所以不带区间
    const outcome = previewBillBytes('简记-账单导入模板.xlsx', bytes, emptyCtx());
    expect(outcome.ok).toBe(true);
    expect(outcome.sourceLabel).toBe('微信账单');
    expect(outcome.preview?.added).toBe(2);
    expect(outcome.preview?.monthRange).toBeUndefined();
  });

  it('表头无法识别的错误文案正确', () => {
    expect(FAILURE_COPY[ErrorCode.HEADER_UNRECOGNIZED]).toBe('表头无法识别，检查文件');
  });
});
