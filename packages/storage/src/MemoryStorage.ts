import type { IStorageAdapter } from '@tradiya/shared';

function cloneValue<T>(value: T): T {
  if (value === null || typeof value !== 'object') {
    return value;
  }
  if (typeof structuredClone === 'function') {
    try {
      return structuredClone(value);
    } catch {
      // Fallback for edge cases
    }
  }
  return JSON.parse(JSON.stringify(value)) as T;
}

export class MemoryStorage implements IStorageAdapter {
  private readonly stores = new Map<string, Map<string, unknown>>();

  private getOrCreateStore(store: string): Map<string, unknown> {
    let map = this.stores.get(store);
    if (!map) {
      map = new Map<string, unknown>();
      this.stores.set(store, map);
    }
    return map;
  }

  public async get<T>(store: string, key: string): Promise<T | null> {
    const map = this.stores.get(store);
    if (!map || !map.has(key)) {
      return null;
    }
    return cloneValue(map.get(key) as T);
  }

  public async set<T>(store: string, key: string, value: T): Promise<void> {
    const map = this.getOrCreateStore(store);
    map.set(key, cloneValue(value));
  }

  public async delete(store: string, key: string): Promise<void> {
    const map = this.stores.get(store);
    if (!map) return;
    map.delete(key);
  }

  public async getAll<T>(store: string): Promise<Array<{ key: string; value: T }>> {
    const map = this.stores.get(store);
    if (!map) return [];
    const entries: Array<{ key: string; value: T }> = [];
    for (const [key, value] of map.entries()) {
      entries.push({ key, value: cloneValue(value as T) });
    }
    return entries;
  }

  public async clear(store: string): Promise<void> {
    const map = this.stores.get(store);
    if (!map) return;
    map.clear();
  }
}
