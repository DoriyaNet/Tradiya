import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ChartEngine,
  type CrosshairMoveEvent,
} from '@tradiya/chart-engine';
import { runScriptInWorker } from '@tradiya/script-engine';
import type {
  Bar,
  ChartPaneWorkspaceState,
  DrawingObject,
  IndicatorConfig,
  PaneRectInfo,
} from '@tradiya/shared';
import {
  alertEngine,
  chartInstanceRegistry,
  hybridDatafeed,
  paperEngine,
  replayProxy,
  useWorkspaceStore,
} from '../stores/workspaceStore';
import { formatIntervalLabel, t } from '../i18n/translations';
import {
  IconChevronDown,
  IconChevronUp,
  IconClose,
  IconCopy,
  IconEye,
  IconEyeOff,
  IconGoRealtime,
  IconLock,
  IconSettings,
  IconUnlock,
} from '../components/Icons';
import { ChartContextMenu } from '../components/ChartContextMenu';

interface ChartViewProps {
  chart: ChartPaneWorkspaceState;
  isActive: boolean;
}

const DRAWING_COLORS = [
  '#2962FF',
  '#F23645',
  '#089981',
  '#FF9800',
  '#AB47BC',
  '#F4F6FA',
  '#5E6675',
];

function formatCompactPrice(v: number): string {
  if (!Number.isFinite(v)) return '-';
  if (Math.abs(v) >= 1000) {
    return v.toLocaleString('en-US', {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    });
  }
  if (Math.abs(v) >= 1) return v.toFixed(4);
  return v.toFixed(6);
}

function formatCompactVol(v: number): string {
  if (!Number.isFinite(v)) return '-';
  if (v >= 1_000_000_000) return `${(v / 1_000_000_000).toFixed(2)}B`;
  if (v >= 1_000_000) return `${(v / 1_000_000).toFixed(2)}M`;
  if (v >= 1_000) return `${(v / 1_000).toFixed(2)}K`;
  return v.toFixed(2);
}

function getIndicatorPaneId(ind: IndicatorConfig): string {
  if (ind.type === 'PINE_SCRIPT' && ind.scriptResult) {
    return ind.scriptResult.overlay ? 'main' : ind.paneId ?? `sub_${ind.id}`;
  }
  return ind.pane === 'main' ? 'main' : ind.paneId ?? `sub_${ind.id}`;
}

