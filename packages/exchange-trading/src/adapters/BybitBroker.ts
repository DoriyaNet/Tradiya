import type {
  ExchangeAccountProfile,
  ExchangeAccountSnapshot,
  ExchangeAssetBalance,
  ExchangeClosedPosition,
  ExchangeOrder,
  ExchangePlaceOrderRequest,
  ExchangePosition,
  ExchangeTestResult,
  ExchangeTrade,
  MarginMode,
  TradingMarketType,
} from '@tradiya/shared';
import { hmacSha256Hex } from '../crypto';
import {
  buildQueryString,
  ExchangeApiError,
  ExchangeHttpClient,
  formatNumberParam,
  normalizeExchangeSymbol,
  splitSymbolParts,
  toNumber,
} from '../http';
import {
  getExchangeBrokerMeta,
  type BrokerClientOptions,
  type IExchangeBroker,
} from '../types';

const BYBIT_LIVE_URL = 'https://api.bybit.com';
const BYBIT_TESTNET_URL = 'https://api-testnet.bybit.com';
const RECV_WINDOW = '5000';

interface BybitEnvelope<T> {
  retCode: number;
  retMsg: string;
  result: T;
}

export class BybitBroker implements IExchangeBroker {
  public readonly exchange = 'bybit' as const;
  public readonly meta = getExchangeBrokerMeta('bybit');
  public readonly profile: ExchangeAccountProfile;
  private readonly http: ExchangeHttpClient;
  private readonly now: () => number;

  constructor(profile: ExchangeAccountProfile, options?: BrokerClientOptions) {
    this.profile = profile;
    this.http = new ExchangeHttpClient('bybit', options?.fetchFn, options?.timeoutMs);
    this.now = options?.now ?? (() => Date.now());
  }

  private get baseUrl(): string {
    return this.profile.testnet ? BYBIT_TESTNET_URL : BYBIT_LIVE_URL;
  }

  private category(marketType: TradingMarketType): 'linear' | 'spot' {
    return marketType === 'futures' ? 'linear' : 'spot';
  }

  private toPair(symbol: string): string {
    const { base, quote } = splitSymbolParts(symbol);
    return `${base}${quote}`;
  }

  private async signedRequest<T>(
    method: 'GET' | 'POST',
    path: string,
    query?: Record<string, string | number | boolean | undefined>,
    bodyObj?: Record<string, unknown>,
    ignoreCodes?: number[],
  ): Promise<T> {
    const qs = query ? buildQueryString(query) : '';
    const bodyStr = bodyObj ? JSON.stringify(bodyObj) : '';
    const timestamp = String(this.now());
    const payload = method === 'GET' ? qs : bodyStr;
    const prehash = `${timestamp}${this.profile.credentials.apiKey}${RECV_WINDOW}${payload}`;
    const sign = await hmacSha256Hex(this.profile.credentials.apiSecret, prehash);

    const url = qs ? `${this.baseUrl}${path}?${qs}` : `${this.baseUrl}${path}`;
    const res = await this.http.request<BybitEnvelope<T>>({
      method,
      url,
      headers: {
        'X-BAPI-API-KEY': this.profile.credentials.apiKey,
        'X-BAPI-TIMESTAMP': timestamp,
        'X-BAPI-RECV-WINDOW': RECV_WINDOW,
        'X-BAPI-SIGN': sign,
        'X-BAPI-SIGN-TYPE': '2',
        'Content-Type': 'application/json',
      },
      body: method === 'POST' ? bodyStr : undefined,
    });

    const envelope = res.data;
    const retCode =
      envelope && typeof envelope === 'object' ? envelope.retCode : undefined;
    if (
      res.status >= 400 ||
      (retCode !== undefined && retCode !== 0 && !ignoreCodes?.includes(retCode))
    ) {
      const msg =
        (envelope && typeof envelope === 'object' && envelope.retMsg) ||
        `HTTP ${res.status}`;
      throw new ExchangeApiError('bybit', `Bybit: ${msg}`, {
        status: res.status,
        code: retCode,
        rawBody: res.rawText,
      });
    }

    return envelope.result;
  }

