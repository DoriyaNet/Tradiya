import {
  getThemeTokens,
  resolveAnimationScale,
  type ChartTheme,
  type SkinChartOrderflowPaletteLuts,
  type SkinConfig,
  type SkinId,
  type SkinLayoutConfig,
  type SkinOrderflowPaletteStop,
  type SkinSourceKind,
  type StoredSkinBundle,
} from '@tradiya/shared';
import { AssetResolver } from './assets.js';
import { sanitizeAndScopeSkinCss } from './cssSanitizer.js';
import { iniToSkinConfig } from './ini.js';
import { DEFAULT_CLASSIC_LAYOUT, parseLayoutJson } from './presets.js';

function clamp(v: number, min: number, max: number): number {
  if (v < min) return min;
  if (v > max) return max;
  return v;
}

/**
 * Build a frozen 256-entry `rgba(r, g, b, a)` lookup table from palette stops.
 */
export function buildPaletteLut(
  stops: readonly SkinOrderflowPaletteStop[],
): readonly string[] {
  if (stops.length === 0) {
    return Object.freeze(new Array<string>(256).fill('rgba(0, 0, 0, 0)'));
  }

  const sorted = [...stops].sort((a, b) => a[0] - b[0]);
  const lut = new Array<string>(256);

  for (let i = 0; i < 256; i += 1) {
    const t = i / 255;
    let r: number;
    let g: number;
    let b: number;
    let a: number;

    if (t <= sorted[0][0] || sorted.length === 1) {
      [, r, g, b, a] = sorted[0];
    } else if (t >= sorted[sorted.length - 1][0]) {
      [, r, g, b, a] = sorted[sorted.length - 1];
    } else {
      let lo = sorted[0];
      let hi = sorted[sorted.length - 1];
      for (let s = 0; s < sorted.length - 1; s += 1) {
        if (t >= sorted[s][0] && t <= sorted[s + 1][0]) {
          lo = sorted[s];
          hi = sorted[s + 1];
          break;
        }
      }
      const span = hi[0] - lo[0];
      const frac = span > 0 ? clamp((t - lo[0]) / span, 0, 1) : 0;
      r = lo[1] + (hi[1] - lo[1]) * frac;
      g = lo[2] + (hi[2] - lo[2]) * frac;
      b = lo[3] + (hi[3] - lo[3]) * frac;
      a = lo[4] + (hi[4] - lo[4]) * frac;
    }

    const alphaRounded = Math.round(clamp(a, 0, 1) * 10000) / 10000;
    lut[i] = `rgba(${Math.round(clamp(r, 0, 255))}, ${Math.round(
      clamp(g, 0, 255),
    )}, ${Math.round(clamp(b, 0, 255))}, ${alphaRounded})`;
  }

  return Object.freeze(lut);
}

export interface ResolvedSkin {
  id: SkinId;
  source: SkinSourceKind;
  bundle: StoredSkinBundle;
  config: SkinConfig;
  layout: SkinLayoutConfig;
  cssVars: Record<string, string>;
  scopedCss: string;
  assets: AssetResolver;
  chartThemeOverrides: Partial<ChartTheme>;
  orderflowPaletteLuts: SkinChartOrderflowPaletteLuts;
  dispose(): void;
}

function buildCssVars(
  config: SkinConfig,
  assets: AssetResolver,
): Record<string, string> {
  const base = getThemeTokens(config.meta.baseTheme);
  const isLight = config.meta.baseTheme === 'light';
  const c = config.colors;
  const g = config.geometry;

  const appBgAsset =
    assets.resolveImage('textures/bg-app') ?? assets.resolveImage('bg-app');
  const tradingBgAsset =
    assets.resolveImage('textures/bg-trading-panel') ??
    assets.resolveImage('textures/panel-trading-bg') ??
    assets.resolveImage('panel-trading-bg');

  const up = c.upColor ?? base.upColor;
  const down = c.downColor ?? base.downColor;
  const accent = c.accent ?? base.accent;
  const border = c.border ?? base.border;

  const animScale =
    config.animation.scaleOverride ??
    resolveAnimationScale(config.animation.speed ?? 'normal');

  const cssVars: Record<string, string> = {
    '--tv-bg': c.bg ?? base.bg,
    '--tv-surface': c.surface ?? base.surface,
    '--tv-hover': c.hover ?? base.hover,
    '--tv-gutter': c.gutter ?? base.gutter,
    '--tv-border': border,
    '--tv-text': c.textPrimary ?? base.textPrimary,
    '--tv-text-sec': c.textSecondary ?? base.textSecondary,
    '--tv-up': up,
    '--tv-down': down,
    '--tv-accent': accent,
    '--tv-accent-soft': c.accentSoft ?? base.selectionBg,
    '--tv-glass-bg':
      c.glassBg ??
      (isLight ? 'rgba(255, 255, 255, 0.76)' : 'rgba(8, 10, 14, 0.74)'),
    '--tv-glass-popover-bg':
      c.glassPopoverBg ??
      (isLight ? 'rgba(255, 255, 255, 0.82)' : 'rgba(10, 12, 17, 0.8)'),
    '--tv-glass-border':
      c.glassBorder ??
      (isLight ? 'rgba(15, 23, 42, 0.12)' : 'rgba(255, 255, 255, 0.12)'),
    '--tv-modal-backdrop':
      c.modalBackdrop ??
      (isLight ? 'rgba(15, 23, 42, 0.2)' : 'rgba(0, 0, 0, 0.38)'),
    '--tv-scrollbar-thumb': c.scrollbarThumb ?? border,
    '--tv-radius-sm': `${g.radiusSm ?? 5}px`,
    '--tv-radius-md': `${g.radiusMd ?? 8}px`,
    '--tv-radius-lg': `${g.radiusLg ?? 12}px`,
    '--tv-glass-blur': `${g.glassBlurPx ?? 18}px`,
    '--tv-border-width': `${g.borderWidth ?? 1}px`,
    '--tv-topbar-h': `${g.topBarHeight ?? 44}px`,
    '--tv-leftbar-w': `${g.leftBarWidth ?? 52}px`,
    '--tv-rightrail-w': `${g.rightRailWidth ?? 44}px`,
    '--tv-panel-gap': `${g.panelGap ?? 4}px`,
    '--tv-app-bg-url': appBgAsset
      ? `url("${appBgAsset.url.replace(/"/g, '\\"')}")`
      : 'none',
    '--tv-app-bg-dim': String(g.backgroundDim ?? 0),
    '--tv-app-bg-blur': `${g.backgroundBlur ?? 0}px`,
    '--tv-btn-buy-bg': up,
    '--tv-btn-sell-bg': down,
    '--tv-panel-trading-bg-url': tradingBgAsset
      ? `url("${tradingBgAsset.url.replace(/"/g, '\\"')}")`
      : 'none',
    '--tv-anim-scale': String(animScale),
    '--tv-grain-opacity': String(g.surfaceGrainOpacity ?? 0),
    '--tv-label-tracking': `${g.labelTracking ?? 0}em`,
    '--tv-ease-ui':
      config.animation.easingStyle === 'mechanical'
        ? 'cubic-bezier(0.22, 1, 0.36, 1)'
        : 'cubic-bezier(0.16, 1, 0.3, 1)',
    '--tv-hazard-stripe': g.hazardStripe ? '1' : '0',
  };

  // Only override font variables when explicitly specified by the skin
  if (config.fonts.uiFont) {
    cssVars['--tv-font-ui'] = config.fonts.uiFont;
    cssVars['--tv-skin-font-ui'] = config.fonts.uiFont;
  }
  if (config.fonts.monoFont) {
    cssVars['--tv-font-mono'] = config.fonts.monoFont;
    cssVars['--tv-skin-font-mono'] = config.fonts.monoFont;
  }
  if (config.fonts.displayFont) {
    cssVars['--tv-font-display'] = config.fonts.displayFont;
    cssVars['--tv-skin-font-display'] = config.fonts.displayFont;
  }

  return cssVars;
}

