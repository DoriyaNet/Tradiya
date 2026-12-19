import { useEffect, useMemo, useRef, useState } from 'react';
import type { AssetCategory, SymbolInfo } from '@tradiya/shared';
import { t } from '../i18n/translations';
import { useAnimatedPresence } from '../hooks/useAnimatedPresence';
import { hybridDatafeed, useWorkspaceStore } from '../stores/workspaceStore';
import { CoinIcon } from './CoinIcon';
import { CustomSelect } from './CustomSelect';
import { IconClose, IconSearch } from './Icons';

type CategoryFilter = 'all' | AssetCategory;
type ExchangeFilter = 'all' | 'binance' | 'okx';
type MarketFilter = 'all' | 'spot' | 'perp' | 'tradfi';
type QuoteFilter = 'all' | 'USDT' | 'USDC' | 'BTC';

const CATEGORY_TABS: Array<{ id: CategoryFilter; labelKey: string }> = [
  { id: 'all', labelKey: 'search.cat.all' },
  { id: 'crypto', labelKey: 'search.cat.crypto' },
  { id: 'stock', labelKey: 'search.cat.stock' },
  { id: 'metal', labelKey: 'search.cat.metal' },
  { id: 'commodity', labelKey: 'search.cat.commodity' },
  { id: 'index', labelKey: 'search.cat.index' },
  { id: 'forex', labelKey: 'search.cat.forex' },
];

const MARKET_FILTERS: Array<{ id: MarketFilter; labelKey: string }> = [
  { id: 'all', labelKey: 'search.marketAll' },
  { id: 'spot', labelKey: 'search.marketSpot' },
  { id: 'perp', labelKey: 'search.marketPerp' },
  { id: 'tradfi', labelKey: 'search.marketTradfi' },
];

const QUOTE_FILTERS: QuoteFilter[] = ['all', 'USDT', 'USDC', 'BTC'];

function normalizeCustomSymbol(raw: string): string {
  const cleaned = raw.trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (cleaned.length < 2) return '';
  if (/(USDT|USDC|BUSD|FDUSD|USD|EUR)$/.test(cleaned) && cleaned.length > 4) {
    return cleaned;
  }
  if (/(BTC|ETH)$/.test(cleaned) && cleaned.length > 4) {
    return cleaned;
  }
  return `${cleaned}USDT`;
}

function getCategoryLabel(cat: AssetCategory | undefined, locale: 'zh-CN' | 'en-US'): string {
  switch (cat) {
    case 'stock':
      return t(locale, 'search.cat.stock');
    case 'metal':
      return t(locale, 'search.cat.metal');
    case 'commodity':
      return t(locale, 'search.cat.commodity');
    case 'index':
      return t(locale, 'search.cat.index');
    case 'forex':
      return t(locale, 'search.cat.forex');
    case 'crypto':
    default:
      return t(locale, 'search.cat.crypto');
  }
}

