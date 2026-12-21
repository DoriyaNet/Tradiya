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
import { hmacSha256Base64 } from '../crypto';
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

const BITGET_BASE_URL = 'https://api.bitget.com';
const FUTURES_PRODUCT_TYPE = 'USDT-FUTURES';

interface BitgetEnvelope<T> {
  code: string;
  msg?: string;
  data: T;
}

export class BitgetBroker implements IExchangeBroker {
  public readonly exchange = 'bitget' as const;
  public readonly meta = getExchangeBrokerMeta('bitget');
  public readonly profile: ExchangeAccountProfile;
  private readonly http: ExchangeHttpClient;
  private readonly now: () => number;

  constructor(profile: ExchangeAccountProfile, options?: BrokerClientOptions) {
    this.profile = profile;
    this.http = new ExchangeHttpClient('bitget', options?.fetchFn, options?.timeoutMs);
    this.now = options?.now ?? (() => Date.now());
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
  ): Promise<T> {
    const qs = query ? buildQueryString(query) : '';
    const requestPath = qs ? `${path}?${qs}` : path;
    const bodyStr = bodyObj ? JSON.stringify(bodyObj) : '';
    const timestamp = String(this.now());
    const prehash = `${timestamp}${method}${requestPath}${bodyStr}`;
    const sign = await hmacSha256Base64(this.profile.credentials.apiSecret, prehash);

    const headers: Record<string, string> = {
      'ACCESS-KEY': this.profile.credentials.apiKey,
      'ACCESS-SIGN': sign,
      'ACCESS-TIMESTAMP': timestamp,
      'ACCESS-PASSPHRASE': this.profile.credentials.passphrase ?? '',
      'Content-Type': 'application/json',
      locale: 'en-US',
    };
    if (this.profile.testnet) {
      headers.paptrading = '1';
    }

    const res = await this.http.request<BitgetEnvelope<T>>({
      method,
      url: `${BITGET_BASE_URL}${requestPath}`,
      headers,
      body: method === 'POST' ? bodyStr : undefined,
    });

    const envelope = res.data;
    if (
      res.status >= 400 ||
      (envelope && typeof envelope === 'object' && envelope.code !== '00000')
    ) {
      const msg =
        (envelope && typeof envelope === 'object' && envelope.msg) ||
        `HTTP ${res.status}`;
      const code = envelope && typeof envelope === 'object' ? envelope.code : undefined;
      throw new ExchangeApiError('bitget', `Bitget: ${msg}`, {
        status: res.status,
        code,
        rawBody: res.rawText,
      });
    }

    return envelope.data;
  }

