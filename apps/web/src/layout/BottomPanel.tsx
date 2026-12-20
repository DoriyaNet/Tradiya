import { useEffect, useRef, useState } from 'react';
import { runScriptInWorker } from '@tradiya/script-engine';
import {
  intervalToSeconds,
  type MarginMode,
  type OrderSide,
  type OrderType,
  type ScriptDiagnostic,
  type TimeRangePreset,
  type TradingMarketType,
} from '@tradiya/shared';
import { getExchangeBrokerMeta } from '@tradiya/exchange-trading';
import {
  chartInstanceRegistry,
  paperEngine,
  replayProxy,
  useWorkspaceStore,
} from '../stores/workspaceStore';
import { TIME_RANGE_PRESETS, t } from '../i18n/translations';
import { CustomSelect } from '../components/CustomSelect';
import {
  OrderConfirmModal,
  type PendingOrderConfirm,
} from '../components/OrderConfirmModal';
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
  const activeTradingMarketType = useWorkspaceStore((s) => s.activeTradingMarketType);
  const exchangeSnapshots = useWorkspaceStore((s) => s.exchangeSnapshots);
  const exchangeSyncing = useWorkspaceStore((s) => s.exchangeSyncing);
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
  const setExchangeModalOpen = useWorkspaceStore((s) => s.setExchangeModalOpen);
  const setActiveTradingAccountId = useWorkspaceStore((s) => s.setActiveTradingAccountId);
  const setActiveTradingMarketType = useWorkspaceStore((s) => s.setActiveTradingMarketType);
  const refreshActiveExchangeSnapshot = useWorkspaceStore((s) => s.refreshActiveExchangeSnapshot);
  const placeExchangeOrder = useWorkspaceStore((s) => s.placeExchangeOrder);
  const cancelExchangeOrder = useWorkspaceStore((s) => s.cancelExchangeOrder);
  const cancelAllExchangeOrders = useWorkspaceStore((s) => s.cancelAllExchangeOrders);
  const closeExchangePosition = useWorkspaceStore((s) => s.closeExchangePosition);
  const setExchangeLeverage = useWorkspaceStore((s) => s.setExchangeLeverage);
  const openSettingsAtTab = useWorkspaceStore((s) => s.openSettingsAtTab);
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

  // Trading form state
  const [orderSide, setOrderSide] = useState<OrderSide>('buy');
  const [orderType, setOrderType] = useState<OrderType>('market');
  const [qty, setQty] = useState('0.1');
  const [limitPrice, setLimitPrice] = useState('');
  const [tpPrice, setTpPrice] = useState('');
  const [slPrice, setSlPrice] = useState('');
  const [marginMode, setMarginMode] = useState<MarginMode>('cross');
  const [leverage, setLeverage] = useState<number>(5);
  const [reduceOnly, setReduceOnly] = useState(false);
  const [paperTab, setPaperTab] = useState<'positions' | 'orders' | 'balances' | 'history'>('positions');
  const [pendingConfirm, setPendingConfirm] = useState<PendingOrderConfirm | null>(null);
  const [submittingOrder, setSubmittingOrder] = useState(false);

  const activeExchangeAccount =
    activeTradingAccountId !== 'paper'
      ? exchangeAccounts.find((a) => a.id === activeTradingAccountId) ?? null
      : null;
  const isExchangeMode = activeExchangeAccount !== null;
  const activeExchangeSnapshot = activeExchangeAccount
    ? exchangeSnapshots[activeExchangeAccount.id] ?? null
    : null;

  // Poll active exchange snapshot while Trading tab is open
  useEffect(() => {
    if (bottomTab !== 'trading' || !activeExchangeAccount) return;
    void refreshActiveExchangeSnapshot(activeExchangeAccount.id);
    const timer = window.setInterval(() => {
      void refreshActiveExchangeSnapshot(activeExchangeAccount.id);
    }, 8000);
    return () => window.clearInterval(timer);
  }, [bottomTab, activeExchangeAccount, activeTradingMarketType, refreshActiveExchangeSnapshot]);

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

  const executeExchangeOrder = async (req: PendingOrderConfirm['request']) => {
    setSubmittingOrder(true);
    try {
      await placeExchangeOrder(req);
      pushToast(
        t(locale, 'exchange.orderSubmitted'),
        `${req.side === 'buy' ? (locale === 'zh-CN' ? '买入' : 'Buy') : locale === 'zh-CN' ? '卖出' : 'Sell'} ${req.quantity} ${req.symbol}`,
        'trade',
      );
      setPendingConfirm(null);
    } catch (err) {
      pushToast(
        t(locale, 'exchange.orderFailed'),
        err instanceof Error ? err.message : String(err),
        'alert',
      );
    } finally {
      setSubmittingOrder(false);
    }
  };

  const handlePlaceOrder = () => {
    const q = Number(qty);
    if (!Number.isFinite(q) || q <= 0 || markPrice <= 0) return;
    const px = limitPrice ? Number(limitPrice) : markPrice;
    const tp = tpPrice ? Number(tpPrice) : undefined;
    const sl = slPrice ? Number(slPrice) : undefined;

    if (activeExchangeAccount) {
      const request = {
        symbol: activeChart.symbol,
        marketType: activeTradingMarketType,
        side: orderSide,
        type: orderType,
        quantity: q,
        price: orderType === 'limit' ? px : undefined,
        stopPrice: orderType === 'stop' ? px : undefined,
        reduceOnly: activeTradingMarketType === 'futures' ? reduceOnly : undefined,
        marginMode: activeTradingMarketType === 'futures' ? marginMode : undefined,
        leverage: activeTradingMarketType === 'futures' ? leverage : undefined,
        takeProfit: tp,
        stopLoss: sl,
      };
      if (activeExchangeAccount.confirmOrders !== false) {
        setPendingConfirm({
          account: activeExchangeAccount,
          request,
          referencePrice: markPrice,
        });
      } else {
        void executeExchangeOrder(request);
      }
      return;
    }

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

  const handlePercentQty = (pct: number) => {
    const avail = isExchangeMode
      ? (activeExchangeSnapshot?.availableBalance ?? 0)
      : paperAccount.balance;
    const refPx = orderType === 'limit' && Number(limitPrice) > 0 ? Number(limitPrice) : markPrice;
    if (avail <= 0 || refPx <= 0) return;
    const lev = isExchangeMode && activeTradingMarketType === 'futures' ? leverage : 1;
    const rawQty = (avail * pct * lev) / refPx;
    if (rawQty > 0 && Number.isFinite(rawQty)) {
      const decimals = refPx >= 1000 ? 4 : refPx >= 10 ? 2 : 0;
      setQty(rawQty.toFixed(decimals));
    }
  };

  const handleLeverageChange = async (nextLev: number) => {
    setLeverage(nextLev);
    if (isExchangeMode && activeTradingMarketType === 'futures') {
      try {
        await setExchangeLeverage({
          symbol: activeChart.symbol,
          leverage: nextLev,
          marginMode,
        });
      } catch (err) {
        pushToast(
          t(locale, 'exchange.orderFailed'),
          err instanceof Error ? err.message : String(err),
          'alert',
        );
      }
    }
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
  const displayBalance = isExchangeMode
    ? (activeExchangeSnapshot?.availableBalance ?? 0)
    : paperAccount.balance;
  const displayEquity = isExchangeMode
    ? (activeExchangeSnapshot?.totalEquity ?? 0)
    : paperAccount.equity;
  const displayUnrealized = isExchangeMode
    ? (activeExchangeSnapshot?.unrealizedPnl ?? 0)
    : paperAccount.unrealizedPnl;
  const displayPositionsCount = isExchangeMode
    ? (activeExchangeSnapshot?.positions.length ?? 0)
    : positions.length;
  const displayOrdersCount = isExchangeMode
    ? (activeExchangeSnapshot?.openOrders.length ?? 0)
    : openOrders.length;
  const displayTradesCount = isExchangeMode
    ? (activeExchangeSnapshot?.recentTrades.length ?? 0)
    : paperAccount.trades.length;
  const displayBalancesCount = activeExchangeSnapshot?.balances.length ?? 0;
  const estNotional =
    (Number(qty) || 0) *
    (orderType === 'limit' && Number(limitPrice) > 0 ? Number(limitPrice) : markPrice);
  const accountOptions = [
    { value: 'paper', label: t(locale, 'exchange.paperAccount') },
    ...exchangeAccounts.map((a) => ({
      value: a.id,
      label: `${getExchangeBrokerMeta(a.exchange).name} · ${a.label}${a.testnet ? ' (Testnet)' : ''}`,
    })),
  ];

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

          {/* Trading Terminal (Paper + Live/Testnet Exchanges) */}
          {bottomTab === 'trading' && (
            <div className="flex-1 flex flex-col min-h-0">
              <div
                className="h-11 px-3.5 flex items-center justify-between shrink-0 gap-3 overflow-x-auto no-scrollbar"
                style={{ borderBottom: '1px solid var(--tv-border)' }}
              >
                <div className="flex items-center gap-3 text-[12.5px] tabular-nums min-w-0">
                  <CustomSelect<string>
                    size="sm"
                    value={activeExchangeAccount ? activeExchangeAccount.id : 'paper'}
                    onChange={(id) => setActiveTradingAccountId(id)}
                    className="min-w-[165px] max-w-[260px]"
                    ariaLabel="Trading account"
                    options={accountOptions}
                  />

                  {isExchangeMode && activeExchangeAccount && (
                    <>
                      <CustomSelect<TradingMarketType>
                        size="sm"
                        value={activeTradingMarketType}
                        onChange={setActiveTradingMarketType}
                        className="min-w-[90px]"
                        ariaLabel="Market type"
                        options={[
                          { value: 'futures', label: locale === 'zh-CN' ? '永续合约' : 'Futures' },
                          { value: 'spot', label: locale === 'zh-CN' ? '现货' : 'Spot' },
                        ]}
                      />
                      <span
                        className="text-[10.5px] font-semibold px-1.5 py-0.5 rounded shrink-0"
                        style={{
                          backgroundColor: activeExchangeAccount.testnet
                            ? 'rgba(41, 98, 255, 0.14)'
                            : 'rgba(242, 54, 69, 0.16)',
                          color: activeExchangeAccount.testnet
                            ? 'var(--tv-accent)'
                            : 'var(--tv-down)',
                        }}
                      >
                        {activeExchangeAccount.testnet ? 'TESTNET' : 'LIVE'}
                      </span>
                    </>
                  )}

                  <span className="shrink-0">
                    {t(locale, 'paper.balance')}:{' '}
                    <strong>
                      ${displayBalance.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                    </strong>
                  </span>
                  <span className="shrink-0">
                    {t(locale, 'paper.equity')}:{' '}
                    <strong>
                      ${displayEquity.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                    </strong>
                  </span>
                  <span className="shrink-0">
                    {t(locale, 'paper.unrealized')}:{' '}
                    <strong
                      style={{
                        color: displayUnrealized >= 0 ? 'var(--tv-up)' : 'var(--tv-down)',
                      }}
                    >
                      {displayUnrealized >= 0 ? '+' : ''}
                      ${displayUnrealized.toFixed(2)}
                    </strong>
                  </span>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  {isExchangeMode ? (
                    <button
                      type="button"
                      disabled={exchangeSyncing}
                      onClick={() => void refreshActiveExchangeSnapshot()}
                      className="tv-btn h-7 text-[12px]"
                    >
                      {exchangeSyncing ? t(locale, 'exchange.syncing') : t(locale, 'exchange.refresh')}
                    </button>
                  ) : (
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
                  )}
                  <button
                    type="button"
                    onClick={() => setExchangeModalOpen(true)}
                    className="tv-btn h-7 text-[12px] font-medium"
                    style={{
                      backgroundColor: 'var(--tv-accent-soft)',
                      border: '1px solid var(--tv-accent)',
                      color: 'var(--tv-accent)',
                    }}
                  >
                    {t(locale, 'exchange.manageApi')}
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

              {isExchangeMode && activeExchangeSnapshot?.error && (
                <div
                  className="px-3.5 py-1.5 text-[12px] flex items-center justify-between gap-3 shrink-0"
                  style={{
                    backgroundColor: 'rgba(242, 54, 69, 0.1)',
                    borderBottom: '1px solid rgba(242, 54, 69, 0.35)',
                    color: 'var(--tv-down)',
                  }}
                >
                  <span className="truncate">
                    {t(locale, 'exchange.syncError')}: {activeExchangeSnapshot.error}
                  </span>
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => setExchangeModalOpen(true)}
                      className="tv-btn h-6 px-2 text-[11px]"
                    >
                      {t(locale, 'exchange.manageApi')}
                    </button>
                    <button
                      type="button"
                      onClick={() => openSettingsAtTab('engine')}
                      className="tv-btn h-6 px-2 text-[11px]"
                    >
                      {t(locale, 'exchange.openProxySettings')}
                    </button>
                  </div>
                </div>
              )}

              <div className="flex-1 flex min-h-0">
                {/* Order Ticket */}
                <div
                  className="w-80 shrink-0 p-3 flex flex-col gap-2 overflow-y-auto"
                  style={{ borderRight: '1px solid var(--tv-border)' }}
                >
                  {isExchangeMode && activeTradingMarketType === 'futures' && (
                    <div className="flex items-center justify-between gap-2">
                      <div className="grid grid-cols-2 gap-1 flex-1">
                        <button
                          type="button"
                          onClick={() => setMarginMode('cross')}
                          className={`tv-btn h-7 text-[11.5px] justify-center ${
                            marginMode === 'cross' ? 'is-active' : ''
                          }`}
                        >
                          {t(locale, 'exchange.marginCross')}
                        </button>
                        <button
                          type="button"
                          onClick={() => setMarginMode('isolated')}
                          className={`tv-btn h-7 text-[11.5px] justify-center ${
                            marginMode === 'isolated' ? 'is-active' : ''
                          }`}
                        >
                          {t(locale, 'exchange.marginIsolated')}
                        </button>
                      </div>
                      <CustomSelect<number>
                        size="sm"
                        value={leverage}
                        onChange={(lev) => void handleLeverageChange(lev)}
                        className="w-[74px] tabular-nums"
                        ariaLabel={t(locale, 'exchange.leverage')}
                        options={[1, 2, 3, 5, 10, 20, 25, 50].map((v) => ({
                          value: v,
                          label: `${v}x`,
                        }))}
                      />
                    </div>
                  )}

                  <div className="grid grid-cols-2 gap-1.5">
                    <button
                      type="button"
                      onClick={() => setOrderSide('buy')}
                      className="h-8 rounded border-0 font-semibold text-[12.5px] cursor-pointer text-white"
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
                      className="h-8 rounded border-0 font-semibold text-[12.5px] cursor-pointer text-white"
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
                        className={`tv-btn h-7 text-[12px] justify-center ${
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
                        className="tv-input h-8 text-[12.5px] tabular-nums"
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
                        className="tv-input h-8 text-[12.5px] tabular-nums"
                      />
                    </label>
                  </div>

                  {/* Quick % size buttons */}
                  <div className="grid grid-cols-4 gap-1">
                    {[0.25, 0.5, 0.75, 1].map((pct) => (
                      <button
                        key={pct}
                        type="button"
                        onClick={() => handlePercentQty(pct)}
                        className="tv-btn h-6 text-[11px] justify-center tabular-nums"
                      >
                        {Math.round(pct * 100)}%
                      </button>
                    ))}
                  </div>

                  <div className="grid grid-cols-2 gap-2 text-[12px]">
                    <label className="flex flex-col gap-1">
                      <span style={{ color: 'var(--tv-text-sec)' }}>{t(locale, 'paper.tp')}</span>
                      <input
                        value={tpPrice}
                        onChange={(e) => setTpPrice(e.target.value)}
                        placeholder={t(locale, 'paper.optional')}
                        className="tv-input h-8 text-[12.5px] tabular-nums"
                      />
                    </label>
                    <label className="flex flex-col gap-1">
                      <span style={{ color: 'var(--tv-text-sec)' }}>{t(locale, 'paper.sl')}</span>
                      <input
                        value={slPrice}
                        onChange={(e) => setSlPrice(e.target.value)}
                        placeholder={t(locale, 'paper.optional')}
                        className="tv-input h-8 text-[12.5px] tabular-nums"
                      />
                    </label>
                  </div>

                  <div className="flex items-center justify-between text-[11.5px] tabular-nums" style={{ color: 'var(--tv-text-sec)' }}>
                    {isExchangeMode && activeTradingMarketType === 'futures' ? (
                      <label className="inline-flex items-center gap-1.5 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={reduceOnly}
                          onChange={(e) => setReduceOnly(e.target.checked)}
                          className="w-3.5 h-3.5 accent-[#2962FF] cursor-pointer"
                        />
                        <span>{t(locale, 'exchange.reduceOnly')}</span>
                      </label>
                    ) : (
                      <span />
                    )}
                    <span>
                      {t(locale, 'exchange.estNotional')}:{' '}
                      <strong style={{ color: 'var(--tv-text)' }}>
                        ${estNotional.toLocaleString('en-US', { maximumFractionDigits: 1 })}
                      </strong>
                    </span>
                  </div>

                  <button
                    type="button"
                    disabled={submittingOrder}
                    onClick={handlePlaceOrder}
                    className="h-9 rounded border-0 font-semibold text-[13px] text-white cursor-pointer mt-auto disabled:opacity-50"
                    style={{
                      backgroundColor:
                        orderSide === 'buy' ? 'var(--tv-up)' : 'var(--tv-down)',
                    }}
                  >
                    {submittingOrder
                      ? '...'
                      : t(locale, orderSide === 'buy' ? 'paper.placeBuy' : 'paper.placeSell')}
                  </button>
                </div>

                {/* Positions / Orders / Balances / History */}
                <div className="flex-1 flex flex-col min-w-0">
                  <div
                    className="h-10 px-3 flex items-center justify-between gap-2"
                    style={{ borderBottom: '1px solid var(--tv-border)' }}
                  >
                    <div className="flex items-center gap-1.5">
                      {(
                        [
                          { id: 'positions', label: `${t(locale, 'paper.tabPositions')} (${displayPositionsCount})` },
                          { id: 'orders', label: `${t(locale, 'paper.tabOrders')} (${displayOrdersCount})` },
                          ...(isExchangeMode
                            ? [{ id: 'balances' as const, label: `${t(locale, 'exchange.tabBalances')} (${displayBalancesCount})` }]
                            : []),
                          { id: 'history', label: `${t(locale, 'paper.tabHistory')} (${displayTradesCount})` },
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

                    {isExchangeMode &&
                      paperTab === 'orders' &&
                      (activeExchangeSnapshot?.openOrders.length ?? 0) > 0 && (
                        <button
                          type="button"
                          onClick={() => {
                            void cancelAllExchangeOrders({
                              marketType: activeTradingMarketType,
                              symbol: activeExchangeAccount?.exchange === 'binance' ? activeChart.symbol : undefined,
                            })
                              .then(() =>
                                pushToast(
                                  t(locale, 'exchange.cancelSubmitted'),
                                  t(locale, 'exchange.cancelAll'),
                                  'info',
                                ),
                              )
                              .catch((err) =>
                                pushToast(
                                  t(locale, 'exchange.orderFailed'),
                                  err instanceof Error ? err.message : String(err),
                                  'alert',
                                ),
                              );
                          }}
                          className="tv-btn h-7 px-2.5 text-[11.5px]"
                          style={{ color: 'var(--tv-down)' }}
                        >
                          {t(locale, 'exchange.cancelAll')}
                        </button>
                      )}
                  </div>

                  <div className="flex-1 overflow-auto p-3 text-[12.5px] tabular-nums">
                    {paperTab === 'positions' &&
                      (isExchangeMode ? (
                        (activeExchangeSnapshot?.positions.length ?? 0) === 0 ? (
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
                                <th>{t(locale, 'exchange.colLiq')}</th>
                                <th>{t(locale, 'paper.colPnl')}</th>
                                <th></th>
                              </tr>
                            </thead>
                            <tbody>
                              {(activeExchangeSnapshot?.positions ?? []).map((pos) => (
                                <tr key={pos.id} style={{ borderTop: '1px solid var(--tv-border)' }}>
                                  <td className="py-2.5 font-semibold">
                                    {pos.symbol}
                                    {pos.leverage ? (
                                      <span className="ml-1.5 text-[10.5px] font-normal px-1 py-0.5 rounded" style={{ backgroundColor: 'var(--tv-hover)', color: 'var(--tv-text-sec)' }}>
                                        {pos.leverage}x
                                      </span>
                                    ) : null}
                                  </td>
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
                                  <td style={{ color: 'var(--tv-text-sec)' }}>
                                    {pos.liquidationPrice ? pos.liquidationPrice.toFixed(2) : '-'}
                                  </td>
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
                                        void closeExchangePosition(pos)
                                          .then(() =>
                                            pushToast(
                                              t(locale, 'exchange.closeSubmitted'),
                                              `${pos.symbol} (${pos.quantity})`,
                                              'trade',
                                            ),
                                          )
                                          .catch((err) =>
                                            pushToast(
                                              t(locale, 'exchange.orderFailed'),
                                              err instanceof Error ? err.message : String(err),
                                              'alert',
                                            ),
                                          );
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
                        )
                      ) : positions.length === 0 ? (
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
                      (isExchangeMode ? (
                        (activeExchangeSnapshot?.openOrders.length ?? 0) === 0 ? (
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
                              {(activeExchangeSnapshot?.openOrders ?? []).map((ord) => (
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
                                  <td>
                                    {ord.filledQuantity}/{ord.quantity}
                                  </td>
                                  <td>{(ord.price ?? ord.stopPrice ?? 0).toFixed(2)}</td>
                                  <td className="text-right">
                                    <button
                                      type="button"
                                      onClick={() => {
                                        void cancelExchangeOrder({
                                          symbol: ord.exchangeSymbol || ord.symbol,
                                          orderId: ord.id,
                                          marketType: ord.marketType,
                                        })
                                          .then(() =>
                                            pushToast(
                                              t(locale, 'exchange.cancelSubmitted'),
                                              ord.symbol,
                                              'info',
                                            ),
                                          )
                                          .catch((err) =>
                                            pushToast(
                                              t(locale, 'exchange.orderFailed'),
                                              err instanceof Error ? err.message : String(err),
                                              'alert',
                                            ),
                                          );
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
                        )
                      ) : openOrders.length === 0 ? (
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

                    {paperTab === 'balances' &&
                      isExchangeMode &&
                      ((activeExchangeSnapshot?.balances.length ?? 0) === 0 ? (
                        <div className="py-6 text-center text-[13px]" style={{ color: 'var(--tv-text-sec)' }}>
                          {t(locale, 'exchange.noBalances')}
                        </div>
                      ) : (
                        <table className="w-full text-left border-collapse">
                          <thead>
                            <tr style={{ color: 'var(--tv-text-sec)' }}>
                              <th className="py-2">{t(locale, 'exchange.colAsset')}</th>
                              <th>{t(locale, 'exchange.colFree')}</th>
                              <th>{t(locale, 'exchange.colLocked')}</th>
                              <th>{t(locale, 'exchange.colTotal')}</th>
                              <th>{t(locale, 'paper.colPnl')}</th>
                            </tr>
                          </thead>
                          <tbody>
                            {(activeExchangeSnapshot?.balances ?? []).map((b) => (
                              <tr key={b.asset} style={{ borderTop: '1px solid var(--tv-border)' }}>
                                <td className="py-2.5 font-semibold">{b.asset}</td>
                                <td>{b.free.toFixed(4)}</td>
                                <td>{b.locked.toFixed(4)}</td>
                                <td>{b.total.toFixed(4)}</td>
                                <td
                                  style={{
                                    color:
                                      (b.unrealizedPnl ?? 0) >= 0
                                        ? 'var(--tv-up)'
                                        : 'var(--tv-down)',
                                  }}
                                >
                                  {b.unrealizedPnl !== undefined
                                    ? `${b.unrealizedPnl >= 0 ? '+' : ''}${b.unrealizedPnl.toFixed(2)}`
                                    : '-'}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      ))}

                    {paperTab === 'history' &&
                      (isExchangeMode ? (
                        (activeExchangeSnapshot?.recentTrades.length ?? 0) === 0 ? (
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
                                <th>{t(locale, 'exchange.colFee')}</th>
                                <th>{t(locale, 'paper.colRealized')}</th>
                              </tr>
                            </thead>
                            <tbody>
                              {(activeExchangeSnapshot?.recentTrades ?? []).slice(0, 50).map((tr) => (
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
                                  <td style={{ color: 'var(--tv-text-sec)' }}>
                                    {tr.fee.toFixed(4)} {tr.feeAsset ?? ''}
                                  </td>
                                  <td
                                    style={{
                                      color:
                                        (tr.realizedPnl ?? 0) >= 0
                                          ? 'var(--tv-up)'
                                          : 'var(--tv-down)',
                                    }}
                                  >
                                    {tr.realizedPnl !== undefined
                                      ? `${tr.realizedPnl >= 0 ? '+' : ''}${tr.realizedPnl.toFixed(2)}`
                                      : '-'}
                                  </td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        )
                      ) : paperAccount.trades.length === 0 ? (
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

      <OrderConfirmModal
        pending={pendingConfirm}
        locale={locale}
        submitting={submittingOrder}
        onCancel={() => setPendingConfirm(null)}
        onConfirm={() => {
          if (pendingConfirm) {
            void executeExchangeOrder(pendingConfirm.request);
          }
        }}
      />
    </div>
  );
}
