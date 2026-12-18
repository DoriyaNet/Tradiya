import type { Bar } from '@tradiya/shared';

const INITIAL_CAPACITY = 1024;
const CHUNK_SIZE = 64;

export interface RangeMinMax {
  min: number;
  max: number;
}

/**
 * Columnar Float64Array storage for OHLCV bars with 64-bar min/max chunk caching
 * and lazy Heikin Ashi computation.
 */
export class ColumnarBarStore {
  private _capacity: number;
  private _length = 0;

  private _times: Float64Array;
  private _opens: Float64Array;
  private _highs: Float64Array;
  private _lows: Float64Array;
  private _closes: Float64Array;
  private _volumes: Float64Array;

  private _chunkMins: Float64Array;
  private _chunkMaxs: Float64Array;
  private _chunkCount = 0;

  private _haDirty = true;
  private _haLength = 0;
  private _haOpens = new Float64Array(0);
  private _haHighs = new Float64Array(0);
  private _haLows = new Float64Array(0);
  private _haCloses = new Float64Array(0);

  constructor(initialCapacity: number = INITIAL_CAPACITY) {
    this._capacity = Math.max(64, initialCapacity);
    this._times = new Float64Array(this._capacity);
    this._opens = new Float64Array(this._capacity);
    this._highs = new Float64Array(this._capacity);
    this._lows = new Float64Array(this._capacity);
    this._closes = new Float64Array(this._capacity);
    this._volumes = new Float64Array(this._capacity);

    const chunkCap = Math.ceil(this._capacity / CHUNK_SIZE);
    this._chunkMins = new Float64Array(chunkCap);
    this._chunkMaxs = new Float64Array(chunkCap);
  }

  get length(): number {
    return this._length;
  }

  get times(): Float64Array {
    return this._times;
  }

  get opens(): Float64Array {
    return this._opens;
  }

  get highs(): Float64Array {
    return this._highs;
  }

  get lows(): Float64Array {
    return this._lows;
  }

  get closes(): Float64Array {
    return this._closes;
  }

  get volumes(): Float64Array {
    return this._volumes;
  }

  private ensureCapacity(required: number): void {
    if (required <= this._capacity) return;

    let newCap = this._capacity;
    while (newCap < required) {
      newCap *= 2;
    }

    const nextTimes = new Float64Array(newCap);
    const nextOpens = new Float64Array(newCap);
    const nextHighs = new Float64Array(newCap);
    const nextLows = new Float64Array(newCap);
    const nextCloses = new Float64Array(newCap);
    const nextVolumes = new Float64Array(newCap);

    nextTimes.set(this._times.subarray(0, this._length));
    nextOpens.set(this._opens.subarray(0, this._length));
    nextHighs.set(this._highs.subarray(0, this._length));
    nextLows.set(this._lows.subarray(0, this._length));
    nextCloses.set(this._closes.subarray(0, this._length));
    nextVolumes.set(this._volumes.subarray(0, this._length));

    this._times = nextTimes;
    this._opens = nextOpens;
    this._highs = nextHighs;
    this._lows = nextLows;
    this._closes = nextCloses;
    this._volumes = nextVolumes;
    this._capacity = newCap;

    const newChunkCap = Math.ceil(newCap / CHUNK_SIZE);
    if (newChunkCap > this._chunkMins.length) {
      const nextChunkMins = new Float64Array(newChunkCap);
      const nextChunkMaxs = new Float64Array(newChunkCap);
      nextChunkMins.set(this._chunkMins.subarray(0, this._chunkCount));
      nextChunkMaxs.set(this._chunkMaxs.subarray(0, this._chunkCount));
      this._chunkMins = nextChunkMins;
      this._chunkMaxs = nextChunkMaxs;
    }
  }

  private writeAt(index: number, bar: Bar): void {
    this._times[index] = bar.time;
    this._opens[index] = bar.open;
    this._highs[index] = bar.high;
    this._lows[index] = bar.low;
    this._closes[index] = bar.close;
    this._volumes[index] = bar.volume;
  }

  private rebuildChunks(): void {
    this._chunkCount = Math.ceil(this._length / CHUNK_SIZE);
    if (this._chunkCount > this._chunkMins.length) {
      this._chunkMins = new Float64Array(this._chunkCount);
      this._chunkMaxs = new Float64Array(this._chunkCount);
    }
    for (let c = 0; c < this._chunkCount; c++) {
      this.recomputeChunk(c);
    }
  }

  private recomputeChunk(chunkIdx: number): void {
    const start = chunkIdx * CHUNK_SIZE;
    const end = Math.min(this._length, start + CHUNK_SIZE);
    if (start >= end) return;
    let min = Infinity;
    let max = -Infinity;
    for (let i = start; i < end; i++) {
      const lo = this._lows[i];
      const hi = this._highs[i];
      if (lo < min) min = lo;
      if (hi > max) max = hi;
    }
    this._chunkMins[chunkIdx] = min;
    this._chunkMaxs[chunkIdx] = max;
  }

