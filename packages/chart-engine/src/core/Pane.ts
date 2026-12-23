import type {
  IndicatorComputeResult,
  PriceAxisSide,
  PriceScaleMode,
  RendererBackendKind,
} from '@tradiya/shared';
import { PriceScale } from '../model/PriceScale';
import type { IRendererBackend } from '../renderer/IRendererBackend';
import { createCanvasBackend } from '../renderer/Canvas2DBackend';
import { createRendererBackend } from '../renderer/WebGL2Backend';

export interface PaneOptions {
  id: string;
  isMain: boolean;
  heightRatio: number;
  priceScaleMode?: PriceScaleMode;
  priceAxisSide?: PriceAxisSide;
  backendKind?: RendererBackendKind;
}

export class Pane {
  readonly id: string;
  readonly isMain: boolean;
  heightRatio: number;
  collapsed = false;
  readonly priceScale: PriceScale;

  readonly rowEl: HTMLDivElement;
  readonly plotContainerEl: HTMLDivElement;
  readonly bgCanvas: HTMLCanvasElement;
  mainCanvas: HTMLCanvasElement;
  readonly textOverlayCanvas: HTMLCanvasElement;
  readonly topCanvas: HTMLCanvasElement;
  readonly priceAxisCanvas: HTMLCanvasElement;

  backendKind: RendererBackendKind;
  readonly bgBackend: IRendererBackend;
  mainBackend: IRendererBackend;
  readonly topBackend: IRendererBackend;
  readonly priceAxisBackend: IRendererBackend;

  indicatorResults: IndicatorComputeResult[] = [];
  plotWidth = 0;
  height = 0;
  priceAxisWidth = 68;

  private readonly doc: Document;
  private lastDpr = 1;

  constructor(doc: Document, opts: PaneOptions) {
    this.doc = doc;
    this.id = opts.id;
    this.isMain = opts.isMain;
    this.heightRatio = opts.heightRatio;
    this.backendKind = opts.backendKind ?? 'canvas2d';
    this.priceScale = new PriceScale(opts.priceScaleMode ?? 'normal');

    this.rowEl = doc.createElement('div');
    this.rowEl.dataset.paneId = opts.id;
    this.rowEl.style.position = 'relative';
    this.rowEl.style.display = 'flex';
    this.rowEl.style.flexDirection = 'row';
    this.rowEl.style.width = '100%';
    this.rowEl.style.overflow = 'hidden';

    this.plotContainerEl = doc.createElement('div');
    this.plotContainerEl.style.position = 'relative';
    this.plotContainerEl.style.flex = '1 1 auto';
    this.plotContainerEl.style.height = '100%';
    this.plotContainerEl.style.overflow = 'hidden';

    this.bgCanvas = doc.createElement('canvas');
    this.bgCanvas.style.position = 'absolute';
    this.bgCanvas.style.left = '0';
    this.bgCanvas.style.top = '0';
    this.bgCanvas.style.display = 'block';
    this.bgCanvas.style.pointerEvents = 'none';

    this.mainCanvas = this.createPlotMainCanvas();

    this.textOverlayCanvas = doc.createElement('canvas');
    this.textOverlayCanvas.style.position = 'absolute';
    this.textOverlayCanvas.style.left = '0';
    this.textOverlayCanvas.style.top = '0';
    this.textOverlayCanvas.style.pointerEvents = 'none';
    this.textOverlayCanvas.style.display = this.backendKind === 'webgl2' ? 'block' : 'none';

    this.topCanvas = doc.createElement('canvas');
    this.topCanvas.style.position = 'absolute';
    this.topCanvas.style.left = '0';
    this.topCanvas.style.top = '0';
    this.topCanvas.style.display = 'block';
    this.topCanvas.style.pointerEvents = 'none';

    this.plotContainerEl.appendChild(this.bgCanvas);
    this.plotContainerEl.appendChild(this.mainCanvas);
    this.plotContainerEl.appendChild(this.textOverlayCanvas);
    this.plotContainerEl.appendChild(this.topCanvas);

    this.priceAxisCanvas = doc.createElement('canvas');
    this.priceAxisCanvas.style.flex = '0 0 auto';
    this.priceAxisCanvas.style.display = 'block';

    if (opts.priceAxisSide === 'left') {
      this.rowEl.appendChild(this.priceAxisCanvas);
      this.rowEl.appendChild(this.plotContainerEl);
    } else {
      this.rowEl.appendChild(this.plotContainerEl);
      this.rowEl.appendChild(this.priceAxisCanvas);
    }

    this.bgBackend = createCanvasBackend(this.bgCanvas);
    this.mainBackend = createRendererBackend(
      this.mainCanvas,
      this.backendKind,
      this.textOverlayCanvas,
    );
    this.topBackend = createCanvasBackend(this.topCanvas);
    this.priceAxisBackend = createCanvasBackend(this.priceAxisCanvas);
  }

