import * as THREE from 'three';
import type { QualityPreset } from '../sim/types';
import type { ProceduralTextureSet } from './textures';

const SEGMENTS_X = 63; // 64 vertices across
const SEGMENTS_Z = 63; // 64 vertices deep
const WIDTH = 82;
const DEPTH = 50;
// Front grounded skirt ends at z = -10.0; visible base rises smoothly from z = -11.6 back to z = -60.0
const CENTER_Z = -35;
const SKIRT_START_Z = -11.6;
const SKIRT_DEPTH_Y = -0.45;

// Preallocated scratch colors for zero-allocation strata shading
const _cGroundBlend = new THREE.Color('#c89f6d'); // Matches sunlit yard ground at skirt contact
const _cSurface = new THREE.Color('#d9a870');
const _cMidStrata = new THREE.Color('#9f734e');
const _cBandTeal = new THREE.Color('#4a8d96');
const _cBandMoss = new THREE.Color('#6b8e4e');
const _cBandRust = new THREE.Color('#b86843');
const _cDeepStrata = new THREE.Color('#4a8f9e'); // Compressed plastic/industrial layer tint
const _cCarveHighlight = new THREE.Color('#e6c08a');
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

    // Terraced, multi-tiered 64x64 Bantar Gebang landfill mountain behind z = -11.6
    // with a smooth grounded front skirt buried cleanly to y = -0.45 (zero black seam / Z-fighting!)
    this.geometry = new THREE.PlaneGeometry(WIDTH, DEPTH, SEGMENTS_X, SEGMENTS_Z);
    this.geometry.rotateX(-Math.PI / 2);

    const posAttr = this.geometry.attributes.position as THREE.BufferAttribute;
    const count = posAttr.count;
    this.baseHeights = new Float32Array(count);
    this.vertX = new Float32Array(count);
    this.vertWorldZ = new Float32Array(count);

    const colors = new Float32Array(count * 3);
    const frontEdgeZ = CENTER_Z + DEPTH * 0.5; // -10.0
    const skirtSpanZ = Math.max(0.2, frontEdgeZ - SKIRT_START_Z); // 1.6m smooth skirt
    const halfWidth = WIDTH * 0.5;

    for (let i = 0; i < count; i++) {
      const lx = posAttr.getX(i);
      const lz = posAttr.getZ(i);
      const worldZ = lz + CENTER_Z;

      this.vertX[i] = lx;
      this.vertWorldZ[i] = worldZ;

      let h: number;

      if (worldZ > SKIRT_START_Z) {
        // Grounded front skirt dipping smoothly below y = -0.35 into the ground plane
        const skirtT = Math.min(1, (worldZ - SKIRT_START_Z) / skirtSpanZ);
        const smoothSkirt = skirtT * skirtT * (3 - 2 * skirtT);
        h = SKIRT_DEPTH_Y * smoothSkirt;
      } else {
        // Distance inward from visible mountain foot (z = SKIRT_START_Z)
        const inward = Math.max(0, SKIRT_START_Z - worldZ);
        const normInward = Math.min(1, inward / (DEPTH - skirtSpanZ));

        // Lateral envelope so the mountain forms a colossal looming ridge with twin peaks
        const normX = Math.abs(lx) / halfWidth;
        const lateralFade = Math.max(0.2, 1 - Math.pow(normX, 2.0) * 0.72);
        const twinPeak = 1 + 0.16 * Math.sin(lx * 0.11 + 0.5);

        // Steep initial rise so the tiny scavenger looks hilariously small
        const primaryRise = Math.pow(normInward, 0.74) * 32 * lateralFade * twinPeak;

        // Stepped landfill terraces (quantized soft steps + lumpy ridge shelves)
        const stepPhase = normInward * 5.5 + Math.sin(lx * 0.08) * 0.35;
        const steppedShelf =
          (Math.floor(stepPhase) + Math.pow(stepPhase % 1, 2.2)) * 0.65 * lateralFade;
        const ridge1 = Math.sin(lx * 0.15 + worldZ * 0.1) * 2.3 * normInward;
        const ridge2 = Math.cos(lx * 0.29 - worldZ * 0.19) * 1.25 * Math.min(1, normInward * 2.5);
        const microLump =
          Math.sin(lx * 0.68 + worldZ * 0.55) *
          Math.cos(lx * 0.43 - worldZ * 0.62) *
          0.65 *
          Math.min(1, normInward * 3);

        // Smoothly taper front base (inward < 3.0m) so normals curve gently into the skirt
        const edgeBlend = Math.min(1, inward / 3.0);
        const smoothEdge = edgeBlend * edgeBlend * (3 - 2 * edgeBlend);

        h = Math.max(0, (primaryRise + steppedShelf + ridge1 + ridge2 + microLump) * smoothEdge);

        // Gently ground far-left and far-right perimeter edges below y = -0.35
        if (normX > 0.93) {
          const sideT = (normX - 0.93) / 0.07;
          const smoothSide = sideT * sideT * (3 - 2 * sideT);
          h = h * (1 - smoothSide) + SKIRT_DEPTH_Y * smoothSide;
        }
      }

      this.baseHeights[i] = h;
      posAttr.setY(i, h);

      this.computeStrataColor(lx, worldZ, h, 0, _cTmp);
      colors[i * 3] = _cTmp.r;
      colors[i * 3 + 1] = _cTmp.g;
      colors[i * 3 + 2] = _cTmp.b;
    }

    this.geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    this.geometry.computeVertexNormals();

    this.material = new THREE.MeshStandardMaterial({
      map: textures.strataAlbedo,
      bumpMap: textures.strataBump,
      bumpScale: 0.48,
      vertexColors: true,
      roughness: 0.86,
      metalness: 0.05,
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

  private computeStrataColor(
    lx: number,
    worldZ: number,
    height: number,
    carveFactor: number,
    out: THREE.Color,
  ): void {
    // Seamlessly match sunlit compacted landfill floor tint along the base & grounded skirt
    if (height <= 0.35) {
      const t = Math.max(0, height / 0.35);
      out.copy(_cGroundBlend).lerp(_cSurface, t);
      return;
    }

    // Vibrant layered landfill strata (ochre, compressed teal plastic, mossy organic, terracotta rust)
    out.copy(_cSurface).lerp(_cMidStrata, Math.min(1, height / 24));

    const bandWave = Math.sin(height * 0.62 + lx * 0.07 + worldZ * 0.05);
    const patchWave = Math.cos(lx * 0.21 - worldZ * 0.17 + height * 0.25);

    if (bandWave > 0.35) {
      out.lerp(_cBandTeal, (bandWave - 0.35) * 0.48);
    } else if (bandWave < -0.35) {
      out.lerp(_cBandRust, (-bandWave - 0.35) * 0.42);
    }
    if (patchWave > 0.45 && height > 2.0) {
      out.lerp(_cBandMoss, (patchWave - 0.45) * 0.45);
    }

    if (carveFactor > 0.01) {
      if (carveFactor < 0.45) {
        out.lerp(_cCarveHighlight, carveFactor * 1.4);
      } else {
        out.lerp(_cDeepStrata, Math.min(1, (carveFactor - 0.35) * 1.35));
      }
    }
  }

  /** Retained for quality-preset hook compatibility (active clutter is now physical Verlet trash). */
  public setQuality(_preset: QualityPreset): void {
    // No decorative fake clutter meshes to throttle anymore.
  }

  private buildDepthTeasers(): void {
    const spots: Array<{ x: number; z: number; rotY: number; rotX: number }> = [
      { x: -6.5, z: -13.6, rotY: 0.4, rotX: -0.45 },
      { x: 1.2, z: -14.1, rotY: -0.3, rotX: -0.5 },
      { x: 7.4, z: -13.4, rotY: 0.65, rotX: -0.42 },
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
      board.position.set(s.x, y + 0.14, s.z);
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
    const inward = Math.max(0, SKIRT_START_Z - worldZ);
    const normInward = Math.min(1, inward / (DEPTH - 1.6));
    const normX = Math.abs(worldX) / (WIDTH * 0.5);
    const lateralFade = Math.max(0.2, 1 - Math.pow(normX, 2.0) * 0.72);
    const edgeBlend = Math.min(1, inward / 3.0);
    const smoothEdge = edgeBlend * edgeBlend * (3 - 2 * edgeBlend);
    return Math.max(0.2, Math.pow(normInward, 0.74) * 32 * lateralFade * smoothEdge);
  }

  /**
   * Deterministic magnified excavation recession driven purely by monotonic totalClearedKg.
   * Only mutates vertex buffers when cleared tonnage has meaningfully changed.
   * Keeps the grounded skirt vertices untouched so zero seams ever open.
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

      // Preserve grounded skirt below y = 0 untouched
      if (baseH <= 0.08) {
        posAttr.setY(i, baseH);
        this.computeStrataColor(lx, worldZ, baseH, 0, _cTmp);
        colAttr.setXYZ(i, _cTmp.r, _cTmp.g, _cTmp.b);
        continue;
      }

      // Excavation bowl centered on the active front face (x in [-15, 15], z in [-12, -27])
      const dx = lx / 15.5;
      const dz = (worldZ - -17.5) / 7.5;
      const distSq = dx * dx + dz * dz;

      let h = baseH;
      let carveFactor = 0;

      if (distSq < 1) {
        const bowl = Math.pow(1 - distSq, 1.45);
        carveFactor = bowl * carveProgress;
        h = Math.max(0.12, baseH - maxCarveDepth * bowl);
      }

      posAttr.setY(i, h);

      this.computeStrataColor(lx, worldZ, h, carveFactor, _cTmp);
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
      const dz = (mesh.position.z - -17.5) / 7.5;
      const distSq = dx * dx + dz * dz;
      const bowl = distSq < 1 ? Math.pow(1 - distSq, 1.45) : 0;
      const carvedY = Math.max(0.2, baseY - maxCarveDepth * bowl);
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