  public async testConnection(): Promise<ExchangeTestResult> {
    const start = this.now();
    try {
      if (this.profile.marketType === 'futures') {
        const rows = await this.signedRequest<
          Array<{ marginCoin: string; accountEquity?: string; usdtEquity?: string }>
        >('GET', '/api/v2/mix/account/accounts', { productType: FUTURES_PRODUCT_TYPE });
        const usdt = rows?.find((r) => r.marginCoin === 'USDT') ?? rows?.[0];
        return {
          ok: true,
          latencyMs: Math.max(1, this.now() - start),
          message: this.profile.testnet ? 'Demo Futures connected' : 'Live Futures connected',
          canTrade: true,
          equityPreview: usdt
            ? toNumber(usdt.accountEquity ?? usdt.usdtEquity)
            : undefined,
        };
      }
      const rows = await this.signedRequest<
        Array<{ coin: string; available: string; frozen: string }>
      >('GET', '/api/v2/spot/account/assets');
      const usdt = rows?.find((r) => r.coin === 'USDT');
      return {
        ok: true,
        latencyMs: Math.max(1, this.now() - start),
        message: this.profile.testnet ? 'Demo Spot connected' : 'Live Spot connected',
        canTrade: true,
        equityPreview: usdt ? toNumber(usdt.available) + toNumber(usdt.frozen) : undefined,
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
      const [acctRows, posRows, pendingRes, fillRes, histPosRes] = await Promise.all([
        this.signedRequest<
          Array<{
            marginCoin: string;
            available: string;
            locked: string;
            equity: string;
            unrealizedPL: string;
            usdtEquity?: string;
          }>
        >('GET', '/api/v2/mix/account/accounts', { productType: FUTURES_PRODUCT_TYPE }),
        this.signedRequest<
          Array<{
            symbol: string;
            holdSide: string;
            total: string;
            openPriceAvg: string;
            markPrice: string;
            liquidationPrice?: string;
            leverage?: string;
            marginMode?: string;
            unrealizedPL: string;
            marginSize?: string;
            uTime?: string;
          }>
        >('GET', '/api/v2/mix/position/all-position', {
          productType: FUTURES_PRODUCT_TYPE,
          marginCoin: 'USDT',
        }),
        this.signedRequest<{
          entrustedList?: Array<{
            orderId: string;
            clientOid?: string;
            symbol: string;
            side: string;
            orderType: string;
            size: string;
            baseVolume?: string;
            price?: string;
            reduceOnly?: string;
            status: string;
            cTime: string;
            uTime: string;
          }>;
        }>('GET', '/api/v2/mix/order/orders-pending', {
          productType: FUTURES_PRODUCT_TYPE,
        }),
        this.signedRequest<{
          fillList?: Array<{
            tradeId: string;
            orderId: string;
            symbol: string;
            side: string;
            baseVolume: string;
            price: string;
            profit?: string;
            feeDetail?: Array<{ totalFee?: string; feeCoin?: string }>;
            cTime: string;
          }>;
        }>('GET', '/api/v2/mix/order/fills', {
          productType: FUTURES_PRODUCT_TYPE,
          limit: 30,
        }).catch(() => ({ fillList: [] })),
        this.signedRequest<{
          list?: Array<{
            positionId?: string;
            symbol: string;
            holdSide: string;
            marginMode?: string;
            openAvgPrice?: string;
            closeAvgPrice?: string;
            closeTotalPos?: string;
            pnl?: string;
            netProfit?: string;
            openFee?: string;
            closeFee?: string;
            leverage?: string;
            ctime?: string;
            utime?: string;
          }>;
        }>('GET', '/api/v2/mix/position/history-position', {
          productType: FUTURES_PRODUCT_TYPE,
          limit: 50,
        }).catch(() => ({ list: [] })),
      ]);

      const balances: ExchangeAssetBalance[] = (acctRows ?? []).map((a) => ({
        asset: a.marginCoin,
        free: toNumber(a.available),
        locked: toNumber(a.locked),
        total: toNumber(a.equity),
        unrealizedPnl: toNumber(a.unrealizedPL),
      }));
      const usdt = balances.find((b) => b.asset === 'USDT') ?? balances[0];

      const positions: ExchangePosition[] = (posRows ?? [])
        .filter((p) => toNumber(p.total) > 0)
        .map((p) => {
          const qty = toNumber(p.total);
          const entry = toNumber(p.openPriceAvg);
          const mark = toNumber(p.markPrice);
          const upnl = toNumber(p.unrealizedPL);
          const margin = toNumber(p.marginSize);
          const posVal = qty * (mark || entry);
          const side: 'long' | 'short' = p.holdSide === 'short' ? 'short' : 'long';
          return {
            id: `${p.symbol}_${side}`,
            symbol: normalizeExchangeSymbol(p.symbol),
            exchangeSymbol: p.symbol,
            marketType: 'futures',
            side,
            quantity: qty,
            entryPrice: entry,
            markPrice: mark,
            liquidationPrice: toNumber(p.liquidationPrice) || undefined,
            leverage: toNumber(p.leverage, 1),
            marginMode: p.marginMode === 'isolated' ? 'isolated' : 'cross',
            unrealizedPnl: upnl,
            unrealizedPnlPercent: margin > 0 ? (upnl / margin) * 100 : 0,
            positionValue: posVal || undefined,
            initialMargin: margin || undefined,
            updatedAt: toNumber(p.uTime, fetchedAt),
          };
        });

      const openOrders: ExchangeOrder[] = (pendingRes?.entrustedList ?? []).map((o) => ({
        id: o.orderId,
        clientOrderId: o.clientOid,
        symbol: normalizeExchangeSymbol(o.symbol),
        exchangeSymbol: o.symbol,
        marketType: 'futures',
        side: o.side.toLowerCase() === 'buy' ? 'buy' : 'sell',
        type: o.orderType.toLowerCase() === 'market' ? 'market' : 'limit',
        quantity: toNumber(o.size),
        filledQuantity: toNumber(o.baseVolume),
        price: toNumber(o.price) || undefined,
        reduceOnly: o.reduceOnly === 'YES' || o.reduceOnly === 'true',
        status: o.status === 'partial-fill' ? 'partially_filled' : 'open',
        createdAt: toNumber(o.cTime, fetchedAt),
        updatedAt: toNumber(o.uTime, fetchedAt),
      }));

      const recentTrades: ExchangeTrade[] = (fillRes?.fillList ?? [])
        .map((f) => ({
          id: f.tradeId,
          orderId: f.orderId,
          symbol: normalizeExchangeSymbol(f.symbol),
          side: f.side.toLowerCase() === 'buy' ? ('buy' as const) : ('sell' as const),
          quantity: toNumber(f.baseVolume),
          price: toNumber(f.price),
          fee: Math.abs(toNumber(f.feeDetail?.[0]?.totalFee)),
          feeAsset: f.feeDetail?.[0]?.feeCoin,
          realizedPnl: toNumber(f.profit),
          timestamp: toNumber(f.cTime, fetchedAt),
        }))
        .sort((a, b) => b.timestamp - a.timestamp);

      const closedPositions: ExchangeClosedPosition[] = (histPosRes?.list ?? [])
        .map((r, idx) => {
          const side: 'long' | 'short' = r.holdSide === 'short' ? 'short' : 'long';
          const qty = toNumber(r.closeTotalPos);
          const entryPrice = toNumber(r.openAvgPrice);
          const closePrice = toNumber(r.closeAvgPrice);
          const realizedPnl = toNumber(r.netProfit ?? r.pnl);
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
          const closedAt = toNumber(r.utime ?? r.ctime, fetchedAt);
          return {
            id: r.positionId || `${r.symbol}_${side}_${closedAt}_${idx}`,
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
            marginMode: r.marginMode === 'isolated' ? ('isolated' as const) : ('cross' as const),
            fee: fee > 0 ? fee : undefined,
            openedAt: r.ctime ? toNumber(r.ctime) : undefined,
            closedAt,
          };
        })
        .sort((a, b) => b.closedAt - a.closedAt);

      return {
        accountId: this.profile.id,
        exchange: 'bitget',
        marketType: 'futures',
        testnet: this.profile.testnet,
        quoteAsset: 'USDT',
        totalEquity: usdt?.total ?? 0,
        availableBalance: usdt?.free ?? 0,
        unrealizedPnl: usdt?.unrealizedPnl ?? 0,
        balances,
        positions,
        closedPositions,
        openOrders,
        recentTrades,
        fetchedAt,
      };
    }

    // Spot
    const [assets, orders, fills] = await Promise.all([
      this.signedRequest<
        Array<{ coin: string; available: string; frozen: string; locked?: string }>
      >('GET', '/api/v2/spot/account/assets'),
      this.signedRequest<
        Array<{
          orderId: string;
          clientOid?: string;
          symbol: string;
          side: string;
          orderType: string;
          size: string;
          baseVolume?: string;
          price?: string;
          status: string;
          cTime: string;
          uTime: string;
        }>
      >('GET', '/api/v2/spot/trade/unfilled-orders'),
      this.signedRequest<
        Array<{
          tradeId: string;
          orderId: string;
          symbol: string;
          side: string;
          size: string;
          priceAvg: string;
          feeDetail?: { totalFee?: string; feeCoin?: string };
          cTime: string;
        }>
      >('GET', '/api/v2/spot/trade/fills', { limit: 30 }).catch(() => []),
    ]);

    const balances: ExchangeAssetBalance[] = (assets ?? [])
      .map((a) => {
        const free = toNumber(a.available);
        const locked = toNumber(a.frozen) + toNumber(a.locked);
        return { asset: a.coin, free, locked, total: free + locked };
      })
      .filter((b) => b.total > 0);
    const usdt = balances.find((b) => b.asset === 'USDT');

    const openOrders: ExchangeOrder[] = (orders ?? []).map((o) => ({
      id: o.orderId,
      clientOrderId: o.clientOid,
      symbol: normalizeExchangeSymbol(o.symbol),
      exchangeSymbol: o.symbol,
      marketType: 'spot',
      side: o.side.toLowerCase() === 'buy' ? 'buy' : 'sell',
      type: o.orderType.toLowerCase() === 'market' ? 'market' : 'limit',
      quantity: toNumber(o.size),
      filledQuantity: toNumber(o.baseVolume),
      price: toNumber(o.price) || undefined,
      status: o.status === 'partially_filled' ? 'partially_filled' : 'open',
      createdAt: toNumber(o.cTime, fetchedAt),
      updatedAt: toNumber(o.uTime, fetchedAt),
    }));

    const recentTrades: ExchangeTrade[] = (fills ?? [])
      .map((f) => ({
        id: f.tradeId,
        orderId: f.orderId,
        symbol: normalizeExchangeSymbol(f.symbol),
        side: f.side.toLowerCase() === 'buy' ? ('buy' as const) : ('sell' as const),
        quantity: toNumber(f.size),
        price: toNumber(f.priceAvg),
        fee: Math.abs(toNumber(f.feeDetail?.totalFee)),
        feeAsset: f.feeDetail?.feeCoin,
        timestamp: toNumber(f.cTime, fetchedAt),
      }))
      .sort((a, b) => b.timestamp - a.timestamp);

    return {
      accountId: this.profile.id,
      exchange: 'bitget',
      marketType: 'spot',
      testnet: this.profile.testnet,
      quoteAsset: 'USDT',
      totalEquity: usdt?.total ?? 0,
      availableBalance: usdt?.free ?? 0,
      unrealizedPnl: 0,
      balances,
      positions: [],
      closedPositions: [],
      openOrders,
      recentTrades,
      fetchedAt,
    };
  }

  public async placeOrder(req: ExchangePlaceOrderRequest): Promise<ExchangeOrder> {
    const symbol = this.toPair(req.symbol);
    const ts = this.now();

    if (req.marketType === 'futures') {
      const body: Record<string, unknown> = {
        symbol,
        productType: FUTURES_PRODUCT_TYPE,
        marginMode: req.marginMode === 'isolated' ? 'isolated' : 'crossed',
        marginCoin: 'USDT',
        size: formatNumberParam(req.quantity),
        side: req.side,
        orderType: req.type === 'limit' ? 'limit' : 'market',
      };
      if (req.type === 'limit' && req.price) {
        body.price = formatNumberParam(req.price);
        body.force = 'gtc';
      }
      if (req.reduceOnly) {
        body.reduceOnly = 'YES';
      }
      if (req.takeProfit && req.takeProfit > 0) {
        body.presetStopSurplusPrice = formatNumberParam(req.takeProfit);
      }
      if (req.stopLoss && req.stopLoss > 0) {
        body.presetStopLossPrice = formatNumberParam(req.stopLoss);
      }
      const res = await this.signedRequest<{ orderId: string; clientOid?: string }>(
        'POST',
        '/api/v2/mix/order/place-order',
        undefined,
        body,
      );
      return {
        id: res.orderId,
        clientOrderId: res.clientOid,
        symbol: normalizeExchangeSymbol(symbol),
        exchangeSymbol: symbol,
        marketType: 'futures',
        side: req.side,
        type: req.type,
        quantity: req.quantity,
        filledQuantity: 0,
        price: req.price,
        reduceOnly: req.reduceOnly,
        status: req.type === 'market' ? 'filled' : 'open',
        createdAt: ts,
        updatedAt: ts,
      };
    }

    // Spot
    const body: Record<string, unknown> = {
      symbol,
      side: req.side,
      orderType: req.type === 'limit' ? 'limit' : 'market',
      force: 'gtc',
      size: formatNumberParam(req.quantity),
    };
    if (req.type === 'limit' && req.price) {
      body.price = formatNumberParam(req.price);
    }
    const res = await this.signedRequest<{ orderId: string; clientOid?: string }>(
      'POST',
      '/api/v2/spot/trade/place-order',
      undefined,
      body,
    );
    return {
      id: res.orderId,
      clientOrderId: res.clientOid,
      symbol: normalizeExchangeSymbol(symbol),
      exchangeSymbol: symbol,
      marketType: 'spot',
      side: req.side,
      type: req.type,
      quantity: req.quantity,
      filledQuantity: 0,
      price: req.price,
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
    const symbol = this.toPair(params.symbol);
    if (params.marketType === 'futures') {
      await this.signedRequest('POST', '/api/v2/mix/order/cancel-order', undefined, {
        symbol,
        productType: FUTURES_PRODUCT_TYPE,
        orderId: params.orderId,
      });
      return;
    }
    await this.signedRequest('POST', '/api/v2/spot/trade/cancel-order', undefined, {
      symbol,
      orderId: params.orderId,
    });
  }

  public async cancelAllOrders(params: {
    symbol?: string;
    marketType: TradingMarketType;
  }): Promise<void> {
    const snap = await this.fetchSnapshot(params.marketType);
    const targets = params.symbol
      ? snap.openOrders.filter(
          (o) => normalizeExchangeSymbol(o.symbol) === normalizeExchangeSymbol(params.symbol!),
        )
      : snap.openOrders;
    await Promise.all(
      targets.map((o) =>
        this.cancelOrder({
          symbol: o.exchangeSymbol || o.symbol,
          orderId: o.id,
          marketType: params.marketType,
        }),
      ),
    );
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
      marginMode: params.position.marginMode,
    });
  }

