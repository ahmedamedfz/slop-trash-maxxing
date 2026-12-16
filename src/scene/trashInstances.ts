import * as THREE from 'three';
import { PHASE1_ACTIVE_WASTE } from '../sim/config/wasteCatalog';
import type { WorldTrashNode } from '../sim/types';
import type { PilePhysicsEngine } from './pilePhysics';
import type { ProceduralTextureSet } from './textures';

const MAX_INSTANCES_PER_TYPE = 64;

// Preallocated scratch objects for zero-allocation syncTrash()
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

interface TrashPool {
  itemId: string;
  parts: Array<{
    mesh: THREE.InstancedMesh;
    localMatrix: THREE.Matrix4;
  }>;
  instanceUids: string[];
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
          { geometry: bodyGeo, material: bodyMat, localMatrix: makeLocalMatrix(0, 0.27, 0, 0.12, 0, 0.2) },
          { geometry: labelGeo, material: labelMat, localMatrix: makeLocalMatrix(0, 0.28, 0, 0.12, 0, 0.2) },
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
          { geometry: boxGeo, material: boxMat, localMatrix: makeLocalMatrix(0, 0.17, 0, 0, 0.1, 0.05) },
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
          { geometry: clumpGeo, material: clumpMat, localMatrix: makeLocalMatrix(0, 0.22, 0, 0.2, 0, 0.1, 1.15, 0.8, 1.05) },
          { geometry: leafGeo, material: leafMat, localMatrix: makeLocalMatrix(0.12, 0.34, 0.04, 0.3, 0.5, -0.5) },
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
          { geometry: shaftGeo, material: boneMat, localMatrix: makeLocalMatrix(0, 0.14, 0, 0, 0, Math.PI / 2 - 0.15) },
          { geometry: knobGeo, material: knobMat, localMatrix: makeLocalMatrix(0.28, 0.17, 0, 0, 0, 0) },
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
          { geometry: pillowGeo, material: pillowMat, localMatrix: makeLocalMatrix(0, 0.1, 0, 0.15, 0.2, -0.18) },
          { geometry: stripeGeo, material: stripeMat, localMatrix: makeLocalMatrix(0, 0.105, 0, 0.15, 0.2, -0.18) },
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
          { geometry: foldGeo, material: foldMat, localMatrix: makeLocalMatrix(0, 0.12, 0, 0.04, 0, 0.06) },
          { geometry: collarGeo, material: collarMat, localMatrix: makeLocalMatrix(0.04, 0.22, -0.06, 0, 0.15, 0) },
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
          { geometry: canGeo, material: canMat, localMatrix: makeLocalMatrix(0, 0.21, 0, 0.1, 0, 0.15) },
          { geometry: rimGeo, material: rimMat, localMatrix: makeLocalMatrix(-0.03, 0.42, 0.02, 0.1, 0, 0.15) },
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
          { geometry: barGeo, material: barMat, localMatrix: makeLocalMatrix(0, 0.12, 0, 0.08, 0.25, 0.12) },
          { geometry: spikeGeo, material: spikeMat, localMatrix: makeLocalMatrix(0.08, 0.24, 0.05, 0.55, 0.2, -0.65) },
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
          { geometry: shardGeo, material: shardMat, localMatrix: makeLocalMatrix(0, 0.22, 0, 0.25, 0.2, -0.35) },
          { geometry: shard2Geo, material: shard2Mat, localMatrix: makeLocalMatrix(-0.16, 0.14, 0.12, 0.4, 0.6, 0.2, 1.2, 0.5, 0.8) },
        ],
        glints: true,
      };
    }
  }
}

export class TrashInstanceManager {
  public readonly group = new THREE.Group();
  private readonly pools = new Map<string, TrashPool>();
  private readonly raycastTargets: THREE.InstancedMesh[] = [];
  private readonly meshToPool = new Map<THREE.InstancedMesh, TrashPool>();
  private readonly geometries: THREE.BufferGeometry[] = [];
  private readonly materials: THREE.Material[] = [];

  // Selection highlight beacon for the currently selected [F] scroll list item
  private readonly highlightGroup = new THREE.Group();
  private readonly highlightRing: THREE.Mesh;
  private readonly highlightArrow: THREE.Mesh;
  private highlightedUid: string | null = null;

