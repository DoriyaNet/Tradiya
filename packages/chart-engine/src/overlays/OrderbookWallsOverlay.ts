import type {
  ChartTheme,
  Interval,
  OrderbookDepthSnapshot,
  OrderflowExchange,
} from '@tradiya/shared';
import type { IRendererBackend } from '../renderer/IRendererBackend';
import type { ColumnarBarStore } from '../model/ColumnarBarStore';
import type { TimeScale } from '../model/TimeScale';
import type { PriceScale } from '../model/PriceScale';
import { formatCompactUsd, timeToPlotX } from './orderflowPalettes';

export interface OrderbookWallBarContext {
  store: ColumnarBarStore;
  timeScale: TimeScale;
  chartInterval: Interval;
  renderMode?: 'bars' | 'heatmap';
  showBids?: boolean;
  showAsks?: boolean;
}

const DEFAULT_MONO_FONT = 'ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace';

const EXCHANGE_LABELS: Record<OrderflowExchange, string> = {
  binance: 'Binance',
  okx: 'OKX',
  bybit: 'Bybit',
  bitget: 'Bitget',
  gate: 'Gate',
  hyperliquid: 'Hyperliquid',
};

/**
 * Foreground renderer for resting orderbook walls (band + dashed line + pill badge)
 * and a compact ±1% bid/ask imbalance vertical meter along the right edge.
 */
export class OrderbookWallsOverlay {
  render(
    backend: IRendererBackend,
    priceScale: PriceScale,
    theme: ChartTheme,
    snapshot: OrderbookDepthSnapshot | null,
    minUsdThreshold: number,
    monoFontFamily?: string,
    barContext?: OrderbookWallBarContext,
  ): void {
    const { width, height } = backend;
    if (!snapshot || width <= 0 || height <= 0) return;

    const font = `600 11.5px ${monoFontFamily || DEFAULT_MONO_FONT}`;
    const minUsd = Math.max(0, minUsdThreshold);
    const walls = Array.isArray(snapshot.walls) ? snapshot.walls : [];
    const bands = Array.isArray(snapshot.bands) ? snapshot.bands : [];
    if (walls.length === 0 && bands.length === 0) return;

    const isBarsMode = barContext?.renderMode === 'bars';
    const showBids = barContext?.showBids !== false;
    const showAsks = barContext?.showAsks !== false;
    const updatedAtSec = snapshot.timestamp
      ? snapshot.timestamp > 1e12
        ? Math.floor(snapshot.timestamp / 1000)
        : Math.floor(snapshot.timestamp)
      : Math.floor(Date.now() / 1000);
    let maxWallUsd = 0;
    if (isBarsMode) {
      for (let i = 0; i < walls.length; i++) {
        if (walls[i] && walls[i].usd > maxWallUsd) {
          maxWallUsd = walls[i].usd;
        }
      }
    }

    backend.save();
    try {
      backend.clipRect(0, 0, width, height);

      for (let i = 0; i < walls.length; i++) {
        const wall = walls[i];
        if (!wall || wall.usd < minUsd) continue;

        const isBid = wall.side === 'bid';
        if ((isBid && !showBids) || (!isBid && !showAsks)) continue;

        const y = priceScale.priceToY(wall.price, height);
        if (y < -18 || y > height + 18) continue;

        const lineColor = isBid ? theme.upColor : theme.downColor;
        if (isBarsMode && barContext) {
          const startTimeSec = Math.max(0, updatedAtSec - Math.max(60, wall.persistenceSec || 0));
          const rawStartX = timeToPlotX(
            startTimeSec,
            barContext.store,
            barContext.timeScale,
            barContext.chartInterval,
            width,
          );
          const startX = Number.isFinite(rawStartX)
            ? Math.max(0, Math.min(width - 12, rawStartX))
            : 0;
          const spanW = Math.max(12, width - startX);
          const norm = maxWallUsd > 0 ? Math.min(1, Math.max(0.2, wall.usd / maxWallUsd)) : 0.6;
          const barHalfH = Math.max(2, Math.min(5, Math.round(2 + norm * 3)));
          const barAlpha = 0.22 + norm * 0.42;
          const fillColor = isBid
            ? `rgba(16, 185, 129, ${barAlpha.toFixed(2)})`
            : `rgba(239, 68, 68, ${barAlpha.toFixed(2)})`;
          backend.fillRect(startX, y - barHalfH, spanW, barHalfH * 2, fillColor);
          backend.drawLine(startX, y, width, y, lineColor, 1);
          continue;
        }

        const bandColor = isBid ? 'rgba(8, 153, 129, 0.14)' : 'rgba(242, 54, 69, 0.14)';
        const bandHalfH = 5;

        backend.fillRect(0, y - bandHalfH, width, bandHalfH * 2, bandColor);

        backend.save();
        backend.setLineDash([5, 4]);
        backend.drawLine(0, y, width, y, lineColor, 1.2);
        backend.restore();

        const exchLabel = EXCHANGE_LABELS[wall.exchange] ?? wall.exchange;
        const label = `${formatCompactUsd(wall.usd)} (${exchLabel})`;
        const pillW = backend.measureText(label, font) + 14;
        const pillH = 20;
        const pillX = Math.max(4, width - pillW - 14);
        const pillY = y - pillH * 0.5;

        backend.fillRect(pillX, pillY, pillW, pillH, theme.surface);
        backend.drawRect(pillX, pillY, pillW, pillH, lineColor, 1);
        backend.drawText(label, pillX + pillW * 0.5, y, {
          color: theme.textPrimary,
          font,
          align: 'center',
          baseline: 'middle',
        });
      }

      // Compact ±1% bid/ask imbalance vertical meter along the right edge
      const band = bands.find((b) => b.pct === 1) ?? bands[0];
      if (band) {
        const total = band.bidUsd + band.askUsd;
        if (total > 0 && height >= 80) {
          const meterW = 6;
          const meterH = Math.min(110, Math.max(44, Math.round(height * 0.2)));
          const meterX = width - meterW - 4;
          const meterY = Math.round((height - meterH) * 0.5);

          const bidRatio = Math.max(0, Math.min(1, band.bidUsd / total));
          const askRatio = 1 - bidRatio;
          const askH = Math.round(meterH * askRatio);
          const bidH = meterH - askH;

          backend.fillRect(meterX, meterY, meterW, meterH, theme.surface);
          if (askH > 0) {
            backend.fillRect(meterX, meterY, meterW, askH, theme.downColor);
          }
          if (bidH > 0) {
            backend.fillRect(meterX, meterY + askH, meterW, bidH, theme.upColor);
          }
          backend.drawRect(meterX, meterY, meterW, meterH, theme.border, 1);

          const tag = `±${band.pct}%`;
          const tagFont = `600 10px ${monoFontFamily || DEFAULT_MONO_FONT}`;
          backend.drawText(tag, width - 4, meterY - 5, {
            color: theme.textSecondary,
            font: tagFont,
            align: 'right',
            baseline: 'bottom',
          });
        }
      }
    } finally {
      backend.restore();
    }
  }
}
