import * as THREE from 'three';
import type { ProceduralTextureSet } from './textures';

const SEGMENTS_X = 63; // 64 vertices across
const SEGMENTS_Z = 63; // 64 vertices deep
const WIDTH = 78;
const DEPTH = 48;
const CENTER_Z = -34; // Front edge at z = -10, back edge at z = -58

// Preallocated scratch colors for zero-allocation strata shading
const _cSurface = new THREE.Color('#d2a472');
const _cMidStrata = new THREE.Color('#a67c52');
const _cDeepStrata = new THREE.Color('#5a8f99'); // Compressed plastic/industrial layer tint
const _cCarveHighlight = new THREE.Color('#e0b984');
const _cTmp = new THREE.Color();

export class BantarGebangMountain {
  public readonly group = new THREE.Group();
  public readonly terrainMesh: THREE.Mesh;
  public readonly teaserMeshes: THREE.Mesh[] = [];

  private readonly geometry: THREE.PlaneGeometry;
  private readonly material: THREE.MeshStandardMaterial;
  private readonly teaserMaterials: THREE.MeshStandardMaterial[] = [];
  private readonly teaserGeometries: THREE.BufferGeometry[] = [];
  private readonly baseHeights: Float32Array;
  private readonly vertX: Float32Array;
  private readonly vertWorldZ: Float32Array;
  private lastClearedKg = -1;

  constructor(textures: ProceduralTextureSet) {
    this.group.name = 'BantarGebangMountain';

    this.geometry = new THREE.PlaneGeometry(WIDTH, DEPTH, SEGMENTS_X, SEGMENTS_Z);
    this.geometry.rotateX(-Math.PI / 2);

    const posAttr = this.geometry.attributes.position as THREE.BufferAttribute;
    const count = posAttr.count;
    this.baseHeights = new Float32Array(count);
    this.vertX = new Float32Array(count);
    this.vertWorldZ = new Float32Array(count);

    const colors = new Float32Array(count * 3);

    for (let i = 0; i < count; i++) {
      const lx = posAttr.getX(i);
      const lz = posAttr.getZ(i); // +24 (front, world z=-10) to -24 (back, world z=-58)
      const worldZ = lz + CENTER_Z;

      this.vertX[i] = lx;
      this.vertWorldZ[i] = worldZ;

      // Distance inward from front foot (z = -10)
      const inward = Math.max(0, -10 - worldZ); // 0..48
      const normInward = inward / DEPTH; // 0..1

      // Lateral envelope so the mountain forms a colossal looming ridge
      const normX = Math.abs(lx) / (WIDTH * 0.5);
      const lateralFade = Math.max(0.18, 1 - Math.pow(normX, 2.2) * 0.72);

      // Steep initial rise so the tiny scavenger looks hilariously small
      const primaryRise = Math.pow(normInward, 0.78) * 30 * lateralFade;

      // Multi-layered landfill terraces & lumpy mounds
      const ridge1 = Math.sin(lx * 0.14 + worldZ * 0.09) * 2.2 * normInward;
      const ridge2 = Math.cos(lx * 0.27 - worldZ * 0.18) * 1.15 * Math.min(1, normInward * 2.5);
      const terrace = Math.sin(normInward * Math.PI * 5) * 0.65 * normInward;
      const microLump =
        (Math.sin(lx * 0.65 + worldZ * 0.53) * Math.cos(lx * 0.41 - worldZ * 0.61)) *
        0.55 *
        Math.min(1, normInward * 3);

      // Smoothly pin front edge (inward < 1.5) to y = 0 so it blends into yard
      const edgeBlend = Math.min(1, inward / 2.6);
      const smoothEdge = edgeBlend * edgeBlend * (3 - 2 * edgeBlend);

      const h = Math.max(0, (primaryRise + ridge1 + ridge2 + terrace + microLump) * smoothEdge);
      this.baseHeights[i] = h;
      posAttr.setY(i, h);

      // Base vertex color gradient
      _cTmp.copy(_cSurface).lerp(_cMidStrata, Math.min(1, h / 22));
      colors[i * 3] = _cTmp.r;
      colors[i * 3 + 1] = _cTmp.g;
      colors[i * 3 + 2] = _cTmp.b;
    }

    this.geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    this.geometry.computeVertexNormals();

    this.material = new THREE.MeshStandardMaterial({
      map: textures.strataAlbedo,
      bumpMap: textures.strataBump,
      bumpScale: 0.45,
      vertexColors: true,
      roughness: 0.88,
      metalness: 0.04,
    });

    this.terrainMesh = new THREE.Mesh(this.geometry, this.material);
    this.terrainMesh.position.set(0, 0, CENTER_Z);
    this.terrainMesh.receiveShadow = true;
    this.terrainMesh.castShadow = true;
    this.group.add(this.terrainMesh);

    // Build 3 glinting #22 E-Waste depth teaser props embedded along lower excavation face
    this.buildDepthTeasers();

    // Initialize deformation at 0 kg
    this.updateDeformation(0);
  }

