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

export const BYBIT_REST_BASE_URL = 'https://api.bybit.com';
export const BYBIT_WS_SPOT_URL = 'wss://stream.bybit.com/v5/public/spot';
export const BYBIT_WS_LINEAR_URL = 'wss://stream.bybit.com/v5/public/linear';

const INTERVAL_TO_BYBIT: Record<Interval, string> = {
  '1m': '1',
  '3m': '3',
  '5m': '5',
  '15m': '15',
  '30m': '30',
  '1h': '60',
  '2h': '120',
  '4h': '240',
  '1d': 'D',
  '1w': 'W',
};

export interface BybitDatafeedOptions {
  fetchFn?: typeof fetch;
  wsFactory?: WsFactory;
  baseUrl?: string;
  wsSpotUrl?: string;
  wsLinearUrl?: string;
  maxReconnectAttempts?: number;
  reconnectBaseDelayMs?: number;
}

interface BybitEnvelope<T> {
  retCode: number;
  retMsg?: string;
  result: T;
}

interface BybitInstrumentRaw {
  symbol: string;
  baseCoin?: string;
  quoteCoin?: string;
  contractType?: string;
  status?: string;
  priceFilter?: { tickSize?: string };
}

interface BybitTickerRaw {
  symbol: string;
  lastPrice?: string;
  prevPrice24h?: string;
  price24hPcnt?: string;
  highPrice24h?: string;
  lowPrice24h?: string;
  volume24h?: string;
}

interface BybitWsMessage {
  topic?: string;
  type?: string;
  data?: unknown;
}

interface BybitWsKline {
  start: number;
  open: string;
  high: string;
  low: string;
  close: string;
  volume: string;
}

export class BybitDatafeed implements IDatafeed {
  public readonly id = 'bybit';

  private fetchFn: typeof fetch | undefined;
  private readonly wsFactory: WsFactory | undefined;
  private readonly baseUrl: string;
  private readonly wsSpotUrl: string;
  private readonly wsLinearUrl: string;
  private readonly maxReconnectAttempts: number;
  private readonly reconnectBaseDelayMs: number;

  private catalogCache: SymbolInfo[] | null = null;
  private catalogPromise: Promise<SymbolInfo[]> | null = null;
  private catalogLoadedAt = 0;
  private catalogEpoch = 0;
  private linearOnlySymbols = new Set<string>();

  constructor(options: BybitDatafeedOptions = {}) {
    this.fetchFn = options.fetchFn ?? getDefaultFetch();
    this.wsFactory = options.wsFactory;
    this.baseUrl = (options.baseUrl ?? BYBIT_REST_BASE_URL).replace(/\/+$/, '');
    this.wsSpotUrl = options.wsSpotUrl ?? BYBIT_WS_SPOT_URL;
    this.wsLinearUrl = options.wsLinearUrl ?? BYBIT_WS_LINEAR_URL;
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
    return measureEndpointPing(
      this.fetchFn,
      `${this.baseUrl}/v5/market/time`,
      'bybit',
    );
  }

  public async getSymbols(query?: string): Promise<SymbolInfo[]> {
    const catalog = await this.loadCatalog();
    return searchCatalogSymbols(catalog, query, 'Bybit', 'crypto');
  }

  private parseTarget(symbol: string): {
    pair: string;
    ticker: string;
    isPerp: boolean;
    category: 'spot' | 'linear';
  } {
    const parsed = parseQualifiedSymbol(symbol);
    const pair = parsed.pair;
    const isExplicitPerp = parsed.market === 'perp';
    const isBuiltinPerp = !isExplicitPerp && findBuiltinSymbol(pair)?.market === 'perp';
    const isLinearOnly = !isExplicitPerp && this.linearOnlySymbols.has(pair);
    const isPerp = isExplicitPerp || isLinearOnly || isBuiltinPerp;
    const ticker = isExplicitPerp ? `${pair}.P` : pair;
    return { pair, ticker, isPerp, category: isPerp ? 'linear' : 'spot' };
  }

