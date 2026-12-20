import { MATERIAL_LIST } from '../config/materialCatalog';
import type { WasteGroup } from '../types';
import {
  CENTRAL_STAGING_PILE_ID,
  addMassToPort,
  removeMassFromPort,
} from './facilityWorld';
import {
  LANDFILL_ZONA1_POS_X,
  LANDFILL_ZONA1_POS_Z,
  WARUNG_POS_X,
  WARUNG_POS_Z,
  dispatchIdleWorkers,
  resolvePortAnchor,
  resolvePortBuffer,
  resolvePortNavNode,
  type LandfillPileAdapter,
} from './logisticsSystem';
import {
  LANDMARK_NODE_IDS,
  findNearestNavNode,
  getNextWaypoint,
  type StaticRoadNavGraph,
} from './navGraph';
import {
  WORKER_VEHICLE_SPECS,
  WorkerStateCode,
  WorkerVehicleTier,
  type FacilityEcsWorld,
  type LogisticsRoute,
  type SerializedLogisticsState,
  type SerializedWorkerSnapshot,
  type WorkerSoAStore,
} from './types';

const MASS_EPSILON = 1e-5;
const LANE_OFFSET_M = 1.2;
const ARRIVAL_DIST_SQ = 1.5 * 1.5;
const LOADING_DURATION_SEC = 1.2;
const UNLOADING_DURATION_SEC = 1.0;
const STAMINA_DRAIN_PER_METER = 0.08;

export const WHISTLE_RADIUS_M = 35;
export const WHISTLE_BUFF_SEC = 15;
export const WHISTLE_COOLDOWN_SEC = 30;
export const WHISTLE_SPEED_MULT = 1.25;
export const WORKER_DAILY_WAGE_RP = 15_000;
export const SLACKING_TIMEOUT_SEC = 28;
export const FLAT_TIRE_TIMEOUT_SEC = 24;

export interface WorkerTransferContext {
  pileStore?: LandfillPileAdapter;
  dailySurgeGroup?: WasteGroup;
  dailySurgeMultiplier?: number;
  /** Phase G2: Whether Worker PPE is unlocked for Group E B3 routes. */
  workerPpeUnlocked?: boolean;
  /** Phase G2: Whether daily wages had a shortfall (increases SLACKING_WARUNG chance). */
  underpaid?: boolean;
  /** Phase G3: Speed multiplier for non-motor workers (0.8 during HUJAN_DERAS_BEKASI). */
  nonMotorSpeedMult?: number;
  /** Mutable accumulators written directly to avoid per-tick object allocations. */
  deltaRupiah: number;
  deltaClearedKg: number;
}

export interface SpawnWorkerOptions {
  vehicleTier?: WorkerVehicleTier;
  x?: number;
  z?: number;
  assignedRouteIdx?: number;
  stamina?: number;
}

// Reusable scratch array for PhysicalPileStore landfill queries (zero per-tick allocation)
const scratchLandfillIndices: number[] = [];

export function createWorkerSoAStore(capacity = 256): WorkerSoAStore {
  const safeCap = Math.max(1, Math.floor(capacity));
  const carryMaterialIdx = new Int16Array(safeCap);
  const assignedRouteIdx = new Int16Array(safeCap);
  const activeRouteIdx = new Int16Array(safeCap);
  const reservedMaterialIdx = new Int16Array(safeCap);
  const curNode = new Int16Array(safeCap);
  const destNode = new Int16Array(safeCap);

  carryMaterialIdx.fill(-1);
  assignedRouteIdx.fill(-1);
  activeRouteIdx.fill(-1);
  reservedMaterialIdx.fill(-1);
  curNode.fill(-1);
  destNode.fill(-1);

  return {
    capacity: safeCap,
    count: 0,
    alive: new Uint8Array(safeCap),
    state: new Uint8Array(safeCap),
    vehicleTier: new Uint8Array(safeCap),
    x: new Float32Array(safeCap),
    z: new Float32Array(safeCap),
    facingYaw: new Float32Array(safeCap),
    speed: new Float32Array(safeCap),
    stamina: new Float32Array(safeCap),
    actionTimerSec: new Float32Array(safeCap),
    carryMaterialIdx,
    carryKg: new Float32Array(safeCap),
    carryMaxKg: new Float32Array(safeCap),
    assignedRouteIdx,
    activeRouteIdx,
    reservedQtyKg: new Float32Array(safeCap),
    reservedMaterialIdx,
    reroutedToStaging: new Uint8Array(safeCap),
    curNode,
    destNode,
    targetX: new Float32Array(safeCap),
    targetZ: new Float32Array(safeCap),
    whistleBuffSec: new Float32Array(safeCap),
    dirtyMask: new Uint8Array(safeCap),
  };
}

