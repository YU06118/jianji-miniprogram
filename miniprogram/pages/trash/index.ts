import type { Account, CompatInfo } from '../../types';
import { listDeletedRecords, restoreRecord } from '../../services/record.service';
import { listAccounts } from '../../services/category.service';
import { getThemeBootstrap } from '../../utils/nav';
import { playPageEnter } from '../../utils/page-transition';
import { formatYuan } from '../../utils/money';
import { showSuccessToast, showErrorToast } from '../../utils/logger';

interface TrashItem {
  id: string;
  type: 'income' | 'expense';
  icon: string;
  name: string;
  amountText: string;
  date: string;
  note: string;
  deletedAt: string;
}

interface TrashData {
  compat: CompatInfo | null;
  navSafeTop: number;
  pageEnterSeq: 0 | 1 | 2;
  items: TrashItem[];
}

Page({
  data: {
    compat: null,
    navSafeTop: 0,
    pageEnterSeq: 0,
    items: [],
  } as TrashData,

  onLoad(): void {
    this.setData(getThemeBootstrap());
    playPageEnter(this);
  },

  onShow(): void {
    this.refresh();
  },

  refresh(): void {
    const accounts = listAccounts();
    const map: Record<string, Account> = {};
    accounts.forEach((a) => {
      map[a._id] = a;
    });
    const items: TrashItem[] = listDeletedRecords().map((r) => {
      const account = map[r.accountId];
      const deleted = new Date(r.updatedAtMs || Date.parse(r.updatedAt));
      const deletedAt = Number.isNaN(deleted.getTime())
        ? ''
        : `${deleted.getFullYear()}-${String(deleted.getMonth() + 1).padStart(2, '0')}-${String(
            deleted.getDate()
          ).padStart(2, '0')}`;
      return {
        id: r._id,
        type: r.type,
        icon: account?.icon ?? '◉',
        name: account?.name ?? '未分类',
        amountText: formatYuan(r.amountInCents),
        date: r.date,
        note: r.note,
        deletedAt,
      };
    });
    this.setData({ items });
  },

  onRestore(event: { currentTarget: { dataset: { id: string } } }): void {
    const id = event.currentTarget.dataset.id;
    const restored = restoreRecord(id);
    if (!restored) {
      showErrorToast('恢复失败');
      return;
    }
    showSuccessToast('已恢复');
    this.refresh();
  },
});
