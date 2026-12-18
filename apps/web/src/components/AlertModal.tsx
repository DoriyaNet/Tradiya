import { useEffect, useState } from 'react';
import type { AlertCondition, AlertFrequency } from '@tradiya/shared';
import { formatIntervalLabel, t } from '../i18n/translations';
import { useWorkspaceStore } from '../stores/workspaceStore';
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

  useEffect(() => {
    if (open) {
      const seed = prefillPrice !== null && prefillPrice > 0 ? prefillPrice : currentPrice;
      if (seed > 0) {
        setTarget(seed.toFixed(2));
      }
    }
  }, [open, currentPrice, prefillPrice]);

  if (!open) return null;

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
      `${activeChart.symbol} ${t(locale, `alerts.cond.${condition}`)} ${val}`,
      'info',
    );
    setOpen(false);
  };

  return (
    <div
      className="tv-animate-backdrop fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/55"
      onMouseDown={() => setOpen(false)}
    >
      <form
        onSubmit={handleSubmit}
        className="tv-popover tv-animate-modal w-[480px] max-w-[94vw] max-h-[86vh] overflow-y-auto p-5 flex flex-col gap-4"
        onMouseDown={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between">
          <span className="font-semibold text-[15px]">
            {isZh
              ? `${t(locale, 'alerts.modalTitle')} · ${activeChart.symbol} (${formatIntervalLabel(activeChart.interval, locale)})`
              : `${t(locale, 'alerts.modalTitle')} on ${activeChart.symbol} (${activeChart.interval})`}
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

        <label className="flex flex-col gap-1.5 text-[13px]">
          <span style={{ color: 'var(--tv-text-sec)' }}>
            {t(locale, 'alerts.condition')}
          </span>
          <select
            value={condition}
            onChange={(e) => setCondition(e.target.value as AlertCondition)}
            className="tv-input"
          >
            <option value="crossing_up">{t(locale, 'alerts.cond.crossing_up')}</option>
            <option value="crossing_down">{t(locale, 'alerts.cond.crossing_down')}</option>
            <option value="price_above">{t(locale, 'alerts.cond.price_above')}</option>
            <option value="price_below">{t(locale, 'alerts.cond.price_below')}</option>
            <option value="percent_change">{t(locale, 'alerts.cond.percent_change')}</option>
          </select>
        </label>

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

        <label className="flex flex-col gap-1.5 text-[13px]">
          <span style={{ color: 'var(--tv-text-sec)' }}>
            {t(locale, 'alerts.frequency')}
          </span>
          <select
            value={frequency}
            onChange={(e) => setFrequency(e.target.value as AlertFrequency)}
            className="tv-input"
          >
            <option value="once">{t(locale, 'alerts.freq.once')}</option>
            <option value="once_per_bar">{t(locale, 'alerts.freq.once_per_bar')}</option>
            <option value="every_time">{t(locale, 'alerts.freq.every_time')}</option>
          </select>
        </label>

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
