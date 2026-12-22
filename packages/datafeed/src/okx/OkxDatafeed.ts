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

export const OKX_REST_BASE_URL = 'https://www.okx.com';
export const OKX_WS_PUBLIC_URL = 'wss://ws.okx.com:8443/ws/v5/public';

const OKX_QUOTE_SUFFIXES = ['USDT', 'USDC', 'USD', 'BTC', 'ETH', 'EUR'] as const;

const INTERVAL_TO_OKX: Record<Interval, string> = {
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

const OKX_TO_INTERVAL: Record<string, Interval> = {
  '1m': '1m',
  '3m': '3m',
  '5m': '5m',
  '15m': '15m',
  '30m': '30m',
  '1H': '1h',
  '2H': '2h',
  '4H': '4h',
  '1D': '1d',
  '1W': '1w',
};

export function toOkxInstId(symbol: string): string {
  const trimmed = symbol.trim().toUpperCase().replace(/^[A-Z0-9._-]+:/, '');
  if (trimmed.includes('-')) return trimmed;

  const clean = normalizeSymbolInput(trimmed);
  const builtin = findBuiltinSymbol(clean);
  if (builtin?.baseAsset && builtin?.quoteAsset) {
    return `${builtin.baseAsset}-${builtin.quoteAsset}`;
  }

  for (const quote of OKX_QUOTE_SUFFIXES) {
    if (clean.endsWith(quote) && clean.length > quote.length) {
      const base = clean.slice(0, clean.length - quote.length);
      return `${base}-${quote}`;
    }
  }

  return clean;
}

export function fromOkxInstId(instId: string): string {
  return instId
    .trim()
    .toUpperCase()
    .replace(/-SWAP$/i, '')
    .replace(/[-/]/g, '');
}

export function toOkxBar(interval: Interval): string {
  return INTERVAL_TO_OKX[interval];
}

export function fromOkxBar(bar: string): Interval {
  return OKX_TO_INTERVAL[bar] ?? '1h';
}

export interface OkxDatafeedOptions {
  fetchFn?: typeof fetch;
  wsFactory?: WsFactory;
  baseUrl?: string;
  wsUrl?: string;
  maxReconnectAttempts?: number;
  reconnectBaseDelayMs?: number;
}

interface OkxRestResponse<T> {
  code: string;
  msg?: string;
  data: T[];
}

interface OkxTickerRaw {
  instId: string;
  last: string;
  open24h: string;
  high24h: string;
  low24h: string;
  vol24h: string;
}

interface OkxWsPushPayload {
  arg?: {
    channel?: string;
    instId?: string;
  };
  data?: unknown[];
}

interface OkxInstrumentRaw {
  instId: string;
  instType?: string;
  instCategory?: string;
  pairType?: string;
  baseCcy?: string;
  quoteCcy?: string;
  ctType?: string;
  settleCcy?: string;
  tickSz?: string;
  state?: string;
}

export class OkxDatafeed implements IDatafeed {
  public readonly id = 'okx';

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
  private perpInstIdMap = new Map<string, string>();
  private tradfiSwapInstIdMap = new Map<string, string>();

  constructor(options: OkxDatafeedOptions = {}) {
    this.fetchFn = options.fetchFn ?? getDefaultFetch();
    this.wsFactory = options.wsFactory;
    this.baseUrl = (options.baseUrl ?? OKX_REST_BASE_URL).replace(/\/+$/, '');
    this.wsUrl = options.wsUrl ?? OKX_WS_PUBLIC_URL;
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
      `${this.baseUrl}/api/v5/public/time`,
      'okx',
    );
  }

  public async getSymbols(query?: string): Promise<SymbolInfo[]> {
    const catalog = await this.loadCatalog();
    return searchCatalogSymbols(catalog, query, 'OKX', 'crypto');
  }

  private resolveOkxInstId(symbol: string): string {
    const trimmed = symbol.trim().toUpperCase();
    const colonIdx = trimmed.indexOf(':');
    const body = colonIdx > 0 ? trimmed.slice(colonIdx + 1).trim() : trimmed;
    if (body.includes('-') && !body.endsWith('.P')) {
      return body;
    }

    const parsed = parseQualifiedSymbol(symbol);
    if (parsed.market === 'perp') {
      const mapped = this.perpInstIdMap.get(parsed.ticker);
      if (mapped) return mapped;
      return `${toOkxInstId(parsed.pair)}-SWAP`;
    }

    const tradfiMapped = this.tradfiSwapInstIdMap.get(parsed.pair);
    if (tradfiMapped) return tradfiMapped;

    const builtin = findBuiltinSymbol(parsed.pair);
    if (builtin?.market === 'perp') {
      return `${toOkxInstId(parsed.pair)}-SWAP`;
    }
    return toOkxInstId(parsed.pair);
  }

  public async resolveSymbol(symbol: string): Promise<SymbolInfo | null> {
    const parsed = parseQualifiedSymbol(symbol);
    if (!parsed.pair) return null;

    const instId = this.resolveOkxInstId(symbol);
    const isSwap = instId.endsWith('-SWAP');
    const lookupKey = parsed.market === 'perp' ? `${parsed.pair}.P` : parsed.pair;

    if (this.isCatalogFresh() && this.catalogCache) {
      const cached = this.catalogCache.find((item) => item.symbol === lookupKey);
      if (cached) return cached;
    }

    try {
      const rows = await this.fetchOkx<OkxInstrumentRaw>(
        `/api/v5/public/instruments?instType=${isSwap ? 'SWAP' : 'SPOT'}&instId=${encodeURIComponent(instId)}`,
      );
      const match = rows.find(
        (item) =>
          item.state === 'live' && fromOkxInstId(item.instId) === parsed.pair,
      );
      if (match) {
        const useDotP = parsed.market === 'perp';
        if (useDotP) {
          this.perpInstIdMap.set(lookupKey, match.instId);
        } else if (isSwap) {
          this.tradfiSwapInstIdMap.set(parsed.pair, match.instId);
        }
        return this.mapInstrument(match, isSwap ? 'perp' : 'spot', useDotP);
      }
    } catch {
      // Fall back to builtin catalog or heuristic parsing
    }

    const builtin = findBuiltinSymbol(parsed.pair);
    if (builtin) {
      const info = toSymbolInfo(
        builtin,
        'OKX',
        builtin.category === 'crypto' ? 'crypto' : undefined,
        isSwap ? 'perp' : undefined,
      );
      if (parsed.market === 'perp') {
        return {
          ...info,
          symbol: lookupKey,
          ticker: lookupKey,
          qualifiedSymbol: formatQualifiedSymbol('okx', lookupKey, 'perp'),
          market: 'perp',
          instId,
          name: `${info.name} Perpetual Swap Contract`,
        };
      }
      return {
        ...info,
        qualifiedSymbol: formatQualifiedSymbol('okx', info.symbol, info.market),
        instId,
      };
    }

    const parts = instId.replace(/-SWAP$/i, '').split('-');
    const cls = classifySymbolAsset(parts[0], parsed.pair);

    return {
      symbol: lookupKey,
      ticker: lookupKey,
      qualifiedSymbol: `OKX:${lookupKey}`,
      name:
        isSwap && parts.length === 2
          ? `${parts[0]}/${parts[1]} Perpetual Swap Contract`
          : parts.length === 2
            ? `${parts[0]} / ${parts[1]}`
            : parsed.pair,
      exchange: 'OKX',
      type: cls.category === 'crypto' ? 'crypto' : cls.category,
      category: cls.category,
      market: isSwap ? 'perp' : 'spot',
      instId,
      tradfi: cls.tradfi,
      pricescale: 100,
      minMove: 1,
      baseAsset: parts[0],
      quoteAsset: parts[1],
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
        const [spotSettled, swapSettled] = await Promise.allSettled([
          this.fetchOkx<OkxInstrumentRaw>('/api/v5/public/instruments?instType=SPOT'),
          this.fetchOkx<OkxInstrumentRaw>('/api/v5/public/instruments?instType=SWAP'),
        ]);

        const deduped = new Map<string, SymbolInfo>();
        const spotPairs = new Set<string>();

        if (spotSettled.status === 'fulfilled') {
          for (const item of spotSettled.value) {
            if (item.state !== 'live') continue;
            const mapped = this.mapInstrument(item, 'spot', false);
            if (!mapped.symbol || deduped.has(mapped.symbol)) continue;
            deduped.set(mapped.symbol, mapped);
            spotPairs.add(mapped.symbol);
          }
        }

        if (swapSettled.status === 'fulfilled') {
          for (const item of swapSettled.value) {
            if (item.state !== 'live') continue;
            const pair = fromOkxInstId(item.instId);
            if (!pair) continue;
            const parts = item.instId.replace(/-SWAP$/i, '').split('-');
            const base = item.baseCcy || parts[0];
            const quote = item.quoteCcy || parts[1];
            const cls = classifySymbolAsset(base, pair, {
              instCategory: item.instCategory,
              pairType: item.pairType,
            });
            const isTradfiCat =
              item.instCategory === '2' ||
              item.instCategory === '3' ||
              item.instCategory === '4' ||
              item.instCategory === '5' ||
              item.instCategory === '6' ||
              item.pairType?.toLowerCase().includes('tradfi') === true;
            const isTradfi = isTradfiCat || cls.tradfi;

            if (isTradfi) {
              this.tradfiSwapInstIdMap.set(pair, item.instId);
              if (!spotPairs.has(pair) && !deduped.has(pair)) {
                deduped.set(pair, this.mapInstrument(item, 'perp', false));
              }
              continue;
            }

            // Include linear crypto perpetual swaps (USDT / USDC / USD settled) with `.P` suffix
            const isLinearSwap =
              quote === 'USDT' ||
              quote === 'USDC' ||
              quote === 'USD' ||
              item.ctType === 'linear';
            if (!isLinearSwap) continue;

            const perpSymbol = `${pair}.P`;
            this.perpInstIdMap.set(perpSymbol, item.instId);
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
        // Fall back to builtin symbols without caching failure
      }

      return searchBuiltinSymbols('', 'OKX', 'crypto');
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
    info: OkxInstrumentRaw,
    market: 'spot' | 'perp' = 'spot',
    useDotP = false,
  ): SymbolInfo {
    const pair = fromOkxInstId(info.instId);
    const displaySymbol = useDotP ? `${pair}.P` : pair;
    const parts = info.instId.replace(/-SWAP$/i, '').split('-');
    const builtin = findBuiltinSymbol(pair);
    const baseAsset = info.baseCcy || parts[0] || builtin?.baseAsset;
    const quoteAsset = info.quoteCcy || parts[1] || builtin?.quoteAsset;
    const cls = classifySymbolAsset(baseAsset, pair, {
      instCategory: info.instCategory,
      pairType: info.pairType,
    });
    const baseName =
      builtin?.name ??
      (baseAsset && quoteAsset ? `${baseAsset} / ${quoteAsset}` : pair);
    const name =
      market === 'perp' && !/PERPETUAL/i.test(baseName)
        ? `${baseName} Perpetual Swap Contract`
        : baseName;

    return {
      symbol: displaySymbol,
      ticker: displaySymbol,
      qualifiedSymbol: `OKX:${displaySymbol}`,
      name,
      exchange: 'OKX',
      type: cls.category === 'crypto' ? 'crypto' : cls.category,
      category: cls.category,
      market,
      instId: info.instId,
      tradfi: cls.tradfi,
      pricescale: tickSizeToPricescale(info.tickSz),
      minMove: 1,
      baseAsset,
      quoteAsset,
      keywords: builtin?.keywords ? [...builtin.keywords] : undefined,
    };
  }

  public async getHistory(req: HistoryRequest): Promise<HistoryResponse> {
    const instId = this.resolveOkxInstId(req.symbol);
    const okxBar = toOkxBar(req.interval);
    const limit = Math.max(1, Math.min(req.limit ?? 300, 300));

    const params = new URLSearchParams({
      instId,
      bar: okxBar,
      limit: String(limit),
    });

    if (req.to !== undefined) {
      // OKX `after` returns candles strictly earlier than timestamp in ms
      params.set('after', String(Math.floor((req.to + 1) * 1000)));
    }

    const rows = await this.fetchOkx<string[]>(
      `/api/v5/market/candles?${params.toString()}`,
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
    const spotMap = new Map<string, string[]>();
    const swapMap = new Map<string, string[]>();

    for (const sym of symbols) {
      const parsed = parseQualifiedSymbol(sym);
      if (!parsed.pair) continue;
      const instId = this.resolveOkxInstId(sym);
      const map = instId.endsWith('-SWAP') ? swapMap : spotMap;
      const list = map.get(instId) ?? [];
      list.push(sym);
      map.set(instId, list);
    }

    if (spotMap.size === 0 && swapMap.size === 0) return [];

    const result: Ticker24h[] = [];
    const tasks: Promise<void>[] = [];

    if (spotMap.size > 0) {
      tasks.push(
        (async () => {
          try {
            const rows = await this.fetchOkx<OkxTickerRaw>(
              '/api/v5/market/tickers?instType=SPOT',
            );
            for (const row of rows) {
              const keys = spotMap.get(row.instId);
              if (!keys) continue;
              for (const key of keys) {
                result.push(this.mapOkxTicker(key, row));
              }
            }
          } catch {
            // Ignore SPOT ticker failure
          }
        })(),
      );
    }

    if (swapMap.size > 0) {
      tasks.push(
        (async () => {
          try {
            const rows = await this.fetchOkx<OkxTickerRaw>(
              '/api/v5/market/tickers?instType=SWAP',
            );
            for (const row of rows) {
              const keys = swapMap.get(row.instId);
              if (!keys) continue;
              for (const key of keys) {
                result.push(this.mapOkxTicker(key, row));
              }
            }
          } catch {
            // Ignore SWAP ticker failure
          }
        })(),
      );
    }

    await Promise.all(tasks);
    return result;
  }

  public subscribeBars(
    symbol: string,
    interval: Interval,
    onBar: BarCallback,
  ): () => void {
    const instId = this.resolveOkxInstId(symbol);
    const channel = `candle${toOkxBar(interval)}`;
    const args = [{ channel, instId }];

    return createReconnectingWebSocket({
      url: this.wsUrl,
      wsFactory: this.wsFactory,
      maxReconnectAttempts: this.maxReconnectAttempts,
      reconnectBaseDelayMs: this.reconnectBaseDelayMs,
      onOpen: (ws) => {
        ws.send(JSON.stringify({ op: 'subscribe', args }));
      },
      onBeforeClose: (ws) => {
        ws.send(JSON.stringify({ op: 'unsubscribe', args }));
      },
      onMessage: (raw) => {
        try {
          const msg = JSON.parse(raw) as OkxWsPushPayload;
          if (!msg.arg || msg.arg.channel !== channel || !Array.isArray(msg.data)) {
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
  }

  public subscribeTickers(
    symbols: string[],
    onTicker: TickerCallback,
  ): () => void {
    const instIdToKeys = new Map<string, string[]>();
    for (const sym of symbols) {
      const parsed = parseQualifiedSymbol(sym);
      if (!parsed.pair) continue;
      const instId = this.resolveOkxInstId(sym);
      const list = instIdToKeys.get(instId) ?? [];
      list.push(sym);
      instIdToKeys.set(instId, list);
    }
    if (instIdToKeys.size === 0) return () => {};

    const args = Array.from(instIdToKeys.keys()).map((instId) => ({
      channel: 'tickers',
      instId,
    }));

    return createReconnectingWebSocket({
      url: this.wsUrl,
      wsFactory: this.wsFactory,
      maxReconnectAttempts: this.maxReconnectAttempts,
      reconnectBaseDelayMs: this.reconnectBaseDelayMs,
      onOpen: (ws) => {
        ws.send(JSON.stringify({ op: 'subscribe', args }));
      },
      onBeforeClose: (ws) => {
        ws.send(JSON.stringify({ op: 'unsubscribe', args }));
      },
      onMessage: (raw) => {
        try {
          const msg = JSON.parse(raw) as OkxWsPushPayload;
          if (msg.arg?.channel !== 'tickers' || !Array.isArray(msg.data)) return;
          for (const entry of msg.data) {
            const rawTicker = entry as OkxTickerRaw;
            if (!rawTicker?.instId) continue;
            const keys = instIdToKeys.get(rawTicker.instId);
            if (!keys) continue;
            for (const key of keys) {
              onTicker(this.mapOkxTicker(key, rawTicker));
            }
          }
        } catch {
          // Ignore malformed WS payloads
        }
      },
    });
  }

  private mapOkxTicker(symbol: string, raw: OkxTickerRaw): Ticker24h {
    const lastPrice = Number(raw.last);
    const open24h = Number(raw.open24h);
    const priceChange = lastPrice - open24h;
    const priceChangePercent =
      open24h > 0 ? Number(((priceChange / open24h) * 100).toFixed(2)) : 0;

    return {
      symbol,
      lastPrice,
      priceChange,
      priceChangePercent,
      high24h: Number(raw.high24h),
      low24h: Number(raw.low24h),
      volume24h: Number(raw.vol24h),
    };
  }

  private async fetchOkx<T>(pathAndQuery: string): Promise<T[]> {
    if (!this.fetchFn) {
      throw new DatafeedError('okx', 'No fetch implementation available.');
    }

    const url = `${this.baseUrl}${pathAndQuery}`;
    let res: Response;
    try {
      res = await this.fetchFn(url);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      throw new DatafeedError('okx', `Network request failed for ${pathAndQuery}: ${msg}`, err);
    }

    if (!res.ok) {
      throw new DatafeedError('okx', `HTTP ${res.status} ${res.statusText} for ${pathAndQuery}`);
    }

    const body = (await res.json()) as OkxRestResponse<T>;
    if (body.code !== '0') {
      throw new DatafeedError(
        'okx',
        `OKX API error (${body.code}): ${body.msg || 'Unknown error'}`,
      );
    }

    return Array.isArray(body.data) ? body.data : [];
  }
}
