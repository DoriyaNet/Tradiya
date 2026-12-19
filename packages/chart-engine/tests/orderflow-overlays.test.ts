import { describe, it, expect } from 'vitest';
import {
  DEFAULT_ORDERFLOW_OVERLAY,
  DARK_THEME,
  type Bar,
  type LiquidationEvent,
  type LiquidationHeatmapMatrix,
  type LiquidationMapSnapshot,
  type OrderbookDepthSnapshot,
  type OrderbookHeatmapMatrix,
  type OrderflowOverlaySettings,
} from '@tradiya/shared';
import {
  Canvas2DBackend,
  ChartEngine,
  ColumnarBarStore,
  LIQUIDATION_HEATMAP_PALETTE,
  LiquidationEventsOverlay,
  LiquidationHeatmapOverlay,
  LiquidationProfileOverlay,
  ORDERBOOK_ASK_PALETTE,
  ORDERBOOK_AURORA_PALETTE,
  ORDERBOOK_BAR_ASK_PALETTE,
  ORDERBOOK_BAR_BID_PALETTE,
  ORDERBOOK_BID_PALETTE,
  OrderbookHeatmapOverlay,
  OrderbookWallsOverlay,
  PriceScale,
  TimeScale,
  WebGL2Backend,
  formatCompactUsd,
  timeToPlotX,
  type IRendererBackend,
  type ViewportBounds,
} from '../src/index';

interface MockNode {
  tagName: string;
  style: Record<string, string>;
  dataset: Record<string, string>;
  children: MockNode[];
  parentNode: MockNode | null;
  width: number;
  height: number;
  clientWidth: number;
  clientHeight: number;
  ownerDocument: MockDocument;
  readonly firstChild: MockNode | null;
  readonly lastChild: MockNode | null;
  appendChild(child: MockNode): MockNode;
  insertBefore(newNode: MockNode, refNode: MockNode | null): MockNode;
  removeChild(child: MockNode): MockNode;
  remove(): void;
  getBoundingClientRect(): { left: number; top: number; width: number; height: number };
  addEventListener(): void;
  removeEventListener(): void;
  getContext(id: string, opts?: unknown): unknown;
}

interface MockDocument {
  createElement(tag: string): MockNode;
}

function createMockElement(
  tagName: string,
  doc: MockDocument,
  width = 800,
  height = 500,
): MockNode {
  return {
    tagName: tagName.toUpperCase(),
    style: {},
    dataset: {},
    children: [],
    parentNode: null,
    width,
    height,
    clientWidth: width,
    clientHeight: height,
    ownerDocument: doc,
    get firstChild() {
      return this.children[0] ?? null;
    },
    get lastChild() {
      return this.children[this.children.length - 1] ?? null;
    },
    appendChild(child: MockNode) {
      if (child.parentNode) child.parentNode.removeChild(child);
      child.parentNode = this;
      this.children.push(child);
      return child;
    },
    insertBefore(newNode: MockNode, refNode: MockNode | null) {
      if (!refNode) return this.appendChild(newNode);
      if (newNode.parentNode) newNode.parentNode.removeChild(newNode);
      const idx = this.children.indexOf(refNode);
      newNode.parentNode = this;
      if (idx === -1) this.children.push(newNode);
      else this.children.splice(idx, 0, newNode);
      return newNode;
    },
    removeChild(child: MockNode) {
      const idx = this.children.indexOf(child);
      if (idx !== -1) {
        this.children.splice(idx, 1);
        child.parentNode = null;
      }
      return child;
    },
    remove() {
      if (this.parentNode) {
        this.parentNode.removeChild(this);
      }
    },
    getBoundingClientRect() {
      return { left: 0, top: 0, width: this.clientWidth, height: this.clientHeight };
    },
    addEventListener() {},
    removeEventListener() {},
    getContext() {
      return null;
    },
  };
}

function createMockContainer(width = 900, height = 540): HTMLElement {
  const doc: MockDocument = {
    createElement(tag: string) {
      return createMockElement(tag, doc, width, height);
    },
  };
  return createMockElement('div', doc, width, height) as unknown as HTMLElement;
}

function makeBars(count: number, startTime = 1700000000, stepSec = 900): Bar[] {
  const bars: Bar[] = new Array(count);
  let price = 60000;
  for (let i = 0; i < count; i++) {
    const open = price;
    const delta = Math.sin(i * 0.15) * 45 + (i % 2 === 0 ? 12 : -10);
    const close = Number((open + delta).toFixed(2));
    const high = Number((Math.max(open, close) + 25).toFixed(2));
    const low = Number((Math.min(open, close) - 25).toFixed(2));
    bars[i] = {
      time: startTime + i * stepSec,
      open,
      high,
      low,
      close,
      volume: 500 + (i % 100) * 10,
    };
    price = close;
  }
  return bars;
}

