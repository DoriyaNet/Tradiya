import {
  ALL_MARKET_EXCHANGES,
  parseQualifiedSymbol,
  type Bar,
  type BarCallback,
  type DataSourceKind,
  type ExchangePingResult,
  type HistoryRequest,
  type HistoryResponse,
  type IDatafeed,
  type Interval,
  type MarketExchangeId,
  type SymbolInfo,
  type Ticker24h,
  type TickerCallback,
} from '@tradiya/shared';
import { BinanceDatafeed, type BinanceDatafeedOptions } from './binance/BinanceDatafeed';
import { BitgetDatafeed, type BitgetDatafeedOptions } from './bitget/BitgetDatafeed';
import { BybitDatafeed, type BybitDatafeedOptions } from './bybit/BybitDatafeed';
import { GateDatafeed, type GateDatafeedOptions } from './gate/GateDatafeed';
import { MockDatafeed, type MockDatafeedOptions } from './mock/MockDatafeed';
import { OkxDatafeed, type OkxDatafeedOptions } from './okx/OkxDatafeed';
import { DatafeedError } from './utils';

export interface HybridDatafeedOptions {
  initialSource?: DataSourceKind;
  fallbackToMock?: boolean;
  mockOptions?: MockDatafeedOptions;
  binanceOptions?: BinanceDatafeedOptions;
  okxOptions?: OkxDatafeedOptions;
  bybitOptions?: BybitDatafeedOptions;
  bitgetOptions?: BitgetDatafeedOptions;
  gateOptions?: GateDatafeedOptions;
  mock?: MockDatafeed;
  binance?: BinanceDatafeed;
  okx?: OkxDatafeed;
  bybit?: BybitDatafeed;
  bitget?: BitgetDatafeed;
  gate?: GateDatafeed;
  onError?: (error: Error, source: DataSourceKind) => void;
  onSourceChange?: (source: DataSourceKind) => void;
}

interface ActiveBarSub {
  symbol: string;
  interval: Interval;
  onBar: BarCallback;
  unsub: () => void;
}

interface ActiveTickerSub {
  symbols: string[];
  onTicker: TickerCallback;
  unsub: () => void;
}

export class HybridDatafeed implements IDatafeed {
  public readonly id = 'hybrid';

  public readonly mock: MockDatafeed;
  public readonly binance: BinanceDatafeed;
  public readonly okx: OkxDatafeed;
  public readonly bybit: BybitDatafeed;
  public readonly bitget: BitgetDatafeed;
  public readonly gate: GateDatafeed;

  private sourceKind: DataSourceKind;
  private fallbackToMock: boolean;
  private lastError: Error | null = null;
  private readonly onErrorCb?: (error: Error, source: DataSourceKind) => void;
  private readonly onSourceChangeCb?: (source: DataSourceKind) => void;

  private readonly barSubs = new Set<ActiveBarSub>();
  private readonly tickerSubs = new Set<ActiveTickerSub>();

  constructor(options: HybridDatafeedOptions = {}) {
    this.mock = options.mock ?? new MockDatafeed(options.mockOptions);
    this.binance = options.binance ?? new BinanceDatafeed(options.binanceOptions);
    this.okx = options.okx ?? new OkxDatafeed(options.okxOptions);
    this.bybit = options.bybit ?? new BybitDatafeed(options.bybitOptions);
    this.bitget = options.bitget ?? new BitgetDatafeed(options.bitgetOptions);
    this.gate = options.gate ?? new GateDatafeed(options.gateOptions);
    this.sourceKind = options.initialSource ?? 'mock';
    this.fallbackToMock = options.fallbackToMock ?? false;
    this.onErrorCb = options.onError;
    this.onSourceChangeCb = options.onSourceChange;
  }

  public getSource(): DataSourceKind {
    return this.sourceKind;
  }

  public setSource(kind: DataSourceKind): void {
    if (this.sourceKind === kind) return;
    this.sourceKind = kind;
    this.lastError = null;

    // Rebind active subscriptions respecting qualified per-symbol exchanges
    for (const sub of this.barSubs) {
      sub.unsub();
      const { feed } = this.resolveFeedForSymbol(sub.symbol);
      sub.unsub = feed.subscribeBars(sub.symbol, sub.interval, sub.onBar);
    }
    for (const sub of this.tickerSubs) {
      sub.unsub();
      sub.unsub = this.bindGroupedTickerSubs(sub.symbols, sub.onTicker);
    }

    this.onSourceChangeCb?.(kind);
  }

  public setFallbackToMock(enabled: boolean): void {
    this.fallbackToMock = enabled;
  }

  public getLastError(): Error | null {
    return this.lastError;
  }

  public setCustomFetch(fn: typeof fetch | undefined): void {
    this.binance.setCustomFetch(fn);
    this.okx.setCustomFetch(fn);
    this.bybit.setCustomFetch(fn);
    this.bitget.setCustomFetch(fn);
    this.gate.setCustomFetch(fn);
  }

  public getExchangeDatafeed(id: MarketExchangeId): IDatafeed {
    switch (id) {
      case 'binance':
        return this.binance;
      case 'okx':
        return this.okx;
      case 'bybit':
        return this.bybit;
      case 'bitget':
        return this.bitget;
      case 'gate':
        return this.gate;
    }
  }

  public getActiveDatafeed(): IDatafeed {
    if (this.sourceKind === 'mock') {
      return this.mock;
    }
    return this.getExchangeDatafeed(this.sourceKind);
  }

