import {
  buildBlockedMask,
  findNearestZoneIdx,
  FIVE_ZONES_1600M,
  sampleZoneElevation,
  WORLD_MAX_X,
  WORLD_MAX_Z,
  WORLD_MIN_X,
  WORLD_MIN_Z,
} from './worldLayout';

export const HF_CELL_SIZE = 4.0;
export const HF_INV_CELL_SIZE = 1 / HF_CELL_SIZE;
export const HF_CELL_AREA = HF_CELL_SIZE * HF_CELL_SIZE; // 16 m²
export const HF_NX = Math.ceil((WORLD_MAX_X - WORLD_MIN_X) / HF_CELL_SIZE); // 400
export const HF_NZ = Math.ceil((WORLD_MAX_Z - WORLD_MIN_Z) / HF_CELL_SIZE); // 275
export const HF_CELL_COUNT = HF_NX * HF_NZ; // 110,000

/** Thin-edge height threshold (m) where HLOD smoothly ramps down beneath ground pad. */
export const SHELL_ONLY_HEIGHT = 0.55;
/** Recessed HLOD Y (m) cleanly beneath TPSTInteriorPad (y = 0.02) when cell is depleted. */
export const HLOD_HIDDEN_Y = -0.08;
export const DEFAULT_HEIGHTFIELD_DENSITY_KG_PER_M3 = 700;

/** Spiral ring search radius (cells) so truck dumps near blocked aprons never drop mass. */
const ADD_MASS_SEARCH_RADIUS_CELLS = 5;
/** Gentle angle-of-repose relaxation trigger (m) between adjacent 4m cells during excavation. */
const REPOSE_MAX_HEIGHT_DIFF = 2.8;
const REPOSE_TRANSFER_FRAC = 0.25;

function clamp(v: number, min: number, max: number): number {
  return v < min ? min : v > max ? max : v;
}

function smoothstep01(t: number): number {
  const c = t <= 0 ? 0 : t >= 1 ? 1 : t;
  return c * c * (3 - 2 * c);
}

/**
 * Smooth support height (m) for surface-shell items and player feet.
 * Ramps smoothly from 0 at rawHeight=0 to 0.55 at rawHeight=0.55 (no cliff or 1-frame snap!).
 */
export function computeSmoothSupportY(rawHeight: number): number {
  if (rawHeight <= 0) return 0;
  if (rawHeight >= SHELL_ONLY_HEIGHT) return rawHeight;
  return rawHeight * smoothstep01(rawHeight / SHELL_ONLY_HEIGHT);
}

/**
 * Smooth HLOD vertex height (m) across the thin 0..0.55m transition zone.
 * Continuously ramps from -0.08m (cleanly tucked beneath y=0.02 ground pad) to +0.55m.
 */
export function computeSmoothHlodY(rawHeight: number): number {
  if (rawHeight <= 0) return HLOD_HIDDEN_Y;
  if (rawHeight >= SHELL_ONLY_HEIGHT) return rawHeight;
  const s = smoothstep01(rawHeight / SHELL_ONLY_HEIGHT);
  return HLOD_HIDDEN_Y + s * (SHELL_ONLY_HEIGHT - HLOD_HIDDEN_Y);
}

export interface HeightfieldRemoveResult {
  removedKg: number;
  newHeight: number;
  cellIdx: number;
}

// Precomputed spiral offsets sorted by Euclidean distance up to radius 5 cells
const SPIRAL_OFFSETS: ReadonlyArray<readonly [number, number]> = (() => {
  const list: Array<[number, number, number]> = [];
  for (let dz = -ADD_MASS_SEARCH_RADIUS_CELLS; dz <= ADD_MASS_SEARCH_RADIUS_CELLS; dz++) {
    for (let dx = -ADD_MASS_SEARCH_RADIUS_CELLS; dx <= ADD_MASS_SEARCH_RADIUS_CELLS; dx++) {
      if (dx === 0 && dz === 0) continue;
      const dSq = dx * dx + dz * dz;
      if (dSq <= ADD_MASS_SEARCH_RADIUS_CELLS * ADD_MASS_SEARCH_RADIUS_CELLS + 1) {
        list.push([dx, dz, dSq]);
      }
    }
  }
  list.sort((a, b) => a[2] - b[2]);
  return list.map(([dx, dz]) => [dx, dz] as const);
})();

