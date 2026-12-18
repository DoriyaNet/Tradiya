import type { DrawingObject, DrawingPoint, Interval } from '@tradiya/shared';
import { intervalToSeconds } from '@tradiya/shared';
import type { ColumnarBarStore } from '../model/ColumnarBarStore';
import type { TimeScale } from '../model/TimeScale';
import type { PriceScale } from '../model/PriceScale';

export const FIB_LEVELS = [0, 0.236, 0.382, 0.5, 0.618, 0.786, 1] as const;
export const HIT_THRESHOLD_PX = 6;
export const HANDLE_RADIUS_PX = 7;

export interface PixelPoint {
  x: number;
  y: number;
}

export interface HitTestResult {
  drawing: DrawingObject;
  /** Index of the grabbed anchor point, or -1 if the body/line was hit. */
  handleIndex: number;
}

export function pointToLogicalIndex(
  point: DrawingPoint,
  store: ColumnarBarStore,
  interval: Interval,
): number {
  const len = store.length;
  if (len === 0) return point.logicalFallback ?? 0;

  const times = store.times;
  const step = Math.max(1, intervalToSeconds(interval));

  if (point.time <= times[0]) {
    return (point.time - times[0]) / step;
  }
  if (point.time >= times[len - 1]) {
    return len - 1 + (point.time - times[len - 1]) / step;
  }

  let lo = 0;
  let hi = len - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >>> 1;
    const t = times[mid];
    if (t === point.time) return mid;
    if (t < point.time) lo = mid + 1;
    else hi = mid - 1;
  }

  // Now hi < lo and times[hi] < point.time < times[lo]
  const tLo = times[hi];
  const tHi = times[lo];
  const span = tHi - tLo;
  if (span <= 0) return hi;
  return hi + (point.time - tLo) / span;
}

export function drawingPointToPixel(
  point: DrawingPoint,
  store: ColumnarBarStore,
  timeScale: TimeScale,
  priceScale: PriceScale,
  interval: Interval,
  width: number,
  height: number,
): PixelPoint {
  const index = pointToLogicalIndex(point, store, interval);
  return {
    x: timeScale.indexToX(index, width),
    y: priceScale.priceToY(point.price, height),
  };
}

export function pixelToDrawingPoint(
  x: number,
  y: number,
  store: ColumnarBarStore,
  timeScale: TimeScale,
  priceScale: PriceScale,
  interval: Interval,
  width: number,
  height: number,
): DrawingPoint {
  const index = timeScale.xToIndex(x, width);
  const time = timeScale.indexToTime(index, store, interval) ?? Math.round(Date.now() / 1000);
  const price = priceScale.yToPrice(y, height);
  return {
    time,
    price,
    logicalFallback: index,
  };
}

export function distanceToSegment(
  px: number,
  py: number,
  x1: number,
  y1: number,
  x2: number,
  y2: number,
): number {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const lenSq = dx * dx + dy * dy;
  if (lenSq === 0) return Math.hypot(px - x1, py - y1);
  let t = ((px - x1) * dx + (py - y1) * dy) / lenSq;
  if (t < 0) t = 0;
  else if (t > 1) t = 1;
  const projX = x1 + t * dx;
  const projY = y1 + t * dy;
  return Math.hypot(px - projX, py - projY);
}

export function distanceToRay(
  px: number,
  py: number,
  x1: number,
  y1: number,
  x2: number,
  y2: number,
): number {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const lenSq = dx * dx + dy * dy;
  if (lenSq === 0) return Math.hypot(px - x1, py - y1);
  let t = ((px - x1) * dx + (py - y1) * dy) / lenSq;
  if (t < 0) t = 0;
  const projX = x1 + t * dx;
  const projY = y1 + t * dy;
  return Math.hypot(px - projX, py - projY);
}

export function distanceToLine(
  px: number,
  py: number,
  x1: number,
  y1: number,
  x2: number,
  y2: number,
): number {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const lenSq = dx * dx + dy * dy;
  if (lenSq === 0) return Math.hypot(px - x1, py - y1);
  const t = ((px - x1) * dx + (py - y1) * dy) / lenSq;
  const projX = x1 + t * dx;
  const projY = y1 + t * dy;
  return Math.hypot(px - projX, py - projY);
}

export function distanceToRectBorder(
  px: number,
  py: number,
  x1: number,
  y1: number,
  x2: number,
  y2: number,
): number {
  const left = Math.min(x1, x2);
  const right = Math.max(x1, x2);
  const top = Math.min(y1, y2);
  const bottom = Math.max(y1, y2);

  return Math.min(
    distanceToSegment(px, py, left, top, right, top),
    distanceToSegment(px, py, right, top, right, bottom),
    distanceToSegment(px, py, right, bottom, left, bottom),
    distanceToSegment(px, py, left, bottom, left, top),
  );
}

export function getTextBoundingBox(
  drawing: DrawingObject,
  anchor: PixelPoint,
): { x: number; y: number; w: number; h: number } {
  const fontSize = drawing.style.fontSize ?? 13;
  const text = drawing.text || 'Text';
  const lines = text.split('\n');
  let maxChars = 0;
  for (let i = 0; i < lines.length; i++) {
    if (lines[i].length > maxChars) maxChars = lines[i].length;
  }
  const w = Math.max(36, maxChars * fontSize * 0.62 + 12);
  const h = Math.max(20, lines.length * (fontSize * 1.35) + 8);
  return {
    x: anchor.x - 4,
    y: anchor.y - h * 0.5,
    w,
    h,
  };
}

