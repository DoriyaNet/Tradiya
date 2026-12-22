import type {
  OrderflowConnectionConfig,
  OrderflowOverlaySettings,
} from './orderflow.js';
import type { MarketExchangeId } from './symbols.js';

export interface Bar {
  /** UTC epoch seconds */
  time: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
}

export type Interval =
  | '1m'
  | '3m'
  | '5m'
  | '15m'
  | '30m'
  | '1h'
  | '2h'
  | '4h'
  | '1d'
  | '1w';

export const ALL_INTERVALS: readonly Interval[] = [
  '1m',
  '3m',
  '5m',
  '15m',
  '30m',
  '1h',
  '2h',
  '4h',
  '1d',
  '1w',
] as const;

export function intervalToSeconds(interval: Interval): number {
  switch (interval) {
    case '1m':
      return 60;
    case '3m':
      return 180;
    case '5m':
      return 300;
    case '15m':
      return 900;
    case '30m':
      return 1800;
    case '1h':
      return 3600;
    case '2h':
      return 7200;
    case '4h':
      return 14400;
    case '1d':
      return 86400;
    case '1w':
      return 604800;
  }
}

export type AssetCategory =
  | 'crypto'
  | 'stock'
  | 'metal'
  | 'commodity'
  | 'index'
  | 'forex';

export type MarketSegment = 'spot' | 'perp';

export interface SymbolInfo {
  symbol: string;
  ticker: string;
  name: string;
  exchange: string;
  type:
    | 'crypto'
    | 'spot'
    | 'futures'
    | 'mock'
    | 'stock'
    | 'metal'
    | 'commodity'
    | 'index'
    | 'forex';
  pricescale: number;
  minMove: number;
  baseAsset?: string;
  quoteAsset?: string;
  category?: AssetCategory;
  market?: MarketSegment;
  instId?: string;
  qualifiedSymbol?: string;
  tradfi?: boolean;
  keywords?: string[];
}

export interface Ticker24h {
  symbol: string;
  lastPrice: number;
  priceChange: number;
  priceChangePercent: number;
  high24h: number;
  low24h: number;
  volume24h: number;
}

export type ChartStyle =
  | 'candles'
  | 'hollow'
  | 'bars'
  | 'line'
  | 'area'
  | 'heikin_ashi';

export type PriceScaleMode =
  | 'normal'
  | 'logarithmic'
  | 'percentage'
  | 'indexed100';

export type PriceAxisSide = 'right' | 'left' | 'none';

export type ThemeMode = 'dark' | 'pure-black' | 'light';

export interface ChartTheme {
  mode: ThemeMode;
  bg: string;
  surface: string;
  hover: string;
  gutter: string;
  border: string;
  textPrimary: string;
  textSecondary: string;
  grid: string;
  crosshair: string;
  crosshairLabelBg: string;
  crosshairLabelText: string;
  upColor: string;
  downColor: string;
  accent: string;
  selectionBg: string;
}

export const DARK_THEME: ChartTheme = {
  mode: 'dark',
  bg: '#060709',
  surface: '#0B0D12',
  hover: '#131720',
  gutter: '#0F1218',
  border: '#1D222D',
  textPrimary: '#F4F6FA',
  textSecondary: '#8A93A5',
  grid: 'rgba(255,255,255,0.12)',
  crosshair: 'rgba(255,255,255,0.72)',
  crosshairLabelBg: '#1A1E29',
  crosshairLabelText: '#FFFFFF',
  upColor: '#089981',
  downColor: '#F23645',
  accent: '#2962FF',
  selectionBg: 'rgba(41,98,255,0.18)',
};

export const PURE_BLACK_THEME: ChartTheme = {
  mode: 'pure-black',
  bg: '#000000',
  surface: '#07080B',
  hover: '#11141B',
  gutter: '#0A0C10',
  border: '#1A1E28',
  textPrimary: '#FFFFFF',
  textSecondary: '#8A93A5',
  grid: 'rgba(255,255,255,0.12)',
  crosshair: 'rgba(255,255,255,0.75)',
  crosshairLabelBg: '#161922',
  crosshairLabelText: '#FFFFFF',
  upColor: '#089981',
  downColor: '#F23645',
  accent: '#2962FF',
  selectionBg: 'rgba(41,98,255,0.2)',
};

