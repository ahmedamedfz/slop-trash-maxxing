import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import {
  STATION_CATALOG,
  STATION_CLUSTERS,
  getStationPortWorldPos,
  type StationClusterId,
  type StationId,
} from '../sim/config/stationCatalog';
import type { FacilityEcsWorld, MachineRunStatus } from '../sim/ecs/types';
import type { SerializedFacilityWorld } from '../sim/ecs/types';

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

const CLUSTER_SHORT_LABELS: Readonly<Record<StationClusterId, string>> = {
  organic_biofuel: '1. ORGANIK & BIOFUEL',
  plastic_upcycling: '2. PLASTIK UPCYCLING',
  paper_textile: '3. KERTAS & TEKSTIL',
  metal_glass: '4. LOGAM & KACA',
  hazmat_ewaste: '5. HAZMAT B3 & E-WASTE',
  green_tech_lab: '6. LAB TEKNOLOGI HIJAU',
};

function createOpenFrontBayGeometry(): THREE.BufferGeometry {
  // Local -Z = solid back wall (faces West outward), local +Z = open front toward service road
  const parts: THREE.BufferGeometry[] = [];
  const pushBox = (w: number, h: number, d: number, x: number, y: number, z: number): void => {
    const g = new THREE.BoxGeometry(w, h, d);
    const nonIdx = g.index ? g.toNonIndexed() : g;
    if (nonIdx !== g) g.dispose();
    nonIdx.translate(x, y, z);
    parts.push(nonIdx);
  };
  // Concrete pad base
  pushBox(5.6, 0.24, 4.6, 0, 0.12, 0.3);
  // Solid back wall (-Z)
  pushBox(5.4, 3.8, 0.24, 0, 2.02, -1.85);
  // Left & right structural columns
  pushBox(0.28, 3.8, 0.28, -2.55, 2.02, 1.55);
  pushBox(0.28, 3.8, 0.28, 2.55, 2.02, 1.55);
  // Roof cap
  pushBox(5.6, 0.24, 3.9, 0, 4.02, -0.15);
  // Front fascia header bar (+Z)
  pushBox(5.4, 0.62, 0.18, 0, 3.65, 1.65);

  const merged = mergeGeometries(parts, false);
  for (let i = 0; i < parts.length; i++) parts[i].dispose();
  if (!merged) throw new Error('Failed to merge station bay geometry');
  merged.computeVertexNormals();
  return merged;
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

  // Map a unit quad into 5 instanced cluster signs using per-instance UV attribute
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
    // Place cluster gate sign overhead at the East roadside edge clear of individual bays
    _dummy.position.set(def.centerX + 15.5, 5.8, def.centerZ);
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
 * Renders all 22 specialized stations across the 5 West-South Industrial Corridor compounds,
 * 45 physical I/O floor pads (22 Green In + 22 Orange Out + Central Staging Yard),
 * 22 status beacons, and 5 cluster gate fascia signboards in EXACTLY 4 draw calls total!
 */
export class StationCompoundsManager {
  public readonly group = new THREE.Group();
  private readonly geometries: THREE.BufferGeometry[] = [];
  private readonly materials: THREE.Material[] = [];
  private readonly textures: THREE.Texture[] = [];

  private readonly ioPadsInst: THREE.InstancedMesh;
  private readonly shellsInst: THREE.InstancedMesh;
  private readonly beaconsInst: THREE.InstancedMesh;
  private elapsed = 0;
  private lastShellKey = '';

  constructor() {
    this.group.name = 'StationCompoundsManager';

    // 1. Single InstancedMesh for all 45 I/O floor pads (22 In Green + 22 Out Orange + 1 Central Staging Amber)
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
      _tmpCol.set('#22c55e'); // Green Input Hopper
      this.ioPadsInst.setColorAt(pIdx, _tmpCol);
      pIdx++;

      _dummy.position.set(outPos.x, 0.04, outPos.z);
      _dummy.rotation.set(0, st.facingYaw, 0);
      _dummy.scale.set(1, 1, 1);
      _dummy.updateMatrix();
      this.ioPadsInst.setMatrixAt(pIdx, _dummy.matrix);
      _tmpCol.set('#f97316'); // Orange Output Pallet / Pile
      this.ioPadsInst.setColorAt(pIdx, _tmpCol);
      pIdx++;
    }

    // Central Staging Yard at (-414, 314)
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

    // 2. Single InstancedMesh for all 22 station bay shells (FACILITY_YAW open-front)
    const bayGeo = createOpenFrontBayGeometry();
    const bayMat = new THREE.MeshStandardMaterial({
      color: '#ffffff',
      roughness: 0.72,
      metalness: 0.25,
    });
    this.geometries.push(bayGeo);
    this.materials.push(bayMat);

    this.shellsInst = new THREE.InstancedMesh(bayGeo, bayMat, STATION_CATALOG.length);
    this.shellsInst.receiveShadow = true;
    this.shellsInst.castShadow = false;
    for (let i = 0; i < STATION_CATALOG.length; i++) {
      const st = STATION_CATALOG[i];
      _dummy.position.set(st.x, 0, st.z);
      _dummy.rotation.set(0, st.facingYaw, 0);
      _dummy.scale.set(1, 1, 1);
      _dummy.updateMatrix();
      this.shellsInst.setMatrixAt(i, _dummy.matrix);
      _tmpCol.set('#334155');
      this.shellsInst.setColorAt(i, _tmpCol);
    }
    this.shellsInst.instanceMatrix.needsUpdate = true;
    if (this.shellsInst.instanceColor) this.shellsInst.instanceColor.needsUpdate = true;
    this.group.add(this.shellsInst);

    // 3. Single InstancedMesh for all 22 roof status beacons
    const beaconGeo = new THREE.SphereGeometry(0.32, 8, 6);
    const beaconMat = new THREE.MeshBasicMaterial({ color: '#ffffff' });
    this.geometries.push(beaconGeo);
    this.materials.push(beaconMat);

    this.beaconsInst = new THREE.InstancedMesh(beaconGeo, beaconMat, STATION_CATALOG.length);
    this.beaconsInst.count = 0;
    this.group.add(this.beaconsInst);

    // 4. Single InstancedMesh atlas for all 5 cluster gate signboards
    const atlas = createClusterSignboardAtlas();
    this.geometries.push(atlas.geo);
    this.materials.push(atlas.mat);
    this.textures.push(atlas.texture);
    this.group.add(atlas.mesh);
  }

  /**
   * Updates station shell colors (locked vs active) & animated roof status beacons.
   * Accepts either live `FacilityEcsWorld` or sparse `SerializedFacilityWorld`.
   */
  public sync(
    dt: number,
    liveWorld?: FacilityEcsWorld | null,
    serialized?: SerializedFacilityWorld | null,
  ): void {
    this.elapsed += dt;

    let shellKey = '';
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

      shellKey += level > 0 ? '1' : '0';
      if (level <= 0 || status === 'LOCKED') continue;

      _dummy.position.set(st.x, 4.55, st.z);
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
        // IDLE
        _dummy.scale.set(0.8, 0.8, 0.8);
        _tmpCol.set('#38bdf8');
      }

      _dummy.updateMatrix();
      this.beaconsInst.setMatrixAt(activeBeacons, _dummy.matrix);
      this.beaconsInst.setColorAt(activeBeacons, _tmpCol);
      activeBeacons++;
    }

    if (shellKey !== this.lastShellKey) {
      this.lastShellKey = shellKey;
      for (let i = 0; i < STATION_CATALOG.length; i++) {
        const st = STATION_CATALOG[i];
        const unlocked = shellKey[i] === '1';
        _tmpCol.set(unlocked ? st.accentHex : '#334155');
        this.shellsInst.setColorAt(i, _tmpCol);
      }
      if (this.shellsInst.instanceColor) this.shellsInst.instanceColor.needsUpdate = true;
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
