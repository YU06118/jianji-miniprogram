import type { CompatInfo } from './types';
import { detectCompat } from './utils/compat';
import { computeNavSafeTop } from './utils/nav';
import { runMigrationsIfNeeded } from './utils/storage';
import { applyThemeSurface } from './utils/theme';
import { initCloudIfNeeded, autoSyncIfDue } from './services/cloud-sync.service';
import { materializeDueRecurring } from './services/recurring.service';
import { reclassifyImportedRecordsOnce } from './services/import-category.service';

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
    applyThemeSurface();
    try {
      this.globalData.schemaVersion = runMigrationsIfNeeded();
    } catch (error) {
      console.error('[JJ] migration failed on launch', error);
    }
    try {
      reclassifyImportedRecordsOnce();
    } catch (error) {
      console.error('[JJ] import category reclassify failed on launch', error);
    }
    // 已开启同步的老用户冷启动后必须能直接点「立即同步」
    initCloudIfNeeded();
    try {
      materializeDueRecurring();
    } catch (error) {
      console.error('[JJ] recurring materialize failed on launch', error);
    }
  },

  onShow(): void {
    applyThemeSurface();
    try {
      materializeDueRecurring();
    } catch (error) {
      console.error('[JJ] recurring materialize failed on show', error);
    }
    autoSyncIfDue().catch(() => undefined);
  },
});
