import type {
  Bar,
  OrderSide,
  OrderType,
  PaperAccount,
  PaperOrder,
  PaperPosition,
  PaperTrade,
} from '@tradiya/shared';

export interface PlaceOrderParams {
  symbol: string;
  side: OrderSide;
  type: OrderType;
  quantity: number;
  price?: number;
  stopPrice?: number;
  takeProfit?: number;
  stopLoss?: number;
}

export class PaperTradingEngine {
  private account: PaperAccount;
  private readonly feeRate: number;
  private seq = 1;

  constructor(initialBalance = 100_000, feeRate = 0.0005) {
    this.feeRate = feeRate;
    this.account = this.createEmptyAccount(initialBalance);
  }

  private createEmptyAccount(initialBalance: number): PaperAccount {
    return {
      initialBalance,
      balance: initialBalance,
      equity: initialBalance,
      realizedPnl: 0,
      unrealizedPnl: 0,
      positions: {},
      orders: [],
      trades: [],
    };
  }

  private nextId(prefix: string): string {
    return `${prefix}_${Date.now()}_${this.seq++}`;
  }

  public getAccount(): PaperAccount {
    const positions: Record<string, PaperPosition> = {};
    for (const [sym, pos] of Object.entries(this.account.positions)) {
      positions[sym] = { ...pos };
    }
    return {
      ...this.account,
      positions,
      orders: this.account.orders.map((o) => ({ ...o })),
      trades: this.account.trades.map((t) => ({ ...t })),
    };
  }

  public loadAccount(account: PaperAccount): void {
    const positions: Record<string, PaperPosition> = {};
    for (const [sym, pos] of Object.entries(account.positions)) {
      positions[sym] = { ...pos };
    }
    this.account = {
      initialBalance: account.initialBalance,
      balance: account.balance,
      equity: account.equity,
      realizedPnl: account.realizedPnl,
      unrealizedPnl: account.unrealizedPnl,
      positions,
      orders: account.orders.map((o) => ({ ...o })),
      trades: account.trades.map((t) => ({ ...t })),
    };
    this.recomputeTotals();
  }

  public reset(initialBalance = 100_000): void {
    this.account = this.createEmptyAccount(initialBalance);
  }

  private updatePositionPnl(pos: PaperPosition): void {
    const diff =
      pos.side === 'long'
        ? pos.markPrice - pos.entryPrice
        : pos.entryPrice - pos.markPrice;
    pos.unrealizedPnl = diff * pos.quantity;
    pos.unrealizedPnlPercent =
      pos.entryPrice !== 0 ? (diff / pos.entryPrice) * 100 : 0;
  }

  private recomputeTotals(): void {
    let totalUnrealized = 0;
    for (const pos of Object.values(this.account.positions)) {
      this.updatePositionPnl(pos);
      totalUnrealized += pos.unrealizedPnl;
    }
    this.account.unrealizedPnl = totalUnrealized;
    this.account.equity = this.account.balance + totalUnrealized;
  }