export function spawnWorker(
  store: WorkerSoAStore,
  options: SpawnWorkerOptions = {},
): number {
  if (store.count >= store.capacity) return -1;
  const idx = store.count;
  const tier = options.vehicleTier ?? WorkerVehicleTier.FOOT;
  const spec = WORKER_VEHICLE_SPECS[tier];

  store.alive[idx] = 1;
  store.state[idx] = WorkerStateCode.IDLE;
  store.vehicleTier[idx] = tier;
  store.x[idx] = options.x ?? -414;
  store.z[idx] = options.z ?? 314;
  store.facingYaw[idx] = 0;
  store.speed[idx] = spec.speedMps;
  store.stamina[idx] = options.stamina ?? 100;
  store.actionTimerSec[idx] = 0;
  store.carryMaterialIdx[idx] = -1;
  store.carryKg[idx] = 0;
  store.carryMaxKg[idx] = spec.carryMaxKg;
  store.assignedRouteIdx[idx] = options.assignedRouteIdx ?? -1;
  store.activeRouteIdx[idx] = -1;
  store.reservedQtyKg[idx] = 0;
  store.reservedMaterialIdx[idx] = -1;
  store.reroutedToStaging[idx] = 0;
  store.curNode[idx] = -1;
  store.destNode[idx] = -1;
  store.targetX[idx] = store.x[idx];
  store.targetZ[idx] = store.z[idx];
  store.whistleBuffSec[idx] = 0;
  store.dirtyMask[idx] = 1;
  store.count += 1;
  return idx;
}

export function upgradeWorkerVehicle(
  store: WorkerSoAStore,
  workerIdx: number,
  nextTier: WorkerVehicleTier,
): boolean {
  if (workerIdx < 0 || workerIdx >= store.count || !store.alive[workerIdx]) return false;
  const spec = WORKER_VEHICLE_SPECS[nextTier];
  store.vehicleTier[workerIdx] = nextTier;
  store.carryMaxKg[workerIdx] = spec.carryMaxKg;
  store.speed[workerIdx] = spec.speedMps;
  store.dirtyMask[workerIdx] = 1;
  return true;
}

/**
 * Advances locomotion along the precomputed Floyd-Warshall Static Road NavGraph.
 * Applies a right-hand traffic lateral lane offset (±1.2 m) with zero heap allocations.
 */
