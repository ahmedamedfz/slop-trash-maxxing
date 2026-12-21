import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import {
  STATION_CATALOG,
  STATION_CLUSTERS,
  getStationPortWorldPos,
  type StationArchetype,
  type StationClusterId,
  type StationId,
} from '../sim/config/stationCatalog';
import { CLUSTER_KIOSK_DEFS, POS_MANDOR_BOOTH_DEF } from '../sim/ecs/productionDag';
import type { FacilityEcsWorld, MachineRunStatus, SerializedFacilityWorld } from '../sim/ecs/types';

const _dummy = new THREE.Object3D();
const _tmpCol = new THREE.Color();

const CLUSTER_IDS: readonly StationClusterId[] = [
  'organic_biofuel',
  'plastic_upcycling',
  'paper_textile',
  'metal_glass',
  'hazmat_ewaste',
  'green_tech_lab',
];

const ARCHETYPE_IDS: readonly StationArchetype[] = [
  'WASHER_DRUM',
  'PRESS_FRAME',
  'SHREDDER_HOPPER',
  'WORKSHOP_RACK',
  'TANK_REACTOR',
  'FURNACE_STACK',
  'TECH_LAB_BAY',
];

const CLUSTER_SHORT_LABELS: Readonly<Record<StationClusterId, string>> = {
  organic_biofuel: '1. ORGANIK & BIOFUEL',
  plastic_upcycling: '2. PLASTIK UPCYCLING',
  paper_textile: '3. KERTAS & TEKSTIL',
  metal_glass: '4. LOGAM & KACA',
  hazmat_ewaste: '5. HAZMAT B3 & E-WASTE',
  green_tech_lab: '6. LAB TEKNOLOGI HIJAU',
};

interface PartBuilder {
  box: (w: number, h: number, d: number, x: number, y: number, z: number, hex: string, rx?: number, ry?: number, rz?: number) => void;
  cyl: (rt: number, rb: number, h: number, seg: number, x: number, y: number, z: number, hex: string, rx?: number, ry?: number, rz?: number) => void;
  sph: (r: number, wSeg: number, hSeg: number, x: number, y: number, z: number, hex: string) => void;
  build: () => THREE.BufferGeometry;
}

function createPartBuilder(): PartBuilder {
  const parts: THREE.BufferGeometry[] = [];
  const pushGeo = (raw: THREE.BufferGeometry, x: number, y: number, z: number, hex: string, rx = 0, ry = 0, rz = 0): void => {
    const g = raw.index ? raw.toNonIndexed() : raw;
    if (g !== raw) raw.dispose();
    if (g.getAttribute('uv')) g.deleteAttribute('uv');
    if (rx !== 0) g.rotateX(rx);
    if (ry !== 0) g.rotateY(ry);
    if (rz !== 0) g.rotateZ(rz);
    g.translate(x, y, z);
    _tmpCol.set(hex);
    const vCount = g.getAttribute('position').count;
    const cols = new Float32Array(vCount * 3);
    for (let i = 0; i < vCount; i++) {
      cols[i * 3] = _tmpCol.r;
      cols[i * 3 + 1] = _tmpCol.g;
      cols[i * 3 + 2] = _tmpCol.b;
    }
    g.setAttribute('color', new THREE.BufferAttribute(cols, 3));
    parts.push(g);
  };

  return {
    box: (w, h, d, x, y, z, hex, rx = 0, ry = 0, rz = 0) =>
      pushGeo(new THREE.BoxGeometry(w, h, d), x, y, z, hex, rx, ry, rz),
    cyl: (rt, rb, h, seg, x, y, z, hex, rx = 0, ry = 0, rz = 0) =>
      pushGeo(new THREE.CylinderGeometry(rt, rb, h, seg), x, y, z, hex, rx, ry, rz),
    sph: (r, wSeg, hSeg, x, y, z, hex) =>
      pushGeo(new THREE.SphereGeometry(r, wSeg, hSeg), x, y, z, hex),
    build: () => {
      const merged = mergeGeometries(parts, false);
      for (let i = 0; i < parts.length; i++) parts[i].dispose();
      if (!merged) throw new Error('Failed to merge station geometry');
      merged.computeVertexNormals();
      return merged;
    },
  };
}

