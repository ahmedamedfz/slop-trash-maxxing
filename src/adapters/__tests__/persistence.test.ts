import { describe, expect, it } from 'vitest';
import { createInitialState } from '../../sim/engine';
import { SAVE_VERSION } from '../../sim/types';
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
  it('saves, loads, and clears valid SAVE_VERSION = 2 GameState with sparse heightfieldDeltas', () => {
    const mem = createMemoryStorage();
    const adapter = new LocalStoragePersistenceAdapter(DEFAULT_SAVE_KEY, mem);

    expect(adapter.load()).toBeNull();
    expect(SAVE_VERSION).toBe(2);

    const state = createInitialState();
    state.rupiah = 12_500;
    state.heightfieldDeltas = [[12345, 9985]]; // 99.85 kg (10g precision)
    adapter.save(state);

    const loaded = adapter.load();
    expect(loaded).not.toBeNull();
    expect(loaded?.rupiah).toBe(12_500);
    expect(loaded?.saveVersion).toBe(2);
    expect(loaded?.worldTrash).toEqual([]);
    expect(loaded?.heightfieldDeltas).toEqual([[12345, 9985]]);

    const rawSaved = mem.getItem(DEFAULT_SAVE_KEY) ?? '';
    expect(rawSaved.length).toBeLessThan(4096);

    adapter.clear();
    expect(adapter.load()).toBeNull();
  });

  it('migrates legacy SAVE_VERSION = 1 saves seamlessly to v2 preserving player progress', () => {
    const mem = createMemoryStorage();
    const adapter = new LocalStoragePersistenceAdapter(DEFAULT_SAVE_KEY, mem);

    const v1Save = {
      ...createInitialState(),
      saveVersion: 1,
      rupiah: 45_000,
      totalClearedKg: 120.5,
      player: { ...createInitialState().player, x: -455, z: -25 },
    };
    mem.setItem(DEFAULT_SAVE_KEY, JSON.stringify(v1Save));

    const loaded = adapter.load();
    expect(loaded).not.toBeNull();
    expect(loaded?.saveVersion).toBe(2);
    expect(loaded?.rupiah).toBe(45_000);
    expect(loaded?.totalClearedKg).toBe(120.5);
    expect(loaded?.player.x).toBe(-455);
    expect(loaded?.heightfieldDeltas).toEqual([]);
  });

  it('recovers safely from malformed JSON, mismatched saveVersion, and bad heightfieldDeltas', () => {
    const mem = createMemoryStorage();
    const adapter = new LocalStoragePersistenceAdapter(DEFAULT_SAVE_KEY, mem);

    mem.setItem(DEFAULT_SAVE_KEY, '{not-valid-json!!!');
    expect(adapter.load()).toBeNull();

    const stale = { ...createInitialState(), saveVersion: 999 };
    mem.setItem(DEFAULT_SAVE_KEY, JSON.stringify(stale));
    expect(adapter.load()).toBeNull();

    const badDeltas = { ...createInitialState(), saveVersion: 2, heightfieldDeltas: [['bad', 1]] };
    mem.setItem(DEFAULT_SAVE_KEY, JSON.stringify(badDeltas));
    expect(adapter.load()).toBeNull();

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