  public async testConnection(): Promise<ExchangeTestResult> {
    const start = this.now();
    try {
      const res = await this.signedRequest<{
        list?: Array<{ totalEquity?: string }>;
      }>('GET', '/v5/account/wallet-balance', { accountType: 'UNIFIED' });
      const eq = res?.list?.[0]?.totalEquity
        ? toNumber(res.list[0].totalEquity)
        : undefined;
      return {
        ok: true,
        latencyMs: Math.max(1, this.now() - start),
        message: this.profile.testnet ? 'Unified Testnet connected' : 'Unified Live connected',
        canTrade: true,
        equityPreview: eq,
      };
    } catch (err) {
      return {
        ok: false,
        latencyMs: Math.max(1, this.now() - start),
        message: err instanceof Error ? err.message : String(err),
      };
    }
  }

  public async fetchSnapshot(
    marketType: TradingMarketType = this.profile.marketType,
  ): Promise<ExchangeAccountSnapshot> {
    const fetchedAt = this.now();
    const category = this.category(marketType);

    const [balRes, orderRes, posRes, execRes, closedPnlRes] = await Promise.all([
      this.signedRequest<{
        list?: Array<{
          totalEquity?: string;
          totalAvailableBalance?: string;
          totalPerpUPL?: string;
          accountIMRate?: string;
          accountMMRate?: string;
          coin?: Array<{
            coin: string;
            walletBalance: string;
            availableToWithdraw?: string;
            locked?: string;
            usdValue?: string;
            unrealisedPnl?: string;
          }>;
        }>;
      }>('GET', '/v5/account/wallet-balance', { accountType: 'UNIFIED' }),
      this.signedRequest<{
        list?: Array<{
          orderId: string;
          orderLinkId?: string;
          symbol: string;
          side: string;
          orderType: string;
          qty: string;
          cumExecQty?: string;
          price?: string;
          triggerPrice?: string;
          avgPrice?: string;
          reduceOnly?: boolean;
          orderStatus: string;
          createdTime: string;
          updatedTime: string;
        }>;
      }>('GET', '/v5/order/realtime', {
        category,
        ...(category === 'linear' ? { settleCoin: 'USDT' } : {}),
      }),
      category === 'linear'
        ? this.signedRequest<{
            list?: Array<{
              symbol: string;
              side: string;
              size: string;
              avgPrice: string;
              markPrice: string;
              liqPrice?: string;
              leverage?: string;
              tradeMode?: number;
              unrealisedPnl: string;
              positionValue?: string;
              positionIM?: string;
              positionMM?: string;
              curRealisedPnl?: string;
              cumRealisedPnl?: string;
              takeProfit?: string;
              stopLoss?: string;
              updatedTime?: string;
            }>;
          }>('GET', '/v5/position/list', { category: 'linear', settleCoin: 'USDT' })
        : Promise.resolve({ list: [] }),
      this.signedRequest<{
        list?: Array<{
          execId: string;
          orderId: string;
          symbol: string;
          side: string;
          execQty: string;
          execPrice: string;
          execFee: string;
          feeCurrency?: string;
          execTime: string;
        }>;
      }>('GET', '/v5/execution/list', { category, limit: 30 }).catch(() => ({
        list: [],
      })),
      category === 'linear'
        ? this.signedRequest<{
            list?: Array<{
              orderId?: string;
              symbol: string;
              side: string;
              qty?: string;
              closedSize?: string;
              avgEntryPrice?: string;
              avgExitPrice?: string;
              closedPnl?: string;
              leverage?: string;
              openFee?: string;
              closeFee?: string;
              createdTime?: string;
              updatedTime?: string;
            }>;
          }>('GET', '/v5/position/closed-pnl', { category: 'linear', limit: 50 }).catch(
            () => ({ list: [] }),
          )
        : Promise.resolve({ list: [] }),
    ]);

    const acct = balRes?.list?.[0];
    const balances: ExchangeAssetBalance[] = (acct?.coin ?? [])
      .map((c) => {
        const total = toNumber(c.walletBalance);
        const locked = toNumber(c.locked);
        const free = toNumber(c.availableToWithdraw, Math.max(0, total - locked));
        return {
          asset: c.coin,
          free,
          locked,
          total,
          usdValue: toNumber(c.usdValue) || undefined,
          unrealizedPnl: toNumber(c.unrealisedPnl) || undefined,
        };
      })
      .filter((b) => b.total > 0 || (b.unrealizedPnl ?? 0) !== 0);

    const positions: ExchangePosition[] = (posRes?.list ?? [])
      .filter((p) => toNumber(p.size) > 0)
      .map((p) => {
        const qty = toNumber(p.size);
        const entry = toNumber(p.avgPrice);
        const mark = toNumber(p.markPrice);
        const upnl = toNumber(p.unrealisedPnl);
        const im = toNumber(p.positionIM);
        const mm = toNumber(p.positionMM);
        const posVal = toNumber(p.positionValue) || qty * (mark || entry);
        const side: 'long' | 'short' = p.side === 'Sell' ? 'short' : 'long';
        return {
          id: `${p.symbol}_${side}`,
          symbol: normalizeExchangeSymbol(p.symbol),
          exchangeSymbol: p.symbol,
          marketType: 'futures',
          side,
          quantity: qty,
          entryPrice: entry,
          markPrice: mark,
          liquidationPrice: toNumber(p.liqPrice) || undefined,
          leverage: toNumber(p.leverage, 1),
          marginMode: p.tradeMode === 1 ? 'isolated' : 'cross',
          unrealizedPnl: upnl,
          unrealizedPnlPercent: im > 0 ? (upnl / im) * 100 : 0,
          positionValue: posVal || undefined,
          initialMargin: im || undefined,
          maintenanceMargin: mm || undefined,
          realizedPnl:
            p.curRealisedPnl !== undefined
              ? toNumber(p.curRealisedPnl)
              : p.cumRealisedPnl !== undefined
                ? toNumber(p.cumRealisedPnl)
                : undefined,
          takeProfit: toNumber(p.takeProfit) || undefined,
          stopLoss: toNumber(p.stopLoss) || undefined,
          updatedAt: toNumber(p.updatedTime, fetchedAt),
        };
      });

    const openOrders: ExchangeOrder[] = (orderRes?.list ?? []).map((o) => ({
      id: o.orderId,
      clientOrderId: o.orderLinkId,
      symbol: normalizeExchangeSymbol(o.symbol),
      exchangeSymbol: o.symbol,
      marketType,
      side: o.side === 'Buy' ? 'buy' : 'sell',
      type: o.triggerPrice
        ? 'stop'
        : o.orderType === 'Market'
          ? 'market'
          : 'limit',
      quantity: toNumber(o.qty),
      filledQuantity: toNumber(o.cumExecQty),
      price: toNumber(o.price) || undefined,
      stopPrice: toNumber(o.triggerPrice) || undefined,
      avgFillPrice: toNumber(o.avgPrice) || undefined,
      reduceOnly: o.reduceOnly,
      status:
        o.orderStatus === 'PartiallyFilled'
          ? 'partially_filled'
          : o.orderStatus === 'Filled'
            ? 'filled'
            : o.orderStatus === 'Cancelled'
              ? 'cancelled'
              : 'open',
      createdAt: toNumber(o.createdTime, fetchedAt),
      updatedAt: toNumber(o.updatedTime, fetchedAt),
    }));

    const recentTrades: ExchangeTrade[] = (execRes?.list ?? [])
      .map((tr) => ({
        id: tr.execId,
        orderId: tr.orderId,
        symbol: normalizeExchangeSymbol(tr.symbol),
        side: tr.side === 'Buy' ? ('buy' as const) : ('sell' as const),
        quantity: toNumber(tr.execQty),
        price: toNumber(tr.execPrice),
        fee: Math.abs(toNumber(tr.execFee)),
        feeAsset: tr.feeCurrency,
        timestamp: toNumber(tr.execTime, fetchedAt),
      }))
      .sort((a, b) => b.timestamp - a.timestamp);

    const closedPositions: ExchangeClosedPosition[] = (closedPnlRes?.list ?? [])
      .map((r, idx) => {
        // Bybit closed-pnl `side` is the closing order side: Buy closes short, Sell closes long.
        const side: 'long' | 'short' = r.side === 'Buy' ? 'short' : 'long';
        const qty = toNumber(r.closedSize ?? r.qty);
        const entryPrice = toNumber(r.avgEntryPrice);
        const closePrice = toNumber(r.avgExitPrice);
        const realizedPnl = toNumber(r.closedPnl);
        const leverage = Math.max(1, toNumber(r.leverage, 1));
        const margin = (qty * entryPrice) / leverage;
        const roiPercent =
          margin > 0
            ? (realizedPnl / margin) * 100
            : entryPrice > 0
              ? ((side === 'long' ? closePrice - entryPrice : entryPrice - closePrice) /
                  entryPrice) *
                leverage *
                100
              : 0;
        const fee = Math.abs(toNumber(r.openFee)) + Math.abs(toNumber(r.closeFee));
        const closedAt = toNumber(r.updatedTime ?? r.createdTime, fetchedAt);
        return {
          id: r.orderId || `${r.symbol}_${closedAt}_${idx}`,
          symbol: normalizeExchangeSymbol(r.symbol),
          exchangeSymbol: r.symbol,
          marketType: 'futures' as const,
          side,
          quantity: qty,
          entryPrice,
          closePrice,
          realizedPnl,
          roiPercent,
          leverage,
          fee: fee > 0 ? fee : undefined,
          openedAt: r.createdTime ? toNumber(r.createdTime) : undefined,
          closedAt,
        };
      })
      .sort((a, b) => b.closedAt - a.closedAt);

    return {
      accountId: this.profile.id,
      exchange: 'bybit',
      marketType,
      testnet: this.profile.testnet,
      quoteAsset: 'USDT',
      totalEquity: toNumber(acct?.totalEquity),
      availableBalance: toNumber(acct?.totalAvailableBalance),
      unrealizedPnl: toNumber(acct?.totalPerpUPL),
      initialMarginRate:
        acct?.accountIMRate !== undefined ? toNumber(acct.accountIMRate) * 100 : undefined,
      maintenanceMarginRate:
        acct?.accountMMRate !== undefined ? toNumber(acct.accountMMRate) * 100 : undefined,
      balances,
      positions,
      closedPositions,
      openOrders,
      recentTrades,
      fetchedAt,
    };
  }

