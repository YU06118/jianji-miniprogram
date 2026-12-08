
import type { Account, CompatInfo, RecordType } from '../../types';
import {
  ensurePresetAccounts,
  listAccounts,
  createAccount,
  updateAccount,
  deleteAccount,
  reorderAccounts,
  MAX_ICON_IMAGE_LENGTH,
} from '../../services/category.service';
import { getThemeBootstrap } from '../../utils/nav';
import { playPageEnter } from '../../utils/page-transition';
import { showErrorToast, showSuccessToast } from '../../utils/logger';
import { ensurePrivacyForMedia } from '../../utils/privacy';
import { TOKEN_ACCENT } from '../../utils/tokens';

/** 只描述用到的 canvas 能力，避免把微信节点类型在页面里铺开 */
interface IconImageNode {
  width: number;
  height: number;
  onload: (() => void) | null;
  onerror: (() => void) | null;
  src: string;
}
interface IconCanvasNode {
  width: number;
  height: number;
  createImage: () => IconImageNode;
  getContext: (contextType: '2d') => {
    clearRect: (x: number, y: number, w: number, h: number) => void;
    drawImage: (
      image: IconImageNode,
      sx: number,
      sy: number,
      sw: number,
      sh: number,
      dx: number,
      dy: number,
      dw: number,
      dh: number,
    ) => void;
  };
}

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
  formIconImage: string;
  formColor: string;
  saving: boolean;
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
    formIconImage: '',
    formColor: TOKEN_ACCENT,
    saving: false,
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

  showAddDialog(): void {
    this.setData({
      showAdd: true,
      editId: '',
      formName: '',
      formIcon: '◉',
      formIconImage: '',
      formColor: TOKEN_ACCENT,
      saving: false,
    });
  },

  showEditDialog(event: { currentTarget: { dataset: { id: string } } }): void {
    const account = listAccounts().find((a) => a._id === event.currentTarget.dataset.id);
    if (!account) return;
    this.setData({
      showAdd: true,
      editId: account._id,
      formName: account.name,
      formIcon: account.icon,
      formIconImage: account.iconImage ?? '',
      formColor: account.color,
      saving: false,
    });
  },

  closeDialog(): void {
    this.setData({ showAdd: false, saving: false });
  },

  onNameInput(event: { detail: { value: string } }): void {
    this.setData({ formName: event.detail.value.slice(0, 12) });
  },

  onIconInput(event: { detail: { value: string } }): void {
    this.setData({ formIcon: event.detail.value.slice(0, 4) });
  },

  /** 从相册/相机选图，缩成 128px 的 dataURL 存进分类（跟着备份一起走） */
  async onPickIconImage(): Promise<void> {
    const granted = await ensurePrivacyForMedia();
    if (!granted) return;
    wx.chooseMedia({
      count: 1,
      mediaType: ['image'],
      sizeType: ['compressed'],
      sourceType: ['album', 'camera'],
      success: (res) => {
        const file = res.tempFiles && res.tempFiles[0];
        if (file && file.tempFilePath) this.compressIcon(file.tempFilePath);
      },
      fail: () => {
        // 用户取消不提示
      },
    });
  },

  onClearIconImage(): void {
    this.setData({ formIconImage: '' });
  },

  compressIcon(path: string): void {
    wx.showLoading({ title: '处理中', mask: true });
    const fail = (): void => {
      wx.hideLoading();
      showErrorToast('这张图读不了，换一张试试');
    };
    wx.createSelectorQuery()
      .in(this)
      .select('#iconCanvas')
      .fields({ node: true, size: true })
      .exec((res) => {
        const first = res && (res[0] as { node?: IconCanvasNode } | undefined);
        const canvas = first && first.node;
        if (!canvas) {
          fail();
          return;
        }
        const size = 128;
        canvas.width = size;
        canvas.height = size;
        const img = canvas.createImage();
        img.onload = (): void => {
          try {
            const ctx = canvas.getContext('2d');
            ctx.clearRect(0, 0, size, size);
            // 居中裁成正方形再缩放，避免图片被拉变形
            const edge = Math.min(img.width, img.height);
            ctx.drawImage(
              img,
              (img.width - edge) / 2,
              (img.height - edge) / 2,
              edge,
              edge,
              0,
              0,
              size,
              size,
            );
          } catch {
            fail();
            return;
          }
          wx.canvasToTempFilePath({
            canvas,
            x: 0,
            y: 0,
            width: size,
            height: size,
            destWidth: size,
            destHeight: size,
            fileType: 'png',
            success: (r) => {
              wx.getFileSystemManager().readFile({
                filePath: r.tempFilePath,
                encoding: 'base64',
                success: (f) => {
                  const data = typeof f.data === 'string' ? f.data : '';
                  if (!data) {
                    fail();
                    return;
                  }
                  const dataUrl = `data:image/png;base64,${data}`;
                  if (dataUrl.length > MAX_ICON_IMAGE_LENGTH) {
                    wx.hideLoading();
                    showErrorToast('这张图太复杂，换一张试试');
                    return;
                  }
                  wx.hideLoading();
                  this.setData({ formIconImage: dataUrl });
                },
                fail,
              });
            },
            fail,
          });
        };
        img.onerror = fail;
        img.src = path;
      });
  },

  onSave(): void {
    if (this.data.saving) return;
    const name = this.data.formName.trim();
    if (!name) {
      showErrorToast('请输入分类名称');
      return;
    }
    this.setData({ saving: true });
    try {
      if (this.data.editId) {
        updateAccount(this.data.editId, {
          name,
          icon: this.data.formIcon,
          iconImage: this.data.formIconImage,
          color: this.data.formColor,
        });
        showSuccessToast('已更新');
      } else {
        createAccount({
          name,
          type: this.data.type,
          icon: this.data.formIcon,
          iconImage: this.data.formIconImage,
          color: this.data.formColor,
        });
        showSuccessToast('已添加');
      }
    } catch (error) {
      this.setData({ saving: false });
      showErrorToast(error instanceof Error ? error.message : '保存失败');
      return;
    }
    this.setData({ showAdd: false });
    this.reload();
  },

  onDelete(event: { currentTarget: { dataset: { id: string } } }): void {
    const ok = deleteAccount(event.currentTarget.dataset.id);
    if (!ok) {
      showErrorToast('预设分类不可删除');
      return;
    }
    showSuccessToast('已删除');
    this.reload();
  },

  onMoveUp(event: { currentTarget: { dataset: { index: number } } }): void {
    const index = event.currentTarget.dataset.index;
    if (index <= 0) return;
    const ids = this.data.accounts.map((a) => a._id);
    [ids[index - 1], ids[index]] = [ids[index], ids[index - 1]];
    reorderAccounts(ids);
    this.reload();
  },
});
