import type {
  Bar,
  BarCallback,
  HistoryRequest,
  HistoryResponse,
  IDatafeed,
  Interval,
  SymbolInfo,
  Ticker24h,
  TickerCallback,
} from '@tradiya/shared';
import {
  findBuiltinSymbol,
  normalizeSymbolInput,
  searchBuiltinSymbols,
  toSymbolInfo,
} from '../symbols';
import {
  createReconnectingWebSocket,
  DatafeedError,
  getDefaultFetch,
  type WsFactory,
} from '../utils';

export const BINANCE_REST_ENDPOINTS = [
  'https://api.binance.com',
  'https://data-api.binance.vision',
] as const;

export const BINANCE_WS_BASE_URL = 'wss://stream.binance.com:9443/ws';

export interface BinanceDatafeedOptions {
  fetchFn?: typeof fetch;
  wsFactory?: WsFactory;
  baseUrls?: readonly string[];
  wsBaseUrl?: string;
  maxReconnectAttempts?: number;
  reconnectBaseDelayMs?: number;
}

type BinanceKlineRow = [
  number, // Open time (ms)
  string, // Open
  string, // High
  string, // Low
  string, // Close
  string, // Volume
  number, // Close time (ms)
  ...unknown[],
];

interface BinanceTicker24hRaw {
  symbol: string;
  lastPrice: string;
  priceChange: string;
  priceChangePercent: string;
  highPrice: string;
  lowPrice: string;
  volume: string;
}

interface BinanceWsKlineEvent {
  e?: string;
  k?: {
    t: number;
    o: string;
    h: string;
    l: string;
    c: string;
    v: string;
  };
}

interface BinanceWsMiniTicker {
  s: string;
  c: string;
  o: string;
  h: string;
  l: string;
  v: string;
}

export class BinanceDatafeed implements IDatafeed {
  public readonly id = 'binance';

  private fetchFn: typeof fetch | undefined;
  private readonly wsFactory: WsFactory | undefined;
  private readonly baseUrls: readonly string[];
  private readonly wsBaseUrl: string;
  private readonly maxReconnectAttempts: number;
  private readonly reconnectBaseDelayMs: number;

  constructor(options: BinanceDatafeedOptions = {}) {
    this.fetchFn = options.fetchFn ?? getDefaultFetch();
    this.wsFactory = options.wsFactory;
    this.baseUrls =
      options.baseUrls && options.baseUrls.length > 0
        ? options.baseUrls
        : BINANCE_REST_ENDPOINTS;
    this.wsBaseUrl = (options.wsBaseUrl ?? BINANCE_WS_BASE_URL).replace(/\/+$/, '');
    this.maxReconnectAttempts = options.maxReconnectAttempts ?? 8;
    this.reconnectBaseDelayMs = options.reconnectBaseDelayMs ?? 1000;
  }

  public setCustomFetch(fn: typeof fetch | undefined): void {
    this.fetchFn = fn ?? getDefaultFetch();
  }

  public async getSymbols(query?: string): Promise<SymbolInfo[]> {
    return searchBuiltinSymbols(query, 'Binance', 'crypto');
  }

  public async resolveSymbol(symbol: string): Promise<SymbolInfo | null> {
    const builtin = findBuiltinSymbol(symbol);
    if (builtin) {
      return toSymbolInfo(builtin, 'Binance', 'crypto');
    }

    const normalized = normalizeSymbolInput(symbol);
    if (!normalized) return null;

    try {
      const data = await this.fetchJson<{
        symbols?: Array<{
          symbol: string;
          baseAsset?: string;
          quoteAsset?: string;
          filters?: Array<{ filterType?: string; tickSize?: string }>;
        }>;
      }>(`/api/v3/exchangeInfo?symbol=${encodeURIComponent(normalized)}`);

      const info = data.symbols?.[0];
      if (!info) return null;

      const priceFilter = info.filters?.find((f) => f.filterType === 'PRICE_FILTER');
      const tickSize = priceFilter?.tickSize ? Number(priceFilter.tickSize) : 0.01;
      const pricescale = tickSize > 0 ? Math.round(1 / tickSize) : 100;

      return {
        symbol: info.symbol,
        ticker: info.symbol,
        name: info.baseAsset && info.quoteAsset ? `${info.baseAsset} / ${info.quoteAsset}` : info.symbol,
        exchange: 'Binance',
        type: 'crypto',
        pricescale,
        minMove: 1,
        baseAsset: info.baseAsset,
        quoteAsset: info.quoteAsset,
      };
    } catch {
      return null;
    }
  }

  public async getHistory(req: HistoryRequest): Promise<HistoryResponse> {
    const symbol = normalizeSymbolInput(req.symbol);
    const limit = Math.max(1, Math.min(req.limit ?? 500, 1000));

    const params = new URLSearchParams({
      symbol,
      interval: req.interval,
      limit: String(limit),
    });
    if (req.to !== undefined) {
      params.set('endTime', String(Math.floor(req.to * 1000)));
    }

    const rows = await this.fetchJson<BinanceKlineRow[]>(
      `/api/v3/klines?${params.toString()}`,
    );

    const bars: Bar[] = rows
      .map((row) => ({
        time: Math.floor(Number(row[0]) / 1000),
        open: Number(row[1]),
        high: Number(row[2]),
        low: Number(row[3]),
        close: Number(row[4]),
        volume: Number(row[5]),
      }))
      .sort((a, b) => a.time - b.time);

    return {
      bars,
      noMoreData: bars.length < limit,
    };
  }