function createLockedFoundationGeometry(): THREE.BufferGeometry {
  const b = createPartBuilder();
  b.box(5.4, 0.14, 4.2, 0, 0.07, 0, '#334155');
  b.box(0.14, 0.9, 0.14, -2.55, 0.45, -1.95, '#64748b');
  b.box(0.14, 0.9, 0.14, 2.55, 0.45, -1.95, '#64748b');
  b.box(0.14, 0.9, 0.14, -2.55, 0.45, 1.95, '#64748b');
  b.box(0.14, 0.9, 0.14, 2.55, 0.45, 1.95, '#64748b');
  return b.build();
}

function createArchetypeGeometry(arch: StationArchetype): THREE.BufferGeometry {
  const b = createPartBuilder();
  // Common concrete plinth (footprint <= 5.2 x 4.0)
  b.box(5.2, 0.22, 4.0, 0, 0.11, 0, '#475569');

  switch (arch) {
    case 'WASHER_DRUM':
      b.cyl(1.05, 1.05, 2.8, 12, -0.4, 1.65, 0, '#ffffff', 0, 0, Math.PI / 2);
      b.box(2.4, 0.6, 1.6, -0.4, 0.52, 0, '#334155');
      b.cyl(0.65, 0.65, 2.5, 10, 1.75, 1.4, -0.3, '#0284c7');
      b.box(1.6, 0.22, 0.24, 0.65, 2.7, -0.3, '#94a3b8');
      break;
    case 'PRESS_FRAME':
      b.box(0.45, 4.3, 0.55, -1.45, 2.2, 0, '#ffffff');
      b.box(0.45, 4.3, 0.55, 1.45, 2.2, 0, '#ffffff');
      b.box(3.4, 0.55, 0.7, 0, 4.15, 0, '#facc15');
      b.cyl(0.32, 0.32, 1.8, 10, 0, 2.8, 0, '#cbd5e1');
      b.box(2.3, 1.5, 1.8, 0, 0.9, 0, '#475569');
      break;
    case 'SHREDDER_HOPPER':
      b.box(2.6, 1.6, 2.2, -0.3, 0.95, 0, '#ffffff');
      b.cyl(1.65, 0.85, 1.5, 4, -0.3, 2.5, 0, '#94a3b8', 0, Math.PI / 4, 0);
      b.cyl(0.55, 0.55, 1.3, 10, 1.65, 0.95, 0, '#1e293b', 0, 0, Math.PI / 2);
      break;
    case 'WORKSHOP_RACK':
      b.box(2.2, 0.55, 1.6, -1.1, 0.65, -0.3, '#ffffff');
      b.box(2.2, 0.55, 1.6, -1.1, 1.65, -0.3, '#ffffff');
      b.box(0.14, 2.3, 0.14, -2.1, 1.25, -1.0, '#475569');
      b.box(0.14, 2.3, 0.14, -0.1, 1.25, -1.0, '#475569');
      b.box(0.14, 2.3, 0.14, -2.1, 1.25, 0.4, '#475569');
      b.box(0.14, 2.3, 0.14, -0.1, 1.25, 0.4, '#475569');
      b.box(1.9, 0.9, 1.5, 1.3, 0.6, 0.1, '#92400e');
      break;
    case 'TANK_REACTOR':
      b.cyl(0.95, 0.95, 3.6, 12, -1.05, 1.95, -0.1, '#ffffff');
      b.cyl(0.95, 0.95, 3.6, 12, 1.05, 1.95, -0.1, '#ffffff');
      b.sph(0.92, 10, 6, -1.05, 3.75, -0.1, '#cbd5e1');
      b.sph(0.92, 10, 6, 1.05, 3.75, -0.1, '#cbd5e1');
      b.box(2.2, 0.2, 0.24, 0, 3.4, -0.1, '#94a3b8');
      break;
    case 'FURNACE_STACK':
      b.box(2.8, 2.0, 2.2, -0.5, 1.15, 0, '#ffffff');
      b.cyl(0.32, 0.42, 4.9, 10, 1.55, 2.6, -0.8, '#334155');
      b.cyl(0.58, 0.58, 2.4, 10, 1.55, 1.4, 0.6, '#94a3b8');
      b.box(1.2, 0.24, 0.28, 0.5, 2.0, -0.4, '#64748b');
      break;
    case 'TECH_LAB_BAY':
      b.box(3.6, 1.05, 2.0, 0, 0.68, 0, '#e2e8f0');
      b.box(0.28, 2.6, 0.28, -1.65, 1.45, 0.65, '#1e293b');
      b.box(0.28, 2.6, 0.28, 1.65, 1.45, 0.65, '#1e293b');
      b.box(3.6, 0.36, 0.4, 0, 2.8, 0.65, '#ffffff');
      b.box(1.8, 1.5, 0.9, 0, 2.1, -1.2, '#475569');
      break;
  }
  return b.build();
}

