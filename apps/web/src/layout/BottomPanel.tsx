import { useEffect, useRef, useState } from 'react';
import { runScriptInWorker } from '@tradiya/script-engine';
import {
  intervalToSeconds,
  type OrderSide,
  type OrderType,
  type ScriptDiagnostic,
  type TimeRangePreset,
} from '@tradiya/shared';
import {
  chartInstanceRegistry,
  paperEngine,
  replayProxy,
  useWorkspaceStore,
} from '../stores/workspaceStore';
import { TIME_RANGE_PRESETS, t } from '../i18n/translations';
import { CustomSelect } from '../components/CustomSelect';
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
  const lastPrices = useWorkspaceStore((s) => s.lastPrices);
  const replayState = useWorkspaceStore((s) => s.replayState);
  const appearance = useWorkspaceStore((s) => s.appearance);
  const locale = appearance.locale;

  const setBottomTab = useWorkspaceStore((s) => s.setBottomTab);
  const setBottomHeight = useWorkspaceStore((s) => s.setBottomHeight);
  const setActiveScriptId = useWorkspaceStore((s) => s.setActiveScriptId);
  const updateScriptSource = useWorkspaceStore((s) => s.updateScriptSource);
  const createNewScript = useWorkspaceStore((s) => s.createNewScript);
  const addIndicatorToActive = useWorkspaceStore((s) => s.addIndicatorToActive);
  const syncPaperAccount = useWorkspaceStore((s) => s.syncPaperAccount);
  const setReplayState = useWorkspaceStore((s) => s.setReplayState);
  const pushToast = useWorkspaceStore((s) => s.pushToast);

  const activeChart = charts.find((c) => c.id === activeChartId) ?? charts[0];
  const activeScript = scripts.find((s) => s.id === activeScriptId) ?? scripts[0];
  const markPrice = lastPrices[activeChart.symbol] ?? 0;

  const [diagnostics, setDiagnostics] = useState<ScriptDiagnostic[]>([]);
  const [scriptStatus, setScriptStatus] = useState<string>('');
  const [runningScript, setRunningScript] = useState(false);
  const [activeRange, setActiveRange] = useState<TimeRangePreset | null>(null);
  const timezoneOffsetHours = appearance.timezoneOffsetHours ?? 8;
  const [clockText, setClockText] = useState<string>(() => formatTzClock(timezoneOffsetHours));
  const gutterRef = useRef<HTMLDivElement | null>(null);

  // Paper trading form state
  const [orderSide, setOrderSide] = useState<OrderSide>('buy');
  const [orderType, setOrderType] = useState<OrderType>('market');
  const [qty, setQty] = useState('0.5');
  const [limitPrice, setLimitPrice] = useState('');
  const [tpPrice, setTpPrice] = useState('');
  const [slPrice, setSlPrice] = useState('');
  const [paperTab, setPaperTab] = useState<'positions' | 'orders' | 'history'>('positions');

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

  const handlePlaceOrder = () => {
    const q = Number(qty);
    if (!Number.isFinite(q) || q <= 0 || markPrice <= 0) return;
    const px = limitPrice ? Number(limitPrice) : markPrice;
    const tp = tpPrice ? Number(tpPrice) : undefined;
    const sl = slPrice ? Number(slPrice) : undefined;

    paperEngine.placeOrder(
      {
        symbol: activeChart.symbol,
        side: orderSide,
        type: orderType,
        quantity: q,
        price: orderType === 'limit' ? px : undefined,
        stopPrice: orderType === 'stop' ? px : undefined,
        takeProfit: tp,
        stopLoss: sl,
      },
      markPrice,
    );
    syncPaperAccount();
    pushToast(
      t(locale, 'paper.title'),
      `${orderSide === 'buy' ? '买入' : '卖出'} ${q} ${activeChart.symbol}`,
      'trade',
    );
  };

  const handleRangePreset = (preset: TimeRangePreset) => {
    setActiveRange(preset);
    chartInstanceRegistry.get(activeChart.id)?.applyTimeRangePreset(preset);
  };

  const startResize = (e: React.MouseEvent) => {
    const startY = e.clientY;
    const startH = bottomHeight;
    const onMove = (ev: MouseEvent) => {
      setBottomHeight(startH + (startY - ev.clientY));
    };
    const onUp = () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  };

  const positions = Object.values(paperAccount.positions);
  const openOrders = paperAccount.orders.filter((o) => o.status === 'open');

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

      {/* Expanded Bottom Drawer */}
      {bottomTab !== null && (
        <div
          className="tv-animate-drawer-up relative flex flex-col shrink-0"
          style={{
            height: `${bottomHeight}px`,
            backgroundColor: 'var(--tv-surface)',
            borderTop: '1px solid var(--tv-border)',
          }}
        >
          {/* Top resize handle */}
          <div
            onMouseDown={startResize}
            className="absolute top-0 left-0 w-full h-1.5 cursor-row-resize hover:bg-[var(--tv-accent)] z-10"
          />

          {/* Pine-Lite Script Editor */}
          {bottomTab === 'pine' && activeScript && (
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

          {/* Paper Trading Terminal */}
          {bottomTab === 'trading' && (
            <div className="flex-1 flex flex-col min-h-0">
              <div
                className="h-11 px-3.5 flex items-center justify-between shrink-0"
                style={{ borderBottom: '1px solid var(--tv-border)' }}
              >
                <div className="flex items-center gap-5 text-[13px] tabular-nums">
                  <span className="font-semibold text-[14px]">{t(locale, 'paper.title')}</span>
                  <span>
                    {t(locale, 'paper.balance')}:{' '}
                    <strong>
                      ${paperAccount.balance.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                    </strong>
                  </span>
                  <span>
                    {t(locale, 'paper.equity')}:{' '}
                    <strong>
                      ${paperAccount.equity.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                    </strong>
                  </span>
                  <span>
                    {t(locale, 'paper.unrealized')}:{' '}
                    <strong
                      style={{
                        color:
                          paperAccount.unrealizedPnl >= 0 ? 'var(--tv-up)' : 'var(--tv-down)',
                      }}
                    >
                      {paperAccount.unrealizedPnl >= 0 ? '+' : ''}
                      ${paperAccount.unrealizedPnl.toFixed(2)}
                    </strong>
                  </span>
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      paperEngine.reset(100_000);
                      syncPaperAccount();
                    }}
                    className="tv-btn h-7 text-[12px]"
                  >
                    {t(locale, 'paper.reset')}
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
                {/* Order Ticket */}
                <div
                  className="w-80 shrink-0 p-3.5 flex flex-col gap-2.5 overflow-y-auto"
                  style={{ borderRight: '1px solid var(--tv-border)' }}
                >
                  <div className="grid grid-cols-2 gap-1.5">
                    <button
                      type="button"
                      onClick={() => setOrderSide('buy')}
                      className="h-9 rounded border-0 font-semibold text-[13px] cursor-pointer text-white"
                      style={{
                        backgroundColor:
                          orderSide === 'buy' ? 'var(--tv-up)' : 'var(--tv-hover)',
                        color: orderSide === 'buy' ? '#FFFFFF' : 'var(--tv-text-sec)',
                      }}
                    >
                      {t(locale, 'paper.buyLong')}
                    </button>
                    <button
                      type="button"
                      onClick={() => setOrderSide('sell')}
                      className="h-9 rounded border-0 font-semibold text-[13px] cursor-pointer text-white"
                      style={{
                        backgroundColor:
                          orderSide === 'sell' ? 'var(--tv-down)' : 'var(--tv-hover)',
                        color: orderSide === 'sell' ? '#FFFFFF' : 'var(--tv-text-sec)',
                      }}
                    >
                      {t(locale, 'paper.sellShort')}
                    </button>
                  </div>

                  <div className="grid grid-cols-3 gap-1.5">
                    {(['market', 'limit', 'stop'] as OrderType[]).map((tp) => (
                      <button
                        key={tp}
                        type="button"
                        onClick={() => setOrderType(tp)}
                        className={`tv-btn h-8 text-[12.5px] ${
                          orderType === tp ? 'is-active' : ''
                        }`}
                      >
                        {t(locale, `paper.${tp}`)}
                      </button>
                    ))}
                  </div>

                  <div className="grid grid-cols-2 gap-2 text-[12px]">
                    <label className="flex flex-col gap-1">
                      <span style={{ color: 'var(--tv-text-sec)' }}>
                        {t(locale, 'paper.qty')} ({activeChart.symbol})
                      </span>
                      <input
                        value={qty}
                        onChange={(e) => setQty(e.target.value)}
                        className="tv-input h-8 text-[13px] tabular-nums"
                      />
                    </label>
                    <label className="flex flex-col gap-1">
                      <span style={{ color: 'var(--tv-text-sec)' }}>
                        {orderType === 'market'
                          ? t(locale, 'paper.marketPrice')
                          : t(locale, 'paper.triggerPrice')}
                      </span>
                      <input
                        disabled={orderType === 'market'}
                        value={orderType === 'market' ? markPrice.toFixed(2) : limitPrice}
                        onChange={(e) => setLimitPrice(e.target.value)}
                        placeholder={markPrice.toFixed(2)}
                        className="tv-input h-8 text-[13px] tabular-nums"
                      />
                    </label>
                  </div>

                  <div className="grid grid-cols-2 gap-2 text-[12px]">
                    <label className="flex flex-col gap-1">
                      <span style={{ color: 'var(--tv-text-sec)' }}>{t(locale, 'paper.tp')}</span>
                      <input
                        value={tpPrice}
                        onChange={(e) => setTpPrice(e.target.value)}
                        placeholder={t(locale, 'paper.optional')}
                        className="tv-input h-8 text-[13px] tabular-nums"
                      />
                    </label>
                    <label className="flex flex-col gap-1">
                      <span style={{ color: 'var(--tv-text-sec)' }}>{t(locale, 'paper.sl')}</span>
                      <input
                        value={slPrice}
                        onChange={(e) => setSlPrice(e.target.value)}
                        placeholder={t(locale, 'paper.optional')}
                        className="tv-input h-8 text-[13px] tabular-nums"
                      />
                    </label>
                  </div>

                  <button
                    type="button"
                    onClick={handlePlaceOrder}
                    className="h-9 rounded border-0 font-semibold text-[13px] text-white cursor-pointer mt-auto"
                    style={{
                      backgroundColor:
                        orderSide === 'buy' ? 'var(--tv-up)' : 'var(--tv-down)',
                    }}
                  >
                    {t(locale, orderSide === 'buy' ? 'paper.placeBuy' : 'paper.placeSell')}
                  </button>
                </div>

                {/* Positions / Orders / History */}
                <div className="flex-1 flex flex-col min-w-0">
                  <div
                    className="h-10 px-3 flex items-center gap-1.5"
                    style={{ borderBottom: '1px solid var(--tv-border)' }}
                  >
                    {(
                      [
                        { id: 'positions', label: `${t(locale, 'paper.tabPositions')} (${positions.length})` },
                        { id: 'orders', label: `${t(locale, 'paper.tabOrders')} (${openOrders.length})` },
                        { id: 'history', label: `${t(locale, 'paper.tabHistory')} (${paperAccount.trades.length})` },
                      ] as const
                    ).map((tb) => (
                      <button
                        key={tb.id}
                        type="button"
                        onClick={() => setPaperTab(tb.id)}
                        className={`tv-btn h-7 text-[12.5px] ${
                          paperTab === tb.id ? 'is-active' : ''
                        }`}
                      >
                        {tb.label}
                      </button>
                    ))}
                  </div>

                  <div className="flex-1 overflow-auto p-3 text-[13px] tabular-nums">
                    {paperTab === 'positions' &&
                      (positions.length === 0 ? (
                        <div className="py-6 text-center text-[13px]" style={{ color: 'var(--tv-text-sec)' }}>
                          {t(locale, 'paper.noPositions')}
                        </div>
                      ) : (
                        <table className="w-full text-left border-collapse">
                          <thead>
                            <tr style={{ color: 'var(--tv-text-sec)' }}>
                              <th className="py-2">{t(locale, 'paper.colSymbol')}</th>
                              <th>{t(locale, 'paper.colSide')}</th>
                              <th>{t(locale, 'paper.colQty')}</th>
                              <th>{t(locale, 'paper.colEntry')}</th>
                              <th>{t(locale, 'paper.colMark')}</th>
                              <th>{t(locale, 'paper.colPnl')}</th>
                              <th></th>
                            </tr>
                          </thead>
                          <tbody>
                            {positions.map((pos) => (
                              <tr key={pos.symbol} style={{ borderTop: '1px solid var(--tv-border)' }}>
                                <td className="py-2.5 font-semibold">{pos.symbol}</td>
                                <td
                                  style={{
                                    color: pos.side === 'long' ? 'var(--tv-up)' : 'var(--tv-down)',
                                  }}
                                >
                                  {pos.side.toUpperCase()}
                                </td>
                                <td>{pos.quantity}</td>
                                <td>{pos.entryPrice.toFixed(2)}</td>
                                <td>{pos.markPrice.toFixed(2)}</td>
                                <td
                                  style={{
                                    color:
                                      pos.unrealizedPnl >= 0 ? 'var(--tv-up)' : 'var(--tv-down)',
                                  }}
                                >
                                  {pos.unrealizedPnl >= 0 ? '+' : ''}
                                  {pos.unrealizedPnl.toFixed(2)} ({pos.unrealizedPnlPercent.toFixed(2)}%)
                                </td>
                                <td className="text-right">
                                  <button
                                    type="button"
                                    onClick={() => {
                                      paperEngine.closePosition(
                                        pos.symbol,
                                        lastPrices[pos.symbol] ?? pos.markPrice,
                                      );
                                      syncPaperAccount();
                                    }}
                                    className="tv-btn h-7 px-2.5 text-[12px]"
                                    style={{ color: 'var(--tv-down)' }}
                                  >
                                    {t(locale, 'paper.closePos')}
                                  </button>
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      ))}

                    {paperTab === 'orders' &&
                      (openOrders.length === 0 ? (
                        <div className="py-6 text-center text-[13px]" style={{ color: 'var(--tv-text-sec)' }}>
                          {t(locale, 'paper.noOrders')}
                        </div>
                      ) : (
                        <table className="w-full text-left border-collapse">
                          <thead>
                            <tr style={{ color: 'var(--tv-text-sec)' }}>
                              <th className="py-2">{t(locale, 'paper.colSymbol')}</th>
                              <th>{t(locale, 'paper.colType')}</th>
                              <th>{t(locale, 'paper.colSide')}</th>
                              <th>{t(locale, 'paper.colQty')}</th>
                              <th>{t(locale, 'paper.colPrice')}</th>
                              <th></th>
                            </tr>
                          </thead>
                          <tbody>
                            {openOrders.map((ord) => (
                              <tr key={ord.id} style={{ borderTop: '1px solid var(--tv-border)' }}>
                                <td className="py-2.5 font-semibold">{ord.symbol}</td>
                                <td className="uppercase">{ord.type}</td>
                                <td
                                  style={{
                                    color: ord.side === 'buy' ? 'var(--tv-up)' : 'var(--tv-down)',
                                  }}
                                >
                                  {ord.side.toUpperCase()}
                                </td>
                                <td>{ord.quantity}</td>
                                <td>{(ord.price ?? ord.stopPrice ?? 0).toFixed(2)}</td>
                                <td className="text-right">
                                  <button
                                    type="button"
                                    onClick={() => {
                                      paperEngine.cancelOrder(ord.id);
                                      syncPaperAccount();
                                    }}
                                    className="tv-btn h-7 px-2.5 text-[12px]"
                                  >
                                    {t(locale, 'paper.cancelOrder')}
                                  </button>
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      ))}

                    {paperTab === 'history' &&
                      (paperAccount.trades.length === 0 ? (
                        <div className="py-6 text-center text-[13px]" style={{ color: 'var(--tv-text-sec)' }}>
                          {t(locale, 'paper.noTrades')}
                        </div>
                      ) : (
                        <table className="w-full text-left border-collapse">
                          <thead>
                            <tr style={{ color: 'var(--tv-text-sec)' }}>
                              <th className="py-2">{t(locale, 'paper.colTime')}</th>
                              <th>{t(locale, 'paper.colSymbol')}</th>
                              <th>{t(locale, 'paper.colSide')}</th>
                              <th>{t(locale, 'paper.colQty')}</th>
                              <th>{t(locale, 'paper.colPrice')}</th>
                              <th>{t(locale, 'paper.colRealized')}</th>
                            </tr>
                          </thead>
                          <tbody>
                            {paperAccount.trades.slice(0, 50).map((tr) => (
                              <tr key={tr.id} style={{ borderTop: '1px solid var(--tv-border)' }}>
                                <td className="py-2.5" style={{ color: 'var(--tv-text-sec)' }}>
                                  {new Date(tr.timestamp).toLocaleTimeString()}
                                </td>
                                <td className="font-semibold">{tr.symbol}</td>
                                <td
                                  style={{
                                    color: tr.side === 'buy' ? 'var(--tv-up)' : 'var(--tv-down)',
                                  }}
                                >
                                  {tr.side.toUpperCase()}
                                </td>
                                <td>{tr.quantity}</td>
                                <td>{tr.price.toFixed(2)}</td>
                                <td
                                  style={{
                                    color:
                                      tr.realizedPnl >= 0 ? 'var(--tv-up)' : 'var(--tv-down)',
                                  }}
                                >
                                  {tr.realizedPnl >= 0 ? '+' : ''}
                                  {tr.realizedPnl.toFixed(2)}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      ))}
                  </div>
                </div>
              </div>
            </div>
          )}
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
            {t(locale, 'bottom.equity')}:{' '}
            <span style={{ color: 'var(--tv-text)' }}>
              ${paperAccount.equity.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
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
