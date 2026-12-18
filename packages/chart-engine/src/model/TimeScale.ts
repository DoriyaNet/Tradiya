import type { DateFormatKind, Interval, Locale, TimeRangePreset } from '@tradiya/shared';
import { intervalToSeconds } from '@tradiya/shared';
import type { ColumnarBarStore } from './ColumnarBarStore';

export interface LogicalRange {
  from: number;
  to: number;
}

export interface TimeTickMark {
  index: number;
  time: number;
  x: number;
  label: string;
  weight: number;
  isMajor: boolean;
}

export const MIN_BAR_SPACING = 0.25;
export const MAX_BAR_SPACING = 120;
export const DEFAULT_BAR_SPACING = 8;
export const DEFAULT_RIGHT_OFFSET = 10;
const MIN_TICK_SPACING_PX = 72;

const MONTH_NAMES = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
];

function clamp(v: number, min: number, max: number): number {
  return v < min ? min : v > max ? max : v;
}

function pad2(n: number): string {
  return n < 10 ? `0${n}` : `${n}`;
}

/**
 * Logical index coordinate system for the time (X) axis.
 * indexToX(index, width) = width - (rightOffset + baseIndex - index) * barSpacing
 */
export class TimeScale {
  private _barSpacing: number;
  private _rightOffset: number;
  private _defaultRightOffset: number = DEFAULT_RIGHT_OFFSET;
  private _baseIndex = 0;

  constructor(
    barSpacing: number = DEFAULT_BAR_SPACING,
    rightOffset: number = DEFAULT_RIGHT_OFFSET,
  ) {
    this._barSpacing = clamp(barSpacing, MIN_BAR_SPACING, MAX_BAR_SPACING);
    this._rightOffset = rightOffset;
  }

  get defaultRightOffset(): number {
    return this._defaultRightOffset;
  }

  set defaultRightOffset(val: number) {
    if (Number.isFinite(val)) {
      this._defaultRightOffset = clamp(val, 0, 100);
    }
  }

  get barSpacing(): number {
    return this._barSpacing;
  }

  set barSpacing(val: number) {
    this._barSpacing = clamp(val, MIN_BAR_SPACING, MAX_BAR_SPACING);
  }

  get rightOffset(): number {
    return this._rightOffset;
  }

  set rightOffset(val: number) {
    this._rightOffset = val;
  }

  get baseIndex(): number {
    return this._baseIndex;
  }

  setBaseIndex(baseIndex: number): void {
    this._baseIndex = Math.max(0, baseIndex);
  }

  /**
   * Shifts baseIndex when historical bars are prepended so existing bars stay pinned at the same X.
   */
  onBarsPrepended(addedCount: number): void {
    if (addedCount > 0) {
      this._baseIndex += addedCount;
    }
  }

  indexToX(index: number, width: number): number {
    return width - (this._rightOffset + this._baseIndex - index) * this._barSpacing;
  }

  xToIndex(x: number, width: number): number {
    return this._rightOffset + this._baseIndex - (width - x) / this._barSpacing;
  }

  xToRoundedIndex(x: number, width: number): number {
    return Math.round(this.xToIndex(x, width));
  }

  /**
   * Resets barSpacing and rightOffset to default values.
   */
  resetScale(): void {
    this._barSpacing = DEFAULT_BAR_SPACING;
    this._rightOffset = this._defaultRightOffset;
  }

  /**
   * Cursor-anchored zoom. scaleFactor > 1 zooms in (wider bars), < 1 zooms out.
   */
  zoom(scaleFactor: number, anchorX: number, width: number): void {
    if (!(scaleFactor > 0) || !Number.isFinite(scaleFactor) || width <= 0) return;

    let effectiveAnchorX = anchorX;
    if (
      this._rightOffset >= -2 &&
      this._rightOffset <= DEFAULT_RIGHT_OFFSET + 6 &&
      anchorX > width * 0.72
    ) {
      const latestX = this.indexToX(this._baseIndex, width);
      if (latestX > 0) {
        effectiveAnchorX = Math.min(anchorX, latestX);
      }
    }

    const anchorIndex = this.xToIndex(effectiveAnchorX, width);
    const nextSpacing = clamp(this._barSpacing * scaleFactor, MIN_BAR_SPACING, MAX_BAR_SPACING);
    if (nextSpacing === this._barSpacing) return;

    this._barSpacing = nextSpacing;
    this._rightOffset = (width - effectiveAnchorX) / this._barSpacing + anchorIndex - this._baseIndex;
  }

