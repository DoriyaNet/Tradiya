import { useEffect, useRef, useState } from 'react';
import {
  ALL_INTERVALS,
  ALL_LIQUIDATION_WINDOWS,
  ALL_ORDERFLOW_EXCHANGES,
  DEFAULT_ORDERFLOW_OVERLAY,
  hasAnyOrderflowOverlayEnabled,
  type ChartStyle,
  type DataSourceKind,
  type Interval,
  type LayoutMode,
  type OrderflowExchange,
  type OrderflowMarketType,
  type OrderflowOverlaySettings,
} from '@tradiya/shared';
import {
  chartInstanceRegistry,
  hybridDatafeed,
  replayProxy,
  useWorkspaceStore,
} from '../stores/workspaceStore';
import { formatIntervalLabel, t } from '../i18n/translations';
import { composeTradingViewSnapshot } from '../utils/snapshot';
import {
  closeWindow,
  isTauriEnvironment,
  isWindowMaximized,
  minimizeWindow,
  toggleMaximizeWindow,
} from '../platform/bridge';
import {
  IconAlert,
  IconCamera,
  IconCandles,
  IconChevronDown,
  IconIndicators,
  IconLayout,
  IconMoon,
  IconOrderflow,
  IconRedo,
  IconReplay,
  IconSearch,
  IconSettings,
  IconSun,
  IconUndo,
  IconWindowClose,
  IconWindowMaximize,
  IconWindowMinimize,
  IconWindowRestore,
} from '../components/Icons';

const PRIMARY_INTERVALS: Interval[] = ['1m', '5m', '15m', '1h', '4h', '1d'];

const CHART_STYLE_OPTIONS: Array<{ value: ChartStyle; key: string }> = [
  { value: 'candles', key: 'style.candles' },
  { value: 'hollow', key: 'style.hollow' },
  { value: 'bars', key: 'style.bars' },
  { value: 'line', key: 'style.line' },
  { value: 'area', key: 'style.area' },
  { value: 'heikin_ashi', key: 'style.heikin_ashi' },
];

const LAYOUT_OPTIONS: Array<{ value: LayoutMode; label?: string; key?: string }> = [
  { value: '1', key: 'topbar.layout.1' },
  { value: '2h', label: '1×2' },
  { value: '2v', label: '2×1' },
  { value: '3', label: '1+2' },
  { value: '4', label: '2×2' },
  { value: '6', label: '3×2' },
];

const ORDERFLOW_OVERLAY_LAYERS: Array<{
  key: keyof Pick<
    OrderflowOverlaySettings,
    | 'showOrderbookHeatmap'
    | 'showLiquidationHeatmap'
    | 'showLiquidationMap'
    | 'showOrderbookWalls'
    | 'showLiquidationEvents'
  >;
  i18nKey: string;
}> = [
  { key: 'showOrderbookHeatmap', i18nKey: 'orderflow.showOrderbookHeatmap' },
  { key: 'showLiquidationHeatmap', i18nKey: 'orderflow.showLiquidationHeatmap' },
  { key: 'showLiquidationMap', i18nKey: 'orderflow.showLiquidationMap' },
  { key: 'showOrderbookWalls', i18nKey: 'orderflow.showOrderbookWalls' },
  { key: 'showLiquidationEvents', i18nKey: 'orderflow.showLiquidationEvents' },
];

const ORDERFLOW_MARKET_TYPES: Array<{ value: OrderflowMarketType; i18nKey: string }> = [
  { value: 'perp', i18nKey: 'orderflow.marketPerp' },
  { value: 'spot', i18nKey: 'orderflow.marketSpot' },
  { value: 'all', i18nKey: 'orderflow.marketAll' },
];

const ORDERFLOW_EXCHANGE_LABELS: Record<OrderflowExchange, string> = {
  binance: 'Binance',
  okx: 'OKX',
  bybit: 'Bybit',
  bitget: 'Bitget',
  gate: 'Gate',
  hyperliquid: 'Hyperliquid',
};

const ORDERFLOW_MIN_USD_OPTIONS: Array<{ value: number; label: string }> = [
  { value: 0, label: '$0' },
  { value: 10_000, label: '$10K' },
  { value: 50_000, label: '$50K' },
  { value: 100_000, label: '$100K' },
  { value: 250_000, label: '$250K' },
  { value: 500_000, label: '$500K' },
  { value: 1_000_000, label: '$1M' },
];

