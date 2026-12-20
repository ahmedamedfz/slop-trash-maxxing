import type { StationId } from '../config/stationCatalog';

export type MachineRunStatus =
  | 'LOCKED'
  | 'IDLE'
  | 'PROCESSING'
  | 'OUTPUT_BLOCKED'
  | 'NO_POWER';

export type PortOwnerType = 'machine' | 'staging_pile' | 'offtaker' | 'landfill_zone';

export interface PortBuffer {
  /** Unique port identifier (e.g. 'plastic_washer:in', 'staging_yard_central:both'). */
  portId: string;
  ownerType: PortOwnerType;
  ownerId: string;
  direction: 'in' | 'out' | 'both';
  /** World XZ anchor where player/worker stands to deposit or pick up. */
  anchorX: number;
  anchorZ: number;
  maxKg: number;
  /** Maintained strictly equal to sum(Object.values(stacks)). */
  usedKg: number;
  /** Runtime reservation trackers (reset to 0 on hydrate; used by Phase C worker dispatch). */
  reservedOutKg: number;
  reservedInKg: number;
  /** Optional material filter (empty/undefined = accept any valid station material). */
  allowedMaterialIds?: readonly string[];
  /** Stored material mass in kg (materialId -> kg). */
  stacks: Record<string, number>;
  /** Dirty flag read by RenderSyncBridge in src/scene/ to rebuild instanced props. */
  visualDirty: boolean;
}

export interface PendingOutputStack {
  materialId: string;
  kg: number;
}

export interface MachineInstance {
  stationId: StationId;
  /** 0 = locked, 1..5 = unlocked & active. */
  level: number;
  activeMode?: string;
  status: MachineRunStatus;
  activeRecipeId: string | null;
  progressSec: number;
  totalSec: number;
  inbound: PortBuffer;
  outbound: PortBuffer;
  /** Outputs retained when status === 'OUTPUT_BLOCKED' (zero mass loss). */
  pendingOutputs: PendingOutputStack[];
  /** Deferred credits emitted when pendingOutputs flush or immediately on completion. */
  pendingEnvironmentDelta: number;
  pendingSubsidyRp: number;
  totalProcessedKg: number;
  /** Optional Phase 1 casual fallback: auto-sell outputs directly to Rupiah instead of stacking. */
  autoSellOutput: boolean;
}

export interface StagingPileInstance {
  pileId: string;
  labelId: string;
  labelEn: string;
  buffer: PortBuffer;
}

export interface FacilityEcsWorld {
  machines: Record<StationId, MachineInstance>;
  stagingPiles: Record<string, StagingPileInstance>;
}

/** Compact JSON-safe sparse snapshot for GameState / LocalStorage / Phase 2 sync. */
export interface SerializedMachineState {
  level: number;
  activeMode?: string;
  status?: MachineRunStatus;
  activeRecipeId?: string | null;
  progressSec?: number;
  totalSec?: number;
  inStacks?: Record<string, number>;
  outStacks?: Record<string, number>;
  pendingOutputs?: PendingOutputStack[];
  pendingEnvironmentDelta?: number;
  pendingSubsidyRp?: number;
  totalProcessedKg?: number;
  autoSellOutput?: boolean;
}

export interface SerializedFacilityWorld {
  stations: Partial<Record<StationId, SerializedMachineState>>;
  stagingPiles: Record<string, Record<string, number>>;
}

export interface MassTransferResult {
  movedKg: number;
  srcUsedKg: number;
  dstUsedKg: number;
}