  public async getTickers(symbols: string[]): Promise<Ticker24h[]> {
    const normalized = symbols.map(normalizeSymbolInput).filter(Boolean);
    if (normalized.length === 0) return [];

    let rawList: BinanceTicker24hRaw[];
    if (normalized.length === 1) {
      const item = await this.fetchJson<BinanceTicker24hRaw>(
        `/api/v3/ticker/24hr?symbol=${encodeURIComponent(normalized[0])}`,
      );
      rawList = [item];
    } else {
      const encoded = encodeURIComponent(JSON.stringify(normalized));
      try {
        rawList = await this.fetchJson<BinanceTicker24hRaw[]>(
          `/api/v3/ticker/24hr?symbols=${encoded}`,
        );
      } catch {
        const all = await this.fetchJson<BinanceTicker24hRaw[]>('/api/v3/ticker/24hr');
        const set = new Set(normalized);
        rawList = all.filter((item) => set.has(item.symbol));
      }
    }

    return rawList.map((raw) => ({
      symbol: raw.symbol,
      lastPrice: Number(raw.lastPrice),
      priceChange: Number(raw.priceChange),
      priceChangePercent: Number(raw.priceChangePercent),
      high24h: Number(raw.highPrice),
      low24h: Number(raw.lowPrice),
      volume24h: Number(raw.volume),
    }));
  }

  public subscribeBars(
    symbol: string,
    interval: Interval,
    onBar: BarCallback,
  ): () => void {
    const normalized = normalizeSymbolInput(symbol);
    const stream = `${normalized.toLowerCase()}@kline_${interval}`;
    const url = `${this.wsBaseUrl}/${stream}`;

    return createReconnectingWebSocket({
      url,
      wsFactory: this.wsFactory,
      maxReconnectAttempts: this.maxReconnectAttempts,
      reconnectBaseDelayMs: this.reconnectBaseDelayMs,
      onMessage: (raw) => {
        try {
          const parsed = JSON.parse(raw) as BinanceWsKlineEvent;
          const k = parsed.k;
          if (!k) return;
          onBar({
            time: Math.floor(Number(k.t) / 1000),
            open: Number(k.o),
            high: Number(k.h),
            low: Number(k.l),
            close: Number(k.c),
            volume: Number(k.v),
          });
        } catch {
          // Ignore malformed WS payloads
        }
      },
    });
  }

  public subscribeTickers(
    symbols: string[],
    onTicker: TickerCallback,
  ): () => void {
    const targetSet = new Set(symbols.map(normalizeSymbolInput).filter(Boolean));
    if (targetSet.size === 0) return () => {};

    const url =
      targetSet.size === 1
        ? `${this.wsBaseUrl}/${Array.from(targetSet)[0].toLowerCase()}@miniTicker`
        : `${this.wsBaseUrl}/!miniTicker@arr`;

    return createReconnectingWebSocket({
      url,
      wsFactory: this.wsFactory,
      maxReconnectAttempts: this.maxReconnectAttempts,
      reconnectBaseDelayMs: this.reconnectBaseDelayMs,
      onMessage: (raw) => {
        try {
          const parsed = JSON.parse(raw) as BinanceWsMiniTicker | BinanceWsMiniTicker[];
          const items = Array.isArray(parsed) ? parsed : [parsed];
          for (const item of items) {
            if (!item || !item.s || !targetSet.has(item.s)) continue;
            const lastPrice = Number(item.c);
            const openPrice = Number(item.o);
            const priceChange = lastPrice - openPrice;
            const priceChangePercent =
              openPrice > 0 ? Number(((priceChange / openPrice) * 100).toFixed(2)) : 0;

            onTicker({
              symbol: item.s,
              lastPrice,
              priceChange,
              priceChangePercent,
              high24h: Number(item.h),
              low24h: Number(item.l),
              volume24h: Number(item.v),
            });
          }
        } catch {
          // Ignore malformed WS payloads
        }
      },
    });
  }

  private async fetchJson<T>(pathAndQuery: string): Promise<T> {
    if (!this.fetchFn) {
      throw new DatafeedError('binance', 'No fetch implementation available.');
    }

    let lastErr: unknown;
    for (const baseUrl of this.baseUrls) {
      const url = `${baseUrl.replace(/\/+$/, '')}${pathAndQuery}`;
      try {
        const res = await this.fetchFn(url);
        if (!res.ok) {
          throw new Error(`HTTP ${res.status} ${res.statusText}`);
        }
        return (await res.json()) as T;
      } catch (err) {
        lastErr = err;
      }
    }

    const msg = lastErr instanceof Error ? lastErr.message : String(lastErr);
    throw new DatafeedError(
      'binance',
      `All Binance endpoints failed for ${pathAndQuery}: ${msg}`,
      lastErr,
    );
  }
}