  /**
   * Pans horizontally by pixel delta dx (positive dx shifts bars right).
   */
  scrollByPixels(dx: number): void {
    if (!Number.isFinite(dx) || dx === 0) return;
    this._rightOffset -= dx / this._barSpacing;
  }

  /**
   * Clamps rightOffset so zooming out never leaves all bars off-screen.
   */
  clampOffset(width: number, totalBars: number): void {
    if (totalBars <= 0 || width <= 0) return;
    const barsOnScreen = width / this._barSpacing;
    const minRightOffset = -(totalBars - 2);
    const maxRightOffset = Math.max(
      DEFAULT_RIGHT_OFFSET,
      Math.min(barsOnScreen * 0.65, barsOnScreen - 3),
    );
    this._rightOffset = clamp(this._rightOffset, minRightOffset, maxRightOffset);
  }

  /**
   * Adjusts barSpacing and rightOffset to display the requested time range preset cleanly.
   */
  applyTimeRangePreset(
    preset: TimeRangePreset,
    store: ColumnarBarStore,
    interval: Interval,
    width: number,
  ): void {
    const len = store.length;
    if (len === 0 || width <= 0) return;

    this._baseIndex = Math.max(0, len - 1);
    const targetRightOffset = 6;
    const usableWidth = Math.max(1, width - 16);

    if (preset === 'ALL') {
      this._barSpacing = clamp(
        usableWidth / (len + targetRightOffset),
        MIN_BAR_SPACING,
        MAX_BAR_SPACING,
      );
      this._rightOffset = targetRightOffset;
      this.clampOffset(width, len);
      return;
    }

    const latestTime = store.times[len - 1];
    const stepSec = intervalToSeconds(interval);
    let targetSeconds: number;

    switch (preset) {
      case '1D':
        targetSeconds = 86400;
        break;
      case '5D':
        targetSeconds = 5 * 86400;
        break;
      case '1M':
        targetSeconds = 30 * 86400;
        break;
      case '3M':
        targetSeconds = 90 * 86400;
        break;
      case '6M':
        targetSeconds = 180 * 86400;
        break;
      case 'YTD': {
        const d = new Date(latestTime * 1000);
        const jan1 = Date.UTC(d.getUTCFullYear(), 0, 1) / 1000;
        targetSeconds = Math.max(stepSec, latestTime - jan1);
        break;
      }
      case '1Y':
        targetSeconds = 365 * 86400;
        break;
      case '5Y':
        targetSeconds = 5 * 365 * 86400;
        break;
    }

    const targetStartTime = latestTime - targetSeconds;
    const startIdx = store.findNearestIndexByTime(targetStartTime);
    const barsInWindow = Math.max(2, len - (startIdx >= 0 ? startIdx : 0));

    this._barSpacing = clamp(
      usableWidth / (barsInWindow + targetRightOffset),
      MIN_BAR_SPACING,
      MAX_BAR_SPACING,
    );
    this._rightOffset = targetRightOffset;
    this.clampOffset(width, len);
  }

  fitContent(width: number, totalBars?: number): void {
    const count = totalBars ?? this._baseIndex + 1;
    if (width <= 0 || count <= 0) return;
    const usableWidth = Math.max(1, width - 24);
    const spacing = clamp(usableWidth / (count + 2), MIN_BAR_SPACING, MAX_BAR_SPACING);
    this._barSpacing = spacing;
    this._rightOffset = 2;
  }

  scrollToRealTime(): void {
    this._rightOffset = this._defaultRightOffset;
  }

