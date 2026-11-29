
import type { CompatInfo } from '../types';
import { getSystemInfoSnapshot } from './wxPromise';

export function compareVersion(v1: string, v2: string): number {
  const a = v1.split('.');
  const b = v2.split('.');
  const len = Math.max(a.length, b.length);
  for (let i = 0; i < len; i += 1) {
    const n1 = Number(a[i] ?? 0);
    const n2 = Number(b[i] ?? 0);
    if (n1 > n2) return 1;
    if (n1 < n2) return -1;
  }
  return 0;
}

export function supportsPrivacyApi(sdkVersion: string): boolean {
  return compareVersion(sdkVersion, '2.32.3') >= 0;
}

export function supportsBackdropFilter(platform: string): boolean {
  const p = platform.toLowerCase();
  if (p === 'ios' || p === 'devtools') return true;
  return false;
}

export function detectCompat(): CompatInfo {
  const info = getSystemInfoSnapshot();
  const glassSupported = supportsBackdropFilter(info.platform);
  return {
    platform: info.platform,
    sdkVersion: info.sdkVersion,
    glassSupported,
    rootClass: glassSupported ? 'theme-root' : 'theme-root glass--fallback',
  };
}
