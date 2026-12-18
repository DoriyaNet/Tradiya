import { useEffect, useRef, useState } from 'react';
import type { DrawingType } from '@tradiya/shared';
import { chartInstanceRegistry, useWorkspaceStore } from '../stores/workspaceStore';
import { t } from '../i18n/translations';
import {
  IconArrowTool,
  IconCrosshair,
  IconEye,
  IconEyeOff,
  IconFib,
  IconLock,
  IconMagnet,
  IconMeasure,
  IconPanelLeftClose,
  IconPanelLeftOpen,
  IconRect,
  IconStar,
  IconText,
  IconTrash,
  IconTrendline,
  IconUnlock,
  IconZoomIn,
} from '../components/Icons';

const LINE_TOOLS: DrawingType[] = [
  'trendline',
  'ray',
  'extended_line',
  'hline',
  'vline',
  'channel',
];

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

  const [lineMenuOpen, setLineMenuOpen] = useState(false);
  const [lineMenuPos, setLineMenuPos] = useState<{ top: number; left: number }>({
    top: 90,
    left: 56,
  });
  const [selectedLineTool, setSelectedLineTool] = useState<DrawingType>('trendline');
  const lineGroupRef = useRef<HTMLDivElement | null>(null);
  const lineMenuRef = useRef<HTMLDivElement | null>(null);

  const activeChart = charts.find((c) => c.id === activeChartId) ?? charts[0];
  const isLineActive = LINE_TOOLS.includes(activeTool as DrawingType);

  useEffect(() => {
    if (!lineMenuOpen) return;
    const onDocDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (
        !lineGroupRef.current?.contains(target) &&
        !lineMenuRef.current?.contains(target)
      ) {
        setLineMenuOpen(false);
      }
    };
    window.addEventListener('mousedown', onDocDown);
    return () => window.removeEventListener('mousedown', onDocDown);
  }, [lineMenuOpen]);

  const toggleLineMenu = () => {
    if (lineMenuOpen) {
      setLineMenuOpen(false);
      return;
    }
    const rect = lineGroupRef.current?.getBoundingClientRect();
    if (rect) {
      setLineMenuPos({
        top: Math.round(Math.min(rect.top, Math.max(8, window.innerHeight - 260))),
        left: Math.round(rect.right + 4),
      });
    }
    setLineMenuOpen(true);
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

  return (
    <aside
      className={`${
        leftBarExpanded ? 'w-[188px]' : 'w-[54px]'
      } transition-[width] duration-150 shrink-0 flex flex-col py-1.5 px-1 select-none z-20 relative`}
      style={{
        backgroundColor: 'var(--tv-surface)',
        borderRight: '1px solid var(--tv-border)',
      }}
    >
      {/* Top Expand / Collapse Header */}
      <div
        className={`w-full flex items-center pb-1.5 mb-1 shrink-0 ${
          leftBarExpanded ? 'justify-between px-1.5' : 'justify-center'
        }`}
        style={{ borderBottom: '1px solid var(--tv-border)' }}
      >
        {leftBarExpanded && (
          <span
            className="text-[12px] font-semibold truncate"
            style={{ color: 'var(--tv-text-sec)' }}
          >
            {t(locale, 'tool.panelTitle')}
          </span>
        )}
        <button
          type="button"
          onClick={toggleLeftBarExpanded}
          title={t(locale, leftBarExpanded ? 'tool.collapseBar' : 'tool.expandBar')}
          aria-label={t(locale, leftBarExpanded ? 'tool.collapseBar' : 'tool.expandBar')}
          className={`tv-icon-btn ${leftBarExpanded ? '!w-8 !h-8' : '!w-[44px] !h-[36px]'}`}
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
          }}
          className={`${
            leftBarExpanded ? expandedItemClass : 'tv-icon-btn shrink-0'
          } ${activeTool === null && !zoomBoxMode ? 'is-active' : ''}`}
        >
          <IconCrosshair size={21} />
          {leftBarExpanded && <span className="truncate">{t(locale, 'tool.crosshair')}</span>}
        </button>

        {/* Trendline Group */}
        <div ref={lineGroupRef} className="relative flex items-center w-full justify-center">
          <button
            type="button"
            title={`${t(locale, `tool.${selectedLineTool}`)} · ${t(locale, 'tool.lineGroup')}`}
            onClick={() => setActiveTool(selectedLineTool)}
            onContextMenu={(e) => {
              e.preventDefault();
              toggleLineMenu();
            }}
            className={`${
              leftBarExpanded ? `${expandedItemClass} pr-7` : 'tv-icon-btn shrink-0'
            } ${isLineActive ? 'is-active' : ''}`}
          >
            <IconTrendline size={21} />
            {leftBarExpanded && (
              <span className="truncate">{t(locale, `tool.${selectedLineTool}`)}</span>
            )}
          </button>
          <button
            type="button"
            title={t(locale, 'tool.moreLines')}
            onClick={toggleLineMenu}
            className={
              leftBarExpanded
                ? 'absolute right-1 top-1/2 -translate-y-1/2 w-6 h-6 flex items-center justify-center rounded border-0 bg-transparent cursor-pointer text-[12px] hover:bg-[var(--tv-hover)]'
                : 'absolute right-0 bottom-0.5 w-3.5 h-3.5 flex items-center justify-center border-0 bg-transparent cursor-pointer text-[10px]'
            }
            style={{ color: 'var(--tv-text-sec)' }}
          >
            ▸
          </button>

          {lineMenuOpen && (
            <div
              ref={lineMenuRef}
              className="tv-popover tv-animate-popover fixed p-1.5 w-52 z-50 flex flex-col gap-0.5"
              style={{ top: lineMenuPos.top, left: lineMenuPos.left }}
              onMouseLeave={() => setLineMenuOpen(false)}
            >
              {LINE_TOOLS.map((tool) => {
                const starred = favoriteTools.includes(tool);
                return (
                  <div
                    key={tool}
                    className="flex items-center justify-between gap-1 rounded hover:bg-[var(--tv-hover)] pr-1.5"
                  >
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedLineTool(tool);
                        setActiveTool(tool);
                        setLineMenuOpen(false);
                      }}
                      className={`tv-btn justify-start px-3 flex-1 text-[13px] ${
                        activeTool === tool ? 'is-active' : ''
                      }`}
                    >
                      {t(locale, `tool.${tool}`)}
                    </button>
                    <button
                      type="button"
                      title={t(locale, starred ? 'tool.unpinFav' : 'tool.pinFav')}
                      onClick={() => toggleFavoriteTool(tool)}
                      className="p-1.5 border-0 bg-transparent cursor-pointer"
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
        </div>

        {/* Fib Retracement */}
        <button
          type="button"
          title={t(locale, 'tool.fib_retracement')}
          onClick={() => setActiveTool('fib_retracement')}
          onContextMenu={(e) => {
            e.preventDefault();
            toggleFavoriteTool('fib_retracement');
          }}
          className={`${
            leftBarExpanded ? expandedItemClass : 'tv-icon-btn shrink-0'
          } ${activeTool === 'fib_retracement' ? 'is-active' : ''}`}
        >
          <IconFib size={21} />
          {leftBarExpanded && (
            <span className="truncate">{t(locale, 'tool.fib_retracement')}</span>
          )}
        </button>

        {/* Rectangle */}
        <button
          type="button"
          title={t(locale, 'tool.rect')}
          onClick={() => setActiveTool('rect')}
          onContextMenu={(e) => {
            e.preventDefault();
            toggleFavoriteTool('rect');
          }}
          className={`${
            leftBarExpanded ? expandedItemClass : 'tv-icon-btn shrink-0'
          } ${activeTool === 'rect' ? 'is-active' : ''}`}
        >
          <IconRect size={21} />
          {leftBarExpanded && <span className="truncate">{t(locale, 'tool.rect')}</span>}
        </button>

        {/* Price Range */}
        <button
          type="button"
          title={t(locale, 'tool.price_range')}
          onClick={() => setActiveTool('price_range')}
          onContextMenu={(e) => {
            e.preventDefault();
            toggleFavoriteTool('price_range');
          }}
          className={`${
            leftBarExpanded ? expandedItemClass : 'tv-icon-btn shrink-0'
          } ${activeTool === 'price_range' ? 'is-active' : ''}`}
        >
          <IconMeasure size={21} />
          {leftBarExpanded && (
            <span className="truncate">{t(locale, 'tool.price_range')}</span>
          )}
        </button>

        {/* Arrow */}
        <button
          type="button"
          title={t(locale, 'tool.arrow')}
          onClick={() => setActiveTool('arrow')}
          onContextMenu={(e) => {
            e.preventDefault();
            toggleFavoriteTool('arrow');
          }}
          className={`${
            leftBarExpanded ? expandedItemClass : 'tv-icon-btn shrink-0'
          } ${activeTool === 'arrow' ? 'is-active' : ''}`}
        >
          <IconArrowTool size={21} />
          {leftBarExpanded && <span className="truncate">{t(locale, 'tool.arrow')}</span>}
        </button>

        {/* Text Annotation */}
        <button
          type="button"
          title={t(locale, 'tool.text')}
          onClick={() => setActiveTool('text')}
          onContextMenu={(e) => {
            e.preventDefault();
            toggleFavoriteTool('text');
          }}
          className={`${
            leftBarExpanded ? expandedItemClass : 'tv-icon-btn shrink-0'
          } ${activeTool === 'text' ? 'is-active' : ''}`}
        >
          <IconText size={21} />
          {leftBarExpanded && <span className="truncate">{t(locale, 'tool.text')}</span>}
        </button>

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

      {/* Pinned Bottom Favorites Floating Bar Toggle */}
      <div
        className="w-full pt-1.5 mt-1 shrink-0 flex justify-center"
        style={{ borderTop: '1px solid var(--tv-border)' }}
      >
        <button
          type="button"
          title={t(locale, showFavoritesBar ? 'tool.favBarHide' : 'tool.favBarShow')}
          onClick={() => setShowFavoritesBar(!showFavoritesBar)}
          className={`${
            leftBarExpanded ? expandedItemClass : 'tv-icon-btn shrink-0'
          } ${showFavoritesBar ? 'is-active' : ''}`}
        >
          <IconStar size={19} filled={showFavoritesBar} />
          {leftBarExpanded && (
            <span className="truncate">
              {t(locale, showFavoritesBar ? 'tool.favBarHide' : 'tool.favBarShow')}
            </span>
          )}
        </button>
      </div>
    </aside>
  );
}
