import { useState, useEffect } from 'react';
import { t } from '../i18n/translations';
import {
  chartInstanceRegistry,
  hybridDatafeed,
  paperEngine,
  useWorkspaceStore,
  type RightTab,
} from '../stores/workspaceStore';
import {
  IconAlert,
  IconChevronDown,
  IconChevronUp,
  IconClose,
  IconDataWindow,
  IconEye,
  IconEyeOff,
  IconLayers,
  IconTrash,
  IconWatchlist,
} from '../components/Icons';
import { DataWindowPanel } from '../components/DataWindowPanel';
import {
  CoinAvatar,
  SymbolDetailsCard,
  formatSignedPriceChange,
  formatSymbolPrice,
} from '../components/SymbolDetailsCard';

const RAIL_TABS: Array<{
  id: Exclude<RightTab, null>;
  titleKey: string;
  renderIcon: () => React.ReactNode;
}> = [
  {
    id: 'watchlist',
    titleKey: 'right.watchlist',
    renderIcon: () => <IconWatchlist size={20} />,
  },
  {
    id: 'alerts',
    titleKey: 'right.alerts',
    renderIcon: () => <IconAlert size={20} />,
  },
  {
    id: 'dataWindow',
    titleKey: 'right.dataWindow',
    renderIcon: () => <IconDataWindow size={20} />,
  },
  {
    id: 'objects',
    titleKey: 'right.objects',
    renderIcon: () => <IconLayers size={20} />,
  },
];

