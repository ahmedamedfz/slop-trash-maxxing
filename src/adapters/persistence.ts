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

function isValidGameState(value: unknown): value is GameState {
  if (!value || typeof value !== 'object') return false;
  const candidate = value as Record<string, unknown>;

  if (candidate.saveVersion !== SAVE_VERSION) return false;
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
      if (!isValidGameState(parsed)) {
        return null;
      }
      return parsed;
    } catch {
      return null;
    }
  }

  save(state: GameState): void {
    if (!this.storage) return;
    try {
      const compactState: GameState = {
        ...state,
        worldTrash: [],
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
