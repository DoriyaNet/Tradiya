import type { MarketSegment } from './types.js';

export type MarketExchangeId = 'binance' | 'okx' | 'bybit' | 'bitget' | 'gate';

export const ALL_MARKET_EXCHANGES: readonly MarketExchangeId[] = [
  'binance',
  'okx',
  'bybit',
  'bitget',
  'gate',
] as const;

export interface ExchangePingResult {
  exchange: MarketExchangeId;
  ok: boolean;
  latencyMs: number | null;
  checkedAt: number;
}

export interface ParsedSymbol {
  raw: string;
  exchange?: MarketExchangeId;
  /** Display ticker without exchange prefix, preserving `.P` when perpetual (e.g. `BTCUSDT` or `BTCUSDT.P`) */
  ticker: string;
  /** Clean pair without exchange prefix or `.P` / `-SWAP` suffix (e.g. `BTCUSDT`) */
  pair: string;
  /** `'perp'` when `.P` or `-SWAP` suffix is explicitly present; `undefined` otherwise */
  market?: MarketSegment;
}

const EXCHANGE_DISPLAY_NAMES: Record<MarketExchangeId, string> = {
  binance: 'Binance',
  okx: 'OKX',
  bybit: 'Bybit',
  bitget: 'Bitget',
  gate: 'Gate',
};

export function normalizeExchangeId(exchange?: string): MarketExchangeId | undefined {
  if (!exchange) return undefined;
  const clean = exchange.trim().toLowerCase();
  if (clean === 'binance') return 'binance';
  if (clean === 'okx' || clean === 'okex') return 'okx';
  if (clean === 'bybit') return 'bybit';
  if (clean === 'bitget') return 'bitget';
  if (clean === 'gate' || clean === 'gate.io' || clean === 'gateio') return 'gate';
  return undefined;
}

export function getExchangeDisplayName(exchange: MarketExchangeId | string): string {
  const normalized = normalizeExchangeId(exchange);
  if (normalized) return EXCHANGE_DISPLAY_NAMES[normalized];
  if (exchange.trim().toLowerCase() === 'mock') return 'Mock';
  return exchange;
}

export function parseQualifiedSymbol(input: string): ParsedSymbol {
  const raw = input.trim().toUpperCase();
  if (!raw) {
    return { raw: '', ticker: '', pair: '' };
  }

  let exchange: MarketExchangeId | undefined;
  let body = raw;
  const colonIdx = raw.indexOf(':');
  if (colonIdx > 0) {
    const prefix = raw.slice(0, colonIdx);
    const parsedEx = normalizeExchangeId(prefix);
    if (parsedEx) {
      exchange = parsedEx;
      body = raw.slice(colonIdx + 1).trim();
    }
  }

  let market: MarketSegment | undefined;
  let pairBody = body;

  if (/\.P$/i.test(pairBody)) {
    market = 'perp';
    pairBody = pairBody.slice(0, -2);
  } else if (/-SWAP$/i.test(pairBody)) {
    market = 'perp';
    pairBody = pairBody.slice(0, -5);
  } else if (/_PERP$/i.test(pairBody) || /-PERP$/i.test(pairBody)) {
    market = 'perp';
    pairBody = pairBody.slice(0, -5);
  }

  const pair = pairBody.replace(/[-/_]/g, '');
  const ticker = market === 'perp' ? `${pair}.P` : pair;

  return {
    raw,
    exchange,
    ticker,
    pair,
    market,
  };
}

export function formatQualifiedSymbol(
  exchange: MarketExchangeId,
  symbolOrPair: string,
  market?: MarketSegment,
): string {
  const parsed = parseQualifiedSymbol(symbolOrPair);
  if (!parsed.pair) return '';
  const isPerp = market === 'perp' || parsed.market === 'perp';
  const ticker = market === 'spot' ? parsed.pair : isPerp ? `${parsed.pair}.P` : parsed.ticker;
  return `${exchange.toUpperCase()}:${ticker}`;
}

export function isPerpSymbol(symbol: string): boolean {
  return parseQualifiedSymbol(symbol).market === 'perp';
}

export function getDisplayTicker(symbol: string): string {
  const parsed = parseQualifiedSymbol(symbol);
  return parsed.ticker || symbol.trim().toUpperCase();
}
