import type { StoredSkinAsset, StoredSkinBundle } from '@tradiya/shared';
import { base64ToBytes, bytesToBase64, guessMimeType } from './assets.js';
import { DEFAULT_CLASSIC_LAYOUT } from './presets.js';
import { createZipArchive, unzipArchive } from './zip.js';

const textEncoder = new TextEncoder();
const textDecoder = new TextDecoder('utf-8');

const TEMPLATE_SKIN_INI = `; Tradiya Skin Manifest (.tskin)
; Lines starting with ";", "#", or "//" are comments.
; Both "Key: Value" and "Key = Value" syntax are supported.

[General]
Id: my-custom-skin
Name: My Custom Skin
Author: Your Name
Version: 1.0.0
Description: Starter Tradiya skin template
BaseTheme: pure-black ; pure-black | dark | light
; WatermarkText: TRADIYA

[Colors]
; UI Chrome
Bg: #000000
Surface: #07080B
Hover: #11141B
Gutter: #0A0C10
Border: #1A1E28
TextPrimary: #FFFFFF
TextSecondary: #8A93A5
Accent: #2962FF
AccentSoft: rgba(41, 98, 255, 0.2)
GlassBg: rgba(8, 10, 14, 0.74)
GlassPopoverBg: rgba(10, 12, 17, 0.8)
GlassBorder: rgba(255, 255, 255, 0.12)
ModalBackdrop: rgba(0, 0, 0, 0.38)
ScrollbarThumb: #1A1E28
UpColor: #089981
DownColor: #F23645
; Grid: rgba(255, 255, 255, 0.08)
; Crosshair: rgba(255, 255, 255, 0.72)
; CrosshairLabelBg: #1A1E29
; CrosshairLabelText: #FFFFFF
; SelectionBg: rgba(41, 98, 255, 0.18)

; Candles & Series (optional overrides)
; CandleUpBody: #089981
; CandleDownBody: #F23645
; CandleUpWick: #089981
; CandleDownWick: #F23645
; CandleUpBorder: #089981
; CandleDownBorder: #F23645
; CandleHollowUp: false
; CandleHollowDown: false
; VolumeUp: rgba(8, 153, 129, 0.45)
; VolumeDown: rgba(242, 54, 69, 0.45)
; LastPriceLine: #2962FF
; LastPriceGlow: false
; VolumeSpikeGlow: false

; Trading Overlays (optional overrides)
; PositionLongBg: rgba(8, 153, 129, 0.2)
; PositionShortBg: rgba(242, 54, 69, 0.2)
; OrderLimit: #2962FF
; OrderStop: #F59E0B
; TakeProfit: #089981
; StopLoss: #F23645
; AlertLine: #F59E0B

; Default Indicator Colors (optional overrides)
; MA1: #F59E0B
; MA2: #2962FF
; MA3: #A855F7
; MA4: #EC4899
; BollUpper: #2962FF
; BollMiddle: #F59E0B
; BollLower: #2962FF
; VWAP: #14B8A6

[Geometry]
RadiusSm: 5
RadiusMd: 8
RadiusLg: 12
BorderWidth: 1
GlassBlurPx: 18
; GlassOpacity: 0.74
; TopBarHeight: 46
; LeftBarWidth: 50
; RightRailWidth: 48
; PanelGap: 3
; CandleWidthRatio: 0.68
; BackgroundDim: 0.72
; BackgroundBlur: 0
; ChartBackgroundOpacity: 0.35
; ChartBackgroundFit: cover ; cover | contain | center | tile
; WatermarkOpacity: 0.08
; WatermarkPosition: center ; center | bottom-left | bottom-right | top-right
; GridPattern: lines ; lines | crosshair-matrix | dots
; SurfaceGrainOpacity: 0
; HazardStripe: false
; LabelTracking: 0

[Fonts]
; UiFont: "Inter", sans-serif
; MonoFont: "JetBrains Mono", monospace
; DisplayFont: "Inter", sans-serif
; UiFontSize: 13
; AxisFontSize: 11

[Cursor]
Enabled: false
Rotate: false
Expand: false
Trail: false
Scale: 1
Scope: app ; app | chart | off
; CrosshairCenterSize: 24
; CrosshairLockReticle: false

[Audio]
Enabled: true
MasterVolume: 0.75
UiVolume: 0.45
TradeVolume: 0.9
AlertVolume: 0.9
UseSynthFallback: true

[Animation]
Speed: normal ; off | fast | normal | slow
; ScaleOverride: 1.45
; EasingStyle: smooth ; smooth | mechanical

[Tactical]
; TacticalBanner: false
; CommsMoodReactive: false

[ShareCard]
; BgColor: #000000
; AccentColor: #2962FF
; TextPrimary: #FFFFFF
; TextSecondary: #8A93A5
; UpColor: #089981
; DownColor: #F23645
; BorderColor: #1A1E28
; FontFamily: "Inter", sans-serif
; WatermarkText: TRADIYA

[OrderflowPalettes]
; Format: pos:r,g,b,a; pos:r,g,b,a; ...
; Aurora: 0.0:10,12,24,0; 0.5:0,240,255,0.7; 1.0:255,255,255,0.98
; Bid: 0.0:4,34,24,0; 0.5:22,208,122,0.7; 1.0:220,255,236,0.97
; Ask: 0.0:40,14,6,0; 0.5:240,112,28,0.7; 1.0:255,236,180,0.97
; BarBid: 0.0:14,118,88,0.22; 1.0:134,255,208,0.98
; BarAsk: 0.0:148,38,48,0.22; 1.0:255,164,174,0.98
; Liquidation: 0.0:14,6,30,0; 0.5:198,76,108,0.74; 1.0:255,243,184,0.96
`;

