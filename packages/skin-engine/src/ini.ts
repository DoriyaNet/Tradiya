import type {
  AnimationSpeed,
  ChartBackgroundFit,
  GridPattern,
  SkinAnimationConfig,
  SkinAudioConfig,
  SkinColors,
  SkinConfig,
  SkinCursorConfig,
  SkinCursorScope,
  SkinEasingStyle,
  SkinFonts,
  SkinGeometry,
  SkinMeta,
  SkinOrderflowPalettes,
  SkinOrderflowPaletteStop,
  SkinShareCardConfig,
  SkinTacticalConfig,
  ThemeMode,
  WatermarkPosition,
} from '@tradiya/shared';

export type ParsedSkinIni = Record<string, Record<string, string>>;

const VALID_THEME_MODES = new Set<ThemeMode>(['dark', 'pure-black', 'light']);
const VALID_BG_FITS = new Set<ChartBackgroundFit>([
  'cover',
  'contain',
  'center',
  'tile',
]);
const VALID_CURSOR_SCOPES = new Set<SkinCursorScope>(['app', 'chart', 'off']);
const VALID_ANIM_SPEEDS = new Set<AnimationSpeed>([
  'off',
  'fast',
  'normal',
  'slow',
]);
const VALID_GRID_PATTERNS = new Set<GridPattern>([
  'lines',
  'crosshair-matrix',
  'dots',
]);
const VALID_WATERMARK_POSITIONS = new Set<WatermarkPosition>([
  'center',
  'bottom-left',
  'bottom-right',
  'top-right',
]);
const VALID_EASING_STYLES = new Set<SkinEasingStyle>(['smooth', 'mechanical']);

function stripInlineSlashComment(line: string): string {
  // Strip `// ...` only when preceded by whitespace (avoids `http://`, `https://`, `file://`).
  for (let i = 1; i < line.length - 1; i += 1) {
    if (
      line[i] === '/' &&
      line[i + 1] === '/' &&
      (line[i - 1] === ' ' || line[i - 1] === '\t')
    ) {
      return line.slice(0, i);
    }
  }
  return line;
}

/**
 * Parse an osu!-style skin.ini file into lowercase section -> lowercase key -> value.
 * Supports both `Key: Value` and `Key = Value`.
 * Preserves `#hex` color values and `;`-separated palette stop lists; only `#`, `;`, and `//`
 * at the start of a line (or `//` preceded by whitespace) are treated as comments.
 */
export function parseSkinIni(text: string): ParsedSkinIni {
  const result: ParsedSkinIni = {};
  const cleaned = text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
  const lines = cleaned.split(/\r?\n/);
  let currentSection = 'general';

  for (const rawLine of lines) {
    const trimmedStart = rawLine.trimStart();
    if (
      trimmedStart.length === 0 ||
      trimmedStart.startsWith('#') ||
      trimmedStart.startsWith(';') ||
      trimmedStart.startsWith('//')
    ) {
      continue;
    }

    const rawTrimmed = trimmedStart.trim();
    if (rawTrimmed.startsWith('[')) {
      const sectionLine = stripInlineSlashComment(rawTrimmed).trim();
      const closeIdx = sectionLine.indexOf(']');
      if (closeIdx > 1) {
        currentSection = sectionLine.slice(1, closeIdx).trim().toLowerCase();
        if (!result[currentSection]) {
          result[currentSection] = {};
        }
        continue;
      }
    }

    const colonIdx = rawTrimmed.indexOf(':');
    const equalsIdx = rawTrimmed.indexOf('=');
    let sepIdx = -1;
    if (colonIdx !== -1 && equalsIdx !== -1) {
      sepIdx = Math.min(colonIdx, equalsIdx);
    } else if (colonIdx !== -1) {
      sepIdx = colonIdx;
    } else if (equalsIdx !== -1) {
      sepIdx = equalsIdx;
    }

    if (sepIdx <= 0) {
      continue;
    }

    const key = rawTrimmed.slice(0, sepIdx).trim().toLowerCase();
    if (key.length === 0) {
      continue;
    }

    const rawValue = rawTrimmed.slice(sepIdx + 1);
    const value = (
      key === 'watermarktext' ? rawValue : stripInlineSlashComment(rawValue)
    ).trim();

    if (!result[currentSection]) {
      result[currentSection] = {};
    }
    result[currentSection][key] = value;
  }

  return result;
}

