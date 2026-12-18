import type {
  Bar,
  HeatmapQuery,
  LiquidationEvent,
  LiquidationEventsQuery,
  LiquidationHeatmapMatrix,
  LiquidationMapQuery,
  LiquidationMapSnapshot,
  OrderbookDepthQuery,
  OrderbookDepthSnapshot,
  OrderbookHeatmapMatrix,
  OrderflowServerCapabilities,
  OrderflowStreamSub,
  OrderflowWsMessage,
} from '@tradiya/shared';

export interface IOrderflowProvider {
  readonly id: string;
  getCapabilities(): Promise<OrderflowServerCapabilities>;
  getOrderbookDepth(params: OrderbookDepthQuery): Promise<OrderbookDepthSnapshot>;
  getOrderbookHeatmap(
    params: HeatmapQuery,
    signal?: AbortSignal,
  ): Promise<OrderbookHeatmapMatrix>;
  getLiquidationMap(
    params: LiquidationMapQuery,
    signal?: AbortSignal,
  ): Promise<LiquidationMapSnapshot>;
  getLiquidationHeatmap(
    params: HeatmapQuery,
    signal?: AbortSignal,
  ): Promise<LiquidationHeatmapMatrix>;
  getLiquidationEvents(params: LiquidationEventsQuery): Promise<LiquidationEvent[]>;
  subscribeStream(
    subscriptions: OrderflowStreamSub[],
    onMessage: (msg: OrderflowWsMessage) => void,
  ): () => void;
  setContextBars?(symbol: string, bars: readonly Bar[]): void;
  dispose?(): void;
}