export function stepWorkerLocomotion(
  store: WorkerSoAStore,
  navGraph: StaticRoadNavGraph,
  dtSec: number,
  nonMotorSpeedMult = 1.0,
): void {
  if (dtSec <= 0) return;

  const count = store.count;
  const alive = store.alive;
  const state = store.state;
  const tier = store.vehicleTier;
  const xs = store.x;
  const zs = store.z;
  const yaw = store.facingYaw;
  const speed = store.speed;
  const stamina = store.stamina;
  const whistleBuff = store.whistleBuffSec;
  const curNode = store.curNode;
  const destNode = store.destNode;
  const targetX = store.targetX;
  const targetZ = store.targetZ;
  const dirty = store.dirtyMask;
  const nodeX = navGraph.nodeX;
  const nodeZ = navGraph.nodeZ;

  for (let i = 0; i < count; i++) {
    if (!alive[i]) continue;
    if (whistleBuff[i] > 0) {
      const nextBuff = whistleBuff[i] - dtSec;
      whistleBuff[i] = nextBuff > 0 ? nextBuff : 0;
    }
    const st = state[i];
    if (
      st !== WorkerStateCode.MOVE_TO_SOURCE &&
      st !== WorkerStateCode.MOVE_TO_DEST &&
      st !== WorkerStateCode.RESTING
    ) {
      continue;
    }

    let wx = targetX[i];
    let wz = targetZ[i];
    const cNode = curNode[i];
    const dNode = destNode[i];

    // If still traversing road graph, steer toward next hop with right-hand lane offset
    if (cNode >= 0 && dNode >= 0 && cNode !== dNode) {
      const next = getNextWaypoint(navGraph, cNode, dNode);
      if (next >= 0) {
        const nx = nodeX[next];
        const nz = nodeZ[next];
        const dxN = nx - xs[i];
        const dzN = nz - zs[i];
        const lenN = Math.hypot(dxN, dzN);
        if (lenN < 3.0) {
          curNode[i] = next;
        } else {
          // Right-hand perpendicular lane offset
          const invLen = 1 / lenN;
          wx = nx - dzN * invLen * LANE_OFFSET_M;
          wz = nz + dxN * invLen * LANE_OFFSET_M;
        }
      }
    }

    const dx = wx - xs[i];
    const dz = wz - zs[i];
    const distSq = dx * dx + dz * dz;
    let effSpeed = speed[i];
    if (whistleBuff[i] > 0) effSpeed *= WHISTLE_SPEED_MULT;
    if (tier[i] !== WorkerVehicleTier.MOTOR_CART && nonMotorSpeedMult !== 1.0) {
      effSpeed *= nonMotorSpeedMult;
    }
    const stepDist = effSpeed * dtSec;

    if (distSq <= ARRIVAL_DIST_SQ || distSq <= stepDist * stepDist) {
      xs[i] = wx;
      zs[i] = wz;
      dirty[i] = 1;

      if (cNode === dNode || dNode < 0) {
        // Check proximity to final anchor
        const fdx = targetX[i] - xs[i];
        const fdz = targetZ[i] - zs[i];
        if (fdx * fdx + fdz * fdz <= 4.0) {
          if (st === WorkerStateCode.MOVE_TO_SOURCE) {
            state[i] = WorkerStateCode.LOADING;
            store.actionTimerSec[i] = LOADING_DURATION_SEC;
          } else if (st === WorkerStateCode.MOVE_TO_DEST) {
            state[i] = WorkerStateCode.UNLOADING;
            store.actionTimerSec[i] = UNLOADING_DURATION_SEC;
          }
        }
      }
      continue;
    }

    const dist = Math.sqrt(distSq);
    const invD = 1 / dist;
    xs[i] += dx * invD * stepDist;
    zs[i] += dz * invD * stepDist;
    yaw[i] = Math.atan2(dx, dz);
    dirty[i] = 1;

    if (st !== WorkerStateCode.RESTING) {
      const nextStam = stamina[i] - stepDist * STAMINA_DRAIN_PER_METER;
      stamina[i] = nextStam > 0 ? nextStam : 0;
    }
  }
}

/**
 * Executes LOADING, UNLOADING (incl. mid-transit reroute to staging_yard_central),
 * and RESTING timers with strict mass conservation.
 */
