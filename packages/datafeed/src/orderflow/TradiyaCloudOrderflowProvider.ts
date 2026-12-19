import {
  ALL_LIQUIDATION_WINDOWS,
  ALL_ORDERFLOW_HEATMAP_INTERVALS,
  type HeatmapQuery,
  type LiquidationByLeverage,
  type LiquidationEvent,
  type LiquidationEventsQuery,
  type LiquidationHeatmapCell,
  type LiquidationHeatmapColumn,
  type LiquidationHeatmapMatrix,
  type LiquidationMapBucket,
  type LiquidationMapQuery,
  type LiquidationMapSnapshot,
  type LiquidationWindow,
  type OrderbookDepthBand,
  type OrderbookDepthQuery,
  type OrderbookDepthSnapshot,
  type OrderbookExchangeShare,
  type OrderbookHeatmapCell,
  type OrderbookHeatmapColumn,
  type OrderbookHeatmapMatrix,
  type OrderbookWall,
  type OrderflowExchange,
  type OrderflowExchangeHealth,
  type OrderflowHeatmapInterval,
  type OrderflowMarketType,
  type OrderflowServerCapabilities,
  type OrderflowStreamSub,
  type OrderflowWsMessage,
} from '@tradiya/shared';
import { normalizeSymbolInput } from '../symbols';
import {
  createReconnectingWebSocket,
  DatafeedError,
  getDefaultFetch,
  type WebSocketLike,
  type WsFactory,
} from '../utils';
import type { IOrderflowProvider } from './IOrderflowProvider';

export interface TradiyaCloudOrderflowProviderOptions {
  baseUrl: string;
  apiKey?: string;
  fetchFn?: typeof fetch;
  wsFactory?: WsFactory;
  /** Debounce duration in ms for viewport queries. Set 0 to disable timer delay. Default: 150 */
  debounceMs?: number;
  /** Maximum LRU cache entries for heatmap/liquidation map queries. Default: 8 */
  cacheSize?: number;
  /** WebSocket keepalive ping interval in ms. Default: 30000 */
  pingIntervalMs?: number;
}

type ViewportEndpointKey = 'ob_heatmap' | 'liq_map' | 'liq_heatmap';

interface PendingViewportRequest {
  cancel: () => void;
}

const VALID_WS_MESSAGE_TYPES = new Set<OrderflowWsMessage['type']>([
  'ob_depth',
  'ob_heatmap_col',
  'liq_heatmap_col',
  'liq_event',
  'pong',
]);

function normalizeBaseUrl(url: string): string {
  return url.trim().replace(/\/+$/, '');
}

function createAbortError(): DOMException {
  return new DOMException('Aborted', 'AbortError');
}

function isAbortError(err: unknown): boolean {
  return (
    (err instanceof DOMException && err.name === 'AbortError') ||
    (typeof err === 'object' &&
      err !== null &&
      'name' in err &&
      (err as { name?: unknown }).name === 'AbortError')
  );
}

function buildQueryString(
  entries: ReadonlyArray<readonly [string, string | number | undefined]>,
): string {
  const params = new URLSearchParams();
  for (const [key, value] of entries) {
    if (value !== undefined && value !== '') {
      params.set(key, String(value));
    }
  }
  const qs = params.toString();
  return qs ? `?${qs}` : '';
}

function serializeExchanges(exchanges?: readonly OrderflowExchange[]): string | undefined {
  if (!exchanges || exchanges.length === 0) return undefined;
  return exchanges.join(',');
}

function serializeExchangesForCache(
  exchanges?: readonly OrderflowExchange[],
): string {
  if (!exchanges || exchanges.length === 0) return '';
  return [...exchanges].sort().join(',');
}

type AnyRecord = Record<string, unknown>;

function isRecord(val: unknown): val is AnyRecord {
  return typeof val === 'object' && val !== null && !Array.isArray(val);
}

function asFiniteNumber(val: unknown, fallback = 0): number {
  const n = typeof val === 'number' ? val : Number(val);
  return Number.isFinite(n) ? n : fallback;
}

function extractApiErrorDetail(payload: unknown): string | null {
  if (!isRecord(payload)) return null;
  const errObj = payload.error;
  if (isRecord(errObj)) {
    const code = typeof errObj.code === 'string' && errObj.code ? errObj.code : '';
    const msg = typeof errObj.message === 'string' && errObj.message ? errObj.message : '';
    if (code && msg) return `[${code}] ${msg}`;
    if (msg) return msg;
    if (code) return code;
  }
  if (typeof payload.message === 'string' && payload.message) {
    return payload.message;
  }
  return null;
}

function unwrapEnvelope(raw: unknown): { data: AnyRecord; meta?: AnyRecord } {
  if (isRecord(raw) && raw.ok === true && 'data' in raw && raw.data !== undefined) {
    const inner = isRecord(raw.data) ? raw.data : { value: raw.data };
    return {
      data: inner,
      meta: isRecord(raw.meta) ? raw.meta : undefined,
    };
  }
  return {
    data: isRecord(raw) ? raw : {},
    meta: undefined,
  };
}

function emptyLeverage(): LiquidationByLeverage {
  return { x5: 0, x10: 0, x25: 0, x50: 0, x100: 0 };
}

function normalizeLeverage(raw: unknown, scale = 1): LiquidationByLeverage {
  if (!isRecord(raw)) return emptyLeverage();
  return {
    x5: asFiniteNumber(raw.x5, 0) * scale,
    x10: asFiniteNumber(raw.x10, 0) * scale,
    x25: asFiniteNumber(raw.x25, 0) * scale,
    x50: asFiniteNumber(raw.x50, 0) * scale,
    x100: asFiniteNumber(raw.x100, 0) * scale,
  };
}

