import { getReduceMotion, motionDuration, withMotionClass } from '../utils/motion';
import { getThemeMode, withThemeClass } from '../utils/theme';
import { triggerHaptic } from '../utils/haptics';

const PRESS_RELEASE_DELAY_MS = 180;
const TAB_SWITCH_DELAY_MS = 160;

interface TabItem {
  pagePath: string;
  text: string;
  icon: string;
}

interface TabBarData {
  selected: number;
  fallback: boolean;
  pressedIndex: number;
  indicatorWidth: number;
  rootClass: string;
  list: TabItem[];
}

interface TabBarInstance {
  _pressReleaseTimer: ReturnType<typeof setTimeout> | undefined;
  _switchTimer: ReturnType<typeof setTimeout> | undefined;
  setData(data: Partial<TabBarData>): void;
}

function ext(instance: unknown): TabBarInstance {
  return instance as TabBarInstance;
}

const TABS: TabItem[] = [
  { pagePath: '/pages/index/index', text: '首页', icon: '⌂' },
  { pagePath: '/pages/stats/index', text: '统计', icon: '◔' },
  { pagePath: '/pages/mine/index', text: '我的', icon: '○' },
];

Component({
  data: {
    selected: 0,
    fallback: false,
    pressedIndex: -1,
    indicatorWidth: TABS.length > 0 ? 100 / TABS.length : 100,
    rootClass: 'theme-root',
    list: TABS,
  } as TabBarData,
  lifetimes: {
    created(): void {
      const s = ext(this);
      s._pressReleaseTimer = undefined;
      s._switchTimer = undefined;
    },
    attached(): void {
      const app = getApp<{
        globalData?: { compat?: { glassSupported?: boolean } | null } | undefined;
      }>();
      const supported = app.globalData?.compat?.glassSupported;
      const count = this.data.list.length;
      this.refreshAppearance();
      this.setData({
        fallback: supported === false,
        indicatorWidth: count > 0 ? 100 / count : 100,
      });
    },
    detached(): void {
      const s = ext(this);
      if (s._pressReleaseTimer !== undefined) clearTimeout(s._pressReleaseTimer);
      if (s._switchTimer !== undefined) clearTimeout(s._switchTimer);
      s._pressReleaseTimer = undefined;
      s._switchTimer = undefined;
    },
  },
  pageLifetimes: {
    show(): void {
      this.refreshAppearance();
    },
  },
  methods: {
    refreshAppearance(): void {
      this.setData({
        rootClass: withMotionClass(withThemeClass('theme-root', getThemeMode()), getReduceMotion()),
      });
    },

    onTouchStart(event: { currentTarget: { dataset: { index: number } } }): void {
      const s = ext(this);
      if (s._pressReleaseTimer !== undefined) clearTimeout(s._pressReleaseTimer);
      s._pressReleaseTimer = undefined;
      this.setData({ pressedIndex: event.currentTarget.dataset.index });
    },

    scheduleRelease(): void {
      const s = ext(this);
      if (s._pressReleaseTimer !== undefined) clearTimeout(s._pressReleaseTimer);
      s._pressReleaseTimer = setTimeout(() => {
        s._pressReleaseTimer = undefined;
        s.setData({ pressedIndex: -1 });
      }, motionDuration(PRESS_RELEASE_DELAY_MS));
    },

    onTouchEnd(): void {
      this.scheduleRelease();
    },

    onTouchCancel(): void {
      const s = ext(this);
      if (s._pressReleaseTimer !== undefined) clearTimeout(s._pressReleaseTimer);
      s._pressReleaseTimer = undefined;
      this.setData({ pressedIndex: -1 });
    },

    onTap(event: { currentTarget: { dataset: { index: number; path: string } } }): void {
      const { index, path } = event.currentTarget.dataset;
      const s = ext(this);
      if (s._switchTimer !== undefined) {
        clearTimeout(s._switchTimer);
        s._switchTimer = undefined;
      }
      if (index === this.data.selected) {
        this.setData({ pressedIndex: index });
        this.scheduleRelease();
        wx.pageScrollTo({ scrollTop: 0, duration: 200, fail: () => undefined });
        return;
      }
      triggerHaptic();
      s._switchTimer = setTimeout(() => {
        s._switchTimer = undefined;
        const app = getApp<{ globalData?: { lastTabSwitchAt?: number } }>();
        if (app.globalData) app.globalData.lastTabSwitchAt = Date.now();
        wx.switchTab({ url: path });
      }, motionDuration(TAB_SWITCH_DELAY_MS));
    },
  },
});

export {};
