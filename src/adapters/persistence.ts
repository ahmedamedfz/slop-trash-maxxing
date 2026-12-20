import { SAVE_VERSION, type GameState } from '../sim/types';

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export interface PersistenceAdapter {
  load(): GameState | null;
  save(state: GameState): void;
  clear(): void;
}

export const DEFAULT_SAVE_KEY = 'bantar_gebang_tycoon_save_v1';

function isValidCoreShape(candidate: Record<string, unknown>): boolean {
  if (typeof candidate.rupiah !== 'number' || !Number.isFinite(candidate.rupiah)) return false;
  if (typeof candidate.totalEarnedRp !== 'number' || !Number.isFinite(candidate.totalEarnedRp)) {
    return false;
  }
  if (typeof candidate.totalClearedKg !== 'number' || !Number.isFinite(candidate.totalClearedKg)) {
    return false;
  }
  if (
    typeof candidate.mountainRemainingKg !== 'number' ||
    !Number.isFinite(candidate.mountainRemainingKg)
  ) {
    return false;
  }
  if (!candidate.player || typeof candidate.player !== 'object') return false;
  if (!candidate.bags || typeof candidate.bags !== 'object') return false;
  if (!candidate.tools || typeof candidate.tools !== 'object') return false;
  if (!candidate.inventory || typeof candidate.inventory !== 'object') return false;
  if (!candidate.machines || typeof candidate.machines !== 'object') return false;
  if (!candidate.truck || typeof candidate.truck !== 'object') return false;
  if (!Array.isArray(candidate.worldTrash)) return false;

  return true;
}

function isValidSparseDeltas(value: unknown): value is Array<[number, number]> {
  if (value === undefined) return true;
  if (!Array.isArray(value)) return false;
  for (let i = 0; i < value.length; i++) {
    const entry = value[i];
    if (
      !Array.isArray(entry) ||
      entry.length !== 2 ||
      typeof entry[0] !== 'number' ||
      typeof entry[1] !== 'number' ||
      !Number.isFinite(entry[0]) ||
      !Number.isFinite(entry[1])
    ) {
      return false;
    }
  }
  return true;
}

/**
 * Migrates a legacy SAVE_VERSION = 1 save into SAVE_VERSION = 2 without losing player progress.
 * Initializes `heightfieldDeltas` to an empty array (baseline 5-zone heightfield).
 */
export function migrateSaveV1ToV2(v1: Record<string, unknown>): GameState | null {
  if (v1.saveVersion !== 1 || !isValidCoreShape(v1)) {
    return null;
  }
  return {
    ...(v1 as unknown as GameState),
    saveVersion: SAVE_VERSION,
    worldTrash: [],
    heightfieldDeltas: [],
  };
}

function parseAndMigrateGameState(value: unknown): GameState | null {
  if (!value || typeof value !== 'object') return null;
  const candidate = value as Record<string, unknown>;

  if (candidate.saveVersion === 1) {
    return migrateSaveV1ToV2(candidate);
  }
  if (candidate.saveVersion === SAVE_VERSION) {
    if (!isValidCoreShape(candidate) || !isValidSparseDeltas(candidate.heightfieldDeltas)) {
      return null;
    }
    const state = candidate as unknown as GameState;
    return {
      ...state,
      heightfieldDeltas: state.heightfieldDeltas ?? [],
    };
  }
  return null;
}

export class LocalStoragePersistenceAdapter implements PersistenceAdapter {
  private readonly storageKey: string;
  private readonly storage: StorageLike | undefined;

  constructor(storageKey: string = DEFAULT_SAVE_KEY, storage?: StorageLike) {
    this.storageKey = storageKey;
    this.storage =
      storage ??
      (typeof globalThis !== 'undefined' && 'localStorage' in globalThis
        ? globalThis.localStorage
        : undefined);
  }

  load(): GameState | null {
    if (!this.storage) return null;
    try {
      const raw = this.storage.getItem(this.storageKey);
      if (!raw) return null;
      const parsed: unknown = JSON.parse(raw);
      return parseAndMigrateGameState(parsed);
    } catch {
      return null;
    }
  }

  save(state: GameState): void {
    if (!this.storage) return;
    try {
      const compactState: GameState = {
        ...state,
        saveVersion: SAVE_VERSION,
        worldTrash: [],
        heightfieldDeltas: state.heightfieldDeltas ?? [],
      };
      this.storage.setItem(this.storageKey, JSON.stringify(compactState));
    } catch {
      // Ignore storage quota or private-mode errors gracefully
    }
  }

  clear(): void {
    if (!this.storage) return;
    try {
      this.storage.removeItem(this.storageKey);
    } catch {
      // Ignore storage errors gracefully
    }
  }
}