  public async placeOrder(req: ExchangePlaceOrderRequest): Promise<ExchangeOrder> {
    const category = this.category(req.marketType);
    const symbol = this.toPair(req.symbol);
    const body: Record<string, unknown> = {
      category,
      symbol,
      side: req.side === 'buy' ? 'Buy' : 'Sell',
      orderType: req.type === 'limit' ? 'Limit' : 'Market',
      qty: formatNumberParam(req.quantity),
    };
    if (req.type === 'limit' && req.price) {
      body.price = formatNumberParam(req.price);
    }
    if (req.type === 'stop') {
      body.triggerPrice = formatNumberParam(req.stopPrice ?? req.price ?? 0);
      body.triggerDirection = req.side === 'buy' ? 1 : 2;
      if (req.price) {
        body.orderType = 'Limit';
        body.price = formatNumberParam(req.price);
      }
    }
    if (category === 'linear' && req.reduceOnly) {
      body.reduceOnly = true;
    }
    if (req.takeProfit && req.takeProfit > 0) {
      body.takeProfit = formatNumberParam(req.takeProfit);
    }
    if (req.stopLoss && req.stopLoss > 0) {
      body.stopLoss = formatNumberParam(req.stopLoss);
    }

    const res = await this.signedRequest<{ orderId: string; orderLinkId?: string }>(
      'POST',
      '/v5/order/create',
      undefined,
      body,
    );

    const ts = this.now();
    return {
      id: res.orderId,
      clientOrderId: res.orderLinkId,
      symbol: normalizeExchangeSymbol(symbol),
      exchangeSymbol: symbol,
      marketType: req.marketType,
      side: req.side,
      type: req.type,
      quantity: req.quantity,
      filledQuantity: 0,
      price: req.price,
      stopPrice: req.stopPrice,
      reduceOnly: req.reduceOnly,
      status: req.type === 'market' ? 'filled' : 'open',
      createdAt: ts,
      updatedAt: ts,
    };
  }

