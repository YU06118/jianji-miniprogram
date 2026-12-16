import type { Account, CompatInfo, RecordType } from '../../types';
import { ensurePresetAccounts, listAccounts } from '../../services/category.service';
import {
  upsertBudget,
  getBudget,
  removeBudget,
  copyBudgetsFromPreviousMonth,
} from '../../services/budget.service';
import { isValidMonth, monthOf } from '../../utils/date';
import { getThemeBootstrap } from '../../utils/nav';
import { playPageEnter } from '../../utils/page-transition';
import { formatYuan, parseAmountToCents } from '../../utils/money';
import { EMPTY_KEYPAD, keypadFromString, pressKey } from '../../utils/keypad';
import { showSuccessToast, showErrorToast } from '../../utils/logger';

interface BudgetItemView {
  key: string;
  accountId: string | null;
  name: string;
  type: RecordType | 'total';
  amountText: string;
}

Page({
  data: {
    compat: null as CompatInfo | null,
    navSafeTop: 0,
    pageEnterSeq: 0,
    month: '',
    items: [] as BudgetItemView[],
    selectedIndex: -1,
    selectedName: '',
    keypad: EMPTY_KEYPAD,
    amountText: '0',
  },

  onLoad(options: { month?: string }): void {
    this.setData(getThemeBootstrap());
    ensurePresetAccounts();
    const month = options.month && isValidMonth(options.month) ? options.month : monthOf();
    this.setData({ month, items: this.buildItems(month) });
    this.selectItem(0);
    playPageEnter(this);
  },

  buildItems(month: string): BudgetItemView[] {
    const accounts = listAccounts('expense').filter((a) => !a.parentId);
    return [
      {
        key: 'total',
        accountId: null,
        name: '本月总预算',
        type: 'total',
        amountText: this.budgetText(month, null),
      },
      ...accounts.map((a: Account) => ({
        key: a._id,
        accountId: a._id,
        name: a.name,
        type: a.type,
        amountText: this.budgetText(month, a._id),
      })),
    ];
  },

  budgetText(month: string, accountId: string | null): string {
    const budget = getBudget(month, accountId);
    return budget ? formatYuan(budget.amountInCents) : '未设置';
  },

  onCopyPrevious(): void {
    try {
      const result = copyBudgetsFromPreviousMonth(this.data.month);
      const selectedKey = this.data.items[this.data.selectedIndex]?.key;
      const items = this.buildItems(this.data.month);
      const nextIndex = Math.max(
        0,
        items.findIndex((item) => item.key === selectedKey)
      );
      this.setData({ items });
      this.selectItem(nextIndex);
      if (result.copied > 0) {
        const tail = result.skipped > 0 ? `，跳过 ${result.skipped} 项` : '';
        showSuccessToast(`已沿用 ${result.copied} 项预算${tail}`);
      } else if (result.skipped > 0) {
        showSuccessToast('上月预算本月已存在');
      } else {
        showSuccessToast('上月没有可沿用的预算');
      }
    } catch (error) {
      showErrorToast(error instanceof Error ? error.message : '操作失败');
    }
  },

  selectItem(index: number): void {
    const item = this.data.items[index];
    if (!item) return;
    // 预置值保持 pristine：用户首次按键时由 pressKey 从空态重新输入
    const keypad = item.amountText === '未设置' ? EMPTY_KEYPAD : keypadFromString(item.amountText);
    this.setData({
      selectedIndex: index,
      selectedName: item.name,
      keypad,
      amountText: keypad.display,
    });
  },

  onSelect(event: { currentTarget: { dataset: { index: number } } }): void {
    this.selectItem(event.currentTarget.dataset.index);
  },

  onKey(event: { detail: { key: string } }): void {
    const keypad = pressKey(this.data.keypad, event.detail.key);
    this.setData({ keypad, amountText: keypad.display });
  },

  onSave(): void {
    const cents = parseAmountToCents(this.data.amountText);
    if (cents === null) {
      showErrorToast('金额非法');
      return;
    }
    const item = this.data.items[this.data.selectedIndex];
    if (!item) return;
    try {
      upsertBudget(this.data.month, item.accountId, cents);
      const items = [...this.data.items];
      items[this.data.selectedIndex] = { ...item, amountText: formatYuan(cents) };
      this.setData({ items });
      showSuccessToast('预算已保存');
    } catch (error) {
      showErrorToast(error instanceof Error ? error.message : '保存失败');
    }
  },

  onClear(): void {
    const item = this.data.items[this.data.selectedIndex];
    if (!item) return;
    try {
      removeBudget(this.data.month, item.accountId);
      const items = [...this.data.items];
      items[this.data.selectedIndex] = { ...item, amountText: '未设置' };
      this.setData({ items, keypad: EMPTY_KEYPAD, amountText: '0' });
      showSuccessToast('已清除预算');
    } catch (error) {
      showErrorToast(error instanceof Error ? error.message : '操作失败');
    }
  },
});
