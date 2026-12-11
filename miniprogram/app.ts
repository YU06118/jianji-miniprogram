import type { CompatInfo } from './types';
import { detectCompat } from './utils/compat';
import { computeNavSafeTop } from './utils/nav';
import { runMigrationsIfNeeded } from './utils/storage';
import { initCloudIfNeeded } from './services/cloud-sync.service';

export interface AppGlobalData {
  compat: CompatInfo | null;
  schemaVersion: number;
  navSafeTop: number;
  lastTabSwitchAt: number;
}

export interface AppOptionWithGlobalData {
  globalData: AppGlobalData;
}

App<AppOptionWithGlobalData>({
  globalData: {
    compat: null,
    schemaVersion: 0,
    navSafeTop: 0,
    lastTabSwitchAt: 0,
  },

  onLaunch(): void {
    this.globalData.compat = detectCompat();
    this.globalData.navSafeTop = computeNavSafeTop();
    try {
      this.globalData.schemaVersion = runMigrationsIfNeeded();
    } catch (error) {
      console.error('[JJ] migration failed on launch', error);
    }
    // 已开启同步的老用户冷启动后必须能直接点「立即同步」
    initCloudIfNeeded();
  },
});
