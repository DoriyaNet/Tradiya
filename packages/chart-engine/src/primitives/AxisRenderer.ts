import type {
  ChartTheme,
  DateFormatKind,
  HighLowLabelMode,
  IndicatorAxisLabelMode,
  Interval,
  Locale,
  PriceAxisSide,
} from '@tradiya/shared';
import type { IRendererBackend } from '../renderer/IRendererBackend';
import type { PriceScale, PriceTick } from '../model/PriceScale';
import { TimeScale, type TimeTickMark } from '../model/TimeScale';

export interface IndicatorAxisLabel {
  label: string;
  value: number;
  color: string;
}

export interface ExternalAxisTag {
  label: string;
  pillY: number;
  pillH: number;
  color: string;
  textColor?: string;
  linePrice?: number;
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
  fontSize?: number;
  showLastPriceLabel?: boolean;
  noOverlappingLabels?: boolean;
  highLowMode?: HighLowLabelMode;
  indicatorLabelMode?: IndicatorAxisLabelMode;
  showBidAsk?: boolean;
  fontFamily?: string;
  monoFontFamily?: string;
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
  fontSize?: number;
  timezoneOffsetHours?: number;
  dateFormat?: DateFormatKind;
  showDayOfWeek?: boolean;
  monoFontFamily?: string;
}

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

function resolveFitFontSize(
  backend: IRendererBackend,
  width: number,
  requestedSize: number | undefined,
  samples: string[],
  monoStack: string,
): number {
  const maxAllowedW = Math.max(24, width - 8);
  const startSize =
    requestedSize && requestedSize > 0
      ? clampVal(requestedSize, 9, 16)
      : clampVal(Math.round(width * 0.165), 10, 13);

  for (let sz = startSize; sz >= 9; sz -= 0.5) {
    const testFont = `600 ${sz}px ${monoStack}`;
    let fits = true;
    for (let i = 0; i < samples.length; i++) {
      if (backend.measureText(samples[i], testFont) > maxAllowedW) {
        fits = false;
        break;
      }
    }
    if (fits) return sz;
  }
  return 9;
}

