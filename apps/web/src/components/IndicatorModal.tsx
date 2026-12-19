import { useEffect, useState } from 'react';
import type { BuiltinIndicatorType, IndicatorConfig } from '@tradiya/shared';
import { t } from '../i18n/translations';
import { useAnimatedPresence } from '../hooks/useAnimatedPresence';
import { useWorkspaceStore } from '../stores/workspaceStore';
import { IconClose, IconSearch } from './Icons';

interface IndicatorTemplate {
  type: BuiltinIndicatorType;
  name: string;
  nameZh: string;
  desc: string;
  descZh: string;
  pane: 'main' | 'sub';
  params: Record<string, number | string | boolean>;
  colors?: Record<string, string>;
}

const BUILTIN_CATALOG: IndicatorTemplate[] = [
  {
    type: 'MA',
    name: 'Moving Average (MA)',
    nameZh: '移动平均线 (MA)',
    desc: 'Simple Moving Average overlay',
    descZh: '主图简单移动平均线叠加',
    pane: 'main',
    params: { period: 20, source: 'close' },
    colors: { ma: '#2962FF' },
  },
  {
    type: 'EMA',
    name: 'Exponential Moving Average (EMA)',
    nameZh: '指数移动平均线 (EMA)',
    desc: 'Exponential Moving Average overlay',
    descZh: '主图指数加权移动平均线',
    pane: 'main',
    params: { period: 50, source: 'close' },
    colors: { ema: '#FF9800' },
  },
  {
    type: 'WMA',
    name: 'Weighted Moving Average (WMA)',
    nameZh: '加权移动平均线 (WMA)',
    desc: 'Linearly weighted average',
    descZh: '主图线性加权移动平均线',
    pane: 'main',
    params: { period: 20, source: 'close' },
    colors: { wma: '#AB47BC' },
  },
  {
    type: 'BOLL',
    name: 'Bollinger Bands (BOLL)',
    nameZh: '布林带 (BOLL)',
    desc: '20-period SMA ± 2 StdDev bands',
    descZh: '20 周期均线 ± 2 倍标准差通道',
    pane: 'main',
    params: { period: 20, mult: 2 },
  },
  {
    type: 'VWAP',
    name: 'Volume Weighted Average Price (VWAP)',
    nameZh: '成交量加权平均价 (VWAP)',
    desc: 'Cumulative intraday benchmark',
    descZh: '日内累计成交量加权均价基准',
    pane: 'main',
    params: {},
  },
  {
    type: 'SAR',
    name: 'Parabolic SAR',
    nameZh: '抛物线转向指标 (SAR)',
    desc: 'Trend reversal stop-and-reverse dots',
    descZh: '趋势反转停损点位指示器',
    pane: 'main',
    params: { start: 0.02, inc: 0.02, max: 0.2 },
  },
  {
    type: 'VOL',
    name: 'Volume (VOL)',
    nameZh: '成交量 (VOL)',
    desc: 'Up/Down bar volume histogram',
    descZh: '红绿涨跌成交量柱状图及均线',
    pane: 'sub',
    params: { maPeriod: 5 },
  },
  {
    type: 'MACD',
    name: 'MACD (12, 26, 9)',
    nameZh: '指数平滑异同平均线 (MACD)',
    desc: 'Moving Average Convergence Divergence',
    descZh: '经典快慢均线差离与动能柱',
    pane: 'sub',
    params: { fast: 12, slow: 26, signal: 9 },
  },
  {
    type: 'RSI',
    name: 'Relative Strength Index (RSI 14)',
    nameZh: '相对强弱指标 (RSI 14)',
    desc: 'Wilder momentum oscillator (70/30)',
    descZh: 'Wilder 强弱震荡指标（超买70 / 超卖30）',
    pane: 'sub',
    params: { period: 14 },
  },
  {
    type: 'KDJ',
    name: 'Stochastic KDJ (9, 3, 3)',
    nameZh: '随机指标 (KDJ 9, 3, 3)',
    desc: 'K, D, J stochastic lines',
    descZh: 'K、D、J 三线随机摆动指标',
    pane: 'sub',
    params: { n: 9, m1: 3, m2: 3 },
  },
  {
    type: 'ATR',
    name: 'Average True Range (ATR 14)',
    nameZh: '平均真实波幅 (ATR 14)',
    desc: 'Volatility indicator',
    descZh: '市场波动率与止损幅度参考指标',
    pane: 'sub',
    params: { period: 14 },
  },
  {
    type: 'OBV',
    name: 'On-Balance Volume (OBV)',
    nameZh: '能量潮指标 (OBV)',
    desc: 'Cumulative volume flow',
    descZh: '累计成交量流向与资金动能指标',
    pane: 'sub',
    params: {},
  },
];

