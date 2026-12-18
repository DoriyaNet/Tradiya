import { describe, it, expect } from 'vitest';
import type { Bar, DrawingObject, IndicatorConfig } from '@tradiya/shared';
import {
  ColumnarBarStore,
  TimeScale,
  PriceScale,
  IndicatorEngine,
  DrawingManager,
  hitTestDrawings,
  hitTestSingleDrawing,
  applyMagnet,
  WebGL2Backend,
  createRendererBackend,
  ChartEngine,
} from '../src/index';

function makeBars(count: number, startTime = 1700000000, stepSec = 900): Bar[] {
  const bars: Bar[] = [];
  let price = 100;
  for (let i = 0; i < count; i++) {
    const open = price;
    const delta = Math.sin(i * 0.35) * 3 + (i % 2 === 0 ? 1.2 : -0.8);
    const close = Number((open + delta).toFixed(4));
    const high = Number((Math.max(open, close) + 1.5).toFixed(4));
    const low = Number((Math.min(open, close) - 1.4).toFixed(4));
    bars.push({
      time: startTime + i * stepSec,
      open,
      high,
      low,
      close,
      volume: 1000 + i * 25,
    });
    price = close;
  }
  return bars;
}

describe('ColumnarBarStore', () => {
  it('stores bars, expands capacity dynamically, and returns bars accurately', () => {
    const store = new ColumnarBarStore(64);
    const bars = makeBars(150);
    store.setBars(bars);

    expect(store.length).toBe(150);
    expect(store.getBar(0)).toEqual(bars[0]);
    expect(store.getBar(149)).toEqual(bars[149]);
    expect(store.getBar(-1)).toBeNull();
    expect(store.getBar(150)).toBeNull();
    expect(store.getAllBars()).toEqual(bars);
  });

  it('prepends historical bars with timestamp deduplication and returns newly added count', () => {
    const store = new ColumnarBarStore();
    const full = makeBars(100, 1700000000, 60);
    store.setBars(full.slice(40)); // indices 40..99 (60 bars)

    // Prepend overlapping range 0..49 -> only 0..39 should be prepended (40 bars)
    const added = store.prependBars(full.slice(0, 50));
    expect(added).toBe(40);
    expect(store.length).toBe(100);
    expect(store.getBar(0)).toEqual(full[0]);
    expect(store.getBar(40)).toEqual(full[40]);

    // Prepending duplicate again adds 0
    expect(store.prependBars(full.slice(0, 10))).toBe(0);
  });

  it('updates tail when time == lastTime and appends when time > lastTime', () => {
    const store = new ColumnarBarStore();
    const bars = makeBars(10, 1700000000, 60);
    store.setBars(bars);

    const updatedTail: Bar = {
      ...bars[9],
      high: bars[9].high + 50,
      close: bars[9].close + 25,
    };
    expect(store.updateBar(updatedTail)).toBe('update');
    expect(store.length).toBe(10);
    expect(store.getBar(9)).toEqual(updatedTail);

    const nextBar: Bar = {
      time: bars[9].time + 60,
      open: updatedTail.close,
      high: updatedTail.close + 5,
      low: updatedTail.close - 5,
      close: updatedTail.close + 2,
      volume: 500,
    };
    expect(store.updateBar(nextBar)).toBe('append');
    expect(store.length).toBe(11);
    expect(store.getBar(10)).toEqual(nextBar);
  });

  it('computes exact 64-bar chunk min/max across chunk boundaries', () => {
    const store = new ColumnarBarStore();
    const bars = makeBars(200);
    // Inject extreme min/max in different chunks
    bars[10].low = 12.5;
    bars[70].high = 999.75; // chunk 1
    bars[140].low = 4.25; // chunk 2
    bars[190].high = 1200.5; // chunk 2/3
    store.setBars(bars);

    const mm1 = store.getRangeMinMax(5, 135)!;
    expect(mm1.min).toBe(12.5);
    expect(mm1.max).toBe(999.75);

    const mm2 = store.getRangeMinMax(64, 195)!;
    expect(mm2.min).toBe(4.25);
    expect(mm2.max).toBe(1200.5);

    const mmSingleChunk = store.getRangeMinMax(65, 75)!;
    expect(mmSingleChunk.max).toBe(999.75);
  });

  it('computes Heikin Ashi bars accurately', () => {
    const store = new ColumnarBarStore();
    const bars: Bar[] = [
      { time: 100, open: 10, high: 15, low: 9, close: 12, volume: 100 },
      { time: 200, open: 12, high: 18, low: 11, close: 16, volume: 120 },
    ];
    store.setBars(bars);
    const ha = store.getHeikinAshi(0, 1);
    expect(ha).toHaveLength(2);
    expect(ha[0].close).toBeCloseTo((10 + 15 + 9 + 12) / 4, 8);
    expect(ha[0].open).toBeCloseTo((10 + 12) / 2, 8);
    expect(ha[1].close).toBeCloseTo((12 + 18 + 11 + 16) / 4, 8);
    expect(ha[1].open).toBeCloseTo((ha[0].open + ha[0].close) / 2, 8);
    expect(ha[1].high).toBeCloseTo(Math.max(18, ha[1].open, ha[1].close), 8);
    expect(ha[1].low).toBeCloseTo(Math.min(11, ha[1].open, ha[1].close), 8);
  });
});

