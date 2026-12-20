import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { PHASE1_ACTIVE_WASTE } from '../sim/config/wasteCatalog';
import type { PhysicalPileStore } from '../sim/pileStore';
import type { QualityPreset } from '../sim/types';
import type { ProceduralTextureSet } from './textures';

/** 4 distinct procedural silhouettes per waste type (10 types × 4 variants = 40 InstancedMeshes). */
const VARIANTS_PER_TYPE = 4;
/** Option B pool cap: 40 × 1,024 = 40,960 max slots (~2.62 MB VRAM, zero drops for 28m/38m shell). */
const MAX_INSTANCES_PER_POOL = 1024;
const MAX_EXTRA_INSTANCES = 2048;
const LEGACY_BESPOKE_IDS = new Set([
  'organic_veg',
  'organic_bone',
  'paper_cardboard',
  'textile_clothes',
  'plastic_pet_clear',
  'plastic_pet_dirty',
  'plastic_sachet',
  'metal_aluminum',
  'metal_iron',
  'glass_shards',
]);
const _tmpExtraCol = new THREE.Color();

// Preallocated scratch objects for zero-allocation syncFromPile()
const _quat = new THREE.Quaternion();
const _euler = new THREE.Euler();
const _tmpColor = new THREE.Color();

export interface CullingSettings {
  enableFrustumCulling: boolean;
  enableOcclusionCulling: boolean;
  enableDistanceCulling: boolean;
  enableBackfaceCulling: boolean;
  enableTickThrottling: boolean;
  distanceCullRadius: number;
  enableHlod: boolean;
  hlodDetailRadius: number;
  hlodProxyRadius: number;
}

const DEFAULT_CULLING_SETTINGS: CullingSettings = {
  enableFrustumCulling: true,
  enableOcclusionCulling: true,
  enableDistanceCulling: false,
  enableBackfaceCulling: true,
  enableTickThrottling: false,
  distanceCullRadius: 160,
  enableHlod: true,
  hlodDetailRadius: 200,
  hlodProxyRadius: 500,
};

interface ColoredPart {
  geo: THREE.BufferGeometry;
  color: string;
  px?: number;
  py?: number;
  pz?: number;
  rx?: number;
  ry?: number;
  rz?: number;
  sx?: number;
  sy?: number;
  sz?: number;
}

interface VariantPool {
  itemId: string;
  typeIdx: number;
  variantIdx: number;
  mesh: THREE.InstancedMesh;
  geometry: THREE.BufferGeometry;
  material: THREE.MeshStandardMaterial;
  instanceParticleIdx: Int32Array;
  capacity: number;
  activeCount: number;
  prevActiveCount: number;
}

/**
 * Merges indexed multi-part primitives with per-part vertex colors while PRESERVING triangle indices
 * (eliminates the ~3× vertex shader bloat of `toNonIndexed()`!).
 */
function buildColoredMergedGeo(parts: ColoredPart[]): THREE.BufferGeometry {
  const prepared: THREE.BufferGeometry[] = [];
  const mat = new THREE.Matrix4();
  const quat = new THREE.Quaternion();
  const euler = new THREE.Euler();
  const pos = new THREE.Vector3();
  const sc = new THREE.Vector3();

  for (let i = 0; i < parts.length; i++) {
    const p = parts[i];
    const g = p.geo;

    // Ensure every part is indexed so mergeGeometries keeps shared vertices
    if (!g.index) {
      const vCountRaw = g.getAttribute('position').count;
      const seq = vCountRaw < 65535 ? new Uint16Array(vCountRaw) : new Uint32Array(vCountRaw);
      for (let k = 0; k < vCountRaw; k++) seq[k] = k;
      g.setIndex(new THREE.BufferAttribute(seq, 1));
    }

    euler.set(p.rx ?? 0, p.ry ?? 0, p.rz ?? 0);
    quat.setFromEuler(euler);
    pos.set(p.px ?? 0, p.py ?? 0, p.pz ?? 0);
    sc.set(p.sx ?? 1, p.sy ?? 1, p.sz ?? 1);
    mat.compose(pos, quat, sc);
    g.applyMatrix4(mat);

    if (!g.getAttribute('normal')) {
      g.computeVertexNormals();
    }
    const vCount = g.getAttribute('position').count;
    if (!g.getAttribute('uv')) {
      g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(vCount * 2), 2));
    }

    _tmpColor.set(p.color);
    const colors = new Float32Array(vCount * 3);
    for (let v = 0; v < vCount; v++) {
      colors[v * 3] = _tmpColor.r;
      colors[v * 3 + 1] = _tmpColor.g;
      colors[v * 3 + 2] = _tmpColor.b;
    }
    g.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    prepared.push(g);
  }

  const merged = mergeGeometries(prepared, false);
  for (let i = 0; i < prepared.length; i++) {
    prepared[i].dispose();
  }
  if (!merged) {
    throw new Error('Failed to merge indexed procedural waste variant geometry');
  }
  return merged;
}