export class AxisRenderer {
  renderPriceAxis(
    backend: IRendererBackend,
    opts: PriceAxisRenderOptions,
  ): ExternalAxisTag[] {
    const { width, height } = backend;
    if (width <= 0 || height <= 0 || opts.side === 'none') return [];

    const { theme, side, ticks, priceScale, minMove } = opts;
    const compactLargeValues = Boolean(opts.compactLargeValues);
    const locale: Locale = opts.locale ?? 'zh-CN';
    const noOverlap = opts.noOverlappingLabels !== false;
    const highLowMode: HighLowLabelMode = opts.highLowMode ?? 'name_value';
    const indicatorLabelMode: IndicatorAxisLabelMode =
      opts.indicatorLabelMode ?? 'name_value';
    const externalTags: ExternalAxisTag[] = [];

    // Collect sample strings to auto-fit font size to scale width
    const fitSamples: string[] = [];
    for (let i = 0; i < ticks.length; i++) {
      const lbl = compactLargeValues
        ? priceScale.formatPrice(ticks[i].price, minMove, true)
        : ticks[i].label;
      fitSamples.push(lbl);
    }
    if (opts.lastPrice !== undefined && Number.isFinite(opts.lastPrice)) {
      fitSamples.push(priceScale.formatPrice(opts.lastPrice, minMove, compactLargeValues));
    }
    if (opts.crosshairPrice !== undefined && opts.crosshairPrice !== null) {
      fitSamples.push(
        priceScale.formatPrice(opts.crosshairPrice, minMove, compactLargeValues),
      );
    }
    if (highLowMode !== 'none') {
      if (opts.highPrice !== undefined && opts.highPrice !== null) {
        fitSamples.push(priceScale.formatPrice(opts.highPrice, minMove, compactLargeValues));
      }
      if (opts.lowPrice !== undefined && opts.lowPrice !== null) {
        fitSamples.push(priceScale.formatPrice(opts.lowPrice, minMove, compactLargeValues));
      }
    }
    if (indicatorLabelMode !== 'none' && opts.indicatorLabels) {
      for (let i = 0; i < opts.indicatorLabels.length; i++) {
        const ind = opts.indicatorLabels[i];
        if (Number.isFinite(ind.value)) {
          fitSamples.push(priceScale.formatPrice(ind.value, minMove, compactLargeValues));
        }
      }
    }

    const uiStack =
      opts.fontFamily ||
      '-apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
    const monoStack =
      opts.monoFontFamily ||
      'ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace';

    const fontSize = resolveFitFontSize(
      backend,
      width,
      opts.fontSize,
      fitSamples,
      monoStack,
    );
    const smSize = Math.max(8.5, fontSize - 0.5);
    const axisFont = `${fontSize}px ${monoStack}`;
    const axisFontBold = `600 ${fontSize}px ${monoStack}`;
    const pillFontSm = `600 ${smSize}px ${monoStack}`;
    const badgeFont = `600 ${Math.max(9.5, fontSize - 0.5)}px ${uiStack}`;
    const countdownFont = `${Math.max(9, fontSize - 1)}px ${monoStack}`;

    backend.clear(theme.surface);

    // Border line separating chart from axis
    const borderX = side === 'right' ? 0 : width - 1;
    backend.drawLine(borderX, 0, borderX, height, theme.border, 1);

    // Centered axis labels & edge tick marks
    const isRight = side === 'right';
    const tickStart = isRight ? 0 : width - 3;
    const tickEnd = isRight ? 3 : width;
    const centerX = width * 0.5;
    const minTickY = opts.quoteAsset ? 20 : 6;

    const tickSegs: number[] = [];
    for (let i = 0; i < ticks.length; i++) {
      const t = ticks[i];
      if (t.y < minTickY || t.y > height - 6) continue;
      tickSegs.push(tickStart, t.y, tickEnd, t.y);
      const label = compactLargeValues
        ? priceScale.formatPrice(t.price, minMove, true)
        : t.label;
      backend.drawText(label, centerX, t.y, {
        color: theme.textSecondary,
        font: axisFont,
        align: 'center',
        baseline: 'middle',
        maxWidth: width - 8,
      });
    }
    backend.drawLineSegments(tickSegs, theme.border, 1);

    // Subtle quoteAsset badge centered at top of main price axis
    if (opts.quoteAsset) {
      backend.drawText(opts.quoteAsset, centerX, 10, {
        color: theme.textSecondary,
        font: badgeFont,
        align: 'center',
        baseline: 'middle',
        maxWidth: width - 10,
      });
    }

    const occupied: OccupiedRange[] = [];
    const minPillTop = opts.quoteAsset ? 20 : 2;
    const maxPillBottom = height - 2;

    const resolvePillY = (y: number, pillH: number): number | null => {
      if (!noOverlap) {
        return clampVal(y - pillH * 0.5, minPillTop, maxPillBottom - pillH);
      }
      return findFreePillY(y, pillH, minPillTop, maxPillBottom, occupied);
    };

    // Reserve Crosshair Price Pill slot first so secondary pills never overlap it
    let crosshairPill: { pillY: number; label: string } | null = null;
    if (opts.crosshairPrice !== undefined && opts.crosshairPrice !== null) {
      const y = priceScale.priceToY(opts.crosshairPrice, height);
      if (y >= 0 && y <= height) {
        const pillH = 22;
        const pillY = Math.max(1, Math.min(height - pillH - 1, y - pillH / 2));
        crosshairPill = {
          pillY,
          label: priceScale.formatPrice(opts.crosshairPrice, minMove, compactLargeValues),
        };
        occupied.push({ top: pillY, bottom: pillY + pillH });
      }
    }

    // Current Price Pill + Countdown
    if (
      opts.showLastPriceLabel !== false &&
      opts.lastPrice !== undefined &&
      Number.isFinite(opts.lastPrice)
    ) {
      const y = priceScale.priceToY(opts.lastPrice, height);
      if (y >= -12 && y <= height + 12) {
        const bg = opts.isLastUp === false ? theme.downColor : theme.upColor;
        const label = priceScale.formatPrice(opts.lastPrice, minMove, compactLargeValues);
        const hasCountdown = Boolean(opts.countdown);
        const pillH = hasCountdown ? 36 : 22;
        const pillY = Math.max(2, Math.min(height - pillH - 2, y - pillH / 2));

        backend.fillRect(1, pillY, width - 2, pillH, bg);
        if (hasCountdown) {
          backend.drawText(label, centerX, pillY + 11, {
            color: '#FFFFFF',
            font: axisFontBold,
            align: 'center',
            baseline: 'middle',
            maxWidth: width - 8,
          });
          backend.drawText(opts.countdown!, centerX, pillY + 25, {
            color: 'rgba(255,255,255,0.88)',
            font: countdownFont,
            align: 'center',
            baseline: 'middle',
            maxWidth: width - 8,
          });
        } else {
          backend.drawText(label, centerX, pillY + pillH / 2, {
            color: '#FFFFFF',
            font: axisFontBold,
            align: 'center',
            baseline: 'middle',
            maxWidth: width - 8,
          });
        }
        occupied.push({ top: pillY, bottom: pillY + pillH });
      }
    }

    // Bid & Ask pills + external tags
    if (opts.showBidAsk && opts.lastPrice !== undefined && Number.isFinite(opts.lastPrice)) {
      const bidAskItems = [
        {
          label: 'Ask',
          price: opts.lastPrice * 1.0002,
          color: theme.upColor,
        },
        {
          label: 'Bid',
          price: opts.lastPrice * 0.9998,
          color: theme.downColor,
        },
      ];
      const pillH = 20;
      for (let i = 0; i < bidAskItems.length; i++) {
        const item = bidAskItems[i];
        const y = priceScale.priceToY(item.price, height);
        if (y < -10 || y > height + 10) continue;
        const pillY = resolvePillY(y, pillH);
        if (pillY === null) continue;

        const formatted = priceScale.formatPrice(item.price, minMove, compactLargeValues);
        backend.fillRect(1, pillY, width - 2, pillH, item.color);
        backend.drawText(formatted, centerX, pillY + pillH * 0.5, {
          color: '#FFFFFF',
          font: pillFontSm,
          align: 'center',
          baseline: 'middle',
          maxWidth: width - 8,
        });

        occupied.push({ top: pillY, bottom: pillY + pillH });
        externalTags.push({
          label: item.label,
          pillY,
          pillH,
          color: item.color,
          linePrice: item.price,
        });
      }
    }

    // Visible High / Low pills (numeric centered inside scale; name badge emitted to left of scale)
    const drawExtremePill = (price: number | null | undefined, isHigh: boolean) => {
      if (highLowMode === 'none') return;
      if (price === undefined || price === null || !Number.isFinite(price)) return;
      const y = priceScale.priceToY(price, height);
      if (y < -10 || y > height + 10) return;

      const pillH = 20;
      const pillY = resolvePillY(y, pillH);
      if (pillY === null) return;

      const formatted = priceScale.formatPrice(price, minMove, compactLargeValues);
      backend.fillRect(1, pillY, width - 2, pillH, '#2962FF');
      backend.drawText(formatted, centerX, pillY + pillH * 0.5, {
        color: '#FFFFFF',
        font: pillFontSm,
        align: 'center',
        baseline: 'middle',
        maxWidth: width - 8,
      });

      occupied.push({ top: pillY, bottom: pillY + pillH });

      if (highLowMode === 'name_value' || highLowMode === 'name_value_line') {
        const nameText = isHigh
          ? locale === 'en-US'
            ? 'High'
            : '最高价'
          : locale === 'en-US'
            ? 'Low'
            : '最低价';
        externalTags.push({
          label: nameText,
          pillY,
          pillH,
          color: '#2962FF',
          linePrice: highLowMode === 'name_value_line' ? price : undefined,
        });
      }
    };

    drawExtremePill(opts.highPrice, true);
    drawExtremePill(opts.lowPrice, false);

    // Indicator last-value pills (numeric centered inside scale; name badge emitted to left of scale)
    if (indicatorLabelMode !== 'none' && opts.indicatorLabels && opts.indicatorLabels.length > 0) {
      const pillH = 20;
      for (let i = 0; i < opts.indicatorLabels.length; i++) {
        const ind = opts.indicatorLabels[i];
        if (!Number.isFinite(ind.value)) continue;
        const y = priceScale.priceToY(ind.value, height);
        if (y < -10 || y > height + 10) continue;

        const pillY = resolvePillY(y, pillH);
        if (pillY === null) continue;

        const formatted = priceScale.formatPrice(ind.value, minMove, compactLargeValues);
        const color = ind.color || theme.accent;
        backend.fillRect(1, pillY, width - 2, pillH, color);
        backend.drawText(formatted, centerX, pillY + pillH * 0.5, {
          color: '#FFFFFF',
          font: pillFontSm,
          align: 'center',
          baseline: 'middle',
          maxWidth: width - 8,
        });

        occupied.push({ top: pillY, bottom: pillY + pillH });

        if (indicatorLabelMode === 'name_value' && ind.label) {
          externalTags.push({
            label: ind.label,
            pillY,
            pillH,
            color,
          });
        }
      }
    }

    // Crosshair Price Pill (drawn last so it stays on top)
    if (crosshairPill) {
      const pillH = 22;
      backend.fillRect(1, crosshairPill.pillY, width - 2, pillH, theme.crosshairLabelBg);
      backend.drawText(crosshairPill.label, centerX, crosshairPill.pillY + pillH / 2, {
        color: theme.crosshairLabelText,
        font: axisFontBold,
        align: 'center',
        baseline: 'middle',
        maxWidth: width - 8,
      });
    }

    return externalTags;
  }

