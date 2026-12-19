import type {
  ChartTheme,
  Interval,
  OrderbookDepthSnapshot,
  OrderbookHeatmapPalette,
  OrderbookWall,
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
  palette?: OrderbookHeatmapPalette;
  locale?: string;
}

const DEFAULT_MONO_FONT = 'ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace';
const MIN_BADGE_VERTICAL_GAP = 22;
const MAX_BADGES_PER_SIDE = 4;

/**
 * Foreground renderer for:
 * 1. CoinGlass-style right-edge live orderbook depth profile (`当前盘口`).
 * 2. Crisp horizontal active resting-wall lines (in `bars` mode).
 * 3. Collision-free top wall callout badges aligned left of the depth profile.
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

    const walls = Array.isArray(snapshot.walls) ? snapshot.walls : [];
    const rawBids = Array.isArray(snapshot.bids) ? snapshot.bids : [];
    const rawAsks = Array.isArray(snapshot.asks) ? snapshot.asks : [];
    if (walls.length === 0 && rawBids.length === 0 && rawAsks.length === 0) return;

    const renderMode = barContext?.renderMode ?? 'heatmap';
    const isBarsMode = renderMode === 'bars';
    const showBids = barContext?.showBids !== false;
    const showAsks = barContext?.showAsks !== false;
    const isZh = (barContext?.locale ?? 'zh-CN').toLowerCase().startsWith('zh');
    const minUsd = Math.max(0, minUsdThreshold);

    const mono = monoFontFamily || DEFAULT_MONO_FONT;
    const badgeFont = `600 10.5px ${mono}`;
    const tagFont = `600 9.5px ${mono}`;

    const profileMaxW = Math.min(72, Math.max(38, Math.round(width * 0.08)));
    const profileRightEdge = width;
    const profileLeftEdge = width - profileMaxW - 2;
    const askAccent = isBarsMode ? '#ef4444' : '#f97316';
    const bidAccent = '#10b981';

    const updatedAtSec = snapshot.timestamp
      ? snapshot.timestamp > 1e12
        ? Math.floor(snapshot.timestamp / 1000)
        : Math.floor(snapshot.timestamp)
      : Math.floor(Date.now() / 1000);

    backend.save();
    try {
      backend.clipRect(0, 0, width, height);

      // 1. Right-edge live orderbook depth profile (`当前盘口`).
      const bidLevels: [number, number][] = [];
      const askLevels: [number, number][] = [];
      if (showBids) {
        if (rawBids.length > 0) {
          for (let i = 0; i < rawBids.length; i++) {
            const lv = rawBids[i];
            if (lv && lv[0] > 0 && lv[1] > 0) bidLevels.push(lv);
          }
        } else {
          for (let i = 0; i < walls.length; i++) {
            const w = walls[i];
            if (w && w.side === 'bid' && w.price > 0 && w.usd > 0) bidLevels.push([w.price, w.usd]);
          }
        }
      }
      if (showAsks) {
        if (rawAsks.length > 0) {
          for (let i = 0; i < rawAsks.length; i++) {
            const lv = rawAsks[i];
            if (lv && lv[0] > 0 && lv[1] > 0) askLevels.push(lv);
          }
        } else {
          for (let i = 0; i < walls.length; i++) {
            const w = walls[i];
            if (w && w.side === 'ask' && w.price > 0 && w.usd > 0) askLevels.push([w.price, w.usd]);
          }
        }
      }

      let maxVisDepthUsd = 0;
      for (let i = 0; i < bidLevels.length; i++) {
        const y = priceScale.priceToY(bidLevels[i][0], height);
        if (y >= -10 && y <= height + 10 && bidLevels[i][1] > maxVisDepthUsd) {
          maxVisDepthUsd = bidLevels[i][1];
        }
      }
      for (let i = 0; i < askLevels.length; i++) {
        const y = priceScale.priceToY(askLevels[i][0], height);
        if (y >= -10 && y <= height + 10 && askLevels[i][1] > maxVisDepthUsd) {
          maxVisDepthUsd = askLevels[i][1];
        }
      }

      const hasProfile = maxVisDepthUsd > 0 && (bidLevels.length > 0 || askLevels.length > 0);
      if (hasProfile) {
        // Subtle guide divider separating historical plot from live profile strip
        backend.drawLine(profileLeftEdge, 0, profileLeftEdge, height, 'rgba(148, 163, 184, 0.16)', 1);

        let barH = 2.5;
        if (snapshot.priceStep && snapshot.priceStep > 0 && snapshot.midPrice > 0) {
          const y0 = priceScale.priceToY(snapshot.midPrice, height);
          const y1 = priceScale.priceToY(snapshot.midPrice + snapshot.priceStep, height);
          const binH = Math.abs(y1 - y0);
          barH = Math.max(1.5, Math.min(8, binH * 0.78));
        }

        const bidFill = 'rgba(16, 185, 129, 0.78)';
        const askFill = isBarsMode ? 'rgba(239, 68, 68, 0.76)' : 'rgba(249, 115, 22, 0.80)';

        for (let i = 0; i < bidLevels.length; i++) {
          const y = priceScale.priceToY(bidLevels[i][0], height);
          if (y < -barH || y > height + barH) continue;
          const bw = Math.max(2, Math.pow(bidLevels[i][1] / maxVisDepthUsd, 0.72) * profileMaxW);
          backend.fillRect(profileRightEdge - bw, y - barH * 0.5, bw, barH, bidFill);
        }
        for (let i = 0; i < askLevels.length; i++) {
          const y = priceScale.priceToY(askLevels[i][0], height);
          if (y < -barH || y > height + barH) continue;
          const bw = Math.max(2, Math.pow(askLevels[i][1] / maxVisDepthUsd, 0.72) * profileMaxW);
          backend.fillRect(profileRightEdge - bw, y - barH * 0.5, bw, barH, askFill);
        }

        // Tiny top-right label
        backend.drawText(isZh ? '当前盘口' : 'Depth', width - 4, 6, {
          color: theme.textSecondary,
          font: tagFont,
          align: 'right',
          baseline: 'top',
        });
      }

      // 2. Filter visible active walls.
      const visibleWalls: { wall: OrderbookWall; y: number }[] = [];
      let maxWallUsd = 0;
      for (let i = 0; i < walls.length; i++) {
        const w = walls[i];
        if (!w || w.usd < minUsd) continue;
        if (w.side === 'bid' && !showBids) continue;
        if (w.side === 'ask' && !showAsks) continue;
        const y = priceScale.priceToY(w.price, height);
        if (y < 14 || y > height - 14) continue;
        visibleWalls.push({ wall: w, y });
        if (w.usd > maxWallUsd) maxWallUsd = w.usd;
      }

      if (visibleWalls.length === 0) return;

      const lineRightX = hasProfile ? profileLeftEdge - 2 : width;

      // 3. In bars mode, draw crisp horizontal active wall lines extending to the depth profile edge.
      if (isBarsMode && barContext) {
        const minSpanPx = Math.min(48, width * 0.08);
        for (let i = 0; i < visibleWalls.length; i++) {
          const { wall, y } = visibleWalls[i];
          const isBid = wall.side === 'bid';
          const startTimeSec = Math.max(0, updatedAtSec - Math.max(300, wall.persistenceSec || 0));
          const rawStartX = timeToPlotX(
            startTimeSec,
            barContext.store,
            barContext.timeScale,
            barContext.chartInterval,
            width,
          );
          const startX = Number.isFinite(rawStartX)
            ? Math.max(0, Math.min(lineRightX - minSpanPx, rawStartX))
            : Math.max(0, lineRightX - minSpanPx);
          const spanW = Math.max(minSpanPx, lineRightX - startX);
          const norm = maxWallUsd > 0 ? Math.min(1, Math.max(0.15, wall.usd / maxWallUsd)) : 0.6;
          const lineH = norm >= 0.8 ? 2.4 : norm >= 0.45 ? 1.6 : 1.0;
          const alpha = (0.38 + norm * 0.52).toFixed(2);
          const color = isBid
            ? `rgba(16, 185, 129, ${alpha})`
            : `rgba(239, 68, 68, ${alpha})`;
          backend.fillRect(startX, y - lineH * 0.5, spanW, lineH, color);
        }
      }

      // 4. Non-overlapping top wall callout badges (max 4 asks + 4 bids, >= 22px vertical separation).
      const topAsks = visibleWalls
        .filter((item) => item.wall.side === 'ask')
        .sort((a, b) => b.wall.usd - a.wall.usd);
      const topBids = visibleWalls
        .filter((item) => item.wall.side === 'bid')
        .sort((a, b) => b.wall.usd - a.wall.usd);

      const placedY: number[] = [];
      const trySelect = (list: { wall: OrderbookWall; y: number }[]) => {
        const picked: { wall: OrderbookWall; y: number }[] = [];
        for (let i = 0; i < list.length && picked.length < MAX_BADGES_PER_SIDE; i++) {
          const item = list[i];
          let collides = false;
          for (let j = 0; j < placedY.length; j++) {
            if (Math.abs(item.y - placedY[j]) < MIN_BADGE_VERTICAL_GAP) {
              collides = true;
              break;
            }
          }
          if (!collides) {
            placedY.push(item.y);
            picked.push(item);
          }
        }
        return picked;
      };

      const selectedBadges = [...trySelect(topAsks), ...trySelect(topBids)];
      const badgeAnchorRight = hasProfile ? profileLeftEdge - 6 : width - 8;
      const pillH = 17;

      for (let i = 0; i < selectedBadges.length; i++) {
        const { wall, y } = selectedBadges[i];
        const isBid = wall.side === 'bid';
        const prefix = isZh ? (isBid ? '买墙' : '卖墙') : isBid ? 'Bid' : 'Ask';
        const label = `${prefix} ${formatCompactUsd(wall.usd)}`;
        const pillW = Math.ceil(backend.measureText(label, badgeFont)) + 10;
        const pillX = Math.max(6, badgeAnchorRight - pillW);
        const pillY = Math.round(y - pillH * 0.5);
        const borderColor = isBid ? bidAccent : askAccent;

        backend.fillRect(pillX, pillY, pillW, pillH, 'rgba(15, 23, 42, 0.88)');
        backend.drawRect(pillX, pillY, pillW, pillH, borderColor, 1);
        backend.drawText(label, pillX + pillW * 0.5, pillY + pillH * 0.5, {
          color: borderColor,
          font: badgeFont,
          align: 'center',
          baseline: 'middle',
        });
      }
    } finally {
      backend.restore();
    }
  }
}
