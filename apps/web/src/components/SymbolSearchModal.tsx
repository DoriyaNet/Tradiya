import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ALL_MARKET_EXCHANGES,
  formatQualifiedSymbol,
  getExchangeDisplayName,
  normalizeExchangeId,
  parseQualifiedSymbol,
  type AssetCategory,
  type MarketExchangeId,
  type SymbolInfo,
} from '@tradiya/shared';
import { t } from '../i18n/translations';
import { useAnimatedPresence } from '../hooks/useAnimatedPresence';
import { hybridDatafeed, useWorkspaceStore } from '../stores/workspaceStore';
import { CoinIcon, extractBaseAsset } from './CoinIcon';
import { CustomSelect } from './CustomSelect';
import { ExchangeIcon } from './ExchangeIcon';
import { IconClose, IconSearch } from './Icons';

type CategoryFilter = 'all' | AssetCategory;
type ExchangeFilter = 'all' | MarketExchangeId;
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

const EXCHANGE_ORDER: Record<MarketExchangeId, number> = {
  binance: 0,
  okx: 1,
  bybit: 2,
  bitget: 3,
  gate: 4,
};

const QUOTE_PRIORITY: Record<string, number> = {
  USDT: 0,
  USDC: 1,
  FDUSD: 2,
  USD: 3,
  BTC: 4,
  ETH: 5,
};

const POPULAR_BASES = [
  'BTC',
  'ETH',
  'SOL',
  'BNB',
  'XRP',
  'DOGE',
  'ADA',
  'AVAX',
  'LINK',
  'DOT',
  'SUI',
  'TON',
] as const;

const POPULAR_BASE_RANK = new Map<string, number>(
  POPULAR_BASES.map((base, idx) => [base, idx]),
);

function getQuotePriority(item: SymbolInfo): number {
  const quote = (item.quoteAsset ?? '').toUpperCase();
  if (quote && quote in QUOTE_PRIORITY) {
    return QUOTE_PRIORITY[quote];
  }
  const pair = parseQualifiedSymbol(item.symbol).pair;
  for (const [q, rank] of Object.entries(QUOTE_PRIORITY)) {
    if (pair.endsWith(q)) return rank;
  }
  return 99;
}

function normalizeCustomSymbol(raw: string): {
  ticker: string;
  market: 'spot' | 'perp' | undefined;
  exchange?: MarketExchangeId;
} {
  const parsed = parseQualifiedSymbol(raw);
  const rawUpper = raw.trim().toUpperCase();
  const isPerp = parsed.market === 'perp' || /\.P$/i.test(rawUpper);
  const cleaned = parsed.pair.replace(/[^A-Z0-9]/g, '');
  if (cleaned.length < 2) {
    return { ticker: '', market: undefined };
  }
  let pair = cleaned;
  if (
    !/(USDT|USDC|BUSD|FDUSD|USD|EUR)$/.test(pair) &&
    !/(BTC|ETH)$/.test(pair) &&
    pair.length <= 10
  ) {
    pair = `${pair}USDT`;
  } else if (pair.length <= 4 && !/(USDT|USDC|BUSD|FDUSD|USD|EUR)$/.test(pair)) {
    pair = `${pair}USDT`;
  }
  return {
    ticker: isPerp ? `${pair}.P` : pair,
    market: isPerp ? 'perp' : undefined,
    exchange: parsed.exchange,
  };
}

