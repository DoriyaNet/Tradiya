import { create } from 'zustand';
import {
  DEFAULT_ORDERFLOW_CONNECTION,
  DEFAULT_ORDERFLOW_OVERLAY,
  resolveAnimationScale,
  resolveFontStack,
  type AlertRule,
  type AlertTriggerEvent,
  type AnimationSpeed,
  type Bar,
  type ChartAppearanceSettings,
  type ChartPaneWorkspaceState,
  type ChartStyle,
  type DataSourceKind,
  type DrawingObject,
  type DrawingType,
  type ExchangeAccountProfile,
  type ExchangeAccountSnapshot,
  type ExchangeOrder,
  type ExchangePlaceOrderRequest,
  type ExchangePosition,
  type ExchangeTestResult,
  type FontFamilyPreset,
  type IndicatorConfig,
  type Interval,
  type LayoutMode,
  type LiquidationEvent,
  type MagnetMode,
  type MarginMode,
  type OrderbookDepthSnapshot,
  type OrderflowConnectionConfig,
  type OrderflowHoverInfo,
  type OrderflowOverlaySettings,
  type OrderflowServerCapabilities,
  type PaperAccount,
  type PriceScaleMode,
  type RenderMetrics,
  type SyncOptions,
  type ThemeMode,
  type Ticker24h,
  type TradingMarketType,
  type WatchlistFolder,
  type WorkspaceSnapshot,
} from '@tradiya/shared';
import { createExchangeBroker } from '@tradiya/exchange-trading';
import { skinAudioEngine } from '../skin/SkinAudioEngine';

function applyDocumentFont(preset: FontFamilyPreset = 'system'): void {
  if (typeof document === 'undefined') return;
  const stack = resolveFontStack(preset);
  document.documentElement.style.setProperty('--tv-font-ui', stack.ui);
  document.documentElement.style.setProperty('--tv-font-mono', stack.mono);
}

function applyDocumentAnimationSpeed(speed: AnimationSpeed = 'normal'): void {
  if (typeof document === 'undefined') return;
  document.documentElement.style.setProperty(
    '--tv-anim-scale',
    String(resolveAnimationScale(speed)),
  );
  document.documentElement.dataset.animSpeed = speed;
}
import {
  HybridDatafeed,
  ReplayDatafeedProxy,
  type ReplayState,
} from '@tradiya/datafeed';
import { createStorage } from '@tradiya/storage';
import { AlertEngine } from '@tradiya/alert-engine';
import { PaperTradingEngine } from '@tradiya/paper-trading';
import { runScriptInWorker, SCRIPT_TEMPLATES } from '@tradiya/script-engine';
import type { ChartEngine } from '@tradiya/chart-engine';
import {
  createExchangeApiFetch,
  createTauriProxyFetch,
  sendDesktopOrWebNotification,
} from '../platform/bridge';
import { loadExchangeAccounts, saveExchangeAccounts } from '../services/exchangeVault';

let activeProxyFetch: typeof fetch = createTauriProxyFetch();

export function getActiveProxyFetch(): typeof fetch {
  return (input, init) => activeProxyFetch(input, init);
}

function normalizeThemeMode(mode?: string): ThemeMode {
  return mode === 'light' ? 'light' : 'pure-black';
}

export const storage = createStorage();
export const hybridDatafeed = new HybridDatafeed({
  initialSource: 'binance',
  fallbackToMock: true,
  binanceOptions: { fetchFn: (input, init) => activeProxyFetch(input, init) },
  okxOptions: { fetchFn: (input, init) => activeProxyFetch(input, init) },
  bybitOptions: { fetchFn: (input, init) => activeProxyFetch(input, init) },
  bitgetOptions: { fetchFn: (input, init) => activeProxyFetch(input, init) },
  gateOptions: { fetchFn: (input, init) => activeProxyFetch(input, init) },
});
export const replayProxy = new ReplayDatafeedProxy(hybridDatafeed);
export const alertEngine = new AlertEngine();
export const paperEngine = new PaperTradingEngine(100_000);

// Registry of live ChartEngine instances for cross-chart sync, screenshot export, and benchmarks
export const chartInstanceRegistry = new Map<string, ChartEngine>();

export type RightTab =
  | 'watchlist'
  | 'trading'
  | 'alerts'
  | 'dataWindow'
  | 'objects'
  | 'orderflow'
  | null;
export type BottomTab = 'pine' | 'trading' | null;

export interface ActiveCrosshairData {
  symbol: string;
  interval: Interval;
  time: number | null;
  bar: Bar | null;
  indicatorValues: Array<{
    id: string;
    name: string;
    values: Array<{ title: string; value: number | null; color: string }>;
  }>;
  orderflowHover?: OrderflowHoverInfo | null;
}

export interface SavedScript {
  id: string;
  name: string;
  source: string;
  updatedAt: number;
}

const DEFAULT_WATCHLIST = [
  'BINANCE:BTCUSDT',
  'BINANCE:BTCUSDT.P',
  'BINANCE:ETHUSDT',
  'BINANCE:ETHUSDT.P',
  'BINANCE:SOLUSDT',
  'OKX:BTCUSDT.P',
  'BYBIT:BTCUSDT.P',
  'BINANCE:BNBUSDT',
];

const DEFAULT_WATCHLIST_FOLDERS: WatchlistFolder[] = [
  {
    id: 'folder_crypto',
    name: 'CRYPTO',
    symbols: DEFAULT_WATCHLIST,
    collapsed: false,
  },
];

function flattenWatchlist(folders: WatchlistFolder[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const f of folders) {
    for (const sym of f.symbols) {
      if (!seen.has(sym)) {
        seen.add(sym);
        out.push(sym);
      }
    }
  }
  return out;
}

const DEFAULT_APPEARANCE: ChartAppearanceSettings = {
  locale: 'zh-CN',
  showGrid: true,
  showWatermark: true,
  showCountdown: true,
  showHighLowLabels: true,
  showIndicatorAxisLabels: true,
  priceAxisSide: 'right',
  candleColorScheme: 'international',
  rendererBackend: 'canvas2d',
  proxyUrl: '',

  // Symbol & Candles
  candleUpColor: '',
  candleDownColor: '',
  showCandleWick: true,
  wickUpColor: '',
  wickDownColor: '',
  showCandleBorder: true,
  borderUpColor: '',
  borderDownColor: '',
  showLastPriceLine: true,
  lastPriceLineStyle: 'dashed',
  timezoneOffsetHours: 8,

  // Status line
  showSymbolTitle: true,
  showOhlcValues: true,
  showBarChangeValues: true,
  showVolumeInLegend: true,
  showIndicatorTitles: true,
  showIndicatorValues: true,

  // Scales & lines
  showLastPriceLabel: true,
  showQuoteCurrencyBadge: true,
  priceScaleInverted: false,
  axisFontSize: 0,
  topMarginPct: 10,
  bottomMarginPct: 10,
  rightOffsetBars: 10,
  scaleButtonsMode: 'hover',
  noOverlappingLabels: true,
  highLowLabelMode: 'name_value',
  indicatorAxisLabelMode: 'name_value',
  showBidAskLines: false,
  showDayOfWeek: true,
  dateFormat: 'yyyy-mm-dd',

  // Canvas & Crosshair
  fontFamily: 'system',
  animationSpeed: 'normal',
  gridMode: 'both',
  gridStyle: 'solid',
  gridColor: '',
  customBgColor: '',
  crosshairVisible: true,
  crosshairStyle: 'dashed',
  crosshairWidth: 1,
  crosshairColor: '',
  watermarkOpacity: 0.08,
  showPaneScaleButtons: true,

  // Profile & Snapshot
  userName: '',
  userAvatarDataUrl: '',
  includeAvatarInSnapshot: true,

  // Trading
  showPositionsOnChart: true,
  strictPositionMatchOnChart: false,
  showOrdersOnChart: true,
  showAlertsOnChart: true,
  showQuickBuySellButtons: false,
};

