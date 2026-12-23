import type {
  FloatingHudWidget,
  FreeGridPanelItem,
  SkinChromeConfig,
  SkinConfig,
  SkinGridConfig,
  SkinLayoutConfig,
  StoredSkinBundle,
} from '@tradiya/shared';
import { skinConfigToIni } from './ini.js';

const DEFAULT_CHROME: SkinChromeConfig = {
  showTopBar: true,
  showLeftDrawingBar: true,
  leftBarSide: 'left',
  showRightRail: true,
  showBottomStrip: true,
  showFavoritesBar: true,
  compactMode: false,
};

const DEFAULT_GRID: SkinGridConfig = {
  columns: 24,
  rowHeight: 40,
  gap: 6,
};

export const DEFAULT_CLASSIC_LAYOUT: SkinLayoutConfig = {
  mode: 'classic',
  chrome: { ...DEFAULT_CHROME },
  grid: { ...DEFAULT_GRID },
  panels: [
    {
      id: 'panel-chart',
      type: 'chart',
      title: 'Chart',
      x: 0,
      y: 0,
      w: 18,
      h: 12,
      minW: 8,
      minH: 6,
      visible: true,
    },
    {
      id: 'panel-watchlist',
      type: 'watchlist',
      title: 'Watchlist',
      x: 18,
      y: 0,
      w: 6,
      h: 12,
      minW: 4,
      minH: 4,
      visible: true,
    },
    {
      id: 'panel-positions',
      type: 'positions',
      title: 'Positions',
      x: 0,
      y: 12,
      w: 24,
      h: 6,
      minW: 8,
      minH: 3,
      visible: true,
    },
  ],
  hudWidgets: [],
};

export const PRO_SCALPER_FREE_GRID_LAYOUT: SkinLayoutConfig = {
  mode: 'free-grid',
  chrome: {
    showTopBar: true,
    showLeftDrawingBar: true,
    leftBarSide: 'left',
    showRightRail: false,
    showBottomStrip: true,
    showFavoritesBar: true,
    compactMode: true,
  },
  grid: {
    columns: 24,
    rowHeight: 40,
    gap: 6,
  },
  panels: [
    {
      id: 'scalper-chart',
      type: 'chart',
      title: 'Chart',
      x: 0,
      y: 0,
      w: 17,
      h: 12,
      minW: 8,
      minH: 6,
      visible: true,
    },
    {
      id: 'scalper-order-entry',
      type: 'order_entry',
      title: 'Order Entry',
      x: 17,
      y: 0,
      w: 7,
      h: 9,
      minW: 4,
      minH: 5,
      visible: true,
    },
    {
      id: 'scalper-quick-pad',
      type: 'quick_trade_pad',
      title: 'Quick Trade',
      x: 17,
      y: 9,
      w: 7,
      h: 3,
      minW: 4,
      minH: 2,
      visible: true,
    },
    {
      id: 'scalper-positions',
      type: 'positions',
      title: 'Positions',
      x: 0,
      y: 12,
      w: 15,
      h: 6,
      minW: 6,
      minH: 3,
      visible: true,
    },
    {
      id: 'scalper-watchlist',
      type: 'watchlist',
      title: 'Watchlist',
      x: 15,
      y: 12,
      w: 9,
      h: 6,
      minW: 4,
      minH: 3,
      visible: true,
    },
  ],
  hudWidgets: [
    {
      id: 'hud-pnl-ticker',
      type: 'pnl_ticker',
      anchor: 'top-left',
      offsetX: 60,
      offsetY: 56,
      width: 220,
      height: 44,
      scale: 1,
      opacity: 0.92,
      visible: true,
    },
  ],
};