  private createPlotMainCanvas(): HTMLCanvasElement {
    const canvas = this.doc.createElement('canvas');
    canvas.style.position = 'absolute';
    canvas.style.left = '0';
    canvas.style.top = '0';
    canvas.style.display = 'block';
    return canvas;
  }

  setBackendKind(kind: RendererBackendKind): void {
    if (this.backendKind === kind) {
      this.textOverlayCanvas.style.display = kind === 'webgl2' ? 'block' : 'none';
      return;
    }

    (this.mainBackend as { destroy?: () => void }).destroy?.();

    this.backendKind = kind;
    const oldCanvas = this.mainCanvas;
    const nextCanvas = this.createPlotMainCanvas();

    // Replace canvas element so WebGL2 and 2D contexts never collide on the same element.
    this.plotContainerEl.insertBefore(nextCanvas, this.textOverlayCanvas);
    oldCanvas.remove();
    this.mainCanvas = nextCanvas;

    this.textOverlayCanvas.style.display = kind === 'webgl2' ? 'block' : 'none';
    this.mainBackend = createRendererBackend(
      this.mainCanvas,
      kind,
      this.textOverlayCanvas,
    );

    if (this.plotWidth > 0 && this.height > 0) {
      this.mainBackend.resize(this.plotWidth, this.height, this.lastDpr);
    }
  }

  setAxisSide(side: PriceAxisSide): void {
    if (side === 'none') {
      this.priceAxisCanvas.style.display = 'none';
      return;
    }
    this.priceAxisCanvas.style.display = 'block';
    if (side === 'left') {
      if (this.rowEl.firstChild !== this.priceAxisCanvas) {
        this.rowEl.insertBefore(this.priceAxisCanvas, this.plotContainerEl);
      }
    } else {
      if (this.rowEl.lastChild !== this.priceAxisCanvas) {
        this.rowEl.appendChild(this.priceAxisCanvas);
      }
    }
  }

  resize(plotWidth: number, height: number, axisWidth: number, dpr: number): void {
    const safeH = Math.max(1, Math.floor(height));
    const safePlotW = Math.max(1, Math.floor(plotWidth));
    const safeAxisW = Math.max(0, Math.floor(axisWidth));

    this.plotWidth = safePlotW;
    this.height = safeH;
    this.priceAxisWidth = safeAxisW;
    this.lastDpr = dpr;

    this.rowEl.style.height = `${safeH}px`;
    this.bgBackend.resize(safePlotW, safeH, dpr);
    this.mainBackend.resize(safePlotW, safeH, dpr);
    this.topBackend.resize(safePlotW, safeH, dpr);
    if (safeAxisW > 0) {
      this.priceAxisBackend.resize(safeAxisW, safeH, dpr);
    }
  }

  destroy(): void {
    (this.mainBackend as { destroy?: () => void }).destroy?.();
    this.rowEl.remove();
  }
}
