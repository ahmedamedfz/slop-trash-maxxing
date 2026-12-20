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
  occluded?: boolean;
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
  /** Dominant landfill zone index (0..4) for this chunk, or -1 if outside all 5 zones. */
  zoneIdx: number;
  surfaceIndices: Int32Array;
  surfaceCount: number;
}

export interface LandfillZoneDef {
  id: string;
  name: string;
  cx: number;
  cz: number;
  rx: number;
  rz: number;
  peakHeight: number;
  areaHa: number;
  rotY: number;
  /** Backward-compatible aliases */
  peakH: number;
  hectares: number;
  share: number;
}

export interface ZoneElevationSample {
  height: number;
  zoneIdx: number;
}

export const WORLD_MIN_X = -800;
export const WORLD_MAX_X = 800;
export const WORLD_MIN_Z = -550;
export const WORLD_MAX_Z = 550;

const TOTAL_LANDFILL_HECTARES = 18.3 + 17.7 + 25.4 + 11.0 + 9.5; // 81.9 Ha

/**
 * Active front spill toe extending from ZONA 1 down to (-452, -32) right in front of
 * the player spawn (-460, -20) so the player immediately sees & picks real 3D trash on frame 1.
 */
export const ZONA1_FRONT_TOE = {
  cx: -430,
  cz: -65,
  rx: 55,
  rz: 48,
  peakHeight: 11.5,
} as const;

/**
 * True 1:1 scale 1.6 km × 1.1 km TPST Bantar Gebang 5-zone topographic mountain layout.
 * Shared between PhysicalPileStore and the 3D HLOD Proxy Mesh so both use identical geometry.
 * North = -Z, South = +Z, West = -X, East = +X.
 */
export const FIVE_ZONES_1600M: readonly LandfillZoneDef[] = [
  {
    id: 'zona_1',
    name: 'ZONA 1',
    cx: -355,
    cz: -205,
    rx: 190,
    rz: 150,
    peakHeight: 42.5,
    areaHa: 18.3,
    rotY: 0.18,
    peakH: 42.5,
    hectares: 18.3,
    share: 18.3 / TOTAL_LANDFILL_HECTARES,
  },
  {
    id: 'zona_2',
    name: 'ZONA 2',
    cx: -130,
    cz: 90,
    rx: 185,
    rz: 145,
    peakHeight: 46.8,
    areaHa: 17.7,
    rotY: -0.22,
    peakH: 46.8,
    hectares: 17.7,
    share: 17.7 / TOTAL_LANDFILL_HECTARES,
  },
  {
    id: 'zona_3',
    name: 'ZONA 3',
    cx: 155,
    cz: -180,
    rx: 220,
    rz: 160,
    peakHeight: 44.2,
    areaHa: 25.4,
    rotY: 0.12,
    peakH: 44.2,
    hectares: 25.4,
    share: 25.4 / TOTAL_LANDFILL_HECTARES,
  },
  {
    id: 'zona_4',
    name: 'ZONA 4',
    cx: 210,
    cz: 195,
    rx: 155,
    rz: 135,
    peakHeight: 39.0,
    areaHa: 11.0,
    rotY: -0.1,
    peakH: 39.0,
    hectares: 11.0,
    share: 11.0 / TOTAL_LANDFILL_HECTARES,
  },
  {
    id: 'zona_5',
    name: 'ZONA 5',
    cx: 520,
    cz: -90,
    rx: 140,
    rz: 135,
    peakHeight: 36.5,
    areaHa: 9.5,
    rotY: 0.05,
    peakH: 36.5,
    hectares: 9.5,
    share: 9.5 / TOTAL_LANDFILL_HECTARES,
  },
] as const;

/** Backward-compatible alias for FIVE_ZONES_1600M. */
export const FIVE_ZONES: readonly LandfillZoneDef[] = FIVE_ZONES_1600M;

// Precomputed trig tables for fast rotated-ellipse sampling in sampleZoneElevation & populateInitialPile
const ZONE_COS_ROT = Float64Array.from(FIVE_ZONES_1600M, (z) => Math.cos(z.rotY));
const ZONE_SIN_ROT = Float64Array.from(FIVE_ZONES_1600M, (z) => Math.sin(z.rotY));
const ZONE_INV_RX = Float64Array.from(FIVE_ZONES_1600M, (z) => 1 / z.rx);
const ZONE_INV_RZ = Float64Array.from(FIVE_ZONES_1600M, (z) => 1 / z.rz);
const FRONT_TOE_INV_RX = 1 / ZONA1_FRONT_TOE.rx;
const FRONT_TOE_INV_RZ = 1 / ZONA1_FRONT_TOE.rz;

const DEFAULT_INITIAL_CAPACITY = 16384;
const DEFAULT_POPULATE_COUNT = 550_000;
const DEFAULT_DUMP_RATE_KG_PER_SEC = 2100;
const DEFAULT_CELL_SIZE = 1.6; // Fine collision/pickup spatial grid cell size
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
const OCCLUSION_SHELL_DEPTH = 1.0;
const MAX_LOCAL_STACK_H = 0.75;
const UNOCCLUDE_HORIZ_MARGIN = 1.8;

// True 1:1 scale 1.6 km × 1.1 km playable landfill bounds
const LANDFILL_MIN_X = WORLD_MIN_X;
const LANDFILL_MAX_X = WORLD_MAX_X;
const LANDFILL_MIN_Z = WORLD_MIN_Z;
const LANDFILL_MAX_Z = WORLD_MAX_Z;

// 3D Spatial Hash Grid & Chunk Grid bounds
const GRID_MIN_X = WORLD_MIN_X;
const GRID_MAX_X = WORLD_MAX_X;
const GRID_MIN_Y = 0.0;
const GRID_MAX_Y = 56.0;
const GRID_MIN_Z = WORLD_MIN_Z;
const GRID_MAX_Z = WORLD_MAX_Z;

// Fixed-size spatial hash table (262,144 buckets = 1.0 MB) for O(1) 3D fine queries across 1.6 km × 1.1 km
const GRID_HASH_BUCKETS = 1 << 18; // 262,144
const GRID_HASH_MASK = GRID_HASH_BUCKETS - 1;

// Local stacking heightfield & road mask resolution (2.0m cells across [-800, 800] x [-550, 550])
const HF_CELL_SIZE = 2.0;
const HF_INV_CELL_SIZE = 1 / HF_CELL_SIZE;
const HF_NX = Math.ceil((GRID_MAX_X - GRID_MIN_X) / HF_CELL_SIZE); // 800
const HF_NZ = Math.ceil((GRID_MAX_Z - GRID_MIN_Z) / HF_CELL_SIZE); // 550

// Spatial partitioning chunks (28m × 28m world chunks for microsecond HLOD distance culling)
export const CHUNK_SIZE = 28;
const INV_CHUNK_SIZE = 1 / CHUNK_SIZE;
const CHUNK_NX = Math.ceil((GRID_MAX_X - GRID_MIN_X) / CHUNK_SIZE); // 58
const CHUNK_NZ = Math.ceil((GRID_MAX_Z - GRID_MIN_Z) / CHUNK_SIZE); // 40
const CHUNK_COUNT = CHUNK_NX * CHUNK_NZ; // 2,320

