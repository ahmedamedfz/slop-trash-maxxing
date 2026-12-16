import { DEFAULT_WORLD_TUNING } from '../sim/config/gameConfig';
import { WASTE_BY_ID } from '../sim/config/wasteCatalog';
import { WORLD_ZONES, type PadId, type WorldTrashNode, type WorldTuningConfig } from '../sim/types';

export interface PileParticle {
  uid: string;
  itemId: string;
  isSharp: boolean;
  x: number;
  y: number;
  z: number;
  prevX: number;
  prevY: number;
  prevZ: number;
  radius: number;
  rotY: number;
  scale: number;
  asleep: boolean;
  sleepTimer: number;
}

export interface PileSurfaceSample {
  surfaceY: number;
  depth: number;
  hasSharp: boolean;
}

// Active landfill work zone SDF bounds
const PILE_MIN_X = -13.5;
const PILE_MAX_X = 8.8;
const PILE_MIN_Z = -11.5;
const PILE_MAX_Z = -0.8;

const GRAVITY = -18.5;
const SLEEP_DELAY_SEC = 0.4;
const GRID_3D_SIZE = 1024;
const GRID_3D_MASK = GRID_3D_SIZE - 1;
const GRID_2D_SIZE = 512;
const GRID_2D_MASK = GRID_2D_SIZE - 1;

interface ExclusionCylinder {
  x: number;
  z: number;
  radius: number;
}

const FACILITY_EXCLUSIONS: readonly ExclusionCylinder[] = (
  Object.keys(WORLD_ZONES) as PadId[]
).map((id) => {
  const z = WORLD_ZONES[id];
  return {
    x: z.x,
    z: z.z,
    radius: z.radius + 0.45,
  };
});

function hash3D(cx: number, cy: number, cz: number): number {
  return ((cx * 73856093) ^ (cy * 19349663) ^ (cz * 83492791)) & GRID_3D_MASK;
}

function hash2D(cx: number, cz: number): number {
  return ((cx * 73856093) ^ (cz * 83492791)) & GRID_2D_MASK;
}

/**
 * Lightweight Verlet Point Particle Physics Engine with Analytical Environment SDF,
 * 3D Spatial Hash Grid, and Sleep/Wake optimization (0 CPU for settled particles).
 * Zero per-frame heap allocations in step() and getSurfaceAt().
 */
export class PilePhysicsEngine {
  private tuning: WorldTuningConfig;
  private readonly particles: PileParticle[] = [];
  private readonly particleByUid = new Map<string, PileParticle>();
  private readonly seenUids = new Set<string>();

  // Preallocated linked-list spatial hash buffers (zero GC per frame)
  private readonly grid3DHead = new Int32Array(GRID_3D_SIZE);
  private grid3DNext = new Int32Array(512);
  private readonly grid2DHead = new Int32Array(GRID_2D_SIZE);
  private grid2DNext = new Int32Array(512);
  private gridDirty = true;

  constructor(tuning?: Partial<WorldTuningConfig>) {
    this.tuning = {
      ...DEFAULT_WORLD_TUNING,
      ...(tuning ?? {}),
    };
    this.grid3DHead.fill(-1);
    this.grid2DHead.fill(-1);
  }

  public getTuning(): WorldTuningConfig {
    return this.tuning;
  }

  public updateTuning(tuning: Partial<WorldTuningConfig>): void {
    this.tuning = {
      ...this.tuning,
      ...tuning,
    };
  }

  private ensureCapacity(count: number): void {
    if (count > this.grid3DNext.length) {
      const nextCap = Math.max(count + 128, this.grid3DNext.length * 2);
      this.grid3DNext = new Int32Array(nextCap);
      this.grid2DNext = new Int32Array(nextCap);
    }
  }

  private rebuildSpatialGrids(): void {
    const count = this.particles.length;
    this.ensureCapacity(count);
    this.grid3DHead.fill(-1);
    this.grid2DHead.fill(-1);

    const invCell = 1 / Math.max(0.4, this.tuning.spatialGridCellSize);
    for (let i = 0; i < count; i++) {
      const p = this.particles[i];
      const cx = Math.floor(p.x * invCell);
      const cy = Math.floor(p.y * invCell);
      const cz = Math.floor(p.z * invCell);

      const h3 = hash3D(cx, cy, cz);
      this.grid3DNext[i] = this.grid3DHead[h3];
      this.grid3DHead[h3] = i;

      const h2 = hash2D(cx, cz);
      this.grid2DNext[i] = this.grid2DHead[h2];
      this.grid2DHead[h2] = i;
    }
    this.gridDirty = false;
  }

