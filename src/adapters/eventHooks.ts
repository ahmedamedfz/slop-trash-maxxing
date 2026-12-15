import type { ActionBatchEntry, GameState, SimEvent } from '../sim/types';

/**
 * Phase 2 seam for GlobalEvents & Community ImpactCounter syncing.
 */
export interface GameEventHooks {
  onSimEvents(events: readonly SimEvent[], state: GameState): void;
  onActionBatchReady?(entries: readonly ActionBatchEntry[]): void;
}

export class NoopGameEventHooks implements GameEventHooks {
  onSimEvents(_events: readonly SimEvent[], _state: GameState): void {
    // Phase 1 no-op
  }

  onActionBatchReady(_entries: readonly ActionBatchEntry[]): void {
    // Phase 1 no-op
  }
}
