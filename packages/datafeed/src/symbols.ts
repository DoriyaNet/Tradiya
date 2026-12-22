import {
  parseQualifiedSymbol,
  type AssetCategory,
  type MarketSegment,
  type SymbolInfo,
} from '@tradiya/shared';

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
    category: 'crypto',
    market: 'spot',
    pricescale: 100,
    minMove: 1,
    baseAsset: 'BTC',
    quoteAsset: 'USDT',
    basePrice: 94250,
    keywords: ['BITCOIN', '比特币', '大饼'],
  },
  {
    symbol: 'ETHUSDT',
    ticker: 'ETHUSDT',
    name: 'Ethereum / Tether USD',
    exchange: 'CRYPTO',
    type: 'crypto',
    category: 'crypto',
    market: 'spot',
    pricescale: 100,
    minMove: 1,
    baseAsset: 'ETH',
    quoteAsset: 'USDT',
    basePrice: 3240,
    keywords: ['ETHEREUM', '以太坊', '二饼'],
  },
  {
    symbol: 'SOLUSDT',
    ticker: 'SOLUSDT',
    name: 'Solana / Tether USD',
    exchange: 'CRYPTO',
    type: 'crypto',
    category: 'crypto',
    market: 'spot',
    pricescale: 100,
    minMove: 1,
    baseAsset: 'SOL',
    quoteAsset: 'USDT',
    basePrice: 188.5,
    keywords: ['SOLANA', '索拉纳'],
  },
  {
    symbol: 'BNBUSDT',
    ticker: 'BNBUSDT',
    name: 'BNB / Tether USD',
    exchange: 'CRYPTO',
    type: 'crypto',
    category: 'crypto',
    market: 'spot',
    pricescale: 100,
    minMove: 1,
    baseAsset: 'BNB',
    quoteAsset: 'USDT',
    basePrice: 685.4,
    keywords: ['BINANCE COIN', '币安币'],
  },
  {
    symbol: 'XRPUSDT',
    ticker: 'XRPUSDT',
    name: 'XRP / Tether USD',
    exchange: 'CRYPTO',
    type: 'crypto',
    category: 'crypto',
    market: 'spot',
    pricescale: 10000,
    minMove: 1,
    baseAsset: 'XRP',
    quoteAsset: 'USDT',
    basePrice: 2.425,
    keywords: ['RIPPLE', '瑞波'],
  },
  {
    symbol: 'DOGEUSDT',
    ticker: 'DOGEUSDT',
    name: 'Dogecoin / Tether USD',
    exchange: 'CRYPTO',
    type: 'crypto',
    category: 'crypto',
    market: 'spot',
    pricescale: 100000,
    minMove: 1,
    baseAsset: 'DOGE',
    quoteAsset: 'USDT',
    basePrice: 0.3425,
    keywords: ['DOGECOIN', '狗狗币'],
  },
  {
    symbol: 'ADAUSDT',
    ticker: 'ADAUSDT',
    name: 'Cardano / Tether USD',
    exchange: 'CRYPTO',
    type: 'crypto',
    category: 'crypto',
    market: 'spot',
    pricescale: 10000,
    minMove: 1,
    baseAsset: 'ADA',
    quoteAsset: 'USDT',
    basePrice: 0.942,
    keywords: ['CARDANO', '艾达币'],
  },
  {
    symbol: 'AVAXUSDT',
    ticker: 'AVAXUSDT',
    name: 'Avalanche / Tether USD',
    exchange: 'CRYPTO',
    type: 'crypto',
    category: 'crypto',
    market: 'spot',
    pricescale: 100,
    minMove: 1,
    baseAsset: 'AVAX',
    quoteAsset: 'USDT',
    basePrice: 38.65,
    keywords: ['AVALANCHE', '雪崩'],
  },
  {
    symbol: 'LINKUSDT',
    ticker: 'LINKUSDT',
    name: 'Chainlink / Tether USD',
    exchange: 'CRYPTO',
    type: 'crypto',
    category: 'crypto',
    market: 'spot',
    pricescale: 100,
    minMove: 1,
    baseAsset: 'LINK',
    quoteAsset: 'USDT',
    basePrice: 22.48,
    keywords: ['CHAINLINK', '预言机'],
  },
  {
    symbol: 'DOTUSDT',
    ticker: 'DOTUSDT',
    name: 'Polkadot / Tether USD',
    exchange: 'CRYPTO',
    type: 'crypto',
    category: 'crypto',
    market: 'spot',
    pricescale: 1000,
    minMove: 1,
    baseAsset: 'DOT',
    quoteAsset: 'USDT',
    basePrice: 7.285,
    keywords: ['POLKADOT', '波卡'],
  },
  {
    symbol: 'SUIUSDT',
    ticker: 'SUIUSDT',
    name: 'Sui / Tether USD',
    exchange: 'CRYPTO',
    type: 'crypto',
    category: 'crypto',
    market: 'spot',
    pricescale: 10000,
    minMove: 1,
    baseAsset: 'SUI',
    quoteAsset: 'USDT',
    basePrice: 3.864,
    keywords: ['SUI'],
  },
  {
    symbol: 'TONUSDT',
    ticker: 'TONUSDT',
    name: 'Toncoin / Tether USD',
    exchange: 'CRYPTO',
    type: 'crypto',
    category: 'crypto',
    market: 'spot',
    pricescale: 1000,
    minMove: 1,
    baseAsset: 'TON',
    quoteAsset: 'USDT',
    basePrice: 5.462,
    keywords: ['TONCOIN', 'TELEGRAM'],
  },
] as const;

