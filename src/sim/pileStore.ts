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
  rotX?: number;
  rotY?: number;
  rotZ?: number;
  scale?: number;
  sizeMult?: number;
  variantIdx?: number;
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
const DEFAULT_CELL_SIZE = 1.15; // >= 2 * MAX_PARTICLE_RADIUS (0.56m)
const DEFAULT_VERLET_SUBSTEPS = 4;
const MAX_PARTICLE_RADIUS = 0.56;
const VERTICAL_SQUASH = 0.62;
const INV_VERTICAL_SQUASH = 1 / VERTICAL_SQUASH;
const CONTACT_PACK = 0.88;
const FLOOR_Y_MULT = 0.55;
const DEFAULT_GRAVITY = -38.0;
const DEFAULT_VARIANT_COUNT = 4;
const DEFAULT_SIZE_SCALE_MIN = 1.0;
const DEFAULT_SIZE_SCALE_MAX = 4.0;
const DAMPING = 0.94;
const SLEEP_DURATION_SEC = 0.35;
const MAX_SUBSTEP_DT = 0.05;
const MAX_STEP_DISPLACEMENT = 0.45;
const MAX_NEIGHBOR_CHECKS = 256;

// Landfill playable footprint & bounds (ZONA 1 TPST Bantar Gebang, cleanly north of central spine)
const MOUNTAIN_MIN_X = -14.5;
const MOUNTAIN_MAX_X = 11.5;
const MOUNTAIN_MIN_Z = -26.0;
const MOUNTAIN_MAX_Z = -2.2;

const LANDFILL_MIN_X = -15.5;
const LANDFILL_MAX_X = 12.5;
const LANDFILL_MIN_Z = -27.0;
const LANDFILL_MAX_Z = -1.2;

// 3D Spatial Hash Grid bounds (covers full landfill with headroom)
const GRID_MIN_X = -17.0;
const GRID_MAX_X = 14.0;
const GRID_MIN_Y = 0.0;
const GRID_MAX_Y = 22.0;
const GRID_MIN_Z = -28.5;
const GRID_MAX_Z = 2.0;

// Precomputed lookup tables for PHASE1_ACTIVE_WASTE
const ITEM_ID_TO_TYPE_IDX: Readonly<Record<string, number>> = Object.fromEntries(
  PHASE1_ACTIVE_WASTE.map((item, idx) => [item.id, idx]),
);

const ITEM_RADIUS_BY_ID: Readonly<Record<string, number>> = {
  organic_veg: 0.32,
  organic_bone: 0.29,
  paper_cardboard: 0.34,
  textile_clothes: 0.33,
  plastic_pet_clear: 0.24,
  plastic_pet_dirty: 0.25,
  plastic_sachet: 0.24,
  metal_aluminum: 0.24,
  metal_iron: 0.35,
  glass_shards: 0.31,
};

/** Per-type tight bounding radii (0.24..0.35m) matching PHASE1_ACTIVE_WASTE order. */
export const TYPE_RADIUS: readonly number[] = PHASE1_ACTIVE_WASTE.map(
  (item) => ITEM_RADIUS_BY_ID[item.id] ?? 0.3,
);

const TYPE_WEIGHT_KG = Float32Array.from(PHASE1_ACTIVE_WASTE, (item) => item.unitWeightKg);
const TYPE_IS_SHARP = Uint8Array.from(PHASE1_ACTIVE_WASTE, (item) =>
  item.tags.includes('Sharp') ? 1 : 0,
);
const PET_CLEAR_TYPE_IDX = ITEM_ID_TO_TYPE_IDX['plastic_pet_clear'] ?? 0;

