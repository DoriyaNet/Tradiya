import type { ReactElement } from 'react';

interface IconProps {
  size?: number;
  className?: string;
}

const baseProps = (size: number, className?: string) => ({
  width: size,
  height: size,
  viewBox: '0 0 24 24',
  fill: 'none',
  stroke: 'currentColor',
  strokeWidth: 1.4,
  strokeLinecap: 'round' as const,
  strokeLinejoin: 'round' as const,
  style: { flexShrink: 0 },
  className,
});

export function IconSearch({ size = 16, className }: IconProps): ReactElement {
  return (
    <svg {...baseProps(size, className)}>
      <circle cx="11" cy="11" r="7" />
      <path d="M20 20l-4-4" />
    </svg>
  );
}

export function IconCandles({ size = 16, className }: IconProps): ReactElement {
  return (
    <svg {...baseProps(size, className)}>
      <path d="M7 4v3m0 8v5M5 7h4v8H5z" />
      <path d="M17 3v5m0 7v6M15 8h4v7h-4z" />
    </svg>
  );
}

export function IconIndicators({ size = 16, className }: IconProps): ReactElement {
  return (
    <svg {...baseProps(size, className)}>
      <path d="M3 17l5-6 4 3 5-7 4 3" />
      <path d="M3 21h18" />
    </svg>
  );
}

export function IconAlert({ size = 16, className }: IconProps): ReactElement {
  return (
    <svg {...baseProps(size, className)}>
      <path d="M18 8a6 6 0 10-12 0c0 7-3 8-3 8h18s-3-1-3-8" />
      <path d="M13.7 20a2 2 0 01-3.4 0" />
    </svg>
  );
}

export function IconReplay({ size = 16, className }: IconProps): ReactElement {
  return (
    <svg {...baseProps(size, className)}>
      <path d="M11 6l-6 6 6 6V6z" />
      <path d="M19 6l-6 6 6 6V6z" />
    </svg>
  );
}

export function IconUndo({ size = 15, className }: IconProps): ReactElement {
  return (
    <svg {...baseProps(size, className)}>
      <path d="M9 7L4 12l5 5" />
      <path d="M4 12h11a5 5 0 010 10h-2" />
    </svg>
  );
}

export function IconRedo({ size = 15, className }: IconProps): ReactElement {
  return (
    <svg {...baseProps(size, className)}>
      <path d="M15 7l5 5-5 5" />
      <path d="M20 12H9a5 5 0 000 10h2" />
    </svg>
  );
}

export function IconLayout({ size = 16, className }: IconProps): ReactElement {
  return (
    <svg {...baseProps(size, className)}>
      <rect x="3" y="3" width="18" height="18" rx="1.5" />
      <path d="M12 3v18M3 12h18" />
    </svg>
  );
}

export function IconCamera({ size = 16, className }: IconProps): ReactElement {
  return (
    <svg {...baseProps(size, className)}>
      <path d="M4 8h3l2-2h6l2 2h3v11H4V8z" />
      <circle cx="12" cy="13.5" r="3" />
    </svg>
  );
}

export function IconSun({ size = 16, className }: IconProps): ReactElement {
  return (
    <svg {...baseProps(size, className)}>
      <circle cx="12" cy="12" r="4" />
      <path d="M12 2v2m0 16v2M4.9 4.9l1.4 1.4m11.4 11.4l1.4 1.4M2 12h2m16 0h2M4.9 19.1l1.4-1.4m11.4-11.4l1.4-1.4" />
    </svg>
  );
}

export function IconMoon({ size = 16, className }: IconProps): ReactElement {
  return (
    <svg {...baseProps(size, className)}>
      <path d="M20.5 14.5A8.5 8.5 0 019.5 3.5a8.5 8.5 0 1011 11z" />
    </svg>
  );
}

export function IconCrosshair({ size = 18, className }: IconProps): ReactElement {
  return (
    <svg {...baseProps(size, className)}>
      <path d="M12 3v6m0 6v6M3 12h6m6 0h6" />
      <circle cx="12" cy="12" r="1.5" />
    </svg>
  );
}

export function IconTrendline({ size = 18, className }: IconProps): ReactElement {
  return (
    <svg {...baseProps(size, className)}>
      <circle cx="6" cy="17" r="2" />
      <circle cx="18" cy="7" r="2" />
      <path d="M7.6 15.7L16.4 8.3" />
    </svg>
  );
}