describe('TimeScale', () => {
  it('round-trips index <-> X coordinates accurately', () => {
    const ts = new TimeScale(10, 8);
    ts.setBaseIndex(100);
    const width = 1000;

    for (const idx of [0, 42.5, 92, 100, 105]) {
      const x = ts.indexToX(idx, width);
      expect(ts.xToIndex(x, width)).toBeCloseTo(idx, 10);
    }
    expect(ts.xToRoundedIndex(ts.indexToX(55.4, width), width)).toBe(55);
  });

  it('performs cursor-anchored zoom keeping anchor index at the exact anchor X', () => {
    const ts = new TimeScale(10, 8);
    ts.setBaseIndex(200);
    const width = 900;
    const anchorX = 360;

    const anchorIdxBefore = ts.xToIndex(anchorX, width);
    ts.zoom(1.5, anchorX, width);
    expect(ts.barSpacing).toBeCloseTo(15, 8);
    expect(ts.indexToX(anchorIdxBefore, width)).toBeCloseTo(anchorX, 8);

    // Clamping bounds [0.25, 120]
    ts.zoom(100, anchorX, width);
    expect(ts.barSpacing).toBe(120);
    ts.zoom(0.001, anchorX, width);
    expect(ts.barSpacing).toBe(0.25);
  });

  it('keeps visible bars pinned at same pixel X when prepending historical bars', () => {
    const ts = new TimeScale(10, 8);
    ts.setBaseIndex(99);
    const width = 800;
    const oldX = ts.indexToX(50, width);

    ts.onBarsPrepended(40);
    // Old index 50 is now index 90
    expect(ts.indexToX(90, width)).toBeCloseTo(oldX, 10);
  });

  it('generates non-overlapping weighted time ticks with minimum spacing', () => {
    const store = new ColumnarBarStore();
    // 500 1h bars across ~20 days (crosses month/day boundaries)
    const bars = makeBars(500, Date.UTC(2025, 0, 25, 0, 0) / 1000, 3600);
    store.setBars(bars);

    const ts = new TimeScale(6, 5);
    ts.setBaseIndex(bars.length - 1);
    const ticks = ts.generateTickMarks(store, 900, '1h');

    expect(ticks.length).toBeGreaterThan(2);
    for (let i = 1; i < ticks.length; i++) {
      expect(ticks[i].x - ticks[i - 1].x).toBeGreaterThanOrEqual(72);
    }
    // Should include at least one major transition (Feb / day)
    expect(ticks.some((t) => t.isMajor)).toBe(true);
  });

  it('resets scale to defaults via resetScale and clamps zoom-out offset safely', () => {
    const ts = new TimeScale(24, 30);
    ts.resetScale();
    expect(ts.barSpacing).toBe(8);
    expect(ts.rightOffset).toBe(10);

    // Zoomed far out: width=1000, barSpacing=0.5 -> barsOnScreen=2000
    // maxRightOffset = min(2000 * 0.65, 2000 - 3) = 1300
    const tsOut = new TimeScale(0.5, 5000);
    tsOut.setBaseIndex(500);
    tsOut.clampOffset(1000, 501);
    expect(tsOut.rightOffset).toBeCloseTo(1300, 8);
    // At least 35% of viewport remains populated (latest bar stays >= 350px)
    expect(tsOut.indexToX(500, 1000)).toBeGreaterThanOrEqual(350);

    // Zoomed left past oldest bar clamps at -(totalBars - 2)
    tsOut.rightOffset = -1000;
    tsOut.clampOffset(1000, 501);
    expect(tsOut.rightOffset).toBe(-499);
  });

  it('applies TimeRangePreset presets cleanly with rightOffset=6 and clamped barSpacing', () => {
    const store = new ColumnarBarStore();
    // 1000 1h bars (~41.6 days) ending in 2026-06-15
    const endUtc = Date.UTC(2026, 5, 15, 12, 0) / 1000;
    const bars = makeBars(1000, endUtc - 999 * 3600, 3600);
    store.setBars(bars);

    const ts = new TimeScale();
    const width = 960;

    ts.applyTimeRangePreset('1D', store, '1h', width);
    expect(ts.rightOffset).toBe(6);
    const range1D = ts.getVisibleBarRange(width, store.length);
    // ~24-26 bars for 1D of 1h candles
    expect(range1D.to - range1D.from).toBeGreaterThanOrEqual(23);
    expect(range1D.to - range1D.from).toBeLessThanOrEqual(32);

    const spacing1D = ts.barSpacing;
    ts.applyTimeRangePreset('5D', store, '1h', width);
    expect(ts.rightOffset).toBe(6);
    expect(ts.barSpacing).toBeLessThan(spacing1D);

    const spacing5D = ts.barSpacing;
    ts.applyTimeRangePreset('1M', store, '1h', width);
    expect(ts.rightOffset).toBe(6);
    expect(ts.barSpacing).toBeLessThan(spacing5D);

    ts.applyTimeRangePreset('YTD', store, '1h', width);
    expect(ts.rightOffset).toBe(6);
    expect(ts.barSpacing).toBeGreaterThanOrEqual(0.25);

    ts.applyTimeRangePreset('ALL', store, '1h', width);
    expect(ts.rightOffset).toBe(6);
    expect(ts.indexToX(0, width)).toBeGreaterThanOrEqual(0);
    expect(ts.indexToX(store.length - 1, width)).toBeLessThanOrEqual(width);
  });

  it('formats zh-CN and en-US time ticks and crosshair timestamps accurately', () => {
    const store = new ColumnarBarStore();
    // 1d bars crossing from Dec 2025 into Jan 2026 and Feb 2026
    const startUtc = Date.UTC(2025, 11, 20, 0, 0) / 1000;
    const bars = makeBars(60, startUtc, 86400);
    store.setBars(bars);

    const ts = new TimeScale(14, 4);
    ts.setBaseIndex(bars.length - 1);

    const zhTicks = ts.generateTickMarks(store, 1000, '1d', 'zh-CN');
    expect(zhTicks.some((t) => t.label === '2026年1月' && t.isMajor)).toBe(true);
    expect(zhTicks.some((t) => t.label === '2月' && t.isMajor)).toBe(true);

    const enTicks = ts.generateTickMarks(store, 1000, '1d', 'en-US');
    expect(enTicks.some((t) => t.label === '2026' && t.isMajor)).toBe(true);
    expect(enTicks.some((t) => t.label === 'Feb' && t.isMajor)).toBe(true);

    // Intraday zh-CN day ticks use M月D日
    const intraStore = new ColumnarBarStore();
    const intraStart = Date.UTC(2026, 11, 17, 18, 0) / 1000;
    intraStore.setBars(makeBars(30, intraStart, 3600));
    const tsIntra = new TimeScale(26, 3);
    tsIntra.setBaseIndex(29);
    const intraTicks = tsIntra.generateTickMarks(intraStore, 900, '1h', 'zh-CN');
    expect(intraTicks.some((t) => t.label === '12月18日')).toBe(true);

    // Crosshair formatting
    const sampleTime = Date.UTC(2026, 11, 18, 10, 30) / 1000;
    expect(TimeScale.formatCrosshairTime(sampleTime, '15m', 'zh-CN')).toBe('2026年12月18日 10:30');
    expect(TimeScale.formatCrosshairTime(sampleTime, '1d', 'zh-CN')).toBe('2026年12月18日');
    expect(TimeScale.formatCrosshairTime(sampleTime, '15m', 'en-US')).toBe('2026-12-18 10:30');
    expect(TimeScale.formatCrosshairTime(sampleTime, '1d', 'en-US')).toBe('2026-12-18');
    expect(TimeScale.formatCrosshairTime(sampleTime, '15m', 'en-US', 8)).toBe('2026-12-18 18:30');
    expect(TimeScale.formatCrosshairTime(sampleTime, '15m', 'zh-CN', 8)).toBe('2026年12月18日 18:30');
    expect(TimeScale.formatCrosshairTime(sampleTime, '15m', 'zh-CN', 8, 'yyyy-mm-dd', true)).toBe('周五 2026-12-18 18:30');
    expect(TimeScale.formatCrosshairTime(sampleTime, '1d', 'en-US', 0, 'yyyy/mm/dd', true)).toBe('Fri 2026/12/18');
  });
});