function createAccLv2Geometry(): THREE.BufferGeometry {
  const b = createPartBuilder();
  b.box(0.55, 1.25, 0.45, 2.35, 1.1, 1.2, '#1e293b');
  b.box(0.35, 0.38, 0.08, 2.35, 1.35, 1.44, '#38bdf8');
  return b.build();
}

function createAccLv3Geometry(): THREE.BufferGeometry {
  const b = createPartBuilder();
  b.box(5.6, 0.14, 4.4, 0, 4.55, 0, '#94a3b8', -0.12, 0, 0);
  b.box(0.14, 4.5, 0.14, -2.55, 2.25, -1.9, '#475569');
  b.box(0.14, 4.5, 0.14, 2.55, 2.25, -1.9, '#475569');
  b.box(0.14, 4.2, 0.14, -2.55, 2.1, 1.85, '#475569');
  b.box(0.14, 4.2, 0.14, 2.55, 2.1, 1.85, '#475569');
  return b.build();
}

function createAccLv4Geometry(): THREE.BufferGeometry {
  const b = createPartBuilder();
  b.cyl(0.45, 0.45, 2.1, 10, -2.35, 1.2, -0.4, '#cbd5e1');
  b.box(0.4, 0.25, 0.3, 0, 4.35, 2.0, '#fef08a');
  return b.build();
}

function createAccLv5Geometry(): THREE.BufferGeometry {
  const b = createPartBuilder();
  b.box(1.8, 0.1, 1.1, -0.8, 4.9, -0.2, '#1d4ed8', -0.2, 0, 0);
  b.cyl(0.18, 0.24, 0.75, 8, 1.4, 5.05, 0.6, '#f59e0b');
  return b.build();
}