/**
 * Lean, indexed chunky volumetric procedural silhouettes (~24–38 avg tris/obj, ~3× fewer vertices
 * than previous non-indexed 60.9-tri meshes while preserving clear waste readability).
 */
function buildVariantsForWaste(
  itemId: string,
  colorHex: string,
  accentHex: string,
  textures: ProceduralTextureSet,
): { geometries: THREE.BufferGeometry[]; material: THREE.MeshStandardMaterial; isTranslucent: boolean } {
  switch (itemId) {
    case 'plastic_pet_clear': {
      const material = new THREE.MeshStandardMaterial({
        color: '#ffffff',
        vertexColors: true,
        roughness: 0.16,
        metalness: 0.06,
        transparent: true,
        opacity: 0.88,
        side: THREE.FrontSide,
      });
      return {
        material,
        isTranslucent: true,
        geometries: [
          buildColoredMergedGeo([
            { geo: new THREE.CylinderGeometry(0.105, 0.115, 0.32, 6), color: colorHex, py: -0.04 },
            { geo: new THREE.CylinderGeometry(0.055, 0.06, 0.08, 6), color: accentHex, py: 0.17 },
          ]),
          buildColoredMergedGeo([
            { geo: new THREE.CylinderGeometry(0.115, 0.12, 0.36, 6), color: colorHex, rx: Math.PI / 2, sx: 1.2, sy: 1, sz: 0.96 },
            { geo: new THREE.CylinderGeometry(0.055, 0.058, 0.075, 5), color: accentHex, pz: 0.205, rx: Math.PI / 2 },
          ]),
          buildColoredMergedGeo([
            { geo: new THREE.CylinderGeometry(0.16, 0.17, 0.28, 6), color: colorHex, py: -0.02 },
            { geo: new THREE.BoxGeometry(0.13, 0.085, 0.06), color: accentHex, py: 0.155, px: 0.03 },
          ]),
          buildColoredMergedGeo([
            { geo: new THREE.CylinderGeometry(0.08, 0.085, 0.31, 5), color: colorHex, px: -0.075 },
            { geo: new THREE.CylinderGeometry(0.08, 0.085, 0.31, 5), color: '#7dd3fc', px: 0.075 },
            { geo: new THREE.BoxGeometry(0.32, 0.07, 0.18), color: accentHex },
          ]),
        ],
      };
    }

    case 'plastic_pet_dirty': {
      const material = new THREE.MeshStandardMaterial({
        color: '#ffffff',
        vertexColors: true,
        roughness: 0.58,
        metalness: 0.05,
        side: THREE.FrontSide,
      });
      return {
        material,
        isTranslucent: false,
        geometries: [
          buildColoredMergedGeo([
            { geo: new THREE.CylinderGeometry(0.11, 0.115, 0.35, 6), color: colorHex },
            { geo: new THREE.CylinderGeometry(0.124, 0.124, 0.14, 6), color: accentHex },
          ]),
          buildColoredMergedGeo([
            { geo: new THREE.CylinderGeometry(0.115, 0.12, 0.36, 6), color: colorHex, rz: Math.PI / 2 },
            { geo: new THREE.BoxGeometry(0.18, 0.22, 0.26), color: accentHex, ry: 0.14 },
          ]),
          buildColoredMergedGeo([
            { geo: new THREE.BoxGeometry(0.27, 0.31, 0.21), color: colorHex, py: -0.01 },
            { geo: new THREE.BoxGeometry(0.28, 0.11, 0.22), color: accentHex, py: 0.02 },
          ]),
          buildColoredMergedGeo([
            { geo: new THREE.CylinderGeometry(0.088, 0.092, 0.33, 5), color: colorHex, px: -0.078 },
            { geo: new THREE.BoxGeometry(0.3, 0.1, 0.19), color: accentHex },
          ]),
        ],
      };
    }

    case 'paper_cardboard': {
      const material = new THREE.MeshStandardMaterial({
        color: '#ffffff',
        map: textures.cardboardAlbedo,
        vertexColors: true,
        roughness: 0.9,
        side: THREE.FrontSide,
      });
      return {
        material,
        isTranslucent: false,
        geometries: [
          buildColoredMergedGeo([
            { geo: new THREE.BoxGeometry(0.46, 0.14, 0.38), color: '#f5ebe0', py: -0.06 },
            { geo: new THREE.BoxGeometry(0.42, 0.13, 0.35), color: '#fefae0', py: 0.07, ry: -0.1 },
          ]),
          buildColoredMergedGeo([
            { geo: new THREE.BoxGeometry(0.4, 0.32, 0.38), color: '#ffffff' },
            { geo: new THREE.BoxGeometry(0.41, 0.04, 0.1), color: accentHex, py: 0.165 },
          ]),
          buildColoredMergedGeo([
            { geo: new THREE.BoxGeometry(0.48, 0.13, 0.44), color: '#faedcd', py: -0.06 },
            { geo: new THREE.BoxGeometry(0.45, 0.13, 0.41), color: accentHex, py: 0.06, ry: 0.14 },
          ]),
          buildColoredMergedGeo([
            { geo: new THREE.BoxGeometry(0.38, 0.26, 0.34), color: '#e6ccb2', py: -0.02, rz: 0.1 },
            { geo: new THREE.BoxGeometry(0.38, 0.06, 0.18), color: accentHex, py: 0.12, pz: -0.14, rx: 0.45 },
          ]),
        ],
      };
    }

    case 'organic_veg': {
      const material = new THREE.MeshStandardMaterial({
        color: '#ffffff',
        vertexColors: true,
        roughness: 0.78,
        side: THREE.FrontSide,
      });
      return {
        material,
        isTranslucent: false,
        geometries: [
          buildColoredMergedGeo([
            { geo: new THREE.IcosahedronGeometry(0.23, 0), color: colorHex, sx: 1.12, sy: 0.92, sz: 1.04 },
            { geo: new THREE.ConeGeometry(0.12, 0.24, 5), color: accentHex, px: 0.09, py: 0.12, rz: -0.45 },
          ]),
          buildColoredMergedGeo([
            { geo: new THREE.IcosahedronGeometry(0.22, 0), color: '#3f7d4d', py: -0.04 },
            { geo: new THREE.OctahedronGeometry(0.11, 0), color: accentHex, py: 0.17 },
          ]),
          buildColoredMergedGeo([
            { geo: new THREE.CylinderGeometry(0.2, 0.17, 0.22, 6), color: colorHex, px: -0.06, rz: 0.35 },
            { geo: new THREE.CylinderGeometry(0.18, 0.15, 0.18, 6), color: accentHex, px: 0.1, rz: -0.42 },
          ]),
          buildColoredMergedGeo([
            { geo: new THREE.OctahedronGeometry(0.2, 0), color: colorHex, px: -0.08, py: -0.02 },
            { geo: new THREE.OctahedronGeometry(0.18, 0), color: accentHex, px: 0.09, py: 0.08 },
          ]),
        ],
      };
    }

    case 'organic_bone': {
      const material = new THREE.MeshStandardMaterial({
        color: '#ffffff',
        vertexColors: true,
        roughness: 0.62,
        side: THREE.FrontSide,
      });
      return {
        material,
        isTranslucent: false,
        geometries: [
          buildColoredMergedGeo([
            { geo: new THREE.CylinderGeometry(0.08, 0.085, 0.38, 5), color: colorHex, rz: Math.PI / 2 },
            { geo: new THREE.OctahedronGeometry(0.12, 0), color: accentHex, px: 0.17 },
            { geo: new THREE.OctahedronGeometry(0.12, 0), color: accentHex, px: -0.17 },
          ]),
          buildColoredMergedGeo([
            { geo: new THREE.BoxGeometry(0.34, 0.14, 0.13), color: accentHex, pz: -0.08 },
            { geo: new THREE.BoxGeometry(0.1, 0.15, 0.26), color: colorHex, px: -0.08, pz: 0.04 },
            { geo: new THREE.BoxGeometry(0.1, 0.15, 0.26), color: colorHex, px: 0.08, pz: 0.04 },
          ]),
          buildColoredMergedGeo([
            { geo: new THREE.OctahedronGeometry(0.14, 0), color: accentHex, px: -0.14 },
            { geo: new THREE.CylinderGeometry(0.068, 0.052, 0.36, 5), color: colorHex, px: 0.05, rz: Math.PI / 2 },
          ]),
          buildColoredMergedGeo([
            { geo: new THREE.CylinderGeometry(0.072, 0.076, 0.38, 5), color: colorHex, rz: Math.PI / 2, ry: 0.55 },
            { geo: new THREE.CylinderGeometry(0.072, 0.076, 0.36, 5), color: accentHex, py: 0.06, rz: Math.PI / 2, ry: -0.6 },
          ]),
        ],
      };
    }

    case 'plastic_sachet': {
      const material = new THREE.MeshStandardMaterial({
        color: '#ffffff',
        vertexColors: true,
        roughness: 0.24,
        metalness: 0.38,
        side: THREE.FrontSide,
      });
      return {
        material,
        isTranslucent: false,
        geometries: [
          buildColoredMergedGeo([
            { geo: new THREE.OctahedronGeometry(0.18, 0), color: colorHex, sx: 1.28, sy: 0.8, sz: 1.04 },
            { geo: new THREE.BoxGeometry(0.3, 0.1, 0.09), color: accentHex },
          ]),
          buildColoredMergedGeo([
            { geo: new THREE.BoxGeometry(0.22, 0.14, 0.24), color: colorHex, px: -0.07, rz: 0.34 },
            { geo: new THREE.BoxGeometry(0.22, 0.14, 0.24), color: accentHex, px: 0.07, rz: -0.34 },
          ]),
          buildColoredMergedGeo([
            { geo: new THREE.BoxGeometry(0.24, 0.13, 0.22), color: colorHex, px: -0.08, py: -0.04 },
            { geo: new THREE.BoxGeometry(0.24, 0.13, 0.22), color: accentHex, px: 0.08, py: 0.05 },
          ]),
          buildColoredMergedGeo([
            { geo: new THREE.OctahedronGeometry(0.19, 0), color: colorHex, sx: 1.2, sy: 0.82, sz: 1.0 },
            { geo: new THREE.BoxGeometry(0.26, 0.07, 0.07), color: accentHex, pz: 0.14 },
          ]),
        ],
      };
    }

    case 'textile_clothes': {
      const material = new THREE.MeshStandardMaterial({
        color: '#ffffff',
        vertexColors: true,
        roughness: 0.92,
        side: THREE.FrontSide,
      });
      return {
        material,
        isTranslucent: false,
        geometries: [
          buildColoredMergedGeo([
            { geo: new THREE.BoxGeometry(0.42, 0.21, 0.36), color: colorHex, py: -0.02 },
            { geo: new THREE.BoxGeometry(0.25, 0.1, 0.19), color: accentHex, py: 0.11, ry: 0.15 },
          ]),
          buildColoredMergedGeo([
            { geo: new THREE.CylinderGeometry(0.145, 0.145, 0.44, 6), color: colorHex, rz: Math.PI / 2 },
            { geo: new THREE.CylinderGeometry(0.155, 0.155, 0.1, 6), color: accentHex, rz: Math.PI / 2 },
          ]),
          buildColoredMergedGeo([
            { geo: new THREE.OctahedronGeometry(0.22, 0), color: colorHex, px: -0.06, sx: 1.15, sy: 0.78, sz: 1.04 },
            { geo: new THREE.OctahedronGeometry(0.19, 0), color: accentHex, px: 0.09, py: 0.05 },
          ]),
          buildColoredMergedGeo([
            { geo: new THREE.BoxGeometry(0.4, 0.14, 0.36), color: colorHex, py: -0.06 },
            { geo: new THREE.BoxGeometry(0.36, 0.14, 0.32), color: accentHex, py: 0.06, ry: 0.22 },
          ]),
        ],
      };
    }

    case 'metal_aluminum': {
      const material = new THREE.MeshStandardMaterial({
        color: '#ffffff',
        vertexColors: true,
        roughness: 0.24,
        metalness: 0.82,
        side: THREE.FrontSide,
      });
      return {
        material,
        isTranslucent: false,
        geometries: [
          buildColoredMergedGeo([
            { geo: new THREE.CylinderGeometry(0.108, 0.108, 0.28, 6), color: colorHex },
            { geo: new THREE.CylinderGeometry(0.105, 0.11, 0.06, 6), color: accentHex, py: 0.14 },
          ]),
          buildColoredMergedGeo([
            { geo: new THREE.CylinderGeometry(0.135, 0.14, 0.14, 6), color: colorHex, py: -0.05 },
            { geo: new THREE.CylinderGeometry(0.128, 0.132, 0.13, 6), color: accentHex, py: 0.06, rz: 0.16 },
          ]),
          buildColoredMergedGeo([
            { geo: new THREE.BoxGeometry(0.32, 0.16, 0.24), color: accentHex, py: -0.03 },
            { geo: new THREE.BoxGeometry(0.35, 0.085, 0.27), color: colorHex, py: 0.08 },
          ]),
          buildColoredMergedGeo([
            { geo: new THREE.CylinderGeometry(0.088, 0.092, 0.27, 6), color: colorHex, px: -0.085, rz: 0.15 },
            { geo: new THREE.CylinderGeometry(0.088, 0.092, 0.27, 6), color: accentHex, px: 0.085, rz: -0.2 },
          ]),
        ],
      };
    }

    case 'metal_iron': {
      const material = new THREE.MeshStandardMaterial({
        color: '#ffffff',
        vertexColors: true,
        roughness: 0.65,
        metalness: 0.72,
        side: THREE.FrontSide,
      });
      return {
        material,
        isTranslucent: false,
        geometries: [
          buildColoredMergedGeo([
            { geo: new THREE.BoxGeometry(0.44, 0.18, 0.24), color: colorHex, py: -0.02 },
            { geo: new THREE.CylinderGeometry(0.055, 0.058, 0.46, 5), color: accentHex, py: 0.06, rz: Math.PI / 2 - 0.35 },
          ]),
          buildColoredMergedGeo([
            { geo: new THREE.BoxGeometry(0.42, 0.11, 0.24), color: colorHex, py: -0.09 },
            { geo: new THREE.BoxGeometry(0.42, 0.27, 0.1), color: accentHex, py: 0.03, pz: -0.07 },
          ]),
          buildColoredMergedGeo([
            { geo: new THREE.CylinderGeometry(0.21, 0.21, 0.15, 6), color: colorHex },
            { geo: new THREE.BoxGeometry(0.44, 0.1, 0.1), color: accentHex },
          ]),
          buildColoredMergedGeo([
            { geo: new THREE.CylinderGeometry(0.065, 0.065, 0.46, 5), color: colorHex, rz: Math.PI / 2 },
            { geo: new THREE.BoxGeometry(0.14, 0.24, 0.24), color: '#f59e0b' },
          ]),
        ],
      };
    }

    case 'glass_shards':
    default: {
      const material = new THREE.MeshStandardMaterial({
        color: '#ffffff',
        vertexColors: true,
        roughness: 0.1,
        metalness: 0.24,
        transparent: true,
        opacity: 0.88,
        emissive: '#0891b2',
        emissiveIntensity: 0.22,
        side: THREE.FrontSide,
      });
      return {
        material,
        isTranslucent: true,
        geometries: [
          buildColoredMergedGeo([
            { geo: new THREE.ConeGeometry(0.155, 0.36, 4), color: colorHex, rx: 0.24, rz: -0.4 },
            { geo: new THREE.OctahedronGeometry(0.14, 0), color: accentHex, px: -0.08, py: -0.02 },
          ]),
          buildColoredMergedGeo([
            { geo: new THREE.CylinderGeometry(0.068, 0.072, 0.2, 5), color: colorHex, py: 0.1 },
            { geo: new THREE.ConeGeometry(0.165, 0.21, 5), color: accentHex, py: -0.05 },
          ]),
          buildColoredMergedGeo([
            { geo: new THREE.OctahedronGeometry(0.145, 0), color: colorHex },
            { geo: new THREE.ConeGeometry(0.12, 0.24, 4), color: accentHex, px: 0.09, rz: -0.55 },
          ]),
          buildColoredMergedGeo([
            { geo: new THREE.OctahedronGeometry(0.18, 0), color: colorHex },
            { geo: new THREE.ConeGeometry(0.095, 0.3, 4), color: accentHex, px: 0.12, py: 0.05, rz: -0.78 },
          ]),
        ],
      };
    }
  }
}

