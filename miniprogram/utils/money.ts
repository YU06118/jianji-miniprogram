
const MAX_INTEGER_DIGITS = 9;

export function sanitizeAmountInput(raw: string): string | null {
  if (typeof raw !== 'string') return null;
  const value = raw.trim();
  if (value.length === 0) return '';
  if (!/^\d*\.?\d*$/.test(value)) return null;
  if ((value.match(/\./g) ?? []).length > 1) return null;
  const [integer = '', decimal = ''] = value.split('.');
  if (integer.length > MAX_INTEGER_DIGITS) return null;
  if (decimal.length > 2) return null;
  return value;
}

/**
 * 把系统键盘 / 粘贴进来的任意文本收敛为合法金额文本（结果一定通过 sanitizeAmountInput）：
 * 只保留数字和第一个小数点，整数最多 MAX_INTEGER_DIGITS 位、小数最多 2 位，多余前导 0 去掉。
 * 末尾的小数点会保留（如 "12."），让用户可以继续输入小数。
 */
export function coerceAmountInput(raw: string): string {
  if (typeof raw !== 'string') return '';
  const digitsOnly = raw.replace(/[^\d.]/g, '');
  if (digitsOnly === '') return '';
  const [head = '', firstDecimal = ''] = digitsOnly.split('.');
  const integer = (head.replace(/^0+/, '') || '0').slice(0, MAX_INTEGER_DIGITS);
  if (!digitsOnly.includes('.')) return integer;
  return `${integer}.${firstDecimal.slice(0, 2)}`;
}

export function parseAmountToCents(raw: string): number | null {
  const clean = sanitizeAmountInput(raw);
  if (clean === null) return null;
  if (clean === '' || clean === '.') return 0;
  const [integerPart = '0', decimalPart = ''] = clean.split('.');
  const integer = integerPart === '' ? 0 : Number(integerPart);
  const centsFromDecimal = (decimalPart + '00').slice(0, 2);
  const cents = Number(centsFromDecimal || '0');
  const total = integer * 100 + cents;
  return Number.isSafeInteger(total) ? total : null;
}

export function canSaveAmount(raw: string, categorySelected: boolean): boolean {
  if (!categorySelected) return false;
  const cents = parseAmountToCents(raw);
  return cents !== null && cents > 0;
}

export function formatYuan(cents: number): string {
  if (!Number.isSafeInteger(cents)) return '0.00';
  const sign = cents < 0 ? '-' : '';
  const abs = Math.abs(cents);
  const yuan = Math.floor(abs / 100);
  const fraction = abs % 100;
  return `${sign}${yuan}.${fraction < 10 ? '0' : ''}${fraction}`;
}

/**
 * 格式化为带符号的金额文本（收支区分不仅靠颜色）。
 * type='income' 前缀 '+'，type='expense' 前缀 '−'（U+2212）。
 */
export function formatSignedYuan(cents: number, type: 'income' | 'expense'): string {
  const prefix = type === 'income' ? '+' : '\u2212';
  return `${prefix}\u00a0¥${formatYuan(cents)}`;
}

/** 整数分求和（纯整数运算） */
export function sumCents(values: number[]): number {
  return values.reduce((acc, item) => acc + item, 0);
}

/**
 * 计算占比（0~1），仅用于展示层。
 * 分母为 0 时返回 0，避免 NaN / Infinity 进入视图层。
 */
export function ratioOf(part: number, total: number): number {
  if (total <= 0) return 0;
  return part / total;
}
