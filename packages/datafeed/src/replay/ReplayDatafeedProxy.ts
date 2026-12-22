import type {
  Bar,
  BarCallback,
  HistoryRequest,
  HistoryResponse,
  IDatafeed,
  Interval,
  SymbolInfo,
  Ticker24h,
  TickerCallback,
} from '@tradiya/shared';

function normalizeReplaySymbol(symbol: string): string {
  return symbol.trim().toUpperCase().replace(/\s+/g, '');
}

export interface ReplayState {
  active: boolean;
  playing: boolean;
  symbol: string | null;
  interval: Interval | null;
  cutoffTime: number | null;
  currentBarTime: number | null;
  speedMultiplier: number;
  currentIndex: number;
  totalBars: number;
  subStep: number;
}

export type ReplayStateListener = (state: ReplayState) => void;

export interface ReplayDatafeedProxyOptions {
  /** Base duration (ms) for 1 full bar at 1x speed. Default: 1000ms (250ms per micro-step) */
  baseBarDurationMs?: number;
}

interface BarSubscription {
  symbol: string;
  interval: Interval;
  onBar: BarCallback;
  upstreamUnsub: (() => void) | null;
}

function findLastBarIndexAtOrBefore(bars: readonly Bar[], cutoffTime: number): number {
  let lo = 0;
  let hi = bars.length - 1;
  let ans = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >>> 1;
    if (bars[mid].time <= cutoffTime) {
      ans = mid;
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }
  return ans;
}

export class ReplayDatafeedProxy implements IDatafeed {
  public readonly id = 'replay-proxy';

  private readonly upstream: IDatafeed;
  private readonly baseBarDurationMs: number;
  private readonly stateListeners = new Set<ReplayStateListener>();
  private readonly barSubscriptions = new Set<BarSubscription>();

  private active = false;
  private playing = false;
  private replaySymbol: string | null = null;
  private replayInterval: Interval | null = null;
  private cutoffTime: number | null = null;
  private speedMultiplier = 1;
  private sourceBars: Bar[] = [];
  private currentIndex = -1;
  private subStep = 0; // 0 = bar completed, 1..3 = intra-bar micro-steps
  private currentPartialBar: Bar | null = null;
  private playTimer: ReturnType<typeof setInterval> | null = null;

  constructor(upstream: IDatafeed, options: ReplayDatafeedProxyOptions = {}) {
    this.upstream = upstream;
    this.baseBarDurationMs = Math.max(40, options.baseBarDurationMs ?? 1000);
  }

  public getState(): ReplayState {
    const currentBar =
      this.currentPartialBar ??
      (this.currentIndex >= 0 && this.currentIndex < this.sourceBars.length
        ? this.sourceBars[this.currentIndex]
        : null);

    return {
      active: this.active,
      playing: this.playing,
      symbol: this.replaySymbol,
      interval: this.replayInterval,
      cutoffTime: this.cutoffTime,
      currentBarTime: currentBar ? currentBar.time : null,
      speedMultiplier: this.speedMultiplier,
      currentIndex: this.currentIndex,
      totalBars: this.sourceBars.length,
      subStep: this.subStep,
    };
  }

  public onStateChange(cb: ReplayStateListener): () => void {
    this.stateListeners.add(cb);
    return () => {
      this.stateListeners.delete(cb);
    };
  }

  public startReplay(
    symbol: string,
    interval: Interval,
    cutoffTime: number,
    sourceBars: readonly Bar[],
  ): void {
    this.clearPlayTimer();
    const normalized = normalizeReplaySymbol(symbol);
    const sorted = [...sourceBars]
      .map((b) => ({ ...b }))
      .sort((a, b) => a.time - b.time);

    this.active = true;
    this.playing = false;
    this.replaySymbol = normalized;
    this.replayInterval = interval;
    this.sourceBars = sorted;
    this.speedMultiplier = 1;
    this.subStep = 0;
    this.currentPartialBar = null;
    this.currentIndex = findLastBarIndexAtOrBefore(sorted, cutoffTime);
    this.cutoffTime =
      this.currentIndex >= 0 ? sorted[this.currentIndex].time : cutoffTime;

    this.syncSubscriptions();
    this.notifyState();
  }

  public play(speedMultiplier = this.speedMultiplier): void {
    if (!this.active) return;

    const validSpeed = Number.isFinite(speedMultiplier) && speedMultiplier > 0 ? speedMultiplier : 1;
    this.speedMultiplier = validSpeed;

    if (this.isAtEnd()) {
      this.playing = false;
      this.clearPlayTimer();
      this.notifyState();
      return;
    }

    this.playing = true;
    this.clearPlayTimer();

    const stepMs = Math.max(16, Math.round(this.baseBarDurationMs / (4 * this.speedMultiplier)));
    this.playTimer = setInterval(() => {
      this.advanceMicroStep();
    }, stepMs);

    this.notifyState();
  }

