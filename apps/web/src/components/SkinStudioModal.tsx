import { useEffect, useMemo, useRef, useState, type InputHTMLAttributes, type ReactNode } from 'react';
import {
  getThemeTokens,
  type ChartBackgroundFit,
  type ChartTheme,
  type FloatingHudWidget,
  type FloatingHudWidgetType,
  type GridPattern,
  type HudAnchor,
  type SkinAudioConfig,
  type SkinAudioEvent,
  type SkinColors,
  type SkinConfig,
  type SkinCursorScope,
  type SkinEasingStyle,
  type SkinGeometry,
  type SkinLayoutConfig,
  type SkinShareCardConfig,
  type StoredSkinBundle,
  type WatermarkPosition,
} from '@tradiya/shared';
import {
  DEFAULT_CLASSIC_LAYOUT,
  SKIN_LAYOUT_PRESETS,
  iniToSkinConfig,
  parseLayoutJson,
} from '@tradiya/skin-engine';
import { useWorkspaceStore } from '../stores/workspaceStore';
import { useSkinStore, type SkinStudioTab } from '../stores/skinStore';
import { skinAudioEngine } from '../skin/SkinAudioEngine';
import { WIDGET_CATALOG } from '../skin/TradingWidgets';
import { useAnimatedPresence } from '../hooks/useAnimatedPresence';
import { isTauriEnvironment } from '../platform/bridge';
import {
  IconCheck,
  IconClose,
  IconCode,
  IconCopy,
  IconEye,
  IconEyeOff,
  IconLayout,
  IconPlay,
  IconReset,
  IconTrash,
} from './Icons';

// ============================================================================
// Inline studio icons (zero external dependencies)
// ============================================================================

function IconPalette({ size = 16 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.45} strokeLinecap="round" strokeLinejoin="round" style={{ flexShrink: 0 }}>
      <path d="M12 22a10 10 0 1110-10c0 2.5-2 4-4.5 4H15a2 2 0 00-1.5 3.3A2 2 0 0112 22z" />
      <circle cx="7.5" cy="11.5" r="1.1" fill="currentColor" />
      <circle cx="10.5" cy="7.5" r="1.1" fill="currentColor" />
      <circle cx="15.5" cy="7.5" r="1.1" fill="currentColor" />
    </svg>
  );
}

function IconGridLibrary({ size = 16 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.45} strokeLinecap="round" strokeLinejoin="round" style={{ flexShrink: 0 }}>
      <rect x="3" y="3" width="7" height="7" rx="1.4" />
      <rect x="14" y="3" width="7" height="7" rx="1.4" />
      <rect x="3" y="14" width="7" height="7" rx="1.4" />
      <rect x="14" y="14" width="7" height="7" rx="1.4" />
    </svg>
  );
}

function IconImageSlot({ size = 16 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.45} strokeLinecap="round" strokeLinejoin="round" style={{ flexShrink: 0 }}>
      <rect x="3" y="4" width="18" height="16" rx="2" />
      <circle cx="8.5" cy="9.5" r="1.6" />
      <path d="M21 16l-5-5L5 20" />
    </svg>
  );
}

function IconVolume({ size = 16 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.45} strokeLinecap="round" strokeLinejoin="round" style={{ flexShrink: 0 }}>
      <path d="M11 5L6 9H3v6h3l5 4V5z" />
      <path d="M15.5 8.5a5 5 0 010 7" />
      <path d="M18.8 5.5a9.5 9.5 0 010 13" />
    </svg>
  );
}

function IconUpload({ size = 14 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.6} strokeLinecap="round" strokeLinejoin="round" style={{ flexShrink: 0 }}>
      <path d="M12 16V4m0 0l-4 4m4-4l4 4" />
      <path d="M4 16v3a2 2 0 002 2h12a2 2 0 002-2v-3" />
    </svg>
  );
}

function IconDownload({ size = 14 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.6} strokeLinecap="round" strokeLinejoin="round" style={{ flexShrink: 0 }}>
      <path d="M12 4v12m0 0l-4-4m4 4l4-4" />
      <path d="M4 16v3a2 2 0 002 2h12a2 2 0 002-2v-3" />
    </svg>
  );
}

function IconFolder({ size = 14 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.5} strokeLinecap="round" strokeLinejoin="round" style={{ flexShrink: 0 }}>
      <path d="M3 6a2 2 0 012-2h4.5l2 2H19a2 2 0 012 2v10a2 2 0 01-2 2H5a2 2 0 01-2-2V6z" />
    </svg>
  );
}

function IconPlus({ size = 14 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" style={{ flexShrink: 0 }}>
      <path d="M12 5v14M5 12h14" />
    </svg>
  );
}

function IconMove({ size = 14 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.6} strokeLinecap="round" strokeLinejoin="round" style={{ flexShrink: 0 }}>
      <path d="M12 2v20M2 12h20M12 2l-3 3m3-3l3 3M12 22l-3-3m3 3l3-3M2 12l3-3m-3 3l3 3M22 12l-3-3m3 3l-3 3" />
    </svg>
  );
}

// ============================================================================
// Constants & metadata
// ============================================================================

type SkinColorStringKey = {
  [K in keyof SkinColors]-?: Exclude<SkinColors[K], undefined> extends string ? K : never;
}[keyof SkinColors];

interface ColorFieldMeta {
  key: SkinColorStringKey;
  labelZh: string;
  labelEn: string;
  fallback: (base: ChartTheme, colors: SkinColors) => string;
}

const UI_CHROME_COLOR_FIELDS: readonly ColorFieldMeta[] = [
  { key: 'bg', labelZh: '主背景', labelEn: 'Background', fallback: (b) => b.bg },
  { key: 'surface', labelZh: '面板底色', labelEn: 'Surface', fallback: (b) => b.surface },
  { key: 'hover', labelZh: '悬停高亮', labelEn: 'Hover', fallback: (b) => b.hover },
  { key: 'gutter', labelZh: '槽隙底色', labelEn: 'Gutter', fallback: (b) => b.gutter },
  { key: 'border', labelZh: '边框线', labelEn: 'Border', fallback: (b) => b.border },
  { key: 'textPrimary', labelZh: '主文字', labelEn: 'Primary Text', fallback: (b) => b.textPrimary },
  { key: 'textSecondary', labelZh: '次文字', labelEn: 'Secondary Text', fallback: (b) => b.textSecondary },
  { key: 'accent', labelZh: '强调色', labelEn: 'Accent', fallback: (b) => b.accent },
  { key: 'accentSoft', labelZh: '柔和强调底色', labelEn: 'Accent Soft', fallback: (b) => b.selectionBg },
  { key: 'glassBg', labelZh: '毛玻璃背景', labelEn: 'Glass Bg', fallback: (b) => b.surface },
  { key: 'glassBorder', labelZh: '毛玻璃边框', labelEn: 'Glass Border', fallback: (b) => b.border },
];

const CANDLE_COLOR_FIELDS: readonly ColorFieldMeta[] = [
  { key: 'upColor', labelZh: '涨色基准', labelEn: 'Up Color', fallback: (b) => b.upColor },
  { key: 'downColor', labelZh: '跌色基准', labelEn: 'Down Color', fallback: (b) => b.downColor },
  { key: 'candleUpBody', labelZh: '阳线实体', labelEn: 'Up Body', fallback: (b, c) => c.upColor ?? b.upColor },
  { key: 'candleDownBody', labelZh: '阴线实体', labelEn: 'Down Body', fallback: (b, c) => c.downColor ?? b.downColor },
  { key: 'candleUpWick', labelZh: '阳线影线', labelEn: 'Up Wick', fallback: (b, c) => c.upColor ?? b.upColor },
  { key: 'candleDownWick', labelZh: '阴线影线', labelEn: 'Down Wick', fallback: (b, c) => c.downColor ?? b.downColor },
  { key: 'candleUpBorder', labelZh: '阳线边框', labelEn: 'Up Border', fallback: (b, c) => c.upColor ?? b.upColor },
  { key: 'candleDownBorder', labelZh: '阴线边框', labelEn: 'Down Border', fallback: (b, c) => c.downColor ?? b.downColor },
  { key: 'volumeUp', labelZh: '成交量 (涨)', labelEn: 'Volume Up', fallback: (b, c) => c.upColor ?? b.upColor },
  { key: 'volumeDown', labelZh: '成交量 (跌)', labelEn: 'Volume Down', fallback: (b, c) => c.downColor ?? b.downColor },
  { key: 'lastPriceLine', labelZh: '最新价线', labelEn: 'Last Price Line', fallback: (b, c) => c.accent ?? b.accent },
  { key: 'grid', labelZh: '网格线', labelEn: 'Grid', fallback: (b) => b.grid },
  { key: 'crosshair', labelZh: '十字准线', labelEn: 'Crosshair', fallback: (b) => b.crosshair },
];

const TRADING_COLOR_FIELDS: readonly ColorFieldMeta[] = [
  { key: 'positionLongBg', labelZh: '多头持仓底色', labelEn: 'Long Position Bg', fallback: (b, c) => c.upColor ?? b.upColor },
  { key: 'positionShortBg', labelZh: '空头持仓底色', labelEn: 'Short Position Bg', fallback: (b, c) => c.downColor ?? b.downColor },
  { key: 'orderLimit', labelZh: '限价单线', labelEn: 'Limit Order', fallback: (b, c) => c.accent ?? b.accent },
  { key: 'orderStop', labelZh: '止损/触发单线', labelEn: 'Stop Order', fallback: () => '#f59e0b' },
  { key: 'takeProfit', labelZh: '止盈线', labelEn: 'Take Profit', fallback: (b, c) => c.upColor ?? b.upColor },
  { key: 'stopLoss', labelZh: '止损线', labelEn: 'Stop Loss', fallback: (b, c) => c.downColor ?? b.downColor },
  { key: 'alertLine', labelZh: '预警线', labelEn: 'Alert Line', fallback: () => '#f59e0b' },
];

interface ShareCardColorFieldMeta {
  key: Exclude<keyof SkinShareCardConfig, 'fontFamily' | 'watermarkText'>;
  labelZh: string;
  labelEn: string;
  fallback: (base: ChartTheme, colors: SkinColors) => string;
}

const SHARE_CARD_COLOR_FIELDS: readonly ShareCardColorFieldMeta[] = [
  { key: 'bgColor', labelZh: '卡片背景', labelEn: 'Card Bg', fallback: (b, c) => c.surface ?? b.surface },
  { key: 'accentColor', labelZh: '卡片强调色', labelEn: 'Accent', fallback: (b, c) => c.accent ?? b.accent },
  { key: 'textPrimary', labelZh: '主文字', labelEn: 'Primary Text', fallback: (b, c) => c.textPrimary ?? b.textPrimary },
  { key: 'textSecondary', labelZh: '次文字', labelEn: 'Secondary Text', fallback: (b, c) => c.textSecondary ?? b.textSecondary },
  { key: 'upColor', labelZh: '盈利色', labelEn: 'Profit Color', fallback: (b, c) => c.upColor ?? b.upColor },
  { key: 'downColor', labelZh: '亏损色', labelEn: 'Loss Color', fallback: (b, c) => c.downColor ?? b.downColor },
  { key: 'borderColor', labelZh: '卡片边框', labelEn: 'Border Color', fallback: (b, c) => c.border ?? b.border },
];

interface GeometrySliderMeta {
  key: Exclude<
    keyof SkinGeometry,
    'chartBackgroundFit' | 'gridPattern' | 'watermarkPosition' | 'hazardStripe'
  >;
  labelZh: string;
  labelEn: string;
  min: number;
  max: number;
  step: number;
  defaultValue: number;
  unit: string;
}

const GEOMETRY_SLIDERS: readonly GeometrySliderMeta[] = [
  { key: 'radiusSm', labelZh: '小圆角', labelEn: 'Radius SM', min: 0, max: 16, step: 1, defaultValue: 5, unit: 'px' },
  { key: 'radiusMd', labelZh: '中圆角', labelEn: 'Radius MD', min: 0, max: 24, step: 1, defaultValue: 8, unit: 'px' },
  { key: 'radiusLg', labelZh: '大圆角', labelEn: 'Radius LG', min: 0, max: 32, step: 1, defaultValue: 12, unit: 'px' },
  { key: 'glassBlurPx', labelZh: '毛玻璃模糊', labelEn: 'Glass Blur', min: 0, max: 40, step: 1, defaultValue: 18, unit: 'px' },
  { key: 'topBarHeight', labelZh: '顶栏高度', labelEn: 'Top Bar Height', min: 32, max: 64, step: 1, defaultValue: 44, unit: 'px' },
  { key: 'leftBarWidth', labelZh: '左侧栏宽度', labelEn: 'Left Bar Width', min: 36, max: 72, step: 1, defaultValue: 52, unit: 'px' },
  { key: 'panelGap', labelZh: '面板间距', labelEn: 'Panel Gap', min: 0, max: 16, step: 1, defaultValue: 4, unit: 'px' },
  { key: 'candleWidthRatio', labelZh: 'K线实体占比', labelEn: 'Candle Width Ratio', min: 0.3, max: 0.95, step: 0.01, defaultValue: 0.72, unit: '' },
  { key: 'backgroundDim', labelZh: '全局背景暗化', labelEn: 'App Bg Dim', min: 0, max: 1, step: 0.02, defaultValue: 0, unit: '' },
  { key: 'backgroundBlur', labelZh: '全局背景模糊', labelEn: 'App Bg Blur', min: 0, max: 30, step: 1, defaultValue: 0, unit: 'px' },
  { key: 'chartBackgroundOpacity', labelZh: '图表背景不透明度', labelEn: 'Chart Bg Opacity', min: 0, max: 1, step: 0.02, defaultValue: 0.25, unit: '' },
  { key: 'watermarkOpacity', labelZh: '水印不透明度', labelEn: 'Watermark Opacity', min: 0, max: 1, step: 0.02, defaultValue: 0.14, unit: '' },
  { key: 'surfaceGrainOpacity', labelZh: '微噪点质感 (Grain)', labelEn: 'Surface Grain', min: 0, max: 0.12, step: 0.004, defaultValue: 0, unit: '' },
  { key: 'labelTracking', labelZh: '字距 (Label Tracking)', labelEn: 'Label Tracking', min: -0.02, max: 0.2, step: 0.01, defaultValue: 0, unit: 'em' },
];

