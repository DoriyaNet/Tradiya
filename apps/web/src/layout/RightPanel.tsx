import { useEffect, useState } from 'react';
import {
  chartInstanceRegistry,
  hybridDatafeed,
  useWorkspaceStore,
} from '../stores/workspaceStore';
import {
  IconAlert,
  IconClose,
  IconEye,
  IconEyeOff,
  IconLayers,
  IconTrash,
  IconWatchlist,
} from '../components/Icons';

export function RightPanel() {
  const rightTab = useWorkspaceStore((s) => s.rightTab);
  const rightWidth = useWorkspaceStore((s) => s.rightWidth);
  const watchlist = useWorkspaceStore((s) => s.watchlist);
  const tickers = useWorkspaceStore((s) => s.tickers);
  const alerts = useWorkspaceStore((s) => s.alerts);
  const alertHistory = useWorkspaceStore((s) => s.alertHistory);
  const activeChartId = useWorkspaceStore((s) => s.activeChartId);
  const charts = useWorkspaceStore((s) => s.charts);
  const drawingsBySymbol = useWorkspaceStore((s) => s.drawingsBySymbol);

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

  const [newSym, setNewSym] = useState('');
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

  const startResize = (e: React.MouseEvent) => {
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
          {/* Left resize handle */}
          <div
            onMouseDown={startResize}
            className="absolute top-0 left-0 w-1 h-full cursor-col-resize hover:bg-[var(--tv-accent)] z-10"
          />

          {/* Drawer Header */}
          <div
            className="h-9 px-3 flex items-center justify-between shrink-0"
            style={{ borderBottom: '1px solid var(--tv-border)' }}
          >
            <span className="font-semibold text-[12px]">
              {rightTab === 'watchlist'
                ? 'Watchlist'
                : rightTab === 'alerts'
                  ? 'Alerts'
                  : 'Object Tree'}
            </span>
            <button
              type="button"
              onClick={() => setRightTab(rightTab)}
              className="tv-btn h-6 w-6 p-0"
            >
              <IconClose size={13} />
            </button>
          </div>

          {/* Watchlist Content */}
          {rightTab === 'watchlist' && (
            <div className="flex-1 flex flex-col min-h-0">
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  if (newSym.trim()) {
                    addWatchlistSymbol(newSym);
                    setNewSym('');
                  }
                }}
                className="p-2 flex gap-1"
                style={{ borderBottom: '1px solid var(--tv-border)' }}
              >
                <input
                  value={newSym}
                  onChange={(e) => setNewSym(e.target.value)}
                  placeholder="Add symbol (e.g. ADAUSDT)"
                  className="tv-input flex-1 min-w-0 text-[11px]"
                />
                <button type="submit" className="tv-btn px-2 text-[11px] is-active">
                  Add
                </button>
              </form>

              <div
                className="grid grid-cols-3 px-3 py-1.5 text-[10px] font-medium"
                style={{
                  color: 'var(--tv-text-sec)',
                  borderBottom: '1px solid var(--tv-border)',
                }}
              >
                <span>Symbol</span>
                <span className="text-right">Last</span>
                <span className="text-right">Chg%</span>
              </div>

              <div className="flex-1 overflow-y-auto">
                {watchlist.map((sym) => {
                  const t = tickers[sym];
                  const pct = t?.priceChangePercent ?? 0;
                  const isUp = pct >= 0;
                  const isSelected = activeChart.symbol === sym;
                  return (
                    <div
                      key={sym}
                      onClick={() => setActiveSymbol(sym)}
                      className="group grid grid-cols-3 items-center px-3 py-1.5 cursor-pointer text-[12px] tabular-nums"
                      style={{
                        backgroundColor: isSelected ? 'var(--tv-accent-soft)' : 'transparent',
                        borderBottom: '1px solid var(--tv-border)',
                      }}
                    >
                      <div className="flex items-center gap-1 min-w-0">
                        <span className="font-medium truncate">{sym}</span>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            removeWatchlistSymbol(sym);
                          }}
                          className="opacity-0 group-hover:opacity-100 text-[var(--tv-text-sec)] hover:text-[var(--tv-down)] border-0 bg-transparent cursor-pointer p-0"
                          title="Remove from watchlist"
                        >
                          <IconClose size={11} />
                        </button>
                      </div>
                      <span className="text-right font-medium">
                        {t
                          ? t.lastPrice >= 100
                            ? t.lastPrice.toFixed(2)
                            : t.lastPrice.toFixed(4)
                          : '—'}
                      </span>
                      <span
                        className="text-right font-medium"
                        style={{ color: isUp ? 'var(--tv-up)' : 'var(--tv-down)' }}
                      >
                        {t ? `${isUp ? '+' : ''}${pct.toFixed(2)}%` : '—'}
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* Alerts Content */}
          {rightTab === 'alerts' && (
            <div className="flex-1 flex flex-col min-h-0 overflow-y-auto p-2 gap-2">
              <button
                type="button"
                onClick={() => setAlertModalOpen(true)}
                className="tv-btn w-full is-active text-[11px]"
              >
                + Create Alert
              </button>

              <div className="text-[11px] font-semibold mt-1" style={{ color: 'var(--tv-text-sec)' }}>
                Active Rules ({alerts.length})
              </div>
              {alerts.length === 0 ? (
                <div className="text-[11px] py-3 text-center" style={{ color: 'var(--tv-text-sec)' }}>
                  No alerts yet. Click "+ Create Alert" above.
                </div>
              ) : (
                <div className="flex flex-col gap-1">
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
                        <div className="font-semibold">
                          {rule.symbol} · {rule.interval}
                        </div>
                        <div className="tabular-nums" style={{ color: 'var(--tv-text-sec)' }}>
                          {rule.condition} {rule.targetValue}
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
                          {rule.active ? 'ON' : 'OFF'}
                        </button>
                        <button
                          type="button"
                          onClick={() => removeAlertRule(rule.id)}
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
                  <div className="text-[11px] font-semibold mt-2" style={{ color: 'var(--tv-text-sec)' }}>
                    Triggered Log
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
                        <span className="font-semibold">{ev.symbol}</span> @ {ev.actualPrice.toFixed(2)}
                        <div className="text-[10px]" style={{ color: 'var(--tv-text-sec)' }}>
                          {new Date(ev.triggeredAt).toLocaleTimeString()}
                        </div>
                      </div>
                    ))}
                  </div>
                </>
              )}
            </div>
          )}

          {/* Object Tree Content */}
          {rightTab === 'objects' && (
            <div className="flex-1 flex flex-col min-h-0 overflow-y-auto p-2 gap-2">
              <div className="text-[11px] font-semibold" style={{ color: 'var(--tv-text-sec)' }}>
                Indicators ({activeChart.indicators.length})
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
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => toggleIndicatorVisibility(ind.id)}
                      className="tv-btn h-6 w-6 p-0"
                    >
                      {ind.visible ? <IconEye size={12} /> : <IconEyeOff size={12} />}
                    </button>
                    <button
                      type="button"
                      onClick={() => removeIndicatorFromActive(ind.id)}
                      className="tv-btn h-6 w-6 p-0"
                    >
                      <IconTrash size={12} />
                    </button>
                  </div>
                </div>
              ))}

              <div className="text-[11px] font-semibold mt-2" style={{ color: 'var(--tv-text-sec)' }}>
                Drawings on {activeChart.symbol} ({drawings.length})
              </div>
              {drawings.length === 0 ? (
                <div className="text-[11px] py-2" style={{ color: 'var(--tv-text-sec)' }}>
                  No drawings on this symbol.
                </div>
              ) : (
                drawings.map((d) => (
                  <div
                    key={d.id}
                    onClick={() => chartInstanceRegistry.get(activeChart.id)?.selectDrawing(d.id)}
                    className="px-2 py-1.5 rounded flex items-center justify-between text-[11px] cursor-pointer hover:bg-[var(--tv-hover)]"
                    style={{
                      backgroundColor: 'var(--tv-bg)',
                      border: '1px solid var(--tv-border)',
                    }}
                  >
                    <div className="flex items-center gap-1.5">
                      <span
                        className="w-2.5 h-2.5 rounded-full"
                        style={{ backgroundColor: d.style.color }}
                      />
                      <span>{d.type}</span>
                    </div>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        const next = drawings.filter((item) => item.id !== d.id);
                        setDrawingsForSymbol(activeChart.symbol, next);
                      }}
                      className="tv-btn h-6 w-6 p-0"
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
        className="w-[44px] shrink-0 flex flex-col items-center py-2 gap-1.5"
        style={{
          backgroundColor: 'var(--tv-surface)',
          borderLeft: '1px solid var(--tv-border)',
        }}
      >
        <button
          type="button"
          title="Watchlist"
          onClick={() => setRightTab('watchlist')}
          className={`tv-icon-btn ${rightTab === 'watchlist' ? 'is-active' : ''}`}
        >
          <IconWatchlist size={17} />
        </button>
        <button
          type="button"
          title="Alerts"
          onClick={() => setRightTab('alerts')}
          className={`tv-icon-btn ${rightTab === 'alerts' ? 'is-active' : ''}`}
        >
          <IconAlert size={17} />
        </button>
        <button
          type="button"
          title="Object Tree"
          onClick={() => setRightTab('objects')}
          className={`tv-icon-btn ${rightTab === 'objects' ? 'is-active' : ''}`}
        >
          <IconLayers size={17} />
        </button>
      </aside>
    </div>
  );
}
