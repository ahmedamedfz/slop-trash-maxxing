import { MATERIAL_INDEX_BY_ID, MATERIAL_LIST } from '../config/materialCatalog';
import { RECIPES_BY_STATION_ID } from '../config/recipeCatalog';
import { STATION_BY_ID, type StationId } from '../config/stationCatalog';
import { CENTRAL_STAGING_PILE_ID } from './facilityWorld';
import {
  LANDMARK_NODE_IDS,
  findNearestNavNode,
  getClusterNavNode,
  type StaticRoadNavGraph,
} from './navGraph';
import {
  WorkerStateCode,
  WorkerStatusReason,
  type FacilityEcsWorld,
  type LogisticsRoute,
  type PortBuffer,
  type PortRef,
  type WorkerSoAStore,
} from './types';

const MASS_EPSILON = 1e-5;
export const OFFTAKER_POS_X = -502;
export const OFFTAKER_POS_Z = 54;
export const WARUNG_POS_X = -514;
export const WARUNG_POS_Z = 22;
export const LANDFILL_ZONA1_POS_X = -446;
export const LANDFILL_ZONA1_POS_Z = -44;
export const WORKER_REST_STAMINA_THRESHOLD = 15;

export interface LandfillZoneExcavationSpec {
  zoneIdx: number;
  labelId: string;
  labelEn: string;
  strataLabelId: string;
  strataLabelEn: string;
  anchorX: number;
  anchorZ: number;
  navNodeId: string;
  targetItemIds: readonly string[];
}

export const LANDFILL_ZONE_EXCAVATION_SPECS: readonly LandfillZoneExcavationSpec[] = [
  {
    zoneIdx: 0,
    labelId: 'Gunung ZONA 1',
    labelEn: 'Zone 1 Landfill',
    strataLabelId: 'Campuran Umum',
    strataLabelEn: 'Mixed General',
    anchorX: -446,
    anchorZ: -44,
    navNodeId: LANDMARK_NODE_IDS.landfillZona1,
    targetItemIds: ['plastic_pet_dirty', 'organic_veg', 'paper_cardboard'],
  },
  {
    zoneIdx: 1,
    labelId: 'Gunung ZONA 2',
    labelEn: 'Zone 2 Landfill',
    strataLabelId: 'Kaya Plastik',
    strataLabelEn: 'Plastic-Rich',
    anchorX: -230,
    anchorZ: 128,
    navNodeId: 'landmark:landfill_zona_2',
    targetItemIds: ['plastic_pet_dirty', 'plastic_hdpe', 'plastic_sachet', 'plastic_styrofoam'],
  },
  {
    zoneIdx: 2,
    labelId: 'Gunung ZONA 3',
    labelEn: 'Zone 3 Landfill',
    strataLabelId: 'Kaya Organik',
    strataLabelEn: 'Organic-Rich',
    anchorX: 52,
    anchorZ: -110,
    navNodeId: 'landmark:landfill_zona_3',
    targetItemIds: ['organic_veg', 'organic_leaves', 'paper_cardboard'],
  },
  {
    zoneIdx: 3,
    labelId: 'Gunung ZONA 4',
    labelEn: 'Zone 4 Landfill',
    strataLabelId: 'Logam & Kaca',
    strataLabelEn: 'Metal & Glass',
    anchorX: 135,
    anchorZ: 195,
    navNodeId: 'landmark:landfill_zona_4',
    targetItemIds: ['metal_aluminum', 'metal_iron', 'glass_bottle'],
  },
  {
    zoneIdx: 4,
    labelId: 'Gunung ZONA 5',
    labelEn: 'Zone 5 Landfill',
    strataLabelId: 'Deep E-Waste & B3',
    strataLabelEn: 'Deep E-Waste & Hazmat',
    anchorX: 435,
    anchorZ: -75,
    navNodeId: 'landmark:landfill_zona_5',
    targetItemIds: ['hazmat_ewaste', 'hazmat_battery', 'hazmat_medical', 'hazmat_neon'],
  },
];

export function getLandfillZoneSpec(zoneIdx: number): LandfillZoneExcavationSpec {
  const safeIdx = Math.max(0, Math.min(LANDFILL_ZONE_EXCAVATION_SPECS.length - 1, Math.floor(zoneIdx)));
  return LANDFILL_ZONE_EXCAVATION_SPECS[safeIdx];
}

