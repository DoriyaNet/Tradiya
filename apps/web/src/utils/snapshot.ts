import {
  getDisplayTicker,
  getExchangeDisplayName,
  getThemeTokens,
  parseQualifiedSymbol,
  resolveFontStack,
  type ChartAppearanceSettings,
  type ChartPaneWorkspaceState,
  type DataSourceKind,
  type ThemeMode,
} from '@tradiya/shared';
import type { ChartEngine } from '@tradiya/chart-engine';
import { formatIntervalLabel, t } from '../i18n/translations';

export interface SnapshotComposeOptions {
  engine: ChartEngine;
  chart: ChartPaneWorkspaceState;
  theme: ThemeMode;
  appearance: ChartAppearanceSettings;
  dataSource: DataSourceKind;
}

function loadImage(src: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

function formatUtcTimestamp(tzOffsetHours: number, locale: 'zh-CN' | 'en-US'): string {
  const shiftedMs = Date.now() + tzOffsetHours * 3600_000;
  const d = new Date(shiftedMs);
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, '0');
  const day = String(d.getUTCDate()).padStart(2, '0');
  const hh = String(d.getUTCHours()).padStart(2, '0');
  const mm = String(d.getUTCMinutes()).padStart(2, '0');
  const tzSign = tzOffsetHours >= 0 ? `+${tzOffsetHours}` : `${tzOffsetHours}`;
  if (locale === 'zh-CN') {
    return `${y}-${m}-${day} ${hh}:${mm} UTC${tzSign}`;
  }
  return `${y}-${m}-${day} ${hh}:${mm} UTC${tzSign}`;
}

