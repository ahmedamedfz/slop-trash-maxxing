import type { GameState } from './types';

export interface OfflineProgressResult {
  earnedRp: number;
  clearedKg: number;
  cappedSec: number;
}

const MAX_OFFLINE_SEC = 4 * 3600; // 4 hours cap for Phase 2 idle calculations

/**
 * Pure Phase 2-ready offline progress stub.
 * Phase 1 returns 0 earnedRp / 0 clearedKg while enforcing the 4-hour cap.
 */
export function calculateOfflineProgress(
  _state: GameState,
  elapsedSec: number,
): OfflineProgressResult {
  const cappedSec = Math.max(0, Math.min(elapsedSec, MAX_OFFLINE_SEC));
  return {
    earnedRp: 0,
    clearedKg: 0,
    cappedSec,
  };
}