function createRecordingBackend(width = 900, height = 500): {
  backend: IRendererBackend;
  readonly rects: number;
  readonly lines: number;
  readonly circles: number;
  readonly texts: string[];
  readonly polylines: number;
  readonly batches: Array<{ count: number; palette: readonly string[] }>;
} {
  const state = {
    rects: 0,
    lines: 0,
    circles: 0,
    texts: [] as string[],
    polylines: 0,
    batches: [] as Array<{ count: number; palette: readonly string[] }>,
  };

  const backend: IRendererBackend = {
    width,
    height,
    dpr: 1,
    resize() {},
    clear() {},
    save() {},
    restore() {},
    clipRect() {},
    setLineDash() {},
    setGlobalAlpha() {},
    drawLine() {
      state.lines++;
    },
    drawLineSegments() {
      state.lines++;
    },
    drawRect() {
      state.rects++;
    },
    fillRect() {
      state.rects++;
    },
    fillColoredRectsBatch(_rects, _colorIndices, palette, count) {
      state.batches.push({ count, palette });
    },
    drawPolyLine() {
      state.polylines++;
    },
    fillArea() {},
    fillPolygon() {},
    fillBand() {},
    drawText(text) {
      state.texts.push(text);
    },
    measureText(text) {
      return text.length * 7;
    },
    drawCircle() {
      state.circles++;
    },
  };

  return {
    backend,
    get rects() {
      return state.rects;
    },
    get lines() {
      return state.lines;
    },
    get circles() {
      return state.circles;
    },
    get texts() {
      return state.texts;
    },
    get polylines() {
      return state.polylines;
    },
    get batches() {
      return state.batches;
    },
  };
}

describe('Orderflow palettes & coordinate helpers', () => {
  it('provides 256-entry rgba palettes parseable without hsl()', () => {
    for (const pal of [
      ORDERBOOK_AURORA_PALETTE,
      ORDERBOOK_BID_PALETTE,
      ORDERBOOK_ASK_PALETTE,
      ORDERBOOK_BAR_BID_PALETTE,
      ORDERBOOK_BAR_ASK_PALETTE,
      LIQUIDATION_HEATMAP_PALETTE,
    ]) {
      expect(pal).toHaveLength(256);
      for (const entry of pal) {
        expect(entry).toMatch(/^rgba\(\d+,\s*\d+,\s*\d+,\s*[\d.]+\)$/);
        expect(entry.includes('hsl')).toBe(false);
      }
    }
  });

  it('formats compact USD labels and maps timestamps across store bounds', () => {
    expect(formatCompactUsd(6_800_000)).toBe('$6.8M');
    expect(formatCompactUsd(420_000)).toBe('$420K');
    expect(formatCompactUsd(850)).toBe('$850');
    expect(formatCompactUsd(1_500_000_000)).toBe('$1.5B');

    const store = new ColumnarBarStore();
    store.setBars(makeBars(20, 1700000000, 900));
    const timeScale = new TimeScale(10, 5);
    timeScale.setBaseIndex(19);

    const x0 = timeToPlotX(1700000000, store, timeScale, '15m', 800);
    const x1 = timeToPlotX(1700000900, store, timeScale, '15m', 800);
    const xMid = timeToPlotX(1700000450, store, timeScale, '15m', 800);
    const xFuture = timeToPlotX(1700000000 + 20 * 900, store, timeScale, '15m', 800);

    expect(x1 - x0).toBeCloseTo(10, 6);
    expect(xMid).toBeCloseTo((x0 + x1) * 0.5, 6);
    expect(xFuture - timeToPlotX(1700000000 + 19 * 900, store, timeScale, '15m', 800)).toBeCloseTo(
      10,
      6,
    );
  });
});