function clamp(value: number, min: number, max: number): number {
  if (value < min) return min;
  if (value > max) return max;
  return value;
}

function formatNumber(n: number, maxDecimals = 3): string {
  const factor = 10 ** maxDecimals;
  const rounded = Math.round(n * factor) / factor;
  return String(rounded);
}

/**
 * Parse palette stop lists such as:
 * `0.0:10,12,24,0; 0.5:0,240,255,0.7; 1.0:255,255,255,0.98`
 */
export function parsePaletteStops(
  raw: string,
): SkinOrderflowPaletteStop[] | undefined {
  const trimmed = raw.trim();
  if (!trimmed) {
    return undefined;
  }

  const stops: SkinOrderflowPaletteStop[] = [];
  for (const part of trimmed.split(';')) {
    const entry = part.trim();
    if (!entry) continue;
    const colonIdx = entry.indexOf(':');
    if (colonIdx <= 0) continue;

    const posStr = entry.slice(0, colonIdx).trim();
    const rgbaParts = entry
      .slice(colonIdx + 1)
      .split(',')
      .map((s) => s.trim());
    if (rgbaParts.length !== 4) continue;

    const pos = Number(posStr);
    const r = Number(rgbaParts[0]);
    const g = Number(rgbaParts[1]);
    const b = Number(rgbaParts[2]);
    const a = Number(rgbaParts[3]);
    if (
      !Number.isFinite(pos) ||
      !Number.isFinite(r) ||
      !Number.isFinite(g) ||
      !Number.isFinite(b) ||
      !Number.isFinite(a)
    ) {
      continue;
    }

    stops.push([
      clamp(pos, 0, 1),
      Math.round(clamp(r, 0, 255)),
      Math.round(clamp(g, 0, 255)),
      Math.round(clamp(b, 0, 255)),
      clamp(a, 0, 1),
    ]);
  }

  if (stops.length === 0) {
    return undefined;
  }

  stops.sort((a, b) => a[0] - b[0]);
  return stops;
}

export function formatPaletteStops(
  stops: readonly SkinOrderflowPaletteStop[],
): string {
  return stops
    .map(
      ([pos, r, g, b, a]) =>
        `${formatNumber(pos, 4)}:${Math.round(clamp(r, 0, 255))},${Math.round(
          clamp(g, 0, 255),
        )},${Math.round(clamp(b, 0, 255))},${formatNumber(clamp(a, 0, 1), 4)}`,
    )
    .join('; ');
}

function getStr(
  section: Record<string, string> | undefined,
  ...keys: string[]
): string | undefined {
  if (!section) return undefined;
  for (const key of keys) {
    const val = section[key.toLowerCase()];
    if (val !== undefined && val !== '') {
      return val;
    }
  }
  return undefined;
}

function getNum(
  section: Record<string, string> | undefined,
  keys: string[],
  min?: number,
  max?: number,
): number | undefined {
  const raw = getStr(section, ...keys);
  if (raw === undefined) return undefined;
  const num = Number(raw);
  if (!Number.isFinite(num)) return undefined;
  if (min !== undefined && max !== undefined) {
    return clamp(num, min, max);
  }
  if (min !== undefined) return Math.max(min, num);
  if (max !== undefined) return Math.min(max, num);
  return num;
}

function getOptBool(
  section: Record<string, string> | undefined,
  keys: string[],
): boolean | undefined {
  const raw = getStr(section, ...keys);
  if (raw === undefined) return undefined;
  const normalized = raw.toLowerCase();
  if (
    normalized === 'true' ||
    normalized === '1' ||
    normalized === 'yes' ||
    normalized === 'on'
  ) {
    return true;
  }
  if (
    normalized === 'false' ||
    normalized === '0' ||
    normalized === 'no' ||
    normalized === 'off'
  ) {
    return false;
  }
  return undefined;
}

function getBool(
  section: Record<string, string> | undefined,
  keys: string[],
  fallback: boolean,
): boolean {
  return getOptBool(section, keys) ?? fallback;
}

function compactObject<T extends object>(obj: T): T {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(obj)) {
    if (v !== undefined) {
      out[k] = v;
    }
  }
  return out as T;
}