/**
 * Option B high-efficiency GPU InstancedMesh renderer for PhysicalPileStore surface shell:
 * - Indexed low-poly variants (~24–38 tris/obj, ~3× fewer vertices than non-indexed)
 * - 40 pools × 1,024 capacity = 40,960 max slots (~2.62 MB VRAM, down from 38.4 MB)
 * - Iterates ONLY dense `pile.activeParticleList` (~4k–8k items, zero dead-slot scans)
 * - Direct Float32Array writes into `instanceMatrix.array` + `addUpdateRange()` partial GPU uploads
 * - Zero string UID array allocations (stores compact `Int32Array` particle indices)
 */
export class TrashInstanceManager {
  public readonly group = new THREE.Group();
  private readonly pools: VariantPool[] = [];
  private readonly typePoolBase: Int16Array;
  private readonly typeColors: THREE.Color[] = [];
  private readonly extraMesh: THREE.InstancedMesh;
  private readonly extraInstanceParticleIdx = new Int32Array(MAX_EXTRA_INSTANCES);
  private extraActiveCount = 0;
  private readonly typeCount: number;
  private readonly raycastTargets: THREE.InstancedMesh[] = [];
  private readonly meshToPool = new Map<THREE.InstancedMesh, VariantPool>();
  private readonly geometries: THREE.BufferGeometry[] = [];
  private readonly materials: THREE.MeshStandardMaterial[] = [];
  private readonly translucentMaterials: THREE.MeshStandardMaterial[] = [];

