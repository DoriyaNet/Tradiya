import { create } from 'zustand';
import type {
  SkinChartRuntime,
  SkinConfig,
  SkinLayoutConfig,
  StoredSkinAsset,
  StoredSkinBundle,
} from '@tradiya/shared';
import {
  BUILTIN_SKINS,
  DEFAULT_CLASSIC_LAYOUT,
  base64ToBytes,
  bundleToTskinBytes,
  bytesToBase64,
  generateDefaultSkinTemplateBundle,
  guessMimeType,
  iniToSkinConfig,
  parseLayoutJson,
  resolveSkinBundle,
  skinConfigToIni,
  tskinBytesToBundle,
  type ResolvedSkin,
} from '@tradiya/skin-engine';
import {
  deleteDesktopSkinFolder,
  getDesktopSkinsDir,
  isTauriEnvironment,
  listDesktopSkinFolders,
  openDesktopSkinsDir,
  readDesktopSkinFolder,
  writeDesktopSkinFolder,
  type DesktopSkinFile,
} from '../platform/bridge';
import { skinAudioEngine } from '../skin/SkinAudioEngine';
import {
  chartInstanceRegistry,
  storage,
  useWorkspaceStore,
} from './workspaceStore';

export type SkinStudioTab =
  | 'library'
  | 'colors'
  | 'assets'
  | 'audio'
  | 'layout'
  | 'source';

const ACTIVE_SKIN_KV_KEY = 'active_skin_id';
const CUSTOM_CSS_STYLE_ID = 'tradiya-skin-custom-css';
const SKINS_STORE_NAME = 'skins';
const KV_STORE_NAME = 'kv';

interface BundledSkinEntry {
  id: string;
  file: string;
  folderName: string;
}

const BUNDLED_SKIN_ENTRIES: ReadonlyArray<BundledSkinEntry> = [
  {
    id: 'builtin:amiya-solo-dark',
    file: 'skins/amiya-solo-dark.tskin',
    folderName: 'amiya-solo-dark',
  },
  {
    id: 'builtin:amiya-cosmos-light',
    file: 'skins/amiya-cosmos-light.tskin',
    folderName: 'amiya-cosmos-light',
  },
];

async function loadBundledSkin(
  entry: BundledSkinEntry,
  bustCache = false,
): Promise<StoredSkinBundle | null> {
  if (typeof fetch !== 'function') return null;
  try {
    const metaEnv = (import.meta as ImportMeta & { env?: { BASE_URL?: string } }).env;
    const baseUrl = metaEnv?.BASE_URL ?? '/';
    const sep = baseUrl.endsWith('/') ? '' : '/';
    const url = `${baseUrl}${sep}${entry.file}${bustCache ? `?t=${Date.now()}` : ''}`;
    const res = await fetch(url);
    if (!res.ok) return null;
    const buf = new Uint8Array(await res.arrayBuffer());
    const parsed = await tskinBytesToBundle(buf, entry.id, entry.folderName);
    return {
      ...parsed,
      id: entry.id,
      source: 'builtin',
      folderName: entry.folderName,
      updatedAt: 0,
    };
  } catch {
    return null;
  }
}

const textEncoder = new TextEncoder();
const textDecoder = new TextDecoder('utf-8');

const appliedCssVarKeys = new Set<string>();
const appliedFontVarKeys = new Set<string>();
const loadedSkinFonts = new Set<FontFace>();
let applySequence = 0;

function toStrictBufferBytes(bytes: Uint8Array): Uint8Array<ArrayBuffer> {
  const copy = new Uint8Array(new ArrayBuffer(bytes.byteLength));
  copy.set(bytes);
  return copy;
}

function normalizePath(path: string): string {
  return path
    .replace(/\\/g, '/')
    .replace(/^(\.\/|\/)+/, '')
    .replace(/\/+/g, '/');
}

function sanitizeSlug(name: string): string {
  const cleaned = name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9-_]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return cleaned || `skin-${Date.now()}`;
}