function createPosMandorBoothGeometry(): THREE.BufferGeometry {
  const b = createPartBuilder();
  // Concrete slab & half-brick walls
  b.box(4.2, 0.16, 3.2, 0, 0.08, 0, '#64748b');
  b.box(4.0, 1.1, 0.2, 0, 0.63, -1.45, '#94a3b8');
  b.box(0.2, 1.1, 2.8, -1.95, 0.63, -0.1, '#94a3b8');
  b.box(0.2, 1.1, 2.8, 1.95, 0.63, -0.1, '#94a3b8');
  // 4 wood corner posts
  b.box(0.14, 2.7, 0.14, -1.95, 1.43, -1.45, '#92400e');
  b.box(0.14, 2.7, 0.14, 1.95, 1.43, -1.45, '#92400e');
  b.box(0.14, 2.7, 0.14, -1.95, 1.43, 1.45, '#92400e');
  b.box(0.14, 2.7, 0.14, 1.95, 1.43, 1.45, '#92400e');
  // Sloped corrugated roof + yellow fascia signboard
  b.box(4.6, 0.12, 3.6, 0, 2.85, 0, '#cbd5e1', -0.12, 0, 0);
  b.box(2.4, 0.45, 0.08, 0, 2.55, 1.65, '#facc15');
  // Wood desk + cyan blueprint monitor + blue water gallon + yellow/black portal barrier
  b.box(1.8, 0.8, 0.7, 0, 0.56, -0.45, '#b45309');
  b.box(0.9, 0.55, 0.08, 0, 1.25, -0.5, '#38bdf8');
  b.cyl(0.22, 0.22, 0.52, 8, 1.3, 1.2, -0.6, '#0ea5e9');
  b.box(2.2, 0.14, 0.14, -1.6, 1.05, 1.4, '#facc15');
  return b.build();
}

function createClusterKioskGeometry(): THREE.BufferGeometry {
  const b = createPartBuilder();
  b.box(1.1, 0.12, 0.9, 0, 0.06, 0, '#475569');
  b.box(0.55, 1.5, 0.45, 0, 0.82, 0, '#1e293b');
  b.box(0.85, 0.58, 0.08, 0, 1.55, 0.18, '#38bdf8', -0.35, 0, 0);
  b.box(1.3, 0.08, 1.1, 0, 2.25, 0, '#ffffff', -0.15, 0, 0);
  return b.build();
}

function createClusterSignboardAtlas(): {
  texture: THREE.CanvasTexture;
  mesh: THREE.InstancedMesh;
  geo: THREE.BufferGeometry;
  mat: THREE.MeshBasicMaterial;
} {
  const w = 512;
  const rowH = 102;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = rowH * CLUSTER_IDS.length;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    for (let i = 0; i < CLUSTER_IDS.length; i++) {
      const cid = CLUSTER_IDS[i];
      const def = STATION_CLUSTERS[cid];
      const y = i * rowH;
      ctx.fillStyle = '#0f172a';
      ctx.fillRect(0, y, w, rowH);
      ctx.fillStyle = def.accentHex;
      ctx.fillRect(0, y, w, 12);
      ctx.fillRect(0, y + rowH - 8, w, 8);
      ctx.font = 'bold 34px sans-serif';
      ctx.fillStyle = '#f8fafc';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(CLUSTER_SHORT_LABELS[cid], w / 2, y + rowH / 2 + 2);
    }
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.needsUpdate = true;

  const geo = new THREE.PlaneGeometry(8.5, 1.65);
  const uvOffsets = new Float32Array(CLUSTER_IDS.length * 2);
  const uvScale = 1 / CLUSTER_IDS.length;
  for (let i = 0; i < CLUSTER_IDS.length; i++) {
    uvOffsets[i * 2] = 0;
    uvOffsets[i * 2 + 1] = 1 - (i + 1) * uvScale;
  }
  geo.setAttribute('aUvOffset', new THREE.InstancedBufferAttribute(uvOffsets, 2));

  const mat = new THREE.MeshBasicMaterial({
    map: texture,
    side: THREE.DoubleSide,
  });
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uUvScaleY = { value: uvScale };
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        '#include <common>\nattribute vec2 aUvOffset;\nuniform float uUvScaleY;\nvarying vec2 vAtlasUv;',
      )
      .replace(
        '#include <uv_vertex>',
        '#include <uv_vertex>\nvAtlasUv = vec2(uv.x, uv.y * uUvScaleY + aUvOffset.y);',
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        '#include <common>\nvarying vec2 vAtlasUv;',
      )
      .replace(
        '#include <map_fragment>',
        'vec4 sampledDiffuseColor = texture2D(map, vAtlasUv);\ndiffuseColor *= sampledDiffuseColor;',
      );
  };

  const mesh = new THREE.InstancedMesh(geo, mat, CLUSTER_IDS.length);
  for (let i = 0; i < CLUSTER_IDS.length; i++) {
    const def = STATION_CLUSTERS[CLUSTER_IDS[i]];
    _dummy.position.set(def.centerX, 6.2, def.centerZ);
    _dummy.rotation.set(0, Math.PI / 2, 0);
    _dummy.scale.set(1, 1, 1);
    _dummy.updateMatrix();
    mesh.setMatrixAt(i, _dummy.matrix);
  }
  mesh.instanceMatrix.needsUpdate = true;
  mesh.frustumCulled = false;

  return { texture, mesh, geo, mat };
}

