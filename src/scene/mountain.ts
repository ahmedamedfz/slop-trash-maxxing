import * as THREE from 'three';
import type { QualityPreset } from '../sim/types';
import type { ProceduralTextureSet } from './textures';

/**
 * Clean compacted landfill ground zone & perimeter backdrop for TPA Bantar Gebang.
 * Replaces the old fake displaced terrain mountain so the ONLY mountain in the scene
 * is the real physical mountain made of thousands of pickable 3D trash objects.
 */
export class LandfillZoneBackdrop {
  public readonly group = new THREE.Group();
  public readonly groundPadMesh: THREE.Mesh;
  public readonly teaserMeshes: THREE.Mesh[] = [];

  private readonly geometries: THREE.BufferGeometry[] = [];
  private readonly materials: THREE.Material[] = [];
  private readonly skylineMesh: THREE.InstancedMesh;
  private readonly treelineCrownsMesh: THREE.InstancedMesh;
  private readonly treelineTrunksMesh: THREE.InstancedMesh;
  private readonly teaserGoldMat: THREE.MeshStandardMaterial;

  constructor(textures: ProceduralTextureSet) {
    this.group.name = 'LandfillZoneBackdrop';

    // 1. Flat compacted landfill dumping zone extending cleanly back to z = -28.5
    // Uses polygonOffset so it sits flush on the main sunlit yard without Z-fighting or seams.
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

    // 2. Low concrete & corrugated landfill perimeter retaining wall at z = -28.5 + side wings
    this.buildPerimeterWalls(textures);

    // 3. Distant tropical treeline & hazy Bekasi/Jakarta skyline silhouettes (z = -31..-62)
    const horizon = this.buildHorizonBackdrop();
    this.treelineTrunksMesh = horizon.trunks;
    this.treelineCrownsMesh = horizon.crowns;
    this.skylineMesh = horizon.skyline;

    // 4. Three glinting #22 E-Waste buried treasures resting near the landfill floor
    // underneath the real trash mountain — revealed as the player excavates!
    this.teaserGoldMat = this.buildBuriedTreasures();
  }

  private trackGeo<T extends THREE.BufferGeometry>(g: T): T {
    this.geometries.push(g);
    return g;
  }

  private trackMat<T extends THREE.Material>(m: T): T {
    this.materials.push(m);
    return m;
  }

