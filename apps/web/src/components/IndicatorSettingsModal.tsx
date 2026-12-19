import { useEffect, useMemo, useState } from 'react';
import type {
  BuiltinIndicatorType,
  IndicatorConfig,
  Locale,
  ScriptInputDef,
} from '@tradiya/shared';
import { t } from '../i18n/translations';
import { useAnimatedPresence, useRetainedValue } from '../hooks/useAnimatedPresence';
import { useWorkspaceStore } from '../stores/workspaceStore';
import { CustomSelect } from './CustomSelect';
import { IconClose } from './Icons';

export interface IndicatorSettingsModalProps {
  indicator: IndicatorConfig | null;
  locale?: Locale;
  onUpdateParams: (
    indicatorId: string,
    params: Record<string, number | string | boolean>,
    newName?: string,
  ) => void;
  onUpdateColors: (indicatorId: string, colors: Record<string, string>) => void;
  onUpdatePineInputs?: (
    indicatorId: string,
    overrides: Record<string, number | boolean | string>,
  ) => void;
  onClose: () => void;
}

type ModalTab = 'inputs' | 'style';

const PRICE_SOURCES = [
  'close',
  'open',
  'high',
  'low',
  'hl2',
  'hlc3',
  'ohlc4',
] as const;

const SOURCE_LABELS_ZH: Record<(typeof PRICE_SOURCES)[number], string> = {
  close: '收盘价 (close)',
  open: '开盘价 (open)',
  high: '最高价 (high)',
  low: '最低价 (low)',
  hl2: '高低均价 (hl2)',
  hlc3: '典型价 (hlc3)',
  ohlc4: '四价均值 (ohlc4)',
};

const SWATCH_PALETTE = [
  '#2962FF',
  '#FF9800',
  '#089981',
  '#F23645',
  '#AB47BC',
  '#E91E63',
  '#26A69A',
  '#7E57C2',
];

interface ParamSchemaItem {
  key: string;
  label: string;
  labelZh: string;
  kind: 'int' | 'float' | 'source' | 'bool';
  defaultValue: number | string | boolean;
  min?: number;
  max?: number;
  step?: number;
}

interface ColorSchemaItem {
  key: string;
  label: string;
  labelZh: string;
  defaultColor: string;
  legacyKeys?: string[];
}

const BUILTIN_PARAM_SCHEMA: Record<BuiltinIndicatorType, ParamSchemaItem[]> = {
  MA: [
    { key: 'period', label: 'Length', labelZh: '周期长度', kind: 'int', defaultValue: 20, min: 1, max: 500, step: 1 },
    { key: 'source', label: 'Source', labelZh: '数据源', kind: 'source', defaultValue: 'close' },
  ],
  EMA: [
    { key: 'period', label: 'Length', labelZh: '周期长度', kind: 'int', defaultValue: 50, min: 1, max: 500, step: 1 },
    { key: 'source', label: 'Source', labelZh: '数据源', kind: 'source', defaultValue: 'close' },
  ],
  WMA: [
    { key: 'period', label: 'Length', labelZh: '周期长度', kind: 'int', defaultValue: 20, min: 1, max: 500, step: 1 },
    { key: 'source', label: 'Source', labelZh: '数据源', kind: 'source', defaultValue: 'close' },
  ],
  BOLL: [
    { key: 'period', label: 'Length', labelZh: '周期长度', kind: 'int', defaultValue: 20, min: 1, max: 500, step: 1 },
    { key: 'mult', label: 'StdDev Multiplier', labelZh: '标准差倍数', kind: 'float', defaultValue: 2, min: 0.1, max: 10, step: 0.1 },
    { key: 'source', label: 'Source', labelZh: '数据源', kind: 'source', defaultValue: 'close' },
  ],
  VWAP: [
    { key: 'session', label: 'Reset on Daily Session', labelZh: '按日线交易时段重置', kind: 'bool', defaultValue: true },
  ],
  SAR: [
    { key: 'start', label: 'Start AF', labelZh: '初始加速因子', kind: 'float', defaultValue: 0.02, min: 0.001, max: 0.5, step: 0.005 },
    { key: 'inc', label: 'Increment', labelZh: '步长增量', kind: 'float', defaultValue: 0.02, min: 0.001, max: 0.5, step: 0.005 },
    { key: 'max', label: 'Max AF', labelZh: '最大加速因子', kind: 'float', defaultValue: 0.2, min: 0.01, max: 1, step: 0.01 },
  ],
  VOL: [
    { key: 'maPeriod', label: 'Volume MA Length', labelZh: '成交量均线周期', kind: 'int', defaultValue: 5, min: 1, max: 200, step: 1 },
  ],
  MACD: [
    { key: 'fast', label: 'Fast Length', labelZh: '快线周期', kind: 'int', defaultValue: 12, min: 1, max: 200, step: 1 },
    { key: 'slow', label: 'Slow Length', labelZh: '慢线周期', kind: 'int', defaultValue: 26, min: 1, max: 200, step: 1 },
    { key: 'signal', label: 'Signal Smoothing', labelZh: '信号线平滑周期', kind: 'int', defaultValue: 9, min: 1, max: 200, step: 1 },
    { key: 'source', label: 'Source', labelZh: '数据源', kind: 'source', defaultValue: 'close' },
  ],
  RSI: [
    { key: 'period', label: 'RSI Length', labelZh: 'RSI 周期', kind: 'int', defaultValue: 14, min: 1, max: 200, step: 1 },
    { key: 'source', label: 'Source', labelZh: '数据源', kind: 'source', defaultValue: 'close' },
  ],
  KDJ: [
    { key: 'n', label: 'Period (N)', labelZh: '周期 (N)', kind: 'int', defaultValue: 9, min: 1, max: 200, step: 1 },
    { key: 'm1', label: 'K Smoothing (M1)', labelZh: 'K 平滑 (M1)', kind: 'int', defaultValue: 3, min: 1, max: 100, step: 1 },
    { key: 'm2', label: 'D Smoothing (M2)', labelZh: 'D 平滑 (M2)', kind: 'int', defaultValue: 3, min: 1, max: 100, step: 1 },
  ],
  ATR: [
    { key: 'period', label: 'ATR Length', labelZh: 'ATR 周期', kind: 'int', defaultValue: 14, min: 1, max: 200, step: 1 },
  ],
  OBV: [],
};