/**
 * Pure-TS authoritative depletable mass/height grid across the 1.6 km × 1.1 km TPST world.
 * Owns core + resting surface-shell mass (never double-counted with materialized shell items).
 * Zero DOM / Three.js / React / storage dependencies.
 */
export class DepletableHeightfield {
  public readonly densityKgPerM3: number;
  public readonly kgPerMeter: number;
  public readonly invKgPerMeter: number;

  public readonly massKg: Float32Array;
  public readonly baseMassKg: Float32Array;
  public readonly heights: Float32Array;
  public readonly zoneMask: Int8Array;
  public readonly blockedMask: Uint8Array;
  public readonly dirtyZones: Uint8Array;
  public readonly zoneRemainingKg: Float64Array;
  public readonly zoneInitialKg: Float64Array;

  public totalMassKg = 0;
  public totalInitialMassKg = 0;
  public version = 0;

  constructor(densityKgPerM3 = DEFAULT_HEIGHTFIELD_DENSITY_KG_PER_M3) {
    this.densityKgPerM3 = Math.max(10, densityKgPerM3);
    this.kgPerMeter = HF_CELL_AREA * this.densityKgPerM3;
    this.invKgPerMeter = 1 / this.kgPerMeter;

    this.massKg = new Float32Array(HF_CELL_COUNT);
    this.baseMassKg = new Float32Array(HF_CELL_COUNT);
    this.heights = new Float32Array(HF_CELL_COUNT);
    this.zoneMask = new Int8Array(HF_CELL_COUNT).fill(-1);
    this.blockedMask = buildBlockedMask(HF_CELL_SIZE, HF_NX, HF_NZ, 1.0, 2.0);
    this.dirtyZones = new Uint8Array(FIVE_ZONES_1600M.length);
    this.zoneRemainingKg = new Float64Array(FIVE_ZONES_1600M.length);
    this.zoneInitialKg = new Float64Array(FIVE_ZONES_1600M.length);

    this.resetToBaseline();
  }

  /** Resets all 5 zones back to their full baseline elevation from sampleZoneElevation(). */
  public resetToBaseline(): void {
    this.zoneRemainingKg.fill(0);
    this.zoneInitialKg.fill(0);
    let total = 0;

    for (let cz = 0; cz < HF_NZ; cz++) {
      const wz = WORLD_MIN_Z + (cz + 0.5) * HF_CELL_SIZE;
      const row = cz * HF_NX;
      for (let cx = 0; cx < HF_NX; cx++) {
        const idx = row + cx;
        if (this.blockedMask[idx] === 1) {
          this.baseMassKg[idx] = 0;
          this.massKg[idx] = 0;
          this.heights[idx] = 0;
          this.zoneMask[idx] = -1;
          continue;
        }
        const wx = WORLD_MIN_X + (cx + 0.5) * HF_CELL_SIZE;
        const sample = sampleZoneElevation(wx, wz);
        if (sample.height > 0 && sample.zoneIdx >= 0) {
          const mass = sample.height * this.kgPerMeter;
          this.baseMassKg[idx] = mass;
          this.massKg[idx] = mass;
          this.heights[idx] = sample.height;
          this.zoneMask[idx] = sample.zoneIdx;
          this.zoneRemainingKg[sample.zoneIdx] += mass;
          this.zoneInitialKg[sample.zoneIdx] += mass;
          total += mass;
        } else {
          this.baseMassKg[idx] = 0;
          this.massKg[idx] = 0;
          this.heights[idx] = 0;
          this.zoneMask[idx] = -1;
        }
      }
    }

    this.totalMassKg = total;
    this.totalInitialMassKg = total;
    this.dirtyZones.fill(1);
    this.version++;
  }

  public worldToCellX(wx: number): number {
    return clamp(Math.floor((wx - WORLD_MIN_X) * HF_INV_CELL_SIZE), 0, HF_NX - 1);
  }

  public worldToCellZ(wz: number): number {
    return clamp(Math.floor((wz - WORLD_MIN_Z) * HF_INV_CELL_SIZE), 0, HF_NZ - 1);
  }

  public worldToCellIdx(wx: number, wz: number): number {
    return this.worldToCellZ(wz) * HF_NX + this.worldToCellX(wx);
  }

  public cellCenterX(cx: number): number {
    return WORLD_MIN_X + (cx + 0.5) * HF_CELL_SIZE;
  }