/** Minimal interface so logisticsSystem stays decoupled from PhysicalPileStore internals. */
export interface LandfillPileAdapter {
  queryNearbyIndices(x: number, z: number, radius: number, outIndices: number[]): number;
  getItemId(idx: number): string;
  removeItem(idx: number): { itemId: string; kg: number } | null;
  /** Phase M1.1: Direct heightfield depletion fallback when chunk >38m from player is unloaded. */
  depleteHeightfieldFallback?(x: number, z: number, kg: number): number;
}

// Precomputed station accepted-material lookup (zero allocation in hot-loop)
const STATION_ACCEPTED_MATERIALS: Readonly<Record<StationId, ReadonlySet<string>>> = (() => {
  const map: Partial<Record<StationId, Set<string>>> = {};
  for (const stationId of Object.keys(RECIPES_BY_STATION_ID) as StationId[]) {
    const accepted = new Set<string>();
    const recipes = RECIPES_BY_STATION_ID[stationId];
    for (let i = 0; i < recipes.length; i++) {
      const inputs = recipes[i].inputs;
      for (let j = 0; j < inputs.length; j++) {
        accepted.add(inputs[j].materialId);
      }
    }
    map[stationId] = accepted;
  }
  return map as Readonly<Record<StationId, ReadonlySet<string>>>;
})();

export function stationAcceptsMaterial(stationId: StationId, materialId: string): boolean {
  const set = STATION_ACCEPTED_MATERIALS[stationId];
  return set ? set.has(materialId) : false;
}

export function resolvePortBuffer(world: FacilityEcsWorld, ref: PortRef): PortBuffer | null {
  switch (ref.kind) {
    case 'machine_in':
      return world.machines[ref.stationId]?.inbound ?? null;
    case 'machine_out':
      return world.machines[ref.stationId]?.outbound ?? null;
    case 'staging_pile':
      return world.stagingPiles[ref.pileId]?.buffer ?? null;
    case 'landfill_zone':
    case 'offtaker':
      return null;
  }
}

export function resolvePortAnchor(
  world: FacilityEcsWorld,
  ref: PortRef,
): { x: number; z: number } {
  switch (ref.kind) {
    case 'machine_in': {
      const p = world.machines[ref.stationId].inbound;
      return { x: p.anchorX, z: p.anchorZ };
    }
    case 'machine_out': {
      const p = world.machines[ref.stationId].outbound;
      return { x: p.anchorX, z: p.anchorZ };
    }
    case 'staging_pile': {
      const p = world.stagingPiles[ref.pileId]?.buffer ?? world.stagingPiles[CENTRAL_STAGING_PILE_ID].buffer;
      return { x: p.anchorX, z: p.anchorZ };
    }
    case 'offtaker':
      return { x: OFFTAKER_POS_X, z: OFFTAKER_POS_Z };
    case 'landfill_zone': {
      const zSpec = getLandfillZoneSpec(ref.zoneIdx);
      return { x: zSpec.anchorX, z: zSpec.anchorZ };
    }
  }
}

export function resolvePortNavNode(navGraph: StaticRoadNavGraph, ref: PortRef): number {
  switch (ref.kind) {
    case 'machine_in':
    case 'machine_out':
      return getClusterNavNode(navGraph, STATION_BY_ID[ref.stationId].clusterId);
    case 'staging_pile':
      return navGraph.nodeIndexById[LANDMARK_NODE_IDS.staging] ?? 0;
    case 'offtaker':
      return navGraph.nodeIndexById[LANDMARK_NODE_IDS.offtaker] ?? 0;
    case 'landfill_zone': {
      const zSpec = getLandfillZoneSpec(ref.zoneIdx);
      return navGraph.nodeIndexById[zSpec.navNodeId] ?? navGraph.nodeIndexById[LANDMARK_NODE_IDS.landfillZona1] ?? 0;
    }
  }
}

// ==================== ROUTE MANAGEMENT ====================

export function addRoute(routes: LogisticsRoute[], route: LogisticsRoute): number {
  routes.push(route);
  return routes.length - 1;
}

