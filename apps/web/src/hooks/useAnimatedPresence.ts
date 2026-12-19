import { useEffect, useRef, useState } from 'react';
import { resolveAnimationScale } from '@tradiya/shared';
import { useWorkspaceStore } from '../stores/workspaceStore';

export function useAnimatedPresence(
  open: boolean,
  baseExitMs = 170,
): { mounted: boolean; exiting: boolean } {
  const animationSpeed = useWorkspaceStore(
    (s) => s.appearance.animationSpeed ?? 'normal',
  );
  const [keptMounted, setKeptMounted] = useState(open);

  const reducedMotion =
    typeof window !== 'undefined' &&
    Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches);
  const exitMs = reducedMotion
    ? 0
    : Math.round(baseExitMs * resolveAnimationScale(animationSpeed));

  useEffect(() => {
    if (open) {
      setKeptMounted(true);
      return;
    }
    if (!keptMounted) return;
    if (exitMs <= 0) {
      setKeptMounted(false);
      return;
    }
    const id = window.setTimeout(() => setKeptMounted(false), exitMs);
    return () => window.clearTimeout(id);
  }, [open, keptMounted, exitMs]);

  return {
    mounted: open || keptMounted,
    exiting: !open && keptMounted,
  };
}

export function useRetainedValue<T>(
  value: T | null,
  mounted: boolean,
): T | null {
  const ref = useRef<T | null>(value);
  if (value !== null) {
    ref.current = value;
  }
  return value ?? (mounted ? ref.current : null);
}
