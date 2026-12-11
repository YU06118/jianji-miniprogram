export interface KeypadState {
  display: string;
  hasDot: boolean;
  decimalDigits: number;
  integerDigits: number;
  pristine: boolean;
}

export const EMPTY_KEYPAD: KeypadState = {
  display: '0',
  hasDot: false,
  decimalDigits: 0,
  integerDigits: 1,
  pristine: true,
};

function fromDisplay(display: string): KeypadState {
  const hasDot = display.includes('.');
  const parts = display.split('.');
  return {
    display,
    hasDot,
    decimalDigits: hasDot ? parts[1].length : 0,
    integerDigits: hasDot ? parts[0].length : display.length,
    pristine: false,
  };
}

export function pressKey(state: KeypadState, key: string): KeypadState {
  if (key === 'backspace') {
    const next = state.display.slice(0, -1);
    if (next === '' || next === '0') return { ...EMPTY_KEYPAD, pristine: false };
    return fromDisplay(next);
  }

  if (!/^\d$/.test(key) && key !== '.') return state;

  // 预置值（如回填的 1500.00）不算用户输入，数字键与小数点从空态重新开始
  const base: KeypadState = state.pristine ? { ...EMPTY_KEYPAD, pristine: false } : state;

  if (key === '.') {
    if (base.hasDot) return base;
    return { ...base, display: `${base.display}.`, hasDot: true };
  }

  if (base.hasDot) {
    if (base.decimalDigits >= 2) return base;
    return {
      ...base,
      display: `${base.display}${key}`,
      decimalDigits: base.decimalDigits + 1,
    };
  }

  if (base.display === '0') {
    return { ...base, display: key, integerDigits: 1 };
  }
  if (base.integerDigits >= 9) return base;
  return {
    ...base,
    display: `${base.display}${key}`,
    integerDigits: base.integerDigits + 1,
  };
}

export function keypadFromString(value: string): KeypadState {
  const clean = /^\d*\.?\d{0,2}$/.test(value) && value !== '' && value !== '.' ? value : '0';
  const state = fromDisplay(clean);
  return { ...state, pristine: true };
}
