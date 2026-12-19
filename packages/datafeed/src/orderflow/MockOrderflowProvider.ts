import type {
  Bar,
  HeatmapQuery,
  LiquidationByLeverage,
  LiquidationEvent,
  LiquidationEventsQuery,
  LiquidationHeatmapCell,
  LiquidationHeatmapColumn,
  LiquidationHeatmapMatrix,
  LiquidationMapBucket,
  LiquidationMapQuery,
  LiquidationMapSnapshot,
  LiquidationWindow,
  OrderbookDepthBand,
  OrderbookDepthQuery,
  OrderbookDepthSnapshot,
  OrderbookExchangeShare,
  OrderbookHeatmapCell,
  OrderbookHeatmapColumn,
  OrderbookHeatmapMatrix,
  OrderbookWall,
  OrderflowExchange,
  OrderflowExchangeHealth,
  OrderflowHeatmapInterval,
  OrderflowMarketType,
  OrderflowServerCapabilities,
  OrderflowStreamSub,
  OrderflowWsMessage,
} from '@tradiya/shared';
import {
  ALL_LIQUIDATION_WINDOWS,
  ALL_ORDERFLOW_EXCHANGES,
  ALL_ORDERFLOW_HEATMAP_INTERVALS,
  binIndexToPrice,
  heatmapIntervalToSeconds,
} from '@tradiya/shared';
import { createMulberry32 } from '../mock/MockDatafeed';
import {
  getBasePriceForSymbol,
  getPricescaleForSymbol,
  normalizeSymbolInput,
  roundPriceToScale,
} from '../symbols';
import type { IOrderflowProvider } from './IOrderflowProvider';

export interface MockOrderflowProviderOptions {
  /** Optional UTC epoch seconds anchor for deterministic testing */
  anchorTimeSec?: number;
  /** Stream emission interval in milliseconds. Default: 2500 */
  streamIntervalMs?: number;
}

const DEFAULT_STREAM_INTERVAL_MS = 2500;
const DEFAULT_BIN_COUNT = 140;
const MAX_HEATMAP_COLUMNS = 360;
const DEPTH_BAND_PCTS = [0.5, 1, 2, 5] as const;

const EXCHANGE_BASE_WEIGHTS: Record<OrderflowExchange, number> = {
  binance: 0.34,
  okx: 0.21,
  bybit: 0.2,
  bitget: 0.1,
  gate: 0.07,
  hyperliquid: 0.08,
};

const WINDOW_MULTIPLIERS: Record<LiquidationWindow, number> = {
  '12h': 0.7,
  '24h': 1.0,
  '3d': 1.65,
  '7d': 2.35,
  '30d': 3.4,
};

const MARKET_TYPE_MULTIPLIERS: Record<OrderflowMarketType, number> = {
  perp: 1.0,
  spot: 0.62,
  all: 1.45,
};

/**
 * FNV-1a 32-bit hash for deriving deterministic seeds from orderflow queries.
 */
function hashSeed(input: string): number {
  let hash = 0x811c9dc5;
  for (let i = 0; i < input.length; i++) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
}

function throwIfAborted(signal?: AbortSignal): void {
  if (signal?.aborted) {
    throw new DOMException('Aborted', 'AbortError');
  }
}

function resolveExchanges(exchanges?: readonly OrderflowExchange[]): OrderflowExchange[] {
  if (!exchanges || exchanges.length === 0) {
    return [...ALL_ORDERFLOW_EXCHANGES];
  }
  const seen = new Set<OrderflowExchange>();
  const result: OrderflowExchange[] = [];
  for (const ex of exchanges) {
    if (ALL_ORDERFLOW_EXCHANGES.includes(ex) && !seen.has(ex)) {
      seen.add(ex);
      result.push(ex);
    }
  }
  return result.length > 0 ? result : [...ALL_ORDERFLOW_EXCHANGES];
}

function computeNiceStep(price: number): number {
  const safe = Math.max(price, 1e-6);
  const mag = Math.pow(10, Math.floor(Math.log10(safe)));
  const norm = safe / mag;
  if (norm < 2) return mag * 0.02;
  if (norm < 5) return mag * 0.05;
  return mag * 0.1;
}

function roundUsd(value: number): number {
  return Math.round(value * 100) / 100;
}

function computePercentiles(values: number[]): { p95Usd: number; maxUsd: number } {
  if (values.length === 0) {
    return { p95Usd: 0, maxUsd: 0 };
  }
  values.sort((a, b) => a - b);
  const maxUsd = values[values.length - 1];
  const p95Idx = Math.min(values.length - 1, Math.floor(0.95 * (values.length - 1)));
  return { p95Usd: values[p95Idx], maxUsd };
}

