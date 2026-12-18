import { useState } from 'react';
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
  const magnetMode = useWorkspaceStore((s) => s.magnetMode);
  const hideAllDrawings = useWorkspaceStore((s) => s.hideAllDrawings);
  const lockAllDrawings = useWorkspaceStore((s) => s.lockAllDrawings);
  const favoriteTools = useWorkspaceStore((s) => s.favoriteTools);
  const activeChartId = useWorkspaceStore((s) => s.activeChartId);
  const charts = useWorkspaceStore((s) => s.charts);

  const setActiveTool = useWorkspaceStore((s) => s.setActiveTool);
  const setZoomBoxMode = useWorkspaceStore((s) => s.setZoomBoxMode);
  const setShowFavoritesBar = useWorkspaceStore((s) => s.setShowFavoritesBar);
  const setMagnetMode = useWorkspaceStore((s) => s.setMagnetMode);
  const setHideAllDrawings = useWorkspaceStore((s) => s.setHideAllDrawings);
  const setLockAllDrawings = useWorkspaceStore((s) => s.setLockAllDrawings);
  const toggleFavoriteTool = useWorkspaceStore((s) => s.toggleFavoriteTool);
  const setDrawingsForSymbol = useWorkspaceStore((s) => s.setDrawingsForSymbol);

  const [lineMenuOpen, setLineMenuOpen] = useState(false);
  const [selectedLineTool, setSelectedLineTool] = useState<DrawingType>('trendline');

  const activeChart = charts.find((c) => c.id === activeChartId) ?? charts[0];
  const isLineActive = LINE_TOOLS.includes(activeTool as DrawingType);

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

  return (
    <aside
      className="w-[54px] shrink-0 flex flex-col items-center py-2 px-1 gap-1 select-none z-20 relative"
      style={{
        backgroundColor: 'var(--tv-surface)',
        borderRight: '1px solid var(--tv-border)',
      }}
    >
      {/* Crosshair / Pointer */}
      <button
        type="button"
        title={t(locale, 'tool.crosshair')}
        onClick={() => {
          setActiveTool(null);
          setZoomBoxMode(false);
        }}
        className={`tv-icon-btn ${activeTool === null && !zoomBoxMode ? 'is-active' : ''}`}
      >
        <IconCrosshair size={22} />
      </button>

      {/* Trendline Group */}
      <div className="relative flex items-center">
        <button
          type="button"
          title={`${t(locale, `tool.${selectedLineTool}`)} · ${t(locale, 'tool.lineGroup')}`}
          onClick={() => setActiveTool(selectedLineTool)}
          onContextMenu={(e) => {
            e.preventDefault();
            setLineMenuOpen((v) => !v);
          }}
          className={`tv-icon-btn ${isLineActive ? 'is-active' : ''}`}
        >
          <IconTrendline size={22} />
        </button>
        <button
          type="button"
          title={t(locale, 'tool.moreLines')}
          onClick={() => setLineMenuOpen((v) => !v)}
          className="absolute right-0 bottom-0.5 w-3.5 h-3.5 flex items-center justify-center border-0 bg-transparent cursor-pointer text-[10px]"
          style={{ color: 'var(--tv-text-sec)' }}
        >
          ▸
        </button>

        {lineMenuOpen && (
          <div
            className="tv-popover absolute left-[54px] top-0 p-1.5 w-52 z-50 flex flex-col gap-0.5"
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
        className={`tv-icon-btn ${activeTool === 'fib_retracement' ? 'is-active' : ''}`}
      >
        <IconFib size={22} />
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
        className={`tv-icon-btn ${activeTool === 'rect' ? 'is-active' : ''}`}
      >
        <IconRect size={22} />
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
        className={`tv-icon-btn ${activeTool === 'price_range' ? 'is-active' : ''}`}
      >
        <IconMeasure size={22} />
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
        className={`tv-icon-btn ${activeTool === 'arrow' ? 'is-active' : ''}`}
      >
        <IconArrowTool size={22} />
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
        className={`tv-icon-btn ${activeTool === 'text' ? 'is-active' : ''}`}
      >
        <IconText size={22} />
      </button>

      <div className="w-7 h-[1px] my-1.5" style={{ backgroundColor: 'var(--tv-border)' }} />

      {/* Zoom Box Selection */}
      <button
        type="button"
        title={t(locale, 'tool.zoomBox')}
        onClick={() => setZoomBoxMode(!zoomBoxMode)}
        className={`tv-icon-btn ${zoomBoxMode ? 'is-active' : ''}`}
      >
        <IconZoomIn size={22} />
      </button>

      {/* Magnet Mode */}
      <button
        type="button"
        title={`${t(locale, 'tool.magnet')}: ${magnetMode.toUpperCase()}`}
        onClick={cycleMagnet}
        className={`tv-icon-btn relative ${magnetMode !== 'off' ? 'is-active' : ''}`}
      >
        <IconMagnet size={22} />
        {magnetMode !== 'off' && (
          <span
            className="absolute bottom-1 right-1 text-[10px] font-bold leading-none"
            style={{ color: 'var(--tv-accent)' }}
          >
            {magnetMode === 'strong' ? 'S' : 'W'}
          </span>
        )}
      </button>

      {/* Lock All Drawings */}
      <button
        type="button"
        title={t(locale, lockAllDrawings ? 'tool.unlockAll' : 'tool.lockAll')}
        onClick={() => setLockAllDrawings(!lockAllDrawings)}
        className={`tv-icon-btn ${lockAllDrawings ? 'is-active' : ''}`}
      >
        {lockAllDrawings ? <IconLock size={20} /> : <IconUnlock size={20} />}
      </button>

      {/* Hide All Drawings */}
      <button
        type="button"
        title={t(locale, hideAllDrawings ? 'tool.showAll' : 'tool.hideAll')}
        onClick={() => setHideAllDrawings(!hideAllDrawings)}
        className={`tv-icon-btn ${hideAllDrawings ? 'is-active' : ''}`}
      >
        {hideAllDrawings ? <IconEyeOff size={20} /> : <IconEye size={20} />}
      </button>

      {/* Clear Drawings */}
      <button
        type="button"
        title={t(locale, 'tool.clearAll')}
        onClick={handleClearAll}
        className="tv-icon-btn"
      >
        <IconTrash size={20} />
      </button>

      {/* Toggle Favorites Floating Bar */}
      <button
        type="button"
        title={t(locale, showFavoritesBar ? 'tool.favBarHide' : 'tool.favBarShow')}
        onClick={() => setShowFavoritesBar(!showFavoritesBar)}
        className={`tv-icon-btn mt-auto ${showFavoritesBar ? 'is-active' : ''}`}
      >
        <IconStar size={19} filled={showFavoritesBar} />
      </button>
    </aside>
  );
}
