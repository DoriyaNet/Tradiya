import type {
  Bar,
  BarCallback,
  IDatafeed,
  Interval,
  HistoryRequest,
  HistoryResponse,
  SymbolInfo,
  Ticker24h,
  TickerCallback,
} from '@tradiya/shared';
import { intervalToSeconds } from '@tradiya/shared';
import {
  findBuiltinSymbol,
  getBasePriceForSymbol,
  getPricescaleForSymbol,
  normalizeSymbolInput,
  roundPriceToScale,
  searchBuiltinSymbols,
  toSymbolInfo,
} from '../symbols';

export const DEFAULT_MOCK_MAX_BARS = 50_000;
const DEFAULT_TICK_INTERVAL_MS = 250;
const DEFAULT_TICKER_INTERVAL_MS = 1000;

export interface MockDatafeedOptions {
  /** Maximum historical bars generated per (symbol, interval). Default: 50,000 */
  maxBars?: number;
  /** Optional UTC epoch seconds anchor for deterministic testing */
  anchorTimeSec?: number;
  /** Intra-bar tick interval in milliseconds for subscribeBars. Default: 250 */
  tickIntervalMs?: number;
  /** Ticker update interval in milliseconds for subscribeTickers. Default: 1000 */
  tickerIntervalMs?: number;
}

/**
 * Deterministic 32-bit seeded PRNG (Mulberry32).
 */
export function createMulberry32(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * FNV-1a 32-bit hash for deriving deterministic seeds from (symbol, interval).
 */
function hashSeed(input: string): number {
  let hash = 0x811c9dc5;
  for (let i = 0; i < input.length; i++) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
}

/**
 * Box-Muller standard normal variate from uniform PRNG.
 */
function nextNormal(rng: () => number): number {
  const u1 = Math.max(1e-12, rng());
  const u2 = rng();
  return Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2);
}

/**
 * Aligns a UTC epoch second timestamp down to the nearest interval boundary.
 */
export function alignToIntervalBoundary(timeSec: number, interval: Interval): number {
  const step = intervalToSeconds(interval);
  return Math.floor(timeSec / step) * step;
}

/**
 * Binary search for the last index with bars[idx].time <= targetTime.
 */
function findLastIndexAtOrBefore(bars: readonly Bar[], targetTime: number): number {
  let lo = 0;
  let hi = bars.length - 1;
  let result = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >>> 1;
    if (bars[mid].time <= targetTime) {
      result = mid;
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }
  return result;
}

export class MockDatafeed implements IDatafeed {
  public readonly id = 'mock';

  private readonly maxBars: number;
  private readonly anchorTimeSec: number | undefined;
  private readonly tickIntervalMs: number;
  private readonly tickerIntervalMs: number;
  private readonly seriesCache = new Map<string, Bar[]>();

  constructor(options: MockDatafeedOptions = {}) {
    this.maxBars = Math.max(1, options.maxBars ?? DEFAULT_MOCK_MAX_BARS);
    this.anchorTimeSec = options.anchorTimeSec;
    this.tickIntervalMs = Math.max(20, options.tickIntervalMs ?? DEFAULT_TICK_INTERVAL_MS);
    this.tickerIntervalMs = Math.max(50, options.tickerIntervalMs ?? DEFAULT_TICKER_INTERVAL_MS);
  }

  public async getSymbols(query?: string): Promise<SymbolInfo[]> {
    return searchBuiltinSymbols(query, 'TRADIYA', 'mock');
  }

  public async resolveSymbol(symbol: string): Promise<SymbolInfo | null> {
    const entry = findBuiltinSymbol(symbol);
    if (entry) {
      return toSymbolInfo(entry, 'TRADIYA', 'mock');
    }

    const normalized = normalizeSymbolInput(symbol);
    if (!normalized) return null;

    return {
      symbol: normalized,
      ticker: normalized,
      name: `${normalized} (Mock)`,
      exchange: 'TRADIYA',
      type: 'mock',
      pricescale: getPricescaleForSymbol(normalized),
      minMove: 1,
    };
  }

  public async getBenchmarkBars(
    symbol: string,
    interval: Interval,
    count = DEFAULT_MOCK_MAX_BARS,
  ): Promise<Bar[]> {
    const safeCount = Math.floor(count);
    if (safeCount <= 0) {
      return [];
    }
    const normalized = normalizeSymbolInput(symbol);
    return this.generateHistoricalBars(normalized, interval, safeCount);
  }