export const AMBER_DESK_FREE_GRID_LAYOUT: SkinLayoutConfig = {
  mode: 'free-grid',
  chrome: {
    showTopBar: true,
    showLeftDrawingBar: true,
    leftBarSide: 'left',
    showRightRail: false,
    showBottomStrip: true,
    showFavoritesBar: false,
    compactMode: true,
  },
  grid: {
    columns: 24,
    rowHeight: 40,
    gap: 4,
  },
  panels: [
    {
      id: 'amber-chart',
      type: 'chart',
      title: 'Chart',
      x: 0,
      y: 0,
      w: 15,
      h: 11,
      minW: 8,
      minH: 6,
      visible: true,
    },
    {
      id: 'amber-orderflow',
      type: 'orderflow',
      title: 'Orderflow',
      x: 15,
      y: 0,
      w: 5,
      h: 11,
      minW: 3,
      minH: 5,
      visible: true,
    },
    {
      id: 'amber-order-entry',
      type: 'order_entry',
      title: 'Order Entry',
      x: 20,
      y: 0,
      w: 4,
      h: 11,
      minW: 3,
      minH: 5,
      visible: true,
    },
    {
      id: 'amber-positions',
      type: 'positions',
      title: 'Positions',
      x: 0,
      y: 11,
      w: 12,
      h: 6,
      minW: 6,
      minH: 3,
      visible: true,
    },
    {
      id: 'amber-data-window',
      type: 'data_window',
      title: 'Data Window',
      x: 12,
      y: 11,
      w: 4,
      h: 6,
      minW: 3,
      minH: 3,
      visible: true,
    },
    {
      id: 'amber-alerts',
      type: 'alerts',
      title: 'Alerts',
      x: 16,
      y: 11,
      w: 4,
      h: 6,
      minW: 3,
      minH: 3,
      visible: true,
    },
    {
      id: 'amber-watchlist',
      type: 'watchlist',
      title: 'Watchlist',
      x: 20,
      y: 11,
      w: 4,
      h: 6,
      minW: 3,
      minH: 3,
      visible: true,
    },
  ],
  hudWidgets: [
    {
      id: 'hud-clock-ping',
      type: 'clock_ping',
      anchor: 'top-right',
      offsetX: 16,
      offsetY: 52,
      width: 196,
      height: 36,
      scale: 1,
      opacity: 0.9,
      visible: true,
    },
  ],
};

export const SKIN_LAYOUT_PRESETS: Record<
  'classic' | 'pro-scalper' | 'amber-desk',
  SkinLayoutConfig
> = {
  classic: DEFAULT_CLASSIC_LAYOUT,
  'pro-scalper': PRO_SCALPER_FREE_GRID_LAYOUT,
  'amber-desk': AMBER_DESK_FREE_GRID_LAYOUT,
};

function cloneLayout(layout: SkinLayoutConfig): SkinLayoutConfig {
  return {
    mode: layout.mode,
    chrome: { ...layout.chrome },
    grid: { ...layout.grid },
    panels: layout.panels.map((p) => ({
      ...p,
      ...(p.config ? { config: { ...p.config } } : {}),
    })),
    hudWidgets: layout.hudWidgets.map((w) => ({
      ...w,
      ...(w.config ? { config: { ...w.config } } : {}),
    })),
  };
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function asBool(value: unknown, fallback: boolean): boolean {
  return typeof value === 'boolean' ? value : fallback;
}

function asNum(
  value: unknown,
  fallback: number,
  min?: number,
  max?: number,
): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    return fallback;
  }
  let v = value;
  if (min !== undefined && v < min) v = min;
  if (max !== undefined && v > max) v = max;
  return v;
}

