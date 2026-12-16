import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { QualityPreset } from '../sim/types';
import type { ProceduralTextureSet } from './textures';

// Preallocated scratch objects for zero-allocation update()
const _dummy = new THREE.Object3D();
const _tmpCol = new THREE.Color();

// Curved Haul Road quadratic Bezier control points (shared conceptually with truck.ts)
const ROAD_P0_X = -26.5;
const ROAD_P0_Z = 1.8;
const ROAD_P1_X = -15.5;
const ROAD_P1_Z = 1.8;
const ROAD_P2_X = -10.0;
const ROAD_P2_Z = -4.5;

const POND_CENTERS_X = [-1.2, 2.5, 6.2] as const;
const POND_CENTER_Z = 18.5;

function evalRoadBezier(t: number): [number, number] {
  const u = 1 - t;
  return [
    u * u * ROAD_P0_X + 2 * u * t * ROAD_P1_X + t * t * ROAD_P2_X,
    u * u * ROAD_P0_Z + 2 * u * t * ROAD_P1_Z + t * t * ROAD_P2_Z,
  ];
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
 * Clean compacted landfill ground zone & real TPST Bantar Gebang landmarks:
 * - Zero fake mountain mesh (real mountain is 100% physical pickable trash objects!)
 * - West Main Entrance & Weighbridge (Jembatan Timbang) + Overhead Gantry ("TPST BANTARGEBANG · ZONA 1")
 * - Curved Asphalt Haul Road sweeping from Weighbridge past Lapak Loak into ZONA 1
 * - 3 Iconic Turquoise IPL Leachate Treatment Ponds (Kolam Pengolahan Lindi) with rotating aerators
 * - Perimeter Drainage Canal + Retaining Walls + Distant Tropical Treeline & Bekasi/Jakarta Skyline
 * Total draw calls: 8 (all batched into InstancedMeshes & merged geometries!).
 */
export class LandfillZoneBackdrop {
  public readonly group = new THREE.Group();
  public readonly groundPadMesh: THREE.Mesh;
  public readonly teaserMeshes: THREE.Object3D[] = [];

  private readonly geometries: THREE.BufferGeometry[] = [];
  private readonly materials: THREE.Material[] = [];
  private readonly texturesToDispose: THREE.Texture[] = [];

  private readonly treelineMesh: THREE.InstancedMesh;
  private readonly aeratorMesh: THREE.InstancedMesh;
  private readonly waterMat: THREE.MeshStandardMaterial;
  private readonly teaserMat: THREE.MeshStandardMaterial;
  private readonly gantrySignMat: THREE.MeshStandardMaterial;

  constructor(textures: ProceduralTextureSet) {
    this.group.name = 'LandfillZoneBackdrop';

    // 1. Flat compacted landfill dumping zone extending cleanly back to z = -28.5 (1 draw call)
    const padGeo = this.trackGeo(new THREE.PlaneGeometry(54, 21.5));
    padGeo.rotateX(-Math.PI / 2);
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
    this.groundPadMesh = new THREE.Mesh(padGeo, padMat);
    this.groundPadMesh.position.set(-1.0, 0.01, -17.75);
    this.groundPadMesh.receiveShadow = true;
    this.group.add(this.groundPadMesh);

    // 2. Curved Asphalt Haul Road sweeping from West Entrance Weighbridge into ZONA 1 (1 draw call)
    this.buildCurvedHaulRoad(textures);

    // 3. All concrete/steel landmarks batched into 1 InstancedMesh (1 draw call):
    //    Retaining walls + pillars + corrugated fence + amber rail + Weighbridge deck/booth +
    //    Overhead Gantry Arch + 3 IPL Pond concrete basins + Drainage Canal curbs + Skyline blocks
    this.buildBatchedStructures();

    // 4. Overhead Gantry Signboard ("TPST BANTARGEBANG · ZONA 1") (1 draw call)
    this.gantrySignMat = this.buildGantrySignboard();

    // 5. 3 Iconic Turquoise IPL Leachate Treatment Ponds + West/North Drainage Canal water (2 draw calls)
    const waterBuilt = this.buildLeachatePondsAndCanal();
    this.waterMat = waterBuilt.waterMat;
    this.aeratorMesh = waterBuilt.aeratorMesh;

    // 6. Distant tropical treeline (merged trunk+crown = 1 InstancedMesh = 1 draw call)
    this.treelineMesh = this.buildHorizonTreeline();

    // 7. Three glinting #22 E-Waste buried treasures beneath ZONA 1 (1 InstancedMesh = 1 draw call)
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

  private buildCurvedHaulRoad(textures: ProceduralTextureSet): void {
    const segments = 24;
    const halfWidth = 1.95;
    const positions = new Float32Array((segments + 1) * 2 * 3);
    const normals = new Float32Array((segments + 1) * 2 * 3);
    const uvs = new Float32Array((segments + 1) * 2 * 2);
    const indices: number[] = [];

    let totalLen = 0;
    let prevX = ROAD_P0_X;
    let prevZ = ROAD_P0_Z;

    for (let i = 0; i <= segments; i++) {
      const t = i / segments;
      const [cx, cz] = evalRoadBezier(t);
      if (i > 0) {
        totalLen += Math.hypot(cx - prevX, cz - prevZ);
      }
      prevX = cx;
      prevZ = cz;

      const tNext = Math.min(1, t + 0.02);
      const tPrev = Math.max(0, t - 0.02);
      const [nx, nz] = evalRoadBezier(tNext);
      const [px, pz] = evalRoadBezier(tPrev);
      const tx = nx - px;
      const tz = nz - pz;
      const tLen = Math.hypot(tx, tz) || 1;
      // Right-hand perpendicular in XZ plane
      const perpX = -tz / tLen;
      const perpZ = tx / tLen;

      const vLeft = i * 2;
      const vRight = i * 2 + 1;

      positions[vLeft * 3] = cx - perpX * halfWidth;
      positions[vLeft * 3 + 1] = 0.028;
      positions[vLeft * 3 + 2] = cz - perpZ * halfWidth;

      positions[vRight * 3] = cx + perpX * halfWidth;
      positions[vRight * 3 + 1] = 0.028;
      positions[vRight * 3 + 2] = cz + perpZ * halfWidth;

      normals[vLeft * 3 + 1] = 1;
      normals[vRight * 3 + 1] = 1;

      uvs[vLeft * 2] = 0;
      uvs[vLeft * 2 + 1] = totalLen * 0.14;
      uvs[vRight * 2] = 1;
      uvs[vRight * 2 + 1] = totalLen * 0.14;

      if (i < segments) {
        const a = vLeft;
        const b = vRight;
        const c = vLeft + 2;
        const d = vRight + 2;
        indices.push(a, c, b, b, c, d);
      }
    }

    const roadGeo = this.trackGeo(new THREE.BufferGeometry());
    roadGeo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    roadGeo.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
    roadGeo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
    roadGeo.setIndex(indices);

    const roadMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        map: textures.asphaltAlbedo,
        roughness: 0.86,
        metalness: 0.04,
      }),
    );
    const roadMesh = new THREE.Mesh(roadGeo, roadMat);
    roadMesh.receiveShadow = true;
    roadMesh.name = 'CurvedHaulRoad';
    this.group.add(roadMesh);
  }

  private buildBatchedStructures(): void {
    // [px, py, pz, sx, sy, sz, rotY, colorHex]
    const boxes: Array<[number, number, number, number, number, number, number, string]> = [
      // --- Retaining walls (North + East/West wings) ---
      [0, 0.9, -28.6, 56, 1.8, 0.75, 0, '#b4afa4'],
      [-28.0, 0.7, -21.0, 0.75, 1.4, 15.8, 0, '#b4afa4'],
      [28.0, 0.7, -21.0, 0.75, 1.4, 15.8, 0, '#b4afa4'],
      // Industrial amber safety rail along north wall
      [0, 1.82, -28.18, 55.5, 0.14, 0.16, 0, '#f59e0b'],

      // --- Main Entrance & Weighbridge (Jembatan Timbang) near x: -21..-17, z: 0..4 ---
      // Heavy steel weigh-deck plate flush on the Haul Road
      [-19.0, 0.06, 1.8, 4.4, 0.12, 3.3, 0, '#475569'],
      // Yellow-amber weighbridge side safety curbs
      [-19.0, 0.14, 0.02, 4.6, 0.22, 0.22, 0, '#f59e0b'],
      [-19.0, 0.14, 3.58, 4.6, 0.22, 0.22, 0, '#f59e0b'],
      // Weighbridge concrete approach ramps
      [-21.4, 0.04, 1.8, 0.65, 0.08, 3.4, 0, '#94a3b8'],
      [-16.6, 0.04, 1.8, 0.65, 0.08, 3.4, 0, '#94a3b8'],
      // Compact Weighbridge Pos Timbang control kiosk (north edge of weighbridge)
      [-18.8, 1.05, -0.95, 2.2, 2.1, 1.45, 0, '#e2e8f0'],
      [-18.8, 2.2, -0.95, 2.55, 0.2, 1.75, 0, '#0284c7'],
      [-18.8, 1.35, -0.2, 1.4, 0.75, 0.08, 0, '#38bdf8'], // Window

      // --- Overhead Entrance Gantry Arch ("TPST BANTARGEBANG · ZONA 1") ---
      [-20.6, 2.4, -0.45, 0.34, 4.8, 0.34, 0, '#0284c7'], // North gantry leg
      [-20.6, 2.4, 4.05, 0.34, 4.8, 0.34, 0, '#0284c7'], // South gantry leg
      [-20.6, 0.24, -0.45, 0.68, 0.48, 0.68, 0, '#cbd5e1'], // North footing
      [-20.6, 0.24, 4.05, 0.68, 0.48, 0.68, 0, '#cbd5e1'], // South footing
      [-20.6, 4.72, 1.8, 0.36, 0.34, 4.95, 0, '#f97316'], // Top orange truss beam
      [-20.6, 4.08, 1.8, 0.22, 0.16, 4.6, 0, '#facc15'], // Lower cross brace

      // --- Perimeter Drainage Canal concrete curbs (West & North edge) ---
      [-26.2, 0.14, -5.0, 0.24, 0.28, 44.5, 0, '#94a3b8'], // West inner bank
      [-27.5, 0.14, -5.0, 0.24, 0.28, 44.5, 0, '#94a3b8'], // West outer bank
      [0.2, 0.14, -26.6, 53.5, 0.28, 0.24, 0, '#94a3b8'], // North inner bank
      [0.2, 0.14, -27.7, 53.5, 0.28, 0.24, 0, '#94a3b8'], // North outer bank
    ];

    // Concrete buttress pillars + galvanized fence panels along back retaining wall
    for (let i = 0; i < 15; i++) {
      boxes.push([-28 + i * 4, 1.12, -28.45, 0.55, 2.25, 0.95, 0, '#b4afa4']);
    }
    for (let i = 0; i < 14; i++) {
      boxes.push([-26 + i * 4, 2.45, -28.6, 3.85, 1.35, 0.14, 0, '#6b7d8c']);
    }

    // --- 3 Iconic Stepped Concrete IPL Leachate Treatment Pond Basins (x: -3..8, z: 16.5..20.5) ---
    // Shared concrete deck apron around all 3 ponds
    boxes.push([2.5, 0.12, POND_CENTER_Z, 11.4, 0.24, 4.3, 0, '#cbd5e1']);
    for (let p = 0; p < POND_CENTERS_X.length; p++) {
      const cx = POND_CENTERS_X[p];
      // Stepped concrete coping rims around each basin
      boxes.push([cx, 0.34, POND_CENTER_Z - 1.85, 3.45, 0.36, 0.28, 0, '#94a3b8']); // North wall
      boxes.push([cx, 0.34, POND_CENTER_Z + 1.85, 3.45, 0.36, 0.28, 0, '#94a3b8']); // South wall
      boxes.push([cx - 1.62, 0.34, POND_CENTER_Z, 0.28, 0.36, 3.55, 0, '#94a3b8']); // West wall
      boxes.push([cx + 1.62, 0.34, POND_CENTER_Z, 0.28, 0.36, 3.55, 0, '#94a3b8']); // East wall
    }

    // --- Distant atmospheric Bekasi/Jakarta horizon skyline blocks (z = -54 to -66) ---
    for (let i = 0; i < 16; i++) {
      const x = -60 + i * 8.0 + ((i * 11) % 5) * 0.6;
      const z = -56 - (i % 3) * 4.5;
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
      // Iconic Indonesian municipal dark-green/slate industrial gantry board
      ctx.fillStyle = '#0f172a';
      ctx.fillRect(0, 0, canvas.width, canvas.height);

      // Top DKI orange accent bar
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

    const signGeo = this.trackGeo(new THREE.PlaneGeometry(4.4, 0.96));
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
    // Oriented perpendicular to the west-east haul road so both incoming trucks & player see it
    signMesh.position.set(-20.42, 4.42, 1.8);
    signMesh.rotation.y = Math.PI / 2;
    signMesh.name = 'GantrySignboard';
    this.group.add(signMesh);

    return signMat;
  }

  private buildLeachatePondsAndCanal(): {
    waterMat: THREE.MeshStandardMaterial;
    aeratorMesh: THREE.InstancedMesh;
  } {
    // 1. Reflective vibrant teal/turquoise IPL ponds (3) + West/North perimeter drainage canals (2)
    //    All batched into 1 InstancedMesh = 1 draw call!
    const waterGeo = this.trackGeo(new THREE.PlaneGeometry(1, 1));
    waterGeo.rotateX(-Math.PI / 2);
    const waterMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: '#ffffff',
        roughness: 0.14,
        metalness: 0.36,
        emissive: '#0e7490',
        emissiveIntensity: 0.16,
      }),
    );

    const waterSlices: Array<[number, number, number, number, number, string]> = [
      // 3 iconic IPL turquoise treatment ponds (graduated aeration tones from raw teal to bright cyan!)
      [POND_CENTERS_X[0], 0.38, POND_CENTER_Z, 3.0, 3.45, '#0891b2'],
      [POND_CENTERS_X[1], 0.38, POND_CENTER_Z, 3.0, 3.45, '#06b6d4'],
      [POND_CENTERS_X[2], 0.38, POND_CENTER_Z, 3.0, 3.45, '#14b8a6'],
      // West perimeter drainage canal water
      [-26.85, 0.08, -5.0, 1.05, 44.2, '#155e75'],
      // North perimeter drainage canal water
      [0.2, 0.08, -27.15, 53.2, 0.92, '#155e75'],
    ];

    const waterInst = new THREE.InstancedMesh(waterGeo, waterMat, waterSlices.length);
    for (let i = 0; i < waterSlices.length; i++) {
      const [px, py, pz, sx, sz, hex] = waterSlices[i];
      _dummy.position.set(px, py, pz);
      _dummy.rotation.set(0, 0, 0);
      _dummy.scale.set(sx, 1, sz);
      _dummy.updateMatrix();
      waterInst.setMatrixAt(i, _dummy.matrix);
      _tmpCol.set(hex);
      waterInst.setColorAt(i, _tmpCol);
    }
    waterInst.receiveShadow = true;
    waterInst.instanceMatrix.needsUpdate = true;
    if (waterInst.instanceColor) waterInst.instanceColor.needsUpdate = true;
    waterInst.name = 'IPLPondsAndCanalWater';
    this.group.add(waterInst);

    // 2. Subtle rotating aerator foam rings on each of the 3 IPL ponds (1 InstancedMesh = 1 draw call)
    const aeratorGeo = this.trackGeo(
      buildVertexColoredMerged([
        // White-cyan outer foam ring
        { geo: new THREE.TorusGeometry(0.68, 0.09, 6, 16), color: '#cffafe', rx: Math.PI / 2 },
        // Inner splash ring
        { geo: new THREE.TorusGeometry(0.36, 0.06, 6, 12), color: '#f0fdfa', rx: Math.PI / 2, py: 0.03 },
        // Central floating aerator motor buoy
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

    const aeratorMesh = new THREE.InstancedMesh(aeratorGeo, aeratorMat, POND_CENTERS_X.length);
    for (let i = 0; i < POND_CENTERS_X.length; i++) {
      _dummy.position.set(POND_CENTERS_X[i], 0.4, POND_CENTER_Z);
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

  private buildHorizonTreeline(): THREE.InstancedMesh {
    // Merge trunk + lush crown into 1 vertex-colored geometry so all 34 horizon trees = 1 draw call!
    const treeGeo = this.trackGeo(
      buildVertexColoredMerged([
        { geo: new THREE.CylinderGeometry(0.22, 0.34, 4.8, 6), color: '#7c5d49', py: 2.3 },
        {
          geo: new THREE.DodecahedronGeometry(2.3, 0),
          color: '#3f9653',
          py: 5.1,
          sx: 1.25,
          sy: 0.85,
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

    const treeCount = 34;
    const trees = new THREE.InstancedMesh(treeGeo, treeMat, treeCount);
    for (let i = 0; i < treeCount; i++) {
      const t = i / (treeCount - 1);
      const x = -54 + t * 108 + Math.sin(i * 2.7) * 1.8;
      const z = -31.8 - (i % 3) * 2.6 - Math.abs(Math.cos(i * 1.9)) * 1.4;
      const sc = 0.85 + ((i * 17) % 10) * 0.06;

      _dummy.position.set(x, 0, z);
      _dummy.rotation.set(0.03 * ((i % 3) - 1), i * 0.7, 0.03 * ((i % 2) - 0.5));
      _dummy.scale.set(sc, sc, sc);
      _dummy.updateMatrix();
      trees.setMatrixAt(i, _dummy.matrix);

      // Subtle warm/cool foliage tint modulation
      _tmpCol.setHSL(0.32 + ((i % 5) - 2) * 0.015, 0.14, 0.92 + (i % 4) * 0.02);
      trees.setColorAt(i, _tmpCol);
    }
    trees.instanceMatrix.needsUpdate = true;
    if (trees.instanceColor) trees.instanceColor.needsUpdate = true;
    this.group.add(trees);
    return trees;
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

  /** Quality preset hook: trims distant treeline silhouettes on low quality. */
  public setQuality(preset: QualityPreset): void {
    this.treelineMesh.visible = preset !== 'low';
  }

  /** Retained as a no-op for API compatibility — real mountain recession is physical! */
  public updateDeformation(_totalClearedKg: number): void {
    // No fake mesh to deform: the real trash objects physically collapse as excavated.
  }

  /**
   * Animates buried #22 E-Waste glint pulse, rotating IPL pond aerators, and night gantry sign glow.
   * Zero per-frame heap allocations!
   */
  public update(timeSec: number, nightFactor = 0): void {
    this.teaserMat.emissiveIntensity = 0.28 + Math.sin(timeSec * 4.2) * 0.24;
    this.waterMat.emissiveIntensity = 0.14 + Math.sin(timeSec * 1.8) * 0.04 + nightFactor * 0.14;
    this.gantrySignMat.emissiveIntensity = 0.2 + nightFactor * 0.75;

    // Smoothly rotate & pulse the 3 IPL leachate pond aerator foam rings
    for (let i = 0; i < POND_CENTERS_X.length; i++) {
      const pulse = 0.94 + Math.sin(timeSec * 2.8 + i * 1.7) * 0.09;
      _dummy.position.set(POND_CENTERS_X[i], 0.4, POND_CENTER_Z);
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