// Internal haul road polylines scaled to 1.6 km × 1.1 km TPST Bantar Gebang denah (kept clear of trash)
const ROAD_POLYLINES: ReadonlyArray<{
  pts: ReadonlyArray<readonly [number, number]>;
  halfWidth: number;
}> = [
  // West Gate main entrance road (between warung_p3k and lapak_loak)
  {
    pts: [
      [-780, 58],
      [-535, 44],
      [-505, 39],
    ],
    halfWidth: 7.5,
  },
  // ZONA 1 front haul spur approaching active dumping apron cleanly south of (-452, -32)
  {
    pts: [
      [-505, 39],
      [-482, 12],
      [-468, -12],
    ],
    halfWidth: 6.0,
  },
  // Central haul road dividing ZONA 1/3 (North) from ZONA 2/4 (South)
  {
    pts: [
      [-505, 39],
      [-455, 34],
      [-335, 16],
      [-220, -45],
      [-100, -75],
      [20, 12],
      [80, 105],
    ],
    halfWidth: 7.5,
  },
  // East-South haul loop around ZONA 4
  {
    pts: [
      [80, 105],
      [52, 338],
      [286, 375],
      [365, 170],
      [286, 26],
      [80, 105],
    ],
    halfWidth: 6.5,
  },
  // ZONA 5 access road
  {
    pts: [
      [286, 26],
      [405, -104],
      [430, -235],
    ],
    halfWidth: 6.5,
  },
  // West-South Industrial Corridor service road (inward/East of industrial buildings to IPL South)
  {
    pts: [
      [-505, 39],
      [-476, 100],
      [-464, 146],
      [-452, 192],
      [-438, 238],
      [-416, 282],
      [-386, 322],
      [-260, 355],
      [-165, 335],
    ],
    halfWidth: 7.0,
  },
];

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
// ~45% Organic, ~34% Plastic, ~8% Textile, ~5% Paper, ~8% Metal & Glass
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

// Fast 256-entry lookup table for O(1) weighted type selection in 550K tight loop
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

// Precomputed facility AABB for O(1) fast rejection in sampleZoneElevation
const FACILITY_AABB = (() => {
  let minX = Infinity;
  let maxX = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;
  for (let i = 0; i < FACILITY_ZONES.length; i++) {
    const pad = FACILITY_ZONES[i];
    const r = pad.radius + 2.5;
    if (pad.x - r < minX) minX = pad.x - r;
    if (pad.x + r > maxX) maxX = pad.x + r;
    if (pad.z - r < minZ) minZ = pad.z - r;
    if (pad.z + r > maxZ) maxZ = pad.z + r;
  }
  return { minX, maxX, minZ, maxZ };
})();

function clamp(value: number, min: number, max: number): number {
  return value < min ? min : value > max ? max : value;
}

function pointToSegmentDistSq(
  px: number,
  pz: number,
  ax: number,
  az: number,
  bx: number,
  bz: number,
): number {
  const abx = bx - ax;
  const abz = bz - az;
  const abLenSq = abx * abx + abz * abz;
  if (abLenSq <= 1e-8) {
    const dx = px - ax;
    const dz = pz - az;
    return dx * dx + dz * dz;
  }
  let t = ((px - ax) * abx + (pz - az) * abz) / abLenSq;
  if (t < 0) t = 0;
  else if (t > 1) t = 1;
  const cx = ax + t * abx;
  const cz = az + t * abz;
  const dx = px - cx;
  const dz = pz - cz;
  return dx * dx + dz * dz;
}

// Lazily built static 2.0m blocked mask (roads + facilities) shared across instances (~430 KB)
let cachedBlockedMask: Uint8Array | null = null;

function getBlockedHeightfieldMask(): Uint8Array {
  if (cachedBlockedMask) return cachedBlockedMask;
  const mask = new Uint8Array(HF_NX * HF_NZ);

  // 1. Mark facility pads
  for (let f = 0; f < FACILITY_ZONES.length; f++) {
    const pad = FACILITY_ZONES[f];
    const r = pad.radius + 2.0;
    const rSq = r * r;
    const minCx = clamp(Math.floor((pad.x - r - GRID_MIN_X) * HF_INV_CELL_SIZE), 0, HF_NX - 1);
    const maxCx = clamp(Math.floor((pad.x + r - GRID_MIN_X) * HF_INV_CELL_SIZE), 0, HF_NX - 1);
    const minCz = clamp(Math.floor((pad.z - r - GRID_MIN_Z) * HF_INV_CELL_SIZE), 0, HF_NZ - 1);
    const maxCz = clamp(Math.floor((pad.z + r - GRID_MIN_Z) * HF_INV_CELL_SIZE), 0, HF_NZ - 1);
    for (let cz = minCz; cz <= maxCz; cz++) {
      const wz = GRID_MIN_Z + (cz + 0.5) * HF_CELL_SIZE;
      const dz = wz - pad.z;
      const dzSq = dz * dz;
      const row = cz * HF_NX;
      for (let cx = minCx; cx <= maxCx; cx++) {
        const wx = GRID_MIN_X + (cx + 0.5) * HF_CELL_SIZE;
        const dx = wx - pad.x;
        if (dx * dx + dzSq <= rSq) {
          mask[row + cx] = 1;
        }
      }
    }
  }

  // 2. Mark haul road polylines
  for (let rIdx = 0; rIdx < ROAD_POLYLINES.length; rIdx++) {
    const road = ROAD_POLYLINES[rIdx];
    const r = road.halfWidth + 1.0;
    const rSq = r * r;
    for (let s = 0; s < road.pts.length - 1; s++) {
      const [ax, az] = road.pts[s];
      const [bx, bz] = road.pts[s + 1];
      const minX = Math.min(ax, bx) - r;
      const maxX = Math.max(ax, bx) + r;
      const minZ = Math.min(az, bz) - r;
      const maxZ = Math.max(az, bz) + r;
      const minCx = clamp(Math.floor((minX - GRID_MIN_X) * HF_INV_CELL_SIZE), 0, HF_NX - 1);
      const maxCx = clamp(Math.floor((maxX - GRID_MIN_X) * HF_INV_CELL_SIZE), 0, HF_NX - 1);
      const minCz = clamp(Math.floor((minZ - GRID_MIN_Z) * HF_INV_CELL_SIZE), 0, HF_NZ - 1);
      const maxCz = clamp(Math.floor((maxZ - GRID_MIN_Z) * HF_INV_CELL_SIZE), 0, HF_NZ - 1);
      for (let cz = minCz; cz <= maxCz; cz++) {
        const wz = GRID_MIN_Z + (cz + 0.5) * HF_CELL_SIZE;
        const row = cz * HF_NX;
        for (let cx = minCx; cx <= maxCx; cx++) {
          if (mask[row + cx] === 1) continue;
          const wx = GRID_MIN_X + (cx + 0.5) * HF_CELL_SIZE;
          if (pointToSegmentDistSq(wx, wz, ax, az, bx, bz) <= rSq) {
            mask[row + cx] = 1;
          }
        }
      }
    }
  }

  cachedBlockedMask = mask;
  return mask;
}

/**
 * Deterministic 1.6 km × 1.1 km 5-zone topographic landfill elevation sampler.
 * Shared by BOTH PhysicalPileStore (object placement & ground collision) and the 3D HLOD Proxy Mesh.
 *
 * Returns `{ height, zoneIdx }` with smooth terraced landfill slopes `0..peakHeight`,
 * or `{ height: 0, zoneIdx: -1 }` outside all zone footprints or inside facility pads / haul roads.
 */
