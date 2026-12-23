import { useEffect, useRef, useState } from 'react';
import { useSkinStore } from '../stores/skinStore';
import { useWorkspaceStore, type ToastItem } from '../stores/workspaceStore';

const BANNER_AUTO_DISMISS_MS = 4200;

export function TacticalAlertBanner() {
  const enabled = useSkinStore((s) => Boolean(s.resolved.config.tactical?.tacticalBanner));
  const toasts = useWorkspaceStore((s) => s.toasts);

  const seenIdsRef = useRef<Set<string> | null>(null);
  const timerRef = useRef<number | null>(null);
  const [active, setActive] = useState<ToastItem | null>(null);

  useEffect(() => {
    if (!enabled) {
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
        timerRef.current = null;
      }
      setActive(null);
    }
  }, [enabled]);

  useEffect(() => {
    const nextIds = new Set(toasts.map((toast) => toast.id));

    // Seed with existing toasts on initial mount so prior messages never replay.
    if (seenIdsRef.current === null) {
      seenIdsRef.current = nextIds;
      return;
    }

    const prevIds = seenIdsRef.current;
    seenIdsRef.current = nextIds;

    if (!enabled) return;

    let newestMatch: ToastItem | null = null;
    for (const toast of toasts) {
      if (
        !prevIds.has(toast.id) &&
        (toast.kind === 'alert' || toast.kind === 'trade')
      ) {
        newestMatch = toast;
      }
    }

    if (!newestMatch) return;

    setActive(newestMatch);
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
    }
    timerRef.current = window.setTimeout(() => {
      timerRef.current = null;
      setActive((current) => (current?.id === newestMatch.id ? null : current));
    }, BANNER_AUTO_DISMISS_MS);
  }, [toasts, enabled]);

  useEffect(() => {
    return () => {
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
        timerRef.current = null;
      }
    };
  }, []);

  if (!enabled || !active) return null;

  const isAlert = active.kind === 'alert';
  const toneColor = isAlert
    ? 'var(--tv-warning, #F59E0B)'
    : 'var(--tv-up, var(--tv-accent))';
  const badgeText = isAlert ? '[TACTICAL // ALERT]' : '[EXEC // ORDER]';
  const stripeTint = isAlert
    ? 'rgba(245, 158, 11, 0.14)'
    : 'rgba(8, 153, 129, 0.14)';

  return (
    <div
      className="pointer-events-none fixed left-0 right-0 z-[60] flex justify-center px-3 pt-1.5"
      style={{ top: 'var(--tv-topbar-h, 46px)' }}
      role="status"
      aria-live="polite"
    >
      <div
        key={active.id}
        data-banner-kind={active.kind}
        className="tv-cockpit-banner relative w-full max-w-[780px] overflow-hidden flex items-center gap-3 px-3.5 py-2"
        style={{
          backgroundColor: 'var(--tv-glass-popover-bg, var(--tv-surface))',
          backgroundImage: `repeating-linear-gradient(-45deg, transparent 0px, transparent 8px, ${stripeTint} 8px, ${stripeTint} 12px)`,
          border: '1px solid var(--tv-glass-border, var(--tv-border))',
          borderLeft: `3px solid ${toneColor}`,
          borderRadius: 'var(--tv-radius-sm, 4px)',
          backdropFilter: 'blur(var(--tv-glass-blur, 14px))',
          WebkitBackdropFilter: 'blur(var(--tv-glass-blur, 14px))',
          boxShadow: 'var(--tv-glass-shadow, 0 12px 32px rgba(0, 0, 0, 0.35))',
          color: 'var(--tv-text)',
        }}
      >
        <span
          className="shrink-0 text-[10.5px] font-bold tracking-[0.08em] uppercase px-1.5 py-0.5 leading-none"
          style={{
            fontFamily: 'var(--tv-font-mono)',
            color: toneColor,
            border: `1px solid ${toneColor}`,
            borderRadius: '2px',
            backgroundColor: 'rgba(0, 0, 0, 0.18)',
          }}
        >
          {badgeText}
        </span>

        <div className="min-w-0 flex-1 flex items-baseline gap-2.5 overflow-hidden">
          <span
            className="shrink-0 text-[12px] font-semibold tracking-[0.02em] truncate max-w-[220px]"
            style={{ color: 'var(--tv-text)' }}
          >
            {active.title}
          </span>
          {active.body && (
            <span
              className="min-w-0 flex-1 text-[11.5px] truncate tabular-nums"
              style={{
                color: 'var(--tv-text-sec)',
                fontFamily: 'var(--tv-font-mono)',
              }}
            >
              {active.body}
            </span>
          )}
        </div>

        <span
          className="hidden sm:inline-block shrink-0 text-[9.5px] tracking-[0.12em] uppercase opacity-75"
          style={{
            fontFamily: 'var(--tv-font-mono)',
            color: 'var(--tv-text-sec)',
          }}
        >
          CH-01 // LIVE
        </span>

        <div
          aria-hidden="true"
          className="tv-scan-line pointer-events-none absolute bottom-0 left-0 right-0 h-[1.5px]"
          style={{
            background: `linear-gradient(90deg, transparent 0%, ${toneColor} 45%, ${toneColor} 55%, transparent 100%)`,
            opacity: 0.9,
          }}
        />
      </div>
    </div>
  );
}