export function removeRoute(
  world: FacilityEcsWorld,
  workers: WorkerSoAStore,
  routes: LogisticsRoute[],
  routeIdx: number,
): boolean {
  if (routeIdx < 0 || routeIdx >= routes.length) return false;

  // Release any workers referencing this route & shift indices above it
  for (let i = 0; i < workers.count; i++) {
    if (!workers.alive[i]) continue;
    if (workers.activeRouteIdx[i] === routeIdx) {
      releaseWorkerReservations(world, workers, routes, i);
      workers.activeRouteIdx[i] = -1;
      if (workers.state[i] === WorkerStateCode.MOVE_TO_SOURCE || workers.state[i] === WorkerStateCode.LOADING) {
        workers.state[i] = WorkerStateCode.IDLE;
      }
    } else if (workers.activeRouteIdx[i] > routeIdx) {
      workers.activeRouteIdx[i] -= 1;
    }

    if (workers.assignedRouteIdx[i] === routeIdx) {
      workers.assignedRouteIdx[i] = -1;
    } else if (workers.assignedRouteIdx[i] > routeIdx) {
      workers.assignedRouteIdx[i] -= 1;
    }
  }

  routes.splice(routeIdx, 1);
  return true;
}

export function updateRoute(
  world: FacilityEcsWorld,
  workers: WorkerSoAStore,
  routes: LogisticsRoute[],
  routeIdx: number,
  patch: Partial<Omit<LogisticsRoute, 'routeId'>>,
): boolean {
  if (routeIdx < 0 || routeIdx >= routes.length) return false;
  const current = routes[routeIdx];
  const next = { ...current, ...patch };
  routes[routeIdx] = next;

  // If route was disabled, release pending source reservations for workers heading to source
  if (current.enabled && !next.enabled) {
    for (let i = 0; i < workers.count; i++) {
      if (!workers.alive[i]) continue;
      if (
        workers.activeRouteIdx[i] === routeIdx &&
        (workers.state[i] === WorkerStateCode.MOVE_TO_SOURCE ||
          workers.state[i] === WorkerStateCode.LOADING)
      ) {
        releaseWorkerReservations(world, workers, routes, i);
        workers.activeRouteIdx[i] = -1;
        workers.state[i] = WorkerStateCode.IDLE;
      }
    }
  }
  return true;
}

export function assignWorkerToRoute(
  workers: WorkerSoAStore,
  workerIdx: number,
  routeIdx: number,
): boolean {
  if (workerIdx < 0 || workerIdx >= workers.count || !workers.alive[workerIdx]) return false;
  workers.assignedRouteIdx[workerIdx] = routeIdx;
  return true;
}

/** Releases source reservedOutKg and dest reservedInKg for worker `i` safely (clamped >= 0). */
export function releaseWorkerReservations(
  world: FacilityEcsWorld,
  workers: WorkerSoAStore,
  routes: readonly LogisticsRoute[],
  workerIdx: number,
): void {
  const qty = workers.reservedQtyKg[workerIdx];
  const routeIdx = workers.activeRouteIdx[workerIdx];
  if (qty <= MASS_EPSILON || routeIdx < 0 || routeIdx >= routes.length) {
    workers.reservedQtyKg[workerIdx] = 0;
    workers.reservedMaterialIdx[workerIdx] = -1;
    return;
  }

  const route = routes[routeIdx];
  const st = workers.state[workerIdx];

  // Source reservation only held prior to completing LOADING
  if (st === WorkerStateCode.MOVE_TO_SOURCE || st === WorkerStateCode.LOADING) {
    const srcPort = resolvePortBuffer(world, route.source);
    if (srcPort) {
      srcPort.reservedOutKg = Math.max(0, srcPort.reservedOutKg - qty);
    }
  }

  // Dest reservation held until UNLOADING finishes (unless rerouted to staging)
  if (!workers.reroutedToStaging[workerIdx]) {
    const dstPort = resolvePortBuffer(world, route.destination);
    if (dstPort) {
      dstPort.reservedInKg = Math.max(0, dstPort.reservedInKg - qty);
    }
  }

  workers.reservedQtyKg[workerIdx] = 0;
  workers.reservedMaterialIdx[workerIdx] = -1;
}

// Reusable scratch variables to avoid allocations in hot-loop
let scratchPickMatIdx = -1;
let scratchPickQty = 0;
let scratchPickFailReason: WorkerStatusReason = WorkerStatusReason.NONE;
const scratchPileIndices: number[] = [];
const scratchRouteIdleCounts = new Uint16Array(64);

