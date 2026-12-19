import { useEffect, useState } from 'react';
import {
  ALL_LIQUIDATION_WINDOWS,
  ALL_ORDERFLOW_EXCHANGES,
  DEFAULT_ORDERFLOW_OVERLAY,
  type OrderflowExchange,
  type OrderflowMarketType,
  type OrderflowOverlaySettings,
} from '@tradiya/shared';
import { t } from '../i18n/translations';
import { useAnimatedPresence } from '../hooks/useAnimatedPresence';
import { useWorkspaceStore } from '../stores/workspaceStore';
import { IconClose, IconServer } from './Icons';

function SectionTitle({ title }: { title: string }) {
  return (
    <div
      className="text-[11.5px] font-semibold uppercase tracking-wider"
      style={{ color: 'var(--tv-text-sec)' }}
    >
      {title}
    </div>
  );
}

function SettingRow({
  label,
  children,
}: {
  label: string;
  children: React.ReactNode;
}) {
  return (
    <div className="flex flex-col sm:flex-row sm:items-center gap-2 sm:gap-4 min-h-[40px]">
      <span
        className="sm:w-[136px] shrink-0 text-[13px]"
        style={{ color: 'var(--tv-text)' }}
      >
        {label}
      </span>
      <div className="flex-1 min-w-0 flex items-center gap-2.5">{children}</div>
    </div>
  );
}

type ModalTab = 'layers' | 'style';

const OVERLAY_LAYERS: Array<{
  key: keyof Pick<
    OrderflowOverlaySettings,
    | 'showOrderbookHeatmap'
    | 'showLiquidationHeatmap'
    | 'showLiquidationMap'
    | 'showOrderbookWalls'
    | 'showLiquidationEvents'
  >;
  titleKey: string;
  descKey: string;
}> = [
  {
    key: 'showOrderbookHeatmap',
    titleKey: 'orderflow.showOrderbookHeatmap',
    descKey: 'orderflow.descOrderbookHeatmap',
  },
  {
    key: 'showLiquidationHeatmap',
    titleKey: 'orderflow.showLiquidationHeatmap',
    descKey: 'orderflow.descLiquidationHeatmap',
  },
  {
    key: 'showLiquidationMap',
    titleKey: 'orderflow.showLiquidationMap',
    descKey: 'orderflow.descLiquidationMap',
  },
  {
    key: 'showOrderbookWalls',
    titleKey: 'orderflow.showOrderbookWalls',
    descKey: 'orderflow.descOrderbookWalls',
  },
  {
    key: 'showLiquidationEvents',
    titleKey: 'orderflow.showLiquidationEvents',
    descKey: 'orderflow.descLiquidationEvents',
  },
];

const MARKET_TYPES: Array<{ value: OrderflowMarketType; labelKey: string }> = [
  { value: 'perp', labelKey: 'orderflow.marketPerp' },
  { value: 'spot', labelKey: 'orderflow.marketSpot' },
  { value: 'all', labelKey: 'orderflow.marketAll' },
];

const EXCHANGE_LABELS: Record<OrderflowExchange, string> = {
  binance: 'Binance',
  okx: 'OKX',
  bybit: 'Bybit',
  bitget: 'Bitget',
  gate: 'Gate',
  hyperliquid: 'Hyperliquid',
};

const MIN_USD_OPTIONS: Array<{ value: number; label: string }> = [
  { value: 0, label: '$0' },
  { value: 10_000, label: '$10K' },
  { value: 50_000, label: '$50K' },
  { value: 100_000, label: '$100K' },
  { value: 250_000, label: '$250K' },
  { value: 500_000, label: '$500K' },
  { value: 1_000_000, label: '$1M' },
];

