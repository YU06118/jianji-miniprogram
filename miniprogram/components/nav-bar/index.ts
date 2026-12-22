import { exitAndBack } from '../../utils/page-transition';
import { motionDuration } from '../../utils/motion';

const PRESS_RELEASE_MS = 120;

interface NavBarInstance {
  _pressTimer?: ReturnType<typeof setTimeout>;
}

Component({
  options: { multipleSlots: true },

  properties: {
    title: { type: String, value: '' },
    showBack: { type: Boolean, value: true },
  },

  data: {
    pressed: false,
  },

  lifetimes: {
    detached(): void {
      this.clearPressTimer();
    },
  },

  methods: {
    onTouchStart(): void {
      this.clearPressTimer();
      this.setData({ pressed: true });
    },

    onTouchEnd(): void {
      this.scheduleRelease();
    },

    onTouchCancel(): void {
      this.scheduleRelease();
    },

    scheduleRelease(): void {
      const self = this as unknown as NavBarInstance;
      this.clearPressTimer();
      self._pressTimer = setTimeout(() => {
        self._pressTimer = undefined;
        this.setData({ pressed: false });
      }, motionDuration(PRESS_RELEASE_MS));
    },

    clearPressTimer(): void {
      const self = this as unknown as NavBarInstance;
      if (self._pressTimer !== undefined) {
        clearTimeout(self._pressTimer);
        self._pressTimer = undefined;
      }
    },

    onBack(): void {
      exitAndBack();
    },
  },
});
