import type { ChartStyle, ChartTheme, Interval, LineDashStyle } from '@tradiya/shared';
import { intervalToSeconds } from '@tradiya/shared';
import type { IRendererBackend } from '../renderer/IRendererBackend';
import { Canvas2DBackend } from '../renderer/Canvas2DBackend';
import type { ColumnarBarStore } from '../model/ColumnarBarStore';
import type { TimeScale } from '../model/TimeScale';
import type { PriceScale } from '../model/PriceScale';

export interface SeriesRenderOptions {
  upColor?: string;
  downColor?: string;
  showCandleWick?: boolean;
  wickUpColor?: string;
  wickDownColor?: string;
  showCandleBorder?: boolean;
  borderUpColor?: string;
  borderDownColor?: string;
  showLastPriceLine?: boolean;
  lastPriceLineStyle?: LineDashStyle;
  lastPriceLineColor?: string;
  candleWidthRatio?: number;
  candleBackdropColor?: string;
  candleHollowUp?: boolean;
  candleHollowDown?: boolean;
  lastPriceGlow?: boolean;
}

export function formatBarCountdown(
  interval: Interval,
  lastBarTimeSec: number,
  nowMs: number = Date.now(),
): string {
  const stepSec = intervalToSeconds(interval);
  const nextCloseSec = lastBarTimeSec + stepSec;
  const remSec = Math.max(0, Math.floor(nextCloseSec - nowMs / 1000));

  const hours = Math.floor(remSec / 3600);
  const mins = Math.floor((remSec % 3600) / 60);
  const secs = remSec % 60;

  const mm = mins < 10 ? `0${mins}` : `${mins}`;
  const ss = secs < 10 ? `0${secs}` : `${secs}`;
  if (hours > 0) {
    const hh = hours < 10 ? `0${hours}` : `${hours}`;
    return `${hh}:${mm}:${ss}`;
  }
  return `${mm}:${ss}`;
}

function hexToRgba(hexOrColor: string, alpha: number): string {
  if (hexOrColor.startsWith('#') && (hexOrColor.length === 7 || hexOrColor.length === 4)) {
    let r = 0;
    let g = 0;
    let b = 0;
    if (hexOrColor.length === 4) {
      r = parseInt(hexOrColor[1] + hexOrColor[1], 16);
      g = parseInt(hexOrColor[2] + hexOrColor[2], 16);
      b = parseInt(hexOrColor[3] + hexOrColor[3], 16);
    } else {
      r = parseInt(hexOrColor.slice(1, 3), 16);
      g = parseInt(hexOrColor.slice(3, 5), 16);
      b = parseInt(hexOrColor.slice(5, 7), 16);
    }
    return `rgba(${r},${g},${b},${alpha})`;
  }
  return hexOrColor;
}

