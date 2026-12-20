import { useEffect, useRef, useState } from 'react';
import { runScriptInWorker } from '@tradiya/script-engine';
import {
  intervalToSeconds,
  type ScriptDiagnostic,
  type TimeRangePreset,
} from '@tradiya/shared';
import { getExchangeBrokerMeta } from '@tradiya/exchange-trading';
import {
  chartInstanceRegistry,
  replayProxy,
  useWorkspaceStore,
} from '../stores/workspaceStore';
import { TIME_RANGE_PRESETS, t } from '../i18n/translations';
import { useAnimatedPresence, useRetainedValue } from '../hooks/useAnimatedPresence';
import { CustomSelect } from '../components/CustomSelect';
import { PositionManagerPanel } from '../components/PositionManagerPanel';
import {
  IconClose,
  IconCode,
  IconPause,
  IconPlay,
  IconReset,
  IconStepForward,
  IconTrading,
} from '../components/Icons';

function formatTzClock(offsetHours: number): string {
  const now = new Date(Date.now() + offsetHours * 3600 * 1000);
  const hh = String(now.getUTCHours()).padStart(2, '0');
  const mm = String(now.getUTCMinutes()).padStart(2, '0');
  const ss = String(now.getUTCSeconds()).padStart(2, '0');
  const sign = offsetHours >= 0 ? '+' : '';
  return `${hh}:${mm}:${ss} UTC${sign}${offsetHours}`;
}

