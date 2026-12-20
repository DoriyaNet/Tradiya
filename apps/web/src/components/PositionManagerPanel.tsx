import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { ExchangePosition, Locale, TradingMarketType } from '@tradiya/shared';
import { getExchangeBrokerMeta } from '@tradiya/exchange-trading';
import { t } from '../i18n/translations';
import { useAnimatedPresence, useRetainedValue } from '../hooks/useAnimatedPresence';
import { paperEngine, useWorkspaceStore } from '../stores/workspaceStore';
import { CoinIcon } from './CoinIcon';
import { CustomSelect } from './CustomSelect';
import { IconClose, IconReset } from './Icons';

type ManagerTab = 'positions' | 'orders' | 'balances' | 'history';
type PositionViewMode = 'compact' | 'detailed';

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

function TpSlModal({
  position,
  isPaper,
  locale,
  onClose,
  onSave,
}: {
  position: ExchangePosition | null;
  isPaper: boolean;
  locale: Locale;
  onClose: () => void;
  onSave: (pos: ExchangePosition, tp?: number, sl?: number) => Promise<void>;
}) {
  const open = position !== null;
  const { mounted, exiting } = useAnimatedPresence(open, 150);
  const current = useRetainedValue(position, mounted);
  const [tpText, setTpText] = useState('');
  const [slText, setSlText] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!position) return;
    setTpText(position.takeProfit ? String(position.takeProfit) : '');
    setSlText(position.stopLoss ? String(position.stopLoss) : '');
  }, [position]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !saving) onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, saving, onClose]);

  if (!mounted || !current) return null;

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
            {t(locale, 'pos.tpSlTitle')} · {current.symbol}
          </span>
          <button type="button" onClick={onClose} className="tv-modal-close">
            <IconClose size={16} />
          </button>
        </div>

        <div className="p-5 flex flex-col gap-3.5 text-[12.5px] tabular-nums">
          <div className="flex items-center justify-between" style={{ color: 'var(--tv-text-sec)' }}>
            <span>{t(locale, 'pos.colEntryMark')}</span>
            <span style={{ color: 'var(--tv-text)' }}>
              {fmtPrice(current.entryPrice)} / {fmtPrice(current.markPrice)}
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

          {!isPaper && (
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
  position,
  locale,
  onClose,
  onSubmit,
}: {
  position: ExchangePosition | null;
  locale: Locale;
  onClose: () => void;
  onSubmit: (pos: ExchangePosition, price: number, quantity: number) => Promise<void>;
}) {
  const open = position !== null;
  const { mounted, exiting } = useAnimatedPresence(open, 150);
  const current = useRetainedValue(position, mounted);
  const [priceText, setPriceText] = useState('');
  const [qtyText, setQtyText] = useState('');
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!position) return;
    setPriceText(fmtPrice(position.markPrice));
    setQtyText(String(position.quantity));
  }, [position]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !submitting) onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, submitting, onClose]);

  if (!mounted || !current) return null;

  const px = Number(priceText) || 0;
  const qty = Number(qtyText) || 0;
  const estPnl =
    px > 0 && qty > 0
      ? (current.side === 'long' ? px - current.entryPrice : current.entryPrice - px) * qty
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
            {t(locale, 'pos.limitCloseTitle')} · {current.symbol}
          </span>
          <button type="button" onClick={onClose} className="tv-modal-close">
            <IconClose size={16} />
          </button>
        </div>

        <div className="p-5 flex flex-col gap-3 text-[12.5px] tabular-nums">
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
                onClick={() => setPriceText(fmtPrice(current.markPrice))}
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
                  const val = current.quantity * pct;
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
              {estPnl >= 0 ? '+' : ''}{estPnl.toFixed(2)} USDT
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
  pos,
  locale,
  onSelectSymbol,
  onEditTpSl,
  onFlashClose,
  onLimitClose,
  onReverse,
}: {
  pos: ExchangePosition;
  locale: Locale;
  onSelectSymbol: (symbol: string) => void;
  onEditTpSl: (pos: ExchangePosition) => void;
  onFlashClose: (pos: ExchangePosition) => void;
  onLimitClose: (pos: ExchangePosition, price: number, qty: number) => void;
  onReverse: (pos: ExchangePosition) => void;
}) {
  const isLong = pos.side === 'long';
  const sideColor = isLong ? 'var(--tv-up)' : 'var(--tv-down)';
  const [closePrice, setClosePrice] = useState(() => fmtPrice(pos.markPrice));
  const [closeQty, setCloseQty] = useState(() => String(pos.quantity));
  const value = pos.positionValue ?? pos.quantity * (pos.markPrice || pos.entryPrice);
  const im = pos.initialMargin;
  const mm = pos.maintenanceMargin;

  return (
    <div
      className="rounded-lg p-3.5 flex flex-col gap-3"
      style={{
        backgroundColor: 'var(--tv-bg)',
        border: '1px solid var(--tv-border)',
        borderLeft: `3px solid ${sideColor}`,
      }}
    >
      {/* Card Header */}
      <div className="flex items-center justify-between gap-2">
        <button
          type="button"
          onClick={() => onSelectSymbol(pos.symbol)}
          className="flex items-center gap-2 bg-transparent border-0 p-0 cursor-pointer"
          style={{ color: 'var(--tv-text)' }}
        >
          <CoinIcon symbol={pos.symbol} size={20} />
          <span className="font-semibold text-[14px]">{pos.symbol}</span>
          <span
            className="text-[11px] font-medium px-1.5 py-0.5 rounded"
            style={{ backgroundColor: 'var(--tv-hover)', color: 'var(--tv-text-sec)' }}
          >
            {pos.marginMode === 'isolated'
              ? t(locale, 'exchange.marginIsolated')
              : t(locale, 'exchange.marginCross')}
          </span>
          <span
            className="text-[11px] font-semibold px-1.5 py-0.5 rounded"
            style={{
              backgroundColor: isLong ? 'rgba(8, 153, 129, 0.14)' : 'rgba(242, 54, 69, 0.14)',
              color: sideColor,
            }}
          >
            {isLong ? t(locale, 'pos.longBadge') : t(locale, 'pos.shortBadge')}
            {pos.leverage ? ` ${pos.leverage}x` : ''}
          </span>
        </button>

        <div
          className="text-[12.5px] font-semibold tabular-nums"
          style={{ color: pos.unrealizedPnl >= 0 ? 'var(--tv-up)' : 'var(--tv-down)' }}
        >
          {pos.unrealizedPnl >= 0 ? '+' : ''}
          {pos.unrealizedPnl.toFixed(2)} USDT ({pos.unrealizedPnlPercent >= 0 ? '+' : ''}
          {pos.unrealizedPnlPercent.toFixed(2)}%)
        </div>
      </div>

      {/* Metrics Grid */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-x-4 gap-y-2.5 text-[12px] tabular-nums">
        <MetricCell label={`${t(locale, 'paper.colQty')} / ${t(locale, 'pos.colValue')}`}>
          <span style={{ color: sideColor }}>
            {isLong ? '' : '-'}
            {pos.quantity}
          </span>{' '}
          <span style={{ color: 'var(--tv-text-sec)' }}>· ${fmtMoney(value)}</span>
        </MetricCell>
        <MetricCell label={t(locale, 'paper.colEntry')}>{fmtPrice(pos.entryPrice)}</MetricCell>
        <MetricCell label={t(locale, 'pos.colMarginIm')}>
          {im !== undefined ? `${fmtMoney(im)} USDT` : '--'}
          {mm !== undefined && (
            <span style={{ color: 'var(--tv-text-sec)' }}> / MM {fmtMoney(mm)}</span>
          )}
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
        <MetricCell label={t(locale, 'paper.colMark')}>{fmtPrice(pos.markPrice)}</MetricCell>
        <MetricCell label={t(locale, 'exchange.colLiq')}>
          <span style={{ color: '#F59E0B' }}>{fmtPrice(pos.liquidationPrice)}</span>
        </MetricCell>
        <MetricCell label={t(locale, 'pos.colTpSl')}>
          <button
            type="button"
            onClick={() => onEditTpSl(pos)}
            className="bg-transparent border-0 p-0 cursor-pointer text-[12px] tabular-nums hover:underline"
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

      {/* Inline Bitget-style Action Bar */}
      <div
        className="pt-2.5 flex flex-wrap items-center gap-2"
        style={{ borderTop: '1px solid var(--tv-border)' }}
      >
        <div
          className="h-8 px-2 rounded-md flex items-center gap-1.5 text-[12px]"
          style={{ backgroundColor: 'var(--tv-surface)', border: '1px solid var(--tv-border)' }}
        >
          <span style={{ color: 'var(--tv-text-sec)' }}>{t(locale, 'pos.closePrice')}</span>
          <input
            type="text"
            inputMode="decimal"
            value={closePrice}
            onChange={(e) => setClosePrice(e.target.value)}
            className="w-24 bg-transparent border-0 outline-none text-right tabular-nums text-[12px]"
            style={{ color: 'var(--tv-text)' }}
          />
          <button
            type="button"
            onClick={() => setClosePrice(fmtPrice(pos.markPrice))}
            className="text-[11px] bg-transparent border-0 p-0 cursor-pointer font-medium"
            style={{ color: 'var(--tv-accent)' }}
          >
            {t(locale, 'pos.lastPrice')}
          </button>
        </div>

        <div
          className="h-8 px-2 rounded-md flex items-center gap-1.5 text-[12px]"
          style={{ backgroundColor: 'var(--tv-surface)', border: '1px solid var(--tv-border)' }}
        >
          <span style={{ color: 'var(--tv-text-sec)' }}>{t(locale, 'pos.closeQty')}</span>
          <input
            type="text"
            inputMode="decimal"
            value={closeQty}
            onChange={(e) => setCloseQty(e.target.value)}
            className="w-20 bg-transparent border-0 outline-none text-right tabular-nums text-[12px]"
            style={{ color: 'var(--tv-text)' }}
          />
          <button
            type="button"
            onClick={() => setCloseQty(String(Number((pos.quantity * 0.5).toFixed(6))))}
            className="text-[10.5px] px-1 rounded border-0 cursor-pointer"
            style={{ backgroundColor: 'var(--tv-hover)', color: 'var(--tv-text-sec)' }}
          >
            50%
          </button>
          <button
            type="button"
            onClick={() => setCloseQty(String(pos.quantity))}
            className="text-[10.5px] px-1 rounded border-0 cursor-pointer"
            style={{ backgroundColor: 'var(--tv-hover)', color: 'var(--tv-text-sec)' }}
          >
            100%
          </button>
        </div>

        <button
          type="button"
          onClick={() => {
            const p = Number(closePrice);
            const q = Number(closeQty);
            if (p > 0 && q > 0) onLimitClose(pos, p, q);
          }}
          className="h-8 px-3 rounded-md border-0 font-semibold text-[12px] cursor-pointer"
          style={{ backgroundColor: 'var(--tv-text)', color: 'var(--tv-bg)' }}
        >
          {t(locale, 'pos.limitClose')}
        </button>
        <button
          type="button"
          onClick={() => onFlashClose(pos)}
          className="tv-btn h-8 px-3 text-[12px] font-medium"
          style={{ border: '1px solid var(--tv-border)' }}
        >
          {t(locale, 'pos.flashClose')}
        </button>
        <button
          type="button"
          onClick={() => onReverse(pos)}
          className="tv-btn h-8 px-3 text-[12px] font-medium"
          style={{ border: '1px solid var(--tv-border)' }}
        >
          {t(locale, 'pos.reverse')}
        </button>
        <button
          type="button"
          onClick={() => onEditTpSl(pos)}
          className="tv-btn h-8 px-3 text-[12px] font-medium"
          style={{ border: '1px solid var(--tv-border)' }}
        >
          {t(locale, 'pos.colTpSl')}
        </button>
      </div>
    </div>
  );
}

function MetricCell({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-0.5 min-w-0">
      <span className="text-[11px]" style={{ color: 'var(--tv-text-sec)' }}>
        {label}
      </span>
      <span className="text-[12.5px] font-medium truncate">{children}</span>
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
  const activeTradingAccountId = useWorkspaceStore((s) => s.activeTradingAccountId);
  const activeTradingMarketType = useWorkspaceStore((s) => s.activeTradingMarketType);
  const exchangeSnapshots = useWorkspaceStore((s) => s.exchangeSnapshots);
  const exchangeSyncing = useWorkspaceStore((s) => s.exchangeSyncing);
  const locale = useWorkspaceStore((s) => s.appearance.locale);

  const setActiveSymbol = useWorkspaceStore((s) => s.setActiveSymbol);
  const setBottomTab = useWorkspaceStore((s) => s.setBottomTab);
  const setExchangeModalOpen = useWorkspaceStore((s) => s.setExchangeModalOpen);
  const setActiveTradingAccountId = useWorkspaceStore((s) => s.setActiveTradingAccountId);
  const setActiveTradingMarketType = useWorkspaceStore((s) => s.setActiveTradingMarketType);
  const refreshActiveExchangeSnapshot = useWorkspaceStore((s) => s.refreshActiveExchangeSnapshot);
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
  const [onlyCurrent, setOnlyCurrent] = useState(false);
  const [tpSlTarget, setTpSlTarget] = useState<ExchangePosition | null>(null);
  const [limitCloseTarget, setLimitCloseTarget] = useState<ExchangePosition | null>(null);
  const [confirmState, setConfirmState] = useState<ConfirmDialogState | null>(null);

  const headerRef = useRef<HTMLDivElement>(null);
  const toolbarRef = useRef<HTMLDivElement>(null);
  const errorRef = useRef<HTMLDivElement>(null);
  const contentInnerRef = useRef<HTMLDivElement>(null);
  const lastReportedHeightRef = useRef<number>(0);

  const activeExchangeAccount =
    activeTradingAccountId !== 'paper'
      ? exchangeAccounts.find((a) => a.id === activeTradingAccountId) ?? null
      : null;
  const isExchangeMode = activeExchangeAccount !== null;
  const activeSnapshot = activeExchangeAccount
    ? exchangeSnapshots[activeExchangeAccount.id] ?? null
    : null;

  // Auto-poll active exchange snapshot (skips if updated < 4s ago)
  useEffect(() => {
    if (!activeExchangeAccount) return;
    const snap = useWorkspaceStore.getState().exchangeSnapshots[activeExchangeAccount.id];
    if (!snap || Date.now() - snap.fetchedAt > 4000) {
      void refreshActiveExchangeSnapshot(activeExchangeAccount.id);
    }
    const timer = window.setInterval(() => {
      const latest = useWorkspaceStore.getState().exchangeSnapshots[activeExchangeAccount.id];
      if (!latest || Date.now() - latest.fetchedAt > 5000) {
        void refreshActiveExchangeSnapshot(activeExchangeAccount.id);
      }
    }, 8000);
    return () => window.clearInterval(timer);
  }, [activeExchangeAccount, activeTradingMarketType, refreshActiveExchangeSnapshot]);

  // Unified normalized positions list for Paper & Exchange
  const allPositions: ExchangePosition[] = isExchangeMode
    ? (activeSnapshot?.positions ?? [])
    : Object.values(paperAccount.positions).map((p) => ({
        id: `${p.symbol}_${p.side}`,
        symbol: p.symbol,
        exchangeSymbol: p.symbol,
        marketType: 'futures' as const,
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
      }));

  const visiblePositions = onlyCurrent
    ? allPositions.filter((p) => p.symbol === activeChart.symbol)
    : allPositions;

  const totalUnrealizedPnl = visiblePositions.reduce((acc, p) => acc + p.unrealizedPnl, 0);

  const paperOpenOrders = paperAccount.orders.filter((o) => o.status === 'open');
  const openOrdersCount = isExchangeMode
    ? (activeSnapshot?.openOrders.length ?? 0)
    : paperOpenOrders.length;
  const tradesCount = isExchangeMode
    ? (activeSnapshot?.recentTrades.length ?? 0)
    : paperAccount.trades.length;
  const balancesCount = activeSnapshot?.balances.length ?? 0;

  const accountOptions = [
    { value: 'paper', label: t(locale, 'exchange.paperAccount') },
    ...exchangeAccounts.map((a) => ({
      value: a.id,
      label: `${getExchangeBrokerMeta(a.exchange).name} · ${a.label}${a.testnet ? ' (Test)' : ''}`,
    })),
  ];

  const handleFlashClose = (pos: ExchangePosition) => {
    if (!isExchangeMode) {
      paperEngine.closePosition(pos.symbol, lastPrices[pos.symbol] ?? pos.markPrice);
      syncPaperAccount();
      pushToast(t(locale, 'paper.closePos'), `${pos.symbol} (${pos.quantity})`, 'trade');
      return;
    }
    const doClose = async () => {
      try {
        await closeExchangePosition(pos, { type: 'market' });
        pushToast(t(locale, 'exchange.closeSubmitted'), `${pos.symbol} (${pos.quantity})`, 'trade');
      } catch (err) {
        pushToast(
          t(locale, 'exchange.orderFailed'),
          err instanceof Error ? err.message : String(err),
          'alert',
        );
      }
    };
    if (activeExchangeAccount.confirmOrders !== false) {
      setConfirmState({
        title: `${t(locale, 'pos.confirmMarketCloseTitle')} · ${pos.symbol}`,
        desc: t(locale, 'pos.confirmMarketCloseDesc'),
        danger: true,
        onConfirm: doClose,
      });
    } else {
      void doClose();
    }
  };

  const handleLimitClose = async (pos: ExchangePosition, price: number, quantity: number) => {
    if (!isExchangeMode) {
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
      await closeExchangePosition(pos, { type: 'limit', price, quantity });
      pushToast(
        t(locale, 'exchange.orderSubmitted'),
        `${t(locale, 'pos.limitClose')} ${pos.symbol} ${quantity} @ ${price}`,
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

  const handleReverse = (pos: ExchangePosition) => {
    const doReverse = async () => {
      if (!isExchangeMode) {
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
        pushToast(t(locale, 'pos.reverseSubmitted'), `${pos.symbol}`, 'trade');
        return;
      }
      try {
        await reverseExchangePosition(pos);
        pushToast(t(locale, 'pos.reverseSubmitted'), `${pos.symbol}`, 'trade');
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
      desc: t(locale, 'pos.confirmReverseDesc'),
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
        if (!isExchangeMode) {
          for (const p of allPositions) {
            paperEngine.closePosition(p.symbol, lastPrices[p.symbol] ?? p.markPrice);
          }
          syncPaperAccount();
          pushToast(t(locale, 'pos.closeAllSubmitted'), `${allPositions.length}`, 'trade');
          return;
        }
        try {
          await closeAllExchangePositions();
          pushToast(t(locale, 'pos.closeAllSubmitted'), `${allPositions.length}`, 'trade');
        } catch (err) {
          pushToast(
            t(locale, 'exchange.orderFailed'),
            err instanceof Error ? err.message : String(err),
            'alert',
          );
        }
      },
    });
  };

  const handleSaveTpSl = async (pos: ExchangePosition, tp?: number, sl?: number) => {
    if (!isExchangeMode) {
      paperEngine.modifyPositionTpSl(pos.symbol, tp, sl);
      syncPaperAccount();
      pushToast(t(locale, 'pos.tpSlUpdated'), pos.symbol, 'info');
      return;
    }
    try {
      await setExchangePositionTpSl(pos, { takeProfit: tp, stopLoss: sl });
      pushToast(t(locale, 'pos.tpSlUpdated'), pos.symbol, 'info');
    } catch (err) {
      pushToast(
        t(locale, 'exchange.orderFailed'),
        err instanceof Error ? err.message : String(err),
        'alert',
      );
    }
  };

  const measureNaturalHeight = useCallback(() => {
    if (!onNaturalHeightChange) return;
    const hHeader = headerRef.current?.offsetHeight ?? 40;
    const hToolbar = toolbarRef.current?.offsetHeight ?? 44;
    const hError = errorRef.current?.offsetHeight ?? 0;
    // Scroll container has py/padding of 16px (pt-1.5 = 6px + pb-2.5 = 10px)
    const hContent = (contentInnerRef.current?.scrollHeight ?? 0) + 16;
    const maxAllowed =
      typeof window !== 'undefined'
        ? Math.min(560, Math.floor(window.innerHeight * 0.58))
        : 520;
    const clamped = Math.max(132, Math.min(maxAllowed, Math.ceil(hHeader + hToolbar + hError + hContent + 4)));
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
    onlyCurrent,
    visiblePositions.length,
    openOrdersCount,
    balancesCount,
    tradesCount,
    activeSnapshot?.error,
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
  }, [onNaturalHeightChange, measureNaturalHeight, activeSnapshot?.error]);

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
              { id: 'orders', label: `${t(locale, 'pos.tabOrders')} (${openOrdersCount})` },
              ...(isExchangeMode
                ? [{ id: 'balances' as const, label: `${t(locale, 'pos.tabBalances')} (${balancesCount})` }]
                : []),
              { id: 'history', label: `${t(locale, 'pos.tabHistory')} (${tradesCount})` },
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
      {isExchangeMode && activeSnapshot?.error && (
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
            {t(locale, 'exchange.syncError')}: {activeSnapshot.error}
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

      {/* Row 2: Unified Action Toolbar (no bottom border, equal top/bottom padding) */}
      <div
        ref={toolbarRef}
        className="px-3.5 py-2 flex items-center justify-between shrink-0 gap-2.5 overflow-x-auto no-scrollbar text-[12px]"
      >
        <div className="flex items-center gap-3 shrink-0">
          {tab === 'positions' && (
            <>
              <div
                className="inline-flex items-center rounded-md p-0.5 gap-0.5"
                style={{ backgroundColor: 'var(--tv-bg)', border: '1px solid var(--tv-border)' }}
              >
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
                    className="h-6 px-2.5 rounded border-0 cursor-pointer text-[11.5px] font-medium transition-colors"
                    style={{
                      backgroundColor: viewMode === vm.id ? 'var(--tv-hover)' : 'transparent',
                      color: viewMode === vm.id ? 'var(--tv-text)' : 'var(--tv-text-sec)',
                    }}
                  >
                    {vm.label}
                  </button>
                ))}
              </div>

              <span className="tabular-nums hidden sm:inline" style={{ color: 'var(--tv-text-sec)' }}>
                {t(locale, 'pos.summaryCount')}:{' '}
                <strong style={{ color: 'var(--tv-text)' }}>{visiblePositions.length}</strong>
              </span>
              <span className="tabular-nums hidden sm:inline" style={{ color: 'var(--tv-text-sec)' }}>
                {t(locale, 'pos.summaryPnl')}:{' '}
                <strong style={{ color: totalUnrealizedPnl >= 0 ? 'var(--tv-up)' : 'var(--tv-down)' }}>
                  {totalUnrealizedPnl >= 0 ? '+' : ''}
                  {totalUnrealizedPnl.toFixed(2)} USDT
                </strong>
              </span>
            </>
          )}

          {tab === 'orders' &&
            isExchangeMode &&
            (activeSnapshot?.openOrders.length ?? 0) > 0 && (
              <button
                type="button"
                onClick={() => {
                  void cancelAllExchangeOrders({
                    marketType: activeTradingMarketType,
                    symbol:
                      activeExchangeAccount?.exchange === 'binance'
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
                className="tv-btn h-7 px-2.5 text-[11.5px]"
                style={{ color: 'var(--tv-down)', border: '1px solid var(--tv-border)' }}
              >
                {t(locale, 'exchange.cancelAll')}
              </button>
            )}
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <CustomSelect<string>
            size="sm"
            value={activeExchangeAccount ? activeExchangeAccount.id : 'paper'}
            onChange={(id) => setActiveTradingAccountId(id)}
            className="min-w-[140px] max-w-[220px]"
            ariaLabel="Trading account"
            options={accountOptions}
          />
          {isExchangeMode && activeExchangeAccount && (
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
              <span
                className="text-[10px] font-semibold px-1.5 h-6 rounded inline-flex items-center shrink-0"
                style={{
                  backgroundColor: activeExchangeAccount.testnet
                    ? 'rgba(41, 98, 255, 0.14)'
                    : 'rgba(242, 54, 69, 0.16)',
                  color: activeExchangeAccount.testnet ? 'var(--tv-accent)' : 'var(--tv-down)',
                }}
              >
                {activeExchangeAccount.testnet ? 'TEST' : 'LIVE'}
              </span>
              <button
                type="button"
                disabled={exchangeSyncing}
                onClick={() => void refreshActiveExchangeSnapshot()}
                title={t(locale, 'exchange.refresh')}
                className="tv-modal-close !w-7 !h-7"
              >
                <IconReset size={13} className={exchangeSyncing ? 'animate-spin' : ''} />
              </button>
            </>
          )}
          {!isExchangeMode && (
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
            className="tv-btn h-7 px-2.5 text-[11.5px] font-medium"
            style={{
              backgroundColor: 'var(--tv-accent-soft)',
              border: '1px solid var(--tv-accent)',
              color: 'var(--tv-accent)',
            }}
          >
            {t(locale, 'exchange.manageApi')}
          </button>

          {tab === 'positions' && (
            <>
              <div className="tv-divider-v !h-4 !mx-0.5" />
              <label
                className="inline-flex items-center gap-1.5 cursor-pointer text-[12px] whitespace-nowrap"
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
              <button
                type="button"
                disabled={allPositions.length === 0}
                onClick={handleCloseAll}
                className="tv-btn h-7 px-2.5 text-[11.5px] font-medium disabled:opacity-40 whitespace-nowrap"
                style={{
                  border: '1px solid var(--tv-border)',
                  color: allPositions.length > 0 ? 'var(--tv-down)' : 'var(--tv-text-sec)',
                }}
              >
                {t(locale, 'pos.closeAll')}
              </button>
            </>
          )}
        </div>
      </div>

      {/* Main Content */}
      <div className="flex-1 min-h-0 overflow-auto px-3.5 pt-1.5 pb-2.5 text-[12px] tabular-nums">
        <div
          key={`${tab}_${tab === 'positions' ? viewMode : 'list'}`}
          ref={contentInnerRef}
          className="tv-animate-pull-down"
        >
        {tab === 'positions' &&
          (visiblePositions.length === 0 ? (
            <div className="py-8 text-center text-[13px]" style={{ color: 'var(--tv-text-sec)' }}>
              {t(locale, 'paper.noPositions')}
            </div>
          ) : viewMode === 'detailed' ? (
            <div className="flex flex-col gap-2.5">
              {visiblePositions.map((pos) => (
                <DetailedPositionCard
                  key={pos.id}
                  pos={pos}
                  locale={locale}
                  onSelectSymbol={setActiveSymbol}
                  onEditTpSl={setTpSlTarget}
                  onFlashClose={handleFlashClose}
                  onLimitClose={(p, price, q) => void handleLimitClose(p, price, q)}
                  onReverse={handleReverse}
                />
              ))}
            </div>
          ) : (
            <table className="w-full text-left border-collapse min-w-[920px]">
              <thead>
                <tr className="text-[11px]" style={{ color: 'var(--tv-text-sec)' }}>
                  <th className="py-1.5 pl-2.5 font-normal">{t(locale, 'paper.colSymbol')}</th>
                  <th className="py-1.5 font-normal">{t(locale, 'paper.colQty')}</th>
                  <th className="py-1.5 font-normal">{t(locale, 'pos.colValue')}</th>
                  <th className="py-1.5 font-normal">{t(locale, 'pos.colEntryMark')}</th>
                  <th className="py-1.5 font-normal">{t(locale, 'exchange.colLiq')}</th>
                  <th className="py-1.5 font-normal">{t(locale, 'pos.colMarginIm')}</th>
                  <th className="py-1.5 font-normal">{t(locale, 'paper.colPnl')}</th>
                  <th className="py-1.5 font-normal">{t(locale, 'pos.colRealized')}</th>
                  <th className="py-1.5 font-normal">{t(locale, 'pos.colTpSl')}</th>
                  <th className="py-1.5 font-normal text-right pr-2">{t(locale, 'paper.closePos')}</th>
                </tr>
              </thead>
              <tbody>
                {visiblePositions.map((pos) => {
                  const isLong = pos.side === 'long';
                  const sideColor = isLong ? 'var(--tv-up)' : 'var(--tv-down)';
                  const value =
                    pos.positionValue ?? pos.quantity * (pos.markPrice || pos.entryPrice);
                  return (
                    <tr
                      key={pos.id}
                      className="hover:bg-[var(--tv-hover)] transition-colors"
                      style={{ borderTop: '1px solid var(--tv-border)' }}
                    >
                      <td
                        className="py-2.5 pl-2.5"
                        style={{ borderLeft: `3px solid ${sideColor}` }}
                      >
                        <button
                          type="button"
                          onClick={() => setActiveSymbol(pos.symbol)}
                          className="flex flex-col gap-0.5 bg-transparent border-0 p-0 cursor-pointer text-left"
                          style={{ color: 'var(--tv-text)' }}
                        >
                          <div className="flex items-center gap-1.5">
                            <CoinIcon symbol={pos.symbol} size={16} />
                            <span className="font-semibold text-[12.5px]">{pos.symbol}</span>
                          </div>
                          <span className="text-[10.5px]" style={{ color: sideColor }}>
                            {pos.marginMode === 'isolated'
                              ? t(locale, 'exchange.marginIsolated')
                              : t(locale, 'exchange.marginCross')}
                            {pos.leverage ? ` ${pos.leverage}x` : ''}
                          </span>
                        </button>
                      </td>
                      <td className="py-2.5 font-medium" style={{ color: sideColor }}>
                        {isLong ? '' : '-'}
                        {pos.quantity}
                      </td>
                      <td className="py-2.5">{fmtMoney(value)} USDT</td>
                      <td className="py-2.5 leading-tight">
                        <div>{fmtPrice(pos.entryPrice)}</div>
                        <div className="text-[11px]" style={{ color: 'var(--tv-text-sec)' }}>
                          {fmtPrice(pos.markPrice)}
                        </div>
                      </td>
                      <td className="py-2.5 font-medium" style={{ color: '#F59E0B' }}>
                        {fmtPrice(pos.liquidationPrice)}
                      </td>
                      <td className="py-2.5 leading-tight">
                        <div>{pos.initialMargin !== undefined ? `${fmtMoney(pos.initialMargin)}` : '--'}</div>
                        <div className="text-[10.5px]" style={{ color: 'var(--tv-text-sec)' }}>
                          {pos.maintenanceMargin !== undefined ? `MM ${fmtMoney(pos.maintenanceMargin)}` : ''}
                        </div>
                      </td>
                      <td
                        className="py-2.5 font-medium leading-tight"
                        style={{ color: pos.unrealizedPnl >= 0 ? 'var(--tv-up)' : 'var(--tv-down)' }}
                      >
                        <div>
                          {pos.unrealizedPnl >= 0 ? '+' : ''}
                          {pos.unrealizedPnl.toFixed(2)} USDT
                        </div>
                        <div className="text-[10.5px]">
                          ({pos.unrealizedPnlPercent >= 0 ? '+' : ''}
                          {pos.unrealizedPnlPercent.toFixed(2)}%)
                        </div>
                      </td>
                      <td
                        className="py-2.5"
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
                          onClick={() => setTpSlTarget(pos)}
                          className="tv-btn h-6 px-2 text-[11px]"
                          style={{
                            border: '1px solid var(--tv-border)',
                            color: pos.takeProfit || pos.stopLoss ? 'var(--tv-text)' : 'var(--tv-text-sec)',
                          }}
                        >
                          {pos.takeProfit || pos.stopLoss
                            ? `${pos.takeProfit ? fmtPrice(pos.takeProfit) : '-'}/${pos.stopLoss ? fmtPrice(pos.stopLoss) : '-'}`
                            : `+ ${t(locale, 'pos.addTpSl')}`}
                        </button>
                      </td>
                      <td className="py-2.5 pr-2 text-right">
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => handleReverse(pos)}
                            className="tv-btn h-6 px-2 text-[11px]"
                            style={{ border: '1px solid var(--tv-border)' }}
                          >
                            {t(locale, 'pos.reverse')}
                          </button>
                          <button
                            type="button"
                            onClick={() => setLimitCloseTarget(pos)}
                            className="tv-btn h-6 px-2 text-[11px]"
                            style={{ border: '1px solid var(--tv-border)' }}
                          >
                            {t(locale, 'pos.limitShort')}
                          </button>
                          <button
                            type="button"
                            onClick={() => handleFlashClose(pos)}
                            className="tv-btn h-6 px-2 text-[11px] font-medium"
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

        {tab === 'orders' && (
          <div className="flex flex-col gap-2">
            {openOrdersCount === 0 ? (
              <div className="py-8 text-center text-[13px]" style={{ color: 'var(--tv-text-sec)' }}>
                {t(locale, 'paper.noOrders')}
              </div>
            ) : (
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="text-[11px]" style={{ color: 'var(--tv-text-sec)' }}>
                    <th className="py-1.5 font-normal">{t(locale, 'paper.colSymbol')}</th>
                    <th className="py-1.5 font-normal">{t(locale, 'paper.colType')}</th>
                    <th className="py-1.5 font-normal">{t(locale, 'paper.colSide')}</th>
                    <th className="py-1.5 font-normal">{t(locale, 'paper.colQty')}</th>
                    <th className="py-1.5 font-normal">{t(locale, 'paper.colPrice')}</th>
                    <th></th>
                  </tr>
                </thead>
                <tbody>
                  {isExchangeMode
                    ? (activeSnapshot?.openOrders ?? []).map((ord) => (
                        <tr key={ord.id} style={{ borderTop: '1px solid var(--tv-border)' }}>
                          <td className="py-2 font-semibold">{ord.symbol}</td>
                          <td className="uppercase">{ord.type}</td>
                          <td style={{ color: ord.side === 'buy' ? 'var(--tv-up)' : 'var(--tv-down)' }}>
                            {ord.side.toUpperCase()}
                          </td>
                          <td>
                            {ord.filledQuantity}/{ord.quantity}
                          </td>
                          <td>{fmtPrice(ord.price ?? ord.stopPrice)}</td>
                          <td className="text-right">
                            <button
                              type="button"
                              onClick={() => {
                                void cancelExchangeOrder({
                                  symbol: ord.exchangeSymbol || ord.symbol,
                                  orderId: ord.id,
                                  marketType: ord.marketType,
                                })
                                  .then(() =>
                                    pushToast(t(locale, 'exchange.cancelSubmitted'), ord.symbol, 'info'),
                                  )
                                  .catch((err) =>
                                    pushToast(
                                      t(locale, 'exchange.orderFailed'),
                                      err instanceof Error ? err.message : String(err),
                                      'alert',
                                    ),
                                  );
                              }}
                              className="tv-btn h-6 px-2.5 text-[11.5px]"
                            >
                              {t(locale, 'paper.cancelOrder')}
                            </button>
                          </td>
                        </tr>
                      ))
                    : paperOpenOrders.map((ord) => (
                        <tr key={ord.id} style={{ borderTop: '1px solid var(--tv-border)' }}>
                          <td className="py-2 font-semibold">{ord.symbol}</td>
                          <td className="uppercase">{ord.type}</td>
                          <td style={{ color: ord.side === 'buy' ? 'var(--tv-up)' : 'var(--tv-down)' }}>
                            {ord.side.toUpperCase()}
                          </td>
                          <td>{ord.quantity}</td>
                          <td>{fmtPrice(ord.price ?? ord.stopPrice)}</td>
                          <td className="text-right">
                            <button
                              type="button"
                              onClick={() => {
                                paperEngine.cancelOrder(ord.id);
                                syncPaperAccount();
                              }}
                              className="tv-btn h-6 px-2.5 text-[11.5px]"
                            >
                              {t(locale, 'paper.cancelOrder')}
                            </button>
                          </td>
                        </tr>
                      ))}
                </tbody>
              </table>
            )}
          </div>
        )}

        {tab === 'balances' &&
          isExchangeMode &&
          (balancesCount === 0 ? (
            <div className="py-8 text-center text-[13px]" style={{ color: 'var(--tv-text-sec)' }}>
              {t(locale, 'exchange.noBalances')}
            </div>
          ) : (
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="text-[11px]" style={{ color: 'var(--tv-text-sec)' }}>
                  <th className="py-1.5 font-normal">{t(locale, 'exchange.colAsset')}</th>
                  <th className="py-1.5 font-normal">{t(locale, 'exchange.colFree')}</th>
                  <th className="py-1.5 font-normal">{t(locale, 'exchange.colLocked')}</th>
                  <th className="py-1.5 font-normal">{t(locale, 'exchange.colTotal')}</th>
                  <th className="py-1.5 font-normal">{t(locale, 'paper.colPnl')}</th>
                </tr>
              </thead>
              <tbody>
                {(activeSnapshot?.balances ?? []).map((b) => (
                  <tr key={b.asset} style={{ borderTop: '1px solid var(--tv-border)' }}>
                    <td className="py-2 font-semibold">{b.asset}</td>
                    <td>{b.free.toFixed(4)}</td>
                    <td>{b.locked.toFixed(4)}</td>
                    <td>{b.total.toFixed(4)}</td>
                    <td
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
                ))}
              </tbody>
            </table>
          ))}

        {tab === 'history' &&
          (tradesCount === 0 ? (
            <div className="py-8 text-center text-[13px]" style={{ color: 'var(--tv-text-sec)' }}>
              {t(locale, 'paper.noTrades')}
            </div>
          ) : (
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="text-[11px]" style={{ color: 'var(--tv-text-sec)' }}>
                  <th className="py-1.5 font-normal">{t(locale, 'paper.colTime')}</th>
                  <th className="py-1.5 font-normal">{t(locale, 'paper.colSymbol')}</th>
                  <th className="py-1.5 font-normal">{t(locale, 'paper.colSide')}</th>
                  <th className="py-1.5 font-normal">{t(locale, 'paper.colQty')}</th>
                  <th className="py-1.5 font-normal">{t(locale, 'paper.colPrice')}</th>
                  {isExchangeMode && (
                    <th className="py-1.5 font-normal">{t(locale, 'exchange.colFee')}</th>
                  )}
                  <th className="py-1.5 font-normal">{t(locale, 'paper.colRealized')}</th>
                </tr>
              </thead>
              <tbody>
                {isExchangeMode
                  ? (activeSnapshot?.recentTrades ?? []).slice(0, 50).map((tr) => (
                      <tr key={tr.id} style={{ borderTop: '1px solid var(--tv-border)' }}>
                        <td className="py-2" style={{ color: 'var(--tv-text-sec)' }}>
                          {new Date(tr.timestamp).toLocaleTimeString()}
                        </td>
                        <td className="font-semibold">{tr.symbol}</td>
                        <td style={{ color: tr.side === 'buy' ? 'var(--tv-up)' : 'var(--tv-down)' }}>
                          {tr.side.toUpperCase()}
                        </td>
                        <td>{tr.quantity}</td>
                        <td>{fmtPrice(tr.price)}</td>
                        <td style={{ color: 'var(--tv-text-sec)' }}>
                          {tr.fee.toFixed(4)} {tr.feeAsset ?? ''}
                        </td>
                        <td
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
                    ))
                  : paperAccount.trades.slice(0, 50).map((tr) => (
                      <tr key={tr.id} style={{ borderTop: '1px solid var(--tv-border)' }}>
                        <td className="py-2" style={{ color: 'var(--tv-text-sec)' }}>
                          {new Date(tr.timestamp).toLocaleTimeString()}
                        </td>
                        <td className="font-semibold">{tr.symbol}</td>
                        <td style={{ color: tr.side === 'buy' ? 'var(--tv-up)' : 'var(--tv-down)' }}>
                          {tr.side.toUpperCase()}
                        </td>
                        <td>{tr.quantity}</td>
                        <td>{fmtPrice(tr.price)}</td>
                        <td
                          style={{
                            color: tr.realizedPnl >= 0 ? 'var(--tv-up)' : 'var(--tv-down)',
                          }}
                        >
                          {tr.realizedPnl >= 0 ? '+' : ''}
                          {tr.realizedPnl.toFixed(2)}
                        </td>
                      </tr>
                    ))}
              </tbody>
            </table>
          ))}
        </div>
      </div>

      <TpSlModal
        position={tpSlTarget}
        isPaper={!isExchangeMode}
        locale={locale}
        onClose={() => setTpSlTarget(null)}
        onSave={handleSaveTpSl}
      />
      <LimitCloseModal
        position={limitCloseTarget}
        locale={locale}
        onClose={() => setLimitCloseTarget(null)}
        onSubmit={handleLimitClose}
      />
      <ActionConfirmModal
        state={confirmState}
        locale={locale}
        onClose={() => setConfirmState(null)}
      />
    </div>
  );
}