export class SeriesRenderer {
  render(
    backend: IRendererBackend,
    store: ColumnarBarStore,
    timeScale: TimeScale,
    priceScale: PriceScale,
    chartStyle: ChartStyle,
    theme: ChartTheme,
    opts: SeriesRenderOptions = {},
  ): void {
    const len = store.length;
    if (len === 0) return;

    const { width, height, dpr } = backend;
    if (width <= 0 || height <= 0) return;

    const { from, to } = timeScale.getVisibleBarRange(width, len);
    if (from > to) return;

    const upColor = opts.upColor ?? theme.upColor;
    const downColor = opts.downColor ?? theme.downColor;
    const wickUpColor = opts.wickUpColor ?? upColor;
    const wickDownColor = opts.wickDownColor ?? downColor;
    const borderUpColor = opts.borderUpColor ?? upColor;
    const borderDownColor = opts.borderDownColor ?? downColor;
    const showWick = opts.showCandleWick ?? true;
    const showBorder = opts.showCandleBorder ?? true;

    let opens = store.opens;
    let highs = store.highs;
    let lows = store.lows;
    let closes = store.closes;

    if (chartStyle === 'heikin_ashi') {
      const ha = store.getHeikinAshiArrays();
      opens = ha.opens;
      highs = ha.highs;
      lows = ha.lows;
      closes = ha.closes;
    }

    // Line & Area styles
    if (chartStyle === 'line' || chartStyle === 'area') {
      const points: number[] = [];
      for (let i = from; i <= to; i++) {
        const x = timeScale.indexToX(i, width);
        const y = priceScale.priceToY(closes[i], height);
        points.push(x, y);
      }

      if (chartStyle === 'area') {
        backend.fillArea(
          points,
          height,
          hexToRgba(theme.accent, 0.28),
          hexToRgba(theme.accent, 0.01),
        );
      }
      backend.drawPolyLine(points, theme.accent, 1.75);
      this.renderLivePriceLine(backend, store, priceScale, theme, opts);
      return;
    }

    // LOD pixel-column aggregation when barSpacing < 1.5
    if (timeScale.barSpacing < 1.5) {
      this.renderLODColumns(
        backend,
        timeScale,
        priceScale,
        opens,
        highs,
        lows,
        closes,
        from,
        to,
        upColor,
        downColor,
      );
      this.renderLivePriceLine(backend, store, priceScale, theme, opts);
      return;
    }

    // OHLC Bars
    if (chartStyle === 'bars') {
      const upSegs: number[] = [];
      const downSegs: number[] = [];
      const tickHalf = Math.max(2, Math.min(8, timeScale.barSpacing * 0.34));

      for (let i = from; i <= to; i++) {
        const x = Canvas2DBackend.snapHalf(timeScale.indexToX(i, width), dpr);
        const yO = priceScale.priceToY(opens[i], height);
        const yH = priceScale.priceToY(highs[i], height);
        const yL = priceScale.priceToY(lows[i], height);
        const yC = priceScale.priceToY(closes[i], height);
        const isUp = closes[i] >= opens[i];
        const target = isUp ? upSegs : downSegs;

        target.push(x, yH, x, yL);
        target.push(x - tickHalf, yO, x, yO);
        target.push(x, yC, x + tickHalf, yC);
      }

      const lw = timeScale.barSpacing > 6 ? 1.5 : 1;
      backend.drawLineSegments(upSegs, upColor, lw);
      backend.drawLineSegments(downSegs, downColor, lw);
      this.renderLivePriceLine(backend, store, priceScale, theme, opts);
      return;
    }

    // Candles, Hollow Candles, Heikin Ashi
    const upWicks: number[] = [];
    const downWicks: number[] = [];
    const backdropWicks: number[] = [];
    const isHollowStyle = chartStyle === 'hollow';
    const backdropColor = opts.candleBackdropColor;
    const haloPad = backdropColor && timeScale.barSpacing >= 5 ? 1 : 0;

    // Pass 1 (optional): crisp backdrop halo behind candles when skin artwork is present
    if (backdropColor) {
      for (let i = from; i <= to; i++) {
        const centerCss = timeScale.indexToX(i, width);
        const geom = Canvas2DBackend.calcCandleGeometry(
          centerCss,
          timeScale.barSpacing,
          dpr,
          opts.candleWidthRatio,
        );
        const yO = priceScale.priceToY(opens[i], height);
        const yH = priceScale.priceToY(highs[i], height);
        const yL = priceScale.priceToY(lows[i], height);
        const yC = priceScale.priceToY(closes[i], height);
        const bodyTop = Math.min(yO, yC);
        const bodyBottom = Math.max(yO, yC);
        const bodyHeight = Math.max(1 / dpr, bodyBottom - bodyTop);
        const isUpBar = closes[i] >= opens[i];
        const isHollow =
          (isHollowStyle && isUpBar) ||
          (isUpBar && Boolean(opts.candleHollowUp)) ||
          (!isUpBar && Boolean(opts.candleHollowDown));

        if (showWick) {
          if (isHollow) {
            if (yH < bodyTop) backdropWicks.push(geom.centerX, yH, geom.centerX, bodyTop);
            if (yL > bodyBottom) backdropWicks.push(geom.centerX, bodyBottom, geom.centerX, yL);
          } else {
            backdropWicks.push(geom.centerX, yH, geom.centerX, yL);
          }
        }
        if (isHollow) {
          backend.drawRect(
            geom.x - haloPad,
            bodyTop - haloPad,
            geom.width + haloPad * 2,
            bodyHeight + haloPad * 2,
            backdropColor,
            2,
          );
        } else {
          backend.fillRect(
            geom.x - haloPad,
            bodyTop - haloPad,
            geom.width + haloPad * 2,
            bodyHeight + haloPad * 2,
            backdropColor,
          );
        }
      }
      if (showWick && backdropWicks.length > 0) {
        backend.drawLineSegments(backdropWicks, backdropColor, 3);
      }
    }

    // Batch wicks first, then bodies
    for (let i = from; i <= to; i++) {
      const centerCss = timeScale.indexToX(i, width);
      const geom = Canvas2DBackend.calcCandleGeometry(
        centerCss,
        timeScale.barSpacing,
        dpr,
        opts.candleWidthRatio,
      );
      const yO = priceScale.priceToY(opens[i], height);
      const yH = priceScale.priceToY(highs[i], height);
      const yL = priceScale.priceToY(lows[i], height);
      const yC = priceScale.priceToY(closes[i], height);

      const isUpBar = closes[i] >= opens[i];
      const isHollow =
        (isHollowStyle && isUpBar) ||
        (isUpBar && Boolean(opts.candleHollowUp)) ||
        (!isUpBar && Boolean(opts.candleHollowDown));
      const isUpTrend = isHollowStyle
        ? i > 0
          ? closes[i] >= closes[i - 1]
          : isUpBar
        : isUpBar;

      const fillColor = isUpTrend ? upColor : downColor;
      const borderColor = isUpTrend ? borderUpColor : borderDownColor;
      const bodyTop = Math.min(yO, yC);
      const bodyBottom = Math.max(yO, yC);
      const bodyHeight = Math.max(1 / dpr, bodyBottom - bodyTop);

      if (isHollow) {
        if (showWick) {
          if (yH < bodyTop) (isUpTrend ? upWicks : downWicks).push(geom.centerX, yH, geom.centerX, bodyTop);
          if (yL > bodyBottom) (isUpTrend ? upWicks : downWicks).push(geom.centerX, bodyBottom, geom.centerX, yL);
        }
        backend.fillRect(geom.x, bodyTop, geom.width, bodyHeight, theme.bg);
        backend.drawRect(geom.x, bodyTop, geom.width, bodyHeight, borderColor, 1.2);
      } else {
        if (showWick) {
          (isUpTrend ? upWicks : downWicks).push(geom.centerX, yH, geom.centerX, yL);
        }
        backend.fillRect(geom.x, bodyTop, geom.width, bodyHeight, fillColor);
        if (showBorder && geom.width >= 3 && borderColor.toLowerCase() !== fillColor.toLowerCase()) {
          backend.drawRect(geom.x, bodyTop, geom.width, bodyHeight, borderColor, 1);
        }
      }
    }

    if (showWick) {
      backend.drawLineSegments(upWicks, wickUpColor, 1);
      backend.drawLineSegments(downWicks, wickDownColor, 1);
    }

    this.renderLivePriceLine(backend, store, priceScale, theme, opts);
  }

