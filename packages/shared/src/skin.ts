import type { AnimationSpeed, ChartTheme, ThemeMode } from './types.js';

export type SkinId = string;
export type SkinSourceKind = 'builtin' | 'indexeddb' | 'desktop-fs';

export interface SkinMeta {
  id: SkinId;
  name: string;
  author: string;
  version: string;
  description?: string;
  baseTheme: ThemeMode;
  source: SkinSourceKind;
  folderName?: string;
  updatedAt: number;
}

export interface SkinColors {
  // UI Chrome
  bg?: string;
  surface?: string;
  hover?: string;
  gutter?: string;
  border?: string;
  textPrimary?: string;
  textSecondary?: string;
  accent?: string;
  accentSoft?: string;
  glassBg?: string;
  glassPopoverBg?: string;
  glassBorder?: string;
  modalBackdrop?: string;
  scrollbarThumb?: string;
  upColor?: string;
  downColor?: string;
  grid?: string;
  crosshair?: string;
  crosshairLabelBg?: string;
  crosshairLabelText?: string;
  selectionBg?: string;

  // Candles & Series
  candleUpBody?: string;
  candleDownBody?: string;
  candleUpWick?: string;
  candleDownWick?: string;
  candleUpBorder?: string;
  candleDownBorder?: string;
  candleHollowUp?: boolean;
  candleHollowDown?: boolean;
  volumeUp?: string;
  volumeDown?: string;
  lastPriceLine?: string;
  lastPriceGlow?: boolean;
  volumeSpikeGlow?: boolean;

  // Trading Overlays
  positionLongBg?: string;
  positionShortBg?: string;
  orderLimit?: string;
  orderStop?: string;
  takeProfit?: string;
  stopLoss?: string;
  alertLine?: string;

  // Default Indicator Colors
  ma1?: string;
  ma2?: string;
  ma3?: string;
  ma4?: string;
  bollUpper?: string;
  bollMiddle?: string;
  bollLower?: string;
  vwap?: string;
}

export type ChartBackgroundFit = 'cover' | 'contain' | 'center' | 'tile';

export type GridPattern = 'lines' | 'crosshair-matrix' | 'dots';

export type WatermarkPosition =
  | 'center'
  | 'bottom-left'
  | 'bottom-right'
  | 'top-right';

export type SkinEasingStyle = 'smooth' | 'mechanical';

export interface SkinTacticalConfig {
  tacticalBanner?: boolean;
  commsMoodReactive?: boolean;
}

export interface SkinGeometry {
  radiusSm?: number;
  radiusMd?: number;
  radiusLg?: number;
  borderWidth?: number;
  glassBlurPx?: number;
  glassOpacity?: number;
  topBarHeight?: number;
  leftBarWidth?: number;
  rightRailWidth?: number;
  panelGap?: number;
  candleWidthRatio?: number;
  backgroundDim?: number;
  backgroundBlur?: number;
  chartBackgroundOpacity?: number;
  chartBackgroundFit?: ChartBackgroundFit;
  watermarkOpacity?: number;
  gridPattern?: GridPattern;
  surfaceGrainOpacity?: number;
  watermarkPosition?: WatermarkPosition;
  hazardStripe?: boolean;
  labelTracking?: number;
}

export interface SkinFonts {
  uiFont?: string;
  monoFont?: string;
  displayFont?: string;
  uiFontSize?: number;
  axisFontSize?: number;
}

export type SkinCursorScope = 'app' | 'chart' | 'off';

export interface SkinCursorConfig {
  enabled: boolean;
  rotate: boolean;
  expand: boolean;
  trail: boolean;
  scale: number;
  scope: SkinCursorScope;
  crosshairCenterSize?: number;
  crosshairLockReticle?: boolean;
}

export type SkinAudioEvent =
  | 'ui-click'
  | 'ui-hover'
  | 'ui-switch'
  | 'modal-open'
  | 'modal-close'
  | 'drawing-snap'
  | 'order-submit'
  | 'order-filled-buy'
  | 'order-filled-sell'
  | 'order-cancel'
  | 'order-rejected'
  | 'position-close-profit'
  | 'position-close-loss'
  | 'tp-hit'
  | 'sl-hit'
  | 'alert-trigger'
  | 'liquidation-alert';

export interface SkinAudioConfig {
  enabled: boolean;
  masterVolume: number;
  uiVolume: number;
  tradeVolume: number;
  alertVolume: number;
  useSynthFallback: boolean;
}

export interface SkinAnimationConfig {
  speed?: AnimationSpeed;
  scaleOverride?: number;
  easingStyle?: SkinEasingStyle;
}

export interface SkinShareCardConfig {
  bgColor?: string;
  accentColor?: string;
  textPrimary?: string;
  textSecondary?: string;
  upColor?: string;
  downColor?: string;
  borderColor?: string;
  fontFamily?: string;
  watermarkText?: string;
}

export type SkinOrderflowPaletteStop = readonly [
  pos: number,
  r: number,
  g: number,
  b: number,
  a: number,
];

