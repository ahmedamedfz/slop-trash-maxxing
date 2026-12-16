import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { QualityPreset } from '../sim/types';
import type { ProceduralTextureSet } from './textures';

// Preallocated scratch objects for zero-allocation update()
const _dummy = new THREE.Object3D();
const _tmpCol = new THREE.Color();

// TPST Bantar Gebang 1:1 North-South hourglass/boot perimeter polygon (North = -Z, East = +X)
const TPST_BOUNDARY_POLY: ReadonlyArray<readonly [number, number]> = [
  [-19, -28],
  [14, -28],
  [17, -8],
  [15, 10],
  [18, 24],
  [12, 35],
  [-4, 35],
  [-14, 24],
  [-19, 8],
  [-22, -14],
  [-19, -28],
];

// South-West 4-Basin Angled Blue-Teal Leachate Treatment Ponds (IPL / Kolam Lindi)
// Located accurately at x = -13..-4, z = +14..+24, angled slightly NE-SW
const IPL_CENTER_X = -8.5;
const IPL_CENTER_Z = 19.0;
const IPL_ROT_Y = 0.22;
const IPL_COS = Math.cos(IPL_ROT_Y);
const IPL_SIN = Math.sin(IPL_ROT_Y);

const IPL_BASINS: ReadonlyArray<{ lx: number; lz: number; color: string }> = [
  { lx: -2.05, lz: -2.15, color: '#0284c7' }, // NW basin: deep aerated blue
  { lx: 2.05, lz: -2.15, color: '#0891b2' }, // NE basin: rich teal-blue
  { lx: -2.05, lz: 2.15, color: '#06b6d4' }, // SW basin: bright cyan
  { lx: 2.05, lz: 2.15, color: '#14b8a6' }, // SE basin: vibrant turquoise
];

function iplLocalToWorld(lx: number, lz: number): [number, number] {
  return [
    IPL_CENTER_X + lx * IPL_COS + lz * IPL_SIN,
    IPL_CENTER_Z - lx * IPL_SIN + lz * IPL_COS,
  ];
}

function evalRiverCenterX(z: number): number {
  return 24.0 + Math.sin(z * 0.085 + 0.4) * 2.3 + Math.cos(z * 0.17) * 0.85;
}

/**
 * Ray-casting point-in-polygon check so surrounding Bekasi trees & terracotta houses
 * are guaranteed to stay cleanly outside the TPST red boundary perimeter.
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
  // Also exclude points within `margin` meters of any perimeter edge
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
 * Builds a flat non-indexed vertex-colored ribbon along a 2D polyline in the XZ plane.
 * Used for haul roads, yellow curbs, the TPST red boundary perimeter, and the East River.
 */
