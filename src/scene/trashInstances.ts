import * as THREE from 'three';
import { PHASE1_ACTIVE_WASTE } from '../sim/config/wasteCatalog';
import type { PhysicalPileStore } from '../sim/pileStore';
import type { ProceduralTextureSet } from './textures';

/** Initial capacity per waste type (10 types × 2,048 = 20,480 immediate capacity; doubles dynamically with ZERO cap). */
const INITIAL_CAPACITY_PER_TYPE = 2048;

// Preallocated scratch objects for zero-allocation syncFromPileStore()
const _pos = new THREE.Vector3();
const _quat = new THREE.Quaternion();
const _scale = new THREE.Vector3();
const _euler = new THREE.Euler();
const _baseMat = new THREE.Matrix4();
const _localMat = new THREE.Matrix4();
const _finalMat = new THREE.Matrix4();

interface PartSpec {
  geometry: THREE.BufferGeometry;
  material: THREE.Material;
  localMatrix: THREE.Matrix4;
}

interface PoolPart {
  mesh: THREE.InstancedMesh;
  geometry: THREE.BufferGeometry;
  material: THREE.Material;
  localMatrix: THREE.Matrix4;
  partIndex: number;
}

interface TrashPool {
  itemId: string;
  typeIdx: number;
  parts: PoolPart[];
  instanceUids: string[];
  capacity: number;
  activeCount: number;
  glints: boolean;
}

function makeLocalMatrix(
  px: number,
  py: number,
  pz: number,
  rx = 0,
  ry = 0,
  rz = 0,
  sx = 1,
  sy = 1,
  sz = 1,
): THREE.Matrix4 {
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz));
  m.compose(new THREE.Vector3(px, py, pz), q, new THREE.Vector3(sx, sy, sz));
  return m;
}