export function IndicatorModal() {
  const open = useWorkspaceStore((s) => s.indicatorModalOpen);
  const setOpen = useWorkspaceStore((s) => s.setIndicatorModalOpen);
  const addIndicatorToActive = useWorkspaceStore((s) => s.addIndicatorToActive);
  const pushToast = useWorkspaceStore((s) => s.pushToast);
  const locale = useWorkspaceStore((s) => s.appearance.locale);

  const [query, setQuery] = useState('');
  const { mounted, exiting } = useAnimatedPresence(open, 170);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, setOpen]);

  if (!mounted) return null;

  const isZh = locale === 'zh-CN';

  const filtered = BUILTIN_CATALOG.filter((item) => {
    const q = query.trim().toLowerCase();
    if (!q) return true;
    return (
      item.name.toLowerCase().includes(q) ||
      item.nameZh.toLowerCase().includes(q) ||
      item.type.toLowerCase().includes(q) ||
      item.desc.toLowerCase().includes(q) ||
      item.descZh.toLowerCase().includes(q)
    );
  });

  const handleAdd = (tpl: IndicatorTemplate) => {
    const id = `ind_${tpl.type.toLowerCase()}_${Date.now()}`;
    const config: IndicatorConfig = {
      id,
      type: tpl.type,
      name:
        tpl.type === 'MA' || tpl.type === 'EMA' || tpl.type === 'WMA'
          ? `${tpl.type} (${tpl.params.period})`
          : tpl.type,
      pane: tpl.pane,
      paneId: tpl.pane === 'main' ? 'main' : `sub_${id}`,
      visible: true,
      params: { ...tpl.params },
      colors: tpl.colors ? { ...tpl.colors } : undefined,
    };
    addIndicatorToActive(config);
    pushToast(
      isZh ? '已添加指标' : 'Indicator Added',
      isZh ? tpl.nameZh : tpl.name,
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
        className={`tv-modal-glass w-[680px] max-w-[94vw] max-h-[82vh] overflow-hidden flex flex-col ${
          exiting ? 'tv-animate-modal-out' : 'tv-animate-modal'
        }`}
        onMouseDown={(e) => e.stopPropagation()}
      >
        <div
          className="h-14 px-6 flex items-center justify-between shrink-0"
          style={{ borderBottom: '1px solid var(--tv-glass-border)' }}
        >
          <span className="font-semibold text-[18px] tracking-tight">
            {t(locale, 'indModal.title')}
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

        <div
          className="h-12 px-7 flex items-center gap-3 shrink-0"
          style={{ borderBottom: '1px solid var(--tv-glass-border)' }}
        >
          <IconSearch size={17} />
          <input
            autoFocus
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={t(locale, 'indModal.placeholder')}
            className="flex-1 bg-transparent border-0 outline-none text-[13.5px]"
            style={{ color: 'var(--tv-text)' }}
          />
        </div>

        <div className="flex-1 min-h-0 overflow-y-auto">
          {filtered.length === 0 ? (
            <div
              className="px-7 py-10 text-center text-[13px]"
              style={{ color: 'var(--tv-text-sec)' }}
            >
              {isZh ? '未找到匹配的技术指标' : 'No matching indicators found'}
            </div>
          ) : (
            filtered.map((item) => (
              <button
                key={item.type}
                type="button"
                onClick={() => handleAdd(item)}
                className="w-full px-7 py-3.5 flex items-center justify-between gap-4 border-0 bg-transparent cursor-pointer text-left hover:bg-[var(--tv-hover)] transition-colors"
                style={{
                  borderBottom: '1px solid var(--tv-glass-border)',
                  color: 'var(--tv-text)',
                }}
              >
                <div>
                  <div className="font-semibold text-[14px]">
                    {isZh ? item.nameZh : item.name}
                  </div>
                  <div className="text-[12.5px] mt-0.5" style={{ color: 'var(--tv-text-sec)' }}>
                    {isZh ? item.descZh : item.desc}
                  </div>
                </div>
                <span
                  className="text-[11.5px] px-2 py-0.5 rounded shrink-0"
                  style={{
                    color: 'var(--tv-text-sec)',
                    border: '1px solid var(--tv-border)',
                  }}
                >
                  {item.pane === 'main'
                    ? t(locale, 'indModal.overlay')
                    : t(locale, 'indModal.subPane')}
                </span>
              </button>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
