import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  ALL_ORDERFLOW_EXCHANGES,
  binIndexToPrice,
  priceToBinIndex,
  type Bar,
  type OrderflowWsMessage,
} from '@tradiya/shared';
import {
  DatafeedError,
  MockOrderflowProvider,
  TradiyaCloudOrderflowProvider,
  type WebSocketLike,
} from '../src/index';

afterEach(() => {
  vi.useRealTimers();
});

function buildSampleBars(startTime: number, count: number, basePrice = 94_000): Bar[] {
  const bars: Bar[] = [];
  let price = basePrice;
  for (let i = 0; i < count; i++) {
    const time = startTime + i * 300;
    const wave = Math.sin(i / 4) * 350;
    const open = price;
    const close = basePrice + wave;
    const high = Math.max(open, close) + (i % 7 === 0 ? 450 : 120);
    const low = Math.min(open, close) - (i % 9 === 0 ? 480 : 110);
    bars.push({
      time,
      open,
      high,
      low,
      close,
      volume: 150 + (i % 5) * 40,
    });
    price = close;
  }
  return bars;
}

function getBinValue(cells: ReadonlyArray<readonly [number, number]>, binIdx: number): number {
  for (const [idx, usd] of cells) {
    if (idx === binIdx) return usd;
  }
  return 0;
}

describe('orderflow bin helpers', () => {
  it('roundtrips binIndexToPrice and priceToBinIndex and decodes sparse columns', () => {
    const priceMin = 90_000;
    const priceStep = 50;

    for (const binIdx of [0, 1, 27, 99, 139]) {
      const price = binIndexToPrice(priceMin, priceStep, binIdx);
      expect(priceToBinIndex(priceMin, priceStep, price)).toBe(binIdx);
      // Midpoint inside the bin also maps back to the same bin index
      expect(priceToBinIndex(priceMin, priceStep, price + priceStep * 0.49)).toBe(binIdx);
    }

    const sparseColumn: Array<[number, number]> = [
      [12, 240_000],
      [48, 820_000],
    ];
    const decoded = sparseColumn.map(([binIdx, usd]) => ({
      price: binIndexToPrice(priceMin, priceStep, binIdx),
      usd,
    }));
    expect(decoded).toEqual([
      { price: 90_600, usd: 240_000 },
      { price: 92_400, usd: 820_000 },
    ]);
  });
});

