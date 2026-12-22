import type { Account, BillRecord, CompatInfo, RecordType } from '../../types';
import { listAccounts, ensurePresetAccounts } from '../../services/category.service';
import { createRecord, getRecord, updateRecord } from '../../services/record.service';
import { todayISO8 } from '../../utils/date';
import {
  canSaveAmount,
  formatYuan,
  parseAmountToCents,
  sanitizeAmountInput,
} from '../../utils/money';
import { getThemeBootstrap } from '../../utils/nav';
import { triggerHaptic } from '../../utils/haptics';
import { motionDuration } from '../../utils/motion';
import { pickAndCompressImages } from '../../utils/image';
import { showErrorToast, showSuccessToast } from '../../utils/logger';
import { collectHistoryTags, MAX_TAGS, MAX_TAG_LENGTH, normalizeTags } from '../../utils/tags';
import { readAllRecords } from '../../utils/storage';

interface EditorData {
  compat: CompatInfo | null;
  navSafeTop: number;
  dateWheelShow: boolean;
  todayPressed: boolean;
  editId: string;
  type: RecordType;
  accounts: Account[];
  selectedAccountId: string;
  amountText: string;
  keyboardOffset: number;
  canSave: boolean;
  date: string;
  note: string;
  images: string[];
  tags: string[];
  tagInput: string;
  historyTags: string[];
  tagSuggestions: string[];
  closing: boolean;
}

const EXIT_MOTION_MS = 360;

// 输入框显示值与 amountText 必须一致：非法字符与超限部分直接截断，不留隐形差异
function clampAmountText(raw: string): string {
  const cleaned = raw.replace(/[^\d.]/g, '').replace(/^0+(?=\d)/, '');
  let candidate = cleaned;
  while (candidate.length > 0 && sanitizeAmountInput(candidate) === null) {
    candidate = candidate.slice(0, -1);
  }
  return candidate;
}

