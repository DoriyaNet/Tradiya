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

export const GATE_REST_BASE_URL = 'https://api.gateio.ws';
export const GATE_WS_SPOT_URL = 'wss://api.gateio.ws/ws/v4/';
export const GATE_WS_FUTURES_URL = 'wss://fx-ws.gateio.ws/v4/ws/usdt';

const GATE_QUOTE_SUFFIXES = ['USDT', 'USDC', 'USD', 'BTC', 'ETH', 'EUR'] as const;

const INTERVAL_TO_GATE: Record<Interval, string> = {
  '1m': '1m',
  '3m': '5m',
  '5m': '5m',
  '15m': '15m',
  '30m': '30m',
  '1h': '1h',
  '2h': '4h',
  '4h': '4h',
  '1d': '1d',
  '1w': '7d',
};

export function toGatePair(symbol: string): string {
  const parsed = parseQualifiedSymbol(symbol);
  const clean = parsed.pair;
  const builtin = findBuiltinSymbol(clean);
  if (builtin?.baseAsset && builtin?.quoteAsset) {
    return `${builtin.baseAsset}_${builtin.quoteAsset}`;
  }
  for (const quote of GATE_QUOTE_SUFFIXES) {
    if (clean.endsWith(quote) && clean.length > quote.length) {
      return `${clean.slice(0, clean.length - quote.length)}_${quote}`;
    }
  }
  return clean;
}

export function fromGatePair(gatePair: string): string {
  return gatePair.trim().toUpperCase().replace(/_/g, '');
}

export interface GateDatafeedOptions {
  fetchFn?: typeof fetch;
  wsFactory?: WsFactory;
  baseUrl?: string;
  wsSpotUrl?: string;
  wsFuturesUrl?: string;
  maxReconnectAttempts?: number;
  reconnectBaseDelayMs?: number;
}

interface GateSpotPairRaw {
  id: string;
  base?: string;
  quote?: string;
  precision?: number;
  trade_status?: string;
}

interface GateFuturesContractRaw {
  name: string;
  order_price_round?: string;
  mark_price_round?: string;
  in_delisting?: boolean;
}

interface GateFuturesCandleRaw {
  t: number;
  o: string;
  h: string;
  l: string;
  c: string;
  v?: number | string;
}

interface GateSpotTickerRaw {
  currency_pair: string;
  last: string;
  change_percentage?: string;
  high_24h?: string;
  low_24h?: string;
  base_volume?: string;
}

interface GateFuturesTickerRaw {
  contract: string;
  last: string;
  change_percentage?: string;
  high_24h?: string;
  low_24h?: string;
  volume_24h_base?: string;
  volume_24h?: string;
}

interface GateWsMessage {
  channel?: string;
  event?: string;
  result?: unknown;
}

function precisionToPricescale(precision?: number): number {
  if (precision === undefined || !Number.isFinite(precision) || precision < 0) return 100;
  return Math.max(1, Math.round(Math.pow(10, Math.min(10, Math.floor(precision)))));
}

export class GateDatafeed implements IDatafeed {
  public readonly id = 'gate';

  private fetchFn: typeof fetch | undefined;
  private readonly wsFactory: WsFactory | undefined;
  private readonly baseUrl: string;
  private readonly wsSpotUrl: string;
  private readonly wsFuturesUrl: string;
  private readonly maxReconnectAttempts: number;
  private readonly reconnectBaseDelayMs: number;

  private catalogCache: SymbolInfo[] | null = null;
  private catalogPromise: Promise<SymbolInfo[]> | null = null;
  private catalogLoadedAt = 0;
  private catalogEpoch = 0;
  private futuresOnlySymbols = new Set<string>();
  private spotPairMap = new Map<string, string>();
  private futuresContractMap = new Map<string, string>();

