import { useEffect, useState } from 'react';
import type { DrawingObject, DrawingType, Locale } from '@tradiya/shared';
import { t } from '../i18n/translations';
import { useAnimatedPresence } from '../hooks/useAnimatedPresence';
import { useWorkspaceStore } from '../stores/workspaceStore';
import { CustomSelect } from './CustomSelect';
import { IconClose, IconTrash } from './Icons';

export interface DrawingSettingsModalProps {
  drawing: DrawingObject | null;
  locale?: Locale;
  onUpdate: (updated: DrawingObject) => void;
  onDelete: (id: string) => void;
  onClose: () => void;
}

const DRAWING_SWATCHES = [
  '#2962FF',
  '#089981',
  '#F23645',
  '#FF9800',
  '#AB47BC',
  '#00BCD4',
  '#E91E63',
  '#F4F6FA',
  '#8A93A5',
];

const FILL_SUPPORTED_TYPES = new Set<DrawingType>([
  'rect',
  'rotated_rect',
  'circle',
  'ellipse',
  'triangle',
  'arc',
  'channel',
  'disjoint_channel',
  'flat_channel',
  'fib_retracement',
  'fib_channel',
  'pitchfork',
  'gann_box',
  'xabcd_pattern',
  'triangle_pattern',
  'long_position',
  'short_position',
  'forecast',
  'price_range',
  'date_range',
  'date_price_range',
]);

const EXTEND_SUPPORTED_TYPES = new Set<DrawingType>([
  'trendline',
  'ray',
  'info_line',
  'trend_angle',
  'channel',
  'disjoint_channel',
  'flat_channel',
  'extended_line',
  'fib_retracement',
  'fib_extension',
]);

