import { describe, expect, it } from 'vitest';
import type { Bar } from '@tradiya/shared';
import { AlertEngine } from '../src/index';

function bar(
  time: number,
  open: number,
  high: number,
  low: number,
  close: number,
): Bar {
  return { time, open, high, low, close, volume: 100 };
}

describe('AlertEngine', () => {
  it('triggers crossing_up and crossing_down accurately', () => {
    const engine = new AlertEngine();
    engine.addRule({
      id: 'up-1',
      symbol: 'BTCUSDT',
      interval: '1h',
      condition: 'crossing_up',
      targetValue: 50_000,
      frequency: 'every_time',
      note: 'Breakout',
    });
    engine.addRule({
      id: 'dn-1',
      symbol: 'BTCUSDT',
      interval: '1h',
      condition: 'crossing_down',
      targetValue: 49_000,
      frequency: 'every_time',
    });

    const prev = bar(1000, 49_200, 49_800, 49_100, 49_600);
    const crossUpBar = bar(1060, 49_600, 50_200, 49_500, 50_100);
    const events1 = engine.evaluateBar('BTCUSDT', '1h', crossUpBar, prev);
    expect(events1).toHaveLength(1);
    expect(events1[0]).toMatchObject({
      alertId: 'up-1',
      condition: 'crossing_up',
      targetValue: 50_000,
      actualPrice: 50_100,
      barTime: 1060,
      note: 'Breakout',
    });

    // Cross down on next bar
    const prev2 = bar(1120, 49_500, 49_600, 49_100, 49_200);
    const crossDnBar = bar(1180, 49_200, 49_250, 48_800, 48_900);
    const events2 = engine.evaluateBar('BTCUSDT', '1h', crossDnBar, prev2);
    expect(events2).toHaveLength(1);
    expect(events2[0].alertId).toBe('dn-1');
  });

  it('respects once vs once_per_bar vs every_time frequencies', () => {
    const engine = new AlertEngine();
    const rOnce = engine.addRule({
      id: 'once-rule',
      symbol: 'ETHUSDT',
      interval: '15m',
      condition: 'price_above',
      targetValue: 3_000,
      frequency: 'once',
    });
    const rPerBar = engine.addRule({
      id: 'per-bar-rule',
      symbol: 'ETHUSDT',
      interval: '15m',
      condition: 'price_above',
      targetValue: 3_000,
      frequency: 'once_per_bar',
    });
    engine.addRule({
      id: 'every-rule',
      symbol: 'ETHUSDT',
      interval: '15m',
      condition: 'price_above',
      targetValue: 3_000,
      frequency: 'every_time',
    });

    expect(rOnce.active).toBe(true);
    expect(rPerBar.active).toBe(true);

    // First tick of bar 2000: all 3 fire
    const b1 = bar(2000, 2_980, 3_060, 2_975, 3_050);
    const e1 = engine.evaluateBar('ETHUSDT', '15m', b1);
    expect(e1.map((e) => e.alertId)).toEqual([
      'once-rule',
      'per-bar-rule',
      'every-rule',
    ]);

    // once-rule should now be deactivated
    const rulesAfter = engine.getRules();
    expect(rulesAfter.find((r) => r.id === 'once-rule')?.active).toBe(false);

    // Second tick on SAME bar 2000: only every-rule fires
    const b1Tick2 = bar(2000, 2_980, 3_080, 2_975, 3_070);
    const e2 = engine.evaluateBar('ETHUSDT', '15m', b1Tick2);
    expect(e2.map((e) => e.alertId)).toEqual(['every-rule']);

    // New bar 2900: per-bar-rule and every-rule fire
    const b2 = bar(2900, 3_070, 3_100, 3_050, 3_090);
    const e3 = engine.evaluateBar('ETHUSDT', '15m', b2);
    expect(e3.map((e) => e.alertId)).toEqual(['per-bar-rule', 'every-rule']);
  });

  it('evaluates price_below, percent_change, toggleRule, removeRule, and setRules', () => {
    const engine = new AlertEngine();
    engine.setRules([
      {
        id: 'pct-1',
        symbol: 'SOLUSDT',
        interval: '5m',
        condition: 'percent_change',
        targetValue: 5,
        frequency: 'every_time',
        active: true,
        triggerCount: 0,
        createdAt: 1,
      },
      {
        id: 'below-1',
        symbol: 'SOLUSDT',
        interval: '5m',
        condition: 'price_below',
        targetValue: 95,
        frequency: 'every_time',
        active: true,
        triggerCount: 0,
        createdAt: 1,
      },
    ]);

    // Toggle below-1 off
    engine.toggleRule('below-1', false);
    // 100 -> 94 is -6% (>= 5%)
    const events = engine.evaluateBar(
      'SOLUSDT',
      '5m',
      bar(3000, 100, 101, 93, 94),
    );
    expect(events.map((e) => e.alertId)).toEqual(['pct-1']);

    // Wrong symbol/interval emits nothing
    expect(engine.evaluateBar('BTCUSDT', '5m', bar(3000, 100, 110, 90, 90))).toHaveLength(0);

    // Remove rule
    expect(engine.removeRule('pct-1')).toBe(true);
    expect(engine.removeRule('nonexistent')).toBe(false);
    expect(engine.getTriggerHistory()).toHaveLength(1);
  });
});
