const textEncoder = new TextEncoder();
const textDecoder = new TextDecoder();

function getSubtle(): SubtleCrypto {
  const subtle = globalThis.crypto?.subtle;
  if (!subtle) {
    throw new Error('Web Crypto API (crypto.subtle) is not available in this runtime.');
  }
  return subtle;
}

export function bytesToHex(bytes: Uint8Array): string {
  let out = '';
  for (let i = 0; i < bytes.length; i++) {
    out += bytes[i].toString(16).padStart(2, '0');
  }
  return out;
}

export function bytesToBase64(bytes: Uint8Array): string {
  if (typeof Buffer !== 'undefined') {
    return Buffer.from(bytes).toString('base64');
  }
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

export function base64ToBytes(b64: string): Uint8Array {
  if (typeof Buffer !== 'undefined') {
    const buf = Buffer.from(b64, 'base64');
    return new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength);
  }
  const binary = atob(b64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

async function hmacRaw(
  algorithm: 'SHA-256' | 'SHA-512',
  secret: string,
  message: string,
): Promise<Uint8Array> {
  const subtle = getSubtle();
  const key = await subtle.importKey(
    'raw',
    textEncoder.encode(secret),
    { name: 'HMAC', hash: algorithm },
    false,
    ['sign'],
  );
  const sig = await subtle.sign('HMAC', key, textEncoder.encode(message));
  return new Uint8Array(sig);
}

export async function hmacSha256Hex(secret: string, message: string): Promise<string> {
  return bytesToHex(await hmacRaw('SHA-256', secret, message));
}

export async function hmacSha256Base64(secret: string, message: string): Promise<string> {
  return bytesToBase64(await hmacRaw('SHA-256', secret, message));
}

export async function hmacSha512Hex(secret: string, message: string): Promise<string> {
  return bytesToHex(await hmacRaw('SHA-512', secret, message));
}

export async function sha512Hex(message: string): Promise<string> {
  const subtle = getSubtle();
  const digest = await subtle.digest('SHA-512', textEncoder.encode(message));
  return bytesToHex(new Uint8Array(digest));
}

export function maskApiKey(key: string): string {
  const trimmed = key.trim();
  if (!trimmed) return '';
  if (trimmed.length < 10) {
    if (trimmed.length <= 4) return '•'.repeat(trimmed.length);
    return `${trimmed.slice(0, 2)}${'•'.repeat(trimmed.length - 4)}${trimmed.slice(-2)}`;
  }
  return `${trimmed.slice(0, 4)}••••${trimmed.slice(-4)}`;
}

export function generateVaultKeyBytes(): Uint8Array {
  const key = new Uint8Array(32);
  if (!globalThis.crypto?.getRandomValues) {
    throw new Error('crypto.getRandomValues is not available.');
  }
  globalThis.crypto.getRandomValues(key);
  return key;
}

function toArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  return copy.buffer;
}

export async function encryptVaultPayload(
  plaintext: string,
  keyBytes: Uint8Array,
): Promise<string> {
  if (keyBytes.byteLength !== 32) {
    throw new Error('Vault key must be exactly 32 bytes for AES-256-GCM.');
  }
  const subtle = getSubtle();
  const iv = new Uint8Array(12);
  globalThis.crypto.getRandomValues(iv);
  const cryptoKey = await subtle.importKey(
    'raw',
    toArrayBuffer(keyBytes),
    { name: 'AES-GCM' },
    false,
    ['encrypt'],
  );
  const cipher = await subtle.encrypt(
    { name: 'AES-GCM', iv: toArrayBuffer(iv) },
    cryptoKey,
    textEncoder.encode(plaintext),
  );
  return `v1:${bytesToBase64(iv)}:${bytesToBase64(new Uint8Array(cipher))}`;
}

export async function decryptVaultPayload(
  encoded: string,
  keyBytes: Uint8Array,
): Promise<string> {
  if (keyBytes.byteLength !== 32) {
    throw new Error('Vault key must be exactly 32 bytes for AES-256-GCM.');
  }
  const parts = encoded.split(':');
  if (parts.length !== 3 || parts[0] !== 'v1') {
    throw new Error('Invalid encrypted vault payload format.');
  }
  const iv = base64ToBytes(parts[1]);
  const cipher = base64ToBytes(parts[2]);
  const subtle = getSubtle();
  const cryptoKey = await subtle.importKey(
    'raw',
    toArrayBuffer(keyBytes),
    { name: 'AES-GCM' },
    false,
    ['decrypt'],
  );
  const plainBuf = await subtle.decrypt(
    { name: 'AES-GCM', iv: toArrayBuffer(iv) },
    cryptoKey,
    toArrayBuffer(cipher),
  );
  return textDecoder.decode(plainBuf);
}
