import { supportsPrivacyApi } from './compat';
import { getSystemInfoSnapshot } from './wxPromise';

let authorized = false;

export function canUsePrivacyApi(): boolean {
  return supportsPrivacyApi(getSystemInfoSnapshot().sdkVersion);
}

export function ensurePrivacyForMedia(): Promise<boolean> {
  if (!canUsePrivacyApi()) {
    wx.showModal({
      title: '需要你的同意',
      content: '添加凭证需使用相册/摄像头。请先阅读并同意《隐私指引》后，升级微信至最新版本再试。',
      confirmText: '查看隐私指引',
      cancelText: '暂不',
      success: (res) => {
        if (res.confirm) wx.navigateTo({ url: '/pages/privacy/index' });
      },
    });
    return Promise.resolve(false);
  }
  if (authorized) return Promise.resolve(true);
  return new Promise<boolean>((resolve) => {
    wx.getPrivacySetting({
      success: (setting) => {
        if (!setting.needAuthorization) {
          authorized = true;
          resolve(true);
          return;
        }
        requestAuthorize(resolve);
      },
      fail: () => {
        requestAuthorize(resolve);
      },
    });
  });
}

export function ensurePrivacyForAlbum(): Promise<boolean> {
  if (!canUsePrivacyApi()) {
    wx.showModal({
      title: '需要你的同意',
      content: '保存报告图片需使用相册。请先阅读并同意《隐私指引》后，升级微信至最新版本再试。',
      confirmText: '查看隐私指引',
      cancelText: '暂不',
      success: (res) => {
        if (res.confirm) wx.navigateTo({ url: '/pages/privacy/index' });
      },
    });
    return Promise.resolve(false);
  }
  if (authorized) return Promise.resolve(true);
  return new Promise<boolean>((resolve) => {
    wx.getPrivacySetting({
      success: (setting) => {
        if (!setting.needAuthorization) {
          authorized = true;
          resolve(true);
          return;
        }
        requestAuthorize(resolve);
      },
      fail: () => {
        requestAuthorize(resolve);
      },
    });
  });
}

function requestAuthorize(resolve: (granted: boolean) => void): void {
  wx.requirePrivacyAuthorize({
    success: () => {
      authorized = true;
      resolve(true);
    },
    fail: () => resolve(false),
  });
}

export function resetPrivacyAuthorization(): void {
  authorized = false;
}
