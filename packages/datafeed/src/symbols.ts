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