function getSymbolMatchTier(item: SymbolInfo, rawQ: string): number {
  if (!rawQ) return 1;
  const upperQ = rawQ.trim().toUpperCase();
  const colonIdx = upperQ.indexOf(':');
  const queryBody = colonIdx > 0 ? upperQ.slice(colonIdx + 1).trim() : upperQ;
  const wantsPerp =
    /\.P$/i.test(queryBody) ||
    /-SWAP$/i.test(queryBody) ||
    /[-_]PERP$/i.test(queryBody);
  const cleanPairQ = parseQualifiedSymbol(queryBody).pair;

  const sym = item.symbol.toUpperCase();
  const pair = parseQualifiedSymbol(sym).pair;
  const isPerp = item.market === 'perp' || sym.endsWith('.P');
  const base = (item.baseAsset ?? extractBaseAsset(sym)).toUpperCase();
  const name = item.name.toUpperCase();

  if (wantsPerp) {
    if (!isPerp) return 99;
    if (sym === queryBody || sym === `${cleanPairQ}.P` || pair === cleanPairQ) return 1;
    if (cleanPairQ && base === cleanPairQ) return 2;
    if (cleanPairQ && pair.startsWith(cleanPairQ)) return 3;
    return 4;
  }

  if (cleanPairQ && sym === cleanPairQ) return 1;
  if (cleanPairQ && sym === `${cleanPairQ}.P`) return 2;
  if (cleanPairQ && base === cleanPairQ) return 3;
  if (
    (cleanPairQ && (pair.startsWith(cleanPairQ) || sym.startsWith(cleanPairQ))) ||
    sym.startsWith(queryBody)
  ) {
    return 4;
  }
  if (
    (cleanPairQ && pair.includes(cleanPairQ)) ||
    sym.includes(queryBody) ||
    name.includes(queryBody) ||
    (item.keywords ?? []).some((k) => k.toUpperCase().includes(queryBody))
  ) {
    return 5;
  }
  return 99;
}

function getQualifiedForItem(item: SymbolInfo, fallbackExchange: MarketExchangeId): string {
  if (item.qualifiedSymbol) return item.qualifiedSymbol;
  const exId = normalizeExchangeId(item.exchange) ?? fallbackExchange;
  return formatQualifiedSymbol(
    exId,
    item.symbol,
    item.symbol.endsWith('.P') ? 'perp' : undefined,
  );
}

interface SearchRowEntry {
  key: string;
  item: SymbolInfo;
  groupKey: string;
  isChild: boolean;
  childCount: number;
  isExpanded: boolean;
}

