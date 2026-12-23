import { useState, useEffect, useRef } from 'react';
import {
  getDisplayTicker,
  getExchangeDisplayName,
  isPerpSymbol,
  parseQualifiedSymbol,
  resolveAnimationScale,
} from '@tradiya/shared';
import { t } from '../i18n/translations';
import { SkinIcon } from '../skin/SkinIcon';
import { useAnimatedPresence, useRetainedValue } from '../hooks/useAnimatedPresence';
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
  IconOrderflow,
  IconTrading,
  IconTrash,
  IconWatchlist,
} from '../components/Icons';
import { DataWindowPanel } from '../components/DataWindowPanel';
import { ExchangeIcon } from '../components/ExchangeIcon';
import { OrderflowPanel } from '../components/OrderflowPanel';
import { RightTradingPanel } from '../components/RightTradingPanel';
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
    renderIcon: () => <IconWatchlist size={22} />,
  },
  {
    id: 'trading',
    titleKey: 'right.trading',
    renderIcon: () => <IconTrading size={22} />,
  },
  {
    id: 'alerts',
    titleKey: 'right.alerts',
    renderIcon: () => <IconAlert size={22} />,
  },
  {
    id: 'dataWindow',
    titleKey: 'right.dataWindow',
    renderIcon: () => <IconDataWindow size={22} />,
  },
  {
    id: 'objects',
    titleKey: 'right.objects',
    renderIcon: () => <IconLayers size={22} />,
  },
  {
    id: 'orderflow',
    titleKey: 'right.orderflow',
    renderIcon: () => <IconOrderflow size={22} />,
  },
];