export function RightPanel() {
  const rightTab = useWorkspaceStore((s) => s.rightTab);
  const rightWidth = useWorkspaceStore((s) => s.rightWidth);
  const watchlist = useWorkspaceStore((s) => s.watchlist);
  const tickers = useWorkspaceStore((s) => s.tickers);
  const lastPrices = useWorkspaceStore((s) => s.lastPrices);
  const alerts = useWorkspaceStore((s) => s.alerts);
  const alertHistory = useWorkspaceStore((s) => s.alertHistory);
  const activeChartId = useWorkspaceStore((s) => s.activeChartId);
  const charts = useWorkspaceStore((s) => s.charts);
  const drawingsBySymbol = useWorkspaceStore((s) => s.drawingsBySymbol);
  const locale = useWorkspaceStore((s) => s.appearance.locale);

  const setRightTab = useWorkspaceStore((s) => s.setRightTab);
  const setRightWidth = useWorkspaceStore((s) => s.setRightWidth);
  const setActiveSymbol = useWorkspaceStore((s) => s.setActiveSymbol);
  const addWatchlistSymbol = useWorkspaceStore((s) => s.addWatchlistSymbol);
  const removeWatchlistSymbol = useWorkspaceStore((s) => s.removeWatchlistSymbol);
  const upsertTickers = useWorkspaceStore((s) => s.upsertTickers);
  const removeAlertRule = useWorkspaceStore((s) => s.removeAlertRule);
  const toggleAlertRule = useWorkspaceStore((s) => s.toggleAlertRule);
  const setAlertModalOpen = useWorkspaceStore((s) => s.setAlertModalOpen);
  const toggleIndicatorVisibility = useWorkspaceStore((s) => s.toggleIndicatorVisibility);
  const removeIndicatorFromActive = useWorkspaceStore((s) => s.removeIndicatorFromActive);
  const setDrawingsForSymbol = useWorkspaceStore((s) => s.setDrawingsForSymbol);
  const syncPaperAccount = useWorkspaceStore((s) => s.syncPaperAccount);
  const pushToast = useWorkspaceStore((s) => s.pushToast);

  const [newSym, setNewSym] = useState('');
  const [cryptoExpanded, setCryptoExpanded] = useState(true);
  const [detailsHeight, setDetailsHeight] = useState(290);

  const activeChart = charts.find((c) => c.id === activeChartId) ?? charts[0];
  const drawings = drawingsBySymbol[activeChart.symbol] ?? [];

  // Subscribe to watchlist tickers
  useEffect(() => {
    let cancelled = false;
    hybridDatafeed
      .getTickers?.(watchlist)
      .then((list) => {
        if (!cancelled && list.length > 0) upsertTickers(list);
      })
      .catch(() => {});

    const unsub =
      hybridDatafeed.subscribeTickers?.(watchlist, (ticker) => {
        if (!cancelled) upsertTickers([ticker]);
      }) ?? (() => {});

    return () => {
      cancelled = true;
      unsub();
    };
  }, [watchlist, upsertTickers]);

  const startHorizontalResize = (e: React.MouseEvent) => {
    e.preventDefault();
    const startX = e.clientX;
    const startW = rightWidth;
    const onMove = (ev: MouseEvent) => {
      setRightWidth(startW + (startX - ev.clientX));
    };
    const onUp = () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  };

  const startDetailsResize = (e: React.MouseEvent) => {
    e.preventDefault();
    const startY = e.clientY;
    const startH = detailsHeight;
    const onMove = (ev: MouseEvent) => {
      const next = Math.max(180, Math.min(440, startH + (startY - ev.clientY)));
      setDetailsHeight(next);
    };
    const onUp = () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  };

  const handleQuickTrade = (side: 'buy' | 'sell', price: number) => {
    const execPrice =
      Number.isFinite(price) && price > 0
        ? price
        : lastPrices[activeChart.symbol] ?? tickers[activeChart.symbol]?.lastPrice ?? 0;
    if (!Number.isFinite(execPrice) || execPrice <= 0) return;

    try {
      paperEngine.placeOrder(
        {
          symbol: activeChart.symbol,
          side,
          type: 'market',
          quantity: 0.1,
        },
        execPrice,
      );
      syncPaperAccount();
      const sideLabel =
        side === 'buy'
          ? locale === 'zh-CN'
            ? '买入'
            : 'Buy'
          : locale === 'zh-CN'
            ? '卖出'
            : 'Sell';
      pushToast(
        locale === 'zh-CN' ? '快捷下单已成交' : 'Quick Order Filled',
        `${sideLabel} 0.1 ${activeChart.symbol} @ ${formatSymbolPrice(execPrice)}`,
        'trade',
      );
    } catch {
      // Ignore invalid order inputs
    }
  };

  const drawerTitle =
    rightTab === 'watchlist'
      ? t(locale, 'right.watchlist')
      : rightTab === 'alerts'
        ? t(locale, 'right.alerts')
        : rightTab === 'dataWindow'
          ? t(locale, 'right.dataWindow')
          : rightTab === 'objects'
            ? t(locale, 'right.objects')
            : '';

  return (
    <div className="flex shrink-0 h-full select-none">
      {/* Resizable Drawer */}
      {rightTab !== null && (
        <div
          className="relative h-full flex flex-col shrink-0"
          style={{
            width: `${rightWidth}px`,
            backgroundColor: 'var(--tv-surface)',
            borderLeft: '1px solid var(--tv-border)',
          }}
        >
          {/* Left width resize handle */}
          <div
            onMouseDown={startHorizontalResize}
            className="absolute top-0 left-0 w-1 h-full cursor-col-resize hover:bg-[var(--tv-accent)] z-10 transition-colors"
          />

          {/* Drawer Header */}
          <div
            className="h-9 px-3 flex items-center justify-between shrink-0"
            style={{ borderBottom: '1px solid var(--tv-border)' }}
          >
            <span className="font-semibold text-[12px] tracking-tight">
              {drawerTitle}
            </span>
            <button
              type="button"
              onClick={() => setRightTab(rightTab)}
              title={t(locale, 'common.close')}
              className="tv-btn h-6 w-6 p-0"
            >
              <IconClose size={13} />
            </button>
          </div>

          {/* Watchlist + Symbol Details Card */}
          {rightTab === 'watchlist' && (
            <div className="flex-1 flex flex-col min-h-0">
              {/* Top Add Symbol Bar */}
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  if (newSym.trim()) {
                    addWatchlistSymbol(newSym);
                    setNewSym('');
                  }
                }}
                className="p-2 flex gap-1 shrink-0"
                style={{ borderBottom: '1px solid var(--tv-border)' }}
              >
                <input
                  value={newSym}
                  onChange={(e) => setNewSym(e.target.value)}
                  placeholder={t(locale, 'watchlist.addPlaceholder')}
                  className="tv-input flex-1 min-w-0 text-[11px]"
                />
                <button type="submit" className="tv-btn px-2 text-[11px] is-active shrink-0">
                  {t(locale, 'watchlist.addBtn')}
                </button>
              </form>

              {/* 4-Column Table Header */}
              <div
                className="grid grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)_minmax(0,0.85fr)_minmax(0,0.9fr)] gap-1 px-2.5 py-1.5 text-[10px] font-medium shrink-0"
                style={{
                  color: 'var(--tv-text-sec)',
                  borderBottom: '1px solid var(--tv-border)',
                }}
              >
                <span>{t(locale, 'watchlist.col.symbol')}</span>
                <span className="text-right">{t(locale, 'watchlist.col.last')}</span>
                <span className="text-right">{t(locale, 'watchlist.col.chg')}</span>
                <span className="text-right">{t(locale, 'watchlist.col.chgPct')}</span>
              </div>

              {/* Scrollable Watchlist Body */}
              <div className="flex-1 min-h-0 overflow-y-auto">
                {/* Collapsible Crypto Group Header */}
                <button
                  type="button"
                  onClick={() => setCryptoExpanded((v) => !v)}
                  className="w-full px-2.5 py-1.5 flex items-center justify-between border-0 cursor-pointer text-[10px] font-semibold tracking-wide hover:bg-[var(--tv-hover)] transition-colors"
                  style={{
                    backgroundColor: 'var(--tv-bg)',
                    color: 'var(--tv-text-sec)',
                    borderBottom: '1px solid var(--tv-border)',
                  }}
                >
                  <span className="flex items-center gap-1">
                    {cryptoExpanded ? (
                      <IconChevronDown size={11} />
                    ) : (
                      <IconChevronUp size={11} />
                    )}
                    <span>{t(locale, 'watchlist.group.crypto')}</span>
                  </span>
                  <span className="tabular-nums">{watchlist.length}</span>
                </button>

                {cryptoExpanded &&
                  watchlist.map((sym) => {
                    const ticker = tickers[sym];
                    const livePx = ticker?.lastPrice ?? lastPrices[sym];
                    const chg = ticker?.priceChange ?? 0;
                    const pct = ticker?.priceChangePercent ?? 0;
                    const isUp = pct >= 0;
                    const isSelected = activeChart.symbol === sym;

                    return (
                      <div
                        key={sym}
                        onClick={() => setActiveSymbol(sym)}
                        className="group relative grid grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)_minmax(0,0.85fr)_minmax(0,0.9fr)] gap-1 items-center px-2.5 py-1.5 cursor-pointer text-[11px] tabular-nums hover:bg-[var(--tv-hover)] transition-colors"
                        style={{
                          backgroundColor: isSelected ? 'var(--tv-accent-soft)' : undefined,
                          boxShadow: isSelected
                            ? 'inset 0 0 0 1px var(--tv-accent)'
                            : undefined,
                          borderBottom: '1px solid var(--tv-border)',
                        }}
                      >
                        <div className="flex items-center gap-1.5 min-w-0">
                          <CoinAvatar symbol={sym} size={17} />
                          <span className="font-semibold truncate" title={sym}>
                            {sym}
                          </span>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              removeWatchlistSymbol(sym);
                            }}
                            className="opacity-0 group-hover:opacity-100 text-[var(--tv-text-sec)] hover:text-[var(--tv-down)] border-0 bg-transparent cursor-pointer p-0 shrink-0"
                            title={t(locale, 'watchlist.remove')}
                          >
                            <IconClose size={10} />
                          </button>
                        </div>

                        <span className="text-right font-medium truncate">
                          {formatSymbolPrice(livePx)}
                        </span>

                        <span
                          className="text-right font-medium truncate"
                          style={{ color: ticker ? (isUp ? 'var(--tv-up)' : 'var(--tv-down)') : 'var(--tv-text-sec)' }}
                        >
                          {ticker ? formatSignedPriceChange(chg) : '—'}
                        </span>

                        <span
                          className="text-right font-semibold truncate"
                          style={{ color: ticker ? (isUp ? 'var(--tv-up)' : 'var(--tv-down)') : 'var(--tv-text-sec)' }}
                        >
                          {ticker ? `${isUp ? '+' : ''}${pct.toFixed(2)}%` : '—'}
                        </span>
                      </div>
                    );
                  })}
              </div>

              {/* Draggable Horizontal Divider */}
              <div
                onMouseDown={startDetailsResize}
                className="h-1.5 shrink-0 cursor-row-resize flex items-center justify-center group hover:bg-[var(--tv-accent-soft)] transition-colors"
                style={{
                  borderTop: '1px solid var(--tv-border)',
                  borderBottom: '1px solid var(--tv-border)',
                  backgroundColor: 'var(--tv-bg)',
                }}
              >
                <span
                  className="w-8 h-0.5 rounded-full group-hover:bg-[var(--tv-accent)] transition-colors"
                  style={{ backgroundColor: 'var(--tv-border)' }}
                />
              </div>

              {/* Bottom Symbol Details Card */}
              <div
                className="shrink-0 min-h-0"
                style={{ height: `${detailsHeight}px` }}
              >
                <SymbolDetailsCard
                  symbol={activeChart.symbol}
                  ticker={tickers[activeChart.symbol]}
                  lastPrice={lastPrices[activeChart.symbol]}
                  locale={locale}
                  onQuickTrade={handleQuickTrade}
                />
              </div>
            </div>
          )}

          {/* Alerts Content */}
          {rightTab === 'alerts' && (
            <div className="flex-1 flex flex-col min-h-0 overflow-y-auto p-2.5 gap-2">
              <button
                type="button"
                onClick={() => setAlertModalOpen(true)}
                className="tv-btn w-full is-active text-[11px]"
              >
                {t(locale, 'alerts.createBtn')}
              </button>

              <div
                className="text-[11px] font-semibold mt-1"
                style={{ color: 'var(--tv-text-sec)' }}
              >
                {t(locale, 'alerts.activeRules')} ({alerts.length})
              </div>
              {alerts.length === 0 ? (
                <div
                  className="text-[11px] py-4 text-center"
                  style={{ color: 'var(--tv-text-sec)' }}
                >
                  {t(locale, 'alerts.empty')}
                </div>
              ) : (
                <div className="flex flex-col gap-1.5">
                  {alerts.map((rule) => (
                    <div
                      key={rule.id}
                      className="p-2 rounded flex items-center justify-between gap-2 text-[11px]"
                      style={{
                        backgroundColor: 'var(--tv-bg)',
                        border: '1px solid var(--tv-border)',
                      }}
                    >
                      <div className="min-w-0">
                        <div className="font-semibold truncate">
                          {rule.symbol} · {rule.interval}
                        </div>
                        <div
                          className="tabular-nums truncate"
                          style={{ color: 'var(--tv-text-sec)' }}
                        >
                          {t(locale, `alerts.cond.${rule.condition}`)} {rule.targetValue}
                        </div>
                      </div>
                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          onClick={() => toggleAlertRule(rule.id)}
                          className={`tv-btn h-6 px-1.5 text-[10px] ${
                            rule.active ? 'is-active' : ''
                          }`}
                        >
                          {rule.active
                            ? locale === 'zh-CN'
                              ? '启用'
                              : 'ON'
                            : locale === 'zh-CN'
                              ? '停用'
                              : 'OFF'}
                        </button>
                        <button
                          type="button"
                          onClick={() => removeAlertRule(rule.id)}
                          title={t(locale, 'common.delete')}
                          className="tv-btn h-6 w-6 p-0"
                        >
                          <IconTrash size={12} />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}

              {alertHistory.length > 0 && (
                <>
                  <div
                    className="text-[11px] font-semibold mt-2"
                    style={{ color: 'var(--tv-text-sec)' }}
                  >
                    {t(locale, 'alerts.triggeredLog')}
                  </div>
                  <div className="flex flex-col gap-1">
                    {alertHistory.slice(0, 15).map((ev, i) => (
                      <div
                        key={i}
                        className="p-1.5 rounded text-[11px] tabular-nums"
                        style={{
                          backgroundColor: 'var(--tv-bg)',
                          border: '1px solid var(--tv-border)',
                        }}
                      >
                        <span className="font-semibold">{ev.symbol}</span> @{' '}
                        {formatSymbolPrice(ev.actualPrice)}
                        <div
                          className="text-[10px]"
                          style={{ color: 'var(--tv-text-sec)' }}
                        >
                          {new Date(ev.triggeredAt).toLocaleTimeString()}
                        </div>
                      </div>
                    ))}
                  </div>
                </>
              )}
            </div>
          )}

          {/* Data Window Content */}
          {rightTab === 'dataWindow' && <DataWindowPanel />}

          {/* Object Tree Content */}
          {rightTab === 'objects' && (
            <div className="flex-1 flex flex-col min-h-0 overflow-y-auto p-2.5 gap-2">
              <div
                className="text-[11px] font-semibold"
                style={{ color: 'var(--tv-text-sec)' }}
              >
                {t(locale, 'objects.indicators')} ({activeChart.indicators.length})
              </div>
              {activeChart.indicators.map((ind) => (
                <div
                  key={ind.id}
                  className="px-2 py-1.5 rounded flex items-center justify-between text-[11px]"
                  style={{
                    backgroundColor: 'var(--tv-bg)',
                    border: '1px solid var(--tv-border)',
                  }}
                >
                  <span className="truncate">{ind.name}</span>
                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      onClick={() => toggleIndicatorVisibility(ind.id)}
                      title={
                        ind.visible
                          ? t(locale, 'chart.hideInd')
                          : t(locale, 'chart.showInd')
                      }
                      className="tv-btn h-6 w-6 p-0"
                    >
                      {ind.visible ? <IconEye size={12} /> : <IconEyeOff size={12} />}
                    </button>
                    <button
                      type="button"
                      onClick={() => removeIndicatorFromActive(ind.id)}
                      title={t(locale, 'chart.removeInd')}
                      className="tv-btn h-6 w-6 p-0"
                    >
                      <IconTrash size={12} />
                    </button>
                  </div>
                </div>
              ))}

              <div
                className="text-[11px] font-semibold mt-2"
                style={{ color: 'var(--tv-text-sec)' }}
              >
                {t(locale, 'objects.drawingsOn')} · {activeChart.symbol} ({drawings.length})
              </div>
              {drawings.length === 0 ? (
                <div
                  className="text-[11px] py-2"
                  style={{ color: 'var(--tv-text-sec)' }}
                >
                  {t(locale, 'objects.noDrawings')}
                </div>
              ) : (
                drawings.map((d) => (
                  <div
                    key={d.id}
                    onClick={() =>
                      chartInstanceRegistry.get(activeChart.id)?.selectDrawing(d.id)
                    }
                    className="px-2 py-1.5 rounded flex items-center justify-between text-[11px] cursor-pointer hover:bg-[var(--tv-hover)] transition-colors"
                    style={{
                      backgroundColor: 'var(--tv-bg)',
                      border: '1px solid var(--tv-border)',
                    }}
                  >
                    <div className="flex items-center gap-1.5 min-w-0">
                      <span
                        className="w-2.5 h-2.5 rounded-full shrink-0"
                        style={{ backgroundColor: d.style.color }}
                      />
                      <span className="truncate">{t(locale, `tool.${d.type}`)}</span>
                    </div>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        const next = drawings.filter((item) => item.id !== d.id);
                        setDrawingsForSymbol(activeChart.symbol, next);
                      }}
                      title={t(locale, 'common.delete')}
                      className="tv-btn h-6 w-6 p-0 shrink-0"
                    >
                      <IconTrash size={12} />
                    </button>
                  </div>
                ))
              )}
            </div>
          )}
        </div>
      )}

      {/* Right 44px Vertical Icon Rail */}
      <aside
        className="w-[44px] shrink-0 flex flex-col items-center py-2 px-0.5 gap-1.5"
        style={{
          backgroundColor: 'var(--tv-surface)',
          borderLeft: '1px solid var(--tv-border)',
        }}
      >
        {RAIL_TABS.map((tab) => {
          const title = t(locale, tab.titleKey);
          const isActive = rightTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              title={title}
              aria-label={title}
              onClick={() => setRightTab(tab.id)}
              className={`tv-icon-btn !w-[38px] !h-[38px] ${
                isActive ? 'is-active' : ''
              }`}
            >
              {tab.renderIcon()}
            </button>
          );
        })}
      </aside>
    </div>
  );
}