export const LIGHT_THEME: ChartTheme = {
  mode: 'light',
  bg: '#FFFFFF',
  surface: '#FFFFFF',
  hover: '#F5F6F8',
  gutter: '#EBECEF',
  border: '#E5E7EB',
  textPrimary: '#0B0D11',
  textSecondary: '#5E6675',
  grid: 'rgba(15,23,42,0.12)',
  crosshair: 'rgba(11,13,17,0.68)',
  crosshairLabelBg: '#111318',
  crosshairLabelText: '#FFFFFF',
  upColor: '#089981',
  downColor: '#F23645',
  accent: '#2962FF',
  selectionBg: 'rgba(41,98,255,0.12)',
};

export function getThemeTokens(mode: ThemeMode): ChartTheme {
  switch (mode) {
    case 'light':
      return LIGHT_THEME;
    case 'pure-black':
    case 'dark':
    default:
      return PURE_BLACK_THEME;
  }
}

export type DataSourceKind = 'mock' | MarketExchangeId;

export interface HistoryRequest {
  symbol: string;
  interval: Interval;
  to?: number;
  limit?: number;
}

export interface HistoryResponse {
  bars: Bar[];
  noMoreData: boolean;
}

export type BarCallback = (bar: Bar) => void;
export type TickerCallback = (ticker: Ticker24h) => void;

export interface IDatafeed {
  readonly id: string;
  getSymbols(query?: string): Promise<SymbolInfo[]>;
  resolveSymbol(symbol: string): Promise<SymbolInfo | null>;
  getHistory(req: HistoryRequest): Promise<HistoryResponse>;
  subscribeBars(
    symbol: string,
    interval: Interval,
    onBar: BarCallback,
  ): () => void;
  subscribeTickers?(symbols: string[], onTicker: TickerCallback): () => void;
  getTickers?(symbols: string[]): Promise<Ticker24h[]>;
  ping?(): Promise<number>;
}

export interface IStorageAdapter {
  get<T>(store: string, key: string): Promise<T | null>;
  set<T>(store: string, key: string, value: T): Promise<void>;
  delete(store: string, key: string): Promise<void>;
  getAll<T>(store: string): Promise<Array<{ key: string; value: T }>>;
  clear(store: string): Promise<void>;
}

// ============================================================================
// Drawings
// ============================================================================

export type MagnetMode = 'off' | 'weak' | 'strong';

export type DrawingType =
  // 1. Trend Line Tools
  | 'trendline'
  | 'ray'
  | 'info_line'
  | 'extended_line'
  | 'trend_angle'
  | 'hline'
  | 'hray'
  | 'vline'
  | 'cross_line'
  | 'channel'
  | 'disjoint_channel'
  | 'flat_channel'
  // 2. Gann and Fibonacci Tools
  | 'fib_retracement'
  | 'fib_extension'
  | 'fib_channel'
  | 'fib_time_zone'
  | 'fib_fan'
  | 'fib_circles'
  | 'pitchfork'
  | 'gann_box'
  | 'gann_fan'
  // 3. Geometric Shapes & Brush
  | 'brush'
  | 'highlighter'
  | 'rect'
  | 'rotated_rect'
  | 'circle'
  | 'ellipse'
  | 'triangle'
  | 'arc'
  | 'polyline'
  | 'arrow'
  | 'arrow_marker'
  // 4. Annotation Tools
  | 'text'
  | 'anchored_note'
  | 'callout'
  | 'price_label'
  | 'flag_mark'
  // 5. Patterns
  | 'xabcd_pattern'
  | 'abcd_pattern'
  | 'triangle_pattern'
  | 'head_shoulders'
  | 'elliott_impulse'
  | 'elliott_correction'
  | 'cyclic_lines'
  // 6. Forecasting and Measurement
  | 'long_position'
  | 'short_position'
  | 'forecast'
  | 'bars_pattern'
  | 'price_range'
  | 'date_range'
  | 'date_price_range';

export interface DrawingPoint {
  time: number;
  price: number;
  logicalFallback?: number;
}

export interface DrawingStyle {
  color: string;
  lineWidth: number;
  lineStyle: 'solid' | 'dashed' | 'dotted';
  fillColor?: string;
  fillOpacity?: number;
  fontSize?: number;
  showLabels?: boolean;
  extendLeft?: boolean;
  extendRight?: boolean;
}

