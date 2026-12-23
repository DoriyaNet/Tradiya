import {
  DARK_THEME,
  DEFAULT_ORDERFLOW_OVERLAY,
  getThemeTokens,
  intervalToSeconds,
  mapIntervalToHeatmapInterval,
  resolveAnimationScale,
  resolveFontStack,
  type AlertRule,
  type Bar,
  type CandleColorScheme,
  type ChartAppearanceSettings,
  type ChartStyle,
  type ChartTheme,
  type DateFormatKind,
  type DrawingObject,
  type DrawingStyle,
  type DrawingType,
  type GridMode,
  type HighLowLabelMode,
  type IndicatorAxisLabelMode,
  type IndicatorComputeResult,
  type IndicatorConfig,
  type Interval,
  type LineDashStyle,
  type LiquidationEvent,
  type LiquidationHeatmapColumn,
  type LiquidationHeatmapMatrix,
  type LiquidationMapSnapshot,
  type Locale,
  type MagnetMode,
  type OrderbookDepthSnapshot,
  type OrderbookHeatmapColumn,
  type OrderbookHeatmapMatrix,
  type OrderflowHoverInfo,
  type OrderflowOverlaySettings,
  type PaneRectInfo,
  type PaperOrder,
  type PaperPosition,
  type PriceAxisSide,
  type PriceScaleMode,
  type RenderMetrics,
  type RendererBackendKind,
  type ChartBackgroundFit,
  type SkinChartRuntime,
  type SymbolInfo,
  type ThemeMode,
  type TimeRangePreset,
} from '@tradiya/shared';
import { ColumnarBarStore } from '../model/ColumnarBarStore';
import { TimeScale, type LogicalRange, type TimeTickMark } from '../model/TimeScale';
import { createCanvasBackend } from '../renderer/Canvas2DBackend';
import type { IRendererBackend } from '../renderer/IRendererBackend';
import { GridRenderer, type GridRenderOptions } from '../primitives/GridRenderer';
import {
  SeriesRenderer,
  formatBarCountdown,
  type SeriesRenderOptions,
} from '../primitives/SeriesRenderer';
import {
  AxisRenderer,
  type ExternalAxisTag,
  type IndicatorAxisLabel,
} from '../primitives/AxisRenderer';
import {
  CrosshairRenderer,
  type CrosshairRenderOptions,
  type MeasurementState,
  type ZoomBoxRect,
} from '../primitives/CrosshairRenderer';
import { IndicatorEngine } from '../indicators/IndicatorEngine';
import { DrawingManager } from '../drawings/DrawingManager';
import { DrawingRenderer } from '../drawings/DrawingRenderer';
import {
  drawingPointToPixel,
  getTextBoundingBox,
  pointToLogicalIndex,
} from '../drawings/HitTest';
import {
  TradingOverlay,
  type TradingOverlayVisibility,
} from '../overlays/TradingOverlay';
import { OrderbookHeatmapOverlay } from '../overlays/OrderbookHeatmapOverlay';
import { LiquidationHeatmapOverlay } from '../overlays/LiquidationHeatmapOverlay';
import { LiquidationProfileOverlay } from '../overlays/LiquidationProfileOverlay';
import { OrderbookWallsOverlay } from '../overlays/OrderbookWallsOverlay';
import { LiquidationEventsOverlay } from '../overlays/LiquidationEventsOverlay';
import {
  InteractionController,
  type ContextMenuPayload,
  type InteractionHost,
} from '../interaction/InteractionController';
import { InvalidationScheduler, type InvalidationLevel } from './InvalidationScheduler';
import { Pane } from './Pane';

export interface ViewportBounds {
  from: number;
  to: number;
  priceMin: number;
  priceMax: number;
}

export interface CrosshairMoveEvent {
  time: number | null;
  price: number | null;
  index: number | null;
  bar: Bar | null;
  paneId: string | null;
  indicatorValues: ReturnType<IndicatorEngine['getValuesAt']>;
  orderflowHover?: OrderflowHoverInfo | null;
}

export interface DrawingScreenBounds {
  id: string;
  paneId: string;
  left: number;
  top: number;
  right: number;
  bottom: number;
  centerX: number;
  centerY: number;
  plotLeft: number;
  plotTop: number;
  plotWidth: number;
  plotHeight: number;
}

export interface ChartEngineCallbacks {
  onCrosshairMove?: (event: CrosshairMoveEvent) => void;
  onVisibleRangeChange?: (range: LogicalRange) => void;
  onNeedMoreHistory?: (earliestTime: number) => void;
  onDrawingsChange?: (drawings: DrawingObject[]) => void;
  onSelectionChange?: (selectedId: string | null) => void;
  onSelectedDrawingBoundsChange?: (bounds: DrawingScreenBounds | null) => void;
  onOrderDrag?: (
    orderId: string,
    newPrice: number,
    field?: 'price' | 'takeProfit' | 'stopLoss',
  ) => void;
  onOrderLineDragged?: (
    orderId: string,
    newPrice: number,
    field?: 'price' | 'takeProfit' | 'stopLoss',
  ) => void;
  onClosePositionClick?: (symbol: string) => void;
  onCancelOrderClick?: (orderId: string) => void;
  onContextMenu?: (payload: ContextMenuPayload) => void;
  onLayoutChange?: (panes: PaneRectInfo[]) => void;
  onRenderMetrics?: (metrics: RenderMetrics) => void;
  onScrollStateChange?: (awayFromRealtime: boolean) => void;
  onZoomBoxModeChange?: (active: boolean) => void;
  onViewportBoundsChange?: (bounds: ViewportBounds) => void;
}

export interface ChartEngineOptions extends ChartEngineCallbacks {
  symbol?: SymbolInfo;
  interval?: Interval;
  locale?: Locale;
  theme?: ChartTheme | ThemeMode;
  chartStyle?: ChartStyle;
  priceScaleMode?: PriceScaleMode;
  priceAxisSide?: PriceAxisSide;
  showGrid?: boolean;
  showWatermark?: boolean;
  showCountdown?: boolean;
  showHighLowLabels?: boolean;
  showIndicatorAxisLabels?: boolean;
  candleColorScheme?: CandleColorScheme;
  rendererBackend?: RendererBackendKind;
}

const TIME_AXIS_HEIGHT = 32;
const PRICE_AXIS_WIDTH = 74;
const DIVIDER_HEIGHT = 4;
const MIN_PANE_HEIGHT = 60;

export class ChartEngine implements InteractionHost {
  readonly store = new ColumnarBarStore();
  readonly timeScale = new TimeScale();
  readonly drawingManager = new DrawingManager();
  readonly indicatorEngine = new IndicatorEngine();
  readonly tradingOverlay = new TradingOverlay();

  private readonly orderbookHeatmapOverlay = new OrderbookHeatmapOverlay();
  private readonly liquidationHeatmapOverlay = new LiquidationHeatmapOverlay();
  private readonly liquidationProfileOverlay = new LiquidationProfileOverlay();
  private readonly orderbookWallsOverlay = new OrderbookWallsOverlay();
  private readonly liquidationEventsOverlay = new LiquidationEventsOverlay();

  private readonly gridRenderer = new GridRenderer();
  private readonly seriesRenderer = new SeriesRenderer();
  private readonly axisRenderer = new AxisRenderer();
  private readonly crosshairRenderer = new CrosshairRenderer();
  private readonly drawingRenderer = new DrawingRenderer();

  private readonly scheduler: InvalidationScheduler;
  private readonly interaction: InteractionController;

  private readonly doc: Document;
  private readonly rootEl: HTMLDivElement;
  private readonly panesEl: HTMLDivElement;
  private readonly timeAxisRowEl: HTMLDivElement;
  private readonly timeAxisCanvas: HTMLCanvasElement;
  private readonly timeAxisSpacerEl: HTMLDivElement;
  private readonly timeAxisBackend: IRendererBackend;

  private resizeObserver: ResizeObserver | null = null;
  private countdownTimer: ReturnType<typeof setInterval> | null = null;

  private panes: Pane[] = [];
  private dividers: HTMLDivElement[] = [];

  private symbolInfo: SymbolInfo = {
    symbol: 'BTCUSDT',
    ticker: 'BTCUSDT',
    name: 'BTC / USDT',
    exchange: 'MOCK',
    type: 'crypto',
    pricescale: 100,
    minMove: 0.01,
  };
  private interval: Interval = '15m';
  private locale: Locale = 'zh-CN';
  private theme: ChartTheme = DARK_THEME;
  private baseTheme: ChartTheme = DARK_THEME;
  private chartStyle: ChartStyle = 'candles';
  private priceAxisSide: PriceAxisSide = 'right';
  private showGrid = true;
  private showWatermark = true;
  private showCountdown = true;
  private showHighLowLabels = true;
  private showIndicatorAxisLabels = true;
  private candleColorScheme: CandleColorScheme = 'international';
  private rendererBackend: RendererBackendKind = 'canvas2d';
  private hideAllDrawings = false;
  private lockAllDrawings = false;
  private showSeries = true;

  private seriesOptions: SeriesRenderOptions = {};
  private appearanceSeriesOptions: SeriesRenderOptions = {};
  private skinRuntime: SkinChartRuntime | null = null;
  private gridOptions: GridRenderOptions = { mode: 'both', style: 'solid' };
  private crosshairOptions: CrosshairRenderOptions = {
    visible: true,
    style: 'dashed',
    width: 1,
  };
  private tradingVisibility: TradingOverlayVisibility = {
    showPositions: true,
    showOrders: true,
    showAlerts: true,
  };
  private timezoneOffsetHours = 0;
  private watermarkOpacity = 0.08;
  private maximizedPaneId: string | null = null;
  private axisFontSize = 0;
  private showLastPriceLabel = true;
  private showQuoteCurrencyBadge = true;
  private noOverlappingLabels = true;
  private highLowLabelMode: HighLowLabelMode = 'name_value';
  private indicatorAxisLabelMode: IndicatorAxisLabelMode = 'name_value';
  private showBidAskLines = false;
  private showDayOfWeek = false;
  private dateFormat: DateFormatKind = 'locale';
  private uiFontFamily = resolveFontStack('system').ui;
  private monoFontFamily = resolveFontStack('system').mono;
  private customBgColor = '';
  private customCandleUpColor = '';
  private customCandleDownColor = '';
  private customGridColor = '';
  private customCrosshairColor = '';

  private zoomBoxMode = false;
  private zoomBoxRect: ZoomBoxRect | null = null;
  private zoomBoxPaneId: string | null = null;
  private lastAwayFromRealtime = false;

  private frameTimesMs: number[] = [];
  private lastLayoutSignature = '';
  private lastSelectedBoundsSig = '';

  private indicatorConfigs: IndicatorConfig[] = [];
  private positions: PaperPosition[] = [];
  private orders: PaperOrder[] = [];
  private alerts: AlertRule[] = [];

  private orderflowSettings: OrderflowOverlaySettings = {
    ...DEFAULT_ORDERFLOW_OVERLAY,
    exchanges: [],
  };
  private orderbookHeatmap: OrderbookHeatmapMatrix | null = null;
  private liquidationHeatmap: LiquidationHeatmapMatrix | null = null;
  private liquidationMap: LiquidationMapSnapshot | null = null;
  private orderbookDepth: OrderbookDepthSnapshot | null = null;
  private liquidationEvents: LiquidationEvent[] = [];
  private lastViewportBounds: ViewportBounds | null = null;

  private animationScale = resolveAnimationScale('normal');
  private hasReceivedIndicators = false;
  private indicatorAnimStarts = new Map<string, number>();
  private orderflowAnimStarts = new Map<
    'obHeatmap' | 'liqHeatmap' | 'liqMap' | 'obWalls' | 'liqEvents',
    number
  >();
  private hasActiveCanvasAnim = false;

  private activeTool: DrawingType | null = null;
  private magnetMode: MagnetMode = 'off';
  private draftDrawing: DrawingObject | null = null;
  private measurement: MeasurementState | null = null;

  private crosshairX: number | null = null;
  private crosshairY: number | null = null;
  private crosshairPaneId: string | null = null;
  private crosshairTime: number | null = null;
  private crosshairPrice: number | null = null;

  private containerWidth = 800;
  private containerHeight = 500;
  private dpr = 1;
  private lastHistoryRequestTime: number | null = null;
  private callbacks: ChartEngineCallbacks = {};
  private destroyed = false;

