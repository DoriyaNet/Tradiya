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

export const BITGET_REST_BASE_URL = 'https://api.bitget.com';
export const BITGET_WS_PUBLIC_URL = 'wss://ws.bitget.com/v2/ws/public';
const BITGET_PRODUCT_TYPE = 'USDT-FUTURES';

const INTERVAL_TO_BITGET_SPOT: Record<Interval, string> = {
  '1m': '1min',
  '3m': '3min',
  '5m': '5min',
  '15m': '15min',
  '30m': '30min',
  '1h': '1h',
  '2h': '2h',
  '4h': '4h',
  '1d': '1day',
  '1w': '1week',
};

const INTERVAL_TO_BITGET_MIX: Record<Interval, string> = {
  '1m': '1m',
  '3m': '3m',
  '5m': '5m',
  '15m': '15m',
  '30m': '30m',
  '1h': '1H',
  '2h': '2H',
  '4h': '4H',
  '1d': '1D',
  '1w': '1W',
};

const INTERVAL_TO_BITGET_WS: Record<Interval, string> = {
  '1m': 'candle1m',
  '3m': 'candle3m',
  '5m': 'candle5m',
  '15m': 'candle15m',
  '30m': 'candle30m',
  '1h': 'candle1H',
  '2h': 'candle2H',
  '4h': 'candle4H',
  '1d': 'candle1D',
  '1w': 'candle1W',
};

export interface BitgetDatafeedOptions {
  fetchFn?: typeof fetch;
  wsFactory?: WsFactory;
  baseUrl?: string;
  wsUrl?: string;
  maxReconnectAttempts?: number;
  reconnectBaseDelayMs?: number;
}

interface BitgetEnvelope<T> {
  code: string;
  msg?: string;
  data: T;
}

interface BitgetSpotSymbolRaw {
  symbol: string;
  baseCoin?: string;
  quoteCoin?: string;
  pricePrecision?: string;
  status?: string;
}

interface BitgetMixContractRaw {
  symbol: string;
  baseCoin?: string;
  quoteCoin?: string;
  pricePlace?: string;
  priceEndStep?: string;
  symbolStatus?: string;
}

interface BitgetTickerRaw {
  symbol?: string;
  instId?: string;
  lastPr?: string;
  open24h?: string;
  high24h?: string;
  low24h?: string;
  baseVolume?: string;
  change24h?: string;
}

interface BitgetWsMessage {
  arg?: {
    instType?: string;
    channel?: string;
    instId?: string;
  };
  data?: unknown[];
}

function precisionToPricescale(precision?: string | number): number {
  const n = Number(precision);
  if (!Number.isFinite(n) || n < 0 || n > 12) return 100;
  return Math.max(1, Math.round(Math.pow(10, Math.floor(n))));
}

export class BitgetDatafeed implements IDatafeed {
  public readonly id = 'bitget';

  private fetchFn: typeof fetch | undefined;
  private readonly wsFactory: WsFactory | undefined;
  private readonly baseUrl: string;
  private readonly wsUrl: string;
  private readonly maxReconnectAttempts: number;
  private readonly reconnectBaseDelayMs: number;

  private catalogCache: SymbolInfo[] | null = null;
  private catalogPromise: Promise<SymbolInfo[]> | null = null;
  private catalogLoadedAt = 0;
  private catalogEpoch = 0;
  private futuresOnlySymbols = new Set<string>();