export function IconFib({ size = 18, className }: IconProps): ReactElement {
  return (
    <svg {...baseProps(size, className)}>
      <path d="M4 6h16M4 10h16M4 14h16M4 18h16" />
      <circle cx="7" cy="6" r="1.3" fill="currentColor" />
      <circle cx="17" cy="18" r="1.3" fill="currentColor" />
    </svg>
  );
}

export function IconRect({ size = 18, className }: IconProps): ReactElement {
  return (
    <svg {...baseProps(size, className)}>
      <rect x="4" y="6" width="16" height="12" rx="1" />
      <circle cx="4" cy="6" r="1.3" fill="currentColor" />
      <circle cx="20" cy="18" r="1.3" fill="currentColor" />
    </svg>
  );
}

export function IconMeasure({ size = 18, className }: IconProps): ReactElement {
  return (
    <svg {...baseProps(size, className)}>
      <path d="M5 17V7h14v10" />
      <path d="M12 7v10m-3-3l3 3 3-3" />
    </svg>
  );
}

export function IconText({ size = 18, className }: IconProps): ReactElement {
  return (
    <svg {...baseProps(size, className)}>
      <path d="M5 6h14M12 6v13M9 19h6" />
    </svg>
  );
}

export function IconArrowTool({ size = 18, className }: IconProps): ReactElement {
  return (
    <svg {...baseProps(size, className)}>
      <path d="M5 19L19 5M11 5h8v8" />
    </svg>
  );
}

export function IconMagnet({ size = 18, className }: IconProps): ReactElement {
  return (
    <svg {...baseProps(size, className)}>
      <path d="M6 5v7a6 6 0 0012 0V5" />
      <path d="M6 8h3M15 8h3" />
    </svg>
  );
}

export function IconTrash({ size = 16, className }: IconProps): ReactElement {
  return (
    <svg {...baseProps(size, className)}>
      <path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13" />
    </svg>
  );
}

export function IconEye({ size = 14, className }: IconProps): ReactElement {
  return (
    <svg {...baseProps(size, className)}>
      <path d="M2 12s4-6 10-6 10 6 10 6-4 6-10 6-10-6-10-6z" />
      <circle cx="12" cy="12" r="2.5" />
    </svg>
  );
}

export function IconEyeOff({ size = 14, className }: IconProps): ReactElement {
  return (
    <svg {...baseProps(size, className)}>
      <path d="M3 3l18 18M10.6 10.6a2 2 0 002.8 2.8" />
      <path d="M9.9 5.1A10.6 10.6 0 0112 5c6 0 10 7 10 7a16.8 16.8 0 01-3.1 4.2M6.7 6.7A16.5 16.5 0 002 12s4 7 10 7a10.4 10.4 0 004.3-.9" />
    </svg>
  );
}

export function IconWatchlist({ size = 17, className }: IconProps): ReactElement {
  return (
    <svg {...baseProps(size, className)}>
      <path d="M4 6h16M4 12h16M4 18h10" />
    </svg>
  );
}

export function IconLayers({ size = 17, className }: IconProps): ReactElement {
  return (
    <svg {...baseProps(size, className)}>
      <path d="M12 3l9 5-9 5-9-5 9-5z" />
      <path d="M3 13l9 5 9-5" />
      <path d="M3 17l9 4 9-4" />
    </svg>
  );
}

export function IconCode({ size = 16, className }: IconProps): ReactElement {
  return (
    <svg {...baseProps(size, className)}>
      <path d="M8 7l-5 5 5 5M16 7l5 5-5 5M13 5l-2 14" />
    </svg>
  );
}

export function IconTrading({ size = 16, className }: IconProps): ReactElement {
  return (
    <svg {...baseProps(size, className)}>
      <path d="M4 17l5-5 4 4 7-8" />
      <path d="M16 8h4v4" />
    </svg>
  );
}

export function IconChevronDown({ size = 12, className }: IconProps): ReactElement {
  return (
    <svg {...baseProps(size, className)}>
      <path d="M6 9l6 6 6-6" />
    </svg>
  );
}

