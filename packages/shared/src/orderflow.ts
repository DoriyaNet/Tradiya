import type { Interval } from './types.js';

export type OrderflowExchange =
  | 'binance'
  | 'okx'
  | 'bybit'
  | 'bitget'
  | 'gate'
  | 'hyperliquid';

export const ALL_ORDERFLOW_EXCHANGES: readonly OrderflowExchange[] = [
  'binance',
  'okx',
  'bybit',
  'bitget',
  'gate',
  'hyperliquid',
] as const;

export type OrderflowMarketType = 'perp' | 'spot' | 'all';

export type LiquidationWindow = '12h' | '24h' | '3d' | '7d' | '30d';

export const ALL_LIQUIDATION_WINDOWS: readonly LiquidationWindow[] = [
  '12h',
  '24h',
  '3d',
  '7d',
  '30d',
] as const;

export type OrderflowHeatmapInterval = '1m' | '5m' | '15m' | '1h';

export const ALL_ORDERFLOW_HEATMAP_INTERVALS: readonly OrderflowHeatmapInterval[] = [
  '1m',
  '5m',
  '15m',
  '1h',
] as const;

export type OrderflowSourceMode = 'off' | 'mock' | 'server';

export interface OrderflowExchangeHealth {
  exchange: OrderflowExchange;
  online: boolean;
  marketTypes: OrderflowMarketType[];
  latencyMs?: number;
  lastUpdateTs?: number;
  message?: string;
}

export interface OrderflowTierQuota {
  tier: string;
  maxHistoryDays: number;
  rpmLimit: number;
  maxConcurrentStreams?: number;
}

export interface OrderflowServerCapabilities {
  version: string;
  serverTime: number;
  status: 'ok' | 'degraded';
  supportedExchanges: OrderflowExchange[];
  exchangeHealth: OrderflowExchangeHealth[];
  supportedSymbols?: string[];
  supportedIntervals: OrderflowHeatmapInterval[];
  supportedWindows: LiquidationWindow[];
  quota?: OrderflowTierQuota;
}

export interface OrderbookDepthBand {
  pct: number;
  bidUsd: number;
  askUsd: number;
  imbalance: number;
}

export interface OrderbookExchangeShare {
  exchange: OrderflowExchange;
  bidUsd: number;
  askUsd: number;
  totalUsd: number;
  sharePct: number;
}

export interface OrderbookWall {
  id: string;
  price: number;
  side: 'bid' | 'ask';
  usd: number;
  exchange: OrderflowExchange;
  persistenceSec: number;
  distancePct: number;
  updatedAt: number;
}

export interface OrderbookDepthSnapshot {
  symbol: string;
  marketType: OrderflowMarketType;
  exchanges: OrderflowExchange[];
  midPrice: number;
  timestamp: number;
  priceStep?: number;
  bands: OrderbookDepthBand[];
  byExchange: OrderbookExchangeShare[];
  walls: OrderbookWall[];
  bids?: [price: number, usd: number][];
  asks?: [price: number, usd: number][];
}

/** Sparse cell tuple: [binIdx, usd] */
export type OrderbookHeatmapCell = [binIdx: number, usd: number];

export interface OrderbookHeatmapColumn {
  /** UTC epoch seconds */
  time: number;
  bids: OrderbookHeatmapCell[];
  asks: OrderbookHeatmapCell[];
}

export interface OrderbookHeatmapMatrix {
  symbol: string;
  marketType: OrderflowMarketType;
  exchanges: OrderflowExchange[];
  interval: OrderflowHeatmapInterval;
  from: number;
  to: number;
  priceMin: number;
  priceMax: number;
  priceStep: number;
  binCount: number;
  p95Usd: number;
  maxUsd: number;
  columns: OrderbookHeatmapColumn[];
}

export interface LiquidationByLeverage {
  x5: number;
  x10: number;
  x25: number;
  x50: number;
  x100: number;
}

export interface LiquidationMapBucket {
  price: number;
  longUsd: number;
  shortUsd: number;
  longByLeverage: LiquidationByLeverage;
  shortByLeverage: LiquidationByLeverage;
  cumLongUsd: number;
  cumShortUsd: number;
}