  /**
   * Analytical Environment SDF:
   * - Ground floor at y = 0 (y >= radius * 0.65)
   * - Active landfill work zone walls: x in [-13.5, 8.8], z in [-11.5, -0.8]
   * - Circular exclusion perimeters around Lapak Loak, Tempat Singgah, Warung P3K, and Tier 2 pads
   */
  public constrainToEnvironmentSDF(p: PileParticle): void {
    // 1. Ground floor plane at y = 0
    const minY = p.radius * 0.65;
    if (p.y < minY) {
      p.y = minY;
      // Floor friction damps horizontal sliding
      p.prevX = p.x - (p.x - p.prevX) * 0.78;
      p.prevZ = p.z - (p.z - p.prevZ) * 0.78;
      if (p.prevY > p.y) {
        p.prevY = p.y;
      }
    }

    // 2. Active pile boundary walls
    if (p.x < PILE_MIN_X) {
      p.x = PILE_MIN_X;
      p.prevX = p.x;
    } else if (p.x > PILE_MAX_X) {
      p.x = PILE_MAX_X;
      p.prevX = p.x;
    }

    if (p.z < PILE_MIN_Z) {
      p.z = PILE_MIN_Z;
      p.prevZ = p.z;
    } else if (p.z > PILE_MAX_Z) {
      p.z = PILE_MAX_Z;
      p.prevZ = p.z;
    }

    // 3. Keep cleanly outside all facility pads (Lapak Loak, Tempat Singgah, Warung P3K, Machines)
    for (let i = 0; i < FACILITY_EXCLUSIONS.length; i++) {
      const ex = FACILITY_EXCLUSIONS[i];
      const dx = p.x - ex.x;
      const dz = p.z - ex.z;
      const minDist = ex.radius + p.radius;
      const distSq = dx * dx + dz * dz;
      if (distSq < minDist * minDist) {
        const dist = Math.sqrt(distSq);
        if (dist > 0.0001) {
          const push = (minDist - dist) / dist;
          p.x += dx * push;
          p.z += dz * push;
        } else {
          p.z -= minDist;
        }
      }
    }
  }

  /**
   * Synchronizes the physics particles with the simulation's authoritative WorldTrashNode list.
   * New nodes drop from node.y ?? 2.0; removed nodes wake nearby particles for local mini-avalanches.
   */
  public syncNodes(nodes: readonly WorldTrashNode[]): void {
    const wasEmpty = this.particles.length === 0;
    this.seenUids.clear();

    let mutated = false;
    const baseRadius = this.tuning.particleRadius;

    for (let i = 0; i < nodes.length; i++) {
      const node = nodes[i];
      this.seenUids.add(node.uid);

      if (!this.particleByUid.has(node.uid)) {
        const def = WASTE_BY_ID[node.itemId];
        const isSharp = def ? def.tags.includes('Sharp') : false;
        const sc = node.scale || 1;
        const radius = baseRadius * (0.85 + 0.15 * sc);
        // Clamp initial XZ cleanly into work zone while preserving sim layout
        const initX = Math.max(PILE_MIN_X, Math.min(PILE_MAX_X, node.x));
        const initZ = Math.max(PILE_MIN_Z, Math.min(PILE_MAX_Z, node.z));
        // Stagger initial heights deterministically if y is omitted so initial pile stacks naturally
        const initY =
          typeof node.y === 'number'
            ? Math.max(radius * 0.65, node.y)
            : wasEmpty
              ? 0.45 + ((i * 17) % 11) * 0.22
              : 2.0 + ((i * 13) % 7) * 0.25;

        const particle: PileParticle = {
          uid: node.uid,
          itemId: node.itemId,
          isSharp,
          x: initX,
          y: initY,
          z: initZ,
          prevX: initX,
          prevY: initY,
          prevZ: initZ,
          radius,
          rotY: node.rotY,
          scale: sc,
          asleep: false,
          sleepTimer: 0,
        };

        this.constrainToEnvironmentSDF(particle);
        this.particles.push(particle);
        this.particleByUid.set(node.uid, particle);
        mutated = true;

        if (!wasEmpty) {
          this.wakeRadius(initX, initZ, 1.8);
        }
      }
    }

    // Remove picked/deleted nodes and wake local neighborhood for avalanche collapse
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      if (!this.seenUids.has(p.uid)) {
        const rx = p.x;
        const rz = p.z;
        this.particleByUid.delete(p.uid);
        const lastIdx = this.particles.length - 1;
        if (i !== lastIdx) {
          this.particles[i] = this.particles[lastIdx];
        }
        this.particles.pop();
        mutated = true;
        this.wakeRadius(rx, rz, 2.3);
      }
    }

