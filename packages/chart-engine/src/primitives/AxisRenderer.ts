import type { ChartTheme, Interval, Locale, PriceAxisSide } from '@tradiya/shared';
import type { IRendererBackend } from '../renderer/IRendererBackend';
import type { PriceScale, PriceTick } from '../model/PriceScale';
import { TimeScale, type TimeTickMark } from '../model/TimeScale';

export interface IndicatorAxisLabel {
  label: string;
  value: number;
  color: string;
}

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
  locale?: Locale;
  quoteAsset?: string;
  highPrice?: number | null;
  lowPrice?: number | null;
  indicatorLabels?: IndicatorAxisLabel[];
  compactLargeValues?: boolean;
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
  locale?: Locale;
}

const AXIS_FONT = '10.5px ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace';
const AXIS_FONT_BOLD = '600 10.5px ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace';
const PILL_FONT_SM = '600 9.5px ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace';
const BADGE_FONT = '600 9.5px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';

interface OccupiedRange {
  top: number;
  bottom: number;
}

function clampVal(v: number, min: number, max: number): number {
  return v < min ? min : v > max ? max : v;
}

function collides(top: number, pillH: number, occupied: OccupiedRange[]): boolean {
  const bottom = top + pillH;
  for (let i = 0; i < occupied.length; i++) {
    const r = occupied[i];
    if (top < r.bottom + 2 && bottom + 2 > r.top) {
      return true;
    }
  }
  return false;
}

function findFreePillY(
  centerY: number,
  pillH: number,
  minTop: number,
  maxBottom: number,
  occupied: OccupiedRange[],
): number | null {
  if (maxBottom - minTop < pillH) return null;
  const baseTop = clampVal(centerY - pillH * 0.5, minTop, maxBottom - pillH);
  const step = pillH + 2;
  const offsets = [0, -step, step, -step * 2, step * 2, -step * 3, step * 3];

  for (let i = 0; i < offsets.length; i++) {
    const candidate = clampVal(baseTop + offsets[i], minTop, maxBottom - pillH);
    if (!collides(candidate, pillH, occupied)) {
      return candidate;
    }
  }
  return null;
}

