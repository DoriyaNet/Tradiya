import type { DrawingObject, DrawingPoint, Interval } from '@tradiya/shared';
import { intervalToSeconds } from '@tradiya/shared';
import type { ColumnarBarStore } from '../model/ColumnarBarStore';
import type { TimeScale } from '../model/TimeScale';
import type { PriceScale } from '../model/PriceScale';

export const FIB_LEVELS = [0, 0.236, 0.382, 0.5, 0.618, 0.786, 1] as const;
export const FIB_EXT_LEVELS = [0, 0.236, 0.382, 0.5, 0.618, 0.786, 1, 1.618, 2.618] as const;
export const FIB_CHANNEL_LEVELS = [0, 0.382, 0.5, 0.618, 1, 1.618] as const;
export const FIB_TIME_SEQ = [0, 1, 2, 3, 5, 8, 13, 21, 34, 55] as const;
export const FIB_FAN_RATIOS = [0.236, 0.382, 0.5, 0.618, 0.786, 1] as const;
export const GANN_RATIOS = [0.125, 0.25, 0.333, 0.5, 1, 2, 3, 4, 8] as const;
export const HIT_THRESHOLD_PX = 6;
export const HANDLE_RADIUS_PX = 9;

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
  const fontSize = drawing.style.fontSize ?? 15;
  const text = drawing.text || 'Text';
  const lines = text.split('\n');
  let maxLinePx = 0;
  for (let i = 0; i < lines.length; i++) {
    let linePx = 0;
    const line = lines[i];
    for (let j = 0; j < line.length; j++) {
      linePx += line.charCodeAt(j) > 0x2e80 ? fontSize : fontSize * 0.62;
    }
    if (linePx > maxLinePx) maxLinePx = linePx;
  }
  const w = Math.max(48, maxLinePx + 16);
  const h = Math.max(24, lines.length * (fontSize * 1.35) + 12);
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
    case 'info_line':
    case 'trend_angle':
    case 'arrow':
    case 'forecast':
    case 'bars_pattern': {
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

    case 'hray': {
      if (px >= p0.x - HIT_THRESHOLD_PX && Math.abs(py - p0.y) <= HIT_THRESHOLD_PX) {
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

    case 'cross_line': {
      if (Math.abs(px - p0.x) <= HIT_THRESHOLD_PX || Math.abs(py - p0.y) <= HIT_THRESHOLD_PX) {
        return { drawing, handleIndex: -1 };
      }
      return null;
    }

    case 'channel':
    case 'disjoint_channel':
    case 'flat_channel':
    case 'fib_channel': {
      if (pts.length < 2) return null;
      if (distanceToSegment(px, py, p0.x, p0.y, p1.x, p1.y) <= HIT_THRESHOLD_PX) {
        return { drawing, handleIndex: -1 };
      }
      if (pts.length >= 3) {
        const p2 = pts[2];
        const dx = p1.x - p0.x;
        const dy = p1.y - p0.y;
        const p3x = p2.x + dx;
        const p3y =
          drawing.type === 'disjoint_channel'
            ? p2.y - dy
            : drawing.type === 'flat_channel'
              ? p2.y
              : p2.y + dy;
        const sx = drawing.type === 'flat_channel' ? p0.x : p2.x;
        const sy = p2.y;
        const ex = drawing.type === 'flat_channel' ? p1.x : p3x;
        if (distanceToSegment(px, py, sx, sy, ex, p3y) <= HIT_THRESHOLD_PX) {
          return { drawing, handleIndex: -1 };
        }
      }
      return null;
    }

    case 'pitchfork': {
      if (pts.length < 2) return null;
      if (distanceToSegment(px, py, p0.x, p0.y, p1.x, p1.y) <= HIT_THRESHOLD_PX) {
        return { drawing, handleIndex: -1 };
      }
      if (pts.length >= 3) {
        const p2 = pts[2];
        const midX = (p1.x + p2.x) * 0.5;
        const midY = (p1.y + p2.y) * 0.5;
        if (
          distanceToRay(px, py, p0.x, p0.y, midX, midY) <= HIT_THRESHOLD_PX ||
          distanceToSegment(px, py, p1.x, p1.y, p2.x, p2.y) <= HIT_THRESHOLD_PX ||
          distanceToRay(px, py, p1.x, p1.y, p1.x + (midX - p0.x), p1.y + (midY - p0.y)) <= HIT_THRESHOLD_PX ||
          distanceToRay(px, py, p2.x, p2.y, p2.x + (midX - p0.x), p2.y + (midY - p0.y)) <= HIT_THRESHOLD_PX
        ) {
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

    case 'fib_extension': {
      if (pts.length < 2) return null;
      const p2 = pts[2] ?? p1;
      const dy = p1.y - p0.y;
      const left = Math.min(p0.x, p1.x, p2.x);
      const right = drawing.style.extendRight ? width : Math.max(p0.x, p1.x, p2.x) + 120;
      if (
        distanceToSegment(px, py, p0.x, p0.y, p1.x, p1.y) <= HIT_THRESHOLD_PX ||
        distanceToSegment(px, py, p1.x, p1.y, p2.x, p2.y) <= HIT_THRESHOLD_PX
      ) {
        return { drawing, handleIndex: -1 };
      }
      for (let i = 0; i < FIB_EXT_LEVELS.length; i++) {
        const lvlY = p2.y + dy * FIB_EXT_LEVELS[i];
        if (distanceToSegment(px, py, left, lvlY, right, lvlY) <= HIT_THRESHOLD_PX) {
          return { drawing, handleIndex: -1 };
        }
      }
      return null;
    }

    case 'fib_time_zone': {
      if (pts.length < 2) return null;
      const dx = p1.x - p0.x;
      for (let i = 0; i < FIB_TIME_SEQ.length; i++) {
        const vx = p0.x + dx * FIB_TIME_SEQ[i];
        if (Math.abs(px - vx) <= HIT_THRESHOLD_PX) {
          return { drawing, handleIndex: -1 };
        }
      }
      return null;
    }

    case 'cyclic_lines': {
      if (pts.length < 2) return null;
      const step = Math.abs(p1.x - p0.x);
      if (step < 4) {
        if (Math.abs(px - p0.x) <= HIT_THRESHOLD_PX) return { drawing, handleIndex: -1 };
        return null;
      }
      const startX = p0.x % step;
      for (let vx = startX; vx <= width; vx += step) {
        if (Math.abs(px - vx) <= HIT_THRESHOLD_PX) {
          return { drawing, handleIndex: -1 };
        }
      }
      return null;
    }

    case 'fib_fan': {
      if (pts.length < 2) return null;
      if (distanceToSegment(px, py, p0.x, p0.y, p1.x, p1.y) <= HIT_THRESHOLD_PX) {
        return { drawing, handleIndex: -1 };
      }
      const dy = p1.y - p0.y;
      for (let i = 0; i < FIB_FAN_RATIOS.length; i++) {
        const ty = p0.y + dy * FIB_FAN_RATIOS[i];
        if (distanceToRay(px, py, p0.x, p0.y, p1.x, ty) <= HIT_THRESHOLD_PX) {
          return { drawing, handleIndex: -1 };
        }
      }
      return null;
    }

    case 'gann_fan': {
      if (pts.length < 2) return null;
      const dx = p1.x - p0.x || 1;
      const dy = p1.y - p0.y;
      for (let i = 0; i < GANN_RATIOS.length; i++) {
        const ty = p0.y + dy * GANN_RATIOS[i];
        if (distanceToRay(px, py, p0.x, p0.y, p0.x + dx, ty) <= HIT_THRESHOLD_PX) {
          return { drawing, handleIndex: -1 };
        }
      }
      return null;
    }

    case 'fib_circles': {
      if (pts.length < 2) return null;
      const rBase = Math.hypot(p1.x - p0.x, p1.y - p0.y);
      const dist = Math.hypot(px - p0.x, py - p0.y);
      for (let i = 1; i < FIB_LEVELS.length; i++) {
        const r = rBase * FIB_LEVELS[i];
        if (Math.abs(dist - r) <= HIT_THRESHOLD_PX) {
          return { drawing, handleIndex: -1 };
        }
      }
      return null;
    }

    case 'circle': {
      if (pts.length < 2) return null;
      const r = Math.hypot(p1.x - p0.x, p1.y - p0.y);
      const dist = Math.hypot(px - p0.x, py - p0.y);
      if (Math.abs(dist - r) <= HIT_THRESHOLD_PX || dist <= r) {
        return { drawing, handleIndex: -1 };
      }
      return null;
    }

    case 'ellipse': {
      if (pts.length < 2) return null;
      const cx = (p0.x + p1.x) * 0.5;
      const cy = (p0.y + p1.y) * 0.5;
      const rx = Math.max(8, Math.abs(p1.x - p0.x) * 0.5);
      const ry = Math.max(8, Math.abs(p1.y - p0.y) * 0.5);
      const norm = ((px - cx) * (px - cx)) / (rx * rx) + ((py - cy) * (py - cy)) / (ry * ry);
      if (norm <= 1.15) {
        return { drawing, handleIndex: -1 };
      }
      return null;
    }

    case 'rotated_rect': {
      if (pts.length < 2) return null;
      if (pts.length < 3) {
        if (distanceToSegment(px, py, p0.x, p0.y, p1.x, p1.y) <= HIT_THRESHOLD_PX) {
          return { drawing, handleIndex: -1 };
        }
        return null;
      }
      const p2 = pts[2];
      const dx = p1.x - p0.x;
      const dy = p1.y - p0.y;
      const len = Math.max(1, Math.hypot(dx, dy));
      const nx = -dy / len;
      const ny = dx / len;
      const proj = (p2.x - p0.x) * nx + (p2.y - p0.y) * ny;
      const ox = nx * proj;
      const oy = ny * proj;
      const q0 = p0;
      const q1 = p1;
      const q2 = { x: p1.x + ox, y: p1.y + oy };
      const q3 = { x: p0.x + ox, y: p0.y + oy };
      if (
        distanceToSegment(px, py, q0.x, q0.y, q1.x, q1.y) <= HIT_THRESHOLD_PX ||
        distanceToSegment(px, py, q1.x, q1.y, q2.x, q2.y) <= HIT_THRESHOLD_PX ||
        distanceToSegment(px, py, q2.x, q2.y, q3.x, q3.y) <= HIT_THRESHOLD_PX ||
        distanceToSegment(px, py, q3.x, q3.y, q0.x, q0.y) <= HIT_THRESHOLD_PX
      ) {
        return { drawing, handleIndex: -1 };
      }
      return null;
    }

    case 'rect':
    case 'gann_box':
    case 'price_range':
    case 'date_range':
    case 'date_price_range': {
      if (pts.length < 2) return null;
      if (distanceToRectBorder(px, py, p0.x, p0.y, p1.x, p1.y) <= HIT_THRESHOLD_PX) {
        return { drawing, handleIndex: -1 };
      }
      if (drawing.type !== 'rect') {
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

    case 'long_position':
    case 'short_position': {
      if (pts.length < 2) return null;
      const p2 = pts[2] ?? { x: p0.x, y: p0.y + (p0.y - p1.y) };
      const left = Math.min(p0.x, p1.x);
      const right = Math.max(p1.x, p0.x + 80);
      const top = Math.min(p0.y, p1.y, p2.y);
      const bottom = Math.max(p0.y, p1.y, p2.y);
      if (px >= left && px <= right && py >= top && py <= bottom) {
        return { drawing, handleIndex: -1 };
      }
      return null;
    }

    case 'brush':
    case 'highlighter':
    case 'polyline':
    case 'triangle':
    case 'arc':
    case 'xabcd_pattern':
    case 'abcd_pattern':
    case 'triangle_pattern':
    case 'head_shoulders':
    case 'elliott_impulse':
    case 'elliott_correction': {
      if (pts.length < 2) return null;
      const thresh =
        drawing.type === 'highlighter'
          ? Math.max(HIT_THRESHOLD_PX, (drawing.style.lineWidth || 12) * 0.55)
          : HIT_THRESHOLD_PX;
      for (let i = 0; i < pts.length - 1; i++) {
        if (distanceToSegment(px, py, pts[i].x, pts[i].y, pts[i + 1].x, pts[i + 1].y) <= thresh) {
          return { drawing, handleIndex: -1 };
        }
      }
      if ((drawing.type === 'triangle' || drawing.type === 'triangle_pattern') && pts.length >= 3) {
        const last = pts[pts.length - 1];
        if (distanceToSegment(px, py, last.x, last.y, p0.x, p0.y) <= thresh) {
          return { drawing, handleIndex: -1 };
        }
      }
      return null;
    }

    case 'callout': {
      if (pts.length >= 2) {
        if (distanceToSegment(px, py, p0.x, p0.y, p1.x, p1.y) <= HIT_THRESHOLD_PX) {
          return { drawing, handleIndex: -1 };
        }
        const box = getTextBoundingBox(drawing, p1);
        if (px >= box.x && px <= box.x + box.w && py >= box.y && py <= box.y + box.h) {
          return { drawing, handleIndex: -1 };
        }
      }
      return null;
    }

    case 'arrow_marker': {
      if (Math.hypot(px - p0.x, py - p0.y) <= 14) {
        return { drawing, handleIndex: -1 };
      }
      if (pts.length >= 2 && distanceToSegment(px, py, p0.x, p0.y, p1.x, p1.y) <= HIT_THRESHOLD_PX) {
        return { drawing, handleIndex: -1 };
      }
      return null;
    }

    case 'text':
    case 'anchored_note':
    case 'price_label':
    case 'flag_mark': {
      const box =
        drawing.type === 'flag_mark'
          ? { x: p0.x - 4, y: p0.y - 24, w: 28, h: 28 }
          : drawing.type === 'price_label'
            ? { x: p0.x - 6, y: p0.y - 14, w: 84, h: 28 }
            : getTextBoundingBox(drawing, p0);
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