  public cellCenterZ(cz: number): number {
    return WORLD_MIN_Z + (cz + 0.5) * HF_CELL_SIZE;
  }

  /** Bilinearly sampled raw remaining height (m). Returns 0 outside bounds or on blocked roads/pads. */
  public getHeightAt(wx: number, wz: number): number {
    if (wx < WORLD_MIN_X || wx > WORLD_MAX_X || wz < WORLD_MIN_Z || wz > WORLD_MAX_Z) {
      return 0;
    }
    const homeIdx = this.worldToCellIdx(wx, wz);
    if (this.blockedMask[homeIdx] === 1) {
      return 0;
    }

    const fx = (wx - WORLD_MIN_X) * HF_INV_CELL_SIZE - 0.5;
    const fz = (wz - WORLD_MIN_Z) * HF_INV_CELL_SIZE - 0.5;
    const x0 = clamp(Math.floor(fx), 0, HF_NX - 1);
    const z0 = clamp(Math.floor(fz), 0, HF_NZ - 1);
    const x1 = x0 + 1 < HF_NX ? x0 + 1 : x0;
    const z1 = z0 + 1 < HF_NZ ? z0 + 1 : z0;
    const tx = clamp(fx - x0, 0, 1);
    const tz = clamp(fz - z0, 0, 1);

    const h00 = this.heights[z0 * HF_NX + x0];
    const h10 = this.heights[z0 * HF_NX + x1];
    const h01 = this.heights[z1 * HF_NX + x0];
    const h11 = this.heights[z1 * HF_NX + x1];

    const h0 = h00 + (h10 - h00) * tx;
    const h1 = h01 + (h11 - h01) * tx;
    const h = h0 + (h1 - h0) * tz;
    return h > 0 ? h : 0;
  }

  /** Smooth walkable support elevation (m), ramping smoothly to 0 across 0..0.55m with no cliff/snap. */
  public getSupportYAt(wx: number, wz: number): number {
    return computeSmoothSupportY(this.getHeightAt(wx, wz));
  }

  /** Returns true if a zone's HLOD vertex buffer needs rebuilding, and clears its dirty flag. */
  public consumeDirtyZone(zoneIdx: number): boolean {
    if (zoneIdx < 0 || zoneIdx >= this.dirtyZones.length) return false;
    if (this.dirtyZones[zoneIdx] === 0) return false;
    this.dirtyZones[zoneIdx] = 0;
    return true;
  }

  public hasAnyDirtyZone(): boolean {
    for (let i = 0; i < this.dirtyZones.length; i++) {
      if (this.dirtyZones[i] !== 0) return true;
    }
    return false;
  }

  public getZoneDepletionRatio(zoneIdx: number): number {
    const init = this.zoneInitialKg[zoneIdx] ?? 0;
    if (init <= 0) return 0;
    return clamp(this.zoneRemainingKg[zoneIdx] / init, 0, 1);
  }

  /**
   * Resolves a target cell for adding mass near (wx, wz).
   * If (wx, wz) lands inside a blocked road/facility apron (such as truck stop (-452, -32)),
   * searches up to 5 cells (20m) preferring landfill zone cells first, so mass is never dropped.
   */
  public resolveUnblockedCellForDeposit(wx: number, wz: number): number {
    const baseCx = this.worldToCellX(wx);
    const baseCz = this.worldToCellZ(wz);
    const baseIdx = baseCz * HF_NX + baseCx;
    if (this.blockedMask[baseIdx] === 0) {
      return baseIdx;
    }

    let fallbackIdx = -1;
    for (let i = 0; i < SPIRAL_OFFSETS.length; i++) {
      const cx = baseCx + SPIRAL_OFFSETS[i][0];
      const cz = baseCz + SPIRAL_OFFSETS[i][1];
      if (cx < 0 || cx >= HF_NX || cz < 0 || cz >= HF_NZ) continue;
      const idx = cz * HF_NX + cx;
      if (this.blockedMask[idx] === 1) continue;
      if (this.zoneMask[idx] >= 0) {
        return idx;
      }
      if (fallbackIdx === -1) {
        fallbackIdx = idx;
      }
    }
    return fallbackIdx !== -1 ? fallbackIdx : baseIdx;
  }

