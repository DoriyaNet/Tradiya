import type {
  HeatmapQuery,
  LiquidationEvent,
  LiquidationEventsQuery,
  LiquidationHeatmapMatrix,
  LiquidationMapQuery,
  LiquidationMapSnapshot,
  OrderbookDepthQuery,
  OrderbookDepthSnapshot,
  OrderbookHeatmapMatrix,
  OrderflowExchange,
  OrderflowServerCapabilities,
  OrderflowStreamSub,
  OrderflowWsMessage,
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

function isValidOrderflowWsMessage(val: unknown): val is OrderflowWsMessage {
  if (typeof val !== 'object' || val === null) return false;
  const type = (val as { type?: unknown }).type;
  return (
    typeof type === 'string' &&
    VALID_WS_MESSAGE_TYPES.has(type as OrderflowWsMessage['type'])
  );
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
    return this.fetchJson<OrderflowServerCapabilities>('/api/v1/meta/capabilities');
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
    ]);
    return this.fetchJson<OrderbookDepthSnapshot>(`/api/v1/orderbook/depth${qs}`);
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
    ]);
    const cacheKey = `ob_heatmap|${symbol}|${params.interval}|${params.from}|${params.to}|${params.priceMin ?? ''}|${params.priceMax ?? ''}|${params.marketType ?? ''}|${serializeExchangesForCache(params.exchanges)}|${params.minUsd ?? ''}`;

    return this.runViewportQuery<OrderbookHeatmapMatrix>(
      'ob_heatmap',
      cacheKey,
      `/api/v1/orderbook/heatmap${qs}`,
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
    return this.fetchJson<LiquidationEvent[]>(`/api/v1/liquidation/events${qs}`);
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
          if (isValidOrderflowWsMessage(parsed)) {
            onMessage(parsed);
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
          const result = await this.fetchJson<T>(
            pathAndQuery,
            internalController.signal,
          );
          if (settled || internalController.signal.aborted) {
            return;
          }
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
      throw new DatafeedError(
        'TradiyaCloudOrderflowProvider',
        `HTTP ${response.status} ${response.statusText} for ${pathAndQuery}`,
      );
    }

    try {
      return (await response.json()) as T;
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
  }
}
