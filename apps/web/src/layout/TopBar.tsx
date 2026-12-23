import { useEffect, useRef, useState } from 'react';
import {
  ALL_INTERVALS,
  DEFAULT_ORDERFLOW_OVERLAY,
  getDisplayTicker,
  hasAnyOrderflowOverlayEnabled,
  parseQualifiedSymbol,
  type ChartStyle,
  type Interval,
  type LayoutMode,
  type OrderflowOverlaySettings,
} from '@tradiya/shared';
import {
  chartInstanceRegistry,
  hybridDatafeed,
  replayProxy,
  useWorkspaceStore,
} from '../stores/workspaceStore';
import { useSkinStore } from '../stores/skinStore';
import { SkinIcon } from '../skin/SkinIcon';
import { formatIntervalLabel, t } from '../i18n/translations';
import { useAnimatedPresence, useRetainedValue } from '../hooks/useAnimatedPresence';
import { composeTradingViewSnapshot } from '../utils/snapshot';
import {
  closeWindow,
  isTauriEnvironment,
  isWindowMaximized,
  minimizeWindow,
  toggleMaximizeWindow,
} from '../platform/bridge';
import { ExchangeIcon } from '../components/ExchangeIcon';
import { ExchangePingIndicator } from '../components/ExchangePingIndicator';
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
  const orderflowConnection = useWorkspaceStore((s) => s.orderflowConnection);

  const locale = appearance.locale;

  const orderflowModalOpen = useWorkspaceStore((s) => s.orderflowModalOpen);
  const setSymbolModalOpen = useWorkspaceStore((s) => s.setSymbolModalOpen);
  const setIndicatorModalOpen = useWorkspaceStore((s) => s.setIndicatorModalOpen);
  const setOrderflowModalOpen = useWorkspaceStore((s) => s.setOrderflowModalOpen);
  const setAlertModalOpen = useWorkspaceStore((s) => s.setAlertModalOpen);
  const setSettingsModalOpen = useWorkspaceStore((s) => s.setSettingsModalOpen);
  const setActiveInterval = useWorkspaceStore((s) => s.setActiveInterval);
  const setActiveChartStyle = useWorkspaceStore((s) => s.setActiveChartStyle);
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
    'intervals' | 'style' | 'layout' | 'snapshot' | null
  >(null);
  const menuPresence = useAnimatedPresence(openMenu !== null, 130);
  const displayedMenu = useRetainedValue(openMenu, menuPresence.mounted);
  const menuAnimClass = menuPresence.exiting ? 'tv-animate-popover-out' : 'tv-animate-popover';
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
    kind: 'intervals' | 'style',
    anchorEl: HTMLElement,
  ) => {
    if (openMenu === kind) {
      setOpenMenu(null);
      return;
    }
    const rect = anchorEl.getBoundingClientRect();
    const menuWidth = 196;
    setMenuPos({
      top: Math.round(rect.bottom + 4),
      left: Math.round(Math.min(rect.left, Math.max(8, window.innerWidth - menuWidth))),
    });
    setOpenMenu(kind);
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
  const resolvedSkin = useSkinStore((s) => s.resolved);
  const layoutEditMode = useSkinStore((s) => s.layoutEditMode);
  const setLayoutEditMode = useSkinStore((s) => s.setLayoutEditMode);
  const setStudioOpen = useSkinStore((s) => s.setStudioOpen);
  const brandLogoAsset = resolvedSkin.assets.resolveImage('textures/brand-logo');

  return (
    <header
      ref={barRef}
      data-tauri-drag-region
      className={`shrink-0 flex items-center justify-between pl-2.5 ${
        isTauri ? 'pr-0' : 'pr-2'
      } select-none z-30 min-w-0`}
      style={{
        height: 'var(--tv-topbar-h, 46px)',
        backgroundColor: 'var(--tv-surface)',
        borderBottom: '1px solid var(--tv-border)',
      }}
    >
      {/* Left Cluster */}
      <div
        data-tauri-drag-region
        className="flex items-center gap-1 min-w-0 overflow-x-auto no-scrollbar"
      >
        {/* Brand Mark (supports skin textures/brand-logo override) */}
        {brandLogoAsset ? (
          <img
            data-tauri-drag-region
            src={brandLogoAsset.url}
            alt="Tradiya"
            className="h-8 max-w-[184px] object-contain pl-0.5 pr-2 shrink-0"
          />
        ) : (
          <span
            data-tauri-drag-region
            className="font-bold text-[18px] tracking-tight pl-0.5 pr-2.5 shrink-0 leading-none"
            style={{ color: 'var(--tv-text)' }}
          >
            Tradiya
          </span>
        )}

        <div className="tv-divider-v" />

        {/* Symbol Search */}
        <button
          type="button"
          onClick={() => setSymbolModalOpen(true)}
          className="tv-btn font-bold text-[14px] shrink-0"
          title={t(locale, 'topbar.symbolSearch')}
        >
          <IconSearch size={17} />
          {dataSource !== 'mock' && (
            <ExchangeIcon
              exchange={parseQualifiedSymbol(activeChart.symbol).exchange ?? dataSource}
              size={15}
            />
          )}
          <span key={activeChart.symbol} className="tv-animate-symbol inline-block">
            {getDisplayTicker(activeChart.symbol)}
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

          {displayedMenu === 'intervals' && menuPresence.mounted && (
            <div
              className={`tv-popover ${menuAnimClass} fixed p-2 w-44 z-50 grid grid-cols-2 gap-1`}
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

          {displayedMenu === 'style' && menuPresence.mounted && (
            <div
              className={`tv-popover ${menuAnimClass} fixed p-1.5 w-44 z-50 flex flex-col gap-0.5`}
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
        <button
          type="button"
          onClick={() => {
            setOpenMenu(null);
            setOrderflowModalOpen(true);
          }}
          className={`tv-btn shrink-0 ${
            orderflowActive || orderflowModalOpen ? 'is-active' : ''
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
          {/* Exchange Latency Dot (hover to inspect ping per exchange) */}
          <ExchangePingIndicator />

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

            {displayedMenu === 'layout' && menuPresence.mounted && (
              <div className={`tv-popover ${menuAnimClass} absolute top-[38px] right-0 p-2.5 w-64 z-50 flex flex-col gap-2`}>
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

          {/* Free-Grid Layout Edit Toggle */}
          <button
            type="button"
            onClick={() => setLayoutEditMode(!layoutEditMode)}
            className={`tv-btn px-2 ${layoutEditMode ? 'is-active' : ''}`}
            title={
              locale === 'zh-CN'
                ? '编辑自由布局 / 悬浮 HUD (Ctrl+Alt+E)'
                : 'Edit Free-Grid & HUD Layout (Ctrl+Alt+E)'
            }
          >
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
              <rect x="3" y="3" width="7" height="7" rx="1" />
              <rect x="14" y="3" width="7" height="5" rx="1" />
              <rect x="14" y="12" width="7" height="9" rx="1" />
              <rect x="3" y="14" width="7" height="7" rx="1" />
            </svg>
          </button>

          {/* Skin Studio */}
          <button
            type="button"
            onClick={() => setStudioOpen(true, 'library')}
            className="tv-btn px-2"
            title={
              locale === 'zh-CN'
                ? '皮肤工坊 / 自定义皮肤 (Ctrl+Alt+Shift+S 热重载)'
                : 'Skin Studio (Ctrl+Alt+Shift+S reload)'
            }
          >
            <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.65" strokeLinecap="round" strokeLinejoin="round">
              <path d="M12 22a10 10 0 1 1 10-10c0 2.5-1.8 4-4 4h-2a2 2 0 0 0-2 2v1a3 3 0 0 1-2 3z" />
              <circle cx="7.5" cy="10.5" r="1" fill="currentColor" />
              <circle cx="10.5" cy="7.5" r="1" fill="currentColor" />
              <circle cx="15" cy="7.5" r="1" fill="currentColor" />
              <circle cx="17.5" cy="11" r="1" fill="currentColor" />
            </svg>
          </button>

          {/* Chart Settings Modal */}
          <button
            type="button"
            onClick={() => setSettingsModalOpen(true)}
            className="tv-btn px-2"
            title={t(locale, 'topbar.settings')}
          >
            <SkinIcon name="settings" fallback={<IconSettings size={18} />} size={18} />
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

            {displayedMenu === 'snapshot' && menuPresence.mounted && (
              <div className={`tv-popover ${menuAnimClass} absolute top-[38px] right-0 p-1.5 w-44 z-50 flex flex-col gap-0.5`}>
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
