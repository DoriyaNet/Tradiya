<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/assets/banner-dark.svg" />
    <img src="docs/assets/banner-light.svg" alt="Tradiya" width="100%" />
  </picture>
</p>

<h1 align="center">Tradiya</h1>

<p align="center">
  基于零依赖 Canvas 2D / WebGL2 引擎打造的高对比度 Web 与桌面端金融图表终端。
</p>

<p align="center">
  <a href="README.md">English</a> ·
  <strong>简体中文</strong> ·
  <a href="docs/ARCHITECTURE.md">架构文档</a> ·
  <a href="docs/ORDERFLOW_INTEGRATION_PLAN.md">订单流集成规划</a> ·
  <a href="https://github.com/DoriyaNet/Tradiya/releases">版本发布</a> ·
  <a href="https://github.com/DoriyaNet/Tradiya/issues/new">提交 Issue</a>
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

Tradiya 将高性能 K 线图表、订单流与流动性热力图、专业画线工具、Pine-Lite 脚本引擎、历史回放与模拟交易整合进同一个 Web 与桌面端（Tauri 2）工作台。所有 K 线、热力图色块、技术指标与画线对象均由纯手写 TypeScript 图表引擎直接渲染，零第三方图表库依赖。

## 核心特性

- **零依赖图表引擎。** 纯手写 TypeScript 分层 Canvas 2D 与 WebGL2 引擎（`@tradiya/chart-engine`），支持 6 种 K 线样式（K 线图、空心 K 线、美国线、折线图、面积图、平均 K 线）、4 种价格坐标模式（常规、对数、百分比、基准 100）及 10 个时间周期（`1m`–`1w`）。
- **订单流与流动性叠加层。** 支持 Binance、OKX、Bybit、Bitget、Gate、Hyperliquid 的多所订单簿聚合深度、2D 订单簿热力图（含 Aurora / Smooth 配色）、挂单墙、清算热力图、清算分布地图与实时爆仓事件。
- **多资产与多数据源接入。** 内置 50k 根确定性离线模拟 K 线与实时 Tick，同时支持 Binance 与 OKX 公开 REST/WebSocket 行情，覆盖加密现货/永续、股票、贵金属、大宗商品、指数与外汇。
- **50+ 专业画线工具。** 涵盖趋势线与通道、江恩与斐波那契、几何图形与画笔、文本注释、形态与波浪、预测与测量 6 大分组，支持磁吸、撤销/重做、锁定/显隐控制与常用工具收藏栏。
- **内置指标与 Pine-Lite 脚本。** 内置 12 项常用技术指标（`MA`、`EMA`、`WMA`、`BOLL`、`VWAP`、`SAR`、`VOL`、`MACD`、`RSI`、`KDJ`、`ATR`、`OBV`），并配备运行于 Web Worker 沙箱的 Pine-Lite 脚本引擎（词法/语法分析器、AST 求值器与 `ta.*` 函数库）。
- **多图分屏工作台。** 支持最多 6 屏布局（单图、`1×2`、`2×1`、`1+2`、`2×2`、`3×2`），提供十字光标、品种、周期、时间区间联动，以及布局 JSON 导入导出和图表截图。
- **历史回放、警报与模拟交易。** 支持历史 K 线回放（`ReplayDatafeedProxy`）、价格与条件警报（桌面端原生通知）以及本地 USDT 模拟撮合引擎与账本。
- **高对比度主题与桌面壳。** 提供近黑、纯黑、纯白配色，内置字体（`Inter`、`JetBrains Mono`、`霞鹜文楷屏幕阅读版`），支持中英双语切换，以及带 Rust HTTP 代理的无边框 Tauri 2 桌面客户端。

Tradiya 无需任何后端即可独立运行（内置模拟行情与公开交易所行情）。如需实时多所订单流叠加数据，可连接任何实现 `API_CONTRACT_V1` 契约的自建服务端。

## 快速开始

1. 克隆仓库并安装依赖（需 `Node.js >= 20`、`pnpm >= 9`）：

   ```sh
   git clone https://github.com/DoriyaNet/Tradiya.git
   cd Tradiya
   pnpm install
   ```

2. 启动 Web 终端：

   ```sh
   pnpm dev
   ```

   访问 `http://localhost:5173`。默认启用离线 50k 模拟行情与模拟订单流图层，开箱即用，无需配置 API Key 或后端服务。

