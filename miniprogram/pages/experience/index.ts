import type { CompatInfo } from '../../types';
import { getThemeBootstrap } from '../../utils/nav';
import { getReduceMotion, setReduceMotion } from '../../utils/motion';
import { playPageEnter } from '../../utils/page-transition';
import {
  getHapticStrength,
  hapticStrengthLabel,
  HAPTIC_OPTIONS,
  normalizeHapticStrength,
  setHapticStrength,
  triggerHaptic,
} from '../../utils/haptics';
import type { HapticStrength } from '../../utils/haptics';

interface ExperienceData {
  compat: CompatInfo | null;
  navSafeTop: number;
  pageEnterSeq: 0 | 1 | 2;
  reduceMotion: boolean;
  hapticStrength: HapticStrength;
  hapticCurrentLabel: string;
  hapticOptions: typeof HAPTIC_OPTIONS;
}

Page({
  data: {
    compat: null,
    navSafeTop: 0,
    pageEnterSeq: 0,
    reduceMotion: false,
    hapticStrength: 'light',
    hapticCurrentLabel: '轻',
    hapticOptions: HAPTIC_OPTIONS,
  } as ExperienceData,

  onLoad(): void {
    this.setData({ ...getThemeBootstrap(), ...this.readPreferences() });
    playPageEnter(this);
  },

  onShow(): void {
    this.setData(this.readPreferences());
  },

  readPreferences(): Pick<
    ExperienceData,
    'reduceMotion' | 'hapticStrength' | 'hapticCurrentLabel'
  > {
    const strength = getHapticStrength();
    return {
      reduceMotion: getReduceMotion(),
      hapticStrength: strength,
      hapticCurrentLabel: strength === 'off' ? '关闭' : hapticStrengthLabel(strength),
    };
  },

  onToggleReduceMotion(): void {
    const next = !this.data.reduceMotion;
    setReduceMotion(next);
    this.setData({ ...getThemeBootstrap(), reduceMotion: next });
  },

  onSelectHaptic(event: { currentTarget: { dataset: { strength: string } } }): void {
    const strength = normalizeHapticStrength(event.currentTarget.dataset.strength);
    setHapticStrength(strength);
    this.setData({
      hapticStrength: strength,
      hapticCurrentLabel: strength === 'off' ? '关闭' : hapticStrengthLabel(strength),
    });
    if (strength !== 'off') triggerHaptic(strength);
  },
});