  /**
   * Adds mass (kg) at (wx, wz), falling back to the nearest unblocked cell within 5 cells (20m)
   * if landing on a blocked road apron. Returns exact kg deposited (guaranteed === kg for valid inputs).
   */
  public addMassAt(wx: number, wz: number, kg: number): number {
    if (kg <= 0 || !Number.isFinite(kg)) return 0;
    const idx = this.resolveUnblockedCellForDeposit(wx, wz);
    return this.addMassAtCell(idx, kg);
  }

  public addMassAtCell(cellIdx: number, kg: number): number {
    if (kg <= 0 || cellIdx < 0 || cellIdx >= HF_CELL_COUNT) return 0;

    let zIdx = this.zoneMask[cellIdx];
    if (zIdx < 0) {
      const cx = cellIdx % HF_NX;
      const cz = (cellIdx / HF_NX) | 0;
      zIdx = findNearestZoneIdx(this.cellCenterX(cx), this.cellCenterZ(cz));
      this.zoneMask[cellIdx] = zIdx;
    }

    const nextMass = this.massKg[cellIdx] + kg;
    this.massKg[cellIdx] = nextMass;
    this.heights[cellIdx] = nextMass * this.invKgPerMeter;
    this.zoneRemainingKg[zIdx] += kg;
    this.totalMassKg += kg;
    this.dirtyZones[zIdx] = 1;
    this.version++;
    return kg;
  }

  /** Removes mass (kg) directly from a known cell, clamped strictly at 0. */
  public removeMassAtCell(cellIdx: number, kg: number, applyRepose = true): HeightfieldRemoveResult {
    if (kg <= 0 || cellIdx < 0 || cellIdx >= HF_CELL_COUNT) {
      return { removedKg: 0, newHeight: 0, cellIdx };
    }
    const available = this.massKg[cellIdx];
    if (available <= 0) {
      return { removedKg: 0, newHeight: 0, cellIdx };
    }

    const removed = available < kg ? available : kg;
    const nextMass = available - removed <= 1e-6 ? 0 : available - removed;
    const actualRemoved = available - nextMass;
    this.massKg[cellIdx] = nextMass;
    this.heights[cellIdx] = nextMass * this.invKgPerMeter;

    const zIdx = this.zoneMask[cellIdx];
    if (zIdx >= 0) {
      this.zoneRemainingKg[zIdx] = Math.max(0, this.zoneRemainingKg[zIdx] - actualRemoved);
      this.dirtyZones[zIdx] = 1;
    }
    this.totalMassKg = Math.max(0, this.totalMassKg - actualRemoved);

    // Mass-conserving angle-of-repose relaxation (prevents 1-cell razor spikes during excavation)
    if (applyRepose) {
      const cx = cellIdx % HF_NX;
      const cz = (cellIdx / HF_NX) | 0;
      this.applyMassConservingRepose(cx, cz);
    }

    this.version++;
    return {
      removedKg: actualRemoved,
      newHeight: this.heights[cellIdx],
      cellIdx,
    };
  }

  /** Removes mass (kg) at world (wx, wz), clamping strictly at 0. */
  public removeMassAt(wx: number, wz: number, kg: number): HeightfieldRemoveResult {
    const cx = this.worldToCellX(wx);
    const cz = this.worldToCellZ(wz);
    const idx = cz * HF_NX + cx;
    if (this.massKg[idx] > 0) {
      return this.removeMassAtCell(idx, kg);
    }
    // Check immediate neighbors in case an item rolled onto a road shoulder cell
    for (let i = 0; i < 8; i++) {
      const ncx = cx + SPIRAL_OFFSETS[i][0];
      const ncz = cz + SPIRAL_OFFSETS[i][1];
      if (ncx < 0 || ncx >= HF_NX || ncz < 0 || ncz >= HF_NZ) continue;
      const nIdx = ncz * HF_NX + ncx;
      if (this.massKg[nIdx] > 0) {
        return this.removeMassAtCell(nIdx, kg);
      }
    }
    return { removedKg: 0, newHeight: 0, cellIdx: idx };
  }