  private lastPileVersion = -1;
  private lastChunkEpoch = -1;
  private lastPileRef: PhysicalPileStore | null = null;

  private readonly highlightGroup = new THREE.Group();
  private readonly highlightRing: THREE.Mesh;
  private readonly highlightArrow: THREE.Mesh;
  private highlightedUid: string | null = null;

  constructor(textures: ProceduralTextureSet) {
    this.group.name = 'TrashInstanceManager';
    this.typeCount = PHASE1_ACTIVE_WASTE.length;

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
    this.materials.push(hlRingMat as unknown as THREE.MeshStandardMaterial);
    this.highlightRing = new THREE.Mesh(hlRingGeo, hlRingMat);
    this.highlightRing.position.y = 0.04;
    this.highlightGroup.add(this.highlightRing);

    const hlArrowGeo = new THREE.ConeGeometry(0.22, 0.42, 4);
    hlArrowGeo.rotateX(Math.PI);
    const hlArrowMat = new THREE.MeshStandardMaterial({
      color: '#facc15',
      emissive: '#f59e0b',
      emissiveIntensity: 0.85,
      roughness: 0.25,
      side: THREE.FrontSide,
    });
    this.geometries.push(hlArrowGeo);
    this.materials.push(hlArrowMat);
    this.highlightArrow = new THREE.Mesh(hlArrowGeo, hlArrowMat);
    this.highlightArrow.position.y = 1.05;
    this.highlightGroup.add(this.highlightArrow);
    this.highlightGroup.visible = false;
    this.group.add(this.highlightGroup);

    this.typePoolBase = new Int16Array(this.typeCount);
    this.typePoolBase.fill(-1);

    for (let typeIdx = 0; typeIdx < this.typeCount; typeIdx++) {
      const waste = PHASE1_ACTIVE_WASTE[typeIdx];
      this.typeColors.push(new THREE.Color(waste.colorHex));
      if (!LEGACY_BESPOKE_IDS.has(waste.id)) {
        // Newly awakened Phase F items share the single color-tinted extraMesh (+1 draw call total!)
        continue;
      }

      this.typePoolBase[typeIdx] = this.pools.length;
      const built = buildVariantsForWaste(waste.id, waste.colorHex, waste.accentHex, textures);
      this.materials.push(built.material);
      if (built.isTranslucent) {
        this.translucentMaterials.push(built.material);
      }

      for (let v = 0; v < VARIANTS_PER_TYPE; v++) {
        const geo = built.geometries[v];
        this.geometries.push(geo);

        const inst = new THREE.InstancedMesh(geo, built.material, MAX_INSTANCES_PER_POOL);
        inst.count = 0;
        inst.castShadow = false;
        inst.receiveShadow = true;
        inst.frustumCulled = false;
        inst.name = `trash_${waste.id}_v${v}`;
        this.group.add(inst);

        const pool: VariantPool = {
          itemId: waste.id,
          typeIdx,
          variantIdx: v,
          mesh: inst,
          geometry: geo,
          material: built.material,
          instanceParticleIdx: new Int32Array(MAX_INSTANCES_PER_POOL),
          capacity: MAX_INSTANCES_PER_POOL,
          activeCount: 0,
          prevActiveCount: 0,
        };

        this.pools.push(pool);
        this.raycastTargets.push(inst);
        this.meshToPool.set(inst, pool);
      }
    }

    // Single color-tinted InstancedMesh for all 13 Phase F items (incl. Group E B3!)
    const extraGeo = new THREE.DodecahedronGeometry(0.28, 0);
    const extraMat = new THREE.MeshStandardMaterial({
      color: '#ffffff',
      roughness: 0.72,
      metalness: 0.14,
      side: THREE.FrontSide,
    });
    this.geometries.push(extraGeo);
    this.materials.push(extraMat);
    this.extraMesh = new THREE.InstancedMesh(extraGeo, extraMat, MAX_EXTRA_INSTANCES);
    this.extraMesh.count = 0;
    this.extraMesh.castShadow = false;
    this.extraMesh.receiveShadow = true;
    this.extraMesh.frustumCulled = false;
    this.extraMesh.name = 'trash_phase_f_extra_batch';
    this.group.add(this.extraMesh);
  }

