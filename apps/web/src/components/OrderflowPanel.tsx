import { useMemo, useState } from 'react';
import { formatCompactUsd } from '@tradiya/chart-engine';
import {
  DEFAULT_ORDERFLOW_OVERLAY,
  type OrderflowMarketType,
} from '@tradiya/shared';
import { t } from '../i18n/translations';
import { useWorkspaceStore } from '../stores/workspaceStore';
import { IconOrderflow, IconServer } from './Icons';
import { CoinAvatar, formatSymbolPrice } from './SymbolDetailsCard';

function formatEventTime(epochSec: number, timezoneOffsetHours: number): string {
  if (!Number.isFinite(epochSec)) return '--:--:--';
  const d = new Date(epochSec * 1000 + timezoneOffsetHours * 3600 * 1000);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}:${pad(d.getUTCSeconds())}`;
}

function formatPersistence(sec: number): string {
  if (!Number.isFinite(sec) || sec <= 0) return '0s';
  if (sec < 60) return `${Math.round(sec)}s`;
  const mins = Math.floor(sec / 60);
  if (mins < 60) return `${mins}m`;
  const hrs = Math.floor(mins / 60);
  const remMins = mins % 60;
  return remMins > 0 ? `${hrs}h ${remMins}m` : `${hrs}h`;
}

function getMarketTypeKey(marketType: OrderflowMarketType): string {
  switch (marketType) {
    case 'spot':
      return 'orderflow.marketSpot';
    case 'all':
      return 'orderflow.marketAll';
    case 'perp':
    default:
      return 'orderflow.marketPerp';
  }
}

export function OrderflowPanel() {
  const activeChartId = useWorkspaceStore((s) => s.activeChartId);
  const charts = useWorkspaceStore((s) => s.charts);
  const locale = useWorkspaceStore((s) => s.appearance.locale);
  const timezoneOffsetHours = useWorkspaceStore(
    (s) => s.appearance.timezoneOffsetHours ?? 8,
  );
  const orderflowConnection = useWorkspaceStore((s) => s.orderflowConnection);
  const activeOrderbookDepth = useWorkspaceStore((s) => s.activeOrderbookDepth);
  const activeLiquidationEvents = useWorkspaceStore(
    (s) => s.activeLiquidationEvents,
  );
  const orderflowStatus = useWorkspaceStore((s) => s.orderflowStatus);
  const orderflowError = useWorkspaceStore((s) => s.orderflowError);
  const openSettingsAtTab = useWorkspaceStore((s) => s.openSettingsAtTab);
  const addHorizontalLineAtPrice = useWorkspaceStore(
    (s) => s.addHorizontalLineAtPrice,
  );
  const watchlist = useWorkspaceStore((s) => s.watchlist);
  const tickers = useWorkspaceStore((s) => s.tickers);
  const lastPrices = useWorkspaceStore((s) => s.lastPrices);
  const setActiveSymbol = useWorkspaceStore((s) => s.setActiveSymbol);

  const [miniTab, setMiniTab] = useState<'radar' | 'symbols'>('radar');

  const activeChart = charts.find((c) => c.id === activeChartId) ?? charts[0];
  const overlay = activeChart?.orderflowOverlay ?? DEFAULT_ORDERFLOW_OVERLAY;

  const sortedExchanges = useMemo(
    () =>
      [
        ...(Array.isArray(activeOrderbookDepth?.byExchange)
          ? activeOrderbookDepth.byExchange
          : []),
      ].sort((a, b) => b.sharePct - a.sharePct),
    [activeOrderbookDepth?.byExchange],
  );

  const sortedWalls = useMemo(
    () =>
      [
        ...(Array.isArray(activeOrderbookDepth?.walls)
          ? activeOrderbookDepth.walls
          : []),
      ]
        .filter((w) => w.usd >= overlay.minUsdThreshold)
        .sort((a, b) => b.usd - a.usd),
    [activeOrderbookDepth?.walls, overlay.minUsdThreshold],
  );

  const safeBands = Array.isArray(activeOrderbookDepth?.bands)
    ? activeOrderbookDepth.bands
    : [];
  const safeLiqEvents = Array.isArray(activeLiquidationEvents)
    ? activeLiquidationEvents
    : [];

  if (orderflowConnection.mode === 'off') {
    return (
      <div className="flex-1 flex flex-col items-center justify-center p-5 text-center gap-4 select-none">
        <div
          className="w-12 h-12 rounded-full flex items-center justify-center"
          style={{
            backgroundColor: 'var(--tv-hover)',
            color: 'var(--tv-accent)',
          }}
        >
          <IconOrderflow size={22} />
        </div>
        <div
          className="text-[13px] leading-relaxed max-w-[240px]"
          style={{ color: 'var(--tv-text-sec)' }}
        >
          {t(locale, 'orderflow.modeOffBanner')}
        </div>
        <div className="flex flex-col w-full max-w-[220px] gap-2">
          <button
            type="button"
            onClick={() => openSettingsAtTab('orderflow')}
            className="h-9 px-3 rounded font-medium text-[13px] flex items-center justify-center gap-1.5 cursor-pointer transition-opacity hover:opacity-90"
            style={{
              backgroundColor: 'var(--tv-accent)',
              color: '#ffffff',
            }}
          >
            <IconServer size={14} />
            <span>{t(locale, 'orderflow.configureServer')}</span>
          </button>
        </div>
      </div>
    );
  }

  const marketType = activeOrderbookDepth?.marketType ?? overlay.marketType;
  const isMock = orderflowConnection.mode === 'mock';

  return (
    <div className="flex-1 flex flex-col min-h-0 overflow-y-auto select-none">
      {/* Header Summary */}
      <div
        className="px-3.5 py-2.5 flex items-center justify-between gap-2 shrink-0"
        style={{ borderBottom: '1px solid var(--tv-border)' }}
      >
        <div className="flex items-center gap-2 min-w-0">
          <CoinAvatar symbol={activeChart.symbol} size={20} />
          <span className="font-bold text-[14px] truncate">
            {activeChart.symbol}
          </span>
          <span
            className="px-1.5 py-0.5 rounded text-[11px] font-medium shrink-0"
            style={{
              backgroundColor: 'var(--tv-hover)',
              color: 'var(--tv-text-sec)',
            }}
          >
            {t(locale, getMarketTypeKey(marketType))}
          </span>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {orderflowStatus === 'loading' && (
            <span
              className="w-2 h-2 rounded-full animate-pulse"
              style={{ backgroundColor: 'var(--tv-accent)' }}
              title="Loading"
            />
          )}
          {orderflowStatus === 'connected' && (
            <span
              className="w-2 h-2 rounded-full"
              style={{ backgroundColor: 'var(--tv-up)' }}
              title={t(locale, 'orderflow.connOk')}
            />
          )}
          {orderflowStatus === 'error' && (
            <span
              className="w-2 h-2 rounded-full"
              style={{ backgroundColor: 'var(--tv-down)' }}
              title={orderflowError ?? t(locale, 'orderflow.connFailed')}
            />
          )}
          <button
            type="button"
            onClick={() => openSettingsAtTab('orderflow')}
            className="px-2 py-0.5 rounded text-[11px] font-semibold cursor-pointer transition-colors hover:opacity-85"
            style={{
              backgroundColor: isMock
                ? 'var(--tv-accent-soft)'
                : 'rgba(8, 153, 129, 0.16)',
              color: isMock ? 'var(--tv-accent)' : 'var(--tv-up)',
            }}
          >
            {isMock ? 'Mock' : 'Server'}
          </button>
        </div>
      </div>

      {/* Top Mini-Tabs: Radar | Symbols */}
      <div
        className="px-3.5 py-1.5 flex items-center gap-1 shrink-0"
        style={{ borderBottom: '1px solid var(--tv-border)' }}
      >
        <button
          type="button"
          onClick={() => setMiniTab('radar')}
          className={`tv-btn h-7 flex-1 justify-center text-[12px] font-medium ${
            miniTab === 'radar' ? 'is-active font-semibold' : ''
          }`}
        >
          {t(locale, 'orderflow.tabRadar')}
        </button>
        <button
          type="button"
          onClick={() => setMiniTab('symbols')}
          className={`tv-btn h-7 flex-1 justify-center text-[12px] font-medium ${
            miniTab === 'symbols' ? 'is-active font-semibold' : ''
          }`}
        >
          {t(locale, 'orderflow.tabSymbols')}
        </button>
      </div>

      {/* Error Banner */}
      {orderflowStatus === 'error' && orderflowError && (
        <div
          className="mx-3.5 mt-2.5 px-2.5 py-2 rounded text-[12px]"
          style={{
            backgroundColor: 'rgba(242, 54, 69, 0.12)',
            border: '1px solid rgba(242, 54, 69, 0.35)',
            color: 'var(--tv-down)',
          }}
        >
          {orderflowError}
        </div>
      )}

      {miniTab === 'symbols' ? (
        <div className="p-2 flex flex-col gap-1">
          {watchlist.map((sym) => {
            const ticker = tickers[sym];
            const livePx = ticker?.lastPrice ?? lastPrices[sym];
            const pct = ticker?.priceChangePercent ?? 0;
            const isUp = pct >= 0;
            const isSelected = activeChart.symbol === sym;
            return (
              <button
                key={sym}
                type="button"
                onClick={() => setActiveSymbol(sym)}
                className="w-full px-2.5 py-2 rounded flex items-center justify-between gap-2 text-[12.5px] tabular-nums cursor-pointer hover:bg-[var(--tv-hover)] transition-colors"
                style={{
                  backgroundColor: isSelected ? 'var(--tv-accent-soft)' : 'var(--tv-bg)',
                  border: isSelected
                    ? '1px solid var(--tv-accent)'
                    : '1px solid var(--tv-border)',
                  color: 'var(--tv-text)',
                }}
              >
                <div className="flex items-center gap-2 min-w-0">
                  <CoinAvatar symbol={sym} size={20} />
                  <span className="font-semibold truncate">{sym}</span>
                </div>
                <div className="flex items-center gap-2.5 shrink-0">
                  <span className="font-medium">{formatSymbolPrice(livePx)}</span>
                  <span
                    className="font-semibold w-[52px] text-right"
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
              </button>
            );
          })}
        </div>
      ) : (
      <div className="p-3.5 flex flex-col gap-4">
        {/* Aggregated Depth Bands */}
        <section className="flex flex-col gap-2">
          <div
            className="text-[11.5px] font-semibold uppercase tracking-wider"
            style={{ color: 'var(--tv-text-sec)' }}
          >
            {t(locale, 'orderflow.depthBands')}
          </div>
          {safeBands.length === 0 ? (
            <div className="text-[12px]" style={{ color: 'var(--tv-text-sec)' }}>
              —
            </div>
          ) : (
            <div className="tv-animate-symbol flex flex-col gap-2">
              {safeBands.map((band) => {
                const total = band.bidUsd + band.askUsd;
                const bidPct = total > 0 ? (band.bidUsd / total) * 100 : 50;
                const askPct = Math.max(0, 100 - bidPct);
                const imbPct = band.imbalance * 100;
                const imbPositive = imbPct >= 0;
                return (
                  <div
                    key={band.pct}
                    className="rounded p-2 flex flex-col gap-1.5"
                    style={{
                      backgroundColor: 'var(--tv-bg)',
                      border: '1px solid var(--tv-border)',
                    }}
                  >
                    <div className="flex items-center justify-between text-[12px] tabular-nums">
                      <span
                        className="font-semibold"
                        style={{ color: 'var(--tv-text)' }}
                      >
                        ±{band.pct}%
                      </span>
                      <div className="flex items-center gap-2">
                        <span style={{ color: 'var(--tv-up)' }}>
                          {formatCompactUsd(band.bidUsd)}
                        </span>
                        <span style={{ color: 'var(--tv-text-sec)' }}>/</span>
                        <span style={{ color: 'var(--tv-down)' }}>
                          {formatCompactUsd(band.askUsd)}
                        </span>
                      </div>
                      <span
                        className="font-semibold min-w-[50px] text-right"
                        style={{
                          color: imbPositive
                            ? 'var(--tv-up)'
                            : 'var(--tv-down)',
                        }}
                      >
                        {imbPositive ? '+' : ''}
                        {imbPct.toFixed(1)}%
                      </span>
                    </div>
                    <div
                      className="h-1.5 w-full rounded-full overflow-hidden flex"
                      style={{ backgroundColor: 'var(--tv-hover)' }}
                    >
                      <div
                        className="h-full transition-all duration-150"
                        style={{
                          width: `${bidPct}%`,
                          backgroundColor: 'var(--tv-up)',
                        }}
                      />
                      <div
                        className="h-full transition-all duration-150"
                        style={{
                          width: `${askPct}%`,
                          backgroundColor: 'var(--tv-down)',
                        }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>

        {/* Exchange Depth Share */}
        <section className="flex flex-col gap-2">
          <div
            className="text-[11.5px] font-semibold uppercase tracking-wider"
            style={{ color: 'var(--tv-text-sec)' }}
          >
            {t(locale, 'orderflow.exchangeShare')}
          </div>
          {sortedExchanges.length === 0 ? (
            <div
              className="rounded p-2.5 text-[11.5px] leading-relaxed"
              style={{
                backgroundColor: 'var(--tv-bg)',
                border: '1px solid var(--tv-border)',
                color: 'var(--tv-text-sec)',
              }}
            >
              {t(locale, 'orderflow.byExchangePublicHint')}
            </div>
          ) : (
            <div
              className="tv-animate-symbol rounded p-2.5 flex flex-col gap-2"
              style={{
                backgroundColor: 'var(--tv-bg)',
                border: '1px solid var(--tv-border)',
              }}
            >
              {sortedExchanges.map((ex) => {
                const widthPct = Math.max(0, Math.min(100, ex.sharePct));
                return (
                  <div key={ex.exchange} className="flex flex-col gap-1">
                    <div className="flex items-center justify-between text-[12px] tabular-nums">
                      <span
                        className="font-medium capitalize"
                        style={{ color: 'var(--tv-text)' }}
                      >
                        {ex.exchange}
                      </span>
                      <div className="flex items-center gap-2">
                        <span style={{ color: 'var(--tv-text-sec)' }}>
                          {formatCompactUsd(ex.totalUsd)}
                        </span>
                        <span className="font-semibold w-[44px] text-right">
                          {ex.sharePct.toFixed(1)}%
                        </span>
                      </div>
                    </div>
                    <div
                      className="h-1.5 w-full rounded-full overflow-hidden"
                      style={{ backgroundColor: 'var(--tv-hover)' }}
                    >
                      <div
                        className="h-full rounded-full transition-all duration-150"
                        style={{
                          width: `${widthPct}%`,
                          backgroundColor: 'var(--tv-accent)',
                        }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>

        {/* Key Orderbook Walls Radar */}
        <section className="flex flex-col gap-2">
          <div
            className="text-[11.5px] font-semibold uppercase tracking-wider"
            style={{ color: 'var(--tv-text-sec)' }}
          >
            {t(locale, 'orderflow.wallsRadar')}
          </div>
          {sortedWalls.length === 0 ? (
            <div
              className="rounded p-3 text-[12px] text-center"
              style={{
                backgroundColor: 'var(--tv-bg)',
                border: '1px solid var(--tv-border)',
                color: 'var(--tv-text-sec)',
              }}
            >
              {t(locale, 'orderflow.noWalls')}
            </div>
          ) : (
            <div className="tv-animate-symbol flex flex-col gap-1.5">
              {sortedWalls.map((wall) => {
                const isBid = wall.side === 'bid';
                const sideColor = isBid ? 'var(--tv-up)' : 'var(--tv-down)';
                const sideBg = isBid
                  ? 'rgba(8, 153, 129, 0.14)'
                  : 'rgba(242, 54, 69, 0.14)';
                return (
                  <button
                    key={wall.id}
                    type="button"
                    title={t(locale, 'orderflow.addHline')}
                    onClick={() =>
                      addHorizontalLineAtPrice(
                        activeChart.symbol,
                        wall.price,
                        `${isBid ? 'Bid' : 'Ask'} ${formatCompactUsd(wall.usd)} (${wall.exchange})`,
                        isBid ? '#089981' : '#F23645',
                      )
                    }
                    className="w-full text-left px-2.5 py-2 rounded flex flex-col gap-1 cursor-pointer hover:bg-[var(--tv-hover)] transition-colors"
                    style={{
                      backgroundColor: 'var(--tv-bg)',
                      border: '1px solid var(--tv-border)',
                    }}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5 min-w-0">
                        <span
                          className="px-1.5 py-0.5 rounded text-[10px] font-bold uppercase shrink-0"
                          style={{ backgroundColor: sideBg, color: sideColor }}
                        >
                          {isBid ? 'BID' : 'ASK'}
                        </span>
                        <span className="font-semibold text-[12.5px] tabular-nums truncate">
                          {formatSymbolPrice(wall.price)}
                        </span>
                      </div>
                      <span
                        className="font-bold text-[12.5px] tabular-nums shrink-0"
                        style={{ color: sideColor }}
                      >
                        {formatCompactUsd(wall.usd)}
                      </span>
                    </div>
                    <div
                      className="flex items-center justify-between text-[11px] tabular-nums"
                      style={{ color: 'var(--tv-text-sec)' }}
                    >
                      <span className="capitalize">{wall.exchange}</span>
                      <div className="flex items-center gap-2">
                        <span>{wall.distancePct.toFixed(2)}%</span>
                        <span>
                          {t(locale, 'orderflow.persistence')}{' '}
                          {formatPersistence(wall.persistenceSec)}
                        </span>
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </section>

        {/* Live Liquidation Feed */}
        <section className="flex flex-col gap-2">
          <div
            className="text-[11.5px] font-semibold uppercase tracking-wider"
            style={{ color: 'var(--tv-text-sec)' }}
          >
            {t(locale, 'orderflow.liqStream')}
          </div>
          {safeLiqEvents.length === 0 ? (
            <div
              className="rounded p-3 text-[12px] text-center"
              style={{
                backgroundColor: 'var(--tv-bg)',
                border: '1px solid var(--tv-border)',
                color: 'var(--tv-text-sec)',
              }}
            >
              {t(locale, 'orderflow.noLiqEvents')}
            </div>
          ) : (
            <div
              className="tv-animate-symbol rounded max-h-[240px] overflow-y-auto divide-y"
              style={{
                backgroundColor: 'var(--tv-bg)',
                border: '1px solid var(--tv-border)',
                borderColor: 'var(--tv-border)',
              }}
            >
              {safeLiqEvents.map((ev) => {
                const isLong = ev.side === 'long';
                const sideColor = isLong ? 'var(--tv-down)' : 'var(--tv-up)';
                return (
                  <div
                    key={ev.id}
                    className="px-2.5 py-1.5 flex items-center justify-between gap-2 text-[11.5px] tabular-nums"
                    style={{ borderColor: 'var(--tv-border)' }}
                  >
                    <div className="flex flex-col min-w-0">
                      <div className="flex items-center gap-1.5">
                        <span
                          className="font-semibold shrink-0"
                          style={{ color: sideColor }}
                        >
                          {isLong
                            ? t(locale, 'orderflow.longLiq')
                            : t(locale, 'orderflow.shortLiq')}
                        </span>
                        <span
                          className="capitalize truncate"
                          style={{ color: 'var(--tv-text-sec)' }}
                        >
                          {ev.exchange}
                        </span>
                      </div>
                      <span style={{ color: 'var(--tv-text)' }}>
                        @ {formatSymbolPrice(ev.price)}
                      </span>
                    </div>
                    <div className="flex flex-col items-end shrink-0">
                      <span className="font-bold" style={{ color: sideColor }}>
                        {formatCompactUsd(ev.usd)}
                      </span>
                      <span style={{ color: 'var(--tv-text-sec)' }}>
                        {formatEventTime(ev.time, timezoneOffsetHours)}
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      </div>
      )}
    </div>
  );
}