const GRID_PATTERN_OPTIONS: ReadonlyArray<{ value: GridPattern; labelZh: string; labelEn: string }> = [
  { value: 'lines', labelZh: '实线网格', labelEn: 'Lines' },
  { value: 'crosshair-matrix', labelZh: '十字矩阵 (+)', labelEn: 'Crosshair Matrix' },
  { value: 'dots', labelZh: '点阵 (Dots)', labelEn: 'Dots' },
];

const WATERMARK_POS_OPTIONS: ReadonlyArray<{ value: WatermarkPosition; labelZh: string; labelEn: string }> = [
  { value: 'center', labelZh: '居中', labelEn: 'Center' },
  { value: 'bottom-left', labelZh: '左下角', labelEn: 'Bottom Left' },
  { value: 'bottom-right', labelZh: '右下角', labelEn: 'Bottom Right' },
  { value: 'top-right', labelZh: '右上角', labelEn: 'Top Right' },
];

const CHART_BG_FIT_OPTIONS: ReadonlyArray<{ value: ChartBackgroundFit; labelZh: string; labelEn: string }> = [
  { value: 'cover', labelZh: '铺满裁剪 (cover)', labelEn: 'Cover' },
  { value: 'contain', labelZh: '完整适应 (contain)', labelEn: 'Contain' },
  { value: 'center', labelZh: '居中 (center)', labelEn: 'Center' },
  { value: 'tile', labelZh: '平铺 (tile)', labelEn: 'Tile' },
];

interface AssetSlotMeta {
  key: string;
  labelZh: string;
  labelEn: string;
  hint?: string;
}

const IMAGE_TEXTURE_SLOTS: readonly AssetSlotMeta[] = [
  { key: 'textures/bg-app', labelZh: '全局应用背景', labelEn: 'App Background' },
  { key: 'textures/bg-chart', labelZh: 'K线图表背景', labelEn: 'Chart Background' },
  { key: 'textures/bg-chart-watermark', labelZh: '图表水印贴图', labelEn: 'Chart Watermark' },
  { key: 'textures/bg-trading-panel', labelZh: '交易面板背景', labelEn: 'Trading Panel Bg' },
  { key: 'textures/bg-share-card', labelZh: '晒单卡背景', labelEn: 'Share Card Bg' },
  { key: 'textures/brand-logo', labelZh: '品牌 Logo', labelEn: 'Brand Logo' },
  { key: 'textures/btn-buy', labelZh: '买入按钮贴图', labelEn: 'Buy Button Texture' },
  { key: 'textures/btn-sell', labelZh: '卖出按钮贴图', labelEn: 'Sell Button Texture' },
  { key: 'cursor/cursor', labelZh: '自定义光标', labelEn: 'Custom Cursor' },
  { key: 'cursor/cursortrail', labelZh: '光标拖尾贴图', labelEn: 'Cursor Trail' },
  { key: 'cursor/crosshair-center', labelZh: '十字准心中心', labelEn: 'Crosshair Center' },
  { key: 'textures/mascot-neutral', labelZh: '立绘 (常态)', labelEn: 'Mascot Neutral' },
  { key: 'textures/mascot-profit', labelZh: '立绘 (盈利)', labelEn: 'Mascot Profit' },
  { key: 'textures/mascot-loss', labelZh: '立绘 (亏损)', labelEn: 'Mascot Loss' },
  { key: 'textures/comms-idle', labelZh: '通讯窗 (待机)', labelEn: 'Comms Idle' },
  { key: 'textures/comms-spike', labelZh: '通讯窗 (插针/放量)', labelEn: 'Comms Spike' },
  { key: 'textures/comms-alert', labelZh: '通讯窗 (警报)', labelEn: 'Comms Alert' },
  { key: 'textures/comms-profit', labelZh: '通讯窗 (浮盈)', labelEn: 'Comms Profit' },
  { key: 'textures/comms-loss', labelZh: '通讯窗 (浮亏)', labelEn: 'Comms Loss' },
];

const ICON_OVERRIDE_SLOTS: readonly AssetSlotMeta[] = [
  { key: 'icons/watchlist', labelZh: '自选', labelEn: 'Watchlist' },
  { key: 'icons/trading', labelZh: '交易', labelEn: 'Trading' },
  { key: 'icons/alerts', labelZh: '提醒', labelEn: 'Alerts' },
  { key: 'icons/dataWindow', labelZh: '数据窗口', labelEn: 'Data Window' },
  { key: 'icons/objects', labelZh: '对象树', labelEn: 'Objects' },
  { key: 'icons/orderflow', labelZh: '订单流', labelEn: 'Orderflow' },
  { key: 'icons/settings', labelZh: '设置', labelEn: 'Settings' },
];

const FONT_SLOTS: ReadonlyArray<{ key: string; labelZh: string; labelEn: string }> = [
  { key: 'fonts/ui', labelZh: '界面字体 (UI)', labelEn: 'UI Font' },
  { key: 'fonts/mono', labelZh: '等宽数字字体 (Mono)', labelEn: 'Mono Font' },
  { key: 'fonts/display', labelZh: '标题/展示字体 (Display)', labelEn: 'Display Font' },
];

const AUDIO_EVENTS: ReadonlyArray<{
  event: SkinAudioEvent;
  category: 'ui' | 'trade' | 'alert';
  labelZh: string;
  labelEn: string;
}> = [
  { event: 'ui-click', category: 'ui', labelZh: '界面点击', labelEn: 'UI Click' },
  { event: 'ui-hover', category: 'ui', labelZh: '悬停反馈', labelEn: 'UI Hover' },
  { event: 'ui-switch', category: 'ui', labelZh: '开关/切换', labelEn: 'UI Switch' },
  { event: 'modal-open', category: 'ui', labelZh: '弹窗打开', labelEn: 'Modal Open' },
  { event: 'modal-close', category: 'ui', labelZh: '弹窗关闭', labelEn: 'Modal Close' },
  { event: 'drawing-snap', category: 'ui', labelZh: '画线磁吸', labelEn: 'Drawing Snap' },
  { event: 'order-submit', category: 'trade', labelZh: '提交委托', labelEn: 'Order Submit' },
  { event: 'order-filled-buy', category: 'trade', labelZh: '买入成交', labelEn: 'Filled Buy' },
  { event: 'order-filled-sell', category: 'trade', labelZh: '卖出成交', labelEn: 'Filled Sell' },
  { event: 'order-cancel', category: 'trade', labelZh: '撤单', labelEn: 'Order Cancel' },
  { event: 'order-rejected', category: 'trade', labelZh: '委托被拒', labelEn: 'Order Rejected' },
  { event: 'position-close-profit', category: 'trade', labelZh: '盈利平仓', labelEn: 'Close Profit' },
  { event: 'position-close-loss', category: 'trade', labelZh: '亏损平仓', labelEn: 'Close Loss' },
  { event: 'tp-hit', category: 'trade', labelZh: '止盈触发', labelEn: 'TP Hit' },
  { event: 'sl-hit', category: 'trade', labelZh: '止损触发', labelEn: 'SL Hit' },
  { event: 'alert-trigger', category: 'alert', labelZh: '价格提醒触发', labelEn: 'Alert Trigger' },
  { event: 'liquidation-alert', category: 'alert', labelZh: '强平预警', labelEn: 'Liquidation Alert' },
];

const HUD_WIDGET_TYPES: readonly FloatingHudWidgetType[] = [
  'pnl_ticker',
  'quick_trade_pad',
  'clock_ping',
  'custom_image',
  'tactical_comms',
];

const HUD_ANCHORS: ReadonlyArray<{ value: HudAnchor; labelZh: string; labelEn: string }> = [
  { value: 'top-left', labelZh: '左上', labelEn: 'Top Left' },
  { value: 'top-right', labelZh: '右上', labelEn: 'Top Right' },
  { value: 'bottom-left', labelZh: '左下', labelEn: 'Bottom Left' },
  { value: 'bottom-right', labelZh: '右下', labelEn: 'Bottom Right' },
];

type SourceSubTab = 'skin.ini' | 'layout.json' | 'custom.css';

// ============================================================================
// Pure helpers
// ============================================================================

