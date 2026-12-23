import type { RendererBackendKind } from '@tradiya/shared';
import type { IRendererBackend, TextDrawOptions } from './IRendererBackend';
import {
  Canvas2DBackend,
  NullRendererBackend,
  createCanvasBackend,
} from './Canvas2DBackend';

const VERTEX_SHADER_SOURCE = `#version 300 es
in vec2 a_pos;
in vec4 a_color;
uniform vec2 u_resolution;
out vec4 v_color;
void main() {
  vec2 clip = (a_pos / u_resolution) * 2.0 - 1.0;
  gl_Position = vec4(clip.x, -clip.y, 0.0, 1.0);
  v_color = a_color;
}
`;

const FRAGMENT_SHADER_SOURCE = `#version 300 es
precision mediump float;
in vec4 v_color;
out vec4 outColor;
void main() {
  outColor = v_color;
}
`;

const INSTANCED_RECT_VS_SOURCE = `#version 300 es
in vec2 a_unitPos;
in vec4 a_rect;
in float a_colorIdx;
uniform vec2 u_resolution;
uniform float u_globalAlpha;
uniform vec4 u_palette[256];
out vec4 v_color;
void main() {
  vec2 pos = a_rect.xy + a_unitPos * a_rect.zw;
  vec2 clip = (pos / u_resolution) * 2.0 - 1.0;
  gl_Position = vec4(clip.x, -clip.y, 0.0, 1.0);
  int idx = clamp(int(a_colorIdx + 0.5), 0, 255);
  vec4 c = u_palette[idx];
  v_color = vec4(c.rgb, c.a * u_globalAlpha);
}
`;

const INSTANCED_RECT_FS_SOURCE = `#version 300 es
precision mediump float;
in vec4 v_color;
out vec4 outColor;
void main() {
  outColor = v_color;
}
`;

const FLOATS_PER_VERTEX = 6; // x, y, r, g, b, a
const INITIAL_VERTEX_CAPACITY = 4096;
const CIRCLE_SEGMENTS = 16;

type RGBA = [number, number, number, number];
type ClipBox = [number, number, number, number];

interface SavedState {
  globalAlpha: number;
  lineDash: number[];
  clip: ClipBox | null;
}

const NAMED_COLORS: Record<string, RGBA> = {
  transparent: [0, 0, 0, 0],
  black: [0, 0, 0, 1],
  white: [1, 1, 1, 1],
  red: [1, 0, 0, 1],
  green: [0, 0.502, 0, 1],
  blue: [0, 0, 1, 1],
  yellow: [1, 1, 0, 1],
  orange: [1, 0.647, 0, 1],
  gray: [0.502, 0.502, 0.502, 1],
  grey: [0.502, 0.502, 0.502, 1],
};

const colorCache = new Map<string, RGBA>();

function parseCssColor(color: string): RGBA {
  const cached = colorCache.get(color);
  if (cached) return cached;

  const trimmed = color.trim().toLowerCase();
  let parsed: RGBA = [1, 1, 1, 1];

  if (NAMED_COLORS[trimmed]) {
    parsed = NAMED_COLORS[trimmed];
  } else if (trimmed.startsWith('#')) {
    const hex = trimmed.slice(1);
    if (hex.length === 3 || hex.length === 4) {
      const r = parseInt(hex[0] + hex[0], 16) / 255;
      const g = parseInt(hex[1] + hex[1], 16) / 255;
      const b = parseInt(hex[2] + hex[2], 16) / 255;
      const a = hex.length === 4 ? parseInt(hex[3] + hex[3], 16) / 255 : 1;
      parsed = [r, g, b, a];
    } else if (hex.length === 6 || hex.length === 8) {
      const r = parseInt(hex.slice(0, 2), 16) / 255;
      const g = parseInt(hex.slice(2, 4), 16) / 255;
      const b = parseInt(hex.slice(4, 6), 16) / 255;
      const a = hex.length === 8 ? parseInt(hex.slice(6, 8), 16) / 255 : 1;
      parsed = [r, g, b, a];
    }
  } else if (trimmed.startsWith('rgb')) {
    const match = trimmed.match(
      /^rgba?\(\s*([\d.]+)\s*[,\s]\s*([\d.]+)\s*[,\s]\s*([\d.]+)(?:\s*[,/]\s*([\d.]+%?))?\s*\)$/,
    );
    if (match) {
      const r = Math.min(255, Math.max(0, Number(match[1]))) / 255;
      const g = Math.min(255, Math.max(0, Number(match[2]))) / 255;
      const b = Math.min(255, Math.max(0, Number(match[3]))) / 255;
      let a = 1;
      if (match[4] !== undefined) {
        a = match[4].endsWith('%')
          ? Math.min(1, Math.max(0, parseFloat(match[4]) / 100))
          : Math.min(1, Math.max(0, Number(match[4])));
      }
      parsed = [r, g, b, a];
    }
  }

  if (colorCache.size < 512) {
    colorCache.set(color, parsed);
  }
  return parsed;
}

function compileShader(
  gl: WebGL2RenderingContext,
  type: number,
  source: string,
): WebGLShader | null {
  const shader = gl.createShader(type);
  if (!shader) return null;
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    gl.deleteShader(shader);
    return null;
  }
  return shader;
}