function canDestAcceptMaterial(ref: PortRef, materialId: string): boolean {
  if (ref.kind === 'machine_in') {
    return stationAcceptsMaterial(ref.stationId, materialId);
  }
  return true;
}

function tryPickRouteCargo(
  world: FacilityEcsWorld,
  route: LogisticsRoute,
  carryMaxKg: number,
  pileStore?: LandfillPileAdapter,
  routeShareCount = 1,
): boolean {
  scratchPickMatIdx = -1;
  scratchPickQty = 0;
  scratchPickFailReason = WorkerStatusReason.NONE;

  if (!route.enabled) return false;

  // Compute destination unreserved free capacity
  const dstPort = resolvePortBuffer(world, route.destination);
  if (route.destination.kind === 'machine_in') {
    if (world.machines[route.destination.stationId].level <= 0) {
      scratchPickFailReason = WorkerStatusReason.WAITING_DEST_FULL;
      return false;
    }
  }
  const dstFree = dstPort
    ? Math.max(0, dstPort.maxKg - dstPort.usedKg - dstPort.reservedInKg)
    : carryMaxKg * Math.max(1, routeShareCount);
  if (dstFree + MASS_EPSILON < route.minDispatchKg || dstFree <= MASS_EPSILON) {
    scratchPickFailReason = WorkerStatusReason.WAITING_DEST_FULL;
    return false;
  }

  // Phase M1.1: Share remaining destination capacity proportionally among workers on same route
  // so Worker #1 does not monopolize dstPort.reservedInKg and starve #2, #3, #4!
  const sharedCap =
    routeShareCount > 1 && dstPort
      ? Math.max(route.minDispatchKg, dstFree / routeShareCount)
      : dstFree;
  const maxHaul = Math.min(carryMaxKg, dstFree, sharedCap);

  // Case A: Landfill zone source (ZONA 1-5)
  if (route.source.kind === 'landfill_zone') {
    const zSpec = getLandfillZoneSpec(route.source.zoneIdx);
    const filter =
      route.materialFilter.length > 0 ? route.materialFilter : route.source.targetItemIds;
    if (filter.length === 0) {
      scratchPickFailReason = WorkerStatusReason.WAITING_SOURCE_EMPTY;
      return false;
    }

    if (pileStore) {
      scratchPileIndices.length = 0;
      const found = pileStore.queryNearbyIndices(
        zSpec.anchorX,
        zSpec.anchorZ,
        24,
        scratchPileIndices,
      );
      for (let k = 0; k < found; k++) {
        const itemId = pileStore.getItemId(scratchPileIndices[k]);
        if (!filter.includes(itemId)) continue;
        if (!canDestAcceptMaterial(route.destination, itemId)) continue;
        const mIdx = MATERIAL_INDEX_BY_ID[itemId];
        if (mIdx === undefined) continue;
        const qty = Math.min(maxHaul, Math.max(route.minDispatchKg, maxHaul));
        if (qty >= route.minDispatchKg) {
          scratchPickMatIdx = mIdx;
          scratchPickQty = qty;
          return true;
        }
      }

      // Phase M1.1: Chunk >38m away from player is unloaded -> fall back to heightfield strata!
      if (found === 0 && pileStore.depleteHeightfieldFallback) {
        for (let i = 0; i < filter.length; i++) {
          const matId = filter[i];
          if (!canDestAcceptMaterial(route.destination, matId)) continue;
          const mIdx = MATERIAL_INDEX_BY_ID[matId];
          if (mIdx === undefined) continue;
          scratchPickMatIdx = mIdx;
          scratchPickQty = maxHaul;
          return true;
        }
      }

      scratchPickFailReason = WorkerStatusReason.WAITING_SOURCE_EMPTY;
      return false;
    }

    // Isolated test fallback when no PhysicalPileStore is attached
    for (let i = 0; i < filter.length; i++) {
      const matId = filter[i];
      if (!canDestAcceptMaterial(route.destination, matId)) continue;
      const mIdx = MATERIAL_INDEX_BY_ID[matId];
      if (mIdx === undefined) continue;
      scratchPickMatIdx = mIdx;
      scratchPickQty = maxHaul;
      return true;
    }
    scratchPickFailReason = WorkerStatusReason.WAITING_SOURCE_EMPTY;
    return false;
  }

  // Case B: PortBuffer source (machine_out or staging_pile)
  const srcPort = resolvePortBuffer(world, route.source);
  if (!srcPort) {
    scratchPickFailReason = WorkerStatusReason.WAITING_SOURCE_EMPTY;
    return false;
  }
  const unreservedTotal = srcPort.usedKg - srcPort.reservedOutKg;
  if (unreservedTotal + MASS_EPSILON < route.minDispatchKg || unreservedTotal <= MASS_EPSILON) {
    scratchPickFailReason = WorkerStatusReason.WAITING_SOURCE_EMPTY;
    return false;
  }

  const filter = route.materialFilter;
  const stacks = srcPort.stacks;
  if (filter.length > 0) {
    for (let i = 0; i < filter.length; i++) {
      const matId = filter[i];
      const avail = Math.min(stacks[matId] ?? 0, unreservedTotal);
      if (avail + MASS_EPSILON < route.minDispatchKg) continue;
      if (!canDestAcceptMaterial(route.destination, matId)) continue;
      const mIdx = MATERIAL_INDEX_BY_ID[matId];
      if (mIdx === undefined) continue;
      scratchPickMatIdx = mIdx;
      scratchPickQty = Math.min(maxHaul, avail);
      return true;
    }
    scratchPickFailReason = WorkerStatusReason.WAITING_SOURCE_EMPTY;
    return false;
  }

  // No filter: iterate known stacks
  for (let i = 0; i < MATERIAL_LIST.length; i++) {
    const mat = MATERIAL_LIST[i];
    const stackKg = stacks[mat.id];
    if (!stackKg || stackKg <= MASS_EPSILON) continue;
    const avail = Math.min(stackKg, unreservedTotal);
    if (avail + MASS_EPSILON < route.minDispatchKg) continue;
    if (!canDestAcceptMaterial(route.destination, mat.id)) continue;
    scratchPickMatIdx = i;
    scratchPickQty = Math.min(maxHaul, avail);
    return true;
  }

  scratchPickFailReason = WorkerStatusReason.WAITING_SOURCE_EMPTY;
  return false;
}

