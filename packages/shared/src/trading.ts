import type { OrderSide, OrderType } from './types';

// ============================================================================
// Multi-Exchange Trading API Types
// ============================================================================

export type ExchangeBrokerId = 'binance' | 'okx' | 'bybit' | 'bitget' | 'gate';

export type TradingMarketType = 'spot' | 'futures';

export type MarginMode = 'cross' | 'isolated';

export interface ExchangeCredentials {
  apiKey: string;
  apiSecret: string;
  passphrase?: string;
}

export interface ExchangeAccountProfile {
  id: string;
  exchange: ExchangeBrokerId;
  label: string;
  marketType: TradingMarketType;
  testnet: boolean;
  sessionOnly?: boolean;
  confirmOrders?: boolean;
  apiKeyMasked: string;
  credentials: ExchangeCredentials;
  createdAt: number;
  lastConnectedAt?: number;
}

export interface ExchangeAssetBalance {
  asset: string;
  free: number;
  locked: number;
  total: number;
  usdValue?: number;
  unrealizedPnl?: number;
}

export interface ExchangePosition {
  id: string;
  symbol: string;
  exchangeSymbol: string;
  marketType: TradingMarketType;
  side: 'long' | 'short';
  quantity: number;
  entryPrice: number;
  markPrice: number;
  liquidationPrice?: number;
  leverage?: number;
  marginMode?: MarginMode;
  unrealizedPnl: number;
  unrealizedPnlPercent: number;
  positionValue?: number;
  initialMargin?: number;
  maintenanceMargin?: number;
  realizedPnl?: number;
  breakEvenPrice?: number;
  takeProfit?: number;
  stopLoss?: number;
  updatedAt: number;
}

export interface ExchangeClosedPosition {
  id: string;
  symbol: string;
  exchangeSymbol: string;
  marketType: TradingMarketType;
  side: 'long' | 'short';
  quantity: number;
  entryPrice: number;
  closePrice: number;
  realizedPnl: number;
  roiPercent: number;
  leverage?: number;
  marginMode?: MarginMode;
  fee?: number;
  openedAt?: number;
  closedAt: number;
}

export type ExchangeOrderStatus =
  | 'open'
  | 'partially_filled'
  | 'filled'
  | 'cancelled'
  | 'rejected';

export interface ExchangeOrder {
  id: string;
  clientOrderId?: string;
  symbol: string;
  exchangeSymbol: string;
  marketType: TradingMarketType;
  side: OrderSide;
  type: OrderType;
  quantity: number;
  filledQuantity: number;
  price?: number;
  stopPrice?: number;
  avgFillPrice?: number;
  reduceOnly?: boolean;
  status: ExchangeOrderStatus;
  createdAt: number;
  updatedAt: number;
}

export interface ExchangeTrade {
  id: string;
  orderId: string;
  symbol: string;
  side: OrderSide;
  quantity: number;
  price: number;
  fee: number;
  feeAsset?: string;
  realizedPnl?: number;
  timestamp: number;
}

export interface ExchangeAccountSnapshot {
  accountId: string;
  exchange: ExchangeBrokerId;
  marketType: TradingMarketType;
  testnet: boolean;
  quoteAsset: string;
  totalEquity: number;
  availableBalance: number;
  unrealizedPnl: number;
  initialMarginRate?: number;
  maintenanceMarginRate?: number;
  balances: ExchangeAssetBalance[];
  positions: ExchangePosition[];
  closedPositions?: ExchangeClosedPosition[];
  openOrders: ExchangeOrder[];
  recentTrades: ExchangeTrade[];
  fetchedAt: number;
  error?: string;
}

export interface ExchangePlaceOrderRequest {
  symbol: string;
  marketType: TradingMarketType;
  side: OrderSide;
  type: OrderType;
  quantity: number;
  price?: number;
  stopPrice?: number;
  reduceOnly?: boolean;
  marginMode?: MarginMode;
  leverage?: number;
  takeProfit?: number;
  stopLoss?: number;
}

export interface ExchangeTestResult {
  ok: boolean;
  latencyMs: number;
  message: string;
  canTrade?: boolean;
  equityPreview?: number;
}

export interface ExchangeBrokerMeta {
  id: ExchangeBrokerId;
  name: string;
  zhName: string;
  accentColor: string;
  requiresPassphrase: boolean;
  supportsTestnet: boolean;
  supportsSpot: boolean;
  supportsFutures: boolean;
  apiKeyHintZh: string;
  apiKeyHintEn: string;
}
