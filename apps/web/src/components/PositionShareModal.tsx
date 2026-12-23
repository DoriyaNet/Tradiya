import { useEffect, useRef, useState } from 'react';
import type {
  ExchangeBrokerId,
  Locale,
  MarginMode,
  SkinColors,
  SkinShareCardConfig,
  ThemeMode,
  TradingMarketType,
} from '@tradiya/shared';
import { useAnimatedPresence, useRetainedValue } from '../hooks/useAnimatedPresence';
import { t } from '../i18n/translations';
import { useSkinStore } from '../stores/skinStore';
import { extractBaseAsset } from './CoinIcon';
import { IconClose, IconCopy } from './Icons';

export interface SharePositionCardData {
  symbol: string;
  exchange: ExchangeBrokerId | 'paper';
  accountLabel: string;
  marketType: TradingMarketType;
  side: 'long' | 'short';
  leverage?: number;
  marginMode?: MarginMode;
  roiPercent: number;
  pnlAmount: number;
  entryPrice: number;
  referencePrice: number;
  isClosed: boolean;
  timestamp: number;
  quantity?: number;
}

type ShareThemeId = 'zurich' | 'bauhaus' | 'skin';

interface SharePrefs {
  showLeverage: boolean;
  showPnlAmount: boolean;
  showPrices: boolean;
  showAccount: boolean;
}

const STORAGE_THEME_KEY = 'tradiya_share_theme_v2';
const STORAGE_AVATAR_KEY = 'tradiya_share_avatar_v1';
const STORAGE_NICKNAME_KEY = 'tradiya_share_nickname_v1';
const STORAGE_CAPTION_KEY = 'tradiya_share_caption_v1';
const STORAGE_PREFS_KEY = 'tradiya_share_prefs_v2';

const DEFAULT_PREFS: SharePrefs = {
  showLeverage: true,
  showPnlAmount: true,
  showPrices: true,
  showAccount: true,
};

const CARD_W = 1200;
const CARD_H = 750;
const CARD_DPR = 2;

const SERIF_STACK = '"Bodoni MT", "Didot", "Palatino Linotype", Georgia, serif';
const SANS_STACK = 'Inter, "Segoe UI", system-ui, sans-serif';
const MONO_STACK = '"JetBrains Mono", Inter, "Segoe UI", monospace';

let cachedPaperCanvas: HTMLCanvasElement | null = null;

function getPaperGrainPattern(ctx: CanvasRenderingContext2D): CanvasPattern | null {
  if (typeof document === 'undefined') return null;
  if (!cachedPaperCanvas) {
    const off = document.createElement('canvas');
    off.width = 128;
    off.height = 128;
    const octx = off.getContext('2d');
    if (octx) {
      let seed = 1337;
      const rand = () => {
        seed = (seed * 16807) % 2147483647;
        return (seed - 1) / 2147483646;
      };
      for (let i = 0; i < 1600; i++) {
        const x = Math.floor(rand() * 128);
        const y = Math.floor(rand() * 128);
        const alpha = 0.015 + rand() * 0.025;
        octx.fillStyle = rand() > 0.5 ? `rgba(16,18,22,${alpha})` : `rgba(255,255,255,${alpha})`;
        octx.fillRect(x, y, 1, 1);
      }
    }
    cachedPaperCanvas = off;
  }
  return ctx.createPattern(cachedPaperCanvas, 'repeat');
}

function loadTheme(): ShareThemeId {
  try {
    const val = localStorage.getItem(STORAGE_THEME_KEY);
    if (val === 'bauhaus' || val === 'skin' || val === 'zurich') return val;
    return 'zurich';
  } catch {
    return 'zurich';
  }
}

function loadPrefs(): SharePrefs {
  try {
    const raw = localStorage.getItem(STORAGE_PREFS_KEY);
    if (!raw) return DEFAULT_PREFS;
    const parsed = JSON.parse(raw) as Partial<SharePrefs>;
    return {
      showLeverage: parsed.showLeverage !== false,
      showPnlAmount: parsed.showPnlAmount !== false,
      showPrices: parsed.showPrices !== false,
      showAccount: parsed.showAccount !== false,
    };
  } catch {
    return DEFAULT_PREFS;
  }
}

function loadString(key: string): string {
  try {
    return localStorage.getItem(key) ?? '';
  } catch {
    return '';
  }
}

function saveString(key: string, val: string): void {
  try {
    if (val) {
      localStorage.setItem(key, val);
    } else {
      localStorage.removeItem(key);
    }
  } catch {
    // Ignore storage quota errors
  }
}

function stripAccountPrefix(accountLabel: string): string {
  const idx = accountLabel.indexOf('·');
  if (idx >= 0) {
    const tail = accountLabel.slice(idx + 1).trim();
    if (tail) return tail;
  }
  return accountLabel || 'Tradiya';
}

function formatCardTimestamp(ts: number, offsetHours: number): string {
  const d = new Date(ts + offsetHours * 3600 * 1000);
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, '0');
  const day = String(d.getUTCDate()).padStart(2, '0');
  const hh = String(d.getUTCHours()).padStart(2, '0');
  const mm = String(d.getUTCMinutes()).padStart(2, '0');
  const sign = offsetHours >= 0 ? '+' : '';
  return `${y}-${m}-${day} ${hh}:${mm} (UTC${sign}${offsetHours})`;
}

function formatCardPrice(n: number): string {
  if (!Number.isFinite(n) || n <= 0) return '--';
  if (n >= 10000) return n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  if (n >= 100) return n.toLocaleString('en-US', { minimumFractionDigits: 3, maximumFractionDigits: 3 });
  if (n >= 1) return n.toFixed(4);
  return n.toFixed(6);
}

function formatRoiText(roi: number): string {
  const sign = roi > 0 ? '+' : '';
  return `${sign}${roi.toFixed(2)}%`;
}

function roundedRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
): void {
  const rad = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rad, y);
  ctx.lineTo(x + w - rad, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + rad);
  ctx.lineTo(x + w, y + h - rad);
  ctx.quadraticCurveTo(x + w, y + h, x + w - rad, y + h);
  ctx.lineTo(x + rad, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - rad);
  ctx.lineTo(x, y + rad);
  ctx.quadraticCurveTo(x, y, x + rad, y);
  ctx.closePath();
}

function drawTradiyaBrandLockup(
  ctx: CanvasRenderingContext2D,
  x: number,
  centerY: number,
  options: {
    lightInk?: boolean;
    font?: string;
    size?: number;
    gap?: number;
    color?: string;
    accentColor?: string;
  } = {},
): void {
  const {
    lightInk = false,
    font = `italic 500 44px ${SERIF_STACK}`,
    size = 38,
    gap = 15,
    color = lightInk ? '#101216' : '#EAF3F0',
    accentColor = lightInk ? '#F1EEE8' : '#041714',
  } = options;
  ctx.save();
  const s = size / 36;
  ctx.save();
  ctx.translate(x + size / 2, centerY);
  ctx.scale(s, s);
  roundedRectPath(ctx, -18, -18, 36, 36, 9);
  ctx.fillStyle = color;
  ctx.fill();

  // Minimalist geometric ascending terminal glyph
  ctx.strokeStyle = accentColor;
  ctx.lineWidth = 3.2;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.beginPath();
  ctx.moveTo(-9, 7);
  ctx.lineTo(-2.5, -1);
  ctx.lineTo(2.5, 3.5);
  ctx.lineTo(9.5, -7);
  ctx.stroke();

  ctx.beginPath();
  ctx.moveTo(4.5, -7);
  ctx.lineTo(9.5, -7);
  ctx.lineTo(9.5, -2);
  ctx.stroke();
  ctx.restore();

  ctx.font = font;
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'left';
  ctx.fillStyle = color;
  ctx.fillText('Tradiya', x + size + gap, centerY + 1);
  ctx.restore();
}

