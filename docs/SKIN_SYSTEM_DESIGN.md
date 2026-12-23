# Tradiya Custom Skin & Free-Grid Trading Canvas Design

Tradiya's skinning system brings **osu! stable's** iconic philosophy—folder-is-a-skin, name-to-override, fallback cascade, `@2x` DPI assets, instant hot-reload, and single-file ZIP distribution (`.tskin`)—together with **Option B: a Free-Grid Drag-and-Drop Custom Trading Canvas & Floating HUD Editor**.

## 1. Directory & `.tskin` Package Layout

A `.tskin` file is a standard ZIP archive (optionally with a single top-level wrapper folder, which is stripped automatically on import). On Tauri 2 desktop, skins live natively inside `<appDataDir>/Skins/<SkinName>/`.

```text
Skins/MySkin/
├── skin.ini                  # Metadata, colors, geometry, fonts, cursor, audio, share card, orderflow LUT stops
├── layout.json               # Classic / Free-Grid panel layout, chrome toggles, floating HUD widgets
├── custom.css                # Optional CSS escape hatch (sanitized & scoped under [data-skin-active="true"])
├── fonts/
│   ├── ui.woff2              # Custom UI font (.woff2 / .ttf / .otf)
│   ├── mono.woff2            # Custom numeric/price monospace font
│   └── display.woff2         # Custom PnL / headline display font
├── textures/
│   ├── bg-app@2x.png         # Global app background (controlled by BackgroundDim / BackgroundBlur)
│   ├── bg-chart@2x.png       # Main chart canvas background (fit: cover | contain | center | tile)
│   ├── bg-chart-watermark.png# Custom chart watermark image
│   ├── bg-trading-panel.png  # Right trading panel background texture
│   ├── bg-share-card@2x.png  # Position share card background
│   ├── brand-logo@2x.png     # TopBar brand logo override
│   ├── btn-buy.png           # Buy / Long button texture
│   ├── btn-sell.png          # Sell / Short button texture
│   ├── mascot-neutral.png    # Floating HUD / Custom Image widget default state
│   ├── mascot-profit.png     # Shown automatically when unrealized PnL > 0
│   └── mascot-loss.png       # Shown automatically when unrealized PnL < 0
├── cursor/
│   ├── cursor@2x.png         # Custom pointer cursor
│   ├── cursortrail@2x.png    # Smooth fading pointer trail sprite
│   └── crosshair-center.png  # Custom chart crosshair center reticle
├── icons/
│   └── <icon-id>.svg|png     # Override toolbar / rail icons by logical ID
└── audio/
    ├── ui-click.wav
    ├── ui-hover.wav
    ├── ui-switch.wav
    ├── modal-open.wav
    ├── modal-close.wav
    ├── drawing-snap.wav
    ├── order-submit.wav
    ├── order-filled-buy.wav
    ├── order-filled-sell.wav
    ├── order-cancel.wav
    ├── order-rejected.wav
    ├── position-close-profit.wav
    ├── position-close-loss.wav
    ├── tp-hit.wav
    ├── sl-hit.wav
    ├── alert-trigger.wav
    └── liquidation-alert.wav
```

## 2. Fallback Cascade & `@2x` Resolution

- Any missing key, texture, font, icon, or audio file automatically falls back to the skin's declared `BaseTheme` (`pure-black`, `dark`, or `light`).
- Image lookup order: `@2x.png` → `.png` → `@2x.webp` → `.webp` → `.jpg` → `.svg`.
- Audio lookup order: `.wav` → `.ogg` → `.mp3` → `.webm`.
- Font lookup order: `.woff2` → `.ttf` → `.otf`.
- Animated frames follow osu! numbering: `<key>-0.png`, `<key>-1.png`, ...
- Supplying a 1×1 transparent PNG intentionally hides that visual element.

## 3. `skin.ini` Sections

Supports osu!-style `[Section]` headers, both `Key: Value` and `Key = Value` syntax, and `#` / `;` / `//` comments:

- `[General]`: `Name`, `Author`, `Version`, `Description`, `BaseTheme`, `WatermarkText`
- `[Colors]`: All UI chrome tokens (`Bg`, `Surface`, `Hover`, `Gutter`, `Border`, `TextPrimary`, `TextSecondary`, `Accent`, `AccentSoft`, `GlassBg`, `GlassPopoverBg`, `GlassBorder`, `ModalBackdrop`, `ScrollbarThumb`, `UpColor`, `DownColor`, `Grid`, `Crosshair`, `CrosshairLabelBg`, `CrosshairLabelText`, `SelectionBg`), candle tokens (`CandleUpBody`, `CandleDownBody`, `CandleUpWick`, `CandleDownWick`, `CandleUpBorder`, `CandleDownBorder`, `VolumeUp`, `VolumeDown`, `LastPriceLine`), trading overlay tokens (`PositionLongBg`, `PositionShortBg`, `OrderLimit`, `OrderStop`, `TakeProfit`, `StopLoss`, `AlertLine`), and default indicator colors (`MA1`–`MA4`, `BollUpper`, `BollMiddle`, `BollLower`, `VWAP`).
- `[Geometry]`: `RadiusSm`, `RadiusMd`, `RadiusLg`, `BorderWidth`, `GlassBlurPx`, `GlassOpacity`, `TopBarHeight`, `LeftBarWidth`, `RightRailWidth`, `PanelGap`, `CandleWidthRatio`, `BackgroundDim`, `BackgroundBlur`, `ChartBackgroundOpacity`, `ChartBackgroundFit`, `WatermarkOpacity`.
- `[Fonts]`: `UiFont`, `MonoFont`, `DisplayFont`, `UiFontSize`, `AxisFontSize`.
- `[Cursor]`: `Enabled`, `Rotate`, `Expand`, `Trail`, `Scale`, `Scope` (`app` | `chart` | `off`), `CrosshairCenterSize`.
- `[Audio]`: `Enabled`, `MasterVolume`, `UiVolume`, `TradeVolume`, `AlertVolume`, `UseSynthFallback`.
- `[Animation]`: `Speed` (`off` | `fast` | `normal` | `slow`), `ScaleOverride`.
- `[ShareCard]`: `BgColor`, `AccentColor`, `TextPrimary`, `TextSecondary`, `UpColor`, `DownColor`, `BorderColor`, `FontFamily`, `WatermarkText`.
- `[OrderflowPalettes]`: Comma/semicolon RGBA gradient stops (`pos:r,g,b,a; ...`) for `Aurora`, `Bid`, `Ask`, `BarBid`, `BarAsk`, and `Liquidation`.