export interface LiquidationMapSnapshot {
  symbol: string;
  window: LiquidationWindow;
  exchanges: OrderflowExchange[];
  currentPrice: number;
  timestamp: number;
  priceStep: number;
  totalLongUsd: number;
  totalShortUsd: number;
  buckets: LiquidationMapBucket[];
}

/** Sparse cell tuple: [binIdx, usd] */
export type LiquidationHeatmapCell = [binIdx: number, usd: number];

export interface LiquidationHeatmapColumn {
  /** UTC epoch seconds */
  time: number;
  longCells: LiquidationHeatmapCell[];
  shortCells: LiquidationHeatmapCell[];
}

export interface LiquidationHeatmapMatrix {
  symbol: string;
  window: LiquidationWindow;
  exchanges: OrderflowExchange[];
  interval: OrderflowHeatmapInterval;
  from: number;
  to: number;
  priceMin: number;
  priceMax: number;
  priceStep: number;
  binCount: number;
  p95Usd: number;
  maxUsd: number;
  columns: LiquidationHeatmapColumn[];
}

export interface LiquidationEvent {
  id: string;
  symbol: string;
  exchange: OrderflowExchange;
  side: 'long' | 'short';
  price: number;
  usd: number;
  quantity?: number;
  /** UTC epoch seconds */
  time: number;
}

export interface OrderflowHoverInfo {
  bidUsd?: number;
  askUsd?: number;
  longLiqUsd?: number;
  shortLiqUsd?: number;
  priceBin?: number;
}

export interface OrderflowConnectionConfig {
  mode: OrderflowSourceMode;
  endpointUrl: string;
  apiKey?: string;
}

export type LiquidationHeatmapPalette = 'viridis' | 'magma' | 'classic';
export type OrderbookRenderMode = 'bars' | 'heatmap';
export type OrderbookHeatmapPalette = 'aurora' | 'split';
export type OrderbookHeatmapStyle = 'classic' | 'smooth';

export interface OrderflowOverlaySettings {
  showOrderbookHeatmap: boolean;
  showLiquidationHeatmap: boolean;
  showLiquidationMap: boolean;
  showOrderbookWalls: boolean;
  showLiquidationEvents: boolean;
  marketType: OrderflowMarketType;
  /** Empty array represents all online exchanges */
  exchanges: OrderflowExchange[];
  liquidationWindow: LiquidationWindow;
  /** Range: 0.1 ~ 0.95 */
  heatmapOpacity: number;
  minUsdThreshold: number;
  /** Liquidation heatmap color scheme (Coinglass-compatible viridis/magma/classic) */
  liquidationPalette?: LiquidationHeatmapPalette;
  /** Lower intensity percentage cutoff (0 ~ 99) for heatmap color scaling */
  heatmapIntensityMinPct?: number;
  /** Upper intensity percentage cutoff (1 ~ 100) for heatmap color saturation */
  heatmapIntensityMaxPct?: number;
  /** Orderbook display mode: crisp Coinglass horizontal wall bars or continuous 2D heatmap */
  orderbookRenderMode?: OrderbookRenderMode;
  /** Orderbook heatmap palette: CoinGlass Legend Aurora or bid/ask split coloring */
  orderbookPalette?: OrderbookHeatmapPalette;
  /** Orderbook heatmap style: crisp grid cells or smoothed continuous glow */
  orderbookHeatmapStyle?: OrderbookHeatmapStyle;
  /** Toggle bid (buy) side visibility for orderbook overlays (default true) */
  showOrderbookBids?: boolean;
  /** Toggle ask (sell) side visibility for orderbook overlays (default true) */
  showOrderbookAsks?: boolean;
}

export const DEFAULT_ORDERFLOW_CONNECTION: OrderflowConnectionConfig = {
  mode: 'off',
  endpointUrl: '',
  apiKey: '',
};

