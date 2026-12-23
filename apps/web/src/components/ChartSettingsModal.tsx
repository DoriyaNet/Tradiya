import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  resolveFontStack,
  type AnimationSpeed,
  type CandleColorScheme,
  type ChartAppearanceSettings,
  type DataSourceKind,
  type DateFormatKind,
  type FontFamilyPreset,
  type GridMode,
  type HighLowLabelMode,
  type IndicatorAxisLabelMode,
  type LineDashStyle,
  type Locale,
  type OrderflowConnectionConfig,
  type OrderflowServerCapabilities,
  type OrderflowSourceMode,
  type PriceAxisSide,
  type RenderMetrics,
  type RendererBackendKind,
  type ScaleButtonsMode,
  type ThemeMode,
} from '@tradiya/shared';
import {
  MockOrderflowProvider,
  TradiyaCloudOrderflowProvider,
} from '@tradiya/datafeed';
import { iniToSkinConfig } from '@tradiya/skin-engine';
import { getActiveProxyFetch, useWorkspaceStore } from '../stores/workspaceStore';
import { useSkinStore } from '../stores/skinStore';
import { t } from '../i18n/translations';
import { useAnimatedPresence } from '../hooks/useAnimatedPresence';
import { CustomSelect } from './CustomSelect';
import {
  IconAlert,
  IconCandles,
  IconClose,
  IconCode,
  IconDataWindow,
  IconEye,
  IconEyeOff,
  IconIndicators,
  IconLayout,
  IconServer,
  IconSettings,
  IconTrading,
} from './Icons';

export interface ChartSettingsModalProps {
  open: boolean;
  theme: ThemeMode;
  appearance: ChartAppearanceSettings;
  dataSource: DataSourceKind;
  metrics: RenderMetrics | null;
  orderflowConnection: OrderflowConnectionConfig;
  initialTab?: string | null;
  onThemeChange: (theme: ThemeMode) => void;
  onAppearanceChange: (patch: Partial<ChartAppearanceSettings>) => void;
  onResetAppearance?: () => void;
  onDataSourceChange: (source: DataSourceKind) => void;
  onOrderflowConnectionChange: (patch: Partial<OrderflowConnectionConfig>) => void;
  onRun50kBenchmark: () => void;
  onClose: () => void;
}

type SettingsTab =
  | 'symbol'
  | 'status'
  | 'scales'
  | 'canvas'
  | 'skin'
  | 'trading'
  | 'alerts'
  | 'engine'
  | 'orderflow'
  | 'developer';

const VALID_SETTINGS_TABS = new Set<SettingsTab>([
  'symbol',
  'status',
  'scales',
  'canvas',
  'skin',
  'trading',
  'alerts',
  'engine',
  'orderflow',
  'developer',
]);

function IconPalette({ size = 17 }: { size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.4}
      strokeLinecap="round"
      strokeLinejoin="round"
      style={{ flexShrink: 0 }}
    >
      <path d="M12 3a9 9 0 1 0 0 18c1.1 0 2-.9 2-2 0-.5-.2-1-.5-1.3-.3-.4-.5-.8-.5-1.2 0-1.1.9-2 2-2h2.4A3.6 3.6 0 0 0 21 10.9C21 6.5 17 3 12 3Z" />
      <circle cx="8" cy="10.5" r="1" fill="currentColor" stroke="none" />
      <circle cx="11.5" cy="7.5" r="1" fill="currentColor" stroke="none" />
      <circle cx="16" cy="9" r="1" fill="currentColor" stroke="none" />
      <circle cx="7.5" cy="14.5" r="1" fill="currentColor" stroke="none" />
    </svg>
  );
}

type SymbolPriceMode = 'value_line' | 'value_only' | 'line_only' | 'none';

const TIMEZONE_OPTIONS: Array<{ offset: number; label: string; labelZh: string }> = [
  { offset: -8, label: 'UTC-8 (Los Angeles)', labelZh: 'UTC-8 (美西时间)' },
  { offset: -5, label: 'UTC-5 (New York)', labelZh: 'UTC-5 (美东时间)' },
  { offset: 0, label: 'UTC+0 (London / UTC)', labelZh: 'UTC+0 (世界协调时)' },
  { offset: 1, label: 'UTC+1 (Frankfurt)', labelZh: 'UTC+1 (欧洲中部)' },
  { offset: 4, label: 'UTC+4 (Dubai)', labelZh: 'UTC+4 (迪拜)' },
  { offset: 8, label: 'UTC+8 (Shanghai / Singapore)', labelZh: 'UTC+8 (北京时间)' },
  { offset: 9, label: 'UTC+9 (Tokyo / Seoul)', labelZh: 'UTC+9 (东京/首尔)' },
];

const ANIMATION_SPEED_OPTIONS: Array<{ id: AnimationSpeed; labelKey: string }> = [
  { id: 'off', labelKey: 'settings.animOff' },
  { id: 'slow', labelKey: 'settings.animSlow' },
  { id: 'normal', labelKey: 'settings.animNormal' },
  { id: 'fast', labelKey: 'settings.animFast' },
];

function SectionTitle({ title }: { title: string }) {
  return (
    <div
      className="text-[11px] font-semibold uppercase tracking-wider mb-1"
      style={{ color: 'var(--tv-text-sec)' }}
    >
      {title}
    </div>
  );
}

function CheckRow({
  label,
  checked,
  onChange,
}: {
  label: string;
  checked: boolean;
  onChange: (val: boolean) => void;
}) {
  return (
    <label className="flex items-center gap-2.5 py-1 cursor-pointer select-none w-fit">
      <input
        type="checkbox"
        checked={checked}
        onChange={(e) => onChange(e.target.checked)}
        className="w-4 h-4 accent-[#2962FF] cursor-pointer shrink-0 rounded"
      />
      <span className="text-[13px]">{label}</span>
    </label>
  );
}

function SettingRow({
  label,
  children,
}: {
  label: string;
  children: React.ReactNode;
}) {
  return (
    <div className="flex items-center gap-4 min-h-[34px]">
      <span
        className="w-[164px] shrink-0 text-[13px]"
        style={{ color: 'var(--tv-text)' }}
      >
        {label}
      </span>
      <div className="flex-1 min-w-0 flex items-center gap-2">{children}</div>
    </div>
  );
}

