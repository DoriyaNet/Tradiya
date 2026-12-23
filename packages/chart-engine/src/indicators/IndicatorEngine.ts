import type {
  ChartTheme,
  IndicatorComputeResult,
  IndicatorConfig,
  PlotSeries,
  PlotShape,
} from '@tradiya/shared';
import type { ColumnarBarStore } from '../model/ColumnarBarStore';
import type { TimeScale } from '../model/TimeScale';
import type { PriceScale } from '../model/PriceScale';
import type { IRendererBackend } from '../renderer/IRendererBackend';
import { Canvas2DBackend } from '../renderer/Canvas2DBackend';
import { computeBuiltinIndicator } from './builtin';

function lastValid(values: (number | null)[]): number | null {
  for (let i = values.length - 1; i >= 0; i--) {
    if (values[i] !== null) return values[i];
  }
  return null;
}

export interface IndicatorRenderOptions {
  volumeSpikeGlow?: boolean;
  volumeSpikeIds?: ReadonlySet<string>;
  volumeSpikeColor?: string;
}

export class IndicatorEngine {
  private results = new Map<string, IndicatorComputeResult>();

  computeAll(
    configs: IndicatorConfig[],
    store: ColumnarBarStore,
    theme?: ChartTheme,
  ): IndicatorComputeResult[] {
    this.results.clear();
    const out: IndicatorComputeResult[] = [];

    for (let i = 0; i < configs.length; i++) {
      const cfg = configs[i];
      if (!cfg.visible) continue;

      let res: IndicatorComputeResult;
      if (cfg.type === 'PINE_SCRIPT') {
        const sr = cfg.scriptResult;
        res = {
          id: cfg.id,
          name: sr?.title || cfg.name,
          pane: sr ? (sr.overlay ? 'main' : 'sub') : cfg.pane,
          plots: sr?.plots ?? [],
          hlines: sr?.hlines ?? [],
          shapes: sr?.shapes ?? [],
          fills: sr?.fills ?? [],
          bgcolors: sr?.bgcolors ?? [],
          lastValues: (sr?.plots ?? []).map((p) => ({
            title: p.title,
            value: lastValid(p.values),
            color: p.color,
          })),
        };
      } else {
        res = computeBuiltinIndicator(cfg, store, theme);
      }

      this.results.set(cfg.id, res);
      out.push(res);
    }

    return out;
  }

  getResult(id: string): IndicatorComputeResult | undefined {
    return this.results.get(id);
  }

  getAllResults(): IndicatorComputeResult[] {
    return Array.from(this.results.values());
  }

  getValuesAt(index: number): Array<{
    id: string;
    name: string;
    pane: 'main' | 'sub';
    values: Array<{ title: string; value: number | null; color: string }>;
  }> {
    const out: Array<{
      id: string;
      name: string;
      pane: 'main' | 'sub';
      values: Array<{ title: string; value: number | null; color: string }>;
    }> = [];

    for (const res of this.results.values()) {
      out.push({
        id: res.id,
        name: res.name,
        pane: res.pane,
        values: res.plots.map((p) => ({
          title: p.title,
          value: index >= 0 && index < p.values.length ? p.values[index] : null,
          color: p.color,
        })),
      });
    }
    return out;
  }

  /**
   * Computes visible min/max for a set of indicator results in a pane.
   */
  getVisibleMinMax(
    results: IndicatorComputeResult[],
    from: number,
    to: number,
  ): { min: number; max: number } | null {
    let min = Infinity;
    let max = -Infinity;
    let hasHist = false;

    for (let r = 0; r < results.length; r++) {
      const res = results[r];
      for (let p = 0; p < res.plots.length; p++) {
        const plot = res.plots[p];
        if (plot.style === 'histogram') hasHist = true;
        const start = Math.max(0, from);
        const end = Math.min(plot.values.length - 1, to);
        for (let i = start; i <= end; i++) {
          const v = plot.values[i];
          if (v !== null && Number.isFinite(v)) {
            if (v < min) min = v;
            if (v > max) max = v;
          }
        }
      }
      for (let h = 0; h < res.hlines.length; h++) {
        const hp = res.hlines[h].price;
        if (Number.isFinite(hp)) {
          if (hp < min) min = hp;
          if (hp > max) max = hp;
        }
      }
    }

    if (!Number.isFinite(min) || !Number.isFinite(max)) return null;
    if (hasHist && min > 0) min = 0;
    return { min, max };
  }

