
let toastVisible = false;

export function showErrorToast(message: string): void {
  if (toastVisible) return;
  toastVisible = true;
  try {
    wx.showToast({
      title: message.slice(0, 14),
      icon: 'none',
      duration: 2000,
      complete: () => {
        toastVisible = false;
      },
    });
  } catch (error) {
    toastVisible = false;
    console.error('[JJ] toast failed', error);
  }
}

export function showSuccessToast(message: string): void {
  try {
    wx.showToast({ title: message.slice(0, 14), icon: 'success', duration: 1500 });
  } catch (error) {
    console.error('[JJ] toast failed', error);
  }
}

export function reportError(scope: string, error: unknown, userMessage?: string): void {
  const detail = error instanceof Error ? error.message : String(error);
  console.error(`[JJ][${scope}]`, detail);
  showErrorToast(userMessage ?? '操作失败，请重试');
}