const TEMPLATE_CUSTOM_CSS = `/* Custom CSS is automatically sanitized and scoped under [data-skin-active="true"].
 * Remote URLs, @import, @charset, javascript:, and expression() are stripped.
 * Local assets can be referenced with relative paths, e.g.:
 *   background-image: url("./textures/bg-app.png");
 */

.tv-btn.is-active {
  color: var(--tv-accent);
  background-color: var(--tv-accent-soft);
}
`;

const TEMPLATE_README = `Tradiya Skin Package (.tskin)
=============================

A .tskin file is a standard ZIP archive containing:
  - skin.ini       Core skin metadata, colors, geometry, fonts, cursor, audio, share card, palettes
  - layout.json    Optional classic or free-grid panel layout + floating HUD widgets
  - custom.css     Optional scoped CSS overrides (auto-sanitized under [data-skin-active="true"])

Replaceable Asset Paths (all optional; missing items fall back to BaseTheme):
  Textures (@2x.png -> .png -> @2x.webp -> .webp -> .jpg -> .svg):
    - textures/bg-app
    - textures/bg-chart
    - textures/bg-chart-watermark
    - textures/bg-trading-panel
    - textures/bg-share-card
    - textures/brand-logo
    - textures/btn-buy
    - textures/btn-sell
    - textures/mascot-neutral
    - textures/mascot-profit
    - textures/mascot-loss
    - textures/comms-idle
    - textures/comms-spike
    - textures/comms-alert
    - textures/comms-profit
    - textures/comms-loss

  Cursor & Reticle:
    - cursor/cursor
    - cursor/cursortrail
    - cursor/crosshair-center

  Icons (icons/<id>.svg|png):
    - icons/watchlist, icons/trading, icons/alerts, icons/dataWindow,
      icons/objects, icons/orderflow, icons/settings

  Fonts (.woff2 -> .ttf -> .otf):
    - fonts/ui, fonts/mono, fonts/display

  Audio (.wav -> .ogg -> .mp3 -> .webm):
    - audio/ui-click, audio/ui-hover, audio/ui-switch,
      audio/modal-open, audio/modal-close, audio/drawing-snap,
      audio/order-submit, audio/order-filled-buy, audio/order-filled-sell,
      audio/order-cancel, audio/order-rejected,
      audio/position-close-profit, audio/position-close-loss,
      audio/tp-hit, audio/sl-hit, audio/alert-trigger, audio/liquidation-alert

Free-Grid Widget Types (layout.json panels[].type):
  chart, order_entry, positions, watchlist, orderflow, data_window,
  alerts, objects, symbol_details, quick_trade_pad, pnl_ticker,
  clock_ping, custom_image, tactical_comms

Floating HUD Widget Types (layout.json hudWidgets[].type):
  pnl_ticker, quick_trade_pad, clock_ping, custom_image, tactical_comms

Available CSS Variables for custom.css:
  --tv-bg, --tv-surface, --tv-hover, --tv-gutter, --tv-border,
  --tv-text, --tv-text-sec, --tv-up, --tv-down, --tv-accent, --tv-accent-soft,
  --tv-glass-bg, --tv-glass-popover-bg, --tv-glass-border, --tv-modal-backdrop,
  --tv-scrollbar-thumb, --tv-radius-sm, --tv-radius-md, --tv-radius-lg,
  --tv-glass-blur, --tv-border-width, --tv-topbar-h, --tv-leftbar-w,
  --tv-rightrail-w, --tv-panel-gap, --tv-app-bg-url, --tv-app-bg-dim,
  --tv-app-bg-blur, --tv-btn-buy-bg, --tv-btn-sell-bg,
  --tv-panel-trading-bg-url, --tv-anim-scale,
  --tv-grain-opacity, --tv-label-tracking, --tv-ease-ui, --tv-hazard-stripe,
  --tv-font-ui, --tv-font-mono, --tv-font-display

Hotkeys:
  - Ctrl + Alt + Shift + S : Hot-reload active skin
  - Ctrl + Alt + E         : Toggle Free-Grid & Floating HUD drag-edit mode

To install: drag & drop the .tskin file onto Tradiya or import in Skin Studio.
`;

