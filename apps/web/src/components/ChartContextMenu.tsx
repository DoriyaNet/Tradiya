import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { DrawingObject } from '@tradiya/shared';

export interface ChartContextMenuProps {
  x: number;
  y: number;
  price: number | null;
  symbol: string;
  drawing: DrawingObject | null;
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
}: ChartContextMenuProps) {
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
  }, [onClose]);

  const hasValidPrice = price !== null && Number.isFinite(price);
  const priceLabel = hasValidPrice ? formatPrice(price) : '';

  const itemClass =
    'tv-btn w-full justify-between px-2.5 h-7 rounded text-[12px] font-normal';

  return (
    <div
      ref={menuRef}
      role="menu"
      onContextMenu={(e) => e.preventDefault()}
      className="tv-popover fixed z-[60] w-[236px] py-1.5 px-1 flex flex-col gap-0.5 select-none"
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
            <span className="truncate">Add Alert on {symbol}</span>
            <span
              className="tabular-nums text-[11px]"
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
            <span style={{ color: 'var(--tv-up)' }}>Buy Limit</span>
            <span className="tabular-nums text-[11px]" style={{ color: 'var(--tv-up)' }}>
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
            <span style={{ color: 'var(--tv-down)' }}>Sell Limit</span>
            <span className="tabular-nums text-[11px]" style={{ color: 'var(--tv-down)' }}>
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
            <span>Copy Price</span>
            <span
              className="tabular-nums text-[11px]"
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
            Drawing ({drawing.type.replace('_', ' ')})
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
            <span>Edit Properties...</span>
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
            <span>{drawing.locked ? 'Unlock Drawing' : 'Lock Drawing'}</span>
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
            <span>Clone Drawing</span>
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
            <span>Delete Drawing</span>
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
        <span>Reset Chart View</span>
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
        <span>Chart Settings...</span>
      </button>
    </div>
  );
}
