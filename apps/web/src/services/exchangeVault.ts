import type { ExchangeAccountProfile } from '@tradiya/shared';
import {
  base64ToBytes,
  bytesToBase64,
  decryptVaultPayload,
  encryptVaultPayload,
  generateVaultKeyBytes,
} from '@tradiya/exchange-trading';
import { storage } from '../stores/workspaceStore';

const VAULT_DATA_KEY = 'exchange_accounts_vault_v1';
const VAULT_KEY_STORAGE = 'exchange_vault_key_v1';

async function getOrCreateVaultKey(): Promise<Uint8Array> {
  const existing = await storage.get<string>('kv', VAULT_KEY_STORAGE);
  if (typeof existing === 'string' && existing.length > 0) {
    const bytes = base64ToBytes(existing);
    if (bytes.byteLength === 32) return bytes;
  }
  const fresh = generateVaultKeyBytes();
  await storage.set('kv', VAULT_KEY_STORAGE, bytesToBase64(fresh));
  return fresh;
}

export async function loadExchangeAccounts(): Promise<ExchangeAccountProfile[]> {
  try {
    const encoded = await storage.get<string>('kv', VAULT_DATA_KEY);
    if (typeof encoded !== 'string' || !encoded.trim()) return [];
    const key = await getOrCreateVaultKey();
    const raw = await decryptVaultPayload(encoded, key);
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item): item is ExchangeAccountProfile =>
        Boolean(
          item &&
            typeof item === 'object' &&
            typeof item.id === 'string' &&
            typeof item.exchange === 'string' &&
            item.credentials &&
            typeof item.credentials.apiKey === 'string' &&
            typeof item.credentials.apiSecret === 'string',
        ),
    );
  } catch {
    return [];
  }
}

export async function saveExchangeAccounts(
  accounts: ExchangeAccountProfile[],
): Promise<void> {
  const persistent = accounts.filter((a) => !a.sessionOnly);
  if (persistent.length === 0) {
    await storage.delete('kv', VAULT_DATA_KEY);
    return;
  }
  const key = await getOrCreateVaultKey();
  const encrypted = await encryptVaultPayload(JSON.stringify(persistent), key);
  await storage.set('kv', VAULT_DATA_KEY, encrypted);
}