function clipsEqual(a: ClipBox | null, b: ClipBox | null): boolean {
  if (a === b) return true;
  if (!a || !b) return false;
  return a[0] === b[0] && a[1] === b[1] && a[2] === b[2] && a[3] === b[3];
}

function intersectClips(a: ClipBox | null, b: ClipBox): ClipBox {
  if (!a) return b;
  const x1 = Math.max(a[0], b[0]);
  const y1 = Math.max(a[1], b[1]);
  const x2 = Math.min(a[0] + a[2], b[0] + b[2]);
  const y2 = Math.min(a[1] + a[3], b[1] + b[3]);
  return [x1, y1, Math.max(0, x2 - x1), Math.max(0, y2 - y1)];
}

/**
 * Hardware-accelerated WebGL2 renderer backend with batched Float32Array geometry
 * and a synchronized 2D text overlay canvas. Gracefully falls back to Canvas2DBackend
 * or NullRendererBackend when WebGL2 is unavailable.
 */
export class WebGL2Backend implements IRendererBackend {
  readonly isWebGL2Active: boolean;

  private gl: WebGL2RenderingContext | null = null;
  private program: WebGLProgram | null = null;
  private vao: WebGLVertexArrayObject | null = null;
  private vbo: WebGLBuffer | null = null;
  private resolutionLoc: WebGLUniformLocation | null = null;

  private instancedProgram: WebGLProgram | null = null;
  private instancedVao: WebGLVertexArrayObject | null = null;
  private instancedUnitVbo: WebGLBuffer | null = null;
  private instancedRectVbo: WebGLBuffer | null = null;
  private instancedColorVbo: WebGLBuffer | null = null;
  private instancedResolutionLoc: WebGLUniformLocation | null = null;
  private instancedGlobalAlphaLoc: WebGLUniformLocation | null = null;
  private instancedPaletteLoc: WebGLUniformLocation | null = null;
  private readonly paletteCache = new WeakMap<readonly string[], Float32Array>();

  private fallback: IRendererBackend | null = null;
  private textBackend: IRendererBackend;

  private _width = 0;
  private _height = 0;
  private _dpr = 1;

  private vertices = new Float32Array(INITIAL_VERTEX_CAPACITY * FLOATS_PER_VERTEX);
  private vertexCount = 0;
  private flushScheduled = false;

  private globalAlpha = 1;
  private lineDash: number[] = [];
  private currentClip: ClipBox | null = null;
  private stateStack: SavedState[] = [];

  constructor(
    private readonly canvas: HTMLCanvasElement,
    textOverlayCanvas?: HTMLCanvasElement,
  ) {
    this.textBackend = this.initTextBackend(canvas, textOverlayCanvas);

    let gl: WebGL2RenderingContext | null = null;
    try {
      gl = canvas.getContext('webgl2', {
        antialias: true,
        alpha: true,
        premultipliedAlpha: false,
        preserveDrawingBuffer: true,
      });
    } catch {
      gl = null;
    }

    if (gl && this.initGL(gl)) {
      this.gl = gl;
      this.isWebGL2Active = true;
    } else {
      this.gl = null;
      this.isWebGL2Active = false;
      this.fallback = createCanvasBackend(canvas);
    }
  }

  private initTextBackend(
    canvas: HTMLCanvasElement,
    textOverlayCanvas?: HTMLCanvasElement,
  ): IRendererBackend {
    if (textOverlayCanvas) {
      return createCanvasBackend(textOverlayCanvas);
    }
    const doc = canvas.ownerDocument;
    if (doc && typeof doc.createElement === 'function') {
      try {
        const offscreen = doc.createElement('canvas');
        return createCanvasBackend(offscreen);
      } catch {
        return new NullRendererBackend();
      }
    }
    return new NullRendererBackend();
  }

  private initGL(gl: WebGL2RenderingContext): boolean {
    const vs = compileShader(gl, gl.VERTEX_SHADER, VERTEX_SHADER_SOURCE);
    const fs = compileShader(gl, gl.FRAGMENT_SHADER, FRAGMENT_SHADER_SOURCE);
    if (!vs || !fs) {
      if (vs) gl.deleteShader(vs);
      if (fs) gl.deleteShader(fs);
      return false;
    }

    const program = gl.createProgram();
    if (!program) {
      gl.deleteShader(vs);
      gl.deleteShader(fs);
      return false;
    }

    gl.attachShader(program, vs);
    gl.attachShader(program, fs);
    gl.linkProgram(program);
    gl.deleteShader(vs);
    gl.deleteShader(fs);

    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
      gl.deleteProgram(program);
      return false;
    }

    const posLoc = gl.getAttribLocation(program, 'a_pos');
    const colLoc = gl.getAttribLocation(program, 'a_color');
    const resLoc = gl.getUniformLocation(program, 'u_resolution');
    const vao = gl.createVertexArray();
    const vbo = gl.createBuffer();

    if (posLoc < 0 || colLoc < 0 || !vao || !vbo) {
      if (vao) gl.deleteVertexArray(vao);
      if (vbo) gl.deleteBuffer(vbo);
      gl.deleteProgram(program);
      return false;
    }

