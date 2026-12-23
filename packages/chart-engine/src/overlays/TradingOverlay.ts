import {
  parseQualifiedSymbol,
  type AlertRule,
  type ChartTheme,
  type PaperOrder,
  type PaperPosition,
  type SkinChartTradingColors,
} from '@tradiya/shared';

function symbolsMatch(a: string, b: string): boolean {
  if (!a || !b) return true;
  if (a === b) return true;
  const pa = parseQualifiedSymbol(a).pair;
  const pb = parseQualifiedSymbol(b).pair;
  return Boolean(pa && pb && pa === pb);
}
import type { IRendererBackend } from '../renderer/IRendererBackend';
import type { PriceScale } from '../model/PriceScale';

export interface TradingHitRegion {
  kind: 'close_position' | 'cancel_order' | 'drag_order' | 'drag_tp' | 'drag_sl';
  id: string;
  symbol?: string;
  x: number;
  y: number;
  w: number;
  h: number;
  price: number;
}

export interface TradingOverlayVisibility {
  showPositions?: boolean;
  showOrders?: boolean;
  showAlerts?: boolean;
}

interface PillRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

const DEFAULT_MONO_FONT = 'ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace';

function rectsOverlap(a: PillRect, b: PillRect, padX: number, padY: number): boolean {
  return (
    a.x < b.x + b.w + padX &&
    a.x + a.w + padX > b.x &&
    a.y < b.y + b.h + padY &&
    a.y + a.h + padY > b.y
  );
}

export class TradingOverlay {
  private hitRegions: TradingHitRegion[] = [];

  getHitRegions(): readonly TradingHitRegion[] {
    return this.hitRegions;
  }

  private placeRightPill(
    rightEdge: number,
    lineY: number,
    totalW: number,
    pillH: number,
    canvasHeight: number,
    placed: PillRect[],
  ): { x: number; y: number } {
    const padX = 4;
    const padY = 2;
    let candX = rightEdge - totalW;
    const baseCandY = lineY - pillH * 0.5;
    let candY = baseCandY;

    // First try shifting horizontally left along the true price line so pills stay aligned with their price
    let safety = 0;
    while (safety++ < 16) {
      const candidate: PillRect = { x: candX, y: candY, w: totalW, h: pillH };
      const blocker = placed.find((p) => rectsOverlap(candidate, p, padX, padY));
      if (!blocker) {
        placed.push(candidate);
        return { x: candX, y: candY };
      }
      candX = blocker.x - totalW - 6;
      if (candX < 64) {
        break;
      }
    }

    // Fallback: reset to right edge and nudge vertically (alternating down/up)
    const minY = 4;
    const maxY = Math.max(minY, canvasHeight - pillH - 4);
    const step = pillH + 3;
    for (let k = 1; k <= 12; k++) {
      for (const dir of [1, -1]) {
        candX = rightEdge - totalW;
        candY = Math.min(maxY, Math.max(minY, baseCandY + dir * k * step));
        const candidate: PillRect = { x: candX, y: candY, w: totalW, h: pillH };
        if (!placed.some((p) => rectsOverlap(candidate, p, padX, padY))) {
          placed.push(candidate);
          return { x: candX, y: candY };
        }
      }
    }

    const fallback: PillRect = {
      x: rightEdge - totalW,
      y: Math.min(maxY, Math.max(minY, baseCandY)),
      w: totalW,
      h: pillH,
    };
    placed.push(fallback);
    return { x: fallback.x, y: fallback.y };
  }

  private placeLeftPill(
    x: number,
    lineY: number,
    totalW: number,
    pillH: number,
    canvasHeight: number,
    placed: PillRect[],
  ): { x: number; y: number } {
    const padX = 4;
    const padY = 2;
    const minY = 4;
    const maxY = Math.max(minY, canvasHeight - pillH - 4);
    const baseCandY = lineY - pillH * 0.5;
    let candY = Math.min(maxY, Math.max(minY, baseCandY));

    const first: PillRect = { x, y: candY, w: totalW, h: pillH };
    if (!placed.some((p) => rectsOverlap(first, p, padX, padY))) {
      placed.push(first);
      return { x, y: candY };
    }

    const step = pillH + 3;
    for (let k = 1; k <= 12; k++) {
      for (const dir of [1, -1]) {
        candY = Math.min(maxY, Math.max(minY, baseCandY + dir * k * step));
        const candidate: PillRect = { x, y: candY, w: totalW, h: pillH };
        if (!placed.some((p) => rectsOverlap(candidate, p, padX, padY))) {
          placed.push(candidate);
          return { x, y: candY };
        }
      }
    }

    placed.push(first);
    return { x: first.x, y: first.y };
  }

  hitTest(x: number, y: number): TradingHitRegion | null {
    // Prioritize close/cancel buttons before full-width drag lines
    for (let i = 0; i < this.hitRegions.length; i++) {
      const r = this.hitRegions[i];
      if (r.kind === 'close_position' || r.kind === 'cancel_order') {
        if (x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h) {
          return r;
        }
      }
    }
    for (let i = 0; i < this.hitRegions.length; i++) {
      const r = this.hitRegions[i];
      if (x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h) {
        return r;
      }
    }
    return null;
  }

