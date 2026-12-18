import type {
  DrawingObject,
  DrawingPoint,
  DrawingType,
  Interval,
  MagnetMode,
} from '@tradiya/shared';
import type { ColumnarBarStore } from '../model/ColumnarBarStore';
import {
  MAX_BAR_SPACING,
  MIN_BAR_SPACING,
  type TimeScale,
} from '../model/TimeScale';
import type { Pane } from '../core/Pane';
import type { MeasurementState, ZoomBoxRect } from '../primitives/CrosshairRenderer';
import { applyMagnet } from '../drawings/Magnet';
import {
  drawingPointToPixel,
  hitTestDrawings,
  pixelToDrawingPoint,
} from '../drawings/HitTest';
import type { DrawingManager } from '../drawings/DrawingManager';
import type { TradingOverlay, TradingHitRegion } from '../overlays/TradingOverlay';

export interface ContextMenuPayload {
  clientX: number;
  clientY: number;
  x: number;
  y: number;
  paneId: string;
  price: number;
  time: number | null;
  drawingId: string | null;
  drawing: DrawingObject | null;
}

export interface InteractionHost {
  readonly store: ColumnarBarStore;
  readonly timeScale: TimeScale;
  readonly drawingManager: DrawingManager;
  readonly tradingOverlay: TradingOverlay;
  getInterval(): Interval;
  getPanes(): readonly Pane[];
  getTimeAxisCanvas(): HTMLCanvasElement;
  getActiveTool(): DrawingType | null;
  setActiveTool(tool: DrawingType | null): void;
  getMagnetMode(): MagnetMode;
  getHideAllDrawings(): boolean;
  getLockAllDrawings(): boolean;
  setCrosshair(x: number, y: number, paneId: string | null): void;
  clearCrosshair(): void;
  setMeasurement(m: MeasurementState | null): void;
  setDraftDrawing(d: DrawingObject | null): void;
  getZoomBoxMode(): boolean;
  setZoomBoxMode(active: boolean): void;
  setZoomBoxRect(rect: ZoomBoxRect | null, paneId?: string | null): void;
  resetChartView(): void;
  resizePaneDivider(upperPaneId: string, lowerPaneId: string, deltaY: number): void;
  requestRender(level: 'light' | 'full' | 'layout'): void;
  notifyVisibleRangeChange(): void;
  notifyLayoutChange(): void;
  notifyDrawingsChange(): void;
  notifySelectionChange(id: string | null): void;
  notifyOrderDrag(orderId: string, newPrice: number, field?: 'price' | 'takeProfit' | 'stopLoss'): void;
  notifyClosePosition(symbol: string): void;
  notifyCancelOrder(orderId: string): void;
  notifyContextMenu(payload: ContextMenuPayload): void;
}

type DragMode =
  | { kind: 'none' }
  | { kind: 'pan_chart'; pane: Pane; lastX: number; lastY: number; vx: number; lastTime: number; pannedY: boolean }
  | { kind: 'zoom_price'; pane: Pane; lastY: number; anchorY: number }
  | { kind: 'zoom_time'; lastX: number; anchorX: number }
  | { kind: 'zoom_box'; pane: Pane; startX: number; startY: number }
  | { kind: 'resize_divider'; upperId: string; lowerId: string; lastClientY: number }
  | { kind: 'measure'; pane: Pane; startX: number; startY: number; startPrice: number; startIndex: number }
  | {
      kind: 'drag_drawing';
      pane: Pane;
      drawingId: string;
      handleIndex: number;
      beforeSnapshot: DrawingObject;
      startX: number;
      startY: number;
      startPoints: DrawingPoint[];
      changed: boolean;
    }
  | {
      kind: 'drag_trading';
      pane: Pane;
      region: TradingHitRegion;
      currentPrice: number;
    }
  | {
      kind: 'draw_freehand';
      pane: Pane;
      lastClientX: number;
      lastClientY: number;
    };

type DrawingInputMode =
  | { kind: 'freehand' }
  | { kind: 'polyline' }
  | { kind: 'points'; count: number };

function getDrawingInputMode(tool: DrawingType): DrawingInputMode {
  switch (tool) {
    case 'brush':
    case 'highlighter':
      return { kind: 'freehand' };
    case 'polyline':
      return { kind: 'polyline' };
    case 'hline':
    case 'hray':
    case 'vline':
    case 'cross_line':
    case 'text':
    case 'anchored_note':
    case 'price_label':
    case 'flag_mark':
      return { kind: 'points', count: 1 };
    case 'channel':
    case 'disjoint_channel':
    case 'flat_channel':
    case 'fib_extension':
    case 'fib_channel':
    case 'pitchfork':
    case 'rotated_rect':
    case 'triangle':
    case 'arc':
      return { kind: 'points', count: 3 };
    case 'abcd_pattern':
    case 'triangle_pattern':
    case 'elliott_correction':
      return { kind: 'points', count: 4 };
    case 'xabcd_pattern':
      return { kind: 'points', count: 5 };
    case 'elliott_impulse':
      return { kind: 'points', count: 6 };
    case 'head_shoulders':
      return { kind: 'points', count: 7 };
    default:
      return { kind: 'points', count: 2 };
  }
}

function defaultTextForTool(tool: DrawingType): string | undefined {
  if (tool === 'text') return 'Note';
  if (tool === 'anchored_note') return 'Anchored Note';
  if (tool === 'callout') return 'Callout';
  return undefined;
}

function syncPositionStopAnchor(draft: DrawingObject): void {
  if (
    (draft.type !== 'long_position' && draft.type !== 'short_position') ||
    draft.points.length < 2
  ) {
    return;
  }
  const p0 = draft.points[0];
  const p1 = draft.points[1];
  const delta = p1.price - p0.price;
  const fallbackDelta = Math.max(0.01, Math.abs(p0.price) * 0.01);
  const stopPrice =
    Math.abs(delta) > 1e-8
      ? p0.price - delta
      : draft.type === 'long_position'
        ? p0.price - fallbackDelta
        : p0.price + fallbackDelta;
  draft.points[2] = {
    time: p0.time,
    price: stopPrice,
    logicalFallback: p0.logicalFallback,
  };
}

