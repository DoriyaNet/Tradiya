import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '..');
const SKINS_SRC_DIR = path.join(ROOT, 'skins');
const SKINS_OUT_DIR = path.join(ROOT, 'apps', 'web', 'public', 'skins');

const IGNORED_NAMES = new Set(['.DS_Store', 'Thumbs.db', 'desktop.ini']);

// Standard IEEE 802.3 CRC-32 table
const CRC_TABLE = new Uint32Array(256);
for (let i = 0; i < 256; i += 1) {
  let c = i;
  for (let j = 0; j < 8; j += 1) {
    c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  }
  CRC_TABLE[i] = c >>> 0;
}

function crc32(buf) {
  let crc = 0xffffffff;
  for (let i = 0; i < buf.length; i += 1) {
    crc = CRC_TABLE[(crc ^ buf[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function collectFiles(dir, prefix = '', out = []) {
  const entries = fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name));
  for (const entry of entries) {
    if (IGNORED_NAMES.has(entry.name)) continue;
    const full = path.join(dir, entry.name);
    const rel = prefix ? `${prefix}/${entry.name}` : entry.name;
    if (entry.isDirectory()) {
      collectFiles(full, rel, out);
    } else if (entry.isFile()) {
      out.push({ full, rel });
    }
  }
  return out;
}

/**
 * Create a standard ZIP archive matching packages/skin-engine/src/zip.ts expectations.
 * Uses DEFLATE when it shrinks the entry (otherwise STORE).
 */
function buildZip(files) {
  const localParts = [];
  const centralParts = [];
  let offset = 0;

  for (const { full, rel } of files) {
    const raw = fs.readFileSync(full);
    const nameBytes = Buffer.from(rel.replace(/\\/g, '/'), 'utf8');
    const crc = crc32(raw);

    let method = 0; // STORE
    let payload = raw;
    if (raw.length > 64) {
      const deflated = zlib.deflateRawSync(raw, { level: 9 });
      if (deflated.length < raw.length) {
        method = 8; // DEFLATE
        payload = deflated;
      }
    }

    // Local file header (30 bytes + name)
    const local = Buffer.alloc(30 + nameBytes.length);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4); // version needed
    local.writeUInt16LE(0x0800, 6); // UTF-8 filename flag
    local.writeUInt16LE(method, 8);
    local.writeUInt16LE(0, 10); // mod time
    local.writeUInt16LE(0x5421, 12); // mod date
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(payload.length, 18);
    local.writeUInt32LE(raw.length, 22);
    local.writeUInt16LE(nameBytes.length, 26);
    local.writeUInt16LE(0, 28); // extra len
    nameBytes.copy(local, 30);

    localParts.push(local, payload);

    // Central directory header (46 bytes + name)
    const central = Buffer.alloc(46 + nameBytes.length);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4); // version made by
    central.writeUInt16LE(20, 6); // version needed
    central.writeUInt16LE(0x0800, 8); // UTF-8 flag
    central.writeUInt16LE(method, 10);
    central.writeUInt16LE(0, 12);
    central.writeUInt16LE(0x5421, 14);
    central.writeUInt32LE(crc, 16);
    central.writeUInt32LE(payload.length, 20);
    central.writeUInt32LE(raw.length, 24);
    central.writeUInt16LE(nameBytes.length, 28);
    central.writeUInt16LE(0, 30); // extra len
    central.writeUInt16LE(0, 32); // comment len
    central.writeUInt16LE(0, 34); // disk start
    central.writeUInt16LE(0, 36); // internal attrs
    central.writeUInt32LE(0, 38); // external attrs
    central.writeUInt32LE(offset, 42);
    nameBytes.copy(central, 46);

    centralParts.push(central);
    offset += local.length + payload.length;
  }

  const centralDir = Buffer.concat(centralParts);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(0, 4);
  eocd.writeUInt16LE(0, 6);
  eocd.writeUInt16LE(files.length, 8);
  eocd.writeUInt16LE(files.length, 10);
  eocd.writeUInt32LE(centralDir.length, 12);
  eocd.writeUInt32LE(offset, 16);
  eocd.writeUInt16LE(0, 20);

  return Buffer.concat([...localParts, centralDir, eocd]);
}

function main() {
  if (!fs.existsSync(SKINS_SRC_DIR)) {
    console.log('[pack-skins] No skins/ directory found; skipping.');
    return;
  }

  fs.mkdirSync(SKINS_OUT_DIR, { recursive: true });
  const entries = fs.readdirSync(SKINS_SRC_DIR, { withFileTypes: true }).filter((e) => e.isDirectory());

  let packedCount = 0;
  for (const dirEntry of entries) {
    const skinDir = path.join(SKINS_SRC_DIR, dirEntry.name);
    if (!fs.existsSync(path.join(skinDir, 'skin.ini'))) {
      continue;
    }
    const files = collectFiles(skinDir);
    const zipBytes = buildZip(files);
    const outPath = path.join(SKINS_OUT_DIR, `${dirEntry.name}.tskin`);
    fs.writeFileSync(outPath, zipBytes);
    const sizeKb = (zipBytes.length / 1024).toFixed(1);
    const sizeMb = (zipBytes.length / (1024 * 1024)).toFixed(2);
    console.log(`[pack-skins] ${dirEntry.name}.tskin <- ${files.length} files (${sizeKb} KB / ${sizeMb} MB)`);
    packedCount += 1;
  }

  if (packedCount === 0) {
    console.log('[pack-skins] No skin folders containing skin.ini were found.');
  }
}

main();
