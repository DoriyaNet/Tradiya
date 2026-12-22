import { useId, useState, type ReactElement } from 'react';

const COIN_COLOR_MAP: Record<string, { bg: string; fg: string }> = {
  BTC: { bg: '#F7931A', fg: '#FFFFFF' },
  ETH: { bg: '#627EEA', fg: '#FFFFFF' },
  SOL: { bg: '#121417', fg: '#00FFA3' },
  BNB: { bg: '#F3BA2F', fg: '#FFFFFF' },
  XRP: { bg: '#1B1F24', fg: '#FFFFFF' },
  DOGE: { bg: '#C2A633', fg: '#FFFFFF' },
  ADA: { bg: '#0033AD', fg: '#FFFFFF' },
  AVAX: { bg: '#E84142', fg: '#FFFFFF' },
  LINK: { bg: '#2A5ADA', fg: '#FFFFFF' },
  DOT: { bg: '#E6007A', fg: '#FFFFFF' },
  SUI: { bg: '#4DA2FF', fg: '#FFFFFF' },
  TON: { bg: '#0098EA', fg: '#FFFFFF' },
  TRX: { bg: '#EF0027', fg: '#FFFFFF' },
  LTC: { bg: '#345D9D', fg: '#FFFFFF' },
  UNI: { bg: '#FF007A', fg: '#FFFFFF' },
  ARB: { bg: '#213147', fg: '#FFFFFF' },
  OP: { bg: '#FF0420', fg: '#FFFFFF' },
  PEPE: { bg: '#3B873E', fg: '#FFFFFF' },
  SHIB: { bg: '#FFA409', fg: '#FFFFFF' },
  NEAR: { bg: '#111318', fg: '#FFFFFF' },
  APT: { bg: '#111318', fg: '#FFFFFF' },
  ATOM: { bg: '#2E3148', fg: '#FFFFFF' },
  USDT: { bg: '#26A17B', fg: '#FFFFFF' },
  USDC: { bg: '#2775CA', fg: '#FFFFFF' },
  // TradFi: Precious Metals
  XAU: { bg: '#C9961A', fg: '#FFFFFF' },
  PAXG: { bg: '#D4A017', fg: '#FFFFFF' },
  XAUT: { bg: '#B8860B', fg: '#FFFFFF' },
  XAG: { bg: '#64748B', fg: '#FFFFFF' },
  XPT: { bg: '#475569', fg: '#FFFFFF' },
  XPD: { bg: '#52525B', fg: '#FFFFFF' },
  // TradFi: Commodities
  CL: { bg: '#1F2937', fg: '#F59E0B' },
  BZ: { bg: '#1E293B', fg: '#38BDF8' },
  NG: { bg: '#0369A1', fg: '#FFFFFF' },
  XCU: { bg: '#B45309', fg: '#FFFFFF' },
  // TradFi: Stocks
  TSLA: { bg: '#CC0000', fg: '#FFFFFF' },
  NVDA: { bg: '#76B900', fg: '#FFFFFF' },
  AAPL: { bg: '#18181B', fg: '#FFFFFF' },
  MSFT: { bg: '#00A4EF', fg: '#FFFFFF' },
  AMZN: { bg: '#FF9900', fg: '#111827' },
  GOOGL: { bg: '#4285F4', fg: '#FFFFFF' },
  META: { bg: '#0668E1', fg: '#FFFFFF' },
  MSTR: { bg: '#D9232E', fg: '#FFFFFF' },
  COIN: { bg: '#0052FF', fg: '#FFFFFF' },
  AMD: { bg: '#18181B', fg: '#ED1C24' },
  INTC: { bg: '#0071C5', fg: '#FFFFFF' },
  PLTR: { bg: '#111318', fg: '#FFFFFF' },
  HOOD: { bg: '#00C805', fg: '#0B0D11' },
  NFLX: { bg: '#E50914', fg: '#FFFFFF' },
  BABA: { bg: '#FF6A00', fg: '#FFFFFF' },
  // TradFi: Indices / ETFs
  SPY: { bg: '#0F766E', fg: '#FFFFFF' },
  QQQ: { bg: '#1D4ED8', fg: '#FFFFFF' },
  DIA: { bg: '#4338CA', fg: '#FFFFFF' },
  IWM: { bg: '#6D28D9', fg: '#FFFFFF' },
  // TradFi: Forex
  EUR: { bg: '#003399', fg: '#FFCC00' },
  GBP: { bg: '#012169', fg: '#FFFFFF' },
  JPY: { bg: '#BC002D', fg: '#FFFFFF' },
  AUD: { bg: '#00008B', fg: '#FFFFFF' },
};

