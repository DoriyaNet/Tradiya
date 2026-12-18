import { create } from 'zustand';
import {
  resolveFontStack,
  type AlertRule,
  type AlertTriggerEvent,
  type Bar,
  type ChartAppearanceSettings,
  type ChartPaneWorkspaceState,
  type ChartStyle,
  type DataSourceKind,
  type DrawingObject,
  type DrawingType,
  type FontFamilyPreset,
  type IndicatorConfig,
  type Interval,
  type LayoutMode,
  type MagnetMode,
  type PaperAccount,
  type PriceScaleMode,
  type RenderMetrics,
  type SyncOptions,
  type ThemeMode,
  type Ticker24h,
  type WorkspaceSnapshot,
} from '@tradiya/shared';

function applyDocumentFont(preset: FontFamilyPreset = 'system'): void {
  if (typeof document === 'undefined') return;
  const stack = resolveFontStack(preset);
  document.documentElement.style.setProperty('--tv-font-ui', stack.ui);
  document.documentElement.style.setProperty('--tv-font-mono', stack.mono);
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
import { createTauriProxyFetch, sendDesktopOrWebNotification } from '../platform/bridge';

let activeProxyFetch: typeof fetch = createTauriProxyFetch();

export const storage = createStorage();
export const hybridDatafeed = new HybridDatafeed({
  initialSource: 'mock',
  fallbackToMock: true,
  binanceOptions: { fetchFn: (input, init) => activeProxyFetch(input, init) },
  okxOptions: { fetchFn: (input, init) => activeProxyFetch(input, init) },
});
export const replayProxy = new ReplayDatafeedProxy(hybridDatafeed);
export const alertEngine = new AlertEngine();
export const paperEngine = new PaperTradingEngine(100_000);

// Registry of live ChartEngine instances for cross-chart sync, screenshot export, and benchmarks
export const chartInstanceRegistry = new Map<string, ChartEngine>();

export type RightTab = 'watchlist' | 'alerts' | 'dataWindow' | 'objects' | null;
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
}

export interface SavedScript {
  id: string;
  name: string;
  source: string;
  updatedAt: number;
}

const DEFAULT_WATCHLIST = [
  'BTCUSDT',
  'ETHUSDT',
  'SOLUSDT',
  'BNBUSDT',
  'XRPUSDT',
  'DOGEUSDT',
  'AVAXUSDT',
  'LINKUSDT',
];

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
  gridMode: 'both',
  gridStyle: 'solid',
  gridColor: '',
  customBgColor: '',
  crosshairVisible: true,
  crosshairStyle: 'dashed',
  crosshairWidth: 1,
  crosshairColor: '',
  watermarkOpacity: 0.06,
  showPaneScaleButtons: true,

  // Trading
  showPositionsOnChart: true,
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
      symbol: 'BTCUSDT',
      interval: '15m',
      chartStyle: 'candles',
      priceScaleMode: 'normal',
      indicators: createDefaultIndicators(),
    },
    {
      id: 'chart-2',
      symbol: 'ETHUSDT',
      interval: '15m',
      chartStyle: 'candles',
      priceScaleMode: 'normal',
      indicators: createDefaultIndicators(),
    },
    {
      id: 'chart-3',
      symbol: 'SOLUSDT',
      interval: '1h',
      chartStyle: 'candles',
      priceScaleMode: 'normal',
      indicators: createDefaultIndicators(),
    },
    {
      id: 'chart-4',
      symbol: 'BNBUSDT',
      interval: '4h',
      chartStyle: 'candles',
      priceScaleMode: 'normal',
      indicators: createDefaultIndicators(),
    },
    {
      id: 'chart-5',
      symbol: 'XRPUSDT',
      interval: '1h',
      chartStyle: 'candles',
      priceScaleMode: 'normal',
      indicators: createDefaultIndicators(),
    },
    {
      id: 'chart-6',
      symbol: 'DOGEUSDT',
      interval: '15m',
      chartStyle: 'candles',
      priceScaleMode: 'normal',
      indicators: createDefaultIndicators(),
    },
  ];
}

