import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import type { StoredSkinBundle } from '@tradiya/shared';
import {
  AMBER_DESK_FREE_GRID_LAYOUT,
  AssetResolver,
  BUILTIN_SKINS,
  DEFAULT_CLASSIC_LAYOUT,
  PRO_SCALPER_FREE_GRID_LAYOUT,
  SKIN_LAYOUT_PRESETS,
  base64ToBytes,
  buildPaletteLut,
  bundleToTskinBytes,
  bytesToBase64,
  crc32,
  createZipArchive,
  formatPaletteStops,
  generateDefaultSkinTemplateBundle,
  guessMimeType,
  iniToSkinConfig,
  parseLayoutJson,
  parsePaletteStops,
  parseSkinIni,
  resolveSkinBundle,
  sanitizeAndScopeSkinCss,
  skinConfigToIni,
  tskinBytesToBundle,
  unzipArchive,
} from '../src/index.js';

const enc = new TextEncoder();
const dec = new TextDecoder('utf-8');

/** Helper to build a raw ZIP archive with custom filenames (e.g. traversal tests) or data descriptor flag. */
function buildRawStoreZip(
  entries: Array<{ name: string; data: Uint8Array; useDataDescriptor?: boolean }>,
): Uint8Array {
  const localParts: Uint8Array[] = [];
  const cdParts: Uint8Array[] = [];
  let localOffset = 0;

  for (const entry of entries) {
    const nameBytes = enc.encode(entry.name);
    const entryCrc = crc32(entry.data);
    const flag = entry.useDataDescriptor ? 0x0008 : 0x0000;

    const localHeader = new Uint8Array(30 + nameBytes.length);
    const lv = new DataView(localHeader.buffer);
    lv.setUint32(0, 0x04034b50, true);
    lv.setUint16(4, 20, true);
    lv.setUint16(6, flag, true);
    lv.setUint16(8, 0, true); // STORE
    lv.setUint32(14, entry.useDataDescriptor ? 0 : entryCrc, true);
    lv.setUint32(18, entry.useDataDescriptor ? 0 : entry.data.length, true);
    lv.setUint32(22, entry.useDataDescriptor ? 0 : entry.data.length, true);
    lv.setUint16(26, nameBytes.length, true);
    localHeader.set(nameBytes, 30);

    localParts.push(localHeader, entry.data);
    let entryLocalSize = localHeader.length + entry.data.length;

    if (entry.useDataDescriptor) {
      const dd = new Uint8Array(16);
      const ddv = new DataView(dd.buffer);
      ddv.setUint32(0, 0x08074b50, true);
      ddv.setUint32(4, entryCrc, true);
      ddv.setUint32(8, entry.data.length, true);
      ddv.setUint32(12, entry.data.length, true);
      localParts.push(dd);
      entryLocalSize += dd.length;
    }

    const cdHeader = new Uint8Array(46 + nameBytes.length);
    const cv = new DataView(cdHeader.buffer);
    cv.setUint32(0, 0x02014b50, true);
    cv.setUint16(4, 20, true);
    cv.setUint16(6, 20, true);
    cv.setUint16(8, flag, true);
    cv.setUint16(10, 0, true);
    cv.setUint32(16, entryCrc, true);
    cv.setUint32(20, entry.data.length, true);
    cv.setUint32(24, entry.data.length, true);
    cv.setUint16(28, nameBytes.length, true);
    cv.setUint32(42, localOffset, true);
    cdHeader.set(nameBytes, 46);
    cdParts.push(cdHeader);

    localOffset += entryLocalSize;
  }

  const cdSize = cdParts.reduce((s, p) => s + p.length, 0);
  const eocd = new Uint8Array(22);
  const ev = new DataView(eocd.buffer);
  ev.setUint32(0, 0x06054b50, true);
  ev.setUint16(8, entries.length, true);
  ev.setUint16(10, entries.length, true);
  ev.setUint32(12, cdSize, true);
  ev.setUint32(16, localOffset, true);

  const total = localOffset + cdSize + eocd.length;
  const out = new Uint8Array(total);
  let pos = 0;
  for (const part of [...localParts, ...cdParts, eocd]) {
    out.set(part, pos);
    pos += part.length;
  }
  return out;
}