export const TRADFI_SYMBOLS: readonly BuiltinSymbolEntry[] = [
  // Precious Metals
  {
    symbol: 'XAUUSDT',
    ticker: 'XAUUSDT',
    name: 'Gold / Tether USD',
    exchange: 'TRADFI',
    type: 'metal',
    category: 'metal',
    market: 'perp',
    tradfi: true,
    pricescale: 100,
    minMove: 1,
    baseAsset: 'XAU',
    quoteAsset: 'USDT',
    basePrice: 2920,
    keywords: ['GOLD', '黄金', '现货黄金', '贵金属', 'XAU'],
  },
  {
    symbol: 'XAGUSDT',
    ticker: 'XAGUSDT',
    name: 'Silver / Tether USD',
    exchange: 'TRADFI',
    type: 'metal',
    category: 'metal',
    market: 'perp',
    tradfi: true,
    pricescale: 1000,
    minMove: 1,
    baseAsset: 'XAG',
    quoteAsset: 'USDT',
    basePrice: 32.65,
    keywords: ['SILVER', '白银', '贵金属', 'XAG'],
  },
  {
    symbol: 'XPTUSDT',
    ticker: 'XPTUSDT',
    name: 'Platinum / Tether USD',
    exchange: 'TRADFI',
    type: 'metal',
    category: 'metal',
    market: 'perp',
    tradfi: true,
    pricescale: 100,
    minMove: 1,
    baseAsset: 'XPT',
    quoteAsset: 'USDT',
    basePrice: 985.5,
    keywords: ['PLATINUM', '铂金', '贵金属'],
  },
  {
    symbol: 'XPDUSDT',
    ticker: 'XPDUSDT',
    name: 'Palladium / Tether USD',
    exchange: 'TRADFI',
    type: 'metal',
    category: 'metal',
    market: 'perp',
    tradfi: true,
    pricescale: 100,
    minMove: 1,
    baseAsset: 'XPD',
    quoteAsset: 'USDT',
    basePrice: 965.0,
    keywords: ['PALLADIUM', '钯金', '贵金属'],
  },
  {
    symbol: 'PAXGUSDT',
    ticker: 'PAXGUSDT',
    name: 'PAX Gold / Tether USD',
    exchange: 'TRADFI',
    type: 'metal',
    category: 'metal',
    market: 'spot',
    tradfi: true,
    pricescale: 100,
    minMove: 1,
    baseAsset: 'PAXG',
    quoteAsset: 'USDT',
    basePrice: 2920,
    keywords: ['GOLD', '黄金', 'PAX GOLD', '贵金属'],
  },
  {
    symbol: 'XAUTUSDT',
    ticker: 'XAUTUSDT',
    name: 'Tether Gold / Tether USD',
    exchange: 'TRADFI',
    type: 'metal',
    category: 'metal',
    market: 'spot',
    tradfi: true,
    pricescale: 100,
    minMove: 1,
    baseAsset: 'XAUT',
    quoteAsset: 'USDT',
    basePrice: 2920,
    keywords: ['GOLD', '黄金', 'TETHER GOLD', '贵金属'],
  },
  // Commodities
  {
    symbol: 'CLUSDT',
    ticker: 'CLUSDT',
    name: 'WTI Crude Oil / Tether USD',
    exchange: 'TRADFI',
    type: 'commodity',
    category: 'commodity',
    market: 'perp',
    tradfi: true,
    pricescale: 100,
    minMove: 1,
    baseAsset: 'CL',
    quoteAsset: 'USDT',
    basePrice: 71.4,
    keywords: ['OIL', 'WTI', 'CRUDE', '原油', '美油', '大宗商品'],
  },
  {
    symbol: 'BZUSDT',
    ticker: 'BZUSDT',
    name: 'Brent Crude Oil / Tether USD',
    exchange: 'TRADFI',
    type: 'commodity',
    category: 'commodity',
    market: 'perp',
    tradfi: true,
    pricescale: 100,
    minMove: 1,
    baseAsset: 'BZ',
    quoteAsset: 'USDT',
    basePrice: 75.1,
    keywords: ['BRENT', 'OIL', '布伦特原油', '原油', '大宗商品'],
  },
  {
    symbol: 'NGUSDT',
    ticker: 'NGUSDT',
    name: 'Natural Gas / Tether USD',
    exchange: 'TRADFI',
    type: 'commodity',
    category: 'commodity',
    market: 'perp',
    tradfi: true,
    pricescale: 1000,
    minMove: 1,
    baseAsset: 'NG',
    quoteAsset: 'USDT',
    basePrice: 3.85,
    keywords: ['GAS', 'NATURAL GAS', '天然气', '能源', '大宗商品'],
  },
  {
    symbol: 'XCUUSDT',
    ticker: 'XCUUSDT',
    name: 'Copper / Tether USD',
    exchange: 'TRADFI',
    type: 'commodity',
    category: 'commodity',
    market: 'perp',
    tradfi: true,
    pricescale: 1000,
    minMove: 1,
    baseAsset: 'XCU',
    quoteAsset: 'USDT',
    basePrice: 4.52,
    keywords: ['COPPER', '铜', '大宗商品'],
  },
  // Stocks
  {
    symbol: 'TSLAUSDT',
    ticker: 'TSLAUSDT',
    name: 'Tesla Inc. / Tether USD',
    exchange: 'TRADFI',
    type: 'stock',
    category: 'stock',
    market: 'perp',
    tradfi: true,
    pricescale: 100,
    minMove: 1,
    baseAsset: 'TSLA',
    quoteAsset: 'USDT',
    basePrice: 355,
    keywords: ['TESLA', '特斯拉', '美股', '股票'],
  },
  {
    symbol: 'NVDAUSDT',
    ticker: 'NVDAUSDT',
    name: 'NVIDIA Corp. / Tether USD',
    exchange: 'TRADFI',
    type: 'stock',
    category: 'stock',
    market: 'perp',
    tradfi: true,
    pricescale: 100,
    minMove: 1,
    baseAsset: 'NVDA',
    quoteAsset: 'USDT',
    basePrice: 138.5,
    keywords: ['NVIDIA', '英伟达', '美股', '股票'],
  },
  {
    symbol: 'AAPLUSDT',
    ticker: 'AAPLUSDT',
    name: 'Apple Inc. / Tether USD',
    exchange: 'TRADFI',
    type: 'stock',
    category: 'stock',
    market: 'perp',
    tradfi: true,
    pricescale: 100,
    minMove: 1,
    baseAsset: 'AAPL',
    quoteAsset: 'USDT',
    basePrice: 242,
    keywords: ['APPLE', '苹果', '美股', '股票'],
  },
  {
    symbol: 'MSFTUSDT',
    ticker: 'MSFTUSDT',
    name: 'Microsoft Corp. / Tether USD',
    exchange: 'TRADFI',
    type: 'stock',
    category: 'stock',
    market: 'perp',
    tradfi: true,
    pricescale: 100,
    minMove: 1,
    baseAsset: 'MSFT',
    quoteAsset: 'USDT',
    basePrice: 415,
    keywords: ['MICROSOFT', '微软', '美股', '股票'],
  },
  {
    symbol: 'AMZNUSDT',
    ticker: 'AMZNUSDT',
    name: 'Amazon.com Inc. / Tether USD',
    exchange: 'TRADFI',
    type: 'stock',
    category: 'stock',
    market: 'perp',
    tradfi: true,
    pricescale: 100,
    minMove: 1,
    baseAsset: 'AMZN',
    quoteAsset: 'USDT',
    basePrice: 228,
    keywords: ['AMAZON', '亚马逊', '美股', '股票'],
  },
  {
    symbol: 'GOOGLUSDT',
    ticker: 'GOOGLUSDT',
    name: 'Alphabet Inc. / Tether USD',
    exchange: 'TRADFI',
    type: 'stock',
    category: 'stock',
    market: 'perp',
    tradfi: true,
    pricescale: 100,
    minMove: 1,
    baseAsset: 'GOOGL',
    quoteAsset: 'USDT',
    basePrice: 186,
    keywords: ['GOOGLE', 'ALPHABET', '谷歌', '美股', '股票'],
  },
  {
    symbol: 'METAUSDT',
    ticker: 'METAUSDT',
    name: 'Meta Platforms / Tether USD',
    exchange: 'TRADFI',
    type: 'stock',
    category: 'stock',
    market: 'perp',
    tradfi: true,
    pricescale: 100,
    minMove: 1,
    baseAsset: 'META',
    quoteAsset: 'USDT',
    basePrice: 695,
    keywords: ['META', 'FACEBOOK', '美股', '股票'],
  },
  {
    symbol: 'MSTRUSDT',
    ticker: 'MSTRUSDT',
    name: 'Strategy Inc. / Tether USD',
    exchange: 'TRADFI',
    type: 'stock',
    category: 'stock',
    market: 'perp',
    tradfi: true,
    pricescale: 100,
    minMove: 1,
    baseAsset: 'MSTR',
    quoteAsset: 'USDT',
    basePrice: 330,
    keywords: ['MICROSTRATEGY', 'STRATEGY', '微策略', '美股', '股票'],
  },
  {
    symbol: 'COINUSDT',
    ticker: 'COINUSDT',
    name: 'Coinbase Global / Tether USD',
    exchange: 'TRADFI',
    type: 'stock',
    category: 'stock',
    market: 'perp',
    tradfi: true,
    pricescale: 100,
    minMove: 1,
    baseAsset: 'COIN',
    quoteAsset: 'USDT',
    basePrice: 265,
    keywords: ['COINBASE', '美股', '股票'],
  },
  {
    symbol: 'AMDUSDT',
    ticker: 'AMDUSDT',
    name: 'Advanced Micro Devices / Tether USD',
    exchange: 'TRADFI',
    type: 'stock',
    category: 'stock',
    market: 'perp',
    tradfi: true,
    pricescale: 100,
    minMove: 1,
    baseAsset: 'AMD',
    quoteAsset: 'USDT',
    basePrice: 115,
    keywords: ['AMD', '超威半导体', '美股', '股票'],
  },
  {
    symbol: 'INTCUSDT',
    ticker: 'INTCUSDT',
    name: 'Intel Corp. / Tether USD',
    exchange: 'TRADFI',
    type: 'stock',
    category: 'stock',
    market: 'perp',
    tradfi: true,
    pricescale: 100,
    minMove: 1,
    baseAsset: 'INTC',
    quoteAsset: 'USDT',
    basePrice: 24.5,
    keywords: ['INTEL', '英特尔', '美股', '股票'],
  },
  {
    symbol: 'PLTRUSDT',
    ticker: 'PLTRUSDT',
    name: 'Palantir Technologies / Tether USD',
    exchange: 'TRADFI',
    type: 'stock',
    category: 'stock',
    market: 'perp',
    tradfi: true,
    pricescale: 100,
    minMove: 1,
    baseAsset: 'PLTR',
    quoteAsset: 'USDT',
    basePrice: 112,
    keywords: ['PALANTIR', '美股', '股票'],
  },
  {
    symbol: 'HOODUSDT',
    ticker: 'HOODUSDT',
    name: 'Robinhood Markets / Tether USD',
    exchange: 'TRADFI',
    type: 'stock',
    category: 'stock',
    market: 'perp',
    tradfi: true,
    pricescale: 100,
    minMove: 1,
    baseAsset: 'HOOD',
    quoteAsset: 'USDT',
    basePrice: 58,
    keywords: ['ROBINHOOD', '美股', '股票'],
  },
  {
    symbol: 'NFLXUSDT',
    ticker: 'NFLXUSDT',
    name: 'Netflix Inc. / Tether USD',
    exchange: 'TRADFI',
    type: 'stock',
    category: 'stock',
    market: 'perp',
    tradfi: true,
    pricescale: 100,
    minMove: 1,
    baseAsset: 'NFLX',
    quoteAsset: 'USDT',
    basePrice: 1015,
    keywords: ['NETFLIX', '奈飞', '美股', '股票'],
  },
  {
    symbol: 'BABAUSDT',
    ticker: 'BABAUSDT',
    name: 'Alibaba Group / Tether USD',
    exchange: 'TRADFI',
    type: 'stock',
    category: 'stock',
    market: 'perp',
    tradfi: true,
    pricescale: 100,
    minMove: 1,
    baseAsset: 'BABA',
    quoteAsset: 'USDT',
    basePrice: 125,
    keywords: ['ALIBABA', '阿里巴巴', '中概股', '股票'],
  },
  // Indices & ETFs
  {
    symbol: 'SPYUSDT',
    ticker: 'SPYUSDT',
    name: 'S&P 500 ETF (SPY) / Tether USD',
    exchange: 'TRADFI',
    type: 'index',
    category: 'index',
    market: 'perp',
    tradfi: true,
    pricescale: 100,
    minMove: 1,
    baseAsset: 'SPY',
    quoteAsset: 'USDT',
    basePrice: 605,
    keywords: ['SP500', 'S&P500', '标普', '标普500', '指数', 'ETF'],
  },
  {
    symbol: 'QQQUSDT',
    ticker: 'QQQUSDT',
    name: 'Nasdaq-100 ETF (QQQ) / Tether USD',
    exchange: 'TRADFI',
    type: 'index',
    category: 'index',
    market: 'perp',
    tradfi: true,
    pricescale: 100,
    minMove: 1,
    baseAsset: 'QQQ',
    quoteAsset: 'USDT',
    basePrice: 535,
    keywords: ['NASDAQ', '纳斯达克', '纳指', '指数', 'ETF'],
  },
  {
    symbol: 'DIAUSDT',
    ticker: 'DIAUSDT',
    name: 'Dow Jones ETF (DIA) / Tether USD',
    exchange: 'TRADFI',
    type: 'index',
    category: 'index',
    market: 'perp',
    tradfi: true,
    pricescale: 100,
    minMove: 1,
    baseAsset: 'DIA',
    quoteAsset: 'USDT',
    basePrice: 444,
    keywords: ['DOW', '道琼斯', '道指', '指数', 'ETF'],
  },
  {
    symbol: 'IWMUSDT',
    ticker: 'IWMUSDT',
    name: 'Russell 2000 ETF (IWM) / Tether USD',
    exchange: 'TRADFI',
    type: 'index',
    category: 'index',
    market: 'perp',
    tradfi: true,
    pricescale: 100,
    minMove: 1,
    baseAsset: 'IWM',
    quoteAsset: 'USDT',
    basePrice: 225,
    keywords: ['RUSSELL', '罗素2000', '指数', 'ETF'],
  },
  // Forex
  {
    symbol: 'EURUSDT',
    ticker: 'EURUSDT',
    name: 'Euro / Tether USD',
    exchange: 'TRADFI',
    type: 'forex',
    category: 'forex',
    market: 'spot',
    tradfi: true,
    pricescale: 10000,
    minMove: 1,
    baseAsset: 'EUR',
    quoteAsset: 'USDT',
    basePrice: 1.046,
    keywords: ['EURO', 'EUR', '欧元', '外汇'],
  },
  {
    symbol: 'GBPUSDT',
    ticker: 'GBPUSDT',
    name: 'British Pound / Tether USD',
    exchange: 'TRADFI',
    type: 'forex',
    category: 'forex',
    market: 'spot',
    tradfi: true,
    pricescale: 10000,
    minMove: 1,
    baseAsset: 'GBP',
    quoteAsset: 'USDT',
    basePrice: 1.262,
    keywords: ['GBP', 'POUND', '英镑', '外汇'],
  },
  {
    symbol: 'AUDUSDT',
    ticker: 'AUDUSDT',
    name: 'Australian Dollar / Tether USD',
    exchange: 'TRADFI',
    type: 'forex',
    category: 'forex',
    market: 'spot',
    tradfi: true,
    pricescale: 10000,
    minMove: 1,
    baseAsset: 'AUD',
    quoteAsset: 'USDT',
    basePrice: 0.635,
    keywords: ['AUD', '澳元', '外汇'],
  },
] as const;

