import { getDisplayTicker } from '@tradiya/shared';
import { formatCompactUsd } from '@tradiya/chart-engine';
import { formatIntervalLabel, t } from '../i18n/translations';
import { useWorkspaceStore } from '../stores/workspaceStore';
import { IconDataWindow } from './Icons';
import {
  CoinAvatar,
  formatCompactVolume,
  formatSignedPriceChange,
  formatSymbolPrice,
} from './SymbolDetailsCard';

function formatBarTime(epochSec: number | null, timezoneOffsetHours: number): string {
  if (epochSec === null || !Number.isFinite(epochSec)) return '—';
  const d = new Date(epochSec * 1000 + timezoneOffsetHours * 3600 * 1000);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())} ${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}`;
}

function formatIndicatorValue(val: number | null): string {
  if (val === null || !Number.isFinite(val)) return '—';
  const abs = Math.abs(val);
  if (abs >= 1_000_000) return formatCompactVolume(val);
  if (abs >= 100) {
    return val.toLocaleString('en-US', {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    });
  }
  if (abs >= 1) return val.toFixed(2);
  return val.toFixed(4);
}

export function DataWindowPanel() {
  const activeCrosshairData = useWorkspaceStore((s) => s.activeCrosshairData);
  const locale = useWorkspaceStore((s) => s.appearance.locale);
  const timezoneOffsetHours = useWorkspaceStore((s) => s.appearance.timezoneOffsetHours ?? 8);

  if (!activeCrosshairData || !activeCrosshairData.bar) {
    return (
      <div className="flex-1 flex flex-col items-center justify-center p-5 text-center gap-3 select-none">
        <div
          className="w-11 h-11 rounded-full flex items-center justify-center"
          style={{
            backgroundColor: 'var(--tv-hover)',
            color: 'var(--tv-text-sec)',
          }}
        >
          <IconDataWindow size={22} />
        </div>
        <div className="text-[13px]" style={{ color: 'var(--tv-text-sec)' }}>
          {t(locale, 'dw.empty')}
        </div>
      </div>
    );
  }

  const { symbol, interval, time, bar, indicatorValues, orderflowHover } =
    activeCrosshairData;
  const hasOrderflowHover =
    !!orderflowHover &&
    [
      orderflowHover.bidUsd,
      orderflowHover.askUsd,
      orderflowHover.longLiqUsd,
      orderflowHover.shortLiqUsd,
    ].some((v) => typeof v === 'number' && Number.isFinite(v));
  const diff = bar.close - bar.open;
  const diffPct = bar.open !== 0 ? (diff / bar.open) * 100 : 0;
  const isUp = diff >= 0;
  const barColor = isUp ? 'var(--tv-up)' : 'var(--tv-down)';

  const ohlcvRows: Array<{
    label: string;
    value: string;
    color?: string;
  }> = [
    {
      label: t(locale, 'dw.time'),
      value: formatBarTime(time ?? bar.time, timezoneOffsetHours),
    },
    {
      label: t(locale, 'dw.open'),
      value: formatSymbolPrice(bar.open),
      color: barColor,
    },
    {
      label: t(locale, 'dw.high'),
      value: formatSymbolPrice(bar.high),
      color: barColor,
    },
    {
      label: t(locale, 'dw.low'),
      value: formatSymbolPrice(bar.low),
      color: barColor,
    },
    {
      label: t(locale, 'dw.close'),
      value: formatSymbolPrice(bar.close),
      color: barColor,
    },
    {
      label: t(locale, 'dw.change'),
      value: `${formatSignedPriceChange(diff)} (${isUp ? '+' : ''}${diffPct.toFixed(2)}%)`,
      color: barColor,
    },
    {
      label: t(locale, 'dw.volume'),
      value: formatCompactVolume(bar.volume),
    },
  ];

  return (
    <div className="flex-1 flex flex-col min-h-0 overflow-y-auto select-none">
      {/* Symbol + Interval Banner */}
      <div
        key={`${symbol}-${interval}`}
        className="tv-animate-symbol px-3.5 py-3 flex items-center justify-between gap-2 shrink-0"
        style={{ borderBottom: '1px solid var(--tv-border)' }}
      >
        <div className="flex items-center gap-2.5 min-w-0">
          <CoinAvatar symbol={symbol} size={24} />
          <span className="font-bold text-[15px] truncate">{getDisplayTicker(symbol)}</span>
        </div>
        <span
          className="px-2 py-0.5 rounded text-[12px] font-medium shrink-0"
          style={{
            backgroundColor: 'var(--tv-hover)',
            color: 'var(--tv-text-sec)',
          }}
        >
          {formatIntervalLabel(interval, locale)}
        </span>
      </div>

      {/* OHLCV Rows */}
      <div className="px-3.5 py-1.5 flex flex-col">
        {ohlcvRows.map((row) => (
          <div
            key={row.label}
            className="h-9 flex items-center justify-between gap-2 text-[13px]"
            style={{ borderBottom: '1px solid var(--tv-border)' }}
          >
            <span style={{ color: 'var(--tv-text-sec)' }}>{row.label}</span>
            <span
              className="text-[13.5px] font-semibold tabular-nums text-right"
              style={{ color: row.color ?? 'var(--tv-text)' }}
            >
              {row.value}
            </span>
          </div>
        ))}
      </div>

      {/* Active Indicators Section */}
      {indicatorValues.length > 0 && (
        <div className="px-3.5 py-3 flex flex-col gap-2.5">
          <div
            className="text-[12px] font-semibold uppercase tracking-wider"
            style={{ color: 'var(--tv-text-sec)' }}
          >
            {t(locale, 'dw.indicators')}
          </div>

          <div className="flex flex-col gap-2.5">
            {indicatorValues.map((ind) => (
              <div
                key={ind.id}
                className="rounded p-3 flex flex-col gap-1.5"
                style={{
                  backgroundColor: 'var(--tv-bg)',
                  border: '1px solid var(--tv-border)',
                }}
              >
                <div
                  className="text-[12px] font-semibold truncate"
                  style={{ color: 'var(--tv-text-sec)' }}
                >
                  {ind.name}
                </div>
                {ind.values.map((plot, idx) => (
                  <div
                    key={`${ind.id}-${plot.title}-${idx}`}
                    className="flex items-center justify-between gap-2 text-[13px]"
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <span
                        className="w-2.5 h-2.5 rounded-full shrink-0"
                        style={{ backgroundColor: plot.color }}
                      />
                      <span className="truncate" style={{ color: 'var(--tv-text)' }}>
                        {plot.title}
                      </span>
                    </div>
                    <span
                      className="font-semibold tabular-nums shrink-0"
                      style={{ color: plot.color }}
                    >
                      {formatIndicatorValue(plot.value)}
                    </span>
                  </div>
                ))}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Orderflow / Liquidation Hover Section */}
      {hasOrderflowHover && orderflowHover && (
        <div className="px-3.5 py-3 flex flex-col gap-2.5">
          <div
            className="text-[12px] font-semibold uppercase tracking-wider"
            style={{ color: 'var(--tv-text-sec)' }}
          >
            {t(locale, 'dw.orderflowSection')}
          </div>

          <div
            className="rounded p-3 flex flex-col gap-1.5"
            style={{
              backgroundColor: 'var(--tv-bg)',
              border: '1px solid var(--tv-border)',
            }}
          >
            {[
              {
                label: t(locale, 'orderflow.bidDepth'),
                value: orderflowHover.bidUsd,
                color: 'var(--tv-up)',
              },
              {
                label: t(locale, 'orderflow.askDepth'),
                value: orderflowHover.askUsd,
                color: 'var(--tv-down)',
              },
              {
                label: t(locale, 'orderflow.longLiq'),
                value: orderflowHover.longLiqUsd,
                color: 'var(--tv-down)',
              },
              {
                label: t(locale, 'orderflow.shortLiq'),
                value: orderflowHover.shortLiqUsd,
                color: 'var(--tv-up)',
              },
            ].map((item) => (
              <div
                key={item.label}
                className="flex items-center justify-between gap-2 text-[13px]"
              >
                <span style={{ color: 'var(--tv-text-sec)' }}>{item.label}</span>
                <span
                  className="font-semibold tabular-nums shrink-0"
                  style={{ color: item.color }}
                >
                  {typeof item.value === 'number' && Number.isFinite(item.value)
                    ? formatCompactUsd(item.value)
                    : '—'}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