  public async getHistory(req: HistoryRequest): Promise<HistoryResponse> {
    const symbol = normalizeSymbolInput(req.symbol);
    const bars = this.getOrGenerateSeries(symbol, req.interval);
    if (bars.length === 0) {
      return { bars: [], noMoreData: true };
    }

    const limit = Math.max(1, Math.min(req.limit ?? 500, this.maxBars));
    const endIdx =
      req.to !== undefined
        ? findLastIndexAtOrBefore(bars, req.to)
        : bars.length - 1;

    if (endIdx < 0) {
      return { bars: [], noMoreData: true };
    }

    const startIdx = Math.max(0, endIdx - limit + 1);
    const slice = bars.slice(startIdx, endIdx + 1).map((bar) => ({ ...bar }));

    return {
      bars: slice,
      noMoreData: startIdx === 0,
    };
  }

  public subscribeBars(
    symbol: string,
    interval: Interval,
    onBar: BarCallback,
  ): () => void {
    const normalized = normalizeSymbolInput(symbol);
    const series = this.getOrGenerateSeries(normalized, interval);
    const step = intervalToSeconds(interval);
    const pricescale = getPricescaleForSymbol(normalized);
    const minTick = 1 / pricescale;
    const rng = createMulberry32(
      hashSeed(`live:${normalized}:${interval}:${Math.floor(Date.now() / 1000)}`),
    );

    const lastHistBar = series[series.length - 1];
    let currentBar: Bar = lastHistBar
      ? { ...lastHistBar }
      : {
          time: alignToIntervalBoundary(Math.floor(Date.now() / 1000), interval),
          open: getBasePriceForSymbol(normalized),
          high: getBasePriceForSymbol(normalized),
          low: getBasePriceForSymbol(normalized),
          close: getBasePriceForSymbol(normalized),
          volume: 100,
        };

    // If wall-clock time has moved into a newer UTC bucket, roll over immediately
    const initialBucket = alignToIntervalBoundary(
      this.anchorTimeSec ?? Math.floor(Date.now() / 1000),
      interval,
    );
    if (initialBucket > currentBar.time) {
      currentBar = {
        time: initialBucket,
        open: currentBar.close,
        high: currentBar.close,
        low: currentBar.close,
        close: currentBar.close,
        volume: 0,
      };
      series.push({ ...currentBar });
      if (series.length > this.maxBars) series.shift();
    }

    const perTickSigma = 0.0012 * Math.sqrt(Math.max(1, step / 60));
    let active = true;

    const timer = setInterval(() => {
      if (!active) return;

      const nowSec = Math.floor(Date.now() / 1000);
      const bucketTime = alignToIntervalBoundary(nowSec, interval);

      if (bucketTime > currentBar.time) {
        // Persist finalized bar in series cache and roll over to new bar
        if (series.length > 0 && series[series.length - 1].time === currentBar.time) {
          series[series.length - 1] = { ...currentBar };
        }
        currentBar = {
          time: bucketTime,
          open: currentBar.close,
          high: currentBar.close,
          low: currentBar.close,
          close: currentBar.close,
          volume: 0,
        };
        series.push({ ...currentBar });
        if (series.length > this.maxBars) series.shift();
      }

      const delta = nextNormal(rng) * perTickSigma * currentBar.close;
      const nextClose = Math.max(
        minTick,
        roundPriceToScale(currentBar.close + delta, pricescale),
      );
      currentBar.close = nextClose;
      currentBar.high = Math.max(currentBar.high, nextClose);
      currentBar.low = Math.min(currentBar.low, nextClose);
      currentBar.volume = Number(
        (currentBar.volume + Math.abs(delta / Math.max(currentBar.open, minTick)) * 450 + rng() * 12).toFixed(4),
      );

      if (series.length > 0 && series[series.length - 1].time === currentBar.time) {
        series[series.length - 1] = { ...currentBar };
      }

      onBar({ ...currentBar });
    }, this.tickIntervalMs);

    return () => {
      active = false;
      clearInterval(timer);
    };
  }