export function sampleZoneElevation(x: number, z: number): ZoneElevationSample {
  if (x < WORLD_MIN_X || x > WORLD_MAX_X || z < WORLD_MIN_Z || z > WORLD_MAX_Z) {
    return { height: 0, zoneIdx: -1 };
  }

  // Exact facility pad clearance (WORLD_ZONES)
  if (
    x >= FACILITY_AABB.minX &&
    x <= FACILITY_AABB.maxX &&
    z >= FACILITY_AABB.minZ &&
    z <= FACILITY_AABB.maxZ
  ) {
    for (let f = 0; f < FACILITY_ZONES.length; f++) {
      const pad = FACILITY_ZONES[f];
      const dx = x - pad.x;
      const dz = z - pad.z;
      const r = pad.radius + 2.0;
      if (dx * dx + dz * dz <= r * r) {
        return { height: 0, zoneIdx: -1 };
      }
    }
  }

  let bestHeight = 0;
  let bestZoneIdx = -1;

  // Evaluate all 5 main landfill mountains
  for (let i = 0; i < FIVE_ZONES_1600M.length; i++) {
    const zone = FIVE_ZONES_1600M[i];
    const dx = x - zone.cx;
    const dz = z - zone.cz;
    const cosR = ZONE_COS_ROT[i];
    const sinR = ZONE_SIN_ROT[i];
    // Transform world delta into local zone-aligned ellipse coordinates
    const lx = dx * cosR + dz * sinR;
    const lz = -dx * sinR + dz * cosR;
    const u = lx * ZONE_INV_RX[i];
    const v = lz * ZONE_INV_RZ[i];
    const rSq = u * u + v * v;
    if (rSq >= 1.0) continue;

    const r = Math.sqrt(rSq);
    const t = 1.0 - r;
    // Smoothstep dome profile (0 at rim, 1 at summit)
    const dome = t * t * (3.0 - 2.0 * t);
    // Deterministic 4-tier landfill terracing benches along the slopes
    const terraceWave = Math.sin(dome * Math.PI * 8.0) * 0.022 * t;
    // Deterministic organic ridge undulation (vanishes at rim and exact summit)
    const ridge =
      (Math.sin(lx * 0.032 + lz * 0.021 + i * 1.7) * 0.045 +
        Math.cos(lx * 0.019 - lz * 0.037 + i * 2.3) * 0.035) *
      dome *
      (1.0 - dome);
    const profile = clamp(dome + terraceWave + ridge, 0.0, 1.0);
    const h = profile * zone.peakHeight;
    if (h > bestHeight) {
      bestHeight = h;
      bestZoneIdx = i;
    }
  }

  // Evaluate ZONA 1 front active spill toe (-430, -65, rx=55, rz=48, peakHeight=11.5)
  {
    const u = (x - ZONA1_FRONT_TOE.cx) * FRONT_TOE_INV_RX;
    const v = (z - ZONA1_FRONT_TOE.cz) * FRONT_TOE_INV_RZ;
    const rSq = u * u + v * v;
    if (rSq < 1.0) {
      const r = Math.sqrt(rSq);
      const t = 1.0 - r;
      const dome = t * t * (3.0 - 2.0 * t);
      const h = dome * ZONA1_FRONT_TOE.peakHeight;
      if (h > bestHeight) {
        bestHeight = h;
        bestZoneIdx = 0;
      }
    }
  }

  if (bestHeight <= 0) {
    return { height: 0, zoneIdx: -1 };
  }

  // O(1) haul road & facility clearance check
  const blocked = getBlockedHeightfieldMask();
  const hcx = clamp(((x - GRID_MIN_X) * HF_INV_CELL_SIZE) | 0, 0, HF_NX - 1);
  const hcz = clamp(((z - GRID_MIN_Z) * HF_INV_CELL_SIZE) | 0, 0, HF_NZ - 1);
  if (blocked[hcz * HF_NX + hcx] === 1) {
    return { height: 0, zoneIdx: -1 };
  }

  return { height: bestHeight, zoneIdx: bestZoneIdx };
}

function pickWeightedTypeIdx(rng: () => number): number {
  return TYPE_LUT[(rng() * 256) | 0];
}

/**
 * Uncapped, growable Struct-of-Arrays (SoA) physical trash pile store scaled to 550,000+ objects.
 * 100% pure TypeScript with zero DOM/Three.js/React/Supabase imports.
 *
 * Architecture:
 * - Compact SoA TypedArrays (< 35MB at 550,000 capacity) with compact awake-body sidecar pool
 * - Heightfield-driven 5-zone mountain population (< 150ms for 550,000 objects, 0 floating)
 * - Surface/core occlusion culling (`occluded: Uint8Array`) with layer-by-layer excavation
 * - 12m × 12m spatial partitioning (`PileChunk[]`) for frustum/distance culling
 * - 1.6m fine 3D spatial hash grid for exposed surface collision & O(1) pickup queries
 * - Distance-culled Verlet physics with strict Zero-Spin guarantee
 */
export class PhysicalPileStore {
  public capacity: number;
  public count = 0;

  // Dynamic growable SoA TypedArrays (53 bytes/particle -> ~29.2MB at 550,000)
  public x: Float32Array;
  public y: Float32Array;
  public z: Float32Array;
  public rotX: Float32Array;
  public rotY: Float32Array;
  public rotZ: Float32Array;
  public sizeMult: Float32Array;
  /** Aliases sizeMult to avoid duplicate 2.2MB allocation when scale === sizeMult. */
  public scale: Float32Array;
  public radius: Float32Array;
  public typeIdx: Uint8Array;
  public variantIdx: Uint8Array;
  public alive: Uint8Array;
  public asleep: Uint8Array;
  /** 1 = buried inside mountain core (hidden from renderer & fine grid), 0 = exposed surface shell. */
  public occluded: Uint8Array;

  // UID tracking & slot reuse (populated for exposed surface objects, lazily assigned on un-occlusion)
  public uidList: string[];
  public uidToIndex: Map<string, number> = new Map();
  public freeIndices: number[] = [];

  // Live O(1) counters & version tracking
  public aliveCount = 0;
  public surfaceCount = 0;
  public totalWeightKg = 0;
  public dirtyTypeMask = 0;
  public version = 0;

  // Active awake list & compact awake-body sidecar pool (0 overhead for 550K sleeping particles)
  public awakeIndices: number[] = [];
  private awakeCap = 4096;
  private awakeCount = 0;
  private awakeFreeSlots: number[] = [];
  private awakeSlotByParticle: Map<number, number> = new Map();
  private awakePrevX: Float32Array;
  private awakePrevY: Float32Array;
  private awakePrevZ: Float32Array;
  private awakeFrameStartX: Float32Array;
  private awakeFrameStartY: Float32Array;
  private awakeFrameStartZ: Float32Array;
  private awakeSleepTimer: Float32Array;
  private awakeAgePool: Float32Array;

  // Streaming truck dump state (defaulting to ZONA 1 active front toe)
  public pendingDumpKg = 0;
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
  private readonly rng: () => number;

  // Intrusive 3D spatial hash grid (exposed surface particles only)
  private readonly gridNx: number;
  private readonly gridNy: number;
  private readonly gridNz: number;
  private readonly gridHead: Int32Array;
  private particleCell: Int32Array;
  private cellPrev: Int32Array;
  private cellNext: Int32Array;