  public resolveFeedForSymbol(symbol: string): {
    feed: IDatafeed;
    source: DataSourceKind;
  } {
    if (this.sourceKind === 'mock') {
      return { feed: this.mock, source: 'mock' };
    }
    const parsed = parseQualifiedSymbol(symbol);
    if (parsed.exchange) {
      return {
        feed: this.getExchangeDatafeed(parsed.exchange),
        source: parsed.exchange,
      };
    }
    return {
      feed: this.getActiveDatafeed(),
      source: this.sourceKind,
    };
  }

  public async pingExchanges(): Promise<Record<MarketExchangeId, ExchangePingResult>> {
    const entries = await Promise.all(
      ALL_MARKET_EXCHANGES.map(async (exchange): Promise<ExchangePingResult> => {
        const df = this.getExchangeDatafeed(exchange);
        try {
          const latencyMs = df.ping ? await df.ping() : 0;
          return {
            exchange,
            ok: true,
            latencyMs,
            checkedAt: Date.now(),
          };
        } catch {
          return {
            exchange,
            ok: false,
            latencyMs: null,
            checkedAt: Date.now(),
          };
        }
      }),
    );

    const out = {} as Record<MarketExchangeId, ExchangePingResult>;
    for (const item of entries) {
      out[item.exchange] = item;
    }
    return out;
  }

  public async getSymbols(query?: string): Promise<SymbolInfo[]> {
    return this.withFallback(
      this.sourceKind,
      this.getActiveDatafeed(),
      (df) => df.getSymbols(query),
      () => this.mock.getSymbols(query),
    );
  }

  public async resolveSymbol(symbol: string): Promise<SymbolInfo | null> {
    const { feed, source } = this.resolveFeedForSymbol(symbol);
    return this.withFallback(
      source,
      feed,
      (df) => df.resolveSymbol(symbol),
      () => this.mock.resolveSymbol(symbol),
    );
  }

  public async getHistory(req: HistoryRequest): Promise<HistoryResponse> {
    const { feed, source } = this.resolveFeedForSymbol(req.symbol);
    return this.withFallback(
      source,
      feed,
      (df) => df.getHistory(req),
      () => this.mock.getHistory(req),
    );
  }

  public async getBenchmarkBars(
    symbol: string,
    interval: Interval,
    count = 50_000,
  ): Promise<Bar[]> {
    return this.mock.getBenchmarkBars(symbol, interval, count);
  }

  public async getTickers(symbols: string[]): Promise<Ticker24h[]> {
    if (symbols.length === 0) return [];
    if (this.sourceKind === 'mock') {
      return this.mock.getTickers(symbols);
    }

    const grouped = new Map<DataSourceKind, string[]>();
    for (const sym of symbols) {
      const { source } = this.resolveFeedForSymbol(sym);
      const list = grouped.get(source) ?? [];
      list.push(sym);
      grouped.set(source, list);
    }

    const results = await Promise.all(
      Array.from(grouped.entries()).map(async ([source, list]) => {
        const feed = source === 'mock' ? this.mock : this.getExchangeDatafeed(source);
        return this.withFallback(
          source,
          feed,
          (df) => (df.getTickers ? df.getTickers(list) : this.mock.getTickers(list)),
          () => this.mock.getTickers(list),
        );
      }),
    );

    return results.flat();
  }

  public subscribeBars(
    symbol: string,
    interval: Interval,
    onBar: BarCallback,
  ): () => void {
    const { feed } = this.resolveFeedForSymbol(symbol);
    const record: ActiveBarSub = {
      symbol,
      interval,
      onBar,
      unsub: feed.subscribeBars(symbol, interval, onBar),
    };
    this.barSubs.add(record);

    return () => {
      if (!this.barSubs.has(record)) return;
      this.barSubs.delete(record);
      record.unsub();
    };
  }

  public subscribeTickers(
    symbols: string[],
    onTicker: TickerCallback,
  ): () => void {
    const record: ActiveTickerSub = {
      symbols: [...symbols],
      onTicker,
      unsub: this.bindGroupedTickerSubs(symbols, onTicker),
    };
    this.tickerSubs.add(record);

    return () => {
      if (!this.tickerSubs.has(record)) return;
      this.tickerSubs.delete(record);
      record.unsub();
    };
  }

  private bindGroupedTickerSubs(
    symbols: string[],
    onTicker: TickerCallback,
  ): () => void {
    if (symbols.length === 0) return () => {};
    if (this.sourceKind === 'mock') {
      return this.mock.subscribeTickers(symbols, onTicker);
    }

    const grouped = new Map<DataSourceKind, string[]>();
    for (const sym of symbols) {
      const { source } = this.resolveFeedForSymbol(sym);
      const list = grouped.get(source) ?? [];
      list.push(sym);
      grouped.set(source, list);
    }

    const unsubs: Array<() => void> = [];
    for (const [source, list] of grouped.entries()) {
      const feed = source === 'mock' ? this.mock : this.getExchangeDatafeed(source);
      if (feed.subscribeTickers) {
        unsubs.push(feed.subscribeTickers(list, onTicker));
      }
    }

    return () => {
      for (const fn of unsubs) fn();
    };
  }

  private async withFallback<T>(
    source: DataSourceKind,
    active: IDatafeed,
    run: (df: IDatafeed) => Promise<T>,
    fallbackRun: () => Promise<T>,
  ): Promise<T> {
    try {
      const result = await run(active);
      this.lastError = null;
      return result;
    } catch (err) {
      const wrapped =
        err instanceof DatafeedError
          ? err
          : new DatafeedError(
              source,
              err instanceof Error ? err.message : String(err),
              err,
            );
      this.lastError = wrapped;
      this.onErrorCb?.(wrapped, source);

      if (this.fallbackToMock && source !== 'mock') {
        return fallbackRun();
      }
      throw wrapped;
    }
  }
}