    gl.bindVertexArray(vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
    gl.bufferData(gl.ARRAY_BUFFER, this.vertices.byteLength, gl.DYNAMIC_DRAW);

    const stride = FLOATS_PER_VERTEX * Float32Array.BYTES_PER_ELEMENT;
    gl.enableVertexAttribArray(posLoc);
    gl.vertexAttribPointer(posLoc, 2, gl.FLOAT, false, stride, 0);
    gl.enableVertexAttribArray(colLoc);
    gl.vertexAttribPointer(colLoc, 4, gl.FLOAT, false, stride, 2 * Float32Array.BYTES_PER_ELEMENT);
    gl.bindVertexArray(null);

    gl.enable(gl.BLEND);
    gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.ONE, gl.ONE_MINUS_SRC_ALPHA);

    this.program = program;
    this.vao = vao;
    this.vbo = vbo;
    this.resolutionLoc = resLoc;

    this.initInstancedGL(gl);
    return true;
  }

  private initInstancedGL(gl: WebGL2RenderingContext): void {
    if (
      typeof gl.drawArraysInstanced !== 'function' ||
      typeof gl.vertexAttribDivisor !== 'function'
    ) {
      return;
    }

    if (typeof gl.getParameter === 'function' && gl.MAX_VERTEX_UNIFORM_VECTORS !== undefined) {
      const maxUniformVecs = gl.getParameter(gl.MAX_VERTEX_UNIFORM_VECTORS);
      if (typeof maxUniformVecs === 'number' && maxUniformVecs > 0 && maxUniformVecs < 258) {
        return;
      }
    }

    const vs = compileShader(gl, gl.VERTEX_SHADER, INSTANCED_RECT_VS_SOURCE);
    const fs = compileShader(gl, gl.FRAGMENT_SHADER, INSTANCED_RECT_FS_SOURCE);
    if (!vs || !fs) {
      if (vs) gl.deleteShader(vs);
      if (fs) gl.deleteShader(fs);
      return;
    }

    const program = gl.createProgram();
    if (!program) {
      gl.deleteShader(vs);
      gl.deleteShader(fs);
      return;
    }

    gl.attachShader(program, vs);
    gl.attachShader(program, fs);
    gl.linkProgram(program);
    gl.deleteShader(vs);
    gl.deleteShader(fs);

    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
      gl.deleteProgram(program);
      return;
    }

    const unitLoc = gl.getAttribLocation(program, 'a_unitPos');
    const rectLoc = gl.getAttribLocation(program, 'a_rect');
    const colorIdxLoc = gl.getAttribLocation(program, 'a_colorIdx');
    const resLoc = gl.getUniformLocation(program, 'u_resolution');
    const alphaLoc = gl.getUniformLocation(program, 'u_globalAlpha');
    const paletteLoc =
      gl.getUniformLocation(program, 'u_palette') ??
      gl.getUniformLocation(program, 'u_palette[0]');

    const vao = gl.createVertexArray();
    const unitVbo = gl.createBuffer();
    const rectVbo = gl.createBuffer();
    const colorVbo = gl.createBuffer();

    if (
      unitLoc < 0 ||
      rectLoc < 0 ||
      colorIdxLoc < 0 ||
      !vao ||
      !unitVbo ||
      !rectVbo ||
      !colorVbo
    ) {
      if (unitVbo) gl.deleteBuffer(unitVbo);
      if (rectVbo) gl.deleteBuffer(rectVbo);
      if (colorVbo) gl.deleteBuffer(colorVbo);
      if (vao) gl.deleteVertexArray(vao);
      gl.deleteProgram(program);
      return;
    }

    gl.bindVertexArray(vao);

    gl.bindBuffer(gl.ARRAY_BUFFER, unitVbo);
    gl.bufferData(
      gl.ARRAY_BUFFER,
      new Float32Array([0, 0, 1, 0, 0, 1, 1, 1]),
      gl.STATIC_DRAW ?? 0x88e4,
    );
    gl.enableVertexAttribArray(unitLoc);
    gl.vertexAttribPointer(unitLoc, 2, gl.FLOAT, false, 0, 0);
    gl.vertexAttribDivisor(unitLoc, 0);

    gl.bindBuffer(gl.ARRAY_BUFFER, rectVbo);
    gl.enableVertexAttribArray(rectLoc);
    gl.vertexAttribPointer(rectLoc, 4, gl.FLOAT, false, 0, 0);
    gl.vertexAttribDivisor(rectLoc, 1);

    gl.bindBuffer(gl.ARRAY_BUFFER, colorVbo);
    gl.enableVertexAttribArray(colorIdxLoc);
    gl.vertexAttribPointer(colorIdxLoc, 1, gl.UNSIGNED_BYTE ?? 0x1401, false, 0, 0);
    gl.vertexAttribDivisor(colorIdxLoc, 1);

    gl.bindVertexArray(null);

    this.instancedProgram = program;
    this.instancedVao = vao;
    this.instancedUnitVbo = unitVbo;
    this.instancedRectVbo = rectVbo;
    this.instancedColorVbo = colorVbo;
    this.instancedResolutionLoc = resLoc;
    this.instancedGlobalAlphaLoc = alphaLoc;
    this.instancedPaletteLoc = paletteLoc;
  }

  private getParsedPalette(palette: readonly string[]): Float32Array {
    const cached = this.paletteCache.get(palette);
    if (cached) return cached;

    const parsed = new Float32Array(256 * 4);
    const limit = Math.min(256, palette.length);
    for (let i = 0; i < limit; i++) {
      const [r, g, b, a] = parseCssColor(palette[i]);
      const base = i * 4;
      parsed[base] = r;
      parsed[base + 1] = g;
      parsed[base + 2] = b;
      parsed[base + 3] = a;
    }
    this.paletteCache.set(palette, parsed);
    return parsed;
  }

  get width(): number {
    return this.fallback ? this.fallback.width : this._width;
  }

  get height(): number {
    return this.fallback ? this.fallback.height : this._height;
  }

  get dpr(): number {
    return this.fallback ? this.fallback.dpr : this._dpr;
  }

  resize(width: number, height: number, dpr: number = 1): void {
    if (this.fallback) {
      this.fallback.resize(width, height, dpr);
      return;
    }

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

    if (this.gl) {
      this.gl.viewport(0, 0, targetW, targetH);
    }
    this.textBackend.resize(safeW, safeH, safeDpr);
  }

  clear(color?: string): void {
    if (this.fallback) {
      this.fallback.clear(color);
      return;
    }

    this.vertexCount = 0;
    const gl = this.gl;
    if (gl) {
      const hadClip = this.currentClip !== null;
      if (hadClip) gl.disable(gl.SCISSOR_TEST);

      if (color) {
        const [r, g, b, a] = parseCssColor(color);
        gl.clearColor(r, g, b, a);
      } else {
        gl.clearColor(0, 0, 0, 0);
      }
      gl.clear(gl.COLOR_BUFFER_BIT);

      if (hadClip) this.applyScissor(this.currentClip);
    }

    // Keep text overlay transparent so WebGL2 canvas beneath remains visible.
    this.textBackend.clear();
  }

  save(): void {
    if (this.fallback) {
      this.fallback.save();
      return;
    }
    this.stateStack.push({
      globalAlpha: this.globalAlpha,
      lineDash: this.lineDash.slice(),
      clip: this.currentClip ? [...this.currentClip] : null,
    });
    this.textBackend.save();
  }

  restore(): void {
    if (this.fallback) {
      this.fallback.restore();
      return;
    }
    const prev = this.stateStack.pop();
    if (prev) {
      this.globalAlpha = prev.globalAlpha;
      this.lineDash = prev.lineDash;
      if (!clipsEqual(this.currentClip, prev.clip)) {
        this.flush();
        this.currentClip = prev.clip;
        this.applyScissor(this.currentClip);
      }
    }
    this.textBackend.restore();
  }

  clipRect(x: number, y: number, w: number, h: number): void {
    if (this.fallback) {
      this.fallback.clipRect(x, y, w, h);
      return;
    }
    const nextClip = intersectClips(this.currentClip, [
      x,
      y,
      Math.max(0, w),
      Math.max(0, h),
    ]);
    if (!clipsEqual(this.currentClip, nextClip)) {
      this.flush();
      this.currentClip = nextClip;
      this.applyScissor(this.currentClip);
    }
    this.textBackend.clipRect(x, y, w, h);
  }

  setLineDash(segments: number[]): void {
    if (this.fallback) {
      this.fallback.setLineDash(segments);
      return;
    }
    this.lineDash = segments.filter((n) => Number.isFinite(n) && n >= 0);
  }

  setGlobalAlpha(alpha: number): void {
    if (this.fallback) {
      this.fallback.setGlobalAlpha(alpha);
      return;
    }
    this.globalAlpha = Math.max(0, Math.min(1, alpha));
    this.textBackend.setGlobalAlpha(this.globalAlpha);
  }

  drawLine(
    x1: number,
    y1: number,
    x2: number,
    y2: number,
    color: string,
    lineWidth: number = 1,
  ): void {
    if (this.fallback) {
      this.fallback.drawLine(x1, y1, x2, y2, color, lineWidth);
      return;
    }
    if (lineWidth <= 1) {
      if (x1 === x2) {
        x1 = Canvas2DBackend.snapHalf(x1, this._dpr);
        x2 = x1;
      }
      if (y1 === y2) {
        y1 = Canvas2DBackend.snapHalf(y1, this._dpr);
        y2 = y1;
      }
    }
    const [r, g, b, baseA] = parseCssColor(color);
    const a = baseA * this.globalAlpha;
    if (a <= 0) return;

    this.emitSegmentWithDash(x1, y1, x2, y2, r, g, b, a, lineWidth, 0);
    this.scheduleFlush();
  }

  drawLineSegments(segments: number[], color: string, lineWidth: number = 1): void {
    if (this.fallback) {
      this.fallback.drawLineSegments(segments, color, lineWidth);
      return;
    }
    if (segments.length < 4) return;
    const [r, g, b, baseA] = parseCssColor(color);
    const a = baseA * this.globalAlpha;
    if (a <= 0) return;

    for (let i = 0; i < segments.length; i += 4) {
      let x1 = segments[i];
      let y1 = segments[i + 1];
      let x2 = segments[i + 2];
      let y2 = segments[i + 3];
      if (lineWidth <= 1) {
        if (x1 === x2) {
          x1 = Canvas2DBackend.snapHalf(x1, this._dpr);
          x2 = x1;
        }
        if (y1 === y2) {
          y1 = Canvas2DBackend.snapHalf(y1, this._dpr);
          y2 = y1;
        }
      }
      this.emitSegmentWithDash(x1, y1, x2, y2, r, g, b, a, lineWidth, 0);
    }
    this.scheduleFlush();
  }

  drawRect(
    x: number,
    y: number,
    w: number,
    h: number,
    color: string,
    lineWidth: number = 1,
  ): void {
    if (this.fallback) {
      this.fallback.drawRect(x, y, w, h, color, lineWidth);
      return;
    }
    const rw = Math.max(0, w);
    const rh = Math.max(0, h);
    let sx = x;
    let sy = y;
    if (lineWidth <= 1) {
      sx = Canvas2DBackend.snapHalf(x, this._dpr);
      sy = Canvas2DBackend.snapHalf(y, this._dpr);
    }
    this.drawLineSegments(
      [
        sx, sy, sx + rw, sy,
        sx + rw, sy, sx + rw, sy + rh,
        sx + rw, sy + rh, sx, sy + rh,
        sx, sy + rh, sx, sy,
      ],
      color,
      lineWidth,
    );
  }

  fillRect(x: number, y: number, w: number, h: number, color: string): void {
    if (this.fallback) {
      this.fallback.fillRect(x, y, w, h, color);
      return;
    }
    if (w <= 0 || h <= 0) return;
    const [r, g, b, baseA] = parseCssColor(color);
    const a = baseA * this.globalAlpha;
    if (a <= 0) return;

    this.ensureCapacity(6);
    const x2 = x + w;
    const y2 = y + h;
    this.pushVertex(x, y, r, g, b, a);
    this.pushVertex(x2, y, r, g, b, a);
    this.pushVertex(x2, y2, r, g, b, a);
    this.pushVertex(x, y, r, g, b, a);
    this.pushVertex(x2, y2, r, g, b, a);
    this.pushVertex(x, y2, r, g, b, a);
    this.scheduleFlush();
  }

  /**
   * Hardware-instanced batch rect draw. Flushes queued triangle geometry first to preserve
   * exact z-order, falling back to triangle emission when instanced WebGL2 APIs are absent.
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

    if (!this.isWebGL2Active && this.fallback) {
      if (this.fallback.fillColoredRectsBatch) {
        this.fallback.fillColoredRectsBatch(rects, colorIndices, palette, safeCount);
      } else {
        for (let i = 0; i < safeCount; i++) {
          const base = i * 4;
          const c = palette[colorIndices[i]] ?? palette[0];
          this.fallback.fillRect(
            rects[base],
            rects[base + 1],
            rects[base + 2],
            rects[base + 3],
            c,
          );
        }
      }
      return;
    }

    const gl = this.gl;
    if (!gl) return;

    const parsedPalette = this.getParsedPalette(palette);

    if (
      typeof gl.drawArraysInstanced !== 'function' ||
      typeof gl.vertexAttribDivisor !== 'function' ||
      !this.instancedProgram ||
      !this.instancedVao ||
      !this.instancedRectVbo ||
      !this.instancedColorVbo
    ) {
      const ga = this.globalAlpha;
      this.ensureCapacity(safeCount * 6);
      for (let i = 0; i < safeCount; i++) {
        const base = i * 4;
        const x = rects[base];
        const y = rects[base + 1];
        const w = rects[base + 2];
        const h = rects[base + 3];
        if (w <= 0 || h <= 0) continue;

        const cBase = (colorIndices[i] & 0xff) * 4;
        const r = parsedPalette[cBase];
        const g = parsedPalette[cBase + 1];
        const b = parsedPalette[cBase + 2];
        const a = parsedPalette[cBase + 3] * ga;
        if (a <= 0) continue;

        const x2 = x + w;
        const y2 = y + h;
        this.pushVertex(x, y, r, g, b, a);
        this.pushVertex(x2, y, r, g, b, a);
        this.pushVertex(x2, y2, r, g, b, a);
        this.pushVertex(x, y, r, g, b, a);
        this.pushVertex(x2, y2, r, g, b, a);
        this.pushVertex(x, y2, r, g, b, a);
      }
      this.scheduleFlush();
      return;
    }

    // Flush queued triangle geometry first so prior draws stay behind the instanced batch.
    this.flush();

    gl.useProgram(this.instancedProgram);
    gl.bindVertexArray(this.instancedVao);

    gl.bindBuffer(gl.ARRAY_BUFFER, this.instancedRectVbo);
    gl.bufferData(
      gl.ARRAY_BUFFER,
      rects.subarray(0, safeCount * 4),
      gl.DYNAMIC_DRAW,
    );

    gl.bindBuffer(gl.ARRAY_BUFFER, this.instancedColorVbo);
    gl.bufferData(
      gl.ARRAY_BUFFER,
      colorIndices.subarray(0, safeCount),
      gl.DYNAMIC_DRAW,
    );

    gl.uniform2f(
      this.instancedResolutionLoc,
      Math.max(1, this._width),
      Math.max(1, this._height),
    );
    gl.uniform1f(this.instancedGlobalAlphaLoc, this.globalAlpha);
    gl.uniform4fv(this.instancedPaletteLoc, parsedPalette);

    gl.drawArraysInstanced(gl.TRIANGLE_STRIP ?? 0x0005, 0, 4, safeCount);

    gl.bindVertexArray(null);
    gl.useProgram(this.program);
  }

  drawPolyLine(points: number[], color: string, lineWidth: number = 1.5): void {
    if (this.fallback) {
      this.fallback.drawPolyLine(points, color, lineWidth);
      return;
    }
    if (points.length < 4) return;
    const [r, g, b, baseA] = parseCssColor(color);
    const a = baseA * this.globalAlpha;
    if (a <= 0) return;

    let dashOffset = 0;
    for (let i = 0; i < points.length - 2; i += 2) {
      dashOffset = this.emitSegmentWithDash(
        points[i],
        points[i + 1],
        points[i + 2],
        points[i + 3],
        r,
        g,
        b,
        a,
        lineWidth,
        dashOffset,
      );
    }
    this.scheduleFlush();
  }

  fillArea(
    points: number[],
    baselineY: number,
    topColor: string,
    bottomColor?: string,
  ): void {
    if (this.fallback) {
      this.fallback.fillArea(points, baselineY, topColor, bottomColor);
      return;
    }
    if (points.length < 4) return;

    const [tr, tg, tb, tBaseA] = parseCssColor(topColor);
    const ta = tBaseA * this.globalAlpha;
    const [br, bg, bb, bBaseA] = bottomColor
      ? parseCssColor(bottomColor)
      : [tr, tg, tb, tBaseA];
    const ba = bBaseA * this.globalAlpha;
    if (ta <= 0 && ba <= 0) return;

    const segCount = Math.floor(points.length / 2) - 1;
    this.ensureCapacity(segCount * 6);

    for (let i = 0; i < points.length - 2; i += 2) {
      const x0 = points[i];
      const y0 = points[i + 1];
      const x1 = points[i + 2];
      const y1 = points[i + 3];

      this.pushVertex(x0, y0, tr, tg, tb, ta);
      this.pushVertex(x1, y1, tr, tg, tb, ta);
      this.pushVertex(x1, baselineY, br, bg, bb, ba);

      this.pushVertex(x0, y0, tr, tg, tb, ta);
      this.pushVertex(x1, baselineY, br, bg, bb, ba);
      this.pushVertex(x0, baselineY, br, bg, bb, ba);
    }
    this.scheduleFlush();
  }

  fillPolygon(points: number[], color: string): void {
    if (this.fallback) {
      this.fallback.fillPolygon(points, color);
      return;
    }
    if (points.length < 6) return;
    const [r, g, b, baseA] = parseCssColor(color);
    const a = baseA * this.globalAlpha;
    if (a <= 0) return;

    const vertCount = Math.floor(points.length / 2);
    const triCount = vertCount - 2;
    this.ensureCapacity(triCount * 3);

    const x0 = points[0];
    const y0 = points[1];
    for (let i = 2; i < vertCount * 2 - 2; i += 2) {
      this.pushVertex(x0, y0, r, g, b, a);
      this.pushVertex(points[i], points[i + 1], r, g, b, a);
      this.pushVertex(points[i + 2], points[i + 3], r, g, b, a);
    }
    this.scheduleFlush();
  }

  fillBand(upperPoints: number[], lowerPoints: number[], color: string): void {
    if (this.fallback) {
      this.fallback.fillBand(upperPoints, lowerPoints, color);
      return;
    }
    const len = Math.min(upperPoints.length, lowerPoints.length);
    if (len < 4) return;
    const [r, g, b, baseA] = parseCssColor(color);
    const a = baseA * this.globalAlpha;
    if (a <= 0) return;

    const segCount = Math.floor(len / 2) - 1;
    this.ensureCapacity(segCount * 6);

    for (let i = 0; i < len - 2; i += 2) {
      const x0 = upperPoints[i];
      const u0 = upperPoints[i + 1];
      const x1 = upperPoints[i + 2];
      const u1 = upperPoints[i + 3];
      const l0 = lowerPoints[i + 1];
      const l1 = lowerPoints[i + 3];

      // Quad strip split into two clean non-crossing triangles
      this.pushVertex(x0, u0, r, g, b, a);
      this.pushVertex(x1, u1, r, g, b, a);
      this.pushVertex(x1, l1, r, g, b, a);

      this.pushVertex(x0, u0, r, g, b, a);
      this.pushVertex(x1, l1, r, g, b, a);
      this.pushVertex(x0, l0, r, g, b, a);
    }
    this.scheduleFlush();
  }

  drawText(text: string, x: number, y: number, options?: TextDrawOptions): void {
    if (this.fallback) {
      this.fallback.drawText(text, x, y, options);
      return;
    }
    this.textBackend.drawText(text, x, y, options);
  }

  measureText(text: string, font?: string): number {
    if (this.fallback) {
      return this.fallback.measureText(text, font);
    }
    return this.textBackend.measureText(text, font);
  }

  drawImage(
    image: CanvasImageSource,
    x: number,
    y: number,
    w: number,
    h: number,
  ): void {
    if (this.fallback) {
      this.fallback.drawImage?.(image, x, y, w, h);
      return;
    }
    this.textBackend.drawImage?.(image, x, y, w, h);
  }

  drawCircle(
    x: number,
    y: number,
    radius: number,
    fillColor?: string,
    strokeColor?: string,
    lineWidth: number = 1,
  ): void {
    if (this.fallback) {
      this.fallback.drawCircle(x, y, radius, fillColor, strokeColor, lineWidth);
      return;
    }
    if (radius <= 0) return;

    const step = (Math.PI * 2) / CIRCLE_SEGMENTS;

    if (fillColor) {
      const [r, g, b, baseA] = parseCssColor(fillColor);
      const a = baseA * this.globalAlpha;
      if (a > 0) {
        this.ensureCapacity(CIRCLE_SEGMENTS * 3);
        for (let i = 0; i < CIRCLE_SEGMENTS; i++) {
          const a0 = i * step;
          const a1 = (i + 1) * step;
          this.pushVertex(x, y, r, g, b, a);
          this.pushVertex(x + Math.cos(a0) * radius, y + Math.sin(a0) * radius, r, g, b, a);
          this.pushVertex(x + Math.cos(a1) * radius, y + Math.sin(a1) * radius, r, g, b, a);
        }
      }
    }

    if (strokeColor) {
      const [r, g, b, baseA] = parseCssColor(strokeColor);
      const a = baseA * this.globalAlpha;
      if (a > 0) {
        const half = Math.max(0.5, lineWidth * 0.5);
        const rInner = Math.max(0, radius - half);
        const rOuter = radius + half;
        this.ensureCapacity(CIRCLE_SEGMENTS * 6);
        for (let i = 0; i < CIRCLE_SEGMENTS; i++) {
          const a0 = i * step;
          const a1 = (i + 1) * step;
          const c0 = Math.cos(a0);
          const s0 = Math.sin(a0);
          const c1 = Math.cos(a1);
          const s1 = Math.sin(a1);

          const ix0 = x + c0 * rInner;
          const iy0 = y + s0 * rInner;
          const ox0 = x + c0 * rOuter;
          const oy0 = y + s0 * rOuter;
          const ix1 = x + c1 * rInner;
          const iy1 = y + s1 * rInner;
          const ox1 = x + c1 * rOuter;
          const oy1 = y + s1 * rOuter;

          this.pushVertex(ix0, iy0, r, g, b, a);
          this.pushVertex(ox0, oy0, r, g, b, a);
          this.pushVertex(ox1, oy1, r, g, b, a);

          this.pushVertex(ix0, iy0, r, g, b, a);
          this.pushVertex(ox1, oy1, r, g, b, a);
          this.pushVertex(ix1, iy1, r, g, b, a);
        }
      }
    }

    this.scheduleFlush();
  }

  /**
   * Uploads and renders any queued triangle batch to the WebGL2 framebuffer.
   */
  flush(): void {
    const gl = this.gl;
    if (!gl || !this.program || !this.vao || !this.vbo || this.vertexCount === 0) {
      return;
    }

    gl.useProgram(this.program);
    gl.uniform2f(
      this.resolutionLoc,
      Math.max(1, this._width),
      Math.max(1, this._height),
    );
    gl.bindVertexArray(this.vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.vbo);
    gl.bufferData(
      gl.ARRAY_BUFFER,
      this.vertices.subarray(0, this.vertexCount * FLOATS_PER_VERTEX),
      gl.DYNAMIC_DRAW,
    );
    gl.drawArrays(gl.TRIANGLES, 0, this.vertexCount);
    gl.bindVertexArray(null);
    this.vertexCount = 0;
  }

  destroy(): void {
    this.flushScheduled = false;
    this.vertexCount = 0;
    const gl = this.gl;
    if (gl) {
      if (this.vbo) gl.deleteBuffer(this.vbo);
      if (this.vao) gl.deleteVertexArray(this.vao);
      if (this.program) gl.deleteProgram(this.program);
      if (this.instancedUnitVbo) gl.deleteBuffer(this.instancedUnitVbo);
      if (this.instancedRectVbo) gl.deleteBuffer(this.instancedRectVbo);
      if (this.instancedColorVbo) gl.deleteBuffer(this.instancedColorVbo);
      if (this.instancedVao) gl.deleteVertexArray(this.instancedVao);
      if (this.instancedProgram) gl.deleteProgram(this.instancedProgram);
    }
    this.vbo = null;
    this.vao = null;
    this.program = null;
    this.instancedUnitVbo = null;
    this.instancedRectVbo = null;
    this.instancedColorVbo = null;
    this.instancedVao = null;
    this.instancedProgram = null;
    this.instancedResolutionLoc = null;
    this.instancedGlobalAlphaLoc = null;
    this.instancedPaletteLoc = null;
    this.gl = null;
  }

  private scheduleFlush(): void {
    if (this.flushScheduled || !this.gl) return;
    this.flushScheduled = true;
    queueMicrotask(() => {
      this.flushScheduled = false;
      this.flush();
    });
  }

  private applyScissor(clip: ClipBox | null): void {
    const gl = this.gl;
    if (!gl) return;
    if (!clip) {
      gl.disable(gl.SCISSOR_TEST);
      return;
    }
    const targetH = Math.round(this._height * this._dpr);
    const sx = Math.round(clip[0] * this._dpr);
    const sw = Math.max(0, Math.round(clip[2] * this._dpr));
    const sh = Math.max(0, Math.round(clip[3] * this._dpr));
    const sy = Math.max(0, targetH - Math.round((clip[1] + clip[3]) * this._dpr));
    gl.enable(gl.SCISSOR_TEST);
    gl.scissor(sx, sy, sw, sh);
  }

  private ensureCapacity(additionalVertices: number): void {
    const neededFloats = (this.vertexCount + additionalVertices) * FLOATS_PER_VERTEX;
    if (neededFloats <= this.vertices.length) return;
    let nextCap = this.vertices.length * 2;
    while (nextCap < neededFloats) {
      nextCap *= 2;
    }
    const next = new Float32Array(nextCap);
    next.set(this.vertices.subarray(0, this.vertexCount * FLOATS_PER_VERTEX));
    this.vertices = next;
  }

  private pushVertex(
    x: number,
    y: number,
    r: number,
    g: number,
    b: number,
    a: number,
  ): void {
    const idx = this.vertexCount * FLOATS_PER_VERTEX;
    this.vertices[idx] = x;
    this.vertices[idx + 1] = y;
    this.vertices[idx + 2] = r;
    this.vertices[idx + 3] = g;
    this.vertices[idx + 4] = b;
    this.vertices[idx + 5] = a;
    this.vertexCount++;
  }

  private emitLineQuad(
    x1: number,
    y1: number,
    x2: number,
    y2: number,
    r: number,
    g: number,
    b: number,
    a: number,
    lineWidth: number,
  ): void {
    const dx = x2 - x1;
    const dy = y2 - y1;
    const len = Math.hypot(dx, dy);
    if (len < 1e-6) return;

    const halfW = Math.max(0.5, lineWidth) * 0.5;
    const nx = (-dy / len) * halfW;
    const ny = (dx / len) * halfW;

    this.ensureCapacity(6);
    this.pushVertex(x1 + nx, y1 + ny, r, g, b, a);
    this.pushVertex(x2 + nx, y2 + ny, r, g, b, a);
    this.pushVertex(x2 - nx, y2 - ny, r, g, b, a);

    this.pushVertex(x1 + nx, y1 + ny, r, g, b, a);
    this.pushVertex(x2 - nx, y2 - ny, r, g, b, a);
    this.pushVertex(x1 - nx, y1 - ny, r, g, b, a);
  }

  private emitSegmentWithDash(
    x1: number,
    y1: number,
    x2: number,
    y2: number,
    r: number,
    g: number,
    b: number,
    a: number,
    lineWidth: number,
    startOffset: number,
  ): number {
    if (this.lineDash.length === 0) {
      this.emitLineQuad(x1, y1, x2, y2, r, g, b, a, lineWidth);
      return startOffset;
    }

    const pattern =
      this.lineDash.length % 2 === 0
        ? this.lineDash
        : [...this.lineDash, ...this.lineDash];
    const totalPattern = pattern.reduce((acc, v) => acc + v, 0);
    if (totalPattern <= 0) {
      this.emitLineQuad(x1, y1, x2, y2, r, g, b, a, lineWidth);
      return startOffset;
    }

    const dx = x2 - x1;
    const dy = y2 - y1;
    const totalLen = Math.hypot(dx, dy);
    if (totalLen < 1e-6) return startOffset;

    const ux = dx / totalLen;
    const uy = dy / totalLen;

    let phase = startOffset % totalPattern;
    let patIdx = 0;
    while (patIdx < pattern.length - 1 && phase >= pattern[patIdx]) {
      phase -= pattern[patIdx];
      patIdx++;
    }

    let traveled = 0;
    while (traveled < totalLen) {
      const segLen = Math.max(0.001, pattern[patIdx] - phase);
      const step = Math.min(segLen, totalLen - traveled);
      const isDraw = patIdx % 2 === 0;
      if (isDraw && step > 0) {
        const sx1 = x1 + ux * traveled;
        const sy1 = y1 + uy * traveled;
        const sx2 = x1 + ux * (traveled + step);
        const sy2 = y1 + uy * (traveled + step);
        this.emitLineQuad(sx1, sy1, sx2, sy2, r, g, b, a, lineWidth);
      }
      traveled += step;
      phase = 0;
      patIdx = (patIdx + 1) % pattern.length;
    }

    return (startOffset + totalLen) % totalPattern;
  }
}

export function createRendererBackend(
  canvas: HTMLCanvasElement,
  kind: RendererBackendKind,
  textOverlayCanvas?: HTMLCanvasElement,
): IRendererBackend {
  if (kind === 'webgl2') {
    return new WebGL2Backend(canvas, textOverlayCanvas);
  }
  return createCanvasBackend(canvas);
}
