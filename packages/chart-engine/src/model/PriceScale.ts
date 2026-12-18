import type { PriceScaleMode } from '@tradiya/shared';

export interface PriceTick {
  price: number;
  y: number;
  label: string;
}

const LOG_EPSILON = 1e-12;
const NICE_FRACTIONS = [1, 2, 2.5, 5, 10];

function niceStep(range: number, targetTicks: number): number {
  if (!(range > 0) || !Number.isFinite(range)) return 1;
  const rough = range / Math.max(1, targetTicks);
  const exp = Math.floor(Math.log10(rough));
  const pow10 = Math.pow(10, exp);
  const frac = rough / pow10;
  for (let i = 0; i < NICE_FRACTIONS.length; i++) {
    if (frac <= NICE_FRACTIONS[i]) {
      return NICE_FRACTIONS[i] * pow10;
    }
  }
  return 10 * pow10;
}

function formatCompactNumber(price: number): string {
  const abs = Math.abs(price);
  const sign = price < 0 ? '-' : '';
  let scaled: number;
  let suffix: string;
  if (abs >= 1e9) {
    scaled = abs / 1e9;
    suffix = 'B';
  } else if (abs >= 1e6) {
    scaled = abs / 1e6;
    suffix = 'M';
  } else {
    scaled = abs / 1e3;
    suffix = 'K';
  }
  const decimals = scaled >= 100 ? 0 : scaled >= 10 ? 1 : 2;
  return `${sign}${scaled.toFixed(decimals)}${suffix}`;
}

export function decimalsFromMinMove(minMove: number): number {
  if (!(minMove > 0) || !Number.isFinite(minMove)) return 2;
  if (minMove >= 1) return 0;
  const str = minMove.toString();
  if (str.includes('e-')) {
    const exp = parseInt(str.split('e-')[1], 10);
    return Math.min(10, Math.max(0, exp));
  }
  const dot = str.indexOf('.');
  if (dot === -1) return 0;
  return Math.min(10, str.length - dot - 1);
}

/**
 * Price (Y) axis coordinate mapper supporting normal, logarithmic, percentage, and indexed100 modes.
 */
export class PriceScale {
  mode: PriceScaleMode = 'normal';
  autoScale = true;
  inverted = false;
  topMargin = 0.1;
  bottomMargin = 0.1;
  minPrice = 0;
  maxPrice = 100;
  basePrice = 100;

  constructor(mode: PriceScaleMode = 'normal') {
    this.mode = mode;
  }

  private safeBasePrice(): number {
    return this.basePrice > 0 && Number.isFinite(this.basePrice) ? this.basePrice : 1;
  }

  /**
   * Converts raw price into internal linear scale space depending on mode.
   */
  toInternal(price: number): number {
    switch (this.mode) {
      case 'logarithmic':
        return Math.log10(Math.max(price, LOG_EPSILON));
      case 'percentage': {
        const base = this.safeBasePrice();
        return ((price - base) / base) * 100;
      }
      case 'indexed100': {
        const base = this.safeBasePrice();
        return (price / base) * 100;
      }
      case 'normal':
      default:
        return price;
    }
  }

  /**
   * Converts internal linear scale space value back to raw price.
   */
  fromInternal(val: number): number {
    switch (this.mode) {
      case 'logarithmic':
        return Math.pow(10, val);
      case 'percentage': {
        const base = this.safeBasePrice();
        return base * (1 + val / 100);
      }
      case 'indexed100': {
        const base = this.safeBasePrice();
        return base * (val / 100);
      }
      case 'normal':
      default:
        return val;
    }
  }

  priceToY(price: number, height: number): number {
    if (height <= 0) return 0;
    const vMin = this.toInternal(this.minPrice);
    const vMax = this.toInternal(this.maxPrice);
    const span = vMax - vMin;
    if (!(span > 0) || !Number.isFinite(span)) return height * 0.5;
    const v = this.toInternal(price);
    return this.inverted
      ? ((v - vMin) / span) * height
      : ((vMax - v) / span) * height;
  }

