import { describe, expect, it, vi, afterEach } from 'vitest';
import {
  formatQualifiedSymbol,
  getDisplayTicker,
  parseQualifiedSymbol,
  type Bar,
} from '@tradiya/shared';
import {
  BUILTIN_SYMBOLS,
  TRADFI_SYMBOLS,
  BinanceDatafeed,
  BitgetDatafeed,
  BybitDatafeed,
  GateDatafeed,
  HybridDatafeed,
  MockDatafeed,
  OkxDatafeed,
  ReplayDatafeedProxy,
  classifySymbolAsset,
  fromGatePair,
  fromOkxBar,
  fromOkxInstId,
  normalizeSymbolInput,
  searchBuiltinSymbols,
  toGatePair,
  toOkxBar,
  toOkxInstId,
} from '../src/index';

afterEach(() => {
  vi.useRealTimers();
});

describe('symbols catalog', () => {
  it('contains all 12 built-in crypto symbols with valid scales', () => {
    const expected = [
      'BTCUSDT',
      'ETHUSDT',
      'SOLUSDT',
      'BNBUSDT',
      'XRPUSDT',
      'DOGEUSDT',
      'ADAUSDT',
      'AVAXUSDT',
      'LINKUSDT',
      'DOTUSDT',
      'SUIUSDT',
      'TONUSDT',
    ];
    expect(BUILTIN_SYMBOLS).toHaveLength(12);
    expect(BUILTIN_SYMBOLS.map((s) => s.symbol)).toEqual(expected);

    for (const s of BUILTIN_SYMBOLS) {
      expect(s.pricescale).toBeGreaterThanOrEqual(100);
      expect(s.minMove).toBe(1);
      expect(s.baseAsset).toBeTruthy();
      expect(s.quoteAsset).toBe('USDT');
      expect(s.basePrice).toBeGreaterThan(0);
    }
  });

  it('includes TradFi metals, commodities, stocks, indices, and forex with keyword search', () => {
    expect(TRADFI_SYMBOLS.length).toBeGreaterThanOrEqual(25);
    expect(classifySymbolAsset('XAU', 'XAUUSDT')).toEqual({ category: 'metal', tradfi: true });
    expect(classifySymbolAsset('CL', 'CLUSDT')).toEqual({ category: 'commodity', tradfi: true });
    expect(classifySymbolAsset('TSLA', 'TSLAUSDT')).toEqual({ category: 'stock', tradfi: true });
    expect(classifySymbolAsset('SPY', 'SPYUSDT')).toEqual({ category: 'index', tradfi: true });
    expect(classifySymbolAsset('EUR', 'EURUSDT')).toEqual({ category: 'forex', tradfi: true });
    expect(classifySymbolAsset('NVDA', 'NVDAUSDT', { contractType: 'TRADIFI_PERPETUAL' })).toEqual({
      category: 'stock',
      tradfi: true,
    });
    expect(classifySymbolAsset('XAU', 'XAUUSDT', { instCategory: '4' })).toEqual({
      category: 'metal',
      tradfi: true,
    });

    const goldMatches = searchBuiltinSymbols('黄金');
    expect(goldMatches.some((s) => s.symbol === 'XAUUSDT')).toBe(true);
    const teslaMatches = searchBuiltinSymbols('特斯拉');
    expect(teslaMatches.some((s) => s.symbol === 'TSLAUSDT')).toBe(true);
    const oilMatches = searchBuiltinSymbols('原油');
    expect(oilMatches.some((s) => s.symbol === 'CLUSDT')).toBe(true);
  });
});

describe('MockDatafeed', () => {
  it('generates deterministic identical OHLCV bars for the same symbol, interval, and anchor', async () => {
    const anchor = 1_735_000_000;
    const feedA = new MockDatafeed({ anchorTimeSec: anchor });
    const feedB = new MockDatafeed({ anchorTimeSec: anchor });

    const resA = await feedA.getHistory({ symbol: 'BTCUSDT', interval: '1h', limit: 200 });
    const resB = await feedB.getHistory({ symbol: 'BTCUSDT', interval: '1h', limit: 200 });

    expect(resA.bars).toHaveLength(200);
    expect(resA.bars).toEqual(resB.bars);
  });

  it('supports full 50,000-bar backward pagination with chronological sorting and noMoreData', async () => {
    const anchor = 1_735_000_000;
    const feed = new MockDatafeed({ anchorTimeSec: anchor });
    const step = 3600; // 1h
    const pageSize = 5000;

    let totalCollected: Bar[] = [];
    let to: number | undefined = undefined;
    let pages = 0;

    while (true) {
      const res = await feed.getHistory({
        symbol: 'ETHUSDT',
        interval: '1h',
        to,
        limit: pageSize,
      });
      pages += 1;

      if (res.bars.length > 0) {
        // Every bar aligned to UTC 1h boundary & strictly ascending
        for (let i = 0; i < res.bars.length; i++) {
          const b = res.bars[i];
          expect(b.time % step).toBe(0);
          expect(b.high).toBeGreaterThanOrEqual(Math.max(b.open, b.close));
          expect(b.low).toBeLessThanOrEqual(Math.min(b.open, b.close));
          expect(b.low).toBeGreaterThan(0);
          expect(b.volume).toBeGreaterThan(0);
          if (i > 0) {
            expect(b.time).toBeGreaterThan(res.bars[i - 1].time);
            expect(b.time - res.bars[i - 1].time).toBe(step);
          }
        }

        if (totalCollected.length > 0) {
          // Next older chunk connects seamlessly to previous oldest bar
          expect(res.bars[res.bars.length - 1].time).toBe(totalCollected[0].time - step);
        }

        totalCollected = [...res.bars, ...totalCollected];
        to = res.bars[0].time - 1;
      }

      if (res.noMoreData) {
        break;
      }
      expect(pages).toBeLessThan(20);
    }

    expect(pages).toBe(10);
    expect(totalCollected).toHaveLength(50_000);

    // Asking before the earliest bar returns empty + noMoreData: true
    const pastEnd = await feed.getHistory({
      symbol: 'ETHUSDT',
      interval: '1h',
      to: totalCollected[0].time - 1,
      limit: 500,
    });
    expect(pastEnd.bars).toEqual([]);
    expect(pastEnd.noMoreData).toBe(true);
  });

  it('emits intra-bar ticks via subscribeBars and cleans up on unsubscribe', async () => {
    vi.useFakeTimers();
    const anchor = Math.floor(Date.now() / 1000);
    const feed = new MockDatafeed({ anchorTimeSec: anchor, tickIntervalMs: 250 });

    const ticks: Bar[] = [];
    const unsub = feed.subscribeBars('SOLUSDT', '1m', (bar) => {
      ticks.push(bar);
    });

    await vi.advanceTimersByTimeAsync(760);
    expect(ticks.length).toBeGreaterThanOrEqual(3);

    const countBeforeUnsub = ticks.length;
    unsub();
    await vi.advanceTimersByTimeAsync(1000);
    expect(ticks.length).toBe(countBeforeUnsub);
  });

  it('returns 24h tickers and streams ticker updates', async () => {
    vi.useFakeTimers();
    const feed = new MockDatafeed({ anchorTimeSec: 1_735_000_000, tickerIntervalMs: 200 });
    const tickers = await feed.getTickers(['BTCUSDT', 'ETHUSDT']);
    expect(tickers).toHaveLength(2);
    expect(tickers[0].symbol).toBe('BTCUSDT');
    expect(tickers[0].high24h).toBeGreaterThanOrEqual(tickers[0].low24h);

    const streamed: string[] = [];
    const unsub = feed.subscribeTickers(['BTCUSDT'], (t) => streamed.push(t.symbol));
    await vi.advanceTimersByTimeAsync(450);
    expect(streamed.length).toBeGreaterThanOrEqual(2);
    unsub();
  });
});