export const ALL_BUILTIN_SYMBOLS: readonly BuiltinSymbolEntry[] = [
  ...BUILTIN_SYMBOLS,
  ...TRADFI_SYMBOLS,
];

const SYMBOL_MAP = new Map<string, BuiltinSymbolEntry>(
  ALL_BUILTIN_SYMBOLS.map((entry) => [entry.symbol, entry]),
);

const METAL_BASES = new Set(['XAU', 'XAG', 'XPT', 'XPD', 'PAXG', 'XAUT']);
const COMMODITY_BASES = new Set(['CL', 'BZ', 'NG', 'XCU', 'WTI', 'BRENT', 'NATGAS', 'COPPER', 'UKOIL', 'USOIL']);
const INDEX_BASES = new Set(['SPY', 'QQQ', 'DIA', 'IWM', 'SOXL', 'TQQQ', 'VOO', 'SPX', 'NDX', 'DJI']);
const FOREX_BASES = new Set(['EUR', 'GBP', 'JPY', 'AUD', 'CAD', 'CHF', 'NZD', 'CNH', 'HKD', 'SGD']);
const STOCK_BASES = new Set([
  'TSLA', 'NVDA', 'AAPL', 'MSFT', 'AMZN', 'GOOGL', 'GOOG', 'META', 'MSTR', 'COIN',
  'AMD', 'INTC', 'PLTR', 'HOOD', 'NFLX', 'BABA', 'TSM', 'AVGO', 'ORCL', 'CRM',
  'NFLX', 'PYPL', 'DIS', 'JPM', 'BAC', 'WMT', 'KO', 'NKE', 'GME', 'AMC', 'JD', 'PDD', 'NIO', 'BIDU',
]);

