import type { ChartTheme, Interval, PriceAxisSide } from '@tradiya/shared';
import type { IRendererBackend } from '../renderer/IRendererBackend';
import type { PriceScale, PriceTick } from '../model/PriceScale';
import { TimeScale, type TimeTickMark } from '../model/TimeScale';

export interface PriceAxisRenderOptions {
  side: PriceAxisSide;
  ticks: PriceTick[];
  priceScale: PriceScale;
  minMove: number;
  lastPrice?: number;
  isLastUp?: boolean;
  countdown?: string;
  crosshairPrice?: number | null;
  theme: ChartTheme;
}

export interface TimeAxisRenderOptions {
  ticks: TimeTickMark[];
  crosshairTime?: number | null;
  crosshairX?: number | null;
  crosshairTimeX?: (time: number) => number;
  interval: Interval;
  timeScale: TimeScale;
  chartWidth: number;
  theme: ChartTheme;
}

const AXIS_FONT = '11px ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace';
const AXIS_FONT_BOLD = '600 11px ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace';

export class AxisRenderer {
  renderPriceAxis(backend: IRendererBackend, opts: PriceAxisRenderOptions): void {
    const { width, height } = backend;
    if (width <= 0 || height <= 0 || opts.side === 'none') return;

    const { theme, side, ticks, priceScale, minMove } = opts;
    backend.clear(theme.surface);

    // Border line separating chart from axis
    const borderX = side === 'right' ? 0 : width - 1;
    backend.drawLine(borderX, 0, borderX, height, theme.border, 1);

    // Ticks
    const isRight = side === 'right';
    const tickStart = isRight ? 0 : width - 4;
    const tickEnd = isRight ? 4 : width;
    const textX = isRight ? 8 : width - 8;
    const textAlign: CanvasTextAlign = isRight ? 'left' : 'right';

    const tickSegs: number[] = [];
    for (let i = 0; i < ticks.length; i++) {
      const t = ticks[i];
      if (t.y < 6 || t.y > height - 6) continue;
      tickSegs.push(tickStart, t.y, tickEnd, t.y);
      backend.drawText(t.label, textX, t.y, {
        color: theme.textSecondary,
        font: AXIS_FONT,
        align: textAlign,
        baseline: 'middle',
      });
    }
    backend.drawLineSegments(tickSegs, theme.border, 1);

    // Current Price Pill + Countdown
    if (opts.lastPrice !== undefined && Number.isFinite(opts.lastPrice)) {
      const y = priceScale.priceToY(opts.lastPrice, height);
      if (y >= -12 && y <= height + 12) {
        const bg = opts.isLastUp === false ? theme.downColor : theme.upColor;
        const label = priceScale.formatPrice(opts.lastPrice, minMove);
        const hasCountdown = Boolean(opts.countdown);
        const pillH = hasCountdown ? 30 : 18;
        const pillY = Math.max(2, Math.min(height - pillH - 2, y - pillH / 2));

        backend.fillRect(1, pillY, width - 2, pillH, bg);
        if (hasCountdown) {
          backend.drawText(label, textX, pillY + 9, {
            color: '#FFFFFF',
            font: AXIS_FONT_BOLD,
            align: textAlign,
            baseline: 'middle',
          });
          backend.drawText(opts.countdown!, textX, pillY + 21, {
            color: 'rgba(255,255,255,0.88)',
            font: '10px ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace',
            align: textAlign,
            baseline: 'middle',
          });
        } else {
          backend.drawText(label, textX, pillY + pillH / 2, {
            color: '#FFFFFF',
            font: AXIS_FONT_BOLD,
            align: textAlign,
            baseline: 'middle',
          });
        }
      }
    }

    // Crosshair Price Pill
    if (opts.crosshairPrice !== undefined && opts.crosshairPrice !== null) {
      const y = priceScale.priceToY(opts.crosshairPrice, height);
      if (y >= 0 && y <= height) {
        const label = priceScale.formatPrice(opts.crosshairPrice, minMove);
        const pillH = 18;
        const pillY = Math.max(1, Math.min(height - pillH - 1, y - pillH / 2));
        backend.fillRect(1, pillY, width - 2, pillH, theme.crosshairLabelBg);
        backend.drawText(label, textX, pillY + pillH / 2, {
          color: theme.crosshairLabelText,
          font: AXIS_FONT_BOLD,
          align: textAlign,
          baseline: 'middle',
        });
      }
    }
  }

  renderTimeAxis(backend: IRendererBackend, opts: TimeAxisRenderOptions): void {
    const { width, height } = backend;
    if (width <= 0 || height <= 0) return;

    const { theme, ticks, chartWidth } = opts;
    backend.clear(theme.surface);

    // Top border
    backend.drawLine(0, 0, width, 0, theme.border, 1);

    const tickSegs: number[] = [];
    for (let i = 0; i < ticks.length; i++) {
      const t = ticks[i];
      if (t.x < 0 || t.x > chartWidth) continue;
      tickSegs.push(t.x, 0, t.x, 4);
      backend.drawText(t.label, t.x, height * 0.5 + 2, {
        color: t.isMajor ? theme.textPrimary : theme.textSecondary,
        font: t.isMajor ? AXIS_FONT_BOLD : AXIS_FONT,
        align: 'center',
        baseline: 'middle',
      });
    }
    backend.drawLineSegments(tickSegs, theme.border, 1);

    // Crosshair Time Pill
    if (
      opts.crosshairTime !== undefined &&
      opts.crosshairTime !== null &&
      Number.isFinite(opts.crosshairTime)
    ) {
      const label = TimeScale.formatCrosshairTime(opts.crosshairTime, opts.interval);
      const textW = backend.measureText(label, AXIS_FONT_BOLD);
      const pillW = Math.max(72, textW + 16);
      const pillH = Math.max(18, height - 4);

      const x =
        opts.crosshairX !== undefined && opts.crosshairX !== null
          ? opts.crosshairX
          : opts.crosshairTimeX
            ? opts.crosshairTimeX(opts.crosshairTime)
            : chartWidth * 0.5;
      const pillX = Math.max(2, Math.min(chartWidth - pillW - 2, x - pillW / 2));
      const pillY = Math.max(1, (height - pillH) / 2);

      backend.fillRect(pillX, pillY, pillW, pillH, theme.crosshairLabelBg);
      backend.drawText(label, pillX + pillW / 2, pillY + pillH / 2, {
        color: theme.crosshairLabelText,
        font: AXIS_FONT_BOLD,
        align: 'center',
        baseline: 'middle',
      });
    }
  }
}
