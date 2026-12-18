import type { SymbolInfo } from '@tradiya/shared';

export interface BuiltinSymbolEntry extends SymbolInfo {
  basePrice: number;
}

export const BUILTIN_SYMBOLS: readonly BuiltinSymbolEntry[] = [
  {
    symbol: 'BTCUSDT',
    ticker: 'BTCUSDT',
    name: 'Bitcoin / Tether USD',
    exchange: 'CRYPTO',
    type: 'crypto',
    pricescale: 100,
    minMove: 1,
    baseAsset: 'BTC',
    quoteAsset: 'USDT',
    basePrice: 94250,
  },
  {
    symbol: 'ETHUSDT',
    ticker: 'ETHUSDT',
    name: 'Ethereum / Tether USD',
    exchange: 'CRYPTO',
    type: 'crypto',
    pricescale: 100,
    minMove: 1,
    baseAsset: 'ETH',
    quoteAsset: 'USDT',
    basePrice: 3240,
  },
  {
    symbol: 'SOLUSDT',
    ticker: 'SOLUSDT',
    name: 'Solana / Tether USD',
    exchange: 'CRYPTO',
    type: 'crypto',
    pricescale: 100,
    minMove: 1,
    baseAsset: 'SOL',
    quoteAsset: 'USDT',
    basePrice: 188.5,
  },
  {
    symbol: 'BNBUSDT',
    ticker: 'BNBUSDT',
    name: 'BNB / Tether USD',
    exchange: 'CRYPTO',
    type: 'crypto',
    pricescale: 100,
    minMove: 1,
    baseAsset: 'BNB',
    quoteAsset: 'USDT',
    basePrice: 685.4,
  },
  {
    symbol: 'XRPUSDT',
    ticker: 'XRPUSDT',
    name: 'XRP / Tether USD',
    exchange: 'CRYPTO',
    type: 'crypto',
    pricescale: 10000,
    minMove: 1,
    baseAsset: 'XRP',
    quoteAsset: 'USDT',
    basePrice: 2.425,
  },
  {
    symbol: 'DOGEUSDT',
    ticker: 'DOGEUSDT',
    name: 'Dogecoin / Tether USD',
    exchange: 'CRYPTO',
    type: 'crypto',
    pricescale: 100000,
    minMove: 1,
    baseAsset: 'DOGE',
    quoteAsset: 'USDT',
    basePrice: 0.3425,
  },
  {
    symbol: 'ADAUSDT',
    ticker: 'ADAUSDT',
    name: 'Cardano / Tether USD',
    exchange: 'CRYPTO',
    type: 'crypto',
    pricescale: 10000,
    minMove: 1,
    baseAsset: 'ADA',
    quoteAsset: 'USDT',
    basePrice: 0.942,
  },
  {
    symbol: 'AVAXUSDT',
    ticker: 'AVAXUSDT',
    name: 'Avalanche / Tether USD',
    exchange: 'CRYPTO',
    type: 'crypto',
    pricescale: 100,
    minMove: 1,
    baseAsset: 'AVAX',
    quoteAsset: 'USDT',
    basePrice: 38.65,
  },
  {
    symbol: 'LINKUSDT',
    ticker: 'LINKUSDT',
    name: 'Chainlink / Tether USD',
    exchange: 'CRYPTO',
    type: 'crypto',
    pricescale: 100,
    minMove: 1,
    baseAsset: 'LINK',
    quoteAsset: 'USDT',
    basePrice: 22.48,
  },
  {
    symbol: 'DOTUSDT',
    ticker: 'DOTUSDT',
    name: 'Polkadot / Tether USD',
    exchange: 'CRYPTO',
    type: 'crypto',
    pricescale: 1000,
    minMove: 1,
    baseAsset: 'DOT',
    quoteAsset: 'USDT',
    basePrice: 7.285,
  },
  {
    symbol: 'SUIUSDT',
    ticker: 'SUIUSDT',
    name: 'Sui / Tether USD',
    exchange: 'CRYPTO',
    type: 'crypto',
    pricescale: 10000,
    minMove: 1,
    baseAsset: 'SUI',
    quoteAsset: 'USDT',
    basePrice: 3.864,
  },
  {
    symbol: 'TONUSDT',
    ticker: 'TONUSDT',
    name: 'Toncoin / Tether USD',
    exchange: 'CRYPTO',
    type: 'crypto',
    pricescale: 1000,
    minMove: 1,
    baseAsset: 'TON',
    quoteAsset: 'USDT',
    basePrice: 5.462,
  },
] as const;

const SYMBOL_MAP = new Map<string, BuiltinSymbolEntry>(
  BUILTIN_SYMBOLS.map((entry) => [entry.symbol, entry]),
);

export function toSymbolInfo(
  entry: BuiltinSymbolEntry,
  exchangeOverride?: string,
  typeOverride?: SymbolInfo['type'],
): SymbolInfo {
  return {
    symbol: entry.symbol,
    ticker: entry.ticker,
    name: entry.name,
    exchange: exchangeOverride ?? entry.exchange,
    type: typeOverride ?? entry.type,
    pricescale: entry.pricescale,
    minMove: entry.minMove,
    baseAsset: entry.baseAsset,
    quoteAsset: entry.quoteAsset,
  };
}

export function normalizeSymbolInput(symbol: string): string {
  return symbol.trim().toUpperCase().replace(/[-/]/g, '');
}

export function findBuiltinSymbol(symbol: string): BuiltinSymbolEntry | null {
  const normalized = normalizeSymbolInput(symbol);
  return SYMBOL_MAP.get(normalized) ?? null;
}