  constructor(
    private readonly container: HTMLElement,
    options: ChartEngineOptions = {},
  ) {
    this.doc = container.ownerDocument ?? document;
    if (options.symbol) this.symbolInfo = options.symbol;
    if (options.interval) this.interval = options.interval;
    if (options.locale) this.locale = options.locale;
    if (options.candleColorScheme) this.candleColorScheme = options.candleColorScheme;
    if (options.rendererBackend) this.rendererBackend = options.rendererBackend;
    if (options.theme) {
      const baseTheme =
        typeof options.theme === 'string' ? getThemeTokens(options.theme) : options.theme;
      this.baseTheme = baseTheme;
      this.theme = this.applyCandleColorScheme(baseTheme);
    } else {
      this.baseTheme = DARK_THEME;
      this.theme = this.applyCandleColorScheme(DARK_THEME);
    }
    if (options.chartStyle) this.chartStyle = options.chartStyle;
    if (options.priceAxisSide) this.priceAxisSide = options.priceAxisSide;
    if (options.showGrid !== undefined) this.showGrid = options.showGrid;
    if (options.showWatermark !== undefined) this.showWatermark = options.showWatermark;
    if (options.showCountdown !== undefined) this.showCountdown = options.showCountdown;
    if (options.showHighLowLabels !== undefined) {
      this.showHighLowLabels = options.showHighLowLabels;
    }
    if (options.showIndicatorAxisLabels !== undefined) {
      this.showIndicatorAxisLabels = options.showIndicatorAxisLabels;
    }

    this.callbacks = {
      onCrosshairMove: options.onCrosshairMove,
      onVisibleRangeChange: options.onVisibleRangeChange,
      onNeedMoreHistory: options.onNeedMoreHistory,
      onDrawingsChange: options.onDrawingsChange,
      onSelectionChange: options.onSelectionChange,
      onOrderDrag: options.onOrderDrag,
      onOrderLineDragged: options.onOrderLineDragged,
      onClosePositionClick: options.onClosePositionClick,
      onCancelOrderClick: options.onCancelOrderClick,
      onContextMenu: options.onContextMenu,
      onLayoutChange: options.onLayoutChange,
      onRenderMetrics: options.onRenderMetrics,
      onScrollStateChange: options.onScrollStateChange,
      onZoomBoxModeChange: options.onZoomBoxModeChange,
      onViewportBoundsChange: options.onViewportBoundsChange,
    };

    // Build DOM skeleton
    this.rootEl = this.doc.createElement('div');
    this.rootEl.style.position = 'relative';
    this.rootEl.style.display = 'flex';
    this.rootEl.style.flexDirection = 'column';
    this.rootEl.style.width = '100%';
    this.rootEl.style.height = '100%';
    this.rootEl.style.overflow = 'hidden';
    this.rootEl.style.userSelect = 'none';
    this.rootEl.style.backgroundColor = this.theme.bg;

    this.panesEl = this.doc.createElement('div');
    this.panesEl.style.position = 'relative';
    this.panesEl.style.flex = '1 1 auto';
    this.panesEl.style.display = 'flex';
    this.panesEl.style.flexDirection = 'column';
    this.panesEl.style.overflow = 'hidden';

    this.timeAxisRowEl = this.doc.createElement('div');
    this.timeAxisRowEl.style.display = 'flex';
    this.timeAxisRowEl.style.flexDirection = 'row';
    this.timeAxisRowEl.style.height = `${TIME_AXIS_HEIGHT}px`;
    this.timeAxisRowEl.style.flex = `0 0 ${TIME_AXIS_HEIGHT}px`;
    this.timeAxisRowEl.style.width = '100%';

    this.timeAxisCanvas = this.doc.createElement('canvas');
    this.timeAxisCanvas.style.flex = '1 1 auto';
    this.timeAxisCanvas.style.display = 'block';
    this.timeAxisBackend = createCanvasBackend(this.timeAxisCanvas);

    this.timeAxisSpacerEl = this.doc.createElement('div');
    this.timeAxisSpacerEl.style.flex = `0 0 ${PRICE_AXIS_WIDTH}px`;
    this.timeAxisSpacerEl.style.backgroundColor = this.theme.surface;
    this.timeAxisSpacerEl.style.borderTop = `1px solid ${this.theme.border}`;
    this.timeAxisSpacerEl.style.borderLeft = `1px solid ${this.theme.border}`;
    this.timeAxisSpacerEl.style.boxSizing = 'border-box';

    this.syncTimeAxisRowOrder();
    this.rootEl.appendChild(this.panesEl);
    this.rootEl.appendChild(this.timeAxisRowEl);
    this.container.appendChild(this.rootEl);

    this.scheduler = new InvalidationScheduler((level) => this.performRender(level));
    this.interaction = new InteractionController(this);
    this.interaction.attachTimeAxis(this.timeAxisCanvas);

    // Main pane
    const mainPane = new Pane(this.doc, {
      id: 'main',
      isMain: true,
      heightRatio: 1,
      priceScaleMode: options.priceScaleMode ?? 'normal',
      priceAxisSide: this.priceAxisSide,
      backendKind: this.rendererBackend,
    });
    this.panes.push(mainPane);
    this.interaction.attachPane(mainPane);
    this.rebuildPaneDOM();

    this.measureContainer();
    this.layoutPanes();

    if (typeof ResizeObserver !== 'undefined') {
      this.resizeObserver = new ResizeObserver(() => {
        const prevW = this.containerWidth;
        const prevH = this.containerHeight;
        const prevDpr = this.dpr;
        this.measureContainer();
        if (
          this.containerWidth !== prevW ||
          this.containerHeight !== prevH ||
          this.dpr !== prevDpr
        ) {
          this.requestRender('layout');
        }
      });
      this.resizeObserver.observe(this.container);
    }

    if (typeof setInterval === 'function' && typeof window !== 'undefined') {
      this.countdownTimer = setInterval(() => {
        if (!this.destroyed && this.showCountdown && this.store.length > 0) {
          const tagsByPane = this.renderPriceAxes();
          this.renderTopOverlays(tagsByPane);
        }
      }, 1000);
    }
  }

  // =========================================================================
  // Public API
  // =========================================================================

  setCallbacks(callbacks: ChartEngineCallbacks): void {
    this.callbacks = { ...this.callbacks, ...callbacks };
  }

  flushResize(): void {
    if (this.destroyed) return;
    const prevW = this.containerWidth;
    const prevH = this.containerHeight;
    const prevDpr = this.dpr;
    this.measureContainer();
    if (
      this.containerWidth !== prevW ||
      this.containerHeight !== prevH ||
      this.dpr !== prevDpr
    ) {
      this.scheduler.invalidate('layout');
      this.scheduler.flushNow();
    }
  }

  setSymbol(symbolInfo: SymbolInfo): void {
    if (this.destroyed || this.panes.length === 0) return;
    this.symbolInfo = symbolInfo;
    this.lastHistoryRequestTime = null;
    this.requestRender('full');
  }

  setInterval(interval: Interval): void {
    if (this.destroyed || this.panes.length === 0) return;
    this.interval = interval;
    this.lastHistoryRequestTime = null;
    this.requestRender('full');
  }

  getInterval(): Interval {
    return this.interval;
  }

  setBars(bars: Bar[]): void {
    if (this.destroyed || this.panes.length === 0) return;
    this.store.setBars(bars);
    this.timeScale.setBaseIndex(Math.max(0, this.store.length - 1));
    this.lastHistoryRequestTime = null;
    this.recomputeIndicators();
    this.requestRender('full');
  }

  prependBars(bars: Bar[]): number {
    if (this.destroyed || this.panes.length === 0) return 0;
    const added = this.store.prependBars(bars);
    if (added > 0) {
      this.timeScale.onBarsPrepended(added);
      this.lastHistoryRequestTime = null;
      this.recomputeIndicators();
      this.requestRender('full');
    }
    return added;
  }

  updateBar(bar: Bar): void {
    if (this.destroyed || this.panes.length === 0) return;
    const action = this.store.updateBar(bar);
    if (action === 'ignore') return;
    this.timeScale.setBaseIndex(Math.max(0, this.store.length - 1));
    this.recomputeIndicators();
    this.requestRender('full');
  }

  setTheme(theme: ChartTheme | ThemeMode): void {
    if (this.destroyed || this.panes.length === 0) return;
    const baseTheme = typeof theme === 'string' ? getThemeTokens(theme) : theme;
    this.baseTheme = baseTheme;
    this.theme = this.applyCandleColorScheme(baseTheme);
    this.syncEffectiveCrosshairOptions();
    this.applyThemeChromeColors();
    this.recomputeIndicators();
    this.requestRender('full');
  }

  setSkinRuntime(runtime: SkinChartRuntime | null): void {
    this.skinRuntime = runtime;
    if (this.destroyed) return;
    this.theme = this.applyCandleColorScheme(this.baseTheme);
    this.syncEffectiveSeriesOptions();
    this.syncEffectiveCrosshairOptions();
    if (this.panes.length === 0) return;
    this.applyThemeChromeColors();
    this.recomputeIndicators();
    this.requestRender('full');
  }

  applyAppearanceSettings(appearance: Partial<ChartAppearanceSettings>): void {
    if (this.destroyed || this.panes.length === 0) return;

    if (appearance.locale !== undefined) this.locale = appearance.locale;
    if (appearance.showGrid !== undefined) this.showGrid = appearance.showGrid;
    if (appearance.showWatermark !== undefined) this.showWatermark = appearance.showWatermark;
    if (appearance.showCountdown !== undefined) this.showCountdown = appearance.showCountdown;
    if (appearance.showHighLowLabels !== undefined) {
      this.showHighLowLabels = appearance.showHighLowLabels;
    }
    if (appearance.showIndicatorAxisLabels !== undefined) {
      this.showIndicatorAxisLabels = appearance.showIndicatorAxisLabels;
    }
    if (appearance.candleColorScheme !== undefined) {
      this.candleColorScheme = appearance.candleColorScheme;
    }
    if (appearance.priceAxisSide !== undefined && appearance.priceAxisSide !== this.priceAxisSide) {
      this.priceAxisSide = appearance.priceAxisSide;
      for (let i = 0; i < this.panes.length; i++) {
        this.panes[i].setAxisSide(this.priceAxisSide);
      }
      this.syncTimeAxisRowOrder();
      this.layoutPanes();
    }
    if (
      appearance.rendererBackend !== undefined &&
      appearance.rendererBackend !== this.rendererBackend
    ) {
      this.rendererBackend = appearance.rendererBackend;
      for (let i = 0; i < this.panes.length; i++) {
        this.panes[i].setBackendKind(this.rendererBackend);
      }
    }

    this.customBgColor = appearance.customBgColor ?? '';
    this.customCandleUpColor = appearance.candleUpColor ?? '';
    this.customCandleDownColor = appearance.candleDownColor ?? '';
    this.customGridColor = appearance.gridColor ?? '';
    this.customCrosshairColor = appearance.crosshairColor ?? '';

    this.appearanceSeriesOptions = {
      upColor: this.customCandleUpColor || undefined,
      downColor: this.customCandleDownColor || undefined,
      showCandleWick: appearance.showCandleWick ?? true,
      wickUpColor: appearance.wickUpColor || undefined,
      wickDownColor: appearance.wickDownColor || undefined,
      showCandleBorder: appearance.showCandleBorder ?? true,
      borderUpColor: appearance.borderUpColor || undefined,
      borderDownColor: appearance.borderDownColor || undefined,
      showLastPriceLine: appearance.showLastPriceLine ?? true,
      lastPriceLineStyle: appearance.lastPriceLineStyle ?? 'dashed',
    };
    this.syncEffectiveSeriesOptions();

    const gridMode: GridMode =
      appearance.showGrid === false
        ? 'none'
        : (appearance.gridMode ?? 'both');
    this.gridOptions = {
      mode: gridMode,
      style: (appearance.gridStyle ?? 'solid') as LineDashStyle,
      color: this.customGridColor || undefined,
    };

    this.crosshairOptions = {
      visible: appearance.crosshairVisible ?? true,
      style: (appearance.crosshairStyle ?? 'dashed') as LineDashStyle,
      width: appearance.crosshairWidth ?? 1,
      color: this.customCrosshairColor || undefined,
      monoFontFamily: this.monoFontFamily,
      centerImage: this.skinRuntime?.crosshairCenterImage ?? null,
      centerImageSize: this.skinRuntime?.crosshairCenterSize,
    };

    this.tradingVisibility = {
      showPositions: appearance.showPositionsOnChart ?? true,
      showOrders: appearance.showOrdersOnChart ?? true,
      showAlerts: appearance.showAlertsOnChart ?? true,
    };

    this.timezoneOffsetHours = appearance.timezoneOffsetHours ?? 0;
    this.watermarkOpacity = appearance.watermarkOpacity ?? 0.06;
    this.axisFontSize = appearance.axisFontSize ?? 0;
    this.showLastPriceLabel = appearance.showLastPriceLabel ?? true;
    this.showQuoteCurrencyBadge = appearance.showQuoteCurrencyBadge ?? true;
    this.noOverlappingLabels = appearance.noOverlappingLabels ?? true;
    this.highLowLabelMode =
      appearance.showHighLowLabels === false
        ? 'none'
        : (appearance.highLowLabelMode ?? 'name_value');
    this.indicatorAxisLabelMode =
      appearance.showIndicatorAxisLabels === false
        ? 'none'
        : (appearance.indicatorAxisLabelMode ?? 'name_value');
    this.showBidAskLines = Boolean(appearance.showBidAskLines);
    this.showDayOfWeek = Boolean(appearance.showDayOfWeek);
    this.dateFormat = appearance.dateFormat ?? 'locale';

    if (appearance.animationSpeed !== undefined) {
      this.animationScale = resolveAnimationScale(appearance.animationSpeed);
      if (this.animationScale <= 0) {
        this.indicatorAnimStarts.clear();
        this.orderflowAnimStarts.clear();
      }
    }

    const nextFontStack = resolveFontStack(appearance.fontFamily ?? 'system');
    const fontChanged =
      nextFontStack.ui !== this.uiFontFamily ||
      nextFontStack.mono !== this.monoFontFamily;
    this.uiFontFamily = nextFontStack.ui;
    this.monoFontFamily = nextFontStack.mono;
    this.crosshairOptions = {
      ...this.crosshairOptions,
      monoFontFamily: this.monoFontFamily,
    };
    if (fontChanged && typeof document !== 'undefined' && document.fonts?.ready) {
      void document.fonts.ready.then(() => {
        if (!this.destroyed) {
          this.requestRender('full');
        }
      });
    }

    if (appearance.rightOffsetBars !== undefined) {
      this.timeScale.defaultRightOffset = appearance.rightOffsetBars;
    }

    const inverted = Boolean(appearance.priceScaleInverted);
    const topMargin =
      appearance.topMarginPct !== undefined
        ? Math.max(0.01, Math.min(0.4, appearance.topMarginPct / 100))
        : undefined;
    const bottomMargin =
      appearance.bottomMarginPct !== undefined
        ? Math.max(0.01, Math.min(0.4, appearance.bottomMarginPct / 100))
        : undefined;

    for (let i = 0; i < this.panes.length; i++) {
      const ps = this.panes[i].priceScale;
      if (this.panes[i].isMain) {
        ps.inverted = inverted;
      }
      if (topMargin !== undefined) ps.topMargin = topMargin;
      if (bottomMargin !== undefined) ps.bottomMargin = bottomMargin;
    }

    this.theme = this.applyCandleColorScheme(this.baseTheme);
    this.syncEffectiveCrosshairOptions();
    this.rootEl.style.backgroundColor = this.theme.bg;
    this.recomputeIndicators();
    this.requestRender('full');
  }

  getTheme(): ChartTheme {
    return this.theme;
  }

  setShowGrid(show: boolean): void {
    this.showGrid = show;
    this.requestRender('full');
  }

  setShowWatermark(show: boolean): void {
    this.showWatermark = show;
    this.requestRender('full');
  }

  setShowCountdown(show: boolean): void {
    this.showCountdown = show;
    this.requestRender('light');
  }

  setLocale(locale: Locale): void {
    if (this.locale === locale) return;
    this.locale = locale;
    this.requestRender('full');
  }

  getLocale(): Locale {
    return this.locale;
  }

  setShowHighLowLabels(show: boolean): void {
    this.showHighLowLabels = show;
    this.requestRender('light');
  }

