import type { Account, BillRecord, CompatInfo } from '../../types';
import { summarizeMonth } from '../../services/stats.service';
import { queryRecords, groupByDay, deleteRecord, PAGE_SIZE } from '../../services/record.service';
import { ensurePresetAccounts, listAccounts } from '../../services/category.service';
import { budgetsOfMonth, computeProgress, dailyAllowance } from '../../services/budget.service';
import { materializeDueRecurring } from '../../services/recurring.service';
import { monthOf, shiftMonth, todayISO8 } from '../../utils/date';
import { getThemeBootstrap } from '../../utils/nav';
import { playTabEnter } from '../../utils/page-transition';
import { formatYuan, ratioOf } from '../../utils/money';
import { showSuccessToast } from '../../utils/logger';

interface ViewRecord {
  _id: string;
  icon: string;
  name: string;
  note: string;
  tags: string[];
  type: 'income' | 'expense';
  amountText: string;
}

interface ViewGroup {
  date: string;
  expenseCents: number;
  incomeCents: number;
  expenseText: string;
  incomeText: string;
  hasIncome: boolean;
  records: ViewRecord[];
}

interface TabBarInstance {
  setData(data: { selected: number }): void;
}

interface IndexData {
  compat: CompatInfo | null;
  navSafeTop: number;
  enterSeq: 0 | 1 | 2;
  currentMonth: string;
  incomeCents: number;
  expenseCents: number;
  balanceCents: number;
  groups: ViewGroup[];
  page: number;
  hasMore: boolean;
  loading: boolean;
  empty: boolean;
  collapsingId: string;
  budgetShow: boolean;
  budgetPercent: number;
  budgetWarning: boolean;
  budgetOver: boolean;
  budgetText: string;
}