export interface DispatchWorkersOptions {
  /** Phase G2: When false, workers assigned Group E B3 refuse via HAZMAT_REFUSAL. */
  workerPpeUnlocked?: boolean;
  /** Phase G2: When true (daily wages shortfall), RESTING workers may linger as SLACKING_WARUNG. */
  underpaid?: boolean;
}

/**
 * Dispatches IDLE workers to Dedicated Routes or Flexible Pool routes (ordered by priority 1..5).
 * Applies atomic `reservedOutKg` & `reservedInKg` reservations to prevent thundering-herd races.
 */
export function dispatchIdleWorkers(
  world: FacilityEcsWorld,
  workers: WorkerSoAStore,
  routes: readonly LogisticsRoute[],
  navGraph: StaticRoadNavGraph,
  pileStore?: LandfillPileAdapter,
  options?: DispatchWorkersOptions,
): number {
  let dispatched = 0;
  const count = workers.count;
  const routeCount = routes.length;
  const warungNode = navGraph.nodeIndexById[LANDMARK_NODE_IDS.warung] ?? 0;

  // Precompute IDLE worker count per assigned route in O(N) once per tick
  const maxTrackedRoutes = Math.min(routeCount, scratchRouteIdleCounts.length);
  for (let r = 0; r < maxTrackedRoutes; r++) {
    scratchRouteIdleCounts[r] = 0;
  }
  for (let i = 0; i < count; i++) {
    if (!workers.alive[i] || workers.state[i] !== WorkerStateCode.IDLE) continue;
    const assigned = workers.assignedRouteIdx[i];
    if (assigned >= 0 && assigned < maxTrackedRoutes) {
      scratchRouteIdleCounts[assigned] += 1;
    }
  }

  for (let i = 0; i < count; i++) {
    if (!workers.alive[i]) continue;
    if (workers.state[i] !== WorkerStateCode.IDLE) continue;

    // 1. Stamina check -> rest at Warung Kopi
    if (workers.stamina[i] < WORKER_REST_STAMINA_THRESHOLD) {
      workers.state[i] = WorkerStateCode.RESTING;
      workers.statusReason[i] = WorkerStatusReason.RESTING;
      workers.actionTimerSec[i] = 4.0;
      workers.activeRouteIdx[i] = -1;
      workers.curNode[i] = findNearestNavNode(navGraph, workers.x[i], workers.z[i]);
      workers.destNode[i] = warungNode;
      workers.targetX[i] = WARUNG_POS_X;
      workers.targetZ[i] = WARUNG_POS_Z;
      workers.dirtyMask[i] = 1;
      continue;
    }

    if (routeCount === 0) {
      workers.statusReason[i] = WorkerStatusReason.NONE;
      continue;
    }

    const assigned = workers.assignedRouteIdx[i];
    const carryMax = workers.carryMaxKg[i];
    let chosenRouteIdx = -1;
    let chosenMatIdx = -1;
    let chosenQty = 0;
    let failReason: WorkerStatusReason = WorkerStatusReason.NONE;

    if (assigned >= 0 && assigned < routeCount) {
      const shareCount =
        assigned < maxTrackedRoutes ? Math.max(1, scratchRouteIdleCounts[assigned]) : 1;
      if (tryPickRouteCargo(world, routes[assigned], carryMax, pileStore, shareCount)) {
        chosenRouteIdx = assigned;
        chosenMatIdx = scratchPickMatIdx;
        chosenQty = scratchPickQty;
      } else {
        failReason = scratchPickFailReason;
      }
    } else {
      // Flexible Pool: choose highest priority (lowest number 1..5) valid route
      let bestPriority = 6;
      for (let r = 0; r < routeCount; r++) {
        const route = routes[r];
        if (!route.enabled || route.priority >= bestPriority) continue;
        if (tryPickRouteCargo(world, route, carryMax, pileStore, 1)) {
          bestPriority = route.priority;
          chosenRouteIdx = r;
          chosenMatIdx = scratchPickMatIdx;
          chosenQty = scratchPickQty;
          if (bestPriority === 1) break;
        } else if (failReason === WorkerStatusReason.NONE) {
          failReason = scratchPickFailReason;
        }
      }
    }

    if (chosenRouteIdx === -1 || chosenMatIdx === -1 || chosenQty <= MASS_EPSILON) {
      workers.statusReason[i] = failReason;
      continue;
    }

    const route = routes[chosenRouteIdx];
    const matDef = chosenMatIdx >= 0 && chosenMatIdx < MATERIAL_LIST.length ? MATERIAL_LIST[chosenMatIdx] : undefined;
    const hasIndividualHazmatPpe = workers.ppeLevel[i] >= 3 || Boolean(options?.workerPpeUnlocked);
    if (matDef && matDef.group === 'E' && !hasIndividualHazmatPpe) {
      // Phase G2 + M1.4: Refuse toxic Group E B3 route until individual Worker Hazmat PPE (Lv.3) is equipped
      workers.state[i] = WorkerStateCode.HAZMAT_REFUSAL;
      workers.statusReason[i] = WorkerStatusReason.NO_HAZMAT_PPE;
      workers.activeRouteIdx[i] = chosenRouteIdx;
      workers.actionTimerSec[i] = 10.0;
      workers.dirtyMask[i] = 1;
      continue;
    }

    const srcPort = resolvePortBuffer(world, route.source);
    const dstPort = resolvePortBuffer(world, route.destination);
    if (srcPort) srcPort.reservedOutKg += chosenQty;
    if (dstPort) dstPort.reservedInKg += chosenQty;

    const srcAnchor = resolvePortAnchor(world, route.source);
    workers.activeRouteIdx[i] = chosenRouteIdx;
    workers.reservedQtyKg[i] = chosenQty;
    workers.reservedMaterialIdx[i] = chosenMatIdx;
    workers.reroutedToStaging[i] = 0;
    workers.curNode[i] = findNearestNavNode(navGraph, workers.x[i], workers.z[i]);
    workers.destNode[i] = resolvePortNavNode(navGraph, route.source);
    // Light deterministic stagger so multi-worker convoys don't overlap on the exact same pixel
    const staggerIdx = (i % 5) - 2;
    workers.targetX[i] = srcAnchor.x + staggerIdx * 0.65;
    workers.targetZ[i] = srcAnchor.z + ((i % 3) - 1) * 0.55;
    workers.state[i] = WorkerStateCode.MOVE_TO_SOURCE;
    workers.statusReason[i] = WorkerStatusReason.NONE;
    workers.dirtyMask[i] = 1;
    dispatched += 1;
  }

  return dispatched;
}
