import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  chartInstanceRegistry,
  useWorkspaceStore,
} from './stores/workspaceStore';
import { isTauriEnvironment, isWindowMaximized } from './platform/bridge';
import { TopBar } from './layout/TopBar';
import { LeftDrawingBar } from './layout/LeftDrawingBar';
import { WorkspaceGrid } from './workspace/WorkspaceGrid';
import { RightPanel } from './layout/RightPanel';
import { BottomPanel, type BottomHeightGlide } from './layout/BottomPanel';
import { SymbolSearchModal } from './components/SymbolSearchModal';
import { IndicatorModal } from './components/IndicatorModal';
import { OrderflowModal } from './components/OrderflowModal';
import { AlertModal } from './components/AlertModal';
import { ChartSettingsModal } from './components/ChartSettingsModal';
import { IndicatorSettingsModal } from './components/IndicatorSettingsModal';
import { DrawingSettingsModal } from './components/DrawingSettingsModal';
import { ExchangeApiModal } from './components/ExchangeApiModal';
import { FavoriteDrawingsBar } from './components/FavoriteDrawingsBar';
import { SkinStudioModal } from './components/SkinStudioModal';
import { FreeGridWorkspace } from './skin/FreeGridWorkspace';
import { FloatingHudLayer } from './skin/FloatingHudLayer';
import { SkinCursorOverlay } from './skin/SkinCursorOverlay';
import { SurfaceGrainOverlay } from './skin/SurfaceGrainOverlay';
import { TacticalAlertBanner } from './skin/TacticalAlertBanner';
import { useSkinStore } from './stores/skinStore';

