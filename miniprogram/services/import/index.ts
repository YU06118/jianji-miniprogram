/**
 * 账单导入模块出口。
 *
 * 当前进度：
 *   ✅ CSV（UTF-8 / GBK，自动识别）
 *   ✅ 微信（复用既有解析）、支付宝（新增）
 *   ⏳ XLSX / ZIP（格式层留了位置，尚未实现）
 *   ❌ PDF（不做原生解析，引导用户另存为表格）
 */

export * from './types';
export * from './encoding';
export * from './csv';
export * from './adapters/alipay';
export * from './preview';

/** 尚未支持的容器格式，统一给「怎么转成 CSV」的可执行指引，而不是只说「不支持」。 */
export const PENDING_FORMAT_COPY =
  'Excel / 压缩包将在下一版支持，请先用 Excel 另存为 CSV 再导入';

/** PDF 与图片不做原生解析，给出替代路径。 */
export const UNSUPPORTED_PDF_COPY =
  'PDF 先在银行 App 里导出 Excel/CSV，或用 WPS 另存为 CSV 再导入';

/** 微信与支付宝都不匹配时的提示。 */
export const UNKNOWN_BILL_COPY = '没认出这是哪家的账单，目前支持微信和支付宝';
