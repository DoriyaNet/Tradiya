import { useEffect, useState } from 'react';
import type { AlertCondition, AlertFrequency } from '@tradiya/shared';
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
      'Alert Created',
      `${activeChart.symbol} ${condition} ${val}`,
      'info',
    );
    setOpen(false);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center pt-20 bg-black/50"
      onMouseDown={() => setOpen(false)}
    >
      <form
        onSubmit={handleSubmit}
        className="tv-popover w-[380px] max-w-[92vw] p-4 flex flex-col gap-3"
        onMouseDown={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between">
          <span className="font-semibold text-[13px]">
            Create Alert on {activeChart.symbol} ({activeChart.interval})
          </span>
          <button
            type="button"
            onClick={() => setOpen(false)}
            className="tv-btn h-6 w-6 p-0"
          >
            <IconClose size={14} />
          </button>
        </div>

        <label className="flex flex-col gap-1 text-[11px]">
          <span style={{ color: 'var(--tv-text-sec)' }}>Condition</span>
          <select
            value={condition}
            onChange={(e) => setCondition(e.target.value as AlertCondition)}
            className="tv-input"
          >
            <option value="crossing_up">Crossing Up</option>
            <option value="crossing_down">Crossing Down</option>
            <option value="price_above">Price Greater Than</option>
            <option value="price_below">Price Less Than</option>
            <option value="percent_change">Bar % Change &gt;=</option>
          </select>
        </label>

        <label className="flex flex-col gap-1 text-[11px]">
          <span style={{ color: 'var(--tv-text-sec)' }}>Target Value</span>
          <input
            value={target}
            onChange={(e) => setTarget(e.target.value)}
            className="tv-input tabular-nums"
          />
        </label>

        <label className="flex flex-col gap-1 text-[11px]">
          <span style={{ color: 'var(--tv-text-sec)' }}>Trigger Frequency</span>
          <select
            value={frequency}
            onChange={(e) => setFrequency(e.target.value as AlertFrequency)}
            className="tv-input"
          >
            <option value="once">Only Once</option>
            <option value="once_per_bar">Once Per Bar</option>
            <option value="every_time">Every Tick</option>
          </select>
        </label>

        <label className="flex flex-col gap-1 text-[11px]">
          <span style={{ color: 'var(--tv-text-sec)' }}>Note (optional)</span>
          <input
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder="Breakout level"
            className="tv-input"
          />
        </label>

        <div className="flex justify-end gap-2 mt-1">
          <button
            type="button"
            onClick={() => setOpen(false)}
            className="tv-btn px-3"
          >
            Cancel
          </button>
          <button
            type="submit"
            className="tv-btn px-4 font-semibold text-white"
            style={{ backgroundColor: 'var(--tv-accent)' }}
          >
            Create
          </button>
        </div>
      </form>
    </div>
  );
}
