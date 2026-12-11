import type { DateParts } from '../../utils/date';
import { clampSelectableDate, daysInMonth, isValidDate, todayISO8 } from '../../utils/date';
import { wheelIndexForTop, wheelTopForIndex } from '../../utils/wheel-geometry';

const SETTLE_DEBOUNCE_MS = 160;
const MIN_YEAR = 2015;
const MOUNT_DELAY_MS = 50;
const REBOUND_NUDGE_PX = 1;

type ColName = 'year' | 'month' | 'day';

interface WheelData {
  visible: boolean;
  years: number[];
  months: number[];
  days: number[];
  selYear: number;
  selMonth: number;
  selDay: number;
  yearTop: number;
  monthTop: number;
  dayTop: number;
}

interface DateWheelInstance {
  _max: DateParts;
  _scrollTop: Record<ColName, number>;
  _settleTimers: Record<ColName, ReturnType<typeof setTimeout> | undefined>;
  _mountTimer: ReturnType<typeof setTimeout> | undefined;
  _reboundTimer: ReturnType<typeof setTimeout> | undefined;
  _pendingTop: Record<ColName, number>;
  _startYear: number;
  _mounted: boolean;
  setData(data: Partial<WheelData>): void;
  clearSettle(col: ColName): void;
  buildYearList(): number[];
  buildDays(year: number, month: number): number[];
  topPatch(col: ColName, value: number): Partial<WheelData>;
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

  observers: {
    value(): void {
      const s = ext(this);
      if (!s._mounted) return;
      this.initFromValue();
      this.setData({
        yearTop: s._pendingTop.year,
        monthTop: s._pendingTop.month,
        dayTop: s._pendingTop.day,
      });
    },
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
      s._reboundTimer = undefined;
      s._pendingTop = { year: 0, month: 0, day: 0 };
      s._startYear = MIN_YEAR;
      s._mounted = false;
    },
    attached(): void {
      const s = ext(this);
      this.initFromValue();
      s._mounted = true;
      s._mountTimer = setTimeout(() => {
        s._mountTimer = undefined;
        this.setData({
          visible: true,
          yearTop: s._pendingTop.year,
          monthTop: s._pendingTop.month,
          dayTop: s._pendingTop.day,
        });
      }, MOUNT_DELAY_MS);
    },
    detached(): void {
      const s = ext(this);
      s._mounted = false;
      if (s._mountTimer !== undefined) {
        clearTimeout(s._mountTimer);
        s._mountTimer = undefined;
      }
      if (s._reboundTimer !== undefined) {
        clearTimeout(s._reboundTimer);
        s._reboundTimer = undefined;
      }
      (['year', 'month', 'day'] as ColName[]).forEach((col) => ext(this).clearSettle(col));
    },
  },

  methods: {
    buildYearList(): number[] {
      const s = ext(this);
      const years: number[] = [];
      for (let y = s._startYear; y <= s._max.year; y += 1) years.push(y);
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

    topPatch(col: ColName, value: number): Partial<WheelData> {
      if (col === 'year') return { yearTop: value };
      if (col === 'month') return { monthTop: value };
      return { dayTop: value };
    },

    initFromValue(): void {
      const s = ext(this);
      const max = s._max;
      const raw = this.properties.value;
      let y = max.year;
      let m = max.month;
      let d = max.day;
      if (typeof raw === 'string' && isValidDate(raw)) {
        y = Number(raw.slice(0, 4));
        m = Number(raw.slice(5, 7));
        d = Number(raw.slice(8, 10));
      }
      s._startYear = Math.min(MIN_YEAR, y);
      const years = this.buildYearList();
      const clamped = clampSelectableDate(y, m, d, s._startYear, max);
      const days = this.buildDays(clamped.year, clamped.month);
      s.setData({
        years,
        days,
        selYear: clamped.year,
        selMonth: clamped.month,
        selDay: clamped.day,
      });
      s._scrollTop = { year: 0, month: 0, day: 0 };
      s._pendingTop = {
        year: wheelTopForIndex(clamped.year - s._startYear, years.length),
        month: wheelTopForIndex(clamped.month - 1, 12),
        day: wheelTopForIndex(clamped.day - 1, days.length),
      };
    },

    onColScroll(event: {
      currentTarget: { dataset: { col: string } };
      detail: { scrollTop: number };
    }): void {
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
      const count =
        col === 'year' ? d.years.length : col === 'month' ? d.months.length : d.days.length;
      const index = wheelIndexForTop(s._scrollTop[col], count);

      let selYear = d.selYear;
      let selMonth = d.selMonth;
      let selDay = d.selDay;
      let days = d.days;

      if (col === 'year') {
        selYear = d.years[index] ?? d.selYear;
      } else if (col === 'month') {
        selMonth = index + 1;
      } else {
        selDay = index + 1;
      }

      const clamped = clampSelectableDate(selYear, selMonth, selDay, s._startYear, s._max);
      selYear = clamped.year;
      selMonth = clamped.month;
      selDay = clamped.day;

      if (col !== 'day') {
        const rebuilt = this.buildDays(selYear, selMonth);
        if (rebuilt.length !== days.length) {
          days = rebuilt;
        }
        if (selDay > days.length) {
          selDay = days.length;
        }
      }

      const tops: Record<ColName, number> = {
        year: wheelTopForIndex(selYear - s._startYear, d.years.length),
        month: wheelTopForIndex(selMonth - 1, d.months.length),
        day: wheelTopForIndex(selDay - 1, days.length),
      };
      const prevTop = col === 'year' ? d.yearTop : col === 'month' ? d.monthTop : d.dayTop;

      const patch: Partial<WheelData> = {
        selYear,
        selMonth,
        selDay,
        yearTop: tops.year,
        monthTop: tops.month,
        dayTop: tops.day,
      };
      if (days !== d.days) patch.days = days;
      this.setData(patch);

      if (Math.abs(s._scrollTop[col] - tops[col]) <= 0.5) return;
      if (Math.abs(prevTop - tops[col]) > 0.5) return;

      this.setData(this.topPatch(col, tops[col] + REBOUND_NUDGE_PX));
      if (s._reboundTimer !== undefined) clearTimeout(s._reboundTimer);
      s._reboundTimer = setTimeout(() => {
        s._reboundTimer = undefined;
        if (!s._mounted) return;
        this.setData(this.topPatch(col, tops[col]));
      }, 0);
    },

    onOk(): void {
      const d = this.data;
      const value = `${d.selYear}-${pad2(d.selMonth)}-${pad2(d.selDay)}`;
      if (!isValidDate(value)) return;
      this.triggerEvent('change', { value });
    },

    onCancel(): void {
      this.triggerEvent('close');
    },

    onMask(): void {
      this.triggerEvent('close');
    },

    noop(): void {},

    onToday(): void {
      this.triggerEvent('change', { value: todayISO8() });
    },
  },
});
