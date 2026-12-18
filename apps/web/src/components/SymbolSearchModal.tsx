import { useEffect, useRef, useState } from 'react';
import type { SymbolInfo } from '@tradiya/shared';
import { t } from '../i18n/translations';
import { hybridDatafeed, useWorkspaceStore } from '../stores/workspaceStore';
import { CoinIcon } from './CoinIcon';
import { IconClose, IconSearch } from './Icons';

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
  const [symbols, setSymbols] = useState<SymbolInfo[]>([]);
  const [loading, setLoading] = useState(false);

  const wasOpenRef = useRef(false);

  useEffect(() => {
    if (!open) {
      wasOpenRef.current = false;
      setQuery('');
      setLoading(false);
      return;
    }

    const isInitialOpen = !wasOpenRef.current;
    wasOpenRef.current = true;
    const searchQuery = isInitialOpen ? '' : query;

    let cancelled = false;
    setLoading(true);

    const fetchSymbols = () => {
      hybridDatafeed
        .getSymbols(searchQuery)
        .then((list) => {
          if (!cancelled) {
            setSymbols(list);
          }
        })
        .catch(() => {})
        .finally(() => {
          if (!cancelled) {
            setLoading(false);
          }
        });
    };

    if (isInitialOpen) {
      fetchSymbols();
      return () => {
        cancelled = true;
      };
    }

    const timer = window.setTimeout(fetchSymbols, 120);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [open, query, dataSource]);

  if (!open) return null;

  const sourceLabel =
    dataSource === 'binance' ? 'Binance' : dataSource === 'okx' ? 'OKX' : 'Mock';

  const trimmedQuery = query.trim();
  const upperQuery = trimmedQuery.toUpperCase();
  const filtered = symbols.filter((s) => {
    if (!upperQuery) return true;
    return s.symbol.includes(upperQuery) || s.name.toUpperCase().includes(upperQuery);
  });

  const normalizedQuery = trimmedQuery.length >= 2 ? normalizeCustomSymbol(trimmedQuery) : '';
  const showQuickRow =
    normalizedQuery.length > 0 && !filtered.some((s) => s.symbol === normalizedQuery);

  const handleSelectSymbol = (symbol: string) => {
    setActiveSymbol(symbol);
    setOpen(false);
  };

  const handleAddWatchlist = (e: React.MouseEvent, symbol: string) => {
    e.stopPropagation();
    addWatchlistSymbol(symbol);
    pushToast(
      locale === 'zh-CN' ? '已添加到自选列表' : 'Added to Watchlist',
      symbol,
      'info',
    );
  };

  return (
    <div
      className="tv-animate-backdrop fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/55"
      onMouseDown={() => setOpen(false)}
    >
      <div
        className="tv-popover tv-animate-modal w-[680px] max-w-[94vw] max-h-[82vh] overflow-hidden flex flex-col"
        onMouseDown={(e) => e.stopPropagation()}
      >
        <div
          className="h-12 px-4 flex items-center gap-2.5 shrink-0"
          style={{ borderBottom: '1px solid var(--tv-border)' }}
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
              if (e.key === 'Enter') {
                e.preventDefault();
                if (filtered.length > 0) {
                  handleSelectSymbol(filtered[0].symbol);
                } else if (normalizedQuery) {
                  handleSelectSymbol(normalizedQuery);
                }
              }
            }}
            placeholder={t(locale, 'search.placeholder')}
            className="flex-1 bg-transparent border-0 outline-none text-[15px]"
            style={{ color: 'var(--tv-text)' }}
          />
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

        {loading && (
          <div
            className="px-4 py-2 flex items-center gap-2 text-[12px]"
            style={{
              backgroundColor: 'var(--tv-bg)',
              borderBottom: '1px solid var(--tv-border)',
              color: 'var(--tv-text-sec)',
            }}
          >
            <span
              className="w-2 h-2 rounded-full animate-pulse shrink-0"
              style={{ backgroundColor: 'var(--tv-accent)' }}
            />
            <span>
              {locale === 'zh-CN'
                ? `正在加载 ${sourceLabel} 交易对...`
                : `Loading ${sourceLabel} symbols...`}
            </span>
          </div>
        )}

        <div className="flex-1 min-h-0 overflow-y-auto">
          {filtered.length === 0 && !showQuickRow && !loading ? (
            <div
              className="px-4 py-8 text-center text-[13px]"
              style={{ color: 'var(--tv-text-sec)' }}
            >
              {locale === 'zh-CN' ? '未找到匹配的商品代码' : 'No matching symbols found'}
            </div>
          ) : (
            <>
              {filtered.map((item) => {
                const inWatchlist = watchlist.includes(item.symbol);
                return (
                  <div
                    key={item.symbol}
                    role="button"
                    tabIndex={0}
                    onClick={() => handleSelectSymbol(item.symbol)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        handleSelectSymbol(item.symbol);
                      }
                    }}
                    className="group w-full px-4 py-3 flex items-center justify-between gap-2.5 cursor-pointer text-left hover:bg-[var(--tv-hover)] transition-colors"
                    style={{
                      borderBottom: '1px solid var(--tv-border)',
                      color: 'var(--tv-text)',
                    }}
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <CoinIcon symbol={item.symbol} size={28} />
                      <div className="min-w-0 truncate">
                        <span className="font-semibold text-[14px]">{item.symbol}</span>
                        <span
                          className="ml-2.5 text-[12.5px]"
                          style={{ color: 'var(--tv-text-sec)' }}
                        >
                          {item.name}
                        </span>
                      </div>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      {inWatchlist ? (
                        <span
                          className="text-[11.5px] px-2 py-0.5 rounded"
                          style={{
                            color: 'var(--tv-up)',
                            backgroundColor: 'rgba(8, 153, 129, 0.12)',
                          }}
                        >
                          {locale === 'zh-CN' ? '已自选' : 'Saved'}
                        </span>
                      ) : (
                        <button
                          type="button"
                          onClick={(e) => handleAddWatchlist(e, item.symbol)}
                          className="opacity-0 group-hover:opacity-100 focus:opacity-100 text-[11.5px] px-2 py-0.5 rounded border cursor-pointer transition-opacity"
                          style={{
                            color: 'var(--tv-accent)',
                            borderColor: 'var(--tv-accent)',
                            backgroundColor: 'var(--tv-accent-soft)',
                          }}
                          title={locale === 'zh-CN' ? '添加到自选列表' : 'Add to watchlist'}
                        >
                          {locale === 'zh-CN' ? '+ 自选' : '+ Watch'}
                        </button>
                      )}
                      <span
                        className="text-[11.5px] px-2 py-0.5 rounded"
                        style={{
                          color: 'var(--tv-text-sec)',
                          border: '1px solid var(--tv-border)',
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
                  onClick={() => handleSelectSymbol(normalizedQuery)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      handleSelectSymbol(normalizedQuery);
                    }
                  }}
                  className="group w-full px-4 py-3 flex items-center justify-between gap-2.5 cursor-pointer text-left hover:bg-[var(--tv-hover)] transition-colors"
                  style={{
                    borderBottom: '1px solid var(--tv-border)',
                    color: 'var(--tv-text)',
                  }}
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <CoinIcon symbol={normalizedQuery} size={28} />
                    <div className="min-w-0">
                      <div className="font-semibold text-[14px] truncate">
                        {locale === 'zh-CN'
                          ? `直接使用 "${normalizedQuery}"`
                          : `Use "${normalizedQuery}" directly`}
                      </div>
                      <div
                        className="text-[12.5px] truncate"
                        style={{ color: 'var(--tv-text-sec)' }}
                      >
                        {locale === 'zh-CN'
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
                        className="opacity-0 group-hover:opacity-100 focus:opacity-100 text-[11.5px] px-2 py-0.5 rounded border cursor-pointer transition-opacity"
                        style={{
                          color: 'var(--tv-accent)',
                          borderColor: 'var(--tv-accent)',
                          backgroundColor: 'var(--tv-accent-soft)',
                        }}
                      >
                        {locale === 'zh-CN' ? '+ 自选' : '+ Watch'}
                      </button>
                    )}
                    <span
                      className="text-[11.5px] px-2 py-0.5 rounded"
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
      </div>
    </div>
  );
}