describe('PriceScale', () => {
  it('transforms and inverts normal, logarithmic, percentage, and indexed100 modes', () => {
    const height = 400;

    for (const mode of ['normal', 'logarithmic', 'percentage', 'indexed100'] as const) {
      const ps = new PriceScale(mode);
      ps.basePrice = 100;
      ps.updateAutoRange(80, 160);

      for (const p of [80, 100, 125, 160]) {
        const y = ps.priceToY(p, height);
        expect(ps.yToPrice(y, height)).toBeCloseTo(p, 6);
      }
    }

    // Percentage formatting & indexed100 formatting
    const pctScale = new PriceScale('percentage');
    pctScale.basePrice = 200;
    expect(pctScale.formatPrice(220, 0.01)).toBe('+10.00%');
    expect(pctScale.formatPrice(180, 0.01)).toBe('-10.00%');

    const idxScale = new PriceScale('indexed100');
    idxScale.basePrice = 200;
    expect(idxScale.formatPrice(250, 0.01)).toBe('125.00');

    // Inverted scale round-trip
    const inv = new PriceScale('normal');
    inv.inverted = true;
    inv.updateAutoRange(80, 160);
    expect(inv.priceToY(80, height)).toBeLessThan(inv.priceToY(160, height));
    for (const p of [80, 100, 125, 160]) {
      const y = inv.priceToY(p, height);
      expect(inv.yToPrice(y, height)).toBeCloseTo(p, 6);
    }
  });

  it('generates clean Nice Numbers ticks and supports zoomAtY & panByY', () => {
    const ps = new PriceScale('normal');
    ps.updateAutoRange(100, 200);
    const ticks = ps.generateTicks(400, 0.01);
    expect(ticks.length).toBeGreaterThanOrEqual(3);
    for (const t of ticks) {
      expect(t.y).toBeGreaterThanOrEqual(0);
      expect(t.y).toBeLessThanOrEqual(400);
    }

    const anchorY = 160;
    const anchorPrice = ps.yToPrice(anchorY, 400);
    ps.zoomAtY(2, anchorY, 400);
    expect(ps.autoScale).toBe(false);
    expect(ps.yToPrice(anchorY, 400)).toBeCloseTo(anchorPrice, 6);

    ps.resetAutoScale();
    expect(ps.autoScale).toBe(true);
  });

  it('formats SUIUSDT 4-decimal prices and compact large volumes accurately', () => {
    const ps = new PriceScale('normal');
    // SUIUSDT: pricescale 10000, minMove 1 -> effective minMove 0.0001
    expect(ps.formatPrice(0.5623, 0.0001)).toBe('0.5623');
    expect(ps.formatPrice(0.56, 0.0001)).toBe('0.5600');

    // Compact large values for volume sub-pane
    expect(ps.formatPrice(50_000_000, 1, true)).toBe('50.0M');
    expect(ps.formatPrice(3_830_000, 1, true)).toBe('3.83M');
    expect(ps.formatPrice(450_000, 1, true)).toBe('450K');
    expect(ps.formatPrice(1_500_000_000, 1, true)).toBe('1.50B');
    expect(ps.formatPrice(850, 1, true)).toBe('850');

    // Percentage mode ignores compactLargeValues
    const pctScale = new PriceScale('percentage');
    pctScale.basePrice = 100;
    expect(pctScale.formatPrice(50_000_000, 1, true)).toMatch(/%$/);
  });
});

describe('IndicatorEngine', () => {
  it('computes MA, EMA, BOLL, MACD, RSI, KDJ, ATR accurately', () => {
    const store = new ColumnarBarStore();
    const bars: Bar[] = [];
    // Deterministic series of 60 bars
    for (let i = 0; i < 60; i++) {
      const close = 100 + i * 0.5 + (i % 3 === 0 ? 2 : -1);
      bars.push({
        time: 1700000000 + i * 60,
        open: close - 0.5,
        high: close + 2,
        low: close - 2,
        close,
        volume: 100 + i * 10,
      });
    }
    store.setBars(bars);

    const configs: IndicatorConfig[] = [
      { id: 'ma5', type: 'MA', name: 'MA', pane: 'main', visible: true, params: { period: 5 } },
      { id: 'ema5', type: 'EMA', name: 'EMA', pane: 'main', visible: true, params: { period: 5 } },
      { id: 'boll', type: 'BOLL', name: 'BOLL', pane: 'main', visible: true, params: { period: 20, mult: 2 } },
      { id: 'macd', type: 'MACD', name: 'MACD', pane: 'sub', visible: true, params: { fast: 12, slow: 26, signal: 9 } },
      { id: 'rsi', type: 'RSI', name: 'RSI', pane: 'sub', visible: true, params: { period: 14 } },
      { id: 'kdj', type: 'KDJ', name: 'KDJ', pane: 'sub', visible: true, params: { n: 9, m1: 3, m2: 3 } },
      { id: 'atr', type: 'ATR', name: 'ATR', pane: 'sub', visible: true, params: { period: 14 } },
    ];

    const engine = new IndicatorEngine();
    const results = engine.computeAll(configs, store);
    expect(results).toHaveLength(7);

    // MA(5) exact check
    const maRes = engine.getResult('ma5')!;
    expect(maRes.plots[0].values[3]).toBeNull();
    const expectedMa4 = (bars[0].close + bars[1].close + bars[2].close + bars[3].close + bars[4].close) / 5;
    expect(maRes.plots[0].values[4]).toBeCloseTo(expectedMa4, 8);

    // EMA(5) seeded with SMA(5) at index 4, then k = 2/6
    const emaRes = engine.getResult('ema5')!;
    expect(emaRes.plots[0].values[4]).toBeCloseTo(expectedMa4, 8);
    const k = 2 / 6;
    const expectedEma5 = bars[5].close * k + expectedMa4 * (1 - k);
    expect(emaRes.plots[0].values[5]).toBeCloseTo(expectedEma5, 8);

    // BOLL(20, 2): upper > basis > lower and symmetric
    const bollRes = engine.getResult('boll')!;
    const upper = bollRes.plots[0].values[59]!;
    const basis = bollRes.plots[1].values[59]!;
    const lower = bollRes.plots[2].values[59]!;
    expect(upper - basis).toBeCloseTo(basis - lower, 8);
    expect(upper).toBeGreaterThan(basis);
    expect(bollRes.fills).toHaveLength(1);

    // MACD(12, 26, 9): hist = macd - signal at index 59
    const macdRes = engine.getResult('macd')!;
    const hist59 = macdRes.plots[0].values[59]!;
    const macd59 = macdRes.plots[1].values[59]!;
    const sig59 = macdRes.plots[2].values[59]!;
    expect(hist59).toBeCloseTo(macd59 - sig59, 8);

    // RSI(14): bounded [0, 100] and has 70/30 hlines
    const rsiRes = engine.getResult('rsi')!;
    expect(rsiRes.plots[0].values[13]).toBeNull();
    const rsi59 = rsiRes.plots[0].values[59]!;
    expect(rsi59).toBeGreaterThanOrEqual(0);
    expect(rsi59).toBeLessThanOrEqual(100);
    expect(rsiRes.hlines.map((h) => h.price)).toEqual([70, 30]);

    // KDJ(9, 3, 3): J = 3K - 2D
    const kdjRes = engine.getResult('kdj')!;
    const kVal = kdjRes.plots[0].values[59]!;
    const dVal = kdjRes.plots[1].values[59]!;
    const jVal = kdjRes.plots[2].values[59]!;
    expect(jVal).toBeCloseTo(3 * kVal - 2 * dVal, 8);

    // ATR(14): positive and close to 4 (since high-low = 4 on most bars)
    const atrRes = engine.getResult('atr')!;
    expect(atrRes.plots[0].values[12]).toBeNull();
    expect(atrRes.plots[0].values[59]!).toBeGreaterThan(3.5);
    expect(atrRes.plots[0].values[59]!).toBeLessThan(6.5);
  });
});

