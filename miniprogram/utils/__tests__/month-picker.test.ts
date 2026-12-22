interface MonthPickerPage {
  data: { currentMonth: string };
  onMonthPick(event: { detail: { value: string } }): void;
}

interface MockPageThis {
  data: { currentMonth: string };
  setData(patch: { currentMonth?: string }, callback?: () => void): void;
  refresh: jest.Mock;
}

let captured: MonthPickerPage | null = null;

function loadPage(path: string): MonthPickerPage {
  captured = null;
  (globalThis as unknown as { Page: (config: MonthPickerPage) => void }).Page = (config) => {
    captured = config;
  };
  jest.isolateModules(() => {
    require(path);
  });
  if (!captured) throw new Error(`Page not registered: ${path}`);
  return captured;
}

function makeContext(month: string): MockPageThis {
  const ctx: MockPageThis = {
    data: { currentMonth: month },
    refresh: jest.fn(),
    setData(patch, callback) {
      if (patch.currentMonth !== undefined) ctx.data.currentMonth = patch.currentMonth;
      if (callback) callback();
    },
  };
  return ctx;
}

describe.each([
  ['首页', '../../pages/index/index'],
  ['统计页', '../../pages/stats/index'],
])('%s月份标签可选月份', (_label, path) => {
  it('选择其他月份后更新并刷新', () => {
    const page = loadPage(path);
    const ctx = makeContext('2026-04');
    page.onMonthPick.call(ctx as unknown as MonthPickerPage, { detail: { value: '2025-11' } });
    expect(ctx.data.currentMonth).toBe('2025-11');
    expect(ctx.refresh).toHaveBeenCalledTimes(1);
  });

  it('兼容 YYYY-MM-DD 返回值，相同月份或非法值不刷新', () => {
    const page = loadPage(path);
    const ctx = makeContext('2026-04');
    page.onMonthPick.call(ctx as unknown as MonthPickerPage, { detail: { value: '2024-02-01' } });
    expect(ctx.data.currentMonth).toBe('2024-02');
    expect(ctx.refresh).toHaveBeenCalledTimes(1);

    page.onMonthPick.call(ctx as unknown as MonthPickerPage, { detail: { value: '2024-02' } });
    page.onMonthPick.call(ctx as unknown as MonthPickerPage, { detail: { value: 'invalid' } });
    expect(ctx.data.currentMonth).toBe('2024-02');
    expect(ctx.refresh).toHaveBeenCalledTimes(1);
  });
});