function defaultStyleForTool(tool: DrawingType): DrawingObject['style'] {
  if (tool === 'highlighter') {
    return {
      color: '#F59E0B',
      lineWidth: 14,
      lineStyle: 'solid',
      fillColor: '#F59E0B',
      fillOpacity: 0.35,
      fontSize: 15,
      showLabels: true,
      extendLeft: false,
      extendRight: false,
    };
  }
  if (tool === 'long_position') {
    return {
      color: '#089981',
      lineWidth: 1.5,
      lineStyle: 'solid',
      fillColor: '#089981',
      fillOpacity: 0.18,
      fontSize: 15,
      showLabels: true,
      extendLeft: false,
      extendRight: false,
    };
  }
  if (tool === 'short_position' || tool === 'flag_mark') {
    return {
      color: '#F23645',
      lineWidth: 1.5,
      lineStyle: 'solid',
      fillColor: '#F23645',
      fillOpacity: 0.18,
      fontSize: 15,
      showLabels: true,
      extendLeft: false,
      extendRight: false,
    };
  }
  const isDashed =
    tool === 'hline' || tool === 'hray' || tool === 'vline' || tool === 'cross_line';
  return {
    color: tool === 'price_range' || tool === 'forecast' ? '#089981' : '#2962FF',
    lineWidth: isDashed ? 1.5 : 2,
    lineStyle: isDashed ? 'dashed' : 'solid',
    fillColor: '#2962FF',
    fillOpacity: 0.14,
    fontSize: 15,
    showLabels: true,
    extendLeft: false,
    extendRight: false,
  };
}

