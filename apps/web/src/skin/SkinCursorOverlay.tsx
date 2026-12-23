import { useEffect, useMemo, useRef } from 'react';
import { useSkinStore } from '../stores/skinStore';

const TRAIL_COUNT = 10;
const BASE_CURSOR_PX = 28;

interface TrailSample {
  x: number;
  y: number;
  alpha: number;
}

function isChartZoneTarget(target: EventTarget | null): boolean {
  if (!(target instanceof Element)) return false;
  return Boolean(
    target.closest(
      'canvas, [data-chart-pane], [data-chart-id], [data-skin-cursor-zone="chart"]',
    ),
  );
}

export function SkinCursorOverlay() {
  const resolved = useSkinStore((s) => s.resolved);
  const cursorCfg = resolved.config.cursor;

  const cursorImg = useMemo(
    () => resolved.assets.resolveImage('cursor/cursor'),
    [resolved],
  );
  const trailImg = useMemo(
    () => resolved.assets.resolveImage('cursor/cursortrail'),
    [resolved],
  );

  // Never hide OS cursor when no custom cursor image asset is present
  const active = cursorCfg.enabled && cursorCfg.scope !== 'off' && Boolean(cursorImg?.url);

  const cursorElRef = useRef<HTMLImageElement | null>(null);
  const trailRefs = useRef<Array<HTMLDivElement | null>>([]);
  const stateRef = useRef({
    x: -100,
    y: -100,
    prevX: -100,
    visible: false,
    pressed: false,
    clickPulse: 0,
    angle: 0,
    scaleSpring: 1,
    trail: Array.from({ length: TRAIL_COUNT }, (): TrailSample => ({ x: -100, y: -100, alpha: 0 })),
    lastTrailAt: 0,
  });

  // Sync root document class / attribute
  useEffect(() => {
    const root = document.documentElement;
    if (!active) {
      root.classList.remove('tradiya-custom-cursor');
      root.removeAttribute('data-skin-cursor-scope');
      return;
    }

    if (cursorCfg.scope === 'app') {
      root.classList.add('tradiya-custom-cursor');
      root.removeAttribute('data-skin-cursor-scope');
    } else {
      root.classList.remove('tradiya-custom-cursor');
      root.setAttribute('data-skin-cursor-scope', 'chart');
    }

    return () => {
      root.classList.remove('tradiya-custom-cursor');
      root.removeAttribute('data-skin-cursor-scope');
    };
  }, [active, cursorCfg.scope]);

  // High-frequency pointer tracking & rAF animation
  useEffect(() => {
    if (!active) return;

    const st = stateRef.current;
    st.visible = false;

    const onPointerMove = (e: PointerEvent) => {
      st.x = e.clientX;
      st.y = e.clientY;
      st.visible = cursorCfg.scope === 'app' || isChartZoneTarget(e.target);

      if (cursorCfg.trail && st.visible) {
        const now = performance.now();
        if (now - st.lastTrailAt >= 18) {
          st.lastTrailAt = now;
          st.trail.pop();
          st.trail.unshift({ x: e.clientX, y: e.clientY, alpha: 0.72 });
        }
      }
    };

    const onPointerDown = () => {
      st.pressed = true;
      if (cursorCfg.expand) {
        st.clickPulse = 1;
      }
    };

    const onPointerUp = () => {
      st.pressed = false;
    };

    const onPointerLeave = () => {
      st.visible = false;
    };

    window.addEventListener('pointermove', onPointerMove, { passive: true });
    window.addEventListener('pointerdown', onPointerDown, { passive: true });
    window.addEventListener('pointerup', onPointerUp, { passive: true });
    document.addEventListener('pointerleave', onPointerLeave, { passive: true });

    let rafId = 0;
    const baseScale = Number.isFinite(cursorCfg.scale)
      ? Math.max(0.4, Math.min(2.5, cursorCfg.scale))
      : 1;

    const tick = () => {
      const dx = st.x - st.prevX;
      st.prevX = st.x;

      if (cursorCfg.rotate) {
        const targetAngle = Math.max(-18, Math.min(18, dx * 0.9));
        st.angle += (targetAngle - st.angle) * 0.22;
      } else {
        st.angle = 0;
      }

      if (cursorCfg.expand) {
        st.clickPulse *= 0.86;
        const targetScale = baseScale * (st.pressed ? 1.18 : 1 + st.clickPulse * 0.26);
        st.scaleSpring += (targetScale - st.scaleSpring) * 0.3;
      } else {
        st.scaleSpring = baseScale;
      }

      const cursorEl = cursorElRef.current;
      if (cursorEl) {
        if (st.visible) {
          cursorEl.style.opacity = '1';
          cursorEl.style.transform = `translate3d(${st.x}px, ${st.y}px, 0) scale(${st.scaleSpring.toFixed(3)}) rotate(${st.angle.toFixed(2)}deg)`;
        } else {
          cursorEl.style.opacity = '0';
        }
      }

      if (cursorCfg.trail) {
        for (let i = 0; i < TRAIL_COUNT; i++) {
          const sample = st.trail[i];
          sample.alpha *= 0.88;
          const node = trailRefs.current[i];
          if (!node) continue;
          if (sample.alpha > 0.02) {
            const s = (1 - i / TRAIL_COUNT) * baseScale;
            node.style.opacity = sample.alpha.toFixed(3);
            node.style.transform = `translate3d(${sample.x}px, ${sample.y}px, 0) translate(-50%, -50%) scale(${s.toFixed(3)})`;
          } else {
            node.style.opacity = '0';
          }
        }
      }

      rafId = window.requestAnimationFrame(tick);
    };

    rafId = window.requestAnimationFrame(tick);

    return () => {
      window.cancelAnimationFrame(rafId);
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('pointerup', onPointerUp);
      document.removeEventListener('pointerleave', onPointerLeave);
    };
  }, [active, cursorCfg.scope, cursorCfg.trail, cursorCfg.expand, cursorCfg.rotate, cursorCfg.scale]);

  if (!active || !cursorImg) return null;

  const trailSize = Math.max(8, Math.round(14 * (cursorCfg.scale || 1)));

  return (
    <div
      aria-hidden="true"
      style={{
        position: 'fixed',
        inset: 0,
        pointerEvents: 'none',
        zIndex: 99999,
        overflow: 'hidden',
      }}
    >
      {cursorCfg.trail &&
        Array.from({ length: TRAIL_COUNT }, (_, i) => (
          <div
            key={i}
            ref={(el) => {
              trailRefs.current[i] = el;
            }}
            style={{
              position: 'fixed',
              top: 0,
              left: 0,
              width: trailSize,
              height: trailSize,
              opacity: 0,
              willChange: 'transform, opacity',
              pointerEvents: 'none',
              borderRadius: trailImg ? undefined : '9999px',
              background: trailImg ? undefined : 'var(--tv-accent)',
              boxShadow: trailImg ? undefined : '0 0 10px var(--tv-accent)',
            }}
          >
            {trailImg && (
              <img
                src={trailImg.url}
                alt=""
                draggable={false}
                style={{ width: '100%', height: '100%', objectFit: 'contain', display: 'block' }}
              />
            )}
          </div>
        ))}

      <img
        ref={cursorElRef}
        src={cursorImg.url}
        alt=""
        draggable={false}
        style={{
          position: 'fixed',
          top: 0,
          left: 0,
          width: BASE_CURSOR_PX,
          height: BASE_CURSOR_PX,
          transformOrigin: '0 0',
          opacity: 0,
          willChange: 'transform, opacity',
          pointerEvents: 'none',
          userSelect: 'none',
          objectFit: 'contain',
        }}
      />
    </div>
  );
}
