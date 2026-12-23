import { useEffect, useId, useMemo, useRef, useState, type ReactNode } from 'react';
import {
  getDisplayTicker,
  type FreeGridPanelItem,
  type OrderSide,
  type OrderType,
  type TradiyaPanelWidgetType,
} from '@tradiya/shared';
import { t } from '../i18n/translations';
import { paperEngine, useWorkspaceStore } from '../stores/workspaceStore';
import { useSkinStore } from '../stores/skinStore';
import { skinAudioEngine } from './SkinAudioEngine';
import { ChartView } from '../workspace/ChartView';
import { RightTradingPanel } from '../components/RightTradingPanel';
import { PositionManagerPanel } from '../components/PositionManagerPanel';
import { OrderflowPanel } from '../components/OrderflowPanel';
import { DataWindowPanel } from '../components/DataWindowPanel';
import { ExchangePingIndicator } from '../components/ExchangePingIndicator';
import {
  CoinAvatar,
  SymbolDetailsCard,
  formatSymbolPrice,
} from '../components/SymbolDetailsCard';
import { IconEye, IconEyeOff, IconTrash } from '../components/Icons';

export interface WidgetTypeMeta {
  type: TradiyaPanelWidgetType;
  labelEn: string;
  labelZh: string;
  defaultW: number;
  defaultH: number;
  minW: number;
  minH: number;
  defaultShowHeader: boolean;
}

export const WIDGET_CATALOG: readonly WidgetTypeMeta[] = [
  { type: 'chart', labelEn: 'Chart', labelZh: 'K线主图', defaultW: 8, defaultH: 7, minW: 4, minH: 4, defaultShowHeader: false },
  { type: 'order_entry', labelEn: 'Order Entry', labelZh: '下单面板', defaultW: 4, defaultH: 7, minW: 3, minH: 4, defaultShowHeader: false },
  { type: 'positions', labelEn: 'Positions', labelZh: '持仓管理', defaultW: 12, defaultH: 3, minW: 4, minH: 2, defaultShowHeader: false },
  { type: 'watchlist', labelEn: 'Watchlist', labelZh: '自选列表', defaultW: 3, defaultH: 5, minW: 2, minH: 3, defaultShowHeader: true },
  { type: 'orderflow', labelEn: 'Orderflow', labelZh: '订单流雷达', defaultW: 3, defaultH: 6, minW: 3, minH: 3, defaultShowHeader: true },
  { type: 'data_window', labelEn: 'Data Window', labelZh: '数据窗口', defaultW: 3, defaultH: 5, minW: 2, minH: 3, defaultShowHeader: true },
  { type: 'alerts', labelEn: 'Alerts', labelZh: '价格提醒', defaultW: 3, defaultH: 4, minW: 2, minH: 2, defaultShowHeader: true },
  { type: 'objects', labelEn: 'Object Tree', labelZh: '对象树', defaultW: 3, defaultH: 4, minW: 2, minH: 2, defaultShowHeader: true },
  { type: 'symbol_details', labelEn: 'Symbol Details', labelZh: '标的详情', defaultW: 3, defaultH: 6, minW: 3, minH: 3, defaultShowHeader: true },
  { type: 'quick_trade_pad', labelEn: 'Quick Trade Pad', labelZh: '快捷下单', defaultW: 3, defaultH: 3, minW: 2, minH: 2, defaultShowHeader: true },
  { type: 'pnl_ticker', labelEn: 'PnL Ticker', labelZh: '盈亏卡片', defaultW: 3, defaultH: 2, minW: 2, minH: 1, defaultShowHeader: false },
  { type: 'clock_ping', labelEn: 'Clock & Ping', labelZh: '时钟与延迟', defaultW: 3, defaultH: 1, minW: 2, minH: 1, defaultShowHeader: false },
  { type: 'custom_image', labelEn: 'Mascot / Image', labelZh: '主题立绘/图片', defaultW: 3, defaultH: 3, minW: 2, minH: 2, defaultShowHeader: false },
  { type: 'tactical_comms', labelEn: 'Tactical Comms', labelZh: '战术通讯官', defaultW: 3, defaultH: 3, minW: 2, minH: 2, defaultShowHeader: false },
];

export function getWidgetMeta(type: TradiyaPanelWidgetType): WidgetTypeMeta {
  return WIDGET_CATALOG.find((m) => m.type === type) ?? WIDGET_CATALOG[0];
}

function formatMoney(n: number, decimals = 2): string {
  if (!Number.isFinite(n)) return '0.00';
  return n.toLocaleString('en-US', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });
}

