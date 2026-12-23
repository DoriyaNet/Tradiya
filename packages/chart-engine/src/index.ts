export { ColumnarBarStore, type RangeMinMax } from './model/ColumnarBarStore';
export {
  TimeScale,
  MIN_BAR_SPACING,
  MAX_BAR_SPACING,
  DEFAULT_BAR_SPACING,
  DEFAULT_RIGHT_OFFSET,
  type LogicalRange,
  type TimeTickMark,
} from './model/TimeScale';
export { PriceScale, type PriceTick, decimalsFromMinMove } from './model/PriceScale';

export type { IRendererBackend, TextDrawOptions } from './renderer/IRendererBackend';
export {
  Canvas2DBackend,
  NullRendererBackend,
  createCanvasBackend,
  type CandleBodyGeometry,
} from './renderer/Canvas2DBackend';
export { WebGL2Backend, createRendererBackend } from './renderer/WebGL2Backend';

export { GridRenderer } from './primitives/GridRenderer';
export { SeriesRenderer, formatBarCountdown } from './primitives/SeriesRenderer';
export {
  AxisRenderer,
  type IndicatorAxisLabel,
  type PriceAxisRenderOptions,
  type TimeAxisRenderOptions,
} from './primitives/AxisRenderer';
export {
  CrosshairRenderer,
  type CrosshairState,
  type MeasurementState,
  type ZoomBoxRect,
} from './primitives/CrosshairRenderer';

export {
  computeSMA,
  computeEMA,
  computeWMA,
  computeBuiltinIndicator,
} from './indicators/builtin';
export { IndicatorEngine } from './indicators/IndicatorEngine';

export {
  FIB_LEVELS,
  FIB_EXT_LEVELS,
  FIB_CHANNEL_LEVELS,
  FIB_TIME_SEQ,
  FIB_FAN_RATIOS,
  GANN_RATIOS,
  HIT_THRESHOLD_PX,
  HANDLE_RADIUS_PX,
  pointToLogicalIndex,
  drawingPointToPixel,
  pixelToDrawingPoint,
  distanceToSegment,
  distanceToRay,
  distanceToLine,
  distanceToRectBorder,
  getTextBoundingBox,
  hitTestSingleDrawing,
  hitTestDrawings,
  type PixelPoint,
  type HitTestResult,
} from './drawings/HitTest';
export { applyMagnet, WEAK_MAGNET_RADIUS_PX, type MagnetResult } from './drawings/Magnet';
export {
  DrawingManager,
  AddDrawingCommand,
  RemoveDrawingCommand,
  UpdateDrawingCommand,
  ClearDrawingsCommand,
  type DrawingCommand,
} from './drawings/DrawingManager';
export { DrawingRenderer, type DrawingFontOptions } from './drawings/DrawingRenderer';

export { TradingOverlay, type TradingHitRegion } from './overlays/TradingOverlay';
export {
  ORDERBOOK_AURORA_PALETTE,
  ORDERBOOK_BID_PALETTE,
  ORDERBOOK_ASK_PALETTE,
  ORDERBOOK_BAR_BID_PALETTE,
  ORDERBOOK_BAR_ASK_PALETTE,
  LIQUIDATION_HEATMAP_PALETTE,
  LIQUIDATION_VIRIDIS_PALETTE,
  LIQUIDATION_MAGMA_PALETTE,
  LIQUIDATION_CLASSIC_PALETTE,
  buildPaletteLut,
  timeToPlotX,
  formatCompactUsd,
  type RgbaStop,
} from './overlays/orderflowPalettes';
export {
  OrderbookHeatmapOverlay,
  type OrderbookCustomPalettes,
} from './overlays/OrderbookHeatmapOverlay';
export { LiquidationHeatmapOverlay } from './overlays/LiquidationHeatmapOverlay';
export { LiquidationProfileOverlay } from './overlays/LiquidationProfileOverlay';
export {
  OrderbookWallsOverlay,
  type OrderbookWallBarContext,
} from './overlays/OrderbookWallsOverlay';
export { LiquidationEventsOverlay } from './overlays/LiquidationEventsOverlay';
export {
  InteractionController,
  type ContextMenuPayload,
  type InteractionHost,
} from './interaction/InteractionController';

export { InvalidationScheduler, type InvalidationLevel } from './core/InvalidationScheduler';
export { Pane, type PaneOptions } from './core/Pane';
export {
  ChartEngine,
  type ChartEngineOptions,
  type ChartEngineCallbacks,
  type CrosshairMoveEvent,
  type DrawingScreenBounds,
  type ViewportBounds,
} from './core/ChartEngine';