describe('MockOrderflowProvider', () => {
  it('returns healthy capabilities with all 6 exchanges and mock quota', async () => {
    const anchor = 1_735_000_000;
    const provider = new MockOrderflowProvider({ anchorTimeSec: anchor });
    const caps = await provider.getCapabilities();

    expect(caps.status).toBe('ok');
    expect(caps.serverTime).toBe(anchor);
    expect(caps.supportedExchanges).toEqual([...ALL_ORDERFLOW_EXCHANGES]);
    expect(caps.exchangeHealth).toHaveLength(6);
    expect(caps.exchangeHealth.every((h) => h.online)).toBe(true);
    expect(caps.quota?.tier).toBe('mock');
  });

  it('produces deterministic orderbook heatmaps, liquidation maps, depth, and events', async () => {
    const anchor = 1_735_000_000;
    const bars = buildSampleBars(anchor - 40 * 300, 40, 94_000);

    const a = new MockOrderflowProvider({ anchorTimeSec: anchor });
    const b = new MockOrderflowProvider({ anchorTimeSec: anchor });
    a.setContextBars('BTC-USDT', bars);
    b.setContextBars('BTCUSDT', bars);

    const hmQuery = {
      symbol: 'BTCUSDT',
      interval: '5m' as const,
      from: bars[0].time,
      to: bars[bars.length - 1].time,
      minUsd: 10_000,
    };

    const [hmA, hmB, liqHmA, liqHmB, mapA, mapB, depthA, depthB, evA, evB] =
      await Promise.all([
        a.getOrderbookHeatmap(hmQuery),
        b.getOrderbookHeatmap(hmQuery),
        a.getLiquidationHeatmap({ ...hmQuery, window: '24h' }),
        b.getLiquidationHeatmap({ ...hmQuery, window: '24h' }),
        a.getLiquidationMap({ symbol: 'BTCUSDT', window: '24h' }),
        b.getLiquidationMap({ symbol: 'BTCUSDT', window: '24h' }),
        a.getOrderbookDepth({ symbol: 'BTCUSDT', marketType: 'perp' }),
        b.getOrderbookDepth({ symbol: 'BTCUSDT', marketType: 'perp' }),
        a.getLiquidationEvents({
          symbol: 'BTCUSDT',
          from: bars[0].time,
          to: bars[bars.length - 1].time,
          limit: 20,
        }),
        b.getLiquidationEvents({
          symbol: 'BTCUSDT',
          from: bars[0].time,
          to: bars[bars.length - 1].time,
          limit: 20,
        }),
      ]);

    expect(hmA).toEqual(hmB);
    expect(liqHmA).toEqual(liqHmB);
    expect(mapA).toEqual(mapB);
    expect(depthA).toEqual(depthB);
    expect(evA).toEqual(evB);
  });

  it('decays resting liquidity when a candle pierces through a resting liquidity band', async () => {
    const step = 300;
    const start = Math.floor(1_735_000_000 / step) * step;
    // Construct bars with a clear early swing high at 95_000, quiet range at 93_500..94_000,
    // then a sudden wick sweep up through 95_000 at bar 12.
    const bars: Bar[] = [];
    for (let i = 0; i < 16; i++) {
      const time = start + i * step;
      if (i === 2) {
        bars.push({ time, open: 94_000, high: 95_000, low: 93_800, close: 93_900, volume: 300 });
      } else if (i === 12) {
        // Sweep candle piercing right through 95_000
        bars.push({ time, open: 93_900, high: 95_400, low: 93_850, close: 93_950, volume: 900 });
      } else {
        bars.push({ time, open: 93_800, high: 94_100, low: 93_600, close: 93_900, volume: 180 });
      }
    }

    const provider = new MockOrderflowProvider({ anchorTimeSec: bars[bars.length - 1].time });
    provider.setContextBars('BTCUSDT', bars);

    const hm = await provider.getOrderbookHeatmap({
      symbol: 'BTCUSDT',
      interval: '5m',
      from: start,
      to: start + 15 * step,
      priceMin: 92_000,
      priceMax: 96_000,
      minUsd: 0,
    });

    expect(hm.binCount).toBeGreaterThanOrEqual(120);
    expect(hm.binCount).toBeLessThanOrEqual(160);
    expect(hm.columns.length).toBe(16);

    const targetBin = priceToBinIndex(hm.priceMin, hm.priceStep, 95_000);
    const beforeSweep = getBinValue(hm.columns[8].asks, targetBin);
    const atSweep = getBinValue(hm.columns[12].asks, targetBin);

    expect(beforeSweep).toBeGreaterThan(0);
    expect(atSweep).toBeLessThan(beforeSweep * 0.25);

    // Check p95Usd and maxUsd invariants
    const allValues: number[] = [];
    for (const col of hm.columns) {
      for (const [, usd] of col.bids) allValues.push(usd);
      for (const [, usd] of col.asks) allValues.push(usd);
    }
    const maxActual = Math.max(...allValues);
    expect(hm.maxUsd).toBe(maxActual);
    expect(hm.p95Usd).toBeLessThanOrEqual(hm.maxUsd);
    expect(hm.p95Usd).toBeGreaterThan(0);
  });

  it('caps heatmap columns for very large ranges and honors AbortSignal', async () => {
    const provider = new MockOrderflowProvider({ anchorTimeSec: 1_735_000_000 });
    const controller = new AbortController();
    controller.abort();

    await expect(
      provider.getOrderbookHeatmap(
        { symbol: 'ETHUSDT', interval: '1m', from: 1_734_900_000, to: 1_735_000_000 },
        controller.signal,
      ),
    ).rejects.toMatchObject({ name: 'AbortError' });

    await expect(
      provider.getLiquidationHeatmap(
        { symbol: 'ETHUSDT', interval: '1m', from: 1_734_900_000, to: 1_735_000_000 },
        controller.signal,
      ),
    ).rejects.toMatchObject({ name: 'AbortError' });

    await expect(
      provider.getLiquidationMap({ symbol: 'ETHUSDT', window: '24h' }, controller.signal),
    ).rejects.toMatchObject({ name: 'AbortError' });

    const largeMatrix = await provider.getOrderbookHeatmap({
      symbol: 'ETHUSDT',
      interval: '1m',
      from: 1_734_000_000,
      to: 1_735_000_000,
    });
    expect(largeMatrix.columns.length).toBeLessThanOrEqual(360);
    expect(largeMatrix.columns.length).toBeGreaterThan(0);
  });

  it('builds liquidation map with leverage tiers and monotonic cumulative curves', async () => {
    const provider = new MockOrderflowProvider({ anchorTimeSec: 1_735_000_000 });
    const map = await provider.getLiquidationMap({
      symbol: 'BTCUSDT',
      window: '24h',
    });

    expect(map.buckets.length).toBeGreaterThan(50);

    const below = map.buckets.filter((b) => b.price < map.currentPrice);
    const above = map.buckets.filter((b) => b.price > map.currentPrice);
    expect(below.length).toBeGreaterThan(0);
    expect(above.length).toBeGreaterThan(0);

    // Longs only below currentPrice, shorts only above currentPrice
    for (const b of below) {
      expect(b.shortUsd).toBe(0);
      const levSum =
        b.longByLeverage.x5 +
        b.longByLeverage.x10 +
        b.longByLeverage.x25 +
        b.longByLeverage.x50 +
        b.longByLeverage.x100;
      expect(b.longUsd).toBeCloseTo(levSum, 1);
    }
    for (const b of above) {
      expect(b.longUsd).toBe(0);
      const levSum =
        b.shortByLeverage.x5 +
        b.shortByLeverage.x10 +
        b.shortByLeverage.x25 +
        b.shortByLeverage.x50 +
        b.shortByLeverage.x100;
      expect(b.shortUsd).toBeCloseTo(levSum, 1);
    }

    // cumLongUsd increases monotonically moving downward from currentPrice
    for (let i = below.length - 2; i >= 0; i--) {
      expect(below[i].cumLongUsd).toBeGreaterThanOrEqual(below[i + 1].cumLongUsd);
    }
    expect(below[0].cumLongUsd).toBeCloseTo(map.totalLongUsd, 1);

    // cumShortUsd increases monotonically moving upward from currentPrice
    for (let i = 1; i < above.length; i++) {
      expect(above[i].cumShortUsd).toBeGreaterThanOrEqual(above[i - 1].cumShortUsd);
    }
    expect(above[above.length - 1].cumShortUsd).toBeCloseTo(map.totalShortUsd, 1);

    // Higher leverage (x100) concentrates closer to currentPrice than lower leverage (x5)
    const nearLong = below[below.length - 2];
    const farLong = below[2];
    expect(nearLong.longByLeverage.x100).toBeGreaterThan(farLong.longByLeverage.x100);
    expect(farLong.longByLeverage.x5).toBeGreaterThan(nearLong.longByLeverage.x5);
  });

  it('generates depth bands, exchange filters, walls, and liquidation events', async () => {
    const anchor = 1_735_000_000;
    const bars = buildSampleBars(anchor - 30 * 300, 30, 3240);
    const provider = new MockOrderflowProvider({ anchorTimeSec: anchor });
    provider.setContextBars('ETHUSDT', bars);

    const depthAll = await provider.getOrderbookDepth({
      symbol: 'ETHUSDT',
      marketType: 'perp',
    });
    expect(depthAll.bands.map((b) => b.pct)).toEqual([0.5, 1, 2, 5]);
    expect(depthAll.byExchange).toHaveLength(6);
    for (let i = 1; i < depthAll.bands.length; i++) {
      expect(depthAll.bands[i].bidUsd).toBeGreaterThan(depthAll.bands[i - 1].bidUsd);
      expect(depthAll.bands[i].askUsd).toBeGreaterThan(depthAll.bands[i - 1].askUsd);
      expect(Math.abs(depthAll.bands[i].imbalance)).toBeLessThanOrEqual(1);
    }
    expect(depthAll.walls.length).toBeGreaterThan(0);

    const depthFiltered = await provider.getOrderbookDepth({
      symbol: 'ETHUSDT',
      marketType: 'perp',
      exchanges: ['binance', 'okx'],
      minUsd: 50_000,
    });
    expect(depthFiltered.exchanges).toEqual(['binance', 'okx']);
    expect(depthFiltered.byExchange.map((e) => e.exchange)).toEqual(['binance', 'okx']);
    expect(depthFiltered.walls.every((w) => w.usd >= 50_000)).toBe(true);
    expect(
      depthFiltered.walls.every((w) => w.exchange === 'binance' || w.exchange === 'okx'),
    ).toBe(true);

    const events = await provider.getLiquidationEvents({
      symbol: 'ETHUSDT',
      from: bars[0].time,
      to: bars[bars.length - 1].time,
      exchanges: ['bybit'],
      minUsd: 25_000,
      limit: 5,
    });
    expect(events.length).toBeLessThanOrEqual(5);
    expect(events.length).toBeGreaterThan(0);
    for (let i = 0; i < events.length; i++) {
      expect(events[i].exchange).toBe('bybit');
      expect(events[i].usd).toBeGreaterThanOrEqual(25_000);
      if (i > 0) {
        expect(events[i].time).toBeLessThanOrEqual(events[i - 1].time);
      }
    }
  });

  it('emits live stream messages on interval and stops cleanly on unsubscribe', async () => {
    vi.useFakeTimers();
    const provider = new MockOrderflowProvider({
      anchorTimeSec: 1_735_000_000,
      streamIntervalMs: 100,
    });

    const received: OrderflowWsMessage[] = [];
    const unsubscribe = provider.subscribeStream(
      [
        { channel: 'ob_depth', symbol: 'BTCUSDT', marketType: 'perp' },
        { channel: 'ob_heatmap_col', symbol: 'BTCUSDT', interval: '1m' },
        { channel: 'liq_heatmap_col', symbol: 'BTCUSDT', interval: '1m', window: '24h' },
        { channel: 'liq_event', symbol: 'BTCUSDT' },
      ],
      (msg) => received.push(msg),
    );

    await vi.advanceTimersByTimeAsync(250);
    const types = new Set(received.map((m) => m.type));
    expect(types.has('ob_depth')).toBe(true);
    expect(types.has('ob_heatmap_col')).toBe(true);
    expect(types.has('liq_heatmap_col')).toBe(true);
    expect(types.has('liq_event')).toBe(true);

    const countBeforeStop = received.length;
    unsubscribe();
    await vi.advanceTimersByTimeAsync(500);
    expect(received.length).toBe(countBeforeStop);
  });
});