export function parseLayoutJson(
  raw?: string,
  fallback: SkinLayoutConfig = DEFAULT_CLASSIC_LAYOUT,
): SkinLayoutConfig {
  const base = cloneLayout(fallback);
  if (!raw || !raw.trim()) {
    return base;
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return base;
  }

  if (!isObject(parsed)) {
    return base;
  }

  const mode =
    parsed['mode'] === 'classic' || parsed['mode'] === 'free-grid'
      ? parsed['mode']
      : base.mode;

  const rawChrome = isObject(parsed['chrome']) ? parsed['chrome'] : undefined;
  const chrome: SkinChromeConfig = {
    showTopBar: asBool(rawChrome?.['showTopBar'], base.chrome.showTopBar),
    showLeftDrawingBar: asBool(
      rawChrome?.['showLeftDrawingBar'],
      base.chrome.showLeftDrawingBar,
    ),
    leftBarSide:
      rawChrome?.['leftBarSide'] === 'right' ||
      rawChrome?.['leftBarSide'] === 'left'
        ? rawChrome['leftBarSide']
        : base.chrome.leftBarSide,
    showRightRail: asBool(
      rawChrome?.['showRightRail'],
      base.chrome.showRightRail,
    ),
    showBottomStrip: asBool(
      rawChrome?.['showBottomStrip'],
      base.chrome.showBottomStrip,
    ),
    showFavoritesBar: asBool(
      rawChrome?.['showFavoritesBar'],
      base.chrome.showFavoritesBar,
    ),
    compactMode: asBool(rawChrome?.['compactMode'], base.chrome.compactMode),
  };

  const rawGrid = isObject(parsed['grid']) ? parsed['grid'] : undefined;
  const grid: SkinGridConfig = {
    columns: Math.round(asNum(rawGrid?.['columns'], base.grid.columns, 4, 48)),
    rowHeight: Math.round(
      asNum(rawGrid?.['rowHeight'], base.grid.rowHeight, 16, 120),
    ),
    gap: Math.round(asNum(rawGrid?.['gap'], base.grid.gap, 0, 32)),
  };

  const panels: FreeGridPanelItem[] = Array.isArray(parsed['panels'])
    ? parsed['panels'].filter(
        (item): item is FreeGridPanelItem =>
          isObject(item) &&
          typeof item['id'] === 'string' &&
          typeof item['type'] === 'string' &&
          typeof item['x'] === 'number' &&
          typeof item['y'] === 'number' &&
          typeof item['w'] === 'number' &&
          typeof item['h'] === 'number' &&
          typeof item['visible'] === 'boolean',
      )
    : base.panels;

  const hudWidgets: FloatingHudWidget[] = Array.isArray(parsed['hudWidgets'])
    ? parsed['hudWidgets'].filter(
        (item): item is FloatingHudWidget =>
          isObject(item) &&
          typeof item['id'] === 'string' &&
          typeof item['type'] === 'string' &&
          typeof item['anchor'] === 'string' &&
          typeof item['visible'] === 'boolean',
      )
    : base.hudWidgets;

  return {
    mode,
    chrome,
    grid,
    panels,
    hudWidgets,
  };
}

const DEFAULT_DARK_CONFIG: SkinConfig = {
  meta: {
    id: 'default-dark',
    name: 'Tradiya Pure Black · 默认纯黑',
    author: 'Tradiya',
    version: '1.0.0',
    description: 'Default high-contrast pure black trading terminal theme.',
    baseTheme: 'pure-black',
    source: 'builtin',
    updatedAt: 0,
  },
  colors: {},
  geometry: {
    radiusSm: 5,
    radiusMd: 8,
    radiusLg: 12,
    borderWidth: 1,
    glassBlurPx: 18,
    gridPattern: 'lines',
    surfaceGrainOpacity: 0,
    hazardStripe: false,
  },
  fonts: {},
  cursor: {
    enabled: false,
    rotate: false,
    expand: false,
    trail: false,
    scale: 1,
    scope: 'app',
    crosshairLockReticle: false,
  },
  audio: {
    enabled: true,
    masterVolume: 0.75,
    uiVolume: 0.45,
    tradeVolume: 0.9,
    alertVolume: 0.9,
    useSynthFallback: true,
  },
  animation: {},
  shareCard: {},
  orderflowPalettes: {},
  tactical: {
    tacticalBanner: false,
    commsMoodReactive: false,
  },
};

