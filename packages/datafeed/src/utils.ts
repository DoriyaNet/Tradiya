export interface WebSocketLike {
  readonly readyState: number;
  onopen: ((ev: unknown) => void) | null;
  onmessage: ((ev: { data: unknown }) => void) | null;
  onerror: ((ev: unknown) => void) | null;
  onclose: ((ev: unknown) => void) | null;
  send(data: string): void;
  close(code?: number, reason?: string): void;
}

export type WsFactory = (url: string) => WebSocketLike;

export function getDefaultFetch(): typeof fetch | undefined {
  return typeof globalThis.fetch === 'function'
    ? globalThis.fetch.bind(globalThis)
    : undefined;
}

export function getDefaultWsFactory(): WsFactory | undefined {
  if (typeof globalThis.WebSocket === 'function') {
    return (url: string) => new globalThis.WebSocket(url) as unknown as WebSocketLike;
  }
  return undefined;
}

export async function measureEndpointPing(
  fetchFn: typeof fetch | undefined,
  url: string,
  source: string,
  timeoutMs = 5000,
): Promise<number> {
  if (!fetchFn) {
    throw new DatafeedError(source, 'No fetch implementation available.');
  }
  const controller = typeof AbortController !== 'undefined' ? new AbortController() : undefined;
  const timer = controller ? setTimeout(() => controller.abort(), timeoutMs) : undefined;
  const start = typeof performance !== 'undefined' ? performance.now() : Date.now();
  try {
    const res = await fetchFn(url, { signal: controller?.signal });
    if (!res.ok) {
      throw new DatafeedError(source, `Ping HTTP ${res.status} ${res.statusText}`);
    }
    const end = typeof performance !== 'undefined' ? performance.now() : Date.now();
    return Math.max(1, Math.round(end - start));
  } finally {
    if (timer !== undefined) clearTimeout(timer);
  }
}

export class DatafeedError extends Error {
  public readonly source: string;
  public readonly causeError?: unknown;

  constructor(source: string, message: string, causeError?: unknown) {
    super(`[${source}] ${message}`);
    this.name = 'DatafeedError';
    this.source = source;
    this.causeError = causeError;
  }
}

export interface ReconnectingWsOptions {
  url: string;
  wsFactory?: WsFactory;
  onOpen?: (ws: WebSocketLike) => void;
  onMessage: (rawData: string, ws: WebSocketLike) => void;
  onBeforeClose?: (ws: WebSocketLike) => void;
  onError?: (err: unknown) => void;
  maxReconnectAttempts?: number;
  reconnectBaseDelayMs?: number;
  maxReconnectDelayMs?: number;
}

export function createReconnectingWebSocket(options: ReconnectingWsOptions): () => void {
  const factory = options.wsFactory ?? getDefaultWsFactory();
  if (!factory) {
    // Graceful no-op in environments without WebSocket support (e.g. Node SSR)
    return () => {};
  }

  const maxAttempts = options.maxReconnectAttempts ?? 8;
  const baseDelay = options.reconnectBaseDelayMs ?? 1000;
  const maxDelay = options.maxReconnectDelayMs ?? 30_000;

  let closedByClient = false;
  let attempts = 0;
  let currentWs: WebSocketLike | null = null;
  let reconnectTimer: ReturnType<typeof setTimeout> | null = null;

  const connect = (): void => {
    if (closedByClient) return;

    let ws: WebSocketLike;
    try {
      ws = factory(options.url);
    } catch (err) {
      options.onError?.(err);
      scheduleReconnect();
      return;
    }

    currentWs = ws;

    ws.onopen = () => {
      if (closedByClient) {
        try {
          ws.close(1000, 'Unsubscribed');
        } catch {
          // ignore
        }
        return;
      }
      attempts = 0;
      options.onOpen?.(ws);
    };

    ws.onmessage = (ev) => {
      if (closedByClient) return;
      const raw = typeof ev.data === 'string' ? ev.data : String(ev.data ?? '');
      options.onMessage(raw, ws);
    };

    ws.onerror = (err) => {
      options.onError?.(err);
    };

    ws.onclose = () => {
      if (currentWs === ws) {
        currentWs = null;
      }
      if (!closedByClient) {
        scheduleReconnect();
      }
    };
  };

  const scheduleReconnect = (): void => {
    if (closedByClient || attempts >= maxAttempts) return;
    const delay = Math.min(maxDelay, baseDelay * Math.pow(2, attempts));
    attempts += 1;
    reconnectTimer = setTimeout(() => {
      reconnectTimer = null;
      connect();
    }, delay);
  };

  connect();

  return () => {
    closedByClient = true;
    if (reconnectTimer !== null) {
      clearTimeout(reconnectTimer);
      reconnectTimer = null;
    }
    if (currentWs) {
      const ws = currentWs;
      currentWs = null;
      try {
        if (ws.readyState === 1) {
          options.onBeforeClose?.(ws);
        }
        ws.close(1000, 'Unsubscribed');
      } catch {
        // ignore close errors
      }
    }
  };
}
