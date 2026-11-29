
export function promisify<T>(
  api: (options: {
    success: (res: T) => void;
    fail: (err: { errMsg?: string }) => void;
  }) => void,
): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    api({
      success: (res: T) => resolve(res),
      fail: (err: { errMsg?: string }) => reject(new Error(err.errMsg ?? 'wx api failed')),
    });
  });
}

export function getStorage<T>(key: string): Promise<T | null> {
  return new Promise<T | null>((resolve) => {
    wx.getStorage({
      key,
      success: (res) => resolve(res.data as T),
      fail: () => resolve(null), 
    });
  });
}

export function setStorage<T>(key: string, value: T): Promise<void> {
  return promisify<void>((options) =>
    wx.setStorage({
      key,
      data: value,
      success: () => options.success(undefined as void),
      fail: options.fail,
    }),
  );
}

export interface SystemInfoSnapshot {
  platform: string;
  sdkVersion: string;
  statusBarHeight: number;
}

export function getSystemInfoSnapshot(): SystemInfoSnapshot {
  const base = wx.getAppBaseInfo ? wx.getAppBaseInfo() : undefined;
  const device = wx.getDeviceInfo ? wx.getDeviceInfo() : undefined;
  const window = wx.getWindowInfo ? wx.getWindowInfo() : undefined;
  if (base && device && window) {
    return {
      platform: device.platform,
      sdkVersion: base.SDKVersion,
      statusBarHeight: window.statusBarHeight ?? 0,
    };
  }
  const legacy = wx.getSystemInfoSync ? wx.getSystemInfoSync() : undefined;
  return {
    platform: legacy?.platform ?? 'unknown',
    sdkVersion: legacy?.SDKVersion ?? '0.0.0',
    statusBarHeight: legacy?.statusBarHeight ?? 0,
  };
}
