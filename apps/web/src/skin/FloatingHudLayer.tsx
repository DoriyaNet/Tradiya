import {
  useCallback,
  useRef,
  useState,
  type CSSProperties,
  type PointerEvent as ReactPointerEvent,
} from 'react';
import type { FloatingHudWidget, HudAnchor } from '@tradiya/shared';
import { useWorkspaceStore } from '../stores/workspaceStore';
import { useSkinStore } from '../stores/skinStore';
import { skinAudioEngine } from './SkinAudioEngine';
import {
  ClockPingWidget,
  CustomImageWidget,
  PnlTickerWidget,
  QuickTradePadWidget,
  TacticalCommsWidget,
} from './TradingWidgets';
import { IconLock, IconTrash, IconUnlock } from '../components/Icons';

interface HudDraftOffset {
  id: string;
  offsetX: number;
  offsetY: number;
}

function getAnchorStyle(
  anchor: HudAnchor,
  offsetX: number,
  offsetY: number,
): CSSProperties {
  const style: CSSProperties = {
    position: 'fixed',
    transformOrigin: anchor.replace('-', ' '),
  };
  if (anchor.startsWith('top')) {
    style.top = `${offsetY}px`;
  } else {
    style.bottom = `${offsetY}px`;
  }
  if (anchor.endsWith('left')) {
    style.left = `${offsetX}px`;
  } else {
    style.right = `${offsetX}px`;
  }
  return style;
}

function renderHudContent(widget: FloatingHudWidget) {
  switch (widget.type) {
    case 'pnl_ticker':
      return <PnlTickerWidget compact />;
    case 'quick_trade_pad':
      return <QuickTradePadWidget compact config={widget.config} />;
    case 'clock_ping':
      return <ClockPingWidget compact />;
    case 'custom_image':
      return <CustomImageWidget compact config={widget.config} />;
    case 'tactical_comms':
      return <TacticalCommsWidget compact />;
  }
}

