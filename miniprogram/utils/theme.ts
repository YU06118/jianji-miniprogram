import { getSetting, setSetting } from './storage';

export type ThemeMode = 'dark' | 'light';

export const THEME_SETTING_KEY = 'themeMode';

export function getThemeMode(): ThemeMode {
  return getSetting<string>(THEME_SETTING_KEY, 'dark') === 'light' ? 'light' : 'dark';
}

export function setThemeMode(mode: ThemeMode): void {
  setSetting(THEME_SETTING_KEY, mode);
}

export function withThemeClass(rootClass: string, mode: ThemeMode): string {
  const base = rootClass.replace(/\s*theme-root--light/g, '').trim();
  return mode === 'light' ? `${base} theme-root--light` : base;
}

export function themeModeLabel(mode: ThemeMode): string {
  return mode === 'light' ? '浅色主题' : '深色主题';
}
