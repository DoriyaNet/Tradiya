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

const BINANCE_SPOT_LIVE = 'https://api.binance.com';
const BINANCE_SPOT_TESTNET = 'https://testnet.binance.vision';
const BINANCE_FUTURES_LIVE = 'https://fapi.binance.com';
const BINANCE_FUTURES_TESTNET = 'https://testnet.binancefuture.com';

interface BinanceErrorBody {
  code?: number;
  msg?: string;
}

export class BinanceBroker implements IExchangeBroker {
  public readonly exchange = 'binance' as const;
  public readonly meta = getExchangeBrokerMeta('binance');
  public readonly profile: ExchangeAccountProfile;
  private readonly http: ExchangeHttpClient;
  private readonly now: () => number;

  constructor(profile: ExchangeAccountProfile, options?: BrokerClientOptions) {
    this.profile = profile;
    this.http = new ExchangeHttpClient('binance', options?.fetchFn, options?.timeoutMs);
    this.now = options?.now ?? (() => Date.now());
  }

  private baseUrl(marketType: TradingMarketType): string {
    if (marketType === 'futures') {
      return this.profile.testnet ? BINANCE_FUTURES_TESTNET : BINANCE_FUTURES_LIVE;
    }
    return this.profile.testnet ? BINANCE_SPOT_TESTNET : BINANCE_SPOT_LIVE;
  }

  private toPair(symbol: string): string {
    const { base, quote } = splitSymbolParts(symbol);
    return `${base}${quote}`;
  }

  private async signedRequest<T>(
    marketType: TradingMarketType,
    method: 'GET' | 'POST' | 'DELETE',
    path: string,
    params: Record<string, string | number | boolean | undefined> = {},
  ): Promise<T> {
    const allParams: Record<string, string | number | boolean | undefined> = {
      ...params,
      recvWindow: 5000,
      timestamp: this.now(),
    };
    const qs = buildQueryString(allParams);
    const sig = await hmacSha256Hex(this.profile.credentials.apiSecret, qs);
    const signedQs = `${qs}&signature=${sig}`;
    const url = `${this.baseUrl(marketType)}${path}?${signedQs}`;

    const res = await this.http.request<T & BinanceErrorBody>({
      method,
      url,
      headers: {
        'X-MBX-APIKEY': this.profile.credentials.apiKey,
        'Content-Type': 'application/json',
      },
    });

    if (res.status >= 400) {
      const msg =
        (res.data && typeof res.data === 'object' && 'msg' in res.data && res.data.msg) ||
        `HTTP ${res.status}`;
      const code =
        res.data && typeof res.data === 'object' && 'code' in res.data
          ? res.data.code
          : undefined;
      throw new ExchangeApiError('binance', `Binance: ${msg}`, {
        status: res.status,
        code,
        rawBody: res.rawText,
      });
    }

    return res.data as T;
  }