function buildPolylineRibbon(
  points: ReadonlyArray<readonly [number, number]>,
  halfWidth: number,
  y: number,
  colorHex: string,
  uvScale = 0.14,
): THREE.BufferGeometry {
  const segCount = points.length - 1;
  const vertCount = segCount * 6;
  const positions = new Float32Array(vertCount * 3);
  const normals = new Float32Array(vertCount * 3);
  const uvs = new Float32Array(vertCount * 2);
  const colors = new Float32Array(vertCount * 3);

  _tmpCol.set(colorHex);

  // Precompute smoothed vertex normals (miter-clamped perpendiculars) for seamless corners
  const leftPts: Array<[number, number]> = [];
  const rightPts: Array<[number, number]> = [];
  const cumLen: number[] = [0];

  for (let i = 0; i < points.length; i++) {
    const [cx, cz] = points[i];
    if (i > 0) {
      cumLen.push(cumLen[i - 1] + Math.hypot(cx - points[i - 1][0], cz - points[i - 1][1]));
    }

    let tx = 0;
    let tz = 0;
    if (i > 0) {
      const dx = cx - points[i - 1][0];
      const dz = cz - points[i - 1][1];
      const len = Math.hypot(dx, dz) || 1;
      tx += dx / len;
      tz += dz / len;
    }
    if (i < points.length - 1) {
      const dx = points[i + 1][0] - cx;
      const dz = points[i + 1][1] - cz;
      const len = Math.hypot(dx, dz) || 1;
      tx += dx / len;
      tz += dz / len;
    }
    const tLen = Math.hypot(tx, tz) || 1;
    const perpX = -tz / tLen;
    const perpZ = tx / tLen;

    leftPts.push([cx - perpX * halfWidth, cz - perpZ * halfWidth]);
    rightPts.push([cx + perpX * halfWidth, cz + perpZ * halfWidth]);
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

    // Counter-clockwise winding facing +Y so ribbons are visible from above!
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
 * 1:1 TPST Bantar Gebang Satellite Map & Landmarks (North = -Z, South = +Z, West = -X, East = +X):
 * - Zero fake mountain mesh (ZONA 1 mountain is 100% physical pickable trash objects!)
 * - Crisp glowing Red TPST Boundary Perimeter ribbon tracing the real hourglass/boot silhouette
 * - Yellow-Cream Primary Access & Perimeter Haul Road loop + Central Industrial Spine + SE Zone Loop
 * - West Main Entrance & Weighbridge (Jembatan Timbang) + Overhead Gantry Arch
 * - West-Side Small Retention Pond beside ZONA 1 + South-West 4-Basin Angled Blue-Teal IPL Ponds
 * - East Flank Winding Cileungsi / Cipicung River Branch flanked by lush tropical trees
 * - South-East ZONA 4 Distant Terraced Pad + Surrounding Bekasi (Ciketing Udik, Cikiwul, Sumur Batu)
 *   tropical tree belts & terracotta-roof neighborhood house clusters
 * Total draw calls: 10 (all batched into InstancedMeshes & merged BufferGeometries!).
 */
export class LandfillZoneBackdrop {
  public readonly group = new THREE.Group();
  public readonly groundPadMesh: THREE.Mesh;
  public readonly teaserMeshes: THREE.Object3D[] = [];

  private readonly geometries: THREE.BufferGeometry[] = [];
  private readonly materials: THREE.Material[] = [];
  private readonly texturesToDispose: THREE.Texture[] = [];

  private readonly treelineMesh: THREE.InstancedMesh;
  private readonly bekasiHousesMesh: THREE.InstancedMesh;
  private readonly aeratorMesh: THREE.InstancedMesh;
  private readonly waterMat: THREE.MeshStandardMaterial;
  private readonly boundaryMat: THREE.MeshStandardMaterial;
  private readonly teaserMat: THREE.MeshStandardMaterial;
  private readonly gantrySignMat: THREE.MeshStandardMaterial;

  constructor(textures: ProceduralTextureSet) {
    this.group.name = 'LandfillZoneBackdrop';

    // 1. Compacted sandy-brown TPST interior & ZONA 1 dumping pad (1 draw call)
    this.groundPadMesh = this.buildCompactedTPSTPad(textures);

    // 2. Yellow-Cream Primary Access & Perimeter Haul Road network with yellow curbs (1 draw call)
    this.buildHaulRoadNetwork(textures);

    // 3. Crisp glowing Red TPST Boundary Perimeter ribbon (#dc2626, y = 0.06) (1 draw call)
    this.boundaryMat = this.buildRedBoundaryPerimeter();

    // 4. All concrete/steel structures batched into 1 InstancedMesh (1 draw call):
    //    North retaining wall + pillars + fence + West Weighbridge + Overhead Gantry Arch +
    //    4-Basin Angled IPL concrete rims + West Pond rim + SE ZONA 4 Terraced Pad + Horizon Skyline
    this.buildBatchedStructures();

    // 5. Overhead Gantry Signboard ("TPST BANTARGEBANG · ZONA 1") (1 draw call)
    this.gantrySignMat = this.buildGantrySignboard();

    // 6. All water surfaces merged (4-Basin IPL Ponds + West Retention Pond + East Winding River) (1 draw call)
    //    + 4 rotating IPL aerator foam rings (1 draw call)
    const waterBuilt = this.buildWaterAndAerators();
    this.waterMat = waterBuilt.waterMat;
    this.aeratorMesh = waterBuilt.aeratorMesh;

    // 7. Surrounding Bekasi tropical trees flanking the East River, horizon & neighborhoods (1 draw call)
    this.treelineMesh = this.buildBekasiTreeline();

    // 8. Surrounding Bekasi terracotta-roof neighborhood house clusters (1 draw call)
    this.bekasiHousesMesh = this.buildBekasiHouses();

    // 9. Three glinting #22 E-Waste buried treasures beneath ZONA 1 (1 draw call)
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
    // Shape matching the iconic TPST Bantar Gebang interior polygon so the site reads unmistakably from above
    const shape = new THREE.Shape();
    for (let i = 0; i < TPST_BOUNDARY_POLY.length; i++) {
      const [x, z] = TPST_BOUNDARY_POLY[i];
      // Shape is in XY; after rotateX(-PI/2), shapeY maps to -Z, so use y = -z
      if (i === 0) shape.moveTo(x, -z);
      else shape.lineTo(x, -z);
    }

    const interiorGeo = new THREE.ShapeGeometry(shape);
    interiorGeo.rotateX(-Math.PI / 2);
    // Normalize UVs for tiled ground texture
    const posAttr = interiorGeo.getAttribute('position');
    const uvs = new Float32Array(posAttr.count * 2);
    for (let i = 0; i < posAttr.count; i++) {
      uvs[i * 2] = posAttr.getX(i) * 0.08;
      uvs[i * 2 + 1] = posAttr.getZ(i) * 0.08;
    }
    interiorGeo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
    this.trackGeo(interiorGeo);

    const padMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: '#c9a67c',
        map: textures.groundAlbedo,
        bumpMap: textures.groundBump,
        bumpScale: 0.16,
        roughness: 0.94,
        metalness: 0.02,
        polygonOffset: true,
        polygonOffsetFactor: -1,
        polygonOffsetUnits: -1,
      }),
    );

    const padMesh = new THREE.Mesh(interiorGeo, padMat);
    padMesh.position.set(0, 0.015, 0);
    padMesh.receiveShadow = true;
    padMesh.name = 'TPSTInteriorPad';
    this.group.add(padMesh);
    return padMesh;
  }

  private buildHaulRoadNetwork(textures: ProceduralTextureSet): void {
    // All primary yellow-cream haul roads + golden-yellow curbs merged into 1 single draw call!
    const roadPolylines: Array<{ pts: ReadonlyArray<readonly [number, number]>; halfWidth: number }> =
      [
        // 1. South-West Cikiwul Access Road -> West Entrance Weighbridge -> ZONA 1 West Haul Road
        {
          pts: [
            [-36, 26],
            [-28, 22],
            [-26, 14],
            [-20, 8.5],
            [-17.5, 2.5],
            [-17.2, -12],
            [-16.5, -25.5],
            [-14, -27],
          ],
          halfWidth: 1.65,
        },
        // 2. ZONA 1 North & East Perimeter Haul Road Loop
        {
          pts: [
            [-14, -27],
            [0, -27],
            [13, -26.5],
            [14.8, -22],
            [15.2, -10],
            [14.2, 2],
            [14, 13.5],
          ],
          halfWidth: 1.5,
        },
        // 3. ZONA 1 Truck Dump Spur (matches OrangeGarbageTruck spline to (-10.0, -5.0))
        {
          pts: [
            [-17.5, 2.5],
            [-15.5, -1.2],
            [-10.0, -5.0],
          ],
          halfWidth: 1.55,
        },
        // 4. Central Industrial Spine (NW -> SE diagonal corridor past Tempat Singgah & Machines)
        {
          pts: [
            [-17.5, 2.5],
            [-10, 3.8],
            [-1, 5.8],
            [8, 9.5],
            [14, 13.5],
          ],
          halfWidth: 1.55,
        },
        // 5. South-East Zone Loop (encircling ZONA 4 terraced pad & Pos Bot Preview)
        {
          pts: [
            [14, 13.5],
            [16, 21],
            [14.5, 31.5],
            [5, 33],
            [-2, 31],
            [-3, 21],
            [1, 14],
            [8, 9.5],
          ],
          halfWidth: 1.35,
        },
      ];

    const parts: THREE.BufferGeometry[] = [];
    for (let i = 0; i < roadPolylines.length; i++) {
      const seg = roadPolylines[i];
      // Golden-yellow outer curb shoulder slightly lower than road deck
      parts.push(buildPolylineRibbon(seg.pts, seg.halfWidth + 0.38, 0.075, '#eab308', 0.14));
      // Warm yellow-cream primary haul road deck
      parts.push(buildPolylineRibbon(seg.pts, seg.halfWidth, 0.095, '#f5e6a8', 0.14));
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
    // Crisp glowing red TPST boundary perimeter ribbon (#dc2626, y = 0.14)
    const ribbonGeo = this.trackGeo(
      buildPolylineRibbon(TPST_BOUNDARY_POLY, 0.48, 0.14, '#dc2626', 0.1),
    );
    const boundaryMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: '#dc2626',
        emissive: '#ef4444',
        emissiveIntensity: 0.45,
        roughness: 0.35,
        metalness: 0.05,
      }),
    );
    const ribbonMesh = new THREE.Mesh(ribbonGeo, boundaryMat);
    ribbonMesh.name = 'TPSTRedBoundaryRibbon';
    this.group.add(ribbonMesh);
    return boundaryMat;
  }

  private buildBatchedStructures(): void {
    // [px, py, pz, sx, sy, sz, rotY, colorHex]
    const boxes: Array<[number, number, number, number, number, number, number, string]> = [
      // --- ZONA 1 North Retaining Wall & Industrial Amber Safety Rail ---
      [-2.5, 0.85, -28.0, 33.0, 1.7, 0.7, 0, '#b4afa4'],
      [-2.5, 1.76, -27.62, 32.5, 0.14, 0.16, 0, '#f59e0b'],

      // --- West Main Entrance & Weighbridge (Jembatan Timbang) along N-S road at (-17.5, 2.5) ---
      // Heavy steel weigh-deck plate flush on the Haul Road
      [-17.5, 0.06, 2.5, 3.1, 0.12, 4.4, 0, '#475569'],
      // Yellow-amber weighbridge side safety curbs
      [-19.15, 0.14, 2.5, 0.22, 0.22, 4.6, 0, '#f59e0b'],
      [-15.85, 0.14, 2.5, 0.22, 0.22, 4.6, 0, '#f59e0b'],
      // Weighbridge concrete approach ramps (South & North)
      [-17.5, 0.04, 4.9, 3.2, 0.08, 0.65, 0, '#94a3b8'],
      [-17.5, 0.04, 0.1, 3.2, 0.08, 0.65, 0, '#94a3b8'],
      // Compact Weighbridge Pos Timbang control kiosk (west edge of weighbridge)
      [-20.15, 1.05, 2.5, 1.45, 2.1, 2.2, 0, '#e2e8f0'],
      [-20.15, 2.2, 2.5, 1.75, 0.2, 2.55, 0, '#0284c7'],
      [-19.4, 1.35, 2.5, 0.08, 0.75, 1.4, 0, '#38bdf8'], // Window facing weigh-deck

      // --- Overhead Entrance Gantry Arch ("TPST BANTARGEBANG · ZONA 1") spanning x=-17.5, z=5.2 ---
      [-19.65, 2.4, 5.2, 0.34, 4.8, 0.34, 0, '#0284c7'], // West gantry leg
      [-15.35, 2.4, 5.2, 0.34, 4.8, 0.34, 0, '#0284c7'], // East gantry leg
      [-19.65, 0.24, 5.2, 0.68, 0.48, 0.68, 0, '#cbd5e1'], // West footing
      [-15.35, 0.24, 5.2, 0.68, 0.48, 0.68, 0, '#cbd5e1'], // East footing
      [-17.5, 4.72, 5.2, 4.75, 0.34, 0.36, 0, '#f97316'], // Top orange truss beam
      [-17.5, 4.08, 5.2, 4.4, 0.16, 0.22, 0, '#facc15'], // Lower cross brace

      // --- West-Side Small Retention Pond concrete rim at (-20.2, -12.0) ---
      [-20.2, 0.14, -12.0, 3.0, 0.28, 5.2, 0, '#94a3b8'],

      // --- South-East ZONA 4 Distant Terraced Pad (x = +2..+15, z = +20..+32) ---
      [8.5, 0.22, 26.0, 12.6, 0.44, 11.4, 0, '#b08968'],
      [8.5, 0.66, 26.0, 9.8, 0.44, 8.6, 0, '#c29b75'],
      [8.5, 1.1, 26.0, 6.8, 0.44, 5.8, 0, '#d4b28c'],
      [8.5, 1.36, 26.0, 6.4, 0.1, 5.4, 0, '#9ca3af'], // Compacted gravel cap
    ];

    // Concrete buttress pillars + galvanized fence panels along ZONA 1 north retaining wall
    for (let i = 0; i < 9; i++) {
      boxes.push([-18.5 + i * 4.0, 1.05, -27.85, 0.52, 2.1, 0.9, 0, '#b4afa4']);
    }
    for (let i = 0; i < 8; i++) {
      boxes.push([-16.5 + i * 4.0, 2.35, -28.0, 3.85, 1.25, 0.14, 0, '#6b7d8c']);
    }

    // --- South-West 4-Basin Angled Concrete IPL Leachate Ponds (x = -13..-4, z = +14..+24) ---
    // Shared concrete deck apron rotated by IPL_ROT_Y
    boxes.push([IPL_CENTER_X, 0.12, IPL_CENTER_Z, 8.8, 0.24, 9.0, IPL_ROT_Y, '#cbd5e1']);
    for (let p = 0; p < IPL_BASINS.length; p++) {
      const b = IPL_BASINS[p];
      const [nX, nZ] = iplLocalToWorld(b.lx, b.lz - 1.9);
      const [sX, sZ] = iplLocalToWorld(b.lx, b.lz + 1.9);
      const [wX, wZ] = iplLocalToWorld(b.lx - 1.82, b.lz);
      const [eX, eZ] = iplLocalToWorld(b.lx + 1.82, b.lz);
      boxes.push([nX, 0.34, nZ, 3.9, 0.36, 0.26, IPL_ROT_Y, '#94a3b8']);
      boxes.push([sX, 0.34, sZ, 3.9, 0.36, 0.26, IPL_ROT_Y, '#94a3b8']);
      boxes.push([wX, 0.34, wZ, 0.26, 0.36, 3.95, IPL_ROT_Y, '#94a3b8']);
      boxes.push([eX, 0.34, eZ, 0.26, 0.36, 3.95, IPL_ROT_Y, '#94a3b8']);
    }

    // --- Distant atmospheric Bekasi/Jakarta horizon skyline blocks (z = -58 to -68) ---
    for (let i = 0; i < 14; i++) {
      const x = -56 + i * 8.6 + ((i * 11) % 5) * 0.6;
      const z = -58 - (i % 3) * 4.5;
      const w = 3.2 + ((i * 7) % 5) * 0.9;
      const h = 6.5 + ((i * 13) % 9) * 1.8;
      const d = 3.2 + ((i * 5) % 3) * 0.8;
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
      ctx.font = 'bold 31px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('TPST BANTARGEBANG · ZONA 1', canvas.width / 2, 50);

      ctx.fillStyle = '#38bdf8';
      ctx.font = 'bold 20px system-ui, sans-serif';
      ctx.fillText('JEMBATAN TIMBANG · GERBANG MASUK', canvas.width / 2, 84);
    }

    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    this.texturesToDispose.push(tex);

    const signGeo = this.trackGeo(new THREE.PlaneGeometry(4.2, 0.94));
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
    // Spans the West Entrance Road at (-17.5, 4.42, 5.2), facing south/north
    signMesh.position.set(-17.5, 4.42, 5.38);
    signMesh.name = 'GantrySignboard';
    this.group.add(signMesh);

    return signMat;
  }

  private buildWaterAndAerators(): {
    waterMat: THREE.MeshStandardMaterial;
    aeratorMesh: THREE.InstancedMesh;
  } {
    // Merge all water bodies into 1 single vertex-colored Mesh (1 draw call):
    // 1) South-West 4-Basin Angled Blue-Teal IPL Leachate Ponds
    // 2) West-Side Small Retention Pond at (-20.2, -12.0)
    // 3) East Flank Winding Cileungsi / Cipicung River Branch (x = +21..+27, z = -44..+46)
    const waterParts: THREE.BufferGeometry[] = [];

    // 4-Basin IPL Ponds
    const basinParts: Array<{
      geo: THREE.BufferGeometry;
      color: string;
      px: number;
      py: number;
      pz: number;
      rx: number;
      ry: number;
    }> = [];

    for (let i = 0; i < IPL_BASINS.length; i++) {
      const b = IPL_BASINS[i];
      const [wx, wz] = iplLocalToWorld(b.lx, b.lz);
      basinParts.push({
        geo: new THREE.PlaneGeometry(3.45, 3.65),
        color: b.color,
        px: wx,
        py: 0.39,
        pz: wz,
        rx: -Math.PI / 2,
        ry: IPL_ROT_Y,
      });
    }

    // West-Side Small Retention Pond beside West Haul Road
    basinParts.push({
      geo: new THREE.PlaneGeometry(2.45, 4.65),
      color: '#115e59',
      px: -20.2,
      py: 0.24,
      pz: -12.0,
      rx: -Math.PI / 2,
      ry: 0,
    });

    waterParts.push(buildVertexColoredMerged(basinParts));

    // East Flank Winding Cileungsi / Cipicung River Branch
    const riverPts: Array<[number, number]> = [];
    const riverSteps = 32;
    for (let i = 0; i <= riverSteps; i++) {
      const z = -44 + (i / riverSteps) * 90;
      riverPts.push([evalRiverCenterX(z), z]);
    }
    // Outer lush shallow-water bank + inner deep teal-green river channel
    waterParts.push(buildPolylineRibbon(riverPts, 2.35, 0.04, '#134e4a', 0.1));
    waterParts.push(buildPolylineRibbon(riverPts, 1.75, 0.055, '#0f766e', 0.1));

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
        emissiveIntensity: 0.14,
      }),
    );

    const waterMesh = new THREE.Mesh(mergedWaterGeo, waterMat);
    waterMesh.receiveShadow = true;
    waterMesh.name = 'TPSTWaterAndRiver';
    this.group.add(waterMesh);

    // 4 rotating aerator foam rings on the 4 IPL basins (1 InstancedMesh = 1 draw call)
    const aeratorGeo = this.trackGeo(
      buildVertexColoredMerged([
        { geo: new THREE.TorusGeometry(0.72, 0.09, 6, 16), color: '#cffafe', rx: Math.PI / 2 },
        { geo: new THREE.TorusGeometry(0.38, 0.06, 6, 12), color: '#f0fdfa', rx: Math.PI / 2, py: 0.03 },
        { geo: new THREE.CylinderGeometry(0.16, 0.2, 0.22, 8), color: '#f97316', py: 0.09 },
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

    const aeratorMesh = new THREE.InstancedMesh(aeratorGeo, aeratorMat, IPL_BASINS.length);
    for (let i = 0; i < IPL_BASINS.length; i++) {
      const [wx, wz] = iplLocalToWorld(IPL_BASINS[i].lx, IPL_BASINS[i].lz);
      _dummy.position.set(wx, 0.42, wz);
      _dummy.rotation.set(0, i * 1.1, 0);
      _dummy.scale.set(1, 1, 1);
      _dummy.updateMatrix();
      aeratorMesh.setMatrixAt(i, _dummy.matrix);
    }
    aeratorMesh.instanceMatrix.needsUpdate = true;
    aeratorMesh.name = 'IPLAeratorRings';
    this.group.add(aeratorMesh);

    return { waterMat, aeratorMesh };
  }

  private buildBekasiTreeline(): THREE.InstancedMesh {
    // Merged tropical trunk + lush canopy = 1 InstancedMesh = 1 draw call for all ~145 trees!
    const treeGeo = this.trackGeo(
      buildVertexColoredMerged([
        { geo: new THREE.CylinderGeometry(0.22, 0.34, 4.4, 6), color: '#7c5d49', py: 2.15 },
        {
          geo: new THREE.DodecahedronGeometry(2.1, 0),
          color: '#348c49',
          py: 4.8,
          sx: 1.22,
          sy: 0.82,
          sz: 1.15,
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

    // 1. East Flank Cileungsi/Cipicung River lush greenbelt (both banks!)
    for (let i = 0; i < 36; i++) {
      const z = -40 + (i / 35) * 82;
      const rx = evalRiverCenterX(z);
      // West bank of river (between TPST red boundary and river)
      const xWest = rx - 3.6 - ((i * 7) % 3) * 0.7;
      if (!isInsidePolygon(xWest, z, TPST_BOUNDARY_POLY, 1.4)) {
        placements.push([xWest, z, 0.82 + ((i * 11) % 7) * 0.06]);
      }
      // East bank of river
      const xEast = rx + 3.8 + ((i * 13) % 4) * 1.1;
      placements.push([xEast, z + 0.6, 0.9 + ((i * 17) % 8) * 0.06]);
    }

    // 2. North Horizon treeline (Ciketing Udik North)
    for (let i = 0; i < 28; i++) {
      const t = i / 27;
      const x = -46 + t * 92 + Math.sin(i * 2.7) * 1.5;
      const z = -31.5 - (i % 3) * 2.8 - Math.abs(Math.cos(i * 1.9)) * 1.4;
      placements.push([x, z, 0.85 + ((i * 13) % 9) * 0.055]);
    }

    // 3. West / South-West greenbelt (Cikiwul) & South (Sumur Batu) outside red boundary
    for (let i = 0; i < 42; i++) {
      const angle = (i / 42) * Math.PI * 1.45 + Math.PI * 0.48;
      const radius = 29 + ((i * 19) % 14);
      const x = Math.cos(angle) * radius - 3;
      const z = Math.sin(angle) * (radius * 1.18) + 4;
      // Avoid overlapping SW access road
      const nearAccessRoad = x < -20 && z > 10 && z < 28 && Math.abs((z - 14) - (-0.8 * (x + 26))) < 3.6;
      if (!nearAccessRoad && !isInsidePolygon(x, z, TPST_BOUNDARY_POLY, 2.2)) {
        placements.push([x, z, 0.8 + ((i * 7) % 8) * 0.06]);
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

      // Rich tropical foliage hue variation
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
    // Low-poly Bekasi neighborhood house: cream walls + pitched terracotta roof (1 InstancedMesh = 1 draw call!)
    const houseGeo = this.trackGeo(
      buildVertexColoredMerged([
        // Walls
        { geo: new THREE.BoxGeometry(2.6, 1.75, 2.2), color: '#f1ede4', py: 0.875 },
        // Pitched terracotta roof (4-sided pyramid rotated 45 deg)
        {
          geo: new THREE.ConeGeometry(2.25, 1.15, 4),
          color: '#c2410c',
          py: 2.3,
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
    // Deterministic Bekasi neighborhood clusters outside TPST red boundary:
    // 1. Ciketing Udik (NW)
    for (let gx = 0; gx < 4; gx++) {
      for (let gz = 0; gz < 4; gz++) {
        const x = -39 + gx * 3.8 + ((gx + gz) % 2) * 0.8;
        const z = -33 + gz * 4.2 + (gx % 2) * 0.7;
        if (!isInsidePolygon(x, z, TPST_BOUNDARY_POLY, 3.2)) {
          clusters.push([x, z, ((gx + gz) % 2) * 0.14, 0.9 + ((gx * 3 + gz) % 4) * 0.12]);
        }
      }
    }
    // 2. Cikiwul (West & South-West)
    for (let gx = 0; gx < 4; gx++) {
      for (let gz = 0; gz < 5; gz++) {
        const x = -40 + gx * 4.0 + (gz % 2) * 0.9;
        const z = -9 + gz * 4.2;
        const nearAccess = x < -22 && z > 10 && z < 26 && Math.abs((z - 14) - (-0.8 * (x + 26))) < 4.2;
        if (!nearAccess && !isInsidePolygon(x, z, TPST_BOUNDARY_POLY, 3.4)) {
          clusters.push([x, z, ((gx + gz) % 3 - 1) * 0.12, 0.85 + ((gx + gz * 2) % 4) * 0.12]);
        }
      }
    }
    // 3. Cikiwul South-West below access road
    for (let gx = 0; gx < 4; gx++) {
      for (let gz = 0; gz < 3; gz++) {
        const x = -34 + gx * 4.4;
        const z = 29 + gz * 4.2 + (gx % 2) * 0.6;
        if (!isInsidePolygon(x, z, TPST_BOUNDARY_POLY, 3.4)) {
          clusters.push([x, z, 0.25, 0.88 + ((gx + gz) % 3) * 0.14]);
        }
      }
    }
    // 4. Sumur Batu (East across river & South-East)
    for (let gx = 0; gx < 3; gx++) {
      for (let gz = 0; gz < 8; gz++) {
        const z = -22 + gz * 7.6 + (gx % 2) * 1.4;
        const x = evalRiverCenterX(z) + 7.2 + gx * 4.4 + (gz % 2) * 0.9;
        clusters.push([x, z, ((gx + gz) % 2) * 0.18 - 0.08, 0.92 + ((gx * 2 + gz) % 4) * 0.11]);
      }
    }
    // 5. Sumur Batu South border
    for (let gx = 0; gx < 6; gx++) {
      const x = -8 + gx * 5.0;
      const z = 39.5 + (gx % 2) * 2.2;
      clusters.push([x, z, (gx % 3 - 1) * 0.1, 0.9 + (gx % 3) * 0.14]);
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
    // Three glinting #22 E-Waste treasures resting near the landfill floor (1 InstancedMesh = 1 draw call)
    const spots: Array<{ x: number; z: number; rotY: number; rotX: number }> = [
      { x: -6.2, z: -9.8, rotY: 0.42, rotX: -0.14 },
      { x: 0.6, z: -11.4, rotY: -0.35, rotX: -0.1 },
      { x: 5.8, z: -9.6, rotY: 0.68, rotX: -0.16 },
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

  /** Quality preset hook: trims distant treeline & neighborhood silhouettes on low quality. */
  public setQuality(preset: QualityPreset): void {
    const showContext = preset !== 'low';
    this.treelineMesh.visible = showContext;
    this.bekasiHousesMesh.visible = showContext;
  }

  /** Retained as a no-op for API compatibility — real mountain recession is physical! */
  public updateDeformation(_totalClearedKg: number): void {
    // No fake mesh to deform: the real trash objects physically collapse as excavated.
  }

  /**
   * Animates buried #22 E-Waste glint pulse, rotating 4-basin IPL aerators,
   * red boundary subtle glow, and night gantry sign glow. Zero per-frame heap allocations!
   */
  public update(timeSec: number, nightFactor = 0): void {
    this.teaserMat.emissiveIntensity = 0.28 + Math.sin(timeSec * 4.2) * 0.24;
    this.waterMat.emissiveIntensity = 0.14 + Math.sin(timeSec * 1.8) * 0.04 + nightFactor * 0.14;
    this.boundaryMat.emissiveIntensity = 0.4 + Math.sin(timeSec * 2.2) * 0.1 + nightFactor * 0.35;
    this.gantrySignMat.emissiveIntensity = 0.2 + nightFactor * 0.75;

    // Smoothly rotate & pulse the 4 IPL leachate pond aerator foam rings
    for (let i = 0; i < IPL_BASINS.length; i++) {
      const [wx, wz] = iplLocalToWorld(IPL_BASINS[i].lx, IPL_BASINS[i].lz);
      const pulse = 0.94 + Math.sin(timeSec * 2.8 + i * 1.55) * 0.09;
      _dummy.position.set(wx, 0.42, wz);
      _dummy.rotation.set(0, timeSec * (0.9 + i * 0.15) + i * 1.1, 0);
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