export function stepWorkerTransfers(
  world: FacilityEcsWorld,
  store: WorkerSoAStore,
  routes: readonly LogisticsRoute[],
  navGraph: StaticRoadNavGraph,
  dtSec: number,
  ctx: WorkerTransferContext,
): void {
  if (dtSec <= 0) return;

  const count = store.count;
  const alive = store.alive;
  const state = store.state;
  const timer = store.actionTimerSec;
  const stagingNode = navGraph.nodeIndexById[LANDMARK_NODE_IDS.staging] ?? 0;

  for (let i = 0; i < count; i++) {
    if (!alive[i]) continue;
    const st = state[i];

    // 1. RESTING at Warung Kopi
    if (st === WorkerStateCode.RESTING) {
      const dx = store.x[i] - WARUNG_POS_X;
      const dz = store.z[i] - WARUNG_POS_Z;
      if (dx * dx + dz * dz > 9.0) continue; // still walking to warung
      timer[i] -= dtSec;
      if (timer[i] <= 0) {
        store.stamina[i] = 100;
        if (ctx.underpaid) {
          store.state[i] = WorkerStateCode.SLACKING_WARUNG;
          timer[i] = SLACKING_TIMEOUT_SEC;
        } else {
          store.state[i] = WorkerStateCode.IDLE;
        }
        store.dirtyMask[i] = 1;
      }
      continue;
    }

    // 1b. SLACKING_WARUNG (lingering coffee break — woken by Peluit Mandor [V] or timeout)
    if (st === WorkerStateCode.SLACKING_WARUNG) {
      timer[i] -= dtSec;
      if (timer[i] <= 0) {
        store.stamina[i] = 100;
        store.state[i] = WorkerStateCode.IDLE;
        store.dirtyMask[i] = 1;
      }
      continue;
    }

    // 1c. CART_FLAT_TIRE (temporary breakdown — repaired by player [E] or timeout)
    if (st === WorkerStateCode.CART_FLAT_TIRE) {
      timer[i] -= dtSec;
      if (timer[i] <= 0) {
        store.state[i] =
          store.carryKg[i] > MASS_EPSILON
            ? WorkerStateCode.MOVE_TO_DEST
            : WorkerStateCode.IDLE;
        store.dirtyMask[i] = 1;
      }
      continue;
    }

    // 1d. HAZMAT_REFUSAL (refuses Group E B3 until Worker PPE is purchased)
    if (st === WorkerStateCode.HAZMAT_REFUSAL) {
      if (ctx.workerPpeUnlocked) {
        store.activeRouteIdx[i] = -1;
        store.state[i] = WorkerStateCode.IDLE;
        store.dirtyMask[i] = 1;
      }
      continue;
    }

    // 2. LOADING at Source
    if (st === WorkerStateCode.LOADING) {
      timer[i] -= dtSec;
      if (timer[i] > 0) continue;

      const routeIdx = store.activeRouteIdx[i];
      if (routeIdx < 0 || routeIdx >= routes.length) {
        store.reservedQtyKg[i] = 0;
        store.reservedMaterialIdx[i] = -1;
        store.state[i] = WorkerStateCode.IDLE;
        continue;
      }

      const route = routes[routeIdx];
      const reservedQty = store.reservedQtyKg[i];
      const matIdx = store.reservedMaterialIdx[i];
      const matDef = matIdx >= 0 && matIdx < MATERIAL_LIST.length ? MATERIAL_LIST[matIdx] : undefined;

      // Release source reservation now that worker is loading
      const srcPort = resolvePortBuffer(world, route.source);
      if (srcPort) {
        srcPort.reservedOutKg = Math.max(0, srcPort.reservedOutKg - reservedQty);
      }

      let pickedKg = 0;
      if (matDef) {
        if (route.source.kind === 'landfill_zone') {
          if (ctx.pileStore) {
            scratchLandfillIndices.length = 0;
            const found = ctx.pileStore.queryNearbyIndices(
              LANDFILL_ZONA1_POS_X,
              LANDFILL_ZONA1_POS_Z,
              24,
              scratchLandfillIndices,
            );
            for (let k = 0; k < found && pickedKg + MASS_EPSILON < reservedQty; k++) {
              const idx = scratchLandfillIndices[k];
              if (ctx.pileStore.getItemId(idx) !== matDef.id) continue;
              const removed = ctx.pileStore.removeItem(idx);
              if (removed) {
                pickedKg += removed.kg;
                ctx.deltaClearedKg += removed.kg;
              }
            }
          } else {
            pickedKg = reservedQty;
            ctx.deltaClearedKg += pickedKg;
          }
        } else if (srcPort) {
          pickedKg = removeMassFromPort(srcPort, matDef.id, reservedQty);
        }
      }

      if (pickedKg <= MASS_EPSILON || !matDef) {
        // Nothing available anymore — release dest reservation and return IDLE
        const dstPort = resolvePortBuffer(world, route.destination);
        if (dstPort) {
          dstPort.reservedInKg = Math.max(0, dstPort.reservedInKg - reservedQty);
        }
        store.reservedQtyKg[i] = 0;
        store.reservedMaterialIdx[i] = -1;
        store.activeRouteIdx[i] = -1;
        store.state[i] = WorkerStateCode.IDLE;
        store.dirtyMask[i] = 1;
        continue;
      }

      // Adjust dest reservation if pickedKg < reservedQty
      const dstPort = resolvePortBuffer(world, route.destination);
      if (dstPort && reservedQty > pickedKg) {
        dstPort.reservedInKg = Math.max(0, dstPort.reservedInKg - (reservedQty - pickedKg));
      }
      store.reservedQtyKg[i] = pickedKg;
      store.carryMaterialIdx[i] = matIdx;
      store.carryKg[i] = pickedKg;

      const dstAnchor = resolvePortAnchor(world, route.destination);
      store.curNode[i] = findNearestNavNode(navGraph, store.x[i], store.z[i]);
      store.destNode[i] = resolvePortNavNode(navGraph, route.destination);
      store.targetX[i] = dstAnchor.x;
      store.targetZ[i] = dstAnchor.z;
      store.state[i] = WorkerStateCode.MOVE_TO_DEST;
      store.dirtyMask[i] = 1;
      continue;
    }

    // 3. UNLOADING at Destination (or rerouted Staging Yard)
    if (st === WorkerStateCode.UNLOADING) {
      timer[i] -= dtSec;
      if (timer[i] > 0) continue;

      const matIdx = store.carryMaterialIdx[i];
      const carryKg = store.carryKg[i];
      const matDef = matIdx >= 0 && matIdx < MATERIAL_LIST.length ? MATERIAL_LIST[matIdx] : undefined;
      const routeIdx = store.activeRouteIdx[i];
      const route = routeIdx >= 0 && routeIdx < routes.length ? routes[routeIdx] : undefined;

      if (!matDef || carryKg <= MASS_EPSILON) {
        store.carryMaterialIdx[i] = -1;
        store.carryKg[i] = 0;
        store.reservedQtyKg[i] = 0;
        store.reservedMaterialIdx[i] = -1;
        store.reroutedToStaging[i] = 0;
        store.activeRouteIdx[i] = -1;
        store.state[i] = WorkerStateCode.IDLE;
        store.dirtyMask[i] = 1;
        continue;
      }

      // Already rerouted to central staging yard
      if (store.reroutedToStaging[i]) {
        const staging = world.stagingPiles[CENTRAL_STAGING_PILE_ID].buffer;
        const deposited = addMassToPort(staging, matDef.id, carryKg);
        if (deposited + MASS_EPSILON < carryKg) {
          // Wait briefly if staging yard itself is temporarily full
          timer[i] = 1.0;
          store.carryKg[i] = carryKg - deposited;
          continue;
        }
        store.carryMaterialIdx[i] = -1;
        store.carryKg[i] = 0;
        store.reservedQtyKg[i] = 0;
        store.reservedMaterialIdx[i] = -1;
        store.reroutedToStaging[i] = 0;
        store.activeRouteIdx[i] = -1;
        store.state[i] = WorkerStateCode.IDLE;
        store.dirtyMask[i] = 1;
        continue;
      }

      // Normal destination
      if (route) {
        const dstPort = resolvePortBuffer(world, route.destination);
        if (dstPort) {
          dstPort.reservedInKg = Math.max(0, dstPort.reservedInKg - store.reservedQtyKg[i]);
        }

        if (route.destination.kind === 'offtaker') {
          const surgeMult =
            ctx.dailySurgeGroup && matDef.group === ctx.dailySurgeGroup
              ? (ctx.dailySurgeMultiplier ?? 1)
              : 1;
          ctx.deltaRupiah += Math.round(carryKg * matDef.marketRpPerKg * surgeMult);
          store.carryMaterialIdx[i] = -1;
          store.carryKg[i] = 0;
          store.reservedQtyKg[i] = 0;
          store.reservedMaterialIdx[i] = -1;
          store.activeRouteIdx[i] = -1;
          store.state[i] = WorkerStateCode.IDLE;
          store.dirtyMask[i] = 1;
          continue;
        }

        if (dstPort) {
          const deposited = addMassToPort(dstPort, matDef.id, carryKg);
          const remaining = carryKg - deposited;
          if (remaining > MASS_EPSILON) {
            // Mid-transit reroute: destination filled up before arrival -> haul remainder to staging yard
            const staging = world.stagingPiles[CENTRAL_STAGING_PILE_ID].buffer;
            store.carryKg[i] = remaining;
            store.reservedQtyKg[i] = 0;
            store.reroutedToStaging[i] = 1;
            store.curNode[i] = findNearestNavNode(navGraph, store.x[i], store.z[i]);
            store.destNode[i] = stagingNode;
            store.targetX[i] = staging.anchorX;
            store.targetZ[i] = staging.anchorZ;
            store.state[i] = WorkerStateCode.MOVE_TO_DEST;
            store.dirtyMask[i] = 1;
            continue;
          }
        }
      }

      store.carryMaterialIdx[i] = -1;
      store.carryKg[i] = 0;
      store.reservedQtyKg[i] = 0;
      store.reservedMaterialIdx[i] = -1;
      store.activeRouteIdx[i] = -1;
      store.state[i] = WorkerStateCode.IDLE;
      store.dirtyMask[i] = 1;
    }
  }
}