  private static normalizeBars(bars: Bar[]): Bar[] {
    if (bars.length <= 1) return bars.slice();

    let sorted = true;
    for (let i = 1; i < bars.length; i++) {
      if (bars[i].time <= bars[i - 1].time) {
        sorted = false;
        break;
      }
    }
    if (sorted) return bars;

    const copy = bars.slice().sort((a, b) => a.time - b.time);
    const deduped: Bar[] = [];
    for (let i = 0; i < copy.length; i++) {
      const b = copy[i];
      if (deduped.length > 0 && deduped[deduped.length - 1].time === b.time) {
        deduped[deduped.length - 1] = b;
      } else {
        deduped.push(b);
      }
    }
    return deduped;
  }

  setBars(bars: Bar[]): void {
    const normalized = ColumnarBarStore.normalizeBars(bars);
    this._length = 0;
    this.ensureCapacity(Math.max(INITIAL_CAPACITY, normalized.length));

    for (let i = 0; i < normalized.length; i++) {
      this.writeAt(i, normalized[i]);
    }
    this._length = normalized.length;
    this.rebuildChunks();
    this._haDirty = true;
  }

  /**
   * Prepends historical bars older than the current first bar, deduplicating by timestamp.
   * Returns the number of newly prepended bars.
   */
  prependBars(bars: Bar[]): number {
    if (bars.length === 0) return 0;

    if (this._length === 0) {
      this.setBars(bars);
      return this._length;
    }

    const normalized = ColumnarBarStore.normalizeBars(bars);
    const firstExistingTime = this._times[0];

    let cutCount = 0;
    while (cutCount < normalized.length && normalized[cutCount].time < firstExistingTime) {
      cutCount++;
    }
    if (cutCount === 0) return 0;

    const newLength = this._length + cutCount;
    this.ensureCapacity(newLength);

    // Shift existing data right by cutCount
    this._times.copyWithin(cutCount, 0, this._length);
    this._opens.copyWithin(cutCount, 0, this._length);
    this._highs.copyWithin(cutCount, 0, this._length);
    this._lows.copyWithin(cutCount, 0, this._length);
    this._closes.copyWithin(cutCount, 0, this._length);
    this._volumes.copyWithin(cutCount, 0, this._length);

    for (let i = 0; i < cutCount; i++) {
      this.writeAt(i, normalized[i]);
    }

    this._length = newLength;
    this.rebuildChunks();
    this._haDirty = true;
    return cutCount;
  }

  /**
   * Updates the latest bar if bar.time === lastTime, or appends if bar.time > lastTime.
   */
  updateBar(bar: Bar): 'append' | 'update' | 'ignore' {
    if (this._length === 0) {
      this.ensureCapacity(1);
      this.writeAt(0, bar);
      this._length = 1;
      this._chunkCount = 1;
      this._chunkMins[0] = bar.low;
      this._chunkMaxs[0] = bar.high;
      this._haDirty = true;
      return 'append';
    }

    const lastIdx = this._length - 1;
    const lastTime = this._times[lastIdx];

    if (bar.time === lastTime) {
      this.writeAt(lastIdx, bar);
      const chunkIdx = Math.floor(lastIdx / CHUNK_SIZE);
      this.recomputeChunk(chunkIdx);
      this._haDirty = true;
      return 'update';
    }

    if (bar.time > lastTime) {
      this.ensureCapacity(this._length + 1);
      const idx = this._length;
      this.writeAt(idx, bar);
      this._length = idx + 1;

      const chunkIdx = Math.floor(idx / CHUNK_SIZE);
      if (chunkIdx >= this._chunkCount) {
        this._chunkCount = chunkIdx + 1;
        this._chunkMins[chunkIdx] = bar.low;
        this._chunkMaxs[chunkIdx] = bar.high;
      } else {
        if (bar.low < this._chunkMins[chunkIdx]) this._chunkMins[chunkIdx] = bar.low;
        if (bar.high > this._chunkMaxs[chunkIdx]) this._chunkMaxs[chunkIdx] = bar.high;
      }

      this._haDirty = true;
      return 'append';
    }

    return 'ignore';
  }

  getBar(index: number): Bar | null {
    if (index < 0 || index >= this._length) return null;
    return {
      time: this._times[index],
      open: this._opens[index],
      high: this._highs[index],
      low: this._lows[index],
      close: this._closes[index],
      volume: this._volumes[index],
    };
  }

  getAllBars(): Bar[] {
    const out: Bar[] = new Array(this._length);
    for (let i = 0; i < this._length; i++) {
      out[i] = {
        time: this._times[i],
        open: this._opens[i],
        high: this._highs[i],
        low: this._lows[i],
        close: this._closes[i],
        volume: this._volumes[i],
      };
    }
    return out;
  }

