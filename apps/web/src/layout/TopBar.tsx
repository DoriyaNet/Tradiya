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
} from '../components/Icons';

const PRIMARY_INTERVALS: Interval[] = ['1m', '5m', '15m', '1h', '4h', '1d'];

const CHART_STYLE_OPTIONS: Array<{ value: ChartStyle; label: string }> = [
  { value: 'candles', label: 'Candles' },
  { value: 'hollow', label: 'Hollow Candles' },
  { value: 'bars', label: 'OHLC Bars' },
  { value: 'line', label: 'Line' },
  { value: 'area', label: 'Area' },
  { value: 'heikin_ashi', label: 'Heikin Ashi' },
];

const LAYOUT_OPTIONS: Array<{ value: LayoutMode; label: string }> = [
  { value: '1', label: 'Single (1)' },
  { value: '2h', label: '2 Columns (1×2)' },
  { value: '2v', label: '2 Rows (2×1)' },
  { value: '3', label: '3 Split (1+2)' },
  { value: '4', label: '4 Grid (2×2)' },
  { value: '6', label: '6 Grid (3×2)' },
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
  const barRef = useRef<HTMLDivElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    const onDocDown = (e: MouseEvent) => {
      if (barRef.current && !barRef.current.contains(e.target as Node)) {
        setOpenMenu(null);
      }
    };
    window.addEventListener('mousedown', onDocDown);
    return () => window.removeEventListener('mousedown', onDocDown);
  }, []);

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
      pushToast('Bar Replay Active', `Replaying ${activeChart.symbol} (${activeChart.interval})`, 'info');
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
    pushToast('Snapshot Saved', `${activeChart.symbol} PNG exported`, 'info');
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
      className="h-[38px] shrink-0 flex items-center justify-between px-2 select-none z-30 min-w-0"
      style={{
        backgroundColor: 'var(--tv-surface)',
        borderBottom: '1px solid var(--tv-border)',
      }}
    >
      {/* Left Cluster */}
      <div className="flex items-center gap-0.5 min-w-0 overflow-x-auto no-scrollbar">
        {/* Brand Badge */}
        <div className="flex items-center gap-1.5 pr-2 pl-1 shrink-0">
          <div
            className="w-5 h-5 rounded flex items-center justify-center font-bold text-[11px] text-white"
            style={{ backgroundColor: 'var(--tv-accent)' }}
          >
            T
          </div>
          <span className="font-semibold text-[13px] tracking-tight hidden sm:inline">
            Tradiya
          </span>
        </div>

        <div className="tv-divider-v" />

        {/* Symbol Search */}
        <button
          type="button"
          onClick={() => setSymbolModalOpen(true)}
          className="tv-btn font-semibold shrink-0"
          title="Symbol Search (Ctrl+K)"
        >
          <IconSearch size={14} />
          <span>{activeChart.symbol}</span>
        </button>

        <div className="tv-divider-v" />

        {/* Intervals */}
        <div className="relative flex items-center gap-0.5 shrink-0">
          {PRIMARY_INTERVALS.map((iv) => (
            <button
              key={iv}
              type="button"
              onClick={() => setActiveInterval(iv)}
              className={`tv-btn px-2 text-[12px] ${
                activeChart.interval === iv ? 'is-active font-semibold' : ''
              }`}
            >
              {iv}
            </button>
          ))}
          <button
            type="button"
            onClick={() => setOpenMenu(openMenu === 'intervals' ? null : 'intervals')}
            className="tv-btn px-1"
            title="All intervals"
          >
            <IconChevronDown size={12} />
          </button>

          {openMenu === 'intervals' && (
            <div className="tv-popover fixed top-[40px] left-[190px] p-1.5 w-32 z-50 grid grid-cols-2 gap-1">
              {ALL_INTERVALS.map((iv) => (
                <button
                  key={iv}
                  type="button"
                  onClick={() => {
                    setActiveInterval(iv);
                    setOpenMenu(null);
                  }}
                  className={`tv-btn justify-center text-[12px] ${
                    activeChart.interval === iv ? 'is-active' : ''
                  }`}
                >
                  {iv}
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
            onClick={() => setOpenMenu(openMenu === 'style' ? null : 'style')}
            className="tv-btn"
            title="Chart Style"
          >
            <IconCandles size={15} />
            <IconChevronDown size={11} />
          </button>

          {openMenu === 'style' && (
            <div className="tv-popover fixed top-[40px] left-[360px] p-1 w-40 z-50 flex flex-col">
              {CHART_STYLE_OPTIONS.map((opt) => (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() => {
                    setActiveChartStyle(opt.value);
                    setOpenMenu(null);
                  }}
                  className={`tv-btn justify-start w-full px-2.5 ${
                    activeChart.chartStyle === opt.value ? 'is-active' : ''
                  }`}
                >
                  {opt.label}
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
          title="Indicators & Metrics"
        >
          <IconIndicators size={15} />
          <span className="hidden md:inline">Indicators</span>
        </button>

        {/* Alert */}
        <button
          type="button"
          onClick={() => setAlertModalOpen(true)}
          className="tv-btn shrink-0"
          title="Create Price Alert"
        >
          <IconAlert size={15} />
          <span className="hidden lg:inline">Alert</span>
        </button>

        {/* Replay */}
        <button
          type="button"
          onClick={handleToggleReplay}
          className={`tv-btn shrink-0 ${replayState.active ? 'is-active' : ''}`}
          title="Bar Replay"
        >
          <IconReplay size={15} />
          <span className="hidden lg:inline">Replay</span>
        </button>

        <div className="tv-divider-v" />

        {/* Undo / Redo */}
        <button
          type="button"
          onClick={() => activeEngine?.undo()}
          className="tv-btn px-1.5 shrink-0"
          title="Undo Drawing (Ctrl+Z)"
        >
          <IconUndo size={14} />
        </button>
        <button
          type="button"
          onClick={() => activeEngine?.redo()}
          className="tv-btn px-1.5 shrink-0"
          title="Redo Drawing (Ctrl+Shift+Z)"
        >
          <IconRedo size={14} />
        </button>
      </div>

      {/* Right Cluster */}
      <div className="flex items-center gap-0.5 shrink-0 ml-2">
        {/* Compact Engine Telemetry Pill */}
        <button
          type="button"
          onClick={() => setSettingsModalOpen(true)}
          className="tv-btn hidden xl:inline-flex text-[10px] tabular-nums px-1.5"
          title="Renderer Backend & Frame Telemetry"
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
          {renderMetrics && (
            <span>{renderMetrics.lastFrameMs.toFixed(1)}ms</span>
          )}
        </button>

        {/* Data Source */}
        <div className="relative">
          <button
            type="button"
            onClick={() => setOpenMenu(openMenu === 'source' ? null : 'source')}
            className="tv-btn text-[11px]"
            title="Switch Market Datafeed"
          >
            <span
              className="w-1.5 h-1.5 rounded-full"
              style={{
                backgroundColor:
                  dataSource === 'mock' ? 'var(--tv-accent)' : 'var(--tv-up)',
              }}
            />
            <span className="hidden sm:inline">
              {dataSource === 'mock'
                ? 'Mock 50k'
                : dataSource === 'binance'
                  ? 'Binance'
                  : 'OKX'}
            </span>
            <IconChevronDown size={11} />
          </button>

          {openMenu === 'source' && (
            <div className="tv-popover absolute top-[34px] right-0 p-1 w-48 z-50 flex flex-col">
              {(
                [
                  { id: 'mock', label: 'Mock 50k (Offline Live)' },
                  { id: 'binance', label: 'Binance Public REST/WS' },
                  { id: 'okx', label: 'OKX Public REST/WS' },
                ] as Array<{ id: DataSourceKind; label: string }>
              ).map((src) => (
                <button
                  key={src.id}
                  type="button"
                  onClick={() => {
                    setDataSource(src.id);
                    setOpenMenu(null);
                  }}
                  className={`tv-btn justify-start w-full px-2.5 text-[11px] ${
                    dataSource === src.id ? 'is-active' : ''
                  }`}
                >
                  {src.label}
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
            title="Chart Layout & Sync"
          >
            <IconLayout size={15} />
            <IconChevronDown size={11} />
          </button>

          {openMenu === 'layout' && (
            <div className="tv-popover absolute top-[34px] right-0 p-2 w-56 z-50 flex flex-col gap-1.5">
              <div className="text-[11px] font-semibold px-1" style={{ color: 'var(--tv-text-sec)' }}>
                Layout
              </div>
              <div className="grid grid-cols-2 gap-1">
                {LAYOUT_OPTIONS.map((opt) => (
                  <button
                    key={opt.value}
                    type="button"
                    onClick={() => setLayout(opt.value)}
                    className={`tv-btn justify-start px-2 text-[11px] ${
                      layout === opt.value ? 'is-active' : ''
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
              <div className="border-t my-0.5" style={{ borderColor: 'var(--tv-border)' }} />
              <div className="text-[11px] font-semibold px-1" style={{ color: 'var(--tv-text-sec)' }}>
                Sync Across Charts
              </div>
              {(
                [
                  { key: 'crosshair', label: 'Crosshair' },
                  { key: 'symbol', label: 'Symbol' },
                  { key: 'interval', label: 'Interval' },
                  { key: 'timeRange', label: 'Time Range' },
                ] as const
              ).map((item) => (
                <label
                  key={item.key}
                  className="flex items-center justify-between px-1.5 py-1 rounded cursor-pointer hover:bg-[var(--tv-hover)] text-[12px]"
                >
                  <span>{item.label}</span>
                  <input
                    type="checkbox"
                    checked={sync[item.key]}
                    onChange={(e) => setSyncOption(item.key, e.target.checked)}
                    className="accent-[#2962FF]"
                  />
                </label>
              ))}
              <div className="border-t my-0.5" style={{ borderColor: 'var(--tv-border)' }} />
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={handleExportJson}
                  className="tv-btn flex-1 text-[11px]"
                >
                  Export JSON
                </button>
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="tv-btn flex-1 text-[11px]"
                >
                  Import JSON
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
                ok ? 'Workspace Imported' : 'Import Failed',
                ok ? 'Layout restored cleanly' : 'Invalid workspace JSON',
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
          className="tv-btn px-1.5"
          title="Chart Settings & 50k Benchmark"
        >
          <IconSettings size={15} />
        </button>

        {/* Theme Switcher: Near-Black -> Pure-Black -> Pure-White */}
        <button
          type="button"
          onClick={cycleTheme}
          className="tv-btn px-2"
          title={`Theme: ${theme} (click to switch Near-Black / Pure-Black / Pure-White)`}
        >
          {theme === 'light' ? <IconSun size={15} /> : <IconMoon size={15} />}
          <span className="hidden xl:inline text-[11px]">
            {theme === 'dark' ? 'Black' : theme === 'pure-black' ? 'OLED' : 'White'}
          </span>
        </button>

        {/* Screenshot */}
        <button
          type="button"
          onClick={handleScreenshot}
          className="tv-btn px-1.5"
          title="Take PNG Snapshot"
        >
          <IconCamera size={15} />
        </button>
      </div>
    </header>
  );
}
