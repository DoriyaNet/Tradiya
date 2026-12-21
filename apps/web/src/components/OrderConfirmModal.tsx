import { useEffect } from 'react';
import type {
  ExchangeAccountProfile,
  ExchangePlaceOrderRequest,
  Locale,
} from '@tradiya/shared';
import { getExchangeBrokerMeta } from '@tradiya/exchange-trading';
import { t } from '../i18n/translations';
import { useAnimatedPresence, useRetainedValue } from '../hooks/useAnimatedPresence';
import { IconClose } from './Icons';

export interface PendingOrderConfirm {
  account: ExchangeAccountProfile;
  request: ExchangePlaceOrderRequest;
  referencePrice: number;
  existingPositionLeverage?: number;
}

interface OrderConfirmModalProps {
  pending: PendingOrderConfirm | null;
  locale: Locale;
  submitting?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}

export function OrderConfirmModal({
  pending,
  locale,
  submitting = false,
  onConfirm,
  onCancel,
}: OrderConfirmModalProps) {
  const open = pending !== null;
  const { mounted, exiting } = useAnimatedPresence(open, 150);
  const current = useRetainedValue(pending, mounted);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !submitting) {
        onCancel();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, submitting, onCancel]);

  if (!mounted || !current) return null;

  const { account, request, referencePrice, existingPositionLeverage } = current;
  const meta = getExchangeBrokerMeta(account.exchange);
  const isBuy = request.side === 'buy';
  const willChangePositionLeverage =
    existingPositionLeverage !== undefined &&
    request.marketType === 'futures' &&
    request.leverage !== undefined &&
    request.leverage !== existingPositionLeverage &&
    !request.reduceOnly;
  const execPrice =
    request.type === 'market'
      ? referencePrice
      : (request.price ?? request.stopPrice ?? referencePrice);
  const notional = execPrice > 0 ? execPrice * request.quantity : 0;

  return (
    <div
      className={`tv-modal-backdrop fixed inset-0 z-[70] flex items-center justify-center p-4 ${
        exiting ? 'tv-animate-backdrop-out' : 'tv-animate-backdrop'
      }`}
      onMouseDown={() => {
        if (!submitting) onCancel();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={t(locale, 'exchange.confirmTitle')}
        className={`tv-modal-glass w-[430px] max-w-[94vw] overflow-hidden flex flex-col ${
          exiting ? 'tv-animate-modal-out' : 'tv-animate-modal'
        }`}
        onMouseDown={(e) => e.stopPropagation()}
      >
        <div
          className="h-13 px-5 flex items-center justify-between"
          style={{ borderBottom: '1px solid var(--tv-glass-border)' }}
        >
          <span className="font-semibold text-[16px]">
            {t(locale, 'exchange.confirmTitle')}
          </span>
          <button
            type="button"
            disabled={submitting}
            onClick={onCancel}
            className="tv-modal-close"
            aria-label={t(locale, 'common.close')}
          >
            <IconClose size={17} />
          </button>
        </div>

        <div className="p-5 flex flex-col gap-3.5 text-[13px]">
          <div
            className="px-3 py-2 rounded-lg text-[12px] font-medium"
            style={{
              backgroundColor: account.testnet
                ? 'rgba(41, 98, 255, 0.12)'
                : 'rgba(242, 54, 69, 0.14)',
              border: `1px solid ${
                account.testnet ? 'rgba(41, 98, 255, 0.35)' : 'rgba(242, 54, 69, 0.45)'
              }`,
              color: account.testnet ? 'var(--tv-accent)' : 'var(--tv-down)',
            }}
          >
            {account.testnet
              ? t(locale, 'exchange.confirmWarnTestnet')
              : t(locale, 'exchange.confirmWarnLive')}
          </div>

          {willChangePositionLeverage && (
            <div
              className="px-3 py-2 rounded-lg text-[12px] font-medium"
              style={{
                backgroundColor: 'rgba(245, 158, 11, 0.14)',
                border: '1px solid rgba(245, 158, 11, 0.45)',
                color: '#F59E0B',
              }}
            >
              {locale === 'zh-CN'
                ? `注意：交易所合约杠杆按标的共享。提交本订单将同时把现有持仓杠杆从 ${existingPositionLeverage}x 修改为 ${request.leverage}x。`
                : `Note: Futures leverage is shared per symbol on the exchange. Submitting this order will also change your open position leverage from ${existingPositionLeverage}x to ${request.leverage}x.`}
            </div>
          )}

          <div
            className="rounded-lg p-3.5 flex flex-col gap-2 tabular-nums"
            style={{
              backgroundColor: 'var(--tv-glass-subtle)',
              border: '1px solid var(--tv-glass-border)',
            }}
          >
            <Row label={locale === 'zh-CN' ? '交易所账户' : 'Account'}>
              <span className="font-semibold">
                {meta.name} · {account.label}
              </span>
            </Row>
            <Row label={locale === 'zh-CN' ? '环境' : 'Env'}>
              <span
                className="text-[11px] font-semibold px-1.5 py-0.5 rounded"
                style={{
                  backgroundColor: account.testnet
                    ? 'rgba(41, 98, 255, 0.14)'
                    : 'rgba(242, 54, 69, 0.16)',
                  color: account.testnet ? 'var(--tv-accent)' : 'var(--tv-down)',
                }}
              >
                {account.testnet
                  ? t(locale, 'exchange.testnet')
                  : t(locale, 'exchange.live')}
              </span>
            </Row>
            <Row label={t(locale, 'paper.colSymbol')}>
              <span className="font-semibold">{request.symbol}</span>
            </Row>
            <Row label={t(locale, 'paper.colSide')}>
              <span
                className="font-semibold"
                style={{ color: isBuy ? 'var(--tv-up)' : 'var(--tv-down)' }}
              >
                {isBuy ? t(locale, 'paper.buyLong') : t(locale, 'paper.sellShort')}
              </span>
            </Row>
            <Row label={t(locale, 'paper.colType')}>
              <span className="uppercase">{t(locale, `paper.${request.type}`)}</span>
            </Row>
            <Row label={t(locale, 'paper.colQty')}>
              <span className="font-semibold">{request.quantity}</span>
            </Row>
            <Row label={t(locale, 'paper.colPrice')}>
              <span>
                {request.type === 'market'
                  ? `${t(locale, 'paper.market')} (~${execPrice.toFixed(2)})`
                  : execPrice.toFixed(2)}
              </span>
            </Row>
            {request.marketType === 'futures' && (
              <Row label={t(locale, 'exchange.leverage')}>
                <span>
                  {request.marginMode === 'isolated'
                    ? t(locale, 'exchange.marginIsolated')
                    : t(locale, 'exchange.marginCross')}{' '}
                  · {request.leverage ?? 1}x
                </span>
              </Row>
            )}
            {request.reduceOnly && (
              <Row label={t(locale, 'exchange.reduceOnly')}>
                <span style={{ color: 'var(--tv-accent)' }}>ON</span>
              </Row>
            )}
            {(request.takeProfit || request.stopLoss) && (
              <Row label="TP / SL">
                <span>
                  {request.takeProfit ?? '-'} / {request.stopLoss ?? '-'}
                </span>
              </Row>
            )}
            <Row label={t(locale, 'exchange.estNotional')}>
              <span className="font-semibold">
                ${notional.toLocaleString('en-US', { maximumFractionDigits: 2 })}
              </span>
            </Row>
          </div>

          <div className="flex justify-end gap-2.5 pt-1">
            <button
              type="button"
              disabled={submitting}
              onClick={onCancel}
              className="tv-btn h-9 px-4 text-[13px]"
              style={{ border: '1px solid var(--tv-glass-border)' }}
            >
              {t(locale, 'exchange.cancel')}
            </button>
            <button
              type="button"
              disabled={submitting}
              onClick={onConfirm}
              className="h-9 px-5 rounded-md border-0 font-semibold text-[13px] text-white cursor-pointer disabled:opacity-50"
              style={{
                backgroundColor: isBuy ? 'var(--tv-up)' : 'var(--tv-down)',
              }}
            >
              {submitting ? '...' : t(locale, 'exchange.confirmSubmit')}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-3">
      <span style={{ color: 'var(--tv-text-sec)' }}>{label}</span>
      <span>{children}</span>
    </div>
  );
}
