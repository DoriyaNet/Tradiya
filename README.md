<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/assets/banner-dark.svg" />
    <img src="docs/assets/banner-light.svg" alt="Tradiya" width="100%" />
  </picture>
</p>

<h1 align="center">Tradiya</h1>

<p align="center">
  A high-contrast Web &amp; Desktop financial charting terminal powered by a zero-dependency Canvas 2D / WebGL2 engine.
</p>

<p align="center">
  <strong>English</strong> ·
  <a href="README_zh.md">简体中文</a> ·
  <a href="docs/ARCHITECTURE.md">Architecture</a> ·
  <a href="docs/ORDERFLOW_INTEGRATION_PLAN.md">Orderflow Plan</a> ·
  <a href="https://github.com/DoriyaNet/Tradiya/releases">Releases</a> ·
  <a href="https://github.com/DoriyaNet/Tradiya/issues/new">Report an issue</a>
</p>

<p align="center">
  <a href="https://github.com/DoriyaNet/Tradiya/releases">
    <img src="https://img.shields.io/badge/version-v0.2.0-2962FF?style=for-the-badge" alt="Version v0.2.0" height="28" />
  </a>
  <a href="https://github.com/DoriyaNet/Tradiya/stargazers">
    <img src="https://img.shields.io/github/stars/DoriyaNet/Tradiya?style=for-the-badge&amp;color=089981" alt="GitHub stars" height="28" />
  </a>
  <a href="https://github.com/DoriyaNet/Tradiya/issues">
    <img src="https://img.shields.io/github/issues/DoriyaNet/Tradiya?style=for-the-badge&amp;color=F23645" alt="Open issues" height="28" />
  </a>
</p>

<p align="center">
  <img src="https://img.shields.io/badge/TypeScript-5.x-3178C6?style=for-the-badge&amp;logo=typescript&amp;logoColor=white" alt="TypeScript" height="28" />
  <img src="https://img.shields.io/badge/React-19-149ECA?style=for-the-badge&amp;logo=react&amp;logoColor=white" alt="React 19" height="28" />
  <img src="https://img.shields.io/badge/Tauri-2-FFC131?style=for-the-badge&amp;logo=tauri&amp;logoColor=black" alt="Tauri 2" height="28" />
  <img src="https://img.shields.io/badge/Cloudflare-Workers-F38020?style=for-the-badge&amp;logo=cloudflareworkers&amp;logoColor=white" alt="Cloudflare Workers" height="28" />
</p>

Tradiya brings high-performance charting, orderflow liquidity overlays, technical
drawing, Pine-Lite scripting, historical replay, and paper trading into one
workspace for the web and desktop (Tauri 2). Every candlestick, heatmap cell,
indicator plot, and drawing tool is rendered directly by a hand-written
TypeScript engine with zero third-party charting libraries.

## Features

- **Zero-dependency chart engine.** Hand-written TypeScript layered Canvas 2D &amp; WebGL2 engine (`@tradiya/chart-engine`) with 6 chart styles (Candles, Hollow, Bars, Line, Area, Heikin Ashi), 4 price scale modes (Normal, Logarithmic, Percentage, Indexed to 100), and 10 timeframes (`1m`–`1w`).
- **Orderflow &amp; liquidity overlays.** Multi-exchange orderbook depth aggregation, 2D orderbook heatmap (including Aurora/Smooth palettes), orderbook walls, liquidation heatmap, liquidation profile map, and real-time liquidation events across Binance, OKX, Bybit, Bitget, Gate, and Hyperliquid.
- **Multi-asset &amp; multi-source datafeeds.** Offline 50k-bar deterministic mock feed with live ticks plus public Binance and OKX REST/WebSocket feeds covering crypto spot/perps, stocks, metals, commodities, indices, and forex.
- **50+ drawing tools.** Six tool groups (Trend Lines &amp; Channels, Gann &amp; Fibonacci, Geometric Shapes &amp; Brush, Annotations, Harmonic &amp; Elliott Patterns, Forecast &amp; Measurement) with magnet snapping, undo/redo, lock/visibility controls, and a favorites bar.
- **Built-in indicators &amp; Pine-Lite scripting.** 12 built-in indicators (`MA`, `EMA`, `WMA`, `BOLL`, `VWAP`, `SAR`, `VOL`, `MACD`, `RSI`, `KDJ`, `ATR`, `OBV`) alongside a Web Worker-sandboxed Pine-Lite script engine (`ta.*` library, lexer, parser, AST evaluator).
- **Multi-chart workspace.** Up to 6 synced panes (`1`, `1×2`, `2×1`, `1+2`, `2×2`, `3×2`) with cross-pane crosshair, symbol, interval, and time-range synchronization, layout JSON export/import, and chart snapshots.
- **Bar replay, alerts &amp; paper trading.** Historical bar replay (`ReplayDatafeedProxy`), price and condition alerts with native desktop notifications, and a local USDT paper trading matching engine &amp; ledger.
- **High-contrast themes &amp; desktop shell.** Near-black, pure-black, and pure-white themes, bundled typography (`Inter`, `JetBrains Mono`, `LXGW WenKai Screen`), bilingual UI (English / 简体中文), and a frameless Tauri 2 desktop app with Rust HTTP proxy support.