export function classifySymbolAsset(
  baseAsset?: string,
  symbol?: string,
  hints?: { contractType?: string; instCategory?: string; pairType?: string },
): { category: AssetCategory; tradfi: boolean } {
  const normSym = symbol ? normalizeSymbolInput(symbol) : '';
  const builtin = normSym ? SYMBOL_MAP.get(normSym) : undefined;
  if (builtin?.category) {
    return {
      category: builtin.category,
      tradfi: Boolean(builtin.tradfi || builtin.category !== 'crypto'),
    };
  }

  const base = (baseAsset ?? '').trim().toUpperCase().replace(/^1000/, '');
  const isTradfiHint =
    hints?.contractType === 'TRADIFI_PERPETUAL' ||
    hints?.pairType?.toLowerCase().includes('tradfi') === true;

  if (METAL_BASES.has(base)) {
    return { category: 'metal', tradfi: true };
  }
  if (COMMODITY_BASES.has(base)) {
    return { category: 'commodity', tradfi: true };
  }
  if (INDEX_BASES.has(base)) {
    return { category: 'index', tradfi: true };
  }
  if (FOREX_BASES.has(base)) {
    return { category: 'forex', tradfi: true };
  }
  if (STOCK_BASES.has(base)) {
    return { category: 'stock', tradfi: true };
  }

  if (hints?.instCategory === '4') {
    return {
      category: METAL_BASES.has(base) ? 'metal' : 'commodity',
      tradfi: true,
    };
  }
  if (hints?.instCategory === '3') {
    return { category: 'stock', tradfi: true };
  }
  if (hints?.instCategory === '2' || hints?.instCategory === '5') {
    return { category: 'forex', tradfi: true };
  }
  if (isTradfiHint) {
    return { category: 'stock', tradfi: true };
  }

  return { category: 'crypto', tradfi: false };
}