const BUILTIN_COLOR_SCHEMA: Record<BuiltinIndicatorType, ColorSchemaItem[]> = {
  MA: [{ key: 'line', label: 'MA Line', labelZh: 'MA 均线', defaultColor: '#2962FF', legacyKeys: ['ma', 'primary'] }],
  EMA: [{ key: 'line', label: 'EMA Line', labelZh: 'EMA 均线', defaultColor: '#FF9800', legacyKeys: ['ema', 'primary'] }],
  WMA: [{ key: 'line', label: 'WMA Line', labelZh: 'WMA 均线', defaultColor: '#AB47BC', legacyKeys: ['wma', 'primary'] }],
  BOLL: [
    { key: 'upper', label: 'Upper Band', labelZh: '上轨 (Upper)', defaultColor: '#2962FF' },
    { key: 'basis', label: 'Basis (SMA)', labelZh: '中轨 (SMA)', defaultColor: '#FF6D00' },
    { key: 'lower', label: 'Lower Band', labelZh: '下轨 (Lower)', defaultColor: '#2962FF' },
    { key: 'fill', label: 'Band Fill', labelZh: '通道填充', defaultColor: '#2962FF' },
  ],
  VWAP: [{ key: 'line', label: 'VWAP Line', labelZh: 'VWAP 线', defaultColor: '#E91E63' }],
  SAR: [{ key: 'dots', label: 'SAR Dots', labelZh: 'SAR 转向点', defaultColor: '#2962FF' }],
  VOL: [{ key: 'ma', label: 'Volume MA Line', labelZh: '成交量均线', defaultColor: '#FF9800' }],
  MACD: [
    { key: 'macd', label: 'MACD Line', labelZh: 'MACD 快线', defaultColor: '#2962FF' },
    { key: 'signal', label: 'Signal Line', labelZh: '信号线 (DEA)', defaultColor: '#FF6D00' },
  ],
  RSI: [{ key: 'line', label: 'RSI Line', labelZh: 'RSI 曲线', defaultColor: '#7E57C2' }],
  KDJ: [
    { key: 'k', label: '%K Line', labelZh: '%K 线', defaultColor: '#2962FF' },
    { key: 'd', label: '%D Line', labelZh: '%D 线', defaultColor: '#FF9800' },
    { key: 'j', label: '%J Line', labelZh: '%J 线', defaultColor: '#E91E63' },
  ],
  ATR: [{ key: 'line', label: 'ATR Line', labelZh: 'ATR 曲线', defaultColor: '#EF5350' }],
  OBV: [{ key: 'line', label: 'OBV Line', labelZh: 'OBV 曲线', defaultColor: '#26A69A' }],
};

