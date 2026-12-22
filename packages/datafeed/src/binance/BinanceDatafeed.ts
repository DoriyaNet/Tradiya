import {
  formatQualifiedSymbol,
  parseQualifiedSymbol,
  type Bar,
  type BarCallback,
  type HistoryRequest,
  type HistoryResponse,
  type IDatafeed,
  type Interval,
  type SymbolInfo,
  type Ticker24h,
  type TickerCallback,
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
  measureEndpointPing,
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

interface BinanceTarget {
  pair: string;
  ticker: string;
  isPerp: boolean;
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
  private futuresOnlySymbols = new Set<string>();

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

  public async ping(): Promise<number> {
    let lastErr: unknown;
    for (const baseUrl of this.baseUrls) {
      try {
        return await measureEndpointPing(
          this.fetchFn,
          `${baseUrl.replace(/\/+$/, '')}/api/v3/ping`,
          'binance',
        );
      } catch (err) {
        lastErr = err;
      }
    }
    throw lastErr instanceof Error
      ? lastErr
      : new DatafeedError('binance', 'Binance ping failed');
  }

  public async getSymbols(query?: string): Promise<SymbolInfo[]> {
    const catalog = await this.loadCatalog();
    return searchCatalogSymbols(catalog, query, 'Binance', 'crypto');
  }

  private parseTarget(symbol: string): BinanceTarget {
    const parsed = parseQualifiedSymbol(symbol);
    const pair = parsed.pair;
    const isExplicitPerp = parsed.market === 'perp';
    const isBuiltinPerp = !isExplicitPerp && findBuiltinSymbol(pair)?.market === 'perp';
    const isFuturesOnly = !isExplicitPerp && this.futuresOnlySymbols.has(pair);
    const isPerp = isExplicitPerp || isFuturesOnly || isBuiltinPerp;
    const ticker = isExplicitPerp ? `${pair}.P` : pair;
    return { pair, ticker, isPerp };
  }

  public async resolveSymbol(symbol: string): Promise<SymbolInfo | null> {
    const target = this.parseTarget(symbol);
    if (!target.pair) return null;

    if (this.isCatalogFresh() && this.catalogCache) {
      const cached = this.catalogCache.find(
        (item) => item.symbol === target.ticker,
      );
      if (cached) return cached;
      if (!target.isPerp) {
        const pairCached = this.catalogCache.find((item) => item.symbol === target.pair);
        if (pairCached) return pairCached;
      }
    }

    if (target.isPerp) {
      try {
        const data = await this.fetchFullJson<BinanceExchangeInfoResponse>(
          `${BINANCE_FAPI_BASE_URL}/fapi/v1/exchangeInfo`,
        );
        const info = data.symbols?.find(
          (item) => normalizeSymbolInput(item.symbol) === target.pair,
        );
        if (info && (!info.status || info.status === 'TRADING')) {
          const isExplicitDotP = target.ticker.endsWith('.P');
          const cls = classifySymbolAsset(info.baseAsset, target.pair, {
            contractType: info.contractType,
          });
          if (cls.tradfi || info.contractType === 'TRADIFI_PERPETUAL') {
            this.futuresOnlySymbols.add(target.pair);
          }
          return this.mapExchangeSymbol(info, 'perp', isExplicitDotP);
        }
      } catch {
        // Fall through to spot lookup / builtin fallback
      }
    }

    try {
      const data = await this.fetchJson<BinanceExchangeInfoResponse>(
        `/api/v3/exchangeInfo?symbol=${encodeURIComponent(target.pair)}`,
      );
      const info =
        data.symbols?.find((item) => normalizeSymbolInput(item.symbol) === target.pair) ??
        data.symbols?.[0];
      if (info && (!info.status || info.status === 'TRADING')) {
        return this.mapExchangeSymbol(info, 'spot', false);
      }
    } catch {
      // Fall back to builtin symbols when live lookup fails
    }

    const builtin = findBuiltinSymbol(target.pair);
    if (!builtin) return null;
    const baseInfo = toSymbolInfo(
      builtin,
      'Binance',
      builtin.category === 'crypto' ? 'crypto' : undefined,
      target.isPerp ? 'perp' : undefined,
    );
    if (target.ticker.endsWith('.P')) {
      return {
        ...baseInfo,
        symbol: target.ticker,
        ticker: target.ticker,
        market: 'perp',
        qualifiedSymbol: formatQualifiedSymbol('binance', target.ticker, 'perp'),
        name: `${baseInfo.name} PERPETUAL CONTRACT`,
      };
    }
    return {
      ...baseInfo,
      qualifiedSymbol: formatQualifiedSymbol(
        'binance',
        baseInfo.symbol,
        baseInfo.market,
      ),
    };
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
        const fetchSpot = async (): Promise<BinanceExchangeInfoResponse> => {
          try {
            const res = await this.fetchJson<BinanceExchangeInfoResponse>(
              '/api/v3/exchangeInfo?permissions=SPOT',
            );
            if (!Array.isArray(res.symbols) || res.symbols.length === 0) {
              return await this.fetchJson<BinanceExchangeInfoResponse>(
                '/api/v3/exchangeInfo',
              );
            }
            return res;
          } catch {
            return await this.fetchJson<BinanceExchangeInfoResponse>(
              '/api/v3/exchangeInfo',
            );
          }
        };

        const [spotSettled, fapiSettled] = await Promise.allSettled([
          fetchSpot(),
          this.fetchFullJson<BinanceExchangeInfoResponse>(
            `${BINANCE_FAPI_BASE_URL}/fapi/v1/exchangeInfo`,
          ),
        ]);

        const deduped = new Map<string, SymbolInfo>();
        const spotPairs = new Set<string>();

        if (spotSettled.status === 'fulfilled') {
          for (const item of spotSettled.value.symbols ?? []) {
            if (item.status !== 'TRADING') continue;
            const mapped = this.mapExchangeSymbol(item, 'spot', false);
            if (!mapped.symbol || deduped.has(mapped.symbol)) continue;
            deduped.set(mapped.symbol, mapped);
            spotPairs.add(mapped.symbol);
          }
        }

        if (fapiSettled.status === 'fulfilled') {
          for (const item of fapiSettled.value.symbols ?? []) {
            if (item.status !== 'TRADING') continue;
            const pair = normalizeSymbolInput(item.symbol);
            if (!pair) continue;
            const cls = classifySymbolAsset(item.baseAsset, pair, {
              contractType: item.contractType,
            });
            const isTradfi =
              item.contractType === 'TRADIFI_PERPETUAL' || cls.tradfi;
            const isPerpContract =
              item.contractType === 'PERPETUAL' ||
              item.contractType === 'TRADIFI_PERPETUAL' ||
              isTradfi;
            if (!isPerpContract) continue;

            if (isTradfi && !spotPairs.has(pair)) {
              this.futuresOnlySymbols.add(pair);
              if (!deduped.has(pair)) {
                deduped.set(pair, this.mapExchangeSymbol(item, 'perp', false));
              }
              continue;
            }

            // Crypto USD-M Perpetual contracts use TradingView-style `.P` suffix
            const perpSymbol = `${pair}.P`;
            if (!spotPairs.has(pair)) {
              this.futuresOnlySymbols.add(pair);
            }
            if (!deduped.has(perpSymbol)) {
              deduped.set(perpSymbol, this.mapExchangeSymbol(item, 'perp', true));
            }
          }
        }

        if (deduped.size > 0) {
          const sorted = sortCatalogSymbols(Array.from(deduped.values()));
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
    useDotP = false,
  ): SymbolInfo {
    const pair = normalizeSymbolInput(info.symbol);
    const displaySymbol = useDotP ? `${pair}.P` : pair;
    const priceFilter = info.filters?.find((f) => f.filterType === 'PRICE_FILTER');
    const pricescale = tickSizeToPricescale(priceFilter?.tickSize);
    const builtin = findBuiltinSymbol(pair);
    const baseAsset = info.baseAsset ?? builtin?.baseAsset;
    const quoteAsset = info.quoteAsset ?? builtin?.quoteAsset;
    const cls = classifySymbolAsset(baseAsset, pair, {
      contractType: info.contractType,
    });
    const baseName =
      builtin?.name ??
      (baseAsset && quoteAsset ? `${baseAsset} / ${quoteAsset}` : pair);
    const name =
      market === 'perp' && !/PERPETUAL/i.test(baseName)
        ? `${baseName} PERPETUAL CONTRACT`
        : baseName;

    return {
      symbol: displaySymbol,
      ticker: displaySymbol,
      qualifiedSymbol: `BINANCE:${displaySymbol}`,
      name,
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
    const target = this.parseTarget(req.symbol);
    const limit = Math.max(1, Math.min(req.limit ?? 500, 1000));

    const params = new URLSearchParams({
      symbol: target.pair,
      interval: req.interval,
      limit: String(limit),
    });
    if (req.to !== undefined) {
      params.set('endTime', String(Math.floor(req.to * 1000)));
    }

    let rows: BinanceKlineRow[];
    if (target.isPerp) {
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
          this.futuresOnlySymbols.add(target.pair);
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
    const spotMap = new Map<string, string[]>();
    const futMap = new Map<string, string[]>();

    for (const sym of symbols) {
      const target = this.parseTarget(sym);
      if (!target.pair) continue;
      const map = target.isPerp ? futMap : spotMap;
      const list = map.get(target.pair) ?? [];
      list.push(sym);
      map.set(target.pair, list);
    }

    if (spotMap.size === 0 && futMap.size === 0) return [];

    const out: Ticker24h[] = [];
    const emitRaw = (raw: BinanceTicker24hRaw, map: Map<string, string[]>) => {
      const keys = map.get(raw.symbol);
      if (!keys) return;
      for (const key of keys) {
        out.push({
          symbol: key,
          lastPrice: Number(raw.lastPrice),
          priceChange: Number(raw.priceChange),
          priceChangePercent: Number(raw.priceChangePercent),
          high24h: Number(raw.highPrice),
          low24h: Number(raw.lowPrice),
          volume24h: Number(raw.volume),
        });
      }
    };

    const spotSymbols = Array.from(spotMap.keys());
    const futSymbols = Array.from(futMap.keys());

    const tasks: Promise<void>[] = [];

    if (spotSymbols.length === 1) {
      tasks.push(
        (async () => {
          try {
            const item = await this.fetchJson<BinanceTicker24hRaw>(
              `/api/v3/ticker/24hr?symbol=${encodeURIComponent(spotSymbols[0])}`,
            );
            emitRaw(item, spotMap);
          } catch {
            // Ignore single spot ticker failure
          }
        })(),
      );
    } else if (spotSymbols.length > 1) {
      tasks.push(
        (async () => {
          const encoded = encodeURIComponent(JSON.stringify(spotSymbols));
          try {
            const batch = await this.fetchJson<BinanceTicker24hRaw[]>(
              `/api/v3/ticker/24hr?symbols=${encoded}`,
            );
            for (const item of batch) emitRaw(item, spotMap);
          } catch {
            try {
              const all = await this.fetchJson<BinanceTicker24hRaw[]>('/api/v3/ticker/24hr');
              for (const item of all) emitRaw(item, spotMap);
            } catch {
              // Ignore spot fallback failure
            }
          }
        })(),
      );
    }

    if (futSymbols.length === 1) {
      tasks.push(
        (async () => {
          try {
            const item = await this.fetchFullJson<BinanceTicker24hRaw>(
              `${BINANCE_FAPI_BASE_URL}/fapi/v1/ticker/24hr?symbol=${encodeURIComponent(futSymbols[0])}`,
            );
            emitRaw(item, futMap);
          } catch {
            // Ignore single futures ticker failure
          }
        })(),
      );
    } else if (futSymbols.length > 1) {
      tasks.push(
        (async () => {
          try {
            const all = await this.fetchFullJson<BinanceTicker24hRaw[]>(
              `${BINANCE_FAPI_BASE_URL}/fapi/v1/ticker/24hr`,
            );
            for (const item of all) emitRaw(item, futMap);
          } catch {
            // Ignore futures ticker failure
          }
        })(),
      );
    }

    await Promise.all(tasks);
    return out;
  }

  public subscribeBars(
    symbol: string,
    interval: Interval,
    onBar: BarCallback,
  ): () => void {
    const target = this.parseTarget(symbol);
    const stream = `${target.pair.toLowerCase()}@kline_${interval}`;
    const wsBase = target.isPerp ? BINANCE_FWS_BASE_URL : this.wsBaseUrl;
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
    const spotMap = new Map<string, string[]>();
    const futMap = new Map<string, string[]>();

    for (const sym of symbols) {
      const target = this.parseTarget(sym);
      if (!target.pair) continue;
      const map = target.isPerp ? futMap : spotMap;
      const list = map.get(target.pair) ?? [];
      list.push(sym);
      map.set(target.pair, list);
    }

    if (spotMap.size === 0 && futMap.size === 0) return () => {};

    const unsubs: Array<() => void> = [];
    const bindTickerStream = (targetMap: Map<string, string[]>, wsBase: string) => {
      if (targetMap.size === 0) return;
      const url =
        targetMap.size === 1
          ? `${wsBase}/${Array.from(targetMap.keys())[0].toLowerCase()}@miniTicker`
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
                if (!item || !item.s) continue;
                const keys = targetMap.get(item.s);
                if (!keys) continue;
                const lastPrice = Number(item.c);
                const openPrice = Number(item.o);
                const priceChange = lastPrice - openPrice;
                const priceChangePercent =
                  openPrice > 0 ? Number(((priceChange / openPrice) * 100).toFixed(2)) : 0;

                for (const key of keys) {
                  onTicker({
                    symbol: key,
                    lastPrice,
                    priceChange,
                    priceChangePercent,
                    high24h: Number(item.h),
                    low24h: Number(item.l),
                    volume24h: Number(item.v),
                  });
                }
              }
            } catch {
              // Ignore malformed WS payloads
            }
          },
        }),
      );
    };

    bindTickerStream(spotMap, this.wsBaseUrl);
    bindTickerStream(futMap, BINANCE_FWS_BASE_URL);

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
