import { setStorageAdapter } from '../storage';
import type { StorageAdapter } from '../storage';
import {
  getHapticStrength,
  hapticStrengthLabel,
  HAPTIC_OPTIONS,
  normalizeHapticStrength,
  setHapticStrength,
  triggerHaptic,
} from '../haptics';

function memoryAdapter(): StorageAdapter {
  const data = new Map<string, string>();
  return {
    getItem: (k) => data.get(k) ?? null,
    setItem: (k, v) => data.set(k, v),
    removeItem: (k) => data.delete(k),
  };
}

describe('utils/haptics', () => {
  beforeEach(() => {
    setStorageAdapter(memoryAdapter());
  });

  it('默认轻震动，可切换并持久化', () => {
    expect(getHapticStrength()).toBe('light');
    expect(HAPTIC_OPTIONS.map((item) => item.value)).toEqual(['off', 'light', 'medium', 'heavy']);
    setHapticStrength('heavy');
    expect(getHapticStrength()).toBe('heavy');
    setHapticStrength('off');
    expect(getHapticStrength()).toBe('off');
    expect(hapticStrengthLabel('light')).toBe('轻');
    expect(hapticStrengthLabel('medium')).toBe('中');
    expect(normalizeHapticStrength('unknown')).toBe('light');
  });

  it('按强度调用 wx.vibrateShort，关闭时不调用', () => {
    const vibrateShort = jest.fn();
    const holder = globalThis as unknown as { wx?: Record<string, unknown> };
    const original = holder.wx;
    holder.wx = { ...(original ?? {}), vibrateShort };
    try {
      expect(triggerHaptic('off')).toBe(false);
      expect(vibrateShort).not.toHaveBeenCalled();

      expect(triggerHaptic('medium')).toBe(true);
      expect(vibrateShort).toHaveBeenCalledWith(
        expect.objectContaining({ type: 'medium', fail: expect.any(Function) })
      );

      setHapticStrength('heavy');
      expect(triggerHaptic()).toBe(true);
      expect(vibrateShort).toHaveBeenLastCalledWith(
        expect.objectContaining({ type: 'heavy', fail: expect.any(Function) })
      );
    } finally {
      holder.wx = original;
    }
  });

  it('缺少 wx.vibrateShort 时静默返回 false', () => {
    const holder = globalThis as unknown as { wx?: Record<string, unknown> };
    const original = holder.wx;
    holder.wx = {};
    try {
      expect(triggerHaptic('light')).toBe(false);
    } finally {
      holder.wx = original;
    }
  });
});