function normalizeSparseCells(raw: unknown): Array<[number, number]> {
  if (!Array.isArray(raw)) return [];
  const out: Array<[number, number]> = [];
  for (let i = 0; i < raw.length; i++) {
    const entry = raw[i];
    if (Array.isArray(entry) && entry.length >= 2) {
      const idx = asFiniteNumber(entry[0], -1);
      const usd = asFiniteNumber(entry[1], 0);
      if (idx >= 0) {
        out.push([idx, usd]);
      }
    }
  }
  return out;
}

function normalizeCapabilities(raw: unknown): OrderflowServerCapabilities {
  const { data, meta } = unwrapEnvelope(raw);
  const nowSec = Math.floor(Date.now() / 1000);

  let exchangeHealth: OrderflowExchangeHealth[] = [];
  if (Array.isArray(data.exchangeHealth)) {
    exchangeHealth = data.exchangeHealth
      .filter(isRecord)
      .map((item) => {
        const exch = (item.exchange ?? item.id ?? 'binance') as OrderflowExchange;
        const marketTypes: OrderflowMarketType[] = Array.isArray(item.marketTypes)
          ? (item.marketTypes as OrderflowMarketType[])
          : ['perp'];
        return {
          exchange: exch,
          online: typeof item.online === 'boolean' ? item.online : item.status === 'online',
          marketTypes,
          latencyMs:
            item.latencyMs !== undefined ? asFiniteNumber(item.latencyMs, 0) : undefined,
          lastUpdateTs:
            item.lastUpdateTs !== undefined ? asFiniteNumber(item.lastUpdateTs, 0) : undefined,
          message: typeof item.message === 'string' ? item.message : undefined,
        };
      });
  } else if (Array.isArray(data.exchanges)) {
    exchangeHealth = data.exchanges
      .filter(isRecord)
      .map((item) => {
        const exch = (item.exchange ?? item.id ?? 'binance') as OrderflowExchange;
        const statusStr = typeof item.status === 'string' ? item.status : undefined;
        const online =
          typeof item.online === 'boolean' ? item.online : statusStr === 'online';
        const marketTypes: OrderflowMarketType[] = Array.isArray(item.marketTypes)
          ? (item.marketTypes as OrderflowMarketType[])
          : ['perp'];
        return {
          exchange: exch,
          online,
          marketTypes,
          latencyMs:
            item.latencyMs !== undefined ? asFiniteNumber(item.latencyMs, 0) : undefined,
          lastUpdateTs:
            item.lastUpdateTs !== undefined ? asFiniteNumber(item.lastUpdateTs, 0) : undefined,
          message:
            typeof item.message === 'string'
              ? item.message
              : statusStr && statusStr !== 'online'
                ? statusStr
                : undefined,
        };
      });
  }

  const status: 'ok' | 'degraded' =
    data.status === 'ok' || data.status === 'degraded'
      ? data.status
      : exchangeHealth.length > 0 && exchangeHealth.every((h) => h.online)
        ? 'ok'
        : 'degraded';

  const supportedExchanges: OrderflowExchange[] = Array.isArray(data.supportedExchanges)
    ? (data.supportedExchanges as OrderflowExchange[])
    : exchangeHealth.map((h) => h.exchange);

  let supportedSymbols: string[] | undefined;
  if (Array.isArray(data.supportedSymbols)) {
    supportedSymbols = data.supportedSymbols.filter(
      (s): s is string => typeof s === 'string' && s.length > 0,
    );
  } else if (Array.isArray(data.symbols)) {
    supportedSymbols = data.symbols
      .map((s) => (typeof s === 'string' ? s : isRecord(s) && typeof s.symbol === 'string' ? s.symbol : ''))
      .filter((s): s is string => s.length > 0);
  }

  const limits = isRecord(data.limits) ? data.limits : undefined;
  let supportedIntervals: OrderflowHeatmapInterval[];
  if (Array.isArray(data.supportedIntervals)) {
    supportedIntervals = data.supportedIntervals as OrderflowHeatmapInterval[];
  } else {
    const minIv =
      limits && typeof limits.minHeatmapInterval === 'string'
        ? (limits.minHeatmapInterval as OrderflowHeatmapInterval)
        : undefined;
    const startIdx = minIv ? ALL_ORDERFLOW_HEATMAP_INTERVALS.indexOf(minIv) : 0;
    supportedIntervals =
      startIdx >= 0
        ? [...ALL_ORDERFLOW_HEATMAP_INTERVALS.slice(startIdx)]
        : [...ALL_ORDERFLOW_HEATMAP_INTERVALS];
  }

  const supportedWindows: LiquidationWindow[] = Array.isArray(data.supportedWindows)
    ? (data.supportedWindows as LiquidationWindow[])
    : [...ALL_LIQUIDATION_WINDOWS];

  let quota: OrderflowServerCapabilities['quota'];
  if (isRecord(data.quota)) {
    quota = {
      tier: String(data.quota.tier ?? data.tier ?? meta?.tier ?? 'free'),
      maxHistoryDays: asFiniteNumber(data.quota.maxHistoryDays, 0),
      rpmLimit: asFiniteNumber(data.quota.rpmLimit, 0),
      maxConcurrentStreams:
        data.quota.maxConcurrentStreams !== undefined
          ? asFiniteNumber(data.quota.maxConcurrentStreams, 0)
          : undefined,
    };
  } else if (limits || data.tier !== undefined || meta?.tier !== undefined) {
    quota = {
      tier: String(data.tier ?? meta?.tier ?? 'free'),
      maxHistoryDays: asFiniteNumber(limits?.maxHistoryDays, 0),
      rpmLimit: asFiniteNumber(limits?.restRpm, 0),
      maxConcurrentStreams:
        limits?.wsMaxConnections !== undefined
          ? asFiniteNumber(limits.wsMaxConnections, 0)
          : undefined,
    };
  }

  return {
    version: String(data.version ?? data.serverVersion ?? 'unknown'),
    serverTime: asFiniteNumber(data.serverTime ?? meta?.serverTime, nowSec),
    status,
    supportedExchanges,
    exchangeHealth,
    supportedSymbols,
    supportedIntervals,
    supportedWindows,
    quota,
  };
}

