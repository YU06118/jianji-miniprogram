import { motionDuration } from '../../utils/motion';

const PRESS_RELEASE_MS = 120;

interface GlassCellInstance {
  _pressTimer?: ReturnType<typeof setTimeout>;
}

Component({
  properties: {
    title: { type: String, value: '' },
    desc: { type: String, value: '' },
    icon: { type: String, value: '' },
    arrow: { type: Boolean, value: true },
    value: { type: String, value: '' },
    danger: { type: Boolean, value: false },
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
      const self = this as unknown as GlassCellInstance;
      this.clearPressTimer();
      self._pressTimer = setTimeout(() => {
        self._pressTimer = undefined;
        this.setData({ pressed: false });
      }, motionDuration(PRESS_RELEASE_MS));
    },

    clearPressTimer(): void {
      const self = this as unknown as GlassCellInstance;
      if (self._pressTimer !== undefined) {
        clearTimeout(self._pressTimer);
        self._pressTimer = undefined;
      }
    },

    onTap(): void {
      this.triggerEvent('tapcell');
    },
  },
});

export {};