export function App() {
  const hydrate = useWorkspaceStore((s) => s.hydrate);
  const theme = useWorkspaceStore((s) => s.theme);
  const dataSource = useWorkspaceStore((s) => s.dataSource);
  const appearance = useWorkspaceStore((s) => s.appearance);
  const charts = useWorkspaceStore((s) => s.charts);
  const drawingsBySymbol = useWorkspaceStore((s) => s.drawingsBySymbol);
  const activeTool = useWorkspaceStore((s) => s.activeTool);
  const favoriteTools = useWorkspaceStore((s) => s.favoriteTools);
  const showFavoritesBar = useWorkspaceStore((s) => s.showFavoritesBar);
  const fullscreenChartId = useWorkspaceStore((s) => s.fullscreenChartId);
  const setFullscreenChartId = useWorkspaceStore((s) => s.setFullscreenChartId);

  const settingsModalOpen = useWorkspaceStore((s) => s.settingsModalOpen);
  const settingsInitialTab = useWorkspaceStore((s) => s.settingsInitialTab);
  const orderflowConnection = useWorkspaceStore((s) => s.orderflowConnection);
  const editingIndicator = useWorkspaceStore((s) => s.editingIndicator);
  const editingDrawing = useWorkspaceStore((s) => s.editingDrawing);
  const renderMetrics = useWorkspaceStore((s) => s.renderMetrics);
  const toasts = useWorkspaceStore((s) => s.toasts);
  const exchangeAccounts = useWorkspaceStore((s) => s.exchangeAccounts);
  const refreshAllExchangeSnapshots = useWorkspaceStore((s) => s.refreshAllExchangeSnapshots);

  const dismissToast = useWorkspaceStore((s) => s.dismissToast);
  const setSymbolModalOpen = useWorkspaceStore((s) => s.setSymbolModalOpen);
  const setActiveTool = useWorkspaceStore((s) => s.setActiveTool);
  const toggleFavoriteTool = useWorkspaceStore((s) => s.toggleFavoriteTool);
  const setTheme = useWorkspaceStore((s) => s.setTheme);
  const setDataSource = useWorkspaceStore((s) => s.setDataSource);
  const updateAppearance = useWorkspaceStore((s) => s.updateAppearance);
  const resetAppearance = useWorkspaceStore((s) => s.resetAppearance);
  const setSettingsModalOpen = useWorkspaceStore((s) => s.setSettingsModalOpen);
  const setOrderflowConnection = useWorkspaceStore((s) => s.setOrderflowConnection);
  const trigger50kBenchmark = useWorkspaceStore((s) => s.trigger50kBenchmark);
  const setEditingIndicator = useWorkspaceStore((s) => s.setEditingIndicator);
  const updateIndicatorParams = useWorkspaceStore((s) => s.updateIndicatorParams);
  const updateIndicatorColors = useWorkspaceStore((s) => s.updateIndicatorColors);
  const recomputePineIndicator = useWorkspaceStore((s) => s.recomputePineIndicator);
  const setEditingDrawing = useWorkspaceStore((s) => s.setEditingDrawing);
  const pushToast = useWorkspaceStore((s) => s.pushToast);

  const initSkins = useSkinStore((s) => s.initSkins);
  const resolvedSkin = useSkinStore((s) => s.resolved);
  const reloadActiveSkin = useSkinStore((s) => s.reloadActiveSkin);
  const importTskinFile = useSkinStore((s) => s.importTskinFile);
  const layoutEditMode = useSkinStore((s) => s.layoutEditMode);
  const setLayoutEditMode = useSkinStore((s) => s.setLayoutEditMode);

  const [dragOverSkin, setDragOverSkin] = useState(false);

  const isTauri = isTauriEnvironment();
  const [isMaximized, setIsMaximized] = useState(false);
  const chartColumnRef = useRef<HTMLDivElement>(null);
  const [bottomGlide, setBottomGlide] = useState<BottomHeightGlide | null>(null);

  useLayoutEffect(() => {
    if (bottomGlide?.phase !== 'start') return;
    chartInstanceRegistry.forEach((engine) => engine.flushResize());
  }, [bottomGlide?.phase, bottomGlide?.fromH, bottomGlide?.toH]);

  const chartScaleStyle = useMemo<React.CSSProperties | undefined>(() => {
    if (!bottomGlide || bottomGlide.durationMs <= 0) return undefined;
    const colH = chartColumnRef.current?.clientHeight ?? 0;
    if (colH <= 0) return undefined;
    const baseH = colH - 38 - bottomGlide.stripH;
    const fromChartH = Math.max(80, baseH - bottomGlide.fromH);
    const toChartH = Math.max(80, baseH - bottomGlide.toH);
    const fromScale = fromChartH / toChartH;
    if (!Number.isFinite(fromScale) || Math.abs(fromScale - 1) < 0.002) return undefined;
    return {
      transformOrigin: 'top center',
      transform: bottomGlide.phase === 'start' ? `scaleY(${fromScale})` : 'scaleY(1)',
      transition:
        bottomGlide.phase === 'run'
          ? `transform ${bottomGlide.durationMs}ms cubic-bezier(0.16, 1, 0.3, 1)`
          : 'none',
      willChange: 'transform',
    };
  }, [bottomGlide]);

  useEffect(() => {
    void hydrate();
    void initSkins();
  }, [hydrate, initSkins]);

  useEffect(() => {
    if (exchangeAccounts.length === 0) return;
    const timer = window.setInterval(() => {
      if (document.visibilityState !== 'hidden') {
        void refreshAllExchangeSnapshots(false);
      }
    }, 10_000);
    return () => window.clearInterval(timer);
  }, [exchangeAccounts.length, refreshAllExchangeSnapshots]);

  useEffect(() => {
    if (!isTauri) return;
    let rafId = 0;
    const syncMaximized = () => {
      void isWindowMaximized().then((val) => {
        setIsMaximized(val);
      });
    };
    syncMaximized();
    const onResize = () => {
      cancelAnimationFrame(rafId);
      rafId = requestAnimationFrame(syncMaximized);
    };
    window.addEventListener('resize', onResize);
    return () => {
      window.removeEventListener('resize', onResize);
      cancelAnimationFrame(rafId);
    };
  }, [isTauri]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const isEditing =
        target?.tagName === 'INPUT' ||
        target?.tagName === 'TEXTAREA' ||
        target?.tagName === 'SELECT';

      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setSymbolModalOpen(true);
        return;
      }

      // osu! stable-inspired instant skin hot-reload: Ctrl + Alt + Shift + S
      if ((e.metaKey || e.ctrlKey) && e.altKey && e.shiftKey && e.key.toLowerCase() === 's') {
        e.preventDefault();
        void reloadActiveSkin().then(() => {
          const isZh = useWorkspaceStore.getState().appearance.locale === 'zh-CN';
          pushToast(
            isZh ? '皮肤已热重载' : 'Skin Reloaded',
            useSkinStore.getState().resolved.config.meta.name,
            'info',
          );
        });
        return;
      }

      // Free-Grid & Floating HUD edit mode toggle: Ctrl + Alt + E
      if ((e.metaKey || e.ctrlKey) && e.altKey && !e.shiftKey && e.key.toLowerCase() === 'e') {
        e.preventDefault();
        const curr = useSkinStore.getState().layoutEditMode;
        setLayoutEditMode(!curr);
        return;
      }

      if (isEditing) return;

      if (e.key === 'Escape') {
        if (useSkinStore.getState().layoutEditMode) {
          setLayoutEditMode(false);
          return;
        }
        if (useWorkspaceStore.getState().fullscreenChartId) {
          setFullscreenChartId(null);
        }
        setActiveTool(null);
      } else if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z') {
        const s = useWorkspaceStore.getState();
        const engine = chartInstanceRegistry.get(s.activeChartId);
        if (!engine) return;
        e.preventDefault();
        if (e.shiftKey) {
          engine.redo();
        } else {
          engine.undo();
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [setSymbolModalOpen, setActiveTool, reloadActiveSkin, setLayoutEditMode, setFullscreenChartId, pushToast]);

  const activeEditingIndicator = useMemo(() => {
    if (!editingIndicator) return null;
    const ch = charts.find((c) => c.id === editingIndicator.chartId);
    return ch?.indicators.find((i) => i.id === editingIndicator.indicatorId) ?? null;
  }, [editingIndicator, charts]);

  const activeEditingDrawing = useMemo(() => {
    if (!editingDrawing) return null;
    const list = drawingsBySymbol[editingDrawing.symbol] ?? [];
    return list.find((d) => d.id === editingDrawing.drawingId) ?? null;
  }, [editingDrawing, drawingsBySymbol]);

  const skinChrome = resolvedSkin.layout.chrome;
  const isFreeGrid = resolvedSkin.layout.mode === 'free-grid' && !fullscreenChartId;
  const appBgAsset = resolvedSkin.assets.resolveImage('textures/bg-app');
  const appBgDim = resolvedSkin.config.geometry.backgroundDim ?? 0.72;
  const appBgBlur = resolvedSkin.config.geometry.backgroundBlur ?? 0;

  return (
    <div
      className="w-full h-full flex flex-col overflow-hidden relative"
      style={{
        backgroundColor: 'var(--tv-gutter)',
        color: 'var(--tv-text)',
        border: isTauri && !isMaximized ? '1px solid var(--tv-border)' : undefined,
      }}
      onDragOver={(e) => {
        if (e.dataTransfer?.types.includes('Files')) {
          e.preventDefault();
          if (!dragOverSkin) setDragOverSkin(true);
        }
      }}
      onDragLeave={(e) => {
        if (e.currentTarget === e.target) setDragOverSkin(false);
      }}
      onDrop={(e) => {
        setDragOverSkin(false);
        const file = e.dataTransfer?.files?.[0];
        if (!file) return;
        const lower = file.name.toLowerCase();
        if (lower.endsWith('.tskin') || lower.endsWith('.zip')) {
          e.preventDefault();
          void importTskinFile(file)
            .then(() => {
              const isZh = appearance.locale === 'zh-CN';
              pushToast(
                isZh ? '皮肤导入成功' : 'Skin Imported',
                file.name,
                'info',
              );
            })
            .catch((err) => {
              pushToast(
                appearance.locale === 'zh-CN' ? '皮肤导入失败' : 'Skin Import Failed',
                err instanceof Error ? err.message : String(err),
                'alert',
              );
            });
        }
      }}
    >
      {/* Global app background wallpaper (osu! Background Dim & Blur) */}
      {appBgAsset && (
        <div
          aria-hidden="true"
          className="pointer-events-none fixed inset-0 z-0"
          style={{
            backgroundImage: `url("${appBgAsset.url}")`,
            backgroundSize: 'cover',
            backgroundPosition: 'center',
            filter: appBgBlur > 0 ? `blur(${appBgBlur}px)` : undefined,
            transform: appBgBlur > 0 ? 'scale(1.04)' : undefined,
          }}
        >
          <div
            className="w-full h-full"
            style={{
              backgroundColor: `rgba(0, 0, 0, ${Math.max(0, Math.min(1, appBgDim))})`,
            }}
          />
        </div>
      )}

      {!fullscreenChartId && (skinChrome.showTopBar || layoutEditMode) && (
        <div className="relative z-20 shrink-0">
          <TopBar />
        </div>
      )}

      {isFreeGrid ? (
        <div className="flex-1 flex min-h-0 min-w-0 relative z-10 overflow-hidden">
          {skinChrome.showLeftDrawingBar && skinChrome.leftBarSide === 'left' && (
            <LeftDrawingBar />
          )}
          <div className="flex-1 min-w-0 min-h-0 relative overflow-hidden">
            <FreeGridWorkspace />
          </div>
          {skinChrome.showLeftDrawingBar && skinChrome.leftBarSide === 'right' && (
            <LeftDrawingBar />
          )}
        </div>
      ) : (
        <div className="flex-1 flex min-h-0 min-w-0 relative z-10">
          {!fullscreenChartId && skinChrome.showLeftDrawingBar && skinChrome.leftBarSide === 'left' && (
            <LeftDrawingBar />
          )}

          <div
            ref={chartColumnRef}
            className="flex-1 flex flex-col min-w-0 min-h-0 relative overflow-hidden"
          >
            <div className="flex-1 min-w-0 min-h-0 relative z-10 overflow-visible">
              <div className="w-full h-full" style={chartScaleStyle}>
                <WorkspaceGrid />
              </div>
              {!fullscreenChartId && showFavoritesBar && skinChrome.showFavoritesBar && (
                <FavoriteDrawingsBar
                  favorites={favoriteTools}
                  activeTool={activeTool}
                  locale={appearance.locale}
                  onSelectTool={setActiveTool}
                  onRemoveFavorite={toggleFavoriteTool}
                />
              )}
            </div>
            {!fullscreenChartId && skinChrome.showBottomStrip && (
              <BottomPanel onGlideChange={setBottomGlide} />
            )}
          </div>

          {!fullscreenChartId && skinChrome.showRightRail && <RightPanel />}
          {!fullscreenChartId && skinChrome.showLeftDrawingBar && skinChrome.leftBarSide === 'right' && (
            <LeftDrawingBar />
          )}
        </div>
      )}

      {/* Drag-and-drop .tskin overlay */}
      {dragOverSkin && (
        <div
          className="fixed inset-0 z-[90] flex items-center justify-center pointer-events-none"
          style={{
            backgroundColor: 'rgba(0, 0, 0, 0.55)',
            backdropFilter: 'blur(6px)',
          }}
        >
          <div
            className="px-8 py-6 rounded-xl text-center"
            style={{
              border: '2px dashed var(--tv-accent)',
              backgroundColor: 'var(--tv-surface)',
              color: 'var(--tv-text)',
            }}
          >
            <div className="text-[18px] font-semibold">
              {appearance.locale === 'zh-CN'
                ? '释放以安装并启用 .tskin 皮肤包'
                : 'Drop .tskin package to install & activate'}
            </div>
          </div>
        </div>
      )}

      <SurfaceGrainOverlay />
      <TacticalAlertBanner />
      <FloatingHudLayer />
      <SkinCursorOverlay />
      <SkinStudioModal />

      <SymbolSearchModal />
      <IndicatorModal />
      <OrderflowModal />
      <AlertModal />

      <ChartSettingsModal
        open={settingsModalOpen}
        theme={theme}
        appearance={appearance}
        dataSource={dataSource}
        metrics={renderMetrics}
        orderflowConnection={orderflowConnection}
        initialTab={settingsInitialTab}
        onThemeChange={setTheme}
        onAppearanceChange={updateAppearance}
        onResetAppearance={resetAppearance}
        onDataSourceChange={setDataSource}
        onOrderflowConnectionChange={setOrderflowConnection}
        onRun50kBenchmark={() => {
          trigger50kBenchmark();
          setSettingsModalOpen(false);
        }}
        onClose={() => setSettingsModalOpen(false)}
      />

      <IndicatorSettingsModal
        indicator={activeEditingIndicator}
        locale={appearance.locale}
        onUpdateParams={(indicatorId, params, newName) => {
          if (!editingIndicator) return;
          updateIndicatorParams(indicatorId, params, newName, editingIndicator.chartId);
        }}
        onUpdateColors={(indicatorId, colors) => {
          if (!editingIndicator) return;
          updateIndicatorColors(indicatorId, colors, editingIndicator.chartId);
        }}
        onUpdatePineInputs={(indicatorId, overrides) => {
          if (!editingIndicator) return;
          void recomputePineIndicator(editingIndicator.chartId, indicatorId, overrides);
        }}
        onClose={() => setEditingIndicator(null)}
      />

      <DrawingSettingsModal
        drawing={activeEditingDrawing}
        locale={appearance.locale}
        onUpdate={(updated) => {
          if (!editingDrawing) return;
          chartInstanceRegistry.get(editingDrawing.chartId)?.updateDrawing(updated);
        }}
        onDelete={(id) => {
          if (!editingDrawing) return;
          const eng = chartInstanceRegistry.get(editingDrawing.chartId);
          eng?.selectDrawing(id);
          eng?.deleteSelectedDrawing();
          setEditingDrawing(null);
        }}
        onClose={() => setEditingDrawing(null)}
      />

      <ExchangeApiModal />

      {/* Toast Stack */}
      {toasts.length > 0 && (
        <div className="fixed bottom-12 right-16 z-50 flex flex-col gap-2 pointer-events-none">
          {toasts.map((tItem) => (
            <div
              key={tItem.id}
              onClick={() => dismissToast(tItem.id)}
              className="tv-popover tv-animate-toast pointer-events-auto px-3.5 py-2.5 w-76 cursor-pointer"
              style={{
                borderLeft: `3px solid ${
                  tItem.kind === 'alert'
                    ? 'var(--tv-down)'
                    : tItem.kind === 'trade'
                      ? 'var(--tv-up)'
                      : 'var(--tv-accent)'
                }`,
              }}
            >
              <div className="font-semibold text-[13.5px]">{tItem.title}</div>
              <div className="text-[12.5px] mt-0.5" style={{ color: 'var(--tv-text-sec)' }}>
                {tItem.body}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