/**
 * Renders all 27 stations across 6 Dual-Facing Processing Avenue compounds using:
 * - 1 I/O floor pads InstancedMesh
 * - 1 locked foundation InstancedMesh (Lv.0)
 * - 7 distinctive Archetype InstancedMeshes (Lv.1+)
 * - 4 cumulative Upgrade Accessory InstancedMeshes (Lv.2..5)
 * - 1 roof status beacons InstancedMesh + 1 cluster gate signboard atlas
 */
export class StationCompoundsManager {
  public readonly group = new THREE.Group();
  private readonly geometries: THREE.BufferGeometry[] = [];
  private readonly materials: THREE.Material[] = [];
  private readonly textures: THREE.Texture[] = [];

  private readonly ioPadsInst: THREE.InstancedMesh;
  private readonly lockedFoundInst: THREE.InstancedMesh;
  private readonly archetypeInsts: Record<StationArchetype, THREE.InstancedMesh>;
  private readonly accLv2Inst: THREE.InstancedMesh;
  private readonly accLv3Inst: THREE.InstancedMesh;
  private readonly accLv4Inst: THREE.InstancedMesh;
  private readonly accLv5Inst: THREE.InstancedMesh;
  private readonly beaconsInst: THREE.InstancedMesh;

  private readonly cachedLevels = new Int8Array(STATION_CATALOG.length).fill(-1);
  private elapsed = 0;