export interface DrawingObject {
  id: string;
  type: DrawingType;
  paneId: string;
  points: DrawingPoint[];
  style: DrawingStyle;
  text?: string;
  visible: boolean;
  locked: boolean;
  zIndex: number;
  createdAt: number;
}

// ============================================================================
// Indicators & Scripts
// ============================================================================

export type BuiltinIndicatorType =
  | 'MA'
  | 'EMA'
  | 'WMA'
  | 'BOLL'
  | 'VWAP'
  | 'SAR'
  | 'VOL'
  | 'MACD'
  | 'RSI'
  | 'KDJ'
  | 'ATR'
  | 'OBV';

export type IndicatorType = BuiltinIndicatorType | 'PINE_SCRIPT';

export interface IndicatorConfig {
  id: string;
  type: IndicatorType;
  name: string;
  pane: 'main' | 'sub';
  paneId?: string;
  visible: boolean;
  params: Record<string, number | string | boolean>;
  colors?: Record<string, string>;
  scriptSource?: string;
  scriptResult?: ScriptExecutionResult;
}

export interface PlotSeries {
  id: string;
  title: string;
  values: (number | null)[];
  color: string;
  lineWidth: number;
  style: 'line' | 'histogram' | 'area' | 'circles' | 'stepline';
  colors?: (string | null)[];
}

export interface PlotHLine {
  id: string;
  price: number;
  title?: string;
  color: string;
  lineStyle: 'solid' | 'dashed' | 'dotted';
  lineWidth: number;
}

export interface PlotShape {
  id: string;
  title?: string;
  indices: number[];
  shape: 'triangleup' | 'triangledown' | 'circle' | 'cross' | 'diamond';
  location: 'abovebar' | 'belowbar' | 'top' | 'bottom' | 'absolute';
  color: string;
  text?: string;
  values?: (number | null)[];
}

export interface PlotFill {
  id: string;
  plot1Id: string;
  plot2Id: string;
  color: string;
  opacity: number;
}

export interface BgColorPoint {
  index: number;
  color: string;
}

export interface IndicatorComputeResult {
  id: string;
  name: string;
  pane: 'main' | 'sub';
  plots: PlotSeries[];
  hlines: PlotHLine[];
  shapes: PlotShape[];
  fills: PlotFill[];
  bgcolors: BgColorPoint[];
  lastValues: Array<{ title: string; value: number | null; color: string }>;
}

export interface ScriptDiagnostic {
  line: number;
  column: number;
  endLine?: number;
  endColumn?: number;
  severity: 'error' | 'warning';
  message: string;
}

export interface ScriptInputDef {
  id: string;
  title: string;
  type: 'int' | 'float' | 'bool' | 'color';
  defaultValue: number | boolean | string;
  min?: number;
  max?: number;
  step?: number;
}

export interface ScriptExecutionResult {
  ok: boolean;
  title: string;
  overlay: boolean;
  inputs: ScriptInputDef[];
  plots: PlotSeries[];
  hlines: PlotHLine[];
  shapes: PlotShape[];
  fills: PlotFill[];
  bgcolors: BgColorPoint[];
  diagnostics: ScriptDiagnostic[];
  executionMs: number;
}

// ============================================================================
// Alerts
// ============================================================================

export type AlertCondition =
  | 'price_above'
  | 'price_below'
  | 'crossing_up'
  | 'crossing_down'
  | 'percent_change';

export type AlertFrequency = 'once' | 'once_per_bar' | 'every_time';

export interface AlertRule {
  id: string;
  symbol: string;
  interval: Interval;
  condition: AlertCondition;
  targetValue: number;
  frequency: AlertFrequency;
  active: boolean;
  note?: string;
  lastBarTimeTriggered?: number;
  triggerCount: number;
  createdAt: number;
}

export interface AlertTriggerEvent {
  alertId: string;
  symbol: string;
  interval: Interval;
  condition: AlertCondition;
  targetValue: number;
  actualPrice: number;
  barTime: number;
  triggeredAt: number;
  note?: string;
}

// ============================================================================
// Paper Trading
// ============================================================================