function createDefaultIndicators(): IndicatorConfig[] {
  return [
    {
      id: 'ind_ma_20',
      type: 'MA',
      name: 'MA (20)',
      pane: 'main',
      visible: true,
      params: { period: 20, source: 'close' },
      colors: { ma: '#2962FF' },
    },
    {
      id: 'ind_vol',
      type: 'VOL',
      name: 'Volume',
      pane: 'sub',
      paneId: 'sub_vol',
      visible: true,
      params: { maPeriod: 5 },
    },
  ];
}

function createDefaultCharts(): ChartPaneWorkspaceState[] {
  return [
    {
      id: 'chart-1',
      symbol: 'BINANCE:BTCUSDT.P',
      interval: '15m',
      chartStyle: 'candles',
      priceScaleMode: 'normal',
      indicators: createDefaultIndicators(),
      orderflowOverlay: { ...DEFAULT_ORDERFLOW_OVERLAY },
    },
    {
      id: 'chart-2',
      symbol: 'BINANCE:ETHUSDT.P',
      interval: '15m',
      chartStyle: 'candles',
      priceScaleMode: 'normal',
      indicators: createDefaultIndicators(),
      orderflowOverlay: { ...DEFAULT_ORDERFLOW_OVERLAY },
    },
    {
      id: 'chart-3',
      symbol: 'BINANCE:SOLUSDT',
      interval: '1h',
      chartStyle: 'candles',
      priceScaleMode: 'normal',
      indicators: createDefaultIndicators(),
      orderflowOverlay: { ...DEFAULT_ORDERFLOW_OVERLAY },
    },
    {
      id: 'chart-4',
      symbol: 'OKX:BTCUSDT.P',
      interval: '4h',
      chartStyle: 'candles',
      priceScaleMode: 'normal',
      indicators: createDefaultIndicators(),
      orderflowOverlay: { ...DEFAULT_ORDERFLOW_OVERLAY },
    },
    {
      id: 'chart-5',
      symbol: 'BYBIT:BTCUSDT.P',
      interval: '1h',
      chartStyle: 'candles',
      priceScaleMode: 'normal',
      indicators: createDefaultIndicators(),
      orderflowOverlay: { ...DEFAULT_ORDERFLOW_OVERLAY },
    },
    {
      id: 'chart-6',
      symbol: 'BINANCE:BNBUSDT',
      interval: '15m',
      chartStyle: 'candles',
      priceScaleMode: 'normal',
      indicators: createDefaultIndicators(),
      orderflowOverlay: { ...DEFAULT_ORDERFLOW_OVERLAY },
    },
  ];
}

function normalizeChartOrderflow(chart: ChartPaneWorkspaceState): ChartPaneWorkspaceState {
  const prev: Partial<OrderflowOverlaySettings> = chart.orderflowOverlay ?? {};
  return {
    ...chart,
    orderflowOverlay: {
      ...DEFAULT_ORDERFLOW_OVERLAY,
      ...prev,
      orderbookRenderMode: 'heatmap',
      orderbookPalette: prev.orderbookPalette ?? 'aurora',
      orderbookHeatmapStyle: prev.orderbookHeatmapStyle ?? 'smooth',
      exchanges: Array.isArray(prev.exchanges) ? prev.exchanges : [],
    },
  };
}

function ensureSixCharts(existing?: ChartPaneWorkspaceState[]): ChartPaneWorkspaceState[] {
  const defaults = createDefaultCharts();
  if (!existing || existing.length === 0) return defaults;
  const merged = existing.slice(0, 6).map(normalizeChartOrderflow);
  for (let i = merged.length; i < 6; i++) {
    merged.push(defaults[i]);
  }
  return merged;
}

export interface ToastItem {
  id: string;
  title: string;
  body: string;
  kind: 'info' | 'alert' | 'trade';
}

export interface WorkspaceStoreState {
  hydrated: boolean;
  theme: ThemeMode;
  dataSource: DataSourceKind;
  layout: LayoutMode;
  activeChartId: string;
  charts: ChartPaneWorkspaceState[];
  sync: SyncOptions;
  appearance: ChartAppearanceSettings;
  watchlist: string[];
  watchlistFolders: WatchlistFolder[];
  tickers: Record<string, Ticker24h>;

  activeTool: DrawingType | null;
  zoomBoxMode: boolean;
  showFavoritesBar: boolean;
  leftBarExpanded: boolean;
  magnetMode: MagnetMode;
  hideAllDrawings: boolean;
  lockAllDrawings: boolean;
  favoriteTools: DrawingType[];
  drawingsBySymbol: Record<string, DrawingObject[]>;
  selectedDrawingId: string | null;
  activeCrosshairData: ActiveCrosshairData | null;

  rightTab: RightTab;
  rightWidth: number;
  bottomTab: BottomTab;
  bottomHeight: number;
  fullscreenChartId: string | null;

  symbolModalOpen: boolean;
  indicatorModalOpen: boolean;
  orderflowModalOpen: boolean;
  alertModalOpen: boolean;
  alertPrefillPrice: number | null;
  settingsModalOpen: boolean;
  settingsInitialTab: string | null;
  editingIndicator: { chartId: string; indicatorId: string } | null;

  orderflowConnection: OrderflowConnectionConfig;
  activeOrderbookDepth: OrderbookDepthSnapshot | null;
  activeLiquidationEvents: LiquidationEvent[];
  orderflowCapabilities: OrderflowServerCapabilities | null;
  orderflowStatus: 'idle' | 'loading' | 'connected' | 'error';
  orderflowError: string | null;
  editingDrawing: { chartId: string; symbol: string; drawingId: string } | null;
  renderMetrics: RenderMetrics | null;
  benchmarkNonce: number;

  replayState: ReplayState;
  alerts: AlertRule[];
  alertHistory: AlertTriggerEvent[];
  paperAccount: PaperAccount;
  lastPrices: Record<string, number>;

  exchangeAccounts: ExchangeAccountProfile[];
  activeTradingAccountId: string;
  activeTradingMarketType: TradingMarketType;
  exchangeSnapshots: Record<string, ExchangeAccountSnapshot>;
  exchangeSyncing: boolean;
  exchangeModalOpen: boolean;

  scripts: SavedScript[];
  activeScriptId: string;
  toasts: ToastItem[];

  hydrate: () => Promise<void>;
  persistSnapshot: () => Promise<void>;
  setTheme: (theme: ThemeMode) => void;
  cycleTheme: () => void;
  setDataSource: (source: DataSourceKind) => void;
  setLayout: (layout: LayoutMode) => void;
  setActiveChartId: (id: string) => void;
  updateChartState: (id: string, patch: Partial<ChartPaneWorkspaceState>) => void;
  updateAppearance: (patch: Partial<ChartAppearanceSettings>) => void;
  resetAppearance: () => void;
  setActiveSymbol: (symbol: string) => void;
  setActiveInterval: (interval: Interval) => void;
  setActiveChartStyle: (style: ChartStyle) => void;
  setActivePriceScaleMode: (mode: PriceScaleMode) => void;
  addIndicatorToActive: (config: IndicatorConfig) => void;
  removeIndicatorFromActive: (indicatorId: string) => void;
  removeIndicatorFromChart: (chartId: string, indicatorId: string) => void;
  toggleIndicatorVisibility: (indicatorId: string) => void;
  toggleIndicatorVisibilityOnChart: (chartId: string, indicatorId: string) => void;
  updateIndicatorParams: (
    indicatorId: string,
    params: Record<string, number | string | boolean>,
    newName?: string,
    chartId?: string,
  ) => void;
  updateIndicatorColors: (
    indicatorId: string,
    colors: Record<string, string>,
    chartId?: string,
  ) => void;
  recomputePineIndicator: (
    chartId: string,
    indicatorId: string,
    overrides: Record<string, number | boolean | string>,
  ) => Promise<void>;
  setSyncOption: (key: keyof SyncOptions, value: boolean) => void;

