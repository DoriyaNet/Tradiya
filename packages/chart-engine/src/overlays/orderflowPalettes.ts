import { intervalToSeconds, type Interval } from '@tradiya/shared';
import type { ColumnarBarStore } from '../model/ColumnarBarStore';
import type { TimeScale } from '../model/TimeScale';

type RgbaStop = readonly [pos: number, r: number, g: number, b: number, a: number];

function buildPaletteLut(stops: readonly RgbaStop[]): readonly string[] {
  const lut = new Array<string>(256);
  for (let i = 0; i < 256; i++) {
    const t = i / 255;
    let left = stops[0];
    let right = stops[stops.length - 1];
    for (let s = 0; s < stops.length - 1; s++) {
      if (t >= stops[s][0] && t <= stops[s + 1][0]) {
        left = stops[s];
        right = stops[s + 1];
        break;
      }
    }
    const span = right[0] - left[0];
    const u = span > 0 ? (t - left[0]) / span : 0;
    const r = Math.round(left[1] + (right[1] - left[1]) * u);
    const g = Math.round(left[2] + (right[2] - left[2]) * u);
    const b = Math.round(left[3] + (right[3] - left[3]) * u);
    const a = Number((left[4] + (right[4] - left[4]) * u).toFixed(3));
    lut[i] = `rgba(${r}, ${g}, ${b}, ${a})`;
  }
  return Object.freeze(lut);
}

/** Emerald/teal 256-entry RGBA LUT for orderbook bid depth heatmaps. */
export const ORDERBOOK_BID_PALETTE: readonly string[] = buildPaletteLut([
  [0.0, 6, 78, 59, 0.08],
  [0.35, 8, 153, 129, 0.34],
  [0.7, 16, 185, 129, 0.65],
  [1.0, 110, 231, 183, 0.94],
]);

/** Crimson/vermilion 256-entry RGBA LUT for orderbook ask depth heatmaps. */
export const ORDERBOOK_ASK_PALETTE: readonly string[] = buildPaletteLut([
  [0.0, 127, 29, 29, 0.08],
  [0.35, 220, 38, 38, 0.34],
  [0.7, 242, 54, 69, 0.65],
  [1.0, 253, 164, 175, 0.94],
]);

/** Figure 2 magma-style 256-entry RGBA LUT: transparent dark base -> deep purple -> magenta -> rose coral -> warm peach -> cream yellow. */
export const LIQUIDATION_HEATMAP_PALETTE: readonly string[] = buildPaletteLut([
  [0.0, 14, 6, 30, 0.0],
  [0.15, 34, 14, 66, 0.3],
  [0.38, 96, 30, 110, 0.54],
  [0.62, 198, 76, 108, 0.74],
  [0.84, 242, 148, 118, 0.88],
  [1.0, 255, 243, 184, 0.96],
]);

/** Coinglass Viridis 256-entry RGBA LUT: deep indigo -> slate blue -> teal -> emerald green -> bright yellow. */
export const LIQUIDATION_VIRIDIS_PALETTE: readonly string[] = buildPaletteLut([
  [0.0, 48, 12, 84, 0.06],
  [0.2, 49, 104, 142, 0.4],
  [0.45, 33, 145, 140, 0.64],
  [0.75, 94, 201, 98, 0.84],
  [1.0, 253, 231, 37, 0.96],
]);

/** Classic 256-entry RGBA LUT: deep purple -> cyan -> teal -> gold -> bright white. */
export const LIQUIDATION_CLASSIC_PALETTE: readonly string[] = buildPaletteLut([
  [0.0, 59, 7, 100, 0.1],
  [0.25, 14, 165, 233, 0.38],
  [0.5, 20, 184, 166, 0.6],
  [0.75, 250, 204, 21, 0.82],
  [1.0, 255, 255, 255, 0.96],
]);

export const LIQUIDATION_MAGMA_PALETTE: readonly string[] = LIQUIDATION_HEATMAP_PALETTE;

/**
 * Maps a UTC epoch timestamp (seconds) to a plot X coordinate using binary search
 * on `store` and linear interpolation/extrapolation against `chartInterval`.
 */
export function timeToPlotX(
  timeSec: number,
  store: ColumnarBarStore,
  timeScale: TimeScale,
  chartInterval: Interval,
  plotWidth: number,
): number {
  const len = store.length;
  if (len === 0) {
    return plotWidth * 0.5;
  }

  const stepSec = Math.max(1, intervalToSeconds(chartInterval));
  const times = store.times;
  const nearest = store.findNearestIndexByTime(timeSec);
  const nearestTime = times[nearest];

  let logicalIdx: number;
  if (timeSec === nearestTime) {
    logicalIdx = nearest;
  } else if (timeSec < nearestTime) {
    if (nearest > 0) {
      const prevTime = times[nearest - 1];
      const dt = nearestTime - prevTime;
      logicalIdx = dt > 0 ? nearest - (nearestTime - timeSec) / dt : nearest;
    } else {
      logicalIdx = (timeSec - times[0]) / stepSec;
    }
  } else if (nearest < len - 1) {
    const nextTime = times[nearest + 1];
    const dt = nextTime - nearestTime;
    logicalIdx = dt > 0 ? nearest + (timeSec - nearestTime) / dt : nearest;
  } else {
    logicalIdx = len - 1 + (timeSec - times[len - 1]) / stepSec;
  }

  return timeScale.indexToX(logicalIdx, plotWidth);
}

/**
 * Formats a USD notional amount compactly (e.g. `$6.8M`, `$420K`, `$850`).
 */
export function formatCompactUsd(usd: number): string {
  if (!Number.isFinite(usd)) return '$0';
  const sign = usd < 0 ? '-' : '';
  const abs = Math.abs(usd);
  if (abs >= 1e9) {
    const val = abs / 1e9;
    return `${sign}$${val >= 100 ? Math.round(val) : Number(val.toFixed(1))}B`;
  }
  if (abs >= 1e6) {
    const val = abs / 1e6;
    return `${sign}$${val >= 100 ? Math.round(val) : Number(val.toFixed(1))}M`;
  }
  if (abs >= 1e3) {
    const val = abs / 1e3;
    return `${sign}$${val >= 10 ? Math.round(val) : Number(val.toFixed(1))}K`;
  }
  return `${sign}$${Math.round(abs)}`;
}
