import { MATERIAL_BY_ID } from '../config/materialCatalog';
import { RECIPES_BY_STATION_ID } from '../config/recipeCatalog';
import {
  STATION_BY_ID,
  STATION_CATALOG,
  getStationInMaxKg,
  getStationOutMaxKg,
  getStationPortWorldPos,
  type StationId,
} from '../config/stationCatalog';
import type {
  FacilityEcsWorld,
  MachineInstance,
  MassTransferResult,
  PortBuffer,
  SerializedFacilityWorld,
  SerializedMachineState,
  StagingPileInstance,
} from './types';

const MASS_EPSILON = 1e-6;
export const CENTRAL_STAGING_PILE_ID = 'staging_yard_central';
export const CENTRAL_STAGING_MAX_KG = 2_000;

function sanitizeKg(kg: number): number {
  if (!Number.isFinite(kg) || kg <= 0) return 0;
  return kg;
}

/** Recomputes `port.usedKg` from `port.stacks`, stripping zero/negative/NaN entries. */
export function recomputePortUsedKg(port: PortBuffer): number {
  let total = 0;
  for (const key of Object.keys(port.stacks)) {
    const val = port.stacks[key];
    if (!Number.isFinite(val) || val <= MASS_EPSILON) {
      delete port.stacks[key];
    } else {
      total += val;
    }
  }
  port.usedKg = total;
  return total;
}

/** Returns remaining free capacity (kg) in `port`. */
export function getPortFreeKg(port: PortBuffer): number {
  return Math.max(0, port.maxKg - port.usedKg);
}

/**
 * Atomically adds up to `reqKg` of `materialId` into `port`.
 * Respects `port.maxKg` and `port.allowedMaterialIds` (if non-empty).
 * Returns the exact kg actually added.
 */
export function addMassToPort(
  port: PortBuffer,
  materialId: string,
  reqKg: number,
): number {
  const safeReq = sanitizeKg(reqKg);
  if (safeReq <= MASS_EPSILON) return 0;
  if (!MATERIAL_BY_ID[materialId]) return 0;
  if (
    port.allowedMaterialIds &&
    port.allowedMaterialIds.length > 0 &&
    !port.allowedMaterialIds.includes(materialId)
  ) {
    return 0;
  }

  const freeKg = getPortFreeKg(port);
  const actualKg = Math.min(safeReq, freeKg);
  if (actualKg <= MASS_EPSILON) return 0;

  port.stacks[materialId] = (port.stacks[materialId] ?? 0) + actualKg;
  recomputePortUsedKg(port);
  port.visualDirty = true;
  return actualKg;
}

/**
 * Atomically removes up to `reqKg` of `materialId` from `port`.
 * Never produces negative or NaN values. Returns exact kg removed.
 */
export function removeMassFromPort(
  port: PortBuffer,
  materialId: string,
  reqKg: number,
): number {
  const safeReq = sanitizeKg(reqKg);
  if (safeReq <= MASS_EPSILON) return 0;

  const available = sanitizeKg(port.stacks[materialId] ?? 0);
  const actualKg = Math.min(safeReq, available);
  if (actualKg <= MASS_EPSILON) return 0;

  const remaining = available - actualKg;
  if (remaining <= MASS_EPSILON) {
    delete port.stacks[materialId];
  } else {
    port.stacks[materialId] = remaining;
  }

  recomputePortUsedKg(port);
  port.visualDirty = true;
  return actualKg;
}

/**
 * Atomically transfers mass from `srcPort` to `dstPort` preserving exact mass conservation:
 * `movedKg = min(reqKg, srcAvailable, dstFreeKg)`.
 */
