import type { IRendererBackend, TextDrawOptions } from './IRendererBackend';

export interface CandleBodyGeometry {
  x: number;
  width: number;
  centerX: number;
}

/**
 * DPR-aware HTML5 Canvas 2D backend with crisp physical pixel snapping.
 */
export class Canvas2DBackend implements IRendererBackend {
  private ctx: CanvasRenderingContext2D;
  private _width = 0;
  private _height = 0;
  private _dpr = 1;
  private readonly bucketHead = new Int32Array(256);
  private bucketNext = new Int32Array(0);

  constructor(private readonly canvas: HTMLCanvasElement) {
    const context = canvas.getContext('2d', { alpha: true });
    if (!context) {
      throw new Error('Failed to acquire 2D rendering context');
    }
    this.ctx = context;
  }

  get width(): number {
    return this._width;
  }

  get height(): number {
    return this._height;
  }

  get dpr(): number {
    return this._dpr;
  }

  getContext(): CanvasRenderingContext2D {
    return this.ctx;
  }

  /**
   * Snaps a coordinate to the center of a pixel (v -> floor(v) + 0.5) in physical pixel space,
   * scaled back to CSS pixels when DPR > 1.
   */
  static snapHalf(v: number, dpr: number = 1): number {
    if (dpr <= 1) return Math.floor(v) + 0.5;
    return (Math.floor(v * dpr) + 0.5) / dpr;
  }

  /**
   * Computes crisp odd-physical-pixel candle width and centered X position
   * so wicks sit symmetrically in the exact center of the candle body.
   */
  static calcCandleGeometry(
    centerXCss: number,
    barSpacing: number,
    dpr: number = 1,
    widthRatio?: number,
  ): CandleBodyGeometry {
    const defaultRatio = barSpacing < 4 ? 0.72 : 0.68;
    const ratio =
      widthRatio !== undefined && Number.isFinite(widthRatio) && widthRatio > 0
        ? Math.max(0.1, Math.min(0.95, widthRatio))
        : defaultRatio;
    let physWidth = Math.max(1, Math.floor(barSpacing * ratio * dpr));
    if (physWidth > 1 && physWidth % 2 === 0) {
      physWidth -= 1;
    }
    const centerPhys = Math.floor(centerXCss * dpr) + 0.5;
    const leftPhys = Math.round(centerPhys - physWidth * 0.5);
    return {
      x: leftPhys / dpr,
      width: physWidth / dpr,
      centerX: centerPhys / dpr,
    };
  }

  resize(width: number, height: number, dpr: number = 1): void {
    const safeW = Math.max(1, Math.floor(width));
    const safeH = Math.max(1, Math.floor(height));
    const safeDpr = Math.max(1, dpr);

    this._width = safeW;
    this._height = safeH;
    this._dpr = safeDpr;

    const targetW = Math.round(safeW * safeDpr);
    const targetH = Math.round(safeH * safeDpr);

    if (this.canvas.width !== targetW || this.canvas.height !== targetH) {
      this.canvas.width = targetW;
      this.canvas.height = targetH;
      if (this.canvas.style) {
        this.canvas.style.width = `${safeW}px`;
        this.canvas.style.height = `${safeH}px`;
      }
    }

    this.ctx.setTransform(safeDpr, 0, 0, safeDpr, 0, 0);
  }

  clear(color?: string): void {
    if (color) {
      this.ctx.fillStyle = color;
      this.ctx.fillRect(0, 0, this._width, this._height);
    } else {
      this.ctx.clearRect(0, 0, this._width, this._height);
    }
  }

  save(): void {
    this.ctx.save();
  }

  restore(): void {
    this.ctx.restore();
  }

  clipRect(x: number, y: number, w: number, h: number): void {
    this.ctx.beginPath();
    this.ctx.rect(x, y, w, h);
    this.ctx.clip();
  }

  setLineDash(segments: number[]): void {
    this.ctx.setLineDash(segments);
  }

  setGlobalAlpha(alpha: number): void {
    this.ctx.globalAlpha = alpha;
  }

