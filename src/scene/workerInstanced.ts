import * as THREE from 'three';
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

/**
 * Rigid multi-part InstancedMesh renderer for assigned workers + vehicles + carried cargo
 * (NO SkinnedMesh!). Uses 3 InstancedMeshes total (0 draw calls when worker count === 0),
 * plus 1 optional LineSegments mesh for logistics route visualization (default hidden).
 */
export class WorkerInstancedManager {
  public readonly group = new THREE.Group();
  private readonly bodyInst: THREE.InstancedMesh;
  private readonly vehicleInst: THREE.InstancedMesh;
  private readonly cargoInst: THREE.InstancedMesh;
  private readonly routeLines: THREE.LineSegments;
  private readonly routePositions: Float32Array;
  private readonly routeColors: Float32Array;
  private readonly geometries: THREE.BufferGeometry[] = [];
  private readonly materials: THREE.Material[] = [];

  private elapsed = 0;

  constructor() {
    this.group.name = 'WorkerInstancedManager';

    const bodyGeo = new THREE.CylinderGeometry(0.24, 0.28, 1.38, 8);
    const vehicleGeo = new THREE.BoxGeometry(1, 1, 1);
    const cargoGeo = new THREE.BoxGeometry(0.62, 0.42, 0.54);
    this.geometries.push(bodyGeo, vehicleGeo, cargoGeo);

    const bodyMat = new THREE.MeshStandardMaterial({
      color: '#ffffff',
      roughness: 0.72,
      metalness: 0.1,
    });
    const vehicleMat = new THREE.MeshStandardMaterial({
      color: '#ffffff',
      roughness: 0.65,
      metalness: 0.28,
    });
    const cargoMat = new THREE.MeshStandardMaterial({
      color: '#ffffff',
      roughness: 0.8,
    });
    this.materials.push(bodyMat, vehicleMat, cargoMat);

    this.bodyInst = new THREE.InstancedMesh(bodyGeo, bodyMat, MAX_WORKERS);
    this.vehicleInst = new THREE.InstancedMesh(vehicleGeo, vehicleMat, MAX_WORKERS);
    this.cargoInst = new THREE.InstancedMesh(cargoGeo, cargoMat, MAX_WORKERS);

    this.bodyInst.count = 0;
    this.vehicleInst.count = 0;
    this.cargoInst.count = 0;
    this.bodyInst.frustumCulled = false;
    this.vehicleInst.frustumCulled = false;
    this.cargoInst.frustumCulled = false;

    this.group.add(this.bodyInst, this.vehicleInst, this.cargoInst);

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
      opacity: 0.85,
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

  public isShowingLogisticsRoutes(): boolean {
    return this.routeLines.visible;
  }

  /**
   * Zero-allocation per-frame sync from WorkerSoAStore into rigid multi-part InstancedMeshes.
   */
  public sync(
    dt: number,
    workers: WorkerSoAStore | null | undefined,
    world?: FacilityEcsWorld | null,
    routes?: readonly LogisticsRoute[] | null,
  ): void {
    this.elapsed += dt;

    // Optional route line overlay (updated even when worker count === 0 for route preview!)
    if (this.routeLines.visible && world && routes) {
      const rCount = Math.min(routes.length, MAX_ROUTE_LINES);
      let seg = 0;
      for (let r = 0; r < rCount; r++) {
        const route = routes[r];
        if (!route.enabled) continue;
        const src = resolvePortAnchor(world, route.source);
        const dst = resolvePortAnchor(world, route.destination);
        const base = seg * 6;
        this.routePositions[base] = src.x;
        this.routePositions[base + 1] = 0.35;
        this.routePositions[base + 2] = src.z;
        this.routePositions[base + 3] = dst.x;
        this.routePositions[base + 4] = 0.35;
        this.routePositions[base + 5] = dst.z;

        // Green start -> Orange end
        this.routeColors[base] = 0.13;
        this.routeColors[base + 1] = 0.77;
        this.routeColors[base + 2] = 0.37;
        this.routeColors[base + 3] = 0.98;
        this.routeColors[base + 4] = 0.45;
        this.routeColors[base + 5] = 0.09;
        seg++;
      }
      const lineGeo = this.routeLines.geometry;
      lineGeo.setDrawRange(0, seg * 2);
      lineGeo.getAttribute('position').needsUpdate = true;
      lineGeo.getAttribute('color').needsUpdate = true;
    }

    if (!workers || workers.count === 0) {
      this.bodyInst.count = 0;
      this.vehicleInst.count = 0;
      this.cargoInst.count = 0;
      return;
    }

    let bodyCount = 0;
    let vehicleCount = 0;
    let cargoCount = 0;

    const count = Math.min(workers.count, MAX_WORKERS);
    for (let i = 0; i < count; i++) {
      if (!workers.alive[i]) continue;
      const wx = workers.x[i];
      const wz = workers.z[i];
      const yaw = workers.facingYaw[i];
      const st = workers.state[i];
      const tier = workers.vehicleTier[i] as WorkerVehicleTier;
      const moving =
        st === WorkerStateCode.MOVE_TO_SOURCE ||
        st === WorkerStateCode.MOVE_TO_DEST ||
        st === WorkerStateCode.RESTING;
      const bob = moving ? Math.abs(Math.sin(this.elapsed * 9.0 + i * 1.3)) * 0.14 : 0;

      // 1. Worker body (color encodes FSM state subtly)
      _dummy.position.set(wx, 0.72 + bob, wz);
      _dummy.rotation.set(0, yaw, 0);
      _dummy.scale.set(1, 1, 1);
      _dummy.updateMatrix();
      this.bodyInst.setMatrixAt(bodyCount, _dummy.matrix);
      if (st === WorkerStateCode.RESTING) {
        _tmpCol.set('#38bdf8');
      } else if (st === WorkerStateCode.LOADING || st === WorkerStateCode.UNLOADING) {
        _tmpCol.set('#facc15');
      } else {
        _tmpCol.set('#f97316');
      }
      this.bodyInst.setColorAt(bodyCount, _tmpCol);
      bodyCount++;

      const fwdX = Math.sin(yaw);
      const fwdZ = Math.cos(yaw);

      // 2. Worker vehicle (hidden for FOOT tier)
      if (tier !== WorkerVehicleTier.FOOT) {
        let sx = 0.78;
        let sy = 0.42;
        let sz = 1.05;
        let offFwd = 0.85;
        let col = '#64748b';
        if (tier === WorkerVehicleTier.PALLET_JACK) {
          sx = 0.92;
          sy = 0.34;
          sz = 1.35;
          offFwd = 1.02;
          col = '#eab308';
        } else if (tier === WorkerVehicleTier.MOTOR_CART) {
          sx = 1.18;
          sy = 0.62;
          sz = 1.95;
          offFwd = 1.15;
          col = '#0ea5e9';
        }
        _dummy.position.set(wx + fwdX * offFwd, sy * 0.5 + 0.14, wz + fwdZ * offFwd);
        _dummy.rotation.set(0, yaw, 0);
        _dummy.scale.set(sx, sy, sz);
        _dummy.updateMatrix();
        this.vehicleInst.setMatrixAt(vehicleCount, _dummy.matrix);
        _tmpCol.set(col);
        this.vehicleInst.setColorAt(vehicleCount, _tmpCol);
        vehicleCount++;
      }

      // 3. Carried cargo
      const carryKg = workers.carryKg[i];
      const matIdx = workers.carryMaterialIdx[i];
      if (carryKg > 0.01 && matIdx >= 0 && matIdx < MATERIAL_LIST.length) {
        const matDef = MATERIAL_LIST[matIdx];
        const cargoFwd = tier === WorkerVehicleTier.FOOT ? 0.38 : 0.95;
        const cargoY = tier === WorkerVehicleTier.FOOT ? 1.18 + bob : 0.76;
        const scaleMult = Math.min(1.5, 0.7 + carryKg / 120);
        _dummy.position.set(wx + fwdX * cargoFwd, cargoY, wz + fwdZ * cargoFwd);
        _dummy.rotation.set(0, yaw, 0);
        _dummy.scale.set(scaleMult, scaleMult, scaleMult);
        _dummy.updateMatrix();
        this.cargoInst.setMatrixAt(cargoCount, _dummy.matrix);
        _tmpCol.set(matDef.colorHex);
        this.cargoInst.setColorAt(cargoCount, _tmpCol);
        cargoCount++;
      }

      workers.dirtyMask[i] = 0;
    }

    this.bodyInst.count = bodyCount;
    this.vehicleInst.count = vehicleCount;
    this.cargoInst.count = cargoCount;

    if (bodyCount > 0) {
      this.bodyInst.instanceMatrix.needsUpdate = true;
      if (this.bodyInst.instanceColor) this.bodyInst.instanceColor.needsUpdate = true;
    }
    if (vehicleCount > 0) {
      this.vehicleInst.instanceMatrix.needsUpdate = true;
      if (this.vehicleInst.instanceColor) this.vehicleInst.instanceColor.needsUpdate = true;
    }
    if (cargoCount > 0) {
      this.cargoInst.instanceMatrix.needsUpdate = true;
      if (this.cargoInst.instanceColor) this.cargoInst.instanceColor.needsUpdate = true;
    }
  }

  public dispose(): void {
    for (const g of this.geometries) g.dispose();
    for (const m of this.materials) m.dispose();
  }
}