  private applyMassConservingRepose(cx: number, cz: number): void {
    const centerIdx = cz * HF_NX + cx;
    if (this.blockedMask[centerIdx] === 1) return;
    const centerH = this.heights[centerIdx];
    const centerZ = this.zoneMask[centerIdx];

    const dirs: ReadonlyArray<readonly [number, number]> = [
      [-1, 0],
      [1, 0],
      [0, -1],
      [0, 1],
    ];
    for (let d = 0; d < 4; d++) {
      const ncx = cx + dirs[d][0];
      const ncz = cz + dirs[d][1];
      if (ncx < 0 || ncx >= HF_NX || ncz < 0 || ncz >= HF_NZ) continue;
      const nIdx = ncz * HF_NX + ncx;
      if (this.blockedMask[nIdx] === 1) continue;
      const diff = this.heights[nIdx] - centerH;
      if (diff <= REPOSE_MAX_HEIGHT_DIFF) continue;

      const moveH = (diff - REPOSE_MAX_HEIGHT_DIFF) * REPOSE_TRANSFER_FRAC;
      const moveKg = Math.min(this.massKg[nIdx], moveH * this.kgPerMeter);
      if (moveKg <= 0) continue;

      this.massKg[nIdx] -= moveKg;
      this.heights[nIdx] = this.massKg[nIdx] * this.invKgPerMeter;
      this.massKg[centerIdx] += moveKg;
      this.heights[centerIdx] = this.massKg[centerIdx] * this.invKgPerMeter;

      const nZ = this.zoneMask[nIdx];
      if (nZ >= 0) {
        this.zoneRemainingKg[nZ] = Math.max(0, this.zoneRemainingKg[nZ] - moveKg);
        this.dirtyZones[nZ] = 1;
      }
      const targetZ = centerZ >= 0 ? centerZ : nZ >= 0 ? nZ : findNearestZoneIdx(this.cellCenterX(cx), this.cellCenterZ(cz));
      this.zoneMask[centerIdx] = targetZ;
      this.zoneRemainingKg[targetZ] += moveKg;
      this.dirtyZones[targetZ] = 1;
    }
  }

  /**
   * Exports sparse remaining-mass deltas in 10-gram precision (`[cellIdx, round(massKg * 100)]`).
   * An untouched world serializes to `[]` (0 bytes).
   */
  public exportSparseDeltas(): Array<[number, number]> {
    const out: Array<[number, number]> = [];
    for (let i = 0; i < HF_CELL_COUNT; i++) {
      const curCentiKg = Math.round(this.massKg[i] * 100);
      const baseCentiKg = Math.round(this.baseMassKg[i] * 100);
      if (curCentiKg !== baseCentiKg) {
        out.push([i, curCentiKg]);
      }
    }
    return out;
  }

  /** Restores sparse 10g-precision mass deltas on top of baseline and marks affected zones dirty. */
  public applySparseDeltas(deltas?: ReadonlyArray<readonly [number, number]> | null): void {
    this.resetToBaseline();
    if (!deltas || deltas.length === 0) return;

    for (let i = 0; i < deltas.length; i++) {
      const entry = deltas[i];
      if (!entry || entry.length < 2) continue;
      const cellIdx = entry[0] | 0;
      const centiKg = Number(entry[1]);
      if (cellIdx < 0 || cellIdx >= HF_CELL_COUNT || !Number.isFinite(centiKg)) continue;
      if (this.blockedMask[cellIdx] === 1) continue;

      const nextMass = Math.max(0, centiKg / 100);
      const prevMass = this.massKg[cellIdx];
      const delta = nextMass - prevMass;
      if (Math.abs(delta) <= 1e-6) continue;

      let zIdx = this.zoneMask[cellIdx];
      if (zIdx < 0) {
        const cx = cellIdx % HF_NX;
        const cz = (cellIdx / HF_NX) | 0;
        zIdx = findNearestZoneIdx(this.cellCenterX(cx), this.cellCenterZ(cz));
        this.zoneMask[cellIdx] = zIdx;
      }

      this.massKg[cellIdx] = nextMass;
      this.heights[cellIdx] = nextMass * this.invKgPerMeter;
      this.zoneRemainingKg[zIdx] = Math.max(0, this.zoneRemainingKg[zIdx] + delta);
      this.totalMassKg = Math.max(0, this.totalMassKg + delta);
      this.dirtyZones[zIdx] = 1;
    }

    this.version++;
  }

  public getByteLength(): number {
    return (
      this.massKg.byteLength +
      this.baseMassKg.byteLength +
      this.heights.byteLength +
      this.zoneMask.byteLength +
      this.blockedMask.byteLength +
      this.dirtyZones.byteLength +
      this.zoneRemainingKg.byteLength +
      this.zoneInitialKg.byteLength
    );
  }
}