export function FloatingHudLayer() {
  const resolved = useSkinStore((s) => s.resolved);
  const layoutEditMode = useSkinStore((s) => s.layoutEditMode);
  const updateActiveLayout = useSkinStore((s) => s.updateActiveLayout);
  const locale = useWorkspaceStore((s) => s.appearance.locale);
  const isZh = locale === 'zh-CN';

  const [draft, setDraft] = useState<HudDraftOffset | null>(null);
  const draftRef = useRef<HudDraftOffset | null>(null);

  const widgets = resolved.layout.hudWidgets.filter((w) => w.visible);

  const beginDrag = useCallback(
    (e: ReactPointerEvent<HTMLElement>, widget: FloatingHudWidget) => {
      if (!layoutEditMode || widget.locked || e.button !== 0) return;
      e.stopPropagation();
      e.preventDefault();

      const startX = e.clientX;
      const startY = e.clientY;
      const origX = widget.offsetX;
      const origY = widget.offsetY;
      const invertX = widget.anchor.endsWith('right');
      const invertY = widget.anchor.startsWith('bottom');

      const initDraft: HudDraftOffset = { id: widget.id, offsetX: origX, offsetY: origY };
      draftRef.current = initDraft;
      setDraft(initDraft);

      const onMove = (ev: PointerEvent) => {
        const dx = ev.clientX - startX;
        const dy = ev.clientY - startY;
        const next: HudDraftOffset = {
          id: widget.id,
          offsetX: Math.round(origX + (invertX ? -dx : dx)),
          offsetY: Math.round(origY + (invertY ? -dy : dy)),
        };
        draftRef.current = next;
        setDraft(next);
      };

      const onUp = () => {
        window.removeEventListener('pointermove', onMove);
        window.removeEventListener('pointerup', onUp);
        const final = draftRef.current;
        draftRef.current = null;
        setDraft(null);
        if (!final) return;

        void updateActiveLayout((cur) => ({
          ...cur,
          hudWidgets: cur.hudWidgets.map((w) =>
            w.id === final.id
              ? { ...w, offsetX: final.offsetX, offsetY: final.offsetY }
              : w,
          ),
        }));
      };

      window.addEventListener('pointermove', onMove);
      window.addEventListener('pointerup', onUp);
    },
    [layoutEditMode, updateActiveLayout],
  );

  const patchWidget = (
    id: string,
    mutator: (w: FloatingHudWidget) => FloatingHudWidget,
  ) => {
    void updateActiveLayout((cur) => ({
      ...cur,
      hudWidgets: cur.hudWidgets.map((w) => (w.id === id ? mutator(w) : w)),
    }));
  };

  const deleteWidget = (id: string) => {
    skinAudioEngine.play('ui-click');
    void updateActiveLayout((cur) => ({
      ...cur,
      hudWidgets: cur.hudWidgets.filter((w) => w.id !== id),
    }));
  };

  if (widgets.length === 0) return null;

  return (
    <div
      className="fixed inset-0 pointer-events-none z-[900]"
      aria-label="Floating HUD Layer"
    >
      {widgets.map((widget) => {
        const isDragging = draft?.id === widget.id;
        const offsetX = isDragging && draft ? draft.offsetX : widget.offsetX;
        const offsetY = isDragging && draft ? draft.offsetY : widget.offsetY;
        const scale = Number.isFinite(widget.scale)
          ? Math.max(0.5, Math.min(2, widget.scale))
          : 1;
        const opacity = Number.isFinite(widget.opacity)
          ? Math.max(0.1, Math.min(1, widget.opacity))
          : 1;

        const isMascot = widget.type === 'custom_image';

        return (
          <div
            key={widget.id}
            data-hud-widget-type={widget.type}
            data-hud-widget-id={widget.id}
            style={{
              ...getAnchorStyle(widget.anchor, offsetX, offsetY),
              width: `${widget.width}px`,
              height: `${widget.height}px`,
              transform: `scale(${scale})`,
              opacity,
              pointerEvents: layoutEditMode ? 'auto' : isMascot ? 'none' : 'auto',
              backgroundColor: isMascot
                ? 'transparent'
                : 'var(--tv-glass-bg, var(--tv-surface))',
              border: layoutEditMode
                ? '1px dashed var(--tv-accent)'
                : isMascot
                  ? 'none'
                  : '1px solid var(--tv-glass-border, var(--tv-border))',
              borderRadius: 'var(--tv-radius-md, 10px)',
              backdropFilter: isMascot ? undefined : 'blur(12px)',
              WebkitBackdropFilter: isMascot ? undefined : 'blur(12px)',
              boxShadow: isMascot ? undefined : '0 10px 30px rgba(0, 0, 0, 0.35)',
              display: 'flex',
              flexDirection: 'column',
              overflow: layoutEditMode ? 'visible' : 'hidden',
            }}
          >
            {layoutEditMode && (
              <div
                onPointerDown={(e) => beginDrag(e, widget)}
                className={`absolute -top-6 left-0 right-0 h-5 px-1.5 rounded flex items-center justify-between gap-1 text-[10px] ${
                  widget.locked ? '' : 'cursor-move'
                }`}
                style={{
                  backgroundColor: 'var(--tv-glass-popover-bg, rgba(10,12,18,0.9))',
                  border: '1px solid var(--tv-accent)',
                  color: 'var(--tv-text)',
                }}
              >
                <span className="font-semibold truncate">{widget.type}</span>
                <div
                  className="flex items-center gap-0.5 shrink-0"
                  onPointerDown={(e) => e.stopPropagation()}
                >
                  <button
                    type="button"
                    onClick={() =>
                      patchWidget(widget.id, (w) => ({
                        ...w,
                        scale: Math.max(0.6, Math.round((w.scale - 0.1) * 10) / 10),
                      }))
                    }
                    className="w-4 h-4 border-0 bg-transparent cursor-pointer text-[11px] leading-none"
                    style={{ color: 'var(--tv-text-sec)' }}
                    title={isZh ? '缩小' : 'Scale Down'}
                  >
                    −
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      patchWidget(widget.id, (w) => ({
                        ...w,
                        scale: Math.min(1.8, Math.round((w.scale + 0.1) * 10) / 10),
                      }))
                    }
                    className="w-4 h-4 border-0 bg-transparent cursor-pointer text-[11px] leading-none"
                    style={{ color: 'var(--tv-text-sec)' }}
                    title={isZh ? '放大' : 'Scale Up'}
                  >
                    +
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      patchWidget(widget.id, (w) => ({ ...w, locked: !w.locked }))
                    }
                    className="w-4 h-4 border-0 bg-transparent cursor-pointer flex items-center justify-center"
                    style={{ color: widget.locked ? '#F59E0B' : 'var(--tv-text-sec)' }}
                    title={widget.locked ? (isZh ? '解锁' : 'Unlock') : isZh ? '锁定' : 'Lock'}
                  >
                    {widget.locked ? <IconLock size={10} /> : <IconUnlock size={10} />}
                  </button>
                  <button
                    type="button"
                    onClick={() => deleteWidget(widget.id)}
                    className="w-4 h-4 border-0 bg-transparent cursor-pointer flex items-center justify-center"
                    style={{ color: 'var(--tv-down)' }}
                    title={isZh ? '删除' : 'Remove'}
                  >
                    <IconTrash size={10} />
                  </button>
                </div>
              </div>
            )}

            <div
              className="flex-1 flex flex-col min-w-0 min-h-0 overflow-hidden"
              style={{
                borderRadius: 'inherit',
                pointerEvents: layoutEditMode ? 'none' : 'auto',
              }}
            >
              {renderHudContent(widget)}
            </div>
          </div>
        );
      })}
    </div>
  );
}
