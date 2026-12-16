import { DEFAULT_WORLD_TUNING } from './config/gameConfig';
import { PHASE1_ACTIVE_WASTE } from './config/wasteCatalog';
import { WORLD_ZONES, type WasteItemDef, type WorldTuningConfig } from './types';

export interface PileStoreOptions {
  initialCapacity?: number;
  tuning?: Partial<WorldTuningConfig>;
  dumpRateKgPerSec?: number;
  rng?: () => number;
}

export interface SpawnObjectOptions {
  vx?: number;
  vy?: number;
  vz?: number;
  rotY?: number;
  scale?: number;
  radius?: number;
  asleep?: boolean;
  uid?: string;
}

export interface RemovedPileItem {
  itemId: string;
  x: number;
  y: number;
  z: number;
  weightKg: number;
}

export interface PileSurfaceSample {
  surfaceY: number;
  depth: number;
  hasSharp: boolean;
}

const DEFAULT_INITIAL_CAPACITY = 16384;
const DEFAULT_DUMP_RATE_KG_PER_SEC = 2100;
const GRAVITY = -16.0;
const DAMPING = 0.94;
const SLEEP_DURATION_SEC = 0.35;
const MAX_SUBSTEP_DT = 0.05;
const MAX_STEP_DISPLACEMENT = 0.45;
const MAX_NEIGHBOR_CHECKS = 24;

// Landfill playable footprint & bounds
const MOUNTAIN_MIN_X = -14.5;
const MOUNTAIN_MAX_X = 8.5;
const MOUNTAIN_MIN_Z = -23.5;
const MOUNTAIN_MAX_Z = -1.6;

const LANDFILL_MIN_X = -15.5;
const LANDFILL_MAX_X = 9.2;
const LANDFILL_MIN_Z = -25.0;
const LANDFILL_MAX_Z = -0.9;

// 3D Spatial Hash Grid bounds (covers full landfill with headroom)
const GRID_MIN_X = -17.0;
const GRID_MAX_X = 11.0;
const GRID_MIN_Y = 0.0;
const GRID_MAX_Y = 12.0;
const GRID_MIN_Z = -26.5;
const GRID_MAX_Z = 2.0;

// Precomputed lookup tables for PHASE1_ACTIVE_WASTE
const ITEM_ID_TO_TYPE_IDX: Readonly<Record<string, number>> = Object.fromEntries(
  PHASE1_ACTIVE_WASTE.map((item, idx) => [item.id, idx]),
);

const TYPE_WEIGHT_KG = Float32Array.from(PHASE1_ACTIVE_WASTE, (item) => item.unitWeightKg);
const TYPE_IS_SHARP = Uint8Array.from(PHASE1_ACTIVE_WASTE, (item) =>
  item.tags.includes('Sharp') ? 1 : 0,
);
const PET_CLEAR_TYPE_IDX = ITEM_ID_TO_TYPE_IDX['plastic_pet_clear'] ?? 0;

// Balanced realistic Bantar Gebang mix (~2.15 kg/object avg => 4200 objs ≈ 9.0 tons, 7t dump ≈ 3250 objs)
const PILE_SPAWN_WEIGHTS: ReadonlyArray<{ typeIdx: number; weight: number }> = [
  { typeIdx: ITEM_ID_TO_TYPE_IDX['plastic_pet_clear'] ?? 0, weight: 14 },
  { typeIdx: ITEM_ID_TO_TYPE_IDX['paper_cardboard'] ?? 0, weight: 14 },
  { typeIdx: ITEM_ID_TO_TYPE_IDX['plastic_pet_dirty'] ?? 0, weight: 10 },
  { typeIdx: ITEM_ID_TO_TYPE_IDX['organic_veg'] ?? 0, weight: 16 },
  { typeIdx: ITEM_ID_TO_TYPE_IDX['plastic_sachet'] ?? 0, weight: 7 },
  { typeIdx: ITEM_ID_TO_TYPE_IDX['textile_clothes'] ?? 0, weight: 9 },
  { typeIdx: ITEM_ID_TO_TYPE_IDX['metal_aluminum'] ?? 0, weight: 8 },
  { typeIdx: ITEM_ID_TO_TYPE_IDX['organic_bone'] ?? 0, weight: 8 },
  { typeIdx: ITEM_ID_TO_TYPE_IDX['metal_iron'] ?? 0, weight: 7 },
  { typeIdx: ITEM_ID_TO_TYPE_IDX['glass_shards'] ?? 0, weight: 7 },
];

const TOTAL_PILE_SPAWN_WEIGHT = PILE_SPAWN_WEIGHTS.reduce((sum, entry) => sum + entry.weight, 0);

const FACILITY_ZONES = Object.values(WORLD_ZONES);

function clamp(value: number, min: number, max: number): number {
  return value < min ? min : value > max ? max : value;
}