  render(
    backend: IRendererBackend,
    priceScale: PriceScale,
    minMove: number,
    theme: ChartTheme,
    positions: readonly PaperPosition[],
    orders: readonly PaperOrder[],
    alerts: readonly AlertRule[],
    activeSymbol: string,
    visibility: TradingOverlayVisibility = {},
    monoFontFamily?: string,
    skinColors?: SkinChartTradingColors,
  ): void {
    this.hitRegions = [];
    const { width, height } = backend;
    if (width <= 0 || height <= 0) return;

    const pillFont = `600 12.5px ${monoFontFamily || DEFAULT_MONO_FONT}`;
    const placedRightPills: PillRect[] = [];
    const placedLeftPills: PillRect[] = [];
    const rightEdge = width - 12;

    // 1. Alerts (left-side pills)
    if (visibility.showAlerts !== false) {
      for (let i = 0; i < alerts.length; i++) {
        const alert = alerts[i];
        if (!alert.active) continue;
        if (activeSymbol && !symbolsMatch(alert.symbol, activeSymbol)) continue;

        const y = priceScale.priceToY(alert.targetValue, height);
        if (y < -14 || y > height + 14) continue;

        const color = skinColors?.alertLine || '#F59E0B';
        backend.save();
        backend.setLineDash([5, 4]);
        backend.drawLine(0, y, width, y, color, 1.25);
        backend.restore();

        const label = `🔔 ${priceScale.formatPrice(alert.targetValue, minMove)}`;
        const w = backend.measureText(label, pillFont) + 18;
        const h = 24;
        const pos = this.placeLeftPill(10, y, w, h, height, placedLeftPills);
        const textCenterY = pos.y + h * 0.5;
        backend.fillRect(pos.x, pos.y, w, h, color);
        backend.drawText(label, pos.x + w * 0.5, textCenterY, {
          color: '#111827',
          font: pillFont,
          align: 'center',
          baseline: 'middle',
        });
      }
    }

    // 2. Positions (entry pills drawn first so they keep the rightmost slot)
    if (visibility.showPositions !== false) {
      for (let i = 0; i < positions.length; i++) {
        const pos = positions[i];
        if (activeSymbol && !symbolsMatch(pos.symbol, activeSymbol)) continue;

        const y = priceScale.priceToY(pos.entryPrice, height);
        if (y >= -16 && y <= height + 16) {
          const isLong = pos.side === 'long';
          const sideColor = isLong
            ? (skinColors?.positionLongBg || theme.upColor)
            : (skinColors?.positionShortBg || theme.downColor);
          const pnlPositive = pos.unrealizedPnl >= 0;
          const pnlColor = pnlPositive ? theme.upColor : theme.downColor;

          backend.drawLine(0, y, width, y, sideColor, 1.5);

          const sign = pnlPositive ? '+' : '';
          const sideTag = `${pos.side.toUpperCase()} ${pos.quantity}`;
          const pnlTag = `${sign}${pos.unrealizedPnl.toFixed(2)} (${sign}${pos.unrealizedPnlPercent.toFixed(2)}%)`;

          const pillH = 26;
          const closeW = 24;
          const pnlW = backend.measureText(pnlTag, pillFont) + 18;
          const sideW = backend.measureText(sideTag, pillFont) + 16;
          const totalW = sideW + pnlW + closeW;

          const placed = this.placeRightPill(
            rightEdge,
            y,
            totalW,
            pillH,
            height,
            placedRightPills,
          );
          const sideX = placed.x;
          const pnlX = sideX + sideW;
          const closeX = pnlX + pnlW;
          const pillY = placed.y;
          const textCenterY = pillY + pillH * 0.5;

          backend.fillRect(sideX, pillY, sideW, pillH, sideColor);
          backend.drawText(sideTag, sideX + sideW * 0.5, textCenterY, {
            color: '#FFFFFF',
            font: pillFont,
            align: 'center',
            baseline: 'middle',
          });

          backend.fillRect(pnlX, pillY, pnlW, pillH, pnlColor);
          backend.drawText(pnlTag, pnlX + pnlW * 0.5, textCenterY, {
            color: '#FFFFFF',
            font: pillFont,
            align: 'center',
            baseline: 'middle',
          });

          backend.fillRect(closeX, pillY, closeW, pillH, theme.surface);
          backend.drawRect(closeX, pillY, closeW, pillH, sideColor, 1);
          backend.drawText('×', closeX + closeW * 0.5, textCenterY, {
            color: theme.textPrimary,
            font: pillFont,
            align: 'center',
            baseline: 'middle',
          });

          this.hitRegions.push({
            kind: 'close_position',
            id: pos.symbol,
            symbol: pos.symbol,
            x: closeX,
            y: pillY,
            w: closeW,
            h: pillH,
            price: pos.entryPrice,
          });
        }
      }

      // Position TP / SL lines
      for (let i = 0; i < positions.length; i++) {
        const pos = positions[i];
        if (activeSymbol && !symbolsMatch(pos.symbol, activeSymbol)) continue;

        if (pos.takeProfit !== undefined) {
          this.renderOrderLine(
            backend,
            priceScale,
            minMove,
            theme,
            `pos_tp_${pos.symbol}`,
            'drag_tp',
            'TP',
            pos.takeProfit,
            skinColors?.takeProfit || theme.upColor,
            false,
            pillFont,
            placedRightPills,
          );
        }
        if (pos.stopLoss !== undefined) {
          this.renderOrderLine(
            backend,
            priceScale,
            minMove,
            theme,
            `pos_sl_${pos.symbol}`,
            'drag_sl',
            'SL',
            pos.stopLoss,
            skinColors?.stopLoss || theme.downColor,
            false,
            pillFont,
            placedRightPills,
          );
        }
      }
    }

    // 3. Open Orders
    if (visibility.showOrders !== false) {
      for (let i = 0; i < orders.length; i++) {
        const order = orders[i];
        if (order.status !== 'open') continue;
        if (activeSymbol && !symbolsMatch(order.symbol, activeSymbol)) continue;

        const orderPrice = order.price ?? order.stopPrice;
        if (orderPrice !== undefined) {
          const isBuy = order.side === 'buy';
          const color =
            order.type === 'limit'
              ? (skinColors?.orderLimit || (isBuy ? theme.upColor : theme.downColor))
              : order.type === 'stop'
                ? (skinColors?.orderStop || (isBuy ? theme.upColor : theme.downColor))
                : (isBuy ? theme.upColor : theme.downColor);
          const label = `${order.side.toUpperCase()} ${order.type.toUpperCase()} ${order.quantity} @ ${priceScale.formatPrice(orderPrice, minMove)}`;
          this.renderOrderLine(
            backend,
            priceScale,
            minMove,
            theme,
            order.id,
            'drag_order',
            label,
            orderPrice,
            color,
            true,
            pillFont,
            placedRightPills,
          );
        }

        if (order.takeProfit !== undefined) {
          this.renderOrderLine(
            backend,
            priceScale,
            minMove,
            theme,
            order.id,
            'drag_tp',
            `TP @ ${priceScale.formatPrice(order.takeProfit, minMove)}`,
            order.takeProfit,
            skinColors?.takeProfit || theme.upColor,
            false,
            pillFont,
            placedRightPills,
          );
        }
        if (order.stopLoss !== undefined) {
          this.renderOrderLine(
            backend,
            priceScale,
            minMove,
            theme,
            order.id,
            'drag_sl',
            `SL @ ${priceScale.formatPrice(order.stopLoss, minMove)}`,
            order.stopLoss,
            skinColors?.stopLoss || theme.downColor,
            false,
            pillFont,
            placedRightPills,
          );
        }
      }
    }
  }