describe('ReplayDatafeedProxy', () => {
  const sampleBars: Bar[] = [
    { time: 1000, open: 100, high: 105, low: 98, close: 103, volume: 10 },
    { time: 1060, open: 103, high: 110, low: 101, close: 108, volume: 20 }, // bullish
    { time: 1120, open: 108, high: 109, low: 95, close: 97, volume: 30 },  // bearish
    { time: 1180, open: 97, high: 102, low: 96, close: 101, volume: 40 },
  ];

  it('slices history at cutoffTime, steps forward, seeks, and stops cleanly', async () => {
    const upstream = new MockDatafeed({ anchorTimeSec: 2000, maxBars: 100 });
    const proxy = new ReplayDatafeedProxy(upstream);

    // Inactive -> delegates to upstream
    const upstreamRes = await proxy.getHistory({ symbol: 'BTCUSDT', interval: '1m', limit: 10 });
    expect(upstreamRes.bars).toHaveLength(10);

    const states: boolean[] = [];
    const unsubState = proxy.onStateChange((s) => states.push(s.active));

    proxy.startReplay('BTCUSDT', '1m', 1060, sampleBars);
    expect(proxy.getState().active).toBe(true);
    expect(proxy.getState().currentIndex).toBe(1);

    const sliced = await proxy.getHistory({ symbol: 'BTCUSDT', interval: '1m', limit: 100 });
    expect(sliced.bars).toHaveLength(2);
    expect(sliced.bars.map((b) => b.time)).toEqual([1000, 1060]);

    const emitted: Bar[] = [];
    const unsubBars = proxy.subscribeBars('BTCUSDT', '1m', (b) => emitted.push(b));

    const stepped = proxy.stepForward();
    expect(stepped?.time).toBe(1120);
    expect(emitted).toHaveLength(1);
    expect(emitted[0]).toEqual(sampleBars[2]);

    const afterStep = await proxy.getHistory({ symbol: 'BTCUSDT', interval: '1m', limit: 100 });
    expect(afterStep.bars).toHaveLength(3);

    // Seek backwards to first bar
    proxy.seek(1000);
    const afterSeek = await proxy.getHistory({ symbol: 'BTCUSDT', interval: '1m', limit: 100 });
    expect(afterSeek.bars).toHaveLength(1);
    expect(afterSeek.bars[0].time).toBe(1000);

    proxy.stopReplay();
    expect(proxy.getState().active).toBe(false);
    expect(states[states.length - 1]).toBe(false);

    const resumedUpstream = await proxy.getHistory({ symbol: 'BTCUSDT', interval: '1m', limit: 10 });
    expect(resumedUpstream.bars).toHaveLength(10);

    unsubBars();
    unsubState();
  });

  it('simulates 4 micro-steps per bar during play(speedMultiplier) and pauses at end', async () => {
    vi.useFakeTimers();
    const upstream = new MockDatafeed({ anchorTimeSec: 2000, maxBars: 50 });
    const proxy = new ReplayDatafeedProxy(upstream, { baseBarDurationMs: 400 });

    proxy.startReplay('BTCUSDT', '1m', 1000, sampleBars);
    const emitted: Bar[] = [];
    const unsub = proxy.subscribeBars('BTCUSDT', '1m', (b) => emitted.push(b));

    // Speed 1x -> 100ms per micro-step
    proxy.play(1);
    expect(proxy.getState().playing).toBe(true);

    // 4 micro-steps for bar[1] (bullish: open -> low -> high -> close)
    await vi.advanceTimersByTimeAsync(410);
    expect(emitted).toHaveLength(4);
    expect(emitted[0].close).toBe(sampleBars[1].open);
    expect(emitted[1].close).toBe(sampleBars[1].low);
    expect(emitted[2].close).toBe(sampleBars[1].high);
    expect(emitted[3]).toEqual(sampleBars[1]);

    // 4 micro-steps for bar[2] (bearish: open -> high -> low -> close)
    await vi.advanceTimersByTimeAsync(400);
    expect(emitted).toHaveLength(8);
    expect(emitted[4].close).toBe(sampleBars[2].open);
    expect(emitted[5].close).toBe(sampleBars[2].high);
    expect(emitted[6].close).toBe(sampleBars[2].low);
    expect(emitted[7]).toEqual(sampleBars[2]);

    // Remaining bar[3] finishes and auto-pauses
    await vi.advanceTimersByTimeAsync(500);
    expect(emitted).toHaveLength(12);
    expect(emitted[11]).toEqual(sampleBars[3]);
    expect(proxy.getState().playing).toBe(false);

    unsub();
  });
});

