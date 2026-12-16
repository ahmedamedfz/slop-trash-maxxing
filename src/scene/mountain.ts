import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { QualityPreset } from '../sim/types';
import type { ProceduralTextureSet } from './textures';

// Preallocated scratch objects for zero-allocation update()
const _dummy = new THREE.Object3D();
const _tmpCol = new THREE.Color();

/**
 * Exact 1:1 Hectare-Scale TPST Bantar Gebang Facility Boundary Polygon (110.3 Ha, ~240m E-W × 160m N-S).
 * North = -Z, South = +Z, West = -X, East = +X.
 */
const TPST_BOUNDARY_POLY: ReadonlyArray<readonly [number, number]> = [
  [-82, -62],
  [-22, -46],
  [48, -64],
  [66, -40],
  [100, -38],
  [100, 18],
  [76, 18],
  [46, 66],
  [-14, 56],
  [-46, 64],
  [-68, 54],
  [-82, 8],
  [-92, -14],
  [-82, -62],
];

/**
 * 5 Active Landfill Zone Contour Pads matching the topographic denah & PhysicalPileStore:
 * ZONA 1 (NW), ZONA 2 (SW-Center), ZONA 3 (NE-Center), ZONA 4 (SE-Center), ZONA 5 (Far East).
 */
interface ZoneContourDef {
  name: string;
  cx: number;
  cz: number;
  rx: number;
  rz: number;
  rotY: number;
}

const ZONE_CONTOURS: readonly ZoneContourDef[] = [
  { name: 'ZONA 1', cx: -55, cz: -32, rx: 22.5, rz: 19.5, rotY: 0.14 },
  { name: 'ZONA 2', cx: -20, cz: 14, rx: 23.0, rz: 20.5, rotY: -0.18 },
  { name: 'ZONA 3', cx: 24, cz: -28, rx: 23.0, rz: 19.0, rotY: 0.1 },
  { name: 'ZONA 4', cx: 32, cz: 30, rx: 20.0, rz: 19.0, rotY: -0.12 },
  { name: 'ZONA 5', cx: 80, cz: -14, rx: 14.5, rz: 19.5, rotY: 0.06 },
];

/**
 * BOTH Leachate Treatment Pond Complexes (IPL / Kolam Lindi) exactly as on the denah:
 * 1) South IPL Complex: 3 bright blue-teal basins along South border below ZONA 2 (x = -26..-4, z = +45..+53, ENE-WSW)
 * 2) East IPL Complex: 3 bright blue-teal basins between ZONA 3, ZONA 4 & ZONA 5 (x = +50..+68, z = +6..+20, NW-SE)
 */
interface IPLComplexDef {
  cx: number;
  cz: number;
  rotY: number;
  apronW: number;
  apronD: number;
  basinW: number;
  basinD: number;
  basins: ReadonlyArray<{ lx: number; lz: number; color: string }>;
}

const IPL_COMPLEXES: readonly IPLComplexDef[] = [
  {
    // South IPL Complex (below ZONA 2, angled ENE-WSW)
    cx: -15.0,
    cz: 49.0,
    rotY: 0.16,
    apronW: 21.6,
    apronD: 8.2,
    basinW: 6.1,
    basinD: 6.4,
    basins: [
      { lx: -6.8, lz: 0, color: '#0284c7' },
      { lx: 0.0, lz: 0, color: '#0891b2' },
      { lx: 6.8, lz: 0, color: '#06b6d4' },
    ],
  },
  {
    // East IPL Complex (between ZONA 3, ZONA 4, and ZONA 5, angled NW-SE)
    cx: 59.0,
    cz: 13.0,
    rotY: -0.52,
    apronW: 19.2,
    apronD: 7.8,
    basinW: 5.4,
    basinD: 6.0,
    basins: [
      { lx: -6.0, lz: 0, color: '#0284c7' },
      { lx: 0.0, lz: 0, color: '#0891b2' },
      { lx: 6.0, lz: 0, color: '#14b8a6' },
    ],
  },
];

interface AeratorWorldSpot {
  x: number;
  z: number;
}

function localToWorld(
  cx: number,
  cz: number,
  rotY: number,
  lx: number,
  lz: number,
): [number, number] {
  const c = Math.cos(rotY);
  const s = Math.sin(rotY);
  return [cx + lx * c + lz * s, cz - lx * s + lz * c];
}

// Precompute all 6 aerator world coordinates once (zero allocation in update())
const AERATOR_SPOTS: AeratorWorldSpot[] = [];
for (let c = 0; c < IPL_COMPLEXES.length; c++) {
  const comp = IPL_COMPLEXES[c];
  for (let b = 0; b < comp.basins.length; b++) {
    const [wx, wz] = localToWorld(comp.cx, comp.cz, comp.rotY, comp.basins[b].lx, comp.basins[b].lz);
    AERATOR_SPOTS.push({ x: wx, z: wz });
  }
}

/**
 * Ray-casting point-in-polygon check so surrounding Bekasi hills, trees & villages
 * stay cleanly outside the red TPST boundary perimeter.
 */
function isInsidePolygon(
  x: number,
  z: number,
  poly: ReadonlyArray<readonly [number, number]>,
  margin = 0,
): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const xi = poly[i][0];
    const zi = poly[i][1];
    const xj = poly[j][0];
    const zj = poly[j][1];
    const intersect = zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi + 1e-6) + xi;
    if (intersect) inside = !inside;
  }
  if (inside || margin <= 0) return inside;
  const mSq = margin * margin;
  for (let i = 0; i < poly.length - 1; i++) {
    const ax = poly[i][0];
    const az = poly[i][1];
    const bx = poly[i + 1][0];
    const bz = poly[i + 1][1];
    const abx = bx - ax;
    const abz = bz - az;
    const lenSq = abx * abx + abz * abz || 1;
    const t = Math.max(0, Math.min(1, ((x - ax) * abx + (z - az) * abz) / lenSq));
    const px = ax + t * abx;
    const pz = az + t * abz;
    const dx = x - px;
    const dz = z - pz;
    if (dx * dx + dz * dz < mSq) return true;
  }
  return false;
}

