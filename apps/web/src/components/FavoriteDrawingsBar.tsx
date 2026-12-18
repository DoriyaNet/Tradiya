import { useEffect, useRef, useState } from 'react';
import type { ReactElement } from 'react';
import type { DrawingType } from '@tradiya/shared';

export interface FavoriteDrawingsBarProps {
  favorites: DrawingType[];
  activeTool: DrawingType | null;
  onSelectTool: (tool: DrawingType | null) => void;
  onRemoveFavorite: (tool: DrawingType) => void;
}

interface ToolMeta {
  short: string;
  title: string;
  renderIcon: () => ReactElement;
}

const TOOL_META: Record<DrawingType, ToolMeta> = {
  trendline: {
    short: 'TL',
    title: 'Trend Line',
    renderIcon: () => (
      <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round">
        <circle cx="6" cy="17" r="2" />
        <circle cx="18" cy="7" r="2" />
        <path d="M7.6 15.7L16.4 8.3" />
      </svg>
    ),
  },
  ray: {
    short: 'Ray',
    title: 'Ray',
    renderIcon: () => (
      <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round">
        <circle cx="6" cy="17" r="2" />
        <path d="M7.6 15.7L20 5" />
      </svg>
    ),
  },
  extended_line: {
    short: 'Ext',
    title: 'Extended Line',
    renderIcon: () => (
      <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round">
        <path d="M3 19L21 5" />
        <circle cx="9" cy="14.3" r="1.6" fill="currentColor" />
        <circle cx="15" cy="9.7" r="1.6" fill="currentColor" />
      </svg>
    ),
  },
  hline: {
    short: 'HLine',
    title: 'Horizontal Line',
    renderIcon: () => (
      <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round">
        <path d="M3 12h18" />
        <circle cx="12" cy="12" r="2" fill="currentColor" />
      </svg>
    ),
  },
  vline: {
    short: 'VLine',
    title: 'Vertical Line',
    renderIcon: () => (
      <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round">
        <path d="M12 3v18" />
        <circle cx="12" cy="12" r="2" fill="currentColor" />
      </svg>
    ),
  },
  channel: {
    short: 'Ch',
    title: 'Parallel Channel',
    renderIcon: () => (
      <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round">
        <path d="M4 15L18 5M6 19L20 9" />
      </svg>
    ),
  },
  fib_retracement: {
    short: 'Fib',
    title: 'Fib Retracement',
    renderIcon: () => (
      <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round">
        <path d="M4 6h16M4 12h16M4 18h16" />
      </svg>
    ),
  },
  rect: {
    short: 'Rect',
    title: 'Rectangle',
    renderIcon: () => (
      <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinejoin="round">
        <rect x="4" y="6" width="16" height="12" rx="1" />
      </svg>
    ),
  },
  price_range: {
    short: 'Rng',
    title: 'Price Range',
    renderIcon: () => (
      <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
        <path d="M5 17V7h14v10M12 7v10m-3-3l3 3 3-3" />
      </svg>
    ),
  },
  text: {
    short: 'Txt',
    title: 'Text Annotation',
    renderIcon: () => (
      <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round">
        <path d="M5 6h14M12 6v13M9 19h6" />
      </svg>
    ),
  },
  arrow: {
    short: 'Arr',
    title: 'Arrow',
    renderIcon: () => (
      <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
        <path d="M5 19L19 5M11 5h8v8" />
      </svg>
    ),
  },
};

export function FavoriteDrawingsBar({
  favorites,
  activeTool,
  onSelectTool,
  onRemoveFavorite,
}: FavoriteDrawingsBarProps) {
  const barRef = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ x: number; y: number }>(() => ({
    x: typeof window !== 'undefined' ? Math.max(320, Math.round(window.innerWidth * 0.42)) : 460,
    y: 44,
  }));
  const dragRef = useRef<{
    startX: number;
    startY: number;
    originX: number;
    originY: number;
  } | null>(null);

  useEffect(() => {
    const handleMouseMove = (e: MouseEvent) => {
      const drag = dragRef.current;
      if (!drag) return;
      const el = barRef.current;
      const width = el?.offsetWidth ?? 260;
      const height = el?.offsetHeight ?? 34;
      const maxX = Math.max(8, window.innerWidth - width - 8);
      const maxY = Math.max(8, window.innerHeight - height - 8);
      const nextX = Math.min(Math.max(8, drag.originX + (e.clientX - drag.startX)), maxX);
      const nextY = Math.min(Math.max(8, drag.originY + (e.clientY - drag.startY)), maxY);
      setPos({ x: nextX, y: nextY });
    };

    const handleMouseUp = () => {
      dragRef.current = null;
    };

    window.addEventListener('mousemove', handleMouseMove);
    window.addEventListener('mouseup', handleMouseUp);
    return () => {
      window.removeEventListener('mousemove', handleMouseMove);
      window.removeEventListener('mouseup', handleMouseUp);
    };
  }, []);

  if (favorites.length === 0) return null;

  const startDrag = (e: React.MouseEvent) => {
    e.preventDefault();
    dragRef.current = {
      startX: e.clientX,
      startY: e.clientY,
      originX: pos.x,
      originY: pos.y,
    };
  };

  return (
    <div
      ref={barRef}
      className="tv-popover fixed z-40 flex items-center gap-0.5 px-1.5 py-1 rounded-full select-none"
      style={{ left: pos.x, top: pos.y }}
    >
      {/* Drag Handle */}
      <button
        type="button"
        onMouseDown={startDrag}
        title="Drag Favorite Drawings Toolbar"
        aria-label="Drag toolbar"
        className="flex items-center justify-center w-4 h-6 border-0 bg-transparent cursor-grab active:cursor-grabbing p-0"
        style={{ color: 'var(--tv-text-sec)' }}
      >
        <svg width="10" height="14" viewBox="0 0 10 14" fill="currentColor">
          <circle cx="3" cy="3" r="1.1" />
          <circle cx="7" cy="3" r="1.1" />
          <circle cx="3" cy="7" r="1.1" />
          <circle cx="7" cy="7" r="1.1" />
          <circle cx="3" cy="11" r="1.1" />
          <circle cx="7" cy="11" r="1.1" />
        </svg>
      </button>

      <div
        className="w-[1px] h-4 mx-0.5"
        style={{ backgroundColor: 'var(--tv-border)' }}
      />

      {favorites.map((tool) => {
        const meta = TOOL_META[tool];
        const isActive = activeTool === tool;
        return (
          <div key={tool} className="relative group flex items-center">
            <button
              type="button"
              title={`${meta.title} (Right-click to unpin)`}
              onClick={() => onSelectTool(isActive ? null : tool)}
              onContextMenu={(e) => {
                e.preventDefault();
                onRemoveFavorite(tool);
              }}
              className={`tv-btn h-6 px-2 text-[11px] rounded-full ${
                isActive ? 'is-active' : ''
              }`}
            >
              {meta.renderIcon()}
              <span>{meta.short}</span>
            </button>
            <button
              type="button"
              title={`Unpin ${meta.title}`}
              aria-label={`Unpin ${meta.title}`}
              onClick={(e) => {
                e.stopPropagation();
                onRemoveFavorite(tool);
              }}
              className="hidden group-hover:flex items-center justify-center absolute -top-1 -right-1 w-3.5 h-3.5 rounded-full border-0 text-[9px] leading-none cursor-pointer"
              style={{
                backgroundColor: 'var(--tv-hover)',
                color: 'var(--tv-text-sec)',
                border: '1px solid var(--tv-border)',
              }}
            >
              ×
            </button>
          </div>
        );
      })}
    </div>
  );
}