export function iniToSkinConfig(
  iniText: string,
  metaOverrides?: Partial<SkinMeta>,
): SkinConfig {
  const parsed = parseSkinIni(iniText);
  const general = parsed['general'];
  const colorsSec = parsed['colors'];
  const geometrySec = parsed['geometry'];
  const fontsSec = parsed['fonts'];
  const cursorSec = parsed['cursor'];
  const audioSec = parsed['audio'];
  const animSec = parsed['animation'];
  const shareSec = parsed['sharecard'];
  const paletteSec = parsed['orderflowpalettes'];
  const tacticalSec = parsed['tactical'];

  const rawBaseTheme = getStr(general, 'baseTheme')?.toLowerCase() as
    | ThemeMode
    | undefined;
  const baseTheme: ThemeMode =
    rawBaseTheme && VALID_THEME_MODES.has(rawBaseTheme)
      ? rawBaseTheme
      : 'pure-black';

  const meta: SkinMeta = {
    id: getStr(general, 'id') ?? 'custom-skin',
    name: getStr(general, 'name') ?? 'Custom Skin',
    author: getStr(general, 'author') ?? 'Unknown',
    version: getStr(general, 'version') ?? '1.0.0',
    description: getStr(general, 'description'),
    baseTheme,
    source: 'indexeddb',
    updatedAt: Date.now(),
    ...metaOverrides,
  };
  if (meta.description === undefined) {
    delete meta.description;
  }

  const colors: SkinColors = compactObject({
    bg: getStr(colorsSec, 'bg', 'background'),
    surface: getStr(colorsSec, 'surface'),
    hover: getStr(colorsSec, 'hover'),
    gutter: getStr(colorsSec, 'gutter'),
    border: getStr(colorsSec, 'border'),
    textPrimary: getStr(colorsSec, 'textPrimary', 'text'),
    textSecondary: getStr(colorsSec, 'textSecondary', 'textSec'),
    accent: getStr(colorsSec, 'accent'),
    accentSoft: getStr(colorsSec, 'accentSoft'),
    glassBg: getStr(colorsSec, 'glassBg'),
    glassPopoverBg: getStr(colorsSec, 'glassPopoverBg'),
    glassBorder: getStr(colorsSec, 'glassBorder'),
    modalBackdrop: getStr(colorsSec, 'modalBackdrop'),
    scrollbarThumb: getStr(colorsSec, 'scrollbarThumb'),
    upColor: getStr(colorsSec, 'upColor', 'up'),
    downColor: getStr(colorsSec, 'downColor', 'down'),
    grid: getStr(colorsSec, 'grid'),
    crosshair: getStr(colorsSec, 'crosshair'),
    crosshairLabelBg: getStr(colorsSec, 'crosshairLabelBg'),
    crosshairLabelText: getStr(colorsSec, 'crosshairLabelText'),
    selectionBg: getStr(colorsSec, 'selectionBg'),
    candleUpBody: getStr(colorsSec, 'candleUpBody'),
    candleDownBody: getStr(colorsSec, 'candleDownBody'),
    candleUpWick: getStr(colorsSec, 'candleUpWick'),
    candleDownWick: getStr(colorsSec, 'candleDownWick'),
    candleUpBorder: getStr(colorsSec, 'candleUpBorder'),
    candleDownBorder: getStr(colorsSec, 'candleDownBorder'),
    candleHollowUp: getOptBool(colorsSec, ['candleHollowUp']),
    candleHollowDown: getOptBool(colorsSec, ['candleHollowDown']),
    volumeUp: getStr(colorsSec, 'volumeUp'),
    volumeDown: getStr(colorsSec, 'volumeDown'),
    lastPriceLine: getStr(colorsSec, 'lastPriceLine'),
    lastPriceGlow: getOptBool(colorsSec, ['lastPriceGlow']),
    volumeSpikeGlow: getOptBool(colorsSec, ['volumeSpikeGlow']),
    positionLongBg: getStr(colorsSec, 'positionLongBg'),
    positionShortBg: getStr(colorsSec, 'positionShortBg'),
    orderLimit: getStr(colorsSec, 'orderLimit'),
    orderStop: getStr(colorsSec, 'orderStop'),
    takeProfit: getStr(colorsSec, 'takeProfit'),
    stopLoss: getStr(colorsSec, 'stopLoss'),
    alertLine: getStr(colorsSec, 'alertLine'),
    ma1: getStr(colorsSec, 'ma1'),
    ma2: getStr(colorsSec, 'ma2'),
    ma3: getStr(colorsSec, 'ma3'),
    ma4: getStr(colorsSec, 'ma4'),
    bollUpper: getStr(colorsSec, 'bollUpper'),
    bollMiddle: getStr(colorsSec, 'bollMiddle'),
    bollLower: getStr(colorsSec, 'bollLower'),
    vwap: getStr(colorsSec, 'vwap'),
  });

  const rawFit = getStr(geometrySec, 'chartBackgroundFit')?.toLowerCase() as
    | ChartBackgroundFit
    | undefined;
  const chartBackgroundFit: ChartBackgroundFit | undefined =
    rawFit && VALID_BG_FITS.has(rawFit) ? rawFit : undefined;

  const rawGridPattern = getStr(geometrySec, 'gridPattern')?.toLowerCase() as
    | GridPattern
    | undefined;
  const gridPattern: GridPattern | undefined =
    rawGridPattern && VALID_GRID_PATTERNS.has(rawGridPattern)
      ? rawGridPattern
      : undefined;

  const rawWatermarkPos = getStr(
    geometrySec,
    'watermarkPosition',
  )?.toLowerCase() as WatermarkPosition | undefined;
  const watermarkPosition: WatermarkPosition | undefined =
    rawWatermarkPos && VALID_WATERMARK_POSITIONS.has(rawWatermarkPos)
      ? rawWatermarkPos
      : undefined;

  const geometry: SkinGeometry = compactObject({
    radiusSm: getNum(geometrySec, ['radiusSm'], 0, 48),
    radiusMd: getNum(geometrySec, ['radiusMd'], 0, 48),
    radiusLg: getNum(geometrySec, ['radiusLg'], 0, 48),
    borderWidth: getNum(geometrySec, ['borderWidth'], 0, 8),
    glassBlurPx: getNum(geometrySec, ['glassBlurPx'], 0, 64),
    glassOpacity: getNum(geometrySec, ['glassOpacity'], 0, 1),
    topBarHeight: getNum(geometrySec, ['topBarHeight'], 28, 96),
    leftBarWidth: getNum(geometrySec, ['leftBarWidth'], 32, 96),
    rightRailWidth: getNum(geometrySec, ['rightRailWidth'], 32, 96),
    panelGap: getNum(geometrySec, ['panelGap'], 0, 32),
    candleWidthRatio: getNum(geometrySec, ['candleWidthRatio'], 0.1, 1),
    backgroundDim: getNum(geometrySec, ['backgroundDim'], 0, 1),
    backgroundBlur: getNum(geometrySec, ['backgroundBlur'], 0, 64),
    chartBackgroundOpacity: getNum(geometrySec, ['chartBackgroundOpacity'], 0, 1),
    chartBackgroundFit,
    watermarkOpacity: getNum(geometrySec, ['watermarkOpacity'], 0, 1),
    gridPattern,
    surfaceGrainOpacity: getNum(geometrySec, ['surfaceGrainOpacity'], 0, 1),
    watermarkPosition,
    hazardStripe: getOptBool(geometrySec, ['hazardStripe']),
    labelTracking: getNum(geometrySec, ['labelTracking'], -0.2, 0.5),
  });

  const fonts: SkinFonts = compactObject({
    uiFont: getStr(fontsSec, 'uiFont'),
    monoFont: getStr(fontsSec, 'monoFont'),
    displayFont: getStr(fontsSec, 'displayFont'),
    uiFontSize: getNum(fontsSec, ['uiFontSize'], 10, 24),
    axisFontSize: getNum(fontsSec, ['axisFontSize'], 8, 20),
  });

  const rawCursorScope = getStr(cursorSec, 'scope')?.toLowerCase() as
    | SkinCursorScope
    | undefined;
  const cursorScope: SkinCursorScope =
    rawCursorScope && VALID_CURSOR_SCOPES.has(rawCursorScope)
      ? rawCursorScope
      : 'app';

  const cursor: SkinCursorConfig = compactObject({
    enabled: getBool(cursorSec, ['enabled'], false),
    rotate: getBool(cursorSec, ['rotate'], false),
    expand: getBool(cursorSec, ['expand'], false),
    trail: getBool(cursorSec, ['trail'], false),
    scale: getNum(cursorSec, ['scale'], 0.25, 4) ?? 1,
    scope: cursorScope,
    crosshairCenterSize: getNum(cursorSec, ['crosshairCenterSize'], 4, 128),
    crosshairLockReticle: getOptBool(cursorSec, ['crosshairLockReticle']),
  });

  const audio: SkinAudioConfig = {
    enabled: getBool(audioSec, ['enabled'], true),
    masterVolume: getNum(audioSec, ['masterVolume'], 0, 1) ?? 0.75,
    uiVolume: getNum(audioSec, ['uiVolume'], 0, 1) ?? 0.45,
    tradeVolume: getNum(audioSec, ['tradeVolume'], 0, 1) ?? 0.9,
    alertVolume: getNum(audioSec, ['alertVolume'], 0, 1) ?? 0.9,
    useSynthFallback: getBool(audioSec, ['useSynthFallback'], true),
  };

  const rawSpeed = getStr(animSec, 'speed')?.toLowerCase() as
    | AnimationSpeed
    | undefined;
  const rawEasingStyle = getStr(animSec, 'easingStyle')?.toLowerCase() as
    | SkinEasingStyle
    | undefined;
  const animation: SkinAnimationConfig = compactObject({
    speed: rawSpeed && VALID_ANIM_SPEEDS.has(rawSpeed) ? rawSpeed : undefined,
    scaleOverride: getNum(animSec, ['scaleOverride'], 0, 5),
    easingStyle:
      rawEasingStyle && VALID_EASING_STYLES.has(rawEasingStyle)
        ? rawEasingStyle
        : undefined,
  });

  const shareCard: SkinShareCardConfig = compactObject({
    bgColor: getStr(shareSec, 'bgColor'),
    accentColor: getStr(shareSec, 'accentColor'),
    textPrimary: getStr(shareSec, 'textPrimary'),
    textSecondary: getStr(shareSec, 'textSecondary'),
    upColor: getStr(shareSec, 'upColor'),
    downColor: getStr(shareSec, 'downColor'),
    borderColor: getStr(shareSec, 'borderColor'),
    fontFamily: getStr(shareSec, 'fontFamily'),
    watermarkText: getStr(shareSec, 'watermarkText'),
  });

  const orderflowPalettes: SkinOrderflowPalettes = compactObject({
    aurora: paletteSec?.['aurora']
      ? parsePaletteStops(paletteSec['aurora'])
      : undefined,
    bid: paletteSec?.['bid']
      ? parsePaletteStops(paletteSec['bid'])
      : undefined,
    ask: paletteSec?.['ask']
      ? parsePaletteStops(paletteSec['ask'])
      : undefined,
    barBid: paletteSec?.['barbid']
      ? parsePaletteStops(paletteSec['barbid'])
      : undefined,
    barAsk: paletteSec?.['barask']
      ? parsePaletteStops(paletteSec['barask'])
      : undefined,
    liquidation: paletteSec?.['liquidation']
      ? parsePaletteStops(paletteSec['liquidation'])
      : undefined,
  });

  const tactical: SkinTacticalConfig = compactObject({
    tacticalBanner: getOptBool(tacticalSec, ['tacticalBanner']),
    commsMoodReactive: getOptBool(tacticalSec, ['commsMoodReactive']),
  });

  const watermarkText = getStr(general, 'watermarkText');

  const config: SkinConfig = {
    meta,
    colors,
    geometry,
    fonts,
    cursor,
    audio,
    animation,
    shareCard,
    orderflowPalettes,
  };
  if (Object.keys(tactical).length > 0) {
    config.tactical = tactical;
  }
  if (watermarkText !== undefined) {
    config.watermarkText = watermarkText;
  }
  return config;
}