function generateDrawingId(): string {
  return `drw_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
}

export class InteractionController {
  private drag: DragMode = { kind: 'none' };
  private draft: DrawingObject | null = null;
  private draftStep = 0;
  private draftStartClient: { x: number; y: number } | null = null;

  private inertiaRaf: number | null = null;
  private inertiaVx = 0;
  private zoomTargetSpacing: number | null = null;
  private zoomAnchorX = 0;
  private zoomPaneWidth = 0;
  private zoomAnimRaf: number | null = null;
  private activeTouches = new Map<number, { x: number; y: number }>();
  private lastPinchDist = 0;

  private cleanupFns: Array<() => void> = [];
  private attachedPanes = new Set<string>();
  private dividerCleanups = new Map<HTMLElement, () => void>();

  constructor(private readonly host: InteractionHost) {
    this.bindGlobalListeners();
  }

  attachTimeAxis(canvas: HTMLCanvasElement): void {
    canvas.style.cursor = 'ew-resize';

    const onMouseDown = (e: MouseEvent) => {
      if (e.button !== 0) return;
      this.stopInertia();
      this.stopZoomAnim();
      const rect = canvas.getBoundingClientRect();
      const x = e.clientX - rect.left;
      const width = this.host.getPanes()[0]?.plotWidth ?? rect.width;
      this.drag = { kind: 'zoom_time', lastX: x, anchorX: Math.max(40, width - 24) };
    };

    const onDblClick = () => {
      this.stopInertia();
      this.stopZoomAnim();
      this.host.timeScale.resetScale();
      const panes = this.host.getPanes();
      for (let i = 0; i < panes.length; i++) {
        panes[i].priceScale.resetAutoScale();
      }
      this.host.requestRender('full');
      this.host.notifyVisibleRangeChange();
      this.host.notifyLayoutChange();
    };

    canvas.addEventListener('mousedown', onMouseDown);
    canvas.addEventListener('dblclick', onDblClick);
    this.cleanupFns.push(() => {
      canvas.removeEventListener('mousedown', onMouseDown);
      canvas.removeEventListener('dblclick', onDblClick);
    });
  }

  attachPane(pane: Pane): void {
    if (this.attachedPanes.has(pane.id)) return;
    this.attachedPanes.add(pane.id);

    const plotEl = pane.plotContainerEl;
    const axisEl = pane.priceAxisCanvas;
    axisEl.style.cursor = 'ns-resize';

    const getLocalPos = (e: MouseEvent, el: HTMLElement) => {
      const rect = el.getBoundingClientRect();
      return { x: e.clientX - rect.left, y: e.clientY - rect.top };
    };

    const onPlotMouseDown = (e: MouseEvent) => {
      if (e.button === 2) return;
      if (e.button !== 0) return;
      this.stopInertia();
      this.stopZoomAnim();

      const { x, y } = getLocalPos(e, plotEl);
      const width = pane.plotWidth;
      const height = pane.height;

      // 0. Zoom-Box Selection Mode
      if (this.host.getZoomBoxMode()) {
        this.drag = { kind: 'zoom_box', pane, startX: x, startY: y };
        this.host.setZoomBoxRect({ x1: x, y1: y, x2: x, y2: y }, pane.id);
        this.host.requestRender('light');
        return;
      }

      // 1. Shift+Drag Measurement Ruler
      if (e.shiftKey) {
        const startPrice = pane.priceScale.yToPrice(y, height);
        const startIndex = this.host.timeScale.xToIndex(x, width);
        this.drag = { kind: 'measure', pane, startX: x, startY: y, startPrice, startIndex };
        this.updateMeasurement(pane, x, y, startXValue(x), startYValue(y), startPrice, startIndex);
        return;
      }

      // 2. Active Drawing Tool Creation
      const activeTool = this.host.getActiveTool();
      if (activeTool) {
        this.handleDrawingToolMouseDown(pane, activeTool, x, y, e.clientX, e.clientY);
        return;
      }

      // 3. Trading Overlay Hit Test (Main pane only)
      if (pane.isMain) {
        const tHit = this.host.tradingOverlay.hitTest(x, y);
        if (tHit) {
          if (tHit.kind === 'close_position') {
            this.host.notifyClosePosition(tHit.symbol ?? tHit.id);
            return;
          }
          if (tHit.kind === 'cancel_order') {
            this.host.notifyCancelOrder(tHit.id);
            return;
          }
          this.drag = {
            kind: 'drag_trading',
            pane,
            region: tHit,
            currentPrice: tHit.price,
          };
          return;
        }
      }

      // 4. Existing Drawing Hit Test
      const hit = this.host.getHideAllDrawings()
        ? null
        : hitTestDrawings(
            this.host.drawingManager.getDrawingsRef() as DrawingObject[],
            pane.id,
            x,
            y,
            this.host.store,
            this.host.timeScale,
            pane.priceScale,
            this.host.getInterval(),
            width,
            height,
            this.host.drawingManager.getSelectedId(),
          );

      if (hit) {
        const prevSel = this.host.drawingManager.getSelectedId();
        this.host.drawingManager.selectDrawing(hit.drawing.id);
        if (prevSel !== hit.drawing.id) {
          this.host.notifySelectionChange(hit.drawing.id);
        }

        if (!hit.drawing.locked && !this.host.getLockAllDrawings()) {
          const snapshot = this.host.drawingManager.getDrawing(hit.drawing.id)!;
          this.drag = {
            kind: 'drag_drawing',
            pane,
            drawingId: hit.drawing.id,
            handleIndex: hit.handleIndex,
            beforeSnapshot: snapshot,
            startX: x,
            startY: y,
            startPoints: snapshot.points.map((p) => ({ ...p })),
            changed: false,
          };
        }
        this.host.requestRender('full');
        return;
      }

      // Clear selection if clicking empty chart space
      if (this.host.drawingManager.getSelectedId() !== null) {
        this.host.drawingManager.selectDrawing(null);
        this.host.notifySelectionChange(null);
        this.host.requestRender('full');
      }

      // 5. Chart Pan
      this.drag = {
        kind: 'pan_chart',
        pane,
        lastX: x,
        lastY: y,
        vx: 0,
        lastTime: performance.now(),
        pannedY: false,
      };
    };

    const onPlotMouseMove = (e: MouseEvent) => {
      const { x, y } = getLocalPos(e, plotEl);
      if (this.drag.kind === 'none') {
        this.host.setCrosshair(x, y, pane.id);
        if (this.draft) {
          this.updateDraftPreview(pane, x, y);
        }
      }
    };

    const onPlotMouseLeave = () => {
      if (this.drag.kind === 'none') {
        this.host.clearCrosshair();
      }
    };

    const onPlotDblClick = (e: MouseEvent) => {
      if (this.draft && this.draft.type === 'polyline' && this.draft.paneId === pane.id) {
        e.preventDefault();
        e.stopPropagation();
        this.finalizePolylineDraft();
      }
    };

    const onPlotWheel = (e: WheelEvent) => {
      e.preventDefault();
      this.stopInertia();
      const { x, y } = getLocalPos(e, plotEl);
      const width = pane.plotWidth;
      if (width <= 0) return;

      if (Math.abs(e.deltaX) > Math.abs(e.deltaY) && !e.ctrlKey && !e.metaKey) {
        this.stopZoomAnim();
        this.host.timeScale.scrollByPixels(-e.deltaX);
        this.host.timeScale.clampOffset(width, this.host.store.length);
        this.host.setCrosshair(x, y, pane.id);
        this.host.requestRender('full');
        this.host.notifyVisibleRangeChange();
        return;
      }

      let normDelta = e.deltaY;
      if (e.deltaMode === 1) normDelta *= 32;
      else if (e.deltaMode === 2) normDelta *= 400;
      normDelta = Math.max(-240, Math.min(240, normDelta));

      const factor = Math.exp(-normDelta * (e.ctrlKey || e.metaKey ? 0.005 : 0.0018));
      const isDiscreteWheel = Math.abs(e.deltaY) >= 40 && !e.ctrlKey && !e.metaKey;

      if (isDiscreteWheel && typeof requestAnimationFrame === 'function') {
        const baseSpacing = this.zoomTargetSpacing ?? this.host.timeScale.barSpacing;
        this.zoomTargetSpacing = Math.max(
          MIN_BAR_SPACING,
          Math.min(MAX_BAR_SPACING, baseSpacing * factor),
        );
        this.zoomAnchorX = x;
        this.zoomPaneWidth = width;
        this.host.setCrosshair(x, y, pane.id);
        this.startZoomAnim();
      } else {
        this.stopZoomAnim();
        this.host.timeScale.zoom(factor, x, width);
        this.host.timeScale.clampOffset(width, this.host.store.length);
        this.host.setCrosshair(x, y, pane.id);
        this.host.requestRender('full');
        this.host.notifyVisibleRangeChange();
      }
    };

    const onContextMenu = (e: MouseEvent) => {
      e.preventDefault();
      const { x, y } = getLocalPos(e, plotEl);
      const width = pane.plotWidth;
      const height = pane.height;
      const price = pane.priceScale.yToPrice(y, height);
      const idx = this.host.timeScale.xToIndex(x, width);
      const time = this.host.timeScale.indexToTime(idx, this.host.store, this.host.getInterval());

      const hit = this.host.getHideAllDrawings()
        ? null
        : hitTestDrawings(
            this.host.drawingManager.getDrawingsRef() as DrawingObject[],
            pane.id,
            x,
            y,
            this.host.store,
            this.host.timeScale,
            pane.priceScale,
            this.host.getInterval(),
            width,
            height,
            this.host.drawingManager.getSelectedId(),
          );

      if (hit) {
        this.host.drawingManager.selectDrawing(hit.drawing.id);
        this.host.notifySelectionChange(hit.drawing.id);
        this.host.requestRender('full');
      }

      this.host.notifyContextMenu({
        clientX: e.clientX,
        clientY: e.clientY,
        x,
        y,
        paneId: pane.id,
        price,
        time,
        drawingId: hit ? hit.drawing.id : null,
        drawing: hit ? this.host.drawingManager.getDrawing(hit.drawing.id) : null,
      });
    };

    const onAxisMouseDown = (e: MouseEvent) => {
      if (e.button !== 0) return;
      this.stopInertia();
      const { y } = getLocalPos(e, axisEl);
      this.drag = {
        kind: 'zoom_price',
        pane,
        lastY: y,
        anchorY: pane.height * 0.5,
      };
    };

    const onAxisDblClick = () => {
      pane.priceScale.resetAutoScale();
      this.host.notifyLayoutChange();
      this.host.requestRender('full');
    };

    const onAxisWheel = (e: WheelEvent) => {
      e.preventDefault();
      const { y } = getLocalPos(e, axisEl);
      const factor = e.deltaY < 0 ? 1.1 : 1 / 1.1;
      pane.priceScale.zoomAtY(factor, y, pane.height);
      this.host.notifyLayoutChange();
      this.host.requestRender('full');
    };

    // Touch events (pan & pinch-zoom)
    const onTouchStart = (e: TouchEvent) => {
      this.stopInertia();
      const rect = plotEl.getBoundingClientRect();
      for (let i = 0; i < e.changedTouches.length; i++) {
        const t = e.changedTouches[i];
        this.activeTouches.set(t.identifier, {
          x: t.clientX - rect.left,
          y: t.clientY - rect.top,
        });
      }
      if (this.activeTouches.size === 2) {
        const pts = Array.from(this.activeTouches.values());
        this.lastPinchDist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
      }
    };

    const onTouchMove = (e: TouchEvent) => {
      if (this.activeTouches.size === 0) return;
      e.preventDefault();
      const rect = plotEl.getBoundingClientRect();

      if (this.activeTouches.size === 1) {
        const t = e.changedTouches[0];
        const prev = this.activeTouches.get(t.identifier);
        if (prev) {
          const nx = t.clientX - rect.left;
          const ny = t.clientY - rect.top;
          const dx = nx - prev.x;
          this.host.timeScale.scrollByPixels(dx);
          this.host.timeScale.clampOffset(pane.plotWidth, this.host.store.length);
          this.activeTouches.set(t.identifier, { x: nx, y: ny });
          this.host.requestRender('full');
          this.host.notifyVisibleRangeChange();
        }
      } else if (this.activeTouches.size >= 2) {
        for (let i = 0; i < e.changedTouches.length; i++) {
          const t = e.changedTouches[i];
          if (this.activeTouches.has(t.identifier)) {
            this.activeTouches.set(t.identifier, {
              x: t.clientX - rect.left,
              y: t.clientY - rect.top,
            });
          }
        }
        const pts = Array.from(this.activeTouches.values());
        const dist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
        if (this.lastPinchDist > 0 && dist > 0) {
          const factor = dist / this.lastPinchDist;
          const midX = (pts[0].x + pts[1].x) * 0.5;
          this.host.timeScale.zoom(factor, midX, pane.plotWidth);
          this.host.timeScale.clampOffset(pane.plotWidth, this.host.store.length);
          this.host.requestRender('full');
          this.host.notifyVisibleRangeChange();
        }
        this.lastPinchDist = dist;
      }
    };

    const onTouchEnd = (e: TouchEvent) => {
      for (let i = 0; i < e.changedTouches.length; i++) {
        this.activeTouches.delete(e.changedTouches[i].identifier);
      }
      if (this.activeTouches.size < 2) {
        this.lastPinchDist = 0;
      }
    };

    plotEl.addEventListener('mousedown', onPlotMouseDown);
    plotEl.addEventListener('mousemove', onPlotMouseMove);
    plotEl.addEventListener('dblclick', onPlotDblClick);
    plotEl.addEventListener('mouseleave', onPlotMouseLeave);
    plotEl.addEventListener('wheel', onPlotWheel, { passive: false });
    plotEl.addEventListener('contextmenu', onContextMenu);
    plotEl.addEventListener('touchstart', onTouchStart, { passive: true });
    plotEl.addEventListener('touchmove', onTouchMove, { passive: false });
    plotEl.addEventListener('touchend', onTouchEnd);

    axisEl.addEventListener('mousedown', onAxisMouseDown);
    axisEl.addEventListener('dblclick', onAxisDblClick);
    axisEl.addEventListener('wheel', onAxisWheel, { passive: false });

    this.cleanupFns.push(() => {
      plotEl.removeEventListener('mousedown', onPlotMouseDown);
      plotEl.removeEventListener('mousemove', onPlotMouseMove);
      plotEl.removeEventListener('dblclick', onPlotDblClick);
      plotEl.removeEventListener('mouseleave', onPlotMouseLeave);
      plotEl.removeEventListener('wheel', onPlotWheel);
      plotEl.removeEventListener('contextmenu', onContextMenu);
      plotEl.removeEventListener('touchstart', onTouchStart);
      plotEl.removeEventListener('touchmove', onTouchMove);
      plotEl.removeEventListener('touchend', onTouchEnd);

      axisEl.removeEventListener('mousedown', onAxisMouseDown);
      axisEl.removeEventListener('dblclick', onAxisDblClick);
      axisEl.removeEventListener('wheel', onAxisWheel);
    });
  }

  attachDivider(dividerEl: HTMLElement, upperId: string, lowerId: string): void {
    const existing = this.dividerCleanups.get(dividerEl);
    if (existing) existing();

    const onMouseDown = (e: MouseEvent) => {
      if (e.button !== 0) return;
      e.preventDefault();
      this.drag = {
        kind: 'resize_divider',
        upperId,
        lowerId,
        lastClientY: e.clientY,
      };
    };

    dividerEl.addEventListener('mousedown', onMouseDown);
    this.dividerCleanups.set(dividerEl, () => {
      dividerEl.removeEventListener('mousedown', onMouseDown);
    });
  }

  private bindGlobalListeners(): void {
    if (typeof window === 'undefined') return;

    const onMouseMove = (e: MouseEvent) => {
      if (this.drag.kind === 'none') return;

      switch (this.drag.kind) {
        case 'pan_chart': {
          const rect = this.drag.pane.plotContainerEl.getBoundingClientRect();
          const x = e.clientX - rect.left;
          const y = e.clientY - rect.top;
          const dx = x - this.drag.lastX;
          const dy = y - this.drag.lastY;
          const now = performance.now();
          const dt = Math.max(1, now - this.drag.lastTime);

          this.host.timeScale.scrollByPixels(dx);
          this.host.timeScale.clampOffset(this.drag.pane.plotWidth, this.host.store.length);

          if (!this.drag.pane.priceScale.autoScale && dy !== 0) {
            this.drag.pane.priceScale.panByY(dy, this.drag.pane.height);
          }

          this.drag.vx = dx / dt;
          this.drag.lastX = x;
          this.drag.lastY = y;
          this.drag.lastTime = now;

          this.host.setCrosshair(x, y, this.drag.pane.id);
          this.host.requestRender('full');
          this.host.notifyVisibleRangeChange();
          break;
        }

        case 'zoom_price': {
          const rect = this.drag.pane.priceAxisCanvas.getBoundingClientRect();
          const y = e.clientY - rect.top;
          const dy = y - this.drag.lastY;
          this.drag.lastY = y;
          // Dragging up (dy < 0) zooms in
          const factor = Math.exp(-dy * 0.007);
          const wasAuto = this.drag.pane.priceScale.autoScale;
          this.drag.pane.priceScale.zoomAtY(factor, this.drag.anchorY, this.drag.pane.height);
          if (wasAuto) {
            this.host.notifyLayoutChange();
          }
          this.host.requestRender('full');
          break;
        }

        case 'zoom_time': {
          const rect = this.host.getTimeAxisCanvas().getBoundingClientRect();
          const x = e.clientX - rect.left;
          const dx = x - this.drag.lastX;
          this.drag.lastX = x;
          const factor = Math.exp(dx * 0.006);
          const width = this.host.getPanes()[0]?.plotWidth ?? rect.width;
          const anchorX = Math.max(40, width - 24);
          this.host.timeScale.zoom(factor, anchorX, width);
          this.host.timeScale.clampOffset(width, this.host.store.length);
          this.host.requestRender('full');
          this.host.notifyVisibleRangeChange();
          break;
        }

        case 'zoom_box': {
          const rect = this.drag.pane.plotContainerEl.getBoundingClientRect();
          const x = Math.max(0, Math.min(this.drag.pane.plotWidth, e.clientX - rect.left));
          const y = Math.max(0, Math.min(this.drag.pane.height, e.clientY - rect.top));
          this.host.setZoomBoxRect(
            { x1: this.drag.startX, y1: this.drag.startY, x2: x, y2: y },
            this.drag.pane.id,
          );
          this.host.requestRender('light');
          break;
        }

        case 'resize_divider': {
          const dy = e.clientY - this.drag.lastClientY;
          this.drag.lastClientY = e.clientY;
          this.host.resizePaneDivider(this.drag.upperId, this.drag.lowerId, dy);
          break;
        }

        case 'measure': {
          const rect = this.drag.pane.plotContainerEl.getBoundingClientRect();
          const x = e.clientX - rect.left;
          const y = e.clientY - rect.top;
          this.updateMeasurement(
            this.drag.pane,
            x,
            y,
            this.drag.startX,
            this.drag.startY,
            this.drag.startPrice,
            this.drag.startIndex,
          );
          break;
        }

        case 'drag_drawing': {
          const rect = this.drag.pane.plotContainerEl.getBoundingClientRect();
          const x = e.clientX - rect.left;
          const y = e.clientY - rect.top;
          this.handleDragDrawingMove(x, y);
          break;
        }

        case 'drag_trading': {
          const rect = this.drag.pane.plotContainerEl.getBoundingClientRect();
          const y = e.clientY - rect.top;
          const newPrice = this.drag.pane.priceScale.yToPrice(y, this.drag.pane.height);
          this.drag.currentPrice = newPrice;
          this.host.setCrosshair(e.clientX - rect.left, y, this.drag.pane.id);
          break;
        }

        case 'draw_freehand': {
          if (!this.draft) break;
          const dist = Math.hypot(
            e.clientX - this.drag.lastClientX,
            e.clientY - this.drag.lastClientY,
          );
          if (dist < 4) break;
          this.drag.lastClientX = e.clientX;
          this.drag.lastClientY = e.clientY;
          const rect = this.drag.pane.plotContainerEl.getBoundingClientRect();
          const x = Math.max(0, Math.min(this.drag.pane.plotWidth, e.clientX - rect.left));
          const y = Math.max(0, Math.min(this.drag.pane.height, e.clientY - rect.top));
          const pt = pixelToDrawingPoint(
            x,
            y,
            this.host.store,
            this.host.timeScale,
            this.drag.pane.priceScale,
            this.host.getInterval(),
            this.drag.pane.plotWidth,
            this.drag.pane.height,
          );
          this.draft.points.push(pt);
          this.host.setCrosshair(x, y, this.drag.pane.id);
          this.host.setDraftDrawing(this.draft);
          this.host.requestRender('light');
          break;
        }
      }
    };

    const onMouseUp = (e: MouseEvent) => {
      if (this.drag.kind === 'pan_chart') {
        const vx = this.drag.vx;
        const paneWidth = this.drag.pane.plotWidth;
        this.drag = { kind: 'none' };
        if (Math.abs(vx) > 0.08) {
          this.startInertia(vx, paneWidth);
        }
        return;
      }

      if (this.drag.kind === 'zoom_box') {
        const rect = this.drag.pane.plotContainerEl.getBoundingClientRect();
        const endX = Math.max(0, Math.min(this.drag.pane.plotWidth, e.clientX - rect.left));
        const dragWidth = Math.abs(endX - this.drag.startX);
        if (dragWidth > 12) {
          const xMin = Math.min(this.drag.startX, endX);
          const xMax = Math.max(this.drag.startX, endX);
          const minIdx = this.host.timeScale.xToIndex(xMin, this.drag.pane.plotWidth);
          const maxIdx = this.host.timeScale.xToIndex(xMax, this.drag.pane.plotWidth);
          this.host.timeScale.setVisibleLogicalRange(minIdx, maxIdx, this.drag.pane.plotWidth);
          this.host.timeScale.clampOffset(this.drag.pane.plotWidth, this.host.store.length);
          this.host.notifyVisibleRangeChange();
        }
        this.host.setZoomBoxRect(null);
        this.host.setZoomBoxMode(false);
        this.drag = { kind: 'none' };
        this.host.requestRender('full');
        return;
      }

      if (this.drag.kind === 'measure') {
        this.host.setMeasurement(null);
        this.drag = { kind: 'none' };
        return;
      }

      if (this.drag.kind === 'drag_drawing') {
        if (this.drag.changed) {
          const latest = this.host.drawingManager.getDrawing(this.drag.drawingId);
          if (latest) {
            this.host.drawingManager.updateDrawing(latest, this.drag.beforeSnapshot);
            this.host.notifyDrawingsChange();
          }
        }
        this.drag = { kind: 'none' };
        return;
      }

      if (this.drag.kind === 'drag_trading') {
        const { region, currentPrice } = this.drag;
        const field =
          region.kind === 'drag_tp'
            ? 'takeProfit'
            : region.kind === 'drag_sl'
              ? 'stopLoss'
              : 'price';
        this.host.notifyOrderDrag(region.id, currentPrice, field);
        this.drag = { kind: 'none' };
        return;
      }

      if (this.drag.kind === 'draw_freehand') {
        const committed = this.draft;
        this.draft = null;
        this.draftStep = 0;
        this.draftStartClient = null;
        this.drag = { kind: 'none' };
        this.host.setDraftDrawing(null);
        if (committed) {
          if (committed.points.length === 1) {
            committed.points.push({ ...committed.points[0] });
          }
          this.host.drawingManager.addDrawing(committed);
          this.host.drawingManager.selectDrawing(committed.id);
          this.host.setActiveTool(null);
          this.host.notifySelectionChange(committed.id);
          this.host.notifyDrawingsChange();
          this.host.requestRender('full');
        }
        return;
      }

      if (this.draft && this.draftStep === 1 && this.draftStartClient) {
        const mode = getDrawingInputMode(this.draft.type);
        const dist = Math.hypot(
          e.clientX - this.draftStartClient.x,
          e.clientY - this.draftStartClient.y,
        );
        // Support drag-to-draw for 2-point tools!
        if (dist > 6 && mode.kind === 'points' && mode.count === 2) {
          const pane = this.host.getPanes().find((p) => p.id === this.draft!.paneId);
          if (pane) {
            const rect = pane.plotContainerEl.getBoundingClientRect();
            const x = e.clientX - rect.left;
            const y = e.clientY - rect.top;
            this.finalizeTwoPointDraft(pane, x, y);
          }
        }
      }

      this.drag = { kind: 'none' };
    };

    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const active =
        typeof document !== 'undefined' ? (document.activeElement as HTMLElement | null) : null;
      const isEditable = (el: HTMLElement | null): boolean =>
        Boolean(
          el &&
            (el.tagName === 'INPUT' ||
              el.tagName === 'TEXTAREA' ||
              el.tagName === 'SELECT' ||
              el.isContentEditable),
        );
      if (isEditable(target) || isEditable(active)) {
        return;
      }

      if (e.key === 'Enter' && this.draft && this.draft.type === 'polyline') {
        e.preventDefault();
        this.finalizePolylineDraft();
        return;
      }

      if (e.key === 'Escape') {
        if (this.host.getZoomBoxMode()) {
          this.drag = { kind: 'none' };
          this.host.setZoomBoxRect(null);
          this.host.setZoomBoxMode(false);
          this.host.requestRender('light');
        } else if (this.draft) {
          this.draft = null;
          this.draftStep = 0;
          this.host.setDraftDrawing(null);
          this.host.requestRender('light');
        } else if (this.host.getActiveTool()) {
          this.host.setActiveTool(null);
        } else if (this.host.drawingManager.getSelectedId()) {
          this.host.drawingManager.selectDrawing(null);
          this.host.notifySelectionChange(null);
          this.host.requestRender('full');
        }
        return;
      }

      if (e.altKey && !e.ctrlKey && !e.metaKey && e.key.toLowerCase() === 'r') {
        e.preventDefault();
        this.stopInertia();
        this.stopZoomAnim();
        this.host.resetChartView();
        return;
      }

      if (!e.ctrlKey && !e.metaKey && !e.altKey) {
        const mainPane = this.host.getPanes()[0];
        const width = mainPane?.plotWidth ?? 0;
        if (width > 0) {
          const rightAnchorX = Math.max(40, width - 24);
          if (e.key === '+' || e.key === '=' || e.key === 'ArrowUp') {
            e.preventDefault();
            this.stopInertia();
            this.stopZoomAnim();
            this.host.timeScale.zoom(1.18, rightAnchorX, width);
            this.host.timeScale.clampOffset(width, this.host.store.length);
            this.host.requestRender('full');
            this.host.notifyVisibleRangeChange();
            return;
          }
          if (e.key === '-' || e.key === '_' || e.key === 'ArrowDown') {
            e.preventDefault();
            this.stopInertia();
            this.stopZoomAnim();
            this.host.timeScale.zoom(1 / 1.18, rightAnchorX, width);
            this.host.timeScale.clampOffset(width, this.host.store.length);
            this.host.requestRender('full');
            this.host.notifyVisibleRangeChange();
            return;
          }
          if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
            e.preventDefault();
            this.stopInertia();
            this.stopZoomAnim();
            this.host.timeScale.scrollByPixels(e.key === 'ArrowLeft' ? 60 : -60);
            this.host.timeScale.clampOffset(width, this.host.store.length);
            this.host.requestRender('full');
            this.host.notifyVisibleRangeChange();
            return;
          }
        }
      }

      if (e.key === 'Delete' || e.key === 'Backspace') {
        const selId = this.host.drawingManager.getSelectedId();
        const sel = selId ? this.host.drawingManager.getDrawing(selId) : null;
        if (sel && !sel.locked && !this.host.getLockAllDrawings()) {
          if (this.host.drawingManager.deleteSelected()) {
            this.host.notifySelectionChange(null);
            this.host.notifyDrawingsChange();
            this.host.requestRender('full');
          }
        }
        return;
      }

      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
        if (e.shiftKey) {
          if (this.host.drawingManager.redo()) {
            this.host.notifyDrawingsChange();
            this.host.requestRender('full');
          }
        } else if (this.host.drawingManager.undo()) {
          this.host.notifyDrawingsChange();
          this.host.requestRender('full');
        }
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') {
        if (this.host.drawingManager.redo()) {
          this.host.notifyDrawingsChange();
          this.host.requestRender('full');
        }
      }
    };

    window.addEventListener('mousemove', onMouseMove);
    window.addEventListener('mouseup', onMouseUp);
    window.addEventListener('keydown', onKeyDown);

    this.cleanupFns.push(() => {
      window.removeEventListener('mousemove', onMouseMove);
      window.removeEventListener('mouseup', onMouseUp);
      window.removeEventListener('keydown', onKeyDown);
    });
  }

  private handleDrawingToolMouseDown(
    pane: Pane,
    tool: DrawingType,
    x: number,
    y: number,
    clientX: number,
    clientY: number,
  ): void {
    const snapped = applyMagnet(
      this.host.getMagnetMode(),
      x,
      y,
      this.host.store,
      this.host.timeScale,
      pane.priceScale,
      this.host.getInterval(),
      pane.plotWidth,
      pane.height,
    ).point;

    const mode = getDrawingInputMode(tool);

    // Freehand stroke (brush / highlighter)
    if (mode.kind === 'freehand') {
      const freePt = pixelToDrawingPoint(
        x,
        y,
        this.host.store,
        this.host.timeScale,
        pane.priceScale,
        this.host.getInterval(),
        pane.plotWidth,
        pane.height,
      );
      this.draft = {
        id: generateDrawingId(),
        type: tool,
        paneId: pane.id,
        points: [freePt],
        style: defaultStyleForTool(tool),
        visible: true,
        locked: false,
        zIndex: this.host.drawingManager.allocateZIndex(),
        createdAt: Date.now(),
      };
      this.draftStep = 1;
      this.draftStartClient = { x: clientX, y: clientY };
      this.drag = { kind: 'draw_freehand', pane, lastClientX: clientX, lastClientY: clientY };
      this.host.setDraftDrawing(this.draft);
      this.host.requestRender('light');
      return;
    }

    // Open-ended polyline (click vertices, double-click or Enter to finish)
    if (mode.kind === 'polyline') {
      if (!this.draft || this.draft.paneId !== pane.id || this.draft.type !== tool) {
        this.draft = {
          id: generateDrawingId(),
          type: tool,
          paneId: pane.id,
          points: [snapped, { ...snapped }],
          style: defaultStyleForTool(tool),
          visible: true,
          locked: false,
          zIndex: this.host.drawingManager.allocateZIndex(),
          createdAt: Date.now(),
        };
        this.draftStep = 1;
        this.draftStartClient = { x: clientX, y: clientY };
        this.host.setDraftDrawing(this.draft);
        this.host.requestRender('light');
        return;
      }
      this.draft.points[this.draft.points.length - 1] = snapped;
      this.draft.points.push({ ...snapped });
      this.draftStep = this.draft.points.length - 1;
      this.host.setDraftDrawing(this.draft);
      this.host.requestRender('light');
      return;
    }

    // 1-click tools
    if (mode.count === 1) {
      const drawing: DrawingObject = {
        id: generateDrawingId(),
        type: tool,
        paneId: pane.id,
        points: [snapped],
        style: defaultStyleForTool(tool),
        text: defaultTextForTool(tool),
        visible: true,
        locked: false,
        zIndex: this.host.drawingManager.allocateZIndex(),
        createdAt: Date.now(),
      };
      this.host.drawingManager.addDrawing(drawing);
      this.host.drawingManager.selectDrawing(drawing.id);
      this.host.setActiveTool(null);
      this.host.notifySelectionChange(drawing.id);
      this.host.notifyDrawingsChange();
      this.host.requestRender('full');
      return;
    }

    // Multi-point tools (2..7 points)
    if (!this.draft || this.draft.paneId !== pane.id || this.draft.type !== tool) {
      this.draft = {
        id: generateDrawingId(),
        type: tool,
        paneId: pane.id,
        points: [snapped, { ...snapped }],
        style: defaultStyleForTool(tool),
        text: defaultTextForTool(tool),
        visible: true,
        locked: false,
        zIndex: this.host.drawingManager.allocateZIndex(),
        createdAt: Date.now(),
      };
      syncPositionStopAnchor(this.draft);
      this.draftStep = 1;
      this.draftStartClient = { x: clientX, y: clientY };
      this.host.setDraftDrawing(this.draft);
      this.host.requestRender('light');
      return;
    }

    this.draft.points[this.draftStep] = snapped;
    if (this.draftStep + 1 < mode.count) {
      this.draft.points.push({ ...snapped });
      this.draftStep += 1;
      this.host.setDraftDrawing(this.draft);
      this.host.requestRender('light');
      return;
    }

    // Commit multi-point draft
    syncPositionStopAnchor(this.draft);
    const committed = this.draft;
    this.draft = null;
    this.draftStep = 0;
    this.draftStartClient = null;
    this.host.setDraftDrawing(null);
    this.host.drawingManager.addDrawing(committed);
    this.host.drawingManager.selectDrawing(committed.id);
    this.host.setActiveTool(null);
    this.host.notifySelectionChange(committed.id);
    this.host.notifyDrawingsChange();
    this.host.requestRender('full');
  }

  private finalizePolylineDraft(): void {
    if (!this.draft || this.draft.type !== 'polyline') return;
    if (this.draft.points.length > 2) {
      this.draft.points.pop();
    }
    const committed = this.draft;
    this.draft = null;
    this.draftStep = 0;
    this.draftStartClient = null;
    this.host.setDraftDrawing(null);
    if (committed.points.length >= 2) {
      this.host.drawingManager.addDrawing(committed);
      this.host.drawingManager.selectDrawing(committed.id);
      this.host.setActiveTool(null);
      this.host.notifySelectionChange(committed.id);
      this.host.notifyDrawingsChange();
      this.host.requestRender('full');
    } else {
      this.host.requestRender('light');
    }
  }

  private finalizeTwoPointDraft(pane: Pane, x: number, y: number): void {
    if (!this.draft) return;
    const snapped = applyMagnet(
      this.host.getMagnetMode(),
      x,
      y,
      this.host.store,
      this.host.timeScale,
      pane.priceScale,
      this.host.getInterval(),
      pane.plotWidth,
      pane.height,
    ).point;
    this.draft.points[1] = snapped;
    syncPositionStopAnchor(this.draft);
    const committed = this.draft;
    this.draft = null;
    this.draftStep = 0;
    this.draftStartClient = null;
    this.host.setDraftDrawing(null);
    this.host.drawingManager.addDrawing(committed);
    this.host.drawingManager.selectDrawing(committed.id);
    this.host.setActiveTool(null);
    this.host.notifySelectionChange(committed.id);
    this.host.notifyDrawingsChange();
    this.host.requestRender('full');
  }

  private updateDraftPreview(pane: Pane, x: number, y: number): void {
    if (!this.draft || this.draft.paneId !== pane.id) return;
    const snapped = applyMagnet(
      this.host.getMagnetMode(),
      x,
      y,
      this.host.store,
      this.host.timeScale,
      pane.priceScale,
      this.host.getInterval(),
      pane.plotWidth,
      pane.height,
    ).point;
    const targetIdx =
      this.draft.type === 'polyline' ? this.draft.points.length - 1 : this.draftStep;
    this.draft.points[targetIdx] = snapped;
    syncPositionStopAnchor(this.draft);
    this.host.setDraftDrawing(this.draft);
    this.host.requestRender('light');
  }

  private handleDragDrawingMove(x: number, y: number): void {
    if (this.drag.kind !== 'drag_drawing') return;
    const { pane, drawingId, handleIndex, startX, startY, startPoints } = this.drag;
    const current = this.host.drawingManager.getDrawing(drawingId);
    if (!current || current.locked || this.host.getLockAllDrawings()) return;

    const width = pane.plotWidth;
    const height = pane.height;
    const interval = this.host.getInterval();

    if (handleIndex >= 0 && handleIndex < current.points.length) {
      const snapped = applyMagnet(
        this.host.getMagnetMode(),
        x,
        y,
        this.host.store,
        this.host.timeScale,
        pane.priceScale,
        interval,
        width,
        height,
      ).point;
      current.points[handleIndex] = snapped;
    } else {
      const dx = x - startX;
      const dy = y - startY;
      for (let i = 0; i < startPoints.length; i++) {
        const px = drawingPointToPixel(
          startPoints[i],
          this.host.store,
          this.host.timeScale,
          pane.priceScale,
          interval,
          width,
          height,
        );
        current.points[i] = pixelToDrawingPoint(
          px.x + dx,
          px.y + dy,
          this.host.store,
          this.host.timeScale,
          pane.priceScale,
          interval,
          width,
          height,
        );
      }
    }

    this.drag.changed = true;
    this.host.drawingManager.previewUpdate(current);
    this.host.requestRender('full');
  }

  private updateMeasurement(
    pane: Pane,
    endX: number,
    endY: number,
    startX: number,
    startY: number,
    startPrice: number,
    startIndex: number,
  ): void {
    const endPrice = pane.priceScale.yToPrice(endY, pane.height);
    const endIndex = this.host.timeScale.xToIndex(endX, pane.plotWidth);
    const priceDiff = endPrice - startPrice;
    const pctDiff = startPrice !== 0 ? (priceDiff / startPrice) * 100 : 0;
    const barCount = Math.abs(Math.round(endIndex - startIndex));

    const t0 = this.host.timeScale.indexToTime(startIndex, this.host.store, this.host.getInterval());
    const t1 = this.host.timeScale.indexToTime(endIndex, this.host.store, this.host.getInterval());
    let timeText = '';
    if (t0 !== null && t1 !== null) {
      const diffSec = Math.abs(Math.round(t1 - t0));
      const days = Math.floor(diffSec / 86400);
      const hrs = Math.floor((diffSec % 86400) / 3600);
      const mins = Math.floor((diffSec % 3600) / 60);
      if (days > 0) timeText = `${days}d ${hrs}h`;
      else if (hrs > 0) timeText = `${hrs}h ${mins}m`;
      else timeText = `${mins}m`;
    }

    this.host.setMeasurement({
      active: true,
      startX,
      startY,
      endX,
      endY,
      priceDiff,
      pctDiff,
      barCount,
      timeText,
    });
    this.host.requestRender('light');
  }

  private startInertia(initialVx: number, paneWidth: number): void {
    this.stopInertia();
    this.inertiaVx = initialVx;
    let lastTs = performance.now();

    const step = (ts: number) => {
      const dt = Math.min(32, Math.max(1, ts - lastTs));
      lastTs = ts;
      const dx = this.inertiaVx * dt;
      this.inertiaVx *= Math.pow(0.92, dt / 16);

      if (Math.abs(this.inertiaVx) < 0.02 || Math.abs(dx) < 0.2) {
        this.inertiaRaf = null;
        return;
      }

      this.host.timeScale.scrollByPixels(dx);
      this.host.timeScale.clampOffset(paneWidth, this.host.store.length);
      this.host.requestRender('full');
      this.host.notifyVisibleRangeChange();

      if (typeof requestAnimationFrame === 'function') {
        this.inertiaRaf = requestAnimationFrame(step);
      }
    };

    if (typeof requestAnimationFrame === 'function') {
      this.inertiaRaf = requestAnimationFrame(step);
    }
  }

  private startZoomAnim(): void {
    if (this.zoomAnimRaf !== null || typeof requestAnimationFrame !== 'function') return;
    let lastTs = typeof performance !== 'undefined' ? performance.now() : Date.now();

    const step = (ts: number) => {
      const dt = Math.min(32, Math.max(1, ts - lastTs));
      lastTs = ts;
      const target = this.zoomTargetSpacing;
      const current = this.host.timeScale.barSpacing;
      const width = this.zoomPaneWidth;

      if (target === null || width <= 0 || current <= 0) {
        this.zoomAnimRaf = null;
        this.zoomTargetSpacing = null;
        return;
      }

      const relDiff = Math.abs(target - current) / Math.max(0.01, current);
      if (relDiff < 0.002) {
        this.host.timeScale.zoom(target / current, this.zoomAnchorX, width);
        this.host.timeScale.clampOffset(width, this.host.store.length);
        this.host.requestRender('full');
        this.host.notifyVisibleRangeChange();
        this.zoomTargetSpacing = null;
        this.zoomAnimRaf = null;
        return;
      }

      const alpha = 1 - Math.exp(-dt / 26);
      const nextSpacing = current + (target - current) * alpha;
      this.host.timeScale.zoom(nextSpacing / current, this.zoomAnchorX, width);
      this.host.timeScale.clampOffset(width, this.host.store.length);
      this.host.requestRender('full');
      this.host.notifyVisibleRangeChange();

      this.zoomAnimRaf = requestAnimationFrame(step);
    };

    this.zoomAnimRaf = requestAnimationFrame(step);
  }

  private stopZoomAnim(): void {
    if (this.zoomAnimRaf !== null && typeof cancelAnimationFrame === 'function') {
      cancelAnimationFrame(this.zoomAnimRaf);
    }
    this.zoomAnimRaf = null;
    this.zoomTargetSpacing = null;
  }

  private stopInertia(): void {
    if (this.inertiaRaf !== null && typeof cancelAnimationFrame === 'function') {
      cancelAnimationFrame(this.inertiaRaf);
    }
    this.inertiaRaf = null;
    this.inertiaVx = 0;
  }

  destroy(): void {
    this.stopInertia();
    this.stopZoomAnim();
    for (let i = 0; i < this.cleanupFns.length; i++) {
      this.cleanupFns[i]();
    }
    this.cleanupFns = [];
    for (const fn of this.dividerCleanups.values()) {
      fn();
    }
    this.dividerCleanups.clear();
    this.attachedPanes.clear();
  }
}

function startXValue(x: number): number {
  return x;
}
function startYValue(y: number): number {
  return y;
}