export function SymbolSearchModal() {
  const open = useWorkspaceStore((s) => s.symbolModalOpen);
  const setOpen = useWorkspaceStore((s) => s.setSymbolModalOpen);
  const setActiveSymbol = useWorkspaceStore((s) => s.setActiveSymbol);
  const dataSource = useWorkspaceStore((s) => s.dataSource);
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
  const [expandedGroups, setExpandedGroups] = useState<Set<string>>(() => new Set());

  const { mounted, exiting } = useAnimatedPresence(open, 170);
  const wasOpenRef = useRef(false);
  const listRef = useRef<HTMLDivElement | null>(null);
  const itemRefs = useRef<Array<HTMLDivElement | null>>([]);

  useEffect(() => {
    if (!mounted) {
      setQuery('');
      setActiveIndex(0);
      setExpandedGroups(new Set());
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

        if (exchangeFilter !== 'all') {
          const df = hybridDatafeed.getExchangeDatafeed(exchangeFilter);
          const list = await df.getSymbols(searchQuery);
          if (!cancelled) setSymbols(list);
          return;
        }

        // 'all' exchanges: query Binance, OKX, Bybit, Bitget, Gate in parallel
        const settled = await Promise.allSettled(
          ALL_MARKET_EXCHANGES.map((exId) =>
            hybridDatafeed.getExchangeDatafeed(exId).getSymbols(searchQuery),
          ),
        );
        if (cancelled) return;

        const seen = new Set<string>();
        const merged: SymbolInfo[] = [];
        for (const res of settled) {
          if (res.status !== 'fulfilled') continue;
          for (const item of res.value) {
            const key = `${item.exchange.toUpperCase()}:${item.symbol.toUpperCase()}`;
            if (seen.has(key)) continue;
            seen.add(key);
            merged.push(item);
          }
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

  const { totalCount, groupedSections } = useMemo(() => {
    const rawQ = query.trim().toUpperCase();
    const colonIdx = rawQ.indexOf(':');
    const queryPrefixEx = colonIdx > 0 ? normalizeExchangeId(rawQ.slice(0, colonIdx)) : undefined;
    const queryBody = colonIdx > 0 ? rawQ.slice(colonIdx + 1).trim() : rawQ;
    const cleanPairQ = parseQualifiedSymbol(queryBody).pair;
    const wantsPerp =
      /\.P$/i.test(queryBody) ||
      /-SWAP$/i.test(queryBody) ||
      /[-_]PERP$/i.test(queryBody);
    const preferPerpFirst = wantsPerp || marketFilter === 'perp';

    const matched = symbols.filter((item) => {
      const cat: AssetCategory = item.category ?? 'crypto';
      if (categoryFilter !== 'all' && cat !== categoryFilter) {
        return false;
      }
      if (queryPrefixEx) {
        const itemEx = normalizeExchangeId(item.exchange);
        if (itemEx !== queryPrefixEx) return false;
      }
      const isPerp = item.market === 'perp' || item.symbol.toUpperCase().endsWith('.P');
      if (wantsPerp && !isPerp) {
        return false;
      }
      if (marketFilter === 'spot' && isPerp) {
        return false;
      }
      if (marketFilter === 'perp' && !isPerp) {
        return false;
      }
      if (marketFilter === 'tradfi' && !item.tradfi && cat === 'crypto') {
        return false;
      }
      if (quoteFilter !== 'all') {
        const quote = (item.quoteAsset ?? '').toUpperCase();
        const itemPair = parseQualifiedSymbol(item.symbol).pair;
        if (quote !== quoteFilter && !itemPair.endsWith(quoteFilter)) {
          return false;
        }
      }
      if (queryBody) {
        const itemPair = parseQualifiedSymbol(item.symbol).pair;
        const matchText =
          item.symbol.toUpperCase().includes(queryBody) ||
          (cleanPairQ.length > 0 && itemPair.includes(cleanPairQ)) ||
          item.name.toUpperCase().includes(queryBody) ||
          (item.baseAsset ?? '').toUpperCase().includes(queryBody) ||
          (item.keywords ?? []).some((k) => k.toUpperCase().includes(queryBody));
        if (!matchText) return false;
      }
      return true;
    });

    // Sort items inside each group and globally
    matched.sort((a, b) => {
      if (queryBody) {
        const tierDiff = getSymbolMatchTier(a, rawQ) - getSymbolMatchTier(b, rawQ);
        if (tierDiff !== 0) return tierDiff;
      }

      const quoteDiff = getQuotePriority(a) - getQuotePriority(b);
      if (quoteDiff !== 0) return quoteDiff;

      const aIsPerp = a.market === 'perp' || a.symbol.endsWith('.P') ? 1 : 0;
      const bIsPerp = b.market === 'perp' || b.symbol.endsWith('.P') ? 1 : 0;
      if (aIsPerp !== bIsPerp) {
        return preferPerpFirst ? bIsPerp - aIsPerp : aIsPerp - bIsPerp;
      }

      const aEx = normalizeExchangeId(a.exchange);
      const bEx = normalizeExchangeId(b.exchange);
      const aRank = aEx ? EXCHANGE_ORDER[aEx] : 99;
      const bRank = bEx ? EXCHANGE_ORDER[bEx] : 99;
      if (aRank !== bRank) return aRank - bRank;

      return a.symbol.localeCompare(b.symbol);
    });

    // Group duplicate/sibling pairs from the same exchange (e.g. BINANCE:SOL -> SOLUSDT + SOLUSDT.P, SOLUSDC, SOLBTC...)
    const groupMap = new Map<string, SymbolInfo[]>();
    for (const item of matched) {
      const baseKey = (
        item.baseAsset ||
        extractBaseAsset(item.symbol) ||
        item.symbol
      ).toUpperCase();
      const exKey = normalizeExchangeId(item.exchange) ?? item.exchange.toUpperCase();
      const groupKey = `${exKey}:${baseKey}`;
      const existing = groupMap.get(groupKey);
      if (existing) {
        existing.push(item);
      } else {
        groupMap.set(groupKey, [item]);
      }
    }

    const sections = Array.from(groupMap.entries()).map(([groupKey, items]) => {
      const primary = items[0];
      const baseKey = (
        primary.baseAsset ||
        extractBaseAsset(primary.symbol) ||
        primary.symbol
      ).toUpperCase();
      const exId = normalizeExchangeId(primary.exchange);
      return {
        groupKey,
        baseKey,
        primary,
        children: items.slice(1),
        primaryTier: queryBody ? getSymbolMatchTier(primary, rawQ) : 1,
        exactBase: Boolean(cleanPairQ && baseKey === cleanPairQ),
        popularRank: POPULAR_BASE_RANK.get(baseKey) ?? Number.MAX_SAFE_INTEGER,
        exchangeRank: exId ? EXCHANGE_ORDER[exId] : 99,
      };
    });

    // Order groups to surface as many distinct exchanges as possible up front for the same coin
    sections.sort((a, b) => {
      if (queryBody) {
        if (a.exactBase !== b.exactBase) return a.exactBase ? -1 : 1;
        if (a.primaryTier !== b.primaryTier) return a.primaryTier - b.primaryTier;
      }
      if (a.popularRank !== b.popularRank) return a.popularRank - b.popularRank;
      if (a.baseKey !== b.baseKey) return a.baseKey.localeCompare(b.baseKey);
      if (a.exchangeRank !== b.exchangeRank) return a.exchangeRank - b.exchangeRank;
      return a.primary.symbol.localeCompare(b.primary.symbol);
    });

    return {
      totalCount: matched.length,
      groupedSections: sections,
    };
  }, [symbols, categoryFilter, marketFilter, quoteFilter, query]);

  const visibleRows = useMemo<SearchRowEntry[]>(() => {
    const out: SearchRowEntry[] = [];
    for (const sec of groupedSections) {
      const isExpanded = expandedGroups.has(sec.groupKey);
      out.push({
        key: `${sec.primary.exchange}:${sec.primary.symbol}`,
        item: sec.primary,
        groupKey: sec.groupKey,
        isChild: false,
        childCount: sec.children.length,
        isExpanded,
      });
      if (isExpanded) {
        for (const child of sec.children) {
          out.push({
            key: `${child.exchange}:${child.symbol}`,
            item: child,
            groupKey: sec.groupKey,
            isChild: true,
            childCount: 0,
            isExpanded: false,
          });
        }
      }
    }
    return out;
  }, [groupedSections, expandedGroups]);

  useEffect(() => {
    setActiveIndex(0);
    setExpandedGroups(new Set());
  }, [categoryFilter, exchangeFilter, marketFilter, quoteFilter, query, open]);

  useEffect(() => {
    const el = itemRefs.current[activeIndex];
    if (el && listRef.current) {
      el.scrollIntoView({ block: 'nearest' });
    }
  }, [activeIndex]);

  if (!mounted) return null;

  const isZh = locale === 'zh-CN';
  const fallbackExchange: MarketExchangeId =
    dataSource === 'mock' ? 'binance' : exchangeFilter !== 'all' ? exchangeFilter : dataSource;

  const trimmedQuery = query.trim();
  const customParsed =
    trimmedQuery.length >= 2 && /^[A-Za-z0-9:./_ -]+$/.test(trimmedQuery)
      ? normalizeCustomSymbol(trimmedQuery)
      : { ticker: '', market: undefined as 'spot' | 'perp' | undefined };
  const customTargetEx: MarketExchangeId = customParsed.exchange ?? fallbackExchange;
  const customQualified =
    dataSource === 'mock' || !customParsed.ticker
      ? customParsed.ticker
      : formatQualifiedSymbol(customTargetEx, customParsed.ticker, customParsed.market);
  const showQuickRow =
    customParsed.ticker.length > 0 &&
    !symbols.some(
      (s) =>
        s.symbol.toUpperCase() === customParsed.ticker.toUpperCase() &&
        (normalizeExchangeId(s.exchange) ?? fallbackExchange) === customTargetEx,
    );

  const handleSelectItem = (item: SymbolInfo) => {
    if (dataSource === 'mock') {
      setActiveSymbol(item.symbol);
    } else {
      setActiveSymbol(getQualifiedForItem(item, fallbackExchange));
    }
    setOpen(false);
  };

  const handleSelectRawSymbol = () => {
    if (!customQualified) return;
    setActiveSymbol(customQualified);
    setOpen(false);
  };

  const handleAddWatchlist = (e: React.MouseEvent, targetSym: string, displayLabel: string) => {
    e.stopPropagation();
    addWatchlistSymbol(targetSym);
    pushToast(
      isZh ? '已添加到自选列表' : 'Added to Watchlist',
      displayLabel,
      'info',
    );
  };

  const toggleGroup = (groupKey: string) => {
    setExpandedGroups((prev) => {
      const next = new Set(prev);
      if (next.has(groupKey)) {
        next.delete(groupKey);
      } else {
        next.add(groupKey);
      }
      return next;
    });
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
        className={`tv-modal-glass w-[820px] max-w-[95vw] h-[min(680px,86vh)] overflow-hidden flex flex-col ${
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
                  Math.min(Math.max(0, visibleRows.length - 1), prev + 1),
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
                if (visibleRows.length > 0) {
                  handleSelectItem(visibleRows[Math.min(activeIndex, visibleRows.length - 1)].item);
                } else if (customQualified) {
                  handleSelectRawSymbol();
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
                className="min-w-[116px]"
                options={[
                  { value: 'all', label: t(locale, 'search.exchangeAll') },
                  { value: 'binance', label: 'Binance' },
                  { value: 'okx', label: 'OKX' },
                  { value: 'bybit', label: 'Bybit' },
                  { value: 'bitget', label: 'Bitget' },
                  { value: 'gate', label: 'Gate' },
                ]}
              />
            )}

            {/* Market Segment Filter */}
            <CustomSelect<MarketFilter>
              size="sm"
              value={marketFilter}
              onChange={setMarketFilter}
              ariaLabel="Market segment filter"
              className="min-w-[96px]"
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
              {totalCount} {t(locale, 'search.resultsCount')}
            </span>
          </div>
        </div>

        {/* Results List (TradingView Style with collapsible per-exchange grouping) */}
        <div ref={listRef} className="flex-1 min-h-0 overflow-y-auto">
          {visibleRows.length === 0 && !showQuickRow && !fetching ? (
            <div
              className="px-6 py-12 text-center text-[13px]"
              style={{ color: 'var(--tv-text-sec)' }}
            >
              {isZh ? '未找到匹配的商品代码' : 'No matching symbols found'}
            </div>
          ) : (
            <>
              {visibleRows.map((row, idx) => {
                const { item, isChild, childCount, isExpanded, groupKey } = row;
                const qualified =
                  dataSource === 'mock'
                    ? item.symbol
                    : getQualifiedForItem(item, fallbackExchange);
                const inWatchlist =
                  watchlist.includes(qualified) ||
                  (dataSource === 'mock' && watchlist.includes(item.symbol));
                const isSelected = idx === activeIndex;
                const isPerp =
                  item.market === 'perp' || item.symbol.toUpperCase().endsWith('.P');
                const isTradfi = Boolean(
                  item.tradfi || (item.category && item.category !== 'crypto'),
                );
                const exId = normalizeExchangeId(item.exchange);

                return (
                  <div
                    key={row.key}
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
                    className={`group w-full flex items-center justify-between gap-3 cursor-pointer text-left transition-colors ${
                      isChild ? 'pl-12 pr-6 py-2' : 'px-6 py-2.5'
                    }`}
                    style={{
                      backgroundColor: isSelected
                        ? 'var(--tv-accent-soft)'
                        : isChild
                          ? 'var(--tv-glass-subtle)'
                          : 'transparent',
                      boxShadow: isSelected
                        ? 'inset 2px 0 0 var(--tv-accent)'
                        : isChild
                          ? 'inset 2px 0 0 var(--tv-glass-border)'
                          : undefined,
                      borderBottom: '1px solid var(--tv-glass-border)',
                      color: 'var(--tv-text)',
                    }}
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <CoinIcon symbol={item.symbol} size={isChild ? 24 : 30} />
                      <div className="min-w-0 flex flex-col gap-0.5">
                        <div className="flex items-center gap-2 min-w-0">
                          <span
                            className={`font-semibold tracking-tight shrink-0 ${
                              isChild ? 'text-[13px]' : 'text-[14px]'
                            }`}
                          >
                            {item.symbol}
                          </span>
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
                        <div className="flex items-center gap-2 min-w-0">
                          <span
                            className="text-[11.5px] truncate"
                            style={{ color: 'var(--tv-text-sec)' }}
                          >
                            {item.name}
                          </span>
                          <span
                            className="px-1.5 py-[1px] rounded text-[9.5px] font-semibold tracking-wide uppercase shrink-0"
                            style={{
                              backgroundColor: isPerp
                                ? 'rgba(245, 158, 11, 0.14)'
                                : 'var(--tv-hover)',
                              color: isPerp ? '#F59E0B' : 'var(--tv-text-sec)',
                            }}
                          >
                            {t(locale, isPerp ? 'search.badgePerp' : 'search.badgeSpot')}
                          </span>
                        </div>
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
                          onClick={(e) =>
                            handleAddWatchlist(e, qualified, `${item.symbol} · ${item.exchange}`)
                          }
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

                      <div className="flex items-center gap-2 justify-end">
                        <span
                          className="text-[12.5px] font-medium"
                          style={{ color: isChild ? 'var(--tv-text-sec)' : 'var(--tv-text)' }}
                        >
                          {exId ? getExchangeDisplayName(exId) : item.exchange}
                        </span>

                        {!isChild && childCount > 0 && (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              toggleGroup(groupKey);
                            }}
                            title={
                              isZh
                                ? isExpanded
                                  ? '收起同交易所交易对'
                                  : `展开其余 ${childCount} 个交易对`
                                : isExpanded
                                  ? 'Collapse pairs'
                                  : `Show ${childCount} more pairs`
                            }
                            className="inline-flex items-center gap-0.5 px-1.5 h-5 rounded-full text-[11px] font-medium tabular-nums cursor-pointer border-0 transition-colors hover:bg-[var(--tv-glass-hover)]"
                            style={{
                              backgroundColor: isExpanded
                                ? 'var(--tv-accent-soft)'
                                : 'var(--tv-hover)',
                              color: isExpanded
                                ? 'var(--tv-accent)'
                                : 'var(--tv-text)',
                            }}
                          >
                            <span>+{childCount}</span>
                            <svg
                              width="10"
                              height="10"
                              viewBox="0 0 24 24"
                              fill="none"
                              stroke="currentColor"
                              strokeWidth="2.5"
                              strokeLinecap="round"
                              strokeLinejoin="round"
                              style={{
                                transform: isExpanded ? 'rotate(180deg)' : 'rotate(0deg)',
                                transition: 'transform 140ms ease',
                              }}
                            >
                              <path d="M6 9l6 6 6-6" />
                            </svg>
                          </button>
                        )}

                        <ExchangeIcon exchange={exId ?? 'paper'} size={isChild ? 16 : 20} />
                      </div>
                    </div>
                  </div>
                );
              })}

              {showQuickRow && (
                <div
                  role="button"
                  tabIndex={0}
                  onClick={handleSelectRawSymbol}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      handleSelectRawSymbol();
                    }
                  }}
                  className="group w-full px-6 py-3 flex items-center justify-between gap-2.5 cursor-pointer text-left hover:bg-[var(--tv-hover)] transition-colors"
                  style={{
                    borderBottom: '1px solid var(--tv-glass-border)',
                    color: 'var(--tv-text)',
                  }}
                >
                  <div className="flex items-center gap-3.5 min-w-0">
                    <CoinIcon symbol={customParsed.ticker} size={30} />
                    <div className="min-w-0">
                      <div className="font-semibold text-[14px] truncate">
                        {isZh
                          ? `直接使用 "${customParsed.ticker}"`
                          : `Use "${customParsed.ticker}" directly`}
                      </div>
                      <div
                        className="text-[12px] truncate"
                        style={{ color: 'var(--tv-text-sec)' }}
                      >
                        {isZh
                          ? `从 ${getExchangeDisplayName(customTargetEx)} 加载实时交易对`
                          : `Open pair on ${getExchangeDisplayName(customTargetEx)}`}
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center gap-2.5 shrink-0">
                    {!watchlist.includes(customQualified) && (
                      <button
                        type="button"
                        onClick={(e) =>
                          handleAddWatchlist(e, customQualified, customQualified)
                        }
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
                    <div className="flex items-center gap-2">
                      <span className="text-[12.5px] font-medium">
                        {dataSource === 'mock'
                          ? 'Mock'
                          : getExchangeDisplayName(customTargetEx)}
                      </span>
                      <ExchangeIcon
                        exchange={dataSource === 'mock' ? 'paper' : customTargetEx}
                        size={20}
                      />
                    </div>
                  </div>
                </div>
              )}
            </>
          )}
        </div>

        {/* Keyboard Navigation Footer */}
        <div
          className="h-9 px-6 flex items-center text-[11.5px] shrink-0"
          style={{
            borderTop: '1px solid var(--tv-glass-border)',
            color: 'var(--tv-text-sec)',
          }}
        >
          <span>{t(locale, 'search.keyboardHint')}</span>
        </div>
      </div>
    </div>
  );
}
