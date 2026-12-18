import { useEffect, useRef, useState } from 'react';
import {
  ALL_INTERVALS,
  type ChartStyle,
  type DataSourceKind,
  type Interval,
  type LayoutMode,
} from '@tradiya/shared';
import {
  chartInstanceRegistry,
  hybridDatafeed,
  replayProxy,
  useWorkspaceStore,
} from '../stores/workspaceStore';
import { formatIntervalLabel, t } from '../i18n/translations';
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

const LAYOUT_OPTIONS: Array<{ value: LayoutMode; key: string }> = [
  { value: '1', key: 'topbar.layout.1' },
  { value: '2h', key: 'topbar.layout.2h' },
  { value: '2v', key: 'topbar.layout.2v' },
  { value: '3', key: 'topbar.layout.3' },
  { value: '4', key: 'topbar.layout.4' },
  { value: '6', key: 'topbar.layout.6' },
];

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

  const locale = appearance.locale;

  const setSymbolModalOpen = useWorkspaceStore((s) => s.setSymbolModalOpen);
  const setIndicatorModalOpen = useWorkspaceStore((s) => s.setIndicatorModalOpen);
  const setAlertModalOpen = useWorkspaceStore((s) => s.setAlertModalOpen);
  const setSettingsModalOpen = useWorkspaceStore((s) => s.setSettingsModalOpen);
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

  const [openMenu, setOpenMenu] = useState<'intervals' | 'style' | 'layout' | 'source' | null>(null);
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

  const toggleAnchoredMenu = (kind: 'intervals' | 'style', anchorEl: HTMLElement) => {
    if (openMenu === kind) {
      setOpenMenu(null);
      return;
    }
    const rect = anchorEl.getBoundingClientRect();
    setMenuPos({
      top: Math.round(rect.bottom + 4),
      left: Math.round(Math.min(rect.left, Math.max(8, window.innerWidth - 196))),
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

  const handleScreenshot = () => {
    const engine = chartInstanceRegistry.get(activeChart.id);
    if (!engine) return;
    const url = engine.exportDataURL();
    if (!url) return;
    const a = document.createElement('a');
    a.href = url;
    a.download = `tradiya-${activeChart.symbol}-${activeChart.interval}.png`;
    a.click();
    pushToast(t(locale, 'topbar.screenshot'), `${activeChart.symbol} PNG`, 'info');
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
              <div className="tv-popover tv-animate-popover absolute top-[38px] right-0 p-1.5 w-60 z-50 flex flex-col gap-0.5">
                {(['mock', 'binance', 'okx'] as DataSourceKind[]).map((srcId) => (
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
                    {t(locale, `topbar.source.${srcId}`)}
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
                      className={`tv-btn justify-start px-2.5 text-[12px] ${
                        layout === opt.value ? 'is-active' : ''
                      }`}
                    >
                      {t(locale, opt.key)}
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

          {/* Screenshot */}
          <button
            type="button"
            onClick={handleScreenshot}
            className="tv-btn px-2"
            title={t(locale, 'topbar.screenshot')}
          >
            <IconCamera size={18} />
          </button>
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
