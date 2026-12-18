import type {
  AlertRule,
  ChartTheme,
  PaperOrder,
  PaperPosition,
} from '@tradiya/shared';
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

const DEFAULT_MONO_FONT = 'ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace';

export class TradingOverlay {
  private hitRegions: TradingHitRegion[] = [];

  getHitRegions(): readonly TradingHitRegion[] {
    return this.hitRegions;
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
  ): void {
    this.hitRegions = [];
    const { width, height } = backend;
    if (width <= 0 || height <= 0) return;

    const pillFont = `600 12.5px ${monoFontFamily || DEFAULT_MONO_FONT}`;

    // 1. Alerts
    if (visibility.showAlerts !== false) {
      for (let i = 0; i < alerts.length; i++) {
      const alert = alerts[i];
      if (!alert.active) continue;
      if (activeSymbol && alert.symbol !== activeSymbol) continue;

      const y = priceScale.priceToY(alert.targetValue, height);
      if (y < -14 || y > height + 14) continue;

      const color = '#F59E0B';
      backend.save();
      backend.setLineDash([5, 4]);
      backend.drawLine(0, y, width, y, color, 1.25);
      backend.restore();

      const label = `🔔 ${priceScale.formatPrice(alert.targetValue, minMove)}`;
      const w = backend.measureText(label, pillFont) + 18;
      const h = 24;
      const x = 10;
      backend.fillRect(x, y - h * 0.5, w, h, color);
      backend.drawText(label, x + w * 0.5, y, {
        color: '#111827',
        font: pillFont,
        align: 'center',
        baseline: 'middle',
      });
    }
    }

    // 2. Positions
    if (visibility.showPositions !== false) {
    for (let i = 0; i < positions.length; i++) {
      const pos = positions[i];
      if (activeSymbol && pos.symbol !== activeSymbol) continue;

      const y = priceScale.priceToY(pos.entryPrice, height);
      if (y >= -16 || y <= height + 16) {
        const isLong = pos.side === 'long';
        const sideColor = isLong ? theme.upColor : theme.downColor;
        const pnlPositive = pos.unrealizedPnl >= 0;
        const pnlColor = pnlPositive ? theme.upColor : theme.downColor;

        backend.drawLine(0, y, width, y, sideColor, 1.5);

        const sign = pnlPositive ? '+' : '';
        const sideTag = `${pos.side.toUpperCase()} ${pos.quantity}`;
        const pnlTag = `${sign}${pos.unrealizedPnl.toFixed(2)} (${sign}${pos.unrealizedPnlPercent.toFixed(2)}%)`;

        const pillH = 26;
        const pillY = y - pillH * 0.5;
        const closeW = 24;
        const pnlW = backend.measureText(pnlTag, pillFont) + 18;
        const sideW = backend.measureText(sideTag, pillFont) + 16;

        const rightEdge = width - 12;
        const closeX = rightEdge - closeW;
        const pnlX = closeX - pnlW;
        const sideX = pnlX - sideW;

        backend.fillRect(sideX, pillY, sideW, pillH, sideColor);
        backend.drawText(sideTag, sideX + sideW * 0.5, y, {
          color: '#FFFFFF',
          font: pillFont,
          align: 'center',
          baseline: 'middle',
        });

        backend.fillRect(pnlX, pillY, pnlW, pillH, pnlColor);
        backend.drawText(pnlTag, pnlX + pnlW * 0.5, y, {
          color: '#FFFFFF',
          font: pillFont,
          align: 'center',
          baseline: 'middle',
        });

        backend.fillRect(closeX, pillY, closeW, pillH, theme.surface);
        backend.drawRect(closeX, pillY, closeW, pillH, sideColor, 1);
        backend.drawText('×', closeX + closeW * 0.5, y, {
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

      // Position TP / SL lines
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
          theme.upColor,
          false,
          pillFont,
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
          theme.downColor,
          false,
          pillFont,
        );
      }
    }
    }

    // 3. Open Orders
    if (visibility.showOrders !== false) {
    for (let i = 0; i < orders.length; i++) {
      const order = orders[i];
      if (order.status !== 'open') continue;
      if (activeSymbol && order.symbol !== activeSymbol) continue;

      const orderPrice = order.price ?? order.stopPrice;
      if (orderPrice !== undefined) {
        const isBuy = order.side === 'buy';
        const color = isBuy ? theme.upColor : theme.downColor;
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
          theme.upColor,
          false,
          pillFont,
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
          theme.downColor,
          false,
          pillFont,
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
    const pillY = y - pillH * 0.5;
    const textW = backend.measureText(formatted, pillFont) + 18;
    const cancelW = cancellable ? 24 : 0;
    const pillX = width - textW - cancelW - 12;

    backend.fillRect(pillX, pillY, textW, pillH, color);
    backend.drawText(formatted, pillX + textW * 0.5, y, {
      color: '#FFFFFF',
      font: pillFont,
      align: 'center',
      baseline: 'middle',
    });

    if (cancellable) {
      const cancelX = pillX + textW;
      backend.fillRect(cancelX, pillY, cancelW, pillH, theme.surface);
      backend.drawRect(cancelX, pillY, cancelW, pillH, color, 1);
      backend.drawText('×', cancelX + cancelW * 0.5, y, {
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