function renderLayoutIcon(mode: LayoutMode) {
  switch (mode) {
    case '1':
      return (
        <svg width="18" height="14" viewBox="0 0 18 14" fill="none" stroke="currentColor" strokeWidth="1.4">
          <rect x="1" y="1" width="16" height="12" rx="1.5" />
        </svg>
      );
    case '2h':
      return (
        <svg width="18" height="14" viewBox="0 0 18 14" fill="none" stroke="currentColor" strokeWidth="1.4">
          <rect x="1" y="1" width="16" height="12" rx="1.5" />
          <path d="M9 1v12" />
        </svg>
      );
    case '2v':
      return (
        <svg width="18" height="14" viewBox="0 0 18 14" fill="none" stroke="currentColor" strokeWidth="1.4">
          <rect x="1" y="1" width="16" height="12" rx="1.5" />
          <path d="M1 7h16" />
        </svg>
      );
    case '3':
      return (
        <svg width="18" height="14" viewBox="0 0 18 14" fill="none" stroke="currentColor" strokeWidth="1.4">
          <rect x="1" y="1" width="16" height="12" rx="1.5" />
          <path d="M9 1v12M9 7h8" />
        </svg>
      );
    case '4':
      return (
        <svg width="18" height="14" viewBox="0 0 18 14" fill="none" stroke="currentColor" strokeWidth="1.4">
          <rect x="1" y="1" width="16" height="12" rx="1.5" />
          <path d="M9 1v12M1 7h16" />
        </svg>
      );
    case '6':
      return (
        <svg width="18" height="14" viewBox="0 0 18 14" fill="none" stroke="currentColor" strokeWidth="1.4">
          <rect x="1" y="1" width="16" height="12" rx="1.5" />
          <path d="M6.33 1v12M11.67 1v12M1 7h16" />
        </svg>
      );
  }
}