describe('ini parser and serializer', () => {
  it('parses both ":" and "=" syntax, comments, #hex colors, and URLs safely', () => {
    const ini = [
      '\uFEFF; Leading semicolon comment',
      '# Leading hash comment',
      '// Leading slash comment',
      '[General]',
      'Name: Neon Desk // inline comment',
      'Author = Tradiya Team',
      'Homepage = https://example.com/skin',
      '',
      '[Colors]',
      'Bg: #04050A',
      'Accent = #00F0FF // neon cyan',
      'UpColor: #00E676',
      '',
      '[OrderflowPalettes]',
      'Aurora: 0.0:10,12,24,0; 0.5:0,240,255,0.7; 1.0:255,255,255,0.98',
    ].join('\n');

    const parsed = parseSkinIni(ini);
    expect(parsed['general']['name']).toBe('Neon Desk');
    expect(parsed['general']['author']).toBe('Tradiya Team');
    expect(parsed['general']['homepage']).toBe('https://example.com/skin');
    expect(parsed['colors']['bg']).toBe('#04050A');
    expect(parsed['colors']['accent']).toBe('#00F0FF');
    expect(parsed['colors']['upcolor']).toBe('#00E676');
    expect(parsed['orderflowpalettes']['aurora']).toBe(
      '0.0:10,12,24,0; 0.5:0,240,255,0.7; 1.0:255,255,255,0.98',
    );
  });

  it('parses and formats palette stops accurately', () => {
    const stops = parsePaletteStops(
      '1.0:255,255,255,0.98; 0.0:10,12,24,0; 0.5:0,240,255,0.7',
    );
    expect(stops).toEqual([
      [0, 10, 12, 24, 0],
      [0.5, 0, 240, 255, 0.7],
      [1, 255, 255, 255, 0.98],
    ]);
    expect(formatPaletteStops(stops!)).toBe(
      '0:10,12,24,0; 0.5:0,240,255,0.7; 1:255,255,255,0.98',
    );
    expect(parsePaletteStops('invalid')).toBeUndefined();
  });

  it('applies sensible defaults and round-trips all SkinConfig sections', () => {
    const defaults = iniToSkinConfig('[General]\nName: Minimal');
    expect(defaults.cursor.enabled).toBe(false);
    expect(defaults.audio).toEqual({
      enabled: true,
      masterVolume: 0.75,
      uiVolume: 0.45,
      tradeVolume: 0.9,
      alertVolume: 0.9,
      useSynthFallback: true,
    });

    const full = iniToSkinConfig(
      `
[General]
Id: test-id
Name: Roundtrip Skin
Author: Tester
Version: 2.1.0
Description: Full roundtrip test
BaseTheme: light
WatermarkText: DEMO

[Colors]
Bg: #112233
Accent: #445566
UpColor: #00FF00
DownColor: #FF0000
CandleUpBody: #00CC44
CandleHollowUp: true
CandleHollowDown: false
LastPriceGlow: true
VolumeSpikeGlow: true
PositionLongBg: rgba(0,255,0,0.2)
Ma1: #FFAA00

[Geometry]
RadiusSm: 3
RadiusMd: 6
RadiusLg: 9
BorderWidth: 2
GlassBlurPx: 12
ChartBackgroundFit: contain
BackgroundDim: 0.4
GridPattern: crosshair-matrix
SurfaceGrainOpacity: 0.045
WatermarkPosition: bottom-left
HazardStripe: true
LabelTracking: 0.06

[Fonts]
UiFont: "Inter", sans-serif
MonoFont: "JetBrains Mono", monospace
DisplayFont: "Space Grotesk", sans-serif
UiFontSize: 14
AxisFontSize: 11

[Cursor]
Enabled: true
Rotate: true
Expand: true
Trail: false
Scale: 1.25
Scope: chart
CrosshairCenterSize: 24
CrosshairLockReticle: true

[Audio]
Enabled: false
MasterVolume: 0.5
UiVolume: 0.3
TradeVolume: 0.8
AlertVolume: 0.7
UseSynthFallback: false

[Animation]
Speed: slow
ScaleOverride: 2.0
EasingStyle: mechanical

[ShareCard]
BgColor: #050505
AccentColor: #00F0FF
WatermarkText: SHARE

[OrderflowPalettes]
Aurora: 0:10,12,24,0; 0.5:0,240,255,0.7; 1:255,255,255,0.98
Liquidation: 0:255,0,0,0.2; 1:255,255,0,1

[Tactical]
TacticalBanner: true
CommsMoodReactive: true
`,
    );

    const serialized = skinConfigToIni(full);
    const reparsed = iniToSkinConfig(serialized);

    expect(reparsed.meta.id).toBe(full.meta.id);
    expect(reparsed.meta.name).toBe(full.meta.name);
    expect(reparsed.meta.baseTheme).toBe('light');
    expect(reparsed.watermarkText).toBe('DEMO');
    expect(reparsed.colors).toEqual(full.colors);
    expect(reparsed.geometry).toEqual(full.geometry);
    expect(reparsed.fonts).toEqual(full.fonts);
    expect(reparsed.cursor).toEqual(full.cursor);
    expect(reparsed.audio).toEqual(full.audio);
    expect(reparsed.animation).toEqual(full.animation);
    expect(reparsed.shareCard).toEqual(full.shareCard);
    expect(reparsed.orderflowPalettes).toEqual(full.orderflowPalettes);
    expect(reparsed.tactical).toEqual({
      tacticalBanner: true,
      commsMoodReactive: true,
    });
  });

  it('parses precision-instrument keys case-insensitively', () => {
    const cfg = iniToSkinConfig(`
[colors]
candlehollowup = 1
candlehollowdown = off
lastpriceglow = yes
volumespikeglow = 0
[geometry]
gridpattern = DOTS
surfacegrainopacity = 0.05
watermarkposition = TOP-RIGHT
hazardstripe = ON
labeltracking = 0.05
[cursor]
crosshairlockreticle = true
[animation]
easingstyle = SMOOTH
[tactical]
tacticalbanner = false
commsmoodreactive = true
`);
    expect(cfg.colors.candleHollowUp).toBe(true);
    expect(cfg.colors.candleHollowDown).toBe(false);
    expect(cfg.colors.lastPriceGlow).toBe(true);
    expect(cfg.colors.volumeSpikeGlow).toBe(false);
    expect(cfg.geometry.gridPattern).toBe('dots');
    expect(cfg.geometry.surfaceGrainOpacity).toBe(0.05);
    expect(cfg.geometry.watermarkPosition).toBe('top-right');
    expect(cfg.geometry.hazardStripe).toBe(true);
    expect(cfg.geometry.labelTracking).toBe(0.05);
    expect(cfg.cursor.crosshairLockReticle).toBe(true);
    expect(cfg.animation.easingStyle).toBe('smooth');
    expect(cfg.tactical).toEqual({
      tacticalBanner: false,
      commsMoodReactive: true,
    });
  });
});

