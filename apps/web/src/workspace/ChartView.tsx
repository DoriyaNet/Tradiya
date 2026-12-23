import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  ChartEngine,
  type CrosshairMoveEvent,
  type DrawingScreenBounds,
  type ViewportBounds,
} from '@tradiya/chart-engine';
import {
  findBuiltinSymbol,
  MockOrderflowProvider,
  TradiyaCloudOrderflowProvider,
  type IOrderflowProvider,
} from '@tradiya/datafeed';
import { normalizeExchangeSymbol } from '@tradiya/exchange-trading';
import { runScriptInWorker } from '@tradiya/script-engine';
import {
  DEFAULT_ORDERFLOW_OVERLAY,
  getDisplayTicker,
  getExchangeDisplayName,
  hasAnyOrderflowOverlayEnabled,
  heatmapIntervalToSeconds,
  isPerpSymbol,
  mapIntervalToHeatmapInterval,
  parseQualifiedSymbol,
  type Bar,
  type ChartPaneWorkspaceState,
  type DrawingObject,
  type IndicatorConfig,
  type OrderflowOverlaySettings,
  type OrderflowStreamSub,
  type PaneRectInfo,
} from '@tradiya/shared';
import {
  alertEngine,
  chartInstanceRegistry,
  getActiveProxyFetch,
  hybridDatafeed,
  paperEngine,
  replayProxy,
  useWorkspaceStore,
} from '../stores/workspaceStore';
import { useSkinStore } from '../stores/skinStore';
import { formatIntervalLabel, t } from '../i18n/translations';
import { useAnimatedPresence, useRetainedValue } from '../hooks/useAnimatedPresence';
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
  IconTrash,
  IconUnlock,
} from '../components/Icons';
import { ChartContextMenu } from '../components/ChartContextMenu';
import { CoinIcon } from '../components/CoinIcon';
import { ExchangeIcon } from '../components/ExchangeIcon';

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

