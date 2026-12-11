const TAB_SWITCH_WINDOW_MS = 800;

export function playPageEnter(page: unknown): void {
  const target = page as
    | { data?: { pageEnterSeq?: number }; setData?: (data: Record<string, unknown>) => void }
    | undefined;
  if (!target?.setData) return;
  const current = target.data?.pageEnterSeq ?? 0;
  target.setData({ pageEnterSeq: current === 1 ? 2 : 1 });
}

export function exitAndBack(): void {
  const pages = getCurrentPages();
  if (pages.length <= 1) {
    wx.reLaunch({ url: '/pages/index/index' });
    return;
  }
  const current = pages[pages.length - 1] as unknown as { _exitRequested?: boolean };
  if (current._exitRequested) return;
  current._exitRequested = true;
  wx.navigateBack();
}

export function playTabEnter(page: unknown): void {
  const target = page as {
    data?: { enterSeq?: number };
    setData?: (data: Record<string, unknown>) => void;
  };
  if (!target?.setData) return;
  const app = getApp<{ globalData?: { lastTabSwitchAt?: number } }>();
  const switchedAt = app.globalData?.lastTabSwitchAt ?? 0;
  if (Date.now() - switchedAt > TAB_SWITCH_WINDOW_MS) return;
  const current = target.data?.enterSeq ?? 0;
  target.setData({ enterSeq: current === 1 ? 2 : 1 });
}
