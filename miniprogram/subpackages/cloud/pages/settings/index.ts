import type { CompatInfo } from '../../../../types';
import {
  isSyncEnabled,
  setSyncEnabled,
  getSyncStatus,
  initCloudIfNeeded,
  syncOnce,
} from '../../../../services/cloud-sync.service';
import { getThemeBootstrap } from '../../../../utils/nav';
import { playPageEnter } from '../../../../utils/page-transition';
import { showSuccessToast, showErrorToast } from '../../../../utils/logger';

interface SyncStatusView {
  compat: CompatInfo | null;
  navSafeTop: number;
  pageEnterSeq: 0 | 1 | 2;
  enabled: boolean;
  lastSyncText: string;
  lastError: string;
  lastWarn: string;
  syncing: boolean;
}

Page({
  data: {
    compat: null,
    navSafeTop: 0,
    pageEnterSeq: 0,
    enabled: false,
    lastSyncText: '从未同步',
    lastError: '',
    lastWarn: '',
    syncing: false,
  } as SyncStatusView,

  onLoad(): void {
    this.setData(getThemeBootstrap());
    this.refresh();
    playPageEnter(this);
  },

  refresh(): void {
    const status = getSyncStatus();
    this.setData({
      enabled: status.enabled,
      lastSyncText: status.lastSyncAt
        ? new Date(status.lastSyncAt).toLocaleString('zh-CN')
        : '从未同步',
      lastError: status.lastError,
      lastWarn: status.lastWarn,
    });
  },

  onToggle(): void {
    const next = !this.data.enabled;
    if (next) {
      wx.showModal({
        title: '开启云同步',
        content:
          '开启后数据将同步到你本人名下的云开发空间，遵循「仅创建者可读写」。本地数据始终是唯一真源，关闭同步不影响记账。',
        success: (res) => {
          if (!res.confirm) return;
          setSyncEnabled(true);
          const ready = initCloudIfNeeded();
          this.refresh();
          if (!ready) {
            showErrorToast('云开发初始化失败，请先部署 sync 云函数');
            return;
          }
          showSuccessToast('云同步已开启，请先在云开发控制台初始化集合');
        },
      });
      return;
    }
    setSyncEnabled(false);
    this.refresh();
    showSuccessToast('云同步已关闭');
  },

  async onSyncNow(): Promise<void> {
    if (!isSyncEnabled()) {
      showErrorToast('请先开启云同步');
      return;
    }
    if (this.data.syncing) return;
    this.setData({ syncing: true });
    try {
      const outcome = await syncOnce();
      if (!outcome.ok) showErrorToast('同步失败，原因见下方');
      else if (outcome.partial) showErrorToast(outcome.message);
      else showSuccessToast('同步完成');
    } catch {
      showErrorToast('同步失败，请稍后重试');
    } finally {
      this.setData({ syncing: false });
      this.refresh();
    }
  },

  goToPrivacy(): void {
    wx.navigateTo({ url: '/pages/privacy/index' });
  },
});
