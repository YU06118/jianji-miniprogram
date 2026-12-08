
import type { Account, BillRecord, CompatInfo, RecordType } from '../../types';
import { listAccounts, ensurePresetAccounts } from '../../services/category.service';
import { createRecord, getRecord, updateRecord } from '../../services/record.service';
import { todayISO8 } from '../../utils/date';
import { canSaveAmount, coerceAmountInput, formatYuan, parseAmountToCents } from '../../utils/money';
import { getThemeBootstrap } from '../../utils/nav';
import { pickAndCompressImages } from '../../utils/image';
import { showErrorToast, showSuccessToast } from '../../utils/logger';

interface EditorData {
  compat: CompatInfo | null;
  navSafeTop: number;
  today: string;
  dateWheelShow: boolean;
  todayPressed: boolean;
  editId: string;
  type: RecordType;
  accounts: Account[];
  selectedAccountId: string;
  amountText: string;
  canSave: boolean;
  date: string;
  note: string;
  images: string[];
  closing: boolean;
}

const EXIT_DURATION = 320;

Page({
  data: {
    compat: null,
    navSafeTop: 0,
    today: '',
    dateWheelShow: false,
    todayPressed: false,
    editId: '',
    type: 'expense' as RecordType,
    accounts: [] as Account[],
    selectedAccountId: '',
    amountText: '',
    canSave: false,
    date: '',
    note: '',
    images: [] as string[],
    closing: false,
  } as EditorData,

  onLoad(options: { id?: string }): void {
    const accounts = ensurePresetAccounts();
    const editId = options.id ?? '';
    let record: BillRecord | null = null;
    if (editId) {
      record = getRecord(editId);
      if (!record) {
        showErrorToast('记录不存在');
        return;
      }
    }
    const type: RecordType = record?.type ?? 'expense';
    const selectedAccountId = record?.accountId ?? accounts.find((a) => a.type === type)?._id ?? '';
    const amountText = record ? formatYuan(record.amountInCents) : '';
    this.setData({
      ...getThemeBootstrap(),
      today: todayISO8(),
      editId,
      type,
      accounts: accounts.filter((a) => a.type === type),
      selectedAccountId,
      amountText,
      canSave: canSaveAmount(amountText, !!selectedAccountId),
      date: record?.date ?? todayISO8(),
      note: record?.note ?? '',
      images: record?.images ?? [],
    });
  },

  syncCanSave(): void {
    this.setData({
      canSave: canSaveAmount(this.data.amountText, !!this.data.selectedAccountId),
    });
  },

  onTypeChange(event: { currentTarget: { dataset: { type: RecordType } } }): void {
    const type = event.currentTarget.dataset.type;
    const accounts = listAccounts(type);
    this.setData({
      type,
      accounts,
      selectedAccountId: accounts.find((a) => a.type === type)?._id ?? '',
    });
    this.syncCanSave();
  },

  onSelectAccount(event: { currentTarget: { dataset: { id: string } } }): void {
    this.setData({ selectedAccountId: event.currentTarget.dataset.id });
    this.syncCanSave();
  },

  /** 系统键盘每输入一个字符都会先收敛成合法金额，非法字符 / 多余位数当场截断 */
  onAmountInput(event: { detail: { value: string } }): void {
    this.applyAmount(coerceAmountInput(event.detail.value));
  },

  /** 聚焦时还原成便于编辑的原值：去掉末尾补的 0，金额为 0 时直接清空 */
  onAmountFocus(): void {
    const text = this.data.amountText;
    if (parseAmountToCents(text) === 0) {
      this.setData({ amountText: '' });
      return;
    }
    this.setData({ amountText: text.includes('.') ? text.replace(/\.?0+$/, '') : text });
  },

  /** 失焦时统一显示两位小数，与首页 / 详情的金额格式一致 */
  onAmountBlur(): void {
    const text = this.data.amountText;
    if (text === '') return;
    this.applyAmount(formatYuan(parseAmountToCents(text) ?? 0));
  },

  /** 系统键盘上的「完成」只负责收起键盘 */
  onAmountConfirm(): void {
    wx.hideKeyboard();
  },

  /**
   * 原生 input 只在数据变化时回写显示；收敛结果与旧值相同（例如刚敲的字符被忽略）时，
   * 先写一个不同的中间值再写回，输入框才会回退到合法金额。
   */
  applyAmount(next: string): void {
    if (next === this.data.amountText) {
      this.setData({ amountText: next === '' ? '0' : '' });
    }
    this.setData({ amountText: next });
    this.syncCanSave();
  },

  onNoteInput(event: { detail: { value: string } }): void {
    this.setData({ note: event.detail.value.slice(0, 100) });
  },

  onOpenDate(): void {
    console.error('[JJ] open date');
    this.setData({ dateWheelShow: true });
  },

  onDateWheelChange(event: { detail: { value: string } }): void {
    this.setData({ date: event.detail.value, dateWheelShow: false });
  },

  onDateWheelClose(): void {
    this.setData({ dateWheelShow: false });
  },

  onToday(): void {
    this.setData({ date: todayISO8() });
  },

  onTodayTouchStart(): void {
    this.setData({ todayPressed: true });
  },

  onTodayTouchEnd(): void {
    (this as { _todayTimer?: ReturnType<typeof setTimeout> })._todayTimer = setTimeout(() => {
      (this as { _todayTimer?: ReturnType<typeof setTimeout> })._todayTimer = undefined;
      this.setData({ todayPressed: false });
    }, 120);
  },

  async onAddImages(): Promise<void> {
    const remaining = Math.max(0, 3 - this.data.images.length);
    if (remaining === 0) {
      showErrorToast('最多 3 张凭证');
      return;
    }
    const picked = await pickAndCompressImages(remaining);
    this.setData({ images: [...this.data.images, ...picked].slice(0, 3) });
  },

  onRemoveImage(event: { currentTarget: { dataset: { index: number } } }): void {
    const images = [...this.data.images];
    images.splice(event.currentTarget.dataset.index, 1);
    this.setData({ images });
  },

  onSave(): void {
    const cents = parseAmountToCents(this.data.amountText);
    if (cents === null || cents <= 0) {
      showErrorToast('请输入有效金额');
      return;
    }
    if (!this.data.selectedAccountId) {
      showErrorToast('请选择分类');
      return;
    }
    const payload = {
      accountId: this.data.selectedAccountId,
      type: this.data.type,
      amountInCents: cents,
      note: this.data.note.trim(),
      date: this.data.date,
      images: this.data.images,
    };
    try {
      if (this.data.editId) {
        updateRecord(this.data.editId, payload);
      } else {
        createRecord(payload);
      }
      showSuccessToast(this.data.editId ? '已更新' : '已记录');
      this.closeWithAnimation();
    } catch (error) {
      showErrorToast(error instanceof Error ? error.message : '保存失败');
    }
  },

  onClose(): void {
    this.closeWithAnimation();
  },

  closeWithAnimation(): void {
    if (this.data.closing) return;
    // 系统键盘可能还开着，先收起，避免回到上一页时键盘残留
    wx.hideKeyboard();
    this.setData({ closing: true });
    (this as { _exitTimer?: ReturnType<typeof setTimeout> })._exitTimer = setTimeout(() => {
      wx.navigateBack();
    }, EXIT_DURATION);
  },

  onUnload(): void {
    const self = this as { _exitTimer?: ReturnType<typeof setTimeout>; _todayTimer?: ReturnType<typeof setTimeout> };
    if (self._exitTimer !== undefined) {
      clearTimeout(self._exitTimer);
      self._exitTimer = undefined;
    }
    if (self._todayTimer !== undefined) {
      clearTimeout(self._todayTimer);
      self._todayTimer = undefined;
    }
  },
});
