import {
  binIndexToPrice,
  heatmapIntervalToSeconds,
  type Interval,
  type OrderbookHeatmapCell,
  type OrderbookHeatmapMatrix,
  type OrderflowOverlaySettings,
} from '@tradiya/shared';
import type { IRendererBackend } from '../renderer/IRendererBackend';
import type { ColumnarBarStore } from '../model/ColumnarBarStore';
import type { TimeScale } from '../model/TimeScale';
import type { PriceScale } from '../model/PriceScale';
import {
  ORDERBOOK_ASK_PALETTE,
  ORDERBOOK_BID_PALETTE,
  timeToPlotX,
} from './orderflowPalettes';
import {
  RectBatchBuffer,
  fillBinYEdges,
  findCellUsd,
  findHeatmapColumnIndex,
  flushRectBatch,
  getVisibleBinBounds,
} from './heatmapShared';

/**
 * High-throughput underlay renderer for historical orderbook depth heatmaps.
 * Reuses typed arrays across frames to achieve zero per-frame heap allocations.
 */
export class OrderbookHeatmapOverlay {
  private readonly bidBatch = new RectBatchBuffer(4096);
  private readonly askBatch = new RectBatchBuffer(4096);
  private binYEdges = new Float32Array(512);

  render(
    backend: IRendererBackend,
    matrix: OrderbookHeatmapMatrix | null,
    store: ColumnarBarStore,
    timeScale: TimeScale,
    priceScale: PriceScale,
    chartInterval: Interval,
    settings: OrderflowOverlaySettings,
  ): void {
    const { width, height } = backend;
    if (
      !matrix ||
      !Array.isArray(matrix.columns) ||
      matrix.columns.length === 0 ||
      width <= 0 ||
      height <= 0
    ) {
      return;
    }

    const bounds = getVisibleBinBounds(
      matrix.priceMin,
      matrix.priceStep,
      matrix.binCount,
      priceScale,
      height,
    );
    if (!bounds) return;

    const { minVisBin, maxVisBin } = bounds;
    this.binYEdges = fillBinYEdges(
      this.binYEdges,
      minVisBin,
      maxVisBin,
      matrix.priceMin,
      matrix.priceStep,
      priceScale,
      height,
    );

    const minUsd = Math.max(0, settings.minUsdThreshold);
    const invLogDenom = 1 / Math.log1p(Math.max(1, matrix.p95Usd));
    const colStepSec = heatmapIntervalToSeconds(matrix.interval);
    const columns = matrix.columns;

    this.bidBatch.reset();
    this.askBatch.reset();

    for (let c = 0; c < columns.length; c++) {
      const col = columns[c];
      if (!col) continue;
      const x0 = timeToPlotX(col.time, store, timeScale, chartInterval, width);
      const x1 = timeToPlotX(col.time + colStepSec, store, timeScale, chartInterval, width);
      const rectX = x0 < x1 ? x0 : x1;
      const rectW = Math.max(1, Math.abs(x1 - x0));

      if (rectX + rectW < 0 || rectX > width) continue;

      if (Array.isArray(col.bids)) {
        this.collectCells(col.bids, this.bidBatch, rectX, rectW, minVisBin, maxVisBin, height, minUsd, invLogDenom);
      }
      if (Array.isArray(col.asks)) {
        this.collectCells(col.asks, this.askBatch, rectX, rectW, minVisBin, maxVisBin, height, minUsd, invLogDenom);
      }
    }

    if (this.bidBatch.count === 0 && this.askBatch.count === 0) return;

    const alpha = Math.max(0.1, Math.min(0.95, settings.heatmapOpacity));
    backend.save();
    try {
      backend.clipRect(0, 0, width, height);
      backend.setGlobalAlpha(alpha);
      flushRectBatch(backend, this.bidBatch, ORDERBOOK_BID_PALETTE);
      flushRectBatch(backend, this.askBatch, ORDERBOOK_ASK_PALETTE);
    } finally {
      backend.restore();
    }
  }

  lookupAt(
    timeSec: number,
    price: number,
    matrix: OrderbookHeatmapMatrix | null,
  ): { bidUsd?: number; askUsd?: number; priceBin?: number } | null {
    if (
      !matrix ||
      !Array.isArray(matrix.columns) ||
      matrix.columns.length === 0 ||
      !(matrix.priceStep > 0)
    ) {
      return null;
    }

    const binIdx = Math.floor((price - matrix.priceMin) / matrix.priceStep + 1e-9);
    if (binIdx < 0 || binIdx >= matrix.binCount) return null;

    const colIdx = findHeatmapColumnIndex(matrix.columns, timeSec, matrix.interval);
    if (colIdx < 0) return null;

    const col = matrix.columns[colIdx];
    const bidUsd = Array.isArray(col.bids) ? findCellUsd(col.bids, binIdx) : undefined;
    const askUsd = Array.isArray(col.asks) ? findCellUsd(col.asks, binIdx) : undefined;
    if (bidUsd === undefined && askUsd === undefined) return null;

    return {
      bidUsd,
      askUsd,
      priceBin: binIndexToPrice(matrix.priceMin, matrix.priceStep, binIdx),
    };
  }

  private collectCells(
    cells: readonly OrderbookHeatmapCell[],
    batch: RectBatchBuffer,
    rectX: number,
    rectW: number,
    minVisBin: number,
    maxVisBin: number,
    plotHeight: number,
    minUsd: number,
    invLogDenom: number,
  ): void {
    const binY = this.binYEdges;
    for (let i = 0; i < cells.length; i++) {
      const cell = cells[i];
      const binIdx = cell[0];
      if (binIdx < minVisBin || binIdx > maxVisBin) continue;

      const usd = cell[1];
      if (usd < minUsd || !(usd > 0)) continue;

      const yA = binY[binIdx];
      const yB = binY[binIdx + 1];
      const rectY = yA < yB ? yA : yB;
      const rectH = Math.max(1, Math.abs(yB - yA));
      if (rectY + rectH < 0 || rectY > plotHeight) continue;

      let norm = Math.log1p(usd) * invLogDenom;
      if (norm < 0) norm = 0;
      else if (norm > 1) norm = 1;
      const colorIdx = Math.min(255, Math.max(0, Math.round(norm * 255)));

      batch.push(rectX, rectY, rectW, rectH, colorIdx);
    }
  }
}
