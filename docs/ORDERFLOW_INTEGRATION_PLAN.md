# 订单簿聚合、热力图与清算地图客户端集成规划 (`ORDERFLOW_INTEGRATION_PLAN`)

本文档规划如何在开源仓库 **Tradiya**（Web + Tauri Desktop）中零破坏地集成**多所订单簿聚合统计、2D 订单簿热力图、清算地图（1D 分布）与清算热力图（2D 矩阵）**图层叠加，并与私有服务端 `TradiyaBackend`（或任何实现 `API_CONTRACT_V1` 的自建服务端）无缝对接。

---

## 1. 核心设计原则

1. **开源独立性与优雅降级**：
   - Tradiya 即使不配置任何服务端，原有 K 线、指标、画线、回放与模拟交易功能也必须 100% 正常可用；
   - 内置 `MockOrderflowProvider`，开发者在本地直接运行 `pnpm dev` 即可预览与调试所有热力图/清算叠加效果；
   - 连接服务端仅通过用户配置的 `Endpoint URL` + 可选 `API Key`，**不在开源库中硬编码私有服务域名或模型细节**。
2. **严守零第三方图表库原则**：
   - 所有热力矩阵、清算柱状图与盘口挂单墙均基于 `@tradiya/chart-engine` 现有的 `IRendererBackend`（Canvas 2D / WebGL2）手写渲染。
3. **与服务端 `API_CONTRACT_V1` 严格对齐**：
   - 时间戳：UTC Epoch **秒（integer）**，与 `Bar.time` 一致；
   - Canonical Symbol：`BTCUSDT`、`ETHUSDT` 等大写无分隔格式；
   - 交易所枚举：`binance | okx | bybit | bitget | gate | hyperliquid`；
   - 市场类型：`perp | spot | all`。

---

## 2. 分包改造清单

### 2.1 `@tradiya/shared` (`packages/shared/src/`)

1. **新增 `packages/shared/src/orderflow.ts`**（并在 `packages/shared/src/index.ts` 中 `export * from './orderflow.js'`）：
   定义与 `API_CONTRACT_V1` 一致的客户端公开契约类型：
   - 枚举与联合类型：
     - `OrderflowExchange = 'binance' | 'okx' | 'bybit' | 'bitget' | 'gate' | 'hyperliquid'`
     - `OrderflowMarketType = 'perp' | 'spot' | 'all'`
     - `LiquidationWindow = '12h' | '24h' | '3d' | '7d' | '30d'`
     - `OrderflowHeatmapInterval = '1m' | '5m' | '15m' | '1h'`
     - `OrderflowSourceMode = 'off' | 'mock' | 'server'`
   - 核心数据结构：
     - `OrderflowServerCapabilities`（对应 `/api/v1/meta/capabilities`）
     - `OrderbookDepthSnapshot`、`OrderbookDepthBand`、`OrderbookWall`（对应 `/api/v1/orderbook/depth`）
     - `OrderbookHeatmapMatrix` & `OrderbookHeatmapColumn`（稀疏列 `[binIdx, usd][]`，对应 `/api/v1/orderbook/heatmap`）
     - `LiquidationMapSnapshot` & `LiquidationMapBucket`（含 `byLeverage: { x5, x10, x25, x50, x100 }` 与累计曲线，对应 `/api/v1/liquidation/map`）
     - `LiquidationHeatmapMatrix` & `LiquidationHeatmapColumn`（对应 `/api/v1/liquidation/heatmap`）
     - `LiquidationEvent`（对应 `/api/v1/liquidation/events`）
   - 配置与图层开关类型：
     - `OrderflowConnectionConfig`：`{ mode: OrderflowSourceMode; endpointUrl: string; apiKey?: string }`
     - `OrderflowOverlaySettings`：
       - `showOrderbookHeatmap: boolean`
       - `showLiquidationHeatmap: boolean`
       - `showLiquidationMap: boolean`
       - `showOrderbookWalls: boolean`
       - `showLiquidationEvents: boolean`
       - `marketType: OrderflowMarketType`
       - `exchanges: OrderflowExchange[]`（空数组代表全部在线交易所）
       - `liquidationWindow: LiquidationWindow`
       - `heatmapOpacity: number`（`0.1 ~ 0.95`）
       - `minUsdThreshold: number`（过滤低噪点小单）
2. **扩展 `packages/shared/src/types.ts`**：
   - 在 `WorkspaceSnapshot` 与 `ChartPaneWorkspaceState` 中增加可选的 `orderflowConnection?: OrderflowConnectionConfig` 与 `orderflowOverlay?: OrderflowOverlaySettings`（全部设为可选字段，兼容旧本地存储快照）。

---

### 2.2 `@tradiya/datafeed` (`packages/datafeed/src/`)

新增目录 `packages/datafeed/src/orderflow/`，并在 `packages/datafeed/src/index.ts` 导出：

