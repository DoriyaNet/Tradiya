import type { Locale, Ticker24h } from '@tradiya/shared';
import { t } from '../i18n/translations';
import {
  CoinIcon,
  extractBaseAsset,
  extractQuoteAsset,
  getCoinColor,
} from './CoinIcon';

export { extractBaseAsset, extractQuoteAsset, getCoinColor };

export function formatSymbolPrice(price: number | undefined | null): string {
  if (price === undefined || price === null || !Number.isFinite(price)) {
    return '—';
  }
  if (price >= 1000) {
    return price.toLocaleString('en-US', {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    });
  }
  if (price >= 100) {
    return price.toFixed(2);
  }
  if (price >= 1) {
    return price.toFixed(4);
  }
  if (price >= 0.01) {
    return price.toFixed(5);
  }
  if (price === 0) {
    return '0.000000';
  }
  if (price > 0 && price < 1e-8) {
    return price.toPrecision(4);
  }
  const fixed8 = price.toFixed(8);
  const trimmed = fixed8.replace(/0+$/, '').replace(/\.$/, '');
  const decPart = trimmed.split('.')[1] ?? '';
  if (decPart.length < 6) {
    return price.toFixed(6);
  }
  return trimmed;
}

export function formatSignedPriceChange(change: number | undefined | null): string {
  if (change === undefined || change === null || !Number.isFinite(change)) {
    return '—';
  }
  const abs = Math.abs(change);
  const sign = change >= 0 ? '+' : '-';
  if (abs >= 1000) {
    return `${sign}${abs.toLocaleString('en-US', {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    })}`;
  }
  if (abs >= 10) {
    return `${sign}${abs.toFixed(2)}`;
  }
  if (abs >= 1) {
    return `${sign}${abs.toFixed(3)}`;
  }
  if (abs >= 0.01 || abs === 0) {
    return `${sign}${abs.toFixed(4)}`;
  }
  if (abs < 1e-8) {
    return `${sign}${abs.toPrecision(4)}`;
  }
  return `${sign}${abs.toFixed(8).replace(/0+$/, '').replace(/\.$/, '')}`;
}

export function formatCompactVolume(vol: number | undefined | null): string {
  if (vol === undefined || vol === null || !Number.isFinite(vol)) {
    return '—';
  }
  const abs = Math.abs(vol);
  if (abs >= 1_000_000_000) return `${(vol / 1_000_000_000).toFixed(2)}B`;
  if (abs >= 1_000_000) return `${(vol / 1_000_000).toFixed(2)}M`;
  if (abs >= 1_000) return `${(vol / 1_000).toFixed(2)}K`;
  return vol.toFixed(2);
}

export function CoinAvatar({
  symbol,
  size = 20,
}: {
  symbol: string;
  size?: number;
}) {
  return <CoinIcon symbol={symbol} size={size} />;
}

interface RangeBarProps {
  label: string;
  low: number;
  high: number;
  current: number;
  rightBadge?: string;
  accentColor: string;
}

function RangeBar({
  label,
  low,
  high,
  current,
  rightBadge,
  accentColor,
}: RangeBarProps) {
  const span = high - low;
  const ratio =
    span > 0 && Number.isFinite(current)
      ? Math.max(0, Math.min(1, (current - low) / span))
      : 0.5;
  const pct = ratio * 100;

  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex items-center justify-between text-[12px]">
        <span style={{ color: 'var(--tv-text-sec)' }}>{label}</span>
        {rightBadge && (
          <span className="tabular-nums font-semibold" style={{ color: 'var(--tv-text)' }}>
            {rightBadge}
          </span>
        )}
      </div>
      <div className="relative h-3 flex items-center">
        <div
          className="w-full h-1.5 rounded-full overflow-hidden"
          style={{ backgroundColor: 'var(--tv-border)' }}
        >
          <div
            className="h-full rounded-full"
            style={{
              width: `${pct}%`,
              background: `linear-gradient(90deg, rgba(242,54,69,0.55) 0%, ${accentColor} 100%)`,
            }}
          />
        </div>
        <span
          className="absolute w-3 h-3 rounded-full -translate-x-1/2"
          style={{
            left: `${pct}%`,
            backgroundColor: accentColor,
            border: '2px solid var(--tv-surface)',
            boxShadow: '0 0 0 1px var(--tv-border)',
          }}
        />
      </div>
      <div
        className="flex items-center justify-between text-[12px] tabular-nums"
        style={{ color: 'var(--tv-text-sec)' }}
      >
        <span>{formatSymbolPrice(low)}</span>
        <span>{formatSymbolPrice(high)}</span>
      </div>
    </div>
  );
}