const NON_CRYPTO_ASSETS = new Set([
  'XAU', 'XAG', 'XPT', 'XPD', 'PAXG', 'XAUT',
  'CL', 'BZ', 'NG', 'XCU',
  'TSLA', 'NVDA', 'AAPL', 'MSFT', 'AMZN', 'GOOGL', 'GOOG', 'META', 'MSTR', 'COIN',
  'AMD', 'INTC', 'PLTR', 'HOOD', 'NFLX', 'BABA', 'TSM', 'AVGO', 'ORCL', 'CRM',
  'PYPL', 'DIS', 'JPM', 'BAC', 'WMT', 'KO', 'NKE', 'GME', 'AMC', 'JD', 'PDD', 'NIO', 'BIDU',
  'SPY', 'QQQ', 'DIA', 'IWM', 'SOXL', 'TQQQ', 'VOO', 'SPX', 'NDX', 'DJI',
  'EUR', 'GBP', 'JPY', 'AUD', 'CAD', 'CHF', 'NZD', 'CNH', 'HKD', 'SGD',
]);

const FALLBACK_PALETTE = [
  '#2962FF',
  '#089981',
  '#7C3AED',
  '#DB2777',
  '#0284C7',
  '#D97706',
  '#059669',
  '#4F46E5',
  '#DC2626',
  '#0D9488',
  '#9333EA',
  '#2563EB',
];

export function extractBaseAsset(symbol: string): string {
  const upper = symbol
    .trim()
    .toUpperCase()
    .replace(/^[A-Z0-9._-]+:/, '')
    .replace(/\.P$/i, '')
    .replace(/-SWAP$/i, '');
  if (!upper) return '';
  if (upper.includes('-') || upper.includes('/')) {
    const [base] = upper.split(/[-/]/);
    if (base) return base;
  }
  const base = upper.replace(/(USDT|USDC|BUSD|FDUSD|USD|EUR|BTC|ETH)$/i, '');
  return base || upper;
}

export function extractQuoteAsset(symbol: string): string {
  const upper = symbol
    .trim()
    .toUpperCase()
    .replace(/^[A-Z0-9._-]+:/, '')
    .replace(/\.P$/i, '')
    .replace(/-SWAP$/i, '');
  if (upper.includes('-') || upper.includes('/')) {
    const parts = upper.split(/[-/]/);
    if (parts[1]) return parts[1];
  }
  const stableMatch = upper.match(/(USDT|USDC|BUSD|FDUSD|USD|EUR)$/);
  if (stableMatch) return stableMatch[1];
  if (upper.length > 3) {
    const cryptoMatch = upper.match(/(BTC|ETH)$/);
    if (cryptoMatch) return cryptoMatch[1];
  }
  return 'USDT';
}

export function getCoinColor(symbol: string): { bg: string; fg: string } {
  const base = extractBaseAsset(symbol).replace(/^1000/, '');
  if (COIN_COLOR_MAP[base]) {
    return COIN_COLOR_MAP[base];
  }
  let hash = 0;
  for (let i = 0; i < base.length; i++) {
    hash = (hash * 31 + base.charCodeAt(i)) >>> 0;
  }
  return {
    bg: FALLBACK_PALETTE[hash % FALLBACK_PALETTE.length],
    fg: '#FFFFFF',
  };
}

function MonogramFallback({
  base,
  symbol,
  size,
}: {
  base: string;
  symbol: string;
  size: number;
}) {
  const { bg, fg } = getCoinColor(symbol);
  const clean = base.replace(/^1000/, '') || base;
  const label = clean.slice(0, clean.length <= 3 ? 3 : 2);
  const fontSize = Math.max(8, Math.round(size * (label.length >= 3 ? 0.34 : 0.42)));

  return (
    <span
      className="inline-flex items-center justify-center rounded-full shrink-0 font-bold tracking-tight select-none"
      style={{
        width: `${size}px`,
        height: `${size}px`,
        backgroundColor: bg,
        color: fg,
        fontSize: `${fontSize}px`,
        lineHeight: 1,
      }}
      aria-hidden="true"
    >
      {label}
    </span>
  );
}