export function hitTestSingleDrawing(
  drawing: DrawingObject,
  px: number,
  py: number,
  pts: PixelPoint[],
  width: number,
  isSelected: boolean,
): HitTestResult | null {
  if (!drawing.visible || pts.length === 0) return null;

  // 1. Prioritize anchor handles when selected
  if (isSelected) {
    for (let i = 0; i < pts.length; i++) {
      if (Math.hypot(px - pts[i].x, py - pts[i].y) <= HANDLE_RADIUS_PX) {
        return { drawing, handleIndex: i };
      }
    }
  }

  // 2. Hit test geometry body
  const p0 = pts[0];
  const p1 = pts[1] ?? p0;

  switch (drawing.type) {
    case 'trendline':
    case 'arrow': {
      if (pts.length < 2) return null;
      if (distanceToSegment(px, py, p0.x, p0.y, p1.x, p1.y) <= HIT_THRESHOLD_PX) {
        return { drawing, handleIndex: -1 };
      }
      return null;
    }

    case 'ray': {
      if (pts.length < 2) return null;
      if (distanceToRay(px, py, p0.x, p0.y, p1.x, p1.y) <= HIT_THRESHOLD_PX) {
        return { drawing, handleIndex: -1 };
      }
      return null;
    }

    case 'extended_line': {
      if (pts.length < 2) return null;
      if (distanceToLine(px, py, p0.x, p0.y, p1.x, p1.y) <= HIT_THRESHOLD_PX) {
        return { drawing, handleIndex: -1 };
      }
      return null;
    }

    case 'hline': {
      if (Math.abs(py - p0.y) <= HIT_THRESHOLD_PX) {
        return { drawing, handleIndex: -1 };
      }
      return null;
    }

    case 'vline': {
      if (Math.abs(px - p0.x) <= HIT_THRESHOLD_PX) {
        return { drawing, handleIndex: -1 };
      }
      return null;
    }

    case 'channel': {
      if (pts.length < 2) return null;
      if (distanceToSegment(px, py, p0.x, p0.y, p1.x, p1.y) <= HIT_THRESHOLD_PX) {
        return { drawing, handleIndex: -1 };
      }
      if (pts.length >= 3) {
        const p2 = pts[2];
        const dx = p1.x - p0.x;
        const dy = p1.y - p0.y;
        const p3x = p2.x + dx;
        const p3y = p2.y + dy;
        if (distanceToSegment(px, py, p2.x, p2.y, p3x, p3y) <= HIT_THRESHOLD_PX) {
          return { drawing, handleIndex: -1 };
        }
      }
      return null;
    }

    case 'fib_retracement': {
      if (pts.length < 2) return null;
      const left = drawing.style.extendLeft ? 0 : Math.min(p0.x, p1.x);
      const right = drawing.style.extendRight ? width : Math.max(p0.x, p1.x);
      const dy = p1.y - p0.y;
      for (let i = 0; i < FIB_LEVELS.length; i++) {
        const lvlY = p0.y + dy * FIB_LEVELS[i];
        if (distanceToSegment(px, py, left, lvlY, right, lvlY) <= HIT_THRESHOLD_PX) {
          return { drawing, handleIndex: -1 };
        }
      }
      return null;
    }

    case 'rect':
    case 'price_range': {
      if (pts.length < 2) return null;
      if (distanceToRectBorder(px, py, p0.x, p0.y, p1.x, p1.y) <= HIT_THRESHOLD_PX) {
        return { drawing, handleIndex: -1 };
      }
      if (drawing.type === 'price_range') {
        const left = Math.min(p0.x, p1.x);
        const right = Math.max(p0.x, p1.x);
        const top = Math.min(p0.y, p1.y);
        const bottom = Math.max(p0.y, p1.y);
        if (px >= left && px <= right && py >= top && py <= bottom) {
          return { drawing, handleIndex: -1 };
        }
      }
      return null;
    }

    case 'text': {
      const box = getTextBoundingBox(drawing, p0);
      if (px >= box.x && px <= box.x + box.w && py >= box.y && py <= box.y + box.h) {
        return { drawing, handleIndex: -1 };
      }
      return null;
    }
  }
}

export function hitTestDrawings(
  drawings: DrawingObject[],
  paneId: string,
  px: number,
  py: number,
  store: ColumnarBarStore,
  timeScale: TimeScale,
  priceScale: PriceScale,
  interval: Interval,
  width: number,
  height: number,
  selectedId: string | null,
): HitTestResult | null {
  // Check top-most zIndex first
  const sorted = drawings
    .filter((d) => d.paneId === paneId && d.visible)
    .sort((a, b) => b.zIndex - a.zIndex);

  for (let i = 0; i < sorted.length; i++) {
    const d = sorted[i];
    const pts = d.points.map((pt) =>
      drawingPointToPixel(pt, store, timeScale, priceScale, interval, width, height),
    );
    const hit = hitTestSingleDrawing(d, px, py, pts, width, d.id === selectedId);
    if (hit) return hit;
  }
  return null;
}
