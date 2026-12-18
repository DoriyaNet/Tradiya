export type InvalidationLevel = 'light' | 'full' | 'layout';

const PRIORITY: Record<InvalidationLevel, number> = {
  light: 1,
  full: 2,
  layout: 3,
};

export class InvalidationScheduler {
  private pendingLevel: InvalidationLevel | null = null;
  private rafId: number | null = null;
  private timeoutId: ReturnType<typeof setTimeout> | null = null;
  private destroyed = false;

  constructor(private readonly onFlush: (level: InvalidationLevel) => void) {}

  invalidate(level: InvalidationLevel): void {
    if (this.destroyed) return;

    if (this.pendingLevel === null || PRIORITY[level] > PRIORITY[this.pendingLevel]) {
      this.pendingLevel = level;
    }

    if (this.rafId !== null || this.timeoutId !== null) return;

    if (typeof requestAnimationFrame === 'function') {
      this.rafId = requestAnimationFrame(() => {
        this.rafId = null;
        this.flushNow();
      });
    } else {
      this.timeoutId = setTimeout(() => {
        this.timeoutId = null;
        this.flushNow();
      }, 0);
    }
  }

  flushNow(): void {
    if (this.destroyed || this.pendingLevel === null) return;
    const level = this.pendingLevel;
    this.pendingLevel = null;
    this.onFlush(level);
  }

  destroy(): void {
    this.destroyed = true;
    this.pendingLevel = null;
    if (this.rafId !== null && typeof cancelAnimationFrame === 'function') {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    if (this.timeoutId !== null) {
      clearTimeout(this.timeoutId);
      this.timeoutId = null;
    }
  }
}