  constructor(options: GateDatafeedOptions = {}) {
    this.fetchFn = options.fetchFn ?? getDefaultFetch();
    this.wsFactory = options.wsFactory;
    this.baseUrl = (options.baseUrl ?? GATE_REST_BASE_URL).replace(/\/+$/, '');
    this.wsSpotUrl = options.wsSpotUrl ?? GATE_WS_SPOT_URL;
    this.wsFuturesUrl = options.wsFuturesUrl ?? GATE_WS_FUTURES_URL;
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
      `${this.baseUrl}/api/v4/spot/time`,
      'gate',
    );
  }

  public async getSymbols(query?: string): Promise<SymbolInfo[]> {
    const catalog = await this.loadCatalog();
    return searchCatalogSymbols(catalog, query, 'Gate', 'crypto');
  }

  private parseTarget(symbol: string): {
    pair: string;
    gatePair: string;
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
    const gatePair = isPerp
      ? (this.futuresContractMap.get(pair) ?? toGatePair(pair))
      : (this.spotPairMap.get(pair) ?? toGatePair(pair));
    return { pair, gatePair, ticker, isPerp };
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
        'Gate',
        builtin.category === 'crypto' ? 'crypto' : undefined,
        target.isPerp ? 'perp' : undefined,
      );
      if (target.ticker.endsWith('.P')) {
        return {
          ...info,
          symbol: target.ticker,
          ticker: target.ticker,
          qualifiedSymbol: formatQualifiedSymbol('gate', target.ticker, 'perp'),
          market: 'perp',
          name: `${info.name} PERPETUAL CONTRACT`,
        };
      }
      return {
        ...info,
        qualifiedSymbol: formatQualifiedSymbol('gate', info.symbol, info.market),
      };
    }

    const cls = classifySymbolAsset(undefined, target.pair);
    return {
      symbol: target.ticker,
      ticker: target.ticker,
      qualifiedSymbol: `GATE:${target.ticker}`,
      name: target.isPerp ? `${target.pair} PERPETUAL CONTRACT` : target.pair,
      exchange: 'Gate',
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
        const [spotSettled, futSettled] = await Promise.allSettled([
          this.fetchGate<GateSpotPairRaw[]>('/api/v4/spot/currency_pairs'),
          this.fetchGate<GateFuturesContractRaw[]>('/api/v4/futures/usdt/contracts'),
        ]);

        const deduped = new Map<string, SymbolInfo>();
        const spotPairs = new Set<string>();

        if (spotSettled.status === 'fulfilled') {
          for (const item of spotSettled.value ?? []) {
            if (item.trade_status && item.trade_status !== 'tradable') continue;
            const pair = fromGatePair(item.id);
            if (!pair || deduped.has(pair)) continue;
            this.spotPairMap.set(pair, item.id);
            const builtin = findBuiltinSymbol(pair);
            const baseAsset = item.base ?? builtin?.baseAsset;
            const quoteAsset = item.quote ?? builtin?.quoteAsset;
            const cls = classifySymbolAsset(baseAsset, pair);
            deduped.set(pair, {
              symbol: pair,
              ticker: pair,
              qualifiedSymbol: `GATE:${pair}`,
              name:
                builtin?.name ??
                (baseAsset && quoteAsset ? `${baseAsset} / ${quoteAsset}` : pair),
              exchange: 'Gate',
              type: cls.category === 'crypto' ? 'crypto' : cls.category,
              category: cls.category,
              market: 'spot',
              tradfi: cls.tradfi,
              pricescale: precisionToPricescale(item.precision),
              minMove: 1,
              baseAsset,
              quoteAsset,
              keywords: builtin?.keywords ? [...builtin.keywords] : undefined,
            });
            spotPairs.add(pair);
          }
        }

        if (futSettled.status === 'fulfilled') {
          for (const item of futSettled.value ?? []) {
            if (item.in_delisting) continue;
            const pair = fromGatePair(item.name);
            if (!pair) continue;
            this.futuresContractMap.set(pair, item.name);
            const [basePart, quotePart] = item.name.split('_');
            const builtin = findBuiltinSymbol(pair);
            const baseAsset = basePart || builtin?.baseAsset;
            const quoteAsset = quotePart || builtin?.quoteAsset;
            const cls = classifySymbolAsset(baseAsset, pair);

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
              qualifiedSymbol: `GATE:${displaySymbol}`,
              name: `${baseName} PERPETUAL CONTRACT`,
              exchange: 'Gate',
              type: cls.category === 'crypto' ? 'crypto' : cls.category,
              category: cls.category,
              market: 'perp',
              tradfi: cls.tradfi,
              pricescale: tickSizeToPricescale(
                item.order_price_round ?? item.mark_price_round,
              ),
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

      return searchBuiltinSymbols('', 'Gate', 'crypto');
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
    const limit = Math.max(1, Math.min(req.limit ?? 500, 1000));
    const interval = INTERVAL_TO_GATE[req.interval];

    if (target.isPerp) {
      const params = new URLSearchParams({
        contract: target.gatePair,
        interval,
        limit: String(limit),
      });
      if (req.to !== undefined) {
        params.set('to', String(Math.floor(req.to)));
      }
      const rows = await this.fetchGate<GateFuturesCandleRaw[]>(
        `/api/v4/futures/usdt/candlesticks?${params.toString()}`,
      );
      const bars: Bar[] = (Array.isArray(rows) ? rows : [])
        .map((row) => ({
          time: Math.floor(Number(row.t)),
          open: Number(row.o),
          high: Number(row.h),
          low: Number(row.l),
          close: Number(row.c),
          volume: Number(row.v ?? 0),
        }))
        .sort((a, b) => a.time - b.time);

      return {
        bars,
        noMoreData: bars.length < limit,
      };
    }

    const params = new URLSearchParams({
      currency_pair: target.gatePair,
      interval,
      limit: String(limit),
    });
    if (req.to !== undefined) {
      params.set('to', String(Math.floor(req.to)));
    }
    const rows = await this.fetchGate<string[][]>(
      `/api/v4/spot/candlesticks?${params.toString()}`,
    );
    // Gate Spot candlestick order: [0]=tsSec, [1]=quoteVol, [2]=close, [3]=high, [4]=low, [5]=open, [6]=baseVol
    const bars: Bar[] = (Array.isArray(rows) ? rows : [])
      .map((row) => ({
        time: Math.floor(Number(row[0])),
        open: Number(row[5]),
        high: Number(row[3]),
        low: Number(row[4]),
        close: Number(row[2]),
        volume: Number(row[6] ?? row[1] ?? 0),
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
      const list = map.get(target.gatePair) ?? [];
      list.push(sym);
      map.set(target.gatePair, list);
    }

    const out: Ticker24h[] = [];
    const tasks: Promise<void>[] = [];

    if (spotMap.size > 0) {
      tasks.push(
        (async () => {
          try {
            const rows = await this.fetchGate<GateSpotTickerRaw[]>('/api/v4/spot/tickers');
            for (const item of rows ?? []) {
              const keys = spotMap.get(item.currency_pair);
              if (!keys) continue;
              const mapped = this.mapSpotTicker(item.currency_pair, item);
              if (!mapped) continue;
              for (const key of keys) {
                out.push({ ...mapped, symbol: key });
              }
            }
          } catch {
            // Ignore spot ticker failure
          }
        })(),
      );
    }

    if (futMap.size > 0) {
      tasks.push(
        (async () => {
          try {
            const rows = await this.fetchGate<GateFuturesTickerRaw[]>(
              '/api/v4/futures/usdt/tickers',
            );
            for (const item of rows ?? []) {
              const keys = futMap.get(item.contract);
              if (!keys) continue;
              const mapped = this.mapFuturesTicker(item.contract, item);
              if (!mapped) continue;
              for (const key of keys) {
                out.push({ ...mapped, symbol: key });
              }
            }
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
    const gateIv = INTERVAL_TO_GATE[interval];
    const wsUrl = target.isPerp ? this.wsFuturesUrl : this.wsSpotUrl;
    const channel = target.isPerp ? 'futures.candlesticks' : 'spot.candlesticks';
    const payload = [gateIv, target.gatePair];
    let pingTimer: ReturnType<typeof setInterval> | null = null;

    const unsub = createReconnectingWebSocket({
      url: wsUrl,
      wsFactory: this.wsFactory,
      maxReconnectAttempts: this.maxReconnectAttempts,
      reconnectBaseDelayMs: this.reconnectBaseDelayMs,
      onOpen: (ws) => {
        ws.send(
          JSON.stringify({
            time: Math.floor(Date.now() / 1000),
            channel,
            event: 'subscribe',
            payload,
          }),
        );
        if (pingTimer) clearInterval(pingTimer);
        pingTimer = setInterval(() => {
          if (ws.readyState === 1) {
            ws.send(
              JSON.stringify({
                time: Math.floor(Date.now() / 1000),
                channel: target.isPerp ? 'futures.ping' : 'spot.ping',
              }),
            );
          }
        }, 20_000);
      },
      onBeforeClose: (ws) => {
        ws.send(
          JSON.stringify({
            time: Math.floor(Date.now() / 1000),
            channel,
            event: 'unsubscribe',
            payload,
          }),
        );
      },
      onMessage: (raw) => {
        try {
          const msg = JSON.parse(raw) as GateWsMessage;
          if (msg.channel !== channel || msg.event !== 'update' || !msg.result) return;
          if (target.isPerp) {
            const items = Array.isArray(msg.result) ? msg.result : [msg.result];
            for (const entry of items as GateFuturesCandleRaw[]) {
              if (!entry || entry.t === undefined) continue;
              onBar({
                time: Math.floor(Number(entry.t)),
                open: Number(entry.o),
                high: Number(entry.h),
                low: Number(entry.l),
                close: Number(entry.c),
                volume: Number(entry.v ?? 0),
              });
            }
          } else {
            const entry = msg.result as {
              t?: string | number;
              o?: string;
              h?: string;
              l?: string;
              c?: string;
              v?: string;
              a?: string;
            };
            if (!entry || entry.t === undefined) return;
            onBar({
              time: Math.floor(Number(entry.t)),
              open: Number(entry.o),
              high: Number(entry.h),
              low: Number(entry.l),
              close: Number(entry.c),
              volume: Number(entry.a ?? entry.v ?? 0),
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
    const futMap = new Map<string, string[]>();

    for (const sym of symbols) {
      const target = this.parseTarget(sym);
      if (!target.pair) continue;
      const map = target.isPerp ? futMap : spotMap;
      const list = map.get(target.gatePair) ?? [];
      list.push(sym);
      map.set(target.gatePair, list);
    }

    const unsubs: Array<() => void> = [];
    const bindCategory = (isPerp: boolean, map: Map<string, string[]>) => {
      if (map.size === 0) return;
      const wsUrl = isPerp ? this.wsFuturesUrl : this.wsSpotUrl;
      const channel = isPerp ? 'futures.tickers' : 'spot.tickers';
      const payload = Array.from(map.keys());
      let pingTimer: ReturnType<typeof setInterval> | null = null;

      const unsub = createReconnectingWebSocket({
        url: wsUrl,
        wsFactory: this.wsFactory,
        maxReconnectAttempts: this.maxReconnectAttempts,
        reconnectBaseDelayMs: this.reconnectBaseDelayMs,
        onOpen: (ws) => {
          ws.send(
            JSON.stringify({
              time: Math.floor(Date.now() / 1000),
              channel,
              event: 'subscribe',
              payload,
            }),
          );
          if (pingTimer) clearInterval(pingTimer);
          pingTimer = setInterval(() => {
            if (ws.readyState === 1) {
              ws.send(
                JSON.stringify({
                  time: Math.floor(Date.now() / 1000),
                  channel: isPerp ? 'futures.ping' : 'spot.ping',
                }),
              );
            }
          }, 20_000);
        },
        onBeforeClose: (ws) => {
          ws.send(
            JSON.stringify({
              time: Math.floor(Date.now() / 1000),
              channel,
              event: 'unsubscribe',
              payload,
            }),
          );
        },
        onMessage: (raw) => {
          try {
            const msg = JSON.parse(raw) as GateWsMessage;
            if (msg.channel !== channel || msg.event !== 'update' || !msg.result) return;
            if (isPerp) {
              const items = Array.isArray(msg.result) ? msg.result : [msg.result];
              for (const entry of items as GateFuturesTickerRaw[]) {
                const keys = map.get(entry.contract);
                if (!keys) continue;
                const mapped = this.mapFuturesTicker(entry.contract, entry);
                if (!mapped) continue;
                for (const key of keys) onTicker({ ...mapped, symbol: key });
              }
            } else {
              const entry = msg.result as GateSpotTickerRaw;
              const keys = map.get(entry.currency_pair);
              if (!keys) return;
              const mapped = this.mapSpotTicker(entry.currency_pair, entry);
              if (!mapped) return;
              for (const key of keys) onTicker({ ...mapped, symbol: key });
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

    bindCategory(false, spotMap);
    bindCategory(true, futMap);

    return () => {
      for (const fn of unsubs) fn();
    };
  }

  private mapSpotTicker(symbol: string, raw: GateSpotTickerRaw): Ticker24h | null {
    const lastPrice = Number(raw.last);
    if (!Number.isFinite(lastPrice) || lastPrice <= 0) return null;
    const pct = Number(raw.change_percentage) || 0;
    const open = pct !== -100 ? lastPrice / (1 + pct / 100) : lastPrice;
    return {
      symbol,
      lastPrice,
      priceChange: lastPrice - open,
      priceChangePercent: Number(pct.toFixed(2)),
      high24h: Number(raw.high_24h) || lastPrice,
      low24h: Number(raw.low_24h) || lastPrice,
      volume24h: Number(raw.base_volume) || 0,
    };
  }

  private mapFuturesTicker(symbol: string, raw: GateFuturesTickerRaw): Ticker24h | null {
    const lastPrice = Number(raw.last);
    if (!Number.isFinite(lastPrice) || lastPrice <= 0) return null;
    const pct = Number(raw.change_percentage) || 0;
    const open = pct !== -100 ? lastPrice / (1 + pct / 100) : lastPrice;
    return {
      symbol,
      lastPrice,
      priceChange: lastPrice - open,
      priceChangePercent: Number(pct.toFixed(2)),
      high24h: Number(raw.high_24h) || lastPrice,
      low24h: Number(raw.low_24h) || lastPrice,
      volume24h: Number(raw.volume_24h_base ?? raw.volume_24h ?? 0),
    };
  }

  private async fetchGate<T>(pathAndQuery: string): Promise<T> {
    if (!this.fetchFn) {
      throw new DatafeedError('gate', 'No fetch implementation available.');
    }
    const url = `${this.baseUrl}${pathAndQuery}`;
    let res: Response;
    try {
      res = await this.fetchFn(url);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      throw new DatafeedError('gate', `Network request failed for ${pathAndQuery}: ${msg}`, err);
    }
    if (!res.ok) {
      throw new DatafeedError('gate', `HTTP ${res.status} ${res.statusText} for ${pathAndQuery}`);
    }
    return (await res.json()) as T;
  }
}