export function BottomPanel() {
  const bottomTab = useWorkspaceStore((s) => s.bottomTab);
  const bottomHeight = useWorkspaceStore((s) => s.bottomHeight);
  const activeChartId = useWorkspaceStore((s) => s.activeChartId);
  const charts = useWorkspaceStore((s) => s.charts);
  const scripts = useWorkspaceStore((s) => s.scripts);
  const activeScriptId = useWorkspaceStore((s) => s.activeScriptId);
  const paperAccount = useWorkspaceStore((s) => s.paperAccount);
  const exchangeAccounts = useWorkspaceStore((s) => s.exchangeAccounts);
  const activeTradingAccountId = useWorkspaceStore((s) => s.activeTradingAccountId);
  const exchangeSnapshots = useWorkspaceStore((s) => s.exchangeSnapshots);
  const replayState = useWorkspaceStore((s) => s.replayState);
  const appearance = useWorkspaceStore((s) => s.appearance);
  const locale = appearance.locale;

  const setBottomTab = useWorkspaceStore((s) => s.setBottomTab);
  const setBottomHeight = useWorkspaceStore((s) => s.setBottomHeight);
  const setActiveScriptId = useWorkspaceStore((s) => s.setActiveScriptId);
  const updateScriptSource = useWorkspaceStore((s) => s.updateScriptSource);
  const createNewScript = useWorkspaceStore((s) => s.createNewScript);
  const addIndicatorToActive = useWorkspaceStore((s) => s.addIndicatorToActive);
  const setReplayState = useWorkspaceStore((s) => s.setReplayState);
  const pushToast = useWorkspaceStore((s) => s.pushToast);

  const activeChart = charts.find((c) => c.id === activeChartId) ?? charts[0];
  const activeScript = scripts.find((s) => s.id === activeScriptId) ?? scripts[0];

  const [diagnostics, setDiagnostics] = useState<ScriptDiagnostic[]>([]);
  const [scriptStatus, setScriptStatus] = useState<string>('');
  const [runningScript, setRunningScript] = useState(false);
  const [activeRange, setActiveRange] = useState<TimeRangePreset | null>(null);
  const [tradingAutoHeight, setTradingAutoHeight] = useState<number>(210);
  const [manualTradingHeight, setManualTradingHeight] = useState(false);
  const [isResizing, setIsResizing] = useState(false);
  const [drawerExpanded, setDrawerExpanded] = useState(false);
  const timezoneOffsetHours = appearance.timezoneOffsetHours ?? 8;
  const [clockText, setClockText] = useState<string>(() => formatTzClock(timezoneOffsetHours));
  const gutterRef = useRef<HTMLDivElement | null>(null);

  const { mounted: drawerMounted, exiting: drawerExiting } = useAnimatedPresence(
    bottomTab !== null,
    200,
  );
  const renderedBottomTab = useRetainedValue(bottomTab, drawerMounted);

  useEffect(() => {
    if (bottomTab === null) {
      setDrawerExpanded(false);
      setManualTradingHeight(false);
      return;
    }
    const raf = window.requestAnimationFrame(() => setDrawerExpanded(true));
    return () => window.cancelAnimationFrame(raf);
  }, [bottomTab]);

  const activeExchangeAccount =
    activeTradingAccountId !== 'paper'
      ? exchangeAccounts.find((a) => a.id === activeTradingAccountId) ?? null
      : null;
  const activeExchangeSnapshot = activeExchangeAccount
    ? exchangeSnapshots[activeExchangeAccount.id] ?? null
    : null;
  const displayEquity = activeExchangeAccount
    ? (activeExchangeSnapshot?.totalEquity ?? 0)
    : paperAccount.equity;

  useEffect(() => {
    const unsub = replayProxy.onStateChange((st) => setReplayState(st));
    return unsub;
  }, [setReplayState]);

  useEffect(() => {
    setClockText(formatTzClock(timezoneOffsetHours));
    const timer = setInterval(() => {
      setClockText(formatTzClock(timezoneOffsetHours));
    }, 1000);
    return () => clearInterval(timer);
  }, [timezoneOffsetHours]);

  const handleRunScript = async () => {
    if (!activeScript) return;
    const engine = chartInstanceRegistry.get(activeChart.id);
    const bars = engine?.store.getAllBars() ?? [];
    if (bars.length === 0) return;

    setRunningScript(true);
    try {
      const res = await runScriptInWorker(activeScript.source, bars);
      setDiagnostics(res.diagnostics);
      if (!res.ok) {
        setScriptStatus(`Error (${res.diagnostics.length})`);
        return;
      }
      setScriptStatus(`${res.executionMs.toFixed(1)}ms`);
      addIndicatorToActive({
        id: `pine_${activeScript.id}_${Date.now()}`,
        type: 'PINE_SCRIPT',
        name: res.title || activeScript.name,
        pane: res.overlay ? 'main' : 'sub',
        paneId: res.overlay ? 'main' : `sub_pine_${activeScript.id}`,
        visible: true,
        params: {},
        scriptSource: activeScript.source,
        scriptResult: res,
      });
      pushToast(
        t(locale, 'bottom.pineEditor'),
        `${res.title || activeScript.name} → ${activeChart.symbol}`,
        'info',
      );
    } finally {
      setRunningScript(false);
    }
  };

  const handleRangePreset = (preset: TimeRangePreset) => {
    setActiveRange(preset);
    chartInstanceRegistry.get(activeChart.id)?.applyTimeRangePreset(preset);
  };

  const effectiveTargetHeight =
    renderedBottomTab === 'trading' && !manualTradingHeight
      ? tradingAutoHeight
      : bottomHeight;
  const renderedDrawerHeight =
    drawerExpanded && !drawerExiting ? effectiveTargetHeight : 0;

  const startResize = (e: React.MouseEvent) => {
    const startY = e.clientY;
    const startH = effectiveTargetHeight;
    setIsResizing(true);
    if (bottomTab === 'trading') {
      setManualTradingHeight(true);
    }
    const onMove = (ev: MouseEvent) => {
      setBottomHeight(startH + (startY - ev.clientY));
    };
    const onUp = () => {
      setIsResizing(false);
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  };

  return (
    <div className="shrink-0 flex flex-col select-none">
      {/* TradingView Time Range Quick Strip + UTC+8 Live Clock */}
      <div
        className="h-[34px] shrink-0 px-3 flex items-center justify-between text-[12.5px]"
        style={{
          backgroundColor: 'var(--tv-surface)',
          borderTop: '1px solid var(--tv-border)',
        }}
      >
        <div className="flex items-center gap-1 overflow-x-auto no-scrollbar">
          {TIME_RANGE_PRESETS.map((preset) => (
            <button
              key={preset.id}
              type="button"
              onClick={() => handleRangePreset(preset.id)}
              className={`tv-btn h-7 px-2.5 text-[12.5px] ${
                activeRange === preset.id ? 'is-active font-semibold' : ''
              }`}
            >
              {locale === 'zh-CN' ? preset.zh : preset.en}
            </button>
          ))}
          <div className="tv-divider-v h-4" />
          <button
            type="button"
            title={t(locale, 'ctx.resetView')}
            onClick={() => {
              setActiveRange(null);
              chartInstanceRegistry.get(activeChart.id)?.resetChartView();
            }}
            className="tv-btn h-7 px-2"
          >
            <IconReset size={15} />
          </button>
        </div>

        <div className="tabular-nums text-[12.5px] shrink-0 pl-2" style={{ color: 'var(--tv-text-sec)' }}>
          {clockText}
        </div>
      </div>

      {/* Bar Replay Floating Control Strip when active */}
      {replayState.active && (
        <div
          className="tv-animate-drawer-up h-11 px-3.5 flex items-center justify-between text-[13px]"
          style={{
            backgroundColor: 'var(--tv-surface)',
            borderTop: '1px solid var(--tv-accent)',
          }}
        >
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="font-semibold shrink-0" style={{ color: 'var(--tv-accent)' }}>
              {t(locale, 'replay.title')}
            </span>
            <span className="tabular-nums text-[12.5px] shrink-0" style={{ color: 'var(--tv-text-sec)' }}>
              {replayState.symbol} ({replayState.currentIndex + 1} / {replayState.totalBars})
            </span>
            {replayState.currentBarTime && (
              <span className="tabular-nums text-[12.5px] hidden md:inline shrink-0" style={{ color: 'var(--tv-text)' }}>
                {new Date(replayState.currentBarTime * 1000).toISOString().slice(0, 16).replace('T', ' ')}
              </span>
            )}
            {replayState.totalBars > 25 && replayState.currentBarTime && replayState.interval && (
              <input
                type="range"
                min={20}
                max={Math.max(20, replayState.totalBars - 1)}
                value={Math.max(20, replayState.currentIndex)}
                onChange={(e) => {
                  const nextIdx = Number(e.target.value);
                  const stepSec = intervalToSeconds(replayState.interval!);
                  const nextTime =
                    replayState.currentBarTime! + (nextIdx - replayState.currentIndex) * stepSec;
                  replayProxy.seek(nextTime);
                }}
                className="w-44 accent-[#2962FF] cursor-pointer hidden sm:block"
                title={t(locale, 'replay.scrub')}
              />
            )}
          </div>
          <div className="flex items-center gap-1.5">
            {replayState.playing ? (
              <button
                type="button"
                onClick={() => replayProxy.pause()}
                className="tv-btn h-8 text-[12.5px] is-active"
              >
                <IconPause size={14} /> {t(locale, 'replay.pause')}
              </button>
            ) : (
              <button
                type="button"
                onClick={() => replayProxy.play(replayState.speedMultiplier)}
                className="tv-btn h-8 text-[12.5px] is-active"
              >
                <IconPlay size={14} /> {t(locale, 'replay.play')}
              </button>
            )}
            <button
              type="button"
              onClick={() => replayProxy.stepForward()}
              className="tv-btn h-8 text-[12.5px]"
            >
              <IconStepForward size={14} /> {t(locale, 'replay.step')}
            </button>
            {[1, 2, 5].map((sp) => (
              <button
                key={sp}
                type="button"
                onClick={() => replayProxy.play(sp)}
                className={`tv-btn h-8 px-2 text-[12.5px] ${
                  replayState.speedMultiplier === sp && replayState.playing ? 'is-active' : ''
                }`}
              >
                {sp}x
              </button>
            ))}
            <button
              type="button"
              onClick={() => replayProxy.stopReplay()}
              className="tv-btn h-8 text-[12.5px]"
              style={{ color: 'var(--tv-down)' }}
            >
              {t(locale, 'replay.exit')}
            </button>
          </div>
        </div>
      )}

      {/* Expanded Bottom Drawer (smooth pull-up to fit positions / pull-down to close) */}
      {drawerMounted && renderedBottomTab !== null && (
        <div
          className={`relative flex flex-col shrink-0 overflow-hidden ${
            isResizing ? '' : 'tv-drawer-height-transition'
          }`}
          style={{
            height: `${renderedDrawerHeight}px`,
            backgroundColor: 'var(--tv-surface)',
            borderTop: renderedDrawerHeight > 0 ? '1px solid var(--tv-border)' : '0',
          }}
        >
          {/* Top resize handle */}
          <div
            onMouseDown={startResize}
            className="absolute top-0 left-0 w-full h-1.5 cursor-row-resize hover:bg-[var(--tv-accent)] z-10"
          />

          <div
            className={`flex-1 flex flex-col min-h-0 ${
              drawerExiting ? 'tv-animate-drawer-up-out' : 'tv-animate-drawer-up'
            }`}
          >
            {/* Pine-Lite Script Editor */}
            {renderedBottomTab === 'pine' && activeScript && (
            <div className="flex-1 flex flex-col min-h-0">
              <div
                className="h-11 px-3.5 flex items-center justify-between shrink-0 gap-2"
                style={{ borderBottom: '1px solid var(--tv-border)' }}
              >
                <div className="flex items-center gap-2 min-w-0">
                  <CustomSelect<string>
                    size="sm"
                    value={activeScript.id}
                    onChange={(id) => setActiveScriptId(id)}
                    className="min-w-[140px] max-w-[240px]"
                    ariaLabel="Active script"
                    options={scripts.map((sc) => ({
                      value: sc.id,
                      label: sc.name,
                    }))}
                  />
                  <button
                    type="button"
                    onClick={() => createNewScript()}
                    className="tv-btn h-8 text-[12.5px]"
                  >
                    {t(locale, 'pine.new')}
                  </button>
                  {scriptStatus && (
                    <span
                      className="text-[12.5px]"
                      style={{
                        color:
                          diagnostics.length > 0 ? 'var(--tv-down)' : 'var(--tv-up)',
                      }}
                    >
                      {scriptStatus}
                    </span>
                  )}
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={runningScript}
                    onClick={handleRunScript}
                    className="tv-btn h-8 px-3.5 text-[12.5px] font-semibold text-white"
                    style={{ backgroundColor: 'var(--tv-accent)' }}
                  >
                    {runningScript ? t(locale, 'pine.running') : t(locale, 'pine.addToChart')}
                  </button>
                  <button
                    type="button"
                    onClick={() => setBottomTab(null)}
                    className="tv-modal-close !w-8 !h-8"
                  >
                    <IconClose size={16} />
                  </button>
                </div>
              </div>

              <div className="flex-1 flex min-h-0">
                <div
                  ref={gutterRef}
                  className="w-12 py-3 pr-2.5 text-right font-mono text-[13px] leading-relaxed select-none overflow-hidden shrink-0 tabular-nums"
                  style={{
                    backgroundColor: 'var(--tv-surface)',
                    color: 'var(--tv-text-sec)',
                    borderRight: '1px solid var(--tv-border)',
                  }}
                >
                  {activeScript.source.split('\n').map((_, idx) => (
                    <div key={idx}>{idx + 1}</div>
                  ))}
                </div>
                <textarea
                  value={activeScript.source}
                  onChange={(e) => updateScriptSource(activeScript.id, e.target.value)}
                  onScroll={(e) => {
                    if (gutterRef.current) {
                      gutterRef.current.scrollTop = e.currentTarget.scrollTop;
                    }
                  }}
                  onKeyDown={(e) => {
                    if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
                      e.preventDefault();
                      void handleRunScript();
                    }
                  }}
                  spellCheck={false}
                  title={t(locale, 'pine.shortcutHint')}
                  className="flex-1 h-full p-3 resize-none border-0 outline-none font-mono text-[13px] leading-relaxed"
                  style={{
                    backgroundColor: 'var(--tv-bg)',
                    color: 'var(--tv-text)',
                  }}
                />
                {diagnostics.length > 0 && (
                  <div
                    className="w-80 p-3 overflow-y-auto text-[12.5px]"
                    style={{
                      backgroundColor: 'var(--tv-surface)',
                      borderLeft: '1px solid var(--tv-border)',
                    }}
                  >
                    <div className="font-semibold mb-1.5" style={{ color: 'var(--tv-down)' }}>
                      {t(locale, 'pine.diagnostics')}
                    </div>
                    {diagnostics.map((d, i) => (
                      <div key={i} className="mb-2">
                        <span className="font-mono" style={{ color: 'var(--tv-text-sec)' }}>
                          L{d.line}:{d.column}
                        </span>{' '}
                        <span>{d.message}</span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}

            {/* Bitget + Bybit style Position & Order Manager */}
            {renderedBottomTab === 'trading' && (
              <PositionManagerPanel onNaturalHeightChange={setTradingAutoHeight} />
            )}
          </div>
        </div>
      )}

      {/* Bottom 38px Status / Tab Strip */}
      <footer
        className="h-[38px] shrink-0 px-3 flex items-center justify-between text-[13px]"
        style={{
          backgroundColor: 'var(--tv-surface)',
          borderTop: '1px solid var(--tv-border)',
        }}
      >
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => setBottomTab('pine')}
            className={`tv-btn h-7 px-2.5 text-[12.5px] ${bottomTab === 'pine' ? 'is-active' : ''}`}
          >
            <IconCode size={16} />
            <span>{t(locale, 'bottom.pineEditor')}</span>
          </button>
          <button
            type="button"
            onClick={() => setBottomTab('trading')}
            className={`tv-btn h-7 px-2.5 text-[12.5px] ${bottomTab === 'trading' ? 'is-active' : ''}`}
          >
            <IconTrading size={16} />
            <span>{t(locale, 'bottom.tradingPanel')}</span>
          </button>
        </div>

        <div className="flex items-center gap-4 text-[12.5px] tabular-nums" style={{ color: 'var(--tv-text-sec)' }}>
          <span>
            {activeExchangeAccount
              ? `${getExchangeBrokerMeta(activeExchangeAccount.exchange).name}${activeExchangeAccount.testnet ? ' (Testnet)' : ' (LIVE)'}`
              : t(locale, 'exchange.paperAccount')}
            {' · '}
            {t(locale, 'bottom.equity')}:{' '}
            <span style={{ color: 'var(--tv-text)' }}>
              ${displayEquity.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
            </span>
          </span>
          <span>
            {t(
              locale,
              appearance.rendererBackend === 'webgl2'
                ? 'bottom.engineGL2'
                : 'bottom.engineC2D',
            )}
          </span>
        </div>
      </footer>
    </div>
  );
}