function toHexForColorInput(raw: string | undefined, fallback: string): string {
  const candidate = (raw ?? '').trim();
  const pick = (str: string): string | null => {
    if (/^#[0-9a-fA-F]{6}$/.test(str)) return str;
    if (/^#[0-9a-fA-F]{3}$/.test(str)) {
      return `#${str[1]}${str[1]}${str[2]}${str[2]}${str[3]}${str[3]}`;
    }
    if (/^#[0-9a-fA-F]{8}$/.test(str)) {
      return str.slice(0, 7);
    }
    const rgbMatch = str.match(/rgba?\(\s*(\d{1,3})\s*,\s*(\d{1,3})\s*,\s*(\d{1,3})/i);
    if (rgbMatch) {
      const toHex = (n: number) => Math.max(0, Math.min(255, Math.round(n))).toString(16).padStart(2, '0');
      return `#${toHex(Number(rgbMatch[1]))}${toHex(Number(rgbMatch[2]))}${toHex(Number(rgbMatch[3]))}`;
    }
    return null;
  };
  return pick(candidate) ?? pick(fallback) ?? '#2962ff';
}

function getSafeFileExtension(filename: string, fallbackExt: string): string {
  const idx = filename.lastIndexOf('.');
  if (idx === -1) return fallbackExt;
  const ext = filename.slice(idx + 1).toLowerCase().replace(/[^a-z0-9]/g, '');
  return ext || fallbackExt;
}

function deepCloneLayout(layout: SkinLayoutConfig): SkinLayoutConfig {
  return {
    mode: layout.mode,
    chrome: { ...layout.chrome },
    grid: { ...layout.grid },
    panels: layout.panels.map((p) => ({
      ...p,
      ...(p.config ? { config: { ...p.config } } : {}),
    })),
    hudWidgets: layout.hudWidgets.map((w) => ({
      ...w,
      ...(w.config ? { config: { ...w.config } } : {}),
    })),
  };
}

function formatSourceLabel(source: StoredSkinBundle['source'], isZh: boolean): string {
  switch (source) {
    case 'builtin':
      return isZh ? '内置' : 'Built-in';
    case 'desktop-fs':
      return isZh ? '桌面目录' : 'Desktop FS';
    case 'indexeddb':
    default:
      return isZh ? '本地' : 'Local';
  }
}

function formatByteSize(text: string): string {
  const bytes = new Blob([text]).size;
  if (bytes < 1024) return `${bytes} B`;
  return `${(bytes / 1024).toFixed(1)} KB`;
}

// ============================================================================
// Reusable compact UI primitives
// ============================================================================

function SectionTitle({ title, right }: { title: string; right?: ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-2 mb-1">
      <div
        className="text-[11px] font-semibold uppercase tracking-wider"
        style={{ color: 'var(--tv-text-sec)' }}
      >
        {title}
      </div>
      {right}
    </div>
  );
}

function ToggleSwitch({
  checked,
  onChange,
  label,
  hint,
}: {
  checked: boolean;
  onChange: (next: boolean) => void;
  label: string;
  hint?: string;
}) {
  return (
    <button
      type="button"
      onClick={() => {
        skinAudioEngine.play('ui-click');
        onChange(!checked);
      }}
      className="flex items-center justify-between gap-3 px-3 py-2 rounded-md border text-left cursor-pointer transition-colors"
      style={{
        backgroundColor: checked ? 'var(--tv-accent-soft)' : 'var(--tv-glass-subtle)',
        borderColor: checked ? 'var(--tv-accent)' : 'var(--tv-glass-border)',
        color: 'var(--tv-text)',
      }}
    >
      <div className="min-w-0">
        <div className="text-[12.5px] font-medium truncate">{label}</div>
        {hint && (
          <div className="text-[11px] truncate" style={{ color: 'var(--tv-text-sec)' }}>
            {hint}
          </div>
        )}
      </div>
      <span
        className="relative inline-flex w-9 h-5 rounded-full shrink-0 transition-colors"
        style={{
          backgroundColor: checked ? 'var(--tv-accent)' : 'var(--tv-hover)',
          border: '1px solid var(--tv-glass-border)',
        }}
      >
        <span
          className="absolute top-[2px] w-3.5 h-3.5 rounded-full bg-white transition-transform"
          style={{
            transform: checked ? 'translateX(17px)' : 'translateX(2px)',
          }}
        />
      </span>
    </button>
  );
}

function ColorRow({
  label,
  sublabel,
  value,
  fallback,
  onChange,
  onClear,
  isZh,
}: {
  label: string;
  sublabel: string;
  value?: string;
  fallback: string;
  onChange: (next: string) => void;
  onClear: () => void;
  isZh: boolean;
}) {
  const pickerVal = toHexForColorInput(value, fallback);
  const hasOverride = value !== undefined && value !== '';

  return (
    <div
      className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-md border"
      style={{
        backgroundColor: 'var(--tv-glass-subtle)',
        borderColor: hasOverride ? 'var(--tv-accent)' : 'var(--tv-glass-border)',
      }}
    >
      <div className="min-w-0">
        <div className="text-[12px] font-medium truncate">{label}</div>
        <div
          className="text-[10.5px] truncate opacity-80"
          style={{ color: 'var(--tv-text-sec)', fontFamily: 'var(--tv-font-mono)' }}
        >
          {sublabel}
        </div>
      </div>
      <div className="flex items-center gap-1.5 shrink-0">
        <input
          type="color"
          value={pickerVal}
          onChange={(e) => onChange(e.target.value)}
          className="w-7 h-7 p-0.5 rounded border cursor-pointer bg-transparent shrink-0"
          style={{ borderColor: 'var(--tv-glass-border)' }}
          title={pickerVal}
        />
        <input
          type="text"
          value={value ?? ''}
          placeholder={fallback}
          onChange={(e) => {
            const v = e.target.value;
            if (!v.trim()) {
              onClear();
            } else {
              onChange(v);
            }
          }}
          className="tv-input !h-7 w-[112px] !px-2 !text-[11.5px] tabular-nums"
          style={{ fontFamily: 'var(--tv-font-mono)' }}
        />
        <button
          type="button"
          onClick={() => {
            skinAudioEngine.play('ui-click');
            onClear();
          }}
          disabled={!hasOverride}
          className="tv-btn !h-7 !w-7 !p-0 justify-center shrink-0"
          title={isZh ? '重置默认' : 'Reset'}
        >
          <IconReset size={12} />
        </button>
      </div>
    </div>
  );
}

function SliderRow({
  label,
  value,
  defaultValue,
  min,
  max,
  step,
  unit,
  hasOverride,
  onChange,
  onReset,
  displayTransform,
  isZh,
}: {
  label: string;
  value: number;
  defaultValue: number;
  min: number;
  max: number;
  step: number;
  unit?: string;
  hasOverride?: boolean;
  onChange: (next: number) => void;
  onReset?: () => void;
  displayTransform?: (v: number) => string;
  isZh: boolean;
}) {
  const formatted = displayTransform
    ? displayTransform(value)
    : `${step < 1 ? value.toFixed(2) : Math.round(value)}${unit ?? ''}`;

  return (
    <div
      className="flex flex-col gap-1.5 px-3 py-2 rounded-md border"
      style={{
        backgroundColor: 'var(--tv-glass-subtle)',
        borderColor: 'var(--tv-glass-border)',
      }}
    >
      <div className="flex items-center justify-between gap-2 text-[12px]">
        <span className="font-medium truncate">{label}</span>
        <div className="flex items-center gap-1.5 shrink-0">
          <span
            className="text-[11.5px] tabular-nums font-semibold"
            style={{
              color: hasOverride ? 'var(--tv-accent)' : 'var(--tv-text-sec)',
              fontFamily: 'var(--tv-font-mono)',
            }}
          >
            {formatted}
          </span>
          {onReset && (
            <button
              type="button"
              disabled={!hasOverride && value === defaultValue}
              onClick={() => {
                skinAudioEngine.play('ui-click');
                onReset();
              }}
              className="tv-btn !h-5 !w-5 !p-0 justify-center"
              title={isZh ? '重置' : 'Reset'}
            >
              <IconReset size={11} />
            </button>
          )}
        </div>
      </div>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={Math.min(max, Math.max(min, value))}
        onChange={(e) => onChange(Number(e.target.value))}
        className="w-full h-1.5 cursor-pointer"
        style={{ accentColor: 'var(--tv-accent)' }}
      />
    </div>
  );
}

// ============================================================================
// Main Modal
// ============================================================================

export function SkinStudioModal() {
  const studioOpen = useSkinStore((s) => s.studioOpen);
  const studioTab = useSkinStore((s) => s.studioTab);
  const skins = useSkinStore((s) => s.skins);
  const activeSkinId = useSkinStore((s) => s.activeSkinId);
  const resolved = useSkinStore((s) => s.resolved);
  const desktopSkinsDir = useSkinStore((s) => s.desktopSkinsDir);
  const loading = useSkinStore((s) => s.loading);

  const selectSkin = useSkinStore((s) => s.selectSkin);
  const reloadActiveSkin = useSkinStore((s) => s.reloadActiveSkin);
  const importTskinFile = useSkinStore((s) => s.importTskinFile);
  const importSkinFolder = useSkinStore((s) => s.importSkinFolder);
  const exportSkinAsTskin = useSkinStore((s) => s.exportSkinAsTskin);
  const exportDefaultTemplate = useSkinStore((s) => s.exportDefaultTemplate);
  const duplicateSkin = useSkinStore((s) => s.duplicateSkin);
  const deleteSkin = useSkinStore((s) => s.deleteSkin);
  const updateActiveSkinBundle = useSkinStore((s) => s.updateActiveSkinBundle);
  const updateActiveConfig = useSkinStore((s) => s.updateActiveConfig);
  const updateActiveLayout = useSkinStore((s) => s.updateActiveLayout);
  const setAssetOnActiveSkin = useSkinStore((s) => s.setAssetOnActiveSkin);
  const setLayoutEditMode = useSkinStore((s) => s.setLayoutEditMode);
  const setStudioOpen = useSkinStore((s) => s.setStudioOpen);
  const openSkinsFolder = useSkinStore((s) => s.openSkinsFolder);

  const locale = useWorkspaceStore((s) => s.appearance.locale);
  const isZh = locale === 'zh-CN';
  const isDesktop = isTauriEnvironment();

  const { mounted, exiting } = useAnimatedPresence(studioOpen, 170);

  const tskinInputRef = useRef<HTMLInputElement | null>(null);
  const folderInputRef = useRef<HTMLInputElement | null>(null);

  const [pendingDeleteId, setPendingDeleteId] = useState<string | null>(null);
  const [sourceSubTab, setSourceSubTab] = useState<SourceSubTab>('skin.ini');
  const [draftIni, setDraftIni] = useState('');
  const [draftLayout, setDraftLayout] = useState('');
  const [draftCss, setDraftCss] = useState('');
  const [sourceSavedNotice, setSourceSavedNotice] = useState(false);

  const activeBundle = useMemo(
    () => skins.find((s) => s.id === activeSkinId) ?? resolved.bundle,
    [skins, activeSkinId, resolved.bundle],
  );

  // Sync source editor buffers when switching skin or external update occurs
  useEffect(() => {
    setDraftIni(activeBundle.skinIni ?? '');
    setDraftLayout(
      activeBundle.layoutJson ?? JSON.stringify(DEFAULT_CLASSIC_LAYOUT, null, 2),
    );
    setDraftCss(activeBundle.customCss ?? '');
    setSourceSavedNotice(false);
  }, [activeBundle.id, activeBundle.updatedAt, activeBundle.skinIni, activeBundle.layoutJson, activeBundle.customCss]);

  // Clear pending delete confirmation when closing or switching tabs
  useEffect(() => {
    if (!studioOpen) {
      setPendingDeleteId(null);
    }
  }, [studioOpen, studioTab]);

  // Escape key closes the modal
  useEffect(() => {
    if (!studioOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        setStudioOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [studioOpen, setStudioOpen]);

  const parsedLibrary = useMemo(() => {
    return skins.map((bundle) => {
      const cfg = iniToSkinConfig(bundle.skinIni, {
        id: bundle.id,
        source: bundle.source,
        folderName: bundle.folderName,
        updatedAt: bundle.updatedAt,
      });
      const layout = parseLayoutJson(bundle.layoutJson, DEFAULT_CLASSIC_LAYOUT);
      const base = getThemeTokens(cfg.meta.baseTheme);
      return { bundle, cfg, layout, base };
    });
  }, [skins]);

  const layoutJsonError = useMemo(() => {
    if (!draftLayout.trim()) return null;
    try {
      const parsed: unknown = JSON.parse(draftLayout);
      if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
        return isZh ? 'layout.json 顶层必须为 JSON 对象。' : 'layout.json root must be a JSON object.';
      }
      return null;
    } catch (err) {
      return err instanceof Error ? err.message : String(err);
    }
  }, [draftLayout, isZh]);

  const isSourceDirty = useMemo(() => {
    const baseLayout =
      activeBundle.layoutJson ?? JSON.stringify(DEFAULT_CLASSIC_LAYOUT, null, 2);
    return (
      draftIni !== (activeBundle.skinIni ?? '') ||
      draftLayout !== baseLayout ||
      draftCss !== (activeBundle.customCss ?? '')
    );
  }, [draftIni, draftLayout, draftCss, activeBundle]);

  if (!mounted) return null;

  const activeCfg = resolved.config;
  const activeLayout = resolved.layout;
  const baseTokens = getThemeTokens(activeCfg.meta.baseTheme);
  const isBuiltinActive = activeBundle.source === 'builtin';

  const tabs: ReadonlyArray<{
    id: SkinStudioTab;
    label: string;
    icon: ReactNode;
  }> = [
    { id: 'library', label: isZh ? '皮肤库' : 'Library', icon: <IconGridLibrary size={16} /> },
    { id: 'colors', label: isZh ? '颜色与材质' : 'Colors & Material', icon: <IconPalette size={16} /> },
    { id: 'assets', label: isZh ? '贴图与光标' : 'Textures & Cursor', icon: <IconImageSlot size={16} /> },
    { id: 'audio', label: isZh ? '字体与音效' : 'Fonts & Audio', icon: <IconVolume size={16} /> },
    { id: 'layout', label: isZh ? '自由面板 & HUD' : 'Layout & HUD', icon: <IconLayout size={16} /> },
    { id: 'source', label: isZh ? '源码编辑' : 'Source', icon: <IconCode size={16} /> },
  ];

  // --------------------------------------------------------------------------
  // Config mutation helpers
  // --------------------------------------------------------------------------

  const patchColor = <K extends keyof SkinColors>(key: K, value: SkinColors[K]) => {
    void updateActiveConfig((cfg) => ({
      ...cfg,
      colors: {
        ...cfg.colors,
        [key]: value,
      },
    }));
  };

  const patchShareCard = (patch: Partial<SkinShareCardConfig>) => {
    void updateActiveConfig((cfg) => ({
      ...cfg,
      shareCard: {
        ...cfg.shareCard,
        ...patch,
      },
    }));
  };

  const patchGeometry = (patch: Partial<SkinGeometry>) => {
    void updateActiveConfig((cfg) => ({
      ...cfg,
      geometry: {
        ...cfg.geometry,
        ...patch,
      },
    }));
  };

  const patchCursor = (patch: Partial<SkinConfig['cursor']>) => {
    void updateActiveConfig((cfg) => ({
      ...cfg,
      cursor: {
        ...cfg.cursor,
        ...patch,
      },
    }));
  };

  const patchAudio = (patch: Partial<SkinAudioConfig>) => {
    void updateActiveConfig((cfg) => ({
      ...cfg,
      audio: {
        ...cfg.audio,
        ...patch,
      },
    }));
  };

  const uploadImageSlot = async (baseKey: string, file: File | null) => {
    const existing = resolved.assets.resolveImage(baseKey);
    if (!file) {
      if (existing) {
        await setAssetOnActiveSkin(existing.path, null);
      }
      return;
    }
    const ext = getSafeFileExtension(file.name, 'png');
    const targetPath = `${baseKey}.${ext}`;
    if (existing && existing.path.toLowerCase() !== targetPath.toLowerCase()) {
      await setAssetOnActiveSkin(existing.path, null);
    }
    await setAssetOnActiveSkin(targetPath, file);
    skinAudioEngine.play('ui-switch');
  };

  const uploadAudioSlot = async (event: SkinAudioEvent, file: File | null) => {
    const baseKey = `audio/${event}`;
    const existing = resolved.assets.resolveAudio(baseKey);
    if (!file) {
      if (existing) {
        await setAssetOnActiveSkin(existing.path, null);
      }
      return;
    }
    const ext = getSafeFileExtension(file.name, 'wav');
    const targetPath = `${baseKey}.${ext}`;
    if (existing && existing.path.toLowerCase() !== targetPath.toLowerCase()) {
      await setAssetOnActiveSkin(existing.path, null);
    }
    await setAssetOnActiveSkin(targetPath, file);
    skinAudioEngine.play('ui-switch');
  };

  const uploadFontSlot = async (baseKey: string, file: File | null) => {
    const existing = resolved.assets.resolveFont(baseKey);
    if (!file) {
      if (existing) {
        await setAssetOnActiveSkin(existing.path, null);
      }
      return;
    }
    const ext = getSafeFileExtension(file.name, 'woff2');
    const targetPath = `${baseKey}.${ext}`;
    if (existing && existing.path.toLowerCase() !== targetPath.toLowerCase()) {
      await setAssetOnActiveSkin(existing.path, null);
    }
    await setAssetOnActiveSkin(targetPath, file);
    skinAudioEngine.play('ui-switch');
  };

  const handleApplyPreset = (presetKey: 'classic' | 'pro-scalper' | 'amber-desk') => {
    skinAudioEngine.play('ui-switch');
    const preset = deepCloneLayout(SKIN_LAYOUT_PRESETS[presetKey]);
    void updateActiveLayout(() => preset);
  };

  const handleAddHudWidget = (type: FloatingHudWidgetType) => {
    skinAudioEngine.play('ui-click');
    const meta = WIDGET_CATALOG.find((m) => m.type === type);
    const width =
      type === 'pnl_ticker'
        ? 230
        : type === 'quick_trade_pad'
          ? 248
          : type === 'clock_ping'
            ? 200
            : 180;
    const height =
      type === 'pnl_ticker'
        ? 72
        : type === 'quick_trade_pad'
          ? 162
          : type === 'clock_ping'
            ? 42
            : 180;
    const widget: FloatingHudWidget = {
      id: `hud-${type}-${Date.now().toString(36)}`,
      type,
      anchor: 'top-right',
      offsetX: 18 + (activeLayout.hudWidgets.length % 4) * 16,
      offsetY: 56 + (activeLayout.hudWidgets.length % 4) * 20,
      width,
      height,
      scale: 1,
      opacity: 0.94,
      visible: true,
    };
    void updateActiveLayout((layout) => ({
      ...layout,
      hudWidgets: [...layout.hudWidgets, widget],
    }));
    void meta;
  };

  const handlePatchHudWidget = (id: string, patch: Partial<FloatingHudWidget>) => {
    void updateActiveLayout((layout) => ({
      ...layout,
      hudWidgets: layout.hudWidgets.map((w) => (w.id === id ? { ...w, ...patch } : w)),
    }));
  };

  const handleDeleteHudWidget = (id: string) => {
    skinAudioEngine.play('ui-click');
    void updateActiveLayout((layout) => ({
      ...layout,
      hudWidgets: layout.hudWidgets.filter((w) => w.id !== id),
    }));
  };

  const handleSaveSource = async () => {
    if (layoutJsonError) return;
    await updateActiveSkinBundle((bundle) => ({
      ...bundle,
      skinIni: draftIni,
      layoutJson: draftLayout.trim() ? draftLayout : undefined,
      customCss: draftCss,
    }));
    skinAudioEngine.play('ui-switch');
    setSourceSavedNotice(true);
    window.setTimeout(() => setSourceSavedNotice(false), 1800);
  };

  const folderInputAttrs = {
    webkitdirectory: '',
    directory: '',
  } as InputHTMLAttributes<HTMLInputElement>;

  const activeModeBadge =
    activeLayout.mode === 'free-grid' ? 'Free-Grid' : 'Classic';

  return (
    <div
      className={`tv-modal-backdrop fixed inset-0 z-50 flex items-center justify-center p-4 ${
        exiting ? 'tv-animate-backdrop-out' : 'tv-animate-backdrop'
      }`}
      onMouseDown={() => {
        if (studioOpen) setStudioOpen(false);
      }}
    >
      <div
        onMouseDown={(e) => e.stopPropagation()}
        className={`tv-modal-glass w-[980px] max-w-[96vw] h-[min(740px,90vh)] overflow-hidden flex flex-col ${
          exiting ? 'tv-animate-modal-out' : 'tv-animate-modal'
        }`}
      >
        {/* Header */}
        <div
          className="h-14 px-6 flex items-center justify-between gap-4 shrink-0"
          style={{ borderBottom: '1px solid var(--tv-border)' }}
        >
          <div className="flex items-center gap-3 min-w-0">
            <span className="font-semibold text-[18px] tracking-tight shrink-0">
              {isZh ? 'Tradiya 皮肤工坊' : 'Tradiya Skin Studio'}
            </span>
            <div
              className="inline-flex items-center gap-2 px-2.5 h-7 rounded-full border text-[11.5px] min-w-0"
              style={{
                backgroundColor: 'var(--tv-glass-subtle)',
                borderColor: 'var(--tv-glass-border)',
              }}
            >
              <span className="flex items-center gap-0.5 shrink-0">
                <span className="w-2 h-2 rounded-full" style={{ backgroundColor: activeCfg.colors.bg ?? baseTokens.bg, border: '1px solid var(--tv-glass-border)' }} />
                <span className="w-2 h-2 rounded-full" style={{ backgroundColor: activeCfg.colors.accent ?? baseTokens.accent }} />
                <span className="w-2 h-2 rounded-full" style={{ backgroundColor: activeCfg.colors.upColor ?? baseTokens.upColor }} />
              </span>
              <span className="font-medium truncate max-w-[200px]">{activeCfg.meta.name}</span>
              <span
                className="px-1.5 py-0.5 rounded text-[10px] font-semibold shrink-0"
                style={{
                  backgroundColor: 'var(--tv-accent-soft)',
                  color: 'var(--tv-accent)',
                }}
              >
                {activeModeBadge}
              </span>
              <span
                className="text-[10.5px] shrink-0"
                style={{ color: 'var(--tv-text-sec)' }}
              >
                {formatSourceLabel(activeBundle.source, isZh)}
              </span>
            </div>
          </div>

          <button
            type="button"
            onClick={() => setStudioOpen(false)}
            className="tv-modal-close"
            aria-label={isZh ? '关闭' : 'Close'}
            title={isZh ? '关闭 (Esc)' : 'Close (Esc)'}
          >
            <IconClose size={18} />
          </button>
        </div>

        {/* Body */}
        <div className="flex flex-1 min-h-0">
          {/* Left vertical tab rail */}
          <nav
            className="w-[196px] shrink-0 py-3 px-2.5 flex flex-col gap-1 overflow-y-auto"
            style={{
              backgroundColor: 'var(--tv-glass-subtle)',
              borderRight: '1px solid var(--tv-border)',
            }}
          >
            {tabs.map((item) => {
              const active = studioTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    skinAudioEngine.play('ui-click');
                    setStudioOpen(true, item.id);
                  }}
                  className="flex items-center gap-2.5 px-3 h-10 w-full rounded-md border-0 cursor-pointer text-[13px] font-medium transition-colors text-left"
                  style={{
                    backgroundColor: active ? 'var(--tv-hover)' : 'transparent',
                    color: active ? 'var(--tv-text)' : 'var(--tv-text-sec)',
                    boxShadow: active ? 'inset 2px 0 0 var(--tv-accent)' : undefined,
                  }}
                >
                  {item.icon}
                  <span className="truncate">{item.label}</span>
                </button>
              );
            })}

            {isBuiltinActive && studioTab !== 'library' && (
              <div
                className="mt-auto mx-1 p-2.5 rounded-md border text-[11px] leading-relaxed"
                style={{
                  backgroundColor: 'var(--tv-accent-soft)',
                  borderColor: 'var(--tv-glass-border)',
                  color: 'var(--tv-text-sec)',
                }}
              >
                {isZh
                  ? '当前为内置皮肤，任意修改将自动克隆为本地自定义副本。'
                  : 'Built-in skin active. Any edit automatically clones it into a local custom copy.'}
              </div>
            )}
          </nav>

          {/* Right scrollable content */}
          <div className="flex-1 min-h-0 px-6 py-5 overflow-y-auto">
            <div key={studioTab} className="tv-animate-symbol flex flex-col gap-5">
              {/* ============================================================ */}
              {/* TAB 1: LIBRARY */}
              {/* ============================================================ */}
              {studioTab === 'library' && (
                <>
                  <div className="flex flex-wrap items-center gap-2">
                    <input
                      ref={tskinInputRef}
                      type="file"
                      accept=".tskin,.zip"
                      className="hidden"
                      onChange={(e) => {
                        const file = e.target.files?.[0];
                        e.target.value = '';
                        if (file) void importTskinFile(file);
                      }}
                    />
                    <input
                      ref={folderInputRef}
                      type="file"
                      multiple
                      className="hidden"
                      {...folderInputAttrs}
                      onChange={(e) => {
                        const files = e.target.files;
                        if (files && files.length > 0) {
                          void importSkinFolder(files);
                        }
                        e.target.value = '';
                      }}
                    />

                    <button
                      type="button"
                      disabled={loading}
                      onClick={() => tskinInputRef.current?.click()}
                      className="tv-btn is-active !h-8 !px-3 text-[12px]"
                    >
                      <IconUpload size={13} />
                      <span>{isZh ? '导入 .tskin' : 'Import .tskin'}</span>
                    </button>

                    <button
                      type="button"
                      disabled={loading}
                      onClick={() => folderInputRef.current?.click()}
                      className="tv-btn !h-8 !px-3 text-[12px]"
                      style={{ border: '1px solid var(--tv-glass-border)' }}
                    >
                      <IconFolder size={13} />
                      <span>{isZh ? '导入皮肤文件夹' : 'Import Folder'}</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => void exportDefaultTemplate()}
                      className="tv-btn !h-8 !px-3 text-[12px]"
                      style={{ border: '1px solid var(--tv-glass-border)' }}
                    >
                      <IconDownload size={13} />
                      <span>{isZh ? '导出默认模板 .tskin' : 'Export Template'}</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => void reloadActiveSkin()}
                      className="tv-btn !h-8 !px-3 text-[12px]"
                      style={{ border: '1px solid var(--tv-glass-border)' }}
                      title="Ctrl+Alt+Shift+S"
                    >
                      <IconReset size={13} />
                      <span>{isZh ? '热重载' : 'Reload'}</span>
                      <span className="text-[10px] opacity-65">Ctrl+Alt+Shift+S</span>
                    </button>

                    {isDesktop && (
                      <button
                        type="button"
                        onClick={() => void openSkinsFolder()}
                        className="tv-btn !h-8 !px-3 text-[12px]"
                        style={{ border: '1px solid var(--tv-glass-border)' }}
                        title={desktopSkinsDir ?? undefined}
                      >
                        <IconFolder size={13} />
                        <span>{isZh ? '打开 Skins 目录' : 'Open Skins Dir'}</span>
                      </button>
                    )}
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                    {parsedLibrary.map(({ bundle, cfg, layout, base }) => {
                      const active = bundle.id === activeSkinId;
                      const isCustom = bundle.source !== 'builtin';
                      const confirmDelete = pendingDeleteId === bundle.id;
                      const swatches = [
                        cfg.colors.bg ?? base.bg,
                        cfg.colors.surface ?? base.surface,
                        cfg.colors.accent ?? base.accent,
                        cfg.colors.upColor ?? base.upColor,
                        cfg.colors.downColor ?? base.downColor,
                      ];

                      return (
                        <div
                          key={bundle.id}
                          className={`tv-option-card p-3.5 flex flex-col gap-3 !cursor-default ${
                            active ? 'is-selected' : ''
                          }`}
                        >
                          {/* Color swatch strip */}
                          <div
                            className="h-9 w-full rounded-md overflow-hidden flex border"
                            style={{ borderColor: 'var(--tv-glass-border)' }}
                          >
                            {swatches.map((color, idx) => (
                              <div
                                key={`${bundle.id}-sw-${idx}`}
                                className="flex-1 h-full"
                                style={{ backgroundColor: color }}
                                title={color}
                              />
                            ))}
                          </div>

                          {/* Meta */}
                          <div className="flex items-start justify-between gap-2">
                            <div className="min-w-0">
                              <div className="flex items-center gap-1.5">
                                <span className="font-semibold text-[13.5px] truncate">
                                  {cfg.meta.name}
                                </span>
                                {active && (
                                  <span
                                    className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded text-[10px] font-semibold shrink-0"
                                    style={{
                                      backgroundColor: 'var(--tv-accent)',
                                      color: '#fff',
                                    }}
                                  >
                                    <IconCheck size={10} />
                                    {isZh ? '当前' : 'Active'}
                                  </span>
                                )}
                              </div>
                              <div
                                className="text-[11px] mt-0.5 truncate"
                                style={{ color: 'var(--tv-text-sec)' }}
                              >
                                {cfg.meta.author} · v{cfg.meta.version}
                                {bundle.folderName ? ` · ${bundle.folderName}` : ''}
                              </div>
                            </div>
                            <div className="flex items-center gap-1 shrink-0">
                              <span
                                className="px-1.5 py-0.5 rounded text-[10px] font-semibold"
                                style={{
                                  backgroundColor:
                                    layout.mode === 'free-grid'
                                      ? 'var(--tv-accent-soft)'
                                      : 'var(--tv-glass-hover)',
                                  color:
                                    layout.mode === 'free-grid'
                                      ? 'var(--tv-accent)'
                                      : 'var(--tv-text-sec)',
                                }}
                              >
                                {layout.mode === 'free-grid' ? 'Free-Grid' : 'Classic'}
                              </span>
                              <span
                                className="px-1.5 py-0.5 rounded text-[10px] font-medium"
                                style={{
                                  backgroundColor: 'var(--tv-glass-hover)',
                                  color: 'var(--tv-text-sec)',
                                }}
                              >
                                {formatSourceLabel(bundle.source, isZh)}
                              </span>
                            </div>
                          </div>

                          {/* Card actions */}
                          <div className="flex items-center gap-1.5 pt-1" style={{ borderTop: '1px solid var(--tv-glass-border)' }}>
                            <button
                              type="button"
                              disabled={active}
                              onClick={() => void selectSkin(bundle.id)}
                              className={`tv-btn !h-7 !px-2.5 text-[11.5px] ${active ? '' : 'is-active'}`}
                            >
                              {active ? (isZh ? '已应用' : 'Applied') : isZh ? '应用' : 'Apply'}
                            </button>

                            <button
                              type="button"
                              onClick={() => void duplicateSkin(bundle.id)}
                              className="tv-btn !h-7 !px-2 text-[11.5px]"
                              title={isZh ? '复制' : 'Duplicate'}
                            >
                              <IconCopy size={12} />
                              <span>{isZh ? '复制' : 'Copy'}</span>
                            </button>

                            <button
                              type="button"
                              onClick={() => void exportSkinAsTskin(bundle.id)}
                              className="tv-btn !h-7 !px-2 text-[11.5px]"
                              title={isZh ? '导出 .tskin' : 'Export .tskin'}
                            >
                              <IconDownload size={12} />
                              <span>{isZh ? '导出' : 'Export'}</span>
                            </button>

                            {isCustom && (
                              <button
                                type="button"
                                onClick={() => {
                                  if (confirmDelete) {
                                    setPendingDeleteId(null);
                                    void deleteSkin(bundle.id);
                                  } else {
                                    skinAudioEngine.play('ui-click');
                                    setPendingDeleteId(bundle.id);
                                  }
                                }}
                                onMouseLeave={() => {
                                  if (confirmDelete) setPendingDeleteId(null);
                                }}
                                className="tv-btn !h-7 !px-2 text-[11.5px] ml-auto"
                                style={{
                                  color: 'var(--tv-down)',
                                  backgroundColor: confirmDelete
                                    ? 'rgba(242, 54, 69, 0.16)'
                                    : undefined,
                                }}
                                title={isZh ? '删除皮肤' : 'Delete skin'}
                              >
                                <IconTrash size={12} />
                                {confirmDelete && (
                                  <span>{isZh ? '确认?' : 'Sure?'}</span>
                                )}
                              </button>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </>
              )}

              {/* ============================================================ */}
              {/* TAB 2: COLORS & MATERIAL */}
              {/* ============================================================ */}
              {studioTab === 'colors' && (
                <>
                  <div className="flex flex-col gap-2">
                    <SectionTitle title={isZh ? '界面配色 (UI Chrome)' : 'UI Chrome'} />
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                      {UI_CHROME_COLOR_FIELDS.map((field) => (
                        <ColorRow
                          key={field.key}
                          label={isZh ? field.labelZh : field.labelEn}
                          sublabel={field.key}
                          value={activeCfg.colors[field.key]}
                          fallback={field.fallback(baseTokens, activeCfg.colors)}
                          onChange={(val) => patchColor(field.key, val)}
                          onClear={() => patchColor(field.key, undefined)}
                          isZh={isZh}
                        />
                      ))}
                    </div>
                  </div>

                  <div className="flex flex-col gap-2 pt-3" style={{ borderTop: '1px solid var(--tv-border)' }}>
                    <SectionTitle title={isZh ? 'K线与影线' : 'Candles & Wicks'} />
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                      {CANDLE_COLOR_FIELDS.map((field) => (
                        <ColorRow
                          key={field.key}
                          label={isZh ? field.labelZh : field.labelEn}
                          sublabel={field.key}
                          value={activeCfg.colors[field.key]}
                          fallback={field.fallback(baseTokens, activeCfg.colors)}
                          onChange={(val) => patchColor(field.key, val)}
                          onClear={() => patchColor(field.key, undefined)}
                          isZh={isZh}
                        />
                      ))}
                    </div>
                  </div>

                  <div className="flex flex-col gap-2 pt-3" style={{ borderTop: '1px solid var(--tv-border)' }}>
                    <SectionTitle title={isZh ? '交易叠加层' : 'Trading Overlays'} />
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                      {TRADING_COLOR_FIELDS.map((field) => (
                        <ColorRow
                          key={field.key}
                          label={isZh ? field.labelZh : field.labelEn}
                          sublabel={field.key}
                          value={activeCfg.colors[field.key]}
                          fallback={field.fallback(baseTokens, activeCfg.colors)}
                          onChange={(val) => patchColor(field.key, val)}
                          onClear={() => patchColor(field.key, undefined)}
                          isZh={isZh}
                        />
                      ))}
                    </div>
                  </div>

                  <div className="flex flex-col gap-2 pt-3" style={{ borderTop: '1px solid var(--tv-border)' }}>
                    <SectionTitle title={isZh ? '晒单卡' : 'Share Card'} />
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                      {SHARE_CARD_COLOR_FIELDS.map((field) => (
                        <ColorRow
                          key={field.key}
                          label={isZh ? field.labelZh : field.labelEn}
                          sublabel={`shareCard.${field.key}`}
                          value={activeCfg.shareCard[field.key]}
                          fallback={field.fallback(baseTokens, activeCfg.colors)}
                          onChange={(val) => patchShareCard({ [field.key]: val })}
                          onClear={() => patchShareCard({ [field.key]: undefined })}
                          isZh={isZh}
                        />
                      ))}
                      <div
                        className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-md border"
                        style={{
                          backgroundColor: 'var(--tv-glass-subtle)',
                          borderColor: 'var(--tv-glass-border)',
                        }}
                      >
                        <div className="min-w-0">
                          <div className="text-[12px] font-medium truncate">
                            {isZh ? '水印文字' : 'Watermark Text'}
                          </div>
                          <div
                            className="text-[10.5px] opacity-80 truncate"
                            style={{ color: 'var(--tv-text-sec)', fontFamily: 'var(--tv-font-mono)' }}
                          >
                            shareCard.watermarkText
                          </div>
                        </div>
                        <input
                          type="text"
                          value={activeCfg.shareCard.watermarkText ?? ''}
                          placeholder="Tradiya"
                          onChange={(e) =>
                            patchShareCard({
                              watermarkText: e.target.value || undefined,
                            })
                          }
                          className="tv-input !h-7 w-[148px] !px-2 !text-[12px]"
                        />
                      </div>
                    </div>
                  </div>

                  <div className="flex flex-col gap-2.5 pt-3" style={{ borderTop: '1px solid var(--tv-border)' }}>
                    <SectionTitle title={isZh ? '几何与材质参数' : 'Geometry & Material'} />
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                      {GEOMETRY_SLIDERS.map((slider) => {
                        const raw = activeCfg.geometry[slider.key];
                        const val = typeof raw === 'number' ? raw : slider.defaultValue;
                        return (
                          <SliderRow
                            key={slider.key}
                            label={isZh ? slider.labelZh : slider.labelEn}
                            value={val}
                            defaultValue={slider.defaultValue}
                            min={slider.min}
                            max={slider.max}
                            step={slider.step}
                            unit={slider.unit}
                            hasOverride={raw !== undefined}
                            onChange={(next) => patchGeometry({ [slider.key]: next })}
                            onReset={() => patchGeometry({ [slider.key]: undefined })}
                            isZh={isZh}
                          />
                        );
                      })}
                    </div>

                    <div
                      className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-md border"
                      style={{
                        backgroundColor: 'var(--tv-glass-subtle)',
                        borderColor: 'var(--tv-glass-border)',
                      }}
                    >
                      <span className="text-[12px] font-medium">
                        {isZh ? '图表背景填充模式 (chartBackgroundFit)' : 'Chart Background Fit'}
                      </span>
                      <div className="flex items-center gap-1.5 flex-wrap">
                        {CHART_BG_FIT_OPTIONS.map((opt) => {
                          const selected =
                            (activeCfg.geometry.chartBackgroundFit ?? 'cover') === opt.value;
                          return (
                            <button
                              key={opt.value}
                              type="button"
                              onClick={() => {
                                skinAudioEngine.play('ui-click');
                                patchGeometry({ chartBackgroundFit: opt.value });
                              }}
                              className={`tv-btn !h-7 !px-2.5 text-[11.5px] ${
                                selected ? 'is-active' : ''
                              }`}
                              style={{
                                border: selected
                                  ? '1px solid var(--tv-accent)'
                                  : '1px solid var(--tv-glass-border)',
                              }}
                            >
                              {isZh ? opt.labelZh : opt.labelEn}
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    {/* Precision Instrument Grid & Watermark Controls */}
                    <div
                      className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-md border"
                      style={{
                        backgroundColor: 'var(--tv-glass-subtle)',
                        borderColor: 'var(--tv-glass-border)',
                      }}
                    >
                      <span className="text-[12px] font-medium">
                        {isZh ? '网格样式 (gridPattern)' : 'Grid Pattern'}
                      </span>
                      <div className="flex items-center gap-1.5 flex-wrap">
                        {GRID_PATTERN_OPTIONS.map((opt) => {
                          const selected =
                            (activeCfg.geometry.gridPattern ?? 'lines') === opt.value;
                          return (
                            <button
                              key={opt.value}
                              type="button"
                              onClick={() => {
                                skinAudioEngine.play('ui-click');
                                patchGeometry({ gridPattern: opt.value });
                              }}
                              className={`tv-btn !h-7 !px-2.5 text-[11.5px] ${
                                selected ? 'is-active' : ''
                              }`}
                              style={{
                                border: selected
                                  ? '1px solid var(--tv-accent)'
                                  : '1px solid var(--tv-glass-border)',
                              }}
                            >
                              {isZh ? opt.labelZh : opt.labelEn}
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    <div
                      className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-md border"
                      style={{
                        backgroundColor: 'var(--tv-glass-subtle)',
                        borderColor: 'var(--tv-glass-border)',
                      }}
                    >
                      <span className="text-[12px] font-medium">
                        {isZh ? '水印位置 (watermarkPosition)' : 'Watermark Position'}
                      </span>
                      <div className="flex items-center gap-1.5 flex-wrap">
                        {WATERMARK_POS_OPTIONS.map((opt) => {
                          const selected =
                            (activeCfg.geometry.watermarkPosition ?? 'center') === opt.value;
                          return (
                            <button
                              key={opt.value}
                              type="button"
                              onClick={() => {
                                skinAudioEngine.play('ui-click');
                                patchGeometry({ watermarkPosition: opt.value });
                              }}
                              className={`tv-btn !h-7 !px-2.5 text-[11.5px] ${
                                selected ? 'is-active' : ''
                              }`}
                              style={{
                                border: selected
                                  ? '1px solid var(--tv-accent)'
                                  : '1px solid var(--tv-glass-border)',
                              }}
                            >
                              {isZh ? opt.labelZh : opt.labelEn}
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    <div
                      className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-md border"
                      style={{
                        backgroundColor: 'var(--tv-glass-subtle)',
                        borderColor: 'var(--tv-glass-border)',
                      }}
                    >
                      <div className="min-w-0">
                        <div className="text-[12px] font-medium">
                          {isZh ? '工程水印文案' : 'Chart Watermark Text'}
                        </div>
                        <div className="text-[10.5px]" style={{ color: 'var(--tv-text-sec)' }}>
                          {isZh ? '支持 {SYMBOL} 与 {INTERVAL} 占位符' : 'Supports {SYMBOL} and {INTERVAL}'}
                        </div>
                      </div>
                      <input
                        type="text"
                        value={activeCfg.watermarkText ?? ''}
                        placeholder="{SYMBOL} // {INTERVAL}"
                        onChange={(e) =>
                          void updateActiveConfig((cfg) => ({
                            ...cfg,
                            watermarkText: e.target.value || undefined,
                          }))
                        }
                        className="tv-input !h-7 w-[210px] text-[12px] font-mono"
                      />
                    </div>

                    <div className="grid grid-cols-2 md:grid-cols-3 gap-2">
                      <ToggleSwitch
                        label={isZh ? '阳线空心 (瑞士风)' : 'Hollow Up Candles'}
                        checked={Boolean(activeCfg.colors.candleHollowUp)}
                        onChange={(candleHollowUp) => patchColor('candleHollowUp', candleHollowUp)}
                      />
                      <ToggleSwitch
                        label={isZh ? '阴线空心' : 'Hollow Down Candles'}
                        checked={Boolean(activeCfg.colors.candleHollowDown)}
                        onChange={(candleHollowDown) =>
                          patchColor('candleHollowDown', candleHollowDown)
                        }
                      />
                      <ToggleSwitch
                        label={isZh ? '最新价线辉光' : 'Last Price Glow'}
                        checked={Boolean(activeCfg.colors.lastPriceGlow)}
                        onChange={(lastPriceGlow) => patchColor('lastPriceGlow', lastPriceGlow)}
                      />
                      <ToggleSwitch
                        label={isZh ? '巨量柱扫描高光' : 'Volume Spike Glow'}
                        checked={Boolean(activeCfg.colors.volumeSpikeGlow)}
                        onChange={(volumeSpikeGlow) =>
                          patchColor('volumeSpikeGlow', volumeSpikeGlow)
                        }
                      />
                      <ToggleSwitch
                        label={isZh ? '侧栏斜杠警示纹' : 'Hazard Edge Stripe'}
                        checked={Boolean(activeCfg.geometry.hazardStripe)}
                        onChange={(hazardStripe) => patchGeometry({ hazardStripe })}
                      />
                    </div>
                  </div>
                </>
              )}

              {/* ============================================================ */}
              {/* TAB 3: ASSETS & CURSOR */}
              {/* ============================================================ */}
              {studioTab === 'assets' && (
                <>
                  <div className="flex flex-col gap-2">
                    <SectionTitle title={isZh ? '贴图与光标资源' : 'Textures & Cursor Assets'} />
                    <div className="grid grid-cols-2 md:grid-cols-3 gap-2.5">
                      {IMAGE_TEXTURE_SLOTS.map((slot) => {
                        const resolvedImg = resolved.assets.resolveImage(slot.key);
                        const inputId = `skin-img-${slot.key.replace(/[^a-z0-9]/gi, '-')}`;
                        return (
                          <div
                            key={slot.key}
                            className="p-2.5 rounded-md border flex flex-col gap-2"
                            style={{
                              backgroundColor: 'var(--tv-glass-subtle)',
                              borderColor: resolvedImg
                                ? 'var(--tv-accent)'
                                : 'var(--tv-glass-border)',
                            }}
                          >
                            <div
                              className="h-20 rounded overflow-hidden flex items-center justify-center relative border"
                              style={{
                                backgroundColor: 'var(--tv-bg)',
                                borderColor: 'var(--tv-glass-border)',
                                backgroundImage:
                                  'linear-gradient(45deg, rgba(128,128,128,0.12) 25%, transparent 25%), linear-gradient(-45deg, rgba(128,128,128,0.12) 25%, transparent 25%), linear-gradient(45deg, transparent 75%, rgba(128,128,128,0.12) 75%), linear-gradient(-45deg, transparent 75%, rgba(128,128,128,0.12) 75%)',
                                backgroundSize: '12px 12px',
                                backgroundPosition: '0 0, 0 6px, 6px -6px, -6px 0px',
                              }}
                            >
                              {resolvedImg ? (
                                <img
                                  src={resolvedImg.url}
                                  alt={slot.key}
                                  className="max-w-full max-h-full object-contain"
                                />
                              ) : (
                                <span
                                  className="text-[10.5px]"
                                  style={{ color: 'var(--tv-text-sec)' }}
                                >
                                  {isZh ? '未设置' : 'Empty'}
                                </span>
                              )}
                            </div>

                            <div className="min-w-0">
                              <div className="text-[12px] font-medium truncate">
                                {isZh ? slot.labelZh : slot.labelEn}
                              </div>
                              <div
                                className="text-[10px] truncate opacity-75"
                                style={{
                                  color: 'var(--tv-text-sec)',
                                  fontFamily: 'var(--tv-font-mono)',
                                }}
                              >
                                {resolvedImg?.path ?? slot.key}
                              </div>
                            </div>

                            <div className="flex items-center gap-1.5 mt-auto">
                              <label
                                htmlFor={inputId}
                                className="tv-btn !h-7 !px-2 text-[11px] flex-1 is-active cursor-pointer"
                              >
                                <IconUpload size={11} />
                                <span>{isZh ? '上传' : 'Upload'}</span>
                              </label>
                              <input
                                id={inputId}
                                type="file"
                                accept="image/png,image/webp,image/jpeg,image/gif,image/svg+xml"
                                className="hidden"
                                onChange={(e) => {
                                  const file = e.target.files?.[0] ?? null;
                                  e.target.value = '';
                                  if (file) void uploadImageSlot(slot.key, file);
                                }}
                              />
                              <button
                                type="button"
                                disabled={!resolvedImg}
                                onClick={() => void uploadImageSlot(slot.key, null)}
                                className="tv-btn !h-7 !w-7 !p-0 justify-center"
                                title={isZh ? '清除' : 'Clear'}
                              >
                                <IconTrash size={12} />
                              </button>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>

                  {/* Cursor Controls */}
                  <div className="flex flex-col gap-2.5 pt-3" style={{ borderTop: '1px solid var(--tv-border)' }}>
                    <SectionTitle title={isZh ? '光标行为控制' : 'Cursor Controls'} />
                    <div className="grid grid-cols-2 md:grid-cols-4 gap-2">
                      <ToggleSwitch
                        label={isZh ? '启用自定义光标' : 'Enabled'}
                        checked={activeCfg.cursor.enabled}
                        onChange={(enabled) => patchCursor({ enabled })}
                      />
                      <ToggleSwitch
                        label={isZh ? '移动旋转' : 'Rotate'}
                        checked={activeCfg.cursor.rotate}
                        onChange={(rotate) => patchCursor({ rotate })}
                      />
                      <ToggleSwitch
                        label={isZh ? '点击缩放' : 'Expand'}
                        checked={activeCfg.cursor.expand}
                        onChange={(expand) => patchCursor({ expand })}
                      />
                      <ToggleSwitch
                        label={isZh ? '拖尾效果' : 'Trail'}
                        checked={activeCfg.cursor.trail}
                        onChange={(trail) => patchCursor({ trail })}
                      />
                      <ToggleSwitch
                        label={isZh ? '光学靶心锁定框' : 'Target-Lock Reticle'}
                        checked={Boolean(activeCfg.cursor.crosshairLockReticle)}
                        onChange={(crosshairLockReticle) =>
                          patchCursor({ crosshairLockReticle })
                        }
                      />
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5">
                      <SliderRow
                        label={isZh ? '光标缩放 (scale)' : 'Cursor Scale'}
                        value={activeCfg.cursor.scale}
                        defaultValue={1}
                        min={0.5}
                        max={2.5}
                        step={0.05}
                        unit="x"
                        hasOverride={activeCfg.cursor.scale !== 1}
                        onChange={(scale) => patchCursor({ scale })}
                        onReset={() => patchCursor({ scale: 1 })}
                        isZh={isZh}
                      />
                      <SliderRow
                        label={isZh ? '十字中心大小' : 'Crosshair Center Size'}
                        value={activeCfg.cursor.crosshairCenterSize ?? 24}
                        defaultValue={24}
                        min={12}
                        max={48}
                        step={1}
                        unit="px"
                        hasOverride={activeCfg.cursor.crosshairCenterSize !== undefined}
                        onChange={(crosshairCenterSize) =>
                          patchCursor({ crosshairCenterSize })
                        }
                        onReset={() => patchCursor({ crosshairCenterSize: 24 })}
                        isZh={isZh}
                      />
                      <div
                        className="flex flex-col justify-center gap-1.5 px-3 py-2 rounded-md border"
                        style={{
                          backgroundColor: 'var(--tv-glass-subtle)',
                          borderColor: 'var(--tv-glass-border)',
                        }}
                      >
                        <span className="text-[12px] font-medium">
                          {isZh ? '作用范围 (scope)' : 'Cursor Scope'}
                        </span>
                        <div className="flex items-center gap-1">
                          {(['app', 'chart', 'off'] as SkinCursorScope[]).map((scope) => {
                            const selected = activeCfg.cursor.scope === scope;
                            return (
                              <button
                                key={scope}
                                type="button"
                                onClick={() => {
                                  skinAudioEngine.play('ui-click');
                                  patchCursor({ scope });
                                }}
                                className={`tv-btn !h-7 flex-1 !px-1 text-[11.5px] ${
                                  selected ? 'is-active' : ''
                                }`}
                                style={{
                                  border: selected
                                    ? '1px solid var(--tv-accent)'
                                    : '1px solid var(--tv-glass-border)',
                                }}
                              >
                                {scope === 'app'
                                  ? isZh ? '全局' : 'App'
                                  : scope === 'chart'
                                    ? isZh ? '图表' : 'Chart'
                                    : isZh ? '关闭' : 'Off'}
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    </div>
                  </div>

                  {/* Quick Icon Overrides */}
                  <div className="flex flex-col gap-2 pt-3" style={{ borderTop: '1px solid var(--tv-border)' }}>
                    <SectionTitle title={isZh ? '侧栏图标快捷覆盖' : 'Quick Icon Overrides'} />
                    <div className="grid grid-cols-2 md:grid-cols-4 gap-2">
                      {ICON_OVERRIDE_SLOTS.map((slot) => {
                        const resolvedImg = resolved.assets.resolveImage(slot.key);
                        const inputId = `skin-icon-${slot.key.replace(/[^a-z0-9]/gi, '-')}`;
                        return (
                          <div
                            key={slot.key}
                            className="flex items-center gap-2 p-2 rounded-md border"
                            style={{
                              backgroundColor: 'var(--tv-glass-subtle)',
                              borderColor: resolvedImg
                                ? 'var(--tv-accent)'
                                : 'var(--tv-glass-border)',
                            }}
                          >
                            <div
                              className="w-8 h-8 rounded shrink-0 flex items-center justify-center border overflow-hidden"
                              style={{
                                backgroundColor: 'var(--tv-bg)',
                                borderColor: 'var(--tv-glass-border)',
                              }}
                            >
                              {resolvedImg ? (
                                <img
                                  src={resolvedImg.url}
                                  alt={slot.key}
                                  className="w-5 h-5 object-contain"
                                />
                              ) : (
                                <span
                                  className="text-[10px]"
                                  style={{ color: 'var(--tv-text-sec)' }}
                                >
                                  —
                                </span>
                              )}
                            </div>
                            <div className="flex-1 min-w-0">
                              <div className="text-[11.5px] font-medium truncate">
                                {isZh ? slot.labelZh : slot.labelEn}
                              </div>
                              <div className="flex items-center gap-1 mt-0.5">
                                <label
                                  htmlFor={inputId}
                                  className="text-[10.5px] cursor-pointer hover:underline"
                                  style={{ color: 'var(--tv-accent)' }}
                                >
                                  {isZh ? '上传' : 'Upload'}
                                </label>
                                <input
                                  id={inputId}
                                  type="file"
                                  accept="image/png,image/webp,image/svg+xml,image/jpeg"
                                  className="hidden"
                                  onChange={(e) => {
                                    const file = e.target.files?.[0] ?? null;
                                    e.target.value = '';
                                    if (file) void uploadImageSlot(slot.key, file);
                                  }}
                                />
                                {resolvedImg && (
                                  <button
                                    type="button"
                                    onClick={() => void uploadImageSlot(slot.key, null)}
                                    className="text-[10.5px] bg-transparent border-0 p-0 cursor-pointer hover:underline"
                                    style={{ color: 'var(--tv-down)' }}
                                  >
                                    {isZh ? '清除' : 'Clear'}
                                  </button>
                                )}
                              </div>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                </>
              )}

              {/* ============================================================ */}
              {/* TAB 4: FONTS & AUDIO */}
              {/* ============================================================ */}
              {studioTab === 'audio' && (
                <>
                  <div className="flex flex-col gap-2.5">
                    <SectionTitle title={isZh ? '自定义字体' : 'Custom Fonts'} />
                    <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5">
                      {FONT_SLOTS.map((slot) => {
                        const resolvedFont = resolved.assets.resolveFont(slot.key);
                        const inputId = `skin-font-${slot.key.replace(/[^a-z0-9]/gi, '-')}`;
                        return (
                          <div
                            key={slot.key}
                            className="p-3 rounded-md border flex flex-col gap-2"
                            style={{
                              backgroundColor: 'var(--tv-glass-subtle)',
                              borderColor: resolvedFont
                                ? 'var(--tv-accent)'
                                : 'var(--tv-glass-border)',
                            }}
                          >
                            <div className="min-w-0">
                              <div className="text-[12.5px] font-medium truncate">
                                {isZh ? slot.labelZh : slot.labelEn}
                              </div>
                              <div
                                className="text-[10.5px] truncate mt-0.5"
                                style={{
                                  color: resolvedFont ? 'var(--tv-accent)' : 'var(--tv-text-sec)',
                                  fontFamily: 'var(--tv-font-mono)',
                                }}
                              >
                                {resolvedFont ? resolvedFont.path : `${slot.key}.woff2`}
                              </div>
                            </div>
                            <div className="flex items-center gap-1.5">
                              <label
                                htmlFor={inputId}
                                className="tv-btn !h-7 !px-2.5 text-[11.5px] is-active flex-1 cursor-pointer"
                              >
                                <IconUpload size={12} />
                                <span>{isZh ? '上传字体' : 'Upload Font'}</span>
                              </label>
                              <input
                                id={inputId}
                                type="file"
                                accept=".woff2,.ttf,.otf"
                                className="hidden"
                                onChange={(e) => {
                                  const file = e.target.files?.[0] ?? null;
                                  e.target.value = '';
                                  if (file) void uploadFontSlot(slot.key, file);
                                }}
                              />
                              <button
                                type="button"
                                disabled={!resolvedFont}
                                onClick={() => void uploadFontSlot(slot.key, null)}
                                className="tv-btn !h-7 !w-7 !p-0 justify-center"
                                title={isZh ? '清除' : 'Clear'}
                              >
                                <IconTrash size={12} />
                              </button>
                            </div>
                          </div>
                        );
                      })}
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                      <SliderRow
                        label={isZh ? '界面字号 (uiFontSize)' : 'UI Font Size'}
                        value={activeCfg.fonts.uiFontSize ?? 13}
                        defaultValue={13}
                        min={10}
                        max={20}
                        step={1}
                        unit="px"
                        hasOverride={activeCfg.fonts.uiFontSize !== undefined}
                        onChange={(uiFontSize) =>
                          void updateActiveConfig((cfg) => ({
                            ...cfg,
                            fonts: { ...cfg.fonts, uiFontSize },
                          }))
                        }
                        onReset={() =>
                          void updateActiveConfig((cfg) => ({
                            ...cfg,
                            fonts: { ...cfg.fonts, uiFontSize: undefined },
                          }))
                        }
                        isZh={isZh}
                      />
                      <SliderRow
                        label={isZh ? '坐标轴字号 (axisFontSize)' : 'Axis Font Size'}
                        value={activeCfg.fonts.axisFontSize ?? 11}
                        defaultValue={11}
                        min={9}
                        max={16}
                        step={1}
                        unit="px"
                        hasOverride={activeCfg.fonts.axisFontSize !== undefined}
                        onChange={(axisFontSize) =>
                          void updateActiveConfig((cfg) => ({
                            ...cfg,
                            fonts: { ...cfg.fonts, axisFontSize },
                          }))
                        }
                        onReset={() =>
                          void updateActiveConfig((cfg) => ({
                            ...cfg,
                            fonts: { ...cfg.fonts, axisFontSize: undefined },
                          }))
                        }
                        isZh={isZh}
                      />
                    </div>
                  </div>

                  {/* Audio global controls */}
                  <div className="flex flex-col gap-2.5 pt-3" style={{ borderTop: '1px solid var(--tv-border)' }}>
                    <SectionTitle title={isZh ? '音效引擎与音量' : 'Audio Engine & Volume'} />
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                      <ToggleSwitch
                        label={isZh ? '启用皮肤音效 (enabled)' : 'Enable Skin Audio'}
                        checked={activeCfg.audio.enabled}
                        onChange={(enabled) => patchAudio({ enabled })}
                      />
                      <ToggleSwitch
                        label={isZh ? '缺失时使用合成音效回退' : 'Use Synth Fallback'}
                        checked={activeCfg.audio.useSynthFallback}
                        onChange={(useSynthFallback) => patchAudio({ useSynthFallback })}
                      />
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                      {(
                        [
                          { key: 'masterVolume', zh: '主音量', en: 'Master Volume', def: 0.65 },
                          { key: 'uiVolume', zh: '界面音量', en: 'UI Volume', def: 0.5 },
                          { key: 'tradeVolume', zh: '交易音量', en: 'Trade Volume', def: 0.75 },
                          { key: 'alertVolume', zh: '提醒音量', en: 'Alert Volume', def: 0.85 },
                        ] as const
                      ).map((item) => (
                        <SliderRow
                          key={item.key}
                          label={isZh ? item.zh : item.en}
                          value={activeCfg.audio[item.key]}
                          defaultValue={item.def}
                          min={0}
                          max={1}
                          step={0.01}
                          displayTransform={(v) => `${Math.round(v * 100)}%`}
                          hasOverride={activeCfg.audio[item.key] !== item.def}
                          onChange={(next) => patchAudio({ [item.key]: next })}
                          onReset={() => patchAudio({ [item.key]: item.def })}
                          isZh={isZh}
                        />
                      ))}
                    </div>
                  </div>

                  {/* Per-event list (17 SkinAudioEvents) */}
                  <div className="flex flex-col gap-2 pt-3" style={{ borderTop: '1px solid var(--tv-border)' }}>
                    <SectionTitle
                      title={
                        isZh
                          ? `音效事件映射 (${AUDIO_EVENTS.length})`
                          : `Audio Event Slots (${AUDIO_EVENTS.length})`
                      }
                    />
                    <div className="flex flex-col gap-1.5">
                      {AUDIO_EVENTS.map((item) => {
                        const resolvedAudio = resolved.assets.resolveAudio(`audio/${item.event}`);
                        const inputId = `skin-audio-${item.event}`;
                        return (
                          <div
                            key={item.event}
                            className="flex items-center justify-between gap-2 px-3 py-1.5 rounded-md border"
                            style={{
                              backgroundColor: 'var(--tv-glass-subtle)',
                              borderColor: resolvedAudio
                                ? 'var(--tv-accent)'
                                : 'var(--tv-glass-border)',
                            }}
                          >
                            <div className="flex items-center gap-2 min-w-0">
                              <span
                                className="px-1.5 py-0.5 rounded text-[9.5px] font-semibold uppercase shrink-0"
                                style={{
                                  backgroundColor:
                                    item.category === 'alert'
                                      ? 'rgba(245, 158, 11, 0.16)'
                                      : item.category === 'trade'
                                        ? 'var(--tv-accent-soft)'
                                        : 'var(--tv-glass-hover)',
                                  color:
                                    item.category === 'alert'
                                      ? '#f59e0b'
                                      : item.category === 'trade'
                                        ? 'var(--tv-accent)'
                                        : 'var(--tv-text-sec)',
                                }}
                              >
                                {item.category}
                              </span>
                              <div className="min-w-0">
                                <div className="text-[12px] font-medium truncate">
                                  {isZh ? item.labelZh : item.labelEn}
                                </div>
                                <div
                                  className="text-[10px] opacity-75 truncate"
                                  style={{
                                    color: 'var(--tv-text-sec)',
                                    fontFamily: 'var(--tv-font-mono)',
                                  }}
                                >
                                  {resolvedAudio?.path ?? `audio/${item.event}`}
                                </div>
                              </div>
                            </div>

                            <div className="flex items-center gap-1.5 shrink-0">
                              <span
                                className="px-1.5 py-0.5 rounded text-[10px] font-medium"
                                style={{
                                  backgroundColor: resolvedAudio
                                    ? 'var(--tv-accent-soft)'
                                    : 'var(--tv-glass-hover)',
                                  color: resolvedAudio
                                    ? 'var(--tv-accent)'
                                    : 'var(--tv-text-sec)',
                                }}
                              >
                                {resolvedAudio
                                  ? isZh ? '自定义' : 'Custom'
                                  : isZh ? '合成回退' : 'Synth Fallback'}
                              </span>

                              <button
                                type="button"
                                onClick={() => skinAudioEngine.play(item.event)}
                                className="tv-btn !h-7 !px-2 text-[11px]"
                                title={isZh ? '试听' : 'Preview'}
                              >
                                <IconPlay size={11} />
                                <span>{isZh ? '试听' : 'Test'}</span>
                              </button>

                              <label
                                htmlFor={inputId}
                                className="tv-btn !h-7 !px-2 text-[11px] is-active cursor-pointer"
                              >
                                <IconUpload size={11} />
                                <span>{isZh ? '上传' : 'Upload'}</span>
                              </label>
                              <input
                                id={inputId}
                                type="file"
                                accept=".wav,.ogg,.mp3,.webm,audio/*"
                                className="hidden"
                                onChange={(e) => {
                                  const file = e.target.files?.[0] ?? null;
                                  e.target.value = '';
                                  if (file) void uploadAudioSlot(item.event, file);
                                }}
                              />

                              <button
                                type="button"
                                disabled={!resolvedAudio}
                                onClick={() => void uploadAudioSlot(item.event, null)}
                                className="tv-btn !h-7 !w-7 !p-0 justify-center"
                                title={isZh ? '清除自定义音频' : 'Clear custom audio'}
                              >
                                <IconTrash size={12} />
                              </button>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                </>
              )}

              {/* ============================================================ */}
              {/* TAB 5: LAYOUT & HUD */}
              {/* ============================================================ */}
              {studioTab === 'layout' && (
                <>
                  {/* Mode toggle */}
                  <div className="flex flex-col gap-2">
                    <SectionTitle title={isZh ? '工作区布局模式' : 'Workspace Layout Mode'} />
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                      {(
                        [
                          {
                            mode: 'classic' as const,
                            title: isZh ? 'Classic 经典布局' : 'Classic Layout',
                            desc: isZh
                              ? 'TradingView 标准分栏与右侧工具条'
                              : 'Standard TradingView chrome & right rail',
                          },
                          {
                            mode: 'free-grid' as const,
                            title: isZh ? 'Free-Grid 自由拖拽网格' : 'Free-Grid Layout',
                            desc: isZh
                              ? '自由摆放面板、尺寸缩放与悬浮 HUD 组件'
                              : 'Drag, resize panels freely with floating HUD widgets',
                          },
                        ] as const
                      ).map((opt) => {
                        const selected = activeLayout.mode === opt.mode;
                        return (
                          <button
                            key={opt.mode}
                            type="button"
                            onClick={() => {
                              skinAudioEngine.play('ui-switch');
                              void updateActiveLayout((layout) => ({
                                ...layout,
                                mode: opt.mode,
                              }));
                            }}
                            className={`tv-option-card p-3.5 text-left flex flex-col gap-1 ${
                              selected ? 'is-selected' : ''
                            }`}
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span className="font-semibold text-[13.5px]">{opt.title}</span>
                              {selected && (
                                <span
                                  className="inline-flex items-center gap-0.5 text-[10.5px] font-semibold"
                                  style={{ color: 'var(--tv-accent)' }}
                                >
                                  <IconCheck size={12} />
                                  {isZh ? '当前' : 'Active'}
                                </span>
                              )}
                            </div>
                            <span className="text-[11.5px]" style={{ color: 'var(--tv-text-sec)' }}>
                              {opt.desc}
                            </span>
                          </button>
                        );
                      })}
                    </div>

                    <button
                      type="button"
                      onClick={() => {
                        setStudioOpen(false);
                        setLayoutEditMode(true);
                      }}
                      className="tv-btn is-active !h-10 w-full text-[13px] font-semibold mt-1"
                      style={{ border: '1px solid var(--tv-accent)' }}
                    >
                      <IconMove size={15} />
                      <span>
                        {isZh
                          ? '进入画布拖拽编辑模式 (Ctrl+Alt+E)'
                          : 'Enter Canvas Drag-Edit Mode (Ctrl+Alt+E)'}
                      </span>
                    </button>
                  </div>

                  {/* Presets */}
                  <div className="flex flex-col gap-2 pt-3" style={{ borderTop: '1px solid var(--tv-border)' }}>
                    <SectionTitle title={isZh ? '快速布局预设' : 'Layout Presets'} />
                    <div className="grid grid-cols-1 md:grid-cols-3 gap-2">
                      {(
                        [
                          { key: 'classic', label: 'Classic' },
                          { key: 'pro-scalper', label: 'Pro Scalper Free-Grid' },
                          { key: 'amber-desk', label: 'Amber Terminal Desk' },
                        ] as const
                      ).map((preset) => (
                        <button
                          key={preset.key}
                          type="button"
                          onClick={() => handleApplyPreset(preset.key)}
                          className="tv-option-card px-3 py-2.5 text-[12.5px] font-medium text-center"
                        >
                          {preset.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* Chrome toggles */}
                  <div className="flex flex-col gap-2 pt-3" style={{ borderTop: '1px solid var(--tv-border)' }}>
                    <SectionTitle title={isZh ? '框架显隐 (Chrome)' : 'Chrome Toggles'} />
                    <div className="grid grid-cols-2 md:grid-cols-3 gap-2">
                      <ToggleSwitch
                        label={isZh ? '顶部栏' : 'Top Bar'}
                        checked={activeLayout.chrome.showTopBar}
                        onChange={(showTopBar) =>
                          void updateActiveLayout((l) => ({
                            ...l,
                            chrome: { ...l.chrome, showTopBar },
                          }))
                        }
                      />
                      <ToggleSwitch
                        label={isZh ? '左侧画图栏' : 'Left Drawing Bar'}
                        checked={activeLayout.chrome.showLeftDrawingBar}
                        onChange={(showLeftDrawingBar) =>
                          void updateActiveLayout((l) => ({
                            ...l,
                            chrome: { ...l.chrome, showLeftDrawingBar },
                          }))
                        }
                      />
                      <ToggleSwitch
                        label={isZh ? '右侧工具轨' : 'Right Rail'}
                        checked={activeLayout.chrome.showRightRail}
                        onChange={(showRightRail) =>
                          void updateActiveLayout((l) => ({
                            ...l,
                            chrome: { ...l.chrome, showRightRail },
                          }))
                        }
                      />
                      <ToggleSwitch
                        label={isZh ? '底部状态栏' : 'Bottom Strip'}
                        checked={activeLayout.chrome.showBottomStrip}
                        onChange={(showBottomStrip) =>
                          void updateActiveLayout((l) => ({
                            ...l,
                            chrome: { ...l.chrome, showBottomStrip },
                          }))
                        }
                      />
                      <ToggleSwitch
                        label={isZh ? '收藏工具栏' : 'Favorites Bar'}
                        checked={activeLayout.chrome.showFavoritesBar}
                        onChange={(showFavoritesBar) =>
                          void updateActiveLayout((l) => ({
                            ...l,
                            chrome: { ...l.chrome, showFavoritesBar },
                          }))
                        }
                      />
                      <ToggleSwitch
                        label={isZh ? '紧凑模式' : 'Compact Mode'}
                        checked={activeLayout.chrome.compactMode}
                        onChange={(compactMode) =>
                          void updateActiveLayout((l) => ({
                            ...l,
                            chrome: { ...l.chrome, compactMode },
                          }))
                        }
                      />
                      <ToggleSwitch
                        label={isZh ? '战术警报横幅' : 'Tactical Alert Banner'}
                        checked={Boolean(activeCfg.tactical?.tacticalBanner)}
                        onChange={(tacticalBanner) =>
                          void updateActiveConfig((cfg) => ({
                            ...cfg,
                            tactical: { ...cfg.tactical, tacticalBanner },
                          }))
                        }
                      />
                      <ToggleSwitch
                        label={isZh ? '通讯窗情绪联动' : 'Comms Mood Reactive'}
                        checked={activeCfg.tactical?.commsMoodReactive !== false}
                        onChange={(commsMoodReactive) =>
                          void updateActiveConfig((cfg) => ({
                            ...cfg,
                            tactical: { ...cfg.tactical, commsMoodReactive },
                          }))
                        }
                      />
                    </div>

                    <div
                      className="flex items-center justify-between gap-2 px-3 py-2 rounded-md border"
                      style={{
                        backgroundColor: 'var(--tv-glass-subtle)',
                        borderColor: 'var(--tv-glass-border)',
                      }}
                    >
                      <span className="text-[12px] font-medium">
                        {isZh ? '交互动效阻尼 (easingStyle)' : 'Animation Easing'}
                      </span>
                      <div className="flex items-center gap-1.5">
                        {(['smooth', 'mechanical'] as SkinEasingStyle[]).map((style) => {
                          const selected =
                            (activeCfg.animation.easingStyle ?? 'smooth') === style;
                          return (
                            <button
                              key={style}
                              type="button"
                              onClick={() => {
                                skinAudioEngine.play('ui-click');
                                void updateActiveConfig((cfg) => ({
                                  ...cfg,
                                  animation: { ...cfg.animation, easingStyle: style },
                                }));
                              }}
                              className={`tv-btn !h-7 !px-3 text-[11.5px] ${
                                selected ? 'is-active' : ''
                              }`}
                              style={{
                                border: selected
                                  ? '1px solid var(--tv-accent)'
                                  : '1px solid var(--tv-glass-border)',
                              }}
                            >
                              {style === 'mechanical'
                                ? isZh
                                  ? '机械卡扣 (Mechanical)'
                                  : 'Mechanical'
                                : isZh
                                  ? '顺滑 (Smooth)'
                                  : 'Smooth'}
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    <div
                      className="flex items-center justify-between gap-2 px-3 py-2 rounded-md border"
                      style={{
                        backgroundColor: 'var(--tv-glass-subtle)',
                        borderColor: 'var(--tv-glass-border)',
                      }}
                    >
                      <span className="text-[12px] font-medium">
                        {isZh ? '画图栏位置 (leftBarSide)' : 'Drawing Bar Side'}
                      </span>
                      <div className="flex items-center gap-1.5">
                        {(['left', 'right'] as const).map((side) => {
                          const selected = activeLayout.chrome.leftBarSide === side;
                          return (
                            <button
                              key={side}
                              type="button"
                              onClick={() => {
                                skinAudioEngine.play('ui-click');
                                void updateActiveLayout((l) => ({
                                  ...l,
                                  chrome: { ...l.chrome, leftBarSide: side },
                                }));
                              }}
                              className={`tv-btn !h-7 !px-3 text-[11.5px] ${selected ? 'is-active' : ''}`}
                              style={{
                                border: selected
                                  ? '1px solid var(--tv-accent)'
                                  : '1px solid var(--tv-glass-border)',
                              }}
                            >
                              {side === 'left' ? (isZh ? '左侧' : 'Left') : isZh ? '右侧' : 'Right'}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  </div>

                  {/* Grid settings */}
                  <div className="flex flex-col gap-2 pt-3" style={{ borderTop: '1px solid var(--tv-border)' }}>
                    <SectionTitle title={isZh ? '网格参数 (Grid)' : 'Grid Settings'} />
                    <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5">
                      <SliderRow
                        label={isZh ? '列数 (columns)' : 'Columns'}
                        value={activeLayout.grid.columns}
                        defaultValue={24}
                        min={4}
                        max={48}
                        step={1}
                        onChange={(columns) =>
                          void updateActiveLayout((l) => ({
                            ...l,
                            grid: { ...l.grid, columns },
                          }))
                        }
                        onReset={() =>
                          void updateActiveLayout((l) => ({
                            ...l,
                            grid: { ...l.grid, columns: 24 },
                          }))
                        }
                        isZh={isZh}
                      />
                      <SliderRow
                        label={isZh ? '行高 (rowHeight)' : 'Row Height'}
                        value={activeLayout.grid.rowHeight}
                        defaultValue={40}
                        min={16}
                        max={120}
                        step={2}
                        unit="px"
                        onChange={(rowHeight) =>
                          void updateActiveLayout((l) => ({
                            ...l,
                            grid: { ...l.grid, rowHeight },
                          }))
                        }
                        onReset={() =>
                          void updateActiveLayout((l) => ({
                            ...l,
                            grid: { ...l.grid, rowHeight: 40 },
                          }))
                        }
                        isZh={isZh}
                      />
                      <SliderRow
                        label={isZh ? '间距 (gap)' : 'Gap'}
                        value={activeLayout.grid.gap}
                        defaultValue={6}
                        min={0}
                        max={32}
                        step={1}
                        unit="px"
                        onChange={(gap) =>
                          void updateActiveLayout((l) => ({
                            ...l,
                            grid: { ...l.grid, gap },
                          }))
                        }
                        onReset={() =>
                          void updateActiveLayout((l) => ({
                            ...l,
                            grid: { ...l.grid, gap: 6 },
                          }))
                        }
                        isZh={isZh}
                      />
                    </div>
                  </div>

                  {/* Floating HUD Widgets */}
                  <div className="flex flex-col gap-2.5 pt-3" style={{ borderTop: '1px solid var(--tv-border)' }}>
                    <SectionTitle
                      title={
                        isZh
                          ? `悬浮 HUD 组件 (${activeLayout.hudWidgets.length})`
                          : `Floating HUD Widgets (${activeLayout.hudWidgets.length})`
                      }
                    />
                    <div className="flex flex-wrap items-center gap-1.5">
                      {HUD_WIDGET_TYPES.map((type) => {
                        const meta = WIDGET_CATALOG.find((m) => m.type === type);
                        return (
                          <button
                            key={type}
                            type="button"
                            onClick={() => handleAddHudWidget(type)}
                            className="tv-btn !h-7 !px-2.5 text-[11.5px]"
                            style={{ border: '1px solid var(--tv-glass-border)' }}
                          >
                            <IconPlus size={12} />
                            <span>
                              {meta ? (isZh ? meta.labelZh : meta.labelEn) : type}
                            </span>
                          </button>
                        );
                      })}
                    </div>

                    {activeLayout.hudWidgets.length === 0 ? (
                      <div
                        className="p-5 text-center rounded-md border text-[12px]"
                        style={{
                          backgroundColor: 'var(--tv-glass-subtle)',
                          borderColor: 'var(--tv-glass-border)',
                          color: 'var(--tv-text-sec)',
                        }}
                      >
                        {isZh
                          ? '暂无悬浮 HUD 组件，点击上方按钮添加。'
                          : 'No floating HUD widgets yet. Use the buttons above to add one.'}
                      </div>
                    ) : (
                      <div className="flex flex-col gap-2">
                        {activeLayout.hudWidgets.map((widget) => {
                          const meta = WIDGET_CATALOG.find((m) => m.type === widget.type);
                          return (
                            <div
                              key={widget.id}
                              className="p-3 rounded-md border flex flex-col gap-2.5"
                              style={{
                                backgroundColor: 'var(--tv-glass-subtle)',
                                borderColor: widget.visible
                                  ? 'var(--tv-glass-border)'
                                  : 'var(--tv-border)',
                                opacity: widget.visible ? 1 : 0.72,
                              }}
                            >
                              <div className="flex items-center justify-between gap-2">
                                <div className="min-w-0">
                                  <span className="font-semibold text-[12.5px]">
                                    {meta ? (isZh ? meta.labelZh : meta.labelEn) : widget.type}
                                  </span>
                                  <span
                                    className="ml-2 text-[10.5px]"
                                    style={{
                                      color: 'var(--tv-text-sec)',
                                      fontFamily: 'var(--tv-font-mono)',
                                    }}
                                  >
                                    {widget.id}
                                  </span>
                                </div>

                                <div className="flex items-center gap-1 shrink-0">
                                  <button
                                    type="button"
                                    onClick={() => {
                                      skinAudioEngine.play('ui-click');
                                      handlePatchHudWidget(widget.id, {
                                        visible: !widget.visible,
                                      });
                                    }}
                                    className={`tv-btn !h-7 !px-2 text-[11px] ${
                                      widget.visible ? 'is-active' : ''
                                    }`}
                                  >
                                    {widget.visible ? (
                                      <IconEye size={13} />
                                    ) : (
                                      <IconEyeOff size={13} />
                                    )}
                                    <span>
                                      {widget.visible
                                        ? isZh ? '显示' : 'Shown'
                                        : isZh ? '隐藏' : 'Hidden'}
                                    </span>
                                  </button>

                                  <button
                                    type="button"
                                    onClick={() => handleDeleteHudWidget(widget.id)}
                                    className="tv-btn !h-7 !w-7 !p-0 justify-center"
                                    style={{ color: 'var(--tv-down)' }}
                                    title={isZh ? '删除' : 'Delete'}
                                  >
                                    <IconTrash size={13} />
                                  </button>
                                </div>
                              </div>

                              <div className="grid grid-cols-1 md:grid-cols-3 gap-2">
                                <div className="flex flex-col gap-1">
                                  <span
                                    className="text-[11px]"
                                    style={{ color: 'var(--tv-text-sec)' }}
                                  >
                                    {isZh ? '锚点 (anchor)' : 'Anchor'}
                                  </span>
                                  <div className="grid grid-cols-2 gap-1">
                                    {HUD_ANCHORS.map((anc) => {
                                      const selected = widget.anchor === anc.value;
                                      return (
                                        <button
                                          key={anc.value}
                                          type="button"
                                          onClick={() => {
                                            skinAudioEngine.play('ui-click');
                                            handlePatchHudWidget(widget.id, {
                                              anchor: anc.value,
                                            });
                                          }}
                                          className={`tv-btn !h-6 !px-1 text-[10.5px] ${
                                            selected ? 'is-active' : ''
                                          }`}
                                          style={{
                                            border: selected
                                              ? '1px solid var(--tv-accent)'
                                              : '1px solid var(--tv-glass-border)',
                                          }}
                                        >
                                          {isZh ? anc.labelZh : anc.labelEn}
                                        </button>
                                      );
                                    })}
                                  </div>
                                </div>

                                <SliderRow
                                  label={isZh ? '缩放 (scale)' : 'Scale'}
                                  value={widget.scale}
                                  defaultValue={1}
                                  min={0.5}
                                  max={2}
                                  step={0.05}
                                  unit="x"
                                  onChange={(scale) =>
                                    handlePatchHudWidget(widget.id, { scale })
                                  }
                                  isZh={isZh}
                                />

                                <SliderRow
                                  label={isZh ? '不透明度 (opacity)' : 'Opacity'}
                                  value={widget.opacity}
                                  defaultValue={0.92}
                                  min={0.1}
                                  max={1}
                                  step={0.02}
                                  displayTransform={(v) => `${Math.round(v * 100)}%`}
                                  onChange={(opacity) =>
                                    handlePatchHudWidget(widget.id, { opacity })
                                  }
                                  isZh={isZh}
                                />
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                </>
              )}

              {/* ============================================================ */}
              {/* TAB 6: SOURCE EDITOR */}
              {/* ============================================================ */}
              {studioTab === 'source' && (
                <div className="flex flex-col gap-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5">
                      {(['skin.ini', 'layout.json', 'custom.css'] as const).map((sub) => {
                        const selected = sourceSubTab === sub;
                        const dirty =
                          sub === 'skin.ini'
                            ? draftIni !== (activeBundle.skinIni ?? '')
                            : sub === 'layout.json'
                              ? draftLayout !==
                                (activeBundle.layoutJson ??
                                  JSON.stringify(DEFAULT_CLASSIC_LAYOUT, null, 2))
                              : draftCss !== (activeBundle.customCss ?? '');
                        return (
                          <button
                            key={sub}
                            type="button"
                            onClick={() => {
                              skinAudioEngine.play('ui-click');
                              setSourceSubTab(sub);
                            }}
                            className={`tv-btn !h-8 !px-3 text-[12px] ${
                              selected ? 'is-active' : ''
                            }`}
                            style={{
                              border: selected
                                ? '1px solid var(--tv-accent)'
                                : '1px solid var(--tv-glass-border)',
                              fontFamily: 'var(--tv-font-mono)',
                            }}
                          >
                            <span>{sub}</span>
                            {dirty && (
                              <span
                                className="w-1.5 h-1.5 rounded-full"
                                style={{ backgroundColor: '#f59e0b' }}
                              />
                            )}
                          </button>
                        );
                      })}
                    </div>

                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        disabled={!isSourceDirty}
                        onClick={() => {
                          skinAudioEngine.play('ui-click');
                          setDraftIni(activeBundle.skinIni ?? '');
                          setDraftLayout(
                            activeBundle.layoutJson ??
                              JSON.stringify(DEFAULT_CLASSIC_LAYOUT, null, 2),
                          );
                          setDraftCss(activeBundle.customCss ?? '');
                        }}
                        className="tv-btn !h-8 !px-3 text-[12px]"
                        style={{ border: '1px solid var(--tv-glass-border)' }}
                      >
                        <IconReset size={12} />
                        <span>{isZh ? '还原' : 'Revert'}</span>
                      </button>

                      <button
                        type="button"
                        disabled={Boolean(layoutJsonError) || !isSourceDirty}
                        onClick={() => void handleSaveSource()}
                        className="tv-btn is-active !h-8 !px-3.5 text-[12px] font-semibold"
                        style={{
                          border: '1px solid var(--tv-accent)',
                        }}
                      >
                        <IconCheck size={13} />
                        <span>
                          {sourceSavedNotice
                            ? isZh ? '已保存' : 'Saved'
                            : isZh ? '应用并保存' : 'Apply & Save'}
                        </span>
                      </button>
                    </div>
                  </div>

                  {sourceSubTab === 'layout.json' && layoutJsonError && (
                    <div
                      className="px-3 py-2 rounded-md border text-[12px]"
                      style={{
                        backgroundColor: 'rgba(242, 54, 69, 0.14)',
                        borderColor: 'var(--tv-down)',
                        color: 'var(--tv-down)',
                        fontFamily: 'var(--tv-font-mono)',
                      }}
                    >
                      {isZh ? 'JSON 校验错误：' : 'JSON Error: '}
                      {layoutJsonError}
                    </div>
                  )}

                  {sourceSubTab === 'skin.ini' && (
                    <textarea
                      value={draftIni}
                      onChange={(e) => setDraftIni(e.target.value)}
                      spellCheck={false}
                      className="w-full h-[460px] p-3.5 rounded-md border outline-none resize-y text-[12px] leading-relaxed"
                      style={{
                        backgroundColor: 'var(--tv-bg)',
                        borderColor: 'var(--tv-glass-border)',
                        color: 'var(--tv-text)',
                        fontFamily: 'var(--tv-font-mono)',
                      }}
                    />
                  )}

                  {sourceSubTab === 'layout.json' && (
                    <textarea
                      value={draftLayout}
                      onChange={(e) => setDraftLayout(e.target.value)}
                      spellCheck={false}
                      className="w-full h-[460px] p-3.5 rounded-md border outline-none resize-y text-[12px] leading-relaxed"
                      style={{
                        backgroundColor: 'var(--tv-bg)',
                        borderColor: layoutJsonError
                          ? 'var(--tv-down)'
                          : 'var(--tv-glass-border)',
                        color: 'var(--tv-text)',
                        fontFamily: 'var(--tv-font-mono)',
                      }}
                    />
                  )}

                  {sourceSubTab === 'custom.css' && (
                    <textarea
                      value={draftCss}
                      onChange={(e) => setDraftCss(e.target.value)}
                      spellCheck={false}
                      placeholder={
                        isZh
                          ? '/* 输入自定义 CSS，系统将自动安全过滤并作用域化 */'
                          : '/* Custom CSS is automatically sanitized and scoped */'
                      }
                      className="w-full h-[460px] p-3.5 rounded-md border outline-none resize-y text-[12px] leading-relaxed"
                      style={{
                        backgroundColor: 'var(--tv-bg)',
                        borderColor: 'var(--tv-glass-border)',
                        color: 'var(--tv-text)',
                        fontFamily: 'var(--tv-font-mono)',
                      }}
                    />
                  )}

                  <div
                    className="flex items-center justify-between text-[11px]"
                    style={{
                      color: 'var(--tv-text-sec)',
                      fontFamily: 'var(--tv-font-mono)',
                    }}
                  >
                    <span>{sourceSubTab}</span>
                    <span>
                      {(sourceSubTab === 'skin.ini'
                        ? draftIni
                        : sourceSubTab === 'layout.json'
                          ? draftLayout
                          : draftCss
                      ).split('\n').length}{' '}
                      lines ·{' '}
                      {formatByteSize(
                        sourceSubTab === 'skin.ini'
                          ? draftIni
                          : sourceSubTab === 'layout.json'
                            ? draftLayout
                            : draftCss,
                      )}
                    </span>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
