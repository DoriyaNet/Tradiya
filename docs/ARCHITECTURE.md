# Tradiya Architecture & Visual Tokens

## Overview
Tradiya is a Web + Tauri 2 Desktop charting platform built around a 100% hand-written TypeScript + Canvas 2D layered charting engine (`@tradiya/chart-engine`) with zero third-party charting or canvas libraries.

## Workspace Packages
- `@tradiya/shared`: Cross-package TypeScript contracts, theme tokens, and interfaces.
- `@tradiya/chart-engine`: Zero-framework Canvas 2D layered chart engine (`ColumnarBarStore`, `TimeScale`, `PriceScale`, `PaneManager`, `DrawingManager`, `IndicatorEngine`, `TradingOverlay`, `InteractionController`).
- `@tradiya/datafeed`: `MockDatafeed` (50k deterministic bars + 250ms live ticks), `BinanceDatafeed`, `OkxDatafeed`, `HybridDatafeed`, `ReplayDatafeedProxy`.
- `@tradiya/storage`: `IndexedDBStorage` + `MemoryStorage` fallback.
- `@tradiya/script-engine`: Pine-Lite lexer, recursive-descent parser, AST, series evaluator, `ta.*` library, Web Worker sandbox.
- `@tradiya/alert-engine`: Price & condition alert evaluation engine.
- `@tradiya/paper-trading`: Local USDT paper trading matching engine & ledger.
- `@tradiya/web`: High-contrast TradingView-style React + Tailwind CSS workspace.
- `@tradiya/desktop`: Tauri 2 desktop shell with Rust HTTP proxy & native notifications.

## Visual Contrast Tokens
- **Near-Black (`dark`)**: Canvas/Surface `#060709`, Elevated `#0B0D12`, Hover `#131720`, Gutter `#0F1218`, Border `#1D222D`, Text `#F4F6FA` / `#8A93A5`.
- **Pure-Black (`pure-black`)**: Canvas/Surface `#000000`, Elevated `#07080B`, Hover `#11141B`, Gutter `#0A0C10`, Border `#1A1E28`, Text `#FFFFFF` / `#8A93A5`.
- **Pure-White (`light`)**: Canvas/Surface `#FFFFFF`, Elevated `#FFFFFF`, Hover `#F5F6F8`, Gutter `#EBECEF`, Border `#E5E7EB`, Text `#0B0D11` / `#5E6675`.
- **Trading Semantics**: Up `#089981`, Down `#F23645`, Accent `#2962FF`.
