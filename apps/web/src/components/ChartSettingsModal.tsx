import { useEffect, useState } from 'react';
import type {
  CandleColorScheme,
  ChartAppearanceSettings,
  DataSourceKind,
  PriceAxisSide,
  RenderMetrics,
  RendererBackendKind,
  ThemeMode,
} from '@tradiya/shared';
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

const THEME_OPTIONS: Array<{
  mode: ThemeMode;
  label: string;
  swatch: string;
  desc: string;
}> = [
  { mode: 'dark', label: 'Near-Black', swatch: '#060709', desc: '#060709' },
  { mode: 'pure-black', label: 'OLED Black', swatch: '#000000', desc: '#000000' },
  { mode: 'light', label: 'Pure White', swatch: '#FFFFFF', desc: '#FFFFFF' },
];

const DATA_SOURCES: Array<{
  kind: DataSourceKind;
  label: string;
  desc: string;
}> = [
  { kind: 'mock', label: 'Mock', desc: 'Deterministic local synthetic market generator' },
  { kind: 'binance', label: 'Binance', desc: 'Binance public klines REST + WebSocket' },
  { kind: 'okx', label: 'OKX', desc: 'OKX public candlesticks REST + WebSocket' },
];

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

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center pt-14 bg-black/55"
      onMouseDown={onClose}
    >
      <div
        onMouseDown={(e) => e.stopPropagation()}
        className="tv-popover w-[560px] max-w-[95vw] overflow-hidden flex flex-col"
      >
        {/* Header */}
        <div
          className="h-11 px-4 flex items-center justify-between"
          style={{ borderBottom: '1px solid var(--tv-border)' }}
        >
          <span className="font-semibold text-[13px]">Chart Settings</span>
          <button
            type="button"
            onClick={onClose}
            className="tv-btn h-7 w-7 p-0"
            aria-label="Close"
          >
            <IconClose size={14} />
          </button>
        </div>

        {/* Body split: Tabs sidebar + content */}
        <div className="flex min-h-[340px] max-h-[70vh]">
          <nav
            className="w-40 shrink-0 p-2 flex flex-col gap-1"
            style={{
              backgroundColor: 'var(--tv-bg)',
              borderRight: '1px solid var(--tv-border)',
            }}
          >
            {(
              [
                { id: 'appearance', label: 'Appearance' },
                { id: 'engine', label: 'Engine & Benchmark' },
                { id: 'network', label: 'Network & Proxy' },
              ] as const
            ).map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => setTab(item.id)}
                className={`tv-btn justify-start px-2.5 w-full ${
                  tab === item.id ? 'is-active' : ''
                }`}
              >
                {item.label}
              </button>
            ))}
          </nav>

          <div className="flex-1 p-4 overflow-y-auto flex flex-col gap-4">
            {tab === 'appearance' && (
              <>
                {/* Theme */}
                <div className="flex flex-col gap-2">
                  <span className="text-[11px] font-semibold uppercase tracking-wide" style={{ color: 'var(--tv-text-sec)' }}>
                    Theme
                  </span>
                  <div className="grid grid-cols-3 gap-2">
                    {THEME_OPTIONS.map((opt) => {
                      const active = theme === opt.mode;
                      return (
                        <button
                          key={opt.mode}
                          type="button"
                          onClick={() => onThemeChange(opt.mode)}
                          className="p-2.5 rounded flex flex-col gap-1.5 text-left cursor-pointer transition-colors"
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
                              className="w-3.5 h-3.5 rounded-full shrink-0"
                              style={{
                                backgroundColor: opt.swatch,
                                border: '1px solid var(--tv-border)',
                              }}
                            />
                            <span className="text-[12px] font-semibold">{opt.label}</span>
                          </div>
                          <span className="text-[10px] tabular-nums" style={{ color: 'var(--tv-text-sec)' }}>
                            {opt.desc}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Candle Color Scheme */}
                <div className="flex flex-col gap-2">
                  <span className="text-[11px] font-semibold uppercase tracking-wide" style={{ color: 'var(--tv-text-sec)' }}>
                    Candle Colors
                  </span>
                  <div className="grid grid-cols-2 gap-2">
                    {(
                      [
                        {
                          id: 'international' as CandleColorScheme,
                          label: 'International',
                          up: '#089981',
                          down: '#F23645',
                          desc: 'Green Up / Red Down',
                        },
                        {
                          id: 'asian' as CandleColorScheme,
                          label: 'Asian',
                          up: '#F23645',
                          down: '#089981',
                          desc: 'Red Up / Green Down',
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
                          className="p-2.5 rounded flex flex-col gap-1 text-left cursor-pointer"
                          style={{
                            backgroundColor: active ? 'var(--tv-accent-soft)' : 'var(--tv-bg)',
                            border: active
                              ? '1px solid var(--tv-accent)'
                              : '1px solid var(--tv-border)',
                            color: 'var(--tv-text)',
                          }}
                        >
                          <div className="flex items-center justify-between">
                            <span className="text-[12px] font-semibold">{scheme.label}</span>
                            <span className="flex items-center gap-1">
                              <span
                                className="w-2.5 h-3.5 rounded-[1px]"
                                style={{ backgroundColor: scheme.up }}
                              />
                              <span
                                className="w-2.5 h-3.5 rounded-[1px]"
                                style={{ backgroundColor: scheme.down }}
                              />
                            </span>
                          </div>
                          <span className="text-[10px]" style={{ color: 'var(--tv-text-sec)' }}>
                            {scheme.desc}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Price Axis Side */}
                <div className="flex items-center justify-between gap-3">
                  <span className="text-[12px]" style={{ color: 'var(--tv-text-sec)' }}>
                    Price Axis Side
                  </span>
                  <div className="flex items-center gap-1">
                    {(['right', 'left', 'none'] as PriceAxisSide[]).map((side) => (
                      <button
                        key={side}
                        type="button"
                        onClick={() => onAppearanceChange({ priceAxisSide: side })}
                        className={`tv-btn px-3 capitalize ${
                          appearance.priceAxisSide === side ? 'is-active' : ''
                        }`}
                        style={{ border: '1px solid var(--tv-border)' }}
                      >
                        {side}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Visibility Toggles */}
                <div
                  className="flex flex-col gap-2.5 pt-3"
                  style={{ borderTop: '1px solid var(--tv-border)' }}
                >
                  {(
                    [
                      { key: 'showGrid', label: 'Show Grid Lines' },
                      { key: 'showWatermark', label: 'Show Symbol Watermark' },
                      { key: 'showCountdown', label: 'Show Bar Close Countdown' },
                    ] as const
                  ).map((item) => (
                    <label
                      key={item.key}
                      className="flex items-center justify-between cursor-pointer"
                    >
                      <span className="text-[12px]">{item.label}</span>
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
                <div className="flex flex-col gap-2">
                  <span className="text-[11px] font-semibold uppercase tracking-wide" style={{ color: 'var(--tv-text-sec)' }}>
                    Renderer Backend
                  </span>
                  <div className="grid grid-cols-2 gap-2">
                    {(
                      [
                        {
                          id: 'canvas2d' as RendererBackendKind,
                          label: 'Canvas 2D',
                          desc: 'Pure Canvas 2D HiDPI pipeline',
                        },
                        {
                          id: 'webgl2' as RendererBackendKind,
                          label: 'WebGL2 Hybrid',
                          desc: 'Hardware WebGL2 + 2D Text Overlay',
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
                          className="p-2.5 rounded flex flex-col gap-1 text-left cursor-pointer"
                          style={{
                            backgroundColor: active ? 'var(--tv-accent-soft)' : 'var(--tv-bg)',
                            border: active
                              ? '1px solid var(--tv-accent)'
                              : '1px solid var(--tv-border)',
                            color: 'var(--tv-text)',
                          }}
                        >
                          <span className="text-[12px] font-semibold">{be.label}</span>
                          <span className="text-[10px]" style={{ color: 'var(--tv-text-sec)' }}>
                            {be.desc}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Live Telemetry Card */}
                <div
                  className="p-3 rounded flex flex-col gap-2.5"
                  style={{
                    backgroundColor: 'var(--tv-bg)',
                    border: '1px solid var(--tv-border)',
                  }}
                >
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] font-semibold uppercase tracking-wide" style={{ color: 'var(--tv-text-sec)' }}>
                      Render Telemetry
                    </span>
                    <span
                      className="text-[10px] px-1.5 py-0.5 rounded uppercase tabular-nums"
                      style={{
                        backgroundColor: 'var(--tv-accent-soft)',
                        color: 'var(--tv-accent)',
                      }}
                    >
                      {metrics?.backend ?? appearance.rendererBackend}
                    </span>
                  </div>

                  <div className="grid grid-cols-2 gap-2.5 text-[12px]">
                    <div className="flex items-center justify-between">
                      <span style={{ color: 'var(--tv-text-sec)' }}>Last Frame</span>
                      <span className="tabular-nums font-semibold">
                        {metrics ? `${metrics.lastFrameMs.toFixed(2)} ms` : '--'}
                      </span>
                    </div>
                    <div className="flex items-center justify-between">
                      <span style={{ color: 'var(--tv-text-sec)' }}>Avg Frame</span>
                      <span className="tabular-nums font-semibold">
                        {metrics ? `${metrics.avgFrameMs.toFixed(2)} ms` : '--'}
                        {estimatedFps !== null ? ` (${estimatedFps} fps)` : ''}
                      </span>
                    </div>
                    <div className="flex items-center justify-between">
                      <span style={{ color: 'var(--tv-text-sec)' }}>Total Bars</span>
                      <span className="tabular-nums font-semibold">
                        {metrics ? metrics.barCount.toLocaleString() : '--'}
                      </span>
                    </div>
                    <div className="flex items-center justify-between">
                      <span style={{ color: 'var(--tv-text-sec)' }}>Visible Bars</span>
                      <span className="tabular-nums font-semibold">
                        {metrics ? metrics.visibleBars.toLocaleString() : '--'}
                      </span>
                    </div>
                  </div>
                </div>

                {/* 50k Benchmark Button */}
                <div className="flex flex-col gap-1.5">
                  <button
                    type="button"
                    onClick={onRun50kBenchmark}
                    className="tv-btn h-9 px-4 font-semibold text-white justify-center"
                    style={{ backgroundColor: 'var(--tv-accent)' }}
                  >
                    Load 50,000 Bars Benchmark
                  </button>
                  <span className="text-[11px]" style={{ color: 'var(--tv-text-sec)' }}>
                    Generates 50,000 OHLCV bars into the columnar TypedArray store to stress-test pan, zoom, and frame latency.
                  </span>
                </div>
              </>
            )}

            {tab === 'network' && (
              <>
                <div className="flex flex-col gap-2">
                  <span className="text-[11px] font-semibold uppercase tracking-wide" style={{ color: 'var(--tv-text-sec)' }}>
                    Market Data Source
                  </span>
                  <div className="flex flex-col gap-1.5">
                    {DATA_SOURCES.map((src) => {
                      const active = dataSource === src.kind;
                      return (
                        <button
                          key={src.kind}
                          type="button"
                          onClick={() => onDataSourceChange(src.kind)}
                          className="p-2.5 rounded flex items-center justify-between text-left cursor-pointer"
                          style={{
                            backgroundColor: active ? 'var(--tv-accent-soft)' : 'var(--tv-bg)',
                            border: active
                              ? '1px solid var(--tv-accent)'
                              : '1px solid var(--tv-border)',
                            color: 'var(--tv-text)',
                          }}
                        >
                          <div className="flex flex-col">
                            <span className="text-[12px] font-semibold">{src.label}</span>
                            <span className="text-[10px]" style={{ color: 'var(--tv-text-sec)' }}>
                              {src.desc}
                            </span>
                          </div>
                          {active && (
                            <span
                              className="text-[10px] font-semibold px-1.5 py-0.5 rounded"
                              style={{ color: 'var(--tv-accent)' }}
                            >
                              Active
                            </span>
                          )}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div
                  className="flex flex-col gap-1.5 pt-3"
                  style={{ borderTop: '1px solid var(--tv-border)' }}
                >
                  <label className="flex flex-col gap-1">
                    <span className="text-[12px] font-medium">HTTP Proxy URL</span>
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
                  <span className="text-[11px]" style={{ color: 'var(--tv-text-sec)' }}>
                    Used by the Tauri desktop native HTTP proxy for Binance/OKX REST requests. Leave blank for direct connection.
                  </span>
                </div>
              </>
            )}
          </div>
        </div>

        {/* Footer */}
        <div
          className="px-4 py-2.5 flex items-center justify-end"
          style={{ borderTop: '1px solid var(--tv-border)' }}
        >
          <button
            type="button"
            onClick={onClose}
            className="tv-btn px-4 font-semibold text-white"
            style={{ backgroundColor: 'var(--tv-accent)' }}
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );
}
