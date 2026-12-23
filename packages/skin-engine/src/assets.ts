import type { StoredSkinAsset } from '@tradiya/shared';

const BASE64_ALPHABET =
  'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
const BASE64_LOOKUP = new Int16Array(128).fill(-1);
for (let i = 0; i < BASE64_ALPHABET.length; i += 1) {
  BASE64_LOOKUP[BASE64_ALPHABET.charCodeAt(i)] = i;
}

/**
 * Encode bytes to base64 without assuming Node `Buffer` exists.
 */
export function bytesToBase64(bytes: Uint8Array): string {
  const len = bytes.length;
  if (len === 0) return '';

  const chunks: string[] = [];
  let i = 0;
  while (i < len) {
    const end = Math.min(i + 3072, len);
    let chunk = '';
    for (; i + 2 < end; i += 3) {
      const triplet = (bytes[i] << 16) | (bytes[i + 1] << 8) | bytes[i + 2];
      chunk +=
        BASE64_ALPHABET[(triplet >> 18) & 63] +
        BASE64_ALPHABET[(triplet >> 12) & 63] +
        BASE64_ALPHABET[(triplet >> 6) & 63] +
        BASE64_ALPHABET[triplet & 63];
    }
    if (i < end && end === len) {
      const b0 = bytes[i];
      if (i + 1 < len) {
        const b1 = bytes[i + 1];
        const triplet = (b0 << 16) | (b1 << 8);
        chunk +=
          BASE64_ALPHABET[(triplet >> 18) & 63] +
          BASE64_ALPHABET[(triplet >> 12) & 63] +
          BASE64_ALPHABET[(triplet >> 6) & 63] +
          '=';
        i += 2;
      } else {
        const triplet = b0 << 16;
        chunk +=
          BASE64_ALPHABET[(triplet >> 18) & 63] +
          BASE64_ALPHABET[(triplet >> 12) & 63] +
          '==';
        i += 1;
      }
    }
    chunks.push(chunk);
  }
  return chunks.join('');
}

/**
 * Decode base64 to bytes without assuming Node `Buffer` exists.
 */
export function base64ToBytes(b64: string): Uint8Array {
  const cleaned = b64.replace(/\s+/g, '');
  if (cleaned.length === 0) {
    return new Uint8Array(0);
  }

  const padding = cleaned.endsWith('==') ? 2 : cleaned.endsWith('=') ? 1 : 0;
  const outLen = Math.floor((cleaned.length * 3) / 4) - padding;
  const out = new Uint8Array(Math.max(0, outLen));

  let outIdx = 0;
  for (let i = 0; i < cleaned.length; i += 4) {
    const c0 = cleaned.charCodeAt(i);
    const c1 = cleaned.charCodeAt(i + 1);
    const c2 = cleaned.charCodeAt(i + 2);
    const c3 = cleaned.charCodeAt(i + 3);

    const v0 = c0 < 128 ? BASE64_LOOKUP[c0] : -1;
    const v1 = c1 < 128 ? BASE64_LOOKUP[c1] : -1;
    const v2 = c2 === 61 ? 0 : c2 < 128 ? BASE64_LOOKUP[c2] : -1;
    const v3 = c3 === 61 ? 0 : c3 < 128 ? BASE64_LOOKUP[c3] : -1;

    if (v0 < 0 || v1 < 0 || v2 < 0 || v3 < 0) {
      throw new Error('Invalid base64 character encountered.');
    }

    const triplet = (v0 << 18) | (v1 << 12) | (v2 << 6) | v3;
    if (outIdx < out.length) out[outIdx++] = (triplet >> 16) & 0xff;
    if (outIdx < out.length) out[outIdx++] = (triplet >> 8) & 0xff;
    if (outIdx < out.length) out[outIdx++] = triplet & 0xff;
  }

  return out;
}