export function ChartView({ chart, isActive }: ChartViewProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const engineRef = useRef<ChartEngine | null>(null);
  const loadingMoreRef = useRef(false);
  const noMoreHistoryRef = useRef(false);
  const prevBarRef = useRef<Bar | null>(null);
  const syncingRangeRef = useRef(false);
  const lastBenchmarkHandledRef = useRef(0);

  const theme = useWorkspaceStore((s) => s.theme);
  const dataSource = useWorkspaceStore((s) => s.dataSource);
  const appearance = useWorkspaceStore((s) => s.appearance);
  const activeTool = useWorkspaceStore((s) => s.activeTool);
  const zoomBoxMode = useWorkspaceStore((s) => s.zoomBoxMode);
  const magnetMode = useWorkspaceStore((s) => s.magnetMode);
  const hideAllDrawings = useWorkspaceStore((s) => s.hideAllDrawings);
  const lockAllDrawings = useWorkspaceStore((s) => s.lockAllDrawings);
  const drawingsBySymbol = useWorkspaceStore((s) => s.drawingsBySymbol);
  const selectedDrawingId = useWorkspaceStore((s) => s.selectedDrawingId);
  const alerts = useWorkspaceStore((s) => s.alerts);
  const paperAccount = useWorkspaceStore((s) => s.paperAccount);
  const replayState = useWorkspaceStore((s) => s.replayState);
  const benchmarkNonce = useWorkspaceStore((s) => s.benchmarkNonce);

  const locale = appearance.locale;

  const setActiveChartId = useWorkspaceStore((s) => s.setActiveChartId);
  const setActiveTool = useWorkspaceStore((s) => s.setActiveTool);
  const setZoomBoxMode = useWorkspaceStore((s) => s.setZoomBoxMode);
  const setActiveCrosshairData = useWorkspaceStore((s) => s.setActiveCrosshairData);
  const setDrawingsForSymbol = useWorkspaceStore((s) => s.setDrawingsForSymbol);
  const setSelectedDrawingId = useWorkspaceStore((s) => s.setSelectedDrawingId);
  const updateChartState = useWorkspaceStore((s) => s.updateChartState);
  const toggleIndicatorVisibilityOnChart = useWorkspaceStore(
    (s) => s.toggleIndicatorVisibilityOnChart,
  );
  const removeIndicatorFromChart = useWorkspaceStore(
    (s) => s.removeIndicatorFromChart,
  );
  const setEditingIndicator = useWorkspaceStore((s) => s.setEditingIndicator);
  const setEditingDrawing = useWorkspaceStore((s) => s.setEditingDrawing);
  const setAlertModalOpen = useWorkspaceStore((s) => s.setAlertModalOpen);
  const setSettingsModalOpen = useWorkspaceStore((s) => s.setSettingsModalOpen);
  const setRenderMetrics = useWorkspaceStore((s) => s.setRenderMetrics);
  const pushAlertEvents = useWorkspaceStore((s) => s.pushAlertEvents);
  const syncPaperAccount = useWorkspaceStore((s) => s.syncPaperAccount);
  const updateLastPrice = useWorkspaceStore((s) => s.updateLastPrice);
  const pushToast = useWorkspaceStore((s) => s.pushToast);

  const [legendBar, setLegendBar] = useState<Bar | null>(null);
  const [legendInds, setLegendInds] = useState<
    Array<{
      id: string;
      name: string;
      values: Array<{ title: string; value: number | null; color: string }>;
    }>
  >([]);
  const [paneRects, setPaneRects] = useState<PaneRectInfo[]>([]);
  const [awayFromRealtime, setAwayFromRealtime] = useState(false);
  const [loading, setLoading] = useState(true);
  const [contextMenu, setContextMenu] = useState<{
    x: number;
    y: number;
    price: number | null;
    drawing: DrawingObject | null;
  } | null>(null);

  const symbolDrawings = useMemo(
    () => drawingsBySymbol[chart.symbol] ?? [],
    [drawingsBySymbol, chart.symbol],
  );

  const selectedDrawing: DrawingObject | null = useMemo(() => {
    if (!selectedDrawingId || !isActive) return null;
    return symbolDrawings.find((d) => d.id === selectedDrawingId) ?? null;
  }, [selectedDrawingId, isActive, symbolDrawings]);

  // Mount ChartEngine once per ChartView
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const engine = new ChartEngine(el, {
      theme,
      locale: appearance.locale,
      interval: chart.interval,
      chartStyle: chart.chartStyle,
      priceScaleMode: chart.priceScaleMode,
      priceAxisSide: appearance.priceAxisSide,
      showCountdown: appearance.showCountdown,
    });
    engineRef.current = engine;
    chartInstanceRegistry.set(chart.id, engine);

    engine.applyAppearanceSettings(appearance);

    engine.setCallbacks({
      onCrosshairMove: (ev: CrosshairMoveEvent) => {
        const displayBar =
          ev.bar ??
          (engine.store.length > 0 ? engine.store.getBar(engine.store.length - 1) : null);
        if (displayBar) {
          setLegendBar(displayBar);
        }
        const vals = engine.getIndicatorValuesAt(
          ev.index ?? Math.max(0, engine.store.length - 1),
        );
        const mappedVals = vals.map((v) => ({
          id: v.id,
          name: v.name,
          values: v.values,
        }));
        setLegendInds(mappedVals);

        const state = useWorkspaceStore.getState();
        if (state.activeChartId === chart.id) {
          const activeCfg = state.charts.find((c) => c.id === chart.id);
          setActiveCrosshairData({
            symbol: activeCfg?.symbol ?? chart.symbol,
            interval: activeCfg?.interval ?? chart.interval,
            time: ev.time ?? displayBar?.time ?? null,
            bar: displayBar,
            indicatorValues: mappedVals,
          });
        }

        if (state.sync.crosshair) {
          for (const [otherId, otherEngine] of chartInstanceRegistry.entries()) {
            if (otherId !== chart.id) {
              otherEngine.syncCrosshair(ev.time, ev.price);
            }
          }
        }
      },
      onVisibleRangeChange: (range) => {
        if (syncingRangeRef.current) return;
        const state = useWorkspaceStore.getState();
        if (state.sync.timeRange) {
          syncingRangeRef.current = true;
          for (const [otherId, otherEngine] of chartInstanceRegistry.entries()) {
            if (otherId !== chart.id) {
              otherEngine.syncVisibleRange(range.from, range.to);
            }
          }
          syncingRangeRef.current = false;
        }
      },
      onScrollStateChange: (away) => {
        setAwayFromRealtime(away);
      },
      onZoomBoxModeChange: (active) => {
        if (useWorkspaceStore.getState().activeChartId === chart.id) {
          setZoomBoxMode(active);
        }
      },
      onNeedMoreHistory: async (earliestTime) => {
        if (loadingMoreRef.current || noMoreHistoryRef.current || engineRef.current !== engine) return;
        loadingMoreRef.current = true;
        try {
          const feed = replayProxy.getState().active ? replayProxy : hybridDatafeed;
          const activeCfg = useWorkspaceStore
            .getState()
            .charts.find((c) => c.id === chart.id);
          const res = await feed.getHistory({
            symbol: activeCfg?.symbol ?? chart.symbol,
            interval: activeCfg?.interval ?? chart.interval,
            to: earliestTime - 1,
            limit: 500,
          });
          if (engineRef.current !== engine) return;
          if (res.bars.length > 0) {
            engine.prependBars(res.bars);
          }
          if (res.noMoreData || res.bars.length === 0) {
            noMoreHistoryRef.current = true;
          }
        } catch {
          // ignore lazy history failure
        } finally {
          loadingMoreRef.current = false;
        }
      },
      onDrawingsChange: (nextDrawings) => {
        const currentSym =
          useWorkspaceStore.getState().charts.find((c) => c.id === chart.id)?.symbol ??
          chart.symbol;
        setDrawingsForSymbol(currentSym, nextDrawings);
        if (engine.getActiveTool() === null) {
          setActiveTool(null);
        }
      },
      onSelectionChange: (selId) => {
        setSelectedDrawingId(selId);
      },
      onLayoutChange: (rects) => {
        setPaneRects(rects);
      },
      onRenderMetrics: (metrics) => {
        if (useWorkspaceStore.getState().activeChartId === chart.id) {
          setRenderMetrics(metrics);
        }
      },
      onOrderDrag: (orderId, newPrice, field) => {
        if (field === 'takeProfit' || field === 'stopLoss') {
          paperEngine.modifyPositionTpSl(
            orderId,
            field === 'takeProfit' ? newPrice : undefined,
            field === 'stopLoss' ? newPrice : undefined,
          );
        } else {
          paperEngine.modifyOrderPrice(orderId, newPrice);
        }
        syncPaperAccount();
      },
      onClosePositionClick: (sym) => {
        const px = useWorkspaceStore.getState().lastPrices[sym];
        if (px) {
          paperEngine.closePosition(sym, px);
          syncPaperAccount();
          pushToast(
            t(useWorkspaceStore.getState().appearance.locale, 'paper.closePos'),
            `${sym} @ ${px.toFixed(2)}`,
            'trade',
          );
        }
      },
      onCancelOrderClick: (orderId) => {
        paperEngine.cancelOrder(orderId);
        syncPaperAccount();
      },
      onContextMenu: (payload) => {
        setActiveChartId(chart.id);
        setContextMenu({
          x: payload.clientX,
          y: payload.clientY,
          price: payload.price,
          drawing: payload.drawing,
        });
      },
    });

    setPaneRects(engine.getPaneRects());

    return () => {
      chartInstanceRegistry.delete(chart.id);
      engine.destroy();
      engineRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [chart.id]);

  // Load history + subscribe to real-time updates
  useEffect(() => {
    const engine = engineRef.current;
    if (!engine) return;

    let cancelled = false;
    let unsub: (() => void) | null = null;
    noMoreHistoryRef.current = false;
    loadingMoreRef.current = false;
    setLoading(true);

    const feed =
      replayState.active && replayState.symbol === chart.symbol
        ? replayProxy
        : hybridDatafeed;

    (async () => {
      try {
        const symInfo = await feed.resolveSymbol(chart.symbol);
        if (cancelled || engineRef.current !== engine) return;
        if (symInfo) {
          engine.setSymbol(symInfo);
        }
        engine.setInterval(chart.interval);

        const hist = await feed.getHistory({
          symbol: chart.symbol,
          interval: chart.interval,
          limit: 600,
        });
        if (cancelled || engineRef.current !== engine) return;

        engine.setBars(hist.bars);
        engine.scrollToRealTime();
        noMoreHistoryRef.current = hist.noMoreData;

        // Recompute any Pine-Lite scripts against the newly loaded symbol/interval bars
        const latestInds =
          useWorkspaceStore.getState().charts.find((c) => c.id === chart.id)?.indicators ?? [];
        const pineInds = latestInds.filter(
          (ind) => ind.type === 'PINE_SCRIPT' && ind.scriptSource,
        );
        if (pineInds.length > 0 && hist.bars.length > 0) {
          const updatedMap = new Map<string, IndicatorConfig>();
          for (const pi of pineInds) {
            const res = await runScriptInWorker(pi.scriptSource!, hist.bars, pi.params);
            if (cancelled || engineRef.current !== engine) return;
            if (res.ok) {
              updatedMap.set(pi.id, { ...pi, scriptResult: res });
            }
          }
          if (updatedMap.size > 0) {
            const merged = (
              useWorkspaceStore.getState().charts.find((c) => c.id === chart.id)?.indicators ??
              latestInds
            ).map((ind) => updatedMap.get(ind.id) ?? ind);
            updateChartState(chart.id, { indicators: merged });
          }
        }

        const tail = hist.bars[hist.bars.length - 1] ?? null;
        prevBarRef.current = hist.bars[hist.bars.length - 2] ?? tail;
        if (tail) {
          setLegendBar(tail);
          updateLastPrice(chart.symbol, tail.close);
        }

        const vals = engine.getIndicatorValuesAt(Math.max(0, engine.store.length - 1));
        const mappedVals = vals.map((v) => ({
          id: v.id,
          name: v.name,
          values: v.values,
        }));
        setLegendInds(mappedVals);
        if (useWorkspaceStore.getState().activeChartId === chart.id && tail) {
          setActiveCrosshairData({
            symbol: chart.symbol,
            interval: chart.interval,
            time: tail.time,
            bar: tail,
            indicatorValues: mappedVals,
          });
        }
        setLoading(false);

        unsub = feed.subscribeBars(chart.symbol, chart.interval, (bar) => {
          if (cancelled) return;
          engine.updateBar(bar);
          updateLastPrice(chart.symbol, bar.close);

          if (engine.store.length > 0) {
            const tailBar = engine.store.getBar(engine.store.length - 1);
            setLegendBar(tailBar);
            const nextVals = engine.getIndicatorValuesAt(engine.store.length - 1);
            setLegendInds(
              nextVals.map((v) => ({
                id: v.id,
                name: v.name,
                values: v.values,
              })),
            );
          }

          if (useWorkspaceStore.getState().activeChartId === chart.id) {
            const events = alertEngine.evaluateBar(
              chart.symbol,
              chart.interval,
              bar,
              prevBarRef.current ?? undefined,
            );
            if (events.length > 0) {
              pushAlertEvents(events);
            }
            const beforeTrades = paperEngine.getAccount().trades.length;
            paperEngine.onPriceTick(chart.symbol, bar);
            const acct = paperEngine.getAccount();
            if (acct.trades.length !== beforeTrades || Object.keys(acct.positions).length > 0) {
              syncPaperAccount();
            }
          }
          prevBarRef.current = bar;
        });
      } catch (err) {
        if (!cancelled) {
          setLoading(false);
          pushToast(
            t(useWorkspaceStore.getState().appearance.locale, 'topbar.dataSource'),
            err instanceof Error ? err.message : 'Load error',
            'info',
          );
        }
      }
    })();

    return () => {
      cancelled = true;
      unsub?.();
    };
  }, [
    chart.id,
    chart.symbol,
    chart.interval,
    dataSource,
    replayState.active,
    replayState.symbol,
    replayState.cutoffTime,
    pushAlertEvents,
    syncPaperAccount,
    updateLastPrice,
    pushToast,
  ]);

  // 50,000-bar stress benchmark trigger
  useEffect(() => {
    if (!isActive || benchmarkNonce === 0 || benchmarkNonce === lastBenchmarkHandledRef.current) {
      return;
    }
    lastBenchmarkHandledRef.current = benchmarkNonce;
    const engine = engineRef.current;
    if (!engine) return;

    (async () => {
      const t0 = performance.now();
      const bars = await hybridDatafeed.getBenchmarkBars(
        chart.symbol,
        chart.interval,
        50_000,
      );
      engine.setBars(bars);
      engine.fitContent();
      const elapsed = performance.now() - t0;
      noMoreHistoryRef.current = true;
      pushToast(
        '50,000 根 K 线压测完成',
        `${chart.symbol} (${bars.length.toLocaleString()} bars) · ${elapsed.toFixed(1)}ms`,
        'info',
      );
    })();
  }, [benchmarkNonce, isActive, chart.symbol, chart.interval, pushToast]);

  // Sync theme, style, appearance, indicators, drawings, tools, overlays
  useEffect(() => {
    engineRef.current?.setTheme(theme);
  }, [theme]);

  useEffect(() => {
    engineRef.current?.setChartStyle(chart.chartStyle);
  }, [chart.chartStyle]);

  useEffect(() => {
    engineRef.current?.setPriceScaleMode(chart.priceScaleMode);
  }, [chart.priceScaleMode]);

  useEffect(() => {
    const engine = engineRef.current;
    if (!engine) return;
    engine.applyAppearanceSettings(appearance);
  }, [appearance]);

  useEffect(() => {
    const engine = engineRef.current;
    if (!engine) return;
    engine.setIndicators(chart.indicators);
    setPaneRects(engine.getPaneRects());
    if (engine.store.length > 0) {
      const vals = engine.getIndicatorValuesAt(engine.store.length - 1);
      setLegendInds(
        vals.map((v) => ({
          id: v.id,
          name: v.name,
          values: v.values,
        })),
      );
    }
  }, [chart.indicators]);

  useEffect(() => {
    const engine = engineRef.current;
    if (!engine) return;
    const existing = engine.getDrawings();
    if (JSON.stringify(existing) !== JSON.stringify(symbolDrawings)) {
      engine.setDrawings(symbolDrawings);
    }
  }, [symbolDrawings]);

  useEffect(() => {
    if (isActive) {
      engineRef.current?.setActiveTool(activeTool);
      engineRef.current?.setZoomBoxMode(zoomBoxMode);
    } else {
      engineRef.current?.setActiveTool(null);
      engineRef.current?.setZoomBoxMode(false);
    }
  }, [activeTool, zoomBoxMode, isActive]);

  useEffect(() => {
    engineRef.current?.setMagnetMode(magnetMode);
  }, [magnetMode]);

  useEffect(() => {
    engineRef.current?.setHideAllDrawings(hideAllDrawings);
  }, [hideAllDrawings]);

  useEffect(() => {
    engineRef.current?.setLockAllDrawings(lockAllDrawings);
  }, [lockAllDrawings]);

  useEffect(() => {
    const posList = Object.values(paperAccount.positions).filter(
      (p) => p.symbol === chart.symbol,
    );
    const orderList = paperAccount.orders.filter(
      (o) => o.symbol === chart.symbol && o.status === 'open',
    );
    const alertList = alerts.filter((a) => a.symbol === chart.symbol);
    engineRef.current?.setTradingOverlays(posList, orderList, alertList);
  }, [paperAccount, alerts, chart.symbol]);

  const isUp = legendBar ? legendBar.close >= legendBar.open : true;
  const change = legendBar ? legendBar.close - legendBar.open : 0;
  const changePct =
    legendBar && legendBar.open !== 0 ? (change / legendBar.open) * 100 : 0;

  const mainIndicators = chart.indicators.filter(
    (ind) => getIndicatorPaneId(ind) === 'main',
  );
  const subPanes = paneRects.filter((p) => !p.isMain);

  const legendLeftOffset = appearance.priceAxisSide === 'left' ? 'left-[80px]' : 'left-3';
  const legendRightOffset = appearance.priceAxisSide === 'right' ? 'right-[80px]' : 'right-3';

  const displayIndName = (ind: IndicatorConfig) => {
    if (locale === 'zh-CN' && ind.type === 'VOL' && ind.name === 'Volume') {
      return '成交量';
    }
    return ind.name;
  };

  const showSymbolTitle = appearance.showSymbolTitle ?? true;
  const showOhlcValues = appearance.showOhlcValues ?? true;
  const showBarChangeValues = appearance.showBarChangeValues ?? true;
  const showVolumeInLegend = appearance.showVolumeInLegend ?? true;
  const showIndicatorTitles = appearance.showIndicatorTitles ?? true;
  const showIndicatorValues = appearance.showIndicatorValues ?? true;
  const scaleButtonsMode =
    appearance.showPaneScaleButtons === false
      ? 'never'
      : (appearance.scaleButtonsMode ?? 'hover');
  const showQuickBuySell = appearance.showQuickBuySellButtons ?? false;

  const handleQuickMarketOrder = (side: 'buy' | 'sell') => {
    const px =
      legendBar?.close ??
      useWorkspaceStore.getState().lastPrices[chart.symbol] ??
      0;
    if (!Number.isFinite(px) || px <= 0) return;
    paperEngine.placeOrder(
      {
        symbol: chart.symbol,
        side,
        type: 'market',
        quantity: 0.1,
      },
      px,
    );
    syncPaperAccount();
    pushToast(
      locale === 'zh-CN' ? '快捷下单已成交' : 'Quick Order Filled',
      `${side === 'buy' ? (locale === 'zh-CN' ? '买入' : 'Buy') : locale === 'zh-CN' ? '卖出' : 'Sell'} 0.1 ${chart.symbol} @ ${formatCompactPrice(px)}`,
      'trade',
    );
  };

  return (
    <div
      className="group/chart relative w-full h-full overflow-hidden flex flex-col"
      style={{
        backgroundColor: 'var(--tv-bg)',
        outline: isActive ? '1px solid var(--tv-accent)' : '1px solid transparent',
        outlineOffset: '-1px',
      }}
      onMouseDown={() => setActiveChartId(chart.id)}
    >
      {/* Canvas Mount Host */}
      <div
        ref={containerRef}
        className={`w-full h-full relative transition-opacity duration-200 ${
          loading ? 'opacity-55' : 'opacity-100'
        }`}
      />

      {/* Main Pane Top-Left Floating OHLCV + Main Indicators Legend */}
      <div
        className={`pointer-events-none absolute top-2 ${legendLeftOffset} ${legendRightOffset} z-10 flex flex-col gap-1`}
      >
        {(showSymbolTitle || (legendBar && (showOhlcValues || showBarChangeValues || showVolumeInLegend))) && (
          <div
            key={`${chart.symbol}-${chart.interval}`}
            className="tv-animate-symbol flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-[13px] leading-tight"
          >
            {showSymbolTitle && (
              <>
                <span className="font-bold text-[15px] tracking-tight" style={{ color: 'var(--tv-text)' }}>
                  {chart.symbol}
                </span>
                <span className="text-[13px] font-medium" style={{ color: 'var(--tv-text-sec)' }}>
                  · {formatIntervalLabel(chart.interval, locale)}
                </span>
                <span
                  className="text-[11px] px-1.5 py-0.5 rounded"
                  style={{
                    color: 'var(--tv-text-sec)',
                    border: '1px solid var(--tv-border)',
                  }}
                >
                  {replayState.active && replayState.symbol === chart.symbol
                    ? t(locale, 'replay.title')
                    : t(locale, `topbar.sourceLabel.${dataSource}`)}
                </span>
              </>
            )}

            {legendBar && (showOhlcValues || showBarChangeValues || showVolumeInLegend) && (
              <div className="flex flex-wrap items-center gap-2 tabular-nums text-[12.5px]">
                {showOhlcValues && (
                  <>
                    <span style={{ color: 'var(--tv-text-sec)' }}>
                      {t(locale, 'chart.openShort')}=
                      <span style={{ color: isUp ? 'var(--tv-up)' : 'var(--tv-down)' }}>
                        {formatCompactPrice(legendBar.open)}
                      </span>
                    </span>
                    <span style={{ color: 'var(--tv-text-sec)' }}>
                      {t(locale, 'chart.highShort')}=
                      <span style={{ color: isUp ? 'var(--tv-up)' : 'var(--tv-down)' }}>
                        {formatCompactPrice(legendBar.high)}
                      </span>
                    </span>
                    <span style={{ color: 'var(--tv-text-sec)' }}>
                      {t(locale, 'chart.lowShort')}=
                      <span style={{ color: isUp ? 'var(--tv-up)' : 'var(--tv-down)' }}>
                        {formatCompactPrice(legendBar.low)}
                      </span>
                    </span>
                    <span style={{ color: 'var(--tv-text-sec)' }}>
                      {t(locale, 'chart.closeShort')}=
                      <span style={{ color: isUp ? 'var(--tv-up)' : 'var(--tv-down)' }}>
                        {formatCompactPrice(legendBar.close)}
                      </span>
                    </span>
                  </>
                )}
                {showBarChangeValues && (
                  <span style={{ color: isUp ? 'var(--tv-up)' : 'var(--tv-down)' }}>
                    {change >= 0 ? '+' : ''}
                    {formatCompactPrice(change)} ({changePct >= 0 ? '+' : ''}
                    {changePct.toFixed(2)}%)
                  </span>
                )}
                {showVolumeInLegend && (
                  <span style={{ color: 'var(--tv-text-sec)' }}>
                    {t(locale, 'chart.volShort')}{' '}
                    <span style={{ color: 'var(--tv-text)' }}>
                      {formatCompactVol(legendBar.volume)}
                    </span>
                  </span>
                )}
              </div>
            )}
          </div>
        )}

        {/* Quick Buy / Sell Floating Buttons */}
        {showQuickBuySell && legendBar && (
          <div className="pointer-events-auto inline-flex items-center gap-1.5 my-0.5 w-fit">
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                handleQuickMarketOrder('sell');
              }}
              className="px-2.5 py-1 rounded text-[11.5px] font-semibold tabular-nums border cursor-pointer transition-colors"
              style={{
                backgroundColor: 'rgba(242, 54, 69, 0.14)',
                borderColor: 'rgba(242, 54, 69, 0.45)',
                color: 'var(--tv-down)',
              }}
            >
              {t(locale, 'details.sellOne')} {formatCompactPrice(legendBar.close * 0.9998)}
            </button>
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                handleQuickMarketOrder('buy');
              }}
              className="px-2.5 py-1 rounded text-[11.5px] font-semibold tabular-nums border cursor-pointer transition-colors"
              style={{
                backgroundColor: 'rgba(8, 153, 129, 0.14)',
                borderColor: 'rgba(8, 153, 129, 0.45)',
                color: 'var(--tv-up)',
              }}
            >
              {t(locale, 'details.buyOne')} {formatCompactPrice(legendBar.close * 1.0002)}
            </button>
          </div>
        )}

        {/* Main-pane indicator rows or TradingView-style 3-dot loader */}
        {loading ? (
          <div
            className="tv-loading-dots"
            role="status"
            aria-label={t(locale, 'chart.loading')}
          >
            <span className="tv-loading-dot" />
            <span className="tv-loading-dot" />
            <span className="tv-loading-dot" />
          </div>
        ) : (
          (showIndicatorTitles || showIndicatorValues) &&
          mainIndicators.map((ind) => {
            const computed = legendInds.find((v) => v.id === ind.id);
            return (
              <div
                key={ind.id}
                className="pointer-events-auto inline-flex items-center gap-2 w-fit px-1.5 py-0.5 rounded text-[12.5px] leading-none"
              >
                {showIndicatorTitles && (
                  <span
                    className="font-medium"
                    style={{
                      color: ind.visible ? 'var(--tv-text)' : 'var(--tv-text-sec)',
                      opacity: ind.visible ? 1 : 0.55,
                    }}
                  >
                    {displayIndName(ind)}
                  </span>
                )}
                {showIndicatorValues &&
                  ind.visible &&
                  computed?.values.map((v, idx) => (
                    <span key={idx} className="tabular-nums" style={{ color: v.color }}>
                      {v.value !== null && Number.isFinite(v.value)
                        ? Math.abs(v.value) >= 100
                          ? v.value.toFixed(2)
                          : v.value.toFixed(4)
                        : '—'}
                    </span>
                  ))}
                <span className="inline-flex items-center gap-0.5 ml-1 opacity-75 hover:opacity-100">
                  <button
                    type="button"
                    title={t(locale, ind.visible ? 'chart.hideInd' : 'chart.showInd')}
                    onClick={(e) => {
                      e.stopPropagation();
                      toggleIndicatorVisibilityOnChart(chart.id, ind.id);
                    }}
                    className="p-1 rounded hover:bg-[var(--tv-hover)] cursor-pointer border-0 bg-transparent text-[var(--tv-text-sec)]"
                  >
                    {ind.visible ? <IconEye size={14} /> : <IconEyeOff size={14} />}
                  </button>
                  <button
                    type="button"
                    title={t(locale, 'chart.indSettings')}
                    onClick={(e) => {
                      e.stopPropagation();
                      setEditingIndicator({ chartId: chart.id, indicatorId: ind.id });
                    }}
                    className="p-1 rounded hover:bg-[var(--tv-hover)] cursor-pointer border-0 bg-transparent text-[var(--tv-text-sec)]"
                  >
                    <IconSettings size={13} />
                  </button>
                  <button
                    type="button"
                    title={t(locale, 'chart.removeInd')}
                    onClick={(e) => {
                      e.stopPropagation();
                      removeIndicatorFromChart(chart.id, ind.id);
                    }}
                    className="p-1 rounded hover:bg-[var(--tv-hover)] cursor-pointer border-0 bg-transparent text-[var(--tv-text-sec)]"
                  >
                    <IconClose size={13} />
                  </button>
                </span>
              </div>
            );
          })
        )}
      </div>

      {/* Per-Sub-Pane Floating Legends rendered directly inside each sub-pane */}
      {(showIndicatorTitles || showIndicatorValues) &&
        subPanes.map((paneRect) => {
          const paneIndicators = chart.indicators.filter(
            (ind) => getIndicatorPaneId(ind) === paneRect.id,
          );
          if (paneIndicators.length === 0) return null;

          return (
            <div
              key={paneRect.id}
              style={{ top: `${paneRect.top + 4}px` }}
              className={`pointer-events-none absolute ${legendLeftOffset} ${legendRightOffset} z-10 flex flex-col gap-0.5`}
            >
              {paneIndicators.map((ind) => {
                const computed = legendInds.find((v) => v.id === ind.id);
                return (
                  <div
                    key={ind.id}
                    className="pointer-events-auto inline-flex items-center gap-2 w-fit px-1.5 py-0.5 rounded text-[12.5px] leading-none"
                  >
                    {showIndicatorTitles && (
                      <span className="font-medium" style={{ color: 'var(--tv-text)' }}>
                        {displayIndName(ind)}
                      </span>
                    )}
                    {showIndicatorValues &&
                      !paneRect.collapsed &&
                      computed?.values.map((v, idx) => (
                        <span key={idx} className="tabular-nums" style={{ color: v.color }}>
                          {v.value !== null && Number.isFinite(v.value)
                            ? Math.abs(v.value) >= 100
                              ? v.value.toFixed(2)
                              : v.value.toFixed(4)
                            : '—'}
                        </span>
                      ))}
                  <span className="inline-flex items-center gap-0.5 ml-1 opacity-75 hover:opacity-100">
                    <button
                      type="button"
                      title={t(locale, paneRect.collapsed ? 'chart.expandPane' : 'chart.collapsePane')}
                      onClick={(e) => {
                        e.stopPropagation();
                        engineRef.current?.collapsePane(paneRect.id);
                      }}
                      className="p-1 rounded hover:bg-[var(--tv-hover)] cursor-pointer border-0 bg-transparent text-[var(--tv-text-sec)]"
                    >
                      {paneRect.collapsed ? (
                        <IconChevronUp size={13} />
                      ) : (
                        <IconChevronDown size={13} />
                      )}
                    </button>
                    <button
                      type="button"
                      title={t(locale, 'chart.indSettings')}
                      onClick={(e) => {
                        e.stopPropagation();
                        setEditingIndicator({ chartId: chart.id, indicatorId: ind.id });
                      }}
                      className="p-1 rounded hover:bg-[var(--tv-hover)] cursor-pointer border-0 bg-transparent text-[var(--tv-text-sec)]"
                    >
                      <IconSettings size={13} />
                    </button>
                    <button
                      type="button"
                      title={t(locale, 'chart.removeInd')}
                      onClick={(e) => {
                        e.stopPropagation();
                        removeIndicatorFromChart(chart.id, ind.id);
                      }}
                      className="p-1 rounded hover:bg-[var(--tv-hover)] cursor-pointer border-0 bg-transparent text-[var(--tv-text-sec)]"
                    >
                      <IconClose size={13} />
                    </button>
                  </span>
                </div>
              );
            })}
          </div>
        );
      })}

      {/* Floating Selected Drawing Toolbar */}
      {selectedDrawing && (
        <div
          className="tv-popover tv-animate-popover absolute top-2.5 left-1/2 -translate-x-1/2 z-20 flex items-center gap-1.5 px-2.5 py-1.5"
          onMouseDown={(e) => e.stopPropagation()}
        >
          <span className="text-[12px] font-medium px-1" style={{ color: 'var(--tv-text-sec)' }}>
            {t(locale, `tool.${selectedDrawing.type}`)}
          </span>
          <div className="tv-divider-v" />
          {DRAWING_COLORS.map((c) => (
            <button
              key={c}
              type="button"
              onClick={() =>
                engineRef.current?.updateDrawingStyle(selectedDrawing.id, { color: c })
              }
              className="w-4 h-4 rounded-full cursor-pointer border"
              style={{
                backgroundColor: c,
                borderColor:
                  selectedDrawing.style.color === c ? '#FFFFFF' : 'var(--tv-border)',
              }}
            />
          ))}
          <div className="tv-divider-v" />
          {[1, 2, 3].map((lw) => (
            <button
              key={lw}
              type="button"
              onClick={() =>
                engineRef.current?.updateDrawingStyle(selectedDrawing.id, {
                  lineWidth: lw,
                })
              }
              className={`tv-btn h-7 px-2 text-[12px] ${
                selectedDrawing.style.lineWidth === lw ? 'is-active' : ''
              }`}
            >
              {lw}px
            </button>
          ))}
          <div className="tv-divider-v" />
          <button
            type="button"
            title={t(locale, 'chart.drawProps')}
            onClick={() =>
              setEditingDrawing({
                chartId: chart.id,
                symbol: chart.symbol,
                drawingId: selectedDrawing.id,
              })
            }
            className="tv-btn h-7 w-7 p-0"
          >
            <IconSettings size={14} />
          </button>
          <button
            type="button"
            title={t(locale, selectedDrawing.locked ? 'chart.unlock' : 'chart.lock')}
            onClick={() => engineRef.current?.toggleDrawingLocked(selectedDrawing.id)}
            className={`tv-btn h-7 w-7 p-0 ${selectedDrawing.locked ? 'is-active' : ''}`}
          >
            {selectedDrawing.locked ? <IconLock size={14} /> : <IconUnlock size={14} />}
          </button>
          <button
            type="button"
            title={t(locale, 'chart.clone')}
            onClick={() => engineRef.current?.cloneDrawing(selectedDrawing.id)}
            className="tv-btn h-7 w-7 p-0"
          >
            <IconCopy size={14} />
          </button>
          <button
            type="button"
            onClick={() => engineRef.current?.deleteSelectedDrawing()}
            className="tv-btn h-7 px-2 text-[12px]"
            style={{ color: 'var(--tv-down)' }}
          >
            {t(locale, 'common.delete')}
          </button>
        </div>
      )}

      {/* Floating Scroll-to-RealTime (>>) Button */}
      {awayFromRealtime && (
        <button
          type="button"
          title={t(locale, 'chart.goRealtime')}
          onClick={() => engineRef.current?.scrollToRealTime()}
          className="tv-popover absolute bottom-11 z-20 w-9 h-9 rounded-full flex items-center justify-center cursor-pointer hover:bg-[var(--tv-hover)]"
          style={{
            right: appearance.priceAxisSide === 'right' ? '82px' : '18px',
            color: 'var(--tv-text)',
          }}
        >
          <IconGoRealtime size={17} />
        </button>
      )}

      {/* Independent Per-Pane A (Auto) and L (Logarithmic) Quick Buttons */}
      {scaleButtonsMode !== 'never' &&
        paneRects
          .filter((p) => !p.collapsed && p.height >= 40)
          .map((paneRect) => (
          <div
            key={`scale_${paneRect.id}`}
            className={`absolute z-10 flex items-center gap-0.5 rounded px-1 py-0.5 transition-opacity ${
              scaleButtonsMode === 'hover'
                ? 'opacity-0 group-hover/chart:opacity-100'
                : 'opacity-100'
            }`}
            style={{
              top: `${paneRect.top + paneRect.height - 26}px`,
              right:
                appearance.priceAxisSide === 'right'
                  ? '78px'
                  : appearance.priceAxisSide === 'none'
                    ? '8px'
                    : undefined,
              left: appearance.priceAxisSide === 'left' ? '78px' : undefined,
              backgroundColor: 'var(--tv-surface)',
              border: '1px solid var(--tv-border)',
            }}
            onMouseDown={(e) => e.stopPropagation()}
          >
            <button
              type="button"
              title={t(locale, 'chart.autoTitle')}
              onClick={() => {
                engineRef.current?.togglePaneAutoScale(paneRect.id);
              }}
              className={`w-[22px] h-[20px] text-[11px] font-semibold rounded border-0 cursor-pointer bg-transparent flex items-center justify-center ${
                paneRect.autoScale
                  ? 'text-[var(--tv-accent)]'
                  : 'text-[var(--tv-text-sec)] hover:text-[var(--tv-text)]'
              }`}
            >
              A
            </button>
            <button
              type="button"
              title={t(locale, 'chart.logTitle')}
              onClick={() => {
                const nextMode =
                  paneRect.priceScaleMode === 'logarithmic' ? 'normal' : 'logarithmic';
                engineRef.current?.setPanePriceScaleMode(paneRect.id, nextMode);
                if (paneRect.isMain) {
                  updateChartState(chart.id, { priceScaleMode: nextMode });
                }
              }}
              className={`w-[22px] h-[20px] text-[11px] font-semibold rounded border-0 cursor-pointer bg-transparent flex items-center justify-center ${
                paneRect.priceScaleMode === 'logarithmic'
                  ? 'text-[var(--tv-accent)]'
                  : 'text-[var(--tv-text-sec)] hover:text-[var(--tv-text)]'
              }`}
            >
              L
            </button>
          </div>
        ))}

      {/* Bottom-Right Corner Percentage (%) Toggle */}
      {appearance.priceAxisSide !== 'none' && (
        <div
          className="absolute bottom-[4px] z-10 flex items-center justify-center"
          style={{
            backgroundColor: 'var(--tv-surface)',
            width: '66px',
            height: '24px',
            right: appearance.priceAxisSide === 'right' ? '4px' : undefined,
            left: appearance.priceAxisSide === 'left' ? '4px' : undefined,
          }}
          onMouseDown={(e) => e.stopPropagation()}
        >
          <button
            type="button"
            title={t(locale, 'chart.pctTitle')}
            onClick={() =>
              updateChartState(chart.id, {
                priceScaleMode:
                  chart.priceScaleMode === 'percentage' ? 'normal' : 'percentage',
              })
            }
            className={`px-2.5 h-5 text-[11px] font-semibold rounded border-0 cursor-pointer bg-transparent ${
              chart.priceScaleMode === 'percentage'
                ? 'text-[var(--tv-accent)]'
                : 'text-[var(--tv-text-sec)] hover:text-[var(--tv-text)]'
            }`}
          >
            %
          </button>
        </div>
      )}

      {/* Right-Click Context Menu */}
      {contextMenu && (
        <ChartContextMenu
          x={contextMenu.x}
          y={contextMenu.y}
          price={contextMenu.price}
          symbol={chart.symbol}
          drawing={contextMenu.drawing}
          locale={locale}
          onAddAlertAtPrice={(px) => setAlertModalOpen(true, px)}
          onPlaceLimitOrder={(side, px) => {
            const mark =
              useWorkspaceStore.getState().lastPrices[chart.symbol] ?? px;
            paperEngine.placeOrder(
              {
                symbol: chart.symbol,
                side,
                type: 'limit',
                quantity: 0.1,
                price: px,
              },
              mark,
            );
            syncPaperAccount();
            pushToast(
              t(locale, side === 'buy' ? 'ctx.buyLimit' : 'ctx.sellLimit'),
              `0.1 ${chart.symbol} @ ${px.toFixed(2)}`,
              'trade',
            );
          }}
          onResetView={() => engineRef.current?.resetChartView()}
          onCopyPrice={(px) => {
            void navigator.clipboard?.writeText(px.toFixed(2));
            pushToast(t(locale, 'ctx.copyPrice'), `${px.toFixed(2)}`, 'info');
          }}
          onEditDrawing={(d) =>
            setEditingDrawing({
              chartId: chart.id,
              symbol: chart.symbol,
              drawingId: d.id,
            })
          }
          onToggleLockDrawing={(id) => engineRef.current?.toggleDrawingLocked(id)}
          onCloneDrawing={(id) => engineRef.current?.cloneDrawing(id)}
          onDeleteDrawing={(id) => {
            engineRef.current?.selectDrawing(id);
            engineRef.current?.deleteSelectedDrawing();
          }}
          onOpenSettings={() => setSettingsModalOpen(true)}
          onClose={() => setContextMenu(null)}
        />
      )}
    </div>
  );
}
