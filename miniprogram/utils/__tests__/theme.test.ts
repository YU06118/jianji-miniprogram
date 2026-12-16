import { setStorageAdapter } from '../storage';
import type { StorageAdapter } from '../storage';
import { getThemeMode, setThemeMode, themeModeLabel, withThemeClass } from '../theme';

function memoryAdapter(): StorageAdapter {
  const data = new Map<string, string>();
  return {
    getItem: (k) => data.get(k) ?? null,
    setItem: (k, v) => data.set(k, v),
    removeItem: (k) => data.delete(k),
  };
}

describe('utils/theme', () => {
  beforeEach(() => {
    setStorageAdapter(memoryAdapter());
  });

  it('默认深色，可切换浅色并持久化', () => {
    expect(getThemeMode()).toBe('dark');
    setThemeMode('light');
    expect(getThemeMode()).toBe('light');
    setThemeMode('dark');
    expect(getThemeMode()).toBe('dark');
    expect(themeModeLabel('light')).toBe('浅色主题');
    expect(themeModeLabel('dark')).toBe('深色主题');
  });

  it('withThemeClass 拼接与去重', () => {
    expect(withThemeClass('theme-root', 'light')).toBe('theme-root theme-root--light');
    expect(withThemeClass('theme-root glass--fallback', 'light')).toBe(
      'theme-root glass--fallback theme-root--light'
    );
    expect(withThemeClass('theme-root theme-root--light', 'dark')).toBe('theme-root');
    expect(withThemeClass('theme-root theme-root--light', 'light')).toBe(
      'theme-root theme-root--light'
    );
  });
});