const MIME_BY_EXT: Record<string, string> = {
  png: 'image/png',
  webp: 'image/webp',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  gif: 'image/gif',
  svg: 'image/svg+xml',
  ico: 'image/x-icon',
  wav: 'audio/wav',
  ogg: 'audio/ogg',
  mp3: 'audio/mpeg',
  webm: 'audio/webm',
  m4a: 'audio/mp4',
  flac: 'audio/flac',
  woff2: 'font/woff2',
  woff: 'font/woff',
  ttf: 'font/ttf',
  otf: 'font/otf',
  css: 'text/css',
  json: 'application/json',
  ini: 'text/plain',
  txt: 'text/plain',
};

export function guessMimeType(path: string): string {
  const normalized = path.replace(/\\/g, '/').split('?')[0].split('#')[0];
  const dotIdx = normalized.lastIndexOf('.');
  if (dotIdx === -1) return 'application/octet-stream';
  const ext = normalized.slice(dotIdx + 1).toLowerCase();
  return MIME_BY_EXT[ext] ?? 'application/octet-stream';
}

function normalizeAssetPath(path: string): string {
  return path
    .replace(/\\/g, '/')
    .replace(/^(\.\/|\/)+/, '')
    .replace(/\/+/g, '/');
}

function stripExtension(path: string): string {
  const slashIdx = path.lastIndexOf('/');
  const dotIdx = path.lastIndexOf('.');
  if (dotIdx > slashIdx) {
    return path.slice(0, dotIdx);
  }
  return path;
}

const IMAGE_CANDIDATES: ReadonlyArray<{ suffix: string; scale: 1 | 2 }> = [
  { suffix: '@2x.png', scale: 2 },
  { suffix: '.png', scale: 1 },
  { suffix: '@2x.webp', scale: 2 },
  { suffix: '.webp', scale: 1 },
  { suffix: '.jpg', scale: 1 },
  { suffix: '.jpeg', scale: 1 },
  { suffix: '.svg', scale: 1 },
];

const AUDIO_EXTS = ['.wav', '.ogg', '.mp3', '.webm'] as const;
const FONT_EXTS = ['.woff2', '.ttf', '.otf'] as const;

interface AssetEntry {
  asset: StoredSkinAsset;
  normalizedPath: string;
  mimeType: string;
  bytes: Uint8Array | null;
  url: string | null;
  isBlobUrl: boolean;
}

export class AssetResolver {
  private readonly entriesByLower = new Map<string, AssetEntry>();
  private readonly blobUrls = new Set<string>();
  private disposed = false;

  constructor(assets: readonly StoredSkinAsset[]) {
    for (const asset of assets) {
      const normalizedPath = normalizeAssetPath(asset.path);
      if (!normalizedPath) continue;
      const mimeType = asset.mimeType || guessMimeType(normalizedPath);
      this.entriesByLower.set(normalizedPath.toLowerCase(), {
        asset,
        normalizedPath,
        mimeType,
        bytes: null,
        url: null,
        isBlobUrl: false,
      });
    }
  }

  private getBytes(entry: AssetEntry): Uint8Array {
    if (!entry.bytes) {
      entry.bytes = base64ToBytes(entry.asset.base64);
    }
    return entry.bytes;
  }

  private getUrl(entry: AssetEntry): string {
    if (entry.url !== null) {
      return entry.url;
    }
    if (
      !this.disposed &&
      typeof URL !== 'undefined' &&
      typeof URL.createObjectURL === 'function' &&
      typeof Blob !== 'undefined'
    ) {
      const raw = this.getBytes(entry);
      const copy = new Uint8Array(raw.byteLength);
      copy.set(raw);
      const blob = new Blob([copy], { type: entry.mimeType });
      const url = URL.createObjectURL(blob);
      entry.url = url;
      entry.isBlobUrl = true;
      this.blobUrls.add(url);
      return url;
    }
    const dataUrl = `data:${entry.mimeType};base64,${entry.asset.base64}`;
    entry.url = dataUrl;
    entry.isBlobUrl = false;
    return dataUrl;
  }

  private findEntry(path: string): AssetEntry | undefined {
    return this.entriesByLower.get(normalizeAssetPath(path).toLowerCase());
  }