  setActiveTool: (tool: DrawingType | null) => void;
  setZoomBoxMode: (active: boolean) => void;
  setShowFavoritesBar: (show: boolean) => void;
  toggleLeftBarExpanded: () => void;
  setActiveCrosshairData: (data: ActiveCrosshairData | null) => void;
  setMagnetMode: (mode: MagnetMode) => void;
  setHideAllDrawings: (hidden: boolean) => void;
  setLockAllDrawings: (locked: boolean) => void;
  toggleFavoriteTool: (tool: DrawingType) => void;
  setDrawingsForSymbol: (symbol: string, drawings: DrawingObject[]) => void;
  setSelectedDrawingId: (id: string | null) => void;
  addWatchlistSymbol: (symbol: string, folderId?: string) => void;
  removeWatchlistSymbol: (symbol: string) => void;
  createWatchlistFolder: (name: string) => void;
  renameWatchlistFolder: (folderId: string, name: string) => void;
  deleteWatchlistFolder: (folderId: string) => void;
  toggleWatchlistFolder: (folderId: string) => void;
  addSymbolToFolder: (folderId: string, symbol: string) => void;
  removeSymbolFromFolder: (folderId: string, symbol: string) => void;
  moveSymbolToFolder: (symbol: string, fromFolderId: string, toFolderId: string) => void;
  upsertTickers: (list: Ticker24h[]) => void;
  updateLastPrice: (symbol: string, price: number) => void;

  setRightTab: (tab: RightTab) => void;
  setRightWidth: (w: number) => void;
  setBottomTab: (tab: BottomTab) => void;
  setBottomHeight: (h: number) => void;
  setFullscreenChartId: (id: string | null) => void;
  toggleFullscreenChart: (id: string) => void;

  setSymbolModalOpen: (open: boolean) => void;
  setIndicatorModalOpen: (open: boolean) => void;
  setOrderflowModalOpen: (open: boolean) => void;
  setAlertModalOpen: (open: boolean, prefillPrice?: number | null) => void;
  setSettingsModalOpen: (open: boolean) => void;
  openSettingsAtTab: (tab: string) => void;
  setOrderflowConnection: (config: Partial<OrderflowConnectionConfig>) => void;
  updateActiveOrderflowOverlay: (patch: Partial<OrderflowOverlaySettings>) => void;
  setActiveOrderbookDepth: (depth: OrderbookDepthSnapshot | null) => void;
  setActiveLiquidationEvents: (events: LiquidationEvent[]) => void;
  appendActiveLiquidationEvent: (event: LiquidationEvent) => void;
  setOrderflowCapabilities: (caps: OrderflowServerCapabilities | null) => void;
  setOrderflowStatus: (status: 'idle' | 'loading' | 'connected' | 'error', error?: string | null) => void;
  addHorizontalLineAtPrice: (symbol: string, price: number, label?: string, color?: string) => void;
  setEditingIndicator: (target: { chartId: string; indicatorId: string } | null) => void;
  setEditingDrawing: (
    target: { chartId: string; symbol: string; drawingId: string } | null,
  ) => void;
  setRenderMetrics: (metrics: RenderMetrics | null) => void;
  trigger50kBenchmark: () => void;

  setReplayState: (state: ReplayState) => void;
  addAlertRule: (rule: Omit<AlertRule, 'id' | 'triggerCount' | 'createdAt'>) => void;
  removeAlertRule: (id: string) => void;
  toggleAlertRule: (id: string) => void;
  pushAlertEvents: (events: AlertTriggerEvent[]) => void;

  syncPaperAccount: () => void;
  setExchangeModalOpen: (open: boolean) => void;
  setActiveTradingAccountId: (accountId: string) => void;
  setActiveTradingMarketType: (marketType: TradingMarketType) => void;
  addExchangeAccount: (profile: ExchangeAccountProfile) => Promise<void>;
  updateExchangeAccount: (
    id: string,
    patch: Partial<ExchangeAccountProfile>,
  ) => Promise<void>;
  removeExchangeAccount: (id: string) => Promise<void>;
  testExchangeAccount: (profile: ExchangeAccountProfile) => Promise<ExchangeTestResult>;
  refreshActiveExchangeSnapshot: (accountId?: string) => Promise<void>;
  refreshAllExchangeSnapshots: (force?: boolean) => Promise<void>;
  placeExchangeOrder: (req: ExchangePlaceOrderRequest) => Promise<ExchangeOrder>;
  cancelExchangeOrder: (params: {
    symbol: string;
    orderId: string;
    marketType: TradingMarketType;
    accountId?: string;
  }) => Promise<void>;
  cancelAllExchangeOrders: (params: {
    symbol?: string;
    marketType: TradingMarketType;
    accountId?: string;
  }) => Promise<void>;
  closeExchangePosition: (
    position: ExchangePosition,
    opts?: {
      quantity?: number;
      price?: number;
      type?: 'market' | 'limit';
      accountId?: string;
    },
  ) => Promise<ExchangeOrder>;
  closeAllExchangePositions: (accountId?: string) => Promise<void>;
  reverseExchangePosition: (
    position: ExchangePosition,
    accountId?: string,
  ) => Promise<ExchangeOrder>;
  setExchangePositionTpSl: (
    position: ExchangePosition,
    params: { takeProfit?: number; stopLoss?: number; accountId?: string },
  ) => Promise<void>;
  setExchangeLeverage: (params: {
    symbol: string;
    leverage: number;
    marginMode?: MarginMode;
  }) => Promise<void>;
  setActiveScriptId: (id: string) => void;
  updateScriptSource: (id: string, source: string) => void;
  createNewScript: (name?: string) => void;

  pushToast: (title: string, body: string, kind?: ToastItem['kind']) => void;
  dismissToast: (id: string) => void;
  exportSnapshotJson: () => string;
  importSnapshotJson: (json: string) => Promise<boolean>;
}

const DEFAULT_SCRIPTS: SavedScript[] = SCRIPT_TEMPLATES.map((tpl) => ({
  id: tpl.id,
  name: tpl.name,
  source: tpl.source,
  updatedAt: Date.now(),
}));

