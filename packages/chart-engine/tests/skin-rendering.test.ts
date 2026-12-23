import { describe, expect, it } from 'vitest';
import {
  DARK_THEME,
  DEFAULT_ORDERFLOW_OVERLAY,
  getThemeTokens,
  type AlertRule,
  type Bar,
  type LiquidationHeatmapMatrix,
  type OrderbookHeatmapMatrix,
  type OrderflowOverlaySettings,
  type PaperOrder,
  type PaperPosition,
  type SkinChartRuntime,
} from '@tradiya/shared';
import {
  Canvas2DBackend,
  ChartEngine,
  ColumnarBarStore,
  CrosshairRenderer,
  GridRenderer,
  LIQUIDATION_HEATMAP_PALETTE,
  LIQUIDATION_VIRIDIS_PALETTE,
  LiquidationHeatmapOverlay,
  NullRendererBackend,
  ORDERBOOK_ASK_PALETTE,
  ORDERBOOK_AURORA_PALETTE,
  ORDERBOOK_BAR_ASK_PALETTE,
  ORDERBOOK_BAR_BID_PALETTE,
  ORDERBOOK_BID_PALETTE,
  OrderbookHeatmapOverlay,
  PriceScale,
  SeriesRenderer,
  TimeScale,
  TradingOverlay,
  WebGL2Backend,
  buildPaletteLut,
  type IRendererBackend,
} from '../src/index';

interface DrawImageCall {
  image: CanvasImageSource;
  x: number;
  y: number;
  w: number;
  h: number;
}

interface RecordingBackend {
  backend: IRendererBackend;
  drawImages: DrawImageCall[];
  lines: Array<{
    x1: number;
    y1: number;
    x2: number;
    y2: number;
    color: string;
    lineWidth?: number;
    dash?: number[];
  }>;
  lineSegments: Array<{ segments: number[]; color: string; lineWidth?: number }>;
  drawRects: Array<{
    x: number;
    y: number;
    w: number;
    h: number;
    color: string;
    lineWidth?: number;
  }>;
  fillRects: Array<{ x: number; y: number; w: number; h: number; color: string; alpha?: number }>;
  circles: Array<{ x: number; y: number; radius: number; fillColor?: string }>;
  texts: Array<{
    text: string;
    x: number;
    y: number;
    color?: string;
    font?: string;
    align?: CanvasTextAlign;
    baseline?: CanvasTextBaseline;
  }>;
  drawOps: Array<{ kind: 'fillRect' | 'drawRect'; color: string }>;
  alphas: number[];
  batches: Array<{ count: number; palette: readonly string[] }>;
}

function createRecordingBackend(width = 800, height = 400): RecordingBackend {
  const rec: RecordingBackend = {
    backend: null as unknown as IRendererBackend,
    drawImages: [],
    lines: [],
    lineSegments: [],
    drawRects: [],
    fillRects: [],
    circles: [],
    texts: [],
    drawOps: [],
    alphas: [],
    batches: [],
  };

  let curDash: number[] = [];
  let curAlpha = 1;
  const stateStack: Array<{ dash: number[]; alpha: number }> = [];

  rec.backend = {
    width,
    height,
    dpr: 1,
    resize() {},
    clear() {},
    save() {
      stateStack.push({ dash: [...curDash], alpha: curAlpha });
    },
    restore() {
      const prev = stateStack.pop();
      if (prev) {
        curDash = prev.dash;
        curAlpha = prev.alpha;
      }
    },
    clipRect() {},
    setLineDash(segments) {
      curDash = [...segments];
    },
    setGlobalAlpha(alpha) {
      curAlpha = alpha;
      rec.alphas.push(alpha);
    },
    drawLine(x1, y1, x2, y2, color, lineWidth) {
      rec.lines.push({ x1, y1, x2, y2, color, lineWidth, dash: [...curDash] });
    },
    drawLineSegments(segments, color, lineWidth) {
      rec.lineSegments.push({ segments: [...segments], color, lineWidth });
    },
    drawRect(x, y, w, h, color, lineWidth) {
      rec.drawRects.push({ x, y, w, h, color, lineWidth });
      rec.drawOps.push({ kind: 'drawRect', color });
    },
    fillRect(x, y, w, h, color) {
      rec.fillRects.push({ x, y, w, h, color, alpha: curAlpha });
      rec.drawOps.push({ kind: 'fillRect', color });
    },
    fillColoredRectsBatch(_rects, _indices, palette, count) {
      rec.batches.push({ count, palette });
    },
    drawPolyLine() {},
    fillArea() {},
    fillPolygon() {},
    fillBand() {},
    drawText(text, x, y, opts) {
      rec.texts.push({
        text,
        x,
        y,
        color: opts?.color,
        font: opts?.font,
        align: opts?.align,
        baseline: opts?.baseline,
      });
    },
    measureText(text) {
      return text.length * 7;
    },
    drawCircle(x, y, radius, fillColor) {
      rec.circles.push({ x, y, radius, fillColor });
    },
    drawImage(image, x, y, w, h) {
      rec.drawImages.push({ image, x, y, w, h });
    },
  };

  return rec;
}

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
  getContext(): unknown;
}

interface MockDocument {
  createElement(tag: string): MockNode;
}

