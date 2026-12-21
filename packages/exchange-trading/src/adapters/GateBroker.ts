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
import { hmacSha512Hex, sha512Hex } from '../crypto';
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

const GATE_LIVE_URL = 'https://api.gateio.ws';
const GATE_FUTURES_TESTNET_URL = 'https://fx-api-testnet.gateio.ws';

interface GateErrorBody {
  label?: string;
  message?: string;
}

export class GateBroker implements IExchangeBroker {
  public readonly exchange = 'gate' as const;
  public readonly meta = getExchangeBrokerMeta('gate');
  public readonly profile: ExchangeAccountProfile;
  private readonly http: ExchangeHttpClient;
  private readonly now: () => number;

  constructor(profile: ExchangeAccountProfile, options?: BrokerClientOptions) {
    this.profile = profile;
    this.http = new ExchangeHttpClient('gate', options?.fetchFn, options?.timeoutMs);
    this.now = options?.now ?? (() => Date.now());
  }

  private baseUrl(marketType: TradingMarketType): string {
    if (marketType === 'futures' && this.profile.testnet) {
      return GATE_FUTURES_TESTNET_URL;
    }
    return GATE_LIVE_URL;
  }

  private toPair(symbol: string): string {
    const { base, quote } = splitSymbolParts(symbol);
    return `${base}_${quote}`;
  }