export function IconClose({ size = 16, className }: IconProps): ReactElement {
  return (
    <svg {...baseProps(size, className)} strokeWidth={1.75}>
      <path d="M6.5 6.5l11 11M17.5 6.5l-11 11" />
    </svg>
  );
}

export function IconCheck({ size = 14, className }: IconProps): ReactElement {
  return (
    <svg {...baseProps(size, className)} strokeWidth={1.9}>
      <path d="M5 12.5l4.5 4.5L19 7.5" />
    </svg>
  );
}

export function IconPlay({ size = 14, className }: IconProps): ReactElement {
  return (
    <svg {...baseProps(size, className)}>
      <path d="M7 5l11 7-11 7V5z" fill="currentColor" />
    </svg>
  );
}

export function IconPause({ size = 14, className }: IconProps): ReactElement {
  return (
    <svg {...baseProps(size, className)}>
      <path d="M7 5h3v14H7zM14 5h3v14h-3z" fill="currentColor" />
    </svg>
  );
}

export function IconStepForward({ size = 14, className }: IconProps): ReactElement {
  return (
    <svg {...baseProps(size, className)}>
      <path d="M6 5l9 7-9 7V5z" fill="currentColor" />
      <path d="M18 5v14" />
    </svg>
  );
}

export function IconSettings({ size = 15, className }: IconProps): ReactElement {
  return (
    <svg {...baseProps(size, className)}>
      <circle cx="12" cy="12" r="3" />
      <path d="M19.4 15a1.65 1.65 0 00.33 1.82l.06.06a2 2 0 01-2.83 2.83l-.06-.06a1.65 1.65 0 00-1.82-.33 1.65 1.65 0 00-1 1.51V21a2 2 0 01-4 0v-.09a1.65 1.65 0 00-1-1.51 1.65 1.65 0 00-1.82.33l-.06.06a2 2 0 01-2.83-2.83l.06-.06a1.65 1.65 0 00.33-1.82 1.65 1.65 0 00-1.51-1H3a2 2 0 010-4h.09a1.65 1.65 0 001.51-1 1.65 1.65 0 00-.33-1.82l-.06-.06a2 2 0 012.83-2.83l.06.06a1.65 1.65 0 001.82.33H9a1.65 1.65 0 001-1.51V3a2 2 0 014 0v.09a1.65 1.65 0 001 1.51 1.65 1.65 0 001.82-.33l.06-.06a2 2 0 012.83 2.83l-.06.06a1.65 1.65 0 00-.33 1.82V9c.26.6.85 1 1.51 1H21a2 2 0 010 4h-.09a1.65 1.65 0 00-1.51 1z" />
    </svg>
  );
}

export function IconLock({ size = 15, className }: IconProps): ReactElement {
  return (
    <svg {...baseProps(size, className)}>
      <rect x="5" y="11" width="14" height="9" rx="1.5" />
      <path d="M8 11V7a4 4 0 018 0v4" />
    </svg>
  );
}

export function IconUnlock({ size = 15, className }: IconProps): ReactElement {
  return (
    <svg {...baseProps(size, className)}>
      <rect x="5" y="11" width="14" height="9" rx="1.5" />
      <path d="M8 11V7a4 4 0 017.8-1.2" />
    </svg>
  );
}

export function IconStar({
  size = 13,
  filled = false,
  className,
}: IconProps & { filled?: boolean }): ReactElement {
  return (
    <svg {...baseProps(size, className)}>
      <path
        d="M12 3l2.7 5.5 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.8 1-6.1-4.4-4.3 6.1-.9L12 3z"
        fill={filled ? 'currentColor' : 'none'}
      />
    </svg>
  );
}

export function IconChevronUp({ size = 12, className }: IconProps): ReactElement {
  return (
    <svg {...baseProps(size, className)}>
      <path d="M6 15l6-6 6 6" />
    </svg>
  );
}

export function IconCopy({ size = 13, className }: IconProps): ReactElement {
  return (
    <svg {...baseProps(size, className)}>
      <rect x="9" y="9" width="11" height="11" rx="1.5" />
      <path d="M5 15H4a1.5 1.5 0 01-1.5-1.5V4A1.5 1.5 0 014 2.5h9.5A1.5 1.5 0 0115 4v1" />
    </svg>
  );
}