  public setHighlightedUid(uid: string | null): void {
    this.highlightedUid = uid;
    if (!uid) {
      this.highlightGroup.visible = false;
    }
  }

  public setQuality(preset: QualityPreset): void {
    const receiveShadow = preset === 'high';
    for (let p = 0; p < this.pools.length; p++) {
      this.pools[p].mesh.receiveShadow = receiveShadow;
    }
    const wantTransparent = preset !== 'low';
    for (let i = 0; i < this.translucentMaterials.length; i++) {
      const m = this.translucentMaterials[i];
      if (m.transparent !== wantTransparent) {
        m.transparent = wantTransparent;
        m.opacity = wantTransparent ? 0.88 : 1.0;
        m.needsUpdate = true;
      }
    }
  }

  public setBackfaceCulling(enabled: boolean): void {
    const targetSide = enabled ? THREE.FrontSide : THREE.DoubleSide;
    // Skip highlight ring (index 0)
    for (let i = 1; i < this.materials.length; i++) {
      const mat = this.materials[i];
      if (mat.side !== targetSide) {
        mat.side = targetSide;
        mat.needsUpdate = true;
      }
    }
  }

  private updateHighlightBeacon(pile: PhysicalPileStore, timeSec: number): void {
    if (!this.highlightedUid) {
      this.highlightGroup.visible = false;
      return;
    }
    const hlPos = pile.getParticlePosition(this.highlightedUid);
    if (!hlPos) {
      this.highlightGroup.visible = false;
      return;
    }
    this.highlightGroup.visible = true;
    this.highlightGroup.position.set(hlPos.x, Math.max(0.02, hlPos.y), hlPos.z);
    const pulse = 0.94 + Math.sin(timeSec * 6.5) * 0.12;
    this.highlightRing.scale.set(pulse, pulse, pulse);
    this.highlightArrow.position.y = 1.02 + Math.sin(timeSec * 5.2) * 0.16;
    this.highlightArrow.rotation.y = timeSec * 2.4;
  }