function findLastBarAtOrBefore(bars: readonly Bar[], targetTime: number): number {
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

function buildColumnTimes(
  from: number,
  to: number,
  interval: OrderflowHeatmapInterval,
): { times: number[]; stepSec: number } {
  const baseStep = heatmapIntervalToSeconds(interval);
  const safeFrom = Math.min(from, to);
  const safeTo = Math.max(from, to);
  const alignedFrom = Math.floor(safeFrom / baseStep) * baseStep;
  const alignedTo = Math.max(alignedFrom, Math.floor(safeTo / baseStep) * baseStep);
  const rawCount = Math.floor((alignedTo - alignedFrom) / baseStep) + 1;
  const stride = rawCount > MAX_HEATMAP_COLUMNS ? Math.ceil(rawCount / MAX_HEATMAP_COLUMNS) : 1;
  const stepSec = baseStep * stride;

  const times: number[] = [];
  for (let t = alignedFrom; t <= alignedTo; t += stepSec) {
    times.push(t);
  }
  if (times.length === 0) {
    times.push(alignedFrom);
  }
  return { times, stepSec };
}

interface AnchorLevel {
  price: number;
  strength: number;
}

function extractSwingAnchors(
  bars: readonly Bar[],
  priceMin: number,
  priceMax: number,
  midPrice: number,
  rng: () => number,
): AnchorLevel[] {
  const anchors: AnchorLevel[] = [];

  if (bars.length >= 5) {
    for (let i = 2; i < bars.length - 2; i++) {
      const b = bars[i];
      if (
        b.high >= bars[i - 1].high &&
        b.high >= bars[i - 2].high &&
        b.high >= bars[i + 1].high &&
        b.high >= bars[i + 2].high &&
        b.high >= priceMin &&
        b.high <= priceMax
      ) {
        anchors.push({ price: b.high, strength: 0.75 + rng() * 0.65 });
      }
      if (
        b.low <= bars[i - 1].low &&
        b.low <= bars[i - 2].low &&
        b.low <= bars[i + 1].low &&
        b.low <= bars[i + 2].low &&
        b.low >= priceMin &&
        b.low <= priceMax
      ) {
        anchors.push({ price: b.low, strength: 0.75 + rng() * 0.65 });
      }
    }
  }

  // Add psychological round levels within [priceMin, priceMax]
  const roundStep = computeNiceStep(midPrice);
  const firstRound = Math.ceil(priceMin / roundStep) * roundStep;
  let count = 0;
  for (let p = firstRound; p <= priceMax && count < 18; p += roundStep, count++) {
    anchors.push({ price: p, strength: 0.6 + rng() * 0.6 });
  }

  // Ensure enough synthetic levels when bars are absent or sparse
  if (anchors.length < 10) {
    const span = priceMax - priceMin;
    for (let i = 0; i < 12; i++) {
      const frac = 0.08 + (i / 11) * 0.84;
      anchors.push({
        price: priceMin + span * frac,
        strength: 0.55 + rng() * 0.7,
      });
    }
  }

  return anchors;
}

export class MockOrderflowProvider implements IOrderflowProvider {
  public readonly id = 'mock';

  private readonly anchorTimeSec: number | undefined;
  private readonly streamIntervalMs: number;
  private readonly contextBars = new Map<string, Bar[]>();
  private readonly activeStreams = new Set<() => void>();

  constructor(options: MockOrderflowProviderOptions = {}) {
    this.anchorTimeSec = options.anchorTimeSec;
    this.streamIntervalMs = Math.max(
      25,
      options.streamIntervalMs ?? DEFAULT_STREAM_INTERVAL_MS,
    );
  }

  public setContextBars(symbol: string, bars: readonly Bar[]): void {
    const normalized = normalizeSymbolInput(symbol);
    if (!normalized) return;
    const sorted = bars
      .filter((b) => Number.isFinite(b.time) && Number.isFinite(b.close) && b.close > 0)
      .map((b) => ({ ...b }))
      .sort((a, b) => a.time - b.time);
    this.contextBars.set(normalized, sorted);
  }

  public async getCapabilities(): Promise<OrderflowServerCapabilities> {
    const serverTime = this.nowSec();
    const exchangeHealth: OrderflowExchangeHealth[] = ALL_ORDERFLOW_EXCHANGES.map(
      (exchange, idx) => ({
        exchange,
        online: true,
        marketTypes: exchange === 'hyperliquid' ? ['perp'] : ['perp', 'spot'],
        latencyMs: 14 + idx * 5,
        lastUpdateTs: serverTime,
      }),
    );

    return {
      version: '1.0.0-mock',
      serverTime,
      status: 'ok',
      supportedExchanges: [...ALL_ORDERFLOW_EXCHANGES],
      exchangeHealth,
      supportedIntervals: [...ALL_ORDERFLOW_HEATMAP_INTERVALS],
      supportedWindows: [...ALL_LIQUIDATION_WINDOWS],
      quota: {
        tier: 'mock',
        maxHistoryDays: 365,
        rpmLimit: 6000,
        maxConcurrentStreams: 16,
      },
    };
  }

  public async getOrderbookDepth(
    params: OrderbookDepthQuery,
  ): Promise<OrderbookDepthSnapshot> {
    const symbol = normalizeSymbolInput(params.symbol);
    const marketType: OrderflowMarketType = params.marketType ?? 'perp';
    const exchanges = resolveExchanges(params.exchanges);
    const timestamp = this.nowSec();
    const bars = this.contextBars.get(symbol) ?? [];
    const midPrice = this.resolveCurrentPrice(symbol, bars);
    const pricescale = getPricescaleForSymbol(symbol);
    const minUsd = params.minUsd ?? 0;

    const rng = createMulberry32(
      hashSeed(`depth:${symbol}:${marketType}:${exchanges.join(',')}`),
    );

    const exchangeScale = this.computeExchangeScale(exchanges);
    const marketScale = MARKET_TYPE_MULTIPLIERS[marketType];
    const baseDepthScale = this.computeSymbolLiquidityUsd(symbol) * exchangeScale * marketScale;

    let cumBid = 0;
    let cumAsk = 0;
    const bands: OrderbookDepthBand[] = DEPTH_BAND_PCTS.map((pct, idx) => {
      const incrementScale = idx === 0 ? 1.0 : idx === 1 ? 1.45 : idx === 2 ? 2.1 : 3.2;
      const bidInc = baseDepthScale * incrementScale * (0.75 + rng() * 0.55);
      const askInc = baseDepthScale * incrementScale * (0.75 + rng() * 0.55);
      cumBid += bidInc;
      cumAsk += askInc;
      const bidUsd = roundUsd(cumBid);
      const askUsd = roundUsd(cumAsk);
      const imbalance = Number(
        ((bidUsd - askUsd) / Math.max(1, bidUsd + askUsd)).toFixed(4),
      );
      return { pct, bidUsd, askUsd, imbalance };
    });

    const totalBid = bands[bands.length - 1].bidUsd;
    const totalAsk = bands[bands.length - 1].askUsd;

    const rawShares = exchanges.map((exchange) => {
      const w = EXCHANGE_BASE_WEIGHTS[exchange] * (0.85 + rng() * 0.3);
      const bidBias = 0.85 + rng() * 0.3;
      const askBias = 0.85 + rng() * 0.3;
      return { exchange, w, bidBias, askBias };
    });
    const sumW = rawShares.reduce((acc, s) => acc + s.w, 0) || 1;
    const byExchange: OrderbookExchangeShare[] = rawShares.map((s) => {
      const ratio = s.w / sumW;
      const bidUsd = roundUsd(totalBid * ratio * s.bidBias);
      const askUsd = roundUsd(totalAsk * ratio * s.askBias);
      return {
        exchange: s.exchange,
        bidUsd,
        askUsd,
        totalUsd: roundUsd(bidUsd + askUsd),
        sharePct: 0,
      };
    });
    const grandTotal = byExchange.reduce((acc, e) => acc + e.totalUsd, 0) || 1;
    for (const entry of byExchange) {
      entry.sharePct = Number(((entry.totalUsd / grandTotal) * 100).toFixed(2));
    }

    // Generate resting walls near support/resistance and round levels
    const rangeMin = midPrice * 0.94;
    const rangeMax = midPrice * 1.06;
    const anchors = extractSwingAnchors(bars, rangeMin, rangeMax, midPrice, rng);
    const walls: OrderbookWall[] = [];
    const wallCandidates = anchors.slice(0, 14);

    for (let i = 0; i < wallCandidates.length; i++) {
      const anchor = wallCandidates[i];
      const rawPrice = roundPriceToScale(anchor.price, pricescale);
      if (Math.abs(rawPrice - midPrice) / midPrice < 0.0012) {
        continue;
      }
      const side: 'bid' | 'ask' = rawPrice < midPrice ? 'bid' : 'ask';
      const exchange = exchanges[Math.floor(rng() * exchanges.length)];
      const usd = roundUsd(
        baseDepthScale * (0.18 + anchor.strength * 0.42) * (0.7 + rng() * 0.8),
      );
      if (usd < minUsd) continue;

      const distancePct = Number(
        ((Math.abs(rawPrice - midPrice) / midPrice) * 100).toFixed(3),
      );
      walls.push({
        id: `wall-${symbol}-${side}-${i}`,
        price: rawPrice,
        side,
        usd,
        exchange,
        persistenceSec: Math.round(120 + rng() * 3600),
        distancePct,
        updatedAt: timestamp,
      });
    }

    walls.sort((a, b) => b.usd - a.usd);

    // Synthesize live depth profile levels around midPrice for right-edge depth rendering
    const levelCount = Math.max(
      10,
      Math.min(160, Math.round(params.levels ?? 40)),
    );
    const spanHalf = midPrice * 0.05;
    const priceStep = (spanHalf * 2) / (levelCount * 2);
    const bids: [number, number][] = [];
    const asks: [number, number][] = [];
    const wallMap = new Map<number, number>();
    for (const w of walls) {
      const bucket = Math.round((w.price - midPrice) / priceStep);
      wallMap.set(bucket, (wallMap.get(bucket) ?? 0) + w.usd);
    }

    for (let i = 1; i <= levelCount; i++) {
      const decay = Math.exp(-i * 0.045);
      const bidPrice = roundPriceToScale(midPrice - i * priceStep, pricescale);
      const askPrice = roundPriceToScale(midPrice + i * priceStep, pricescale);
      const bidUsd = roundUsd(
        baseDepthScale * 0.09 * decay * (0.65 + rng() * 0.85) + (wallMap.get(-i) ?? 0),
      );
      const askUsd = roundUsd(
        baseDepthScale * 0.09 * decay * (0.65 + rng() * 0.85) + (wallMap.get(i) ?? 0),
      );
      if (bidPrice > 0 && bidUsd > 0) bids.push([bidPrice, bidUsd]);
      if (askPrice > 0 && askUsd > 0) asks.push([askPrice, askUsd]);
    }

    return {
      symbol,
      marketType,
      exchanges,
      midPrice,
      timestamp,
      priceStep,
      bands,
      byExchange,
      walls,
      bids,
      asks,
    };
  }

  public async getOrderbookHeatmap(
    params: HeatmapQuery,
    signal?: AbortSignal,
  ): Promise<OrderbookHeatmapMatrix> {
    throwIfAborted(signal);

    const symbol = normalizeSymbolInput(params.symbol);
    const marketType: OrderflowMarketType = params.marketType ?? 'perp';
    const exchanges = resolveExchanges(params.exchanges);
    const minUsd = params.minUsd ?? 0;
    const bars = this.contextBars.get(symbol) ?? [];
    const { times, stepSec } = buildColumnTimes(params.from, params.to, params.interval);
    const binCount =
      params.maxPriceBins !== undefined && Number.isFinite(params.maxPriceBins)
        ? Math.max(60, Math.min(600, Math.round(params.maxPriceBins)))
        : DEFAULT_BIN_COUNT;

    const { priceMin, priceMax } = this.resolvePriceRange(
      symbol,
      bars,
      times[0],
      times[times.length - 1],
      params.priceMin,
      params.priceMax,
    );
    const priceStep = (priceMax - priceMin) / binCount;

    const rng = createMulberry32(
      hashSeed(
        `ob_hm:${symbol}:${params.interval}:${marketType}:${exchanges.join(',')}`,
      ),
    );

    const midPrice = (priceMin + priceMax) / 2;
    const anchors = extractSwingAnchors(bars, priceMin, priceMax, midPrice, rng);
    const scaleUsd =
      this.computeSymbolLiquidityUsd(symbol) *
      0.22 *
      this.computeExchangeScale(exchanges) *
      MARKET_TYPE_MULTIPLIERS[marketType];

    const bidGrid = new Float64Array(binCount);
    const askGrid = new Float64Array(binCount);

    const firstTime = times[0];
    let currentPrice = this.resolvePriceAtTime(symbol, bars, firstTime, midPrice, rng);

    // Seed initial resting liquidity bands around anchors
    for (const anchor of anchors) {
      const centerBin = Math.floor((anchor.price - priceMin) / priceStep);
      const amount = scaleUsd * anchor.strength * (0.65 + rng() * 0.7);
      for (let offset = -1; offset <= 1; offset++) {
        const idx = centerBin + offset;
        if (idx < 0 || idx >= binCount) continue;
        const weight = offset === 0 ? 1 : 0.38;
        const binPrice = binIndexToPrice(priceMin, priceStep, idx) + priceStep * 0.5;
        if (binPrice < currentPrice) {
          bidGrid[idx] += amount * weight;
        } else if (binPrice > currentPrice) {
          askGrid[idx] += amount * weight;
        }
      }
    }

    const columns: OrderbookHeatmapColumn[] = [];
    const emittedValues: number[] = [];

    for (let colIdx = 0; colIdx < times.length; colIdx++) {
      throwIfAborted(signal);

      const colTime = times[colIdx];
      const prevColTime = colIdx > 0 ? times[colIdx - 1] : colTime - stepSec;
      currentPrice = this.resolvePriceAtTime(symbol, bars, colTime, currentPrice, rng);

      // Find swept price band from context candles in (prevColTime, colTime]
      let sweepLow = Number.POSITIVE_INFINITY;
      let sweepHigh = Number.NEGATIVE_INFINITY;
      if (bars.length > 0) {
        const startIdx = Math.max(0, findLastBarAtOrBefore(bars, prevColTime));
        const endIdx = findLastBarAtOrBefore(bars, colTime);
        for (let b = startIdx; b <= endIdx; b++) {
          const inWindow =
            colIdx === 0
              ? bars[b].time <= colTime && bars[b].time >= prevColTime
              : bars[b].time <= colTime && bars[b].time > prevColTime;
          if (inWindow) {
            if (bars[b].low < sweepLow) sweepLow = bars[b].low;
            if (bars[b].high > sweepHigh) sweepHigh = bars[b].high;
          }
        }
      }

      // Apply sweep clearance where price pierced resting liquidity, and natural decay/replenish
      for (let binIdx = 0; binIdx < binCount; binIdx++) {
        const binLow = binIndexToPrice(priceMin, priceStep, binIdx);
        const binHigh = binLow + priceStep;
        const binMid = binLow + priceStep * 0.5;

        const pierced =
          Number.isFinite(sweepLow) &&
          Number.isFinite(sweepHigh) &&
          binHigh >= sweepLow &&
          binLow <= sweepHigh;

        if (pierced) {
          bidGrid[binIdx] *= 0.06;
          askGrid[binIdx] *= 0.06;
        } else {
          bidGrid[binIdx] *= 0.94;
          askGrid[binIdx] *= 0.94;
        }

        // Enforce strict side separation around currentPrice
        if (binMid >= currentPrice) {
          bidGrid[binIdx] *= 0.05;
        }
        if (binMid <= currentPrice) {
          askGrid[binIdx] *= 0.05;
        }
      }

      // Replenish near-spread and anchor resting orders away from swept zone
      for (let a = 0; a < anchors.length; a++) {
        const anchor = anchors[a];
        const centerBin = Math.floor((anchor.price - priceMin) / priceStep);
        if (centerBin < 0 || centerBin >= binCount) continue;
        const binMid = binIndexToPrice(priceMin, priceStep, centerBin) + priceStep * 0.5;
        const pierced =
          Number.isFinite(sweepLow) &&
          Number.isFinite(sweepHigh) &&
          anchor.price >= sweepLow &&
          anchor.price <= sweepHigh;
        if (pierced) continue;

        const replenish = scaleUsd * anchor.strength * (0.04 + rng() * 0.08);
        if (binMid < currentPrice * 0.999) {
          bidGrid[centerBin] += replenish;
        } else if (binMid > currentPrice * 1.001) {
          askGrid[centerBin] += replenish;
        }
      }

      // Ambient near-book liquidity around currentPrice
      const curBin = Math.floor((currentPrice - priceMin) / priceStep);
      for (let d = 1; d <= 10; d++) {
        const decay = Math.exp(-d * 0.22);
        const bidIdx = curBin - d;
        const askIdx = curBin + d;
        if (bidIdx >= 0 && bidIdx < binCount) {
          bidGrid[bidIdx] = Math.max(
            bidGrid[bidIdx],
            scaleUsd * decay * (0.45 + rng() * 0.5),
          );
        }
        if (askIdx >= 0 && askIdx < binCount) {
          askGrid[askIdx] = Math.max(
            askGrid[askIdx],
            scaleUsd * decay * (0.45 + rng() * 0.5),
          );
        }
      }

      const bids: OrderbookHeatmapCell[] = [];
      const asks: OrderbookHeatmapCell[] = [];
      const threshold = Math.max(minUsd, scaleUsd * 0.03);

      for (let binIdx = 0; binIdx < binCount; binIdx++) {
        const bidVal = roundUsd(bidGrid[binIdx]);
        if (bidVal >= threshold) {
          bids.push([binIdx, bidVal]);
          emittedValues.push(bidVal);
        }
        const askVal = roundUsd(askGrid[binIdx]);
        if (askVal >= threshold) {
          asks.push([binIdx, askVal]);
          emittedValues.push(askVal);
        }
      }

      columns.push({ time: colTime, bids, asks });
    }

    const { p95Usd, maxUsd } = computePercentiles(emittedValues);

    return {
      symbol,
      marketType,
      exchanges,
      interval: params.interval,
      from: params.from,
      to: params.to,
      priceMin,
      priceMax,
      priceStep,
      binCount,
      p95Usd,
      maxUsd,
      columns,
    };
  }

  public async getLiquidationHeatmap(
    params: HeatmapQuery,
    signal?: AbortSignal,
  ): Promise<LiquidationHeatmapMatrix> {
    throwIfAborted(signal);

    const symbol = normalizeSymbolInput(params.symbol);
    const window: LiquidationWindow = params.window ?? '24h';
    const exchanges = resolveExchanges(params.exchanges);
    const minUsd = params.minUsd ?? 0;
    const bars = this.contextBars.get(symbol) ?? [];
    const { times, stepSec } = buildColumnTimes(params.from, params.to, params.interval);
    const binCount =
      params.maxPriceBins !== undefined && Number.isFinite(params.maxPriceBins)
        ? Math.max(60, Math.min(600, Math.round(params.maxPriceBins)))
        : DEFAULT_BIN_COUNT;

    const { priceMin, priceMax } = this.resolvePriceRange(
      symbol,
      bars,
      times[0],
      times[times.length - 1],
      params.priceMin,
      params.priceMax,
    );
    const priceStep = (priceMax - priceMin) / binCount;

    const rng = createMulberry32(
      hashSeed(`liq_hm:${symbol}:${params.interval}:${window}:${exchanges.join(',')}`),
    );

    const midPrice = (priceMin + priceMax) / 2;
    const scaleUsd =
      this.computeSymbolLiquidityUsd(symbol) *
      0.32 *
      this.computeExchangeScale(exchanges) *
      WINDOW_MULTIPLIERS[window];

    const longGrid = new Float64Array(binCount);
    const shortGrid = new Float64Array(binCount);

    let currentPrice = this.resolvePriceAtTime(symbol, bars, times[0], midPrice, rng);
    const anchors = extractSwingAnchors(bars, priceMin, priceMax, midPrice, rng);

    // Seed initial liquidation clusters around leverage offsets from anchors
    const levOffsets = [0.01, 0.02, 0.04];
    for (const anchor of anchors) {
      for (const offsetPct of levOffsets) {
        const longTarget = anchor.price * (1 - offsetPct);
        const shortTarget = anchor.price * (1 + offsetPct);
        const longBin = Math.floor((longTarget - priceMin) / priceStep);
        const shortBin = Math.floor((shortTarget - priceMin) / priceStep);
        const amt = scaleUsd * anchor.strength * (0.06 + rng() * 0.08);

        if (longBin >= 0 && longBin < binCount && longTarget < currentPrice) {
          longGrid[longBin] += amt;
        }
        if (shortBin >= 0 && shortBin < binCount && shortTarget > currentPrice) {
          shortGrid[shortBin] += amt;
        }
      }
    }

    const columns: LiquidationHeatmapColumn[] = [];
    const emittedValues: number[] = [];

    for (let colIdx = 0; colIdx < times.length; colIdx++) {
      throwIfAborted(signal);

      const colTime = times[colIdx];
      const prevColTime = colIdx > 0 ? times[colIdx - 1] : colTime - stepSec;
      currentPrice = this.resolvePriceAtTime(symbol, bars, colTime, currentPrice, rng);

      let sweepLow = Number.POSITIVE_INFINITY;
      let sweepHigh = Number.NEGATIVE_INFINITY;
      if (bars.length > 0) {
        const startIdx = Math.max(0, findLastBarAtOrBefore(bars, prevColTime));
        const endIdx = findLastBarAtOrBefore(bars, colTime);
        for (let b = startIdx; b <= endIdx; b++) {
          const inWindow =
            colIdx === 0
              ? bars[b].time <= colTime && bars[b].time >= prevColTime
              : bars[b].time <= colTime && bars[b].time > prevColTime;
          if (inWindow) {
            if (bars[b].low < sweepLow) sweepLow = bars[b].low;
            if (bars[b].high > sweepHigh) sweepHigh = bars[b].high;
          }
        }
      }

      for (let binIdx = 0; binIdx < binCount; binIdx++) {
        const binLow = binIndexToPrice(priceMin, priceStep, binIdx);
        const binHigh = binLow + priceStep;
        const binMid = binLow + priceStep * 0.5;
        const pierced =
          Number.isFinite(sweepLow) &&
          Number.isFinite(sweepHigh) &&
          binHigh >= sweepLow &&
          binLow <= sweepHigh;

        if (pierced) {
          longGrid[binIdx] *= 0.05;
          shortGrid[binIdx] *= 0.05;
        } else {
          longGrid[binIdx] *= 0.988;
          shortGrid[binIdx] *= 0.988;
        }

        if (binMid >= currentPrice) {
          longGrid[binIdx] *= 0.04;
        }
        if (binMid <= currentPrice) {
          shortGrid[binIdx] *= 0.04;
        }
      }

      // Accumulate new leveraged entries around currentPrice
      for (const pct of [0.012, 0.022, 0.045, 0.085]) {
        const longBin = Math.floor((currentPrice * (1 - pct) - priceMin) / priceStep);
        const shortBin = Math.floor((currentPrice * (1 + pct) - priceMin) / priceStep);
        const weight = pct <= 0.025 ? 0.14 : 0.08;
        if (longBin >= 0 && longBin < binCount) {
          longGrid[longBin] += scaleUsd * weight * (0.5 + rng());
        }
        if (shortBin >= 0 && shortBin < binCount) {
          shortGrid[shortBin] += scaleUsd * weight * (0.5 + rng());
        }
      }

      const longCells: LiquidationHeatmapCell[] = [];
      const shortCells: LiquidationHeatmapCell[] = [];
      const threshold = Math.max(minUsd, scaleUsd * 0.025);

      for (let binIdx = 0; binIdx < binCount; binIdx++) {
        const lVal = roundUsd(longGrid[binIdx]);
        if (lVal >= threshold) {
          longCells.push([binIdx, lVal]);
          emittedValues.push(lVal);
        }
        const sVal = roundUsd(shortGrid[binIdx]);
        if (sVal >= threshold) {
          shortCells.push([binIdx, sVal]);
          emittedValues.push(sVal);
        }
      }

      columns.push({ time: colTime, longCells, shortCells });
    }

    const { p95Usd, maxUsd } = computePercentiles(emittedValues);

    return {
      symbol,
      window,
      exchanges,
      interval: params.interval,
      from: params.from,
      to: params.to,
      priceMin,
      priceMax,
      priceStep,
      binCount,
      p95Usd,
      maxUsd,
      columns,
    };
  }

  public async getLiquidationMap(
    params: LiquidationMapQuery,
    signal?: AbortSignal,
  ): Promise<LiquidationMapSnapshot> {
    throwIfAborted(signal);

    const symbol = normalizeSymbolInput(params.symbol);
    const window = params.window ?? '24h';
    const exchanges = resolveExchanges(params.exchanges);
    const timestamp = this.nowSec();
    const bars = this.contextBars.get(symbol) ?? [];
    const currentPrice = this.resolveCurrentPrice(symbol, bars);

    const priceMin =
      params.priceMin !== undefined && Number.isFinite(params.priceMin) && params.priceMin > 0
        ? params.priceMin
        : currentPrice * 0.88;
    const rawMax =
      params.priceMax !== undefined && Number.isFinite(params.priceMax)
        ? params.priceMax
        : currentPrice * 1.12;
    const priceMax = rawMax > priceMin ? rawMax : priceMin * 1.1;

    const bucketCount = 120;
    const priceStep = (priceMax - priceMin) / bucketCount;
    const rng = createMulberry32(
      hashSeed(`liq_map:${symbol}:${window}:${exchanges.join(',')}`),
    );

    const scaleUsd =
      this.computeSymbolLiquidityUsd(symbol) *
      0.55 *
      this.computeExchangeScale(exchanges) *
      WINDOW_MULTIPLIERS[window];

    const anchors = extractSwingAnchors(bars, priceMin, priceMax, currentPrice, rng);
    const buckets: LiquidationMapBucket[] = [];

    for (let i = 0; i < bucketCount; i++) {
      throwIfAborted(signal);

      const price = binIndexToPrice(priceMin, priceStep, i) + priceStep * 0.5;
      const distPct = Math.abs(price - currentPrice) / Math.max(currentPrice, 1e-8);

      // Boost near swing anchors
      let anchorBoost = 1;
      for (const a of anchors) {
        const d = Math.abs(price - a.price) / Math.max(currentPrice, 1e-8);
        if (d < 0.008) {
          anchorBoost += a.strength * (1 - d / 0.008) * 0.85;
        }
      }

      const noise = 0.65 + rng() * 0.7;
      const lev = this.computeLeverageBreakdown(distPct, scaleUsd * anchorBoost * noise);

      if (price < currentPrice) {
        const longUsd = roundUsd(
          lev.x5 + lev.x10 + lev.x25 + lev.x50 + lev.x100,
        );
        buckets.push({
          price: roundPriceToScale(price, getPricescaleForSymbol(symbol) * 10),
          longUsd,
          shortUsd: 0,
          longByLeverage: lev,
          shortByLeverage: { x5: 0, x10: 0, x25: 0, x50: 0, x100: 0 },
          cumLongUsd: 0,
          cumShortUsd: 0,
        });
      } else if (price > currentPrice) {
        const shortUsd = roundUsd(
          lev.x5 + lev.x10 + lev.x25 + lev.x50 + lev.x100,
        );
        buckets.push({
          price: roundPriceToScale(price, getPricescaleForSymbol(symbol) * 10),
          longUsd: 0,
          shortUsd,
          longByLeverage: { x5: 0, x10: 0, x25: 0, x50: 0, x100: 0 },
          shortByLeverage: lev,
          cumLongUsd: 0,
          cumShortUsd: 0,
        });
      } else {
        buckets.push({
          price: roundPriceToScale(price, getPricescaleForSymbol(symbol) * 10),
          longUsd: 0,
          shortUsd: 0,
          longByLeverage: { x5: 0, x10: 0, x25: 0, x50: 0, x100: 0 },
          shortByLeverage: { x5: 0, x10: 0, x25: 0, x50: 0, x100: 0 },
          cumLongUsd: 0,
          cumShortUsd: 0,
        });
      }
    }

    // Accumulate cumLongUsd downward from currentPrice, and cumShortUsd upward from currentPrice
    let runningLong = 0;
    for (let i = buckets.length - 1; i >= 0; i--) {
      if (buckets[i].price < currentPrice) {
        runningLong = roundUsd(runningLong + buckets[i].longUsd);
        buckets[i].cumLongUsd = runningLong;
      }
    }

    let runningShort = 0;
    for (let i = 0; i < buckets.length; i++) {
      if (buckets[i].price > currentPrice) {
        runningShort = roundUsd(runningShort + buckets[i].shortUsd);
        buckets[i].cumShortUsd = runningShort;
      }
    }

    return {
      symbol,
      window,
      exchanges,
      currentPrice,
      timestamp,
      priceStep,
      totalLongUsd: roundUsd(runningLong),
      totalShortUsd: roundUsd(runningShort),
      buckets,
    };
  }

  public async getLiquidationEvents(
    params: LiquidationEventsQuery,
  ): Promise<LiquidationEvent[]> {
    const symbol = normalizeSymbolInput(params.symbol);
    const exchanges = resolveExchanges(params.exchanges);
    const now = this.nowSec();
    const to = params.to ?? now;
    const from = params.from ?? to - 24 * 3600;
    const minUsd = params.minUsd ?? 0;
    const limit = Math.max(1, params.limit ?? 100);

    const bars = this.contextBars.get(symbol) ?? [];
    const pricescale = getPricescaleForSymbol(symbol);
    const baseLiqUsd = this.computeSymbolLiquidityUsd(symbol) * 0.08;
    const rng = createMulberry32(
      hashSeed(`liq_events:${symbol}:${from}:${to}:${exchanges.join(',')}`),
    );

    const events: LiquidationEvent[] = [];
    const relevantBars = bars.filter((b) => b.time >= from && b.time <= to);

    if (relevantBars.length > 0) {
      const ranges = relevantBars.map((b) => (b.high - b.low) / Math.max(b.open, 1e-8));
      const sortedRanges = [...ranges].sort((a, b) => a - b);
      const threshold = sortedRanges[Math.floor(sortedRanges.length * 0.65)] ?? 0;

      for (let i = 0; i < relevantBars.length; i++) {
        const bar = relevantBars[i];
        const relRange = ranges[i];
        if (relRange < threshold && rng() > 0.12) {
          continue;
        }

        const lowerWick = Math.min(bar.open, bar.close) - bar.low;
        const upperWick = bar.high - Math.max(bar.open, bar.close);
        const burstCount = relRange > threshold * 1.5 ? 3 : 1;

        for (let k = 0; k < burstCount; k++) {
          const isLong =
            bar.close < bar.open
              ? lowerWick >= upperWick * 0.5 || rng() > 0.25
              : lowerWick > upperWick * 1.25;
          const side: 'long' | 'short' = isLong ? 'long' : 'short';
          const price = roundPriceToScale(
            side === 'long'
              ? bar.low + (Math.min(bar.open, bar.close) - bar.low) * rng()
              : Math.max(bar.open, bar.close) +
                  (bar.high - Math.max(bar.open, bar.close)) * rng(),
            pricescale,
          );
          const usd = roundUsd(
            baseLiqUsd * (0.4 + rng() * 3.2) * (1 + relRange * 35),
          );
          if (usd < minUsd) continue;

          const exchange = exchanges[Math.floor(rng() * exchanges.length)];
          const eventTime = Math.min(to, bar.time + Math.floor(rng() * 55));

          events.push({
            id: `liq-${symbol}-${bar.time}-${i}-${k}`,
            symbol,
            exchange,
            side,
            price,
            usd,
            quantity: Number((usd / Math.max(price, 1e-8)).toFixed(4)),
            time: eventTime,
          });
        }
      }
    } else {
      const basePrice = getBasePriceForSymbol(symbol);
      const count = Math.min(limit * 2, 48);
      const span = Math.max(60, to - from);

      for (let i = 0; i < count; i++) {
        const side: 'long' | 'short' = rng() > 0.5 ? 'long' : 'short';
        const offset = (rng() - 0.5) * 0.05;
        const price = roundPriceToScale(basePrice * (1 + offset), pricescale);
        const usd = roundUsd(baseLiqUsd * (0.45 + rng() * 3.5));
        if (usd < minUsd) continue;

        const exchange = exchanges[Math.floor(rng() * exchanges.length)];
        const time = Math.floor(from + rng() * span);
        events.push({
          id: `liq-${symbol}-syn-${i}`,
          symbol,
          exchange,
          side,
          price,
          usd,
          quantity: Number((usd / Math.max(price, 1e-8)).toFixed(4)),
          time,
        });
      }
    }

    events.sort((a, b) => b.time - a.time || b.usd - a.usd);
    return events.slice(0, limit);
  }

  public subscribeStream(
    subscriptions: OrderflowStreamSub[],
    onMessage: (msg: OrderflowWsMessage) => void,
  ): () => void {
    if (subscriptions.length === 0) {
      return () => {};
    }

    const rng = createMulberry32(
      hashSeed(
        `stream:${subscriptions.map((s) => `${s.channel}:${s.symbol}:${s.interval ?? ''}`).join('|')}`,
      ),
    );

    let tick = 0;
    let active = true;
    const baseTime = this.nowSec();

    const timer = setInterval(() => {
      if (!active) return;
      tick += 1;

      for (const sub of subscriptions) {
        if (!active) return;
        const symbol = normalizeSymbolInput(sub.symbol);
        const exchanges = resolveExchanges(sub.exchanges);
        const bars = this.contextBars.get(symbol) ?? [];
        const currentPrice = this.resolveCurrentPrice(symbol, bars);
        const pricescale = getPricescaleForSymbol(symbol);
        const interval = sub.interval ?? '1m';
        const intervalSec = heatmapIntervalToSeconds(interval);
        const colTime =
          Math.floor((baseTime + tick * Math.max(1, Math.floor(this.streamIntervalMs / 1000))) /
            intervalSec) * intervalSec;

        if (sub.channel === 'ob_depth') {
          void this.getOrderbookDepth({
            symbol,
            marketType: sub.marketType ?? 'perp',
            exchanges,
            minUsd: sub.minUsd,
          }).then((snapshot) => {
            if (!active) return;
            const jitter = 1 + (rng() - 0.5) * 0.0012;
            onMessage({
              type: 'ob_depth',
              symbol,
              data: {
                ...snapshot,
                midPrice: roundPriceToScale(snapshot.midPrice * jitter, pricescale),
                timestamp: baseTime + tick,
              },
            });
          });
        } else if (sub.channel === 'ob_heatmap_col') {
          const binCount = DEFAULT_BIN_COUNT;
          const priceMin = currentPrice * 0.94;
          const priceMax = currentPrice * 1.06;
          const priceStep = (priceMax - priceMin) / binCount;
          const curBin = Math.floor((currentPrice - priceMin) / priceStep);
          const scaleUsd =
            this.computeSymbolLiquidityUsd(symbol) *
            0.2 *
            this.computeExchangeScale(exchanges);
          const bids: OrderbookHeatmapCell[] = [];
          const asks: OrderbookHeatmapCell[] = [];

          for (let d = 1; d <= 12; d++) {
            const bIdx = curBin - d;
            const aIdx = curBin + d;
            const decay = Math.exp(-d * 0.18);
            if (bIdx >= 0 && bIdx < binCount) {
              const usd = roundUsd(scaleUsd * decay * (0.5 + rng()));
              if (usd >= (sub.minUsd ?? 0)) bids.push([bIdx, usd]);
            }
            if (aIdx >= 0 && aIdx < binCount) {
              const usd = roundUsd(scaleUsd * decay * (0.5 + rng()));
              if (usd >= (sub.minUsd ?? 0)) asks.push([aIdx, usd]);
            }
          }

          onMessage({
            type: 'ob_heatmap_col',
            symbol,
            interval,
            priceMin,
            priceStep,
            binCount,
            column: { time: colTime, bids, asks },
          });
        } else if (sub.channel === 'liq_heatmap_col') {
          const binCount = DEFAULT_BIN_COUNT;
          const priceMin = currentPrice * 0.92;
          const priceMax = currentPrice * 1.08;
          const priceStep = (priceMax - priceMin) / binCount;
          const scaleUsd =
            this.computeSymbolLiquidityUsd(symbol) *
            0.28 *
            this.computeExchangeScale(exchanges) *
            WINDOW_MULTIPLIERS[sub.window ?? '24h'];

          const longCells: LiquidationHeatmapCell[] = [];
          const shortCells: LiquidationHeatmapCell[] = [];
          for (const pct of [0.012, 0.025, 0.048]) {
            const lIdx = Math.floor((currentPrice * (1 - pct) - priceMin) / priceStep);
            const sIdx = Math.floor((currentPrice * (1 + pct) - priceMin) / priceStep);
            if (lIdx >= 0 && lIdx < binCount) {
              const usd = roundUsd(scaleUsd * (0.4 + rng()));
              if (usd >= (sub.minUsd ?? 0)) longCells.push([lIdx, usd]);
            }
            if (sIdx >= 0 && sIdx < binCount) {
              const usd = roundUsd(scaleUsd * (0.4 + rng()));
              if (usd >= (sub.minUsd ?? 0)) shortCells.push([sIdx, usd]);
            }
          }

          onMessage({
            type: 'liq_heatmap_col',
            symbol,
            interval,
            window: sub.window ?? '24h',
            priceMin,
            priceStep,
            binCount,
            column: { time: colTime, longCells, shortCells },
          });
        } else if (sub.channel === 'liq_event') {
          // Emit periodic liquidation bursts
          if (tick % 2 === 1 || rng() < 0.65) {
            const side: 'long' | 'short' = rng() > 0.5 ? 'long' : 'short';
            const dist = 0.002 + rng() * 0.008;
            const price = roundPriceToScale(
              side === 'long' ? currentPrice * (1 - dist) : currentPrice * (1 + dist),
              pricescale,
            );
            const usd = roundUsd(
              Math.max(sub.minUsd ?? 0, this.computeSymbolLiquidityUsd(symbol) * (0.04 + rng() * 0.16)),
            );
            const exchange = exchanges[Math.floor(rng() * exchanges.length)];
            onMessage({
              type: 'liq_event',
              symbol,
              data: {
                id: `liq-live-${symbol}-${tick}`,
                symbol,
                exchange,
                side,
                price,
                usd,
                quantity: Number((usd / Math.max(price, 1e-8)).toFixed(4)),
                time: baseTime + tick,
              },
            });
          }
        }
      }
    }, this.streamIntervalMs);

    const cleanup = (): void => {
      active = false;
      clearInterval(timer);
      this.activeStreams.delete(cleanup);
    };

    this.activeStreams.add(cleanup);
    return cleanup;
  }

  public dispose(): void {
    for (const cleanup of [...this.activeStreams]) {
      cleanup();
    }
    this.activeStreams.clear();
    this.contextBars.clear();
  }

  private nowSec(): number {
    return this.anchorTimeSec ?? Math.floor(Date.now() / 1000);
  }

  private resolveCurrentPrice(symbol: string, bars: readonly Bar[]): number {
    if (bars.length > 0) {
      return bars[bars.length - 1].close;
    }
    return getBasePriceForSymbol(symbol);
  }

  private resolvePriceAtTime(
    symbol: string,
    bars: readonly Bar[],
    timeSec: number,
    fallbackPrice: number,
    rng: () => number,
  ): number {
    if (bars.length > 0) {
      const idx = findLastBarAtOrBefore(bars, timeSec);
      if (idx >= 0) return bars[idx].close;
      return bars[0].open;
    }
    const base = getBasePriceForSymbol(symbol);
    const drift = (rng() - 0.5) * 0.004 * base;
    const meanRev = (base - fallbackPrice) * 0.08;
    return Math.max(base * 0.85, Math.min(base * 1.15, fallbackPrice + drift + meanRev));
  }

  private resolvePriceRange(
    symbol: string,
    bars: readonly Bar[],
    from: number,
    to: number,
    explicitMin?: number,
    explicitMax?: number,
  ): { priceMin: number; priceMax: number } {
    if (
      explicitMin !== undefined &&
      explicitMax !== undefined &&
      Number.isFinite(explicitMin) &&
      Number.isFinite(explicitMax) &&
      explicitMax > explicitMin
    ) {
      return { priceMin: explicitMin, priceMax: explicitMax };
    }

    const base = this.resolveCurrentPrice(symbol, bars);
    let minLow = Number.POSITIVE_INFINITY;
    let maxHigh = Number.NEGATIVE_INFINITY;

    const slice = bars.filter((b) => b.time >= from && b.time <= to);
    const source = slice.length > 0 ? slice : bars;

    for (const bar of source) {
      if (bar.low < minLow) minLow = bar.low;
      if (bar.high > maxHigh) maxHigh = bar.high;
    }

    if (!Number.isFinite(minLow) || !Number.isFinite(maxHigh) || maxHigh <= minLow) {
      minLow = base * 0.95;
      maxHigh = base * 1.05;
    }

    const span = Math.max(maxHigh - minLow, base * 0.03);
    const defaultMin = Math.max(1e-8, minLow - span * 0.16);
    const defaultMax = maxHigh + span * 0.16;

    const priceMin =
      explicitMin !== undefined && Number.isFinite(explicitMin)
        ? explicitMin
        : defaultMin;
    const priceMax =
      explicitMax !== undefined && Number.isFinite(explicitMax) && explicitMax > priceMin
        ? explicitMax
        : Math.max(priceMin * 1.02, defaultMax);

    return { priceMin, priceMax };
  }

  private computeExchangeScale(exchanges: readonly OrderflowExchange[]): number {
    let sum = 0;
    for (const ex of exchanges) {
      sum += EXCHANGE_BASE_WEIGHTS[ex] ?? 0.1;
    }
    return Math.max(0.08, sum);
  }

  private computeSymbolLiquidityUsd(symbol: string): number {
    if (symbol.startsWith('BTC')) return 12_000_000;
    if (symbol.startsWith('ETH')) return 6_500_000;
    if (symbol.startsWith('SOL')) return 2_400_000;
    return 900_000;
  }

  private computeLeverageBreakdown(
    distPct: number,
    scale: number,
  ): LiquidationByLeverage {
    // Higher leverage clusters closer to currentPrice
    const gauss = (center: number, width: number): number => {
      const z = (distPct - center) / width;
      return Math.exp(-0.5 * z * z);
    };

    const x100 = roundUsd(scale * 1.45 * gauss(0.009, 0.006));
    const x50 = roundUsd(scale * 1.25 * gauss(0.019, 0.01));
    const x25 = roundUsd(scale * 1.0 * gauss(0.038, 0.018));
    const x10 = roundUsd(scale * 0.75 * gauss(0.075, 0.032));
    const x5 = roundUsd(scale * 0.55 * gauss(0.115, 0.045));

    return { x5, x10, x25, x50, x100 };
  }
}