export async function composeTradingViewSnapshot({
  engine,
  chart,
  theme,
  appearance,
  dataSource,
}: SnapshotComposeOptions): Promise<{ dataUrl: string; blob: Blob | null } | null> {
  const rawChartUrl = engine.exportDataURL();
  if (!rawChartUrl) return null;

  const chartImg = await loadImage(rawChartUrl);
  if (!chartImg) return null;

  const tokens = getThemeTokens(theme);
  const bg = appearance.customBgColor || tokens.bg;
  const surface = tokens.surface;
  const border = tokens.border;
  const textPrimary = tokens.textPrimary;
  const textSecondary = tokens.textSecondary;
  const locale = appearance.locale ?? 'zh-CN';
  const fonts = resolveFontStack(appearance.fontFamily ?? 'system');

  const dpr = typeof window !== 'undefined' && window.devicePixelRatio ? window.devicePixelRatio : 1;
  const chartW = chartImg.naturalWidth || Math.round(960 * dpr);
  const chartH = chartImg.naturalHeight || Math.round(540 * dpr);
  const headerH = Math.round(36 * dpr);
  const footerH = Math.round(40 * dpr);
  const padX = Math.round(14 * dpr);

  const outCanvas = document.createElement('canvas');
  outCanvas.width = chartW;
  outCanvas.height = headerH + chartH + footerH;

  const ctx = outCanvas.getContext('2d');
  if (!ctx) return null;

  // Frame Background
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, outCanvas.width, outCanvas.height);

  // Top Attribution Bar background
  ctx.fillStyle = surface;
  ctx.fillRect(0, 0, outCanvas.width, headerH);
  ctx.fillStyle = border;
  ctx.fillRect(0, headerH - 1, outCanvas.width, 1);

  const userName = appearance.userName?.trim() || (locale === 'zh-CN' ? 'Tradiya 用户' : 'Tradiya User');
  const includeAvatar =
    appearance.includeAvatarInSnapshot !== false && Boolean(appearance.userAvatarDataUrl);

  let textStartX = padX;
  if (includeAvatar && appearance.userAvatarDataUrl) {
    const avatarImg = await loadImage(appearance.userAvatarDataUrl);
    if (avatarImg) {
      const avSize = Math.round(22 * dpr);
      const avY = Math.round((headerH - avSize) * 0.5);
      ctx.save();
      ctx.beginPath();
      ctx.arc(textStartX + avSize * 0.5, avY + avSize * 0.5, avSize * 0.5, 0, Math.PI * 2);
      ctx.closePath();
      ctx.clip();
      ctx.drawImage(avatarImg, textStartX, avY, avSize, avSize);
      ctx.restore();

      ctx.strokeStyle = border;
      ctx.lineWidth = Math.max(1, dpr);
      ctx.beginPath();
      ctx.arc(textStartX + avSize * 0.5, avY + avSize * 0.5, avSize * 0.5, 0, Math.PI * 2);
      ctx.stroke();

      textStartX += avSize + Math.round(8 * dpr);
    }
  }

  const tsText = formatUtcTimestamp(appearance.timezoneOffsetHours ?? 8, locale);
  const attribution =
    locale === 'zh-CN'
      ? `${userName} 与 Tradiya 共创，${tsText}`
      : `${userName} on Tradiya · ${tsText}`;

  ctx.fillStyle = textSecondary;
  ctx.font = `500 ${Math.round(12.5 * dpr)}px ${fonts.ui}`;
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'left';
  ctx.fillText(attribution, textStartX, headerH * 0.5);

  // Draw chart canvas image
  ctx.drawImage(chartImg, 0, headerH, chartW, chartH);

  // Paint symbol, interval & last OHLC legend over top-left of chart area
  if (appearance.showSymbolTitle !== false) {
    const parsedSym = parseQualifiedSymbol(chart.symbol);
    const srcLabel =
      dataSource === 'mock'
        ? t(locale, 'topbar.sourceLabel.mock')
        : getExchangeDisplayName(parsedSym.exchange ?? dataSource);
    const lastIdx = engine.store.length - 1;
    const bar = lastIdx >= 0 ? engine.store.getBar(lastIdx) : null;
    const legendLeft = Math.round((appearance.priceAxisSide === 'left' ? 84 : 14) * dpr);
    const legendTop = headerH + Math.round(14 * dpr);

    ctx.fillStyle = textPrimary;
    ctx.font = `700 ${Math.round(14 * dpr)}px ${fonts.ui}`;
    const titleStr = `${getDisplayTicker(chart.symbol)} · ${formatIntervalLabel(chart.interval, locale)} · ${srcLabel}`;
    ctx.fillText(titleStr, legendLeft, legendTop);

    if (bar && appearance.showOhlcValues !== false) {
      const titleW = ctx.measureText(titleStr).width;
      const isUp = bar.close >= bar.open;
      ctx.fillStyle = isUp ? tokens.upColor : tokens.downColor;
      ctx.font = `500 ${Math.round(12 * dpr)}px ${fonts.mono}`;
      const fmt = (v: number) => (v >= 100 ? v.toFixed(2) : v.toFixed(4));
      const ohlc = `  O=${fmt(bar.open)} H=${fmt(bar.high)} L=${fmt(bar.low)} C=${fmt(bar.close)}`;
      ctx.fillText(ohlc, legendLeft + titleW + Math.round(6 * dpr), legendTop);
    }
  }

  // Bottom Brand Footer Bar (Tradiya Logo + Wordmark)
  const footerY = headerH + chartH;
  ctx.fillStyle = surface;
  ctx.fillRect(0, footerY, outCanvas.width, footerH);
  ctx.fillStyle = border;
  ctx.fillRect(0, footerY, outCanvas.width, 1);

  const logoX = padX;
  const logoCy = footerY + footerH * 0.5;
  const logoSize = Math.round(16 * dpr);

  // Geometric Tradiya emblem
  ctx.fillStyle = textPrimary;
  ctx.beginPath();
  ctx.moveTo(logoX, logoCy - logoSize * 0.45);
  ctx.lineTo(logoX + logoSize * 0.85, logoCy - logoSize * 0.45);
  ctx.lineTo(logoX + logoSize * 0.65, logoCy - logoSize * 0.15);
  ctx.lineTo(logoX + logoSize * 0.52, logoCy - logoSize * 0.15);
  ctx.lineTo(logoX + logoSize * 0.52, logoCy + logoSize * 0.45);
  ctx.lineTo(logoX + logoSize * 0.25, logoCy + logoSize * 0.45);
  ctx.lineTo(logoX + logoSize * 0.25, logoCy - logoSize * 0.15);
  ctx.lineTo(logoX, logoCy - logoSize * 0.15);
  ctx.closePath();
  ctx.fill();

  ctx.fillStyle = '#2962FF';
  ctx.beginPath();
  ctx.arc(logoX + logoSize * 0.92, logoCy + logoSize * 0.28, Math.max(2, logoSize * 0.17), 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = textPrimary;
  ctx.font = `700 ${Math.round(16 * dpr)}px ${fonts.ui}`;
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'left';
  ctx.fillText('Tradiya', logoX + logoSize + Math.round(9 * dpr), logoCy);

  const dataUrl = outCanvas.toDataURL('image/png');
  const blob = await new Promise<Blob | null>((resolve) => {
    outCanvas.toBlob((b) => resolve(b), 'image/png');
  });

  return { dataUrl, blob };
}
