import { motionDuration } from '../../utils/motion';

const PRESS_RELEASE_MS = 120;

interface AmountPadInstance {
  _pressTimer?: ReturnType<typeof setTimeout>;
}

Component({
  properties: {
    show: { type: Boolean, value: true },
  },
  data: {
    keys: ['1', '2', '3', '4', '5', '6', '7', '8', '9', '.', '0', 'backspace'] as string[],
    pressedKey: '',
  },
  lifetimes: {
    detached(): void {
      this.clearPressTimer();
    },
  },
  methods: {
    onKeyTouchStart(event: { currentTarget: { dataset: { key: string } } }): void {
      const self = this as unknown as AmountPadInstance;
      this.clearPressTimer();
      self._pressTimer = undefined;
      this.setData({ pressedKey: event.currentTarget.dataset.key });
    },

    onKeyTouchEnd(): void {
      this.scheduleRelease();
    },

    onKeyTouchCancel(): void {
      this.scheduleRelease();
    },

    scheduleRelease(): void {
      const self = this as unknown as AmountPadInstance;
      this.clearPressTimer();
      self._pressTimer = setTimeout(() => {
        self._pressTimer = undefined;
        this.setData({ pressedKey: '' });
      }, motionDuration(PRESS_RELEASE_MS));
    },

    clearPressTimer(): void {
      const self = this as unknown as AmountPadInstance;
      if (self._pressTimer !== undefined) {
        clearTimeout(self._pressTimer);
        self._pressTimer = undefined;
      }
    },

    onKeyTap(event: { currentTarget: { dataset: { key: string } } }): void {
      this.triggerEvent('key', { key: event.currentTarget.dataset.key });
    },
  },
});

export {};
