import type {
  ChartTheme,
  LiquidationByLeverage,
  LiquidationMapSnapshot,
} from '@tradiya/shared';
import type { IRendererBackend } from '../renderer/IRendererBackend';
import type { PriceScale } from '../model/PriceScale';
import { formatCompactUsd } from './orderflowPalettes';

const DEFAULT_MONO_FONT = 'ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace';

const LEVERAGE_TIERS: ReadonlyArray<{
  key: keyof LiquidationByLeverage;
  color: string;
}> = [
  { key: 'x5', color: 'rgba(56, 189, 248, 0.85)' },
  { key: 'x10', color: 'rgba(34, 211, 238, 0.85)' },
  { key: 'x25', color: 'rgba(250, 204, 21, 0.85)' },
  { key: 'x50', color: 'rgba(249, 115, 22, 0.88)' },
  { key: 'x100', color: 'rgba(244, 63, 94, 0.9)' },
];

/**
 * Foreground renderer for 1D horizontal stacked liquidation profile anchored to the right edge,
 * with leverage-tier breakdown bars and cumulative long/short liquidation polylines.
 */
export class LiquidationProfileOverlay {
  render(
    backend: IRendererBackend,
    priceScale: PriceScale,
    theme: ChartTheme,
    snapshot: LiquidationMapSnapshot | null,
    monoFontFamily?: string,
  ): void {
    const { width, height } = backend;
    if (
      !snapshot ||
      !Array.isArray(snapshot.buckets) ||
      snapshot.buckets.length === 0 ||
      width <= 0 ||
      height <= 0
    ) {
      return;
    }

    const buckets = snapshot.buckets;
    let maxBucketUsd = 0;
    let maxCumUsd = 0;

    for (let i = 0; i < buckets.length; i++) {
      const b = buckets[i];
      const total = b.longUsd + b.shortUsd;
      if (total > maxBucketUsd) maxBucketUsd = total;
      if (b.cumLongUsd > maxCumUsd) maxCumUsd = b.cumLongUsd;
      if (b.cumShortUsd > maxCumUsd) maxCumUsd = b.cumShortUsd;
    }

    if (maxBucketUsd <= 0 && maxCumUsd <= 0) return;

    const maxBarWidth = Math.min(180, width * 0.22);
    if (maxBarWidth < 12) return;

    const rightEdge = width - 4;
    const step = snapshot.priceStep > 0 ? snapshot.priceStep : 1;

    const cumLongPoints: number[] = [];
    const cumShortPoints: number[] = [];

    backend.save();
    try {
      backend.clipRect(0, 0, width, height);

      for (let i = 0; i < buckets.length; i++) {
        const b = buckets[i];
        const y = priceScale.priceToY(b.price, height);
        const yTop = priceScale.priceToY(b.price + step * 0.5, height);
        const yBot = priceScale.priceToY(b.price - step * 0.5, height);
        const barH = Math.max(2, Math.min(18, Math.abs(yBot - yTop) * 0.82));

        if (maxCumUsd > 0) {
          if (b.cumLongUsd > 0) {
            cumLongPoints.push(
              rightEdge - (b.cumLongUsd / maxCumUsd) * maxBarWidth,
              y,
            );
          }
          if (b.cumShortUsd > 0) {
            cumShortPoints.push(
              rightEdge - (b.cumShortUsd / maxCumUsd) * maxBarWidth,
              y,
            );
          }
        }

        if (y < -barH || y > height + barH || maxBucketUsd <= 0) continue;

        const barY = y - barH * 0.5;
        let cursorX = rightEdge;

        for (let t = 0; t < LEVERAGE_TIERS.length; t++) {
          const tier = LEVERAGE_TIERS[t];
          const tierUsd =
            (b.longByLeverage?.[tier.key] ?? 0) +
            (b.shortByLeverage?.[tier.key] ?? 0);
          if (!(tierUsd > 0)) continue;

          const segW = (tierUsd / maxBucketUsd) * maxBarWidth;
          if (segW < 0.5) continue;

          cursorX -= segW;
          backend.fillRect(cursorX, barY, segW, barH, tier.color);
        }

        // Fallback if totalUsd > 0 but leverage breakdown was empty
        if (cursorX === rightEdge && b.longUsd + b.shortUsd > 0) {
          const total = b.longUsd + b.shortUsd;
          const segW = (total / maxBucketUsd) * maxBarWidth;
          if (segW >= 0.5) {
            const fallbackColor =
              b.longUsd >= b.shortUsd ? 'rgba(242, 54, 69, 0.72)' : 'rgba(8, 153, 129, 0.72)';
            backend.fillRect(rightEdge - segW, barY, segW, barH, fallbackColor);
          }
        }
      }

      if (cumLongPoints.length >= 4) {
        backend.drawPolyLine(cumLongPoints, theme.downColor, 1.5);
      }
      if (cumShortPoints.length >= 4) {
        backend.drawPolyLine(cumShortPoints, theme.upColor, 1.5);
      }

      // Compact window badge at top-right of profile zone
      const font = `600 11px ${monoFontFamily || DEFAULT_MONO_FONT}`;
      const totalLabel = formatCompactUsd(snapshot.totalLongUsd + snapshot.totalShortUsd);
      const label = `Liq ${snapshot.window} · ${totalLabel}`;
      const badgeW = backend.measureText(label, font) + 12;
      const badgeH = 20;
      const badgeX = Math.max(4, rightEdge - badgeW);
      const badgeY = 8;

      backend.fillRect(badgeX, badgeY, badgeW, badgeH, theme.surface);
      backend.drawRect(badgeX, badgeY, badgeW, badgeH, theme.border, 1);
      backend.drawText(label, badgeX + badgeW * 0.5, badgeY + badgeH * 0.5, {
        color: theme.textSecondary,
        font,
        align: 'center',
        baseline: 'middle',
      });
    } finally {
      backend.restore();
    }
  }
}
