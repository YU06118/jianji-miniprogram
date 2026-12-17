import { getSetting, setSetting } from './storage';

export const MOTION_SETTING_KEY = 'reduceMotion';

export function getReduceMotion(): boolean {
  return getSetting<boolean>(MOTION_SETTING_KEY, false) === true;
}

export function setReduceMotion(enabled: boolean): void {
  setSetting(MOTION_SETTING_KEY, enabled === true);
}

export function withMotionClass(rootClass: string, reduce: boolean): string {
  const base = rootClass.replace(/\s*motion-reduce/g, '').trim();
  return reduce ? `${base} motion-reduce` : base;
}

export function motionDuration(ms: number, reduce: boolean = getReduceMotion()): number {
  return reduce ? 0 : Math.max(0, ms);
}
