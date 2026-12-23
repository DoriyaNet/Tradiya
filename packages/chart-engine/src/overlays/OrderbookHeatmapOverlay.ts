import {
  binIndexToPrice,
  heatmapIntervalToSeconds,
  intervalToSeconds,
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
  ORDERBOOK_AURORA_PALETTE,
  ORDERBOOK_BAR_ASK_PALETTE,
  ORDERBOOK_BAR_BID_PALETTE,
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

const MAX_GAP_BRIDGE_COLS = 2;

function clamp01(v: number): number {
  return v <= 0 ? 0 : v >= 1 ? 1 : v;
}

function percentileSorted(sorted: Float64Array, len: number, p: number): number {
  if (len <= 0) return 0;
  if (len === 1) return sorted[0];
  const idx = clamp01(p) * (len - 1);
  const lo = Math.floor(idx);
  const hi = Math.min(len - 1, lo + 1);
  const frac = idx - lo;
  return sorted[lo] + (sorted[hi] - sorted[lo]) * frac;
}

export interface OrderbookCustomPalettes {
  aurora?: readonly string[];
  bid?: readonly string[];
  ask?: readonly string[];
  barBid?: readonly string[];
  barAsk?: readonly string[];
}

/**
 * High-throughput underlay renderer for historical orderbook depth heatmaps and
 * CoinGlass-style continuous horizontal resting-order lifespan bars.
 * Reuses typed arrays across frames to minimize GC pressure.
 */
export class OrderbookHeatmapOverlay {
  private readonly bidBatch = new RectBatchBuffer(4096);
  private readonly askBatch = new RectBatchBuffer(4096);
  private readonly auroraBatch = new RectBatchBuffer(4096);
  private readonly bidHaloBatch = new RectBatchBuffer(512);
  private readonly askHaloBatch = new RectBatchBuffer(512);

  private binYEdges = new Float32Array(512);
  private colIndices = new Int32Array(512);
  private colX0 = new Float32Array(512);
  private colW = new Float32Array(512);
  private bidGrid = new Float32Array(0);
  private askGrid = new Float32Array(0);
  private smoothScratch = new Float32Array(0);
  private valScratch = new Float64Array(4096);

  render(
    backend: IRendererBackend,
    matrix: OrderbookHeatmapMatrix | null,
    store: ColumnarBarStore,
    timeScale: TimeScale,
    priceScale: PriceScale,
    chartInterval: Interval,
    settings: OrderflowOverlaySettings,
    alphaMultiplier = 1,
    customPalettes?: OrderbookCustomPalettes,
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

    const showBids = settings.showOrderbookBids !== false;
    const showAsks = settings.showOrderbookAsks !== false;
    if (!showBids && !showAsks) return;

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

    const columns = matrix.columns;
    const totalCols = columns.length;
    const colStepSec = heatmapIntervalToSeconds(matrix.interval);
    const lastBarRightX =
      store.length > 0
        ? timeToPlotX(
            store.times[store.length - 1] + Math.max(1, intervalToSeconds(chartInterval)),
            store,
            timeScale,
            chartInterval,
            width,
          )
        : -Infinity;

    // 1. Collect gap-free visible column spans (+1 neighbor on each edge so pans never clip early).
    let firstVis = -1;
    let lastVis = -1;
    for (let i = 0; i < totalCols; i++) {
      const col = columns[i];
      if (!col) continue;
      const x0 = timeToPlotX(col.time, store, timeScale, chartInterval, width);
      const nextCol = i + 1 < totalCols ? columns[i + 1] : null;
      const spanToNext =
        nextCol && nextCol.time > col.time && nextCol.time - col.time <= colStepSec * 4;
      const nominalX1 = spanToNext
        ? timeToPlotX(nextCol.time, store, timeScale, chartInterval, width)
        : timeToPlotX(col.time + colStepSec, store, timeScale, chartInterval, width);
      const x1 =
        i === totalCols - 1 && Number.isFinite(lastBarRightX)
          ? Math.max(nominalX1, lastBarRightX)
          : nominalX1;
      const left = x0 < x1 ? x0 : x1;
      const right = x0 < x1 ? x1 : x0;
      if (right >= 0 && left <= width) {
        if (firstVis < 0) firstVis = i;
        lastVis = i;
      }
    }
    if (firstVis < 0 || lastVis < firstVis) return;

    const rangeStart = Math.max(0, firstVis - 1);
    const rangeEnd = Math.min(totalCols - 1, lastVis + 1);
    const maxCandidates = rangeEnd - rangeStart + 1;
    this.ensureColCapacity(maxCandidates);

    let visColCount = 0;
    let lastColIsTerminal = false;
    for (let i = rangeStart; i <= rangeEnd; i++) {
      const col = columns[i];
      if (!col) continue;
      const x0 = timeToPlotX(col.time, store, timeScale, chartInterval, width);
      const nextCol = i + 1 < totalCols ? columns[i + 1] : null;
      const spanToNext =
        nextCol && nextCol.time > col.time && nextCol.time - col.time <= colStepSec * 4;
      const nominalX1 = spanToNext
        ? timeToPlotX(nextCol.time, store, timeScale, chartInterval, width)
        : timeToPlotX(col.time + colStepSec, store, timeScale, chartInterval, width);
      const x1 =
        i === totalCols - 1 && Number.isFinite(lastBarRightX)
          ? Math.max(nominalX1, lastBarRightX)
          : nominalX1;
      const rectX = x0 < x1 ? x0 : x1;
      const rectW = Math.max(1, Math.abs(x1 - x0) + 0.6);

      this.colIndices[visColCount] = i;
      this.colX0[visColCount] = rectX;
      this.colW[visColCount] = rectW;
      if (i === totalCols - 1) {
        lastColIsTerminal = true;
      }
      visColCount++;
    }
    if (visColCount === 0) return;

    // 2. Build dense visible sub-grid (row-major: binOffset * visColCount + colOffset).
    const visBinCount = maxVisBin - minVisBin + 1;
    const gridLen = visColCount * visBinCount;
    this.ensureGridCapacity(gridLen);

    if (showBids) this.bidGrid.fill(0, 0, gridLen);
    if (showAsks) this.askGrid.fill(0, 0, gridLen);

    for (let c = 0; c < visColCount; c++) {
      const col = columns[this.colIndices[c]];
      if (showBids && Array.isArray(col.bids)) {
        this.fillGridColumn(this.bidGrid, col.bids, c, visColCount, minVisBin, maxVisBin);
      }
      if (showAsks && Array.isArray(col.asks)) {
        this.fillGridColumn(this.askGrid, col.asks, c, visColCount, minVisBin, maxVisBin);
      }
    }

    const isBarsMode = settings.orderbookRenderMode === 'bars';
    const minUsd = Math.max(0, settings.minUsdThreshold);
    const effectiveMinUsd = isBarsMode && minUsd <= 0 ? Math.max(0, (matrix.p95Usd || 0) * 0.12) : minUsd;

    // 3. Temporal gap bridging (<= 2 missing columns between real samples).
    if (showBids) {
      this.bridgeTemporalGaps(this.bidGrid, visBinCount, visColCount, effectiveMinUsd);
    }
    if (showAsks) {
      this.bridgeTemporalGaps(this.askGrid, visBinCount, visColCount, effectiveMinUsd);
    }

    // 4. Optional 3-tap separable smoothing in heatmap mode for CoinGlass Legend glow.
    const paletteMode = settings.orderbookPalette ?? 'aurora';
    const isSmooth = !isBarsMode && settings.orderbookHeatmapStyle === 'smooth';
    if (isSmooth && visColCount >= 2 && visBinCount >= 2) {
      if (showBids) this.applySeparableBlur(this.bidGrid, visBinCount, visColCount);
      if (showAsks) this.applySeparableBlur(this.askGrid, visBinCount, visColCount);
    }

    // 5. Collect viewport values for percentile-based dynamic normalization.
    let valCount = 0;
    this.ensureValCapacity(gridLen);
    const useAurora = !isBarsMode && paletteMode === 'aurora';
    if (useAurora) {
      for (let i = 0; i < gridLen; i++) {
        const v = (showBids ? this.bidGrid[i] : 0) + (showAsks ? this.askGrid[i] : 0);
        if (v >= effectiveMinUsd && v > 0) {
          this.valScratch[valCount++] = v;
        }
      }
    } else {
      if (showBids) {
        for (let i = 0; i < gridLen; i++) {
          const v = this.bidGrid[i];
          if (v >= effectiveMinUsd && v > 0) {
            this.valScratch[valCount++] = v;
          }
        }
      }
      if (showAsks) {
        for (let i = 0; i < gridLen; i++) {
          const v = this.askGrid[i];
          if (v >= effectiveMinUsd && v > 0) {
            this.valScratch[valCount++] = v;
          }
        }
      }
    }

    if (valCount === 0) return;

    const sortedSlice = this.valScratch.subarray(0, valCount);
    sortedSlice.sort();
    const visP15 = percentileSorted(sortedSlice, valCount, 0.15);
    const visP96 = percentileSorted(sortedSlice, valCount, 0.96);

    const floorUsd = minUsd > 0 ? minUsd * 0.85 : Math.max(0, visP15);
    const ceilingUsd = Math.max(floorUsd * 1.35, visP96 || matrix.p95Usd || 1);
    const invRange = 1 / Math.max(1, ceilingUsd - floorUsd);

    const minIntensity = Math.max(0, Math.min(99, settings.heatmapIntensityMinPct ?? 0)) / 100;
    const maxIntensity = Math.max(
      minIntensity + 0.05,
      Math.min(1, (settings.heatmapIntensityMaxPct ?? 100) / 100),
    );
    const invIntensitySpan = 1 / (maxIntensity - minIntensity);

    // 6. Emit geometry into reusable typed-array batches.
    this.bidBatch.reset();
    this.askBatch.reset();
    this.auroraBatch.reset();
    this.bidHaloBatch.reset();
    this.askHaloBatch.reset();

    const binY = this.binYEdges;

    if (isBarsMode) {
      if (showBids) {
        this.emitBars(
          this.bidGrid,
          this.bidBatch,
          this.bidHaloBatch,
          visBinCount,
          visColCount,
          minVisBin,
          binY,
          height,
          width,
          lastColIsTerminal,
          effectiveMinUsd,
          floorUsd,
          invRange,
          minIntensity,
          invIntensitySpan,
        );
      }
      if (showAsks) {
        this.emitBars(
          this.askGrid,
          this.askBatch,
          this.askHaloBatch,
          visBinCount,
          visColCount,
          minVisBin,
          binY,
          height,
          width,
          lastColIsTerminal,
          effectiveMinUsd,
          floorUsd,
          invRange,
          minIntensity,
          invIntensitySpan,
        );
      }
    } else if (useAurora) {
      this.emitHeatmapCombined(
        this.auroraBatch,
        showBids,
        showAsks,
        visBinCount,
        visColCount,
        minVisBin,
        binY,
        height,
        effectiveMinUsd,
        floorUsd,
        invRange,
        minIntensity,
        invIntensitySpan,
      );
    } else {
      if (showBids) {
        this.emitHeatmapSide(
          this.bidGrid,
          this.bidBatch,
          visBinCount,
          visColCount,
          minVisBin,
          binY,
          height,
          effectiveMinUsd,
          floorUsd,
          invRange,
          minIntensity,
          invIntensitySpan,
        );
      }
      if (showAsks) {
        this.emitHeatmapSide(
          this.askGrid,
          this.askBatch,
          visBinCount,
          visColCount,
          minVisBin,
          binY,
          height,
          effectiveMinUsd,
          floorUsd,
          invRange,
          minIntensity,
          invIntensitySpan,
        );
      }
    }

    if (
      this.bidBatch.count === 0 &&
      this.askBatch.count === 0 &&
      this.auroraBatch.count === 0 &&
      this.bidHaloBatch.count === 0 &&
      this.askHaloBatch.count === 0
    ) {
      return;
    }

    const alpha =
      Math.max(0.15, Math.min(0.95, settings.heatmapOpacity)) *
      Math.max(0, Math.min(1, alphaMultiplier));
    backend.save();
    try {
      backend.clipRect(0, 0, width, height);
      backend.setGlobalAlpha(alpha);
      if (isBarsMode) {
        flushRectBatch(
          backend,
          this.bidHaloBatch,
          customPalettes?.barBid?.length ? customPalettes.barBid : ORDERBOOK_BAR_BID_PALETTE,
        );
        flushRectBatch(
          backend,
          this.askHaloBatch,
          customPalettes?.barAsk?.length ? customPalettes.barAsk : ORDERBOOK_BAR_ASK_PALETTE,
        );
        flushRectBatch(
          backend,
          this.bidBatch,
          customPalettes?.barBid?.length ? customPalettes.barBid : ORDERBOOK_BAR_BID_PALETTE,
        );
        flushRectBatch(
          backend,
          this.askBatch,
          customPalettes?.barAsk?.length ? customPalettes.barAsk : ORDERBOOK_BAR_ASK_PALETTE,
        );
      } else if (useAurora) {
        flushRectBatch(
          backend,
          this.auroraBatch,
          customPalettes?.aurora?.length ? customPalettes.aurora : ORDERBOOK_AURORA_PALETTE,
        );
      } else {
        flushRectBatch(
          backend,
          this.bidBatch,
          customPalettes?.bid?.length ? customPalettes.bid : ORDERBOOK_BID_PALETTE,
        );
        flushRectBatch(
          backend,
          this.askBatch,
          customPalettes?.ask?.length ? customPalettes.ask : ORDERBOOK_ASK_PALETTE,
        );
      }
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

  private ensureColCapacity(needed: number): void {
    if (this.colIndices.length < needed) {
      const cap = Math.max(needed, this.colIndices.length * 2);
      this.colIndices = new Int32Array(cap);
      this.colX0 = new Float32Array(cap);
      this.colW = new Float32Array(cap);
    }
  }

  private ensureGridCapacity(needed: number): void {
    if (this.bidGrid.length < needed) {
      const cap = Math.max(needed, Math.max(4096, this.bidGrid.length * 2));
      this.bidGrid = new Float32Array(cap);
      this.askGrid = new Float32Array(cap);
      this.smoothScratch = new Float32Array(cap);
    }
  }

  private ensureValCapacity(needed: number): void {
    if (this.valScratch.length < needed) {
      const cap = Math.max(needed, this.valScratch.length * 2);
      this.valScratch = new Float64Array(cap);
    }
  }

  private fillGridColumn(
    grid: Float32Array,
    cells: readonly OrderbookHeatmapCell[],
    colOffset: number,
    visColCount: number,
    minVisBin: number,
    maxVisBin: number,
  ): void {
    for (let i = 0; i < cells.length; i++) {
      const cell = cells[i];
      const binIdx = cell[0];
      if (binIdx < minVisBin || binIdx > maxVisBin) continue;
      const usd = cell[1];
      if (!(usd > 0) || !Number.isFinite(usd)) continue;
      grid[(binIdx - minVisBin) * visColCount + colOffset] += usd;
    }
  }

  private bridgeTemporalGaps(
    grid: Float32Array,
    visBinCount: number,
    visColCount: number,
    minUsd: number,
  ): void {
    const threshold = minUsd > 0 ? minUsd : 1e-6;
    for (let b = 0; b < visBinCount; b++) {
      const row = b * visColCount;
      let lastRealCol = -1;
      let lastRealVal = 0;

      for (let c = 0; c < visColCount; c++) {
        const val = grid[row + c];
        if (val >= threshold) {
          if (lastRealCol >= 0) {
            const gapLen = c - lastRealCol - 1;
            if (gapLen > 0 && gapLen <= MAX_GAP_BRIDGE_COLS) {
              const bridgeVal = 0.85 * Math.min(lastRealVal, val);
              for (let g = lastRealCol + 1; g < c; g++) {
                grid[row + g] = bridgeVal;
              }
            }
          }
          lastRealCol = c;
          lastRealVal = val;
        }
      }
    }
  }

  private applySeparableBlur(
    grid: Float32Array,
    visBinCount: number,
    visColCount: number,
  ): void {
    const scratch = this.smoothScratch;
    // Horizontal pass (time axis)
    for (let b = 0; b < visBinCount; b++) {
      const row = b * visColCount;
      for (let c = 0; c < visColCount; c++) {
        const center = grid[row + c];
        const left = c > 0 ? grid[row + c - 1] : center;
        const right = c + 1 < visColCount ? grid[row + c + 1] : center;
        scratch[row + c] = left * 0.22 + center * 0.56 + right * 0.22;
      }
    }
    // Vertical pass (price bin axis)
    for (let b = 0; b < visBinCount; b++) {
      const row = b * visColCount;
      const upRow = (b > 0 ? b - 1 : b) * visColCount;
      const dnRow = (b + 1 < visBinCount ? b + 1 : b) * visColCount;
      for (let c = 0; c < visColCount; c++) {
        grid[row + c] =
          scratch[upRow + c] * 0.22 + scratch[row + c] * 0.56 + scratch[dnRow + c] * 0.22;
      }
    }
  }

  private normalizeColor(
    usd: number,
    floorUsd: number,
    invRange: number,
    minIntensity: number,
    invIntensitySpan: number,
    minGammaCutoff: number,
  ): { norm: number; colorIdx: number } | null {
    const raw = clamp01((usd - floorUsd) * invRange);
    const gamma = Math.pow(raw, 0.68);
    if (gamma < minIntensity || gamma < minGammaCutoff) return null;
    const norm = clamp01((gamma - minIntensity) * invIntensitySpan);
    const colorIdx = Math.min(255, Math.max(0, Math.round(norm * 255)));
    return { norm, colorIdx };
  }

  private emitBars(
    grid: Float32Array,
    batch: RectBatchBuffer,
    haloBatch: RectBatchBuffer,
    visBinCount: number,
    visColCount: number,
    minVisBin: number,
    binY: Float32Array,
    plotHeight: number,
    plotWidth: number,
    lastColIsTerminal: boolean,
    effectiveMinUsd: number,
    floorUsd: number,
    invRange: number,
    minIntensity: number,
    invIntensitySpan: number,
  ): void {
    const colX0 = this.colX0;
    const colW = this.colW;
    const threshold = effectiveMinUsd > 0 ? effectiveMinUsd : 1e-6;

    for (let b = 0; b < visBinCount; b++) {
      const binIdx = minVisBin + b;
      const yA = binY[binIdx];
      const yB = binY[binIdx + 1];
      const binTop = yA < yB ? yA : yB;
      const binPixelH = Math.max(1, Math.abs(yB - yA));
      if (binTop + binPixelH < 0 || binTop > plotHeight) continue;
      const centerY = binTop + binPixelH * 0.5;
      const row = b * visColCount;

      let c = 0;
      while (c < visColCount) {
        const usd = grid[row + c];
        if (usd < threshold) {
          c++;
          continue;
        }
        const nc = this.normalizeColor(
          usd,
          floorUsd,
          invRange,
          minIntensity,
          invIntensitySpan,
          0.0,
        );
        if (!nc) {
          c++;
          continue;
        }

        const startX = colX0[c];
        const tier = nc.norm < 0.25 ? 0 : nc.norm < 0.55 ? 1 : nc.norm < 0.82 ? 2 : 3;
        let endIdx = c;
        let endX = colX0[c] + colW[c];
        let bestColorIdx = nc.colorIdx;
        let bestNorm = nc.norm;

        // Merge consecutive columns sharing the same thickness tier into one crisp continuous segment.
        while (endIdx + 1 < visColCount) {
          const nextUsd = grid[row + endIdx + 1];
          if (nextUsd < threshold) break;
          const nextNc = this.normalizeColor(
            nextUsd,
            floorUsd,
            invRange,
            minIntensity,
            invIntensitySpan,
            0.0,
          );
          if (!nextNc) break;
          const nextTier =
            nextNc.norm < 0.25 ? 0 : nextNc.norm < 0.55 ? 1 : nextNc.norm < 0.82 ? 2 : 3;
          if (nextTier !== tier) break;
          endIdx++;
          endX = Math.max(endX, colX0[endIdx] + colW[endIdx]);
          if (nextNc.colorIdx > bestColorIdx) {
            bestColorIdx = nextNc.colorIdx;
            bestNorm = nextNc.norm;
          }
        }

        if (endIdx === visColCount - 1 && lastColIsTerminal && endX < plotWidth) {
          endX = plotWidth;
        }

        const segW = Math.max(1, endX - startX);
        if (startX + segW >= 0 && startX <= plotWidth) {
          const lineH = tier === 0 ? 1.0 : tier === 1 ? 1.6 : tier === 2 ? 2.4 : 3.4;
          batch.push(startX, centerY - lineH * 0.5, segW, lineH, bestColorIdx);
          if (tier === 3 || bestNorm >= 0.82) {
            const haloH = Math.min(10, Math.max(6, binPixelH * 0.7));
            haloBatch.push(startX, centerY - haloH * 0.5, segW, haloH, 28);
          }
        }

        c = endIdx + 1;
      }
    }
  }

  private emitHeatmapCombined(
    batch: RectBatchBuffer,
    showBids: boolean,
    showAsks: boolean,
    visBinCount: number,
    visColCount: number,
    minVisBin: number,
    binY: Float32Array,
    plotHeight: number,
    effectiveMinUsd: number,
    floorUsd: number,
    invRange: number,
    minIntensity: number,
    invIntensitySpan: number,
  ): void {
    const colX0 = this.colX0;
    const colW = this.colW;
    const bidGrid = this.bidGrid;
    const askGrid = this.askGrid;
    const threshold = effectiveMinUsd > 0 ? effectiveMinUsd : 1e-6;

    for (let b = 0; b < visBinCount; b++) {
      const binIdx = minVisBin + b;
      const yA = binY[binIdx];
      const yB = binY[binIdx + 1];
      const rectY = yA < yB ? yA : yB;
      const rectH = Math.max(1.5, Math.abs(yB - yA) + 0.5);
      if (rectY + rectH < 0 || rectY > plotHeight) continue;
      const row = b * visColCount;

      for (let c = 0; c < visColCount; c++) {
        const usd = (showBids ? bidGrid[row + c] : 0) + (showAsks ? askGrid[row + c] : 0);
        if (usd < threshold) continue;
        const nc = this.normalizeColor(
          usd,
          floorUsd,
          invRange,
          minIntensity,
          invIntensitySpan,
          0.03,
        );
        if (!nc) continue;
        batch.push(colX0[c], rectY, colW[c], rectH, nc.colorIdx);
      }
    }
  }

  private emitHeatmapSide(
    grid: Float32Array,
    batch: RectBatchBuffer,
    visBinCount: number,
    visColCount: number,
    minVisBin: number,
    binY: Float32Array,
    plotHeight: number,
    effectiveMinUsd: number,
    floorUsd: number,
    invRange: number,
    minIntensity: number,
    invIntensitySpan: number,
  ): void {
    const colX0 = this.colX0;
    const colW = this.colW;
    const threshold = effectiveMinUsd > 0 ? effectiveMinUsd : 1e-6;

    for (let b = 0; b < visBinCount; b++) {
      const binIdx = minVisBin + b;
      const yA = binY[binIdx];
      const yB = binY[binIdx + 1];
      const rectY = yA < yB ? yA : yB;
      const rectH = Math.max(1.5, Math.abs(yB - yA) + 0.5);
      if (rectY + rectH < 0 || rectY > plotHeight) continue;
      const row = b * visColCount;

      for (let c = 0; c < visColCount; c++) {
        const usd = grid[row + c];
        if (usd < threshold) continue;
        const nc = this.normalizeColor(
          usd,
          floorUsd,
          invRange,
          minIntensity,
          invIntensitySpan,
          0.03,
        );
        if (!nc) continue;
        batch.push(colX0[c], rectY, colW[c], rectH, nc.colorIdx);
      }
    }
  }
}