  public async cancelOrder(params: {
    symbol: string;
    orderId: string;
    marketType: TradingMarketType;
  }): Promise<void> {
    await this.signedRequest('POST', '/v5/order/cancel', undefined, {
      category: this.category(params.marketType),
      symbol: this.toPair(params.symbol),
      orderId: params.orderId,
    });
  }

  public async cancelAllOrders(params: {
    symbol?: string;
    marketType: TradingMarketType;
  }): Promise<void> {
    const category = this.category(params.marketType);
    await this.signedRequest('POST', '/v5/order/cancel-all', undefined, {
      category,
      ...(params.symbol ? { symbol: this.toPair(params.symbol) } : {}),
      ...(category === 'linear' && !params.symbol ? { settleCoin: 'USDT' } : {}),
    });
  }

  public async closePosition(params: {
    position: ExchangePosition;
    quantity?: number;
    price?: number;
    type?: 'market' | 'limit';
  }): Promise<ExchangeOrder> {
    const orderType = params.type === 'limit' && params.price ? 'limit' : 'market';
    return this.placeOrder({
      symbol: params.position.exchangeSymbol || params.position.symbol,
      marketType: 'futures',
      side: params.position.side === 'long' ? 'sell' : 'buy',
      type: orderType,
      quantity: params.quantity ?? params.position.quantity,
      price: orderType === 'limit' ? params.price : undefined,
      reduceOnly: true,
    });
  }

