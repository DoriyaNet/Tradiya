import { useEffect, useMemo, useState } from 'react';
import {
  getDisplayTicker,
  getExchangeDisplayName,
  isPerpSymbol,
  parseQualifiedSymbol,
  type Bar,
  type DataSourceKind,
  type Locale,
  type Ticker24h,
} from '@tradiya/shared';
import { classifySymbolAsset, findBuiltinSymbol } from '@tradiya/datafeed';
import { t } from '../i18n/translations';
import { hybridDatafeed } from '../stores/workspaceStore';
import {
  CoinIcon,
  extractBaseAsset,
  extractQuoteAsset,
  getCoinColor,
} from './CoinIcon';

export { extractBaseAsset, extractQuoteAsset, getCoinColor };

const dailyHistoryCache = new Map<string, Bar[]>();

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

function TvRangeBar({
  label,
  low,
  high,
  current,
  hasPrice,
  markerColor,
}: {
  label: string;
  low: number;
  high: number;
  current: number;
  hasPrice: boolean;
  markerColor: string;
}) {
  const span = high - low;
  const ratio =
    hasPrice && span > 0 && Number.isFinite(current)
      ? Math.max(0, Math.min(1, (current - low) / span))
      : 0.5;
  const pct = ratio * 100;

  return (
    <div className="flex flex-col gap-1">
      <div className="flex items-center justify-between text-[12px] tabular-nums gap-2">
        <span style={{ color: 'var(--tv-text)' }}>
          {hasPrice || span > 0 ? formatSymbolPrice(low) : '—'}
        </span>
        <span className="text-[11.5px]" style={{ color: 'var(--tv-text-sec)' }}>
          {label}
        </span>
        <span style={{ color: 'var(--tv-text)' }}>
          {hasPrice || span > 0 ? formatSymbolPrice(high) : '—'}
        </span>
      </div>
      <div className="relative pt-1 pb-2.5">
        <div
          className="w-full h-[3px] rounded-full"
          style={{ backgroundColor: 'var(--tv-border)' }}
        />
        <span
          className="absolute top-[1px] w-1.5 h-2 rounded-[1px] -translate-x-1/2"
          style={{
            left: `${pct}%`,
            backgroundColor: markerColor,
          }}
        />
        <span
          className="absolute top-[10px] -translate-x-1/2 text-[9px] leading-none"
          style={{
            left: `${pct}%`,
            color: 'var(--tv-text-sec)',
          }}
        >
          ▲
        </span>
      </div>
    </div>
  );
}

interface TechnicalSignalSummary {
  ratingKey:
    | 'details.strongSell'
    | 'details.sell'
    | 'details.neutral'
    | 'details.buy'
    | 'details.strongBuy';
  score: number; // -1..+1
  oscBuy: number;
  oscNeutral: number;
  oscSell: number;
  maBuy: number;
  maNeutral: number;
  maSell: number;
}

function smaAtEnd(vals: number[], period: number): number | null {
  if (vals.length < period) return null;
  let sum = 0;
  for (let i = vals.length - period; i < vals.length; i++) sum += vals[i];
  return sum / period;
}

function emaSeries(vals: number[], period: number): number[] {
  const out: number[] = [];
  if (vals.length === 0) return out;
  const k = 2 / (period + 1);
  let prev = vals[0];
  out.push(prev);
  for (let i = 1; i < vals.length; i++) {
    prev = vals[i] * k + prev * (1 - k);
    out.push(prev);
  }
  return out;
}

