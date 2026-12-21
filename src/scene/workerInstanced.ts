import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { MATERIAL_LIST } from '../sim/config/materialCatalog';
import { resolvePortAnchor } from '../sim/ecs/logisticsSystem';
import {
  WorkerStateCode,
  WorkerVehicleTier,
  type FacilityEcsWorld,
  type LogisticsRoute,
  type WorkerSoAStore,
} from '../sim/ecs/types';

const _dummy = new THREE.Object3D();
const _tmpCol = new THREE.Color();

const MAX_WORKERS = 256;
const MAX_ROUTE_LINES = 64;

const PPE_VEST_HEX: readonly string[] = [
  '#cbd5e1', // PPE 0: Kaos abu/putih
  '#f97316', // PPE 1: Rompi Oranye + Gloves/Boot
  '#0284c7', // PPE 2: Rompi Biru + Respirator
  '#facc15', // PPE 3: Baju Hazmat Kuning (ZONA 5 B3)
  '#22c55e', // PPE 4: APD Pro Hijau Limau
];

function buildMergedColoredGeo(
  parts: Array<{ geo: THREE.BufferGeometry; color: string; x: number; y: number; z: number; rx?: number }>,
): THREE.BufferGeometry {
  const prepared: THREE.BufferGeometry[] = [];
  for (let i = 0; i < parts.length; i++) {
    const p = parts[i];
    const g = p.geo.toNonIndexed();
    if (p.rx) g.rotateX(p.rx);
    g.translate(p.x, p.y, p.z);
    if (!g.getAttribute('normal')) g.computeVertexNormals();
    const vCount = g.getAttribute('position').count;
    if (!g.getAttribute('uv')) g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(vCount * 2), 2));
    _tmpCol.set(p.color);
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
  for (let i = 0; i < prepared.length; i++) prepared[i].dispose();
  if (!merged) throw new Error('Failed to merge worker geometry');
  return merged;
}

/**
 * Phase M1.4: Rigid multi-part InstancedMesh renderer for Humanoid Workers with Woven Caping,
 * individual PPE vest colors, swinging arms/legs (NO SkinnedMesh!), and tiered vehicles.
 * 6 InstancedMeshes total (0 draw calls when worker count === 0) + 1 optional LineSegments.
 */
export class WorkerInstancedManager {
  public readonly group = new THREE.Group();
  private readonly headCapingInst: THREE.InstancedMesh;
  private readonly torsoInst: THREE.InstancedMesh;
  private readonly limbInst: THREE.InstancedMesh;
  private readonly vehicleHandInst: THREE.InstancedMesh;
  private readonly vehicleMotorInst: THREE.InstancedMesh;
  private readonly cargoInst: THREE.InstancedMesh;
  private readonly routeLines: THREE.LineSegments;
  private readonly routePositions: Float32Array;
  private readonly routeColors: Float32Array;
  private readonly geometries: THREE.BufferGeometry[] = [];
  private readonly materials: THREE.Material[] = [];

  private elapsed = 0;