  renderResults(
    backend: IRendererBackend,
    results: IndicatorComputeResult[],
    store: ColumnarBarStore,
    timeScale: TimeScale,
    priceScale: PriceScale,
    progressById?: ReadonlyMap<string, number>,
    opts?: IndicatorRenderOptions,
  ): void {
    const len = store.length;
    if (len === 0 || results.length === 0) return;

    const { width, height } = backend;
    const { from, to } = timeScale.getVisibleBarRange(width, len);
    if (from > to) return;

    for (let r = 0; r < results.length; r++) {
      const res = results[r];
      const rawProgress = progressById?.get(res.id);
      const isAnimating = rawProgress !== undefined && rawProgress < 1;
      const progress = isAnimating ? Math.max(0, Math.min(1, rawProgress)) : 1;
      const alphaScale = isAnimating ? 0.2 + 0.8 * progress : 1;

      if (isAnimating) {
        backend.save();
        backend.clipRect(0, 0, Math.max(1, width * progress), height);
        backend.setGlobalAlpha(alphaScale);
      }

      // 1. Background colors
      if (res.bgcolors.length > 0) {
        const halfBar = Math.max(1, timeScale.barSpacing * 0.5);
        for (let b = 0; b < res.bgcolors.length; b++) {
          const bg = res.bgcolors[b];
          if (bg.index < from || bg.index > to) continue;
          const x = timeScale.indexToX(bg.index, width);
          backend.fillRect(x - halfBar, 0, timeScale.barSpacing, height, bg.color);
        }
      }

      // 2. Fills between plots
      if (res.fills.length > 0) {
        const plotById = new Map<string, PlotSeries>();
        for (let p = 0; p < res.plots.length; p++) {
          plotById.set(res.plots[p].id, res.plots[p]);
        }
        for (let f = 0; f < res.fills.length; f++) {
          const fill = res.fills[f];
          const p1 = plotById.get(fill.plot1Id);
          const p2 = plotById.get(fill.plot2Id);
          if (p1 && p2) {
            this.renderPlotFill(backend, p1, p2, from, to, timeScale, priceScale, fill.color, fill.opacity * alphaScale);
          }
        }
      }

      // 3. Horizontal reference lines
      for (let h = 0; h < res.hlines.length; h++) {
        const hl = res.hlines[h];
        const y = priceScale.priceToY(hl.price, height);
        if (y < -2 || y > height + 2) continue;
        backend.save();
        if (hl.lineStyle === 'dashed') backend.setLineDash([5, 4]);
        else if (hl.lineStyle === 'dotted') backend.setLineDash([2, 3]);
        backend.drawLine(0, y, width, y, hl.color, hl.lineWidth);
        backend.restore();
      }

      // 4. Plot series
      const isVolIndicator = Boolean(
        opts?.volumeSpikeGlow &&
          opts.volumeSpikeColor &&
          (opts.volumeSpikeIds
            ? opts.volumeSpikeIds.has(res.id)
            : res.name.toUpperCase() === 'VOL'),
      );
      const spikeColor = isVolIndicator ? opts?.volumeSpikeColor : undefined;
      for (let p = 0; p < res.plots.length; p++) {
        this.renderPlotSeries(
          backend,
          res.plots[p],
          from,
          to,
          timeScale,
          priceScale,
          alphaScale,
          spikeColor,
        );
      }

      // 5. Plot shapes
      for (let s = 0; s < res.shapes.length; s++) {
        this.renderPlotShape(backend, res.shapes[s], store, from, to, timeScale, priceScale);
      }

      if (isAnimating) {
        backend.restore();
      }
    }
  }