describe('OkxDatafeed', () => {
  it('maps symbols and intervals accurately between Tradiya and OKX formats', () => {
    expect(toOkxInstId('BTCUSDT')).toBe('BTC-USDT');
    expect(toOkxInstId('ethusdt')).toBe('ETH-USDT');
    expect(toOkxInstId('SOL-USDT')).toBe('SOL-USDT');
    expect(fromOkxInstId('BTC-USDT')).toBe('BTCUSDT');

    expect(toOkxBar('1m')).toBe('1m');
    expect(toOkxBar('15m')).toBe('15m');
    expect(toOkxBar('1h')).toBe('1H');
    expect(toOkxBar('2h')).toBe('2H');
    expect(toOkxBar('4h')).toBe('4H');
    expect(toOkxBar('1d')).toBe('1D');
    expect(toOkxBar('1w')).toBe('1W');

    expect(fromOkxBar('1H')).toBe('1h');
    expect(fromOkxBar('1D')).toBe('1d');
    expect(fromOkxBar('1W')).toBe('1w');
  });

  it('fetches candles sorted chronologically and tickers using mapped instId/bar', async () => {
    const requestedUrls: string[] = [];
    const mockFetch: typeof fetch = async (input) => {
      const url = String(input);
      requestedUrls.push(url);

      if (url.includes('/api/v5/market/candles')) {
        return new Response(
          JSON.stringify({
            code: '0',
            data: [
              ['1700003600000', '35010', '35100', '34950', '35080', '120.5'],
              ['1700000000000', '34900', '35050', '34880', '35010', '98.2'],
            ],
          }),
          { status: 200 },
        );
      }

      return new Response(
        JSON.stringify({
          code: '0',
          data: [
            {
              instId: 'BTC-USDT',
              last: '95000',
              open24h: '90000',
              high24h: '96000',
              low24h: '89500',
              vol24h: '12345.6',
            },
          ],
        }),
        { status: 200 },
      );
    };

    const okx = new OkxDatafeed({ fetchFn: mockFetch });
    const history = await okx.getHistory({ symbol: 'BTCUSDT', interval: '1h', limit: 2 });

    expect(requestedUrls[0]).toContain('instId=BTC-USDT');
    expect(requestedUrls[0]).toContain('bar=1H');
    expect(history.bars).toHaveLength(2);
    expect(history.bars[0].time).toBe(1700000000);
    expect(history.bars[1].time).toBe(1700003600);
    expect(history.noMoreData).toBe(false);

    const tickers = await okx.getTickers(['BTCUSDT']);
    expect(tickers).toHaveLength(1);
    expect(tickers[0].symbol).toBe('BTCUSDT');
    expect(tickers[0].lastPrice).toBe(95000);
    expect(tickers[0].priceChange).toBe(5000);
  });

  it('searches full live Spot catalog for PEPE and resolves tickSz pricescale', async () => {
    let instrumentsCalls = 0;
    const mockFetch: typeof fetch = async (input) => {
      const url = String(input);
      if (url.includes('/api/v5/public/instruments?instType=SWAP')) {
        return new Response(
          JSON.stringify({
            code: '0',
            data: [],
          }),
          { status: 200 },
        );
      }
      if (url.includes('/api/v5/public/instruments')) {
        instrumentsCalls += 1;
        return new Response(
          JSON.stringify({
            code: '0',
            data: [
              {
                instId: 'PEPE-BTC',
                baseCcy: 'PEPE',
                quoteCcy: 'BTC',
                tickSz: '0.0000000001',
                state: 'live',
              },
              {
                instId: 'PEPE-USDT',
                baseCcy: 'PEPE',
                quoteCcy: 'USDT',
                tickSz: '0.00000001',
                state: 'live',
              },
              {
                instId: 'DEADPEPE-USDT',
                baseCcy: 'DEADPEPE',
                quoteCcy: 'USDT',
                tickSz: '0.001',
                state: 'suspend',
              },
            ],
          }),
          { status: 200 },
        );
      }
      throw new Error(`Unexpected URL: ${url}`);
    };

    const okx = new OkxDatafeed({ fetchFn: mockFetch });
    const results = await okx.getSymbols('PEPE');

    expect(results.map((r) => r.symbol)).toEqual(['PEPEUSDT', 'PEPEBTC']);
    expect(results[0]).toMatchObject({
      symbol: 'PEPEUSDT',
      baseAsset: 'PEPE',
      quoteAsset: 'USDT',
      exchange: 'OKX',
      type: 'crypto',
      pricescale: 100_000_000,
      minMove: 1,
    });

    // resolveSymbol uses catalogCache without issuing another network request
    const callsAfterCatalog = instrumentsCalls;
    const resolved = await okx.resolveSymbol('PEPEUSDT');
    expect(resolved?.pricescale).toBe(100_000_000);
    expect(instrumentsCalls).toBe(callsAfterCatalog);
  });

  it('loads OKX TradFi SWAP instruments and routes XAUUSDT history to XAU-USDT-SWAP', async () => {
    const requestedUrls: string[] = [];
    const mockFetch: typeof fetch = async (input) => {
      const url = String(input);
      requestedUrls.push(url);
      if (url.includes('instType=SPOT')) {
        return new Response(JSON.stringify({ code: '0', data: [] }), { status: 200 });
      }
      if (url.includes('instType=SWAP')) {
        return new Response(
          JSON.stringify({
            code: '0',
            data: [
              {
                instId: 'XAU-USDT-SWAP',
                instCategory: '4',
                pairType: 'B-TradFi',
                baseCcy: 'XAU',
                quoteCcy: 'USDT',
                tickSz: '0.1',
                state: 'live',
              },
              {
                instId: 'TSLA-USDT-SWAP',
                instCategory: '3',
                pairType: 'B-TradFi',
                baseCcy: 'TSLA',
                quoteCcy: 'USDT',
                tickSz: '0.01',
                state: 'live',
              },
              {
                instId: 'CL-USDT-SWAP',
                instCategory: '4',
                pairType: 'B-TradFi',
                baseCcy: 'CL',
                quoteCcy: 'USDT',
                tickSz: '0.01',
                state: 'live',
              },
            ],
          }),
          { status: 200 },
        );
      }
      if (url.includes('/api/v5/market/candles')) {
        return new Response(
          JSON.stringify({
            code: '0',
            data: [['1700000000000', '2915', '2925', '2910', '2920', '420']],
          }),
          { status: 200 },
        );
      }
      throw new Error(`Unexpected URL: ${url}`);
    };

    const okx = new OkxDatafeed({ fetchFn: mockFetch });
    const list = await okx.getSymbols('XAU');
    const xau = list.find((s) => s.symbol === 'XAUUSDT');
    expect(xau).toMatchObject({
      symbol: 'XAUUSDT',
      exchange: 'OKX',
      category: 'metal',
      market: 'perp',
      tradfi: true,
      instId: 'XAU-USDT-SWAP',
    });

    const hist = await okx.getHistory({ symbol: 'XAUUSDT', interval: '1h', limit: 1 });
    expect(hist.bars[0].close).toBe(2920);
    expect(requestedUrls.some((u) => u.includes('instId=XAU-USDT-SWAP'))).toBe(true);
  });
});