export function SymbolSearchModal() {
  const open = useWorkspaceStore((s) => s.symbolModalOpen);
  const setOpen = useWorkspaceStore((s) => s.setSymbolModalOpen);
  const setActiveSymbol = useWorkspaceStore((s) => s.setActiveSymbol);
  const dataSource = useWorkspaceStore((s) => s.dataSource);
  const setDataSource = useWorkspaceStore((s) => s.setDataSource);
  const watchlist = useWorkspaceStore((s) => s.watchlist);
  const addWatchlistSymbol = useWorkspaceStore((s) => s.addWatchlistSymbol);
  const pushToast = useWorkspaceStore((s) => s.pushToast);
  const locale = useWorkspaceStore((s) => s.appearance.locale);

  const [query, setQuery] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<CategoryFilter>('all');
  const [exchangeFilter, setExchangeFilter] = useState<ExchangeFilter>('all');
  const [marketFilter, setMarketFilter] = useState<MarketFilter>('all');
  const [quoteFilter, setQuoteFilter] = useState<QuoteFilter>('all');
  const [symbols, setSymbols] = useState<SymbolInfo[]>([]);
  const [fetching, setFetching] = useState(false);
  const [activeIndex, setActiveIndex] = useState(0);

  const { mounted, exiting } = useAnimatedPresence(open, 170);
  const wasOpenRef = useRef(false);
  const listRef = useRef<HTMLDivElement | null>(null);
  const itemRefs = useRef<Array<HTMLDivElement | null>>([]);

  useEffect(() => {
    if (!mounted) {
      setQuery('');
      setActiveIndex(0);
    }
  }, [mounted]);

  useEffect(() => {
    if (!open) {
      wasOpenRef.current = false;
      setFetching(false);
      return;
    }

    const isInitialOpen = !wasOpenRef.current;
    wasOpenRef.current = true;
    const searchQuery = isInitialOpen ? '' : query;

    let cancelled = false;
    setFetching(true);

    const fetchSymbols = async () => {
      try {
        if (dataSource === 'mock') {
          const mockList = await hybridDatafeed.mock.getSymbols(searchQuery);
          if (!cancelled) setSymbols(mockList);
          return;
        }

        if (exchangeFilter === 'binance') {
          const list = await hybridDatafeed.binance.getSymbols(searchQuery);
          if (!cancelled) setSymbols(list);
          return;
        }

        if (exchangeFilter === 'okx') {
          const list = await hybridDatafeed.okx.getSymbols(searchQuery);
          if (!cancelled) setSymbols(list);
          return;
        }

        // 'all' exchanges: query both Binance and OKX in parallel, prioritize active dataSource
        const [bnRes, okxRes] = await Promise.allSettled([
          hybridDatafeed.binance.getSymbols(searchQuery),
          hybridDatafeed.okx.getSymbols(searchQuery),
        ]);
        if (cancelled) return;

        const bnList = bnRes.status === 'fulfilled' ? bnRes.value : [];
        const okxList = okxRes.status === 'fulfilled' ? okxRes.value : [];
        const ordered =
          dataSource === 'okx' ? [...okxList, ...bnList] : [...bnList, ...okxList];

        // Keep unique (exchange, symbol) entries so users can pick either exchange
        const seen = new Set<string>();
        const merged: SymbolInfo[] = [];
        for (const item of ordered) {
          const key = `${item.exchange.toUpperCase()}:${item.symbol.toUpperCase()}`;
          if (seen.has(key)) continue;
          seen.add(key);
          merged.push(item);
        }
        setSymbols(merged);
      } catch {
        // Leave existing list intact on transient errors
      } finally {
        if (!cancelled) {
          setFetching(false);
        }
      }
    };

    if (isInitialOpen) {
      void fetchSymbols();
      return () => {
        cancelled = true;
      };
    }

    const timer = window.setTimeout(() => {
      void fetchSymbols();
    }, 120);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [open, query, dataSource, exchangeFilter]);

  const filtered = useMemo(() => {
    const rawQ = query.trim().toUpperCase();
    return symbols.filter((item) => {
      const cat: AssetCategory = item.category ?? 'crypto';
      if (categoryFilter !== 'all' && cat !== categoryFilter) {
        return false;
      }
      if (marketFilter === 'spot' && item.market === 'perp') {
        return false;
      }
      if (marketFilter === 'perp' && item.market !== 'perp') {
        return false;
      }
      if (marketFilter === 'tradfi' && !item.tradfi && cat === 'crypto') {
        return false;
      }
      if (quoteFilter !== 'all') {
        const quote = (item.quoteAsset ?? '').toUpperCase();
        if (quote !== quoteFilter && !item.symbol.toUpperCase().endsWith(quoteFilter)) {
          return false;
        }
      }
      if (rawQ) {
        const matchText =
          item.symbol.toUpperCase().includes(rawQ) ||
          item.name.toUpperCase().includes(rawQ) ||
          (item.baseAsset ?? '').toUpperCase().includes(rawQ) ||
          (item.keywords ?? []).some((k) => k.toUpperCase().includes(rawQ));
        if (!matchText) return false;
      }
      return true;
    });
  }, [symbols, categoryFilter, marketFilter, quoteFilter, query]);

  useEffect(() => {
    setActiveIndex(0);
  }, [categoryFilter, exchangeFilter, marketFilter, quoteFilter, query, open]);

  useEffect(() => {
    const el = itemRefs.current[activeIndex];
    if (el && listRef.current) {
      el.scrollIntoView({ block: 'nearest' });
    }
  }, [activeIndex]);

  if (!mounted) return null;

  const isZh = locale === 'zh-CN';
  const sourceLabel =
    dataSource === 'binance' ? 'Binance' : dataSource === 'okx' ? 'OKX' : 'Mock';

  const trimmedQuery = query.trim();
  const normalizedQuery =
    trimmedQuery.length >= 2 && /^[A-Za-z0-9/ -]+$/.test(trimmedQuery)
      ? normalizeCustomSymbol(trimmedQuery)
      : '';
  const showQuickRow =
    normalizedQuery.length > 0 && !filtered.some((s) => s.symbol === normalizedQuery);

  const handleSelectItem = (item: SymbolInfo) => {
    const exLower = item.exchange.toLowerCase();
    if (dataSource !== 'mock') {
      if (exLower === 'binance' && dataSource !== 'binance') {
        setDataSource('binance');
      } else if (exLower === 'okx' && dataSource !== 'okx') {
        setDataSource('okx');
      }
    }
    setActiveSymbol(item.symbol);
    setOpen(false);
  };

  const handleSelectRawSymbol = (symbol: string) => {
    setActiveSymbol(symbol);
    setOpen(false);
  };

  const handleAddWatchlist = (e: React.MouseEvent, symbol: string) => {
    e.stopPropagation();
    addWatchlistSymbol(symbol);
    pushToast(
      isZh ? '已添加到自选列表' : 'Added to Watchlist',
      symbol,
      'info',
    );
  };

  return (
    <div
      className={`tv-modal-backdrop fixed inset-0 z-50 flex items-center justify-center p-4 ${
        exiting ? 'tv-animate-backdrop-out' : 'tv-animate-backdrop'
      }`}
      onMouseDown={() => {
        if (open) setOpen(false);
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={t(locale, 'search.title')}
        className={`tv-modal-glass w-[780px] max-w-[95vw] h-[min(660px,86vh)] overflow-hidden flex flex-col ${
          exiting ? 'tv-animate-modal-out' : 'tv-animate-modal'
        }`}
        onMouseDown={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div
          className="h-14 px-6 flex items-center justify-between shrink-0"
          style={{ borderBottom: '1px solid var(--tv-glass-border)' }}
        >
          <span className="font-semibold text-[18px] tracking-tight">
            {t(locale, 'search.title')}
          </span>
          <button
            type="button"
            onClick={() => setOpen(false)}
            className="tv-modal-close"
            aria-label={t(locale, 'common.close')}
            title={t(locale, 'common.close')}
          >
            <IconClose size={18} />
          </button>
        </div>

        {/* Search Input */}
        <div
          className="h-12 px-6 flex items-center gap-3 shrink-0"
          style={{ borderBottom: '1px solid var(--tv-glass-border)' }}
        >
          <IconSearch size={18} />
          <input
            autoFocus
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Escape') {
                setOpen(false);
                return;
              }
              if (e.key === 'ArrowDown') {
                e.preventDefault();
                setActiveIndex((prev) =>
                  Math.min(Math.max(0, filtered.length - 1), prev + 1),
                );
                return;
              }
              if (e.key === 'ArrowUp') {
                e.preventDefault();
                setActiveIndex((prev) => Math.max(0, prev - 1));
                return;
              }
              if (e.key === 'Enter') {
                e.preventDefault();
                if (filtered.length > 0) {
                  handleSelectItem(filtered[Math.min(activeIndex, filtered.length - 1)]);
                } else if (normalizedQuery) {
                  handleSelectRawSymbol(normalizedQuery);
                }
              }
            }}
            placeholder={t(locale, 'search.placeholder')}
            aria-label={t(locale, 'topbar.symbolSearch')}
            className="flex-1 bg-transparent border-0 outline-none text-[14.5px]"
            style={{ color: 'var(--tv-text)' }}
          />
          {query && (
            <button
              type="button"
              onClick={() => setQuery('')}
              className="tv-modal-close !w-7 !h-7"
              aria-label="Clear"
            >
              <IconClose size={14} />
            </button>
          )}
        </div>

        {/* TradingView-Style Category Tabs */}
        <div className="px-6 pt-3 pb-2.5 flex items-center gap-2 overflow-x-auto no-scrollbar shrink-0">
          {CATEGORY_TABS.map((cat) => {
            const active = categoryFilter === cat.id;
            return (
              <button
                key={cat.id}
                type="button"
                onClick={() => setCategoryFilter(cat.id)}
                className={`tv-option-card h-8 px-3.5 text-[12.5px] font-medium whitespace-nowrap shrink-0 inline-flex items-center justify-center ${
                  active ? 'is-selected' : ''
                }`}
              >
                {t(locale, cat.labelKey)}
              </button>
            );
          })}
        </div>

        {/* Sub-Filter Bar: Exchange / Market Segment / Quote Currency + Result Count */}
        <div
          className="px-6 pb-3 flex flex-wrap items-center justify-between gap-2.5 shrink-0"
          style={{ borderBottom: '1px solid var(--tv-glass-border)' }}
        >
          <div className="flex flex-wrap items-center gap-2">
            {/* Exchange Filter */}
            {dataSource === 'mock' ? (
              <span
                className="px-2.5 h-[30px] rounded-[7px] text-[12px] font-medium inline-flex items-center"
                style={{
                  backgroundColor: 'var(--tv-accent-soft)',
                  border: '1px solid var(--tv-accent)',
                  color: 'var(--tv-accent)',
                }}
              >
                Mock
              </span>
            ) : (
              <CustomSelect<ExchangeFilter>
                size="sm"
                value={exchangeFilter}
                onChange={setExchangeFilter}
                ariaLabel="Exchange filter"
                className="min-w-[104px]"
                options={[
                  { value: 'all', label: t(locale, 'search.exchangeAll') },
                  { value: 'binance', label: 'Binance' },
                  { value: 'okx', label: 'OKX' },
                ]}
              />
            )}

            {/* Market Segment Filter */}
            <CustomSelect<MarketFilter>
              size="sm"
              value={marketFilter}
              onChange={setMarketFilter}
              ariaLabel="Market segment filter"
              className="min-w-[92px]"
              options={MARKET_FILTERS.map((mf) => ({
                value: mf.id,
                label: t(locale, mf.labelKey),
              }))}
            />

            {/* Quote Currency Filter */}
            <CustomSelect<QuoteFilter>
              size="sm"
              value={quoteFilter}
              onChange={setQuoteFilter}
              ariaLabel="Quote filter"
              className="min-w-[92px]"
              options={QUOTE_FILTERS.map((q) => ({
                value: q,
                label: q === 'all' ? t(locale, 'search.quoteAll') : q,
              }))}
            />
          </div>

          <div
            className="flex items-center gap-2 text-[12px] tabular-nums shrink-0"
            style={{ color: 'var(--tv-text-sec)' }}
          >
            {fetching && (
              <div className="tv-loading-dots !h-4">
                <span className="tv-loading-dot !w-1 !h-1" />
                <span className="tv-loading-dot !w-1 !h-1" />
                <span className="tv-loading-dot !w-1 !h-1" />
              </div>
            )}
            <span>
              {filtered.length} {t(locale, 'search.resultsCount')}
            </span>
          </div>
        </div>

        {/* Results List */}
        <div ref={listRef} className="flex-1 min-h-0 overflow-y-auto">
          {filtered.length === 0 && !showQuickRow && !fetching ? (
            <div
              className="px-6 py-12 text-center text-[13px]"
              style={{ color: 'var(--tv-text-sec)' }}
            >
              {isZh ? '未找到匹配的商品代码' : 'No matching symbols found'}
            </div>
          ) : (
            <>
              {filtered.map((item, idx) => {
                const inWatchlist = watchlist.includes(item.symbol);
                const isSelected = idx === activeIndex;
                const isPerp = item.market === 'perp';
                const isTradfi = Boolean(item.tradfi || (item.category && item.category !== 'crypto'));
                const rowKey = `${item.exchange}:${item.symbol}`;

                return (
                  <div
                    key={rowKey}
                    ref={(el) => {
                      itemRefs.current[idx] = el;
                    }}
                    role="button"
                    tabIndex={0}
                    onMouseEnter={() => setActiveIndex(idx)}
                    onClick={() => handleSelectItem(item)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        handleSelectItem(item);
                      }
                    }}
                    className="group w-full px-6 py-3 flex items-center justify-between gap-3 cursor-pointer text-left transition-colors"
                    style={{
                      backgroundColor: isSelected ? 'var(--tv-accent-soft)' : 'transparent',
                      boxShadow: isSelected ? 'inset 2px 0 0 var(--tv-accent)' : undefined,
                      borderBottom: '1px solid var(--tv-glass-border)',
                      color: 'var(--tv-text)',
                    }}
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <CoinIcon symbol={item.symbol} size={28} />
                      <div className="min-w-0 flex flex-col gap-0.5">
                        <div className="flex items-center gap-2 min-w-0">
                          <span className="font-semibold text-[14px] shrink-0">
                            {item.symbol}
                          </span>
                          {isPerp && (
                            <span
                              className="px-1.5 py-0 rounded text-[10px] font-semibold uppercase shrink-0"
                              style={{
                                backgroundColor: 'var(--tv-hover)',
                                color: 'var(--tv-text-sec)',
                              }}
                            >
                              PERP
                            </span>
                          )}
                          {isTradfi && (
                            <span
                              className="px-1.5 py-0 rounded text-[10px] font-semibold uppercase shrink-0"
                              style={{
                                backgroundColor: 'var(--tv-accent-soft)',
                                color: 'var(--tv-accent)',
                              }}
                            >
                              TradFi
                            </span>
                          )}
                        </div>
                        <span
                          className="text-[12px] truncate"
                          style={{ color: 'var(--tv-text-sec)' }}
                        >
                          {item.name}
                        </span>
                      </div>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      {inWatchlist ? (
                        <span
                          className="text-[11px] px-2 py-0.5 rounded"
                          style={{
                            color: 'var(--tv-up)',
                            backgroundColor: 'rgba(8, 153, 129, 0.12)',
                          }}
                        >
                          {isZh ? '已自选' : 'Saved'}
                        </span>
                      ) : (
                        <button
                          type="button"
                          onClick={(e) => handleAddWatchlist(e, item.symbol)}
                          className="opacity-0 group-hover:opacity-100 focus:opacity-100 text-[11px] px-2 py-0.5 rounded border cursor-pointer transition-opacity"
                          style={{
                            color: 'var(--tv-accent)',
                            borderColor: 'var(--tv-accent)',
                            backgroundColor: 'var(--tv-accent-soft)',
                          }}
                          title={isZh ? '添加到自选列表' : 'Add to watchlist'}
                        >
                          {isZh ? '+ 自选' : '+ Watch'}
                        </button>
                      )}
                      <span
                        className="text-[11px] px-2 py-0.5 rounded shrink-0"
                        style={{
                          color: 'var(--tv-text-sec)',
                          backgroundColor: 'var(--tv-glass-subtle)',
                        }}
                      >
                        {getCategoryLabel(item.category, locale)}
                      </span>
                      <span
                        className="text-[11px] px-2 py-0.5 rounded font-medium shrink-0"
                        style={{
                          color: 'var(--tv-text)',
                          border: '1px solid var(--tv-glass-border)',
                        }}
                      >
                        {item.exchange}
                      </span>
                    </div>
                  </div>
                );
              })}

              {showQuickRow && (
                <div
                  role="button"
                  tabIndex={0}
                  onClick={() => handleSelectRawSymbol(normalizedQuery)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      handleSelectRawSymbol(normalizedQuery);
                    }
                  }}
                  className="group w-full px-6 py-3.5 flex items-center justify-between gap-2.5 cursor-pointer text-left hover:bg-[var(--tv-hover)] transition-colors"
                  style={{
                    borderBottom: '1px solid var(--tv-glass-border)',
                    color: 'var(--tv-text)',
                  }}
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <CoinIcon symbol={normalizedQuery} size={28} />
                    <div className="min-w-0">
                      <div className="font-semibold text-[14px] truncate">
                        {isZh
                          ? `直接使用 "${normalizedQuery}"`
                          : `Use "${normalizedQuery}" directly`}
                      </div>
                      <div
                        className="text-[12px] truncate"
                        style={{ color: 'var(--tv-text-sec)' }}
                      >
                        {isZh
                          ? `从 ${sourceLabel} 加载实时交易对`
                          : `Open pair on ${sourceLabel}`}
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    {!watchlist.includes(normalizedQuery) && (
                      <button
                        type="button"
                        onClick={(e) => handleAddWatchlist(e, normalizedQuery)}
                        className="opacity-0 group-hover:opacity-100 focus:opacity-100 text-[11px] px-2 py-0.5 rounded border cursor-pointer transition-opacity"
                        style={{
                          color: 'var(--tv-accent)',
                          borderColor: 'var(--tv-accent)',
                          backgroundColor: 'var(--tv-accent-soft)',
                        }}
                      >
                        {isZh ? '+ 自选' : '+ Watch'}
                      </button>
                    )}
                    <span
                      className="text-[11px] px-2 py-0.5 rounded"
                      style={{
                        color: 'var(--tv-accent)',
                        border: '1px solid var(--tv-accent)',
                      }}
                    >
                      {sourceLabel}
                    </span>
                  </div>
                </div>
              )}
            </>
          )}
        </div>

        {/* Keyboard Navigation Footer */}
        <div
          className="h-9 px-6 flex items-center justify-between text-[11.5px] shrink-0"
          style={{
            borderTop: '1px solid var(--tv-glass-border)',
            color: 'var(--tv-text-sec)',
          }}
        >
          <span>{t(locale, 'search.keyboardHint')}</span>
          <span>
            {exchangeFilter === 'all' && dataSource !== 'mock'
              ? 'Binance · OKX'
              : exchangeFilter === 'binance'
                ? 'Binance'
                : exchangeFilter === 'okx'
                  ? 'OKX'
                  : 'Mock'}
          </span>
        </div>
      </div>
    </div>
  );
}