  drawLine(
    x1: number,
    y1: number,
    x2: number,
    y2: number,
    color: string,
    lineWidth: number = 1,
  ): void {
    const ctx = this.ctx;
    ctx.strokeStyle = color;
    ctx.lineWidth = lineWidth;
    ctx.beginPath();
    if (lineWidth === 1) {
      const sx1 = x1 === x2 ? Canvas2DBackend.snapHalf(x1, this._dpr) : x1;
      const sx2 = x1 === x2 ? sx1 : x2;
      const sy1 = y1 === y2 ? Canvas2DBackend.snapHalf(y1, this._dpr) : y1;
      const sy2 = y1 === y2 ? sy1 : y2;
      ctx.moveTo(sx1, sy1);
      ctx.lineTo(sx2, sy2);
    } else {
      ctx.moveTo(x1, y1);
      ctx.lineTo(x2, y2);
    }
    ctx.stroke();
  }

  drawLineSegments(segments: number[], color: string, lineWidth: number = 1): void {
    if (segments.length < 4) return;
    const ctx = this.ctx;
    ctx.strokeStyle = color;
    ctx.lineWidth = lineWidth;
    ctx.beginPath();
    for (let i = 0; i < segments.length; i += 4) {
      let x1 = segments[i];
      let y1 = segments[i + 1];
      let x2 = segments[i + 2];
      let y2 = segments[i + 3];
      if (lineWidth === 1) {
        if (x1 === x2) {
          x1 = Canvas2DBackend.snapHalf(x1, this._dpr);
          x2 = x1;
        }
        if (y1 === y2) {
          y1 = Canvas2DBackend.snapHalf(y1, this._dpr);
          y2 = y1;
        }
      }
      ctx.moveTo(x1, y1);
      ctx.lineTo(x2, y2);
    }
    ctx.stroke();
  }

  drawRect(
    x: number,
    y: number,
    w: number,
    h: number,
    color: string,
    lineWidth: number = 1,
  ): void {
    const ctx = this.ctx;
    ctx.strokeStyle = color;
    ctx.lineWidth = lineWidth;
    if (lineWidth === 1) {
      const sx = Canvas2DBackend.snapHalf(x, this._dpr);
      const sy = Canvas2DBackend.snapHalf(y, this._dpr);
      ctx.strokeRect(sx, sy, Math.max(0, w), Math.max(0, h));
    } else {
      ctx.strokeRect(x, y, w, h);
    }
  }

  fillRect(x: number, y: number, w: number, h: number, color: string): void {
    this.ctx.fillStyle = color;
    this.ctx.fillRect(x, y, w, h);
  }

  /**
   * Batches colored rectangles by color index in O(N) using reusable linked-list buckets
   * so each distinct color triggers only a single fillStyle change + fill() call.
   */
  fillColoredRectsBatch(
    rects: Float32Array,
    colorIndices: Uint8Array,
    palette: readonly string[],
    count: number,
  ): void {
    const safeCount = Math.min(
      count,
      Math.floor(rects.length / 4),
      colorIndices.length,
    );
    if (safeCount <= 0 || palette.length === 0) return;

    if (this.bucketNext.length < safeCount) {
      let nextCap = Math.max(1024, this.bucketNext.length * 2);
      while (nextCap < safeCount) {
        nextCap *= 2;
      }
      this.bucketNext = new Int32Array(nextCap);
    }

    this.bucketHead.fill(-1);
    for (let i = safeCount - 1; i >= 0; i--) {
      const c = colorIndices[i] & 0xff;
      this.bucketNext[i] = this.bucketHead[c];
      this.bucketHead[c] = i;
    }

    const ctx = this.ctx;
    const maxPalette = palette.length;
    for (let c = 0; c < 256; c++) {
      let idx = this.bucketHead[c];
      if (idx === -1 || c >= maxPalette) continue;

      let pathStarted = false;
      while (idx !== -1) {
        const base = idx * 4;
        const w = rects[base + 2];
        const h = rects[base + 3];
        if (w > 0 && h > 0) {
          if (!pathStarted) {
            ctx.fillStyle = palette[c];
            ctx.beginPath();
            pathStarted = true;
          }
          ctx.rect(rects[base], rects[base + 1], w, h);
        }
        idx = this.bucketNext[idx];
      }
      if (pathStarted) {
        ctx.fill();
      }
    }
  }

  drawPolyLine(points: number[], color: string, lineWidth: number = 1.5): void {
    if (points.length < 4) return;
    const ctx = this.ctx;
    ctx.strokeStyle = color;
    ctx.lineWidth = lineWidth;
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(points[0], points[1]);
    for (let i = 2; i < points.length; i += 2) {
      ctx.lineTo(points[i], points[i + 1]);
    }
    ctx.stroke();
  }