function pickWeightedTypeIdx(rng: () => number): number {
  let roll = rng() * TOTAL_PILE_SPAWN_WEIGHT;
  for (let i = 0; i < PILE_SPAWN_WEIGHTS.length; i++) {
    roll -= PILE_SPAWN_WEIGHTS[i].weight;
    if (roll <= 0) {
      return PILE_SPAWN_WEIGHTS[i].typeIdx;
    }
  }
  return PILE_SPAWN_WEIGHTS[0].typeIdx;
}

/**
 * Analytical Bantar Gebang mountain silhouette surface elevation at (x, z).
 * Front edge (z ≈ -1.6..-5) stays lower (0.3..1.4m); mid-to-back (z ≈ -6..-23.5)
 * rises organically in layered trash peaks up to ~6.5m tall.
 */
function sampleMountainSurfaceY(x: number, z: number): number {
  const depthT = clamp((MOUNTAIN_MAX_Z - z) / (MOUNTAIN_MAX_Z - MOUNTAIN_MIN_Z), 0, 1);
  const centerX = -3.0;
  const latNorm = (x - centerX) / 12.2;
  const lateral = clamp(1 - latNorm * latNorm, 0.18, 1.0);

  let y = 0.32 + Math.pow(depthT, 1.15) * 4.8 * Math.pow(lateral, 0.52);

  // Three organic mid-to-back peaks
  const p1dx = (x + 3.5) / 6.8;
  const p1dz = (z + 17.5) / 5.8;
  const p1d = p1dx * p1dx + p1dz * p1dz;
  if (p1d < 1) {
    y += 1.85 * Math.pow(1 - p1d, 1.45);
  }

  const p2dx = (x + 10.2) / 5.4;
  const p2dz = (z + 15.2) / 5.0;
  const p2d = p2dx * p2dx + p2dz * p2dz;
  if (p2d < 1) {
    y += 1.45 * Math.pow(1 - p2d, 1.5);
  }

  const p3dx = (x - 3.6) / 5.2;
  const p3dz = (z + 15.8) / 5.0;
  const p3d = p3dx * p3dx + p3dz * p3dz;
  if (p3d < 1) {
    y += 1.25 * Math.pow(1 - p3d, 1.5);
  }

  // Organic undulation
  y += 0.24 * Math.sin(x * 0.42 + 0.7) * Math.cos(z * 0.48 - 0.5) * (0.35 + depthT * 0.65);

  return clamp(y, 0.3, 6.65);
}

/**
 * Uncapped, growable Struct-of-Arrays (SoA) physical trash pile store.
 * 100% pure TypeScript with zero DOM/Three.js/React/Supabase imports.
 * Uses an intrusive 3D spatial hash linked list + active awake list for O(1) idle cost.
 */
export class PhysicalPileStore {
  public capacity: number;
  public count = 0;

  // Dynamic growable SoA TypedArrays (zero hard cap)
  public x: Float32Array;
  public y: Float32Array;
  public z: Float32Array;
  public prevX: Float32Array;
  public prevY: Float32Array;
  public prevZ: Float32Array;
  public rotY: Float32Array;
  public scale: Float32Array;
  public radius: Float32Array;
  public typeIdx: Uint8Array;
  public alive: Uint8Array;
  public asleep: Uint8Array;
  public sleepTimer: Float32Array;

  // UID tracking & slot reuse
  public uidList: string[];
  public uidToIndex: Map<string, number> = new Map();
  public freeIndices: number[] = [];

  // Live O(1) counters
  public aliveCount = 0;
  public totalWeightKg = 0;
  public dirtyTypeMask = 0;

  // Active awake list
  public awakeIndices: number[] = [];
  private isInAwakeList: Uint8Array;

  // Streaming truck dump state
  public pendingDumpKg = 0;
  public dumpX = -5.5;
  public dumpZ = -4.2;
  public dumpRateKgPerSec: number;

  // Tuning parameters
  private readonly cellSize: number;
  private readonly invCellSize: number;
  private readonly verletSubsteps: number;
  private readonly baseParticleRadius: number;
  private readonly sleepVelocityThreshold: number;
  private readonly rng: () => number;

  // Intrusive 3D spatial hash grid (zero allocations during physics & queries)
  private readonly gridNx: number;
  private readonly gridNy: number;
  private readonly gridNz: number;
  private readonly gridHead: Int32Array;
  private particleCell: Int32Array;
  private cellPrev: Int32Array;
  private cellNext: Int32Array;

  private uidCounter = 1;

