import type { CompatInfo } from '../../types';
import { getSyncStatus } from '../../services/cloud-sync.service';
import { getThemeBootstrap } from '../../utils/nav';
import { getThemeMode, setThemeMode, themeModeLabel } from '../../utils/theme';
import type { ThemeMode } from '../../utils/theme';
import { playTabEnter } from '../../utils/page-transition';

interface TabBarInstance {
  setData(data: { selected: number }): void;
}

interface MineData {
  compat: CompatInfo | null;
  navSafeTop: number;
  enterSeq: 0 | 1 | 2;
  syncDesc: string;
  themeMode: ThemeMode;
  themeDesc: string;
}

Page({
  data: {
    compat: null,
    navSafeTop: 0,
    enterSeq: 0,
    syncDesc: '默认关闭，可插拔',
    themeMode: 'dark',
    themeDesc: '深色主题，点按切换',
  } as MineData,

  onLoad(): void {
    this.setData(getThemeBootstrap());
  },

  onShow(): void {
    if (typeof this.getTabBar === 'function') {
      const tabBar = this.getTabBar() as unknown as TabBarInstance | undefined;
      if (tabBar) tabBar.setData({ selected: 2 });
    }
    playTabEnter(this);
    this.refreshSyncDesc();
    this.refreshTheme();
  },

  refreshTheme(): void {
    const themeMode = getThemeMode();
    this.setData({
      ...getThemeBootstrap(),
      themeMode,
      themeDesc: `${themeModeLabel(themeMode)}，点按切换`,
    });
  },

  onToggleTheme(): void {
    const next: ThemeMode = this.data.themeMode === 'light' ? 'dark' : 'light';
    setThemeMode(next);
    this.refreshTheme();
  },

  refreshSyncDesc(): void {
    const status = getSyncStatus();
    let syncDesc = '默认关闭，可插拔';
    if (status.enabled) {
      if (status.lastError) syncDesc = '同步异常，点按查看原因';
      else if (status.lastWarn) syncDesc = '同步完成，有提醒';
      else if (status.lastSyncAt) {
        syncDesc = `上次同步 ${new Date(status.lastSyncAt).toLocaleString('zh-CN')}`;
      } else syncDesc = '已开启，尚未同步';
    }
    this.setData({ syncDesc });
  },

  goTo(event: { currentTarget: { dataset: { url: string } } }): void {
    wx.navigateTo({ url: event.currentTarget.dataset.url });
  },
});