describe('TradiyaCloudOrderflowProvider', () => {
  it('validates baseUrl, attaches X-API-Key, and builds all 6 REST endpoint URLs', async () => {
    const emptyProvider = new TradiyaCloudOrderflowProvider({ baseUrl: '' });
    await expect(emptyProvider.getCapabilities()).rejects.toBeInstanceOf(DatafeedError);

    const calls: Array<{ url: string; headers: HeadersInit | undefined }> = [];
    const mockFetch: typeof fetch = vi.fn(async (input, init) => {
      calls.push({ url: String(input), headers: init?.headers });
      return new Response(JSON.stringify({ ok: true }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    });

    const provider = new TradiyaCloudOrderflowProvider({
      baseUrl: 'https://api.example.invalid///',
      apiKey: 'secret-key-123',
      fetchFn: mockFetch,
      debounceMs: 0,
    });

    await provider.getCapabilities();
    await provider.getOrderbookDepth({
      symbol: 'BTC/USDT',
      marketType: 'perp',
      exchanges: ['binance', 'bybit'],
      minUsd: 50_000,
    });
    await provider.getOrderbookHeatmap({
      symbol: 'BTCUSDT',
      interval: '5m',
      from: 1000,
      to: 2000,
      priceMin: 90_000,
      priceMax: 95_000,
      marketType: 'all',
      exchanges: ['okx'],
      minUsd: 10_000,
    });
    await provider.getLiquidationMap({
      symbol: 'ETHUSDT',
      window: '7d',
      exchanges: ['binance'],
      priceMin: 3000,
      priceMax: 3500,
    });
    await provider.getLiquidationHeatmap({
      symbol: 'SOLUSDT',
      interval: '15m',
      from: 3000,
      to: 6000,
      window: '24h',
      minUsd: 25_000,
    });
    await provider.getLiquidationEvents({
      symbol: 'BTCUSDT',
      from: 100,
      to: 200,
      exchanges: ['gate'],
      minUsd: 100_000,
      limit: 50,
    });

    expect(calls).toHaveLength(6);
    for (const c of calls) {
      expect((c.headers as Record<string, string>)['X-API-Key']).toBe('secret-key-123');
    }

    expect(calls[0].url).toBe('https://api.example.invalid/api/v1/meta/capabilities');
    expect(calls[1].url).toBe(
      'https://api.example.invalid/api/v1/orderbook/depth?symbol=BTCUSDT&market_type=perp&exchanges=binance%2Cbybit&min_usd=50000',
    );
    expect(calls[2].url).toBe(
      'https://api.example.invalid/api/v1/orderbook/heatmap?symbol=BTCUSDT&interval=5m&from=1000&to=2000&price_min=90000&price_max=95000&market_type=all&exchanges=okx&min_usd=10000',
    );
    expect(calls[3].url).toBe(
      'https://api.example.invalid/api/v1/liquidation/map?symbol=ETHUSDT&window=7d&exchanges=binance&price_min=3000&price_max=3500',
    );
    expect(calls[4].url).toBe(
      'https://api.example.invalid/api/v1/liquidation/heatmap?symbol=SOLUSDT&interval=15m&from=3000&to=6000&window=24h&min_usd=25000',
    );
    expect(calls[5].url).toBe(
      'https://api.example.invalid/api/v1/liquidation/events?symbol=BTCUSDT&from=100&to=200&exchanges=gate&min_usd=100000&limit=50',
    );

    // setCredentials clears key when omitted and updates baseUrl
    provider.setCredentials('https://other.example.invalid/');
    await provider.getCapabilities();
    expect(calls[6].url).toBe('https://other.example.invalid/api/v1/meta/capabilities');
    expect((calls[6].headers as Record<string, string>)['X-API-Key']).toBeUndefined();
  });

  it('uses an LRU-8 cache for viewport heatmap and liquidation map queries', async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      return new Response(JSON.stringify({ url: String(input) }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    });

    const provider = new TradiyaCloudOrderflowProvider({
      baseUrl: 'https://api.example.invalid',
      fetchFn: fetchMock as unknown as typeof fetch,
      debounceMs: 0,
      cacheSize: 8,
    });

    // Populate 8 entries: q1..q8
    for (let i = 1; i <= 8; i++) {
      await provider.getOrderbookHeatmap({
        symbol: 'BTCUSDT',
        interval: '5m',
        from: i * 100,
        to: i * 100 + 300,
      });
    }
    expect(fetchMock).toHaveBeenCalledTimes(8);

    // Access q1 -> cache hit + refreshes q1 recency so q2 becomes LRU
    await provider.getOrderbookHeatmap({
      symbol: 'BTCUSDT',
      interval: '5m',
      from: 100,
      to: 400,
    });
    expect(fetchMock).toHaveBeenCalledTimes(8);

    // Insert q9 -> evicts q2
    await provider.getOrderbookHeatmap({
      symbol: 'BTCUSDT',
      interval: '5m',
      from: 900,
      to: 1200,
    });
    expect(fetchMock).toHaveBeenCalledTimes(9);

    // q1 should still be cached
    await provider.getOrderbookHeatmap({
      symbol: 'BTCUSDT',
      interval: '5m',
      from: 100,
      to: 400,
    });
    expect(fetchMock).toHaveBeenCalledTimes(9);

    // q2 was evicted and must refetch
    await provider.getOrderbookHeatmap({
      symbol: 'BTCUSDT',
      interval: '5m',
      from: 200,
      to: 500,
    });
    expect(fetchMock).toHaveBeenCalledTimes(10);
  });

  it('debounces rapid viewport queries and aborts superseded or caller-aborted requests', async () => {
    vi.useFakeTimers();

    const fetchSignals: Array<{ url: string; aborted: boolean }> = [];
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const record = { url, aborted: false };
      fetchSignals.push(record);
      init?.signal?.addEventListener('abort', () => {
        record.aborted = true;
      });
      return new Response(
        JSON.stringify({
          ok: true,
          data: {
            symbol: 'BTCUSDT',
            marketType: 'perp',
            interval: '5m',
            priceMin: 90_000,
            priceStep: 100,
            numPriceBins: 50,
            p95Usd: 100_000,
            maxUsd: 200_000,
            columns: [{ ts: 200, bids: [[1, 50_000]], asks: [] }],
          },
        }),
        {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        },
      );
    });

    const provider = new TradiyaCloudOrderflowProvider({
      baseUrl: 'https://api.example.invalid',
      fetchFn: fetchMock as unknown as typeof fetch,
      debounceMs: 150,
    });

    // Fire 2 rapid queries: first should reject with AbortError before hitting fetch
    const p1 = provider.getOrderbookHeatmap({
      symbol: 'BTCUSDT',
      interval: '5m',
      from: 100,
      to: 400,
    });
    const p2 = provider.getOrderbookHeatmap({
      symbol: 'BTCUSDT',
      interval: '5m',
      from: 200,
      to: 500,
    });

    await expect(p1).rejects.toMatchObject({ name: 'AbortError' });
    expect(fetchMock).toHaveBeenCalledTimes(0);

    await vi.advanceTimersByTimeAsync(150);
    await expect(p2).resolves.toMatchObject({
      symbol: 'BTCUSDT',
      binCount: 50,
      columns: [{ time: 200, bids: [[1, 50_000]], asks: [] }],
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchSignals[0].url).toContain('from=200&to=500');

    // Caller AbortSignal cancels during debounce window
    const callerController = new AbortController();
    const p3 = provider.getLiquidationMap(
      { symbol: 'BTCUSDT', window: '24h' },
      callerController.signal,
    );
    callerController.abort();
    await expect(p3).rejects.toMatchObject({ name: 'AbortError' });
    await vi.advanceTimersByTimeAsync(200);
    expect(fetchMock).toHaveBeenCalledTimes(1);

    // When debounceMs=0 and fetch is in-flight, a superseding request aborts the previous signal
    const slowProvider = new TradiyaCloudOrderflowProvider({
      baseUrl: 'https://api.example.invalid',
      debounceMs: 0,
      fetchFn: vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        const record = { url, aborted: false };
        fetchSignals.push(record);
        return new Promise<Response>((resolve, reject) => {
          init?.signal?.addEventListener('abort', () => {
            record.aborted = true;
            reject(new DOMException('Aborted', 'AbortError'));
          });
          setTimeout(() => {
            resolve(
              new Response(
                JSON.stringify({
                  ok: true,
                  data: {
                    symbol: 'BTCUSDT',
                    window: '24h',
                    interval: '1m',
                    priceMin: 90_000,
                    priceStep: 100,
                    numPriceBins: 20,
                    p95Usd: 100_000,
                    maxUsd: 200_000,
                    columns: [{ ts: 30, longLiq: [[2, 80_000]], shortLiq: [] }],
                  },
                }),
                {
                  status: 200,
                  headers: { 'Content-Type': 'application/json' },
                },
              ),
            );
          }, 100);
        });
      }) as unknown as typeof fetch,
    });

    const slow1 = slowProvider.getLiquidationHeatmap({
      symbol: 'BTCUSDT',
      interval: '1m',
      from: 10,
      to: 20,
    });
    const slow2 = slowProvider.getLiquidationHeatmap({
      symbol: 'BTCUSDT',
      interval: '1m',
      from: 30,
      to: 40,
    });

    await expect(slow1).rejects.toMatchObject({ name: 'AbortError' });
    expect(fetchSignals[1].aborted).toBe(true);
    await vi.advanceTimersByTimeAsync(100);
    await expect(slow2).resolves.toMatchObject({
      symbol: 'BTCUSDT',
      from: 30,
      to: 30,
      columns: [{ time: 30, longCells: [[2, 80_000]], shortCells: [] }],
    });
  });

  it('connects WebSocket stream, sends subscribe/ping/unsubscribe, dispatches messages, and disposes cleanly', async () => {
    vi.useFakeTimers();

    const sockets: Array<{
      url: string;
      sent: string[];
      closed: boolean;
      instance: WebSocketLike;
    }> = [];

    const wsFactory = (url: string): WebSocketLike => {
      const state = {
        url,
        sent: [] as string[],
        closed: false,
        readyState: 0,
      };
      const ws: WebSocketLike = {
        get readyState() {
          return state.readyState;
        },
        onopen: null,
        onmessage: null,
        onerror: null,
        onclose: null,
        send(data: string) {
          state.sent.push(data);
        },
        close() {
          state.closed = true;
          state.readyState = 3;
        },
      };
      sockets.push({ url, sent: state.sent, closed: false, instance: ws });
      // Update closed reference dynamically via getter/object
      sockets[sockets.length - 1] = {
        get url() {
          return state.url;
        },
        get sent() {
          return state.sent;
        },
        get closed() {
          return state.closed;
        },
        instance: ws,
      };

      setTimeout(() => {
        state.readyState = 1;
        ws.onopen?.({});
      }, 10);

      return ws;
    };

    const provider = new TradiyaCloudOrderflowProvider({
      baseUrl: 'https://cloud.example.invalid/',
      apiKey: 'ws-key-99',
      wsFactory,
      pingIntervalMs: 1000,
    });

    const messages: OrderflowWsMessage[] = [];
    const subs = [{ channel: 'ob_depth' as const, symbol: 'BTCUSDT', marketType: 'perp' as const }];
    const disposeStream = provider.subscribeStream(subs, (msg) => messages.push(msg));

    expect(sockets).toHaveLength(1);
    expect(sockets[0].url).toBe('wss://cloud.example.invalid/ws/v1/stream?api_key=ws-key-99');

    // Trigger open
    await vi.advanceTimersByTimeAsync(10);
    expect(JSON.parse(sockets[0].sent[0])).toEqual({
      type: 'subscribe',
      subscriptions: subs,
    });

    // Advance 1s -> keepalive ping
    await vi.advanceTimersByTimeAsync(1000);
    expect(JSON.parse(sockets[0].sent[1])).toMatchObject({ type: 'ping' });

    // Deliver valid and invalid frames
    sockets[0].instance.onmessage?.({ data: 'not-json' });
    sockets[0].instance.onmessage?.({ data: JSON.stringify({ type: 'unknown' }) });
    sockets[0].instance.onmessage?.({ data: JSON.stringify({ type: 'pong', ts: 12345 }) });
    sockets[0].instance.onmessage?.({
      data: JSON.stringify({
        type: 'liq_event',
        symbol: 'BTCUSDT',
        data: {
          id: 'e1',
          symbol: 'BTCUSDT',
          exchange: 'binance',
          side: 'long',
          price: 94000,
          usd: 150000,
          time: 1735000000,
        },
      }),
    });

    expect(messages).toHaveLength(2);
    expect(messages[0]).toEqual({ type: 'pong', ts: 12345 });
    expect(messages[1].type).toBe('liq_event');

    // Dispose sends unsubscribe, clears ping timer, and closes socket
    disposeStream();
    expect(sockets[0].closed).toBe(true);
    expect(JSON.parse(sockets[0].sent[sockets[0].sent.length - 1])).toEqual({
      type: 'unsubscribe',
      subscriptions: subs,
    });

    const sentCountAfterDispose = sockets[0].sent.length;
    await vi.advanceTimersByTimeAsync(3000);
    expect(sockets[0].sent.length).toBe(sentCountAfterDispose);
  });

  it('normalizes TradiyaBackend { ok, data, meta } envelopes across all 6 REST endpoints and handles API errors', async () => {
    const fetchMock: typeof fetch = vi.fn(async (input) => {
      const url = String(input);
      if (url.endsWith('/api/v1/meta/capabilities')) {
        return new Response(
          JSON.stringify({
            ok: true,
            data: {
              serverVersion: '0.1.0',
              tier: 'free',
              limits: {
                maxHistoryDays: 14,
                minHeatmapInterval: '5m',
                restRpm: 120,
                wsMaxConnections: 5,
              },
              exchanges: [
                { id: 'binance', status: 'online', latencyMs: 20 },
                { id: 'okx', status: 'degraded', latencyMs: 0 },
              ],
              symbols: [
                { symbol: 'BTCUSDT', baseAsset: 'BTC', quoteAsset: 'USDT' },
                { symbol: 'ETHUSDT', baseAsset: 'ETH', quoteAsset: 'USDT' },
              ],
            },
            meta: { serverTime: 1797598000, tier: 'free' },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      if (url.includes('/api/v1/orderbook/depth')) {
        return new Response(
          JSON.stringify({
            ok: true,
            data: {
              symbol: 'BTCUSDT',
              marketType: 'perp',
              ts: 1797598107,
              midPrice: 44487.65,
              priceStep: 20,
              stats: {
                band05Pct: { bidUsd: 600, askUsd: 400, imbalance: 0.2 },
                band1Pct: { bidUsd: 1200, askUsd: 800, imbalance: 0.2 },
              },
              exchangeBreakdown: [
                { exchange: 'binance', bid1PctUsd: 900, ask1PctUsd: 600 },
                { exchange: 'bybit', bid1PctUsd: 300, ask1PctUsd: 200 },
              ],
              walls: [
                {
                  side: 'ask',
                  price: 45020,
                  usd: 20_000_000,
                  distancePct: 1.2,
                  durationSec: 293,
                  dominantExchange: 'binance',
                },
              ],
            },
            meta: {
              serverTime: 1797598107,
              exchangesIncluded: ['binance', 'bybit'],
            },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      if (url.includes('/api/v1/orderbook/heatmap')) {
        return new Response(
          JSON.stringify({
            ok: true,
            data: {
              symbol: 'BTCUSDT',
              marketType: 'perp',
              interval: '5m',
              priceMin: 37780,
              priceStep: 80,
              numPriceBins: 169,
              p95Usd: 22_000_000,
              maxUsd: 49_000_000,
              columns: [{ ts: 1797594300, midPrice: 44497, bids: [[10, 500_000]], asks: [[90, 900_000]] }],
            },
            meta: { exchangesIncluded: ['binance', 'bybit'] },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      if (url.includes('/api/v1/liquidation/map')) {
        return new Response(
          JSON.stringify({
            ok: true,
            data: {
              symbol: 'BTCUSDT',
              window: '24h',
              ts: 1797598087,
              currentPrice: 44486.1,
              priceStep: 20,
              totalLongLiqUsd: 1_400_000,
              totalShortLiqUsd: 700_000,
              buckets: [
                {
                  price: 40260,
                  longTotalUsd: 200_000,
                  shortTotalUsd: 0,
                  byLeverage: { x5: 0, x10: 200_000, x25: 0, x50: 0, x100: 0 },
                },
                {
                  price: 48660,
                  longTotalUsd: 0,
                  shortTotalUsd: 150_000,
                  byLeverage: { x5: 0, x10: 0, x25: 150_000, x50: 0, x100: 0 },
                },
              ],
              cumulativeLong: [[40260, 1_200_000]],
              cumulativeShort: [[48660, 600_000]],
            },
            meta: { exchangesIncluded: ['binance'] },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      if (url.includes('/api/v1/liquidation/heatmap')) {
        return new Response(
          JSON.stringify({
            ok: true,
            data: {
              symbol: 'BTCUSDT',
              window: '24h',
              interval: '5m',
              priceMin: 35700,
              priceStep: 100,
              numPriceBins: 176,
              p95Usd: 330_000_000,
              maxUsd: 550_000_000,
              columns: [{ ts: 1797594300, longLiq: [[45, 190_000_000]], shortLiq: [[90, 104_000_000]] }],
            },
            meta: { exchangesIncluded: ['binance'] },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      if (url.includes('/api/v1/liquidation/events')) {
        return new Response(
          JSON.stringify({
            ok: true,
            data: {
              events: [
                {
                  eventId: 'gate-BTCUSDT-1',
                  ts: 1797597176,
                  tsMs: 1797597176532,
                  exchange: 'gate',
                  symbol: 'BTCUSDT',
                  side: 'short',
                  price: 44277.5,
                  qtyBase: 0.0238,
                  qtyUsd: 1053.8,
                },
              ],
            },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      return new Response(
        JSON.stringify({ ok: false, error: { code: 'NOT_FOUND', message: 'missing' } }),
        { status: 404, headers: { 'Content-Type': 'application/json' } },
      );
    });

    const provider = new TradiyaCloudOrderflowProvider({
      baseUrl: 'https://tradiya.rtc.ovh',
      apiKey: 'test-key',
      fetchFn: fetchMock,
      debounceMs: 0,
    });

    const caps = await provider.getCapabilities();
    expect(caps.version).toBe('0.1.0');
    expect(caps.status).toBe('degraded');
    expect(caps.serverTime).toBe(1797598000);
    expect(caps.supportedExchanges).toEqual(['binance', 'okx']);
    expect(caps.exchangeHealth).toEqual([
      {
        exchange: 'binance',
        online: true,
        marketTypes: ['perp'],
        latencyMs: 20,
        lastUpdateTs: undefined,
        message: undefined,
      },
      {
        exchange: 'okx',
        online: false,
        marketTypes: ['perp'],
        latencyMs: 0,
        lastUpdateTs: undefined,
        message: 'degraded',
      },
    ]);
    expect(caps.supportedSymbols).toEqual(['BTCUSDT', 'ETHUSDT']);
    expect(caps.supportedIntervals).toEqual(['5m', '15m', '1h']);
    expect(caps.quota).toEqual({
      tier: 'free',
      maxHistoryDays: 14,
      rpmLimit: 120,
      maxConcurrentStreams: 5,
    });

    const depth = await provider.getOrderbookDepth({ symbol: 'BTCUSDT', marketType: 'perp' });
    expect(depth.timestamp).toBe(1797598107);
    expect(depth.bands).toHaveLength(2);
    expect(depth.bands[0]).toEqual({ pct: 0.5, bidUsd: 600, askUsd: 400, imbalance: 0.2 });
    expect(depth.byExchange).toHaveLength(2);
    expect(depth.byExchange[0].sharePct).toBeCloseTo(75, 4);
    expect(depth.walls[0]).toMatchObject({
      side: 'ask',
      price: 45020,
      usd: 20_000_000,
      exchange: 'binance',
      persistenceSec: 293,
    });

    const obHm = await provider.getOrderbookHeatmap({
      symbol: 'BTCUSDT',
      interval: '5m',
      from: 1797590000,
      to: 1797595000,
    });
    expect(obHm.binCount).toBe(169);
    expect(obHm.priceMax).toBe(37780 + 169 * 80);
    expect(obHm.columns).toEqual([
      { time: 1797594300, bids: [[10, 500_000]], asks: [[90, 900_000]] },
    ]);

    const liqMap = await provider.getLiquidationMap({ symbol: 'BTCUSDT', window: '24h' });
    expect(liqMap.timestamp).toBe(1797598087);
    expect(liqMap.totalLongUsd).toBe(1_400_000);
    expect(liqMap.totalShortUsd).toBe(700_000);
    expect(liqMap.buckets[0]).toMatchObject({
      price: 40260,
      longUsd: 200_000,
      shortUsd: 0,
      cumLongUsd: 1_200_000,
      longByLeverage: { x5: 0, x10: 200_000, x25: 0, x50: 0, x100: 0 },
      shortByLeverage: { x5: 0, x10: 0, x25: 0, x50: 0, x100: 0 },
    });
    expect(liqMap.buckets[1]).toMatchObject({
      price: 48660,
      longUsd: 0,
      shortUsd: 150_000,
      cumShortUsd: 600_000,
      shortByLeverage: { x5: 0, x10: 0, x25: 150_000, x50: 0, x100: 0 },
    });

    const liqHm = await provider.getLiquidationHeatmap({
      symbol: 'BTCUSDT',
      interval: '5m',
      from: 1797590000,
      to: 1797595000,
      window: '24h',
    });
    expect(liqHm.binCount).toBe(176);
    expect(liqHm.columns).toEqual([
      { time: 1797594300, longCells: [[45, 190_000_000]], shortCells: [[90, 104_000_000]] },
    ]);

    const events = await provider.getLiquidationEvents({ symbol: 'BTCUSDT' });
    expect(events).toEqual([
      {
        id: 'gate-BTCUSDT-1',
        symbol: 'BTCUSDT',
        exchange: 'gate',
        side: 'short',
        price: 44277.5,
        usd: 1053.8,
        quantity: 0.0238,
        time: 1797597176,
      },
    ]);

    // API error handling (401 / ok:false)
    const errProvider = new TradiyaCloudOrderflowProvider({
      baseUrl: 'https://tradiya.rtc.ovh',
      debounceMs: 0,
      fetchFn: vi.fn(async () =>
        new Response(
          JSON.stringify({ ok: false, error: { code: 'UNAUTHORIZED', message: 'invalid API key' } }),
          { status: 401, statusText: 'Unauthorized', headers: { 'Content-Type': 'application/json' } },
        ),
      ) as unknown as typeof fetch,
    });
    await expect(errProvider.getCapabilities()).rejects.toThrow('[UNAUTHORIZED] invalid API key');

    const okFalseProvider = new TradiyaCloudOrderflowProvider({
      baseUrl: 'https://tradiya.rtc.ovh',
      debounceMs: 0,
      fetchFn: vi.fn(async () =>
        new Response(
          JSON.stringify({ ok: false, error: { code: 'RATE_LIMITED', message: 'slow down' } }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        ),
      ) as unknown as typeof fetch,
    });
    await expect(okFalseProvider.getCapabilities()).rejects.toThrow('[RATE_LIMITED] slow down');
  });

  it('normalizes TradiyaBackend-style WebSocket frames (ts, longLiq/shortLiq, qtyUsd, stats)', async () => {
    vi.useFakeTimers();

    let instance: WebSocketLike | null = null;
    const wsFactory = (url: string): WebSocketLike => {
      let readyState = 1;
      const ws: WebSocketLike = {
        get readyState() {
          return readyState;
        },
        onopen: null,
        onmessage: null,
        onerror: null,
        onclose: null,
        send() {},
        close() {
          readyState = 3;
        },
      };
      instance = ws;
      setTimeout(() => ws.onopen?.({}), 5);
      void url;
      return ws;
    };

    const provider = new TradiyaCloudOrderflowProvider({
      baseUrl: 'https://tradiya.rtc.ovh',
      wsFactory,
    });

    const received: OrderflowWsMessage[] = [];
    const unsub = provider.subscribeStream(
      [{ channel: 'ob_depth', symbol: 'BTCUSDT', marketType: 'perp' }],
      (msg) => received.push(msg),
    );
    await vi.advanceTimersByTimeAsync(5);

    instance!.onmessage?.({
      data: JSON.stringify({
        type: 'liq_heatmap_col',
        symbol: 'BTCUSDT',
        interval: '5m',
        priceMin: 35700,
        priceStep: 100,
        numPriceBins: 176,
        column: { ts: 1797595000, longLiq: [[10, 50_000]], shortLiq: [[80, 75_000]] },
      }),
    });

    instance!.onmessage?.({
      data: JSON.stringify({
        type: 'liq_event',
        symbol: 'BTCUSDT',
        data: {
          eventId: 'ev-99',
          ts: 1797595001,
          exchange: 'gate',
          symbol: 'BTCUSDT',
          side: 'long',
          price: 44400,
          qtyUsd: 120_000,
        },
      }),
    });

    expect(received).toHaveLength(2);
    expect(received[0]).toEqual({
      type: 'liq_heatmap_col',
      symbol: 'BTCUSDT',
      interval: '5m',
      window: undefined,
      priceMin: 35700,
      priceStep: 100,
      binCount: 176,
      column: { time: 1797595000, longCells: [[10, 50_000]], shortCells: [[80, 75_000]] },
    });
    expect(received[1]).toEqual({
      type: 'liq_event',
      symbol: 'BTCUSDT',
      data: {
        id: 'ev-99',
        symbol: 'BTCUSDT',
        exchange: 'gate',
        side: 'long',
        price: 44400,
        usd: 120_000,
        quantity: undefined,
        time: 1797595001,
      },
    });
    unsub();
  });

  it('preserves priceStep, bids, asks in normalizeOrderbookDepth and passes levels/max_price_bins when provided', async () => {
    const urls: string[] = [];
    const fetchMock: typeof fetch = vi.fn(async (input) => {
      urls.push(String(input));
      if (String(input).includes('/orderbook/depth')) {
        return new Response(
          JSON.stringify({
            ok: true,
            data: {
              symbol: 'BTCUSDT',
              marketType: 'perp',
              midPrice: 60_000,
              priceStep: 25,
              bands: [],
              byExchange: [],
              walls: [],
              bids: [
                [59_975, 450_000],
                { price: 59_950, notionalUsd: 800_000 },
              ],
              asks: [[60_025, 520_000]],
            },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      return new Response(JSON.stringify({ ok: true, data: { columns: [] } }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    });

    const provider = new TradiyaCloudOrderflowProvider({
      baseUrl: 'https://api.example.invalid',
      fetchFn: fetchMock,
      debounceMs: 0,
    });

    const depth = await provider.getOrderbookDepth({
      symbol: 'BTCUSDT',
      marketType: 'perp',
      levels: 80,
    });
    expect(urls[0]).toContain('levels=80');
    expect(depth.priceStep).toBe(25);
    expect(depth.bids).toEqual([
      [59_975, 450_000],
      [59_950, 800_000],
    ]);
    expect(depth.asks).toEqual([[60_025, 520_000]]);

    await provider.getOrderbookHeatmap({
      symbol: 'BTCUSDT',
      interval: '5m',
      from: 1000,
      to: 2000,
      maxPriceBins: 600,
    });
    expect(urls[1]).toContain('max_price_bins=600');

    const mock = new MockOrderflowProvider({ anchorTimeSec: 1_735_000_000 });
    const mockDepth = await mock.getOrderbookDepth({
      symbol: 'BTCUSDT',
      marketType: 'perp',
      levels: 30,
    });
    expect(mockDepth.priceStep).toBeGreaterThan(0);
    expect(mockDepth.bids).toHaveLength(30);
    expect(mockDepth.asks).toHaveLength(30);
    expect(mockDepth.bids!.every(([p, u]) => p < mockDepth.midPrice && u > 0)).toBe(true);
    expect(mockDepth.asks!.every(([p, u]) => p > mockDepth.midPrice && u > 0)).toBe(true);
  });
});
