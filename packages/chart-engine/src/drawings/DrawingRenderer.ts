import type { ChartTheme, DrawingObject, Interval } from '@tradiya/shared';
import type { IRendererBackend } from '../renderer/IRendererBackend';
import type { ColumnarBarStore } from '../model/ColumnarBarStore';
import type { TimeScale } from '../model/TimeScale';
import type { PriceScale } from '../model/PriceScale';
import {
  drawingPointToPixel,
  FIB_CHANNEL_LEVELS,
  FIB_EXT_LEVELS,
  FIB_FAN_RATIOS,
  FIB_LEVELS,
  FIB_TIME_SEQ,
  GANN_RATIOS,
  getTextBoundingBox,
  pointToLogicalIndex,
  type PixelPoint,
} from './HitTest';

export interface DrawingFontOptions {
  uiFontFamily?: string;
  monoFontFamily?: string;
}

const DEFAULT_UI_FONT = '-apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
const DEFAULT_MONO_FONT = 'ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace';

const FIB_COLORS = [
  '#787B86',
  '#F44336',
  '#FF9800',
  '#4CAF50',
  '#009688',
  '#2196F3',
  '#787B86',
];

function applyLineStyle(
  backend: IRendererBackend,
  lineStyle: 'solid' | 'dashed' | 'dotted',
): void {
  if (lineStyle === 'dashed') backend.setLineDash([6, 4]);
  else if (lineStyle === 'dotted') backend.setLineDash([2, 3]);
  else backend.setLineDash([]);
}

function extendSegmentToBounds(
  p0: PixelPoint,
  p1: PixelPoint,
  width: number,
  height: number,
  extendLeft: boolean,
  extendRight: boolean,
): { x1: number; y1: number; x2: number; y2: number } {
  const dx = p1.x - p0.x;
  const dy = p1.y - p0.y;
  if (Math.abs(dx) < 1e-6 && Math.abs(dy) < 1e-6) {
    return { x1: p0.x, y1: p0.y, x2: p1.x, y2: p1.y };
  }

  let tMin = 0;
  let tMax = 1;
  const maxSpan = Math.max(width, height) * 4;
  const len = Math.hypot(dx, dy);
  const scale = maxSpan / Math.max(1, len);

  if (extendLeft) tMin = -scale;
  if (extendRight) tMax = 1 + scale;

  return {
    x1: p0.x + dx * tMin,
    y1: p0.y + dy * tMin,
    x2: p0.x + dx * tMax,
    y2: p0.y + dy * tMax,
  };
}

export class DrawingRenderer {
  render(
    backend: IRendererBackend,
    drawings: readonly DrawingObject[],
    paneId: string,
    store: ColumnarBarStore,
    timeScale: TimeScale,
    priceScale: PriceScale,
    interval: Interval,
    minMove: number,
    theme: ChartTheme,
    selectedId: string | null,
    draftDrawing?: DrawingObject | null,
    fonts?: DrawingFontOptions,
  ): void {
    const { width, height } = backend;
    if (width <= 0 || height <= 0) return;

    const list = drawings
      .filter((d) => d.paneId === paneId && d.visible)
      .sort((a, b) => a.zIndex - b.zIndex);

    for (let i = 0; i < list.length; i++) {
      const d = list[i];
      this.renderOne(
        backend,
        d,
        store,
        timeScale,
        priceScale,
        interval,
        minMove,
        theme,
        d.id === selectedId,
        fonts,
      );
    }

    if (draftDrawing && draftDrawing.paneId === paneId) {
      this.renderOne(
        backend,
        draftDrawing,
        store,
        timeScale,
        priceScale,
        interval,
        minMove,
        theme,
        true,
        fonts,
      );
    }
  }

