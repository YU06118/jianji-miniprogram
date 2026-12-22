import type { Account, CompatInfo } from '../../types';
import { getRecord, deleteRecord } from '../../services/record.service';
import { listAccounts } from '../../services/category.service';
import { getThemeBootstrap } from '../../utils/nav';
import { playPageEnter, exitAndBack } from '../../utils/page-transition';
import { formatYuan } from '../../utils/money';
import { showSuccessToast } from '../../utils/logger';
import { triggerHaptic } from '../../utils/haptics';

interface DetailData {
  compat: CompatInfo | null;
  navSafeTop: number;
  pageEnterSeq: 0 | 1 | 2;
  id: string;
  type: 'income' | 'expense';
  amountText: string;
  accountName: string;
  accountIcon: string;
  date: string;
  note: string;
  images: string[];
  tags: string[];
  notFound: boolean;
}

Page({
  data: {
    compat: null,
    navSafeTop: 0,
    pageEnterSeq: 0,
    id: '',
    type: 'expense',
    amountText: '0.00',
    accountName: '',
    accountIcon: '',
    date: '',
    note: '',
    images: [],
    tags: [],
    notFound: false,
  } as DetailData,

  onLoad(options: { id?: string }): void {
    this.setData({ ...getThemeBootstrap(), id: options.id ?? '' });
    playPageEnter(this);
  },

  onShow(): void {
    if (!this.refresh()) {
      const self = this as unknown as { _leaving?: boolean };
      if (self._leaving) return;
      self._leaving = true;
      exitAndBack();
    }
  },

  refresh(): boolean {
    const record = this.data.id ? getRecord(this.data.id) : null;
    if (!record) {
      this.setData({ notFound: true });
      return false;
    }
    const account: Account | undefined = listAccounts().find((a) => a._id === record.accountId);
    this.setData({
      notFound: false,
      id: record._id,
      type: record.type,
      amountText: formatYuan(record.amountInCents),
      accountName: account?.name ?? '未分类',
      accountIcon: account?.icon ?? '◉',
      date: record.date,
      note: record.note,
      images: record.images,
      tags: record.tags ?? [],
    });
    return true;
  },

  onEdit(): void {
    wx.navigateTo({ url: `/pages/record-editor/index?id=${this.data.id}` });
  },

  onCopy(): void {
    wx.navigateTo({ url: `/pages/record-editor/index?copyFrom=${this.data.id}` });
  },

  async onDelete(): Promise<void> {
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
    deleteRecord(this.data.id);
    triggerHaptic();
    showSuccessToast('已删除');
    exitAndBack();
  },

  onPreviewImage(event: { currentTarget: { dataset: { src: string } } }): void {
    wx.previewImage({ current: event.currentTarget.dataset.src, urls: this.data.images });
  },
});