describe('DrawingManager, HitTest & Magnet', () => {
  it('supports Add, Update, Remove, Clear with full Undo/Redo', () => {
    const dm = new DrawingManager();
    const d1: DrawingObject = {
      id: 'd1',
      type: 'trendline',
      paneId: 'main',
      points: [
        { time: 1000, price: 100 },
        { time: 2000, price: 120 },
      ],
      style: { color: '#2962FF', lineWidth: 2, lineStyle: 'solid' },
      visible: true,
      locked: false,
      zIndex: 1,
      createdAt: 1,
    };

    dm.addDrawing(d1);
    expect(dm.getDrawings()).toHaveLength(1);
    expect(dm.canUndo()).toBe(true);
    expect(dm.canRedo()).toBe(false);

    dm.updateDrawing({
      ...d1,
      points: [
        { time: 1000, price: 105 },
        { time: 2000, price: 125 },
      ],
    });
    expect(dm.getDrawing('d1')!.points[0].price).toBe(105);

    dm.removeDrawing('d1');
    expect(dm.getDrawings()).toHaveLength(0);

    // Undo remove -> back to updated (105)
    expect(dm.undo()).toBe(true);
    expect(dm.getDrawing('d1')!.points[0].price).toBe(105);

    // Undo update -> back to original (100)
    expect(dm.undo()).toBe(true);
    expect(dm.getDrawing('d1')!.points[0].price).toBe(100);

    // Undo add -> empty
    expect(dm.undo()).toBe(true);
    expect(dm.getDrawings()).toHaveLength(0);
    expect(dm.canUndo()).toBe(false);
    expect(dm.canRedo()).toBe(true);

    // Redo add & update
    expect(dm.redo()).toBe(true);
    expect(dm.redo()).toBe(true);
    expect(dm.getDrawing('d1')!.points[0].price).toBe(105);
  });

  it('hit-tests trendline, rect, fib_retracement, and anchor handles accurately', () => {
    const store = new ColumnarBarStore();
    const bars = makeBars(40, 1000, 100);
    store.setBars(bars);

    const ts = new TimeScale(20, 4);
    ts.setBaseIndex(bars.length - 1);
    const ps = new PriceScale('normal');
    ps.setManualRange(50, 150);

    const width = 800;
    const height = 400;

    const trend: DrawingObject = {
      id: 't1',
      type: 'trendline',
      paneId: 'main',
      points: [
        { time: bars[10].time, price: 80 },
        { time: bars[20].time, price: 120 },
      ],
      style: { color: '#2962FF', lineWidth: 2, lineStyle: 'solid' },
      visible: true,
      locked: false,
      zIndex: 1,
      createdAt: 1,
    };

    const rect: DrawingObject = {
      id: 'r1',
      type: 'rect',
      paneId: 'main',
      points: [
        { time: bars[5].time, price: 130 },
        { time: bars[12].time, price: 90 },
      ],
      style: { color: '#FF9800', lineWidth: 2, lineStyle: 'solid' },
      visible: true,
      locked: false,
      zIndex: 2,
      createdAt: 2,
    };

    const fib: DrawingObject = {
      id: 'f1',
      type: 'fib_retracement',
      paneId: 'main',
      points: [
        { time: bars[22].time, price: 140 },
        { time: bars[30].time, price: 80 },
      ],
      style: { color: '#009688', lineWidth: 1, lineStyle: 'solid' },
      visible: true,
      locked: false,
      zIndex: 3,
      createdAt: 3,
    };

    // Hit midpoint of trendline
    const midX = (ts.indexToX(10, width) + ts.indexToX(20, width)) * 0.5;
    const midY = (ps.priceToY(80, height) + ps.priceToY(120, height)) * 0.5;
    const hitTrend = hitTestDrawings([trend], 'main', midX, midY, store, ts, ps, '15m', width, height, null);
    expect(hitTrend?.drawing.id).toBe('t1');
    expect(hitTrend?.handleIndex).toBe(-1);

    // Hit handle 0 when selected
    const h0X = ts.indexToX(10, width) + 2;
    const h0Y = ps.priceToY(80, height) - 2;
    const hitHandle = hitTestDrawings([trend], 'main', h0X, h0Y, store, ts, ps, '15m', width, height, 't1');
    expect(hitHandle?.handleIndex).toBe(0);

    // Hit rect top border
    const rectMidX = (ts.indexToX(5, width) + ts.indexToX(12, width)) * 0.5;
    const rectTopY = ps.priceToY(130, height);
    const hitRect = hitTestDrawings([rect], 'main', rectMidX, rectTopY + 3, store, ts, ps, '15m', width, height, null);
    expect(hitRect?.drawing.id).toBe('r1');

    // Hit fib 0.5 level
    const fibMidX = (ts.indexToX(22, width) + ts.indexToX(30, width)) * 0.5;
    const fib50Y = ps.priceToY(110, height);
    const hitFib = hitTestDrawings([fib], 'main', fibMidX, fib50Y, store, ts, ps, '15m', width, height, null);
    expect(hitFib?.drawing.id).toBe('f1');

    // Miss far away
    expect(
      hitTestSingleDrawing(
        trend,
        0,
        0,
        [
          { x: 200, y: 200 },
          { x: 300, y: 100 },
        ],
        width,
        false,
      ),
    ).toBeNull();
  });

  it('snaps to OHLC prices in weak and strong magnet modes', () => {
    const store = new ColumnarBarStore();
    const bars: Bar[] = [
      { time: 1000, open: 100, high: 120, low: 90, close: 110, volume: 100 },
    ];
    store.setBars(bars);

    const ts = new TimeScale(20, 4);
    ts.setBaseIndex(0);
    const ps = new PriceScale('normal');
    ps.setManualRange(80, 130);

    const barX = ts.indexToX(0, 800);
    const highY = ps.priceToY(120, 400);

    // Weak magnet snaps within 14px
    const weakHit = applyMagnet('weak', barX + 3, highY + 4, store, ts, ps, '15m', 800, 400);
    expect(weakHit.snapped).toBe(true);
    expect(weakHit.point.price).toBe(120);

    // Weak magnet does not snap far away (>14px)
    const weakMiss = applyMagnet('weak', barX + 40, highY + 40, store, ts, ps, '15m', 800, 400);
    expect(weakMiss.snapped).toBe(false);

    // Strong magnet snaps even far vertically
    const strongHit = applyMagnet('strong', barX + 2, highY - 40, store, ts, ps, '15m', 800, 400);
    expect(strongHit.snapped).toBe(true);
    expect(strongHit.point.price).toBe(120);
  });
});

interface MockNode {
  tagName: string;
  style: Record<string, string>;
  dataset: Record<string, string>;
  children: MockNode[];
  parentNode: MockNode | null;
  width: number;
  height: number;
  clientWidth: number;
  clientHeight: number;
  ownerDocument?: MockDocument;
  firstChild: MockNode | null;
  lastChild: MockNode | null;
  appendChild(child: MockNode): MockNode;
  insertBefore(newNode: MockNode, refNode: MockNode | null): MockNode;
  removeChild(child: MockNode): MockNode;
  remove(): void;
  getBoundingClientRect(): { left: number; top: number; width: number; height: number };
  addEventListener(): void;
  removeEventListener(): void;
  getContext(): null;
}

interface MockDocument {
  createElement(tag: string): MockNode;
}

