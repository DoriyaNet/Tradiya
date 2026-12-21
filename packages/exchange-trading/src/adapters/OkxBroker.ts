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

const OKX_BASE_URL = 'https://www.okx.com';

interface OkxEnvelope<T> {
  code: string;
  msg?: string;
  data: T;
}

export class OkxBroker implements IExchangeBroker {
  public readonly exchange = 'okx' as const;
  public readonly meta = getExchangeBrokerMeta('okx');
  public readonly profile: ExchangeAccountProfile;
  private readonly http: ExchangeHttpClient;
  private readonly now: () => number;

  constructor(profile: ExchangeAccountProfile, options?: BrokerClientOptions) {
    this.profile = profile;
    this.http = new ExchangeHttpClient('okx', options?.fetchFn, options?.timeoutMs);
    this.now = options?.now ?? (() => Date.now());
  }

  private toInstId(symbol: string, marketType: TradingMarketType): string {
    const trimmed = symbol.trim().toUpperCase();
    if (marketType === 'futures' && trimmed.endsWith('-SWAP')) return trimmed;
    const { base, quote } = splitSymbolParts(trimmed);
    return marketType === 'futures' ? `${base}-${quote}-SWAP` : `${base}-${quote}`;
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
    const timestamp = new Date(this.now()).toISOString();
    const prehash = `${timestamp}${method}${requestPath}${bodyStr}`;
    const sign = await hmacSha256Base64(this.profile.credentials.apiSecret, prehash);

    const headers: Record<string, string> = {
      'OK-ACCESS-KEY': this.profile.credentials.apiKey,
      'OK-ACCESS-SIGN': sign,
      'OK-ACCESS-TIMESTAMP': timestamp,
      'OK-ACCESS-PASSPHRASE': this.profile.credentials.passphrase ?? '',
      'Content-Type': 'application/json',
    };
    if (this.profile.testnet) {
      headers['x-simulated-trading'] = '1';
    }

    const res = await this.http.request<OkxEnvelope<T>>({
      method,
      url: `${OKX_BASE_URL}${requestPath}`,
      headers,
      body: method === 'POST' ? bodyStr : undefined,
    });

    const envelope = res.data;
    if (res.status >= 400 || (envelope && typeof envelope === 'object' && envelope.code !== '0')) {
      const msg =
        (envelope && typeof envelope === 'object' && envelope.msg) ||
        `HTTP ${res.status}`;
      const code = envelope && typeof envelope === 'object' ? envelope.code : undefined;
      throw new ExchangeApiError('okx', `OKX: ${msg}`, {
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
      const rows = await this.signedRequest<
        Array<{ totalEq?: string; details?: Array<{ ccy: string; eq: string }> }>
      >('GET', '/api/v5/account/balance');
      const eq = rows?.[0]?.totalEq ? toNumber(rows[0].totalEq) : undefined;
      return {
        ok: true,
        latencyMs: Math.max(1, this.now() - start),
        message: this.profile.testnet ? 'Demo Trading connected' : 'Live Trading connected',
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
    const instType = marketType === 'futures' ? 'SWAP' : 'SPOT';

    const [balRows, orderRows, posRows, fillRows, histPosRows] = await Promise.all([
      this.signedRequest<
        Array<{
          totalEq?: string;
          availEq?: string;
          upl?: string;
          details?: Array<{
            ccy: string;
            availBal: string;
            frozenBal: string;
            eq: string;
            eqUsd?: string;
            upl?: string;
          }>;
        }>
      >('GET', '/api/v5/account/balance'),
      this.signedRequest<
        Array<{
          ordId: string;
          clOrdId?: string;
          instId: string;
          side: string;
          ordType: string;
          sz: string;
          accFillSz?: string;
          px?: string;
          avgPx?: string;
          reduceOnly?: string;
          state: string;
          cTime: string;
          uTime: string;
        }>
      >('GET', '/api/v5/trade/orders-pending', { instType }),
      marketType === 'futures'
        ? this.signedRequest<
            Array<{
              posId: string;
              instId: string;
              posSide: string;
              pos: string;
              avgPx: string;
              markPx: string;
              liqPx?: string;
              lever?: string;
              mgnMode?: string;
              upl: string;
              uplRatio: string;
              uTime: string;
            }>
          >('GET', '/api/v5/account/positions', { instType: 'SWAP' })
        : Promise.resolve([]),
      this.signedRequest<
        Array<{
          tradeId: string;
          ordId: string;
          instId: string;
          side: string;
          fillSz: string;
          fillPx: string;
          fee: string;
          feeCcy?: string;
          pnl?: string;
          fillTime: string;
        }>
      >('GET', '/api/v5/trade/fills', { instType, limit: 30 }).catch(() => []),
      marketType === 'futures'
        ? this.signedRequest<
            Array<{
              posId?: string;
              instId: string;
              direction?: string;
              mgnMode?: string;
              lever?: string;
              openAvgPx?: string;
              closeAvgPx?: string;
              closeTotalPos?: string;
              realizedPnl?: string;
              pnlRatio?: string;
              fee?: string;
              cTime?: string;
              uTime?: string;
            }>
          >('GET', '/api/v5/account/positions-history', {
            instType: 'SWAP',
            limit: 50,
          }).catch(() => [])
        : Promise.resolve([]),
    ]);

    const firstBal = balRows?.[0];
    const balances: ExchangeAssetBalance[] = (firstBal?.details ?? [])
      .map((d) => ({
        asset: d.ccy,
        free: toNumber(d.availBal),
        locked: toNumber(d.frozenBal),
        total: toNumber(d.eq),
        usdValue: toNumber(d.eqUsd) || undefined,
        unrealizedPnl: toNumber(d.upl) || undefined,
      }))
      .filter((b) => b.total > 0 || (b.unrealizedPnl ?? 0) !== 0);

    const usdtBal = balances.find((b) => b.asset === 'USDT');

    const positions: ExchangePosition[] = (posRows ?? [])
      .filter((p) => toNumber(p.pos) !== 0)
      .map((p) => {
        const rawPos = toNumber(p.pos);
        const qty = Math.abs(rawPos);
        const entry = toNumber(p.avgPx);
        const mark = toNumber(p.markPx);
        const lev = toNumber(p.lever, 1);
        const posVal = qty * (mark || entry);
        const side: 'long' | 'short' =
          p.posSide === 'short' || (p.posSide === 'net' && rawPos < 0)
            ? 'short'
            : 'long';
        return {
          id: p.posId || `${p.instId}_${side}`,
          symbol: normalizeExchangeSymbol(p.instId),
          exchangeSymbol: p.instId,
          marketType: 'futures',
          side,
          quantity: qty,
          entryPrice: entry,
          markPrice: mark,
          liquidationPrice: toNumber(p.liqPx) || undefined,
          leverage: lev,
          marginMode: p.mgnMode === 'isolated' ? 'isolated' : 'cross',
          unrealizedPnl: toNumber(p.upl),
          unrealizedPnlPercent: toNumber(p.uplRatio) * 100,
          positionValue: posVal || undefined,
          initialMargin: lev > 0 ? posVal / lev : undefined,
          updatedAt: toNumber(p.uTime, fetchedAt),
        };
      });

    const openOrders: ExchangeOrder[] = (orderRows ?? []).map((o) => ({
      id: o.ordId,
      clientOrderId: o.clOrdId,
      symbol: normalizeExchangeSymbol(o.instId),
      exchangeSymbol: o.instId,
      marketType,
      side: o.side === 'buy' ? 'buy' : 'sell',
      type:
        o.ordType === 'market'
          ? 'market'
          : o.ordType === 'trigger' || o.ordType === 'conditional'
            ? 'stop'
            : 'limit',
      quantity: toNumber(o.sz),
      filledQuantity: toNumber(o.accFillSz),
      price: toNumber(o.px) || undefined,
      avgFillPrice: toNumber(o.avgPx) || undefined,
      reduceOnly: o.reduceOnly === 'true',
      status:
        o.state === 'partially_filled'
          ? 'partially_filled'
          : o.state === 'filled'
            ? 'filled'
            : o.state === 'canceled'
              ? 'cancelled'
              : 'open',
      createdAt: toNumber(o.cTime, fetchedAt),
      updatedAt: toNumber(o.uTime, fetchedAt),
    }));

    const recentTrades: ExchangeTrade[] = (fillRows ?? [])
      .map((f) => ({
        id: f.tradeId,
        orderId: f.ordId,
        symbol: normalizeExchangeSymbol(f.instId),
        side: f.side === 'buy' ? ('buy' as const) : ('sell' as const),
        quantity: toNumber(f.fillSz),
        price: toNumber(f.fillPx),
        fee: Math.abs(toNumber(f.fee)),
        feeAsset: f.feeCcy,
        realizedPnl: toNumber(f.pnl),
        timestamp: toNumber(f.fillTime, fetchedAt),
      }))
      .sort((a, b) => b.timestamp - a.timestamp);

    const closedPositions: ExchangeClosedPosition[] = (histPosRows ?? [])
      .map((r, idx) => {
        const side: 'long' | 'short' = r.direction === 'short' ? 'short' : 'long';
        const qty = toNumber(r.closeTotalPos);
        const entryPrice = toNumber(r.openAvgPx);
        const closePrice = toNumber(r.closeAvgPx);
        const realizedPnl = toNumber(r.realizedPnl);
        const leverage = Math.max(1, toNumber(r.lever, 1));
        const margin = (qty * entryPrice) / leverage;
        const roiPercent =
          r.pnlRatio !== undefined && r.pnlRatio !== ''
            ? toNumber(r.pnlRatio) * 100
            : margin > 0
              ? (realizedPnl / margin) * 100
              : entryPrice > 0
                ? ((side === 'long' ? closePrice - entryPrice : entryPrice - closePrice) /
                    entryPrice) *
                  leverage *
                  100
                : 0;
        const fee = Math.abs(toNumber(r.fee));
        const closedAt = toNumber(r.uTime ?? r.cTime, fetchedAt);
        return {
          id: r.posId || `${r.instId}_${side}_${closedAt}_${idx}`,
          symbol: normalizeExchangeSymbol(r.instId),
          exchangeSymbol: r.instId,
          marketType: 'futures' as const,
          side,
          quantity: qty,
          entryPrice,
          closePrice,
          realizedPnl,
          roiPercent,
          leverage,
          marginMode: r.mgnMode === 'isolated' ? ('isolated' as const) : ('cross' as const),
          fee: fee > 0 ? fee : undefined,
          openedAt: r.cTime ? toNumber(r.cTime) : undefined,
          closedAt,
        };
      })
      .sort((a, b) => b.closedAt - a.closedAt);

    return {
      accountId: this.profile.id,
      exchange: 'okx',
      marketType,
      testnet: this.profile.testnet,
      quoteAsset: 'USDT',
      totalEquity: toNumber(firstBal?.totalEq, usdtBal?.total ?? 0),
      availableBalance: toNumber(firstBal?.availEq, usdtBal?.free ?? 0),
      unrealizedPnl: toNumber(firstBal?.upl, 0),
      balances,
      positions,
      closedPositions,
      openOrders,
      recentTrades,
      fetchedAt,
    };
  }

  public async placeOrder(req: ExchangePlaceOrderRequest): Promise<ExchangeOrder> {
    const instId = this.toInstId(req.symbol, req.marketType);
    const tdMode =
      req.marketType === 'spot' ? 'cash' : (req.marginMode ?? 'cross');

    if (req.type === 'stop') {
      const res = await this.signedRequest<
        Array<{ algoId: string; sCode?: string; sMsg?: string }>
      >('POST', '/api/v5/trade/order-algo', undefined, {
        instId,
        tdMode,
        side: req.side,
        ordType: 'trigger',
        sz: formatNumberParam(req.quantity),
        triggerPx: formatNumberParam(req.stopPrice ?? req.price ?? 0),
        orderPx: req.price ? formatNumberParam(req.price) : '-1',
        reduceOnly: req.reduceOnly ? true : undefined,
      });
      const first = res?.[0];
      if (first?.sCode && first.sCode !== '0') {
        throw new ExchangeApiError('okx', `OKX: ${first.sMsg || 'Algo order rejected'}`, {
          code: first.sCode,
        });
      }
      const ts = this.now();
      return {
        id: first?.algoId ?? String(ts),
        symbol: normalizeExchangeSymbol(instId),
        exchangeSymbol: instId,
        marketType: req.marketType,
        side: req.side,
        type: 'stop',
        quantity: req.quantity,
        filledQuantity: 0,
        price: req.price,
        stopPrice: req.stopPrice ?? req.price,
        reduceOnly: req.reduceOnly,
        status: 'open',
        createdAt: ts,
        updatedAt: ts,
      };
    }

    const body: Record<string, unknown> = {
      instId,
      tdMode,
      side: req.side,
      ordType: req.type,
      sz: formatNumberParam(req.quantity),
    };
    if (req.type === 'limit' && req.price) {
      body.px = formatNumberParam(req.price);
    }
    if (req.marketType === 'futures' && req.reduceOnly) {
      body.reduceOnly = true;
    }
    if (req.takeProfit || req.stopLoss) {
      body.attachAlgoOrds = [
        {
          ...(req.takeProfit
            ? {
                tpTriggerPx: formatNumberParam(req.takeProfit),
                tpOrdPx: '-1',
              }
            : {}),
          ...(req.stopLoss
            ? {
                slTriggerPx: formatNumberParam(req.stopLoss),
                slOrdPx: '-1',
              }
            : {}),
        },
      ];
    }

    const res = await this.signedRequest<
      Array<{ ordId: string; clOrdId?: string; sCode?: string; sMsg?: string }>
    >('POST', '/api/v5/trade/order', undefined, body);

    const first = res?.[0];
    if (first?.sCode && first.sCode !== '0') {
      throw new ExchangeApiError('okx', `OKX: ${first.sMsg || 'Order rejected'}`, {
        code: first.sCode,
      });
    }

    const ts = this.now();
    return {
      id: first?.ordId ?? String(ts),
      clientOrderId: first?.clOrdId,
      symbol: normalizeExchangeSymbol(instId),
      exchangeSymbol: instId,
      marketType: req.marketType,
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

  public async cancelOrder(params: {
    symbol: string;
    orderId: string;
    marketType: TradingMarketType;
  }): Promise<void> {
    const instId = this.toInstId(params.symbol, params.marketType);
    await this.signedRequest('POST', '/api/v5/trade/cancel-order', undefined, {
      instId,
      ordId: params.orderId,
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
    if (targets.length === 0) return;

    const batch = targets.slice(0, 20).map((o) => ({
      instId: o.exchangeSymbol,
      ordId: o.id,
    }));
    await this.signedRequest('POST', '/api/v5/trade/cancel-batch-orders', undefined, {
      // OKX expects an array body; fallback to individual cancels for maximum compatibility
    }).catch(async () => {
      await Promise.all(
        batch.map((item) =>
          this.cancelOrder({
            symbol: item.instId,
            orderId: item.ordId,
            marketType: params.marketType,
          }),
        ),
      );
    });
  }

  public async closePosition(params: {
    position: ExchangePosition;
    quantity?: number;
    price?: number;
    type?: 'market' | 'limit';
  }): Promise<ExchangeOrder> {
    if (params.type === 'limit' && params.price) {
      return this.placeOrder({
        symbol: params.position.exchangeSymbol || params.position.symbol,
        marketType: 'futures',
        side: params.position.side === 'long' ? 'sell' : 'buy',
        type: 'limit',
        quantity: params.quantity ?? params.position.quantity,
        price: params.price,
        reduceOnly: true,
        marginMode: params.position.marginMode,
      });
    }
    if (params.quantity && params.quantity < params.position.quantity) {
      return this.placeOrder({
        symbol: params.position.exchangeSymbol || params.position.symbol,
        marketType: 'futures',
        side: params.position.side === 'long' ? 'sell' : 'buy',
        type: 'market',
        quantity: params.quantity,
        reduceOnly: true,
        marginMode: params.position.marginMode,
      });
    }

    const instId = this.toInstId(params.position.exchangeSymbol || params.position.symbol, 'futures');
    await this.signedRequest('POST', '/api/v5/trade/close-position', undefined, {
      instId,
      mgnMode: params.position.marginMode ?? 'cross',
    });

    const ts = this.now();
    return {
      id: `close_${ts}`,
      symbol: params.position.symbol,
      exchangeSymbol: instId,
      marketType: 'futures',
      side: params.position.side === 'long' ? 'sell' : 'buy',
      type: 'market',
      quantity: params.position.quantity,
      filledQuantity: params.position.quantity,
      reduceOnly: true,
      status: 'filled',
      createdAt: ts,
      updatedAt: ts,
    };
  }

  public async setPositionTpSl(params: {
    position: ExchangePosition;
    takeProfit?: number;
    stopLoss?: number;
  }): Promise<void> {
    const instId = this.toInstId(params.position.exchangeSymbol || params.position.symbol, 'futures');
    const body: Record<string, unknown> = {
      instId,
      tdMode: params.position.marginMode ?? 'cross',
      side: params.position.side === 'long' ? 'sell' : 'buy',
      ordType: 'conditional',
      closeFraction: '1',
      reduceOnly: true,
    };
    if (params.takeProfit && params.takeProfit > 0) {
      body.tpTriggerPx = formatNumberParam(params.takeProfit);
      body.tpOrdPx = '-1';
    }
    if (params.stopLoss && params.stopLoss > 0) {
      body.slTriggerPx = formatNumberParam(params.stopLoss);
      body.slOrdPx = '-1';
    }
    await this.signedRequest('POST', '/api/v5/trade/order-algo', undefined, body);
  }

  public async setLeverage(params: {
    symbol: string;
    leverage: number;
    marginMode?: MarginMode;
  }): Promise<void> {
    const instId = this.toInstId(params.symbol, 'futures');
    await this.signedRequest('POST', '/api/v5/account/set-leverage', undefined, {
      instId,
      lever: String(Math.max(1, Math.round(params.leverage))),
      mgnMode: params.marginMode ?? 'cross',
    });
  }
}
