import type { ChartTheme, GridMode, GridPattern, LineDashStyle } from '@tradiya/shared';
import type { IRendererBackend } from '../renderer/IRendererBackend';
import type { TimeTickMark } from '../model/TimeScale';
import type { PriceTick } from '../model/PriceScale';

export interface GridRenderOptions {
  mode?: GridMode;
  style?: LineDashStyle;
  color?: string;
  pattern?: GridPattern;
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

    const color = opts.color || theme.grid;
    const pattern = opts.pattern ?? 'lines';

    if (pattern === 'crosshair-matrix') {
      const segments: number[] = [];
      for (let t = 0; t < timeTicks.length; t++) {
        const x = timeTicks[t].x;
        if (x < 0 || x > width) continue;
        for (let p = 0; p < priceTicks.length; p++) {
          const y = priceTicks[p].y;
          if (y < 0 || y > height) continue;
          segments.push(x - 2.5, y, x + 2.5, y);
          segments.push(x, y - 2.5, x, y + 2.5);
        }
      }
      if (segments.length > 0) {
        backend.drawLineSegments(segments, color, 1);
      }
      return;
    }

    if (pattern === 'dots') {
      const segments: number[] = [];
      for (let t = 0; t < timeTicks.length; t++) {
        const x = timeTicks[t].x;
        if (x < 0 || x > width) continue;
        for (let p = 0; p < priceTicks.length; p++) {
          const y = priceTicks[p].y;
          if (y < 0 || y > height) continue;
          segments.push(x - 0.75, y, x + 0.75, y);
        }
      }
      if (segments.length > 0) {
        backend.drawLineSegments(segments, color, 1.5);
      }
      return;
    }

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