function buildPartsForWaste(
  itemId: string,
  colorHex: string,
  accentHex: string,
  textures: ProceduralTextureSet,
): { parts: PartSpec[]; glints: boolean } {
  switch (itemId) {
    case 'plastic_pet_clear': {
      const bodyGeo = new THREE.CylinderGeometry(0.16, 0.17, 0.56, 10);
      const bodyMat = new THREE.MeshStandardMaterial({
        color: colorHex,
        roughness: 0.18,
        metalness: 0.05,
        transparent: true,
        opacity: 0.84,
      });
      const capGeo = new THREE.CylinderGeometry(0.08, 0.09, 0.12, 8);
      const capMat = new THREE.MeshStandardMaterial({
        color: accentHex,
        roughness: 0.35,
      });
      return {
        parts: [
          { geometry: bodyGeo, material: bodyMat, localMatrix: makeLocalMatrix(0, 0.28, 0) },
          { geometry: capGeo, material: capMat, localMatrix: makeLocalMatrix(0, 0.6, 0) },
        ],
        glints: false,
      };
    }

    case 'plastic_pet_dirty': {
      const bodyGeo = new THREE.CylinderGeometry(0.17, 0.18, 0.54, 10);
      const bodyMat = new THREE.MeshStandardMaterial({
        color: colorHex,
        roughness: 0.55,
        metalness: 0.05,
      });
      const labelGeo = new THREE.CylinderGeometry(0.185, 0.185, 0.2, 10);
      const labelMat = new THREE.MeshStandardMaterial({
        color: accentHex,
        roughness: 0.6,
      });
      return {
        parts: [
          {
            geometry: bodyGeo,
            material: bodyMat,
            localMatrix: makeLocalMatrix(0, 0.27, 0, 0.12, 0, 0.2),
          },
          {
            geometry: labelGeo,
            material: labelMat,
            localMatrix: makeLocalMatrix(0, 0.28, 0, 0.12, 0, 0.2),
          },
        ],
        glints: false,
      };
    }

    case 'paper_cardboard': {
      const boxGeo = new THREE.BoxGeometry(0.68, 0.32, 0.52);
      const boxMat = new THREE.MeshStandardMaterial({
        color: '#ffffff',
        map: textures.cardboardAlbedo,
        roughness: 0.9,
      });
      return {
        parts: [
          {
            geometry: boxGeo,
            material: boxMat,
            localMatrix: makeLocalMatrix(0, 0.17, 0, 0, 0.1, 0.05),
          },
        ],
        glints: false,
      };
    }

    case 'organic_veg': {
      const clumpGeo = new THREE.DodecahedronGeometry(0.28, 0);
      const clumpMat = new THREE.MeshStandardMaterial({
        color: colorHex,
        roughness: 0.78,
      });
      const leafGeo = new THREE.ConeGeometry(0.18, 0.36, 6);
      const leafMat = new THREE.MeshStandardMaterial({
        color: accentHex,
        roughness: 0.65,
      });
      return {
        parts: [
          {
            geometry: clumpGeo,
            material: clumpMat,
            localMatrix: makeLocalMatrix(0, 0.22, 0, 0.2, 0, 0.1, 1.15, 0.8, 1.05),
          },
          {
            geometry: leafGeo,
            material: leafMat,
            localMatrix: makeLocalMatrix(0.12, 0.34, 0.04, 0.3, 0.5, -0.5),
          },
        ],
        glints: false,
      };
    }

    case 'organic_bone': {
      const shaftGeo = new THREE.CylinderGeometry(0.08, 0.09, 0.58, 7);
      const boneMat = new THREE.MeshStandardMaterial({
        color: colorHex,
        roughness: 0.62,
      });
      const knobGeo = new THREE.DodecahedronGeometry(0.15, 0);
      const knobMat = new THREE.MeshStandardMaterial({
        color: accentHex,
        roughness: 0.68,
      });
      return {
        parts: [
          {
            geometry: shaftGeo,
            material: boneMat,
            localMatrix: makeLocalMatrix(0, 0.14, 0, 0, 0, Math.PI / 2 - 0.15),
          },
          {
            geometry: knobGeo,
            material: knobMat,
            localMatrix: makeLocalMatrix(0.28, 0.17, 0, 0, 0, 0),
          },
        ],
        glints: false,
      };
    }

    case 'plastic_sachet': {
      const pillowGeo = new THREE.BoxGeometry(0.46, 0.12, 0.38);
      const pillowMat = new THREE.MeshStandardMaterial({
        color: colorHex,
        roughness: 0.25,
        metalness: 0.35,
      });
      const stripeGeo = new THREE.BoxGeometry(0.48, 0.13, 0.1);
      const stripeMat = new THREE.MeshStandardMaterial({
        color: accentHex,
        roughness: 0.25,
        metalness: 0.45,
      });
      return {
        parts: [
          {
            geometry: pillowGeo,
            material: pillowMat,
            localMatrix: makeLocalMatrix(0, 0.1, 0, 0.15, 0.2, -0.18),
          },
          {
            geometry: stripeGeo,
            material: stripeMat,
            localMatrix: makeLocalMatrix(0, 0.105, 0, 0.15, 0.2, -0.18),
          },
        ],
        glints: true,
      };
    }

    case 'textile_clothes': {
      const foldGeo = new THREE.BoxGeometry(0.56, 0.18, 0.48);
      const foldMat = new THREE.MeshStandardMaterial({
        color: colorHex,
        roughness: 0.92,
      });
      const collarGeo = new THREE.BoxGeometry(0.32, 0.1, 0.22);
      const collarMat = new THREE.MeshStandardMaterial({
        color: accentHex,
        roughness: 0.88,
      });
      return {
        parts: [
          {
            geometry: foldGeo,
            material: foldMat,
            localMatrix: makeLocalMatrix(0, 0.12, 0, 0.04, 0, 0.06),
          },
          {
            geometry: collarGeo,
            material: collarMat,
            localMatrix: makeLocalMatrix(0.04, 0.22, -0.06, 0, 0.15, 0),
          },
        ],
        glints: false,
      };
    }

    case 'metal_aluminum': {
      const canGeo = new THREE.CylinderGeometry(0.15, 0.15, 0.42, 10);
      const canMat = new THREE.MeshStandardMaterial({
        color: colorHex,
        roughness: 0.26,
        metalness: 0.78,
      });
      const rimGeo = new THREE.CylinderGeometry(0.145, 0.155, 0.07, 10);
      const rimMat = new THREE.MeshStandardMaterial({
        color: accentHex,
        roughness: 0.2,
        metalness: 0.9,
      });
      return {
        parts: [
          {
            geometry: canGeo,
            material: canMat,
            localMatrix: makeLocalMatrix(0, 0.21, 0, 0.1, 0, 0.15),
          },
          {
            geometry: rimGeo,
            material: rimMat,
            localMatrix: makeLocalMatrix(-0.03, 0.42, 0.02, 0.1, 0, 0.15),
          },
        ],
        glints: true,
      };
    }

    case 'metal_iron': {
      const barGeo = new THREE.BoxGeometry(0.68, 0.14, 0.18);
      const barMat = new THREE.MeshStandardMaterial({
        color: colorHex,
        roughness: 0.75,
        metalness: 0.6,
      });
      const spikeGeo = new THREE.ConeGeometry(0.1, 0.46, 5);
      const spikeMat = new THREE.MeshStandardMaterial({
        color: accentHex,
        roughness: 0.45,
        metalness: 0.82,
      });
      return {
        parts: [
          {
            geometry: barGeo,
            material: barMat,
            localMatrix: makeLocalMatrix(0, 0.12, 0, 0.08, 0.25, 0.12),
          },
          {
            geometry: spikeGeo,
            material: spikeMat,
            localMatrix: makeLocalMatrix(0.08, 0.24, 0.05, 0.55, 0.2, -0.65),
          },
        ],
        glints: false,
      };
    }

    case 'glass_shards':
    default: {
      const shardGeo = new THREE.ConeGeometry(0.22, 0.52, 4);
      const shardMat = new THREE.MeshStandardMaterial({
        color: colorHex,
        roughness: 0.1,
        metalness: 0.2,
        transparent: true,
        opacity: 0.86,
        emissive: '#0891b2',
        emissiveIntensity: 0.22,
      });
      const shard2Geo = new THREE.OctahedronGeometry(0.18, 0);
      const shard2Mat = new THREE.MeshStandardMaterial({
        color: accentHex,
        roughness: 0.08,
        metalness: 0.35,
        emissive: '#67e8f9',
        emissiveIntensity: 0.25,
      });
      return {
        parts: [
          {
            geometry: shardGeo,
            material: shardMat,
            localMatrix: makeLocalMatrix(0, 0.22, 0, 0.25, 0.2, -0.35),
          },
          {
            geometry: shard2Geo,
            material: shard2Mat,
            localMatrix: makeLocalMatrix(-0.16, 0.14, 0.12, 0.4, 0.6, 0.2, 1.2, 0.5, 0.8),
          },
        ],
        glints: true,
      };
    }
  }
}