export function toSymbolInfo(
  entry: BuiltinSymbolEntry,
  exchangeOverride?: string,
  typeOverride?: SymbolInfo['type'],
  marketOverride?: MarketSegment,
): SymbolInfo {
  const category = entry.category ?? 'crypto';
  const resolvedType =
    typeOverride ??
    (category === 'crypto' ? entry.type : (category as SymbolInfo['type']));
  return {
    symbol: entry.symbol,
    ticker: entry.ticker,
    name: entry.name,
    exchange: exchangeOverride ?? entry.exchange,
    type: resolvedType,
    category,
    market: marketOverride ?? entry.market ?? 'spot',
    tradfi: Boolean(entry.tradfi || category !== 'crypto'),
    pricescale: entry.pricescale,
    minMove: entry.minMove,
    baseAsset: entry.baseAsset,
    quoteAsset: entry.quoteAsset,
    keywords: entry.keywords ? [...entry.keywords] : undefined,
  };
}

export function normalizeSymbolInput(symbol: string): string {
  return parseQualifiedSymbol(symbol).pair;
}

export function findBuiltinSymbol(symbol: string): BuiltinSymbolEntry | null {
  const normalized = normalizeSymbolInput(symbol);
  return SYMBOL_MAP.get(normalized) ?? null;
}