describe('Batch rect rendering primitives', () => {
  it('Canvas2DBackend.fillColoredRectsBatch buckets rects by color index into single fill() per color', () => {
    const fillCalls: string[] = [];
    let rectCalls = 0;
    let beginPathCalls = 0;

    const mockCtx = {
      fillStyle: '',
      setTransform() {},
      beginPath() {
        beginPathCalls++;
      },
      rect() {
        rectCalls++;
      },
      fill() {
        fillCalls.push(String(this.fillStyle));
      },
    };

    const container = createMockContainer(400, 300);
    const canvas = container.ownerDocument!.createElement('canvas') as unknown as MockNode &
      HTMLCanvasElement;
    canvas.getContext = ((id: string) => (id === '2d' ? mockCtx : null)) as never;

    const backend = new Canvas2DBackend(canvas);
    backend.resize(400, 300, 1);

    // 6 rects across 3 distinct color indices: [0, 2, 0, 5, 2, 0]
    const rects = new Float32Array([
      10, 10, 20, 10,
      30, 10, 20, 10,
      50, 10, 20, 10,
      70, 10, 20, 10,
      90, 10, 20, 10,
      110, 10, 20, 10,
    ]);
    const colorIndices = new Uint8Array([0, 2, 0, 5, 2, 0]);

    backend.fillColoredRectsBatch(rects, colorIndices, ORDERBOOK_BID_PALETTE, 6);

    expect(beginPathCalls).toBe(3);
    expect(fillCalls).toEqual([
      ORDERBOOK_BID_PALETTE[0],
      ORDERBOOK_BID_PALETTE[2],
      ORDERBOOK_BID_PALETTE[5],
    ]);
    expect(rectCalls).toBe(6);

    // Guard count <= 0
    backend.fillColoredRectsBatch(rects, colorIndices, ORDERBOOK_BID_PALETTE, 0);
    expect(fillCalls).toHaveLength(3);
  });

  it('WebGL2Backend.fillColoredRectsBatch flushes prior triangles first and draws instanced when supported', () => {
    const callLog: string[] = [];
    let drawArraysCount = 0;
    let instancedDrawCount = 0;
    let lastInstancedCount = 0;
    let deletedResources = 0;
    let uploadedAlpha = -1;
    let uploadedPaletteLen = 0;

    const mockGl = {
      VERTEX_SHADER: 0x8b31,
      FRAGMENT_SHADER: 0x8b30,
      COMPILE_STATUS: 0x8b81,
      LINK_STATUS: 0x8b82,
      ARRAY_BUFFER: 0x8892,
      DYNAMIC_DRAW: 0x88e8,
      STATIC_DRAW: 0x88e4,
      FLOAT: 0x1406,
      UNSIGNED_BYTE: 0x1401,
      BLEND: 0x0be2,
      SRC_ALPHA: 0x0302,
      ONE_MINUS_SRC_ALPHA: 0x0303,
      ONE: 1,
      COLOR_BUFFER_BIT: 0x4000,
      SCISSOR_TEST: 0x0c11,
      TRIANGLES: 0x0004,
      TRIANGLE_STRIP: 0x0005,
      createShader: () => ({}),
      shaderSource: () => {},
      compileShader: () => {},
      getShaderParameter: () => true,
      deleteShader: () => {},
      createProgram: () => ({}),
      attachShader: () => {},
      linkProgram: () => {},
      getProgramParameter: () => true,
      deleteProgram: () => {
        deletedResources++;
      },
      getAttribLocation: (_p: unknown, name: string) => {
        if (name === 'a_pos' || name === 'a_unitPos') return 0;
        if (name === 'a_color' || name === 'a_rect') return 1;
        return 2;
      },
      getUniformLocation: () => ({}),
      createVertexArray: () => ({}),
      bindVertexArray: () => {},
      deleteVertexArray: () => {
        deletedResources++;
      },
      createBuffer: () => ({}),
      bindBuffer: () => {},
      bufferData: () => {},
      deleteBuffer: () => {
        deletedResources++;
      },
      enableVertexAttribArray: () => {},
      vertexAttribPointer: () => {},
      vertexAttribDivisor: () => {},
      enable: () => {},
      disable: () => {},
      blendFuncSeparate: () => {},
      viewport: () => {},
      clearColor: () => {},
      clear: () => {},
      scissor: () => {},
      useProgram: () => {},
      uniform2f: () => {},
      uniform1f: (_loc: unknown, v: number) => {
        uploadedAlpha = v;
      },
      uniform4fv: (_loc: unknown, v: Float32Array) => {
        uploadedPaletteLen = v.length;
      },
      drawArrays: () => {
        drawArraysCount++;
        callLog.push('drawArrays');
      },
      drawArraysInstanced: (mode: number, first: number, count: number, instanceCount: number) => {
        expect(mode).toBe(0x0005);
        expect(first).toBe(0);
        expect(count).toBe(4);
        instancedDrawCount++;
        lastInstancedCount = instanceCount;
        callLog.push('drawArraysInstanced');
      },
    };

    const container = createMockContainer(800, 400);
    const glCanvas = container.ownerDocument!.createElement('canvas') as unknown as MockNode &
      HTMLCanvasElement;
    glCanvas.getContext = ((id: string) => (id === 'webgl2' ? mockGl : null)) as never;
    const textCanvas = container.ownerDocument!.createElement('canvas') as unknown as HTMLCanvasElement;

    const backend = new WebGL2Backend(glCanvas, textCanvas);
    expect(backend.isWebGL2Active).toBe(true);
    backend.resize(800, 400, 1);

    // Queue a regular triangle rect BEFORE the instanced batch
    backend.fillRect(0, 0, 50, 50, '#112233');
    backend.setGlobalAlpha(0.6);

    const rects = new Float32Array([10, 20, 30, 40, 50, 60, 20, 20, 80, 90, 15, 10]);
    const colorIndices = new Uint8Array([10, 100, 250]);
    backend.fillColoredRectsBatch(rects, colorIndices, ORDERBOOK_BID_PALETTE, 3);

    expect(drawArraysCount).toBe(1);
    expect(instancedDrawCount).toBe(1);
    expect(lastInstancedCount).toBe(3);
    expect(callLog).toEqual(['drawArrays', 'drawArraysInstanced']);
    expect(uploadedAlpha).toBeCloseTo(0.6, 5);
    expect(uploadedPaletteLen).toBe(256 * 4);

    backend.destroy();
    expect(deletedResources).toBeGreaterThanOrEqual(7);
  });

  it('WebGL2Backend.fillColoredRectsBatch falls back to triangle batch when drawArraysInstanced is absent', () => {
    const drawCalls: number[] = [];
    const mockGl = {
      VERTEX_SHADER: 0x8b31,
      FRAGMENT_SHADER: 0x8b30,
      COMPILE_STATUS: 0x8b81,
      LINK_STATUS: 0x8b82,
      ARRAY_BUFFER: 0x8892,
      DYNAMIC_DRAW: 0x88e8,
      FLOAT: 0x1406,
      BLEND: 0x0be2,
      SRC_ALPHA: 0x0302,
      ONE_MINUS_SRC_ALPHA: 0x0303,
      ONE: 1,
      COLOR_BUFFER_BIT: 0x4000,
      SCISSOR_TEST: 0x0c11,
      TRIANGLES: 0x0004,
      createShader: () => ({}),
      shaderSource: () => {},
      compileShader: () => {},
      getShaderParameter: () => true,
      deleteShader: () => {},
      createProgram: () => ({}),
      attachShader: () => {},
      linkProgram: () => {},
      getProgramParameter: () => true,
      deleteProgram: () => {},
      getAttribLocation: (_p: unknown, name: string) => (name === 'a_pos' ? 0 : 1),
      getUniformLocation: () => ({}),
      createVertexArray: () => ({}),
      bindVertexArray: () => {},
      deleteVertexArray: () => {},
      createBuffer: () => ({}),
      bindBuffer: () => {},
      bufferData: () => {},
      deleteBuffer: () => {},
      enableVertexAttribArray: () => {},
      vertexAttribPointer: () => {},
      enable: () => {},
      disable: () => {},
      blendFuncSeparate: () => {},
      viewport: () => {},
      clearColor: () => {},
      clear: () => {},
      scissor: () => {},
      useProgram: () => {},
      uniform2f: () => {},
      drawArrays: (_mode: number, _first: number, count: number) => {
        drawCalls.push(count);
      },
    };

    const container = createMockContainer(800, 400);
    const glCanvas = container.ownerDocument!.createElement('canvas') as unknown as MockNode &
      HTMLCanvasElement;
    glCanvas.getContext = ((id: string) => (id === 'webgl2' ? mockGl : null)) as never;
    const textCanvas = container.ownerDocument!.createElement('canvas') as unknown as HTMLCanvasElement;

    const backend = new WebGL2Backend(glCanvas, textCanvas);
    backend.resize(800, 400, 1);

    const rects = new Float32Array([10, 10, 20, 20, 40, 40, 15, 15]);
    const colorIndices = new Uint8Array([50, 200]);
    backend.fillColoredRectsBatch(rects, colorIndices, ORDERBOOK_ASK_PALETTE, 2);
    backend.flush();

    expect(drawCalls).toEqual([12]); // 2 rects * 6 vertices
  });
});

