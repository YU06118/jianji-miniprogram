import type { CompatInfo } from '../../types';
import { summarizeMonth, categoryRatios, monthlyTrend } from '../../services/stats.service';
import { queryRecords } from '../../services/record.service';
import { listAccounts, ensurePresetAccounts } from '../../services/category.service';
import { computeProgress, budgetsOfMonth } from '../../services/budget.service';
import type { BudgetProgress } from '../../services/budget.service';
import { readAllRecords } from '../../utils/storage';
import { monthOf, shiftMonth } from '../../utils/date';
import { getThemeBootstrap } from '../../utils/nav';
import { playTabEnter } from '../../utils/page-transition';
import { formatYuan, ratioOf } from '../../utils/money';
import { TOKEN_ACCENT, TOKEN_EXPENSE } from '../../utils/tokens';

interface TabBarInstance {
  setData(data: { selected: number }): void;
}
interface SegmentView {
  value: number;
  color: string;
  label: string;
}
interface RatioView {
  name: string;
  color: string;
  amountText: string;
  percent: number;
}
interface ProgressView {
  name: string;
  color: string;
  spentText: string;
  budgetText: string;
  remainText: string;
  percent: number;
  warning: boolean;
  over: boolean;
}

Page({
  data: {
    compat: null as CompatInfo | null,
    navSafeTop: 0,
    enterSeq: 0,
    currentMonth: '',
    expenseCents: 0,
    incomeCents: 0,
    balanceCents: 0,
    segments: [] as SegmentView[],
    centerLabel: '本月支出',
    centerValue: '0.00',
    ratios: [] as RatioView[],
    barData: [] as Array<{ label: string; value: number }>,
    barColor: TOKEN_ACCENT,
    barHighlightColor: TOKEN_EXPENSE,
    progresses: [] as ProgressView[],
    hasBudget: false,
    hasExpense: false,
    empty: true,
  },

  onLoad(): void {
    ensurePresetAccounts();
    this.setData({
      ...getThemeBootstrap(),
      currentMonth: monthOf(),
    });
    this.refresh();
  },

  onShow(): void {
    if (typeof this.getTabBar === 'function') {
      const tabBar = this.getTabBar() as unknown as TabBarInstance | undefined;
      if (tabBar) tabBar.setData({ selected: 1 });
    }
    playTabEnter(this);
    const self = this as unknown as { _firstShowDone?: boolean };
    if (!self._firstShowDone) {
      self._firstShowDone = true;
      return;
    }
    if (this.data.currentMonth) this.refresh();
  },

  refresh(): void {
    const month = this.data.currentMonth;
    const monthRecords = queryRecords({ month, page: 0, pageSize: Number.MAX_SAFE_INTEGER });
    const accounts = listAccounts();
    const summary = summarizeMonth(monthRecords, month);

    const ratios = categoryRatios(monthRecords, accounts, month, 'expense');
    const segmentViews: SegmentView[] = ratios.map((r) => ({
      value: r.amountInCents,
      color: r.color,
      label: r.name,
    }));
    const ratioViews: RatioView[] = ratios.map((r) => ({
      name: r.name,
      color: r.color,
      amountText: formatYuan(r.amountInCents),
      percent: Math.round(r.ratio * 100),
    }));

    const trend = monthlyTrend(readAllRecords(), month, 6);
    const barData = trend.map((t) => ({
      label: `${t.month.slice(5)}月`,
      value: t.expenseInCents,
    }));

    const budgets = budgetsOfMonth(month);
    const progress: BudgetProgress[] = computeProgress(month, monthRecords, accounts, budgets);
    const progressViews: ProgressView[] = progress.map((p) => ({
      name: p.name,
      color: p.color || TOKEN_ACCENT,
      spentText: formatYuan(p.spentInCents),
      budgetText: formatYuan(p.budgetInCents),
      remainText: formatYuan(Math.abs(p.remainInCents)),
      percent: Math.min(Math.round(ratioOf(p.spentInCents, p.budgetInCents) * 100), 100),
      warning: p.warning,
      over: p.over,
    }));

    this.setData({
      expenseCents: summary.expenseInCents,
      incomeCents: summary.incomeInCents,
      balanceCents: summary.balanceInCents,
      centerValue: formatYuan(summary.expenseInCents),
      segments: segmentViews,
      ratios: ratioViews,
      barData,
      progresses: progressViews,
      hasBudget: progressViews.length > 0,
      hasExpense: monthRecords.some((r) => r.type === 'expense'),
      empty: monthRecords.length === 0,
    });
  },

  onPrevMonth(): void {
    this.setData({ currentMonth: shiftMonth(this.data.currentMonth, -1) }, () => this.refresh());
  },

  onNextMonth(): void {
    this.setData({ currentMonth: shiftMonth(this.data.currentMonth, 1) }, () => this.refresh());
  },

  goToBudget(): void {
    wx.navigateTo({ url: `/pages/budget-manage/index?month=${this.data.currentMonth}` });
  },
});