export function ChartSettingsModal({
  open,
  theme,
  appearance,
  dataSource,
  metrics,
  orderflowConnection,
  initialTab,
  onThemeChange,
  onAppearanceChange,
  onResetAppearance,
  onDataSourceChange,
  onOrderflowConnectionChange,
  onRun50kBenchmark,
  onClose,
}: ChartSettingsModalProps) {
  const [tab, setTab] = useState<SettingsTab>('scales');
  const [showApiKey, setShowApiKey] = useState(false);
  const [testingOrderflow, setTestingOrderflow] = useState(false);
  const [testLatencyMs, setTestLatencyMs] = useState<number | null>(null);
  const [testError, setTestError] = useState<string | null>(null);
  const [testedCapabilities, setTestedCapabilities] =
    useState<OrderflowServerCapabilities | null>(
      () => useWorkspaceStore.getState().orderflowCapabilities,
    );
  const locale: Locale = appearance.locale ?? 'zh-CN';
  const isZh = locale === 'zh-CN';
  const { mounted, exiting } = useAnimatedPresence(open, 170);

  const skins = useSkinStore((s) => s.skins);
  const activeSkinId = useSkinStore((s) => s.activeSkinId);
  const selectSkin = useSkinStore((s) => s.selectSkin);
  const reloadActiveSkin = useSkinStore((s) => s.reloadActiveSkin);
  const exportSkinAsTskin = useSkinStore((s) => s.exportSkinAsTskin);
  const exportDefaultTemplate = useSkinStore((s) => s.exportDefaultTemplate);
  const setStudioOpen = useSkinStore((s) => s.setStudioOpen);
  const setLayoutEditMode = useSkinStore((s) => s.setLayoutEditMode);

  const skinCards = useMemo(
    () =>
      skins.map((skin) => {
        const cfg = iniToSkinConfig(skin.skinIni, {
          id: skin.id,
          source: skin.source,
          folderName: skin.folderName,
          updatedAt: skin.updatedAt,
        });
        const isLight = cfg.meta.baseTheme === 'light';
        return {
          id: skin.id,
          source: skin.source,
          name: cfg.meta.name || skin.id,
          author: cfg.meta.author || (isZh ? '未知作者' : 'Unknown'),
          bg: cfg.colors.bg || (isLight ? '#F8FAFC' : '#0B0F14'),
          surface: cfg.colors.surface || (isLight ? '#FFFFFF' : '#131722'),
          accent: cfg.colors.accent || '#2962FF',
          up: cfg.colors.candleUpBody || cfg.colors.upColor || '#089981',
          down: cfg.colors.candleDownBody || cfg.colors.downColor || '#F23645',
        };
      }),
    [skins, isZh],
  );

  const snapshotRef = useRef<{
    theme: ThemeMode;
    appearance: ChartAppearanceSettings;
    dataSource: DataSourceKind;
    orderflowConnection: OrderflowConnectionConfig;
  } | null>(null);
  const wasOpenRef = useRef(false);
  const avatarInputRef = useRef<HTMLInputElement | null>(null);

  const handleAvatarUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const src = typeof reader.result === 'string' ? reader.result : '';
      if (!src) return;
      const img = new Image();
      img.onload = () => {
        const size = 128;
        const canvas = document.createElement('canvas');
        canvas.width = size;
        canvas.height = size;
        const ctx = canvas.getContext('2d');
        if (!ctx) return;
        const minDim = Math.min(img.width, img.height);
        const sx = Math.max(0, (img.width - minDim) * 0.5);
        const sy = Math.max(0, (img.height - minDim) * 0.5);
        ctx.drawImage(img, sx, sy, minDim, minDim, 0, 0, size, size);
        onAppearanceChange({ userAvatarDataUrl: canvas.toDataURL('image/png') });
      };
      img.src = src;
    };
    reader.readAsDataURL(file);
  };

  useEffect(() => {
    if (open && !wasOpenRef.current) {
      snapshotRef.current = {
        theme,
        appearance: { ...appearance },
        dataSource,
        orderflowConnection: { ...orderflowConnection },
      };
      if (initialTab && VALID_SETTINGS_TABS.has(initialTab as SettingsTab)) {
        setTab(initialTab as SettingsTab);
      }
      setTestedCapabilities(useWorkspaceStore.getState().orderflowCapabilities);
      setTestError(null);
      setTestLatencyMs(null);
    }
    wasOpenRef.current = open;
  }, [open, theme, appearance, dataSource, orderflowConnection, initialTab]);

  const handleCancel = useCallback(() => {
    const snap = snapshotRef.current;
    if (snap) {
      if (snap.theme !== theme) onThemeChange(snap.theme);
      if (snap.dataSource !== dataSource) onDataSourceChange(snap.dataSource);
      onAppearanceChange(snap.appearance);
      if (
        snap.orderflowConnection.mode !== orderflowConnection.mode ||
        snap.orderflowConnection.endpointUrl !== orderflowConnection.endpointUrl ||
        (snap.orderflowConnection.apiKey ?? '') !== (orderflowConnection.apiKey ?? '')
      ) {
        onOrderflowConnectionChange(snap.orderflowConnection);
      }
    }
    onClose();
  }, [
    theme,
    dataSource,
    orderflowConnection,
    onThemeChange,
    onDataSourceChange,
    onAppearanceChange,
    onOrderflowConnectionChange,
    onClose,
  ]);

  const handleTestOrderflowConnection = async () => {
    if (orderflowConnection.mode === 'off' || testingOrderflow) return;
    setTestingOrderflow(true);
    setTestError(null);
    setTestLatencyMs(null);
    const start = performance.now();
    let provider: MockOrderflowProvider | TradiyaCloudOrderflowProvider | null = null;
    try {
      provider =
        orderflowConnection.mode === 'mock'
          ? new MockOrderflowProvider()
          : new TradiyaCloudOrderflowProvider({
              baseUrl: orderflowConnection.endpointUrl,
              apiKey: orderflowConnection.apiKey,
              fetchFn: getActiveProxyFetch(),
              debounceMs: 0,
            });
      const caps = await provider.getCapabilities();
      const elapsed = Math.max(1, Math.round(performance.now() - start));
      setTestLatencyMs(elapsed);
      setTestedCapabilities(caps);
      useWorkspaceStore.getState().setOrderflowCapabilities(caps);
    } catch (err) {
      const elapsed = Math.max(1, Math.round(performance.now() - start));
      setTestLatencyMs(elapsed);
      setTestedCapabilities(null);
      setTestError(err instanceof Error ? err.message : String(err));
    } finally {
      provider?.dispose?.();
      setTestingOrderflow(false);
    }
  };

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') handleCancel();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, handleCancel]);

  if (!mounted) return null;

  const estimatedFps =
    metrics && metrics.avgFrameMs > 0
      ? Math.min(240, Math.round(1000 / metrics.avgFrameMs))
      : null;

  const defaultUp = appearance.candleColorScheme === 'asian' ? '#F23645' : '#089981';
  const defaultDown = appearance.candleColorScheme === 'asian' ? '#089981' : '#F23645';
  const effUp = appearance.candleUpColor || defaultUp;
  const effDown = appearance.candleDownColor || defaultDown;
  const effWickUp = appearance.wickUpColor || effUp;
  const effWickDown = appearance.wickDownColor || effDown;
  const effBorderUp = appearance.borderUpColor || effUp;
  const effBorderDown = appearance.borderDownColor || effDown;
  const defaultBg = theme === 'light' ? '#ffffff' : '#000000';
  const effBg = appearance.customBgColor || defaultBg;
  const effGridColor =
    appearance.gridColor || (theme === 'light' ? '#cfd6e4' : '#2a3142');
  const effCrosshairColor =
    appearance.crosshairColor || (theme === 'light' ? '#334155' : '#c4cddb');

  const showLastLabel = appearance.showLastPriceLabel ?? true;
  const showLastLine = appearance.showLastPriceLine ?? true;
  const symbolPriceMode: SymbolPriceMode =
    showLastLabel && showLastLine
      ? 'value_line'
      : showLastLabel
        ? 'value_only'
        : showLastLine
          ? 'line_only'
          : 'none';

  const effectiveScaleBtnMode: ScaleButtonsMode =
    appearance.showPaneScaleButtons === false
      ? 'never'
      : (appearance.scaleButtonsMode ?? 'hover');

  const effectiveHighLowMode: HighLowLabelMode =
    appearance.showHighLowLabels === false
      ? 'none'
      : (appearance.highLowLabelMode ?? 'name_value');

  const effectiveIndLabelMode: IndicatorAxisLabelMode =
    appearance.showIndicatorAxisLabels === false
      ? 'none'
      : (appearance.indicatorAxisLabelMode ?? 'name_value');

  const themeOptions: Array<{
    mode: ThemeMode;
    label: string;
    swatch: string;
    desc: string;
  }> = [
    {
      mode: 'pure-black',
      label: t(locale, 'topbar.theme.pure-black'),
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
      kind: 'binance',
      label: t(locale, 'topbar.sourceLabel.binance'),
      desc: isZh
        ? 'Binance 公开 K线 REST + WebSocket（现货 / U本位永续 / TradFi）'
        : 'Binance public REST + WebSocket (Spot / USD-M Perps / TradFi)',
    },
    {
      kind: 'okx',
      label: t(locale, 'topbar.sourceLabel.okx'),
      desc: isZh
        ? 'OKX 公开 K线 REST + WebSocket（现货 / 永续 / TradFi）'
        : 'OKX public REST + WebSocket (Spot / Perps / TradFi)',
    },
    {
      kind: 'bybit',
      label: t(locale, 'topbar.sourceLabel.bybit'),
      desc: isZh
        ? 'Bybit 公开 K线 REST + WebSocket（现货 / Linear 永续）'
        : 'Bybit public REST + WebSocket (Spot / Linear Perps)',
    },
    {
      kind: 'bitget',
      label: t(locale, 'topbar.sourceLabel.bitget'),
      desc: isZh
        ? 'Bitget 公开 K线 REST + WebSocket（现货 / USDT 永续）'
        : 'Bitget public REST + WebSocket (Spot / USDT Perps)',
    },
    {
      kind: 'gate',
      label: t(locale, 'topbar.sourceLabel.gate'),
      desc: isZh
        ? 'Gate 公开 K线 REST + WebSocket（现货 / USDT 永续）'
        : 'Gate public REST + WebSocket (Spot / USDT Perps)',
    },
  ];

  const dashStyles: Array<{ value: LineDashStyle; label: string }> = [
    { value: 'solid', label: t(locale, 'drawingSettings.solid') },
    { value: 'dashed', label: t(locale, 'drawingSettings.dashed') },
    { value: 'dotted', label: t(locale, 'drawingSettings.dotted') },
  ];

  const gridModes: Array<{ value: GridMode; label: string }> = [
    { value: 'both', label: t(locale, 'settings.gridBoth') },
    { value: 'vertical', label: t(locale, 'settings.gridVertical') },
    { value: 'horizontal', label: t(locale, 'settings.gridHorizontal') },
    { value: 'none', label: t(locale, 'settings.gridNone') },
  ];

  const tabs: Array<{ id: SettingsTab; label: string; icon: React.ReactNode }> = [
    { id: 'symbol', label: t(locale, 'settings.tabSymbol'), icon: <IconCandles size={17} /> },
    { id: 'status', label: t(locale, 'settings.tabStatus'), icon: <IconDataWindow size={17} /> },
    { id: 'scales', label: t(locale, 'settings.tabScales'), icon: <IconLayout size={17} /> },
    { id: 'canvas', label: t(locale, 'settings.tabCanvas'), icon: <IconSettings size={17} /> },
    { id: 'skin', label: isZh ? '皮肤' : 'Skin', icon: <IconPalette size={17} /> },
    { id: 'trading', label: t(locale, 'settings.tabTrading'), icon: <IconTrading size={17} /> },
    { id: 'alerts', label: t(locale, 'settings.tabAlerts'), icon: <IconAlert size={17} /> },
    { id: 'engine', label: t(locale, 'settings.tabEngine'), icon: <IconIndicators size={17} /> },
    { id: 'orderflow', label: t(locale, 'settings.tabOrderflow'), icon: <IconServer size={15} /> },
    { id: 'developer', label: t(locale, 'settings.tabDeveloper'), icon: <IconCode size={16} /> },
  ];

  return (
    <div
      className={`tv-modal-backdrop fixed inset-0 z-50 flex items-center justify-center p-4 ${
        exiting ? 'tv-animate-backdrop-out' : 'tv-animate-backdrop'
      }`}
      onMouseDown={() => {
        if (open) handleCancel();
      }}
    >
      <div
        onMouseDown={(e) => e.stopPropagation()}
        className={`tv-modal-glass w-[760px] max-w-[94vw] h-[min(660px,86vh)] overflow-hidden flex flex-col ${
          exiting ? 'tv-animate-modal-out' : 'tv-animate-modal'
        }`}
      >
        {/* Header */}
        <div
          className="h-14 px-6 flex items-center justify-between shrink-0"
          style={{ borderBottom: '1px solid var(--tv-border)' }}
        >
          <span className="font-semibold text-[18px] tracking-tight">
            {t(locale, 'settings.title')}
          </span>
          <button
            type="button"
            onClick={handleCancel}
            className="tv-modal-close"
            aria-label={t(locale, 'common.close')}
            title={t(locale, 'common.close')}
          >
            <IconClose size={18} />
          </button>
        </div>

        {/* Body split: TradingView-style left rail + structured right content */}
        <div className="flex flex-1 min-h-0">
          <nav
            className="w-[196px] shrink-0 py-3 px-2.5 flex flex-col gap-1 overflow-y-auto"
            style={{
              backgroundColor: 'var(--tv-glass-subtle)',
              borderRight: '1px solid var(--tv-border)',
            }}
          >
            {tabs.map((item) => {
              const active = tab === item.id;
              return (
                <div key={item.id}>
                  {item.id === 'developer' && (
                    <div
                      className="my-2 mx-2 border-t"
                      style={{ borderColor: 'var(--tv-glass-border)' }}
                    />
                  )}
                  <button
                    type="button"
                    onClick={() => setTab(item.id)}
                    className="flex items-center gap-3 px-3 h-10 w-full rounded-md border-0 cursor-pointer text-[13.5px] font-medium transition-colors text-left"
                    style={{
                      backgroundColor: active ? 'var(--tv-hover)' : 'transparent',
                      color: active ? 'var(--tv-text)' : 'var(--tv-text-sec)',
                    }}
                  >
                    {item.icon}
                    <span className="truncate">{item.label}</span>
                  </button>
                </div>
              );
            })}
          </nav>

          <div className="flex-1 min-h-0 px-7 py-5 overflow-y-auto">
            <div key={tab} className="tv-animate-symbol flex flex-col gap-5">
            {/* TAB 1: SYMBOL & CANDLES */}
            {tab === 'symbol' && (
              <>
                <div className="flex flex-col gap-2.5">
                  <SectionTitle title={t(locale, 'settings.candleScheme')} />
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
                            onAppearanceChange({
                              candleColorScheme: scheme.id,
                              candleUpColor: '',
                              candleDownColor: '',
                              wickUpColor: '',
                              wickDownColor: '',
                              borderUpColor: '',
                              borderDownColor: '',
                            })
                          }
                          className="p-3 rounded-md flex flex-col gap-1.5 text-left cursor-pointer"
                          style={{
                            backgroundColor: active ? 'var(--tv-accent-soft)' : 'var(--tv-glass-subtle)',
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

                <div
                  className="flex flex-col gap-3 pt-4"
                  style={{ borderTop: '1px solid var(--tv-border)' }}
                >
                  <SettingRow label={t(locale, 'settings.candleBody')}>
                    <input
                      type="color"
                      value={effUp}
                      onChange={(e) => onAppearanceChange({ candleUpColor: e.target.value })}
                      className="w-9 h-8 p-0.5 rounded border cursor-pointer bg-transparent"
                      style={{ borderColor: 'var(--tv-border)' }}
                    />
                    <input
                      type="color"
                      value={effDown}
                      onChange={(e) => onAppearanceChange({ candleDownColor: e.target.value })}
                      className="w-9 h-8 p-0.5 rounded border cursor-pointer bg-transparent"
                      style={{ borderColor: 'var(--tv-border)' }}
                    />
                  </SettingRow>

                  <SettingRow label={t(locale, 'settings.candleWick')}>
                    <input
                      type="checkbox"
                      checked={appearance.showCandleWick ?? true}
                      onChange={(e) =>
                        onAppearanceChange({ showCandleWick: e.target.checked })
                      }
                      className="w-4 h-4 accent-[#2962FF] cursor-pointer"
                    />
                    <input
                      type="color"
                      disabled={!(appearance.showCandleWick ?? true)}
                      value={effWickUp}
                      onChange={(e) => onAppearanceChange({ wickUpColor: e.target.value })}
                      className="w-9 h-8 p-0.5 rounded border cursor-pointer bg-transparent disabled:opacity-40"
                      style={{ borderColor: 'var(--tv-border)' }}
                    />
                    <input
                      type="color"
                      disabled={!(appearance.showCandleWick ?? true)}
                      value={effWickDown}
                      onChange={(e) => onAppearanceChange({ wickDownColor: e.target.value })}
                      className="w-9 h-8 p-0.5 rounded border cursor-pointer bg-transparent disabled:opacity-40"
                      style={{ borderColor: 'var(--tv-border)' }}
                    />
                  </SettingRow>

                  <SettingRow label={t(locale, 'settings.candleBorder')}>
                    <input
                      type="checkbox"
                      checked={appearance.showCandleBorder ?? true}
                      onChange={(e) =>
                        onAppearanceChange({ showCandleBorder: e.target.checked })
                      }
                      className="w-4 h-4 accent-[#2962FF] cursor-pointer"
                    />
                    <input
                      type="color"
                      disabled={!(appearance.showCandleBorder ?? true)}
                      value={effBorderUp}
                      onChange={(e) => onAppearanceChange({ borderUpColor: e.target.value })}
                      className="w-9 h-8 p-0.5 rounded border cursor-pointer bg-transparent disabled:opacity-40"
                      style={{ borderColor: 'var(--tv-border)' }}
                    />
                    <input
                      type="color"
                      disabled={!(appearance.showCandleBorder ?? true)}
                      value={effBorderDown}
                      onChange={(e) => onAppearanceChange({ borderDownColor: e.target.value })}
                      className="w-9 h-8 p-0.5 rounded border cursor-pointer bg-transparent disabled:opacity-40"
                      style={{ borderColor: 'var(--tv-border)' }}
                    />
                  </SettingRow>
                </div>

                <div
                  className="flex flex-col gap-3 pt-4"
                  style={{ borderTop: '1px solid var(--tv-border)' }}
                >
                  <SettingRow label={t(locale, 'settings.lastPriceLine')}>
                    <input
                      type="checkbox"
                      checked={showLastLine}
                      onChange={(e) =>
                        onAppearanceChange({ showLastPriceLine: e.target.checked })
                      }
                      className="w-4 h-4 accent-[#2962FF] cursor-pointer"
                    />
                    <CustomSelect<LineDashStyle>
                      disabled={!showLastLine}
                      value={appearance.lastPriceLineStyle ?? 'dashed'}
                      onChange={(st) =>
                        onAppearanceChange({
                          lastPriceLineStyle: st,
                        })
                      }
                      className="w-44"
                      ariaLabel={t(locale, 'settings.lastPriceLine')}
                      options={dashStyles}
                    />
                  </SettingRow>

                  <SettingRow label={t(locale, 'settings.timezone')}>
                    <CustomSelect<number>
                      value={appearance.timezoneOffsetHours ?? 8}
                      onChange={(offset) =>
                        onAppearanceChange({
                          timezoneOffsetHours: offset,
                        })
                      }
                      className="w-60"
                      ariaLabel={t(locale, 'settings.timezone')}
                      options={TIMEZONE_OPTIONS.map((tz) => ({
                        value: tz.offset,
                        label: isZh ? tz.labelZh : tz.label,
                      }))}
                    />
                  </SettingRow>
                </div>
              </>
            )}

            {/* TAB 2: STATUS LINE */}
            {tab === 'status' && (
              <div className="flex flex-col gap-2">
                <SectionTitle title={t(locale, 'settings.tabStatus')} />
                <CheckRow
                  label={t(locale, 'settings.statusSymbolTitle')}
                  checked={appearance.showSymbolTitle ?? true}
                  onChange={(val) => onAppearanceChange({ showSymbolTitle: val })}
                />
                <CheckRow
                  label={t(locale, 'settings.statusOhlc')}
                  checked={appearance.showOhlcValues ?? true}
                  onChange={(val) => onAppearanceChange({ showOhlcValues: val })}
                />
                <CheckRow
                  label={t(locale, 'settings.statusBarChange')}
                  checked={appearance.showBarChangeValues ?? true}
                  onChange={(val) => onAppearanceChange({ showBarChangeValues: val })}
                />
                <CheckRow
                  label={t(locale, 'settings.statusVolume')}
                  checked={appearance.showVolumeInLegend ?? true}
                  onChange={(val) => onAppearanceChange({ showVolumeInLegend: val })}
                />
                <div
                  className="my-2 border-t"
                  style={{ borderColor: 'var(--tv-border)' }}
                />
                <CheckRow
                  label={t(locale, 'settings.statusIndTitles')}
                  checked={appearance.showIndicatorTitles ?? true}
                  onChange={(val) => onAppearanceChange({ showIndicatorTitles: val })}
                />
                <CheckRow
                  label={t(locale, 'settings.statusIndValues')}
                  checked={appearance.showIndicatorValues ?? true}
                  onChange={(val) => onAppearanceChange({ showIndicatorValues: val })}
                />
              </div>
            )}

            {/* TAB 3: SCALES AND LINES (TradingView Reference Structure) */}
            {tab === 'scales' && (
              <>
                <div className="flex flex-col gap-2.5">
                  <SectionTitle title={t(locale, 'settings.sectionPriceScale')} />

                  <SettingRow label={t(locale, 'settings.currencyUnit')}>
                    <CustomSelect<'always' | 'none'>
                      value={(appearance.showQuoteCurrencyBadge ?? true) ? 'always' : 'none'}
                      onChange={(val) =>
                        onAppearanceChange({
                          showQuoteCurrencyBadge: val === 'always',
                        })
                      }
                      className="w-56"
                      ariaLabel={t(locale, 'settings.currencyUnit')}
                      options={[
                        { value: 'always', label: t(locale, 'settings.alwaysShow') },
                        { value: 'none', label: t(locale, 'settings.hidden') },
                      ]}
                    />
                  </SettingRow>

                  <SettingRow label={t(locale, 'settings.scaleModeAL')}>
                    <CustomSelect<ScaleButtonsMode>
                      value={effectiveScaleBtnMode}
                      onChange={(mode) => {
                        onAppearanceChange({
                          scaleButtonsMode: mode,
                          showPaneScaleButtons: mode !== 'never',
                        });
                      }}
                      className="w-56"
                      ariaLabel={t(locale, 'settings.scaleModeAL')}
                      options={[
                        { value: 'always', label: t(locale, 'settings.alwaysShow') },
                        { value: 'hover', label: t(locale, 'settings.visibleOnHover') },
                        { value: 'never', label: t(locale, 'settings.hidden') },
                      ]}
                    />
                  </SettingRow>

                  <SettingRow label={t(locale, 'settings.scalePlacement')}>
                    <CustomSelect<PriceAxisSide>
                      value={appearance.priceAxisSide}
                      onChange={(side) =>
                        onAppearanceChange({
                          priceAxisSide: side,
                        })
                      }
                      className="w-56"
                      ariaLabel={t(locale, 'settings.scalePlacement')}
                      options={[
                        { value: 'right', label: t(locale, 'settings.axisRight') },
                        { value: 'left', label: t(locale, 'settings.axisLeft') },
                        { value: 'none', label: t(locale, 'settings.axisNone') },
                      ]}
                    />
                  </SettingRow>

                  <SettingRow label={t(locale, 'settings.axisFontSize')}>
                    <CustomSelect<number>
                      value={appearance.axisFontSize ?? 0}
                      onChange={(sz) =>
                        onAppearanceChange({
                          axisFontSize: sz,
                        })
                      }
                      className="w-56 tabular-nums"
                      ariaLabel={t(locale, 'settings.axisFontSize')}
                      options={[
                        { value: 0, label: t(locale, 'settings.autoFit') },
                        { value: 10, label: '10px' },
                        { value: 11, label: '11px' },
                        { value: 12, label: '12px' },
                        { value: 13, label: '13px' },
                        { value: 14, label: '14px' },
                      ]}
                    />
                  </SettingRow>

                  <CheckRow
                    label={t(locale, 'settings.invertScale')}
                    checked={appearance.priceScaleInverted ?? false}
                    onChange={(val) => onAppearanceChange({ priceScaleInverted: val })}
                  />
                </div>

                {/* Price Labels and Lines */}
                <div
                  className="flex flex-col gap-2.5 pt-4"
                  style={{ borderTop: '1px solid var(--tv-border)' }}
                >
                  <SectionTitle title={t(locale, 'settings.sectionLabelsLines')} />

                  <CheckRow
                    label={t(locale, 'settings.noOverlappingLabels')}
                    checked={appearance.noOverlappingLabels ?? true}
                    onChange={(val) => onAppearanceChange({ noOverlappingLabels: val })}
                  />

                  <CheckRow
                    label={t(locale, 'settings.showCountdown')}
                    checked={appearance.showCountdown}
                    onChange={(val) => onAppearanceChange({ showCountdown: val })}
                  />

                  <SettingRow label={t(locale, 'settings.symbolLastValue')}>
                    <CustomSelect<SymbolPriceMode>
                      value={symbolPriceMode}
                      onChange={(mode) => {
                        onAppearanceChange({
                          showLastPriceLabel: mode === 'value_line' || mode === 'value_only',
                          showLastPriceLine: mode === 'value_line' || mode === 'line_only',
                        });
                      }}
                      className="w-44"
                      ariaLabel={t(locale, 'settings.symbolLastValue')}
                      options={[
                        { value: 'value_line', label: t(locale, 'settings.modeValueLine') },
                        { value: 'value_only', label: t(locale, 'settings.modeValueOnly') },
                        { value: 'line_only', label: t(locale, 'settings.modeLineOnly') },
                        { value: 'none', label: t(locale, 'settings.hidden') },
                      ]}
                    />
                    <CustomSelect<LineDashStyle>
                      disabled={!showLastLine}
                      value={appearance.lastPriceLineStyle ?? 'dashed'}
                      onChange={(st) =>
                        onAppearanceChange({
                          lastPriceLineStyle: st,
                        })
                      }
                      className="w-28"
                      ariaLabel={t(locale, 'settings.lastPriceLine')}
                      options={dashStyles}
                    />
                  </SettingRow>

                  <SettingRow label={t(locale, 'settings.indicatorsAndFinancials')}>
                    <CustomSelect<IndicatorAxisLabelMode>
                      value={effectiveIndLabelMode}
                      onChange={(mode) => {
                        onAppearanceChange({
                          indicatorAxisLabelMode: mode,
                          showIndicatorAxisLabels: mode !== 'none',
                        });
                      }}
                      className="w-56"
                      ariaLabel={t(locale, 'settings.indicatorsAndFinancials')}
                      options={[
                        { value: 'name_value', label: t(locale, 'settings.modeNameValue') },
                        { value: 'value', label: t(locale, 'settings.modeValueOnly') },
                        { value: 'none', label: t(locale, 'settings.hidden') },
                      ]}
                    />
                  </SettingRow>

                  <SettingRow label={t(locale, 'settings.highAndLow')}>
                    <CustomSelect<HighLowLabelMode>
                      value={effectiveHighLowMode}
                      onChange={(mode) => {
                        onAppearanceChange({
                          highLowLabelMode: mode,
                          showHighLowLabels: mode !== 'none',
                        });
                      }}
                      className="w-56"
                      ariaLabel={t(locale, 'settings.highAndLow')}
                      options={[
                        { value: 'name_value', label: t(locale, 'settings.modeNameValue') },
                        { value: 'name_value_line', label: t(locale, 'settings.modeNameValueLine') },
                        { value: 'value', label: t(locale, 'settings.modeValueOnly') },
                        { value: 'none', label: t(locale, 'settings.hidden') },
                      ]}
                    />
                  </SettingRow>

                  <SettingRow label={t(locale, 'settings.bidAndAsk')}>
                    <CustomSelect<'show' | 'none'>
                      value={(appearance.showBidAskLines ?? false) ? 'show' : 'none'}
                      onChange={(val) =>
                        onAppearanceChange({
                          showBidAskLines: val === 'show',
                        })
                      }
                      className="w-56"
                      ariaLabel={t(locale, 'settings.bidAndAsk')}
                      options={[
                        { value: 'show', label: t(locale, 'settings.show') },
                        { value: 'none', label: t(locale, 'settings.hidden') },
                      ]}
                    />
                  </SettingRow>
                </div>

                {/* Time Scale & Margins */}
                <div
                  className="flex flex-col gap-2.5 pt-4"
                  style={{ borderTop: '1px solid var(--tv-border)' }}
                >
                  <SectionTitle title={t(locale, 'settings.sectionTimeScale')} />

                  <CheckRow
                    label={t(locale, 'settings.dayOfWeek')}
                    checked={appearance.showDayOfWeek ?? true}
                    onChange={(val) => onAppearanceChange({ showDayOfWeek: val })}
                  />

                  <SettingRow label={t(locale, 'settings.dateFormat')}>
                    <CustomSelect<DateFormatKind>
                      value={appearance.dateFormat ?? 'yyyy-mm-dd'}
                      onChange={(fmt) =>
                        onAppearanceChange({
                          dateFormat: fmt,
                        })
                      }
                      className="w-56 tabular-nums"
                      ariaLabel={t(locale, 'settings.dateFormat')}
                      options={[
                        { value: 'yyyy-mm-dd', label: '2026-12-18 (YYYY-MM-DD)' },
                        { value: 'yyyy/mm/dd', label: '2026/12/18 (YYYY/MM/DD)' },
                        { value: 'locale', label: t(locale, 'settings.dateFmtLocale') },
                      ]}
                    />
                  </SettingRow>

                  <SettingRow label={t(locale, 'settings.topMargin')}>
                    <input
                      type="range"
                      min={2}
                      max={35}
                      step={1}
                      value={appearance.topMarginPct ?? 10}
                      onChange={(e) =>
                        onAppearanceChange({
                          topMarginPct: parseInt(e.target.value, 10),
                        })
                      }
                      className="w-44 accent-[#2962FF] cursor-pointer"
                    />
                    <span className="text-[12px] tabular-nums w-10 text-right">
                      {appearance.topMarginPct ?? 10}%
                    </span>
                  </SettingRow>

                  <SettingRow label={t(locale, 'settings.bottomMargin')}>
                    <input
                      type="range"
                      min={2}
                      max={35}
                      step={1}
                      value={appearance.bottomMarginPct ?? 10}
                      onChange={(e) =>
                        onAppearanceChange({
                          bottomMarginPct: parseInt(e.target.value, 10),
                        })
                      }
                      className="w-44 accent-[#2962FF] cursor-pointer"
                    />
                    <span className="text-[12px] tabular-nums w-10 text-right">
                      {appearance.bottomMarginPct ?? 10}%
                    </span>
                  </SettingRow>

                  <SettingRow label={t(locale, 'settings.rightOffset')}>
                    <input
                      type="range"
                      min={0}
                      max={40}
                      step={1}
                      value={appearance.rightOffsetBars ?? 10}
                      onChange={(e) =>
                        onAppearanceChange({
                          rightOffsetBars: parseInt(e.target.value, 10),
                        })
                      }
                      className="w-44 accent-[#2962FF] cursor-pointer"
                    />
                    <span className="text-[12px] tabular-nums w-10 text-right">
                      {appearance.rightOffsetBars ?? 10}
                    </span>
                  </SettingRow>
                </div>
              </>
            )}

            {/* TAB 4: CANVAS /版面 */}
            {tab === 'canvas' && (
              <>
                <div className="flex flex-col gap-3">
                  <SectionTitle title={t(locale, 'settings.sectionCanvasStyle')} />

                  <SettingRow label={t(locale, 'settings.language')}>
                    <CustomSelect<Locale>
                      value={locale}
                      onChange={(nextLocale) =>
                        onAppearanceChange({ locale: nextLocale })
                      }
                      className="w-56"
                      ariaLabel={t(locale, 'settings.language')}
                      options={[
                        { value: 'zh-CN', label: '简体中文' },
                        { value: 'en-US', label: 'English' },
                      ]}
                    />
                  </SettingRow>

                  {/* Font Family Picker (including offline bundled LXGW WenKai) */}
                  <div className="flex flex-col gap-2">
                    <span
                      className="text-[13px] font-medium"
                      style={{ color: 'var(--tv-text)' }}
                    >
                      {t(locale, 'settings.fontFamily')}
                    </span>
                    <div className="grid grid-cols-3 gap-2">
                      {(
                        [
                          {
                            id: 'lxgw-wenkai' as FontFamilyPreset,
                            sample: isZh ? '霞鹜文楷 · 123.45' : 'LXGW WenKai · 123.45',
                          },
                          {
                            id: 'system' as FontFamilyPreset,
                            sample: isZh ? '系统默认 · 123.45' : 'System UI · 123.45',
                          },
                          {
                            id: 'inter' as FontFamilyPreset,
                            sample: 'Inter Sans · 123.45',
                          },
                          {
                            id: 'jetbrains-mono' as FontFamilyPreset,
                            sample: 'JetBrains · 123.45',
                          },
                          {
                            id: 'yahei' as FontFamilyPreset,
                            sample: isZh ? '微软雅黑 · 123.45' : 'YaHei UI · 123.45',
                          },
                          {
                            id: 'serif' as FontFamilyPreset,
                            sample: isZh ? '衬线宋体 · 123.45' : 'Serif · 123.45',
                          },
                        ] as const
                      ).map((fp) => {
                        const active = (appearance.fontFamily ?? 'system') === fp.id;
                        const stack = resolveFontStack(fp.id);
                        return (
                          <button
                            key={fp.id}
                            type="button"
                            onClick={() => onAppearanceChange({ fontFamily: fp.id })}
                            className="px-2.5 py-2 rounded-md flex flex-col gap-0.5 text-left cursor-pointer transition-colors"
                            style={{
                              fontFamily: stack.ui,
                              backgroundColor: active
                                ? 'var(--tv-accent-soft)'
                                : 'var(--tv-glass-subtle)',
                              border: active
                                ? '1px solid var(--tv-accent)'
                                : '1px solid var(--tv-border)',
                              color: 'var(--tv-text)',
                            }}
                          >
                            <span className="text-[12.5px] font-semibold truncate">
                              {t(locale, `settings.font.${fp.id}`)}
                            </span>
                            <span
                              className="text-[11px] truncate"
                              style={{ color: 'var(--tv-text-sec)' }}
                            >
                              {fp.sample}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-2.5 mt-1">
                    {themeOptions.map((opt) => {
                      const active =
                        opt.mode === 'light' ? theme === 'light' : theme !== 'light';
                      return (
                        <button
                          key={opt.mode}
                          type="button"
                          onClick={() => {
                            onThemeChange(opt.mode);
                            if (appearance.customBgColor) {
                              onAppearanceChange({ customBgColor: '' });
                            }
                          }}
                          className="p-2.5 rounded-md flex flex-col gap-1 text-left cursor-pointer transition-colors"
                          style={{
                            backgroundColor: active ? 'var(--tv-accent-soft)' : 'var(--tv-glass-subtle)',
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
                            <span className="text-[13px] font-semibold">{opt.label}</span>
                          </div>
                          <span className="text-[11px] tabular-nums" style={{ color: 'var(--tv-text-sec)' }}>
                            {opt.desc}
                          </span>
                        </button>
                      );
                    })}
                  </div>

                  <SettingRow label={t(locale, 'settings.animationSpeed')}>
                    <div className="grid grid-cols-4 gap-2 w-64">
                      {ANIMATION_SPEED_OPTIONS.map((opt) => {
                        const active = (appearance.animationSpeed ?? 'normal') === opt.id;
                        return (
                          <button
                            key={opt.id}
                            type="button"
                            onClick={() => onAppearanceChange({ animationSpeed: opt.id })}
                            className={`tv-option-card h-8 px-2 text-[12.5px] font-medium flex items-center justify-center ${
                              active ? 'is-selected' : ''
                            }`}
                          >
                            {t(locale, opt.labelKey)}
                          </button>
                        );
                      })}
                    </div>
                  </SettingRow>

                  <SettingRow label={t(locale, 'settings.customBg')}>
                    <input
                      type="color"
                      value={effBg}
                      onChange={(e) =>
                        onAppearanceChange({ customBgColor: e.target.value })
                      }
                      className="w-9 h-8 p-0.5 rounded border cursor-pointer bg-transparent"
                      style={{ borderColor: 'var(--tv-border)' }}
                    />
                    {appearance.customBgColor && (
                      <button
                        type="button"
                        onClick={() => onAppearanceChange({ customBgColor: '' })}
                        className="tv-btn h-8 px-3 text-[12px]"
                        style={{ border: '1px solid var(--tv-border)' }}
                      >
                        {t(locale, 'settings.resetBg')}
                      </button>
                    )}
                  </SettingRow>
                </div>

                {/* Grid & Crosshair */}
                <div
                  className="flex flex-col gap-3 pt-4"
                  style={{ borderTop: '1px solid var(--tv-border)' }}
                >
                  <SectionTitle title={t(locale, 'settings.sectionGridCrosshair')} />

                  <SettingRow label={t(locale, 'settings.gridMode')}>
                    <CustomSelect<GridMode>
                      value={
                        appearance.showGrid === false
                          ? 'none'
                          : (appearance.gridMode ?? 'both')
                      }
                      onChange={(gm) => {
                        onAppearanceChange({
                          gridMode: gm,
                          showGrid: gm !== 'none',
                        });
                      }}
                      className="w-44"
                      ariaLabel={t(locale, 'settings.gridMode')}
                      options={gridModes}
                    />
                  </SettingRow>

                  <SettingRow label={t(locale, 'settings.gridStyle')}>
                    <CustomSelect<LineDashStyle>
                      value={appearance.gridStyle ?? 'solid'}
                      onChange={(st) =>
                        onAppearanceChange({
                          gridStyle: st,
                        })
                      }
                      className="w-36"
                      ariaLabel={t(locale, 'settings.gridStyle')}
                      options={dashStyles}
                    />
                    <input
                      type="color"
                      value={effGridColor}
                      onChange={(e) => onAppearanceChange({ gridColor: e.target.value })}
                      className="w-9 h-8 p-0.5 rounded border cursor-pointer bg-transparent"
                      style={{ borderColor: 'var(--tv-border)' }}
                    />
                  </SettingRow>

                  <CheckRow
                    label={t(locale, 'settings.crosshairShow')}
                    checked={appearance.crosshairVisible ?? true}
                    onChange={(val) => onAppearanceChange({ crosshairVisible: val })}
                  />

                  <SettingRow label={t(locale, 'settings.crosshairLine')}>
                    <CustomSelect<LineDashStyle>
                      disabled={!(appearance.crosshairVisible ?? true)}
                      value={appearance.crosshairStyle ?? 'dashed'}
                      onChange={(st) =>
                        onAppearanceChange({
                          crosshairStyle: st,
                        })
                      }
                      className="w-32"
                      ariaLabel={t(locale, 'settings.crosshairLine')}
                      options={dashStyles}
                    />
                    <CustomSelect<number>
                      disabled={!(appearance.crosshairVisible ?? true)}
                      value={appearance.crosshairWidth ?? 1}
                      onChange={(w) =>
                        onAppearanceChange({
                          crosshairWidth: w,
                        })
                      }
                      className="w-24 tabular-nums"
                      ariaLabel={t(locale, 'settings.crosshairLine')}
                      options={[
                        { value: 1, label: '1px' },
                        { value: 2, label: '2px' },
                        { value: 3, label: '3px' },
                      ]}
                    />
                    <input
                      type="color"
                      disabled={!(appearance.crosshairVisible ?? true)}
                      value={effCrosshairColor}
                      onChange={(e) =>
                        onAppearanceChange({ crosshairColor: e.target.value })
                      }
                      className="w-9 h-8 p-0.5 rounded border cursor-pointer bg-transparent disabled:opacity-40"
                      style={{ borderColor: 'var(--tv-border)' }}
                    />
                  </SettingRow>
                </div>

                {/* Watermark */}
                <div
                  className="flex flex-col gap-2.5 pt-4"
                  style={{ borderTop: '1px solid var(--tv-border)' }}
                >
                  <CheckRow
                    label={t(locale, 'settings.showWatermark')}
                    checked={appearance.showWatermark}
                    onChange={(val) => onAppearanceChange({ showWatermark: val })}
                  />
                  {appearance.showWatermark && (
                    <SettingRow label={t(locale, 'settings.watermarkOpacity')}>
                      <input
                        type="range"
                        min={0.02}
                        max={0.2}
                        step={0.01}
                        value={appearance.watermarkOpacity ?? 0.08}
                        onChange={(e) =>
                          onAppearanceChange({
                            watermarkOpacity: parseFloat(e.target.value),
                          })
                        }
                        className="w-44 accent-[#2962FF] cursor-pointer"
                      />
                      <span className="text-[12px] tabular-nums w-10 text-right">
                        {Math.round((appearance.watermarkOpacity ?? 0.08) * 100)}%
                      </span>
                    </SettingRow>
                  )}
                </div>

                {/* User Profile & Snapshot Signature */}
                <div
                  className="flex flex-col gap-3 pt-4"
                  style={{ borderTop: '1px solid var(--tv-border)' }}
                >
                  <SectionTitle title={t(locale, 'settings.sectionProfile')} />

                  <SettingRow label={t(locale, 'settings.userName')}>
                    <input
                      type="text"
                      value={appearance.userName ?? ''}
                      onChange={(e) => onAppearanceChange({ userName: e.target.value })}
                      placeholder={t(locale, 'settings.userNamePlaceholder')}
                      className="tv-input w-56"
                    />
                  </SettingRow>

                  <SettingRow label={t(locale, 'settings.userAvatar')}>
                    <div className="flex items-center gap-2.5">
                      {appearance.userAvatarDataUrl ? (
                        <img
                          src={appearance.userAvatarDataUrl}
                          alt={appearance.userName || 'Avatar'}
                          className="w-9 h-9 rounded-full object-cover shrink-0"
                          style={{ border: '1px solid var(--tv-border)' }}
                        />
                      ) : (
                        <span
                          className="w-9 h-9 rounded-full flex items-center justify-center text-[13px] font-bold shrink-0"
                          style={{
                            backgroundColor: 'var(--tv-accent-soft)',
                            color: 'var(--tv-accent)',
                            border: '1px solid var(--tv-border)',
                          }}
                        >
                          {(appearance.userName?.trim()[0] || 'T').toUpperCase()}
                        </span>
                      )}
                      <button
                        type="button"
                        onClick={() => avatarInputRef.current?.click()}
                        className="tv-btn h-8 px-3 text-[12.5px]"
                        style={{ border: '1px solid var(--tv-border)' }}
                      >
                        {t(locale, 'settings.uploadAvatar')}
                      </button>
                      {appearance.userAvatarDataUrl && (
                        <button
                          type="button"
                          onClick={() => onAppearanceChange({ userAvatarDataUrl: '' })}
                          className="tv-btn h-8 px-2.5 text-[12.5px]"
                          style={{
                            border: '1px solid var(--tv-border)',
                            color: 'var(--tv-down)',
                          }}
                        >
                          {t(locale, 'settings.clearAvatar')}
                        </button>
                      )}
                      <input
                        ref={avatarInputRef}
                        type="file"
                        accept="image/*"
                        className="hidden"
                        onChange={handleAvatarUpload}
                      />
                    </div>
                  </SettingRow>

                  <CheckRow
                    label={t(locale, 'settings.includeAvatarInSnapshot')}
                    checked={appearance.includeAvatarInSnapshot ?? true}
                    onChange={(val) =>
                      onAppearanceChange({ includeAvatarInSnapshot: val })
                    }
                  />
                </div>
              </>
            )}

            {/* TAB 5: TRADING */}
            {tab === 'trading' && (
              <div className="flex flex-col gap-3">
                <SectionTitle title={t(locale, 'settings.tabTrading')} />
                <div
                  className="p-3.5 rounded-lg flex items-center justify-between gap-3"
                  style={{
                    backgroundColor: 'var(--tv-glass-subtle)',
                    border: '1px solid var(--tv-glass-border)',
                  }}
                >
                  <div className="flex flex-col gap-0.5 min-w-0">
                    <span className="text-[13px] font-semibold">
                      {t(locale, 'exchange.settingsSection')}
                    </span>
                    <span className="text-[11.5px]" style={{ color: 'var(--tv-text-sec)' }}>
                      {t(locale, 'exchange.settingsSectionDesc')}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      useWorkspaceStore.getState().setExchangeModalOpen(true);
                    }}
                    className="tv-btn h-8 px-3.5 text-[12.5px] font-medium shrink-0"
                    style={{
                      backgroundColor: 'var(--tv-accent-soft)',
                      border: '1px solid var(--tv-accent)',
                      color: 'var(--tv-accent)',
                    }}
                  >
                    {t(locale, 'exchange.manageApi')}
                  </button>
                </div>
                <div
                  className="my-1 border-t"
                  style={{ borderColor: 'var(--tv-border)' }}
                />
                <CheckRow
                  label={t(locale, 'settings.showPositions')}
                  checked={appearance.showPositionsOnChart ?? true}
                  onChange={(val) => onAppearanceChange({ showPositionsOnChart: val })}
                />
                <div
                  className={`pl-6 ${
                    appearance.showPositionsOnChart === false ? 'opacity-50' : ''
                  }`}
                >
                  <CheckRow
                    label={t(locale, 'settings.strictPositionMatch')}
                    checked={appearance.strictPositionMatchOnChart ?? false}
                    onChange={(val) =>
                      onAppearanceChange({ strictPositionMatchOnChart: val })
                    }
                  />
                </div>
                <CheckRow
                  label={t(locale, 'settings.showOrders')}
                  checked={appearance.showOrdersOnChart ?? true}
                  onChange={(val) => onAppearanceChange({ showOrdersOnChart: val })}
                />
                <div
                  className="my-2 border-t"
                  style={{ borderColor: 'var(--tv-border)' }}
                />
                <CheckRow
                  label={t(locale, 'settings.showQuickTrade')}
                  checked={appearance.showQuickBuySellButtons ?? false}
                  onChange={(val) => onAppearanceChange({ showQuickBuySellButtons: val })}
                />
              </div>
            )}

            {/* TAB 6: ALERTS */}
            {tab === 'alerts' && (
              <div className="flex flex-col gap-3">
                <SectionTitle title={t(locale, 'settings.tabAlerts')} />
                <CheckRow
                  label={t(locale, 'settings.showAlerts')}
                  checked={appearance.showAlertsOnChart ?? true}
                  onChange={(val) => onAppearanceChange({ showAlertsOnChart: val })}
                />
                <p className="text-[12.5px] m-0" style={{ color: 'var(--tv-text-sec)' }}>
                  {isZh
                    ? '可在右侧「价格警报」面板或右键图表菜单快速创建与管理价格穿越/波动警报规则。'
                    : 'Create and manage price crossing or volatility alert rules from the right Alerts panel or chart context menu.'}
                </p>
              </div>
            )}

            {/* TAB 7: ENGINE & NETWORK */}
            {tab === 'engine' && (
              <>
                <div className="flex flex-col gap-2.5">
                  <SectionTitle title={t(locale, 'settings.backend')} />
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
                            backgroundColor: active ? 'var(--tv-accent-soft)' : 'var(--tv-glass-subtle)',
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

                {/* Data Source & Proxy */}
                <div
                  className="flex flex-col gap-3 pt-4"
                  style={{ borderTop: '1px solid var(--tv-border)' }}
                >
                  <SectionTitle title={isZh ? '行情数据源' : 'Market Data Source'} />
                  {dataSource === 'mock' && (
                    <div
                      className="px-3 py-2 rounded-md text-[12px] flex items-center justify-between gap-2"
                      style={{
                        backgroundColor: 'var(--tv-accent-soft)',
                        border: '1px solid var(--tv-accent)',
                        color: 'var(--tv-text)',
                      }}
                    >
                      <span>{t(locale, 'settings.devMockActiveHint')}</span>
                    </div>
                  )}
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
                            backgroundColor: active ? 'var(--tv-accent-soft)' : 'var(--tv-glass-subtle)',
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

                  <label className="flex flex-col gap-1.5 mt-1">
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
                </div>
              </>
            )}

            {/* TAB 8: ORDERFLOW SERVER */}
            {tab === 'orderflow' && (
              <>
                <div className="flex flex-col gap-2.5">
                  <SectionTitle title={t(locale, 'settings.tabOrderflow')} />
                  {orderflowConnection.mode === 'mock' && (
                    <div
                      className="px-3 py-2 rounded-md text-[12px]"
                      style={{
                        backgroundColor: 'var(--tv-accent-soft)',
                        border: '1px solid var(--tv-accent)',
                        color: 'var(--tv-text)',
                      }}
                    >
                      {t(locale, 'settings.devOrderflowMockActiveHint')}
                    </div>
                  )}
                  <div className="flex flex-col gap-2">
                    {(
                      [
                        {
                          mode: 'off' as OrderflowSourceMode,
                          titleKey: 'orderflow.modeOff',
                          descKey: 'orderflow.modeOffDesc',
                        },
                        {
                          mode: 'server' as OrderflowSourceMode,
                          titleKey: 'orderflow.modeServer',
                          descKey: 'orderflow.modeServerDesc',
                        },
                      ] as const
                    ).map((item) => {
                      const active = orderflowConnection.mode === item.mode;
                      return (
                        <button
                          key={item.mode}
                          type="button"
                          onClick={() => {
                            onOrderflowConnectionChange({ mode: item.mode });
                            setTestError(null);
                            setTestLatencyMs(null);
                          }}
                          className="p-3 rounded-md flex items-center justify-between text-left cursor-pointer"
                          style={{
                            backgroundColor: active ? 'var(--tv-accent-soft)' : 'var(--tv-glass-subtle)',
                            border: active
                              ? '1px solid var(--tv-accent)'
                              : '1px solid var(--tv-border)',
                            color: 'var(--tv-text)',
                          }}
                        >
                          <div className="flex flex-col gap-0.5 pr-3">
                            <span className="text-[13.5px] font-semibold">
                              {t(locale, item.titleKey)}
                            </span>
                            <span className="text-[12px]" style={{ color: 'var(--tv-text-sec)' }}>
                              {t(locale, item.descKey)}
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
                  className="pt-3 flex flex-col gap-3"
                  style={{ borderTop: '1px solid var(--tv-border)' }}
                >
                  <label className="flex flex-col gap-1.5">
                    <span
                      className="text-[13px] font-medium"
                      style={{
                        color:
                          orderflowConnection.mode === 'server'
                            ? 'var(--tv-text)'
                            : 'var(--tv-text-sec)',
                      }}
                    >
                      {t(locale, 'orderflow.endpointUrl')}
                    </span>
                    <input
                      type="text"
                      value={orderflowConnection.endpointUrl}
                      disabled={orderflowConnection.mode !== 'server'}
                      onChange={(e) =>
                        onOrderflowConnectionChange({ endpointUrl: e.target.value })
                      }
                      placeholder={t(locale, 'orderflow.endpointPlaceholder')}
                      className="tv-input w-full tabular-nums disabled:opacity-50"
                    />
                  </label>

                  <div className="flex flex-col gap-1.5">
                    <span
                      className="text-[13px] font-medium"
                      style={{
                        color:
                          orderflowConnection.mode === 'server'
                            ? 'var(--tv-text)'
                            : 'var(--tv-text-sec)',
                      }}
                    >
                      {t(locale, 'orderflow.apiKey')}
                    </span>
                    <div className="flex items-center gap-2">
                      <input
                        type={showApiKey ? 'text' : 'password'}
                        value={orderflowConnection.apiKey ?? ''}
                        disabled={orderflowConnection.mode !== 'server'}
                        onChange={(e) =>
                          onOrderflowConnectionChange({ apiKey: e.target.value })
                        }
                        placeholder={t(locale, 'orderflow.apiKeyPlaceholder')}
                        className="tv-input flex-1 tabular-nums disabled:opacity-50"
                      />
                      <button
                        type="button"
                        disabled={orderflowConnection.mode !== 'server'}
                        onClick={() => setShowApiKey((prev) => !prev)}
                        className="tv-btn px-2.5 h-[34px]"
                        style={{ border: '1px solid var(--tv-border)' }}
                        aria-label={showApiKey ? 'Hide API Key' : 'Show API Key'}
                      >
                        {showApiKey ? <IconEyeOff size={15} /> : <IconEye size={15} />}
                      </button>
                    </div>
                  </div>

                  <div className="flex items-center justify-between gap-3 pt-1 flex-wrap">
                    <button
                      type="button"
                      disabled={
                        testingOrderflow ||
                        orderflowConnection.mode === 'off' ||
                        (orderflowConnection.mode === 'server' &&
                          !orderflowConnection.endpointUrl.trim())
                      }
                      onClick={() => void handleTestOrderflowConnection()}
                      className="tv-btn px-4 text-[13px] font-semibold"
                      style={{
                        backgroundColor: 'var(--tv-accent)',
                        color: '#ffffff',
                      }}
                    >
                      {testingOrderflow
                        ? t(locale, 'orderflow.testing')
                        : t(locale, 'orderflow.testConnection')}
                    </button>

                    {(testError || testedCapabilities) && (
                      <div className="flex items-center gap-2 text-[12px] tabular-nums">
                        {testError ? (
                          <span
                            className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded font-semibold"
                            style={{
                              backgroundColor: 'rgba(242, 54, 69, 0.14)',
                              color: 'var(--tv-down)',
                            }}
                          >
                            <span
                              className="w-2 h-2 rounded-full"
                              style={{ backgroundColor: 'var(--tv-down)' }}
                            />
                            {t(locale, 'orderflow.connFailed')}
                            {testLatencyMs !== null ? ` · ${testLatencyMs}ms` : ''}
                          </span>
                        ) : (
                          testedCapabilities && (
                            <span
                              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded font-semibold"
                              style={{
                                backgroundColor:
                                  testedCapabilities.status === 'ok'
                                    ? 'rgba(8, 153, 129, 0.14)'
                                    : 'rgba(245, 158, 11, 0.14)',
                                color:
                                  testedCapabilities.status === 'ok'
                                    ? 'var(--tv-up)'
                                    : '#f59e0b',
                              }}
                            >
                              <span
                                className="w-2 h-2 rounded-full"
                                style={{
                                  backgroundColor:
                                    testedCapabilities.status === 'ok'
                                      ? 'var(--tv-up)'
                                      : '#f59e0b',
                                }}
                              />
                              {t(
                                locale,
                                testedCapabilities.status === 'ok'
                                  ? 'orderflow.connOk'
                                  : 'orderflow.connDegraded',
                              )}
                              {testLatencyMs !== null ? ` · ${testLatencyMs}ms` : ''}
                              {` · v${testedCapabilities.version ?? '—'}`}
                            </span>
                          )
                        )}
                      </div>
                    )}
                  </div>

                  {testError && (
                    <div
                      className="p-2.5 rounded text-[12px] break-all"
                      style={{
                        backgroundColor: 'rgba(242, 54, 69, 0.08)',
                        border: '1px solid rgba(242, 54, 69, 0.35)',
                        color: 'var(--tv-down)',
                      }}
                    >
                      {testError}
                    </div>
                  )}
                </div>

                {testedCapabilities && (
                  <>
                    <div
                      className="pt-3 flex flex-col gap-2.5"
                      style={{ borderTop: '1px solid var(--tv-border)' }}
                    >
                      <SectionTitle title={t(locale, 'orderflow.exchangeHealth')} />
                      <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                        {(Array.isArray(testedCapabilities.exchangeHealth)
                          ? testedCapabilities.exchangeHealth
                          : []
                        ).map((item) => (
                          <div
                            key={item.exchange}
                            className="p-2.5 rounded-md flex flex-col gap-1"
                            style={{
                              backgroundColor: 'var(--tv-glass-subtle)',
                              border: '1px solid var(--tv-border)',
                            }}
                          >
                            <div className="flex items-center justify-between gap-1.5">
                              <span className="flex items-center gap-1.5 text-[12.5px] font-semibold capitalize">
                                <span
                                  className="w-2 h-2 rounded-full shrink-0"
                                  style={{
                                    backgroundColor: item.online
                                      ? 'var(--tv-up)'
                                      : 'var(--tv-down)',
                                  }}
                                />
                                {item.exchange}
                              </span>
                              {item.latencyMs !== undefined && (
                                <span
                                  className="text-[11px] tabular-nums"
                                  style={{ color: 'var(--tv-text-sec)' }}
                                >
                                  {item.latencyMs}ms
                                </span>
                              )}
                            </div>
                            <span
                              className="text-[11px] uppercase tracking-wide"
                              style={{ color: 'var(--tv-text-sec)' }}
                            >
                              {(Array.isArray(item.marketTypes)
                                ? item.marketTypes
                                : []
                              ).join(' / ') || '—'}
                            </span>
                          </div>
                        ))}
                      </div>
                    </div>

                    {testedCapabilities.quota && (
                      <div
                        className="pt-3 flex flex-col gap-2"
                        style={{ borderTop: '1px solid var(--tv-border)' }}
                      >
                        <SectionTitle title={t(locale, 'orderflow.quota')} />
                        <div className="grid grid-cols-3 gap-2">
                          <div
                            className="p-2.5 rounded-md flex flex-col gap-0.5"
                            style={{
                              backgroundColor: 'var(--tv-glass-subtle)',
                              border: '1px solid var(--tv-border)',
                            }}
                          >
                            <span className="text-[11px]" style={{ color: 'var(--tv-text-sec)' }}>
                              {t(locale, 'orderflow.quotaTier')}
                            </span>
                            <span className="text-[13px] font-semibold uppercase">
                              {testedCapabilities.quota.tier}
                            </span>
                          </div>
                          <div
                            className="p-2.5 rounded-md flex flex-col gap-0.5"
                            style={{
                              backgroundColor: 'var(--tv-glass-subtle)',
                              border: '1px solid var(--tv-border)',
                            }}
                          >
                            <span className="text-[11px]" style={{ color: 'var(--tv-text-sec)' }}>
                              {t(locale, 'orderflow.quotaHistory')}
                            </span>
                            <span className="text-[13px] font-semibold tabular-nums">
                              {testedCapabilities.quota.maxHistoryDays}d
                            </span>
                          </div>
                          <div
                            className="p-2.5 rounded-md flex flex-col gap-0.5"
                            style={{
                              backgroundColor: 'var(--tv-glass-subtle)',
                              border: '1px solid var(--tv-border)',
                            }}
                          >
                            <span className="text-[11px]" style={{ color: 'var(--tv-text-sec)' }}>
                              {t(locale, 'orderflow.quotaRpm')}
                            </span>
                            <span className="text-[13px] font-semibold tabular-nums">
                              {testedCapabilities.quota.rpmLimit}
                            </span>
                          </div>
                        </div>
                      </div>
                    )}
                  </>
                )}
              </>
            )}
            {/* TAB 9: DEVELOPER SETTINGS */}
            {tab === 'developer' && (
              <>
                <div
                  className="px-3.5 py-2.5 rounded-lg text-[12.5px] leading-relaxed"
                  style={{
                    backgroundColor: 'var(--tv-glass-subtle)',
                    border: '1px solid var(--tv-glass-border)',
                    color: 'var(--tv-text-sec)',
                  }}
                >
                  {t(locale, 'settings.devNotice')}
                </div>

                {/* Dev Market Datafeed Mock */}
                <div className="flex flex-col gap-2.5">
                  <SectionTitle title={t(locale, 'settings.devMarketMock')} />
                  <button
                    type="button"
                    onClick={() =>
                      onDataSourceChange(dataSource === 'mock' ? 'binance' : 'mock')
                    }
                    className={`tv-option-card p-3.5 flex items-center justify-between text-left ${
                      dataSource === 'mock' ? 'is-selected' : ''
                    }`}
                  >
                    <div className="flex flex-col gap-0.5 pr-3">
                      <span className="text-[13.5px] font-semibold">
                        {t(locale, 'topbar.sourceLabel.mock')}
                      </span>
                      <span className="text-[12px]" style={{ color: 'var(--tv-text-sec)' }}>
                        {isZh
                          ? '确定性本地合成行情生成器（支持 50k 离线实时模拟）'
                          : 'Deterministic local synthetic market generator (50k offline bars)'}
                      </span>
                    </div>
                    <span
                      className="text-[11.5px] font-semibold px-2 py-0.5 rounded shrink-0"
                      style={{
                        color:
                          dataSource === 'mock'
                            ? 'var(--tv-accent)'
                            : 'var(--tv-text-sec)',
                      }}
                    >
                      {dataSource === 'mock'
                        ? isZh
                          ? '当前启用'
                          : 'Active'
                        : isZh
                          ? '未启用'
                          : 'Off'}
                    </span>
                  </button>
                </div>

                {/* Dev Orderflow Mock */}
                <div
                  className="flex flex-col gap-2.5 pt-4"
                  style={{ borderTop: '1px solid var(--tv-border)' }}
                >
                  <SectionTitle title={t(locale, 'settings.devOrderflowMock')} />
                  <button
                    type="button"
                    onClick={() => {
                      onOrderflowConnectionChange({
                        mode: orderflowConnection.mode === 'mock' ? 'off' : 'mock',
                      });
                      setTestError(null);
                      setTestLatencyMs(null);
                    }}
                    className={`tv-option-card p-3.5 flex items-center justify-between text-left ${
                      orderflowConnection.mode === 'mock' ? 'is-selected' : ''
                    }`}
                  >
                    <div className="flex flex-col gap-0.5 pr-3">
                      <span className="text-[13.5px] font-semibold">
                        {t(locale, 'orderflow.modeMock')}
                      </span>
                      <span className="text-[12px]" style={{ color: 'var(--tv-text-sec)' }}>
                        {t(locale, 'orderflow.modeMockDesc')}
                      </span>
                    </div>
                    <span
                      className="text-[11.5px] font-semibold px-2 py-0.5 rounded shrink-0"
                      style={{
                        color:
                          orderflowConnection.mode === 'mock'
                            ? 'var(--tv-accent)'
                            : 'var(--tv-text-sec)',
                      }}
                    >
                      {orderflowConnection.mode === 'mock'
                        ? isZh
                          ? '当前启用'
                          : 'Active'
                        : isZh
                          ? '未启用'
                          : 'Off'}
                    </span>
                  </button>
                </div>

                {/* Dev Telemetry & 50k Benchmark */}
                <div
                  className="flex flex-col gap-3 pt-4"
                  style={{ borderTop: '1px solid var(--tv-border)' }}
                >
                  <SectionTitle title={t(locale, 'settings.devBenchmark')} />
                  <div
                    className="p-3.5 rounded-md flex flex-col gap-3"
                    style={{
                      backgroundColor: 'var(--tv-glass-subtle)',
                      border: '1px solid var(--tv-border)',
                    }}
                  >
                    <div className="flex items-center justify-between">
                      <SectionTitle title={t(locale, 'settings.telemetry')} />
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
                </div>
              </>
            )}

            {/* TAB: SKIN */}
            {tab === 'skin' && (
              <>
                <div className="flex flex-col gap-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[13px] font-semibold">
                      {isZh ? '快速切换皮肤' : 'Quick Skin Switcher'}
                    </span>
                    <span className="text-[12px]" style={{ color: 'var(--tv-text-sec)' }}>
                      {isZh ? `共 ${skinCards.length} 款` : `${skinCards.length} available`}
                    </span>
                  </div>
                  <div className="grid grid-cols-2 gap-2.5">
                    {skinCards.map((card) => {
                      const active = card.id === activeSkinId;
                      return (
                        <button
                          key={card.id}
                          type="button"
                          onClick={() => {
                            void selectSkin(card.id);
                          }}
                          className="rounded-lg p-3 text-left flex flex-col gap-2 cursor-pointer transition-colors"
                          style={{
                            backgroundColor: active ? 'var(--tv-hover)' : 'var(--tv-glass-subtle)',
                            border: `1px solid ${active ? 'var(--tv-accent)' : 'var(--tv-border)'}`,
                          }}
                        >
                          <div
                            className="h-9 w-full rounded-md overflow-hidden flex items-center gap-1.5 px-2.5"
                            style={{
                              backgroundColor: card.bg,
                              border: '1px solid rgba(128,128,128,0.2)',
                            }}
                          >
                            <span
                              className="w-5 h-5 rounded-sm shrink-0"
                              style={{ backgroundColor: card.surface, border: '1px solid rgba(128,128,128,0.25)' }}
                            />
                            <span
                              className="w-5 h-2 rounded-full shrink-0"
                              style={{ backgroundColor: card.accent }}
                            />
                            <span className="flex-1" />
                            <span
                              className="w-1.5 h-5 rounded-sm shrink-0"
                              style={{ backgroundColor: card.up }}
                            />
                            <span
                              className="w-1.5 h-4 rounded-sm shrink-0"
                              style={{ backgroundColor: card.down }}
                            />
                          </div>
                          <div className="flex items-start justify-between gap-2 min-w-0">
                            <div className="flex flex-col min-w-0">
                              <span
                                className="text-[13px] font-semibold truncate"
                                style={{ color: 'var(--tv-text)' }}
                              >
                                {card.name}
                              </span>
                              <span
                                className="text-[11.5px] truncate"
                                style={{ color: 'var(--tv-text-sec)' }}
                              >
                                {card.author}
                              </span>
                            </div>
                            {active && (
                              <span
                                className="text-[10.5px] font-semibold px-1.5 py-0.5 rounded shrink-0 text-white"
                                style={{ backgroundColor: 'var(--tv-accent)' }}
                              >
                                {isZh ? '当前' : 'Active'}
                              </span>
                            )}
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div
                  className="pt-4 flex flex-col gap-2.5"
                  style={{ borderTop: '1px solid var(--tv-border)' }}
                >
                  <span className="text-[13px] font-semibold">
                    {isZh ? '皮肤工坊与快捷操作' : 'Skin Studio & Actions'}
                  </span>
                  <div className="grid grid-cols-2 gap-2.5">
                    <button
                      type="button"
                      onClick={() => {
                        setStudioOpen(true, 'library');
                        onClose();
                      }}
                      className="tv-btn h-10 px-3.5 text-[13px] font-semibold text-white justify-center"
                      style={{ backgroundColor: 'var(--tv-accent)' }}
                    >
                      {isZh ? '打开完整皮肤工坊' : 'Open Skin Studio'}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setLayoutEditMode(true);
                        onClose();
                      }}
                      className="tv-btn h-10 px-3.5 text-[13px] font-medium justify-center"
                      style={{
                        border: '1px solid var(--tv-border)',
                        color: 'var(--tv-text)',
                      }}
                    >
                      {isZh ? '进入自由网格编辑' : 'Edit Free-Grid Layout'}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        void reloadActiveSkin();
                      }}
                      className="tv-btn h-9 px-3.5 text-[12.5px] justify-center"
                      style={{
                        border: '1px solid var(--tv-border)',
                        color: 'var(--tv-text)',
                      }}
                    >
                      {isZh ? '热重载' : 'Hot Reload'}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        void exportSkinAsTskin(activeSkinId);
                      }}
                      className="tv-btn h-9 px-3.5 text-[12.5px] justify-center"
                      style={{
                        border: '1px solid var(--tv-border)',
                        color: 'var(--tv-text)',
                      }}
                    >
                      {isZh ? '导出当前 .tskin' : 'Export Active .tskin'}
                    </button>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      void exportDefaultTemplate();
                    }}
                    className="tv-btn h-9 px-3.5 text-[12.5px] justify-center w-full"
                    style={{
                      border: '1px solid var(--tv-border)',
                      color: 'var(--tv-text-sec)',
                    }}
                  >
                    {isZh ? '导出默认模板 .tskin' : 'Export Default Template .tskin'}
                  </button>
                </div>
              </>
            )}
            </div>
          </div>
        </div>

        {/* Footer: Reset Defaults on left, Cancel + Confirm on right (TradingView layout) */}
        <div
          className="px-6 py-3.5 flex items-center justify-between shrink-0"
          style={{ borderTop: '1px solid var(--tv-border)' }}
        >
          <div>
            {onResetAppearance && (
              <button
                type="button"
                onClick={onResetAppearance}
                className="tv-btn px-3 text-[13px]"
                style={{
                  color: 'var(--tv-text-sec)',
                  border: '1px solid var(--tv-border)',
                }}
              >
                {t(locale, 'settings.resetDefaults')}
              </button>
            )}
          </div>
          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={() => {
                if (open) handleCancel();
              }}
              className="tv-btn px-4 text-[13px]"
              style={{ border: '1px solid var(--tv-border)' }}
            >
              {t(locale, 'common.cancel')}
            </button>
            <button
              type="button"
              onClick={onClose}
              className="tv-btn px-5 text-[13px] font-semibold"
              style={{
                backgroundColor: 'var(--tv-text)',
                color: 'var(--tv-bg)',
              }}
            >
              {t(locale, 'common.confirm')}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