  private renderOne(
    backend: IRendererBackend,
    d: DrawingObject,
    store: ColumnarBarStore,
    timeScale: TimeScale,
    priceScale: PriceScale,
    interval: Interval,
    minMove: number,
    theme: ChartTheme,
    isSelected: boolean,
    fonts?: DrawingFontOptions,
  ): void {
    if (d.points.length === 0) return;

    const uiFont = fonts?.uiFontFamily || DEFAULT_UI_FONT;
    const monoFont = fonts?.monoFontFamily || DEFAULT_MONO_FONT;
    const { width, height } = backend;
    const pts = d.points.map((pt) =>
      drawingPointToPixel(pt, store, timeScale, priceScale, interval, width, height),
    );
    const p0 = pts[0];
    const p1 = pts[1] ?? p0;

    backend.save();
    applyLineStyle(backend, d.style.lineStyle);

    switch (d.type) {
      case 'trendline': {
        if (pts.length >= 2) {
          const seg = extendSegmentToBounds(
            p0,
            p1,
            width,
            height,
            Boolean(d.style.extendLeft),
            Boolean(d.style.extendRight),
          );
          backend.drawLine(seg.x1, seg.y1, seg.x2, seg.y2, d.style.color, d.style.lineWidth);
        }
        break;
      }

      case 'ray': {
        if (pts.length >= 2) {
          const seg = extendSegmentToBounds(p0, p1, width, height, false, true);
          backend.drawLine(seg.x1, seg.y1, seg.x2, seg.y2, d.style.color, d.style.lineWidth);
        }
        break;
      }

      case 'extended_line': {
        if (pts.length >= 2) {
          const seg = extendSegmentToBounds(p0, p1, width, height, true, true);
          backend.drawLine(seg.x1, seg.y1, seg.x2, seg.y2, d.style.color, d.style.lineWidth);
        }
        break;
      }

      case 'arrow': {
        if (pts.length >= 2) {
          backend.drawLine(p0.x, p0.y, p1.x, p1.y, d.style.color, d.style.lineWidth);
          const angle = Math.atan2(p1.y - p0.y, p1.x - p0.x);
          const headLen = 13 + d.style.lineWidth * 2;
          const a1 = angle - Math.PI / 7;
          const a2 = angle + Math.PI / 7;
          backend.setLineDash([]);
          backend.fillPolygon(
            [
              p1.x,
              p1.y,
              p1.x - headLen * Math.cos(a1),
              p1.y - headLen * Math.sin(a1),
              p1.x - headLen * Math.cos(a2),
              p1.y - headLen * Math.sin(a2),
            ],
            d.style.color,
          );
        }
        break;
      }

      case 'hline': {
        backend.drawLine(0, p0.y, width, p0.y, d.style.color, d.style.lineWidth);
        if (d.style.showLabels !== false) {
          const hlineFont = `600 13px ${monoFont}`;
          const label = priceScale.formatPrice(d.points[0].price, minMove);
          const labelW = backend.measureText(label, hlineFont) + 16;
          backend.fillRect(width - labelW - 6, p0.y - 12, labelW, 24, d.style.color);
          backend.drawText(label, width - labelW * 0.5 - 6, p0.y, {
            color: '#FFFFFF',
            font: hlineFont,
            align: 'center',
            baseline: 'middle',
          });
        }
        break;
      }

      case 'vline': {
        backend.drawLine(p0.x, 0, p0.x, height, d.style.color, d.style.lineWidth);
        break;
      }

      case 'channel': {
        if (pts.length >= 2) {
          backend.drawLine(p0.x, p0.y, p1.x, p1.y, d.style.color, d.style.lineWidth);
          if (pts.length >= 3) {
            const p2 = pts[2];
            const dx = p1.x - p0.x;
            const dy = p1.y - p0.y;
            const p3 = { x: p2.x + dx, y: p2.y + dy };
            backend.drawLine(p2.x, p2.y, p3.x, p3.y, d.style.color, d.style.lineWidth);

            // Fill channel interior
            backend.save();
            backend.setGlobalAlpha(d.style.fillOpacity ?? 0.12);
            backend.fillPolygon(
              [p0.x, p0.y, p1.x, p1.y, p3.x, p3.y, p2.x, p2.y],
              d.style.fillColor ?? d.style.color,
            );
            backend.restore();

            // Midline
            backend.save();
            backend.setLineDash([5, 4]);
            backend.setGlobalAlpha(0.85);
            backend.drawLine(
              (p0.x + p2.x) * 0.5,
              (p0.y + p2.y) * 0.5,
              (p1.x + p3.x) * 0.5,
              (p1.y + p3.y) * 0.5,
              d.style.color,
              1,
            );
            backend.restore();
          }
        }
        break;
      }

      case 'fib_retracement': {
        if (pts.length >= 2) {
          const left = d.style.extendLeft ? 0 : Math.min(p0.x, p1.x);
          const right = d.style.extendRight ? width : Math.max(p0.x, p1.x);
          const price0 = d.points[0].price;
          const price1 = d.points[1].price;
          const dy = p1.y - p0.y;
          const dp = price1 - price0;

          // Diagonal guide
          backend.save();
          backend.setLineDash([4, 4]);
          backend.setGlobalAlpha(0.82);
          backend.drawLine(p0.x, p0.y, p1.x, p1.y, d.style.color, 1);
          backend.restore();

          for (let i = 0; i < FIB_LEVELS.length; i++) {
            const lvl = FIB_LEVELS[i];
            const lvlY = p0.y + dy * lvl;
            const lvlPrice = price0 + dp * lvl;
            const col = FIB_COLORS[i] ?? d.style.color;

            if (i > 0) {
              const prevY = p0.y + dy * FIB_LEVELS[i - 1];
              backend.save();
              backend.setGlobalAlpha(0.06);
              backend.fillRect(left, Math.min(prevY, lvlY), right - left, Math.abs(lvlY - prevY), col);
              backend.restore();
            }

            backend.drawLine(left, lvlY, right, lvlY, col, d.style.lineWidth);

            if (d.style.showLabels !== false) {
              const label = `${lvl} (${priceScale.formatPrice(lvlPrice, minMove)})`;
              backend.drawText(label, left + 8, lvlY - 5, {
                color: col,
                font: `600 13px ${monoFont}`,
                align: 'left',
                baseline: 'bottom',
              });
            }
          }
        }
        break;
      }

      case 'trend_angle': {
        if (pts.length >= 2) {
          backend.drawLine(p0.x, p0.y, p1.x, p1.y, d.style.color, d.style.lineWidth);
          const angleRad = Math.atan2(p0.y - p1.y, p1.x - p0.x);
          const deg = ((angleRad * 180) / Math.PI).toFixed(1);
          const arcR = 26;
          backend.save();
          backend.setLineDash([4, 3]);
          backend.setGlobalAlpha(0.78);
          backend.drawLine(p0.x, p0.y, p0.x + 56, p0.y, d.style.color, 1);
          const arcPts: number[] = [];
          const steps = 16;
          for (let s = 0; s <= steps; s++) {
            const a = (-angleRad * s) / steps;
            arcPts.push(p0.x + Math.cos(a) * arcR, p0.y + Math.sin(a) * arcR);
          }
          backend.setLineDash([]);
          backend.drawPolyLine(arcPts, d.style.color, 1.2);
          backend.restore();
          backend.drawText(`${deg}°`, p0.x + 34, p0.y - (angleRad >= 0 ? 12 : -14), {
            color: d.style.color,
            font: `600 13px ${monoFont}`,
            align: 'left',
            baseline: 'middle',
          });
        }
        break;
      }

      case 'info_line': {
        if (pts.length >= 2) {
          backend.drawLine(p0.x, p0.y, p1.x, p1.y, d.style.color, d.style.lineWidth);
          const priceDiff = d.points[1].price - d.points[0].price;
          const pct = d.points[0].price !== 0 ? (priceDiff / d.points[0].price) * 100 : 0;
          const barsCount = Math.abs(
            Math.round(
              pointToLogicalIndex(d.points[1], store, interval) -
                pointToLogicalIndex(d.points[0], store, interval),
            ),
          );
          const angleDeg = ((Math.atan2(p0.y - p1.y, p1.x - p0.x) * 180) / Math.PI).toFixed(1);
          const sign = priceDiff >= 0 ? '+' : '';
          const txt = `${sign}${priceScale.formatPrice(priceDiff, minMove)} (${sign}${pct.toFixed(2)}%) · ${barsCount} bars · ${angleDeg}°`;
          const infoFont = `600 12.5px ${monoFont}`;
          const tw = backend.measureText(txt, infoFont) + 18;
          const th = 24;
          const mx = Math.max(6, Math.min(width - tw - 6, (p0.x + p1.x) * 0.5 - tw * 0.5));
          const my = Math.max(6, Math.min(height - th - 6, (p0.y + p1.y) * 0.5 - th - 6));
          backend.setLineDash([]);
          backend.fillRect(mx, my, tw, th, d.style.color);
          backend.drawText(txt, mx + tw * 0.5, my + th * 0.5, {
            color: '#FFFFFF',
            font: infoFont,
            align: 'center',
            baseline: 'middle',
          });
        }
        break;
      }

      case 'arrow_marker': {
        if (pts.length >= 2) {
          backend.drawLine(p0.x, p0.y, p1.x, p1.y, d.style.color, d.style.lineWidth);
        }
        backend.setLineDash([]);
        const isUpArrow = pts.length < 2 || p1.y <= p0.y;
        const dir = isUpArrow ? -1 : 1;
        backend.fillPolygon(
          [
            p0.x,
            p0.y + dir * 10,
            p0.x - 8,
            p0.y - dir * 4,
            p0.x + 8,
            p0.y - dir * 4,
          ],
          d.style.color,
        );
        break;
      }

      case 'hray': {
        backend.drawLine(p0.x, p0.y, width, p0.y, d.style.color, d.style.lineWidth);
        if (d.style.showLabels !== false) {
          const hlineFont = `600 13px ${monoFont}`;
          const label = priceScale.formatPrice(d.points[0].price, minMove);
          const labelW = backend.measureText(label, hlineFont) + 16;
          backend.fillRect(width - labelW - 6, p0.y - 12, labelW, 24, d.style.color);
          backend.drawText(label, width - labelW * 0.5 - 6, p0.y, {
            color: '#FFFFFF',
            font: hlineFont,
            align: 'center',
            baseline: 'middle',
          });
        }
        break;
      }

      case 'cross_line': {
        backend.drawLine(0, p0.y, width, p0.y, d.style.color, d.style.lineWidth);
        backend.drawLine(p0.x, 0, p0.x, height, d.style.color, d.style.lineWidth);
        break;
      }

      case 'disjoint_channel':
      case 'flat_channel': {
        if (pts.length >= 2) {
          backend.drawLine(p0.x, p0.y, p1.x, p1.y, d.style.color, d.style.lineWidth);
          if (pts.length >= 3) {
            const p2 = pts[2];
            const dx = p1.x - p0.x;
            const dy = p1.y - p0.y;
            const q2 =
              d.type === 'flat_channel'
                ? { x: p0.x, y: p2.y }
                : p2;
            const q3 =
              d.type === 'flat_channel'
                ? { x: p1.x, y: p2.y }
                : { x: p2.x + dx, y: p2.y - dy };
            backend.drawLine(q2.x, q2.y, q3.x, q3.y, d.style.color, d.style.lineWidth);
            backend.save();
            backend.setGlobalAlpha(d.style.fillOpacity ?? 0.12);
            backend.fillPolygon(
              [p0.x, p0.y, p1.x, p1.y, q3.x, q3.y, q2.x, q2.y],
              d.style.fillColor ?? d.style.color,
            );
            backend.restore();
          }
        }
        break;
      }

      case 'fib_channel': {
        if (pts.length >= 2) {
          const offX = pts.length >= 3 ? pts[2].x - p0.x : 0;
          const offY = pts.length >= 3 ? pts[2].y - p0.y : 0;
          backend.drawLine(p0.x, p0.y, p1.x, p1.y, d.style.color, d.style.lineWidth);
          if (pts.length >= 3) {
            for (let i = 1; i < FIB_CHANNEL_LEVELS.length; i++) {
              const lvl = FIB_CHANNEL_LEVELS[i];
              const sx = p0.x + offX * lvl;
              const sy = p0.y + offY * lvl;
              const ex = p1.x + offX * lvl;
              const ey = p1.y + offY * lvl;
              const col = FIB_COLORS[i % FIB_COLORS.length] ?? d.style.color;
              backend.drawLine(sx, sy, ex, ey, col, d.style.lineWidth);
              if (d.style.showLabels !== false) {
                backend.drawText(`${lvl}`, sx + 6, sy - 4, {
                  color: col,
                  font: `600 13px ${monoFont}`,
                  align: 'left',
                  baseline: 'bottom',
                });
              }
            }
          }
        }
        break;
      }

      case 'fib_extension': {
        if (pts.length >= 2) {
          const p2 = pts[2] ?? p1;
          const price0 = d.points[0].price;
          const price1 = d.points[1].price;
          const price2 = (d.points[2] ?? d.points[1]).price;
          const dy = p1.y - p0.y;
          const dp = price1 - price0;
          const left = Math.min(p0.x, p1.x, p2.x);
          const right = d.style.extendRight ? width : Math.max(p0.x, p1.x, p2.x) + 120;

          backend.save();
          backend.setLineDash([4, 4]);
          backend.setGlobalAlpha(0.8);
          backend.drawLine(p0.x, p0.y, p1.x, p1.y, d.style.color, 1);
          if (pts.length >= 3) {
            backend.drawLine(p1.x, p1.y, p2.x, p2.y, d.style.color, 1);
          }
          backend.restore();

          for (let i = 0; i < FIB_EXT_LEVELS.length; i++) {
            const lvl = FIB_EXT_LEVELS[i];
            const lvlY = p2.y + dy * lvl;
            const lvlPrice = price2 + dp * lvl;
            const col = FIB_COLORS[i % FIB_COLORS.length] ?? d.style.color;
            backend.drawLine(left, lvlY, right, lvlY, col, d.style.lineWidth);
            if (d.style.showLabels !== false) {
              backend.drawText(`${lvl} (${priceScale.formatPrice(lvlPrice, minMove)})`, left + 8, lvlY - 5, {
                color: col,
                font: `600 13px ${monoFont}`,
                align: 'left',
                baseline: 'bottom',
              });
            }
          }
        }
        break;
      }

      case 'fib_time_zone': {
        if (pts.length >= 2) {
          const dx = p1.x - p0.x;
          for (let i = 0; i < FIB_TIME_SEQ.length; i++) {
            const fibNum = FIB_TIME_SEQ[i];
            const vx = p0.x + dx * fibNum;
            if (vx < -20 || vx > width + 20) continue;
            const col = FIB_COLORS[i % FIB_COLORS.length] ?? d.style.color;
            backend.drawLine(vx, 0, vx, height, col, d.style.lineWidth);
            if (d.style.showLabels !== false) {
              backend.drawText(`${fibNum}`, vx + 5, 16, {
                color: col,
                font: `600 13px ${monoFont}`,
                align: 'left',
                baseline: 'middle',
              });
            }
          }
        }
        break;
      }

      case 'cyclic_lines': {
        if (pts.length >= 2) {
          const step = Math.abs(p1.x - p0.x);
          if (step < 4) {
            backend.drawLine(p0.x, 0, p0.x, height, d.style.color, d.style.lineWidth);
          } else {
            const startX = p0.x % step;
            for (let vx = startX; vx <= width; vx += step) {
              backend.drawLine(vx, 0, vx, height, d.style.color, d.style.lineWidth);
            }
          }
        }
        break;
      }

      case 'fib_fan': {
        if (pts.length >= 2) {
          backend.drawLine(p0.x, p0.y, p1.x, p1.y, d.style.color, d.style.lineWidth);
          const dy = p1.y - p0.y;
          for (let i = 0; i < FIB_FAN_RATIOS.length; i++) {
            const ratio = FIB_FAN_RATIOS[i];
            const ty = p0.y + dy * ratio;
            const seg = extendSegmentToBounds(p0, { x: p1.x, y: ty }, width, height, false, true);
            const col = FIB_COLORS[i % FIB_COLORS.length] ?? d.style.color;
            backend.drawLine(seg.x1, seg.y1, seg.x2, seg.y2, col, d.style.lineWidth);
            if (d.style.showLabels !== false) {
              backend.drawText(`${ratio}`, p1.x + 6, ty, {
                color: col,
                font: `600 12.5px ${monoFont}`,
                align: 'left',
                baseline: 'middle',
              });
            }
          }
        }
        break;
      }

      case 'fib_circles': {
        if (pts.length >= 2) {
          const rBase = Math.hypot(p1.x - p0.x, p1.y - p0.y);
          backend.save();
          backend.setLineDash([4, 4]);
          backend.drawLine(p0.x, p0.y, p1.x, p1.y, d.style.color, 1);
          backend.restore();
          for (let i = 1; i < FIB_LEVELS.length; i++) {
            const ratio = FIB_LEVELS[i];
            const col = FIB_COLORS[i % FIB_COLORS.length] ?? d.style.color;
            backend.drawCircle(p0.x, p0.y, rBase * ratio, undefined, col, d.style.lineWidth);
            if (d.style.showLabels !== false) {
              backend.drawText(`${ratio}`, p0.x + rBase * ratio + 4, p0.y, {
                color: col,
                font: `600 12.5px ${monoFont}`,
                align: 'left',
                baseline: 'middle',
              });
            }
          }
        }
        break;
      }

      case 'pitchfork': {
        if (pts.length >= 2) {
          backend.drawLine(p0.x, p0.y, p1.x, p1.y, d.style.color, 1);
          if (pts.length >= 3) {
            const p2 = pts[2];
            backend.drawLine(p1.x, p1.y, p2.x, p2.y, d.style.color, d.style.lineWidth);
            const mid = { x: (p1.x + p2.x) * 0.5, y: (p1.y + p2.y) * 0.5 };
            const dx = mid.x - p0.x;
            const dy = mid.y - p0.y;
            const medSeg = extendSegmentToBounds(p0, mid, width, height, false, true);
            backend.drawLine(medSeg.x1, medSeg.y1, medSeg.x2, medSeg.y2, d.style.color, d.style.lineWidth);
            const topSeg = extendSegmentToBounds(p1, { x: p1.x + dx, y: p1.y + dy }, width, height, false, true);
            const botSeg = extendSegmentToBounds(p2, { x: p2.x + dx, y: p2.y + dy }, width, height, false, true);
            backend.drawLine(topSeg.x1, topSeg.y1, topSeg.x2, topSeg.y2, d.style.color, d.style.lineWidth);
            backend.drawLine(botSeg.x1, botSeg.y1, botSeg.x2, botSeg.y2, d.style.color, d.style.lineWidth);
            backend.save();
            backend.setGlobalAlpha(d.style.fillOpacity ?? 0.1);
            backend.fillPolygon(
              [p1.x, p1.y, topSeg.x2, topSeg.y2, botSeg.x2, botSeg.y2, p2.x, p2.y],
              d.style.fillColor ?? d.style.color,
            );
            backend.restore();
          }
        }
        break;
      }

      case 'gann_box': {
        if (pts.length >= 2) {
          const x = Math.min(p0.x, p1.x);
          const y = Math.min(p0.y, p1.y);
          const w = Math.abs(p1.x - p0.x);
          const h = Math.abs(p1.y - p0.y);
          backend.save();
          backend.setGlobalAlpha(d.style.fillOpacity ?? 0.1);
          backend.fillRect(x, y, w, h, d.style.fillColor ?? d.style.color);
          backend.restore();
          backend.drawRect(x, y, w, h, d.style.color, d.style.lineWidth);
          const gridFracs = [0.25, 0.382, 0.5, 0.618, 0.75];
          backend.save();
          backend.setGlobalAlpha(0.75);
          for (let i = 0; i < gridFracs.length; i++) {
            const f = gridFracs[i];
            backend.drawLine(x, y + h * f, x + w, y + h * f, d.style.color, 1);
            backend.drawLine(x + w * f, y, x + w * f, y + h, d.style.color, 1);
          }
          backend.drawLine(x, y, x + w, y + h, d.style.color, 1);
          backend.drawLine(x, y + h, x + w, y, d.style.color, 1);
          backend.restore();
        }
        break;
      }

      case 'gann_fan': {
        if (pts.length >= 2) {
          const dx = p1.x - p0.x || 1;
          const dy = p1.y - p0.y;
          const labels = ['1x8', '1x4', '1x3', '1x2', '1x1', '2x1', '3x1', '4x1', '8x1'];
          for (let i = 0; i < GANN_RATIOS.length; i++) {
            const ratio = GANN_RATIOS[i];
            const ty = p0.y + dy * ratio;
            const seg = extendSegmentToBounds(p0, { x: p0.x + dx, y: ty }, width, height, false, true);
            const col = FIB_COLORS[i % FIB_COLORS.length] ?? d.style.color;
            backend.drawLine(seg.x1, seg.y1, seg.x2, seg.y2, col, ratio === 1 ? d.style.lineWidth : 1.2);
            if (d.style.showLabels !== false) {
              backend.drawText(labels[i] ?? `${ratio}`, p0.x + dx * 0.85, p0.y + dy * ratio * 0.85, {
                color: col,
                font: `600 12px ${monoFont}`,
                align: 'left',
                baseline: 'bottom',
              });
            }
          }
        }
        break;
      }

      case 'brush':
      case 'highlighter': {
        if (pts.length >= 2) {
          const flat: number[] = [];
          for (let i = 0; i < pts.length; i++) {
            flat.push(pts[i].x, pts[i].y);
          }
          backend.save();
          if (d.type === 'highlighter') {
            backend.setGlobalAlpha(d.style.fillOpacity ?? 0.35);
          }
          backend.drawPolyLine(flat, d.style.color, d.style.lineWidth);
          backend.restore();
        }
        break;
      }

      case 'rotated_rect': {
        if (pts.length >= 2) {
          if (pts.length < 3) {
            backend.drawLine(p0.x, p0.y, p1.x, p1.y, d.style.color, d.style.lineWidth);
          } else {
            const p2 = pts[2];
            const dx = p1.x - p0.x;
            const dy = p1.y - p0.y;
            const len = Math.max(1, Math.hypot(dx, dy));
            const nx = -dy / len;
            const ny = dx / len;
            const proj = (p2.x - p0.x) * nx + (p2.y - p0.y) * ny;
            const q2 = { x: p1.x + nx * proj, y: p1.y + ny * proj };
            const q3 = { x: p0.x + nx * proj, y: p0.y + ny * proj };
            backend.save();
            backend.setGlobalAlpha(d.style.fillOpacity ?? 0.14);
            backend.fillPolygon(
              [p0.x, p0.y, p1.x, p1.y, q2.x, q2.y, q3.x, q3.y],
              d.style.fillColor ?? d.style.color,
            );
            backend.restore();
            backend.drawPolyLine(
              [p0.x, p0.y, p1.x, p1.y, q2.x, q2.y, q3.x, q3.y, p0.x, p0.y],
              d.style.color,
              d.style.lineWidth,
            );
          }
        }
        break;
      }

      case 'circle': {
        if (pts.length >= 2) {
          const r = Math.hypot(p1.x - p0.x, p1.y - p0.y);
          backend.save();
          backend.setGlobalAlpha(d.style.fillOpacity ?? 0.14);
          backend.drawCircle(p0.x, p0.y, r, d.style.fillColor ?? d.style.color, undefined, 0);
          backend.restore();
          backend.drawCircle(p0.x, p0.y, r, undefined, d.style.color, d.style.lineWidth);
        }
        break;
      }

      case 'ellipse': {
        if (pts.length >= 2) {
          const cx = (p0.x + p1.x) * 0.5;
          const cy = (p0.y + p1.y) * 0.5;
          const rx = Math.max(4, Math.abs(p1.x - p0.x) * 0.5);
          const ry = Math.max(4, Math.abs(p1.y - p0.y) * 0.5);
          const segs = 40;
          const poly: number[] = [];
          for (let i = 0; i <= segs; i++) {
            const a = (i / segs) * Math.PI * 2;
            poly.push(cx + Math.cos(a) * rx, cy + Math.sin(a) * ry);
          }
          backend.save();
          backend.setGlobalAlpha(d.style.fillOpacity ?? 0.14);
          backend.fillPolygon(poly, d.style.fillColor ?? d.style.color);
          backend.restore();
          backend.drawPolyLine(poly, d.style.color, d.style.lineWidth);
        }
        break;
      }

      case 'triangle': {
        if (pts.length >= 2) {
          const flat: number[] = [];
          for (let i = 0; i < pts.length; i++) flat.push(pts[i].x, pts[i].y);
          if (pts.length >= 3) {
            backend.save();
            backend.setGlobalAlpha(d.style.fillOpacity ?? 0.16);
            backend.fillPolygon(flat, d.style.fillColor ?? d.style.color);
            backend.restore();
            flat.push(p0.x, p0.y);
          }
          backend.drawPolyLine(flat, d.style.color, d.style.lineWidth);
        }
        break;
      }

      case 'arc': {
        if (pts.length >= 2) {
          if (pts.length < 3) {
            backend.drawLine(p0.x, p0.y, p1.x, p1.y, d.style.color, d.style.lineWidth);
          } else {
            const p2 = pts[2];
            const ctrl = {
              x: 2 * p2.x - (p0.x + p1.x) * 0.5,
              y: 2 * p2.y - (p0.y + p1.y) * 0.5,
            };
            const curve: number[] = [];
            const steps = 28;
            for (let s = 0; s <= steps; s++) {
              const t = s / steps;
              const mt = 1 - t;
              curve.push(
                mt * mt * p0.x + 2 * mt * t * ctrl.x + t * t * p1.x,
                mt * mt * p0.y + 2 * mt * t * ctrl.y + t * t * p1.y,
              );
            }
            backend.save();
            backend.setGlobalAlpha(d.style.fillOpacity ?? 0.12);
            backend.fillPolygon(curve, d.style.fillColor ?? d.style.color);
            backend.restore();
            backend.drawPolyLine(curve, d.style.color, d.style.lineWidth);
          }
        }
        break;
      }

      case 'polyline': {
        if (pts.length >= 2) {
          const flat: number[] = [];
          for (let i = 0; i < pts.length; i++) flat.push(pts[i].x, pts[i].y);
          backend.drawPolyLine(flat, d.style.color, d.style.lineWidth);
        }
        break;
      }

      case 'xabcd_pattern':
      case 'abcd_pattern':
      case 'triangle_pattern':
      case 'head_shoulders':
      case 'elliott_impulse':
      case 'elliott_correction': {
        if (pts.length >= 2) {
          const flat: number[] = [];
          for (let i = 0; i < pts.length; i++) flat.push(pts[i].x, pts[i].y);
          if (d.type === 'triangle_pattern' && pts.length >= 3) {
            backend.save();
            backend.setGlobalAlpha(d.style.fillOpacity ?? 0.14);
            backend.fillPolygon(flat, d.style.fillColor ?? d.style.color);
            backend.restore();
          } else if (d.type === 'xabcd_pattern') {
            if (pts.length >= 3) {
              backend.save();
              backend.setGlobalAlpha(d.style.fillOpacity ?? 0.14);
              backend.fillPolygon(
                [pts[0].x, pts[0].y, pts[1].x, pts[1].y, pts[2].x, pts[2].y],
                d.style.fillColor ?? d.style.color,
              );
              if (pts.length >= 5) {
                backend.fillPolygon(
                  [pts[2].x, pts[2].y, pts[3].x, pts[3].y, pts[4].x, pts[4].y],
                  d.style.fillColor ?? d.style.color,
                );
              }
              backend.restore();
            }
          } else if (d.type === 'head_shoulders' && pts.length >= 5) {
            // Draw neckline connecting left trough (pts[2]) & right trough (pts[4])
            const neckSeg = extendSegmentToBounds(pts[2], pts[4], width, height, false, true);
            backend.save();
            backend.setLineDash([5, 4]);
            backend.drawLine(neckSeg.x1, neckSeg.y1, neckSeg.x2, neckSeg.y2, d.style.color, 1.4);
            backend.restore();
          }

          backend.drawPolyLine(flat, d.style.color, d.style.lineWidth);

          const labelsByType: Record<string, string[]> = {
            xabcd_pattern: ['X', 'A', 'B', 'C', 'D'],
            abcd_pattern: ['A', 'B', 'C', 'D'],
            triangle_pattern: ['A', 'B', 'C', 'D'],
            head_shoulders: ['LS', 'L-Neck', 'H', 'R-Neck', 'RS', 'Break', 'End'],
            elliott_impulse: ['0', '1', '2', '3', '4', '5'],
            elliott_correction: ['0', 'A', 'B', 'C'],
          };
          const tags = labelsByType[d.type] ?? [];
          for (let i = 0; i < pts.length; i++) {
            const lbl = tags[i] ?? `${i}`;
            const isPeak =
              i > 0 && i < pts.length - 1
                ? pts[i].y < pts[i - 1].y && pts[i].y <= pts[i + 1].y
                : i === 0
                  ? pts[0].y <= p1.y
                  : pts[i].y <= pts[i - 1].y;
            const yOff = isPeak ? -14 : 14;
            backend.fillRect(pts[i].x - 10, pts[i].y + yOff - 9, 20, 18, d.style.color);
            backend.drawText(lbl, pts[i].x, pts[i].y + yOff, {
              color: '#FFFFFF',
              font: `600 11.5px ${monoFont}`,
              align: 'center',
              baseline: 'middle',
            });
          }
        }
        break;
      }

      case 'long_position':
      case 'short_position': {
        if (pts.length >= 2) {
          const isLong = d.type === 'long_position';
          const p2 = pts[2] ?? { x: p0.x, y: p0.y + (p0.y - p1.y) };
          const left = Math.min(p0.x, p1.x);
          const right = Math.max(p1.x, p0.x + 80);
          const boxW = Math.max(80, right - left);
          const entryY = p0.y;
          const targetY = p1.y;
          const stopY = p2.y;

          // Profit zone (green)
          const profTop = Math.min(entryY, targetY);
          const profH = Math.max(2, Math.abs(targetY - entryY));
          backend.save();
          backend.setGlobalAlpha(d.style.fillOpacity ?? 0.22);
          backend.fillRect(left, profTop, boxW, profH, theme.upColor);
          backend.restore();
          backend.drawRect(left, profTop, boxW, profH, theme.upColor, 1);

          // Stop zone (red)
          const stopTop = Math.min(entryY, stopY);
          const stopH = Math.max(2, Math.abs(stopY - entryY));
          backend.save();
          backend.setGlobalAlpha(d.style.fillOpacity ?? 0.22);
          backend.fillRect(left, stopTop, boxW, stopH, theme.downColor);
          backend.restore();
          backend.drawRect(left, stopTop, boxW, stopH, theme.downColor, 1);

          // Entry line
          backend.drawLine(left, entryY, left + boxW, entryY, d.style.color, 1.6);

          // TradingView-style summary pill
          const entryPrice = d.points[0].price;
          const targetPrice = d.points[1].price;
          const stopPrice = (d.points[2] ?? d.points[1]).price;
          const reward = Math.abs(targetPrice - entryPrice);
          const risk = Math.max(1e-9, Math.abs(entryPrice - stopPrice));
          const rr = reward / risk;
          const targetPct = entryPrice !== 0 ? (reward / entryPrice) * 100 : 0;
          const stopPct = entryPrice !== 0 ? (Math.abs(entryPrice - stopPrice) / entryPrice) * 100 : 0;
          const summary = `${isLong ? 'Long' : 'Short'} · R/R ${rr.toFixed(2)} · +${targetPct.toFixed(2)}% / -${stopPct.toFixed(2)}%`;
          const posFont = `600 12.5px ${monoFont}`;
          const pillW = Math.max(150, backend.measureText(summary, posFont) + 20);
          const pillH = 24;
          const pillX = Math.max(6, Math.min(width - pillW - 6, left + boxW * 0.5 - pillW * 0.5));
          const pillY = entryY - pillH * 0.5;
          backend.setLineDash([]);
          backend.fillRect(pillX, pillY, pillW, pillH, theme.surface);
          backend.drawRect(pillX, pillY, pillW, pillH, d.style.color, 1.2);
          backend.drawText(summary, pillX + pillW * 0.5, entryY, {
            color: theme.textPrimary,
            font: posFont,
            align: 'center',
            baseline: 'middle',
          });
        }
        break;
      }

      case 'forecast': {
        if (pts.length >= 2) {
          const isUp = d.points[1].price >= d.points[0].price;
          const col = d.style.color || (isUp ? theme.upColor : theme.downColor);
          const x = Math.min(p0.x, p1.x);
          const y = Math.min(p0.y, p1.y);
          const w = Math.abs(p1.x - p0.x);
          const h = Math.abs(p1.y - p0.y);
          backend.save();
          backend.setGlobalAlpha(d.style.fillOpacity ?? 0.14);
          backend.fillRect(x, y, w, h, col);
          backend.restore();
          backend.drawLine(p0.x, p0.y, p1.x, p1.y, col, d.style.lineWidth);
          backend.drawCircle(p1.x, p1.y, 4, col, '#FFFFFF', 1.5);
          const diff = d.points[1].price - d.points[0].price;
          const pct = d.points[0].price !== 0 ? (diff / d.points[0].price) * 100 : 0;
          const sign = diff >= 0 ? '+' : '';
          const msg = `${priceScale.formatPrice(d.points[1].price, minMove)} (${sign}${pct.toFixed(2)}%)`;
          const fcFont = `600 12.5px ${monoFont}`;
          const tw = backend.measureText(msg, fcFont) + 18;
          const th = 24;
          const bx = Math.max(6, Math.min(width - tw - 6, p1.x + 8));
          const by = Math.max(6, Math.min(height - th - 6, p1.y - th * 0.5));
          backend.fillRect(bx, by, tw, th, col);
          backend.drawText(msg, bx + tw * 0.5, by + th * 0.5, {
            color: '#FFFFFF',
            font: fcFont,
            align: 'center',
            baseline: 'middle',
          });
        }
        break;
      }

      case 'bars_pattern': {
        if (pts.length >= 2) {
          const x = Math.min(p0.x, p1.x);
          const y = Math.min(p0.y, p1.y);
          const w = Math.max(12, Math.abs(p1.x - p0.x));
          const h = Math.max(12, Math.abs(p1.y - p0.y));
          backend.save();
          backend.setGlobalAlpha(0.14);
          backend.fillRect(x, y, w, h, d.style.color);
          backend.setGlobalAlpha(0.75);
          const count = Math.max(4, Math.min(18, Math.floor(w / 10)));
          for (let i = 0; i < count; i++) {
            const bx = x + (i + 0.5) * (w / count);
            const frac = 0.25 + 0.5 * Math.abs(Math.sin(i * 1.15));
            const top = y + h * (1 - frac) * 0.5;
            const bot = top + h * frac;
            backend.drawLine(bx, top, bx, bot, d.style.color, 2);
          }
          backend.restore();
          backend.drawRect(x, y, w, h, d.style.color, 1);
        }
        break;
      }

      case 'date_range':
      case 'date_price_range': {
        if (pts.length >= 2) {
          const x = Math.min(p0.x, p1.x);
          const y = Math.min(p0.y, p1.y);
          const w = Math.abs(p1.x - p0.x);
          const h = Math.abs(p1.y - p0.y);
          const priceDiff = d.points[1].price - d.points[0].price;
          const pctDiff = d.points[0].price !== 0 ? (priceDiff / d.points[0].price) * 100 : 0;
          const isUp = priceDiff >= 0;
          const col =
            d.type === 'date_range'
              ? d.style.color || '#2962FF'
              : d.style.color || (isUp ? theme.upColor : theme.downColor);

          backend.save();
          backend.setGlobalAlpha(d.style.fillOpacity ?? 0.16);
          backend.fillRect(x, y, w, h, col);
          backend.restore();
          backend.drawRect(x, y, w, h, col, d.style.lineWidth);

          const idx0 = pointToLogicalIndex(d.points[0], store, interval);
          const idx1 = pointToLogicalIndex(d.points[1], store, interval);
          const barsCount = Math.abs(Math.round(idx1 - idx0));
          const dtSec = Math.abs(d.points[1].time - d.points[0].time);
          const days = Math.floor(dtSec / 86400);
          const hrs = Math.floor((dtSec % 86400) / 3600);
          const timeStr = days > 0 ? `${days}d ${hrs}h` : `${hrs}h`;
          const sign = priceDiff >= 0 ? '+' : '';
          const summary =
            d.type === 'date_range'
              ? `${barsCount} bars · ${timeStr}`
              : `${sign}${priceScale.formatPrice(priceDiff, minMove)} (${sign}${pctDiff.toFixed(2)}%) · ${barsCount} bars (${timeStr})`;
          const font = `600 13px ${monoFont}`;
          const boxW = backend.measureText(summary, font) + 22;
          const boxH = 28;
          const midX = x + w * 0.5;
          const boxX = Math.max(6, Math.min(width - boxW - 6, midX - boxW * 0.5));
          const boxY = Math.min(height - boxH - 6, y + h + 6);

          backend.setLineDash([]);
          backend.fillRect(boxX, boxY, boxW, boxH, col);
          backend.drawText(summary, boxX + boxW * 0.5, boxY + boxH * 0.5, {
            color: '#FFFFFF',
            font,
            align: 'center',
            baseline: 'middle',
          });
        }
        break;
      }

      case 'callout': {
        if (pts.length >= 2) {
          backend.drawLine(p0.x, p0.y, p1.x, p1.y, d.style.color, d.style.lineWidth);
          const box = getTextBoundingBox(d, p1);
          backend.fillRect(box.x, box.y, box.w, box.h, theme.surface);
          backend.drawRect(box.x, box.y, box.w, box.h, d.style.color, 1.4);
          backend.drawText(d.text || 'Callout', box.x + 8, box.y + box.h * 0.5, {
            color: d.style.color,
            font: `500 ${d.style.fontSize ?? 14}px ${uiFont}`,
            align: 'left',
            baseline: 'middle',
          });
        }
        break;
      }

      case 'anchored_note': {
        const fontSize = d.style.fontSize ?? 15;
        const box = getTextBoundingBox(d, p0);
        backend.fillRect(box.x, box.y, box.w, box.h, theme.surface);
        backend.drawRect(box.x, box.y, box.w, box.h, d.style.color, 1.5);
        backend.drawCircle(p0.x, p0.y, 4, d.style.color, theme.surface, 1.5);
        backend.drawText(d.text || 'Anchored Note', box.x + 8, box.y + box.h * 0.5, {
          color: d.style.color,
          font: `500 ${fontSize}px ${uiFont}`,
          align: 'left',
          baseline: 'middle',
        });
        break;
      }

      case 'price_label': {
        const lbl = priceScale.formatPrice(d.points[0].price, minMove);
        const font = `600 13px ${monoFont}`;
        const bw = backend.measureText(lbl, font) + 18;
        const bh = 24;
        backend.setLineDash([]);
        backend.fillPolygon(
          [p0.x, p0.y, p0.x + 8, p0.y - bh * 0.5, p0.x + 8 + bw, p0.y - bh * 0.5, p0.x + 8 + bw, p0.y + bh * 0.5, p0.x + 8, p0.y + bh * 0.5],
          d.style.color,
        );
        backend.drawText(lbl, p0.x + 8 + bw * 0.5, p0.y, {
          color: '#FFFFFF',
          font,
          align: 'center',
          baseline: 'middle',
        });
        break;
      }

      case 'flag_mark': {
        backend.setLineDash([]);
        backend.drawLine(p0.x, p0.y, p0.x, p0.y - 22, theme.textPrimary, 1.8);
        backend.fillPolygon(
          [p0.x, p0.y - 22, p0.x + 18, p0.y - 16, p0.x, p0.y - 10],
          d.style.color,
        );
        break;
      }

      case 'rect': {
        if (pts.length >= 2) {
          const x = Math.min(p0.x, p1.x);
          const y = Math.min(p0.y, p1.y);
          const w = Math.abs(p1.x - p0.x);
          const h = Math.abs(p1.y - p0.y);

          backend.save();
          backend.setGlobalAlpha(d.style.fillOpacity ?? 0.14);
          backend.fillRect(x, y, w, h, d.style.fillColor ?? d.style.color);
          backend.restore();

          backend.drawRect(x, y, w, h, d.style.color, d.style.lineWidth);
        }
        break;
      }

      case 'price_range': {
        if (pts.length >= 2) {
          const x = Math.min(p0.x, p1.x);
          const y = Math.min(p0.y, p1.y);
          const w = Math.abs(p1.x - p0.x);
          const h = Math.abs(p1.y - p0.y);
          const priceDiff = d.points[1].price - d.points[0].price;
          const pctDiff = d.points[0].price !== 0 ? (priceDiff / d.points[0].price) * 100 : 0;
          const isUp = priceDiff >= 0;
          const col = d.style.color || (isUp ? theme.upColor : theme.downColor);

          backend.save();
          backend.setGlobalAlpha(d.style.fillOpacity ?? 0.16);
          backend.fillRect(x, y, w, h, col);
          backend.restore();

          backend.drawRect(x, y, w, h, col, d.style.lineWidth);

          const idx0 = pointToLogicalIndex(d.points[0], store, interval);
          const idx1 = pointToLogicalIndex(d.points[1], store, interval);
          const barsCount = Math.abs(Math.round(idx1 - idx0));

          const sign = priceDiff >= 0 ? '+' : '';
          const summary = `${sign}${priceScale.formatPrice(priceDiff, minMove)} (${sign}${pctDiff.toFixed(2)}%) · ${barsCount} bars`;
          const font = `600 13px ${monoFont}`;
          const boxW = backend.measureText(summary, font) + 22;
          const boxH = 28;
          const midX = x + w * 0.5;
          const boxX = Math.max(6, Math.min(width - boxW - 6, midX - boxW * 0.5));
          const boxY = isUp ? Math.max(6, y - boxH - 6) : Math.min(height - boxH - 6, y + h + 6);

          backend.setLineDash([]);
          backend.fillRect(boxX, boxY, boxW, boxH, col);
          backend.drawText(summary, boxX + boxW * 0.5, boxY + boxH * 0.5, {
            color: '#FFFFFF',
            font,
            align: 'center',
            baseline: 'middle',
          });
        }
        break;
      }

      case 'text': {
        const fontSize = d.style.fontSize ?? 15;
        const font = `500 ${fontSize}px ${uiFont}`;
        const box = getTextBoundingBox(d, p0);
        if (isSelected) {
          backend.save();
          backend.setLineDash([3, 3]);
          backend.drawRect(box.x, box.y, box.w, box.h, d.style.color, 1);
          backend.restore();
        }
        const lines = (d.text || 'Text').split('\n');
        const lineH = fontSize * 1.35;
        const startY = box.y + 6 + fontSize * 0.65;
        for (let i = 0; i < lines.length; i++) {
          backend.drawText(lines[i], p0.x, startY + i * lineH, {
            color: d.style.color,
            font,
            align: 'left',
            baseline: 'middle',
          });
        }
        break;
      }
    }

    // Selection anchor handles
    if (isSelected) {
      backend.setLineDash([]);
      const handlePts =
        (d.type === 'brush' || d.type === 'highlighter') && pts.length > 2
          ? [pts[0], pts[pts.length - 1]]
          : pts;
      for (let i = 0; i < handlePts.length; i++) {
        backend.drawCircle(handlePts[i].x, handlePts[i].y, 6, theme.surface, d.style.color, 2.2);
      }
    }

    backend.restore();
  }
}
