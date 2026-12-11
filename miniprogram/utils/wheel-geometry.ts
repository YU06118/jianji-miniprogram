export const WHEEL_ITEM_H = 36;

export const WHEEL_VISIBLE_COUNT = 5;

export const WHEEL_PAD_COUNT = 2;

export function wheelViewportHeight(): number {
  return WHEEL_ITEM_H * WHEEL_VISIBLE_COUNT;
}

export function wheelContentHeight(itemCount: number): number {
  const safe = Math.max(0, Math.floor(itemCount));
  return (safe + WHEEL_PAD_COUNT * 2) * WHEEL_ITEM_H;
}

export function wheelMaxTop(itemCount: number): number {
  return Math.max(0, wheelContentHeight(itemCount) - wheelViewportHeight());
}

export function clampWheelIndex(index: number, itemCount: number): number {
  const last = Math.max(0, Math.floor(itemCount) - 1);
  if (!Number.isFinite(index)) return 0;
  return Math.min(Math.max(0, Math.round(index)), last);
}

export function wheelTopForIndex(index: number, itemCount: number): number {
  return clampWheelIndex(index, itemCount) * WHEEL_ITEM_H;
}

export function wheelIndexForTop(top: number, itemCount: number): number {
  if (!Number.isFinite(top)) return 0;
  return clampWheelIndex(Math.round(top / WHEEL_ITEM_H), itemCount);
}