const DEFAULT_LIGHT_CONFIG: SkinConfig = {
  meta: {
    id: 'default-light',
    name: 'Tradiya Pure White · 默认纯白',
    author: 'Tradiya',
    version: '1.0.0',
    description: 'Default crisp pure white daytime trading terminal theme.',
    baseTheme: 'light',
    source: 'builtin',
    updatedAt: 0,
  },
  colors: {},
  geometry: {
    radiusSm: 5,
    radiusMd: 8,
    radiusLg: 12,
    borderWidth: 1,
    glassBlurPx: 18,
    gridPattern: 'lines',
    surfaceGrainOpacity: 0,
    hazardStripe: false,
  },
  fonts: {},
  cursor: {
    enabled: false,
    rotate: false,
    expand: false,
    trail: false,
    scale: 1,
    scope: 'app',
    crosshairLockReticle: false,
  },
  audio: {
    enabled: true,
    masterVolume: 0.75,
    uiVolume: 0.45,
    tradeVolume: 0.9,
    alertVolume: 0.9,
    useSynthFallback: true,
  },
  animation: {},
  shareCard: {},
  orderflowPalettes: {},
  tactical: {
    tacticalBanner: false,
    commsMoodReactive: false,
  },
};

const TACTICAL_INSTRUMENT_CONFIG: SkinConfig = {
  meta: {
    id: 'tactical-instrument',
    name: 'Tactical Instrument · 暗黑机能仪',
    author: 'Tradiya',
    version: '1.0.0',
    description:
      'Restrained precision-instrument cockpit with crosshair-matrix grid, subtle grain, cyan lock reticle, and tactical comms HUD.',
    baseTheme: 'pure-black',
    source: 'builtin',
    updatedAt: 0,
  },
  watermarkText: '{SYMBOL} // {INTERVAL}',
  colors: {
    bg: '#0A0C0F',
    surface: '#0F1216',
    hover: '#171C23',
    gutter: '#06080B',
    border: '#1F2630',
    textPrimary: '#E6EDF5',
    textSecondary: '#788496',
    accent: '#00D4FF',
    accentSoft: 'rgba(0, 212, 255, 0.14)',
    glassBg: 'rgba(10, 12, 15, 0.84)',
    glassPopoverBg: 'rgba(12, 15, 20, 0.90)',
    glassBorder: 'rgba(200, 220, 235, 0.14)',
    scrollbarThumb: '#26303D',
    upColor: '#C8DCEB',
    downColor: '#FF6B2B',
    candleUpBody: '#C8DCEB',
    candleDownBody: '#FF6B2B',
    candleUpWick: '#9AB2C6',
    candleDownWick: '#FF6B2B',
    candleUpBorder: '#C8DCEB',
    candleDownBorder: '#FF6B2B',
    volumeUp: 'rgba(200, 220, 235, 0.28)',
    volumeDown: 'rgba(255, 107, 43, 0.36)',
    grid: 'rgba(200, 220, 235, 0.18)',
    crosshair: 'rgba(0, 212, 255, 0.72)',
    crosshairLabelBg: '#0F1A22',
    crosshairLabelText: '#00D4FF',
    lastPriceLine: '#00D4FF',
    lastPriceGlow: true,
    volumeSpikeGlow: true,
    positionLongBg: 'rgba(200, 220, 235, 0.18)',
    positionShortBg: 'rgba(255, 107, 43, 0.22)',
    orderLimit: '#00D4FF',
    orderStop: '#FF9E44',
    takeProfit: '#C8DCEB',
    stopLoss: '#FF6B2B',
    alertLine: '#FF6B2B',
    ma1: '#00D4FF',
    ma2: '#C8DCEB',
    ma3: '#788496',
  },
  geometry: {
    gridPattern: 'crosshair-matrix',
    surfaceGrainOpacity: 0.038,
    watermarkPosition: 'bottom-left',
    watermarkOpacity: 0.055,
    hazardStripe: true,
    labelTracking: 0.06,
    radiusSm: 2,
    radiusMd: 3,
    radiusLg: 5,
    borderWidth: 1,
    glassBlurPx: 14,
    panelGap: 3,
  },
  fonts: {
    uiFont: '"Inter", "PingFang SC", "Microsoft YaHei", sans-serif',
    monoFont: '"JetBrains Mono", ui-monospace, monospace',
    displayFont: '"JetBrains Mono", ui-monospace, monospace',
    axisFontSize: 11,
  },
  cursor: {
    enabled: false,
    rotate: false,
    expand: false,
    trail: false,
    scale: 1,
    scope: 'app',
    crosshairLockReticle: true,
  },
  audio: {
    enabled: true,
    masterVolume: 0.75,
    uiVolume: 0.45,
    tradeVolume: 0.9,
    alertVolume: 0.9,
    useSynthFallback: true,
  },
  animation: {
    speed: 'fast',
    easingStyle: 'mechanical',
  },
  shareCard: {
    bgColor: '#0A0C0F',
    accentColor: '#00D4FF',
    textPrimary: '#E6EDF5',
    textSecondary: '#788496',
    upColor: '#C8DCEB',
    downColor: '#FF6B2B',
    borderColor: '#1F2630',
    fontFamily: '"JetBrains Mono", ui-monospace, monospace',
    watermarkText: 'TRADIYA // TACTICAL',
  },
  orderflowPalettes: {
    aurora: [
      [0.0, 10, 14, 20, 0],
      [0.28, 22, 42, 62, 0.36],
      [0.58, 0, 212, 255, 0.72],
      [0.82, 200, 220, 235, 0.88],
      [1.0, 255, 107, 43, 0.96],
    ],
  },
  tactical: {
    tacticalBanner: true,
    commsMoodReactive: true,
  },
};