describe('zip reader and writer', () => {
  it('round-trips STORE and DEFLATE entries cleanly', async () => {
    const small = enc.encode('hi');
    const largeText = enc.encode('Tradiya Skin CSS line;\n'.repeat(80));
    const files = new Map<string, Uint8Array>([
      ['skin.ini', small],
      ['custom.css', largeText],
      ['textures/dot.png', new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10])],
    ]);

    const archive = await createZipArchive(files);
    const extracted = await unzipArchive(archive);

    expect(extracted.size).toBe(3);
    expect(dec.decode(extracted.get('skin.ini')!)).toBe('hi');
    expect(dec.decode(extracted.get('custom.css')!)).toBe(dec.decode(largeText));
    expect(Array.from(extracted.get('textures/dot.png')!)).toEqual([
      137, 80, 78, 71, 13, 10, 26, 10,
    ]);
  });

  it('strips a single common top-level wrapper folder and normalizes backslashes', async () => {
    const zip = buildRawStoreZip([
      { name: 'CyberSkin\\skin.ini', data: enc.encode('[General]\nName: Cyber') },
      { name: 'CyberSkin/textures/bg.png', data: new Uint8Array([1, 2, 3]) },
    ]);

    const extracted = await unzipArchive(zip);
    expect(Array.from(extracted.keys()).sort()).toEqual([
      'skin.ini',
      'textures/bg.png',
    ]);
  });

  it('reads entries written with trailing data descriptors (bit 3)', async () => {
    const zip = buildRawStoreZip([
      {
        name: 'skin.ini',
        data: enc.encode('[General]\nName: Descriptor Test'),
        useDataDescriptor: true,
      },
    ]);

    const extracted = await unzipArchive(zip);
    expect(dec.decode(extracted.get('skin.ini')!)).toBe(
      '[General]\nName: Descriptor Test',
    );
  });

  it('rejects path traversal, leading slashes, and Windows drive letters', async () => {
    await expect(
      unzipArchive(buildRawStoreZip([{ name: '../evil.txt', data: new Uint8Array([1]) }])),
    ).rejects.toThrow(/traversal/i);

    await expect(
      unzipArchive(buildRawStoreZip([{ name: '/etc/passwd', data: new Uint8Array([1]) }])),
    ).rejects.toThrow(/absolute/i);

    await expect(
      unzipArchive(buildRawStoreZip([{ name: 'C:\\Windows\\a.ini', data: new Uint8Array([1]) }])),
    ).rejects.toThrow(/drive letter/i);
  });
});