  renderExternalAxisTags(
    backend: IRendererBackend,
    side: PriceAxisSide,
    tags: readonly ExternalAxisTag[],
    priceScale: PriceScale,
    fontSize?: number,
    fontFamily?: string,
  ): void {
    if (side === 'none' || tags.length === 0) return;
    const { width, height } = backend;
    if (width <= 0 || height <= 0) return;

    const resolvedSize =
      fontSize && fontSize > 0 ? clampVal(fontSize - 1, 9, 13) : 11;
    const uiStack =
      fontFamily || '-apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
    const tagFont = `600 ${resolvedSize}px ${uiStack}`;

    // Optional horizontal guide lines (e.g. High/Low line or Bid/Ask lines)
    for (let i = 0; i < tags.length; i++) {
      const tag = tags[i];
      if (tag.linePrice === undefined || !Number.isFinite(tag.linePrice)) continue;
      const lineY = priceScale.priceToY(tag.linePrice, height);
      if (lineY < 0 || lineY > height) continue;
      backend.save();
      backend.setGlobalAlpha(0.8);
      backend.setLineDash([5, 4]);
      backend.drawLine(0, lineY, width, lineY, tag.color, 1.2);
      backend.restore();
    }

    // Name tags aligned flush against the price axis edge
    for (let i = 0; i < tags.length; i++) {
      const tag = tags[i];
      const tagW = Math.max(26, Math.round(backend.measureText(tag.label, tagFont) + 10));
      const x = side === 'right' ? width - tagW - 1 : 1;
      backend.fillRect(x, tag.pillY, tagW, tag.pillH, tag.color);
      backend.drawText(tag.label, x + tagW * 0.5, tag.pillY + tag.pillH * 0.5, {
        color: tag.textColor ?? '#FFFFFF',
        font: tagFont,
        align: 'center',
        baseline: 'middle',
      });
    }
  }

  renderTimeAxis(backend: IRendererBackend, opts: TimeAxisRenderOptions): void {
    const { width, height } = backend;
    if (width <= 0 || height <= 0) return;

    const { theme, ticks, chartWidth } = opts;
    const fontSize =
      opts.fontSize && opts.fontSize > 0 ? clampVal(Math.round(opts.fontSize), 9, 16) : 12;
    const monoStack =
      opts.monoFontFamily ||
      'ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace';
    const axisFont = `${fontSize}px ${monoStack}`;
    const axisFontBold = `600 ${fontSize}px ${monoStack}`;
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
        font: t.isMajor ? axisFontBold : axisFont,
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
        opts.timezoneOffsetHours ?? 0,
        opts.dateFormat ?? 'locale',
        Boolean(opts.showDayOfWeek),
      );
      const textW = backend.measureText(label, axisFontBold);
      const pillW = Math.max(82, textW + 18);
      const pillH = Math.max(20, height - 6);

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
        font: axisFontBold,
        align: 'center',
        baseline: 'middle',
      });
    }
  }
}