  constructor(options: BitgetDatafeedOptions = {}) {
    this.fetchFn = options.fetchFn ?? getDefaultFetch();
    this.wsFactory = options.wsFactory;
    this.baseUrl = (options.baseUrl ?? BITGET_REST_BASE_URL).replace(/\/+$/, '');
    this.wsUrl = options.wsUrl ?? BITGET_WS_PUBLIC_URL;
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
      `${this.baseUrl}/api/v2/public/time`,
      'bitget',
    );
  }

  public async getSymbols(query?: string): Promise<SymbolInfo[]> {
    const catalog = await this.loadCatalog();
    return searchCatalogSymbols(catalog, query, 'Bitget', 'crypto');
  }

  private parseTarget(symbol: string): {
    pair: string;
    ticker: string;
    isPerp: boolean;
  } {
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
      const cached = this.catalogCache.find((item) => item.symbol === target.ticker);
      if (cached) return cached;
      if (!target.isPerp) {
        const pairCached = this.catalogCache.find((item) => item.symbol === target.pair);
        if (pairCached) return pairCached;
      }
    }

    const builtin = findBuiltinSymbol(target.pair);
    if (builtin) {
      const info = toSymbolInfo(
        builtin,
        'Bitget',
        builtin.category === 'crypto' ? 'crypto' : undefined,
        target.isPerp ? 'perp' : undefined,
      );
      if (target.ticker.endsWith('.P')) {
        return {
          ...info,
          symbol: target.ticker,
          ticker: target.ticker,
          qualifiedSymbol: formatQualifiedSymbol('bitget', target.ticker, 'perp'),
          market: 'perp',
          name: `${info.name} PERPETUAL MIX CONTRACT`,
        };
      }
      return {
        ...info,
        qualifiedSymbol: formatQualifiedSymbol('bitget', info.symbol, info.market),
      };
    }

    const cls = classifySymbolAsset(undefined, target.pair);
    return {
      symbol: target.ticker,
      ticker: target.ticker,
      qualifiedSymbol: `BITGET:${target.ticker}`,
      name: target.isPerp ? `${target.pair} PERPETUAL MIX CONTRACT` : target.pair,
      exchange: 'Bitget',
      type: cls.category === 'crypto' ? 'crypto' : cls.category,
      category: cls.category,
      market: target.isPerp ? 'perp' : 'spot',
      tradfi: cls.tradfi,
      pricescale: 100,
      minMove: 1,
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
        const [spotSettled, mixSettled] = await Promise.allSettled([
          this.fetchBitget<BitgetSpotSymbolRaw[]>('/api/v2/spot/public/symbols'),
          this.fetchBitget<BitgetMixContractRaw[]>(
            `/api/v2/mix/market/contracts?productType=${BITGET_PRODUCT_TYPE}`,
          ),
        ]);

        const deduped = new Map<string, SymbolInfo>();
        const spotPairs = new Set<string>();

        if (spotSettled.status === 'fulfilled') {
          for (const item of spotSettled.value ?? []) {
            if (item.status && item.status !== 'online') continue;
            const pair = normalizeSymbolInput(item.symbol);
            if (!pair || deduped.has(pair)) continue;
            const builtin = findBuiltinSymbol(pair);
            const baseAsset = item.baseCoin ?? builtin?.baseAsset;
            const quoteAsset = item.quoteCoin ?? builtin?.quoteAsset;
            const cls = classifySymbolAsset(baseAsset, pair);
            deduped.set(pair, {
              symbol: pair,
              ticker: pair,
              qualifiedSymbol: `BITGET:${pair}`,
              name:
                builtin?.name ??
                (baseAsset && quoteAsset ? `${baseAsset} / ${quoteAsset}` : pair),
              exchange: 'Bitget',
              type: cls.category === 'crypto' ? 'crypto' : cls.category,
              category: cls.category,
              market: 'spot',
              tradfi: cls.tradfi,
              pricescale: precisionToPricescale(item.pricePrecision),
              minMove: 1,
              baseAsset,
              quoteAsset,
              keywords: builtin?.keywords ? [...builtin.keywords] : undefined,
            });
            spotPairs.add(pair);
          }
        }

        if (mixSettled.status === 'fulfilled') {
          for (const item of mixSettled.value ?? []) {
            if (item.symbolStatus && item.symbolStatus !== 'normal') continue;
            const pair = normalizeSymbolInput(item.symbol);
            if (!pair) continue;
            const builtin = findBuiltinSymbol(pair);
            const baseAsset = item.baseCoin ?? builtin?.baseAsset;
            const quoteAsset = item.quoteCoin ?? builtin?.quoteAsset;
            const cls = classifySymbolAsset(baseAsset, pair);

            const tickStep =
              item.priceEndStep && item.pricePlace !== undefined
                ? Number(item.priceEndStep) / Math.pow(10, Number(item.pricePlace))
                : undefined;
            const pricescale =
              tickStep !== undefined && Number.isFinite(tickStep) && tickStep > 0
                ? tickSizeToPricescale(tickStep)
                : precisionToPricescale(item.pricePlace);

            const isTradfiOnly = cls.tradfi && !spotPairs.has(pair);
            if (!spotPairs.has(pair)) {
              this.futuresOnlySymbols.add(pair);
            }
            const displaySymbol = isTradfiOnly ? pair : `${pair}.P`;
            if (deduped.has(displaySymbol)) continue;

            const baseName =
              builtin?.name ??
              (baseAsset && quoteAsset ? `${baseAsset} / ${quoteAsset}` : pair);
            deduped.set(displaySymbol, {
              symbol: displaySymbol,
              ticker: displaySymbol,
              qualifiedSymbol: `BITGET:${displaySymbol}`,
              name: `${baseName} PERPETUAL MIX CONTRACT`,
              exchange: 'Bitget',
              type: cls.category === 'crypto' ? 'crypto' : cls.category,
              category: cls.category,
              market: 'perp',
              tradfi: cls.tradfi,
              pricescale,
              minMove: 1,
              baseAsset,
              quoteAsset,
              keywords: builtin?.keywords ? [...builtin.keywords] : undefined,
            });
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

      return searchBuiltinSymbols('', 'Bitget', 'crypto');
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

  public async getHistory(req: HistoryRequest): Promise<HistoryResponse> {
    const target = this.parseTarget(req.symbol);
    const limit = Math.max(1, Math.min(req.limit ?? 300, 1000));

    let path: string;
    if (target.isPerp) {
      const params = new URLSearchParams({
        symbol: target.pair,
        productType: BITGET_PRODUCT_TYPE,
        granularity: INTERVAL_TO_BITGET_MIX[req.interval],
        limit: String(limit),
      });
      if (req.to !== undefined) {
        params.set('endTime', String(Math.floor(req.to * 1000)));
      }
      path = `/api/v2/mix/market/candles?${params.toString()}`;
    } else {
      const params = new URLSearchParams({
        symbol: target.pair,
        granularity: INTERVAL_TO_BITGET_SPOT[req.interval],
        limit: String(limit),
      });
      if (req.to !== undefined) {
        params.set('endTime', String(Math.floor(req.to * 1000)));
      }
      path = `/api/v2/spot/market/candles?${params.toString()}`;
    }

    const rows = await this.fetchBitget<string[][]>(path);
    const bars: Bar[] = (Array.isArray(rows) ? rows : [])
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
    const mixMap = new Map<string, string[]>();

    for (const sym of symbols) {
      const target = this.parseTarget(sym);
      if (!target.pair) continue;
      const map = target.isPerp ? mixMap : spotMap;
      const list = map.get(target.pair) ?? [];
      list.push(sym);
      map.set(target.pair, list);
    }

    const out: Ticker24h[] = [];
    const fetchList = async (path: string, map: Map<string, string[]>) => {
      if (map.size === 0) return;
      try {
        const rows = await this.fetchBitget<BitgetTickerRaw[]>(path);
        for (const item of rows ?? []) {
          const pair = item.symbol || item.instId;
          if (!pair) continue;
          const keys = map.get(pair);
          if (!keys) continue;
          const mapped = this.mapTicker(pair, item);
          if (!mapped) continue;
          for (const key of keys) {
            out.push({ ...mapped, symbol: key });
          }
        }
      } catch {
        // Ignore ticker failure
      }
    };

    await Promise.all([
      fetchList('/api/v2/spot/market/tickers', spotMap),
      fetchList(
        `/api/v2/mix/market/tickers?productType=${BITGET_PRODUCT_TYPE}`,
        mixMap,
      ),
    ]);
    return out;
  }

  public subscribeBars(
    symbol: string,
    interval: Interval,
    onBar: BarCallback,
  ): () => void {
    const target = this.parseTarget(symbol);
    const instType = target.isPerp ? BITGET_PRODUCT_TYPE : 'SPOT';
    const channel = INTERVAL_TO_BITGET_WS[interval];
    const args = [{ instType, channel, instId: target.pair }];
    let pingTimer: ReturnType<typeof setInterval> | null = null;

    const unsub = createReconnectingWebSocket({
      url: this.wsUrl,
      wsFactory: this.wsFactory,
      maxReconnectAttempts: this.maxReconnectAttempts,
      reconnectBaseDelayMs: this.reconnectBaseDelayMs,
      onOpen: (ws) => {
        ws.send(JSON.stringify({ op: 'subscribe', args }));
        if (pingTimer) clearInterval(pingTimer);
        pingTimer = setInterval(() => {
          if (ws.readyState === 1) {
            ws.send('ping');
          }
        }, 25_000);
      },
      onBeforeClose: (ws) => {
        ws.send(JSON.stringify({ op: 'unsubscribe', args }));
      },
      onMessage: (raw) => {
        if (raw === 'pong') return;
        try {
          const msg = JSON.parse(raw) as BitgetWsMessage;
          if (
            msg.arg?.channel !== channel ||
            msg.arg?.instId !== target.pair ||
            !Array.isArray(msg.data)
          ) {
            return;
          }
          for (const entry of msg.data) {
            if (!Array.isArray(entry) || entry.length < 6) continue;
            onBar({
              time: Math.floor(Number(entry[0]) / 1000),
              open: Number(entry[1]),
              high: Number(entry[2]),
              low: Number(entry[3]),
              close: Number(entry[4]),
              volume: Number(entry[5]),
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
    const argKeyToSymbols = new Map<string, string[]>();
    const args: Array<{ instType: string; channel: string; instId: string }> = [];

    for (const sym of symbols) {
      const target = this.parseTarget(sym);
      if (!target.pair) continue;
      const instType = target.isPerp ? BITGET_PRODUCT_TYPE : 'SPOT';
      const key = `${instType}:${target.pair}`;
      const existing = argKeyToSymbols.get(key);
      if (existing) {
        existing.push(sym);
      } else {
        argKeyToSymbols.set(key, [sym]);
        args.push({ instType, channel: 'ticker', instId: target.pair });
      }
    }

    if (args.length === 0) return () => {};
    let pingTimer: ReturnType<typeof setInterval> | null = null;

    const unsub = createReconnectingWebSocket({
      url: this.wsUrl,
      wsFactory: this.wsFactory,
      maxReconnectAttempts: this.maxReconnectAttempts,
      reconnectBaseDelayMs: this.reconnectBaseDelayMs,
      onOpen: (ws) => {
        ws.send(JSON.stringify({ op: 'subscribe', args }));
        if (pingTimer) clearInterval(pingTimer);
        pingTimer = setInterval(() => {
          if (ws.readyState === 1) {
            ws.send('ping');
          }
        }, 25_000);
      },
      onBeforeClose: (ws) => {
        ws.send(JSON.stringify({ op: 'unsubscribe', args }));
      },
      onMessage: (raw) => {
        if (raw === 'pong') return;
        try {
          const msg = JSON.parse(raw) as BitgetWsMessage;
          if (msg.arg?.channel !== 'ticker' || !Array.isArray(msg.data)) return;
          const key = `${msg.arg.instType}:${msg.arg.instId}`;
          const targets = argKeyToSymbols.get(key);
          if (!targets) return;
          for (const entry of msg.data) {
            const rawTicker = entry as BitgetTickerRaw;
            const mapped = this.mapTicker(msg.arg.instId ?? '', rawTicker);
            if (!mapped) continue;
            for (const symKey of targets) {
              onTicker({ ...mapped, symbol: symKey });
            }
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

  private mapTicker(symbol: string, raw: BitgetTickerRaw): Ticker24h | null {
    const lastPrice = Number(raw.lastPr);
    if (!Number.isFinite(lastPrice) || lastPrice <= 0) return null;
    const open24h = Number(raw.open24h);
    const priceChange =
      Number.isFinite(open24h) && open24h > 0 ? lastPrice - open24h : 0;
    const rawChange = Number(raw.change24h);
    const priceChangePercent = Number.isFinite(rawChange)
      ? Number((rawChange * 100).toFixed(2))
      : Number.isFinite(open24h) && open24h > 0
        ? Number(((priceChange / open24h) * 100).toFixed(2))
        : 0;
    return {
      symbol,
      lastPrice,
      priceChange,
      priceChangePercent,
      high24h: Number(raw.high24h) || lastPrice,
      low24h: Number(raw.low24h) || lastPrice,
      volume24h: Number(raw.baseVolume) || 0,
    };
  }

  private async fetchBitget<T>(pathAndQuery: string): Promise<T> {
    if (!this.fetchFn) {
      throw new DatafeedError('bitget', 'No fetch implementation available.');
    }
    const url = `${this.baseUrl}${pathAndQuery}`;
    let res: Response;
    try {
      res = await this.fetchFn(url);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      throw new DatafeedError('bitget', `Network request failed for ${pathAndQuery}: ${msg}`, err);
    }
    if (!res.ok) {
      throw new DatafeedError('bitget', `HTTP ${res.status} ${res.statusText} for ${pathAndQuery}`);
    }
    const body = (await res.json()) as BitgetEnvelope<T>;
    if (body.code !== '00000') {
      throw new DatafeedError(
        'bitget',
        `Bitget API error (${body.code}): ${body.msg || 'Unknown error'}`,
      );
    }
    return body.data;
  }
}