export function IconReset({ size = 14, className }: IconProps): ReactElement {
  return (
    <svg {...baseProps(size, className)}>
      <path d="M3 12a9 9 0 103-6.7L3 8" />
      <path d="M3 3v5h5" />
    </svg>
  );
}

export function IconZoomIn({ size = 20, className }: IconProps): ReactElement {
  return (
    <svg {...baseProps(size, className)}>
      <circle cx="10.5" cy="10.5" r="6.5" />
      <path d="M10.5 7.5v6M7.5 10.5h6M15.5 15.5L20 20" />
    </svg>
  );
}

export function IconDataWindow({ size = 20, className }: IconProps): ReactElement {
  return (
    <svg {...baseProps(size, className)}>
      <rect x="3" y="4" width="18" height="16" rx="1.5" />
      <path d="M3 9h18M9 9v11" />
    </svg>
  );
}

export function IconGoRealtime({ size = 15, className }: IconProps): ReactElement {
  return (
    <svg {...baseProps(size, className)}>
      <path d="M6 7l5 5-5 5M13 7l5 5-5 5" />
    </svg>
  );
}

export function IconWindowMinimize({ size = 12, className }: IconProps): ReactElement {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 12 12"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.15}
      strokeLinecap="square"
      className={className}
    >
      <path d="M1.5 6h9" />
    </svg>
  );
}

export function IconWindowMaximize({ size = 12, className }: IconProps): ReactElement {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 12 12"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.15}
      strokeLinejoin="miter"
      className={className}
    >
      <rect x="2" y="2" width="8" height="8" />
    </svg>
  );
}

export function IconWindowRestore({ size = 12, className }: IconProps): ReactElement {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 12 12"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.15}
      strokeLinejoin="miter"
      className={className}
    >
      <rect x="1.75" y="3.5" width="6.75" height="6.75" />
      <path d="M3.5 3.5V1.75h6.75V8.5H8.5" />
    </svg>
  );
}

export function IconWindowClose({ size = 12, className }: IconProps): ReactElement {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 12 12"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.15}
      strokeLinecap="square"
      className={className}
    >
      <path d="M2 2l8 8M10 2L2 10" />
    </svg>
  );
}

export function IconPanelLeftOpen({ size = 18, className }: IconProps): ReactElement {
  return (
    <svg {...baseProps(size, className)}>
      <rect x="3" y="4" width="18" height="16" rx="2" />
      <path d="M9 4v16" />
      <path d="M13 9l3 3-3 3" />
    </svg>
  );
}

export function IconPanelLeftClose({ size = 18, className }: IconProps): ReactElement {
  return (
    <svg {...baseProps(size, className)}>
      <rect x="3" y="4" width="18" height="16" rx="2" />
      <path d="M9 4v16" />
      <path d="M16 9l-3 3 3 3" />
    </svg>
  );
}

export function IconOrderflow({ size = 16, className }: IconProps): ReactElement {
  return (
    <svg {...baseProps(size, className)}>
      <rect x="3" y="4" width="5" height="3.5" rx="0.7" />
      <rect x="3" y="10.25" width="9" height="3.5" rx="0.7" />
      <rect x="3" y="16.5" width="6.5" height="3.5" rx="0.7" />
      <rect x="14" y="4" width="7" height="3.5" rx="0.7" />
      <rect x="16" y="10.25" width="5" height="3.5" rx="0.7" />
      <rect x="13" y="16.5" width="8" height="3.5" rx="0.7" />
    </svg>
  );
}

export function IconServer({ size = 16, className }: IconProps): ReactElement {
  return (
    <svg {...baseProps(size, className)}>
      <rect x="3" y="4" width="18" height="6" rx="1.5" />
      <rect x="3" y="14" width="18" height="6" rx="1.5" />
      <path d="M7 7h.01M7 17h.01M11 7h6M11 17h6" />
    </svg>
  );
}

export function IconShare({ size = 14, className }: IconProps): ReactElement {
  return (
    <svg {...baseProps(size, className)}>
      <circle cx="18" cy="5" r="2.75" />
      <circle cx="6" cy="12" r="2.75" />
      <circle cx="18" cy="19" r="2.75" />
      <path d="M8.4 13.4l7.2 4.2M15.6 6.4l-7.2 4.2" />
    </svg>
  );
}
