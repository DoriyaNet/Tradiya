import { useState } from 'react';
import type { BuiltinIndicatorType, IndicatorConfig } from '@tradiya/shared';
import { useWorkspaceStore } from '../stores/workspaceStore';
import { IconClose, IconSearch } from './Icons';

interface IndicatorTemplate {
  type: BuiltinIndicatorType;
  name: string;
  desc: string;
  pane: 'main' | 'sub';
  params: Record<string, number | string | boolean>;
  colors?: Record<string, string>;
}

const BUILTIN_CATALOG: IndicatorTemplate[] = [
  {
    type: 'MA',
    name: 'Moving Average (MA)',
    desc: 'Simple Moving Average overlay',
    pane: 'main',
    params: { period: 20, source: 'close' },
    colors: { ma: '#2962FF' },
  },
  {
    type: 'EMA',
    name: 'Exponential Moving Average (EMA)',
    desc: 'Exponential Moving Average overlay',
    pane: 'main',
    params: { period: 50, source: 'close' },
    colors: { ema: '#FF9800' },
  },
  {
    type: 'WMA',
    name: 'Weighted Moving Average (WMA)',
    desc: 'Linearly weighted average',
    pane: 'main',
    params: { period: 20, source: 'close' },
    colors: { wma: '#AB47BC' },
  },
  {
    type: 'BOLL',
    name: 'Bollinger Bands (BOLL)',
    desc: '20-period SMA ± 2 StdDev bands',
    pane: 'main',
    params: { period: 20, mult: 2 },
  },
  {
    type: 'VWAP',
    name: 'Volume Weighted Average Price (VWAP)',
    desc: 'Cumulative intraday benchmark',
    pane: 'main',
    params: {},
  },
  {
    type: 'SAR',
    name: 'Parabolic SAR',
    desc: 'Trend reversal stop-and-reverse dots',
    pane: 'main',
    params: { start: 0.02, inc: 0.02, max: 0.2 },
  },
  {
    type: 'VOL',
    name: 'Volume (VOL)',
    desc: 'Up/Down bar volume histogram',
    pane: 'sub',
    params: { maPeriod: 5 },
  },
  {
    type: 'MACD',
    name: 'MACD (12, 26, 9)',
    desc: 'Moving Average Convergence Divergence',
    pane: 'sub',
    params: { fast: 12, slow: 26, signal: 9 },
  },
  {
    type: 'RSI',
    name: 'Relative Strength Index (RSI 14)',
    desc: 'Wilder momentum oscillator (70/30)',
    pane: 'sub',
    params: { period: 14 },
  },
  {
    type: 'KDJ',
    name: 'Stochastic KDJ (9, 3, 3)',
    desc: 'K, D, J stochastic lines',
    pane: 'sub',
    params: { n: 9, m1: 3, m2: 3 },
  },
  {
    type: 'ATR',
    name: 'Average True Range (ATR 14)',
    desc: 'Volatility indicator',
    pane: 'sub',
    params: { period: 14 },
  },
  {
    type: 'OBV',
    name: 'On-Balance Volume (OBV)',
    desc: 'Cumulative volume flow',
    pane: 'sub',
    params: {},
  },
];

export function IndicatorModal() {
  const open = useWorkspaceStore((s) => s.indicatorModalOpen);
  const setOpen = useWorkspaceStore((s) => s.setIndicatorModalOpen);
  const addIndicatorToActive = useWorkspaceStore((s) => s.addIndicatorToActive);
  const pushToast = useWorkspaceStore((s) => s.pushToast);

  const [query, setQuery] = useState('');

  if (!open) return null;

  const filtered = BUILTIN_CATALOG.filter((item) => {
    const q = query.trim().toLowerCase();
    if (!q) return true;
    return (
      item.name.toLowerCase().includes(q) ||
      item.type.toLowerCase().includes(q) ||
      item.desc.toLowerCase().includes(q)
    );
  });

  const handleAdd = (tpl: IndicatorTemplate) => {
    const id = `ind_${tpl.type.toLowerCase()}_${Date.now()}`;
    const config: IndicatorConfig = {
      id,
      type: tpl.type,
      name: tpl.type === 'MA' || tpl.type === 'EMA' || tpl.type === 'WMA'
        ? `${tpl.type} (${tpl.params.period})`
        : tpl.type,
      pane: tpl.pane,
      paneId: tpl.pane === 'main' ? 'main' : `sub_${id}`,
      visible: true,
      params: { ...tpl.params },
      colors: tpl.colors ? { ...tpl.colors } : undefined,
    };
    addIndicatorToActive(config);
    pushToast('Indicator Added', tpl.name, 'info');
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center pt-16 bg-black/50"
      onMouseDown={() => setOpen(false)}
    >
      <div
        className="tv-popover w-[520px] max-w-[92vw] overflow-hidden flex flex-col"
        onMouseDown={(e) => e.stopPropagation()}
      >
        <div
          className="h-11 px-3 flex items-center justify-between"
          style={{ borderBottom: '1px solid var(--tv-border)' }}
        >
          <span className="font-semibold text-[13px]">Indicators & Metrics</span>
          <button
            type="button"
            onClick={() => setOpen(false)}
            className="tv-btn h-7 w-7 p-0"
          >
            <IconClose size={14} />
          </button>
        </div>

        <div
          className="h-10 px-3 flex items-center gap-2"
          style={{ borderBottom: '1px solid var(--tv-border)' }}
        >
          <IconSearch size={15} />
          <input
            autoFocus
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search built-in indicators (BOLL, MACD, RSI, EMA...)"
            className="flex-1 bg-transparent border-0 outline-none text-[12px]"
            style={{ color: 'var(--tv-text)' }}
          />
        </div>

        <div className="max-h-96 overflow-y-auto">
          {filtered.map((item) => (
            <button
              key={item.type}
              type="button"
              onClick={() => handleAdd(item)}
              className="w-full px-3.5 py-2.5 flex items-center justify-between border-0 bg-transparent cursor-pointer text-left hover:bg-[var(--tv-hover)]"
              style={{
                borderBottom: '1px solid var(--tv-border)',
                color: 'var(--tv-text)',
              }}
            >
              <div>
                <div className="font-semibold text-[12px]">{item.name}</div>
                <div className="text-[11px]" style={{ color: 'var(--tv-text-sec)' }}>
                  {item.desc}
                </div>
              </div>
              <span
                className="text-[10px] px-1.5 py-0.5 rounded"
                style={{
                  color: 'var(--tv-text-sec)',
                  border: '1px solid var(--tv-border)',
                }}
              >
                {item.pane === 'main' ? 'Overlay' : 'Sub-Pane'}
              </span>
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