1. **`IOrderflowProvider.ts`**：统一订单流数据源接口：
   ```ts
   export interface IOrderflowProvider {
     readonly id: string;
     getCapabilities(): Promise<OrderflowServerCapabilities>;
     getOrderbookDepth(params: OrderbookDepthQuery): Promise<OrderbookDepthSnapshot>;
     getOrderbookHeatmap(params: HeatmapQuery, signal?: AbortSignal): Promise<OrderbookHeatmapMatrix>;
     getLiquidationMap(params: LiquidationMapQuery, signal?: AbortSignal): Promise<LiquidationMapSnapshot>;
     getLiquidationHeatmap(params: HeatmapQuery, signal?: AbortSignal): Promise<LiquidationHeatmapMatrix>;
     getLiquidationEvents(params: LiquidationEventsQuery): Promise<LiquidationEvent[]>;
     subscribeStream(
       subscriptions: OrderflowStreamSub[],
       onMessage: (msg: OrderflowWsMessage) => void,
     ): () => void;
   }
   ```
2. **`TradiyaCloudOrderflowProvider.ts`**：
   - 支持传入自定义 `baseUrl`、`apiKey`（自动附加 `X-API-Key` 请求头）以及 `customFetch`（确保在 `@tradiya/desktop` Tauri 环境下可复用意向代理或系统网络栈）；
   - **视口查询优化**：内置 `150ms` 防抖、基于 `AbortController` 取消缩放/拖拽中的过期请求、轻量 LRU 缓存最近 `8` 个视口矩阵窗口；
   - **WS 增量连接**：连接 `/ws/v1/stream`，带指数退避重连与 `30s` `ping/pong` 保活，收到 `ob_heatmap_col` 时就地追加/更新右侧实时热力柱，避免整图重拉。
3. **`MockOrderflowProvider.ts`**：
   - 基于本地 K 线走势（接收当前可见 `Bar[]` 上下文）确定性生成逼真的多所聚合挂单墙、围绕高低点分布的清算带与穿刺扫除效果；
   - 让开源社区无需部署任何后端也能完整体验热力图渲染与交互调试。

---

### 2.3 `@tradiya/chart-engine` (`packages/chart-engine/src/`)

#### (1) 批量渲染原语增强 (`renderer/`)
热力图在视口内通常同时存在 `300 列 × 150 桶 ≈ 45,000` 个非空或半透明色块，逐个调用 `fillRect(x, y, w, h, cssColor)` 会产生严重字符串拼接与 Canvas 状态切换开销。
- 在 `IRendererBackend.ts` 新增批量矩形渲染接口（附带 256 级 RGBA 色阶 LUT，预生成 `string[]` 或 `Uint32Array`）：
  ```ts
  fillColoredRectsBatch?(
    rects: Float32Array,   // [x, y, w, h, ...]
    colorIndices: Uint8Array,
    palette: readonly string[],
    count: number,
  ): void;
  ```
- `Canvas2DBackend.ts` 按 `colorIndex` 分桶合批路径，或者直接利用离屏 `ImageData` / 按同色分组 `ctx.fill()`；
- `WebGL2Backend.ts` 使用实例化绘制（`drawArraysInstanced`）一次 Draw Call 完成整屏热力图，轻松保持 **< 2ms / 帧**。

#### (2) 新增 5 个叠加层 (`packages/chart-engine/src/overlays/`)
| 文件 | 图层位置 | 职责说明 |
| :--- | :--- | :--- |
| `OrderbookHeatmapOverlay.ts` | **底层（Underlay）** | 将 `OrderbookHeatmapMatrix` 映射至 `TimeScale × PriceScale`；支持双色模式（买盘翠绿 / 卖盘朱红）与强度对数归一化（`log1p(usd) / log1p(p95Usd)`），自动跳过低于 `minUsdThreshold` 的噪点格子 |
| `LiquidationHeatmapOverlay.ts` | **底层（Underlay）** | 复用稀疏矩阵坐标映射，采用经典 5 段冷紫→青→金黄→亮白渐变 LUT 渲染 2D 清算带 |
| `LiquidationProfileOverlay.ts` | **前景层（Overlay）** | 将 1D `LiquidationMapSnapshot` 绘制为紧贴图表右侧（或左侧）的水平堆叠柱状图（按 `5x/10x/25x/50x/100x` 分色）及累计多/空清算曲线 |
| `OrderbookWallsOverlay.ts` | **前景层（Overlay）** | 标出高持续时间的核心买/卖挂单墙水平带与 `$6.8M (Binance)` 标签，右侧边缘显示紧凑 `±1%` 买卖深度失衡条 |
| `LiquidationEventsOverlay.ts` | **前景层（Overlay）** | 将实际发生的 `LiquidationEvent` 按时间与成交价画成不同半径的爆仓气泡（多爆红 / 空爆绿） |