  public pause(): void {
    if (!this.active) return;
    const wasPlaying = this.playing;
    this.playing = false;
    this.clearPlayTimer();
    if (wasPlaying) {
      this.notifyState();
    }
  }

  public stepForward(): Bar | null {
    if (!this.active) return null;

    // If mid-bar from auto-play micro-stepping, finish the current forming bar
    if (this.subStep > 0 && this.currentIndex >= 0 && this.currentIndex < this.sourceBars.length) {
      const completed = { ...this.sourceBars[this.currentIndex] };
      this.subStep = 0;
      this.currentPartialBar = null;
      this.cutoffTime = completed.time;
      this.emitBar(completed);
      if (this.isAtEnd()) {
        this.playing = false;
        this.clearPlayTimer();
      }
      this.notifyState();
      return completed;
    }

    if (this.currentIndex + 1 >= this.sourceBars.length) {
      this.playing = false;
      this.clearPlayTimer();
      this.notifyState();
      return null;
    }

    this.currentIndex += 1;
    this.subStep = 0;
    this.currentPartialBar = null;
    const bar = { ...this.sourceBars[this.currentIndex] };
    this.cutoffTime = bar.time;

    this.emitBar(bar);
    if (this.isAtEnd()) {
      this.playing = false;
      this.clearPlayTimer();
    }
    this.notifyState();
    return bar;
  }

  public seek(cutoffTime: number): void {
    if (!this.active) return;

    this.clearPlayTimer();
    this.playing = false;
    this.subStep = 0;
    this.currentPartialBar = null;
    this.currentIndex = findLastBarIndexAtOrBefore(this.sourceBars, cutoffTime);
    this.cutoffTime =
      this.currentIndex >= 0 ? this.sourceBars[this.currentIndex].time : cutoffTime;

    if (this.currentIndex >= 0) {
      this.emitBar({ ...this.sourceBars[this.currentIndex] });
    }
    this.notifyState();
  }

  public stopReplay(): void {
    if (!this.active) return;

    this.clearPlayTimer();
    this.active = false;
    this.playing = false;
    this.replaySymbol = null;
    this.replayInterval = null;
    this.cutoffTime = null;
    this.sourceBars = [];
    this.currentIndex = -1;
    this.subStep = 0;
    this.currentPartialBar = null;

    this.syncSubscriptions();
    this.notifyState();
  }

  // =========================================================================
  // IDatafeed implementation
  // =========================================================================

  public async getSymbols(query?: string): Promise<SymbolInfo[]> {
    return this.upstream.getSymbols(query);
  }

  public async resolveSymbol(symbol: string): Promise<SymbolInfo | null> {
    return this.upstream.resolveSymbol(symbol);
  }

  public async getHistory(req: HistoryRequest): Promise<HistoryResponse> {
    const reqSymbol = normalizeReplaySymbol(req.symbol);
    if (!this.active || !this.isReplayTarget(reqSymbol, req.interval)) {
      return this.upstream.getHistory(req);
    }

    if (this.currentIndex < 0 || this.sourceBars.length === 0) {
      return { bars: [], noMoreData: true };
    }

    const visibleEndIdx = this.currentIndex;
    const limit = Math.max(1, req.limit ?? 500);

    let endIdx = visibleEndIdx;
    if (req.to !== undefined) {
      endIdx = -1;
      for (let i = visibleEndIdx; i >= 0; i--) {
        if (this.sourceBars[i].time <= req.to) {
          endIdx = i;
          break;
        }
      }
    }

    if (endIdx < 0) {
      return { bars: [], noMoreData: true };
    }

    const startIdx = Math.max(0, endIdx - limit + 1);
    const bars: Bar[] = [];
    for (let i = startIdx; i <= endIdx; i++) {
      if (i === this.currentIndex && this.currentPartialBar) {
        bars.push({ ...this.currentPartialBar });
      } else {
        bars.push({ ...this.sourceBars[i] });
      }
    }

    return {
      bars,
      noMoreData: startIdx === 0,
    };
  }

  public subscribeBars(
    symbol: string,
    interval: Interval,
    onBar: BarCallback,
  ): () => void {
    const normalized = normalizeReplaySymbol(symbol);
    const sub: BarSubscription = {
      symbol: normalized,
      interval,
      onBar,
      upstreamUnsub: null,
    };

    if (!this.isReplayActiveFor(normalized, interval)) {
      sub.upstreamUnsub = this.upstream.subscribeBars(symbol, interval, (bar) => {
        if (!this.isReplayActiveFor(normalized, interval)) {
          onBar(bar);
        }
      });
    }

    this.barSubscriptions.add(sub);

    return () => {
      if (!this.barSubscriptions.has(sub)) return;
      this.barSubscriptions.delete(sub);
      sub.upstreamUnsub?.();
      sub.upstreamUnsub = null;
    };
  }

