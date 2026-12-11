import { EMPTY_KEYPAD, keypadFromString, pressKey } from '../keypad';
import { formatYuan, parseAmountToCents } from '../money';
import type { KeypadState } from '../keypad';

function type(state: KeypadState, keys: string[]): KeypadState {
  return keys.reduce((s, k) => pressKey(s, k), state);
}

describe('pressKey', () => {
  it('输入整数与小数', () => {
    const s = type(EMPTY_KEYPAD, ['1', '2', '.', '3', '4']);
    expect(s.display).toBe('12.34');
    expect(s.decimalDigits).toBe(2);
  });

  it('前导 0 被替换', () => {
    expect(type(EMPTY_KEYPAD, ['5']).display).toBe('5');
  });

  it('最多两位小数，第三位被忽略', () => {
    const s = type(EMPTY_KEYPAD, ['1', '.', '2', '3', '4']);
    expect(s.display).toBe('1.23');
  });

  it('不允许第二个小数点（第二个点被忽略，后续数字仍合法）', () => {
    const s = type(EMPTY_KEYPAD, ['1', '.', '2', '.', '3']);
    expect(s.display).toBe('1.23');
  });

  it('整数最多 9 位', () => {
    const s = type(EMPTY_KEYPAD, Array(12).fill('9'));
    expect(s.display).toHaveLength(9);
  });

  it('退格正确处理', () => {
    const s = type(EMPTY_KEYPAD, ['1', '2', '.', '3', 'backspace', 'backspace']);
    expect(s.display).toBe('12');
    expect(s.hasDot).toBe(false);
  });

  it('拒绝非数字/非功能键', () => {
    expect(type(EMPTY_KEYPAD, ['a', '-', '+']).display).toBe('0');
  });
});

describe('编辑回填：整数分 → 键盘显示（BUG-02 回归）', () => {
  it('1234 分回填为 12.34', () => {
    const cents = 1234;
    const yuan = formatYuan(cents);
    expect(yuan).toBe('12.34');
    expect(keypadFromString(yuan).display).toBe('12.34');
  });

  it('888000 分回填为 8880.00', () => {
    const cents = 888000;
    const yuan = formatYuan(cents);
    expect(yuan).toBe('8880.00');
    expect(keypadFromString(yuan).display).toBe('8880.00');
  });

  it('1 分回填为 0.01，round-trip 回整数分无损', () => {
    const yuan = formatYuan(1);
    expect(yuan).toBe('0.01');
    expect(parseAmountToCents(keypadFromString(yuan).display)).toBe(1);
  });
});

describe('keypadFromString', () => {
  it('编辑态回填合法金额', () => {
    const s = keypadFromString('88.80');
    expect(s.display).toBe('88.80');
    expect(s.decimalDigits).toBe(2);
  });

  it('非法字符串回退为 0', () => {
    expect(keypadFromString('-12').display).toBe('0');
    expect(keypadFromString('1.2.3').display).toBe('0');
  });

  it('回填态与空态都标记 pristine', () => {
    expect(EMPTY_KEYPAD.pristine).toBe(true);
    expect(keypadFromString('1500.00').pristine).toBe(true);
    expect(type(EMPTY_KEYPAD, ['1']).pristine).toBe(false);
  });
});

describe('预置值之后继续输入（P1-15 回归）', () => {
  const prefilled = (): KeypadState => keypadFromString('1500.00');

  it('预置值本身是两位小数的整数金额', () => {
    const s = prefilled();
    expect(s.display).toBe('1500.00');
    expect(s.hasDot).toBe(true);
    expect(s.decimalDigits).toBe(2);
  });

  it('按数字键从空态重新开始，而不是被忽略', () => {
    const s = pressKey(prefilled(), '2');
    expect(s.display).toBe('2');
    expect(s.hasDot).toBe(false);
    expect(s.decimalDigits).toBe(0);
    expect(s.integerDigits).toBe(1);
    expect(s.pristine).toBe(false);
  });

  it('连续按数字键得到完整新值', () => {
    expect(type(prefilled(), ['2', '0', '0', '0']).display).toBe('2000');
  });

  it('按小数点从空态得到 0.', () => {
    const s = pressKey(prefilled(), '.');
    expect(s.display).toBe('0.');
    expect(s.hasDot).toBe(true);
    expect(s.decimalDigits).toBe(0);
    expect(s.pristine).toBe(false);
  });

  it('新值继续受两位小数上限约束', () => {
    expect(type(prefilled(), ['1', '.', '2', '3', '4']).display).toBe('1.23');
  });

  it('退格键也离开 pristine，并从预置值删掉最后一位', () => {
    const s = pressKey(prefilled(), 'backspace');
    expect(s.display).toBe('1500.0');
    expect(s.pristine).toBe(false);
  });

  it('空态退格保持 0 且离开 pristine', () => {
    const s = pressKey(EMPTY_KEYPAD, 'backspace');
    expect(s.display).toBe('0');
    expect(s.pristine).toBe(false);
  });

  it('输入过的状态退格与旧行为一致', () => {
    const s = type(EMPTY_KEYPAD, ['1', '2', '.', '3', 'backspace']);
    expect(s.display).toBe('12.');
    expect(s.hasDot).toBe(true);
  });
});