  constructor(options: PileStoreOptions = {}) {
    const tuning: WorldTuningConfig = {
      ...DEFAULT_WORLD_TUNING,
      ...(options.tuning ?? {}),
    };

    this.capacity = Math.max(64, options.initialCapacity ?? DEFAULT_INITIAL_CAPACITY);
    this.dumpRateKgPerSec = options.dumpRateKgPerSec ?? DEFAULT_DUMP_RATE_KG_PER_SEC;
    this.cellSize = Math.max(0.5, tuning.spatialGridCellSize);
    this.invCellSize = 1 / this.cellSize;
    this.verletSubsteps = Math.max(1, Math.floor(tuning.verletSubsteps));
    this.baseParticleRadius = tuning.particleRadius;
    this.sleepVelocityThreshold = tuning.sleepVelocityThreshold;
    this.rng = options.rng ?? Math.random;

    this.x = new Float32Array(this.capacity);
    this.y = new Float32Array(this.capacity);
    this.z = new Float32Array(this.capacity);
    this.prevX = new Float32Array(this.capacity);
    this.prevY = new Float32Array(this.capacity);
    this.prevZ = new Float32Array(this.capacity);
    this.rotY = new Float32Array(this.capacity);
    this.scale = new Float32Array(this.capacity);
    this.radius = new Float32Array(this.capacity);
    this.typeIdx = new Uint8Array(this.capacity);
    this.alive = new Uint8Array(this.capacity);
    this.asleep = new Uint8Array(this.capacity);
    this.sleepTimer = new Float32Array(this.capacity);
    this.isInAwakeList = new Uint8Array(this.capacity);

    this.uidList = new Array<string>(this.capacity).fill('');

    this.gridNx = Math.ceil((GRID_MAX_X - GRID_MIN_X) / this.cellSize);
    this.gridNy = Math.ceil((GRID_MAX_Y - GRID_MIN_Y) / this.cellSize);
    this.gridNz = Math.ceil((GRID_MAX_Z - GRID_MIN_Z) / this.cellSize);
    this.gridHead = new Int32Array(this.gridNx * this.gridNy * this.gridNz).fill(-1);

    this.particleCell = new Int32Array(this.capacity).fill(-1);
    this.cellPrev = new Int32Array(this.capacity).fill(-1);
    this.cellNext = new Int32Array(this.capacity).fill(-1);
  }

  public clearDirtyMask(): void {
    this.dirtyTypeMask = 0;
  }

  public markAllDirty(): void {
    this.dirtyTypeMask = (1 << PHASE1_ACTIVE_WASTE.length) - 1;
  }

  public getItemDefByTypeIdx(tIdx: number): WasteItemDef | undefined {
    return PHASE1_ACTIVE_WASTE[tIdx];
  }

  public getIndexByUid(uid: string): number {
    const idx = this.uidToIndex.get(uid);
    if (idx === undefined || this.alive[idx] === 0) {
      return -1;
    }
    return idx;
  }

  public getParticlePosition(uid: string): { x: number; y: number; z: number } | null {
    const idx = this.getIndexByUid(uid);
    if (idx === -1) return null;
    return {
      x: this.x[idx],
      y: this.y[idx],
      z: this.z[idx],
    };
  }

  /**
   * Doubles SoA capacity cleanly with zero hard cap (16384 -> 32768 -> 65536 -> ...).
   */
  public grow(): void {
    const nextCap = this.capacity * 2;

    const growFloat = (src: Float32Array): Float32Array => {
      const dst = new Float32Array(nextCap);
      dst.set(src);
      return dst;
    };

    const growUint8 = (src: Uint8Array): Uint8Array => {
      const dst = new Uint8Array(nextCap);
      dst.set(src);
      return dst;
    };

    const growInt32 = (src: Int32Array): Int32Array => {
      const dst = new Int32Array(nextCap).fill(-1);
      dst.set(src);
      return dst;
    };

    this.x = growFloat(this.x);
    this.y = growFloat(this.y);
    this.z = growFloat(this.z);
    this.prevX = growFloat(this.prevX);
    this.prevY = growFloat(this.prevY);
    this.prevZ = growFloat(this.prevZ);
    this.rotY = growFloat(this.rotY);
    this.scale = growFloat(this.scale);
    this.radius = growFloat(this.radius);
    this.typeIdx = growUint8(this.typeIdx);
    this.alive = growUint8(this.alive);
    this.asleep = growUint8(this.asleep);
    this.sleepTimer = growFloat(this.sleepTimer);
    this.isInAwakeList = growUint8(this.isInAwakeList);

    this.particleCell = growInt32(this.particleCell);
    this.cellPrev = growInt32(this.cellPrev);
    this.cellNext = growInt32(this.cellNext);

    const oldLen = this.uidList.length;
    this.uidList.length = nextCap;
    for (let i = oldLen; i < nextCap; i++) {
      this.uidList[i] = '';
    }

    this.capacity = nextCap;
  }

