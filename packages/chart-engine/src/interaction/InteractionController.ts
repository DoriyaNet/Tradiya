import type {
  DrawingObject,
  DrawingPoint,
  DrawingType,
  Interval,
  MagnetMode,
} from '@tradiya/shared';
import type { ColumnarBarStore } from '../model/ColumnarBarStore';
import type { TimeScale } from '../model/TimeScale';
import type { Pane } from '../core/Pane';
import type { MeasurementState } from '../primitives/CrosshairRenderer';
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
  resizePaneDivider(upperPaneId: string, lowerPaneId: string, deltaY: number): void;
  requestRender(level: 'light' | 'full' | 'layout'): void;
  notifyVisibleRangeChange(): void;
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
    };

function defaultStyleForTool(tool: DrawingType): DrawingObject['style'] {
  return {
    color: tool === 'price_range' ? '#089981' : '#2962FF',
    lineWidth: tool === 'hline' || tool === 'vline' ? 1.5 : 2,
    lineStyle: tool === 'hline' || tool === 'vline' ? 'dashed' : 'solid',
    fillColor: '#2962FF',
    fillOpacity: 0.14,
    fontSize: 13,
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
  private activeTouches = new Map<number, { x: number; y: number }>();
  private lastPinchDist = 0;

  private cleanupFns: Array<() => void> = [];
  private attachedPanes = new Set<string>();
  private dividerCleanups = new Map<HTMLElement, () => void>();

  constructor(private readonly host: InteractionHost) {
    this.bindGlobalListeners();
  }

  attachTimeAxis(canvas: HTMLCanvasElement): void {
    const onMouseDown = (e: MouseEvent) => {
      if (e.button !== 0) return;
      this.stopInertia();
      const rect = canvas.getBoundingClientRect();
      const x = e.clientX - rect.left;
      this.drag = { kind: 'zoom_time', lastX: x, anchorX: rect.width * 0.5 };
    };

    const onDblClick = () => {
      this.stopInertia();
      this.host.timeScale.scrollToRealTime();
      this.host.requestRender('full');
      this.host.notifyVisibleRangeChange();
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

    const getLocalPos = (e: MouseEvent, el: HTMLElement) => {
      const rect = el.getBoundingClientRect();
      return { x: e.clientX - rect.left, y: e.clientY - rect.top };
    };

    const onPlotMouseDown = (e: MouseEvent) => {
      if (e.button === 2) return;
      if (e.button !== 0) return;
      this.stopInertia();

      const { x, y } = getLocalPos(e, plotEl);
      const width = pane.plotWidth;
      const height = pane.height;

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

    const onPlotWheel = (e: WheelEvent) => {
      e.preventDefault();
      this.stopInertia();
      const { x } = getLocalPos(e, plotEl);
      const width = pane.plotWidth;
      if (width <= 0) return;

      if (Math.abs(e.deltaX) > Math.abs(e.deltaY) && !e.ctrlKey && !e.metaKey) {
        this.host.timeScale.scrollByPixels(-e.deltaX);
      } else {
        const delta = -e.deltaY;
        const factor = delta > 0 ? 1.1 : 1 / 1.1;
        this.host.timeScale.zoom(factor, x, width);
      }

      this.host.timeScale.clampOffset(width, this.host.store.length);
      this.host.setCrosshair(x, getLocalPos(e, plotEl).y, pane.id);
      this.host.requestRender('full');
      this.host.notifyVisibleRangeChange();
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
      this.host.requestRender('full');
    };

    const onAxisWheel = (e: WheelEvent) => {
      e.preventDefault();
      const { y } = getLocalPos(e, axisEl);
      const factor = e.deltaY < 0 ? 1.1 : 1 / 1.1;
      pane.priceScale.zoomAtY(factor, y, pane.height);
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
          const factor = Math.exp(-dy * 0.008);
          this.drag.pane.priceScale.zoomAtY(factor, this.drag.anchorY, this.drag.pane.height);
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
          this.host.timeScale.zoom(factor, this.drag.anchorX, width);
          this.host.timeScale.clampOffset(width, this.host.store.length);
          this.host.requestRender('full');
          this.host.notifyVisibleRangeChange();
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

      if (this.draft && this.draftStep === 1 && this.draftStartClient) {
        const dist = Math.hypot(
          e.clientX - this.draftStartClient.x,
          e.clientY - this.draftStartClient.y,
        );
        // Support drag-to-draw for 2-point tools!
        if (dist > 6 && this.draft.type !== 'channel') {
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
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.isContentEditable)
      ) {
        return;
      }

      if (e.key === 'Escape') {
        if (this.draft) {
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

    // 1-click tools
    if (tool === 'hline' || tool === 'vline' || tool === 'text') {
      const drawing: DrawingObject = {
        id: generateDrawingId(),
        type: tool,
        paneId: pane.id,
        points: [snapped],
        style: defaultStyleForTool(tool),
        text: tool === 'text' ? 'Note' : undefined,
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

    // 2-point & 3-point tools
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

    if (tool === 'channel' && this.draftStep === 1) {
      this.draft.points[1] = snapped;
      this.draft.points[2] = { ...snapped };
      this.draftStep = 2;
      this.host.setDraftDrawing(this.draft);
      this.host.requestRender('light');
      return;
    }

    // Commit draft
    if (tool === 'channel' && this.draftStep === 2) {
      this.draft.points[2] = snapped;
    } else {
      this.draft.points[1] = snapped;
    }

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
    if (this.draft.type === 'channel' && this.draftStep === 2) {
      this.draft.points[2] = snapped;
    } else {
      this.draft.points[1] = snapped;
    }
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

  private stopInertia(): void {
    if (this.inertiaRaf !== null && typeof cancelAnimationFrame === 'function') {
      cancelAnimationFrame(this.inertiaRaf);
    }
    this.inertiaRaf = null;
    this.inertiaVx = 0;
  }

  destroy(): void {
    this.stopInertia();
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