function pushEntry(lines: string[], key: string, value: unknown): void {
  if (value === undefined || value === null || value === '') return;
  if (typeof value === 'boolean') {
    lines.push(`${key}: ${value ? 'true' : 'false'}`);
  } else {
    lines.push(`${key}: ${String(value)}`);
  }
}

export function skinConfigToIni(config: SkinConfig): string {
  const lines: string[] = [];

  lines.push('[General]');
  pushEntry(lines, 'Id', config.meta.id);
  pushEntry(lines, 'Name', config.meta.name);
  pushEntry(lines, 'Author', config.meta.author);
  pushEntry(lines, 'Version', config.meta.version);
  pushEntry(lines, 'Description', config.meta.description);
  pushEntry(lines, 'BaseTheme', config.meta.baseTheme);
  pushEntry(lines, 'WatermarkText', config.watermarkText);

  lines.push('');
  lines.push('[Colors]');
  const c = config.colors;
  pushEntry(lines, 'Bg', c.bg);
  pushEntry(lines, 'Surface', c.surface);
  pushEntry(lines, 'Hover', c.hover);
  pushEntry(lines, 'Gutter', c.gutter);
  pushEntry(lines, 'Border', c.border);
  pushEntry(lines, 'TextPrimary', c.textPrimary);
  pushEntry(lines, 'TextSecondary', c.textSecondary);
  pushEntry(lines, 'Accent', c.accent);
  pushEntry(lines, 'AccentSoft', c.accentSoft);
  pushEntry(lines, 'GlassBg', c.glassBg);
  pushEntry(lines, 'GlassPopoverBg', c.glassPopoverBg);
  pushEntry(lines, 'GlassBorder', c.glassBorder);
  pushEntry(lines, 'ModalBackdrop', c.modalBackdrop);
  pushEntry(lines, 'ScrollbarThumb', c.scrollbarThumb);
  pushEntry(lines, 'UpColor', c.upColor);
  pushEntry(lines, 'DownColor', c.downColor);
  pushEntry(lines, 'Grid', c.grid);
  pushEntry(lines, 'Crosshair', c.crosshair);
  pushEntry(lines, 'CrosshairLabelBg', c.crosshairLabelBg);
  pushEntry(lines, 'CrosshairLabelText', c.crosshairLabelText);
  pushEntry(lines, 'SelectionBg', c.selectionBg);
  pushEntry(lines, 'CandleUpBody', c.candleUpBody);
  pushEntry(lines, 'CandleDownBody', c.candleDownBody);
  pushEntry(lines, 'CandleUpWick', c.candleUpWick);
  pushEntry(lines, 'CandleDownWick', c.candleDownWick);
  pushEntry(lines, 'CandleUpBorder', c.candleUpBorder);
  pushEntry(lines, 'CandleDownBorder', c.candleDownBorder);
  pushEntry(lines, 'CandleHollowUp', c.candleHollowUp);
  pushEntry(lines, 'CandleHollowDown', c.candleHollowDown);
  pushEntry(lines, 'VolumeUp', c.volumeUp);
  pushEntry(lines, 'VolumeDown', c.volumeDown);
  pushEntry(lines, 'LastPriceLine', c.lastPriceLine);
  pushEntry(lines, 'LastPriceGlow', c.lastPriceGlow);
  pushEntry(lines, 'VolumeSpikeGlow', c.volumeSpikeGlow);
  pushEntry(lines, 'PositionLongBg', c.positionLongBg);
  pushEntry(lines, 'PositionShortBg', c.positionShortBg);
  pushEntry(lines, 'OrderLimit', c.orderLimit);
  pushEntry(lines, 'OrderStop', c.orderStop);
  pushEntry(lines, 'TakeProfit', c.takeProfit);
  pushEntry(lines, 'StopLoss', c.stopLoss);
  pushEntry(lines, 'AlertLine', c.alertLine);
  pushEntry(lines, 'Ma1', c.ma1);
  pushEntry(lines, 'Ma2', c.ma2);
  pushEntry(lines, 'Ma3', c.ma3);
  pushEntry(lines, 'Ma4', c.ma4);
  pushEntry(lines, 'BollUpper', c.bollUpper);
  pushEntry(lines, 'BollMiddle', c.bollMiddle);
  pushEntry(lines, 'BollLower', c.bollLower);
  pushEntry(lines, 'Vwap', c.vwap);

  lines.push('');
  lines.push('[Geometry]');
  const g = config.geometry;
  pushEntry(lines, 'RadiusSm', g.radiusSm);
  pushEntry(lines, 'RadiusMd', g.radiusMd);
  pushEntry(lines, 'RadiusLg', g.radiusLg);
  pushEntry(lines, 'BorderWidth', g.borderWidth);
  pushEntry(lines, 'GlassBlurPx', g.glassBlurPx);
  pushEntry(lines, 'GlassOpacity', g.glassOpacity);
  pushEntry(lines, 'TopBarHeight', g.topBarHeight);
  pushEntry(lines, 'LeftBarWidth', g.leftBarWidth);
  pushEntry(lines, 'RightRailWidth', g.rightRailWidth);
  pushEntry(lines, 'PanelGap', g.panelGap);
  pushEntry(lines, 'CandleWidthRatio', g.candleWidthRatio);
  pushEntry(lines, 'BackgroundDim', g.backgroundDim);
  pushEntry(lines, 'BackgroundBlur', g.backgroundBlur);
  pushEntry(lines, 'ChartBackgroundOpacity', g.chartBackgroundOpacity);
  pushEntry(lines, 'ChartBackgroundFit', g.chartBackgroundFit);
  pushEntry(lines, 'WatermarkOpacity', g.watermarkOpacity);
  pushEntry(lines, 'GridPattern', g.gridPattern);
  pushEntry(lines, 'SurfaceGrainOpacity', g.surfaceGrainOpacity);
  pushEntry(lines, 'WatermarkPosition', g.watermarkPosition);
  pushEntry(lines, 'HazardStripe', g.hazardStripe);
  pushEntry(lines, 'LabelTracking', g.labelTracking);

  lines.push('');
  lines.push('[Fonts]');
  const f = config.fonts;
  pushEntry(lines, 'UiFont', f.uiFont);
  pushEntry(lines, 'MonoFont', f.monoFont);
  pushEntry(lines, 'DisplayFont', f.displayFont);
  pushEntry(lines, 'UiFontSize', f.uiFontSize);
  pushEntry(lines, 'AxisFontSize', f.axisFontSize);

  lines.push('');
  lines.push('[Cursor]');
  const cur = config.cursor;
  pushEntry(lines, 'Enabled', cur.enabled);
  pushEntry(lines, 'Rotate', cur.rotate);
  pushEntry(lines, 'Expand', cur.expand);
  pushEntry(lines, 'Trail', cur.trail);
  pushEntry(lines, 'Scale', cur.scale);
  pushEntry(lines, 'Scope', cur.scope);
  pushEntry(lines, 'CrosshairCenterSize', cur.crosshairCenterSize);
  pushEntry(lines, 'CrosshairLockReticle', cur.crosshairLockReticle);

  lines.push('');
  lines.push('[Audio]');
  const a = config.audio;
  pushEntry(lines, 'Enabled', a.enabled);
  pushEntry(lines, 'MasterVolume', a.masterVolume);
  pushEntry(lines, 'UiVolume', a.uiVolume);
  pushEntry(lines, 'TradeVolume', a.tradeVolume);
  pushEntry(lines, 'AlertVolume', a.alertVolume);
  pushEntry(lines, 'UseSynthFallback', a.useSynthFallback);

  lines.push('');
  lines.push('[Animation]');
  const anim = config.animation;
  pushEntry(lines, 'Speed', anim.speed);
  pushEntry(lines, 'ScaleOverride', anim.scaleOverride);
  pushEntry(lines, 'EasingStyle', anim.easingStyle);

  lines.push('');
  lines.push('[ShareCard]');
  const sc = config.shareCard;
  pushEntry(lines, 'BgColor', sc.bgColor);
  pushEntry(lines, 'AccentColor', sc.accentColor);
  pushEntry(lines, 'TextPrimary', sc.textPrimary);
  pushEntry(lines, 'TextSecondary', sc.textSecondary);
  pushEntry(lines, 'UpColor', sc.upColor);
  pushEntry(lines, 'DownColor', sc.downColor);
  pushEntry(lines, 'BorderColor', sc.borderColor);
  pushEntry(lines, 'FontFamily', sc.fontFamily);
  pushEntry(lines, 'WatermarkText', sc.watermarkText);

  lines.push('');
  lines.push('[OrderflowPalettes]');
  const op = config.orderflowPalettes;
  if (op.aurora?.length) pushEntry(lines, 'Aurora', formatPaletteStops(op.aurora));
  if (op.bid?.length) pushEntry(lines, 'Bid', formatPaletteStops(op.bid));
  if (op.ask?.length) pushEntry(lines, 'Ask', formatPaletteStops(op.ask));
  if (op.barBid?.length) pushEntry(lines, 'BarBid', formatPaletteStops(op.barBid));
  if (op.barAsk?.length) pushEntry(lines, 'BarAsk', formatPaletteStops(op.barAsk));
  if (op.liquidation?.length) {
    pushEntry(lines, 'Liquidation', formatPaletteStops(op.liquidation));
  }

  if (
    config.tactical &&
    (config.tactical.tacticalBanner !== undefined ||
      config.tactical.commsMoodReactive !== undefined)
  ) {
    lines.push('');
    lines.push('[Tactical]');
    pushEntry(lines, 'TacticalBanner', config.tactical.tacticalBanner);
    pushEntry(lines, 'CommsMoodReactive', config.tactical.commsMoodReactive);
  }

  return `${lines.join('\n')}\n`;
}