  resolveImage(key: string): {
    url: string;
    path: string;
    scale: 1 | 2;
    mimeType: string;
  } | null {
    const normalized = normalizeAssetPath(key);
    const exact = this.findEntry(normalized);
    if (exact) {
      const lower = exact.normalizedPath.toLowerCase();
      const is2x = lower.includes('@2x.');
      return {
        url: this.getUrl(exact),
        path: exact.normalizedPath,
        scale: is2x ? 2 : 1,
        mimeType: exact.mimeType,
      };
    }

    const base = stripExtension(normalized).replace(/@2x$/i, '');
    for (const candidate of IMAGE_CANDIDATES) {
      const entry = this.findEntry(`${base}${candidate.suffix}`);
      if (entry) {
        return {
          url: this.getUrl(entry),
          path: entry.normalizedPath,
          scale: candidate.scale,
          mimeType: entry.mimeType,
        };
      }
    }
    return null;
  }

  resolveAudio(key: string): {
    url: string;
    path: string;
    bytes: Uint8Array;
    mimeType: string;
  } | null {
    const normalized = normalizeAssetPath(key);
    const exact = this.findEntry(normalized);
    if (exact) {
      return {
        url: this.getUrl(exact),
        path: exact.normalizedPath,
        bytes: this.getBytes(exact),
        mimeType: exact.mimeType,
      };
    }

    const base = stripExtension(normalized);
    for (const ext of AUDIO_EXTS) {
      const entry = this.findEntry(`${base}${ext}`);
      if (entry) {
        return {
          url: this.getUrl(entry),
          path: entry.normalizedPath,
          bytes: this.getBytes(entry),
          mimeType: entry.mimeType,
        };
      }
    }
    return null;
  }

  resolveFont(key: string): {
    url: string;
    path: string;
    bytes: Uint8Array;
    mimeType: string;
  } | null {
    const normalized = normalizeAssetPath(key);
    const exact = this.findEntry(normalized);
    if (exact) {
      return {
        url: this.getUrl(exact),
        path: exact.normalizedPath,
        bytes: this.getBytes(exact),
        mimeType: exact.mimeType,
      };
    }

    const base = stripExtension(normalized);
    for (const ext of FONT_EXTS) {
      const entry = this.findEntry(`${base}${ext}`);
      if (entry) {
        return {
          url: this.getUrl(entry),
          path: entry.normalizedPath,
          bytes: this.getBytes(entry),
          mimeType: entry.mimeType,
        };
      }
    }
    return null;
  }

  resolveFrames(
    key: string,
  ): Array<{ url: string; path: string; scale: 1 | 2 }> {
    const frames: Array<{ url: string; path: string; scale: 1 | 2 }> = [];
    const base = stripExtension(normalizeAssetPath(key));
    for (let i = 0; i < 1024; i += 1) {
      const frame = this.resolveImage(`${base}-${i}`);
      if (!frame) break;
      frames.push({
        url: frame.url,
        path: frame.path,
        scale: frame.scale,
      });
    }
    return frames;
  }

  /**
   * Build a lookup map of normalized asset paths and extensionless keys -> object/data URL
   * for CSS `url(...)` rewriting.
   */
  getUrlMap(): Map<string, string> {
    const map = new Map<string, string>();
    for (const entry of this.entriesByLower.values()) {
      const url = this.getUrl(entry);
      const norm = entry.normalizedPath;
      const lower = norm.toLowerCase();
      map.set(norm, url);
      map.set(lower, url);

      const noExt = stripExtension(norm);
      const noExtLower = noExt.toLowerCase();
      if (!map.has(noExt)) {
        map.set(noExt, url);
      }
      if (!map.has(noExtLower)) {
        map.set(noExtLower, url);
      }
    }
    return map;
  }

  getAssetBytes(path: string): Uint8Array | null {
    const entry = this.findEntry(path);
    if (!entry) return null;
    return this.getBytes(entry);
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    if (typeof URL !== 'undefined' && typeof URL.revokeObjectURL === 'function') {
      for (const url of this.blobUrls) {
        URL.revokeObjectURL(url);
      }
    }
    this.blobUrls.clear();
    for (const entry of this.entriesByLower.values()) {
      if (entry.isBlobUrl) {
        entry.url = null;
        entry.isBlobUrl = false;
      }
    }
  }
}