  /**
   * Spawns a single real physical trash object into the SoA store.
   * Reuses freed slots when available and grows dynamically when full.
   */
  public spawnObject(
    itemIdOrTypeIdx: string | number,
    px: number,
    py: number,
    pz: number,
    opts: SpawnObjectOptions = {},
  ): number {
    const tIdx =
      typeof itemIdOrTypeIdx === 'number'
        ? clamp(itemIdOrTypeIdx, 0, PHASE1_ACTIVE_WASTE.length - 1)
        : (ITEM_ID_TO_TYPE_IDX[itemIdOrTypeIdx] ?? 0);

    let idx: number;
    if (this.freeIndices.length > 0) {
      idx = this.freeIndices.pop()!;
    } else {
      if (this.count >= this.capacity) {
        this.grow();
      }
      idx = this.count++;
    }

    const scaleVal = opts.scale ?? 0.85 + this.rng() * 0.3;
    const radiusVal = opts.radius ?? this.baseParticleRadius * (0.85 + (scaleVal - 0.85) * 0.6);
    const rotYVal = opts.rotY ?? this.rng() * Math.PI * 2;
    const isAsleep = opts.asleep ?? false;
    const subDt = 1 / (60 * this.verletSubsteps);
    const vx = opts.vx ?? 0;
    const vy = opts.vy ?? 0;
    const vz = opts.vz ?? 0;

    this.x[idx] = px;
    this.y[idx] = py;
    this.z[idx] = pz;
    this.prevX[idx] = isAsleep ? px : px - vx * subDt;
    this.prevY[idx] = isAsleep ? py : py - vy * subDt;
    this.prevZ[idx] = isAsleep ? pz : pz - vz * subDt;
    this.rotY[idx] = rotYVal;
    this.scale[idx] = scaleVal;
    this.radius[idx] = radiusVal;
    this.typeIdx[idx] = tIdx;
    this.alive[idx] = 1;
    this.asleep[idx] = isAsleep ? 1 : 0;
    this.sleepTimer[idx] = 0;

    const uid = opts.uid ?? `pile_${this.uidCounter++}`;
    this.uidList[idx] = uid;
    this.uidToIndex.set(uid, idx);

    this.gridInsert(idx);

    if (!isAsleep && this.isInAwakeList[idx] === 0) {
      this.isInAwakeList[idx] = 1;
      this.awakeIndices.push(idx);
    }

    this.aliveCount += 1;
    this.totalWeightKg += TYPE_WEIGHT_KG[tIdx];
    this.dirtyTypeMask |= 1 << tIdx;

    return idx;
  }

  /**
   * Populates the towering Bantar Gebang mountain made 100% of real individual pickable objects.
   * Pre-settled (asleep = 1) for < 25ms startup and 0 ms/frame idle cost.
   */
  public populateInitialMountain(targetCount = 4200, rng: () => number = this.rng): void {
    const frontQuota = Math.floor(targetCount * 0.24);

    for (let i = 0; i < targetCount; i++) {
      const isFront = i < frontQuota;
      let px: number;
      let pz: number;
      let tIdx: number;

      if (isFront) {
        // Front edge: x ∈ [-13.5, 7.8], z ∈ [-5.2, -1.6]
        px = -13.5 + rng() * 21.3;
        pz = -5.2 + rng() * 3.6;
        // Generous clear PET mixed right into front edge so Tier 1 bare-hands starts fun immediately
        tIdx = rng() < 0.28 ? PET_CLEAR_TYPE_IDX : pickWeightedTypeIdx(rng);
      } else {
        // Mid-to-back towering mountain: x ∈ [-14.5, 8.5], z ∈ [-23.5, -4.6]
        px = MOUNTAIN_MIN_X + rng() * (MOUNTAIN_MAX_X - MOUNTAIN_MIN_X);
        // Slightly denser distribution toward mid/back peaks
        const zT = Math.pow(rng(), 0.88);
        pz = -4.6 - zT * (23.5 - 4.6);
        tIdx = pickWeightedTypeIdx(rng);
      }

      const scaleVal = 0.82 + rng() * 0.36;
      const radiusVal = this.baseParticleRadius * (0.85 + (scaleVal - 0.82) * 0.55);
      const minFloorY = radiusVal * 0.65;
      const surfaceY = sampleMountainSurfaceY(px, pz);

      let py: number;
      if (isFront) {
        // Front edge stays lower (0.3..1.4m)
        const frontCap = clamp(surfaceY, 0.3, 1.4);
        py = minFloorY + Math.pow(rng(), 0.65) * Math.max(0.08, frontCap - minFloorY);
      } else if (rng() < 0.58) {
        // Outer crust layer forming the towering ~6.5m silhouette
        py = Math.max(minFloorY, surfaceY * (0.76 + rng() * 0.24));
      } else {
        // Interior layers so excavating reveals real trash underneath
        py = minFloorY + rng() * Math.max(0.1, surfaceY * 0.8 - minFloorY);
      }

      this.spawnObject(tIdx, px, py, pz, {
        rotY: rng() * Math.PI * 2,
        scale: scaleVal,
        radius: radiusVal,
        asleep: true,
      });
    }
  }