  private renderOrderLine(
    backend: IRendererBackend,
    priceScale: PriceScale,
    minMove: number,
    theme: ChartTheme,
    id: string,
    kind: 'drag_order' | 'drag_tp' | 'drag_sl',
    labelText: string,
    price: number,
    color: string,
    cancellable: boolean = false,
    pillFont: string = `600 12.5px ${DEFAULT_MONO_FONT}`,
    placedRightPills: PillRect[] = [],
  ): void {
    const { width, height } = backend;
    const y = priceScale.priceToY(price, height);
    if (y < -16 || y > height + 16) return;

    backend.save();
    backend.setLineDash([5, 4]);
    backend.drawLine(0, y, width, y, color, 1.2);
    backend.restore();

    const formatted =
      labelText === 'TP' || labelText === 'SL'
        ? `${labelText} ${priceScale.formatPrice(price, minMove)}`
        : labelText;
    const pillH = 24;
    const textW = backend.measureText(formatted, pillFont) + 18;
    const cancelW = cancellable ? 24 : 0;
    const totalW = textW + cancelW;

    const placed = this.placeRightPill(
      width - 12,
      y,
      totalW,
      pillH,
      height,
      placedRightPills,
    );
    const pillX = placed.x;
    const pillY = placed.y;
    const textCenterY = pillY + pillH * 0.5;

    backend.fillRect(pillX, pillY, textW, pillH, color);
    backend.drawText(formatted, pillX + textW * 0.5, textCenterY, {
      color: '#FFFFFF',
      font: pillFont,
      align: 'center',
      baseline: 'middle',
    });

    if (cancellable) {
      const cancelX = pillX + textW;
      backend.fillRect(cancelX, pillY, cancelW, pillH, theme.surface);
      backend.drawRect(cancelX, pillY, cancelW, pillH, color, 1);
      backend.drawText('×', cancelX + cancelW * 0.5, textCenterY, {
        color: theme.textPrimary,
        font: pillFont,
        align: 'center',
        baseline: 'middle',
      });
      this.hitRegions.push({
        kind: 'cancel_order',
        id,
        x: cancelX,
        y: pillY,
        w: cancelW,
        h: pillH,
        price,
      });
    }

    // Drag handle covers the pill & narrow band around the line
    this.hitRegions.push({
      kind,
      id,
      x: 0,
      y: y - 5,
      w: cancellable ? pillX + textW : width,
      h: 10,
      price,
    });
  }
}