export function searchBuiltinSymbols(
  query?: string,
  exchangeOverride?: string,
  typeOverride?: SymbolInfo['type'],
): SymbolInfo[] {
  const q = query ? query.trim().toUpperCase() : '';
  const matches = q
    ? BUILTIN_SYMBOLS.filter(
        (s) =>
          s.symbol.includes(q) ||
          s.name.toUpperCase().includes(q) ||
          (s.baseAsset && s.baseAsset.includes(q)),
      )
    : BUILTIN_SYMBOLS;

  return matches.map((entry) => toSymbolInfo(entry, exchangeOverride, typeOverride));
}

export function roundPriceToScale(price: number, pricescale: number): number {
  const factor = pricescale > 0 ? pricescale : 100;
  return Math.round(price * factor) / factor;
}

export function getBasePriceForSymbol(symbol: string): number {
  return findBuiltinSymbol(symbol)?.basePrice ?? 100;
}

export function getPricescaleForSymbol(symbol: string): number {
  return findBuiltinSymbol(symbol)?.pricescale ?? 100;
}

export const MAX_SYMBOL_SEARCH_RESULTS = 80;
export const CATALOG_CACHE_TTL_MS = 5 * 60 * 1000;

const QUOTE_PRIORITY: Record<string, number> = {
  USDT: 0,
  USDC: 1,
  BTC: 2,
  FDUSD: 3,
};

const BUILTIN_ORDER = new Map<string, number>(
  BUILTIN_SYMBOLS.map((entry, index) => [entry.symbol, index]),
);

/** Convert an exchange tickSize string/number (e.g. "0.00000001") into integer pricescale. */
export function tickSizeToPricescale(tickSize?: string | number | null): number {
  if (tickSize === undefined || tickSize === null) return 100;
  const numeric = typeof tickSize === 'number' ? tickSize : Number(tickSize);
  if (!Number.isFinite(numeric) || numeric <= 0) return 100;
  return Math.max(1, Math.round(1 / numeric));
}

function getQuotePriority(quoteAsset?: string): number {
  if (!quoteAsset) return 4;
  return QUOTE_PRIORITY[quoteAsset.toUpperCase()] ?? 4;
}

function getBuiltinOrder(symbol: string): number {
  return BUILTIN_ORDER.get(symbol.toUpperCase()) ?? Number.MAX_SAFE_INTEGER;
}

/** Sort an exchange symbol catalog prioritizing USDT, USDC, BTC, FDUSD and popular coins. */
export function sortCatalogSymbols(symbols: SymbolInfo[]): SymbolInfo[] {
  return [...symbols].sort((a, b) => {
    const quoteDiff = getQuotePriority(a.quoteAsset) - getQuotePriority(b.quoteAsset);
    if (quoteDiff !== 0) return quoteDiff;

    const builtinDiff = getBuiltinOrder(a.symbol) - getBuiltinOrder(b.symbol);
    if (builtinDiff !== 0) return builtinDiff;

    return a.symbol.localeCompare(b.symbol);
  });
}

/**
 * Search and rank symbols from a loaded exchange catalog.
 * Empty query returns builtin popular symbols merged first + top catalog pairs up to `limit`.
 */
export function searchCatalogSymbols(
  catalog: readonly SymbolInfo[],
  query: string | undefined,
  exchange: string,
  type: SymbolInfo['type'] = 'crypto',
  limit = MAX_SYMBOL_SEARCH_RESULTS,
): SymbolInfo[] {
  const rawQuery = query ? query.trim().toUpperCase() : '';
  const cleanQuery = rawQuery ? normalizeSymbolInput(rawQuery) : '';

  if (!cleanQuery) {
    const bySymbol = new Map<string, SymbolInfo>();
    for (const item of catalog) {
      bySymbol.set(item.symbol.toUpperCase(), item);
    }

    const result: SymbolInfo[] = [];
    const seen = new Set<string>();

    for (const builtin of BUILTIN_SYMBOLS) {
      const live = bySymbol.get(builtin.symbol);
      result.push(live ?? toSymbolInfo(builtin, exchange, type));
      seen.add(builtin.symbol);
      if (result.length >= limit) return result;
    }

    for (const item of catalog) {
      const key = item.symbol.toUpperCase();
      if (seen.has(key)) continue;
      seen.add(key);
      result.push(item);
      if (result.length >= limit) break;
    }

    return result;
  }

  const ranked: Array<{ tier: number; item: SymbolInfo }> = [];
  for (const item of catalog) {
    const sym = item.symbol.toUpperCase();
    const base = (item.baseAsset ?? '').toUpperCase();
    const name = item.name.toUpperCase();

    let tier = 0;
    if (sym === cleanQuery || sym === rawQuery) {
      tier = 1;
    } else if (base === cleanQuery || base === rawQuery) {
      tier = 2;
    } else if (sym.startsWith(cleanQuery) || sym.startsWith(rawQuery)) {
      tier = 3;
    } else if (
      sym.includes(cleanQuery) ||
      sym.includes(rawQuery) ||
      name.includes(rawQuery)
    ) {
      tier = 4;
    }

    if (tier > 0) {
      ranked.push({ tier, item });
    }
  }

  ranked.sort((a, b) => {
    if (a.tier !== b.tier) return a.tier - b.tier;

    const quoteDiff =
      getQuotePriority(a.item.quoteAsset) - getQuotePriority(b.item.quoteAsset);
    if (quoteDiff !== 0) return quoteDiff;

    const builtinDiff = getBuiltinOrder(a.item.symbol) - getBuiltinOrder(b.item.symbol);
    if (builtinDiff !== 0) return builtinDiff;

    return a.item.symbol.localeCompare(b.item.symbol);
  });

  return ranked.slice(0, limit).map((entry) => entry.item);
}
