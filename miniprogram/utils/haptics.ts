import { getSetting, setSetting } from './storage';

export type HapticStrength = 'off' | 'light' | 'medium' | 'heavy';

export interface HapticOption {
  value: HapticStrength;
  label: string;
  desc: string;
}

export const HAPTIC_SETTING_KEY = 'hapticStrength';
export const DEFAULT_HAPTIC_STRENGTH: HapticStrength = 'light';

export const HAPTIC_OPTIONS: HapticOption[] = [
  { value: 'off', label: '关闭', desc: '不触发震动' },
  { value: 'light', label: '轻', desc: '默认，轻微低震动' },
  { value: 'medium', label: '中', desc: '反馈更明显' },
  { value: 'heavy', label: '强', desc: '最强触感提醒' },
];

const VALID_STRENGTHS: HapticStrength[] = ['off', 'light', 'medium', 'heavy'];

export function normalizeHapticStrength(value: unknown): HapticStrength {
  return typeof value === 'string' && VALID_STRENGTHS.includes(value as HapticStrength)
    ? (value as HapticStrength)
    : DEFAULT_HAPTIC_STRENGTH;
}

export function getHapticStrength(): HapticStrength {
  return normalizeHapticStrength(getSetting<string>(HAPTIC_SETTING_KEY, DEFAULT_HAPTIC_STRENGTH));
}

export function setHapticStrength(strength: HapticStrength): void {
  setSetting(HAPTIC_SETTING_KEY, normalizeHapticStrength(strength));
}

export function hapticStrengthLabel(strength: HapticStrength): string {
  const option = HAPTIC_OPTIONS.find((item) => item.value === strength);
  return option ? option.label : '轻';
}

export function triggerHaptic(strength: HapticStrength = getHapticStrength()): boolean {
  const next = normalizeHapticStrength(strength);
  if (next === 'off') return false;
  if (typeof wx === 'undefined' || typeof wx.vibrateShort !== 'function') return false;
  try {
    wx.vibrateShort({ type: next, fail: () => undefined });
    return true;
  } catch {
    return false;
  }
}
