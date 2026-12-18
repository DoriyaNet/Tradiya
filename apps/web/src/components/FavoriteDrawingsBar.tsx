import { useEffect, useRef, useState } from 'react';
import type { ReactElement } from 'react';
import type { DrawingType, Locale } from '@tradiya/shared';
import { t } from '../i18n/translations';
import { useWorkspaceStore } from '../stores/workspaceStore';

export interface FavoriteDrawingsBarProps {
  favorites: DrawingType[];
  activeTool: DrawingType | null;
  locale?: Locale;
  onSelectTool: (tool: DrawingType | null) => void;
  onRemoveFavorite: (tool: DrawingType) => void;
}

interface ToolMeta {
  shortEn: string;
  shortZh: string;
  renderIcon: () => ReactElement;
}

const TOOL_META: Record<DrawingType, ToolMeta> = {
  trendline: {
    shortEn: 'TL',
    shortZh: '趋势',
    renderIcon: () => (
      <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round">
        <circle cx="6" cy="17" r="2" />
        <circle cx="18" cy="7" r="2" />
        <path d="M7.6 15.7L16.4 8.3" />
      </svg>
    ),
  },
  ray: {
    shortEn: 'Ray',
    shortZh: '射线',
    renderIcon: () => (
      <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round">
        <circle cx="6" cy="17" r="2" />
        <path d="M7.6 15.7L20 5" />
      </svg>
    ),
  },
  extended_line: {
    shortEn: 'Ext',
    shortZh: '延长',
    renderIcon: () => (
      <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round">
        <path d="M3 19L21 5" />
        <circle cx="9" cy="14.3" r="1.6" fill="currentColor" />
        <circle cx="15" cy="9.7" r="1.6" fill="currentColor" />
      </svg>
    ),
  },
  hline: {
    shortEn: 'HLine',
    shortZh: '水平',
    renderIcon: () => (
      <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round">
        <path d="M3 12h18" />
        <circle cx="12" cy="12" r="2" fill="currentColor" />
      </svg>
    ),
  },
  vline: {
    shortEn: 'VLine',
    shortZh: '垂直',
    renderIcon: () => (
      <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round">
        <path d="M12 3v18" />
        <circle cx="12" cy="12" r="2" fill="currentColor" />
      </svg>
    ),
  },
  channel: {
    shortEn: 'Ch',
    shortZh: '通道',
    renderIcon: () => (
      <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round">
        <path d="M4 15L18 5M6 19L20 9" />
      </svg>
    ),
  },
  fib_retracement: {
    shortEn: 'Fib',
    shortZh: '斐波',
    renderIcon: () => (
      <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round">
        <path d="M4 6h16M4 12h16M4 18h16" />
      </svg>
    ),
  },
  rect: {
    shortEn: 'Rect',
    shortZh: '矩形',
    renderIcon: () => (
      <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinejoin="round">
        <rect x="4" y="6" width="16" height="12" rx="1" />
      </svg>
    ),
  },
  price_range: {
    shortEn: 'Rng',
    shortZh: '测距',
    renderIcon: () => (
      <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
        <path d="M5 17V7h14v10M12 7v10m-3-3l3 3 3-3" />
      </svg>
    ),
  },
  text: {
    shortEn: 'Txt',
    shortZh: '文字',
    renderIcon: () => (
      <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round">
        <path d="M5 6h14M12 6v13M9 19h6" />
      </svg>
    ),
  },
  arrow: {
    shortEn: 'Arr',
    shortZh: '箭头',
    renderIcon: () => (
      <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
        <path d="M5 19L19 5M11 5h8v8" />
      </svg>
    ),
  },
};

export function FavoriteDrawingsBar({
  favorites,
  activeTool,
  locale: localeProp,
  onSelectTool,
  onRemoveFavorite,
}: FavoriteDrawingsBarProps) {
  const storeLocale = useWorkspaceStore((s) => s.appearance.locale);
  const locale = localeProp ?? storeLocale ?? 'zh-CN';
  const isZh = locale === 'zh-CN';

  const barRef = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ x: number; y: number }>(() => ({
    x:
      typeof window !== 'undefined'
        ? Math.max(120, Math.min(Math.round(window.innerWidth * 0.30), window.innerWidth - 620))
        : 360,
    y: typeof window !== 'undefined' ? Math.max(120, window.innerHeight - 86) : 760,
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

  const dragTooltip = isZh ? '拖动收藏画线工具栏' : 'Drag Favorite Drawings Toolbar';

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
        title={dragTooltip}
        aria-label={dragTooltip}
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
        const fullTitle = t(locale, `tool.${tool}`);
        const unpinLabel = isZh
          ? `取消收藏 ${fullTitle}`
          : `Unpin ${fullTitle}`;
        return (
          <div key={tool} className="relative group flex items-center">
            <button
              type="button"
              title={
                isZh
                  ? `${fullTitle}（右键取消收藏）`
                  : `${fullTitle} (Right-click to unpin)`
              }
              onClick={() => onSelectTool(isActive ? null : tool)}
              onContextMenu={(e) => {
                e.preventDefault();
                onRemoveFavorite(tool);
              }}
              className={`tv-btn h-7 px-2.5 text-[12px] rounded-full ${
                isActive ? 'is-active' : ''
              }`}
            >
              {meta.renderIcon()}
              <span>{isZh ? meta.shortZh : meta.shortEn}</span>
            </button>
            <button
              type="button"
              title={unpinLabel}
              aria-label={unpinLabel}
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