describe('BinanceDatafeed live catalog & resolveSymbol', () => {
  it('searches PEPE and WIF from mocked /api/v3/exchangeInfo with exact pricescale and ranking', async () => {
    let exchangeInfoCalls = 0;
    const mockFetch: typeof fetch = async (input) => {
      const url = String(input);
      if (url.includes('/api/v3/exchangeInfo')) {
        exchangeInfoCalls += 1;
        return new Response(
          JSON.stringify({
            symbols: [
              {
                symbol: 'PEPEBTC',
                status: 'TRADING',
                baseAsset: 'PEPE',
                quoteAsset: 'BTC',
                filters: [{ filterType: 'PRICE_FILTER', tickSize: '0.0000000001' }],
              },
              {
                symbol: '1000PEPEUSDT',
                status: 'TRADING',
                baseAsset: '1000PEPE',
                quoteAsset: 'USDT',
                filters: [{ filterType: 'PRICE_FILTER', tickSize: '0.0001' }],
              },
              {
                symbol: 'PEPEUSDT',
                status: 'TRADING',
                baseAsset: 'PEPE',
                quoteAsset: 'USDT',
                filters: [{ filterType: 'PRICE_FILTER', tickSize: '0.00000001' }],
              },
              {
                symbol: 'PEPEOLDUSDT',
                status: 'BREAK',
                baseAsset: 'PEPEOLD',
                quoteAsset: 'USDT',
                filters: [{ filterType: 'PRICE_FILTER', tickSize: '0.01' }],
              },
              {
                symbol: 'WIFUSDT',
                status: 'TRADING',
                baseAsset: 'WIF',
                quoteAsset: 'USDT',
                filters: [{ filterType: 'PRICE_FILTER', tickSize: '0.00010000' }],
              },
            ],
          }),
          { status: 200 },
        );
      }
      throw new Error(`Unexpected URL: ${url}`);
    };

    const binance = new BinanceDatafeed({ fetchFn: mockFetch });

    const pepeResults = await binance.getSymbols('PEPE');
    expect(pepeResults.map((s) => s.symbol)).toEqual([
      'PEPEUSDT',
      'PEPEBTC',
      '1000PEPEUSDT',
    ]);
    expect(pepeResults[0]).toMatchObject({
      symbol: 'PEPEUSDT',
      baseAsset: 'PEPE',
      quoteAsset: 'USDT',
      exchange: 'Binance',
      type: 'crypto',
      pricescale: 100_000_000,
      minMove: 1,
    });

    const wifResults = await binance.getSymbols('WIF');
    expect(wifResults).toHaveLength(1);
    expect(wifResults[0]).toMatchObject({
      symbol: 'WIFUSDT',
      baseAsset: 'WIF',
      quoteAsset: 'USDT',
      pricescale: 10_000,
    });

    // Empty query merges builtin popular symbols first + live USDT pairs
    const initialList = await binance.getSymbols();
    expect(initialList[0].symbol).toBe('BTCUSDT');
    expect(initialList.some((s) => s.symbol === 'PEPEUSDT')).toBe(true);
    expect(initialList.some((s) => s.symbol === 'WIFUSDT')).toBe(true);
    expect(exchangeInfoCalls).toBe(1);
  });

  it('resolves PEPEUSDT with pricescale 100000000 both cold and from catalogCache', async () => {
    const requestedUrls: string[] = [];
    const mockFetch: typeof fetch = async (input) => {
      const url = String(input);
      requestedUrls.push(url);

      if (url.includes('/api/v3/exchangeInfo?symbol=PEPEUSDT')) {
        return new Response(
          JSON.stringify({
            symbols: [
              {
                symbol: 'PEPEUSDT',
                status: 'TRADING',
                baseAsset: 'PEPE',
                quoteAsset: 'USDT',
                filters: [{ filterType: 'PRICE_FILTER', tickSize: '0.00000001' }],
              },
            ],
          }),
          { status: 200 },
        );
      }

      if (url.includes('/api/v3/exchangeInfo')) {
        return new Response(
          JSON.stringify({
            symbols: [
              {
                symbol: 'SUIUSDT',
                status: 'TRADING',
                baseAsset: 'SUI',
                quoteAsset: 'USDT',
                filters: [{ filterType: 'PRICE_FILTER', tickSize: '0.00010000' }],
              },
              {
                symbol: 'PEPEUSDT',
                status: 'TRADING',
                baseAsset: 'PEPE',
                quoteAsset: 'USDT',
                filters: [{ filterType: 'PRICE_FILTER', tickSize: '0.00000001' }],
              },
            ],
          }),
          { status: 200 },
        );
      }

      throw new Error(`Unexpected URL: ${url}`);
    };

    const binance = new BinanceDatafeed({ fetchFn: mockFetch });

    // Cold resolveSymbol hits ?symbol=PEPEUSDT directly
    const coldResolved = await binance.resolveSymbol('PEPEUSDT');
    expect(coldResolved).not.toBeNull();
    expect(coldResolved?.symbol).toBe('PEPEUSDT');
    expect(coldResolved?.pricescale).toBe(100_000_000);
    expect(requestedUrls).toHaveLength(1);

    // Warm catalogCache via getSymbols then resolveSymbol uses cache without extra fetch
    await binance.getSymbols('SUI');
    const callsAfterCatalog = requestedUrls.length;
    const cachedSui = await binance.resolveSymbol('SUIUSDT');
    expect(cachedSui?.pricescale).toBe(10_000);
    expect(requestedUrls.length).toBe(callsAfterCatalog);
  });

  it('recovers on retry after a transient catalog fetch failure', async () => {
    let shouldFail = true;
    const mockFetch: typeof fetch = async () => {
      if (shouldFail) {
        throw new Error('Transient network failure');
      }
      return new Response(
        JSON.stringify({
          symbols: [
            {
              symbol: 'WIFUSDT',
              status: 'TRADING',
              baseAsset: 'WIF',
              quoteAsset: 'USDT',
              filters: [{ filterType: 'PRICE_FILTER', tickSize: '0.0001' }],
            },
          ],
        }),
        { status: 200 },
      );
    };

    const binance = new BinanceDatafeed({ fetchFn: mockFetch });

    const fallbackResults = await binance.getSymbols('BTC');
    expect(fallbackResults.some((s) => s.symbol === 'BTCUSDT')).toBe(true);

    shouldFail = false;
    const recoveredResults = await binance.getSymbols('WIF');
    expect(recoveredResults.map((s) => s.symbol)).toEqual(['WIFUSDT']);
  });

  it('loads Binance TRADIFI_PERPETUAL symbols from fapi and routes klines accordingly', async () => {
    const requestedUrls: string[] = [];
    const mockFetch: typeof fetch = async (input) => {
      const url = String(input);
      requestedUrls.push(url);
      if (url.includes('/fapi/v1/exchangeInfo')) {
        return new Response(
          JSON.stringify({
            symbols: [
              {
                symbol: 'XAUUSDT',
                status: 'TRADING',
                contractType: 'TRADIFI_PERPETUAL',
                baseAsset: 'XAU',
                quoteAsset: 'USDT',
                filters: [{ filterType: 'PRICE_FILTER', tickSize: '0.01' }],
              },
              {
                symbol: 'TSLAUSDT',
                status: 'TRADING',
                contractType: 'TRADIFI_PERPETUAL',
                baseAsset: 'TSLA',
                quoteAsset: 'USDT',
                filters: [{ filterType: 'PRICE_FILTER', tickSize: '0.01' }],
              },
            ],
          }),
          { status: 200 },
        );
      }
      if (url.includes('/api/v3/exchangeInfo')) {
        return new Response(JSON.stringify({ symbols: [] }), { status: 200 });
      }
      if (url.includes('/fapi/v1/klines')) {
        return new Response(
          JSON.stringify([[1700000000000, '350', '358', '349', '355', '1200', 1700003599999]]),
          { status: 200 },
        );
      }
      throw new Error(`Unexpected URL: ${url}`);
    };

    const binance = new BinanceDatafeed({ fetchFn: mockFetch });
    const tslaList = await binance.getSymbols('TSLA');
    const tsla = tslaList.find((s) => s.symbol === 'TSLAUSDT');
    expect(tsla).toMatchObject({
      symbol: 'TSLAUSDT',
      exchange: 'Binance',
      category: 'stock',
      market: 'perp',
      tradfi: true,
    });

    const hist = await binance.getHistory({ symbol: 'TSLAUSDT', interval: '1h', limit: 1 });
    expect(hist.bars[0].close).toBe(355);
    expect(requestedUrls.some((u) => u.includes('fapi.binance.com/fapi/v1/klines'))).toBe(true);
  });
});