    if (mutated) {
      this.rebuildSpatialGrids();
      // Warm-settle initial spawn so frame 1 renders a grounded, stacked trash pile
      if (wasEmpty && this.particles.length > 0) {
        for (let s = 0; s < 22; s++) {
          this.step(1 / 45);
        }
      }
    }
  }

  /**
   * Wakes all particles within horizontal `radius` of (x, z) so they respond to
   * player footsteps, picked items, or fresh truck dumps.
   */
  public wakeRadius(x: number, z: number, radius: number): void {
    const count = this.particles.length;
    if (count === 0) return;

    if (this.gridDirty) {
      this.rebuildSpatialGrids();
    }

    const rSq = radius * radius;
    const cellSize = Math.max(0.4, this.tuning.spatialGridCellSize);
    const invCell = 1 / cellSize;
    const minCx = Math.floor((x - radius) * invCell);
    const maxCx = Math.floor((x + radius) * invCell);
    const minCz = Math.floor((z - radius) * invCell);
    const maxCz = Math.floor((z + radius) * invCell);

    for (let cx = minCx; cx <= maxCx; cx++) {
      for (let cz = minCz; cz <= maxCz; cz++) {
        let idx = this.grid2DHead[hash2D(cx, cz)];
        while (idx !== -1) {
          const p = this.particles[idx];
          const dx = p.x - x;
          const dz = p.z - z;
          if (dx * dx + dz * dz <= rSq) {
            p.asleep = false;
            p.sleepTimer = 0;
          }
          idx = this.grid2DNext[idx];
        }
      }
    }
  }

  /**
   * Steps all awake Verlet point particles with local 3x3x3 cell sphere-overlap separation
   * and analytical SDF constraints. Settled particles consume 0 CPU.
   * Zero per-frame heap allocations!
   */
  public step(dt: number): void {
    const count = this.particles.length;
    if (count === 0) return;

    // Fast early-out if all particles are asleep (0 CPU idle!)
    let hasAwake = false;
    for (let i = 0; i < count; i++) {
      if (!this.particles[i].asleep) {
        hasAwake = true;
        break;
      }
    }
    if (!hasAwake) {
      if (this.gridDirty) {
        this.rebuildSpatialGrids();
      }
      return;
    }

    const clampedDt = Math.min(0.04, Math.max(0.001, dt));
    const substeps = Math.max(1, Math.round(this.tuning.verletSubsteps));
    const subDt = clampedDt / substeps;
    const gravityTerm = GRAVITY * subDt * subDt;
    const invCell = 1 / Math.max(0.4, this.tuning.spatialGridCellSize);
    const sleepThreshold = this.tuning.sleepVelocityThreshold;
    const invSubDt = 1 / subDt;

    for (let s = 0; s < substeps; s++) {
      // 1. Verlet integration for awake particles only
      for (let i = 0; i < count; i++) {
        const p = this.particles[i];
        if (p.asleep) continue;

        const vx = (p.x - p.prevX) * 0.96;
        const vy = (p.y - p.prevY) * 0.975;
        const vz = (p.z - p.prevZ) * 0.96;

        p.prevX = p.x;
        p.prevY = p.y;
        p.prevZ = p.z;

        p.x += vx;
        p.y += vy + gravityTerm;
        p.z += vz;

        this.constrainToEnvironmentSDF(p);
      }

      // 2. Rebuild 3D/2D spatial hash grids (flat typed arrays, zero allocation)
      this.rebuildSpatialGrids();

      // 3. Local 3x3x3 cell neighbor sphere-overlap separation for awake particles
      for (let i = 0; i < count; i++) {
        const p = this.particles[i];
        if (p.asleep) continue;

        const cx = Math.floor(p.x * invCell);
        const cy = Math.floor(p.y * invCell);
        const cz = Math.floor(p.z * invCell);

        for (let ox = -1; ox <= 1; ox++) {
          for (let oy = -1; oy <= 1; oy++) {
            for (let oz = -1; oz <= 1; oz++) {
              let j = this.grid3DHead[hash3D(cx + ox, cy + oy, cz + oz)];
              while (j !== -1) {
                if (j !== i) {
                  const q = this.particles[j];
                  const dx = p.x - q.x;
                  const dy = p.y - q.y;
                  const dz = p.z - q.z;
                  const minDist = (p.radius + q.radius) * 0.95;
                  const distSq = dx * dx + dy * dy + dz * dz;

                  if (distSq < minDist * minDist) {
                    let nx: number;
                    let ny: number;
                    let nz: number;
                    let overlap: number;

                    if (distSq > 0.00001) {
                      const dist = Math.sqrt(distSq);
                      const invDist = 1 / dist;
                      nx = dx * invDist;
                      ny = dy * invDist;
                      nz = dz * invDist;
                      overlap = minDist - dist;
                    } else {
                      // Deterministic tiny break-apart when two particles coincide
                      nx = ((i & 1) === 0 ? 1 : -1) * 0.45;
                      ny = 0.78;
                      nz = ((j & 1) === 0 ? 1 : -1) * 0.45;
                      overlap = minDist * 0.5;
                    }

                    const corr = overlap * 0.65;
                    if (q.asleep) {
                      // Push awake particle off sleeping support; wake neighbor only on strong impact
                      p.x += nx * corr;
                      p.y += ny * corr;
                      p.z += nz * corr;
                      // Damp horizontal slip when resting on another particle
                      p.prevX = p.x - (p.x - p.prevX) * 0.85;
                      p.prevZ = p.z - (p.z - p.prevZ) * 0.85;

                      if (overlap > 0.14) {
                        q.asleep = false;
                        q.sleepTimer = 0;
                      }
                    } else if (i < j) {
                      // Split correction symmetrically between two awake particles
                      const half = corr * 0.5;
                      p.x += nx * half;
                      p.y += ny * half;
                      p.z += nz * half;
                      q.x -= nx * half;
                      q.y -= ny * half;
                      q.z -= nz * half;
                    }
                  }
                }
                j = this.grid3DNext[j];
              }
            }
          }
        }

        this.constrainToEnvironmentSDF(p);
      }
    }

    // 4. Update sleep timers after substeps
    for (let i = 0; i < count; i++) {
      const p = this.particles[i];
      if (p.asleep) continue;

      const vx = (p.x - p.prevX) * invSubDt;
      const vy = (p.y - p.prevY) * invSubDt;
      const vz = (p.z - p.prevZ) * invSubDt;
      const speedSq = vx * vx + vy * vy + vz * vz;

      if (speedSq < sleepThreshold * sleepThreshold) {
        p.sleepTimer += clampedDt;
        if (p.sleepTimer >= SLEEP_DELAY_SEC) {
          p.asleep = true;
          p.prevX = p.x;
          p.prevY = p.y;
          p.prevZ = p.z;
        }
      } else {
        p.sleepTimer = 0;
      }
    }

    // Final grid refresh so getSurfaceAt() reflects post-step positions
    this.rebuildSpatialGrids();
  }

  /**
   * Queries the local spatial hash grid column at (x, z) to compute walkable pile height,
   * local pile depth, and whether any Sharp particle sits in that column.
   * Pass an optional preallocated `out` object for zero per-frame allocations!
   */
  public getSurfaceAt(x: number, z: number, out?: PileSurfaceSample): PileSurfaceSample {
    const result: PileSurfaceSample = out ?? { surfaceY: 0, depth: 0, hasSharp: false };
    result.surfaceY = 0;
    result.depth = 0;
    result.hasSharp = false;

    if (this.particles.length === 0) {
      return result;
    }
    if (this.gridDirty) {
      this.rebuildSpatialGrids();
    }

    const invCell = 1 / Math.max(0.4, this.tuning.spatialGridCellSize);
    const cx = Math.floor(x * invCell);
    const cz = Math.floor(z * invCell);

    const supportRadius = 1.05;
    const supportRadiusSq = supportRadius * supportRadius;
    const sharpRadiusSq = 0.92 * 0.92;

    let maxSurfaceY = 0;
    let hasSharp = false;

    for (let ox = -1; ox <= 1; ox++) {
      for (let oz = -1; oz <= 1; oz++) {
        let idx = this.grid2DHead[hash2D(cx + ox, cz + oz)];
        while (idx !== -1) {
          const p = this.particles[idx];
          const dx = p.x - x;
          const dz = p.z - z;
          const distSq = dx * dx + dz * dz;

          if (distSq < supportRadiusSq) {
            const dist = Math.sqrt(distSq);
            const falloff = 1 - dist / supportRadius;
            // Smooth dome weighting so climbing across individual particles feels grounded
            const smoothWeight = falloff * falloff * (3 - 2 * falloff);
            const candidateY = (p.y + p.radius * 0.85) * (0.35 + 0.65 * smoothWeight);
            if (candidateY > maxSurfaceY) {
              maxSurfaceY = candidateY;
            }
            if (p.isSharp && distSq <= sharpRadiusSq) {
              hasSharp = true;
            }
          }

          idx = this.grid2DNext[idx];
        }
      }
    }

    result.surfaceY = maxSurfaceY;
    result.depth = maxSurfaceY;
    result.hasSharp = hasSharp;
    return result;
  }

  public getParticle(uid: string): PileParticle | undefined {
    return this.particleByUid.get(uid);
  }

  public getParticlePosition(uid: string): { x: number; y: number; z: number } | null {
    const p = this.particleByUid.get(uid);
    if (!p) return null;
    return { x: p.x, y: p.y, z: p.z };
  }

  public getParticles(): readonly PileParticle[] {
    return this.particles;
  }

  public getAwakeCount(): number {
    let awake = 0;
    for (let i = 0; i < this.particles.length; i++) {
      if (!this.particles[i].asleep) awake++;
    }
    return awake;
  }
}