  constructor() {
    this.group.name = 'WorkerInstancedManager';

    // 1. Head + Indonesian Woven Caping (matching playerMesh.ts silhouette)
    const headCapingGeo = buildMergedColoredGeo([
      { geo: new THREE.SphereGeometry(0.22, 10, 8), color: '#e0ac69', x: 0, y: 1.54, z: 0 },
      { geo: new THREE.ConeGeometry(0.52, 0.26, 12), color: '#eab308', x: 0, y: 1.80, z: 0 },
      { geo: new THREE.TorusGeometry(0.51, 0.03, 5, 12), color: '#92400e', x: 0, y: 1.68, z: 0, rx: Math.PI / 2 },
    ]);
    // 2. Torso (colored by individual PPE level 0..4)
    const torsoGeo = new THREE.BoxGeometry(0.54, 0.64, 0.32);
    // 3. Limbs (2 legs + 2 arms per worker = MAX_WORKERS * 4)
    const limbGeo = new THREE.BoxGeometry(0.15, 0.56, 0.16);
    limbGeo.translate(0, -0.26, 0); // pivot at shoulder / hip!
    // 4. Handcart / Pallet Jack merged geometry
    const handVehicleGeo = buildMergedColoredGeo([
      { geo: new THREE.BoxGeometry(0.95, 0.48, 1.25), color: '#ffffff', x: 0, y: 0.45, z: 0 },
      { geo: new THREE.BoxGeometry(0.08, 0.08, 0.72), color: '#78350f', x: -0.36, y: 0.68, z: 0.78 },
      { geo: new THREE.BoxGeometry(0.08, 0.08, 0.72), color: '#78350f', x: 0.36, y: 0.68, z: 0.78 },
      { geo: new THREE.CylinderGeometry(0.24, 0.24, 0.12, 10), color: '#0f172a', x: -0.52, y: 0.24, z: 0, rx: Math.PI / 2 },
      { geo: new THREE.CylinderGeometry(0.24, 0.24, 0.12, 10), color: '#0f172a', x: 0.52, y: 0.24, z: 0, rx: Math.PI / 2 },
    ]);
    // 5. Motor Cart (Viar) / Mini Pickup merged geometry
    const motorVehicleGeo = buildMergedColoredGeo([
      { geo: new THREE.BoxGeometry(1.15, 0.85, 0.9), color: '#ffffff', x: 0, y: 0.72, z: 0.9 },
      { geo: new THREE.BoxGeometry(1.25, 0.55, 1.6), color: '#334155', x: 0, y: 0.62, z: -0.45 },
      { geo: new THREE.CylinderGeometry(0.28, 0.28, 0.16, 10), color: '#0f172a', x: 0, y: 0.28, z: 1.1, rx: Math.PI / 2 },
      { geo: new THREE.CylinderGeometry(0.28, 0.28, 0.16, 10), color: '#0f172a', x: -0.66, y: 0.28, z: -0.75, rx: Math.PI / 2 },
      { geo: new THREE.CylinderGeometry(0.28, 0.28, 0.16, 10), color: '#0f172a', x: 0.66, y: 0.28, z: -0.75, rx: Math.PI / 2 },
    ]);
    const cargoGeo = new THREE.BoxGeometry(0.62, 0.44, 0.56);

    this.geometries.push(headCapingGeo, torsoGeo, limbGeo, handVehicleGeo, motorVehicleGeo, cargoGeo);

    const vColorMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.72 });
    const stdMat = new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.74 });
    const vVehMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.64, metalness: 0.22 });
    const cargoMat = new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.8 });
    this.materials.push(vColorMat, stdMat, vVehMat, cargoMat);

    this.headCapingInst = new THREE.InstancedMesh(headCapingGeo, vColorMat, MAX_WORKERS);
    this.torsoInst = new THREE.InstancedMesh(torsoGeo, stdMat, MAX_WORKERS);
    this.limbInst = new THREE.InstancedMesh(limbGeo, stdMat, MAX_WORKERS * 4);
    this.vehicleHandInst = new THREE.InstancedMesh(handVehicleGeo, vVehMat, MAX_WORKERS);
    this.vehicleMotorInst = new THREE.InstancedMesh(motorVehicleGeo, vVehMat, MAX_WORKERS);
    this.cargoInst = new THREE.InstancedMesh(cargoGeo, cargoMat, MAX_WORKERS);

    for (const inst of [
      this.headCapingInst,
      this.torsoInst,
      this.limbInst,
      this.vehicleHandInst,
      this.vehicleMotorInst,
      this.cargoInst,
    ]) {
      inst.count = 0;
      inst.frustumCulled = false;
      this.group.add(inst);
    }

    // Optional route visualization lines (1 draw call, default hidden)
    const lineGeo = new THREE.BufferGeometry();
    this.routePositions = new Float32Array(MAX_ROUTE_LINES * 2 * 3);
    this.routeColors = new Float32Array(MAX_ROUTE_LINES * 2 * 3);
    lineGeo.setAttribute('position', new THREE.BufferAttribute(this.routePositions, 3));
    lineGeo.setAttribute('color', new THREE.BufferAttribute(this.routeColors, 3));
    lineGeo.setDrawRange(0, 0);
    this.geometries.push(lineGeo);

    const lineMat = new THREE.LineBasicMaterial({
      vertexColors: true,
      transparent: true,
      opacity: 0.72,
    });
    this.materials.push(lineMat);
    this.routeLines = new THREE.LineSegments(lineGeo, lineMat);
    this.routeLines.visible = false;
    this.routeLines.frustumCulled = false;
    this.group.add(this.routeLines);
  }

  public setShowLogisticsRoutes(visible: boolean): void {
    this.routeLines.visible = visible;
  }

  public sync(
    dtSec: number,
    workers: WorkerSoAStore | null,
    world: FacilityEcsWorld | null,
    routes: readonly LogisticsRoute[] | null,
  ): void {
    this.elapsed += dtSec;

    if (this.routeLines.visible && world && routes) {
      let lineIdx = 0;
      const maxLines = Math.min(routes.length, MAX_ROUTE_LINES);
      for (let r = 0; r < maxLines; r++) {
        const route = routes[r];
        if (!route.enabled) continue;
        const src = resolvePortAnchor(world, route.source);
        const dst = resolvePortAnchor(world, route.destination);
        const pOff = lineIdx * 6;
        this.routePositions[pOff] = src.x;
        this.routePositions[pOff + 1] = 0.65;
        this.routePositions[pOff + 2] = src.z;
        this.routePositions[pOff + 3] = dst.x;
        this.routePositions[pOff + 4] = 0.65;
        this.routePositions[pOff + 5] = dst.z;

        _tmpCol.set(route.priority === 1 ? '#22c55e' : '#38bdf8');
        this.routeColors[pOff] = _tmpCol.r;
        this.routeColors[pOff + 1] = _tmpCol.g;
        this.routeColors[pOff + 2] = _tmpCol.b;
        this.routeColors[pOff + 3] = _tmpCol.r;
        this.routeColors[pOff + 4] = _tmpCol.g;
        this.routeColors[pOff + 5] = _tmpCol.b;
        lineIdx += 1;
      }
      this.routeLines.geometry.setDrawRange(0, lineIdx * 2);
      (this.routeLines.geometry.getAttribute('position') as THREE.BufferAttribute).needsUpdate = true;
      (this.routeLines.geometry.getAttribute('color') as THREE.BufferAttribute).needsUpdate = true;
    }

    if (!workers || workers.count === 0) {
      this.headCapingInst.count = 0;
      this.torsoInst.count = 0;
      this.limbInst.count = 0;
      this.vehicleHandInst.count = 0;
      this.vehicleMotorInst.count = 0;
      this.cargoInst.count = 0;
      return;
    }

    let bodyCount = 0;
    let limbCount = 0;
    let handCount = 0;
    let motorCount = 0;
    let cargoCount = 0;
    const count = Math.min(workers.count, MAX_WORKERS);

    for (let i = 0; i < count; i++) {
      if (!workers.alive[i]) continue;
      const wx = workers.x[i];
      const wz = workers.z[i];
      const yaw = workers.facingYaw[i];
      const tier = workers.vehicleTier[i] as WorkerVehicleTier;
      const st = workers.state[i];
      const ppe = Math.min(4, workers.ppeLevel[i]);

      const isMoving =
        st === WorkerStateCode.MOVE_TO_SOURCE ||
        st === WorkerStateCode.MOVE_TO_DEST ||
        st === WorkerStateCode.RESTING;
      const isDrama =
        st === WorkerStateCode.SLACKING_WARUNG ||
        st === WorkerStateCode.CART_FLAT_TIRE ||
        st === WorkerStateCode.HAZMAT_REFUSAL;

      const sinY = Math.sin(yaw);
      const cosY = Math.cos(yaw);
      const walkBob = isMoving ? Math.abs(Math.sin(this.elapsed * 9 + i)) * 0.06 : 0;
      const walkSwing = isMoving ? Math.sin(this.elapsed * 9 + i) * 0.55 : 0;
      const dramaNod = isDrama ? Math.sin(this.elapsed * 5 + i) * 0.14 : 0;

      // Offset worker slightly forward when driving motor cart/pickup so they don't clip into bed
      const driverFwd = tier >= WorkerVehicleTier.MOTOR_CART ? 0.65 : 0;
      const px = wx + sinY * driverFwd;
      const pz = wz + cosY * driverFwd;

      // 1. Head + Caping
      _dummy.position.set(px, walkBob, pz);
      _dummy.rotation.set(dramaNod, yaw, 0);
      _dummy.scale.set(1, 1, 1);
      _dummy.updateMatrix();
      this.headCapingInst.setMatrixAt(bodyCount, _dummy.matrix);

      // 2. Torso with PPE color (or drama flash)
      _dummy.position.set(px, 1.0 + walkBob, pz);
      _dummy.rotation.set(0, yaw, 0);
      _dummy.updateMatrix();
      this.torsoInst.setMatrixAt(bodyCount, _dummy.matrix);
      if (st === WorkerStateCode.HAZMAT_REFUSAL) {
        _tmpCol.set('#ef4444');
      } else if (st === WorkerStateCode.CART_FLAT_TIRE) {
        _tmpCol.set('#f97316');
      } else {
        _tmpCol.set(PPE_VEST_HEX[ppe] ?? PPE_VEST_HEX[0]);
      }
      this.torsoInst.setColorAt(bodyCount, _tmpCol);
      bodyCount += 1;

      // 3. 4 Rigid Limbs (2 legs + 2 arms)
      const legCol = ppe >= 3 ? '#facc15' : '#334155';
      const armCol = ppe >= 3 ? '#facc15' : '#e0ac69';

      // Left leg
      _dummy.position.set(px - cosY * 0.14, 0.64 + walkBob, pz + sinY * 0.14);
      _dummy.rotation.set(walkSwing, yaw, 0);
      _dummy.updateMatrix();
      this.limbInst.setMatrixAt(limbCount, _dummy.matrix);
      _tmpCol.set(legCol);
      this.limbInst.setColorAt(limbCount++, _tmpCol);

      // Right leg
      _dummy.position.set(px + cosY * 0.14, 0.64 + walkBob, pz - sinY * 0.14);
      _dummy.rotation.set(-walkSwing, yaw, 0);
      _dummy.updateMatrix();
      this.limbInst.setMatrixAt(limbCount, _dummy.matrix);
      this.limbInst.setColorAt(limbCount++, _tmpCol);

      // Left arm
      _dummy.position.set(px - cosY * 0.34, 1.24 + walkBob, pz + sinY * 0.34);
      _dummy.rotation.set(-walkSwing * 0.75, yaw, 0);
      _dummy.updateMatrix();
      this.limbInst.setMatrixAt(limbCount, _dummy.matrix);
      _tmpCol.set(armCol);
      this.limbInst.setColorAt(limbCount++, _tmpCol);

      // Right arm
      _dummy.position.set(px + cosY * 0.34, 1.24 + walkBob, pz - sinY * 0.34);
      _dummy.rotation.set(walkSwing * 0.75, yaw, 0);
      _dummy.updateMatrix();
      this.limbInst.setMatrixAt(limbCount, _dummy.matrix);
      this.limbInst.setColorAt(limbCount++, _tmpCol);

      // 4/5. Vehicle InstancedMesh
      if (tier === WorkerVehicleTier.HANDCART || tier === WorkerVehicleTier.PALLET_JACK) {
        _dummy.position.set(wx - sinY * 1.15, 0, wz - cosY * 1.15);
        _dummy.rotation.set(0, yaw, 0);
        _dummy.scale.set(
          tier === WorkerVehicleTier.PALLET_JACK ? 1.2 : 1.0,
          1,
          tier === WorkerVehicleTier.PALLET_JACK ? 1.2 : 1.0,
        );
        _dummy.updateMatrix();
        this.vehicleHandInst.setMatrixAt(handCount, _dummy.matrix);
        _tmpCol.set(tier === WorkerVehicleTier.PALLET_JACK ? '#eab308' : '#0ea5e9');
        this.vehicleHandInst.setColorAt(handCount++, _tmpCol);
      } else if (tier >= WorkerVehicleTier.MOTOR_CART) {
        _dummy.position.set(wx, 0, wz);
        _dummy.rotation.set(0, yaw, 0);
        const s = tier === WorkerVehicleTier.PICKUP_MINI ? 1.25 : 1.0;
        _dummy.scale.set(s, s, s);
        _dummy.updateMatrix();
        this.vehicleMotorInst.setMatrixAt(motorCount, _dummy.matrix);
        _tmpCol.set(tier === WorkerVehicleTier.PICKUP_MINI ? '#e2e8f0' : '#0284c7');
        this.vehicleMotorInst.setColorAt(motorCount++, _tmpCol);
      }

      // 6. Carried Cargo box on shoulder or vehicle bed
      const carryKg = workers.carryKg[i];
      const matIdx = workers.carryMaterialIdx[i];
      if (carryKg > 0.01 && matIdx >= 0 && matIdx < MATERIAL_LIST.length) {
        if (tier === WorkerVehicleTier.FOOT) {
          _dummy.position.set(px + cosY * 0.28, 1.48 + walkBob, pz - sinY * 0.28);
        } else if (tier >= WorkerVehicleTier.MOTOR_CART) {
          _dummy.position.set(wx - sinY * 0.45, 0.92, wz - cosY * 0.45);
        } else {
          _dummy.position.set(wx - sinY * 1.15, 0.78, wz - cosY * 1.15);
        }
        _dummy.rotation.set(0, yaw, 0);
        const sc = Math.min(1.4, Math.max(0.7, 0.7 + carryKg / 80));
        _dummy.scale.set(sc, sc, sc);
        _dummy.updateMatrix();
        this.cargoInst.setMatrixAt(cargoCount, _dummy.matrix);
        _tmpCol.set(MATERIAL_LIST[matIdx].colorHex);
        this.cargoInst.setColorAt(cargoCount, _tmpCol);
        cargoCount += 1;
      }
    }

    this.headCapingInst.count = bodyCount;
    this.headCapingInst.instanceMatrix.needsUpdate = true;

    this.torsoInst.count = bodyCount;
    this.torsoInst.instanceMatrix.needsUpdate = true;
    if (this.torsoInst.instanceColor) this.torsoInst.instanceColor.needsUpdate = true;

    this.limbInst.count = limbCount;
    this.limbInst.instanceMatrix.needsUpdate = true;
    if (this.limbInst.instanceColor) this.limbInst.instanceColor.needsUpdate = true;

    this.vehicleHandInst.count = handCount;
    this.vehicleHandInst.instanceMatrix.needsUpdate = true;
    if (this.vehicleHandInst.instanceColor) this.vehicleHandInst.instanceColor.needsUpdate = true;

    this.vehicleMotorInst.count = motorCount;
    this.vehicleMotorInst.instanceMatrix.needsUpdate = true;
    if (this.vehicleMotorInst.instanceColor) this.vehicleMotorInst.instanceColor.needsUpdate = true;

    this.cargoInst.count = cargoCount;
    this.cargoInst.instanceMatrix.needsUpdate = true;
    if (this.cargoInst.instanceColor) this.cargoInst.instanceColor.needsUpdate = true;
  }

  public dispose(): void {
    for (let i = 0; i < this.geometries.length; i++) {
      this.geometries[i].dispose();
    }
    for (let i = 0; i < this.materials.length; i++) {
      this.materials[i].dispose();
    }
  }
}
