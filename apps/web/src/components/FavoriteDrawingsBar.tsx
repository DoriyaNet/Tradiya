import { useEffect, useRef, useState } from 'react';
import type { DrawingType, Locale } from '@tradiya/shared';
import { t } from '../i18n/translations';
import { useWorkspaceStore } from '../stores/workspaceStore';
import { renderDrawingToolIcon } from './drawingTools';

export interface FavoriteDrawingsBarProps {
  favorites: DrawingType[];
  activeTool: DrawingType | null;
  locale?: Locale;
  onSelectTool: (tool: DrawingType | null) => void;
  onRemoveFavorite: (tool: DrawingType) => void;
}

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

  const barRef = useRef<HTMLDivElement | null>(null);
  const [pos, setPos] = useState<{ x: number; y: number }>(() => ({
    x: typeof window !== 'undefined' ? Math.max(84, Math.round(window.innerWidth * 0.42)) : 320,
    y: 64,
  }));

  useEffect(() => {
    const clampToViewport = () => {
      const barW = barRef.current?.offsetWidth ?? 220;
      const barH = barRef.current?.offsetHeight ?? 44;
      setPos((prev) => ({
        x: Math.max(60, Math.min(window.innerWidth - barW - 12, prev.x)),
        y: Math.max(52, Math.min(window.innerHeight - barH - 42, prev.y)),
      }));
    };
    window.addEventListener('resize', clampToViewport);
    return () => window.removeEventListener('resize', clampToViewport);
  }, []);

  if (favorites.length === 0) return null;

  const startDrag = (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    const startX = e.clientX;
    const startY = e.clientY;
    const origX = pos.x;
    const origY = pos.y;
    const barW = barRef.current?.offsetWidth ?? 220;
    const barH = barRef.current?.offsetHeight ?? 44;

    const onMove = (ev: MouseEvent) => {
      const nx = Math.max(60, Math.min(window.innerWidth - barW - 12, origX + (ev.clientX - startX)));
      const ny = Math.max(52, Math.min(window.innerHeight - barH - 42, origY + (ev.clientY - startY)));
      setPos({ x: nx, y: ny });
    };
    const onUp = () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  };

  const dragTooltip = isZh ? '拖动收藏工具栏' : 'Drag Favorites Bar';

  return (
    <div
      ref={barRef}
      className="tv-popover tv-animate-popover fixed z-40 flex items-center gap-1 px-2 py-1.5 rounded-[6px] select-none"
      style={{ left: pos.x, top: pos.y }}
    >
      {/* Drag Handle */}
      <button
        type="button"
        onMouseDown={startDrag}
        title={dragTooltip}
        aria-label={dragTooltip}
        className="flex items-center justify-center w-5 h-9 rounded-[4px] border-0 bg-transparent cursor-grab active:cursor-grabbing p-0"
        style={{ color: 'var(--tv-text-sec)' }}
      >
        <svg width="10" height="16" viewBox="0 0 10 14" fill="currentColor">
          <circle cx="3" cy="3" r="1.15" />
          <circle cx="7" cy="3" r="1.15" />
          <circle cx="3" cy="7" r="1.15" />
          <circle cx="7" cy="7" r="1.15" />
          <circle cx="3" cy="11" r="1.15" />
          <circle cx="7" cy="11" r="1.15" />
        </svg>
      </button>

      <div
        className="w-[1px] h-6 mx-0.5"
        style={{ backgroundColor: 'var(--tv-border)' }}
      />

      {favorites.map((tool) => {
        const isActive = activeTool === tool;
        const fullTitle = t(locale, `tool.${tool}`);
        const unpinLabel = isZh ? `取消收藏 ${fullTitle}` : `Unpin ${fullTitle}`;
        return (
          <div key={tool} className="relative group flex items-center">
            <button
              type="button"
              aria-label={fullTitle}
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
              className={`tv-btn w-[40px] h-[38px] p-0 rounded-[5px] ${
                isActive ? 'is-active' : ''
              }`}
            >
              {renderDrawingToolIcon(tool, 21)}
            </button>
            <button
              type="button"
              title={unpinLabel}
              aria-label={unpinLabel}
              onClick={(e) => {
                e.stopPropagation();
                onRemoveFavorite(tool);
              }}
              className="hidden group-hover:flex items-center justify-center absolute -top-1 -right-1 w-4 h-4 rounded-[4px] border-0 text-[10px] leading-none cursor-pointer"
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
