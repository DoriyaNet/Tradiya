import type { IStorageAdapter } from '@tradiya/shared';
import {
  IndexedDBStorage,
  isIndexedDBAvailable,
  type IndexedDBStorageOptions,
} from './IndexedDBStorage';
import { MemoryStorage } from './MemoryStorage';

export {
  IndexedDBStorage,
  TRADIYA_DB_NAME,
  TRADIYA_DB_VERSION,
  TRADIYA_OBJECT_STORES,
  isIndexedDBAvailable,
  type IndexedDBStorageOptions,
  type TradiyaObjectStore,
} from './IndexedDBStorage';
export { MemoryStorage } from './MemoryStorage';

export interface CreateStorageOptions extends IndexedDBStorageOptions {
  preferMemory?: boolean;
}

export function createStorage(options: CreateStorageOptions = {}): IStorageAdapter {
  if (options.preferMemory || !isIndexedDBAvailable()) {
    return new MemoryStorage();
  }
  return new IndexedDBStorage(options);
}
