import type { Account, CompatInfo, RecordType } from '../../types';
import {
  ensurePresetAccounts,
  listAccounts,
  createAccount,
  updateAccount,
  deleteAccount,
  reorderAccounts,
} from '../../services/category.service';
import { getThemeBootstrap } from '../../utils/nav';
import { playPageEnter } from '../../utils/page-transition';
import { showErrorToast, showSuccessToast } from '../../utils/logger';
import { TOKEN_ACCENT } from '../../utils/tokens';

interface CategoryManageData {
  compat: CompatInfo | null;
  navSafeTop: number;
  pageEnterSeq: 0 | 1 | 2;
  type: RecordType;
  accounts: Account[];
  showAdd: boolean;
  editId: string;
  formName: string;
  formIcon: string;
  formParentId: string;
  parentOptions: Array<{ _id: string; name: string }>;
  parentIndex: number;
  parentName: string;
}

Page({
  data: {
    compat: null,
    navSafeTop: 0,
    pageEnterSeq: 0,
    type: 'expense' as RecordType,
    accounts: [],
    showAdd: false,
    editId: '',
    formName: '',
    formIcon: '◉',
    formParentId: '',
    parentOptions: [{ _id: '', name: '无（一级分类）' }],
    parentIndex: 0,
    parentName: '无（一级分类）',
  } as CategoryManageData,

  onLoad(): void {
    ensurePresetAccounts();
    this.setData(getThemeBootstrap());
    this.reload();
    playPageEnter(this);
  },

  reload(): void {
    this.setData({ accounts: listAccounts(this.data.type) });
  },

  onTypeChange(event: { currentTarget: { dataset: { type: RecordType } } }): void {
    this.setData({ type: event.currentTarget.dataset.type }, () => this.reload());
  },

  buildParentOptions(
    excludeId: string,
    hasChildren: boolean
  ): Array<{ _id: string; name: string }> {
    const options = [{ _id: '', name: '无（一级分类）' }];
    if (hasChildren) return options;
    listAccounts(this.data.type)
      .filter((a) => !a.parentId && a._id !== excludeId)
      .forEach((a) => options.push({ _id: a._id, name: a.name }));
    return options;
  },

  showAddDialog(): void {
    const parentOptions = this.buildParentOptions('', false);
    this.setData({
      showAdd: true,
      editId: '',
      formName: '',
      formIcon: '◉',
      formParentId: '',
      parentOptions,
      parentIndex: 0,
      parentName: parentOptions[0].name,
    });
  },

  showEditDialog(event: { currentTarget: { dataset: { id: string } } }): void {
    const account = listAccounts().find((a) => a._id === event.currentTarget.dataset.id);
    if (!account) return;
    const hasChildren = this.data.accounts.some((a) => a.parentId === account._id);
    const parentOptions = this.buildParentOptions(account._id, hasChildren);
    const currentParentId = account.parentId ?? '';
    const parentIndex = Math.max(
      0,
      parentOptions.findIndex((p) => p._id === currentParentId)
    );
    this.setData({
      showAdd: true,
      editId: account._id,
      formName: account.name,
      formIcon: account.icon,
      formParentId: parentOptions[parentIndex]._id,
      parentOptions,
      parentIndex,
      parentName: parentOptions[parentIndex].name,
    });
  },

  closeDialog(): void {
    this.setData({ showAdd: false });
  },

  onNameInput(event: { detail: { value: string } }): void {
    this.setData({ formName: event.detail.value.slice(0, 12) });
  },

  onIconInput(event: { detail: { value: string } }): void {
    this.setData({ formIcon: event.detail.value.slice(0, 4) });
  },

  onParentChange(event: { detail: { value: string } }): void {
    const index = Number(event.detail.value);
    const option = this.data.parentOptions[index] ?? this.data.parentOptions[0];
    this.setData({ parentIndex: index, formParentId: option._id, parentName: option.name });
  },

  onSave(): void {
    const name = this.data.formName.trim();
    if (!name) {
      showErrorToast('请输入分类名称');
      return;
    }
    try {
      if (this.data.editId) {
        updateAccount(this.data.editId, {
          name,
          icon: this.data.formIcon,
          parentId: this.data.formParentId || null,
        });
        showSuccessToast('已更新');
      } else {
        createAccount({
          name,
          type: this.data.type,
          icon: this.data.formIcon,
          color: TOKEN_ACCENT,
          parentId: this.data.formParentId || null,
        });
        showSuccessToast('已添加');
      }
    } catch (error) {
      showErrorToast(error instanceof Error ? error.message : '保存失败');
      return;
    }
    this.setData({ showAdd: false });
    this.reload();
  },

  async onDelete(event: { currentTarget: { dataset: { id: string } } }): Promise<void> {
    const id = event.currentTarget.dataset.id;
    const account = this.data.accounts.find((a) => a._id === id);
    if (!account) return;
    if (account.builtIn) {
      showErrorToast('预设分类不可删除');
      return;
    }
    if (this.data.accounts.some((a) => a.parentId === id)) {
      showErrorToast('请先删除或调整该分类下的子分类');
      return;
    }
    const confirmed = await new Promise<boolean>((resolve) => {
      wx.showModal({
        title: `删除分类「${account.name}」`,
        content: '删除后该分类下的历史账单将显示为未分类，且不可恢复。',
        confirmText: '删除',
        cancelText: '取消',
        success: (res) => resolve(res.confirm),
        fail: () => resolve(false),
      });
    });
    if (!confirmed) return;
    if (!deleteAccount(id)) {
      showErrorToast('删除失败');
      return;
    }
    showSuccessToast('已删除');
    this.reload();
  },

  onMoveUp(event: { currentTarget: { dataset: { index: number } } }): void {
    const index = event.currentTarget.dataset.index;
    if (index <= 0) return;
    // 交当前类型的完整 id 序列，服务层需在该类型内重排且不与其它类型撞 sortOrder
    const ids = listAccounts(this.data.type).map((a) => a._id);
    if (index >= ids.length) return;
    [ids[index - 1], ids[index]] = [ids[index], ids[index - 1]];
    reorderAccounts(ids);
    this.reload();
  },
});