export class AxisRenderer {
  renderPriceAxis(backend: IRendererBackend, opts: PriceAxisRenderOptions): void {
    const { width, height } = backend;
    if (width <= 0 || height <= 0 || opts.side === 'none') return;

    const { theme, side, ticks, priceScale, minMove } = opts;
    const compactLargeValues = Boolean(opts.compactLargeValues);
    const locale: Locale = opts.locale ?? 'zh-CN';
    backend.clear(theme.surface);

    // Border line separating chart from axis
    const borderX = side === 'right' ? 0 : width - 1;
    backend.drawLine(borderX, 0, borderX, height, theme.border, 1);

    // Ticks
    const isRight = side === 'right';
    const tickStart = isRight ? 0 : width - 3;
    const tickEnd = isRight ? 3 : width;
    const textX = isRight ? 5 : width - 5;
    const textAlign: CanvasTextAlign = isRight ? 'left' : 'right';
    const minTickY = opts.quoteAsset ? 18 : 6;

    const tickSegs: number[] = [];
    for (let i = 0; i < ticks.length; i++) {
      const t = ticks[i];
      if (t.y < minTickY || t.y > height - 6) continue;
      tickSegs.push(tickStart, t.y, tickEnd, t.y);
      const label = compactLargeValues
        ? priceScale.formatPrice(t.price, minMove, true)
        : t.label;
      backend.drawText(label, textX, t.y, {
        color: theme.textSecondary,
        font: AXIS_FONT,
        align: textAlign,
        baseline: 'middle',
      });
    }
    backend.drawLineSegments(tickSegs, theme.border, 1);

    // Subtle quoteAsset badge at top of main price axis
    if (opts.quoteAsset) {
      backend.drawText(opts.quoteAsset, textX, 9, {
        color: theme.textSecondary,
        font: BADGE_FONT,
        align: textAlign,
        baseline: 'middle',
        maxWidth: width - 12,
      });
    }

    const occupied: OccupiedRange[] = [];
    const occupiedY: number[] = [];
    const minPillTop = opts.quoteAsset ? 18 : 2;
    const maxPillBottom = height - 2;

    // Reserve Crosshair Price Pill slot first so secondary pills never overlap it
    let crosshairPill: { pillY: number; label: string } | null = null;
    if (opts.crosshairPrice !== undefined && opts.crosshairPrice !== null) {
      const y = priceScale.priceToY(opts.crosshairPrice, height);
      if (y >= 0 && y <= height) {
        const pillH = 18;
        const pillY = Math.max(1, Math.min(height - pillH - 1, y - pillH / 2));
        crosshairPill = {
          pillY,
          label: priceScale.formatPrice(opts.crosshairPrice, minMove, compactLargeValues),
        };
        occupied.push({ top: pillY, bottom: pillY + pillH });
        occupiedY.push(pillY + pillH * 0.5);
      }
    }

    // Current Price Pill + Countdown
    if (opts.lastPrice !== undefined && Number.isFinite(opts.lastPrice)) {
      const y = priceScale.priceToY(opts.lastPrice, height);
      if (y >= -12 && y <= height + 12) {
        const bg = opts.isLastUp === false ? theme.downColor : theme.upColor;
        const label = priceScale.formatPrice(opts.lastPrice, minMove, compactLargeValues);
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
            maxWidth: width - 10,
          });
          backend.drawText(opts.countdown!, textX, pillY + 21, {
            color: 'rgba(255,255,255,0.88)',
            font: '10px ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace',
            align: textAlign,
            baseline: 'middle',
            maxWidth: width - 10,
          });
        } else {
          backend.drawText(label, textX, pillY + pillH / 2, {
            color: '#FFFFFF',
            font: AXIS_FONT_BOLD,
            align: textAlign,
            baseline: 'middle',
            maxWidth: width - 10,
          });
        }
        occupied.push({ top: pillY, bottom: pillY + pillH });
        occupiedY.push(pillY + pillH * 0.5);
      }
    }

    // Visible High / Low pills
    const drawExtremePill = (price: number | null | undefined, isHigh: boolean) => {
      if (price === undefined || price === null || !Number.isFinite(price)) return;
      const y = priceScale.priceToY(price, height);
      if (y < -10 || y > height + 10) return;

      const pillH = 16;
      const pillY = findFreePillY(y, pillH, minPillTop, maxPillBottom, occupied);
      if (pillY === null) return;

      const formatted = priceScale.formatPrice(price, minMove, compactLargeValues);
      const shortPrefix = isHigh
        ? locale === 'en-US'
          ? 'H'
          : '高'
        : locale === 'en-US'
          ? 'L'
          : '低';
      const prefix = isHigh
        ? locale === 'en-US'
          ? 'High'
          : '最高'
        : locale === 'en-US'
          ? 'Low'
          : '最低';
      const fullText = `${prefix} ${formatted}`;
      const text =
        width >= 72 && backend.measureText(fullText, PILL_FONT_SM) <= width - 8
          ? fullText
          : `${shortPrefix} ${formatted}`;

      backend.fillRect(1, pillY, width - 2, pillH, '#2962FF');
      backend.drawText(text, isRight ? 4 : width - 4, pillY + pillH * 0.5, {
        color: '#FFFFFF',
        font: PILL_FONT_SM,
        align: textAlign,
        baseline: 'middle',
        maxWidth: width - 6,
      });

      occupied.push({ top: pillY, bottom: pillY + pillH });
      occupiedY.push(pillY + pillH * 0.5);
    };

    drawExtremePill(opts.highPrice, true);
    drawExtremePill(opts.lowPrice, false);

    // Indicator last-value pills
    if (opts.indicatorLabels && opts.indicatorLabels.length > 0) {
      const pillH = 16;
      for (let i = 0; i < opts.indicatorLabels.length; i++) {
        const ind = opts.indicatorLabels[i];
        if (!Number.isFinite(ind.value)) continue;
        const y = priceScale.priceToY(ind.value, height);
        if (y < -10 || y > height + 10) continue;

        const pillY = findFreePillY(y, pillH, minPillTop, maxPillBottom, occupied);
        if (pillY === null) continue;

        const formatted = priceScale.formatPrice(ind.value, minMove, compactLargeValues);
        backend.fillRect(1, pillY, width - 2, pillH, ind.color || theme.accent);
        backend.drawText(formatted, textX, pillY + pillH * 0.5, {
          color: '#FFFFFF',
          font: PILL_FONT_SM,
          align: textAlign,
          baseline: 'middle',
          maxWidth: width - 10,
        });

        occupied.push({ top: pillY, bottom: pillY + pillH });
        occupiedY.push(pillY + pillH * 0.5);
      }
    }

    // Crosshair Price Pill (drawn last so it stays on top)
    if (crosshairPill) {
      const pillH = 18;
      backend.fillRect(1, crosshairPill.pillY, width - 2, pillH, theme.crosshairLabelBg);
      backend.drawText(crosshairPill.label, textX, crosshairPill.pillY + pillH / 2, {
        color: theme.crosshairLabelText,
        font: AXIS_FONT_BOLD,
        align: textAlign,
        baseline: 'middle',
        maxWidth: width - 10,
      });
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
      const label = TimeScale.formatCrosshairTime(
        opts.crosshairTime,
        opts.interval,
        opts.locale ?? 'zh-CN',
      );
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
