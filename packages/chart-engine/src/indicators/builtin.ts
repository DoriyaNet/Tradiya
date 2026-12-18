import type {
  BuiltinIndicatorType,
  ChartTheme,
  IndicatorComputeResult,
  IndicatorConfig,
  PlotFill,
  PlotHLine,
  PlotSeries,
} from '@tradiya/shared';
import type { ColumnarBarStore } from '../model/ColumnarBarStore';

type PriceSource = 'close' | 'open' | 'high' | 'low' | 'hl2' | 'hlc3' | 'ohlc4';

function getSourceArray(store: ColumnarBarStore, source: string = 'close'): Float64Array {
  const len = store.length;
  switch (source as PriceSource) {
    case 'open':
      return store.opens.subarray(0, len);
    case 'high':
      return store.highs.subarray(0, len);
    case 'low':
      return store.lows.subarray(0, len);
    case 'hl2': {
      const out = new Float64Array(len);
      for (let i = 0; i < len; i++) {
        out[i] = (store.highs[i] + store.lows[i]) * 0.5;
      }
      return out;
    }
    case 'hlc3': {
      const out = new Float64Array(len);
      for (let i = 0; i < len; i++) {
        out[i] = (store.highs[i] + store.lows[i] + store.closes[i]) / 3;
      }
      return out;
    }
    case 'ohlc4': {
      const out = new Float64Array(len);
      for (let i = 0; i < len; i++) {
        out[i] =
          (store.opens[i] + store.highs[i] + store.lows[i] + store.closes[i]) * 0.25;
      }
      return out;
    }
    case 'close':
    default:
      return store.closes.subarray(0, len);
  }
}

function numParam(
  params: Record<string, number | string | boolean>,
  key: string,
  fallback: number,
): number {
  const v = params[key];
  return typeof v === 'number' && Number.isFinite(v) ? v : fallback;
}

function strParam(
  params: Record<string, number | string | boolean>,
  key: string,
  fallback: string,
): string {
  const v = params[key];
  return typeof v === 'string' ? v : fallback;
}

function lastValidValue(values: (number | null)[]): number | null {
  for (let i = values.length - 1; i >= 0; i--) {
    if (values[i] !== null) return values[i];
  }
  return null;
}

export function computeSMA(values: ArrayLike<number>, period: number): (number | null)[] {
  const len = values.length;
  const p = Math.max(1, Math.floor(period));
  const out: (number | null)[] = new Array(len).fill(null);
  if (len < p) return out;

  let sum = 0;
  for (let i = 0; i < len; i++) {
    sum += values[i];
    if (i >= p) {
      sum -= values[i - p];
    }
    if (i >= p - 1) {
      out[i] = sum / p;
    }
  }
  return out;
}

export function computeEMA(values: ArrayLike<number>, period: number): (number | null)[] {
  const len = values.length;
  const p = Math.max(1, Math.floor(period));
  const out: (number | null)[] = new Array(len).fill(null);
  if (len < p) return out;

  let sum = 0;
  for (let i = 0; i < p; i++) {
    sum += values[i];
  }
  let ema = sum / p;
  out[p - 1] = ema;

  const k = 2 / (p + 1);
  for (let i = p; i < len; i++) {
    ema = values[i] * k + ema * (1 - k);
    out[i] = ema;
  }
  return out;
}

function computeEMANullable(values: (number | null)[], period: number): (number | null)[] {
  const len = values.length;
  const p = Math.max(1, Math.floor(period));
  const out: (number | null)[] = new Array(len).fill(null);

  let count = 0;
  let sum = 0;
  let seeded = false;
  let ema = 0;
  const k = 2 / (p + 1);

  for (let i = 0; i < len; i++) {
    const v = values[i];
    if (v === null) continue;
    if (!seeded) {
      sum += v;
      count++;
      if (count === p) {
        ema = sum / p;
        out[i] = ema;
        seeded = true;
      }
    } else {
      ema = v * k + ema * (1 - k);
      out[i] = ema;
    }
  }
  return out;
}