// Real Kumparan / UPST DLH 2025 Bantar Gebang composition weights:
// ~45% Organic (veg 3.5 + bone 0.8), ~34% Plastic (dirty PET 1.6 + sachet 1.2 + clear PET 0.45),
// ~8% Textile (0.8), ~5% Paper (0.5), ~8% Metal & Glass (0.25 each)
const PILE_SPAWN_WEIGHTS: ReadonlyArray<{ typeIdx: number; weight: number }> = [
  { typeIdx: ITEM_ID_TO_TYPE_IDX['organic_veg'] ?? 0, weight: 3.5 },
  { typeIdx: ITEM_ID_TO_TYPE_IDX['organic_bone'] ?? 0, weight: 0.8 },
  { typeIdx: ITEM_ID_TO_TYPE_IDX['plastic_pet_dirty'] ?? 0, weight: 1.6 },
  { typeIdx: ITEM_ID_TO_TYPE_IDX['plastic_sachet'] ?? 0, weight: 1.2 },
  { typeIdx: ITEM_ID_TO_TYPE_IDX['textile_clothes'] ?? 0, weight: 0.8 },
  { typeIdx: ITEM_ID_TO_TYPE_IDX['paper_cardboard'] ?? 0, weight: 0.5 },
  { typeIdx: ITEM_ID_TO_TYPE_IDX['plastic_pet_clear'] ?? 0, weight: 0.45 },
  { typeIdx: ITEM_ID_TO_TYPE_IDX['metal_aluminum'] ?? 0, weight: 0.25 },
  { typeIdx: ITEM_ID_TO_TYPE_IDX['metal_iron'] ?? 0, weight: 0.25 },
  { typeIdx: ITEM_ID_TO_TYPE_IDX['glass_shards'] ?? 0, weight: 0.25 },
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
 * Analytical Bantar Gebang mountain peak envelope at (x, z).
 * Forms a dramatic ~36°-40° pyramid/ridge rising from front edge (z ≈ -2.0)
 * up to tall organic peaks (~6.0-6.4m) at z ≈ -12..-20.
 */
function mountainPeakHeight(x: number, z: number): number {
  if (x < MOUNTAIN_MIN_X || x > MOUNTAIN_MAX_X || z < MOUNTAIN_MIN_Z || z > MOUNTAIN_MAX_Z) {
    return 0;
  }

  // Conical/pyramidal peaks with ~36-39 deg slopes (tan(37°) ≈ 0.75)
  const cone = (cx: number, cz: number, peakH: number, slopeX: number, slopeZ: number): number => {
    const dx = (x - cx) * slopeX;
    const dz = (z - cz) * slopeZ;
    return peakH - Math.sqrt(dx * dx + dz * dz);
  };

  let h = Math.max(
    // Main central peak (tallest ridge)
    cone(-1.8, -16.2, 6.2, 0.52, 0.50),
    // Left secondary peak
    cone(-8.8, -15.0, 5.2, 0.62, 0.56),
    // Right secondary peak
    cone(5.2, -15.2, 5.0, 0.62, 0.56),
    // Broad front-mid ridge rising cleanly from z ≈ -2.2 at ~34°
    cone(-1.6, -8.2, 3.7, 0.22, 0.52),
    // Front-left & front-right shoulders
    cone(-8.6, -6.6, 2.6, 0.38, 0.48),
    cone(5.6, -6.6, 2.5, 0.38, 0.48),
  );

  if (h <= 0.45) return 0;

  // Organic radial falloff so the ZONA 1 footprint has natural rounded/terraced lobes instead of a rigid rectangle
  const nx = (x - -1.5) / 13.0;
  const nz = (z - -14.0) / 11.8;
  const r2 = nx * nx + nz * nz;
  if (r2 > 1.05) return 0;
  const edgeSoft = clamp((1.05 - r2) * 2.2, 0, 1);
  h *= edgeSoft;
  if (h <= 0.35) return 0;

  // Subtle organic ridgeline undulation
  h += 0.16 * Math.sin(x * 0.45 + 0.7) * Math.cos(z * 0.48 - 0.4);

  // Softly taper only near back & side perimeter walls (keep front toe natural down to z = -2.0)
  const edgeX = Math.min(x - MOUNTAIN_MIN_X, MOUNTAIN_MAX_X - x);
  const edgeBackZ = z - MOUNTAIN_MIN_Z;
  const wallTaper = clamp(Math.min(edgeX, edgeBackZ) / 1.2, 0, 1);
  h *= 0.55 + 0.45 * wallTaper;

  return clamp(h, 0, 6.45);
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
  public rotX: Float32Array;
  public rotY: Float32Array;
  public rotZ: Float32Array;
  public scale: Float32Array;
  public sizeMult: Float32Array;
  public weightKg: Float32Array;
  public radius: Float32Array;
  public typeIdx: Uint8Array;
  public variantIdx: Uint8Array;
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
  private readonly gravity: number;
  private readonly variantCount: number;
  private readonly sizeScaleMin: number;
  private readonly sizeScaleMax: number;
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
    this.sizeScaleMax = Math.max(
      this.sizeScaleMin,
      tuning.sizeScaleMax ?? DEFAULT_SIZE_SCALE_MAX,
    );
    this.rng = options.rng ?? Math.random;

    this.x = new Float32Array(this.capacity);
    this.y = new Float32Array(this.capacity);
    this.z = new Float32Array(this.capacity);
    this.prevX = new Float32Array(this.capacity);
    this.prevY = new Float32Array(this.capacity);
    this.prevZ = new Float32Array(this.capacity);
    this.rotX = new Float32Array(this.capacity);
    this.rotY = new Float32Array(this.capacity);
    this.rotZ = new Float32Array(this.capacity);
    this.scale = new Float32Array(this.capacity);
    this.sizeMult = new Float32Array(this.capacity);
    this.weightKg = new Float32Array(this.capacity);
    this.radius = new Float32Array(this.capacity);
    this.typeIdx = new Uint8Array(this.capacity);
    this.variantIdx = new Uint8Array(this.capacity);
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
    this.rotX = growFloat(this.rotX);
    this.rotY = growFloat(this.rotY);
    this.rotZ = growFloat(this.rotZ);
    this.scale = growFloat(this.scale);
    this.sizeMult = growFloat(this.sizeMult);
    this.weightKg = growFloat(this.weightKg);
    this.radius = growFloat(this.radius);
    this.typeIdx = growUint8(this.typeIdx);
    this.variantIdx = growUint8(this.variantIdx);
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
    const objectWeightKg = TYPE_WEIGHT_KG[tIdx] * sizeMultVal;
    const rotXVal = opts.rotX ?? (this.rng() - 0.5) * Math.PI * 1.25;
    const rotYVal = opts.rotY ?? this.rng() * Math.PI * 2;
    const rotZVal = opts.rotZ ?? (this.rng() - 0.5) * Math.PI * 1.25;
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
    this.rotX[idx] = rotXVal;
    this.rotY[idx] = rotYVal;
    this.rotZ[idx] = rotZVal;
    this.scale[idx] = scaleVal;
    this.sizeMult[idx] = sizeMultVal;
    this.weightKg[idx] = objectWeightKg;
    this.radius[idx] = radiusVal;
    this.typeIdx[idx] = tIdx;
    this.variantIdx[idx] = variantVal;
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
    this.totalWeightKg += objectWeightKg;
    this.dirtyTypeMask |= 1 << tIdx;

    return idx;
  }

  /**
   * Populates the towering Bantar Gebang mountain made 100% of real individual pickable objects
   * using a true bottom-up 3D hexagonal close-packed (HCP) layered pyramid/ridge builder.
   * Zero initial overlap, natural ~36°-40° slopes, pre-settled (asleep = 1) for 0 ms/frame idle cost.
   */
  public populateInitialMountain(targetCount = 4200, rng: () => number = this.rng): void {
    if (targetCount <= 0) return;

    const dx = 1.04;
    const dz = 0.90; // dx * sqrt(3)/2 for hexagonal close-packing
    const dy = 0.48; // vertical layer step tuned for ellipsoidal vertical stacking (0.62 squash)
    const baseR = 0.22;
    const jitter = 0.04;
    const maxLayers = 13;

    // Collect valid bottom-up HCP lattice sites inside the mountain envelope.
    // Broad base skirt (tapering gently to the front toe z ≈ -2.2) ensures all 4200
    // polydisperse (1x-4x) objects fit cleanly on HCP sites forming a realistic 4.0-6.2m mountain.
    const sites: Array<{ x: number; y: number; z: number; layer: number }> = [];

    for (let layer = 0; layer < maxLayers; layer++) {
      const layerY = baseR + layer * dy;
      const layerOffsetX = (layer & 1) === 1 ? dx * 0.5 : 0;
      const layerOffsetZ = (layer & 1) === 1 ? dz / 3 : 0;

      let rowIdx = 0;
      for (let gz = MOUNTAIN_MAX_Z - 0.4; gz >= MOUNTAIN_MIN_Z + 0.4; gz -= dz) {
        const pzBase = gz - layerOffsetZ;
        if (pzBase < MOUNTAIN_MIN_Z + 0.35 || pzBase > MOUNTAIN_MAX_Z - 0.2) {
          rowIdx++;
          continue;
        }
        const rowOffsetX = (rowIdx & 1) === 1 ? dx * 0.5 : 0;

        for (let gx = MOUNTAIN_MIN_X + 0.4; gx <= MOUNTAIN_MAX_X - 0.4; gx += dx) {
          const pxBase = gx + rowOffsetX + layerOffsetX;
          if (pxBase < MOUNTAIN_MIN_X + 0.35 || pxBase > MOUNTAIN_MAX_X - 0.35) continue;

          const frontTaper = clamp((MOUNTAIN_MAX_Z - pzBase) / 4.0, 0.15, 1);
          const peakH = Math.max(4.4 * frontTaper, mountainPeakHeight(pxBase, pzBase) * 1.05);
          if (peakH < layerY) continue;

          // Keep clear of facility pads
          let insideZone = false;
          for (let zIdx = 0; zIdx < FACILITY_ZONES.length; zIdx++) {
            const zone = FACILITY_ZONES[zIdx];
            const zdx = pxBase - zone.x;
            const zdz = pzBase - zone.z;
            const padR = zone.radius + MAX_PARTICLE_RADIUS + 0.1;
            if (zdx * zdx + zdz * zdz < padR * padR) {
              insideZone = true;
              break;
            }
          }
          if (insideZone) continue;

          sites.push({ x: pxBase, y: layerY, z: pzBase, layer });
        }
        rowIdx++;
      }
    }

    // Spawn bottom-up; if envelope has slightly more sites than targetCount,
    // thin excess sites uniformly across layers so the full peak silhouette stays intact.
    const totalSites = sites.length;
    const spawnLimit = Math.min(targetCount, totalSites);
    let spawned = 0;

    if (totalSites <= targetCount) {
      for (let s = 0; s < totalSites; s++) {
        this.spawnMountainSite(sites[s], jitter, rng);
        spawned++;
      }
    } else {
      // Deterministic Bresenham-style selection keeps bottom-up order AND preserves upper peaks
      let acc = 0;
      for (let s = 0; s < totalSites && spawned < spawnLimit; s++) {
        acc += spawnLimit;
        if (acc >= totalSites) {
          acc -= totalSites;
          this.spawnMountainSite(sites[s], jitter, rng);
          spawned++;
        }
      }
    }

    // If caller requested more than the HCP envelope holds, distribute across the full
    // mountain footprint using a coarse heightmap so extra pieces fill valleys naturally
    // rather than stacking into tall spires.
    const footprintSpanX = MOUNTAIN_MAX_X - MOUNTAIN_MIN_X - 0.8;
    const footprintSpanZ = MOUNTAIN_MAX_Z - MOUNTAIN_MIN_Z - 0.8;
    const hmCols = 24;
    const hmRows = 22;
    const colCounts = new Uint16Array(hmCols * hmRows);
    for (let i = 0; i < this.count; i++) {
      if (this.alive[i] === 0) continue;
      const hx = clamp(
        Math.floor(((this.x[i] - MOUNTAIN_MIN_X) / (MOUNTAIN_MAX_X - MOUNTAIN_MIN_X)) * hmCols),
        0,
        hmCols - 1,
      );
      const hz = clamp(
        Math.floor(((this.z[i] - MOUNTAIN_MIN_Z) / (MOUNTAIN_MAX_Z - MOUNTAIN_MIN_Z)) * hmRows),
        0,
        hmRows - 1,
      );
      colCounts[hz * hmCols + hx]++;
    }

    let guard = 0;
    while (spawned < targetCount && guard < targetCount * 8) {
      guard++;
      // Best-of-4 candidate selection: pick the lowest column relative to mountainPeakHeight
      let bestX = 0;
      let bestZ = 0;
      let bestPeak = 0;
      let bestScore = Infinity;
      let bestCell = -1;

      for (let c = 0; c < 4; c++) {
        const px = MOUNTAIN_MIN_X + 0.4 + rng() * footprintSpanX;
        const pz = MOUNTAIN_MIN_Z + 0.4 + rng() * footprintSpanZ;
        const peakH = mountainPeakHeight(px, pz);
        if (peakH <= 0.15) continue;

        let insideZone = false;
        for (let zIdx = 0; zIdx < FACILITY_ZONES.length; zIdx++) {
          const zone = FACILITY_ZONES[zIdx];
          const zdx = px - zone.x;
          const zdz = pz - zone.z;
          const padR = zone.radius + MAX_PARTICLE_RADIUS + 0.1;
          if (zdx * zdx + zdz * zdz < padR * padR) {
            insideZone = true;
            break;
          }
        }
        if (insideZone) continue;

        const hx = clamp(
          Math.floor(((px - MOUNTAIN_MIN_X) / (MOUNTAIN_MAX_X - MOUNTAIN_MIN_X)) * hmCols),
          0,
          hmCols - 1,
        );
        const hz = clamp(
          Math.floor(((pz - MOUNTAIN_MIN_Z) / (MOUNTAIN_MAX_Z - MOUNTAIN_MIN_Z)) * hmRows),
          0,
          hmRows - 1,
        );
        const cellIdx = hz * hmCols + hx;
        const score = colCounts[cellIdx] - peakH * 1.1;
        if (score < bestScore) {
          bestScore = score;
          bestX = px;
          bestZ = pz;
          bestPeak = peakH;
          bestCell = cellIdx;
        }
      }

      if (bestCell === -1) continue;
      colCounts[bestCell]++;

      this.spawnMountainSite(
        {
          x: bestX,
          y: baseR + rng() * bestPeak,
          z: bestZ,
          layer: maxLayers,
        },
        jitter,
        rng,
      );
      spawned++;
    }

    // Mathematically guarantee ZERO floating particles and tight ellipsoidal seating
    this.groundAllParticlesBottomUp();

    // Run 12 quick real-gravity Verlet settling steps (dt = 1/60) on the top 25% highest
    // particles so EVERY top object genuinely falls & seats itself tightly before sleeping.
    const aliveSorted: number[] = [];
    for (let i = 0; i < this.count; i++) {
      if (this.alive[i] === 1) {
        aliveSorted.push(i);
      }
    }
    if (aliveSorted.length > 0) {
      aliveSorted.sort((a, b) => this.y[a] - this.y[b]);
      const startTop = Math.floor(aliveSorted.length * 0.75);
      for (let k = startTop; k < aliveSorted.length; k++) {
        const idx = aliveSorted[k];
        this.asleep[idx] = 0;
        this.sleepTimer[idx] = 0;
        if (this.isInAwakeList[idx] === 0) {
          this.isInAwakeList[idx] = 1;
          this.awakeIndices.push(idx);
        }
      }

      for (let s = 0; s < 12; s++) {
        this.step(1 / 60);
      }

      // Put all remaining awake particles cleanly back to sleep for 0 ms/frame idle cost
      for (let a = 0; a < this.awakeIndices.length; a++) {
        const idx = this.awakeIndices[a];
        if (this.alive[idx] === 1) {
          this.asleep[idx] = 1;
          this.sleepTimer[idx] = 0;
          this.prevX[idx] = this.x[idx];
          this.prevY[idx] = this.y[idx];
          this.prevZ[idx] = this.z[idx];
        }
        this.isInAwakeList[idx] = 0;
      }
      this.awakeIndices.length = 0;

      // Seat any top-25% particle that was still mid-fall at frame 12 so ZERO particles freeze in mid-air
      const topParticles = aliveSorted.slice(startTop);
      topParticles.sort((a, b) => this.y[a] - this.y[b]);
      for (let k = 0; k < topParticles.length; k++) {
        const idx = topParticles[k];
        if (this.alive[idx] === 0) continue;
        const ir = this.radius[idx];
        const floorY = ir * FLOOR_Y_MULT;
        if (this.y[idx] <= floorY + 0.02) continue;

        const ix = this.x[idx];
        const iz = this.z[idx];
        const searchR = ir + MAX_PARTICLE_RADIUS + 0.05;
        const minCx = this.worldToCellX(ix - searchR);
        const maxCx = this.worldToCellX(ix + searchR);
        const minCz = this.worldToCellZ(iz - searchR);
        const maxCz = this.worldToCellZ(iz + searchR);

        let highestUnderY = floorY;
        let hasUnderSupport = false;
        for (let cz = minCz; cz <= maxCz; cz++) {
          for (let cx = minCx; cx <= maxCx; cx++) {
            for (let cy = 0; cy < this.gridNy; cy++) {
              let j = this.gridHead[this.cellIndex(cx, cy, cz)];
              while (j !== -1) {
                if (j !== idx && this.alive[j] === 1 && this.y[j] < this.y[idx]) {
                  const dx = ix - this.x[j];
                  const dz = iz - this.z[j];
                  const horizDistSq = dx * dx + dz * dz;
                  const sumR = (ir + this.radius[j]) * CONTACT_PACK;
                  const strictMaxH = sumR * 0.74;
                  if (horizDistSq <= strictMaxH * strictMaxH) {
                    const contactY =
                      this.y[j] + Math.sqrt(sumR * sumR - horizDistSq) * VERTICAL_SQUASH;
                    if (contactY > highestUnderY) {
                      highestUnderY = contactY;
                    }
                    const dy = this.y[idx] - this.y[j];
                    if (dy <= sumR * 0.78) {
                      hasUnderSupport = true;
                    }
                  }
                }
                j = this.cellNext[j];
              }
            }
          }
        }

        if (!hasUnderSupport) {
          this.y[idx] = highestUnderY;
          this.prevY[idx] = highestUnderY;
          this.gridUpdate(idx);
        }
      }

      this.markAllDirty();
    }
  }

  /**
   * Bottom-up deterministic ellipsoidal drop-and-roll grounding pass:
   * Sorts all alive particles by ascending Y, clears & rebuilds the 3D spatial grid
   * incrementally, and drops every particle onto either the ground floor (ir * 0.55)
   * or genuine underneath support (horizDist <= 0.68 * sumR) using ellipsoidal vertical
   * contact (VERTICAL_SQUASH = 0.62).
   * If a particle only grazes a neighbor's side edge (overhang), it rolls outward downhill
   * away from that neighbor (up to 6 attempts) until squarely supported or on the floor.
   * Final resting height strictly considers only underneath neighbors (horizDist <= 0.72 * sumR).
   */
  public groundAllParticlesBottomUp(): void {
    const aliveList: number[] = [];
    for (let i = 0; i < this.count; i++) {
      if (this.alive[i] === 1) {
        aliveList.push(i);
      }
    }
    if (aliveList.length === 0) return;

    const xArr = this.x;
    const yArr = this.y;
    const zArr = this.z;
    const prevXArr = this.prevX;
    const prevYArr = this.prevY;
    const prevZArr = this.prevZ;
    const radArr = this.radius;
    const asleepArr = this.asleep;
    const sleepTimerArr = this.sleepTimer;

    aliveList.sort((a, b) => yArr[a] - yArr[b]);

    // Clear 3D spatial grid & awake list
    this.gridHead.fill(-1);
    for (let i = 0; i < this.count; i++) {
      this.particleCell[i] = -1;
      this.cellPrev[i] = -1;
      this.cellNext[i] = -1;
    }
    this.awakeIndices.length = 0;
    this.isInAwakeList.fill(0);

    const MAX_ROLL_ATTEMPTS = 6;

    for (let k = 0; k < aliveList.length; k++) {
      const i = aliveList[k];
      let ix = xArr[i];
      let iz = zArr[i];
      const ir = radArr[i];
      const floorY = ir * FLOOR_Y_MULT;

      for (let attempt = 0; attempt < MAX_ROLL_ATTEMPTS; attempt++) {
        const searchR = ir + MAX_PARTICLE_RADIUS + 0.05;
        const minCx = this.worldToCellX(ix - searchR);
        const maxCx = this.worldToCellX(ix + searchR);
        const minCz = this.worldToCellZ(iz - searchR);
        const maxCz = this.worldToCellZ(iz + searchR);

        let supportY = floorY;
        let supportJ = -1;
        let supportHorizDist = 0;
        let supportSumR = 0;

        for (let cz = minCz; cz <= maxCz; cz++) {
          for (let cx = minCx; cx <= maxCx; cx++) {
            for (let cy = 0; cy < this.gridNy; cy++) {
              let j = this.gridHead[this.cellIndex(cx, cy, cz)];
              while (j !== -1) {
                const dx = ix - xArr[j];
                const dz = iz - zArr[j];
                const horizDistSq = dx * dx + dz * dz;
                const sumR = (ir + radArr[j]) * CONTACT_PACK;
                if (horizDistSq < sumR * sumR) {
                  const contactY =
                    yArr[j] + Math.sqrt(sumR * sumR - horizDistSq) * VERTICAL_SQUASH;
                  if (contactY > supportY) {
                    supportY = contactY;
                    supportJ = j;
                    supportHorizDist = Math.sqrt(horizDistSq);
                    supportSumR = sumR;
                  }
                }
                j = this.cellNext[j];
              }
            }
          }
        }

        // Grounded on floor OR genuinely underneath support (horizDist <= 0.68 * sumR) -> stable!
        if (supportJ === -1 || supportHorizDist <= supportSumR * 0.68) {
          break;
        }

        // Highest touching neighbor is a side-edge overhang -> roll outward downhill away from j
        const rdx = ix - xArr[supportJ];
        const rdz = iz - zArr[supportJ];
        const inv = supportHorizDist > 1e-4 ? 1 / supportHorizDist : 1;
        const push = supportSumR - supportHorizDist + 0.22;
        const targetX = ix + rdx * inv * push;
        const targetZ = iz + rdz * inv * push;
        ix = clamp(targetX, LANDFILL_MIN_X + ir, LANDFILL_MAX_X - ir);
        iz = clamp(targetZ, LANDFILL_MIN_Z + ir, LANDFILL_MAX_Z - ir);
        // If clamped against a landfill boundary wall, slide tangentially along the wall
        if (Math.abs(ix - targetX) > 1e-3 || Math.abs(iz - targetZ) > 1e-3) {
          const sign = ((i + attempt) & 1) === 0 ? 1 : -1;
          ix = clamp(ix - rdz * inv * 0.45 * sign, LANDFILL_MIN_X + ir, LANDFILL_MAX_X - ir);
          iz = clamp(iz + rdx * inv * 0.45 * sign, LANDFILL_MIN_Z + ir, LANDFILL_MAX_Z - ir);
        }

        // Keep outside facility pads
        for (let zIdx = 0; zIdx < FACILITY_ZONES.length; zIdx++) {
          const zone = FACILITY_ZONES[zIdx];
          const fdx = ix - zone.x;
          const fdz = iz - zone.z;
          const padR = zone.radius + ir + 0.1;
          const fdSq = fdx * fdx + fdz * fdz;
          if (fdSq < padR * padR) {
            const fd = Math.sqrt(fdSq) || 0.01;
            ix = zone.x + (fdx / fd) * padR;
            iz = zone.z + (fdz / fd) * padR;
          }
        }
      }

      // Final placement: compute supportY strictly from underneath neighbors (horizDist <= sumR * 0.72)
      let finalSupportY = floorY;
      const searchR = ir + MAX_PARTICLE_RADIUS + 0.05;
      const minCx = this.worldToCellX(ix - searchR);
      const maxCx = this.worldToCellX(ix + searchR);
      const minCz = this.worldToCellZ(iz - searchR);
      const maxCz = this.worldToCellZ(iz + searchR);

      for (let cz = minCz; cz <= maxCz; cz++) {
        for (let cx = minCx; cx <= maxCx; cx++) {
          for (let cy = 0; cy < this.gridNy; cy++) {
            let j = this.gridHead[this.cellIndex(cx, cy, cz)];
            while (j !== -1) {
              const dx = ix - xArr[j];
              const dz = iz - zArr[j];
              const horizDistSq = dx * dx + dz * dz;
              const sumR = (ir + radArr[j]) * CONTACT_PACK;
              const strictMaxH = sumR * 0.72;
              if (horizDistSq <= strictMaxH * strictMaxH) {
                const contactY = yArr[j] + Math.sqrt(sumR * sumR - horizDistSq) * VERTICAL_SQUASH;
                if (contactY > finalSupportY) {
                  finalSupportY = contactY;
                }
              }
              j = this.cellNext[j];
            }
          }
        }
      }

      // Resolve any remaining horizontal side-neighbor penetration at finalSupportY without raising into a cantilever
      for (let cz = minCz; cz <= maxCz; cz++) {
        for (let cx = minCx; cx <= maxCx; cx++) {
          for (let cy = 0; cy < this.gridNy; cy++) {
            let j = this.gridHead[this.cellIndex(cx, cy, cz)];
            while (j !== -1) {
              const dx = ix - xArr[j];
              const dy = finalSupportY - yArr[j];
              const dz = iz - zArr[j];
              const sumR = (ir + radArr[j]) * CONTACT_PACK;
              const sy = dy * INV_VERTICAL_SQUASH;
              const ellipDistSq = dx * dx + sy * sy + dz * dz;
              if (ellipDistSq < sumR * sumR * 0.64) {
                const hDist = Math.hypot(dx, dz);
                if (hDist > 1e-4) {
                  const neededH = Math.sqrt(Math.max(0, sumR * sumR * 0.72 - sy * sy));
                  if (neededH > hDist) {
                    const scale = neededH / hDist;
                    ix = clamp(xArr[j] + dx * scale, LANDFILL_MIN_X + ir, LANDFILL_MAX_X - ir);
                    iz = clamp(zArr[j] + dz * scale, LANDFILL_MIN_Z + ir, LANDFILL_MAX_Z - ir);
                  }
                }
              }
              j = this.cellNext[j];
            }
          }
        }
      }

      xArr[i] = ix;
      yArr[i] = finalSupportY;
      zArr[i] = iz;
      prevXArr[i] = ix;
      prevYArr[i] = finalSupportY;
      prevZArr[i] = iz;
      asleepArr[i] = 1;
      sleepTimerArr[i] = 0;

      this.gridInsert(i);
    }

    this.markAllDirty();
  }

  private spawnMountainSite(
    site: { x: number; y: number; z: number; layer: number },
    jitter: number,
    rng: () => number,
  ): void {
    const isFrontSlope = site.z >= -5.2;
    const tIdx =
      isFrontSlope && rng() < 0.28 ? PET_CLEAR_TYPE_IDX : pickWeightedTypeIdx(rng);
    const sizeMultVal =
      this.sizeScaleMin + Math.pow(rng(), 2.2) * (this.sizeScaleMax - this.sizeScaleMin);
    const variantVal = Math.floor(rng() * this.variantCount) % this.variantCount;
    const typeBaseR = TYPE_RADIUS[tIdx] ?? this.baseParticleRadius;
    const radiusVal = clamp(typeBaseR * Math.pow(sizeMultVal, 0.48), 0.22, MAX_PARTICLE_RADIUS);

    const px = clamp(
      site.x + (rng() - 0.5) * 2 * jitter,
      LANDFILL_MIN_X + 0.4,
      LANDFILL_MAX_X - 0.4,
    );
    const pz = clamp(
      site.z + (rng() - 0.5) * 2 * jitter,
      LANDFILL_MIN_Z + 0.4,
      LANDFILL_MAX_Z - 0.3,
    );
    const py = Math.max(radiusVal * FLOOR_Y_MULT, site.y + (rng() - 0.5) * jitter * 0.5);

    this.spawnObject(tIdx, px, py, pz, {
      rotX: (rng() - 0.5) * Math.PI * 1.25,
      rotY: rng() * Math.PI * 2,
      rotZ: (rng() - 0.5) * Math.PI * 1.25,
      scale: sizeMultVal,
      sizeMult: sizeMultVal,
      variantIdx: variantVal,
      radius: radiusVal,
      asleep: true,
    });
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
   * Wakes nearby asleep particles with y >= minY so upper trash tumbles down
   * when supporting items are picked or a truck dumps overhead, without collapsing
   * the entire sleeping mountain below.
   */
  public wakeRadius(wx: number, wz: number, searchRadius: number, minY = 0): void {
    const rSq = searchRadius * searchRadius;
    const minCx = this.worldToCellX(wx - searchRadius);
    const maxCx = this.worldToCellX(wx + searchRadius);
    const minCz = this.worldToCellZ(wz - searchRadius);
    const maxCz = this.worldToCellZ(wz + searchRadius);
    const minCy = this.worldToCellY(minY);

    for (let cz = minCz; cz <= maxCz; cz++) {
      for (let cx = minCx; cx <= maxCx; cx++) {
        for (let cy = minCy; cy < this.gridNy; cy++) {
          let idx = this.gridHead[this.cellIndex(cx, cy, cz)];
          while (idx !== -1) {
            const next = this.cellNext[idx];
            if (this.alive[idx] === 1 && this.asleep[idx] === 1 && this.y[idx] >= minY) {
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
    const weightKg = this.weightKg[idx];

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

    this.wakeRadius(rx, rz, 1.35, Math.max(0, ry - 0.25));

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
        const spread = Math.sqrt(this.rng()) * 0.92;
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
        const sy = 4.4 + this.rng() * 0.9;

        // Gentle outward cascade velocity so items stack into a ~38° cone and roll down naturally
        const speed = 0.22 + this.rng() * 0.55;
        const vx = Math.cos(angle) * speed;
        const vz = Math.sin(angle) * speed + 0.12;
        const vy = -1.2 - this.rng() * 0.9;

        const spawnedIdx = this.spawnObject(tIdx, sx, sy, sz, {
          vx,
          vy,
          vz,
          asleep: false,
        });

        const unitKg = this.weightKg[spawnedIdx];
        kgBudget -= unitKg;
        this.pendingDumpKg -= unitKg;
        spawnedThisStep++;
      }

      if (this.pendingDumpKg < 0) {
        this.pendingDumpKg = 0;
      }

      if (spawnedThisStep > 0) {
        this.wakeRadius(this.dumpX, this.dumpZ, 1.8, 0.8);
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
        yArr[i] += vy + this.gravity * subDtSq;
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

        const searchR = (ir + MAX_PARTICLE_RADIUS) * CONTACT_PACK + 0.04;
        const searchY = searchR * VERTICAL_SQUASH + 0.04;

        const minCx = this.worldToCellX(ix - searchR);
        const maxCx = this.worldToCellX(ix + searchR);
        const minCy = this.worldToCellY(iy - searchY);
        const maxCy = this.worldToCellY(iy + searchY);
        const minCz = this.worldToCellZ(iz - searchR);
        const maxCz = this.worldToCellZ(iz + searchR);

        let checks = 0;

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
                    let ellipDist: number;
                    let ndx = dx;
                    let nsy = sy;
                    let ndz = dz;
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
                    const pushX = nx * overlap;
                    const pushY = ny * overlap * VERTICAL_SQUASH;
                    const pushZ = nz * overlap;

                    if (asleepArr[j] === 1) {
                      // Full rigid push out of sleeping pile so awake items never sink
                      xArr[i] += pushX;
                      yArr[i] += pushY;
                      zArr[i] += pushZ;
                      if (ny > 0.15) {
                        prevXArr[i] += (xArr[i] - prevXArr[i]) * 0.9;
                        prevZArr[i] += (zArr[i] - prevZArr[i]) * 0.9;
                      }
                    } else {
                      xArr[i] += pushX * 0.5;
                      yArr[i] += pushY * 0.5;
                      zArr[i] += pushZ * 0.5;
                      xArr[j] -= pushX * 0.5;
                      yArr[j] -= pushY * 0.5;
                      zArr[j] -= pushZ * 0.5;
                      if (ny > 0.15) {
                        prevXArr[i] += (xArr[i] - prevXArr[i]) * 0.9;
                        prevZArr[i] += (zArr[i] - prevZArr[i]) * 0.9;
                      } else if (ny < -0.15) {
                        prevXArr[j] += (xArr[j] - prevXArr[j]) * 0.9;
                        prevZArr[j] += (zArr[j] - prevZArr[j]) * 0.9;
                      }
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
        const minY = r * FLOOR_Y_MULT;
        if (yArr[i] < minY) {
          yArr[i] = minY;
          prevXArr[i] += (xArr[i] - prevXArr[i]) * 0.92;
          prevZArr[i] += (zArr[i] - prevZArr[i]) * 0.92;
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

      if (speedSq > 0.16) {
        const invR = 1 / Math.max(0.2, radArr[i]);
        this.rotX[i] += vz * physDt * invR * 0.65;
        this.rotZ[i] -= vx * physDt * invR * 0.65;
      }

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
