import { motionDuration } from '../../utils/motion';

const PRESS_RELEASE_MS = 120;

interface GlassButtonInstance {
  _pressTimer?: ReturnType<typeof setTimeout>;
}

Component({
  properties: {
    variant: { type: String, value: 'primary' },
    disabled: { type: Boolean, value: false },
    block: { type: Boolean, value: false },
    loading: { type: Boolean, value: false },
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
      if (this.properties.disabled || this.properties.loading) return;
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
      const self = this as unknown as GlassButtonInstance;
      this.clearPressTimer();
      self._pressTimer = setTimeout(() => {
        self._pressTimer = undefined;
        this.setData({ pressed: false });
      }, motionDuration(PRESS_RELEASE_MS));
    },

    clearPressTimer(): void {
      const self = this as unknown as GlassButtonInstance;
      if (self._pressTimer !== undefined) {
        clearTimeout(self._pressTimer);
        self._pressTimer = undefined;
      }
    },

    onTap(): void {
      if (this.properties.disabled || this.properties.loading) return;
      this.triggerEvent('tapbutton');
    },
  },
});

export {};