  yToPrice(y: number, height: number): number {
    if (height <= 0) return this.minPrice;
    const vMin = this.toInternal(this.minPrice);
    const vMax = this.toInternal(this.maxPrice);
    const span = vMax - vMin;
    if (!(span > 0) || !Number.isFinite(span)) return this.minPrice;
    const v = this.inverted
      ? vMin + (y / height) * span
      : vMax - (y / height) * span;
    return this.fromInternal(v);
  }

  setManualRange(min: number, max: number): void {
    if (!Number.isFinite(min) || !Number.isFinite(max)) return;
    this.autoScale = false;
    if (min <= max) {
      this.minPrice = min;
      this.maxPrice = max === min ? min + 1 : max;
    } else {
      this.minPrice = max;
      this.maxPrice = min;
    }
  }

  resetAutoScale(): void {
    this.autoScale = true;
  }

  /**
   * Zooms vertically around anchorY. factor > 1 zooms in (narrower price range).
   */
  zoomAtY(factor: number, anchorY: number, height: number): void {
    if (!(factor > 0) || !Number.isFinite(factor) || height <= 0) return;

    const vMin = this.toInternal(this.minPrice);
    const vMax = this.toInternal(this.maxPrice);
    const span = vMax - vMin;
    if (!(span > 0) || !Number.isFinite(span)) return;

    const ratio = Math.min(1, Math.max(0, anchorY / height));
    const newSpan = Math.max(1e-12, span / factor);

    let newVMin: number;
    let newVMax: number;
    if (this.inverted) {
      const anchorV = vMin + ratio * span;
      newVMin = anchorV - ratio * newSpan;
      newVMax = anchorV + (1 - ratio) * newSpan;
    } else {
      const anchorV = vMax - ratio * span;
      newVMax = anchorV + ratio * newSpan;
      newVMin = anchorV - (1 - ratio) * newSpan;
    }

    if (this.mode === 'logarithmic') {
      this.minPrice = Math.max(LOG_EPSILON, this.fromInternal(newVMin));
      this.maxPrice = Math.max(this.minPrice * 1.0001, this.fromInternal(newVMax));
    } else {
      this.minPrice = this.fromInternal(newVMin);
      this.maxPrice = this.fromInternal(newVMax);
    }
    this.autoScale = false;
  }

  /**
   * Pans vertically by pixel delta dy (positive dy shifts prices downward on screen).
   */
  panByY(dy: number, height: number): void {
    if (!Number.isFinite(dy) || dy === 0 || height <= 0) return;

    const vMin = this.toInternal(this.minPrice);
    const vMax = this.toInternal(this.maxPrice);
    const span = vMax - vMin;
    if (!(span > 0) || !Number.isFinite(span)) return;

    const delta = ((dy / height) * span) * (this.inverted ? -1 : 1);
    this.minPrice = this.fromInternal(vMin + delta);
    this.maxPrice = this.fromInternal(vMax + delta);
    this.autoScale = false;
  }

  /**
   * Updates minPrice/maxPrice from visible data minVal/maxVal applying topMargin & bottomMargin.
   */
  updateAutoRange(minVal: number, maxVal: number): void {
    if (!this.autoScale) return;
    if (!Number.isFinite(minVal) || !Number.isFinite(maxVal)) return;

    const lo = Math.min(minVal, maxVal);
    const hi = Math.max(minVal, maxVal);

    let vMin = this.toInternal(lo);
    let vMax = this.toInternal(hi);
    let span = vMax - vMin;

    if (!(span > 1e-12)) {
      const pad = Math.max(Math.abs(vMin) * 0.02, 1e-6);
      vMin -= pad;
      vMax += pad;
      span = vMax - vMin;
    }

    const usableFraction = Math.max(0.1, 1 - this.topMargin - this.bottomMargin);
    const fullSpan = span / usableFraction;
    const paddedMin = vMin - fullSpan * this.bottomMargin;
    const paddedMax = vMax + fullSpan * this.topMargin;

    this.minPrice = this.fromInternal(paddedMin);
    this.maxPrice = this.fromInternal(paddedMax);
  }

