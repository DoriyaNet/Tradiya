import { useEffect, useState } from 'react';
import type {
  CandleColorScheme,
  ChartAppearanceSettings,
  DataSourceKind,
  Locale,
  PriceAxisSide,
  RenderMetrics,
  RendererBackendKind,
  ThemeMode,
} from '@tradiya/shared';
import { t } from '../i18n/translations';
import { IconClose } from './Icons';

export interface ChartSettingsModalProps {
  open: boolean;
  theme: ThemeMode;
  appearance: ChartAppearanceSettings;
  dataSource: DataSourceKind;
  metrics: RenderMetrics | null;
  onThemeChange: (theme: ThemeMode) => void;
  onAppearanceChange: (patch: Partial<ChartAppearanceSettings>) => void;
  onDataSourceChange: (source: DataSourceKind) => void;
  onRun50kBenchmark: () => void;
  onClose: () => void;
}

type SettingsTab = 'appearance' | 'engine' | 'network';

export function ChartSettingsModal({
  open,
  theme,
  appearance,
  dataSource,
  metrics,
  onThemeChange,
  onAppearanceChange,
  onDataSourceChange,
  onRun50kBenchmark,
  onClose,
}: ChartSettingsModalProps) {
  const [tab, setTab] = useState<SettingsTab>('appearance');
  const locale: Locale = appearance.locale ?? 'zh-CN';
  const isZh = locale === 'zh-CN';

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  const estimatedFps =
    metrics && metrics.avgFrameMs > 0
      ? Math.min(240, Math.round(1000 / metrics.avgFrameMs))
      : null;

  const themeOptions: Array<{
    mode: ThemeMode;
    label: string;
    swatch: string;
    desc: string;
  }> = [
    {
      mode: 'dark',
      label: isZh ? t(locale, 'topbar.theme.dark') : 'Near-Black',
      swatch: '#060709',
      desc: '#060709',
    },
    {
      mode: 'pure-black',
      label: isZh ? t(locale, 'topbar.theme.pure-black') : 'OLED Black',
      swatch: '#000000',
      desc: '#000000',
    },
    {
      mode: 'light',
      label: isZh ? t(locale, 'topbar.theme.light') : 'Pure White',
      swatch: '#FFFFFF',
      desc: '#FFFFFF',
    },
  ];

  const dataSources: Array<{
    kind: DataSourceKind;
    label: string;
    desc: string;
  }> = [
    {
      kind: 'mock',
      label: t(locale, 'topbar.sourceLabel.mock'),
      desc: isZh
        ? '确定性本地合成行情生成器（支持 50k 离线实时模拟）'
        : 'Deterministic local synthetic market generator',
    },
    {
      kind: 'binance',
      label: t(locale, 'topbar.sourceLabel.binance'),
      desc: isZh
        ? 'Binance 公开 K线 REST + WebSocket 实时行情'
        : 'Binance public klines REST + WebSocket',
    },
    {
      kind: 'okx',
      label: t(locale, 'topbar.sourceLabel.okx'),
      desc: isZh
        ? 'OKX 公开 K线 REST + WebSocket 实时行情'
        : 'OKX public candlesticks REST + WebSocket',
    },
  ];

  const axisSides: Array<{ side: PriceAxisSide; label: string }> = [
    { side: 'right', label: t(locale, 'settings.axisRight') },
    { side: 'left', label: t(locale, 'settings.axisLeft') },
    { side: 'none', label: t(locale, 'settings.axisNone') },
  ];

  const visibilityToggles: Array<{
    key:
      | 'showGrid'
      | 'showWatermark'
      | 'showCountdown'
      | 'showHighLowLabels'
      | 'showIndicatorAxisLabels';
    label: string;
  }> = [
    { key: 'showGrid', label: t(locale, 'settings.showGrid') },
    { key: 'showWatermark', label: t(locale, 'settings.showWatermark') },
    { key: 'showCountdown', label: t(locale, 'settings.showCountdown') },
    { key: 'showHighLowLabels', label: t(locale, 'settings.showHighLow') },
    { key: 'showIndicatorAxisLabels', label: t(locale, 'settings.showIndLabels') },
  ];

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center pt-12 bg-black/55"
      onMouseDown={onClose}
    >
      <div
        onMouseDown={(e) => e.stopPropagation()}
        className="tv-popover w-[680px] max-w-[95vw] overflow-hidden flex flex-col"
      >
        {/* Header */}
        <div
          className="h-12 px-5 flex items-center justify-between"
          style={{ borderBottom: '1px solid var(--tv-border)' }}
        >
          <span className="font-semibold text-[15px]">
            {t(locale, 'settings.title')}
          </span>
          <button
            type="button"
            onClick={onClose}
            className="tv-btn h-8 w-8 p-0"
            aria-label={t(locale, 'common.close')}
            title={t(locale, 'common.close')}
          >
            <IconClose size={15} />
          </button>
        </div>

        {/* Body split: Tabs sidebar + content */}
        <div className="flex min-h-[420px] max-h-[78vh]">
          <nav
            className="w-44 shrink-0 p-2.5 flex flex-col gap-1"
            style={{
              backgroundColor: 'var(--tv-bg)',
              borderRight: '1px solid var(--tv-border)',
            }}
          >
            {(
              [
                { id: 'appearance', label: t(locale, 'settings.tabAppearance') },
                { id: 'engine', label: t(locale, 'settings.tabEngine') },
                { id: 'network', label: t(locale, 'settings.tabNetwork') },
              ] as const
            ).map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => setTab(item.id)}
                className={`tv-btn justify-start px-3 w-full text-[13px] ${
                  tab === item.id ? 'is-active' : ''
                }`}
              >
                {item.label}
              </button>
            ))}
          </nav>

          <div className="flex-1 p-5 overflow-y-auto flex flex-col gap-5">
            {tab === 'appearance' && (
              <>
                {/* Language Switcher */}
                <div className="flex items-center justify-between gap-3">
                  <span
                    className="text-[12px] font-semibold uppercase tracking-wide"
                    style={{ color: 'var(--tv-text-sec)' }}
                  >
                    {t(locale, 'settings.language')}
                  </span>
                  <div className="flex items-center gap-1.5">
                    {(
                      [
                        { id: 'zh-CN' as Locale, label: '简体中文' },
                        { id: 'en-US' as Locale, label: 'English' },
                      ] as const
                    ).map((lang) => (
                      <button
                        key={lang.id}
                        type="button"
                        onClick={() => onAppearanceChange({ locale: lang.id })}
                        className={`tv-btn px-3.5 text-[13px] ${
                          locale === lang.id ? 'is-active' : ''
                        }`}
                        style={{ border: '1px solid var(--tv-border)' }}
                      >
                        {lang.label}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Theme */}
                <div className="flex flex-col gap-2.5">
                  <span
                    className="text-[12px] font-semibold uppercase tracking-wide"
                    style={{ color: 'var(--tv-text-sec)' }}
                  >
                    {t(locale, 'settings.theme')}
                  </span>
                  <div className="grid grid-cols-3 gap-2.5">
                    {themeOptions.map((opt) => {
                      const active = theme === opt.mode;
                      return (
                        <button
                          key={opt.mode}
                          type="button"
                          onClick={() => onThemeChange(opt.mode)}
                          className="p-3 rounded-md flex flex-col gap-1.5 text-left cursor-pointer transition-colors"
                          style={{
                            backgroundColor: active ? 'var(--tv-accent-soft)' : 'var(--tv-bg)',
                            border: active
                              ? '1px solid var(--tv-accent)'
                              : '1px solid var(--tv-border)',
                            color: 'var(--tv-text)',
                          }}
                        >
                          <div className="flex items-center gap-2">
                            <span
                              className="w-4 h-4 rounded-full shrink-0"
                              style={{
                                backgroundColor: opt.swatch,
                                border: '1px solid var(--tv-border)',
                              }}
                            />
                            <span className="text-[13.5px] font-semibold">{opt.label}</span>
                          </div>
                          <span className="text-[11.5px] tabular-nums" style={{ color: 'var(--tv-text-sec)' }}>
                            {opt.desc}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Candle Color Scheme */}
                <div className="flex flex-col gap-2.5">
                  <span
                    className="text-[12px] font-semibold uppercase tracking-wide"
                    style={{ color: 'var(--tv-text-sec)' }}
                  >
                    {t(locale, 'settings.candleScheme')}
                  </span>
                  <div className="grid grid-cols-2 gap-2.5">
                    {(
                      [
                        {
                          id: 'international' as CandleColorScheme,
                          label: isZh ? '国际标准' : 'International',
                          up: '#089981',
                          down: '#F23645',
                          desc: t(locale, 'settings.schemeIntl'),
                        },
                        {
                          id: 'asian' as CandleColorScheme,
                          label: isZh ? '亚洲 / A股习惯' : 'Asian',
                          up: '#F23645',
                          down: '#089981',
                          desc: t(locale, 'settings.schemeAsian'),
                        },
                      ] as const
                    ).map((scheme) => {
                      const active = appearance.candleColorScheme === scheme.id;
                      return (
                        <button
                          key={scheme.id}
                          type="button"
                          onClick={() =>
                            onAppearanceChange({ candleColorScheme: scheme.id })
                          }
                          className="p-3 rounded-md flex flex-col gap-1.5 text-left cursor-pointer"
                          style={{
                            backgroundColor: active ? 'var(--tv-accent-soft)' : 'var(--tv-bg)',
                            border: active
                              ? '1px solid var(--tv-accent)'
                              : '1px solid var(--tv-border)',
                            color: 'var(--tv-text)',
                          }}
                        >
                          <div className="flex items-center justify-between">
                            <span className="text-[13.5px] font-semibold">{scheme.label}</span>
                            <span className="flex items-center gap-1">
                              <span
                                className="w-3 h-4 rounded-[1px]"
                                style={{ backgroundColor: scheme.up }}
                              />
                              <span
                                className="w-3 h-4 rounded-[1px]"
                                style={{ backgroundColor: scheme.down }}
                              />
                            </span>
                          </div>
                          <span className="text-[12px]" style={{ color: 'var(--tv-text-sec)' }}>
                            {scheme.desc}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Price Axis Side */}
                <div className="flex items-center justify-between gap-3">
                  <span className="text-[13px]" style={{ color: 'var(--tv-text-sec)' }}>
                    {t(locale, 'settings.axisSide')}
                  </span>
                  <div className="flex items-center gap-1.5">
                    {axisSides.map((item) => (
                      <button
                        key={item.side}
                        type="button"
                        onClick={() => onAppearanceChange({ priceAxisSide: item.side })}
                        className={`tv-btn px-3.5 text-[13px] ${
                          appearance.priceAxisSide === item.side ? 'is-active' : ''
                        }`}
                        style={{ border: '1px solid var(--tv-border)' }}
                      >
                        {item.label}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Visibility Toggles */}
                <div
                  className="flex flex-col gap-3 pt-3.5"
                  style={{ borderTop: '1px solid var(--tv-border)' }}
                >
                  {visibilityToggles.map((item) => (
                    <label
                      key={item.key}
                      className="flex items-center justify-between cursor-pointer"
                    >
                      <span className="text-[13px]">{item.label}</span>
                      <input
                        type="checkbox"
                        checked={appearance[item.key]}
                        onChange={(e) =>
                          onAppearanceChange({ [item.key]: e.target.checked })
                        }
                        className="w-4 h-4 accent-[#2962FF] cursor-pointer"
                      />
                    </label>
                  ))}
                </div>
              </>
            )}

            {tab === 'engine' && (
              <>
                <div className="flex flex-col gap-2.5">
                  <span
                    className="text-[12px] font-semibold uppercase tracking-wide"
                    style={{ color: 'var(--tv-text-sec)' }}
                  >
                    {t(locale, 'settings.backend')}
                  </span>
                  <div className="grid grid-cols-2 gap-2.5">
                    {(
                      [
                        {
                          id: 'canvas2d' as RendererBackendKind,
                          label: t(locale, 'settings.backendC2D'),
                          desc: isZh
                            ? '纯 Canvas 2D 高分屏渲染管线'
                            : 'Pure Canvas 2D HiDPI pipeline',
                        },
                        {
                          id: 'webgl2' as RendererBackendKind,
                          label: t(locale, 'settings.backendGL2'),
                          desc: isZh
                            ? 'WebGL2 硬件加速 + 2D 文字叠加层'
                            : 'Hardware WebGL2 + 2D Text Overlay',
                        },
                      ] as const
                    ).map((be) => {
                      const active = appearance.rendererBackend === be.id;
                      return (
                        <button
                          key={be.id}
                          type="button"
                          onClick={() =>
                            onAppearanceChange({ rendererBackend: be.id })
                          }
                          className="p-3 rounded-md flex flex-col gap-1.5 text-left cursor-pointer"
                          style={{
                            backgroundColor: active ? 'var(--tv-accent-soft)' : 'var(--tv-bg)',
                            border: active
                              ? '1px solid var(--tv-accent)'
                              : '1px solid var(--tv-border)',
                            color: 'var(--tv-text)',
                          }}
                        >
                          <span className="text-[13.5px] font-semibold">{be.label}</span>
                          <span className="text-[12px]" style={{ color: 'var(--tv-text-sec)' }}>
                            {be.desc}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Live Telemetry Card */}
                <div
                  className="p-3.5 rounded-md flex flex-col gap-3"
                  style={{
                    backgroundColor: 'var(--tv-bg)',
                    border: '1px solid var(--tv-border)',
                  }}
                >
                  <div className="flex items-center justify-between">
                    <span
                      className="text-[12px] font-semibold uppercase tracking-wide"
                      style={{ color: 'var(--tv-text-sec)' }}
                    >
                      {t(locale, 'settings.telemetry')}
                    </span>
                    <span
                      className="text-[11.5px] px-2 py-0.5 rounded uppercase tabular-nums"
                      style={{
                        backgroundColor: 'var(--tv-accent-soft)',
                        color: 'var(--tv-accent)',
                      }}
                    >
                      {metrics?.backend ?? appearance.rendererBackend}
                    </span>
                  </div>

                  <div className="grid grid-cols-2 gap-3 text-[13px]">
                    <div className="flex items-center justify-between">
                      <span style={{ color: 'var(--tv-text-sec)' }}>
                        {t(locale, 'settings.lastFrame')}
                      </span>
                      <span className="tabular-nums font-semibold">
                        {metrics ? `${metrics.lastFrameMs.toFixed(2)} ms` : '--'}
                      </span>
                    </div>
                    <div className="flex items-center justify-between">
                      <span style={{ color: 'var(--tv-text-sec)' }}>
                        {t(locale, 'settings.avgFrame')}
                      </span>
                      <span className="tabular-nums font-semibold">
                        {metrics ? `${metrics.avgFrameMs.toFixed(2)} ms` : '--'}
                        {estimatedFps !== null ? ` (${estimatedFps} fps)` : ''}
                      </span>
                    </div>
                    <div className="flex items-center justify-between">
                      <span style={{ color: 'var(--tv-text-sec)' }}>
                        {t(locale, 'settings.totalBars')}
                      </span>
                      <span className="tabular-nums font-semibold">
                        {metrics ? metrics.barCount.toLocaleString() : '--'}
                      </span>
                    </div>
                    <div className="flex items-center justify-between">
                      <span style={{ color: 'var(--tv-text-sec)' }}>
                        {t(locale, 'settings.visibleBars')}
                      </span>
                      <span className="tabular-nums font-semibold">
                        {metrics ? metrics.visibleBars.toLocaleString() : '--'}
                      </span>
                    </div>
                  </div>
                </div>

                {/* 50k Benchmark Button */}
                <div className="flex flex-col gap-2">
                  <button
                    type="button"
                    onClick={onRun50kBenchmark}
                    className="tv-btn h-10 px-4 text-[13.5px] font-semibold text-white justify-center"
                    style={{ backgroundColor: 'var(--tv-accent)' }}
                  >
                    {t(locale, 'settings.run50k')}
                  </button>
                  <span className="text-[12px]" style={{ color: 'var(--tv-text-sec)' }}>
                    {isZh
                      ? '向列式 TypedArray 存储注入 50,000 根 OHLCV K线，压力测试平移、缩放与单帧渲染耗时。'
                      : 'Generates 50,000 OHLCV bars into the columnar TypedArray store to stress-test pan, zoom, and frame latency.'}
                  </span>
                </div>
              </>
            )}

            {tab === 'network' && (
              <>
                <div className="flex flex-col gap-2.5">
                  <span
                    className="text-[12px] font-semibold uppercase tracking-wide"
                    style={{ color: 'var(--tv-text-sec)' }}
                  >
                    {isZh ? '行情数据源' : 'Market Data Source'}
                  </span>
                  <div className="flex flex-col gap-2">
                    {dataSources.map((src) => {
                      const active = dataSource === src.kind;
                      return (
                        <button
                          key={src.kind}
                          type="button"
                          onClick={() => onDataSourceChange(src.kind)}
                          className="p-3 rounded-md flex items-center justify-between text-left cursor-pointer"
                          style={{
                            backgroundColor: active ? 'var(--tv-accent-soft)' : 'var(--tv-bg)',
                            border: active
                              ? '1px solid var(--tv-accent)'
                              : '1px solid var(--tv-border)',
                            color: 'var(--tv-text)',
                          }}
                        >
                          <div className="flex flex-col gap-0.5">
                            <span className="text-[13.5px] font-semibold">{src.label}</span>
                            <span className="text-[12px]" style={{ color: 'var(--tv-text-sec)' }}>
                              {src.desc}
                            </span>
                          </div>
                          {active && (
                            <span
                              className="text-[11.5px] font-semibold px-2 py-0.5 rounded shrink-0"
                              style={{ color: 'var(--tv-accent)' }}
                            >
                              {isZh ? '当前启用' : 'Active'}
                            </span>
                          )}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div
                  className="flex flex-col gap-2 pt-3.5"
                  style={{ borderTop: '1px solid var(--tv-border)' }}
                >
                  <label className="flex flex-col gap-1.5">
                    <span className="text-[13px] font-medium">
                      {t(locale, 'settings.proxyUrl')}
                    </span>
                    <input
                      type="text"
                      value={appearance.proxyUrl}
                      onChange={(e) =>
                        onAppearanceChange({ proxyUrl: e.target.value })
                      }
                      placeholder="http://127.0.0.1:7890"
                      className="tv-input tabular-nums"
                    />
                  </label>
                  <span className="text-[12px]" style={{ color: 'var(--tv-text-sec)' }}>
                    {isZh
                      ? '用于 Tauri 桌面端原生 HTTP 代理转发 Binance / OKX REST 请求，留空则直连。'
                      : 'Used by the Tauri desktop native HTTP proxy for Binance/OKX REST requests. Leave blank for direct connection.'}
                  </span>
                </div>
              </>
            )}
          </div>
        </div>

        {/* Footer */}
        <div
          className="px-5 py-3 flex items-center justify-end"
          style={{ borderTop: '1px solid var(--tv-border)' }}
        >
          <button
            type="button"
            onClick={onClose}
            className="tv-btn px-5 font-semibold text-white"
            style={{ backgroundColor: 'var(--tv-accent)' }}
          >
            {isZh ? '完成' : 'Done'}
          </button>
        </div>
      </div>
    </div>
  );
}