  private async signedRequest<T>(
    marketType: TradingMarketType,
    method: 'GET' | 'POST' | 'DELETE',
    path: string,
    query?: Record<string, string | number | boolean | undefined>,
    bodyObj?: Record<string, unknown>,
  ): Promise<T> {
    const qs = query ? buildQueryString(query) : '';
    const bodyStr = bodyObj ? JSON.stringify(bodyObj) : '';
    const tsSec = String(Math.floor(this.now() / 1000));
    const hashedPayload = await sha512Hex(bodyStr);
    const signStr = `${method}\n${path}\n${qs}\n${hashedPayload}\n${tsSec}`;
    const sign = await hmacSha512Hex(this.profile.credentials.apiSecret, signStr);

    const url = qs
      ? `${this.baseUrl(marketType)}${path}?${qs}`
      : `${this.baseUrl(marketType)}${path}`;

    const res = await this.http.request<T & GateErrorBody>({
      method,
      url,
      headers: {
        KEY: this.profile.credentials.apiKey,
        Timestamp: tsSec,
        SIGN: sign,
        Accept: 'application/json',
        'Content-Type': 'application/json',
      },
      body: method === 'POST' ? bodyStr : undefined,
    });

    if (res.status >= 400) {
      const msg =
        (res.data && typeof res.data === 'object' && (res.data.message || res.data.label)) ||
        `HTTP ${res.status}`;
      const code =
        res.data && typeof res.data === 'object' ? res.data.label : undefined;
      throw new ExchangeApiError('gate', `Gate.io: ${msg}`, {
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
      if (this.profile.marketType === 'futures') {
        const acct = await this.signedRequest<{
          total?: string;
          available?: string;
          unrealised_pnl?: string;
        }>('futures', 'GET', '/api/v4/futures/usdt/accounts');
        return {
          ok: true,
          latencyMs: Math.max(1, this.now() - start),
          message: this.profile.testnet ? 'Futures Testnet connected' : 'Futures Live connected',
          canTrade: true,
          equityPreview: toNumber(acct.total) + toNumber(acct.unrealised_pnl),
        };
      }
      const rows = await this.signedRequest<
        Array<{ currency: string; available: string; locked: string }>
      >('spot', 'GET', '/api/v4/spot/accounts');
      const usdt = rows?.find((r) => r.currency === 'USDT');
      return {
        ok: true,
        latencyMs: Math.max(1, this.now() - start),
        message: 'Spot Live connected',
        canTrade: true,
        equityPreview: usdt
          ? toNumber(usdt.available) + toNumber(usdt.locked)
          : undefined,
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
      const [acct, posRows, orderRows, tradeRows, closeRows] = await Promise.all([
        this.signedRequest<{
          total?: string;
          available?: string;
          unrealised_pnl?: string;
          in_dual_mode?: boolean;
        }>('futures', 'GET', '/api/v4/futures/usdt/accounts'),
        this.signedRequest<
          Array<{
            contract: string;
            size: number;
            entry_price: string;
            mark_price: string;
            liq_price?: string;
            leverage?: string;
            margin?: string;
            unrealised_pnl: string;
            update_time?: number;
          }>
        >('futures', 'GET', '/api/v4/futures/usdt/positions'),
        this.signedRequest<
          Array<{
            id: number;
            text?: string;
            contract: string;
            size: number;
            left: number;
            price: string;
            fill_price?: string;
            is_reduce_only?: boolean;
            status: string;
            create_time?: number;
            finish_time?: number;
          }>
        >('futures', 'GET', '/api/v4/futures/usdt/orders', { status: 'open' }),
        this.signedRequest<
          Array<{
            id: number;
            order_id: string;
            contract: string;
            size: number;
            price: string;
            fee?: string;
            create_time?: number;
          }>
        >('futures', 'GET', '/api/v4/futures/usdt/my_trades', { limit: 30 }).catch(
          () => [],
        ),
        this.signedRequest<
          Array<{
            contract: string;
            side?: string;
            pnl?: string;
            pnl_fee?: string;
            long_price?: string;
            short_price?: string;
            max_size?: number;
            first_open_time?: number;
            time?: number;
          }>
        >('futures', 'GET', '/api/v4/futures/usdt/position_close', { limit: 50 }).catch(
          () => [],
        ),
      ]);

      const total = toNumber(acct.total);
      const free = toNumber(acct.available);
      const upnl = toNumber(acct.unrealised_pnl);
      const balances: ExchangeAssetBalance[] = [
        {
          asset: 'USDT',
          free,
          locked: Math.max(0, total - free),
          total,
          unrealizedPnl: upnl,
        },
      ];

      const positions: ExchangePosition[] = (posRows ?? [])
        .filter((p) => p.size !== 0)
        .map((p) => {
          const qty = Math.abs(p.size);
          const entry = toNumber(p.entry_price);
          const mark = toNumber(p.mark_price);
          const pnl = toNumber(p.unrealised_pnl);
          const margin = toNumber(p.margin);
          const posVal = qty * (mark || entry);
          const side: 'long' | 'short' = p.size > 0 ? 'long' : 'short';
          return {
            id: `${p.contract}_${side}`,
            symbol: normalizeExchangeSymbol(p.contract),
            exchangeSymbol: p.contract,
            marketType: 'futures',
            side,
            quantity: qty,
            entryPrice: entry,
            markPrice: mark,
            liquidationPrice: toNumber(p.liq_price) || undefined,
            leverage: toNumber(p.leverage, 1),
            marginMode: toNumber(p.leverage) === 0 ? 'cross' : 'isolated',
            unrealizedPnl: pnl,
            unrealizedPnlPercent: margin > 0 ? (pnl / margin) * 100 : 0,
            positionValue: posVal || undefined,
            initialMargin: margin || undefined,
            updatedAt: p.update_time ? p.update_time * 1000 : fetchedAt,
          };
        });

      const openOrders: ExchangeOrder[] = (orderRows ?? []).map((o) => ({
        id: String(o.id),
        clientOrderId: o.text,
        symbol: normalizeExchangeSymbol(o.contract),
        exchangeSymbol: o.contract,
        marketType: 'futures',
        side: o.size >= 0 ? 'buy' : 'sell',
        type: toNumber(o.price) === 0 ? 'market' : 'limit',
        quantity: Math.abs(o.size),
        filledQuantity: Math.max(0, Math.abs(o.size) - Math.abs(o.left)),
        price: toNumber(o.price) || undefined,
        avgFillPrice: toNumber(o.fill_price) || undefined,
        reduceOnly: o.is_reduce_only,
        status: o.status === 'finished' ? 'filled' : 'open',
        createdAt: o.create_time ? o.create_time * 1000 : fetchedAt,
        updatedAt: o.finish_time
          ? o.finish_time * 1000
          : o.create_time
            ? o.create_time * 1000
            : fetchedAt,
      }));

      const recentTrades: ExchangeTrade[] = (tradeRows ?? [])
        .map((tr) => ({
          id: String(tr.id),
          orderId: String(tr.order_id),
          symbol: normalizeExchangeSymbol(tr.contract),
          side: tr.size >= 0 ? ('buy' as const) : ('sell' as const),
          quantity: Math.abs(tr.size),
          price: toNumber(tr.price),
          fee: Math.abs(toNumber(tr.fee)),
          feeAsset: 'USDT',
          timestamp: tr.create_time ? tr.create_time * 1000 : fetchedAt,
        }))
        .sort((a, b) => b.timestamp - a.timestamp);

      const closedPositions: ExchangeClosedPosition[] = (closeRows ?? [])
        .map((r, idx) => {
          const side: 'long' | 'short' = r.side === 'short' ? 'short' : 'long';
          const longPx = toNumber(r.long_price);
          const shortPx = toNumber(r.short_price);
          const entryPrice = side === 'long' ? longPx : shortPx;
          const closePrice = side === 'long' ? shortPx : longPx;
          const qty = Math.abs(toNumber(r.max_size));
          const realizedPnl = toNumber(r.pnl);
          const fee = Math.abs(toNumber(r.pnl_fee));
          const roiPercent =
            entryPrice > 0
              ? ((side === 'long' ? closePrice - entryPrice : entryPrice - closePrice) /
                  entryPrice) *
                100
              : 0;
          const closedAt = r.time ? r.time * 1000 : fetchedAt;
          return {
            id: `${r.contract}_${side}_${closedAt}_${idx}`,
            symbol: normalizeExchangeSymbol(r.contract),
            exchangeSymbol: r.contract,
            marketType: 'futures' as const,
            side,
            quantity: qty,
            entryPrice,
            closePrice,
            realizedPnl,
            roiPercent,
            fee: fee > 0 ? fee : undefined,
            openedAt: r.first_open_time ? r.first_open_time * 1000 : undefined,
            closedAt,
          };
        })
        .sort((a, b) => b.closedAt - a.closedAt);

      return {
        accountId: this.profile.id,
        exchange: 'gate',
        marketType: 'futures',
        testnet: this.profile.testnet,
        quoteAsset: 'USDT',
        totalEquity: total + upnl,
        availableBalance: free,
        unrealizedPnl: upnl,
        balances,
        positions,
        closedPositions,
        openOrders,
        recentTrades,
        fetchedAt,
      };
    }

    // Spot
    const [balRows, openGroups] = await Promise.all([
      this.signedRequest<
        Array<{ currency: string; available: string; locked: string }>
      >('spot', 'GET', '/api/v4/spot/accounts'),
      this.signedRequest<
        Array<{
          currency_pair: string;
          orders: Array<{
            id: string;
            text?: string;
            currency_pair: string;
            side: string;
            type: string;
            amount: string;
            left?: string;
            price?: string;
            status: string;
            create_time_ms?: string;
            update_time_ms?: string;
          }>;
        }>
      >('spot', 'GET', '/api/v4/spot/open_orders'),
    ]);

    const balances: ExchangeAssetBalance[] = (balRows ?? [])
      .map((b) => {
        const free = toNumber(b.available);
        const locked = toNumber(b.locked);
        return { asset: b.currency, free, locked, total: free + locked };
      })
      .filter((b) => b.total > 0);
    const usdt = balances.find((b) => b.asset === 'USDT');

    const openOrders: ExchangeOrder[] = (openGroups ?? []).flatMap((g) =>
      (g.orders ?? []).map((o) => {
        const qty = toNumber(o.amount);
        const left = toNumber(o.left, qty);
        return {
          id: o.id,
          clientOrderId: o.text,
          symbol: normalizeExchangeSymbol(o.currency_pair),
          exchangeSymbol: o.currency_pair,
          marketType: 'spot' as const,
          side: o.side === 'buy' ? ('buy' as const) : ('sell' as const),
          type: o.type === 'market' ? ('market' as const) : ('limit' as const),
          quantity: qty,
          filledQuantity: Math.max(0, qty - left),
          price: toNumber(o.price) || undefined,
          status: 'open' as const,
          createdAt: toNumber(o.create_time_ms, fetchedAt),
          updatedAt: toNumber(o.update_time_ms, fetchedAt),
        };
      }),
    );

    return {
      accountId: this.profile.id,
      exchange: 'gate',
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
      recentTrades: [],
      fetchedAt,
    };
  }

  public async placeOrder(req: ExchangePlaceOrderRequest): Promise<ExchangeOrder> {
    const pair = this.toPair(req.symbol);
    const ts = this.now();

    if (req.marketType === 'futures') {
      const signedSize = req.side === 'buy' ? req.quantity : -req.quantity;
      const body: Record<string, unknown> = {
        contract: pair,
        size: Math.trunc(signedSize) || (req.side === 'buy' ? 1 : -1),
        price: req.type === 'market' ? '0' : formatNumberParam(req.price ?? 0),
        tif: req.type === 'market' ? 'ioc' : 'gtc',
      };
      if (req.reduceOnly) {
        body.reduce_only = true;
      }
      const res = await this.signedRequest<{
        id: number;
        text?: string;
        status: string;
        fill_price?: string;
      }>('futures', 'POST', '/api/v4/futures/usdt/orders', undefined, body);

      return {
        id: String(res.id),
        clientOrderId: res.text,
        symbol: normalizeExchangeSymbol(pair),
        exchangeSymbol: pair,
        marketType: 'futures',
        side: req.side,
        type: req.type,
        quantity: Math.abs(body.size as number),
        filledQuantity: res.status === 'finished' ? Math.abs(body.size as number) : 0,
        price: req.price,
        avgFillPrice: toNumber(res.fill_price) || undefined,
        reduceOnly: req.reduceOnly,
        status: res.status === 'finished' ? 'filled' : 'open',
        createdAt: ts,
        updatedAt: ts,
      };
    }

    // Spot
    const body: Record<string, unknown> = {
      currency_pair: pair,
      side: req.side,
      type: req.type === 'market' ? 'market' : 'limit',
      amount: formatNumberParam(req.quantity),
      time_in_force: req.type === 'market' ? 'ioc' : 'gtc',
    };
    if (req.type === 'limit' && req.price) {
      body.price = formatNumberParam(req.price);
    }

    const res = await this.signedRequest<{
      id: string;
      text?: string;
      status: string;
      avg_deal_price?: string;
    }>('spot', 'POST', '/api/v4/spot/orders', undefined, body);

    return {
      id: res.id,
      clientOrderId: res.text,
      symbol: normalizeExchangeSymbol(pair),
      exchangeSymbol: pair,
      marketType: 'spot',
      side: req.side,
      type: req.type,
      quantity: req.quantity,
      filledQuantity: res.status === 'closed' ? req.quantity : 0,
      price: req.price,
      avgFillPrice: toNumber(res.avg_deal_price) || undefined,
      status: res.status === 'closed' ? 'filled' : 'open',
      createdAt: ts,
      updatedAt: ts,
    };
  }

  public async cancelOrder(params: {
    symbol: string;
    orderId: string;
    marketType: TradingMarketType;
  }): Promise<void> {
    if (params.marketType === 'futures') {
      await this.signedRequest(
        'futures',
        'DELETE',
        `/api/v4/futures/usdt/orders/${encodeURIComponent(params.orderId)}`,
      );
      return;
    }
    await this.signedRequest(
      'spot',
      'DELETE',
      `/api/v4/spot/orders/${encodeURIComponent(params.orderId)}`,
      { currency_pair: this.toPair(params.symbol) },
    );
  }

  public async cancelAllOrders(params: {
    symbol?: string;
    marketType: TradingMarketType;
  }): Promise<void> {
    if (params.marketType === 'futures') {
      await this.signedRequest('futures', 'DELETE', '/api/v4/futures/usdt/orders', {
        ...(params.symbol ? { contract: this.toPair(params.symbol) } : {}),
      });
      return;
    }
    await this.signedRequest('spot', 'DELETE', '/api/v4/spot/orders', {
      ...(params.symbol ? { currency_pair: this.toPair(params.symbol) } : {}),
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
    const contract = this.toPair(params.position.exchangeSymbol || params.position.symbol);
    const isLong = params.position.side === 'long';
    if (params.takeProfit && params.takeProfit > 0) {
      await this.signedRequest('futures', 'POST', '/api/v4/futures/usdt/price_orders', undefined, {
        initial: { contract, size: 0, price: '0', close: true, tif: 'ioc', reduce_only: true },
        trigger: { strategy_type: 0, price_type: 1, price: formatNumberParam(params.takeProfit), rule: isLong ? 1 : 2 },
      });
    }
    if (params.stopLoss && params.stopLoss > 0) {
      await this.signedRequest('futures', 'POST', '/api/v4/futures/usdt/price_orders', undefined, {
        initial: { contract, size: 0, price: '0', close: true, tif: 'ioc', reduce_only: true },
        trigger: { strategy_type: 0, price_type: 1, price: formatNumberParam(params.stopLoss), rule: isLong ? 2 : 1 },
      });
    }
  }

  public async setLeverage(params: {
    symbol: string;
    leverage: number;
    marginMode?: MarginMode;
  }): Promise<void> {
    const contract = this.toPair(params.symbol);
    const lev =
      params.marginMode === 'cross'
        ? 0
        : Math.max(1, Math.round(params.leverage));
    await this.signedRequest(
      'futures',
      'POST',
      `/api/v4/futures/usdt/positions/${encodeURIComponent(contract)}/leverage`,
      { leverage: String(lev) },
    );
  }
}