  public async testConnection(): Promise<ExchangeTestResult> {
    const start = this.now();
    try {
      const marketType = this.profile.marketType;
      if (marketType === 'futures') {
        const acct = await this.signedRequest<{
          canTrade?: boolean;
          totalWalletBalance?: string;
          totalMarginBalance?: string;
        }>('futures', 'GET', '/fapi/v2/account');
        return {
          ok: true,
          latencyMs: Math.max(1, this.now() - start),
          message: this.profile.testnet ? 'Futures Testnet connected' : 'Futures Live connected',
          canTrade: acct.canTrade !== false,
          equityPreview: toNumber(acct.totalMarginBalance ?? acct.totalWalletBalance),
        };
      }
      const acct = await this.signedRequest<{
        canTrade?: boolean;
        balances?: Array<{ asset: string; free: string; locked: string }>;
      }>('spot', 'GET', '/api/v3/account');
      const usdt = acct.balances?.find((b) => b.asset === 'USDT');
      return {
        ok: true,
        latencyMs: Math.max(1, this.now() - start),
        message: this.profile.testnet ? 'Spot Testnet connected' : 'Spot Live connected',
        canTrade: acct.canTrade !== false,
        equityPreview: usdt ? toNumber(usdt.free) + toNumber(usdt.locked) : undefined,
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
    if (marketType === 'futures') {
      const [acct, posRows, openOrderRows] = await Promise.all([
        this.signedRequest<{
          totalMarginBalance?: string;
          totalWalletBalance?: string;
          availableBalance?: string;
          totalUnrealizedProfit?: string;
          assets?: Array<{
            asset: string;
            walletBalance: string;
            availableBalance: string;
            unrealizedProfit: string;
          }>;
        }>('futures', 'GET', '/fapi/v2/account'),
        this.signedRequest<
          Array<{
            symbol: string;
            positionAmt: string;
            entryPrice: string;
            markPrice: string;
            unRealizedProfit: string;
            liquidationPrice: string;
            leverage: string;
            marginType: string;
            updateTime?: number;
          }>
        >('futures', 'GET', '/fapi/v2/positionRisk'),
        this.signedRequest<
          Array<{
            orderId: number;
            clientOrderId?: string;
            symbol: string;
            side: string;
            type: string;
            origQty: string;
            executedQty: string;
            price: string;
            stopPrice?: string;
            avgPrice?: string;
            reduceOnly?: boolean;
            status: string;
            time: number;
            updateTime: number;
          }>
        >('futures', 'GET', '/fapi/v1/openOrders'),
      ]);

      const balances: ExchangeAssetBalance[] = (acct.assets ?? [])
        .map((a) => {
          const total = toNumber(a.walletBalance);
          const free = toNumber(a.availableBalance);
          const upnl = toNumber(a.unrealizedProfit);
          return {
            asset: a.asset,
            free,
            locked: Math.max(0, total - free),
            total,
            unrealizedPnl: upnl,
          };
        })
        .filter((b) => b.total > 0 || (b.unrealizedPnl ?? 0) !== 0);

      const positions: ExchangePosition[] = (posRows ?? [])
        .filter((p) => toNumber(p.positionAmt) !== 0)
        .map((p) => {
          const amt = toNumber(p.positionAmt);
          const entry = toNumber(p.entryPrice);
          const mark = toNumber(p.markPrice);
          const upnl = toNumber(p.unRealizedProfit);
          const notional = Math.abs(amt) * (mark || entry);
          const lev = toNumber(p.leverage, 1);
          const margin = lev > 0 ? (Math.abs(amt) * entry) / lev : Math.abs(amt) * entry;
          return {
            id: `${p.symbol}_${amt > 0 ? 'long' : 'short'}`,
            symbol: normalizeExchangeSymbol(p.symbol),
            exchangeSymbol: p.symbol,
            marketType: 'futures' as const,
            side: amt > 0 ? ('long' as const) : ('short' as const),
            quantity: Math.abs(amt),
            entryPrice: entry,
            markPrice: mark,
            liquidationPrice: toNumber(p.liquidationPrice) || undefined,
            leverage: lev,
            marginMode:
              p.marginType?.toLowerCase() === 'isolated' ? 'isolated' : 'cross',
            unrealizedPnl: upnl,
            unrealizedPnlPercent: margin > 0 ? (upnl / margin) * 100 : 0,
            positionValue: notional || undefined,
            initialMargin: margin || undefined,
            updatedAt: p.updateTime ?? fetchedAt,
          };
        });

      const openOrders: ExchangeOrder[] = (openOrderRows ?? []).map((o) =>
        this.mapOrder(o, 'futures'),
      );

      let recentTrades: ExchangeTrade[] = [];
      try {
        const tradeRows = await this.signedRequest<
          Array<{
            id: number;
            orderId: number;
            symbol: string;
            side: string;
            qty: string;
            price: string;
            commission: string;
            commissionAsset?: string;
            realizedPnl?: string;
            time: number;
          }>
        >('futures', 'GET', '/fapi/v1/userTrades', { limit: 50 });
        recentTrades = (tradeRows ?? [])
          .map((tr) => ({
            id: String(tr.id),
            orderId: String(tr.orderId),
            symbol: normalizeExchangeSymbol(tr.symbol),
            side: tr.side.toLowerCase() === 'buy' ? ('buy' as const) : ('sell' as const),
            quantity: toNumber(tr.qty),
            price: toNumber(tr.price),
            fee: toNumber(tr.commission),
            feeAsset: tr.commissionAsset,
            realizedPnl: toNumber(tr.realizedPnl),
            timestamp: tr.time,
          }))
          .sort((a, b) => b.timestamp - a.timestamp);
      } catch {
        // Optional trade history failure should not block account snapshot
      }

      const closedGroups = new Map<
        string,
        {
          id: string;
          symbol: string;
          side: 'long' | 'short';
          qty: number;
          notional: number;
          realizedPnl: number;
          fee: number;
          closedAt: number;
        }
      >();
      for (const tr of recentTrades) {
        const pnl = tr.realizedPnl ?? 0;
        if (pnl === 0) continue;
        const gKey = `${tr.orderId}_${tr.symbol}`;
        const closedSide: 'long' | 'short' = tr.side === 'sell' ? 'long' : 'short';
        const existing = closedGroups.get(gKey);
        if (existing) {
          existing.qty += tr.quantity;
          existing.notional += tr.quantity * tr.price;
          existing.realizedPnl += pnl;
          existing.fee += Math.abs(tr.fee);
          existing.closedAt = Math.max(existing.closedAt, tr.timestamp);
        } else {
          closedGroups.set(gKey, {
            id: gKey,
            symbol: tr.symbol,
            side: closedSide,
            qty: tr.quantity,
            notional: tr.quantity * tr.price,
            realizedPnl: pnl,
            fee: Math.abs(tr.fee),
            closedAt: tr.timestamp,
          });
        }
      }
      const closedPositions: ExchangeClosedPosition[] = Array.from(closedGroups.values())
        .map((g) => {
          const closePrice = g.qty > 0 ? g.notional / g.qty : 0;
          const entryPrice =
            g.qty > 0
              ? Math.max(
                  0,
                  g.side === 'long'
                    ? closePrice - g.realizedPnl / g.qty
                    : closePrice + g.realizedPnl / g.qty,
                )
              : 0;
          const roiPercent =
            entryPrice > 0
              ? ((g.side === 'long' ? closePrice - entryPrice : entryPrice - closePrice) /
                  entryPrice) *
                100
              : 0;
          return {
            id: g.id,
            symbol: g.symbol,
            exchangeSymbol: g.symbol,
            marketType: 'futures' as const,
            side: g.side,
            quantity: g.qty,
            entryPrice,
            closePrice,
            realizedPnl: g.realizedPnl,
            roiPercent,
            fee: g.fee > 0 ? g.fee : undefined,
            closedAt: g.closedAt,
          };
        })
        .sort((a, b) => b.closedAt - a.closedAt);

      return {
        accountId: this.profile.id,
        exchange: 'binance',
        marketType: 'futures',
        testnet: this.profile.testnet,
        quoteAsset: 'USDT',
        totalEquity: toNumber(acct.totalMarginBalance ?? acct.totalWalletBalance),
        availableBalance: toNumber(acct.availableBalance),
        unrealizedPnl: toNumber(acct.totalUnrealizedProfit),
        balances,
        positions,
        closedPositions,
        openOrders,
        recentTrades,
        fetchedAt,
      };
    }

    // Spot snapshot
    const [acct, openOrderRows] = await Promise.all([
      this.signedRequest<{
        balances?: Array<{ asset: string; free: string; locked: string }>;
      }>('spot', 'GET', '/api/v3/account'),
      this.signedRequest<
        Array<{
          orderId: number;
          clientOrderId?: string;
          symbol: string;
          side: string;
          type: string;
          origQty: string;
          executedQty: string;
          price: string;
          stopPrice?: string;
          status: string;
          time: number;
          updateTime: number;
        }>
      >('spot', 'GET', '/api/v3/openOrders'),
    ]);

    const balances: ExchangeAssetBalance[] = (acct.balances ?? [])
      .map((b) => {
        const free = toNumber(b.free);
        const locked = toNumber(b.locked);
        return {
          asset: b.asset,
          free,
          locked,
          total: free + locked,
        };
      })
      .filter((b) => b.total > 0);

    const usdtBal = balances.find((b) => b.asset === 'USDT');
    const openOrders: ExchangeOrder[] = (openOrderRows ?? []).map((o) =>
      this.mapOrder(o, 'spot'),
    );

    return {
      accountId: this.profile.id,
      exchange: 'binance',
      marketType: 'spot',
      testnet: this.profile.testnet,
      quoteAsset: 'USDT',
      totalEquity: usdtBal?.total ?? 0,
      availableBalance: usdtBal?.free ?? 0,
      unrealizedPnl: 0,
      balances,
      positions: [],
      openOrders,
      recentTrades: [],
      fetchedAt,
    };
  }

  private mapOrder(
    o: {
      orderId: number;
      clientOrderId?: string;
      symbol: string;
      side: string;
      type: string;
      origQty: string;
      executedQty: string;
      price: string;
      stopPrice?: string;
      avgPrice?: string;
      reduceOnly?: boolean;
      status: string;
      time?: number;
      updateTime?: number;
    },
    marketType: TradingMarketType,
  ): ExchangeOrder {
    const rawType = (o.type || '').toUpperCase();
    const mappedType: ExchangeOrder['type'] = rawType.includes('MARKET')
      ? 'market'
      : rawType.includes('STOP') || rawType.includes('TAKE_PROFIT')
        ? 'stop'
        : 'limit';
    const rawStatus = (o.status || '').toUpperCase();
    const status: ExchangeOrder['status'] =
      rawStatus === 'FILLED'
        ? 'filled'
        : rawStatus === 'PARTIALLY_FILLED'
          ? 'partially_filled'
          : rawStatus === 'CANCELED' || rawStatus === 'EXPIRED'
            ? 'cancelled'
            : rawStatus === 'REJECTED'
              ? 'rejected'
              : 'open';

    return {
      id: String(o.orderId),
      clientOrderId: o.clientOrderId,
      symbol: normalizeExchangeSymbol(o.symbol),
      exchangeSymbol: o.symbol,
      marketType,
      side: o.side.toLowerCase() === 'buy' ? 'buy' : 'sell',
      type: mappedType,
      quantity: toNumber(o.origQty),
      filledQuantity: toNumber(o.executedQty),
      price: toNumber(o.price) || undefined,
      stopPrice: toNumber(o.stopPrice) || undefined,
      avgFillPrice: toNumber(o.avgPrice) || undefined,
      reduceOnly: o.reduceOnly,
      status,
      createdAt: o.time ?? this.now(),
      updatedAt: o.updateTime ?? o.time ?? this.now(),
    };
  }

  public async placeOrder(req: ExchangePlaceOrderRequest): Promise<ExchangeOrder> {
    const pair = this.toPair(req.symbol);
    const side = req.side.toUpperCase();
    const qty = formatNumberParam(req.quantity);

    if (req.marketType === 'futures') {
      const params: Record<string, string | number | boolean | undefined> = {
        symbol: pair,
        side,
        quantity: qty,
        reduceOnly: req.reduceOnly ? 'true' : undefined,
      };
      if (req.type === 'market') {
        params.type = 'MARKET';
      } else if (req.type === 'limit') {
        params.type = 'LIMIT';
        params.timeInForce = 'GTC';
        params.price = formatNumberParam(req.price ?? 0);
      } else {
        params.type = 'STOP_MARKET';
        params.stopPrice = formatNumberParam(req.stopPrice ?? req.price ?? 0);
      }

      const raw = await this.signedRequest<{
        orderId: number;
        clientOrderId?: string;
        symbol: string;
        side: string;
        type: string;
        origQty: string;
        executedQty: string;
        price: string;
        stopPrice?: string;
        avgPrice?: string;
        reduceOnly?: boolean;
        status: string;
        updateTime?: number;
      }>('futures', 'POST', '/fapi/v1/order', params);

      const closeSide = req.side === 'buy' ? 'SELL' : 'BUY';
      if (req.takeProfit && req.takeProfit > 0) {
        await this.signedRequest('futures', 'POST', '/fapi/v1/order', {
          symbol: pair,
          side: closeSide,
          type: 'TAKE_PROFIT_MARKET',
          stopPrice: formatNumberParam(req.takeProfit),
          closePosition: 'true',
        }).catch(() => {});
      }
      if (req.stopLoss && req.stopLoss > 0) {
        await this.signedRequest('futures', 'POST', '/fapi/v1/order', {
          symbol: pair,
          side: closeSide,
          type: 'STOP_MARKET',
          stopPrice: formatNumberParam(req.stopLoss),
          closePosition: 'true',
        }).catch(() => {});
      }

      return this.mapOrder(raw, 'futures');
    }

    // Spot
    const params: Record<string, string | number | boolean | undefined> = {
      symbol: pair,
      side,
      quantity: qty,
    };
    if (req.type === 'market') {
      params.type = 'MARKET';
    } else if (req.type === 'limit') {
      params.type = 'LIMIT';
      params.timeInForce = 'GTC';
      params.price = formatNumberParam(req.price ?? 0);
    } else {
      params.type = 'STOP_LOSS_LIMIT';
      params.timeInForce = 'GTC';
      params.stopPrice = formatNumberParam(req.stopPrice ?? req.price ?? 0);
      params.price = formatNumberParam(req.price ?? req.stopPrice ?? 0);
    }

    const raw = await this.signedRequest<{
      orderId: number;
      clientOrderId?: string;
      symbol: string;
      side: string;
      type: string;
      origQty: string;
      executedQty: string;
      price: string;
      stopPrice?: string;
      status: string;
      transactTime?: number;
    }>('spot', 'POST', '/api/v3/order', params);

    return this.mapOrder({ ...raw, updateTime: raw.transactTime }, 'spot');
  }

  public async cancelOrder(params: {
    symbol: string;
    orderId: string;
    marketType: TradingMarketType;
  }): Promise<void> {
    const path = params.marketType === 'futures' ? '/fapi/v1/order' : '/api/v3/order';
    await this.signedRequest(params.marketType, 'DELETE', path, {
      symbol: this.toPair(params.symbol),
      orderId: params.orderId,
    });
  }

  public async cancelAllOrders(params: {
    symbol?: string;
    marketType: TradingMarketType;
  }): Promise<void> {
    if (!params.symbol) {
      throw new ExchangeApiError('binance', 'Binance requires a symbol to cancel all orders.');
    }
    const path =
      params.marketType === 'futures'
        ? '/fapi/v1/allOpenOrders'
        : '/api/v3/openOrders';
    await this.signedRequest(params.marketType, 'DELETE', path, {
      symbol: this.toPair(params.symbol),
    });
  }

  public async closePosition(params: {
    position: ExchangePosition;
    quantity?: number;
    price?: number;
    type?: 'market' | 'limit';
  }): Promise<ExchangeOrder> {
    const closeSide = params.position.side === 'long' ? 'sell' : 'buy';
    const qty = params.quantity ?? params.position.quantity;
    const orderType = params.type === 'limit' && params.price ? 'limit' : 'market';
    return this.placeOrder({
      symbol: params.position.exchangeSymbol || params.position.symbol,
      marketType: 'futures',
      side: closeSide,
      type: orderType,
      quantity: qty,
      price: orderType === 'limit' ? params.price : undefined,
      reduceOnly: true,
    });
  }

  public async setPositionTpSl(params: {
    position: ExchangePosition;
    takeProfit?: number;
    stopLoss?: number;
  }): Promise<void> {
    const pair = this.toPair(params.position.exchangeSymbol || params.position.symbol);
    const closeSide = params.position.side === 'long' ? 'SELL' : 'BUY';
    if (params.takeProfit && params.takeProfit > 0) {
      await this.signedRequest('futures', 'POST', '/fapi/v1/order', {
        symbol: pair,
        side: closeSide,
        type: 'TAKE_PROFIT_MARKET',
        stopPrice: formatNumberParam(params.takeProfit),
        closePosition: 'true',
      });
    }
    if (params.stopLoss && params.stopLoss > 0) {
      await this.signedRequest('futures', 'POST', '/fapi/v1/order', {
        symbol: pair,
        side: closeSide,
        type: 'STOP_MARKET',
        stopPrice: formatNumberParam(params.stopLoss),
        closePosition: 'true',
      });
    }
  }

  public async setLeverage(params: {
    symbol: string;
    leverage: number;
    marginMode?: MarginMode;
  }): Promise<void> {
    const pair = this.toPair(params.symbol);
    if (params.marginMode) {
      try {
        await this.signedRequest('futures', 'POST', '/fapi/v1/marginType', {
          symbol: pair,
          marginType: params.marginMode === 'isolated' ? 'ISOLATED' : 'CROSSED',
        });
      } catch (err) {
        // -4046: "No need to change margin type."
        if (!(err instanceof ExchangeApiError) || err.code !== -4046) {
          throw err;
        }
      }
    }
    await this.signedRequest('futures', 'POST', '/fapi/v1/leverage', {
      symbol: pair,
      leverage: Math.max(1, Math.round(params.leverage)),
    });
  }
}
