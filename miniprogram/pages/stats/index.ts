import type { CompatInfo } from '../../types';
import {
  summarizeMonth,
  categoryRatios,
  monthlyTrend,
  comparePreviousMonth,
  dailyAverageExpense,
  topExpenseRecords,
  monthDailyTotals,
  buildCalendarCells,
} from '../../services/stats.service';
import type { CalendarCell } from '../../services/stats.service';
import { listAccounts, ensurePresetAccounts } from '../../services/category.service';
import { computeProgress, budgetsOfMonth } from '../../services/budget.service';
import type { BudgetProgress } from '../../services/budget.service';
import { readAllRecords } from '../../utils/storage';
import { isValidMonth, monthOf, shiftMonth, todayISO8 } from '../../utils/date';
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
interface TopView {
  id: string;
  icon: string;
  name: string;
  note: string;
  date: string;
  amountText: string;
}
interface CalendarCellView extends CalendarCell {
  expenseShort: string;
}
interface CalendarDayItem {
  id: string;
  icon: string;
  name: string;
  note: string;
  type: 'income' | 'expense';
  amountText: string;
}

const WEEKDAYS = ['一', '二', '三', '四', '五', '六', '日'];

function shortYuan(cents: number): string {
  if (cents <= 0) return '';
  const yuan = cents / 100;
  if (yuan >= 10000) return `${(yuan / 10000).toFixed(1)}万`;
  if (yuan >= 100) return `${Math.round(yuan)}`;
  return yuan.toFixed(yuan % 1 === 0 ? 0 : 1);
}

