import { DEFAULT_WORLD_TUNING } from './config/gameConfig';
import { PHASE1_ACTIVE_WASTE } from './config/wasteCatalog';
import type { LandfillPileAdapter } from './ecs/logisticsSystem';
import { DepletableHeightfield, HF_CELL_COUNT, HF_CELL_SIZE, HF_NX, HF_NZ } from './heightfield';
import { type WasteItemDef, type WorldTuningConfig } from './types';
import {
  FIVE_ZONES,
  FIVE_ZONES_1600M,
  sampleZoneElevation,
  WORLD_MAX_X,
  WORLD_MAX_Z,
  WORLD_MIN_X,
  WORLD_MIN_Z,
  ZONA1_FRONT_TOE,
  type LandfillZoneDef,
  type ZoneElevationSample,
} from './worldLayout';
import { WORLD_ZONES } from './types';

export {
  FIVE_ZONES,
  FIVE_ZONES_1600M,
  sampleZoneElevation,
  WORLD_MAX_X,
  WORLD_MAX_Z,
  WORLD_MIN_X,
  WORLD_MIN_Z,
  ZONA1_FRONT_TOE,
  type LandfillZoneDef,
  type ZoneElevationSample,
};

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
  rotX?: number;
  rotY?: number;
  rotZ?: number;
  scale?: number;
  sizeMult?: number;
  variantIdx?: number;
  radius?: number;
  asleep?: boolean;
  occluded?: boolean;
  uid?: string;
  isDumped?: boolean;
  homeCell?: number;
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

export interface PileChunk {
  id: number;
  minX: number;
  minY: number;
  minZ: number;
  maxX: number;
  maxY: number;
  maxZ: number;
  centerX: number;
  centerZ: number;
  zoneIdx: number;
  surfaceIndices: Int32Array;
  surfaceCount: number;
}

const DEFAULT_INITIAL_CAPACITY = 16384;
const DEFAULT_DUMP_RATE_KG_PER_SEC = 2100;
const DEFAULT_CELL_SIZE = 1.6;
const DEFAULT_VERLET_SUBSTEPS = 2;
const MAX_PARTICLE_RADIUS = 0.56;
const VERTICAL_SQUASH = 0.62;
const INV_VERTICAL_SQUASH = 1 / VERTICAL_SQUASH;
const CONTACT_PACK = 0.88;
const FLOOR_Y_MULT = 0.55;
const DEFAULT_GRAVITY = -38.0;
const DEFAULT_VARIANT_COUNT = 4;
const DEFAULT_SIZE_SCALE_MIN = 1.0;
const DEFAULT_SIZE_SCALE_MAX = 4.0;
const HORIZ_DAMPING = 0.96;
const VERT_AIR_DRAG = 0.999;
const SLEEP_DURATION_SEC = 0.3;
const SLEEP_NET_SPEED_THRESHOLD = 0.22;
const FORCE_SLEEP_AGE_SEC = 3.0;
const FORCE_SLEEP_MAX_SPEED = 0.85;
const ROLL_ROTATION_MIN_HORIZ_SPEED = 0.9;
const MAX_SUBSTEP_DT = 0.05;
const MAX_STEP_DISPLACEMENT = 0.45;
const MAX_PUSH_PER_SUBSTEP = 0.06;
const SEPARATION_RELAX = 0.35;
const MAX_WALKABLE_PILE_OFFSET = 2.4;
const MAX_NEIGHBOR_CHECKS = 256;

// Surface-shell tuning (Option B: 28m load / 38m unload hysteresis, 10 items per 4m×4m cell)
export const SHELL_ITEMS_PER_CELL = 10;
export const MAX_SHELL_CAP_PER_CELL = 24;
const AVG_SHELL_ITEM_KG = 4.0;
const MIN_SHELL_ITEM_KG = 0.15;
const DEFAULT_CHUNK_LOAD_RADIUS = 28;
const DEFAULT_CHUNK_UNLOAD_RADIUS = 38;
const MAX_CHUNK_ACTIVATIONS_PER_TICK = 2;

// 3D spatial hash table (65,536 buckets = 256 KB, fits in L2 cache for ~4k–8k active surface items)
const GRID_MIN_X = WORLD_MIN_X;
const GRID_MAX_X = WORLD_MAX_X;
const GRID_MIN_Y = 0.0;
const GRID_MAX_Y = 64.0;
const GRID_MIN_Z = WORLD_MIN_Z;
const GRID_MAX_Z = WORLD_MAX_Z;
const GRID_HASH_BUCKETS = 1 << 16;
const GRID_HASH_MASK = GRID_HASH_BUCKETS - 1;

// 28m × 28m chunks across 1.6 km × 1.1 km
export const CHUNK_SIZE = 28;
const INV_CHUNK_SIZE = 1 / CHUNK_SIZE;
const CHUNK_NX = Math.ceil((GRID_MAX_X - GRID_MIN_X) / CHUNK_SIZE); // 58
const CHUNK_NZ = Math.ceil((GRID_MAX_Z - GRID_MIN_Z) / CHUNK_SIZE); // 40
const CHUNK_COUNT = CHUNK_NX * CHUNK_NZ; // 2,320

const ITEM_ID_TO_TYPE_IDX: Readonly<Record<string, number>> = Object.fromEntries(
  PHASE1_ACTIVE_WASTE.map((item, idx) => [item.id, idx]),
);

const ITEM_RADIUS_BY_ID: Readonly<Record<string, number>> = {
  organic_veg: 0.32,
  organic_bone: 0.29,
  organic_leaves: 0.28,
  organic_wood: 0.36,
  paper_cardboard: 0.34,
  paper_dirty: 0.27,
  textile_clothes: 0.33,
  textile_scrap: 0.29,
  plastic_pet_clear: 0.24,
  plastic_pet_dirty: 0.25,
  plastic_hdpe: 0.31,
  plastic_sachet: 0.24,
  plastic_styrofoam: 0.33,
  plastic_tire: 0.42,
  metal_aluminum: 0.24,
  metal_iron: 0.35,
  metal_aerosol: 0.25,
  glass_bottle: 0.26,
  glass_shards: 0.31,
  hazmat_battery: 0.24,
  hazmat_neon: 0.32,
  hazmat_ewaste: 0.31,
  hazmat_medical: 0.28,
};

export const TYPE_RADIUS: readonly number[] = PHASE1_ACTIVE_WASTE.map(
  (item) => ITEM_RADIUS_BY_ID[item.id] ?? 0.3,
);

const TYPE_WEIGHT_KG = Float32Array.from(PHASE1_ACTIVE_WASTE, (item) => item.unitWeightKg);
const TYPE_IS_SHARP = Uint8Array.from(PHASE1_ACTIVE_WASTE, (item) =>
  item.tags.includes('Sharp') ? 1 : 0,
);
const PET_CLEAR_TYPE_IDX = ITEM_ID_TO_TYPE_IDX['plastic_pet_clear'] ?? 0;

// Real UPST DLH 2025 Bantar Gebang composition weights — FULL 23/23 items active (Phase F)
const PILE_SPAWN_WEIGHTS: ReadonlyArray<{ typeIdx: number; weight: number }> = [
  { typeIdx: ITEM_ID_TO_TYPE_IDX['organic_veg'] ?? 0, weight: 3.3 },
  { typeIdx: ITEM_ID_TO_TYPE_IDX['organic_bone'] ?? 0, weight: 0.7 },
  { typeIdx: ITEM_ID_TO_TYPE_IDX['organic_leaves'] ?? 0, weight: 0.65 },
  { typeIdx: ITEM_ID_TO_TYPE_IDX['organic_wood'] ?? 0, weight: 0.55 },
  { typeIdx: ITEM_ID_TO_TYPE_IDX['paper_cardboard'] ?? 0, weight: 0.55 },
  { typeIdx: ITEM_ID_TO_TYPE_IDX['paper_dirty'] ?? 0, weight: 0.4 },
  { typeIdx: ITEM_ID_TO_TYPE_IDX['textile_clothes'] ?? 0, weight: 0.65 },
  { typeIdx: ITEM_ID_TO_TYPE_IDX['textile_scrap'] ?? 0, weight: 0.35 },
  { typeIdx: ITEM_ID_TO_TYPE_IDX['plastic_pet_clear'] ?? 0, weight: 0.5 },
  { typeIdx: ITEM_ID_TO_TYPE_IDX['plastic_pet_dirty'] ?? 0, weight: 1.5 },
  { typeIdx: ITEM_ID_TO_TYPE_IDX['plastic_hdpe'] ?? 0, weight: 0.6 },
  { typeIdx: ITEM_ID_TO_TYPE_IDX['plastic_sachet'] ?? 0, weight: 1.0 },
  { typeIdx: ITEM_ID_TO_TYPE_IDX['plastic_styrofoam'] ?? 0, weight: 0.35 },
  { typeIdx: ITEM_ID_TO_TYPE_IDX['plastic_tire'] ?? 0, weight: 0.35 },
  { typeIdx: ITEM_ID_TO_TYPE_IDX['metal_aluminum'] ?? 0, weight: 0.25 },
  { typeIdx: ITEM_ID_TO_TYPE_IDX['metal_iron'] ?? 0, weight: 0.4 },
  { typeIdx: ITEM_ID_TO_TYPE_IDX['metal_aerosol'] ?? 0, weight: 0.2 },
  { typeIdx: ITEM_ID_TO_TYPE_IDX['glass_bottle'] ?? 0, weight: 0.25 },
  { typeIdx: ITEM_ID_TO_TYPE_IDX['glass_shards'] ?? 0, weight: 0.25 },
  // Group E: B3 & E-Waste (rarer surface, higher value / risk)
  { typeIdx: ITEM_ID_TO_TYPE_IDX['hazmat_battery'] ?? 0, weight: 0.16 },
  { typeIdx: ITEM_ID_TO_TYPE_IDX['hazmat_neon'] ?? 0, weight: 0.14 },
  { typeIdx: ITEM_ID_TO_TYPE_IDX['hazmat_ewaste'] ?? 0, weight: 0.18 },
  { typeIdx: ITEM_ID_TO_TYPE_IDX['hazmat_medical'] ?? 0, weight: 0.18 },
];

