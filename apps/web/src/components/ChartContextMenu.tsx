import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { DrawingObject, Locale } from '@tradiya/shared';
import { t } from '../i18n/translations';
import { useWorkspaceStore } from '../stores/workspaceStore';

export interface ChartContextMenuProps {
  x: number;
  y: number;
  price: number | null;
  symbol: string;
  drawing: DrawingObject | null;
  locale?: Locale;
  onAddAlertAtPrice: (price: number) => void;
  onPlaceLimitOrder: (side: 'buy' | 'sell', price: number) => void;
  onResetView: () => void;
  onCopyPrice: (price: number) => void;
  onEditDrawing: (drawing: DrawingObject) => void;
  onToggleLockDrawing: (id: string) => void;
  onCloneDrawing: (id: string) => void;
  onDeleteDrawing: (id: string) => void;
  onOpenSettings: () => void;
  onClose: () => void;
  exiting?: boolean;
}

function formatPrice(price: number): string {
  const abs = Math.abs(price);
  if (abs >= 1000) return price.toFixed(2);
  if (abs >= 1) return price.toFixed(4);
  return price.toFixed(6);
}

export function ChartContextMenu({
  x,
  y,
  price,
  symbol,
  drawing,
  locale: localeProp,
  onAddAlertAtPrice,
  onPlaceLimitOrder,
  onResetView,
  onCopyPrice,
  onEditDrawing,
  onToggleLockDrawing,
  onCloneDrawing,
  onDeleteDrawing,
  onOpenSettings,
  onClose,
  exiting = false,
}: ChartContextMenuProps) {
  const storeLocale = useWorkspaceStore((s) => s.appearance.locale);
  const locale = localeProp ?? storeLocale ?? 'zh-CN';
  const isZh = locale === 'zh-CN';

  const menuRef = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ left: number; top: number }>({
    left: x,
    top: y,
  });

  useLayoutEffect(() => {
    const el = menuRef.current;
    const width = el?.offsetWidth ?? 232;
    const height = el?.offsetHeight ?? 320;
    const margin = 8;
    const maxLeft = Math.max(margin, window.innerWidth - width - margin);
    const maxTop = Math.max(margin, window.innerHeight - height - margin);
    setPos({
      left: Math.min(Math.max(margin, x), maxLeft),
      top: Math.min(Math.max(margin, y), maxTop),
    });
  }, [x, y, price, drawing]);

  useEffect(() => {
    if (exiting) return;
    const handleMouseDown = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        onClose();
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('mousedown', handleMouseDown);
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('mousedown', handleMouseDown);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [onClose, exiting]);

  const hasValidPrice = price !== null && Number.isFinite(price);
  const priceLabel = hasValidPrice ? formatPrice(price) : '';

  const itemClass =
    'tv-btn w-full justify-between px-3 h-8 rounded text-[13px] font-normal';

  return (
    <div
      ref={menuRef}
      role="menu"
      onContextMenu={(e) => e.preventDefault()}
      className={`tv-popover fixed z-[60] w-[280px] py-1.5 px-1.5 flex flex-col gap-0.5 select-none ${
        exiting ? 'tv-animate-popover-out' : 'tv-animate-popover'
      }`}
      style={{ left: pos.left, top: pos.top }}
    >
      {hasValidPrice && (
        <>
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              onAddAlertAtPrice(price);
              onClose();
            }}
            className={itemClass}
          >
            <span className="truncate">
              {isZh
                ? `${t(locale, 'ctx.addAlert')} · ${symbol}`
                : `${t(locale, 'ctx.addAlert')} on ${symbol}`}
            </span>
            <span
              className="tabular-nums text-[12px]"
              style={{ color: 'var(--tv-text-sec)' }}
            >
              {priceLabel}
            </span>
          </button>

          <button
            type="button"
            role="menuitem"
            onClick={() => {
              onPlaceLimitOrder('buy', price);
              onClose();
            }}
            className={itemClass}
          >
            <span style={{ color: 'var(--tv-up)' }}>
              {t(locale, 'ctx.buyLimit')}
            </span>
            <span className="tabular-nums text-[12px]" style={{ color: 'var(--tv-up)' }}>
              @ {priceLabel}
            </span>
          </button>

          <button
            type="button"
            role="menuitem"
            onClick={() => {
              onPlaceLimitOrder('sell', price);
              onClose();
            }}
            className={itemClass}
          >
            <span style={{ color: 'var(--tv-down)' }}>
              {t(locale, 'ctx.sellLimit')}
            </span>
            <span className="tabular-nums text-[12px]" style={{ color: 'var(--tv-down)' }}>
              @ {priceLabel}
            </span>
          </button>

          <button
            type="button"
            role="menuitem"
            onClick={() => {
              onCopyPrice(price);
              onClose();
            }}
            className={itemClass}
          >
            <span>{t(locale, 'ctx.copyPrice')}</span>
            <span
              className="tabular-nums text-[12px]"
              style={{ color: 'var(--tv-text-sec)' }}
            >
              {priceLabel}
            </span>
          </button>

          <div
            className="my-1 h-[1px]"
            style={{ backgroundColor: 'var(--tv-border)' }}
          />
        </>
      )}

      {drawing && (
        <>
          <div
            className="px-2.5 py-0.5 text-[10px] uppercase tracking-wide"
            style={{ color: 'var(--tv-text-sec)' }}
          >
            {isZh ? '画线' : 'Drawing'} ({t(locale, `tool.${drawing.type}`)})
          </div>

          <button
            type="button"
            role="menuitem"
            onClick={() => {
              onEditDrawing(drawing);
              onClose();
            }}
            className={itemClass}
          >
            <span>{t(locale, 'ctx.editDrawing')}</span>
          </button>

          <button
            type="button"
            role="menuitem"
            onClick={() => {
              onToggleLockDrawing(drawing.id);
              onClose();
            }}
            className={itemClass}
          >
            <span>
              {drawing.locked
                ? t(locale, 'ctx.unlockDrawing')
                : t(locale, 'ctx.lockDrawing')}
            </span>
          </button>

          <button
            type="button"
            role="menuitem"
            onClick={() => {
              onCloneDrawing(drawing.id);
              onClose();
            }}
            className={itemClass}
          >
            <span>{t(locale, 'ctx.cloneDrawing')}</span>
          </button>

          <button
            type="button"
            role="menuitem"
            onClick={() => {
              onDeleteDrawing(drawing.id);
              onClose();
            }}
            className={itemClass}
            style={{ color: 'var(--tv-down)' }}
          >
            <span>{t(locale, 'ctx.deleteDrawing')}</span>
          </button>

          <div
            className="my-1 h-[1px]"
            style={{ backgroundColor: 'var(--tv-border)' }}
          />
        </>
      )}

      <button
        type="button"
        role="menuitem"
        onClick={() => {
          onResetView();
          onClose();
        }}
        className={itemClass}
      >
        <span>{t(locale, 'ctx.resetView')}</span>
      </button>

      <button
        type="button"
        role="menuitem"
        onClick={() => {
          onOpenSettings();
          onClose();
        }}
        className={itemClass}
      >
        <span>{t(locale, 'ctx.chartSettings')}</span>
      </button>
    </div>
  );
}
