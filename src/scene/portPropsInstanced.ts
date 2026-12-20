import * as THREE from 'three';
import { MATERIAL_BY_ID, type MaterialFormFactor } from '../sim/config/materialCatalog';
import { STATION_CATALOG } from '../sim/config/stationCatalog';
import type { FacilityEcsWorld, PortBuffer } from '../sim/ecs/types';

const _dummy = new THREE.Object3D();
const _tmpCol = new THREE.Color();

const MAX_BOX_PROPS = 512;
const MAX_CYL_PROPS = 256;
const MAX_SACK_PROPS = 512;
const MAX_PROPS_PER_PORT = 12;

type MeshBucket = 'box' | 'cyl' | 'sack';

function classifyFormFactor(ff: MaterialFormFactor): {
  bucket: MeshBucket;
  sx: number;
  sy: number;
  sz: number;
} {
  switch (ff) {
    case 'bale':
      return { bucket: 'box', sx: 0.72, sy: 0.52, sz: 0.56 };
    case 'crate':
      return { bucket: 'box', sx: 0.58, sy: 0.38, sz: 0.48 };
    case 'pallet':
      return { bucket: 'box', sx: 0.85, sy: 0.45, sz: 0.85 };
    case 'ingot':
      return { bucket: 'box', sx: 0.48, sy: 0.2, sz: 0.26 };
    case 'drum':
      return { bucket: 'cyl', sx: 0.34, sy: 0.62, sz: 0.34 };
    case 'cylinder':
      return { bucket: 'cyl', sx: 0.22, sy: 0.88, sz: 0.22 };
    case 'bag_25kg':
      return { bucket: 'sack', sx: 0.52, sy: 0.28, sz: 0.42 };
    case 'sack':
      return { bucket: 'sack', sx: 0.46, sy: 0.44, sz: 0.42 };
    case 'loose':
      return { bucket: 'sack', sx: 0.3, sy: 0.24, sz: 0.3 };
  }
}

/**
 * Renders physical stacked bales, crates, sacks, drums, cylinders, and ingots sitting on
 * machine Inbound (Green) / Outbound (Orange) pads and Staging Yards.
 * Uses only 3 InstancedMeshes total (0 draw calls when empty) and only rebuilds when any
 * `PortBuffer.visualDirty` flag is true (zero CPU when idle, zero per-frame allocations).
 */
export class PortPropsInstancedManager {
  public readonly group = new THREE.Group();
  private readonly boxInst: THREE.InstancedMesh;
  private readonly cylInst: THREE.InstancedMesh;
  private readonly sackInst: THREE.InstancedMesh;
  private readonly geometries: THREE.BufferGeometry[] = [];
  private readonly materials: THREE.Material[] = [];

  constructor() {
    this.group.name = 'PortPropsInstancedManager';

    const boxGeo = new THREE.BoxGeometry(1, 1, 1);
    const cylGeo = new THREE.CylinderGeometry(0.5, 0.5, 1, 10);
    const sackGeo = new THREE.DodecahedronGeometry(0.45, 0);
    this.geometries.push(boxGeo, cylGeo, sackGeo);

    const mat = new THREE.MeshStandardMaterial({
      color: '#ffffff',
      roughness: 0.78,
      metalness: 0.12,
    });
    this.materials.push(mat);

    this.boxInst = new THREE.InstancedMesh(boxGeo, mat, MAX_BOX_PROPS);
    this.cylInst = new THREE.InstancedMesh(cylGeo, mat, MAX_CYL_PROPS);
    this.sackInst = new THREE.InstancedMesh(sackGeo, mat, MAX_SACK_PROPS);

    this.boxInst.count = 0;
    this.cylInst.count = 0;
    this.sackInst.count = 0;
    this.boxInst.frustumCulled = false;
    this.cylInst.frustumCulled = false;
    this.sackInst.frustumCulled = false;

    this.group.add(this.boxInst, this.cylInst, this.sackInst);
  }