  public async getTickers(symbols?: string[]): Promise<Ticker24h[]> {
    const targetSymbols =
      symbols && symbols.length > 0
        ? symbols
        : (await this.getSymbols()).map((s) => s.symbol);

    return targetSymbols.map((sym) => ({
      ...this.computeTicker24h(normalizeSymbolInput(sym)),
      symbol: sym,
    }));
  }

  public subscribeTickers(symbols: string[], onTicker: TickerCallback): () => void {
    const entries = symbols.map((raw) => ({ raw, norm: normalizeSymbolInput(raw) }));
    const pricesBySymbol = new Map<string, Ticker24h>();
    const rng = createMulberry32(
      hashSeed(`tickers:${entries.map((e) => e.norm).join(',')}`),
    );

    for (const { raw, norm } of entries) {
      pricesBySymbol.set(raw, { ...this.computeTicker24h(norm), symbol: raw });
    }

    let active = true;
    const timer = setInterval(() => {
      if (!active) return;

      for (const { raw, norm } of entries) {
        const prev = pricesBySymbol.get(raw);
        if (!prev) continue;
        const pricescale = getPricescaleForSymbol(norm);
        const minTick = 1 / pricescale;
        const open24h = prev.lastPrice - prev.priceChange;
        const shock = nextNormal(rng) * 0.0015 * prev.lastPrice;
        const lastPrice = Math.max(minTick, roundPriceToScale(prev.lastPrice + shock, pricescale));
        const priceChange = roundPriceToScale(lastPrice - open24h, pricescale);
        const priceChangePercent =
          open24h > 0 ? Number(((priceChange / open24h) * 100).toFixed(2)) : 0;

        const updated: Ticker24h = {
          symbol: raw,
          lastPrice,
          priceChange,
          priceChangePercent,
          high24h: Math.max(prev.high24h, lastPrice),
          low24h: Math.min(prev.low24h, lastPrice),
          volume24h: Number((prev.volume24h + rng() * 25).toFixed(2)),
        };

        pricesBySymbol.set(raw, updated);
        onTicker({ ...updated });
      }
    }, this.tickerIntervalMs);

    return () => {
      active = false;
      clearInterval(timer);
    };
  }

  private computeTicker24h(symbol: string): Ticker24h {
    const series1h = this.getOrGenerateSeries(symbol, '1h');
    const lookback = series1h.slice(-24);
    const pricescale = getPricescaleForSymbol(symbol);

    if (lookback.length === 0) {
      const base = getBasePriceForSymbol(symbol);
      return {
        symbol,
        lastPrice: base,
        priceChange: 0,
        priceChangePercent: 0,
        high24h: base,
        low24h: base,
        volume24h: 0,
      };
    }

    const open24h = lookback[0].open;
    const lastPrice = lookback[lookback.length - 1].close;
    let high24h = lookback[0].high;
    let low24h = lookback[0].low;
    let volume24h = 0;

    for (const bar of lookback) {
      if (bar.high > high24h) high24h = bar.high;
      if (bar.low < low24h) low24h = bar.low;
      volume24h += bar.volume;
    }

    const priceChange = roundPriceToScale(lastPrice - open24h, pricescale);
    const priceChangePercent =
      open24h > 0 ? Number(((priceChange / open24h) * 100).toFixed(2)) : 0;

    return {
      symbol,
      lastPrice,
      priceChange,
      priceChangePercent,
      high24h,
      low24h,
      volume24h: Number(volume24h.toFixed(2)),
    };
  }

  private getOrGenerateSeries(symbol: string, interval: Interval): Bar[] {
    const key = `${symbol}:${interval}`;
    const existing = this.seriesCache.get(key);
    if (existing) {
      return existing;
    }

    const generated = this.generateHistoricalBars(symbol, interval);
    this.seriesCache.set(key, generated);
    return generated;
  }