function createMockElement(
  tagName: string,
  doc: MockDocument,
  width = 800,
  height = 500,
  contextFactory?: () => unknown,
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
    appendChild(child) {
      if (child.parentNode) child.parentNode.removeChild(child);
      child.parentNode = this;
      this.children.push(child);
      return child;
    },
    insertBefore(newNode, refNode) {
      if (!refNode) return this.appendChild(newNode);
      if (newNode.parentNode) newNode.parentNode.removeChild(newNode);
      const idx = this.children.indexOf(refNode);
      newNode.parentNode = this;
      if (idx === -1) this.children.push(newNode);
      else this.children.splice(idx, 0, newNode);
      return newNode;
    },
    removeChild(child) {
      const idx = this.children.indexOf(child);
      if (idx !== -1) {
        this.children.splice(idx, 1);
        child.parentNode = null;
      }
      return child;
    },
    remove() {
      if (this.parentNode) this.parentNode.removeChild(this);
    },
    getBoundingClientRect() {
      return { left: 0, top: 0, width: this.clientWidth, height: this.clientHeight };
    },
    addEventListener() {},
    removeEventListener() {},
    getContext() {
      return contextFactory ? contextFactory() : null;
    },
  };
}

function createMockContainer(
  width = 800,
  height = 500,
  canvasRec?: RecordingBackend,
): HTMLElement {
  const doc: MockDocument = {
    createElement(tag: string) {
      if (tag === 'canvas' && canvasRec) {
        const alphaStack: number[] = [];
        const ctx = {
          fillStyle: '',
          strokeStyle: '',
          lineWidth: 1,
          globalAlpha: 1,
          font: '',
          textAlign: 'left',
          textBaseline: 'alphabetic',
          setTransform() {},
          clearRect() {},
          fillRect(x: number, y: number, w: number, h: number) {
            canvasRec.fillRects.push({ x, y, w, h, color: ctx.fillStyle, alpha: ctx.globalAlpha });
          },
          strokeRect() {},
          save() {
            alphaStack.push(ctx.globalAlpha);
          },
          restore() {
            const prev = alphaStack.pop();
            if (prev !== undefined) ctx.globalAlpha = prev;
          },
          beginPath() {},
          rect() {},
          clip() {},
          setLineDash() {},
          moveTo() {},
          lineTo() {},
          closePath() {},
          stroke() {},
          fill() {},
          arc() {},
          fillText(text: string, x: number, y: number) {
            canvasRec.texts.push({
              text,
              x,
              y,
              color: ctx.fillStyle,
              font: ctx.font,
              align: ctx.textAlign as CanvasTextAlign,
              baseline: ctx.textBaseline as CanvasTextBaseline,
            });
          },
          measureText(text: string) {
            return { width: text.length * 7 };
          },
          createLinearGradient() {
            return { addColorStop() {} };
          },
          drawImage(image: CanvasImageSource, x: number, y: number, w: number, h: number) {
            canvasRec.drawImages.push({ image, x, y, w, h });
          },
        };
        return createMockElement(tag, doc, width, height, () => ctx);
      }
      return createMockElement(tag, doc, width, height);
    },
  };
  return createMockElement('div', doc, width, height) as unknown as HTMLElement;
}

function makeBars(count: number, startTime = 1700000000, stepSec = 900): Bar[] {
  const bars: Bar[] = [];
  let price = 60000;
  for (let i = 0; i < count; i++) {
    const open = price;
    const close = open + (i % 2 === 0 ? 25 : -15);
    bars.push({
      time: startTime + i * stepSec,
      open,
      high: Math.max(open, close) + 10,
      low: Math.min(open, close) - 10,
      close,
      volume: 1000 + i * 10,
    });
    price = close;
  }
  return bars;
}

function makeOrderbookMatrix(bars: Bar[]): OrderbookHeatmapMatrix {
  return {
    symbol: 'BTCUSDT',
    marketType: 'perp',
    exchanges: ['binance'],
    interval: '15m',
    from: bars[0].time,
    to: bars[5].time,
    priceMin: 59800,
    priceMax: 60800,
    priceStep: 100,
    binCount: 10,
    maxUsd: 1_000_000,
    p95Usd: 800_000,
    columns: bars.slice(0, 6).map((b) => ({
      time: b.time,
      bids: [[1, 300_000], [2, 600_000]],
      asks: [[4, 400_000], [5, 700_000]],
    })),
  };
}

function makeLiquidationMatrix(bars: Bar[]): LiquidationHeatmapMatrix {
  return {
    symbol: 'BTCUSDT',
    window: '24h',
    exchanges: ['binance'],
    interval: '15m',
    from: bars[0].time,
    to: bars[5].time,
    priceMin: 59800,
    priceMax: 60800,
    priceStep: 100,
    binCount: 10,
    maxUsd: 1_000_000,
    p95Usd: 800_000,
    columns: bars.slice(0, 6).map((b) => ({
      time: b.time,
      longCells: [[2, 500_000]],
      shortCells: [[5, 650_000]],
    })),
  };
}