function createMockElement(
  tagName: string,
  doc: MockDocument,
  width = 800,
  height = 500,
): MockNode {
  const node: MockNode = {
    tagName: tagName.toUpperCase(),
    style: {},
    dataset: {},
    children: [],
    parentNode: null,
    width,
    height,
    clientWidth: width,
    clientHeight: height,
    ownerDocument: doc,
    get firstChild() {
      return this.children[0] ?? null;
    },
    get lastChild() {
      return this.children[this.children.length - 1] ?? null;
    },
    appendChild(child: MockNode) {
      if (child.parentNode) child.parentNode.removeChild(child);
      child.parentNode = this;
      this.children.push(child);
      return child;
    },
    insertBefore(newNode: MockNode, refNode: MockNode | null) {
      if (!refNode) return this.appendChild(newNode);
      if (newNode.parentNode) newNode.parentNode.removeChild(newNode);
      const idx = this.children.indexOf(refNode);
      newNode.parentNode = this;
      if (idx === -1) this.children.push(newNode);
      else this.children.splice(idx, 0, newNode);
      return newNode;
    },
    removeChild(child: MockNode) {
      const idx = this.children.indexOf(child);
      if (idx !== -1) {
        this.children.splice(idx, 1);
        child.parentNode = null;
      }
      return child;
    },
    remove() {
      if (this.parentNode) {
        this.parentNode.removeChild(this);
      }
    },
    getBoundingClientRect() {
      return { left: 0, top: 0, width: this.clientWidth, height: this.clientHeight };
    },
    addEventListener() {},
    removeEventListener() {},
    getContext() {
      return null;
    },
  };
  return node;
}

function createMockContainer(width = 800, height = 500): HTMLElement {
  const doc: MockDocument = {
    createElement(tag: string) {
      return createMockElement(tag, doc, width, height);
    },
  };
  return createMockElement('div', doc, width, height) as unknown as HTMLElement;
}

describe('WebGL2Backend', () => {
  it('gracefully falls back in Node/headless environment without crashing', () => {
    const container = createMockContainer(800, 400);
    const canvas = container.ownerDocument!.createElement('canvas') as unknown as HTMLCanvasElement;
    const textCanvas = container.ownerDocument!.createElement('canvas') as unknown as HTMLCanvasElement;

    const backend = new WebGL2Backend(canvas, textCanvas);
    expect(backend.isWebGL2Active).toBe(false);

    backend.resize(800, 400, 2);
    expect(backend.width).toBe(800);
    expect(backend.height).toBe(400);
    expect(backend.dpr).toBe(2);

    backend.clear('#060709');
    backend.save();
    backend.clipRect(10, 10, 200, 200);
    backend.setGlobalAlpha(0.5);
    backend.setLineDash([4, 4]);
    backend.fillRect(20, 20, 40, 60, '#089981');
    backend.drawRect(20, 20, 40, 60, '#F23645', 1);
    backend.drawLine(0, 0, 100, 100, '#2962FF', 2);
    backend.drawLineSegments([0, 10, 100, 10, 0, 20, 100, 20], '#FFFFFF', 1);
    backend.drawPolyLine([10, 10, 30, 40, 60, 20], '#2962FF', 1.5);
    backend.fillArea([10, 50, 30, 20, 60, 40], 200, 'rgba(41,98,255,0.3)', 'rgba(41,98,255,0.01)');
    backend.fillPolygon([10, 10, 50, 10, 30, 50], '#FF9800');
    backend.drawCircle(50, 50, 6, '#FFFFFF', '#2962FF', 2);
    backend.drawText('BTCUSDT', 100, 100, { color: '#FFFFFF', align: 'center' });
    expect(backend.measureText('BTCUSDT')).toBeGreaterThan(0);
    backend.restore();

    const viaFactory = createRendererBackend(canvas, 'webgl2', textCanvas);
    expect(viaFactory).toBeInstanceOf(WebGL2Backend);
    const viaCanvas2d = createRendererBackend(canvas, 'canvas2d');
    expect(viaCanvas2d).not.toBeInstanceOf(WebGL2Backend);
  });

  it('batches triangles, gradient fillArea, dashed lines, circles, and scissor clips when WebGL2 is active', () => {
    const drawCalls: Array<{ mode: number; first: number; count: number }> = [];
    let scissorCalls = 0;
    let clearCalls = 0;

    const mockGl = {
      VERTEX_SHADER: 0x8b31,
      FRAGMENT_SHADER: 0x8b30,
      COMPILE_STATUS: 0x8b81,
      LINK_STATUS: 0x8b82,
      ARRAY_BUFFER: 0x8892,
      DYNAMIC_DRAW: 0x88e8,
      FLOAT: 0x1406,
      BLEND: 0x0be2,
      SRC_ALPHA: 0x0302,
      ONE_MINUS_SRC_ALPHA: 0x0303,
      ONE: 1,
      COLOR_BUFFER_BIT: 0x4000,
      SCISSOR_TEST: 0x0c11,
      TRIANGLES: 0x0004,
      createShader: () => ({}),
      shaderSource: () => {},
      compileShader: () => {},
      getShaderParameter: () => true,
      deleteShader: () => {},
      createProgram: () => ({}),
      attachShader: () => {},
      linkProgram: () => {},
      getProgramParameter: () => true,
      deleteProgram: () => {},
      getAttribLocation: (_p: unknown, name: string) => (name === 'a_pos' ? 0 : 1),
      getUniformLocation: () => ({}),
      createVertexArray: () => ({}),
      bindVertexArray: () => {},
      deleteVertexArray: () => {},
      createBuffer: () => ({}),
      bindBuffer: () => {},
      bufferData: () => {},
      deleteBuffer: () => {},
      enableVertexAttribArray: () => {},
      vertexAttribPointer: () => {},
      enable: (cap: number) => {
        if (cap === 0x0c11) scissorCalls++;
      },
      disable: () => {},
      blendFuncSeparate: () => {},
      viewport: () => {},
      clearColor: () => {},
      clear: () => {
        clearCalls++;
      },
      scissor: () => {
        scissorCalls++;
      },
      useProgram: () => {},
      uniform2f: () => {},
      drawArrays: (mode: number, first: number, count: number) => {
        drawCalls.push({ mode, first, count });
      },
    };

    const container = createMockContainer(800, 400);
    const glCanvas = container.ownerDocument!.createElement('canvas') as unknown as MockNode & HTMLCanvasElement;
    glCanvas.getContext = ((id: string) => (id === 'webgl2' ? mockGl : null)) as never;
    const textCanvas = container.ownerDocument!.createElement('canvas') as unknown as HTMLCanvasElement;

    const backend = new WebGL2Backend(glCanvas, textCanvas);
    expect(backend.isWebGL2Active).toBe(true);

    backend.resize(800, 400, 2);
    backend.clear('#060709');
    expect(clearCalls).toBe(1);

    backend.save();
    backend.clipRect(10, 10, 200, 100);
    backend.fillRect(20, 20, 30, 40, '#089981'); // 6 verts
    backend.drawRect(10, 10, 50, 50, '#F23645', 1); // 4*6 = 24 verts
    backend.setLineDash([4, 4]);
    backend.drawPolyLine([0, 0, 20, 0, 40, 0], '#2962FF', 2); // dashed segments
    backend.setLineDash([]);
    backend.fillArea([0, 10, 50, 20, 100, 30], 200, '#2962FF', 'rgba(41,98,255,0)'); // 2*6 = 12 verts
    backend.fillPolygon([0, 0, 20, 0, 20, 20, 0, 20], '#FF9800'); // 2*3 = 6 verts
    backend.drawCircle(50, 50, 8, '#FFFFFF', '#2962FF', 2); // 16*3 + 16*6 = 144 verts
    backend.restore(); // flushes clipped batch before disabling scissor

    expect(scissorCalls).toBeGreaterThanOrEqual(2);
    expect(drawCalls.length).toBe(1);
    expect(drawCalls[0].count).toBeGreaterThan(180);
  });
});

