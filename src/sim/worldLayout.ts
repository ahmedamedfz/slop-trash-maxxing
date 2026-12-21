import { WORLD_ZONES } from './types';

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

export interface RoadPolylineDef {
  id: string;
  pts: ReadonlyArray<readonly [number, number]>;
  halfWidth: number;
  closed?: boolean;
}

export const WORLD_MIN_X = -800;
export const WORLD_MAX_X = 800;
export const WORLD_MIN_Z = -550;
export const WORLD_MAX_Z = 550;

const TOTAL_LANDFILL_HECTARES = 18.3 + 17.7 + 25.4 + 11.0 + 9.5; // 81.9 Ha

/**
 * Active front spill toe extending from ZONA 1 down toward the West Gate dump spur (-452, -32)
 * so the player immediately sees & picks real 3D trash on frame 1 from spawn (-460, -20).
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
 * Shared across DepletableHeightfield, PhysicalPileStore, and HlodZoneProxyManager.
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

/**
 * Single authoritative TPST Bantar Gebang internal haul road network (10m wide 2-lane roads).
 * Shared by DepletableHeightfield blocked mask, mountain.ts asphalt renderer, and future NavGraph.
 * ZONA 1 Truck Spur extends cleanly all the way to the orange truck stop (-452, -32).
 */
export const ROAD_POLYLINES: readonly RoadPolylineDef[] = [
  {
    id: 'west_entrance',
    pts: [
      [-740, 62],
      [-533, 52],
      [-507, 39],
    ],
    halfWidth: 5.0,
  },
  {
    id: 'zona1_truck_spur',
    pts: [
      [-507, 39],
      [-494, 8],
      [-470, -18],
      [-452, -32],
    ],
    halfWidth: 5.0,
  },
  {
    id: 'central_diagonal',
    pts: [
      [-507, 39],
      [-273, -26],
      [-169, -78],
      [13, 13],
      [78, 104],
    ],
    halfWidth: 5.0,
  },
  {
    id: 'zona4_loop',
    pts: [
      [78, 104],
      [52, 338],
      [286, 377],
      [364, 169],
      [286, 26],
      [78, 104],
    ],
    halfWidth: 5.0,
    closed: true,
  },
  {
    id: 'east_branch',
    pts: [
      [286, 26],
      [403, -104],
      [396, -216], // J2: Clean setback clear of North-East perimeter canal corner [416, -240.5]
    ],
    halfWidth: 5.0,
  },
  {
    id: 'west_south_service',
    pts: [
      [-507, 39],
      [-472, 96],
      [-462, 140],
      [-452, 184],
      [-438, 228],
      [-418, 270],
      [-386, 304],
      [-192, 334], // J2: Clean setback clear of South-West canal end [-162.5, 338]
    ],
    halfWidth: 5.0,
  },
] as const;

// Precomputed trig tables for fast rotated-ellipse sampling
const ZONE_COS_ROT = Float64Array.from(FIVE_ZONES_1600M, (z) => Math.cos(z.rotY));
const ZONE_SIN_ROT = Float64Array.from(FIVE_ZONES_1600M, (z) => Math.sin(z.rotY));
const ZONE_INV_RX = Float64Array.from(FIVE_ZONES_1600M, (z) => 1 / z.rx);
const ZONE_INV_RZ = Float64Array.from(FIVE_ZONES_1600M, (z) => 1 / z.rz);
const FRONT_TOE_INV_RX = 1 / ZONA1_FRONT_TOE.rx;
const FRONT_TOE_INV_RZ = 1 / ZONA1_FRONT_TOE.rz;

const FACILITY_ZONES = Object.values(WORLD_ZONES);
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

// Static 2.0m blocked mask (facilities + unified ROAD_POLYLINES) for O(1) clearance checks
const MASK_CELL_SIZE = 2.0;
const MASK_INV_CELL_SIZE = 1 / MASK_CELL_SIZE;
const MASK_NX = Math.ceil((WORLD_MAX_X - WORLD_MIN_X) / MASK_CELL_SIZE); // 800
const MASK_NZ = Math.ceil((WORLD_MAX_Z - WORLD_MIN_Z) / MASK_CELL_SIZE); // 550