const TOTAL_PILE_SPAWN_WEIGHT = PILE_SPAWN_WEIGHTS.reduce((sum, entry) => sum + entry.weight, 0);
const TYPE_LUT = new Uint8Array(256);
(() => {
  let cursor = 0;
  let acc = 0;
  for (let i = 0; i < PILE_SPAWN_WEIGHTS.length; i++) {
    acc += PILE_SPAWN_WEIGHTS[i].weight;
    const end =
      i === PILE_SPAWN_WEIGHTS.length - 1
        ? 256
        : Math.min(256, Math.round((acc / TOTAL_PILE_SPAWN_WEIGHT) * 256));
    while (cursor < end) {
      TYPE_LUT[cursor++] = PILE_SPAWN_WEIGHTS[i].typeIdx;
    }
  }
})();

const FACILITY_ZONES = Object.values(WORLD_ZONES);

function clamp(value: number, min: number, max: number): number {
  return value < min ? min : value > max ? max : value;
}

/** Deterministic integer hash -> [0, 1) float (zero Math.random, zero allocations). */
function hashFloat01(a: number, b: number, salt: number): number {
  let h = (Math.imul(a | 0, 374761393) + Math.imul(b | 0, 668265263) + Math.imul(salt | 0, 2147483647)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h = h ^ (h >>> 16);
  return (h >>> 0) / 4294967296;
}

function pickWeightedTypeIdx(rng: () => number): number {
  return TYPE_LUT[(rng() * 256) | 0];
}

function parseLazyUid(uid: string): { idx: number; gen: number } | null {
  if (uid.length < 5 || uid.charCodeAt(0) !== 112 /* 'p' */ || uid.charCodeAt(1) !== 95 /* '_' */) {
    return null;
  }
  const sep = uid.indexOf('_', 2);
  if (sep <= 2 || sep >= uid.length - 1) return null;
  const idx = Number(uid.slice(2, sep));
  const gen = Number(uid.slice(sep + 1));
  if (!Number.isInteger(idx) || idx < 0 || !Number.isInteger(gen) || gen < 0) return null;
  return { idx, gen };
}

/**
 * Option B: Depletable Heightfield Core + Chunk-Ring Surface-Shell PhysicalPileStore.
 * - Pure TypeScript (zero DOM / Three.js / React / storage imports).
 * - Only chunks within loadRadius/unloadRadius (28m/38m hysteresis) materialize real Verlet objects.
 * - Distant piles remain dynamic depletable HLOD placeholders reading `this.heightfield`.
 * - Exact mass conservation: `totalWeightKg` never double-counts shell items.
 * - Zero-alloc `stepPhysics` with Int32Array awake lookup and lazy generation-tagged UIDs.
 */
export class PhysicalPileStore {
  public readonly heightfield: DepletableHeightfield;
  /** True after populateInitialPile() / applyHeightfieldDeltas() enables the 5-zone depletable world. */
  public worldEnabled = false;

  public capacity: number;
  public count = 0;

  // Compact SoA TypedArrays
  public x: Float32Array;
  public y: Float32Array;
  public z: Float32Array;
  public rotX: Float32Array;
  public rotY: Float32Array;
  public rotZ: Float32Array;
  public sizeMult: Float32Array;
  /** Aliases sizeMult for backwards compatibility. */
  public scale: Float32Array;
  /** Precomputed `Math.pow(sizeMult, 0.48) * 1.15` (avoids Math.pow inside hot loops). */
  public visScale: Float32Array;
  public radius: Float32Array;
  public typeIdx: Uint8Array;
  public variantIdx: Uint8Array;
  public alive: Uint8Array;
  public asleep: Uint8Array;
  public occluded: Uint8Array;
  /** 1 = spawned by truck dump and not yet compacted into heightfield. */
  public isDumped: Uint8Array;
  /** Owning 4m×4m heightfield cell index (-1 for standalone objects). */
  public homeCell: Int32Array;
  /** Generation counter incremented on slot reuse for O(1) lazy UIDs (`p_${idx}_${gen}`). */
  public gen: Uint32Array;

  // Dense active-particle list (swap-remove) so renderer iterates ONLY alive items (~4k–8k)
  public activeParticleList: Int32Array;
  public activeParticleCount = 0;
  private slotInActiveList: Int32Array;

  // Sparse custom UID overrides (empty in normal gameplay; preserves explicit-UID unit tests)
  private customUidBySlot: Map<number, string> = new Map();
  private customUidToIndex: Map<string, number> = new Map();
  public freeIndices: number[] = [];

  // Live O(1) counters & version tracking
  public aliveCount = 0;
  public surfaceCount = 0;
  public dirtyTypeMask = 0;
  public version = 0;
  public chunkEpoch = 0;
  public nearbyVersion = 0;

  // Exact mass tracking (never double-counted with resting surface shell!)
  private manualMassKg = 0;
  public uncompactedDumpedMassKg = 0;
  public pendingDumpKg = 0;

  // Active awake list & O(1) Int32Array awake-slot sidecar pool
  public awakeIndices: number[] = [];
  private awakeSlotByParticle: Int32Array;
  private awakeCap = 2048;
  private awakeCount = 0;
  private awakeFreeSlots: number[] = [];
  private awakePrevX: Float32Array;
  private awakePrevY: Float32Array;
  private awakePrevZ: Float32Array;
  private awakeFrameStartX: Float32Array;
  private awakeFrameStartY: Float32Array;
  private awakeFrameStartZ: Float32Array;
  private awakeSleepTimer: Float32Array;
  private awakeAgePool: Float32Array;

  // Preallocated scratch Int32Arrays for zero-alloc stepPhysics()
  private scratchActiveParticles: Int32Array;
  private scratchActiveSlots: Int32Array;
  private scratchActiveOldChunks: Int32Array;
  private scratchPendingChunks: number[] = [];
  private scratchPendingChunkDistSq: number[] = [];

  // Streaming truck dump state
  public dumpX = -452;
  public dumpZ = -32;
  public dumpRateKgPerSec: number;

  // Tuning parameters
  private readonly cellSize: number;
  private readonly invCellSize: number;
  private readonly verletSubsteps: number;
  private readonly baseParticleRadius: number;
  private readonly sleepVelocityThreshold: number;
  private readonly gravity: number;
  private readonly variantCount: number;
  private readonly sizeScaleMin: number;
  private readonly sizeScaleMax: number;
  private chunkLoadRadius: number;
  private chunkUnloadRadius: number;
  private readonly rng: () => number;

  // Intrusive 3D spatial hash grid
  private readonly gridNx: number;
  private readonly gridNy: number;
  private readonly gridNz: number;
  private readonly gridHead: Int32Array;
  private particleCell: Int32Array;
  private cellPrev: Int32Array;
  private cellNext: Int32Array;

  // 28m × 28m world chunks & per-4m-cell shell occupancy
  private readonly chunks: PileChunk[];
  public readonly chunkActive: Uint8Array;
  private readonly chunkHead: Int32Array;
  private chunkNext: Int32Array;
  private readonly cellShellCount: Uint8Array;
  private readonly cellShellMassKg: Float32Array;
  private readonly cellNextSlot: Uint32Array;

  constructor(options: PileStoreOptions = {}) {
    const tuning: WorldTuningConfig = {
      ...DEFAULT_WORLD_TUNING,
      ...(options.tuning ?? {}),
    };

    this.heightfield = new DepletableHeightfield(
      tuning.heightfieldDensityKgPerM3 ?? DEFAULT_WORLD_TUNING.heightfieldDensityKgPerM3 ?? 700,
    );

    this.capacity = Math.max(64, options.initialCapacity ?? DEFAULT_INITIAL_CAPACITY);
    this.dumpRateKgPerSec = options.dumpRateKgPerSec ?? DEFAULT_DUMP_RATE_KG_PER_SEC;
    this.cellSize = Math.max(0.5, options.tuning?.spatialGridCellSize ?? DEFAULT_CELL_SIZE);
    this.invCellSize = 1 / this.cellSize;
    this.verletSubsteps = Math.max(
      1,
      Math.floor(options.tuning?.verletSubsteps ?? DEFAULT_VERLET_SUBSTEPS),
    );
    this.baseParticleRadius = tuning.particleRadius;
    this.sleepVelocityThreshold = tuning.sleepVelocityThreshold;
    this.gravity = tuning.gravity ?? DEFAULT_GRAVITY;
    this.variantCount = Math.max(1, Math.floor(tuning.variantCount ?? DEFAULT_VARIANT_COUNT));
    this.sizeScaleMin = Math.max(0.25, tuning.sizeScaleMin ?? DEFAULT_SIZE_SCALE_MIN);
    this.sizeScaleMax = Math.max(this.sizeScaleMin, tuning.sizeScaleMax ?? DEFAULT_SIZE_SCALE_MAX);
    this.chunkLoadRadius = Math.max(12, tuning.activeChunkLoadRadius ?? DEFAULT_CHUNK_LOAD_RADIUS);
    this.chunkUnloadRadius = Math.max(
      this.chunkLoadRadius + 4,
      tuning.activeChunkUnloadRadius ?? DEFAULT_CHUNK_UNLOAD_RADIUS,
    );
    this.rng = options.rng ?? Math.random;

    this.x = new Float32Array(this.capacity);
    this.y = new Float32Array(this.capacity);
    this.z = new Float32Array(this.capacity);
    this.rotX = new Float32Array(this.capacity);
    this.rotY = new Float32Array(this.capacity);
    this.rotZ = new Float32Array(this.capacity);
    this.sizeMult = new Float32Array(this.capacity);
    this.scale = this.sizeMult;
    this.visScale = new Float32Array(this.capacity);
    this.radius = new Float32Array(this.capacity);
    this.typeIdx = new Uint8Array(this.capacity);
    this.variantIdx = new Uint8Array(this.capacity);
    this.alive = new Uint8Array(this.capacity);
    this.asleep = new Uint8Array(this.capacity);
    this.occluded = new Uint8Array(this.capacity);
    this.isDumped = new Uint8Array(this.capacity);
    this.homeCell = new Int32Array(this.capacity).fill(-1);
    this.gen = new Uint32Array(this.capacity);

    this.activeParticleList = new Int32Array(this.capacity);
    this.slotInActiveList = new Int32Array(this.capacity).fill(-1);
    this.awakeSlotByParticle = new Int32Array(this.capacity).fill(-1);

    this.awakePrevX = new Float32Array(this.awakeCap);
    this.awakePrevY = new Float32Array(this.awakeCap);
    this.awakePrevZ = new Float32Array(this.awakeCap);
    this.awakeFrameStartX = new Float32Array(this.awakeCap);
    this.awakeFrameStartY = new Float32Array(this.awakeCap);
    this.awakeFrameStartZ = new Float32Array(this.awakeCap);
    this.awakeSleepTimer = new Float32Array(this.awakeCap);
    this.awakeAgePool = new Float32Array(this.awakeCap);

    this.scratchActiveParticles = new Int32Array(this.awakeCap);
    this.scratchActiveSlots = new Int32Array(this.awakeCap);
    this.scratchActiveOldChunks = new Int32Array(this.awakeCap);

    this.gridNx = Math.ceil((GRID_MAX_X - GRID_MIN_X) / this.cellSize);
    this.gridNy = Math.ceil((GRID_MAX_Y - GRID_MIN_Y) / this.cellSize);
    this.gridNz = Math.ceil((GRID_MAX_Z - GRID_MIN_Z) / this.cellSize);
    this.gridHead = new Int32Array(GRID_HASH_BUCKETS).fill(-1);
    this.particleCell = new Int32Array(this.capacity).fill(-1);
    this.cellPrev = new Int32Array(this.capacity).fill(-1);
    this.cellNext = new Int32Array(this.capacity).fill(-1);

    this.chunkActive = new Uint8Array(CHUNK_COUNT);
    this.chunkHead = new Int32Array(CHUNK_COUNT).fill(-1);
    this.chunkNext = new Int32Array(this.capacity).fill(-1);
    this.cellShellCount = new Uint8Array(HF_CELL_COUNT);
    this.cellShellMassKg = new Float32Array(HF_CELL_COUNT);
    this.cellNextSlot = new Uint32Array(HF_CELL_COUNT);

    this.chunks = new Array<PileChunk>(CHUNK_COUNT);
    for (let cz = 0; cz < CHUNK_NZ; cz++) {
      const minZ = GRID_MIN_Z + cz * CHUNK_SIZE;
      const maxZ = Math.min(GRID_MAX_Z, minZ + CHUNK_SIZE);
      const centerZ = (minZ + maxZ) * 0.5;
      for (let cx = 0; cx < CHUNK_NX; cx++) {
        const minX = GRID_MIN_X + cx * CHUNK_SIZE;
        const maxX = Math.min(GRID_MAX_X, minX + CHUNK_SIZE);
        const centerX = (minX + maxX) * 0.5;
        const id = cz * CHUNK_NX + cx;
        this.chunks[id] = {
          id,
          minX,
          minY: 0,
          minZ,
          maxX,
          maxY: 0,
          maxZ,
          centerX,
          centerZ,
          zoneIdx: sampleZoneElevation(centerX, centerZ).zoneIdx,
          surfaceIndices: new Int32Array(0),
          surfaceCount: 0,
        };
      }
    }
  }

  /**
   * Authoritative total remaining mass (kg) with zero double-counting:
   * - In 5-zone world mode: `heightfield.totalMassKg + uncompactedDumpedMassKg + pendingDumpKg`
   * - In standalone test mode (before populateInitialPile): `manualMassKg + uncompactedDumpedMassKg + pendingDumpKg`
   */
  public get totalWeightKg(): number {
    if (this.worldEnabled) {
      return this.heightfield.totalMassKg + this.uncompactedDumpedMassKg + this.pendingDumpKg;
    }
    return this.manualMassKg + this.uncompactedDumpedMassKg + this.pendingDumpKg;
  }

  public setChunkRadii(loadRadius: number, unloadRadius: number): void {
    this.chunkLoadRadius = Math.max(12, loadRadius);
    this.chunkUnloadRadius = Math.max(this.chunkLoadRadius + 4, unloadRadius);
  }

  public getChunkRadii(): { loadRadius: number; unloadRadius: number } {
    return { loadRadius: this.chunkLoadRadius, unloadRadius: this.chunkUnloadRadius };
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

  public getObjectWeightKg(idx: number): number {
    return TYPE_WEIGHT_KG[this.typeIdx[idx]] * this.sizeMult[idx];
  }

  /** Returns stable UID lazily without preallocating 550k strings. */
  public getUid(idx: number): string {
    if (idx < 0 || idx >= this.count || this.alive[idx] === 0) return '';
    const custom = this.customUidBySlot.get(idx);
    if (custom) return custom;
    return `p_${idx}_${this.gen[idx]}`;
  }

  public getTypedArrayByteLength(): number {
    return (
      this.x.byteLength +
      this.y.byteLength +
      this.z.byteLength +
      this.rotX.byteLength +
      this.rotY.byteLength +
      this.rotZ.byteLength +
      this.sizeMult.byteLength +
      this.visScale.byteLength +
      this.radius.byteLength +
      this.typeIdx.byteLength +
      this.variantIdx.byteLength +
      this.alive.byteLength +
      this.asleep.byteLength +
      this.occluded.byteLength +
      this.isDumped.byteLength +
      this.homeCell.byteLength +
      this.gen.byteLength +
      this.activeParticleList.byteLength +
      this.slotInActiveList.byteLength +
      this.awakeSlotByParticle.byteLength +
      this.particleCell.byteLength +
      this.cellPrev.byteLength +
      this.cellNext.byteLength +
      this.chunkNext.byteLength +
      this.gridHead.byteLength +
      this.chunkHead.byteLength +
      this.chunkActive.byteLength +
      this.cellShellCount.byteLength +
      this.cellShellMassKg.byteLength +
      this.cellNextSlot.byteLength +
      this.awakePrevX.byteLength * 8 +
      this.heightfield.getByteLength()
    );
  }

  public getIndexByUid(uid: string): number {
    const customIdx = this.customUidToIndex.get(uid);
    if (customIdx !== undefined) {
      return this.alive[customIdx] === 1 ? customIdx : -1;
    }
    const parsed = parseLazyUid(uid);
    if (!parsed || parsed.idx >= this.count) return -1;
    if (this.alive[parsed.idx] === 0 || this.gen[parsed.idx] !== parsed.gen) return -1;
    return parsed.idx;
  }

  public getParticlePosition(uid: string): { x: number; y: number; z: number } | null {
    const idx = this.getIndexByUid(uid);
    if (idx === -1) return null;
    return { x: this.x[idx], y: this.y[idx], z: this.z[idx] };
  }

  public getChunks(): readonly PileChunk[] {
    return this.chunks;
  }

  public getActiveChunkCount(): number {
    let n = 0;
    for (let i = 0; i < CHUNK_COUNT; i++) {
      if (this.chunkActive[i] === 1) n++;
    }
    return n;
  }

  public exportHeightfieldDeltas(): Array<[number, number]> {
    return this.heightfield.exportSparseDeltas();
  }

  public applyHeightfieldDeltas(
    deltas?: ReadonlyArray<readonly [number, number]> | null,
    playerX = -460,
    playerZ = -20,
  ): void {
    this.resetParticles();
    this.worldEnabled = true;
    this.heightfield.applySparseDeltas(deltas);
    this.pendingDumpKg = 0;
    this.uncompactedDumpedMassKg = 0;
    this.updateActiveChunks(playerX, playerZ, Infinity);
    this.markAllDirty();
    this.version++;
    this.chunkEpoch++;
    this.nearbyVersion++;
  }

  public grow(): void {
    this.resizeCapacity(this.capacity * 2);
  }

  private resizeCapacity(nextCap: number): void {
    if (nextCap <= this.capacity) return;

    const growF = (src: Float32Array): Float32Array => {
      const dst = new Float32Array(nextCap);
      dst.set(src);
      return dst;
    };
    const growU8 = (src: Uint8Array): Uint8Array => {
      const dst = new Uint8Array(nextCap);
      dst.set(src);
      return dst;
    };
    const growU32 = (src: Uint32Array): Uint32Array => {
      const dst = new Uint32Array(nextCap);
      dst.set(src);
      return dst;
    };
    const growI32 = (src: Int32Array, fill = -1): Int32Array => {
      const dst = new Int32Array(nextCap).fill(fill);
      dst.set(src);
      return dst;
    };

    this.x = growF(this.x);
    this.y = growF(this.y);
    this.z = growF(this.z);
    this.rotX = growF(this.rotX);
    this.rotY = growF(this.rotY);
    this.rotZ = growF(this.rotZ);
    this.sizeMult = growF(this.sizeMult);
    this.scale = this.sizeMult;
    this.visScale = growF(this.visScale);
    this.radius = growF(this.radius);
    this.typeIdx = growU8(this.typeIdx);
    this.variantIdx = growU8(this.variantIdx);
    this.alive = growU8(this.alive);
    this.asleep = growU8(this.asleep);
    this.occluded = growU8(this.occluded);
    this.isDumped = growU8(this.isDumped);
    this.homeCell = growI32(this.homeCell, -1);
    this.gen = growU32(this.gen);

    this.activeParticleList = growI32(this.activeParticleList, 0);
    this.slotInActiveList = growI32(this.slotInActiveList, -1);
    this.awakeSlotByParticle = growI32(this.awakeSlotByParticle, -1);

    this.particleCell = growI32(this.particleCell, -1);
    this.cellPrev = growI32(this.cellPrev, -1);
    this.cellNext = growI32(this.cellNext, -1);
    this.chunkNext = growI32(this.chunkNext, -1);

    this.capacity = nextCap;
  }

  private growAwakePool(): void {
    const nextCap = this.awakeCap * 2;
    const growF = (src: Float32Array): Float32Array => {
      const dst = new Float32Array(nextCap);
      dst.set(src);
      return dst;
    };
    this.awakePrevX = growF(this.awakePrevX);
    this.awakePrevY = growF(this.awakePrevY);
    this.awakePrevZ = growF(this.awakePrevZ);
    this.awakeFrameStartX = growF(this.awakeFrameStartX);
    this.awakeFrameStartY = growF(this.awakeFrameStartY);
    this.awakeFrameStartZ = growF(this.awakeFrameStartZ);
    this.awakeSleepTimer = growF(this.awakeSleepTimer);
    this.awakeAgePool = growF(this.awakeAgePool);

    const growI32 = (src: Int32Array): Int32Array => {
      const dst = new Int32Array(nextCap);
      dst.set(src);
      return dst;
    };
    this.scratchActiveParticles = growI32(this.scratchActiveParticles);
    this.scratchActiveSlots = growI32(this.scratchActiveSlots);
    this.scratchActiveOldChunks = growI32(this.scratchActiveOldChunks);
    this.awakeCap = nextCap;
  }

  private ensureScratchSize(needed: number): void {
    if (needed <= this.scratchActiveParticles.length) return;
    let nextCap = this.scratchActiveParticles.length;
    while (nextCap < needed) nextCap *= 2;
    this.scratchActiveParticles = new Int32Array(nextCap);
    this.scratchActiveSlots = new Int32Array(nextCap);
    this.scratchActiveOldChunks = new Int32Array(nextCap);
  }

  private allocAwakeSlot(idx: number, vx = 0, vy = 0, vz = 0): number {
    const existing = this.awakeSlotByParticle[idx];
    if (existing !== -1) {
      this.awakeSleepTimer[existing] = 0;
      this.awakeAgePool[existing] = 0;
      return existing;
    }

    let slot: number;
    if (this.awakeFreeSlots.length > 0) {
      slot = this.awakeFreeSlots.pop()!;
    } else {
      if (this.awakeCount >= this.awakeCap) {
        this.growAwakePool();
      }
      slot = this.awakeCount++;
    }

    const subDt = 1 / (60 * this.verletSubsteps);
    const px = this.x[idx];
    const py = this.y[idx];
    const pz = this.z[idx];

    this.awakePrevX[slot] = px - vx * subDt;
    this.awakePrevY[slot] = py - vy * subDt;
    this.awakePrevZ[slot] = pz - vz * subDt;
    this.awakeFrameStartX[slot] = px;
    this.awakeFrameStartY[slot] = py;
    this.awakeFrameStartZ[slot] = pz;
    this.awakeSleepTimer[slot] = 0;
    this.awakeAgePool[slot] = 0;
    this.awakeSlotByParticle[idx] = slot;
    return slot;
  }

  private freeAwakeSlot(idx: number): void {
    const slot = this.awakeSlotByParticle[idx];
    if (slot === -1) return;
    this.awakeSlotByParticle[idx] = -1;
    this.awakeFreeSlots.push(slot);
  }

  public wakeIndex(idx: number, vx = 0, vy = 0, vz = 0): void {
    if (idx < 0 || idx >= this.count || this.alive[idx] === 0) return;
    this.asleep[idx] = 0;
    const alreadyAwake = this.awakeSlotByParticle[idx] !== -1;
    this.allocAwakeSlot(idx, vx, vy, vz);
    if (!alreadyAwake) {
      this.awakeIndices.push(idx);
    }
  }

  private addToActiveList(idx: number): void {
    if (this.slotInActiveList[idx] !== -1) return;
    const pos = this.activeParticleCount++;
    this.activeParticleList[pos] = idx;
    this.slotInActiveList[idx] = pos;
  }

  private removeFromActiveList(idx: number): void {
    const pos = this.slotInActiveList[idx];
    if (pos === -1) return;
    const lastPos = --this.activeParticleCount;
    if (pos !== lastPos) {
      const movedIdx = this.activeParticleList[lastPos];
      this.activeParticleList[pos] = movedIdx;
      this.slotInActiveList[movedIdx] = pos;
    }
    this.slotInActiveList[idx] = -1;
  }

  private resetParticles(): void {
    this.count = 0;
    this.aliveCount = 0;
    this.surfaceCount = 0;
    this.activeParticleCount = 0;
    this.manualMassKg = 0;
    this.uncompactedDumpedMassKg = 0;
    this.freeIndices.length = 0;
    this.customUidBySlot.clear();
    this.customUidToIndex.clear();
    this.awakeIndices.length = 0;
    this.awakeSlotByParticle.fill(-1);
    this.slotInActiveList.fill(-1);
    this.awakeFreeSlots.length = 0;
    this.awakeCount = 0;
    this.gridHead.fill(-1);
    this.chunkHead.fill(-1);
    this.chunkActive.fill(0);
    this.cellShellCount.fill(0);
    this.cellShellMassKg.fill(0);
    this.cellNextSlot.fill(0);
  }

  /**
   * Initializes the 5-zone DepletableHeightfield (all 5 mountains + ZONA 1 front toe)
   * and synchronously populates the surface-shell chunks near spawn (-460, -20).
   * Note: `targetCount` parameter is preserved for signature compatibility and intentionally
   * ignored in Option B (active object count is strictly driven by the chunk ring).
   */
  public populateInitialPile(
    _targetCount?: number,
    _rng?: () => number,
    spawnX = -460,
    spawnZ = -20,
  ): void {
    this.resetParticles();
    this.worldEnabled = true;
    this.pendingDumpKg = 0;
    this.heightfield.resetToBaseline();
    this.updateActiveChunks(spawnX, spawnZ, Infinity);
    this.markAllDirty();
    this.version++;
    this.chunkEpoch++;
    this.nearbyVersion++;
  }

  public populateInitialMountain(
    targetCount?: number,
    rng?: () => number,
    spawnX = -460,
    spawnZ = -20,
  ): void {
    this.populateInitialPile(targetCount, rng, spawnX, spawnZ);
  }

  /**
   * Computes squared distance from (px, pz) to closest point on chunk AABB.
   */
  private chunkDistSq(chunk: PileChunk, px: number, pz: number): number {
    const dx = px < chunk.minX ? chunk.minX - px : px > chunk.maxX ? px - chunk.maxX : 0;
    const dz = pz < chunk.minZ ? chunk.minZ - pz : pz > chunk.maxZ ? pz - chunk.maxZ : 0;
    return dx * dx + dz * dz;
  }

  /**
   * Activates nearby chunks (`<= loadRadius`) and deactivates far chunks (`> unloadRadius`)
   * with hysteresis — zero camera-rotation dependence, zero popping!
   */
  public updateActiveChunks(
    playerX: number,
    playerZ: number,
    maxActivations = MAX_CHUNK_ACTIVATIONS_PER_TICK,
  ): boolean {
    if (!this.worldEnabled) return false;

    const loadRSq = this.chunkLoadRadius * this.chunkLoadRadius;
    const unloadRSq = this.chunkUnloadRadius * this.chunkUnloadRadius;
    let changed = false;

    // 1. Deactivate chunks beyond unloadRadius (compact any uncompacted dumped items into heightfield!)
    for (let cid = 0; cid < CHUNK_COUNT; cid++) {
      if (this.chunkActive[cid] === 0) continue;
      if (this.chunkDistSq(this.chunks[cid], playerX, playerZ) > unloadRSq) {
        this.deactivateChunk(cid);
        changed = true;
      }
    }

    // 2. Collect inactive chunks within loadRadius, nearest first
    const pending = this.scratchPendingChunks;
    const pendingDist = this.scratchPendingChunkDistSq;
    pending.length = 0;
    pendingDist.length = 0;

    const minCcx = clamp(
      Math.floor((playerX - this.chunkLoadRadius - GRID_MIN_X) * INV_CHUNK_SIZE),
      0,
      CHUNK_NX - 1,
    );
    const maxCcx = clamp(
      Math.floor((playerX + this.chunkLoadRadius - GRID_MIN_X) * INV_CHUNK_SIZE),
      0,
      CHUNK_NX - 1,
    );
    const minCcz = clamp(
      Math.floor((playerZ - this.chunkLoadRadius - GRID_MIN_Z) * INV_CHUNK_SIZE),
      0,
      CHUNK_NZ - 1,
    );
    const maxCcz = clamp(
      Math.floor((playerZ + this.chunkLoadRadius - GRID_MIN_Z) * INV_CHUNK_SIZE),
      0,
      CHUNK_NZ - 1,
    );

    for (let ccz = minCcz; ccz <= maxCcz; ccz++) {
      for (let ccx = minCcx; ccx <= maxCcx; ccx++) {
        const cid = ccz * CHUNK_NX + ccx;
        if (this.chunkActive[cid] === 1) continue;
        const dSq = this.chunkDistSq(this.chunks[cid], playerX, playerZ);
        if (dSq <= loadRSq) {
          pending.push(cid);
          pendingDist.push(dSq);
        }
      }
    }

    if (pending.length > 0) {
      // Simple insertion sort (pending.length <= 12)
      for (let i = 1; i < pending.length; i++) {
        const cid = pending[i];
        const d = pendingDist[i];
        let j = i - 1;
        while (j >= 0 && pendingDist[j] > d) {
          pending[j + 1] = pending[j];
          pendingDist[j + 1] = pendingDist[j];
          j--;
        }
        pending[j + 1] = cid;
        pendingDist[j + 1] = d;
      }

      const limit = Math.min(pending.length, maxActivations);
      for (let i = 0; i < limit; i++) {
        this.activateChunk(pending[i]);
        changed = true;
      }
    }

    if (changed) {
      this.chunkEpoch++;
      this.nearbyVersion++;
      this.version++;
    }
    return changed;
  }

  private activateChunk(cid: number): void {
    this.chunkActive[cid] = 1;
    const chunk = this.chunks[cid];

    const minCx = clamp(Math.floor((chunk.minX - WORLD_MIN_X) / HF_CELL_SIZE), 0, HF_NX - 1);
    const maxCx = clamp(Math.ceil((chunk.maxX - WORLD_MIN_X) / HF_CELL_SIZE) - 1, 0, HF_NX - 1);
    const minCz = clamp(Math.floor((chunk.minZ - WORLD_MIN_Z) / HF_CELL_SIZE), 0, HF_NZ - 1);
    const maxCz = clamp(Math.ceil((chunk.maxZ - WORLD_MIN_Z) / HF_CELL_SIZE) - 1, 0, HF_NZ - 1);

    const hf = this.heightfield;
    for (let cz = minCz; cz <= maxCz; cz++) {
      const row = cz * HF_NX;
      for (let cx = minCx; cx <= maxCx; cx++) {
        const cellIdx = row + cx;
        const cMass = hf.massKg[cellIdx];
        if (cMass <= 0 || hf.blockedMask[cellIdx] === 1) continue;

        // Ensure cell center lies strictly inside this chunk so no cell spawns twice
        const cellX = hf.cellCenterX(cx);
        const cellZ = hf.cellCenterZ(cz);
        if (this.worldToChunk(cellX, cellZ) !== cid) continue;

        // Advance deterministic slot offset based on already-removed mass so dug cells don't respawn identically
        const removedKg = Math.max(0, hf.baseMassKg[cellIdx] - cMass);
        const excavatedOffset = Math.floor(removedKg / AVG_SHELL_ITEM_KG);
        this.cellNextSlot[cellIdx] = excavatedOffset;

        const targetCount = Math.min(
          SHELL_ITEMS_PER_CELL,
          Math.max(1, Math.ceil(cMass / MIN_SHELL_ITEM_KG)),
        );
        let spawnedMass = 0;
        let spawnedCount = 0;
        for (let k = 0; k < targetCount; k++) {
          if (spawnedCount > 0 && spawnedMass >= cMass) break;
          const slotIdx = this.cellNextSlot[cellIdx]++;
          const w = this.spawnDeterministicShellItem(cellIdx, cx, cz, slotIdx, cellX, cellZ);
          if (w > 0) {
            spawnedMass += w;
            spawnedCount++;
          }
        }
      }
    }
  }

  private deactivateChunk(cid: number): void {
    this.chunkActive[cid] = 0;
    let idx = this.chunkHead[cid];
    this.chunkHead[cid] = -1;

    while (idx !== -1) {
      const next = this.chunkNext[idx];
      this.chunkNext[idx] = -1;

      if (this.alive[idx] === 1) {
        const wt = this.getObjectWeightKg(idx);
        if (this.isDumped[idx] === 1) {
          // Fold uncompacted truck-dumped mass cleanly into heightfield so leaving a chunk never loses mass!
          this.heightfield.addMassAt(this.x[idx], this.z[idx], wt);
          this.uncompactedDumpedMassKg = Math.max(0, this.uncompactedDumpedMassKg - wt);
        }
        const hc = this.homeCell[idx];
        if (hc >= 0 && hc < HF_CELL_COUNT) {
          if (this.cellShellCount[hc] > 0) this.cellShellCount[hc]--;
          this.cellShellMassKg[hc] = Math.max(0, this.cellShellMassKg[hc] - wt);
        }
        this.freeParticleSlot(idx);
      }
      idx = next;
    }
  }

  private spawnDeterministicShellItem(
    cellIdx: number,
    _cx: number,
    _cz: number,
    slotIdx: number,
    cellX: number,
    cellZ: number,
  ): number {
    // Spread items cleanly across the 4m × 4m cell with deterministic hash offsets
    const jx = (hashFloat01(cellIdx, slotIdx, 1) - 0.5) * (HF_CELL_SIZE - 0.45);
    const jz = (hashFloat01(cellIdx, slotIdx, 2) - 0.5) * (HF_CELL_SIZE - 0.45);
    const px = clamp(cellX + jx, WORLD_MIN_X + 0.5, WORLD_MAX_X - 0.5);
    const pz = clamp(cellZ + jz, WORLD_MIN_Z + 0.5, WORLD_MAX_Z - 0.5);

    const isFrontToe = pz > -65 && px < -420;
    const typeRoll = hashFloat01(cellIdx, slotIdx, 3);
    const tIdx =
      isFrontToe && typeRoll < 0.34
        ? PET_CLEAR_TYPE_IDX
        : TYPE_LUT[(typeRoll * 256) | 0];

    const uSize = hashFloat01(cellIdx, slotIdx, 4);
    const sizeMultVal =
      this.sizeScaleMin + uSize * uSize * Math.sqrt(uSize) * (this.sizeScaleMax - this.sizeScaleMin);
    const typeBaseR = TYPE_RADIUS[tIdx] ?? this.baseParticleRadius;
    const radiusVal = clamp(typeBaseR * Math.sqrt(sizeMultVal), 0.22, MAX_PARTICLE_RADIUS);
    const variantVal = ((hashFloat01(cellIdx, slotIdx, 5) * this.variantCount) | 0) % this.variantCount;

    const supportY = this.heightfield.getSupportYAt(px, pz);
    const layerLift = (slotIdx % 2) * 0.08;
    const py = supportY + radiusVal * FLOOR_Y_MULT + layerLift;

    const tiltSpan = Math.PI * 1.1;
    const idx = this.spawnObject(tIdx, px, py, pz, {
      sizeMult: sizeMultVal,
      scale: sizeMultVal,
      radius: radiusVal,
      variantIdx: variantVal,
      rotX: (hashFloat01(cellIdx, slotIdx, 6) - 0.5) * tiltSpan,
      rotY: hashFloat01(cellIdx, slotIdx, 7) * Math.PI * 2,
      rotZ: (hashFloat01(cellIdx, slotIdx, 8) - 0.5) * tiltSpan,
      asleep: true,
      occluded: false,
      isDumped: false,
      homeCell: cellIdx,
    });

    const wt = this.getObjectWeightKg(idx);
    if (this.cellShellCount[cellIdx] < 255) this.cellShellCount[cellIdx]++;
    this.cellShellMassKg[cellIdx] += wt;
    return wt;
  }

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

    const sizeMultVal =
      opts.sizeMult ??
      this.sizeScaleMin + Math.pow(this.rng(), 2.2) * (this.sizeScaleMax - this.sizeScaleMin);
    const scaleVal = opts.scale ?? sizeMultVal;
    const variantVal =
      opts.variantIdx !== undefined
        ? clamp(Math.floor(opts.variantIdx), 0, this.variantCount - 1)
        : Math.floor(this.rng() * this.variantCount) % this.variantCount;
    const typeBaseR = TYPE_RADIUS[tIdx] ?? this.baseParticleRadius;
    const radiusVal =
      opts.radius ?? clamp(typeBaseR * Math.pow(sizeMultVal, 0.48), 0.22, MAX_PARTICLE_RADIUS);
    const objectWeightKg = TYPE_WEIGHT_KG[tIdx] * scaleVal;
    const isAsleep = opts.asleep ?? false;
    const isOccluded = opts.occluded ?? false;
    const dumped = opts.isDumped ?? false;

    this.x[idx] = px;
    this.y[idx] = py;
    this.z[idx] = pz;
    this.rotX[idx] = opts.rotX ?? (this.rng() - 0.5) * Math.PI * 1.25;
    this.rotY[idx] = opts.rotY ?? this.rng() * Math.PI * 2;
    this.rotZ[idx] = opts.rotZ ?? (this.rng() - 0.5) * Math.PI * 1.25;
    this.sizeMult[idx] = scaleVal;
    this.visScale[idx] = Math.pow(scaleVal || 1, 0.48) * 1.15;
    this.radius[idx] = radiusVal;
    this.typeIdx[idx] = tIdx;
    this.variantIdx[idx] = variantVal;
    this.alive[idx] = 1;
    this.asleep[idx] = isAsleep ? 1 : 0;
    this.occluded[idx] = isOccluded ? 1 : 0;
    this.isDumped[idx] = dumped ? 1 : 0;
    this.homeCell[idx] = opts.homeCell ?? (this.worldEnabled ? this.heightfield.worldToCellIdx(px, pz) : -1);
    this.gen[idx] = (this.gen[idx] + 1) >>> 0;

    if (opts.uid) {
      this.customUidBySlot.set(idx, opts.uid);
      this.customUidToIndex.set(opts.uid, idx);
    }

    const cid = this.worldToChunk(px, pz);
    this.chunkInsert(idx, cid);

    if (!isOccluded) {
      this.gridInsert(idx);
      this.addToActiveList(idx);
      this.surfaceCount += 1;
    }

    if (!isAsleep) {
      this.wakeIndex(idx, opts.vx ?? 0, opts.vy ?? 0, opts.vz ?? 0);
    }

    this.aliveCount += 1;
    if (dumped) {
      this.uncompactedDumpedMassKg += objectWeightKg;
    } else if (!this.worldEnabled) {
      this.manualMassKg += objectWeightKg;
    }

    this.dirtyTypeMask |= 1 << tIdx;
    this.version++;
    this.nearbyVersion++;

    return idx;
  }

  private freeParticleSlot(idx: number): void {
    const customUid = this.customUidBySlot.get(idx);
    if (customUid) {
      this.customUidBySlot.delete(idx);
      this.customUidToIndex.delete(customUid);
    }
    const wasExposed = this.occluded[idx] === 0;
    const tIdx = this.typeIdx[idx];

    this.gridRemove(idx);
    this.removeFromActiveList(idx);
    this.freeAwakeSlot(idx);

    this.alive[idx] = 0;
    this.asleep[idx] = 1;
    this.occluded[idx] = 1;
    this.isDumped[idx] = 0;
    this.homeCell[idx] = -1;
    this.freeIndices.push(idx);

    this.aliveCount = Math.max(0, this.aliveCount - 1);
    if (wasExposed) {
      this.surfaceCount = Math.max(0, this.surfaceCount - 1);
    }
    this.dirtyTypeMask |= 1 << tIdx;
  }

  public queueTruckDump(targetKg: number, dumpX = -452, dumpZ = -32): void {
    if (targetKg <= 0) return;
    this.pendingDumpKg += targetKg;
    this.dumpX = clamp(dumpX, WORLD_MIN_X + 1.0, WORLD_MAX_X - 1.0);
    this.dumpZ = clamp(dumpZ, WORLD_MIN_Z + 1.0, WORLD_MAX_Z - 1.0);
  }

  public wakeRadius(wx: number, wz: number, searchRadius: number, minY = 0): void {
    const rSq = searchRadius * searchRadius;
    const minCx = this.worldToCellX(wx - searchRadius);
    const maxCx = this.worldToCellX(wx + searchRadius);
    const minCz = this.worldToCellZ(wz - searchRadius);
    const maxCz = this.worldToCellZ(wz + searchRadius);
    const minCy = this.worldToCellY(minY);
    const maxCy = this.worldToCellY(minY + 6.0);

    for (let cz = minCz; cz <= maxCz; cz++) {
      for (let cx = minCx; cx <= maxCx; cx++) {
        for (let cy = minCy; cy <= maxCy; cy++) {
          let idx = this.gridHead[this.cellIndex(cx, cy, cz)];
          while (idx !== -1) {
            const next = this.cellNext[idx];
            if (this.alive[idx] === 1 && this.asleep[idx] === 1 && this.y[idx] >= minY) {
              const dx = this.x[idx] - wx;
              const dz = this.z[idx] - wz;
              if (dx * dx + dz * dz <= rSq) {
                this.wakeIndex(idx);
              }
            }
            idx = next;
          }
        }
      }
    }
  }

  /**
   * Removes a picked item, maintaining strict mass conservation:
   * - Uncompacted dumped item: decrements `uncompactedDumpedMassKg`, skips heightfield removal.
   * - Resting shell item: deducts `weightKg` from `heightfield.massKg[homeCell]` and spawns
   *   1 replacement ONLY if the cell still holds mass exceeding the remaining shell items.
   */
  public removeItem(idx: number): RemovedPileItem | null {
    if (idx < 0 || idx >= this.count || this.alive[idx] === 0) {
      return null;
    }

    const rx = this.x[idx];
    const ry = this.y[idx];
    const rz = this.z[idx];
    const tIdx = this.typeIdx[idx];
    const itemDef = PHASE1_ACTIVE_WASTE[tIdx];
    const weightKg = TYPE_WEIGHT_KG[tIdx] * this.sizeMult[idx];
    const wasDumped = this.isDumped[idx] === 1;
    const cellIdx = this.homeCell[idx];
    const cid = this.worldToChunk(rx, rz);

    this.chunkUnlink(idx, cid);
    this.freeParticleSlot(idx);

    if (wasDumped) {
      this.uncompactedDumpedMassKg = Math.max(0, this.uncompactedDumpedMassKg - weightKg);
    } else if (this.worldEnabled) {
      if (cellIdx >= 0 && cellIdx < HF_CELL_COUNT) {
        this.heightfield.removeMassAtCell(cellIdx, weightKg);
        if (this.cellShellCount[cellIdx] > 0) this.cellShellCount[cellIdx]--;
        this.cellShellMassKg[cellIdx] = Math.max(0, this.cellShellMassKg[cellIdx] - weightKg);

        // Replenish 1 exposed item if underground reserve still remains (stops at 0 -> truly depletable!)
        if (
          this.chunkActive[cid] === 1 &&
          this.heightfield.massKg[cellIdx] > this.cellShellMassKg[cellIdx] + 0.05 &&
          this.cellShellCount[cellIdx] < SHELL_ITEMS_PER_CELL
        ) {
          const cx = cellIdx % HF_NX;
          const cz = (cellIdx / HF_NX) | 0;
          const slotIdx = this.cellNextSlot[cellIdx]++;
          this.spawnDeterministicShellItem(
            cellIdx,
            cx,
            cz,
            slotIdx,
            this.heightfield.cellCenterX(cx),
            this.heightfield.cellCenterZ(cz),
          );
        }
      } else {
        this.heightfield.removeMassAt(rx, rz, weightKg);
      }
    } else {
      this.manualMassKg = Math.max(0, this.manualMassKg - weightKg);
    }

    this.wakeRadius(rx, rz, 1.85, Math.max(0, ry - 0.15));
    this.version++;
    this.nearbyVersion++;

    return {
      itemId: itemDef.id,
      x: rx,
      y: ry,
      z: rz,
      weightKg,
    };
  }

  public removeByUid(uid: string): RemovedPileItem | null {
    const idx = this.getIndexByUid(uid);
    if (idx === -1) return null;
    return this.removeItem(idx);
  }

  public queryNearbyIndices(wx: number, wz: number, searchRadius: number, maxResults = 36): number[] {
    if (searchRadius <= 0 || this.surfaceCount === 0) {
      return [];
    }

    const rSq = searchRadius * searchRadius;
    const minCx = this.worldToCellX(wx - searchRadius);
    const maxCx = this.worldToCellX(wx + searchRadius);
    const minCz = this.worldToCellZ(wz - searchRadius);
    const maxCz = this.worldToCellZ(wz + searchRadius);
    const baseTerrainY = this.worldEnabled ? this.heightfield.getSupportYAt(wx, wz) : 0;
    const minCy = this.worldToCellY(Math.max(0, baseTerrainY - 2.0));
    const maxCy = this.worldToCellY(baseTerrainY + 4.5);

    const hits: Array<{ idx: number; distSq: number }> = [];

    for (let cz = minCz; cz <= maxCz; cz++) {
      for (let cx = minCx; cx <= maxCx; cx++) {
        for (let cy = minCy; cy <= maxCy; cy++) {
          let idx = this.gridHead[this.cellIndex(cx, cy, cz)];
          while (idx !== -1) {
            if (this.alive[idx] === 1 && this.occluded[idx] === 0) {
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
   * Returns smooth walkable surface height, explicit Terjeblos sink-trap depth, and sharp hazard flag.
   *
   * Guardrail #3 (Terjeblos formula):
   * - `rawHeight = heightfield.getHeightAt(wx, wz)` (true underlying pile thickness in meters).
   * - `terrainY = heightfield.getSupportYAt(wx, wz)` (smoothly ramped 0..0.55m support).
   * - `hasShellUnderfoot`: true only when a stable/low real loose particle rests inside `sampleRadius`.
   * - `depth = hasShellUnderfoot ? max(0, maxSurfaceY - terrainY) + rawHeight : 0`.
   *   Thus flat bare ground & solid far HLOD never trigger Terjeblos (`depth = 0`), while walking
   *   across loose trash atop an active pile easily reaches `depth >= sinkMinDepthMeters (1.15m)`.
   */
  public getSurfaceAt(wx: number, wz: number): PileSurfaceSample {
    const sampleRadius = 0.95;
    const rSq = sampleRadius * sampleRadius;
    const sharpRSq = 1.1 * 1.1;

    const minCx = this.worldToCellX(wx - 1.1);
    const maxCx = this.worldToCellX(wx + 1.1);
    const minCz = this.worldToCellZ(wz - 1.1);
    const maxCz = this.worldToCellZ(wz + 1.1);

    const rawHeight = this.worldEnabled ? this.heightfield.getHeightAt(wx, wz) : 0;
    const terrainY = this.worldEnabled ? this.heightfield.getSupportYAt(wx, wz) : 0;
    let maxSurfaceY = terrainY;
    const maxWalkableY = terrainY + MAX_WALKABLE_PILE_OFFSET;
    let hasSharp = false;
    let hasShellUnderfoot = false;

    const minCy = this.worldToCellY(Math.max(0, terrainY - 1.5));
    const maxCy = this.worldToCellY(maxWalkableY + 1.5);

    for (let cz = minCz; cz <= maxCz; cz++) {
      for (let cx = minCx; cx <= maxCx; cx++) {
        for (let cy = minCy; cy <= maxCy; cy++) {
          let idx = this.gridHead[this.cellIndex(cx, cy, cz)];
          while (idx !== -1) {
            if (this.alive[idx] === 1 && this.occluded[idx] === 0) {
              const dx = this.x[idx] - wx;
              const dz = this.z[idx] - wz;
              const distSq = dx * dx + dz * dz;
              if (distSq <= rSq) {
                const s = this.visScale[idx];
                const visHalfH = Math.max(this.radius[idx] * 0.72, 0.24 * s);
                const topY = this.y[idx] + visHalfH;
                const isStableOrLow = this.asleep[idx] === 1 || topY <= maxWalkableY;
                if (isStableOrLow && topY <= maxWalkableY) {
                  hasShellUnderfoot = true;
                  if (topY > maxSurfaceY) {
                    maxSurfaceY = topY;
                  }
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

    const looseDelta = Math.max(0, maxSurfaceY - terrainY);
    const depth = hasShellUnderfoot ? looseDelta + rawHeight : 0;

    return {
      surfaceY: maxSurfaceY,
      depth,
      hasSharp,
    };
  }

  public step(dt: number): void {
    this.stepPhysics(dt);
  }

  /**
   * Zero-allocation Verlet physics & truck-dump streamer.
   * Compacted resting dumped items fold into `heightfield.addMassAt()` once asleep past cell cap.
   */
  public stepPhysics(
    dtSec: number,
    playerX?: number,
    playerZ?: number,
    _tuning?: Partial<WorldTuningConfig>,
    cullCenterX?: number,
    cullCenterZ?: number,
    activeRadius = 52,
  ): void {
    if (dtSec <= 0) return;

    // 1. Stream queued truck dump weight
    if (this.pendingDumpKg > 0) {
      let kgBudget = Math.min(this.pendingDumpKg, this.dumpRateKgPerSec * dtSec);
      const dumpCid = this.worldToChunk(this.dumpX, this.dumpZ);

      if (this.worldEnabled && this.chunkActive[dumpCid] === 0) {
        // Dump target is far away: fold directly into heightfield with zero particle allocation!
        const added = this.heightfield.addMassAt(this.dumpX, this.dumpZ, kgBudget);
        this.pendingDumpKg = Math.max(0, this.pendingDumpKg - added);
        this.version++;
      } else {
        let spawnedThisStep = 0;
        while (kgBudget > 0 && this.pendingDumpKg > 0) {
          const tIdx = pickWeightedTypeIdx(this.rng);
          const angle = this.rng() * Math.PI * 2;
          const spread = Math.sqrt(this.rng()) * 0.92;
          const sx = clamp(
            this.dumpX + Math.cos(angle) * spread,
            WORLD_MIN_X + 0.5,
            WORLD_MAX_X - 0.5,
          );
          const sz = clamp(
            this.dumpZ + Math.sin(angle) * spread,
            WORLD_MIN_Z + 0.5,
            WORLD_MAX_Z - 0.5,
          );
          const terrainY = this.worldEnabled ? this.heightfield.getSupportYAt(sx, sz) : 0;
          const sy = terrainY + 4.4 + this.rng() * 0.9;
          const speed = 0.22 + this.rng() * 0.55;

          const baseW = TYPE_WEIGHT_KG[tIdx];
          let chosenSize =
            this.sizeScaleMin + Math.pow(this.rng(), 2.2) * (this.sizeScaleMax - this.sizeScaleMin);
          // Prevent overshooting pendingDumpKg on the final particle (strict mass conservation!)
          if (baseW * chosenSize > this.pendingDumpKg) {
            if (this.worldEnabled) {
              this.heightfield.addMassAt(sx, sz, this.pendingDumpKg);
              this.pendingDumpKg = 0;
              break;
            }
            chosenSize = this.pendingDumpKg / Math.max(1e-6, baseW);
          }

          const spawnedIdx = this.spawnObject(tIdx, sx, sy, sz, {
            vx: Math.cos(angle) * speed,
            vy: -1.2 - this.rng() * 0.9,
            vz: Math.sin(angle) * speed + 0.12,
            sizeMult: chosenSize,
            scale: chosenSize,
            asleep: false,
            occluded: false,
            isDumped: true,
          });

          const unitKg = this.getObjectWeightKg(spawnedIdx);
          kgBudget -= unitKg;
          this.pendingDumpKg = Math.max(0, this.pendingDumpKg - unitKg);
          spawnedThisStep++;
        }
        if (this.pendingDumpKg < 0) this.pendingDumpKg = 0;
        if (spawnedThisStep > 0) {
          const dumpTerrainY = this.worldEnabled
            ? this.heightfield.getSupportYAt(this.dumpX, this.dumpZ)
            : 0;
          this.wakeRadius(this.dumpX, this.dumpZ, 1.8, Math.max(0, dumpTerrainY + 0.5));
        }
      }
    }

    if (this.awakeIndices.length === 0) {
      return;
    }

    const physDt = Math.min(dtSec, MAX_SUBSTEP_DT);
    const invPhysDt = 1 / physDt;
    const subDt = physDt / this.verletSubsteps;
    const subDtSq = subDt * subDt;

    const cullX = cullCenterX ?? playerX;
    const cullZ = cullCenterZ ?? playerZ;
    const useCull = cullX !== undefined && cullZ !== undefined && Number.isFinite(activeRadius);
    const activeRadiusSq = useCull ? activeRadius * activeRadius : Infinity;

    const awakeList = this.awakeIndices;
    const awakeLenTotal = awakeList.length;
    this.ensureScratchSize(awakeLenTotal);

    const activeParticles = this.scratchActiveParticles;
    const activeSlots = this.scratchActiveSlots;
    const activeOldChunks = this.scratchActiveOldChunks;
    const xArr = this.x;
    const yArr = this.y;
    const zArr = this.z;
    const radArr = this.radius;
    const aliveArr = this.alive;
    const asleepArr = this.asleep;
    const typeArr = this.typeIdx;
    const awakeSlotMap = this.awakeSlotByParticle;

    let activeLen = 0;
    for (let a = 0; a < awakeLenTotal; a++) {
      const i = awakeList[a];
      if (aliveArr[i] === 0) continue;

      let slot = awakeSlotMap[i];
      if (slot === -1) {
        slot = this.allocAwakeSlot(i);
      }

      if (useCull) {
        const dx = xArr[i] - cullX!;
        const dz = zArr[i] - cullZ!;
        if (dx * dx + dz * dz > activeRadiusSq) continue;
      }

      this.awakeFrameStartX[slot] = xArr[i];
      this.awakeFrameStartY[slot] = yArr[i];
      this.awakeFrameStartZ[slot] = zArr[i];
      activeParticles[activeLen] = i;
      activeSlots[activeLen] = slot;
      activeOldChunks[activeLen] = this.worldToChunk(xArr[i], zArr[i]);
      activeLen++;
    }

    const prevXPool = this.awakePrevX;
    const prevYPool = this.awakePrevY;
    const prevZPool = this.awakePrevZ;

    if (activeLen > 0) {
      for (let sub = 0; sub < this.verletSubsteps; sub++) {
        // 2a. Verlet integration
        for (let a = 0; a < activeLen; a++) {
          const i = activeParticles[a];
          const s = activeSlots[a];

          let vx = (xArr[i] - prevXPool[s]) * HORIZ_DAMPING;
          let vy = (yArr[i] - prevYPool[s]) * VERT_AIR_DRAG;
          let vz = (zArr[i] - prevZPool[s]) * HORIZ_DAMPING;

          const dispSq = vx * vx + vy * vy + vz * vz;
          if (dispSq > MAX_STEP_DISPLACEMENT * MAX_STEP_DISPLACEMENT) {
            const inv = MAX_STEP_DISPLACEMENT / Math.sqrt(dispSq);
            vx *= inv;
            vy *= inv;
            vz *= inv;
          }

          prevXPool[s] = xArr[i];
          prevYPool[s] = yArr[i];
          prevZPool[s] = zArr[i];

          xArr[i] += vx;
          yArr[i] += vy + this.gravity * subDtSq;
          zArr[i] += vz;
        }

        // 2b. Position-clamped, prevY-neutral neighbor separation (O(1) Int32Array awake lookup!)
        for (let a = 0; a < activeLen; a++) {
          const i = activeParticles[a];
          const sI = activeSlots[a];
          const ix = xArr[i];
          const iy = yArr[i];
          const iz = zArr[i];
          const ir = radArr[i];

          const searchR = (ir + MAX_PARTICLE_RADIUS) * CONTACT_PACK + 0.04;
          const searchY = searchR * VERTICAL_SQUASH + 0.04;

          const minCx = this.worldToCellX(ix - searchR);
          const maxCx = this.worldToCellX(ix + searchR);
          const minCy = this.worldToCellY(iy - searchY);
          const maxCy = this.worldToCellY(iy + searchY);
          const minCz = this.worldToCellZ(iz - searchR);
          const maxCz = this.worldToCellZ(iz + searchR);

          let checks = 0;
          let accPushX = 0;
          let accPushY = 0;
          let accPushZ = 0;

          for (let cz = minCz; cz <= maxCz && checks < MAX_NEIGHBOR_CHECKS; cz++) {
            for (let cy = minCy; cy <= maxCy && checks < MAX_NEIGHBOR_CHECKS; cy++) {
              for (let cx = minCx; cx <= maxCx && checks < MAX_NEIGHBOR_CHECKS; cx++) {
                let j = this.gridHead[this.cellIndex(cx, cy, cz)];
                while (j !== -1 && checks < MAX_NEIGHBOR_CHECKS) {
                  if (j !== i && aliveArr[j] === 1) {
                    checks++;
                    const dx = xArr[i] - xArr[j];
                    const dy = yArr[i] - yArr[j];
                    const dz = zArr[i] - zArr[j];
                    const sumR = (ir + radArr[j]) * CONTACT_PACK;
                    const sy = dy * INV_VERTICAL_SQUASH;
                    const ellipDistSq = dx * dx + sy * sy + dz * dz;

                    if (ellipDistSq < sumR * sumR) {
                      let ndx = dx;
                      let nsy = sy;
                      let ndz = dz;
                      let ellipDist: number;
                      if (ellipDistSq < 1e-6) {
                        ndx = ((i & 7) - 3.5) * 0.01;
                        nsy = 0.02;
                        ndz = ((j & 7) - 3.5) * 0.01;
                        ellipDist = Math.sqrt(ndx * ndx + nsy * nsy + ndz * ndz);
                      } else {
                        ellipDist = Math.sqrt(ellipDistSq);
                      }

                      const overlap = sumR - ellipDist;
                      const invDist = 1 / ellipDist;
                      const nx = ndx * invDist;
                      const ny = nsy * invDist;
                      const nz = ndz * invDist;
                      const pushX = nx * overlap * SEPARATION_RELAX;
                      const pushY = ny * overlap * VERTICAL_SQUASH * SEPARATION_RELAX;
                      const pushZ = nz * overlap * SEPARATION_RELAX;

                      const sJ = asleepArr[j] === 1 ? -1 : awakeSlotMap[j];
                      if (sJ === -1) {
                        accPushX += pushX;
                        accPushY += pushY;
                        accPushZ += pushZ;
                        if (ny > 0.15) {
                          prevXPool[sI] += (xArr[i] - prevXPool[sI]) * 0.9;
                          prevZPool[sI] += (zArr[i] - prevZPool[sI]) * 0.9;
                        }
                      } else {
                        const jx = clamp(pushX * 0.5, -MAX_PUSH_PER_SUBSTEP, MAX_PUSH_PER_SUBSTEP);
                        const jy = clamp(pushY * 0.5, -MAX_PUSH_PER_SUBSTEP, MAX_PUSH_PER_SUBSTEP);
                        const jz = clamp(pushZ * 0.5, -MAX_PUSH_PER_SUBSTEP, MAX_PUSH_PER_SUBSTEP);
                        accPushX += jx;
                        accPushY += jy;
                        accPushZ += jz;
                        xArr[j] -= jx;
                        yArr[j] -= jy;
                        zArr[j] -= jz;
                        prevYPool[sJ] -= jy;
                        if (ny > 0.15) {
                          prevXPool[sI] += (xArr[i] - prevXPool[sI]) * 0.9;
                          prevZPool[sI] += (zArr[i] - prevZPool[sI]) * 0.9;
                        } else if (ny < -0.15) {
                          prevXPool[sJ] += (xArr[j] - prevXPool[sJ]) * 0.9;
                          prevZPool[sJ] += (zArr[j] - prevZPool[sJ]) * 0.9;
                        }
                      }
                    }
                  }
                  j = this.cellNext[j];
                }
              }
            }
          }

          if (accPushX !== 0 || accPushY !== 0 || accPushZ !== 0) {
            const cxPush = clamp(accPushX, -MAX_PUSH_PER_SUBSTEP, MAX_PUSH_PER_SUBSTEP);
            let cyPush = clamp(accPushY, -MAX_PUSH_PER_SUBSTEP, MAX_PUSH_PER_SUBSTEP);
            const czPush = clamp(accPushZ, -MAX_PUSH_PER_SUBSTEP, MAX_PUSH_PER_SUBSTEP);
            // Unified heightfield anti-ratchet clamp (fixes legacy zoneIdx === 0 mismatch!)
            if (cyPush > 0) {
              const localSupport = this.worldEnabled
                ? this.heightfield.getSupportYAt(xArr[i], zArr[i])
                : 0;
              if (yArr[i] - localSupport >= 2.2) {
                cyPush = 0;
              }
            }
            xArr[i] += cxPush;
            yArr[i] += cyPush;
            zArr[i] += czPush;
            prevYPool[sI] += cyPush;
          }
        }

        // 2c. Unified heightfield floor + bounds + facility pad exclusion
        for (let a = 0; a < activeLen; a++) {
          const i = activeParticles[a];
          const s = activeSlots[a];
          const r = radArr[i];
          const terrainY = this.worldEnabled
            ? this.heightfield.getSupportYAt(xArr[i], zArr[i])
            : 0;
          const minY = terrainY + r * FLOOR_Y_MULT;

          if (yArr[i] < minY) {
            yArr[i] = minY;
            prevXPool[s] += (xArr[i] - prevXPool[s]) * 0.92;
            prevZPool[s] += (zArr[i] - prevZPool[s]) * 0.92;
          }

          if (xArr[i] < WORLD_MIN_X) {
            xArr[i] = WORLD_MIN_X;
            prevXPool[s] = xArr[i];
          } else if (xArr[i] > WORLD_MAX_X) {
            xArr[i] = WORLD_MAX_X;
            prevXPool[s] = xArr[i];
          }

          if (zArr[i] < WORLD_MIN_Z) {
            zArr[i] = WORLD_MIN_Z;
            prevZPool[s] = zArr[i];
          } else if (zArr[i] > WORLD_MAX_Z) {
            zArr[i] = WORLD_MAX_Z;
            prevZPool[s] = zArr[i];
          }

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

      for (let a = 0; a < activeLen; a++) {
        const i = activeParticles[a];
        const oldCid = activeOldChunks[a];
        const newCid = this.worldToChunk(xArr[i], zArr[i]);
        if (newCid !== oldCid) {
          this.chunkMove(i, oldCid, newCid);
        }
      }

      this.version++;
      this.nearbyVersion++;
    }

    // 3. Sleep, rotation & truck-dump compaction check
    const sleepNetSpeedThreshold = Math.max(
      SLEEP_NET_SPEED_THRESHOLD,
      this.sleepVelocityThreshold,
    );
    const frameStartXPool = this.awakeFrameStartX;
    const frameStartYPool = this.awakeFrameStartY;
    const frameStartZPool = this.awakeFrameStartZ;
    const sleepTimerPool = this.awakeSleepTimer;
    const awakeAgePool = this.awakeAgePool;

    let writeIdx = 0;
    for (let a = 0; a < awakeList.length; a++) {
      const i = awakeList[a];
      if (aliveArr[i] === 0) {
        this.freeAwakeSlot(i);
        continue;
      }

      const slot = awakeSlotMap[i];
      if (slot === -1) {
        asleepArr[i] = 1;
        continue;
      }

      awakeAgePool[slot] += physDt;

      let wasCulled = false;
      if (useCull) {
        const dx = xArr[i] - cullX!;
        const dz = zArr[i] - cullZ!;
        if (dx * dx + dz * dz > activeRadiusSq) {
          wasCulled = true;
        }
      }

      let shouldSleep = false;
      if (wasCulled) {
        if (awakeAgePool[slot] >= FORCE_SLEEP_AGE_SEC) {
          shouldSleep = true;
        }
      } else {
        const netDx = xArr[i] - frameStartXPool[slot];
        const netDy = yArr[i] - frameStartYPool[slot];
        const netDz = zArr[i] - frameStartZPool[slot];
        const netSpeed = Math.hypot(netDx, netDy, netDz) * invPhysDt;
        const netHorizSpeed = Math.hypot(netDx, netDz) * invPhysDt;

        if (netHorizSpeed > ROLL_ROTATION_MIN_HORIZ_SPEED) {
          const invR = 1 / Math.max(0.2, radArr[i]);
          this.rotX[i] += netDz * invR * 0.65;
          this.rotZ[i] -= netDx * invR * 0.65;
        }

        if (netSpeed < sleepNetSpeedThreshold) {
          sleepTimerPool[slot] += physDt;
          if (sleepTimerPool[slot] >= SLEEP_DURATION_SEC) {
            shouldSleep = true;
          }
        } else {
          sleepTimerPool[slot] = 0;
        }

        if (
          !shouldSleep &&
          ((awakeAgePool[slot] >= FORCE_SLEEP_AGE_SEC && netSpeed < FORCE_SLEEP_MAX_SPEED) ||
            awakeAgePool[slot] >= 3.8)
        ) {
          shouldSleep = true;
        }
      }

      if (shouldSleep) {
        // Compact settled dumped items past MAX_SHELL_CAP_PER_CELL (or inside inactive chunks) into heightfield
        if (this.worldEnabled && this.isDumped[i] === 1) {
          const curCid = this.worldToChunk(xArr[i], zArr[i]);
          const cIdx = this.heightfield.resolveUnblockedCellForDeposit(xArr[i], zArr[i]);
          if (this.chunkActive[curCid] === 0 || this.cellShellCount[cIdx] >= MAX_SHELL_CAP_PER_CELL) {
            const wt = this.getObjectWeightKg(i);
            this.heightfield.addMassAtCell(cIdx, wt);
            this.uncompactedDumpedMassKg = Math.max(0, this.uncompactedDumpedMassKg - wt);
            this.chunkUnlink(i, curCid);
            this.freeParticleSlot(i);
            this.version++;
            continue;
          } else {
            // Keep visible on top of cell & count toward cell occupancy
            this.homeCell[i] = cIdx;
            if (this.cellShellCount[cIdx] < 255) this.cellShellCount[cIdx]++;
            this.cellShellMassKg[cIdx] += this.getObjectWeightKg(i);
            // Fold into heightfield mass now that it's a resting shell item (keeps cell mass exact!)
            const wt = this.getObjectWeightKg(i);
            this.heightfield.addMassAtCell(cIdx, wt);
            this.uncompactedDumpedMassKg = Math.max(0, this.uncompactedDumpedMassKg - wt);
            this.isDumped[i] = 0;
          }
        }
        asleepArr[i] = 1;
        this.freeAwakeSlot(i);
        continue;
      }

      awakeList[writeIdx++] = i;
    }
    awakeList.length = writeIdx;
  }

  private worldToChunk(wx: number, wz: number): number {
    const cx = clamp(((wx - GRID_MIN_X) * INV_CHUNK_SIZE) | 0, 0, CHUNK_NX - 1);
    const cz = clamp(((wz - GRID_MIN_Z) * INV_CHUNK_SIZE) | 0, 0, CHUNK_NZ - 1);
    return cz * CHUNK_NX + cx;
  }

  private chunkInsert(idx: number, cid: number): void {
    this.chunkNext[idx] = this.chunkHead[cid];
    this.chunkHead[cid] = idx;
  }

  private chunkUnlink(idx: number, cid: number): void {
    let prev = -1;
    let cur = this.chunkHead[cid];
    while (cur !== -1) {
      if (cur === idx) {
        if (prev === -1) {
          this.chunkHead[cid] = this.chunkNext[cur];
        } else {
          this.chunkNext[prev] = this.chunkNext[cur];
        }
        this.chunkNext[idx] = -1;
        return;
      }
      prev = cur;
      cur = this.chunkNext[cur];
    }
  }

  private chunkMove(idx: number, oldCid: number, newCid: number): void {
    this.chunkUnlink(idx, oldCid);
    this.chunkInsert(idx, newCid);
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
    return (((cx * 73856093) ^ (cy * 19349663) ^ (cz * 83492791)) & GRID_HASH_MASK) >>> 0;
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

/**
 * Live LandfillPileAdapter bridging WorkerSoAStore (`landfill_zone`) directly to
 * PhysicalPileStore so assigned workers excavate real 3D items & deplete the heightfield.
 */
export function createPileStoreLandfillAdapter(pile: PhysicalPileStore): LandfillPileAdapter {
  return {
    queryNearbyIndices: (x, z, radius, outIndices) => {
      outIndices.length = 0;
      const found = pile.queryNearbyIndices(x, z, radius, 48);
      for (let i = 0; i < found.length; i++) {
        outIndices.push(found[i]);
      }
      return outIndices.length;
    },
    getItemId: (idx) => {
      if (!pile.alive[idx]) return '';
      return PHASE1_ACTIVE_WASTE[pile.typeIdx[idx]]?.id ?? '';
    },
    removeItem: (idx) => {
      const removed = pile.removeItem(idx);
      if (!removed) return null;
      return { itemId: removed.itemId, kg: removed.weightKg };
    },
    depleteHeightfieldFallback: (x, z, kg) => {
      // Phase M1.1: When chunk >38m from player is unloaded, workers still excavate
      // directly from DepletableHeightfield so ZONA 1-5 routes never stall!
      return pile.heightfield.removeMassAt(x, z, kg).removedKg;
    },
  };
}
