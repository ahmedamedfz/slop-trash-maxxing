import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { QualityPreset } from '../sim/types';
import type { ProceduralTextureSet } from './textures';

// Preallocated scratch objects for zero-allocation update()
const _dummy = new THREE.Object3D();
const _tmpCol = new THREE.Color();

/**
 * Exact 1:1 True-Scale TPST Bantar Gebang Facility Boundary Polygon (110.3 Ha, 1.6 km E-W × 1.1 km N-S).
 * Scaled 6.5× from hectare denah: x ∈ [-598, 650], z ∈ [-416, 429].
 * North = -Z, South = +Z, West = -X, East = +X.
 */
const TPST_BOUNDARY_POLY: ReadonlyArray<readonly [number, number]> = [
  [-533, -403],
  [-143, -299],
  [312, -416],
  [429, -260],
  [650, -247],
  [650, 117],
  [494, 117],
  [299, 429],
  [-91, 364],
  [-299, 416],
  [-442, 351],
  [-533, 52],
  [-598, -91],
  [-533, -403],
];

/**
 * BOTH Leachate Treatment Pond Complexes (IPL / Kolam Lindi) at true 1:1 industrial scale:
 * 1) South IPL Complex: 3 bright blue-teal basins along South border below ZONA 2 (-98, 318)
 * 2) East IPL Complex: 3 bright blue-teal basins between ZONA 3, ZONA 4 & ZONA 5 (384, 85)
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
    cx: -98.0,
    cz: 318.0,
    rotY: 0.16,
    apronW: 118.0,
    apronD: 46.0,
    basinW: 34.0,
    basinD: 36.0,
    basins: [
      { lx: -37.0, lz: 0, color: '#0284c7' },
      { lx: 0.0, lz: 0, color: '#0891b2' },
      { lx: 37.0, lz: 0, color: '#06b6d4' },
    ],
  },
  {
    // East IPL Complex (between ZONA 3, ZONA 4, and ZONA 5, angled NW-SE)
    cx: 384.0,
    cz: 85.0,
    rotY: -0.52,
    apronW: 106.0,
    apronD: 42.0,
    basinW: 30.0,
    basinD: 33.0,
    basins: [
      { lx: -33.0, lz: 0, color: '#0284c7' },
      { lx: 0.0, lz: 0, color: '#0891b2' },
      { lx: 33.0, lz: 0, color: '#14b8a6' },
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

    // 2. Exact Internal Haul Road Network (Pass 1 curbs+junction caps + Pass 2 asphalt decks = 2 draw calls)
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

  private buildHaulRoadNetwork(textures: ProceduralTextureSet): void {
    // Exact 1:1 Internal Haul Road Network (10 m wide 2-lane haul roads) — ZERO overlap with WORLD_ZONES, ZERO z-fighting
    const roadPolylines: Array<{
      pts: ReadonlyArray<readonly [number, number]>;
      halfWidth: number;
      closed?: boolean;
    }> = [
      // 1. West Entrance Road
      {
        pts: [
          [-740, 62],
          [-533, 52],
          [-507, 39],
        ],
        halfWidth: 5.0,
      },
      // 2. ZONA 1 Truck Spur
      {
        pts: [
          [-507, 39],
          [-494, 8],
          [-470, -18],
          [-452, -32],
        ],
        halfWidth: 5.0,
      },
      // 3. Central Diagonal Haul Road
      {
        pts: [
          [-507, 39],
          [-273, -26],
          [-169, -78],
          [13, 13],
          [78, 104],
        ],
        halfWidth: 5.0,
      },
      // 4. ZONA 4 Perimeter Loop
      {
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
      // 5. East Branch
      {
        pts: [
          [286, 26],
          [403, -104],
          [429, -234],
        ],
        halfWidth: 5.0,
      },
      // 6. West-South Service Road (cleanly EAST/NORTH of the 6 facilities in WORLD_ZONES)
      {
        pts: [
          [-507, 39],
          [-472, 96],
          [-462, 140],
          [-452, 184],
          [-438, 228],
          [-418, 270],
          [-386, 304],
          [-170, 338],
        ],
        halfWidth: 5.0,
      },
    ];

    // Pass 1: ALL road curb shoulders at y = 0.080 + clean flat circular junction caps at y = 0.098
    // Rendered with vertex-colored material (NO asphalt yellow-stripe map) so NO curb or yellow dash cuts across junctions!
    const curbAndCapGeos: THREE.BufferGeometry[] = [];
    for (let i = 0; i < roadPolylines.length; i++) {
      const seg = roadPolylines[i];
      curbAndCapGeos.push(
        buildPolylineRibbon(
          seg.pts,
          seg.halfWidth + 0.85,
          0.08 + i * 0.0002,
          '#c8a96e',
          0.05,
          seg.closed ?? false,
        ),
      );
    }

    // Junction hub nodes: [x, z, asphaltCapRadius]
    const junctions: ReadonlyArray<readonly [number, number, number]> = [
      [-507, 39, 6.5], // 4-way West Entrance / ZONA 1 Spur / Central Diagonal / West-South Service hub
      [78, 104, 6.5], // Central Diagonal / ZONA 4 Loop T-junction
      [286, 26, 6.5], // ZONA 4 Loop / East Branch T-junction
    ];
    const capParts: Array<{
      geo: THREE.BufferGeometry;
      color: string;
      px: number;
      py: number;
      pz: number;
    }> = [];
    for (let i = 0; i < junctions.length; i++) {
      const [jx, jz, jr] = junctions[i];
      // Rounded curb apron beneath junction (y = 0.0815)
      capParts.push({
        geo: new THREE.CylinderGeometry(jr + 0.85, jr + 0.85, 0.006, 24),
        color: '#c8a96e',
        px: jx,
        py: 0.0815,
        pz: jz,
      });
      // Solid flat asphalt junction cap (#333a40, NO yellow stripe) cleanly covering intersections at y = 0.098
      capParts.push({
        geo: new THREE.CylinderGeometry(jr, jr, 0.006, 24),
        color: '#333a40',
        px: jx,
        py: 0.098,
        pz: jz,
      });
    }
    curbAndCapGeos.push(buildVertexColoredMerged(capParts));

    const mergedCurbsAndCaps = mergeGeometries(curbAndCapGeos, false);
    for (let i = 0; i < curbAndCapGeos.length; i++) {
      curbAndCapGeos[i].dispose();
    }
    if (!mergedCurbsAndCaps) {
      throw new Error('Failed to merge haul road curbs and junction caps');
    }
    this.trackGeo(mergedCurbsAndCaps);

    const curbCapMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: '#ffffff',
        vertexColors: true,
        roughness: 0.88,
        metalness: 0.04,
        side: THREE.FrontSide,
      }),
    );
    const curbCapMesh = new THREE.Mesh(mergedCurbsAndCaps, curbCapMat);
    curbCapMesh.receiveShadow = true;
    curbCapMesh.name = 'TPSTHaulRoadCurbsAndJunctions';
    this.group.add(curbCapMesh);

    // Pass 2: ALL asphalt decks at y = 0.095 (micro-staggered by 0.0003 so deck edges never z-fight)
    const deckGeos: THREE.BufferGeometry[] = [];
    for (let i = 0; i < roadPolylines.length; i++) {
      const seg = roadPolylines[i];
      deckGeos.push(
        buildPolylineRibbon(
          seg.pts,
          seg.halfWidth,
          0.095 + i * 0.0003,
          '#cbd5e1',
          0.08,
          seg.closed ?? false,
        ),
      );
    }

    const mergedDecks = mergeGeometries(deckGeos, false);
    for (let i = 0; i < deckGeos.length; i++) {
      deckGeos[i].dispose();
    }
    if (!mergedDecks) {
      throw new Error('Failed to merge haul road asphalt decks');
    }
    this.trackGeo(mergedDecks);

    const roadMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: '#ffffff',
        map: textures.asphaltAlbedo,
        vertexColors: true,
        roughness: 0.84,
        metalness: 0.04,
        side: THREE.FrontSide,
      }),
    );

    const roadMesh = new THREE.Mesh(mergedDecks, roadMat);
    roadMesh.receiveShadow = true;
    roadMesh.name = 'TPSTHaulRoadNetwork';
    this.group.add(roadMesh);
  }

  private buildRedBoundaryPerimeter(): THREE.MeshStandardMaterial {
    // Exact Red TPST Facility Boundary Polygon (110.3 Ha, #dc2626, halfWidth = 5.5m so visible from ground & y = 1450m aerial)
    const ribbonGeo = this.trackGeo(
      buildPolylineRibbon(TPST_BOUNDARY_POLY, 5.5, 0.22, '#dc2626', 0.02, true),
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

    // --- Main Entrance & Weighbridge Gantry near (-507, 39) along West Entrance Road ---
    // Entrance road runs W->E from (-533, 52) -> (-507, 39) (heading angle = 0.4636 rad)
    const gateX = -520.0;
    const gateZ = 45.5;
    const gateRot = 0.4636;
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

    // Heavy steel weighbridge deck plate flush on 10m entrance road
    placeGateBox(-3.5, 0.1, 0, 9.0, 0.16, 5.6, '#475569');
    // Amber safety curbs flanking weighbridge
    placeGateBox(-3.5, 0.22, -3.0, 9.4, 0.3, 0.32, '#f59e0b');
    placeGateBox(-3.5, 0.22, 3.0, 9.4, 0.3, 0.32, '#f59e0b');
    // Concrete approach ramps
    placeGateBox(-8.5, 0.06, 0, 1.2, 0.12, 5.8, '#94a3b8');
    placeGateBox(1.5, 0.06, 0, 1.2, 0.12, 5.8, '#94a3b8');
    // Pos Timbang control kiosk (south side of weighbridge, clear of road & facilities)
    placeGateBox(-3.2, 1.6, 7.2, 4.2, 3.2, 2.8, '#e2e8f0');
    placeGateBox(-3.2, 3.35, 7.2, 4.8, 0.3, 3.3, '#0284c7');
    placeGateBox(-3.2, 2.0, 5.75, 2.6, 1.1, 0.12, '#38bdf8');
    // Overhead Entrance Gantry Arch spanning the 10m West Entrance Road
    placeGateBox(2.0, 3.8, -5.8, 0.65, 7.6, 0.65, '#0284c7'); // North gantry leg
    placeGateBox(2.0, 3.8, 5.8, 0.65, 7.6, 0.65, '#0284c7'); // South gantry leg
    placeGateBox(2.0, 0.4, -5.8, 1.25, 0.8, 1.25, '#cbd5e1');
    placeGateBox(2.0, 0.4, 5.8, 1.25, 0.8, 1.25, '#cbd5e1');
    placeGateBox(2.0, 7.5, 0, 0.65, 0.58, 12.6, '#f97316'); // Top orange truss beam
    placeGateBox(2.0, 6.4, 0, 0.4, 0.28, 11.8, '#facc15'); // Lower cross brace

    // --- BOTH IPL Leachate Pond Complexes (South IPL & East IPL concrete aprons + raised rims) ---
    for (let c = 0; c < IPL_COMPLEXES.length; c++) {
      const comp = IPL_COMPLEXES[c];
      // Shared concrete apron deck
      boxes.push([comp.cx, 0.22, comp.cz, comp.apronW, 0.44, comp.apronD, comp.rotY, '#cbd5e1']);

      // Raised concrete walls around each of the 3 basins
      const halfW = comp.basinW * 0.5 + 0.65;
      const halfD = comp.basinD * 0.5 + 0.65;
      for (let b = 0; b < comp.basins.length; b++) {
        const basin = comp.basins[b];
        const [nX, nZ] = localToWorld(comp.cx, comp.cz, comp.rotY, basin.lx, basin.lz - halfD);
        const [sX, sZ] = localToWorld(comp.cx, comp.cz, comp.rotY, basin.lx, basin.lz + halfD);
        const [wX, wZ] = localToWorld(comp.cx, comp.cz, comp.rotY, basin.lx - halfW, basin.lz);
        const [eX, eZ] = localToWorld(comp.cx, comp.cz, comp.rotY, basin.lx + halfW, basin.lz);
        boxes.push([nX, 0.68, nZ, comp.basinW + 1.8, 1.0, 1.3, comp.rotY, '#94a3b8']);
        boxes.push([sX, 0.68, sZ, comp.basinW + 1.8, 1.0, 1.3, comp.rotY, '#94a3b8']);
        boxes.push([wX, 0.68, wZ, 1.3, 1.0, comp.basinD + 1.8, comp.rotY, '#94a3b8']);
        boxes.push([eX, 0.68, eZ, 1.3, 1.0, comp.basinD + 1.8, comp.rotY, '#94a3b8']);
      }
    }

    // --- Distant atmospheric Bekasi / Jakarta skyline blocks along far North horizon ---
    for (let i = 0; i < 20; i++) {
      const x = -920 + i * 98 + ((i * 11) % 5) * 8;
      const z = -820 - (i % 3) * 58;
      const w = 28 + ((i * 7) % 5) * 9;
      const h = 48 + ((i * 13) % 9) * 12;
      const d = 26 + ((i * 5) % 3) * 8;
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

    const signGeo = this.trackGeo(new THREE.PlaneGeometry(10.8, 2.3));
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
    const [sx, sz] = localToWorld(-520.0, 45.5, 0.4636, 2.0, 0);
    signMesh.position.set(sx, 7.0, sz);
    // Face West/East along the entrance road
    signMesh.rotation.y = Math.PI / 2 + 0.4636;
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
      rz: number;
    }> = [];

    for (let c = 0; c < IPL_COMPLEXES.length; c++) {
      const comp = IPL_COMPLEXES[c];
      for (let b = 0; b < comp.basins.length; b++) {
        const basin = comp.basins[b];
        const [wx, wz] = localToWorld(comp.cx, comp.cz, comp.rotY, basin.lx, basin.lz);
        // Flat BoxGeometry rotated ONLY around Y so all 6 blue leachate surfaces sit 100% flat inside concrete walls
        basinParts.push({
          geo: new THREE.BoxGeometry(comp.basinW - 0.8, 0.14, comp.basinD - 0.8),
          color: basin.color,
          px: wx,
          py: 0.72,
          pz: wz,
          rx: 0,
          ry: comp.rotY,
          rz: 0,
        });
      }
    }
    waterParts.push(buildVertexColoredMerged(basinParts));

    // Perimeter Drainage Channels & Leachate Canals (#0ea5e9, halfWidth = 4.5m) tracing inside West, North & East boundary
    const northEastWestCanal: ReadonlyArray<readonly [number, number]> = [
      [-520, 26],
      [-572, -91],
      [-513.5, -377],
      [-143, -279.5],
      [299, -390],
      [416, -240.5],
      [624, -227.5],
      [624, 97.5],
      [481, 97.5],
      [429, 97.5],
    ];
    const southWestCanal: ReadonlyArray<readonly [number, number]> = [
      [-513.5, 78],
      [-422.5, 331.5],
      [-292.5, 390],
      [-162.5, 338],
    ];

    waterParts.push(buildPolylineRibbon(northEastWestCanal, 4.5, 0.16, '#0ea5e9', 0.03));
    waterParts.push(buildPolylineRibbon(southWestCanal, 4.5, 0.16, '#0ea5e9', 0.03));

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
        { geo: new THREE.TorusGeometry(3.8, 0.42, 6, 18), color: '#cffafe', rx: Math.PI / 2 },
        { geo: new THREE.TorusGeometry(2.1, 0.28, 6, 14), color: '#f0fdfa', rx: Math.PI / 2, py: 0.1 },
        { geo: new THREE.CylinderGeometry(0.82, 1.0, 0.85, 8), color: '#f97316', py: 0.35 },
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
      _dummy.position.set(spot.x, 0.84, spot.z);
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
    // Soft rolling tropical green Bekasi hills outside the 1.6 km × 1.1 km red TPST perimeter (radius ~750..1250m)
    const hillSpecs: Array<[number, number, number, number, number, string]> = [
      // North rolling green ridge
      [-620, -640, 195, 34, 150, '#5c9144'],
      [-180, -610, 230, 38, 145, '#62984a'],
      [280, -670, 245, 42, 155, '#588c40'],
      [740, -540, 210, 36, 165, '#63994b'],
      // East hills (Sumur Batu)
      [960, -180, 185, 36, 210, '#5a8f42'],
      [920, 210, 195, 32, 195, '#669c4e'],
      // South hills (Ciketing Udik)
      [540, 620, 210, 30, 155, '#5e9346'],
      [40, 650, 235, 28, 145, '#649a4c'],
      [-460, 640, 220, 32, 155, '#5a8f42'],
      // West hills (Cikiwul)
      [-910, -320, 185, 34, 195, '#619649'],
      [-890, 340, 195, 30, 185, '#5c9144'],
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
    for (let i = 0; i < 360; i++) {
      const ring = i % 3;
      const angle = (i / 360) * Math.PI * 2 + ring * 0.09;
      const radX = 720 + ring * 135 + ((i * 37) % 85);
      const radZ = 480 + ring * 105 + ((i * 41) % 75);
      const x = Math.cos(angle) * radX + 25;
      const z = Math.sin(angle) * radZ;

      // Keep West Cikiwul entrance road clear (z ≈ 52..65, x < -530)
      const onWestRoad = x < -520 && Math.abs(z - 58) < 28;
      if (!onWestRoad && !isInsidePolygon(x, z, TPST_BOUNDARY_POLY, 28.0)) {
        placements.push([x, z, 2.2 + ((i * 11) % 8) * 0.25]);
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
    for (let gx = 0; gx < 6; gx++) {
      for (let gz = 0; gz < 10; gz++) {
        const x = -860 + gx * 42 + (gz % 2) * 10;
        const z = -260 + gz * 62 + (gx % 2) * 9;
        const onWestRoad = Math.abs(z - 58) < 34;
        if (!onWestRoad && !isInsidePolygon(x, z, TPST_BOUNDARY_POLY, 36.0)) {
          clusters.push([x, z, ((gx + gz) % 3 - 1) * 0.14, 2.4 + ((gx * 3 + gz) % 4) * 0.35]);
        }
      }
    }

    // 2. Ciketing Udik Village (South, outside red boundary)
    for (let gx = 0; gx < 14; gx++) {
      for (let gz = 0; gz < 4; gz++) {
        const x = -430 + gx * 68 + (gz % 2) * 14;
        const z = 470 + gz * 44 + (gx % 2) * 10;
        if (!isInsidePolygon(x, z, TPST_BOUNDARY_POLY, 36.0)) {
          clusters.push([x, z, ((gx + gz) % 2) * 0.16 - 0.08, 2.3 + ((gx + gz * 2) % 4) * 0.35]);
        }
      }
    }

    // 3. Sumur Batu Village (East, outside red boundary)
    for (let gx = 0; gx < 5; gx++) {
      for (let gz = 0; gz < 10; gz++) {
        const x = 710 + gx * 45 + (gz % 2) * 12;
        const z = -290 + gz * 66 + (gx % 2) * 10;
        if (!isInsidePolygon(x, z, TPST_BOUNDARY_POLY, 36.0)) {
          clusters.push([x, z, ((gx + gz) % 3 - 1) * 0.12, 2.4 + ((gx * 2 + gz) % 4) * 0.35]);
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
    // Three glinting #22 E-Waste treasures resting near ZONA 1 active dump toe (-452, -32)
    const spots: Array<{ x: number; z: number; rotY: number; rotX: number }> = [
      { x: -446.0, z: -42.0, rotY: 0.42, rotX: -0.14 },
      { x: -438.0, z: -48.0, rotY: -0.35, rotX: -0.1 },
      { x: -432.0, z: -38.0, rotY: 0.68, rotX: -0.16 },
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
  public update(timeSec: number, nightFactor = 0, camX?: number, camZ?: number): void {
    this.teaserMat.emissiveIntensity = 0.28 + Math.sin(timeSec * 4.2) * 0.24;
    this.waterMat.emissiveIntensity = 0.16 + Math.sin(timeSec * 1.8) * 0.04 + nightFactor * 0.14;
    this.boundaryMat.emissiveIntensity = 0.42 + Math.sin(timeSec * 2.2) * 0.1 + nightFactor * 0.35;
    this.gantrySignMat.emissiveIntensity = 0.2 + nightFactor * 0.75;

    // Animation culling: only spin IPL aerators when camera is within 450m of an IPL complex (or aerial)
    let anyAeratorUpdated = false;
    for (let i = 0; i < AERATOR_SPOTS.length; i++) {
      const spot = AERATOR_SPOTS[i];
      if (camX !== undefined && camZ !== undefined) {
        const dx = spot.x - camX;
        const dz = spot.z - camZ;
        if (dx * dx + dz * dz > 450 * 450) continue;
      }
      const pulse = 0.94 + Math.sin(timeSec * 2.8 + i * 1.35) * 0.09;
      _dummy.position.set(spot.x, 0.84, spot.z);
      _dummy.rotation.set(0, timeSec * (0.9 + (i % 3) * 0.16) + i * 1.05, 0);
      _dummy.scale.set(pulse, 1, pulse);
      _dummy.updateMatrix();
      this.aeratorMesh.setMatrixAt(i, _dummy.matrix);
      anyAeratorUpdated = true;
    }
    if (anyAeratorUpdated) {
      this.aeratorMesh.instanceMatrix.needsUpdate = true;
    }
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