Tradiya runs standalone with built-in mock and public exchange feeds. Live
multi-exchange orderflow overlays can connect to any self-hosted server
implementing `API_CONTRACT_V1`.

## Get started

1. Clone the repository and install dependencies (`Node.js >= 20`, `pnpm >= 9`):

   ```sh
   git clone https://github.com/DoriyaNet/Tradiya.git
   cd Tradiya
   pnpm install
   ```

2. Start the web terminal:

   ```sh
   pnpm dev
   ```

   Open `http://localhost:5173`. By default, the offline 50k-bar mock feed and
   mock orderflow overlays work immediately with no API keys or backend required.

3. Launch the native desktop app (requires the [Rust toolchain](https://rustup.rs/)):

   ```sh
   pnpm desktop:dev
   ```

## Deployment

### Cloudflare Workers (Static Assets — recommended / default Git integration)

A root [`wrangler.jsonc`](wrangler.jsonc) is preconfigured to serve the built
Vite SPA from `./apps/web/dist` with `single-page-application` routing.

In the Cloudflare dashboard (**Workers &amp; Pages → Build configuration**):

- **Build command:** `pnpm run build`
- **Deploy command:** `npx wrangler deploy`

Or deploy manually from your terminal:

```sh
pnpm run build
npx wrangler deploy
```

### Cloudflare Pages

If you are deploying to a standalone Cloudflare Pages project instead of Workers:

- **Build command:** `pnpm run build`
- **Build output directory:** `apps/web/dist`

## Architecture

Tradiya is organized as a `pnpm` monorepo. See
[ARCHITECTURE.md](docs/ARCHITECTURE.md) and
[ORDERFLOW_INTEGRATION_PLAN.md](docs/ORDERFLOW_INTEGRATION_PLAN.md) for visual
tokens, rendering design, and the orderflow API contract.

| Package | Path | Description |
| --- | --- | --- |
| `@tradiya/web` | `apps/web` | React 19 + Tailwind CSS v4 + Zustand trading workspace |
| `@tradiya/desktop` | `apps/desktop` | Frameless Tauri 2 desktop shell with Rust HTTP proxy &amp; notifications |
| `@tradiya/shared` | `packages/shared` | Shared TypeScript types, theme tokens, and orderflow contracts |
| `@tradiya/chart-engine` | `packages/chart-engine` | Zero-dependency Canvas 2D / WebGL2 engine, indicators, drawings &amp; overlays |
| `@tradiya/datafeed` | `packages/datafeed` | Mock, Binance, OKX, Hybrid, Replay &amp; orderflow data providers |
| `@tradiya/storage` | `packages/storage` | `IndexedDBStorage` adapter with `MemoryStorage` fallback |
| `@tradiya/script-engine` | `packages/script-engine` | Pine-Lite lexer, parser, AST evaluator, `ta.*` library &amp; Worker sandbox |
| `@tradiya/alert-engine` | `packages/alert-engine` | Price and condition alert evaluation engine |
| `@tradiya/paper-trading` | `packages/paper-trading` | Local USDT paper trading matching engine &amp; ledger |

## Development

Prerequisites:

- **Node.js** `>= 20.0.0`
- **pnpm** `>= 9.0.0`
- **Rust &amp; Tauri 2 prerequisites** (only required for `@tradiya/desktop`)

Common workspace commands:

```sh
pnpm install         # Install workspace dependencies
pnpm dev             # Start @tradiya/web dev server (port 5173)
pnpm typecheck       # Type-check all packages
pnpm test            # Run Vitest suites across all packages
pnpm build           # Build all packages and apps/web/dist
pnpm desktop:dev     # Run Tauri 2 desktop app in dev mode
pnpm desktop:build   # Bundle native desktop installers
pnpm clean           # Remove build artifacts
```

## Contributing

Bug reports, translations, documentation improvements, and pull requests are
welcome. Please search existing issues before opening a new one on
[GitHub Issues](https://github.com/DoriyaNet/Tradiya/issues), and include steps
to reproduce along with relevant logs or screenshots.

Before submitting a pull request, run:

```sh
pnpm typecheck
pnpm test
pnpm build
```

## Acknowledgements

Tradiya is built with the help of the open-source ecosystem, including:

- [React](https://react.dev/), [TypeScript](https://www.typescriptlang.org/),
  [Vite](https://vite.dev/), and [Tailwind CSS](https://tailwindcss.com/) for the
  frontend stack.
- [Zustand](https://zustand-demo.pmnd.rs/) for lightweight workspace state
  management.
- [Tauri](https://tauri.app/) and [Rust](https://www.rust-lang.org/) for the
  cross-platform desktop shell.
- [Inter](https://rsms.me/inter/), [JetBrains Mono](https://www.jetbrains.com/lp/mono/),
  and [LXGW WenKai](https://github.com/lxgw/LxgwWenKai) for bundled typography.

## Contributors

<a href="https://github.com/DoriyaNet/Tradiya/graphs/contributors">
  <img src="https://contrib.rocks/image?repo=DoriyaNet/Tradiya" alt="Tradiya contributors" />
</a>
