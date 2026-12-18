import type { Bar } from '@tradiya/shared';

export type TaStateMap = Map<string, Record<string, unknown>>;

export interface TaRuntime {
  constants: Record<string, string | number | boolean | null>;
  callTa(
    callSiteKey: string,
    fnName: string,
    args: unknown[],
    bar: Bar,
  ): unknown;
  callMath(fnName: string, args: unknown[]): number | null;
  callColor(fnName: string, args: unknown[]): string | null;
  isNa(val: unknown): boolean;
  nz(val: unknown, replacement?: unknown): unknown;
}

export function createTaRuntime(): TaRuntime {
  const states: TaStateMap = new Map();

  const COLOR_CONSTANTS: Record<string, string> = {
    'color.green': '#089981',
    'color.red': '#F23645',
    'color.blue': '#2962FF',
    'color.orange': '#FF9800',
    'color.white': '#FFFFFF',
    'color.gray': '#787B86',
    'color.grey': '#787B86',
    'color.yellow': '#FDD835',
    'color.purple': '#9C27B0',
    'color.aqua': '#00BCD4',
    'color.black': '#000000',
    'color.teal': '#009688',
    'color.lime': '#4CAF50',
  };

  const STYLE_CONSTANTS: Record<string, string> = {
    'plot.style_line': 'line',
    'plot.style_histogram': 'histogram',
    'plot.style_area': 'area',
    'plot.style_circles': 'circles',
    'plot.style_stepline': 'stepline',
    'hline.style_solid': 'solid',
    'hline.style_dashed': 'dashed',
    'hline.style_dotted': 'dotted',
    'shape.triangleup': 'triangleup',
    'shape.triangledown': 'triangledown',
    'shape.circle': 'circle',
    'shape.cross': 'cross',
    'shape.diamond': 'diamond',
    'location.abovebar': 'abovebar',
    'location.belowbar': 'belowbar',
    'location.top': 'top',
    'location.bottom': 'bottom',
    'location.absolute': 'absolute',
  };

  function getState<T extends Record<string, unknown>>(
    key: string,
    init: () => T,
  ): T {
    let s = states.get(key) as T | undefined;
    if (!s) {
      s = init();
      states.set(key, s);
    }
    return s;
  }

  function toNum(v: unknown): number | null {
    if (v === null || v === undefined || typeof v === 'boolean') return null;
    if (typeof v === 'number') return Number.isFinite(v) ? v : null;
    return null;
  }

  function toIntLen(v: unknown, fallback = 1): number {
    const n = toNum(v);
    if (n === null) return fallback;
    const i = Math.floor(n);
    return i >= 1 ? i : 1;
  }

  function isNa(val: unknown): boolean {
    return (
      val === null ||
      val === undefined ||
      (typeof val === 'number' && !Number.isFinite(val))
    );
  }

  function nz(val: unknown, replacement: unknown = 0): unknown {
    return isNa(val) ? replacement : val;
  }

  function updateEmaState(
    state: { buf: number[]; prev: number | null },
    val: number | null,
    len: number,
  ): number | null {
    if (val === null) {
      return state.prev;
    }
    if (state.prev === null) {
      state.buf.push(val);
      if (state.buf.length < len) return null;
      let sum = 0;
      for (let i = 0; i < len; i++) sum += state.buf[i];
      state.prev = sum / len;
      return state.prev;
    }
    const alpha = 2 / (len + 1);
    state.prev = alpha * val + (1 - alpha) * state.prev;
    return state.prev;
  }

  function updateRollingWindow(
    buf: (number | null)[],
    val: number | null,
    len: number,
  ): number[] | null {
    buf.push(val);
    if (buf.length > len) buf.shift();
    if (buf.length < len) return null;
    const valid: number[] = [];
    for (let i = 0; i < buf.length; i++) {
      const x = buf[i];
      if (x === null) return null;
      valid.push(x);
    }
    return valid;
  }

  function callTa(
    callSiteKey: string,
    fnName: string,
    args: unknown[],
    bar: Bar,
  ): unknown {
    switch (fnName) {
      case 'sma': {
        const src = toNum(args[0]);
        const len = toIntLen(args[1], 14);
        const s = getState(callSiteKey, () => ({
          buf: [] as (number | null)[],
        }));
        const win = updateRollingWindow(s.buf, src, len);
        if (!win) return null;
        let sum = 0;
        for (let i = 0; i < win.length; i++) sum += win[i];
        return sum / len;
      }

      case 'ema': {
        const src = toNum(args[0]);
        const len = toIntLen(args[1], 14);
        const s = getState(callSiteKey, () => ({
          buf: [] as number[],
          prev: null as number | null,
        }));
        return updateEmaState(s, src, len);
      }

      case 'wma': {
        const src = toNum(args[0]);
        const len = toIntLen(args[1], 14);
        const s = getState(callSiteKey, () => ({
          buf: [] as (number | null)[],
        }));
        const win = updateRollingWindow(s.buf, src, len);
        if (!win) return null;
        let num = 0;
        let denom = 0;
        for (let i = 0; i < len; i++) {
          const weight = i + 1; // oldest gets 1, newest (len-1) gets len
          num += win[i] * weight;
          denom += weight;
        }
        return num / denom;
      }

      case 'rsi': {
        const src = toNum(args[0]);
        const len = toIntLen(args[1], 14);
        const s = getState(callSiteKey, () => ({
          prevSrc: null as number | null,
          gains: [] as number[],
          losses: [] as number[],
          avgGain: null as number | null,
          avgLoss: null as number | null,
        }));
        if (src === null) return null;
        if (s.prevSrc === null) {
          s.prevSrc = src;
          return null;
        }
        const diff = src - s.prevSrc;
        s.prevSrc = src;
        const g = diff > 0 ? diff : 0;
        const l = diff < 0 ? -diff : 0;
        if (s.avgGain === null || s.avgLoss === null) {
          s.gains.push(g);
          s.losses.push(l);
          if (s.gains.length < len) return null;
          let sumG = 0;
          let sumL = 0;
          for (let i = 0; i < len; i++) {
            sumG += s.gains[i];
            sumL += s.losses[i];
          }
          s.avgGain = sumG / len;
          s.avgLoss = sumL / len;
        } else {
          s.avgGain = (s.avgGain * (len - 1) + g) / len;
          s.avgLoss = (s.avgLoss * (len - 1) + l) / len;
        }
        if (s.avgLoss === 0) {
          return s.avgGain === 0 ? 50 : 100;
        }
        const rs = s.avgGain / s.avgLoss;
        return 100 - 100 / (1 + rs);
      }

      case 'macd': {
        const src = toNum(args[0]);
        const fastLen = toIntLen(args[1], 12);
        const slowLen = toIntLen(args[2], 26);
        const sigLen = toIntLen(args[3], 9);
        const s = getState(callSiteKey, () => ({
          fast: { buf: [] as number[], prev: null as number | null },
          slow: { buf: [] as number[], prev: null as number | null },
          sig: { buf: [] as number[], prev: null as number | null },
        }));
        const fastVal = updateEmaState(s.fast, src, fastLen);
        const slowVal = updateEmaState(s.slow, src, slowLen);
        const macdLine =
          fastVal !== null && slowVal !== null ? fastVal - slowVal : null;
        const sigLine = updateEmaState(s.sig, macdLine, sigLen);
        const hist =
          macdLine !== null && sigLine !== null ? macdLine - sigLine : null;
        return [macdLine, sigLine, hist];
      }

      case 'bb': {
        const src = toNum(args[0]);
        const len = toIntLen(args[1], 20);
        const mult = toNum(args[2]) ?? 2;
        const s = getState(callSiteKey, () => ({
          buf: [] as (number | null)[],
        }));
        const win = updateRollingWindow(s.buf, src, len);
        if (!win) return [null, null, null];
        let sum = 0;
        for (let i = 0; i < len; i++) sum += win[i];
        const mean = sum / len;
        let sqSum = 0;
        for (let i = 0; i < len; i++) {
          const d = win[i] - mean;
          sqSum += d * d;
        }
        const dev = Math.sqrt(sqSum / len);
        return [mean, mean + mult * dev, mean - mult * dev];
      }

      case 'atr': {
        const len = toIntLen(args[0], 14);
        const s = getState(callSiteKey, () => ({
          prevClose: null as number | null,
          trBuf: [] as number[],
          prevAtr: null as number | null,
        }));
        const tr =
          s.prevClose === null
            ? bar.high - bar.low
            : Math.max(
                bar.high - bar.low,
                Math.abs(bar.high - s.prevClose),
                Math.abs(bar.low - s.prevClose),
              );
        s.prevClose = bar.close;
        if (s.prevAtr === null) {
          s.trBuf.push(tr);
          if (s.trBuf.length < len) return null;
          let sum = 0;
          for (let i = 0; i < len; i++) sum += s.trBuf[i];
          s.prevAtr = sum / len;
          return s.prevAtr;
        }
        s.prevAtr = (s.prevAtr * (len - 1) + tr) / len;
        return s.prevAtr;
      }

      case 'highest': {
        const src = toNum(args[0]);
        const len = toIntLen(args[1], 14);
        const s = getState(callSiteKey, () => ({
          buf: [] as (number | null)[],
        }));
        const win = updateRollingWindow(s.buf, src, len);
        if (!win) return null;
        let maxVal = win[0];
        for (let i = 1; i < win.length; i++) {
          if (win[i] > maxVal) maxVal = win[i];
        }
        return maxVal;
      }

      case 'lowest': {
        const src = toNum(args[0]);
        const len = toIntLen(args[1], 14);
        const s = getState(callSiteKey, () => ({
          buf: [] as (number | null)[],
        }));
        const win = updateRollingWindow(s.buf, src, len);
        if (!win) return null;
        let minVal = win[0];
        for (let i = 1; i < win.length; i++) {
          if (win[i] < minVal) minVal = win[i];
        }
        return minVal;
      }

      case 'stdev': {
        const src = toNum(args[0]);
        const len = toIntLen(args[1], 14);
        const s = getState(callSiteKey, () => ({
          buf: [] as (number | null)[],
        }));
        const win = updateRollingWindow(s.buf, src, len);
        if (!win) return null;
        let sum = 0;
        for (let i = 0; i < len; i++) sum += win[i];
        const mean = sum / len;
        let sqSum = 0;
        for (let i = 0; i < len; i++) {
          const d = win[i] - mean;
          sqSum += d * d;
        }
        return Math.sqrt(sqSum / len);
      }

      case 'crossover': {
        const a = toNum(args[0]);
        const b = toNum(args[1]);
        const s = getState(callSiteKey, () => ({
          prevA: null as number | null,
          prevB: null as number | null,
        }));
        const crossed =
          s.prevA !== null &&
          s.prevB !== null &&
          a !== null &&
          b !== null &&
          s.prevA <= s.prevB &&
          a > b;
        s.prevA = a;
        s.prevB = b;
        return crossed;
      }

      case 'crossunder': {
        const a = toNum(args[0]);
        const b = toNum(args[1]);
        const s = getState(callSiteKey, () => ({
          prevA: null as number | null,
          prevB: null as number | null,
        }));
        const crossed =
          s.prevA !== null &&
          s.prevB !== null &&
          a !== null &&
          b !== null &&
          s.prevA >= s.prevB &&
          a < b;
        s.prevA = a;
        s.prevB = b;
        return crossed;
      }

      case 'change': {
        const src = toNum(args[0]);
        const len = toIntLen(args[1], 1);
        const s = getState(callSiteKey, () => ({
          buf: [] as (number | null)[],
        }));
        s.buf.push(src);
        if (s.buf.length > len + 1) s.buf.shift();
        if (s.buf.length <= len) return null;
        const cur = s.buf[s.buf.length - 1];
        const prev = s.buf[0];
        if (cur === null || prev === null) return null;
        return cur - prev;
      }

      case 'barssince': {
        const cond = Boolean(args[0]) && args[0] !== 0;
        const s = getState(callSiteKey, () => ({
          count: null as number | null,
        }));
        if (cond) {
          s.count = 0;
          return 0;
        }
        if (s.count !== null) {
          s.count += 1;
          return s.count;
        }
        return null;
      }

      default:
        return null;
    }
  }

  function callMath(fnName: string, args: unknown[]): number | null {
    const nums: number[] = [];
    for (let i = 0; i < args.length; i++) {
      const n = toNum(args[i]);
      if (n === null) return null;
      nums.push(n);
    }

    switch (fnName) {
      case 'abs':
        return nums.length > 0 ? Math.abs(nums[0]) : null;
      case 'max':
        return nums.length > 0 ? Math.max(...nums) : null;
      case 'min':
        return nums.length > 0 ? Math.min(...nums) : null;
      case 'round': {
        if (nums.length === 0) return null;
        if (nums.length === 1) return Math.round(nums[0]);
        const factor = Math.pow(10, Math.floor(nums[1]));
        return Math.round(nums[0] * factor) / factor;
      }
      case 'sqrt':
        return nums.length > 0 && nums[0] >= 0 ? Math.sqrt(nums[0]) : null;
      case 'log':
        return nums.length > 0 && nums[0] > 0 ? Math.log(nums[0]) : null;
      case 'pow':
        return nums.length >= 2 ? Math.pow(nums[0], nums[1]) : null;
      case 'avg': {
        if (nums.length === 0) return null;
        let sum = 0;
        for (let i = 0; i < nums.length; i++) sum += nums[i];
        return sum / nums.length;
      }
      default:
        return null;
    }
  }

  function parseHexRgb(
    colorStr: string,
  ): { r: number; g: number; b: number } | null {
    const s = colorStr.trim();
    if (s.startsWith('#')) {
      const hex = s.slice(1);
      if (hex.length === 3 || hex.length === 4) {
        return {
          r: parseInt(hex[0] + hex[0], 16),
          g: parseInt(hex[1] + hex[1], 16),
          b: parseInt(hex[2] + hex[2], 16),
        };
      }
      if (hex.length === 6 || hex.length === 8) {
        return {
          r: parseInt(hex.slice(0, 2), 16),
          g: parseInt(hex.slice(2, 4), 16),
          b: parseInt(hex.slice(4, 6), 16),
        };
      }
    }
    const m = /^rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/i.exec(s);
    if (m) {
      return { r: Number(m[1]), g: Number(m[2]), b: Number(m[3]) };
    }
    return null;
  }

  function callColor(fnName: string, args: unknown[]): string | null {
    if (fnName === 'new') {
      const base = typeof args[0] === 'string' ? args[0] : null;
      if (!base) return null;
      const transpRaw = toNum(args[1]);
      if (transpRaw === null) return base;
      const clamped = Math.max(0, Math.min(100, transpRaw));
      const alpha = Math.round((1 - clamped / 100) * 1000) / 1000;
      const rgb = parseHexRgb(base);
      if (!rgb) return base;
      return `rgba(${rgb.r},${rgb.g},${rgb.b},${alpha})`;
    }
    return null;
  }

  return {
    constants: {
      ...COLOR_CONSTANTS,
      ...STYLE_CONSTANTS,
    },
    callTa,
    callMath,
    callColor,
    isNa,
    nz,
  };
}