  setVisibleLogicalRange(from: number, to: number, width: number): void {
    if (width <= 0) return;
    const span = Math.max(1, to - from);
    this._barSpacing = clamp(width / span, MIN_BAR_SPACING, MAX_BAR_SPACING);
    this._rightOffset = to - this._baseIndex;
  }

  getVisibleLogicalRange(width: number): LogicalRange {
    if (width <= 0) return { from: 0, to: 0 };
    return {
      from: this.xToIndex(0, width),
      to: this.xToIndex(width, width),
    };
  }

  getVisibleBarRange(width: number, totalBars: number): { from: number; to: number } {
    if (totalBars <= 0 || width <= 0) return { from: 0, to: -1 };
    const { from, to } = this.getVisibleLogicalRange(width);
    return {
      from: Math.max(0, Math.floor(from) - 1),
      to: Math.min(totalBars - 1, Math.ceil(to) + 1),
    };
  }

  /**
   * Estimates the UTC timestamp at an arbitrary logical index (even beyond bar bounds).
   */
  indexToTime(index: number, store: ColumnarBarStore, interval: Interval): number | null {
    const len = store.length;
    if (len === 0) return null;
    const step = intervalToSeconds(interval);
    if (index <= 0) {
      return store.times[0] + index * step;
    }
    if (index >= len - 1) {
      return store.times[len - 1] + (index - (len - 1)) * step;
    }
    const lo = Math.floor(index);
    const hi = Math.ceil(index);
    if (lo === hi) return store.times[lo];
    const frac = index - lo;
    return store.times[lo] + (store.times[hi] - store.times[lo]) * frac;
  }

  /**
   * Weighted non-overlapping time tick mark generator:
   * prioritizes Year > Month > Day > Hour > Minute with minimum ~72px spacing.
   */
  generateTickMarks(
    store: ColumnarBarStore,
    width: number,
    interval: Interval,
    locale: Locale = 'zh-CN',
    timezoneOffsetHours: number = 0,
  ): TimeTickMark[] {
    const len = store.length;
    if (len === 0 || width <= 0) return [];

    const { from, to } = this.getVisibleLogicalRange(width);
    const startIdx = Math.max(0, Math.floor(from));
    const endIdx = Math.min(len - 1, Math.ceil(to));
    if (startIdx > endIdx) return [];

    const times = store.times;
    const candidates: TimeTickMark[] = [];

    const isDailyOrHigher = interval === '1d' || interval === '1w';
    const isZh = locale === 'zh-CN';
    const tzShiftMs = timezoneOffsetHours * 3600 * 1000;

    let prevYear = -1;
    let prevMonth = -1;
    let prevDate = -1;
    let prevHour = -1;

    if (startIdx > 0) {
      const prevD = new Date(times[startIdx - 1] * 1000 + tzShiftMs);
      prevYear = prevD.getUTCFullYear();
      prevMonth = prevD.getUTCMonth();
      prevDate = prevD.getUTCDate();
      prevHour = prevD.getUTCHours();
    }

    for (let i = startIdx; i <= endIdx; i++) {
      const t = times[i];
      const x = this.indexToX(i, width);
      if (x < 12 || x > width - 12) {
        const dSkip = new Date(t * 1000 + tzShiftMs);
        prevYear = dSkip.getUTCFullYear();
        prevMonth = dSkip.getUTCMonth();
        prevDate = dSkip.getUTCDate();
        prevHour = dSkip.getUTCHours();
        continue;
      }

      const d = new Date(t * 1000 + tzShiftMs);
      const year = d.getUTCFullYear();
      const month = d.getUTCMonth();
      const date = d.getUTCDate();
      const hour = d.getUTCHours();
      const minute = d.getUTCMinutes();

      let weight = 0;
      let isMajor = false;
      let label = '';

      if (prevYear !== -1 && year !== prevYear) {
        weight = 60;
        isMajor = true;
        label = isZh ? `${year}年${month + 1}月` : `${year}`;
      } else if (prevMonth !== -1 && month !== prevMonth) {
        weight = 50;
        isMajor = true;
        label = isZh ? `${month + 1}月` : MONTH_NAMES[month];
      } else if (prevDate !== -1 && date !== prevDate) {
        weight = 40;
        isMajor = !isDailyOrHigher;
        label = isZh
          ? isDailyOrHigher
            ? `${date}`
            : `${month + 1}月${date}日`
          : isDailyOrHigher
            ? `${date}`
            : `${MONTH_NAMES[month]} ${date}`;
      } else if (!isDailyOrHigher && prevHour !== -1 && hour !== prevHour) {
        if (hour % 6 === 0) weight = 32;
        else if (hour % 4 === 0) weight = 28;
        else if (hour % 2 === 0) weight = 24;
        else weight = 20;
        label = `${pad2(hour)}:00`;
      } else if (!isDailyOrHigher) {
        if (minute === 30) weight = 14;
        else if (minute % 15 === 0) weight = 12;
        else if (minute % 5 === 0) weight = 10;
        else weight = 6;
        label = `${pad2(hour)}:${pad2(minute)}`;
      } else if (i === startIdx) {
        weight = 15;
        label = isZh ? `${month + 1}月${date}日` : `${MONTH_NAMES[month]} ${date}`;
      }

      if (weight > 0) {
        candidates.push({ index: i, time: t, x, label, weight, isMajor });
      }

      prevYear = year;
      prevMonth = month;
      prevDate = date;
      prevHour = hour;
    }

    // Sort by descending weight, breaking ties by earlier index
    candidates.sort((a, b) => {
      if (b.weight !== a.weight) return b.weight - a.weight;
      return a.index - b.index;
    });

    const selected: TimeTickMark[] = [];
    for (let i = 0; i < candidates.length; i++) {
      const c = candidates[i];
      let overlaps = false;
      for (let j = 0; j < selected.length; j++) {
        if (Math.abs(c.x - selected[j].x) < MIN_TICK_SPACING_PX) {
          overlaps = true;
          break;
        }
      }
      if (!overlaps) {
        selected.push(c);
      }
    }

    selected.sort((a, b) => a.x - b.x);
    return selected;
  }