function normalizeDepthLevels(raw: unknown): [number, number][] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const levels: [number, number][] = [];
  for (const item of raw) {
    if (Array.isArray(item) && item.length >= 2) {
      const price = asFiniteNumber(item[0], 0);
      const usd = asFiniteNumber(item[1], 0);
      if (price > 0 && usd > 0) levels.push([price, usd]);
    } else if (isRecord(item)) {
      const price = asFiniteNumber(item.price, 0);
      const usd = asFiniteNumber(item.usd ?? item.notionalUsd ?? item.sizeUsd, 0);
      if (price > 0 && usd > 0) levels.push([price, usd]);
    }
  }
  return levels.length > 0 ? levels : undefined;
}

function normalizeOrderbookDepth(
  raw: unknown,
  fallback?: { symbol?: string; marketType?: OrderflowMarketType },
): OrderbookDepthSnapshot {
  const { data, meta } = unwrapEnvelope(raw);
  const nowSec = Math.floor(Date.now() / 1000);
  const timestamp = asFiniteNumber(data.timestamp ?? data.ts ?? meta?.serverTime, nowSec);

  let bands: OrderbookDepthBand[] = [];
  if (Array.isArray(data.bands)) {
    bands = data.bands.filter(isRecord).map((b) => ({
      pct: asFiniteNumber(b.pct, 0),
      bidUsd: asFiniteNumber(b.bidUsd, 0),
      askUsd: asFiniteNumber(b.askUsd, 0),
      imbalance: asFiniteNumber(b.imbalance, 0),
    }));
  } else if (isRecord(data.stats)) {
    const statKeys: ReadonlyArray<readonly [string, number]> = [
      ['band05Pct', 0.5],
      ['band1Pct', 1],
      ['band2Pct', 2],
      ['band5Pct', 5],
    ];
    for (const [key, pct] of statKeys) {
      const bandObj = data.stats[key];
      if (isRecord(bandObj)) {
        const bidUsd = asFiniteNumber(bandObj.bidUsd, 0);
        const askUsd = asFiniteNumber(bandObj.askUsd, 0);
        const total = bidUsd + askUsd;
        const imbalance =
          bandObj.imbalance !== undefined
            ? asFiniteNumber(bandObj.imbalance, 0)
            : total > 0
              ? (bidUsd - askUsd) / total
              : 0;
        bands.push({ pct, bidUsd, askUsd, imbalance });
      }
    }
  }

  let byExchange: OrderbookExchangeShare[] = [];
  if (Array.isArray(data.byExchange)) {
    byExchange = data.byExchange.filter(isRecord).map((e) => ({
      exchange: (e.exchange ?? 'binance') as OrderflowExchange,
      bidUsd: asFiniteNumber(e.bidUsd, 0),
      askUsd: asFiniteNumber(e.askUsd, 0),
      totalUsd: asFiniteNumber(e.totalUsd, asFiniteNumber(e.bidUsd, 0) + asFiniteNumber(e.askUsd, 0)),
      sharePct: asFiniteNumber(e.sharePct, 0),
    }));
  } else if (Array.isArray(data.exchangeBreakdown)) {
    const partial = data.exchangeBreakdown.filter(isRecord).map((e) => {
      const bidUsd = asFiniteNumber(e.bidUsd ?? e.bid1PctUsd, 0);
      const askUsd = asFiniteNumber(e.askUsd ?? e.ask1PctUsd, 0);
      return {
        exchange: (e.exchange ?? 'binance') as OrderflowExchange,
        bidUsd,
        askUsd,
        totalUsd: bidUsd + askUsd,
      };
    });
    const grandTotal = partial.reduce((acc, item) => acc + item.totalUsd, 0);
    byExchange = partial.map((item) => ({
      ...item,
      sharePct: grandTotal > 0 ? (item.totalUsd / grandTotal) * 100 : 0,
    }));
  }

  const walls: OrderbookWall[] = Array.isArray(data.walls)
    ? data.walls.filter(isRecord).map((w, idx) => {
        const exchange = (w.exchange ?? w.dominantExchange ?? 'binance') as OrderflowExchange;
        const side: 'bid' | 'ask' = w.side === 'bid' ? 'bid' : 'ask';
        const price = asFiniteNumber(w.price, 0);
        return {
          id:
            typeof w.id === 'string' && w.id
              ? w.id
              : `${side}-${exchange}-${price}-${idx}`,
          price,
          side,
          usd: asFiniteNumber(w.usd, 0),
          exchange,
          persistenceSec: asFiniteNumber(w.persistenceSec ?? w.durationSec, 0),
          distancePct: asFiniteNumber(w.distancePct, 0),
          updatedAt: asFiniteNumber(w.updatedAt, timestamp),
        };
      })
    : [];

  const exchanges: OrderflowExchange[] = Array.isArray(data.exchanges)
    ? (data.exchanges as OrderflowExchange[])
    : Array.isArray(meta?.exchangesIncluded)
      ? (meta.exchangesIncluded as OrderflowExchange[])
      : byExchange.map((e) => e.exchange);

  const rawPriceStep = asFiniteNumber(data.priceStep, 0);
  const priceStep = rawPriceStep > 0 ? rawPriceStep : undefined;
  const bids = normalizeDepthLevels(data.bids);
  const asks = normalizeDepthLevels(data.asks);

  return {
    symbol: String(data.symbol ?? fallback?.symbol ?? ''),
    marketType: (data.marketType ?? fallback?.marketType ?? 'perp') as OrderflowMarketType,
    exchanges,
    midPrice: asFiniteNumber(data.midPrice, 0),
    timestamp,
    ...(priceStep !== undefined ? { priceStep } : {}),
    bands,
    byExchange,
    walls,
    ...(bids !== undefined ? { bids } : {}),
    ...(asks !== undefined ? { asks } : {}),
  };
}