  private buildDepthTeasers(): void {
    const spots: Array<{ x: number; z: number; rotY: number; rotX: number }> = [
      { x: -6.5, z: -12.6, rotY: 0.4, rotX: -0.45 },
      { x: 1.2, z: -13.1, rotY: -0.3, rotX: -0.5 },
      { x: 7.4, z: -12.4, rotY: 0.65, rotX: -0.42 },
    ];

    const bodyGeo = new THREE.BoxGeometry(0.95, 0.22, 0.62);
    const chipGeo = new THREE.BoxGeometry(0.45, 0.08, 0.34);
    this.teaserGeometries.push(bodyGeo, chipGeo);

    const bodyMat = new THREE.MeshStandardMaterial({
      color: '#4f46e5',
      roughness: 0.3,
      metalness: 0.72,
      emissive: '#312e81',
      emissiveIntensity: 0.35,
    });
    const goldMat = new THREE.MeshStandardMaterial({
      color: '#facc15',
      roughness: 0.2,
      metalness: 0.9,
      emissive: '#eab308',
      emissiveIntensity: 0.55,
    });
    this.teaserMaterials.push(bodyMat, goldMat);

    for (let i = 0; i < spots.length; i++) {
      const s = spots[i];
      const y = this.sampleHeightApprox(s.x, s.z);

      const board = new THREE.Mesh(bodyGeo, bodyMat);
      board.position.set(s.x, y + 0.12, s.z);
      board.rotation.set(s.rotX, s.rotY, 0.15 * (i - 1));
      board.castShadow = true;
      board.userData = { isDepthTeaser: true, teaserIndex: i };

      const chip = new THREE.Mesh(chipGeo, goldMat);
      chip.position.set(0.06, 0.12, 0.02);
      chip.userData = { isDepthTeaser: true, teaserIndex: i };
      board.add(chip);

      this.group.add(board);
      this.teaserMeshes.push(board);
    }
  }

  private sampleHeightApprox(worldX: number, worldZ: number): number {
    const inward = Math.max(0, -10 - worldZ);
    const normInward = inward / DEPTH;
    const normX = Math.abs(worldX) / (WIDTH * 0.5);
    const lateralFade = Math.max(0.18, 1 - Math.pow(normX, 2.2) * 0.72);
    const edgeBlend = Math.min(1, inward / 2.6);
    const smoothEdge = edgeBlend * edgeBlend * (3 - 2 * edgeBlend);
    return Math.max(0.2, Math.pow(normInward, 0.78) * 30 * lateralFade * smoothEdge);
  }

  /**
   * Deterministic magnified excavation recession driven purely by monotonic totalClearedKg.
   * Only mutates vertex buffers when cleared tonnage has meaningfully changed.
   */
  public updateDeformation(totalClearedKg: number): void {
    const safeKg = Math.max(0, totalClearedKg);
    if (Math.abs(safeKg - this.lastClearedKg) < 0.05) {
      return;
    }
    this.lastClearedKg = safeKg;

    // Magnified logarithmic progress so early play (5 kg -> 5,000 kg) visibly carves the slope
    const carveProgress = Math.min(1, Math.log1p(safeKg * 0.06) / Math.log1p(5000 * 0.06));
    const maxCarveDepth = carveProgress * 5.2;

    const posAttr = this.geometry.attributes.position as THREE.BufferAttribute;
    const colAttr = this.geometry.attributes.color as THREE.BufferAttribute;
    const count = posAttr.count;

    for (let i = 0; i < count; i++) {
      const lx = this.vertX[i];
      const worldZ = this.vertWorldZ[i];
      const baseH = this.baseHeights[i];

      // Excavation bowl centered on the active front face (x in [-15, 15], z in [-10.5, -26])
      const dx = lx / 15.5;
      const dz = (worldZ - -16.5) / 7.5;
      const distSq = dx * dx + dz * dz;

      let h = baseH;
      let carveFactor = 0;

      if (distSq < 1 && baseH > 0.05) {
        const bowl = Math.pow(1 - distSq, 1.45);
        carveFactor = bowl * carveProgress;
        h = Math.max(0.08, baseH - maxCarveDepth * bowl);
      }

      posAttr.setY(i, h);

      // Strata color shift: deeper cuts reveal compressed teal/slate strata & warm freshly dug edges
      _cTmp.copy(_cSurface).lerp(_cMidStrata, Math.min(1, baseH / 22));
      if (carveFactor > 0.01) {
        if (carveFactor < 0.45) {
          _cTmp.lerp(_cCarveHighlight, carveFactor * 1.4);
        } else {
          _cTmp.lerp(_cDeepStrata, Math.min(1, (carveFactor - 0.35) * 1.35));
        }
      }

      colAttr.setXYZ(i, _cTmp.r, _cTmp.g, _cTmp.b);
    }

    posAttr.needsUpdate = true;
    colAttr.needsUpdate = true;
    this.geometry.computeVertexNormals();

    // Update depth teaser Y positions so they stay nestled on the receding face
    for (let i = 0; i < this.teaserMeshes.length; i++) {
      const mesh = this.teaserMeshes[i];
      const baseY = this.sampleHeightApprox(mesh.position.x, mesh.position.z);
      const dx = mesh.position.x / 15.5;
      const dz = (mesh.position.z - -16.5) / 7.5;
      const distSq = dx * dx + dz * dz;
      const bowl = distSq < 1 ? Math.pow(1 - distSq, 1.45) : 0;
      const carvedY = Math.max(0.15, baseY - maxCarveDepth * bowl);
      mesh.position.y = carvedY + 0.14;
    }
  }

  /** Subtle glint pulse on the embedded #22 E-Waste depth teaser chips (zero allocations). */
  public update(timeSec: number): void {
    const goldMat = this.teaserMaterials[1];
    if (goldMat) {
      goldMat.emissiveIntensity = 0.45 + Math.sin(timeSec * 4.2) * 0.35;
    }
  }

  public dispose(): void {
    this.geometry.dispose();
    this.material.dispose();
    for (const g of this.teaserGeometries) {
      g.dispose();
    }
    for (const m of this.teaserMaterials) {
      m.dispose();
    }
  }
}
