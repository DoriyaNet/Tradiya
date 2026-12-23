import {
  binIndexToPrice,
  heatmapIntervalToSeconds,
  type Interval,
  type LiquidationHeatmapCell,
  type LiquidationHeatmapMatrix,
  type OrderflowOverlaySettings,
} from '@tradiya/shared';
import type { IRendererBackend } from '../renderer/IRendererBackend';
import type { ColumnarBarStore } from '../model/ColumnarBarStore';
import type { TimeScale } from '../model/TimeScale';
import type { PriceScale } from '../model/PriceScale';
import {
  LIQUIDATION_CLASSIC_PALETTE,
  LIQUIDATION_HEATMAP_PALETTE,
  LIQUIDATION_VIRIDIS_PALETTE,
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
 * High-throughput underlay renderer for historical liquidation density heatmaps.
 * Combines long + short liquidation USD per price bin using reusable typed arrays.
 */
export class LiquidationHeatmapOverlay {
  private readonly batch = new RectBatchBuffer(4096);
  private binYEdges = new Float32Array(512);
  private binTotals = new Float64Array(512);
  private touchedBins = new Int32Array(512);

  render(
    backend: IRendererBackend,
    matrix: LiquidationHeatmapMatrix | null,
    store: ColumnarBarStore,
    timeScale: TimeScale,
    priceScale: PriceScale,
    chartInterval: Interval,
    settings: OrderflowOverlaySettings,
    alphaMultiplier = 1,
    customLiquidationPalette?: readonly string[],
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

    if (this.binTotals.length < matrix.binCount) {
      const cap = Math.max(matrix.binCount, this.binTotals.length * 2);
      this.binTotals = new Float64Array(cap);
      this.touchedBins = new Int32Array(cap);
    }

    const minUsd = Math.max(0, settings.minUsdThreshold);
    const scaleMax = Math.max(1, matrix.p95Usd || 0, (matrix.maxUsd || 0) * 0.75);
    const noiseFloor = minUsd > 0 ? minUsd : scaleMax * 0.035;
    const minIntensity = Math.max(0, Math.min(99, settings.heatmapIntensityMinPct ?? 0)) / 100;
    const maxIntensity = Math.max(
      minIntensity + 0.01,
      Math.min(1, (settings.heatmapIntensityMaxPct ?? 100) / 100),
    );
    const intensitySpan = maxIntensity - minIntensity;
    const palette = customLiquidationPalette?.length
      ? customLiquidationPalette
      : settings.liquidationPalette === 'viridis'
        ? LIQUIDATION_VIRIDIS_PALETTE
        : settings.liquidationPalette === 'classic'
          ? LIQUIDATION_CLASSIC_PALETTE
          : LIQUIDATION_HEATMAP_PALETTE;
    const colStepSec = heatmapIntervalToSeconds(matrix.interval);
    const columns = matrix.columns;

    this.batch.reset();

    for (let c = 0; c < columns.length; c++) {
      const col = columns[c];
      if (!col) continue;
      const x0 = timeToPlotX(col.time, store, timeScale, chartInterval, width);
      const x1 = timeToPlotX(col.time + colStepSec, store, timeScale, chartInterval, width);
      const rectX = x0 < x1 ? x0 : x1;
      const rectW = Math.max(1, Math.abs(x1 - x0) + 0.5);

      if (rectX + rectW < 0 || rectX > width) continue;

      let touchedCount = 0;
      if (Array.isArray(col.longCells)) {
        touchedCount = this.accumulateCells(col.longCells, minVisBin, maxVisBin, touchedCount);
      }
      if (Array.isArray(col.shortCells)) {
        touchedCount = this.accumulateCells(col.shortCells, minVisBin, maxVisBin, touchedCount);
      }

      const binY = this.binYEdges;
      for (let t = 0; t < touchedCount; t++) {
        const binIdx = this.touchedBins[t];
        const totalUsd = this.binTotals[binIdx];
        this.binTotals[binIdx] = 0;

        if (totalUsd < noiseFloor || !(totalUsd > 0)) continue;

        const yA = binY[binIdx];
        const yB = binY[binIdx + 1];
        const rectY = yA < yB ? yA : yB;
        const rectH = Math.max(1, Math.abs(yB - yA));
        if (rectY + rectH < 0 || rectY > height) continue;

        const rawNorm = Math.pow(Math.min(1, Math.max(0, totalUsd / scaleMax)), 0.62);
        if (rawNorm < minIntensity) continue;
        let norm = (rawNorm - minIntensity) / intensitySpan;
        if (norm < 0) norm = 0;
        else if (norm > 1) norm = 1;
        const colorIdx = Math.min(255, Math.max(0, Math.round(norm * 255)));

        this.batch.push(rectX, rectY, rectW, rectH, colorIdx);
      }
    }

    if (this.batch.count === 0) return;

    const alpha =
      Math.max(0.1, Math.min(0.95, settings.heatmapOpacity)) *
      Math.max(0, Math.min(1, alphaMultiplier));
    backend.save();
    try {
      backend.clipRect(0, 0, width, height);
      backend.setGlobalAlpha(alpha);
      flushRectBatch(backend, this.batch, palette);
    } finally {
      backend.restore();
    }
  }

  lookupAt(
    timeSec: number,
    price: number,
    matrix: LiquidationHeatmapMatrix | null,
  ): { longLiqUsd?: number; shortLiqUsd?: number; priceBin?: number } | null {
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
    const longLiqUsd = Array.isArray(col.longCells)
      ? findCellUsd(col.longCells, binIdx)
      : undefined;
    const shortLiqUsd = Array.isArray(col.shortCells)
      ? findCellUsd(col.shortCells, binIdx)
      : undefined;
    if (longLiqUsd === undefined && shortLiqUsd === undefined) return null;

    return {
      longLiqUsd,
      shortLiqUsd,
      priceBin: binIndexToPrice(matrix.priceMin, matrix.priceStep, binIdx),
    };
  }

  private accumulateCells(
    cells: readonly LiquidationHeatmapCell[],
    minVisBin: number,
    maxVisBin: number,
    touchedCount: number,
  ): number {
    for (let i = 0; i < cells.length; i++) {
      const binIdx = cells[i][0];
      if (binIdx < minVisBin || binIdx > maxVisBin) continue;
      const usd = cells[i][1];
      if (!(usd > 0)) continue;
      if (this.binTotals[binIdx] === 0) {
        this.touchedBins[touchedCount++] = binIdx;
      }
      this.binTotals[binIdx] += usd;
    }
    return touchedCount;
  }
}