/**
 * Generate a starter `.tskin` ZIP template containing commented `skin.ini`,
 * `layout.json`, `custom.css`, and `README.txt`.
 */
export async function generateDefaultSkinTemplateBundle(): Promise<Uint8Array> {
  const files = new Map<string, Uint8Array>();
  files.set('skin.ini', textEncoder.encode(TEMPLATE_SKIN_INI));
  files.set(
    'layout.json',
    textEncoder.encode(`${JSON.stringify(DEFAULT_CLASSIC_LAYOUT, null, 2)}\n`),
  );
  files.set('custom.css', textEncoder.encode(TEMPLATE_CUSTOM_CSS));
  files.set('README.txt', textEncoder.encode(TEMPLATE_README));
  return createZipArchive(files);
}

/**
 * Serialize a `StoredSkinBundle` into `.tskin` ZIP bytes.
 */
export async function bundleToTskinBytes(
  bundle: StoredSkinBundle,
): Promise<Uint8Array> {
  const files = new Map<string, Uint8Array>();
  files.set('skin.ini', textEncoder.encode(bundle.skinIni));

  if (bundle.layoutJson !== undefined && bundle.layoutJson.trim().length > 0) {
    files.set('layout.json', textEncoder.encode(bundle.layoutJson));
  }
  if (bundle.customCss !== undefined && bundle.customCss.trim().length > 0) {
    files.set('custom.css', textEncoder.encode(bundle.customCss));
  }

  for (const asset of bundle.assets) {
    const cleanPath = asset.path.replace(/\\/g, '/').replace(/^(\.\/|\/)+/, '');
    if (!cleanPath) continue;
    files.set(cleanPath, base64ToBytes(asset.base64));
  }

  return createZipArchive(files);
}

/**
 * Deserialize `.tskin` ZIP bytes into a `StoredSkinBundle`.
 */
export async function tskinBytesToBundle(
  bytes: Uint8Array,
  id: string,
  folderName?: string,
): Promise<StoredSkinBundle> {
  const entries = await unzipArchive(bytes);
  let skinIni = '';
  let layoutJson: string | undefined;
  let customCss: string | undefined;
  const assets: StoredSkinAsset[] = [];

  for (const [path, data] of entries.entries()) {
    const lower = path.toLowerCase();
    if (lower === 'skin.ini') {
      skinIni = textDecoder.decode(data);
    } else if (lower === 'layout.json') {
      layoutJson = textDecoder.decode(data);
    } else if (lower === 'custom.css') {
      customCss = textDecoder.decode(data);
    } else if (lower === 'readme.txt' || lower === 'readme.md') {
      // Informational file inside package; skip storing as media asset
      continue;
    } else {
      assets.push({
        path,
        mimeType: guessMimeType(path),
        base64: bytesToBase64(data),
      });
    }
  }

  if (!skinIni.trim()) {
    skinIni = `[General]\nId: ${id}\nName: ${folderName ?? id}\nAuthor: Unknown\nVersion: 1.0.0\nBaseTheme: pure-black\n`;
  }

  const bundle: StoredSkinBundle = {
    id,
    source: 'indexeddb',
    updatedAt: Date.now(),
    skinIni,
    assets,
  };
  if (folderName !== undefined) {
    bundle.folderName = folderName;
  }
  if (layoutJson !== undefined) {
    bundle.layoutJson = layoutJson;
  }
  if (customCss !== undefined) {
    bundle.customCss = customCss;
  }
  return bundle;
}
