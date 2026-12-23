import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
} from 'react';
import type {
  FreeGridPanelItem,
  SkinLayoutConfig,
  TradiyaPanelWidgetType,
} from '@tradiya/shared';
import { SKIN_LAYOUT_PRESETS } from '@tradiya/skin-engine';
import { chartInstanceRegistry, useWorkspaceStore } from '../stores/workspaceStore';
import { useSkinStore } from '../stores/skinStore';
import { skinAudioEngine } from './SkinAudioEngine';
import {
  WIDGET_CATALOG,
  getWidgetMeta,
  renderTradingWidget,
} from './TradingWidgets';
import {
  IconClose,
  IconEye,
  IconEyeOff,
  IconLayers,
  IconLock,
  IconTrash,
  IconUnlock,
} from '../components/Icons';

interface DragState {
  panelId: string;
  mode: 'move' | 'resize';
  startClientX: number;
  startClientY: number;
  origX: number;
  origY: number;
  origW: number;
  origH: number;
  minW: number;
  minH: number;
}

interface DraftRect {
  id: string;
  x: number;
  y: number;
  w: number;
  h: number;
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function nextPanelOpacity(panel: FreeGridPanelItem): {
  opacity: number;
  transparent: boolean;
} {
  if (panel.transparent) {
    return { opacity: 1, transparent: false };
  }
  const cur = panel.opacity ?? 1;
  if (cur > 0.9) return { opacity: 0.85, transparent: false };
  if (cur > 0.75) return { opacity: 0.7, transparent: false };
  if (cur > 0.55) return { opacity: 0.5, transparent: false };
  return { opacity: 1, transparent: true };
}

function clonePreset(preset: SkinLayoutConfig): SkinLayoutConfig {
  return {
    mode: preset.mode,
    chrome: { ...preset.chrome },
    grid: { ...preset.grid },
    panels: preset.panels.map((p) => ({
      ...p,
      ...(p.config ? { config: { ...p.config } } : {}),
    })),
    hudWidgets: preset.hudWidgets.map((w) => ({
      ...w,
      ...(w.config ? { config: { ...w.config } } : {}),
    })),
  };
}

export function FreeGridWorkspace() {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [size, setSize] = useState<{ w: number; h: number }>({ w: 1280, h: 720 });
  const [addMenuOpen, setAddMenuOpen] = useState(false);
  const [draft, setDraft] = useState<DraftRect | null>(null);
  const dragRef = useRef<DragState | null>(null);
  const draftRef = useRef<DraftRect | null>(null);

  const locale = useWorkspaceStore((s) => s.appearance.locale);
  const isZh = locale === 'zh-CN';

  const resolved = useSkinStore((s) => s.resolved);
  const layoutEditMode = useSkinStore((s) => s.layoutEditMode);
  const setLayoutEditMode = useSkinStore((s) => s.setLayoutEditMode);
  const updateActiveLayout = useSkinStore((s) => s.updateActiveLayout);

  const layout = resolved.layout;
  const grid = layout.grid;
  const columns = Math.max(4, Math.min(48, Math.round(grid.columns || 24)));
  const rowHeight = Math.max(20, Math.min(120, Math.round(grid.rowHeight || 40)));
  const gap = Math.max(0, Math.min(24, Math.round(grid.gap ?? 6)));

  const flushCharts = useCallback(() => {
    window.requestAnimationFrame(() => {
      chartInstanceRegistry.forEach((engine) => {
        try {
          engine.flushResize();
        } catch {
          // Ignore disposed instances
        }
      });
    });
  }, []);

  // Measure workspace bounds
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const update = () => {
      const rect = el.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) {
        setSize({ w: rect.width, h: rect.height });
        flushCharts();
      }
    };
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, [flushCharts]);

  // Flush chart sizes whenever committed layout changes
  useEffect(() => {
    flushCharts();
  }, [layout.panels, columns, rowHeight, gap, flushCharts]);

  // Escape exits layout edit mode
  useEffect(() => {
    if (!layoutEditMode) {
      setAddMenuOpen(false);
      return;
    }
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (addMenuOpen) {
          setAddMenuOpen(false);
        } else {
          setLayoutEditMode(false);
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [layoutEditMode, addMenuOpen, setLayoutEditMode]);

  const cellW = useMemo(() => {
    const avail = Math.max(120, size.w - gap * (columns + 1));
    return avail / columns;
  }, [size.w, gap, columns]);

  const stepX = cellW + gap;
  const stepY = rowHeight + gap;

  const visiblePanels = useMemo(
    () =>
      layout.panels
        .filter((p) => p.visible)
        .sort((a, b) => (a.zIndex ?? 0) - (b.zIndex ?? 0)),
    [layout.panels],
  );

  const canvasHeight = useMemo(() => {
    let maxRow = 0;
    for (const p of visiblePanels) {
      const rect = draft && draft.id === p.id ? draft : p;
      maxRow = Math.max(maxRow, rect.y + rect.h);
    }
    const needed = gap + maxRow * stepY;
    return Math.max(size.h, needed + (layoutEditMode ? rowHeight * 2 : 0));
  }, [visiblePanels, draft, gap, stepY, size.h, layoutEditMode, rowHeight]);

  const beginDrag = useCallback(
    (
      e: ReactPointerEvent<HTMLElement>,
      panel: FreeGridPanelItem,
      mode: 'move' | 'resize',
    ) => {
      if (!layoutEditMode || panel.locked) return;
      if (e.button !== 0) return;
      e.stopPropagation();
      e.preventDefault();

      const meta = getWidgetMeta(panel.type);
      const minW = Math.max(1, panel.minW ?? meta.minW);
      const minH = Math.max(1, panel.minH ?? meta.minH);

      dragRef.current = {
        panelId: panel.id,
        mode,
        startClientX: e.clientX,
        startClientY: e.clientY,
        origX: panel.x,
        origY: panel.y,
        origW: panel.w,
        origH: panel.h,
        minW,
        minH,
      };
      const initDraft: DraftRect = {
        id: panel.id,
        x: panel.x,
        y: panel.y,
        w: panel.w,
        h: panel.h,
      };
      draftRef.current = initDraft;
      setDraft(initDraft);

      const handleMove = (ev: PointerEvent) => {
        const d = dragRef.current;
        if (!d) return;
        const dxCells = Math.round((ev.clientX - d.startClientX) / Math.max(8, stepX));
        const dyCells = Math.round((ev.clientY - d.startClientY) / Math.max(8, stepY));

        let next: DraftRect;
        if (d.mode === 'move') {
          const x = clamp(d.origX + dxCells, 0, Math.max(0, columns - d.origW));
          const y = Math.max(0, d.origY + dyCells);
          next = { id: d.panelId, x, y, w: d.origW, h: d.origH };
        } else {
          const w = clamp(d.origW + dxCells, d.minW, Math.max(d.minW, columns - d.origX));
          const h = Math.max(d.minH, d.origH + dyCells);
          next = { id: d.panelId, x: d.origX, y: d.origY, w, h };
        }
        draftRef.current = next;
        setDraft(next);
      };

      const handleUp = () => {
        window.removeEventListener('pointermove', handleMove);
        window.removeEventListener('pointerup', handleUp);
        const final = draftRef.current;
        dragRef.current = null;
        draftRef.current = null;
        setDraft(null);
        if (!final) return;

        void updateActiveLayout((cur) => ({
          ...cur,
          panels: cur.panels.map((p) =>
            p.id === final.id
              ? { ...p, x: final.x, y: final.y, w: final.w, h: final.h }
              : p,
          ),
        })).then(() => flushCharts());
      };

      window.addEventListener('pointermove', handleMove);
      window.addEventListener('pointerup', handleUp);
    },
    [layoutEditMode, stepX, stepY, columns, updateActiveLayout, flushCharts],
  );

  const handleAddPanel = (type: TradiyaPanelWidgetType) => {
    const meta = getWidgetMeta(type);
    const scaleFactor = columns / 12;
    const w = clamp(Math.round(meta.defaultW * scaleFactor), meta.minW, columns);
    const h = Math.max(meta.minH, Math.round(meta.defaultH * 1.4));
    const maxY = layout.panels.reduce(
      (acc, p) => (p.visible ? Math.max(acc, p.y + p.h) : acc),
      0,
    );
    const maxZ = layout.panels.reduce((acc, p) => Math.max(acc, p.zIndex ?? 0), 0);
    const newItem: FreeGridPanelItem = {
      id: `panel-${type}-${Date.now().toString(36)}`,
      type,
      title: isZh ? meta.labelZh : meta.labelEn,
      x: 0,
      y: maxY,
      w,
      h,
      minW: meta.minW,
      minH: meta.minH,
      visible: true,
      locked: false,
      showHeader: meta.defaultShowHeader,
      opacity: 1,
      transparent: false,
      zIndex: maxZ + 1,
    };
    skinAudioEngine.play('ui-click');
    setAddMenuOpen(false);
    void updateActiveLayout((cur) => ({
      ...cur,
      panels: [...cur.panels, newItem],
    }));
  };

  const handleApplyPreset = (presetKey: 'classic' | 'pro-scalper' | 'amber-desk') => {
    skinAudioEngine.play('ui-switch');
    const next = clonePreset(SKIN_LAYOUT_PRESETS[presetKey]);
    void updateActiveLayout(() => ({
      ...next,
      mode: 'free-grid',
    })).then(() => flushCharts());
  };

  const patchPanel = (
    panelId: string,
    mutator: (p: FreeGridPanelItem) => FreeGridPanelItem,
  ) => {
    void updateActiveLayout((cur) => ({
      ...cur,
      panels: cur.panels.map((p) => (p.id === panelId ? mutator(p) : p)),
    }));
  };

  const bringToFront = (panelId: string) => {
    void updateActiveLayout((cur) => {
      const maxZ = cur.panels.reduce((acc, p) => Math.max(acc, p.zIndex ?? 0), 0);
      return {
        ...cur,
        panels: cur.panels.map((p) =>
          p.id === panelId ? { ...p, zIndex: maxZ + 1 } : p,
        ),
      };
    });
  };

  const deletePanel = (panelId: string) => {
    skinAudioEngine.play('ui-click');
    void updateActiveLayout((cur) => ({
      ...cur,
      panels: cur.panels.filter((p) => p.id !== panelId),
    }));
  };

  return (
    <div
      ref={containerRef}
      className="relative w-full h-full min-w-0 min-h-0 overflow-y-auto overflow-x-hidden select-none"
      style={{ backgroundColor: 'var(--tv-gutter)' }}
    >
      {/* Floating Layout Edit Toolbar (zero-height sticky wrapper avoids canvas shift) */}
      {layoutEditMode && (
        <div className="sticky top-2.5 z-[1200] h-0 flex justify-center overflow-visible pointer-events-none">
          <div
            className="pointer-events-auto h-fit w-fit max-w-[96vw] px-3 py-1.5 rounded-xl flex flex-wrap items-center gap-2 shadow-2xl"
            style={{
              backgroundColor: 'var(--tv-glass-popover-bg, var(--tv-surface))',
              border: '1px solid var(--tv-accent)',
              backdropFilter: 'blur(16px)',
              WebkitBackdropFilter: 'blur(16px)',
            }}
          >
          {/* Add Panel Dropdown */}
          <div className="relative">
            <button
              type="button"
              onClick={() => setAddMenuOpen((v) => !v)}
              className="tv-btn h-7 px-2.5 text-[12px] font-semibold"
              style={{
                backgroundColor: 'var(--tv-accent-soft)',
                color: 'var(--tv-accent)',
                border: '1px solid var(--tv-accent)',
              }}
            >
              {isZh ? '添加面板 +' : 'Add Panel +'}
            </button>
            {addMenuOpen && (
              <div
                className="tv-popover absolute top-9 left-0 w-[210px] p-1.5 z-[1300] grid grid-cols-1 gap-0.5 max-h-[340px] overflow-y-auto"
                style={{
                  backgroundColor: 'var(--tv-glass-popover-bg, var(--tv-surface))',
                  border: '1px solid var(--tv-glass-border, var(--tv-border))',
                  backdropFilter: 'blur(16px)',
                  borderRadius: '10px',
                }}
              >
                {WIDGET_CATALOG.map((meta) => (
                  <button
                    key={meta.type}
                    type="button"
                    onClick={() => handleAddPanel(meta.type)}
                    className="w-full h-7 px-2.5 rounded text-left text-[12px] border-0 bg-transparent cursor-pointer flex items-center justify-between hover:bg-[var(--tv-hover)] transition-colors"
                    style={{ color: 'var(--tv-text)' }}
                  >
                    <span>{isZh ? meta.labelZh : meta.labelEn}</span>
                    <span className="text-[10px] opacity-60">{meta.type}</span>
                  </button>
                ))}
              </div>
            )}
          </div>

          <div className="w-px h-4" style={{ backgroundColor: 'var(--tv-border)' }} />

          {/* Layout Preset Switcher */}
          <div className="flex items-center gap-1">
            {(
              [
                { id: 'classic', label: 'Classic' },
                { id: 'pro-scalper', label: 'Pro Scalper' },
                { id: 'amber-desk', label: 'Amber Desk' },
              ] as const
            ).map((preset) => (
              <button
                key={preset.id}
                type="button"
                onClick={() => handleApplyPreset(preset.id)}
                className="tv-btn h-7 px-2 text-[11.5px] font-medium"
                style={{ border: '1px solid var(--tv-border)' }}
              >
                {preset.label}
              </button>
            ))}
          </div>

          <div className="w-px h-4" style={{ backgroundColor: 'var(--tv-border)' }} />

          {/* Compact Grid Controls */}
          <label className="flex items-center gap-1 text-[11px]" style={{ color: 'var(--tv-text-sec)' }}>
            <span>{isZh ? '列' : 'Cols'}</span>
            <select
              value={columns}
              onChange={(e) => {
                const nextCols = Number(e.target.value);
                void updateActiveLayout((cur) => ({
                  ...cur,
                  grid: { ...cur.grid, columns: nextCols },
                }));
              }}
              className="h-7 px-1.5 rounded text-[11px] outline-none cursor-pointer"
              style={{
                backgroundColor: 'var(--tv-bg)',
                border: '1px solid var(--tv-border)',
                color: 'var(--tv-text)',
              }}
            >
              {[12, 16, 24, 32].map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </label>

          <label className="flex items-center gap-1 text-[11px]" style={{ color: 'var(--tv-text-sec)' }}>
            <span>{isZh ? '间距' : 'Gap'}</span>
            <select
              value={gap}
              onChange={(e) => {
                const nextGap = Number(e.target.value);
                void updateActiveLayout((cur) => ({
                  ...cur,
                  grid: { ...cur.grid, gap: nextGap },
                }));
              }}
              className="h-7 px-1.5 rounded text-[11px] outline-none cursor-pointer"
              style={{
                backgroundColor: 'var(--tv-bg)',
                border: '1px solid var(--tv-border)',
                color: 'var(--tv-text)',
              }}
            >
              {[0, 4, 6, 8, 12].map((g) => (
                <option key={g} value={g}>
                  {g}px
                </option>
              ))}
            </select>
          </label>

          <div className="w-px h-4" style={{ backgroundColor: 'var(--tv-border)' }} />

          <button
            type="button"
            onClick={() => setLayoutEditMode(false)}
            className="h-7 px-3 rounded-md border-0 cursor-pointer text-[12px] font-semibold text-white"
            style={{ backgroundColor: 'var(--tv-accent)' }}
          >
            {isZh ? '完成编辑 (Esc)' : 'Done (Esc)'}
          </button>
          </div>
        </div>
      )}

      {/* Grid Canvas Stage */}
      <div
        className="relative w-full"
        style={{
          height: `${canvasHeight}px`,
        }}
      >
        {/* Snapping Grid Overlay in Edit Mode */}
        {layoutEditMode && (
          <div
            aria-hidden="true"
            className="absolute inset-0 pointer-events-none"
            style={{
              backgroundImage: `
                linear-gradient(to right, rgba(128, 148, 190, 0.14) 1px, transparent 1px),
                linear-gradient(to bottom, rgba(128, 148, 190, 0.14) 1px, transparent 1px)
              `,
              backgroundSize: `${stepX}px ${stepY}px`,
              backgroundPosition: `${gap}px ${gap}px`,
            }}
          />
        )}

        {/* Render Free-Grid Panels */}
        {visiblePanels.map((panel) => {
          const isDragging = draft?.id === panel.id;
          const rect = isDragging && draft ? draft : panel;
          const left = gap + rect.x * stepX;
          const top = gap + rect.y * stepY;
          const width = Math.max(80, rect.w * cellW + Math.max(0, rect.w - 1) * gap);
          const height = Math.max(40, rect.h * rowHeight + Math.max(0, rect.h - 1) * gap);

          const meta = getWidgetMeta(panel.type);
          const showHeader = panel.showHeader !== false;
          const isTransparent = Boolean(panel.transparent);
          const opacity = panel.opacity ?? 1;
          const titleText = panel.title || (isZh ? meta.labelZh : meta.labelEn);

          return (
            <div
              key={panel.id}
              data-freegrid-panel-id={panel.id}
              className="absolute flex flex-col overflow-hidden rounded-[var(--tv-radius-md,8px)]"
              style={{
                left: `${left}px`,
                top: `${top}px`,
                width: `${width}px`,
                height: `${height}px`,
                zIndex: isDragging ? 950 : (panel.zIndex ?? 1),
                opacity,
                backgroundColor: isTransparent ? 'transparent' : 'var(--tv-surface)',
                border: layoutEditMode
                  ? isDragging
                    ? '1.5px solid var(--tv-accent)'
                    : panel.locked
                      ? '1px dashed rgba(245, 158, 11, 0.6)'
                      : '1px dashed var(--tv-accent)'
                  : isTransparent
                    ? '1px solid transparent'
                    : '1px solid var(--tv-border)',
                boxShadow: isDragging
                  ? '0 14px 36px rgba(0, 0, 0, 0.45)'
                  : undefined,
                backdropFilter: !isTransparent && opacity < 0.99 ? 'blur(12px)' : undefined,
                transition: isDragging
                  ? 'none'
                  : 'box-shadow 140ms ease, border-color 140ms ease',
              }}
            >
              {/* Optional Panel Header (always draggable in edit mode) */}
              {showHeader && (
                <div
                  onPointerDown={(e) => beginDrag(e, panel, 'move')}
                  className={`h-8 px-2.5 flex items-center justify-between gap-2 shrink-0 ${
                    layoutEditMode && !panel.locked ? 'cursor-move' : ''
                  }`}
                  style={{
                    backgroundColor: isTransparent
                      ? 'rgba(0,0,0,0.25)'
                      : 'var(--tv-bg)',
                    borderBottom: '1px solid var(--tv-border)',
                  }}
                >
                  <span className="text-[11.5px] font-semibold truncate" style={{ color: 'var(--tv-text)' }}>
                    {titleText}
                  </span>
                  {layoutEditMode && (
                    <PanelEditControls
                      panel={panel}
                      isZh={isZh}
                      onToggleHeader={() =>
                        patchPanel(panel.id, (p) => ({
                          ...p,
                          showHeader: p.showHeader === false,
                        }))
                      }
                      onCycleOpacity={() =>
                        patchPanel(panel.id, (p) => ({
                          ...p,
                          ...nextPanelOpacity(p),
                        }))
                      }
                      onToggleLock={() =>
                        patchPanel(panel.id, (p) => ({ ...p, locked: !p.locked }))
                      }
                      onBringFront={() => bringToFront(panel.id)}
                      onDelete={() => deletePanel(panel.id)}
                    />
                  )}
                </div>
              )}

              {/* Edit Mode Overlay Strip when header is hidden */}
              {layoutEditMode && !showHeader && (
                <div
                  onPointerDown={(e) => beginDrag(e, panel, 'move')}
                  className={`absolute top-1.5 left-1.5 right-1.5 z-30 h-7 px-2 rounded-md flex items-center justify-between gap-1.5 ${
                    panel.locked ? '' : 'cursor-move'
                  }`}
                  style={{
                    backgroundColor: 'var(--tv-glass-popover-bg, rgba(10,12,18,0.85))',
                    border: '1px solid var(--tv-glass-border, var(--tv-border))',
                    backdropFilter: 'blur(10px)',
                  }}
                >
                  <span className="text-[11px] font-semibold truncate" style={{ color: 'var(--tv-text)' }}>
                    {titleText}
                  </span>
                  <PanelEditControls
                    panel={panel}
                    isZh={isZh}
                    onToggleHeader={() =>
                      patchPanel(panel.id, (p) => ({
                        ...p,
                        showHeader: p.showHeader === false,
                      }))
                    }
                    onCycleOpacity={() =>
                      patchPanel(panel.id, (p) => ({
                        ...p,
                        ...nextPanelOpacity(p),
                      }))
                    }
                    onToggleLock={() =>
                      patchPanel(panel.id, (p) => ({ ...p, locked: !p.locked }))
                    }
                    onBringFront={() => bringToFront(panel.id)}
                    onDelete={() => deletePanel(panel.id)}
                  />
                </div>
              )}

              {/* Widget Body */}
              <div
                className="flex-1 flex flex-col min-w-0 min-h-0 overflow-hidden"
                style={{ pointerEvents: layoutEditMode ? 'none' : 'auto' }}
              >
                {renderTradingWidget(panel, isZh)}
              </div>

              {/* Bottom-Right Resize Handle in Edit Mode */}
              {layoutEditMode && !panel.locked && (
                <div
                  onPointerDown={(e) => beginDrag(e, panel, 'resize')}
                  title={isZh ? '拖拽调整大小' : 'Drag to resize'}
                  className="absolute right-0 bottom-0 w-4 h-4 z-40 cursor-nwse-resize flex items-end justify-end p-0.5"
                >
                  <svg width="10" height="10" viewBox="0 0 10 10" fill="none">
                    <path
                      d="M9 1L1 9M9 5L5 9M9 8.5L8.5 9"
                      stroke="var(--tv-accent)"
                      strokeWidth="1.5"
                      strokeLinecap="round"
                    />
                  </svg>
                </div>
              )}
            </div>
          );
        })}

        {/* Empty State */}
        {visiblePanels.length === 0 && (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 text-center p-6">
            <span className="text-[14px]" style={{ color: 'var(--tv-text-sec)' }}>
              {isZh ? '当前自由画布没有可见面板' : 'No visible panels on the free-grid canvas'}
            </span>
            <button
              type="button"
              onClick={() => setLayoutEditMode(true)}
              className="tv-btn h-8 px-4 is-active text-[12.5px] font-semibold"
            >
              {isZh ? '进入布局编辑' : 'Edit Layout'}
            </button>
          </div>
        )}
      </div>
    </div>
  );
}

function PanelEditControls({
  panel,
  isZh,
  onToggleHeader,
  onCycleOpacity,
  onToggleLock,
  onBringFront,
  onDelete,
}: {
  panel: FreeGridPanelItem;
  isZh: boolean;
  onToggleHeader: () => void;
  onCycleOpacity: () => void;
  onToggleLock: () => void;
  onBringFront: () => void;
  onDelete: () => void;
}) {
  const showHeader = panel.showHeader !== false;
  const opacityLabel = panel.transparent
    ? 'T'
    : `${Math.round((panel.opacity ?? 1) * 100)}%`;

  return (
    <div
      className="flex items-center gap-0.5 shrink-0"
      onPointerDown={(e) => e.stopPropagation()}
    >
      <button
        type="button"
        onClick={onToggleHeader}
        title={isZh ? '切换标题栏' : 'Toggle Header'}
        className="w-5 h-5 rounded border-0 bg-transparent cursor-pointer flex items-center justify-center hover:bg-[var(--tv-hover)]"
        style={{ color: 'var(--tv-text-sec)' }}
      >
        {showHeader ? <IconEye size={12} /> : <IconEyeOff size={12} />}
      </button>
      <button
        type="button"
        onClick={onCycleOpacity}
        title={isZh ? '切换透明度' : 'Cycle Opacity'}
        className="h-5 px-1 rounded border-0 bg-transparent cursor-pointer text-[9.5px] font-semibold tabular-nums hover:bg-[var(--tv-hover)]"
        style={{ color: 'var(--tv-text-sec)' }}
      >
        {opacityLabel}
      </button>
      <button
        type="button"
        onClick={onToggleLock}
        title={panel.locked ? (isZh ? '解锁' : 'Unlock') : isZh ? '锁定' : 'Lock'}
        className="w-5 h-5 rounded border-0 bg-transparent cursor-pointer flex items-center justify-center hover:bg-[var(--tv-hover)]"
        style={{ color: panel.locked ? '#F59E0B' : 'var(--tv-text-sec)' }}
      >
        {panel.locked ? <IconLock size={11} /> : <IconUnlock size={11} />}
      </button>
      <button
        type="button"
        onClick={onBringFront}
        title={isZh ? '置于顶层' : 'Bring to Front'}
        className="w-5 h-5 rounded border-0 bg-transparent cursor-pointer flex items-center justify-center hover:bg-[var(--tv-hover)]"
        style={{ color: 'var(--tv-text-sec)' }}
      >
        <IconLayers size={11} />
      </button>
      <button
        type="button"
        onClick={onDelete}
        title={isZh ? '删除面板' : 'Remove Panel'}
        className="w-5 h-5 rounded border-0 bg-transparent cursor-pointer flex items-center justify-center hover:bg-[var(--tv-hover)]"
        style={{ color: 'var(--tv-down)' }}
      >
        {panel.locked ? <IconClose size={11} /> : <IconTrash size={11} />}
      </button>
    </div>
  );
}