function clampInt(v: number, min: number, max: number): number {
  return v < min ? min : v > max ? max : v;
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

let cachedBlockedMask2m: Uint8Array | null = null;

/** Builds (or returns cached) static blocked grid mask marking facilities & haul roads. */
export function buildBlockedMask(
  cellSize: number,
  nx: number,
  nz: number,
  roadClearMargin = 1.0,
  facilityClearMargin = 2.0,
): Uint8Array {
  const invCell = 1 / cellSize;
  const mask = new Uint8Array(nx * nz);

  // 1. Mark facility pads
  for (let f = 0; f < FACILITY_ZONES.length; f++) {
    const pad = FACILITY_ZONES[f];
    const r = pad.radius + facilityClearMargin;
    const rSq = r * r;
    const minCx = clampInt(Math.floor((pad.x - r - WORLD_MIN_X) * invCell), 0, nx - 1);
    const maxCx = clampInt(Math.floor((pad.x + r - WORLD_MIN_X) * invCell), 0, nx - 1);
    const minCz = clampInt(Math.floor((pad.z - r - WORLD_MIN_Z) * invCell), 0, nz - 1);
    const maxCz = clampInt(Math.floor((pad.z + r - WORLD_MIN_Z) * invCell), 0, nz - 1);
    for (let cz = minCz; cz <= maxCz; cz++) {
      const wz = WORLD_MIN_Z + (cz + 0.5) * cellSize;
      const dz = wz - pad.z;
      const dzSq = dz * dz;
      const row = cz * nx;
      for (let cx = minCx; cx <= maxCx; cx++) {
        const wx = WORLD_MIN_X + (cx + 0.5) * cellSize;
        const dx = wx - pad.x;
        if (dx * dx + dzSq <= rSq) {
          mask[row + cx] = 1;
        }
      }
    }
  }

  // 2. Mark haul road polylines (including ZONA 1 truck spur apron at (-452, -32))
  for (let rIdx = 0; rIdx < ROAD_POLYLINES.length; rIdx++) {
    const road = ROAD_POLYLINES[rIdx];
    const r = road.halfWidth + roadClearMargin;
    const rSq = r * r;
    for (let s = 0; s < road.pts.length - 1; s++) {
      const [ax, az] = road.pts[s];
      const [bx, bz] = road.pts[s + 1];
      const minX = Math.min(ax, bx) - r;
      const maxX = Math.max(ax, bx) + r;
      const minZ = Math.min(az, bz) - r;
      const maxZ = Math.max(az, bz) + r;
      const minCx = clampInt(Math.floor((minX - WORLD_MIN_X) * invCell), 0, nx - 1);
      const maxCx = clampInt(Math.floor((maxX - WORLD_MIN_X) * invCell), 0, nx - 1);
      const minCz = clampInt(Math.floor((minZ - WORLD_MIN_Z) * invCell), 0, nz - 1);
      const maxCz = clampInt(Math.floor((maxZ - WORLD_MIN_Z) * invCell), 0, nz - 1);
      for (let cz = minCz; cz <= maxCz; cz++) {
        const wz = WORLD_MIN_Z + (cz + 0.5) * cellSize;
        const row = cz * nx;
        for (let cx = minCx; cx <= maxCx; cx++) {
          if (mask[row + cx] === 1) continue;
          const wx = WORLD_MIN_X + (cx + 0.5) * cellSize;
          if (pointToSegmentDistSq(wx, wz, ax, az, bx, bz) <= rSq) {
            mask[row + cx] = 1;
          }
        }
      }
    }
  }

  return mask;
}

export function isPointBlockedByRoadOrFacility(x: number, z: number): boolean {
  if (x < WORLD_MIN_X || x > WORLD_MAX_X || z < WORLD_MIN_Z || z > WORLD_MAX_Z) {
    return true;
  }
  if (!cachedBlockedMask2m) {
    cachedBlockedMask2m = buildBlockedMask(MASK_CELL_SIZE, MASK_NX, MASK_NZ, 1.0, 2.0);
  }
  const cx = clampInt(((x - WORLD_MIN_X) * MASK_INV_CELL_SIZE) | 0, 0, MASK_NX - 1);
  const cz = clampInt(((z - WORLD_MIN_Z) * MASK_INV_CELL_SIZE) | 0, 0, MASK_NZ - 1);
  return cachedBlockedMask2m[cz * MASK_NX + cx] === 1;
}

/** Finds nearest zone index (0..4) for any world XZ coordinate. */
export function findNearestZoneIdx(x: number, z: number): number {
  let bestIdx = 0;
  let bestDistSq = Infinity;
  for (let i = 0; i < FIVE_ZONES_1600M.length; i++) {
    const zone = FIVE_ZONES_1600M[i];
    const dx = x - zone.cx;
    const dz = z - zone.cz;
    const dSq = dx * dx + dz * dz;
    if (dSq < bestDistSq) {
      bestDistSq = dSq;
      bestIdx = i;
    }
  }
  return bestIdx;
}

/**
 * Deterministic 1.6 km × 1.1 km 5-zone topographic landfill elevation sampler.
 * Shared across DepletableHeightfield, PhysicalPileStore, and HlodZoneProxyManager.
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

  for (let i = 0; i < FIVE_ZONES_1600M.length; i++) {
    const zone = FIVE_ZONES_1600M[i];
    const dx = x - zone.cx;
    const dz = z - zone.cz;
    const cosR = ZONE_COS_ROT[i];
    const sinR = ZONE_SIN_ROT[i];
    const lx = dx * cosR + dz * sinR;
    const lz = -dx * sinR + dz * cosR;
    const u = lx * ZONE_INV_RX[i];
    const v = lz * ZONE_INV_RZ[i];
    const rSq = u * u + v * v;
    if (rSq >= 1.0) continue;

    const r = Math.sqrt(rSq);
    const t = 1.0 - r;
    const dome = t * t * (3.0 - 2.0 * t);
    const terraceWave = Math.sin(dome * Math.PI * 8.0) * 0.022 * t;
    const ridge =
      (Math.sin(lx * 0.032 + lz * 0.021 + i * 1.7) * 0.045 +
        Math.cos(lx * 0.019 - lz * 0.037 + i * 2.3) * 0.035) *
      dome *
      (1.0 - dome);
    const raw = dome + terraceWave + ridge;
    const profile = raw < 0 ? 0 : raw > 1 ? 1 : raw;
    const h = profile * zone.peakHeight;
    if (h > bestHeight) {
      bestHeight = h;
      bestZoneIdx = i;
    }
  }

  // ZONA 1 front active spill toe (-430, -65, rx=55, rz=48, peakHeight=11.5)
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

  if (isPointBlockedByRoadOrFacility(x, z)) {
    return { height: 0, zoneIdx: -1 };
  }

  return { height: bestHeight, zoneIdx: bestZoneIdx };
}

/** Zero-allocation check whether world (x, z) lies on paved asphalt haul road (+1m shoulder). */
export function isPointOnAsphaltRoad(x: number, z: number): boolean {
  for (let rIdx = 0; rIdx < ROAD_POLYLINES.length; rIdx++) {
    const road = ROAD_POLYLINES[rIdx];
    const r = road.halfWidth + 1.0;
    const rSq = r * r;
    for (let s = 0; s < road.pts.length - 1; s++) {
      const [ax, az] = road.pts[s];
      const [bx, bz] = road.pts[s + 1];
      if (pointToSegmentDistSq(x, z, ax, az, bx, bz) <= rSq) {
        return true;
      }
    }
  }
  return false;
}

export interface OjekPangkalanStop {
  id: 'ojek_gerbang' | 'ojek_singgah' | 'ojek_klaster3' | 'ojek_klaster6';
  nameId: string;
  nameEn: string;
  x: number;
  z: number;
}

export const OJEK_PANGKALAN_STOPS: readonly OjekPangkalanStop[] = [
  {
    id: 'ojek_gerbang',
    nameId: 'Pangkalan Ojek Gerbang / Lapak',
    nameEn: 'Gate & Scrapyard Ojek Post',
    x: -512,
    z: 46,
  },
  {
    id: 'ojek_singgah',
    nameId: 'Pangkalan Ojek Tempat Singgah',
    nameEn: 'Rest Hub Ojek Post',
    x: -489,
    z: 44,
  },
  {
    id: 'ojek_klaster3',
    nameId: 'Pangkalan Ojek Klaster Tengah',
    nameEn: 'Mid-Corridor Ojek Post',
    x: -446,
    z: 190,
  },
  {
    id: 'ojek_klaster6',
    nameId: 'Pangkalan Ojek Klaster 6 Lab Hijau',
    nameEn: 'Green Tech Lab Ojek Post',
    x: -348,
    z: 304,
  },
] as const;