function drawSymbolBadge(
  ctx: CanvasRenderingContext2D,
  symbol: string,
  cx: number,
  cy: number,
  radius: number,
  style: 'dark' | 'light' = 'dark',
): void {
  const base = extractBaseAsset(symbol).replace(/^1000/, '');
  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, cy, radius, 0, Math.PI * 2);
  ctx.fillStyle = style === 'light' ? '#101216' : '#0B0F12';
  ctx.fill();
  ctx.lineWidth = 2.2;
  ctx.strokeStyle =
    style === 'light' ? 'rgba(16,18,22,0.22)' : 'rgba(255,255,255,0.75)';
  ctx.stroke();

  const iconColor = '#FFFFFF';
  if (base === 'CL' || base === 'BZ') {
    ctx.fillStyle = iconColor;
    ctx.beginPath();
    ctx.moveTo(cx, cy - radius * 0.48);
    ctx.bezierCurveTo(
      cx + radius * 0.42,
      cy + radius * 0.05,
      cx + radius * 0.4,
      cy + radius * 0.46,
      cx,
      cy + radius * 0.46,
    );
    ctx.bezierCurveTo(
      cx - radius * 0.4,
      cy + radius * 0.46,
      cx - radius * 0.42,
      cy + radius * 0.05,
      cx,
      cy - radius * 0.48,
    );
    ctx.fill();
  } else if (base === 'BTC') {
    ctx.fillStyle = style === 'light' ? '#FFFFFF' : '#F7931A';
    ctx.font = `800 ${Math.round(radius * 1.15)}px ${SANS_STACK}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('₿', cx, cy + 1.5);
  } else if (base === 'ETH') {
    ctx.fillStyle = iconColor;
    ctx.beginPath();
    ctx.moveTo(cx, cy - radius * 0.56);
    ctx.lineTo(cx + radius * 0.36, cy);
    ctx.lineTo(cx, cy + radius * 0.14);
    ctx.lineTo(cx - radius * 0.36, cy);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,0.65)';
    ctx.beginPath();
    ctx.moveTo(cx, cy + radius * 0.56);
    ctx.lineTo(cx + radius * 0.36, cy + radius * 0.07);
    ctx.lineTo(cx, cy + radius * 0.22);
    ctx.lineTo(cx - radius * 0.36, cy + radius * 0.07);
    ctx.closePath();
    ctx.fill();
  } else if (base === 'XAU' || base === 'PAXG' || base === 'XAUT') {
    ctx.fillStyle = '#D4A843';
    ctx.beginPath();
    ctx.moveTo(cx - radius * 0.5, cy + radius * 0.32);
    ctx.lineTo(cx - radius * 0.32, cy - radius * 0.28);
    ctx.lineTo(cx + radius * 0.32, cy - radius * 0.28);
    ctx.lineTo(cx + radius * 0.5, cy + radius * 0.32);
    ctx.closePath();
    ctx.fill();
  } else {
    const label = base.slice(0, base.length <= 3 ? 3 : 2) || '•';
    ctx.fillStyle = iconColor;
    ctx.font = `800 ${Math.round(radius * (label.length >= 3 ? 0.56 : 0.7))}px ${SANS_STACK}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(label, cx, cy + 1);
  }
  ctx.restore();
}