function buildChartThemeOverrides(config: SkinConfig): Partial<ChartTheme> {
  const c = config.colors;
  const overrides: Partial<ChartTheme> = {};

  if (c.bg !== undefined) overrides.bg = c.bg;
  if (c.surface !== undefined) overrides.surface = c.surface;
  if (c.hover !== undefined) overrides.hover = c.hover;
  if (c.gutter !== undefined) overrides.gutter = c.gutter;
  if (c.border !== undefined) overrides.border = c.border;
  if (c.textPrimary !== undefined) overrides.textPrimary = c.textPrimary;
  if (c.textSecondary !== undefined) overrides.textSecondary = c.textSecondary;
  if (c.grid !== undefined) overrides.grid = c.grid;
  if (c.crosshair !== undefined) overrides.crosshair = c.crosshair;
  if (c.crosshairLabelBg !== undefined) {
    overrides.crosshairLabelBg = c.crosshairLabelBg;
  }
  if (c.crosshairLabelText !== undefined) {
    overrides.crosshairLabelText = c.crosshairLabelText;
  }
  if (c.upColor !== undefined) overrides.upColor = c.upColor;
  if (c.downColor !== undefined) overrides.downColor = c.downColor;
  if (c.accent !== undefined) overrides.accent = c.accent;
  if (c.selectionBg !== undefined) overrides.selectionBg = c.selectionBg;

  return overrides;
}

function buildOrderflowPaletteLuts(
  config: SkinConfig,
): SkinChartOrderflowPaletteLuts {
  const op = config.orderflowPalettes;
  const luts: SkinChartOrderflowPaletteLuts = {};

  if (op.aurora?.length) luts.aurora = buildPaletteLut(op.aurora);
  if (op.bid?.length) luts.bid = buildPaletteLut(op.bid);
  if (op.ask?.length) luts.ask = buildPaletteLut(op.ask);
  if (op.barBid?.length) luts.barBid = buildPaletteLut(op.barBid);
  if (op.barAsk?.length) luts.barAsk = buildPaletteLut(op.barAsk);
  if (op.liquidation?.length) {
    luts.liquidation = buildPaletteLut(op.liquidation);
  }

  return luts;
}

export function resolveSkinBundle(bundle: StoredSkinBundle): ResolvedSkin {
  const config = iniToSkinConfig(bundle.skinIni, {
    id: bundle.id,
    source: bundle.source,
    folderName: bundle.folderName,
    updatedAt: bundle.updatedAt,
  });
  const layout = parseLayoutJson(bundle.layoutJson, DEFAULT_CLASSIC_LAYOUT);
  const assets = new AssetResolver(bundle.assets);
  const cssVars = buildCssVars(config, assets);
  const scopedCss = bundle.customCss
    ? sanitizeAndScopeSkinCss(bundle.customCss, assets.getUrlMap())
    : '';
  const chartThemeOverrides = buildChartThemeOverrides(config);
  const orderflowPaletteLuts = buildOrderflowPaletteLuts(config);

  return {
    id: bundle.id,
    source: bundle.source,
    bundle,
    config,
    layout,
    cssVars,
    scopedCss,
    assets,
    chartThemeOverrides,
    orderflowPaletteLuts,
    dispose() {
      assets.dispose();
    },
  };
}