3. 启动桌面客户端（需先安装 [Rust 工具链](https://rustup.rs/)）：

   ```sh
   pnpm desktop:dev
   ```

## 部署

### Cloudflare Workers（Static Assets — 推荐 / Git 集成默认模式）

仓库根目录已预置 [`wrangler.jsonc`](wrangler.jsonc)，会将构建后的 `./apps/web/dist` 静态产物以 `single-page-application` 模式部署至 Cloudflare Workers。

在 Cloudflare 控制台（**Workers &amp; Pages → 构建配置**）中设置：

- **Build command（构建命令）：** `pnpm run build`
- **Deploy command（部署命令）：** `npx wrangler deploy`

也可在本地终端手动构建并部署：

```sh
pnpm run build
npx wrangler deploy
```

### Cloudflare Pages

如果使用独立的 Cloudflare Pages 项目进行部署：

- **Build command（构建命令）：** `pnpm run build`
- **Build output directory（构建输出目录）：** `apps/web/dist`

## 架构与工作区

Tradiya 采用 `pnpm` Monorepo 结构。配色 Token、渲染架构与订单流接口契约详见 [ARCHITECTURE.md](docs/ARCHITECTURE.md) 与 [ORDERFLOW_INTEGRATION_PLAN.md](docs/ORDERFLOW_INTEGRATION_PLAN.md)。

| 包名 | 路径 | 说明 |
| --- | --- | --- |
| `@tradiya/web` | `apps/web` | React 19 + Tailwind CSS v4 + Zustand 前端工作台 |
| `@tradiya/desktop` | `apps/desktop` | 无边框 Tauri 2 桌面客户端（含 Rust HTTP 代理与原生通知） |
| `@tradiya/shared` | `packages/shared` | 跨包 TypeScript 类型、主题 Token 与订单流数据契约 |
| `@tradiya/chart-engine` | `packages/chart-engine` | 零依赖 Canvas 2D / WebGL2 图表引擎、指标、画线与热力图叠加层 |
| `@tradiya/datafeed` | `packages/datafeed` | Mock、Binance、OKX、Hybrid、回放代理与订单流数据源 |
| `@tradiya/storage` | `packages/storage` | `IndexedDBStorage` 存储适配器及 `MemoryStorage` 回退 |
| `@tradiya/script-engine` | `packages/script-engine` | Pine-Lite 词法/语法分析器、AST 求值器、`ta.*` 与 Worker 沙箱 |
| `@tradiya/alert-engine` | `packages/alert-engine` | 价格与条件警报评估引擎 |
| `@tradiya/paper-trading` | `packages/paper-trading` | 本地 USDT 模拟交易撮合引擎与账本 |

## 本地开发

环境要求：

- **Node.js** `>= 20.0.0`
- **pnpm** `>= 9.0.0`
- **Rust 与 Tauri 2 依赖环境**（仅编译 `@tradiya/desktop` 时需要）

常用命令：

```sh
pnpm install         # 安装工作区依赖
pnpm dev             # 启动 @tradiya/web 开发服务器（端口 5173）
pnpm typecheck       # 全包 TypeScript 类型检查
pnpm test            # 运行全部包的 Vitest 单元测试
pnpm build           # 构建所有包及 apps/web/dist
pnpm desktop:dev     # 开发模式启动 Tauri 2 桌面端
pnpm desktop:build   # 打包原生桌面安装包
pnpm clean           # 清理构建产物
```

## 参与贡献

欢迎提交 Bug 反馈、翻译、文档改进和 Pull Request。提交前请先在 [GitHub Issues](https://github.com/DoriyaNet/Tradiya/issues) 搜索是否已有相关问题，并在新 Issue 中附上复现步骤、日志或截图。

提交 PR 前请先在本地确认以下命令全部通过：

```sh
pnpm typecheck
pnpm test
pnpm build
```

## 致谢

Tradiya 基于以下开源项目与工具构建：

- [React](https://react.dev/)、[TypeScript](https://www.typescriptlang.org/)、[Vite](https://vite.dev/) 与 [Tailwind CSS](https://tailwindcss.com/) 提供前端技术栈。
- [Zustand](https://zustand-demo.pmnd.rs/) 提供轻量级工作台状态管理。
- [Tauri](https://tauri.app/) 与 [Rust](https://www.rust-lang.org/) 提供跨平台桌面壳。
- [Inter](https://rsms.me/inter/)、[JetBrains Mono](https://www.jetbrains.com/lp/mono/) 与 [霞鹜文楷](https://github.com/lxgw/LxgwWenKai) 提供内置排版字体。

## 贡献者

<a href="https://github.com/DoriyaNet/Tradiya/graphs/contributors">
  <img src="https://contrib.rocks/image?repo=DoriyaNet/Tradiya" alt="Tradiya contributors" />
</a>
