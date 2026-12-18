import { useEffect, useState } from 'react';
import type { SymbolInfo } from '@tradiya/shared';
import { t } from '../i18n/translations';
import { hybridDatafeed, useWorkspaceStore } from '../stores/workspaceStore';
import { IconClose, IconSearch } from './Icons';

export function SymbolSearchModal() {
  const open = useWorkspaceStore((s) => s.symbolModalOpen);
  const setOpen = useWorkspaceStore((s) => s.setSymbolModalOpen);
  const setActiveSymbol = useWorkspaceStore((s) => s.setActiveSymbol);
  const locale = useWorkspaceStore((s) => s.appearance.locale);

  const [query, setQuery] = useState('');
  const [symbols, setSymbols] = useState<SymbolInfo[]>([]);

  useEffect(() => {
    if (!open) return;
    setQuery('');
    hybridDatafeed
      .getSymbols('')
      .then(setSymbols)
      .catch(() => {});
  }, [open]);

  if (!open) return null;

  const filtered = symbols.filter((s) => {
    const q = query.trim().toUpperCase();
    if (!q) return true;
    return s.symbol.includes(q) || s.name.toUpperCase().includes(q);
  });

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center pt-16 bg-black/50"
      onMouseDown={() => setOpen(false)}
    >
      <div
        className="tv-popover w-[480px] max-w-[92vw] overflow-hidden flex flex-col"
        onMouseDown={(e) => e.stopPropagation()}
      >
        <div
          className="h-11 px-3 flex items-center gap-2"
          style={{ borderBottom: '1px solid var(--tv-border)' }}
        >
          <IconSearch size={16} />
          <input
            autoFocus
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={t(locale, 'search.placeholder')}
            className="flex-1 bg-transparent border-0 outline-none text-[13px]"
            style={{ color: 'var(--tv-text)' }}
          />
          <button
            type="button"
            onClick={() => setOpen(false)}
            className="tv-btn h-7 w-7 p-0"
            aria-label={t(locale, 'common.close')}
            title={t(locale, 'common.close')}
          >
            <IconClose size={14} />
          </button>
        </div>

        <div className="max-h-80 overflow-y-auto">
          {filtered.length === 0 ? (
            <div
              className="px-4 py-6 text-center text-[12px]"
              style={{ color: 'var(--tv-text-sec)' }}
            >
              {locale === 'zh-CN' ? '未找到匹配的商品代码' : 'No matching symbols found'}
            </div>
          ) : (
            filtered.map((item) => (
              <button
                key={item.symbol}
                type="button"
                onClick={() => {
                  setActiveSymbol(item.symbol);
                  setOpen(false);
                }}
                className="w-full px-3.5 py-2 flex items-center justify-between border-0 bg-transparent cursor-pointer text-left hover:bg-[var(--tv-hover)]"
                style={{
                  borderBottom: '1px solid var(--tv-border)',
                  color: 'var(--tv-text)',
                }}
              >
                <div>
                  <span className="font-semibold text-[13px]">{item.symbol}</span>
                  <span className="ml-2 text-[11px]" style={{ color: 'var(--tv-text-sec)' }}>
                    {item.name}
                  </span>
                </div>
                <span
                  className="text-[10px] px-1.5 py-0.5 rounded"
                  style={{
                    color: 'var(--tv-text-sec)',
                    border: '1px solid var(--tv-border)',
                  }}
                >
                  {item.exchange}
                </span>
              </button>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
