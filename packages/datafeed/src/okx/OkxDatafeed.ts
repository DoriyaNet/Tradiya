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
  const trimmed = symbol.trim().toUpperCase();
  if (trimmed.includes('-')) return trimmed;

  const clean = trimmed.replace(/\//g, '');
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
  return instId.trim().toUpperCase().replace(/[-/]/g, '');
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

export class OkxDatafeed implements IDatafeed {
  public readonly id = 'okx';

  private fetchFn: typeof fetch | undefined;
  private readonly wsFactory: WsFactory | undefined;
  private readonly baseUrl: string;
  private readonly wsUrl: string;
  private readonly maxReconnectAttempts: number;
  private readonly reconnectBaseDelayMs: number;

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
  }

  public async getSymbols(query?: string): Promise<SymbolInfo[]> {
    return searchBuiltinSymbols(query, 'OKX', 'crypto');
  }

  public async resolveSymbol(symbol: string): Promise<SymbolInfo | null> {
    const builtin = findBuiltinSymbol(symbol);
    if (builtin) {
      return toSymbolInfo(builtin, 'OKX', 'crypto');
    }

    const normalized = normalizeSymbolInput(symbol);
    if (!normalized) return null;

    const instId = toOkxInstId(normalized);
    const parts = instId.split('-');

    return {
      symbol: normalized,
      ticker: normalized,
      name: parts.length === 2 ? `${parts[0]} / ${parts[1]}` : normalized,
      exchange: 'OKX',
      type: 'crypto',
      pricescale: 100,
      minMove: 1,
      baseAsset: parts[0],
      quoteAsset: parts[1],
    };
  }

  public async getHistory(req: HistoryRequest): Promise<HistoryResponse> {
    const instId = toOkxInstId(req.symbol);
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
    const normalizedTargets = new Set(symbols.map(normalizeSymbolInput).filter(Boolean));
    if (normalizedTargets.size === 0) return [];

    const rows = await this.fetchOkx<OkxTickerRaw>(
      '/api/v5/market/tickers?instType=SPOT',
    );

    const result: Ticker24h[] = [];
    for (const row of rows) {
      const sym = fromOkxInstId(row.instId);
      if (!normalizedTargets.has(sym)) continue;
      result.push(this.mapOkxTicker(sym, row));
    }

    return result;
  }

  public subscribeBars(
    symbol: string,
    interval: Interval,
    onBar: BarCallback,
  ): () => void {
    const instId = toOkxInstId(symbol);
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
    const normalizedList = symbols.map(normalizeSymbolInput).filter(Boolean);
    if (normalizedList.length === 0) return () => {};

    const args = normalizedList.map((sym) => ({
      channel: 'tickers',
      instId: toOkxInstId(sym),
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
            const sym = fromOkxInstId(rawTicker.instId);
            onTicker(this.mapOkxTicker(sym, rawTicker));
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