function buildVertexColoredMerged(
  parts: Array<{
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
  }>,
): THREE.BufferGeometry {
  const prepared: THREE.BufferGeometry[] = [];
  const mat = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const e = new THREE.Euler();
  const p = new THREE.Vector3();
  const s = new THREE.Vector3();

  for (let i = 0; i < parts.length; i++) {
    const part = parts[i];
    const g = part.geo.index ? part.geo.toNonIndexed() : part.geo.clone();
    part.geo.dispose();

    e.set(part.rx ?? 0, part.ry ?? 0, part.rz ?? 0);
    q.setFromEuler(e);
    p.set(part.px ?? 0, part.py ?? 0, part.pz ?? 0);
    s.set(part.sx ?? 1, part.sy ?? 1, part.sz ?? 1);
    mat.compose(p, q, s);
    g.applyMatrix4(mat);

    if (!g.getAttribute('normal')) g.computeVertexNormals();
    const vCount = g.getAttribute('position').count;
    if (!g.getAttribute('uv')) {
      g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(vCount * 2), 2));
    }

    _tmpCol.set(part.color);
    const cols = new Float32Array(vCount * 3);
    for (let v = 0; v < vCount; v++) {
      cols[v * 3] = _tmpCol.r;
      cols[v * 3 + 1] = _tmpCol.g;
      cols[v * 3 + 2] = _tmpCol.b;
    }
    g.setAttribute('color', new THREE.BufferAttribute(cols, 3));
    prepared.push(g);
  }

  const merged = mergeGeometries(prepared, false);
  for (let i = 0; i < prepared.length; i++) {
    prepared[i].dispose();
  }
  if (!merged) {
    throw new Error('Failed to merge landmark geometry');
  }
  return merged;
}

/**
 * Builds a flat non-indexed vertex-colored ribbon along a 2D polyline in the XZ plane
 * with strict counter-clockwise +Y winding so it is always visible from above.
 */
