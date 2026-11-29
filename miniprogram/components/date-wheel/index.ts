
import type { DateParts } from '../../utils/date';
import { clampSelectableDate, daysInMonth, isValidDate, todayISO8 } from '../../utils/date';

const ITEM_H = 36;
const PAD_COUNT = 2;
const SETTLE_DEBOUNCE_MS = 160;
const MIN_YEAR = 2015;
const MOUNT_DELAY_MS = 50;

type ColName = 'year' | 'month' | 'day';

interface DateWheelInstance {
  _max: DateParts;
  _scrollTop: Record<ColName, number>;
  _settleTimers: Record<ColName, ReturnType<typeof setTimeout> | undefined>;
  _mountTimer: ReturnType<typeof setTimeout> | undefined;
  _pendingTop: { year: number; month: number; day: number };
  _suppressDayRebuild: boolean;
  setData(data: Partial<{ visible: boolean; years: number[]; months: number[]; days: number[]; selYear: number; selMonth: number; selDay: number; yearTop: number; monthTop: number; dayTop: number }>): void;
  clearSettle(col: ColName): void;
  buildYearList(): number[];
  buildDays(year: number, month: number): number[];
}

const pad2 = (n: number): string => String(n).padStart(2, '0');

function ext(instance: unknown): DateWheelInstance {
  return instance as DateWheelInstance;
}

