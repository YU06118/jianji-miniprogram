import { setStorageAdapter } from '../storage';
import type { StorageAdapter } from '../storage';
import { getReduceMotion, motionDuration, setReduceMotion, withMotionClass } from '../motion';

function memoryAdapter(): StorageAdapter {
  const data = new Map<string, string>();
  return {
    getItem: (k) => data.get(k) ?? null,
    setItem: (k, v) => data.set(k, v),
    removeItem: (k) => data.delete(k),
  };
}

describe('utils/motion', () => {
  beforeEach(() => {
    setStorageAdapter(memoryAdapter());
  });

  it('默认关闭减少动效，可切换并持久化', () => {
    expect(getReduceMotion()).toBe(false);
    setReduceMotion(true);
    expect(getReduceMotion()).toBe(true);
    setReduceMotion(false);
    expect(getReduceMotion()).toBe(false);
  });

  it('withMotionClass 拼接与去重', () => {
    expect(withMotionClass('theme-root', true)).toBe('theme-root motion-reduce');
    expect(withMotionClass('theme-root glass--fallback', true)).toBe(
      'theme-root glass--fallback motion-reduce'
    );
    expect(withMotionClass('theme-root motion-reduce', false)).toBe('theme-root');
    expect(withMotionClass('theme-root motion-reduce', true)).toBe('theme-root motion-reduce');
  });

  it('motionDuration 在减少动效时返回 0', () => {
    expect(motionDuration(320, false)).toBe(320);
    expect(motionDuration(320, true)).toBe(0);
    expect(motionDuration(-10, false)).toBe(0);
    setReduceMotion(true);
    expect(motionDuration(320)).toBe(0);
  });
});
