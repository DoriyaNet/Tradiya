import { useWorkspaceStore } from '../stores/workspaceStore';
import { ChartView } from './ChartView';

export function WorkspaceGrid() {
  const layout = useWorkspaceStore((s) => s.layout);
  const charts = useWorkspaceStore((s) => s.charts);
  const activeChartId = useWorkspaceStore((s) => s.activeChartId);
  const fullscreenChartId = useWorkspaceStore((s) => s.fullscreenChartId);

  if (fullscreenChartId) {
    const fsChart = charts.find((c) => c.id === fullscreenChartId);
    if (fsChart) {
      return (
        <div
          className="grid grid-cols-1 grid-rows-1 w-full h-full min-w-0 min-h-0"
          style={{ backgroundColor: 'var(--tv-gutter)' }}
        >
          <div key={fsChart.id} className="min-w-0 min-h-0">
            <ChartView chart={fsChart} isActive={true} />
          </div>
        </div>
      );
    }
  }

  const visibleCount =
    layout === '1'
      ? 1
      : layout === '3'
        ? 3
        : layout === '4'
          ? 4
          : layout === '6'
            ? 6
            : 2;
  const visibleCharts = charts.slice(0, visibleCount);

  const gridClass =
    layout === '1'
      ? 'grid-cols-1 grid-rows-1'
      : layout === '2h'
        ? 'grid-cols-2 grid-rows-1'
        : layout === '2v'
          ? 'grid-cols-1 grid-rows-2'
          : layout === '3' || layout === '4'
            ? 'grid-cols-2 grid-rows-2'
            : 'grid-cols-3 grid-rows-2';

  return (
    <div
      className={`grid ${gridClass} w-full h-full min-w-0 min-h-0 gap-[3px]`}
      style={{ backgroundColor: 'var(--tv-gutter)' }}
    >
      {visibleCharts.map((chart, idx) => (
        <div
          key={chart.id}
          className={
            layout === '3' && idx === 0
              ? 'row-span-2 min-w-0 min-h-0'
              : 'min-w-0 min-h-0'
          }
        >
          <ChartView
            chart={chart}
            isActive={chart.id === activeChartId}
          />
        </div>
      ))}
    </div>
  );
}
