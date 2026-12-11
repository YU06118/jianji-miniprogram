import {
  WHEEL_ITEM_H,
  WHEEL_PAD_COUNT,
  WHEEL_VISIBLE_COUNT,
  clampWheelIndex,
  wheelContentHeight,
  wheelIndexForTop,
  wheelMaxTop,
  wheelTopForIndex,
  wheelViewportHeight,
} from '../wheel-geometry';

const range = (n: number): number[] => Array.from({ length: n }, (_, i) => i);

describe('date-wheel 几何：可视区与内容高度', () => {
  it('可视区恰好 5 行、每行 36px，与 index.wxss 的 calc((--sp-7 + --sp-1) * 5) 一致', () => {
    expect(WHEEL_ITEM_H).toBe(36);
    expect(WHEEL_VISIBLE_COUNT).toBe(5);
    expect(wheelViewportHeight()).toBe(180);
  });

  it('上下各有 2 个 pad，内容总高为 (n + 4) * 36', () => {
    expect(WHEEL_PAD_COUNT).toBe(2);
    expect(wheelContentHeight(12)).toBe((12 + 4) * 36);
    expect(wheelContentHeight(31)).toBe((31 + 4) * 36);
  });

  it('最大滚动量等于「把最后一项居中」所需的量', () => {
    expect(wheelMaxTop(12)).toBe(396);
    expect(wheelMaxTop(31)).toBe(1080);
    expect(wheelMaxTop(12)).toBe(wheelContentHeight(12) - wheelViewportHeight());
  });

  it('列表为空时最大滚动量为 0，不会出现负值', () => {
    expect(wheelMaxTop(0)).toBe(0);
    expect(wheelTopForIndex(0, 0)).toBe(0);
  });
});

describe('date-wheel 几何：居中行语义（P0-1 回归）', () => {
  it('任意一行都能落到可视区正中，且滚动量不超过物理上限', () => {
    [12, 28, 29, 30, 31].forEach((count) => {
      range(count).forEach((i) => {
        const top = wheelTopForIndex(i, count);
        const itemCenter = (i + WHEEL_PAD_COUNT) * WHEEL_ITEM_H + WHEEL_ITEM_H / 2;
        expect(top + wheelViewportHeight() / 2).toBe(itemCenter);
        expect(top).toBeLessThanOrEqual(wheelMaxTop(count));
        expect(top).toBeGreaterThanOrEqual(0);
      });
    });
  });

  it('12 月（index 11）不再被 clamp：scrollTop 恰为 396，回解仍是 12 月', () => {
    const count = 12;
    const top = wheelTopForIndex(11, count);
    expect(top).toBe(396);
    expect(top).toBeLessThanOrEqual(wheelMaxTop(count));
    expect(wheelIndexForTop(top, count)).toBe(11);
  });

  it('30 / 31 号能选中：index 29、30 都在上限内', () => {
    const count = 31;
    expect(wheelTopForIndex(29, count)).toBe(1044);
    expect(wheelTopForIndex(30, count)).toBe(1080);
    expect(wheelMaxTop(count)).toBe(1080);
    expect(wheelIndexForTop(wheelTopForIndex(30, count), count)).toBe(30);
  });

  it('首行（index 0）scrollTop 为 0，不会被错误的 pad 偏移推到第 3 行', () => {
    expect(wheelTopForIndex(0, 12)).toBe(0);
    expect(wheelIndexForTop(0, 12)).toBe(0);
  });

  it('历史缺陷的旧公式 (index + 2) * 36 与 round(top / 36) - 2 已不再被采用', () => {
    const legacyForward = (11 + WHEEL_PAD_COUNT) * WHEEL_ITEM_H;
    expect(legacyForward).toBe(468);
    expect(legacyForward).toBeGreaterThan(wheelMaxTop(12));
    const clamped = Math.min(legacyForward, wheelMaxTop(12));
    const legacyReverse = Math.round(clamped / WHEEL_ITEM_H) - WHEEL_PAD_COUNT;
    expect(legacyReverse).toBe(9);
    expect(legacyReverse).not.toBe(11);
    expect(wheelIndexForTop(clamped, 12)).toBe(11);
  });
});

describe('date-wheel 几何：top 与 index 互解', () => {
  it('对每列每行往返一致', () => {
    const count = 31;
    range(count).forEach((i) => {
      expect(wheelIndexForTop(wheelTopForIndex(i, count), count)).toBe(i);
    });
  });

  it('越界与非法输入都被夹到合法区间', () => {
    expect(clampWheelIndex(-5, 12)).toBe(0);
    expect(clampWheelIndex(99, 12)).toBe(11);
    expect(clampWheelIndex(Number.NaN, 12)).toBe(0);
    expect(wheelIndexForTop(-1000, 12)).toBe(0);
    expect(wheelIndexForTop(1e9, 12)).toBe(11);
    expect(wheelIndexForTop(Number.POSITIVE_INFINITY, 12)).toBe(0);
  });

  it('落在两行之间时四舍五入到最近一行', () => {
    expect(wheelIndexForTop(18, 12)).toBe(1);
    expect(wheelIndexForTop(17, 12)).toBe(0);
    expect(wheelIndexForTop(53, 12)).toBe(1);
    expect(wheelIndexForTop(54, 12)).toBe(2);
  });
});