/**
 * Dynamic, uncapped GPU InstancedMesh renderer for PhysicalPileStore.
 * Starts at 2,048 instances per waste type (20,480 total) and doubles automatically
 * with zero hard cap, using dirtyTypeMask for 0ms CPU / 0-byte GPU idle frames.
 */
export class TrashInstanceManager {
  public readonly group = new THREE.Group();
  private readonly poolsByIndex: TrashPool[] = [];
  private readonly raycastTargets: THREE.InstancedMesh[] = [];
  private readonly meshToPool = new Map<THREE.InstancedMesh, TrashPool>();
  private readonly geometries: THREE.BufferGeometry[] = [];
  private readonly materials: THREE.Material[] = [];

  // Preallocated scratch counters per waste type (zero per-frame heap allocations)
  private readonly dirtyTypeCounts: Int32Array;

  // Selection highlight beacon for the currently selected [F] scroll list item
  private readonly highlightGroup = new THREE.Group();
  private readonly highlightRing: THREE.Mesh;
  private readonly highlightArrow: THREE.Mesh;
  private highlightedUid: string | null = null;

  constructor(textures: ProceduralTextureSet) {
    this.group.name = 'TrashInstanceManager';
    this.dirtyTypeCounts = new Int32Array(Math.max(16, PHASE1_ACTIVE_WASTE.length));

    // Crisp glowing ground ring + bobbing pointer arrow for [F] target selection
    const hlRingGeo = new THREE.RingGeometry(0.42, 0.58, 24);
    hlRingGeo.rotateX(-Math.PI / 2);
    const hlRingMat = new THREE.MeshBasicMaterial({
      color: '#fde047',
      transparent: true,
      opacity: 0.92,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    this.geometries.push(hlRingGeo);
    this.materials.push(hlRingMat);
    this.highlightRing = new THREE.Mesh(hlRingGeo, hlRingMat);
    this.highlightRing.position.y = 0.04;
    this.highlightGroup.add(this.highlightRing);

    const hlArrowGeo = new THREE.ConeGeometry(0.22, 0.42, 4);
    hlArrowGeo.rotateX(Math.PI); // Point downward toward the trash item
    const hlArrowMat = new THREE.MeshStandardMaterial({
      color: '#facc15',
      emissive: '#f59e0b',
      emissiveIntensity: 0.85,
      roughness: 0.25,
    });
    this.geometries.push(hlArrowGeo);
    this.materials.push(hlArrowMat);
    this.highlightArrow = new THREE.Mesh(hlArrowGeo, hlArrowMat);
    this.highlightArrow.position.y = 1.05;
    this.highlightGroup.add(this.highlightArrow);

    this.highlightGroup.visible = false;
    this.group.add(this.highlightGroup);

    for (let typeIdx = 0; typeIdx < PHASE1_ACTIVE_WASTE.length; typeIdx++) {
      const waste = PHASE1_ACTIVE_WASTE[typeIdx];
      const built = buildPartsForWaste(waste.id, waste.colorHex, waste.accentHex, textures);
      const pool: TrashPool = {
        itemId: waste.id,
        typeIdx,
        parts: [],
        instanceUids: new Array<string>(INITIAL_CAPACITY_PER_TYPE).fill(''),
        capacity: INITIAL_CAPACITY_PER_TYPE,
        activeCount: 0,
        glints: built.glints,
      };

      for (let p = 0; p < built.parts.length; p++) {
        const spec = built.parts[p];
        this.geometries.push(spec.geometry);
        this.materials.push(spec.material);

        const inst = this.createInstancedPartMesh(
          waste.id,
          p,
          spec.geometry,
          spec.material,
          INITIAL_CAPACITY_PER_TYPE,
        );
        this.group.add(inst);
        pool.parts.push({
          mesh: inst,
          geometry: spec.geometry,
          material: spec.material,
          localMatrix: spec.localMatrix,
          partIndex: p,
        });

        // Only primary part needs raycasting for snappy picking
        if (p === 0) {
          this.raycastTargets.push(inst);
          this.meshToPool.set(inst, pool);
        }
      }

      this.poolsByIndex.push(pool);
    }
  }

  private createInstancedPartMesh(
    itemId: string,
    partIndex: number,
    geometry: THREE.BufferGeometry,
    material: THREE.Material,
    capacity: number,
  ): THREE.InstancedMesh {
    const inst = new THREE.InstancedMesh(geometry, material, capacity);
    inst.count = 0;
    inst.castShadow = partIndex === 0; // Primary silhouette casts shadow; accent skips shadow pass
    inst.receiveShadow = true;
    inst.frustumCulled = false; // Dynamic world-spanning pile
    inst.name = `trash_${itemId}_p${partIndex}`;
    return inst;
  }

  /**
   * Dynamically doubles a waste type's InstancedMesh capacity whenever live count exceeds it.
   * Cleanly disposes the replaced InstancedMesh instanceMatrix buffer to prevent GPU leaks.
   */
  private growPool(pool: TrashPool, needed: number): void {
    let nextCap = pool.capacity * 2;
    while (nextCap < needed) {
      nextCap *= 2;
    }

    for (let p = 0; p < pool.parts.length; p++) {
      const part = pool.parts[p];
      const oldMesh = part.mesh;

      this.group.remove(oldMesh);
      if (part.partIndex === 0) {
        this.meshToPool.delete(oldMesh);
        const targetIdx = this.raycastTargets.indexOf(oldMesh);
        if (targetIdx !== -1) {
          this.raycastTargets.splice(targetIdx, 1);
        }
      }
      // Frees the old instanceMatrix GPU buffer without disposing shared geometry/material
      oldMesh.dispose();

      const nextMesh = this.createInstancedPartMesh(
        pool.itemId,
        part.partIndex,
        part.geometry,
        part.material,
        nextCap,
      );
      this.group.add(nextMesh);
      part.mesh = nextMesh;

      if (part.partIndex === 0) {
        this.raycastTargets.push(nextMesh);
        this.meshToPool.set(nextMesh, pool);
      }
    }

    const oldLen = pool.instanceUids.length;
    pool.instanceUids.length = nextCap;
    for (let i = oldLen; i < nextCap; i++) {
      pool.instanceUids[i] = '';
    }
    pool.capacity = nextCap;
  }

  /** Sets the UID of the item currently highlighted in the player's [F] scroll list. */
  public setHighlightedUid(uid: string | null): void {
    this.highlightedUid = uid;
    if (!uid) {
      this.highlightGroup.visible = false;
    }
  }

  /**
   * Synchronizes GPU InstancedMesh buffers directly from PhysicalPileStore's Structure-of-Arrays.
   * - If `pile.dirtyTypeMask === 0`, skips ALL matrix rebuilds & GPU uploads (0ms CPU, 0 bytes GPU!).
   * - For dirty types only, dynamically grows buffers if needed and uploads updated matrices.
   * - Zero per-frame heap allocations during steady-state updates!
   */
  public syncFromPileStore(pile: PhysicalPileStore, timeSec: number): void {
    const dirtyMask = pile.dirtyTypeMask;
    const poolCount = this.poolsByIndex.length;

    if (dirtyMask !== 0) {
      const totalSlots = pile.count;
      const aliveArr = pile.alive;
      const typeArr = pile.typeIdx;
      const xArr = pile.x;
      const yArr = pile.y;
      const zArr = pile.z;
      const rotYArr = pile.rotY;
      const scaleArr = pile.scale;
      const radiusArr = pile.radius;
      const uidList = pile.uidList;

      // Pass 1: Count alive instances per dirty type to grow any overflowing InstancedMesh once
      this.dirtyTypeCounts.fill(0);
      for (let i = 0; i < totalSlots; i++) {
        if (aliveArr[i] === 0) continue;
        const t = typeArr[i];
        if (t < poolCount && (dirtyMask & (1 << t)) !== 0) {
          this.dirtyTypeCounts[t]++;
        }
      }

      for (let t = 0; t < poolCount; t++) {
        if ((dirtyMask & (1 << t)) === 0) continue;
        const pool = this.poolsByIndex[t];
        const needed = this.dirtyTypeCounts[t];
        if (needed > pool.capacity) {
          this.growPool(pool, needed);
        }
        pool.activeCount = 0;
      }

      // Pass 2: Write transforms for dirty waste types directly into GPU matrix buffers
      for (let i = 0; i < totalSlots; i++) {
        if (aliveArr[i] === 0) continue;
        const t = typeArr[i];
        if (t >= poolCount || (dirtyMask & (1 << t)) === 0) continue;

        const pool = this.poolsByIndex[t];
        const idx = pool.activeCount;
        pool.activeCount = idx + 1;
        pool.instanceUids[idx] = uidList[i] ?? '';

        const px = xArr[i];
        const pz = zArr[i];
        const baseY = Math.max(0.02, yArr[i] - radiusArr[i] * 0.55);
        const s = scaleArr[i] || 1;

        _pos.set(px, baseY, pz);
        _euler.set(0, rotYArr[i], 0);
        _quat.setFromEuler(_euler);
        _scale.set(s, s, s);
        _baseMat.compose(_pos, _quat, _scale);

        const parts = pool.parts;
        for (let p = 0; p < parts.length; p++) {
          const part = parts[p];
          _localMat.copy(part.localMatrix);
          _finalMat.multiplyMatrices(_baseMat, _localMat);
          part.mesh.setMatrixAt(idx, _finalMat);
        }
      }

      // Commit counts & dirty flags only for types that changed
      for (let t = 0; t < poolCount; t++) {
        if ((dirtyMask & (1 << t)) === 0) continue;
        const pool = this.poolsByIndex[t];
        const parts = pool.parts;
        for (let p = 0; p < parts.length; p++) {
          const mesh = parts[p].mesh;
          mesh.count = pool.activeCount;
          mesh.instanceMatrix.needsUpdate = true;
        }
      }

      pile.clearDirtyMask();
    }

    // Update [F] selection highlight beacon from live pile position even when pile is asleep
    if (this.highlightedUid) {
      const hlPos = pile.getParticlePosition(this.highlightedUid);
      if (hlPos) {
        this.highlightGroup.visible = true;
        this.highlightGroup.position.set(hlPos.x, Math.max(0.02, hlPos.y), hlPos.z);
        const pulse = 0.94 + Math.sin(timeSec * 6.5) * 0.12;
        this.highlightRing.scale.set(pulse, pulse, pulse);
        this.highlightArrow.position.y = 1.02 + Math.sin(timeSec * 5.2) * 0.16;
        this.highlightArrow.rotation.y = timeSec * 2.4;
      } else {
        this.highlightGroup.visible = false;
      }
    } else {
      this.highlightGroup.visible = false;
    }
  }

  /**
   * Raycasts against all active trash instances and returns the clicked node's uid (or null).
   */
  public raycastTrash(raycaster: THREE.Raycaster): string | null {
    const hits = raycaster.intersectObjects(this.raycastTargets, false);
    for (let i = 0; i < hits.length; i++) {
      const hit = hits[i];
      if (hit.instanceId === undefined) continue;
      const inst = hit.object as THREE.InstancedMesh;
      const pool = this.meshToPool.get(inst);
      if (pool && hit.instanceId < pool.activeCount) {
        return pool.instanceUids[hit.instanceId] || null;
      }
    }
    return null;
  }

  public dispose(): void {
    for (let t = 0; t < this.poolsByIndex.length; t++) {
      const parts = this.poolsByIndex[t].parts;
      for (let p = 0; p < parts.length; p++) {
        parts[p].mesh.dispose();
      }
    }
    for (const g of this.geometries) {
      g.dispose();
    }
    for (const m of this.materials) {
      m.dispose();
    }
  }
}
