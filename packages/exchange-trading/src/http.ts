import type { ExchangeBrokerId } from '@tradiya/shared';

export class ExchangeApiError extends Error {
  public readonly exchange: ExchangeBrokerId;
  public readonly status: number;
  public readonly code?: string | number;
  public readonly rawBody?: string;
  public readonly isCorsOrNetwork: boolean;

  constructor(
    exchange: ExchangeBrokerId,
    message: string,
    opts?: {
      status?: number;
      code?: string | number;
      rawBody?: string;
      isCorsOrNetwork?: boolean;
    },
  ) {
    super(message);
    this.name = 'ExchangeApiError';
    this.exchange = exchange;
    this.status = opts?.status ?? 0;
    this.code = opts?.code;
    this.rawBody = opts?.rawBody;
    this.isCorsOrNetwork = opts?.isCorsOrNetwork ?? false;
  }
}

export interface ExchangeHttpRequest {
  method: 'GET' | 'POST' | 'DELETE' | 'PUT';
  url: string;
  headers?: Record<string, string>;
  body?: string;
  timeoutMs?: number;
}

export interface ExchangeHttpResponse<T = unknown> {
  status: number;
  data: T;
  rawText: string;
}

export class ExchangeHttpClient {
  private readonly exchange: ExchangeBrokerId;
  private readonly fetchFn: typeof fetch;
  private readonly defaultTimeoutMs: number;

  constructor(
    exchange: ExchangeBrokerId,
    fetchFn?: typeof fetch,
    defaultTimeoutMs = 15_000,
  ) {
    this.exchange = exchange;
    this.fetchFn = fetchFn ?? globalThis.fetch.bind(globalThis);
    this.defaultTimeoutMs = defaultTimeoutMs;
  }

  public async request<T = unknown>(
    req: ExchangeHttpRequest,
  ): Promise<ExchangeHttpResponse<T>> {
    const controller =
      typeof AbortController !== 'undefined' ? new AbortController() : undefined;
    const timeoutMs = req.timeoutMs ?? this.defaultTimeoutMs;
    const timer = controller
      ? setTimeout(() => controller.abort(), timeoutMs)
      : undefined;

    let res: Response;
    try {
      res = await this.fetchFn(req.url, {
        method: req.method,
        headers: req.headers,
        body: req.body,
        signal: controller?.signal,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      const isTimeout =
        msg.toLowerCase().includes('abort') || msg.toLowerCase().includes('timeout');
      throw new ExchangeApiError(
        this.exchange,
        isTimeout
          ? `[${this.exchange}] Request timed out after ${timeoutMs}ms`
          : `[${this.exchange}] Network/CORS error: ${msg}`,
        { status: 0, isCorsOrNetwork: !isTimeout },
      );
    } finally {
      if (timer !== undefined) clearTimeout(timer);
    }

    const rawText = await res.text();
    let parsed: unknown = null;
    if (rawText.trim()) {
      try {
        parsed = JSON.parse(rawText);
      } catch {
        parsed = rawText;
      }
    }

    return {
      status: res.status,
      data: parsed as T,
      rawText,
    };
  }
}

const KNOWN_QUOTES = ['USDT', 'USDC', 'BUSD', 'USD', 'BTC', 'ETH', 'EUR'] as const;

export function splitSymbolParts(symbol: string): { base: string; quote: string } {
  const cleaned = symbol
    .trim()
    .toUpperCase()
    .replace(/^[A-Z0-9._-]+:/, '')
    .replace(/-SWAP$/i, '')
    .replace(/\.P$/i, '');

  if (cleaned.includes('-') || cleaned.includes('_') || cleaned.includes('/')) {
    const parts = cleaned.split(/[-_/]+/).filter(Boolean);
    if (parts.length >= 2) {
      return { base: parts[0], quote: parts[1] };
    }
  }

  for (const quote of KNOWN_QUOTES) {
    if (cleaned.endsWith(quote) && cleaned.length > quote.length) {
      return {
        base: cleaned.slice(0, cleaned.length - quote.length),
        quote,
      };
    }
  }

  return { base: cleaned, quote: 'USDT' };
}

export function normalizeExchangeSymbol(raw: string): string {
  const { base, quote } = splitSymbolParts(raw);
  return `${base}${quote}`;
}

export function formatNumberParam(value: number, maxDecimals = 10): string {
  if (!Number.isFinite(value)) return '0';
  const fixed = value.toFixed(maxDecimals);
  return fixed.replace(/\.?0+$/, '') || '0';
}

export function toNumber(value: unknown, fallback = 0): number {
  if (typeof value === 'number') return Number.isFinite(value) ? value : fallback;
  if (typeof value === 'string' && value.trim() !== '') {
    const n = Number(value);
    return Number.isFinite(n) ? n : fallback;
  }
  return fallback;
}

export function buildQueryString(params: Record<string, string | number | boolean | undefined>): string {
  const entries: string[] = [];
  for (const [k, v] of Object.entries(params)) {
    if (v === undefined || v === '') continue;
    entries.push(`${encodeURIComponent(k)}=${encodeURIComponent(String(v))}`);
  }
  return entries.join('&');
}