function computeTechnicals(bars: Bar[], currentPrice: number): TechnicalSignalSummary {
  const closes = bars.map((b) => b.close);
  if (currentPrice > 0 && closes.length > 0) {
    closes[closes.length - 1] = currentPrice;
  }
  const n = closes.length;
  const last = n > 0 ? closes[n - 1] : 0;

  let oscBuy = 0;
  let oscNeutral = 0;
  let oscSell = 0;

  const voteOsc = (sig: -1 | 0 | 1) => {
    if (sig > 0) oscBuy += 1;
    else if (sig < 0) oscSell += 1;
    else oscNeutral += 1;
  };

  // 1. RSI (14)
  if (n >= 15) {
    let gains = 0;
    let losses = 0;
    for (let i = n - 14; i < n; i++) {
      const diff = closes[i] - closes[i - 1];
      if (diff >= 0) gains += diff;
      else losses -= diff;
    }
    const rs = losses === 0 ? 100 : gains / losses;
    const rsi = 100 - 100 / (1 + rs);
    voteOsc(rsi < 30 ? 1 : rsi > 70 ? -1 : 0);
  } else {
    voteOsc(0);
  }

  // 2. MACD (12, 26, 9)
  if (n >= 35) {
    const ema12 = emaSeries(closes, 12);
    const ema26 = emaSeries(closes, 26);
    const macd = ema12.map((v, i) => v - ema26[i]);
    const sigLine = emaSeries(macd, 9);
    const diff = macd[n - 1] - sigLine[n - 1];
    voteOsc(diff > 0 ? 1 : diff < 0 ? -1 : 0);
  } else {
    voteOsc(0);
  }

  // 3. Momentum (10)
  if (n >= 11) {
    const mom = last - closes[n - 11];
    voteOsc(mom > 0 ? 1 : mom < 0 ? -1 : 0);
  } else {
    voteOsc(0);
  }

  // 4. Stochastic (14)
  if (n >= 14) {
    let lo = Infinity;
    let hi = -Infinity;
    for (let i = bars.length - 14; i < bars.length; i++) {
      if (bars[i].low < lo) lo = bars[i].low;
      if (bars[i].high > hi) hi = bars[i].high;
    }
    const k = hi > lo ? ((last - lo) / (hi - lo)) * 100 : 50;
    voteOsc(k < 20 ? 1 : k > 80 ? -1 : 0);
  } else {
    voteOsc(0);
  }

  // 5. CCI (20)
  if (n >= 20) {
    const tps: number[] = [];
    for (let i = bars.length - 20; i < bars.length; i++) {
      tps.push((bars[i].high + bars[i].low + bars[i].close) / 3);
    }
    const mean = tps.reduce((a, b) => a + b, 0) / 20;
    const meanDev = tps.reduce((a, b) => a + Math.abs(b - mean), 0) / 20;
    const cci = meanDev > 0 ? (tps[tps.length - 1] - mean) / (0.015 * meanDev) : 0;
    voteOsc(cci < -100 ? 1 : cci > 100 ? -1 : 0);
  } else {
    voteOsc(0);
  }

  let maBuy = 0;
  let maNeutral = 0;
  let maSell = 0;
  const voteMa = (maVal: number | null) => {
    if (maVal === null || last <= 0) {
      maNeutral += 1;
      return;
    }
    const tol = last * 0.001;
    if (last > maVal + tol) maBuy += 1;
    else if (last < maVal - tol) maSell += 1;
    else maNeutral += 1;
  };

  for (const period of [10, 20, 50, 100, 200]) {
    voteMa(smaAtEnd(closes, period));
    if (n >= period) {
      const em = emaSeries(closes, period);
      voteMa(em[em.length - 1]);
    } else {
      maNeutral += 1;
    }
  }

  const totalBuy = oscBuy + maBuy;
  const totalSell = oscSell + maSell;
  const totalAll = Math.max(1, totalBuy + totalSell + oscNeutral + maNeutral);
  const score = Math.max(-1, Math.min(1, (totalBuy - totalSell) / totalAll));

  let ratingKey: TechnicalSignalSummary['ratingKey'] = 'details.neutral';
  if (score <= -0.5) ratingKey = 'details.strongSell';
  else if (score <= -0.1) ratingKey = 'details.sell';
  else if (score >= 0.5) ratingKey = 'details.strongBuy';
  else if (score >= 0.1) ratingKey = 'details.buy';

  return {
    ratingKey,
    score,
    oscBuy,
    oscNeutral,
    oscSell,
    maBuy,
    maNeutral,
    maSell,
  };
}