export type OrderSide = 'buy' | 'sell';
export type OrderType = 'market' | 'limit' | 'stop';
export type OrderStatus = 'open' | 'filled' | 'cancelled';

export interface PaperOrder {
  id: string;
  symbol: string;
  side: OrderSide;
  type: OrderType;
  quantity: number;
  price?: number;
  stopPrice?: number;
  takeProfit?: number;
  stopLoss?: number;
  status: OrderStatus;
  filledPrice?: number;
  createdAt: number;
  updatedAt: number;
}

export interface PaperPosition {
  symbol: string;
  side: 'long' | 'short';
  quantity: number;
  entryPrice: number;
  markPrice: number;
  unrealizedPnl: number;
  unrealizedPnlPercent: number;
  takeProfit?: number;
  stopLoss?: number;
  updatedAt: number;
}

export interface PaperTrade {
  id: string;
  orderId: string;
  symbol: string;
  side: OrderSide;
  quantity: number;
  price: number;
  realizedPnl: number;
  fee: number;
  timestamp: number;
}

export interface PaperAccount {
  initialBalance: number;
  balance: number;
  equity: number;
  realizedPnl: number;
  unrealizedPnl: number;
  positions: Record<string, PaperPosition>;
  orders: PaperOrder[];
  trades: PaperTrade[];
}

// ============================================================================
// Workspace, Appearance, Engine Metrics & Multi-Chart Sync
// ============================================================================

export type LayoutMode = '1' | '2h' | '2v' | '3' | '4' | '6';

export type Locale = 'zh-CN' | 'en-US';

export type TimeRangePreset =
  | '1D'
  | '5D'
  | '1M'
  | '3M'
  | '6M'
  | 'YTD'
  | '1Y'
  | '5Y'
  | 'ALL';

export type RendererBackendKind = 'canvas2d' | 'webgl2';

export type CandleColorScheme = 'international' | 'asian';

export type LineDashStyle = 'solid' | 'dashed' | 'dotted';

export type GridMode = 'both' | 'vertical' | 'horizontal' | 'none';

export type ScaleButtonsMode = 'always' | 'hover' | 'never';

export type HighLowLabelMode = 'name_value' | 'name_value_line' | 'value' | 'none';

export type IndicatorAxisLabelMode = 'name_value' | 'value' | 'none';

export type DateFormatKind = 'yyyy-mm-dd' | 'yyyy/mm/dd' | 'locale';

export type FontFamilyPreset =
  | 'system'
  | 'lxgw-wenkai'
  | 'inter'
  | 'jetbrains-mono'
  | 'yahei'
  | 'serif';

export type AnimationSpeed = 'off' | 'fast' | 'normal' | 'slow';

export function resolveAnimationScale(speed: AnimationSpeed = 'normal'): number {
  switch (speed) {
    case 'off':
      return 0;
    case 'fast':
      return 1;
    case 'slow':
      return 2.1;
    case 'normal':
    default:
      return 1.45;
  }
}

export function resolveFontStack(preset: FontFamilyPreset = 'system'): {
  ui: string;
  mono: string;
} {
  switch (preset) {
    case 'lxgw-wenkai':
      return {
        ui: '"LXGW WenKai Screen", "LXGW WenKai", "PingFang SC", "Microsoft YaHei", sans-serif',
        mono: '"JetBrains Mono", "LXGW WenKai Screen", ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace',
      };
    case 'inter':
      return {
        ui: '"Inter", -apple-system, BlinkMacSystemFont, "PingFang SC", "Microsoft YaHei", sans-serif',
        mono: '"JetBrains Mono", "Inter", ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace',
      };
    case 'jetbrains-mono':
      return {
        ui: '"JetBrains Mono", "PingFang SC", "Microsoft YaHei", ui-monospace, monospace',
        mono: '"JetBrains Mono", ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace',
      };
    case 'yahei':
      return {
        ui: '"Microsoft YaHei", "PingFang SC", "Noto Sans SC", "Segoe UI", sans-serif',
        mono: 'ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, "Microsoft YaHei", monospace',
      };
    case 'serif':
      return {
        ui: '"LXGW WenKai Screen", "Source Han Serif SC", "Noto Serif SC", "Songti SC", Georgia, serif',
        mono: 'ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace',
      };
    case 'system':
    default:
      return {
        ui: '-apple-system, BlinkMacSystemFont, "Trebuchet MS", Roboto, "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif',
        mono: 'ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace',
      };
  }
}

