import { getSetting, setSetting } from './storage';
import {
  TOKEN_BG_BOTTOM_DARK,
  TOKEN_BG_BOTTOM_LIGHT,
  TOKEN_BG_TOP_DARK,
  TOKEN_BG_TOP_LIGHT,
} from './tokens';

export type ThemeMode = 'dark' | 'light';

export const THEME_SETTING_KEY = 'themeMode';

export interface ThemeSurface {
  top: string;
  bottom: string;
}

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

export function getThemeSurface(mode: ThemeMode): ThemeSurface {
  return mode === 'light'
    ? { top: TOKEN_BG_TOP_LIGHT, bottom: TOKEN_BG_BOTTOM_LIGHT }
    : { top: TOKEN_BG_TOP_DARK, bottom: TOKEN_BG_BOTTOM_DARK };
}

export function applyThemeSurface(mode: ThemeMode = getThemeMode()): void {
  const surface = getThemeSurface(mode);
  if (typeof wx === 'undefined' || typeof wx.setBackgroundColor !== 'function') return;
  try {
    wx.setBackgroundColor({
      backgroundColor: surface.bottom,
      backgroundColorTop: surface.top,
      backgroundColorBottom: surface.bottom,
      fail: () => undefined,
    });
  } catch {
    void 0;
  }
}