function formatClock(epochMs: number, offsetHours: number): string {
  const d = new Date(epochMs + offsetHours * 3600 * 1000);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}:${pad(d.getUTCSeconds())}`;
}

function useActiveAccountSummary() {
  const paperAccount = useWorkspaceStore((s) => s.paperAccount);
  const exchangeAccounts = useWorkspaceStore((s) => s.exchangeAccounts);
  const activeTradingAccountId = useWorkspaceStore((s) => s.activeTradingAccountId);
  const exchangeSnapshots = useWorkspaceStore((s) => s.exchangeSnapshots);

  return useMemo(() => {
    const activeExchangeAccount =
      activeTradingAccountId !== 'paper'
        ? exchangeAccounts.find((a) => a.id === activeTradingAccountId) ?? null
        : null;
    if (activeExchangeAccount) {
      const snap = exchangeSnapshots[activeExchangeAccount.id] ?? null;
      const equity = snap?.totalEquity ?? 0;
      const available = snap?.availableBalance ?? 0;
      const unrealizedPnl = snap?.unrealizedPnl ?? 0;
      const base = equity - unrealizedPnl;
      const roiPct = base > 0 ? (unrealizedPnl / base) * 100 : 0;
      return {
        isExchange: true,
        label: activeExchangeAccount.label || activeExchangeAccount.exchange.toUpperCase(),
        equity,
        available,
        unrealizedPnl,
        roiPct,
        positionsCount: snap?.positions.length ?? 0,
      };
    }
    const equity = paperAccount.equity;
    const unrealizedPnl = paperAccount.unrealizedPnl;
    const initial = paperAccount.initialBalance || equity - unrealizedPnl || 1;
    const roiPct = initial > 0 ? ((equity - initial) / initial) * 100 : 0;
    return {
      isExchange: false,
      label: 'Paper',
      equity,
      available: paperAccount.balance,
      unrealizedPnl,
      roiPct,
      positionsCount: Object.keys(paperAccount.positions).length,
    };
  }, [activeTradingAccountId, exchangeAccounts, exchangeSnapshots, paperAccount]);
}

export function QuickTradePadWidget({
  compact = false,
  config,
}: {
  compact?: boolean;
  config?: Record<string, unknown>;
}) {
  const charts = useWorkspaceStore((s) => s.charts);
  const activeChartId = useWorkspaceStore((s) => s.activeChartId);
  const lastPrices = useWorkspaceStore((s) => s.lastPrices);
  const tickers = useWorkspaceStore((s) => s.tickers);
  const locale = useWorkspaceStore((s) => s.appearance.locale);
  const activeTradingAccountId = useWorkspaceStore((s) => s.activeTradingAccountId);
  const activeTradingMarketType = useWorkspaceStore((s) => s.activeTradingMarketType);
  const exchangeAccounts = useWorkspaceStore((s) => s.exchangeAccounts);
  const placeExchangeOrder = useWorkspaceStore((s) => s.placeExchangeOrder);
  const syncPaperAccount = useWorkspaceStore((s) => s.syncPaperAccount);
  const pushToast = useWorkspaceStore((s) => s.pushToast);

  const resolved = useSkinStore((s) => s.resolved);
  const buyBg = resolved.assets.resolveImage('textures/btn-buy');
  const sellBg = resolved.assets.resolveImage('textures/btn-sell');
  const account = useActiveAccountSummary();

  const isZh = locale === 'zh-CN';
  const activeChart = charts.find((c) => c.id === activeChartId) ?? charts[0];
  const symbol = activeChart.symbol;
  const markPrice = lastPrices[symbol] ?? tickers[symbol]?.lastPrice ?? 0;

  const defaultPct =
    typeof config?.defaultSizePct === 'number' && config.defaultSizePct > 0
      ? Math.min(100, Math.max(1, config.defaultSizePct))
      : 10;

  const [orderType, setOrderType] = useState<OrderType>('market');
  const [sizePct, setSizePct] = useState<number>(defaultPct);
  const [limitPriceText, setLimitPriceText] = useState<string>('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    setLimitPriceText('');
  }, [symbol]);

  const execPrice =
    orderType === 'limit' && Number(limitPriceText) > 0
      ? Number(limitPriceText)
      : markPrice;

  const estNotional = account.available * (sizePct / 100);
  const estQty = execPrice > 0 ? estNotional / execPrice : 0;

  const handleOrder = async (side: OrderSide) => {
    if (busy) return;
    if (!Number.isFinite(estQty) || estQty <= 0 || markPrice <= 0) {
      skinAudioEngine.play('order-rejected');
      pushToast(
        isZh ? '快捷下单' : 'Quick Trade',
        isZh ? '余额或价格无效' : 'Invalid balance or mark price',
        'alert',
      );
      return;
    }

    skinAudioEngine.play('order-submit');
    const qty = Number(estQty.toFixed(6));
    const activeExAccount =
      activeTradingAccountId !== 'paper'
        ? exchangeAccounts.find((a) => a.id === activeTradingAccountId) ?? null
        : null;

    setBusy(true);
    try {
      if (activeExAccount) {
        await placeExchangeOrder({
          symbol,
          marketType: activeTradingMarketType,
          side,
          type: orderType,
          quantity: qty,
          price: orderType === 'limit' ? execPrice : undefined,
        });
      } else {
        paperEngine.placeOrder(
          {
            symbol,
            side,
            type: orderType,
            quantity: qty,
            price: orderType === 'limit' ? execPrice : undefined,
          },
          markPrice,
        );
        syncPaperAccount();
      }
      if (orderType === 'market') {
        skinAudioEngine.play(side === 'buy' ? 'order-filled-buy' : 'order-filled-sell');
      }
      pushToast(
        isZh ? '快捷下单成功' : 'Quick Order Sent',
        `${side === 'buy' ? (isZh ? '买入/做多' : 'Buy/Long') : isZh ? '卖出/做空' : 'Sell/Short'} ${qty} ${getDisplayTicker(symbol)}`,
        'trade',
      );
    } catch (err) {
      skinAudioEngine.play('order-rejected');
      pushToast(
        isZh ? '下单失败' : 'Order Failed',
        err instanceof Error ? err.message : String(err),
        'alert',
      );
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className={`flex-1 flex flex-col justify-between min-h-0 ${compact ? 'p-2 gap-1.5' : 'p-3 gap-2'}`}
      style={{ color: 'var(--tv-text)' }}
    >
      <div className="flex items-center justify-between gap-2 text-[12px]">
        <div className="flex items-center gap-1.5 min-w-0">
          <CoinAvatar symbol={symbol} size={compact ? 16 : 18} />
          <span className="font-semibold truncate">{getDisplayTicker(symbol)}</span>
          <span
            className="text-[10px] px-1 py-0.5 rounded font-medium shrink-0"
            style={{ backgroundColor: 'var(--tv-hover)', color: 'var(--tv-text-sec)' }}
          >
            {account.isExchange ? account.label : isZh ? '模拟' : 'Paper'}
          </span>
        </div>
        <span className="font-semibold tabular-nums shrink-0" style={{ fontFamily: 'var(--tv-font-mono)' }}>
          {formatSymbolPrice(markPrice)}
        </span>
      </div>

      <div className="flex items-center gap-1.5">
        <div
          className="inline-flex rounded p-0.5 shrink-0"
          style={{ backgroundColor: 'var(--tv-bg)', border: '1px solid var(--tv-border)' }}
        >
          {(['market', 'limit'] as const).map((mode) => (
            <button
              key={mode}
              type="button"
              onClick={() => {
                skinAudioEngine.play('ui-switch');
                setOrderType(mode);
              }}
              className="px-2 h-6 rounded border-0 cursor-pointer text-[11px] font-medium transition-colors"
              style={{
                backgroundColor: orderType === mode ? 'var(--tv-hover)' : 'transparent',
                color: orderType === mode ? 'var(--tv-text)' : 'var(--tv-text-sec)',
              }}
            >
              {mode === 'market' ? (isZh ? '市价' : 'Mkt') : isZh ? '限价' : 'Lmt'}
            </button>
          ))}
        </div>

        <div className="flex-1 flex items-center gap-1 justify-end">
          {[10, 25, 50, 100].map((pct) => {
            const selected = sizePct === pct;
            return (
              <button
                key={pct}
                type="button"
                onClick={() => {
                  skinAudioEngine.play('ui-click');
                  setSizePct(pct);
                }}
                className="px-1.5 h-6 rounded border-0 cursor-pointer text-[10.5px] font-semibold tabular-nums transition-colors"
                style={{
                  backgroundColor: selected ? 'var(--tv-accent-soft)' : 'var(--tv-hover)',
                  color: selected ? 'var(--tv-accent)' : 'var(--tv-text-sec)',
                }}
              >
                {pct}%
              </button>
            );
          })}
        </div>
      </div>

      {orderType === 'limit' && (
        <div
          className="h-7 px-2 rounded flex items-center justify-between gap-2 text-[11.5px]"
          style={{ backgroundColor: 'var(--tv-bg)', border: '1px solid var(--tv-border)' }}
        >
          <span style={{ color: 'var(--tv-text-sec)' }}>{isZh ? '委托价' : 'Price'}</span>
          <input
            type="text"
            inputMode="decimal"
            value={limitPriceText}
            onChange={(e) => setLimitPriceText(e.target.value)}
            placeholder={formatSymbolPrice(markPrice)}
            className="flex-1 min-w-0 bg-transparent border-0 outline-none text-right tabular-nums text-[11.5px]"
            style={{ color: 'var(--tv-text)', fontFamily: 'var(--tv-font-mono)' }}
          />
        </div>
      )}

      <div className="grid grid-cols-2 gap-2">
        <button
          type="button"
          disabled={busy}
          onClick={() => void handleOrder('buy')}
          className={`${compact ? 'h-8 text-[12px]' : 'h-9 text-[12.5px]'} rounded-md border-0 font-semibold text-white cursor-pointer disabled:opacity-50 transition-transform active:scale-[0.98] relative overflow-hidden`}
          style={{
            backgroundColor: 'var(--tv-up)',
            backgroundImage: buyBg ? `url(${buyBg.url})` : undefined,
            backgroundSize: buyBg ? 'cover' : undefined,
            backgroundPosition: buyBg ? 'center' : undefined,
            textShadow: buyBg ? '0 1px 3px rgba(0,0,0,0.65)' : undefined,
          }}
        >
          {isZh ? '买入 / 多' : 'Buy / Long'}
        </button>
        <button
          type="button"
          disabled={busy}
          onClick={() => void handleOrder('sell')}
          className={`${compact ? 'h-8 text-[12px]' : 'h-9 text-[12.5px]'} rounded-md border-0 font-semibold text-white cursor-pointer disabled:opacity-50 transition-transform active:scale-[0.98] relative overflow-hidden`}
          style={{
            backgroundColor: 'var(--tv-down)',
            backgroundImage: sellBg ? `url(${sellBg.url})` : undefined,
            backgroundSize: sellBg ? 'cover' : undefined,
            backgroundPosition: sellBg ? 'center' : undefined,
            textShadow: sellBg ? '0 1px 3px rgba(0,0,0,0.65)' : undefined,
          }}
        >
          {isZh ? '卖出 / 空' : 'Sell / Short'}
        </button>
      </div>

      <div
        className="flex items-center justify-between text-[10.5px] tabular-nums"
        style={{ color: 'var(--tv-text-sec)' }}
      >
        <span>
          {isZh ? '约' : 'Est.'} {estQty > 0 ? estQty.toFixed(4) : '0.0000'}
        </span>
        <span>${formatMoney(estNotional)}</span>
      </div>
    </div>
  );
}

export function PnlTickerWidget({ compact = false }: { compact?: boolean }) {
  const locale = useWorkspaceStore((s) => s.appearance.locale);
  const isZh = locale === 'zh-CN';
  const summary = useActiveAccountSummary();
  const isProfit = summary.unrealizedPnl >= 0;
  const pnlColor = isProfit ? 'var(--tv-up)' : 'var(--tv-down)';

  return (
    <div
      className={`flex-1 flex flex-col justify-center min-h-0 tabular-nums ${compact ? 'px-2.5 py-2 gap-1' : 'px-3.5 py-2.5 gap-1.5'}`}
      style={{ color: 'var(--tv-text)' }}
    >
      <div className="flex items-center justify-between gap-2 text-[11px]" style={{ color: 'var(--tv-text-sec)' }}>
        <span className="font-medium truncate">
          {isZh ? '账户权益' : 'Equity'} · {summary.label}
        </span>
        <span
          className="px-1.5 py-0.5 rounded text-[10px] font-semibold shrink-0"
          style={{ backgroundColor: 'var(--tv-hover)', color: 'var(--tv-text-sec)' }}
        >
          {isZh ? `持仓 ${summary.positionsCount}` : `${summary.positionsCount} Pos`}
        </span>
      </div>
      <div className="flex items-baseline justify-between gap-3">
        <span
          className={`${compact ? 'text-[16px]' : 'text-[20px]'} font-bold tracking-tight truncate`}
          style={{ fontFamily: 'var(--tv-font-mono)' }}
        >
          ${formatMoney(summary.equity)}
        </span>
        <div className="text-right shrink-0 leading-tight">
          <div className={`${compact ? 'text-[12px]' : 'text-[13.5px]'} font-semibold`} style={{ color: pnlColor }}>
            {isProfit ? '+' : ''}
            {formatMoney(summary.unrealizedPnl)}
          </div>
          <div className="text-[10.5px] font-medium" style={{ color: pnlColor }}>
            {summary.roiPct >= 0 ? '+' : ''}
            {summary.roiPct.toFixed(2)}%
          </div>
        </div>
      </div>
    </div>
  );
}

export function ClockPingWidget({ compact = false }: { compact?: boolean }) {
  const tzOffset = useWorkspaceStore((s) => s.appearance.timezoneOffsetHours ?? 8);
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, []);

  const sign = tzOffset >= 0 ? '+' : '';

  return (
    <div
      className={`flex-1 flex items-center justify-between gap-2 min-h-0 ${compact ? 'px-2.5 py-1' : 'px-3 py-1.5'}`}
      style={{ color: 'var(--tv-text)' }}
    >
      <div className="flex items-baseline gap-1.5 tabular-nums min-w-0">
        <span
          className={`${compact ? 'text-[13px]' : 'text-[15px]'} font-semibold`}
          style={{ fontFamily: 'var(--tv-font-mono)' }}
        >
          {formatClock(now, tzOffset)}
        </span>
        <span className="text-[10px] shrink-0" style={{ color: 'var(--tv-text-sec)' }}>
          UTC{sign}
          {tzOffset}
        </span>
      </div>
      <div className="shrink-0">
        <ExchangePingIndicator />
      </div>
    </div>
  );
}

export function CustomImageWidget({
  config,
  compact = false,
}: {
  config?: Record<string, unknown>;
  compact?: boolean;
}) {
  const resolved = useSkinStore((s) => s.resolved);
  const locale = useWorkspaceStore((s) => s.appearance.locale);
  const isZh = locale === 'zh-CN';
  const summary = useActiveAccountSummary();

  const customAssetKey =
    typeof config?.assetKey === 'string' && config.assetKey.trim()
      ? config.assetKey.trim()
      : null;

  const img = useMemo(() => {
    if (customAssetKey) {
      return resolved.assets.resolveImage(customAssetKey);
    }
    if (summary.unrealizedPnl > 0) {
      return (
        resolved.assets.resolveImage('textures/mascot-profit') ??
        resolved.assets.resolveImage('textures/mascot-neutral')
      );
    }
    if (summary.unrealizedPnl < 0) {
      return (
        resolved.assets.resolveImage('textures/mascot-loss') ??
        resolved.assets.resolveImage('textures/mascot-neutral')
      );
    }
    return resolved.assets.resolveImage('textures/mascot-neutral');
  }, [customAssetKey, resolved, summary.unrealizedPnl]);

  if (!img) {
    return (
      <div
        className={`flex-1 flex flex-col items-center justify-center text-center gap-1 min-h-0 ${compact ? 'p-2 text-[10.5px]' : 'p-3 text-[11.5px]'}`}
        style={{ color: 'var(--tv-text-sec)' }}
      >
        <span className="font-medium">
          {isZh ? '未配置主题立绘' : 'No mascot texture'}
        </span>
        <span className="opacity-70 text-[10px]">
          {customAssetKey ?? 'textures/mascot-neutral.png'}
        </span>
      </div>
    );
  }

  return (
    <div className="flex-1 w-full h-full flex items-center justify-center min-h-0 overflow-hidden p-1.5">
      <img
        src={img.url}
        alt=""
        draggable={false}
        style={{
          maxWidth: '100%',
          maxHeight: '100%',
          objectFit: 'contain',
          pointerEvents: 'none',
          display: 'block',
        }}
      />
    </div>
  );
}

type TacticalCommsMood = 'idle' | 'spike' | 'alert' | 'profit' | 'loss';

const COMMS_ALERT_HOLD_MS = 12_000;
const COMMS_SPIKE_BODY_RATIO = 0.012;

function getCommsMoodAccent(mood: TacticalCommsMood): string {
  switch (mood) {
    case 'alert':
      return 'var(--tv-warning, #F59E0B)';
    case 'spike':
      return 'var(--tv-accent)';
    case 'profit':
      return 'var(--tv-up)';
    case 'loss':
      return 'var(--tv-down)';
    case 'idle':
      return 'var(--tv-text-sec)';
  }
}

function getCommsSignalBars(mood: TacticalCommsMood): number {
  switch (mood) {
    case 'alert':
    case 'spike':
      return 3;
    case 'profit':
    case 'loss':
      return 2;
    case 'idle':
      return 1;
  }
}

function TacticalOperatorSvg({ mood, accentColor }: { mood: TacticalCommsMood; accentColor: string }) {
  const patternId = useId();
  const baseColor = 'var(--tv-text)';

  return (
    <svg
      viewBox="0 0 96 76"
      className="w-full h-full block"
      role="img"
      aria-label={`Tactical operator ${mood}`}
      style={{ color: baseColor }}
    >
      <defs>
        <pattern
          id={patternId}
          width="5"
          height="5"
          patternUnits="userSpaceOnUse"
        >
          <circle cx="1.5" cy="1.5" r="0.7" fill="currentColor" fillOpacity="0.16" />
        </pattern>
      </defs>

      {/* Halftone telemetry backdrop */}
      <rect x="0" y="0" width="96" height="76" fill={`url(#${patternId})`} />

      {/* Subtle corner reticle ticks */}
      <path
        d="M6 14 V6 H14 M82 6 H90 V14 M6 62 V70 H14 M82 70 H90 V62"
        fill="none"
        stroke={mood === 'alert' ? accentColor : 'currentColor'}
        strokeOpacity={mood === 'alert' ? 0.85 : 0.25}
        strokeWidth="1.2"
      />

      {/* Shoulder & collar armor */}
      <path
        d="M18 76 L26 57 L38 51 L48 56 L58 51 L70 57 L78 76"
        fill="currentColor"
        fillOpacity="0.06"
        stroke="currentColor"
        strokeOpacity="0.6"
        strokeWidth="1.4"
        strokeLinejoin="round"
      />
      <path
        d="M31 61 L35 66 M65 61 L61 66 M44 63 H52"
        fill="none"
        stroke="currentColor"
        strokeOpacity="0.35"
        strokeWidth="1.1"
      />

      {/* Headset ear-cups & antenna */}
      <path
        d="M27 29 H31 V43 H27 A2 2 0 0 1 25 41 V31 A2 2 0 0 1 27 29 Z"
        fill="currentColor"
        fillOpacity="0.12"
        stroke="currentColor"
        strokeOpacity="0.75"
        strokeWidth="1.3"
      />
      <path
        d="M65 29 H69 A2 2 0 0 1 71 31 V41 A2 2 0 0 1 69 43 H65 V29 Z"
        fill="currentColor"
        fillOpacity="0.12"
        stroke="currentColor"
        strokeOpacity="0.75"
        strokeWidth="1.3"
      />
      <line
        x1="69"
        y1="29"
        x2="75"
        y2="13"
        stroke={mood === 'alert' || mood === 'spike' ? accentColor : 'currentColor'}
        strokeOpacity={mood === 'idle' ? 0.45 : 0.9}
        strokeWidth="1.3"
      />
      <circle
        cx="75"
        cy="12"
        r="1.9"
        fill={mood === 'idle' ? 'currentColor' : accentColor}
        fillOpacity={mood === 'idle' ? 0.45 : 1}
      />

      {/* Minimalist mecha/operator helmet shell */}
      <path
        d="M32 34 C32 19 39 14 48 14 C57 14 64 19 64 34 L61 48 L53 53 H43 L35 48 Z"
        fill="var(--tv-surface, var(--tv-bg))"
        fillOpacity="0.9"
        stroke="currentColor"
        strokeOpacity="0.82"
        strokeWidth="1.5"
        strokeLinejoin="round"
      />
      {/* Helmet crest & cheek panel lines */}
      <path
        d="M44 14 L46 21 H50 L52 14 M35 42 L41 44 M61 42 L55 44"
        fill="none"
        stroke="currentColor"
        strokeOpacity="0.4"
        strokeWidth="1.1"
      />

      {/* Visor plate */}
      <path
        d="M35 28 H61 L59 39 L48 41 L37 39 Z"
        fill="currentColor"
        fillOpacity="0.16"
        stroke="currentColor"
        strokeOpacity="0.65"
        strokeWidth="1.2"
        strokeLinejoin="round"
      />

      {/* Distinct visor expression state per mood */}
      {mood === 'idle' && (
        <g stroke={accentColor} strokeWidth="1.4" strokeLinecap="round" fill="none">
          <line x1="39" y1="33.5" x2="45" y2="33.5" />
          <line x1="51" y1="33.5" x2="57" y2="33.5" />
          <circle cx="48" cy="33.5" r="0.9" fill={accentColor} stroke="none" />
        </g>
      )}
      {mood === 'spike' && (
        <g fill="none" stroke={accentColor} strokeWidth="1.5" strokeLinejoin="round">
          <polyline points="38,34 42,34 44,30 47,37 50,29 53,36 55,34 58,34" />
        </g>
      )}
      {mood === 'alert' && (
        <g>
          <path
            d="M39 30.5 L44.5 33.5 L39 36.5 M57 30.5 L51.5 33.5 L57 36.5"
            fill="none"
            stroke={accentColor}
            strokeWidth="1.5"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <line x1="48" y1="29.5" x2="48" y2="34" stroke={accentColor} strokeWidth="1.7" strokeLinecap="round" />
          <circle cx="48" cy="37" r="1" fill={accentColor} />
        </g>
      )}
      {mood === 'profit' && (
        <g fill="none" stroke={accentColor} strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
          <path d="M39 35 L42.5 31.5 L46 35" />
          <path d="M50 35 L53.5 31.5 L57 35" />
        </g>
      )}
      {mood === 'loss' && (
        <g fill="none" stroke={accentColor} strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
          <line x1="39.5" y1="31.5" x2="45" y2="35.5" />
          <line x1="56.5" y1="31.5" x2="51" y2="35.5" />
          <line x1="45" y1="37.5" x2="51" y2="37.5" strokeOpacity="0.65" strokeWidth="1.1" />
        </g>
      )}

      {/* Boom microphone */}
      <path
        d="M28 41 C30 48 36 49 44 48"
        fill="none"
        stroke="currentColor"
        strokeOpacity="0.7"
        strokeWidth="1.2"
        strokeLinecap="round"
      />
      <rect
        x="43"
        y="46.7"
        width="4.5"
        height="2.6"
        rx="1.2"
        fill={mood === 'alert' ? accentColor : 'currentColor'}
        fillOpacity={mood === 'alert' ? 0.95 : 0.7}
      />

      {/* Side halftone signal ticks */}
      <g fill="currentColor" fillOpacity="0.35">
        <rect x="8" y="26" width="8" height="1.2" />
        <rect x="8" y="30" width="5" height="1.2" />
        <rect x="8" y="34" width="10" height="1.2" />
        <rect x="80" y="26" width="8" height="1.2" />
        <rect x="83" y="30" width="5" height="1.2" />
        <rect x="78" y="34" width="10" height="1.2" />
      </g>
    </svg>
  );
}

