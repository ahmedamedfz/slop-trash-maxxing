import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { PHASE1_ACTIVE_WASTE } from '../sim/config/wasteCatalog';
import type { PhysicalPileStore } from '../sim/pileStore';
import type { ProceduralTextureSet } from './textures';

/** 4 distinct procedural silhouettes per waste type (10 types × 4 variants = 40 InstancedMeshes). */
const VARIANTS_PER_TYPE = 4;
/** Fixed cap per variant pool (40 × 1,200 = up to 48,000 locked instances, 40 draw calls). */
const MAX_INSTANCES_PER_POOL = 1200;

// Default far distance culling radius (meters)
const FAR_DIST_SQ = 160 * 160;

// Camera tick-throttling thresholds
const CAM_MOVE_THRESH_SQ = 0.6 * 0.6;
const CAM_ROT_THRESH_RAD = 0.04;

// Preallocated scratch objects for zero-allocation syncFromPile()
const _pos = new THREE.Vector3();
const _quat = new THREE.Quaternion();
const _scale = new THREE.Vector3();
const _euler = new THREE.Euler();
const _mat = new THREE.Matrix4();
const _tmpColor = new THREE.Color();
const _frustum = new THREE.Frustum();
const _projScreenMatrix = new THREE.Matrix4();
const _chunkBox = new THREE.Box3();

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
  enableFrustumCulling: false,
  enableOcclusionCulling: false,
  enableDistanceCulling: false,
  enableBackfaceCulling: false,
  enableTickThrottling: false,
  distanceCullRadius: 160,
  enableHlod: true,
  hlodDetailRadius: 200,
  hlodProxyRadius: 500,
};

const FRUSTUM_AABB_PADDING = 2.5;

export interface PileChunkLike {
  id: number;
  minX: number;
  minY: number;
  minZ: number;
  maxX: number;
  maxY: number;
  maxZ: number;
  centerX: number;
  centerZ: number;
  surfaceIndices: Int32Array;
  surfaceCount: number;
}

type ChunkedPileStore = PhysicalPileStore & {
  getChunks?: () => readonly PileChunkLike[];
  rebuildDirtyChunks?: () => void;
  occluded?: Uint8Array;
  version?: number;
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
  material: THREE.Material;
  instanceUids: string[];
  capacity: number;
  activeCount: number;
}

/**
 * Merges multiple primitives with per-part vertex colors into 1 single non-indexed BufferGeometry
 * so each shape variant renders in exactly 1 InstancedMesh draw call with multi-color PBR detail.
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
    const g = p.geo.index ? p.geo.toNonIndexed() : p.geo.clone();
    p.geo.dispose();

    euler.set(p.rx ?? 0, p.ry ?? 0, p.rz ?? 0);
    quat.setFromEuler(euler);
    pos.set(p.px ?? 0, p.py ?? 0, p.pz ?? 0);
    sc.set(p.sx ?? 1, p.sy ?? 1, p.sz ?? 1);
    mat.compose(pos, quat, sc);
    g.applyMatrix4(mat);

    if (!g.getAttribute('normal')) {
      g.computeVertexNormals();
    }
    const posAttr = g.getAttribute('position');
    const vCount = posAttr.count;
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
    throw new Error('Failed to merge procedural waste variant geometry');
  }
  return merged;
}

/**
 * Builds 4 clearly distinct, chunky volumetric procedural silhouettes + 1 shared material
 * for each waste type. Every variant has >= 0.22m base height (zero flat wafers) so
 * Math.pow(sizeMult, 0.48) * 1.15 scaling nestles tightly with zero visible air gaps.
 */