function buildPolylineRibbon(
  points: ReadonlyArray<readonly [number, number]>,
  halfWidth: number,
  y: number,
  colorHex: string,
  uvScale = 0.08,
  closed = false,
): THREE.BufferGeometry {
  const segCount = points.length - 1;
  const vertCount = segCount * 6;
  const positions = new Float32Array(vertCount * 3);
  const normals = new Float32Array(vertCount * 3);
  const uvs = new Float32Array(vertCount * 2);
  const colors = new Float32Array(vertCount * 3);

  _tmpCol.set(colorHex);

  const leftPts: Array<[number, number]> = [];
  const rightPts: Array<[number, number]> = [];
  const cumLen: number[] = [0];

  for (let i = 0; i < points.length; i++) {
    const [cx, cz] = points[i];
    if (i > 0) {
      cumLen.push(cumLen[i - 1] + Math.hypot(cx - points[i - 1][0], cz - points[i - 1][1]));
    }

    let t1x = 0;
    let t1z = 0;
    let t2x = 0;
    let t2z = 0;
    let hasPrev = false;
    let hasNext = false;

    if (i > 0) {
      const dx = cx - points[i - 1][0];
      const dz = cz - points[i - 1][1];
      const len = Math.hypot(dx, dz) || 1;
      t1x = dx / len;
      t1z = dz / len;
      hasPrev = true;
    } else if (closed && points.length > 2) {
      const prev = points[points.length - 2];
      const dx = cx - prev[0];
      const dz = cz - prev[1];
      const len = Math.hypot(dx, dz) || 1;
      t1x = dx / len;
      t1z = dz / len;
      hasPrev = true;
    }

    if (i < points.length - 1) {
      const dx = points[i + 1][0] - cx;
      const dz = points[i + 1][1] - cz;
      const len = Math.hypot(dx, dz) || 1;
      t2x = dx / len;
      t2z = dz / len;
      hasNext = true;
    } else if (closed && points.length > 2) {
      const next = points[1];
      const dx = next[0] - cx;
      const dz = next[1] - cz;
      const len = Math.hypot(dx, dz) || 1;
      t2x = dx / len;
      t2z = dz / len;
      hasNext = true;
    }

    const tx = (hasPrev ? t1x : 0) + (hasNext ? t2x : 0);
    const tz = (hasPrev ? t1z : 0) + (hasNext ? t2z : 0);
    const tLen = Math.hypot(tx, tz) || 1;
    const perpX = -tz / tLen;
    const perpZ = tx / tLen;

    // Gentle miter compensation so corners stay uniform without pinching or spiking
    let miterScale = 1;
    if (hasPrev && hasNext) {
      const p1x = -t1z;
      const p1z = t1x;
      const dot = Math.max(0.55, perpX * p1x + perpZ * p1z);
      miterScale = Math.min(1.55, 1 / dot);
    }

    const w = halfWidth * miterScale;
    leftPts.push([cx - perpX * w, cz - perpZ * w]);
    rightPts.push([cx + perpX * w, cz + perpZ * w]);
  }

  let vi = 0;
  const pushVert = (x: number, z: number, u: number, v: number): void => {
    positions[vi * 3] = x;
    positions[vi * 3 + 1] = y;
    positions[vi * 3 + 2] = z;
    normals[vi * 3 + 1] = 1;
    uvs[vi * 2] = u;
    uvs[vi * 2 + 1] = v;
    colors[vi * 3] = _tmpCol.r;
    colors[vi * 3 + 1] = _tmpCol.g;
    colors[vi * 3 + 2] = _tmpCol.b;
    vi++;
  };

  for (let i = 0; i < segCount; i++) {
    const [alx, alz] = leftPts[i];
    const [arx, arz] = rightPts[i];
    const [blx, blz] = leftPts[i + 1];
    const [brx, brz] = rightPts[i + 1];
    const va = cumLen[i] * uvScale;
    const vb = cumLen[i + 1] * uvScale;

    // Counter-clockwise winding facing +Y
    pushVert(alx, alz, 0, va);
    pushVert(arx, arz, 1, va);
    pushVert(blx, blz, 0, vb);

    pushVert(arx, arz, 1, va);
    pushVert(brx, brz, 1, vb);
    pushVert(blx, blz, 0, vb);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  return geo;
}

/**
 * 1:1 Hectare-Scale TPST Bantar Gebang 5-Zone Topographic Denah (~240m E-W × 160m N-S):
 * - Zero fake mountain mesh (all 5 zones ZONA 1..5 are real 3D physical pickable trash!)
 * - Exact Red TPST Facility Boundary Polygon (110.3 Ha, #dc2626, y = 0.16, DoubleSide)
 * - Perimeter Drainage Channels & Leachate Canals (#0ea5e9) tracing inside West, North, East perimeter
 * - 5 Zone Contour Bases (ZONA 1..5) with subtle warm terraced contour rings
 * - Exact Internal Haul Road Network (#e9d8a6 with curbs, y = 0.10, DoubleSide)
 * - BOTH IPL Leachate Treatment Pond Complexes (South IPL below ZONA 2 & East IPL between ZONA 3/4/5)
 * - West Main Entrance & Weighbridge Gantry at (-80, 6)
 * - Surrounding Green Bekasi Hills & Villages (Cikiwul West, Ciketing Udik South, Sumur Batu East)
 * Total draw calls: 12 (all batched into merged BufferGeometries & InstancedMeshes).
 */
export class LandfillZoneBackdrop {
  public readonly group = new THREE.Group();
  public readonly groundPadMesh: THREE.Mesh;
  public readonly teaserMeshes: THREE.Object3D[] = [];

  private readonly geometries: THREE.BufferGeometry[] = [];
  private readonly materials: THREE.Material[] = [];
  private readonly texturesToDispose: THREE.Texture[] = [];

  private readonly hillsMesh: THREE.Mesh;
  private readonly treelineMesh: THREE.InstancedMesh;
  private readonly bekasiHousesMesh: THREE.InstancedMesh;
  private readonly aeratorMesh: THREE.InstancedMesh;
  private readonly waterMat: THREE.MeshStandardMaterial;
  private readonly boundaryMat: THREE.MeshStandardMaterial;
  private readonly teaserMat: THREE.MeshStandardMaterial;
  private readonly gantrySignMat: THREE.MeshStandardMaterial;

  constructor(textures: ProceduralTextureSet) {
    this.group.name = 'LandfillZoneBackdrop';

    // 1. Compacted warm sandy-earth TPST interior polygon pad (1 draw call)
    this.groundPadMesh = this.buildCompactedTPSTPad(textures);

    // 2. 5 Zone Contour Bases (ZONA 1..5) with subtle terraced earth & crisp contour rings (1 draw call)
    this.buildFiveZoneContourBases();

    // 3. Exact Internal Haul Road Network with warm curbs (1 draw call)
    this.buildHaulRoadNetwork(textures);

    // 4. Exact Red TPST Facility Boundary Polygon (#dc2626, y = 0.16, DoubleSide) (1 draw call)
    this.boundaryMat = this.buildRedBoundaryPerimeter();

    // 5. Batched Concrete/Steel Structures InstancedMesh (1 draw call):
    //    Main Entrance & Weighbridge Gantry at (-80, 6) + South & East IPL concrete basins + horizon
    this.buildBatchedStructures();

    // 6. Main Entrance Overhead Gantry Signboard (1 draw call)
    this.gantrySignMat = this.buildGantrySignboard();

    // 7. Merged Water Surfaces (South IPL + East IPL + Perimeter Drainage & Leachate Canals) (1 draw call)
    //    + 6 rotating IPL aerator foam rings InstancedMesh (1 draw call)
    const waterBuilt = this.buildWaterAndAerators();
    this.waterMat = waterBuilt.waterMat;
    this.aeratorMesh = waterBuilt.aeratorMesh;

    // 8. Surrounding Green Bekasi Hills outside the red boundary (1 draw call)
    this.hillsMesh = this.buildSurroundingHills();

    // 9. Surrounding Bekasi tropical treeline (Cikiwul, Ciketing Udik, Sumur Batu) (1 draw call)
    this.treelineMesh = this.buildBekasiTreeline();

    // 10. Surrounding Bekasi terracotta-roof villages (Cikiwul, Ciketing Udik, Sumur Batu) (1 draw call)
    this.bekasiHousesMesh = this.buildBekasiHouses();

    // 11. Three glinting #22 E-Waste buried treasures beneath ZONA 1 (1 draw call)
    this.teaserMat = this.buildBuriedTreasures();
  }

  private trackGeo<T extends THREE.BufferGeometry>(g: T): T {
    this.geometries.push(g);
    return g;
  }

  private trackMat<T extends THREE.Material>(m: T): T {
    this.materials.push(m);
    return m;
  }

  private buildCompactedTPSTPad(textures: ProceduralTextureSet): THREE.Mesh {
    const shape = new THREE.Shape();
    for (let i = 0; i < TPST_BOUNDARY_POLY.length; i++) {
      const [x, z] = TPST_BOUNDARY_POLY[i];
      // Shape is in XY; after rotateX(-PI/2), shapeY maps to -Z, so use y = -z
      if (i === 0) shape.moveTo(x, -z);
      else shape.lineTo(x, -z);
    }

    const interiorGeo = new THREE.ShapeGeometry(shape);
    interiorGeo.rotateX(-Math.PI / 2);
    const posAttr = interiorGeo.getAttribute('position');
    const uvs = new Float32Array(posAttr.count * 2);
    for (let i = 0; i < posAttr.count; i++) {
      uvs[i * 2] = posAttr.getX(i) * 0.04;
      uvs[i * 2 + 1] = posAttr.getZ(i) * 0.04;
    }
    interiorGeo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
    this.trackGeo(interiorGeo);

    const padMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: '#c9aa80',
        map: textures.groundAlbedo,
        bumpMap: textures.groundBump,
        bumpScale: 0.14,
        roughness: 0.94,
        metalness: 0.02,
        polygonOffset: true,
        polygonOffsetFactor: -1,
        polygonOffsetUnits: -1,
      }),
    );

    const padMesh = new THREE.Mesh(interiorGeo, padMat);
    padMesh.position.set(0, 0.02, 0);
    padMesh.receiveShadow = true;
    padMesh.name = 'TPSTInteriorPad';
    this.group.add(padMesh);
    return padMesh;
  }

  private buildFiveZoneContourBases(): void {
    // Merge all 5 Zone terraced pads + crisp topographic contour rings into 1 single draw call!
    const parts: THREE.BufferGeometry[] = [];
    const tierScales = [1.0, 0.78, 0.54];
    const tierColors = ['#bc9a70', '#ad8a60', '#9f7c52'];
    const tierHeights = [0.032, 0.048, 0.064];

    const discParts: Array<{
      geo: THREE.BufferGeometry;
      color: string;
      px: number;
      py: number;
      pz: number;
      rx: number;
      ry: number;
      sx: number;
      sy: number;
      sz: number;
    }> = [];

    for (let zIdx = 0; zIdx < ZONE_CONTOURS.length; zIdx++) {
      const zc = ZONE_CONTOURS[zIdx];
      for (let t = 0; t < tierScales.length; t++) {
        const sc = tierScales[t];
        // Flat horizontal cylinder so ry rotates purely in the XZ plane (never tilts into the sky!)
        discParts.push({
          geo: new THREE.CylinderGeometry(1, 1, 0.014, 28),
          color: tierColors[t],
          px: zc.cx,
          py: tierHeights[t],
          pz: zc.cz,
          rx: 0,
          ry: zc.rotY,
          sx: zc.rx * sc,
          sy: 1,
          sz: zc.rz * sc,
        });

        // Crisp topographic contour ring outlining each terrace level
        const ringPts: Array<[number, number]> = [];
        const steps = 32;
        const c = Math.cos(zc.rotY);
        const s = Math.sin(zc.rotY);
        for (let k = 0; k <= steps; k++) {
          const a = (k / steps) * Math.PI * 2;
          const lx = Math.cos(a) * zc.rx * sc;
          const lz = Math.sin(a) * zc.rz * sc;
          ringPts.push([zc.cx + lx * c + lz * s, zc.cz - lx * s + lz * c]);
        }
        parts.push(
          buildPolylineRibbon(
            ringPts,
            t === 0 ? 0.55 : 0.38,
            tierHeights[t] + 0.012,
            t === 0 ? '#7c5d3b' : '#8c6d49',
            0.05,
            true,
          ),
        );
      }
    }

    parts.unshift(buildVertexColoredMerged(discParts));

    const merged = mergeGeometries(parts, false);
    for (let i = 0; i < parts.length; i++) {
      parts[i].dispose();
    }
    if (!merged) {
      throw new Error('Failed to merge 5-zone contour bases');
    }
    this.trackGeo(merged);

    const contourMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: '#ffffff',
        vertexColors: true,
        roughness: 0.92,
        metalness: 0.02,
        side: THREE.DoubleSide,
      }),
    );

    const contourMesh = new THREE.Mesh(merged, contourMat);
    contourMesh.receiveShadow = true;
    contourMesh.name = 'FiveZoneContourBases';
    this.group.add(contourMesh);
  }

  private buildHaulRoadNetwork(textures: ProceduralTextureSet): void {
    // Exact Internal Haul Road Network from the topographic denah (warm tan-cream #e9d8a6 + curbs)
    const roadPolylines: Array<{ pts: ReadonlyArray<readonly [number, number]>; halfWidth: number }> =
      [
        // 1. West Entrance Road from Cikiwul -> Weighbridge & Main Entrance
        {
          pts: [
            [-115, 10],
            [-82, 8],
            [-78, 6],
          ],
          halfWidth: 2.35,
        },
        // 2. ZONA 1 Truck Dump Spur (from Main Entrance to ZONA 1 dump edge (-58, -14))
        {
          pts: [
            [-78, 6],
            [-69, -2],
            [-58, -14],
          ],
          halfWidth: 1.9,
        },
        // 3. Central Diagonal Haul Road: NE between ZONA 1 & ZONA 2 -> SE between ZONA 2 & ZONA 3
        {
          pts: [
            [-78, 6],
            [-42, -4],
            [-26, -12],
            [2, 2],
            [12, 16],
          ],
          halfWidth: 2.15,
        },
        // 4. ZONA 4 Perimeter Loop branching around ZONA 4
        {
          pts: [
            [12, 16],
            [8, 52],
            [44, 58],
            [56, 26],
            [44, 4],
            [12, 16],
          ],
          halfWidth: 1.95,
        },
        // 5. East Branch NE between ZONA 3 & ZONA 5
        {
          pts: [
            [44, 4],
            [62, -16],
            [66, -36],
          ],
          halfWidth: 1.95,
        },
        // 6. West-South Industrial Service Road past the 6 facilities on the denah
        {
          pts: [
            [-78, 6],
            [-74, 16],
            [-71, 27],
            [-68, 38],
            [-63, 48],
            [-53, 54],
            [-41, 56],
            [-26, 52],
          ],
          halfWidth: 2.0,
        },
      ];

    const parts: THREE.BufferGeometry[] = [];
    for (let i = 0; i < roadPolylines.length; i++) {
      const seg = roadPolylines[i];
      // Warm curb shoulder slightly lower than deck
      parts.push(buildPolylineRibbon(seg.pts, seg.halfWidth + 0.52, 0.085, '#c8a96e', 0.08));
      // Warm tan-cream internal haul road deck (y = 0.10)
      parts.push(buildPolylineRibbon(seg.pts, seg.halfWidth, 0.1, '#e9d8a6', 0.08));
    }

    const merged = mergeGeometries(parts, false);
    for (let i = 0; i < parts.length; i++) {
      parts[i].dispose();
    }
    if (!merged) {
      throw new Error('Failed to merge haul road network');
    }
    this.trackGeo(merged);

    const roadMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: '#ffffff',
        map: textures.asphaltAlbedo,
        vertexColors: true,
        roughness: 0.84,
        metalness: 0.04,
        side: THREE.DoubleSide,
      }),
    );

    const roadMesh = new THREE.Mesh(merged, roadMat);
    roadMesh.receiveShadow = true;
    roadMesh.name = 'TPSTHaulRoadNetwork';
    this.group.add(roadMesh);
  }

  private buildRedBoundaryPerimeter(): THREE.MeshStandardMaterial {
    // Exact Red TPST Facility Boundary Polygon (110.3 Ha, #dc2626, y = 0.16, CCW +Y + DoubleSide)
    const ribbonGeo = this.trackGeo(
      buildPolylineRibbon(TPST_BOUNDARY_POLY, 1.05, 0.16, '#dc2626', 0.05, true),
    );
    const boundaryMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: '#dc2626',
        emissive: '#ef4444',
        emissiveIntensity: 0.48,
        roughness: 0.34,
        metalness: 0.05,
        side: THREE.DoubleSide,
      }),
    );
    const ribbonMesh = new THREE.Mesh(ribbonGeo, boundaryMat);
    ribbonMesh.name = 'TPSTRedBoundaryRibbon';
    this.group.add(ribbonMesh);
    return boundaryMat;
  }

  private buildBatchedStructures(): void {
    // [px, py, pz, sx, sy, sz, rotY, colorHex]
    const boxes: Array<[number, number, number, number, number, number, number, string]> = [];

    // --- Main Entrance & Weighbridge Gantry at (-80, 6) along West Entrance Road ---
    // Entrance road runs roughly W->E from (-115, 10) -> (-82, 8) -> (-78, 6)
    const gateX = -80.5;
    const gateZ = 7.2;
    const gateRot = 0.24; // Aligned with road heading ESE
    const placeGateBox = (
      lx: number,
      py: number,
      lz: number,
      sx: number,
      sy: number,
      sz: number,
      hex: string,
    ): void => {
      const [wx, wz] = localToWorld(gateX, gateZ, gateRot, lx, lz);
      boxes.push([wx, py, wz, sx, sy, sz, gateRot, hex]);
    };

    // Heavy steel weighbridge deck plate flush on entrance road
    placeGateBox(-2.2, 0.08, 0, 5.4, 0.14, 3.4, '#475569');
    // Amber safety curbs flanking weighbridge
    placeGateBox(-2.2, 0.18, -1.85, 5.6, 0.24, 0.24, '#f59e0b');
    placeGateBox(-2.2, 0.18, 1.85, 5.6, 0.24, 0.24, '#f59e0b');
    // Concrete approach ramps
    placeGateBox(-5.2, 0.05, 0, 0.8, 0.1, 3.6, '#94a3b8');
    placeGateBox(0.8, 0.05, 0, 0.8, 0.1, 3.6, '#94a3b8');
    // Pos Timbang control kiosk (south side of weighbridge)
    placeGateBox(-2.2, 1.1, 3.15, 2.5, 2.2, 1.65, '#e2e8f0');
    placeGateBox(-2.2, 2.3, 3.15, 2.9, 0.22, 2.0, '#0284c7');
    placeGateBox(-2.2, 1.4, 2.3, 1.6, 0.78, 0.08, '#38bdf8');
    // Overhead Entrance Gantry Arch spanning the West Entrance Road at (-80, 6)
    placeGateBox(0.8, 2.6, -2.75, 0.42, 5.2, 0.42, '#0284c7'); // North gantry leg
    placeGateBox(0.8, 2.6, 2.75, 0.42, 5.2, 0.42, '#0284c7'); // South gantry leg
    placeGateBox(0.8, 0.26, -2.75, 0.8, 0.52, 0.8, '#cbd5e1');
    placeGateBox(0.8, 0.26, 2.75, 0.8, 0.52, 0.8, '#cbd5e1');
    placeGateBox(0.8, 5.1, 0, 0.42, 0.4, 6.0, '#f97316'); // Top orange truss beam
    placeGateBox(0.8, 4.35, 0, 0.26, 0.18, 5.6, '#facc15'); // Lower cross brace

    // --- BOTH IPL Leachate Pond Complexes (South IPL & East IPL concrete aprons + raised rims) ---
    for (let c = 0; c < IPL_COMPLEXES.length; c++) {
      const comp = IPL_COMPLEXES[c];
      // Shared concrete apron deck
      boxes.push([comp.cx, 0.14, comp.cz, comp.apronW, 0.28, comp.apronD, comp.rotY, '#cbd5e1']);

      // Raised concrete walls around each of the 3 basins
      const halfW = comp.basinW * 0.5 + 0.18;
      const halfD = comp.basinD * 0.5 + 0.18;
      for (let b = 0; b < comp.basins.length; b++) {
        const basin = comp.basins[b];
        const [nX, nZ] = localToWorld(comp.cx, comp.cz, comp.rotY, basin.lx, basin.lz - halfD);
        const [sX, sZ] = localToWorld(comp.cx, comp.cz, comp.rotY, basin.lx, basin.lz + halfD);
        const [wX, wZ] = localToWorld(comp.cx, comp.cz, comp.rotY, basin.lx - halfW, basin.lz);
        const [eX, eZ] = localToWorld(comp.cx, comp.cz, comp.rotY, basin.lx + halfW, basin.lz);
        boxes.push([nX, 0.42, nZ, comp.basinW + 0.55, 0.48, 0.36, comp.rotY, '#94a3b8']);
        boxes.push([sX, 0.42, sZ, comp.basinW + 0.55, 0.48, 0.36, comp.rotY, '#94a3b8']);
        boxes.push([wX, 0.42, wZ, 0.36, 0.48, comp.basinD + 0.55, comp.rotY, '#94a3b8']);
        boxes.push([eX, 0.42, eZ, 0.36, 0.48, comp.basinD + 0.55, comp.rotY, '#94a3b8']);
      }
    }

    // --- Distant atmospheric Bekasi / Jakarta skyline blocks along far North horizon ---
    for (let i = 0; i < 16; i++) {
      const x = -125 + i * 16.5 + ((i * 11) % 5) * 1.1;
      const z = -112 - (i % 3) * 8.5;
      const w = 5.5 + ((i * 7) % 5) * 1.5;
      const h = 11.0 + ((i * 13) % 9) * 2.4;
      const d = 5.2 + ((i * 5) % 3) * 1.2;
      boxes.push([x, h * 0.5, z, w, h, d, ((i % 3) - 1) * 0.08, '#9dbcd4']);
    }

    const boxGeo = this.trackGeo(new THREE.BoxGeometry(1, 1, 1));
    const boxMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: '#ffffff',
        roughness: 0.72,
        metalness: 0.18,
      }),
    );

    const inst = new THREE.InstancedMesh(boxGeo, boxMat, boxes.length);
    for (let i = 0; i < boxes.length; i++) {
      const [px, py, pz, sx, sy, sz, ry, hex] = boxes[i];
      _dummy.position.set(px, py, pz);
      _dummy.rotation.set(0, ry, 0);
      _dummy.scale.set(sx, sy, sz);
      _dummy.updateMatrix();
      inst.setMatrixAt(i, _dummy.matrix);
      _tmpCol.set(hex);
      inst.setColorAt(i, _tmpCol);
    }
    inst.castShadow = true;
    inst.receiveShadow = true;
    inst.instanceMatrix.needsUpdate = true;
    if (inst.instanceColor) inst.instanceColor.needsUpdate = true;
    inst.name = 'TPSTStructuresInstanced';
    this.group.add(inst);
  }

  private buildGantrySignboard(): THREE.MeshStandardMaterial {
    const canvas = document.createElement('canvas');
    canvas.width = 512;
    canvas.height = 112;
    const ctx = canvas.getContext('2d');
    if (ctx) {
      ctx.fillStyle = '#0f172a';
      ctx.fillRect(0, 0, canvas.width, canvas.height);

      ctx.fillStyle = '#f97316';
      ctx.fillRect(0, 0, canvas.width, 14);
      ctx.strokeStyle = '#facc15';
      ctx.lineWidth = 5;
      ctx.strokeRect(3, 3, canvas.width - 6, canvas.height - 6);

      ctx.fillStyle = '#f8fafc';
      ctx.font = 'bold 30px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('TPST BANTARGEBANG · 110.3 Ha', canvas.width / 2, 50);

      ctx.fillStyle = '#38bdf8';
      ctx.font = 'bold 20px system-ui, sans-serif';
      ctx.fillText('JEMBATAN TIMBANG · GERBANG MASUK', canvas.width / 2, 84);
    }

    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    this.texturesToDispose.push(tex);

    const signGeo = this.trackGeo(new THREE.PlaneGeometry(5.2, 1.12));
    const signMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        map: tex,
        emissive: '#ffffff',
        emissiveMap: tex,
        emissiveIntensity: 0.22,
        roughness: 0.4,
        side: THREE.DoubleSide,
      }),
    );
    const signMesh = new THREE.Mesh(signGeo, signMat);
    const [sx, sz] = localToWorld(-80.5, 7.2, 0.24, 0.8, 0);
    signMesh.position.set(sx, 4.78, sz);
    // Face West/East along the entrance road
    signMesh.rotation.y = Math.PI / 2 + 0.24;
    signMesh.name = 'GantrySignboard';
    this.group.add(signMesh);

    return signMat;
  }

  private buildWaterAndAerators(): {
    waterMat: THREE.MeshStandardMaterial;
    aeratorMesh: THREE.InstancedMesh;
  } {
    // Merge BOTH IPL Pond Complexes (6 basins) + Perimeter Drainage & Leachate Canals into 1 draw call!
    const waterParts: THREE.BufferGeometry[] = [];

    const basinParts: Array<{
      geo: THREE.BufferGeometry;
      color: string;
      px: number;
      py: number;
      pz: number;
      rx: number;
      ry: number;
    }> = [];

    for (let c = 0; c < IPL_COMPLEXES.length; c++) {
      const comp = IPL_COMPLEXES[c];
      for (let b = 0; b < comp.basins.length; b++) {
        const basin = comp.basins[b];
        const [wx, wz] = localToWorld(comp.cx, comp.cz, comp.rotY, basin.lx, basin.lz);
        basinParts.push({
          geo: new THREE.PlaneGeometry(comp.basinW, comp.basinD),
          color: basin.color,
          px: wx,
          py: 0.52,
          pz: wz,
          rx: -Math.PI / 2,
          ry: comp.rotY,
        });
      }
    }
    waterParts.push(buildVertexColoredMerged(basinParts));

    // Perimeter Drainage Channels & Leachate Canals (#0ea5e9) tracing just inside West, North & East boundary
    const northEastWestCanal: ReadonlyArray<readonly [number, number]> = [
      [-80, 4],
      [-88, -14],
      [-79, -58],
      [-22, -43],
      [46, -60],
      [64, -37],
      [96, -35],
      [96, 15],
      [74, 15],
      [66, 15],
    ];
    const southWestCanal: ReadonlyArray<readonly [number, number]> = [
      [-79, 12],
      [-65, 51],
      [-45, 60],
      [-25, 52],
    ];

    waterParts.push(buildPolylineRibbon(northEastWestCanal, 0.85, 0.13, '#0ea5e9', 0.08));
    waterParts.push(buildPolylineRibbon(southWestCanal, 0.72, 0.13, '#0ea5e9', 0.08));

    const mergedWaterGeo = mergeGeometries(waterParts, false);
    for (let i = 0; i < waterParts.length; i++) {
      waterParts[i].dispose();
    }
    if (!mergedWaterGeo) {
      throw new Error('Failed to merge water geometry');
    }
    this.trackGeo(mergedWaterGeo);

    const waterMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: '#ffffff',
        vertexColors: true,
        roughness: 0.16,
        metalness: 0.34,
        emissive: '#0e7490',
        emissiveIntensity: 0.16,
        side: THREE.DoubleSide,
      }),
    );

    const waterMesh = new THREE.Mesh(mergedWaterGeo, waterMat);
    waterMesh.receiveShadow = true;
    waterMesh.name = 'TPSTWaterAndCanals';
    this.group.add(waterMesh);

    // 6 rotating aerator foam rings across both South & East IPL complexes (1 InstancedMesh = 1 draw call)
    const aeratorGeo = this.trackGeo(
      buildVertexColoredMerged([
        { geo: new THREE.TorusGeometry(1.15, 0.14, 6, 16), color: '#cffafe', rx: Math.PI / 2 },
        { geo: new THREE.TorusGeometry(0.62, 0.09, 6, 12), color: '#f0fdfa', rx: Math.PI / 2, py: 0.04 },
        { geo: new THREE.CylinderGeometry(0.24, 0.3, 0.32, 8), color: '#f97316', py: 0.12 },
      ]),
    );
    const aeratorMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: '#ffffff',
        vertexColors: true,
        roughness: 0.35,
        metalness: 0.1,
      }),
    );

    const aeratorMesh = new THREE.InstancedMesh(aeratorGeo, aeratorMat, AERATOR_SPOTS.length);
    for (let i = 0; i < AERATOR_SPOTS.length; i++) {
      const spot = AERATOR_SPOTS[i];
      _dummy.position.set(spot.x, 0.56, spot.z);
      _dummy.rotation.set(0, i * 1.05, 0);
      _dummy.scale.set(1, 1, 1);
      _dummy.updateMatrix();
      aeratorMesh.setMatrixAt(i, _dummy.matrix);
    }
    aeratorMesh.instanceMatrix.needsUpdate = true;
    aeratorMesh.name = 'IPLAeratorRings';
    this.group.add(aeratorMesh);

    return { waterMat, aeratorMesh };
  }

  private buildSurroundingHills(): THREE.Mesh {
    // Soft rolling tropical green Bekasi hills outside the red TPST perimeter (1 merged mesh = 1 draw call)
    const hillSpecs: Array<[number, number, number, number, number, string]> = [
      // North rolling green ridge
      [-92, -88, 28, 7.5, 22, '#5c9144'],
      [-28, -82, 34, 8.2, 20, '#62984a'],
      [42, -92, 36, 9.0, 22, '#588c40'],
      [112, -74, 30, 8.5, 24, '#63994b'],
      // East hills (Sumur Batu)
      [136, -26, 26, 7.8, 30, '#5a8f42'],
      [132, 30, 28, 7.2, 28, '#669c4e'],
      // South hills (Ciketing Udik)
      [78, 86, 30, 6.8, 22, '#5e9346'],
      [6, 90, 34, 6.5, 20, '#649a4c'],
      [-68, 88, 32, 7.2, 22, '#5a8f42'],
      // West hills (Cikiwul)
      [-132, -46, 26, 7.5, 28, '#619649'],
      [-130, 48, 28, 6.8, 26, '#5c9144'],
    ];

    const parts = hillSpecs.map(([px, pz, rx, ry, rz, color]) => ({
      geo: new THREE.SphereGeometry(1, 12, 8, 0, Math.PI * 2, 0, Math.PI * 0.5),
      color,
      px,
      py: -0.2,
      pz,
      sx: rx,
      sy: ry,
      sz: rz,
    }));

    const merged = this.trackGeo(buildVertexColoredMerged(parts));
    const mat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: '#ffffff',
        vertexColors: true,
        roughness: 0.94,
        metalness: 0.02,
      }),
    );

    const hills = new THREE.Mesh(merged, mat);
    hills.receiveShadow = true;
    hills.name = 'BekasiSurroundingHills';
    this.group.add(hills);
    return hills;
  }

  private buildBekasiTreeline(): THREE.InstancedMesh {
    // Merged tropical trunk + lush canopy = 1 InstancedMesh = 1 draw call for all ~220 trees!
    const treeGeo = this.trackGeo(
      buildVertexColoredMerged([
        { geo: new THREE.CylinderGeometry(0.28, 0.44, 5.4, 6), color: '#7c5d49', py: 2.65 },
        {
          geo: new THREE.DodecahedronGeometry(2.8, 0),
          color: '#2f8544',
          py: 6.0,
          sx: 1.24,
          sy: 0.84,
          sz: 1.18,
        },
      ]),
    );
    const treeMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: '#ffffff',
        vertexColors: true,
        roughness: 0.84,
      }),
    );

    const placements: Array<[number, number, number]> = [];

    // Deterministic ring of lush tropical greenbelts around Cikiwul (W), Ciketing Udik (S), Sumur Batu (E), & North
    for (let i = 0; i < 240; i++) {
      const ring = i % 3;
      const angle = (i / 240) * Math.PI * 2 + ring * 0.09;
      const radX = 104 + ring * 18 + ((i * 19) % 13);
      const radZ = 68 + ring * 14 + ((i * 23) % 11);
      const x = Math.cos(angle) * radX + 4;
      const z = Math.sin(angle) * radZ;

      // Keep West Cikiwul entrance road clear (z ≈ 8..10, x < -82)
      const onWestRoad = x < -80 && Math.abs(z - 9.5) < 6.5;
      if (!onWestRoad && !isInsidePolygon(x, z, TPST_BOUNDARY_POLY, 5.0)) {
        placements.push([x, z, 0.85 + ((i * 11) % 8) * 0.08]);
      }
    }

    const trees = new THREE.InstancedMesh(treeGeo, treeMat, placements.length);
    for (let i = 0; i < placements.length; i++) {
      const [x, z, sc] = placements[i];
      _dummy.position.set(x, 0, z);
      _dummy.rotation.set(0.03 * ((i % 3) - 1), i * 0.85, 0.03 * ((i % 2) - 0.5));
      _dummy.scale.set(sc, sc, sc);
      _dummy.updateMatrix();
      trees.setMatrixAt(i, _dummy.matrix);

      _tmpCol.setHSL(0.32 + ((i % 5) - 2) * 0.018, 0.16, 0.88 + (i % 4) * 0.03);
      trees.setColorAt(i, _tmpCol);
    }
    trees.instanceMatrix.needsUpdate = true;
    if (trees.instanceColor) trees.instanceColor.needsUpdate = true;
    trees.name = 'BekasiTropicalTreeline';
    this.group.add(trees);
    return trees;
  }

  private buildBekasiHouses(): THREE.InstancedMesh {
    // Low-poly Bekasi neighborhood houses: cream walls + pitched terracotta roof (1 InstancedMesh = 1 draw call!)
    const houseGeo = this.trackGeo(
      buildVertexColoredMerged([
        { geo: new THREE.BoxGeometry(3.8, 2.4, 3.2), color: '#f1ede4', py: 1.2 },
        {
          geo: new THREE.ConeGeometry(3.2, 1.6, 4),
          color: '#c2410c',
          py: 3.15,
          ry: Math.PI / 4,
          sx: 1.08,
          sz: 0.94,
        },
      ]),
    );
    const houseMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: '#ffffff',
        vertexColors: true,
        roughness: 0.82,
      }),
    );

    const clusters: Array<[number, number, number, number]> = [];

    // 1. Cikiwul Village (West, outside red boundary, north & south of West Entrance Road)
    for (let gx = 0; gx < 5; gx++) {
      for (let gz = 0; gz < 8; gz++) {
        const x = -132 + gx * 7.2 + (gz % 2) * 1.4;
        const z = -34 + gz * 10.5 + (gx % 2) * 1.2;
        const onWestRoad = Math.abs(z - 9.5) < 7.0;
        if (!onWestRoad && !isInsidePolygon(x, z, TPST_BOUNDARY_POLY, 6.5)) {
          clusters.push([x, z, ((gx + gz) % 3 - 1) * 0.14, 0.9 + ((gx * 3 + gz) % 4) * 0.1]);
        }
      }
    }

    // 2. Ciketing Udik Village (South, outside red boundary)
    for (let gx = 0; gx < 12; gx++) {
      for (let gz = 0; gz < 3; gz++) {
        const x = -64 + gx * 11.2 + (gz % 2) * 2.1;
        const z = 71 + gz * 7.8 + (gx % 2) * 1.5;
        if (!isInsidePolygon(x, z, TPST_BOUNDARY_POLY, 6.5)) {
          clusters.push([x, z, ((gx + gz) % 2) * 0.16 - 0.08, 0.88 + ((gx + gz * 2) % 4) * 0.1]);
        }
      }
    }

    // 3. Sumur Batu Village (East, outside red boundary)
    for (let gx = 0; gx < 4; gx++) {
      for (let gz = 0; gz < 9; gz++) {
        const x = 109 + gx * 7.5 + (gz % 2) * 1.6;
        const z = -42 + gz * 11.0 + (gx % 2) * 1.4;
        if (!isInsidePolygon(x, z, TPST_BOUNDARY_POLY, 6.5)) {
          clusters.push([x, z, ((gx + gz) % 3 - 1) * 0.12, 0.92 + ((gx * 2 + gz) % 4) * 0.1]);
        }
      }
    }

    const houses = new THREE.InstancedMesh(houseGeo, houseMat, clusters.length);
    const roofTints = ['#ffffff', '#fed7aa', '#fde68a', '#fecaca'];
    for (let i = 0; i < clusters.length; i++) {
      const [x, z, ry, sc] = clusters[i];
      _dummy.position.set(x, 0, z);
      _dummy.rotation.set(0, ry, 0);
      _dummy.scale.set(sc, sc * (0.9 + (i % 3) * 0.1), sc);
      _dummy.updateMatrix();
      houses.setMatrixAt(i, _dummy.matrix);

      _tmpCol.set(roofTints[i % roofTints.length]);
      houses.setColorAt(i, _tmpCol);
    }
    houses.castShadow = true;
    houses.receiveShadow = true;
    houses.instanceMatrix.needsUpdate = true;
    if (houses.instanceColor) houses.instanceColor.needsUpdate = true;
    houses.name = 'BekasiHousesInstanced';
    this.group.add(houses);
    return houses;
  }

  private buildBuriedTreasures(): THREE.MeshStandardMaterial {
    // Three glinting #22 E-Waste treasures resting near ZONA 1 floor (1 InstancedMesh = 1 draw call)
    const spots: Array<{ x: number; z: number; rotY: number; rotX: number }> = [
      { x: -61.0, z: -27.5, rotY: 0.42, rotX: -0.14 },
      { x: -54.5, z: -31.8, rotY: -0.35, rotX: -0.1 },
      { x: -48.2, z: -28.0, rotY: 0.68, rotX: -0.16 },
    ];

    const boardGeo = this.trackGeo(
      buildVertexColoredMerged([
        { geo: new THREE.BoxGeometry(0.95, 0.22, 0.62), color: '#4f46e5' },
        { geo: new THREE.BoxGeometry(0.45, 0.08, 0.34), color: '#facc15', px: 0.06, py: 0.12, pz: 0.02 },
      ]),
    );
    const boardMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: '#ffffff',
        vertexColors: true,
        roughness: 0.25,
        metalness: 0.78,
        emissive: '#eab308',
        emissiveIntensity: 0.35,
      }),
    );

    const teaserInst = new THREE.InstancedMesh(boardGeo, boardMat, spots.length);
    for (let i = 0; i < spots.length; i++) {
      const s = spots[i];
      _dummy.position.set(s.x, 0.14, s.z);
      _dummy.rotation.set(s.rotX, s.rotY, 0.08 * (i - 1));
      _dummy.scale.set(1, 1, 1);
      _dummy.updateMatrix();
      teaserInst.setMatrixAt(i, _dummy.matrix);
    }
    teaserInst.castShadow = true;
    teaserInst.receiveShadow = true;
    teaserInst.userData = { isDepthTeaser: true };
    teaserInst.instanceMatrix.needsUpdate = true;

    this.group.add(teaserInst);
    this.teaserMeshes.push(teaserInst);
    return boardMat;
  }

  /** Quality preset hook: trims distant hills, treeline & villages on low quality. */
  public setQuality(preset: QualityPreset): void {
    const showContext = preset !== 'low';
    this.hillsMesh.visible = showContext;
    this.treelineMesh.visible = showContext;
    this.bekasiHousesMesh.visible = showContext;
  }

  /** Retained as a no-op for API compatibility — real mountain recession is physical! */
  public updateDeformation(_totalClearedKg: number): void {
    // No fake mesh to deform: the real trash objects physically collapse as excavated.
  }

  /**
   * Animates buried #22 E-Waste glint pulse, rotating 6-basin South & East IPL aerators,
   * red boundary subtle glow, and night gantry sign glow. Zero per-frame heap allocations!
   */
  public update(timeSec: number, nightFactor = 0): void {
    this.teaserMat.emissiveIntensity = 0.28 + Math.sin(timeSec * 4.2) * 0.24;
    this.waterMat.emissiveIntensity = 0.16 + Math.sin(timeSec * 1.8) * 0.04 + nightFactor * 0.14;
    this.boundaryMat.emissiveIntensity = 0.42 + Math.sin(timeSec * 2.2) * 0.1 + nightFactor * 0.35;
    this.gantrySignMat.emissiveIntensity = 0.2 + nightFactor * 0.75;

    // Smoothly rotate & pulse all 6 IPL leachate pond aerator foam rings (South + East complexes)
    for (let i = 0; i < AERATOR_SPOTS.length; i++) {
      const spot = AERATOR_SPOTS[i];
      const pulse = 0.94 + Math.sin(timeSec * 2.8 + i * 1.35) * 0.09;
      _dummy.position.set(spot.x, 0.56, spot.z);
      _dummy.rotation.set(0, timeSec * (0.9 + (i % 3) * 0.16) + i * 1.05, 0);
      _dummy.scale.set(pulse, 1, pulse);
      _dummy.updateMatrix();
      this.aeratorMesh.setMatrixAt(i, _dummy.matrix);
    }
    this.aeratorMesh.instanceMatrix.needsUpdate = true;
  }

  public dispose(): void {
    for (const g of this.geometries) {
      g.dispose();
    }
    for (const m of this.materials) {
      m.dispose();
    }
    for (const t of this.texturesToDispose) {
      t.dispose();
    }
  }
}

/** Export alias preserved so existing imports never break. */
export { LandfillZoneBackdrop as BantarGebangMountain };