  formatPrice(
    price: number,
    minMove: number = 0.01,
    compactLargeValues: boolean = false,
  ): string {
    if (!Number.isFinite(price)) return '';
    if (this.mode === 'percentage') {
      const pct = this.toInternal(price);
      const sign = pct > 0 ? '+' : '';
      return `${sign}${pct.toFixed(2)}%`;
    }
    if (this.mode === 'indexed100') {
      const idx = this.toInternal(price);
      return idx.toFixed(2);
    }
    if (compactLargeValues && this.mode === 'normal' && Math.abs(price) >= 1000) {
      return formatCompactNumber(price);
    }
    const decimals = decimalsFromMinMove(minMove);
    return price.toFixed(decimals);
  }

  generateTicks(
    height: number,
    minMove: number = 0.01,
    compactLargeValues: boolean = false,
  ): PriceTick[] {
    if (height <= 0) return [];

    const targetTicks = Math.max(2, Math.floor(height / 48));

    if (this.mode === 'percentage' || this.mode === 'indexed100') {
      const vMin = this.toInternal(this.minPrice);
      const vMax = this.toInternal(this.maxPrice);
      const span = vMax - vMin;
      if (!(span > 0) || !Number.isFinite(span)) return [];

      const step = niceStep(span, targetTicks);
      const firstTick = Math.ceil(vMin / step) * step;
      const ticks: PriceTick[] = [];

      for (let v = firstTick; v <= vMax + step * 1e-6; v += step) {
        const price = this.fromInternal(v);
        const y = this.priceToY(price, height);
        if (y >= 8 && y <= height - 8) {
          ticks.push({
            price,
            y,
            label: this.formatPrice(price, minMove, compactLargeValues),
          });
        }
        if (ticks.length > 64) break;
      }
      return ticks;
    }

    if (this.mode === 'logarithmic') {
      const lo = Math.max(LOG_EPSILON, this.minPrice);
      const hi = Math.max(lo * 1.0001, this.maxPrice);
      const minExp = Math.floor(Math.log10(lo));
      const maxExp = Math.ceil(Math.log10(hi));
      const candidates: number[] = [];

      if (maxExp - minExp <= 2) {
        // Narrow log span: use normal nice step in price space
        const step = Math.max(minMove, niceStep(hi - lo, targetTicks));
        const first = Math.ceil(lo / step) * step;
        for (let p = first; p <= hi + step * 1e-6; p += step) {
          candidates.push(p);
          if (candidates.length > 64) break;
        }
      } else {
        const multipliers = [1, 2, 5];
        for (let e = minExp; e <= maxExp; e++) {
          const pow = Math.pow(10, e);
          for (let m = 0; m < multipliers.length; m++) {
            const p = multipliers[m] * pow;
            if (p >= lo && p <= hi) {
              candidates.push(p);
            }
          }
        }
      }

      const ticks: PriceTick[] = [];
      let lastY = Infinity;
      for (let i = 0; i < candidates.length; i++) {
        const price = candidates[i];
        const y = this.priceToY(price, height);
        if (y >= 8 && y <= height - 8 && Math.abs(lastY - y) >= 32) {
          ticks.push({
            price,
            y,
            label: this.formatPrice(price, minMove, compactLargeValues),
          });
          lastY = y;
        }
      }
      return ticks;
    }

    // Normal mode
    const span = this.maxPrice - this.minPrice;
    if (!(span > 0) || !Number.isFinite(span)) return [];

    const rawStep = niceStep(span, targetTicks);
    const step = Math.max(minMove > 0 ? minMove : 0, rawStep);
    const firstTick = Math.ceil(this.minPrice / step) * step;
    const ticks: PriceTick[] = [];

    for (let p = firstTick; p <= this.maxPrice + step * 1e-6; p += step) {
      const y = this.priceToY(p, height);
      if (y >= 8 && y <= height - 8) {
        ticks.push({
          price: p,
          y,
          label: this.formatPrice(p, minMove, compactLargeValues),
        });
      }
      if (ticks.length > 64) break;
    }

    return ticks;
  }
}