  /**
   * Queues an exact weight (e.g. 7000 kg = 7 tons) to stream into the pile as real physical objects.
   */
  public queueTruckDump(targetKg: number, dumpX: number, dumpZ: number): void {
    if (targetKg <= 0) return;
    this.pendingDumpKg += targetKg;
    this.dumpX = clamp(dumpX, LANDFILL_MIN_X + 1.0, LANDFILL_MAX_X - 1.0);
    this.dumpZ = clamp(dumpZ, LANDFILL_MIN_Z + 1.0, LANDFILL_MAX_Z - 1.0);
  }

  /**
   * Wakes nearby asleep particles so upper trash tumbles down when supporting items are picked,
   * the player walks through, or a truck dumps overhead.
   */
  public wakeRadius(wx: number, wz: number, searchRadius: number): void {
    const rSq = searchRadius * searchRadius;
    const minCx = this.worldToCellX(wx - searchRadius);
    const maxCx = this.worldToCellX(wx + searchRadius);
    const minCz = this.worldToCellZ(wz - searchRadius);
    const maxCz = this.worldToCellZ(wz + searchRadius);

    for (let cz = minCz; cz <= maxCz; cz++) {
      for (let cx = minCx; cx <= maxCx; cx++) {
        for (let cy = 0; cy < this.gridNy; cy++) {
          let idx = this.gridHead[this.cellIndex(cx, cy, cz)];
          while (idx !== -1) {
            const next = this.cellNext[idx];
            if (this.alive[idx] === 1 && this.asleep[idx] === 1) {
              const dx = this.x[idx] - wx;
              const dz = this.z[idx] - wz;
              if (dx * dx + dz * dz <= rSq) {
                this.asleep[idx] = 0;
                this.sleepTimer[idx] = 0;
                if (this.isInAwakeList[idx] === 0) {
                  this.isInAwakeList[idx] = 1;
                  this.awakeIndices.push(idx);
                }
              }
            }
            idx = next;
          }
        }
      }
    }
  }

  /**
   * Removes a picked item by UID, frees its SoA slot for reuse, decrements O(1) counters,
   * sets dirtyTypeMask, and wakes local neighbors so upper trash tumbles down.
   */
  public removeByUid(uid: string): RemovedPileItem | null {
    const idx = this.uidToIndex.get(uid);
    if (idx === undefined || this.alive[idx] === 0) {
      return null;
    }

    const rx = this.x[idx];
    const ry = this.y[idx];
    const rz = this.z[idx];
    const tIdx = this.typeIdx[idx];
    const itemDef = PHASE1_ACTIVE_WASTE[tIdx];
    const weightKg = TYPE_WEIGHT_KG[tIdx];

    this.gridRemove(idx);
    this.alive[idx] = 0;
    this.asleep[idx] = 1;
    this.sleepTimer[idx] = 0;
    this.uidToIndex.delete(uid);
    this.uidList[idx] = '';
    this.freeIndices.push(idx);

    this.aliveCount = Math.max(0, this.aliveCount - 1);
    this.totalWeightKg = Math.max(0, this.totalWeightKg - weightKg);
    this.dirtyTypeMask |= 1 << tIdx;

    this.wakeRadius(rx, rz, 1.9);

    return {
      itemId: itemDef.id,
      x: rx,
      y: ry,
      z: rz,
      weightKg,
    };
  }

  /**
   * O(1) local spatial query returning closest alive particle indices within radius.
   */
  public queryNearbyIndices(wx: number, wz: number, searchRadius: number, maxResults = 36): number[] {
    if (searchRadius <= 0 || this.aliveCount === 0) {
      return [];
    }

    const rSq = searchRadius * searchRadius;
    const minCx = this.worldToCellX(wx - searchRadius);
    const maxCx = this.worldToCellX(wx + searchRadius);
    const minCz = this.worldToCellZ(wz - searchRadius);
    const maxCz = this.worldToCellZ(wz + searchRadius);

    const hits: Array<{ idx: number; distSq: number }> = [];

    for (let cz = minCz; cz <= maxCz; cz++) {
      for (let cx = minCx; cx <= maxCx; cx++) {
        for (let cy = 0; cy < this.gridNy; cy++) {
          let idx = this.gridHead[this.cellIndex(cx, cy, cz)];
          while (idx !== -1) {
            if (this.alive[idx] === 1) {
              const dx = this.x[idx] - wx;
              const dz = this.z[idx] - wz;
              const distSq = dx * dx + dz * dz;
              if (distSq <= rSq) {
                hits.push({ idx, distSq });
              }
            }
            idx = this.cellNext[idx];
          }
        }
      }
    }

    hits.sort((a, b) => a.distSq - b.distSq);
    const limit = Math.min(maxResults, hits.length);
    const result = new Array<number>(limit);
    for (let i = 0; i < limit; i++) {
      result[i] = hits[i].idx;
    }
    return result;
  }

