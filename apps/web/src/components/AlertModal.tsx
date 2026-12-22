import { useEffect, useState } from 'react';
import { getDisplayTicker, type AlertCondition, type AlertFrequency } from '@tradiya/shared';
import { formatIntervalLabel, t } from '../i18n/translations';
import { useAnimatedPresence } from '../hooks/useAnimatedPresence';
import { useWorkspaceStore } from '../stores/workspaceStore';
import { CustomSelect } from './CustomSelect';
import { IconClose } from './Icons';

export function AlertModal() {
  const open = useWorkspaceStore((s) => s.alertModalOpen);
  const prefillPrice = useWorkspaceStore((s) => s.alertPrefillPrice);
  const setOpen = useWorkspaceStore((s) => s.setAlertModalOpen);
  const activeChartId = useWorkspaceStore((s) => s.activeChartId);
  const charts = useWorkspaceStore((s) => s.charts);
  const lastPrices = useWorkspaceStore((s) => s.lastPrices);
  const addAlertRule = useWorkspaceStore((s) => s.addAlertRule);
  const pushToast = useWorkspaceStore((s) => s.pushToast);
  const locale = useWorkspaceStore((s) => s.appearance.locale);

  const activeChart = charts.find((c) => c.id === activeChartId) ?? charts[0];
  const currentPrice = lastPrices[activeChart.symbol] ?? 0;

  const [condition, setCondition] = useState<AlertCondition>('crossing_up');
  const [target, setTarget] = useState('');
  const [frequency, setFrequency] = useState<AlertFrequency>('once');
  const [note, setNote] = useState('');
  const { mounted, exiting } = useAnimatedPresence(open, 170);

  useEffect(() => {
    if (open) {
      const seed = prefillPrice !== null && prefillPrice > 0 ? prefillPrice : currentPrice;
      if (seed > 0) {
        setTarget(seed.toFixed(2));
      }
    }
  }, [open, currentPrice, prefillPrice]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, setOpen]);

  if (!mounted) return null;

  const isZh = locale === 'zh-CN';

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const val = Number(target);
    if (!Number.isFinite(val) || val <= 0) return;

    addAlertRule({
      symbol: activeChart.symbol,
      interval: activeChart.interval,
      condition,
      targetValue: val,
      frequency,
      active: true,
      note: note.trim() || undefined,
    });
    pushToast(
      isZh ? '已创建警报' : 'Alert Created',
      `${getDisplayTicker(activeChart.symbol)} ${t(locale, `alerts.cond.${condition}`)} ${val}`,
      'info',
    );
    setOpen(false);
  };

  return (
    <div
      className={`tv-modal-backdrop fixed inset-0 z-50 flex items-center justify-center p-4 ${
        exiting ? 'tv-animate-backdrop-out' : 'tv-animate-backdrop'
      }`}
      onMouseDown={() => {
        if (open) setOpen(false);
      }}
    >
      <form
        onSubmit={handleSubmit}
        className={`tv-modal-glass w-[480px] max-w-[94vw] max-h-[86vh] overflow-y-auto p-6 flex flex-col gap-4 ${
          exiting ? 'tv-animate-modal-out' : 'tv-animate-modal'
        }`}
        onMouseDown={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between">
          <span className="font-semibold text-[17px] tracking-tight">
            {isZh
              ? `${t(locale, 'alerts.modalTitle')} · ${getDisplayTicker(activeChart.symbol)} (${formatIntervalLabel(activeChart.interval, locale)})`
              : `${t(locale, 'alerts.modalTitle')} on ${getDisplayTicker(activeChart.symbol)} (${activeChart.interval})`}
          </span>
          <button
            type="button"
            onClick={() => setOpen(false)}
            className="tv-modal-close"
            aria-label={t(locale, 'common.close')}
            title={t(locale, 'common.close')}
          >
            <IconClose size={18} />
          </button>
        </div>

        <div className="flex flex-col gap-1.5 text-[13px]">
          <span style={{ color: 'var(--tv-text-sec)' }}>
            {t(locale, 'alerts.condition')}
          </span>
          <CustomSelect<AlertCondition>
            value={condition}
            onChange={setCondition}
            className="w-full"
            ariaLabel={t(locale, 'alerts.condition')}
            options={[
              { value: 'crossing_up', label: t(locale, 'alerts.cond.crossing_up') },
              { value: 'crossing_down', label: t(locale, 'alerts.cond.crossing_down') },
              { value: 'price_above', label: t(locale, 'alerts.cond.price_above') },
              { value: 'price_below', label: t(locale, 'alerts.cond.price_below') },
              { value: 'percent_change', label: t(locale, 'alerts.cond.percent_change') },
            ]}
          />
        </div>

        <label className="flex flex-col gap-1.5 text-[13px]">
          <span style={{ color: 'var(--tv-text-sec)' }}>
            {t(locale, 'alerts.targetValue')}
          </span>
          <input
            value={target}
            onChange={(e) => setTarget(e.target.value)}
            className="tv-input tabular-nums"
          />
        </label>

        <div className="flex flex-col gap-1.5 text-[13px]">
          <span style={{ color: 'var(--tv-text-sec)' }}>
            {t(locale, 'alerts.frequency')}
          </span>
          <CustomSelect<AlertFrequency>
            value={frequency}
            onChange={setFrequency}
            className="w-full"
            ariaLabel={t(locale, 'alerts.frequency')}
            options={[
              { value: 'once', label: t(locale, 'alerts.freq.once') },
              { value: 'once_per_bar', label: t(locale, 'alerts.freq.once_per_bar') },
              { value: 'every_time', label: t(locale, 'alerts.freq.every_time') },
            ]}
          />
        </div>

        <label className="flex flex-col gap-1.5 text-[13px]">
          <span style={{ color: 'var(--tv-text-sec)' }}>
            {t(locale, 'alerts.note')}
          </span>
          <input
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder={t(locale, 'alerts.notePlaceholder')}
            className="tv-input"
          />
        </label>

        <div className="flex justify-end gap-2.5 mt-1">
          <button
            type="button"
            onClick={() => setOpen(false)}
            className="tv-btn px-3.5"
          >
            {t(locale, 'common.cancel')}
          </button>
          <button
            type="submit"
            className="tv-btn px-5 font-semibold text-white"
            style={{ backgroundColor: 'var(--tv-accent)' }}
          >
            {t(locale, 'common.create')}
          </button>
        </div>
      </form>
    </div>
  );
}