  public async getTickers(symbols: string[]): Promise<Ticker24h[]> {
    if (this.upstream.getTickers) {
      return this.upstream.getTickers(symbols);
    }
    return [];
  }

  public subscribeTickers(
    symbols: string[],
    onTicker: TickerCallback,
  ): () => void {
    if (this.upstream.subscribeTickers) {
      return this.upstream.subscribeTickers(symbols, onTicker);
    }
    return () => {};
  }

  // =========================================================================
  // Internal helpers
  // =========================================================================

  private isReplayTarget(normalizedSymbol: string, interval: Interval): boolean {
    return (
      this.replaySymbol === normalizedSymbol &&
      this.replayInterval === interval
    );
  }

  private isReplayActiveFor(normalizedSymbol: string, interval: Interval): boolean {
    return this.active && this.isReplayTarget(normalizedSymbol, interval);
  }

  private isAtEnd(): boolean {
    return this.currentIndex >= this.sourceBars.length - 1 && this.subStep === 0;
  }

  private advanceMicroStep(): void {
    if (!this.active || !this.playing) return;

    if (this.subStep === 0) {
      // Begin next bar at step 1 (open)
      if (this.currentIndex + 1 >= this.sourceBars.length) {
        this.playing = false;
        this.clearPlayTimer();
        this.notifyState();
        return;
      }
      this.currentIndex += 1;
      this.subStep = 1;
    } else {
      this.subStep += 1;
    }

    const target = this.sourceBars[this.currentIndex];
    const isBullish = target.close >= target.open;
    let synthesized: Bar;

    if (this.subStep === 1) {
      // Micro-step 1: Open
      synthesized = {
        time: target.time,
        open: target.open,
        high: target.open,
        low: target.open,
        close: target.open,
        volume: Number((target.volume * 0.25).toFixed(4)),
      };
      this.currentPartialBar = synthesized;
    } else if (this.subStep === 2) {
      // Micro-step 2: First extreme (low for bullish, high for bearish)
      const firstExtreme = isBullish ? target.low : target.high;
      synthesized = {
        time: target.time,
        open: target.open,
        high: Math.max(target.open, firstExtreme),
        low: Math.min(target.open, firstExtreme),
        close: firstExtreme,
        volume: Number((target.volume * 0.5).toFixed(4)),
      };
      this.currentPartialBar = synthesized;
    } else if (this.subStep === 3) {
      // Micro-step 3: Second extreme (high for bullish, low for bearish)
      const secondExtreme = isBullish ? target.high : target.low;
      synthesized = {
        time: target.time,
        open: target.open,
        high: target.high,
        low: target.low,
        close: secondExtreme,
        volume: Number((target.volume * 0.75).toFixed(4)),
      };
      this.currentPartialBar = synthesized;
    } else {
      // Micro-step 4: Close (bar finalized)
      synthesized = { ...target };
      this.subStep = 0;
      this.currentPartialBar = null;
    }

    this.cutoffTime = synthesized.time;
    this.emitBar(synthesized);

    if (this.isAtEnd()) {
      this.playing = false;
      this.clearPlayTimer();
    }

    this.notifyState();
  }

  private emitBar(bar: Bar): void {
    if (!this.replaySymbol || !this.replayInterval) return;
    for (const sub of this.barSubscriptions) {
      if (this.isReplayTarget(sub.symbol, sub.interval)) {
        sub.onBar({ ...bar });
      }
    }
  }

  private syncSubscriptions(): void {
    for (const sub of this.barSubscriptions) {
      const shouldBeMuted = this.isReplayActiveFor(sub.symbol, sub.interval);
      if (shouldBeMuted && sub.upstreamUnsub) {
        sub.upstreamUnsub();
        sub.upstreamUnsub = null;
      } else if (!shouldBeMuted && !sub.upstreamUnsub) {
        sub.upstreamUnsub = this.upstream.subscribeBars(
          sub.symbol,
          sub.interval,
          (bar) => {
            if (!this.isReplayActiveFor(sub.symbol, sub.interval)) {
              sub.onBar(bar);
            }
          },
        );
      }
    }
  }

  private clearPlayTimer(): void {
    if (this.playTimer !== null) {
      clearInterval(this.playTimer);
      this.playTimer = null;
    }
  }

  private notifyState(): void {
    const snapshot = this.getState();
    for (const cb of this.stateListeners) {
      cb(snapshot);
    }
  }
}