  private buildPerimeterWalls(textures: ProceduralTextureSet): void {
    const concreteMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: '#b4afa4',
        bumpMap: textures.groundBump,
        bumpScale: 0.08,
        roughness: 0.88,
        metalness: 0.05,
      }),
    );
    const corrugatedMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: '#6b7d8c',
        roughness: 0.56,
        metalness: 0.42,
      }),
    );
    const cautionMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: '#f59e0b',
        roughness: 0.48,
        metalness: 0.12,
      }),
    );

    const dummy = new THREE.Object3D();

    // Concrete retaining wall segments (back wall + east/west side wing curbs) in 1 InstancedMesh
    const wallSegGeo = this.trackGeo(new THREE.BoxGeometry(1, 1, 1));
    const wallSegments: Array<[number, number, number, number, number, number]> = [
      // [x, y, z, sx, sy, sz]
      [0, 0.9, -28.6, 56, 1.8, 0.75], // North retaining wall
      [-28.0, 0.7, -21.0, 0.75, 1.4, 15.8], // West wing retaining wall
      [28.0, 0.7, -21.0, 0.75, 1.4, 15.8], // East wing retaining wall
    ];
    const wallsMesh = new THREE.InstancedMesh(wallSegGeo, concreteMat, wallSegments.length);
    for (let i = 0; i < wallSegments.length; i++) {
      const [x, y, z, sx, sy, sz] = wallSegments[i];
      dummy.position.set(x, y, z);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(sx, sy, sz);
      dummy.updateMatrix();
      wallsMesh.setMatrixAt(i, dummy.matrix);
    }
    wallsMesh.receiveShadow = true;
    wallsMesh.castShadow = true;
    this.group.add(wallsMesh);

    // Concrete buttress pillars along the back retaining wall (1 InstancedMesh)
    const pillarCount = 15;
    const pillarGeo = this.trackGeo(new THREE.BoxGeometry(0.55, 2.25, 0.95));
    const pillarsMesh = new THREE.InstancedMesh(pillarGeo, concreteMat, pillarCount);
    for (let i = 0; i < pillarCount; i++) {
      const px = -28 + i * 4;
      dummy.position.set(px, 1.12, -28.45);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      pillarsMesh.setMatrixAt(i, dummy.matrix);
    }
    pillarsMesh.receiveShadow = true;
    pillarsMesh.castShadow = true;
    this.group.add(pillarsMesh);

    // Upper corrugated galvanized fence panels above the concrete wall (1 InstancedMesh)
    const sheetCount = 14;
    const sheetGeo = this.trackGeo(new THREE.BoxGeometry(3.85, 1.35, 0.14));
    const sheetsMesh = new THREE.InstancedMesh(sheetGeo, corrugatedMat, sheetCount);
    for (let i = 0; i < sheetCount; i++) {
      const sx = -26 + i * 4;
      dummy.position.set(sx, 2.45, -28.6);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      sheetsMesh.setMatrixAt(i, dummy.matrix);
    }
    sheetsMesh.castShadow = true;
    sheetsMesh.receiveShadow = true;
    this.group.add(sheetsMesh);

    // Industrial amber safety rail bar along the north retaining wall
    const railGeo = this.trackGeo(new THREE.BoxGeometry(55.5, 0.14, 0.16));
    const railMesh = new THREE.Mesh(railGeo, cautionMat);
    railMesh.position.set(0, 1.82, -28.18);
    this.group.add(railMesh);
  }

  private buildHorizonBackdrop(): {
    trunks: THREE.InstancedMesh;
    crowns: THREE.InstancedMesh;
    skyline: THREE.InstancedMesh;
  } {
    const dummy = new THREE.Object3D();

    // Distant lush tropical treeline behind the perimeter wall (z = -31 to -39)
    const treeCount = 34;
    const trunkGeo = this.trackGeo(new THREE.CylinderGeometry(0.22, 0.34, 4.8, 6));
    const trunkMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: '#7c5d49',
        roughness: 0.92,
      }),
    );
    const crownGeo = this.trackGeo(new THREE.DodecahedronGeometry(2.3, 0));
    const crownMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: '#3f9653',
        roughness: 0.8,
      }),
    );

    const trunks = new THREE.InstancedMesh(trunkGeo, trunkMat, treeCount);
    const crowns = new THREE.InstancedMesh(crownGeo, crownMat, treeCount);
    const tint = new THREE.Color();

    for (let i = 0; i < treeCount; i++) {
      const t = i / (treeCount - 1);
      const x = -54 + t * 108 + Math.sin(i * 2.7) * 1.8;
      const z = -31.8 - (i % 3) * 2.6 - Math.abs(Math.cos(i * 1.9)) * 1.4;
      const sc = 0.85 + ((i * 17) % 10) * 0.06;

      dummy.position.set(x, 2.3 * sc, z);
      dummy.rotation.set(0.03 * ((i % 3) - 1), i * 0.7, 0.03 * ((i % 2) - 0.5));
      dummy.scale.set(sc, sc, sc);
      dummy.updateMatrix();
      trunks.setMatrixAt(i, dummy.matrix);

      dummy.position.set(x, 5.1 * sc, z);
      dummy.scale.set(sc * 1.25, sc * 0.85, sc * 1.15);
      dummy.updateMatrix();
      crowns.setMatrixAt(i, dummy.matrix);

      // Subtle tropical foliage color variation
      tint.setHSL(0.36 + ((i % 5) - 2) * 0.015, 0.44, 0.38 + (i % 4) * 0.035);
      crowns.setColorAt(i, tint);
    }
    if (crowns.instanceColor) {
      crowns.instanceColor.needsUpdate = true;
    }
    this.group.add(trunks);
    this.group.add(crowns);

    // Distant atmospheric Bekasi/Jakarta horizon skyline blocks (z = -54 to -66)
    const skylineCount = 18;
    const skylineGeo = this.trackGeo(new THREE.BoxGeometry(1, 1, 1));
    const skylineMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: '#9dbcd4',
        roughness: 0.9,
        metalness: 0.05,
      }),
    );
    const skyline = new THREE.InstancedMesh(skylineGeo, skylineMat, skylineCount);
    for (let i = 0; i < skylineCount; i++) {
      const x = -62 + i * 7.4 + ((i * 11) % 5) * 0.6;
      const z = -56 - (i % 3) * 4.5;
      const w = 3.2 + ((i * 7) % 5) * 0.9;
      const h = 6.5 + ((i * 13) % 9) * 1.8;
      const d = 3.2 + ((i * 5) % 3) * 0.8;

      dummy.position.set(x, h * 0.5, z);
      dummy.rotation.set(0, ((i % 3) - 1) * 0.08, 0);
      dummy.scale.set(w, h, d);
      dummy.updateMatrix();
      skyline.setMatrixAt(i, dummy.matrix);
    }
    this.group.add(skyline);

    return { trunks, crowns, skyline };
  }

  private buildBuriedTreasures(): THREE.MeshStandardMaterial {
    // Three glinting #22 E-Waste treasures resting near the landfill floor
    // directly beneath the real physical trash mountain
    const spots: Array<{ x: number; z: number; rotY: number; rotX: number }> = [
      { x: -6.2, z: -9.8, rotY: 0.42, rotX: -0.14 },
      { x: 0.6, z: -11.4, rotY: -0.35, rotX: -0.1 },
      { x: 5.8, z: -9.6, rotY: 0.68, rotX: -0.16 },
    ];

    const bodyGeo = this.trackGeo(new THREE.BoxGeometry(0.95, 0.22, 0.62));
    const chipGeo = this.trackGeo(new THREE.BoxGeometry(0.45, 0.08, 0.34));

    const bodyMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: '#4f46e5',
        roughness: 0.3,
        metalness: 0.72,
        emissive: '#312e81',
        emissiveIntensity: 0.35,
      }),
    );
    const goldMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: '#facc15',
        roughness: 0.2,
        metalness: 0.9,
        emissive: '#eab308',
        emissiveIntensity: 0.55,
      }),
    );

    for (let i = 0; i < spots.length; i++) {
      const s = spots[i];
      const board = new THREE.Mesh(bodyGeo, bodyMat);
      board.position.set(s.x, 0.14, s.z);
      board.rotation.set(s.rotX, s.rotY, 0.08 * (i - 1));
      board.castShadow = true;
      board.receiveShadow = true;
      board.userData = { isDepthTeaser: true, teaserIndex: i };

      const chip = new THREE.Mesh(chipGeo, goldMat);
      chip.position.set(0.06, 0.12, 0.02);
      chip.userData = { isDepthTeaser: true, teaserIndex: i };
      board.add(chip);

      this.group.add(board);
      this.teaserMeshes.push(board);
    }

    return goldMat;
  }

  /** Quality preset hook: trims distant skyline silhouettes on low quality. */
  public setQuality(preset: QualityPreset): void {
    const showDistant = preset !== 'low';
    this.skylineMesh.visible = showDistant;
    this.treelineTrunksMesh.visible = showDistant;
    this.treelineCrownsMesh.visible = showDistant;
  }

  /** Retained as a no-op for API compatibility — real mountain recession is physical! */
  public updateDeformation(_totalClearedKg: number): void {
    // No fake mesh to deform: the real trash objects physically collapse as excavated.
  }

  /** Subtle glint pulse on the buried #22 E-Waste treasure chips (zero allocations). */
  public update(timeSec: number): void {
    this.teaserGoldMat.emissiveIntensity = 0.45 + Math.sin(timeSec * 4.2) * 0.35;
  }

  public dispose(): void {
    for (const g of this.geometries) {
      g.dispose();
    }
    for (const m of this.materials) {
      m.dispose();
    }
  }
}

/** Export alias preserved so existing imports never break. */
export { LandfillZoneBackdrop as BantarGebangMountain };