  setShowIndicatorAxisLabels(show: boolean): void {
    this.showIndicatorAxisLabels = show;
    this.requestRender('light');
  }

  setZoomBoxMode(active: boolean): void {
    if (this.zoomBoxMode === active) return;
    this.zoomBoxMode = active;
    if (!active) {
      this.zoomBoxRect = null;
      this.zoomBoxPaneId = null;
    }
    for (let i = 0; i < this.panes.length; i++) {
      this.panes[i].plotContainerEl.style.cursor =
        active || this.activeTool ? 'crosshair' : 'default';
    }
    this.callbacks.onZoomBoxModeChange?.(active);
    this.requestRender('light');
  }

  getZoomBoxMode(): boolean {
    return this.zoomBoxMode;
  }

  setZoomBoxRect(rect: ZoomBoxRect | null, paneId?: string | null): void {
    this.zoomBoxRect = rect;
    this.zoomBoxPaneId = rect ? (paneId ?? this.getMainPane()?.id ?? null) : null;
  }

  applyTimeRangePreset(preset: TimeRangePreset): void {
    if (this.destroyed || this.panes.length === 0) return;
    const width = this.getMainPane().plotWidth || this.containerWidth - this.getAxisWidth();
    this.timeScale.applyTimeRangePreset(preset, this.store, this.interval, width);
    this.requestRender('full');
    this.notifyVisibleRangeChange();
  }

  isScrolledAwayFromRealtime(): boolean {
    if (this.destroyed || this.panes.length === 0 || this.store.length === 0) {
      return false;
    }
    const plotW = this.getMainPane().plotWidth || this.containerWidth - this.getAxisWidth();
    if (plotW <= 0) return false;
    const latestX = this.timeScale.indexToX(this.store.length - 1, plotW);
    const visibleBars = plotW / this.timeScale.barSpacing;
    return (
      latestX > plotW + 12 ||
      this.timeScale.rightOffset < -2 ||
      this.timeScale.rightOffset > visibleBars + 10
    );
  }

  setCandleColorScheme(scheme: CandleColorScheme): void {
    this.candleColorScheme = scheme;
    this.theme = this.applyCandleColorScheme(this.theme);
    this.recomputeIndicators();
    this.requestRender('full');
  }

  getCandleColorScheme(): CandleColorScheme {
    return this.candleColorScheme;
  }

  setRendererBackend(kind: RendererBackendKind): void {
    this.rendererBackend = kind;
    for (let i = 0; i < this.panes.length; i++) {
      this.panes[i].setBackendKind(kind);
    }
    this.requestRender('full');
  }

  getRendererBackend(): RendererBackendKind {
    return this.rendererBackend;
  }

  setChartStyle(style: ChartStyle): void {
    this.chartStyle = style;
    this.requestRender('full');
  }

  setPriceScaleMode(mode: PriceScaleMode): void {
    if (this.destroyed || this.panes.length === 0) return;
    this.setPanePriceScaleMode(this.getMainPane().id, mode);
  }

  setPanePriceScaleMode(paneId: string, mode: PriceScaleMode): void {
    if (this.destroyed || this.panes.length === 0) return;
    const pane = this.panes.find((p) => p.id === paneId);
    if (!pane) return;
    pane.priceScale.mode = mode;
    pane.priceScale.resetAutoScale();
    this.notifyLayoutChange();
    this.requestRender('full');
  }

  setPriceAxisSide(side: PriceAxisSide): void {
    if (this.destroyed || this.panes.length === 0) return;
    this.priceAxisSide = side;
    for (let i = 0; i < this.panes.length; i++) {
      this.panes[i].setAxisSide(side);
    }
    this.syncTimeAxisRowOrder();
    this.layoutPanes();
    this.requestRender('full');
  }

  toggleAutoScale(): boolean {
    if (this.destroyed || this.panes.length === 0) return true;
    return this.togglePaneAutoScale(this.getMainPane().id);
  }

  togglePaneAutoScale(paneId: string): boolean {
    if (this.destroyed || this.panes.length === 0) return true;
    const pane = this.panes.find((p) => p.id === paneId);
    if (!pane) return true;
    pane.priceScale.autoScale = !pane.priceScale.autoScale;
    this.notifyLayoutChange();
    this.requestRender('full');
    return pane.priceScale.autoScale;
  }

  fitContent(): void {
    if (this.destroyed || this.panes.length === 0) return;
    const width = this.getMainPane().plotWidth || this.containerWidth - this.getAxisWidth();
    this.timeScale.fitContent(width, this.store.length);
    this.requestRender('full');
    this.notifyVisibleRangeChange();
  }

  resetChartView(): void {
    if (this.destroyed || this.panes.length === 0) return;
    const width = this.getMainPane().plotWidth || this.containerWidth - this.getAxisWidth();
    this.timeScale.fitContent(width, this.store.length);
    for (let i = 0; i < this.panes.length; i++) {
      this.panes[i].priceScale.resetAutoScale();
    }
    this.notifyLayoutChange();
    this.requestRender('full');
    this.notifyVisibleRangeChange();
  }

  zoomPrice(factor: number): void {
    if (this.destroyed || this.panes.length === 0 || !(factor > 0) || !Number.isFinite(factor)) {
      return;
    }
    const main = this.getMainPane();
    if (main.height <= 0) return;
    main.priceScale.zoomAtY(factor, main.height * 0.5, main.height);
    this.notifyLayoutChange();
    this.requestRender('full');
  }

  zoomTime(factor: number): void {
    if (this.destroyed || this.panes.length === 0 || !(factor > 0) || !Number.isFinite(factor)) {
      return;
    }
    const main = this.getMainPane();
    const width = main.plotWidth || this.containerWidth - this.getAxisWidth();
    if (width <= 0) return;
    this.timeScale.zoom(factor, width * 0.5, width);
    this.timeScale.clampOffset(width, this.store.length);
    this.notifyVisibleRangeChange();
    this.requestRender('full');
  }

  isMainAutoScale(): boolean {
    if (this.destroyed || this.panes.length === 0) return true;
    return this.getMainPane().priceScale.autoScale;
  }

  scrollToRealTime(): void {
    if (this.destroyed || this.panes.length === 0) return;
    this.timeScale.scrollToRealTime();
    this.requestRender('full');
    this.notifyVisibleRangeChange();
  }

  setIndicators(configs: IndicatorConfig[]): void {
    if (this.destroyed || this.panes.length === 0) return;
    const prevVisibleMap = new Map(
      this.indicatorConfigs.map((c) => [c.id, c.visible]),
    );
    const activeIds = new Set<string>();
    const animate = this.hasReceivedIndicators && this.canAnimate();
    const now = animate ? this.nowMs() : 0;

    for (let i = 0; i < configs.length; i++) {
      const cfg = configs[i];
      if (cfg.visible) {
        activeIds.add(cfg.id);
        if (animate && prevVisibleMap.get(cfg.id) !== true) {
          this.indicatorAnimStarts.set(cfg.id, now);
        }
      }
    }
    for (const id of this.indicatorAnimStarts.keys()) {
      if (!activeIds.has(id)) {
        this.indicatorAnimStarts.delete(id);
      }
    }
    this.hasReceivedIndicators = true;

    this.indicatorConfigs = configs.map((c) => ({ ...c, params: { ...c.params } }));
    this.syncPanesWithIndicators();
    this.recomputeIndicators();
    this.layoutPanes();
    this.requestRender('layout');
  }

  getIndicatorValuesAt(index: number) {
    return this.indicatorEngine.getValuesAt(index);
  }

  setDrawings(drawings: DrawingObject[]): void {
    this.drawingManager.setDrawings(drawings);
    this.requestRender('full');
  }

  getDrawings(): DrawingObject[] {
    return this.drawingManager.getDrawings();
  }

  setActiveTool(tool: DrawingType | null): void {
    if (tool && this.zoomBoxMode) {
      this.setZoomBoxMode(false);
    }
    this.activeTool = tool;
    if (!tool) {
      this.draftDrawing = null;
    }
    for (let i = 0; i < this.panes.length; i++) {
      this.panes[i].plotContainerEl.style.cursor =
        tool || this.zoomBoxMode ? 'crosshair' : 'default';
    }
    this.requestRender('light');
  }

  getActiveTool(): DrawingType | null {
    return this.activeTool;
  }

  setMagnetMode(mode: MagnetMode): void {
    this.magnetMode = mode;
  }

  getMagnetMode(): MagnetMode {
    return this.magnetMode;
  }

  selectDrawing(id: string | null): void {
    this.drawingManager.selectDrawing(id);
    this.notifySelectionChange(this.drawingManager.getSelectedId());
    this.requestRender('full');
  }

  deleteSelectedDrawing(): boolean {
    const deleted = this.drawingManager.deleteSelected();
    if (deleted) {
      this.notifySelectionChange(null);
      this.notifyDrawingsChange();
      this.requestRender('full');
    }
    return deleted;
  }

  updateDrawingStyle(id: string, partialStyle: Partial<DrawingStyle>): boolean {
    const updated = this.drawingManager.updateDrawingStyle(id, partialStyle);
    if (updated) {
      this.notifyDrawingsChange();
      this.requestRender('full');
    }
    return updated;
  }

  setHideAllDrawings(hidden: boolean): void {
    this.hideAllDrawings = hidden;
    this.requestRender('full');
  }

  getHideAllDrawings(): boolean {
    return this.hideAllDrawings;
  }

  setLockAllDrawings(locked: boolean): void {
    this.lockAllDrawings = locked;
    this.requestRender('full');
  }

  getLockAllDrawings(): boolean {
    return this.lockAllDrawings;
  }

  toggleDrawingLocked(id: string): boolean {
    const existing = this.drawingManager.getDrawing(id);
    if (!existing) return false;
    const updated: DrawingObject = { ...existing, locked: !existing.locked };
    const ok = this.drawingManager.updateDrawing(updated);
    if (ok) {
      this.notifyDrawingsChange();
      this.requestRender('full');
    }
    return ok;
  }

  toggleDrawingVisible(id: string): boolean {
    const existing = this.drawingManager.getDrawing(id);
    if (!existing) return false;
    const updated: DrawingObject = { ...existing, visible: !existing.visible };
    const ok = this.drawingManager.updateDrawing(updated);
    if (ok) {
      this.notifyDrawingsChange();
      this.requestRender('full');
    }
    return ok;
  }