  /**
   * Fast O(N/64 + 64) range min/max query using the 64-bar chunk cache.
   */
  getRangeMinMax(from: number, to: number): RangeMinMax | null {
    if (this._length === 0) return null;
    const start = Math.max(0, Math.floor(from));
    const end = Math.min(this._length - 1, Math.floor(to));
    if (start > end) return null;

    let min = Infinity;
    let max = -Infinity;

    const startChunk = Math.floor(start / CHUNK_SIZE);
    const endChunk = Math.floor(end / CHUNK_SIZE);

    if (startChunk === endChunk) {
      for (let i = start; i <= end; i++) {
        const lo = this._lows[i];
        const hi = this._highs[i];
        if (lo < min) min = lo;
        if (hi > max) max = hi;
      }
      return { min, max };
    }

    const headEnd = (startChunk + 1) * CHUNK_SIZE;
    for (let i = start; i < headEnd; i++) {
      const lo = this._lows[i];
      const hi = this._highs[i];
      if (lo < min) min = lo;
      if (hi > max) max = hi;
    }

    for (let c = startChunk + 1; c < endChunk; c++) {
      const cMin = this._chunkMins[c];
      const cMax = this._chunkMaxs[c];
      if (cMin < min) min = cMin;
      if (cMax > max) max = cMax;
    }

    const tailStart = endChunk * CHUNK_SIZE;
    for (let i = tailStart; i <= end; i++) {
      const lo = this._lows[i];
      const hi = this._highs[i];
      if (lo < min) min = lo;
      if (hi > max) max = hi;
    }

    return { min, max };
  }

  findIndexByTime(time: number): number {
    let lo = 0;
    let hi = this._length - 1;
    while (lo <= hi) {
      const mid = (lo + hi) >>> 1;
      const t = this._times[mid];
      if (t === time) return mid;
      if (t < time) lo = mid + 1;
      else hi = mid - 1;
    }
    return -1;
  }

  findNearestIndexByTime(time: number): number {
    if (this._length === 0) return -1;
    if (time <= this._times[0]) return 0;
    if (time >= this._times[this._length - 1]) return this._length - 1;

    let lo = 0;
    let hi = this._length - 1;
    while (lo <= hi) {
      const mid = (lo + hi) >>> 1;
      const t = this._times[mid];
      if (t === time) return mid;
      if (t < time) lo = mid + 1;
      else hi = mid - 1;
    }

    const leftDist = Math.abs(time - this._times[hi]);
    const rightDist = Math.abs(this._times[lo] - time);
    return leftDist <= rightDist ? hi : lo;
  }

  private ensureHeikinAshi(): void {
    if (!this._haDirty && this._haLength === this._length) return;

    const len = this._length;
    if (this._haOpens.length < len) {
      const cap = Math.max(this._capacity, len);
      this._haOpens = new Float64Array(cap);
      this._haHighs = new Float64Array(cap);
      this._haLows = new Float64Array(cap);
      this._haCloses = new Float64Array(cap);
    }

    for (let i = 0; i < len; i++) {
      const o = this._opens[i];
      const h = this._highs[i];
      const l = this._lows[i];
      const c = this._closes[i];

      const haClose = (o + h + l + c) * 0.25;
      const haOpen =
        i === 0 ? (o + c) * 0.5 : (this._haOpens[i - 1] + this._haCloses[i - 1]) * 0.5;
      const haHigh = Math.max(h, haOpen, haClose);
      const haLow = Math.min(l, haOpen, haClose);

      this._haOpens[i] = haOpen;
      this._haHighs[i] = haHigh;
      this._haLows[i] = haLow;
      this._haCloses[i] = haClose;
    }

    this._haLength = len;
    this._haDirty = false;
  }

  /**
   * Returns Heikin Ashi bars for the inclusive index range [from, to].
   */
  getHeikinAshi(from: number, to: number): Bar[] {
    if (this._length === 0) return [];
    const start = Math.max(0, Math.floor(from));
    const end = Math.min(this._length - 1, Math.floor(to));
    if (start > end) return [];

    this.ensureHeikinAshi();
    const out: Bar[] = new Array(end - start + 1);
    for (let i = start; i <= end; i++) {
      out[i - start] = {
        time: this._times[i],
        open: this._haOpens[i],
        high: this._haHighs[i],
        low: this._haLows[i],
        close: this._haCloses[i],
        volume: this._volumes[i],
      };
    }
    return out;
  }

  /**
   * Direct typed-array accessors for zero-allocation Heikin Ashi rendering.
   */
  getHeikinAshiArrays(): {
    opens: Float64Array;
    highs: Float64Array;
    lows: Float64Array;
    closes: Float64Array;
  } {
    this.ensureHeikinAshi();
    return {
      opens: this._haOpens,
      highs: this._haHighs,
      lows: this._haLows,
      closes: this._haCloses,
    };
  }
}