export interface SkinOrderflowPalettes {
  aurora?: SkinOrderflowPaletteStop[];
  bid?: SkinOrderflowPaletteStop[];
  ask?: SkinOrderflowPaletteStop[];
  barBid?: SkinOrderflowPaletteStop[];
  barAsk?: SkinOrderflowPaletteStop[];
  liquidation?: SkinOrderflowPaletteStop[];
}

// ============================================================================
// Option B: Free-Grid Drag-and-Drop Trading Panel & Floating HUD Contracts
// ============================================================================

export type TradiyaPanelWidgetType =
  | 'chart'
  | 'order_entry'
  | 'positions'
  | 'watchlist'
  | 'orderflow'
  | 'data_window'
  | 'alerts'
  | 'objects'
  | 'symbol_details'
  | 'quick_trade_pad'
  | 'pnl_ticker'
  | 'clock_ping'
  | 'custom_image'
  | 'tactical_comms';

export interface FreeGridPanelItem {
  id: string;
  type: TradiyaPanelWidgetType;
  title?: string;
  x: number;
  y: number;
  w: number;
  h: number;
  minW?: number;
  minH?: number;
  visible: boolean;
  locked?: boolean;
  showHeader?: boolean;
  opacity?: number;
  transparent?: boolean;
  zIndex?: number;
  config?: Record<string, unknown>;
}

export type HudAnchor = 'top-left' | 'top-right' | 'bottom-left' | 'bottom-right';

export type FloatingHudWidgetType =
  | 'pnl_ticker'
  | 'quick_trade_pad'
  | 'clock_ping'
  | 'custom_image'
  | 'tactical_comms';

export interface FloatingHudWidget {
  id: string;
  type: FloatingHudWidgetType;
  anchor: HudAnchor;
  offsetX: number;
  offsetY: number;
  width: number;
  height: number;
  scale: number;
  opacity: number;
  visible: boolean;
  locked?: boolean;
  config?: Record<string, unknown>;
}

export interface SkinChromeConfig {
  showTopBar: boolean;
  showLeftDrawingBar: boolean;
  leftBarSide: 'left' | 'right';
  showRightRail: boolean;
  showBottomStrip: boolean;
  showFavoritesBar: boolean;
  compactMode: boolean;
}

export interface SkinGridConfig {
  columns: number;
  rowHeight: number;
  gap: number;
}

export interface SkinLayoutConfig {
  mode: 'classic' | 'free-grid';
  chrome: SkinChromeConfig;
  grid: SkinGridConfig;
  panels: FreeGridPanelItem[];
  hudWidgets: FloatingHudWidget[];
}

export interface SkinConfig {
  meta: SkinMeta;
  colors: SkinColors;
  geometry: SkinGeometry;
  fonts: SkinFonts;
  cursor: SkinCursorConfig;
  audio: SkinAudioConfig;
  animation: SkinAnimationConfig;
  shareCard: SkinShareCardConfig;
  orderflowPalettes: SkinOrderflowPalettes;
  tactical?: SkinTacticalConfig;
  watermarkText?: string;
}

export interface SkinAssetRecord {
  path: string;
  mimeType: string;
  bytes: Uint8Array;
}

export interface StoredSkinAsset {
  path: string;
  mimeType: string;
  base64: string;
}

export interface StoredSkinBundle {
  id: SkinId;
  source: SkinSourceKind;
  folderName?: string;
  updatedAt: number;
  skinIni: string;
  layoutJson?: string;
  customCss?: string;
  assets: StoredSkinAsset[];
}

export interface SkinChartCandleColors {
  upBody?: string;
  downBody?: string;
  upWick?: string;
  downWick?: string;
  upBorder?: string;
  downBorder?: string;
  volumeUp?: string;
  volumeDown?: string;
  lastPriceLine?: string;
}

export interface SkinChartTradingColors {
  positionLongBg?: string;
  positionShortBg?: string;
  orderLimit?: string;
  orderStop?: string;
  takeProfit?: string;
  stopLoss?: string;
  alertLine?: string;
}

export interface SkinChartOrderflowPaletteLuts {
  aurora?: readonly string[];
  bid?: readonly string[];
  ask?: readonly string[];
  barBid?: readonly string[];
  barAsk?: readonly string[];
  liquidation?: readonly string[];
}

export interface SkinChartRuntime {
  themeOverrides?: Partial<ChartTheme>;
  candleColors?: SkinChartCandleColors;
  candleWidthRatio?: number;
  candleHollowUp?: boolean;
  candleHollowDown?: boolean;
  lastPriceGlow?: boolean;
  volumeSpikeGlow?: boolean;
  gridPattern?: GridPattern;
  backgroundImage?: CanvasImageSource | null;
  backgroundOpacity?: number;
  backgroundFit?: ChartBackgroundFit;
  watermarkImage?: CanvasImageSource | null;
  watermarkOpacity?: number;
  watermarkText?: string;
  watermarkPosition?: WatermarkPosition;
  crosshairCenterImage?: CanvasImageSource | null;
  crosshairCenterSize?: number;
  crosshairLockReticle?: boolean;
  tradingColors?: SkinChartTradingColors;
  orderflowPalettes?: SkinChartOrderflowPaletteLuts;
}