  public async setPositionTpSl(params: {
    position: ExchangePosition;
    takeProfit?: number;
    stopLoss?: number;
  }): Promise<void> {
    const symbol = this.toPair(params.position.exchangeSymbol || params.position.symbol);
    const holdSide = params.position.side;
    if (params.takeProfit && params.takeProfit > 0) {
      await this.signedRequest('POST', '/api/v2/mix/order/place-tpsl-order', undefined, {
        symbol,
        productType: FUTURES_PRODUCT_TYPE,
        marginCoin: 'USDT',
        planType: 'pos_profit',
        holdSide,
        triggerPrice: formatNumberParam(params.takeProfit),
      });
    }
    if (params.stopLoss && params.stopLoss > 0) {
      await this.signedRequest('POST', '/api/v2/mix/order/place-tpsl-order', undefined, {
        symbol,
        productType: FUTURES_PRODUCT_TYPE,
        marginCoin: 'USDT',
        planType: 'pos_loss',
        holdSide,
        triggerPrice: formatNumberParam(params.stopLoss),
      });
    }
  }

  public async setLeverage(params: {
    symbol: string;
    leverage: number;
    marginMode?: MarginMode;
  }): Promise<void> {
    await this.signedRequest('POST', '/api/v2/mix/account/set-leverage', undefined, {
      symbol: this.toPair(params.symbol),
      productType: FUTURES_PRODUCT_TYPE,
      marginCoin: 'USDT',
      leverage: String(Math.max(1, Math.round(params.leverage))),
    });
  }
}