export const useWorkspaceStore = create<WorkspaceStoreState>((set, get) => ({
  hydrated: false,
  theme: 'pure-black',
  dataSource: 'binance',
  layout: '1',
  activeChartId: 'chart-1',
  charts: createDefaultCharts(),
  sync: {
    crosshair: true,
    symbol: false,
    interval: false,
    timeRange: false,
  },
  appearance: DEFAULT_APPEARANCE,
  watchlist: DEFAULT_WATCHLIST,
  watchlistFolders: DEFAULT_WATCHLIST_FOLDERS,
  tickers: {},

  activeTool: null,
  zoomBoxMode: false,
  showFavoritesBar: true,
  leftBarExpanded: false,
  magnetMode: 'off',
  hideAllDrawings: false,
  lockAllDrawings: false,
  favoriteTools: ['trendline', 'hline', 'fib_retracement', 'rect'],
  drawingsBySymbol: {},
  selectedDrawingId: null,
  activeCrosshairData: null,

  rightTab: 'watchlist',
  rightWidth: 344,
  bottomTab: null,
  bottomHeight: 280,
  fullscreenChartId: null,

  symbolModalOpen: false,
  indicatorModalOpen: false,
  orderflowModalOpen: false,
  alertModalOpen: false,
  alertPrefillPrice: null,
  settingsModalOpen: false,
  settingsInitialTab: null,
  editingIndicator: null,

  orderflowConnection: { ...DEFAULT_ORDERFLOW_CONNECTION },
  activeOrderbookDepth: null,
  activeLiquidationEvents: [],
  orderflowCapabilities: null,
  orderflowStatus: 'idle',
  orderflowError: null,
  editingDrawing: null,
  renderMetrics: null,
  benchmarkNonce: 0,

  replayState: replayProxy.getState(),
  alerts: [],
  alertHistory: [],
  paperAccount: paperEngine.getAccount(),
  lastPrices: {},

  exchangeAccounts: [],
  activeTradingAccountId: 'paper',
  activeTradingMarketType: 'futures',
  exchangeSnapshots: {},
  exchangeSyncing: false,
  exchangeModalOpen: false,

  scripts: DEFAULT_SCRIPTS,
  activeScriptId: DEFAULT_SCRIPTS[0].id,
  toasts: [],

  hydrate: async () => {
    if (get().hydrated) return;
    try {
      const saved = await storage.get<WorkspaceSnapshot>('workspaces', 'default');
      const savedAlerts = await storage.get<AlertRule[]>('alerts', 'rules');
      const savedPaper = await storage.get<PaperAccount>('paper_account', 'account');
      const savedScripts = await storage.get<SavedScript[]>('scripts', 'user_scripts');
      const savedExchangeAccounts = await loadExchangeAccounts();

      if (savedAlerts) {
        alertEngine.setRules(savedAlerts);
      }
      if (savedPaper) {
        paperEngine.loadAccount(savedPaper);
      }

      const initialAccountId =
        savedExchangeAccounts.length > 0 ? savedExchangeAccounts[0].id : 'paper';
      const initialMarketType =
        savedExchangeAccounts.length > 0
          ? savedExchangeAccounts[0].marketType
          : 'futures';

      if (saved) {
        const mergedAppearance: ChartAppearanceSettings = {
          ...DEFAULT_APPEARANCE,
          ...(saved.appearance ?? {}),
        };
        if (mergedAppearance.proxyUrl) {
          activeProxyFetch = createTauriProxyFetch(mergedAppearance.proxyUrl);
        }
        const nextTheme = normalizeThemeMode(saved.theme);
        const nextSource = saved.dataSource ?? 'binance';
        hybridDatafeed.setSource(nextSource);
        document.documentElement.setAttribute('data-theme', nextTheme);
        applyDocumentFont(mergedAppearance.fontFamily);
        applyDocumentAnimationSpeed(mergedAppearance.animationSpeed);
        const loadedFolders: WatchlistFolder[] =
          saved.watchlistFolders && saved.watchlistFolders.length > 0
            ? saved.watchlistFolders.map((f) => ({
                ...f,
                symbols: Array.isArray(f.symbols) ? f.symbols : [],
              }))
            : saved.watchlist?.length
              ? [
                  {
                    id: 'folder_crypto',
                    name: 'CRYPTO',
                    symbols: saved.watchlist,
                    collapsed: false,
                  },
                ]
              : DEFAULT_WATCHLIST_FOLDERS;
        set({
          hydrated: true,
          theme: nextTheme,
          dataSource: nextSource,
          layout: saved.layout ?? '1',
          activeChartId: saved.activeChartId ?? 'chart-1',
          charts: ensureSixCharts(saved.charts),
          sync: saved.sync ?? get().sync,
          appearance: mergedAppearance,
          favoriteTools: saved.favoriteTools ?? get().favoriteTools,
          orderflowConnection: {
            ...DEFAULT_ORDERFLOW_CONNECTION,
            ...(saved.orderflowConnection ?? {}),
          },
          watchlistFolders: loadedFolders,
          watchlist: flattenWatchlist(loadedFolders),
          drawingsBySymbol: saved.drawingsBySymbol ?? {},
          alerts: alertEngine.getRules(),
          paperAccount: paperEngine.getAccount(),
          exchangeAccounts: savedExchangeAccounts,
          activeTradingAccountId: initialAccountId,
          activeTradingMarketType: initialMarketType,
          scripts: savedScripts?.length ? savedScripts : DEFAULT_SCRIPTS,
        });
      } else {
        document.documentElement.setAttribute('data-theme', 'pure-black');
        applyDocumentFont(DEFAULT_APPEARANCE.fontFamily);
        applyDocumentAnimationSpeed(DEFAULT_APPEARANCE.animationSpeed);
        set({
          hydrated: true,
          alerts: alertEngine.getRules(),
          paperAccount: paperEngine.getAccount(),
          exchangeAccounts: savedExchangeAccounts,
          activeTradingAccountId: initialAccountId,
          activeTradingMarketType: initialMarketType,
          scripts: savedScripts?.length ? savedScripts : DEFAULT_SCRIPTS,
        });
      }

      if (savedExchangeAccounts.length > 0) {
        void get().refreshAllExchangeSnapshots(false);
      }
    } catch {
      document.documentElement.setAttribute('data-theme', 'pure-black');
      applyDocumentFont(DEFAULT_APPEARANCE.fontFamily);
      applyDocumentAnimationSpeed(DEFAULT_APPEARANCE.animationSpeed);
      set({ hydrated: true });
    }
  },

  persistSnapshot: async () => {
    const s = get();
    const snap: WorkspaceSnapshot = {
      version: 2,
      layout: s.layout,
      activeChartId: s.activeChartId,
      theme: s.theme,
      dataSource: s.dataSource,
      sync: s.sync,
      watchlist: s.watchlist,
      watchlistFolders: s.watchlistFolders,
      charts: s.charts,
      drawingsBySymbol: s.drawingsBySymbol,
      appearance: s.appearance,
      favoriteTools: s.favoriteTools,
      orderflowConnection: s.orderflowConnection,
      savedAt: Date.now(),
    };
    await storage.set('workspaces', 'default', snap);
  },

  setTheme: (theme) => {
    const normalized = normalizeThemeMode(theme);
    document.documentElement.setAttribute('data-theme', normalized);
    set({ theme: normalized });
    void get().persistSnapshot();
  },

  cycleTheme: () => {
    const curr = normalizeThemeMode(get().theme);
    get().setTheme(curr === 'pure-black' ? 'light' : 'pure-black');
  },

  setDataSource: (dataSource) => {
    hybridDatafeed.setSource(dataSource);
    set({ dataSource });
    void get().persistSnapshot();
  },

  setLayout: (layout) => {
    set({ layout });
    void get().persistSnapshot();
  },

  setActiveChartId: (activeChartId) => set({ activeChartId }),

  updateChartState: (id, patch) => {
    set((s) => ({
      charts: s.charts.map((c) => (c.id === id ? { ...c, ...patch } : c)),
    }));
    void get().persistSnapshot();
  },

  updateAppearance: (patch) => {
    const next = { ...get().appearance, ...patch };
    if (patch.proxyUrl !== undefined) {
      activeProxyFetch = createTauriProxyFetch(patch.proxyUrl);
      hybridDatafeed.setCustomFetch((input, init) => activeProxyFetch(input, init));
    }
    if (patch.fontFamily !== undefined) {
      applyDocumentFont(next.fontFamily);
    }
    if (patch.animationSpeed !== undefined) {
      applyDocumentAnimationSpeed(next.animationSpeed);
    }
    set({ appearance: next });
    void get().persistSnapshot();
  },

  resetAppearance: () => {
    const prev = get().appearance;
    const next = {
      ...DEFAULT_APPEARANCE,
      locale: prev.locale,
      proxyUrl: prev.proxyUrl,
      userName: prev.userName ?? '',
      userAvatarDataUrl: prev.userAvatarDataUrl ?? '',
      includeAvatarInSnapshot: prev.includeAvatarInSnapshot ?? true,
    };
    applyDocumentFont(next.fontFamily);
    applyDocumentAnimationSpeed(next.animationSpeed);
    set({ appearance: next });
    void get().persistSnapshot();
  },

  setActiveSymbol: (symbol) => {
    const s = get();
    const nextCharts = s.charts.map((c) => {
      if (s.sync.symbol || c.id === s.activeChartId) {
        return { ...c, symbol };
      }
      return c;
    });
    set({ charts: nextCharts });
    void get().persistSnapshot();
  },

  setActiveInterval: (interval) => {
    const s = get();
    const nextCharts = s.charts.map((c) => {
      if (s.sync.interval || c.id === s.activeChartId) {
        return { ...c, interval };
      }
      return c;
    });
    set({ charts: nextCharts });
    void get().persistSnapshot();
  },

  setActiveChartStyle: (chartStyle) => {
    const s = get();
    get().updateChartState(s.activeChartId, { chartStyle });
  },

  setActivePriceScaleMode: (priceScaleMode) => {
    const s = get();
    get().updateChartState(s.activeChartId, { priceScaleMode });
  },

  addIndicatorToActive: (config) => {
    const s = get();
    const active = s.charts.find((c) => c.id === s.activeChartId);
    if (!active) return;
    get().updateChartState(active.id, {
      indicators: [...active.indicators, config],
    });
  },

  removeIndicatorFromActive: (indicatorId) => {
    get().removeIndicatorFromChart(get().activeChartId, indicatorId);
  },

  removeIndicatorFromChart: (chartId, indicatorId) => {
    const s = get();
    const chart = s.charts.find((c) => c.id === chartId);
    if (!chart) return;
    get().updateChartState(chart.id, {
      indicators: chart.indicators.filter((i) => i.id !== indicatorId),
    });
  },

  toggleIndicatorVisibility: (indicatorId) => {
    get().toggleIndicatorVisibilityOnChart(get().activeChartId, indicatorId);
  },

  toggleIndicatorVisibilityOnChart: (chartId, indicatorId) => {
    const s = get();
    const chart = s.charts.find((c) => c.id === chartId);
    if (!chart) return;
    get().updateChartState(chart.id, {
      indicators: chart.indicators.map((i) =>
        i.id === indicatorId ? { ...i, visible: !i.visible } : i,
      ),
    });
  },

  updateIndicatorParams: (indicatorId, params, newName, chartId) => {
    const s = get();
    const targetId = chartId ?? s.activeChartId;
    const chart = s.charts.find((c) => c.id === targetId);
    if (!chart) return;
    get().updateChartState(chart.id, {
      indicators: chart.indicators.map((i) =>
        i.id === indicatorId
          ? {
              ...i,
              name: newName ?? i.name,
              params: { ...i.params, ...params },
            }
          : i,
      ),
    });
  },

  updateIndicatorColors: (indicatorId, colors, chartId) => {
    const s = get();
    const targetId = chartId ?? s.activeChartId;
    const chart = s.charts.find((c) => c.id === targetId);
    if (!chart) return;
    get().updateChartState(chart.id, {
      indicators: chart.indicators.map((i) =>
        i.id === indicatorId
          ? { ...i, colors: { ...(i.colors ?? {}), ...colors } }
          : i,
      ),
    });
  },

  recomputePineIndicator: async (chartId, indicatorId, overrides) => {
    const s = get();
    const chart = s.charts.find((c) => c.id === chartId);
    const ind = chart?.indicators.find((i) => i.id === indicatorId);
    const engine = chartInstanceRegistry.get(chartId);
    if (!chart || !ind || !ind.scriptSource || !engine) return;
    const bars = engine.store.getAllBars();
    if (bars.length === 0) return;

    const res = await runScriptInWorker(ind.scriptSource, bars, overrides);
    if (!res.ok) return;
    get().updateChartState(chartId, {
      indicators: chart.indicators.map((i) =>
        i.id === indicatorId
          ? {
              ...i,
              params: { ...i.params, ...overrides },
              scriptResult: res,
            }
          : i,
      ),
    });
  },

  setSyncOption: (key, value) => {
    set((s) => ({ sync: { ...s.sync, [key]: value } }));
    void get().persistSnapshot();
  },

  setActiveTool: (activeTool) => set({ activeTool, zoomBoxMode: false }),
  setZoomBoxMode: (zoomBoxMode) =>
    set((s) => ({
      zoomBoxMode,
      activeTool: zoomBoxMode ? null : s.activeTool,
    })),
  setShowFavoritesBar: (showFavoritesBar) => set({ showFavoritesBar }),
  toggleLeftBarExpanded: () => set((s) => ({ leftBarExpanded: !s.leftBarExpanded })),
  setActiveCrosshairData: (activeCrosshairData) => set({ activeCrosshairData }),
  setMagnetMode: (magnetMode) => set({ magnetMode }),
  setHideAllDrawings: (hideAllDrawings) => set({ hideAllDrawings }),
  setLockAllDrawings: (lockAllDrawings) => set({ lockAllDrawings }),

  toggleFavoriteTool: (tool) => {
    set((s) => {
      const exists = s.favoriteTools.includes(tool);
      const next = exists
        ? s.favoriteTools.filter((t) => t !== tool)
        : [...s.favoriteTools, tool];
      return { favoriteTools: next };
    });
    void get().persistSnapshot();
  },

  setDrawingsForSymbol: (symbol, drawings) => {
    set((s) => ({
      drawingsBySymbol: {
        ...s.drawingsBySymbol,
        [symbol]: drawings,
      },
    }));
    void get().persistSnapshot();
  },

  setSelectedDrawingId: (selectedDrawingId) => set({ selectedDrawingId }),

  addWatchlistSymbol: (symbol, folderId) => {
    const sym = symbol.toUpperCase().trim();
    if (!sym) return;
    set((s) => {
      const targetId = folderId ?? s.watchlistFolders[0]?.id;
      const nextFolders =
        s.watchlistFolders.length > 0
          ? s.watchlistFolders.map((f) =>
              f.id === targetId && !f.symbols.includes(sym)
                ? { ...f, symbols: [...f.symbols, sym] }
                : f,
            )
          : [{ id: 'folder_crypto', name: 'CRYPTO', symbols: [sym], collapsed: false }];
      return {
        watchlistFolders: nextFolders,
        watchlist: flattenWatchlist(nextFolders),
      };
    });
    void get().persistSnapshot();
  },

  removeWatchlistSymbol: (symbol) => {
    set((s) => {
      const nextFolders = s.watchlistFolders.map((f) => ({
        ...f,
        symbols: f.symbols.filter((w) => w !== symbol),
      }));
      return {
        watchlistFolders: nextFolders,
        watchlist: flattenWatchlist(nextFolders),
      };
    });
    void get().persistSnapshot();
  },

  createWatchlistFolder: (name) => {
    const trimmed = name.trim();
    if (!trimmed) return;
    const id = `folder_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 5)}`;
    set((s) => {
      const nextFolders: WatchlistFolder[] = [
        ...s.watchlistFolders,
        { id, name: trimmed, symbols: [], collapsed: false },
      ];
      return { watchlistFolders: nextFolders };
    });
    void get().persistSnapshot();
  },

  renameWatchlistFolder: (folderId, name) => {
    const trimmed = name.trim();
    if (!trimmed) return;
    set((s) => ({
      watchlistFolders: s.watchlistFolders.map((f) =>
        f.id === folderId ? { ...f, name: trimmed } : f,
      ),
    }));
    void get().persistSnapshot();
  },

  deleteWatchlistFolder: (folderId) => {
    set((s) => {
      if (s.watchlistFolders.length <= 1) return s;
      const nextFolders = s.watchlistFolders.filter((f) => f.id !== folderId);
      return {
        watchlistFolders: nextFolders,
        watchlist: flattenWatchlist(nextFolders),
      };
    });
    void get().persistSnapshot();
  },

  toggleWatchlistFolder: (folderId) => {
    set((s) => ({
      watchlistFolders: s.watchlistFolders.map((f) =>
        f.id === folderId ? { ...f, collapsed: !f.collapsed } : f,
      ),
    }));
    void get().persistSnapshot();
  },

  addSymbolToFolder: (folderId, symbol) => {
    get().addWatchlistSymbol(symbol, folderId);
  },

  removeSymbolFromFolder: (folderId, symbol) => {
    set((s) => {
      const nextFolders = s.watchlistFolders.map((f) =>
        f.id === folderId
          ? { ...f, symbols: f.symbols.filter((w) => w !== symbol) }
          : f,
      );
      return {
        watchlistFolders: nextFolders,
        watchlist: flattenWatchlist(nextFolders),
      };
    });
    void get().persistSnapshot();
  },

  moveSymbolToFolder: (symbol, fromFolderId, toFolderId) => {
    if (fromFolderId === toFolderId) return;
    set((s) => {
      const nextFolders = s.watchlistFolders.map((f) => {
        if (f.id === fromFolderId) {
          return { ...f, symbols: f.symbols.filter((w) => w !== symbol) };
        }
        if (f.id === toFolderId) {
          return {
            ...f,
            collapsed: false,
            symbols: f.symbols.includes(symbol) ? f.symbols : [...f.symbols, symbol],
          };
        }
        return f;
      });
      return {
        watchlistFolders: nextFolders,
        watchlist: flattenWatchlist(nextFolders),
      };
    });
    void get().persistSnapshot();
  },

  upsertTickers: (list) => {
    set((s) => {
      const next = { ...s.tickers };
      const prices = { ...s.lastPrices };
      for (const t of list) {
        next[t.symbol] = t;
        prices[t.symbol] = t.lastPrice;
      }
      return { tickers: next, lastPrices: prices };
    });
  },

  updateLastPrice: (symbol, price) => {
    set((s) => ({
      lastPrices: { ...s.lastPrices, [symbol]: price },
    }));
  },

  setRightTab: (tab) =>
    set((s) => ({ rightTab: s.rightTab === tab ? null : tab })),
  setRightWidth: (rightWidth) =>
    set({ rightWidth: Math.max(280, Math.min(540, rightWidth)) }),
  setBottomTab: (tab) =>
    set((s) => ({ bottomTab: s.bottomTab === tab ? null : tab })),
  setBottomHeight: (bottomHeight) =>
    set({ bottomHeight: Math.max(180, Math.min(540, bottomHeight)) }),
  setFullscreenChartId: (fullscreenChartId) => set({ fullscreenChartId }),
  toggleFullscreenChart: (id) =>
    set((s) => ({ fullscreenChartId: s.fullscreenChartId === id ? null : id })),

  setSymbolModalOpen: (symbolModalOpen) => set({ symbolModalOpen }),
  setIndicatorModalOpen: (indicatorModalOpen) => set({ indicatorModalOpen }),
  setOrderflowModalOpen: (orderflowModalOpen) => set({ orderflowModalOpen }),
  setAlertModalOpen: (alertModalOpen, prefillPrice = null) =>
    set({ alertModalOpen, alertPrefillPrice: prefillPrice }),
  setSettingsModalOpen: (settingsModalOpen) =>
    set({ settingsModalOpen, settingsInitialTab: settingsModalOpen ? get().settingsInitialTab : null }),
  openSettingsAtTab: (tab) =>
    set({ settingsModalOpen: true, settingsInitialTab: tab }),
  setOrderflowConnection: (patch) => {
    const next: OrderflowConnectionConfig = {
      ...get().orderflowConnection,
      ...patch,
    };
    set({
      orderflowConnection: next,
      orderflowError: null,
      orderflowStatus: next.mode === 'off' ? 'idle' : get().orderflowStatus,
    });
    void get().persistSnapshot();
  },
  updateActiveOrderflowOverlay: (patch) => {
    const s = get();
    const active = s.charts.find((c) => c.id === s.activeChartId) ?? s.charts[0];
    if (!active) return;
    const current = {
      ...DEFAULT_ORDERFLOW_OVERLAY,
      ...(active.orderflowOverlay ?? {}),
    };
    const nextOverlay: OrderflowOverlaySettings = {
      ...current,
      ...patch,
    };
    s.updateChartState(active.id, { orderflowOverlay: nextOverlay });
  },
  setActiveOrderbookDepth: (activeOrderbookDepth) => set({ activeOrderbookDepth }),
  setActiveLiquidationEvents: (activeLiquidationEvents) => set({ activeLiquidationEvents }),
  appendActiveLiquidationEvent: (event) =>
    set((s) => {
      if (s.activeLiquidationEvents.some((item) => item.id === event.id)) {
        return {};
      }
      return {
        activeLiquidationEvents: [event, ...s.activeLiquidationEvents].slice(0, 80),
      };
    }),
  setOrderflowCapabilities: (orderflowCapabilities) => set({ orderflowCapabilities }),
  setOrderflowStatus: (orderflowStatus, error = null) =>
    set({ orderflowStatus, orderflowError: error }),
  addHorizontalLineAtPrice: (symbol, price, label, color = '#2962FF') => {
    if (!Number.isFinite(price) || price <= 0) return;
    const s = get();
    const existing = s.drawingsBySymbol[symbol] ?? [];
    const activeChart = s.charts.find((c) => c.id === s.activeChartId) ?? s.charts[0];
    const engine = activeChart ? chartInstanceRegistry.get(activeChart.id) : undefined;
    const lastBar = engine && engine.store.length > 0 ? engine.store.getBar(engine.store.length - 1) : null;
    const anchorTime = lastBar ? lastBar.time : Math.floor(Date.now() / 1000);
    const id = `hline_wall_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    const newDrawing: DrawingObject = {
      id,
      type: 'hline',
      paneId: 'main',
      points: [{ time: anchorTime, price }],
      style: {
        color,
        lineWidth: 1,
        lineStyle: 'dashed',
        showLabels: true,
      },
      text: label,
      visible: true,
      locked: false,
      zIndex: existing.length + 1,
      createdAt: Date.now(),
    };
    s.setDrawingsForSymbol(symbol, [...existing, newDrawing]);
    engine?.selectDrawing(id);
    s.pushToast(
      label ? `${symbol} · ${label}` : symbol,
      `@ ${price.toLocaleString(undefined, { maximumFractionDigits: 4 })}`,
      'info',
    );
  },
  setEditingIndicator: (editingIndicator) => set({ editingIndicator }),
  setEditingDrawing: (editingDrawing) => set({ editingDrawing }),
  setRenderMetrics: (renderMetrics) => set({ renderMetrics }),
  trigger50kBenchmark: () =>
    set((s) => ({ benchmarkNonce: s.benchmarkNonce + 1 })),

  setReplayState: (replayState) => set({ replayState }),

  addAlertRule: (rule) => {
    alertEngine.addRule(rule);
    const rules = alertEngine.getRules();
    set({ alerts: rules });
    void storage.set('alerts', 'rules', rules);
  },

  removeAlertRule: (id) => {
    alertEngine.removeRule(id);
    const rules = alertEngine.getRules();
    set({ alerts: rules });
    void storage.set('alerts', 'rules', rules);
  },

  toggleAlertRule: (id) => {
    alertEngine.toggleRule(id);
    const rules = alertEngine.getRules();
    set({ alerts: rules });
    void storage.set('alerts', 'rules', rules);
  },

  pushAlertEvents: (events) => {
    if (events.length === 0) return;
    const rules = alertEngine.getRules();
    set({
      alerts: rules,
      alertHistory: alertEngine.getTriggerHistory(),
    });
    void storage.set('alerts', 'rules', rules);
    for (const ev of events) {
      const msg = `${ev.symbol} (${ev.condition}) @ ${ev.actualPrice.toFixed(2)}`;
      skinAudioEngine.play('alert-trigger');
      get().pushToast('Price Alert Triggered', msg, 'alert');
      void sendDesktopOrWebNotification(`Tradiya Alert: ${ev.symbol}`, msg);
    }
  },

  syncPaperAccount: () => {
    const account = paperEngine.getAccount();
    set({ paperAccount: account });
    void storage.set('paper_account', 'account', account);
  },

  setExchangeModalOpen: (exchangeModalOpen) => set({ exchangeModalOpen }),

  setActiveTradingAccountId: (activeTradingAccountId) => {
    if (activeTradingAccountId === 'paper') {
      set({ activeTradingAccountId: 'paper' });
      return;
    }
    const profile = get().exchangeAccounts.find((a) => a.id === activeTradingAccountId);
    if (!profile) {
      set({ activeTradingAccountId: 'paper' });
      return;
    }
    set({
      activeTradingAccountId,
      activeTradingMarketType: profile.marketType,
    });
    void get().refreshActiveExchangeSnapshot(activeTradingAccountId);
  },

  setActiveTradingMarketType: (activeTradingMarketType) => {
    set({ activeTradingMarketType });
    if (get().activeTradingAccountId !== 'paper') {
      void get().refreshActiveExchangeSnapshot();
    }
  },

  addExchangeAccount: async (profile) => {
    const next = [...get().exchangeAccounts, profile];
    set({
      exchangeAccounts: next,
      activeTradingAccountId: profile.id,
      activeTradingMarketType: profile.marketType,
    });
    await saveExchangeAccounts(next);
    void get().refreshActiveExchangeSnapshot(profile.id);
  },

  updateExchangeAccount: async (id, patch) => {
    const next = get().exchangeAccounts.map((a) =>
      a.id === id ? { ...a, ...patch } : a,
    );
    set({ exchangeAccounts: next });
    if (patch.marketType && get().activeTradingAccountId === id) {
      set({ activeTradingMarketType: patch.marketType });
    }
    await saveExchangeAccounts(next);
    if (get().activeTradingAccountId === id) {
      void get().refreshActiveExchangeSnapshot(id);
    }
  },

  removeExchangeAccount: async (id) => {
    const next = get().exchangeAccounts.filter((a) => a.id !== id);
    const nextSnapshots = { ...get().exchangeSnapshots };
    delete nextSnapshots[id];
    set({
      exchangeAccounts: next,
      exchangeSnapshots: nextSnapshots,
      activeTradingAccountId:
        get().activeTradingAccountId === id ? 'paper' : get().activeTradingAccountId,
    });
    await saveExchangeAccounts(next);
  },

  testExchangeAccount: async (profile) => {
    const fetchFn = createExchangeApiFetch(get().appearance.proxyUrl);
    const broker = createExchangeBroker(profile, { fetchFn });
    return broker.testConnection();
  },

  refreshActiveExchangeSnapshot: async (targetAccountId) => {
    const s = get();
    const accountId = targetAccountId ?? s.activeTradingAccountId;
    if (!accountId || accountId === 'paper') return;
    const profile = s.exchangeAccounts.find((a) => a.id === accountId);
    if (!profile) return;

    const marketType = s.activeTradingMarketType ?? profile.marketType;
    set({ exchangeSyncing: true });
    try {
      const fetchFn = createExchangeApiFetch(get().appearance.proxyUrl);
      const broker = createExchangeBroker(profile, { fetchFn });
      const snapshot = await broker.fetchSnapshot(marketType);
      set((prev) => ({
        exchangeSnapshots: {
          ...prev.exchangeSnapshots,
          [accountId]: snapshot,
        },
        exchangeAccounts: prev.exchangeAccounts.map((a) =>
          a.id === accountId ? { ...a, lastConnectedAt: snapshot.fetchedAt } : a,
        ),
        exchangeSyncing: false,
      }));
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      set((prev) => ({
        exchangeSyncing: false,
        exchangeSnapshots: {
          ...prev.exchangeSnapshots,
          [accountId]: {
            ...(prev.exchangeSnapshots[accountId] ?? {
              accountId,
              exchange: profile.exchange,
              marketType,
              testnet: profile.testnet,
              quoteAsset: 'USDT',
              totalEquity: 0,
              availableBalance: 0,
              unrealizedPnl: 0,
              balances: [],
              positions: [],
              openOrders: [],
              recentTrades: [],
              fetchedAt: Date.now(),
            }),
            error: msg,
          },
        },
      }));
    }
  },

  refreshAllExchangeSnapshots: async (force = false) => {
    const s = get();
    const accounts = s.exchangeAccounts;
    if (accounts.length === 0) return;
    const now = Date.now();
    const targets = force
      ? accounts
      : accounts.filter((a) => {
          const snap = s.exchangeSnapshots[a.id];
          return !snap || now - snap.fetchedAt > 4000;
        });
    if (targets.length === 0) return;
    set({ exchangeSyncing: true });
    const fetchFn = createExchangeApiFetch(s.appearance.proxyUrl);
    await Promise.all(
      targets.map(async (profile) => {
        const marketType = get().activeTradingMarketType ?? profile.marketType;
        try {
          const broker = createExchangeBroker(profile, { fetchFn });
          const snapshot = await broker.fetchSnapshot(marketType);
          set((prev) => ({
            exchangeSnapshots: {
              ...prev.exchangeSnapshots,
              [profile.id]: snapshot,
            },
            exchangeAccounts: prev.exchangeAccounts.map((a) =>
              a.id === profile.id ? { ...a, lastConnectedAt: snapshot.fetchedAt } : a,
            ),
          }));
        } catch (err) {
          const msg = err instanceof Error ? err.message : String(err);
          set((prev) => ({
            exchangeSnapshots: {
              ...prev.exchangeSnapshots,
              [profile.id]: {
                ...(prev.exchangeSnapshots[profile.id] ?? {
                  accountId: profile.id,
                  exchange: profile.exchange,
                  marketType,
                  testnet: profile.testnet,
                  quoteAsset: 'USDT',
                  totalEquity: 0,
                  availableBalance: 0,
                  unrealizedPnl: 0,
                  balances: [],
                  positions: [],
                  openOrders: [],
                  recentTrades: [],
                  fetchedAt: Date.now(),
                }),
                error: msg,
              },
            },
          }));
        }
      }),
    );
    set({ exchangeSyncing: false });
  },

  placeExchangeOrder: async (req) => {
    const s = get();
    const profile = s.exchangeAccounts.find((a) => a.id === s.activeTradingAccountId);
    if (!profile) throw new Error('No active exchange account selected.');
    const fetchFn = createExchangeApiFetch(s.appearance.proxyUrl);
    const broker = createExchangeBroker(profile, { fetchFn });
    const order = await broker.placeOrder(req);
    void get().refreshActiveExchangeSnapshot(profile.id);
    return order;
  },

  cancelExchangeOrder: async (params) => {
    const s = get();
    const targetId = params.accountId ?? s.activeTradingAccountId;
    const profile = s.exchangeAccounts.find((a) => a.id === targetId);
    if (!profile) throw new Error('No active exchange account selected.');
    const fetchFn = createExchangeApiFetch(s.appearance.proxyUrl);
    const broker = createExchangeBroker(profile, { fetchFn });
    await broker.cancelOrder(params);
    void get().refreshActiveExchangeSnapshot(profile.id);
  },

  cancelAllExchangeOrders: async (params) => {
    const s = get();
    const targetId = params.accountId ?? s.activeTradingAccountId;
    const profile = s.exchangeAccounts.find((a) => a.id === targetId);
    if (!profile) throw new Error('No active exchange account selected.');
    const fetchFn = createExchangeApiFetch(s.appearance.proxyUrl);
    const broker = createExchangeBroker(profile, { fetchFn });
    await broker.cancelAllOrders(params);
    void get().refreshActiveExchangeSnapshot(profile.id);
  },

  closeExchangePosition: async (position, opts) => {
    const s = get();
    const targetId = opts?.accountId ?? s.activeTradingAccountId;
    const profile = s.exchangeAccounts.find((a) => a.id === targetId);
    if (!profile) throw new Error('No active exchange account selected.');
    const fetchFn = createExchangeApiFetch(s.appearance.proxyUrl);
    const broker = createExchangeBroker(profile, { fetchFn });
    const order = await broker.closePosition({
      position,
      quantity: opts?.quantity,
      price: opts?.price,
      type: opts?.type,
    });
    void get().refreshActiveExchangeSnapshot(profile.id);
    return order;
  },

  closeAllExchangePositions: async (accountId) => {
    const s = get();
    const fetchFn = createExchangeApiFetch(s.appearance.proxyUrl);
    if (accountId === 'all') {
      await Promise.all(
        s.exchangeAccounts.map(async (profile) => {
          const positions = s.exchangeSnapshots[profile.id]?.positions ?? [];
          if (positions.length === 0) return;
          const broker = createExchangeBroker(profile, { fetchFn });
          await Promise.all(
            positions.map((pos) => broker.closePosition({ position: pos, type: 'market' })),
          );
        }),
      );
      void get().refreshAllExchangeSnapshots(true);
      return;
    }
    const targetId = accountId ?? s.activeTradingAccountId;
    const profile = s.exchangeAccounts.find((a) => a.id === targetId);
    if (!profile) throw new Error('No active exchange account selected.');
    const positions = s.exchangeSnapshots[profile.id]?.positions ?? [];
    if (positions.length === 0) return;
    const broker = createExchangeBroker(profile, { fetchFn });
    await Promise.all(
      positions.map((pos) => broker.closePosition({ position: pos, type: 'market' })),
    );
    void get().refreshActiveExchangeSnapshot(profile.id);
  },

  reverseExchangePosition: async (position, accountId) => {
    const s = get();
    const targetId = accountId ?? s.activeTradingAccountId;
    const profile = s.exchangeAccounts.find((a) => a.id === targetId);
    if (!profile) throw new Error('No active exchange account selected.');
    const fetchFn = createExchangeApiFetch(s.appearance.proxyUrl);
    const broker = createExchangeBroker(profile, { fetchFn });
    await broker.closePosition({ position, type: 'market' });
    const order = await broker.placeOrder({
      symbol: position.exchangeSymbol || position.symbol,
      marketType: 'futures',
      side: position.side === 'long' ? 'sell' : 'buy',
      type: 'market',
      quantity: position.quantity,
      marginMode: position.marginMode,
    });
    void get().refreshActiveExchangeSnapshot(profile.id);
    return order;
  },

  setExchangePositionTpSl: async (position, params) => {
    const s = get();
    const targetId = params.accountId ?? s.activeTradingAccountId;
    const profile = s.exchangeAccounts.find((a) => a.id === targetId);
    if (!profile) throw new Error('No active exchange account selected.');
    const fetchFn = createExchangeApiFetch(s.appearance.proxyUrl);
    const broker = createExchangeBroker(profile, { fetchFn });
    await broker.setPositionTpSl({
      position,
      takeProfit: params.takeProfit,
      stopLoss: params.stopLoss,
    });
    void get().refreshActiveExchangeSnapshot(profile.id);
  },

  setExchangeLeverage: async (params) => {
    const s = get();
    const profile = s.exchangeAccounts.find((a) => a.id === s.activeTradingAccountId);
    if (!profile) throw new Error('No active exchange account selected.');
    const fetchFn = createExchangeApiFetch(s.appearance.proxyUrl);
    const broker = createExchangeBroker(profile, { fetchFn });
    await broker.setLeverage(params);
    void get().refreshActiveExchangeSnapshot(profile.id);
  },

  setActiveScriptId: (activeScriptId) => set({ activeScriptId }),

  updateScriptSource: (id, source) => {
    set((s) => {
      const next = s.scripts.map((sc) =>
        sc.id === id ? { ...sc, source, updatedAt: Date.now() } : sc,
      );
      void storage.set('scripts', 'user_scripts', next);
      return { scripts: next };
    });
  },

  createNewScript: (name) => {
    const id = `script_${Date.now()}`;
    const newScript: SavedScript = {
      id,
      name: name ?? `Custom Script ${get().scripts.length + 1}`,
      source: `indicator("Custom Indicator", overlay=true)\nlen = input.int(21, "Length")\nemaLine = ta.ema(close, len)\nplot(emaLine, "EMA 21", color=#2962FF, linewidth=2)`,
      updatedAt: Date.now(),
    };
    set((s) => {
      const next = [...s.scripts, newScript];
      void storage.set('scripts', 'user_scripts', next);
      return { scripts: next, activeScriptId: id };
    });
  },

  pushToast: (title, body, kind = 'info') => {
    const id = `toast_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    set((s) => ({
      toasts: [...s.toasts.slice(-3), { id, title, body, kind }],
    }));
    setTimeout(() => {
      get().dismissToast(id);
    }, 4500);
  },

  dismissToast: (id) => {
    set((s) => ({
      toasts: s.toasts.filter((t) => t.id !== id),
    }));
  },

  exportSnapshotJson: () => {
    const s = get();
    const snap: WorkspaceSnapshot = {
      version: 2,
      layout: s.layout,
      activeChartId: s.activeChartId,
      theme: s.theme,
      dataSource: s.dataSource,
      sync: s.sync,
      watchlist: s.watchlist,
      watchlistFolders: s.watchlistFolders,
      charts: s.charts,
      drawingsBySymbol: s.drawingsBySymbol,
      appearance: s.appearance,
      favoriteTools: s.favoriteTools,
      orderflowConnection: s.orderflowConnection,
      savedAt: Date.now(),
    };
    return JSON.stringify(snap, null, 2);
  },

  importSnapshotJson: async (json) => {
    try {
      const parsed = JSON.parse(json) as WorkspaceSnapshot;
      if (!parsed || !Array.isArray(parsed.charts)) return false;
      const importedTheme = normalizeThemeMode(parsed.theme);
      const importedSource = parsed.dataSource ?? 'binance';
      document.documentElement.setAttribute('data-theme', importedTheme);
      hybridDatafeed.setSource(importedSource);
      const importedFolders: WatchlistFolder[] =
        parsed.watchlistFolders && parsed.watchlistFolders.length > 0
          ? parsed.watchlistFolders
          : [
              {
                id: 'folder_crypto',
                name: 'CRYPTO',
                symbols: parsed.watchlist ?? DEFAULT_WATCHLIST,
                collapsed: false,
              },
            ];
      const importedAppearance: ChartAppearanceSettings = {
        ...DEFAULT_APPEARANCE,
        ...(parsed.appearance ?? {}),
      };
      applyDocumentAnimationSpeed(importedAppearance.animationSpeed);
      set({
        theme: importedTheme,
        dataSource: importedSource,
        layout: parsed.layout ?? '1',
        activeChartId: parsed.activeChartId ?? parsed.charts[0]?.id ?? 'chart-1',
        charts: ensureSixCharts(parsed.charts),
        sync: parsed.sync ?? get().sync,
        appearance: importedAppearance,
        favoriteTools: parsed.favoriteTools ?? get().favoriteTools,
        orderflowConnection: {
          ...DEFAULT_ORDERFLOW_CONNECTION,
          ...(parsed.orderflowConnection ?? {}),
        },
        watchlistFolders: importedFolders,
        watchlist: flattenWatchlist(importedFolders),
        drawingsBySymbol: parsed.drawingsBySymbol ?? {},
      });
      await get().persistSnapshot();
      return true;
    } catch {
      return false;
    }
  },
}));
