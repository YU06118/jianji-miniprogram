import type { CompatInfo } from '../types';
import { getSystemInfoSnapshot } from './wxPromise';

const CAPSULE_GAP = 8;
const NAV_HEIGHT_FALLBACK = 44;
const TAB_SWITCH_WINDOW_MS = 800;

export function computeNavSafeTop(): number {
  if (typeof wx.getMenuButtonBoundingClientRect === 'function') {
    try {
      const rect = wx.getMenuButtonBoundingClientRect();
      if (rect && rect.width > 0 && rect.bottom > 0) {
        return rect.bottom + CAPSULE_GAP;
      }
    } catch {
      void 0;
    }
  }
  return getSystemInfoSnapshot().statusBarHeight + NAV_HEIGHT_FALLBACK;
}

export interface ThemeBootstrap {
  compat: CompatInfo | null;
  navSafeTop: number;
}

interface AppGlobalLike {
  globalData?:
    | {
        compat?: CompatInfo | null;
        navSafeTop?: number;
        lastTabSwitchAt?: number;
      }
    | undefined;
}

export function getThemeBootstrap(): ThemeBootstrap {
  const app = getApp<AppGlobalLike>();
  return {
    compat: app.globalData?.compat ?? null,
    navSafeTop: app.globalData?.navSafeTop ?? 0,
  };
}

export function isRecentTabSwitch(now: number = Date.now()): boolean {
  const at = getApp<AppGlobalLike>().globalData?.lastTabSwitchAt;
  return typeof at === 'number' && now - at >= 0 && now - at < TAB_SWITCH_WINDOW_MS;
}