const TACTICAL_INSTRUMENT_LAYOUT: SkinLayoutConfig = {
  ...cloneLayout(DEFAULT_CLASSIC_LAYOUT),
  hudWidgets: [
    {
      id: 'hud-comms-1',
      type: 'tactical_comms',
      anchor: 'bottom-left',
      offsetX: 58,
      offsetY: 42,
      width: 204,
      height: 74,
      scale: 1,
      opacity: 0.94,
      visible: true,
    },
  ],
};

const TACTICAL_INSTRUMENT_CSS = `.tv-btn {
  letter-spacing: var(--tv-label-tracking);
}

.tv-btn.is-active {
  box-shadow: inset 2px 0 0 var(--tv-accent);
}
`;

const SWISS_EDITORIAL_CONFIG: SkinConfig = {
  meta: {
    id: 'swiss-editorial',
    name: 'Swiss Editorial · 瑞士画册',
    author: 'Tradiya',
    version: '1.0.0',
    description:
      'Editorial warm-paper print aesthetic with hollow-up candles, dot-matrix grid, and Klein blue precision accents.',
    baseTheme: 'light',
    source: 'builtin',
    updatedAt: 0,
  },
  watermarkText: '{SYMBOL} · {INTERVAL}',
  colors: {
    bg: '#F4F1EA',
    surface: '#EAE5DC',
    hover: '#DFD9CD',
    gutter: '#E4DFD5',
    border: '#CEC7B9',
    textPrimary: '#141413',
    textSecondary: '#6E6A62',
    accent: '#002FA7',
    accentSoft: 'rgba(0, 47, 167, 0.10)',
    glassBg: 'rgba(244, 241, 234, 0.88)',
    glassPopoverBg: 'rgba(244, 241, 234, 0.95)',
    glassBorder: 'rgba(20, 20, 19, 0.18)',
    modalBackdrop: 'rgba(20, 20, 19, 0.25)',
    scrollbarThumb: '#BFB8AA',
    upColor: '#141413',
    downColor: '#141413',
    candleUpBody: '#141413',
    candleDownBody: '#141413',
    candleUpWick: '#141413',
    candleDownWick: '#141413',
    candleUpBorder: '#141413',
    candleDownBorder: '#141413',
    candleHollowUp: true,
    candleHollowDown: false,
    volumeUp: 'rgba(20, 20, 19, 0.22)',
    volumeDown: 'rgba(20, 20, 19, 0.58)',
    grid: 'rgba(20, 20, 19, 0.18)',
    crosshair: 'rgba(20, 20, 19, 0.55)',
    crosshairLabelBg: '#141413',
    crosshairLabelText: '#F4F1EA',
    lastPriceLine: '#002FA7',
    lastPriceGlow: false,
    volumeSpikeGlow: false,
    orderLimit: '#002FA7',
    orderStop: '#D9381E',
    takeProfit: '#002FA7',
    stopLoss: '#D9381E',
    alertLine: '#D9381E',
    ma1: '#002FA7',
    ma2: '#D9381E',
    ma3: '#6E6A62',
  },
  geometry: {
    gridPattern: 'dots',
    surfaceGrainOpacity: 0.05,
    watermarkPosition: 'top-right',
    watermarkOpacity: 0.065,
    hazardStripe: false,
    labelTracking: 0.05,
    radiusSm: 0,
    radiusMd: 2,
    radiusLg: 3,
    borderWidth: 1,
    glassBlurPx: 10,
    panelGap: 2,
  },
  fonts: {
    uiFont: '"Inter", "PingFang SC", "Microsoft YaHei", sans-serif',
    monoFont: '"JetBrains Mono", ui-monospace, monospace',
    displayFont: '"Inter", sans-serif',
    axisFontSize: 11,
  },
  cursor: {
    enabled: false,
    rotate: false,
    expand: false,
    trail: false,
    scale: 1,
    scope: 'app',
    crosshairLockReticle: true,
  },
  audio: {
    enabled: true,
    masterVolume: 0.75,
    uiVolume: 0.45,
    tradeVolume: 0.9,
    alertVolume: 0.9,
    useSynthFallback: true,
  },
  animation: {
    speed: 'fast',
    easingStyle: 'mechanical',
  },
  shareCard: {
    bgColor: '#F4F1EA',
    accentColor: '#002FA7',
    textPrimary: '#141413',
    textSecondary: '#6E6A62',
    upColor: '#002FA7',
    downColor: '#D9381E',
    borderColor: '#141413',
    watermarkText: 'TRADIYA // EDITION',
  },
  orderflowPalettes: {},
  tactical: {
    tacticalBanner: false,
    commsMoodReactive: false,
  },
};