function drawAvatarSquare(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  size: number,
  radius: number,
  displayName: string,
  avatarImg: HTMLImageElement | null,
  lightInk: boolean,
): void {
  ctx.save();
  roundedRectPath(ctx, x, y, size, size, radius);
  ctx.clip();
  if (avatarImg && avatarImg.complete && avatarImg.naturalWidth > 0) {
    const iw = avatarImg.naturalWidth;
    const ih = avatarImg.naturalHeight;
    const side = Math.min(iw, ih);
    ctx.drawImage(avatarImg, (iw - side) / 2, (ih - side) / 2, side, side, x, y, size, size);
  } else {
    ctx.fillStyle = lightInk ? '#101216' : 'rgba(255,255,255,0.08)';
    ctx.fillRect(x, y, size, size);
    ctx.fillStyle = lightInk ? '#F1EEE8' : '#FFFFFF';
    ctx.font = `700 ${Math.round(size * 0.44)}px ${SANS_STACK}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText((displayName.trim()[0] || 'T').toUpperCase(), x + size / 2, y + size / 2 + 1);
  }
  ctx.restore();

  ctx.save();
  roundedRectPath(ctx, x, y, size, size, radius);
  ctx.strokeStyle = lightInk ? 'rgba(16,18,22,0.18)' : 'rgba(255,255,255,0.16)';
  ctx.lineWidth = 1.4;
  ctx.stroke();
  ctx.restore();
}

function traceArrowContourPath(
  ctx: CanvasRenderingContext2D,
  scale: number,
  isProfit: boolean,
  expandMorph: number,
): void {
  const raw: Array<[number, number]> = [
    [0, -108],
    [98, -8],
    [42, -8],
    [42, 92],
    [-42, 92],
    [-42, -8],
    [-98, -8],
  ];

  const pts: Array<[number, number]> = raw.map(([px, py]) => {
    const dirY = isProfit ? py : -py;
    const len = Math.hypot(px, dirY) || 1;
    const targetR = 112;
    const cx = (px / len) * targetR;
    const cy = (dirY / len) * targetR;
    const bx = px * (1 - expandMorph * 0.62) + cx * (expandMorph * 0.62);
    const by = dirY * (1 - expandMorph * 0.62) + cy * (expandMorph * 0.62);
    return [bx * scale, by * scale];
  });

  const n = pts.length;
  const mid = (i: number, j: number): [number, number] => [
    (pts[i][0] + pts[j][0]) / 2,
    (pts[i][1] + pts[j][1]) / 2,
  ];
  const start = mid(n - 1, 0);
  ctx.beginPath();
  ctx.moveTo(start[0], start[1]);
  for (let i = 0; i < n; i++) {
    const next = mid(i, (i + 1) % n);
    ctx.quadraticCurveTo(pts[i][0], pts[i][1], next[0], next[1]);
  }
  ctx.closePath();
}

interface DrawOptions {
  locale: Locale;
  timezoneOffsetHours: number;
  displayName: string;
  caption: string;
  avatarImg: HTMLImageElement | null;
  prefs: SharePrefs;
  skinShareCfg?: SkinShareCardConfig;
  skinColors?: SkinColors;
  skinShareBgImg?: HTMLImageElement | null;
  skinWatermarkFallback?: string;
  skinBaseTheme?: ThemeMode;
}

// ============================================================================
// Theme 1: 日内瓦深林 (Zurich Contour — Hyperliquid × Swiss Topographic)
// ============================================================================
function renderZurichTheme(
  ctx: CanvasRenderingContext2D,
  data: SharePositionCardData,
  opts: DrawOptions,
): void {
  const isProfit = data.roiPercent >= 0;
  const isZh = opts.locale === 'zh-CN';
  const accent = isProfit ? '#5FE2BD' : '#E8748B';
  const accentRgb = isProfit ? '104, 226, 192' : '232, 116, 139';
  const sideColor = data.side === 'long' ? '#5FE2BD' : '#E8748B';

  const bg = ctx.createLinearGradient(0, 0, CARD_W, CARD_H);
  bg.addColorStop(0, '#041714');
  bg.addColorStop(0.55, '#03110F');
  bg.addColorStop(1, isProfit ? '#061F1B' : '#180B10');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, CARD_W, CARD_H);

  const glow = ctx.createRadialGradient(845, 385, 30, 845, 385, 420);
  glow.addColorStop(0, `rgba(${accentRgb}, 0.14)`);
  glow.addColorStop(0.6, `rgba(${accentRgb}, 0.04)`);
  glow.addColorStop(1, 'rgba(3, 17, 15, 0)');
  ctx.fillStyle = glow;
  ctx.fillRect(360, 0, 840, CARD_H);

  ctx.save();
  ctx.translate(845, 385);
  for (let i = 0; i < 22; i++) {
    const tNorm = i / 21;
    const scale = 0.78 + i * 0.235;
    const morph = Math.pow(tNorm, 0.85);
    const alpha = i === 0 ? 0.56 : Math.max(0.055, 0.36 * (1 - tNorm * 0.82));
    traceArrowContourPath(ctx, scale, isProfit, morph);
    ctx.strokeStyle = `rgba(${accentRgb}, ${alpha.toFixed(3)})`;
    ctx.lineWidth = i === 0 ? 2.4 : 1.15;
    ctx.stroke();
  }
  ctx.restore();

  const leftScrim = ctx.createLinearGradient(0, 0, 560, 0);
  leftScrim.addColorStop(0, 'rgba(3, 17, 15, 0.88)');
  leftScrim.addColorStop(0.65, 'rgba(3, 17, 15, 0.45)');
  leftScrim.addColorStop(1, 'rgba(3, 17, 15, 0)');
  ctx.fillStyle = leftScrim;
  ctx.fillRect(0, 0, 560, CARD_H);

  // Top-left Tradiya brand lockup (no exchange logo or name)
  drawTradiyaBrandLockup(ctx, 72, 92, {
    lightInk: false,
    font: `italic 500 44px ${SERIF_STACK}`,
    size: 38,
    gap: 15,
    color: '#EAF3F0',
    accentColor: '#041714',
  });

  if (opts.prefs.showAccount) {
    drawAvatarSquare(ctx, CARD_W - 118, 66, 48, 10, opts.displayName, opts.avatarImg, false);
    ctx.textAlign = 'right';
    ctx.textBaseline = 'alphabetic';
    ctx.fillStyle = '#E5EFEA';
    ctx.font = `600 22px ${SANS_STACK}`;
    ctx.fillText(opts.displayName.slice(0, 20), CARD_W - 134, 87);
    ctx.fillStyle = 'rgba(182, 204, 198, 0.65)';
    ctx.font = `500 16px ${MONO_STACK}`;
    ctx.fillText(formatCardTimestamp(data.timestamp, opts.timezoneOffsetHours), CARD_W - 134, 111);
  }

  drawSymbolBadge(ctx, data.symbol, 94, 266, 23, 'dark');
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#F2F7F5';
  ctx.font = `600 34px ${SANS_STACK}`;
  ctx.fillText(data.symbol, 134, 267);
  let pillX = 134 + ctx.measureText(data.symbol).width + 20;

  const sideWord = data.side === 'long' ? (isZh ? '做多' : 'LONG') : (isZh ? '做空' : 'SHORT');
  const sideText =
    opts.prefs.showLeverage && data.leverage && data.leverage > 0
      ? `${sideWord} ${data.leverage}X`
      : sideWord;
  ctx.font = `600 21px ${SANS_STACK}`;
  const sideW = ctx.measureText(sideText).width + 26;
  roundedRectPath(ctx, pillX, 248, sideW, 38, 7);
  ctx.fillStyle = data.side === 'long' ? 'rgba(95, 226, 189, 0.16)' : 'rgba(232, 116, 139, 0.16)';
  ctx.fill();
  ctx.strokeStyle = data.side === 'long' ? 'rgba(95, 226, 189, 0.36)' : 'rgba(232, 116, 139, 0.36)';
  ctx.lineWidth = 1.2;
  ctx.stroke();
  ctx.fillStyle = sideColor;
  ctx.textAlign = 'center';
  ctx.fillText(sideText, pillX + sideW / 2, 268);
  pillX += sideW + 12;

  const mktWord = data.marketType === 'futures' ? (isZh ? '永续' : 'PERP') : (isZh ? '现货' : 'SPOT');
  const mktW = ctx.measureText(mktWord).width + 24;
  roundedRectPath(ctx, pillX, 248, mktW, 38, 7);
  ctx.fillStyle = 'rgba(255, 255, 255, 0.06)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.14)';
  ctx.lineWidth = 1;
  ctx.stroke();
  ctx.fillStyle = 'rgba(220, 232, 228, 0.8)';
  ctx.fillText(mktWord, pillX + mktW / 2, 268);

  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
  ctx.fillStyle = accent;
  ctx.font = `400 132px ${SERIF_STACK}`;
  ctx.fillText(formatRoiText(data.roiPercent), 70, 424);

  if (opts.prefs.showPnlAmount) {
    const sign = data.pnlAmount >= 0 ? '+' : '';
    ctx.fillStyle = data.pnlAmount >= 0 ? '#89EAD0' : '#F097A8';
    ctx.font = `600 30px ${MONO_STACK}`;
    ctx.fillText(`${sign}${data.pnlAmount.toFixed(2)} USDT`, 76, 480);
  }

  if (opts.prefs.showPrices) {
    const entryLbl = data.isClosed ? (isZh ? '开仓均价' : 'Entry Price') : (isZh ? '开仓价格' : 'Entry Price');
    const refLbl = data.isClosed ? (isZh ? '平仓均价' : 'Close Price') : (isZh ? '标记价格' : 'Mark Price');
    ctx.fillStyle = '#7E9A94';
    ctx.font = `500 22px ${SANS_STACK}`;
    ctx.fillText(entryLbl, 74, 578);
    ctx.fillText(refLbl, 300, 578);

    ctx.fillStyle = '#F2F7F5';
    ctx.font = `600 34px ${MONO_STACK}`;
    ctx.fillText(formatCardPrice(data.entryPrice), 74, 624);
    ctx.fillText(formatCardPrice(data.referencePrice), 300, 624);
  }

  const footerLine = opts.caption.trim();
  if (footerLine) {
    ctx.fillStyle = 'rgba(205, 224, 218, 0.72)';
    ctx.font = `500 20px ${SANS_STACK}`;
    ctx.fillText(footerLine.slice(0, 60), 74, 686);
  }

  ctx.strokeStyle = 'rgba(255,255,255,0.08)';
  ctx.lineWidth = 2;
  ctx.strokeRect(1, 1, CARD_W - 2, CARD_H - 2);
}

// ============================================================================
// Theme 2: 苏黎世画册 (Zürich Print — Swiss Archival Poster)
// ============================================================================
function renderBauhausTheme(
  ctx: CanvasRenderingContext2D,
  data: SharePositionCardData,
  opts: DrawOptions,
): void {
  const isProfit = data.roiPercent >= 0;
  const isZh = opts.locale === 'zh-CN';
  const ink = '#101216';
  const muted = '#5E626A';
  const rule = 'rgba(16, 18, 22, 0.16)';
  const accent = isProfit ? '#0C6B58' : '#C93632';

  ctx.fillStyle = '#F1EEE8';
  ctx.fillRect(0, 0, CARD_W, CARD_H);
  const grain = getPaperGrainPattern(ctx);
  if (grain) {
    ctx.fillStyle = grain;
    ctx.fillRect(0, 0, CARD_W, CARD_H);
  }

  ctx.save();
  ctx.strokeStyle = 'rgba(16, 18, 22, 0.08)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(760, 0);
  ctx.lineTo(760, CARD_H);
  ctx.stroke();

  ctx.strokeStyle = 'rgba(16, 18, 22, 0.1)';
  for (let r = 80; r <= 340; r += 65) {
    ctx.beginPath();
    ctx.arc(980, 380, r, 0, Math.PI * 2);
    ctx.stroke();
  }

  ctx.fillStyle = accent;
  ctx.beginPath();
  if (isProfit) {
    ctx.moveTo(980, 228);
    ctx.lineTo(1108, 434);
    ctx.lineTo(852, 434);
  } else {
    ctx.moveTo(980, 528);
    ctx.lineTo(1108, 322);
    ctx.lineTo(852, 322);
  }
  ctx.closePath();
  ctx.fill();

  ctx.fillStyle = '#F1EEE8';
  ctx.beginPath();
  ctx.arc(980, 378, 34, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  ctx.strokeStyle = rule;
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.moveTo(64, 134);
  ctx.lineTo(708, 134);
  ctx.stroke();

  // Top-left Tradiya brand lockup (no exchange logo or name)
  drawTradiyaBrandLockup(ctx, 64, 82, {
    lightInk: true,
    font: `800 36px ${SANS_STACK}`,
    size: 32,
    gap: 12,
    color: ink,
    accentColor: '#F1EEE8',
  });

  if (opts.prefs.showAccount) {
    ctx.textAlign = 'right';
    ctx.textBaseline = 'alphabetic';
    ctx.fillStyle = ink;
    ctx.font = `700 21px ${SANS_STACK}`;
    ctx.fillText(opts.displayName.slice(0, 18), 708, 76);
    ctx.fillStyle = muted;
    ctx.font = `500 16px ${MONO_STACK}`;
    ctx.fillText(formatCardTimestamp(data.timestamp, opts.timezoneOffsetHours), 708, 102);
  }

  drawSymbolBadge(ctx, data.symbol, 86, 206, 22, 'light');
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = ink;
  ctx.font = `800 36px ${SANS_STACK}`;
  ctx.fillText(data.symbol, 126, 207);

  const sideStr = data.side === 'long' ? (isZh ? '做多' : 'Long') : (isZh ? '做空' : 'Short');
  const mktStr = data.marketType === 'futures' ? (isZh ? '永续' : 'Perp') : (isZh ? '现货' : 'Spot');
  const levStr = opts.prefs.showLeverage && data.leverage ? `  /  ${data.leverage}x` : '';
  ctx.font = `600 22px ${SANS_STACK}`;
  ctx.fillStyle = accent;
  ctx.fillText(`${mktStr}  /  ${sideStr}${levStr}`, 64, 268);

  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
  ctx.fillStyle = ink;
  ctx.font = `800 120px ${SANS_STACK}`;
  ctx.fillText(formatRoiText(data.roiPercent), 60, 412);

  if (opts.prefs.showPnlAmount) {
    const sign = data.pnlAmount >= 0 ? '+' : '';
    ctx.fillStyle = accent;
    ctx.font = `700 32px ${MONO_STACK}`;
    ctx.fillText(`${sign}${data.pnlAmount.toFixed(2)} USDT`, 64, 466);
  }

  ctx.strokeStyle = rule;
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.moveTo(64, 536);
  ctx.lineTo(708, 536);
  ctx.stroke();

  if (opts.prefs.showPrices) {
    const entryLbl = data.isClosed ? (isZh ? '开仓均价' : 'Entry Price') : (isZh ? '持仓均价' : 'Entry Price');
    const refLbl = data.isClosed ? (isZh ? '平仓均价' : 'Close Price') : (isZh ? '当前价格' : 'Mark Price');
    ctx.fillStyle = muted;
    ctx.font = `500 20px ${SANS_STACK}`;
    ctx.fillText(entryLbl, 64, 586);
    ctx.fillText(refLbl, 340, 586);

    ctx.fillStyle = ink;
    ctx.font = `700 34px ${MONO_STACK}`;
    ctx.fillText(formatCardPrice(data.entryPrice), 64, 634);
    ctx.fillText(formatCardPrice(data.referencePrice), 340, 634);
  }

  const footerLine = opts.caption.trim();
  if (footerLine) {
    ctx.fillStyle = muted;
    ctx.font = `500 19px ${SANS_STACK}`;
    ctx.fillText(footerLine.slice(0, 58), 64, 694);
  }

  ctx.strokeStyle = 'rgba(16,18,22,0.14)';
  ctx.lineWidth = 2;
  ctx.strokeRect(1, 1, CARD_W - 2, CARD_H - 2);
}

function isLightColor(color: string | undefined, fallbackLight: boolean): boolean {
  if (!color) return fallbackLight;
  const trimmed = color.trim();
  const hexMatch = /^#([0-9a-f]{3}|[0-9a-f]{6}|[0-9a-f]{8})$/i.exec(trimmed);
  if (hexMatch) {
    const h = hexMatch[1];
    const r = h.length === 3 ? parseInt(h[0] + h[0], 16) : parseInt(h.slice(0, 2), 16);
    const g = h.length === 3 ? parseInt(h[1] + h[1], 16) : parseInt(h.slice(2, 4), 16);
    const b = h.length === 3 ? parseInt(h[2] + h[2], 16) : parseInt(h.slice(4, 6), 16);
    return (0.299 * r + 0.587 * g + 0.114 * b) / 255 > 0.6;
  }
  const rgbMatch = /^rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/i.exec(trimmed);
  if (rgbMatch) {
    const r = Number(rgbMatch[1]);
    const g = Number(rgbMatch[2]);
    const b = Number(rgbMatch[3]);
    return (0.299 * r + 0.587 * g + 0.114 * b) / 255 > 0.6;
  }
  return fallbackLight;
}

function drawCoverImage(
  ctx: CanvasRenderingContext2D,
  img: HTMLImageElement,
  targetW: number,
  targetH: number,
): void {
  const iw = img.naturalWidth;
  const ih = img.naturalHeight;
  if (iw <= 0 || ih <= 0) return;
  const imgRatio = iw / ih;
  const targetRatio = targetW / targetH;
  let sx = 0;
  let sy = 0;
  let sw = iw;
  let sh = ih;
  if (imgRatio > targetRatio) {
    sw = ih * targetRatio;
    sx = (iw - sw) / 2;
  } else {
    sh = iw / targetRatio;
    sy = (ih - sh) / 2;
  }
  ctx.drawImage(img, sx, sy, sw, sh, 0, 0, targetW, targetH);
}

// ============================================================================
// Theme 3: Active Skin Theme (uses skin.ini [ShareCard] + textures/bg-share-card)
// ============================================================================
function renderSkinTheme(
  ctx: CanvasRenderingContext2D,
  data: SharePositionCardData,
  opts: DrawOptions,
): void {
  const isProfit = data.roiPercent >= 0;
  const isZh = opts.locale === 'zh-CN';
  const cfg = opts.skinShareCfg ?? {};
  const colors = opts.skinColors ?? {};

  const bgColor = cfg.bgColor || colors.bg || '#0B0F14';
  const isLightBg = isLightColor(cfg.bgColor || colors.bg, opts.skinBaseTheme === 'light');
  const accentColor = cfg.accentColor || colors.accent || '#5FE2BD';
  const textPrimary =
    cfg.textPrimary || colors.textPrimary || (isLightBg ? '#101216' : '#F2F7F5');
  const textSecondary =
    cfg.textSecondary || colors.textSecondary || (isLightBg ? '#5A6270' : '#8FA39E');
  const upColor = cfg.upColor || colors.upColor || colors.candleUpBody || '#089981';
  const downColor = cfg.downColor || colors.downColor || colors.candleDownBody || '#F23645';
  const borderColor =
    cfg.borderColor ||
    colors.border ||
    (isLightBg ? 'rgba(16,18,22,0.16)' : 'rgba(255,255,255,0.14)');
  const cardFont = cfg.fontFamily ? `${cfg.fontFamily}, ${SANS_STACK}` : SANS_STACK;
  const watermarkText = (cfg.watermarkText ?? opts.skinWatermarkFallback ?? '').trim();

  const roiColor = isProfit ? upColor : downColor;
  const sideColor = data.side === 'long' ? upColor : downColor;

  ctx.fillStyle = bgColor;
  ctx.fillRect(0, 0, CARD_W, CARD_H);

  const bgImg = opts.skinShareBgImg;
  if (bgImg && bgImg.complete && bgImg.naturalWidth > 0) {
    ctx.save();
    drawCoverImage(ctx, bgImg, CARD_W, CARD_H);
    const scrim = ctx.createLinearGradient(0, 0, CARD_W, 0);
    if (isLightBg) {
      scrim.addColorStop(0, 'rgba(255, 255, 255, 0.86)');
      scrim.addColorStop(0.55, 'rgba(255, 255, 255, 0.64)');
      scrim.addColorStop(1, 'rgba(255, 255, 255, 0.42)');
    } else {
      scrim.addColorStop(0, 'rgba(6, 8, 12, 0.84)');
      scrim.addColorStop(0.55, 'rgba(6, 8, 12, 0.56)');
      scrim.addColorStop(1, 'rgba(6, 8, 12, 0.34)');
    }
    ctx.fillStyle = scrim;
    ctx.fillRect(0, 0, CARD_W, CARD_H);
    ctx.restore();
  } else {
    ctx.save();
    ctx.globalAlpha = isLightBg ? 0.08 : 0.14;
    ctx.fillStyle = accentColor;
    ctx.beginPath();
    ctx.arc(920, 375, 280, 0, Math.PI * 2);
    ctx.fill();
    ctx.globalAlpha = isLightBg ? 0.06 : 0.1;
    ctx.fillStyle = roiColor;
    ctx.beginPath();
    ctx.arc(960, 410, 175, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    ctx.save();
    ctx.strokeStyle = borderColor;
    ctx.lineWidth = 1.2;
    for (let r = 120; r <= 360; r += 60) {
      ctx.globalAlpha = Math.max(0.12, 0.52 - (r - 120) / 600);
      ctx.beginPath();
      ctx.arc(920, 375, r, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.restore();
  }

  // Subtle accent bar at top
  ctx.fillStyle = accentColor;
  ctx.fillRect(0, 0, CARD_W, 4);

  // Header divider
  ctx.strokeStyle = borderColor;
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.moveTo(72, 140);
  ctx.lineTo(CARD_W - 72, 140);
  ctx.stroke();

  // Top-left Tradiya brand lockup
  drawTradiyaBrandLockup(ctx, 72, 86, {
    lightInk: isLightBg,
    font: `700 40px ${cardFont}`,
    size: 36,
    gap: 14,
    color: textPrimary,
    accentColor: bgColor,
  });

  if (opts.prefs.showAccount) {
    drawAvatarSquare(ctx, CARD_W - 120, 62, 48, 10, opts.displayName, opts.avatarImg, isLightBg);
    ctx.textAlign = 'right';
    ctx.textBaseline = 'alphabetic';
    ctx.fillStyle = textPrimary;
    ctx.font = `600 22px ${cardFont}`;
    ctx.fillText(opts.displayName.slice(0, 20), CARD_W - 136, 83);
    ctx.fillStyle = textSecondary;
    ctx.font = `500 16px ${MONO_STACK}`;
    ctx.fillText(formatCardTimestamp(data.timestamp, opts.timezoneOffsetHours), CARD_W - 136, 107);
  }

  // Symbol row
  drawSymbolBadge(ctx, data.symbol, 95, 250, 23, isLightBg ? 'light' : 'dark');
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = textPrimary;
  ctx.font = `700 34px ${cardFont}`;
  ctx.fillText(data.symbol, 134, 251);
  let pillX = 134 + ctx.measureText(data.symbol).width + 20;

  const sideWord = data.side === 'long' ? (isZh ? '做多' : 'LONG') : (isZh ? '做空' : 'SHORT');
  const sideText =
    opts.prefs.showLeverage && data.leverage && data.leverage > 0
      ? `${sideWord} ${data.leverage}X`
      : sideWord;
  ctx.font = `600 20px ${cardFont}`;
  const sideW = ctx.measureText(sideText).width + 26;
  roundedRectPath(ctx, pillX, 232, sideW, 38, 7);
  ctx.save();
  ctx.globalAlpha = 0.16;
  ctx.fillStyle = sideColor;
  ctx.fill();
  ctx.globalAlpha = 0.45;
  ctx.strokeStyle = sideColor;
  ctx.lineWidth = 1.2;
  ctx.stroke();
  ctx.restore();
  ctx.fillStyle = sideColor;
  ctx.textAlign = 'center';
  ctx.fillText(sideText, pillX + sideW / 2, 252);
  pillX += sideW + 12;

  const mktWord = data.marketType === 'futures' ? (isZh ? '永续' : 'PERP') : (isZh ? '现货' : 'SPOT');
  const mktW = ctx.measureText(mktWord).width + 24;
  roundedRectPath(ctx, pillX, 232, mktW, 38, 7);
  ctx.fillStyle = isLightBg ? 'rgba(16,18,22,0.06)' : 'rgba(255,255,255,0.06)';
  ctx.fill();
  ctx.strokeStyle = borderColor;
  ctx.lineWidth = 1;
  ctx.stroke();
  ctx.fillStyle = textSecondary;
  ctx.fillText(mktWord, pillX + mktW / 2, 252);

  // Main ROI readout
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
  ctx.fillStyle = roiColor;
  ctx.font = `700 128px ${cardFont}`;
  ctx.fillText(formatRoiText(data.roiPercent), 70, 412);

  if (opts.prefs.showPnlAmount) {
    const sign = data.pnlAmount >= 0 ? '+' : '';
    ctx.fillStyle = data.pnlAmount >= 0 ? upColor : downColor;
    ctx.font = `600 32px ${MONO_STACK}`;
    ctx.fillText(`${sign}${data.pnlAmount.toFixed(2)} USDT`, 76, 468);
  }

  // Price divider
  ctx.strokeStyle = borderColor;
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.moveTo(72, 530);
  ctx.lineTo(CARD_W - 72, 530);
  ctx.stroke();

  if (opts.prefs.showPrices) {
    const entryLbl = isZh ? '开仓均价' : 'Entry Price';
    const refLbl = data.isClosed ? (isZh ? '平仓均价' : 'Close Price') : (isZh ? '标记价格' : 'Mark Price');
    ctx.fillStyle = textSecondary;
    ctx.font = `500 21px ${cardFont}`;
    ctx.fillText(entryLbl, 74, 582);
    ctx.fillText(refLbl, 340, 582);

    ctx.fillStyle = textPrimary;
    ctx.font = `600 34px ${MONO_STACK}`;
    ctx.fillText(formatCardPrice(data.entryPrice), 74, 628);
    ctx.fillText(formatCardPrice(data.referencePrice), 340, 628);
  }

  const footerLine = opts.caption.trim();
  if (footerLine) {
    ctx.fillStyle = textSecondary;
    ctx.font = `500 20px ${cardFont}`;
    ctx.fillText(footerLine.slice(0, 60), 74, 690);
  }

  if (watermarkText) {
    ctx.save();
    ctx.textAlign = 'right';
    ctx.textBaseline = 'alphabetic';
    ctx.fillStyle = textSecondary;
    ctx.globalAlpha = 0.65;
    ctx.font = `600 18px ${MONO_STACK}`;
    ctx.fillText(watermarkText.slice(0, 42), CARD_W - 72, 690);
    ctx.restore();
  }

  ctx.strokeStyle = borderColor;
  ctx.lineWidth = 2;
  ctx.strokeRect(1, 1, CARD_W - 2, CARD_H - 2);
}

function drawShareCard(
  canvas: HTMLCanvasElement,
  data: SharePositionCardData,
  theme: ShareThemeId,
  opts: DrawOptions,
): void {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  canvas.width = CARD_W * CARD_DPR;
  canvas.height = CARD_H * CARD_DPR;
  ctx.setTransform(CARD_DPR, 0, 0, CARD_DPR, 0, 0);

  if (theme === 'bauhaus') renderBauhausTheme(ctx, data, opts);
  else if (theme === 'skin') renderSkinTheme(ctx, data, opts);
  else renderZurichTheme(ctx, data, opts);
}

const THEME_SWATCHES: Array<{
  id: ShareThemeId;
  labelKey: string;
  bg: string;
  accent: string;
  text: string;
  motif: 'contour' | 'bauhaus';
}> = [
  {
    id: 'zurich',
    labelKey: 'share.theme.zurich',
    bg: 'linear-gradient(135deg, #041714 0%, #07221D 100%)',
    accent: '#5FE2BD',
    text: '#EAF3F0',
    motif: 'contour',
  },
  {
    id: 'bauhaus',
    labelKey: 'share.theme.bauhaus',
    bg: '#F1EEE8',
    accent: '#0C6B58',
    text: '#101216',
    motif: 'bauhaus',
  },
];

function ThemeMiniPreview({
  motif,
  accent,
  text,
}: {
  motif: 'contour' | 'bauhaus' | 'skin';
  accent: string;
  text: string;
}) {
  return (
    <svg viewBox="0 0 80 34" className="w-full h-[34px] block" aria-hidden="true">
      <line x1="6" y1="12" x2="28" y2="12" stroke={text} strokeWidth="2.5" strokeLinecap="round" opacity="0.88" />
      <line x1="6" y1="20" x2="36" y2="20" stroke={accent} strokeWidth="4" strokeLinecap="round" />
      <line x1="6" y1="27" x2="20" y2="27" stroke={text} strokeWidth="1.5" strokeLinecap="round" opacity="0.4" />
      {motif === 'contour' ? (
        <g fill="none" stroke={accent} strokeWidth="1" opacity="0.72">
          <circle cx="62" cy="17" r="4" />
          <circle cx="62" cy="17" r="8" />
          <circle cx="62" cy="17" r="12" />
          <circle cx="62" cy="17" r="16" opacity="0.45" />
        </g>
      ) : motif === 'bauhaus' ? (
        <g>
          <circle cx="62" cy="17" r="12" fill="none" stroke={text} strokeWidth="0.8" opacity="0.2" />
          <path d="M62 7 L72 25 L52 25 Z" fill={accent} />
          <circle cx="62" cy="19.5" r="2.5" fill="#F1EEE8" />
        </g>
      ) : (
        <g>
          <rect x="52" y="7" width="20" height="20" rx="5" fill="none" stroke={accent} strokeWidth="1.4" opacity="0.85" />
          <circle cx="62" cy="17" r="5" fill={accent} opacity="0.78" />
        </g>
      )}
    </svg>
  );
}

export function PositionShareModal({
  target,
  locale,
  timezoneOffsetHours,
  onClose,
  onNotify,
}: {
  target: SharePositionCardData | null;
  locale: Locale;
  timezoneOffsetHours: number;
  onClose: () => void;
  onNotify: (title: string, body: string, kind?: 'info' | 'alert' | 'trade') => void;
}) {
  const open = target !== null;
  const { mounted, exiting } = useAnimatedPresence(open, 160);
  const current = useRetainedValue(target, mounted);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [theme, setTheme] = useState<ShareThemeId>(() => loadTheme());
  const [nicknameOverride, setNicknameOverride] = useState(() =>
    loadString(STORAGE_NICKNAME_KEY),
  );
  const [caption, setCaption] = useState(() => loadString(STORAGE_CAPTION_KEY));
  const [avatarDataUrl, setAvatarDataUrl] = useState(() =>
    loadString(STORAGE_AVATAR_KEY),
  );
  const [avatarImg, setAvatarImg] = useState<HTMLImageElement | null>(null);
  const [skinShareBgImg, setSkinShareBgImg] = useState<HTMLImageElement | null>(null);
  const [prefs, setPrefs] = useState<SharePrefs>(() => loadPrefs());

  const resolvedSkin = useSkinStore((s) => s.resolved);
  const skinShareBgUrl = resolvedSkin.assets.resolveImage('textures/bg-share-card')?.url ?? null;
  const skinShareCfg = resolvedSkin.config.shareCard;
  const skinColors = resolvedSkin.config.colors;
  const skinWatermarkFallback = resolvedSkin.config.watermarkText;
  const skinBaseTheme = resolvedSkin.config.meta.baseTheme;
  const isZh = locale === 'zh-CN';

  useEffect(() => {
    if (!skinShareBgUrl) {
      setSkinShareBgImg(null);
      return;
    }
    let cancelled = false;
    const img = new Image();
    img.decoding = 'async';
    img.onload = () => {
      if (!cancelled) setSkinShareBgImg(img);
    };
    img.onerror = () => {
      if (!cancelled) setSkinShareBgImg(null);
    };
    img.src = skinShareBgUrl;
    return () => {
      cancelled = true;
    };
  }, [skinShareBgUrl]);

  useEffect(() => {
    if (!avatarDataUrl) {
      setAvatarImg(null);
      return;
    }
    const img = new Image();
    img.onload = () => setAvatarImg(img);
    img.onerror = () => setAvatarImg(null);
    img.src = avatarDataUrl;
  }, [avatarDataUrl]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  const effectiveDisplayName = current
    ? nicknameOverride.trim() || stripAccountPrefix(current.accountLabel)
    : 'Tradiya';

  useEffect(() => {
    if (!mounted || !current || !canvasRef.current) return;
    drawShareCard(canvasRef.current, current, theme, {
      locale,
      timezoneOffsetHours,
      displayName: effectiveDisplayName,
      caption,
      avatarImg,
      prefs,
      skinShareCfg,
      skinColors,
      skinShareBgImg,
      skinWatermarkFallback,
      skinBaseTheme,
    });
  }, [
    mounted,
    current,
    theme,
    locale,
    timezoneOffsetHours,
    effectiveDisplayName,
    caption,
    avatarImg,
    prefs,
    skinShareCfg,
    skinColors,
    skinShareBgImg,
    skinWatermarkFallback,
    skinBaseTheme,
  ]);

  if (!mounted || !current) return null;

  const updateTheme = (next: ShareThemeId) => {
    setTheme(next);
    saveString(STORAGE_THEME_KEY, next);
  };

  const updatePref = (key: keyof SharePrefs) => {
    setPrefs((prev) => {
      const next = { ...prev, [key]: !prev[key] };
      saveString(STORAGE_PREFS_KEY, JSON.stringify(next));
      return next;
    });
  };

  const handleAvatarUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const rawUrl = typeof reader.result === 'string' ? reader.result : '';
      if (!rawUrl) return;
      const img = new Image();
      img.onload = () => {
        const size = 160;
        const off = document.createElement('canvas');
        off.width = size;
        off.height = size;
        const octx = off.getContext('2d');
        if (!octx) return;
        const side = Math.min(img.naturalWidth, img.naturalHeight);
        octx.drawImage(
          img,
          (img.naturalWidth - side) / 2,
          (img.naturalHeight - side) / 2,
          side,
          side,
          0,
          0,
          size,
          size,
        );
        const compressed = off.toDataURL('image/jpeg', 0.9);
        setAvatarDataUrl(compressed);
        saveString(STORAGE_AVATAR_KEY, compressed);
      };
      img.src = rawUrl;
    };
    reader.readAsDataURL(file);
  };

  const handleExportPng = () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const d = new Date(current.timestamp);
    const stamp = `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(
      d.getDate(),
    ).padStart(2, '0')}`;
    const url = canvas.toDataURL('image/png');
    const a = document.createElement('a');
    a.href = url;
    a.download = `tradiya-pnl-${current.symbol}-${theme}-${stamp}.png`;
    a.click();
    onNotify(t(locale, 'share.title'), t(locale, 'share.exportedToast'), 'info');
  };

  const handleCopyImage = () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    canvas.toBlob(async (blob) => {
      if (!blob) {
        onNotify(t(locale, 'share.title'), t(locale, 'share.copyFailedToast'), 'alert');
        return;
      }
      try {
        if (typeof ClipboardItem !== 'undefined' && navigator.clipboard?.write) {
          await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
          onNotify(t(locale, 'share.title'), t(locale, 'share.copiedToast'), 'info');
        } else {
          onNotify(t(locale, 'share.title'), t(locale, 'share.copyFailedToast'), 'alert');
        }
      } catch {
        onNotify(t(locale, 'share.title'), t(locale, 'share.copyFailedToast'), 'alert');
      }
    }, 'image/png');
  };

  const optionButtons: Array<{ key: keyof SharePrefs; label: string }> = [
    { key: 'showLeverage', label: t(locale, 'share.optLeverage') },
    { key: 'showPnlAmount', label: t(locale, 'share.optPnlAmount') },
    { key: 'showPrices', label: t(locale, 'share.optPrices') },
    { key: 'showAccount', label: t(locale, 'share.optAccount') },
  ];

  return (
    <div
      className={`tv-modal-backdrop fixed inset-0 z-[80] flex items-center justify-center p-4 ${
        exiting ? 'tv-animate-backdrop-out' : 'tv-animate-backdrop'
      }`}
      onMouseDown={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={t(locale, 'share.title')}
        className={`tv-modal-glass w-[980px] max-w-[96vw] max-h-[92vh] rounded-2xl overflow-hidden flex flex-col md:flex-row ${
          exiting ? 'tv-animate-modal-out' : 'tv-animate-modal'
        }`}
        onMouseDown={(e) => e.stopPropagation()}
      >
        {/* Left Stage: Live Editorial Card Preview */}
        <div
          className="flex-1 min-w-0 p-5 md:p-6 flex items-center justify-center"
          style={{
            background:
              'radial-gradient(circle at 50% 45%, rgba(255,255,255,0.03), rgba(0,0,0,0.22))',
          }}
        >
          <div
            className="w-full rounded-xl overflow-hidden"
            style={{
              aspectRatio: `${CARD_W} / ${CARD_H}`,
              boxShadow: '0 24px 64px rgba(0,0,0,0.52), 0 0 0 1px rgba(255,255,255,0.09)',
              backgroundColor:
                theme === 'bauhaus'
                  ? '#F1EEE8'
                  : theme === 'skin'
                    ? (skinShareCfg.bgColor || skinColors.bg || '#0B0F14')
                    : '#041714',
            }}
          >
            <canvas ref={canvasRef} className="w-full h-full block" />
          </div>
        </div>

        {/* Right Studio Rail */}
        <aside
          className="w-full md:w-[320px] shrink-0 p-5 flex flex-col gap-4 overflow-y-auto border-t md:border-t-0 md:border-l"
          style={{ borderColor: 'var(--tv-glass-border)' }}
        >
          {/* Header */}
          <div className="flex items-center justify-between gap-2">
            <div className="flex flex-col min-w-0">
              <span className="font-semibold text-[15px] tracking-tight">
                {t(locale, 'share.title')}
              </span>
              <span className="text-[11.5px] truncate" style={{ color: 'var(--tv-text-sec)' }}>
                {current.symbol}
              </span>
            </div>
            <button
              type="button"
              onClick={onClose}
              className="tv-modal-close !w-8 !h-8 shrink-0"
              aria-label={t(locale, 'common.close')}
            >
              <IconClose size={16} />
            </button>
          </div>

          {/* Editorial + Active Skin Theme Presets */}
          <div className="flex flex-col gap-2">
            <span className="text-[12px] font-medium" style={{ color: 'var(--tv-text-sec)' }}>
              {t(locale, 'share.selectTheme')}
            </span>
            <div className="grid grid-cols-3 gap-1.5">
              {THEME_SWATCHES.map((sw) => {
                const active = theme === sw.id;
                return (
                  <button
                    key={sw.id}
                    type="button"
                    onClick={() => updateTheme(sw.id)}
                    className={`tv-option-card p-1.5 flex flex-col gap-1.5 text-left ${
                      active ? 'is-selected' : ''
                    }`}
                  >
                    <div
                      className="w-full rounded-md overflow-hidden p-1"
                      style={{
                        background: sw.bg,
                        border: '1px solid rgba(255,255,255,0.08)',
                      }}
                    >
                      <ThemeMiniPreview motif={sw.motif} accent={sw.accent} text={sw.text} />
                    </div>
                    <span
                      className="text-[11.5px] font-medium px-0.5 truncate"
                      style={{ color: active ? 'var(--tv-text)' : 'var(--tv-text-sec)' }}
                    >
                      {t(locale, sw.labelKey)}
                    </span>
                  </button>
                );
              })}
              {(() => {
                const active = theme === 'skin';
                const swBg = skinShareCfg.bgColor || skinColors.bg || '#0B0F14';
                const swAccent = skinShareCfg.accentColor || skinColors.accent || '#5FE2BD';
                const swText =
                  skinShareCfg.textPrimary ||
                  skinColors.textPrimary ||
                  (isLightColor(swBg, skinBaseTheme === 'light') ? '#101216' : '#EAF3F0');
                return (
                  <button
                    type="button"
                    onClick={() => updateTheme('skin')}
                    className={`tv-option-card p-1.5 flex flex-col gap-1.5 text-left ${
                      active ? 'is-selected' : ''
                    }`}
                  >
                    <div
                      className="w-full rounded-md overflow-hidden p-1"
                      style={{
                        backgroundColor: swBg,
                        backgroundImage: skinShareBgUrl ? `url("${skinShareBgUrl}")` : undefined,
                        backgroundSize: 'cover',
                        backgroundPosition: 'center',
                        border: '1px solid rgba(255,255,255,0.08)',
                      }}
                    >
                      <ThemeMiniPreview motif="skin" accent={swAccent} text={swText} />
                    </div>
                    <span
                      className="text-[11.5px] font-medium px-0.5 truncate"
                      style={{ color: active ? 'var(--tv-text)' : 'var(--tv-text-sec)' }}
                    >
                      {isZh ? '皮肤主题' : 'Skin Theme'}
                    </span>
                  </button>
                );
              })()}
            </div>
          </div>

          {/* Visibility Toggles — Bordered Selectable Buttons (no checkboxes) */}
          <div className="flex flex-col gap-2">
            <span className="text-[12px] font-medium" style={{ color: 'var(--tv-text-sec)' }}>
              {t(locale, 'share.visibilityTitle')}
            </span>
            <div className="grid grid-cols-2 gap-2">
              {optionButtons.map((item) => {
                const active = prefs[item.key];
                return (
                  <button
                    key={item.key}
                    type="button"
                    onClick={() => updatePref(item.key)}
                    className={`tv-option-card h-9 px-3 text-[12.5px] font-medium flex items-center justify-center ${
                      active ? 'is-selected' : ''
                    }`}
                  >
                    {item.label}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Personalization */}
          <div className="flex flex-col gap-2.5">
            <div className="flex flex-col gap-1">
              <span className="text-[12px]" style={{ color: 'var(--tv-text-sec)' }}>
                {t(locale, 'share.displayName')}
              </span>
              <div className="flex items-center gap-1.5">
                <input
                  type="text"
                  value={nicknameOverride}
                  onChange={(e) => {
                    const next = e.target.value;
                    setNicknameOverride(next);
                    saveString(STORAGE_NICKNAME_KEY, next);
                  }}
                  placeholder={stripAccountPrefix(current.accountLabel)}
                  className="tv-input h-8 text-[12.5px] flex-1 min-w-0"
                />
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/*"
                  onChange={handleAvatarUpload}
                  className="hidden"
                />
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="tv-btn h-8 px-2.5 text-[11.5px] shrink-0"
                  style={{ border: '1px solid var(--tv-glass-border)' }}
                >
                  {t(locale, 'share.uploadAvatar')}
                </button>
                {avatarDataUrl && (
                  <button
                    type="button"
                    onClick={() => {
                      setAvatarDataUrl('');
                      saveString(STORAGE_AVATAR_KEY, '');
                    }}
                    className="tv-modal-close !w-8 !h-8 shrink-0"
                    title={t(locale, 'share.resetAvatar')}
                    aria-label={t(locale, 'share.resetAvatar')}
                  >
                    <IconClose size={13} />
                  </button>
                )}
              </div>
            </div>

            <div className="flex flex-col gap-1">
              <span className="text-[12px]" style={{ color: 'var(--tv-text-sec)' }}>
                {t(locale, 'share.customCaption')}
              </span>
              <input
                type="text"
                value={caption}
                onChange={(e) => {
                  const next = e.target.value;
                  setCaption(next);
                  saveString(STORAGE_CAPTION_KEY, next);
                }}
                placeholder={t(locale, 'share.customCaptionPlaceholder')}
                className="tv-input h-8 text-[12.5px]"
              />
            </div>
          </div>

          {/* Bottom-pinned Dual Export Buttons (Download + Copy only) */}
          <div
            className="mt-auto pt-3 grid grid-cols-2 gap-2.5"
            style={{ borderTop: '1px solid var(--tv-glass-border)' }}
          >
            <button
              type="button"
              onClick={handleExportPng}
              className="h-9 px-3 rounded-lg border-0 font-semibold text-[13px] inline-flex items-center justify-center gap-1.5 cursor-pointer transition-opacity hover:opacity-90"
              style={{ backgroundColor: '#5FE2BD', color: '#051512' }}
            >
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round">
                <path d="M12 3v12m0 0l-4-4m4 4l4-4" />
                <path d="M4 17v2a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-2" />
              </svg>
              <span>{t(locale, 'share.downloadImage')}</span>
            </button>
            <button
              type="button"
              onClick={handleCopyImage}
              className="tv-btn h-9 px-3 rounded-lg font-medium text-[13px] inline-flex items-center justify-center gap-1.5"
              style={{ border: '1px solid var(--tv-glass-border)' }}
            >
              <IconCopy size={14} />
              <span>{t(locale, 'share.copyImageBtn')}</span>
            </button>
          </div>
        </aside>
      </div>
    </div>
  );
}
