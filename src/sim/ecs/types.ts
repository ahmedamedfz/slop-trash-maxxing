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

export type OfftakerBuyerId =
  | 'lapak_loak'
  | 'pengepul_besar'
  | 'pabrik_offtaker'
  | 'pemda_b3';

export type PortRef =
  | { kind: 'landfill_zone'; zoneIdx: number; targetItemIds: readonly string[] }
  | { kind: 'machine_out'; stationId: StationId }
  | { kind: 'machine_in'; stationId: StationId }
  | { kind: 'staging_pile'; pileId: string }
  | { kind: 'offtaker'; buyerId: OfftakerBuyerId };

export interface LogisticsRoute {
  routeId: string;
  label: string;
  source: PortRef;
  destination: PortRef;
  /** Empty = haul any valid material; non-empty = specific whitelist. */
  materialFilter: readonly string[];
  /** 1 (highest) .. 5 (lowest) for Flexible Pool selection & tie-breaking. */
  priority: 1 | 2 | 3 | 4 | 5;
  /** Minimum kg available at source before dispatching a worker. */
  minDispatchKg: number;
  enabled: boolean;
}

export const WorkerStateCode = {
  IDLE: 0,
  MOVE_TO_SOURCE: 1,
  LOADING: 2,
  MOVE_TO_DEST: 3,
  UNLOADING: 4,
  RESTING: 5,
  SLACKING_WARUNG: 6,
  CART_FLAT_TIRE: 7,
  HAZMAT_REFUSAL: 8,
} as const;
export type WorkerStateCode = (typeof WorkerStateCode)[keyof typeof WorkerStateCode];

export const WorkerVehicleTier = {
  FOOT: 0,        // 15 kg, 4.5 m/s
  HANDCART: 1,    // 60 kg, 5.5 m/s
  PALLET_JACK: 2, // 150 kg, 6.0 m/s
  MOTOR_CART: 3,  // 350 kg, 9.5 m/s
  PICKUP_MINI: 4, // 600 kg, 13.5 m/s
} as const;
export type WorkerVehicleTier = (typeof WorkerVehicleTier)[keyof typeof WorkerVehicleTier];

export const WorkerStatusReason = {
  NONE: 0,
  WAITING_DEST_FULL: 1,
  WAITING_SOURCE_EMPTY: 2,
  NO_HAZMAT_PPE: 3,
  RESTING: 4,
  SLACKING: 5,
  FLAT_TIRE: 6,
} as const;
export type WorkerStatusReason = (typeof WorkerStatusReason)[keyof typeof WorkerStatusReason];

export interface WorkerVehicleSpec {
  carryMaxKg: number;
  speedMps: number;
}

export const WORKER_VEHICLE_SPECS: Readonly<Record<WorkerVehicleTier, WorkerVehicleSpec>> = {
  [WorkerVehicleTier.FOOT]: { carryMaxKg: 15, speedMps: 4.5 },
  [WorkerVehicleTier.HANDCART]: { carryMaxKg: 60, speedMps: 5.5 },
  [WorkerVehicleTier.PALLET_JACK]: { carryMaxKg: 150, speedMps: 6.0 },
  [WorkerVehicleTier.MOTOR_CART]: { carryMaxKg: 350, speedMps: 9.5 },
  [WorkerVehicleTier.PICKUP_MINI]: { carryMaxKg: 600, speedMps: 13.5 },
};

/**
 * Struct-of-Arrays (SoA) worker pool storage — zero GC allocation per tick.
 * 256 workers occupy < 24 KB of contiguous TypedArrays.
 */
export interface WorkerSoAStore {
  capacity: number;
  count: number;
  alive: Uint8Array;
  state: Uint8Array;               // WorkerStateCode
  vehicleTier: Uint8Array;         // WorkerVehicleTier
  x: Float32Array;
  z: Float32Array;
  facingYaw: Float32Array;
  speed: Float32Array;
  stamina: Float32Array;
  actionTimerSec: Float32Array;
  carryMaterialIdx: Int16Array;    // -1 if empty, else index into MATERIAL_LIST
  carryKg: Float32Array;
  carryMaxKg: Float32Array;
  assignedRouteIdx: Int16Array;    // -1 if Flexible Pool
  activeRouteIdx: Int16Array;      // Route currently being executed (-1 if none)
  reservedQtyKg: Float32Array;     // Quantity reserved at source & dest for this trip
  reservedMaterialIdx: Int16Array; // Material reserved for this trip (-1 if none)
  reroutedToStaging: Uint8Array;   // 1 if mid-transit rerouted to staging_yard_central
  curNode: Int16Array;
  destNode: Int16Array;
  targetX: Float32Array;
  targetZ: Float32Array;
  /** Remaining Peluit Mandor (+25% speed) buff duration in seconds. */
  whistleBuffSec: Float32Array;
  /** Phase M1.4: Individual worker PPE level (0=Base, 1=Gloves+Boots, 2=Respirator, 3=Hazmat, 4=Pro). */
  ppeLevel: Uint8Array;
  /** Phase M1.1: Clear queue/wait reason code for UI & 3D interaction card. */
  statusReason: Uint8Array;
  /** Dirty bitmask for RenderSyncBridge (only update moved InstancedMesh entries). */
  dirtyMask: Uint8Array;
}

export interface SerializedWorkerSnapshot {
  vehicleTier: WorkerVehicleTier;
  x: number;
  z: number;
  stamina: number;
  assignedRouteIdx: number;
  ppeLevel?: number;
}

export interface SerializedLogisticsState {
  routes: LogisticsRoute[];
  workers: SerializedWorkerSnapshot[];
  /** Phase G2: Whether Worker PPE (APD Pekerja) is unlocked to allow Group E B3 hauling. */
  workerPpeUnlocked?: boolean;
  /** Phase G2: Remaining cooldown on Peluit Mandor ([V]) in seconds. */
  whistleCooldownSec?: number;
}