  public async resolveSymbol(symbol: string): Promise<SymbolInfo | null> {
    const target = this.parseTarget(symbol);
    if (!target.pair) return null;

    if (this.isCatalogFresh() && this.catalogCache) {
      const cached = this.catalogCache.find((item) => item.symbol === target.ticker);
      if (cached) return cached;
      if (!target.isPerp) {
        const pairCached = this.catalogCache.find((item) => item.symbol === target.pair);
        if (pairCached) return pairCached;
      }
    }

    try {
      const res = await this.fetchBybit<{ list?: BybitInstrumentRaw[] }>(
        `/v5/market/instruments-info?category=${target.category}&symbol=${encodeURIComponent(target.pair)}`,
      );
      const info = res.list?.find(
        (item) => normalizeSymbolInput(item.symbol) === target.pair,
      );
      if (info && (!info.status || info.status === 'Trading')) {
        return this.mapInstrument(
          info,
          target.isPerp ? 'perp' : 'spot',
          target.ticker.endsWith('.P'),
        );
      }
    } catch {
      // Fallback below
    }

    const builtin = findBuiltinSymbol(target.pair);
    if (!builtin) return null;
    const info = toSymbolInfo(
      builtin,
      'Bybit',
      builtin.category === 'crypto' ? 'crypto' : undefined,
      target.isPerp ? 'perp' : undefined,
    );
    if (target.ticker.endsWith('.P')) {
      return {
        ...info,
        symbol: target.ticker,
        ticker: target.ticker,
        qualifiedSymbol: formatQualifiedSymbol('bybit', target.ticker, 'perp'),
        market: 'perp',
        name: `${info.name} Perpetual Contract`,
      };
    }
    return {
      ...info,
      qualifiedSymbol: formatQualifiedSymbol('bybit', info.symbol, info.market),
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
        const [spotSettled, linearSettled] = await Promise.allSettled([
          this.fetchBybit<{ list?: BybitInstrumentRaw[] }>(
            '/v5/market/instruments-info?category=spot&limit=1000',
          ),
          this.fetchBybit<{ list?: BybitInstrumentRaw[] }>(
            '/v5/market/instruments-info?category=linear&limit=1000',
          ),
        ]);

        const deduped = new Map<string, SymbolInfo>();
        const spotPairs = new Set<string>();

        if (spotSettled.status === 'fulfilled') {
          for (const item of spotSettled.value.list ?? []) {
            if (item.status && item.status !== 'Trading') continue;
            const mapped = this.mapInstrument(item, 'spot', false);
            if (!mapped.symbol || deduped.has(mapped.symbol)) continue;
            deduped.set(mapped.symbol, mapped);
            spotPairs.add(mapped.symbol);
          }
        }

        if (linearSettled.status === 'fulfilled') {
          for (const item of linearSettled.value.list ?? []) {
            if (item.status && item.status !== 'Trading') continue;
            if (item.contractType && item.contractType !== 'LinearPerpetual') continue;
            const pair = normalizeSymbolInput(item.symbol);
            if (!pair) continue;
            const cls = classifySymbolAsset(item.baseCoin, pair);
            if (cls.tradfi && !spotPairs.has(pair)) {
              this.linearOnlySymbols.add(pair);
              if (!deduped.has(pair)) {
                deduped.set(pair, this.mapInstrument(item, 'perp', false));
              }
              continue;
            }
            const perpSymbol = `${pair}.P`;
            if (!spotPairs.has(pair)) {
              this.linearOnlySymbols.add(pair);
            }
            if (!deduped.has(perpSymbol)) {
              deduped.set(perpSymbol, this.mapInstrument(item, 'perp', true));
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
        // Fallback below
      }

      return searchBuiltinSymbols('', 'Bybit', 'crypto');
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

  private mapInstrument(
    info: BybitInstrumentRaw,
    market: 'spot' | 'perp',
    useDotP: boolean,
  ): SymbolInfo {
    const pair = normalizeSymbolInput(info.symbol);
    const displaySymbol = useDotP ? `${pair}.P` : pair;
    const builtin = findBuiltinSymbol(pair);
    const baseAsset = info.baseCoin ?? builtin?.baseAsset;
    const quoteAsset = info.quoteCoin ?? builtin?.quoteAsset;
    const cls = classifySymbolAsset(baseAsset, pair);
    const baseName =
      builtin?.name ??
      (baseAsset && quoteAsset ? `${baseAsset} / ${quoteAsset}` : pair);
    const name =
      market === 'perp' && !/PERPETUAL/i.test(baseName)
        ? `${baseName} Perpetual Contract`
        : baseName;

    return {
      symbol: displaySymbol,
      ticker: displaySymbol,
      qualifiedSymbol: `BYBIT:${displaySymbol}`,
      name,
      exchange: 'Bybit',
      type: cls.category === 'crypto' ? 'crypto' : cls.category,
      category: cls.category,
      market,
      tradfi: cls.tradfi,
      pricescale: tickSizeToPricescale(info.priceFilter?.tickSize),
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
      category: target.category,
      symbol: target.pair,
      interval: INTERVAL_TO_BYBIT[req.interval],
      limit: String(limit),
    });
    if (req.to !== undefined) {
      params.set('end', String(Math.floor(req.to * 1000)));
    }

    const res = await this.fetchBybit<{ list?: string[][] }>(
      `/v5/market/kline?${params.toString()}`,
    );
    const rows = Array.isArray(res.list) ? res.list : [];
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
    const linearMap = new Map<string, string[]>();

    for (const sym of symbols) {
      const target = this.parseTarget(sym);
      if (!target.pair) continue;
      const map = target.isPerp ? linearMap : spotMap;
      const list = map.get(target.pair) ?? [];
      list.push(sym);
      map.set(target.pair, list);
    }

    const out: Ticker24h[] = [];
    const fetchCategory = async (
      category: 'spot' | 'linear',
      map: Map<string, string[]>,
    ) => {
      if (map.size === 0) return;
      try {
        const res = await this.fetchBybit<{ list?: BybitTickerRaw[] }>(
          `/v5/market/tickers?category=${category}`,
        );
        for (const item of res.list ?? []) {
          const keys = map.get(item.symbol);
          if (!keys) continue;
          const mapped = this.mapTicker(item.symbol, item);
          if (!mapped) continue;
          for (const key of keys) {
            out.push({ ...mapped, symbol: key });
          }
        }
      } catch {
        // Ignore category ticker failure
      }
    };

    await Promise.all([
      fetchCategory('spot', spotMap),
      fetchCategory('linear', linearMap),
    ]);
    return out;
  }

  public subscribeBars(
    symbol: string,
    interval: Interval,
    onBar: BarCallback,
  ): () => void {
    const target = this.parseTarget(symbol);
    const wsUrl = target.isPerp ? this.wsLinearUrl : this.wsSpotUrl;
    const topic = `kline.${INTERVAL_TO_BYBIT[interval]}.${target.pair}`;
    let pingTimer: ReturnType<typeof setInterval> | null = null;

    const unsub = createReconnectingWebSocket({
      url: wsUrl,
      wsFactory: this.wsFactory,
      maxReconnectAttempts: this.maxReconnectAttempts,
      reconnectBaseDelayMs: this.reconnectBaseDelayMs,
      onOpen: (ws) => {
        ws.send(JSON.stringify({ op: 'subscribe', args: [topic] }));
        if (pingTimer) clearInterval(pingTimer);
        pingTimer = setInterval(() => {
          if (ws.readyState === 1) {
            ws.send(JSON.stringify({ op: 'ping' }));
          }
        }, 20_000);
      },
      onBeforeClose: (ws) => {
        ws.send(JSON.stringify({ op: 'unsubscribe', args: [topic] }));
      },
      onMessage: (raw) => {
        try {
          const msg = JSON.parse(raw) as BybitWsMessage;
          if (msg.topic !== topic || !Array.isArray(msg.data)) return;
          for (const entry of msg.data as BybitWsKline[]) {
            if (!entry || entry.start === undefined) continue;
            onBar({
              time: Math.floor(Number(entry.start) / 1000),
              open: Number(entry.open),
              high: Number(entry.high),
              low: Number(entry.low),
              close: Number(entry.close),
              volume: Number(entry.volume),
            });
          }
        } catch {
          // Ignore malformed WS payloads
        }
      },
    });

    return () => {
      if (pingTimer) {
        clearInterval(pingTimer);
        pingTimer = null;
      }
      unsub();
    };
  }

  public subscribeTickers(
    symbols: string[],
    onTicker: TickerCallback,
  ): () => void {
    const spotMap = new Map<string, string[]>();
    const linearMap = new Map<string, string[]>();

    for (const sym of symbols) {
      const target = this.parseTarget(sym);
      if (!target.pair) continue;
      const map = target.isPerp ? linearMap : spotMap;
      const list = map.get(target.pair) ?? [];
      list.push(sym);
      map.set(target.pair, list);
    }

    const unsubs: Array<() => void> = [];
    const bindCategory = (wsUrl: string, map: Map<string, string[]>) => {
      if (map.size === 0) return;
      const args = Array.from(map.keys()).map((pair) => `tickers.${pair}`);
      const stateByPair = new Map<string, BybitTickerRaw>();
      let pingTimer: ReturnType<typeof setInterval> | null = null;

      const sendChunked = (
        ws: { send: (data: string) => void },
        op: 'subscribe' | 'unsubscribe',
      ) => {
        for (let i = 0; i < args.length; i += 10) {
          ws.send(JSON.stringify({ op, args: args.slice(i, i + 10) }));
        }
      };

      const unsub = createReconnectingWebSocket({
        url: wsUrl,
        wsFactory: this.wsFactory,
        maxReconnectAttempts: this.maxReconnectAttempts,
        reconnectBaseDelayMs: this.reconnectBaseDelayMs,
        onOpen: (ws) => {
          sendChunked(ws, 'subscribe');
          if (pingTimer) clearInterval(pingTimer);
          pingTimer = setInterval(() => {
            if (ws.readyState === 1) {
              ws.send(JSON.stringify({ op: 'ping' }));
            }
          }, 20_000);
        },
        onBeforeClose: (ws) => {
          sendChunked(ws, 'unsubscribe');
        },
        onMessage: (raw) => {
          try {
            const msg = JSON.parse(raw) as BybitWsMessage;
            if (!msg.topic?.startsWith('tickers.') || !msg.data || typeof msg.data !== 'object') {
              return;
            }
            const pair = msg.topic.slice('tickers.'.length);
            const keys = map.get(pair);
            if (!keys) return;
            const prev = stateByPair.get(pair) ?? { symbol: pair };
            const merged: BybitTickerRaw = {
              ...prev,
              ...(msg.data as Partial<BybitTickerRaw>),
              symbol: pair,
            };
            stateByPair.set(pair, merged);
            const mapped = this.mapTicker(pair, merged);
            if (!mapped) return;
            for (const key of keys) {
              onTicker({ ...mapped, symbol: key });
            }
          } catch {
            // Ignore malformed WS payloads
          }
        },
      });

      unsubs.push(() => {
        if (pingTimer) {
          clearInterval(pingTimer);
          pingTimer = null;
        }
        unsub();
      });
    };

    bindCategory(this.wsSpotUrl, spotMap);
    bindCategory(this.wsLinearUrl, linearMap);

    return () => {
      for (const fn of unsubs) fn();
    };
  }

  private mapTicker(symbol: string, raw: BybitTickerRaw): Ticker24h | null {
    const lastPrice = Number(raw.lastPrice);
    if (!Number.isFinite(lastPrice) || lastPrice <= 0) return null;
    const prev24h = Number(raw.prevPrice24h);
    const priceChange =
      Number.isFinite(prev24h) && prev24h > 0 ? lastPrice - prev24h : 0;
    const rawPct = Number(raw.price24hPcnt);
    const priceChangePercent = Number.isFinite(rawPct)
      ? Number((rawPct * 100).toFixed(2))
      : Number.isFinite(prev24h) && prev24h > 0
        ? Number(((priceChange / prev24h) * 100).toFixed(2))
        : 0;
    return {
      symbol,
      lastPrice,
      priceChange,
      priceChangePercent,
      high24h: Number(raw.highPrice24h) || lastPrice,
      low24h: Number(raw.lowPrice24h) || lastPrice,
      volume24h: Number(raw.volume24h) || 0,
    };
  }

  private async fetchBybit<T>(pathAndQuery: string): Promise<T> {
    if (!this.fetchFn) {
      throw new DatafeedError('bybit', 'No fetch implementation available.');
    }
    const url = `${this.baseUrl}${pathAndQuery}`;
    let res: Response;
    try {
      res = await this.fetchFn(url);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      throw new DatafeedError('bybit', `Network request failed for ${pathAndQuery}: ${msg}`, err);
    }
    if (!res.ok) {
      throw new DatafeedError('bybit', `HTTP ${res.status} ${res.statusText} for ${pathAndQuery}`);
    }
    const body = (await res.json()) as BybitEnvelope<T>;
    if (body.retCode !== 0) {
      throw new DatafeedError(
        'bybit',
        `Bybit API error (${body.retCode}): ${body.retMsg || 'Unknown error'}`,
      );
    }
    return body.result;
  }
}
