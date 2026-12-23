import type { IStorageAdapter } from '@tradiya/shared';
import { MemoryStorage } from './MemoryStorage';

export const TRADIYA_DB_NAME = 'tradiya_db';
export const TRADIYA_DB_VERSION = 2;

export const TRADIYA_OBJECT_STORES = [
  'kv',
  'bars_cache',
  'drawings',
  'workspaces',
  'scripts',
  'alerts',
  'paper_account',
  'skins',
] as const;

export type TradiyaObjectStore = (typeof TRADIYA_OBJECT_STORES)[number];

export interface IndexedDBStorageOptions {
  dbName?: string;
  version?: number;
  stores?: readonly string[];
}

export function isIndexedDBAvailable(): boolean {
  try {
    return typeof globalThis.indexedDB !== 'undefined' && globalThis.indexedDB !== null;
  } catch {
    return false;
  }
}

export class IndexedDBStorage implements IStorageAdapter {
  private readonly dbName: string;
  private readonly version: number;
  private readonly stores: readonly string[];
  private readonly fallback = new MemoryStorage();

  private db: IDBDatabase | null = null;
  private openPromise: Promise<IDBDatabase | null> | null = null;
  private usingFallback = false;

  constructor(options: IndexedDBStorageOptions = {}) {
    this.dbName = options.dbName ?? TRADIYA_DB_NAME;
    this.version = options.version ?? TRADIYA_DB_VERSION;
    this.stores = options.stores ?? TRADIYA_OBJECT_STORES;

    if (!isIndexedDBAvailable()) {
      this.usingFallback = true;
    }
  }

  public isUsingFallback(): boolean {
    return this.usingFallback;
  }

  public close(): void {
    if (this.db) {
      this.db.close();
      this.db = null;
    }
    this.openPromise = null;
  }

  public async get<T>(store: string, key: string): Promise<T | null> {
    const db = await this.ensureDb(store);
    if (!db) {
      return this.fallback.get<T>(store, key);
    }

    return new Promise<T | null>((resolve, reject) => {
      try {
        const tx = db.transaction(store, 'readonly');
        const objStore = tx.objectStore(store);
        const req = objStore.get(key);
        req.onsuccess = () => {
          resolve(req.result === undefined ? null : (req.result as T));
        };
        req.onerror = () => {
          reject(req.error ?? new Error(`IndexedDB get failed on ${store}/${key}`));
        };
      } catch (err) {
        reject(err);
      }
    });
  }

  public async set<T>(store: string, key: string, value: T): Promise<void> {
    const db = await this.ensureDb(store);
    if (!db) {
      return this.fallback.set<T>(store, key, value);
    }

    return new Promise<void>((resolve, reject) => {
      try {
        const tx = db.transaction(store, 'readwrite');
        const objStore = tx.objectStore(store);
        const req = objStore.put(value, key);
        req.onerror = () => {
          reject(req.error ?? new Error(`IndexedDB set failed on ${store}/${key}`));
        };
        tx.oncomplete = () => resolve();
        tx.onerror = () => {
          reject(tx.error ?? new Error(`IndexedDB transaction failed on ${store}`));
        };
      } catch (err) {
        reject(err);
      }
    });
  }

  public async delete(store: string, key: string): Promise<void> {
    const db = await this.ensureDb(store);
    if (!db) {
      return this.fallback.delete(store, key);
    }

    return new Promise<void>((resolve, reject) => {
      try {
        const tx = db.transaction(store, 'readwrite');
        const objStore = tx.objectStore(store);
        const req = objStore.delete(key);
        req.onerror = () => {
          reject(req.error ?? new Error(`IndexedDB delete failed on ${store}/${key}`));
        };
        tx.oncomplete = () => resolve();
        tx.onerror = () => {
          reject(tx.error ?? new Error(`IndexedDB transaction failed on ${store}`));
        };
      } catch (err) {
        reject(err);
      }
    });
  }

  public async getAll<T>(store: string): Promise<Array<{ key: string; value: T }>> {
    const db = await this.ensureDb(store);
    if (!db) {
      return this.fallback.getAll<T>(store);
    }

    return new Promise<Array<{ key: string; value: T }>>((resolve, reject) => {
      try {
        const tx = db.transaction(store, 'readonly');
        const objStore = tx.objectStore(store);
        const results: Array<{ key: string; value: T }> = [];
        const req = objStore.openCursor();

        req.onsuccess = () => {
          const cursor = req.result;
          if (cursor) {
            results.push({
              key: String(cursor.key),
              value: cursor.value as T,
            });
            cursor.continue();
          } else {
            resolve(results);
          }
        };
        req.onerror = () => {
          reject(req.error ?? new Error(`IndexedDB getAll failed on ${store}`));
        };
      } catch (err) {
        reject(err);
      }
    });
  }

  public async clear(store: string): Promise<void> {
    const db = await this.ensureDb(store);
    if (!db) {
      return this.fallback.clear(store);
    }

    return new Promise<void>((resolve, reject) => {
      try {
        const tx = db.transaction(store, 'readwrite');
        const objStore = tx.objectStore(store);
        const req = objStore.clear();
        req.onerror = () => {
          reject(req.error ?? new Error(`IndexedDB clear failed on ${store}`));
        };
        tx.oncomplete = () => resolve();
        tx.onerror = () => {
          reject(tx.error ?? new Error(`IndexedDB transaction failed on ${store}`));
        };
      } catch (err) {
        reject(err);
      }
    });
  }

  private async ensureDb(storeName: string): Promise<IDBDatabase | null> {
    if (this.usingFallback || !isIndexedDBAvailable()) {
      this.usingFallback = true;
      return null;
    }

    const db = await this.openDatabase();
    if (!db) {
      return null;
    }

    if (!db.objectStoreNames.contains(storeName)) {
      // Unregistered ad-hoc store falls back safely to in-memory map
      return null;
    }

    return db;
  }

  private openDatabase(): Promise<IDBDatabase | null> {
    if (this.db) {
      return Promise.resolve(this.db);
    }
    if (this.openPromise) {
      return this.openPromise;
    }

    this.openPromise = new Promise<IDBDatabase | null>((resolve) => {
      try {
        const request = globalThis.indexedDB.open(this.dbName, this.version);

        request.onupgradeneeded = () => {
          const db = request.result;
          for (const storeName of this.stores) {
            if (!db.objectStoreNames.contains(storeName)) {
              db.createObjectStore(storeName);
            }
          }
        };

        request.onsuccess = () => {
          const db = request.result;
          db.onversionchange = () => {
            db.close();
            this.db = null;
            this.openPromise = null;
          };
          this.db = db;
          resolve(db);
        };

        request.onerror = () => {
          this.usingFallback = true;
          this.openPromise = null;
          resolve(null);
        };

        request.onblocked = () => {
          this.usingFallback = true;
          this.openPromise = null;
          resolve(null);
        };
      } catch {
        this.usingFallback = true;
        this.openPromise = null;
        resolve(null);
      }
    });

    return this.openPromise;
  }
}
