import { useEffect, useRef, useState } from 'react';
import type { DrawingType } from '@tradiya/shared';
import { chartInstanceRegistry, useWorkspaceStore } from '../stores/workspaceStore';
import { t } from '../i18n/translations';
import { useAnimatedPresence, useRetainedValue } from '../hooks/useAnimatedPresence';
import {
  DRAWING_TOOL_GROUPS,
  type DrawingToolGroupId,
  renderDrawingToolIcon,
} from '../components/drawingTools';
import {
  IconCrosshair,
  IconEye,
  IconEyeOff,
  IconLock,
  IconMagnet,
  IconPanelLeftClose,
  IconPanelLeftOpen,
  IconStar,
  IconTrash,
  IconUnlock,
  IconZoomIn,
} from '../components/Icons';

export function LeftDrawingBar() {
  const locale = useWorkspaceStore((s) => s.appearance.locale);
  const activeTool = useWorkspaceStore((s) => s.activeTool);
  const zoomBoxMode = useWorkspaceStore((s) => s.zoomBoxMode);
  const showFavoritesBar = useWorkspaceStore((s) => s.showFavoritesBar);
  const leftBarExpanded = useWorkspaceStore((s) => s.leftBarExpanded);
  const magnetMode = useWorkspaceStore((s) => s.magnetMode);
  const hideAllDrawings = useWorkspaceStore((s) => s.hideAllDrawings);
  const lockAllDrawings = useWorkspaceStore((s) => s.lockAllDrawings);
  const favoriteTools = useWorkspaceStore((s) => s.favoriteTools);
  const activeChartId = useWorkspaceStore((s) => s.activeChartId);
  const charts = useWorkspaceStore((s) => s.charts);

  const setActiveTool = useWorkspaceStore((s) => s.setActiveTool);
  const setZoomBoxMode = useWorkspaceStore((s) => s.setZoomBoxMode);
  const setShowFavoritesBar = useWorkspaceStore((s) => s.setShowFavoritesBar);
  const toggleLeftBarExpanded = useWorkspaceStore((s) => s.toggleLeftBarExpanded);
  const setMagnetMode = useWorkspaceStore((s) => s.setMagnetMode);
  const setHideAllDrawings = useWorkspaceStore((s) => s.setHideAllDrawings);
  const setLockAllDrawings = useWorkspaceStore((s) => s.setLockAllDrawings);
  const toggleFavoriteTool = useWorkspaceStore((s) => s.toggleFavoriteTool);
  const setDrawingsForSymbol = useWorkspaceStore((s) => s.setDrawingsForSymbol);

  const [openGroup, setOpenGroup] = useState<DrawingToolGroupId | null>(null);
  const groupPresence = useAnimatedPresence(openGroup !== null, 130);
  const displayedGroup = useRetainedValue(openGroup, groupPresence.mounted);
  const [menuPos, setMenuPos] = useState<{ top: number; left: number }>({
    top: 90,
    left: 58,
  });
  const [selectedByGroup, setSelectedByGroup] = useState<Record<DrawingToolGroupId, DrawingType>>({
    lines: 'trendline',
    fib_gann: 'fib_retracement',
    shapes: 'rect',
    annotations: 'text',
    patterns: 'xabcd_pattern',
    forecast: 'long_position',
  });
  const groupRowRefs = useRef<Partial<Record<DrawingToolGroupId, HTMLDivElement | null>>>({});
  const popoverRef = useRef<HTMLDivElement | null>(null);

  const activeChart = charts.find((c) => c.id === activeChartId) ?? charts[0];

  useEffect(() => {
    if (!openGroup) return;
    const onDocDown = (e: MouseEvent) => {
      const target = e.target as Node;
      const groupEl = groupRowRefs.current[openGroup];
      if (!groupEl?.contains(target) && !popoverRef.current?.contains(target)) {
        setOpenGroup(null);
      }
    };
    window.addEventListener('mousedown', onDocDown);
    return () => window.removeEventListener('mousedown', onDocDown);
  }, [openGroup]);

  const toggleGroupMenu = (groupId: DrawingToolGroupId) => {
    if (openGroup === groupId) {
      setOpenGroup(null);
      return;
    }
    const rect = groupRowRefs.current[groupId]?.getBoundingClientRect();
    if (rect) {
      setMenuPos({
        top: Math.round(Math.max(8, Math.min(rect.top, window.innerHeight - 360))),
        left: Math.round(rect.right + 4),
      });
    }
    setOpenGroup(groupId);
  };

  const cycleMagnet = () => {
    const next =
      magnetMode === 'off' ? 'weak' : magnetMode === 'weak' ? 'strong' : 'off';
    setMagnetMode(next);
  };

  const handleClearAll = () => {
    const engine = chartInstanceRegistry.get(activeChart.id);
    engine?.setDrawings([]);
    setDrawingsForSymbol(activeChart.symbol, []);
  };

  const expandedItemClass =
    'tv-btn w-full h-[40px] px-2.5 justify-start gap-2.5 rounded-md text-[13px]';
  const magnetLabel =
    magnetMode === 'strong'
      ? t(locale, 'tool.magnetStrong')
      : magnetMode === 'weak'
        ? t(locale, 'tool.magnetWeak')
        : t(locale, 'tool.magnetOff');

  const activeGroupDef = displayedGroup && groupPresence.mounted
    ? DRAWING_TOOL_GROUPS.find((g) => g.id === displayedGroup) ?? null
    : null;

  return (
    <aside
      data-skin-region="left-bar"
      className={`${
        leftBarExpanded ? 'w-[188px]' : 'w-[54px]'
      } transition-[width] duration-150 shrink-0 flex flex-col py-1.5 px-1 select-none z-20 relative`}
      style={{
        backgroundColor: 'var(--tv-surface)',
        borderRight: '1px solid var(--tv-border)',
      }}
    >
      <div aria-hidden="true" className="tv-hazard-edge absolute inset-y-0 left-0 z-10" />
      {/* Top Expand / Collapse Toggle */}
      <div
        className={`w-full flex items-center pb-1.5 mb-1 shrink-0 ${
          leftBarExpanded ? 'justify-end px-1' : 'justify-center'
        }`}
        style={{ borderBottom: '1px solid var(--tv-border)' }}
      >
        <button
          type="button"
          onClick={toggleLeftBarExpanded}
          aria-label={t(locale, leftBarExpanded ? 'tool.collapseBar' : 'tool.expandBar')}
          className="tv-icon-btn !w-[44px] !h-[36px]"
        >
          {leftBarExpanded ? (
            <IconPanelLeftClose size={19} />
          ) : (
            <IconPanelLeftOpen size={19} />
          )}
        </button>
      </div>

      {/* Scrollable Middle Tools List */}
      <div className="flex-1 min-h-0 w-full overflow-y-auto no-scrollbar flex flex-col items-center gap-1">
        {/* Crosshair / Pointer */}
        <button
          type="button"
          title={t(locale, 'tool.crosshair')}
          onClick={() => {
            setActiveTool(null);
            setZoomBoxMode(false);
            setOpenGroup(null);
          }}
          className={`${
            leftBarExpanded ? expandedItemClass : 'tv-icon-btn shrink-0'
          } ${activeTool === null && !zoomBoxMode ? 'is-active' : ''}`}
        >
          <IconCrosshair size={21} />
          {leftBarExpanded && <span className="truncate">{t(locale, 'tool.crosshair')}</span>}
        </button>

        {/* 6 TradingView Categorized Drawing Tool Groups */}
        {DRAWING_TOOL_GROUPS.map((group) => {
          const currentTool = selectedByGroup[group.id] ?? group.defaultTool;
          const isGroupActive =
            activeTool !== null && group.tools.includes(activeTool);

          return (
            <div
              key={group.id}
              ref={(el) => {
                groupRowRefs.current[group.id] = el;
              }}
              className="relative flex items-center w-full justify-center shrink-0"
            >
              <button
                type="button"
                title={`${t(locale, group.titleKey)} · ${t(locale, `tool.${currentTool}`)}`}
                onClick={() => {
                  setActiveTool(currentTool);
                  setOpenGroup(null);
                }}
                onContextMenu={(e) => {
                  e.preventDefault();
                  toggleGroupMenu(group.id);
                }}
                className={`${
                  leftBarExpanded ? `${expandedItemClass} pr-7` : 'tv-icon-btn shrink-0'
                } ${isGroupActive ? 'is-active' : ''}`}
              >
                {renderDrawingToolIcon(currentTool, 21)}
                {leftBarExpanded && (
                  <span className="truncate">{t(locale, `tool.${currentTool}`)}</span>
                )}
              </button>
              <button
                type="button"
                title={t(locale, group.titleKey)}
                aria-label={t(locale, group.titleKey)}
                onClick={(e) => {
                  e.stopPropagation();
                  toggleGroupMenu(group.id);
                }}
                className={
                  leftBarExpanded
                    ? 'absolute right-1 top-1/2 -translate-y-1/2 w-6 h-6 flex items-center justify-center rounded border-0 bg-transparent cursor-pointer text-[12px] hover:bg-[var(--tv-hover)]'
                    : 'absolute right-0 bottom-0.5 w-3.5 h-3.5 flex items-center justify-center border-0 bg-transparent cursor-pointer text-[10px]'
                }
                style={{ color: 'var(--tv-text-sec)' }}
              >
                ▸
              </button>
            </div>
          );
        })}

        <div
          className={`${leftBarExpanded ? 'w-full' : 'w-7'} h-[1px] my-1 shrink-0`}
          style={{ backgroundColor: 'var(--tv-border)' }}
        />

        {/* Zoom Box Selection */}
        <button
          type="button"
          title={t(locale, 'tool.zoomBox')}
          onClick={() => setZoomBoxMode(!zoomBoxMode)}
          className={`${
            leftBarExpanded ? expandedItemClass : 'tv-icon-btn shrink-0'
          } ${zoomBoxMode ? 'is-active' : ''}`}
        >
          <IconZoomIn size={21} />
          {leftBarExpanded && <span className="truncate">{t(locale, 'tool.zoomBox')}</span>}
        </button>

        {/* Magnet Mode */}
        <button
          type="button"
          title={`${t(locale, 'tool.magnet')}: ${magnetMode.toUpperCase()}`}
          onClick={cycleMagnet}
          className={`${
            leftBarExpanded ? expandedItemClass : 'tv-icon-btn relative shrink-0'
          } ${magnetMode !== 'off' ? 'is-active' : ''}`}
        >
          <IconMagnet size={21} />
          {leftBarExpanded ? (
            <span className="truncate">{magnetLabel}</span>
          ) : (
            magnetMode !== 'off' && (
              <span
                className="absolute bottom-1 right-1 text-[10px] font-bold leading-none"
                style={{ color: 'var(--tv-accent)' }}
              >
                {magnetMode === 'strong' ? 'S' : 'W'}
              </span>
            )
          )}
        </button>

        {/* Lock All Drawings */}
        <button
          type="button"
          title={t(locale, lockAllDrawings ? 'tool.unlockAll' : 'tool.lockAll')}
          onClick={() => setLockAllDrawings(!lockAllDrawings)}
          className={`${
            leftBarExpanded ? expandedItemClass : 'tv-icon-btn shrink-0'
          } ${lockAllDrawings ? 'is-active' : ''}`}
        >
          {lockAllDrawings ? <IconLock size={20} /> : <IconUnlock size={20} />}
          {leftBarExpanded && (
            <span className="truncate">
              {t(locale, lockAllDrawings ? 'tool.unlockAll' : 'tool.lockAll')}
            </span>
          )}
        </button>

        {/* Hide All Drawings */}
        <button
          type="button"
          title={t(locale, hideAllDrawings ? 'tool.showAll' : 'tool.hideAll')}
          onClick={() => setHideAllDrawings(!hideAllDrawings)}
          className={`${
            leftBarExpanded ? expandedItemClass : 'tv-icon-btn shrink-0'
          } ${hideAllDrawings ? 'is-active' : ''}`}
        >
          {hideAllDrawings ? <IconEyeOff size={20} /> : <IconEye size={20} />}
          {leftBarExpanded && (
            <span className="truncate">
              {t(locale, hideAllDrawings ? 'tool.showAll' : 'tool.hideAll')}
            </span>
          )}
        </button>

        {/* Clear Drawings */}
        <button
          type="button"
          title={t(locale, 'tool.clearAll')}
          onClick={handleClearAll}
          className={leftBarExpanded ? expandedItemClass : 'tv-icon-btn shrink-0'}
        >
          <IconTrash size={20} />
          {leftBarExpanded && <span className="truncate">{t(locale, 'tool.clearAll')}</span>}
        </button>
      </div>

      {/* Category Flyout Popover */}
      {activeGroupDef && (
        <div
          ref={popoverRef}
          className={`tv-popover fixed p-1.5 w-60 max-h-[72vh] overflow-y-auto z-50 flex flex-col gap-0.5 ${
            groupPresence.exiting ? 'tv-animate-popover-out' : 'tv-animate-popover'
          }`}
          style={{ top: menuPos.top, left: menuPos.left }}
          onMouseLeave={() => setOpenGroup(null)}
        >
          <div
            className="px-2.5 py-1.5 text-[11.5px] font-semibold uppercase tracking-wide"
            style={{
              color: 'var(--tv-text-sec)',
              borderBottom: '1px solid var(--tv-border)',
            }}
          >
            {t(locale, activeGroupDef.titleKey)}
          </div>
          {activeGroupDef.tools.map((tool) => {
            const starred = favoriteTools.includes(tool);
            return (
              <div
                key={tool}
                className="flex items-center justify-between gap-1 rounded hover:bg-[var(--tv-hover)] pr-1"
              >
                <button
                  type="button"
                  onClick={() => {
                    setSelectedByGroup((prev) => ({
                      ...prev,
                      [activeGroupDef.id]: tool,
                    }));
                    setActiveTool(tool);
                    setOpenGroup(null);
                  }}
                  className={`tv-btn justify-start gap-2.5 px-2.5 flex-1 text-[13px] ${
                    activeTool === tool ? 'is-active' : ''
                  }`}
                >
                  {renderDrawingToolIcon(tool, 18)}
                  <span className="truncate">{t(locale, `tool.${tool}`)}</span>
                </button>
                <button
                  type="button"
                  title={t(locale, starred ? 'tool.unpinFav' : 'tool.pinFav')}
                  onClick={() => toggleFavoriteTool(tool)}
                  className="p-1.5 border-0 bg-transparent cursor-pointer shrink-0"
                  style={{
                    color: starred ? '#FF9800' : 'var(--tv-text-sec)',
                  }}
                >
                  <IconStar size={14} filled={starred} />
                </button>
              </div>
            );
          })}
        </div>
      )}

      {/* Pinned Bottom Favorites Floating Bar Toggle */}
      <div
        className="w-full pt-1.5 mt-1 shrink-0 flex justify-center"
        style={{ borderTop: '1px solid var(--tv-border)' }}
      >
        <button
          type="button"
          aria-label={t(locale, showFavoritesBar ? 'tool.favBarHide' : 'tool.favBarShow')}
          onClick={() => setShowFavoritesBar(!showFavoritesBar)}
          className={`tv-icon-btn shrink-0 ${showFavoritesBar ? 'is-active' : ''}`}
        >
          <IconStar size={19} filled={showFavoritesBar} />
        </button>
      </div>
    </aside>
  );
}