function normalizeOrderbookHeatmap(
  raw: unknown,
  params: {
    symbol: string;
    interval: OrderflowHeatmapInterval;
    from: number;
    to: number;
    marketType?: OrderflowMarketType;
    exchanges?: readonly OrderflowExchange[];
  },
): OrderbookHeatmapMatrix {
  const { data, meta } = unwrapEnvelope(raw);
  const columns: OrderbookHeatmapColumn[] = Array.isArray(data.columns)
    ? data.columns.filter(isRecord).map((col) => ({
        time: asFiniteNumber(col.time ?? col.ts, 0),
        bids: normalizeSparseCells(col.bids) as OrderbookHeatmapCell[],
        asks: normalizeSparseCells(col.asks) as OrderbookHeatmapCell[],
      }))
    : [];

  const priceMin = asFiniteNumber(data.priceMin, 0);
  const priceStep = asFiniteNumber(data.priceStep, 1);
  const binCount = asFiniteNumber(data.binCount ?? data.numPriceBins, 0);
  const priceMax =
    data.priceMax !== undefined
      ? asFiniteNumber(data.priceMax, priceMin + binCount * priceStep)
      : priceMin + binCount * priceStep;
  const from =
    data.from !== undefined
      ? asFiniteNumber(data.from, params.from)
      : columns.length > 0
        ? columns[0].time
        : params.from;
  const to =
    data.to !== undefined
      ? asFiniteNumber(data.to, params.to)
      : columns.length > 0
        ? columns[columns.length - 1].time
        : params.to;

  const exchanges: OrderflowExchange[] = Array.isArray(data.exchanges)
    ? (data.exchanges as OrderflowExchange[])
    : Array.isArray(meta?.exchangesIncluded)
      ? (meta.exchangesIncluded as OrderflowExchange[])
      : [...(params.exchanges ?? [])];

  return {
    symbol: String(data.symbol ?? params.symbol),
    marketType: (data.marketType ?? params.marketType ?? 'perp') as OrderflowMarketType,
    exchanges,
    interval: (data.interval ?? params.interval) as OrderflowHeatmapInterval,
    from,
    to,
    priceMin,
    priceMax,
    priceStep,
    binCount,
    p95Usd: asFiniteNumber(data.p95Usd, 0),
    maxUsd: asFiniteNumber(data.maxUsd, 0),
    columns,
  };
}

function normalizeLiquidationMap(
  raw: unknown,
  params: {
    symbol: string;
    window: LiquidationWindow;
    exchanges?: readonly OrderflowExchange[];
  },
): LiquidationMapSnapshot {
  const { data, meta } = unwrapEnvelope(raw);
  const cumLongMap = new Map<number, number>();
  if (Array.isArray(data.cumulativeLong)) {
    for (const entry of data.cumulativeLong) {
      if (Array.isArray(entry) && entry.length >= 2) {
        cumLongMap.set(asFiniteNumber(entry[0], 0), asFiniteNumber(entry[1], 0));
      }
    }
  }
  const cumShortMap = new Map<number, number>();
  if (Array.isArray(data.cumulativeShort)) {
    for (const entry of data.cumulativeShort) {
      if (Array.isArray(entry) && entry.length >= 2) {
        cumShortMap.set(asFiniteNumber(entry[0], 0), asFiniteNumber(entry[1], 0));
      }
    }
  }

  const buckets: LiquidationMapBucket[] = Array.isArray(data.buckets)
    ? data.buckets.filter(isRecord).map((b) => {
        const price = asFiniteNumber(b.price, 0);
        const longUsd = asFiniteNumber(b.longUsd ?? b.longTotalUsd, 0);
        const shortUsd = asFiniteNumber(b.shortUsd ?? b.shortTotalUsd, 0);
        let longByLeverage: LiquidationByLeverage;
        let shortByLeverage: LiquidationByLeverage;

        if (isRecord(b.longByLeverage) && isRecord(b.shortByLeverage)) {
          longByLeverage = normalizeLeverage(b.longByLeverage);
          shortByLeverage = normalizeLeverage(b.shortByLeverage);
        } else if (isRecord(b.byLeverage)) {
          const total = longUsd + shortUsd;
          const longRatio = total > 0 ? longUsd / total : 0;
          const shortRatio = total > 0 ? shortUsd / total : 0;
          longByLeverage = normalizeLeverage(b.byLeverage, longRatio);
          shortByLeverage = normalizeLeverage(b.byLeverage, shortRatio);
        } else {
          longByLeverage = emptyLeverage();
          shortByLeverage = emptyLeverage();
        }

        return {
          price,
          longUsd,
          shortUsd,
          longByLeverage,
          shortByLeverage,
          cumLongUsd: asFiniteNumber(b.cumLongUsd, cumLongMap.get(price) ?? 0),
          cumShortUsd: asFiniteNumber(b.cumShortUsd, cumShortMap.get(price) ?? 0),
        };
      })
    : [];

  const exchanges: OrderflowExchange[] = Array.isArray(data.exchanges)
    ? (data.exchanges as OrderflowExchange[])
    : Array.isArray(meta?.exchangesIncluded)
      ? (meta.exchangesIncluded as OrderflowExchange[])
      : [...(params.exchanges ?? [])];

  return {
    symbol: String(data.symbol ?? params.symbol),
    window: (data.window ?? params.window) as LiquidationWindow,
    exchanges,
    currentPrice: asFiniteNumber(data.currentPrice, 0),
    timestamp: asFiniteNumber(data.timestamp ?? data.ts ?? meta?.serverTime, 0),
    priceStep: asFiniteNumber(data.priceStep, 1),
    totalLongUsd: asFiniteNumber(data.totalLongUsd ?? data.totalLongLiqUsd, 0),
    totalShortUsd: asFiniteNumber(data.totalShortUsd ?? data.totalShortLiqUsd, 0),
    buckets,
  };
}

