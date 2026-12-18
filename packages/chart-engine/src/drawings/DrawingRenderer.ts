import type { ChartTheme, DrawingObject, Interval } from '@tradiya/shared';
import type { IRendererBackend } from '../renderer/IRendererBackend';
import type { ColumnarBarStore } from '../model/ColumnarBarStore';
import type { TimeScale } from '../model/TimeScale';
import type { PriceScale } from '../model/PriceScale';
import {
  drawingPointToPixel,
  FIB_LEVELS,
  getTextBoundingBox,
  pointToLogicalIndex,
  type PixelPoint,
} from './HitTest';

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
  ): void {
    if (d.points.length === 0) return;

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
          const headLen = 10 + d.style.lineWidth * 1.5;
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
          const label = priceScale.formatPrice(d.points[0].price, minMove);
          const labelW = backend.measureText(label, '600 10px monospace') + 10;
          backend.fillRect(width - labelW - 4, p0.y - 9, labelW, 18, d.style.color);
          backend.drawText(label, width - labelW * 0.5 - 4, p0.y, {
            color: '#FFFFFF',
            font: '600 10px monospace',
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
            backend.setLineDash([4, 4]);
            backend.setGlobalAlpha(0.65);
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
          backend.setLineDash([3, 3]);
          backend.setGlobalAlpha(0.6);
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
              backend.drawText(label, left + 6, lvlY - 4, {
                color: col,
                font: '600 10px ui-monospace, monospace',
                align: 'left',
                baseline: 'bottom',
              });
            }
          }
        }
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
          const font = '600 11px ui-monospace, monospace';
          const boxW = backend.measureText(summary, font) + 14;
          const boxH = 20;
          const midX = x + w * 0.5;
          const boxX = Math.max(4, Math.min(width - boxW - 4, midX - boxW * 0.5));
          const boxY = isUp ? Math.max(4, y - boxH - 4) : Math.min(height - boxH - 4, y + h + 4);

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
        const fontSize = d.style.fontSize ?? 13;
        const font = `500 ${fontSize}px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif`;
        const box = getTextBoundingBox(d, p0);
        if (isSelected) {
          backend.save();
          backend.setLineDash([3, 3]);
          backend.drawRect(box.x, box.y, box.w, box.h, d.style.color, 1);
          backend.restore();
        }
        const lines = (d.text || 'Text').split('\n');
        const lineH = fontSize * 1.3;
        const startY = box.y + 6 + fontSize * 0.5;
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
      for (let i = 0; i < pts.length; i++) {
        backend.drawCircle(pts[i].x, pts[i].y, 5, theme.surface, d.style.color, 2);
      }
    }

    backend.restore();
  }
}