  private executeFill(
    order: PaperOrder,
    fillPrice: number,
    timestamp: number,
  ): PaperTrade {
    const { symbol, side, quantity, takeProfit, stopLoss } = order;
    const fee = quantity * fillPrice * this.feeRate;
    let realizedPnl = 0;

    const existing = this.account.positions[symbol];
    if (!existing) {
      this.account.positions[symbol] = {
        symbol,
        side: side === 'buy' ? 'long' : 'short',
        quantity,
        entryPrice: fillPrice,
        markPrice: fillPrice,
        unrealizedPnl: 0,
        unrealizedPnlPercent: 0,
        takeProfit,
        stopLoss,
        updatedAt: timestamp,
      };
    } else {
      const sameDirection =
        (existing.side === 'long' && side === 'buy') ||
        (existing.side === 'short' && side === 'sell');

      if (sameDirection) {
        const totalQty = existing.quantity + quantity;
        existing.entryPrice =
          (existing.entryPrice * existing.quantity + fillPrice * quantity) /
          totalQty;
        existing.quantity = totalQty;
        existing.markPrice = fillPrice;
        if (takeProfit !== undefined) existing.takeProfit = takeProfit;
        if (stopLoss !== undefined) existing.stopLoss = stopLoss;
        existing.updatedAt = timestamp;
      } else {
        const closeQty = Math.min(existing.quantity, quantity);
        const pnlPerUnit =
          existing.side === 'long'
            ? fillPrice - existing.entryPrice
            : existing.entryPrice - fillPrice;
        realizedPnl = pnlPerUnit * closeQty;

        if (quantity < existing.quantity) {
          existing.quantity -= quantity;
          existing.markPrice = fillPrice;
          existing.updatedAt = timestamp;
        } else if (quantity === existing.quantity) {
          delete this.account.positions[symbol];
        } else {
          const flippedQty = quantity - existing.quantity;
          this.account.positions[symbol] = {
            symbol,
            side: side === 'buy' ? 'long' : 'short',
            quantity: flippedQty,
            entryPrice: fillPrice,
            markPrice: fillPrice,
            unrealizedPnl: 0,
            unrealizedPnlPercent: 0,
            takeProfit,
            stopLoss,
            updatedAt: timestamp,
          };
        }
      }
    }

    order.status = 'filled';
    order.filledPrice = fillPrice;
    order.updatedAt = timestamp;

    this.account.realizedPnl += realizedPnl;
    this.account.balance += realizedPnl - fee;

    const trade: PaperTrade = {
      id: this.nextId('trade'),
      orderId: order.id,
      symbol,
      side,
      quantity,
      price: fillPrice,
      realizedPnl,
      fee,
      timestamp,
    };
    this.account.trades.push(trade);
    this.recomputeTotals();
    return trade;
  }

  public placeOrder(
    params: PlaceOrderParams,
    currentPrice: number,
  ): PaperOrder {
    if (!Number.isFinite(params.quantity) || params.quantity <= 0) {
      throw new Error('Order quantity must be greater than 0');
    }
    if (!Number.isFinite(currentPrice) || currentPrice <= 0) {
      throw new Error('Current price must be a positive finite number');
    }

    const now = Date.now();
    const order: PaperOrder = {
      id: this.nextId('ord'),
      symbol: params.symbol,
      side: params.side,
      type: params.type,
      quantity: params.quantity,
      price: params.price,
      stopPrice: params.stopPrice,
      takeProfit: params.takeProfit,
      stopLoss: params.stopLoss,
      status: 'open',
      createdAt: now,
      updatedAt: now,
    };

    if (params.type === 'market') {
      this.account.orders.push(order);
      this.executeFill(order, currentPrice, now);
      return { ...order };
    }

    if (params.type === 'limit') {
      if (
        order.price === undefined ||
        !Number.isFinite(order.price) ||
        order.price <= 0
      ) {
        throw new Error('Limit order requires a valid positive price');
      }
      this.account.orders.push(order);
      return { ...order };
    }

    // stop order
    const triggerPrice = order.stopPrice ?? order.price;
    if (
      triggerPrice === undefined ||
      !Number.isFinite(triggerPrice) ||
      triggerPrice <= 0
    ) {
      throw new Error('Stop order requires a valid positive stopPrice');
    }
    order.stopPrice = triggerPrice;
    this.account.orders.push(order);
    return { ...order };
  }

  public modifyOrderPrice(
    orderId: string,
    newPrice: number,
  ): PaperOrder | undefined {
    if (!Number.isFinite(newPrice) || newPrice <= 0) {
      throw new Error('Modified order price must be a positive finite number');
    }
    const order = this.account.orders.find(
      (o) => o.id === orderId && o.status === 'open',
    );
    if (!order) return undefined;

    if (order.type === 'stop') {
      order.stopPrice = newPrice;
    } else {
      order.price = newPrice;
    }
    order.updatedAt = Date.now();
    return { ...order };
  }