describe('ChartEngine M4-M6 features', () => {
  const sampleDrawing: DrawingObject = {
    id: 'drw_1',
    type: 'trendline',
    paneId: 'main',
    points: [
      { time: 1700000000, price: 100 },
      { time: 1700009000, price: 120 },
    ],
    style: { color: '#2962FF', lineWidth: 2, lineStyle: 'solid' },
    text: 'Initial',
    visible: true,
    locked: false,
    zIndex: 1,
    createdAt: 1000,
  };

  it('supports drawing hideAll, lockAll, toggle, clone, and text updates', () => {
    const container = createMockContainer(900, 560);
    const engine = new ChartEngine(container, { interval: '15m' });
    engine.setBars(makeBars(50, 1700000000, 900));
    engine.setDrawings([sampleDrawing]);

    // Hide / lock all
    expect(engine.getHideAllDrawings()).toBe(false);
    engine.setHideAllDrawings(true);
    expect(engine.getHideAllDrawings()).toBe(true);
    engine.setHideAllDrawings(false);

    expect(engine.getLockAllDrawings()).toBe(false);
    engine.setLockAllDrawings(true);
    expect(engine.getLockAllDrawings()).toBe(true);

    // Toggle individual locked & visible
    expect(engine.toggleDrawingLocked('drw_1')).toBe(true);
    expect(engine.getDrawings()[0].locked).toBe(true);
    expect(engine.toggleDrawingVisible('drw_1')).toBe(true);
    expect(engine.getDrawings()[0].visible).toBe(false);
    expect(engine.toggleDrawingLocked('missing')).toBe(false);
    expect(engine.toggleDrawingVisible('missing')).toBe(false);

    // Update text & full drawing update
    expect(engine.updateDrawingText('drw_1', 'Breakout')).toBe(true);
    expect(engine.getDrawings()[0].text).toBe('Breakout');
    expect(engine.updateDrawingText('missing', 'Nope')).toBe(false);

    const updatedFull: DrawingObject = {
      ...engine.getDrawings()[0],
      text: 'Confirmed',
    };
    expect(engine.updateDrawing(updatedFull)).toBe(true);
    expect(engine.getDrawings()[0].text).toBe('Confirmed');

    // Clone drawing offsets points & allocates a fresh id
    const cloned = engine.cloneDrawing('drw_1');
    expect(cloned).not.toBeNull();
    expect(cloned!.id).not.toBe('drw_1');
    expect(cloned!.points[0].time).toBeGreaterThan(sampleDrawing.points[0].time);
    expect(cloned!.points[0].price).toBeGreaterThan(sampleDrawing.points[0].price);
    expect(engine.getDrawings()).toHaveLength(2);
    expect(engine.cloneDrawing('missing')).toBeNull();

    // Screen bounds return null while hidden, reflect position when visible, and reset on deselect
    let emittedBounds: ReturnType<ChartEngine['getDrawingScreenBounds']> = null;
    engine.setCallbacks({
      onSelectedDrawingBoundsChange: (b) => {
        emittedBounds = b;
      },
    });
    engine.selectDrawing('drw_1');
    expect(engine.getDrawingScreenBounds('drw_1')).toBeNull();
    engine.toggleDrawingVisible('drw_1');
    engine.selectDrawing('drw_1');
    const bounds = engine.getDrawingScreenBounds('drw_1');
    expect(bounds).not.toBeNull();
    expect(bounds!.id).toBe('drw_1');
    expect(bounds!.paneId).toBe('main');
    expect(bounds!.plotWidth).toBeGreaterThan(0);
    expect(bounds!.right).toBeGreaterThanOrEqual(bounds!.left);
    expect(emittedBounds).not.toBeNull();

    engine.selectDrawing(null);
    expect(engine.getDrawingScreenBounds()).toBeNull();
    expect(emittedBounds).toBeNull();

    engine.destroy();
  });

  it('allows crosshair vertical line and time to follow cursor past bar bounds', () => {
    const container = createMockContainer(900, 520);
    const engine = new ChartEngine(container, { interval: '15m' });
    const bars = makeBars(30, 1700000000, 900);
    engine.setBars(bars);

    const plotW = engine.getPanes()[0].plotWidth;
    const latestX = engine.timeScale.indexToX(bars.length - 1, plotW);
    const earliestX = engine.timeScale.indexToX(0, plotW);

    let lastCrosshairTime: number | null = null;
    engine.setCallbacks({
      onCrosshairMove: (ev) => {
        lastCrosshairTime = ev.time;
      },
    });

    // Cursor to the right of the latest bar (in right-offset space)
    const rightCursorX = Math.min(plotW - 4, latestX + 24);
    if (rightCursorX > latestX + 4) {
      engine.setCrosshair(rightCursorX, 120, 'main');
      expect((engine as unknown as { crosshairX: number | null }).crosshairX).toBeCloseTo(
        rightCursorX,
        3,
      );
      expect(lastCrosshairTime).toBeGreaterThan(bars[bars.length - 1].time);
    }

    // Cursor to the left of the earliest bar
    engine.fitContent();
    const fittedPlotW = engine.getPanes()[0].plotWidth;
    const fittedFirstX = engine.timeScale.indexToX(0, fittedPlotW);
    const leftCursorX = Math.max(2, fittedFirstX - 18);
    if (leftCursorX < fittedFirstX - 4) {
      engine.setCrosshair(leftCursorX, 120, 'main');
      expect((engine as unknown as { crosshairX: number | null }).crosshairX).toBeCloseTo(
        leftCursorX,
        3,
      );
      expect(lastCrosshairTime).toBeLessThan(bars[0].time);
    }

    engine.destroy();
  });

  it('hit-tests and bounds-tracks new TradingView drawing tools', () => {
    const container = createMockContainer(900, 520);
    const engine = new ChartEngine(container, { interval: '15m' });
    const bars = makeBars(40, 1700000000, 900);
    engine.setBars(bars);

    const longPos: DrawingObject = {
      id: 'drw_long',
      type: 'long_position',
      paneId: 'main',
      points: [
        { time: bars[10].time, price: bars[10].close },
        { time: bars[18].time, price: bars[10].close * 1.05 },
        { time: bars[10].time, price: bars[10].close * 0.95 },
      ],
      style: { color: '#089981', lineWidth: 1.5, lineStyle: 'solid' },
      visible: true,
      locked: false,
      zIndex: 1,
      createdAt: 1000,
    };
    const harmonic: DrawingObject = {
      id: 'drw_xabcd',
      type: 'xabcd_pattern',
      paneId: 'main',
      points: [
        { time: bars[2].time, price: bars[2].low },
        { time: bars[5].time, price: bars[5].high },
        { time: bars[8].time, price: bars[8].low },
        { time: bars[12].time, price: bars[12].high },
        { time: bars[15].time, price: bars[15].low },
      ],
      style: { color: '#2962FF', lineWidth: 2, lineStyle: 'solid' },
      visible: true,
      locked: false,
      zIndex: 2,
      createdAt: 1001,
    };
    engine.setDrawings([longPos, harmonic]);
    engine.selectDrawing('drw_long');
    const longBounds = engine.getDrawingScreenBounds('drw_long');
    expect(longBounds).not.toBeNull();
    expect(longBounds!.bottom).toBeGreaterThan(longBounds!.top);

    engine.selectDrawing('drw_xabcd');
    const harmBounds = engine.getDrawingScreenBounds('drw_xabcd');
    expect(harmBounds).not.toBeNull();
    expect(harmBounds!.right).toBeGreaterThan(harmBounds!.left);

    engine.destroy();
  });

  it('supports moving panes up/down and maximizing a single pane', () => {
    const container = createMockContainer(900, 560);
    const engine = new ChartEngine(container, { interval: '15m' });
    engine.setBars(makeBars(30, 1700000000, 900));
    engine.setIndicators([
      {
        id: 'ind_vol',
        type: 'VOL',
        name: 'Volume',
        pane: 'sub',
        paneId: 'sub_vol',
        visible: true,
        params: {},
      },
    ]);

    const initialRects = engine.getPaneRects();
    expect(initialRects.length).toBe(2);
    expect(initialRects[0].id).toBe('main');
    expect(initialRects[1].id).toBe('sub_vol');

    // Move sub pane above main pane
    expect(engine.movePane('sub_vol', 'up')).toBe(true);
    const swappedRects = engine.getPaneRects();
    expect(swappedRects[0].id).toBe('sub_vol');
    expect(swappedRects[1].id).toBe('main');
    expect(swappedRects[1].isMain).toBe(true);

    // Solo / maximize sub pane
    expect(engine.toggleMaximizePane('sub_vol')).toBe(true);
    const soloRects = engine.getPaneRects();
    expect(soloRects).toHaveLength(1);
    expect(soloRects[0].id).toBe('sub_vol');
    expect(soloRects[0].maximized).toBe(true);

    // Restore multi-pane layout
    expect(engine.toggleMaximizePane('sub_vol')).toBe(false);
    expect(engine.getPaneRects()).toHaveLength(2);

    engine.destroy();
  });

  it('switches candle color scheme and preserves it across theme changes', () => {
    const container = createMockContainer(800, 500);
    const engine = new ChartEngine(container);

    expect(engine.getCandleColorScheme()).toBe('international');
    expect(engine.getTheme().upColor).toBe('#089981');
    expect(engine.getTheme().downColor).toBe('#F23645');

    engine.setCandleColorScheme('asian');
    expect(engine.getCandleColorScheme()).toBe('asian');
    expect(engine.getTheme().upColor).toBe('#F23645');
    expect(engine.getTheme().downColor).toBe('#089981');

    engine.setTheme('light');
    expect(engine.getTheme().mode).toBe('light');
    expect(engine.getTheme().upColor).toBe('#F23645');
    expect(engine.getTheme().downColor).toBe('#089981');

    engine.setCandleColorScheme('international');
    expect(engine.getTheme().upColor).toBe('#089981');
    expect(engine.getTheme().downColor).toBe('#F23645');

    engine.destroy();
  });

  it('reports accurate pane rects, layout changes, backend switching, render metrics, and resetChartView', async () => {
    const layoutEvents: number[] = [];
    const metricsEvents: Array<{ backend: string; barCount: number; visibleBars: number }> = [];
    const container = createMockContainer(900, 600);
    const engine = new ChartEngine(container, {
      onLayoutChange: (rects) => {
        layoutEvents.push(rects.length);
      },
      onRenderMetrics: (m) => {
        metricsEvents.push({
          backend: m.backend,
          barCount: m.barCount,
          visibleBars: m.visibleBars,
        });
      },
    });

    const initialRects = engine.getPaneRects();
    expect(initialRects).toHaveLength(1);
    expect(initialRects[0]).toEqual({
      id: 'main',
      isMain: true,
      top: 0,
      height: 600 - 32,
      collapsed: false,
      autoScale: true,
      priceScaleMode: 'normal',
    });

    // Add two sub-panes (RSI and MACD)
    engine.setBars(makeBars(60));
    engine.setIndicators([
      { id: 'rsi', type: 'RSI', name: 'RSI', pane: 'sub', visible: true, params: { period: 14 } },
      { id: 'macd', type: 'MACD', name: 'MACD', pane: 'sub', visible: true, params: { fast: 12, slow: 26, signal: 9 } },
    ]);

    const multiRects = engine.getPaneRects();
    expect(multiRects).toHaveLength(3);
    expect(multiRects[0].isMain).toBe(true);
    expect(multiRects[1].top).toBe(multiRects[0].height + 4);
    expect(multiRects[2].top).toBe(multiRects[1].top + multiRects[1].height + 4);
    expect(layoutEvents.length).toBeGreaterThanOrEqual(1);

    // Collapse sub-pane
    engine.collapsePane('sub_rsi', true);
    const collapsedRects = engine.getPaneRects();
    expect(collapsedRects[1].collapsed).toBe(true);
    expect(collapsedRects[1].height).toBe(24);

    // Backend switch swaps mainCanvas and toggles textOverlayCanvas visibility
    const mainPane = engine.getPanes()[0];
    const originalCanvas = mainPane.mainCanvas;
    expect(mainPane.backendKind).toBe('canvas2d');
    expect(mainPane.textOverlayCanvas.style.display).toBe('none');

    engine.setRendererBackend('webgl2');
    expect(mainPane.backendKind).toBe('webgl2');
    expect(mainPane.mainCanvas).not.toBe(originalCanvas);
    expect(mainPane.textOverlayCanvas.style.display).toBe('block');

    engine.setRendererBackend('canvas2d');
    expect(mainPane.backendKind).toBe('canvas2d');
    expect(mainPane.textOverlayCanvas.style.display).toBe('none');

    engine.resetChartView();
    expect(mainPane.priceScale.autoScale).toBe(true);

    engine.setShowGrid(false);
    engine.setShowWatermark(false);
    engine.setShowCountdown(false);

    // Allow scheduled timeout render flush to emit render metrics
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(metricsEvents.length).toBeGreaterThanOrEqual(1);
    expect(metricsEvents[metricsEvents.length - 1].barCount).toBe(60);
    expect(metricsEvents[metricsEvents.length - 1].visibleBars).toBeGreaterThan(0);

    engine.destroy();
  });

  it('supports locale, zoom-box mode, time range presets, and scroll-away-from-realtime callbacks', async () => {
    const scrollEvents: boolean[] = [];
    const zoomBoxEvents: boolean[] = [];
    const container = createMockContainer(900, 520);
    const engine = new ChartEngine(container, {
      interval: '1h',
      onScrollStateChange: (away) => scrollEvents.push(away),
      onZoomBoxModeChange: (active) => zoomBoxEvents.push(active),
    });

    engine.setBars(makeBars(300, Date.UTC(2026, 5, 1, 0, 0) / 1000, 3600));
    expect(engine.getLocale()).toBe('zh-CN');
    engine.setLocale('en-US');
    expect(engine.getLocale()).toBe('en-US');

    engine.setShowHighLowLabels(false);
    engine.setShowIndicatorAxisLabels(false);

    expect(engine.getZoomBoxMode()).toBe(false);
    engine.setZoomBoxMode(true);
    expect(engine.getZoomBoxMode()).toBe(true);
    engine.setZoomBoxMode(false);
    expect(zoomBoxEvents).toEqual([true, false]);

    expect(engine.isScrolledAwayFromRealtime()).toBe(false);
    engine.timeScale.scrollByPixels(2000);
    engine.notifyVisibleRangeChange();
    expect(engine.isScrolledAwayFromRealtime()).toBe(true);

    engine.scrollToRealTime();
    engine.notifyVisibleRangeChange();
    expect(engine.isScrolledAwayFromRealtime()).toBe(false);
    expect(scrollEvents).toEqual([true, false]);

    engine.applyTimeRangePreset('1D');
    expect(engine.timeScale.rightOffset).toBe(6);

    engine.destroy();
  });

  it('computes SUIUSDT minMove/pricescale precision, auto-refines PEPEUSDT, and compacts large sub-pane volume labels', async () => {
    const drawnTexts = new Map<MockNode, string[]>();
    const createTrackingContext = (node: MockNode) => {
      const texts: string[] = [];
      drawnTexts.set(node, texts);
      return {
        font: '',
        fillStyle: '',
        strokeStyle: '',
        lineWidth: 1,
        globalAlpha: 1,
        textAlign: 'left',
        textBaseline: 'middle',
        setTransform() {},
        save() {},
        restore() {},
        beginPath() {},
        rect() {},
        clip() {},
        setLineDash() {},
        moveTo() {},
        lineTo() {},
        stroke() {},
        fillRect() {},
        strokeRect() {},
        clearRect() {},
        closePath() {},
        fill() {},
        arc() {},
        createLinearGradient() {
          return { addColorStop() {} };
        },
        fillText(text: string) {
          texts.push(String(text));
        },
        measureText(text: string) {
          return { width: String(text).length * 6.5 };
        },
      };
    };

    const doc: MockDocument = {
      createElement(tag: string) {
        const node = createMockElement(tag, doc, 900, 560);
        if (tag.toLowerCase() === 'canvas') {
          node.getContext = (() => createTrackingContext(node)) as unknown as MockNode['getContext'];
        }
        return node;
      },
    };
    const container = createMockElement('div', doc, 900, 560) as unknown as HTMLElement;

    // 1. SUIUSDT: TradingView convention pricescale=10000, minMove=1 => 0.0001
    const suiBars: Bar[] = Array.from({ length: 30 }, (_, i) => {
      const base = 0.54 + i * 0.0008;
      return {
        time: 1700000000 + i * 900,
        open: Number(base.toFixed(4)),
        high: Number((base + 0.0025).toFixed(4)),
        low: Number((base - 0.0022).toFixed(4)),
        close: i === 29 ? 0.5623 : Number((base + 0.0005).toFixed(4)),
        volume: 50_000_000 + i * 500_000,
      };
    });

    const engine = new ChartEngine(container, {
      symbol: {
        symbol: 'SUIUSDT',
        ticker: 'SUIUSDT',
        name: 'SUI / USDT',
        exchange: 'BINANCE',
        type: 'crypto',
        pricescale: 10000,
        minMove: 1,
      },
      interval: '15m',
    });
    engine.setBars(suiBars);
    engine.setIndicators([
      { id: 'vol', type: 'VOL', name: 'VOL', pane: 'sub', visible: true, params: {} },
    ]);

    await new Promise((resolve) => setTimeout(resolve, 25));

    const engineInternal = engine as unknown as {
      getMainMinMove(): number;
      getPaneMinMove(pane: unknown): number;
    };
    expect(engineInternal.getMainMinMove()).toBe(0.0001);

    const panes = engine.getPanes();
    const mainAxisTexts = drawnTexts.get(panes[0].priceAxisCanvas as unknown as MockNode) ?? [];
    const mainTopTexts = drawnTexts.get(panes[0].topCanvas as unknown as MockNode) ?? [];
    expect(mainAxisTexts).toContain('0.5623');
    expect(mainAxisTexts.some((t) => /^\d\.\d{4}$/.test(t))).toBe(true);
    expect(mainAxisTexts).not.toContain('0');
    expect(mainAxisTexts).not.toContain('1');
    // High/Low name badges sit outside the price axis on topCanvas, not crammed inside the scale
    expect(mainAxisTexts.some((t) => t.includes('最高') || t.includes('最低'))).toBe(false);
    expect(mainTopTexts).toContain('最高价');
    expect(mainTopTexts).toContain('最低价');

    // Volume sub-pane renders compact M/K labels instead of raw 50000000, and 'VOL' badge on topCanvas
    const volAxisTexts = drawnTexts.get(panes[1].priceAxisCanvas as unknown as MockNode) ?? [];
    const volTopTexts = drawnTexts.get(panes[1].topCanvas as unknown as MockNode) ?? [];
    expect(volAxisTexts.some((t) => t.endsWith('M'))).toBe(true);
    expect(volAxisTexts.some((t) => /^\d{7,}$/.test(t))).toBe(false);
    expect(volTopTexts).toContain('VOL');

    // 2. PEPEUSDT with fallback pricescale=100, minMove=1 auto-refines precision
    const pepeBars: Bar[] = Array.from({ length: 30 }, (_, i) => {
      const base = 0.0000118 + i * 0.00000002;
      return {
        time: 1700000000 + i * 900,
        open: base,
        high: base + 0.0000003,
        low: base - 0.0000002,
        close: i === 29 ? 0.00001234 : base + 0.0000001,
        volume: 1_200_000_000 + i * 10_000_000,
      };
    });

    drawnTexts.get(panes[0].priceAxisCanvas as unknown as MockNode)!.length = 0;
    engine.setSymbol({
      symbol: 'PEPEUSDT',
      ticker: 'PEPEUSDT',
      name: 'PEPE / USDT',
      exchange: 'BINANCE',
      type: 'crypto',
      pricescale: 100,
      minMove: 1,
    });
    engine.setBars(pepeBars);

    await new Promise((resolve) => setTimeout(resolve, 25));

    expect(engineInternal.getMainMinMove()).toBeLessThanOrEqual(1e-7);
    const pepeAxisTexts = drawnTexts.get(panes[0].priceAxisCanvas as unknown as MockNode) ?? [];
    expect(pepeAxisTexts).toContain('0.00001234');
    expect(pepeAxisTexts).not.toContain('0.00');
    expect(pepeAxisTexts).not.toContain('0');

    engine.destroy();
  });
});

describe('50,000-bar Performance Benchmark', () => {
  it('queries and scales 50,000 bars across 100 pan/zoom steps in under 100ms', () => {
    const store = new ColumnarBarStore();
    const bars = makeBars(50000, 1600000000, 60);
    const t0 = performance.now();

    store.setBars(bars);
    const ts = new TimeScale(8, 5);
    ts.setBaseIndex(bars.length - 1);
    const ps = new PriceScale('normal');

    for (let step = 0; step < 100; step++) {
      ts.scrollByPixels(step % 2 === 0 ? -12 : 8);
      ts.zoom(step % 2 === 0 ? 1.02 : 0.985, 500, 1200);
      const { from, to } = ts.getVisibleBarRange(1200, store.length);
      const mm = store.getRangeMinMax(from, to)!;
      ps.updateAutoRange(mm.min, mm.max);
      ps.generateTicks(600, 0.01);
      ts.generateTickMarks(store, 1200, '1m');
    }

    const nearest = store.findNearestIndexByTime(bars[25000].time + 10);
    const elapsed = performance.now() - t0;

    expect(store.length).toBe(50000);
    expect(nearest).toBe(25000);
    expect(elapsed).toBeLessThan(100);
  });
});