export const DEFAULT_ORDERFLOW_OVERLAY: OrderflowOverlaySettings = {
  showOrderbookHeatmap: false,
  showLiquidationHeatmap: false,
  showLiquidationMap: false,
  showOrderbookWalls: false,
  showLiquidationEvents: false,
  marketType: 'perp',
  exchanges: [],
  liquidationWindow: '24h',
  heatmapOpacity: 0.65,
  minUsdThreshold: 50_000,
  liquidationPalette: 'viridis',
  heatmapIntensityMinPct: 0,
  heatmapIntensityMaxPct: 100,
  orderbookRenderMode: 'heatmap',
  orderbookPalette: 'aurora',
  orderbookHeatmapStyle: 'smooth',
  showOrderbookBids: true,
  showOrderbookAsks: true,
};

export interface OrderbookDepthQuery {
  symbol: string;
  marketType: OrderflowMarketType;
  exchanges?: OrderflowExchange[];
  minUsd?: number;
  levels?: number;
}

export interface HeatmapQuery {
  symbol: string;
  interval: OrderflowHeatmapInterval;
  from: number;
  to: number;
  priceMin?: number;
  priceMax?: number;
  marketType?: OrderflowMarketType;
  window?: LiquidationWindow;
  exchanges?: OrderflowExchange[];
  minUsd?: number;
  maxPriceBins?: number;
}

export interface LiquidationMapQuery {
  symbol: string;
  window: LiquidationWindow;
  exchanges?: OrderflowExchange[];
  priceMin?: number;
  priceMax?: number;
}

export interface LiquidationEventsQuery {
  symbol: string;
  from?: number;
  to?: number;
  exchanges?: OrderflowExchange[];
  minUsd?: number;
  limit?: number;
}

export type OrderflowStreamChannel =
  | 'ob_depth'
  | 'ob_heatmap_col'
  | 'liq_heatmap_col'
  | 'liq_event';

export interface OrderflowStreamSub {
  channel: OrderflowStreamChannel;
  symbol: string;
  interval?: OrderflowHeatmapInterval;
  marketType?: OrderflowMarketType;
  window?: LiquidationWindow;
  exchanges?: OrderflowExchange[];
  minUsd?: number;
}

export type OrderflowWsMessage =
  | { type: 'ob_depth'; symbol: string; data: OrderbookDepthSnapshot }
  | {
      type: 'ob_heatmap_col';
      symbol: string;
      interval: OrderflowHeatmapInterval;
      priceMin: number;
      priceStep: number;
      binCount?: number;
      column: OrderbookHeatmapColumn;
    }
  | {
      type: 'liq_heatmap_col';
      symbol: string;
      interval: OrderflowHeatmapInterval;
      window?: LiquidationWindow;
      priceMin: number;
      priceStep: number;
      binCount?: number;
      column: LiquidationHeatmapColumn;
    }
  | { type: 'liq_event'; symbol: string; data: LiquidationEvent }
  | { type: 'pong'; ts: number };

export function binIndexToPrice(priceMin: number, priceStep: number, binIdx: number): number {
  if (!Number.isFinite(priceStep) || priceStep <= 0) return priceMin;
  return priceMin + binIdx * priceStep;
}

export function priceToBinIndex(priceMin: number, priceStep: number, price: number): number {
  if (!Number.isFinite(priceStep) || priceStep <= 0) return 0;
  return Math.floor((price - priceMin) / priceStep);
}

export function mapIntervalToHeatmapInterval(interval: Interval): OrderflowHeatmapInterval {
  switch (interval) {
    case '1m':
    case '3m':
      return '1m';
    case '5m':
      return '5m';
    case '15m':
    case '30m':
      return '15m';
    case '1h':
    case '2h':
    case '4h':
    case '1d':
    case '1w':
      return '1h';
  }
}

export function heatmapIntervalToSeconds(interval: OrderflowHeatmapInterval): number {
  switch (interval) {
    case '1m':
      return 60;
    case '5m':
      return 300;
    case '15m':
      return 900;
    case '1h':
      return 3600;
  }
}

export function hasAnyOrderflowOverlayEnabled(overlay?: OrderflowOverlaySettings): boolean {
  if (!overlay) return false;
  return (
    overlay.showOrderbookHeatmap ||
    overlay.showLiquidationHeatmap ||
    overlay.showLiquidationMap ||
    overlay.showOrderbookWalls ||
    overlay.showLiquidationEvents
  );
}