describe('skin rendering support', () => {
  it('exports buildPaletteLut and builds a frozen 256-entry RGBA LUT', () => {
    const lut = buildPaletteLut([
      [0, 0, 0, 0, 0],
      [1, 255, 100, 50, 1],
    ]);
    expect(lut).toHaveLength(256);
    expect(Object.isFrozen(lut)).toBe(true);
    expect(lut[0]).toBe('rgba(0, 0, 0, 0)');
    expect(lut[255]).toBe('rgba(255, 100, 50, 1)');
  });

  it('implements safe drawImage on Canvas2DBackend, NullRendererBackend, and WebGL2Backend', () => {
    const img = { width: 32, height: 32 } as unknown as CanvasImageSource;
    const calls: DrawImageCall[] = [];
    let shouldThrow = false;
    const mockCanvas = {
      width: 100,
      height: 100,
      style: {},
      getContext() {
        return {
          drawImage(image: CanvasImageSource, x: number, y: number, w: number, h: number) {
            if (shouldThrow) throw new Error('broken image');
            calls.push({ image, x, y, w, h });
          },
        };
      },
    } as unknown as HTMLCanvasElement;

    const c2d = new Canvas2DBackend(mockCanvas);
    c2d.drawImage(img, 10, 20, 30, 40);
    expect(calls).toHaveLength(1);
    expect(calls[0]).toEqual({ image: img, x: 10, y: 20, w: 30, h: 40 });

    shouldThrow = true;
    expect(() => c2d.drawImage(img, 10, 20, 30, 40)).not.toThrow();

    const nullBackend = new NullRendererBackend();
    expect(() => nullBackend.drawImage()).not.toThrow();

    // WebGL2Backend falls back cleanly when WebGL2 context is unavailable and delegates drawImage
    const glCalls: DrawImageCall[] = [];
    const fallbackCanvas = {
      width: 100,
      height: 100,
      style: {},
      getContext(id: string) {
        if (id === '2d') {
          return {
            drawImage(image: CanvasImageSource, x: number, y: number, w: number, h: number) {
              glCalls.push({ image, x, y, w, h });
            },
          };
        }
        return null;
      },
    } as unknown as HTMLCanvasElement;

    const glBackend = new WebGL2Backend(fallbackCanvas);
    glBackend.drawImage(img, 5, 6, 7, 8);
    expect(glCalls).toEqual([{ image: img, x: 5, y: 6, w: 7, h: 8 }]);
  });

  it('supports custom palette LUT overrides on OrderbookHeatmapOverlay and falls back when omitted or empty', () => {
    const bars = makeBars(10);
    const store = new ColumnarBarStore();
    store.setBars(bars);
    const timeScale = new TimeScale();
    timeScale.barSpacing = 12;
    timeScale.rightOffset = 2;
    const priceScale = new PriceScale();
    priceScale.minPrice = 59800;
    priceScale.maxPrice = 60800;
    priceScale.autoScale = false;
    const matrix = makeOrderbookMatrix(bars);
    const overlay = new OrderbookHeatmapOverlay();

    const customAurora = buildPaletteLut([[0, 1, 2, 3, 0.2], [1, 10, 20, 30, 1]]);
    const customBid = buildPaletteLut([[0, 0, 255, 0, 0.2], [1, 0, 255, 128, 1]]);
    const customAsk = buildPaletteLut([[0, 255, 0, 0, 0.2], [1, 255, 128, 0, 1]]);
    const customBarBid = buildPaletteLut([[0, 10, 200, 10, 0.2], [1, 50, 255, 50, 1]]);
    const customBarAsk = buildPaletteLut([[0, 200, 10, 10, 0.2], [1, 255, 50, 50, 1]]);

    // Aurora default vs custom vs empty
    const settingsAurora: OrderflowOverlaySettings = {
      ...DEFAULT_ORDERFLOW_OVERLAY,
      orderbookRenderMode: 'heatmap',
      orderbookPalette: 'aurora',
    };
    const rDefault = createRecordingBackend();
    overlay.render(rDefault.backend, matrix, store, timeScale, priceScale, '15m', settingsAurora);
    expect(rDefault.batches[0].palette).toBe(ORDERBOOK_AURORA_PALETTE);

    const rCustom = createRecordingBackend();
    overlay.render(rCustom.backend, matrix, store, timeScale, priceScale, '15m', settingsAurora, 1, {
      aurora: customAurora,
    });
    expect(rCustom.batches[0].palette).toBe(customAurora);

    const rEmpty = createRecordingBackend();
    overlay.render(rEmpty.backend, matrix, store, timeScale, priceScale, '15m', settingsAurora, 1, {
      aurora: [],
    });
    expect(rEmpty.batches[0].palette).toBe(ORDERBOOK_AURORA_PALETTE);

    // Split mode bid/ask
    const settingsSplit: OrderflowOverlaySettings = {
      ...DEFAULT_ORDERFLOW_OVERLAY,
      orderbookRenderMode: 'heatmap',
      orderbookPalette: 'split',
    };
    const rSplitDef = createRecordingBackend();
    overlay.render(rSplitDef.backend, matrix, store, timeScale, priceScale, '15m', settingsSplit);
    expect(rSplitDef.batches.map((b) => b.palette)).toEqual([
      ORDERBOOK_BID_PALETTE,
      ORDERBOOK_ASK_PALETTE,
    ]);

    const rSplitCustom = createRecordingBackend();
    overlay.render(rSplitCustom.backend, matrix, store, timeScale, priceScale, '15m', settingsSplit, 1, {
      bid: customBid,
      ask: customAsk,
    });
    expect(rSplitCustom.batches.map((b) => b.palette)).toEqual([customBid, customAsk]);

    // Bars mode barBid/barAsk
    const settingsBars: OrderflowOverlaySettings = {
      ...DEFAULT_ORDERFLOW_OVERLAY,
      orderbookRenderMode: 'bars',
    };
    const rBarsDef = createRecordingBackend();
    overlay.render(rBarsDef.backend, matrix, store, timeScale, priceScale, '15m', settingsBars);
    expect(rBarsDef.batches.every((b) => b.palette === ORDERBOOK_BAR_BID_PALETTE || b.palette === ORDERBOOK_BAR_ASK_PALETTE)).toBe(true);

    const rBarsCustom = createRecordingBackend();
    overlay.render(rBarsCustom.backend, matrix, store, timeScale, priceScale, '15m', settingsBars, 1, {
      barBid: customBarBid,
      barAsk: customBarAsk,
    });
    expect(rBarsCustom.batches.every((b) => b.palette === customBarBid || b.palette === customBarAsk)).toBe(true);
  });

  it('supports customLiquidationPalette override on LiquidationHeatmapOverlay', () => {
    const bars = makeBars(10);
    const store = new ColumnarBarStore();
    store.setBars(bars);
    const timeScale = new TimeScale();
    timeScale.barSpacing = 12;
    timeScale.rightOffset = 2;
    const priceScale = new PriceScale();
    priceScale.minPrice = 59800;
    priceScale.maxPrice = 60800;
    priceScale.autoScale = false;
    const matrix = makeLiquidationMatrix(bars);
    const overlay = new LiquidationHeatmapOverlay();
    const customLiq = buildPaletteLut([[0, 50, 0, 80, 0.2], [1, 255, 220, 40, 1]]);

    const settings: OrderflowOverlaySettings = {
      ...DEFAULT_ORDERFLOW_OVERLAY,
      showLiquidationHeatmap: true,
    };

    const rDef = createRecordingBackend();
    overlay.render(rDef.backend, matrix, store, timeScale, priceScale, '15m', settings);
    expect(rDef.batches[0].palette).toBe(LIQUIDATION_VIRIDIS_PALETTE);

    const rMagma = createRecordingBackend();
    overlay.render(rMagma.backend, matrix, store, timeScale, priceScale, '15m', {
      ...settings,
      liquidationPalette: 'magma',
    });
    expect(rMagma.batches[0].palette).toBe(LIQUIDATION_HEATMAP_PALETTE);

    const rCustom = createRecordingBackend();
    overlay.render(rCustom.backend, matrix, store, timeScale, priceScale, '15m', settings, 1, customLiq);
    expect(rCustom.batches[0].palette).toBe(customLiq);

    const rEmpty = createRecordingBackend();
    overlay.render(rEmpty.backend, matrix, store, timeScale, priceScale, '15m', settings, 1, []);
    expect(rEmpty.batches[0].palette).toBe(LIQUIDATION_VIRIDIS_PALETTE);
  });

  it('renders CrosshairRenderer centerImage centered when visible and skips when hidden or y is null', () => {
    const renderer = new CrosshairRenderer();
    const img = { width: 64, height: 64 } as unknown as CanvasImageSource;

    const r1 = createRecordingBackend(400, 300);
    renderer.render(
      r1.backend,
      { x: 100, y: 80, visible: true },
      DARK_THEME,
      null,
      null,
      { centerImage: img, centerImageSize: 24 },
    );
    expect(r1.drawImages).toEqual([{ image: img, x: 88, y: 68, w: 24, h: 24 }]);

    const rHidden = createRecordingBackend(400, 300);
    renderer.render(
      rHidden.backend,
      { x: 100, y: 80, visible: false },
      DARK_THEME,
      null,
      null,
      { centerImage: img, centerImageSize: 24 },
    );
    expect(rHidden.drawImages).toHaveLength(0);

    const rNullY = createRecordingBackend(400, 300);
    renderer.render(
      rNullY.backend,
      { x: 100, y: null, visible: true },
      DARK_THEME,
      null,
      null,
      { centerImage: img, centerImageSize: 24 },
    );
    expect(rNullY.drawImages).toHaveLength(0);
  });

  it('applies skinColors on TradingOverlay and preserves defaults when omitted', () => {
    const priceScale = new PriceScale();
    priceScale.minPrice = 59000;
    priceScale.maxPrice = 61000;
    priceScale.autoScale = false;
    const overlay = new TradingOverlay();

    const positions: PaperPosition[] = [
      {
        symbol: 'BTCUSDT',
        side: 'long',
        quantity: 1,
        entryPrice: 60000,
        markPrice: 60100,
        unrealizedPnl: 100,
        unrealizedPnlPercent: 0.17,
        takeProfit: 60500,
        stopLoss: 59500,
        updatedAt: 1,
      },
      {
        symbol: 'BTCUSDT',
        side: 'short',
        quantity: 1,
        entryPrice: 60200,
        markPrice: 60100,
        unrealizedPnl: 100,
        unrealizedPnlPercent: 0.17,
        updatedAt: 1,
      },
    ];
    const orders: PaperOrder[] = [
      {
        id: 'o1',
        symbol: 'BTCUSDT',
        side: 'buy',
        type: 'limit',
        quantity: 1,
        price: 59800,
        status: 'open',
        createdAt: 1,
        updatedAt: 1,
      },
      {
        id: 'o2',
        symbol: 'BTCUSDT',
        side: 'sell',
        type: 'stop',
        quantity: 1,
        stopPrice: 60400,
        status: 'open',
        createdAt: 1,
        updatedAt: 1,
      },
    ];
    const alerts: AlertRule[] = [
      {
        id: 'a1',
        symbol: 'BTCUSDT',
        interval: '15m',
        condition: 'crossing_up',
        targetValue: 60300,
        frequency: 'once',
        active: true,
        note: 'Alert',
        triggerCount: 0,
        createdAt: 1,
      },
    ];

    const rDefault = createRecordingBackend();
    overlay.render(rDefault.backend, priceScale, 0.1, DARK_THEME, positions, orders, alerts, 'BTCUSDT');
    expect(rDefault.lines.some((l) => l.color === '#F59E0B')).toBe(true);
    expect(rDefault.lines.some((l) => l.color === DARK_THEME.upColor)).toBe(true);
    expect(rDefault.lines.some((l) => l.color === DARK_THEME.downColor)).toBe(true);

    const rCustom = createRecordingBackend();
    overlay.render(
      rCustom.backend,
      priceScale,
      0.1,
      DARK_THEME,
      positions,
      orders,
      alerts,
      'BTCUSDT',
      {},
      undefined,
      {
        alertLine: '#AA1111',
        positionLongBg: '#11AA11',
        positionShortBg: '#AA11AA',
        orderLimit: '#1111AA',
        orderStop: '#AAAA11',
        takeProfit: '#11AAAA',
        stopLoss: '#CC2244',
      },
    );
    const colors = new Set(rCustom.lines.map((l) => l.color));
    expect(colors.has('#AA1111')).toBe(true);
    expect(colors.has('#11AA11')).toBe(true);
    expect(colors.has('#AA11AA')).toBe(true);
    expect(colors.has('#1111AA')).toBe(true);
    expect(colors.has('#AAAA11')).toBe(true);
    expect(colors.has('#11AAAA')).toBe(true);
    expect(colors.has('#CC2244')).toBe(true);
  });

  it('supports candleWidthRatio and lastPriceLineColor in SeriesRenderer', () => {
    const narrow = Canvas2DBackend.calcCandleGeometry(100, 10, 1, 0.3);
    const wide = Canvas2DBackend.calcCandleGeometry(100, 10, 1, 0.9);
    expect(wide.width).toBeGreaterThan(narrow.width);

    const bars = makeBars(10);
    const store = new ColumnarBarStore();
    store.setBars(bars);
    const timeScale = new TimeScale();
    timeScale.barSpacing = 10;
    timeScale.rightOffset = 2;
    const priceScale = new PriceScale();
    priceScale.minPrice = 59900;
    priceScale.maxPrice = 60300;
    priceScale.autoScale = false;

    const renderer = new SeriesRenderer();
    const rec = createRecordingBackend();
    renderer.render(rec.backend, store, timeScale, priceScale, 'candles', DARK_THEME, {
      lastPriceLineColor: '#FF00FF',
      candleWidthRatio: 0.4,
    });
    expect(rec.lines.some((l) => l.color === '#FF00FF')).toBe(true);
  });

  it('applies ChartEngine.setSkinRuntime theme priority, background/watermark/images, VOL colors, and resets cleanly on null', () => {
    const canvasRec = createRecordingBackend(800, 500);
    const container = createMockContainer(800, 500, canvasRec);
    const engine = new ChartEngine(container, { theme: 'dark' });
    const bars = makeBars(20);
    engine.setBars(bars);
    engine.setIndicators([
      {
        id: 'vol_1',
        type: 'VOL',
        name: 'Volume',
        pane: 'sub',
        params: { maPeriod: 5 },
        colors: {},
        visible: true,
      },
    ]);

    const bgImg = { naturalWidth: 400, naturalHeight: 200 } as unknown as CanvasImageSource;
    const wmImg = { naturalWidth: 100, naturalHeight: 100 } as unknown as CanvasImageSource;
    const runtime: SkinChartRuntime = {
      themeOverrides: {
        bg: '#102030',
        surface: '#112233',
        border: '#445566',
        upColor: '#00FF00',
        downColor: '#FF0000',
      },
      candleColors: {
        upBody: '#00EE00',
        downBody: '#EE0000',
        volumeUp: '#22CC88',
        volumeDown: '#CC2288',
        lastPriceLine: '#ABCDEF',
      },
      backgroundImage: bgImg,
      backgroundOpacity: 0.25,
      backgroundFit: 'tile',
      watermarkImage: wmImg,
      watermarkOpacity: 0.12,
      watermarkText: 'CUSTOM WM',
    };

    engine.setSkinRuntime(runtime);
    expect(engine.getTheme().bg).toBe('#102030');
    expect(engine.getTheme().upColor).toBe('#00EE00');
    expect(engine.getTheme().downColor).toBe('#EE0000');

    // Explicit user appearance overrides win over skinRuntime
    engine.applyAppearanceSettings({
      customBgColor: '#010203',
      candleUpColor: '#123456',
    });
    expect(engine.getTheme().bg).toBe('#010203');
    expect(engine.getTheme().upColor).toBe('#123456');
    expect(engine.getTheme().downColor).toBe('#EE0000');

    // Force synchronous render through private method to inspect drawImage calls
    (engine as unknown as { performRender(level: 'full'): void }).performRender('full');
    expect(canvasRec.drawImages.some((c) => c.image === bgImg)).toBe(true);
    expect(canvasRec.drawImages.some((c) => c.image === wmImg)).toBe(true);

    // Clear watermarkImage -> falls back to skin watermarkText
    canvasRec.drawImages = [];
    canvasRec.texts = [];
    engine.setSkinRuntime({
      ...runtime,
      watermarkImage: null,
      watermarkText: 'SKIN TEXT',
    });
    (engine as unknown as { performRender(level: 'full'): void }).performRender('full');
    expect(canvasRec.drawImages.some((c) => c.image === wmImg)).toBe(false);
    expect(canvasRec.texts.some((t) => t.text === 'SKIN TEXT')).toBe(true);

    // Clearing runtime back to null restores base theme & removes skin overrides while keeping user overrides
    engine.applyAppearanceSettings({ customBgColor: '', candleUpColor: '' });
    engine.setSkinRuntime(null);
    expect(engine.getTheme().bg).toBe(getThemeTokens('dark').bg);
    expect(engine.getTheme().upColor).toBe('#089981');
    expect(engine.getTheme().downColor).toBe('#F23645');

    canvasRec.drawImages = [];
    canvasRec.texts = [];
    expect(() => (engine as unknown as { performRender(level: 'full'): void }).performRender('full')).not.toThrow();
    expect(canvasRec.drawImages).toHaveLength(0);
    expect(canvasRec.texts.some((t) => t.text === 'BTCUSDT · 15m')).toBe(true);

    engine.destroy();
  });

  it('separates bgCanvas strictly beneath mainCanvas across main & sub panes and renders candle backdrop halo', () => {
    const canvasRec = createRecordingBackend(800, 500);
    const container = createMockContainer(800, 500, canvasRec);
    const engine = new ChartEngine(container, { theme: 'dark' });
    engine.setBars(makeBars(20));
    engine.setIndicators([
      {
        id: 'vol_1',
        type: 'VOL',
        name: 'Volume',
        pane: 'sub',
        params: { maPeriod: 5 },
        colors: {},
        visible: true,
      },
    ]);

    const panes = (engine as unknown as {
      panes: Array<{
        isMain: boolean;
        bgCanvas: MockNode;
        mainCanvas: MockNode;
        plotContainerEl: MockNode;
      }>;
    }).panes;

    expect(panes.length).toBeGreaterThanOrEqual(2);
    for (const pane of panes) {
      const bgIdx = pane.plotContainerEl.children.indexOf(pane.bgCanvas);
      const mainIdx = pane.plotContainerEl.children.indexOf(pane.mainCanvas);
      expect(bgIdx).toBeGreaterThanOrEqual(0);
      expect(mainIdx).toBeGreaterThan(bgIdx);
    }

    const bgImg = { naturalWidth: 800, naturalHeight: 500 } as unknown as CanvasImageSource;
    engine.setSkinRuntime({
      backgroundImage: bgImg,
      backgroundOpacity: 0.45,
      backgroundFit: 'cover',
    });

    canvasRec.drawImages = [];
    (engine as unknown as { performRender(level: 'full'): void }).performRender('full');
    // Continuous background image drawn across BOTH main and sub pane bgCanvas
    const bgDraws = canvasRec.drawImages.filter((c) => c.image === bgImg);
    expect(bgDraws.length).toBe(panes.length);

    // SeriesRenderer emits crisp backdrop separation rects when candleBackdropColor is provided
    const store = new ColumnarBarStore();
    store.setBars(makeBars(8));
    const timeScale = new TimeScale();
    timeScale.barSpacing = 12;
    timeScale.rightOffset = 1;
    const priceScale = new PriceScale();
    priceScale.minPrice = 59900;
    priceScale.maxPrice = 60300;
    priceScale.autoScale = false;

    const rec = createRecordingBackend();
    new SeriesRenderer().render(rec.backend, store, timeScale, priceScale, 'candles', DARK_THEME, {
      candleBackdropColor: 'rgba(7, 10, 18, 0.78)',
    });
    expect(rec.fillRects.some((r) => r.color === 'rgba(7, 10, 18, 0.78)')).toBe(true);

    engine.destroy();
  });

  it('renders GridRenderer crosshair-matrix and dots patterns in a single batched drawLineSegments call', () => {
    const renderer = new GridRenderer();
    const timeTicks = [
      { index: 0, time: 1700000000, x: -10, label: 'out', isMajor: false, weight: 1 },
      { index: 1, time: 1700000900, x: 100, label: 't1', isMajor: false, weight: 1 },
      { index: 2, time: 1700001800, x: 200, label: 't2', isMajor: false, weight: 1 },
    ];
    const priceTicks = [
      { y: 50, price: 100, label: '100' },
      { y: 150, price: 90, label: '90' },
      { y: 450, price: 10, label: '10' },
    ];

    const rMatrix = createRecordingBackend(400, 300);
    renderer.render(rMatrix.backend, DARK_THEME, timeTicks, priceTicks, {
      mode: 'both',
      pattern: 'crosshair-matrix',
      color: '#112233',
    });
    expect(rMatrix.lineSegments).toHaveLength(1);
    expect(rMatrix.lineSegments[0].color).toBe('#112233');
    expect(rMatrix.lineSegments[0].lineWidth).toBe(1);
    // 4 in-bounds intersections * 2 arms * 4 coords = 32
    expect(rMatrix.lineSegments[0].segments).toHaveLength(32);
    expect(rMatrix.lineSegments[0].segments.slice(0, 8)).toEqual([
      97.5, 50, 102.5, 50,
      100, 47.5, 100, 52.5,
    ]);

    const rDots = createRecordingBackend(400, 300);
    renderer.render(rDots.backend, DARK_THEME, timeTicks, priceTicks, {
      mode: 'both',
      pattern: 'dots',
      color: '#445566',
    });
    expect(rDots.lineSegments).toHaveLength(1);
    expect(rDots.lineSegments[0].color).toBe('#445566');
    expect(rDots.lineSegments[0].lineWidth).toBe(1.5);
    // 4 in-bounds intersections * 1 dot segment * 4 coords = 16
    expect(rDots.lineSegments[0].segments).toHaveLength(16);
    expect(rDots.lineSegments[0].segments.slice(0, 4)).toEqual([
      99.25, 50, 100.75, 50,
    ]);
  });

  it('supports candleHollowUp, candleHollowDown (filled with theme.bg before stroke), and lastPriceGlow in SeriesRenderer', () => {
    const bars: Bar[] = [
      { time: 1700000000, open: 100, high: 120, low: 90, close: 110, volume: 100 }, // up
      { time: 1700000900, open: 110, high: 115, low: 85, close: 95, volume: 100 },  // down
    ];
    const store = new ColumnarBarStore();
    store.setBars(bars);
    const timeScale = new TimeScale();
    timeScale.barSpacing = 14;
    timeScale.rightOffset = 2;
    const priceScale = new PriceScale();
    priceScale.minPrice = 80;
    priceScale.maxPrice = 130;
    priceScale.autoScale = false;

    const renderer = new SeriesRenderer();

    // Hollow up only
    const rUp = createRecordingBackend(400, 300);
    renderer.render(rUp.backend, store, timeScale, priceScale, 'candles', DARK_THEME, {
      candleHollowUp: true,
      candleHollowDown: false,
      lastPriceGlow: true,
      lastPriceLineColor: '#00FF88',
    });
    // Hollow up bar fills with theme.bg immediately before drawRect border (lineWidth 1.2)
    const upBgIdx = rUp.drawOps.findIndex((op) => op.kind === 'fillRect' && op.color === DARK_THEME.bg);
    const upStrokeIdx = rUp.drawOps.findIndex((op) => op.kind === 'drawRect');
    expect(upBgIdx).toBeGreaterThanOrEqual(0);
    expect(upStrokeIdx).toBe(upBgIdx + 1);
    expect(rUp.drawRects[0].lineWidth).toBe(1.2);
    // Down bar remains solid filled
    expect(rUp.fillRects.some((r) => r.color === DARK_THEME.downColor)).toBe(true);
    // Trimmed up wick splits into 2 segments outside body
    const upWickSegs = rUp.lineSegments.find((s) => s.color === DARK_THEME.upColor);
    expect(upWickSegs?.segments).toHaveLength(8);

    // lastPriceGlow: translucent halo (4.5, solid), crisp core (1.25), 6px right anchor tick (2.5)
    expect(rUp.lines).toHaveLength(3);
    expect(rUp.lines[0].color).toBe('rgba(0,255,136,0.22)');
    expect(rUp.lines[0].lineWidth).toBe(4.5);
    expect(rUp.lines[0].dash).toEqual([]);
    expect(rUp.lines[1].color).toBe('#00FF88');
    expect(rUp.lines[1].lineWidth).toBe(1.25);
    expect(rUp.lines[2].x1).toBe(394);
    expect(rUp.lines[2].x2).toBe(400);
    expect(rUp.lines[2].lineWidth).toBe(2.5);
    expect(rUp.lines[2].color).toBe('#00FF88');

    // Hollow down only
    const rDown = createRecordingBackend(400, 300);
    renderer.render(rDown.backend, store, timeScale, priceScale, 'candles', DARK_THEME, {
      candleHollowUp: false,
      candleHollowDown: true,
    });
    expect(rDown.fillRects.some((r) => r.color === DARK_THEME.bg)).toBe(true);
    expect(rDown.fillRects.some((r) => r.color === DARK_THEME.upColor)).toBe(true);
    expect(rDown.drawRects).toHaveLength(1);
    expect(rDown.drawRects[0].color).toBe(DARK_THEME.downColor);
  });

  it('renders CrosshairRenderer lockReticle corner brackets and center dot when visible and in bounds', () => {
    const renderer = new CrosshairRenderer();
    const r = createRecordingBackend(400, 300);
    renderer.render(
      r.backend,
      { x: 100, y: 80, visible: true },
      DARK_THEME,
      null,
      null,
      { lockReticle: true, reticleColor: '#F59E0B' },
    );
    expect(r.lineSegments).toHaveLength(1);
    expect(r.lineSegments[0].color).toBe('#F59E0B');
    expect(r.lineSegments[0].lineWidth).toBe(1.25);
    // 4 brackets * 2 arms * 4 coords = 32
    expect(r.lineSegments[0].segments).toHaveLength(32);
    expect(r.circles).toEqual([{ x: 100, y: 80, radius: 1.5, fillColor: '#F59E0B' }]);

    const rHidden = createRecordingBackend(400, 300);
    renderer.render(
      rHidden.backend,
      { x: 100, y: 80, visible: false },
      DARK_THEME,
      null,
      null,
      { lockReticle: true, reticleColor: '#F59E0B' },
    );
    expect(rHidden.lineSegments).toHaveLength(0);
    expect(rHidden.circles).toHaveLength(0);

    const rNullY = createRecordingBackend(400, 300);
    renderer.render(
      rNullY.backend,
      { x: 100, y: null, visible: true },
      DARK_THEME,
      null,
      null,
      { lockReticle: true, reticleColor: '#F59E0B' },
    );
    expect(rNullY.lineSegments).toHaveLength(0);
    expect(rNullY.circles).toHaveLength(0);
  });

  it('resolves {SYMBOL}/{INTERVAL} watermark tokens and supports corner watermarkPosition in ChartEngine', () => {
    const canvasRec = createRecordingBackend(800, 500);
    const container = createMockContainer(800, 500, canvasRec);
    const engine = new ChartEngine(container, { theme: 'dark', interval: '15m' });
    engine.setBars(makeBars(10));

    engine.setSkinRuntime({
      watermarkText: '{SYMBOL} // {INTERVAL}',
      watermarkOpacity: 0.15,
      watermarkPosition: 'bottom-right',
    });
    canvasRec.texts = [];
    (engine as unknown as { performRender(level: 'full'): void }).performRender('full');
    const br = canvasRec.texts.find((t) => t.text === 'BTCUSDT // 15M');
    expect(br).toBeDefined();
    expect(br?.align).toBe('right');
    expect(br?.baseline).toBe('bottom');
    expect(br?.font).toContain('monospace');

    engine.setSkinRuntime({
      watermarkText: '{SYMBOL} // {INTERVAL}',
      watermarkOpacity: 0.15,
      watermarkPosition: 'bottom-left',
    });
    canvasRec.texts = [];
    (engine as unknown as { performRender(level: 'full'): void }).performRender('full');
    const bl = canvasRec.texts.find((t) => t.text === 'BTCUSDT // 15M');
    expect(bl?.align).toBe('left');
    expect(bl?.baseline).toBe('bottom');
    expect(bl?.x).toBe(22);

    engine.setSkinRuntime({
      watermarkText: '{SYMBOL} // {INTERVAL}',
      watermarkOpacity: 0.15,
      watermarkPosition: 'top-right',
    });
    canvasRec.texts = [];
    (engine as unknown as { performRender(level: 'full'): void }).performRender('full');
    const tr = canvasRec.texts.find((t) => t.text === 'BTCUSDT // 15M');
    expect(tr?.align).toBe('right');
    expect(tr?.baseline).toBe('top');
    expect(tr?.y).toBe(22);

    engine.destroy();
  });

  it('highlights volume spike bars with 2px accent cap and translucent top glow when volumeSpikeGlow is enabled', () => {
    const canvasRec = createRecordingBackend(800, 500);
    const container = createMockContainer(800, 500, canvasRec);
    const engine = new ChartEngine(container, { theme: 'dark' });
    const bars = makeBars(10).map((b, i) => ({
      ...b,
      volume: i === 5 ? 1000 : 100, // avg = 190, threshold = 418 -> bar 5 spikes
    }));
    engine.setBars(bars);
    engine.setIndicators([
      {
        id: 'vol_1',
        type: 'VOL',
        name: 'Volume',
        pane: 'sub',
        params: { maPeriod: 5 },
        colors: {},
        visible: true,
      },
    ]);

    engine.setSkinRuntime({
      themeOverrides: { accent: '#00E5FF' },
      volumeSpikeGlow: false,
    });
    canvasRec.fillRects = [];
    (engine as unknown as { performRender(level: 'full'): void }).performRender('full');
    expect(canvasRec.fillRects.filter((r) => r.color === '#00E5FF')).toHaveLength(0);

    engine.setSkinRuntime({
      themeOverrides: { accent: '#00E5FF' },
      volumeSpikeGlow: true,
    });
    canvasRec.fillRects = [];
    (engine as unknown as { performRender(level: 'full'): void }).performRender('full');
    const spikeRects = canvasRec.fillRects.filter((r) => r.color === '#00E5FF');
    // Exactly 1 spike bar: 1 translucent top-glow rect (~0.18 alpha) + 1 crisp 2px cap rect
    expect(spikeRects).toHaveLength(2);
    expect(spikeRects.some((r) => r.alpha !== undefined && Math.abs(r.alpha - 0.18) < 0.01)).toBe(true);
    expect(spikeRects.some((r) => r.h === 2 && (r.alpha ?? 1) === 1)).toBe(true);

    engine.destroy();
  });
});