/**
 * Combined zero-GC worker logistics tick: dispatch -> locomotion -> transfer.
 */
export function stepWorkerLogistics(
  world: FacilityEcsWorld,
  workers: WorkerSoAStore,
  routes: readonly LogisticsRoute[],
  navGraph: StaticRoadNavGraph,
  dtSec: number,
  ctx: WorkerTransferContext,
): void {
  dispatchIdleWorkers(world, workers, routes, navGraph, ctx.pileStore, {
    workerPpeUnlocked: ctx.workerPpeUnlocked,
    underpaid: ctx.underpaid,
  });
  stepWorkerLocomotion(workers, navGraph, dtSec, ctx.nonMotorSpeedMult ?? 1.0);
  stepWorkerTransfers(world, workers, routes, navGraph, dtSec, ctx);
}

/**
 * Phase G2: Triggers Peluit Mandor ([V]) centered at `(px, pz)` within `radiusM`.
 * Instantly wakes SLACKING_WARUNG workers and applies +25% speed buff for `buffSec`.
 */
export function triggerMandorWhistle(
  store: WorkerSoAStore,
  px: number,
  pz: number,
  radiusM = WHISTLE_RADIUS_M,
  buffSec = WHISTLE_BUFF_SEC,
): { wokenCount: number; buffedCount: number } {
  const rSq = radiusM * radiusM;
  let wokenCount = 0;
  let buffedCount = 0;

  for (let i = 0; i < store.count; i++) {
    if (!store.alive[i]) continue;
    const dx = store.x[i] - px;
    const dz = store.z[i] - pz;
    if (dx * dx + dz * dz > rSq) continue;

    store.whistleBuffSec[i] = Math.max(store.whistleBuffSec[i], buffSec);
    buffedCount += 1;

    if (store.state[i] === WorkerStateCode.SLACKING_WARUNG) {
      store.stamina[i] = 100;
      store.actionTimerSec[i] = 0;
      store.state[i] = WorkerStateCode.IDLE;
      store.dirtyMask[i] = 1;
      wokenCount += 1;
    }
  }

  return { wokenCount, buffedCount };
}