export function TacticalCommsWidget({ compact = false }: { compact?: boolean }) {
  const resolved = useSkinStore((s) => s.resolved);
  const toasts = useWorkspaceStore((s) => s.toasts);
  const activeCrosshairData = useWorkspaceStore((s) => s.activeCrosshairData);
  const summary = useActiveAccountSummary();

  const commsMoodReactive = resolved.config.tactical?.commsMoodReactive !== false;
  const seenAlertIdsRef = useRef<Set<string>>(new Set());
  const alertTimerRef = useRef<number | null>(null);
  const [alertRecent, setAlertRecent] = useState(false);

  useEffect(() => {
    let sawNewAlert = false;
    for (const toast of toasts) {
      if (toast.kind === 'alert' && !seenAlertIdsRef.current.has(toast.id)) {
        seenAlertIdsRef.current.add(toast.id);
        sawNewAlert = true;
      }
    }

    // Keep seen set compact by pruning dismissed IDs.
    if (seenAlertIdsRef.current.size > 16) {
      const liveIds = new Set(toasts.map((toast) => toast.id));
      for (const id of seenAlertIdsRef.current) {
        if (!liveIds.has(id)) {
          seenAlertIdsRef.current.delete(id);
        }
      }
    }

    if (sawNewAlert) {
      setAlertRecent(true);
      if (alertTimerRef.current !== null) {
        window.clearTimeout(alertTimerRef.current);
      }
      alertTimerRef.current = window.setTimeout(() => {
        alertTimerRef.current = null;
        setAlertRecent(false);
      }, COMMS_ALERT_HOLD_MS);
    }
  }, [toasts]);

  useEffect(() => {
    return () => {
      if (alertTimerRef.current !== null) {
        window.clearTimeout(alertTimerRef.current);
        alertTimerRef.current = null;
      }
    };
  }, []);

  const bar = activeCrosshairData?.bar ?? null;
  const isSpike =
    bar !== null &&
    Number.isFinite(bar.open) &&
    Number.isFinite(bar.close) &&
    bar.open > 0 &&
    Math.abs(bar.close - bar.open) / bar.open > COMMS_SPIKE_BODY_RATIO;

  const mood: TacticalCommsMood = useMemo(() => {
    if (!commsMoodReactive) return 'idle';
    if (alertRecent) return 'alert';
    if (isSpike) return 'spike';
    if (summary.unrealizedPnl > 0) return 'profit';
    if (summary.unrealizedPnl < 0) return 'loss';
    return 'idle';
  }, [commsMoodReactive, alertRecent, isSpike, summary.unrealizedPnl]);

  const portraitAsset = useMemo(
    () =>
      resolved.assets.resolveImage(`textures/comms-${mood}`) ??
      resolved.assets.resolveImage('textures/comms-idle'),
    [resolved, mood],
  );

  const accentColor = getCommsMoodAccent(mood);
  const activeBars = getCommsSignalBars(mood);

  const statusLine = useMemo(() => {
    switch (mood) {
      case 'alert':
        return 'ALERT LOCK';
      case 'spike':
        return 'VOLATILITY SPIKE';
      case 'profit':
        return `PNL +$${formatMoney(Math.abs(summary.unrealizedPnl))}`;
      case 'loss':
        return `PNL -$${formatMoney(Math.abs(summary.unrealizedPnl))}`;
      case 'idle':
        return 'NOMINAL · TAPE QUIET';
    }
  }, [mood, summary.unrealizedPnl]);

  return (
    <div
      data-comms-mood={mood}
      className={`flex-1 flex flex-col min-h-0 min-w-0 ${compact ? 'p-1.5 gap-1' : 'p-2.5 gap-1.5'}`}
      style={{
        color: 'var(--tv-text)',
        fontFamily: 'var(--tv-font-mono)',
      }}
    >
      {/* Header telemetry strip */}
      <div
        className="flex items-center justify-between gap-2 shrink-0 leading-none pb-1"
        style={{ borderBottom: '1px solid var(--tv-border)' }}
      >
        <span
          className={`${compact ? 'text-[9.5px]' : 'text-[10.5px]'} font-semibold tracking-[0.08em] uppercase truncate`}
          style={{ color: 'var(--tv-text-sec)' }}
        >
          CH-01 // LINK
        </span>
        <div
          className="flex items-end gap-[2px] shrink-0"
          aria-label={`Signal strength ${activeBars} of 3`}
        >
          {[5, 8, 11].map((h, idx) => {
            const lit = idx < activeBars;
            return (
              <span
                key={h}
                style={{
                  width: '3px',
                  height: `${h}px`,
                  borderRadius: '1px',
                  backgroundColor: lit ? accentColor : 'var(--tv-border)',
                  opacity: lit ? 0.95 : 0.6,
                }}
              />
            );
          })}
        </div>
      </div>

      {/* Portrait frame */}
      <div
        className="flex-1 min-h-0 min-w-0 relative overflow-hidden flex items-center justify-center"
        style={{
          backgroundColor: 'var(--tv-bg)',
          border: `1px solid ${mood === 'idle' ? 'var(--tv-border)' : accentColor}`,
          borderRadius: 'var(--tv-radius-sm, 4px)',
        }}
      >
        {portraitAsset ? (
          <img
            src={portraitAsset.url}
            alt={`Tactical comms ${mood}`}
            draggable={false}
            style={{
              maxWidth: '100%',
              maxHeight: '100%',
              width: '100%',
              height: '100%',
              objectFit: 'contain',
              pointerEvents: 'none',
              display: 'block',
            }}
          />
        ) : (
          <TacticalOperatorSvg mood={mood} accentColor={accentColor} />
        )}
      </div>

      {/* Status readout line */}
      <div className="flex items-center gap-1.5 shrink-0 leading-none">
        <span
          className="w-1.5 h-1.5 rounded-full shrink-0"
          style={{ backgroundColor: accentColor }}
        />
        <span
          className={`${compact ? 'text-[9.5px]' : 'text-[10.5px]'} font-semibold tracking-[0.06em] uppercase truncate tabular-nums`}
          style={{ color: mood === 'idle' ? 'var(--tv-text-sec)' : accentColor }}
        >
          {statusLine}
        </span>
      </div>
    </div>
  );
}

