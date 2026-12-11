
import { formatYuan } from '../../utils/money';
import { raf } from '../../utils/raf';

const DURATION = 600;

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
  },
  methods: {

    rollTo(target: number): void {
      const gen = (this as { _rollGen?: number })._rollGen ?? 0;
      const nextGen = gen + 1;
      (this as { _rollGen?: number })._rollGen = nextGen;

      const from = this.data.text.replace(/[^\d.-]/g, '');
      const startValue = Number(from) || 0;
      const startCents = Math.round(startValue * 100);
      const startTime = Date.now();
      const tick = (): void => {

        if ((this as { _rollGen?: number })._rollGen !== nextGen) return;
        const elapsed = Date.now() - startTime;
        const progress = Math.min(elapsed / DURATION, 1);

        const eased = 1 - Math.pow(1 - progress, 3);
        const current = Math.round(startCents + (target - startCents) * eased);
        this.setData({ text: `${this.properties.sign}${formatYuan(current)}` });
        if (progress < 1) {
          raf(tick);
        }
      };
      raf(tick);
    },
  },
});