function formatIndicatorName(
  indicator: IndicatorConfig,
  params: Record<string, number | string | boolean>,
): string {
  switch (indicator.type) {
    case 'MA':
    case 'EMA':
    case 'WMA':
    case 'RSI':
    case 'ATR':
      return `${indicator.type} (${params.period ?? ''})`;
    case 'BOLL':
      return `BOLL (${params.period ?? 20}, ${params.mult ?? 2})`;
    case 'VOL':
      return `VOL (${params.maPeriod ?? 5})`;
    case 'MACD':
      return `MACD (${params.fast ?? 12}, ${params.slow ?? 26}, ${params.signal ?? 9})`;
    case 'KDJ':
      return `KDJ (${params.n ?? 9}, ${params.m1 ?? 3}, ${params.m2 ?? 3})`;
    case 'SAR':
      return `SAR (${params.start ?? 0.02}, ${params.inc ?? 0.02}, ${params.max ?? 0.2})`;
    default:
      return indicator.name;
  }
}

function buildInitialParams(indicator: IndicatorConfig): Record<string, number | string | boolean> {
  if (indicator.type === 'PINE_SCRIPT') {
    const out: Record<string, number | boolean | string> = {};
    for (const inp of indicator.scriptResult?.inputs ?? []) {
      out[inp.id] = indicator.params[inp.id] ?? inp.defaultValue;
    }
    return out;
  }
  const schema = BUILTIN_PARAM_SCHEMA[indicator.type] ?? [];
  const next: Record<string, number | string | boolean> = { ...indicator.params };
  for (const field of schema) {
    if (next[field.key] === undefined) {
      next[field.key] = field.defaultValue;
    }
  }
  return next;
}

function buildInitialColors(indicator: IndicatorConfig): Record<string, string> {
  const existing = indicator.colors ?? {};
  if (indicator.type === 'PINE_SCRIPT') {
    const out: Record<string, string> = { ...existing };
    for (const plot of indicator.scriptResult?.plots ?? []) {
      if (!out[plot.id]) {
        out[plot.id] = plot.color;
      }
    }
    return out;
  }
  const schema = BUILTIN_COLOR_SCHEMA[indicator.type] ?? [];
  const out: Record<string, string> = { ...existing };
  for (const item of schema) {
    let resolved = existing[item.key];
    if (!resolved && item.legacyKeys) {
      for (const lk of item.legacyKeys) {
        if (existing[lk]) {
          resolved = existing[lk];
          break;
        }
      }
    }
    out[item.key] = resolved ?? item.defaultColor;
  }
  return out;
}