function ensureSixCharts(existing?: ChartPaneWorkspaceState[]): ChartPaneWorkspaceState[] {
  const defaults = createDefaultCharts();
  if (!existing || existing.length === 0) return defaults;
  const merged = existing.slice(0, 6);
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

  symbolModalOpen: boolean;
  indicatorModalOpen: boolean;
  alertModalOpen: boolean;
  alertPrefillPrice: number | null;
  settingsModalOpen: boolean;
  editingIndicator: { chartId: string; indicatorId: string } | null;
  editingDrawing: { chartId: string; symbol: string; drawingId: string } | null;
  renderMetrics: RenderMetrics | null;
  benchmarkNonce: number;

  replayState: ReplayState;
  alerts: AlertRule[];
  alertHistory: AlertTriggerEvent[];
  paperAccount: PaperAccount;
  lastPrices: Record<string, number>;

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
  addWatchlistSymbol: (symbol: string) => void;
  removeWatchlistSymbol: (symbol: string) => void;
  upsertTickers: (list: Ticker24h[]) => void;
  updateLastPrice: (symbol: string, price: number) => void;

  setRightTab: (tab: RightTab) => void;
  setRightWidth: (w: number) => void;
  setBottomTab: (tab: BottomTab) => void;
  setBottomHeight: (h: number) => void;

  setSymbolModalOpen: (open: boolean) => void;
  setIndicatorModalOpen: (open: boolean) => void;
  setAlertModalOpen: (open: boolean, prefillPrice?: number | null) => void;
  setSettingsModalOpen: (open: boolean) => void;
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
  theme: 'dark',
  dataSource: 'mock',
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

  symbolModalOpen: false,
  indicatorModalOpen: false,
  alertModalOpen: false,
  alertPrefillPrice: null,
  settingsModalOpen: false,
  editingIndicator: null,
  editingDrawing: null,
  renderMetrics: null,
  benchmarkNonce: 0,

  replayState: replayProxy.getState(),
  alerts: [],
  alertHistory: [],
  paperAccount: paperEngine.getAccount(),
  lastPrices: {},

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

      if (savedAlerts) {
        alertEngine.setRules(savedAlerts);
      }
      if (savedPaper) {
        paperEngine.loadAccount(savedPaper);
      }

      if (saved) {
        const mergedAppearance: ChartAppearanceSettings = {
          ...DEFAULT_APPEARANCE,
          ...(saved.appearance ?? {}),
        };
        if (mergedAppearance.proxyUrl) {
          activeProxyFetch = createTauriProxyFetch(mergedAppearance.proxyUrl);
        }
        hybridDatafeed.setSource(saved.dataSource ?? 'mock');
        document.documentElement.setAttribute('data-theme', saved.theme ?? 'dark');
        applyDocumentFont(mergedAppearance.fontFamily);
        set({
          hydrated: true,
          theme: saved.theme ?? 'dark',
          dataSource: saved.dataSource ?? 'mock',
          layout: saved.layout ?? '1',
          activeChartId: saved.activeChartId ?? 'chart-1',
          charts: ensureSixCharts(saved.charts),
          sync: saved.sync ?? get().sync,
          appearance: mergedAppearance,
          favoriteTools: saved.favoriteTools ?? get().favoriteTools,
          watchlist: saved.watchlist?.length ? saved.watchlist : DEFAULT_WATCHLIST,
          drawingsBySymbol: saved.drawingsBySymbol ?? {},
          alerts: alertEngine.getRules(),
          paperAccount: paperEngine.getAccount(),
          scripts: savedScripts?.length ? savedScripts : DEFAULT_SCRIPTS,
        });
      } else {
        document.documentElement.setAttribute('data-theme', 'dark');
        applyDocumentFont(DEFAULT_APPEARANCE.fontFamily);
        set({
          hydrated: true,
          alerts: alertEngine.getRules(),
          paperAccount: paperEngine.getAccount(),
          scripts: savedScripts?.length ? savedScripts : DEFAULT_SCRIPTS,
        });
      }
    } catch {
      document.documentElement.setAttribute('data-theme', 'dark');
      applyDocumentFont(DEFAULT_APPEARANCE.fontFamily);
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
      charts: s.charts,
      drawingsBySymbol: s.drawingsBySymbol,
      appearance: s.appearance,
      favoriteTools: s.favoriteTools,
      savedAt: Date.now(),
    };
    await storage.set('workspaces', 'default', snap);
  },

  setTheme: (theme) => {
    document.documentElement.setAttribute('data-theme', theme);
    set({ theme });
    void get().persistSnapshot();
  },

  cycleTheme: () => {
    const order: ThemeMode[] = ['dark', 'pure-black', 'light'];
    const curr = get().theme;
    const next = order[(order.indexOf(curr) + 1) % order.length];
    get().setTheme(next);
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
    }
    if (patch.fontFamily !== undefined) {
      applyDocumentFont(next.fontFamily);
    }
    set({ appearance: next });
    void get().persistSnapshot();
  },

  resetAppearance: () => {
    const currentLocale = get().appearance.locale;
    const currentProxy = get().appearance.proxyUrl;
    const next = {
      ...DEFAULT_APPEARANCE,
      locale: currentLocale,
      proxyUrl: currentProxy,
    };
    applyDocumentFont(next.fontFamily);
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

  addWatchlistSymbol: (symbol) => {
    const sym = symbol.toUpperCase().trim();
    if (!sym) return;
    set((s) => ({
      watchlist: s.watchlist.includes(sym) ? s.watchlist : [...s.watchlist, sym],
    }));
    void get().persistSnapshot();
  },

  removeWatchlistSymbol: (symbol) => {
    set((s) => ({
      watchlist: s.watchlist.filter((w) => w !== symbol),
    }));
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

  setSymbolModalOpen: (symbolModalOpen) => set({ symbolModalOpen }),
  setIndicatorModalOpen: (indicatorModalOpen) => set({ indicatorModalOpen }),
  setAlertModalOpen: (alertModalOpen, prefillPrice = null) =>
    set({ alertModalOpen, alertPrefillPrice: prefillPrice }),
  setSettingsModalOpen: (settingsModalOpen) => set({ settingsModalOpen }),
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
      get().pushToast('Price Alert Triggered', msg, 'alert');
      void sendDesktopOrWebNotification(`Tradiya Alert: ${ev.symbol}`, msg);
    }
  },

  syncPaperAccount: () => {
    const account = paperEngine.getAccount();
    set({ paperAccount: account });
    void storage.set('paper_account', 'account', account);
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
      charts: s.charts,
      drawingsBySymbol: s.drawingsBySymbol,
      appearance: s.appearance,
      favoriteTools: s.favoriteTools,
      savedAt: Date.now(),
    };
    return JSON.stringify(snap, null, 2);
  },

  importSnapshotJson: async (json) => {
    try {
      const parsed = JSON.parse(json) as WorkspaceSnapshot;
      if (!parsed || !Array.isArray(parsed.charts)) return false;
      document.documentElement.setAttribute('data-theme', parsed.theme ?? 'dark');
      hybridDatafeed.setSource(parsed.dataSource ?? 'mock');
      set({
        theme: parsed.theme ?? 'dark',
        dataSource: parsed.dataSource ?? 'mock',
        layout: parsed.layout ?? '1',
        activeChartId: parsed.activeChartId ?? parsed.charts[0]?.id ?? 'chart-1',
        charts: ensureSixCharts(parsed.charts),
        sync: parsed.sync ?? get().sync,
        appearance: { ...DEFAULT_APPEARANCE, ...(parsed.appearance ?? {}) },
        favoriteTools: parsed.favoriteTools ?? get().favoriteTools,
        watchlist: parsed.watchlist ?? DEFAULT_WATCHLIST,
        drawingsBySymbol: parsed.drawingsBySymbol ?? {},
      });
      await get().persistSnapshot();
      return true;
    } catch {
      return false;
    }
  },
}));