function downloadBytes(bytes: Uint8Array, filename: string, mimeType: string): void {
  if (typeof document === 'undefined' || typeof URL === 'undefined') return;
  const copy = toStrictBufferBytes(bytes);
  const blob = new Blob([copy], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function bundleToDesktopFiles(bundle: StoredSkinBundle): DesktopSkinFile[] {
  const files: DesktopSkinFile[] = [
    { path: 'skin.ini', base64: bytesToBase64(textEncoder.encode(bundle.skinIni)) },
  ];
  if (bundle.layoutJson !== undefined) {
    files.push({
      path: 'layout.json',
      base64: bytesToBase64(textEncoder.encode(bundle.layoutJson)),
    });
  }
  if (bundle.customCss !== undefined) {
    files.push({
      path: 'custom.css',
      base64: bytesToBase64(textEncoder.encode(bundle.customCss)),
    });
  }
  for (const asset of bundle.assets) {
    files.push({
      path: normalizePath(asset.path),
      base64: asset.base64,
    });
  }
  return files;
}

function desktopFilesToBundle(
  folderName: string,
  files: DesktopSkinFile[],
): StoredSkinBundle | null {
  let skinIni = '';
  let layoutJson: string | undefined;
  let customCss: string | undefined;
  const assets: StoredSkinAsset[] = [];

  for (const file of files) {
    const norm = normalizePath(file.path);
    const lower = norm.toLowerCase();
    if (!norm) continue;
    if (lower === 'skin.ini') {
      skinIni = textDecoder.decode(base64ToBytes(file.base64));
    } else if (lower === 'layout.json') {
      layoutJson = textDecoder.decode(base64ToBytes(file.base64));
    } else if (lower === 'custom.css') {
      customCss = textDecoder.decode(base64ToBytes(file.base64));
    } else {
      assets.push({
        path: norm,
        mimeType: guessMimeType(norm),
        base64: file.base64,
      });
    }
  }

  if (!skinIni.trim()) return null;

  const parsed = iniToSkinConfig(skinIni, {
    id: `fs:${folderName}`,
    source: 'desktop-fs',
    folderName,
    updatedAt: Date.now(),
  });
  const id = parsed.meta.id?.trim() ? `fs:${sanitizeSlug(parsed.meta.id)}` : `fs:${sanitizeSlug(folderName)}`;

  return {
    id,
    source: 'desktop-fs',
    folderName,
    updatedAt: Date.now(),
    skinIni,
    layoutJson,
    customCss,
    assets,
  };
}

function buildChartRuntimeBase(resolved: ResolvedSkin): SkinChartRuntime {
  const c = resolved.config.colors;
  const g = resolved.config.geometry;
  return {
    themeOverrides: resolved.chartThemeOverrides,
    candleColors: {
      upBody: c.candleUpBody,
      downBody: c.candleDownBody,
      upWick: c.candleUpWick,
      downWick: c.candleDownWick,
      upBorder: c.candleUpBorder,
      downBorder: c.candleDownBorder,
      volumeUp: c.volumeUp,
      volumeDown: c.volumeDown,
      lastPriceLine: c.lastPriceLine,
    },
    candleWidthRatio: g.candleWidthRatio,
    candleHollowUp: c.candleHollowUp,
    candleHollowDown: c.candleHollowDown,
    lastPriceGlow: c.lastPriceGlow,
    volumeSpikeGlow: c.volumeSpikeGlow,
    gridPattern: g.gridPattern,
    backgroundImage: null,
    backgroundOpacity: g.chartBackgroundOpacity,
    backgroundFit: g.chartBackgroundFit,
    watermarkImage: null,
    watermarkOpacity: g.watermarkOpacity,
    watermarkText: resolved.config.watermarkText,
    watermarkPosition: g.watermarkPosition,
    crosshairCenterImage: null,
    crosshairCenterSize: resolved.config.cursor.crosshairCenterSize,
    crosshairLockReticle: resolved.config.cursor.crosshairLockReticle,
    tradingColors: {
      positionLongBg: c.positionLongBg,
      positionShortBg: c.positionShortBg,
      orderLimit: c.orderLimit,
      orderStop: c.orderStop,
      takeProfit: c.takeProfit,
      stopLoss: c.stopLoss,
      alertLine: c.alertLine,
    },
    orderflowPalettes: resolved.orderflowPaletteLuts,
  };
}

function decodeImageElement(url: string | null): Promise<HTMLImageElement | null> {
  if (!url || typeof Image === 'undefined') return Promise.resolve(null);
  return new Promise((resolve) => {
    const img = new Image();
    img.decoding = 'async';
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = url;
  });
}

function pushChartRuntimeToEngines(runtime: SkinChartRuntime): void {
  chartInstanceRegistry.forEach((engine) => {
    try {
      engine.setSkinRuntime(runtime);
    } catch {
      // Ignore disposed chart instances
    }
  });
}

async function loadCustomSkinFonts(
  resolved: ResolvedSkin,
  seq: number,
): Promise<void> {
  if (typeof document === 'undefined' || typeof FontFace === 'undefined') return;

  const root = document.documentElement;
  const slots: ReadonlyArray<{ assetKey: string; cssVar: string; familyPrefix: string }> = [
    { assetKey: 'fonts/ui', cssVar: '--tv-font-ui', familyPrefix: 'TradiyaSkinUI' },
    { assetKey: 'fonts/mono', cssVar: '--tv-font-mono', familyPrefix: 'TradiyaSkinMono' },
    { assetKey: 'fonts/display', cssVar: '--tv-font-display', familyPrefix: 'TradiyaSkinDisplay' },
  ];

  // Clear previously loaded skin fonts
  for (const prevFace of loadedSkinFonts) {
    try {
      document.fonts.delete(prevFace);
    } catch {
      // Ignore FontFaceSet removal errors
    }
  }
  loadedSkinFonts.clear();

  for (const prevVar of appliedFontVarKeys) {
    root.style.removeProperty(prevVar);
  }
  appliedFontVarKeys.clear();

  const nextFaces: Array<{ face: FontFace; cssVar: string; family: string }> = [];
  for (const slot of slots) {
    const fontAsset = resolved.assets.resolveFont(slot.assetKey);
    if (!fontAsset || fontAsset.bytes.byteLength === 0) continue;
    const family = `${slot.familyPrefix}_${sanitizeSlug(resolved.id)}_${seq}`;
    try {
      const face = new FontFace(family, toStrictBufferBytes(fontAsset.bytes).buffer);
      await face.load();
      if (seq !== applySequence) return;
      nextFaces.push({ face, cssVar: slot.cssVar, family });
    } catch {
      // Gracefully skip corrupt or unsupported font binaries
    }
  }

  if (seq !== applySequence) return;

  for (const item of nextFaces) {
    document.fonts.add(item.face);
    loadedSkinFonts.add(item.face);
    const fallback =
      item.cssVar === '--tv-font-mono'
        ? 'ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace'
        : '-apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif';
    root.style.setProperty(item.cssVar, `"${item.family}", ${fallback}`);
    appliedFontVarKeys.add(item.cssVar);
  }
}

function applyCssAndDomSideEffects(resolved: ResolvedSkin): void {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;

  // Remove stale CSS vars from previous skin
  for (const key of appliedCssVarKeys) {
    if (!(key in resolved.cssVars)) {
      root.style.removeProperty(key);
    }
  }
  appliedCssVarKeys.clear();

  for (const [key, value] of Object.entries(resolved.cssVars)) {
    root.style.setProperty(key, value);
    appliedCssVarKeys.add(key);
  }

  root.dataset.skinActive = 'true';
  root.dataset.skinId = resolved.id;
  root.dataset.skinEasing = resolved.config.animation.easingStyle ?? 'smooth';
  root.dataset.skinHazard = resolved.config.geometry.hazardStripe ? 'true' : 'false';

  // Keep workspace base theme aligned without triggering recursive writes
  const ws = useWorkspaceStore.getState();
  const targetBase = resolved.config.meta.baseTheme;
  if (ws.theme !== targetBase) {
    ws.setTheme(targetBase);
  }

  // Inject/update sanitized scoped custom CSS
  let styleEl = document.getElementById(CUSTOM_CSS_STYLE_ID) as HTMLStyleElement | null;
  if (!styleEl) {
    styleEl = document.createElement('style');
    styleEl.id = CUSTOM_CSS_STYLE_ID;
    document.head.appendChild(styleEl);
  }
  styleEl.textContent = resolved.scopedCss || '';
}

function applySkinSideEffects(
  resolved: ResolvedSkin,
  prevResolved: ResolvedSkin | null,
  onRuntimeReady: (runtime: SkinChartRuntime) => void,
): SkinChartRuntime {
  const seq = ++applySequence;

  applyCssAndDomSideEffects(resolved);
  void skinAudioEngine.loadFromAssets(resolved.assets, resolved.config.audio);
  void loadCustomSkinFonts(resolved, seq);

  const immediateRuntime = buildChartRuntimeBase(resolved);
  pushChartRuntimeToEngines(immediateRuntime);

  const bgUrl = resolved.assets.resolveImage('textures/bg-chart')?.url ?? null;
  const wmUrl = resolved.assets.resolveImage('textures/bg-chart-watermark')?.url ?? null;
  const chUrl = resolved.assets.resolveImage('cursor/crosshair-center')?.url ?? null;

  const hasImages = Boolean(bgUrl || wmUrl || chUrl);

  if (!hasImages) {
    if (prevResolved && prevResolved !== resolved) {
      window.setTimeout(() => prevResolved.dispose(), 0);
    }
    return immediateRuntime;
  }

  void Promise.all([
    decodeImageElement(bgUrl),
    decodeImageElement(wmUrl),
    decodeImageElement(chUrl),
  ]).then(([bgImg, wmImg, chImg]) => {
    if (seq === applySequence) {
      const fullRuntime: SkinChartRuntime = {
        ...immediateRuntime,
        backgroundImage: bgImg,
        watermarkImage: wmImg,
        crosshairCenterImage: chImg,
      };
      onRuntimeReady(fullRuntime);
      pushChartRuntimeToEngines(fullRuntime);
    }
    if (prevResolved && prevResolved !== resolved) {
      prevResolved.dispose();
    }
  });

  return immediateRuntime;
}

function mergeSkinLists(
  bundledSkins: StoredSkinBundle[],
  indexedDbSkins: StoredSkinBundle[],
  desktopSkins: StoredSkinBundle[],
): StoredSkinBundle[] {
  const map = new Map<string, StoredSkinBundle>();
  for (const builtin of BUILTIN_SKINS) {
    map.set(builtin.id, builtin);
  }
  for (const bundled of bundledSkins) {
    if (bundled && bundled.id) {
      map.set(bundled.id, bundled);
    }
  }
  for (const item of indexedDbSkins) {
    if (item && item.id) {
      map.set(item.id, item);
    }
  }
  for (const fsSkin of desktopSkins) {
    if (fsSkin && fsSkin.id) {
      map.set(fsSkin.id, fsSkin);
    }
  }
  return Array.from(map.values());
}

function cloneBundle(bundle: StoredSkinBundle): StoredSkinBundle {
  return {
    ...bundle,
    assets: bundle.assets.map((a) => ({ ...a })),
  };
}

function isZhLocale(): boolean {
  return useWorkspaceStore.getState().appearance.locale === 'zh-CN';
}

function notifyToast(
  titleEn: string,
  titleZh: string,
  body: string,
  kind: 'info' | 'alert' | 'trade' = 'info',
): void {
  useWorkspaceStore
    .getState()
    .pushToast(isZhLocale() ? titleZh : titleEn, body, kind);
}

const initialBundle = BUILTIN_SKINS[0];
const initialResolved = resolveSkinBundle(initialBundle);

export interface SkinStoreState {
  skins: StoredSkinBundle[];
  activeSkinId: string;
  resolved: ResolvedSkin;
  chartRuntime: SkinChartRuntime | null;
  layoutEditMode: boolean;
  studioOpen: boolean;
  studioTab: SkinStudioTab;
  desktopSkinsDir: string | null;
  loading: boolean;

  initSkins: () => Promise<void>;
  selectSkin: (id: string) => Promise<void>;
  reloadActiveSkin: () => Promise<void>;
  importTskinFile: (file: File) => Promise<void>;
  importSkinFolder: (files: FileList) => Promise<void>;
  exportSkinAsTskin: (id: string) => Promise<void>;
  exportDefaultTemplate: () => Promise<void>;
  duplicateSkin: (id: string, customName?: string) => Promise<StoredSkinBundle | null>;
  deleteSkin: (id: string) => Promise<void>;
  ensureEditableSkin: () => StoredSkinBundle;
  updateActiveSkinBundle: (
    mutator: (bundle: StoredSkinBundle) => StoredSkinBundle,
  ) => Promise<void>;
  updateActiveConfig: (mutator: (cfg: SkinConfig) => SkinConfig) => Promise<void>;
  updateActiveLayout: (
    mutator: (layout: SkinLayoutConfig) => SkinLayoutConfig,
  ) => Promise<void>;
  setAssetOnActiveSkin: (path: string, file: File | null) => Promise<void>;
  setLayoutEditMode: (enabled: boolean) => void;
  setStudioOpen: (open: boolean, tab?: SkinStudioTab) => void;
  openSkinsFolder: (folderName?: string) => Promise<void>;
}

export const useSkinStore = create<SkinStoreState>((set, get) => {
  const activateResolved = (bundle: StoredSkinBundle, nextSkins?: StoredSkinBundle[]) => {
    const prevResolved = get().resolved;
    const nextResolved = resolveSkinBundle(bundle);
    const immediateRuntime = applySkinSideEffects(
      nextResolved,
      prevResolved,
      (fullRuntime) => {
        if (get().resolved === nextResolved) {
          set({ chartRuntime: fullRuntime });
        }
      },
    );
    set((state) => ({
      skins: nextSkins ?? state.skins,
      activeSkinId: bundle.id,
      resolved: nextResolved,
      chartRuntime: immediateRuntime,
    }));
  };

  const persistBundle = async (bundle: StoredSkinBundle): Promise<void> => {
    if (bundle.source === 'desktop-fs' && bundle.folderName && isTauriEnvironment()) {
      await writeDesktopSkinFolder(bundle.folderName, bundleToDesktopFiles(bundle));
    } else if (bundle.source === 'indexeddb') {
      await storage.set(SKINS_STORE_NAME, bundle.id, bundle);
    }
  };

  return {
    skins: [...BUILTIN_SKINS],
    activeSkinId: initialBundle.id,
    resolved: initialResolved,
    chartRuntime: buildChartRuntimeBase(initialResolved),
    layoutEditMode: false,
    studioOpen: false,
    studioTab: 'library',
    desktopSkinsDir: null,
    loading: false,

    initSkins: async () => {
      set({ loading: true });
      try {
        const [storedRows, bundledResults] = await Promise.all([
          storage.getAll<StoredSkinBundle>(SKINS_STORE_NAME),
          Promise.all(BUNDLED_SKIN_ENTRIES.map((entry) => loadBundledSkin(entry))),
        ]);
        const idbSkins = storedRows
          .map((row) => row.value)
          .filter((b): b is StoredSkinBundle => Boolean(b && b.id && b.skinIni));
        const bundledSkins = bundledResults.filter(
          (b): b is StoredSkinBundle => b !== null,
        );

        let desktopSkinsDir: string | null = null;
        const desktopSkins: StoredSkinBundle[] = [];

        if (isTauriEnvironment()) {
          desktopSkinsDir = await getDesktopSkinsDir();
          const folders = await listDesktopSkinFolders();
          for (const folder of folders) {
            const files = await readDesktopSkinFolder(folder);
            const parsed = desktopFilesToBundle(folder, files);
            if (parsed) {
              desktopSkins.push(parsed);
            }
          }
        }

        const merged = mergeSkinLists(bundledSkins, idbSkins, desktopSkins);
        const savedActiveId = await storage.get<string>(KV_STORE_NAME, ACTIVE_SKIN_KV_KEY);
        const targetBundle =
          (savedActiveId ? merged.find((s) => s.id === savedActiveId) : undefined) ??
          merged[0] ??
          BUILTIN_SKINS[0];

        set({ desktopSkinsDir });
        activateResolved(targetBundle, merged);
      } catch (err) {
        console.warn('[skinStore] initSkins failed:', err);
        activateResolved(BUILTIN_SKINS[0], [...BUILTIN_SKINS]);
      } finally {
        set({ loading: false });
      }
    },

    selectSkin: async (id: string) => {
      const target = get().skins.find((s) => s.id === id);
      if (!target) return;
      skinAudioEngine.play('ui-switch');
      activateResolved(target);
      try {
        await storage.set(KV_STORE_NAME, ACTIVE_SKIN_KV_KEY, target.id);
      } catch {
        // Ignore storage write failures
      }
    },

    reloadActiveSkin: async () => {
      const { activeSkinId, skins } = get();
      const current = skins.find((s) => s.id === activeSkinId);
      if (!current) return;

      let refreshed: StoredSkinBundle | null = null;

      if (current.source === 'desktop-fs' && current.folderName && isTauriEnvironment()) {
        const files = await readDesktopSkinFolder(current.folderName);
        refreshed = desktopFilesToBundle(current.folderName, files);
      } else if (current.source === 'indexeddb') {
        const stored = await storage.get<StoredSkinBundle>(SKINS_STORE_NAME, current.id);
        refreshed = stored ?? current;
      } else {
        const bundledEntry = BUNDLED_SKIN_ENTRIES.find((e) => e.id === current.id);
        if (bundledEntry) {
          refreshed = (await loadBundledSkin(bundledEntry, true)) ?? current;
        } else {
          refreshed = BUILTIN_SKINS.find((b) => b.id === current.id) ?? current;
        }
      }

      if (!refreshed) {
        notifyToast('Skin Reload Failed', '皮肤重载失败', current.id, 'alert');
        return;
      }

      const nextSkins = skins.map((s) => (s.id === current.id ? refreshed! : s));
      activateResolved(refreshed, nextSkins);
      skinAudioEngine.play('ui-switch');
      notifyToast(
        'Skin Reloaded',
        '皮肤已热重载',
        refreshed.folderName ?? refreshed.id,
        'info',
      );
    },

    importTskinFile: async (file: File) => {
      set({ loading: true });
      try {
        const buffer = await file.arrayBuffer();
        const bytes = new Uint8Array(buffer);
        const baseName = file.name.replace(/\.(tskin|zip)$/i, '') || 'imported-skin';
        const slug = sanitizeSlug(baseName);
        const id = `custom:${slug}-${Date.now().toString(36)}`;
        let bundle = await tskinBytesToBundle(bytes, id, slug);

        if (isTauriEnvironment()) {
          const savedPath = await writeDesktopSkinFolder(slug, bundleToDesktopFiles(bundle));
          if (savedPath) {
            bundle = {
              ...bundle,
              id: `fs:${slug}`,
              source: 'desktop-fs',
              folderName: slug,
              updatedAt: Date.now(),
            };
          } else {
            bundle = { ...bundle, source: 'indexeddb', updatedAt: Date.now() };
            await storage.set(SKINS_STORE_NAME, bundle.id, bundle);
          }
        } else {
          bundle = { ...bundle, source: 'indexeddb', updatedAt: Date.now() };
          await storage.set(SKINS_STORE_NAME, bundle.id, bundle);
        }

        const nextSkins = [
          ...get().skins.filter((s) => s.id !== bundle.id),
          bundle,
        ];
        activateResolved(bundle, nextSkins);
        await storage.set(KV_STORE_NAME, ACTIVE_SKIN_KV_KEY, bundle.id);
        skinAudioEngine.play('ui-switch');
        notifyToast('Skin Imported', '皮肤已导入并应用', file.name, 'info');
      } catch (err) {
        notifyToast(
          'Skin Import Failed',
          '皮肤导入失败',
          err instanceof Error ? err.message : String(err),
          'alert',
        );
      } finally {
        set({ loading: false });
      }
    },

    importSkinFolder: async (files: FileList) => {
      if (!files || files.length === 0) return;
      set({ loading: true });
      try {
        let skinIni = '';
        let layoutJson: string | undefined;
        let customCss: string | undefined;
        let topFolder = 'imported-skin';
        const assets: StoredSkinAsset[] = [];

        for (const file of Array.from(files)) {
          const relRaw = (file as File & { webkitRelativePath?: string }).webkitRelativePath || file.name;
          const parts = normalizePath(relRaw).split('/');
          if (parts.length > 1) {
            topFolder = parts[0];
            parts.shift();
          }
          const innerPath = parts.join('/');
          if (!innerPath) continue;
          const lower = innerPath.toLowerCase();
          const buf = new Uint8Array(await file.arrayBuffer());

          if (lower === 'skin.ini') {
            skinIni = textDecoder.decode(buf);
          } else if (lower === 'layout.json') {
            layoutJson = textDecoder.decode(buf);
          } else if (lower === 'custom.css') {
            customCss = textDecoder.decode(buf);
          } else {
            assets.push({
              path: innerPath,
              mimeType: guessMimeType(innerPath),
              base64: bytesToBase64(buf),
            });
          }
        }

        if (!skinIni.trim()) {
          throw new Error(isZhLocale() ? '文件夹中缺少 skin.ini' : 'Folder is missing skin.ini');
        }

        const slug = sanitizeSlug(topFolder);
        let bundle: StoredSkinBundle = {
          id: `custom:${slug}-${Date.now().toString(36)}`,
          source: 'indexeddb',
          folderName: slug,
          updatedAt: Date.now(),
          skinIni,
          layoutJson,
          customCss,
          assets,
        };

        if (isTauriEnvironment()) {
          const written = await writeDesktopSkinFolder(slug, bundleToDesktopFiles(bundle));
          if (written) {
            bundle = { ...bundle, id: `fs:${slug}`, source: 'desktop-fs' };
          } else {
            await storage.set(SKINS_STORE_NAME, bundle.id, bundle);
          }
        } else {
          await storage.set(SKINS_STORE_NAME, bundle.id, bundle);
        }

        const nextSkins = [
          ...get().skins.filter((s) => s.id !== bundle.id),
          bundle,
        ];
        activateResolved(bundle, nextSkins);
        await storage.set(KV_STORE_NAME, ACTIVE_SKIN_KV_KEY, bundle.id);
        skinAudioEngine.play('ui-switch');
        notifyToast('Folder Imported', '皮肤文件夹已导入', topFolder, 'info');
      } catch (err) {
        notifyToast(
          'Folder Import Failed',
          '皮肤文件夹导入失败',
          err instanceof Error ? err.message : String(err),
          'alert',
        );
      } finally {
        set({ loading: false });
      }
    },

    exportSkinAsTskin: async (id: string) => {
      const target = get().skins.find((s) => s.id === id);
      if (!target) return;
      try {
        const bytes = await bundleToTskinBytes(target);
        const cfg = iniToSkinConfig(target.skinIni, { id: target.id, source: target.source });
        const fileName = `${sanitizeSlug(cfg.meta.name || target.id)}.tskin`;
        downloadBytes(bytes, fileName, 'application/zip');
        notifyToast('Skin Exported', '皮肤已导出', fileName, 'info');
      } catch (err) {
        notifyToast(
          'Export Failed',
          '导出失败',
          err instanceof Error ? err.message : String(err),
          'alert',
        );
      }
    },

    exportDefaultTemplate: async () => {
      try {
        const bytes = await generateDefaultSkinTemplateBundle();
        downloadBytes(bytes, 'tradiya-skin-template.tskin', 'application/zip');
        notifyToast('Template Exported', '模板包已导出', 'tradiya-skin-template.tskin', 'info');
      } catch (err) {
        notifyToast(
          'Export Failed',
          '模板导出失败',
          err instanceof Error ? err.message : String(err),
          'alert',
        );
      }
    },

    duplicateSkin: async (id: string, customName?: string) => {
      const src = get().skins.find((s) => s.id === id);
      if (!src) return null;

      const srcCfg = iniToSkinConfig(src.skinIni, {
        id: src.id,
        source: src.source,
        folderName: src.folderName,
        updatedAt: src.updatedAt,
      });
      const nextName = customName?.trim() || `${srcCfg.meta.name} (Custom)`;
      const newId = `custom:${sanitizeSlug(nextName)}-${Date.now().toString(36)}`;
      const nextCfg: SkinConfig = {
        ...srcCfg,
        meta: {
          ...srcCfg.meta,
          id: newId,
          name: nextName,
          source: 'indexeddb',
          updatedAt: Date.now(),
        },
      };

      const clone: StoredSkinBundle = {
        ...cloneBundle(src),
        id: newId,
        source: 'indexeddb',
        folderName: undefined,
        updatedAt: Date.now(),
        skinIni: skinConfigToIni(nextCfg),
      };

      await storage.set(SKINS_STORE_NAME, clone.id, clone);
      const nextSkins = [...get().skins, clone];
      activateResolved(clone, nextSkins);
      await storage.set(KV_STORE_NAME, ACTIVE_SKIN_KV_KEY, clone.id);
      return clone;
    },

    deleteSkin: async (id: string) => {
      const target = get().skins.find((s) => s.id === id);
      if (!target || target.source === 'builtin') return;

      if (target.source === 'desktop-fs' && target.folderName && isTauriEnvironment()) {
        await deleteDesktopSkinFolder(target.folderName);
      } else {
        await storage.delete(SKINS_STORE_NAME, target.id);
      }

      const nextSkins = get().skins.filter((s) => s.id !== id);
      if (get().activeSkinId === id) {
        const fallback = nextSkins[0] ?? BUILTIN_SKINS[0];
        activateResolved(fallback, nextSkins);
        await storage.set(KV_STORE_NAME, ACTIVE_SKIN_KV_KEY, fallback.id);
      } else {
        set({ skins: nextSkins });
      }
      notifyToast('Skin Deleted', '皮肤已删除', id, 'info');
    },

    ensureEditableSkin: () => {
      const { skins, activeSkinId } = get();
      const current = skins.find((s) => s.id === activeSkinId) ?? BUILTIN_SKINS[0];
      if (current.source !== 'builtin') {
        return current;
      }

      const srcCfg = iniToSkinConfig(current.skinIni, {
        id: current.id,
        source: current.source,
        updatedAt: current.updatedAt,
      });
      const nextName = `${srcCfg.meta.name} (Custom)`;
      const newId = `custom:${sanitizeSlug(nextName)}-${Date.now().toString(36)}`;
      const nextCfg: SkinConfig = {
        ...srcCfg,
        meta: {
          ...srcCfg.meta,
          id: newId,
          name: nextName,
          source: 'indexeddb',
          updatedAt: Date.now(),
        },
      };

      const clone: StoredSkinBundle = {
        ...cloneBundle(current),
        id: newId,
        source: 'indexeddb',
        folderName: undefined,
        updatedAt: Date.now(),
        skinIni: skinConfigToIni(nextCfg),
      };

      const nextSkins = [...skins, clone];
      activateResolved(clone, nextSkins);
      void storage.set(SKINS_STORE_NAME, clone.id, clone);
      void storage.set(KV_STORE_NAME, ACTIVE_SKIN_KV_KEY, clone.id);
      return clone;
    },

    updateActiveSkinBundle: async (mutator) => {
      const base = get().ensureEditableSkin();
      const updated = mutator(cloneBundle(base));
      updated.updatedAt = Date.now();
      const nextSkins = get().skins.map((s) => (s.id === base.id ? updated : s));
      activateResolved(updated, nextSkins);
      await persistBundle(updated);
    },

    updateActiveConfig: async (mutator) => {
      await get().updateActiveSkinBundle((bundle) => {
        const currentCfg = iniToSkinConfig(bundle.skinIni, {
          id: bundle.id,
          source: bundle.source,
          folderName: bundle.folderName,
          updatedAt: bundle.updatedAt,
        });
        const nextCfg = mutator(currentCfg);
        return {
          ...bundle,
          skinIni: skinConfigToIni(nextCfg),
        };
      });
    },

    updateActiveLayout: async (mutator) => {
      await get().updateActiveSkinBundle((bundle) => {
        const currentLayout = parseLayoutJson(bundle.layoutJson, DEFAULT_CLASSIC_LAYOUT);
        const nextLayout = mutator(currentLayout);
        return {
          ...bundle,
          layoutJson: JSON.stringify(nextLayout, null, 2),
        };
      });
    },

    setAssetOnActiveSkin: async (path: string, file: File | null) => {
      const norm = normalizePath(path);
      if (!norm) return;

      let newAsset: StoredSkinAsset | null = null;
      if (file) {
        const buf = new Uint8Array(await file.arrayBuffer());
        newAsset = {
          path: norm,
          mimeType: file.type || guessMimeType(norm),
          base64: bytesToBase64(buf),
        };
      }

      await get().updateActiveSkinBundle((bundle) => {
        const filtered = bundle.assets.filter(
          (a) => normalizePath(a.path).toLowerCase() !== norm.toLowerCase(),
        );
        if (newAsset) {
          filtered.push(newAsset);
        }
        return { ...bundle, assets: filtered };
      });
    },

    setLayoutEditMode: (enabled: boolean) => {
      skinAudioEngine.play('ui-switch');
      set({ layoutEditMode: enabled });
    },

    setStudioOpen: (open: boolean, tab?: SkinStudioTab) => {
      skinAudioEngine.play(open ? 'modal-open' : 'modal-close');
      set((state) => ({
        studioOpen: open,
        studioTab: tab ?? state.studioTab,
      }));
    },

    openSkinsFolder: async (folderName?: string) => {
      if (!isTauriEnvironment()) return;
      await openDesktopSkinsDir(folderName);
    },
  };
});
