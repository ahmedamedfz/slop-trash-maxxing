import * as THREE from 'three';
import { getHeapSurfaceY, TRASH_HEAPS } from '../sim/heapLayout';
import type { QualityPreset } from '../sim/types';
import type { ProceduralTextureSet } from './textures';

const SEGMENTS_X = 63; // 64 vertices across
const SEGMENTS_Z = 63; // 64 vertices deep
const WIDTH = 78;
const DEPTH = 48;
const CENTER_Z = -34; // Front edge at z = -10, back edge at z = -58

// Merged foreground trash heaps spanning x in [-18.5, 17.5], z in [-16.0, 1.5]
const HEAP_MESH_WIDTH = 36;
const HEAP_MESH_DEPTH = 17.5;
const HEAP_MESH_CENTER_X = -0.5;
const HEAP_MESH_CENTER_Z = -7.25;
const HEAP_SEG_X = 60;
const HEAP_SEG_Z = 34;

// High-density decorative instanced clutter budgets (3 InstancedMeshes = 3 draw calls total)
const MAX_CLUTTER_PLASTIC = 120;
const MAX_CLUTTER_CARDBOARD = 105;
const MAX_CLUTTER_SCRAP = 105;

// Preallocated scratch colors for zero-allocation strata shading
const _cSurface = new THREE.Color('#d9a870');
const _cMidStrata = new THREE.Color('#9f734e');
const _cBandTeal = new THREE.Color('#4a8d96');
const _cBandMoss = new THREE.Color('#6b8e4e');
const _cBandRust = new THREE.Color('#b86843');
const _cDeepStrata = new THREE.Color('#4a8f9e'); // Compressed plastic/industrial layer tint
const _cCarveHighlight = new THREE.Color('#e6c08a');
const _cTmp = new THREE.Color();