/**
 * Phase G2: Player manually repairs the nearest CART_FLAT_TIRE worker within `radiusM` via [E].
 * Returns repaired worker index or -1 if none in range.
 */
export function repairWorkerFlatTire(
  store: WorkerSoAStore,
  px: number,
  pz: number,
  radiusM = 7.0,
): number {
  const rSq = radiusM * radiusM;
  let bestIdx = -1;
  let bestDistSq = rSq;

  for (let i = 0; i < store.count; i++) {
    if (!store.alive[i] || store.state[i] !== WorkerStateCode.CART_FLAT_TIRE) continue;
    const dx = store.x[i] - px;
    const dz = store.z[i] - pz;
    const dSq = dx * dx + dz * dz;
    if (dSq <= bestDistSq) {
      bestDistSq = dSq;
      bestIdx = i;
    }
  }

  if (bestIdx >= 0) {
    store.actionTimerSec[bestIdx] = 0;
    store.state[bestIdx] =
      store.carryKg[bestIdx] > MASS_EPSILON
        ? WorkerStateCode.MOVE_TO_DEST
        : WorkerStateCode.IDLE;
    store.dirtyMask[bestIdx] = 1;
  }

  return bestIdx;
}

/**
 * Phase G2: Deducts daily worker wages & coffee allowance without ever making Rupiah negative.
 * If balance is insufficient, shortfall=true and idle workers may slack at Warung Kopi.
 */
