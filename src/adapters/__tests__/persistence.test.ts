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
  it('saves, loads, and clears valid SAVE_VERSION = 3 GameState with sparse heightfieldDeltas & facilityWorld', () => {
    const mem = createMemoryStorage();
    const adapter = new LocalStoragePersistenceAdapter(DEFAULT_SAVE_KEY, mem);

    expect(adapter.load()).toBeNull();
    expect(SAVE_VERSION).toBe(3);

    const state = createInitialState();
    state.rupiah = 12_500;
    state.heightfieldDeltas = [[12345, 9985]]; // 99.85 kg (10g precision)
    adapter.save(state);

    const loaded = adapter.load();
    expect(loaded).not.toBeNull();
    expect(loaded?.rupiah).toBe(12_500);
    expect(loaded?.saveVersion).toBe(3);
    expect(loaded?.worldTrash).toEqual([]);
    expect(loaded?.heightfieldDeltas).toEqual([[12345, 9985]]);
    expect(loaded?.facilityWorld).toEqual({ stations: {}, stagingPiles: {} });

    // Verify optional logisticsState round-trips safely under SAVE_VERSION = 3
    state.logisticsState = {
      routes: [
        {
          routeId: 'r_persist',
          label: 'Washer -> Offtaker',
          source: { kind: 'machine_out', stationId: 'plastic_washer' },
          destination: { kind: 'offtaker', buyerId: 'pengepul_besar' },
          materialFilter: ['mat_pet_washed'],
          priority: 1,
          minDispatchKg: 5,
          enabled: true,
        },
      ],
      workers: [{ vehicleTier: 1, x: -480, z: 140, stamina: 95, assignedRouteIdx: 0 }],
    };
    adapter.save(state);
    const reloaded = adapter.load();
    expect(reloaded?.logisticsState?.routes).toHaveLength(1);
    expect(reloaded?.logisticsState?.workers).toHaveLength(1);
    expect(reloaded?.logisticsState?.workers[0].vehicleTier).toBe(1);

    const rawSaved = mem.getItem(DEFAULT_SAVE_KEY) ?? '';
    expect(rawSaved.length).toBeLessThan(4096);

    adapter.clear();
    expect(adapter.load()).toBeNull();
  });

  it('migrates legacy SAVE_VERSION = 1 saves seamlessly through v1 -> v2 -> v3 mapping legacy machines', () => {
    const mem = createMemoryStorage();
    const adapter = new LocalStoragePersistenceAdapter(DEFAULT_SAVE_KEY, mem);

    const base = createInitialState();
    const v1Save = {
      ...base,
      saveVersion: 1,
      rupiah: 45_000,
      totalClearedKg: 120.5,
      player: { ...base.player, x: -455, z: -25 },
      machines: {
        ...base.machines,
        washer: { ...base.machines.washer, level: 2 },
        composter: { ...base.machines.composter, level: 3 },
      },
      facilityWorld: undefined,
    };
    mem.setItem(DEFAULT_SAVE_KEY, JSON.stringify(v1Save));

    const loaded = adapter.load();
    expect(loaded).not.toBeNull();
    expect(loaded?.saveVersion).toBe(3);
    expect(loaded?.rupiah).toBe(45_000);
    expect(loaded?.totalClearedKg).toBe(120.5);
    expect(loaded?.player.x).toBe(-455);
    expect(loaded?.heightfieldDeltas).toEqual([]);
    expect(loaded?.facilityWorld?.stations.plastic_washer?.level).toBe(2);
    expect(loaded?.facilityWorld?.stations.rotary_composter?.level).toBe(3);
  });

  it('migrates SAVE_VERSION = 2 saves seamlessly to v3 preserving heightfieldDeltas & legacy machine levels', () => {
    const mem = createMemoryStorage();
    const adapter = new LocalStoragePersistenceAdapter(DEFAULT_SAVE_KEY, mem);

    const base = createInitialState();
    const v2Save = {
      ...base,
      saveVersion: 2,
      heightfieldDeltas: [[555, 7770]],
      machines: {
        ...base.machines,
        crusher: { ...base.machines.crusher, level: 1 },
        thrift: { ...base.machines.thrift, level: 4 },
        press_rdf: { ...base.machines.press_rdf, level: 2 },
      },
      facilityWorld: undefined,
    };
    mem.setItem(DEFAULT_SAVE_KEY, JSON.stringify(v2Save));

    const loaded = adapter.load();
    expect(loaded).not.toBeNull();
    expect(loaded?.saveVersion).toBe(3);
    expect(loaded?.heightfieldDeltas).toEqual([[555, 7770]]);
    expect(loaded?.facilityWorld?.stations.heavy_crusher?.level).toBe(1);
    expect(loaded?.facilityWorld?.stations.thrift_repair?.level).toBe(4);
    expect(loaded?.facilityWorld?.stations.rdf_thermal_press?.level).toBe(2);
  });

  it('recovers safely from malformed JSON, mismatched saveVersion, and bad heightfieldDeltas', () => {
    const mem = createMemoryStorage();
    const adapter = new LocalStoragePersistenceAdapter(DEFAULT_SAVE_KEY, mem);

    mem.setItem(DEFAULT_SAVE_KEY, '{not-valid-json!!!');
    expect(adapter.load()).toBeNull();

    const stale = { ...createInitialState(), saveVersion: 999 };
    mem.setItem(DEFAULT_SAVE_KEY, JSON.stringify(stale));
    expect(adapter.load()).toBeNull();

    const badDeltas = { ...createInitialState(), saveVersion: 3, heightfieldDeltas: [['bad', 1]] };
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