function getDayOfYear(tsSec: number): number {
  const d = new Date(tsSec * 1000);
  const start = Date.UTC(d.getUTCFullYear(), 0, 1);
  const cur = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate());
  return Math.max(1, Math.min(366, Math.floor((cur - start) / 86400_000) + 1));
}

export interface SymbolDetailsCardProps {
  symbol: string;
  dataSource?: DataSourceKind;
  ticker?: Ticker24h;
  lastPrice?: number;
  locale: Locale;
  onQuickTrade?: (side: 'buy' | 'sell', price: number) => void;
}

export function SymbolDetailsCard({
  symbol,
  dataSource = 'mock',
  ticker,
  lastPrice,
  locale,
  onQuickTrade,
}: SymbolDetailsCardProps) {
  const isZh = locale === 'zh-CN';
  const cacheKey = `${dataSource === 'mock' ? 'mock' : 'live'}:${symbol}`;
  const [dailyBars, setDailyBars] = useState<Bar[]>(
    () => dailyHistoryCache.get(cacheKey) ?? [],
  );
  const [showMoreSeasonality, setShowMoreSeasonality] = useState(false);
  const [showMoreTechnicals, setShowMoreTechnicals] = useState(false);

  useEffect(() => {
    const cached = dailyHistoryCache.get(cacheKey);
    if (cached && cached.length > 0) {
      setDailyBars(cached);
    }
    let cancelled = false;
    hybridDatafeed
      .getHistory({ symbol, interval: '1d', limit: 1000 })
      .then((res) => {
        if (!cancelled && res.bars.length > 0) {
          dailyHistoryCache.set(cacheKey, res.bars);
          setDailyBars(res.bars);
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [cacheKey, symbol]);

  const livePrice =
    ticker?.lastPrice ??
    lastPrice ??
    (dailyBars.length > 0 ? dailyBars[dailyBars.length - 1].close : undefined);
  const hasPrice = livePrice !== undefined && Number.isFinite(livePrice) && livePrice > 0;
  const priceChange = ticker?.priceChange ?? 0;
  const priceChangePct = ticker?.priceChangePercent ?? 0;
  const isUp = priceChangePct >= 0;
  const changeColor = isUp ? 'var(--tv-up)' : 'var(--tv-down)';
  const quoteAsset = extractQuoteAsset(symbol);

  const bidPrice = hasPrice ? livePrice * (1 - 0.0001) : 0;
  const askPrice = hasPrice ? livePrice * (1 + 0.0001) : 0;

  const low24h = ticker?.low24h ?? (hasPrice ? livePrice * 0.985 : 0);
  const high24h = ticker?.high24h ?? (hasPrice ? livePrice * 1.015 : 0);

  // Volume & 30-day average volume
  const avgVol30d = useMemo(() => {
    if (dailyBars.length === 0) return ticker?.volume24h ?? 0;
    const slice = dailyBars.slice(-30);
    return slice.reduce((acc, b) => acc + b.volume, 0) / Math.max(1, slice.length);
  }, [dailyBars, ticker?.volume24h]);

  const curVol = ticker?.volume24h ?? (dailyBars.length > 0 ? dailyBars[dailyBars.length - 1].volume : 0);
  const totalVolBar = curVol + avgVol30d;
  const curVolRatio =
    totalVolBar > 0 ? Math.max(0.08, Math.min(0.92, curVol / totalVolBar)) : 0.35;

  // 52-Week High / Low from daily bars
  const range52w = useMemo(() => {
    if (dailyBars.length === 0) {
      return {
        low: hasPrice ? low24h * 0.78 : 0,
        high: hasPrice ? high24h * 1.38 : 0,
      };
    }
    const slice = dailyBars.slice(-365);
    let lo = Infinity;
    let hi = -Infinity;
    for (const b of slice) {
      if (b.low < lo) lo = b.low;
      if (b.high > hi) hi = b.high;
    }
    if (hasPrice) {
      if (livePrice! < lo) lo = livePrice!;
      if (livePrice! > hi) hi = livePrice!;
    }
    return { low: lo, high: hi };
  }, [dailyBars, hasPrice, livePrice, low24h, high24h]);

  // Performance Returns: 1W, 1M, 3M, 6M, YTD, 1Y
  const perfStats = useMemo(() => {
    const calcPct = (daysBack: number): number | null => {
      if (dailyBars.length < 2 || !hasPrice) return null;
      const idx = Math.max(0, dailyBars.length - 1 - daysBack);
      const base = dailyBars[idx]?.close;
      if (!base || base <= 0) return null;
      return ((livePrice! - base) / base) * 100;
    };

    let ytdPct: number | null = null;
    if (dailyBars.length >= 2 && hasPrice) {
      const latestYear = new Date(dailyBars[dailyBars.length - 1].time * 1000).getUTCFullYear();
      const firstOfYear = dailyBars.find(
        (b) => new Date(b.time * 1000).getUTCFullYear() === latestYear,
      );
      if (firstOfYear && firstOfYear.open > 0) {
        ytdPct = ((livePrice! - firstOfYear.open) / firstOfYear.open) * 100;
      }
    }

    return [
      { label: '1W', val: calcPct(7) },
      { label: '1M', val: calcPct(30) },
      { label: '3M', val: calcPct(90) },
      { label: '6M', val: calcPct(180) },
      { label: 'YTD', val: ytdPct },
      { label: '1Y', val: calcPct(364) },
    ];
  }, [dailyBars, hasPrice, livePrice]);

  // Seasonality Curves grouped by Year
  const seasonality = useMemo(() => {
    const byYear = new Map<number, Array<{ doy: number; close: number }>>();
    for (const b of dailyBars) {
      const yr = new Date(b.time * 1000).getUTCFullYear();
      const doy = getDayOfYear(b.time);
      const arr = byYear.get(yr) ?? [];
      arr.push({ doy, close: b.close });
      byYear.set(yr, arr);
    }
    const years = Array.from(byYear.keys())
      .sort((a, b) => b - a)
      .slice(0, 3);
    const palette = ['#2962FF', '#089981', '#FF9800'];

    let minPct = -5;
    let maxPct = 5;
    const series = years.map((yr, idx) => {
      const raw = byYear.get(yr) ?? [];
      const base = raw[0]?.close || 1;
      const pts = raw.map((r) => {
        const pct = ((r.close - base) / base) * 100;
        if (pct < minPct) minPct = pct;
        if (pct > maxPct) maxPct = pct;
        return { doy: r.doy, pct };
      });
      return {
        year: yr,
        color: palette[idx] ?? '#8A93A5',
        lastPct: pts.length > 0 ? pts[pts.length - 1].pct : 0,
        pts,
      };
    });

    const span = Math.max(10, maxPct - minPct);
    const padMin = minPct - span * 0.08;
    const padMax = maxPct + span * 0.08;
    return { series, padMin, padMax };
  }, [dailyBars]);

  // Technicals Summary
  const tech = useMemo(
    () => computeTechnicals(dailyBars, livePrice ?? 0),
    [dailyBars, livePrice],
  );

  const ratingColor =
    tech.score <= -0.1
      ? 'var(--tv-down)'
      : tech.score >= 0.1
        ? 'var(--tv-accent)'
        : 'var(--tv-text-sec)';

  const builtinMeta = findBuiltinSymbol(symbol);
  const assetCls = classifySymbolAsset(builtinMeta?.baseAsset, symbol);
  const parsedSym = parseQualifiedSymbol(symbol);
  const displayTicker = getDisplayTicker(symbol);
  const resolvedExName =
    dataSource === 'mock'
      ? 'Mock'
      : getExchangeDisplayName(parsedSym.exchange ?? dataSource);
  const categorySubtitle = (() => {
    const isPerp = isPerpSymbol(symbol) || builtinMeta?.market === 'perp';
    const marketLabel = isPerp
      ? locale === 'zh-CN'
        ? '永续合约'
        : 'Perpetual'
      : locale === 'zh-CN'
        ? '现货'
        : 'Spot';
    switch (assetCls.category) {
      case 'metal':
        return `${locale === 'zh-CN' ? '贵金属' : 'Metal'} · ${marketLabel} · ${resolvedExName}`;
      case 'commodity':
        return `${locale === 'zh-CN' ? '大宗商品' : 'Commodity'} · ${marketLabel} · ${resolvedExName}`;
      case 'stock':
        return `${locale === 'zh-CN' ? '股票' : 'Stock'} · TradFi · ${resolvedExName}`;
      case 'index':
        return `${locale === 'zh-CN' ? '指数 / ETF' : 'Index / ETF'} · TradFi · ${resolvedExName}`;
      case 'forex':
        return `${locale === 'zh-CN' ? '外汇' : 'Forex'} · ${marketLabel} · ${resolvedExName}`;
      case 'crypto':
      default:
        return `${t(locale, isPerp ? 'details.perpCrypto' : 'details.spotCrypto')} · ${resolvedExName}`;
    }
  })();

  return (
    <div
      key={symbol}
      className="tv-animate-symbol h-full overflow-y-auto px-4 py-3.5 flex flex-col gap-3.5 select-none"
      style={{ backgroundColor: 'var(--tv-surface)' }}
    >
      {/* Top Symbol Identity Header */}
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2.5 min-w-0">
          <CoinAvatar symbol={symbol} size={34} />
          <div className="min-w-0">
            <div className="font-bold text-[16px] tracking-tight truncate">
              {displayTicker}
            </div>
            <div className="text-[11.5px] truncate" style={{ color: 'var(--tv-text-sec)' }}>
              {categorySubtitle}
            </div>
          </div>
        </div>

        <div
          className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-[11.5px] font-medium shrink-0"
          style={{
            backgroundColor: 'rgba(8, 153, 129, 0.14)',
            color: 'var(--tv-up)',
          }}
        >
          <span
            className="w-1.5 h-1.5 rounded-full"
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
            className="text-[12.5px] font-semibold uppercase"
            style={{ color: 'var(--tv-text-sec)' }}
          >
            {quoteAsset}
          </span>
        </div>
        <div
          className="flex items-center gap-2 text-[13.5px] font-semibold tabular-nums"
          style={{ color: ticker ? changeColor : 'var(--tv-text-sec)' }}
        >
          <span>{ticker ? formatSignedPriceChange(priceChange) : '—'}</span>
          <span>
            {ticker ? `${isUp ? '+' : ''}${priceChangePct.toFixed(2)}%` : ''}
          </span>
        </div>
      </div>

      {/* Quick Bid / Ask Pill Pair */}
      <div className="grid grid-cols-2 gap-2">
        <button
          type="button"
          disabled={!hasPrice}
          onClick={() => hasPrice && onQuickTrade?.('sell', bidPrice)}
          className="flex items-center justify-between px-2.5 py-1.5 rounded-full border cursor-pointer transition-colors disabled:opacity-45 disabled:cursor-default text-[12px] tabular-nums font-semibold"
          style={{
            backgroundColor: 'rgba(41, 98, 255, 0.14)',
            borderColor: 'rgba(41, 98, 255, 0.4)',
            color: '#60A5FA',
          }}
          title={`${t(locale, 'details.sellOne')} 0.1 ${symbol}`}
        >
          <span>{hasPrice ? formatSymbolPrice(bidPrice) : '—'}</span>
          <span className="opacity-75 text-[11px]">×0.1</span>
        </button>

        <button
          type="button"
          disabled={!hasPrice}
          onClick={() => hasPrice && onQuickTrade?.('buy', askPrice)}
          className="flex items-center justify-between px-2.5 py-1.5 rounded-full border cursor-pointer transition-colors disabled:opacity-45 disabled:cursor-default text-[12px] tabular-nums font-semibold"
          style={{
            backgroundColor: 'rgba(242, 54, 69, 0.14)',
            borderColor: 'rgba(242, 54, 69, 0.4)',
            color: '#F87171',
          }}
          title={`${t(locale, 'details.buyOne')} 0.1 ${symbol}`}
        >
          <span>{hasPrice ? formatSymbolPrice(askPrice) : '—'}</span>
          <span className="opacity-75 text-[11px]">×0.1</span>
        </button>
      </div>

      {/* Volume vs 30d Average Volume Comparison Bar */}
      <div className="flex flex-col gap-1.5">
        <div className="flex items-center justify-between text-[12px]" style={{ color: 'var(--tv-text-sec)' }}>
          <span>{t(locale, 'details.vol24h')}</span>
          <span>{t(locale, 'details.avgVol30d')}</span>
        </div>
        <div className="flex items-center justify-between text-[13px] font-semibold tabular-nums">
          <span>{formatCompactVolume(curVol)}</span>
          <span>{formatCompactVolume(avgVol30d)}</span>
        </div>
        <div className="w-full h-1.5 rounded-full overflow-hidden flex gap-0.5">
          <div
            className="h-full rounded-l-full"
            style={{
              width: `${curVolRatio * 100}%`,
              backgroundColor: '#2962FF',
            }}
          />
          <div
            className="h-full flex-1 rounded-r-full"
            style={{ backgroundColor: '#22D3EE' }}
          />
        </div>
      </div>

      {/* Day's Range & 52W Range */}
      <div className="flex flex-col gap-1.5">
        <TvRangeBar
          label={t(locale, 'details.dayRange')}
          low={low24h}
          high={high24h}
          current={livePrice ?? 0}
          hasPrice={hasPrice}
          markerColor={isUp ? 'var(--tv-up)' : 'var(--tv-down)'}
        />
        <TvRangeBar
          label={t(locale, 'details.range52w')}
          low={range52w.low}
          high={range52w.high}
          current={livePrice ?? 0}
          hasPrice={hasPrice}
          markerColor="var(--tv-up)"
        />
      </div>

      {/* Performance 3x2 Grid */}
      <div
        className="pt-3 flex flex-col gap-2"
        style={{ borderTop: '1px solid var(--tv-border)' }}
      >
        <div className="text-[13px] font-semibold">{t(locale, 'details.performance')}</div>
        <div className="grid grid-cols-3 gap-1.5">
          {perfStats.map((item) => {
            const positive = (item.val ?? 0) >= 0;
            const bg =
              item.val === null
                ? 'var(--tv-bg)'
                : positive
                  ? 'rgba(8, 153, 129, 0.14)'
                  : 'rgba(242, 54, 69, 0.14)';
            const fg =
              item.val === null
                ? 'var(--tv-text-sec)'
                : positive
                  ? 'var(--tv-up)'
                  : 'var(--tv-down)';
            return (
              <div
                key={item.label}
                className="rounded-md py-2 px-1.5 flex flex-col items-center justify-center gap-0.5 tabular-nums"
                style={{ backgroundColor: bg }}
              >
                <span className="text-[12.5px] font-semibold" style={{ color: fg }}>
                  {item.val === null
                    ? '—'
                    : `${item.val >= 0 ? '+' : ''}${item.val.toFixed(2)}%`}
                </span>
                <span className="text-[11px]" style={{ color: 'var(--tv-text-sec)' }}>
                  {item.label}
                </span>
              </div>
            );
          })}
        </div>
      </div>

      {/* Seasonality Multi-Year Line Chart */}
      <div
        className="pt-3 flex flex-col gap-2"
        style={{ borderTop: '1px solid var(--tv-border)' }}
      >
        <div className="text-[13px] font-semibold">{t(locale, 'details.seasonality')}</div>
        {seasonality.series.length > 0 ? (
          <>
            <svg viewBox="0 0 260 112" className="w-full h-[112px] overflow-visible">
              {/* Vertical Month Guides (Jan / May / Sep) */}
              {[10, 90, 175].map((gx) => (
                <line
                  key={gx}
                  x1={gx}
                  y1={6}
                  x2={gx}
                  y2={98}
                  stroke="var(--tv-border)"
                  strokeDasharray="3 3"
                  strokeWidth="1"
                />
              ))}
              {/* Zero Baseline */}
              {(() => {
                const span = seasonality.padMax - seasonality.padMin || 1;
                const y0 = 96 - ((0 - seasonality.padMin) / span) * 86;
                return (
                  <line
                    x1={6}
                    y1={y0}
                    x2={254}
                    y2={y0}
                    stroke="var(--tv-text-sec)"
                    strokeOpacity="0.4"
                    strokeDasharray="3 3"
                    strokeWidth="1"
                  />
                );
              })()}
              {/* Yearly Curves */}
              {seasonality.series
                .slice()
                .reverse()
                .map((s) => {
                  const span = seasonality.padMax - seasonality.padMin || 1;
                  const pathD = s.pts
                    .map((pt, i) => {
                      const px = 8 + ((pt.doy - 1) / 365) * 244;
                      const py = 96 - ((pt.pct - seasonality.padMin) / span) * 86;
                      return `${i === 0 ? 'M' : 'L'}${px.toFixed(1)},${py.toFixed(1)}`;
                    })
                    .join(' ');
                  const last = s.pts[s.pts.length - 1];
                  const lx = last ? 8 + ((last.doy - 1) / 365) * 244 : 0;
                  const ly = last
                    ? 96 - ((last.pct - seasonality.padMin) / span) * 86
                    : 0;
                  const isNewest = s.year === seasonality.series[0]?.year;
                  return (
                    <g key={s.year}>
                      <path
                        d={pathD}
                        fill="none"
                        stroke={s.color}
                        strokeWidth={isNewest ? 2 : 1.3}
                      />
                      {isNewest && last && (
                        <circle cx={lx} cy={ly} r={3.5} fill={s.color} />
                      )}
                    </g>
                  );
                })}
            </svg>
            <div
              className="flex items-center justify-between text-[11px] px-1"
              style={{ color: 'var(--tv-text-sec)' }}
            >
              <span>{isZh ? '1月' : 'Jan'}</span>
              <span>{isZh ? '5月' : 'May'}</span>
              <span>{isZh ? '9月' : 'Sep'}</span>
            </div>
            <div className="flex items-center justify-center gap-3 text-[11.5px] tabular-nums">
              {seasonality.series.map((s) => (
                <span key={s.year} className="inline-flex items-center gap-1">
                  <span
                    className="w-2 h-2 rounded-full"
                    style={{ backgroundColor: s.color }}
                  />
                  <span>{s.year}</span>
                </span>
              ))}
            </div>
            {showMoreSeasonality && (
              <div
                className="p-2 rounded flex flex-col gap-1 text-[11.5px] tabular-nums"
                style={{
                  backgroundColor: 'var(--tv-bg)',
                  border: '1px solid var(--tv-border)',
                }}
              >
                {seasonality.series.map((s) => (
                  <div key={s.year} className="flex items-center justify-between">
                    <span className="inline-flex items-center gap-1.5">
                      <span
                        className="w-2 h-2 rounded-full"
                        style={{ backgroundColor: s.color }}
                      />
                      {s.year}
                    </span>
                    <span
                      style={{
                        color: s.lastPct >= 0 ? 'var(--tv-up)' : 'var(--tv-down)',
                      }}
                    >
                      {s.lastPct >= 0 ? '+' : ''}
                      {s.lastPct.toFixed(2)}%
                    </span>
                  </div>
                ))}
              </div>
            )}
            <button
              type="button"
              onClick={() => setShowMoreSeasonality((v) => !v)}
              className="self-center px-3.5 py-1 rounded-full text-[11.5px] cursor-pointer border-0 hover:bg-[var(--tv-hover)] transition-colors"
              style={{
                backgroundColor: 'var(--tv-bg)',
                color: 'var(--tv-text)',
                border: '1px solid var(--tv-border)',
              }}
            >
              {t(locale, showMoreSeasonality ? 'details.lessSeasonality' : 'details.moreSeasonality')}
            </button>
          </>
        ) : (
          <div className="text-[12px] py-3 text-center" style={{ color: 'var(--tv-text-sec)' }}>
            —
          </div>
        )}
      </div>

      {/* Technicals Semi-Circular Speedometer Gauge */}
      <div
        className="pt-3 pb-2 flex flex-col items-center gap-2"
        style={{ borderTop: '1px solid var(--tv-border)' }}
      >
        <div className="w-full text-[13px] font-semibold text-left">
          {t(locale, 'details.technicals')}
        </div>

        <svg viewBox="0 0 200 112" className="w-[180px] h-[100px]">
          {[
            { startDeg: -180, endDeg: -146, color: '#F23645' },
            { startDeg: -142, endDeg: -110, color: '#EF5350' },
            { startDeg: -106, endDeg: -74, color: '#64748B' },
            { startDeg: -70, endDeg: -38, color: '#60A5FA' },
            { startDeg: -34, endDeg: 0, color: '#2962FF' },
          ].map((arc, idx) => {
            const cx = 100;
            const cy = 96;
            const r = 74;
            const a1 = (arc.startDeg * Math.PI) / 180;
            const a2 = (arc.endDeg * Math.PI) / 180;
            const x1 = cx + r * Math.cos(a1);
            const y1 = cy + r * Math.sin(a1);
            const x2 = cx + r * Math.cos(a2);
            const y2 = cy + r * Math.sin(a2);
            return (
              <path
                key={idx}
                d={`M ${x1.toFixed(2)} ${y1.toFixed(2)} A ${r} ${r} 0 0 1 ${x2.toFixed(2)} ${y2.toFixed(2)}`}
                fill="none"
                stroke={arc.color}
                strokeWidth="7"
                strokeLinecap="round"
              />
            );
          })}
          {/* Needle */}
          {(() => {
            const angleDeg = -90 + tech.score * 75;
            const rad = (angleDeg * Math.PI) / 180;
            const cx = 100;
            const cy = 96;
            const tipX = cx + 56 * Math.cos(rad);
            const tipY = cy + 56 * Math.sin(rad);
            return (
              <>
                <line
                  x1={cx}
                  y1={cy}
                  x2={tipX}
                  y2={tipY}
                  stroke="var(--tv-text)"
                  strokeWidth="3"
                  strokeLinecap="round"
                />
                <circle cx={cx} cy={cy} r="5" fill="var(--tv-text)" />
              </>
            );
          })()}
        </svg>

        <div className="text-[15px] font-bold" style={{ color: ratingColor }}>
          {t(locale, tech.ratingKey)}
        </div>

        {showMoreTechnicals && (
          <div
            className="w-full p-2.5 rounded flex flex-col gap-2 text-[11.5px] tabular-nums"
            style={{
              backgroundColor: 'var(--tv-bg)',
              border: '1px solid var(--tv-border)',
            }}
          >
            <div className="flex items-center justify-between">
              <span style={{ color: 'var(--tv-text-sec)' }}>{t(locale, 'details.oscillators')}</span>
              <span>
                <span style={{ color: 'var(--tv-down)' }}>{tech.oscSell}</span>
                {' / '}
                <span style={{ color: 'var(--tv-text-sec)' }}>{tech.oscNeutral}</span>
                {' / '}
                <span style={{ color: 'var(--tv-up)' }}>{tech.oscBuy}</span>
              </span>
            </div>
            <div className="flex items-center justify-between">
              <span style={{ color: 'var(--tv-text-sec)' }}>{t(locale, 'details.movingAverages')}</span>
              <span>
                <span style={{ color: 'var(--tv-down)' }}>{tech.maSell}</span>
                {' / '}
                <span style={{ color: 'var(--tv-text-sec)' }}>{tech.maNeutral}</span>
                {' / '}
                <span style={{ color: 'var(--tv-up)' }}>{tech.maBuy}</span>
              </span>
            </div>
          </div>
        )}

        <button
          type="button"
          onClick={() => setShowMoreTechnicals((v) => !v)}
          className="px-3.5 py-1 rounded-full text-[11.5px] cursor-pointer border-0 hover:bg-[var(--tv-hover)] transition-colors"
          style={{
            backgroundColor: 'var(--tv-bg)',
            color: 'var(--tv-text)',
            border: '1px solid var(--tv-border)',
          }}
        >
          {t(locale, showMoreTechnicals ? 'details.lessTechnicals' : 'details.moreTechnicals')}
        </button>
      </div>
    </div>
  );
}
