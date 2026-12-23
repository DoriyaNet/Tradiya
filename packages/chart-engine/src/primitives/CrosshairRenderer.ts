import type { ChartTheme, LineDashStyle } from '@tradiya/shared';
import type { IRendererBackend } from '../renderer/IRendererBackend';

export interface CrosshairRenderOptions {
  visible?: boolean;
  style?: LineDashStyle;
  width?: number;
  color?: string;
  monoFontFamily?: string;
  centerImage?: CanvasImageSource | null;
  centerImageSize?: number;
  lockReticle?: boolean;
  reticleColor?: string;
}

export interface CrosshairState {
  x: number;
  y: number | null;
  visible: boolean;
}

export interface MeasurementState {
  active: boolean;
  startX: number;
  startY: number;
  endX: number;
  endY: number;
  priceDiff: number;
  pctDiff: number;
  barCount: number;
  timeText: string;
}

export interface ZoomBoxRect {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

export class CrosshairRenderer {
  render(
    backend: IRendererBackend,
    state: CrosshairState,
    theme: ChartTheme,
    measurement?: MeasurementState | null,
    zoomBox?: ZoomBoxRect | null,
    opts: CrosshairRenderOptions = {},
  ): void {
    const { width, height } = backend;
    if (width <= 0 || height <= 0) return;

    if (state.visible && opts.visible !== false) {
      const lineStyle = opts.style ?? 'dashed';
      const lineWidth = opts.width ?? 1;
      const lineColor = opts.color || theme.crosshair;

      backend.save();
      if (lineStyle === 'dashed') {
        backend.setLineDash([5, 4]);
      } else if (lineStyle === 'dotted') {
        backend.setLineDash([1.5, 3]);
      } else {
        backend.setLineDash([]);
      }

      if (state.x >= 0 && state.x <= width) {
        backend.drawLine(state.x, 0, state.x, height, lineColor, lineWidth);
      }

      if (state.y !== null && state.y >= 0 && state.y <= height) {
        backend.drawLine(0, state.y, width, state.y, lineColor, lineWidth);
      }

      backend.restore();

      if (
        opts.lockReticle &&
        state.y !== null &&
        state.x >= 0 &&
        state.x <= width &&
        state.y >= 0 &&
        state.y <= height
      ) {
        const rColor = opts.reticleColor || lineColor;
        const off = 9;
        const arm = 5;
        const cx = state.x;
        const cy = state.y;
        const brackets = [
          // Top-left ┌
          cx - off, cy - off, cx - off + arm, cy - off,
          cx - off, cy - off, cx - off, cy - off + arm,
          // Top-right ┐
          cx + off, cy - off, cx + off - arm, cy - off,
          cx + off, cy - off, cx + off, cy - off + arm,
          // Bottom-left └
          cx - off, cy + off, cx - off + arm, cy + off,
          cx - off, cy + off, cx - off, cy + off - arm,
          // Bottom-right ┘
          cx + off, cy + off, cx + off - arm, cy + off,
          cx + off, cy + off, cx + off, cy + off - arm,
        ];
        backend.drawLineSegments(brackets, rColor, 1.25);
        backend.drawCircle(cx, cy, 1.5, rColor);
      }

      if (
        opts.centerImage &&
        backend.drawImage &&
        state.y !== null &&
        state.x >= 0 &&
        state.x <= width &&
        state.y >= 0 &&
        state.y <= height
      ) {
        const size =
          opts.centerImageSize !== undefined &&
          Number.isFinite(opts.centerImageSize) &&
          opts.centerImageSize > 0
            ? opts.centerImageSize
            : 20;
        backend.drawImage(
          opts.centerImage,
          state.x - size * 0.5,
          state.y - size * 0.5,
          size,
          size,
        );
      }
    }

    if (measurement && measurement.active) {
      this.renderMeasurement(backend, measurement, theme, opts.monoFontFamily);
    }

    if (zoomBox) {
      this.renderZoomBox(backend, zoomBox);
    }
  }

  private renderZoomBox(backend: IRendererBackend, box: ZoomBoxRect): void {
    const x = Math.min(box.x1, box.x2);
    const y = Math.min(box.y1, box.y2);
    const w = Math.abs(box.x2 - box.x1);
    const h = Math.abs(box.y2 - box.y1);
    if (w <= 1 && h <= 1) return;

    backend.fillRect(x, y, w, h, 'rgba(41,98,255,0.14)');
    backend.drawRect(x, y, w, h, '#2962FF', 1);
  }

  private renderMeasurement(
    backend: IRendererBackend,
    m: MeasurementState,
    theme: ChartTheme,
    monoFontFamily?: string,
  ): void {
    const x = Math.min(m.startX, m.endX);
    const y = Math.min(m.startY, m.endY);
    const w = Math.abs(m.endX - m.startX);
    const h = Math.abs(m.endY - m.startY);

    const isUp = m.priceDiff >= 0;
    const strokeColor = isUp ? theme.upColor : theme.downColor;
    const fillColor = isUp ? 'rgba(8,153,129,0.16)' : 'rgba(242,54,69,0.16)';

    backend.fillRect(x, y, w, h, fillColor);
    backend.drawRect(x, y, w, h, strokeColor, 1);

    // Center arrows
    const midX = x + w * 0.5;
    const midY = y + h * 0.5;
    backend.save();
    backend.setLineDash([3, 3]);
    backend.drawLine(x, midY, x + w, midY, strokeColor, 1);
    backend.drawLine(midX, y, midX, y + h, strokeColor, 1);
    backend.restore();

    const monoFont =
      monoFontFamily || 'ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace';
    const sign = m.priceDiff >= 0 ? '+' : '';
    const line1 = `${sign}${m.priceDiff.toFixed(2)} (${sign}${m.pctDiff.toFixed(2)}%)`;
    const line2 = `${m.barCount} bars · ${m.timeText}`;
    const font1 = `600 13px ${monoFont}`;
    const font2 = `500 12px ${monoFont}`;
    const boxW = Math.max(backend.measureText(line1, font1), backend.measureText(line2, font2)) + 22;
    const boxH = 46;
    const boxX = Math.max(6, Math.min(backend.width - boxW - 6, midX - boxW * 0.5));
    const boxY = isUp
      ? Math.max(6, y - boxH - 6)
      : Math.min(backend.height - boxH - 6, y + h + 6);

    backend.fillRect(boxX, boxY, boxW, boxH, strokeColor);
    backend.drawText(line1, boxX + boxW * 0.5, boxY + 15, {
      color: '#FFFFFF',
      font: font1,
      align: 'center',
      baseline: 'middle',
    });
    backend.drawText(line2, boxX + boxW * 0.5, boxY + 32, {
      color: 'rgba(255,255,255,0.92)',
      font: font2,
      align: 'center',
      baseline: 'middle',
    });
  }
}
