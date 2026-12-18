import type { ChartTheme, GridMode, LineDashStyle } from '@tradiya/shared';
import type { IRendererBackend } from '../renderer/IRendererBackend';
import type { TimeTickMark } from '../model/TimeScale';
import type { PriceTick } from '../model/PriceScale';

export interface GridRenderOptions {
  mode?: GridMode;
  style?: LineDashStyle;
  color?: string;
}

export class GridRenderer {
  render(
    backend: IRendererBackend,
    theme: ChartTheme,
    timeTicks: TimeTickMark[],
    priceTicks: PriceTick[],
    opts: GridRenderOptions = {},
  ): void {
    const { width, height } = backend;
    if (width <= 0 || height <= 0) return;

    const mode = opts.mode ?? 'both';
    if (mode === 'none') return;

    const segments: number[] = [];

    if (mode === 'both' || mode === 'vertical') {
      for (let i = 0; i < timeTicks.length; i++) {
        const x = timeTicks[i].x;
        if (x >= 0 && x <= width) {
          segments.push(x, 0, x, height);
        }
      }
    }

    if (mode === 'both' || mode === 'horizontal') {
      for (let i = 0; i < priceTicks.length; i++) {
        const y = priceTicks[i].y;
        if (y >= 0 && y <= height) {
          segments.push(0, y, width, y);
        }
      }
    }

    if (segments.length === 0) return;

    const color = opts.color || theme.grid;
    const style = opts.style ?? 'solid';
    if (style === 'solid') {
      backend.drawLineSegments(segments, color, 1);
    } else {
      backend.save();
      backend.setLineDash(style === 'dashed' ? [4, 4] : [1.5, 3]);
      backend.drawLineSegments(segments, color, 1);
      backend.restore();
    }
  }
}
