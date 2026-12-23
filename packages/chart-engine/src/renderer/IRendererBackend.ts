export interface TextDrawOptions {
  color?: string;
  font?: string;
  align?: CanvasTextAlign;
  baseline?: CanvasTextBaseline;
  maxWidth?: number;
}

/**
 * Backend-agnostic rendering interface so a future WebGL2Backend can drop in
 * without changing primitives, overlays, or drawings.
 */
export interface IRendererBackend {
  readonly width: number;
  readonly height: number;
  readonly dpr: number;

  resize(width: number, height: number, dpr: number): void;
  clear(color?: string): void;
  save(): void;
  restore(): void;
  clipRect(x: number, y: number, w: number, h: number): void;
  setLineDash(segments: number[]): void;
  setGlobalAlpha(alpha: number): void;

  drawLine(
    x1: number,
    y1: number,
    x2: number,
    y2: number,
    color: string,
    lineWidth?: number,
  ): void;

  /**
   * Batches independent line segments encoded as [x1, y1, x2, y2, ...].
   */
  drawLineSegments(segments: number[], color: string, lineWidth?: number): void;

  drawRect(
    x: number,
    y: number,
    w: number,
    h: number,
    color: string,
    lineWidth?: number,
  ): void;

  fillRect(x: number, y: number, w: number, h: number, color: string): void;

  /**
   * Optional high-throughput batched colored rectangle primitive.
   * `rects` encodes [x, y, w, h, ...] and `colorIndices` maps each rect to `palette[idx]`.
   */
  fillColoredRectsBatch?(
    rects: Float32Array,
    colorIndices: Uint8Array,
    palette: readonly string[],
    count: number,
  ): void;

  /**
   * Continuous polyline encoded as [x0, y0, x1, y1, ...].
   */
  drawPolyLine(points: number[], color: string, lineWidth?: number): void;

  /**
   * Fills under a polyline down to baselineY (supports solid or vertical gradient).
   */
  fillArea(
    points: number[],
    baselineY: number,
    topColor: string,
    bottomColor?: string,
  ): void;

  fillPolygon(points: number[], color: string): void;

  /**
   * Fills a ribbon/band between two aligned polylines (upperPoints & lowerPoints).
   */
  fillBand(upperPoints: number[], lowerPoints: number[], color: string): void;

  drawText(text: string, x: number, y: number, options?: TextDrawOptions): void;
  measureText(text: string, font?: string): number;

  drawCircle(
    x: number,
    y: number,
    radius: number,
    fillColor?: string,
    strokeColor?: string,
    lineWidth?: number,
  ): void;

  /**
   * Optional raster image draw used by skin backgrounds, watermarks, and crosshair icons.
   */
  drawImage?(
    image: CanvasImageSource,
    x: number,
    y: number,
    w: number,
    h: number,
  ): void;
}