export function DrawingSettingsModal({
  drawing,
  locale: localeProp,
  onUpdate,
  onDelete,
  onClose,
}: DrawingSettingsModalProps) {
  const storeLocale = useWorkspaceStore((s) => s.appearance.locale);
  const locale = localeProp ?? storeLocale ?? 'zh-CN';
  const isZh = locale === 'zh-CN';

  const [draft, setDraft] = useState<DrawingObject | null>(null);
  const { mounted, exiting } = useAnimatedPresence(drawing !== null, 170);

  useEffect(() => {
    if (!drawing) return;
    setDraft({
      ...drawing,
      style: { ...drawing.style },
      points: drawing.points.map((p) => ({ ...p })),
    });
  }, [drawing]);

  useEffect(() => {
    if (!mounted) {
      setDraft(null);
    }
  }, [mounted]);

  useEffect(() => {
    if (!drawing) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [drawing, onClose]);

  if (!mounted || !draft) return null;

  const supportsFill = FILL_SUPPORTED_TYPES.has(draft.type);
  const supportsExtend = EXTEND_SUPPORTED_TYPES.has(draft.type);
  const isText =
    draft.type === 'text' ||
    draft.type === 'anchored_note' ||
    draft.type === 'callout';
  const drawingName = t(locale, `tool.${draft.type}`);

  const patchStyle = (patch: Partial<DrawingObject['style']>) => {
    setDraft((prev) =>
      prev ? { ...prev, style: { ...prev.style, ...patch } } : prev,
    );
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    onUpdate(draft);
    onClose();
  };

  const handleDelete = () => {
    onDelete(draft.id);
    onClose();
  };

  const safeColor = /^#[0-9a-fA-F]{6}$/.test(draft.style.color)
    ? draft.style.color
    : '#2962FF';

  const fillColorValue = draft.style.fillColor ?? safeColor;
  const safeFillColor = /^#[0-9a-fA-F]{6}$/.test(fillColorValue)
    ? fillColorValue
    : safeColor;
  const fillOpacity = draft.style.fillOpacity ?? 0.15;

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
        onSubmit={handleSubmit}
        onMouseDown={(e) => e.stopPropagation()}
        className={`tv-modal-glass w-[520px] max-w-[94vw] max-h-[84vh] overflow-hidden flex flex-col ${
          exiting ? 'tv-animate-modal-out' : 'tv-animate-modal'
        }`}
      >
        {/* Header */}
        <div
          className="h-14 px-6 flex items-center justify-between shrink-0"
          style={{ borderBottom: '1px solid var(--tv-glass-border)' }}
        >
          <span className="font-semibold text-[18px] tracking-tight">
            {drawingName} · {t(locale, 'drawingSettings.title')}
          </span>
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

        {/* Body */}
        <div className="px-7 py-5 flex flex-col gap-4 flex-1 min-h-0 overflow-y-auto">
          {/* Stroke Color */}
          <div className="flex flex-col gap-2">
            <div className="flex items-center justify-between">
              <span className="text-[13px]" style={{ color: 'var(--tv-text-sec)' }}>
                {t(locale, 'drawingSettings.color')}
              </span>
              <div className="flex items-center gap-2">
                <input
                  type="color"
                  value={safeColor}
                  onChange={(e) => patchStyle({ color: e.target.value })}
                  className="w-8 h-8 p-0 border-0 rounded cursor-pointer bg-transparent"
                />
                <input
                  type="text"
                  value={draft.style.color}
                  onChange={(e) => patchStyle({ color: e.target.value })}
                  className="tv-input tabular-nums w-28 uppercase"
                />
              </div>
            </div>
            <div className="flex items-center gap-2 justify-end">
              {DRAWING_SWATCHES.map((swatch) => (
                <button
                  key={swatch}
                  type="button"
                  title={swatch}
                  onClick={() => patchStyle({ color: swatch })}
                  className="w-5 h-5 rounded-sm cursor-pointer p-0"
                  style={{
                    backgroundColor: swatch,
                    border:
                      draft.style.color.toLowerCase() === swatch.toLowerCase()
                        ? '2px solid var(--tv-accent)'
                        : '1px solid var(--tv-border)',
                  }}
                />
              ))}
            </div>
          </div>

          {/* Line Width */}
          <div className="flex items-center justify-between gap-3">
            <span className="text-[13px]" style={{ color: 'var(--tv-text-sec)' }}>
              {t(locale, 'drawingSettings.width')}
            </span>
            <div className="flex items-center gap-1.5">
              {([1, 2, 3, 4] as const).map((w) => (
                <button
                  key={w}
                  type="button"
                  onClick={() => patchStyle({ lineWidth: w })}
                  className={`tv-btn px-3 tabular-nums ${
                    draft.style.lineWidth === w ? 'is-active' : ''
                  }`}
                  style={{ border: '1px solid var(--tv-border)' }}
                >
                  {w}px
                </button>
              ))}
            </div>
          </div>

          {/* Line Style */}
          <div className="flex items-center justify-between gap-3">
            <span className="text-[13px]" style={{ color: 'var(--tv-text-sec)' }}>
              {t(locale, 'drawingSettings.lineStyle')}
            </span>
            <div className="flex items-center gap-1.5">
              {(['solid', 'dashed', 'dotted'] as const).map((ls) => (
                <button
                  key={ls}
                  type="button"
                  onClick={() => patchStyle({ lineStyle: ls })}
                  className={`tv-btn px-3 ${
                    draft.style.lineStyle === ls ? 'is-active' : ''
                  }`}
                  style={{ border: '1px solid var(--tv-border)' }}
                >
                  {t(locale, `drawingSettings.${ls}`)}
                </button>
              ))}
            </div>
          </div>

          {/* Fill Color & Opacity */}
          {supportsFill && (
            <div
              className="flex flex-col gap-2.5 pt-3"
              style={{ borderTop: '1px solid var(--tv-border)' }}
            >
              <div className="flex items-center justify-between gap-3">
                <span className="text-[13px]" style={{ color: 'var(--tv-text-sec)' }}>
                  {t(locale, 'drawingSettings.fill')}
                </span>
                <div className="flex items-center gap-2">
                  <input
                    type="color"
                    value={safeFillColor}
                    onChange={(e) => patchStyle({ fillColor: e.target.value })}
                    className="w-8 h-8 p-0 border-0 rounded cursor-pointer bg-transparent"
                  />
                  <input
                    type="text"
                    value={fillColorValue}
                    onChange={(e) => patchStyle({ fillColor: e.target.value })}
                    className="tv-input tabular-nums w-28 uppercase"
                  />
                </div>
              </div>
              <div className="flex items-center justify-between gap-3">
                <span className="text-[13px]" style={{ color: 'var(--tv-text-sec)' }}>
                  {t(locale, 'drawingSettings.opacity')}
                </span>
                <div className="flex items-center gap-2 w-52">
                  <input
                    type="range"
                    min={0}
                    max={1}
                    step={0.05}
                    value={fillOpacity}
                    onChange={(e) =>
                      patchStyle({ fillOpacity: parseFloat(e.target.value) })
                    }
                    className="flex-1 accent-[#2962FF] cursor-pointer"
                  />
                  <span className="text-[12px] tabular-nums w-10 text-right">
                    {Math.round(fillOpacity * 100)}%
                  </span>
                </div>
              </div>
            </div>
          )}

          {/* Extend Left / Right */}
          {supportsExtend && (
            <div
              className="flex items-center justify-between gap-4 pt-3"
              style={{ borderTop: '1px solid var(--tv-border)' }}
            >
              <label className="flex items-center gap-2 cursor-pointer text-[13px]">
                <input
                  type="checkbox"
                  checked={Boolean(draft.style.extendLeft)}
                  onChange={(e) => patchStyle({ extendLeft: e.target.checked })}
                  className="w-4 h-4 accent-[#2962FF] cursor-pointer"
                />
                <span>{t(locale, 'drawingSettings.extendLeft')}</span>
              </label>
              <label className="flex items-center gap-2 cursor-pointer text-[13px]">
                <input
                  type="checkbox"
                  checked={Boolean(draft.style.extendRight)}
                  onChange={(e) => patchStyle({ extendRight: e.target.checked })}
                  className="w-4 h-4 accent-[#2962FF] cursor-pointer"
                />
                <span>{t(locale, 'drawingSettings.extendRight')}</span>
              </label>
            </div>
          )}

          {/* Text / Label */}
          <div
            className="flex flex-col gap-2.5 pt-3"
            style={{ borderTop: '1px solid var(--tv-border)' }}
          >
            <label className="flex flex-col gap-1.5">
              <span className="text-[13px]" style={{ color: 'var(--tv-text-sec)' }}>
                {isText
                  ? t(locale, 'drawingSettings.text')
                  : isZh
                    ? '文字标签（可选）'
                    : 'Text Label (optional)'}
              </span>
              {isText ? (
                <textarea
                  rows={3}
                  value={draft.text ?? ''}
                  onChange={(e) =>
                    setDraft((prev) =>
                      prev ? { ...prev, text: e.target.value } : prev,
                    )
                  }
                  placeholder={isZh ? '输入标注内容...' : 'Enter note text...'}
                  className="tv-input h-auto py-2 resize-y"
                />
              ) : (
                <input
                  type="text"
                  value={draft.text ?? ''}
                  onChange={(e) =>
                    setDraft((prev) =>
                      prev ? { ...prev, text: e.target.value } : prev,
                    )
                  }
                  placeholder={isZh ? '可选文字标签' : 'Optional label'}
                  className="tv-input"
                />
              )}
            </label>

            {isText && (
              <div className="flex items-center justify-between gap-3">
                <span className="text-[13px]" style={{ color: 'var(--tv-text-sec)' }}>
                  {t(locale, 'drawingSettings.fontSize')}
                </span>
                <CustomSelect<number>
                  value={draft.style.fontSize ?? 15}
                  onChange={(sz) => patchStyle({ fontSize: sz })}
                  className="w-28 tabular-nums"
                  ariaLabel={t(locale, 'drawingSettings.fontSize')}
                  options={[12, 14, 15, 16, 18, 20, 24, 28].map((sz) => ({
                    value: sz,
                    label: `${sz}px`,
                  }))}
                />
              </div>
            )}
          </div>

          {/* Visibility & Lock */}
          <div
            className="flex items-center justify-between gap-4 pt-3"
            style={{ borderTop: '1px solid var(--tv-border)' }}
          >
            <label className="flex items-center gap-2 cursor-pointer text-[13px]">
              <input
                type="checkbox"
                checked={draft.visible}
                onChange={(e) =>
                  setDraft((prev) =>
                    prev ? { ...prev, visible: e.target.checked } : prev,
                  )
                }
                className="w-4 h-4 accent-[#2962FF] cursor-pointer"
              />
              <span>{t(locale, 'drawingSettings.visible')}</span>
            </label>
            <label className="flex items-center gap-2 cursor-pointer text-[13px]">
              <input
                type="checkbox"
                checked={draft.locked}
                onChange={(e) =>
                  setDraft((prev) =>
                    prev ? { ...prev, locked: e.target.checked } : prev,
                  )
                }
                className="w-4 h-4 accent-[#2962FF] cursor-pointer"
              />
              <span>{t(locale, 'drawingSettings.locked')}</span>
            </label>
          </div>
        </div>

        {/* Footer */}
        <div
          className="px-6 py-3.5 flex items-center justify-between shrink-0"
          style={{ borderTop: '1px solid var(--tv-glass-border)' }}
        >
          <button
            type="button"
            onClick={handleDelete}
            className="tv-btn px-3"
            style={{ color: 'var(--tv-down)' }}
          >
            <IconTrash size={15} />
            <span>{t(locale, 'common.delete')}</span>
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
