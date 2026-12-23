const CRC32_TABLE = new Uint32Array(256);
for (let i = 0; i < 256; i += 1) {
  let c = i;
  for (let k = 0; k < 8; k += 1) {
    c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  }
  CRC32_TABLE[i] = c >>> 0;
}

export function crc32(bytes: Uint8Array): number {
  let crc = 0xffffffff;
  for (let i = 0; i < bytes.length; i += 1) {
    crc = CRC32_TABLE[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

const textEncoder = new TextEncoder();
const textDecoder = new TextDecoder('utf-8');

const SIG_LOCAL_FILE_HEADER = 0x04034b50;
const SIG_CENTRAL_DIR_HEADER = 0x02014b50;
const SIG_END_OF_CENTRAL_DIR = 0x06054b50;

const METHOD_STORE = 0;
const METHOD_DEFLATE = 8;
const FLAG_ENCRYPTED = 0x0001;
const FLAG_UTF8 = 0x0800;

const COMPRESSIBLE_EXTENSIONS = new Set([
  '.ini',
  '.json',
  '.css',
  '.txt',
  '.md',
  '.svg',
  '.xml',
  '.csv',
  '.js',
  '.ts',
  '.html',
]);

function normalizeAndValidateZipPath(rawPath: string): string {
  if (rawPath.includes('\0')) {
    throw new Error(`Invalid ZIP entry path (null byte): ${rawPath}`);
  }
  let normalized = rawPath.replace(/\\/g, '/');

  if (normalized.startsWith('/')) {
    throw new Error(`Invalid ZIP entry path (absolute path): ${rawPath}`);
  }
  if (/^[A-Za-z]:/.test(normalized)) {
    throw new Error(`Invalid ZIP entry path (Windows drive letter): ${rawPath}`);
  }

  // Collapse repeated slashes and strip leading `./`
  const segments: string[] = [];
  for (const part of normalized.split('/')) {
    if (part === '' || part === '.') {
      continue;
    }
    if (part === '..') {
      throw new Error(`Invalid ZIP entry path (path traversal): ${rawPath}`);
    }
    segments.push(part);
  }

  return segments.join('/');
}

function isCompressible(path: string, length: number): boolean {
  if (length < 64) return false;
  const dotIdx = path.lastIndexOf('.');
  if (dotIdx === -1) return false;
  return COMPRESSIBLE_EXTENSIONS.has(path.slice(dotIdx).toLowerCase());
}

async function readStreamToBytes(
  stream: ReadableStream<Uint8Array>,
): Promise<Uint8Array> {
  const reader = stream.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    if (value && value.byteLength > 0) {
      chunks.push(value);
      total += value.byteLength;
    }
  }

  const out = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return out;
}

async function inflateDeflateRaw(data: Uint8Array): Promise<Uint8Array> {
  if (typeof DecompressionStream !== 'function') {
    throw new Error(
      'DEFLATE decompression requires DecompressionStream("deflate-raw"), which is unavailable in this runtime.',
    );
  }
  const stream = new DecompressionStream('deflate-raw');
  const writer = stream.writable.getWriter();
  const copy = new Uint8Array(data.byteLength);
  copy.set(data);
  const writePromise = writer.write(copy).then(() => writer.close());
  const readPromise = readStreamToBytes(
    stream.readable as ReadableStream<Uint8Array>,
  );
  const [, output] = await Promise.all([writePromise, readPromise]);
  return output;
}

async function deflateRawIfAvailable(
  data: Uint8Array,
): Promise<Uint8Array | null> {
  if (typeof CompressionStream !== 'function') {
    return null;
  }
  try {
    const stream = new CompressionStream('deflate-raw');
    const writer = stream.writable.getWriter();
    const copy = new Uint8Array(data.byteLength);
    copy.set(data);
    const writePromise = writer.write(copy).then(() => writer.close());
    const readPromise = readStreamToBytes(
      stream.readable as ReadableStream<Uint8Array>,
    );
    const [, output] = await Promise.all([writePromise, readPromise]);
    return output;
  } catch {
    return null;
  }
}

function findEocdOffset(view: DataView): number {
  const minOffset = Math.max(0, view.byteLength - 65557);
  for (let i = view.byteLength - 22; i >= minOffset; i -= 1) {
    if (view.getUint32(i, true) === SIG_END_OF_CENTRAL_DIR) {
      const commentLen = view.getUint16(i + 20, true);
      if (i + 22 + commentLen === view.byteLength) {
        return i;
      }
    }
  }
  return -1;
}

function stripCommonTopLevelFolder(
  entries: Map<string, Uint8Array>,
): Map<string, Uint8Array> {
  if (entries.size === 0) {
    return entries;
  }

  let commonPrefix: string | null = null;
  for (const key of entries.keys()) {
    const slashIdx = key.indexOf('/');
    if (slashIdx <= 0) {
      // At least one file is at archive root -> do not strip.
      return entries;
    }
    const prefix = key.slice(0, slashIdx + 1);
    if (commonPrefix === null) {
      commonPrefix = prefix;
    } else if (commonPrefix !== prefix) {
      return entries;
    }
  }

  if (!commonPrefix) {
    return entries;
  }

  const stripped = new Map<string, Uint8Array>();
  for (const [key, value] of entries.entries()) {
    const nextKey = key.slice(commonPrefix.length);
    if (nextKey.length > 0) {
      stripped.set(nextKey, value);
    }
  }
  return stripped;
}

/**
 * Extract a ZIP archive (STORE and DEFLATE) into a map of normalized relative path -> bytes.
 * Handles trailing data descriptors via Central Directory metadata, validates against path
 * traversal, normalizes `\` -> `/`, and strips a single shared top-level wrapper folder.
 */
export async function unzipArchive(
  bytes: Uint8Array,
): Promise<Map<string, Uint8Array>> {
  if (bytes.byteLength < 22) {
    throw new Error('Invalid ZIP archive: file is too small.');
  }

  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const eocdOffset = findEocdOffset(view);
  if (eocdOffset === -1) {
    throw new Error('Invalid ZIP archive: End of Central Directory not found.');
  }

  const entryCount = view.getUint16(eocdOffset + 10, true);
  const centralDirOffset = view.getUint32(eocdOffset + 16, true);
  if (centralDirOffset === 0xffffffff) {
    throw new Error('Unsupported ZIP archive: ZIP64 format is not supported.');
  }

  const result = new Map<string, Uint8Array>();
  let cdCursor = centralDirOffset;

  for (let i = 0; i < entryCount; i += 1) {
    if (cdCursor + 46 > bytes.byteLength) {
      throw new Error('Invalid ZIP archive: truncated central directory entry.');
    }
    const sig = view.getUint32(cdCursor, true);
    if (sig !== SIG_CENTRAL_DIR_HEADER) {
      throw new Error('Invalid ZIP archive: bad central directory signature.');
    }

    const flags = view.getUint16(cdCursor + 8, true);
    const method = view.getUint16(cdCursor + 10, true);
    const expectedCrc = view.getUint32(cdCursor + 16, true);
    const compressedSize = view.getUint32(cdCursor + 20, true);
    const uncompressedSize = view.getUint32(cdCursor + 24, true);
    const nameLen = view.getUint16(cdCursor + 28, true);
    const extraLen = view.getUint16(cdCursor + 30, true);
    const commentLen = view.getUint16(cdCursor + 32, true);
    const localHeaderOffset = view.getUint32(cdCursor + 42, true);

    const nameStart = cdCursor + 46;
    const nameEnd = nameStart + nameLen;
    if (nameEnd > bytes.byteLength) {
      throw new Error('Invalid ZIP archive: truncated entry filename.');
    }

    const rawName = textDecoder.decode(bytes.subarray(nameStart, nameEnd));
    cdCursor = nameEnd + extraLen + commentLen;

    if ((flags & FLAG_ENCRYPTED) !== 0) {
      throw new Error(`Unsupported ZIP entry (encrypted): ${rawName}`);
    }

    const isDirectory = rawName.endsWith('/') || rawName.endsWith('\\');
    const normalizedPath = normalizeAndValidateZipPath(rawName);
    if (isDirectory || normalizedPath.length === 0) {
      continue;
    }

    if (localHeaderOffset + 30 > bytes.byteLength) {
      throw new Error(`Invalid ZIP archive: bad local header offset for ${rawName}`);
    }
    if (view.getUint32(localHeaderOffset, true) !== SIG_LOCAL_FILE_HEADER) {
      throw new Error(`Invalid ZIP archive: bad local file header for ${rawName}`);
    }

    const localNameLen = view.getUint16(localHeaderOffset + 26, true);
    const localExtraLen = view.getUint16(localHeaderOffset + 28, true);
    const dataStart = localHeaderOffset + 30 + localNameLen + localExtraLen;
    const dataEnd = dataStart + compressedSize;
    if (dataEnd > bytes.byteLength) {
      throw new Error(`Invalid ZIP archive: truncated data for ${rawName}`);
    }

    const compressed = bytes.subarray(dataStart, dataEnd);
    let content: Uint8Array;
    if (method === METHOD_STORE) {
      content = compressed.slice();
    } else if (method === METHOD_DEFLATE) {
      content =
        uncompressedSize === 0 && compressedSize === 0
          ? new Uint8Array(0)
          : await inflateDeflateRaw(compressed);
    } else {
      throw new Error(
        `Unsupported ZIP compression method (${method}) for ${rawName}`,
      );
    }

    if (content.byteLength !== uncompressedSize) {
      throw new Error(`ZIP entry size mismatch for ${rawName}`);
    }
    if (crc32(content) !== expectedCrc) {
      throw new Error(`ZIP entry CRC-32 mismatch for ${rawName}`);
    }

    result.set(normalizedPath, content);
  }

  return stripCommonTopLevelFolder(result);
}

interface BuiltEntry {
  nameBytes: Uint8Array;
  method: number;
  crc: number;
  compressed: Uint8Array;
  uncompressedSize: number;
  localOffset: number;
}

/**
 * Create a standard ZIP archive from a map of relative path -> bytes.
 * Uses DEFLATE (8) for compressible text files when `CompressionStream('deflate-raw')`
 * is available and shrinks the entry; otherwise falls back to STORE (0).
 */
export async function createZipArchive(
  files: Map<string, Uint8Array>,
): Promise<Uint8Array> {
  const entries: BuiltEntry[] = [];
  let localTotalSize = 0;
  let centralTotalSize = 0;

  for (const [rawPath, rawData] of files.entries()) {
    const normalizedPath = normalizeAndValidateZipPath(rawPath);
    if (!normalizedPath) {
      continue;
    }

    const nameBytes = textEncoder.encode(normalizedPath);
    const crc = crc32(rawData);
    let method = METHOD_STORE;
    let payload: Uint8Array = rawData;

    if (isCompressible(normalizedPath, rawData.byteLength)) {
      const deflated = await deflateRawIfAvailable(rawData);
      if (deflated && deflated.byteLength < rawData.byteLength) {
        method = METHOD_DEFLATE;
        payload = deflated;
      }
    }

    entries.push({
      nameBytes,
      method,
      crc,
      compressed: payload,
      uncompressedSize: rawData.byteLength,
      localOffset: localTotalSize,
    });

    localTotalSize += 30 + nameBytes.byteLength + payload.byteLength;
    centralTotalSize += 46 + nameBytes.byteLength;
  }

  const totalSize = localTotalSize + centralTotalSize + 22;
  const out = new Uint8Array(totalSize);
  const view = new DataView(out.buffer, out.byteOffset, out.byteLength);

  // Local file headers + file data
  let offset = 0;
  for (const entry of entries) {
    view.setUint32(offset, SIG_LOCAL_FILE_HEADER, true);
    view.setUint16(offset + 4, 20, true); // version needed
    view.setUint16(offset + 6, FLAG_UTF8, true);
    view.setUint16(offset + 8, entry.method, true);
    view.setUint16(offset + 10, 0, true); // mod time
    view.setUint16(offset + 12, 0x5421, true); // mod date (2022-01-01)
    view.setUint32(offset + 14, entry.crc, true);
    view.setUint32(offset + 18, entry.compressed.byteLength, true);
    view.setUint32(offset + 22, entry.uncompressedSize, true);
    view.setUint16(offset + 26, entry.nameBytes.byteLength, true);
    view.setUint16(offset + 28, 0, true); // extra length
    offset += 30;
    out.set(entry.nameBytes, offset);
    offset += entry.nameBytes.byteLength;
    out.set(entry.compressed, offset);
    offset += entry.compressed.byteLength;
  }

  // Central directory
  const cdStart = offset;
  for (const entry of entries) {
    view.setUint32(offset, SIG_CENTRAL_DIR_HEADER, true);
    view.setUint16(offset + 4, 20, true); // version made by
    view.setUint16(offset + 6, 20, true); // version needed
    view.setUint16(offset + 8, FLAG_UTF8, true);
    view.setUint16(offset + 10, entry.method, true);
    view.setUint16(offset + 12, 0, true); // mod time
    view.setUint16(offset + 14, 0x5421, true); // mod date
    view.setUint32(offset + 16, entry.crc, true);
    view.setUint32(offset + 20, entry.compressed.byteLength, true);
    view.setUint32(offset + 24, entry.uncompressedSize, true);
    view.setUint16(offset + 28, entry.nameBytes.byteLength, true);
    view.setUint16(offset + 30, 0, true); // extra length
    view.setUint16(offset + 32, 0, true); // comment length
    view.setUint16(offset + 34, 0, true); // disk start
    view.setUint16(offset + 36, 0, true); // internal attrs
    view.setUint32(offset + 38, 0, true); // external attrs
    view.setUint32(offset + 42, entry.localOffset, true);
    offset += 46;
    out.set(entry.nameBytes, offset);
    offset += entry.nameBytes.byteLength;
  }

  // End of central directory
  view.setUint32(offset, SIG_END_OF_CENTRAL_DIR, true);
  view.setUint16(offset + 4, 0, true); // disk num
  view.setUint16(offset + 6, 0, true); // cd start disk
  view.setUint16(offset + 8, entries.length, true);
  view.setUint16(offset + 10, entries.length, true);
  view.setUint32(offset + 12, centralTotalSize, true);
  view.setUint32(offset + 16, cdStart, true);
  view.setUint16(offset + 20, 0, true); // comment length

  return out;
}