  /**
   * Queries local spatial grid column for walkable surface elevation, pile depth,
   * and whether any Sharp waste item is present underfoot.
   */
  public getSurfaceAt(wx: number, wz: number): PileSurfaceSample {
    const sampleRadius = 0.95;
    const rSq = sampleRadius * sampleRadius;
    const sharpRSq = 1.1 * 1.1;

    const minCx = this.worldToCellX(wx - 1.1);
    const maxCx = this.worldToCellX(wx + 1.1);
    const minCz = this.worldToCellZ(wz - 1.1);
    const maxCz = this.worldToCellZ(wz + 1.1);

    let maxSurfaceY = 0;
    let hasSharp = false;

    for (let cz = minCz; cz <= maxCz; cz++) {
      for (let cx = minCx; cx <= maxCx; cx++) {
        for (let cy = 0; cy < this.gridNy; cy++) {
          let idx = this.gridHead[this.cellIndex(cx, cy, cz)];
          while (idx !== -1) {
            if (this.alive[idx] === 1) {
              const dx = this.x[idx] - wx;
              const dz = this.z[idx] - wz;
              const distSq = dx * dx + dz * dz;
              if (distSq <= rSq) {
                const topY = this.y[idx] + this.radius[idx] * 0.55;
                if (topY > maxSurfaceY) {
                  maxSurfaceY = topY;
                }
              }
              if (!hasSharp && distSq <= sharpRSq && TYPE_IS_SHARP[this.typeIdx[idx]] === 1) {
                hasSharp = true;
              }
            }
            idx = this.cellNext[idx];
          }
        }
      }
    }

    return {
      surfaceY: maxSurfaceY,
      depth: maxSurfaceY,
      hasSharp,
    };
  }

