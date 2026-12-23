import { describe, expect, it } from 'vitest';
import type { IStorageAdapter } from '@tradiya/shared';
import {
  IndexedDBStorage,
  MemoryStorage,
  TRADIYA_OBJECT_STORES,
  createStorage,
} from '../src/index';

function runAdapterContractTests(
  name: string,
  factory: () => IStorageAdapter,
): void {
  describe(name, () => {
    it('performs CRUD operations (set, get, overwrite, delete)', async () => {
      const storage = factory();

      expect(await storage.get('kv', 'missing')).toBeNull();

      await storage.set('kv', 'theme', 'pure-black');
      expect(await storage.get<string>('kv', 'theme')).toBe('pure-black');

      await storage.set('kv', 'theme', 'dark');
      expect(await storage.get<string>('kv', 'theme')).toBe('dark');

      await storage.delete('kv', 'theme');
      expect(await storage.get('kv', 'theme')).toBeNull();
    });

    it('isolates stores and cloned objects cleanly', async () => {
      const storage = factory();

      const payload = { nested: { count: 1 }, tags: ['a', 'b'] };
      await storage.set('workspaces', 'main', payload);

      // Mutating original object after set must not mutate stored copy
      payload.nested.count = 999;
      payload.tags.push('c');

      const fetched = await storage.get<typeof payload>('workspaces', 'main');
      expect(fetched).toEqual({ nested: { count: 1 }, tags: ['a', 'b'] });

      // Mutating fetched object must not mutate stored copy
      if (fetched) {
        fetched.nested.count = 555;
      }
      const fetchedAgain = await storage.get<typeof payload>('workspaces', 'main');
      expect(fetchedAgain?.nested.count).toBe(1);

      // Different store with same key is isolated
      await storage.set('drawings', 'main', { items: [1, 2, 3] });
      expect(await storage.get('drawings', 'main')).toEqual({ items: [1, 2, 3] });
      expect(await storage.get('workspaces', 'main')).toEqual({
        nested: { count: 1 },
        tags: ['a', 'b'],
      });
    });

    it('supports getAll and clear per store', async () => {
      const storage = factory();

      await storage.set('alerts', 'a1', { price: 95000 });
      await storage.set('alerts', 'a2', { price: 98000 });
      await storage.set('scripts', 's1', { title: 'EMA Cross' });

      const allAlerts = await storage.getAll<{ price: number }>('alerts');
      expect(allAlerts).toHaveLength(2);
      expect(allAlerts).toEqual(
        expect.arrayContaining([
          { key: 'a1', value: { price: 95000 } },
          { key: 'a2', value: { price: 98000 } },
        ]),
      );

      await storage.clear('alerts');
      expect(await storage.getAll('alerts')).toEqual([]);
      // Clearing 'alerts' leaves 'scripts' intact
      expect(await storage.getAll('scripts')).toHaveLength(1);
    });
  });
}

runAdapterContractTests('MemoryStorage', () => new MemoryStorage());
runAdapterContractTests('createStorage()', () => createStorage());
runAdapterContractTests('IndexedDBStorage (Node fallback)', () => new IndexedDBStorage());

describe('Storage metadata & factory', () => {
  it('exposes all required Tradiya object stores', () => {
    expect(TRADIYA_OBJECT_STORES).toEqual([
      'kv',
      'bars_cache',
      'drawings',
      'workspaces',
      'scripts',
      'alerts',
      'paper_account',
      'skins',
    ]);
  });

  it('auto-falls back to MemoryStorage when indexedDB is unavailable', async () => {
    const idb = new IndexedDBStorage();
    expect(idb.isUsingFallback()).toBe(true);
    await idb.set('paper_account', 'default', { balance: 100_000 });
    expect(await idb.get<{ balance: number }>('paper_account', 'default')).toEqual({
      balance: 100_000,
    });
  });
});