Page({
  data: {
    compat: null as CompatInfo | null,
    navSafeTop: 0,
    enterSeq: 0,
    currentMonth: '',
    ratioType: 'expense' as 'expense' | 'income',
    expenseCents: 0,
    incomeCents: 0,
    balanceCents: 0,
    segments: [] as SegmentView[],
    centerLabel: '本月支出',
    centerValue: '0.00',
    ratios: [] as RatioView[],
    hasRatioData: false,
    barData: [] as Array<{ label: string; value: number }>,
    barColor: TOKEN_ACCENT,
    barHighlightColor: TOKEN_EXPENSE,
    progresses: [] as ProgressView[],
    hasBudget: false,
    hasExpense: false,
    momText: '上月无支出',
    momUp: false,
    momDown: false,
    dailyAvgText: '0.00',
    topList: [] as TopView[],
    calendarWeekdays: WEEKDAYS,
    calendarCells: [] as CalendarCellView[],
    calendarSelectedDate: '',
    calendarSheetShow: false,
    calendarDaySummary: '',
    calendarDayItems: [] as CalendarDayItem[],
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
    const ratioType = this.data.ratioType === 'income' ? 'income' : 'expense';
    const allRecords = readAllRecords();
    const accounts = listAccounts();
    const summary = summarizeMonth(allRecords, month);

    const ratios = categoryRatios(allRecords, accounts, month, ratioType);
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

    const trend = monthlyTrend(allRecords, month, 6);
    const barData = trend.map((t) => ({
      label: `${t.month.slice(5)}月`,
      value: t.expenseInCents,
    }));

    const budgets = budgetsOfMonth(month);
    const progress: BudgetProgress[] = computeProgress(month, allRecords, accounts, budgets);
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

    const comparison = comparePreviousMonth(allRecords, month);
    let momText = '上月无支出';
    let momUp = false;
    let momDown = false;
    if (comparison.percent !== null) {
      const pct = Math.abs(comparison.percent * 100).toFixed(1);
      if (comparison.deltaInCents > 0) {
        momText = `较上月 +${pct}%`;
        momUp = true;
      } else if (comparison.deltaInCents < 0) {
        momText = `较上月 -${pct}%`;
        momDown = true;
      } else {
        momText = '与上月持平';
      }
    }

    const accountMap = new Map(accounts.map((a) => [a._id, a]));
    const topList: TopView[] = topExpenseRecords(allRecords, month, 5).map((r) => {
      const acc = accountMap.get(r.accountId);
      return {
        id: r._id,
        icon: acc?.icon ?? '◉',
        name: acc?.name ?? '未分类',
        note: r.note,
        date: r.date,
        amountText: formatYuan(r.amountInCents),
      };
    });

    const calendarCells: CalendarCellView[] = buildCalendarCells(
      month,
      monthDailyTotals(allRecords, month)
    ).map((cell) => ({
      ...cell,
      expenseShort: shortYuan(cell.expenseInCents),
    }));

    const ratioTotal = ratioType === 'income' ? summary.incomeInCents : summary.expenseInCents;
    this.setData({
      expenseCents: summary.expenseInCents,
      incomeCents: summary.incomeInCents,
      balanceCents: summary.balanceInCents,
      centerLabel: ratioType === 'income' ? '本月收入' : '本月支出',
      centerValue: formatYuan(ratioTotal),
      segments: segmentViews,
      ratios: ratioViews,
      hasRatioData: ratioViews.length > 0,
      barData,
      progresses: progressViews,
      hasBudget: progressViews.length > 0,
      hasExpense: summary.expenseInCents > 0,
      momText,
      momUp,
      momDown,
      dailyAvgText: formatYuan(dailyAverageExpense(allRecords, month, todayISO8())),
      topList,
      calendarCells,
      calendarSheetShow: false,
      empty: allRecords.filter((r) => !r.isDeleted && r.date.slice(0, 7) === month).length === 0,
    });
  },

  onCalendarDayTap(event: { currentTarget: { dataset: { date: string } } }): void {
    const date = event.currentTarget.dataset.date;
    if (!date) return;
    const records = readAllRecords()
      .filter((r) => !r.isDeleted && r.date === date)
      .sort((a, b) => b.createdAtMs - a.createdAtMs);
    const accounts = listAccounts();
    const accountMap = new Map(accounts.map((a) => [a._id, a]));
    let expense = 0;
    let income = 0;
    const items: CalendarDayItem[] = records.map((r) => {
      if (r.type === 'expense') expense += r.amountInCents;
      else income += r.amountInCents;
      const acc = accountMap.get(r.accountId);
      return {
        id: r._id,
        icon: acc?.icon ?? '◉',
        name: acc?.name ?? '未分类',
        note: r.note,
        type: r.type,
        amountText: formatYuan(r.amountInCents),
      };
    });
    this.setData({
      calendarSelectedDate: date,
      calendarDaySummary: `支出 ¥${formatYuan(expense)} · 收入 ¥${formatYuan(income)}`,
      calendarDayItems: items,
      calendarSheetShow: true,
    });
  },

  onCalendarClose(): void {
    this.setData({ calendarSheetShow: false });
  },

  onCalendarItemTap(event: { currentTarget: { dataset: { id: string } } }): void {
    this.setData({ calendarSheetShow: false });
    wx.navigateTo({ url: `/pages/record-detail/index?id=${event.currentTarget.dataset.id}` });
  },

  onRatioTypeChange(event: { currentTarget: { dataset: { type: 'expense' | 'income' } } }): void {
    const ratioType = event.currentTarget.dataset.type === 'income' ? 'income' : 'expense';
    if (ratioType === this.data.ratioType) return;
    this.setData({ ratioType }, () => this.refresh());
  },

  onTopTap(event: { currentTarget: { dataset: { id: string } } }): void {
    wx.navigateTo({ url: `/pages/record-detail/index?id=${event.currentTarget.dataset.id}` });
  },

  onPrevMonth(): void {
    this.setData({ currentMonth: shiftMonth(this.data.currentMonth, -1) }, () => this.refresh());
  },

  onMonthPick(event: { detail: { value: string } }): void {
    const month = String(event.detail.value ?? '').slice(0, 7);
    if (!isValidMonth(month) || month === this.data.currentMonth) return;
    this.setData({ currentMonth: month }, () => this.refresh());
  },

  onNextMonth(): void {
    this.setData({ currentMonth: shiftMonth(this.data.currentMonth, 1) }, () => this.refresh());
  },

  goToBudget(): void {
    wx.navigateTo({ url: `/pages/budget-manage/index?month=${this.data.currentMonth}` });
  },
});