  private generateHistoricalBars(
    symbol: string,
    interval: Interval,
    count = this.maxBars,
  ): Bar[] {
    const step = intervalToSeconds(interval);
    const nowSec = this.anchorTimeSec ?? Math.floor(Date.now() / 1000);
    const latestBarTime = alignToIntervalBoundary(nowSec, interval);
    const startTime = latestBarTime - (count - 1) * step;

    const basePrice = getBasePriceForSymbol(symbol);
    const pricescale = getPricescaleForSymbol(symbol);
    const minTick = 1 / pricescale;
    const rng = createMulberry32(hashSeed(`hist:${symbol}:${interval}`));

    // Scale base hourly volatility (~0.68%) by sqrt(step / 3600)
    const timeScale = Math.sqrt(step / 3600);
    const baseSigma = 0.0068 * timeScale;
    const meanRevStrength = Math.min(0.03, 0.0018 * Math.sqrt(step / 60));

    // Initial log-price offset slightly away from basePrice for natural history
    const logBase = Math.log(basePrice);
    let logPrice = logBase + nextNormal(rng) * 0.12;
    let volState = baseSigma;

    // Multi-regime state machine: 1 (bull), -1 (bear), 0 (range)
    let regime: -1 | 0 | 1 = rng() > 0.5 ? 1 : -1;
    let regimeRemaining = 120 + Math.floor(rng() * 480);

    // Base volume calibrated inversely to price magnitude
    const baseVolume = Math.max(50, (250_000 / Math.max(basePrice, 0.01)) * Math.sqrt(step / 3600));

    const bars: Bar[] = new Array<Bar>(count);
    let prevClose = Math.max(minTick, roundPriceToScale(Math.exp(logPrice), pricescale));

    for (let i = 0; i < count; i++) {
      if (regimeRemaining <= 0) {
        const pick = rng();
        regime = pick < 0.38 ? 1 : pick < 0.76 ? -1 : 0;
        regimeRemaining = 100 + Math.floor(rng() * 650);
      }
      regimeRemaining--;

      const z = nextNormal(rng);

      // GARCH-inspired volatility clustering
      const shockFactor = Math.min(3.5, Math.abs(z));
      volState = 0.91 * volState + 0.09 * baseSigma * (0.65 + 0.75 * shockFactor);
      const clampedVol = Math.max(baseSigma * 0.35, Math.min(baseSigma * 4.2, volState));

      // Multi-frequency trend waves + regime drift + soft mean reversion around logBase
      const macroWave =
        Math.sin(i / 420 + (logBase % 6)) * 0.00035 +
        Math.cos(i / 95) * 0.0002;
      const regimeDrift = regime * baseSigma * 0.065;
      const meanReversion = (logBase - logPrice) * meanRevStrength;

      const logReturn =
        meanReversion + regimeDrift + macroWave * timeScale + clampedVol * z;
      logPrice += logReturn;

      // Prevent runaway drift beyond [0.18x, 4.5x] of basePrice
      const minLog = logBase - 1.7;
      const maxLog = logBase + 1.5;
      if (logPrice < minLog) logPrice = minLog + (minLog - logPrice) * 0.3;
      if (logPrice > maxLog) logPrice = maxLog - (logPrice - maxLog) * 0.3;

      const open = prevClose;
      const rawClose = Math.exp(logPrice);
      const close = Math.max(minTick, roundPriceToScale(rawClose, pricescale));

      // Realistic intra-bar wicks proportional to volatility
      const upperWickPct = Math.abs(nextNormal(rng)) * clampedVol * 0.65;
      const lowerWickPct = Math.abs(nextNormal(rng)) * clampedVol * 0.65;

      const bodyHigh = Math.max(open, close);
      const bodyLow = Math.min(open, close);

      const high = Math.max(
        bodyHigh,
        roundPriceToScale(bodyHigh * (1 + upperWickPct), pricescale),
      );
      const low = Math.max(
        minTick,
        Math.min(
          bodyLow,
          roundPriceToScale(bodyLow * (1 - lowerWickPct), pricescale),
        ),
      );

      // Volume correlated with candle range + occasional volume spikes
      const isSpike = rng() < 0.025;
      const spikeMult = isSpike ? 2.5 + rng() * 4.0 : 0.55 + rng() * 0.95;
      const rangeRatio = Math.abs(close - open) / Math.max(open, minTick);
      const volBoost = 1 + (rangeRatio / Math.max(clampedVol, 1e-6)) * 0.45;
      const volume = Math.round(baseVolume * spikeMult * volBoost * 10000) / 10000;

      bars[i] = {
        time: startTime + i * step,
        open,
        high,
        low,
        close,
        volume,
      };

      prevClose = close;
    }

    return bars;
  }
}