describe('BinanceDatafeed & HybridDatafeed', () => {
  it('falls back from api.binance.com to data-api.binance.vision on network failure', async () => {
    const calledUrls: string[] = [];
    const mockFetch: typeof fetch = async (input) => {
      const url = String(input);
      calledUrls.push(url);
      if (url.startsWith('https://api.binance.com')) {
        throw new Error('Blocked region');
      }
      return new Response(
        JSON.stringify([
          [1700000000000, '94000', '94500', '93800', '94250', '55.1', 1700003599999],
        ]),
        { status: 200 },
      );
    };

    const binance = new BinanceDatafeed({ fetchFn: mockFetch });
    const res = await binance.getHistory({ symbol: 'BTCUSDT', interval: '1h', limit: 10 });

    expect(calledUrls).toHaveLength(2);
    expect(calledUrls[0]).toContain('https://api.binance.com/api/v3/klines');
    expect(calledUrls[1]).toContain('https://data-api.binance.vision/api/v3/klines');
    expect(res.bars).toHaveLength(1);
    expect(res.bars[0].close).toBe(94250);
    expect(res.noMoreData).toBe(true);
  });

  it('switches sources at runtime and surfaces or falls back cleanly on errors', async () => {
    const failingFetch: typeof fetch = async () => {
      throw new Error('Offline');
    };

    const hybrid = new HybridDatafeed({
      initialSource: 'mock',
      fallbackToMock: false,
      mockOptions: { anchorTimeSec: 1_735_000_000, maxBars: 500 },
    });

    const mockBars = await hybrid.getHistory({ symbol: 'BTCUSDT', interval: '1h', limit: 20 });
    expect(mockBars.bars).toHaveLength(20);

    hybrid.setCustomFetch(failingFetch);
    hybrid.setSource('binance');
    expect(hybrid.getSource()).toBe('binance');

    await expect(
      hybrid.getHistory({ symbol: 'BTCUSDT', interval: '1h', limit: 20 }),
    ).rejects.toThrow(/\[binance\]/);

    hybrid.setFallbackToMock(true);
    const fallbackBars = await hybrid.getHistory({ symbol: 'BTCUSDT', interval: '1h', limit: 20 });
    expect(fallbackBars.bars).toHaveLength(20);
  });

  it('generates exact 50,000 contiguous strictly increasing benchmark bars under 300ms', async () => {
    const mockFeed = new MockDatafeed();
    const hybrid = new HybridDatafeed({ initialSource: 'binance' });
    const step = 900; // 15m

    const startMock = performance.now();
    const mockBars = await mockFeed.getBenchmarkBars('BTCUSDT', '15m', 50_000);
    const mockElapsed = performance.now() - startMock;

    expect(mockBars).toHaveLength(50_000);
    expect(mockElapsed).toBeLessThan(300);

    for (let i = 0; i < mockBars.length; i++) {
      const b = mockBars[i];
      expect(b.time % step).toBe(0);
      expect(b.high).toBeGreaterThanOrEqual(Math.max(b.open, b.close));
      expect(b.low).toBeLessThanOrEqual(Math.min(b.open, b.close));
      expect(b.low).toBeGreaterThan(0);
      expect(b.volume).toBeGreaterThan(0);
      if (i > 0) {
        expect(b.time).toBeGreaterThan(mockBars[i - 1].time);
        expect(b.time - mockBars[i - 1].time).toBe(step);
      }
    }

    const startHybrid = performance.now();
    const hybridBars = await hybrid.getBenchmarkBars('BTCUSDT', '15m', 50_000);
    const hybridElapsed = performance.now() - startHybrid;

    expect(hybridBars).toHaveLength(50_000);
    expect(hybridElapsed).toBeLessThan(300);
    expect(hybridBars[0].time % step).toBe(0);
    expect(hybridBars[hybridBars.length - 1].time - hybridBars[0].time).toBe(49_999 * step);
  });
});

