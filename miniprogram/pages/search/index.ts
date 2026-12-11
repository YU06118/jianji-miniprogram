import type { Account, CompatInfo, RecordType } from '../../types';
import { queryRecords } from '../../services/record.service';
import { listAccounts, ensurePresetAccounts } from '../../services/category.service';
import { getThemeBootstrap } from '../../utils/nav';
import { playPageEnter } from '../../utils/page-transition';
import { formatYuan } from '../../utils/money';

const SEARCH_PAGE_SIZE = 20;

interface ResultItem {
  id: string;
  icon: string;
  name: string;
  note: string;
  date: string;
  type: RecordType;
  amountText: string;
}

Page({
  data: {
    compat: null as CompatInfo | null,
    navSafeTop: 0,
    pageEnterSeq: 0,
    keyword: '',
    accounts: [] as Account[],
    accountIndex: -1,
    type: '' as '' | RecordType,
    results: [] as ResultItem[],
    searched: false,
    page: 0,
    hasMore: false,
  },

  onLoad(): void {
    ensurePresetAccounts();
    this.setData({ ...getThemeBootstrap(), accounts: listAccounts() });
    playPageEnter(this);
  },

  onShow(): void {
    const accounts = listAccounts();
    const index = this.data.accountIndex;
    this.setData({ accounts, accountIndex: index >= 0 && index < accounts.length ? index : -1 });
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
    const records = queryRecords({
      keyword: this.data.keyword,
      accountId: account?._id,
      type: this.data.type || undefined,
      page,
      pageSize: SEARCH_PAGE_SIZE,
    });
    const map = new Map(this.data.accounts.map((a) => [a._id, a]));
    const items: ResultItem[] = records.map((r) => {
      const acc = map.get(r.accountId);
      return {
        id: r._id,
        icon: acc?.icon ?? '◉',
        name: acc?.name ?? '未分类',
        note: r.note,
        date: r.date,
        type: r.type,
        amountText: formatYuan(r.amountInCents),
      };
    });
    this.setData({
      results: replace ? items : [...this.data.results, ...items],
      page,
      hasMore: records.length >= SEARCH_PAGE_SIZE,
      searched: true,
    });
  },

  onClear(): void {
    this.setData({
      keyword: '',
      accountIndex: -1,
      type: '',
      results: [],
      searched: false,
      page: 0,
      hasMore: false,
    });
  },

  onOpenDetail(event: { currentTarget: { dataset: { id: string } } }): void {
    wx.navigateTo({ url: `/pages/record-detail/index?id=${event.currentTarget.dataset.id}` });
  },
});
