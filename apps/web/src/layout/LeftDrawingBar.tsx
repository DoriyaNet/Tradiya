import { useState } from 'react';
import type { DrawingType } from '@tradiya/shared';
import { chartInstanceRegistry, useWorkspaceStore } from '../stores/workspaceStore';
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
} from '../components/Icons';

const LINE_TOOLS: Array<{ tool: DrawingType; label: string }> = [
  { tool: 'trendline', label: 'Trend Line' },
  { tool: 'ray', label: 'Ray' },
  { tool: 'extended_line', label: 'Extended Line' },
  { tool: 'hline', label: 'Horizontal Line' },
  { tool: 'vline', label: 'Vertical Line' },
  { tool: 'channel', label: 'Parallel Channel' },
];

export function LeftDrawingBar() {
  const activeTool = useWorkspaceStore((s) => s.activeTool);
  const magnetMode = useWorkspaceStore((s) => s.magnetMode);
  const hideAllDrawings = useWorkspaceStore((s) => s.hideAllDrawings);
  const lockAllDrawings = useWorkspaceStore((s) => s.lockAllDrawings);
  const favoriteTools = useWorkspaceStore((s) => s.favoriteTools);
  const activeChartId = useWorkspaceStore((s) => s.activeChartId);
  const charts = useWorkspaceStore((s) => s.charts);

  const setActiveTool = useWorkspaceStore((s) => s.setActiveTool);
  const setMagnetMode = useWorkspaceStore((s) => s.setMagnetMode);
  const setHideAllDrawings = useWorkspaceStore((s) => s.setHideAllDrawings);
  const setLockAllDrawings = useWorkspaceStore((s) => s.setLockAllDrawings);
  const toggleFavoriteTool = useWorkspaceStore((s) => s.toggleFavoriteTool);
  const setDrawingsForSymbol = useWorkspaceStore((s) => s.setDrawingsForSymbol);

  const [lineMenuOpen, setLineMenuOpen] = useState(false);
  const [selectedLineTool, setSelectedLineTool] = useState<DrawingType>('trendline');

  const activeChart = charts.find((c) => c.id === activeChartId) ?? charts[0];
  const isLineActive = LINE_TOOLS.some((t) => t.tool === activeTool);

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
      className="w-[50px] shrink-0 flex flex-col items-center py-2 gap-1 select-none z-20 relative"
      style={{
        backgroundColor: 'var(--tv-surface)',
        borderRight: '1px solid var(--tv-border)',
      }}
    >
      {/* Crosshair / Pointer */}
      <button
        type="button"
        title="Crosshair (Esc)"
        onClick={() => setActiveTool(null)}
        className={`tv-icon-btn ${activeTool === null ? 'is-active' : ''}`}
      >
        <IconCrosshair size={18} />
      </button>

      {/* Trendline Group */}
      <div className="relative flex items-center">
        <button
          type="button"
          title={`Line Tool (${selectedLineTool}) — Right-click for menu`}
          onClick={() => setActiveTool(selectedLineTool)}
          onContextMenu={(e) => {
            e.preventDefault();
            setLineMenuOpen((v) => !v);
          }}
          className={`tv-icon-btn ${isLineActive ? 'is-active' : ''}`}
        >
          <IconTrendline size={18} />
        </button>
        <button
          type="button"
          title="More Line Tools"
          onClick={() => setLineMenuOpen((v) => !v)}
          className="absolute right-0.5 bottom-0.5 w-2.5 h-2.5 flex items-center justify-center border-0 bg-transparent cursor-pointer text-[8px]"
          style={{ color: 'var(--tv-text-sec)' }}
        >
          ▸
        </button>

        {lineMenuOpen && (
          <div
            className="tv-popover absolute left-[52px] top-0 p-1 w-48 z-50 flex flex-col"
            onMouseLeave={() => setLineMenuOpen(false)}
          >
            {LINE_TOOLS.map((item) => {
              const starred = favoriteTools.includes(item.tool);
              return (
                <div
                  key={item.tool}
                  className="flex items-center justify-between gap-1 rounded hover:bg-[var(--tv-hover)] pr-1"
                >
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedLineTool(item.tool);
                      setActiveTool(item.tool);
                      setLineMenuOpen(false);
                    }}
                    className={`tv-btn justify-start px-2.5 flex-1 ${
                      activeTool === item.tool ? 'is-active' : ''
                    }`}
                  >
                    {item.label}
                  </button>
                  <button
                    type="button"
                    title={starred ? 'Remove from Favorites' : 'Pin to Favorites Bar'}
                    onClick={() => toggleFavoriteTool(item.tool)}
                    className="p-1 border-0 bg-transparent cursor-pointer"
                    style={{
                      color: starred ? '#FF9800' : 'var(--tv-text-sec)',
                    }}
                  >
                    <IconStar size={12} filled={starred} />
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
        title="Fib Retracement (Right-click to pin/unpin)"
        onClick={() => setActiveTool('fib_retracement')}
        onContextMenu={(e) => {
          e.preventDefault();
          toggleFavoriteTool('fib_retracement');
        }}
        className={`tv-icon-btn ${activeTool === 'fib_retracement' ? 'is-active' : ''}`}
      >
        <IconFib size={18} />
      </button>

      {/* Rectangle */}
      <button
        type="button"
        title="Rectangle (Right-click to pin/unpin)"
        onClick={() => setActiveTool('rect')}
        onContextMenu={(e) => {
          e.preventDefault();
          toggleFavoriteTool('rect');
        }}
        className={`tv-icon-btn ${activeTool === 'rect' ? 'is-active' : ''}`}
      >
        <IconRect size={18} />
      </button>

      {/* Price Range */}
      <button
        type="button"
        title="Price Range (Right-click to pin/unpin)"
        onClick={() => setActiveTool('price_range')}
        onContextMenu={(e) => {
          e.preventDefault();
          toggleFavoriteTool('price_range');
        }}
        className={`tv-icon-btn ${activeTool === 'price_range' ? 'is-active' : ''}`}
      >
        <IconMeasure size={18} />
      </button>

      {/* Arrow */}
      <button
        type="button"
        title="Arrow (Right-click to pin/unpin)"
        onClick={() => setActiveTool('arrow')}
        onContextMenu={(e) => {
          e.preventDefault();
          toggleFavoriteTool('arrow');
        }}
        className={`tv-icon-btn ${activeTool === 'arrow' ? 'is-active' : ''}`}
      >
        <IconArrowTool size={18} />
      </button>

      {/* Text Annotation */}
      <button
        type="button"
        title="Text Annotation (Right-click to pin/unpin)"
        onClick={() => setActiveTool('text')}
        onContextMenu={(e) => {
          e.preventDefault();
          toggleFavoriteTool('text');
        }}
        className={`tv-icon-btn ${activeTool === 'text' ? 'is-active' : ''}`}
      >
        <IconText size={18} />
      </button>

      <div className="w-6 h-[1px] my-1" style={{ backgroundColor: 'var(--tv-border)' }} />

      {/* Magnet Mode */}
      <button
        type="button"
        title={`OHLC Magnet: ${magnetMode.toUpperCase()}`}
        onClick={cycleMagnet}
        className={`tv-icon-btn relative ${magnetMode !== 'off' ? 'is-active' : ''}`}
      >
        <IconMagnet size={18} />
        {magnetMode !== 'off' && (
          <span
            className="absolute bottom-0.5 right-0.5 text-[8px] font-bold leading-none"
            style={{ color: 'var(--tv-accent)' }}
          >
            {magnetMode === 'strong' ? 'S' : 'W'}
          </span>
        )}
      </button>

      {/* Lock All Drawings */}
      <button
        type="button"
        title={lockAllDrawings ? 'Unlock All Drawings' : 'Lock All Drawings'}
        onClick={() => setLockAllDrawings(!lockAllDrawings)}
        className={`tv-icon-btn ${lockAllDrawings ? 'is-active' : ''}`}
      >
        {lockAllDrawings ? <IconLock size={16} /> : <IconUnlock size={16} />}
      </button>

      {/* Hide All Drawings */}
      <button
        type="button"
        title={hideAllDrawings ? 'Show All Drawings' : 'Hide All Drawings'}
        onClick={() => setHideAllDrawings(!hideAllDrawings)}
        className={`tv-icon-btn ${hideAllDrawings ? 'is-active' : ''}`}
      >
        {hideAllDrawings ? <IconEyeOff size={16} /> : <IconEye size={16} />}
      </button>

      {/* Clear Drawings */}
      <button
        type="button"
        title="Remove All Drawings on Symbol"
        onClick={handleClearAll}
        className="tv-icon-btn mt-auto"
      >
        <IconTrash size={16} />
      </button>
    </aside>
  );
}
