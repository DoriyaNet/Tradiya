import type { DrawingPoint, Interval, MagnetMode } from '@tradiya/shared';
import type { ColumnarBarStore } from '../model/ColumnarBarStore';
import type { TimeScale } from '../model/TimeScale';
import type { PriceScale } from '../model/PriceScale';
import { pixelToDrawingPoint } from './HitTest';

export const WEAK_MAGNET_RADIUS_PX = 14;

export interface MagnetResult {
  point: DrawingPoint;
  snapped: boolean;
  snapX?: number;
  snapY?: number;
}

export function applyMagnet(
  mode: MagnetMode,
  x: number,
  y: number,
  store: ColumnarBarStore,
  timeScale: TimeScale,
  priceScale: PriceScale,
  interval: Interval,
  width: number,
  height: number,
): MagnetResult {
  const raw = pixelToDrawingPoint(x, y, store, timeScale, priceScale, interval, width, height);
  if (mode === 'off' || store.length === 0) {
    return { point: raw, snapped: false };
  }

  const roundedIdx = timeScale.xToRoundedIndex(x, width);
  const clampedIdx = Math.max(0, Math.min(store.length - 1, roundedIdx));
  const barX = timeScale.indexToX(clampedIdx, width);

  const candidates = [
    store.opens[clampedIdx],
    store.highs[clampedIdx],
    store.lows[clampedIdx],
    store.closes[clampedIdx],
  ];

  let bestPrice = candidates[0];
  let bestY = priceScale.priceToY(bestPrice, height);
  let bestDist = Math.hypot(x - barX, y - bestY);
  let bestYDist = Math.abs(y - bestY);

  for (let i = 1; i < candidates.length; i++) {
    const p = candidates[i];
    const py = priceScale.priceToY(p, height);
    const d = Math.hypot(x - barX, y - py);
    const yd = Math.abs(y - py);

    if (mode === 'strong') {
      if (yd < bestYDist) {
        bestYDist = yd;
        bestPrice = p;
        bestY = py;
      }
    } else if (d < bestDist) {
      bestDist = d;
      bestPrice = p;
      bestY = py;
    }
  }

  if (mode === 'weak' && bestDist > WEAK_MAGNET_RADIUS_PX) {
    return { point: raw, snapped: false };
  }

  return {
    point: {
      time: store.times[clampedIdx],
      price: bestPrice,
      logicalFallback: clampedIdx,
    },
    snapped: true,
    snapX: barX,
    snapY: bestY,
  };
}