export function applyDailyWorkerWages(
  rupiah: number,
  store: WorkerSoAStore,
  wagePerWorker = WORKER_DAILY_WAGE_RP,
): { paidRp: number; nextRupiah: number; shortfall: boolean; slackingTriggered: number } {
  let aliveCount = 0;
  for (let i = 0; i < store.count; i++) {
    if (store.alive[i]) aliveCount += 1;
  }
  const safeBalance = Math.max(0, Math.round(rupiah));
  const totalDue = aliveCount * wagePerWorker;
  if (aliveCount === 0 || totalDue <= 0) {
    return { paidRp: 0, nextRupiah: safeBalance, shortfall: false, slackingTriggered: 0 };
  }

  if (safeBalance >= totalDue) {
    return {
      paidRp: totalDue,
      nextRupiah: safeBalance - totalDue,
      shortfall: false,
      slackingTriggered: 0,
    };
  }

  // Never go negative: pay whatever is left and trigger satirical slacking
  let slackingTriggered = 0;
  for (let i = 0; i < store.count; i++) {
    if (!store.alive[i]) continue;
    if (store.state[i] === WorkerStateCode.IDLE || store.state[i] === WorkerStateCode.RESTING) {
      store.state[i] = WorkerStateCode.SLACKING_WARUNG;
      store.actionTimerSec[i] = SLACKING_TIMEOUT_SEC;
      store.dirtyMask[i] = 1;
      slackingTriggered += 1;
    }
  }
  return {
    paidRp: safeBalance,
    nextRupiah: 0,
    shortfall: true,
    slackingTriggered,
  };
}

/** Serializes worker pool & routes into a compact JSON-safe snapshot. */
export function serializeLogisticsState(
  workers: WorkerSoAStore,
  routes: readonly LogisticsRoute[],
): SerializedLogisticsState {
  const outWorkers: SerializedWorkerSnapshot[] = [];
  for (let i = 0; i < workers.count; i++) {
    if (!workers.alive[i]) continue;
    outWorkers.push({
      vehicleTier: workers.vehicleTier[i] as WorkerVehicleTier,
      x: workers.x[i],
      z: workers.z[i],
      stamina: workers.stamina[i],
      assignedRouteIdx: workers.assignedRouteIdx[i],
    });
  }
  return {
    routes: routes.map((r) => ({ ...r, materialFilter: [...r.materialFilter] })),
    workers: outWorkers,
  };
}

/** Hydrates worker pool & routes from a serialized snapshot. */
export function hydrateLogisticsState(
  serialized?: SerializedLogisticsState | null,
  capacity = 256,
): { workers: WorkerSoAStore; routes: LogisticsRoute[] } {
  const workers = createWorkerSoAStore(capacity);
  const routes: LogisticsRoute[] = [];
  if (!serialized) return { workers, routes };

  for (let r = 0; r < serialized.routes.length; r++) {
    routes.push({
      ...serialized.routes[r],
      materialFilter: [...serialized.routes[r].materialFilter],
    });
  }
  for (let i = 0; i < serialized.workers.length; i++) {
    const w = serialized.workers[i];
    spawnWorker(workers, {
      vehicleTier: w.vehicleTier,
      x: w.x,
      z: w.z,
      stamina: w.stamina,
      assignedRouteIdx: w.assignedRouteIdx,
    });
  }
  return { workers, routes };
}