const LIQ_PALETTES: Array<{
  value: 'viridis' | 'magma' | 'classic';
  labelKey: string;
  gradient: string;
}> = [
  {
    value: 'viridis',
    labelKey: 'orderflow.paletteViridis',
    gradient: 'linear-gradient(90deg, #440154 0%, #21918c 55%, #fde725 100%)',
  },
  {
    value: 'magma',
    labelKey: 'orderflow.paletteMagma',
    gradient: 'linear-gradient(90deg, #1b0c41 0%, #cf4446 55%, #fcfdbf 100%)',
  },
  {
    value: 'classic',
    labelKey: 'orderflow.paletteClassic',
    gradient: 'linear-gradient(90deg, #1e3a8a 0%, #f59e0b 55%, #ef4444 100%)',
  },
];

export function OrderflowModal() {
  const open = useWorkspaceStore((s) => s.orderflowModalOpen);
  const setOpen = useWorkspaceStore((s) => s.setOrderflowModalOpen);
  const activeChartId = useWorkspaceStore((s) => s.activeChartId);
  const charts = useWorkspaceStore((s) => s.charts);
  const locale = useWorkspaceStore((s) => s.appearance.locale);
  const orderflowConnection = useWorkspaceStore((s) => s.orderflowConnection);
  const updateActiveOrderflowOverlay = useWorkspaceStore((s) => s.updateActiveOrderflowOverlay);
  const openSettingsAtTab = useWorkspaceStore((s) => s.openSettingsAtTab);

  const [tab, setTab] = useState<ModalTab>('layers');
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

  const activeChart = charts.find((c) => c.id === activeChartId) ?? charts[0];
  const overlay: OrderflowOverlaySettings = {
    ...DEFAULT_ORDERFLOW_OVERLAY,
    ...(activeChart?.orderflowOverlay ?? {}),
    exchanges: Array.isArray(activeChart?.orderflowOverlay?.exchanges)
      ? activeChart.orderflowOverlay.exchanges
      : DEFAULT_ORDERFLOW_OVERLAY.exchanges,
  };

  const toggleExchange = (ex: OrderflowExchange) => {
    const current = overlay.exchanges;
    const next = current.includes(ex)
      ? current.filter((item) => item !== ex)
      : [...current, ex];
    updateActiveOrderflowOverlay({ exchanges: next });
  };

  const isMock = orderflowConnection.mode === 'mock';
  const isOff = orderflowConnection.mode === 'off';

  const statusBadgeStyle = isOff
    ? {
        backgroundColor: 'var(--tv-glass-subtle)',
        color: 'var(--tv-text-sec)',
        border: '1px solid var(--tv-glass-border)',
      }
    : isMock
      ? {
          backgroundColor: 'var(--tv-accent-soft)',
          color: 'var(--tv-accent)',
          border: '1px solid rgba(41, 98, 255, 0.35)',
        }
      : {
          backgroundColor: 'rgba(8, 153, 129, 0.16)',
          color: 'var(--tv-up)',
          border: '1px solid rgba(8, 153, 129, 0.35)',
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
        aria-label={t(locale, 'orderflow.title')}
        onMouseDown={(e) => e.stopPropagation()}
        className={`tv-modal-glass w-[680px] max-w-[94vw] max-h-[84vh] overflow-hidden flex flex-col ${
          exiting ? 'tv-animate-modal-out' : 'tv-animate-modal'
        }`}
      >
        {/* Header */}
        <div
          className="h-14 px-6 flex items-center justify-between shrink-0"
          style={{ borderBottom: '1px solid var(--tv-glass-border)' }}
        >
          <div className="flex items-center gap-3 min-w-0">
            <span className="font-semibold text-[18px] tracking-tight truncate">
              {t(locale, 'orderflow.title')}
            </span>
            <span
              className="px-2 py-0.5 rounded-md text-[11.5px] font-semibold shrink-0"
              style={statusBadgeStyle}
            >
              {isOff ? t(locale, 'orderflow.modeOff') : isMock ? 'Mock' : 'Server'}
            </span>
          </div>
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

        {/* Top Tabs */}
        <div
          className="px-7 flex items-center gap-6 shrink-0"
          style={{ borderBottom: '1px solid var(--tv-glass-border)' }}
        >
          {(
            [
              { id: 'layers' as const, label: t(locale, 'orderflow.tabLayers') },
              { id: 'style' as const, label: t(locale, 'orderflow.tabStyle') },
            ] as const
          ).map((item) => {
            const active = tab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setTab(item.id)}
                className="relative py-3 text-[13.5px] font-medium bg-transparent border-0 cursor-pointer transition-colors"
                style={{
                  color: active ? 'var(--tv-text)' : 'var(--tv-text-sec)',
                }}
              >
                {item.label}
                {active && (
                  <span
                    className="absolute left-0 right-0 bottom-0 h-[2px]"
                    style={{ backgroundColor: 'var(--tv-accent)' }}
                  />
                )}
              </button>
            );
          })}
        </div>

        {/* Body */}
        <div className="flex-1 min-h-0 overflow-y-auto px-7 py-5">
          {tab === 'layers' ? (
            <div key="layers" className="tv-animate-symbol flex flex-col gap-6">
              {isOff && (
                <div
                  className="p-4 rounded-lg flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3"
                  style={{
                    backgroundColor: 'var(--tv-accent-soft)',
                    border: '1px solid var(--tv-accent)',
                  }}
                >
                  <div
                    className="text-[13px] leading-relaxed"
                    style={{ color: 'var(--tv-text)' }}
                  >
                    {t(locale, 'orderflow.modeOffBanner')}
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => {
                        setOpen(false);
                        openSettingsAtTab('orderflow');
                      }}
                      className="tv-btn h-8 px-3.5 text-[12.5px] font-semibold inline-flex items-center justify-center"
                      style={{
                        backgroundColor: 'var(--tv-accent)',
                        color: '#ffffff',
                      }}
                    >
                      {t(locale, 'orderflow.configureServer')}
                    </button>
                  </div>
                </div>
              )}

              {/* Section 1: Layers (checkbox-free framed cards) */}
              <div className="flex flex-col gap-3">
                <SectionTitle title={t(locale, 'orderflow.layers')} />
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {OVERLAY_LAYERS.map((layer) => {
                    const selected = Boolean(overlay[layer.key]);
                    return (
                      <button
                        key={layer.key}
                        type="button"
                        aria-pressed={selected}
                        onClick={() =>
                          updateActiveOrderflowOverlay({ [layer.key]: !selected })
                        }
                        className={`tv-option-card px-4 py-3.5 text-left flex flex-col gap-1 ${
                          selected ? 'is-selected' : ''
                        }`}
                      >
                        <span
                          className="text-[13.5px] font-semibold leading-snug"
                          style={{ color: 'var(--tv-text)' }}
                        >
                          {t(locale, layer.titleKey)}
                        </span>
                        <span
                          className="text-[12px] leading-relaxed"
                          style={{ color: 'var(--tv-text-sec)' }}
                        >
                          {t(locale, layer.descKey)}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div
                className="border-t"
                style={{ borderColor: 'var(--tv-glass-border)' }}
              />

              {/* Section 2: Market Type */}
              <div className="flex flex-col gap-3">
                <SectionTitle title={t(locale, 'orderflow.marketType')} />
                <div className="grid grid-cols-3 gap-2.5">
                  {MARKET_TYPES.map((opt) => {
                    const selected = overlay.marketType === opt.value;
                    return (
                      <button
                        key={opt.value}
                        type="button"
                        aria-pressed={selected}
                        onClick={() =>
                          updateActiveOrderflowOverlay({ marketType: opt.value })
                        }
                        className={`tv-option-card h-10 px-3 text-[13px] font-medium flex items-center justify-center ${
                          selected ? 'is-selected' : ''
                        }`}
                      >
                        {t(locale, opt.labelKey)}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Section 3: Liquidation Window */}
              <div className="flex flex-col gap-3">
                <SectionTitle title={t(locale, 'orderflow.window')} />
                <div className="grid grid-cols-5 gap-2.5">
                  {ALL_LIQUIDATION_WINDOWS.map((win) => {
                    const selected = overlay.liquidationWindow === win;
                    return (
                      <button
                        key={win}
                        type="button"
                        aria-pressed={selected}
                        onClick={() =>
                          updateActiveOrderflowOverlay({ liquidationWindow: win })
                        }
                        className={`tv-option-card h-9 px-2 text-[13px] font-medium tabular-nums flex items-center justify-center ${
                          selected ? 'is-selected' : ''
                        }`}
                      >
                        {win}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Section 4: Exchanges */}
              <div className="flex flex-col gap-3">
                <SectionTitle title={t(locale, 'orderflow.exchanges')} />
                <div className="flex flex-wrap gap-2.5">
                  <button
                    type="button"
                    aria-pressed={overlay.exchanges.length === 0}
                    onClick={() => updateActiveOrderflowOverlay({ exchanges: [] })}
                    className={`tv-option-card h-9 px-3.5 text-[13px] font-medium inline-flex items-center justify-center ${
                      overlay.exchanges.length === 0 ? 'is-selected' : ''
                    }`}
                  >
                    {t(locale, 'orderflow.allExchanges')}
                  </button>
                  {ALL_ORDERFLOW_EXCHANGES.map((ex) => {
                    const selected = overlay.exchanges.includes(ex);
                    return (
                      <button
                        key={ex}
                        type="button"
                        aria-pressed={selected}
                        onClick={() => toggleExchange(ex)}
                        className={`tv-option-card h-9 px-3.5 text-[13px] font-medium inline-flex items-center justify-center ${
                          selected ? 'is-selected' : ''
                        }`}
                      >
                        {EXCHANGE_LABELS[ex]}
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          ) : (
            <div key="style" className="tv-animate-symbol flex flex-col gap-6">
              {/* Group 1: Orderbook Heatmap Style */}
              <div className="flex flex-col gap-3.5">
                <SectionTitle title={t(locale, 'orderflow.sectionOrderbookStyle')} />

                <SettingRow label={t(locale, 'orderflow.obPalette')}>
                  <button
                    type="button"
                    aria-pressed={(overlay.orderbookPalette ?? 'aurora') === 'aurora'}
                    onClick={() =>
                      updateActiveOrderflowOverlay({ orderbookPalette: 'aurora' })
                    }
                    className={`tv-option-card h-9 flex-1 text-[13px] font-medium flex items-center justify-center ${
                      (overlay.orderbookPalette ?? 'aurora') === 'aurora'
                        ? 'is-selected'
                        : ''
                    }`}
                  >
                    {t(locale, 'orderflow.obPaletteAurora')}
                  </button>
                  <button
                    type="button"
                    aria-pressed={overlay.orderbookPalette === 'split'}
                    onClick={() =>
                      updateActiveOrderflowOverlay({ orderbookPalette: 'split' })
                    }
                    className={`tv-option-card h-9 flex-1 text-[13px] font-medium flex items-center justify-center ${
                      overlay.orderbookPalette === 'split' ? 'is-selected' : ''
                    }`}
                  >
                    {t(locale, 'orderflow.obPaletteSplit')}
                  </button>
                </SettingRow>

                <SettingRow label={t(locale, 'orderflow.obStyle')}>
                  <button
                    type="button"
                    aria-pressed={(overlay.orderbookHeatmapStyle ?? 'smooth') === 'smooth'}
                    onClick={() =>
                      updateActiveOrderflowOverlay({ orderbookHeatmapStyle: 'smooth' })
                    }
                    className={`tv-option-card h-9 flex-1 text-[13px] font-medium flex items-center justify-center ${
                      (overlay.orderbookHeatmapStyle ?? 'smooth') === 'smooth'
                        ? 'is-selected'
                        : ''
                    }`}
                  >
                    {t(locale, 'orderflow.obStyleSmooth')}
                  </button>
                  <button
                    type="button"
                    aria-pressed={overlay.orderbookHeatmapStyle === 'classic'}
                    onClick={() =>
                      updateActiveOrderflowOverlay({ orderbookHeatmapStyle: 'classic' })
                    }
                    className={`tv-option-card h-9 flex-1 text-[13px] font-medium flex items-center justify-center ${
                      overlay.orderbookHeatmapStyle === 'classic' ? 'is-selected' : ''
                    }`}
                  >
                    {t(locale, 'orderflow.obStyleClassic')}
                  </button>
                </SettingRow>

                <SettingRow label={t(locale, 'orderflow.obSides')}>
                  <button
                    type="button"
                    aria-pressed={overlay.showOrderbookBids !== false}
                    onClick={() =>
                      updateActiveOrderflowOverlay({
                        showOrderbookBids: overlay.showOrderbookBids === false,
                      })
                    }
                    className={`tv-option-card h-9 flex-1 text-[13px] font-medium flex items-center justify-center ${
                      overlay.showOrderbookBids !== false ? 'is-selected' : ''
                    }`}
                  >
                    {t(locale, 'orderflow.bids')}
                  </button>
                  <button
                    type="button"
                    aria-pressed={overlay.showOrderbookAsks !== false}
                    onClick={() =>
                      updateActiveOrderflowOverlay({
                        showOrderbookAsks: overlay.showOrderbookAsks === false,
                      })
                    }
                    className={`tv-option-card h-9 flex-1 text-[13px] font-medium flex items-center justify-center ${
                      overlay.showOrderbookAsks !== false ? 'is-selected' : ''
                    }`}
                  >
                    {t(locale, 'orderflow.asks')}
                  </button>
                </SettingRow>
              </div>

              <div
                className="border-t"
                style={{ borderColor: 'var(--tv-glass-border)' }}
              />

              {/* Group 2: Liquidation Palette & Filter */}
              <div className="flex flex-col gap-3.5">
                <SectionTitle title={t(locale, 'orderflow.sectionLiqAndFilter')} />

                <SettingRow label={t(locale, 'orderflow.palette')}>
                  <div className="grid grid-cols-3 gap-2.5 flex-1">
                    {LIQ_PALETTES.map((pal) => {
                      const selected =
                        (overlay.liquidationPalette ?? 'viridis') === pal.value;
                      return (
                        <button
                          key={pal.value}
                          type="button"
                          aria-pressed={selected}
                          onClick={() =>
                            updateActiveOrderflowOverlay({ liquidationPalette: pal.value })
                          }
                          className={`tv-option-card px-3 py-2 flex flex-col gap-1.5 items-center justify-center ${
                            selected ? 'is-selected' : ''
                          }`}
                        >
                          <span
                            className="w-full h-1.5 rounded-full"
                            style={{ background: pal.gradient }}
                          />
                          <span className="text-[12.5px] font-medium">
                            {t(locale, pal.labelKey)}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </SettingRow>

                <SettingRow label={t(locale, 'orderflow.minUsd')}>
                  <div className="flex flex-wrap gap-2 flex-1">
                    {MIN_USD_OPTIONS.map((opt) => {
                      const selected = overlay.minUsdThreshold === opt.value;
                      return (
                        <button
                          key={opt.value}
                          type="button"
                          aria-pressed={selected}
                          onClick={() =>
                            updateActiveOrderflowOverlay({ minUsdThreshold: opt.value })
                          }
                          className={`tv-option-card h-9 px-3 text-[12.5px] font-medium tabular-nums inline-flex items-center justify-center ${
                            selected ? 'is-selected' : ''
                          }`}
                        >
                          {opt.label}
                        </button>
                      );
                    })}
                  </div>
                </SettingRow>
              </div>

              <div
                className="border-t"
                style={{ borderColor: 'var(--tv-glass-border)' }}
              />

              {/* Group 3: Opacity & Intensity Cutoff */}
              <div className="flex flex-col gap-3.5">
                <SectionTitle title={t(locale, 'orderflow.sectionIntensity')} />

                <SettingRow label={t(locale, 'orderflow.opacity')}>
                  <input
                    type="range"
                    min={0.1}
                    max={0.95}
                    step={0.05}
                    value={overlay.heatmapOpacity}
                    onChange={(e) =>
                      updateActiveOrderflowOverlay({
                        heatmapOpacity: Number(e.target.value),
                      })
                    }
                    className="flex-1 accent-[#2962FF] cursor-pointer"
                  />
                  <span className="w-11 text-right text-[13px] tabular-nums shrink-0">
                    {Math.round(overlay.heatmapOpacity * 100)}%
                  </span>
                </SettingRow>

                <SettingRow
                  label={`${t(locale, 'orderflow.intensity')} · ${t(locale, 'orderflow.intensityMin')}`}
                >
                  <input
                    type="range"
                    min={0}
                    max={85}
                    step={5}
                    value={overlay.heatmapIntensityMinPct ?? 0}
                    onChange={(e) => {
                      const nextMin = Number(e.target.value);
                      const currMax = overlay.heatmapIntensityMaxPct ?? 100;
                      updateActiveOrderflowOverlay({
                        heatmapIntensityMinPct: nextMin,
                        heatmapIntensityMaxPct: Math.max(
                          currMax,
                          Math.min(100, nextMin + 15),
                        ),
                      });
                    }}
                    className="flex-1 accent-[#2962FF] cursor-pointer"
                  />
                  <span className="w-11 text-right text-[13px] tabular-nums shrink-0">
                    {Math.round(overlay.heatmapIntensityMinPct ?? 0)}%
                  </span>
                </SettingRow>

                <SettingRow
                  label={`${t(locale, 'orderflow.intensity')} · ${t(locale, 'orderflow.intensityMax')}`}
                >
                  <input
                    type="range"
                    min={15}
                    max={100}
                    step={5}
                    value={overlay.heatmapIntensityMaxPct ?? 100}
                    onChange={(e) => {
                      const nextMax = Number(e.target.value);
                      const currMin = overlay.heatmapIntensityMinPct ?? 0;
                      updateActiveOrderflowOverlay({
                        heatmapIntensityMaxPct: nextMax,
                        heatmapIntensityMinPct: Math.min(
                          currMin,
                          Math.max(0, nextMax - 15),
                        ),
                      });
                    }}
                    className="flex-1 accent-[#2962FF] cursor-pointer"
                  />
                  <span className="w-11 text-right text-[13px] tabular-nums shrink-0">
                    {Math.round(overlay.heatmapIntensityMaxPct ?? 100)}%
                  </span>
                </SettingRow>
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <div
          className="px-6 py-3.5 flex items-center justify-between gap-3 shrink-0"
          style={{ borderTop: '1px solid var(--tv-glass-border)' }}
        >
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => updateActiveOrderflowOverlay({ ...DEFAULT_ORDERFLOW_OVERLAY })}
              className="tv-btn px-3 text-[13px]"
              style={{
                color: 'var(--tv-text-sec)',
                border: '1px solid var(--tv-glass-border)',
              }}
            >
              {t(locale, 'common.reset')}
            </button>
            <button
              type="button"
              onClick={() => {
                setOpen(false);
                openSettingsAtTab('orderflow');
              }}
              className="tv-btn px-3 text-[13px]"
              style={{
                color: 'var(--tv-text)',
                border: '1px solid var(--tv-glass-border)',
              }}
            >
              <IconServer size={14} />
              <span>{t(locale, 'orderflow.configureServer')}</span>
            </button>
          </div>
          <button
            type="button"
            onClick={() => setOpen(false)}
            className="tv-btn px-5 text-[13px] font-semibold"
            style={{
              backgroundColor: 'var(--tv-text)',
              color: 'var(--tv-bg)',
            }}
          >
            {t(locale, 'common.confirm')}
          </button>
        </div>
      </div>
    </div>
  );
}
