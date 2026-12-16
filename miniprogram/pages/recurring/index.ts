import type { Account, CompatInfo, RecordType } from '../../types';
import { ensurePresetAccounts, listAccounts } from '../../services/category.service';
import {
  createRecurring,
  deleteRecurring,
  listRecurring,
  materializeDueRecurring,
  updateRecurring,
} from '../../services/recurring.service';
import { monthOf, todayISO8 } from '../../utils/date';
import { formatYuan, parseAmountToCents } from '../../utils/money';
import { getThemeBootstrap } from '../../utils/nav';
import { playPageEnter } from '../../utils/page-transition';
import { showErrorToast, showSuccessToast } from '../../utils/logger';

interface RecurringView {
  id: string;
  icon: string;
  name: string;
  type: RecordType;
  amountText: string;
  note: string;
  scheduleText: string;
  enabled: boolean;
  enabledText: string;
}

interface RecurringData {
  compat: CompatInfo | null;
  navSafeTop: number;
  pageEnterSeq: 0 | 1 | 2;
  items: RecurringView[];
  showForm: boolean;
  editId: string;
  formType: RecordType;
  formAccounts: Account[];
  formAccountId: string;
  formAccountIndex: number;
  formAccountName: string;
  formAmountText: string;
  formNote: string;
  formDay: number;
  dayOptions: number[];
  formStartMonth: string;
}

function clampAmountText(raw: string): string {
  const cleaned = raw.replace(/[^\d.]/g, '').replace(/^0+(?=\d)/, '');
  let candidate = cleaned;
  while (candidate.length > 0 && parseAmountToCents(candidate) === null) {
    candidate = candidate.slice(0, -1);
  }
  return candidate;
}