  static formatCrosshairTime(
    timeSeconds: number,
    interval: Interval,
    locale: Locale = 'zh-CN',
    timezoneOffsetHours: number = 0,
    dateFormat: DateFormatKind = 'locale',
    showDayOfWeek: boolean = false,
  ): string {
    const d = new Date(timeSeconds * 1000 + timezoneOffsetHours * 3600 * 1000);
    const yyyy = d.getUTCFullYear();
    const monthNum = d.getUTCMonth() + 1;
    const dayNum = d.getUTCDate();
    const mm = pad2(monthNum);
    const dd = pad2(dayNum);

    const weekdayZh = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];
    const weekdayEn = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
    const dayPrefix = showDayOfWeek
      ? `${locale === 'zh-CN' ? weekdayZh[d.getUTCDay()] : weekdayEn[d.getUTCDay()]} `
      : '';

    const hh = pad2(d.getUTCHours());
    const min = pad2(d.getUTCMinutes());
    const isDaily = interval === '1d' || interval === '1w';

    if (dateFormat === 'yyyy-mm-dd') {
      return isDaily
        ? `${dayPrefix}${yyyy}-${mm}-${dd}`
        : `${dayPrefix}${yyyy}-${mm}-${dd} ${hh}:${min}`;
    }
    if (dateFormat === 'yyyy/mm/dd') {
      return isDaily
        ? `${dayPrefix}${yyyy}/${mm}/${dd}`
        : `${dayPrefix}${yyyy}/${mm}/${dd} ${hh}:${min}`;
    }

    if (locale === 'zh-CN') {
      return isDaily
        ? `${dayPrefix}${yyyy}年${monthNum}月${dayNum}日`
        : `${dayPrefix}${yyyy}年${monthNum}月${dayNum}日 ${hh}:${min}`;
    }
    return isDaily
      ? `${dayPrefix}${yyyy}-${mm}-${dd}`
      : `${dayPrefix}${yyyy}-${mm}-${dd} ${hh}:${min}`;
  }
}