  // 12m × 12m spatial partitioning chunks (all alive particles via chunkHead/chunkNext)
  private readonly chunks: PileChunk[];
  private readonly chunkDirty: Uint8Array;
  private dirtyChunkCount = 0;
  private readonly chunkHead: Int32Array;
  private chunkNext: Int32Array;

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
    this.rotX = new Float32Array(this.capacity);
    this.rotY = new Float32Array(this.capacity);
    this.rotZ = new Float32Array(this.capacity);
    this.sizeMult = new Float32Array(this.capacity);
    this.scale = this.sizeMult;
    this.radius = new Float32Array(this.capacity);
    this.typeIdx = new Uint8Array(this.capacity);
    this.variantIdx = new Uint8Array(this.capacity);
    this.alive = new Uint8Array(this.capacity);
    this.asleep = new Uint8Array(this.capacity);
    this.occluded = new Uint8Array(this.capacity);

    this.uidList = new Array<string>(this.capacity).fill('');

    // Compact awake physics sidecar pool
    this.awakePrevX = new Float32Array(this.awakeCap);
    this.awakePrevY = new Float32Array(this.awakeCap);
    this.awakePrevZ = new Float32Array(this.awakeCap);
    this.awakeFrameStartX = new Float32Array(this.awakeCap);
    this.awakeFrameStartY = new Float32Array(this.awakeCap);
    this.awakeFrameStartZ = new Float32Array(this.awakeCap);
    this.awakeSleepTimer = new Float32Array(this.awakeCap);
    this.awakeAgePool = new Float32Array(this.awakeCap);

    // Fine 1.6m 3D spatial hash table (fixed 262,144 buckets = 1.0 MB across 1.6 km × 1.1 km)
    this.gridNx = Math.ceil((GRID_MAX_X - GRID_MIN_X) / this.cellSize);
    this.gridNy = Math.ceil((GRID_MAX_Y - GRID_MIN_Y) / this.cellSize);
    this.gridNz = Math.ceil((GRID_MAX_Z - GRID_MIN_Z) / this.cellSize);
    this.gridHead = new Int32Array(GRID_HASH_BUCKETS).fill(-1);

    this.particleCell = new Int32Array(this.capacity).fill(-1);
    this.cellPrev = new Int32Array(this.capacity).fill(-1);
    this.cellNext = new Int32Array(this.capacity).fill(-1);

    // 28m × 28m world chunks (58 × 40 = 2,320 chunks) for microsecond HLOD distance culling
    this.chunkHead = new Int32Array(CHUNK_COUNT).fill(-1);
    this.chunkNext = new Int32Array(this.capacity).fill(-1);
    this.chunkDirty = new Uint8Array(CHUNK_COUNT);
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

