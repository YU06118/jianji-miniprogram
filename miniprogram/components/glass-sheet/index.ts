import { motionDuration } from '../../utils/motion';

const EXIT_MS = 360;

interface SheetInstance {
  _exitTimer?: ReturnType<typeof setTimeout>;
  _detached?: boolean;
}

function ext(instance: unknown): SheetInstance {
  return instance as SheetInstance;
}

Component({
  properties: {
    show: { type: Boolean, value: false },
    title: { type: String, value: '' },
    handle: { type: Boolean, value: true },
    // cover: 确认类面板给更高空间；merge: 明细较长，留出背景上下文
    mode: { type: String, value: '' },
  },
  data: {
    visible: false,
    animating: false,
  },
  observers: {
    show(value: boolean): void {
      this.clearExitTimer();
      const self = ext(this);
      if (value) {
        this.setData({ visible: true });
        wx.nextTick(() => {
          if (!self._detached) this.setData({ animating: true });
        });
      } else if (this.data.visible) {
        this.setData({ animating: false });
        self._exitTimer = setTimeout(() => {
          self._exitTimer = undefined;
          if (self._detached || this.data.animating) return;
          this.setData({ visible: false });
          this.triggerEvent('closed');
        }, motionDuration(EXIT_MS));
      }
    },
  },
  lifetimes: {
    detached(): void {
      ext(this)._detached = true;
      this.clearExitTimer();
    },
  },
  methods: {
    clearExitTimer(): void {
      const self = ext(this);
      if (self._exitTimer !== undefined) {
        clearTimeout(self._exitTimer);
        self._exitTimer = undefined;
      }
    },
    onMaskTap(): void {
      this.triggerEvent('close');
    },
    onPreventMove(): void {},
  },
});

export {};
