import type {
  ChartTheme,
  Interval,
  LiquidationEvent,
} from '@tradiya/shared';
import type { IRendererBackend } from '../renderer/IRendererBackend';
import type { ColumnarBarStore } from '../model/ColumnarBarStore';
import type { TimeScale } from '../model/TimeScale';
import type { PriceScale } from '../model/PriceScale';
import { formatCompactUsd, timeToPlotX } from './orderflowPalettes';

const DEFAULT_MONO_FONT = 'ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace';

const LONG_FILL = 'rgba(242, 54, 69, 0.72)';
const LONG_STROKE = '#F23645';
const SHORT_FILL = 'rgba(8, 153, 129, 0.72)';
const SHORT_STROKE = '#089981';

/**
 * Foreground renderer for forced liquidation event bubbles mapped to (time, price)
 * with log-scaled radius (3..18px) and compact USD labels on large bubbles.
 */
export class LiquidationEventsOverlay {
  render(
    backend: IRendererBackend,
    store: ColumnarBarStore,
    timeScale: TimeScale,
    priceScale: PriceScale,
    chartInterval: Interval,
    _theme: ChartTheme,
    events: readonly LiquidationEvent[],
    minUsdThreshold: number,
    monoFontFamily?: string,
  ): void {
    const { width, height } = backend;
    if (!Array.isArray(events) || events.length === 0 || width <= 0 || height <= 0) return;

    const minUsd = Math.max(0, minUsdThreshold);
    const labelFont = `600 10px ${monoFontFamily || DEFAULT_MONO_FONT}`;

    backend.save();
    try {
      backend.clipRect(0, 0, width, height);

      for (let i = 0; i < events.length; i++) {
        const ev = events[i];
        if (!ev || ev.usd < minUsd || !(ev.usd > 0)) continue;

        const logVal = Math.log10(Math.max(1000, ev.usd));
        const t = Math.max(0, Math.min(1, (logVal - 3.5) / 3.5));
        const radius = 3 + t * 15;

        const x = timeToPlotX(ev.time, store, timeScale, chartInterval, width);
        if (x < -radius || x > width + radius) continue;

        const y = priceScale.priceToY(ev.price, height);
        if (y < -radius || y > height + radius) continue;

        const isLong = ev.side === 'long';
        const fill = isLong ? LONG_FILL : SHORT_FILL;
        const stroke = isLong ? LONG_STROKE : SHORT_STROKE;

        backend.drawCircle(x, y, radius, fill, stroke, 1.2);

        if (radius >= 10) {
          backend.drawText(formatCompactUsd(ev.usd), x, y, {
            color: '#FFFFFF',
            font: labelFont,
            align: 'center',
            baseline: 'middle',
          });
        }
      }
    } finally {
      backend.restore();
    }
  }
}