export function computeWMA(values: ArrayLike<number>, period: number): (number | null)[] {
  const len = values.length;
  const p = Math.max(1, Math.floor(period));
  const out: (number | null)[] = new Array(len).fill(null);
  if (len < p) return out;

  const denom = (p * (p + 1)) / 2;
  for (let i = p - 1; i < len; i++) {
    let weightedSum = 0;
    for (let j = 0; j < p; j++) {
      weightedSum += values[i - j] * (p - j);
    }
    out[i] = weightedSum / denom;
  }
  return out;
}

function buildResult(
  config: IndicatorConfig,
  plots: PlotSeries[],
  hlines: PlotHLine[] = [],
  fills: PlotFill[] = [],
): IndicatorComputeResult {
  return {
    id: config.id,
    name: config.name,
    pane: config.pane,
    plots,
    hlines,
    shapes: [],
    fills,
    bgcolors: [],
    lastValues: plots.map((pl) => ({
      title: pl.title,
      value: lastValidValue(pl.values),
      color: pl.color,
    })),
  };
}

export function computeBuiltinIndicator(
  config: IndicatorConfig,
  store: ColumnarBarStore,
  theme?: ChartTheme,
): IndicatorComputeResult {
  const type = config.type as BuiltinIndicatorType;
  const len = store.length;
  const colors = config.colors ?? {};
  const upColor = theme?.upColor ?? '#089981';
  const downColor = theme?.downColor ?? '#F23645';

  switch (type) {
    case 'MA': {
      const period = numParam(config.params, 'period', 20);
      const source = strParam(config.params, 'source', 'close');
      const src = getSourceArray(store, source);
      const vals = computeSMA(src, period);
      const color = colors.line ?? colors.primary ?? '#2962FF';
      return buildResult(config, [
        {
          id: `${config.id}_ma`,
          title: `MA(${period})`,
          values: vals,
          color,
          lineWidth: 1.5,
          style: 'line',
        },
      ]);
    }

    case 'EMA': {
      const period = numParam(config.params, 'period', 20);
      const source = strParam(config.params, 'source', 'close');
      const src = getSourceArray(store, source);
      const vals = computeEMA(src, period);
      const color = colors.line ?? colors.primary ?? '#FF9800';
      return buildResult(config, [
        {
          id: `${config.id}_ema`,
          title: `EMA(${period})`,
          values: vals,
          color,
          lineWidth: 1.5,
          style: 'line',
        },
      ]);
    }

    case 'WMA': {
      const period = numParam(config.params, 'period', 20);
      const source = strParam(config.params, 'source', 'close');
      const src = getSourceArray(store, source);
      const vals = computeWMA(src, period);
      const color = colors.line ?? colors.primary ?? '#AB47BC';
      return buildResult(config, [
        {
          id: `${config.id}_wma`,
          title: `WMA(${period})`,
          values: vals,
          color,
          lineWidth: 1.5,
          style: 'line',
        },
      ]);
    }

    case 'BOLL': {
      const period = Math.max(1, Math.floor(numParam(config.params, 'period', 20)));
      const mult = numParam(config.params, 'mult', 2);
      const source = strParam(config.params, 'source', 'close');
      const src = getSourceArray(store, source);

      const basis: (number | null)[] = new Array(len).fill(null);
      const upper: (number | null)[] = new Array(len).fill(null);
      const lower: (number | null)[] = new Array(len).fill(null);

      for (let i = period - 1; i < len; i++) {
        let sum = 0;
        for (let j = i - period + 1; j <= i; j++) {
          sum += src[j];
        }
        const mean = sum / period;
        let sqSum = 0;
        for (let j = i - period + 1; j <= i; j++) {
          const diff = src[j] - mean;
          sqSum += diff * diff;
        }
        const std = Math.sqrt(sqSum / period);
        basis[i] = mean;
        upper[i] = mean + mult * std;
        lower[i] = mean - mult * std;
      }

      const upperId = `${config.id}_upper`;
      const lowerId = `${config.id}_lower`;
      const upperColor = colors.upper ?? '#2962FF';
      const basisColor = colors.basis ?? '#FF6D00';
      const lowerColor = colors.lower ?? '#2962FF';

      return buildResult(
        config,
        [
          {
            id: upperId,
            title: 'Upper',
            values: upper,
            color: upperColor,
            lineWidth: 1.2,
            style: 'line',
          },
          {
            id: `${config.id}_basis`,
            title: 'Basis',
            values: basis,
            color: basisColor,
            lineWidth: 1.2,
            style: 'line',
          },
          {
            id: lowerId,
            title: 'Lower',
            values: lower,
            color: lowerColor,
            lineWidth: 1.2,
            style: 'line',
          },
        ],
        [],
        [
          {
            id: `${config.id}_fill`,
            plot1Id: upperId,
            plot2Id: lowerId,
            color: colors.fill ?? upperColor,
            opacity: 0.08,
          },
        ],
      );
    }

    case 'VWAP': {
      const sessionReset = config.params.session !== false;
      const vwap: (number | null)[] = new Array(len).fill(null);
      let cumPV = 0;
      let cumV = 0;
      let currentDay = -1;

      for (let i = 0; i < len; i++) {
        const day = Math.floor(store.times[i] / 86400);
        if (sessionReset && day !== currentDay) {
          cumPV = 0;
          cumV = 0;
          currentDay = day;
        }
        const tp = (store.highs[i] + store.lows[i] + store.closes[i]) / 3;
        const vol = store.volumes[i];
        cumPV += tp * vol;
        cumV += vol;
        vwap[i] = cumV > 0 ? cumPV / cumV : tp;
      }

      return buildResult(config, [
        {
          id: `${config.id}_vwap`,
          title: 'VWAP',
          values: vwap,
          color: colors.line ?? '#E91E63',
          lineWidth: 1.5,
          style: 'line',
        },
      ]);
    }

    case 'SAR': {
      const start = numParam(config.params, 'start', 0.02);
      const inc = numParam(config.params, 'inc', 0.02);
      const maxAf = numParam(config.params, 'max', 0.2);

      const sarVals: (number | null)[] = new Array(len).fill(null);
      if (len >= 2) {
        let uptrend = store.closes[1] >= store.closes[0];
        let af = start;
        let ep = uptrend ? Math.max(store.highs[0], store.highs[1]) : Math.min(store.lows[0], store.lows[1]);
        let sar = uptrend ? store.lows[0] : store.highs[0];
        sarVals[1] = sar;

        for (let i = 2; i < len; i++) {
          let nextSar = sar + af * (ep - sar);
          if (uptrend) {
            nextSar = Math.min(nextSar, store.lows[i - 1], store.lows[i - 2]);
            if (store.lows[i] < nextSar) {
              uptrend = false;
              nextSar = ep;
              ep = store.lows[i];
              af = start;
            } else if (store.highs[i] > ep) {
              ep = store.highs[i];
              af = Math.min(maxAf, af + inc);
            }
          } else {
            nextSar = Math.max(nextSar, store.highs[i - 1], store.highs[i - 2]);
            if (store.highs[i] > nextSar) {
              uptrend = true;
              nextSar = ep;
              ep = store.highs[i];
              af = start;
            } else if (store.lows[i] < ep) {
              ep = store.lows[i];
              af = Math.min(maxAf, af + inc);
            }
          }
          sar = nextSar;
          sarVals[i] = sar;
        }
      }

      return buildResult(config, [
        {
          id: `${config.id}_sar`,
          title: 'SAR',
          values: sarVals,
          color: colors.dots ?? '#2962FF',
          lineWidth: 2,
          style: 'circles',
        },
      ]);
    }

    case 'VOL': {
      const maPeriod = Math.max(1, Math.floor(numParam(config.params, 'maPeriod', 5)));
      const vols: (number | null)[] = new Array(len);
      const barColors: (string | null)[] = new Array(len);
      const rawVols = store.volumes.subarray(0, len);

      for (let i = 0; i < len; i++) {
        vols[i] = rawVols[i];
        barColors[i] = store.closes[i] >= store.opens[i] ? upColor : downColor;
      }
      const volMa = computeSMA(rawVols, maPeriod);

      return buildResult(config, [
        {
          id: `${config.id}_vol`,
          title: 'VOL',
          values: vols,
          color: upColor,
          colors: barColors,
          lineWidth: 1,
          style: 'histogram',
        },
        {
          id: `${config.id}_vol_ma`,
          title: `MA(${maPeriod})`,
          values: volMa,
          color: colors.ma ?? '#FF9800',
          lineWidth: 1.2,
          style: 'line',
        },
      ]);
    }

    case 'MACD': {
      const fast = Math.max(1, Math.floor(numParam(config.params, 'fast', 12)));
      const slow = Math.max(1, Math.floor(numParam(config.params, 'slow', 26)));
      const signalPeriod = Math.max(1, Math.floor(numParam(config.params, 'signal', 9)));
      const src = getSourceArray(store, strParam(config.params, 'source', 'close'));

      const fastEma = computeEMA(src, fast);
      const slowEma = computeEMA(src, slow);

      const macdLine: (number | null)[] = new Array(len).fill(null);
      for (let i = 0; i < len; i++) {
        const f = fastEma[i];
        const s = slowEma[i];
        if (f !== null && s !== null) {
          macdLine[i] = f - s;
        }
      }

      const signalLine = computeEMANullable(macdLine, signalPeriod);
      const hist: (number | null)[] = new Array(len).fill(null);
      const histColors: (string | null)[] = new Array(len).fill(null);

      let prevHist: number | null = null;
      for (let i = 0; i < len; i++) {
        const m = macdLine[i];
        const s = signalLine[i];
        if (m !== null && s !== null) {
          const h = m - s;
          hist[i] = h;
          if (h >= 0) {
            histColors[i] = prevHist === null || h >= prevHist ? '#26A69A' : '#B2DFDB';
          } else {
            histColors[i] = prevHist === null || h <= prevHist ? '#EF5350' : '#FFCDD2';
          }
          prevHist = h;
        }
      }

      return buildResult(
        config,
        [
          {
            id: `${config.id}_hist`,
            title: 'Hist',
            values: hist,
            color: '#26A69A',
            colors: histColors,
            lineWidth: 1,
            style: 'histogram',
          },
          {
            id: `${config.id}_macd`,
            title: 'MACD',
            values: macdLine,
            color: colors.macd ?? '#2962FF',
            lineWidth: 1.5,
            style: 'line',
          },
          {
            id: `${config.id}_signal`,
            title: 'Signal',
            values: signalLine,
            color: colors.signal ?? '#FF6D00',
            lineWidth: 1.5,
            style: 'line',
          },
        ],
        [
          {
            id: `${config.id}_zero`,
            price: 0,
            color: 'rgba(138,147,165,0.45)',
            lineStyle: 'dashed',
            lineWidth: 1,
          },
        ],
      );
    }

    case 'RSI': {
      const period = Math.max(1, Math.floor(numParam(config.params, 'period', 14)));
      const src = getSourceArray(store, strParam(config.params, 'source', 'close'));
      const rsi: (number | null)[] = new Array(len).fill(null);

      if (len > period) {
        let gainSum = 0;
        let lossSum = 0;
        for (let i = 1; i <= period; i++) {
          const diff = src[i] - src[i - 1];
          if (diff >= 0) gainSum += diff;
          else lossSum -= diff;
        }
        let avgGain = gainSum / period;
        let avgLoss = lossSum / period;
        rsi[period] = avgLoss === 0 ? (avgGain === 0 ? 50 : 100) : 100 - 100 / (1 + avgGain / avgLoss);

        for (let i = period + 1; i < len; i++) {
          const diff = src[i] - src[i - 1];
          const gain = diff > 0 ? diff : 0;
          const loss = diff < 0 ? -diff : 0;
          avgGain = (avgGain * (period - 1) + gain) / period;
          avgLoss = (avgLoss * (period - 1) + loss) / period;
          rsi[i] = avgLoss === 0 ? (avgGain === 0 ? 50 : 100) : 100 - 100 / (1 + avgGain / avgLoss);
        }
      }

      return buildResult(
        config,
        [
          {
            id: `${config.id}_rsi`,
            title: `RSI(${period})`,
            values: rsi,
            color: colors.line ?? '#7E57C2',
            lineWidth: 1.5,
            style: 'line',
          },
        ],
        [
          {
            id: `${config.id}_ob`,
            price: 70,
            title: '70',
            color: 'rgba(242,54,69,0.55)',
            lineStyle: 'dashed',
            lineWidth: 1,
          },
          {
            id: `${config.id}_os`,
            price: 30,
            title: '30',
            color: 'rgba(8,153,129,0.55)',
            lineStyle: 'dashed',
            lineWidth: 1,
          },
        ],
      );
    }

    case 'KDJ': {
      const n = Math.max(1, Math.floor(numParam(config.params, 'n', 9)));
      const m1 = Math.max(1, Math.floor(numParam(config.params, 'm1', 3)));
      const m2 = Math.max(1, Math.floor(numParam(config.params, 'm2', 3)));

      const kVals: (number | null)[] = new Array(len).fill(null);
      const dVals: (number | null)[] = new Array(len).fill(null);
      const jVals: (number | null)[] = new Array(len).fill(null);

      let prevK = 50;
      let prevD = 50;

      for (let i = n - 1; i < len; i++) {
        let llv = Infinity;
        let hhv = -Infinity;
        for (let j = i - n + 1; j <= i; j++) {
          if (store.lows[j] < llv) llv = store.lows[j];
          if (store.highs[j] > hhv) hhv = store.highs[j];
        }
        const rsv = hhv === llv ? 50 : ((store.closes[i] - llv) / (hhv - llv)) * 100;
        const k = (1 / m1) * rsv + ((m1 - 1) / m1) * prevK;
        const d = (1 / m2) * k + ((m2 - 1) / m2) * prevD;
        const jVal = 3 * k - 2 * d;

        kVals[i] = k;
        dVals[i] = d;
        jVals[i] = jVal;
        prevK = k;
        prevD = d;
      }

      return buildResult(config, [
        {
          id: `${config.id}_k`,
          title: 'K',
          values: kVals,
          color: colors.k ?? '#2962FF',
          lineWidth: 1.4,
          style: 'line',
        },
        {
          id: `${config.id}_d`,
          title: 'D',
          values: dVals,
          color: colors.d ?? '#FF9800',
          lineWidth: 1.4,
          style: 'line',
        },
        {
          id: `${config.id}_j`,
          title: 'J',
          values: jVals,
          color: colors.j ?? '#E91E63',
          lineWidth: 1.4,
          style: 'line',
        },
      ]);
    }

    case 'ATR': {
      const period = Math.max(1, Math.floor(numParam(config.params, 'period', 14)));
      const atr: (number | null)[] = new Array(len).fill(null);

      if (len >= period) {
        const tr = new Float64Array(len);
        tr[0] = store.highs[0] - store.lows[0];
        for (let i = 1; i < len; i++) {
          const hl = store.highs[i] - store.lows[i];
          const hc = Math.abs(store.highs[i] - store.closes[i - 1]);
          const lc = Math.abs(store.lows[i] - store.closes[i - 1]);
          tr[i] = Math.max(hl, hc, lc);
        }

        let sum = 0;
        for (let i = 0; i < period; i++) {
          sum += tr[i];
        }
        let prevAtr = sum / period;
        atr[period - 1] = prevAtr;

        for (let i = period; i < len; i++) {
          prevAtr = (prevAtr * (period - 1) + tr[i]) / period;
          atr[i] = prevAtr;
        }
      }

      return buildResult(config, [
        {
          id: `${config.id}_atr`,
          title: `ATR(${period})`,
          values: atr,
          color: colors.line ?? '#EF5350',
          lineWidth: 1.5,
          style: 'line',
        },
      ]);
    }

    case 'OBV': {
      const obv: (number | null)[] = new Array(len).fill(null);
      if (len > 0) {
        let acc = store.volumes[0];
        obv[0] = acc;
        for (let i = 1; i < len; i++) {
          if (store.closes[i] > store.closes[i - 1]) {
            acc += store.volumes[i];
          } else if (store.closes[i] < store.closes[i - 1]) {
            acc -= store.volumes[i];
          }
          obv[i] = acc;
        }
      }

      return buildResult(config, [
        {
          id: `${config.id}_obv`,
          title: 'OBV',
          values: obv,
          color: colors.line ?? '#26A69A',
          lineWidth: 1.5,
          style: 'line',
        },
      ]);
    }
  }
}