export function RightPanel() {
  const rightTab = useWorkspaceStore((s) => s.rightTab);
  const rightWidth = useWorkspaceStore((s) => s.rightWidth);
  const dataSource = useWorkspaceStore((s) => s.dataSource);
  const watchlist = useWorkspaceStore((s) => s.watchlist);
  const watchlistFolders = useWorkspaceStore((s) => s.watchlistFolders);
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
  const setSymbolModalOpen = useWorkspaceStore((s) => s.setSymbolModalOpen);
  const createWatchlistFolder = useWorkspaceStore((s) => s.createWatchlistFolder);
  const renameWatchlistFolder = useWorkspaceStore((s) => s.renameWatchlistFolder);
  const deleteWatchlistFolder = useWorkspaceStore((s) => s.deleteWatchlistFolder);
  const toggleWatchlistFolder = useWorkspaceStore((s) => s.toggleWatchlistFolder);
  const addSymbolToFolder = useWorkspaceStore((s) => s.addSymbolToFolder);
  const removeSymbolFromFolder = useWorkspaceStore((s) => s.removeSymbolFromFolder);
  const moveSymbolToFolder = useWorkspaceStore((s) => s.moveSymbolToFolder);
  const upsertTickers = useWorkspaceStore((s) => s.upsertTickers);
  const removeAlertRule = useWorkspaceStore((s) => s.removeAlertRule);
  const toggleAlertRule = useWorkspaceStore((s) => s.toggleAlertRule);
  const setAlertModalOpen = useWorkspaceStore((s) => s.setAlertModalOpen);
  const toggleIndicatorVisibility = useWorkspaceStore((s) => s.toggleIndicatorVisibility);
  const removeIndicatorFromActive = useWorkspaceStore((s) => s.removeIndicatorFromActive);
  const setDrawingsForSymbol = useWorkspaceStore((s) => s.setDrawingsForSymbol);
  const syncPaperAccount = useWorkspaceStore((s) => s.syncPaperAccount);
  const pushToast = useWorkspaceStore((s) => s.pushToast);

  const [detailsHeight, setDetailsHeight] = useState(400);
  const [creatingFolder, setCreatingFolder] = useState(false);
  const [newFolderName, setNewFolderName] = useState('');
  const [renamingFolderId, setRenamingFolderId] = useState<string | null>(null);
  const [renameText, setRenameText] = useState('');
  const [dragOverFolderId, setDragOverFolderId] = useState<string | null>(null);
  const [isOpeningAnim, setIsOpeningAnim] = useState(false);
  const wasOpenRef = useRef(false);
  const animationSpeed = useWorkspaceStore((s) => s.appearance.animationSpeed ?? 'normal');

  const reducedMotion =
    typeof window !== 'undefined' &&
    Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches);
  const animScale = reducedMotion ? 0 : resolveAnimationScale(animationSpeed);
  const openAnimMs = Math.round(210 * animScale);

  const { mounted: drawerMounted, exiting: drawerExiting } = useAnimatedPresence(
    rightTab !== null,
    175,
  );
  const renderedRightTab = useRetainedValue(rightTab, drawerMounted);

  useEffect(() => {
    const isNowOpen = rightTab !== null;
    if (!isNowOpen) {
      wasOpenRef.current = false;
      setIsOpeningAnim(false);
      return;
    }
    const openingFromClosed = !wasOpenRef.current;
    wasOpenRef.current = true;
    if (!openingFromClosed || openAnimMs <= 0) return;
    setIsOpeningAnim(true);
    const id = window.setTimeout(() => setIsOpeningAnim(false), openAnimMs + 16);
    return () => window.clearTimeout(id);
  }, [rightTab, openAnimMs]);

  const activeChart = charts.find((c) => c.id === activeChartId) ?? charts[0];
  const drawings = drawingsBySymbol[activeChart.symbol] ?? [];

  // Subscribe to watchlist + active chart tickers
  useEffect(() => {
    const symbols = Array.from(
      new Set([...watchlist, activeChart.symbol].filter(Boolean)),
    );
    if (symbols.length === 0) return;

    let cancelled = false;
    hybridDatafeed
      .getTickers?.(symbols)
      .then((list) => {
        if (!cancelled && list.length > 0) upsertTickers(list);
      })
      .catch(() => {});

    const unsub =
      hybridDatafeed.subscribeTickers?.(symbols, (ticker) => {
        if (!cancelled) upsertTickers([ticker]);
      }) ?? (() => {});

    return () => {
      cancelled = true;
      unsub();
    };
  }, [dataSource, watchlist, activeChart.symbol, upsertTickers]);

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
      const next = Math.max(220, Math.min(680, startH + (startY - ev.clientY)));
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
    renderedRightTab === 'watchlist'
      ? t(locale, 'right.watchlist')
      : renderedRightTab === 'alerts'
        ? t(locale, 'right.alerts')
        : renderedRightTab === 'dataWindow'
          ? t(locale, 'right.dataWindow')
          : renderedRightTab === 'objects'
            ? t(locale, 'right.objects')
            : renderedRightTab === 'orderflow'
              ? t(locale, 'right.orderflow')
              : '';

  const isOverlayAnim = isOpeningAnim || drawerExiting;

  return (
    <div className="relative flex shrink-0 h-full select-none">
      {/* Resizable Drawer (GPU transform overlay while animating to avoid 60Hz canvas resize jank) */}
      {drawerMounted && renderedRightTab !== null && (
        <div
          data-skin-region="right-drawer"
          className={`h-full flex flex-col shrink-0 overflow-hidden ${
            drawerExiting
              ? 'tv-animate-drawer-slide-right-out'
              : isOpeningAnim
                ? 'tv-animate-drawer-slide-left-in'
                : ''
          }`}
          onAnimationEnd={(e) => {
            if (e.target === e.currentTarget && isOpeningAnim && !drawerExiting) {
              setIsOpeningAnim(false);
            }
          }}
          style={
            isOverlayAnim
              ? {
                  position: 'absolute',
                  top: 0,
                  bottom: 0,
                  right: '52px',
                  zIndex: 30,
                  width: `${rightWidth}px`,
                  backgroundColor: 'var(--tv-surface)',
                  borderLeft: '1px solid var(--tv-border)',
                  boxShadow: '-8px 0 24px rgba(0,0,0,0.28)',
                }
              : {
                  position: 'relative',
                  width: `${rightWidth}px`,
                  backgroundColor: 'var(--tv-surface)',
                  borderLeft: '1px solid var(--tv-border)',
                }
          }
        >
          {/* Left width resize handle */}
          <div
            onMouseDown={startHorizontalResize}
            className="absolute top-0 left-0 w-1 h-full cursor-col-resize hover:bg-[var(--tv-accent)] z-10 transition-colors"
          />

          <div
            className="flex-1 flex flex-col min-h-0 h-full"
            style={{ width: `${rightWidth}px`, minWidth: `${rightWidth}px` }}
          >
            {/* Drawer Header (hidden for Watchlist & Trading which render their own headers) */}
            {renderedRightTab !== 'watchlist' && renderedRightTab !== 'trading' && (
              <div
                className="h-11 px-3.5 flex items-center justify-between shrink-0"
                style={{ borderBottom: '1px solid var(--tv-border)' }}
              >
                <span className="font-semibold text-[14px] tracking-tight">
                  {drawerTitle}
                </span>
                <button
                  type="button"
                  onClick={() => setRightTab(renderedRightTab)}
                  title={t(locale, 'common.close')}
                  className="tv-modal-close !w-8 !h-8"
                >
                  <IconClose size={16} />
                </button>
              </div>
            )}

            {/* Right Sidebar Trading Panel */}
            {renderedRightTab === 'trading' && (
              <RightTradingPanel key="trading" onClose={() => setRightTab('trading')} />
            )}

            {/* Watchlist + Symbol Details Card */}
            {renderedRightTab === 'watchlist' && (
            <div key="watchlist" className="tv-animate-symbol flex-1 flex flex-col min-h-0">
              {/* Top Watchlist Action Bar (+ Symbol, New Folder) */}
              <div
                className="h-10 px-3 flex items-center justify-between gap-2 shrink-0"
                style={{ borderBottom: '1px solid var(--tv-border)' }}
              >
                <span className="font-semibold text-[13.5px] tracking-tight">
                  {t(locale, 'right.watchlist')}
                </span>
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => setSymbolModalOpen(true)}
                    title={t(locale, 'watchlist.addSymbol')}
                    aria-label={t(locale, 'watchlist.addSymbol')}
                    className="tv-icon-btn !w-7 !h-7"
                  >
                    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round">
                      <path d="M12 5v14M5 12h14" />
                    </svg>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setCreatingFolder((v) => !v);
                      setNewFolderName('');
                    }}
                    title={t(locale, 'watchlist.newFolder')}
                    aria-label={t(locale, 'watchlist.newFolder')}
                    className={`tv-icon-btn !w-7 !h-7 ${creatingFolder ? 'is-active' : ''}`}
                  >
                    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.65" strokeLinecap="round" strokeLinejoin="round">
                      <path d="M3 6a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6z" />
                      <path d="M12 10v6M9 13h6" />
                    </svg>
                  </button>
                </div>
              </div>

              {/* Inline Create Folder Bar */}
              {creatingFolder && (
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    if (newFolderName.trim()) {
                      createWatchlistFolder(newFolderName);
                      setNewFolderName('');
                      setCreatingFolder(false);
                    }
                  }}
                  className="px-2.5 py-2 flex items-center gap-1.5 shrink-0"
                  style={{
                    backgroundColor: 'var(--tv-bg)',
                    borderBottom: '1px solid var(--tv-border)',
                  }}
                >
                  <input
                    autoFocus
                    value={newFolderName}
                    onChange={(e) => setNewFolderName(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Escape') {
                        setCreatingFolder(false);
                        setNewFolderName('');
                      }
                    }}
                    placeholder={t(locale, 'watchlist.folderPlaceholder')}
                    className="tv-input h-7 flex-1 text-[12px]"
                  />
                  <button
                    type="submit"
                    className="tv-btn h-7 px-2.5 text-[12px] is-active"
                  >
                    {t(locale, 'common.confirm')}
                  </button>
                </form>
              )}

              {/* 4-Column Table Header */}
              <div
                className="grid grid-cols-[minmax(108px,1.4fr)_minmax(76px,1fr)_minmax(60px,0.85fr)_minmax(64px,0.85fr)] gap-1.5 px-3 py-2 text-[12px] font-medium shrink-0"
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

              {/* Scrollable Folders & Watchlist Body */}
              <div className="flex-1 min-h-0 overflow-y-auto">
                {watchlistFolders.map((folder) => {
                  const isExpanded = !folder.collapsed;
                  const isDragTarget = dragOverFolderId === folder.id;

                  return (
                    <div
                      key={folder.id}
                      onDragOver={(e) => {
                        e.preventDefault();
                        if (dragOverFolderId !== folder.id) {
                          setDragOverFolderId(folder.id);
                        }
                      }}
                      onDragLeave={() => {
                        if (dragOverFolderId === folder.id) {
                          setDragOverFolderId(null);
                        }
                      }}
                      onDrop={(e) => {
                        e.preventDefault();
                        setDragOverFolderId(null);
                        try {
                          const raw = e.dataTransfer.getData('application/json');
                          if (!raw) return;
                          const parsed = JSON.parse(raw) as {
                            symbol?: string;
                            fromFolderId?: string;
                          };
                          if (parsed.symbol && parsed.fromFolderId) {
                            moveSymbolToFolder(parsed.symbol, parsed.fromFolderId, folder.id);
                          }
                        } catch {
                          // ignore malformed drag payload
                        }
                      }}
                    >
                      {/* Folder Header */}
                      <div
                        className="group/folder w-full px-3 py-2 flex items-center justify-between gap-1.5 text-[12px] font-semibold tracking-wide hover:bg-[var(--tv-hover)] transition-colors"
                        style={{
                          backgroundColor: isDragTarget ? 'var(--tv-accent-soft)' : 'var(--tv-bg)',
                          color: 'var(--tv-text-sec)',
                          borderBottom: '1px solid var(--tv-border)',
                        }}
                      >
                        {renamingFolderId === folder.id ? (
                          <form
                            onSubmit={(e) => {
                              e.preventDefault();
                              renameWatchlistFolder(folder.id, renameText);
                              setRenamingFolderId(null);
                            }}
                            className="flex-1 flex items-center gap-1"
                          >
                            <input
                              autoFocus
                              value={renameText}
                              onChange={(e) => setRenameText(e.target.value)}
                              onBlur={() => {
                                if (renameText.trim()) {
                                  renameWatchlistFolder(folder.id, renameText);
                                }
                                setRenamingFolderId(null);
                              }}
                              onKeyDown={(e) => {
                                if (e.key === 'Escape') {
                                  setRenamingFolderId(null);
                                }
                              }}
                              className="tv-input h-6 flex-1 text-[12px]"
                            />
                          </form>
                        ) : (
                          <button
                            type="button"
                            onClick={() => toggleWatchlistFolder(folder.id)}
                            onDoubleClick={(e) => {
                              e.stopPropagation();
                              setRenamingFolderId(folder.id);
                              setRenameText(folder.name);
                            }}
                            className="flex items-center gap-1.5 flex-1 min-w-0 border-0 bg-transparent p-0 text-left cursor-pointer text-[12px] font-semibold"
                            style={{ color: 'var(--tv-text-sec)' }}
                          >
                            {isExpanded ? (
                              <IconChevronDown size={13} />
                            ) : (
                              <IconChevronUp size={13} />
                            )}
                            <span className="truncate">{folder.name}</span>
                            <span className="tabular-nums opacity-70 text-[11px]">
                              {folder.symbols.length}
                            </span>
                          </button>
                        )}

                        <div className="flex items-center gap-0.5 opacity-0 group-hover/folder:opacity-100 transition-opacity shrink-0">
                          <button
                            type="button"
                            title={`${t(locale, 'watchlist.addBtn')} ${activeChart.symbol}`}
                            onClick={() => addSymbolToFolder(folder.id, activeChart.symbol)}
                            className="p-1 border-0 bg-transparent cursor-pointer hover:text-[var(--tv-text)] text-[var(--tv-text-sec)]"
                          >
                            <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
                              <path d="M12 5v14M5 12h14" />
                            </svg>
                          </button>
                          <button
                            type="button"
                            title={t(locale, 'watchlist.renameFolder')}
                            onClick={() => {
                              setRenamingFolderId(folder.id);
                              setRenameText(folder.name);
                            }}
                            className="p-1 border-0 bg-transparent cursor-pointer hover:text-[var(--tv-text)] text-[var(--tv-text-sec)]"
                          >
                            <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                              <path d="M12 20h9M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4 12.5-12.5z" />
                            </svg>
                          </button>
                          {watchlistFolders.length > 1 && (
                            <button
                              type="button"
                              title={t(locale, 'watchlist.deleteFolder')}
                              onClick={() => deleteWatchlistFolder(folder.id)}
                              className="p-1 border-0 bg-transparent cursor-pointer hover:text-[var(--tv-down)] text-[var(--tv-text-sec)]"
                            >
                              <IconTrash size={12} />
                            </button>
                          )}
                        </div>
                      </div>

                      {/* Folder Symbols */}
                      {isExpanded &&
                        folder.symbols.map((sym) => {
                          const ticker = tickers[sym];
                          const livePx = ticker?.lastPrice ?? lastPrices[sym];
                          const chg = ticker?.priceChange ?? 0;
                          const pct = ticker?.priceChangePercent ?? 0;
                          const isUp = pct >= 0;
                          const isSelected = activeChart.symbol === sym;

                          return (
                            <div
                              key={`${folder.id}_${sym}`}
                              draggable
                              onDragStart={(e) => {
                                e.dataTransfer.effectAllowed = 'move';
                                e.dataTransfer.setData(
                                  'application/json',
                                  JSON.stringify({ symbol: sym, fromFolderId: folder.id }),
                                );
                              }}
                              onClick={() => setActiveSymbol(sym)}
                              className="group relative grid grid-cols-[minmax(108px,1.4fr)_minmax(76px,1fr)_minmax(60px,0.85fr)_minmax(64px,0.85fr)] gap-1.5 items-center px-3 py-2.5 cursor-pointer text-[13px] tabular-nums hover:bg-[var(--tv-hover)] transition-colors"
                              style={{
                                backgroundColor: isSelected ? 'var(--tv-accent-soft)' : undefined,
                                boxShadow: isSelected
                                  ? 'inset 0 0 0 1px var(--tv-accent)'
                                  : undefined,
                                borderBottom: '1px solid var(--tv-border)',
                              }}
                            >
                              <div className="flex items-center gap-2 min-w-0">
                                <CoinAvatar symbol={sym} size={24} />
                                <div className="flex flex-col min-w-0">
                                  <div className="flex items-center gap-1 min-w-0">
                                    <span
                                      className="font-semibold whitespace-nowrap truncate leading-tight"
                                      title={sym}
                                    >
                                      {getDisplayTicker(sym)}
                                    </span>
                                    {isPerpSymbol(sym) && (
                                      <span
                                        className="text-[9px] font-semibold uppercase px-1 rounded leading-[14px] shrink-0"
                                        style={{
                                          backgroundColor: 'rgba(245, 158, 11, 0.14)',
                                          color: '#F59E0B',
                                        }}
                                      >
                                        PERP
                                      </span>
                                    )}
                                  </div>
                                  {(() => {
                                    const ex = parseQualifiedSymbol(sym).exchange;
                                    if (!ex) return null;
                                    return (
                                      <span
                                        className="inline-flex items-center gap-1 text-[10px] leading-tight"
                                        style={{ color: 'var(--tv-text-sec)' }}
                                      >
                                        <ExchangeIcon exchange={ex} size={11} />
                                        <span>{getExchangeDisplayName(ex)}</span>
                                      </span>
                                    );
                                  })()}
                                </div>
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    removeSymbolFromFolder(folder.id, sym);
                                  }}
                                  className="hidden group-hover:inline-flex text-[var(--tv-text-sec)] hover:text-[var(--tv-down)] border-0 bg-transparent cursor-pointer p-0 shrink-0"
                                  title={t(locale, 'watchlist.remove')}
                                >
                                  <IconClose size={13} />
                                </button>
                              </div>

                              <span className="text-right font-medium whitespace-nowrap">
                                {formatSymbolPrice(livePx)}
                              </span>

                              <span
                                className="text-right font-medium whitespace-nowrap"
                                style={{
                                  color: ticker
                                    ? isUp
                                      ? 'var(--tv-up)'
                                      : 'var(--tv-down)'
                                    : 'var(--tv-text-sec)',
                                }}
                              >
                                {ticker ? formatSignedPriceChange(chg) : '—'}
                              </span>

                              <span
                                className="text-right font-semibold whitespace-nowrap"
                                style={{
                                  color: ticker
                                    ? isUp
                                      ? 'var(--tv-up)'
                                      : 'var(--tv-down)'
                                    : 'var(--tv-text-sec)',
                                }}
                              >
                                {ticker ? `${isUp ? '+' : ''}${pct.toFixed(2)}%` : '—'}
                              </span>
                            </div>
                          );
                        })}
                    </div>
                  );
                })}
              </div>

              {/* Draggable Horizontal Divider */}
              <div
                onMouseDown={startDetailsResize}
                className="h-2 shrink-0 cursor-row-resize flex items-center justify-center group hover:bg-[var(--tv-accent-soft)] transition-colors"
                style={{
                  borderTop: '1px solid var(--tv-border)',
                  borderBottom: '1px solid var(--tv-border)',
                  backgroundColor: 'var(--tv-bg)',
                }}
              >
                <span
                  className="w-10 h-0.5 rounded-full group-hover:bg-[var(--tv-accent)] transition-colors"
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
                  dataSource={dataSource}
                  ticker={tickers[activeChart.symbol]}
                  lastPrice={lastPrices[activeChart.symbol]}
                  locale={locale}
                  onQuickTrade={handleQuickTrade}
                />
              </div>
            </div>
          )}

          {/* Alerts Content */}
          {renderedRightTab === 'alerts' && (
            <div key="alerts" className="tv-animate-symbol flex-1 flex flex-col min-h-0 overflow-y-auto p-3 gap-2.5">
              <button
                type="button"
                onClick={() => setAlertModalOpen(true)}
                className="tv-btn w-full h-9 is-active text-[13px] font-semibold"
              >
                {t(locale, 'alerts.createBtn')}
              </button>

              <div
                className="text-[12px] font-semibold mt-1"
                style={{ color: 'var(--tv-text-sec)' }}
              >
                {t(locale, 'alerts.activeRules')} ({alerts.length})
              </div>
              {alerts.length === 0 ? (
                <div
                  className="text-[12.5px] py-6 text-center"
                  style={{ color: 'var(--tv-text-sec)' }}
                >
                  {t(locale, 'alerts.empty')}
                </div>
              ) : (
                <div className="flex flex-col gap-2">
                  {alerts.map((rule) => (
                    <div
                      key={rule.id}
                      className="p-2.5 rounded flex items-center justify-between gap-2 text-[13px]"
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
                          className="text-[12px] tabular-nums truncate mt-0.5"
                          style={{ color: 'var(--tv-text-sec)' }}
                        >
                          {t(locale, `alerts.cond.${rule.condition}`)} {rule.targetValue}
                        </div>
                      </div>
                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          onClick={() => toggleAlertRule(rule.id)}
                          className={`tv-btn h-7 px-2 text-[12px] ${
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
                          className="tv-btn h-7 w-7 p-0"
                        >
                          <IconTrash size={14} />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}

              {alertHistory.length > 0 && (
                <>
                  <div
                    className="text-[12px] font-semibold mt-2"
                    style={{ color: 'var(--tv-text-sec)' }}
                  >
                    {t(locale, 'alerts.triggeredLog')}
                  </div>
                  <div className="flex flex-col gap-1.5">
                    {alertHistory.slice(0, 15).map((ev, i) => (
                      <div
                        key={i}
                        className="p-2.5 rounded text-[12.5px] tabular-nums"
                        style={{
                          backgroundColor: 'var(--tv-bg)',
                          border: '1px solid var(--tv-border)',
                        }}
                      >
                        <span className="font-semibold">{ev.symbol}</span> @{' '}
                        {formatSymbolPrice(ev.actualPrice)}
                        <div
                          className="text-[11.5px] mt-0.5"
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
          {renderedRightTab === 'dataWindow' && (
            <div key="dataWindow" className="tv-animate-symbol flex-1 flex flex-col min-h-0">
              <DataWindowPanel />
            </div>
          )}

          {/* Orderflow / Liquidation Content */}
          {renderedRightTab === 'orderflow' && (
            <div key="orderflow" className="tv-animate-symbol flex-1 flex flex-col min-h-0">
              <OrderflowPanel />
            </div>
          )}

          {/* Object Tree Content */}
          {renderedRightTab === 'objects' && (
            <div key="objects" className="tv-animate-symbol flex-1 flex flex-col min-h-0 overflow-y-auto p-3 gap-2">
              <div
                className="text-[12px] font-semibold"
                style={{ color: 'var(--tv-text-sec)' }}
              >
                {t(locale, 'objects.indicators')} ({activeChart.indicators.length})
              </div>
              {activeChart.indicators.map((ind) => (
                <div
                  key={ind.id}
                  className="px-2.5 py-2 rounded flex items-center justify-between text-[13px]"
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
                      className="tv-btn h-7 w-7 p-0"
                    >
                      {ind.visible ? <IconEye size={14} /> : <IconEyeOff size={14} />}
                    </button>
                    <button
                      type="button"
                      onClick={() => removeIndicatorFromActive(ind.id)}
                      title={t(locale, 'chart.removeInd')}
                      className="tv-btn h-7 w-7 p-0"
                    >
                      <IconTrash size={14} />
                    </button>
                  </div>
                </div>
              ))}

              <div
                className="text-[12px] font-semibold mt-2"
                style={{ color: 'var(--tv-text-sec)' }}
              >
                {t(locale, 'objects.drawingsOn')} · {activeChart.symbol} ({drawings.length})
              </div>
              {drawings.length === 0 ? (
                <div
                  className="text-[12.5px] py-3"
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
                    className="px-2.5 py-2 rounded flex items-center justify-between text-[13px] cursor-pointer hover:bg-[var(--tv-hover)] transition-colors"
                    style={{
                      backgroundColor: 'var(--tv-bg)',
                      border: '1px solid var(--tv-border)',
                    }}
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <span
                        className="w-3 h-3 rounded-full shrink-0"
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
                      className="tv-btn h-7 w-7 p-0 shrink-0"
                    >
                      <IconTrash size={14} />
                    </button>
                  </div>
                ))
              )}
            </div>
          )}
          </div>
        </div>
      )}

      {/* Right 52px Vertical Icon Rail */}
      <aside
        data-skin-region="right-rail"
        className="relative z-40 w-[52px] shrink-0 flex flex-col items-center py-2 px-1 gap-1.5"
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
              className={`tv-icon-btn !w-[42px] !h-[42px] ${
                isActive ? 'is-active' : ''
              }`}
            >
              <SkinIcon name={tab.id} fallback={tab.renderIcon()} size={22} />
            </button>
          );
        })}
      </aside>
    </div>
  );
}
