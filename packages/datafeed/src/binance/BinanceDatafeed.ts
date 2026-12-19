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
  CATALOG_CACHE_TTL_MS,
  classifySymbolAsset,
  findBuiltinSymbol,
  normalizeSymbolInput,
  searchBuiltinSymbols,
  searchCatalogSymbols,
  sortCatalogSymbols,
  tickSizeToPricescale,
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

export const BINANCE_FAPI_BASE_URL = 'https://fapi.binance.com';
export const BINANCE_WS_BASE_URL = 'wss://stream.binance.com:9443/ws';
export const BINANCE_FWS_BASE_URL = 'wss://fstream.binance.com/ws';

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

interface BinanceSymbolFilter {
  filterType?: string;
  tickSize?: string;
}

interface BinanceExchangeSymbolRaw {
  symbol: string;
  status?: string;
  contractType?: string;
  baseAsset?: string;
  quoteAsset?: string;
  filters?: BinanceSymbolFilter[];
}

interface BinanceExchangeInfoResponse {
  symbols?: BinanceExchangeSymbolRaw[];
}

export class BinanceDatafeed implements IDatafeed {
  public readonly id = 'binance';

  private fetchFn: typeof fetch | undefined;
  private readonly wsFactory: WsFactory | undefined;
  private readonly baseUrls: readonly string[];
  private readonly wsBaseUrl: string;
  private readonly maxReconnectAttempts: number;
  private readonly reconnectBaseDelayMs: number;

