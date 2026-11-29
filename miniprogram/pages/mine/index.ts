
import type { CompatInfo } from '../../types';
import { getThemeBootstrap } from '../../utils/nav';
import { playTabEnter } from '../../utils/page-transition';

interface TabBarInstance {
  setData(data: { selected: number }): void;
}

interface MineData {
  compat: CompatInfo | null;
  navSafeTop: number;
  enterSeq: 0 | 1 | 2;
  cloudEnabled: boolean;
}

Page({
  data: {
    compat: null,
    navSafeTop: 0,
    enterSeq: 0,
    cloudEnabled: false,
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
  },

  goTo(event: { currentTarget: { dataset: { url: string } } }): void {
    wx.navigateTo({ url: event.currentTarget.dataset.url });
  },
});