export function IndicatorSettingsModal({
  indicator,
  locale: localeProp,
  onUpdateParams,
  onUpdateColors,
  onUpdatePineInputs,
  onClose,
}: IndicatorSettingsModalProps) {
  const storeLocale = useWorkspaceStore((s) => s.appearance.locale);
  const locale = localeProp ?? storeLocale ?? 'zh-CN';
  const isZh = locale === 'zh-CN';

  const [tab, setTab] = useState<ModalTab>('inputs');
  const [paramsDraft, setParamsDraft] = useState<Record<string, number | string | boolean>>({});
  const [colorsDraft, setColorsDraft] = useState<Record<string, string>>({});
  const { mounted, exiting } = useAnimatedPresence(indicator !== null, 170);
  const displayIndicator = useRetainedValue(indicator, mounted);

  useEffect(() => {
    if (!indicator) return;
    setTab('inputs');
    setParamsDraft(buildInitialParams(indicator));
    setColorsDraft(buildInitialColors(indicator));
  }, [indicator]);

  useEffect(() => {
    if (!indicator) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [indicator, onClose]);

  const colorFields = useMemo<ColorSchemaItem[]>(() => {
    if (!displayIndicator) return [];
    if (displayIndicator.type === 'PINE_SCRIPT') {
      const fromPlots = (displayIndicator.scriptResult?.plots ?? []).map((p) => ({
        key: p.id,
        label: p.title || p.id,
        labelZh: p.title || p.id,
        defaultColor: p.color,
      }));
      if (fromPlots.length > 0) return fromPlots;
      return Object.entries(colorsDraft).map(([key, val]) => ({
        key,
        label: key,
        labelZh: key,
        defaultColor: val,
      }));
    }
    return BUILTIN_COLOR_SCHEMA[displayIndicator.type] ?? [];
  }, [displayIndicator, colorsDraft]);

  if (!mounted || !displayIndicator) return null;

  const isPine = displayIndicator.type === 'PINE_SCRIPT';
  const pineInputs: ScriptInputDef[] = displayIndicator.scriptResult?.inputs ?? [];
  const builtinFields: ParamSchemaItem[] =
    displayIndicator.type === 'PINE_SCRIPT'
      ? []
      : BUILTIN_PARAM_SCHEMA[displayIndicator.type] ?? [];

  const handleResetDefaults = () => {
    if (displayIndicator.type === 'PINE_SCRIPT') {
      const defaults: Record<string, number | string | boolean> = {};
      for (const inp of pineInputs) {
        defaults[inp.id] = inp.defaultValue;
      }
      setParamsDraft(defaults);
      const defaultColors: Record<string, string> = {};
      for (const item of colorFields) {
        defaultColors[item.key] = item.defaultColor;
      }
      setColorsDraft(defaultColors);
    } else {
      const defaults: Record<string, number | string | boolean> = {};
      for (const f of builtinFields) {
        defaults[f.key] = f.defaultValue;
      }
      setParamsDraft(defaults);
      const defaultColors: Record<string, string> = {};
      for (const item of BUILTIN_COLOR_SCHEMA[displayIndicator.type] ?? []) {
        defaultColors[item.key] = item.defaultColor;
      }
      setColorsDraft(defaultColors);
    }
  };

  const handleApply = (e: React.FormEvent) => {
    e.preventDefault();
    if (!indicator || exiting) return;
    if (isPine) {
      onUpdatePineInputs?.(indicator.id, paramsDraft);
      onUpdateParams(indicator.id, paramsDraft);
    } else {
      const nextName = formatIndicatorName(indicator, paramsDraft);
      onUpdateParams(indicator.id, paramsDraft, nextName);
    }
    onUpdateColors(indicator.id, colorsDraft);
    onClose();
  };

  const setParamValue = (key: string, val: number | string | boolean) => {
    setParamsDraft((prev) => ({ ...prev, [key]: val }));
  };

  const setColorValue = (key: string, val: string) => {
    setColorsDraft((prev) => ({ ...prev, [key]: val }));
  };

  return (
    <div
      className={`tv-modal-backdrop fixed inset-0 z-50 flex items-center justify-center p-4 ${
        exiting ? 'tv-animate-backdrop-out' : 'tv-animate-backdrop'
      }`}
      onMouseDown={() => {
        if (!exiting) onClose();
      }}
    >
      <form
        onSubmit={handleApply}
        onMouseDown={(e) => e.stopPropagation()}
        className={`tv-modal-glass w-[540px] max-w-[94vw] max-h-[84vh] overflow-hidden flex flex-col ${
          exiting ? 'tv-animate-modal-out' : 'tv-animate-modal'
        }`}
      >
        {/* Header */}
        <div
          className="h-14 px-6 flex items-center justify-between shrink-0"
          style={{ borderBottom: '1px solid var(--tv-glass-border)' }}
        >
          <div className="flex items-center gap-2 min-w-0">
            <span className="font-semibold text-[18px] tracking-tight truncate">
              {displayIndicator.name}
            </span>
            <span
              className="text-[11px] px-2 py-0.5 rounded uppercase"
              style={{
                color: 'var(--tv-text-sec)',
                border: '1px solid var(--tv-glass-border)',
              }}
            >
              {isPine ? 'Pine' : displayIndicator.type}
            </span>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="tv-modal-close"
            aria-label={t(locale, 'common.close')}
            title={t(locale, 'common.close')}
          >
            <IconClose size={18} />
          </button>
        </div>

        {/* Tabs */}
        <div
          className="px-6 flex items-center gap-5 shrink-0"
          style={{ borderBottom: '1px solid var(--tv-glass-border)' }}
        >
          {(
            [
              { id: 'inputs' as const, label: t(locale, 'indSettings.inputs') },
              { id: 'style' as const, label: t(locale, 'indSettings.style') },
            ] as const
          ).map((item) => {
            const active = tab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setTab(item.id)}
                className="relative py-3 text-[13px] font-medium bg-transparent border-0 cursor-pointer"
                style={{
                  color: active ? 'var(--tv-text)' : 'var(--tv-text-sec)',
                }}
              >
                {item.label}
                {active && (
                  <span
                    className="absolute left-0 right-0 bottom-0 h-[2px]"
                    style={{ backgroundColor: 'var(--tv-accent)' }}
                  />
                )}
              </button>
            );
          })}
        </div>

        {/* Body */}
        <div className="px-7 py-5 flex flex-col gap-4 flex-1 min-h-0 overflow-y-auto">
          {tab === 'inputs' && !isPine && (
            <>
              {builtinFields.length === 0 ? (
                <div className="text-[13px] py-3" style={{ color: 'var(--tv-text-sec)' }}>
                  {isZh
                    ? `${displayIndicator.type} 暂无可配置输入参数，可在「${t(locale, 'indSettings.style')}」中调整线条颜色。`
                    : `${displayIndicator.type} has no configurable input parameters. Adjust line colors in the Style tab.`}
                </div>
              ) : (
                builtinFields.map((field) => {
                  const val = paramsDraft[field.key] ?? field.defaultValue;
                  const labelText = isZh ? field.labelZh : field.label;
                  if (field.kind === 'bool') {
                    return (
                      <label
                        key={field.key}
                        className="flex items-center justify-between gap-3 py-1 cursor-pointer"
                      >
                        <span className="text-[13px]">{labelText}</span>
                        <input
                          type="checkbox"
                          checked={Boolean(val)}
                          onChange={(e) => setParamValue(field.key, e.target.checked)}
                          className="w-4 h-4 accent-[#2962FF] cursor-pointer"
                        />
                      </label>
                    );
                  }
                  if (field.kind === 'source') {
                    return (
                      <div
                        key={field.key}
                        className="flex items-center justify-between gap-3"
                      >
                        <span className="text-[13px]" style={{ color: 'var(--tv-text-sec)' }}>
                          {labelText}
                        </span>
                        <CustomSelect<string>
                          value={String(val)}
                          onChange={(next) => setParamValue(field.key, next)}
                          className="w-44"
                          ariaLabel={labelText}
                          options={PRICE_SOURCES.map((src) => ({
                            value: src,
                            label: isZh ? SOURCE_LABELS_ZH[src] : src,
                          }))}
                        />
                      </div>
                    );
                  }
                  return (
                    <label
                      key={field.key}
                      className="flex items-center justify-between gap-3"
                    >
                      <span className="text-[13px]" style={{ color: 'var(--tv-text-sec)' }}>
                        {labelText}
                      </span>
                      <input
                        type="number"
                        value={Number(val)}
                        min={field.min}
                        max={field.max}
                        step={field.step ?? 1}
                        onChange={(e) => {
                          const parsed =
                            field.kind === 'int'
                              ? parseInt(e.target.value, 10)
                              : parseFloat(e.target.value);
                          if (Number.isFinite(parsed)) {
                            setParamValue(field.key, parsed);
                          }
                        }}
                        className="tv-input tabular-nums w-44 text-right"
                      />
                    </label>
                  );
                })
              )}
            </>
          )}

          {tab === 'inputs' && isPine && (
            <>
              {pineInputs.length === 0 ? (
                <div className="text-[13px] py-3" style={{ color: 'var(--tv-text-sec)' }}>
                  {isZh
                    ? '该 Pine 脚本未定义 input.*() 输入参数。'
                    : 'This Pine Script defines no `input.*()` parameters.'}
                </div>
              ) : (
                pineInputs.map((inp) => {
                  const val = paramsDraft[inp.id] ?? inp.defaultValue;
                  if (inp.type === 'bool') {
                    return (
                      <label
                        key={inp.id}
                        className="flex items-center justify-between gap-3 py-1 cursor-pointer"
                      >
                        <span className="text-[13px]">{inp.title}</span>
                        <input
                          type="checkbox"
                          checked={Boolean(val)}
                          onChange={(e) => setParamValue(inp.id, e.target.checked)}
                          className="w-4 h-4 accent-[#2962FF] cursor-pointer"
                        />
                      </label>
                    );
                  }
                  if (inp.type === 'color') {
                    const colorStr = String(val || '#2962FF');
                    return (
                      <div
                        key={inp.id}
                        className="flex items-center justify-between gap-3"
                      >
                        <span className="text-[13px]" style={{ color: 'var(--tv-text-sec)' }}>
                          {inp.title}
                        </span>
                        <div className="flex items-center gap-2">
                          <input
                            type="color"
                            value={colorStr.startsWith('#') && colorStr.length === 7 ? colorStr : '#2962FF'}
                            onChange={(e) => setParamValue(inp.id, e.target.value)}
                            className="w-8 h-8 p-0 border-0 rounded cursor-pointer bg-transparent"
                          />
                          <input
                            type="text"
                            value={colorStr}
                            onChange={(e) => setParamValue(inp.id, e.target.value)}
                            className="tv-input tabular-nums w-28 uppercase"
                          />
                        </div>
                      </div>
                    );
                  }
                  return (
                    <label
                      key={inp.id}
                      className="flex items-center justify-between gap-3"
                    >
                      <span className="text-[13px]" style={{ color: 'var(--tv-text-sec)' }}>
                        {inp.title}
                      </span>
                      <input
                        type="number"
                        value={Number(val)}
                        min={inp.min}
                        max={inp.max}
                        step={inp.step ?? (inp.type === 'int' ? 1 : 0.01)}
                        onChange={(e) => {
                          const parsed =
                            inp.type === 'int'
                              ? parseInt(e.target.value, 10)
                              : parseFloat(e.target.value);
                          if (Number.isFinite(parsed)) {
                            setParamValue(inp.id, parsed);
                          }
                        }}
                        className="tv-input tabular-nums w-44 text-right"
                      />
                    </label>
                  );
                })
              )}
            </>
          )}

          {tab === 'style' && (
            <>
              {colorFields.length === 0 ? (
                <div className="text-[13px] py-3" style={{ color: 'var(--tv-text-sec)' }}>
                  {isZh
                    ? '当前指标暂无可编辑的绘图配色。'
                    : 'No editable plot colors available for this indicator.'}
                </div>
              ) : (
                colorFields.map((slot) => {
                  const hex = colorsDraft[slot.key] ?? slot.defaultColor;
                  const safePickerHex = /^#[0-9a-fA-F]{6}$/.test(hex)
                    ? hex
                    : slot.defaultColor;
                  return (
                    <div
                      key={slot.key}
                      className="flex flex-col gap-2 pb-3"
                      style={{ borderBottom: '1px solid var(--tv-border)' }}
                    >
                      <div className="flex items-center justify-between gap-3">
                        <span className="text-[13px] font-medium">
                          {isZh ? slot.labelZh : slot.label}
                        </span>
                        <div className="flex items-center gap-2">
                          <input
                            type="color"
                            value={safePickerHex}
                            onChange={(e) => setColorValue(slot.key, e.target.value)}
                            className="w-8 h-8 p-0 border-0 rounded cursor-pointer bg-transparent"
                          />
                          <input
                            type="text"
                            value={hex}
                            onChange={(e) => setColorValue(slot.key, e.target.value)}
                            className="tv-input tabular-nums w-28 uppercase"
                          />
                        </div>
                      </div>
                      <div className="flex items-center gap-2 justify-end">
                        {SWATCH_PALETTE.map((swatch) => (
                          <button
                            key={swatch}
                            type="button"
                            onClick={() => setColorValue(slot.key, swatch)}
                            title={swatch}
                            className="w-5 h-5 rounded-sm cursor-pointer p-0"
                            style={{
                              backgroundColor: swatch,
                              border:
                                hex.toLowerCase() === swatch.toLowerCase()
                                  ? '2px solid var(--tv-text)'
                                  : '1px solid var(--tv-border)',
                            }}
                          />
                        ))}
                      </div>
                    </div>
                  );
                })
              )}
            </>
          )}
        </div>

        {/* Footer */}
        <div
          className="px-6 py-3.5 flex items-center justify-between shrink-0"
          style={{ borderTop: '1px solid var(--tv-glass-border)' }}
        >
          <button
            type="button"
            onClick={handleResetDefaults}
            className="tv-btn text-[12.5px]"
            style={{ color: 'var(--tv-text-sec)' }}
          >
            {t(locale, 'common.reset')}
          </button>
          <div className="flex items-center gap-2.5">
            <button type="button" onClick={onClose} className="tv-btn px-3.5">
              {t(locale, 'common.cancel')}
            </button>
            <button
              type="submit"
              className="tv-btn px-5 font-semibold text-white"
              style={{ backgroundColor: 'var(--tv-accent)' }}
            >
              {t(locale, 'common.apply')}
            </button>
          </div>
        </div>
      </form>
    </div>
  );
}