function buildVariantsForWaste(
  itemId: string,
  colorHex: string,
  accentHex: string,
  textures: ProceduralTextureSet,
): { geometries: THREE.BufferGeometry[]; material: THREE.Material } {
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
        geometries: [
          // 0: Plump classic tall PET bottle + cap (height ~0.42m)
          buildColoredMergedGeo([
            { geo: new THREE.CylinderGeometry(0.105, 0.115, 0.32, 8), color: colorHex, py: -0.04 },
            { geo: new THREE.CylinderGeometry(0.052, 0.105, 0.08, 8), color: '#bae6fd', py: 0.15 },
            { geo: new THREE.CylinderGeometry(0.055, 0.055, 0.065, 8), color: accentHex, py: 0.215 },
          ]),
          // 1: Plump dented bottle on its side (height ~0.24m)
          buildColoredMergedGeo([
            {
              geo: new THREE.CylinderGeometry(0.115, 0.12, 0.36, 8),
              color: colorHex,
              rx: Math.PI / 2,
              sx: 1.2,
              sy: 1.0,
              sz: 0.96,
            },
            {
              geo: new THREE.CylinderGeometry(0.055, 0.058, 0.075, 7),
              color: accentHex,
              pz: 0.205,
              rx: Math.PI / 2,
            },
          ]),
          // 2: Wide chunky gallon jug + top handle (height ~0.35m)
          buildColoredMergedGeo([
            { geo: new THREE.CylinderGeometry(0.16, 0.17, 0.28, 10), color: colorHex, py: -0.02 },
            { geo: new THREE.BoxGeometry(0.13, 0.085, 0.06), color: '#e0f2fe', py: 0.155, px: 0.035 },
            { geo: new THREE.CylinderGeometry(0.06, 0.062, 0.075, 8), color: accentHex, py: 0.155, px: -0.045 },
          ]),
          // 3: Bundled 3-bottle cluster (height ~0.32m)
          buildColoredMergedGeo([
            { geo: new THREE.CylinderGeometry(0.076, 0.08, 0.31, 7), color: colorHex, px: -0.075, pz: -0.045 },
            { geo: new THREE.CylinderGeometry(0.076, 0.08, 0.31, 7), color: '#7dd3fc', px: 0.075, pz: -0.045 },
            { geo: new THREE.CylinderGeometry(0.076, 0.08, 0.31, 7), color: colorHex, px: 0, pz: 0.075 },
            { geo: new THREE.CylinderGeometry(0.165, 0.165, 0.07, 8), color: accentHex, py: 0 },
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
        geometries: [
          // 0: Smudged bottle with wrap label (height ~0.40m)
          buildColoredMergedGeo([
            { geo: new THREE.CylinderGeometry(0.11, 0.115, 0.35, 8), color: colorHex },
            { geo: new THREE.CylinderGeometry(0.122, 0.122, 0.15, 8), color: accentHex },
            { geo: new THREE.CylinderGeometry(0.055, 0.06, 0.065, 7), color: '#78350f', py: 0.2 },
          ]),
          // 1: Chunky dented muddy bottle + mud crust (height ~0.25m)
          buildColoredMergedGeo([
            {
              geo: new THREE.CylinderGeometry(0.115, 0.12, 0.36, 8),
              color: colorHex,
              rz: Math.PI / 2,
              sx: 0.96,
              sy: 1.0,
              sz: 1.2,
            },
            {
              geo: new THREE.BoxGeometry(0.18, 0.22, 0.26),
              color: accentHex,
              ry: 0.14,
            },
          ]),
          // 2: Stained industrial jerrycan (height ~0.37m)
          buildColoredMergedGeo([
            { geo: new THREE.BoxGeometry(0.27, 0.31, 0.21), color: colorHex, py: -0.01 },
            { geo: new THREE.BoxGeometry(0.28, 0.11, 0.22), color: accentHex, py: 0.01 },
            { geo: new THREE.CylinderGeometry(0.052, 0.055, 0.075, 7), color: '#475569', px: -0.065, py: 0.18 },
          ]),
          // 3: Twin taped dirty bottles (height ~0.33m)
          buildColoredMergedGeo([
            { geo: new THREE.CylinderGeometry(0.086, 0.09, 0.33, 7), color: colorHex, px: -0.078, rz: 0.1 },
            { geo: new THREE.CylinderGeometry(0.086, 0.09, 0.33, 7), color: '#a8a29e', px: 0.078, rz: -0.08 },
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
        geometries: [
          // 0: Thick folded cardboard bundle (height ~0.28m)
          buildColoredMergedGeo([
            { geo: new THREE.BoxGeometry(0.46, 0.095, 0.38), color: '#f5ebe0', py: -0.092 },
            { geo: new THREE.BoxGeometry(0.44, 0.095, 0.36), color: '#e6ccb2', py: 0, ry: 0.12 },
            { geo: new THREE.BoxGeometry(0.42, 0.095, 0.35), color: '#fefae0', py: 0.092, ry: -0.08 },
          ]),
          // 1: Chunky cube shipping carton + tape (height ~0.34m)
          buildColoredMergedGeo([
            { geo: new THREE.BoxGeometry(0.4, 0.32, 0.38), color: '#ffffff' },
            { geo: new THREE.BoxGeometry(0.41, 0.04, 0.1), color: accentHex, py: 0.165 },
          ]),
          // 2: Stacked twin takeout/pizza cartons (height ~0.25m)
          buildColoredMergedGeo([
            { geo: new THREE.BoxGeometry(0.48, 0.125, 0.44), color: '#faedcd', py: -0.062 },
            { geo: new THREE.BoxGeometry(0.45, 0.125, 0.41), color: '#e6ccb2', py: 0.062, ry: 0.14 },
            { geo: new THREE.BoxGeometry(0.47, 0.045, 0.12), color: accentHex, py: 0.12, pz: 0.08, ry: 0.14 },
          ]),
          // 3: Crumpled open-flap carton (height ~0.34m)
          buildColoredMergedGeo([
            { geo: new THREE.BoxGeometry(0.38, 0.26, 0.34), color: '#e6ccb2', py: -0.03, rz: 0.1 },
            { geo: new THREE.BoxGeometry(0.38, 0.055, 0.18), color: '#f5ebe0', py: 0.13, pz: 0.13, rx: -0.48 },
            { geo: new THREE.BoxGeometry(0.38, 0.055, 0.18), color: accentHex, py: 0.12, pz: -0.14, rx: 0.45 },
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
        geometries: [
          // 0: Plump leafy veg lump (height ~0.44m)
          buildColoredMergedGeo([
            {
              geo: new THREE.DodecahedronGeometry(0.24, 0),
              color: colorHex,
              py: -0.02,
              sx: 1.12,
              sy: 0.92,
              sz: 1.04,
            },
            {
              geo: new THREE.ConeGeometry(0.13, 0.26, 6),
              color: accentHex,
              px: 0.09,
              py: 0.13,
              rx: 0.28,
              rz: -0.45,
            },
          ]),
          // 1: Tied wet kitchen bag (height ~0.48m)
          buildColoredMergedGeo([
            {
              geo: new THREE.DodecahedronGeometry(0.23, 0),
              color: '#3f7d4d',
              py: -0.05,
              sx: 1.08,
              sy: 0.95,
              sz: 1.08,
            },
            { geo: new THREE.CylinderGeometry(0.07, 0.125, 0.13, 6), color: accentHex, py: 0.15 },
            { geo: new THREE.DodecahedronGeometry(0.095, 0), color: '#a3e635', py: 0.23 },
          ]),
          // 2: Chunky split melon / rind halves (height ~0.30m)
          buildColoredMergedGeo([
            {
              geo: new THREE.CylinderGeometry(0.21, 0.17, 0.2, 8),
              color: colorHex,
              px: -0.075,
              py: -0.02,
              rz: 0.4,
            },
            {
              geo: new THREE.CylinderGeometry(0.175, 0.14, 0.075, 8),
              color: '#fb7185',
              px: -0.055,
              py: 0.06,
              rz: 0.4,
            },
            {
              geo: new THREE.CylinderGeometry(0.19, 0.15, 0.18, 8),
              color: accentHex,
              px: 0.11,
              py: -0.03,
              rz: -0.45,
            },
          ]),
          // 3: Stacked compost clump (height ~0.38m)
          buildColoredMergedGeo([
            { geo: new THREE.DodecahedronGeometry(0.18, 0), color: colorHex, px: -0.1, py: -0.04 },
            { geo: new THREE.DodecahedronGeometry(0.17, 0), color: '#65a30d', px: 0.1, py: -0.03, pz: 0.05 },
            { geo: new THREE.DodecahedronGeometry(0.16, 0), color: accentHex, px: 0.01, py: 0.12, pz: -0.04 },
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
        geometries: [
          // 0: Chunky butcher marrow bone (height ~0.26m)
          buildColoredMergedGeo([
            { geo: new THREE.CylinderGeometry(0.082, 0.086, 0.38, 7), color: colorHex, rz: Math.PI / 2 },
            { geo: new THREE.DodecahedronGeometry(0.125, 0), color: accentHex, px: 0.17, py: 0.02 },
            { geo: new THREE.DodecahedronGeometry(0.12, 0), color: accentHex, px: -0.17, py: -0.02 },
          ]),
          // 1: Chunky stacked rib rack scrap (height ~0.25m)
          buildColoredMergedGeo([
            { geo: new THREE.BoxGeometry(0.34, 0.14, 0.13), color: accentHex, pz: -0.08, py: 0.02 },
            { geo: new THREE.BoxGeometry(0.085, 0.15, 0.26), color: colorHex, px: -0.11, pz: 0.04, rx: 0.22 },
            { geo: new THREE.BoxGeometry(0.085, 0.16, 0.26), color: colorHex, px: 0, pz: 0.05, rx: 0.18 },
            { geo: new THREE.BoxGeometry(0.085, 0.15, 0.26), color: colorHex, px: 0.11, pz: 0.04, rx: 0.22 },
          ]),
          // 2: Chunky fish-head & spine scrap bundle (height ~0.25m)
          buildColoredMergedGeo([
            { geo: new THREE.DodecahedronGeometry(0.13, 0), color: accentHex, px: -0.14, sx: 1.15, sy: 0.96, sz: 0.95 },
            { geo: new THREE.CylinderGeometry(0.068, 0.052, 0.36, 7), color: colorHex, px: 0.05, rz: Math.PI / 2 },
            { geo: new THREE.BoxGeometry(0.06, 0.16, 0.24), color: accentHex, px: -0.02 },
            { geo: new THREE.BoxGeometry(0.06, 0.15, 0.2), color: accentHex, px: 0.1 },
          ]),
          // 3: Crossed chunky broken bones (height ~0.27m)
          buildColoredMergedGeo([
            { geo: new THREE.CylinderGeometry(0.072, 0.076, 0.38, 7), color: colorHex, py: -0.04, rz: Math.PI / 2, ry: 0.55 },
            { geo: new THREE.CylinderGeometry(0.072, 0.076, 0.36, 7), color: accentHex, py: 0.06, rz: Math.PI / 2, ry: -0.6 },
            { geo: new THREE.DodecahedronGeometry(0.115, 0), color: colorHex, px: 0.14, py: 0.02, pz: 0.08 },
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
        geometries: [
          // 0: Plump puffed foil pillow sachet (height ~0.25m)
          buildColoredMergedGeo([
            { geo: new THREE.DodecahedronGeometry(0.16, 0), color: colorHex, sx: 1.28, sy: 0.8, sz: 1.04 },
            { geo: new THREE.BoxGeometry(0.32, 0.12, 0.09), color: accentHex },
          ]),
          // 1: Crumpled puffy foil packet wad (height ~0.26m)
          buildColoredMergedGeo([
            { geo: new THREE.BoxGeometry(0.22, 0.15, 0.24), color: colorHex, px: -0.07, py: -0.02, rz: 0.36 },
            { geo: new THREE.BoxGeometry(0.22, 0.15, 0.24), color: accentHex, px: 0.07, py: 0.02, rz: -0.38 },
            { geo: new THREE.DodecahedronGeometry(0.13, 0), color: colorHex, py: 0.03 },
          ]),
          // 2: Folded 3-sachet rentengan bundle (height ~0.25m)
          buildColoredMergedGeo([
            { geo: new THREE.BoxGeometry(0.2, 0.12, 0.22), color: colorHex, px: -0.1, py: -0.06, rz: 0.15 },
            { geo: new THREE.BoxGeometry(0.2, 0.12, 0.22), color: accentHex, px: 0, py: 0.02, ry: 0.18 },
            { geo: new THREE.BoxGeometry(0.2, 0.12, 0.22), color: colorHex, px: 0.1, py: 0.07, rz: -0.15 },
          ]),
          // 3: Puffed snack bag (height ~0.28m)
          buildColoredMergedGeo([
            { geo: new THREE.DodecahedronGeometry(0.175, 0), color: colorHex, sx: 1.22, sy: 0.82, sz: 1.02 },
            { geo: new THREE.BoxGeometry(0.26, 0.07, 0.07), color: accentHex, pz: 0.15 },
            { geo: new THREE.BoxGeometry(0.26, 0.07, 0.07), color: accentHex, pz: -0.15 },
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
        geometries: [
          // 0: Thick folded shirt bundle + collar (height ~0.29m)
          buildColoredMergedGeo([
            { geo: new THREE.BoxGeometry(0.42, 0.21, 0.36), color: colorHex, py: -0.02 },
            { geo: new THREE.BoxGeometry(0.25, 0.1, 0.19), color: accentHex, px: 0.02, py: 0.11, pz: -0.03, ry: 0.15 },
          ]),
          // 1: Plump rolled towel / rag cylinder (height ~0.29m)
          buildColoredMergedGeo([
            { geo: new THREE.CylinderGeometry(0.145, 0.145, 0.44, 9), color: colorHex, rz: Math.PI / 2 },
            { geo: new THREE.CylinderGeometry(0.155, 0.155, 0.1, 9), color: accentHex, rz: Math.PI / 2 },
          ]),
          // 2: Crumpled fabric heap (height ~0.34m)
          buildColoredMergedGeo([
            { geo: new THREE.DodecahedronGeometry(0.22, 0), color: colorHex, px: -0.07, py: -0.02, sx: 1.15, sy: 0.78, sz: 1.04 },
            { geo: new THREE.DodecahedronGeometry(0.19, 0), color: accentHex, px: 0.1, py: 0.05, pz: 0.05, sx: 1.04, sy: 0.82, sz: 1.1 },
          ]),
          // 3: Stacked 3-layer cloth pile (height ~0.28m)
          buildColoredMergedGeo([
            { geo: new THREE.BoxGeometry(0.4, 0.095, 0.36), color: colorHex, py: -0.092 },
            { geo: new THREE.BoxGeometry(0.38, 0.095, 0.34), color: accentHex, py: 0, ry: 0.25 },
            { geo: new THREE.BoxGeometry(0.34, 0.095, 0.3), color: '#f8fafc', py: 0.092, ry: -0.18 },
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
        geometries: [
          // 0: Upright soda can + bright rims (height ~0.32m)
          buildColoredMergedGeo([
            { geo: new THREE.CylinderGeometry(0.108, 0.108, 0.28, 9), color: colorHex },
            { geo: new THREE.CylinderGeometry(0.1, 0.11, 0.045, 9), color: accentHex, py: 0.148 },
            { geo: new THREE.CylinderGeometry(0.11, 0.1, 0.04, 9), color: accentHex, py: -0.145 },
          ]),
          // 1: Stacked twin crushed cans (height ~0.25m)
          buildColoredMergedGeo([
            { geo: new THREE.CylinderGeometry(0.135, 0.14, 0.125, 9), color: colorHex, py: -0.06 },
            { geo: new THREE.CylinderGeometry(0.128, 0.132, 0.12, 9), color: accentHex, py: 0.06, px: 0.02, rz: 0.16 },
          ]),
          // 2: Deep foil takeout container + domed lid (height ~0.25m)
          buildColoredMergedGeo([
            { geo: new THREE.BoxGeometry(0.32, 0.16, 0.24), color: accentHex, py: -0.03 },
            { geo: new THREE.BoxGeometry(0.35, 0.085, 0.27), color: colorHex, py: 0.08 },
          ]),
          // 3: Twin dented cans (height ~0.29m)
          buildColoredMergedGeo([
            { geo: new THREE.CylinderGeometry(0.088, 0.092, 0.27, 8), color: colorHex, px: -0.085, rz: 0.15 },
            { geo: new THREE.CylinderGeometry(0.088, 0.092, 0.27, 8), color: accentHex, px: 0.085, rx: 0.2, rz: -0.2 },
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
        geometries: [
          // 0: Heavy rusty iron block + crossed rebar (height ~0.28m)
          buildColoredMergedGeo([
            { geo: new THREE.BoxGeometry(0.44, 0.18, 0.24), color: colorHex, py: -0.02 },
            {
              geo: new THREE.CylinderGeometry(0.052, 0.056, 0.46, 7),
              color: accentHex,
              py: 0.05,
              rx: 0.28,
              ry: 0.35,
              rz: Math.PI / 2 - 0.38,
            },
          ]),
          // 1: Heavy L-bracket angle iron (height ~0.30m)
          buildColoredMergedGeo([
            { geo: new THREE.BoxGeometry(0.42, 0.11, 0.24), color: colorHex, py: -0.09 },
            { geo: new THREE.BoxGeometry(0.42, 0.27, 0.1), color: accentHex, py: 0.03, pz: -0.07 },
          ]),
          // 2: Scrap gear / heavy pipe flange (height ~0.26m)
          buildColoredMergedGeo([
            { geo: new THREE.CylinderGeometry(0.21, 0.21, 0.15, 10), color: colorHex },
            { geo: new THREE.CylinderGeometry(0.105, 0.105, 0.26, 8), color: accentHex },
            { geo: new THREE.BoxGeometry(0.44, 0.1, 0.1), color: accentHex },
          ]),
          // 3: Bundled heavy iron pipes + clamp (height ~0.25m)
          buildColoredMergedGeo([
            { geo: new THREE.CylinderGeometry(0.056, 0.056, 0.46, 7), color: colorHex, py: -0.055, pz: -0.065, rz: Math.PI / 2 },
            { geo: new THREE.CylinderGeometry(0.056, 0.056, 0.46, 7), color: accentHex, py: -0.055, pz: 0.065, rz: Math.PI / 2 },
            { geo: new THREE.CylinderGeometry(0.056, 0.056, 0.46, 7), color: colorHex, py: 0.06, rz: Math.PI / 2 },
            { geo: new THREE.BoxGeometry(0.12, 0.24, 0.24), color: '#f59e0b' },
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
        geometries: [
          // 0: Jagged spire shard + crystal chunk (height ~0.35m)
          buildColoredMergedGeo([
            { geo: new THREE.ConeGeometry(0.155, 0.36, 4), color: colorHex, px: 0.02, rx: 0.24, ry: 0.2, rz: -0.4 },
            {
              geo: new THREE.OctahedronGeometry(0.15, 0),
              color: accentHex,
              px: -0.08,
              py: -0.02,
              pz: 0.06,
              rx: 0.4,
              ry: 0.6,
              rz: 0.2,
              sx: 1.15,
              sy: 0.82,
              sz: 0.95,
            },
          ]),
          // 1: Broken bottle neck & heavy base (height ~0.35m)
          buildColoredMergedGeo([
            { geo: new THREE.CylinderGeometry(0.068, 0.072, 0.2, 7), color: colorHex, py: 0.1 },
            { geo: new THREE.ConeGeometry(0.165, 0.21, 5), color: accentHex, py: -0.05 },
          ]),
          // 2: Chunky shattered glass crystal cluster (height ~0.27m)
          buildColoredMergedGeo([
            { geo: new THREE.OctahedronGeometry(0.145, 0), color: colorHex, py: -0.01, sx: 1.1, sy: 0.9, sz: 1.05 },
            { geo: new THREE.ConeGeometry(0.12, 0.24, 4), color: accentHex, px: 0.09, py: 0.02, ry: 1.2, rz: -0.55 },
            { geo: new THREE.ConeGeometry(0.115, 0.23, 4), color: '#cffafe', px: -0.08, py: 0.03, pz: -0.06, ry: 2.5, rx: -0.45 },
          ]),
          // 3: Thick glass chunk + side splinter (height ~0.32m)
          buildColoredMergedGeo([
            { geo: new THREE.OctahedronGeometry(0.18, 0), color: colorHex, sx: 1.12, sy: 0.88, sz: 1.0 },
            { geo: new THREE.ConeGeometry(0.095, 0.3, 4), color: accentHex, px: 0.12, py: 0.05, rz: -0.78 },
          ]),
        ],
      };
    }
  }
}

/**
 * Multi-layer culled GPU InstancedMesh renderer for PhysicalPileStore (up to 550,000+ real objects).
 * Renders 10 waste types × 4 distinct chunky volumetric silhouettes = 40 InstancedMeshes total,
 * with Backface Culling, Frustum Culling, Distance LOD Stride, Surface Occlusion Culling,
 * fixed per-pool GPU caps (40 × 1,200 = 48,000 max visible), and camera/pile tick throttling.
 */
export class TrashInstanceManager {
  public readonly group = new THREE.Group();
  /** Flat array of pools indexed by `typeIdx * VARIANTS_PER_TYPE + variantIdx`. */
  private readonly pools: VariantPool[] = [];
  private readonly typeCount: number;
  private readonly raycastTargets: THREE.InstancedMesh[] = [];
  private readonly meshToPool = new Map<THREE.InstancedMesh, VariantPool>();
  private readonly geometries: THREE.BufferGeometry[] = [];
  private readonly materials: THREE.Material[] = [];

  // Tick-throttling state (skip redundant GPU matrix uploads when camera & pile are stationary)
  private lastPileVersion = -1;
  private readonly lastCamPos = new THREE.Vector3(Infinity, Infinity, Infinity);
  private readonly lastCamQuat = new THREE.Quaternion();
  private lastAerialMode: boolean | null = null;
  private lastEnableHlod: boolean | null = null;
  private lastHlodDetailRadius = -1;
  private lastHlodProxyRadius = -1;
  private lastEnableFrustum: boolean | null = null;
  private lastEnableDistance: boolean | null = null;
  private lastEnableOcclusion: boolean | null = null;
  private lastDistanceRadius = -1;

  // Preallocated chunk visibility buffers for zero-allocation multi-pass chunk & HLOD culling
  private visibleChunkIndices = new Int32Array(256);
  private midChunkIndices = new Int32Array(256);

  // Selection highlight beacon for the currently selected [F] scroll list item
  private readonly highlightGroup = new THREE.Group();
  private readonly highlightRing: THREE.Mesh;
  private readonly highlightArrow: THREE.Mesh;
  private highlightedUid: string | null = null;

  constructor(textures: ProceduralTextureSet) {
    this.group.name = 'TrashInstanceManager';
    this.typeCount = PHASE1_ACTIVE_WASTE.length;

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

    // Build 10 × 4 = 40 InstancedMeshes (1 draw call per active variant, capped at 1,200 each)
    for (let typeIdx = 0; typeIdx < this.typeCount; typeIdx++) {
      const waste = PHASE1_ACTIVE_WASTE[typeIdx];
      const built = buildVariantsForWaste(waste.id, waste.colorHex, waste.accentHex, textures);
      this.materials.push(built.material);

      for (let v = 0; v < VARIANTS_PER_TYPE; v++) {
        const geo = built.geometries[v];
        this.geometries.push(geo);

        const inst = this.createInstancedVariantMesh(
          waste.id,
          v,
          geo,
          built.material,
          MAX_INSTANCES_PER_POOL,
        );
        this.group.add(inst);

        const pool: VariantPool = {
          itemId: waste.id,
          typeIdx,
          variantIdx: v,
          mesh: inst,
          geometry: geo,
          material: built.material,
          instanceUids: new Array<string>(MAX_INSTANCES_PER_POOL).fill(''),
          capacity: MAX_INSTANCES_PER_POOL,
          activeCount: 0,
        };

        this.pools.push(pool);
        this.raycastTargets.push(inst);
        this.meshToPool.set(inst, pool);
      }
    }
  }

  private createInstancedVariantMesh(
    itemId: string,
    variantIdx: number,
    geometry: THREE.BufferGeometry,
    material: THREE.Material,
    capacity: number,
  ): THREE.InstancedMesh {
    const inst = new THREE.InstancedMesh(geometry, material, capacity);
    inst.count = 0;
    // Receive shadows from player/buildings/trees, but skip casting 18k small shadows (2x GPU speedup)
    inst.castShadow = false;
    inst.receiveShadow = true;
    inst.frustumCulled = false;
    inst.name = `trash_${itemId}_v${variantIdx}`;
    return inst;
  }

  /** Sets the UID of the item currently highlighted in the player's [F] scroll list. */
  public setHighlightedUid(uid: string | null): void {
    this.highlightedUid = uid;
    if (!uid) {
      this.highlightGroup.visible = false;
    }
  }

  private updateHighlightBeacon(pile: PhysicalPileStore, timeSec: number): void {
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

  /** Updates FrontSide (backface culling ON) vs DoubleSide (OFF) across all 40 trash materials. */
  public setBackfaceCulling(enabled: boolean): void {
    const targetSide = enabled ? THREE.FrontSide : THREE.DoubleSide;
    for (let i = 0; i < this.materials.length; i++) {
      const mat = this.materials[i];
      if (mat.side !== targetSide) {
        mat.side = targetSide;
        mat.needsUpdate = true;
      }
    }
  }

  /**
   * Configurable multi-layer culled GPU sync (all culling toggles OFF by default, controlled from Admin Panel):
   * - Zero camera-rotation adaptive stride popping!
   * - When culling toggles are OFF: deterministic static render across all 5 zones (re-uploads ONLY when pile changes).
   * - When toggles are ON: applies Frustum (+2.5m padding), Occlusion, Distance, Backface, and Tick Throttling independently.
   */
  public syncFromPile(
    pile: PhysicalPileStore,
    camera: THREE.Camera,
    isAerialMode: boolean,
    timeSec = 0,
    culling: CullingSettings = DEFAULT_CULLING_SETTINGS,
  ): void {
    this.updateHighlightBeacon(pile, timeSec);
    this.setBackfaceCulling(culling.enableBackfaceCulling);

    const chunkedPile = pile as ChunkedPileStore;
    if (typeof chunkedPile.rebuildDirtyChunks === 'function') {
      chunkedPile.rebuildDirtyChunks();
    }

    const pileDirty = pile.dirtyTypeMask !== 0;
    const currentVersion =
      typeof chunkedPile.version === 'number'
        ? chunkedPile.version
        : pileDirty
          ? this.lastPileVersion + 1
          : this.lastPileVersion;

    const settingsChanged =
      culling.enableHlod !== this.lastEnableHlod ||
      culling.hlodDetailRadius !== this.lastHlodDetailRadius ||
      culling.hlodProxyRadius !== this.lastHlodProxyRadius ||
      culling.enableFrustumCulling !== this.lastEnableFrustum ||
      culling.enableDistanceCulling !== this.lastEnableDistance ||
      culling.enableOcclusionCulling !== this.lastEnableOcclusion ||
      culling.distanceCullRadius !== this.lastDistanceRadius;

    const needsCameraTracking =
      culling.enableFrustumCulling || culling.enableDistanceCulling || culling.enableHlod;
    const camMovedSq = camera.position.distanceToSquared(this.lastCamPos);
    const quatDot = Math.min(1, Math.abs(camera.quaternion.dot(this.lastCamQuat)));
    const camRotRad = 2 * Math.acos(quatDot);

    if (
      !pileDirty &&
      !settingsChanged &&
      currentVersion === this.lastPileVersion &&
      isAerialMode === this.lastAerialMode
    ) {
      // If no camera-dependent culling/HLOD is active, camera movement never changes visible instances -> skip upload!
      if (!needsCameraTracking) {
        return;
      }
      // In aerial HLOD mode, 0 small objects are drawn regardless of camera motion
      if (isAerialMode && culling.enableHlod) {
        return;
      }
      const moveThreshSq = culling.enableTickThrottling ? CAM_MOVE_THRESH_SQ : 0.01;
      const rotThreshRad = culling.enableTickThrottling ? CAM_ROT_THRESH_RAD : 0.002;
      // Strictly camera-rotation-independent when Frustum Culling is OFF (zero 360° spin popping!)
      const rotChanged = culling.enableFrustumCulling && camRotRad > rotThreshRad;
      if (camMovedSq <= moveThreshSq && !rotChanged) {
        return;
      }
    }

    this.lastPileVersion = currentVersion;
    this.lastCamPos.copy(camera.position);
    this.lastCamQuat.copy(camera.quaternion);
    this.lastAerialMode = isAerialMode;
    this.lastEnableHlod = culling.enableHlod;
    this.lastHlodDetailRadius = culling.hlodDetailRadius;
    this.lastHlodProxyRadius = culling.hlodProxyRadius;
    this.lastEnableFrustum = culling.enableFrustumCulling;
    this.lastEnableDistance = culling.enableDistanceCulling;
    this.lastEnableOcclusion = culling.enableOcclusionCulling;
    this.lastDistanceRadius = culling.distanceCullRadius;

    // Reset active instance counts across all 40 pools
    for (let p = 0; p < this.pools.length; p++) {
      this.pools[p].activeCount = 0;
    }

    // Aerial HLOD mode: draw 0 small 3D objects — the 5 HLOD Zone Proxy Meshes render the entire 1.6 km map at 60fps!
    if (culling.enableHlod && isAerialMode) {
      for (let p = 0; p < this.pools.length; p++) {
        const pool = this.pools[p];
        if (pool.mesh.count !== 0) {
          pool.mesh.count = 0;
          pool.mesh.instanceMatrix.needsUpdate = true;
        }
      }
      if (pileDirty) {
        pile.clearDirtyMask();
      }
      return;
    }

    // Build camera frustum only when Frustum Culling is enabled
    if (culling.enableFrustumCulling && !isAerialMode) {
      camera.updateMatrixWorld();
      _projScreenMatrix.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
      _frustum.setFromProjectionMatrix(_projScreenMatrix);
    }

    const typeCount = this.typeCount;
    const aliveArr = pile.alive;
    const occludedArr = culling.enableOcclusionCulling ? chunkedPile.occluded : undefined;
    const typeArr = pile.typeIdx;
    const variantArr = pile.variantIdx;
    const sizeMultArr = pile.sizeMult;
    const xArr = pile.x;
    const yArr = pile.y;
    const zArr = pile.z;
    const rotXArr = pile.rotX;
    const rotYArr = pile.rotY;
    const rotZArr = pile.rotZ;
    const uidList = pile.uidList;

    const camX = camera.position.x;
    const camZ = camera.position.z;
    const maxDistSq =
      culling.distanceCullRadius > 0
        ? culling.distanceCullRadius * culling.distanceCullRadius
        : FAR_DIST_SQ;
    const hlodDetailRad = culling.hlodDetailRadius > 0 ? culling.hlodDetailRadius : 200;
    const hlodProxyRad = Math.max(hlodDetailRad + 1, culling.hlodProxyRadius > 0 ? culling.hlodProxyRadius : 500);
    const hlodDetailSq = hlodDetailRad * hlodDetailRad;
    const hlodProxySq = hlodProxyRad * hlodProxyRad;

    if (typeof chunkedPile.getChunks === 'function') {
      const chunks = chunkedPile.getChunks();
      const chunkCount = chunks.length;
      if (chunkCount > this.visibleChunkIndices.length) {
        this.visibleChunkIndices = new Int32Array(chunkCount);
      }
      if (chunkCount > this.midChunkIndices.length) {
        this.midChunkIndices = new Int32Array(chunkCount);
      }

      let nearCount = 0;
      let midCount = 0;
      let totalNearSurface = 0;

      for (let cIdx = 0; cIdx < chunkCount; cIdx++) {
        const chunk = chunks[cIdx];
        if (chunk.surfaceCount <= 0) continue;

        const dx = chunk.centerX - camX;
        const dz = chunk.centerZ - camZ;
        const distSq = dx * dx + dz * dz;

        // HLOD hard cutoff: beyond hlodProxyRadius (500m), skip chunk completely (0 small 3D objects drawn!)
        if (culling.enableHlod && !isAerialMode && distSq > hlodProxySq) {
          continue;
        }

        if (!isAerialMode && culling.enableDistanceCulling && distSq > maxDistSq) {
          continue;
        }

        if (!isAerialMode && culling.enableFrustumCulling) {
          _chunkBox.min.set(
            chunk.minX - FRUSTUM_AABB_PADDING,
            chunk.minY - FRUSTUM_AABB_PADDING,
            chunk.minZ - FRUSTUM_AABB_PADDING,
          );
          _chunkBox.max.set(
            chunk.maxX + FRUSTUM_AABB_PADDING,
            chunk.maxY + FRUSTUM_AABB_PADDING,
            chunk.maxZ + FRUSTUM_AABB_PADDING,
          );
          if (!_frustum.intersectsBox(_chunkBox)) continue;
        }

        if (culling.enableHlod && !isAerialMode && distSq > hlodDetailSq) {
          this.midChunkIndices[midCount++] = cIdx;
        } else {
          this.visibleChunkIndices[nearCount++] = cIdx;
          totalNearSurface += chunk.surfaceCount;
        }
      }

      // When HLOD, frustum, and distance culling are ALL off, use a strictly FIXED particle-index
      // filter (never depends on camera position or totalNearSurface) so walking 10km or spinning 360°
      // causes LITERALLY ZERO object swapping!
      if (!culling.enableHlod && !culling.enableFrustumCulling && !culling.enableDistanceCulling) {
        const fixedStride = Math.max(1, Math.ceil(totalNearSurface / 36000));
        const fixedScaleBoost = fixedStride > 1 ? Math.min(1.22, Math.sqrt(fixedStride) * 0.65) : 1.0;
        for (let vc = 0; vc < nearCount; vc++) {
          const chunk = chunks[this.visibleChunkIndices[vc]];
          const indices = chunk.surfaceIndices;
          const sCount = chunk.surfaceCount;
          for (let k = 0; k < sCount; k++) {
            const i = indices[k];
            if (fixedStride > 1 && i % fixedStride !== 0) continue;
            if (aliveArr[i] === 0) continue;
            if (occludedArr && occludedArr[i] !== 0) continue;
            const t = typeArr[i];
            if (t >= typeCount) continue;
            const v = variantArr ? variantArr[i] & 3 : i & 3;
            const pool = this.pools[t * VARIANTS_PER_TYPE + v];
            const idx = pool.activeCount;
            if (idx >= MAX_INSTANCES_PER_POOL) continue;

            pool.activeCount = idx + 1;
            pool.instanceUids[idx] = uidList[i] ?? '';

            const sizeMult = sizeMultArr ? sizeMultArr[i] || 1 : 1;
            const s = Math.pow(sizeMult, 0.48) * 1.15 * fixedScaleBoost;

            _pos.set(xArr[i], yArr[i], zArr[i]);
            _euler.set(rotXArr ? rotXArr[i] : 0, rotYArr[i], rotZArr ? rotZArr[i] : 0);
            _quat.setFromEuler(_euler);
            _scale.set(s, s, s);
            _mat.compose(_pos, _quat, _scale);
            pool.mesh.setMatrixAt(idx, _mat);
          }
        }
      } else {
        // Stable deterministic stride when HLOD/culling is explicitly toggled ON in Admin Panel
        const nearStride = culling.enableHlod
          ? Math.max(1, Math.ceil(totalNearSurface / 22000))
          : 2;
        const nearScaleBoost =
          nearStride > 1 ? Math.min(1.18, Math.sqrt(nearStride) * 0.65) : 1.0;

        // Pass 1: Detailed near chunks (0..hlodDetailRadius) get highest pool priority
        for (let vc = 0; vc < nearCount; vc++) {
          const chunk = chunks[this.visibleChunkIndices[vc]];
          const indices = chunk.surfaceIndices;
          const sCount = chunk.surfaceCount;
          for (let k = 0; k < sCount; k += nearStride) {
            const i = indices[k];
            if (aliveArr[i] === 0) continue;
            if (occludedArr && occludedArr[i] !== 0) continue;
            const t = typeArr[i];
            if (t >= typeCount) continue;
            const v = variantArr ? variantArr[i] & 3 : i & 3;
            const pool = this.pools[t * VARIANTS_PER_TYPE + v];
            const idx = pool.activeCount;
            if (idx >= MAX_INSTANCES_PER_POOL) continue;

            pool.activeCount = idx + 1;
            pool.instanceUids[idx] = uidList[i] ?? '';

            const sizeMult = sizeMultArr ? sizeMultArr[i] || 1 : 1;
            const s = Math.pow(sizeMult, 0.48) * 1.15 * nearScaleBoost;

            _pos.set(xArr[i], yArr[i], zArr[i]);
            _euler.set(rotXArr ? rotXArr[i] : 0, rotYArr[i], rotZArr ? rotZArr[i] : 0);
            _quat.setFromEuler(_euler);
            _scale.set(s, s, s);
            _mat.compose(_pos, _quat, _scale);
            pool.mesh.setMatrixAt(idx, _mat);
          }
        }
      }

      // Pass 2: HLOD mid-distance transition chunks (hlodDetailRadius..hlodProxyRadius, 200..500m) with coarse stride 4
      if (midCount > 0) {
        const midStride = 4;
        const midScaleBoost = 1.35;
        for (let mc = 0; mc < midCount; mc++) {
          const chunk = chunks[this.midChunkIndices[mc]];
          const indices = chunk.surfaceIndices;
          const sCount = chunk.surfaceCount;
          for (let k = 0; k < sCount; k += midStride) {
            const i = indices[k];
            if (aliveArr[i] === 0) continue;
            if (occludedArr && occludedArr[i] !== 0) continue;
            const t = typeArr[i];
            if (t >= typeCount) continue;
            const v = variantArr ? variantArr[i] & 3 : i & 3;
            const pool = this.pools[t * VARIANTS_PER_TYPE + v];
            const idx = pool.activeCount;
            if (idx >= MAX_INSTANCES_PER_POOL) continue;

            pool.activeCount = idx + 1;
            pool.instanceUids[idx] = uidList[i] ?? '';

            const sizeMult = sizeMultArr ? sizeMultArr[i] || 1 : 1;
            const s = Math.pow(sizeMult, 0.48) * 1.15 * midScaleBoost;

            _pos.set(xArr[i], yArr[i], zArr[i]);
            _euler.set(rotXArr ? rotXArr[i] : 0, rotYArr[i], rotZArr ? rotZArr[i] : 0);
            _quat.setFromEuler(_euler);
            _scale.set(s, s, s);
            _mat.compose(_pos, _quat, _scale);
            pool.mesh.setMatrixAt(idx, _mat);
          }
        }
      }
    } else {
      // Safe fallback when PhysicalPileStore does not yet expose getChunks()
      const totalSlots = pile.count;
      const stride = isAerialMode
        ? Math.max(1, Math.ceil(totalSlots / 22000))
        : totalSlots > 48000
          ? Math.max(1, Math.ceil(totalSlots / 36000))
          : 1;
      const cutoffSq = culling.enableHlod ? hlodProxySq : FAR_DIST_SQ;

      for (let i = 0; i < totalSlots; i += stride) {
        if (aliveArr[i] === 0) continue;
        if (occludedArr && occludedArr[i] !== 0) continue;
        const px = xArr[i];
        const pz = zArr[i];
        if (!isAerialMode) {
          const dx = px - camX;
          const dz = pz - camZ;
          if (dx * dx + dz * dz > cutoffSq) continue;
        }
        const t = typeArr[i];
        if (t >= typeCount) continue;
        const v = variantArr ? variantArr[i] & 3 : i & 3;
        const pool = this.pools[t * VARIANTS_PER_TYPE + v];
        const idx = pool.activeCount;
        if (idx >= MAX_INSTANCES_PER_POOL) continue;

        pool.activeCount = idx + 1;
        pool.instanceUids[idx] = uidList[i] ?? '';

        const sizeMult = sizeMultArr ? sizeMultArr[i] || 1 : 1;
        const s = Math.pow(sizeMult, 0.48) * 1.15;

        _pos.set(px, yArr[i], pz);
        _euler.set(rotXArr ? rotXArr[i] : 0, rotYArr[i], rotZArr ? rotZArr[i] : 0);
        _quat.setFromEuler(_euler);
        _scale.set(s, s, s);
        _mat.compose(_pos, _quat, _scale);
        pool.mesh.setMatrixAt(idx, _mat);
      }
    }

    // Commit counts & GPU matrix uploads across all 40 pools
    for (let p = 0; p < this.pools.length; p++) {
      const pool = this.pools[p];
      pool.mesh.count = pool.activeCount;
      pool.mesh.instanceMatrix.needsUpdate = true;
    }

    if (pileDirty) {
      pile.clearDirtyMask();
    }
  }

  /**
   * Legacy wrapper kept for backwards compatibility if called without a camera.
   */
  public syncFromPileStore(pile: PhysicalPileStore, timeSec: number): void {
    this.updateHighlightBeacon(pile, timeSec);
    if (pile.dirtyTypeMask === 0) return;

    const totalSlots = pile.count;
    const typeCount = this.typeCount;
    const aliveArr = pile.alive;
    const typeArr = pile.typeIdx;
    const variantArr = pile.variantIdx;
    const sizeMultArr = pile.sizeMult;
    const xArr = pile.x;
    const yArr = pile.y;
    const zArr = pile.z;
    const rotXArr = pile.rotX;
    const rotYArr = pile.rotY;
    const rotZArr = pile.rotZ;
    const uidList = pile.uidList;

    for (let p = 0; p < this.pools.length; p++) {
      this.pools[p].activeCount = 0;
    }

    const stride = totalSlots > 48000 ? Math.max(1, Math.ceil(totalSlots / 36000)) : 1;
    for (let i = 0; i < totalSlots; i += stride) {
      if (aliveArr[i] === 0) continue;
      const t = typeArr[i];
      if (t >= typeCount) continue;
      const v = variantArr ? variantArr[i] & 3 : i & 3;
      const pool = this.pools[t * VARIANTS_PER_TYPE + v];
      const idx = pool.activeCount;
      if (idx >= MAX_INSTANCES_PER_POOL) continue;

      pool.activeCount = idx + 1;
      pool.instanceUids[idx] = uidList[i] ?? '';

      const sizeMult = sizeMultArr ? sizeMultArr[i] || 1 : 1;
      const s = Math.pow(sizeMult, 0.48) * 1.15;

      _pos.set(xArr[i], yArr[i], zArr[i]);
      _euler.set(rotXArr ? rotXArr[i] : 0, rotYArr[i], rotZArr ? rotZArr[i] : 0);
      _quat.setFromEuler(_euler);
      _scale.set(s, s, s);
      _mat.compose(_pos, _quat, _scale);
      pool.mesh.setMatrixAt(idx, _mat);
    }

    for (let p = 0; p < this.pools.length; p++) {
      const pool = this.pools[p];
      pool.mesh.count = pool.activeCount;
      pool.mesh.instanceMatrix.needsUpdate = true;
    }

    pile.clearDirtyMask();
  }

  /**
   * Raycasts against all active trash variant instances and returns the clicked node's uid (or null).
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