  constructor() {
    this.group.name = 'StationCompoundsManager';

    // 1. I/O floor pads
    const padGeo = new THREE.PlaneGeometry(2.3, 1.9);
    padGeo.rotateX(-Math.PI / 2);
    const padMat = new THREE.MeshBasicMaterial({
      color: '#ffffff',
      transparent: true,
      opacity: 0.72,
      side: THREE.DoubleSide,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    });
    this.geometries.push(padGeo);
    this.materials.push(padMat);

    const padCount = STATION_CATALOG.length * 2 + 1;
    this.ioPadsInst = new THREE.InstancedMesh(padGeo, padMat, padCount);
    this.ioPadsInst.frustumCulled = false;
    let pIdx = 0;
    for (let i = 0; i < STATION_CATALOG.length; i++) {
      const st = STATION_CATALOG[i];
      const inPos = getStationPortWorldPos(st.id, 'in');
      const outPos = getStationPortWorldPos(st.id, 'out');

      _dummy.position.set(inPos.x, 0.04, inPos.z);
      _dummy.rotation.set(0, st.facingYaw, 0);
      _dummy.scale.set(1, 1, 1);
      _dummy.updateMatrix();
      this.ioPadsInst.setMatrixAt(pIdx, _dummy.matrix);
      _tmpCol.set('#22c55e');
      this.ioPadsInst.setColorAt(pIdx, _tmpCol);
      pIdx++;

      _dummy.position.set(outPos.x, 0.04, outPos.z);
      _dummy.rotation.set(0, st.facingYaw, 0);
      _dummy.scale.set(1, 1, 1);
      _dummy.updateMatrix();
      this.ioPadsInst.setMatrixAt(pIdx, _dummy.matrix);
      _tmpCol.set('#f97316');
      this.ioPadsInst.setColorAt(pIdx, _tmpCol);
      pIdx++;
    }

    _dummy.position.set(-414, 0.04, 314);
    _dummy.rotation.set(0, 0, 0);
    _dummy.scale.set(3.2, 1, 2.8);
    _dummy.updateMatrix();
    this.ioPadsInst.setMatrixAt(pIdx, _dummy.matrix);
    _tmpCol.set('#f59e0b');
    this.ioPadsInst.setColorAt(pIdx, _tmpCol);
    this.ioPadsInst.instanceMatrix.needsUpdate = true;
    if (this.ioPadsInst.instanceColor) this.ioPadsInst.instanceColor.needsUpdate = true;
    this.group.add(this.ioPadsInst);

    const sharedMat = new THREE.MeshStandardMaterial({
      color: '#ffffff',
      vertexColors: true,
      roughness: 0.68,
      metalness: 0.25,
    });
    this.materials.push(sharedMat);

    // 2. Locked foundation (Lv.0)
    const foundGeo = createLockedFoundationGeometry();
    this.geometries.push(foundGeo);
    this.lockedFoundInst = new THREE.InstancedMesh(foundGeo, sharedMat, STATION_CATALOG.length);
    this.lockedFoundInst.receiveShadow = true;
    this.lockedFoundInst.frustumCulled = false;
    this.lockedFoundInst.count = 0;
    this.group.add(this.lockedFoundInst);

    // 3. 7 Archetype InstancedMeshes (Lv.1+)
    const archMap = {} as Record<StationArchetype, THREE.InstancedMesh>;
    for (let a = 0; a < ARCHETYPE_IDS.length; a++) {
      const arch = ARCHETYPE_IDS[a];
      const geo = createArchetypeGeometry(arch);
      this.geometries.push(geo);
      const maxForArch = STATION_CATALOG.filter((s) => s.archetype === arch).length;
      const inst = new THREE.InstancedMesh(geo, sharedMat, Math.max(1, maxForArch));
      inst.castShadow = true;
      inst.receiveShadow = true;
      inst.frustumCulled = false;
      inst.count = 0;
      this.group.add(inst);
      archMap[arch] = inst;
    }
    this.archetypeInsts = archMap;

    // 4. 4 Cumulative Accessory InstancedMeshes (Lv.2..5)
    const mkAcc = (geo: THREE.BufferGeometry): THREE.InstancedMesh => {
      this.geometries.push(geo);
      const inst = new THREE.InstancedMesh(geo, sharedMat, STATION_CATALOG.length);
      inst.castShadow = true;
      inst.frustumCulled = false;
      inst.count = 0;
      this.group.add(inst);
      return inst;
    };
    this.accLv2Inst = mkAcc(createAccLv2Geometry());
    this.accLv3Inst = mkAcc(createAccLv3Geometry());
    this.accLv4Inst = mkAcc(createAccLv4Geometry());
    this.accLv5Inst = mkAcc(createAccLv5Geometry());

    // 5. Roof status beacons
    const beaconGeo = new THREE.SphereGeometry(0.32, 8, 6);
    const beaconMat = new THREE.MeshBasicMaterial({ color: '#ffffff' });
    this.geometries.push(beaconGeo);
    this.materials.push(beaconMat);
    this.beaconsInst = new THREE.InstancedMesh(beaconGeo, beaconMat, STATION_CATALOG.length);
    this.beaconsInst.frustumCulled = false;
    this.beaconsInst.count = 0;
    this.group.add(this.beaconsInst);

    // 6. Cluster gate signboards
    const atlas = createClusterSignboardAtlas();
    this.geometries.push(atlas.geo);
    this.materials.push(atlas.mat);
    this.textures.push(atlas.texture);
    this.group.add(atlas.mesh);

    // 7. Pos Mandor Utama Booth (1 draw call)
    const mandorGeo = createPosMandorBoothGeometry();
    this.geometries.push(mandorGeo);
    const mandorMesh = new THREE.Mesh(mandorGeo, sharedMat);
    mandorMesh.position.set(POS_MANDOR_BOOTH_DEF.x, 0, POS_MANDOR_BOOTH_DEF.z);
    mandorMesh.rotation.y = POS_MANDOR_BOOTH_DEF.yaw;
    mandorMesh.castShadow = true;
    mandorMesh.receiveShadow = true;
    this.group.add(mandorMesh);

    // 8. 6 Cluster Gate Kiosks (1 InstancedMesh draw call)
    const kioskGeo = createClusterKioskGeometry();
    this.geometries.push(kioskGeo);
    const kioskInst = new THREE.InstancedMesh(kioskGeo, sharedMat, CLUSTER_KIOSK_DEFS.length);
    kioskInst.castShadow = true;
    kioskInst.receiveShadow = true;
    kioskInst.frustumCulled = false;
    for (let i = 0; i < CLUSTER_KIOSK_DEFS.length; i++) {
      const k = CLUSTER_KIOSK_DEFS[i];
      _dummy.position.set(k.x, 0, k.z);
      _dummy.rotation.set(0, k.yaw, 0);
      _dummy.scale.set(1, 1, 1);
      _dummy.updateMatrix();
      kioskInst.setMatrixAt(i, _dummy.matrix);
      _tmpCol.set(STATION_CLUSTERS[k.clusterId].accentHex);
      kioskInst.setColorAt(i, _tmpCol);
    }
    kioskInst.instanceMatrix.needsUpdate = true;
    if (kioskInst.instanceColor) kioskInst.instanceColor.needsUpdate = true;
    this.group.add(kioskInst);
  }