  fillArea(
    points: number[],
    baselineY: number,
    topColor: string,
    bottomColor?: string,
  ): void {
    if (points.length < 4) return;
    const ctx = this.ctx;
    let minY = baselineY;
    for (let i = 1; i < points.length; i += 2) {
      if (points[i] < minY) minY = points[i];
    }

    if (bottomColor) {
      const grad = ctx.createLinearGradient(0, minY, 0, baselineY);
      grad.addColorStop(0, topColor);
      grad.addColorStop(1, bottomColor);
      ctx.fillStyle = grad;
    } else {
      ctx.fillStyle = topColor;
    }

    ctx.beginPath();
    ctx.moveTo(points[0], baselineY);
    for (let i = 0; i < points.length; i += 2) {
      ctx.lineTo(points[i], points[i + 1]);
    }
    ctx.lineTo(points[points.length - 2], baselineY);
    ctx.closePath();
    ctx.fill();
  }

  fillPolygon(points: number[], color: string): void {
    if (points.length < 6) return;
    const ctx = this.ctx;
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.moveTo(points[0], points[1]);
    for (let i = 2; i < points.length; i += 2) {
      ctx.lineTo(points[i], points[i + 1]);
    }
    ctx.closePath();
    ctx.fill();
  }

  fillBand(upperPoints: number[], lowerPoints: number[], color: string): void {
    const len = Math.min(upperPoints.length, lowerPoints.length);
    if (len < 4) return;
    const ctx = this.ctx;
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.moveTo(upperPoints[0], upperPoints[1]);
    for (let i = 2; i < len; i += 2) {
      ctx.lineTo(upperPoints[i], upperPoints[i + 1]);
    }
    for (let i = len - 2; i >= 0; i -= 2) {
      ctx.lineTo(lowerPoints[i], lowerPoints[i + 1]);
    }
    ctx.closePath();
    ctx.fill();
  }

  drawText(text: string, x: number, y: number, options?: TextDrawOptions): void {
    const ctx = this.ctx;
    if (options?.font) ctx.font = options.font;
    ctx.fillStyle = options?.color ?? '#FFFFFF';
    ctx.textAlign = options?.align ?? 'left';
    ctx.textBaseline = options?.baseline ?? 'alphabetic';
    if (options?.maxWidth !== undefined) {
      ctx.fillText(text, x, y, options.maxWidth);
    } else {
      ctx.fillText(text, x, y);
    }
  }

  measureText(text: string, font?: string): number {
    if (font) this.ctx.font = font;
    return this.ctx.measureText(text).width;
  }

  drawCircle(
    x: number,
    y: number,
    radius: number,
    fillColor?: string,
    strokeColor?: string,
    lineWidth: number = 1,
  ): void {
    const ctx = this.ctx;
    ctx.beginPath();
    ctx.arc(x, y, radius, 0, Math.PI * 2);
    if (fillColor) {
      ctx.fillStyle = fillColor;
      ctx.fill();
    }
    if (strokeColor) {
      ctx.strokeStyle = strokeColor;
      ctx.lineWidth = lineWidth;
      ctx.stroke();
    }
  }

  drawImage(
    image: CanvasImageSource,
    x: number,
    y: number,
    w: number,
    h: number,
  ): void {
    if (w <= 0 || h <= 0) return;
    try {
      this.ctx.drawImage(image, x, y, w, h);
    } catch {
      // Ignore unloaded or broken image sources
    }
  }
}

export class NullRendererBackend implements IRendererBackend {
  width = 0;
  height = 0;
  dpr = 1;

  resize(width: number, height: number, dpr: number = 1): void {
    this.width = Math.max(1, Math.floor(width));
    this.height = Math.max(1, Math.floor(height));
    this.dpr = Math.max(1, dpr);
  }
  clear(): void {}
  save(): void {}
  restore(): void {}
  clipRect(): void {}
  setLineDash(): void {}
  setGlobalAlpha(): void {}
  drawLine(): void {}
  drawLineSegments(): void {}
  drawRect(): void {}
  fillRect(): void {}
  drawPolyLine(): void {}
  fillArea(): void {}
  fillPolygon(): void {}
  fillBand(): void {}
  drawText(): void {}
  measureText(text: string): number {
    return text.length * 7;
  }
  drawCircle(): void {}
  drawImage(): void {}
}

export function createCanvasBackend(canvas: HTMLCanvasElement): IRendererBackend {
  try {
    return new Canvas2DBackend(canvas);
  } catch {
    return new NullRendererBackend();
  }
}