describe('Orderflow 5 Overlays & ChartEngine Integration', () => {
  const settings: OrderflowOverlaySettings = {
    ...DEFAULT_ORDERFLOW_OVERLAY,
    showOrderbookHeatmap: true,
    showLiquidationHeatmap: true,
    showLiquidationMap: true,
    showOrderbookWalls: true,
    showLiquidationEvents: true,
    minUsdThreshold: 50_000,
    heatmapOpacity: 0.7,
  };

  it('renders all 5 overlays and performs accurate lookupAt queries', () => {
    const store = new ColumnarBarStore();
    const startTime = 1700000000;
    const bars = makeBars(30, startTime, 900);
    store.setBars(bars);

    const timeScale = new TimeScale(18, 4);
    timeScale.setBaseIndex(29);
    const priceScale = new PriceScale();
    priceScale.setManualRange(59000, 61000);

    const obMatrix: OrderbookHeatmapMatrix = {
      symbol: 'BTCUSDT',
      marketType: 'perp',
      exchanges: ['binance'],
      interval: '15m',
      from: startTime,
      to: startTime + 900,
      priceMin: 59500,
      priceMax: 60500,
      priceStep: 50,
      binCount: 20,
      p95Usd: 1_000_000,
      maxUsd: 2_000_000,
      columns: [
        {
          time: startTime + 5 * 900,
          bids: [
            [4, 450_000],
            [5, 10_000], // below threshold
          ],
          asks: [[12, 850_000]],
        },
      ],
    };

    const liqMatrix: LiquidationHeatmapMatrix = {
      symbol: 'BTCUSDT',
      window: '24h',
      exchanges: ['binance', 'bybit'],
      interval: '15m',
      from: startTime,
      to: startTime + 900,
      priceMin: 59500,
      priceMax: 60500,
      priceStep: 50,
      binCount: 20,
      p95Usd: 1_200_000,
      maxUsd: 2_400_000,
      columns: [
        {
          time: startTime + 5 * 900,
          longCells: [[6, 300_000]],
          shortCells: [[6, 200_000]],
        },
      ],
    };

    const liqMap: LiquidationMapSnapshot = {
      symbol: 'BTCUSDT',
      window: '24h',
      exchanges: ['binance'],
      currentPrice: 60000,
      timestamp: startTime,
      priceStep: 100,
      totalLongUsd: 12_000_000,
      totalShortUsd: 9_000_000,
      buckets: [
        {
          price: 59700,
          longUsd: 4_000_000,
          shortUsd: 0,
          longByLeverage: { x5: 500_000, x10: 1_000_000, x25: 1_000_000, x50: 1_000_000, x100: 500_000 },
          shortByLeverage: { x5: 0, x10: 0, x25: 0, x50: 0, x100: 0 },
          cumLongUsd: 4_000_000,
          cumShortUsd: 0,
        },
        {
          price: 60300,
          longUsd: 0,
          shortUsd: 3_500_000,
          longByLeverage: { x5: 0, x10: 0, x25: 0, x50: 0, x100: 0 },
          shortByLeverage: { x5: 500_000, x10: 1_000_000, x25: 1_000_000, x50: 500_000, x100: 500_000 },
          cumLongUsd: 4_000_000,
          cumShortUsd: 3_500_000,
        },
      ],
    };

    const depthSnapshot: OrderbookDepthSnapshot = {
      symbol: 'BTCUSDT',
      marketType: 'perp',
      exchanges: ['binance'],
      midPrice: 60000,
      timestamp: startTime,
      bands: [{ pct: 1, bidUsd: 12_000_000, askUsd: 8_000_000, imbalance: 0.2 }],
      byExchange: [],
      walls: [
        {
          id: 'w1',
          price: 59800,
          side: 'bid',
          usd: 6_800_000,
          exchange: 'binance',
          persistenceSec: 120,
          distancePct: -0.33,
          updatedAt: startTime,
        },
        {
          id: 'w2',
          price: 60400,
          side: 'ask',
          usd: 25_000, // filtered out by threshold
          exchange: 'okx',
          persistenceSec: 30,
          distancePct: 0.66,
          updatedAt: startTime,
        },
      ],
    };

    const liqEvents: LiquidationEvent[] = [
      {
        id: 'ev1',
        symbol: 'BTCUSDT',
        exchange: 'binance',
        side: 'long',
        price: 59900,
        usd: 2_500_000,
        time: startTime + 10 * 900,
      },
      {
        id: 'ev2',
        symbol: 'BTCUSDT',
        exchange: 'bybit',
        side: 'short',
        price: 60150,
        usd: 15_000, // filtered out by threshold
        time: startTime + 12 * 900,
      },
    ];

    const rec = createRecordingBackend(900, 500);
    const obOverlay = new OrderbookHeatmapOverlay();
    const liqHmOverlay = new LiquidationHeatmapOverlay();
    const profileOverlay = new LiquidationProfileOverlay();
    const wallsOverlay = new OrderbookWallsOverlay();
    const eventsOverlay = new LiquidationEventsOverlay();

    obOverlay.render(rec.backend, obMatrix, store, timeScale, priceScale, '15m', {
      ...settings,
      orderbookPalette: 'split',
    });
    expect(rec.batches).toHaveLength(2); // bids batch + asks batch
    expect(rec.batches[0].count).toBe(1); // 1 bid passed minUsdThreshold
    expect(rec.batches[1].count).toBe(1); // 1 ask passed

    const auroraRec = createRecordingBackend(900, 500);
    obOverlay.render(auroraRec.backend, obMatrix, store, timeScale, priceScale, '15m', {
      ...settings,
      orderbookPalette: 'aurora',
    });
    expect(auroraRec.batches).toHaveLength(1);
    expect(auroraRec.batches[0].palette).toBe(ORDERBOOK_AURORA_PALETTE);
    expect(auroraRec.batches[0].count).toBe(2);

    expect(obOverlay.lookupAt(startTime + 5 * 900 + 100, 59710, obMatrix)).toEqual({
      bidUsd: 450_000,
      askUsd: undefined,
      priceBin: 59700,
    });
    expect(obOverlay.lookupAt(startTime + 5 * 900, 60110, obMatrix)).toEqual({
      bidUsd: undefined,
      askUsd: 850_000,
      priceBin: 60100,
    });
    expect(obOverlay.lookupAt(startTime, 60000, obMatrix)).toBeNull();

    liqHmOverlay.render(rec.backend, liqMatrix, store, timeScale, priceScale, '15m', settings);
    expect(rec.batches).toHaveLength(3);
    expect(rec.batches[2].count).toBe(1); // combined long + short cell in bin 6
    expect(liqHmOverlay.lookupAt(startTime + 5 * 900, 59810, liqMatrix)).toEqual({
      longLiqUsd: 300_000,
      shortLiqUsd: 200_000,
      priceBin: 59800,
    });

    profileOverlay.render(rec.backend, priceScale, DARK_THEME, liqMap);
    expect(rec.rects).toBeGreaterThan(0);
    expect(rec.polylines).toBeGreaterThanOrEqual(1);
    expect(rec.texts.some((t) => t.includes('24h'))).toBe(true);

    wallsOverlay.render(rec.backend, priceScale, DARK_THEME, depthSnapshot, settings.minUsdThreshold);
    expect(rec.lines).toBe(1); // right-edge depth profile guide divider
    expect(rec.rects).toBeGreaterThan(0); // depth profile bars + badge box
    expect(rec.texts.some((t) => t.includes('$6.8M'))).toBe(true);
    expect(rec.texts.some((t) => t.includes('$25K'))).toBe(false);
    expect(rec.texts.some((t) => t.includes('当前盘口') || t.includes('Depth'))).toBe(true);

    eventsOverlay.render(
      rec.backend,
      store,
      timeScale,
      priceScale,
      '15m',
      DARK_THEME,
      liqEvents,
      settings.minUsdThreshold,
    );
    expect(rec.circles).toBe(1); // only ev1 passes threshold
    expect(rec.texts.some((t) => t.includes('$2.5M'))).toBe(true);
  });

  it('supports ChartEngine orderflow setters, column append, viewport bounds, and crosshair hover info', async () => {
    const viewportEmissions: ViewportBounds[] = [];
    let lastCrosshairOrderflow: unknown = undefined;

    const container = createMockContainer(900, 540);
    const engine = new ChartEngine(container, {
      interval: '15m',
      onViewportBoundsChange: (bounds) => {
        viewportEmissions.push(bounds);
      },
      onCrosshairMove: (ev) => {
        lastCrosshairOrderflow = ev.orderflowHover;
      },
    });

    const startTime = 1700000000;
    engine.setBars(makeBars(50, startTime, 900));

    // Allow scheduled full render to execute & update price scale + emit viewport bounds
    await new Promise((resolve) => setTimeout(resolve, 25));

    const bounds = engine.getViewportBounds();
    expect(bounds).not.toBeNull();
    expect(bounds!.to).toBeGreaterThan(bounds!.from);
    expect(bounds!.priceMax).toBeGreaterThan(bounds!.priceMin);
    expect(viewportEmissions.length).toBe(1);

    // Calling notifyVisibleRangeChange without moving should deduplicate
    engine.notifyVisibleRangeChange();
    expect(viewportEmissions.length).toBe(1);

    engine.setOrderflowOverlaySettings({
      ...DEFAULT_ORDERFLOW_OVERLAY,
      showOrderbookHeatmap: true,
      showLiquidationHeatmap: true,
      showLiquidationMap: true,
      showOrderbookWalls: true,
      showLiquidationEvents: true,
      minUsdThreshold: 50_000,
    });

    const priceMin = bounds!.priceMin;
    const priceStep = Math.max(1, (bounds!.priceMax - bounds!.priceMin) / 20);
    const targetColTime = startTime + 45 * 900;

    engine.appendOrderbookHeatmapColumn(
      {
        time: targetColTime,
        bids: [[5, 900_000]],
        asks: [[15, 1_200_000]],
      },
      { priceMin, priceStep, binCount: 20 },
    );

    // Upsert same timestamp replaces column cleanly, and newer timestamp appends
    engine.appendOrderbookHeatmapColumn(
      {
        time: targetColTime,
        bids: [[5, 950_000]],
        asks: [[15, 1_200_000]],
      },
      { priceMin, priceStep, binCount: 20 },
    );

    engine.appendLiquidationHeatmapColumn(
      {
        time: targetColTime,
        longCells: [[5, 400_000]],
        shortCells: [[5, 150_000]],
      },
      { priceMin, priceStep, binCount: 20 },
    );

    engine.appendLiquidationEvent({
      id: 'liq_1',
      symbol: 'BTCUSDT',
      exchange: 'binance',
      side: 'long',
      price: priceMin + 5 * priceStep,
      usd: 500_000,
      time: targetColTime,
    });

    await new Promise((resolve) => setTimeout(resolve, 25));

    // Move crosshair directly onto bar 45 and bin 5 price
    const mainPane = engine.getPaneRects()[0];
    const plotWidth = 900 - 74; // containerWidth - PRICE_AXIS_WIDTH
    const targetX = engine.timeScale.indexToX(45, plotWidth);
    const targetPrice = priceMin + 5.5 * priceStep;
    // Compute Y via linear ratio inside main pane bounds
    const currentBounds = engine.getViewportBounds()!;
    const normY =
      (currentBounds.priceMax - targetPrice) /
      Math.max(1e-6, currentBounds.priceMax - currentBounds.priceMin);
    const targetY = normY * mainPane.height;

    engine.setCrosshair(targetX, targetY, 'main');
    expect(lastCrosshairOrderflow).toEqual({
      bidUsd: 950_000,
      askUsd: undefined,
      longLiqUsd: 400_000,
      shortLiqUsd: 150_000,
      priceBin: priceMin + 5 * priceStep,
    });

    engine.clearOrderflowData();
    engine.setCrosshair(targetX, targetY, 'main');
    expect(lastCrosshairOrderflow).toBeNull();

    engine.destroy();
  });

  it('Performance Benchmark: renders 50,000 bars + 300x150 (45,000-cell) heatmap under 16ms avg per frame', () => {
    const store = new ColumnarBarStore();
    const barCount = 50_000;
    const startTime = 1650000000;
    store.setBars(makeBars(barCount, startTime, 900));

    const timeScale = new TimeScale(4, 5);
    timeScale.setBaseIndex(barCount - 1);
    const priceScale = new PriceScale();
    const mm = store.getRangeMinMax(barCount - 350, barCount - 1)!;
    priceScale.updateAutoRange(mm.min, mm.max);

    const colCount = 300;
    const binCount = 150;
    const priceMin = mm.min;
    const priceStep = Math.max(0.5, (mm.max - mm.min) / binCount);
    const columns: OrderbookHeatmapMatrix['columns'] = new Array(colCount);

    for (let c = 0; c < colCount; c++) {
      const colTime = startTime + (barCount - colCount + c) * 900;
      const bids: [number, number][] = new Array(75);
      const asks: [number, number][] = new Array(75);
      for (let b = 0; b < 75; b++) {
        bids[b] = [b, 100_000 + ((c * 17 + b * 31) % 900_000)];
        asks[b] = [75 + b, 100_000 + ((c * 19 + b * 29) % 900_000)];
      }
      columns[c] = { time: colTime, bids, asks };
    }

    const matrix: OrderbookHeatmapMatrix = {
      symbol: 'BTCUSDT',
      marketType: 'perp',
      exchanges: ['binance'],
      interval: '15m',
      from: columns[0].time,
      to: columns[colCount - 1].time,
      priceMin,
      priceMax: priceMin + binCount * priceStep,
      priceStep,
      binCount,
      p95Usd: 900_000,
      maxUsd: 1_000_000,
      columns,
    };

    const rec = createRecordingBackend(1280, 720);
    const overlay = new OrderbookHeatmapOverlay();

    // Warmup
    overlay.render(rec.backend, matrix, store, timeScale, priceScale, '15m', settings);

    const frames = 20;
    const t0 = performance.now();
    for (let f = 0; f < frames; f++) {
      overlay.render(rec.backend, matrix, store, timeScale, priceScale, '15m', settings);
    }
    const elapsedMs = performance.now() - t0;
    const avgFrameMs = elapsedMs / frames;

    const totalEmitted = rec.batches.reduce((sum, b) => sum + b.count, 0);
    expect(totalEmitted).toBeGreaterThan(20_000);
    expect(avgFrameMs).toBeLessThan(16);
  });

  it('OrderbookWallsOverlay renders live bids/asks depth profile and avoids colliding badges', () => {
    const priceScale = new PriceScale();
    priceScale.setManualRange(59000, 61000);
    const wallsOverlay = new OrderbookWallsOverlay();
    const rec = createRecordingBackend(900, 500);

    const snapshot: OrderbookDepthSnapshot = {
      symbol: 'BTCUSDT',
      marketType: 'perp',
      exchanges: ['binance'],
      midPrice: 60000,
      priceStep: 50,
      timestamp: 1700000000,
      bands: [],
      byExchange: [],
      bids: [
        [59900, 2_000_000],
        [59800, 5_000_000],
      ],
      asks: [
        [60100, 3_000_000],
        [60200, 6_000_000],
      ],
      walls: [
        // Two walls very close in price (< 22px apart) -> only the larger one should emit a badge
        {
          id: 'w-a1',
          price: 60200,
          side: 'ask',
          usd: 12_000_000,
          exchange: 'binance',
          persistenceSec: 600,
          distancePct: 0.33,
          updatedAt: 1700000000,
        },
        {
          id: 'w-a2',
          price: 60210,
          side: 'ask',
          usd: 9_000_000,
          exchange: 'okx',
          persistenceSec: 600,
          distancePct: 0.35,
          updatedAt: 1700000000,
        },
        // Farther bid wall -> should emit cleanly
        {
          id: 'w-b1',
          price: 59500,
          side: 'bid',
          usd: 15_000_000,
          exchange: 'binance',
          persistenceSec: 600,
          distancePct: -0.83,
          updatedAt: 1700000000,
        },
      ],
    };

    const store = new ColumnarBarStore();
    store.setBars(makeBars(20, 1700000000, 900));
    const timeScale = new TimeScale(18, 4);
    timeScale.setBaseIndex(19);

    wallsOverlay.render(rec.backend, priceScale, DARK_THEME, snapshot, 50_000, undefined, {
      store,
      timeScale,
      chartInterval: '15m',
      renderMode: 'heatmap',
      showBids: true,
      showAsks: true,
      palette: 'aurora',
      locale: 'en-US',
    });

    expect(rec.lines).toBe(1);
    expect(rec.texts).toContain('Depth');
    expect(rec.texts).toContain('Ask $12M');
    expect(rec.texts).not.toContain('Ask $9M');
    expect(rec.texts).toContain('Bid $15M');
  });

  it('ChartEngine exposes zoomPrice, zoomTime, and isMainAutoScale helpers', async () => {
    const container = createMockContainer(900, 540);
    const engine = new ChartEngine(container, {
      interval: '15m',
      theme: DARK_THEME,
      rendererBackend: 'canvas2d',
    });
    engine.setBars(makeBars(60, 1700000000, 900));
    await new Promise((resolve) => setTimeout(resolve, 25));

    expect(engine.isMainAutoScale()).toBe(true);
    const beforeSpacing = engine.timeScale.barSpacing;
    engine.zoomTime(1.25);
    expect(engine.timeScale.barSpacing).toBeGreaterThan(beforeSpacing);

    engine.zoomPrice(1.25);
    expect(engine.isMainAutoScale()).toBe(false);

    engine.resetChartView();
    expect(engine.isMainAutoScale()).toBe(true);
    engine.destroy();
  });

  it('ChartEngine isolates malformed orderflow payloads without breaking candlestick or indicator rendering', async () => {
    const container = createMockContainer(900, 540);
    const engine = new ChartEngine(container, {
      interval: '15m',
      theme: DARK_THEME,
      rendererBackend: 'canvas2d',
    });

    const bars = makeBars(40, 1700000000, 900);
    engine.setBars(bars);
    engine.setIndicators([
      {
        id: 'ma_20',
        name: 'MA',
        type: 'MA',
        pane: 'main',
        visible: true,
        params: { period: 20 },
        colors: { ma: '#2962FF' },
      },
    ]);

    engine.setOrderflowOverlaySettings({
      ...DEFAULT_ORDERFLOW_OVERLAY,
      showOrderbookHeatmap: true,
      showLiquidationHeatmap: true,
      showLiquidationMap: true,
      showOrderbookWalls: true,
      showLiquidationEvents: true,
    });

    // Inject malformed / unwrapped objects simulating unexpected runtime shapes
    engine.setOrderbookHeatmap({ ok: true, data: {} } as unknown as OrderbookHeatmapMatrix);
    engine.setLiquidationHeatmap({ ok: true, data: {} } as unknown as LiquidationHeatmapMatrix);
    engine.setLiquidationMap({ ok: true, data: {} } as unknown as LiquidationMapSnapshot);
    engine.setOrderbookDepth({ ok: true, data: {} } as unknown as OrderbookDepthSnapshot);
    engine.setLiquidationEvents({ ok: true, data: {} } as unknown as LiquidationEvent[]);

    await new Promise((resolve) => setTimeout(resolve, 25));

    // ChartEngine remains responsive and bounds/bars stay intact
    const bounds = engine.getViewportBounds();
    expect(bounds).not.toBeNull();
    expect(engine.store.length).toBe(40);
    expect(engine.getIndicatorValuesAt(39)).toHaveLength(1);

    engine.destroy();
  });
});
