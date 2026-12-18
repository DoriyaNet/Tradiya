import {
  heatmapIntervalToSeconds,
  type OrderflowHeatmapInterval,
} from '@tradiya/shared';
import type { IRendererBackend } from '../renderer/IRendererBackend';
import type { PriceScale } from '../model/PriceScale';

/**
 * Reusable zero-GC typed-array geometry buffer for colored rectangle batches.
 */
export class RectBatchBuffer {
  rects: Float32Array;
  colors: Uint8Array;
  count = 0;

  constructor(initialCapacity: number = 4096) {
    const cap = Math.max(64, initialCapacity);
    this.rects = new Float32Array(cap * 4);
    this.colors = new Uint8Array(cap);
  }

  reset(): void {
    this.count = 0;
  }

  push(x: number, y: number, w: number, h: number, colorIdx: number): void {
    const idx = this.count;
    if (idx >= this.colors.length) {
      const nextCap = this.colors.length * 2;
      const nextRects = new Float32Array(nextCap * 4);
      nextRects.set(this.rects);
      const nextColors = new Uint8Array(nextCap);
      nextColors.set(this.colors);
      this.rects = nextRects;
      this.colors = nextColors;
    }
    const base = idx * 4;
    this.rects[base] = x;
    this.rects[base + 1] = y;
    this.rects[base + 2] = w;
    this.rects[base + 3] = h;
    this.colors[idx] = colorIdx & 0xff;
    this.count = idx + 1;
  }
}

export function getVisibleBinBounds(
  priceMin: number,
  priceStep: number,
  binCount: number,
  priceScale: PriceScale,
  height: number,
): { minVisBin: number; maxVisBin: number } | null {
  if (!(priceStep > 0) || binCount <= 0 || height <= 0) return null;
  const pA = priceScale.yToPrice(0, height);
  const pB = priceScale.yToPrice(height, height);
  const visMin = Math.min(pA, pB);
  const visMax = Math.max(pA, pB);

  const minVisBin = Math.max(0, Math.floor((visMin - priceMin) / priceStep) - 1);
  const maxVisBin = Math.min(binCount - 1, Math.ceil((visMax - priceMin) / priceStep) + 1);
  if (minVisBin > maxVisBin) return null;
  return { minVisBin, maxVisBin };
}

export function fillBinYEdges(
  buffer: Float32Array<ArrayBuffer>,
  minBin: number,
  maxBin: number,
  priceMin: number,
  priceStep: number,
  priceScale: PriceScale,
  height: number,
): Float32Array<ArrayBuffer> {
  const needed = maxBin + 2;
  const out = buffer.length < needed ? new Float32Array(Math.max(needed, buffer.length * 2)) : buffer;
  for (let b = minBin; b <= maxBin + 1; b++) {
    out[b] = priceScale.priceToY(priceMin + b * priceStep, height);
  }
  return out;
}

export function flushRectBatch(
  backend: IRendererBackend,
  buf: RectBatchBuffer,
  palette: readonly string[],
): void {
  if (buf.count <= 0) return;
  if (backend.fillColoredRectsBatch) {
    backend.fillColoredRectsBatch(buf.rects, buf.colors, palette, buf.count);
    return;
  }
  const rects = buf.rects;
  const colors = buf.colors;
  const maxPal = palette.length;
  for (let i = 0; i < buf.count; i++) {
    const base = i * 4;
    const cIdx = colors[i] < maxPal ? colors[i] : 0;
    backend.fillRect(
      rects[base],
      rects[base + 1],
      rects[base + 2],
      rects[base + 3],
      palette[cIdx],
    );
  }
}

export function findHeatmapColumnIndex<T extends { time: number }>(
  columns: readonly T[],
  timeSec: number,
  interval: OrderflowHeatmapInterval,
): number {
  const len = columns.length;
  if (len === 0) return -1;
  const colStepSec = heatmapIntervalToSeconds(interval);
  if (timeSec < columns[0].time || timeSec > columns[len - 1].time + colStepSec) {
    return -1;
  }

  let lo = 0;
  let hi = len - 1;
  let best = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >>> 1;
    const t = columns[mid].time;
    if (t <= timeSec) {
      best = mid;
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }
  if (best < 0) return -1;
  return timeSec <= columns[best].time + colStepSec ? best : -1;
}

export function findCellUsd(
  cells: readonly [number, number][],
  binIdx: number,
): number | undefined {
  for (let i = 0; i < cells.length; i++) {
    if (cells[i][0] === binIdx) {
      return cells[i][1];
    }
  }
  return undefined;
}