  /**
   * Direct Float32Array matrix sync with partial GPU range uploads.
   * Returns `true` if GPU buffers were updated (so GameScene can invalidate on-demand shadows).
   */
  public syncFromPile(
    pile: PhysicalPileStore,
    _camera: THREE.Camera,
    isAerialMode: boolean,
    timeSec = 0,
    culling: CullingSettings = DEFAULT_CULLING_SETTINGS,
  ): boolean {
    this.lastPileRef = pile;
    this.updateHighlightBeacon(pile, timeSec);
    this.setBackfaceCulling(culling.enableBackfaceCulling);

    // In ?cam=aerial mode, 5 depletable HLOD zones render cleanly with 0 tiny objects needed
    if (isAerialMode) {
      let cleared = false;
      for (let p = 0; p < this.pools.length; p++) {
        if (this.pools[p].mesh.count !== 0) {
          this.pools[p].mesh.count = 0;
          this.pools[p].activeCount = 0;
          this.pools[p].prevActiveCount = 0;
          cleared = true;
        }
      }
      return cleared;
    }

    const pileDirty = pile.dirtyTypeMask !== 0;
    if (
      !pileDirty &&
      pile.version === this.lastPileVersion &&
      pile.chunkEpoch === this.lastChunkEpoch
    ) {
      return false;
    }

    this.lastPileVersion = pile.version;
    this.lastChunkEpoch = pile.chunkEpoch;

    for (let p = 0; p < this.pools.length; p++) {
      this.pools[p].prevActiveCount = this.pools[p].activeCount;
      this.pools[p].activeCount = 0;
    }
    this.extraActiveCount = 0;

    const typeCount = this.typeCount;
    const activeList = pile.activeParticleList;
    const activeTotal = pile.activeParticleCount;
    const aliveArr = pile.alive;
    const typeArr = pile.typeIdx;
    const variantArr = pile.variantIdx;
    const visScaleArr = pile.visScale;
    const xArr = pile.x;
    const yArr = pile.y;
    const zArr = pile.z;
    const rotXArr = pile.rotX;
    const rotYArr = pile.rotY;
    const rotZArr = pile.rotZ;

    for (let k = 0; k < activeTotal; k++) {
      const i = activeList[k];
      if (aliveArr[i] === 0) continue;
      const t = typeArr[i];
      if (t >= typeCount) continue;
      const basePool = this.typePoolBase[t];
      const useExtra = basePool < 0;
      const v = variantArr[i] & 3;
      const pool = useExtra ? null : this.pools[basePool + v];
      const idx = useExtra ? this.extraActiveCount : pool!.activeCount;
      if (useExtra) {
        if (idx >= MAX_EXTRA_INSTANCES) continue;
        this.extraActiveCount = idx + 1;
        this.extraInstanceParticleIdx[idx] = i;
        _tmpExtraCol.copy(this.typeColors[t]);
        this.extraMesh.setColorAt(idx, _tmpExtraCol);
      } else {
        if (idx >= MAX_INSTANCES_PER_POOL) continue;
        pool!.activeCount = idx + 1;
        pool!.instanceParticleIdx[idx] = i;
      }

      // Direct Float32Array TRS compose into instanceMatrix.array (no setMatrixAt wrapper!)
      const s = visScaleArr[i] || 1.15;
      _euler.set(rotXArr[i], rotYArr[i], rotZArr[i]);
      _quat.setFromEuler(_euler);
      const qx = _quat.x;
      const qy = _quat.y;
      const qz = _quat.z;
      const qw = _quat.w;

      const x2 = qx + qx;
      const y2 = qy + qy;
      const z2 = qz + qz;
      const xx = qx * x2;
      const xy = qx * y2;
      const xz = qx * z2;
      const yy = qy * y2;
      const yz = qy * z2;
      const zz = qz * z2;
      const wx = qw * x2;
      const wy = qw * y2;
      const wz = qw * z2;

      const arr = (useExtra ? this.extraMesh : pool!.mesh).instanceMatrix.array as Float32Array;
      const o = idx * 16;
      arr[o] = (1 - (yy + zz)) * s;
      arr[o + 1] = (xy + wz) * s;
      arr[o + 2] = (xz - wy) * s;
      arr[o + 3] = 0;
      arr[o + 4] = (xy - wz) * s;
      arr[o + 5] = (1 - (xx + zz)) * s;
      arr[o + 6] = (yz + wx) * s;
      arr[o + 7] = 0;
      arr[o + 8] = (xz + wy) * s;
      arr[o + 9] = (yz - wx) * s;
      arr[o + 10] = (1 - (xx + yy)) * s;
      arr[o + 11] = 0;
      arr[o + 12] = xArr[i];
      arr[o + 13] = yArr[i];
      arr[o + 14] = zArr[i];
      arr[o + 15] = 1;
    }

    for (let p = 0; p < this.pools.length; p++) {
      const pool = this.pools[p];
      pool.mesh.count = pool.activeCount;
      if (pool.activeCount > 0) {
        const attr = pool.mesh.instanceMatrix;
        attr.clearUpdateRanges();
        attr.addUpdateRange(0, pool.activeCount * 16);
        attr.needsUpdate = true;
      }
    }
    this.extraMesh.count = this.extraActiveCount;
    if (this.extraActiveCount > 0) {
      const attr = this.extraMesh.instanceMatrix;
      attr.clearUpdateRanges();
      attr.addUpdateRange(0, this.extraActiveCount * 16);
      attr.needsUpdate = true;
      if (this.extraMesh.instanceColor) this.extraMesh.instanceColor.needsUpdate = true;
    }

    if (pileDirty) {
      pile.clearDirtyMask();
    }
    return true;
  }

  public getVisibleInstanceCount(): number {
    let total = this.extraActiveCount;
    for (let p = 0; p < this.pools.length; p++) {
      total += this.pools[p].activeCount;
    }
    return total;
  }

  public raycastTrash(raycaster: THREE.Raycaster): string | null {
    if (!this.lastPileRef) return null;
    const hits = raycaster.intersectObjects(this.raycastTargets, false);
    for (let i = 0; i < hits.length; i++) {
      const hit = hits[i];
      if (hit.instanceId === undefined) continue;
      const inst = hit.object as THREE.InstancedMesh;
      const pool = this.meshToPool.get(inst);
      if (pool && hit.instanceId < pool.activeCount) {
        return this.lastPileRef.getUid(pool.instanceParticleIdx[hit.instanceId]) || null;
      }
    }
    return null;
  }

  public dispose(): void {
    for (let i = 0; i < this.pools.length; i++) {
      this.pools[i].mesh.dispose();
    }
    for (const g of this.geometries) {
      g.dispose();
    }
    for (const m of this.materials) {
      m.dispose();
    }
  }
}
