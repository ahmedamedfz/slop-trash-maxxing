import { describe, expect, it } from 'vitest';
import { createInitialState } from '../../sim/engine';
import { NoopGameEventHooks } from '../eventHooks';
import {
  DEFAULT_SAVE_KEY,
  LocalStoragePersistenceAdapter,
  type StorageLike,
} from '../persistence';

function createMemoryStorage(): StorageLike & { store: Map<string, string> } {
  const store = new Map<string, string>();
  return {
    store,
    getItem: (key) => store.get(key) ?? null,
    setItem: (key, value) => {
      store.set(key, value);
    },
    removeItem: (key) => {
      store.delete(key);
    },
  };
}

describe('LocalStoragePersistenceAdapter', () => {
  it('saves, loads, and clears valid GameState', () => {
    const mem = createMemoryStorage();
    const adapter = new LocalStoragePersistenceAdapter(DEFAULT_SAVE_KEY, mem);

    expect(adapter.load()).toBeNull();

    const state = createInitialState();
    state.rupiah = 12_500;
    adapter.save(state);

    const loaded = adapter.load();
    expect(loaded).not.toBeNull();
    expect(loaded?.rupiah).toBe(12_500);
    expect(loaded?.saveVersion).toBe(state.saveVersion);
    expect(loaded?.worldTrash).toEqual([]);

    // Compact save strips worldTrash to keep localStorage payload < 4 KB
    const rawSaved = mem.getItem(DEFAULT_SAVE_KEY) ?? '';
    expect(rawSaved.length).toBeLessThan(4096);

    adapter.clear();
    expect(adapter.load()).toBeNull();
  });

  it('Review Focus 5: recovers safely from malformed JSON and mismatched saveVersion', () => {
    const mem = createMemoryStorage();
    const adapter = new LocalStoragePersistenceAdapter(DEFAULT_SAVE_KEY, mem);

    // Corrupt JSON
    mem.setItem(DEFAULT_SAVE_KEY, '{not-valid-json!!!');
    expect(adapter.load()).toBeNull();

    // Mismatched saveVersion
    const stale = { ...createInitialState(), saveVersion: 999 };
    mem.setItem(DEFAULT_SAVE_KEY, JSON.stringify(stale));
    expect(adapter.load()).toBeNull();

    // Missing required fields
    mem.setItem(DEFAULT_SAVE_KEY, JSON.stringify({ saveVersion: 1, rupiah: 'bad' }));
    expect(adapter.load()).toBeNull();
  });

  it('handles storage quota exceptions gracefully without throwing', () => {
    const throwingStorage: StorageLike = {
      getItem: () => {
        throw new Error('SecurityError');
      },
      setItem: () => {
        throw new Error('QuotaExceededError');
      },
      removeItem: () => {
        throw new Error('SecurityError');
      },
    };
    const adapter = new LocalStoragePersistenceAdapter(DEFAULT_SAVE_KEY, throwingStorage);
    expect(() => adapter.save(createInitialState())).not.toThrow();
    expect(adapter.load()).toBeNull();
    expect(() => adapter.clear()).not.toThrow();
  });

  it('NoopGameEventHooks executes without error', () => {
    const hooks = new NoopGameEventHooks();
    const state = createInitialState();
    expect(() => hooks.onSimEvents([], state)).not.toThrow();
    expect(() => hooks.onActionBatchReady([])).not.toThrow();
  });
});