describe('css sanitizer and scoper', () => {
  it('strips dangerous rules/URLs, rewrites local assets, scopes selectors, and preserves wrappers', () => {
    const rawCss = `
      @charset "UTF-8";
      @import url("https://evil.example.com/x.css");

      @font-face {
        font-family: "CustomUI";
        src: url("../fonts/ui.woff2") format("woff2");
      }

      @keyframes glow {
        from { opacity: 0.2; }
        50% { opacity: 0.8; }
        to { opacity: 1; }
      }

      /* comment */
      body, .panel {
        background-image: url("./textures/bg-app.png");
        border-image: url("https://cdn.example.com/border.png");
        list-style-image: url(//cdn.example.com/bullet.png);
        cursor: url(javascript:alert(1));
        content: url(data:text/html,<script>alert(1)</script>);
        width: expression(alert(1));
        color: #00F0FF;
      }

      @media (min-width: 800px) {
        .tv-btn {
          background: url("textures/btn-bg");
        }
      }
    `;

    const urlMap = new Map<string, string>([
      ['fonts/ui.woff2', 'blob:font-1'],
      ['textures/bg-app.png', 'blob:bg-1'],
      ['textures/btn-bg', 'blob:btn-1'],
    ]);

    const result = sanitizeAndScopeSkinCss(rawCss, urlMap);

    expect(result).not.toMatch(/@charset/i);
    expect(result).not.toMatch(/@import/i);
    expect(result).not.toMatch(/evil\.example\.com/i);
    expect(result).not.toMatch(/cdn\.example\.com/i);
    expect(result).not.toMatch(/javascript:/i);
    expect(result).not.toMatch(/expression\s*\(/i);
    expect(result).not.toMatch(/text\/html/i);

    expect(result).toContain('url("blob:font-1")');
    expect(result).toContain('url("blob:bg-1")');
    expect(result).toContain('url("blob:btn-1")');
    expect(result).toContain('[data-skin-active="true"], [data-skin-active="true"] .panel');
    expect(result).toContain('color: #00F0FF');

    // @font-face and @keyframes remain unscoped; keyframe stops not prefixed
    expect(result).toContain('@font-face { font-family: "CustomUI"');
    expect(result).toContain('@keyframes glow {');
    expect(result).toContain('from { opacity: 0.2; }');
    expect(result).toContain('50% { opacity: 0.8; }');
    expect(result).toContain('to { opacity: 1; }');
    expect(result).not.toContain('[data-skin-active="true"] from');

    // @media wrapper kept and inner selector scoped
    expect(result).toContain('@media (min-width: 800px) {');
    expect(result).toContain('[data-skin-active="true"] .tv-btn');
  });
});

describe('assets and AssetResolver', () => {
  it('encodes and decodes base64 cleanly across lengths', () => {
    for (const len of [0, 1, 2, 3, 4, 17, 4099]) {
      const sample = new Uint8Array(len);
      for (let i = 0; i < len; i += 1) {
        sample[i] = (i * 37 + 13) & 0xff;
      }
      const b64 = bytesToBase64(sample);
      const roundTripped = base64ToBytes(b64);
      expect(Array.from(roundTripped)).toEqual(Array.from(sample));
    }
    expect(guessMimeType('textures/bg@2x.webp')).toBe('image/webp');
    expect(guessMimeType('fonts/ui.woff2')).toBe('font/woff2');
    expect(guessMimeType('audio/fill.ogg')).toBe('audio/ogg');
  });

  it('prefers @2x images, resolves audio/fonts/frames, and revokes blob URLs on dispose', () => {
    const dummy = bytesToBase64(new Uint8Array([1, 2, 3, 4]));
    const fakeCreate = vi.fn(() => `blob:test-${fakeCreate.mock.calls.length}`);
    const fakeRevoke = vi.fn();
    const origCreate = URL.createObjectURL;
    const origRevoke = URL.revokeObjectURL;
    URL.createObjectURL = fakeCreate;
    URL.revokeObjectURL = fakeRevoke;

    try {
      const resolver = new AssetResolver([
        { path: 'textures/bg.png', mimeType: 'image/png', base64: dummy },
        { path: 'textures/bg@2x.png', mimeType: 'image/png', base64: dummy },
        { path: 'textures/icon.svg', mimeType: 'image/svg+xml', base64: dummy },
        { path: 'cursor/anim-0.png', mimeType: 'image/png', base64: dummy },
        { path: 'cursor/anim-1@2x.png', mimeType: 'image/png', base64: dummy },
        { path: 'audio/order-filled-buy.ogg', mimeType: 'audio/ogg', base64: dummy },
        { path: 'fonts/ui.woff2', mimeType: 'font/woff2', base64: dummy },
      ]);

      const bg = resolver.resolveImage('textures/bg');
      expect(bg?.path).toBe('textures/bg@2x.png');
      expect(bg?.scale).toBe(2);

      const icon = resolver.resolveImage('textures/icon');
      expect(icon?.path).toBe('textures/icon.svg');
      expect(icon?.scale).toBe(1);

      const frames = resolver.resolveFrames('cursor/anim');
      expect(frames.map((f) => f.path)).toEqual([
        'cursor/anim-0.png',
        'cursor/anim-1@2x.png',
      ]);
      expect(frames.map((f) => f.scale)).toEqual([1, 2]);

      const audio = resolver.resolveAudio('audio/order-filled-buy');
      expect(audio?.path).toBe('audio/order-filled-buy.ogg');
      expect(audio?.bytes.length).toBe(4);

      const font = resolver.resolveFont('fonts/ui');
      expect(font?.path).toBe('fonts/ui.woff2');

      const urlMap = resolver.getUrlMap();
      expect(urlMap.get('textures/bg.png')).toBeTruthy();
      expect(resolver.getAssetBytes('fonts/ui.woff2')?.length).toBe(4);
      expect(resolver.getAssetBytes('missing.png')).toBeNull();

      resolver.dispose();
      expect(fakeRevoke).toHaveBeenCalledTimes(fakeCreate.mock.calls.length);
    } finally {
      URL.createObjectURL = origCreate;
      URL.revokeObjectURL = origRevoke;
    }
  });
});

describe('presets, resolver, and template bundles', () => {
  it('exposes layout presets and merges layout.json safely', () => {
    expect(SKIN_LAYOUT_PRESETS.classic).toBe(DEFAULT_CLASSIC_LAYOUT);
    expect(SKIN_LAYOUT_PRESETS['pro-scalper']).toBe(PRO_SCALPER_FREE_GRID_LAYOUT);
    expect(SKIN_LAYOUT_PRESETS['amber-desk']).toBe(AMBER_DESK_FREE_GRID_LAYOUT);
    expect(DEFAULT_CLASSIC_LAYOUT.hudWidgets).toHaveLength(0);

    expect(parseLayoutJson('{broken json').mode).toBe('classic');
    const merged = parseLayoutJson(JSON.stringify({ mode: 'free-grid', chrome: { compactMode: true } }));
    expect(merged.mode).toBe('free-grid');
    expect(merged.chrome.compactMode).toBe(true);
    expect(merged.chrome.showTopBar).toBe(true);
  });

  it('builds a frozen 256-entry palette LUT', () => {
    const lut = buildPaletteLut([
      [0, 0, 0, 0, 0],
      [1, 255, 100, 50, 1],
    ]);
    expect(Object.isFrozen(lut)).toBe(true);
    expect(lut).toHaveLength(256);
    expect(lut[0]).toBe('rgba(0, 0, 0, 0)');
    expect(lut[255]).toBe('rgba(255, 100, 50, 1)');
  });

  it('resolves all builtin skins cleanly with complete --tv-* vars', () => {
    expect(BUILTIN_SKINS.map((s) => s.id)).toEqual([
      'default-dark',
      'default-light',
      'tactical-instrument',
      'swiss-editorial',
    ]);

    const requiredVars = [
      '--tv-bg',
      '--tv-surface',
      '--tv-hover',
      '--tv-gutter',
      '--tv-border',
      '--tv-text',
      '--tv-text-sec',
      '--tv-up',
      '--tv-down',
      '--tv-accent',
      '--tv-accent-soft',
      '--tv-glass-bg',
      '--tv-glass-popover-bg',
      '--tv-glass-border',
      '--tv-modal-backdrop',
      '--tv-scrollbar-thumb',
      '--tv-radius-sm',
      '--tv-radius-md',
      '--tv-radius-lg',
      '--tv-glass-blur',
      '--tv-border-width',
      '--tv-topbar-h',
      '--tv-leftbar-w',
      '--tv-rightrail-w',
      '--tv-panel-gap',
      '--tv-app-bg-url',
      '--tv-app-bg-dim',
      '--tv-app-bg-blur',
      '--tv-btn-buy-bg',
      '--tv-btn-sell-bg',
      '--tv-panel-trading-bg-url',
      '--tv-anim-scale',
      '--tv-grain-opacity',
      '--tv-label-tracking',
      '--tv-ease-ui',
      '--tv-hazard-stripe',
    ];

    for (const bundle of BUILTIN_SKINS) {
      const resolved = resolveSkinBundle(bundle);
      for (const v of requiredVars) {
        expect(resolved.cssVars[v], `${bundle.id} missing ${v}`).toBeDefined();
      }
      if (bundle.id === 'default-dark' || bundle.id === 'default-light') {
        expect(resolved.cssVars['--tv-font-ui']).toBeUndefined();
        expect(resolved.cssVars['--tv-font-mono']).toBeUndefined();
        expect(resolved.cssVars['--tv-grain-opacity']).toBe('0');
        expect(resolved.cssVars['--tv-label-tracking']).toBe('0em');
        expect(resolved.cssVars['--tv-ease-ui']).toBe('cubic-bezier(0.16, 1, 0.3, 1)');
        expect(resolved.cssVars['--tv-hazard-stripe']).toBe('0');
        expect(resolved.config.geometry.gridPattern).toBe('lines');
        expect(resolved.config.geometry.surfaceGrainOpacity).toBe(0);
        expect(resolved.config.geometry.hazardStripe).toBe(false);
        expect(resolved.config.cursor.crosshairLockReticle).toBe(false);
        expect(resolved.config.tactical?.tacticalBanner).toBe(false);
        expect(resolved.layout.hudWidgets).toHaveLength(0);
      } else if (bundle.id === 'tactical-instrument') {
        expect(resolved.config.meta.baseTheme).toBe('pure-black');
        expect(resolved.config.geometry.gridPattern).toBe('crosshair-matrix');
        expect(resolved.config.geometry.watermarkPosition).toBe('bottom-left');
        expect(resolved.config.geometry.hazardStripe).toBe(true);
        expect(resolved.config.colors.lastPriceGlow).toBe(true);
        expect(resolved.config.colors.volumeSpikeGlow).toBe(true);
        expect(resolved.config.cursor.crosshairLockReticle).toBe(true);
        expect(resolved.config.animation.easingStyle).toBe('mechanical');
        expect(resolved.config.tactical).toEqual({
          tacticalBanner: true,
          commsMoodReactive: true,
        });
        expect(resolved.cssVars['--tv-grain-opacity']).toBe('0.038');
        expect(resolved.cssVars['--tv-label-tracking']).toBe('0.06em');
        expect(resolved.cssVars['--tv-ease-ui']).toBe('cubic-bezier(0.22, 1, 0.36, 1)');
        expect(resolved.cssVars['--tv-hazard-stripe']).toBe('1');
        expect(resolved.cssVars['--tv-accent']).toBe('#00D4FF');
        expect(resolved.config.watermarkText).toBe('{SYMBOL} // {INTERVAL}');
        expect(resolved.config.shareCard.watermarkText).toBe('TRADIYA // TACTICAL');
        expect(resolved.orderflowPaletteLuts.aurora).toHaveLength(256);
        expect(resolved.scopedCss).toContain('[data-skin-active="true"]');
        expect(resolved.layout.hudWidgets).toHaveLength(1);
        expect(resolved.layout.hudWidgets[0]).toMatchObject({
          id: 'hud-comms-1',
          type: 'tactical_comms',
          anchor: 'bottom-left',
          offsetX: 58,
          offsetY: 42,
          width: 204,
          height: 74,
          visible: true,
        });
      } else if (bundle.id === 'swiss-editorial') {
        expect(resolved.config.meta.baseTheme).toBe('light');
        expect(resolved.config.colors.candleHollowUp).toBe(true);
        expect(resolved.config.colors.candleHollowDown).toBe(false);
        expect(resolved.config.colors.lastPriceGlow).toBe(false);
        expect(resolved.config.colors.volumeSpikeGlow).toBe(false);
        expect(resolved.config.geometry.gridPattern).toBe('dots');
        expect(resolved.config.geometry.watermarkPosition).toBe('top-right');
        expect(resolved.config.geometry.hazardStripe).toBe(false);
        expect(resolved.config.cursor.crosshairLockReticle).toBe(true);
        expect(resolved.config.animation.easingStyle).toBe('mechanical');
        expect(resolved.config.tactical).toEqual({
          tacticalBanner: false,
          commsMoodReactive: false,
        });
        expect(resolved.cssVars['--tv-grain-opacity']).toBe('0.05');
        expect(resolved.cssVars['--tv-label-tracking']).toBe('0.05em');
        expect(resolved.cssVars['--tv-ease-ui']).toBe('cubic-bezier(0.22, 1, 0.36, 1)');
        expect(resolved.cssVars['--tv-hazard-stripe']).toBe('0');
        expect(resolved.cssVars['--tv-bg']).toBe('#F4F1EA');
        expect(resolved.cssVars['--tv-accent']).toBe('#002FA7');
        expect(resolved.cssVars['--tv-radius-sm']).toBe('0px');
        expect(resolved.layout.hudWidgets).toHaveLength(0);
        expect(resolved.config.watermarkText).toBe('{SYMBOL} · {INTERVAL}');
        expect(resolved.config.shareCard.watermarkText).toBe('TRADIYA // EDITION');
      }
      resolved.dispose();
    }

    const customBundle: StoredSkinBundle = {
      id: 'synthetic-custom',
      source: 'indexeddb',
      updatedAt: 1,
      skinIni: [
        '[General]',
        'Name: Synthetic Custom',
        'BaseTheme: pure-black',
        '[Colors]',
        'Accent: #00F0FF',
        '[Geometry]',
        'RadiusSm: 0',
        '[Fonts]',
        'MonoFont: "JetBrains Mono", monospace',
        '[Cursor]',
        'Enabled: true',
        '[OrderflowPalettes]',
        'Aurora: 0.0:6,8,20,0; 0.5:0,240,255,0.7; 1.0:255,255,255,0.98',
      ].join('\n'),
      layoutJson: JSON.stringify(PRO_SCALPER_FREE_GRID_LAYOUT, null, 2),
      customCss: '.tv-btn.is-active { box-shadow: inset 0 0 0 1px #00F0FF; }',
      assets: [],
    };
    const customResolved = resolveSkinBundle(customBundle);
    expect(customResolved.layout.mode).toBe('free-grid');
    expect(customResolved.config.cursor.enabled).toBe(true);
    expect(customResolved.orderflowPaletteLuts.aurora).toHaveLength(256);
    expect(customResolved.scopedCss).toContain('[data-skin-active="true"]');
    expect(customResolved.cssVars['--tv-accent']).toBe('#00F0FF');
    expect(customResolved.cssVars['--tv-radius-sm']).toBe('0px');
    expect(customResolved.cssVars['--tv-font-mono']).toContain('JetBrains Mono');
    customResolved.dispose();
  });

  it('generates a valid .tskin template and round-trips bundles through .tskin ZIP', async () => {
    const templateBytes = await generateDefaultSkinTemplateBundle();
    const entries = await unzipArchive(templateBytes);
    expect(entries.has('skin.ini')).toBe(true);
    expect(entries.has('layout.json')).toBe(true);
    expect(entries.has('custom.css')).toBe(true);
    expect(entries.has('README.txt')).toBe(true);

    const templateIni = dec.decode(entries.get('skin.ini')!);
    expect(templateIni).toContain('CandleHollowUp');
    expect(templateIni).toContain('GridPattern');
    expect(templateIni).toContain('SurfaceGrainOpacity');
    expect(templateIni).toContain('WatermarkPosition');
    expect(templateIni).toContain('HazardStripe');
    expect(templateIni).toContain('LabelTracking');
    expect(templateIni).toContain('CrosshairLockReticle');
    expect(templateIni).toContain('EasingStyle');
    expect(templateIni).toContain('[Tactical]');

    const templateReadme = dec.decode(entries.get('README.txt')!);
    expect(templateReadme).toContain('tactical_comms');
    expect(templateReadme).toContain('textures/comms-idle');
    expect(templateReadme).toContain('textures/comms-spike');
    expect(templateReadme).toContain('--tv-grain-opacity');

    const parsedBundle = await tskinBytesToBundle(
      templateBytes,
      'starter',
      'starter-folder',
    );
    expect(parsedBundle.id).toBe('starter');
    expect(parsedBundle.folderName).toBe('starter-folder');
    expect(parsedBundle.layoutJson).toBeTruthy();

    const baseBundle = BUILTIN_SKINS[0];
    const packed = await bundleToTskinBytes({
      ...baseBundle,
      id: 'custom-copy',
      source: 'indexeddb',
      layoutJson: JSON.stringify(PRO_SCALPER_FREE_GRID_LAYOUT, null, 2),
      customCss: '.tv-btn.is-active { opacity: 0.9; }',
      assets: [
        {
          path: 'textures/bg-app.png',
          mimeType: 'image/png',
          base64: bytesToBase64(new Uint8Array([9, 8, 7, 6])),
        },
      ],
    });
    const unpacked = await tskinBytesToBundle(packed, 'custom-copy');
    expect(unpacked.assets).toHaveLength(1);
    expect(unpacked.assets[0].path).toBe('textures/bg-app.png');
    expect(Array.from(base64ToBytes(unpacked.assets[0].base64))).toEqual([
      9, 8, 7, 6,
    ]);
  });

  it('unpacks and resolves both bundled Amiya Dark & Light .tskin archives completely', async () => {
    const specs = [
      {
        file: 'amiya-solo-dark.tskin',
        id: 'builtin:amiya-solo-dark',
        folder: 'amiya-solo-dark',
        nameSub: '寰宇独奏',
        baseTheme: 'pure-black',
        accent: '#4B8BFF',
        dim: '0.55',
      },
      {
        file: 'amiya-cosmos-light.tskin',
        id: 'builtin:amiya-cosmos-light',
        folder: 'amiya-cosmos-light',
        nameSub: '于万千宇宙之中',
        baseTheme: 'light',
        accent: '#2B73E6',
        dim: '0',
      },
    ];

    const textures = [
      'textures/bg-app',
      'textures/bg-chart',
      'textures/bg-chart-watermark',
      'textures/bg-sidebar',
      'textures/bg-trading-panel',
      'textures/bg-share-card',
      'textures/brand-logo',
      'textures/btn-buy',
      'textures/btn-sell',
      'textures/mascot-neutral',
      'textures/mascot-profit',
      'textures/mascot-loss',
    ];
    const cursors = [
      'cursor/cursor',
      'cursor/cursortrail',
      'cursor/crosshair-center',
    ];
    const icons = [
      'icons/watchlist',
      'icons/trading',
      'icons/alerts',
      'icons/dataWindow',
      'icons/objects',
      'icons/orderflow',
      'icons/settings',
    ];
    const audioEvents = [
      'ui-click',
      'ui-hover',
      'ui-switch',
      'modal-open',
      'modal-close',
      'drawing-snap',
      'order-submit',
      'order-filled-buy',
      'order-filled-sell',
      'order-cancel',
      'order-rejected',
      'position-close-profit',
      'position-close-loss',
      'tp-hit',
      'sl-hit',
      'alert-trigger',
      'liquidation-alert',
    ];

    for (const spec of specs) {
      const tskinPath = resolve(__dirname, `../../../apps/web/public/skins/${spec.file}`);
      const bytes = new Uint8Array(readFileSync(tskinPath));
      const bundle = await tskinBytesToBundle(bytes, spec.id, spec.folder);
      const resolved = resolveSkinBundle(bundle);

      try {
        expect(resolved.config.meta.name).toContain(spec.nameSub);
        expect(resolved.config.meta.baseTheme).toBe(spec.baseTheme);
        expect(resolved.cssVars['--tv-accent']).toBe(spec.accent);
        expect(resolved.cssVars['--tv-radius-sm']).toBe('5px');
        expect(resolved.cssVars['--tv-app-bg-dim']).toBe(spec.dim);
        expect(resolved.scopedCss).toContain('[data-skin-active="true"]');
        expect(resolved.scopedCss).toContain('[data-skin-region="right-drawer"]');
        expect(resolved.orderflowPaletteLuts.aurora).toHaveLength(256);
        expect(resolved.layout.hudWidgets).toHaveLength(0);

        for (const key of textures) {
          expect(resolved.assets.resolveImage(key), `${spec.file} missing texture ${key}`).not.toBeNull();
        }
        for (const key of cursors) {
          expect(resolved.assets.resolveImage(key), `${spec.file} missing cursor ${key}`).not.toBeNull();
        }
        for (const key of icons) {
          expect(resolved.assets.resolveImage(key), `${spec.file} missing icon ${key}`).not.toBeNull();
        }
        expect(resolved.assets.resolveFont('fonts/ui')).not.toBeNull();
        expect(resolved.assets.resolveFont('fonts/display')).not.toBeNull();
        for (const evt of audioEvents) {
          expect(resolved.assets.resolveAudio(`audio/${evt}`), `${spec.file} missing audio ${evt}`).not.toBeNull();
        }
      } finally {
        resolved.dispose();
      }
    }
  });
});