  cloneDrawing(id: string): DrawingObject | null {
    const existing = this.drawingManager.getDrawing(id);
    if (!existing) return null;

    const pane = this.panes.find((p) => p.id === existing.paneId) ?? this.getMainPane();
    const stepSec = intervalToSeconds(this.interval);
    const timeOffset = stepSec * 2;
    const refPrice = existing.points[0]?.price ?? 0;
    const span = pane.priceScale.maxPrice - pane.priceScale.minPrice;
    const inScaleRange =
      span > 0 &&
      refPrice >= pane.priceScale.minPrice * 0.5 &&
      refPrice <= pane.priceScale.maxPrice * 1.5;
    const priceOffset = inScaleRange
      ? span * 0.025
      : Math.max(this.getPaneMinMove(pane), Math.abs(refPrice || 1) * 0.005);

    const newId = `drw_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
    const cloned: DrawingObject = {
      ...existing,
      id: newId,
      points: existing.points.map((pt) => ({
        ...pt,
        time: pt.time + timeOffset,
        price: pt.price + priceOffset,
        logicalFallback: pt.logicalFallback !== undefined ? pt.logicalFallback + 2 : undefined,
      })),
      style: { ...existing.style },
      visible: true,
      locked: false,
      zIndex: this.drawingManager.allocateZIndex(),
      createdAt: Date.now(),
    };

    const added = this.drawingManager.addDrawing(cloned);
    this.drawingManager.selectDrawing(added.id);
    this.notifySelectionChange(added.id);
    this.notifyDrawingsChange();
    this.requestRender('full');
    return added;
  }

  updateDrawingText(id: string, text: string): boolean {
    const existing = this.drawingManager.getDrawing(id);
    if (!existing) return false;
    const updated: DrawingObject = { ...existing, text };
    const ok = this.drawingManager.updateDrawing(updated);
    if (ok) {
      this.notifyDrawingsChange();
      this.requestRender('full');
    }
    return ok;
  }

  updateDrawing(drawing: DrawingObject): boolean {
    const ok = this.drawingManager.updateDrawing(drawing);
    if (ok) {
      this.notifyDrawingsChange();
      this.requestRender('full');
    }
    return ok;
  }

  undo(): boolean {
    const ok = this.drawingManager.undo();
    if (ok) {
      this.notifySelectionChange(this.drawingManager.getSelectedId());
      this.notifyDrawingsChange();
      this.requestRender('full');
    }
    return ok;
  }

  redo(): boolean {
    const ok = this.drawingManager.redo();
    if (ok) {
      this.notifySelectionChange(this.drawingManager.getSelectedId());
      this.notifyDrawingsChange();
      this.requestRender('full');
    }
    return ok;
  }

  canUndo(): boolean {
    return this.drawingManager.canUndo();
  }

  canRedo(): boolean {
    return this.drawingManager.canRedo();
  }

  setTradingOverlays(
    positions: PaperPosition[],
    orders: PaperOrder[],
    alerts: AlertRule[],
  ): void {
    this.positions = positions.slice();
    this.orders = orders.slice();
    this.alerts = alerts.slice();
    this.requestRender('full');
  }

  setOrderflowOverlaySettings(settings: OrderflowOverlaySettings): void {
    if (this.destroyed) return;
    const prev = this.orderflowSettings;
    if (!prev.showOrderbookHeatmap && settings.showOrderbookHeatmap) {
      this.startOrderflowAnim('obHeatmap');
    }
    if (!prev.showLiquidationHeatmap && settings.showLiquidationHeatmap) {
      this.startOrderflowAnim('liqHeatmap');
    }
    if (!prev.showLiquidationMap && settings.showLiquidationMap) {
      this.startOrderflowAnim('liqMap');
    }
    if (!prev.showOrderbookWalls && settings.showOrderbookWalls) {
      this.startOrderflowAnim('obWalls');
    }
    if (!prev.showLiquidationEvents && settings.showLiquidationEvents) {
      this.startOrderflowAnim('liqEvents');
    }
    this.orderflowSettings = {
      ...settings,
      exchanges: Array.isArray(settings.exchanges) ? settings.exchanges.slice() : [],
    };
    this.requestRender('full');
  }

  setShowSeries(visible: boolean): void {
    if (this.destroyed || this.showSeries === visible) return;
    this.showSeries = visible;
    this.requestRender('full');
  }

  getShowSeries(): boolean {
    return this.showSeries;
  }

  setOrderbookHeatmap(matrix: OrderbookHeatmapMatrix | null): void {
    if (this.destroyed) return;
    const hadData = Boolean(
      this.orderbookHeatmap &&
        Array.isArray(this.orderbookHeatmap.columns) &&
        this.orderbookHeatmap.columns.length > 0,
    );
    const hasNext = Boolean(
      matrix && Array.isArray(matrix.columns) && matrix.columns.length > 0,
    );
    if (!hadData && hasNext) {
      this.startOrderflowAnim('obHeatmap');
    }
    this.orderbookHeatmap = matrix;
    this.requestRender('full');
  }

  appendOrderbookHeatmapColumn(
    col: OrderbookHeatmapColumn,
    meta?: { priceMin: number; priceStep: number; binCount?: number },
  ): void {
    if (this.destroyed || !col) return;
    const safeCol: OrderbookHeatmapColumn = {
      time: col.time,
      bids: Array.isArray(col.bids) ? col.bids : [],
      asks: Array.isArray(col.asks) ? col.asks : [],
    };
    const stats = ChartEngine.inspectColumnStats(safeCol.bids, safeCol.asks);
    if (!this.orderbookHeatmap) {
      const priceMin = meta?.priceMin ?? 0;
      const priceStep = meta?.priceStep && meta.priceStep > 0 ? meta.priceStep : 1;
      const binCount = meta?.binCount ?? Math.max(1, stats.maxBin + 1);
      this.orderbookHeatmap = {
        symbol: this.symbolInfo.symbol,
        marketType: this.orderflowSettings.marketType,
        exchanges: this.orderflowSettings.exchanges.slice(),
        interval: mapIntervalToHeatmapInterval(this.interval),
        from: safeCol.time,
        to: safeCol.time,
        priceMin,
        priceMax: priceMin + binCount * priceStep,
        priceStep,
        binCount,
        p95Usd: Math.max(1, stats.maxUsd * 0.85),
        maxUsd: Math.max(1, stats.maxUsd),
        columns: [safeCol],
      };
    } else {
      this.upsertMatrixColumn(this.orderbookHeatmap, safeCol, stats, meta);
    }
    this.requestRender('full');
  }

  setLiquidationHeatmap(matrix: LiquidationHeatmapMatrix | null): void {
    if (this.destroyed) return;
    const hadData = Boolean(
      this.liquidationHeatmap &&
        Array.isArray(this.liquidationHeatmap.columns) &&
        this.liquidationHeatmap.columns.length > 0,
    );
    const hasNext = Boolean(
      matrix && Array.isArray(matrix.columns) && matrix.columns.length > 0,
    );
    if (!hadData && hasNext) {
      this.startOrderflowAnim('liqHeatmap');
    }
    this.liquidationHeatmap = matrix;
    this.requestRender('full');
  }

  appendLiquidationHeatmapColumn(
    col: LiquidationHeatmapColumn,
    meta?: { priceMin: number; priceStep: number; binCount?: number },
  ): void {
    if (this.destroyed || !col) return;
    const safeCol: LiquidationHeatmapColumn = {
      time: col.time,
      longCells: Array.isArray(col.longCells) ? col.longCells : [],
      shortCells: Array.isArray(col.shortCells) ? col.shortCells : [],
    };
    const stats = ChartEngine.inspectColumnStats(safeCol.longCells, safeCol.shortCells);
    if (!this.liquidationHeatmap) {
      const priceMin = meta?.priceMin ?? 0;
      const priceStep = meta?.priceStep && meta.priceStep > 0 ? meta.priceStep : 1;
      const binCount = meta?.binCount ?? Math.max(1, stats.maxBin + 1);
      this.liquidationHeatmap = {
        symbol: this.symbolInfo.symbol,
        window: this.orderflowSettings.liquidationWindow,
        exchanges: this.orderflowSettings.exchanges.slice(),
        interval: mapIntervalToHeatmapInterval(this.interval),
        from: safeCol.time,
        to: safeCol.time,
        priceMin,
        priceMax: priceMin + binCount * priceStep,
        priceStep,
        binCount,
        p95Usd: Math.max(1, stats.maxUsd * 0.85),
        maxUsd: Math.max(1, stats.maxUsd),
        columns: [safeCol],
      };
    } else {
      this.upsertMatrixColumn(this.liquidationHeatmap, safeCol, stats, meta);
    }
    this.requestRender('full');
  }

  setLiquidationMap(snapshot: LiquidationMapSnapshot | null): void {
    if (this.destroyed) return;
    if (!this.liquidationMap && snapshot) {
      this.startOrderflowAnim('liqMap');
    }
    this.liquidationMap = snapshot;
    this.requestRender('full');
  }

  setOrderbookDepth(snapshot: OrderbookDepthSnapshot | null): void {
    if (this.destroyed) return;
    if (!this.orderbookDepth && snapshot) {
      this.startOrderflowAnim('obWalls');
    }
    this.orderbookDepth = snapshot;
    this.requestRender('full');
  }

  setLiquidationEvents(events: LiquidationEvent[]): void {
    if (this.destroyed) return;
    const next = Array.isArray(events) ? events.slice() : [];
    if (this.liquidationEvents.length === 0 && next.length > 0) {
      this.startOrderflowAnim('liqEvents');
    }
    this.liquidationEvents = next;
    this.requestRender('full');
  }

  appendLiquidationEvent(event: LiquidationEvent): void {
    if (this.destroyed) return;
    const idx = this.liquidationEvents.findIndex((e) => e.id === event.id);
    if (idx >= 0) {
      this.liquidationEvents[idx] = event;
    } else {
      this.liquidationEvents.push(event);
      if (this.liquidationEvents.length > 2000) {
        this.liquidationEvents.shift();
      }
    }
    this.requestRender('full');
  }

  clearOrderflowData(): void {
    if (this.destroyed) return;
    this.orderbookHeatmap = null;
    this.liquidationHeatmap = null;
    this.liquidationMap = null;
    this.orderbookDepth = null;
    this.liquidationEvents = [];
    this.orderflowAnimStarts.clear();
    this.requestRender('full');
  }

  private canAnimate(): boolean {
    return (
      this.animationScale > 0 &&
      typeof window !== 'undefined' &&
      typeof requestAnimationFrame === 'function' &&
      !window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
    );
  }

  private nowMs(): number {
    return typeof performance !== 'undefined' ? performance.now() : Date.now();
  }

  private startOrderflowAnim(
    key: 'obHeatmap' | 'liqHeatmap' | 'liqMap' | 'obWalls' | 'liqEvents',
  ): void {
    if (this.canAnimate()) {
      this.orderflowAnimStarts.set(key, this.nowMs());
    }
  }

  private sampleOrderflowProgress(
    key: 'obHeatmap' | 'liqHeatmap' | 'liqMap' | 'obWalls' | 'liqEvents',
    now: number,
  ): number {
    const start = this.orderflowAnimStarts.get(key);
    if (start === undefined) return 1;
    const duration = Math.max(1, 300 * this.animationScale);
    const t = Math.min(1, Math.max(0, (now - start) / duration));
    if (t >= 1) {
      this.orderflowAnimStarts.delete(key);
      return 1;
    }
    this.hasActiveCanvasAnim = true;
    return 1 - Math.pow(1 - t, 3);
  }

  getViewportBounds(): ViewportBounds | null {
    if (this.destroyed || this.panes.length === 0 || this.store.length === 0) return null;
    const main = this.getMainPane();
    if (main.plotWidth <= 0 || main.height <= 0) return null;

    const logical = this.timeScale.getVisibleLogicalRange(main.plotWidth);
    const fromTime = this.timeScale.indexToTime(logical.from, this.store, this.interval);
    const toTime = this.timeScale.indexToTime(logical.to, this.store, this.interval);
    if (fromTime === null || toTime === null) return null;

    const priceMin = Math.min(main.priceScale.minPrice, main.priceScale.maxPrice);
    const priceMax = Math.max(main.priceScale.minPrice, main.priceScale.maxPrice);
    return {
      from: Math.min(fromTime, toTime),
      to: Math.max(fromTime, toTime),
      priceMin,
      priceMax,
    };
  }

  private static inspectColumnStats(
    a: readonly [number, number][],
    b: readonly [number, number][],
  ): { maxBin: number; maxUsd: number } {
    let maxBin = 0;
    let maxUsd = 0;
    for (let i = 0; i < a.length; i++) {
      if (a[i][0] > maxBin) maxBin = a[i][0];
      if (a[i][1] > maxUsd) maxUsd = a[i][1];
    }
    for (let i = 0; i < b.length; i++) {
      if (b[i][0] > maxBin) maxBin = b[i][0];
      if (b[i][1] > maxUsd) maxUsd = b[i][1];
    }
    return { maxBin, maxUsd };
  }

  private upsertMatrixColumn<TCol extends { time: number }>(
    matrix: {
      from: number;
      to: number;
      priceMin: number;
      priceMax: number;
      priceStep: number;
      binCount: number;
      p95Usd: number;
      maxUsd: number;
      columns: TCol[];
    },
    col: TCol,
    stats: { maxBin: number; maxUsd: number },
    meta?: { priceMin: number; priceStep: number; binCount?: number },
  ): void {
    if (meta) {
      matrix.priceMin = meta.priceMin;
      if (meta.priceStep > 0) matrix.priceStep = meta.priceStep;
      if (meta.binCount !== undefined) {
        matrix.binCount = meta.binCount;
      } else if (stats.maxBin + 1 > matrix.binCount) {
        matrix.binCount = stats.maxBin + 1;
      }
      matrix.priceMax = matrix.priceMin + matrix.binCount * matrix.priceStep;
    } else if (stats.maxBin + 1 > matrix.binCount) {
      matrix.binCount = stats.maxBin + 1;
      matrix.priceMax = matrix.priceMin + matrix.binCount * matrix.priceStep;
    }

    const cols = matrix.columns;
    if (cols.length === 0 || col.time > cols[cols.length - 1].time) {
      cols.push(col);
      if (cols.length > 1500) {
        cols.shift();
      }
    } else if (col.time === cols[cols.length - 1].time) {
      cols[cols.length - 1] = col;
    } else {
      let idx = cols.length - 1;
      while (idx >= 0 && cols[idx].time > col.time) {
        idx--;
      }
      if (idx >= 0 && cols[idx].time === col.time) {
        cols[idx] = col;
      } else {
        cols.splice(idx + 1, 0, col);
      }
    }

    matrix.from = cols[0].time;
    matrix.to = cols[cols.length - 1].time;
    if (stats.maxUsd > matrix.maxUsd) {
      matrix.maxUsd = stats.maxUsd;
    }
    if (matrix.p95Usd <= 0 && stats.maxUsd > 0) {
      matrix.p95Usd = stats.maxUsd * 0.85;
    }
  }

  /**
   * Synchronizes crosshair from an external chart without re-emitting onCrosshairMove.
   */
  syncCrosshair(time: number | null, price?: number | null): void {
    if (this.destroyed || this.panes.length === 0) return;
    if (time === null || this.store.length === 0) {
      this.crosshairX = null;
      this.crosshairY = null;
      this.crosshairPaneId = null;
      this.crosshairTime = null;
      this.crosshairPrice = null;
      this.requestRender('light');
      return;
    }

    const main = this.getMainPane();
    const logicalIdx = pointToLogicalIndex({ time, price: 0 }, this.store, this.interval);
    const roundedIdx = Math.round(logicalIdx);
    const inStoreBounds = roundedIdx >= 0 && roundedIdx < this.store.length;

    if (inStoreBounds) {
      this.crosshairX = this.timeScale.indexToX(roundedIdx, main.plotWidth);
      this.crosshairTime = this.store.times[roundedIdx];
    } else {
      this.crosshairX = this.timeScale.indexToX(logicalIdx, main.plotWidth);
      this.crosshairTime = time;
    }
    if (price !== undefined && price !== null) {
      this.crosshairY = main.priceScale.priceToY(price, main.height);
      this.crosshairPrice = price;
      this.crosshairPaneId = main.id;
    } else {
      this.crosshairY = null;
      this.crosshairPrice = null;
      this.crosshairPaneId = main.id;
    }
    this.requestRender('light');
  }

  /**
   * Synchronizes visible logical range from an external chart without re-emitting onVisibleRangeChange.
   */
  syncVisibleRange(from: number, to: number): void {
    if (this.destroyed || this.panes.length === 0) return;
    const width = this.getMainPane().plotWidth || this.containerWidth - this.getAxisWidth();
    this.timeScale.setVisibleLogicalRange(from, to, width);
    this.requestRender('full');
  }

  getVisibleLogicalRange(): LogicalRange {
    if (this.destroyed || this.panes.length === 0) return { from: 0, to: 0 };
    const width = this.getMainPane().plotWidth || this.containerWidth - this.getAxisWidth();
    return this.timeScale.getVisibleLogicalRange(width);
  }

  getPaneRects(): PaneRectInfo[] {
    if (this.maximizedPaneId) {
      const maxPane = this.panes.find((p) => p.id === this.maximizedPaneId);
      if (maxPane) {
        return [
          {
            id: maxPane.id,
            isMain: maxPane.isMain,
            top: 0,
            height: maxPane.height,
            collapsed: false,
            maximized: true,
            autoScale: maxPane.priceScale.autoScale,
            priceScaleMode: maxPane.priceScale.mode,
          },
        ];
      }
    }
    const rects: PaneRectInfo[] = [];
    let top = 0;
    for (let i = 0; i < this.panes.length; i++) {
      const p = this.panes[i];
      rects.push({
        id: p.id,
        isMain: p.isMain,
        top,
        height: p.height,
        collapsed: p.collapsed,
        autoScale: p.priceScale.autoScale,
        priceScaleMode: p.priceScale.mode,
      });
      top += p.height;
      if (i < this.panes.length - 1) {
        top += DIVIDER_HEIGHT;
      }
    }
    return rects;
  }

  notifyLayoutChange(): void {
    if (this.destroyed || this.panes.length === 0) return;
    this.callbacks.onLayoutChange?.(this.getPaneRects());
  }

  collapsePane(paneId: string, collapsed?: boolean): void {
    const pane = this.panes.find((p) => p.id === paneId && !p.isMain);
    if (!pane) return;
    pane.collapsed = collapsed ?? !pane.collapsed;
    this.layoutPanes();
    this.requestRender('layout');
  }

  movePane(paneId: string, direction: 'up' | 'down'): boolean {
    const idx = this.panes.findIndex((p) => p.id === paneId);
    if (idx === -1) return false;
    const swapIdx = direction === 'up' ? idx - 1 : idx + 1;
    if (swapIdx < 0 || swapIdx >= this.panes.length) return false;
    const next = [...this.panes];
    const tmp = next[idx];
    next[idx] = next[swapIdx];
    next[swapIdx] = tmp;
    this.panes = next;
    this.rebuildPaneDOM();
    this.layoutPanes();
    this.requestRender('layout');
    return true;
  }

  toggleMaximizePane(paneId: string): boolean {
    if (!this.panes.some((p) => p.id === paneId)) return false;
    this.maximizedPaneId = this.maximizedPaneId === paneId ? null : paneId;
    this.layoutPanes();
    this.requestRender('layout');
    return this.maximizedPaneId === paneId;
  }

  getMaximizedPaneId(): string | null {
    return this.maximizedPaneId;
  }

  removeSubPane(paneId: string): void {
    const pane = this.panes.find((p) => p.id === paneId && !p.isMain);
    if (!pane) return;
    this.indicatorConfigs = this.indicatorConfigs.filter(
      (c) => (c.paneId ?? `sub_${c.id}`) !== paneId,
    );
    this.syncPanesWithIndicators();
    this.recomputeIndicators();
    this.layoutPanes();
    this.requestRender('layout');
  }

  reorderSubPanes(orderedSubPaneIds: string[]): void {
    const main = this.getMainPane();
    const subMap = new Map(this.panes.filter((p) => !p.isMain).map((p) => [p.id, p]));
    const next: Pane[] = [main];
    for (let i = 0; i < orderedSubPaneIds.length; i++) {
      const p = subMap.get(orderedSubPaneIds[i]);
      if (p) {
        next.push(p);
        subMap.delete(orderedSubPaneIds[i]);
      }
    }
    for (const remaining of subMap.values()) {
      next.push(remaining);
    }
    this.panes = next;
    this.rebuildPaneDOM();
    this.layoutPanes();
    this.requestRender('layout');
  }

  exportDataURL(): string {
    if (this.destroyed || this.panes.length === 0) return '';
    this.scheduler.flushNow();
    const outCanvas = this.doc.createElement('canvas');
    const totalW = Math.max(1, Math.round(this.containerWidth * this.dpr));
    const totalH = Math.max(1, Math.round(this.containerHeight * this.dpr));
    outCanvas.width = totalW;
    outCanvas.height = totalH;

    const ctx = outCanvas.getContext('2d');
    if (!ctx) return '';

    ctx.fillStyle = this.theme.bg;
    ctx.fillRect(0, 0, totalW, totalH);

    const axisW = this.getAxisWidth();
    let yCursor = 0;
    const visiblePanes =
      this.maximizedPaneId && this.panes.some((p) => p.id === this.maximizedPaneId)
        ? this.panes.filter((p) => p.id === this.maximizedPaneId)
        : this.panes;

    for (let i = 0; i < visiblePanes.length; i++) {
      const pane = visiblePanes[i];
      (pane.mainBackend as { flush?: () => void }).flush?.();
      const paneH = Math.round(pane.height * this.dpr);
      const plotW = Math.round(pane.plotWidth * this.dpr);
      const axisPxW = Math.round(axisW * this.dpr);

      const plotX = this.priceAxisSide === 'left' ? axisPxW : 0;
      const axisX = this.priceAxisSide === 'left' ? 0 : plotW;

      ctx.drawImage(pane.bgCanvas, plotX, yCursor, plotW, paneH);
      ctx.drawImage(pane.mainCanvas, plotX, yCursor, plotW, paneH);
      if (pane.backendKind === 'webgl2') {
        ctx.drawImage(pane.textOverlayCanvas, plotX, yCursor, plotW, paneH);
      }
      ctx.drawImage(pane.topCanvas, plotX, yCursor, plotW, paneH);
      if (axisPxW > 0) {
        ctx.drawImage(pane.priceAxisCanvas, axisX, yCursor, axisPxW, paneH);
      }

      yCursor += paneH;
      if (i < visiblePanes.length - 1) {
        ctx.fillStyle = this.theme.border;
        ctx.fillRect(0, yCursor, totalW, Math.round(DIVIDER_HEIGHT * this.dpr));
        yCursor += Math.round(DIVIDER_HEIGHT * this.dpr);
      }
    }

    const timeH = Math.round(TIME_AXIS_HEIGHT * this.dpr);
    const timePlotW = Math.round((this.containerWidth - axisW) * this.dpr);
    const timeX = this.priceAxisSide === 'left' ? Math.round(axisW * this.dpr) : 0;
    ctx.drawImage(this.timeAxisCanvas, timeX, yCursor, timePlotW, timeH);

    return outCanvas.toDataURL('image/png');
  }

  destroy(): void {
    if (this.destroyed) return;
    this.destroyed = true;
    if (this.countdownTimer !== null) {
      clearInterval(this.countdownTimer);
      this.countdownTimer = null;
    }
    this.resizeObserver?.disconnect();
    this.resizeObserver = null;
    this.scheduler.destroy();
    this.interaction.destroy();
    for (let i = 0; i < this.panes.length; i++) {
      this.panes[i].destroy();
    }
    this.panes = [];
    this.rootEl.remove();
  }

  // =========================================================================
  // InteractionHost implementation
  // =========================================================================

  getPanes(): readonly Pane[] {
    return this.panes;
  }

  getTimeAxisCanvas(): HTMLCanvasElement {
    return this.timeAxisCanvas;
  }

  setCrosshair(x: number, y: number, paneId: string | null): void {
    this.crosshairX = x;
    this.crosshairY = y;
    this.crosshairPaneId = paneId;

    const pane = this.panes.find((p) => p.id === paneId) ?? this.getMainPane();
    const width = pane.plotWidth;
    const height = pane.height;

    const roundedIdx = this.timeScale.xToRoundedIndex(x, width);
    const inStoreBounds =
      this.store.length > 0 && roundedIdx >= 0 && roundedIdx < this.store.length;
    const clampedIdx =
      this.store.length > 0 ? Math.max(0, Math.min(this.store.length - 1, roundedIdx)) : null;

    // Snap crosshair X to bar center within store bounds, follow cursor freely outside bounds
    this.crosshairX = inStoreBounds ? this.timeScale.indexToX(roundedIdx, width) : x;
    this.crosshairTime = inStoreBounds
      ? this.store.times[roundedIdx]
      : this.timeScale.indexToTime(this.timeScale.xToIndex(x, width), this.store, this.interval);
    this.crosshairPrice = pane.priceScale.yToPrice(y, height);

    this.requestRender('light');

    let orderflowHover: OrderflowHoverInfo | null = null;
    if (pane.isMain && this.crosshairTime !== null && this.crosshairPrice !== null) {
      const obInfo =
        this.orderflowSettings.showOrderbookHeatmap && this.orderbookHeatmap
          ? this.orderbookHeatmapOverlay.lookupAt(
              this.crosshairTime,
              this.crosshairPrice,
              this.orderbookHeatmap,
            )
          : null;
      const liqInfo =
        this.orderflowSettings.showLiquidationHeatmap && this.liquidationHeatmap
          ? this.liquidationHeatmapOverlay.lookupAt(
              this.crosshairTime,
              this.crosshairPrice,
              this.liquidationHeatmap,
            )
          : null;
      if (obInfo || liqInfo) {
        orderflowHover = {
          ...obInfo,
          ...liqInfo,
          priceBin: obInfo?.priceBin ?? liqInfo?.priceBin,
        };
      }
    }

    this.callbacks.onCrosshairMove?.({
      time: this.crosshairTime,
      price: this.crosshairPrice,
      index: clampedIdx,
      bar: clampedIdx !== null ? this.store.getBar(clampedIdx) : null,
      paneId,
      indicatorValues: clampedIdx !== null ? this.indicatorEngine.getValuesAt(clampedIdx) : [],
      orderflowHover,
    });
  }

  clearCrosshair(): void {
    this.crosshairX = null;
    this.crosshairY = null;
    this.crosshairPaneId = null;
    this.crosshairTime = null;
    this.crosshairPrice = null;
    this.requestRender('light');
    this.callbacks.onCrosshairMove?.({
      time: null,
      price: null,
      index: null,
      bar: null,
      paneId: null,
      indicatorValues: [],
      orderflowHover: null,
    });
  }

  setMeasurement(m: MeasurementState | null): void {
    this.measurement = m;
  }

  setDraftDrawing(d: DrawingObject | null): void {
    this.draftDrawing = d;
  }

  resizePaneDivider(upperPaneId: string, lowerPaneId: string, deltaY: number): void {
    const upper = this.panes.find((p) => p.id === upperPaneId);
    const lower = this.panes.find((p) => p.id === lowerPaneId);
    if (!upper || !lower || upper.collapsed || lower.collapsed) return;

    const totalContentH = Math.max(1, this.containerHeight - TIME_AXIS_HEIGHT);
    const upperH = Math.max(MIN_PANE_HEIGHT, upper.height + deltaY);
    const lowerH = Math.max(MIN_PANE_HEIGHT, lower.height - deltaY);
    const sumH = upper.height + lower.height;
    if (sumH <= MIN_PANE_HEIGHT * 2) return;

    const clampedUpper = Math.min(sumH - MIN_PANE_HEIGHT, Math.max(MIN_PANE_HEIGHT, upperH));
    const clampedLower = sumH - clampedUpper;

    upper.heightRatio = clampedUpper / totalContentH;
    lower.heightRatio = clampedLower / totalContentH;
    this.layoutPanes();
    this.requestRender('layout');
  }

  requestRender(level: InvalidationLevel): void {
    this.scheduler.invalidate(level);
  }

  notifyVisibleRangeChange(): void {
    const range = this.getVisibleLogicalRange();
    this.callbacks.onVisibleRangeChange?.(range);
    this.emitScrollStateIfChanged();
    this.emitViewportBoundsIfChanged();

    if (this.store.length > 0 && range.from < 20) {
      const earliest = this.store.times[0];
      if (this.lastHistoryRequestTime !== earliest) {
        this.lastHistoryRequestTime = earliest;
        this.callbacks.onNeedMoreHistory?.(earliest);
      }
    }
  }

  private emitScrollStateIfChanged(): void {
    const away = this.isScrolledAwayFromRealtime();
    if (away !== this.lastAwayFromRealtime) {
      this.lastAwayFromRealtime = away;
      this.callbacks.onScrollStateChange?.(away);
    }
  }

  private emitViewportBoundsIfChanged(): void {
    const bounds = this.getViewportBounds();
    if (!bounds) return;
    const prev = this.lastViewportBounds;
    if (prev) {
      const timeEps = 0.5;
      const priceEps = Math.max(1e-9, (bounds.priceMax - bounds.priceMin) * 1e-5);
      if (
        Math.abs(bounds.from - prev.from) <= timeEps &&
        Math.abs(bounds.to - prev.to) <= timeEps &&
        Math.abs(bounds.priceMin - prev.priceMin) <= priceEps &&
        Math.abs(bounds.priceMax - prev.priceMax) <= priceEps
      ) {
        return;
      }
    }
    this.lastViewportBounds = { ...bounds };
    this.callbacks.onViewportBoundsChange?.(bounds);
  }

  notifyDrawingsChange(): void {
    this.callbacks.onDrawingsChange?.(this.drawingManager.getDrawings());
  }

  getDrawingScreenBounds(id?: string | null): DrawingScreenBounds | null {
    if (this.destroyed || this.panes.length === 0) return null;
    const targetId = id === undefined ? this.drawingManager.getSelectedId() : id;
    if (!targetId) return null;

    const drawings = this.drawingManager.getDrawingsRef();
    const drawing = drawings.find((d) => d.id === targetId);
    if (!drawing || !drawing.visible || drawing.points.length === 0) return null;

    let plotTop = 0;
    let targetPane: Pane | null = null;
    if (this.maximizedPaneId) {
      const maxPane = this.panes.find((p) => p.id === this.maximizedPaneId);
      if (maxPane) {
        if (maxPane.id !== drawing.paneId) return null;
        targetPane = maxPane;
        plotTop = 0;
      }
    }
    if (!targetPane) {
      for (let i = 0; i < this.panes.length; i++) {
        const p = this.panes[i];
        if (p.id === drawing.paneId) {
          targetPane = p;
          break;
        }
        plotTop += p.height + DIVIDER_HEIGHT;
      }
    }
    if (!targetPane || targetPane.collapsed || targetPane.plotWidth <= 0 || targetPane.height <= 0) {
      return null;
    }

    const plotLeft = this.priceAxisSide === 'left' ? this.getAxisWidth() : 0;
    const { plotWidth, height, priceScale } = targetPane;
    const pts = drawing.points.map((pt) =>
      drawingPointToPixel(pt, this.store, this.timeScale, priceScale, this.interval, plotWidth, height),
    );
    const p0 = pts[0];
    const p1 = pts[1] ?? p0;

    let minX = p0.x;
    let maxX = p0.x;
    let minY = p0.y;
    let maxY = p0.y;

    switch (drawing.type) {
      case 'hline': {
        const cx = Math.max(40, Math.min(plotWidth - 40, p0.x));
        minX = cx;
        maxX = cx;
        minY = p0.y;
        maxY = p0.y;
        break;
      }
      case 'hray': {
        const cx = Math.max(40, Math.min(plotWidth - 40, (p0.x + plotWidth) * 0.5));
        minX = cx;
        maxX = cx;
        minY = p0.y;
        maxY = p0.y;
        break;
      }
      case 'vline':
      case 'cross_line': {
        const cy = drawing.type === 'cross_line' ? p0.y : Math.max(40, Math.min(height - 40, p0.y));
        minX = p0.x;
        maxX = p0.x;
        minY = cy;
        maxY = cy;
        break;
      }
      case 'text':
      case 'anchored_note':
      case 'price_label':
      case 'flag_mark': {
        const box =
          drawing.type === 'flag_mark'
            ? { x: p0.x - 4, y: p0.y - 24, w: 28, h: 28 }
            : getTextBoundingBox(drawing, p0);
        minX = box.x;
        maxX = box.x + box.w;
        minY = box.y;
        maxY = box.y + box.h;
        break;
      }
      case 'channel':
      case 'disjoint_channel':
      case 'flat_channel':
      case 'fib_channel': {
        minX = Math.min(p0.x, p1.x);
        maxX = Math.max(p0.x, p1.x);
        minY = Math.min(p0.y, p1.y);
        maxY = Math.max(p0.y, p1.y);
        if (pts.length >= 3) {
          const p2 = pts[2];
          const p3x = p2.x + (p1.x - p0.x);
          const p3y =
            drawing.type === 'disjoint_channel'
              ? p2.y - (p1.y - p0.y)
              : drawing.type === 'flat_channel'
                ? p2.y
                : p2.y + (p1.y - p0.y);
          minX = Math.min(minX, p2.x, p3x);
          maxX = Math.max(maxX, p2.x, p3x);
          minY = Math.min(minY, p2.y, p3y);
          maxY = Math.max(maxY, p2.y, p3y);
        }
        break;
      }
      default: {
        for (let i = 1; i < pts.length; i++) {
          if (pts[i].x < minX) minX = pts[i].x;
          if (pts[i].x > maxX) maxX = pts[i].x;
          if (pts[i].y < minY) minY = pts[i].y;
          if (pts[i].y > maxY) maxY = pts[i].y;
        }
        break;
      }
    }

    const left = plotLeft + minX;
    const right = plotLeft + maxX;
    const top = plotTop + minY;
    const bottom = plotTop + maxY;

    return {
      id: drawing.id,
      paneId: drawing.paneId,
      left,
      top,
      right,
      bottom,
      centerX: (left + right) * 0.5,
      centerY: (top + bottom) * 0.5,
      plotLeft,
      plotTop,
      plotWidth,
      plotHeight: height,
    };
  }

  private emitSelectedDrawingBoundsIfChanged(force = false): void {
    const bounds = this.getDrawingScreenBounds();
    const sig = bounds
      ? `${bounds.id}:${Math.round(bounds.left)}:${Math.round(bounds.top)}:${Math.round(bounds.right)}:${Math.round(bounds.bottom)}:${Math.round(bounds.plotLeft)}:${Math.round(bounds.plotTop)}:${Math.round(bounds.plotWidth)}:${Math.round(bounds.plotHeight)}`
      : 'null';
    if (force || sig !== this.lastSelectedBoundsSig) {
      this.lastSelectedBoundsSig = sig;
      this.callbacks.onSelectedDrawingBoundsChange?.(bounds);
    }
  }

  notifySelectionChange(id: string | null): void {
    this.callbacks.onSelectionChange?.(id);
    this.emitSelectedDrawingBoundsIfChanged(true);
  }

  notifyOrderDrag(
    orderId: string,
    newPrice: number,
    field?: 'price' | 'takeProfit' | 'stopLoss',
  ): void {
    this.callbacks.onOrderDrag?.(orderId, newPrice, field);
    this.callbacks.onOrderLineDragged?.(orderId, newPrice, field);
  }

  notifyClosePosition(symbol: string): void {
    this.callbacks.onClosePositionClick?.(symbol);
  }

  notifyCancelOrder(orderId: string): void {
    this.callbacks.onCancelOrderClick?.(orderId);
  }

  notifyContextMenu(payload: ContextMenuPayload): void {
    this.callbacks.onContextMenu?.(payload);
  }

  // =========================================================================
  // Internal Layout, Compute & Render Pipeline
  // =========================================================================

  private applyCandleColorScheme(baseTheme: ChartTheme): ChartTheme {
    const skinTheme = this.skinRuntime?.themeOverrides;
    const mergedBase = skinTheme ? { ...baseTheme, ...skinTheme } : baseTheme;
    const skinCandles = this.skinRuntime?.candleColors;
    const schemeUp = this.candleColorScheme === 'asian' ? '#F23645' : '#089981';
    const schemeDown = this.candleColorScheme === 'asian' ? '#089981' : '#F23645';
    return {
      ...mergedBase,
      bg: this.customBgColor || mergedBase.bg,
      grid: this.customGridColor || mergedBase.grid,
      crosshair: this.customCrosshairColor || mergedBase.crosshair,
      upColor:
        this.customCandleUpColor ||
        skinCandles?.upBody ||
        skinTheme?.upColor ||
        schemeUp,
      downColor:
        this.customCandleDownColor ||
        skinCandles?.downBody ||
        skinTheme?.downColor ||
        schemeDown,
    };
  }

  private applyThemeChromeColors(): void {
    this.rootEl.style.backgroundColor = this.theme.bg;
    this.timeAxisSpacerEl.style.backgroundColor = this.theme.surface;
    this.timeAxisSpacerEl.style.borderTop = `1px solid ${this.theme.border}`;
    this.timeAxisSpacerEl.style.borderLeft = `1px solid ${this.theme.border}`;
    for (let i = 0; i < this.dividers.length; i++) {
      this.dividers[i].style.backgroundColor = this.theme.border;
    }
  }

  private isLightBgColor(color: string): boolean {
    const trimmed = color.trim();
    if (trimmed.startsWith('#') && (trimmed.length === 7 || trimmed.length === 4)) {
      const hex =
        trimmed.length === 4
          ? `${trimmed[1]}${trimmed[1]}${trimmed[2]}${trimmed[2]}${trimmed[3]}${trimmed[3]}`
          : trimmed.slice(1);
      const r = parseInt(hex.slice(0, 2), 16);
      const g = parseInt(hex.slice(2, 4), 16);
      const b = parseInt(hex.slice(4, 6), 16);
      if (Number.isFinite(r) && Number.isFinite(g) && Number.isFinite(b)) {
        return (0.299 * r + 0.587 * g + 0.114 * b) / 255 > 0.55;
      }
    }
    return false;
  }

  private syncEffectiveSeriesOptions(): void {
    const base = this.appearanceSeriesOptions;
    const sc = this.skinRuntime?.candleColors;
    const hasSkinBg = Boolean(this.skinRuntime?.backgroundImage);
    const candleBackdropColor = hasSkinBg
      ? this.isLightBgColor(this.theme.bg)
        ? 'rgba(255, 255, 255, 0.85)'
        : 'rgba(7, 10, 18, 0.78)'
      : undefined;
    this.seriesOptions = {
      ...base,
      upColor: this.customCandleUpColor || sc?.upBody || undefined,
      downColor: this.customCandleDownColor || sc?.downBody || undefined,
      wickUpColor: base.wickUpColor || sc?.upWick || undefined,
      wickDownColor: base.wickDownColor || sc?.downWick || undefined,
      borderUpColor: base.borderUpColor || sc?.upBorder || undefined,
      borderDownColor: base.borderDownColor || sc?.downBorder || undefined,
      lastPriceLineColor: sc?.lastPriceLine || undefined,
      candleWidthRatio: this.skinRuntime?.candleWidthRatio,
      candleBackdropColor,
      candleHollowUp: this.skinRuntime?.candleHollowUp,
      candleHollowDown: this.skinRuntime?.candleHollowDown,
      lastPriceGlow: this.skinRuntime?.lastPriceGlow,
    };
  }

  private syncEffectiveCrosshairOptions(): void {
    this.crosshairOptions = {
      ...this.crosshairOptions,
      color: this.customCrosshairColor || undefined,
      monoFontFamily: this.monoFontFamily,
      centerImage: this.skinRuntime?.crosshairCenterImage ?? null,
      centerImageSize: this.skinRuntime?.crosshairCenterSize,
      lockReticle: this.skinRuntime?.crosshairLockReticle,
      reticleColor: this.theme.accent,
    };
  }

  private getImageDimensions(img: CanvasImageSource): { width: number; height: number } {
    const raw = img as {
      naturalWidth?: number;
      naturalHeight?: number;
      videoWidth?: number;
      videoHeight?: number;
      width?: number;
      height?: number;
    };
    const width =
      (typeof raw.naturalWidth === 'number' && raw.naturalWidth > 0 ? raw.naturalWidth : 0) ||
      (typeof raw.videoWidth === 'number' && raw.videoWidth > 0 ? raw.videoWidth : 0) ||
      (typeof raw.width === 'number' && raw.width > 0 ? raw.width : 0);
    const height =
      (typeof raw.naturalHeight === 'number' && raw.naturalHeight > 0 ? raw.naturalHeight : 0) ||
      (typeof raw.videoHeight === 'number' && raw.videoHeight > 0 ? raw.videoHeight : 0) ||
      (typeof raw.height === 'number' && raw.height > 0 ? raw.height : 0);
    return { width, height };
  }

  private drawBackgroundImage(
    backend: IRendererBackend,
    img: CanvasImageSource,
    plotWidth: number,
    totalHeight: number,
    opacity: number,
    fit: ChartBackgroundFit,
    offsetY = 0,
    clipHeight = totalHeight,
  ): void {
    if (!backend.drawImage || plotWidth <= 0 || totalHeight <= 0 || clipHeight <= 0) return;
    const clampedAlpha = Math.max(0, Math.min(1, opacity));
    if (clampedAlpha <= 0) return;

    const dims = this.getImageDimensions(img);
    backend.save();
    try {
      backend.clipRect(0, 0, plotWidth, clipHeight);
      backend.setGlobalAlpha(clampedAlpha);

      if (dims.width <= 0 || dims.height <= 0) {
        backend.drawImage(img, 0, offsetY, plotWidth, totalHeight);
        return;
      }

      if (fit === 'tile') {
        const cols = Math.ceil(plotWidth / dims.width);
        const rows = Math.ceil(totalHeight / dims.height);
        for (let r = 0; r < rows; r++) {
          for (let c = 0; c < cols; c++) {
            backend.drawImage(
              img,
              c * dims.width,
              offsetY + r * dims.height,
              dims.width,
              dims.height,
            );
          }
        }
      } else if (fit === 'center') {
        backend.drawImage(
          img,
          (plotWidth - dims.width) * 0.5,
          offsetY + (totalHeight - dims.height) * 0.5,
          dims.width,
          dims.height,
        );
      } else if (fit === 'contain') {
        const scale = Math.min(plotWidth / dims.width, totalHeight / dims.height);
        const dw = dims.width * scale;
        const dh = dims.height * scale;
        backend.drawImage(
          img,
          (plotWidth - dw) * 0.5,
          offsetY + (totalHeight - dh) * 0.5,
          dw,
          dh,
        );
      } else {
        // Default: 'cover'
        const scale = Math.max(plotWidth / dims.width, totalHeight / dims.height);
        const dw = dims.width * scale;
        const dh = dims.height * scale;
        backend.drawImage(
          img,
          (plotWidth - dw) * 0.5,
          offsetY + (totalHeight - dh) * 0.5,
          dw,
          dh,
        );
      }
    } finally {
      backend.restore();
    }
  }

  private getMainPane(): Pane {
    return this.panes.find((p) => p.isMain) ?? this.panes[0];
  }

  private getAxisWidth(): number {
    return this.priceAxisSide === 'none' ? 0 : PRICE_AXIS_WIDTH;
  }

  private getMainMinMove(): number {
    const ps = this.symbolInfo.pricescale;
    const mm = this.symbolInfo.minMove;
    let tick: number;
    if (ps > 1 && mm >= 1) {
      tick = mm / ps;
    } else if (mm > 0 && mm < 1) {
      tick = mm;
    } else {
      tick = ps > 1 ? 1 / ps : 0.01;
    }

    const mainPane = this.getMainPane();
    let span = mainPane
      ? Math.abs(mainPane.priceScale.maxPrice - mainPane.priceScale.minPrice)
      : 0;
    const isInitialDefaultRange =
      mainPane &&
      mainPane.priceScale.autoScale &&
      mainPane.priceScale.minPrice === 0 &&
      mainPane.priceScale.maxPrice === 100;

    if ((!(span > 0) || isInitialDefaultRange) && this.store.length > 0) {
      const lastClose = Math.abs(this.store.closes[this.store.length - 1]);
      if (lastClose > 0 && Number.isFinite(lastClose)) {
        span = lastClose * 0.1;
      }
    }

    if (span > 0 && Number.isFinite(span) && span < tick * 15) {
      tick = Math.pow(10, Math.max(-8, Math.floor(Math.log10(span)) - 2));
    }

    return tick;
  }

  private getPaneMinMove(pane: Pane): number {
    if (pane.isMain) {
      return this.getMainMinMove();
    }
    const span = Math.abs(pane.priceScale.maxPrice - pane.priceScale.minPrice);
    if (!Number.isFinite(span) || !(span > 0)) return 0.01;
    if (span >= 1000) return 1;
    if (span >= 50) return 0.1;
    if (span >= 2) return 0.01;
    if (span >= 0.2) return 0.001;
    if (span >= 0.02) return 0.0001;
    return Math.pow(10, Math.max(-8, Math.floor(Math.log10(span)) - 2));
  }

  private syncTimeAxisRowOrder(): void {
    const axisW = this.getAxisWidth();
    this.timeAxisSpacerEl.style.display = axisW > 0 ? 'block' : 'none';
    this.timeAxisSpacerEl.style.flex = `0 0 ${axisW}px`;

    while (this.timeAxisRowEl.firstChild) {
      this.timeAxisRowEl.removeChild(this.timeAxisRowEl.firstChild);
    }
    if (this.priceAxisSide === 'left') {
      this.timeAxisRowEl.appendChild(this.timeAxisSpacerEl);
      this.timeAxisRowEl.appendChild(this.timeAxisCanvas);
    } else {
      this.timeAxisRowEl.appendChild(this.timeAxisCanvas);
      this.timeAxisRowEl.appendChild(this.timeAxisSpacerEl);
    }
  }

  private syncPanesWithIndicators(): void {
    const neededSubIds: string[] = [];
    for (let i = 0; i < this.indicatorConfigs.length; i++) {
      const cfg = this.indicatorConfigs[i];
      if (!cfg.visible) continue;
      const isSub =
        cfg.type === 'PINE_SCRIPT'
          ? cfg.scriptResult
            ? !cfg.scriptResult.overlay
            : cfg.pane === 'sub'
          : cfg.pane === 'sub';
      if (isSub) {
        const pid = cfg.paneId ?? `sub_${cfg.id}`;
        if (!neededSubIds.includes(pid)) {
          neededSubIds.push(pid);
        }
      }
    }

    const neededSet = new Set(neededSubIds);
    const existingSubMap = new Map(
      this.panes.filter((p) => !p.isMain).map((p) => [p.id, p]),
    );
    const nextPanes: Pane[] = [];
    const keptSubIds = new Set<string>();

    // Preserve existing pane ordering (including custom moved main/sub panes)
    for (let i = 0; i < this.panes.length; i++) {
      const p = this.panes[i];
      if (p.isMain) {
        nextPanes.push(p);
      } else if (neededSet.has(p.id)) {
        nextPanes.push(p);
        keptSubIds.add(p.id);
        existingSubMap.delete(p.id);
      }
    }

    for (let i = 0; i < neededSubIds.length; i++) {
      const id = neededSubIds[i];
      if (keptSubIds.has(id)) continue;
      const sub = new Pane(this.doc, {
        id,
        isMain: false,
        heightRatio: 0.2,
        priceScaleMode: 'normal',
        priceAxisSide: this.priceAxisSide,
        backendKind: this.rendererBackend,
      });
      this.interaction.attachPane(sub);
      nextPanes.push(sub);
    }

    for (const removed of existingSubMap.values()) {
      removed.destroy();
    }

    this.panes = nextPanes;
    if (this.maximizedPaneId && !this.panes.some((p) => p.id === this.maximizedPaneId)) {
      this.maximizedPaneId = null;
    }

    // Normalize height ratios cleanly
    if (this.panes.length === 1) {
      this.panes[0].heightRatio = 1;
    } else {
      const subCount = Math.max(1, this.panes.filter((p) => !p.isMain).length);
      const subShare = Math.min(0.45, subCount * 0.18);
      for (let i = 0; i < this.panes.length; i++) {
        this.panes[i].heightRatio = this.panes[i].isMain
          ? 1 - subShare
          : subShare / subCount;
      }
    }

    this.rebuildPaneDOM();
  }

  private rebuildPaneDOM(): void {
    while (this.panesEl.firstChild) {
      this.panesEl.removeChild(this.panesEl.firstChild);
    }
    this.dividers = [];

    for (let i = 0; i < this.panes.length; i++) {
      this.panesEl.appendChild(this.panes[i].rowEl);
      if (i < this.panes.length - 1) {
        const div = this.doc.createElement('div');
        div.style.height = `${DIVIDER_HEIGHT}px`;
        div.style.flex = `0 0 ${DIVIDER_HEIGHT}px`;
        div.style.width = '100%';
        div.style.cursor = 'row-resize';
        div.style.backgroundColor = this.theme.border;
        this.panesEl.appendChild(div);
        this.dividers.push(div);
        this.interaction.attachDivider(div, this.panes[i].id, this.panes[i + 1].id);
      }
    }
  }

  private measureContainer(): void {
    const cw = this.container.clientWidth;
    const ch = this.container.clientHeight;
    const rect = cw > 0 && ch > 0 ? null : this.container.getBoundingClientRect();
    const w = cw > 0 ? cw : (rect?.width ?? 0) || 800;
    const h = ch > 0 ? ch : (rect?.height ?? 0) || 500;
    this.containerWidth = Math.max(120, Math.floor(w));
    this.containerHeight = Math.max(120, Math.floor(h));
    this.dpr = typeof window !== 'undefined' && window.devicePixelRatio ? window.devicePixelRatio : 1;
  }

  private layoutPanes(): void {
    const axisW = this.getAxisWidth();
    const plotW = Math.max(40, this.containerWidth - axisW);
    const maxPane = this.maximizedPaneId
      ? this.panes.find((p) => p.id === this.maximizedPaneId)
      : undefined;

    if (maxPane) {
      for (let i = 0; i < this.dividers.length; i++) {
        this.dividers[i].style.display = 'none';
      }
      const soloH = Math.max(MIN_PANE_HEIGHT, this.containerHeight - TIME_AXIS_HEIGHT);
      for (let i = 0; i < this.panes.length; i++) {
        const p = this.panes[i];
        if (p.id === maxPane.id) {
          p.rowEl.style.display = 'flex';
          p.resize(plotW, soloH, axisW, this.dpr);
        } else {
          p.rowEl.style.display = 'none';
        }
      }
      this.timeAxisBackend.resize(plotW, TIME_AXIS_HEIGHT, this.dpr);
      this.emitLayoutChangeIfNeeded();
      return;
    }

    for (let i = 0; i < this.dividers.length; i++) {
      this.dividers[i].style.display = 'block';
    }
    for (let i = 0; i < this.panes.length; i++) {
      this.panes[i].rowEl.style.display = 'flex';
    }

    const totalDividerH = Math.max(0, this.panes.length - 1) * DIVIDER_HEIGHT;
    const availH = Math.max(MIN_PANE_HEIGHT, this.containerHeight - TIME_AXIS_HEIGHT - totalDividerH);

    let sumRatio = 0;
    for (let i = 0; i < this.panes.length; i++) {
      sumRatio += this.panes[i].collapsed ? 0 : this.panes[i].heightRatio;
    }
    if (sumRatio <= 0) sumRatio = 1;

    let remainingH = availH;
    for (let i = 0; i < this.panes.length; i++) {
      const p = this.panes[i];
      let h: number;
      if (p.collapsed) {
        h = 24;
      } else if (i === this.panes.length - 1) {
        h = Math.max(MIN_PANE_HEIGHT, remainingH);
      } else {
        h = Math.max(MIN_PANE_HEIGHT, Math.round((p.heightRatio / sumRatio) * availH));
        remainingH = Math.max(MIN_PANE_HEIGHT, remainingH - h);
      }
      p.resize(plotW, h, axisW, this.dpr);
    }

    this.timeAxisBackend.resize(plotW, TIME_AXIS_HEIGHT, this.dpr);
    this.emitLayoutChangeIfNeeded();
  }

  private emitLayoutChangeIfNeeded(): void {
    const rects = this.getPaneRects();
    const sig = rects
      .map(
        (r) =>
          `${r.id}:${r.isMain ? 1 : 0}:${r.top}:${r.height}:${r.collapsed ? 1 : 0}:${r.maximized ? 1 : 0}`,
      )
      .join('|');
    if (sig !== this.lastLayoutSignature) {
      this.lastLayoutSignature = sig;
      this.callbacks.onLayoutChange?.(rects);
    }
  }

  private recomputeIndicators(): void {
    const allResults = this.indicatorEngine.computeAll(
      this.indicatorConfigs,
      this.store,
      this.theme,
    );

    const skinVolUp = this.skinRuntime?.candleColors?.volumeUp;
    const skinVolDown = this.skinRuntime?.candleColors?.volumeDown;
    const byPane = new Map<string, IndicatorComputeResult[]>();
    for (let i = 0; i < allResults.length; i++) {
      const res = allResults[i];
      const cfg = this.indicatorConfigs.find((c) => c.id === res.id);
      if (cfg?.type === 'VOL' && (skinVolUp || skinVolDown)) {
        const volPlot = res.plots.find((p) => p.style === 'histogram');
        if (volPlot) {
          const up = skinVolUp || this.theme.upColor;
          const down = skinVolDown || this.theme.downColor;
          volPlot.color = up;
          if (volPlot.colors) {
            const len = Math.min(volPlot.colors.length, this.store.length);
            for (let b = 0; b < len; b++) {
              volPlot.colors[b] =
                this.store.closes[b] >= this.store.opens[b] ? up : down;
            }
          }
        }
      }
      const targetPaneId =
        res.pane === 'main' ? 'main' : cfg?.paneId ?? `sub_${res.id}`;
      const list = byPane.get(targetPaneId) ?? [];
      list.push(res);
      byPane.set(targetPaneId, list);
    }

    for (let i = 0; i < this.panes.length; i++) {
      const pane = this.panes[i];
      pane.indicatorResults = byPane.get(pane.id) ?? [];
    }
  }

  private performRender(level: InvalidationLevel): void {
    if (this.destroyed) return;

    const startTime = typeof performance !== 'undefined' ? performance.now() : Date.now();

    if (level === 'layout') {
      this.measureContainer();
      this.layoutPanes();
    }

    const mainPane = this.getMainPane();
    const plotW = mainPane.plotWidth;
    if (plotW <= 0) return;

    this.emitScrollStateIfChanged();

    const timeTicks = this.timeScale.generateTickMarks(
      this.store,
      plotW,
      this.interval,
      this.locale,
      this.timezoneOffsetHours,
    );

    if (level === 'full' || level === 'layout') {
      this.renderMainCanvases(timeTicks);
    }

    const externalTagsByPane = this.renderPriceAxes();
    this.renderTopOverlays(externalTagsByPane);
    this.renderTimeAxis(timeTicks);

    if (level === 'full' || level === 'layout') {
      const endTime = typeof performance !== 'undefined' ? performance.now() : Date.now();
      const lastFrameMs = Math.max(0, endTime - startTime);
      this.frameTimesMs.push(lastFrameMs);
      if (this.frameTimesMs.length > 30) {
        this.frameTimesMs.shift();
      }
      let sum = 0;
      for (let i = 0; i < this.frameTimesMs.length; i++) {
        sum += this.frameTimesMs[i];
      }
      const avgFrameMs = sum / this.frameTimesMs.length;
      const barCount = this.store.length;
      const { from, to } = this.timeScale.getVisibleBarRange(plotW, barCount);
      const visibleBars = barCount > 0 && to >= from ? to - from + 1 : 0;

      this.callbacks.onRenderMetrics?.({
        backend: this.rendererBackend,
        lastFrameMs,
        avgFrameMs,
        barCount,
        visibleBars,
      });
      this.emitSelectedDrawingBoundsIfChanged();
      this.emitViewportBoundsIfChanged();
    }

    if (this.hasActiveCanvasAnim && !this.destroyed) {
      this.scheduler.invalidate('full');
    }
  }

  private renderMainCanvases(timeTicks: TimeTickMark[]): void {
    const len = this.store.length;
    this.hasActiveCanvasAnim = false;
    const now =
      this.indicatorAnimStarts.size > 0 || this.orderflowAnimStarts.size > 0
        ? this.nowMs()
        : 0;

    let indicatorProgress: Map<string, number> | undefined;
    if (this.indicatorAnimStarts.size > 0) {
      const indDuration = Math.max(1, 260 * this.animationScale);
      indicatorProgress = new Map<string, number>();
      for (const [id, start] of this.indicatorAnimStarts.entries()) {
        const t = Math.min(1, Math.max(0, (now - start) / indDuration));
        if (t >= 1) {
          this.indicatorAnimStarts.delete(id);
        } else {
          this.hasActiveCanvasAnim = true;
          indicatorProgress.set(id, 1 - Math.pow(1 - t, 3));
        }
      }
      if (indicatorProgress.size === 0) {
        indicatorProgress = undefined;
      }
    }

    const obHeatmapAlpha = this.sampleOrderflowProgress('obHeatmap', now);
    const liqHeatmapAlpha = this.sampleOrderflowProgress('liqHeatmap', now);
    const liqMapAlpha = this.sampleOrderflowProgress('liqMap', now);
    const obWallsAlpha = this.sampleOrderflowProgress('obWalls', now);
    const liqEventsAlpha = this.sampleOrderflowProgress('liqEvents', now);

    const visiblePanes =
      this.maximizedPaneId && this.panes.some((p) => p.id === this.maximizedPaneId)
        ? this.panes.filter((p) => p.id === this.maximizedPaneId)
        : this.panes;
    let totalPlotHeight = 0;
    for (let i = 0; i < visiblePanes.length; i++) {
      if (!visiblePanes[i].collapsed) {
        totalPlotHeight += visiblePanes[i].height;
      }
    }
    let paneOffsetY = 0;

    for (let i = 0; i < visiblePanes.length; i++) {
      const pane = visiblePanes[i];
      if (pane.collapsed) {
        pane.bgBackend.clear(this.theme.surface);
        pane.mainBackend.clear();
        continue;
      }

      const { plotWidth, height, priceScale } = pane;
      const { from, to } = this.timeScale.getVisibleBarRange(plotWidth, len);

      if (pane.isMain) {
        if (len > 0 && from <= to) {
          const firstVisIdx = Math.max(0, from);
          priceScale.basePrice = this.store.closes[firstVisIdx];
          const mm = this.store.getRangeMinMax(from, to);
          if (mm) {
            let minVal = mm.min;
            let maxVal = mm.max;
            const indMM = this.indicatorEngine.getVisibleMinMax(
              pane.indicatorResults,
              from,
              to,
            );
            if (indMM) {
              if (indMM.min < minVal) minVal = indMM.min;
              if (indMM.max > maxVal) maxVal = indMM.max;
            }
            priceScale.updateAutoRange(minVal, maxVal);
          }
        }
      } else if (len > 0 && from <= to) {
        const indMM = this.indicatorEngine.getVisibleMinMax(pane.indicatorResults, from, to);
        if (indMM) {
          priceScale.updateAutoRange(indMM.min, indMM.max);
        }
      }

      const minMove = this.getPaneMinMove(pane);
      const priceTicks = priceScale.generateTicks(height, minMove);

      // Layer 1 (dedicated bottom bgCanvas): solid base bg + continuous skin backdrop + watermark
      pane.bgBackend.clear(this.theme.bg);
      if (this.skinRuntime?.backgroundImage && pane.bgBackend.drawImage) {
        this.drawBackgroundImage(
          pane.bgBackend,
          this.skinRuntime.backgroundImage,
          plotWidth,
          totalPlotHeight > 0 ? totalPlotHeight : height,
          this.skinRuntime.backgroundOpacity ?? 0.35,
          this.skinRuntime.backgroundFit ?? 'cover',
          -paneOffsetY,
          height,
        );
      }

      const wmOpacity = this.skinRuntime?.watermarkOpacity ?? this.watermarkOpacity;
      if (pane.isMain && this.showWatermark && wmOpacity > 0) {
        const wmImage = this.skinRuntime?.watermarkImage;
        if (wmImage && pane.bgBackend.drawImage) {
          const dims = this.getImageDimensions(wmImage);
          const maxW = plotWidth * 0.55;
          const maxH = height * 0.55;
          let dw: number;
          let dh: number;
          if (dims.width > 0 && dims.height > 0) {
            const scale = Math.min(maxW / dims.width, maxH / dims.height);
            dw = dims.width * scale;
            dh = dims.height * scale;
          } else {
            const side = Math.min(plotWidth, height) * 0.4;
            dw = side;
            dh = side;
          }
          pane.bgBackend.save();
          pane.bgBackend.setGlobalAlpha(Math.max(0, Math.min(1, wmOpacity)));
          pane.bgBackend.drawImage(
            wmImage,
            (plotWidth - dw) * 0.5,
            (height - dh) * 0.5,
            dw,
            dh,
          );
          pane.bgBackend.restore();
        } else {
          const rawWmText =
            this.skinRuntime?.watermarkText || `${this.symbolInfo.symbol} · ${this.interval}`;
          const wmText = rawWmText
            .replace(/\{SYMBOL\}/g, this.symbolInfo.symbol)
            .replace(/\{INTERVAL\}/g, this.interval.toUpperCase());
          const wmPos = this.skinRuntime?.watermarkPosition ?? 'center';
          pane.bgBackend.save();
          pane.bgBackend.setGlobalAlpha(Math.max(0, Math.min(1, wmOpacity)));
          if (wmPos === 'center') {
            let fontSize = Math.max(
              46,
              Math.min(116, Math.round(Math.min(plotWidth * 0.13, height * 0.25))),
            );
            const testFont = `700 ${fontSize}px ${this.uiFontFamily}`;
            const measuredW = pane.bgBackend.measureText(wmText, testFont);
            if (measuredW > plotWidth * 0.82 && measuredW > 0) {
              fontSize = Math.max(28, Math.floor(fontSize * ((plotWidth * 0.82) / measuredW)));
            }
            pane.bgBackend.drawText(
              wmText,
              plotWidth * 0.5,
              height * 0.5,
              {
                color: this.theme.textPrimary,
                font: `700 ${fontSize}px ${this.uiFontFamily}`,
                align: 'center',
                baseline: 'middle',
              },
            );
          } else {
            const fontSize = Math.max(18, Math.min(34, Math.round(plotWidth * 0.032)));
            const pad = 22;
            const x = wmPos === 'bottom-left' ? pad : plotWidth - pad;
            const y = wmPos === 'top-right' ? pad : height - pad;
            const align: CanvasTextAlign = wmPos === 'bottom-left' ? 'left' : 'right';
            const baseline: CanvasTextBaseline = wmPos === 'top-right' ? 'top' : 'bottom';
            pane.bgBackend.drawText(
              wmText,
              x,
              y,
              {
                color: this.theme.textPrimary,
                font: `700 ${fontSize}px ${this.monoFontFamily}`,
                align,
                baseline,
              },
            );
          }
          pane.bgBackend.restore();
        }
      }

      paneOffsetY += height;

      // Layer 2 (transparent mainCanvas — WebGL2 or Canvas2D): grid, orderflow, candles, indicators
      pane.mainBackend.clear();
      if (this.showGrid && this.gridOptions.mode !== 'none') {
        this.gridRenderer.render(
          pane.mainBackend,
          this.theme,
          timeTicks,
          priceTicks,
          {
            ...this.gridOptions,
            pattern: this.skinRuntime?.gridPattern ?? 'lines',
          },
        );
      }

      if (pane.isMain) {
        if (this.orderflowSettings.showOrderbookHeatmap && this.orderbookHeatmap) {
          try {
            this.orderbookHeatmapOverlay.render(
              pane.mainBackend,
              this.orderbookHeatmap,
              this.store,
              this.timeScale,
              priceScale,
              this.interval,
              this.orderflowSettings,
              obHeatmapAlpha,
              this.skinRuntime?.orderflowPalettes,
            );
          } catch {
            // Isolate orderflow overlay failures from main candlestick rendering
          }
        }
        if (this.orderflowSettings.showLiquidationHeatmap && this.liquidationHeatmap) {
          try {
            this.liquidationHeatmapOverlay.render(
              pane.mainBackend,
              this.liquidationHeatmap,
              this.store,
              this.timeScale,
              priceScale,
              this.interval,
              this.orderflowSettings,
              liqHeatmapAlpha,
              this.skinRuntime?.orderflowPalettes?.liquidation,
            );
          } catch {
            // Isolate orderflow overlay failures from main candlestick rendering
          }
        }

        if (this.showSeries) {
          this.seriesRenderer.render(
            pane.mainBackend,
            this.store,
            this.timeScale,
            priceScale,
            this.chartStyle,
            this.theme,
            this.seriesOptions,
          );
        }
      }

      const volSpikeGlow = Boolean(this.skinRuntime?.volumeSpikeGlow);
      let volumeSpikeIds: Set<string> | undefined;
      if (volSpikeGlow) {
        volumeSpikeIds = new Set<string>();
        for (let k = 0; k < this.indicatorConfigs.length; k++) {
          const cfg = this.indicatorConfigs[k];
          if (cfg.type === 'VOL') volumeSpikeIds.add(cfg.id);
        }
      }
      this.indicatorEngine.renderResults(
        pane.mainBackend,
        pane.indicatorResults,
        this.store,
        this.timeScale,
        priceScale,
        indicatorProgress,
        volSpikeGlow
          ? {
              volumeSpikeGlow: true,
              volumeSpikeIds,
              volumeSpikeColor: this.theme.accent,
            }
          : undefined,
      );

      if (pane.isMain) {
        if (this.orderflowSettings.showLiquidationMap && this.liquidationMap) {
          try {
            if (liqMapAlpha < 1) {
              pane.mainBackend.save();
              pane.mainBackend.setGlobalAlpha(liqMapAlpha);
            }
            this.liquidationProfileOverlay.render(
              pane.mainBackend,
              priceScale,
              this.theme,
              this.liquidationMap,
              this.monoFontFamily,
            );
          } catch {
            // Isolate orderflow overlay failures
          } finally {
            if (liqMapAlpha < 1) {
              pane.mainBackend.restore();
            }
          }
        }
        if (this.orderflowSettings.showOrderbookWalls && this.orderbookDepth) {
          try {
            if (obWallsAlpha < 1) {
              pane.mainBackend.save();
              pane.mainBackend.setGlobalAlpha(obWallsAlpha);
            }
            const wallContext = {
              store: this.store,
              timeScale: this.timeScale,
              chartInterval: this.interval,
              renderMode: this.orderflowSettings.orderbookRenderMode ?? 'heatmap',
              showBids: this.orderflowSettings.showOrderbookBids,
              showAsks: this.orderflowSettings.showOrderbookAsks,
              palette: this.orderflowSettings.orderbookPalette ?? 'aurora',
              locale: this.locale,
            };
            this.orderbookWallsOverlay.render(
              pane.mainBackend,
              priceScale,
              this.theme,
              this.orderbookDepth,
              this.orderflowSettings.minUsdThreshold,
              this.monoFontFamily,
              wallContext,
            );
          } catch {
            // Isolate orderflow overlay failures
          } finally {
            if (obWallsAlpha < 1) {
              pane.mainBackend.restore();
            }
          }
        }
        if (
          this.orderflowSettings.showLiquidationEvents &&
          Array.isArray(this.liquidationEvents) &&
          this.liquidationEvents.length > 0
        ) {
          try {
            if (liqEventsAlpha < 1) {
              pane.mainBackend.save();
              pane.mainBackend.setGlobalAlpha(liqEventsAlpha);
            }
            this.liquidationEventsOverlay.render(
              pane.mainBackend,
              this.store,
              this.timeScale,
              priceScale,
              this.interval,
              this.theme,
              this.liquidationEvents,
              this.orderflowSettings.minUsdThreshold,
              this.monoFontFamily,
            );
          } catch {
            // Isolate orderflow overlay failures
          } finally {
            if (liqEventsAlpha < 1) {
              pane.mainBackend.restore();
            }
          }
        }

        this.tradingOverlay.render(
          pane.mainBackend,
          priceScale,
          minMove,
          this.theme,
          this.positions,
          this.orders,
          this.alerts,
          this.symbolInfo.symbol,
          this.tradingVisibility,
          this.monoFontFamily,
          this.skinRuntime?.tradingColors,
        );
      }

      if (!this.hideAllDrawings) {
        this.drawingRenderer.render(
          pane.mainBackend,
          this.drawingManager.getDrawingsRef(),
          pane.id,
          this.store,
          this.timeScale,
          priceScale,
          this.interval,
          minMove,
          this.theme,
          this.drawingManager.getSelectedId(),
          null,
          { uiFontFamily: this.uiFontFamily, monoFontFamily: this.monoFontFamily },
        );
      }

      (pane.mainBackend as { flush?: () => void }).flush?.();
    }
  }

  private renderTopOverlays(
    externalTagsByPane?: Map<string, ExternalAxisTag[]>,
  ): void {
    for (let i = 0; i < this.panes.length; i++) {
      const pane = this.panes[i];
      pane.topBackend.clear();
      if (pane.collapsed) continue;

      const tags = externalTagsByPane?.get(pane.id);
      if (tags && tags.length > 0) {
        this.axisRenderer.renderExternalAxisTags(
          pane.topBackend,
          this.priceAxisSide,
          tags,
          pane.priceScale,
          this.axisFontSize,
          this.uiFontFamily,
        );
      }

      if (this.draftDrawing && this.draftDrawing.paneId === pane.id) {
        const minMove = this.getPaneMinMove(pane);
        this.drawingRenderer.render(
          pane.topBackend,
          [],
          pane.id,
          this.store,
          this.timeScale,
          pane.priceScale,
          this.interval,
          minMove,
          this.theme,
          null,
          this.draftDrawing,
          { uiFontFamily: this.uiFontFamily, monoFontFamily: this.monoFontFamily },
        );
      }

      const visible = this.crosshairX !== null;
      const yInThisPane = pane.id === this.crosshairPaneId ? this.crosshairY : null;
      this.crosshairRenderer.render(
        pane.topBackend,
        {
          x: this.crosshairX ?? -1,
          y: yInThisPane,
          visible,
        },
        this.theme,
        pane.id === this.crosshairPaneId ? this.measurement : null,
        pane.id === this.zoomBoxPaneId ? this.zoomBoxRect : null,
        this.crosshairOptions,
      );
    }
  }

  private renderPriceAxes(): Map<string, ExternalAxisTag[]> {
    const tagsByPane = new Map<string, ExternalAxisTag[]>();
    if (this.priceAxisSide === 'none') return tagsByPane;
    const len = this.store.length;
    const hasLast = len > 0;
    const lastClose = hasLast ? this.store.closes[len - 1] : undefined;
    const lastOpen = hasLast ? this.store.opens[len - 1] : undefined;
    const lastTime = hasLast ? this.store.times[len - 1] : undefined;
    const countdown =
      hasLast && this.showCountdown && lastTime !== undefined
        ? formatBarCountdown(this.interval, lastTime)
        : undefined;

    for (let i = 0; i < this.panes.length; i++) {
      const pane = this.panes[i];
      if (pane.priceAxisWidth <= 0) continue;

      const minMove = this.getPaneMinMove(pane);
      const compactLargeValues =
        !pane.isMain &&
        Math.max(Math.abs(pane.priceScale.maxPrice), Math.abs(pane.priceScale.minPrice)) >= 100_000;
      const ticks = pane.priceScale.generateTicks(pane.height, minMove, compactLargeValues);
      const crosshairP =
        pane.id === this.crosshairPaneId ? this.crosshairPrice : null;

      let highPrice: number | null = null;
      let lowPrice: number | null = null;
      if (pane.isMain && this.showHighLowLabels && this.highLowLabelMode !== 'none' && hasLast) {
        const { from, to } = this.timeScale.getVisibleBarRange(pane.plotWidth, len);
        if (from <= to) {
          const mm = this.store.getRangeMinMax(from, to);
          if (mm) {
            highPrice = mm.max;
            lowPrice = mm.min;
          }
        }
      }

      const indicatorLabels: IndicatorAxisLabel[] = [];
      if (this.showIndicatorAxisLabels && this.indicatorAxisLabelMode !== 'none' && hasLast) {
        for (let r = 0; r < pane.indicatorResults.length; r++) {
          const res = pane.indicatorResults[r];
          for (let lv = 0; lv < res.lastValues.length; lv++) {
            const item = res.lastValues[lv];
            if (item.value !== null && Number.isFinite(item.value)) {
              indicatorLabels.push({
                label: item.title,
                value: item.value,
                color: item.color,
              });
            }
          }
        }
      }

      const paneTags = this.axisRenderer.renderPriceAxis(pane.priceAxisBackend, {
        side: this.priceAxisSide,
        ticks,
        priceScale: pane.priceScale,
        minMove,
        lastPrice: pane.isMain ? lastClose : undefined,
        isLastUp:
          pane.isMain && lastClose !== undefined && lastOpen !== undefined
            ? lastClose >= lastOpen
            : undefined,
        countdown: pane.isMain ? countdown : undefined,
        crosshairPrice: crosshairP,
        theme: this.theme,
        locale: this.locale,
        quoteAsset:
          pane.isMain && this.showQuoteCurrencyBadge
            ? this.symbolInfo.quoteAsset
            : undefined,
        highPrice,
        lowPrice,
        indicatorLabels,
        compactLargeValues,
        fontSize: this.axisFontSize,
        showLastPriceLabel: this.showLastPriceLabel,
        noOverlappingLabels: this.noOverlappingLabels,
        highLowMode: this.highLowLabelMode,
        indicatorLabelMode: this.indicatorAxisLabelMode,
        showBidAsk: pane.isMain && this.showBidAskLines,
        fontFamily: this.uiFontFamily,
        monoFontFamily: this.monoFontFamily,
      });
      if (paneTags.length > 0) {
        tagsByPane.set(pane.id, paneTags);
      }
    }
    return tagsByPane;
  }

  private renderTimeAxis(timeTicks: TimeTickMark[]): void {
    const plotW = this.getMainPane().plotWidth;
    this.axisRenderer.renderTimeAxis(this.timeAxisBackend, {
      ticks: timeTicks,
      crosshairTime: this.crosshairTime,
      crosshairX: this.crosshairX,
      interval: this.interval,
      timeScale: this.timeScale,
      chartWidth: plotW,
      theme: this.theme,
      locale: this.locale,
      fontSize: this.axisFontSize,
      timezoneOffsetHours: this.timezoneOffsetHours,
      dateFormat: this.dateFormat,
      showDayOfWeek: this.showDayOfWeek,
      monoFontFamily: this.monoFontFamily,
    });
  }
}