export function WatchlistWidget() {
  const watchlist = useWorkspaceStore((s) => s.watchlist);
  const tickers = useWorkspaceStore((s) => s.tickers);
  const lastPrices = useWorkspaceStore((s) => s.lastPrices);
  const charts = useWorkspaceStore((s) => s.charts);
  const activeChartId = useWorkspaceStore((s) => s.activeChartId);
  const locale = useWorkspaceStore((s) => s.appearance.locale);
  const setActiveSymbol = useWorkspaceStore((s) => s.setActiveSymbol);
  const setSymbolModalOpen = useWorkspaceStore((s) => s.setSymbolModalOpen);
  const isZh = locale === 'zh-CN';
  const activeChart = charts.find((c) => c.id === activeChartId) ?? charts[0];

  return (
    <div className="flex-1 flex flex-col min-h-0">
      <div className="px-2.5 py-1.5 flex items-center justify-between gap-2 shrink-0" style={{ borderBottom: '1px solid var(--tv-border)' }}>
        <span className="text-[11px] font-semibold" style={{ color: 'var(--tv-text-sec)' }}>
          {t(locale, 'right.watchlist')} ({watchlist.length})
        </span>
        <button
          type="button"
          onClick={() => setSymbolModalOpen(true)}
          className="tv-btn h-6 px-2 text-[11px]"
        >
          + {isZh ? '添加' : 'Add'}
        </button>
      </div>
      <div className="flex-1 min-h-0 overflow-y-auto p-1.5 flex flex-col gap-1">
        {watchlist.map((sym) => {
          const ticker = tickers[sym];
          const px = ticker?.lastPrice ?? lastPrices[sym];
          const pct = ticker?.priceChangePercent ?? 0;
          const isUp = pct >= 0;
          const selected = activeChart.symbol === sym;
          return (
            <button
              key={sym}
              type="button"
              onClick={() => {
                skinAudioEngine.play('ui-click');
                setActiveSymbol(sym);
              }}
              className="w-full px-2 py-1.5 rounded flex items-center justify-between gap-2 text-[12px] tabular-nums cursor-pointer border-0 transition-colors hover:bg-[var(--tv-hover)]"
              style={{
                backgroundColor: selected ? 'var(--tv-accent-soft)' : 'transparent',
                color: 'var(--tv-text)',
              }}
            >
              <div className="flex items-center gap-1.5 min-w-0">
                <CoinAvatar symbol={sym} size={18} />
                <span className="font-semibold truncate">{getDisplayTicker(sym)}</span>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <span style={{ fontFamily: 'var(--tv-font-mono)' }}>{formatSymbolPrice(px)}</span>
                <span
                  className="font-semibold min-w-[48px] text-right text-[11px]"
                  style={{ color: ticker ? (isUp ? 'var(--tv-up)' : 'var(--tv-down)') : 'var(--tv-text-sec)' }}
                >
                  {ticker ? `${isUp ? '+' : ''}${pct.toFixed(2)}%` : '—'}
                </span>
              </div>
            </button>
          );
        })}
      </div>
    </div>
  );
}