  public getTypedArrayByteLength(): number {
    return (
      this.x.byteLength +
      this.y.byteLength +
      this.z.byteLength +
      this.rotX.byteLength +
      this.rotY.byteLength +
      this.rotZ.byteLength +
      this.sizeMult.byteLength +
      this.radius.byteLength +
      this.typeIdx.byteLength +
      this.variantIdx.byteLength +
      this.alive.byteLength +
      this.asleep.byteLength +
      this.occluded.byteLength +
      this.particleCell.byteLength +
      this.cellPrev.byteLength +
      this.cellNext.byteLength +
      this.chunkNext.byteLength +
      this.gridHead.byteLength +
      this.chunkHead.byteLength +
      this.chunkDirty.byteLength +
      this.awakePrevX.byteLength * 8 +
      this.chunks.reduce((sum, c) => sum + c.surfaceIndices.byteLength, 0)
    );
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

  public getChunks(): readonly PileChunk[] {
    return this.chunks;
  }

  /**
   * Rebuilds ONLY dirty 12m × 12m chunks so steady-state frame cost is 0.
   */
  public rebuildDirtyChunks(): void {
    if (this.dirtyChunkCount === 0) return;

    const aliveArr = this.alive;
    const occArr = this.occluded;
    const yArr = this.y;
    const radArr = this.radius;
    const chunkNextArr = this.chunkNext;

    for (let cid = 0; cid < CHUNK_COUNT; cid++) {
      if (this.chunkDirty[cid] === 0) continue;
      this.chunkDirty[cid] = 0;

      const chunk = this.chunks[cid];
      // First count exposed surface objects in this chunk
      let sCount = 0;
      let minY = Infinity;
      let maxY = 0;

      let i = this.chunkHead[cid];
      while (i !== -1) {
        if (aliveArr[i] === 1 && occArr[i] === 0) {
          sCount++;
          const r = radArr[i];
          const lo = yArr[i] - r * VERTICAL_SQUASH;
          const hi = yArr[i] + r * VERTICAL_SQUASH;
          if (lo < minY) minY = lo;
          if (hi > maxY) maxY = hi;
        }
        i = chunkNextArr[i];
      }

      if (sCount === 0) {
        chunk.surfaceCount = 0;
        chunk.minY = 0;
        chunk.maxY = 0;
        continue;
      }

      if (chunk.surfaceIndices.length < sCount) {
        chunk.surfaceIndices = new Int32Array(Math.max(sCount, chunk.surfaceIndices.length * 2));
      }

      let w = 0;
      i = this.chunkHead[cid];
      while (i !== -1) {
        if (aliveArr[i] === 1 && occArr[i] === 0) {
          chunk.surfaceIndices[w++] = i;
        }
        i = chunkNextArr[i];
      }

      chunk.surfaceCount = w;
      chunk.minY = minY < 0 ? 0 : minY;
      chunk.maxY = maxY;
      if (chunk.zoneIdx === -1 && w > 0) {
        const sampleIdx = chunk.surfaceIndices[0];
        chunk.zoneIdx = sampleZoneElevation(this.x[sampleIdx], this.z[sampleIdx]).zoneIdx;
      }
    }

    this.dirtyChunkCount = 0;
    this.version++;
  }

  /**
   * Doubles SoA capacity cleanly with zero hard cap (16384 -> 32768 -> 65536 -> ...).
   */
  public grow(): void {
    this.resizeCapacity(this.capacity * 2);
  }

  private resizeCapacity(nextCap: number): void {
    if (nextCap <= this.capacity) return;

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
    this.rotX = growFloat(this.rotX);
    this.rotY = growFloat(this.rotY);
    this.rotZ = growFloat(this.rotZ);
    this.sizeMult = growFloat(this.sizeMult);
    this.scale = this.sizeMult;
    this.radius = growFloat(this.radius);
    this.typeIdx = growUint8(this.typeIdx);
    this.variantIdx = growUint8(this.variantIdx);
    this.alive = growUint8(this.alive);
    this.asleep = growUint8(this.asleep);
    this.occluded = growUint8(this.occluded);

    this.particleCell = growInt32(this.particleCell);
    this.cellPrev = growInt32(this.cellPrev);
    this.cellNext = growInt32(this.cellNext);
    this.chunkNext = growInt32(this.chunkNext);

    const oldLen = this.uidList.length;
    this.uidList.length = nextCap;
    for (let i = oldLen; i < nextCap; i++) {
      this.uidList[i] = '';
    }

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
    this.awakeCap = nextCap;
  }

  private allocAwakeSlot(idx: number, vx = 0, vy = 0, vz = 0): number {
    const existing = this.awakeSlotByParticle.get(idx);
    if (existing !== undefined) {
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
    this.awakeSlotByParticle.set(idx, slot);
    return slot;
  }

  private freeAwakeSlot(idx: number): void {
    const slot = this.awakeSlotByParticle.get(idx);
    if (slot === undefined) return;
    this.awakeSlotByParticle.delete(idx);
    this.awakeFreeSlots.push(slot);
  }

  /**
   * Wakes a single alive particle and registers it in the active awake list & pool.
   */
  public wakeIndex(idx: number, vx = 0, vy = 0, vz = 0): void {
    if (idx < 0 || idx >= this.count || this.alive[idx] === 0) return;
    this.asleep[idx] = 0;
    const alreadyAwake = this.awakeSlotByParticle.has(idx);
    this.allocAwakeSlot(idx, vx, vy, vz);
    if (!alreadyAwake) {
      this.awakeIndices.push(idx);
    }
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
    const objectWeightKg = TYPE_WEIGHT_KG[tIdx] * scaleVal;
    const rotXVal = opts.rotX ?? (this.rng() - 0.5) * Math.PI * 1.25;
    const rotYVal = opts.rotY ?? this.rng() * Math.PI * 2;
    const rotZVal = opts.rotZ ?? (this.rng() - 0.5) * Math.PI * 1.25;
    const isAsleep = opts.asleep ?? false;
    const isOccluded = opts.occluded ?? false;

    this.x[idx] = px;
    this.y[idx] = py;
    this.z[idx] = pz;
    this.rotX[idx] = rotXVal;
    this.rotY[idx] = rotYVal;
    this.rotZ[idx] = rotZVal;
    this.sizeMult[idx] = scaleVal;
    this.radius[idx] = radiusVal;
    this.typeIdx[idx] = tIdx;
    this.variantIdx[idx] = variantVal;
    this.alive[idx] = 1;
    this.asleep[idx] = isAsleep ? 1 : 0;
    this.occluded[idx] = isOccluded ? 1 : 0;

    // Add to 12m × 12m chunk list
    const cid = this.worldToChunk(px, pz);
    this.chunkInsert(idx, cid);

    if (!isOccluded) {
      const uid = opts.uid ?? `pile_${this.uidCounter++}`;
      this.uidList[idx] = uid;
      this.uidToIndex.set(uid, idx);
      this.gridInsert(idx);
      this.surfaceCount += 1;
      this.markChunkDirty(cid);
    } else {
      this.uidList[idx] = '';
    }

    if (!isAsleep) {
      this.wakeIndex(idx, opts.vx ?? 0, opts.vy ?? 0, opts.vz ?? 0);
    }

    this.aliveCount += 1;
    this.totalWeightKg += objectWeightKg;
    this.dirtyTypeMask |= 1 << tIdx;
    this.version++;

    return idx;
  }

  /**
   * Resets the store cleanly before bulk repopulation (e.g. RESET_SAVE).
   */
  private resetForBulkPopulate(targetCount: number): void {
    if (targetCount > this.capacity) {
      this.resizeCapacity(targetCount);
    }

    this.count = 0;
    this.aliveCount = 0;
    this.surfaceCount = 0;
    this.totalWeightKg = 0;
    this.freeIndices.length = 0;
    this.uidToIndex.clear();
    this.awakeIndices.length = 0;
    this.awakeSlotByParticle.clear();
    this.awakeFreeSlots.length = 0;
    this.awakeCount = 0;
    this.pendingDumpKg = 0;

    this.gridHead.fill(-1);
    this.chunkHead.fill(-1);
    this.chunkDirty.fill(0);
    this.dirtyChunkCount = 0;
    for (let c = 0; c < CHUNK_COUNT; c++) {
      this.chunks[c].surfaceCount = 0;
      this.chunks[c].minY = 0;
      this.chunks[c].maxY = 0;
    }
  }

  /**
   * Populates ALL 5 towering 1:1 scale TPST Bantar Gebang trash mountains (ZONA 1–5) across
   * x ∈ [-800, 800], z ∈ [-550, 550] strictly ON TOP of `sampleZoneElevation(x, z)`.
   *
   * - Supports 550,000 real objects in < 250ms with < 35MB TypedArray footprint.
   * - ~45% (~247,500) packed densely across ZONA 1 + its front active spill toe (-452, -32).
   * - ~55% (~302,500) distributed across ZONA 2, 3, 4, 5 proportional to real hectare areas.
   * - Every object rests strictly ON TOP of `sampleZoneElevation(x, z) + localStackH` (0 floating).
   * - Buried objects (`y < maxCellY - OCCLUSION_SHELL_DEPTH`) are marked `occluded[i] = 1`.
   * - Partitioned into 28m × 28m chunks for microsecond HLOD distance culling.
   */
  public populateInitialPile(
    targetCount = DEFAULT_POPULATE_COUNT,
    rng: () => number = this.rng,
  ): void {
    if (targetCount <= 0) return;

    this.resetForBulkPopulate(targetCount);

    const localStackH = new Float32Array(HF_NX * HF_NZ);
    const maxCellY = new Float32Array(HF_NX * HF_NZ);

    // 45% on ZONA 1 (+ front active spill toe), 55% across ZONA 2..5 proportional to areaHa
    const zona1Target = Math.round(targetCount * 0.45);
    const remTarget = targetCount - zona1Target;
    const outerHaSum =
      FIVE_ZONES_1600M[1].areaHa +
      FIVE_ZONES_1600M[2].areaHa +
      FIVE_ZONES_1600M[3].areaHa +
      FIVE_ZONES_1600M[4].areaHa;

    const zoneTargets = [
      zona1Target,
      Math.floor(remTarget * (FIVE_ZONES_1600M[1].areaHa / outerHaSum)),
      Math.floor(remTarget * (FIVE_ZONES_1600M[2].areaHa / outerHaSum)),
      Math.floor(remTarget * (FIVE_ZONES_1600M[3].areaHa / outerHaSum)),
      Math.floor(remTarget * (FIVE_ZONES_1600M[4].areaHa / outerHaSum)),
    ];
    let assigned = 0;
    for (let z = 0; z < zoneTargets.length; z++) assigned += zoneTargets[z];
    zoneTargets[0] += targetCount - assigned;

    const stackDh = 0.28;

    const xArr = this.x;
    const yArr = this.y;
    const zArr = this.z;
    const rotXArr = this.rotX;
    const rotYArr = this.rotY;
    const rotZArr = this.rotZ;
    const sizeMultArr = this.sizeMult;
    const radArr = this.radius;
    const typeArr = this.typeIdx;
    const varArr = this.variantIdx;
    const aliveArr = this.alive;
    const asleepArr = this.asleep;
    const occArr = this.occluded;
    const pCellArr = this.particleCell;
    const cPrevArr = this.cellPrev;
    const cNextArr = this.cellNext;

    const sizeMin = this.sizeScaleMin;
    const sizeSpan = this.sizeScaleMax - sizeMin;
    const varCount = this.variantCount;
    const twoPi = Math.PI * 2;
    const tiltSpan = Math.PI * 1.25;

    let idx = 0;
    let totalWeight = 0;

    // Pass 1: Place all targetCount objects strictly ON TOP of sampleZoneElevation(px, pz)
    for (let zIdx = 0; zIdx < FIVE_ZONES_1600M.length; zIdx++) {
      const zone = FIVE_ZONES_1600M[zIdx];
      const zCount = zoneTargets[zIdx];
      if (zCount <= 0) continue;

      const isZona1 = zIdx === 0;
      const frontToeCount = isZona1 ? Math.floor(zCount * 0.3) : 0;
      const cosR = ZONE_COS_ROT[zIdx];
      const sinR = ZONE_SIN_ROT[zIdx];

      for (let n = 0; n < zCount; n++) {
        const useFrontToe = isZona1 && n < frontToeCount;
        let px = useFrontToe ? ZONA1_FRONT_TOE.cx : zone.cx;
        let pz = useFrontToe ? ZONA1_FRONT_TOE.cz : zone.cz;
        let baseH = 0;

        for (let attempt = 0; attempt < 6; attempt++) {
          const angle = rng() * twoPi;
          const u = rng();
          const radFrac = Math.sqrt(u) * (0.35 + 0.65 * Math.sqrt(rng()));

          let candX: number;
          let candZ: number;
          if (useFrontToe) {
            if (rng() < 0.2) {
              // Extra dense starter spill right at (-452, -32) facing player spawn (-460, -20)
              const leadR = Math.sqrt(rng()) * 14.0;
              candX = -450 + Math.cos(angle) * leadR;
              candZ = -34 + Math.sin(angle) * (leadR * 0.85);
            } else {
              candX = ZONA1_FRONT_TOE.cx + Math.cos(angle) * ZONA1_FRONT_TOE.rx * 0.96 * radFrac;
              candZ = ZONA1_FRONT_TOE.cz + Math.sin(angle) * ZONA1_FRONT_TOE.rz * 0.96 * radFrac;
            }
          } else {
            const lx = Math.cos(angle) * zone.rx * 0.96 * radFrac;
            const lz = Math.sin(angle) * zone.rz * 0.96 * radFrac;
            // Rotate from local ellipse coords to world coords by +rotY
            candX = zone.cx + lx * cosR - lz * sinR;
            candZ = zone.cz + lx * sinR + lz * cosR;
          }

          candX = clamp(candX, LANDFILL_MIN_X + 0.5, LANDFILL_MAX_X - 0.5);
          candZ = clamp(candZ, LANDFILL_MIN_Z + 0.5, LANDFILL_MAX_Z - 0.5);

          const elev = sampleZoneElevation(candX, candZ);
          if (elev.height > 0.05) {
            px = candX;
            pz = candZ;
            baseH = elev.height;
            break;
          }

          if (attempt === 5) {
            px = (useFrontToe ? ZONA1_FRONT_TOE.cx : zone.cx) + (rng() - 0.5) * 4.0;
            pz = (useFrontToe ? ZONA1_FRONT_TOE.cz : zone.cz) + (rng() - 0.5) * 4.0;
            baseH = sampleZoneElevation(px, pz).height;
          }
        }

        const hcx = clamp(((px - GRID_MIN_X) * HF_INV_CELL_SIZE) | 0, 0, HF_NX - 1);
        const hcz = clamp(((pz - GRID_MIN_Z) * HF_INV_CELL_SIZE) | 0, 0, HF_NZ - 1);
        const hfIdx = hcz * HF_NX + hcx;

        // Front-edge clear PET bias on ZONA 1 front toe so bare-hands starter gameplay always has PET within reach
        const tIdx =
          isZona1 && pz >= -55 && rng() < 0.32
            ? PET_CLEAR_TYPE_IDX
            : TYPE_LUT[(rng() * 256) | 0];

        const uSize = rng();
        const sizeMultVal = sizeMin + uSize * uSize * Math.sqrt(uSize) * sizeSpan;
        const typeBaseR = TYPE_RADIUS[tIdx];
        const radiusVal = clamp(typeBaseR * Math.sqrt(sizeMultVal), 0.22, MAX_PARTICLE_RADIUS);

        const curStack = localStackH[hfIdx];
        // Strictly ON TOP of topographic elevation + local stack -> 0 floating objects!
        const py = baseH + curStack + radiusVal * VERTICAL_SQUASH;

        const nextStack = curStack + stackDh * (radiusVal * 3.125);
        localStackH[hfIdx] = nextStack > MAX_LOCAL_STACK_H ? MAX_LOCAL_STACK_H : nextStack;

        if (py > maxCellY[hfIdx]) {
          maxCellY[hfIdx] = py;
        }

        xArr[idx] = px;
        yArr[idx] = py;
        zArr[idx] = pz;
        rotXArr[idx] = (rng() - 0.5) * tiltSpan;
        rotYArr[idx] = rng() * twoPi;
        rotZArr[idx] = (rng() - 0.5) * tiltSpan;
        sizeMultArr[idx] = sizeMultVal;
        radArr[idx] = radiusVal;
        typeArr[idx] = tIdx;
        varArr[idx] = ((rng() * varCount) | 0) % varCount;
        aliveArr[idx] = 1;
        asleepArr[idx] = 1;
        occArr[idx] = 0;
        pCellArr[idx] = -1;
        cPrevArr[idx] = -1;
        cNextArr[idx] = -1;

        totalWeight += TYPE_WEIGHT_KG[tIdx] * sizeMultVal;
        idx++;
      }
    }

    this.count = idx;
    this.aliveCount = idx;
    this.totalWeightKg = totalWeight;

    // Pass 2: Occlusion culling (y < maxCellY - OCCLUSION_SHELL_DEPTH -> occluded = 1),
    // 28m × 28m chunk assignment (all alive), and fine 1.6m spatial hash insertion (surface only!)
    const chunkHeadArr = this.chunkHead;
    const chunkNextArr = this.chunkNext;
    const chunkDirtyArr = this.chunkDirty;
    const uidListArr = this.uidList;
    const uidMap = this.uidToIndex;
    let surfaceCount = 0;

    for (let i = 0; i < idx; i++) {
      const px = xArr[i];
      const py = yArr[i];
      const pz = zArr[i];

      const hcx = clamp(((px - GRID_MIN_X) * HF_INV_CELL_SIZE) | 0, 0, HF_NX - 1);
      const hcz = clamp(((pz - GRID_MIN_Z) * HF_INV_CELL_SIZE) | 0, 0, HF_NZ - 1);
      const cellTop = maxCellY[hcz * HF_NX + hcx];

      // Link into 28m × 28m chunk list
      const ccx = clamp(((px - GRID_MIN_X) * INV_CHUNK_SIZE) | 0, 0, CHUNK_NX - 1);
      const ccz = clamp(((pz - GRID_MIN_Z) * INV_CHUNK_SIZE) | 0, 0, CHUNK_NZ - 1);
      const cid = ccz * CHUNK_NX + ccx;
      chunkNextArr[i] = chunkHeadArr[cid];
      chunkHeadArr[cid] = i;

      if (py < cellTop - OCCLUSION_SHELL_DEPTH) {
        occArr[i] = 1;
        uidListArr[i] = '';
      } else {
        occArr[i] = 0;
        surfaceCount++;
        const uid = `pile_${this.uidCounter++}`;
        uidListArr[i] = uid;
        uidMap.set(uid, i);
        this.gridInsert(i);
        if (chunkDirtyArr[cid] === 0) {
          chunkDirtyArr[cid] = 1;
          this.dirtyChunkCount++;
        }
      }
    }

    this.surfaceCount = surfaceCount;
    this.rebuildDirtyChunks();
    this.markAllDirty();
  }

  /**
   * Backward-compatible alias for `populateInitialPile`.
   */
  public populateInitialMountain(
    targetCount = DEFAULT_POPULATE_COUNT,
    rng: () => number = this.rng,
  ): void {
    this.populateInitialPile(targetCount, rng);
  }

  /**
   * Queues an exact weight (e.g. 7000 kg = 7 tons) to stream into the pile as real physical objects.
   * Defaults to ZONA 1's active front toe (-452, -32) right in front of the player spawn (-460, -20).
   */
  public queueTruckDump(targetKg: number, dumpX = -452, dumpZ = -32): void {
    if (targetKg <= 0) return;
    this.pendingDumpKg += targetKg;
    this.dumpX = clamp(dumpX, LANDFILL_MIN_X + 1.0, LANDFILL_MAX_X - 1.0);
    this.dumpZ = clamp(dumpZ, LANDFILL_MIN_Z + 1.0, LANDFILL_MAX_Z - 1.0);
  }

  /**
   * Wakes nearby asleep surface particles with y >= minY so upper trash tumbles down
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
   * Removes an alive object by SoA index, frees its slot for reuse, decrements O(1) counters,
   * un-occludes buried objects directly underneath in the same (and adjacent) 12m × 12m chunks
   * so the mountain genuinely excavates layer by layer, and wakes local neighbors.
   */
  public removeItem(idx: number): RemovedPileItem | null {
    if (idx < 0 || idx >= this.count || this.alive[idx] === 0) {
      return null;
    }

    const rx = this.x[idx];
    const ry = this.y[idx];
    const rz = this.z[idx];
    const rr = this.radius[idx];
    const tIdx = this.typeIdx[idx];
    const itemDef = PHASE1_ACTIVE_WASTE[tIdx];
    const weightKg = TYPE_WEIGHT_KG[tIdx] * this.sizeMult[idx];
    const wasExposed = this.occluded[idx] === 0;
    const uid = this.uidList[idx];

    this.gridRemove(idx);
    this.freeAwakeSlot(idx);
    this.alive[idx] = 0;
    this.asleep[idx] = 1;
    this.occluded[idx] = 1;
    if (uid) {
      this.uidToIndex.delete(uid);
      this.uidList[idx] = '';
    }
    this.freeIndices.push(idx);

    this.aliveCount = Math.max(0, this.aliveCount - 1);
    if (wasExposed) {
      this.surfaceCount = Math.max(0, this.surfaceCount - 1);
    }
    this.totalWeightKg = Math.max(0, this.totalWeightKg - weightKg);
    this.dirtyTypeMask |= 1 << tIdx;

    // Unlink idx from its chunk AND un-occlude buried objects within (radius + 1.8m) horizontally beneath it
    const revealRadius = rr + UNOCCLUDE_HORIZ_MARGIN;
    const revealRadiusSq = revealRadius * revealRadius;
    const minCcx = clamp(((rx - revealRadius - GRID_MIN_X) * INV_CHUNK_SIZE) | 0, 0, CHUNK_NX - 1);
    const maxCcx = clamp(((rx + revealRadius - GRID_MIN_X) * INV_CHUNK_SIZE) | 0, 0, CHUNK_NX - 1);
    const minCcz = clamp(((rz - revealRadius - GRID_MIN_Z) * INV_CHUNK_SIZE) | 0, 0, CHUNK_NZ - 1);
    const maxCcz = clamp(((rz + revealRadius - GRID_MIN_Z) * INV_CHUNK_SIZE) | 0, 0, CHUNK_NZ - 1);
    const homeCid = this.worldToChunk(rx, rz);

    for (let ccz = minCcz; ccz <= maxCcz; ccz++) {
      for (let ccx = minCcx; ccx <= maxCcx; ccx++) {
        const cid = ccz * CHUNK_NX + ccx;
        let prev = -1;
        let j = this.chunkHead[cid];
        let chunkTouched = cid === homeCid;

        while (j !== -1) {
          const next = this.chunkNext[j];
          if (j === idx) {
            if (prev === -1) {
              this.chunkHead[cid] = next;
            } else {
              this.chunkNext[prev] = next;
            }
            this.chunkNext[idx] = -1;
            j = next;
            continue;
          }

          if (this.alive[j] === 1 && this.occluded[j] === 1 && this.y[j] <= ry + 0.5) {
            const dx = this.x[j] - rx;
            const dz = this.z[j] - rz;
            if (dx * dx + dz * dz <= revealRadiusSq) {
              this.occluded[j] = 0;
              this.surfaceCount += 1;
              if (!this.uidList[j]) {
                const newUid = `pile_${this.uidCounter++}`;
                this.uidList[j] = newUid;
                this.uidToIndex.set(newUid, j);
              }
              this.gridInsert(j);
              this.wakeIndex(j);
              this.dirtyTypeMask |= 1 << this.typeIdx[j];
              chunkTouched = true;
            }
          }

          prev = j;
          j = next;
        }

        if (chunkTouched) {
          this.markChunkDirty(cid);
        }
      }
    }

    this.wakeRadius(rx, rz, 1.35, Math.max(0, ry - 0.25));
    this.version++;

    return {
      itemId: itemDef.id,
      x: rx,
      y: ry,
      z: rz,
      weightKg,
    };
  }

  /**
   * Removes a picked item by UID (delegates to `removeItem`).
   */
  public removeByUid(uid: string): RemovedPileItem | null {
    const idx = this.uidToIndex.get(uid);
    if (idx === undefined || this.alive[idx] === 0) {
      return null;
    }
    return this.removeItem(idx);
  }

  /**
   * O(1) local spatial query returning closest exposed alive particle indices within radius.
   */
  public queryNearbyIndices(wx: number, wz: number, searchRadius: number, maxResults = 36): number[] {
    if (searchRadius <= 0 || this.surfaceCount === 0) {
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

    const terrainY = sampleZoneElevation(wx, wz).height;
    let maxSurfaceY = terrainY;
    const maxWalkableY = terrainY + MAX_WALKABLE_PILE_OFFSET;
    let hasSharp = false;

    for (let cz = minCz; cz <= maxCz; cz++) {
      for (let cx = minCx; cx <= maxCx; cx++) {
        for (let cy = 0; cy < this.gridNy; cy++) {
          let idx = this.gridHead[this.cellIndex(cx, cy, cz)];
          while (idx !== -1) {
            if (this.alive[idx] === 1 && this.occluded[idx] === 0) {
              const dx = this.x[idx] - wx;
              const dz = this.z[idx] - wz;
              const distSq = dx * dx + dz * dz;
              if (distSq <= rSq) {
                // Account for the rendered visual half-height so player feet always stand on top of trash
                const s = Math.pow(this.sizeMult[idx] || 1, 0.48) * 1.15;
                const visHalfH = Math.max(this.radius[idx] * 0.72, 0.24 * s);
                const topY = this.y[idx] + visHalfH;
                // Ignore airborne/launched awake particles above the walkable envelope
                // so the player can never ride a falling or exploding particle into the sky.
                const isStableOrLow = this.asleep[idx] === 1 || topY <= maxWalkableY;
                if (isStableOrLow && topY <= maxWalkableY && topY > maxSurfaceY) {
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
      depth: Math.max(0, maxSurfaceY - terrainY),
      hasSharp,
    };
  }

  /**
   * Backward-compatible step entry point (steps physics without distance culling).
   */
  public step(dt: number): void {
    this.stepPhysics(dt);
  }

  /**
   * Steps truck dump streaming and Verlet physics ONLY for awake particles within `activeRadius`
   * of `(cullCenterX ?? playerX, cullCenterZ ?? playerZ)`.
   * Far off-screen awake particles skip integration (0 CPU) and sleep once `awakeAge >= 3.0s`.
   * Preserves strict Zero-Spin guarantee (net frame velocity, 0.90 m/s roll threshold, 3.0s force-sleep).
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
    if (this.awakeIndices.length === 0 && this.pendingDumpKg <= 0) {
      return;
    }

    // 1. Stream queued truck dump weight as real physical cascading objects
    if (this.pendingDumpKg > 0) {
      let kgBudget = Math.min(this.pendingDumpKg, this.dumpRateKgPerSec * dtSec);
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
        const terrainY = sampleZoneElevation(sx, sz).height;
        const sy = terrainY + 4.4 + this.rng() * 0.9;

        const speed = 0.22 + this.rng() * 0.55;
        const vx = Math.cos(angle) * speed;
        const vz = Math.sin(angle) * speed + 0.12;
        const vy = -1.2 - this.rng() * 0.9;

        const spawnedIdx = this.spawnObject(tIdx, sx, sy, sz, {
          vx,
          vy,
          vz,
          asleep: false,
          occluded: false,
        });

        const unitKg = this.getObjectWeightKg(spawnedIdx);
        kgBudget -= unitKg;
        this.pendingDumpKg -= unitKg;
        spawnedThisStep++;
      }

      if (this.pendingDumpKg < 0) {
        this.pendingDumpKg = 0;
      }

      if (spawnedThisStep > 0) {
        const dumpTerrainY = sampleZoneElevation(this.dumpX, this.dumpZ).height;
        this.wakeRadius(this.dumpX, this.dumpZ, 1.8, Math.max(0, dumpTerrainY + 0.5));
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
    const xArr = this.x;
    const yArr = this.y;
    const zArr = this.z;
    const radArr = this.radius;
    const aliveArr = this.alive;
    const asleepArr = this.asleep;
    const typeArr = this.typeIdx;

    // Partition awakeList into active (within activeRadius) vs far off-screen
    const activeParticles: number[] = [];
    const activeSlots: number[] = [];
    const activeOldChunks: number[] = [];

    for (let a = 0; a < awakeList.length; a++) {
      const i = awakeList[a];
      if (aliveArr[i] === 0) continue;

      let slot = this.awakeSlotByParticle.get(i);
      if (slot === undefined) {
        slot = this.allocAwakeSlot(i);
      }

      if (useCull) {
        const dx = xArr[i] - cullX!;
        const dz = zArr[i] - cullZ!;
        if (dx * dx + dz * dz > activeRadiusSq) {
          continue;
        }
      }

      this.awakeFrameStartX[slot] = xArr[i];
      this.awakeFrameStartY[slot] = yArr[i];
      this.awakeFrameStartZ[slot] = zArr[i];
      activeParticles.push(i);
      activeSlots.push(slot);
      activeOldChunks.push(this.worldToChunk(xArr[i], zArr[i]));
    }

    const prevXPool = this.awakePrevX;
    const prevYPool = this.awakePrevY;
    const prevZPool = this.awakePrevZ;
    const activeLen = activeParticles.length;

    if (activeLen > 0) {
      for (let sub = 0; sub < this.verletSubsteps; sub++) {
        // 2a. Verlet integration
        for (let a = 0; a < activeLen; a++) {
          const i = activeParticles[a];
          const s = activeSlots[a];

          // Separate horizontal ground/air damping from vertical free-fall drag
          // so gravity (g = -38 m/s²) falls naturally instead of slow-motion.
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

        // 2b. 3D spatial hash neighbor sphere separation (position-clamped & velocity-neutral
        // so densely packed initial overlaps relax gently instead of exploding skyward)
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
                      const pushX = nx * overlap * SEPARATION_RELAX;
                      const pushY = ny * overlap * VERTICAL_SQUASH * SEPARATION_RELAX;
                      const pushZ = nz * overlap * SEPARATION_RELAX;

                      const sJ = asleepArr[j] === 1 ? undefined : this.awakeSlotByParticle.get(j);
                      if (sJ === undefined) {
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
                        // Keep separation push velocity-neutral vertically so it never launches particles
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
            // Stop deeply overlapped piles from ratcheting a particle endlessly upward
            if (cyPush > 0) {
              const localH = sampleZoneElevation(xArr[i], zArr[i]).height;
              if (yArr[i] - localH >= 2.2) {
                cyPush = 0;
              }
            }
            xArr[i] += cxPush;
            yArr[i] += cyPush;
            zArr[i] += czPush;
            // Shift prevY by the separation correction so positional depenetration
            // does NOT convert into explosive upward Verlet velocity!
            prevYPool[sI] += cyPush;
          }
        }

        // 2c. Analytical Environment SDF + fine spatial grid update + dirty mask
        for (let a = 0; a < activeLen; a++) {
          const i = activeParticles[a];
          const s = activeSlots[a];
          const r = radArr[i];
          const terrainY = sampleZoneElevation(xArr[i], zArr[i]).height;
          const minY = terrainY + r * FLOOR_Y_MULT;

          if (yArr[i] < minY) {
            yArr[i] = minY;
            prevXPool[s] += (xArr[i] - prevXPool[s]) * 0.92;
            prevZPool[s] += (zArr[i] - prevZPool[s]) * 0.92;
          }

          if (xArr[i] < LANDFILL_MIN_X) {
            xArr[i] = LANDFILL_MIN_X;
            prevXPool[s] = xArr[i];
          } else if (xArr[i] > LANDFILL_MAX_X) {
            xArr[i] = LANDFILL_MAX_X;
            prevXPool[s] = xArr[i];
          }

          if (zArr[i] < LANDFILL_MIN_Z) {
            zArr[i] = LANDFILL_MIN_Z;
            prevZPool[s] = zArr[i];
          } else if (zArr[i] > LANDFILL_MAX_Z) {
            zArr[i] = LANDFILL_MAX_Z;
            prevZPool[s] = zArr[i];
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

      // Update chunk membership if any active particle crossed a 12m chunk boundary
      for (let a = 0; a < activeLen; a++) {
        const i = activeParticles[a];
        const oldCid = activeOldChunks[a];
        const newCid = this.worldToChunk(xArr[i], zArr[i]);
        if (newCid !== oldCid) {
          this.chunkMove(i, oldCid, newCid);
        } else {
          this.markChunkDirty(newCid);
        }
      }

      this.version++;
    }

    // 3. Sleep & Rotation check using TRUE net frame velocity (eliminates substep jitter spinning)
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

      const slot = this.awakeSlotByParticle.get(i);
      if (slot === undefined) {
        asleepArr[i] = 1;
        continue;
      }

      awakeAgePool[slot] += physDt;

      // Check if this particle was culled (far off-screen)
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

        // ONLY rotate when genuinely rolling downhill (> 0.90 m/s), NEVER from micro collision jitter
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

        // Force-sleep wedged or oscillating particles after 3.0s if below 0.85 m/s
        if (
          !shouldSleep &&
          awakeAgePool[slot] >= FORCE_SLEEP_AGE_SEC &&
          netSpeed < FORCE_SLEEP_MAX_SPEED
        ) {
          shouldSleep = true;
        }
      }

      if (shouldSleep) {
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

  private markChunkDirty(cid: number): void {
    if (this.chunkDirty[cid] === 0) {
      this.chunkDirty[cid] = 1;
      this.dirtyChunkCount++;
    }
  }

  private chunkInsert(idx: number, cid: number): void {
    this.chunkNext[idx] = this.chunkHead[cid];
    this.chunkHead[cid] = idx;
  }

  private chunkMove(idx: number, oldCid: number, newCid: number): void {
    let prev = -1;
    let cur = this.chunkHead[oldCid];
    while (cur !== -1) {
      if (cur === idx) {
        if (prev === -1) {
          this.chunkHead[oldCid] = this.chunkNext[cur];
        } else {
          this.chunkNext[prev] = this.chunkNext[cur];
        }
        break;
      }
      prev = cur;
      cur = this.chunkNext[cur];
    }
    this.chunkInsert(idx, newCid);
    this.markChunkDirty(oldCid);
    this.markChunkDirty(newCid);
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