## 4. `layout.json` Free-Grid & Floating HUD Schema

- `mode`: `'classic' | 'free-grid'`
- `chrome`: visibility & docking (`showTopBar`, `showLeftDrawingBar`, `leftBarSide`, `showRightRail`, `showBottomStrip`, `showFavoritesBar`, `compactMode`).
- `grid`: `{ columns, rowHeight, gap }` (default 24-column responsive snapping canvas).
- `panels`: array of `FreeGridPanelItem` (`chart`, `order_entry`, `positions`, `watchlist`, `orderflow`, `data_window`, `alerts`, `objects`, `symbol_details`, `quick_trade_pad`, `pnl_ticker`, `clock_ping`, `custom_image`).
- `hudWidgets`: array of viewport-anchored `FloatingHudWidget` overlays (`top-left`, `top-right`, `bottom-left`, `bottom-right`), available in both `classic` and `free-grid` modes.

## 5. Security Rules (Zero-JS Sandbox)

- Community skins never execute JavaScript.
- `custom.css` is automatically sanitized to strip `@import`, `@charset`, `expression(...)`, `javascript:`, remote `url(http/https///...)`, and `data:text/html`.
- Relative `url(...)` references are rewritten to local `blob:` URLs resolved from the skin bundle.
- All rules are scoped under `[data-skin-active="true"]`.
- ZIP extraction and Tauri disk commands reject path traversal (`../`, leading `/`, Windows backslashes outside relative roots).

## 6. Precision Instrument Extensions

Tradiya supports restrained industrial/editorial styling primitives in `skin.ini` and the Skin Studio without requiring heavy wallpaper textures:

- **Engineering Grid (`[Geometry] GridPattern`)**: `lines` (default), `crosshair-matrix` (`+` markers at grid intersections), or `dots`.
- **Micro-Texture Grain (`[Geometry] SurfaceGrainOpacity`)**: Procedural cached 128×128 monochrome noise tile blended subtly (`overlay`) over the workspace for anodized metal or matte newsprint feel.
- **Architectural Watermark (`[General] WatermarkText`, `[Geometry] WatermarkPosition`)**: Supports `{SYMBOL}` and `{INTERVAL}` tokens positioned at `center`, `bottom-left`, `bottom-right`, or `top-right`.
- **Edge Caution Accent (`[Geometry] HazardStripe`)**: Adds a subtle 3px diagonal blueprint stripe along the outer edge of the drawing bar.
- **Editorial Hollow Candles (`[Colors] CandleHollowUp`, `CandleHollowDown`)**: Renders hollow candles filled with `bg` before stroking the crisp border so dots/crosses never bleed through.
- **Optical Glow & Scan Highlights (`[Colors] LastPriceGlow`, `VolumeSpikeGlow`)**: Adds a calibrated translucent halo + right-edge anchor tick to the live price line, and highlights high-volume `VOL` spikes (`> 2.2x` visible mean) with a crisp accent top cap.
- **Target-Lock Reticle (`[Cursor] CrosshairLockReticle`)**: Renders crisp corner brackets (`┌ ┐ └ ┘`) at the crosshair intersection while keeping the OS pointer crisp and native.
- **Mechanical Easing (`[Animation] EasingStyle`)**: `smooth` or `mechanical` (tighter detent timing curve + label letter-spacing via `[Geometry] LabelTracking`).
- **Edge Emotional Telemetry (`[Tactical]`, `tactical_comms` widget)**:
  - `TacticalBanner`: Non-blocking cockpit telemetry banner sliding beneath the top bar on alerts and order fills.
  - `CommsMoodReactive`: Compact `tactical_comms` corner HUD / Free-Grid widget featuring a monochrome line-art operator portrait (or custom `textures/comms-idle|spike|alert|profit|loss` sprites) that reacts to volatility spikes, price alerts, and PnL.

Built-in presets include `default-dark`, `default-light`, `tactical-instrument` (暗黑机能仪), and `swiss-editorial` (瑞士画册).

## 7. Hotkeys

- `Ctrl + Alt + Shift + S`: Instant hot-reload of the active skin without dropping WebSocket connections or resetting chart viewport state.
- `Ctrl + Alt + E`: Toggle Free-Grid & Floating HUD drag-and-drop edit mode.