  private renderPlotFill(
    backend: IRendererBackend,
    p1: PlotSeries,
    p2: PlotSeries,
    from: number,
    to: number,
    timeScale: TimeScale,
    priceScale: PriceScale,
    color: string,
    opacity: number,
  ): void {
    const { width, height } = backend;
    const upperPts: number[] = [];
    const lowerPts: number[] = [];

    const flush = () => {
      if (upperPts.length >= 4 && lowerPts.length >= 4) {
        backend.save();
        backend.setGlobalAlpha(opacity);
        backend.fillBand(upperPts, lowerPts, color);
        backend.restore();
      }
      upperPts.length = 0;
      lowerPts.length = 0;
    };

    const end = Math.min(to, p1.values.length - 1, p2.values.length - 1);
    const span = end - from + 1;
    const step = span > Math.max(400, width) ? Math.max(1, Math.floor(span / Math.max(300, width * 0.75))) : 1;

    for (let i = from; i <= end; i += step) {
      const idx = i;
      const v1 = p1.values[idx];
      const v2 = p2.values[idx];
      if (v1 === null || v2 === null || !Number.isFinite(v1) || !Number.isFinite(v2)) {
        flush();
        continue;
      }
      const x = timeScale.indexToX(idx, width);
      upperPts.push(x, priceScale.priceToY(v1, height));
      lowerPts.push(x, priceScale.priceToY(v2, height));
    }
    if (step > 1 && end >= from) {
      const v1 = p1.values[end];
      const v2 = p2.values[end];
      if (v1 !== null && v2 !== null && Number.isFinite(v1) && Number.isFinite(v2)) {
        const x = timeScale.indexToX(end, width);
        upperPts.push(x, priceScale.priceToY(v1, height));
        lowerPts.push(x, priceScale.priceToY(v2, height));
      }
    }
    flush();
  }

  private renderPlotSeries(
    backend: IRendererBackend,
    plot: PlotSeries,
    from: number,
    to: number,
    timeScale: TimeScale,
    priceScale: PriceScale,
    alphaScale = 1,
    volumeSpikeColor?: string,
  ): void {
    const { width, height, dpr } = backend;
    const end = Math.min(to, plot.values.length - 1);
    if (from > end) return;

    if (plot.style === 'histogram') {
      const zeroY = Math.min(height, Math.max(0, priceScale.priceToY(0, height)));
      let spikeThreshold = Infinity;
      if (volumeSpikeColor) {
        let sum = 0;
        let count = 0;
        for (let i = from; i <= end; i++) {
          const v = plot.values[i];
          if (v !== null && Number.isFinite(v) && v > 0) {
            sum += v;
            count++;
          }
        }
        if (count > 0) {
          spikeThreshold = (sum / count) * 2.2;
        }
      }
      for (let i = from; i <= end; i++) {
        const v = plot.values[i];
        if (v === null || !Number.isFinite(v)) continue;
        const centerCss = timeScale.indexToX(i, width);
        const geom = Canvas2DBackend.calcCandleGeometry(centerCss, timeScale.barSpacing, dpr);
        const y = priceScale.priceToY(v, height);
        const top = Math.min(y, zeroY);
        const h = Math.max(1 / dpr, Math.abs(zeroY - y));
        const col = plot.colors?.[i] ?? plot.color;
        backend.fillRect(geom.x, top, geom.width, h, col);
        if (volumeSpikeColor && v > spikeThreshold) {
          const glowH = Math.max(1 / dpr, h * 0.25);
          backend.save();
          backend.setGlobalAlpha(0.18 * alphaScale);
          backend.fillRect(geom.x, top, geom.width, glowH, volumeSpikeColor);
          backend.restore();
          backend.fillRect(geom.x, top, geom.width, Math.min(2, h), volumeSpikeColor);
        }
      }
      return;
    }

    if (plot.style === 'circles') {
      const radius = Math.max(1.5, Math.min(3.5, plot.lineWidth + 0.5));
      for (let i = from; i <= end; i++) {
        const v = plot.values[i];
        if (v === null || !Number.isFinite(v)) continue;
        const x = timeScale.indexToX(i, width);
        const y = priceScale.priceToY(v, height);
        const col = plot.colors?.[i] ?? plot.color;
        backend.drawCircle(x, y, radius, col);
      }
      return;
    }

    // line / area / stepline
    const segPts: number[] = [];
    let prevX = 0;
    let prevY = 0;
    let hasPrev = false;

    const flushLine = () => {
      if (segPts.length >= 4) {
        if (plot.style === 'area') {
          backend.save();
          backend.setGlobalAlpha(0.18 * alphaScale);
          backend.fillArea(segPts, height, plot.color);
          backend.restore();
        }
        backend.drawPolyLine(segPts, plot.color, plot.lineWidth);
      }
      segPts.length = 0;
      hasPrev = false;
    };

    for (let i = from; i <= end; i++) {
      const v = plot.values[i];
      if (v === null || !Number.isFinite(v)) {
        flushLine();
        continue;
      }
      const x = timeScale.indexToX(i, width);
      const y = priceScale.priceToY(v, height);
      if (plot.style === 'stepline' && hasPrev) {
        segPts.push(x, prevY);
      }
      segPts.push(x, y);
      prevX = x;
      prevY = y;
      hasPrev = true;
    }
    void prevX;
    flushLine();
  }

