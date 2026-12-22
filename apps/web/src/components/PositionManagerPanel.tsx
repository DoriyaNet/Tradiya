import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type {
  ExchangeAssetBalance,
  ExchangeBrokerId,
  ExchangeClosedPosition,
  ExchangeOrder,
  ExchangePosition,
  ExchangeTrade,
  Locale,
  TradingMarketType,
} from '@tradiya/shared';
import {
  getExchangeBrokerMeta,
  normalizeExchangeSymbol,
} from '@tradiya/exchange-trading';
import { t } from '../i18n/translations';
import { useAnimatedPresence, useRetainedValue } from '../hooks/useAnimatedPresence';
import { paperEngine, useWorkspaceStore } from '../stores/workspaceStore';
import { CoinIcon } from './CoinIcon';
import { CustomSelect } from './CustomSelect';
import { ExchangeIcon } from './ExchangeIcon';
import { IconClose, IconReset, IconShare } from './Icons';
import {
  PositionShareModal,
  type SharePositionCardData,
} from './PositionShareModal';

type ManagerTab = 'positions' | 'closed' | 'orders' | 'balances' | 'history';
type PositionViewMode = 'compact' | 'detailed';

interface AccountMetaTag {
  accountId: string;
  accountLabel: string;
  exchange: ExchangeBrokerId | 'paper';
  testnet: boolean;
  isPaper: boolean;
  confirmOrders: boolean;
}

interface AnnotatedPosition extends AccountMetaTag {
  key: string;
  position: ExchangePosition;
}

interface AnnotatedOrder extends AccountMetaTag {
  key: string;
  order: ExchangeOrder;
}

interface AnnotatedBalance extends AccountMetaTag {
  key: string;
  balance: ExchangeAssetBalance;
}

interface AnnotatedTrade extends AccountMetaTag {
  key: string;
  trade: ExchangeTrade;
}

interface AnnotatedClosedPosition extends AccountMetaTag {
  key: string;
  closed: ExchangeClosedPosition;
}

function fmtDateTime(ts: number, offsetHours: number): string {
  const d = new Date(ts + offsetHours * 3600 * 1000);
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, '0');
  const day = String(d.getUTCDate()).padStart(2, '0');
  const hh = String(d.getUTCHours()).padStart(2, '0');
  const mm = String(d.getUTCMinutes()).padStart(2, '0');
  return `${y}-${m}-${day} ${hh}:${mm}`;
}

function buildShareFromOpen(item: AnnotatedPosition): SharePositionCardData {
  const pos = item.position;
  return {
    symbol: pos.symbol,
    exchange: item.exchange,
    accountLabel: item.accountLabel,
    marketType: pos.marketType,
    side: pos.side,
    leverage: pos.leverage,
    marginMode: pos.marginMode,
    roiPercent: pos.unrealizedPnlPercent,
    pnlAmount: pos.unrealizedPnl,
    entryPrice: pos.entryPrice,
    referencePrice: pos.markPrice,
    isClosed: false,
    timestamp: pos.updatedAt || Date.now(),
    quantity: pos.quantity,
  };
}

function buildShareFromClosed(item: AnnotatedClosedPosition): SharePositionCardData {
  const c = item.closed;
  return {
    symbol: c.symbol,
    exchange: item.exchange,
    accountLabel: item.accountLabel,
    marketType: c.marketType,
    side: c.side,
    leverage: c.leverage,
    marginMode: c.marginMode,
    roiPercent: c.roiPercent,
    pnlAmount: c.realizedPnl,
    entryPrice: c.entryPrice,
    referencePrice: c.closePrice,
    isClosed: true,
    timestamp: c.closedAt || Date.now(),
    quantity: c.quantity,
  };
}

interface ConfirmDialogState {
  title: string;
  desc: string;
  danger?: boolean;
  onConfirm: () => Promise<void>;
}

function fmtPrice(n: number | undefined): string {
  if (n === undefined || !Number.isFinite(n) || n <= 0) return '--';
  if (n >= 1000) return n.toFixed(2);
  if (n >= 1) return n.toFixed(4);
  return n.toFixed(6);
}

function fmtMoney(n: number | undefined, decimals = 2): string {
  if (n === undefined || !Number.isFinite(n)) return '--';
  return n.toLocaleString('en-US', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });
}

function AccountBadgeLine({
  exchange,
  label,
  testnet,
  isPaper,
  locale,
  size = 20,
  textClassName = 'text-[12px] font-medium',
  badgeClassName = 'text-[10.5px] leading-[15px] px-1.5 rounded font-semibold shrink-0',
}: {
  exchange: ExchangeBrokerId | 'paper';
  label: string;
  testnet: boolean;
  isPaper: boolean;
  locale: Locale;
  size?: number;
  textClassName?: string;
  badgeClassName?: string;
}) {
  return (
    <div className="inline-flex items-center gap-1.5 min-w-0">
      <ExchangeIcon exchange={exchange} size={size} />
      <span className={`truncate ${textClassName}`} style={{ color: 'var(--tv-text-sec)' }}>
        {label}
      </span>
      {!isPaper && (
        <span
          className={badgeClassName}
          style={{
            backgroundColor: testnet
              ? 'rgba(41, 98, 255, 0.14)'
              : 'rgba(242, 54, 69, 0.14)',
            color: testnet ? 'var(--tv-accent)' : 'var(--tv-down)',
          }}
        >
          {testnet ? t(locale, 'exchange.testnet') : t(locale, 'exchange.live')}
        </span>
      )}
    </div>
  );
}

