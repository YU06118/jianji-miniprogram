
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

Component({
  data: {
    selected: 0,
    fallback: false,
    pressedIndex: -1,
    list: [
      { pagePath: '/pages/index/index', text: '首页', icon: '⌂' },
      { pagePath: '/pages/stats/index', text: '统计', icon: '◔' },
      { pagePath: '/pages/mine/index', text: '我的', icon: '○' },
    ] as TabItem[],
  } as TabBarData,
  lifetimes: {
    created(): void {
      const s = ext(this);
      s._pressReleaseTimer = undefined;
      s._switchTimer = undefined;
    },
    attached(): void {
      const app = getApp<{ globalData?: { compat?: { glassSupported?: boolean } | null } | undefined }>();
      const supported = app.globalData?.compat?.glassSupported;
      if (supported === false) {
        this.setData({ fallback: true });
      }
    },
    detached(): void {
      const s = ext(this);
      if (s._pressReleaseTimer !== undefined) clearTimeout(s._pressReleaseTimer);
      if (s._switchTimer !== undefined) clearTimeout(s._switchTimer);
      s._pressReleaseTimer = undefined;
      s._switchTimer = undefined;
    },
  },
  methods: {
    onTouchStart(event: { currentTarget: { dataset: { index: number } } }): void {
      const s = ext(this);
      if (s._pressReleaseTimer !== undefined) clearTimeout(s._pressReleaseTimer);
      s._pressReleaseTimer = undefined;
      this.setData({ pressedIndex: event.currentTarget.dataset.index });
    },

    onTouchEnd(): void {
      const s = ext(this);
      if (s._pressReleaseTimer !== undefined) clearTimeout(s._pressReleaseTimer);
      s._pressReleaseTimer = setTimeout(() => {
        s._pressReleaseTimer = undefined;
        s.setData({ pressedIndex: -1 });
      }, PRESS_RELEASE_DELAY_MS);
    },

    onTouchCancel(): void {
      const s = ext(this);
      if (s._pressReleaseTimer !== undefined) clearTimeout(s._pressReleaseTimer);
      s._pressReleaseTimer = undefined;
      this.setData({ pressedIndex: -1 });
    },

    onTap(event: { currentTarget: { dataset: { index: number; path: string } } }): void {
      const { index, path } = event.currentTarget.dataset;
      if (index === this.data.selected) return; 
      const s = ext(this);
      if (s._switchTimer !== undefined) clearTimeout(s._switchTimer);
      s._switchTimer = setTimeout(() => {
        s._switchTimer = undefined;
        const app = getApp<{ globalData?: { lastTabSwitchAt?: number } }>();
        if (app.globalData) app.globalData.lastTabSwitchAt = Date.now();
        wx.switchTab({ url: path });
      }, TAB_SWITCH_DELAY_MS);
    },
  },
});
