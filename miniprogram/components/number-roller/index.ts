import { formatYuan } from '../../utils/money';
import { raf, cancelRaf } from '../../utils/raf';

const DURATION = 600;

interface RollerInstance {
  _rafId?: number;
  _rollGen?: number;
}

Component({
  properties: {
    value: { type: Number, value: 0 },
    sign: { type: String, value: '' },
  },
  data: {
    text: '0.00',
  },
  observers: {
    value(next: number): void {
      this.rollTo(next);
    },
  },
  lifetimes: {
    attached(): void {
      this.setData({ text: `${this.properties.sign}${formatYuan(this.properties.value)}` });
    },
    detached(): void {
      this.cancelRoll();
    },
  },
  methods: {
    cancelRoll(): void {
      const self = this as unknown as RollerInstance;
      self._rollGen = (self._rollGen ?? 0) + 1;
      if (self._rafId !== undefined) {
        cancelRaf(self._rafId);
        self._rafId = undefined;
      }
    },

    rollTo(target: number): void {
      this.cancelRoll();
      const self = this as unknown as RollerInstance;
      const gen = self._rollGen ?? 0;
      const startCents = Math.round((Number(this.data.text.replace(/[^\d.-]/g, '')) || 0) * 100);
      const startTime = Date.now();
      const tick = (): void => {
        if ((self._rollGen ?? 0) !== gen) return;
        const progress = Math.min((Date.now() - startTime) / DURATION, 1);
        const eased = 1 - Math.pow(1 - progress, 3);
        const current = Math.round(startCents + (target - startCents) * eased);
        this.setData({ text: `${this.properties.sign}${formatYuan(current)}` });
        if (progress < 1) {
          self._rafId = raf(tick);
        } else {
          self._rafId = undefined;
        }
      };
      self._rafId = raf(tick);
    },
  },
});