  public modifyPositionTpSl(
    symbol: string,
    takeProfit?: number | null,
    stopLoss?: number | null,
  ): PaperPosition | undefined {
    const pos = this.account.positions[symbol];
    if (!pos) return undefined;

    if (takeProfit !== undefined) {
      pos.takeProfit = takeProfit === null ? undefined : takeProfit;
    }
    if (stopLoss !== undefined) {
      pos.stopLoss = stopLoss === null ? undefined : stopLoss;
    }
    pos.updatedAt = Date.now();
    return { ...pos };
  }

  public cancelOrder(orderId: string): PaperOrder | undefined {
    const order = this.account.orders.find(
      (o) => o.id === orderId && o.status === 'open',
    );
    if (!order) return undefined;
    order.status = 'cancelled';
    order.updatedAt = Date.now();
    return { ...order };
  }

  public closePosition(
    symbol: string,
    currentPrice: number,
  ): PaperOrder | undefined {
    const pos = this.account.positions[symbol];
    if (!pos) return undefined;
    if (!Number.isFinite(currentPrice) || currentPrice <= 0) {
      throw new Error('Close price must be a positive finite number');
    }
    const closeSide: OrderSide = pos.side === 'long' ? 'sell' : 'buy';
    return this.placeOrder(
      {
        symbol,
        side: closeSide,
        type: 'market',
        quantity: pos.quantity,
      },
      currentPrice,
    );
  }

  public onPriceTick(symbol: string, bar: Bar): PaperTrade[] {
    const now = Date.now();
    const trades: PaperTrade[] = [];

    // 1. Check pending limit & stop orders against bar [low, high]
    for (const order of this.account.orders) {
      if (order.status !== 'open' || order.symbol !== symbol) continue;

      if (order.type === 'limit' && order.price !== undefined) {
        if (order.side === 'buy' && bar.low <= order.price) {
          const fillPrice = Math.min(bar.open, order.price);
          trades.push(this.executeFill(order, fillPrice, now));
        } else if (order.side === 'sell' && bar.high >= order.price) {
          const fillPrice = Math.max(bar.open, order.price);
          trades.push(this.executeFill(order, fillPrice, now));
        }
      } else if (order.type === 'stop') {
        const trigger = order.stopPrice ?? order.price;
        if (trigger === undefined) continue;
        if (order.side === 'buy' && bar.high >= trigger) {
          const fillPrice = Math.max(bar.open, trigger);
          trades.push(this.executeFill(order, fillPrice, now));
        } else if (order.side === 'sell' && bar.low <= trigger) {
          const fillPrice = Math.min(bar.open, trigger);
          trades.push(this.executeFill(order, fillPrice, now));
        }
      }
    }

    // 2. Check position TP / SL triggers (SL checked before TP conservatively)
    const pos = this.account.positions[symbol];
    if (pos) {
      let triggerPrice: number | null = null;
      if (pos.side === 'long') {
        if (pos.stopLoss !== undefined && bar.low <= pos.stopLoss) {
          triggerPrice = Math.min(bar.open, pos.stopLoss);
        } else if (pos.takeProfit !== undefined && bar.high >= pos.takeProfit) {
          triggerPrice = Math.max(bar.open, pos.takeProfit);
        }
      } else {
        if (pos.stopLoss !== undefined && bar.high >= pos.stopLoss) {
          triggerPrice = Math.max(bar.open, pos.stopLoss);
        } else if (pos.takeProfit !== undefined && bar.low <= pos.takeProfit) {
          triggerPrice = Math.min(bar.open, pos.takeProfit);
        }
      }

      if (triggerPrice !== null) {
        const closeOrder: PaperOrder = {
          id: this.nextId('ord'),
          symbol,
          side: pos.side === 'long' ? 'sell' : 'buy',
          type: 'market',
          quantity: pos.quantity,
          status: 'open',
          createdAt: now,
          updatedAt: now,
        };
        this.account.orders.push(closeOrder);
        trades.push(this.executeFill(closeOrder, triggerPrice, now));
      }
    }

    // 3. Update mark price & unrealized PnL
    const remainingPos = this.account.positions[symbol];
    if (remainingPos) {
      remainingPos.markPrice = bar.close;
      remainingPos.updatedAt = now;
    }
    this.recomputeTotals();

    return trades;
  }
}