  private renderPlotShape(
    backend: IRendererBackend,
    shape: PlotShape,
    store: ColumnarBarStore,
    from: number,
    to: number,
    timeScale: TimeScale,
    priceScale: PriceScale,
  ): void {
    const { width, height } = backend;
    const size = 5;

    for (let idxPos = 0; idxPos < shape.indices.length; idxPos++) {
      const barIdx = shape.indices[idxPos];
      if (barIdx < from || barIdx > to || barIdx < 0 || barIdx >= store.length) continue;

      const x = timeScale.indexToX(barIdx, width);
      let y: number;

      switch (shape.location) {
        case 'abovebar':
          y = priceScale.priceToY(store.highs[barIdx], height) - 10;
          break;
        case 'belowbar':
          y = priceScale.priceToY(store.lows[barIdx], height) + 10;
          break;
        case 'top':
          y = 14;
          break;
        case 'bottom':
          y = height - 14;
          break;
        case 'absolute':
        default: {
          const val = shape.values?.[barIdx];
          if (val === undefined || val === null) continue;
          y = priceScale.priceToY(val, height);
          break;
        }
      }

      if (shape.shape === 'triangleup') {
        backend.fillPolygon(
          [x, y - size, x - size, y + size, x + size, y + size],
          shape.color,
        );
      } else if (shape.shape === 'triangledown') {
        backend.fillPolygon(
          [x, y + size, x - size, y - size, x + size, y - size],
          shape.color,
        );
      } else if (shape.shape === 'diamond') {
        backend.fillPolygon(
          [x, y - size, x + size, y, x, y + size, x - size, y],
          shape.color,
        );
      } else if (shape.shape === 'cross') {
        backend.drawLine(x - size, y - size, x + size, y + size, shape.color, 1.5);
        backend.drawLine(x - size, y + size, x + size, y - size, shape.color, 1.5);
      } else {
        backend.drawCircle(x, y, size * 0.8, shape.color);
      }

      if (shape.text) {
        const textY = shape.location === 'abovebar' ? y - 8 : y + 12;
        backend.drawText(shape.text, x, textY, {
          color: shape.color,
          font: '10px sans-serif',
          align: 'center',
          baseline: 'middle',
        });
      }
    }
  }
}