function matchesKeywords(item: SymbolInfo, rawQuery: string): boolean {
  const kw = item.keywords ?? SYMBOL_MAP.get(item.symbol.toUpperCase())?.keywords;
  if (!kw || kw.length === 0) return false;
  for (let i = 0; i < kw.length; i++) {
    if (kw[i].toUpperCase().includes(rawQuery)) return true;
  }
  return false;
}

export function searchBuiltinSymbols(
  query?: string,
  exchangeOverride?: string,
  typeOverride?: SymbolInfo['type'],
): SymbolInfo[] {
  const rawQuery = query ? query.trim().toUpperCase() : '';
  const cleanQuery = rawQuery ? normalizeSymbolInput(rawQuery) : '';
  const matches = rawQuery
    ? ALL_BUILTIN_SYMBOLS.filter(
        (s) =>
          s.symbol.includes(cleanQuery) ||
          s.name.toUpperCase().includes(rawQuery) ||
          (s.baseAsset && s.baseAsset.includes(cleanQuery)) ||
          matchesKeywords(s, rawQuery),
      )
    : ALL_BUILTIN_SYMBOLS;

  return matches.map((entry) =>
    toSymbolInfo(
      entry,
      exchangeOverride,
      typeOverride && entry.category === 'crypto' ? typeOverride : undefined,
    ),
  );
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

export const MAX_SYMBOL_SEARCH_RESULTS = 150;
export const CATALOG_CACHE_TTL_MS = 5 * 60 * 1000;

const QUOTE_PRIORITY: Record<string, number> = {
  USDT: 0,
  USDC: 1,
  BTC: 2,
  FDUSD: 3,
};

const BUILTIN_ORDER = new Map<string, number>(
  ALL_BUILTIN_SYMBOLS.map((entry, index) => [entry.symbol, index]),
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

/** Sort an exchange symbol catalog prioritizing USDT, USDC, BTC, FDUSD and popular assets. */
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
 * Empty query returns builtin popular crypto + TradFi symbols merged first + top catalog pairs up to `limit`.
 */
export function searchCatalogSymbols(
  catalog: readonly SymbolInfo[],
  query: string | undefined,
  exchange: string,
  type: SymbolInfo['type'] = 'crypto',
  limit = MAX_SYMBOL_SEARCH_RESULTS,
): SymbolInfo[] {
  const rawQuery = query ? query.trim().toUpperCase() : '';
  const colonIdx = rawQuery.indexOf(':');
  const queryNoPrefix =
    colonIdx > 0 ? rawQuery.slice(colonIdx + 1).trim() : rawQuery;
  const wantsPerp =
    /\.P$/i.test(queryNoPrefix) ||
    /-SWAP$/i.test(queryNoPrefix) ||
    /[-_]PERP$/i.test(queryNoPrefix);
  const cleanQuery = queryNoPrefix ? normalizeSymbolInput(queryNoPrefix) : '';

  if (!cleanQuery && !queryNoPrefix) {
    const bySymbol = new Map<string, SymbolInfo>();
    for (const item of catalog) {
      bySymbol.set(item.symbol.toUpperCase(), item);
    }

    const result: SymbolInfo[] = [];
    const seen = new Set<string>();

    for (const builtin of ALL_BUILTIN_SYMBOLS) {
      const live = bySymbol.get(builtin.symbol);
      result.push(
        live ??
          toSymbolInfo(
            builtin,
            exchange,
            builtin.category === 'crypto' ? type : undefined,
          ),
      );
      seen.add(builtin.symbol);
      if (result.length >= limit) return result;

      // Also surface matching perpetual (.P) pair right next to builtin spot crypto symbols
      const perpKey = `${builtin.symbol}.P`;
      const livePerp = bySymbol.get(perpKey);
      if (livePerp && !seen.has(perpKey)) {
        result.push(livePerp);
        seen.add(perpKey);
        if (result.length >= limit) return result;
      }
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
    const pair = normalizeSymbolInput(sym);
    const isPerp = item.market === 'perp' || sym.endsWith('.P');
    const base = (item.baseAsset ?? '').toUpperCase();
    const name = item.name.toUpperCase();

    if (wantsPerp && !isPerp) continue;

    let tier = 0;
    if (wantsPerp) {
      if (sym === queryNoPrefix || sym === `${cleanQuery}.P` || (isPerp && pair === cleanQuery)) {
        tier = 1;
      } else if (cleanQuery && (base === cleanQuery || base === queryNoPrefix)) {
        tier = 2;
      } else if (cleanQuery && pair.startsWith(cleanQuery)) {
        tier = 3;
      } else if (
        (cleanQuery && pair.includes(cleanQuery)) ||
        sym.includes(queryNoPrefix) ||
        name.includes(queryNoPrefix) ||
        matchesKeywords(item, queryNoPrefix)
      ) {
        tier = 4;
      }
    } else {
      if (cleanQuery && sym === cleanQuery) {
        tier = 1;
      } else if (cleanQuery && sym === `${cleanQuery}.P`) {
        tier = 2;
      } else if (cleanQuery && (base === cleanQuery || base === queryNoPrefix)) {
        tier = 3;
      } else if (
        (cleanQuery && (pair.startsWith(cleanQuery) || sym.startsWith(cleanQuery))) ||
        sym.startsWith(queryNoPrefix)
      ) {
        tier = 4;
      } else if (
        (cleanQuery && pair.includes(cleanQuery)) ||
        sym.includes(queryNoPrefix) ||
        name.includes(queryNoPrefix) ||
        matchesKeywords(item, queryNoPrefix)
      ) {
        tier = 5;
      }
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

    const aPair = normalizeSymbolInput(a.item.symbol);
    const bPair = normalizeSymbolInput(b.item.symbol);
    const builtinDiff = getBuiltinOrder(aPair) - getBuiltinOrder(bPair);
    if (builtinDiff !== 0) return builtinDiff;

    if (aPair !== bPair) return aPair.localeCompare(bPair);

    // Spot before perp for the same pair
    const aPerp = a.item.market === 'perp' || a.item.symbol.endsWith('.P') ? 1 : 0;
    const bPerp = b.item.market === 'perp' || b.item.symbol.endsWith('.P') ? 1 : 0;
    if (aPerp !== bPerp) return aPerp - bPerp;

    return a.item.symbol.localeCompare(b.item.symbol);
  });

  return ranked.slice(0, limit).map((entry) => entry.item);
}