function TpSlModal({
  target,
  locale,
  onClose,
  onSave,
}: {
  target: AnnotatedPosition | null;
  locale: Locale;
  onClose: () => void;
  onSave: (item: AnnotatedPosition, tp?: number, sl?: number) => Promise<void>;
}) {
  const open = target !== null;
  const { mounted, exiting } = useAnimatedPresence(open, 150);
  const current = useRetainedValue(target, mounted);
  const [tpText, setTpText] = useState('');
  const [slText, setSlText] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!target) return;
    setTpText(target.position.takeProfit ? String(target.position.takeProfit) : '');
    setSlText(target.position.stopLoss ? String(target.position.stopLoss) : '');
  }, [target]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !saving) onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, saving, onClose]);

  if (!mounted || !current) return null;
  const pos = current.position;

  return (
    <div
      className={`tv-modal-backdrop fixed inset-0 z-[70] flex items-center justify-center p-4 ${
        exiting ? 'tv-animate-backdrop-out' : 'tv-animate-backdrop'
      }`}
      onMouseDown={() => !saving && onClose()}
    >
      <div
        role="dialog"
        aria-modal="true"
        className={`tv-modal-glass w-[390px] max-w-[94vw] overflow-hidden flex flex-col ${
          exiting ? 'tv-animate-modal-out' : 'tv-animate-modal'
        }`}
        onMouseDown={(e) => e.stopPropagation()}
      >
        <div
          className="h-12 px-5 flex items-center justify-between"
          style={{ borderBottom: '1px solid var(--tv-glass-border)' }}
        >
          <span className="font-semibold text-[15px]">
            {t(locale, 'pos.tpSlTitle')} · {pos.symbol}
          </span>
          <button type="button" onClick={onClose} className="tv-modal-close">
            <IconClose size={16} />
          </button>
        </div>

        <div className="p-5 flex flex-col gap-3.5 text-[12.5px] tabular-nums">
          <AccountBadgeLine
            exchange={current.exchange}
            label={current.accountLabel}
            testnet={current.testnet}
            isPaper={current.isPaper}
            locale={locale}
            size={15}
          />
          <div className="flex items-center justify-between" style={{ color: 'var(--tv-text-sec)' }}>
            <span>{t(locale, 'pos.colEntryMark')}</span>
            <span style={{ color: 'var(--tv-text)' }}>
              {fmtPrice(pos.entryPrice)} / {fmtPrice(pos.markPrice)}
            </span>
          </div>

          <label className="flex flex-col gap-1.5">
            <span style={{ color: 'var(--tv-up)' }}>{t(locale, 'paper.tp')}</span>
            <input
              type="text"
              inputMode="decimal"
              value={tpText}
              onChange={(e) => setTpText(e.target.value)}
              placeholder={t(locale, 'paper.optional')}
              className="tv-input tabular-nums"
            />
          </label>

          <label className="flex flex-col gap-1.5">
            <span style={{ color: 'var(--tv-down)' }}>{t(locale, 'paper.sl')}</span>
            <input
              type="text"
              inputMode="decimal"
              value={slText}
              onChange={(e) => setSlText(e.target.value)}
              placeholder={t(locale, 'paper.optional')}
              className="tv-input tabular-nums"
            />
          </label>

          {!current.isPaper && (
            <div className="text-[11px]" style={{ color: 'var(--tv-text-sec)' }}>
              {locale === 'zh-CN'
                ? '留空或填 0 将取消对应方向止盈/止损（视交易所支持而定）。'
                : 'Leave empty or 0 to clear TP/SL where supported by the exchange.'}
            </div>
          )}

          <div className="flex justify-end gap-2 pt-1">
            <button
              type="button"
              disabled={saving}
              onClick={onClose}
              className="tv-btn h-8 px-4 text-[12.5px]"
              style={{ border: '1px solid var(--tv-glass-border)' }}
            >
              {t(locale, 'exchange.cancel')}
            </button>
            <button
              type="button"
              disabled={saving}
              onClick={async () => {
                setSaving(true);
                try {
                  const tp = tpText.trim() ? Number(tpText) : undefined;
                  const sl = slText.trim() ? Number(slText) : undefined;
                  await onSave(current, tp, sl);
                  onClose();
                } finally {
                  setSaving(false);
                }
              }}
              className="h-8 px-4 rounded-md border-0 font-semibold text-[12.5px] text-white cursor-pointer disabled:opacity-50"
              style={{ backgroundColor: 'var(--tv-accent)' }}
            >
              {saving ? '...' : t(locale, 'pos.tpSlSave')}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

function LimitCloseModal({
  target,
  locale,
  onClose,
  onSubmit,
}: {
  target: AnnotatedPosition | null;
  locale: Locale;
  onClose: () => void;
  onSubmit: (item: AnnotatedPosition, price: number, quantity: number) => Promise<void>;
}) {
  const open = target !== null;
  const { mounted, exiting } = useAnimatedPresence(open, 150);
  const current = useRetainedValue(target, mounted);
  const [priceText, setPriceText] = useState('');
  const [qtyText, setQtyText] = useState('');
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!target) return;
    setPriceText(fmtPrice(target.position.markPrice));
    setQtyText(String(target.position.quantity));
  }, [target]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !submitting) onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, submitting, onClose]);

  if (!mounted || !current) return null;
  const pos = current.position;
  const px = Number(priceText) || 0;
  const qty = Number(qtyText) || 0;
  const estPnl =
    px > 0 && qty > 0
      ? (pos.side === 'long' ? px - pos.entryPrice : pos.entryPrice - px) * qty
      : 0;

  return (
    <div
      className={`tv-modal-backdrop fixed inset-0 z-[70] flex items-center justify-center p-4 ${
        exiting ? 'tv-animate-backdrop-out' : 'tv-animate-backdrop'
      }`}
      onMouseDown={() => !submitting && onClose()}
    >
      <div
        role="dialog"
        aria-modal="true"
        className={`tv-modal-glass w-[390px] max-w-[94vw] overflow-hidden flex flex-col ${
          exiting ? 'tv-animate-modal-out' : 'tv-animate-modal'
        }`}
        onMouseDown={(e) => e.stopPropagation()}
      >
        <div
          className="h-12 px-5 flex items-center justify-between"
          style={{ borderBottom: '1px solid var(--tv-glass-border)' }}
        >
          <span className="font-semibold text-[15px]">
            {t(locale, 'pos.limitCloseTitle')} · {pos.symbol}
          </span>
          <button type="button" onClick={onClose} className="tv-modal-close">
            <IconClose size={16} />
          </button>
        </div>

        <div className="p-5 flex flex-col gap-3 text-[12.5px] tabular-nums">
          <AccountBadgeLine
            exchange={current.exchange}
            label={current.accountLabel}
            testnet={current.testnet}
            isPaper={current.isPaper}
            locale={locale}
            size={15}
          />
          <label className="flex flex-col gap-1.5">
            <span style={{ color: 'var(--tv-text-sec)' }}>{t(locale, 'pos.closePrice')}</span>
            <div className="flex items-center gap-2">
              <input
                type="text"
                inputMode="decimal"
                value={priceText}
                onChange={(e) => setPriceText(e.target.value)}
                className="tv-input flex-1 tabular-nums"
              />
              <button
                type="button"
                onClick={() => setPriceText(fmtPrice(pos.markPrice))}
                className="tv-btn h-[34px] px-2.5 text-[11.5px]"
                style={{ color: 'var(--tv-accent)' }}
              >
                {t(locale, 'pos.lastPrice')}
              </button>
            </div>
          </label>

          <label className="flex flex-col gap-1.5">
            <span style={{ color: 'var(--tv-text-sec)' }}>{t(locale, 'pos.closeQty')}</span>
            <input
              type="text"
              inputMode="decimal"
              value={qtyText}
              onChange={(e) => setQtyText(e.target.value)}
              className="tv-input tabular-nums"
            />
          </label>

          <div className="grid grid-cols-4 gap-1.5">
            {[0.25, 0.5, 0.75, 1].map((pct) => (
              <button
                key={pct}
                type="button"
                onClick={() => {
                  const val = pos.quantity * pct;
                  setQtyText(String(Number(val.toFixed(6))));
                }}
                className="tv-btn h-7 text-[11.5px] justify-center"
              >
                {Math.round(pct * 100)}%
              </button>
            ))}
          </div>

          <div
            className="flex items-center justify-between px-3 py-2 rounded-md text-[12px]"
            style={{ backgroundColor: 'var(--tv-glass-subtle)' }}
          >
            <span style={{ color: 'var(--tv-text-sec)' }}>{t(locale, 'pos.estPnl')}</span>
            <span
              className="font-semibold"
              style={{ color: estPnl >= 0 ? 'var(--tv-up)' : 'var(--tv-down)' }}
            >
              {estPnl >= 0 ? '+' : ''}
              {estPnl.toFixed(2)} USDT
            </span>
          </div>

          <div className="flex justify-end gap-2 pt-1">
            <button
              type="button"
              disabled={submitting}
              onClick={onClose}
              className="tv-btn h-8 px-4 text-[12.5px]"
              style={{ border: '1px solid var(--tv-glass-border)' }}
            >
              {t(locale, 'exchange.cancel')}
            </button>
            <button
              type="button"
              disabled={submitting || px <= 0 || qty <= 0}
              onClick={async () => {
                setSubmitting(true);
                try {
                  await onSubmit(current, px, qty);
                  onClose();
                } finally {
                  setSubmitting(false);
                }
              }}
              className="h-8 px-4 rounded-md border-0 font-semibold text-[12.5px] text-white cursor-pointer disabled:opacity-50"
              style={{ backgroundColor: 'var(--tv-accent)' }}
            >
              {submitting ? '...' : t(locale, 'pos.limitClose')}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

function ActionConfirmModal({
  state,
  locale,
  onClose,
}: {
  state: ConfirmDialogState | null;
  locale: Locale;
  onClose: () => void;
}) {
  const open = state !== null;
  const { mounted, exiting } = useAnimatedPresence(open, 140);
  const current = useRetainedValue(state, mounted);
  const [busy, setBusy] = useState(false);

  if (!mounted || !current) return null;

  return (
    <div
      className={`tv-modal-backdrop fixed inset-0 z-[75] flex items-center justify-center p-4 ${
        exiting ? 'tv-animate-backdrop-out' : 'tv-animate-backdrop'
      }`}
      onMouseDown={() => !busy && onClose()}
    >
      <div
        role="dialog"
        aria-modal="true"
        className={`tv-modal-glass w-[390px] max-w-[94vw] overflow-hidden flex flex-col ${
          exiting ? 'tv-animate-modal-out' : 'tv-animate-modal'
        }`}
        onMouseDown={(e) => e.stopPropagation()}
      >
        <div
          className="h-12 px-5 flex items-center justify-between"
          style={{ borderBottom: '1px solid var(--tv-glass-border)' }}
        >
          <span className="font-semibold text-[15px]">{current.title}</span>
          <button type="button" onClick={onClose} className="tv-modal-close">
            <IconClose size={16} />
          </button>
        </div>
        <div className="p-5 flex flex-col gap-4 text-[13px]">
          <p className="m-0 leading-relaxed" style={{ color: 'var(--tv-text-sec)' }}>
            {current.desc}
          </p>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              disabled={busy}
              onClick={onClose}
              className="tv-btn h-8 px-4 text-[12.5px]"
              style={{ border: '1px solid var(--tv-glass-border)' }}
            >
              {t(locale, 'exchange.cancel')}
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={async () => {
                setBusy(true);
                try {
                  await current.onConfirm();
                  onClose();
                } finally {
                  setBusy(false);
                }
              }}
              className="h-8 px-4 rounded-md border-0 font-semibold text-[12.5px] text-white cursor-pointer disabled:opacity-50"
              style={{
                backgroundColor: current.danger ? 'var(--tv-down)' : 'var(--tv-accent)',
              }}
            >
              {busy ? '...' : locale === 'zh-CN' ? '确认' : 'Confirm'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

function DetailedPositionCard({
  item,
  locale,
  onSelectSymbol,
  onEditTpSl,
  onFlashClose,
  onLimitClose,
  onReverse,
  onShare,
}: {
  item: AnnotatedPosition;
  locale: Locale;
  onSelectSymbol: (symbol: string) => void;
  onEditTpSl: (item: AnnotatedPosition) => void;
  onFlashClose: (item: AnnotatedPosition) => void;
  onLimitClose: (item: AnnotatedPosition, price: number, qty: number) => void;
  onReverse: (item: AnnotatedPosition) => void;
  onShare: (item: AnnotatedPosition) => void;
}) {
  const pos = item.position;
  const isLong = pos.side === 'long';
  const sideColor = isLong ? 'var(--tv-up)' : 'var(--tv-down)';
  const [closePrice, setClosePrice] = useState(() => fmtPrice(pos.markPrice));
  const [closeQty, setCloseQty] = useState(() => String(pos.quantity));
  const value = pos.positionValue ?? pos.quantity * (pos.markPrice || pos.entryPrice);
  const im = pos.initialMargin;
  const mm = pos.maintenanceMargin;

  return (
    <div
      className="rounded-lg p-3.5 flex flex-col gap-2.5"
      style={{
        backgroundColor: 'var(--tv-bg)',
        border: '1px solid var(--tv-border)',
        borderLeft: `3.5px solid ${sideColor}`,
      }}
    >
      {/* Top Exchange Icon · Account Name strip */}
      <div className="flex items-center justify-between gap-2 pb-2" style={{ borderBottom: '1px solid var(--tv-border)' }}>
        <AccountBadgeLine
          exchange={item.exchange}
          label={item.accountLabel}
          testnet={item.testnet}
          isPaper={item.isPaper}
          locale={locale}
          size={22}
          textClassName="text-[12.5px] font-semibold"
        />
        <span
          className="text-[11px] font-medium px-1.5 py-0.5 rounded uppercase"
          style={{ backgroundColor: 'var(--tv-hover)', color: 'var(--tv-text-sec)' }}
        >
          {pos.marketType === 'futures' ? (locale === 'zh-CN' ? '永续合约' : 'Perp') : (locale === 'zh-CN' ? '现货' : 'Spot')}
        </span>
      </div>

      {/* Card Header */}
      <div className="flex items-center justify-between gap-2">
        <button
          type="button"
          onClick={() => onSelectSymbol(pos.symbol)}
          className="flex items-center gap-2 bg-transparent border-0 p-0 cursor-pointer"
          style={{ color: 'var(--tv-text)' }}
        >
          <CoinIcon symbol={pos.symbol} size={28} />
          <span className="font-bold text-[15.5px]">{pos.symbol}</span>
          <span
            className="text-[11.5px] font-medium px-1.5 py-0.5 rounded"
            style={{ backgroundColor: 'var(--tv-hover)', color: 'var(--tv-text-sec)' }}
          >
            {pos.marginMode === 'isolated'
              ? t(locale, 'exchange.marginIsolated')
              : t(locale, 'exchange.marginCross')}
          </span>
          <span
            className="text-[11.5px] font-semibold px-1.5 py-0.5 rounded"
            style={{
              backgroundColor: isLong ? 'rgba(8, 153, 129, 0.14)' : 'rgba(242, 54, 69, 0.14)',
              color: sideColor,
            }}
          >
            {isLong ? t(locale, 'pos.longBadge') : t(locale, 'pos.shortBadge')}
            {pos.leverage ? ` ${pos.leverage}x` : ''}
          </span>
        </button>

        <div className="flex items-center gap-2 shrink-0">
          <div
            className="text-[14.5px] font-bold tabular-nums"
            style={{ color: pos.unrealizedPnl >= 0 ? 'var(--tv-up)' : 'var(--tv-down)' }}
          >
            {pos.unrealizedPnl >= 0 ? '+' : ''}
            {pos.unrealizedPnl.toFixed(2)} USDT ({pos.unrealizedPnlPercent >= 0 ? '+' : ''}
            {pos.unrealizedPnlPercent.toFixed(2)}%)
          </div>
          <button
            type="button"
            onClick={() => onShare(item)}
            title={t(locale, 'pos.shareBtn')}
            aria-label={t(locale, 'pos.shareBtn')}
            className="tv-btn h-7 w-7 !p-0 justify-center"
            style={{ border: '1px solid var(--tv-border)' }}
          >
            <IconShare size={14} />
          </button>
        </div>
      </div>

      {/* Metrics Grid (full 4×2) */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-x-5 gap-y-2.5 tabular-nums">
        <MetricCell label={t(locale, 'paper.colQty')}>
          <span style={{ color: sideColor }}>
            {isLong ? '' : '-'}
            {pos.quantity}
          </span>
        </MetricCell>
        <MetricCell label={t(locale, 'pos.colValue')}>
          {fmtMoney(value)} USDT
        </MetricCell>
        <MetricCell label={t(locale, 'paper.colEntry')}>{fmtPrice(pos.entryPrice)}</MetricCell>
        <MetricCell label={t(locale, 'pos.colMarginIm')}>
          {im !== undefined ? `${fmtMoney(im)} USDT` : '--'}
          {mm !== undefined && (
            <span className="text-[12px] font-medium" style={{ color: 'var(--tv-text-sec)' }}>
              {' '}/ MM {fmtMoney(mm)}
            </span>
          )}
        </MetricCell>
        <MetricCell label={t(locale, 'paper.colMark')}>{fmtPrice(pos.markPrice)}</MetricCell>
        <MetricCell label={t(locale, 'exchange.colLiq')}>
          <span style={{ color: '#F59E0B' }}>{fmtPrice(pos.liquidationPrice)}</span>
        </MetricCell>
        <MetricCell label={t(locale, 'pos.colRealized')}>
          <span
            style={{
              color:
                pos.realizedPnl === undefined
                  ? 'var(--tv-text-sec)'
                  : pos.realizedPnl >= 0
                    ? 'var(--tv-up)'
                    : 'var(--tv-down)',
            }}
          >
            {pos.realizedPnl !== undefined
              ? `${pos.realizedPnl >= 0 ? '+' : ''}${pos.realizedPnl.toFixed(2)} USDT`
              : '--'}
          </span>
        </MetricCell>
        <MetricCell label={t(locale, 'pos.colTpSl')}>
          <button
            type="button"
            onClick={() => onEditTpSl(item)}
            className="bg-transparent border-0 p-0 cursor-pointer text-[13.5px] font-semibold tabular-nums hover:underline"
            style={{ color: pos.takeProfit || pos.stopLoss ? 'var(--tv-text)' : 'var(--tv-accent)' }}
          >
            {pos.takeProfit || pos.stopLoss ? (
              <>
                <span style={{ color: 'var(--tv-up)' }}>
                  {pos.takeProfit ? fmtPrice(pos.takeProfit) : '--'}
                </span>
                {' / '}
                <span style={{ color: 'var(--tv-down)' }}>
                  {pos.stopLoss ? fmtPrice(pos.stopLoss) : '--'}
                </span>
              </>
            ) : (
              `+ ${t(locale, 'pos.addTpSl')}`
            )}
          </button>
        </MetricCell>
      </div>

      {/* Inline Action Bar */}
      <div
        className="pt-2.5 flex flex-wrap items-center justify-between gap-2"
        style={{ borderTop: '1px solid var(--tv-border)' }}
      >
        <div className="flex flex-wrap items-center gap-2">
          <div
            className="h-8 px-2.5 rounded-md flex items-center gap-1.5 text-[12.5px]"
            style={{ backgroundColor: 'var(--tv-surface)', border: '1px solid var(--tv-border)' }}
          >
            <span style={{ color: 'var(--tv-text-sec)' }}>{t(locale, 'pos.closePrice')}</span>
            <input
              type="text"
              inputMode="decimal"
              value={closePrice}
              onChange={(e) => setClosePrice(e.target.value)}
              className="w-24 bg-transparent border-0 outline-none text-right tabular-nums text-[12.5px] font-medium"
              style={{ color: 'var(--tv-text)' }}
            />
            <button
              type="button"
              onClick={() => setClosePrice(fmtPrice(pos.markPrice))}
              className="text-[11.5px] bg-transparent border-0 p-0 cursor-pointer font-medium"
              style={{ color: 'var(--tv-accent)' }}
            >
              {t(locale, 'pos.lastPrice')}
            </button>
          </div>

          <div
            className="h-8 px-2.5 rounded-md flex items-center gap-1.5 text-[12.5px]"
            style={{ backgroundColor: 'var(--tv-surface)', border: '1px solid var(--tv-border)' }}
          >
            <span style={{ color: 'var(--tv-text-sec)' }}>{t(locale, 'pos.closeQty')}</span>
            <input
              type="text"
              inputMode="decimal"
              value={closeQty}
              onChange={(e) => setCloseQty(e.target.value)}
              className="w-20 bg-transparent border-0 outline-none text-right tabular-nums text-[12.5px] font-medium"
              style={{ color: 'var(--tv-text)' }}
            />
            <button
              type="button"
              onClick={() => setCloseQty(String(Number((pos.quantity * 0.5).toFixed(6))))}
              className="text-[11px] px-1.5 py-0.5 rounded border-0 cursor-pointer"
              style={{ backgroundColor: 'var(--tv-hover)', color: 'var(--tv-text-sec)' }}
            >
              50%
            </button>
            <button
              type="button"
              onClick={() => setCloseQty(String(pos.quantity))}
              className="text-[11px] px-1.5 py-0.5 rounded border-0 cursor-pointer"
              style={{ backgroundColor: 'var(--tv-hover)', color: 'var(--tv-text-sec)' }}
            >
              100%
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => {
              const p = Number(closePrice);
              const q = Number(closeQty);
              if (p > 0 && q > 0) onLimitClose(item, p, q);
            }}
            className="h-8 px-3 rounded-md border-0 font-semibold text-[12.5px] cursor-pointer"
            style={{ backgroundColor: 'var(--tv-text)', color: 'var(--tv-bg)' }}
          >
            {t(locale, 'pos.limitClose')}
          </button>
          <button
            type="button"
            onClick={() => onFlashClose(item)}
            className="tv-btn h-8 px-3 text-[12.5px] font-medium"
            style={{
              border: '1px solid rgba(242, 54, 69, 0.35)',
              color: 'var(--tv-down)',
            }}
          >
            {t(locale, 'pos.flashClose')}
          </button>
          <button
            type="button"
            onClick={() => onReverse(item)}
            className="tv-btn h-8 px-3 text-[12.5px] font-medium"
            style={{ border: '1px solid var(--tv-border)' }}
          >
            {t(locale, 'pos.reverse')}
          </button>
          <button
            type="button"
            onClick={() => onEditTpSl(item)}
            className="tv-btn h-8 px-3 text-[12.5px] font-medium"
            style={{ border: '1px solid var(--tv-border)' }}
          >
            {t(locale, 'pos.colTpSl')}
          </button>
        </div>
      </div>
    </div>
  );
}

function MetricCell({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-0.5 min-w-0">
      <span className="text-[11.5px]" style={{ color: 'var(--tv-text-sec)' }}>
        {label}
      </span>
      <span className="text-[13.5px] font-semibold truncate">{children}</span>
    </div>
  );
}

export function PositionManagerPanel({
  onNaturalHeightChange,
}: {
  onNaturalHeightChange?: (height: number) => void;
} = {}) {
  const activeChartId = useWorkspaceStore((s) => s.activeChartId);
  const charts = useWorkspaceStore((s) => s.charts);
  const lastPrices = useWorkspaceStore((s) => s.lastPrices);
  const paperAccount = useWorkspaceStore((s) => s.paperAccount);
  const exchangeAccounts = useWorkspaceStore((s) => s.exchangeAccounts);
  const activeTradingMarketType = useWorkspaceStore((s) => s.activeTradingMarketType);
  const exchangeSnapshots = useWorkspaceStore((s) => s.exchangeSnapshots);
  const exchangeSyncing = useWorkspaceStore((s) => s.exchangeSyncing);
  const locale = useWorkspaceStore((s) => s.appearance.locale);
  const timezoneOffsetHours = useWorkspaceStore((s) => s.appearance.timezoneOffsetHours ?? 8);

  const setActiveSymbol = useWorkspaceStore((s) => s.setActiveSymbol);
  const setBottomTab = useWorkspaceStore((s) => s.setBottomTab);
  const setExchangeModalOpen = useWorkspaceStore((s) => s.setExchangeModalOpen);
  const setActiveTradingAccountId = useWorkspaceStore((s) => s.setActiveTradingAccountId);
  const setActiveTradingMarketType = useWorkspaceStore((s) => s.setActiveTradingMarketType);
  const refreshActiveExchangeSnapshot = useWorkspaceStore((s) => s.refreshActiveExchangeSnapshot);
  const refreshAllExchangeSnapshots = useWorkspaceStore((s) => s.refreshAllExchangeSnapshots);
  const cancelExchangeOrder = useWorkspaceStore((s) => s.cancelExchangeOrder);
  const cancelAllExchangeOrders = useWorkspaceStore((s) => s.cancelAllExchangeOrders);
  const closeExchangePosition = useWorkspaceStore((s) => s.closeExchangePosition);
  const closeAllExchangePositions = useWorkspaceStore((s) => s.closeAllExchangePositions);
  const reverseExchangePosition = useWorkspaceStore((s) => s.reverseExchangePosition);
  const setExchangePositionTpSl = useWorkspaceStore((s) => s.setExchangePositionTpSl);
  const openSettingsAtTab = useWorkspaceStore((s) => s.openSettingsAtTab);
  const syncPaperAccount = useWorkspaceStore((s) => s.syncPaperAccount);
  const pushToast = useWorkspaceStore((s) => s.pushToast);

  const activeChart = charts.find((c) => c.id === activeChartId) ?? charts[0];
  const [tab, setTab] = useState<ManagerTab>('positions');
  const [viewMode, setViewMode] = useState<PositionViewMode>('compact');
  const [accountFilter, setAccountFilter] = useState<string>('all');
  const [onlyCurrent, setOnlyCurrent] = useState(false);
  const [tpSlTarget, setTpSlTarget] = useState<AnnotatedPosition | null>(null);
  const [limitCloseTarget, setLimitCloseTarget] = useState<AnnotatedPosition | null>(null);
  const [confirmState, setConfirmState] = useState<ConfirmDialogState | null>(null);
  const [shareTarget, setShareTarget] = useState<SharePositionCardData | null>(null);

  const headerRef = useRef<HTMLDivElement>(null);
  const toolbarRef = useRef<HTMLDivElement>(null);
  const errorRef = useRef<HTMLDivElement>(null);
  const contentInnerRef = useRef<HTMLDivElement>(null);
  const lastReportedHeightRef = useRef<number>(0);

  // If filtered account was deleted, fall back to 'all'
  useEffect(() => {
    if (
      accountFilter !== 'all' &&
      accountFilter !== 'paper' &&
      !exchangeAccounts.some((a) => a.id === accountFilter)
    ) {
      setAccountFilter('all');
    }
  }, [accountFilter, exchangeAccounts]);

  const selectedExchangeAccount =
    accountFilter !== 'all' && accountFilter !== 'paper'
      ? exchangeAccounts.find((a) => a.id === accountFilter) ?? null
      : null;

  // Poll snapshots (all accounts or selected exchange)
  useEffect(() => {
    if (exchangeAccounts.length === 0 || accountFilter === 'paper') return;
    let deferTimer: number | undefined;
    const runRefresh = (force = false) => {
      if (accountFilter === 'all') {
        void refreshAllExchangeSnapshots(force);
      } else {
        void refreshActiveExchangeSnapshot(accountFilter);
      }
    };

    const hasAnyCache =
      accountFilter === 'all'
        ? exchangeAccounts.some((a) => Boolean(useWorkspaceStore.getState().exchangeSnapshots[a.id]))
        : Boolean(useWorkspaceStore.getState().exchangeSnapshots[accountFilter]);

    if (!hasAnyCache) {
      runRefresh(false);
    } else {
      deferTimer = window.setTimeout(() => runRefresh(false), 300);
    }

    const timer = window.setInterval(() => runRefresh(false), 8000);
    return () => {
      if (deferTimer !== undefined) window.clearTimeout(deferTimer);
      window.clearInterval(timer);
    };
  }, [
    accountFilter,
    exchangeAccounts,
    activeTradingMarketType,
    refreshActiveExchangeSnapshot,
    refreshAllExchangeSnapshots,
  ]);

  const paperLabel = t(locale, 'exchange.paperAccount');

  // Unified multi-account positions
  const allPositions: AnnotatedPosition[] = useMemo(() => {
    const list: AnnotatedPosition[] = [];
    if (accountFilter === 'all' || accountFilter !== 'paper') {
      const targetAccounts =
        accountFilter === 'all'
          ? exchangeAccounts
          : exchangeAccounts.filter((a) => a.id === accountFilter);
      for (const acc of targetAccounts) {
        const snap = exchangeSnapshots[acc.id];
        if (!snap) continue;
        const meta = getExchangeBrokerMeta(acc.exchange);
        for (const p of snap.positions) {
          list.push({
            key: `${acc.id}:${p.id}`,
            accountId: acc.id,
            accountLabel: `${meta.name} · ${acc.label}`,
            exchange: acc.exchange,
            testnet: acc.testnet,
            isPaper: false,
            confirmOrders: acc.confirmOrders !== false,
            position: p,
          });
        }
      }
    }
    if (accountFilter === 'paper' || accountFilter === 'all') {
      for (const p of Object.values(paperAccount.positions)) {
        list.push({
          key: `paper:${p.symbol}_${p.side}`,
          accountId: 'paper',
          accountLabel: paperLabel,
          exchange: 'paper',
          testnet: true,
          isPaper: true,
          confirmOrders: false,
          position: {
            id: `${p.symbol}_${p.side}`,
            symbol: p.symbol,
            exchangeSymbol: p.symbol,
            marketType: 'futures',
            side: p.side,
            quantity: p.quantity,
            entryPrice: p.entryPrice,
            markPrice: p.markPrice,
            unrealizedPnl: p.unrealizedPnl,
            unrealizedPnlPercent: p.unrealizedPnlPercent,
            positionValue: p.quantity * p.markPrice,
            takeProfit: p.takeProfit,
            stopLoss: p.stopLoss,
            updatedAt: p.updatedAt,
          },
        });
      }
    }
    return list;
  }, [accountFilter, exchangeAccounts, exchangeSnapshots, paperAccount.positions, paperLabel]);

  const visiblePositions = useMemo(
    () =>
      onlyCurrent
        ? allPositions.filter(
            (item) =>
              normalizeExchangeSymbol(item.position.symbol) ===
              normalizeExchangeSymbol(activeChart.symbol),
          )
        : allPositions,
    [onlyCurrent, allPositions, activeChart.symbol],
  );

  const totalUnrealizedPnl = useMemo(
    () => visiblePositions.reduce((acc, item) => acc + item.position.unrealizedPnl, 0),
    [visiblePositions],
  );

  // Unified multi-account orders
  const allOrders: AnnotatedOrder[] = useMemo(() => {
    const list: AnnotatedOrder[] = [];
    if (accountFilter !== 'paper') {
      const targetAccounts =
        accountFilter === 'all'
          ? exchangeAccounts
          : exchangeAccounts.filter((a) => a.id === accountFilter);
      for (const acc of targetAccounts) {
        const snap = exchangeSnapshots[acc.id];
        if (!snap) continue;
        const meta = getExchangeBrokerMeta(acc.exchange);
        for (const o of snap.openOrders) {
          list.push({
            key: `${acc.id}:${o.id}`,
            accountId: acc.id,
            accountLabel: `${meta.name} · ${acc.label}`,
            exchange: acc.exchange,
            testnet: acc.testnet,
            isPaper: false,
            confirmOrders: acc.confirmOrders !== false,
            order: o,
          });
        }
      }
    }
    if (accountFilter === 'paper' || accountFilter === 'all') {
      for (const o of paperAccount.orders) {
        if (o.status !== 'open') continue;
        list.push({
          key: `paper:${o.id}`,
          accountId: 'paper',
          accountLabel: paperLabel,
          exchange: 'paper',
          testnet: true,
          isPaper: true,
          confirmOrders: false,
          order: {
            id: o.id,
            symbol: o.symbol,
            exchangeSymbol: o.symbol,
            marketType: 'futures',
            side: o.side,
            type: o.type,
            quantity: o.quantity,
            filledQuantity: 0,
            price: o.price,
            stopPrice: o.stopPrice,
            status: 'open',
            createdAt: o.createdAt,
            updatedAt: o.updatedAt,
          },
        });
      }
    }
    return list;
  }, [accountFilter, exchangeAccounts, exchangeSnapshots, paperAccount.orders, paperLabel]);

  // Unified multi-account balances
  const allBalances: AnnotatedBalance[] = useMemo(() => {
    const list: AnnotatedBalance[] = [];
    if (accountFilter !== 'paper') {
      const targetAccounts =
        accountFilter === 'all'
          ? exchangeAccounts
          : exchangeAccounts.filter((a) => a.id === accountFilter);
      for (const acc of targetAccounts) {
        const snap = exchangeSnapshots[acc.id];
        if (!snap) continue;
        const meta = getExchangeBrokerMeta(acc.exchange);
        for (const b of snap.balances) {
          list.push({
            key: `${acc.id}:${b.asset}`,
            accountId: acc.id,
            accountLabel: `${meta.name} · ${acc.label}`,
            exchange: acc.exchange,
            testnet: acc.testnet,
            isPaper: false,
            confirmOrders: acc.confirmOrders !== false,
            balance: b,
          });
        }
      }
    }
    return list;
  }, [accountFilter, exchangeAccounts, exchangeSnapshots]);

  // Unified multi-account trades
  const allTrades: AnnotatedTrade[] = useMemo(() => {
    const list: AnnotatedTrade[] = [];
    if (accountFilter !== 'paper') {
      const targetAccounts =
        accountFilter === 'all'
          ? exchangeAccounts
          : exchangeAccounts.filter((a) => a.id === accountFilter);
      for (const acc of targetAccounts) {
        const snap = exchangeSnapshots[acc.id];
        if (!snap) continue;
        const meta = getExchangeBrokerMeta(acc.exchange);
        for (const tr of snap.recentTrades) {
          list.push({
            key: `${acc.id}:${tr.id}`,
            accountId: acc.id,
            accountLabel: `${meta.name} · ${acc.label}`,
            exchange: acc.exchange,
            testnet: acc.testnet,
            isPaper: false,
            confirmOrders: acc.confirmOrders !== false,
            trade: tr,
          });
        }
      }
    }
    if (accountFilter === 'paper' || accountFilter === 'all') {
      for (const tr of paperAccount.trades) {
        list.push({
          key: `paper:${tr.id}`,
          accountId: 'paper',
          accountLabel: paperLabel,
          exchange: 'paper',
          testnet: true,
          isPaper: true,
          confirmOrders: false,
          trade: {
            id: tr.id,
            orderId: tr.orderId,
            symbol: tr.symbol,
            side: tr.side,
            quantity: tr.quantity,
            price: tr.price,
            fee: tr.fee,
            realizedPnl: tr.realizedPnl,
            timestamp: tr.timestamp,
          },
        });
      }
    }
    return list.sort((a, b) => b.trade.timestamp - a.trade.timestamp).slice(0, 80);
  }, [accountFilter, exchangeAccounts, exchangeSnapshots, paperAccount.trades, paperLabel]);

  // Unified multi-account historical closed positions
  const allClosedPositions: AnnotatedClosedPosition[] = useMemo(() => {
    const list: AnnotatedClosedPosition[] = [];
    if (accountFilter !== 'paper') {
      const targetAccounts =
        accountFilter === 'all'
          ? exchangeAccounts
          : exchangeAccounts.filter((a) => a.id === accountFilter);
      for (const acc of targetAccounts) {
        const snap = exchangeSnapshots[acc.id];
        if (!snap?.closedPositions?.length) continue;
        const meta = getExchangeBrokerMeta(acc.exchange);
        for (const cp of snap.closedPositions) {
          list.push({
            key: `${acc.id}:closed:${cp.id}`,
            accountId: acc.id,
            accountLabel: `${meta.name} · ${acc.label}`,
            exchange: acc.exchange,
            testnet: acc.testnet,
            isPaper: false,
            confirmOrders: acc.confirmOrders !== false,
            closed: cp,
          });
        }
      }
    }
    if (accountFilter === 'paper' || accountFilter === 'all') {
      for (const tr of paperAccount.trades) {
        if (tr.realizedPnl === undefined || tr.realizedPnl === 0) continue;
        const closedSide: 'long' | 'short' = tr.side === 'sell' ? 'long' : 'short';
        const closePrice = tr.price;
        const entryPrice =
          tr.quantity > 0
            ? Math.max(
                0,
                closedSide === 'long'
                  ? closePrice - tr.realizedPnl / tr.quantity
                  : closePrice + tr.realizedPnl / tr.quantity,
              )
            : 0;
        const roiPercent =
          entryPrice > 0
            ? ((closedSide === 'long' ? closePrice - entryPrice : entryPrice - closePrice) /
                entryPrice) *
              100
            : 0;
        list.push({
          key: `paper:closed:${tr.id}`,
          accountId: 'paper',
          accountLabel: paperLabel,
          exchange: 'paper',
          testnet: true,
          isPaper: true,
          confirmOrders: false,
          closed: {
            id: tr.id,
            symbol: tr.symbol,
            exchangeSymbol: tr.symbol,
            marketType: 'futures',
            side: closedSide,
            quantity: tr.quantity,
            entryPrice,
            closePrice,
            realizedPnl: tr.realizedPnl,
            roiPercent,
            fee: tr.fee,
            closedAt: tr.timestamp,
          },
        });
      }
    }
    return list.sort((a, b) => b.closed.closedAt - a.closed.closedAt).slice(0, 100);
  }, [accountFilter, exchangeAccounts, exchangeSnapshots, paperAccount.trades, paperLabel]);

  const visibleClosedPositions = useMemo(
    () =>
      onlyCurrent
        ? allClosedPositions.filter(
            (item) =>
              normalizeExchangeSymbol(item.closed.symbol) ===
              normalizeExchangeSymbol(activeChart.symbol),
          )
        : allClosedPositions,
    [onlyCurrent, allClosedPositions, activeChart.symbol],
  );

  const closedStats = useMemo(() => {
    let winCount = 0;
    let lossCount = 0;
    let totalPnl = 0;
    for (const item of visibleClosedPositions) {
      const pnl = item.closed.realizedPnl;
      totalPnl += pnl;
      if (pnl > 0) winCount++;
      else if (pnl < 0) lossCount++;
    }
    const totalCount = visibleClosedPositions.length;
    const winRate = totalCount > 0 ? (winCount / totalCount) * 100 : 0;
    return { totalCount, winCount, lossCount, winRate, totalPnl };
  }, [visibleClosedPositions]);

  const activeErrorMessage = useMemo(() => {
    if (accountFilter === 'paper') return null;
    const targets =
      accountFilter === 'all'
        ? exchangeAccounts
        : exchangeAccounts.filter((a) => a.id === accountFilter);
    for (const acc of targets) {
      const err = exchangeSnapshots[acc.id]?.error;
      if (err) {
        return `${getExchangeBrokerMeta(acc.exchange).name} · ${acc.label}: ${err}`;
      }
    }
    return null;
  }, [accountFilter, exchangeAccounts, exchangeSnapshots]);

  const accountOptions = useMemo(
    () => [
      { value: 'all', label: t(locale, 'pos.allAccounts') },
      ...exchangeAccounts.map((a) => ({
        value: a.id,
        label: `${getExchangeBrokerMeta(a.exchange).name} · ${a.label}${
          a.testnet ? ` (${t(locale, 'exchange.testnet')})` : ''
        }`,
      })),
      { value: 'paper', label: paperLabel },
    ],
    [exchangeAccounts, locale, paperLabel],
  );

  const showBalancesTab = accountFilter !== 'paper' && exchangeAccounts.length > 0;

  const measureNaturalHeight = useCallback(() => {
    if (!onNaturalHeightChange) return;
    const hHeader = headerRef.current?.offsetHeight ?? 40;
    const hToolbar = toolbarRef.current?.offsetHeight ?? 38;
    const hError = errorRef.current?.offsetHeight ?? 0;
    // Scroll container padding: pt-0 (0px) + pb-2.5 (10px) = 10px
    const hContent = (contentInnerRef.current?.scrollHeight ?? 0) + 10;
    const maxAllowed =
      typeof window !== 'undefined'
        ? Math.min(640, Math.floor(window.innerHeight * 0.64))
        : 580;
    const clamped = Math.max(
      142,
      Math.min(maxAllowed, Math.ceil(hHeader + hToolbar + hError + hContent + 4)),
    );
    if (Math.abs(clamped - lastReportedHeightRef.current) >= 2) {
      lastReportedHeightRef.current = clamped;
      onNaturalHeightChange(clamped);
    }
  }, [onNaturalHeightChange]);

  useLayoutEffect(() => {
    measureNaturalHeight();
  }, [
    measureNaturalHeight,
    tab,
    viewMode,
    accountFilter,
    onlyCurrent,
    visiblePositions.length,
    visibleClosedPositions.length,
    allOrders.length,
    allBalances.length,
    allTrades.length,
    activeErrorMessage,
  ]);

  useEffect(() => {
    if (!onNaturalHeightChange || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(() => measureNaturalHeight());
    if (headerRef.current) ro.observe(headerRef.current);
    if (toolbarRef.current) ro.observe(toolbarRef.current);
    if (errorRef.current) ro.observe(errorRef.current);
    if (contentInnerRef.current) ro.observe(contentInnerRef.current);
    window.addEventListener('resize', measureNaturalHeight);
    return () => {
      ro.disconnect();
      window.removeEventListener('resize', measureNaturalHeight);
    };
  }, [onNaturalHeightChange, measureNaturalHeight, activeErrorMessage]);

  const handleFlashClose = (item: AnnotatedPosition) => {
    const pos = item.position;
    if (item.isPaper) {
      paperEngine.closePosition(pos.symbol, lastPrices[pos.symbol] ?? pos.markPrice);
      syncPaperAccount();
      pushToast(t(locale, 'paper.closePos'), `${pos.symbol} (${pos.quantity})`, 'trade');
      return;
    }
    const doClose = async () => {
      try {
        await closeExchangePosition(pos, { type: 'market', accountId: item.accountId });
        pushToast(
          t(locale, 'exchange.closeSubmitted'),
          `${item.accountLabel} · ${pos.symbol} (${pos.quantity})`,
          'trade',
        );
      } catch (err) {
        pushToast(
          t(locale, 'exchange.orderFailed'),
          err instanceof Error ? err.message : String(err),
          'alert',
        );
      }
    };
    if (item.confirmOrders) {
      setConfirmState({
        title: `${t(locale, 'pos.confirmMarketCloseTitle')} · ${pos.symbol}`,
        desc: `${item.accountLabel} — ${t(locale, 'pos.confirmMarketCloseDesc')}`,
        danger: true,
        onConfirm: doClose,
      });
    } else {
      void doClose();
    }
  };

  const handleLimitClose = async (
    item: AnnotatedPosition,
    price: number,
    quantity: number,
  ) => {
    const pos = item.position;
    if (item.isPaper) {
      paperEngine.placeOrder(
        {
          symbol: pos.symbol,
          side: pos.side === 'long' ? 'sell' : 'buy',
          type: 'limit',
          quantity,
          price,
        },
        lastPrices[pos.symbol] ?? pos.markPrice,
      );
      syncPaperAccount();
      pushToast(t(locale, 'pos.limitClose'), `${pos.symbol} ${quantity} @ ${price}`, 'trade');
      return;
    }
    try {
      await closeExchangePosition(pos, {
        type: 'limit',
        price,
        quantity,
        accountId: item.accountId,
      });
      pushToast(
        t(locale, 'exchange.orderSubmitted'),
        `${item.accountLabel} · ${t(locale, 'pos.limitClose')} ${pos.symbol} ${quantity} @ ${price}`,
        'trade',
      );
    } catch (err) {
      pushToast(
        t(locale, 'exchange.orderFailed'),
        err instanceof Error ? err.message : String(err),
        'alert',
      );
    }
  };

  const handleReverse = (item: AnnotatedPosition) => {
    const pos = item.position;
    const doReverse = async () => {
      if (item.isPaper) {
        const px = lastPrices[pos.symbol] ?? pos.markPrice;
        paperEngine.closePosition(pos.symbol, px);
        paperEngine.placeOrder(
          {
            symbol: pos.symbol,
            side: pos.side === 'long' ? 'sell' : 'buy',
            type: 'market',
            quantity: pos.quantity,
          },
          px,
        );
        syncPaperAccount();
        pushToast(t(locale, 'pos.reverseSubmitted'), pos.symbol, 'trade');
        return;
      }
      try {
        await reverseExchangePosition(pos, item.accountId);
        pushToast(
          t(locale, 'pos.reverseSubmitted'),
          `${item.accountLabel} · ${pos.symbol}`,
          'trade',
        );
      } catch (err) {
        pushToast(
          t(locale, 'exchange.orderFailed'),
          err instanceof Error ? err.message : String(err),
          'alert',
        );
      }
    };
    setConfirmState({
      title: `${t(locale, 'pos.confirmReverseTitle')} · ${pos.symbol}`,
      desc: `${item.accountLabel} — ${t(locale, 'pos.confirmReverseDesc')}`,
      onConfirm: doReverse,
    });
  };

  const handleCloseAll = () => {
    if (allPositions.length === 0) return;
    setConfirmState({
      title: t(locale, 'pos.confirmCloseAllTitle'),
      desc: t(locale, 'pos.confirmCloseAllDesc'),
      danger: true,
      onConfirm: async () => {
        const paperItems = allPositions.filter((i) => i.isPaper);
        if (paperItems.length > 0) {
          for (const item of paperItems) {
            paperEngine.closePosition(
              item.position.symbol,
              lastPrices[item.position.symbol] ?? item.position.markPrice,
            );
          }
          syncPaperAccount();
        }
        if (allPositions.some((i) => !i.isPaper)) {
          try {
            await closeAllExchangePositions(
              accountFilter === 'all' ? 'all' : accountFilter,
            );
          } catch (err) {
            pushToast(
              t(locale, 'exchange.orderFailed'),
              err instanceof Error ? err.message : String(err),
              'alert',
            );
            return;
          }
        }
        pushToast(t(locale, 'pos.closeAllSubmitted'), `${allPositions.length}`, 'trade');
      },
    });
  };

  const handleSaveTpSl = async (
    item: AnnotatedPosition,
    tp?: number,
    sl?: number,
  ) => {
    if (item.isPaper) {
      paperEngine.modifyPositionTpSl(item.position.symbol, tp, sl);
      syncPaperAccount();
      pushToast(t(locale, 'pos.tpSlUpdated'), item.position.symbol, 'info');
      return;
    }
    try {
      await setExchangePositionTpSl(item.position, {
        takeProfit: tp,
        stopLoss: sl,
        accountId: item.accountId,
      });
      pushToast(
        t(locale, 'pos.tpSlUpdated'),
        `${item.accountLabel} · ${item.position.symbol}`,
        'info',
      );
    } catch (err) {
      pushToast(
        t(locale, 'exchange.orderFailed'),
        err instanceof Error ? err.message : String(err),
        'alert',
      );
    }
  };

  return (
    <div className="flex-1 flex flex-col min-h-0">
      {/* Row 1: Top Tabs Bar + Close Button */}
      <div
        ref={headerRef}
        className="h-10 px-3.5 flex items-center justify-between shrink-0 gap-3 overflow-x-auto no-scrollbar"
        style={{ borderBottom: '1px solid var(--tv-border)' }}
      >
        <div className="flex items-center gap-5 h-full shrink-0">
          {(
            [
              { id: 'positions', label: `${t(locale, 'pos.tabPositions')} (${allPositions.length})` },
              { id: 'closed', label: `${t(locale, 'pos.tabClosedPositions')} (${allClosedPositions.length})` },
              { id: 'orders', label: `${t(locale, 'pos.tabOrders')} (${allOrders.length})` },
              ...(showBalancesTab
                ? [{ id: 'balances' as const, label: `${t(locale, 'pos.tabBalances')} (${allBalances.length})` }]
                : []),
              { id: 'history', label: `${t(locale, 'pos.tabHistory')} (${allTrades.length})` },
            ] as const
          ).map((tb) => {
            const active = tab === tb.id;
            return (
              <button
                key={tb.id}
                type="button"
                onClick={() => setTab(tb.id)}
                className="h-full px-0.5 bg-transparent border-0 cursor-pointer text-[13px] font-medium inline-flex items-center whitespace-nowrap transition-colors"
                style={{
                  color: active ? 'var(--tv-text)' : 'var(--tv-text-sec)',
                  borderBottom: active ? '2px solid var(--tv-accent)' : '2px solid transparent',
                }}
              >
                {tb.label}
              </button>
            );
          })}
        </div>

        <button
          type="button"
          onClick={() => setBottomTab(null)}
          className="tv-modal-close !w-7 !h-7 shrink-0"
          aria-label={t(locale, 'common.close')}
        >
          <IconClose size={15} />
        </button>
      </div>

      {/* Sync error banner */}
      {activeErrorMessage && (
        <div
          ref={errorRef}
          className="px-3.5 py-1.5 text-[12px] flex items-center justify-between gap-3 shrink-0"
          style={{
            backgroundColor: 'rgba(242, 54, 69, 0.1)',
            borderBottom: '1px solid rgba(242, 54, 69, 0.35)',
            color: 'var(--tv-down)',
          }}
        >
          <span className="truncate">
            {t(locale, 'exchange.syncError')}: {activeErrorMessage}
          </span>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setExchangeModalOpen(true)}
              className="tv-btn h-6 px-2 text-[11px]"
            >
              {t(locale, 'exchange.manageApi')}
            </button>
            <button
              type="button"
              onClick={() => openSettingsAtTab('engine')}
              className="tv-btn h-6 px-2 text-[11px]"
            >
              {t(locale, 'exchange.openProxySettings')}
            </button>
          </div>
        </div>
      )}

      {/* Row 2: Unified Action Toolbar (no bottom border, tighter bottom gap) */}
      <div
        ref={toolbarRef}
        className="px-3.5 pt-2 pb-1 flex items-center justify-between shrink-0 gap-2.5 overflow-x-auto no-scrollbar text-[12.5px]"
      >
        <div className="flex items-center gap-3 shrink-0">
          {tab === 'positions' && (
            <>
              <div
                className="relative inline-grid grid-cols-2 items-center rounded-md p-0.5"
                style={{ backgroundColor: 'var(--tv-bg)', border: '1px solid var(--tv-border)' }}
              >
                <div
                  aria-hidden="true"
                  className="tv-seg-thumb-transition absolute top-0.5 bottom-0.5 left-0.5 rounded pointer-events-none"
                  style={{
                    width: 'calc(50% - 2px)',
                    backgroundColor: 'var(--tv-hover)',
                    transform: viewMode === 'detailed' ? 'translateX(100%)' : 'translateX(0%)',
                  }}
                />
                {(
                  [
                    { id: 'compact', label: t(locale, 'pos.viewCompact') },
                    { id: 'detailed', label: t(locale, 'pos.viewDetailed') },
                  ] as const
                ).map((vm) => (
                  <button
                    key={vm.id}
                    type="button"
                    onClick={() => setViewMode(vm.id)}
                    className="relative z-10 h-[26px] px-3 rounded border-0 bg-transparent cursor-pointer text-[12px] font-medium transition-colors whitespace-nowrap"
                    style={{
                      color: viewMode === vm.id ? 'var(--tv-text)' : 'var(--tv-text-sec)',
                    }}
                  >
                    {vm.label}
                  </button>
                ))}
              </div>

              <span className="tabular-nums hidden sm:inline text-[12.5px]" style={{ color: 'var(--tv-text-sec)' }}>
                {t(locale, 'pos.summaryCount')}:{' '}
                <strong style={{ color: 'var(--tv-text)' }}>{visiblePositions.length}</strong>
              </span>
              <span className="tabular-nums hidden sm:inline text-[12.5px]" style={{ color: 'var(--tv-text-sec)' }}>
                {t(locale, 'pos.summaryPnl')}:{' '}
                <strong style={{ color: totalUnrealizedPnl >= 0 ? 'var(--tv-up)' : 'var(--tv-down)' }}>
                  {totalUnrealizedPnl >= 0 ? '+' : ''}
                  {totalUnrealizedPnl.toFixed(2)} USDT
                </strong>
              </span>
            </>
          )}

          {tab === 'closed' && (
            <div className="flex items-center gap-3.5 tabular-nums text-[12.5px]">
              <span style={{ color: 'var(--tv-text-sec)' }}>
                {t(locale, 'pos.tabClosedPositions')}:{' '}
                <strong style={{ color: 'var(--tv-text)' }}>{closedStats.totalCount}</strong>
              </span>
              <span style={{ color: 'var(--tv-text-sec)' }}>
                {t(locale, 'pos.winRate')}:{' '}
                <strong style={{ color: 'var(--tv-text)' }}>
                  {closedStats.winRate.toFixed(1)}%
                </strong>
              </span>
              <span style={{ color: 'var(--tv-text-sec)' }}>
                {t(locale, 'pos.totalClosedPnl')}:{' '}
                <strong style={{ color: closedStats.totalPnl >= 0 ? 'var(--tv-up)' : 'var(--tv-down)' }}>
                  {closedStats.totalPnl >= 0 ? '+' : ''}
                  {closedStats.totalPnl.toFixed(2)} USDT
                </strong>
              </span>
              <span className="hidden md:inline" style={{ color: 'var(--tv-text-sec)' }}>
                {t(locale, 'pos.winLossSummary')}:{' '}
                <strong style={{ color: 'var(--tv-up)' }}>{closedStats.winCount}</strong>
                {' / '}
                <strong style={{ color: 'var(--tv-down)' }}>{closedStats.lossCount}</strong>
              </span>
            </div>
          )}

          {tab === 'orders' && selectedExchangeAccount && allOrders.length > 0 && (
            <button
              type="button"
              onClick={() => {
                void cancelAllExchangeOrders({
                  accountId: selectedExchangeAccount.id,
                  marketType: activeTradingMarketType,
                  symbol:
                    selectedExchangeAccount.exchange === 'binance'
                      ? activeChart.symbol
                      : undefined,
                })
                  .then(() =>
                    pushToast(
                      t(locale, 'exchange.cancelSubmitted'),
                      t(locale, 'exchange.cancelAll'),
                      'info',
                    ),
                  )
                  .catch((err) =>
                    pushToast(
                      t(locale, 'exchange.orderFailed'),
                      err instanceof Error ? err.message : String(err),
                      'alert',
                    ),
                  );
              }}
              className="tv-btn h-7 px-2.5 text-[12px]"
              style={{ color: 'var(--tv-down)', border: '1px solid var(--tv-border)' }}
            >
              {t(locale, 'exchange.cancelAll')}
            </button>
          )}
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <CustomSelect<string>
            size="sm"
            value={accountFilter}
            onChange={(id) => {
              setAccountFilter(id);
              if (id !== 'all') {
                setActiveTradingAccountId(id);
              }
            }}
            className="min-w-[130px] max-w-[220px]"
            ariaLabel="Trading account filter"
            options={accountOptions}
          />

          {accountFilter !== 'paper' && exchangeAccounts.length > 0 && (
            <>
              <CustomSelect<TradingMarketType>
                size="sm"
                value={activeTradingMarketType}
                onChange={setActiveTradingMarketType}
                className="min-w-[78px]"
                ariaLabel="Market type"
                options={[
                  { value: 'futures', label: locale === 'zh-CN' ? '合约' : 'Futures' },
                  { value: 'spot', label: locale === 'zh-CN' ? '现货' : 'Spot' },
                ]}
              />
              {selectedExchangeAccount && (
                <span
                  className="text-[10px] font-semibold px-1.5 h-6 rounded inline-flex items-center shrink-0"
                  style={{
                    backgroundColor: selectedExchangeAccount.testnet
                      ? 'rgba(41, 98, 255, 0.14)'
                      : 'rgba(242, 54, 69, 0.16)',
                    color: selectedExchangeAccount.testnet ? 'var(--tv-accent)' : 'var(--tv-down)',
                  }}
                >
                  {selectedExchangeAccount.testnet
                    ? t(locale, 'exchange.testnet')
                    : t(locale, 'exchange.live')}
                </span>
              )}
              <button
                type="button"
                disabled={exchangeSyncing}
                onClick={() => {
                  if (accountFilter === 'all') {
                    void refreshAllExchangeSnapshots(true);
                  } else {
                    void refreshActiveExchangeSnapshot(accountFilter);
                  }
                }}
                title={t(locale, 'exchange.refresh')}
                className="tv-modal-close !w-7 !h-7"
              >
                <IconReset size={13} className={exchangeSyncing ? 'animate-spin' : ''} />
              </button>
            </>
          )}

          {accountFilter === 'paper' && (
            <button
              type="button"
              onClick={() => {
                paperEngine.reset(100_000);
                syncPaperAccount();
              }}
              className="tv-btn h-7 text-[11.5px]"
            >
              {t(locale, 'paper.reset')}
            </button>
          )}

          <button
            type="button"
            onClick={() => setExchangeModalOpen(true)}
            className="tv-btn h-7 px-2.5 text-[12px] font-medium"
            style={{
              backgroundColor: 'var(--tv-accent-soft)',
              border: '1px solid var(--tv-accent)',
              color: 'var(--tv-accent)',
            }}
          >
            {t(locale, 'exchange.manageApi')}
          </button>

          {(tab === 'positions' || tab === 'closed') && (
            <>
              <div className="tv-divider-v !h-4 !mx-0.5" />
              <label
                className="inline-flex items-center gap-1.5 cursor-pointer text-[12.5px] whitespace-nowrap"
                style={{ color: 'var(--tv-text-sec)' }}
              >
                <input
                  type="checkbox"
                  checked={onlyCurrent}
                  onChange={(e) => setOnlyCurrent(e.target.checked)}
                  className="w-3.5 h-3.5 accent-[#2962FF] cursor-pointer"
                />
                <span>{t(locale, 'pos.onlyCurrent')}</span>
              </label>
              {tab === 'positions' && (
                <button
                  type="button"
                  disabled={allPositions.length === 0}
                  onClick={handleCloseAll}
                  className="tv-btn h-7 px-2.5 text-[12px] font-medium disabled:opacity-40 whitespace-nowrap"
                  style={{
                    border: '1px solid var(--tv-border)',
                    color: allPositions.length > 0 ? 'var(--tv-down)' : 'var(--tv-text-sec)',
                  }}
                >
                  {t(locale, 'pos.closeAll')}
                </button>
              )}
            </>
          )}
        </div>
      </div>

      {/* Main Content */}
      <div className="flex-1 min-h-0 overflow-auto px-3.5 pt-0 pb-2.5 text-[13px] tabular-nums">
        <div ref={contentInnerRef}>
          <div
            key={`${tab}_${tab === 'positions' ? viewMode : 'list'}`}
            className="tv-animate-pull-down"
          >
            {tab === 'positions' &&
              (visiblePositions.length === 0 ? (
                <div className="py-8 text-center text-[13px]" style={{ color: 'var(--tv-text-sec)' }}>
                  {t(locale, 'paper.noPositions')}
                </div>
              ) : viewMode === 'detailed' ? (
                <div className="mt-1.5 flex flex-col gap-2.5">
                  {visiblePositions.map((item) => (
                    <DetailedPositionCard
                      key={item.key}
                      item={item}
                      locale={locale}
                      onSelectSymbol={setActiveSymbol}
                      onEditTpSl={setTpSlTarget}
                      onFlashClose={handleFlashClose}
                      onLimitClose={(it, price, q) => void handleLimitClose(it, price, q)}
                      onReverse={handleReverse}
                      onShare={(it) => setShareTarget(buildShareFromOpen(it))}
                    />
                  ))}
                </div>
              ) : (
                <table className="w-full text-left border-collapse min-w-[980px]">
                  <thead>
                    <tr className="text-[12px]" style={{ color: 'var(--tv-text-sec)' }}>
                      <th className="pt-1 pb-1.5 pl-2.5 font-medium">{t(locale, 'paper.colSymbol')}</th>
                      <th className="pt-1 pb-1.5 font-medium">{t(locale, 'paper.colQty')}</th>
                      <th className="pt-1 pb-1.5 font-medium">{t(locale, 'pos.colValue')}</th>
                      <th className="pt-1 pb-1.5 font-medium">{t(locale, 'pos.colEntryMark')}</th>
                      <th className="pt-1 pb-1.5 font-medium">{t(locale, 'exchange.colLiq')}</th>
                      <th className="pt-1 pb-1.5 font-medium">{t(locale, 'pos.colMarginIm')}</th>
                      <th className="pt-1 pb-1.5 font-medium">{t(locale, 'paper.colPnl')}</th>
                      <th className="pt-1 pb-1.5 font-medium">{t(locale, 'pos.colRealized')}</th>
                      <th className="pt-1 pb-1.5 font-medium">{t(locale, 'pos.colTpSl')}</th>
                      <th className="pt-1 pb-1.5 font-medium text-right pr-2">{t(locale, 'paper.closePos')}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {visiblePositions.map((item) => {
                      const pos = item.position;
                      const isLong = pos.side === 'long';
                      const sideColor = isLong ? 'var(--tv-up)' : 'var(--tv-down)';
                      const value =
                        pos.positionValue ?? pos.quantity * (pos.markPrice || pos.entryPrice);
                      return (
                        <tr
                          key={item.key}
                          className="hover:bg-[var(--tv-hover)] transition-colors"
                          style={{ borderTop: '1px solid var(--tv-border)' }}
                        >
                          <td
                            className="py-2.5 pl-2.5"
                            style={{ borderLeft: `3px solid ${sideColor}` }}
                          >
                            <div className="flex flex-col gap-1.5">
                              <AccountBadgeLine
                                exchange={item.exchange}
                                label={item.accountLabel}
                                testnet={item.testnet}
                                isPaper={item.isPaper}
                                locale={locale}
                                size={20}
                              />
                              <button
                                type="button"
                                onClick={() => setActiveSymbol(pos.symbol)}
                                className="flex items-center gap-2 bg-transparent border-0 p-0 cursor-pointer text-left"
                                style={{ color: 'var(--tv-text)' }}
                              >
                                <CoinIcon symbol={pos.symbol} size={24} />
                                <span className="font-bold text-[14px]">{pos.symbol}</span>
                                <span
                                  className="text-[11.5px] font-semibold px-1.5 py-0.5 rounded"
                                  style={{
                                    backgroundColor: isLong
                                      ? 'rgba(8, 153, 129, 0.14)'
                                      : 'rgba(242, 54, 69, 0.14)',
                                    color: sideColor,
                                  }}
                                >
                                  {pos.marginMode === 'isolated'
                                    ? t(locale, 'exchange.marginIsolated')
                                    : t(locale, 'exchange.marginCross')}
                                  {pos.leverage ? ` ${pos.leverage}x` : ''}
                                </span>
                              </button>
                            </div>
                          </td>
                          <td className="py-2.5 text-[13.5px] font-semibold" style={{ color: sideColor }}>
                            {isLong ? '' : '-'}
                            {pos.quantity}
                          </td>
                          <td className="py-2.5 text-[13.5px] font-semibold">{fmtMoney(value)} USDT</td>
                          <td className="py-2.5 leading-snug">
                            <div className="text-[13.5px] font-semibold">{fmtPrice(pos.entryPrice)}</div>
                            <div className="text-[11.5px] mt-0.5" style={{ color: 'var(--tv-text-sec)' }}>
                              {fmtPrice(pos.markPrice)}
                            </div>
                          </td>
                          <td className="py-2.5 text-[13.5px] font-semibold" style={{ color: '#F59E0B' }}>
                            {fmtPrice(pos.liquidationPrice)}
                          </td>
                          <td className="py-2.5 leading-snug">
                            <div className="text-[13.5px] font-semibold">
                              {pos.initialMargin !== undefined ? `${fmtMoney(pos.initialMargin)}` : '--'}
                            </div>
                            <div className="text-[11.5px] mt-0.5" style={{ color: 'var(--tv-text-sec)' }}>
                              {pos.maintenanceMargin !== undefined ? `MM ${fmtMoney(pos.maintenanceMargin)}` : ''}
                            </div>
                          </td>
                          <td
                            className="py-2.5 leading-snug"
                            style={{ color: pos.unrealizedPnl >= 0 ? 'var(--tv-up)' : 'var(--tv-down)' }}
                          >
                            <div className="text-[13.5px] font-bold">
                              {pos.unrealizedPnl >= 0 ? '+' : ''}
                              {pos.unrealizedPnl.toFixed(2)} USDT
                            </div>
                            <div className="text-[11.5px] font-semibold mt-0.5">
                              ({pos.unrealizedPnlPercent >= 0 ? '+' : ''}
                              {pos.unrealizedPnlPercent.toFixed(2)}%)
                            </div>
                          </td>
                          <td
                            className="py-2.5 text-[13px] font-semibold"
                            style={{
                              color:
                                pos.realizedPnl === undefined
                                  ? 'var(--tv-text-sec)'
                                  : pos.realizedPnl >= 0
                                    ? 'var(--tv-up)'
                                    : 'var(--tv-down)',
                            }}
                          >
                            {pos.realizedPnl !== undefined
                              ? `${pos.realizedPnl >= 0 ? '+' : ''}${pos.realizedPnl.toFixed(2)}`
                              : '--'}
                          </td>
                          <td className="py-2.5">
                            <button
                              type="button"
                              onClick={() => setTpSlTarget(item)}
                              className="tv-btn h-7 px-2.5 text-[12px] font-medium"
                              style={{
                                border: '1px solid var(--tv-border)',
                                color:
                                  pos.takeProfit || pos.stopLoss ? 'var(--tv-text)' : 'var(--tv-text-sec)',
                              }}
                            >
                              {pos.takeProfit || pos.stopLoss ? (
                                <>
                                  <span style={{ color: 'var(--tv-up)' }}>
                                    {pos.takeProfit ? fmtPrice(pos.takeProfit) : '-'}
                                  </span>
                                  <span style={{ color: 'var(--tv-text-sec)' }}>/</span>
                                  <span style={{ color: 'var(--tv-down)' }}>
                                    {pos.stopLoss ? fmtPrice(pos.stopLoss) : '-'}
                                  </span>
                                </>
                              ) : (
                                `+ ${t(locale, 'pos.addTpSl')}`
                              )}
                            </button>
                          </td>
                          <td className="py-2.5 pr-2 text-right">
                            <div className="inline-flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => setShareTarget(buildShareFromOpen(item))}
                                title={t(locale, 'pos.shareBtn')}
                                aria-label={t(locale, 'pos.shareBtn')}
                                className="tv-btn h-7 w-7 !p-0 justify-center"
                                style={{ border: '1px solid var(--tv-border)' }}
                              >
                                <IconShare size={13} />
                              </button>
                              <button
                                type="button"
                                onClick={() => handleReverse(item)}
                                className="tv-btn h-7 px-2.5 text-[12px] font-medium"
                                style={{ border: '1px solid var(--tv-border)' }}
                              >
                                {t(locale, 'pos.reverse')}
                              </button>
                              <button
                                type="button"
                                onClick={() => setLimitCloseTarget(item)}
                                className="tv-btn h-7 px-2.5 text-[12px] font-medium"
                                style={{ border: '1px solid var(--tv-border)' }}
                              >
                                {t(locale, 'pos.limitShort')}
                              </button>
                              <button
                                type="button"
                                onClick={() => handleFlashClose(item)}
                                className="tv-btn h-7 px-2.5 text-[12px] font-medium"
                                style={{
                                  border: '1px solid rgba(242, 54, 69, 0.35)',
                                  color: 'var(--tv-down)',
                                }}
                              >
                                {t(locale, 'pos.marketClose')}
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              ))}

            {tab === 'closed' &&
              (visibleClosedPositions.length === 0 ? (
                <div className="py-8 text-center text-[13px]" style={{ color: 'var(--tv-text-sec)' }}>
                  {t(locale, 'pos.noClosedPositions')}
                </div>
              ) : (
                <table className="w-full text-left border-collapse min-w-[860px]">
                  <thead>
                    <tr className="text-[12px]" style={{ color: 'var(--tv-text-sec)' }}>
                      <th className="pt-1 pb-1.5 pl-2.5 font-medium">{t(locale, 'paper.colSymbol')}</th>
                      <th className="pt-1 pb-1.5 font-medium">{t(locale, 'pos.colStatus')}</th>
                      <th className="pt-1 pb-1.5 font-medium">{t(locale, 'pos.colClosePnlRoi')}</th>
                      <th className="pt-1 pb-1.5 font-medium">{t(locale, 'pos.colCloseQty')}</th>
                      <th className="pt-1 pb-1.5 font-medium">{t(locale, 'pos.colEntryClose')}</th>
                      <th className="pt-1 pb-1.5 font-medium">{t(locale, 'pos.colCloseTime')}</th>
                      <th className="pt-1 pb-1.5 font-medium text-right pr-2">{t(locale, 'pos.colShare')}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {visibleClosedPositions.map((item) => {
                      const cp = item.closed;
                      const isLong = cp.side === 'long';
                      const sideColor = isLong ? 'var(--tv-up)' : 'var(--tv-down)';
                      const isWin = cp.realizedPnl > 0;
                      const isLoss = cp.realizedPnl < 0;
                      const pnlColor = isWin
                        ? 'var(--tv-up)'
                        : isLoss
                          ? 'var(--tv-down)'
                          : 'var(--tv-text-sec)';
                      const statusBg = isWin
                        ? 'rgba(8, 153, 129, 0.16)'
                        : isLoss
                          ? 'rgba(242, 54, 69, 0.16)'
                          : 'var(--tv-hover)';
                      const statusLabel = isWin
                        ? t(locale, 'pos.statusProfit')
                        : isLoss
                          ? t(locale, 'pos.statusLoss')
                          : t(locale, 'pos.statusEven');
                      return (
                        <tr
                          key={item.key}
                          className="hover:bg-[var(--tv-hover)] transition-colors"
                          style={{ borderTop: '1px solid var(--tv-border)' }}
                        >
                          <td
                            className="py-2.5 pl-2.5"
                            style={{ borderLeft: `3px solid ${sideColor}` }}
                          >
                            <div className="flex flex-col gap-1.5">
                              <AccountBadgeLine
                                exchange={item.exchange}
                                label={item.accountLabel}
                                testnet={item.testnet}
                                isPaper={item.isPaper}
                                locale={locale}
                                size={20}
                              />
                              <button
                                type="button"
                                onClick={() => setActiveSymbol(cp.symbol)}
                                className="flex items-center gap-2 bg-transparent border-0 p-0 cursor-pointer text-left"
                                style={{ color: 'var(--tv-text)' }}
                              >
                                <CoinIcon symbol={cp.symbol} size={24} />
                                <span className="font-bold text-[14px]">{cp.symbol}</span>
                                <span
                                  className="text-[11.5px] font-semibold px-1.5 py-0.5 rounded"
                                  style={{
                                    backgroundColor: isLong
                                      ? 'rgba(8, 153, 129, 0.14)'
                                      : 'rgba(242, 54, 69, 0.14)',
                                    color: sideColor,
                                  }}
                                >
                                  {isLong ? t(locale, 'pos.longBadge') : t(locale, 'pos.shortBadge')}
                                  {cp.leverage ? ` ${cp.leverage}x` : ''}
                                </span>
                              </button>
                            </div>
                          </td>
                          <td className="py-2.5">
                            <span
                              className="inline-flex items-center px-2 py-0.5 rounded text-[12px] font-semibold"
                              style={{ backgroundColor: statusBg, color: pnlColor }}
                            >
                              {statusLabel}
                            </span>
                          </td>
                          <td className="py-2.5 leading-snug" style={{ color: pnlColor }}>
                            <div className="text-[13.5px] font-bold">
                              {cp.realizedPnl >= 0 ? '+' : ''}
                              {cp.realizedPnl.toFixed(2)} USDT
                            </div>
                            <div className="text-[11.5px] font-semibold mt-0.5">
                              ({cp.roiPercent >= 0 ? '+' : ''}
                              {cp.roiPercent.toFixed(2)}%)
                            </div>
                          </td>
                          <td className="py-2.5 text-[13.5px] font-semibold">
                            {cp.quantity}
                          </td>
                          <td className="py-2.5 leading-snug">
                            <div className="text-[13.5px] font-semibold">{fmtPrice(cp.entryPrice)}</div>
                            <div className="text-[11.5px] mt-0.5" style={{ color: 'var(--tv-text-sec)' }}>
                              {fmtPrice(cp.closePrice)}
                            </div>
                          </td>
                          <td className="py-2.5 text-[12.5px]" style={{ color: 'var(--tv-text-sec)' }}>
                            {fmtDateTime(cp.closedAt, timezoneOffsetHours)}
                          </td>
                          <td className="py-2.5 pr-2 text-right">
                            <button
                              type="button"
                              onClick={() => setShareTarget(buildShareFromClosed(item))}
                              className="tv-btn h-7 px-2.5 text-[12px] font-medium inline-flex items-center gap-1.5"
                              style={{ border: '1px solid var(--tv-border)' }}
                            >
                              <IconShare size={13} />
                              <span>{t(locale, 'pos.shareBtn')}</span>
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              ))}

            {tab === 'orders' &&
              (allOrders.length === 0 ? (
                <div className="py-8 text-center text-[13px]" style={{ color: 'var(--tv-text-sec)' }}>
                  {t(locale, 'paper.noOrders')}
                </div>
              ) : (
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="text-[12px]" style={{ color: 'var(--tv-text-sec)' }}>
                      <th className="pt-1 pb-1.5 font-medium">{t(locale, 'paper.colSymbol')}</th>
                      <th className="pt-1 pb-1.5 font-medium">{t(locale, 'paper.colType')}</th>
                      <th className="pt-1 pb-1.5 font-medium">{t(locale, 'paper.colSide')}</th>
                      <th className="pt-1 pb-1.5 font-medium">{t(locale, 'paper.colQty')}</th>
                      <th className="pt-1 pb-1.5 font-medium">{t(locale, 'paper.colPrice')}</th>
                      <th></th>
                    </tr>
                  </thead>
                  <tbody>
                    {allOrders.map((item) => {
                      const ord = item.order;
                      return (
                        <tr key={item.key} className="text-[13px]" style={{ borderTop: '1px solid var(--tv-border)' }}>
                          <td className="py-2.5">
                            <div className="flex flex-col gap-1">
                              {accountFilter === 'all' && (
                                <AccountBadgeLine
                                  exchange={item.exchange}
                                  label={item.accountLabel}
                                  testnet={item.testnet}
                                  isPaper={item.isPaper}
                                  locale={locale}
                                  size={18}
                                />
                              )}
                              <span className="font-semibold">{ord.symbol}</span>
                            </div>
                          </td>
                          <td className="py-2.5 uppercase">{ord.type}</td>
                          <td className="py-2.5 font-medium" style={{ color: ord.side === 'buy' ? 'var(--tv-up)' : 'var(--tv-down)' }}>
                            {ord.side.toUpperCase()}
                          </td>
                          <td className="py-2.5">
                            {item.isPaper ? ord.quantity : `${ord.filledQuantity}/${ord.quantity}`}
                          </td>
                          <td className="py-2.5">{fmtPrice(ord.price ?? ord.stopPrice)}</td>
                          <td className="py-2.5 text-right">
                            <button
                              type="button"
                              onClick={() => {
                                if (item.isPaper) {
                                  paperEngine.cancelOrder(ord.id);
                                  syncPaperAccount();
                                  return;
                                }
                                void cancelExchangeOrder({
                                  accountId: item.accountId,
                                  symbol: ord.exchangeSymbol || ord.symbol,
                                  orderId: ord.id,
                                  marketType: ord.marketType,
                                })
                                  .then(() =>
                                    pushToast(
                                      t(locale, 'exchange.cancelSubmitted'),
                                      `${item.accountLabel} · ${ord.symbol}`,
                                      'info',
                                    ),
                                  )
                                  .catch((err) =>
                                    pushToast(
                                      t(locale, 'exchange.orderFailed'),
                                      err instanceof Error ? err.message : String(err),
                                      'alert',
                                    ),
                                  );
                              }}
                              className="tv-btn h-7 px-2.5 text-[12px]"
                            >
                              {t(locale, 'paper.cancelOrder')}
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              ))}

            {tab === 'balances' &&
              showBalancesTab &&
              (allBalances.length === 0 ? (
                <div className="py-8 text-center text-[13px]" style={{ color: 'var(--tv-text-sec)' }}>
                  {t(locale, 'exchange.noBalances')}
                </div>
              ) : (
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="text-[12px]" style={{ color: 'var(--tv-text-sec)' }}>
                      <th className="pt-1 pb-1.5 font-medium">{t(locale, 'exchange.colAsset')}</th>
                      <th className="pt-1 pb-1.5 font-medium">{t(locale, 'exchange.colFree')}</th>
                      <th className="pt-1 pb-1.5 font-medium">{t(locale, 'exchange.colLocked')}</th>
                      <th className="pt-1 pb-1.5 font-medium">{t(locale, 'exchange.colTotal')}</th>
                      <th className="pt-1 pb-1.5 font-medium">{t(locale, 'paper.colPnl')}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {allBalances.map((item) => {
                      const b = item.balance;
                      return (
                        <tr key={item.key} className="text-[13px]" style={{ borderTop: '1px solid var(--tv-border)' }}>
                          <td className="py-2.5">
                            <div className="flex flex-col gap-1">
                              {accountFilter === 'all' && (
                                <AccountBadgeLine
                                  exchange={item.exchange}
                                  label={item.accountLabel}
                                  testnet={item.testnet}
                                  isPaper={item.isPaper}
                                  locale={locale}
                                  size={18}
                                />
                              )}
                              <span className="font-semibold">{b.asset}</span>
                            </div>
                          </td>
                          <td className="py-2.5">{b.free.toFixed(4)}</td>
                          <td className="py-2.5">{b.locked.toFixed(4)}</td>
                          <td className="py-2.5 font-medium">{b.total.toFixed(4)}</td>
                          <td
                            className="py-2.5 font-medium"
                            style={{
                              color:
                                (b.unrealizedPnl ?? 0) >= 0 ? 'var(--tv-up)' : 'var(--tv-down)',
                            }}
                          >
                            {b.unrealizedPnl !== undefined
                              ? `${b.unrealizedPnl >= 0 ? '+' : ''}${b.unrealizedPnl.toFixed(2)}`
                              : '--'}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              ))}

            {tab === 'history' &&
              (allTrades.length === 0 ? (
                <div className="py-8 text-center text-[13px]" style={{ color: 'var(--tv-text-sec)' }}>
                  {t(locale, 'paper.noTrades')}
                </div>
              ) : (
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="text-[12px]" style={{ color: 'var(--tv-text-sec)' }}>
                      <th className="pt-1 pb-1.5 font-medium">{t(locale, 'paper.colTime')}</th>
                      <th className="pt-1 pb-1.5 font-medium">{t(locale, 'paper.colSymbol')}</th>
                      <th className="pt-1 pb-1.5 font-medium">{t(locale, 'paper.colSide')}</th>
                      <th className="pt-1 pb-1.5 font-medium">{t(locale, 'paper.colQty')}</th>
                      <th className="pt-1 pb-1.5 font-medium">{t(locale, 'paper.colPrice')}</th>
                      <th className="pt-1 pb-1.5 font-medium">{t(locale, 'exchange.colFee')}</th>
                      <th className="pt-1 pb-1.5 font-medium">{t(locale, 'paper.colRealized')}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {allTrades.map((item) => {
                      const tr = item.trade;
                      return (
                        <tr key={item.key} className="text-[13px]" style={{ borderTop: '1px solid var(--tv-border)' }}>
                          <td className="py-2.5" style={{ color: 'var(--tv-text-sec)' }}>
                            {new Date(tr.timestamp).toLocaleTimeString()}
                          </td>
                          <td className="py-2.5">
                            <div className="flex flex-col gap-1">
                              {accountFilter === 'all' && (
                                <AccountBadgeLine
                                  exchange={item.exchange}
                                  label={item.accountLabel}
                                  testnet={item.testnet}
                                  isPaper={item.isPaper}
                                  locale={locale}
                                  size={18}
                                />
                              )}
                              <span className="font-semibold">{tr.symbol}</span>
                            </div>
                          </td>
                          <td className="py-2.5 font-medium" style={{ color: tr.side === 'buy' ? 'var(--tv-up)' : 'var(--tv-down)' }}>
                            {tr.side.toUpperCase()}
                          </td>
                          <td className="py-2.5">{tr.quantity}</td>
                          <td className="py-2.5">{fmtPrice(tr.price)}</td>
                          <td className="py-2.5" style={{ color: 'var(--tv-text-sec)' }}>
                            {tr.fee.toFixed(4)} {tr.feeAsset ?? ''}
                          </td>
                          <td
                            className="py-2.5 font-medium"
                            style={{
                              color:
                                (tr.realizedPnl ?? 0) >= 0 ? 'var(--tv-up)' : 'var(--tv-down)',
                            }}
                          >
                            {tr.realizedPnl !== undefined
                              ? `${tr.realizedPnl >= 0 ? '+' : ''}${tr.realizedPnl.toFixed(2)}`
                              : '--'}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              ))}
          </div>
        </div>
      </div>

      <TpSlModal
        target={tpSlTarget}
        locale={locale}
        onClose={() => setTpSlTarget(null)}
        onSave={handleSaveTpSl}
      />
      <LimitCloseModal
        target={limitCloseTarget}
        locale={locale}
        onClose={() => setLimitCloseTarget(null)}
        onSubmit={handleLimitClose}
      />
      <ActionConfirmModal
        state={confirmState}
        locale={locale}
        onClose={() => setConfirmState(null)}
      />
      <PositionShareModal
        target={shareTarget}
        locale={locale}
        timezoneOffsetHours={timezoneOffsetHours}
        onClose={() => setShareTarget(null)}
        onNotify={pushToast}
      />
    </div>
  );
}