export function AlertsWidget() {
  const alerts = useWorkspaceStore((s) => s.alerts);
  const locale = useWorkspaceStore((s) => s.appearance.locale);
  const setAlertModalOpen = useWorkspaceStore((s) => s.setAlertModalOpen);
  const toggleAlertRule = useWorkspaceStore((s) => s.toggleAlertRule);
  const removeAlertRule = useWorkspaceStore((s) => s.removeAlertRule);
  const isZh = locale === 'zh-CN';

  return (
    <div className="flex-1 flex flex-col min-h-0 overflow-y-auto p-2.5 gap-2">
      <button
        type="button"
        onClick={() => setAlertModalOpen(true)}
        className="tv-btn w-full h-8 is-active text-[12px] font-semibold shrink-0"
      >
        {t(locale, 'alerts.createBtn')}
      </button>
      {alerts.length === 0 ? (
        <div className="py-6 text-center text-[12px]" style={{ color: 'var(--tv-text-sec)' }}>
          {t(locale, 'alerts.empty')}
        </div>
      ) : (
        <div className="flex flex-col gap-1.5">
          {alerts.map((rule) => (
            <div
              key={rule.id}
              className="px-2.5 py-2 rounded flex items-center justify-between gap-2 text-[12px]"
              style={{ backgroundColor: 'var(--tv-bg)', border: '1px solid var(--tv-border)' }}
            >
              <div className="min-w-0">
                <div className="font-semibold truncate">
                  {getDisplayTicker(rule.symbol)} · {rule.interval}
                </div>
                <div className="text-[11px] tabular-nums truncate" style={{ color: 'var(--tv-text-sec)' }}>
                  {t(locale, `alerts.cond.${rule.condition}`)} {rule.targetValue}
                </div>
              </div>
              <div className="flex items-center gap-1 shrink-0">
                <button
                  type="button"
                  onClick={() => toggleAlertRule(rule.id)}
                  className={`tv-btn h-6 px-2 text-[11px] ${rule.active ? 'is-active' : ''}`}
                >
                  {rule.active ? (isZh ? '启用' : 'ON') : isZh ? '停用' : 'OFF'}
                </button>
                <button
                  type="button"
                  onClick={() => removeAlertRule(rule.id)}
                  title={t(locale, 'common.delete')}
                  className="tv-btn h-6 w-6 !p-0 justify-center"
                >
                  <IconTrash size={13} />
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

export function ObjectsWidget() {
  const charts = useWorkspaceStore((s) => s.charts);
  const activeChartId = useWorkspaceStore((s) => s.activeChartId);
  const drawingsBySymbol = useWorkspaceStore((s) => s.drawingsBySymbol);
  const locale = useWorkspaceStore((s) => s.appearance.locale);
  const toggleIndicatorVisibility = useWorkspaceStore((s) => s.toggleIndicatorVisibility);
  const removeIndicatorFromActive = useWorkspaceStore((s) => s.removeIndicatorFromActive);
  const setDrawingsForSymbol = useWorkspaceStore((s) => s.setDrawingsForSymbol);
  const setSelectedDrawingId = useWorkspaceStore((s) => s.setSelectedDrawingId);

  const activeChart = charts.find((c) => c.id === activeChartId) ?? charts[0];
  const drawings = drawingsBySymbol[activeChart.symbol] ?? [];

  return (
    <div className="flex-1 flex flex-col min-h-0 overflow-y-auto p-2.5 gap-1.5">
      <div className="text-[11px] font-semibold" style={{ color: 'var(--tv-text-sec)' }}>
        {t(locale, 'objects.indicators')} ({activeChart.indicators.length})
      </div>
      {activeChart.indicators.map((ind) => (
        <div
          key={ind.id}
          className="px-2 py-1.5 rounded flex items-center justify-between gap-2 text-[12px]"
          style={{ backgroundColor: 'var(--tv-bg)', border: '1px solid var(--tv-border)' }}
        >
          <span className="truncate">{ind.name}</span>
          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              onClick={() => toggleIndicatorVisibility(ind.id)}
              className="tv-btn h-6 w-6 !p-0 justify-center"
            >
              {ind.visible ? <IconEye size={13} /> : <IconEyeOff size={13} />}
            </button>
            <button
              type="button"
              onClick={() => removeIndicatorFromActive(ind.id)}
              className="tv-btn h-6 w-6 !p-0 justify-center"
            >
              <IconTrash size={13} />
            </button>
          </div>
        </div>
      ))}

      <div className="text-[11px] font-semibold mt-1.5" style={{ color: 'var(--tv-text-sec)' }}>
        {t(locale, 'objects.drawingsOn')} · {getDisplayTicker(activeChart.symbol)} ({drawings.length})
      </div>
      {drawings.length === 0 ? (
        <div className="text-[11.5px] py-2" style={{ color: 'var(--tv-text-sec)' }}>
          {t(locale, 'objects.noDrawings')}
        </div>
      ) : (
        drawings.map((d) => (
          <div
            key={d.id}
            onClick={() => setSelectedDrawingId(d.id)}
            className="px-2 py-1.5 rounded flex items-center justify-between gap-2 text-[12px] cursor-pointer hover:bg-[var(--tv-hover)]"
            style={{ backgroundColor: 'var(--tv-bg)', border: '1px solid var(--tv-border)' }}
          >
            <span className="truncate">{d.text || d.type}</span>
            <div className="flex items-center gap-1 shrink-0" onClick={(e) => e.stopPropagation()}>
              <button
                type="button"
                onClick={() =>
                  setDrawingsForSymbol(
                    activeChart.symbol,
                    drawings.map((item) =>
                      item.id === d.id ? { ...item, visible: !item.visible } : item,
                    ),
                  )
                }
                className="tv-btn h-6 w-6 !p-0 justify-center"
              >
                {d.visible ? <IconEye size={13} /> : <IconEyeOff size={13} />}
              </button>
              <button
                type="button"
                onClick={() =>
                  setDrawingsForSymbol(
                    activeChart.symbol,
                    drawings.filter((item) => item.id !== d.id),
                  )
                }
                className="tv-btn h-6 w-6 !p-0 justify-center"
              >
                <IconTrash size={13} />
              </button>
            </div>
          </div>
        ))
      )}
    </div>
  );
}

function ChartWidget({ chartId }: { chartId?: string }) {
  const charts = useWorkspaceStore((s) => s.charts);
  const activeChartId = useWorkspaceStore((s) => s.activeChartId);
  const target = (chartId ? charts.find((c) => c.id === chartId) : null)
    ?? charts.find((c) => c.id === activeChartId)
    ?? charts[0];
  return (
    <div className="flex-1 w-full h-full min-w-0 min-h-0" data-skin-cursor-zone="chart">
      <ChartView chart={target} isActive={target.id === activeChartId} />
    </div>
  );
}

function SymbolDetailsWidget() {
  const charts = useWorkspaceStore((s) => s.charts);
  const activeChartId = useWorkspaceStore((s) => s.activeChartId);
  const dataSource = useWorkspaceStore((s) => s.dataSource);
  const tickers = useWorkspaceStore((s) => s.tickers);
  const lastPrices = useWorkspaceStore((s) => s.lastPrices);
  const locale = useWorkspaceStore((s) => s.appearance.locale);
  const activeChart = charts.find((c) => c.id === activeChartId) ?? charts[0];

  return (
    <div className="flex-1 min-h-0 overflow-y-auto">
      <SymbolDetailsCard
        symbol={activeChart.symbol}
        dataSource={dataSource}
        ticker={tickers[activeChart.symbol]}
        lastPrice={lastPrices[activeChart.symbol]}
        locale={locale}
      />
    </div>
  );
}

export function renderTradingWidget(
  panel: FreeGridPanelItem,
  isZh: boolean,
): ReactNode {
  void isZh;
  switch (panel.type) {
    case 'chart': {
      const chartId =
        typeof panel.config?.chartId === 'string' ? panel.config.chartId : undefined;
      return <ChartWidget chartId={chartId} />;
    }
    case 'order_entry':
      return (
        <div className="flex-1 flex flex-col min-h-0 h-full overflow-hidden">
          <RightTradingPanel embedded onClose={() => {}} />
        </div>
      );
    case 'positions':
      return (
        <div className="flex-1 flex flex-col min-h-0 h-full overflow-hidden">
          <PositionManagerPanel />
        </div>
      );
    case 'watchlist':
      return <WatchlistWidget />;
    case 'orderflow':
      return <OrderflowPanel />;
    case 'data_window':
      return <DataWindowPanel />;
    case 'alerts':
      return <AlertsWidget />;
    case 'objects':
      return <ObjectsWidget />;
    case 'symbol_details':
      return <SymbolDetailsWidget />;
    case 'quick_trade_pad':
      return <QuickTradePadWidget config={panel.config} />;
    case 'pnl_ticker':
      return <PnlTickerWidget />;
    case 'clock_ping':
      return <ClockPingWidget />;
    case 'custom_image':
      return <CustomImageWidget config={panel.config} />;
    case 'tactical_comms':
      return <TacticalCommsWidget />;
  }
}