  private anyPortDirty(world: FacilityEcsWorld): boolean {
    for (let i = 0; i < STATION_CATALOG.length; i++) {
      const m = world.machines[STATION_CATALOG[i].id];
      if (m.inbound.visualDirty || m.outbound.visualDirty) return true;
    }
    for (const key in world.stagingPiles) {
      if (world.stagingPiles[key].buffer.visualDirty) return true;
    }
    return false;
  }

  public sync(world: FacilityEcsWorld | null | undefined, force = false): void {
    if (!world) {
      if (this.boxInst.count !== 0 || this.cylInst.count !== 0 || this.sackInst.count !== 0) {
        this.boxInst.count = 0;
        this.cylInst.count = 0;
        this.sackInst.count = 0;
      }
      return;
    }

    if (!force && !this.anyPortDirty(world)) {
      return;
    }

    let boxCount = 0;
    let cylCount = 0;
    let sackCount = 0;

    const placePort = (port: PortBuffer): void => {
      port.visualDirty = false;
      if (port.usedKg <= 0.001) return;

      let slot = 0;
      for (const matId in port.stacks) {
        const kg = port.stacks[matId];
        if (kg <= 0.001 || slot >= MAX_PROPS_PER_PORT) continue;
        const matDef = MATERIAL_BY_ID[matId];
        if (!matDef) continue;

        const units = Math.max(
          1,
          Math.min(MAX_PROPS_PER_PORT - slot, Math.ceil(kg / Math.max(1, matDef.unitWeightKg))),
        );
        const spec = classifyFormFactor(matDef.formFactor);
        _tmpCol.set(matDef.colorHex);

        for (let u = 0; u < units && slot < MAX_PROPS_PER_PORT; u++) {
          const layer = Math.floor(slot / 4);
          const col = slot % 2;
          const row = Math.floor((slot % 4) / 2);
          const px = port.anchorX + (col - 0.5) * 0.78;
          const pz = port.anchorZ + (row - 0.5) * 0.68;
          const py = 0.06 + spec.sy * 0.5 + layer * spec.sy * 0.96;

          _dummy.position.set(px, py, pz);
          _dummy.rotation.set(0, (slot % 3) * 0.08 - 0.08, 0);
          _dummy.scale.set(spec.sx, spec.sy, spec.sz);
          _dummy.updateMatrix();

          if (spec.bucket === 'box' && boxCount < MAX_BOX_PROPS) {
            this.boxInst.setMatrixAt(boxCount, _dummy.matrix);
            this.boxInst.setColorAt(boxCount, _tmpCol);
            boxCount++;
          } else if (spec.bucket === 'cyl' && cylCount < MAX_CYL_PROPS) {
            this.cylInst.setMatrixAt(cylCount, _dummy.matrix);
            this.cylInst.setColorAt(cylCount, _tmpCol);
            cylCount++;
          } else if (spec.bucket === 'sack' && sackCount < MAX_SACK_PROPS) {
            this.sackInst.setMatrixAt(sackCount, _dummy.matrix);
            this.sackInst.setColorAt(sackCount, _tmpCol);
            sackCount++;
          }
          slot++;
        }
      }
    };

    for (let i = 0; i < STATION_CATALOG.length; i++) {
      const m = world.machines[STATION_CATALOG[i].id];
      placePort(m.inbound);
      placePort(m.outbound);
    }
    for (const key in world.stagingPiles) {
      placePort(world.stagingPiles[key].buffer);
    }

    this.boxInst.count = boxCount;
    this.cylInst.count = cylCount;
    this.sackInst.count = sackCount;

    if (boxCount > 0) {
      this.boxInst.instanceMatrix.needsUpdate = true;
      if (this.boxInst.instanceColor) this.boxInst.instanceColor.needsUpdate = true;
    }
    if (cylCount > 0) {
      this.cylInst.instanceMatrix.needsUpdate = true;
      if (this.cylInst.instanceColor) this.cylInst.instanceColor.needsUpdate = true;
    }
    if (sackCount > 0) {
      this.sackInst.instanceMatrix.needsUpdate = true;
      if (this.sackInst.instanceColor) this.sackInst.instanceColor.needsUpdate = true;
    }
  }

  public dispose(): void {
    for (const g of this.geometries) g.dispose();
    for (const m of this.materials) m.dispose();
  }
}