function normalizeLiquidationHeatmap(
  raw: unknown,
  params: {
    symbol: string;
    interval: OrderflowHeatmapInterval;
    from: number;
    to: number;
    window?: LiquidationWindow;
    exchanges?: readonly OrderflowExchange[];
  },
): LiquidationHeatmapMatrix {
  const { data, meta } = unwrapEnvelope(raw);
  const columns: LiquidationHeatmapColumn[] = Array.isArray(data.columns)
    ? data.columns.filter(isRecord).map((col) => ({
        time: asFiniteNumber(col.time ?? col.ts, 0),
        longCells: normalizeSparseCells(col.longCells ?? col.longLiq) as LiquidationHeatmapCell[],
        shortCells: normalizeSparseCells(col.shortCells ?? col.shortLiq) as LiquidationHeatmapCell[],
      }))
    : [];

  const priceMin = asFiniteNumber(data.priceMin, 0);
  const priceStep = asFiniteNumber(data.priceStep, 1);
  const binCount = asFiniteNumber(data.binCount ?? data.numPriceBins, 0);
  const priceMax =
    data.priceMax !== undefined
      ? asFiniteNumber(data.priceMax, priceMin + binCount * priceStep)
      : priceMin + binCount * priceStep;
  const from =
    data.from !== undefined
      ? asFiniteNumber(data.from, params.from)
      : columns.length > 0
        ? columns[0].time
        : params.from;
  const to =
    data.to !== undefined
      ? asFiniteNumber(data.to, params.to)
      : columns.length > 0
        ? columns[columns.length - 1].time
        : params.to;

  const exchanges: OrderflowExchange[] = Array.isArray(data.exchanges)
    ? (data.exchanges as OrderflowExchange[])
    : Array.isArray(meta?.exchangesIncluded)
      ? (meta.exchangesIncluded as OrderflowExchange[])
      : [...(params.exchanges ?? [])];

  return {
    symbol: String(data.symbol ?? params.symbol),
    window: (data.window ?? params.window ?? '24h') as LiquidationWindow,
    exchanges,
    interval: (data.interval ?? params.interval) as OrderflowHeatmapInterval,
    from,
    to,
    priceMin,
    priceMax,
    priceStep,
    binCount,
    p95Usd: asFiniteNumber(data.p95Usd, 0),
    maxUsd: asFiniteNumber(data.maxUsd, 0),
    columns,
  };
}

function normalizeSingleLiquidationEvent(ev: AnyRecord): LiquidationEvent {
  const time = asFiniteNumber(
    ev.time ??
      ev.ts ??
      (ev.tsMs !== undefined ? Math.floor(asFiniteNumber(ev.tsMs, 0) / 1000) : 0),
    0,
  );
  const exchange = (ev.exchange ?? 'binance') as OrderflowExchange;
  const symbol = String(ev.symbol ?? '');
  const side: 'long' | 'short' = ev.side === 'short' ? 'short' : 'long';
  const price = asFiniteNumber(ev.price, 0);
  const id =
    typeof ev.id === 'string' && ev.id
      ? ev.id
      : typeof ev.eventId === 'string' && ev.eventId
        ? ev.eventId
        : `${exchange}-${symbol}-${time}-${side}-${price}`;
  const rawQty = ev.quantity ?? ev.qtyBase;
  return {
    id,
    symbol,
    exchange,
    side,
    price,
    usd: asFiniteNumber(ev.usd ?? ev.qtyUsd, 0),
    quantity: rawQty !== undefined ? asFiniteNumber(rawQty, 0) : undefined,
    time,
  };
}

function normalizeLiquidationEvents(raw: unknown): LiquidationEvent[] {
  let list: unknown[];
  if (Array.isArray(raw)) {
    list = raw;
  } else {
    const { data } = unwrapEnvelope(raw);
    if (Array.isArray(data.value)) {
      list = data.value;
    } else if (Array.isArray(data.events)) {
      list = data.events;
    } else {
      list = [];
    }
  }
  return list.filter(isRecord).map(normalizeSingleLiquidationEvent);
}

function resolveWsMessageType(val: AnyRecord): OrderflowWsMessage['type'] | null {
  const rawType = val.type;
  if (typeof rawType === 'string' && VALID_WS_MESSAGE_TYPES.has(rawType as OrderflowWsMessage['type'])) {
    return rawType as OrderflowWsMessage['type'];
  }
  if (val.op === 'pong') {
    return 'pong';
  }
  const channel = val.channel;
  if (typeof channel === 'string') {
    if (channel === 'liq_events' || channel === 'liq_event') return 'liq_event';
    if (channel === 'ob_heatmap_col') return 'ob_heatmap_col';
    if (channel === 'liq_heatmap_col') return 'liq_heatmap_col';
    if (channel === 'ob_depth') return 'ob_depth';
  }
  return null;
}