  /**
   * Steps truck dump streaming and Verlet physics ONLY for awake particles.
   * When awakeIndices.length === 0 && pendingDumpKg <= 0, does ZERO work (0 ms).
   */
  public step(dt: number): void {
    if (dt <= 0) return;
    if (this.awakeIndices.length === 0 && this.pendingDumpKg <= 0) {
      return;
    }

    // 1. Stream queued truck dump weight as real physical cascading objects
    if (this.pendingDumpKg > 0) {
      let kgBudget = Math.min(this.pendingDumpKg, this.dumpRateKgPerSec * dt);
      let spawnedThisStep = 0;

      while (kgBudget > 0 && this.pendingDumpKg > 0) {
        const tIdx = pickWeightedTypeIdx(this.rng);
        const angle = this.rng() * Math.PI * 2;
        const spread = Math.sqrt(this.rng()) * 1.35;
        const sx = clamp(
          this.dumpX + Math.cos(angle) * spread,
          LANDFILL_MIN_X + 0.5,
          LANDFILL_MAX_X - 0.5,
        );
        const sz = clamp(
          this.dumpZ + Math.sin(angle) * spread,
          LANDFILL_MIN_Z + 0.5,
          LANDFILL_MAX_Z - 0.5,
        );
        const sy = 3.6 + (this.rng() - 0.25) * 0.9;

        // Outward cascade velocity so Verlet shoots items tumbling down the pile
        const speed = 1.6 + this.rng() * 2.8;
        const vx = Math.cos(angle) * speed;
        const vz = Math.sin(angle) * speed + 0.55;
        const vy = -0.8 - this.rng() * 1.2;

        this.spawnObject(tIdx, sx, sy, sz, {
          vx,
          vy,
          vz,
          asleep: false,
        });

        const unitKg = TYPE_WEIGHT_KG[tIdx];
        kgBudget -= unitKg;
        this.pendingDumpKg -= unitKg;
        spawnedThisStep++;
      }

      if (this.pendingDumpKg < 0) {
        this.pendingDumpKg = 0;
      }

      if (spawnedThisStep > 0) {
        this.wakeRadius(this.dumpX, this.dumpZ, 2.4);
      }
    }

    if (this.awakeIndices.length === 0) {
      return;
    }

    // 2. Verlet integration + 3D spatial hash sphere separation + analytical SDF
    const physDt = Math.min(dt, MAX_SUBSTEP_DT);
    const subDt = physDt / this.verletSubsteps;
    const subDtSq = subDt * subDt;
    const invSubDt = 1 / subDt;

    const awakeList = this.awakeIndices;
    const xArr = this.x;
    const yArr = this.y;
    const zArr = this.z;
    const prevXArr = this.prevX;
    const prevYArr = this.prevY;
    const prevZArr = this.prevZ;
    const radArr = this.radius;
    const aliveArr = this.alive;
    const asleepArr = this.asleep;
    const typeArr = this.typeIdx;

    for (let sub = 0; sub < this.verletSubsteps; sub++) {
      // 2a. Verlet integration
      for (let a = 0; a < awakeList.length; a++) {
        const i = awakeList[a];
        if (aliveArr[i] === 0) continue;

        let vx = (xArr[i] - prevXArr[i]) * DAMPING;
        let vy = (yArr[i] - prevYArr[i]) * DAMPING;
        let vz = (zArr[i] - prevZArr[i]) * DAMPING;

        const dispSq = vx * vx + vy * vy + vz * vz;
        if (dispSq > MAX_STEP_DISPLACEMENT * MAX_STEP_DISPLACEMENT) {
          const inv = MAX_STEP_DISPLACEMENT / Math.sqrt(dispSq);
          vx *= inv;
          vy *= inv;
          vz *= inv;
        }

        prevXArr[i] = xArr[i];
        prevYArr[i] = yArr[i];
        prevZArr[i] = zArr[i];

        xArr[i] += vx;
        yArr[i] += vy + GRAVITY * subDtSq;
        zArr[i] += vz;
      }

      // 2b. 3D spatial hash neighbor sphere separation
      for (let a = 0; a < awakeList.length; a++) {
        const i = awakeList[a];
        if (aliveArr[i] === 0) continue;

        const ix = xArr[i];
        const iy = yArr[i];
        const iz = zArr[i];
        const ir = radArr[i];

        const cx0 = this.worldToCellX(ix);
        const cy0 = this.worldToCellY(iy);
        const cz0 = this.worldToCellZ(iz);

        const minCx = cx0 > 0 ? cx0 - 1 : 0;
        const maxCx = cx0 < this.gridNx - 1 ? cx0 + 1 : this.gridNx - 1;
        const minCy = cy0 > 0 ? cy0 - 1 : 0;
        const maxCy = cy0 < this.gridNy - 1 ? cy0 + 1 : this.gridNy - 1;
        const minCz = cz0 > 0 ? cz0 - 1 : 0;
        const maxCz = cz0 < this.gridNz - 1 ? cz0 + 1 : this.gridNz - 1;

        let checks = 0;

        for (let cz = minCz; cz <= maxCz && checks < MAX_NEIGHBOR_CHECKS; cz++) {
          for (let cy = minCy; cy <= maxCy && checks < MAX_NEIGHBOR_CHECKS; cy++) {
            for (let cx = minCx; cx <= maxCx && checks < MAX_NEIGHBOR_CHECKS; cx++) {
              let j = this.gridHead[this.cellIndex(cx, cy, cz)];
              while (j !== -1 && checks < MAX_NEIGHBOR_CHECKS) {
                if (j !== i && aliveArr[j] === 1) {
                  checks++;
                  let dx = xArr[i] - xArr[j];
                  let dy = yArr[i] - yArr[j];
                  let dz = zArr[i] - zArr[j];
                  const minDist = (ir + radArr[j]) * 0.88;
                  const distSq = dx * dx + dy * dy + dz * dz;

                  if (distSq < minDist * minDist) {
                    let dist: number;
                    if (distSq < 1e-6) {
                      dx = ((i & 7) - 3.5) * 0.01;
                      dy = 0.02;
                      dz = ((j & 7) - 3.5) * 0.01;
                      dist = Math.sqrt(dx * dx + dy * dy + dz * dz);
                    } else {
                      dist = Math.sqrt(distSq);
                    }

                    const overlap = (minDist - dist) * 0.52;
                    const invDist = 1 / dist;
                    const nx = dx * invDist;
                    const ny = dy * invDist;
                    const nz = dz * invDist;

                    if (asleepArr[j] === 1) {
                      xArr[i] += nx * overlap * 0.92;
                      yArr[i] += ny * overlap * 0.92;
                      zArr[i] += nz * overlap * 0.92;
                      // Tangential friction when resting on asleep pile
                      if (ny > 0.25) {
                        prevXArr[i] += (xArr[i] - prevXArr[i]) * 0.28;
                        prevZArr[i] += (zArr[i] - prevZArr[i]) * 0.28;
                      }
                    } else {
                      const half = overlap * 0.5;
                      xArr[i] += nx * half;
                      yArr[i] += ny * half;
                      zArr[i] += nz * half;
                      xArr[j] -= nx * half;
                      yArr[j] -= ny * half;
                      zArr[j] -= nz * half;
                    }
                  }
                }
                j = this.cellNext[j];
              }
            }
          }
        }
      }

      // 2c. Analytical Environment SDF + spatial grid cell update + dirty mask
      for (let a = 0; a < awakeList.length; a++) {
        const i = awakeList[a];
        if (aliveArr[i] === 0) continue;

        const r = radArr[i];
        const minY = r * 0.65;
        if (yArr[i] < minY) {
          yArr[i] = minY;
          prevXArr[i] += (xArr[i] - prevXArr[i]) * 0.35;
          prevZArr[i] += (zArr[i] - prevZArr[i]) * 0.35;
        }

        if (xArr[i] < LANDFILL_MIN_X) {
          xArr[i] = LANDFILL_MIN_X;
          prevXArr[i] = xArr[i];
        } else if (xArr[i] > LANDFILL_MAX_X) {
          xArr[i] = LANDFILL_MAX_X;
          prevXArr[i] = xArr[i];
        }

        if (zArr[i] < LANDFILL_MIN_Z) {
          zArr[i] = LANDFILL_MIN_Z;
          prevZArr[i] = zArr[i];
        } else if (zArr[i] > LANDFILL_MAX_Z) {
          zArr[i] = LANDFILL_MAX_Z;
          prevZArr[i] = zArr[i];
        }

        // Keep particles outside facility pads (WORLD_ZONES)
        for (let zIdx = 0; zIdx < FACILITY_ZONES.length; zIdx++) {
          const zone = FACILITY_ZONES[zIdx];
          const dx = xArr[i] - zone.x;
          const dz = zArr[i] - zone.z;
          const padR = zone.radius + r;
          const dSq = dx * dx + dz * dz;
          if (dSq < padR * padR) {
            const dist = dSq > 1e-6 ? Math.sqrt(dSq) : 1;
            const push = padR / dist;
            xArr[i] = zone.x + (dSq > 1e-6 ? dx * push : 0);
            zArr[i] = zone.z + (dSq > 1e-6 ? dz * push : -padR);
          }
        }

        this.gridUpdate(i);
        this.dirtyTypeMask |= 1 << typeArr[i];
      }
    }

    // 3. Sleep check with O(1) swap-and-pop removal from awakeIndices
    const sleepThreshSq = this.sleepVelocityThreshold * this.sleepVelocityThreshold;
    let writeIdx = 0;
    for (let a = 0; a < awakeList.length; a++) {
      const i = awakeList[a];
      if (aliveArr[i] === 0) {
        this.isInAwakeList[i] = 0;
        continue;
      }

      const vx = (xArr[i] - prevXArr[i]) * invSubDt;
      const vy = (yArr[i] - prevYArr[i]) * invSubDt;
      const vz = (zArr[i] - prevZArr[i]) * invSubDt;
      const speedSq = vx * vx + vy * vy + vz * vz;

      if (speedSq < sleepThreshSq) {
        this.sleepTimer[i] += physDt;
        if (this.sleepTimer[i] >= SLEEP_DURATION_SEC) {
          asleepArr[i] = 1;
          prevXArr[i] = xArr[i];
          prevYArr[i] = yArr[i];
          prevZArr[i] = zArr[i];
          this.isInAwakeList[i] = 0;
          continue;
        }
      } else {
        this.sleepTimer[i] = 0;
      }

      awakeList[writeIdx++] = i;
    }
    awakeList.length = writeIdx;
  }