describe('Qualified symbols & multi-exchange Spot + Perpetual support', () => {
  it('parses and formats qualified Spot and .P Perpetual symbols cleanly', () => {
    expect(parseQualifiedSymbol('BINANCE:BTCUSDT')).toEqual({
      raw: 'BINANCE:BTCUSDT',
      exchange: 'binance',
      ticker: 'BTCUSDT',
      pair: 'BTCUSDT',
      market: undefined,
    });
    expect(parseQualifiedSymbol('BINANCE:BTCUSDT.P')).toEqual({
      raw: 'BINANCE:BTCUSDT.P',
      exchange: 'binance',
      ticker: 'BTCUSDT.P',
      pair: 'BTCUSDT',
      market: 'perp',
    });
    expect(parseQualifiedSymbol('OKX:BTC-USDT-SWAP')).toEqual({
      raw: 'OKX:BTC-USDT-SWAP',
      exchange: 'okx',
      ticker: 'BTCUSDT.P',
      pair: 'BTCUSDT',
      market: 'perp',
    });
    expect(formatQualifiedSymbol('bybit', 'ETHUSDT', 'perp')).toBe('BYBIT:ETHUSDT.P');
    expect(formatQualifiedSymbol('gate', 'BTCUSDT.P', 'spot')).toBe('GATE:BTCUSDT');
    expect(getDisplayTicker('OKX:SOLUSDT.P')).toBe('SOLUSDT.P');
    expect(normalizeSymbolInput('BITGET:BTCUSDT.P')).toBe('BTCUSDT');
    expect(toGatePair('BTCUSDT.P')).toBe('BTC_USDT');
    expect(fromGatePair('BTC_USDT')).toBe('BTCUSDT');
  });

  it('loads BOTH Spot and crypto Perpetual (.P) symbols in BinanceDatafeed and routes separately', async () => {
    const requestedUrls: string[] = [];
    const mockFetch: typeof fetch = async (input) => {
      const url = String(input);
      requestedUrls.push(url);
      if (url.includes('/api/v3/exchangeInfo')) {
        return new Response(
          JSON.stringify({
            symbols: [
              {
                symbol: 'BTCUSDT',
                status: 'TRADING',
                baseAsset: 'BTC',
                quoteAsset: 'USDT',
                filters: [{ filterType: 'PRICE_FILTER', tickSize: '0.01' }],
              },
            ],
          }),
          { status: 200 },
        );
      }
      if (url.includes('/fapi/v1/exchangeInfo')) {
        return new Response(
          JSON.stringify({
            symbols: [
              {
                symbol: 'BTCUSDT',
                status: 'TRADING',
                contractType: 'PERPETUAL',
                baseAsset: 'BTC',
                quoteAsset: 'USDT',
                filters: [{ filterType: 'PRICE_FILTER', tickSize: '0.1' }],
              },
            ],
          }),
          { status: 200 },
        );
      }
      if (url.includes('/api/v3/klines')) {
        return new Response(
          JSON.stringify([[1700000000000, '90000', '90500', '89900', '90100', '10', 1700003599999]]),
          { status: 200 },
        );
      }
      if (url.includes('/fapi/v1/klines')) {
        return new Response(
          JSON.stringify([[1700000000000, '90050', '90600', '89950', '90200', '20', 1700003599999]]),
          { status: 200 },
        );
      }
      if (url.includes('/api/v3/ticker/24hr')) {
        return new Response(
          JSON.stringify({
            symbol: 'BTCUSDT',
            lastPrice: '90100',
            priceChange: '100',
            priceChangePercent: '0.11',
            highPrice: '90500',
            lowPrice: '89900',
            volume: '1000',
          }),
          { status: 200 },
        );
      }
      if (url.includes('/fapi/v1/ticker/24hr')) {
        return new Response(
          JSON.stringify({
            symbol: 'BTCUSDT',
            lastPrice: '90200',
            priceChange: '150',
            priceChangePercent: '0.17',
            highPrice: '90600',
            lowPrice: '89950',
            volume: '2000',
          }),
          { status: 200 },
        );
      }
      if (url.includes('/api/v3/ping')) {
        return new Response('{}', { status: 200 });
      }
      throw new Error(`Unexpected URL: ${url}`);
    };

    const bn = new BinanceDatafeed({ fetchFn: mockFetch });
    const list = await bn.getSymbols('BTCUSDT');
    expect(list.some((s) => s.symbol === 'BTCUSDT' && s.market === 'spot')).toBe(true);
    expect(list.some((s) => s.symbol === 'BTCUSDT.P' && s.market === 'perp')).toBe(true);

    const perpOnly = await bn.getSymbols('BTCUSDT.P');
    expect(perpOnly.map((s) => s.symbol)).toEqual(['BTCUSDT.P']);

    const spotHist = await bn.getHistory({ symbol: 'BINANCE:BTCUSDT', interval: '1h', limit: 1 });
    const perpHist = await bn.getHistory({ symbol: 'BINANCE:BTCUSDT.P', interval: '1h', limit: 1 });
    expect(spotHist.bars[0].close).toBe(90100);
    expect(perpHist.bars[0].close).toBe(90200);

    const tickers = await bn.getTickers(['BINANCE:BTCUSDT', 'BINANCE:BTCUSDT.P']);
    expect(tickers.find((t) => t.symbol === 'BINANCE:BTCUSDT')?.lastPrice).toBe(90100);
    expect(tickers.find((t) => t.symbol === 'BINANCE:BTCUSDT.P')?.lastPrice).toBe(90200);

    const pingMs = await bn.ping();
    expect(pingMs).toBeGreaterThanOrEqual(1);
  });

  it('loads BOTH Spot and crypto SWAP (.P) symbols in OkxDatafeed', async () => {
    const mockFetch: typeof fetch = async (input) => {
      const url = String(input);
      if (url.includes('instType=SPOT')) {
        return new Response(
          JSON.stringify({
            code: '0',
            data: [{ instId: 'BTC-USDT', baseCcy: 'BTC', quoteCcy: 'USDT', tickSz: '0.1', state: 'live' }],
          }),
          { status: 200 },
        );
      }
      if (url.includes('instType=SWAP')) {
        return new Response(
          JSON.stringify({
            code: '0',
            data: [
              {
                instId: 'BTC-USDT-SWAP',
                baseCcy: 'BTC',
                quoteCcy: 'USDT',
                ctType: 'linear',
                tickSz: '0.1',
                state: 'live',
              },
            ],
          }),
          { status: 200 },
        );
      }
      if (url.includes('/api/v5/market/candles')) {
        const isSwap = url.includes('BTC-USDT-SWAP');
        return new Response(
          JSON.stringify({
            code: '0',
            data: [['1700000000000', '1', '2', '1', isSwap ? '91200' : '91100', '5']],
          }),
          { status: 200 },
        );
      }
      if (url.includes('/api/v5/public/time')) {
        return new Response(JSON.stringify({ code: '0', data: [] }), { status: 200 });
      }
      throw new Error(`Unexpected URL: ${url}`);
    };

    const okx = new OkxDatafeed({ fetchFn: mockFetch });
    const list = await okx.getSymbols('BTCUSDT');
    expect(list.some((s) => s.symbol === 'BTCUSDT' && s.market === 'spot')).toBe(true);
    expect(list.some((s) => s.symbol === 'BTCUSDT.P' && s.instId === 'BTC-USDT-SWAP')).toBe(true);

    const perpHist = await okx.getHistory({ symbol: 'OKX:BTCUSDT.P', interval: '1h', limit: 1 });
    expect(perpHist.bars[0].close).toBe(91200);
    expect(await okx.ping()).toBeGreaterThanOrEqual(1);
  });

  it('supports Bybit, Bitget, and Gate Spot + Perp catalogs, history mapping, and ping', async () => {
    const bybit = new BybitDatafeed({
      fetchFn: async (input) => {
        const url = String(input);
        if (url.includes('/v5/market/instruments-info?category=spot')) {
          return new Response(
            JSON.stringify({
              retCode: 0,
              result: {
                list: [{ symbol: 'BTCUSDT', baseCoin: 'BTC', quoteCoin: 'USDT', status: 'Trading', priceFilter: { tickSize: '0.1' } }],
              },
            }),
          );
        }
        if (url.includes('/v5/market/instruments-info?category=linear')) {
          return new Response(
            JSON.stringify({
              retCode: 0,
              result: {
                list: [{ symbol: 'BTCUSDT', baseCoin: 'BTC', quoteCoin: 'USDT', contractType: 'LinearPerpetual', status: 'Trading', priceFilter: { tickSize: '0.1' } }],
              },
            }),
          );
        }
        if (url.includes('/v5/market/kline')) {
          return new Response(
            JSON.stringify({
              retCode: 0,
              result: {
                list: [
                  ['1700003600000', '92010', '92100', '91900', '92050', '15'],
                  ['1700000000000', '91900', '92050', '91850', '92010', '12'],
                ],
              },
            }),
          );
        }
        if (url.includes('/v5/market/time')) {
          return new Response(JSON.stringify({ retCode: 0, result: {} }));
        }
        throw new Error(`Unexpected Bybit URL: ${url}`);
      },
    });
    const bybitList = await bybit.getSymbols('BTCUSDT');
    expect(bybitList.some((s) => s.symbol === 'BTCUSDT' && s.market === 'spot')).toBe(true);
    expect(bybitList.some((s) => s.symbol === 'BTCUSDT.P' && s.market === 'perp')).toBe(true);
    const bybitBars = await bybit.getHistory({ symbol: 'BYBIT:BTCUSDT.P', interval: '1h', limit: 2 });
    expect(bybitBars.bars.map((b) => b.time)).toEqual([1700000000, 1700003600]);
    expect(await bybit.ping()).toBeGreaterThanOrEqual(1);

    const bitget = new BitgetDatafeed({
      fetchFn: async (input) => {
        const url = String(input);
        if (url.includes('/api/v2/spot/public/symbols')) {
          return new Response(
            JSON.stringify({
              code: '00000',
              data: [{ symbol: 'BTCUSDT', baseCoin: 'BTC', quoteCoin: 'USDT', pricePrecision: '2', status: 'online' }],
            }),
          );
        }
        if (url.includes('/api/v2/mix/market/contracts')) {
          return new Response(
            JSON.stringify({
              code: '00000',
              data: [{ symbol: 'BTCUSDT', baseCoin: 'BTC', quoteCoin: 'USDT', pricePlace: '1', priceEndStep: '1', symbolStatus: 'normal' }],
            }),
          );
        }
        if (url.includes('/api/v2/mix/market/candles')) {
          return new Response(
            JSON.stringify({
              code: '00000',
              data: [['1700000000000', '93000', '93100', '92900', '93050', '8']],
            }),
          );
        }
        if (url.includes('/api/v2/public/time')) {
          return new Response(JSON.stringify({ code: '00000', data: {} }));
        }
        throw new Error(`Unexpected Bitget URL: ${url}`);
      },
    });
    const bgList = await bitget.getSymbols('BTCUSDT');
    expect(bgList.some((s) => s.symbol === 'BTCUSDT.P')).toBe(true);
    const bgBars = await bitget.getHistory({ symbol: 'BITGET:BTCUSDT.P', interval: '1h', limit: 1 });
    expect(bgBars.bars[0].close).toBe(93050);
    expect(await bitget.ping()).toBeGreaterThanOrEqual(1);

    const gate = new GateDatafeed({
      fetchFn: async (input) => {
        const url = String(input);
        if (url.includes('/api/v4/spot/currency_pairs')) {
          return new Response(
            JSON.stringify([{ id: 'BTC_USDT', base: 'BTC', quote: 'USDT', precision: 1, trade_status: 'tradable' }]),
          );
        }
        if (url.includes('/api/v4/futures/usdt/contracts')) {
          return new Response(
            JSON.stringify([{ name: 'BTC_USDT', order_price_round: '0.1', in_delisting: false }]),
          );
        }
        if (url.includes('/api/v4/spot/candlesticks')) {
          // Gate Spot row order: [tsSec, quoteVol, close, high, low, open, baseVol]
          return new Response(
            JSON.stringify([['1700000000', '500000', '94100', '94200', '93900', '94000', '5.3']]),
          );
        }
        if (url.includes('/api/v4/futures/usdt/candlesticks')) {
          return new Response(
            JSON.stringify([{ t: 1700000000, o: '94050', h: '94250', l: '93950', c: '94150', v: 42 }]),
          );
        }
        if (url.includes('/api/v4/spot/time')) {
          return new Response(JSON.stringify({ server_time: 1700000000000 }));
        }
        throw new Error(`Unexpected Gate URL: ${url}`);
      },
    });
    const gateList = await gate.getSymbols('BTCUSDT');
    expect(gateList.some((s) => s.symbol === 'BTCUSDT')).toBe(true);
    expect(gateList.some((s) => s.symbol === 'BTCUSDT.P')).toBe(true);
    const gateSpotBars = await gate.getHistory({ symbol: 'GATE:BTCUSDT', interval: '1h', limit: 1 });
    expect(gateSpotBars.bars[0]).toEqual({
      time: 1700000000,
      open: 94000,
      high: 94200,
      low: 93900,
      close: 94100,
      volume: 5.3,
    });
    const gatePerpBars = await gate.getHistory({ symbol: 'GATE:BTCUSDT.P', interval: '1h', limit: 1 });
    expect(gatePerpBars.bars[0].close).toBe(94150);
    expect(await gate.ping()).toBeGreaterThanOrEqual(1);
  });

  it('routes mixed-exchange qualified symbols and aggregates pings in HybridDatafeed', async () => {
    const okFetch = (val: number): typeof fetch => async (input) => {
      const url = String(input);
      if (url.includes('ping') || url.includes('time')) {
        return new Response(JSON.stringify({ code: '0', retCode: 0, data: [] }), { status: 200 });
      }
      if (url.includes('fapi.binance.com')) {
        return new Response(
          JSON.stringify([[1700000000000, '1', '2', '1', String(val), '1', 1700003599999]]),
        );
      }
      if (url.includes('okx.com')) {
        return new Response(
          JSON.stringify({ code: '0', data: [['1700000000000', '1', '2', '1', String(val), '1']] }),
        );
      }
      if (url.includes('bybit.com')) {
        return new Response(
          JSON.stringify({ retCode: 0, result: { list: [['1700000000000', '1', '2', '1', String(val), '1']] } }),
        );
      }
      throw new Error(`Unexpected URL: ${url}`);
    };

    const hybrid = new HybridDatafeed({
      initialSource: 'binance',
      fallbackToMock: false,
      binance: new BinanceDatafeed({ fetchFn: okFetch(101) }),
      okx: new OkxDatafeed({ fetchFn: okFetch(202) }),
      bybit: new BybitDatafeed({ fetchFn: okFetch(303) }),
      bitget: new BitgetDatafeed({
        fetchFn: async () => {
          throw new Error('offline');
        },
      }),
      gate: new GateDatafeed({ fetchFn: okFetch(505) }),
    });

    const bnHist = await hybrid.getHistory({ symbol: 'BINANCE:BTCUSDT.P', interval: '1h', limit: 1 });
    const okxHist = await hybrid.getHistory({ symbol: 'OKX:BTCUSDT.P', interval: '1h', limit: 1 });
    const bybitHist = await hybrid.getHistory({ symbol: 'BYBIT:BTCUSDT.P', interval: '1h', limit: 1 });
    expect(bnHist.bars[0].close).toBe(101);
    expect(okxHist.bars[0].close).toBe(202);
    expect(bybitHist.bars[0].close).toBe(303);

    const pings = await hybrid.pingExchanges();
    expect(pings.binance.ok).toBe(true);
    expect(pings.okx.ok).toBe(true);
    expect(pings.bybit.ok).toBe(true);
    expect(pings.bitget.ok).toBe(false);
    expect(pings.bitget.latencyMs).toBeNull();
    expect(pings.gate.ok).toBe(true);
  });
});