function normalizeWsMessage(val: unknown): OrderflowWsMessage | null {
  if (!isRecord(val)) return null;
  const type = resolveWsMessageType(val);
  if (!type) {
    return null;
  }

  switch (type) {
    case 'pong':
      return { type: 'pong', ts: asFiniteNumber(val.ts, Date.now()) };
    case 'ob_depth': {
      const symbol = typeof val.symbol === 'string' ? val.symbol : '';
      return {
        type: 'ob_depth',
        symbol,
        data: normalizeOrderbookDepth(val.data, { symbol }),
      };
    }
    case 'liq_event': {
      const rawEvent = isRecord(val.data) ? val.data : {};
      const normalized = normalizeSingleLiquidationEvent(rawEvent);
      const symbol =
        typeof val.symbol === 'string' && val.symbol ? val.symbol : normalized.symbol;
      return {
        type: 'liq_event',
        symbol,
        data: { ...normalized, symbol },
      };
    }
    case 'ob_heatmap_col': {
      const colRaw = isRecord(val.column) ? val.column : isRecord(val.data) ? val.data : {};
      const binCountRaw = val.binCount ?? val.numPriceBins ?? colRaw.binCount ?? colRaw.numPriceBins;
      return {
        type: 'ob_heatmap_col',
        symbol: typeof val.symbol === 'string' ? val.symbol : '',
        interval: (val.interval ?? '1m') as OrderflowHeatmapInterval,
        priceMin: asFiniteNumber(val.priceMin ?? colRaw.priceMin, 0),
        priceStep: asFiniteNumber(val.priceStep ?? colRaw.priceStep, 1),
        binCount: binCountRaw !== undefined ? asFiniteNumber(binCountRaw, 0) : undefined,
        column: {
          time: asFiniteNumber(colRaw.time ?? colRaw.ts, 0),
          bids: normalizeSparseCells(colRaw.bids) as OrderbookHeatmapCell[],
          asks: normalizeSparseCells(colRaw.asks) as OrderbookHeatmapCell[],
        },
      };
    }
    case 'liq_heatmap_col': {
      const colRaw = isRecord(val.column) ? val.column : isRecord(val.data) ? val.data : {};
      const binCountRaw = val.binCount ?? val.numPriceBins ?? colRaw.binCount ?? colRaw.numPriceBins;
      return {
        type: 'liq_heatmap_col',
        symbol: typeof val.symbol === 'string' ? val.symbol : '',
        interval: (val.interval ?? '1m') as OrderflowHeatmapInterval,
        window: val.window as LiquidationWindow | undefined,
        priceMin: asFiniteNumber(val.priceMin ?? colRaw.priceMin, 0),
        priceStep: asFiniteNumber(val.priceStep ?? colRaw.priceStep, 1),
        binCount: binCountRaw !== undefined ? asFiniteNumber(binCountRaw, 0) : undefined,
        column: {
          time: asFiniteNumber(colRaw.time ?? colRaw.ts, 0),
          longCells: normalizeSparseCells(
            colRaw.longCells ?? colRaw.longLiq,
          ) as LiquidationHeatmapCell[],
          shortCells: normalizeSparseCells(
            colRaw.shortCells ?? colRaw.shortLiq,
          ) as LiquidationHeatmapCell[],
        },
      };
    }
  }
}

export class TradiyaCloudOrderflowProvider implements IOrderflowProvider {
  public readonly id = 'tradiya-cloud';

  private baseUrl: string;
  private apiKey: string;
  private fetchFn: typeof fetch | undefined;
  private readonly wsFactory: WsFactory | undefined;
  private readonly debounceMs: number;
  private readonly cacheSize: number;
  private readonly pingIntervalMs: number;

  private readonly lruCache = new Map<string, unknown>();
  private readonly pendingViewport = new Map<
    ViewportEndpointKey,
    PendingViewportRequest
  >();
  private readonly activeStreams = new Set<() => void>();

  constructor(options: TradiyaCloudOrderflowProviderOptions) {
    this.baseUrl = normalizeBaseUrl(options.baseUrl ?? '');
    this.apiKey = (options.apiKey ?? '').trim();
    this.fetchFn = options.fetchFn ?? getDefaultFetch();
    this.wsFactory = options.wsFactory;
    this.debounceMs = Math.max(0, options.debounceMs ?? 150);
    this.cacheSize = Math.max(0, options.cacheSize ?? 8);
    this.pingIntervalMs = Math.max(50, options.pingIntervalMs ?? 30_000);
  }

  public setCustomFetch(fn: typeof fetch): void {
    this.fetchFn = fn;
  }

  public setCredentials(baseUrl: string, apiKey?: string): void {
    this.baseUrl = normalizeBaseUrl(baseUrl);
    this.apiKey = (apiKey ?? '').trim();
    this.lruCache.clear();
  }

  public async getCapabilities(): Promise<OrderflowServerCapabilities> {
    const raw = await this.fetchJson<unknown>('/api/v1/meta/capabilities');
    return normalizeCapabilities(raw);
  }

  public async getOrderbookDepth(
    params: OrderbookDepthQuery,
  ): Promise<OrderbookDepthSnapshot> {
    const symbol = normalizeSymbolInput(params.symbol);
    const qs = buildQueryString([
      ['symbol', symbol],
      ['market_type', params.marketType],
      ['exchanges', serializeExchanges(params.exchanges)],
      ['min_usd', params.minUsd],
      ['levels', params.levels],
    ]);
    const raw = await this.fetchJson<unknown>(`/api/v1/orderbook/depth${qs}`);
    return normalizeOrderbookDepth(raw, { symbol, marketType: params.marketType });
  }

  public async getOrderbookHeatmap(
    params: HeatmapQuery,
    signal?: AbortSignal,
  ): Promise<OrderbookHeatmapMatrix> {
    const symbol = normalizeSymbolInput(params.symbol);
    const qs = buildQueryString([
      ['symbol', symbol],
      ['interval', params.interval],
      ['from', params.from],
      ['to', params.to],
      ['price_min', params.priceMin],
      ['price_max', params.priceMax],
      ['market_type', params.marketType],
      ['exchanges', serializeExchanges(params.exchanges)],
      ['min_usd', params.minUsd],
      ['max_price_bins', params.maxPriceBins],
    ]);
    const cacheKey = `ob_heatmap|${symbol}|${params.interval}|${params.from}|${params.to}|${params.priceMin ?? ''}|${params.priceMax ?? ''}|${params.marketType ?? ''}|${serializeExchangesForCache(params.exchanges)}|${params.minUsd ?? ''}|${params.maxPriceBins ?? ''}`;

    return this.runViewportQuery<OrderbookHeatmapMatrix>(
      'ob_heatmap',
      cacheKey,
      `/api/v1/orderbook/heatmap${qs}`,
      (raw) =>
        normalizeOrderbookHeatmap(raw, {
          symbol,
          interval: params.interval,
          from: params.from,
          to: params.to,
          marketType: params.marketType,
          exchanges: params.exchanges,
        }),
      signal,
    );
  }

