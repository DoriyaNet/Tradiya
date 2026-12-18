import { describe, expect, it } from 'vitest';
import type { Bar } from '@tradiya/shared';
import { PaperTradingEngine } from '../src/index';

function bar(
  time: number,
  open: number,
  high: number,
  low: number,
  close: number,
): Bar {
  return { time, open, high, low, close, volume: 100 };
}

describe('PaperTradingEngine', () => {
  it('opens, adds to, and closes a long position with accurate fees & realized PnL', () => {
    const engine = new PaperTradingEngine(100_000, 0.0005);

    // Market buy 1 BTC @ 50,000 -> fee = 25
    const ord1 = engine.placeOrder(
      { symbol: 'BTCUSDT', side: 'buy', type: 'market', quantity: 1 },
      50_000,
    );
    expect(ord1.status).toBe('filled');
    expect(ord1.filledPrice).toBe(50_000);

    let acc = engine.getAccount();
    expect(acc.balance).toBeCloseTo(99_975, 4);
    expect(acc.positions['BTCUSDT']).toMatchObject({
      side: 'long',
      quantity: 1,
      entryPrice: 50_000,
    });

    // Add 1 BTC @ 52,000 -> weighted avg entry = 51,000, fee = 26
    engine.placeOrder(
      { symbol: 'BTCUSDT', side: 'buy', type: 'market', quantity: 1 },
      52_000,
    );
    acc = engine.getAccount();
    expect(acc.positions['BTCUSDT'].quantity).toBe(2);
    expect(acc.positions['BTCUSDT'].entryPrice).toBeCloseTo(51_000, 4);

    // Close full position @ 53,000 -> PnL = (53000 - 51000) * 2 = +4000, fee = 53
    const closeOrd = engine.closePosition('BTCUSDT', 53_000);
    expect(closeOrd?.status).toBe('filled');

    acc = engine.getAccount();
    expect(acc.positions['BTCUSDT']).toBeUndefined();
    expect(acc.realizedPnl).toBeCloseTo(4_000, 4);
    expect(acc.balance).toBeCloseTo(100_000 + 4_000 - (25 + 26 + 53), 4);
    expect(acc.equity).toBeCloseTo(acc.balance, 4);
  });

  it('fills limit orders on tick and supports dragging order price via modifyOrderPrice', () => {
    const engine = new PaperTradingEngine(100_000, 0.0005);

    const limitOrd = engine.placeOrder(
      {
        symbol: 'ETHUSDT',
        side: 'buy',
        type: 'limit',
        quantity: 5,
        price: 2_800,
      },
      3_000,
    );
    expect(limitOrd.status).toBe('open');

    // Drag limit price up to 2,900
    const modified = engine.modifyOrderPrice(limitOrd.id, 2_900);
    expect(modified?.price).toBe(2_900);

    // Tick above 2,900 -> does not fill
    engine.onPriceTick('ETHUSDT', bar(1000, 3_000, 3_050, 2_950, 2_980));
    expect(engine.getAccount().positions['ETHUSDT']).toBeUndefined();

    // Tick dips to 2,880 -> fills at 2,900
    const trades = engine.onPriceTick(
      'ETHUSDT',
      bar(1060, 2_980, 2_990, 2_880, 2_920),
    );
    expect(trades).toHaveLength(1);
    expect(trades[0].price).toBe(2_900);

    const acc = engine.getAccount();
    expect(acc.positions['ETHUSDT']).toMatchObject({
      side: 'long',
      quantity: 5,
      entryPrice: 2_900,
      markPrice: 2_920,
    });
    expect(acc.unrealizedPnl).toBeCloseTo(100, 4);
  });

  it('triggers takeProfit and stopLoss on tick and supports modifyPositionTpSl', () => {
    const engine = new PaperTradingEngine(100_000, 0.0005);

    engine.placeOrder(
      {
        symbol: 'BTCUSDT',
        side: 'buy',
        type: 'market',
        quantity: 1,
        takeProfit: 55_000,
        stopLoss: 48_000,
      },
      50_000,
    );

    // Drag TP down to 53,000, SL up to 49,000
    const updatedPos = engine.modifyPositionTpSl('BTCUSDT', 53_000, 49_000);
    expect(updatedPos?.takeProfit).toBe(53_000);
    expect(updatedPos?.stopLoss).toBe(49_000);

    // Bar hits TP 53,000
    const trades = engine.onPriceTick(
      'BTCUSDT',
      bar(2000, 51_000, 53_200, 50_800, 52_800),
    );
    expect(trades).toHaveLength(1);
    expect(trades[0].price).toBe(53_000);
    expect(trades[0].realizedPnl).toBeCloseTo(3_000, 4);
    expect(engine.getAccount().positions['BTCUSDT']).toBeUndefined();

    // Test SL hit on a Short position
    engine.placeOrder(
      {
        symbol: 'BTCUSDT',
        side: 'sell',
        type: 'market',
        quantity: 2,
        takeProfit: 48_000,
        stopLoss: 54_000,
      },
      52_000,
    );
    const slTrades = engine.onPriceTick(
      'BTCUSDT',
      bar(2060, 52_500, 54_300, 52_400, 54_100),
    );
    expect(slTrades).toHaveLength(1);
    expect(slTrades[0].price).toBe(54_000);
    expect(slTrades[0].realizedPnl).toBeCloseTo(-4_000, 4);
    expect(engine.getAccount().positions['BTCUSDT']).toBeUndefined();
  });

  it('handles position flipping, stop orders, cancelOrder, loadAccount, and reset', () => {
    const engine = new PaperTradingEngine(100_000, 0.0005);

    // Long 1 @ 100
    engine.placeOrder(
      { symbol: 'SOLUSDT', side: 'buy', type: 'market', quantity: 1 },
      100,
    );
    // Sell 3 @ 120 -> closes 1 long (+20 PnL), opens 2 short @ 120
    engine.placeOrder(
      { symbol: 'SOLUSDT', side: 'sell', type: 'market', quantity: 3 },
      120,
    );
    let acc = engine.getAccount();
    expect(acc.realizedPnl).toBeCloseTo(20, 4);
    expect(acc.positions['SOLUSDT']).toMatchObject({
      side: 'short',
      quantity: 2,
      entryPrice: 120,
    });

    // Stop order & cancel
    const stopOrd = engine.placeOrder(
      {
        symbol: 'SOLUSDT',
        side: 'buy',
        type: 'stop',
        quantity: 2,
        stopPrice: 130,
      },
      120,
    );
    expect(stopOrd.status).toBe('open');
    const cancelled = engine.cancelOrder(stopOrd.id);
    expect(cancelled?.status).toBe('cancelled');

    // Persistence round-trip
    const snapshot = engine.getAccount();
    const engine2 = new PaperTradingEngine();
    engine2.loadAccount(snapshot);
    expect(engine2.getAccount().positions['SOLUSDT'].side).toBe('short');

    engine2.reset(50_000);
    expect(engine2.getAccount().balance).toBe(50_000);
    expect(engine2.getAccount().orders).toHaveLength(0);
  });
});