  constructor(textures: ProceduralTextureSet) {
    this.group.name = 'TrashInstanceManager';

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

    for (const waste of PHASE1_ACTIVE_WASTE) {
      const built = buildPartsForWaste(waste.id, waste.colorHex, waste.accentHex, textures);
      const pool: TrashPool = {
        itemId: waste.id,
        parts: [],
        instanceUids: new Array<string>(MAX_INSTANCES_PER_TYPE).fill(''),
        activeCount: 0,
        glints: built.glints,
      };

      for (let p = 0; p < built.parts.length; p++) {
        const spec = built.parts[p];
        this.geometries.push(spec.geometry);
        this.materials.push(spec.material);

        const inst = new THREE.InstancedMesh(spec.geometry, spec.material, MAX_INSTANCES_PER_TYPE);
        inst.count = 0;
        inst.castShadow = p === 0; // Primary silhouette casts shadow; accent skips shadow pass
        inst.receiveShadow = true;
        inst.frustumCulled = false; // Bounding sphere updated via dynamic instances
        inst.name = `trash_${waste.id}_p${p}`;

        this.group.add(inst);
        pool.parts.push({ mesh: inst, localMatrix: spec.localMatrix });

        // Only primary part needs raycasting for snappy picking
        if (p === 0) {
          this.raycastTargets.push(inst);
          this.meshToPool.set(inst, pool);
        }
      }

      this.pools.set(waste.id, pool);
    }
  }

  /** Sets the UID of the item currently highlighted in the player's [F] scroll list. */
  public setHighlightedUid(uid: string | null): void {
    this.highlightedUid = uid;
    if (!uid) {
      this.highlightGroup.visible = false;
    }
  }

  /**
   * Synchronizes all visible WorldTrashNodes into GPU InstancedMesh buffers
   * using live Verlet particle positions from PilePhysicsEngine.
   * Zero per-frame heap allocations!
   */
  public syncTrash(
    nodes: readonly WorldTrashNode[],
    timeSec: number,
    physics?: PilePhysicsEngine,
  ): void {
    // Reset counts
    this.pools.forEach((pool) => {
      pool.activeCount = 0;
    });

    let foundHighlighted = false;

    for (let i = 0; i < nodes.length; i++) {
      const node = nodes[i];
      const pool = this.pools.get(node.itemId);
      if (!pool || pool.activeCount >= MAX_INSTANCES_PER_TYPE) {
        continue;
      }

      const idx = pool.activeCount;
      pool.instanceUids[idx] = node.uid;
      pool.activeCount = idx + 1;

      const particle = physics?.getParticle(node.uid);
      const px = particle ? particle.x : node.x;
      const pz = particle ? particle.z : node.z;
      const baseY = particle
        ? Math.max(0.02, particle.y - particle.radius * 0.55)
        : Math.max(0.02, node.y ?? 0.06);
      const bob = pool.glints ? Math.sin(timeSec * 3.0 + px * 1.7 + pz) * 0.025 : 0;
      const itemY = baseY + bob;

      _pos.set(px, itemY, pz);
      _euler.set(0, node.rotY, 0);
      _quat.setFromEuler(_euler);
      const s = node.scale || 1;
      _scale.set(s, s, s);
      _baseMat.compose(_pos, _quat, _scale);

      for (let p = 0; p < pool.parts.length; p++) {
        const part = pool.parts[p];
        _localMat.copy(part.localMatrix);
        _finalMat.multiplyMatrices(_baseMat, _localMat);
        part.mesh.setMatrixAt(idx, _finalMat);
      }

      if (this.highlightedUid && node.uid === this.highlightedUid) {
        foundHighlighted = true;
        this.highlightGroup.visible = true;
        this.highlightGroup.position.set(px, baseY, pz);
        const pulse = 0.94 + Math.sin(timeSec * 6.5) * 0.12;
        this.highlightRing.scale.set(pulse, pulse, pulse);
        this.highlightArrow.position.y = 1.02 + Math.sin(timeSec * 5.2) * 0.16;
        this.highlightArrow.rotation.y = timeSec * 2.4;
      }
    }

    if (!foundHighlighted) {
      this.highlightGroup.visible = false;
    }

    // Commit counts & dirty flags
    this.pools.forEach((pool) => {
      for (let p = 0; p < pool.parts.length; p++) {
        const mesh = pool.parts[p].mesh;
        mesh.count = pool.activeCount;
        if (pool.activeCount > 0) {
          mesh.instanceMatrix.needsUpdate = true;
        }
      }
    });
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
    for (const g of this.geometries) {
      g.dispose();
    }
    for (const m of this.materials) {
      m.dispose();
    }
  }
}