  public async getLiquidationMap(
    params: LiquidationMapQuery,
    signal?: AbortSignal,
  ): Promise<LiquidationMapSnapshot> {
    const symbol = normalizeSymbolInput(params.symbol);
    const qs = buildQueryString([
      ['symbol', symbol],
      ['window', params.window],
      ['exchanges', serializeExchanges(params.exchanges)],
      ['price_min', params.priceMin],
      ['price_max', params.priceMax],
    ]);
    const cacheKey = `liq_map|${symbol}|${params.window}|${serializeExchangesForCache(params.exchanges)}|${params.priceMin ?? ''}|${params.priceMax ?? ''}`;

    return this.runViewportQuery<LiquidationMapSnapshot>(
      'liq_map',
      cacheKey,
      `/api/v1/liquidation/map${qs}`,
      (raw) =>
        normalizeLiquidationMap(raw, {
          symbol,
          window: params.window,
          exchanges: params.exchanges,
        }),
      signal,
    );
  }

  public async getLiquidationHeatmap(
    params: HeatmapQuery,
    signal?: AbortSignal,
  ): Promise<LiquidationHeatmapMatrix> {
    const symbol = normalizeSymbolInput(params.symbol);
    const qs = buildQueryString([
      ['symbol', symbol],
      ['interval', params.interval],
      ['from', params.from],
      ['to', params.to],
      ['price_min', params.priceMin],
      ['price_max', params.priceMax],
      ['window', params.window],
      ['exchanges', serializeExchanges(params.exchanges)],
      ['min_usd', params.minUsd],
    ]);
    const cacheKey = `liq_heatmap|${symbol}|${params.interval}|${params.from}|${params.to}|${params.priceMin ?? ''}|${params.priceMax ?? ''}|${params.window ?? ''}|${serializeExchangesForCache(params.exchanges)}|${params.minUsd ?? ''}`;

    return this.runViewportQuery<LiquidationHeatmapMatrix>(
      'liq_heatmap',
      cacheKey,
      `/api/v1/liquidation/heatmap${qs}`,
      (raw) =>
        normalizeLiquidationHeatmap(raw, {
          symbol,
          interval: params.interval,
          from: params.from,
          to: params.to,
          window: params.window,
          exchanges: params.exchanges,
        }),
      signal,
    );
  }

  public async getLiquidationEvents(
    params: LiquidationEventsQuery,
  ): Promise<LiquidationEvent[]> {
    const symbol = normalizeSymbolInput(params.symbol);
    const qs = buildQueryString([
      ['symbol', symbol],
      ['from', params.from],
      ['to', params.to],
      ['exchanges', serializeExchanges(params.exchanges)],
      ['min_usd', params.minUsd],
      ['limit', params.limit],
    ]);
    const raw = await this.fetchJson<unknown>(`/api/v1/liquidation/events${qs}`);
    return normalizeLiquidationEvents(raw);
  }