export function transferMass(
  srcPort: PortBuffer,
  dstPort: PortBuffer,
  materialId: string,
  reqKg: number,
): MassTransferResult {
  const safeReq = sanitizeKg(reqKg);
  if (safeReq <= MASS_EPSILON || srcPort === dstPort) {
    return { movedKg: 0, srcUsedKg: srcPort.usedKg, dstUsedKg: dstPort.usedKg };
  }
  if (!MATERIAL_BY_ID[materialId]) {
    return { movedKg: 0, srcUsedKg: srcPort.usedKg, dstUsedKg: dstPort.usedKg };
  }
  if (
    dstPort.allowedMaterialIds &&
    dstPort.allowedMaterialIds.length > 0 &&
    !dstPort.allowedMaterialIds.includes(materialId)
  ) {
    return { movedKg: 0, srcUsedKg: srcPort.usedKg, dstUsedKg: dstPort.usedKg };
  }

  const available = sanitizeKg(srcPort.stacks[materialId] ?? 0);
  const dstFree = getPortFreeKg(dstPort);
  const toMove = Math.min(safeReq, available, dstFree);
  if (toMove <= MASS_EPSILON) {
    return { movedKg: 0, srcUsedKg: srcPort.usedKg, dstUsedKg: dstPort.usedKg };
  }

  const removed = removeMassFromPort(srcPort, materialId, toMove);
  const added = addMassToPort(dstPort, materialId, removed);
  if (added + MASS_EPSILON < removed) {
    // Rollback any un-added remainder strictly
    addMassToPort(srcPort, materialId, removed - added);
  }

  return {
    movedKg: added,
    srcUsedKg: srcPort.usedKg,
    dstUsedKg: dstPort.usedKg,
  };
}

/** Updates a machine's level and refreshes its inbound/outbound port capacities. */
export function setMachineLevel(machine: MachineInstance, level: number): void {
  const clampedLevel = Math.max(0, Math.min(STATION_BY_ID[machine.stationId].maxLevel, Math.floor(level)));
  machine.level = clampedLevel;
  if (clampedLevel <= 0) {
    machine.status = 'LOCKED';
    machine.inbound.maxKg = 0;
    machine.outbound.maxKg = 0;
  } else {
    machine.inbound.maxKg = getStationInMaxKg(machine.stationId, clampedLevel);
    machine.outbound.maxKg = getStationOutMaxKg(machine.stationId, clampedLevel);
    if (machine.status === 'LOCKED') {
      machine.status = 'IDLE';
    }
  }
  machine.inbound.visualDirty = true;
  machine.outbound.visualDirty = true;
}

/**
 * Initializes all 22 stations from STATION_CATALOG (world anchors via getStationPortWorldPos)
 * plus the central staging pile (`staging_yard_central` at (-414, 314)).
 */
export function createInitialFacilityWorld(): FacilityEcsWorld {
  const machines = {} as Record<StationId, MachineInstance>;

  for (const def of STATION_CATALOG) {
    const inPos = getStationPortWorldPos(def.id, 'in');
    const outPos = getStationPortWorldPos(def.id, 'out');
    const allowedSet = new Set<string>();
    const stationRecipes = RECIPES_BY_STATION_ID[def.id] ?? [];
    for (let r = 0; r < stationRecipes.length; r++) {
      const inputs = stationRecipes[r].inputs;
      for (let k = 0; k < inputs.length; k++) {
        allowedSet.add(inputs[k].materialId);
      }
    }
    const allowedMaterialIds = Array.from(allowedSet);

    machines[def.id] = {
      stationId: def.id,
      level: 0,
      activeMode: def.modes?.[0],
      status: 'LOCKED',
      activeRecipeId: null,
      progressSec: 0,
      totalSec: 0,
      inbound: {
        portId: `${def.id}:in`,
        ownerType: 'machine',
        ownerId: def.id,
        direction: 'in',
        anchorX: inPos.x,
        anchorZ: inPos.z,
        maxKg: 0,
        usedKg: 0,
        reservedOutKg: 0,
        reservedInKg: 0,
        allowedMaterialIds,
        stacks: {},
        visualDirty: false,
      },
      outbound: {
        portId: `${def.id}:out`,
        ownerType: 'machine',
        ownerId: def.id,
        direction: 'out',
        anchorX: outPos.x,
        anchorZ: outPos.z,
        maxKg: 0,
        usedKg: 0,
        reservedOutKg: 0,
        reservedInKg: 0,
        stacks: {},
        visualDirty: false,
      },
      pendingOutputs: [],
      pendingEnvironmentDelta: 0,
      pendingSubsidyRp: 0,
      totalProcessedKg: 0,
      autoSellOutput: false,
    };
  }

  const stagingPiles: Record<string, StagingPileInstance> = {
    [CENTRAL_STAGING_PILE_ID]: {
      pileId: CENTRAL_STAGING_PILE_ID,
      labelId: 'Gudang Antara Pusat',
      labelEn: 'Central Staging Yard',
      buffer: {
        portId: `${CENTRAL_STAGING_PILE_ID}:both`,
        ownerType: 'staging_pile',
        ownerId: CENTRAL_STAGING_PILE_ID,
        direction: 'both',
        anchorX: -414,
        anchorZ: 314,
        maxKg: CENTRAL_STAGING_MAX_KG,
        usedKg: 0,
        reservedOutKg: 0,
        reservedInKg: 0,
        stacks: {},
        visualDirty: false,
      },
    },
  };

  return { machines, stagingPiles };
}