Component({
  properties: {
    value: { type: String, value: '' },
  },

  data: {
    visible: false,
    years: [] as number[],
    months: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12] as number[],
    days: [] as number[],
    selYear: MIN_YEAR,
    selMonth: 1,
    selDay: 1,
    yearTop: 0,
    monthTop: 0,
    dayTop: 0,
  },

  lifetimes: {
    created(): void {
      const s = ext(this);
      const today = todayISO8();
      s._max = {
        year: Number(today.slice(0, 4)),
        month: Number(today.slice(5, 7)),
        day: Number(today.slice(8, 10)),
      };
      s._scrollTop = { year: 0, month: 0, day: 0 };
      s._settleTimers = { year: undefined, month: undefined, day: undefined };
      s._mountTimer = undefined;
      s._pendingTop = { year: 0, month: 0, day: 0 };
      s._suppressDayRebuild = false;
    },
    attached(): void {
      const s = ext(this);
      s.setData({ years: s.buildYearList() });
      this.initFromValue();
      s._mountTimer = setTimeout(() => {
        s._mountTimer = undefined;
        s.setData({
          visible: true,
          yearTop: s._pendingTop.year,
          monthTop: s._pendingTop.month,
          dayTop: s._pendingTop.day,
        });
      }, MOUNT_DELAY_MS);
    },
    detached(): void {
      const s = ext(this);
      if (s._mountTimer !== undefined) {
        clearTimeout(s._mountTimer);
        s._mountTimer = undefined;
      }
      (['year', 'month', 'day'] as ColName[]).forEach((col) => ext(this).clearSettle(col));
    },
  },

  methods: {
    buildYearList(): number[] {
      const years: number[] = [];
      for (let y = MIN_YEAR; y <= ext(this)._max.year; y += 1) years.push(y);
      return years;
    },

    buildDays(year: number, month: number): number[] {
      const total = daysInMonth(year, month);
      const days: number[] = [];
      for (let i = 1; i <= total; i += 1) days.push(i);
      return days;
    },

    clearSettle(col: ColName): void {
      const s = ext(this);
      const timer = s._settleTimers[col];
      if (timer !== undefined) {
        clearTimeout(timer);
        s._settleTimers[col] = undefined;
      }
    },

    initFromValue(): void {
      const s = ext(this);
      const max = s._max;
      const raw = this.properties.value;
      let y: number;
      let m: number;
      let d: number;
      if (typeof raw === 'string' && isValidDate(raw)) {
        y = Number(raw.slice(0, 4));
        m = Number(raw.slice(5, 7));
        d = Number(raw.slice(8, 10));
      } else {
        y = max.year;
        m = max.month;
        d = max.day;
      }
      const clamped = clampSelectableDate(y, m, d, MIN_YEAR, max);
      y = clamped.year;
      m = clamped.month;
      d = clamped.day;
      const days = this.buildDays(y, m);
      s._suppressDayRebuild = true;
      s.setData({
        days,
        selYear: y,
        selMonth: m,
        selDay: d,
      });
      s._suppressDayRebuild = false;
      s._pendingTop = {
        year: (y - MIN_YEAR + PAD_COUNT) * ITEM_H,
        month: (m - 1 + PAD_COUNT) * ITEM_H,
        day: (d - 1 + PAD_COUNT) * ITEM_H,
      };
    },

    onColScroll(event: { currentTarget: { dataset: { col: string } }; detail: { scrollTop: number } }): void {
      const s = ext(this);
      const col = event.currentTarget.dataset.col;
      if (col !== 'year' && col !== 'month' && col !== 'day') return;
      s._scrollTop[col] = event.detail.scrollTop;
      this.clearSettle(col);
      s._settleTimers[col] = setTimeout(() => {
        s._settleTimers[col] = undefined;
        this.settle(col);
      }, SETTLE_DEBOUNCE_MS);
    },

    settle(col: ColName): void {
      const s = ext(this);
      const d = this.data;
      const index = Math.max(0, Math.round(s._scrollTop[col] / ITEM_H) - PAD_COUNT);
      let selYear = d.selYear;
      let selMonth = d.selMonth;
      let selDay = d.selDay;
      let days = d.days;
      const patch: { days?: number[]; selYear?: number; selMonth?: number; selDay?: number; yearTop?: number; monthTop?: number; dayTop?: number } = {};

      if (col === 'year') {
        selYear = d.years[Math.min(index, d.years.length - 1)];
      } else if (col === 'month') {
        selMonth = Math.min(12, Math.max(1, index + 1));
      } else {
        selDay = Math.min(d.days.length, Math.max(1, index + 1));
      }

      const clamped = clampSelectableDate(selYear, selMonth, selDay, MIN_YEAR, s._max);
      selYear = clamped.year;
      selMonth = clamped.month;
      selDay = clamped.day;
      patch.selYear = selYear;
      patch.selMonth = selMonth;
      patch.selDay = selDay;

      if (!s._suppressDayRebuild && (col === 'year' || col === 'month')) {
        const rebuilt = this.buildDays(selYear, selMonth);
        if (rebuilt.length !== days.length) {
          days = rebuilt;
          patch.days = rebuilt;
        }
        if (selDay > days.length) {
          selDay = days.length;
          patch.selDay = selDay;
        }
      }

      const yearTop = (d.years.indexOf(selYear) + PAD_COUNT) * ITEM_H;
      const monthTop = (selMonth - 1 + PAD_COUNT) * ITEM_H;
      const dayTop = (selDay - 1 + PAD_COUNT) * ITEM_H;
      if (col === 'year') patch.yearTop = yearTop;
      if (col === 'month') patch.monthTop = monthTop;
      patch.dayTop = dayTop;

      this.setData(patch);

      const target = col === 'year' ? yearTop : col === 'month' ? monthTop : dayTop;
      if (Math.abs(s._scrollTop[col] - target) > 0.5) {
        this.setData(col === 'year' ? { yearTop: target } : col === 'month' ? { monthTop: target } : { dayTop: target });
      }
    },

    onOk(): void {
      const d = this.data;
      const value = `${d.selYear}-${pad2(d.selMonth)}-${pad2(d.selDay)}`;
      if (!isValidDate(value)) return;
      this.triggerEvent('change', { value });
    },

    /** 取消 / 遮罩：关闭且不写值 */
    onCancel(): void {
      this.triggerEvent('close');
    },

    onMask(): void {
      this.triggerEvent('close');
    },

    /** 阻止冒泡占位 */
    noop(): void {
      // no-op
    },

    /** 今天：立即选中并关闭（与第一版「今天」快捷入口行为一致） */
    onToday(): void {
      this.triggerEvent('change', { value: todayISO8() });
    },
  },
});