  private worldToCellX(wx: number): number {
    return clamp(Math.floor((wx - GRID_MIN_X) * this.invCellSize), 0, this.gridNx - 1);
  }

  private worldToCellY(wy: number): number {
    return clamp(Math.floor((wy - GRID_MIN_Y) * this.invCellSize), 0, this.gridNy - 1);
  }

  private worldToCellZ(wz: number): number {
    return clamp(Math.floor((wz - GRID_MIN_Z) * this.invCellSize), 0, this.gridNz - 1);
  }

  private cellIndex(cx: number, cy: number, cz: number): number {
    return (cz * this.gridNy + cy) * this.gridNx + cx;
  }

  private computeParticleCell(idx: number): number {
    return this.cellIndex(
      this.worldToCellX(this.x[idx]),
      this.worldToCellY(this.y[idx]),
      this.worldToCellZ(this.z[idx]),
    );
  }

  private gridInsert(idx: number): void {
    const cell = this.computeParticleCell(idx);
    const oldHead = this.gridHead[cell];
    this.particleCell[idx] = cell;
    this.cellPrev[idx] = -1;
    this.cellNext[idx] = oldHead;
    if (oldHead !== -1) {
      this.cellPrev[oldHead] = idx;
    }
    this.gridHead[cell] = idx;
  }

  private gridRemove(idx: number): void {
    const cell = this.particleCell[idx];
    if (cell === -1) return;

    const prev = this.cellPrev[idx];
    const next = this.cellNext[idx];

    if (prev !== -1) {
      this.cellNext[prev] = next;
    } else {
      this.gridHead[cell] = next;
    }

    if (next !== -1) {
      this.cellPrev[next] = prev;
    }

    this.particleCell[idx] = -1;
    this.cellPrev[idx] = -1;
    this.cellNext[idx] = -1;
  }

  private gridUpdate(idx: number): void {
    const newCell = this.computeParticleCell(idx);
    if (newCell === this.particleCell[idx]) return;
    this.gridRemove(idx);
    this.gridInsert(idx);
  }
}