function RemoteCoinIcon({
  base,
  symbol,
  size,
}: {
  base: string;
  symbol: string;
  size: number;
}) {
  const [stage, setStage] = useState<0 | 1 | 2>(0);
  const lower = base.replace(/^1000/, '').toLowerCase();

  if (!lower || stage === 2) {
    return <MonogramFallback base={base} symbol={symbol} size={size} />;
  }

  const src =
    stage === 0
      ? `https://assets.coincap.io/assets/icons/${encodeURIComponent(lower)}@2x.png`
      : `https://raw.githubusercontent.com/spothq/cryptocurrency-icons/master/128/color/${encodeURIComponent(lower)}.png`;

  return (
    <img
      src={src}
      alt={base}
      width={size}
      height={size}
      loading="lazy"
      decoding="async"
      draggable={false}
      onError={() => setStage((prev) => (prev === 0 ? 1 : 2))}
      className="rounded-full shrink-0 object-cover select-none"
      style={{
        width: `${size}px`,
        height: `${size}px`,
        backgroundColor: getCoinColor(symbol).bg,
      }}
    />
  );
}

function renderBuiltinCoinSvg(
  coin: string,
  size: number,
  gradId: string,
): ReactElement | null {
  const svgProps = {
    width: size,
    height: size,
    viewBox: '0 0 32 32',
    fill: 'none',
    className: 'shrink-0 select-none',
    'aria-hidden': true as const,
  };

  switch (coin) {
    case 'BTC':
      return (
        <svg {...svgProps}>
          <circle cx="16" cy="16" r="16" fill="#F7931A" />
          <path
            d="M22.5 14.1c.3-2-1.2-3.1-3.3-3.8l.7-2.7-1.7-.4-.7 2.6c-.4-.1-.9-.2-1.3-.3l.7-2.7-1.7-.4-.7 2.7c-.4-.1-.7-.2-1-.2l-2.3-.6-.4 1.8s1.2.3 1.2.3c.7.2.8.6.8 1l-.8 3.2c0 0 .1 0 .2.1h-.2l-1.1 4.5c-.1.2-.3.5-.8.4 0 0-1.2-.3-1.2-.3l-.8 1.9 2.2.5c.4.1.8.2 1.2.3l-.7 2.8 1.6.4.7-2.7c.5.1.9.2 1.3.3l-.7 2.7 1.7.4.7-2.8c2.9.5 5 .3 5.9-2.2.7-2.1 0-3.3-1.5-4.1 1.1-.3 1.9-1 2.1-2.5zm-3.8 5.3c-.5 2.1-4.1 1-5.2.7l.9-3.7c1.2.3 4.8.9 4.3 3zm.5-5.3c-.5 1.9-3.4.9-4.4.7l.8-3.4c1 .2 4.1.7 3.6 2.7z"
            fill="#FFFFFF"
          />
        </svg>
      );

    case 'ETH':
      return (
        <svg {...svgProps}>
          <circle cx="16" cy="16" r="16" fill="#627EEA" />
          <path d="M16 5.2v8.1l6.8 3L16 5.2z" fill="rgba(255,255,255,0.62)" />
          <path d="M16 5.2L9.2 16.3l6.8-3V5.2z" fill="#FFFFFF" />
          <path d="M16 21.3v5.5l6.8-9.4-6.8 3.9z" fill="rgba(255,255,255,0.62)" />
          <path d="M16 26.8v-5.5l-6.8-3.9 6.8 9.4z" fill="#FFFFFF" />
          <path d="M16 20l6.8-3.7L16 13.3V20z" fill="rgba(255,255,255,0.38)" />
          <path d="M9.2 16.3L16 20v-6.7l-6.8 3z" fill="rgba(255,255,255,0.82)" />
        </svg>
      );

    case 'SOL':
      return (
        <svg {...svgProps}>
          <defs>
            <linearGradient id={gradId} x1="8" y1="24" x2="24" y2="8" gradientUnits="userSpaceOnUse">
              <stop offset="0%" stopColor="#00FFA3" />
              <stop offset="52%" stopColor="#7A5AF8" />
              <stop offset="100%" stopColor="#DC1FFF" />
            </linearGradient>
          </defs>
          <circle cx="16" cy="16" r="16" fill="#121417" />
          <path d="M9.4 20.6h11.8c.3 0 .6.1.8.3l1.4 1.4c.2.2.1.6-.3.6H11.3c-.3 0-.6-.1-.8-.3l-1.4-1.4c-.2-.2-.1-.6.3-.6z" fill={`url(#${gradId})`} />
          <path d="M9.4 9.1h11.8c.3 0 .6.1.8.3l1.4 1.4c.2.2.1.6-.3.6H11.3c-.3 0-.6-.1-.8-.3L9.1 9.7c-.2-.2-.1-.6.3-.6z" fill={`url(#${gradId})`} />
          <path d="M22.6 14.8H10.8c-.3 0-.6.1-.8.3l-1.4 1.4c-.2.2-.1.6.3.6h11.8c.3 0 .6-.1.8-.3l1.4-1.4c.2-.2.1-.6-.3-.6z" fill={`url(#${gradId})`} />
        </svg>
      );

    case 'BNB':
      return (
        <svg {...svgProps}>
          <circle cx="16" cy="16" r="16" fill="#F3BA2F" />
          <path
            d="M12.2 14.4L16 10.6l3.8 3.8 2.2-2.2L16 6.2l-6 6 2.2 2.2zm-6 1.6l2.2-2.2 2.2 2.2-2.2 2.2L6.2 16zm6 1.6L16 21.4l3.8-3.8 2.2 2.2-6 6-6-6 2.2-2.2zm9.2-1.6l2.2-2.2 2.2 2.2-2.2 2.2-2.2-2.2zM16 13.7l2.3 2.3L16 18.3 13.7 16 16 13.7z"
            fill="#FFFFFF"
          />
        </svg>
      );

    case 'XRP':
      return (
        <svg {...svgProps}>
          <circle cx="16" cy="16" r="16" fill="#1B1F24" />
          <path
            d="M9.3 9.5l4.4 4.3c1.3 1.2 3.3 1.2 4.6 0l4.4-4.3"
            stroke="#FFFFFF"
            strokeWidth="2.3"
            strokeLinecap="round"
          />
          <path
            d="M9.3 22.5l4.4-4.3c1.3-1.2 3.3-1.2 4.6 0l4.4 4.3"
            stroke="#FFFFFF"
            strokeWidth="2.3"
            strokeLinecap="round"
          />
        </svg>
      );

    case 'DOGE':
      return (
        <svg {...svgProps}>
          <circle cx="16" cy="16" r="16" fill="#C2A633" />
          <path
            d="M11.6 9.3h5c4.2 0 6.7 2.6 6.7 6.7s-2.5 6.7-6.7 6.7h-5V9.3zm2.7 2.4v8.6h2.2c2.7 0 4.1-1.6 4.1-4.3s-1.4-4.3-4.1-4.3h-2.2z"
            fill="#FFFFFF"
          />
          <rect x="9.4" y="14.9" width="7.4" height="2.2" rx="0.7" fill="#FFFFFF" />
        </svg>
      );

    case 'ADA':
      return (
        <svg {...svgProps}>
          <circle cx="16" cy="16" r="16" fill="#0033AD" />
          <g fill="#FFFFFF">
            {[0, 60, 120, 180, 240, 300].map((deg) => {
              const rad = (deg * Math.PI) / 180;
              return (
                <circle
                  key={`in-${deg}`}
                  cx={16 + Math.cos(rad) * 3.8}
                  cy={16 + Math.sin(rad) * 3.8}
                  r="1.3"
                />
              );
            })}
            {[30, 90, 150, 210, 270, 330].map((deg) => {
              const rad = (deg * Math.PI) / 180;
              return (
                <circle
                  key={`mid-${deg}`}
                  cx={16 + Math.cos(rad) * 6.9}
                  cy={16 + Math.sin(rad) * 6.9}
                  r="1.0"
                />
              );
            })}
            {[0, 60, 120, 180, 240, 300].map((deg) => {
              const rad = (deg * Math.PI) / 180;
              return (
                <circle
                  key={`out1-${deg}`}
                  cx={16 + Math.cos(rad) * 8.4}
                  cy={16 + Math.sin(rad) * 8.4}
                  r="0.82"
                />
              );
            })}
            {[30, 90, 150, 210, 270, 330].map((deg) => {
              const rad = (deg * Math.PI) / 180;
              return (
                <circle
                  key={`out2-${deg}`}
                  cx={16 + Math.cos(rad) * 10.6}
                  cy={16 + Math.sin(rad) * 10.6}
                  r="0.65"
                />
              );
            })}
          </g>
        </svg>
      );

    case 'AVAX':
      return (
        <svg {...svgProps}>
          <circle cx="16" cy="16" r="16" fill="#E84142" />
          <path
            d="M15.6 7.8c-.3-.5-1.1-.5-1.4 0L7.7 19.6c-.3.5.1 1.2.7 1.2h3.7c.4 0 .8-.2 1-.6l3.9-7c.2-.4.2-.9 0-1.3l-1.4-4.1z"
            fill="#FFFFFF"
          />
          <path
            d="M20.2 14.8c-.3-.5-1.1-.5-1.4 0l-2.6 4.7c-.3.5.1 1.3.7 1.3h6.4c.6 0 1-.7.7-1.3l-3.8-4.7z"
            fill="#FFFFFF"
          />
        </svg>
      );

    case 'LINK':
      return (
        <svg {...svgProps}>
          <circle cx="16" cy="16" r="16" fill="#2A5ADA" />
          <path
            d="M16 6.8l7.9 4.6v9.2L16 25.2l-7.9-4.6v-9.2L16 6.8z"
            stroke="#FFFFFF"
            strokeWidth="2.9"
            strokeLinejoin="round"
          />
        </svg>
      );

    case 'DOT':
      return (
        <svg {...svgProps}>
          <circle cx="16" cy="16" r="16" fill="#E6007A" />
          <g fill="#FFFFFF">
            <ellipse cx="16" cy="8.2" rx="2.7" ry="1.8" />
            <ellipse cx="16" cy="23.8" rx="2.7" ry="1.8" />
            <ellipse cx="9.2" cy="12.1" rx="2.7" ry="1.8" transform="rotate(-60 9.2 12.1)" />
            <ellipse cx="22.8" cy="19.9" rx="2.7" ry="1.8" transform="rotate(-60 22.8 19.9)" />
            <ellipse cx="22.8" cy="12.1" rx="2.7" ry="1.8" transform="rotate(60 22.8 12.1)" />
            <ellipse cx="9.2" cy="19.9" rx="2.7" ry="1.8" transform="rotate(60 9.2 19.9)" />
          </g>
        </svg>
      );

    case 'SUI':
      return (
        <svg {...svgProps}>
          <circle cx="16" cy="16" r="16" fill="#4DA2FF" />
          <path
            d="M16 6.7s6.6 7.3 6.6 12c0 3.7-2.9 6.6-6.6 6.6s-6.6-2.9-6.6-6.6c0-4.7 6.6-12 6.6-12z"
            fill="#FFFFFF"
          />
          <path
            d="M12.2 17.5c1.5-1.2 3.1-1.1 4.4.3 1.2 1.2 2.4 1.3 3.7.4"
            stroke="#4DA2FF"
            strokeWidth="1.8"
            strokeLinecap="round"
          />
        </svg>
      );

    case 'TON':
      return (
        <svg {...svgProps}>
          <circle cx="16" cy="16" r="16" fill="#0098EA" />
          <path
            d="M10.4 10.3h11.2c1.1 0 1.8 1.2 1.2 2.2l-5.8 10.1c-.4.8-1.6.8-2 0L9.2 12.5c-.6-1 .1-2.2 1.2-2.2z"
            stroke="#FFFFFF"
            strokeWidth="2.1"
            strokeLinejoin="round"
          />
          <path d="M16 10.3v12.8" stroke="#FFFFFF" strokeWidth="1.9" strokeLinecap="round" />
        </svg>
      );

    case 'TRX':
      return (
        <svg {...svgProps}>
          <circle cx="16" cy="16" r="16" fill="#EF0027" />
          <path
            d="M8.6 9.3l14.7 2.9-7 12.3L8.6 9.3z"
            stroke="#FFFFFF"
            strokeWidth="1.6"
            strokeLinejoin="round"
          />
          <path
            d="M8.6 9.3l6.2 6.9 8.5-4M14.8 16.2l1.5 8.3"
            stroke="#FFFFFF"
            strokeWidth="1.5"
            strokeLinejoin="round"
          />
        </svg>
      );

    case 'LTC':
      return (
        <svg {...svgProps}>
          <circle cx="16" cy="16" r="16" fill="#345D9D" />
          <path
            d="M14.8 8.3h3.6l-1.9 6.8 2.2-.8-.6 2.1-2.2.8-1 3.7h6.7l-.8 2.7H10.5l1.9-6.6-1.8.7.6-2.1 1.8-.7 1.8-6.6z"
            fill="#FFFFFF"
          />
        </svg>
      );

    case 'UNI':
      return (
        <svg {...svgProps}>
          <circle cx="16" cy="16" r="16" fill="#FF007A" />
          <path
            d="M16.5 7.5l2 5.4 5.5 2-5.5 2-2 5.6-2-5.6-5.5-2 5.5-2 2-5.4z"
            fill="#FFFFFF"
          />
          <circle cx="22.2" cy="9.8" r="1.4" fill="#FFFFFF" />
        </svg>
      );

    case 'ARB':
      return (
        <svg {...svgProps}>
          <circle cx="16" cy="16" r="16" fill="#213147" />
          <path
            d="M16 6.8l7.6 4.4v9.6L16 25.2l-7.6-4.4v-9.6L16 6.8z"
            stroke="#28A0F0"
            strokeWidth="1.8"
            strokeLinejoin="round"
          />
          <path
            d="M14.4 11.4l-3.7 8.4h2.2l1.6-3.7 1.9 4.5h2.2l-3.3-7.7c-.2-.5-.7-.5-.9-1.5z"
            fill="#FFFFFF"
          />
          <path
            d="M16.7 11.4l3.6 8.4h-2.1l-2.5-5.9 1-2.5z"
            fill="#28A0F0"
          />
        </svg>
      );

    case 'OP':
      return (
        <svg {...svgProps}>
          <circle cx="16" cy="16" r="16" fill="#FF0420" />
          <path
            d="M11.7 20.1c-2.1 0-3.4-1.3-3.1-3.6.3-2.5 2-4.6 4.5-4.6 2.1 0 3.4 1.3 3.1 3.6-.3 2.5-2 4.6-4.5 4.6zm.4-2c1.1 0 1.8-1.1 2-2.6.2-1.1-.3-1.6-1.2-1.6-1.1 0-1.8 1.1-2 2.6-.2 1.1.3 1.6 1.2 1.6zM17.8 12.1h3.1c1.7 0 2.6.9 2.4 2.5-.2 1.8-1.4 3-3.4 3h-1.4l-.4 2.3h-2l1.7-7.8zm1.1 3.6h1.1c.8 0 1.3-.4 1.4-1.1.1-.5-.2-.8-.9-.8h-1.2l-.4 1.9z"
            fill="#FFFFFF"
          />
        </svg>
      );

    case 'PEPE':
      return (
        <svg {...svgProps}>
          <circle cx="16" cy="16" r="16" fill="#3B873E" />
          <circle cx="11.8" cy="12.2" r="3.4" fill="#5CB85C" />
          <circle cx="20.2" cy="12.2" r="3.4" fill="#5CB85C" />
          <ellipse cx="16" cy="17.8" rx="8.2" ry="5.6" fill="#5CB85C" />
          <ellipse cx="11.8" cy="12.4" rx="2.1" ry="1.5" fill="#FFFFFF" />
          <ellipse cx="20.2" cy="12.4" rx="2.1" ry="1.5" fill="#FFFFFF" />
          <circle cx="12.1" cy="12.4" r="0.9" fill="#1B2A1C" />
          <circle cx="20.5" cy="12.4" r="0.9" fill="#1B2A1C" />
          <path
            d="M11 19c2.2 1.4 7.8 1.4 10 0"
            stroke="#1B4D1E"
            strokeWidth="1.7"
            strokeLinecap="round"
          />
        </svg>
      );

    case 'SHIB':
      return (
        <svg {...svgProps}>
          <circle cx="16" cy="16" r="16" fill="#FFA409" />
          <path
            d="M9.6 9.5l4.1 2.7c1.5-.4 3.1-.4 4.6 0l4.1-2.7-.5 5.4c.7 1.1 1.1 2.4 1.1 3.7 0 3.7-3.1 6.4-7 6.4s-7-2.7-7-6.4c0-1.3.4-2.6 1.1-3.7l-.5-5.4z"
            fill="#FFFFFF"
          />
          <path d="M10.7 11.4l2.2 1.5-1.9 1.6-.3-3.1zM21.3 11.4l-.3 3.1-1.9-1.6 2.2-1.5z" fill="#D9480F" />
          <circle cx="13.2" cy="16.2" r="1.05" fill="#231F20" />
          <circle cx="18.8" cy="16.2" r="1.05" fill="#231F20" />
          <path d="M14.7 18.8h2.6l-1.3 1.5-1.3-1.5z" fill="#231F20" />
        </svg>
      );

    case 'NEAR':
      return (
        <svg {...svgProps}>
          <circle cx="16" cy="16" r="16" fill="#111318" />
          <path
            d="M21.7 9.4l-4.2 6.2c-.3.4.3.9.7.6l4-3.3v6.5c0 .4-.5.6-.8.3l-9.9-10c-.6-.6-1.4-.9-2.2-.9h-.4c-1.4 0-2.5 1.1-2.5 2.5v9.4c0 1.4 1.1 2.5 2.5 2.5.9 0 1.7-.5 2.2-1.3l4.2-6.2c.3-.4-.3-.9-.7-.6l-4 3.3v-6.5c0-.4.5-.6.8-.3l9.9 10c.6.6 1.4.9 2.2.9h.4c1.4 0 2.5-1.1 2.5-2.5v-9.4c0-1.4-1.1-2.5-2.5-2.5-.9 0-1.8.5-2.2 1.3z"
            fill="#FFFFFF"
          />
        </svg>
      );

    case 'APT':
      return (
        <svg {...svgProps}>
          <circle cx="16" cy="16" r="16" fill="#111318" />
          <path
            d="M9.5 10.6h10.2l-1.5 2H9.5v-2zm2.1 4.4h10.9v2h-9.4l-1.5-2zm-2.1 4.4h11.3l-1.5 2H9.5v-2z"
            fill="#FFFFFF"
          />
        </svg>
      );

    case 'ATOM':
      return (
        <svg {...svgProps}>
          <circle cx="16" cy="16" r="16" fill="#2E3148" />
          <ellipse cx="16" cy="16" rx="9.5" ry="3.8" stroke="#FFFFFF" strokeWidth="1.4" />
          <ellipse
            cx="16"
            cy="16"
            rx="9.5"
            ry="3.8"
            stroke="#FFFFFF"
            strokeWidth="1.4"
            transform="rotate(60 16 16)"
          />
          <ellipse
            cx="16"
            cy="16"
            rx="9.5"
            ry="3.8"
            stroke="#FFFFFF"
            strokeWidth="1.4"
            transform="rotate(120 16 16)"
          />
          <circle cx="16" cy="16" r="1.9" fill="#FFFFFF" />
        </svg>
      );

    case 'USDT':
      return (
        <svg {...svgProps}>
          <circle cx="16" cy="16" r="16" fill="#26A17B" />
          <path
            d="M17.6 17.3v-.1c-.1 0-.7.1-1.7.1-.8 0-1.4 0-1.6-.1v.1c-3.1-.1-5.4-.7-5.4-1.4 0-.7 2.3-1.2 5.4-1.4v2.2c.2 0 .9.1 1.7.1 1 0 1.5-.1 1.6-.1v-2.2c3.1.1 5.4.7 5.4 1.4 0 .7-2.3 1.3-5.4 1.4zm0-3V12.4h4.5V9.5H9.9v2.9h4.4v1.9c-3.6.2-6.3.9-6.3 1.7 0 .8 2.7 1.5 6.3 1.7v6.1h3.3v-6.1c3.6-.2 6.3-.9 6.3-1.7 0-.8-2.7-1.5-6.3-1.7z"
            fill="#FFFFFF"
          />
        </svg>
      );

    case 'USDC':
      return (
        <svg {...svgProps}>
          <circle cx="16" cy="16" r="16" fill="#2775CA" />
          <path
            d="M16 7.4c-4.7 0-8.6 3.9-8.6 8.6s3.9 8.6 8.6 8.6 8.6-3.9 8.6-8.6-3.9-8.6-8.6-8.6zm-2.9 14.5c-2.5-.9-4.2-3.2-4.2-5.9s1.7-5 4.2-5.9c.3-.1.6.1.6.4v.6c0 .3-.2.5-.4.6-1.9.7-3.2 2.4-3.2 4.3s1.3 3.6 3.2 4.3c.2.1.4.3.4.6v.6c0 .3-.3.5-.6.4zm5.8 0c-.3.1-.6-.1-.6-.4v-.6c0-.3.2-.5.4-.6 1.9-.7 3.2-2.4 3.2-4.3s-1.3-3.6-3.2-4.3c-.2-.1-.4-.3-.4-.6v-.6c0-.3.3-.5.6-.4 2.5.9 4.2 3.2 4.2 5.9s-1.7 5-4.2 5.9z"
            fill="#FFFFFF"
          />
          <path
            d="M16.5 11.1v1.1c1.3.2 2.2.9 2.3 2h-1.4c-.1-.5-.5-.9-1.4-.9-.9 0-1.4.4-1.4 1 0 .6.4.9 1.6 1.1 1.7.3 2.7.9 2.7 2.2 0 1.2-.9 2-2.4 2.2v1.1h-1.1v-1.1c-1.4-.2-2.4-1-2.5-2.2h1.4c.1.6.6 1 1.6 1 1 0 1.5-.4 1.5-1s-.4-.9-1.6-1.2c-1.6-.3-2.6-.9-2.6-2.2 0-1.1.9-1.9 2.2-2.1v-1.1h1.1z"
            fill="#FFFFFF"
          />
        </svg>
      );

    case 'XAU':
    case 'PAXG':
    case 'XAUT':
      return (
        <svg {...svgProps}>
          <circle cx="16" cy="16" r="16" fill="#B8860B" />
          <path d="M9.5 21h13l-2.2-7.5h-8.6L9.5 21z" fill="#FDE68A" />
          <path d="M11.7 13.5h8.6l-1.5-3.5h-5.6l-1.5 3.5z" fill="#FFFBEB" />
          <path d="M9.5 21l2.2-7.5m8.6 0l2.2 7.5" stroke="#92400E" strokeWidth="1" />
        </svg>
      );

    case 'XAG':
      return (
        <svg {...svgProps}>
          <circle cx="16" cy="16" r="16" fill="#64748B" />
          <path d="M9.5 21h13l-2.2-7.5h-8.6L9.5 21z" fill="#E2E8F0" />
          <path d="M11.7 13.5h8.6l-1.5-3.5h-5.6l-1.5 3.5z" fill="#F8FAFC" />
        </svg>
      );

    case 'CL':
    case 'BZ':
      return (
        <svg {...svgProps}>
          <circle cx="16" cy="16" r="16" fill="#1E293B" />
          <path
            d="M16 7.5s6 6.8 6 11a6 6 0 11-12 0c0-4.2 6-11 6-11z"
            fill="#F59E0B"
          />
          <path
            d="M13.3 18.8a2.8 2.8 0 002.6 2.5"
            stroke="#FEF3C7"
            strokeWidth="1.6"
            strokeLinecap="round"
          />
        </svg>
      );

    case 'NG':
      return (
        <svg {...svgProps}>
          <circle cx="16" cy="16" r="16" fill="#0369A1" />
          <path
            d="M16.5 7.5c.8 3 4.5 5 4.5 9.2a5.2 5.2 0 11-10.4 0c0-2.1 1-3.8 2.1-5-.1 1.6.7 2.4 1.6 2.4-.5-2.6.6-5.2 2.2-6.6z"
            fill="#BAE6FD"
          />
        </svg>
      );

    case 'SPY':
    case 'QQQ':
    case 'DIA':
    case 'IWM':
      return (
        <svg {...svgProps}>
          <circle cx="16" cy="16" r="16" fill={COIN_COLOR_MAP[coin]?.bg ?? '#1D4ED8'} />
          <path
            d="M8.5 20.5l4.2-4.8 3.2 2.8 5.2-6.5 2.4 2.2"
            stroke="#FFFFFF"
            strokeWidth="2.1"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <path d="M8.5 23h15" stroke="rgba(255,255,255,0.45)" strokeWidth="1.4" strokeLinecap="round" />
        </svg>
      );

    case 'EUR':
      return (
        <svg {...svgProps}>
          <circle cx="16" cy="16" r="16" fill="#003399" />
          <path
            d="M20.2 11.4a5.5 5.5 0 100 9.2M10 14.5h7.8M10 17.5h7.2"
            stroke="#FFCC00"
            strokeWidth="2"
            strokeLinecap="round"
          />
        </svg>
      );

    case 'GBP':
      return (
        <svg {...svgProps}>
          <circle cx="16" cy="16" r="16" fill="#012169" />
          <path
            d="M19.8 11.5a3.3 3.3 0 00-6.2 1.5V21m-2.5-5h6.8m-7 5h9.2"
            stroke="#FFFFFF"
            strokeWidth="2"
            strokeLinecap="round"
          />
        </svg>
      );

    default:
      return null;
  }
}

export function CoinIcon({
  symbol,
  size = 20,
}: {
  symbol: string;
  size?: number;
}) {
  const gradId = useId();
  const base = extractBaseAsset(symbol);
  const normalizedCoin = base.replace(/^1000/, '');

  const builtin = renderBuiltinCoinSvg(normalizedCoin, size, gradId);
  if (builtin) {
    return builtin;
  }

  if (NON_CRYPTO_ASSETS.has(normalizedCoin)) {
    return <MonogramFallback base={base} symbol={symbol} size={size} />;
  }

  return (
    <RemoteCoinIcon
      key={normalizedCoin || base}
      base={base}
      symbol={symbol}
      size={size}
    />
  );
}
