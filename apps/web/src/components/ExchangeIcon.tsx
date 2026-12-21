import type { ReactElement } from 'react';
import type { ExchangeBrokerId } from '@tradiya/shared';

interface ExchangeIconProps {
  exchange: ExchangeBrokerId | 'paper';
  size?: number;
  className?: string;
}

export function ExchangeIcon({
  exchange,
  size = 20,
  className = '',
}: ExchangeIconProps): ReactElement {
  const s = { width: size, height: size, flexShrink: 0 };

  if (exchange === 'binance') {
    return (
      <svg
        viewBox="0 0 32 32"
        style={s}
        className={`rounded-full shrink-0 ${className}`}
        aria-hidden="true"
      >
        <circle cx="16" cy="16" r="16" fill="#F0B90B" />
        <path
          d="M16 7.5l3.05 3.05-1.9 1.9L16 11.3l-1.15 1.15-1.9-1.9L16 7.5zm0 17l-3.05-3.05 1.9-1.9L16 20.7l1.15-1.15 1.9 1.9L16 24.5zm-8.5-8.5l2.3-2.3 2.3 2.3-2.3 2.3L7.5 16zm17 0l-2.3 2.3-2.3-2.3 2.3-2.3 2.3 2.3zM16 13.6l2.4 2.4-2.4 2.4-2.4-2.4 2.4-2.4z"
          fill="#111318"
        />
      </svg>
    );
  }

  if (exchange === 'okx') {
    return (
      <svg
        viewBox="0 0 32 32"
        style={s}
        className={`rounded-full shrink-0 ${className}`}
        aria-hidden="true"
      >
        <circle
          cx="16"
          cy="16"
          r="15.25"
          fill="#0B0D11"
          stroke="rgba(255,255,255,0.22)"
          strokeWidth="1.5"
        />
        <rect x="8.5" y="8.5" width="5" height="5" rx="0.8" fill="#FFFFFF" />
        <rect x="18.5" y="8.5" width="5" height="5" rx="0.8" fill="#FFFFFF" />
        <rect x="13.5" y="13.5" width="5" height="5" rx="0.8" fill="#FFFFFF" />
        <rect x="8.5" y="18.5" width="5" height="5" rx="0.8" fill="#FFFFFF" />
        <rect x="18.5" y="18.5" width="5" height="5" rx="0.8" fill="#FFFFFF" />
      </svg>
    );
  }

  if (exchange === 'bybit') {
    return (
      <svg
        viewBox="0 0 32 32"
        style={s}
        className={`rounded-full shrink-0 ${className}`}
        aria-hidden="true"
      >
        <circle
          cx="16"
          cy="16"
          r="15.25"
          fill="#14161A"
          stroke="rgba(247,166,0,0.38)"
          strokeWidth="1.5"
        />
        <text
          x="15.5"
          y="20.4"
          textAnchor="middle"
          fontSize="12"
          fontWeight="800"
          fontFamily="Inter, system-ui, sans-serif"
          fill="#FFFFFF"
          letterSpacing="-0.5"
        >
          BY
        </text>
        <rect x="20.2" y="9" width="2.2" height="5.2" rx="1" fill="#F7A600" />
      </svg>
    );
  }

  if (exchange === 'bitget') {
    return (
      <svg
        viewBox="0 0 32 32"
        style={s}
        className={`rounded-full shrink-0 ${className}`}
        aria-hidden="true"
      >
        <circle
          cx="16"
          cy="16"
          r="15.25"
          fill="#081619"
          stroke="rgba(0,240,255,0.35)"
          strokeWidth="1.5"
        />
        <path
          d="M11.8 9.2h4.1l5.2 5.2-5.2 5.2h-4.1l5.2-5.2-5.2-5.2z"
          fill="#00F0FF"
        />
        <path
          d="M20.2 22.8h-4.1l-5.2-5.2 5.2-5.2h4.1l-5.2 5.2 5.2 5.2z"
          fill="#00C4D4"
          opacity="0.88"
        />
      </svg>
    );
  }

  if (exchange === 'gate') {
    return (
      <svg
        viewBox="0 0 32 32"
        style={s}
        className={`rounded-full shrink-0 ${className}`}
        aria-hidden="true"
      >
        <circle
          cx="16"
          cy="16"
          r="15.25"
          fill="#0D151B"
          stroke="rgba(23,230,161,0.32)"
          strokeWidth="1.5"
        />
        <path
          d="M16 7.5a8.5 8.5 0 108.5 8.5h-4.1A4.4 4.4 0 1116 11.6V7.5z"
          fill="#2354E6"
        />
        <rect x="16" y="7.5" width="4.4" height="4.4" fill="#17E6A1" />
        <rect x="16" y="16" width="4.4" height="4.4" fill="#17E6A1" />
      </svg>
    );
  }

  // 'paper'
  return (
    <svg
      viewBox="0 0 32 32"
      style={s}
      className={`rounded-full shrink-0 ${className}`}
      aria-hidden="true"
    >
      <circle cx="16" cy="16" r="16" fill="#2962FF" />
      <path
        d="M11 8.5v2.5m0 9v3.5M9 11h4v9H9zM21 7.5v3.5m0 8v5.5M19 11h4v8h-4z"
        stroke="#FFFFFF"
        strokeWidth="1.6"
        fill="rgba(255,255,255,0.22)"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}