/** Deterministic PRNG for consistent landfill clutter placement. */
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export class BantarGebangMountain {
  public readonly group = new THREE.Group();
  public readonly terrainMesh: THREE.Mesh;
  public readonly heapMesh: THREE.Mesh;
  public readonly teaserMeshes: THREE.Mesh[] = [];

  private readonly geometry: THREE.PlaneGeometry;
  private readonly material: THREE.MeshStandardMaterial;
  private readonly heapGeometry: THREE.PlaneGeometry;
  private readonly heapMaterial: THREE.MeshStandardMaterial;

  // High-density decorative instanced clutter (3 draw calls total)
  private readonly clutterPlasticMesh: THREE.InstancedMesh;
  private readonly clutterCardboardMesh: THREE.InstancedMesh;
  private readonly clutterScrapMesh: THREE.InstancedMesh;
  private readonly extraGeometries: THREE.BufferGeometry[] = [];
  private readonly extraMaterials: THREE.Material[] = [];

  private readonly teaserMaterials: THREE.MeshStandardMaterial[] = [];
  private readonly teaserGeometries: THREE.BufferGeometry[] = [];
  private readonly baseHeights: Float32Array;
  private readonly vertX: Float32Array;
  private readonly vertWorldZ: Float32Array;
  private lastClearedKg = -1;

  constructor(textures: ProceduralTextureSet) {
    this.group.name = 'BantarGebangMountain';

    // 1. Terraced, multi-tiered 64x64 Bantar Gebang landfill mountain behind z = -10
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

      // Lateral envelope so the mountain forms a colossal looming ridge with twin peaks
      const normX = Math.abs(lx) / (WIDTH * 0.5);
      const lateralFade = Math.max(0.22, 1 - Math.pow(normX, 2.0) * 0.68);
      const twinPeak = 1 + 0.16 * Math.sin(lx * 0.11 + 0.5);

      // Steep initial rise so the tiny scavenger looks hilariously small
      const primaryRise = Math.pow(normInward, 0.74) * 32 * lateralFade * twinPeak;

      // Richer stepped landfill terraces (quantized soft steps + lumpy ridge shelves)
      const stepPhase = normInward * 5.5 + Math.sin(lx * 0.08) * 0.35;
      const steppedShelf = (Math.floor(stepPhase) + Math.pow(stepPhase % 1, 2.2)) * 0.65 * lateralFade;
      const ridge1 = Math.sin(lx * 0.15 + worldZ * 0.1) * 2.3 * normInward;
      const ridge2 = Math.cos(lx * 0.29 - worldZ * 0.19) * 1.25 * Math.min(1, normInward * 2.5);
      const microLump =
        Math.sin(lx * 0.68 + worldZ * 0.55) *
        Math.cos(lx * 0.43 - worldZ * 0.62) *
        0.65 *
        Math.min(1, normInward * 3);

      // Smoothly pin front edge (inward < 2.2) so it merges seamlessly into TRASH_HEAPS
      const edgeBlend = Math.min(1, inward / 2.4);
      const smoothEdge = edgeBlend * edgeBlend * (3 - 2 * edgeBlend);

      const h = Math.max(
        0,
        (primaryRise + steppedShelf + ridge1 + ridge2 + microLump) * smoothEdge,
      );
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
      bumpScale: 0.52,
      vertexColors: true,
      roughness: 0.86,
      metalness: 0.05,
    });

    this.terrainMesh = new THREE.Mesh(this.geometry, this.material);
    this.terrainMesh.position.set(0, 0, CENTER_Z);
    this.terrainMesh.receiveShadow = true;
    this.terrainMesh.castShadow = true;
    this.group.add(this.terrainMesh);

    // 2. Merged base heap mesh built directly from TRASH_HEAPS (1 draw call)
    const heapBuilt = this.buildMergedTrashHeaps(textures);
    this.heapGeometry = heapBuilt.geometry;
    this.heapMaterial = heapBuilt.material;
    this.heapMesh = heapBuilt.mesh;
    this.group.add(this.heapMesh);

    // 3. High-density decorative instanced clutter embedded ON/IN the heaps (3 draw calls)
    const clutter = this.buildDecorativeClutter(textures);
    this.clutterPlasticMesh = clutter.plastic;
    this.clutterCardboardMesh = clutter.cardboard;
    this.clutterScrapMesh = clutter.scrap;
    this.group.add(this.clutterPlasticMesh);
    this.group.add(this.clutterCardboardMesh);
    this.group.add(this.clutterScrapMesh);

    // 4. Build 3 glinting #22 E-Waste depth teaser props embedded along lower excavation face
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

  private buildMergedTrashHeaps(textures: ProceduralTextureSet): {
    geometry: THREE.PlaneGeometry;
    material: THREE.MeshStandardMaterial;
    mesh: THREE.Mesh;
  } {
    const geo = new THREE.PlaneGeometry(
      HEAP_MESH_WIDTH,
      HEAP_MESH_DEPTH,
      HEAP_SEG_X,
      HEAP_SEG_Z,
    );
    geo.rotateX(-Math.PI / 2);

    const posAttr = geo.attributes.position as THREE.BufferAttribute;
    const count = posAttr.count;
    const colors = new Float32Array(count * 3);

    const cHeapBase = new THREE.Color();
    const cMottleA = new THREE.Color('#38bdf8'); // Compressed sky plastic
    const cMottleB = new THREE.Color('#52b788'); // Organic green tint
    const cMottleC = new THREE.Color('#e09f5a'); // Warm kraft cardboard
    const cMottleD = new THREE.Color('#c96846'); // Terracotta/rust scrap

    for (let i = 0; i < count; i++) {
      const worldX = posAttr.getX(i) + HEAP_MESH_CENTER_X;
      const worldZ = posAttr.getZ(i) + HEAP_MESH_CENTER_Z;

      const surfaceY = getHeapSurfaceY(worldX, worldZ);
      // Sink flat edges slightly below yard ground to avoid z-fighting
      const finalY = surfaceY > 0.015 ? surfaceY : -0.05;
      posAttr.setY(i, finalY);

      // Blend dominant color from nearest contributing heap + lively landfill mottling
      let bestWeight = 0;
      cHeapBase.set('#6f5c49');
      for (let hIdx = 0; hIdx < TRASH_HEAPS.length; hIdx++) {
        const h = TRASH_HEAPS[hIdx];
        const dx = (worldX - h.x) / h.radiusX;
        const dz = (worldZ - h.z) / h.radiusZ;
        const dSq = dx * dx + dz * dz;
        if (dSq < 1) {
          const w = 1 - dSq;
          if (w > bestWeight) {
            bestWeight = w;
            cHeapBase.set(h.dominantColor);
          }
        }
      }

      // Brighten slightly for sunlit tropical semi-realism & add multi-material color patches
      cHeapBase.offsetHSL(0, 0.06, 0.12);
      const n1 = Math.sin(worldX * 0.9 + worldZ * 0.7);
      const n2 = Math.cos(worldX * 1.3 - worldZ * 1.1);
      if (n1 > 0.45) {
        cHeapBase.lerp(cMottleA, (n1 - 0.45) * 0.42);
      } else if (n1 < -0.45) {
        cHeapBase.lerp(cMottleB, (-n1 - 0.45) * 0.38);
      }
      if (n2 > 0.4) {
        cHeapBase.lerp(cMottleC, (n2 - 0.4) * 0.45);
      } else if (n2 < -0.5) {
        cHeapBase.lerp(cMottleD, (-n2 - 0.5) * 0.35);
      }

      colors[i * 3] = cHeapBase.r;
      colors[i * 3 + 1] = cHeapBase.g;
      colors[i * 3 + 2] = cHeapBase.b;
    }

    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    geo.computeVertexNormals();

    const mat = new THREE.MeshStandardMaterial({
      map: textures.strataAlbedo,
      bumpMap: textures.strataBump,
      bumpScale: 0.42,
      vertexColors: true,
      roughness: 0.88,
      metalness: 0.04,
    });

    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set(HEAP_MESH_CENTER_X, 0, HEAP_MESH_CENTER_Z);
    mesh.receiveShadow = true;
    mesh.castShadow = true;
    mesh.name = 'MergedTrashHeaps';

    return { geometry: geo, material: mat, mesh };
  }

  private buildDecorativeClutter(textures: ProceduralTextureSet): {
    plastic: THREE.InstancedMesh;
    cardboard: THREE.InstancedMesh;
    scrap: THREE.InstancedMesh;
  } {
    const rand = mulberry32(20261215);

    // 1. Crushed plastics / bags / bottles
    const plasticGeo = new THREE.CylinderGeometry(0.14, 0.19, 0.34, 6);
    const plasticMat = new THREE.MeshStandardMaterial({
      color: '#ffffff',
      roughness: 0.32,
      metalness: 0.08,
    });
    this.extraGeometries.push(plasticGeo);
    this.extraMaterials.push(plasticMat);
    const plasticMesh = new THREE.InstancedMesh(plasticGeo, plasticMat, MAX_CLUTTER_PLASTIC);
    plasticMesh.receiveShadow = true;

    // 2. Crumpled cardboard / sacks / flattened cartons
    const cardboardGeo = new THREE.BoxGeometry(0.54, 0.1, 0.42);
    const cardboardMat = new THREE.MeshStandardMaterial({
      color: '#ffffff',
      map: textures.cardboardAlbedo,
      roughness: 0.88,
    });
    this.extraGeometries.push(cardboardGeo);
    this.extraMaterials.push(cardboardMat);
    const cardboardMesh = new THREE.InstancedMesh(
      cardboardGeo,
      cardboardMat,
      MAX_CLUTTER_CARDBOARD,
    );
    cardboardMesh.receiveShadow = true;

    // 3. Tangled scrap / organic clumps / debris chunks
    const scrapGeo = new THREE.DodecahedronGeometry(0.24, 0);
    const scrapMat = new THREE.MeshStandardMaterial({
      color: '#ffffff',
      roughness: 0.72,
      metalness: 0.22,
    });
    this.extraGeometries.push(scrapGeo);
    this.extraMaterials.push(scrapMat);
    const scrapMesh = new THREE.InstancedMesh(scrapGeo, scrapMat, MAX_CLUTTER_SCRAP);
    scrapMesh.receiveShadow = true;

    const plasticPalette = ['#38bdf8', '#0ea5e9', '#facc15', '#fb923c', '#f43f5e', '#e2e8f0', '#34d399', '#a78bfa'];
    const cardboardPalette = ['#e0b078', '#c9935b', '#d4a373', '#b5835a', '#f0c999', '#94a3b8'];
    const scrapPalette = ['#52b788', '#6b8e23', '#a16207', '#b45309', '#9ca3af', '#78716c', '#dc2626', '#cbd5e1'];

    const dummy = new THREE.Object3D();
    const col = new THREE.Color();

    const populate = (
      mesh: THREE.InstancedMesh,
      total: number,
      palette: readonly string[],
      scaleMin: number,
      scaleMax: number,
      flattenY: boolean,
    ): void => {
      for (let i = 0; i < total; i++) {
        // Pick a random heap from TRASH_HEAPS and sample inside its ellipse
        const heap = TRASH_HEAPS[Math.floor(rand() * TRASH_HEAPS.length)];
        const angle = rand() * Math.PI * 2;
        const r = Math.sqrt(rand()) * 0.94;
        const wx = heap.x + Math.cos(angle) * heap.radiusX * r;
        const wz = heap.z + Math.sin(angle) * heap.radiusZ * r;
        const wy = getHeapSurfaceY(wx, wz);

        const sc = scaleMin + rand() * (scaleMax - scaleMin);
        dummy.position.set(wx, Math.max(0.03, wy + 0.02), wz);
        dummy.rotation.set(
          (rand() - 0.5) * 1.1,
          rand() * Math.PI * 2,
          (rand() - 0.5) * 1.1,
        );
        dummy.scale.set(
          sc * (0.8 + rand() * 0.5),
          flattenY ? sc * (0.55 + rand() * 0.5) : sc * (0.75 + rand() * 0.45),
          sc * (0.8 + rand() * 0.5),
        );
        dummy.updateMatrix();
        mesh.setMatrixAt(i, dummy.matrix);

        col.set(palette[Math.floor(rand() * palette.length)]);
        col.offsetHSL((rand() - 0.5) * 0.03, 0, (rand() - 0.5) * 0.08);
        mesh.setColorAt(i, col);
      }
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) {
        mesh.instanceColor.needsUpdate = true;
      }
    };

    populate(plasticMesh, MAX_CLUTTER_PLASTIC, plasticPalette, 0.75, 1.35, true);
    populate(cardboardMesh, MAX_CLUTTER_CARDBOARD, cardboardPalette, 0.85, 1.45, false);
    populate(scrapMesh, MAX_CLUTTER_SCRAP, scrapPalette, 0.75, 1.4, true);

    return { plastic: plasticMesh, cardboard: cardboardMesh, scrap: scrapMesh };
  }

  public setQuality(preset: QualityPreset): void {
    const ratio = preset === 'low' ? 0.35 : preset === 'medium' ? 0.68 : 1.0;
    this.clutterPlasticMesh.count = Math.floor(MAX_CLUTTER_PLASTIC * ratio);
    this.clutterCardboardMesh.count = Math.floor(MAX_CLUTTER_CARDBOARD * ratio);
    this.clutterScrapMesh.count = Math.floor(MAX_CLUTTER_SCRAP * ratio);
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
    const lateralFade = Math.max(0.22, 1 - Math.pow(normX, 2.0) * 0.68);
    const edgeBlend = Math.min(1, inward / 2.4);
    const smoothEdge = edgeBlend * edgeBlend * (3 - 2 * edgeBlend);
    return Math.max(0.2, Math.pow(normInward, 0.74) * 32 * lateralFade * smoothEdge);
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

      this.computeStrataColor(lx, worldZ, baseH, carveFactor, _cTmp);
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
    this.heapGeometry.dispose();
    this.heapMaterial.dispose();
    for (const g of this.extraGeometries) {
      g.dispose();
    }
    for (const m of this.extraMaterials) {
      m.dispose();
    }
    for (const g of this.teaserGeometries) {
      g.dispose();
    }
    for (const m of this.teaserMaterials) {
      m.dispose();
    }
  }
}
