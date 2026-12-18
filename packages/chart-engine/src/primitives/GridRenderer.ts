import type { ChartTheme } from '@tradiya/shared';
import type { IRendererBackend } from '../renderer/IRendererBackend';
import type { TimeTickMark } from '../model/TimeScale';
import type { PriceTick } from '../model/PriceScale';

export class GridRenderer {
  render(
    backend: IRendererBackend,
    theme: ChartTheme,
    timeTicks: TimeTickMark[],
    priceTicks: PriceTick[],
  ): void {
    const { width, height } = backend;
    if (width <= 0 || height <= 0) return;

    const segments: number[] = [];

    for (let i = 0; i < timeTicks.length; i++) {
      const x = timeTicks[i].x;
      if (x >= 0 && x <= width) {
        segments.push(x, 0, x, height);
      }
    }

    for (let i = 0; i < priceTicks.length; i++) {
      const y = priceTicks[i].y;
      if (y >= 0 && y <= height) {
        segments.push(0, y, width, y);
      }
    }

    if (segments.length > 0) {
      backend.drawLineSegments(segments, theme.grid, 1);
    }
  }
}
