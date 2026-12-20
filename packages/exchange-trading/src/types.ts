import type {
  ExchangeAccountProfile,
  ExchangeAccountSnapshot,
  ExchangeBrokerId,
  ExchangeBrokerMeta,
  ExchangeOrder,
  ExchangePlaceOrderRequest,
  ExchangePosition,
  ExchangeTestResult,
  MarginMode,
  TradingMarketType,
} from '@tradiya/shared';

export interface BrokerClientOptions {
  fetchFn?: typeof fetch;
  now?: () => number;
  timeoutMs?: number;
}

export interface IExchangeBroker {
  readonly exchange: ExchangeBrokerId;
  readonly meta: ExchangeBrokerMeta;
  readonly profile: ExchangeAccountProfile;
  testConnection(): Promise<ExchangeTestResult>;
  fetchSnapshot(marketType?: TradingMarketType): Promise<ExchangeAccountSnapshot>;
  placeOrder(req: ExchangePlaceOrderRequest): Promise<ExchangeOrder>;
  cancelOrder(params: {
    symbol: string;
    orderId: string;
    marketType: TradingMarketType;
  }): Promise<void>;
  cancelAllOrders(params: {
    symbol?: string;
    marketType: TradingMarketType;
  }): Promise<void>;
  closePosition(params: {
    position: ExchangePosition;
    quantity?: number;
    price?: number;
    type?: 'market' | 'limit';
  }): Promise<ExchangeOrder>;
  setPositionTpSl(params: {
    position: ExchangePosition;
    takeProfit?: number;
    stopLoss?: number;
  }): Promise<void>;
  setLeverage(params: {
    symbol: string;
    leverage: number;
    marginMode?: MarginMode;
  }): Promise<void>;
}

export const EXCHANGE_BROKER_CATALOG: readonly ExchangeBrokerMeta[] = [
  {
    id: 'binance',
    name: 'Binance',
    zhName: '币安 Binance',
    accentColor: '#F0B90B',
    requiresPassphrase: false,
    supportsTestnet: true,
    supportsSpot: true,
    supportsFutures: true,
    apiKeyHintZh: '在 Binance API 管理中创建密钥，勾选现货或合约交易权限，切勿勾选提现权限。',
    apiKeyHintEn: 'Create an API key in Binance API Management with Spot/Futures trading enabled; never enable withdrawals.',
  },
  {
    id: 'okx',
    name: 'OKX',
    zhName: '欧易 OKX',
    accentColor: '#FFFFFF',
    requiresPassphrase: true,
    supportsTestnet: true,
    supportsSpot: true,
    supportsFutures: true,
    apiKeyHintZh: '需要填写 API Key、Secret Key 和 Passphrase（口令）；模拟盘请在 OKX 模拟交易中申请密钥。',
    apiKeyHintEn: 'Requires API Key, Secret Key, and Passphrase. For testnet, create a demo trading key on OKX.',
  },
  {
    id: 'bybit',
    name: 'Bybit',
    zhName: 'Bybit',
    accentColor: '#F7A600',
    requiresPassphrase: false,
    supportsTestnet: true,
    supportsSpot: true,
    supportsFutures: true,
    apiKeyHintZh: '支持 Bybit V5 统一交易账户，建议仅授予订单/持仓读写权限并绑定 IP 白名单。',
    apiKeyHintEn: 'Supports Bybit V5 Unified Trading Account. Grant only order/position permissions and whitelist your IP.',
  },
  {
    id: 'bitget',
    name: 'Bitget',
    zhName: 'Bitget',
    accentColor: '#00F0FF',
    requiresPassphrase: true,
    supportsTestnet: true,
    supportsSpot: true,
    supportsFutures: true,
    apiKeyHintZh: '需要填写 API Key、Secret Key 和 Passphrase；支持现货及 USDT 永续合约。',
    apiKeyHintEn: 'Requires API Key, Secret Key, and Passphrase. Supports Spot and USDT-M Perpetual Futures.',
  },
  {
    id: 'gate',
    name: 'Gate.io',
    zhName: 'Gate.io',
    accentColor: '#17E6A1',
    requiresPassphrase: false,
    supportsTestnet: true,
    supportsSpot: true,
    supportsFutures: true,
    apiKeyHintZh: '使用 Gate.io API v4 签名，支持现货及 USDT 结算永续合约。',
    apiKeyHintEn: 'Uses Gate.io API v4 signatures. Supports Spot and USDT-settled Perpetual Futures.',
  },
] as const;

export function getExchangeBrokerMeta(id: ExchangeBrokerId): ExchangeBrokerMeta {
  return (
    EXCHANGE_BROKER_CATALOG.find((m) => m.id === id) ?? EXCHANGE_BROKER_CATALOG[0]
  );
}