function isAbortError(err: unknown): boolean {
  return (
    (err instanceof DOMException && err.name === 'AbortError') ||
    (typeof err === 'object' &&
      err !== null &&
      'name' in err &&
      (err as { name?: unknown }).name === 'AbortError')
  );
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
  const orderflowProviderRef = useRef<IOrderflowProvider | null>(null);
  const viewportBoundsRef = useRef<ViewportBounds | null>(null);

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
  const exchangeAccounts = useWorkspaceStore((s) => s.exchangeAccounts);
  const exchangeSnapshots = useWorkspaceStore((s) => s.exchangeSnapshots);
  const replayState = useWorkspaceStore((s) => s.replayState);
  const benchmarkNonce = useWorkspaceStore((s) => s.benchmarkNonce);
  const fullscreenChartId = useWorkspaceStore((s) => s.fullscreenChartId);
  const orderflowConnection = useWorkspaceStore((s) => s.orderflowConnection);
  const rightTab = useWorkspaceStore((s) => s.rightTab);
  const chartRuntime = useSkinStore((s) => s.chartRuntime);

  const locale = appearance.locale;

  const setActiveChartId = useWorkspaceStore((s) => s.setActiveChartId);
  const setActiveTool = useWorkspaceStore((s) => s.setActiveTool);
  const setZoomBoxMode = useWorkspaceStore((s) => s.setZoomBoxMode);
  const toggleFullscreenChart = useWorkspaceStore((s) => s.toggleFullscreenChart);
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
  const setActiveOrderbookDepth = useWorkspaceStore((s) => s.setActiveOrderbookDepth);
  const setActiveLiquidationEvents = useWorkspaceStore((s) => s.setActiveLiquidationEvents);
  const appendActiveLiquidationEvent = useWorkspaceStore(
    (s) => s.appendActiveLiquidationEvent,
  );
  const setOrderflowStatus = useWorkspaceStore((s) => s.setOrderflowStatus);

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
  const [viewportNonce, setViewportNonce] = useState(0);
  const [barsReadyNonce, setBarsReadyNonce] = useState(0);
  const [contextMenu, setContextMenu] = useState<{
    x: number;
    y: number;
    price: number | null;
    drawing: DrawingObject | null;
  } | null>(null);
  const ctxPresence = useAnimatedPresence(contextMenu !== null, 130);
  const displayedContextMenu = useRetainedValue(contextMenu, ctxPresence.mounted);
  const [selectedDrawingBounds, setSelectedDrawingBounds] =
    useState<DrawingScreenBounds | null>(null);
  const drawingToolbarRef = useRef<HTMLDivElement | null>(null);
  const [toolbarSize, setToolbarSize] = useState<{ w: number; h: number }>({
    w: 460,
    h: 52,
  });
  const [customToolbarPos, setCustomToolbarPos] = useState<{
    left: number;
    top: number;
  } | null>(null);
  const toolbarDragCleanupRef = useRef<(() => void) | null>(null);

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
    const currentSkinRuntime = useSkinStore.getState().chartRuntime;
    if (currentSkinRuntime) {
      engine.setSkinRuntime(currentSkinRuntime);
    }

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
            orderflowHover: ev.orderflowHover ?? null,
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
      onViewportBoundsChange: (bounds) => {
        viewportBoundsRef.current = bounds;
        setViewportNonce((n) => n + 1);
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
            orderflowProviderRef.current?.setContextBars?.(
              activeCfg?.symbol ?? chart.symbol,
              engine.store.getAllBars(),
            );
            setBarsReadyNonce((n) => n + 1);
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
        if (!selId) {
          setSelectedDrawingBounds(null);
        } else {
          setSelectedDrawingBounds(engine.getDrawingScreenBounds(selId));
        }
      },
      onSelectedDrawingBoundsChange: (bounds) => {
        setSelectedDrawingBounds(bounds);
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
        if (useWorkspaceStore.getState().activeTradingAccountId !== 'paper') {
          pushToast(
            t(useWorkspaceStore.getState().appearance.locale, 'bottom.tradingPanel'),
            useWorkspaceStore.getState().appearance.locale === 'zh-CN'
              ? '实盘订单请通过下方交易面板撤单重下'
              : 'Modify live orders via cancel & replace in the Trading panel',
            'info',
          );
          return;
        }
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
        const st = useWorkspaceStore.getState();
        const normSym = normalizeExchangeSymbol(sym);
        const strictMatch = st.appearance.strictPositionMatchOnChart ?? false;
        const chartSym =
          st.charts.find((c) => c.id === chart.id)?.symbol ?? chart.symbol;
        const parsedChartSym = parseQualifiedSymbol(chartSym);
        const chartExchange =
          st.dataSource === 'mock'
            ? undefined
            : (parsedChartSym.exchange ?? st.dataSource);
        const chartMarket: 'futures' | 'spot' =
          isPerpSymbol(chartSym) || findBuiltinSymbol(chartSym)?.market === 'perp'
            ? 'futures'
            : 'spot';
        const orderedAccounts = [
          ...st.exchangeAccounts.filter((a) => a.id === st.activeTradingAccountId),
          ...st.exchangeAccounts.filter((a) => a.id !== st.activeTradingAccountId),
        ];
        for (const acc of orderedAccounts) {
          if (strictMatch && chartExchange && acc.exchange !== chartExchange) {
            continue;
          }
          const snap = st.exchangeSnapshots[acc.id];
          const pos = snap?.positions.find(
            (p) =>
              normalizeExchangeSymbol(p.symbol) === normSym &&
              (!strictMatch || p.marketType === chartMarket),
          );
          if (pos) {
            void st
              .closeExchangePosition(pos, { accountId: acc.id })
              .then(() => {
                pushToast(
                  t(st.appearance.locale, 'exchange.closeSubmitted'),
                  `${pos.symbol} (${pos.quantity})`,
                  'trade',
                );
              })
              .catch((err) => {
                pushToast(
                  t(st.appearance.locale, 'exchange.orderFailed'),
                  err instanceof Error ? err.message : String(err),
                  'alert',
                );
              });
            return;
          }
        }
        const px = st.lastPrices[sym] ?? st.lastPrices[normSym];
        const paperPos = Object.values(st.paperAccount.positions).find(
          (p) => normalizeExchangeSymbol(p.symbol) === normSym,
        );
        if (paperPos && px) {
          paperEngine.closePosition(paperPos.symbol, px);
          syncPaperAccount();
          pushToast(
            t(st.appearance.locale, 'paper.closePos'),
            `${paperPos.symbol} @ ${px.toFixed(2)}`,
            'trade',
          );
        }
      },
      onCancelOrderClick: (orderId) => {
        const st = useWorkspaceStore.getState();
        const orderedAccounts = [
          ...st.exchangeAccounts.filter((a) => a.id === st.activeTradingAccountId),
          ...st.exchangeAccounts.filter((a) => a.id !== st.activeTradingAccountId),
        ];
        for (const acc of orderedAccounts) {
          const snap = st.exchangeSnapshots[acc.id];
          const ord = snap?.openOrders.find((o) => o.id === orderId);
          if (ord) {
            void st
              .cancelExchangeOrder({
                accountId: acc.id,
                symbol: ord.exchangeSymbol || ord.symbol,
                orderId: ord.id,
                marketType: ord.marketType,
              })
              .then(() => {
                pushToast(
                  t(st.appearance.locale, 'exchange.cancelSubmitted'),
                  ord.symbol,
                  'info',
                );
              })
              .catch((err) => {
                pushToast(
                  t(st.appearance.locale, 'exchange.orderFailed'),
                  err instanceof Error ? err.message : String(err),
                  'alert',
                );
              });
            return;
          }
        }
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
      replayState.active &&
      replayState.symbol?.toUpperCase() === chart.symbol.toUpperCase()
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
        orderflowProviderRef.current?.setContextBars?.(
          chart.symbol,
          engine.store.getAllBars(),
        );
        setBarsReadyNonce((n) => n + 1);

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
          orderflowProviderRef.current?.setContextBars?.(
            chart.symbol,
            engine.store.getAllBars(),
          );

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
    engineRef.current?.setSkinRuntime(chartRuntime);
  }, [chartRuntime]);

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
    const currentSkinRuntime = useSkinStore.getState().chartRuntime;
    if (currentSkinRuntime) {
      engine.setSkinRuntime(currentSkinRuntime);
    }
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
    const normChartSym = normalizeExchangeSymbol(chart.symbol);
    const displayChartTicker = getDisplayTicker(chart.symbol);
    const parsedChartSym = parseQualifiedSymbol(chart.symbol);
    const chartExchange =
      dataSource === 'mock' ? undefined : (parsedChartSym.exchange ?? dataSource);
    const chartMarket: 'futures' | 'spot' =
      isPerpSymbol(chart.symbol) || findBuiltinSymbol(chart.symbol)?.market === 'perp'
        ? 'futures'
        : 'spot';
    const strictMatch = appearance.strictPositionMatchOnChart ?? false;

    const alertList = alerts
      .filter((a) => normalizeExchangeSymbol(a.symbol) === normChartSym)
      .map((a) => ({ ...a, symbol: displayChartTicker }));

    const posList: Array<{
      symbol: string;
      side: 'long' | 'short';
      quantity: number;
      entryPrice: number;
      markPrice: number;
      unrealizedPnl: number;
      unrealizedPnlPercent: number;
      takeProfit?: number;
      stopLoss?: number;
      updatedAt: number;
    }> = [];
    const orderList: Array<{
      id: string;
      symbol: string;
      side: 'buy' | 'sell';
      type: 'market' | 'limit' | 'stop';
      quantity: number;
      price?: number;
      stopPrice?: number;
      status: 'open';
      createdAt: number;
      updatedAt: number;
    }> = [];

    for (const acc of exchangeAccounts) {
      if (strictMatch && chartExchange && acc.exchange !== chartExchange) {
        continue;
      }
      const snap = exchangeSnapshots[acc.id];
      if (!snap) continue;
      const posTpSlPrices: number[] = [];
      for (const p of snap.positions) {
        if (normalizeExchangeSymbol(p.symbol) !== normChartSym) continue;
        if (strictMatch && p.marketType !== chartMarket) continue;
        if (p.takeProfit !== undefined && p.takeProfit > 0) {
          posTpSlPrices.push(p.takeProfit);
        }
        if (p.stopLoss !== undefined && p.stopLoss > 0) {
          posTpSlPrices.push(p.stopLoss);
        }
        posList.push({
          symbol: displayChartTicker,
          side: p.side,
          quantity: p.quantity,
          entryPrice: p.entryPrice,
          markPrice: p.markPrice,
          unrealizedPnl: p.unrealizedPnl,
          unrealizedPnlPercent: p.unrealizedPnlPercent,
          takeProfit: p.takeProfit,
          stopLoss: p.stopLoss,
          updatedAt: p.updatedAt,
        });
      }
      for (const o of snap.openOrders) {
        if (
          normalizeExchangeSymbol(o.symbol) !== normChartSym ||
          (o.status !== 'open' && o.status !== 'partially_filled')
        ) {
          continue;
        }
        if (strictMatch && o.marketType !== chartMarket) continue;
        const ordPx = o.stopPrice ?? o.price;
        if (
          (o.type === 'stop' || o.reduceOnly) &&
          ordPx !== undefined &&
          ordPx > 0 &&
          posTpSlPrices.some(
            (tpSl) => Math.abs(tpSl - ordPx) <= Math.max(1e-6, ordPx * 1e-4),
          )
        ) {
          continue;
        }
        orderList.push({
          id: o.id,
          symbol: displayChartTicker,
          side: o.side,
          type: o.type,
          quantity: o.quantity,
          price: o.price,
          stopPrice: o.stopPrice,
          status: 'open',
          createdAt: o.createdAt,
          updatedAt: o.updatedAt,
        });
      }
    }

    for (const p of Object.values(paperAccount.positions)) {
      if (normalizeExchangeSymbol(p.symbol) !== normChartSym) continue;
      if (strictMatch && dataSource !== 'mock') {
        const parsedPos = parseQualifiedSymbol(p.symbol);
        const posMarket: 'futures' | 'spot' = isPerpSymbol(p.symbol)
          ? 'futures'
          : 'spot';
        if (
          !parsedPos.exchange ||
          parsedPos.exchange !== chartExchange ||
          posMarket !== chartMarket
        ) {
          continue;
        }
      }
      posList.push({
        ...p,
        symbol: displayChartTicker,
      });
    }
    for (const o of paperAccount.orders) {
      if (normalizeExchangeSymbol(o.symbol) !== normChartSym || o.status !== 'open') {
        continue;
      }
      if (strictMatch && dataSource !== 'mock') {
        const parsedOrd = parseQualifiedSymbol(o.symbol);
        const ordMarket: 'futures' | 'spot' = isPerpSymbol(o.symbol)
          ? 'futures'
          : 'spot';
        if (
          !parsedOrd.exchange ||
          parsedOrd.exchange !== chartExchange ||
          ordMarket !== chartMarket
        ) {
          continue;
        }
      }
      orderList.push({
        ...o,
        symbol: displayChartTicker,
        status: 'open',
      });
    }

    engineRef.current?.setTradingOverlays(posList, orderList, alertList);
  }, [
    paperAccount,
    exchangeAccounts,
    exchangeSnapshots,
    alerts,
    chart.symbol,
    dataSource,
    appearance.strictPositionMatchOnChart,
  ]);

  const overlay = useMemo<OrderflowOverlaySettings>(
    () => ({
      ...DEFAULT_ORDERFLOW_OVERLAY,
      ...(chart.orderflowOverlay ?? {}),
      exchanges: Array.isArray(chart.orderflowOverlay?.exchanges)
        ? chart.orderflowOverlay.exchanges
        : DEFAULT_ORDERFLOW_OVERLAY.exchanges,
    }),
    [chart.orderflowOverlay],
  );

  // Sync per-pane orderflow overlay settings into ChartEngine
  useEffect(() => {
    engineRef.current?.setOrderflowOverlaySettings(overlay);
  }, [overlay]);

  // Clear stale orderflow data whenever symbol or connection changes
  useEffect(() => {
    engineRef.current?.clearOrderflowData();
    if (useWorkspaceStore.getState().activeChartId === chart.id) {
      setActiveOrderbookDepth(null);
      setActiveLiquidationEvents([]);
    }
  }, [
    chart.id,
    chart.symbol,
    orderflowConnection.mode,
    orderflowConnection.endpointUrl,
    setActiveOrderbookDepth,
    setActiveLiquidationEvents,
  ]);

  // Manage orderflow data provider lifecycle
  useEffect(() => {
    const prev = orderflowProviderRef.current;
    prev?.dispose?.();
    orderflowProviderRef.current = null;

    const engine = engineRef.current;

    if (orderflowConnection.mode === 'off') {
      engine?.clearOrderflowData();
      if (useWorkspaceStore.getState().activeChartId === chart.id) {
        setActiveOrderbookDepth(null);
        setActiveLiquidationEvents([]);
      }
      return;
    }

    let nextProvider: IOrderflowProvider | null = null;
    if (orderflowConnection.mode === 'mock') {
      const mock = new MockOrderflowProvider();
      if (engine && engine.store.length > 0) {
        mock.setContextBars(chart.symbol, engine.store.getAllBars());
      }
      nextProvider = mock;
    } else if (orderflowConnection.mode === 'server') {
      const url = orderflowConnection.endpointUrl.trim();
      if (url) {
        nextProvider = new TradiyaCloudOrderflowProvider({
          baseUrl: url,
          apiKey: orderflowConnection.apiKey,
          fetchFn: getActiveProxyFetch(),
        });
      } else {
        engine?.clearOrderflowData();
      }
    }

    orderflowProviderRef.current = nextProvider;

    return () => {
      nextProvider?.dispose?.();
      if (orderflowProviderRef.current === nextProvider) {
        orderflowProviderRef.current = null;
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    orderflowConnection.mode,
    orderflowConnection.endpointUrl,
    orderflowConnection.apiKey,
  ]);

  // Debounced (150ms) REST fetch for orderflow overlays & right panel
  useEffect(() => {
    const provider = orderflowProviderRef.current;
    if (!provider || orderflowConnection.mode === 'off') return;

    const isActivePane = useWorkspaceStore.getState().activeChartId === chart.id;
    const panelNeedsData = isActivePane && rightTab === 'orderflow';
    if (!hasAnyOrderflowOverlayEnabled(overlay) && !panelNeedsData) {
      return;
    }

    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      if (controller.signal.aborted) return;
      const engine = engineRef.current;
      if (!engine || orderflowProviderRef.current !== provider) return;

      if (useWorkspaceStore.getState().activeChartId === chart.id) {
        setOrderflowStatus('loading');
      }

      const hmInterval = mapIntervalToHeatmapInterval(chart.interval);
      const stepSec = heatmapIntervalToSeconds(hmInterval);
      const bounds = viewportBoundsRef.current ?? engine.getViewportBounds();
      const nowSec = Math.floor(Date.now() / 1000);
      const from = bounds ? Math.floor(bounds.from) : nowSec - stepSec * 120;
      const rawTo = bounds ? Math.ceil(bounds.to) : nowSec;
      const to = rawTo > from ? rawTo : from + stepSec * 10;
      const priceMin = bounds?.priceMin;
      const priceMax = bounds?.priceMax;
      const exchanges = overlay.exchanges.length > 0 ? overlay.exchanges : undefined;

      const needDepth =
        overlay.showOrderbookHeatmap || overlay.showOrderbookWalls || panelNeedsData;
      const needLiqEvents = overlay.showLiquidationEvents || panelNeedsData;

      try {
        const tasks: Promise<void>[] = [];

        if (overlay.showOrderbookHeatmap) {
          tasks.push(
            provider
              .getOrderbookHeatmap(
                {
                  symbol: chart.symbol,
                  interval: hmInterval,
                  from,
                  to,
                  priceMin,
                  priceMax,
                  marketType: overlay.marketType,
                  exchanges,
                  minUsd: overlay.minUsdThreshold,
                  maxPriceBins: 600,
                },
                controller.signal,
              )
              .then((matrix) => {
                if (!controller.signal.aborted && engineRef.current === engine) {
                  engine.setOrderbookHeatmap(matrix);
                }
              }),
          );
        }

        if (overlay.showLiquidationHeatmap) {
          tasks.push(
            provider
              .getLiquidationHeatmap(
                {
                  symbol: chart.symbol,
                  interval: hmInterval,
                  from,
                  to,
                  priceMin,
                  priceMax,
                  window: overlay.liquidationWindow,
                  exchanges,
                  minUsd: overlay.minUsdThreshold,
                },
                controller.signal,
              )
              .then((matrix) => {
                if (!controller.signal.aborted && engineRef.current === engine) {
                  engine.setLiquidationHeatmap(matrix);
                }
              }),
          );
        }

        if (overlay.showLiquidationMap) {
          tasks.push(
            provider
              .getLiquidationMap(
                {
                  symbol: chart.symbol,
                  window: overlay.liquidationWindow,
                  exchanges,
                  priceMin,
                  priceMax,
                },
                controller.signal,
              )
              .then((snapshot) => {
                if (!controller.signal.aborted && engineRef.current === engine) {
                  engine.setLiquidationMap(snapshot);
                }
              }),
          );
        }

        if (needDepth) {
          tasks.push(
            provider
              .getOrderbookDepth({
                symbol: chart.symbol,
                marketType: overlay.marketType,
                exchanges,
                minUsd: overlay.minUsdThreshold,
                levels: 80,
              })
              .then((depth) => {
                if (controller.signal.aborted || engineRef.current !== engine) return;
                engine.setOrderbookDepth(depth);
                if (useWorkspaceStore.getState().activeChartId === chart.id) {
                  setActiveOrderbookDepth(depth);
                }
              }),
          );
        }

        if (needLiqEvents) {
          tasks.push(
            provider
              .getLiquidationEvents({
                symbol: chart.symbol,
                from,
                to,
                exchanges,
                minUsd: overlay.minUsdThreshold,
                limit: 80,
              })
              .then((events) => {
                if (controller.signal.aborted || engineRef.current !== engine) return;
                engine.setLiquidationEvents(events);
                if (useWorkspaceStore.getState().activeChartId === chart.id) {
                  setActiveLiquidationEvents(events);
                }
              }),
          );
        }

        const results = await Promise.allSettled(tasks);
        if (controller.signal.aborted) return;

        let fulfilledCount = 0;
        const errors: string[] = [];
        for (const res of results) {
          if (res.status === 'fulfilled') {
            fulfilledCount++;
          } else if (!isAbortError(res.reason)) {
            errors.push(
              res.reason instanceof Error
                ? res.reason.message
                : 'Orderflow request failed',
            );
          }
        }

        if (useWorkspaceStore.getState().activeChartId === chart.id) {
          if (tasks.length === 0 || fulfilledCount > 0) {
            setOrderflowStatus('connected');
          } else if (errors.length > 0) {
            setOrderflowStatus('error', errors[0]);
          }
        }
      } catch (err) {
        if (controller.signal.aborted || isAbortError(err)) return;
        if (useWorkspaceStore.getState().activeChartId === chart.id) {
          setOrderflowStatus(
            'error',
            err instanceof Error ? err.message : 'Orderflow request failed',
          );
        }
      }
    }, 150);

    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [
    chart.id,
    chart.symbol,
    chart.interval,
    orderflowConnection,
    overlay,
    viewportNonce,
    barsReadyNonce,
    isActive,
    rightTab,
    setActiveOrderbookDepth,
    setActiveLiquidationEvents,
    setOrderflowStatus,
  ]);

  // Real-time orderflow WebSocket/stream subscription (independent of viewport panning)
  useEffect(() => {
    const provider = orderflowProviderRef.current;
    if (!provider || orderflowConnection.mode === 'off') return;

    const isActivePane = useWorkspaceStore.getState().activeChartId === chart.id;
    const panelNeedsData = isActivePane && rightTab === 'orderflow';
    const hmInterval = mapIntervalToHeatmapInterval(chart.interval);
    const exchanges = overlay.exchanges.length > 0 ? overlay.exchanges : undefined;

    const subs: OrderflowStreamSub[] = [];
    if (overlay.showOrderbookHeatmap) {
      subs.push({
        channel: 'ob_heatmap_col',
        symbol: chart.symbol,
        interval: hmInterval,
        marketType: overlay.marketType,
        exchanges,
        minUsd: overlay.minUsdThreshold,
      });
    }
    if (overlay.showLiquidationHeatmap) {
      subs.push({
        channel: 'liq_heatmap_col',
        symbol: chart.symbol,
        interval: hmInterval,
        window: overlay.liquidationWindow,
        exchanges,
        minUsd: overlay.minUsdThreshold,
      });
    }
    if (overlay.showOrderbookWalls || panelNeedsData) {
      subs.push({
        channel: 'ob_depth',
        symbol: chart.symbol,
        marketType: overlay.marketType,
        exchanges,
        minUsd: overlay.minUsdThreshold,
      });
    }
    if (overlay.showLiquidationEvents || panelNeedsData) {
      subs.push({
        channel: 'liq_event',
        symbol: chart.symbol,
        exchanges,
        minUsd: overlay.minUsdThreshold,
      });
    }

    if (subs.length === 0) return;

    const unsub = provider.subscribeStream(subs, (msg) => {
      const engine = engineRef.current;
      if (!engine) return;
      const activeNow = useWorkspaceStore.getState().activeChartId === chart.id;

      switch (msg.type) {
        case 'ob_heatmap_col':
          engine.appendOrderbookHeatmapColumn(msg.column, {
            priceMin: msg.priceMin,
            priceStep: msg.priceStep,
            binCount: msg.binCount,
          });
          break;
        case 'liq_heatmap_col':
          engine.appendLiquidationHeatmapColumn(msg.column, {
            priceMin: msg.priceMin,
            priceStep: msg.priceStep,
            binCount: msg.binCount,
          });
          break;
        case 'ob_depth':
          engine.setOrderbookDepth(msg.data);
          if (activeNow) {
            setActiveOrderbookDepth(msg.data);
          }
          break;
        case 'liq_event':
          engine.appendLiquidationEvent(msg.data);
          if (activeNow) {
            appendActiveLiquidationEvent(msg.data);
          }
          break;
        case 'pong':
          break;
      }
    });

    return () => {
      unsub();
    };
  }, [
    chart.id,
    chart.symbol,
    chart.interval,
    orderflowConnection,
    overlay,
    isActive,
    rightTab,
    setActiveOrderbookDepth,
    appendActiveLiquidationEvent,
  ]);

  const isUp = legendBar ? legendBar.close >= legendBar.open : true;
  const change = legendBar ? legendBar.close - legendBar.open : 0;
  const changePct =
    legendBar && legendBar.open !== 0 ? (change / legendBar.open) * 100 : 0;

  const mainIndicators = chart.indicators.filter(
    (ind) => getIndicatorPaneId(ind) === 'main',
  );
  const mainPaneRect = paneRects.find((p) => p.isMain);
  const subPanes = paneRects.filter((p) => !p.isMain);
  const isFullscreenChart = fullscreenChartId === chart.id;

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

  useEffect(() => {
    setCustomToolbarPos(null);
  }, [selectedDrawing?.id]);

  useEffect(() => {
    return () => {
      toolbarDragCleanupRef.current?.();
      toolbarDragCleanupRef.current = null;
    };
  }, []);

  useLayoutEffect(() => {
    if (!selectedDrawing || !drawingToolbarRef.current) return;
    const w = drawingToolbarRef.current.offsetWidth;
    const h = drawingToolbarRef.current.offsetHeight;
    if (w > 0 && h > 0) {
      setToolbarSize((prev) => (prev.w === w && prev.h === h ? prev : { w, h }));
    }
  }, [selectedDrawing?.id, locale]);

  const drawingToolbarPos = useMemo(() => {
    if (
      !selectedDrawing ||
      !selectedDrawingBounds ||
      selectedDrawingBounds.id !== selectedDrawing.id
    ) {
      return null;
    }
    const {
      left: bLeft,
      top: bTop,
      bottom: bBottom,
      centerX,
      plotLeft,
      plotTop,
      plotWidth,
      plotHeight,
    } = selectedDrawingBounds;
    const margin = 12;
    const pad = 10;
    const w = toolbarSize.w;
    const h = toolbarSize.h;

    const minX = plotLeft + pad;
    const maxX = Math.max(minX, plotLeft + plotWidth - w - pad);
    const left = Math.round(Math.max(minX, Math.min(maxX, centerX - w * 0.5)));

    const minY = plotTop + pad;
    const maxY = Math.max(minY, plotTop + plotHeight - h - pad);
    const aboveTop = bTop - h - margin;
    const belowTop = bBottom + margin;

    let top: number;
    if (aboveTop >= minY) {
      top = aboveTop;
    } else if (belowTop <= maxY) {
      top = belowTop;
    } else {
      top = Math.max(minY, Math.min(maxY, bTop + margin));
    }

    return { left, top: Math.round(top) };
  }, [selectedDrawing, selectedDrawingBounds, toolbarSize]);

  const effectiveToolbarPos = customToolbarPos ?? drawingToolbarPos;

  const startToolbarDrag = (e: React.MouseEvent) => {
    if (e.button !== 0 || !effectiveToolbarPos) return;
    e.preventDefault();
    e.stopPropagation();
    toolbarDragCleanupRef.current?.();

    const startX = e.clientX;
    const startY = e.clientY;
    const origLeft = effectiveToolbarPos.left;
    const origTop = effectiveToolbarPos.top;

    const onMove = (ev: MouseEvent) => {
      const hostW = containerRef.current?.clientWidth ?? 800;
      const hostH = containerRef.current?.clientHeight ?? 500;
      const maxX = Math.max(8, hostW - toolbarSize.w - 8);
      const maxY = Math.max(8, hostH - toolbarSize.h - 8);
      const nextLeft = Math.round(Math.max(8, Math.min(maxX, origLeft + (ev.clientX - startX))));
      const nextTop = Math.round(Math.max(8, Math.min(maxY, origTop + (ev.clientY - startY))));
      setCustomToolbarPos({ left: nextLeft, top: nextTop });
    };

    const cleanup = () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', cleanup);
      if (toolbarDragCleanupRef.current === cleanup) {
        toolbarDragCleanupRef.current = null;
      }
    };

    toolbarDragCleanupRef.current = cleanup;
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', cleanup);
  };

  const handleQuickMarketOrder = (side: 'buy' | 'sell') => {
    const st = useWorkspaceStore.getState();
    if (st.activeTradingAccountId !== 'paper') {
      st.setBottomTab('trading');
      pushToast(
        t(locale, 'bottom.tradingPanel'),
        t(locale, 'exchange.quickOrderHint'),
        'info',
      );
      return;
    }
    const px =
      legendBar?.close ??
      st.lastPrices[chart.symbol] ??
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
        data-skin-cursor-zone="chart"
        className={`w-full h-full relative transition-opacity duration-200 ${
          loading ? 'opacity-55' : 'opacity-100'
        }`}
      />

      {/* Main Pane Top-Left Floating OHLCV + Main Indicators Legend */}
      {mainPaneRect && !mainPaneRect.collapsed && (
        <div
          style={{ top: `${mainPaneRect.top + 8}px` }}
          className={`pointer-events-none absolute ${legendLeftOffset} ${legendRightOffset} z-10 flex flex-col gap-1`}
        >
        {(showSymbolTitle || (legendBar && (showOhlcValues || showBarChangeValues || showVolumeInLegend))) && (
          <div
            key={`${chart.symbol}-${chart.interval}`}
            className="tv-animate-symbol flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-[13px] leading-tight"
          >
            {showSymbolTitle && (() => {
              const parsedSym = parseQualifiedSymbol(chart.symbol);
              const chartEx =
                dataSource === 'mock' ? undefined : (parsedSym.exchange ?? dataSource);
              const chartIsPerp = isPerpSymbol(chart.symbol);
              const isReplayingThis =
                replayState.active &&
                replayState.symbol?.toUpperCase() === chart.symbol.toUpperCase();
              return (
                <>
                  <span className="inline-flex items-center gap-1.5">
                    <CoinIcon symbol={chart.symbol} size={20} />
                    <span className="font-bold text-[15px] tracking-tight" style={{ color: 'var(--tv-text)' }}>
                      {getDisplayTicker(chart.symbol)}
                    </span>
                  </span>
                  <span className="text-[13px] font-medium" style={{ color: 'var(--tv-text-sec)' }}>
                    · {formatIntervalLabel(chart.interval, locale)}
                  </span>
                  <span
                    className="inline-flex items-center gap-1 text-[11px] px-1.5 py-0.5 rounded"
                    style={{
                      color: 'var(--tv-text-sec)',
                      border: '1px solid var(--tv-border)',
                    }}
                  >
                    {isReplayingThis ? (
                      t(locale, 'replay.title')
                    ) : chartEx ? (
                      <>
                        <ExchangeIcon exchange={chartEx} size={12} />
                        <span>{getExchangeDisplayName(chartEx)}</span>
                      </>
                    ) : (
                      t(locale, `topbar.sourceLabel.${dataSource}`)
                    )}
                  </span>
                  {!isReplayingThis && (
                    <span
                      className="text-[10px] font-semibold uppercase px-1.5 py-0.5 rounded"
                      style={{
                        backgroundColor: chartIsPerp
                          ? 'rgba(245, 158, 11, 0.14)'
                          : 'var(--tv-hover)',
                        color: chartIsPerp ? '#F59E0B' : 'var(--tv-text-sec)',
                      }}
                    >
                      {t(locale, chartIsPerp ? 'search.badgePerp' : 'search.badgeSpot')}
                    </span>
                  )}
                </>
              );
            })()}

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
                className="tv-animate-legend-in pointer-events-auto inline-flex items-center gap-2 w-fit px-1.5 py-0.5 rounded text-[12.5px] leading-none"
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
      )}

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
                    className="tv-animate-legend-in pointer-events-auto inline-flex items-center gap-2 w-fit px-1.5 py-0.5 rounded text-[12.5px] leading-none"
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
      {selectedDrawing && !hideAllDrawings && effectiveToolbarPos && (
        <div
          ref={drawingToolbarRef}
          className="tv-popover tv-animate-popover absolute z-20 flex items-center gap-1.5 px-2 py-1.5 rounded-[6px] select-none"
          style={{
            left: `${effectiveToolbarPos.left}px`,
            top: `${effectiveToolbarPos.top}px`,
          }}
          onMouseDown={(e) => e.stopPropagation()}
        >
          <button
            type="button"
            onMouseDown={startToolbarDrag}
            aria-label={locale === 'zh-CN' ? '拖动工具栏' : 'Drag toolbar'}
            className="flex items-center justify-center w-5 h-9 rounded-[4px] border-0 bg-transparent cursor-grab active:cursor-grabbing p-0 shrink-0"
            style={{ color: 'var(--tv-text-sec)' }}
          >
            <svg width="10" height="16" viewBox="0 0 10 14" fill="currentColor">
              <circle cx="3" cy="3" r="1.15" />
              <circle cx="7" cy="3" r="1.15" />
              <circle cx="3" cy="7" r="1.15" />
              <circle cx="7" cy="7" r="1.15" />
              <circle cx="3" cy="11" r="1.15" />
              <circle cx="7" cy="11" r="1.15" />
            </svg>
          </button>
          <span
            className="text-[13px] font-semibold pr-1 whitespace-nowrap"
            style={{ color: 'var(--tv-text-sec)' }}
          >
            {t(locale, `tool.${selectedDrawing.type}`)}
          </span>
          <div
            className="w-[1px] h-6 mx-0.5 shrink-0"
            style={{ backgroundColor: 'var(--tv-border)' }}
          />
          {DRAWING_COLORS.map((c) => {
            const activeColor = selectedDrawing.style.color === c;
            return (
              <button
                key={c}
                type="button"
                aria-label={c}
                onClick={() =>
                  engineRef.current?.updateDrawingStyle(selectedDrawing.id, { color: c })
                }
                className="w-6 h-6 rounded-[5px] cursor-pointer transition-transform hover:scale-105 shrink-0 border"
                style={{
                  backgroundColor: c,
                  borderColor: activeColor ? '#FFFFFF' : 'var(--tv-border)',
                  boxShadow: activeColor ? '0 0 0 1px var(--tv-accent)' : 'none',
                }}
              />
            );
          })}
          <div
            className="w-[1px] h-6 mx-0.5 shrink-0"
            style={{ backgroundColor: 'var(--tv-border)' }}
          />
          {[1, 2, 3].map((lw) => (
            <button
              key={lw}
              type="button"
              onClick={() =>
                engineRef.current?.updateDrawingStyle(selectedDrawing.id, {
                  lineWidth: lw,
                })
              }
              className={`tv-btn h-[38px] min-w-[38px] px-2.5 rounded-[5px] text-[13px] tabular-nums ${
                selectedDrawing.style.lineWidth === lw ? 'is-active' : ''
              }`}
            >
              {lw}px
            </button>
          ))}
          <div
            className="w-[1px] h-6 mx-0.5 shrink-0"
            style={{ backgroundColor: 'var(--tv-border)' }}
          />
          <button
            type="button"
            title={t(locale, 'chart.drawProps')}
            aria-label={t(locale, 'chart.drawProps')}
            onClick={() =>
              setEditingDrawing({
                chartId: chart.id,
                symbol: chart.symbol,
                drawingId: selectedDrawing.id,
              })
            }
            className="tv-btn w-[38px] h-[38px] p-0 rounded-[5px]"
          >
            <IconSettings size={18} />
          </button>
          <button
            type="button"
            title={t(locale, selectedDrawing.locked ? 'chart.unlock' : 'chart.lock')}
            aria-label={t(locale, selectedDrawing.locked ? 'chart.unlock' : 'chart.lock')}
            onClick={() => engineRef.current?.toggleDrawingLocked(selectedDrawing.id)}
            className={`tv-btn w-[38px] h-[38px] p-0 rounded-[5px] ${
              selectedDrawing.locked ? 'is-active' : ''
            }`}
          >
            {selectedDrawing.locked ? <IconLock size={18} /> : <IconUnlock size={18} />}
          </button>
          <button
            type="button"
            title={t(locale, 'chart.clone')}
            aria-label={t(locale, 'chart.clone')}
            onClick={() => engineRef.current?.cloneDrawing(selectedDrawing.id)}
            className="tv-btn w-[38px] h-[38px] p-0 rounded-[5px]"
          >
            <IconCopy size={18} />
          </button>
          <button
            type="button"
            title={t(locale, 'common.delete')}
            aria-label={t(locale, 'common.delete')}
            onClick={() => engineRef.current?.deleteSelectedDrawing()}
            className="tv-btn w-[38px] h-[38px] p-0 rounded-[5px]"
            style={{ color: 'var(--tv-down)' }}
          >
            <IconTrash size={18} />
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

      {/* Top-Right Per-Pane Controls (Move Up/Down, Solo Pane, Fullscreen) */}
      {paneRects.map((paneRect, paneIdx) => {
        const alwaysVisible = Boolean(paneRect.maximized) || isFullscreenChart;
        const canMulti = paneRects.length > 1;
        return (
          <div
            key={`pane_ctrl_${paneRect.id}`}
            className={`tv-popover absolute z-20 flex items-center gap-0.5 px-1 py-0.5 rounded-[5px] transition-opacity ${
              alwaysVisible ? 'opacity-100' : 'opacity-0 group-hover/chart:opacity-100'
            }`}
            style={{
              top: `${paneRect.top + 6}px`,
              right: appearance.priceAxisSide === 'right' ? '80px' : '10px',
            }}
            onMouseDown={(e) => e.stopPropagation()}
          >
            {canMulti && !paneRect.maximized && (
              <>
                <button
                  type="button"
                  disabled={paneIdx === 0}
                  title={t(locale, 'chart.movePaneUp')}
                  aria-label={t(locale, 'chart.movePaneUp')}
                  onClick={() => engineRef.current?.movePane(paneRect.id, 'up')}
                  className="tv-btn !w-7 !h-7 p-0 rounded-[4px]"
                >
                  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M12 19V5M6 11l6-6 6 6" />
                  </svg>
                </button>
                <button
                  type="button"
                  disabled={paneIdx === paneRects.length - 1}
                  title={t(locale, 'chart.movePaneDown')}
                  aria-label={t(locale, 'chart.movePaneDown')}
                  onClick={() => engineRef.current?.movePane(paneRect.id, 'down')}
                  className="tv-btn !w-7 !h-7 p-0 rounded-[4px]"
                >
                  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M12 5v14M6 13l6 6 6-6" />
                  </svg>
                </button>
              </>
            )}

            {(canMulti || paneRect.maximized) && (
              <button
                type="button"
                title={t(locale, paneRect.maximized ? 'chart.restorePane' : 'chart.soloPane')}
                aria-label={t(locale, paneRect.maximized ? 'chart.restorePane' : 'chart.soloPane')}
                onClick={() => engineRef.current?.toggleMaximizePane(paneRect.id)}
                className={`tv-btn !w-7 !h-7 p-0 rounded-[4px] ${
                  paneRect.maximized ? 'is-active' : ''
                }`}
              >
                {paneRect.maximized ? (
                  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M4 14h6v6M20 10h-6V4M14 10l7-7M10 14l-7 7" />
                  </svg>
                ) : (
                  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                    <rect x="4" y="4" width="16" height="16" rx="1.5" />
                    <path d="M9 15l6-6M11 9h4v4" />
                  </svg>
                )}
              </button>
            )}

            <button
              type="button"
              title={t(locale, isFullscreenChart ? 'chart.exitFullscreen' : 'chart.fullscreen')}
              aria-label={t(locale, isFullscreenChart ? 'chart.exitFullscreen' : 'chart.fullscreen')}
              onClick={() => toggleFullscreenChart(chart.id)}
              className={`tv-btn !w-7 !h-7 p-0 rounded-[4px] ${
                isFullscreenChart ? 'is-active' : ''
              }`}
            >
              {isFullscreenChart ? (
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M8 3v3a2 2 0 0 1-2 2H3M21 8h-3a2 2 0 0 1-2-2V3M3 16h3a2 2 0 0 1 2 2v3M16 21v-3a2 2 0 0 1 2-2h3" />
                </svg>
              ) : (
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M15 3h6v6M9 21H3v-6M21 3l-7 7M3 21l7-7" />
                </svg>
              )}
            </button>
          </div>
        );
      })}

      {/* Per-Pane A (Auto) and L (Logarithmic) Quick Buttons positioned cleanly at the bottom of EACH pane's price scale */}
      {scaleButtonsMode !== 'never' &&
        paneRects
          .filter((p) => !p.collapsed && p.height >= 40)
          .map((paneRect) => (
          <div
            key={`scale_${paneRect.id}`}
            className={`absolute z-10 flex items-center justify-center gap-0.5 rounded px-1 py-0.5 transition-opacity ${
              scaleButtonsMode === 'hover'
                ? 'opacity-0 group-hover/chart:opacity-100'
                : 'opacity-100'
            }`}
            style={{
              top: `${paneRect.top + paneRect.height - 24}px`,
              width: appearance.priceAxisSide === 'none' ? undefined : '70px',
              right:
                appearance.priceAxisSide === 'right'
                  ? '2px'
                  : appearance.priceAxisSide === 'none'
                    ? '8px'
                    : undefined,
              left: appearance.priceAxisSide === 'left' ? '2px' : undefined,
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

      {/* Bottom Corner Percentage (%) Toggle */}
      {appearance.priceAxisSide !== 'none' && (
        <div
          className="absolute bottom-[4px] z-10 flex items-center justify-center rounded"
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
            className={`px-2.5 h-5 text-[11px] font-semibold rounded border-0 cursor-pointer bg-transparent flex items-center justify-center ${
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
      {displayedContextMenu && ctxPresence.mounted && (
        <ChartContextMenu
          x={displayedContextMenu.x}
          y={displayedContextMenu.y}
          price={displayedContextMenu.price}
          symbol={chart.symbol}
          drawing={displayedContextMenu.drawing}
          locale={locale}
          exiting={ctxPresence.exiting}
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