export const BUILTIN_SKINS: StoredSkinBundle[] = [
  {
    id: 'default-dark',
    source: 'builtin',
    updatedAt: 0,
    skinIni: skinConfigToIni(DEFAULT_DARK_CONFIG),
    layoutJson: JSON.stringify(DEFAULT_CLASSIC_LAYOUT, null, 2),
    assets: [],
  },
  {
    id: 'default-light',
    source: 'builtin',
    updatedAt: 0,
    skinIni: skinConfigToIni(DEFAULT_LIGHT_CONFIG),
    layoutJson: JSON.stringify(DEFAULT_CLASSIC_LAYOUT, null, 2),
    assets: [],
  },
  {
    id: 'tactical-instrument',
    source: 'builtin',
    updatedAt: 0,
    skinIni: skinConfigToIni(TACTICAL_INSTRUMENT_CONFIG),
    layoutJson: JSON.stringify(TACTICAL_INSTRUMENT_LAYOUT, null, 2),
    customCss: TACTICAL_INSTRUMENT_CSS,
    assets: [],
  },
  {
    id: 'swiss-editorial',
    source: 'builtin',
    updatedAt: 0,
    skinIni: skinConfigToIni(SWISS_EDITORIAL_CONFIG),
    layoutJson: JSON.stringify(DEFAULT_CLASSIC_LAYOUT, null, 2),
    assets: [],
  },
];