/**
 * Resolves any PortBuffer in the world by its `portId` (e.g. 'plastic_washer:in').
 */
export function getPortById(world: FacilityEcsWorld, portId: string): PortBuffer | null {
  for (const def of STATION_CATALOG) {
    const m = world.machines[def.id];
    if (m.inbound.portId === portId) return m.inbound;
    if (m.outbound.portId === portId) return m.outbound;
  }
  for (const pileId of Object.keys(world.stagingPiles)) {
    const pile = world.stagingPiles[pileId];
    if (pile.buffer.portId === portId) return pile.buffer;
  }
  return null;
}

function hasNonEmptyStacks(stacks: Record<string, number>): boolean {
  for (const key of Object.keys(stacks)) {
    if (stacks[key] > MASS_EPSILON) return true;
  }
  return false;
}

function cloneCleanStacks(stacks: Record<string, number>): Record<string, number> {
  const out: Record<string, number> = {};
  for (const key of Object.keys(stacks)) {
    const val = stacks[key];
    if (MATERIAL_BY_ID[key] && Number.isFinite(val) && val > MASS_EPSILON) {
      out[key] = val;
    }
  }
  return out;
}

/**
 * Serializes FacilityEcsWorld to a compact sparse JSON-safe snapshot.
 * Omits locked/empty default stations & runtime reservations (`reservedOutKg`/`reservedInKg`).
 */
export function serializeFacilityWorld(world: FacilityEcsWorld): SerializedFacilityWorld {
  const stations: Partial<Record<StationId, SerializedMachineState>> = {};

  for (const def of STATION_CATALOG) {
    const m = world.machines[def.id];
    const hasIn = hasNonEmptyStacks(m.inbound.stacks);
    const hasOut = hasNonEmptyStacks(m.outbound.stacks);
    const hasPending = m.pendingOutputs.length > 0;
    const isDefaultMode = m.activeMode === def.modes?.[0];
    if (
      m.level === 0 &&
      !hasIn &&
      !hasOut &&
      !hasPending &&
      m.totalProcessedKg <= MASS_EPSILON &&
      !m.autoSellOutput &&
      isDefaultMode
    ) {
      continue;
    }

    const snap: SerializedMachineState = { level: m.level };
    if (m.activeMode !== undefined) snap.activeMode = m.activeMode;
    if (m.status !== 'LOCKED' && m.status !== 'IDLE') snap.status = m.status;
    if (m.activeRecipeId !== null) snap.activeRecipeId = m.activeRecipeId;
    if (m.progressSec > 0) snap.progressSec = m.progressSec;
    if (m.totalSec > 0) snap.totalSec = m.totalSec;
    if (hasIn) snap.inStacks = cloneCleanStacks(m.inbound.stacks);
    if (hasOut) snap.outStacks = cloneCleanStacks(m.outbound.stacks);
    if (hasPending) {
      snap.pendingOutputs = m.pendingOutputs.map((p) => ({ materialId: p.materialId, kg: p.kg }));
    }
    if (m.pendingEnvironmentDelta !== 0) snap.pendingEnvironmentDelta = m.pendingEnvironmentDelta;
    if (m.pendingSubsidyRp !== 0) snap.pendingSubsidyRp = m.pendingSubsidyRp;
    if (m.totalProcessedKg > 0) snap.totalProcessedKg = m.totalProcessedKg;
    if (m.autoSellOutput) snap.autoSellOutput = true;

    stations[def.id] = snap;
  }

  const stagingPiles: Record<string, Record<string, number>> = {};
  for (const pileId of Object.keys(world.stagingPiles)) {
    const pile = world.stagingPiles[pileId];
    if (hasNonEmptyStacks(pile.buffer.stacks)) {
      stagingPiles[pileId] = cloneCleanStacks(pile.buffer.stacks);
    }
  }

  return { stations, stagingPiles };
}

