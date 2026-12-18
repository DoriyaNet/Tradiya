import type {
  Bar,
  BarCallback,
  DataSourceKind,
  HistoryRequest,
  HistoryResponse,
  IDatafeed,
  Interval,
  SymbolInfo,
  Ticker24h,
  TickerCallback,
} from '@tradiya/shared';
import { BinanceDatafeed, type BinanceDatafeedOptions } from './binance/BinanceDatafeed';
import { MockDatafeed, type MockDatafeedOptions } from './mock/MockDatafeed';
import { OkxDatafeed, type OkxDatafeedOptions } from './okx/OkxDatafeed';
import { DatafeedError } from './utils';

export interface HybridDatafeedOptions {
  initialSource?: DataSourceKind;
  fallbackToMock?: boolean;
  mockOptions?: MockDatafeedOptions;
  binanceOptions?: BinanceDatafeedOptions;
  okxOptions?: OkxDatafeedOptions;
  mock?: MockDatafeed;
  binance?: BinanceDatafeed;
  okx?: OkxDatafeed;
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

    // Rebind active subscriptions to the newly selected source
    const active = this.getActiveDatafeed();
    for (const sub of this.barSubs) {
      sub.unsub();
      sub.unsub = active.subscribeBars(sub.symbol, sub.interval, sub.onBar);
    }
    for (const sub of this.tickerSubs) {
      sub.unsub();
      sub.unsub = active.subscribeTickers
        ? active.subscribeTickers(sub.symbols, sub.onTicker)
        : () => {};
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
  }

  public getActiveDatafeed(): IDatafeed {
    switch (this.sourceKind) {
      case 'binance':
        return this.binance;
      case 'okx':
        return this.okx;
      case 'mock':
      default:
        return this.mock;
    }
  }

  public async getSymbols(query?: string): Promise<SymbolInfo[]> {
    return this.withFallback(
      (df) => df.getSymbols(query),
      () => this.mock.getSymbols(query),
    );
  }

  public async resolveSymbol(symbol: string): Promise<SymbolInfo | null> {
    return this.withFallback(
      (df) => df.resolveSymbol(symbol),
      () => this.mock.resolveSymbol(symbol),
    );
  }

  public async getHistory(req: HistoryRequest): Promise<HistoryResponse> {
    return this.withFallback(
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
    return this.withFallback(
      (df) => (df.getTickers ? df.getTickers(symbols) : this.mock.getTickers(symbols)),
      () => this.mock.getTickers(symbols),
    );
  }

  public subscribeBars(
    symbol: string,
    interval: Interval,
    onBar: BarCallback,
  ): () => void {
    const active = this.getActiveDatafeed();
    const record: ActiveBarSub = {
      symbol,
      interval,
      onBar,
      unsub: active.subscribeBars(symbol, interval, onBar),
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
    const active = this.getActiveDatafeed();
    const record: ActiveTickerSub = {
      symbols: [...symbols],
      onTicker,
      unsub: active.subscribeTickers
        ? active.subscribeTickers(symbols, onTicker)
        : () => {},
    };
    this.tickerSubs.add(record);

    return () => {
      if (!this.tickerSubs.has(record)) return;
      this.tickerSubs.delete(record);
      record.unsub();
    };
  }

  private async withFallback<T>(
    run: (df: IDatafeed) => Promise<T>,
    fallbackRun: () => Promise<T>,
  ): Promise<T> {
    const currentSource = this.sourceKind;
    const active = this.getActiveDatafeed();
    try {
      const result = await run(active);
      this.lastError = null;
      return result;
    } catch (err) {
      const wrapped =
        err instanceof DatafeedError
          ? err
          : new DatafeedError(
              currentSource,
              err instanceof Error ? err.message : String(err),
              err,
            );
      this.lastError = wrapped;
      this.onErrorCb?.(wrapped, currentSource);

      if (this.fallbackToMock && currentSource !== 'mock') {
        return fallbackRun();
      }
      throw wrapped;
    }
  }
}