#### (3) `ChartEngine.ts` 精确接入点
参考现有 `packages/chart-engine/src/core/ChartEngine.ts` `renderMain()` 渲染管线顺序：
1. **底层热力图插入点**（在水印绘制后、K 线主图绘制前，即 `ChartEngine.ts` 第 1990~1992 行之间）：
   - 先绘制 `OrderbookHeatmapOverlay` / `LiquidationHeatmapOverlay`，保证 K 线实体与影线清晰压在热力图上方不被遮挡。
2. **前景订单流图层插入点**（在 `indicatorEngine.renderResults(...)` 之后、`tradingOverlay.render(...)` 之前，即第 2010~2012 行之间）：
   - 绘制 `LiquidationProfileOverlay`、`OrderbookWallsOverlay`、`LiquidationEventsOverlay`，使交易持仓线/止盈止损拖拽标签及画线工具永远位于最上层。
3. **十字光标数据透传**：
   - 扩展 `CrosshairMoveEvent` 接口增加可选 `orderflowHover?: { bidUsd?: number; askUsd?: number; longLiqUsd?: number; shortLiqUsd?: number }`，鼠标悬停热力图任意坐标时实时反查对应时间列与价格桶金额。
4. **视口联动**：
   - 利用现有的 `onVisibleRangeChange` 与 `pane.priceScale` 范围变化，向外部容器（`ChartView.tsx`）通知需拉取的新 `[from, to, priceMin, priceMax]` 视口范围。

---

### 2.4 `@tradiya/web` 与 `@tradiya/desktop` (`apps/web/src/`)

1. **`stores/workspaceStore.ts`**：
   - 管理全局 `orderflowConnection`（`mode`, `endpointUrl`, `apiKey`，通过 `@tradiya/storage` 持久化到本地）及各窗格 `orderflowOverlay` 开关状态。
2. **`layout/TopBar.tsx`**：
   - 在顶部工具栏新增 **「订单流 / 清算」** 下拉菜单，支持快捷勾选：
     - 订单簿热力图 / 清算热力图 / 清算地图 / 大额挂单墙 / 强平气泡；
     - 切换 `Perp / Spot / All`、选择全部或指定交易所、滑块调节热力透明度与金额过滤阈值。
3. **`layout/RightPanel.tsx`**：
   - 扩展右侧栏（新增 `Orderflow` Tab），集中展示：
     - `±0.5% / ±1% / ±2% / ±5%` 多所聚合买卖盘口深度对比条；
     - 各交易所深度贡献占比；
     - 实时大额挂单墙雷达（点击价格可快速定位/画水平线）；
     - 实时强平滚动流。
4. **`components/ChartSettingsModal.tsx`**：
   - 新增 **「数据服务端 (Orderflow)」** 设置页：
     - 运行模式切换：`关闭` / `本地 Mock 预览` / `连接 TradiyaBackend`；
     - 填入 `Endpoint URL` 与 `API Key`；
     - 「测试连接」按钮：请求 `/api/v1/meta/capabilities` 展示服务端状态、6 家交易所实时健康绿灯、当前账号 Tier 配额（如历史天数、RPM）。
5. **`workspace/ChartView.tsx`**：
   - 实例化并管理 `IOrderflowProvider`（`MockOrderflowProvider` 或 `TradiyaCloudOrderflowProvider`）；
   - 响应符号、周期或视口变化触发防抖拉取，并接收 WS 实时增量更新注入 `ChartEngine`；
   - 将 `CrosshairMoveEvent.orderflowHover` 同步显示到 `DataWindowPanel.tsx`。
6. **`i18n/translations.ts`**：
   - 为所有新增控件补充中英双语（`zh-CN` / `en-US`）词条。

---

## 3. 客户端分阶段落地路线

- **Phase C1（契约与 Mock 底座）**：完成 `@tradiya/shared/src/orderflow.ts` 与 `@tradiya/datafeed/src/orderflow/MockOrderflowProvider.ts`，附带单元测试验证稀疏矩阵解码与坐标映射。
- **Phase C2（ChartEngine 渲染层）**：完成 `fillColoredRectsBatch`、5 个 Overlay 类以及 `ChartEngine.ts` 管线集成；用现有的 `50,000` 根 K 线基准跑渲染帧率测试，确保开启热力图后仍维持 **60 FPS（单帧 < 16ms）**。
- **Phase C3（Web / Desktop UI 与交互）**：完成 `workspaceStore`、`TopBar`、`RightPanel`、`ChartSettingsModal`（含 Mock 与自定义服务端切换）及双语翻译。
- **Phase C4（与 `TradiyaBackend` 联调）**：实现 `TradiyaCloudOrderflowProvider.ts` 并在本地/测试网环境联调 `TradiyaBackend` 的 REST 与 WS 接口，验证 Tauri Desktop 下通过 `customFetch` 无跨域障碍加载全量历史热力图与清算地图。