export interface SymbolDetailsCardProps {
  symbol: string;
  ticker?: Ticker24h;
  lastPrice?: number;
  locale: Locale;
  onQuickTrade?: (side: 'buy' | 'sell', price: number) => void;
}

export function SymbolDetailsCard({
  symbol,
  ticker,
  lastPrice,
  locale,
  onQuickTrade,
}: SymbolDetailsCardProps) {
  const livePrice = ticker?.lastPrice ?? lastPrice;
  const hasPrice = livePrice !== undefined && Number.isFinite(livePrice) && livePrice > 0;
  const priceChange = ticker?.priceChange ?? 0;
  const priceChangePct = ticker?.priceChangePercent ?? 0;
  const isUp = priceChangePct >= 0;
  const changeColor = isUp ? 'var(--tv-up)' : 'var(--tv-down)';
  const quoteAsset = extractQuoteAsset(symbol);

  const bidPrice = hasPrice ? livePrice * (1 - 0.0002) : 0;
  const askPrice = hasPrice ? livePrice * (1 + 0.0002) : 0;

  const low24h = ticker?.low24h ?? (hasPrice ? livePrice * 0.985 : 0);
  const high24h = ticker?.high24h ?? (hasPrice ? livePrice * 1.015 : 0);
  const rangeSpanPct =
    low24h > 0 && high24h >= low24h
      ? (((high24h - low24h) / low24h) * 100).toFixed(2)
      : '0.00';
  const positionPct =
    high24h > low24h && hasPrice
      ? (Math.max(0, Math.min(1, (livePrice - low24h) / (high24h - low24h))) * 100).toFixed(0)
      : '50';

  return (
    <div
      key={symbol}
      className="tv-animate-symbol h-full overflow-y-auto px-4 py-3.5 flex flex-col justify-between gap-3 select-none"
      style={{ backgroundColor: 'var(--tv-surface)' }}
    >
      {/* Top Symbol Identity Header */}
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2.5 min-w-0">
          <CoinAvatar symbol={symbol} size={38} />
          <div className="min-w-0">
            <div className="flex items-center gap-1.5">
              <span className="font-bold text-[17px] tracking-tight truncate">
                {symbol}
              </span>
            </div>
            <div className="text-[12px] truncate" style={{ color: 'var(--tv-text-sec)' }}>
              {t(locale, 'details.spotCrypto')}
            </div>
          </div>
        </div>

        <div
          className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[12px] font-medium shrink-0"
          style={{
            backgroundColor: 'rgba(8, 153, 129, 0.14)',
            color: 'var(--tv-up)',
          }}
        >
          <span
            className="w-2 h-2 rounded-full"
            style={{ backgroundColor: 'var(--tv-up)' }}
          />
          <span>{t(locale, 'details.realtime')}</span>
        </div>
      </div>

      {/* Live Price Block */}
      <div className="flex flex-col gap-1">
        <div className="flex items-baseline gap-2">
          <span className="text-[28px] leading-none font-bold tabular-nums tracking-tight">
            {formatSymbolPrice(livePrice)}
          </span>
          <span
            className="text-[13px] font-semibold uppercase"
            style={{ color: 'var(--tv-text-sec)' }}
          >
            {quoteAsset}
          </span>
        </div>
        <div
          className="flex items-center gap-2 text-[14px] font-semibold tabular-nums"
          style={{ color: ticker ? changeColor : 'var(--tv-text-sec)' }}
        >
          <span>{ticker ? formatSignedPriceChange(priceChange) : '—'}</span>
          <span>
            {ticker
              ? `(${isUp ? '+' : ''}${priceChangePct.toFixed(2)}%)`
              : ''}
          </span>
        </div>
      </div>

      {/* Quick Bid/Ask Trade Pill Pair */}
      <div className="grid grid-cols-2 gap-2">
        <button
          type="button"
          disabled={!hasPrice}
          onClick={() => hasPrice && onQuickTrade?.('sell', bidPrice)}
          className="flex flex-col items-start px-3 py-2.5 rounded-lg border cursor-pointer transition-colors disabled:opacity-45 disabled:cursor-default text-left"
          style={{
            backgroundColor: 'rgba(242, 54, 69, 0.10)',
            borderColor: 'rgba(242, 54, 69, 0.34)',
            color: 'var(--tv-down)',
          }}
          title={`${t(locale, 'details.sellOne')} 0.1 ${symbol}`}
        >
          <div className="w-full flex items-center justify-between text-[12px] opacity-85">
            <span>{t(locale, 'details.sellOne')}</span>
            <span className="tabular-nums">-0.02%</span>
          </div>
          <span className="text-[15px] font-bold tabular-nums mt-1">
            {hasPrice ? formatSymbolPrice(bidPrice) : '—'}
          </span>
        </button>

        <button
          type="button"
          disabled={!hasPrice}
          onClick={() => hasPrice && onQuickTrade?.('buy', askPrice)}
          className="flex flex-col items-end px-3 py-2.5 rounded-lg border cursor-pointer transition-colors disabled:opacity-45 disabled:cursor-default text-right"
          style={{
            backgroundColor: 'rgba(8, 153, 129, 0.12)',
            borderColor: 'rgba(8, 153, 129, 0.36)',
            color: 'var(--tv-up)',
          }}
          title={`${t(locale, 'details.buyOne')} 0.1 ${symbol}`}
        >
          <div className="w-full flex items-center justify-between text-[12px] opacity-85">
            <span className="tabular-nums">+0.02%</span>
            <span>{t(locale, 'details.buyOne')}</span>
          </div>
          <span className="text-[15px] font-bold tabular-nums mt-1">
            {hasPrice ? formatSymbolPrice(askPrice) : '—'}
          </span>
        </button>
      </div>

      {/* 24h Volume + Range Bars */}
      <div
        className="pt-2.5 flex flex-col gap-2.5"
        style={{ borderTop: '1px solid var(--tv-border)' }}
      >
        <div className="flex items-center justify-between text-[13px]">
          <span style={{ color: 'var(--tv-text-sec)' }}>
            {t(locale, 'details.vol24h')}
          </span>
          <span className="font-semibold tabular-nums">
            {ticker ? `${formatCompactVolume(ticker.volume24h)} ${extractBaseAsset(symbol)}` : '—'}
          </span>
        </div>

        <RangeBar
          label={t(locale, 'details.dayRange')}
          low={low24h}
          high={high24h}
          current={livePrice ?? 0}
          rightBadge={hasPrice ? `${rangeSpanPct}%` : undefined}
          accentColor={isUp ? 'var(--tv-up)' : 'var(--tv-down)'}
        />

        <RangeBar
          label={t(locale, 'details.sessionRange')}
          low={low24h}
          high={high24h}
          current={livePrice ?? 0}
          rightBadge={hasPrice ? `${positionPct}%` : undefined}
          accentColor="var(--tv-accent)"
        />
      </div>
    </div>
  );
}