Page({
  data: {
    compat: null,
    navSafeTop: 0,
    dateWheelShow: false,
    todayPressed: false,
    editId: '',
    type: 'expense' as RecordType,
    accounts: [] as Account[],
    selectedAccountId: '',
    amountText: '',
    keyboardOffset: 0,
    canSave: false,
    date: '',
    note: '',
    images: [] as string[],
    tags: [] as string[],
    tagInput: '',
    historyTags: [] as string[],
    tagSuggestions: [] as string[],
    closing: false,
  } as EditorData,

  onLoad(options: { id?: string; copyFrom?: string }): void {
    this.setData(getThemeBootstrap());
    const accounts = ensurePresetAccounts();
    const editId = options.id ?? '';
    let record: BillRecord | null = null;
    if (editId) {
      record = getRecord(editId);
      if (!record) {
        showErrorToast('记录不存在');
        wx.navigateBack();
        return;
      }
    } else if (options.copyFrom) {
      record = getRecord(options.copyFrom);
      if (!record) {
        showErrorToast('记录不存在');
        wx.navigateBack();
        return;
      }
    }
    const type: RecordType = record?.type ?? 'expense';
    const selectedAccountId = record?.accountId ?? accounts.find((a) => a.type === type)?._id ?? '';
    const amountText = record ? formatYuan(record.amountInCents) : '';
    const tags = normalizeTags(record?.tags);
    const historyTags = collectHistoryTags(readAllRecords(), 20);
    this.setData({
      editId,
      type,
      accounts: accounts.filter((a) => a.type === type),
      selectedAccountId,
      amountText,
      canSave: canSaveAmount(amountText, !!selectedAccountId),
      date: record?.date ?? todayISO8(),
      note: record?.note ?? '',
      images: record?.images ?? [],
      tags,
      tagInput: '',
      historyTags,
      tagSuggestions: historyTags.filter((t) => !tags.includes(t)).slice(0, 12),
    });
    const self = this as { _kbHandler?: (event: { height: number }) => void };
    self._kbHandler = (event: { height: number }) => this.onKeyboardHeightChange(event);
    wx.onKeyboardHeightChange(self._kbHandler);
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

  onAmountInput(event: { detail: { value: string } }): void {
    this.setData({ amountText: clampAmountText(event.detail.value) });
    this.syncCanSave();
  },

  onAmountBlur(): void {
    const cents = parseAmountToCents(this.data.amountText);
    const formatted = cents !== null && cents > 0 ? formatYuan(cents) : '';
    this.setData({ amountText: formatted });
    this.syncCanSave();
  },

  onKeyboardHeightChange(event: { height: number }): void {
    this.setData({ keyboardOffset: Math.max(0, event.height) });
  },

  onNoteInput(event: { detail: { value: string } }): void {
    this.setData({ note: event.detail.value.slice(0, 100) });
  },

  onTagInput(event: { detail: { value: string } }): void {
    const tagInput = event.detail.value.slice(0, MAX_TAG_LENGTH);
    this.setData({
      tagInput,
      tagSuggestions: this.data.historyTags
        .filter(
          (t) =>
            !this.data.tags.includes(t) && (tagInput.trim() === '' || t.includes(tagInput.trim()))
        )
        .slice(0, 12),
    });
  },

  addTagValue(raw: string): void {
    const tag = normalizeTags([raw])[0];
    if (!tag) {
      this.setData({ tagInput: '' });
      return;
    }
    if (this.data.tags.includes(tag)) {
      this.setData({ tagInput: '' });
      return;
    }
    if (this.data.tags.length >= MAX_TAGS) {
      showErrorToast(`最多添加 ${MAX_TAGS} 个标签`);
      return;
    }
    const tags = [...this.data.tags, tag];
    this.setData({
      tags,
      tagInput: '',
      tagSuggestions: this.data.historyTags.filter((t) => !tags.includes(t)).slice(0, 12),
    });
  },

  onAddTag(): void {
    this.addTagValue(this.data.tagInput);
  },

  onPickTag(event: { currentTarget: { dataset: { tag: string } } }): void {
    this.addTagValue(event.currentTarget.dataset.tag);
  },

  onRemoveTag(event: { currentTarget: { dataset: { tag: string } } }): void {
    const tags = this.data.tags.filter((t) => t !== event.currentTarget.dataset.tag);
    this.setData({
      tags,
      tagSuggestions: this.data.historyTags
        .filter(
          (t) =>
            !tags.includes(t) &&
            (this.data.tagInput.trim() === '' || t.includes(this.data.tagInput.trim()))
        )
        .slice(0, 12),
    });
  },

  onOpenDate(): void {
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

  collectPayload(): {
    accountId: string;
    type: RecordType;
    amountInCents: number;
    note: string;
    date: string;
    images: string[];
    tags: string[];
  } | null {
    const cents = parseAmountToCents(this.data.amountText);
    if (cents === null || cents <= 0) {
      showErrorToast('请输入有效金额');
      return null;
    }
    if (!this.data.selectedAccountId) {
      showErrorToast('请选择分类');
      return null;
    }
    return {
      accountId: this.data.selectedAccountId,
      type: this.data.type,
      amountInCents: cents,
      note: this.data.note.trim(),
      date: this.data.date,
      images: this.data.images,
      tags: this.data.tags,
    };
  },

  onSave(): void {
    if (this.data.closing) return;
    const payload = this.collectPayload();
    if (!payload) return;
    this.setData({ closing: true });
    try {
      if (this.data.editId) {
        updateRecord(this.data.editId, payload);
      } else {
        createRecord(payload);
      }
      showSuccessToast(this.data.editId ? '已更新' : '已记录');
      triggerHaptic();
      this.scheduleExit();
    } catch (error) {
      this.setData({ closing: false });
      showErrorToast(error instanceof Error ? error.message : '保存失败');
    }
  },

  onSaveAndAgain(): void {
    if (this.data.closing || this.data.editId) return;
    const payload = this.collectPayload();
    if (!payload) return;
    try {
      createRecord(payload);
      this.setData({
        amountText: '',
        note: '',
        images: [],
        tags: [],
        tagInput: '',
        tagSuggestions: this.data.historyTags.slice(0, 12),
        canSave: false,
        keyboardOffset: 0,
      });
      showSuccessToast('已记录，继续记下一笔');
      triggerHaptic();
    } catch (error) {
      showErrorToast(error instanceof Error ? error.message : '保存失败');
    }
  },

  onClose(): void {
    this.closeWithAnimation();
  },

  closeWithAnimation(): void {
    if (this.data.closing) return;
    this.setData({ closing: true });
    this.scheduleExit();
  },

  scheduleExit(): void {
    const self = this as { _exitTimer?: ReturnType<typeof setTimeout> };
    if (self._exitTimer !== undefined) return;
    self._exitTimer = setTimeout(() => {
      self._exitTimer = undefined;
      wx.navigateBack();
    }, motionDuration(EXIT_MOTION_MS));
  },

  onUnload(): void {
    const self = this as {
      _exitTimer?: ReturnType<typeof setTimeout>;
      _todayTimer?: ReturnType<typeof setTimeout>;
      _kbHandler?: (event: { height: number }) => void;
    };
    if (self._kbHandler) {
      wx.offKeyboardHeightChange(self._kbHandler);
      self._kbHandler = undefined;
    }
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