  public async setPositionTpSl(params: {
    position: ExchangePosition;
    takeProfit?: number;
    stopLoss?: number;
  }): Promise<void> {
    const body: Record<string, unknown> = {
      category: 'linear',
      symbol: this.toPair(params.position.exchangeSymbol || params.position.symbol),
      positionIdx: 0,
      tpslMode: 'Full',
    };
    if (params.takeProfit !== undefined) {
      body.takeProfit = params.takeProfit > 0 ? formatNumberParam(params.takeProfit) : '0';
    }
    if (params.stopLoss !== undefined) {
      body.stopLoss = params.stopLoss > 0 ? formatNumberParam(params.stopLoss) : '0';
    }
    await this.signedRequest('POST', '/v5/position/trading-stop', undefined, body, [34040]);
  }

  public async setLeverage(params: {
    symbol: string;
    leverage: number;
    marginMode?: MarginMode;
  }): Promise<void> {
    const levStr = String(Math.max(1, Math.round(params.leverage)));
    await this.signedRequest(
      'POST',
      '/v5/position/set-leverage',
      undefined,
      {
        category: 'linear',
        symbol: this.toPair(params.symbol),
        buyLeverage: levStr,
        sellLeverage: levStr,
      },
      [110043], // "leverage not modified"
    );
  }
}