  public sync(
    dt: number,
    liveWorld?: FacilityEcsWorld | null,
    serialized?: SerializedFacilityWorld | null,
  ): void {
    this.elapsed += dt;

    let levelsDirty = false;
    let activeBeacons = 0;

    for (let i = 0; i < STATION_CATALOG.length; i++) {
      const st = STATION_CATALOG[i];
      let level = 0;
      let status: MachineRunStatus = 'LOCKED';

      if (liveWorld) {
        const m = liveWorld.machines[st.id];
        level = m.level;
        status = m.status;
      } else if (serialized) {
        const snap = serialized.stations[st.id as StationId];
        if (snap) {
          level = snap.level;
          status = snap.status ?? (level > 0 ? 'IDLE' : 'LOCKED');
        }
      }

      if (this.cachedLevels[i] !== level) {
        levelsDirty = true;
      }

      if (level <= 0 || status === 'LOCKED') continue;

      _dummy.position.set(st.x, 5.45, st.z);
      _dummy.rotation.set(0, 0, 0);

      if (status === 'OUTPUT_BLOCKED') {
        const flash = Math.sin(this.elapsed * 14 + i) > 0 ? 1.35 : 0.72;
        _dummy.scale.set(flash, flash, flash);
        _tmpCol.set('#f59e0b');
      } else if (status === 'PROCESSING') {
        const pulse = 1.0 + Math.sin(this.elapsed * 6 + i) * 0.22;
        _dummy.scale.set(pulse, pulse, pulse);
        _tmpCol.set('#22c55e');
      } else if (status === 'NO_POWER') {
        _dummy.scale.set(0.85, 0.85, 0.85);
        _tmpCol.set('#ef4444');
      } else {
        _dummy.scale.set(0.8, 0.8, 0.8);
        _tmpCol.set('#38bdf8');
      }

      _dummy.updateMatrix();
      this.beaconsInst.setMatrixAt(activeBeacons, _dummy.matrix);
      this.beaconsInst.setColorAt(activeBeacons, _tmpCol);
      activeBeacons++;
    }

    if (levelsDirty) {
      let foundCount = 0;
      let lv2Count = 0;
      let lv3Count = 0;
      let lv4Count = 0;
      let lv5Count = 0;
      for (let a = 0; a < ARCHETYPE_IDS.length; a++) {
        this.archetypeInsts[ARCHETYPE_IDS[a]].count = 0;
      }

      for (let i = 0; i < STATION_CATALOG.length; i++) {
        const st = STATION_CATALOG[i];
        let level = 0;
        if (liveWorld) {
          level = liveWorld.machines[st.id].level;
        } else if (serialized) {
          level = serialized.stations[st.id as StationId]?.level ?? 0;
        }
        this.cachedLevels[i] = level;

        _dummy.position.set(st.x, 0, st.z);
        _dummy.rotation.set(0, st.facingYaw, 0);
        _dummy.scale.set(1, 1, 1);
        _dummy.updateMatrix();

        if (level <= 0) {
          this.lockedFoundInst.setMatrixAt(foundCount, _dummy.matrix);
          _tmpCol.set('#ffffff');
          this.lockedFoundInst.setColorAt(foundCount, _tmpCol);
          foundCount++;
          continue;
        }

        const archInst = this.archetypeInsts[st.archetype];
        const idx = archInst.count;
        archInst.setMatrixAt(idx, _dummy.matrix);
        _tmpCol.set(st.accentHex);
        archInst.setColorAt(idx, _tmpCol);
        archInst.count = idx + 1;

        _tmpCol.set('#ffffff');
        if (level >= 2) {
          this.accLv2Inst.setMatrixAt(lv2Count, _dummy.matrix);
          this.accLv2Inst.setColorAt(lv2Count, _tmpCol);
          lv2Count++;
        }
        if (level >= 3) {
          this.accLv3Inst.setMatrixAt(lv3Count, _dummy.matrix);
          this.accLv3Inst.setColorAt(lv3Count, _tmpCol);
          lv3Count++;
        }
        if (level >= 4) {
          this.accLv4Inst.setMatrixAt(lv4Count, _dummy.matrix);
          this.accLv4Inst.setColorAt(lv4Count, _tmpCol);
          lv4Count++;
        }
        if (level >= 5) {
          this.accLv5Inst.setMatrixAt(lv5Count, _dummy.matrix);
          this.accLv5Inst.setColorAt(lv5Count, _tmpCol);
          lv5Count++;
        }
      }

      this.lockedFoundInst.count = foundCount;
      this.lockedFoundInst.instanceMatrix.needsUpdate = true;
      if (this.lockedFoundInst.instanceColor) this.lockedFoundInst.instanceColor.needsUpdate = true;

      for (let a = 0; a < ARCHETYPE_IDS.length; a++) {
        const inst = this.archetypeInsts[ARCHETYPE_IDS[a]];
        if (inst.count > 0) {
          inst.instanceMatrix.needsUpdate = true;
          if (inst.instanceColor) inst.instanceColor.needsUpdate = true;
        }
      }

      const updateAcc = (inst: THREE.InstancedMesh, count: number): void => {
        inst.count = count;
        if (count > 0) {
          inst.instanceMatrix.needsUpdate = true;
          if (inst.instanceColor) inst.instanceColor.needsUpdate = true;
        }
      };
      updateAcc(this.accLv2Inst, lv2Count);
      updateAcc(this.accLv3Inst, lv3Count);
      updateAcc(this.accLv4Inst, lv4Count);
      updateAcc(this.accLv5Inst, lv5Count);
    }

    this.beaconsInst.count = activeBeacons;
    if (activeBeacons > 0) {
      this.beaconsInst.instanceMatrix.needsUpdate = true;
      if (this.beaconsInst.instanceColor) this.beaconsInst.instanceColor.needsUpdate = true;
    }
  }

  public dispose(): void {
    for (const g of this.geometries) g.dispose();
    for (const m of this.materials) m.dispose();
    for (const t of this.textures) t.dispose();
  }
}
