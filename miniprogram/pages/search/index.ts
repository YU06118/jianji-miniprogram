import type { Account, CompatInfo, RecordType } from '../../types';
import { filterRecords } from '../../services/record.service';
import type { RecordSort } from '../../services/record.service';
import { listAccounts, ensurePresetAccounts } from '../../services/category.service';
import { readAllRecords } from '../../utils/storage';
import { collectHistoryTags } from '../../utils/tags';
import { getThemeBootstrap } from '../../utils/nav';
import { playPageEnter } from '../../utils/page-transition';
import { formatYuan, parseAmountToCents } from '../../utils/money';

const SEARCH_PAGE_SIZE = 20;

interface ResultItem {
  id: string;
  icon: string;
  name: string;
  note: string;
  tags: string[];
  date: string;
  type: RecordType;
  amountText: string;
}

const SORT_OPTIONS: ReadonlyArray<{ value: RecordSort; label: string }> = [
  { value: 'date_desc', label: '最新' },
  { value: 'amount_desc', label: '金额↓' },
  { value: 'amount_asc', label: '金额↑' },
];

Page({
  data: {
    compat: null as CompatInfo | null,
    navSafeTop: 0,
    pageEnterSeq: 0,
    keyword: '',
    accounts: [] as Account[],
    accountIndex: -1,
    type: '' as '' | RecordType,
    startDate: '',
    endDate: '',
    minAmountText: '',
    maxAmountText: '',
    sortBy: 'date_desc' as RecordSort,
    sortOptions: SORT_OPTIONS,
    tag: '',
    historyTags: [] as string[],
    results: [] as ResultItem[],
    totalCount: 0,
    totalExpenseText: '0.00',
    totalIncomeText: '0.00',
    searched: false,
    page: 0,
    hasMore: false,
  },

  onLoad(): void {
    ensurePresetAccounts();
    this.setData({
      ...getThemeBootstrap(),
      accounts: listAccounts(),
      historyTags: collectHistoryTags(readAllRecords(), 12),
    });
    playPageEnter(this);
  },

  onShow(): void {
    const accounts = listAccounts();
    const index = this.data.accountIndex;
    this.setData({
      accounts,
      accountIndex: index >= 0 && index < accounts.length ? index : -1,
      historyTags: collectHistoryTags(readAllRecords(), 12),
    });
    if (this.data.searched) this.runSearch(0, true);
  },

  onKeywordInput(event: { detail: { value: string } }): void {
    this.setData({ keyword: event.detail.value });
  },

  onAccountChange(event: { detail: { value: string } }): void {
    this.setData({ accountIndex: Number(event.detail.value) });
  },

  onTypeChange(event: { currentTarget: { dataset: { type: '' | RecordType } } }): void {
    const type = event.currentTarget.dataset.type;
    this.setData({ type: this.data.type === type ? '' : type });
  },

  onStartDateChange(event: { detail: { value: string } }): void {
    this.setData({ startDate: event.detail.value });
  },

  onEndDateChange(event: { detail: { value: string } }): void {
    this.setData({ endDate: event.detail.value });
  },

  onClearDate(): void {
    this.setData({ startDate: '', endDate: '' });
  },

  onAmountFilterInput(event: {
    currentTarget: { dataset: { field: 'min' | 'max' } };
    detail: { value: string };
  }): void {
    const cleaned = event.detail.value
      .replace(/[^\d.]/g, '')
      .replace(/^(\d*\.?\d{0,2}).*$/, '$1')
      .slice(0, 12);
    if (event.currentTarget.dataset.field === 'min') {
      this.setData({ minAmountText: cleaned });
    } else {
      this.setData({ maxAmountText: cleaned });
    }
  },

  onSortChange(event: { currentTarget: { dataset: { sort: RecordSort } } }): void {
    this.setData({ sortBy: event.currentTarget.dataset.sort });
  },

  onTagTap(event: { currentTarget: { dataset: { tag: string } } }): void {
    const tag = event.currentTarget.dataset.tag;
    this.setData({ tag: this.data.tag === tag ? '' : tag });
  },

  onSearch(): void {
    this.runSearch(0, true);
  },

  onReachBottom(): void {
    if (!this.data.searched || !this.data.hasMore) return;
    this.runSearch(this.data.page + 1, false);
  },

  runSearch(page: number, replace: boolean): void {
    const account =
      this.data.accountIndex >= 0 ? this.data.accounts[this.data.accountIndex] : undefined;
    const keyword = this.data.keyword.trim();
    const keywordAccountIds: string[] = [];
    if (keyword) {
      const lower = keyword.toLowerCase();
      const matched = this.data.accounts.filter((a) => a.name.toLowerCase().includes(lower));
      const ids = new Set(matched.map((a) => a._id));
      matched.forEach((parent) => {
        this.data.accounts
          .filter((child) => child.parentId === parent._id)
          .forEach((child) => ids.add(child._id));
      });
      ids.forEach((id) => keywordAccountIds.push(id));
    }
    const minText = this.data.minAmountText.trim();
    const maxText = this.data.maxAmountText.trim();
    const minParsed = minText.length > 0 ? parseAmountToCents(minText) : null;
    const maxParsed = maxText.length > 0 ? parseAmountToCents(maxText) : null;
    const filtered = filterRecords({
      keyword,
      keywordAccountIds,
      accountId: account?._id,
      type: this.data.type || undefined,
      startDate: this.data.startDate || undefined,
      endDate: this.data.endDate || undefined,
      minCents: minParsed !== null ? minParsed : undefined,
      maxCents: maxParsed !== null ? maxParsed : undefined,
      sortBy: this.data.sortBy,
      tag: this.data.tag || undefined,
    });
    let expense = 0;
    let income = 0;
    filtered.forEach((r) => {
      if (r.type === 'expense') expense += r.amountInCents;
      else income += r.amountInCents;
    });
    const pageRecords = filtered.slice(page * SEARCH_PAGE_SIZE, (page + 1) * SEARCH_PAGE_SIZE);
    const map = new Map(this.data.accounts.map((a) => [a._id, a]));
    const items: ResultItem[] = pageRecords.map((r) => {
      const acc = map.get(r.accountId);
      return {
        id: r._id,
        icon: acc?.icon ?? '◉',
        name: acc?.name ?? '未分类',
        note: r.note,
        tags: r.tags ?? [],
        date: r.date,
        type: r.type,
        amountText: formatYuan(r.amountInCents),
      };
    });
    this.setData({
      results: replace ? items : [...this.data.results, ...items],
      totalCount: filtered.length,
      totalExpenseText: formatYuan(expense),
      totalIncomeText: formatYuan(income),
      page,
      hasMore: (page + 1) * SEARCH_PAGE_SIZE < filtered.length,
      searched: true,
    });
  },

  onClear(): void {
    this.setData({
      keyword: '',
      accountIndex: -1,
      type: '',
      startDate: '',
      endDate: '',
      minAmountText: '',
      maxAmountText: '',
      sortBy: 'date_desc',
      tag: '',
      results: [],
      totalCount: 0,
      totalExpenseText: '0.00',
      totalIncomeText: '0.00',
      searched: false,
      page: 0,
      hasMore: false,
    });
  },

  onOpenDetail(event: { currentTarget: { dataset: { id: string } } }): void {
    wx.navigateTo({ url: `/pages/record-detail/index?id=${event.currentTarget.dataset.id}` });
  },
});