  private catalogCache: SymbolInfo[] | null = null;
  private catalogPromise: Promise<SymbolInfo[]> | null = null;
  private catalogLoadedAt = 0;
  private catalogEpoch = 0;
  private futuresSymbols = new Set<string>();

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
    this.catalogCache = null;
    this.catalogPromise = null;
    this.catalogLoadedAt = 0;
    this.catalogEpoch += 1;
  }

  public async getSymbols(query?: string): Promise<SymbolInfo[]> {
    const catalog = await this.loadCatalog();
    return searchCatalogSymbols(catalog, query, 'Binance', 'crypto');
  }

  private isFuturesSymbol(symbol: string): boolean {
    const normalized = normalizeSymbolInput(symbol);
    if (this.futuresSymbols.has(normalized)) return true;
    const builtin = findBuiltinSymbol(normalized);
    return builtin?.market === 'perp';
  }

  public async resolveSymbol(symbol: string): Promise<SymbolInfo | null> {
    const normalized = normalizeSymbolInput(symbol);
    if (!normalized) return null;

    if (this.isCatalogFresh() && this.catalogCache) {
      const cached = this.catalogCache.find((item) => item.symbol === normalized);
      if (cached) return cached;
    }

    if (this.isFuturesSymbol(normalized)) {
      try {
        const data = await this.fetchFullJson<BinanceExchangeInfoResponse>(
          `${BINANCE_FAPI_BASE_URL}/fapi/v1/exchangeInfo`,
        );
        const info = data.symbols?.find(
          (item) => normalizeSymbolInput(item.symbol) === normalized,
        );
        if (info && (!info.status || info.status === 'TRADING')) {
          this.futuresSymbols.add(normalized);
          return this.mapExchangeSymbol(info, 'perp');
        }
      } catch {
        // Fall through to spot lookup / builtin fallback
      }
    }

    try {
      const data = await this.fetchJson<BinanceExchangeInfoResponse>(
        `/api/v3/exchangeInfo?symbol=${encodeURIComponent(normalized)}`,
      );
      const info =
        data.symbols?.find((item) => normalizeSymbolInput(item.symbol) === normalized) ??
        data.symbols?.[0];
      if (info && (!info.status || info.status === 'TRADING')) {
        return this.mapExchangeSymbol(info, 'spot');
      }
    } catch {
      // Fall back to builtin symbols when live lookup fails
    }

    const builtin = findBuiltinSymbol(normalized);
    return builtin
      ? toSymbolInfo(
          builtin,
          'Binance',
          builtin.category === 'crypto' ? 'crypto' : undefined,
        )
      : null;
  }

  private isCatalogFresh(): boolean {
    return (
      this.catalogCache !== null &&
      Date.now() - this.catalogLoadedAt < CATALOG_CACHE_TTL_MS
    );
  }

  private async loadCatalog(): Promise<SymbolInfo[]> {
    if (this.isCatalogFresh() && this.catalogCache) {
      return this.catalogCache;
    }
    if (this.catalogPromise) {
      return this.catalogPromise;
    }

    const epoch = this.catalogEpoch;
    const pending = (async (): Promise<SymbolInfo[]> => {
      try {
        let data: BinanceExchangeInfoResponse;
        try {
          data = await this.fetchJson<BinanceExchangeInfoResponse>(
            '/api/v3/exchangeInfo?permissions=SPOT',
          );
          if (!Array.isArray(data.symbols) || data.symbols.length === 0) {
            data = await this.fetchJson<BinanceExchangeInfoResponse>(
              '/api/v3/exchangeInfo',
            );
          }
        } catch {
          data = await this.fetchJson<BinanceExchangeInfoResponse>(
            '/api/v3/exchangeInfo',
          );
        }

        const deduped = new Map<string, SymbolInfo>();
        for (const item of data.symbols ?? []) {
          if (item.status !== 'TRADING') continue;
          const mapped = this.mapExchangeSymbol(item, 'spot');
          if (!mapped.symbol || deduped.has(mapped.symbol)) continue;
          deduped.set(mapped.symbol, mapped);
        }

        // Also pull Binance USD-M Futures TradFi perpetual contracts (non-fatal)
        try {
          const fapiData = await this.fetchFullJson<BinanceExchangeInfoResponse>(
            `${BINANCE_FAPI_BASE_URL}/fapi/v1/exchangeInfo`,
          );
          for (const item of fapiData.symbols ?? []) {
            if (item.status !== 'TRADING') continue;
            const normSym = normalizeSymbolInput(item.symbol);
            const cls = classifySymbolAsset(item.baseAsset, normSym, {
              contractType: item.contractType,
            });
            if (item.contractType !== 'TRADIFI_PERPETUAL' && !cls.tradfi) continue;
            this.futuresSymbols.add(normSym);
            if (deduped.has(normSym)) continue;
            deduped.set(normSym, this.mapExchangeSymbol(item, 'perp'));
          }
        } catch {
          // Futures TradFi catalog fetch is optional
        }

        const sorted = sortCatalogSymbols(Array.from(deduped.values()));
        if (sorted.length > 0) {
          if (this.catalogEpoch === epoch) {
            this.catalogCache = sorted;
            this.catalogLoadedAt = Date.now();
          }
          return sorted;
        }
      } catch {
        // Fall back to builtin symbols without caching failure
      }

      return searchBuiltinSymbols('', 'Binance', 'crypto');
    })();

    this.catalogPromise = pending;
    try {
      return await pending;
    } finally {
      if (this.catalogEpoch === epoch && this.catalogPromise === pending) {
        this.catalogPromise = null;
      }
    }
  }

  private mapExchangeSymbol(
    info: BinanceExchangeSymbolRaw,
    market: 'spot' | 'perp' = 'spot',
  ): SymbolInfo {
    const symbol = normalizeSymbolInput(info.symbol);
    const priceFilter = info.filters?.find((f) => f.filterType === 'PRICE_FILTER');
    const pricescale = tickSizeToPricescale(priceFilter?.tickSize);
    const builtin = findBuiltinSymbol(symbol);
    const baseAsset = info.baseAsset ?? builtin?.baseAsset;
    const quoteAsset = info.quoteAsset ?? builtin?.quoteAsset;
    const cls = classifySymbolAsset(baseAsset, symbol, {
      contractType: info.contractType,
    });

    return {
      symbol,
      ticker: symbol,
      name:
        builtin?.name ??
        (baseAsset && quoteAsset ? `${baseAsset} / ${quoteAsset}` : symbol),
      exchange: 'Binance',
      type: cls.category === 'crypto' ? 'crypto' : cls.category,
      category: cls.category,
      market,
      tradfi: cls.tradfi,
      pricescale,
      minMove: 1,
      baseAsset,
      quoteAsset,
      keywords: builtin?.keywords ? [...builtin.keywords] : undefined,
    };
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

    let rows: BinanceKlineRow[];
    if (this.isFuturesSymbol(symbol)) {
      rows = await this.fetchFullJson<BinanceKlineRow[]>(
        `${BINANCE_FAPI_BASE_URL}/fapi/v1/klines?${params.toString()}`,
      );
    } else {
      try {
        rows = await this.fetchJson<BinanceKlineRow[]>(
          `/api/v3/klines?${params.toString()}`,
        );
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        if (this.baseUrls === BINANCE_REST_ENDPOINTS && msg.includes('HTTP 400')) {
          rows = await this.fetchFullJson<BinanceKlineRow[]>(
            `${BINANCE_FAPI_BASE_URL}/fapi/v1/klines?${params.toString()}`,
          );
          this.futuresSymbols.add(symbol);
        } else {
          throw err;
        }
      }
    }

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

    const spotSymbols: string[] = [];
    const futSymbols: string[] = [];
    for (const sym of normalized) {
      if (this.isFuturesSymbol(sym)) {
        futSymbols.push(sym);
      } else {
        spotSymbols.push(sym);
      }
    }

    const rawList: BinanceTicker24hRaw[] = [];
    if (spotSymbols.length === 1) {
      try {
        const item = await this.fetchJson<BinanceTicker24hRaw>(
          `/api/v3/ticker/24hr?symbol=${encodeURIComponent(spotSymbols[0])}`,
        );
        rawList.push(item);
      } catch {
        // Ignore single spot ticker failure
      }
    } else if (spotSymbols.length > 1) {
      const encoded = encodeURIComponent(JSON.stringify(spotSymbols));
      try {
        const batch = await this.fetchJson<BinanceTicker24hRaw[]>(
          `/api/v3/ticker/24hr?symbols=${encoded}`,
        );
        rawList.push(...batch);
      } catch {
        try {
          const all = await this.fetchJson<BinanceTicker24hRaw[]>('/api/v3/ticker/24hr');
          const set = new Set(spotSymbols);
          rawList.push(...all.filter((item) => set.has(item.symbol)));
        } catch {
          // Ignore spot fallback failure
        }
      }
    }

    if (futSymbols.length === 1) {
      try {
        const item = await this.fetchFullJson<BinanceTicker24hRaw>(
          `${BINANCE_FAPI_BASE_URL}/fapi/v1/ticker/24hr?symbol=${encodeURIComponent(futSymbols[0])}`,
        );
        rawList.push(item);
      } catch {
        // Ignore single futures ticker failure
      }
    } else if (futSymbols.length > 1) {
      try {
        const all = await this.fetchFullJson<BinanceTicker24hRaw[]>(
          `${BINANCE_FAPI_BASE_URL}/fapi/v1/ticker/24hr`,
        );
        const set = new Set(futSymbols);
        rawList.push(...all.filter((item) => set.has(item.symbol)));
      } catch {
        // Ignore futures ticker failure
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
    const wsBase = this.isFuturesSymbol(normalized)
      ? BINANCE_FWS_BASE_URL
      : this.wsBaseUrl;
    const url = `${wsBase}/${stream}`;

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
    const normalized = symbols.map(normalizeSymbolInput).filter(Boolean);
    if (normalized.length === 0) return () => {};

    const spotSet = new Set<string>();
    const futSet = new Set<string>();
    for (const sym of normalized) {
      if (this.isFuturesSymbol(sym)) futSet.add(sym);
      else spotSet.add(sym);
    }

    const unsubs: Array<() => void> = [];
    const bindTickerStream = (targetSet: Set<string>, wsBase: string) => {
      if (targetSet.size === 0) return;
      const url =
        targetSet.size === 1
          ? `${wsBase}/${Array.from(targetSet)[0].toLowerCase()}@miniTicker`
          : `${wsBase}/!miniTicker@arr`;

      unsubs.push(
        createReconnectingWebSocket({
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
        }),
      );
    };

    bindTickerStream(spotSet, this.wsBaseUrl);
    bindTickerStream(futSet, BINANCE_FWS_BASE_URL);

    return () => {
      for (const fn of unsubs) fn();
    };
  }

  private async fetchFullJson<T>(url: string): Promise<T> {
    if (!this.fetchFn) {
      throw new DatafeedError('binance', 'No fetch implementation available.');
    }
    const res = await this.fetchFn(url);
    if (!res.ok) {
      throw new DatafeedError('binance', `HTTP ${res.status} ${res.statusText} for ${url}`);
    }
    return (await res.json()) as T;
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