  public subscribeStream(
    subscriptions: OrderflowStreamSub[],
    onMessage: (msg: OrderflowWsMessage) => void,
  ): () => void {
    const baseUrl = this.assertBaseUrl();
    if (subscriptions.length === 0) {
      return () => {};
    }

    const wsBase = baseUrl
      .replace(/^http:\/\//i, 'ws://')
      .replace(/^https:\/\//i, 'wss://');
    const wsUrl = this.apiKey
      ? `${wsBase}/ws/v1/stream?api_key=${encodeURIComponent(this.apiKey)}`
      : `${wsBase}/ws/v1/stream`;

    let pingTimer: ReturnType<typeof setInterval> | null = null;
    const clearPingTimer = (): void => {
      if (pingTimer !== null) {
        clearInterval(pingTimer);
        pingTimer = null;
      }
    };

    const closeWs = createReconnectingWebSocket({
      url: wsUrl,
      wsFactory: this.wsFactory,
      onOpen: (ws: WebSocketLike) => {
        clearPingTimer();
        ws.send(JSON.stringify({ type: 'subscribe', subscriptions }));
        pingTimer = setInterval(() => {
          if (ws.readyState === 1) {
            try {
              ws.send(JSON.stringify({ type: 'ping', ts: Date.now() }));
            } catch {
              // ignore send error on closing socket
            }
          }
        }, this.pingIntervalMs);
      },
      onMessage: (rawData: string) => {
        try {
          const parsed: unknown = JSON.parse(rawData);
          const normalized = normalizeWsMessage(parsed);
          if (normalized) {
            onMessage(normalized);
          }
        } catch {
          // ignore malformed WS frames
        }
      },
      onBeforeClose: (ws: WebSocketLike) => {
        clearPingTimer();
        try {
          ws.send(JSON.stringify({ type: 'unsubscribe', subscriptions }));
        } catch {
          // ignore send error while closing
        }
      },
    });

    const disposer = (): void => {
      clearPingTimer();
      closeWs();
      this.activeStreams.delete(disposer);
    };

    this.activeStreams.add(disposer);
    return disposer;
  }

  public dispose(): void {
    for (const disposer of [...this.activeStreams]) {
      disposer();
    }
    this.activeStreams.clear();

    for (const pending of [...this.pendingViewport.values()]) {
      pending.cancel();
    }
    this.pendingViewport.clear();
    this.lruCache.clear();
  }

  private assertBaseUrl(): string {
    if (!this.baseUrl) {
      throw new DatafeedError(
        'TradiyaCloudOrderflowProvider',
        'baseUrl is required before making orderflow requests',
      );
    }
    return this.baseUrl;
  }

  private assertFetch(): typeof fetch {
    if (!this.fetchFn) {
      throw new DatafeedError(
        'TradiyaCloudOrderflowProvider',
        'fetch implementation is not available',
      );
    }
    return this.fetchFn;
  }

  private getCached<T>(key: string): T | undefined {
    if (this.cacheSize <= 0) return undefined;
    const hit = this.lruCache.get(key);
    if (hit === undefined) return undefined;
    // Refresh recency in insertion-ordered Map
    this.lruCache.delete(key);
    this.lruCache.set(key, hit);
    return hit as T;
  }

  private setCached(key: string, value: unknown): void {
    if (this.cacheSize <= 0) return;
    if (this.lruCache.has(key)) {
      this.lruCache.delete(key);
    } else if (this.lruCache.size >= this.cacheSize) {
      const oldestKey = this.lruCache.keys().next().value;
      if (oldestKey !== undefined) {
        this.lruCache.delete(oldestKey);
      }
    }
    this.lruCache.set(key, value);
  }

  private async runViewportQuery<T>(
    endpointKey: ViewportEndpointKey,
    cacheKey: string,
    pathAndQuery: string,
    normalize: (raw: unknown) => T,
    callerSignal?: AbortSignal,
  ): Promise<T> {
    if (callerSignal?.aborted) {
      throw createAbortError();
    }

    const cached = this.getCached<T>(cacheKey);
    if (cached !== undefined) {
      const existing = this.pendingViewport.get(endpointKey);
      if (existing) {
        existing.cancel();
      }
      return cached;
    }

    const existing = this.pendingViewport.get(endpointKey);
    if (existing) {
      existing.cancel();
    }

    const internalController = new AbortController();

    return new Promise<T>((resolve, reject) => {
      let settled = false;
      let timer: ReturnType<typeof setTimeout> | null = null;

      const cleanup = (): void => {
        if (timer !== null) {
          clearTimeout(timer);
          timer = null;
        }
        if (callerSignal) {
          callerSignal.removeEventListener('abort', onAbort);
        }
        if (this.pendingViewport.get(endpointKey) === entry) {
          this.pendingViewport.delete(endpointKey);
        }
      };

      const cancel = (): void => {
        if (settled) return;
        settled = true;
        cleanup();
        internalController.abort();
        reject(createAbortError());
      };

      const onAbort = (): void => {
        cancel();
      };

      const entry: PendingViewportRequest = { cancel };
      this.pendingViewport.set(endpointKey, entry);

      if (callerSignal) {
        callerSignal.addEventListener('abort', onAbort, { once: true });
      }

      const execute = async (): Promise<void> => {
        if (settled || internalController.signal.aborted) {
          return;
        }
        try {
          const raw = await this.fetchJson<unknown>(
            pathAndQuery,
            internalController.signal,
          );
          if (settled || internalController.signal.aborted) {
            return;
          }
          const result = normalize(raw);
          settled = true;
          cleanup();
          this.setCached(cacheKey, result);
          resolve(result);
        } catch (err) {
          if (settled) return;
          settled = true;
          cleanup();
          reject(err);
        }
      };

      if (this.debounceMs > 0) {
        timer = setTimeout(() => {
          timer = null;
          void execute();
        }, this.debounceMs);
      } else {
        void execute();
      }
    });
  }

  private async fetchJson<T>(
    pathAndQuery: string,
    signal?: AbortSignal,
  ): Promise<T> {
    const baseUrl = this.assertBaseUrl();
    const fetchFn = this.assertFetch();

    if (signal?.aborted) {
      throw createAbortError();
    }

    const headers: Record<string, string> = {
      Accept: 'application/json',
    };
    if (this.apiKey) {
      headers['X-API-Key'] = this.apiKey;
    }

    let response: Response;
    try {
      response = await fetchFn(`${baseUrl}${pathAndQuery}`, {
        method: 'GET',
        headers,
        signal,
      });
    } catch (err) {
      if (isAbortError(err) || signal?.aborted) {
        throw createAbortError();
      }
      throw new DatafeedError(
        'TradiyaCloudOrderflowProvider',
        `Network request failed for ${pathAndQuery}`,
        err,
      );
    }

    if (!response.ok) {
      let detail = '';
      try {
        if (typeof response.text === 'function') {
          const text = await response.text();
          if (text) {
            try {
              const errJson: unknown = JSON.parse(text);
              detail = extractApiErrorDetail(errJson) ?? text.slice(0, 200);
            } catch {
              detail = text.slice(0, 200);
            }
          }
        }
      } catch {
        // ignore body read failures on error responses
      }
      const suffix = detail ? `: ${detail}` : '';
      throw new DatafeedError(
        'TradiyaCloudOrderflowProvider',
        `HTTP ${response.status} ${response.statusText} for ${pathAndQuery}${suffix}`,
      );
    }

    let parsed: unknown;
    try {
      parsed = await response.json();
    } catch (err) {
      if (isAbortError(err) || signal?.aborted) {
        throw createAbortError();
      }
      throw new DatafeedError(
        'TradiyaCloudOrderflowProvider',
        `Invalid JSON response for ${pathAndQuery}`,
        err,
      );
    }

    if (isRecord(parsed) && parsed.ok === false) {
      const detail = extractApiErrorDetail(parsed) ?? 'Server returned ok=false';
      throw new DatafeedError(
        'TradiyaCloudOrderflowProvider',
        `${detail} (${pathAndQuery})`,
      );
    }

    return parsed as T;
  }
}