/**
 * Hydrates a FacilityEcsWorld from a sparse SerializedFacilityWorld snapshot.
 * Runtime reservation fields (`reservedOutKg`, `reservedInKg`) always reset to 0.
 */
export function hydrateFacilityWorld(
  serialized?: SerializedFacilityWorld | null,
): FacilityEcsWorld {
  const world = createInitialFacilityWorld();
  if (!serialized || typeof serialized !== 'object') {
    return world;
  }

  if (serialized.stations && typeof serialized.stations === 'object') {
    for (const def of STATION_CATALOG) {
      const snap = serialized.stations[def.id];
      if (!snap || typeof snap !== 'object') continue;
      const m = world.machines[def.id];
      setMachineLevel(m, typeof snap.level === 'number' ? snap.level : 0);
      if (typeof snap.activeMode === 'string') {
        m.activeMode = snap.activeMode;
      }
      if (snap.activeRecipeId !== undefined) {
        m.activeRecipeId = snap.activeRecipeId;
      }
      if (typeof snap.progressSec === 'number' && Number.isFinite(snap.progressSec)) {
        m.progressSec = Math.max(0, snap.progressSec);
      }
      if (typeof snap.totalSec === 'number' && Number.isFinite(snap.totalSec)) {
        m.totalSec = Math.max(0, snap.totalSec);
      }
      if (snap.inStacks && typeof snap.inStacks === 'object') {
        const cleaned = cloneCleanStacks(snap.inStacks);
        const allowed = m.inbound.allowedMaterialIds;
        if (allowed && allowed.length > 0) {
          for (const [matId, kg] of Object.entries(cleaned)) {
            if (!allowed.includes(matId)) {
              addMassToPort(world.stagingPiles[CENTRAL_STAGING_PILE_ID].buffer, matId, kg);
              delete cleaned[matId];
            }
          }
        }
        m.inbound.stacks = cleaned;
        recomputePortUsedKg(m.inbound);
        m.inbound.visualDirty = true;
      }
      if (snap.outStacks && typeof snap.outStacks === 'object') {
        m.outbound.stacks = cloneCleanStacks(snap.outStacks);
        recomputePortUsedKg(m.outbound);
        m.outbound.visualDirty = true;
      }
      if (Array.isArray(snap.pendingOutputs)) {
        m.pendingOutputs = snap.pendingOutputs
          .filter((p) => p && MATERIAL_BY_ID[p.materialId] && Number.isFinite(p.kg) && p.kg > MASS_EPSILON)
          .map((p) => ({ materialId: p.materialId, kg: p.kg }));
      }
      if (typeof snap.pendingEnvironmentDelta === 'number' && Number.isFinite(snap.pendingEnvironmentDelta)) {
        m.pendingEnvironmentDelta = snap.pendingEnvironmentDelta;
      }
      if (typeof snap.pendingSubsidyRp === 'number' && Number.isFinite(snap.pendingSubsidyRp)) {
        m.pendingSubsidyRp = snap.pendingSubsidyRp;
      }
      if (typeof snap.totalProcessedKg === 'number' && Number.isFinite(snap.totalProcessedKg)) {
        m.totalProcessedKg = Math.max(0, snap.totalProcessedKg);
      }
      if (snap.autoSellOutput === true) {
        m.autoSellOutput = true;
      }
      if (m.level > 0 && snap.status && snap.status !== 'LOCKED') {
        m.status = snap.status;
      }
      m.inbound.reservedOutKg = 0;
      m.inbound.reservedInKg = 0;
      m.outbound.reservedOutKg = 0;
      m.outbound.reservedInKg = 0;
    }
  }

  if (serialized.stagingPiles && typeof serialized.stagingPiles === 'object') {
    for (const pileId of Object.keys(serialized.stagingPiles)) {
      const pile = world.stagingPiles[pileId];
      if (!pile) continue;
      pile.buffer.stacks = cloneCleanStacks(serialized.stagingPiles[pileId]);
      recomputePortUsedKg(pile.buffer);
      pile.buffer.visualDirty = true;
      pile.buffer.reservedOutKg = 0;
      pile.buffer.reservedInKg = 0;
    }
  }

  return world;
}