Page({
  data: {
    compat: null,
    navSafeTop: 0,
    pageEnterSeq: 0,
    items: [],
    showForm: false,
    editId: '',
    formType: 'expense' as RecordType,
    formAccounts: [],
    formAccountId: '',
    formAccountIndex: 0,
    formAccountName: '请选择分类',
    formAmountText: '',
    formNote: '',
    formDay: 1,
    dayOptions: Array.from({ length: 31 }, (_, index) => index + 1),
    formStartMonth: '',
  } as RecurringData,

  onLoad(): void {
    ensurePresetAccounts();
    this.setData(getThemeBootstrap());
    playPageEnter(this);
  },

  onShow(): void {
    const created = materializeDueRecurring();
    this.reload();
    if (created.length > 0) {
      showSuccessToast(`已自动生成 ${created.length} 笔周期账单`);
    }
  },

  reload(): void {
    const accounts = listAccounts();
    const map = new Map(accounts.map((a) => [a._id, a]));
    const items: RecurringView[] = listRecurring().map((rule) => {
      const account = map.get(rule.accountId);
      const range = rule.endMonth
        ? `${rule.startMonth} 至 ${rule.endMonth}`
        : `${rule.startMonth} 起`;
      return {
        id: rule._id,
        icon: account?.icon ?? '◉',
        name: account?.name ?? '未分类',
        type: rule.type,
        amountText: formatYuan(rule.amountInCents),
        note: rule.note,
        scheduleText: `每月 ${rule.dayOfMonth} 日 · ${range}`,
        enabled: rule.enabled,
        enabledText: rule.enabled ? '启用中' : '已停用',
      };
    });
    this.setData({ items });
  },

  fillAccountDefaults(type: RecordType, preferredId?: string): void {
    const accounts = listAccounts(type);
    const index = preferredId ? accounts.findIndex((a) => a._id === preferredId) : 0;
    const account = index >= 0 ? accounts[index] : undefined;
    this.setData({
      formType: type,
      formAccounts: accounts,
      formAccountId: account?._id ?? '',
      formAccountIndex: index >= 0 ? index : 0,
      formAccountName: account?.name ?? '请选择分类',
    });
  },

  openAdd(): void {
    this.setData({
      showForm: true,
      editId: '',
      formAmountText: '',
      formNote: '',
      formDay: 1,
      formStartMonth: monthOf(),
    });
    this.fillAccountDefaults('expense');
  },

  onEdit(event: { currentTarget: { dataset: { id: string } } }): void {
    const rule = listRecurring().find((r) => r._id === event.currentTarget.dataset.id);
    if (!rule) return;
    this.setData({
      showForm: true,
      editId: rule._id,
      formAmountText: formatYuan(rule.amountInCents),
      formNote: rule.note,
      formDay: rule.dayOfMonth,
      formStartMonth: rule.startMonth,
    });
    this.fillAccountDefaults(rule.type, rule.accountId);
    if (this.data.formAccountId === '') {
      this.setData({ formAccountId: rule.accountId, formAccountName: '未分类' });
    }
  },

  closeForm(): void {
    this.setData({ showForm: false });
  },

  onFormTypeChange(event: { currentTarget: { dataset: { type: RecordType } } }): void {
    const type = event.currentTarget.dataset.type;
    if (type === this.data.formType) return;
    this.fillAccountDefaults(type);
  },

  onFormAccountChange(event: { detail: { value: string } }): void {
    const index = Number(event.detail.value);
    const account = this.data.formAccounts[index];
    if (!account) return;
    this.setData({
      formAccountIndex: index,
      formAccountId: account._id,
      formAccountName: account.name,
    });
  },

  onFormAmountInput(event: { detail: { value: string } }): void {
    this.setData({ formAmountText: clampAmountText(event.detail.value) });
  },

  onFormAmountBlur(): void {
    const cents = parseAmountToCents(this.data.formAmountText);
    const formatted = cents !== null && cents > 0 ? formatYuan(cents) : '';
    this.setData({ formAmountText: formatted });
  },

  onFormNoteInput(event: { detail: { value: string } }): void {
    this.setData({ formNote: event.detail.value.slice(0, 100) });
  },

  onFormDayChange(event: { detail: { value: string } }): void {
    const day = Number(this.data.dayOptions[Number(event.detail.value)]);
    if (Number.isInteger(day) && day >= 1 && day <= 31) {
      this.setData({ formDay: day });
    }
  },

  onFormStartMonthChange(event: { detail: { value: string } }): void {
    const value = event.detail.value;
    if (/^\d{4}-\d{2}$/.test(value)) this.setData({ formStartMonth: value });
  },

  onSave(): void {
    const amountInCents = parseAmountToCents(this.data.formAmountText);
    if (amountInCents === null || amountInCents <= 0) {
      showErrorToast('请输入有效金额');
      return;
    }
    if (!this.data.formAccountId) {
      showErrorToast('请选择分类');
      return;
    }
    const input = {
      type: this.data.formType,
      accountId: this.data.formAccountId,
      amountInCents,
      note: this.data.formNote.trim(),
      dayOfMonth: this.data.formDay,
      startMonth: this.data.formStartMonth || todayISO8().slice(0, 7),
    };
    try {
      if (this.data.editId) {
        updateRecurring(this.data.editId, input);
      } else {
        createRecurring(input);
      }
      const created = materializeDueRecurring();
      this.setData({ showForm: false });
      this.reload();
      showSuccessToast(created.length > 0 ? `已保存，并生成 ${created.length} 笔` : '已保存');
    } catch (error) {
      showErrorToast(error instanceof Error ? error.message : '保存失败');
    }
  },

  onToggleEnabled(event: { currentTarget: { dataset: { id: string } } }): void {
    const rule = listRecurring().find((r) => r._id === event.currentTarget.dataset.id);
    if (!rule) return;
    try {
      updateRecurring(rule._id, { enabled: !rule.enabled });
      const created = rule.enabled ? [] : materializeDueRecurring();
      this.reload();
      showSuccessToast(created.length > 0 ? `已启用，并生成 ${created.length} 笔` : '已更新');
    } catch (error) {
      showErrorToast(error instanceof Error ? error.message : '操作失败');
    }
  },

  async onDelete(event: { currentTarget: { dataset: { id: string } } }): Promise<void> {
    const id = event.currentTarget.dataset.id;
    const confirmed = await new Promise<boolean>((resolve) => {
      wx.showModal({
        title: '删除这条周期记账？',
        content: '删除后不再自动生成新账单，已生成的记录会保留。',
        confirmText: '删除',
        cancelText: '取消',
        success: (res) => resolve(res.confirm),
        fail: () => resolve(false),
      });
    });
    if (!confirmed) return;
    if (!deleteRecurring(id)) {
      showErrorToast('删除失败');
      return;
    }
    showSuccessToast('已删除');
    this.reload();
  },
});