export interface ChartAppearanceSettings {
  locale: Locale;
  showGrid: boolean;
  showWatermark: boolean;
  showCountdown: boolean;
  showHighLowLabels: boolean;
  showIndicatorAxisLabels: boolean;
  priceAxisSide: PriceAxisSide;
  candleColorScheme: CandleColorScheme;
  rendererBackend: RendererBackendKind;
  proxyUrl: string;

  // Symbol & Candles
  candleUpColor?: string;
  candleDownColor?: string;
  showCandleWick?: boolean;
  wickUpColor?: string;
  wickDownColor?: string;
  showCandleBorder?: boolean;
  borderUpColor?: string;
  borderDownColor?: string;
  showLastPriceLine?: boolean;
  lastPriceLineStyle?: LineDashStyle;
  timezoneOffsetHours?: number;

  // Status line
  showSymbolTitle?: boolean;
  showOhlcValues?: boolean;
  showBarChangeValues?: boolean;
  showVolumeInLegend?: boolean;
  showIndicatorTitles?: boolean;
  showIndicatorValues?: boolean;

  // Scales & lines
  showLastPriceLabel?: boolean;
  showQuoteCurrencyBadge?: boolean;
  priceScaleInverted?: boolean;
  axisFontSize?: number;
  topMarginPct?: number;
  bottomMarginPct?: number;
  rightOffsetBars?: number;
  scaleButtonsMode?: ScaleButtonsMode;
  noOverlappingLabels?: boolean;
  highLowLabelMode?: HighLowLabelMode;
  indicatorAxisLabelMode?: IndicatorAxisLabelMode;
  showBidAskLines?: boolean;
  showDayOfWeek?: boolean;
  dateFormat?: DateFormatKind;

  // Canvas & Crosshair
  fontFamily?: FontFamilyPreset;
  animationSpeed?: AnimationSpeed;
  gridMode?: GridMode;
  gridStyle?: LineDashStyle;
  gridColor?: string;
  customBgColor?: string;
  crosshairVisible?: boolean;
  crosshairStyle?: LineDashStyle;
  crosshairWidth?: number;
  crosshairColor?: string;
  watermarkOpacity?: number;
  showPaneScaleButtons?: boolean;

  // Profile & Snapshot
  userName?: string;
  userAvatarDataUrl?: string;
  includeAvatarInSnapshot?: boolean;

  // Trading
  showPositionsOnChart?: boolean;
  strictPositionMatchOnChart?: boolean;
  showOrdersOnChart?: boolean;
  showAlertsOnChart?: boolean;
  showQuickBuySellButtons?: boolean;
}

export interface PaneRectInfo {
  id: string;
  isMain: boolean;
  top: number;
  height: number;
  collapsed: boolean;
  maximized?: boolean;
  autoScale: boolean;
  priceScaleMode: PriceScaleMode;
}

export interface RenderMetrics {
  backend: RendererBackendKind;
  lastFrameMs: number;
  avgFrameMs: number;
  barCount: number;
  visibleBars: number;
}

export interface SyncOptions {
  crosshair: boolean;
  symbol: boolean;
  interval: boolean;
  timeRange: boolean;
}

export interface ChartPaneWorkspaceState {
  id: string;
  symbol: string;
  interval: Interval;
  chartStyle: ChartStyle;
  priceScaleMode: PriceScaleMode;
  indicators: IndicatorConfig[];
  orderflowOverlay?: OrderflowOverlaySettings;
}

export interface WatchlistFolder {
  id: string;
  name: string;
  symbols: string[];
  collapsed?: boolean;
}

export interface WorkspaceSnapshot {
  version: number;
  layout: LayoutMode;
  activeChartId: string;
  theme: ThemeMode;
  dataSource: DataSourceKind;
  sync: SyncOptions;
  watchlist: string[];
  watchlistFolders?: WatchlistFolder[];
  charts: ChartPaneWorkspaceState[];
  drawingsBySymbol: Record<string, DrawingObject[]>;
  appearance?: ChartAppearanceSettings;
  favoriteTools?: DrawingType[];
  orderflowConnection?: OrderflowConnectionConfig;
  savedAt: number;
}