  private renderLODColumns(
    backend: IRendererBackend,
    timeScale: TimeScale,
    priceScale: PriceScale,
    opens: Float64Array,
    highs: Float64Array,
    lows: Float64Array,
    closes: Float64Array,
    from: number,
    to: number,
    upColor: string,
    downColor: string,
  ): void {
    const { width, height } = backend;
    const upSegs: number[] = [];
    const downSegs: number[] = [];

    let curPx = Math.round(timeScale.indexToX(from, width));
    let colMinLow = lows[from];
    let colMaxHigh = highs[from];
    let colFirstOpen = opens[from];
    let colLastClose = closes[from];

    const flushColumn = () => {
      const yTop = priceScale.priceToY(colMaxHigh, height);
      const yBot = priceScale.priceToY(colMinLow, height);
      const target = colLastClose >= colFirstOpen ? upSegs : downSegs;
      target.push(curPx, yTop, curPx, Math.max(yTop + 1, yBot));
    };

    for (let i = from + 1; i <= to; i++) {
      const px = Math.round(timeScale.indexToX(i, width));
      if (px === curPx) {
        if (lows[i] < colMinLow) colMinLow = lows[i];
        if (highs[i] > colMaxHigh) colMaxHigh = highs[i];
        colLastClose = closes[i];
      } else {
        flushColumn();
        curPx = px;
        colMinLow = lows[i];
        colMaxHigh = highs[i];
        colFirstOpen = opens[i];
        colLastClose = closes[i];
      }
    }
    flushColumn();

    backend.drawLineSegments(upSegs, upColor, 1);
    backend.drawLineSegments(downSegs, downColor, 1);
  }

  private renderLivePriceLine(
    backend: IRendererBackend,
    store: ColumnarBarStore,
    priceScale: PriceScale,
    theme: ChartTheme,
    opts: SeriesRenderOptions = {},
  ): void {
    if (opts.showLastPriceLine === false) return;
    const len = store.length;
    if (len === 0) return;

    const lastIdx = len - 1;
    const lastClose = store.closes[lastIdx];
    const lastOpen = store.opens[lastIdx];
    const y = priceScale.priceToY(lastClose, backend.height);
    if (y < -4 || y > backend.height + 4) return;

    const upColor = opts.upColor ?? theme.upColor;
    const downColor = opts.downColor ?? theme.downColor;
    const color = opts.lastPriceLineColor || (lastClose >= lastOpen ? upColor : downColor);
    const lineStyle = opts.lastPriceLineStyle ?? 'dashed';

    backend.save();
    if (opts.lastPriceGlow) {
      backend.setLineDash([]);
      backend.drawLine(0, y, backend.width, y, hexToRgba(color, 0.22), 4.5);
    }
    if (lineStyle === 'dashed') {
      backend.setLineDash([5, 4]);
    } else if (lineStyle === 'dotted') {
      backend.setLineDash([1.5, 3]);
    } else {
      backend.setLineDash([]);
    }
    backend.drawLine(0, y, backend.width, y, color, opts.lastPriceGlow ? 1.25 : 1.2);
    if (opts.lastPriceGlow) {
      backend.setLineDash([]);
      backend.drawLine(backend.width - 6, y, backend.width, y, color, 2.5);
    }
    backend.restore();
  }
}