export function TopBar() {
  const theme = useWorkspaceStore((s) => s.theme);
  const dataSource = useWorkspaceStore((s) => s.dataSource);
  const layout = useWorkspaceStore((s) => s.layout);
  const sync = useWorkspaceStore((s) => s.sync);
  const activeChartId = useWorkspaceStore((s) => s.activeChartId);
  const charts = useWorkspaceStore((s) => s.charts);
  const replayState = useWorkspaceStore((s) => s.replayState);
  const appearance = useWorkspaceStore((s) => s.appearance);
  const renderMetrics = useWorkspaceStore((s) => s.renderMetrics);
  const orderflowConnection = useWorkspaceStore((s) => s.orderflowConnection);

  const locale = appearance.locale;

  const setSymbolModalOpen = useWorkspaceStore((s) => s.setSymbolModalOpen);
  const setIndicatorModalOpen = useWorkspaceStore((s) => s.setIndicatorModalOpen);
  const setAlertModalOpen = useWorkspaceStore((s) => s.setAlertModalOpen);
  const setSettingsModalOpen = useWorkspaceStore((s) => s.setSettingsModalOpen);
  const openSettingsAtTab = useWorkspaceStore((s) => s.openSettingsAtTab);
  const setOrderflowConnection = useWorkspaceStore((s) => s.setOrderflowConnection);
  const updateActiveOrderflowOverlay = useWorkspaceStore((s) => s.updateActiveOrderflowOverlay);
  const setActiveInterval = useWorkspaceStore((s) => s.setActiveInterval);
  const setActiveChartStyle = useWorkspaceStore((s) => s.setActiveChartStyle);
  const setDataSource = useWorkspaceStore((s) => s.setDataSource);
  const setLayout = useWorkspaceStore((s) => s.setLayout);
  const setSyncOption = useWorkspaceStore((s) => s.setSyncOption);
  const cycleTheme = useWorkspaceStore((s) => s.cycleTheme);
  const setReplayState = useWorkspaceStore((s) => s.setReplayState);
  const pushToast = useWorkspaceStore((s) => s.pushToast);
  const exportSnapshotJson = useWorkspaceStore((s) => s.exportSnapshotJson);
  const importSnapshotJson = useWorkspaceStore((s) => s.importSnapshotJson);

  const activeChart = charts.find((c) => c.id === activeChartId) ?? charts[0];
  const orderflowOverlay: OrderflowOverlaySettings = {
    ...DEFAULT_ORDERFLOW_OVERLAY,
    ...(activeChart.orderflowOverlay ?? {}),
  };
  const orderflowActive =
    orderflowConnection.mode !== 'off' && hasAnyOrderflowOverlayEnabled(orderflowOverlay);

  const [openMenu, setOpenMenu] = useState<
    'intervals' | 'style' | 'orderflow' | 'layout' | 'source' | 'snapshot' | null
  >(null);
  const [menuPos, setMenuPos] = useState<{ top: number; left: number }>({ top: 50, left: 190 });
  const [isMaximized, setIsMaximized] = useState(false);
  const barRef = useRef<HTMLDivElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const isTauri = isTauriEnvironment();

  useEffect(() => {
    const onDocDown = (e: MouseEvent) => {
      if (barRef.current && !barRef.current.contains(e.target as Node)) {
        setOpenMenu(null);
      }
    };
    window.addEventListener('mousedown', onDocDown);
    return () => window.removeEventListener('mousedown', onDocDown);
  }, []);

  useEffect(() => {
    if (!isTauri) return;
    let rafId = 0;
    const syncMaximized = () => {
      void isWindowMaximized().then((val) => {
        setIsMaximized(val);
      });
    };
    syncMaximized();
    const onResize = () => {
      cancelAnimationFrame(rafId);
      rafId = requestAnimationFrame(syncMaximized);
    };
    window.addEventListener('resize', onResize);
    return () => {
      window.removeEventListener('resize', onResize);
      cancelAnimationFrame(rafId);
    };
  }, [isTauri]);

  const toggleAnchoredMenu = (
    kind: 'intervals' | 'style' | 'orderflow',
    anchorEl: HTMLElement,
  ) => {
    if (openMenu === kind) {
      setOpenMenu(null);
      return;
    }
    const rect = anchorEl.getBoundingClientRect();
    const menuWidth = kind === 'orderflow' ? 324 : 196;
    setMenuPos({
      top: Math.round(rect.bottom + 4),
      left: Math.round(Math.min(rect.left, Math.max(8, window.innerWidth - menuWidth))),
    });
    setOpenMenu(kind);
  };

  const toggleOrderflowExchange = (ex: OrderflowExchange) => {
    const current = orderflowOverlay.exchanges;
    const next = current.includes(ex)
      ? current.filter((item) => item !== ex)
      : [...current, ex];
    updateActiveOrderflowOverlay({ exchanges: next });
  };

  const handleToggleReplay = async () => {
    if (replayState.active) {
      replayProxy.stopReplay();
      setReplayState(replayProxy.getState());
      return;
    }
    const engine = chartInstanceRegistry.get(activeChart.id);
    let bars = engine?.store.getAllBars() ?? [];
    if (bars.length < 30) {
      const res = await hybridDatafeed.getHistory({
        symbol: activeChart.symbol,
        interval: activeChart.interval,
        limit: 400,
      });
      bars = res.bars;
    }
    if (bars.length > 10) {
      const cutoffIdx = Math.max(20, Math.floor(bars.length * 0.7));
      const cutoffTime = bars[Math.min(cutoffIdx, bars.length - 5)].time;
      replayProxy.startReplay(activeChart.symbol, activeChart.interval, cutoffTime, bars);
      setReplayState(replayProxy.getState());
      pushToast(
        t(locale, 'replay.title'),
        `${activeChart.symbol} (${formatIntervalLabel(activeChart.interval, locale)})`,
        'info',
      );
    }
  };

  const handleDownloadSnapshot = async () => {
    const engine = chartInstanceRegistry.get(activeChart.id);
    if (!engine) return;
    setOpenMenu(null);
    const snap = await composeTradingViewSnapshot({
      engine,
      chart: activeChart,
      theme,
      appearance,
      dataSource,
    });
    if (!snap) return;
    const a = document.createElement('a');
    a.href = snap.dataUrl;
    a.download = `tradiya-${activeChart.symbol}-${activeChart.interval}.png`;
    a.click();
    pushToast(t(locale, 'topbar.downloadImage'), `${activeChart.symbol} PNG`, 'info');
  };

  const handleCopySnapshot = async () => {
    const engine = chartInstanceRegistry.get(activeChart.id);
    if (!engine) return;
    setOpenMenu(null);
    const snap = await composeTradingViewSnapshot({
      engine,
      chart: activeChart,
      theme,
      appearance,
      dataSource,
    });
    if (!snap?.blob) return;
    try {
      if (typeof ClipboardItem !== 'undefined' && navigator.clipboard?.write) {
        await navigator.clipboard.write([
          new ClipboardItem({ 'image/png': snap.blob }),
        ]);
        pushToast(t(locale, 'topbar.copyImage'), t(locale, 'topbar.copiedImage'), 'info');
      } else {
        pushToast(t(locale, 'topbar.copyImage'), t(locale, 'topbar.copyImageFailed'), 'alert');
      }
    } catch {
      pushToast(t(locale, 'topbar.copyImage'), t(locale, 'topbar.copyImageFailed'), 'alert');
    }
  };

  const handleExportJson = () => {
    const json = exportSnapshotJson();
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `tradiya-workspace.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const activeEngine = chartInstanceRegistry.get(activeChart.id);

  return (
    <header
      ref={barRef}
      data-tauri-drag-region
      className={`h-[46px] shrink-0 flex items-center justify-between pl-2.5 ${
        isTauri ? 'pr-0' : 'pr-2'
      } select-none z-30 min-w-0`}
      style={{
        backgroundColor: 'var(--tv-surface)',
        borderBottom: '1px solid var(--tv-border)',
      }}
    >
      {/* Left Cluster */}
      <div
        data-tauri-drag-region
        className="flex items-center gap-1 min-w-0 overflow-x-auto no-scrollbar"
      >
        {/* Clean Text-Only Brand Mark flush to left border */}
        <span
          data-tauri-drag-region
          className="font-bold text-[18px] tracking-tight pl-0.5 pr-2.5 shrink-0 leading-none"
          style={{ color: 'var(--tv-text)' }}
        >
          Tradiya
        </span>

        <div className="tv-divider-v" />

        {/* Symbol Search */}
        <button
          type="button"
          onClick={() => setSymbolModalOpen(true)}
          className="tv-btn font-bold text-[14px] shrink-0"
          title={t(locale, 'topbar.symbolSearch')}
        >
          <IconSearch size={17} />
          <span key={activeChart.symbol} className="tv-animate-symbol inline-block">
            {activeChart.symbol}
          </span>
        </button>

        <div className="tv-divider-v" />

        {/* Intervals */}
        <div className="relative flex items-center gap-0.5 shrink-0">
          {PRIMARY_INTERVALS.map((iv) => (
            <button
              key={iv}
              type="button"
              onClick={() => setActiveInterval(iv)}
              className={`tv-btn px-2.5 text-[13px] ${
                activeChart.interval === iv ? 'is-active font-semibold' : ''
              }`}
            >
              {formatIntervalLabel(iv, locale)}
            </button>
          ))}
          <button
            type="button"
            onClick={(e) => toggleAnchoredMenu('intervals', e.currentTarget)}
            className="tv-btn px-1.5"
            title={t(locale, 'topbar.allIntervals')}
          >
            <IconChevronDown size={13} />
          </button>

          {openMenu === 'intervals' && (
            <div
              className="tv-popover tv-animate-popover fixed p-2 w-44 z-50 grid grid-cols-2 gap-1"
              style={{ top: menuPos.top, left: menuPos.left }}
            >
              {ALL_INTERVALS.map((iv) => (
                <button
                  key={iv}
                  type="button"
                  onClick={() => {
                    setActiveInterval(iv);
                    setOpenMenu(null);
                  }}
                  className={`tv-btn justify-center text-[13px] ${
                    activeChart.interval === iv ? 'is-active' : ''
                  }`}
                >
                  {formatIntervalLabel(iv, locale)}
                </button>
              ))}
            </div>
          )}
        </div>

        <div className="tv-divider-v" />

        {/* Chart Style */}
        <div className="relative shrink-0">
          <button
            type="button"
            onClick={(e) => toggleAnchoredMenu('style', e.currentTarget)}
            className="tv-btn"
            title={t(locale, 'topbar.chartStyle')}
          >
            <IconCandles size={18} />
            <IconChevronDown size={12} />
          </button>

          {openMenu === 'style' && (
            <div
              className="tv-popover tv-animate-popover fixed p-1.5 w-44 z-50 flex flex-col gap-0.5"
              style={{ top: menuPos.top, left: menuPos.left }}
            >
              {CHART_STYLE_OPTIONS.map((opt) => (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() => {
                    setActiveChartStyle(opt.value);
                    setOpenMenu(null);
                  }}
                  className={`tv-btn justify-start w-full px-3 text-[13px] ${
                    activeChart.chartStyle === opt.value ? 'is-active' : ''
                  }`}
                >
                  {t(locale, opt.key)}
                </button>
              ))}
            </div>
          )}
        </div>

        <div className="tv-divider-v" />

        {/* Indicators */}
        <button
          type="button"
          onClick={() => setIndicatorModalOpen(true)}
          className="tv-btn shrink-0"
          title={t(locale, 'topbar.indicators')}
        >
          <IconIndicators size={18} />
          <span className="hidden md:inline">{t(locale, 'topbar.indicators')}</span>
        </button>

        {/* Orderflow / Liquidation */}
        <div className="relative shrink-0">
          <button
            type="button"
            onClick={(e) => toggleAnchoredMenu('orderflow', e.currentTarget)}
            className={`tv-btn shrink-0 ${
              orderflowActive || openMenu === 'orderflow' ? 'is-active' : ''
            }`}
            title={t(locale, 'orderflow.title')}
          >
            <IconOrderflow size={18} />
            <span className="hidden md:inline">{t(locale, 'topbar.orderflow')}</span>
            {orderflowActive && (
              <span
                className="w-1.5 h-1.5 rounded-full shrink-0"
                style={{ backgroundColor: 'var(--tv-up)' }}
              />
            )}
          </button>

          {openMenu === 'orderflow' && (
            <div
              className="tv-popover tv-animate-popover fixed w-[312px] p-2.5 z-50 flex flex-col gap-2.5 max-h-[82vh] overflow-y-auto"
              style={{ top: menuPos.top, left: menuPos.left }}
            >
              <div className="flex items-center justify-between px-0.5">
                <span className="text-[12.5px] font-semibold" style={{ color: 'var(--tv-text)' }}>
                  {t(locale, 'orderflow.title')}
                </span>
                <button
                  type="button"
                  onClick={() => {
                    setOpenMenu(null);
                    openSettingsAtTab('orderflow');
                  }}
                  className="tv-btn px-1.5 h-6 text-[11px]"
                  title={t(locale, 'orderflow.configureServer')}
                >
                  <IconSettings size={14} />
                </button>
              </div>

              {orderflowConnection.mode === 'off' && (
                <div
                  className="rounded-md p-2 flex flex-col gap-2"
                  style={{
                    backgroundColor: 'var(--tv-accent-soft)',
                    border: '1px solid var(--tv-accent)',
                  }}
                >
                  <div className="text-[11.5px] leading-snug" style={{ color: 'var(--tv-text)' }}>
                    {t(locale, 'orderflow.modeOffBanner')}
                  </div>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => {
                        setOrderflowConnection({ mode: 'mock' });
                        if (!hasAnyOrderflowOverlayEnabled(orderflowOverlay)) {
                          updateActiveOrderflowOverlay({
                            showOrderbookHeatmap: true,
                            showOrderbookWalls: true,
                          });
                        }
                      }}
                      className="tv-btn flex-1 h-7 px-2 text-[11.5px] font-semibold"
                      style={{
                        backgroundColor: 'var(--tv-accent)',
                        color: '#ffffff',
                      }}
                    >
                      {t(locale, 'orderflow.enableMock')}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setOpenMenu(null);
                        openSettingsAtTab('orderflow');
                      }}
                      className="tv-btn flex-1 h-7 px-2 text-[11.5px]"
                      style={{
                        backgroundColor: 'var(--tv-surface)',
                        border: '1px solid var(--tv-border)',
                      }}
                    >
                      {t(locale, 'orderflow.configureServer')}
                    </button>
                  </div>
                </div>
              )}

              {/* Section 1: Layers */}
              <div className="flex flex-col gap-1">
                <div
                  className="text-[11px] font-semibold uppercase tracking-wider px-0.5"
                  style={{ color: 'var(--tv-text-sec)' }}
                >
                  {t(locale, 'orderflow.layers')}
                </div>
                <div className="flex flex-col">
                  {ORDERFLOW_OVERLAY_LAYERS.map((layer) => (
                    <label
                      key={layer.key}
                      className="flex items-center justify-between px-1.5 py-1 rounded cursor-pointer hover:bg-[var(--tv-hover)] text-[12.5px]"
                    >
                      <span>{t(locale, layer.i18nKey)}</span>
                      <input
                        type="checkbox"
                        checked={orderflowOverlay[layer.key]}
                        onChange={(e) =>
                          updateActiveOrderflowOverlay({ [layer.key]: e.target.checked })
                        }
                        className="w-4 h-4 accent-[#2962FF] cursor-pointer shrink-0"
                      />
                    </label>
                  ))}
                </div>
              </div>

              <div className="border-t" style={{ borderColor: 'var(--tv-border)' }} />

              {/* Section 2: Market Type */}
              <div className="flex flex-col gap-1.5">
                <div
                  className="text-[11px] font-semibold uppercase tracking-wider px-0.5"
                  style={{ color: 'var(--tv-text-sec)' }}
                >
                  {t(locale, 'orderflow.marketType')}
                </div>
                <div className="grid grid-cols-3 gap-1">
                  {ORDERFLOW_MARKET_TYPES.map((opt) => (
                    <button
                      key={opt.value}
                      type="button"
                      onClick={() => updateActiveOrderflowOverlay({ marketType: opt.value })}
                      className={`tv-btn h-7 px-2 text-[12px] ${
                        orderflowOverlay.marketType === opt.value ? 'is-active' : ''
                      }`}
                      style={
                        orderflowOverlay.marketType === opt.value
                          ? undefined
                          : { border: '1px solid var(--tv-border)' }
                      }
                    >
                      {t(locale, opt.i18nKey)}
                    </button>
                  ))}
                </div>
              </div>

              {/* Section 3: Liquidation Window */}
              <div className="flex flex-col gap-1.5">
                <div
                  className="text-[11px] font-semibold uppercase tracking-wider px-0.5"
                  style={{ color: 'var(--tv-text-sec)' }}
                >
                  {t(locale, 'orderflow.window')}
                </div>
                <div className="grid grid-cols-5 gap-1">
                  {ALL_LIQUIDATION_WINDOWS.map((win) => (
                    <button
                      key={win}
                      type="button"
                      onClick={() => updateActiveOrderflowOverlay({ liquidationWindow: win })}
                      className={`tv-btn h-7 px-1 text-[11.5px] tabular-nums ${
                        orderflowOverlay.liquidationWindow === win ? 'is-active' : ''
                      }`}
                      style={
                        orderflowOverlay.liquidationWindow === win
                          ? undefined
                          : { border: '1px solid var(--tv-border)' }
                      }
                    >
                      {win}
                    </button>
                  ))}
                </div>
              </div>

              {/* Section 4: Exchanges */}
              <div className="flex flex-col gap-1.5">
                <div
                  className="text-[11px] font-semibold uppercase tracking-wider px-0.5"
                  style={{ color: 'var(--tv-text-sec)' }}
                >
                  {t(locale, 'orderflow.exchanges')}
                </div>
                <div className="flex flex-wrap gap-1">
                  <button
                    type="button"
                    onClick={() => updateActiveOrderflowOverlay({ exchanges: [] })}
                    className={`tv-btn h-6 px-2 text-[11.5px] ${
                      orderflowOverlay.exchanges.length === 0 ? 'is-active' : ''
                    }`}
                    style={
                      orderflowOverlay.exchanges.length === 0
                        ? undefined
                        : { border: '1px solid var(--tv-border)' }
                    }
                  >
                    {t(locale, 'orderflow.allExchanges')}
                  </button>
                  {ALL_ORDERFLOW_EXCHANGES.map((ex) => {
                    const selected = orderflowOverlay.exchanges.includes(ex);
                    return (
                      <button
                        key={ex}
                        type="button"
                        onClick={() => toggleOrderflowExchange(ex)}
                        className={`tv-btn h-6 px-2 text-[11.5px] ${selected ? 'is-active' : ''}`}
                        style={
                          selected
                            ? undefined
                            : { border: '1px solid var(--tv-border)' }
                        }
                      >
                        {ORDERFLOW_EXCHANGE_LABELS[ex]}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="border-t" style={{ borderColor: 'var(--tv-border)' }} />

              {/* Section 5: Opacity & Min USD */}
              <div className="flex flex-col gap-2">
                <div className="flex items-center justify-between gap-2 px-0.5">
                  <span className="text-[12px]" style={{ color: 'var(--tv-text-sec)' }}>
                    {t(locale, 'orderflow.opacity')}
                  </span>
                  <div className="flex items-center gap-2">
                    <input
                      type="range"
                      min={0.1}
                      max={0.95}
                      step={0.05}
                      value={orderflowOverlay.heatmapOpacity}
                      onChange={(e) =>
                        updateActiveOrderflowOverlay({ heatmapOpacity: Number(e.target.value) })
                      }
                      className="w-28 accent-[#2962FF] cursor-pointer"
                    />
                    <span className="text-[11.5px] tabular-nums w-9 text-right">
                      {Math.round(orderflowOverlay.heatmapOpacity * 100)}%
                    </span>
                  </div>
                </div>

                <div className="flex items-center justify-between gap-2 px-0.5">
                  <span className="text-[12px]" style={{ color: 'var(--tv-text-sec)' }}>
                    {t(locale, 'orderflow.minUsd')}
                  </span>
                  <select
                    value={orderflowOverlay.minUsdThreshold}
                    onChange={(e) =>
                      updateActiveOrderflowOverlay({ minUsdThreshold: Number(e.target.value) })
                    }
                    className="tv-input h-7 px-2 text-[12px] tabular-nums w-28"
                  >
                    {ORDERFLOW_MIN_USD_OPTIONS.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="flex items-center justify-between gap-2 px-0.5">
                  <span className="text-[12px]" style={{ color: 'var(--tv-text-sec)' }}>
                    {t(locale, 'orderflow.palette')}
                  </span>
                  <select
                    value={orderflowOverlay.liquidationPalette ?? 'viridis'}
                    onChange={(e) =>
                      updateActiveOrderflowOverlay({
                        liquidationPalette: e.target.value as 'viridis' | 'magma' | 'classic',
                      })
                    }
                    className="tv-input h-7 px-2 text-[12px] w-28"
                  >
                    <option value="viridis">{t(locale, 'orderflow.paletteViridis')}</option>
                    <option value="magma">{t(locale, 'orderflow.paletteMagma')}</option>
                    <option value="classic">{t(locale, 'orderflow.paletteClassic')}</option>
                  </select>
                </div>

                <div className="flex items-center justify-between gap-2 px-0.5">
                  <span className="text-[12px]" style={{ color: 'var(--tv-text-sec)' }}>
                    {t(locale, 'orderflow.obMode')}
                  </span>
                  <div className="flex items-center gap-1 w-28">
                    <button
                      type="button"
                      onClick={() => updateActiveOrderflowOverlay({ orderbookRenderMode: 'heatmap' })}
                      className={`tv-btn h-7 flex-1 text-[11px] px-1 ${
                        (orderflowOverlay.orderbookRenderMode ?? 'heatmap') === 'heatmap' ? 'is-active' : ''
                      }`}
                    >
                      {t(locale, 'orderflow.obModeHeatmap')}
                    </button>
                    <button
                      type="button"
                      onClick={() => updateActiveOrderflowOverlay({ orderbookRenderMode: 'bars' })}
                      className={`tv-btn h-7 flex-1 text-[11px] px-1 ${
                        orderflowOverlay.orderbookRenderMode === 'bars' ? 'is-active' : ''
                      }`}
                    >
                      {t(locale, 'orderflow.obModeBars')}
                    </button>
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Alert */}
        <button
          type="button"
          onClick={() => setAlertModalOpen(true)}
          className="tv-btn shrink-0"
          title={t(locale, 'topbar.alert')}
        >
          <IconAlert size={18} />
          <span className="hidden lg:inline">{t(locale, 'topbar.alert')}</span>
        </button>

        {/* Replay */}
        <button
          type="button"
          onClick={handleToggleReplay}
          className={`tv-btn shrink-0 ${replayState.active ? 'is-active' : ''}`}
          title={t(locale, 'topbar.replay')}
        >
          <IconReplay size={18} />
          <span className="hidden lg:inline">{t(locale, 'topbar.replay')}</span>
        </button>

        <div className="tv-divider-v" />

        {/* Undo / Redo */}
        <button
          type="button"
          onClick={() => activeEngine?.undo()}
          className="tv-btn px-2 shrink-0"
          title={t(locale, 'topbar.undo')}
        >
          <IconUndo size={17} />
        </button>
        <button
          type="button"
          onClick={() => activeEngine?.redo()}
          className="tv-btn px-2 shrink-0"
          title={t(locale, 'topbar.redo')}
        >
          <IconRedo size={17} />
        </button>
      </div>

      {/* Dedicated Window Drag Spacer */}
      <div className="flex-1 min-w-[24px] h-full" data-tauri-drag-region />

      {/* Right Cluster + Optional Native Window Controls */}
      <div data-tauri-drag-region className="flex items-center h-full shrink-0">
        <div data-tauri-drag-region className="flex items-center gap-1 shrink-0">
          {/* Compact Engine Telemetry Pill */}
          <button
            type="button"
            onClick={() => setSettingsModalOpen(true)}
            className="tv-btn hidden xl:inline-flex text-[12px] tabular-nums px-2"
            title={t(locale, 'topbar.settings')}
            style={{ color: 'var(--tv-text-sec)' }}
          >
            <span
              className="font-semibold"
              style={{
                color:
                  appearance.rendererBackend === 'webgl2'
                    ? 'var(--tv-up)'
                    : 'var(--tv-text)',
              }}
            >
              {appearance.rendererBackend === 'webgl2' ? 'GL2' : 'C2D'}
            </span>
            {renderMetrics && <span>{renderMetrics.lastFrameMs.toFixed(1)}ms</span>}
          </button>

          {/* Data Source */}
          <div className="relative">
            <button
              type="button"
              onClick={() => setOpenMenu(openMenu === 'source' ? null : 'source')}
              className="tv-btn text-[12px]"
              title={t(locale, 'topbar.dataSource')}
            >
              <span
                className="w-2 h-2 rounded-full"
                style={{
                  backgroundColor:
                    dataSource === 'mock' ? 'var(--tv-accent)' : 'var(--tv-up)',
                }}
              />
              <span className="hidden sm:inline">
                {t(locale, `topbar.sourceLabel.${dataSource}`)}
              </span>
              <IconChevronDown size={12} />
            </button>

            {openMenu === 'source' && (
              <div className="tv-popover tv-animate-popover absolute top-[38px] right-0 p-1.5 w-36 z-50 flex flex-col gap-0.5">
                {(['binance', 'okx'] as DataSourceKind[]).map((srcId) => (
                  <button
                    key={srcId}
                    type="button"
                    onClick={() => {
                      setDataSource(srcId);
                      setOpenMenu(null);
                    }}
                    className={`tv-btn justify-start w-full px-3 text-[13px] ${
                      dataSource === srcId ? 'is-active' : ''
                    }`}
                  >
                    {t(locale, `topbar.sourceLabel.${srcId}`)}
                  </button>
                ))}
              </div>
            )}
          </div>

          <div className="tv-divider-v" />

          {/* Multi-chart Layout & Sync */}
          <div className="relative">
            <button
              type="button"
              onClick={() => setOpenMenu(openMenu === 'layout' ? null : 'layout')}
              className="tv-btn"
              title={t(locale, 'topbar.layoutAndSync')}
            >
              <IconLayout size={18} />
              <IconChevronDown size={12} />
            </button>

            {openMenu === 'layout' && (
              <div className="tv-popover tv-animate-popover absolute top-[38px] right-0 p-2.5 w-64 z-50 flex flex-col gap-2">
                <div className="text-[12px] font-semibold px-1" style={{ color: 'var(--tv-text-sec)' }}>
                  {t(locale, 'topbar.layout')}
                </div>
                <div className="grid grid-cols-2 gap-1">
                  {LAYOUT_OPTIONS.map((opt) => (
                    <button
                      key={opt.value}
                      type="button"
                      onClick={() => setLayout(opt.value)}
                      className={`tv-btn justify-start gap-2 px-2.5 text-[12.5px] ${
                        layout === opt.value ? 'is-active' : ''
                      }`}
                    >
                      {renderLayoutIcon(opt.value)}
                      <span>{opt.key ? t(locale, opt.key) : opt.label}</span>
                    </button>
                  ))}
                </div>
                <div className="border-t my-0.5" style={{ borderColor: 'var(--tv-border)' }} />
                <div className="text-[12px] font-semibold px-1" style={{ color: 'var(--tv-text-sec)' }}>
                  {t(locale, 'topbar.syncAcross')}
                </div>
                {(['crosshair', 'symbol', 'interval', 'timeRange'] as const).map((key) => (
                  <label
                    key={key}
                    className="flex items-center justify-between px-2 py-1.5 rounded cursor-pointer hover:bg-[var(--tv-hover)] text-[13px]"
                  >
                    <span>{t(locale, `topbar.sync.${key}`)}</span>
                    <input
                      type="checkbox"
                      checked={sync[key]}
                      onChange={(e) => setSyncOption(key, e.target.checked)}
                      className="w-4 h-4 accent-[#2962FF]"
                    />
                  </label>
                ))}
                <div className="border-t my-0.5" style={{ borderColor: 'var(--tv-border)' }} />
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={handleExportJson}
                    className="tv-btn flex-1 text-[12px]"
                  >
                    {t(locale, 'topbar.exportJson')}
                  </button>
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="tv-btn flex-1 text-[12px]"
                  >
                    {t(locale, 'topbar.importJson')}
                  </button>
                </div>
              </div>
            )}
            <input
              ref={fileInputRef}
              type="file"
              accept="application/json"
              className="hidden"
              onChange={async (e) => {
                const file = e.target.files?.[0];
                if (!file) return;
                const text = await file.text();
                const ok = await importSnapshotJson(text);
                pushToast(
                  t(locale, ok ? 'topbar.importJson' : 'topbar.layout'),
                  ok ? 'OK' : 'JSON Error',
                  'info',
                );
                e.target.value = '';
              }}
            />
          </div>

          {/* Chart Settings Modal */}
          <button
            type="button"
            onClick={() => setSettingsModalOpen(true)}
            className="tv-btn px-2"
            title={t(locale, 'topbar.settings')}
          >
            <IconSettings size={18} />
          </button>

          {/* Theme Switcher */}
          <button
            type="button"
            onClick={cycleTheme}
            className="tv-btn px-2.5"
            title={t(locale, 'topbar.themeTooltip')}
          >
            {theme === 'light' ? <IconSun size={18} /> : <IconMoon size={18} />}
            <span className="hidden xl:inline text-[12px]">
              {t(locale, `topbar.theme.${theme}`)}
            </span>
          </button>

          {/* Screenshot Menu (Download PNG / Copy Image) */}
          <div className="relative">
            <button
              type="button"
              onClick={() => setOpenMenu(openMenu === 'snapshot' ? null : 'snapshot')}
              className={`tv-btn px-2 ${openMenu === 'snapshot' ? 'is-active' : ''}`}
              title={t(locale, 'topbar.screenshot')}
            >
              <IconCamera size={18} />
            </button>

            {openMenu === 'snapshot' && (
              <div className="tv-popover tv-animate-popover absolute top-[38px] right-0 p-1.5 w-44 z-50 flex flex-col gap-0.5">
                <button
                  type="button"
                  onClick={() => void handleDownloadSnapshot()}
                  className="tv-btn justify-start gap-2.5 w-full px-3 text-[13px]"
                >
                  <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M12 3v12m0 0l-4-4m4 4l4-4" />
                    <path d="M4 17v2a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-2" />
                  </svg>
                  <span>{t(locale, 'topbar.downloadImage')}</span>
                </button>
                <button
                  type="button"
                  onClick={() => void handleCopySnapshot()}
                  className="tv-btn justify-start gap-2.5 w-full px-3 text-[13px]"
                >
                  <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
                    <rect x="9" y="9" width="12" height="12" rx="1.5" />
                    <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" />
                  </svg>
                  <span>{t(locale, 'topbar.copyImage')}</span>
                </button>
              </div>
            )}
          </div>
        </div>

        {/* Custom Windows Caption Controls (Tauri Desktop only) */}
        {isTauri && (
          <div
            className="flex items-center h-full shrink-0 ml-2"
            style={{ borderLeft: '1px solid var(--tv-border)' }}
          >
            <button
              type="button"
              onClick={() => void minimizeWindow()}
              className="tv-win-btn"
              aria-label={t(locale, 'window.minimize')}
              title={t(locale, 'window.minimize')}
            >
              <IconWindowMinimize size={12} />
            </button>
            <button
              type="button"
              onClick={() =>
                void toggleMaximizeWindow().then((next) => setIsMaximized(next))
              }
              className="tv-win-btn"
              aria-label={t(locale, isMaximized ? 'window.restore' : 'window.maximize')}
              title={t(locale, isMaximized ? 'window.restore' : 'window.maximize')}
            >
              {isMaximized ? (
                <IconWindowRestore size={12} />
              ) : (
                <IconWindowMaximize size={12} />
              )}
            </button>
            <button
              type="button"
              onClick={() => void closeWindow()}
              className="tv-win-btn tv-win-btn-close"
              aria-label={t(locale, 'window.close')}
              title={t(locale, 'window.close')}
            >
              <IconWindowClose size={12} />
            </button>
          </div>
        )}
      </div>
    </header>
  );
}