Page({
  data: {
    compat: null,
    navSafeTop: 0,
    enterSeq: 0,
    currentMonth: '',
    incomeCents: 0,
    expenseCents: 0,
    balanceCents: 0,
    groups: [],
    page: 0,
    hasMore: false,
    loading: false,
    empty: true,
    collapsingId: '',
    budgetShow: false,
    budgetPercent: 0,
    budgetWarning: false,
    budgetOver: false,
    budgetText: '',
  } as IndexData,

  accountMap: {} as Record<string, Account>,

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
      if (tabBar) tabBar.setData({ selected: 0 });
    }
    playTabEnter(this);
    const self = this as unknown as { _firstShowDone?: boolean };
    if (!self._firstShowDone) {
      self._firstShowDone = true;
      return;
    }
    try {
      materializeDueRecurring();
    } catch (error) {
      console.error('[JJ] recurring materialize failed', error);
    }
    if (this.data.currentMonth) this.refresh();
  },

  buildViewGroups(records: BillRecord[]): ViewGroup[] {
    return groupByDay(records).map((group) => {
      const viewRecords = group.records.map((r): ViewRecord => {
        const account = this.accountMap[r.accountId];
        return {
          _id: r._id,
          icon: account?.icon ?? '◉',
          name: account?.name ?? '未分类',
          note: r.note,
          tags: r.tags ?? [],
          type: r.type,
          amountText: formatYuan(r.amountInCents),
        };
      });
      return {
        date: group.date,
        expenseCents: group.expenseInCents,
        incomeCents: group.incomeInCents,
        expenseText: formatYuan(group.expenseInCents),
        incomeText: formatYuan(group.incomeInCents),
        hasIncome: group.incomeInCents > 0,
        records: viewRecords,
      };
    });
  },

  refresh(): void {
    const accounts = listAccounts();
    const map: Record<string, Account> = {};
    accounts.forEach((a) => {
      map[a._id] = a;
    });
    this.accountMap = map;
    const month = this.data.currentMonth;
    const all = queryRecords({ month, page: 0, pageSize: Number.MAX_SAFE_INTEGER });
    const summary = summarizeMonth(all, month);
    const firstPage = all.slice(0, PAGE_SIZE);
    const budgetProgress = computeProgress(month, all, accounts, budgetsOfMonth(month));
    const totalBudget = budgetProgress.find((p) => p.accountId === null);
    let budgetShow = false;
    let budgetPercent = 0;
    let budgetWarning = false;
    let budgetOver = false;
    let budgetText = '';
    if (totalBudget && totalBudget.budgetInCents > 0) {
      budgetShow = true;
      budgetPercent = Math.min(
        Math.round(ratioOf(totalBudget.spentInCents, totalBudget.budgetInCents) * 100),
        100
      );
      budgetWarning = totalBudget.warning;
      budgetOver = totalBudget.over;
      if (totalBudget.over) {
        budgetText = `已超支 ¥${formatYuan(Math.abs(totalBudget.remainInCents))}`;
      } else if (month === monthOf()) {
        const daily = dailyAllowance(totalBudget.remainInCents, month, todayISO8());
        budgetText = `剩余 ¥${formatYuan(totalBudget.remainInCents)} · 日均 ¥${formatYuan(daily)}`;
      } else {
        budgetText = `剩余 ¥${formatYuan(totalBudget.remainInCents)}`;
      }
    }
    this.setData({
      incomeCents: summary.incomeInCents,
      expenseCents: summary.expenseInCents,
      balanceCents: summary.balanceInCents,
      groups: this.buildViewGroups(firstPage),
      page: 0,
      hasMore: all.length > firstPage.length,
      empty: firstPage.length === 0,
      loading: false,
      budgetShow,
      budgetPercent,
      budgetWarning,
      budgetOver,
      budgetText,
    });
  },

  onPrevMonth(): void {
    this.setData({ currentMonth: shiftMonth(this.data.currentMonth, -1) }, () => this.refresh());
  },

  onNextMonth(): void {
    this.setData({ currentMonth: shiftMonth(this.data.currentMonth, 1) }, () => this.refresh());
  },

  onPullDownRefresh(): void {
    this.refresh();
    wx.stopPullDownRefresh();
  },

  onReachBottom(): void {
    if (!this.data.hasMore || this.data.loading) return;
    this.setData({ loading: true });
    const nextPage = this.data.page + 1;
    const more = queryRecords({ month: this.data.currentMonth, page: nextPage });
    if (more.length === 0) {
      this.setData({ hasMore: false, loading: false });
      return;
    }
    const added = this.buildViewGroups(more);
    const groups = this.data.groups;
    const lastIndex = groups.length - 1;
    const patch: Record<string, unknown> = {
      page: nextPage,
      hasMore: more.length >= PAGE_SIZE,
      loading: false,
    };
    if (lastIndex >= 0 && added[0] && groups[lastIndex].date === added[0].date) {
      const firstAdded = added.shift() as ViewGroup;
      const last = groups[lastIndex];
      const expenseCents = last.expenseCents + firstAdded.expenseCents;
      const incomeCents = last.incomeCents + firstAdded.incomeCents;
      patch[`groups[${lastIndex}].records`] = [...last.records, ...firstAdded.records];
      patch[`groups[${lastIndex}].expenseCents`] = expenseCents;
      patch[`groups[${lastIndex}].incomeCents`] = incomeCents;
      patch[`groups[${lastIndex}].expenseText`] = formatYuan(expenseCents);
      patch[`groups[${lastIndex}].incomeText`] = formatYuan(incomeCents);
      patch[`groups[${lastIndex}].hasIncome`] = incomeCents > 0;
    }
    added.forEach((group, i) => {
      patch[`groups[${groups.length + i}]`] = group;
    });
    this.setData(patch);
  },

  goToEditor(): void {
    wx.navigateTo({ url: '/pages/record-editor/index' });
  },

  onEditRecord(event: { currentTarget: { dataset: { id: string } } }): void {
    wx.navigateTo({ url: `/pages/record-editor/index?id=${event.currentTarget.dataset.id}` });
  },

  async onDeleteRecord(event: { currentTarget: { dataset: { id: string } } }): Promise<void> {
    const id = event.currentTarget.dataset.id;
    const confirmed = await new Promise<boolean>((resolve) => {
      wx.showModal({
        title: '删除这笔记录？',
        content: '删除后可在「我的 - 最近删除」中恢复。',
        confirmText: '删除',
        cancelText: '取消',
        success: (res) => resolve(res.confirm),
        fail: () => resolve(false),
      });
    });
    if (!confirmed) return;
    const self = this as unknown as { _deleteTimer?: ReturnType<typeof setTimeout> };
    if (self._deleteTimer !== undefined) clearTimeout(self._deleteTimer);
    this.setData({ collapsingId: id });
    self._deleteTimer = setTimeout(() => {
      self._deleteTimer = undefined;
      deleteRecord(id);
      this.setData({ collapsingId: '' });
      showSuccessToast('已删除');
      this.refresh();
    }, 320);
  },

  onUnload(): void {
    const self = this as unknown as { _deleteTimer?: ReturnType<typeof setTimeout> };
    if (self._deleteTimer !== undefined) {
      clearTimeout(self._deleteTimer);
      self._deleteTimer = undefined;
    }
  },

  goToSearch(): void {
    wx.navigateTo({ url: '/pages/search/index' });
  },
});
