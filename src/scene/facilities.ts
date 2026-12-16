import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import {
  getMachineHopperCapacity,
  MACHINE_DEFS,
  MACHINE_IDS,
} from '../sim/config/machines';
import { WORLD_ZONES, type GameState, type MachineId, type PadId } from '../sim/types';
import type { ProceduralTextureSet } from './textures';
import { ToolHubManager } from './toolHub';

const ALL_PAD_IDS = Object.keys(WORLD_ZONES) as PadId[];
const _dummy = new THREE.Object3D();
const _tmpCol = new THREE.Color();

const MACHINE_SHORT_LABEL: Record<MachineId, string> = {
  washer: 'WASHER',
  composter: 'KOMPOSTER',
  crusher: 'CRUSHER',
  thrift: 'THRIFT',
  press_rdf: 'PRESS RDF',
};

interface MachineGauge {
  sprite: THREE.Sprite;
  canvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D;
  texture: THREE.CanvasTexture;
  lastKey: string;
}

interface MachineRig {
  id: MachineId;
  index: number;
  root: THREE.Group;
  activeGroup: THREE.Group;
  animatedPart: THREE.Object3D;
  baseAnimY: number;
  gauge: MachineGauge | null;
}

function mergeColoredParts(
  parts: Array<{
    geo: THREE.BufferGeometry;
    color: string;
    px?: number;
    py?: number;
    pz?: number;
  }>,
): THREE.BufferGeometry {
  const prepared: THREE.BufferGeometry[] = [];
  for (let i = 0; i < parts.length; i++) {
    const p = parts[i];
    const g = p.geo.index ? p.geo.toNonIndexed() : p.geo.clone();
    p.geo.dispose();
    if (p.px || p.py || p.pz) {
      g.translate(p.px ?? 0, p.py ?? 0, p.pz ?? 0);
    }
    if (!g.getAttribute('normal')) g.computeVertexNormals();
    const vCount = g.getAttribute('position').count;
    if (!g.getAttribute('uv')) {
      g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(vCount * 2), 2));
    }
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
  for (let i = 0; i < prepared.length; i++) {
    prepared[i].dispose();
  }
  if (!merged) {
    throw new Error('Failed to merge facility geometry');
  }
  return merged;
}

export class FacilitiesManager {
  public readonly group = new THREE.Group();
  private readonly toolHub: ToolHubManager;
  private readonly machines = new Map<MachineId, MachineRig>();
  private readonly geometries: THREE.BufferGeometry[] = [];
  private readonly materials: THREE.Material[] = [];
  private readonly texturesToDispose: THREE.Texture[] = [];

  private scalePanPivot: THREE.Object3D | null = null;
  private readonly lockedMachinesInst: THREE.InstancedMesh;
  private readonly beaconsInst: THREE.InstancedMesh;
  private readonly workLampMat: THREE.MeshStandardMaterial;
  private readonly hubPointLights: THREE.PointLight[] = [];

  private lastLockedMask = -1;
  private elapsed = 0;

  constructor(textures: ProceduralTextureSet) {
    this.group.name = 'FacilitiesManager';

    // Single InstancedMesh for all 13 ground pad rings (1 draw call total!)
    this.buildSharedPadRings();

    // Lapak Loak "Bang Udin"
    this.buildLapakLoak(textures);

    // Warung Kopi & Pos P3K (Paid Fatigue & Injury Recovery)
    this.buildWarungP3K(textures);

    // Tempat Singgah / Pos Alat (4 physical diegetic upgrade racks + Buku Ensiklopedia podium)
    this.toolHub = new ToolHubManager(textures);
    this.group.add(this.toolHub.group);

    // Shared InstancedMesh for all locked machine holo-signs (1 draw call for all 5!)
    this.lockedMachinesInst = this.buildLockedMachinesInstanced();

    // Shared InstancedMesh for all 5 active machine beacons (1 draw call!)
    this.beaconsInst = this.buildMachineBeaconsInstanced();

    // 5 Tier 2 Value-Add Machines with floating world-space gauges
    for (let i = 0; i < MACHINE_IDS.length; i++) {
      this.buildMachinePad(MACHINE_IDS[i], i, textures);
    }

    // Tier 2.5 Pos Pekerja / Bot preview pad
    this.buildPosBotPreview(textures);

    // Warm Night Work-Lamp bulbs on Lapak Loak, Warung P3K, and Tempat Singgah (1 draw call!)
    this.workLampMat = this.buildNightWorkLamps();
  }

  private trackGeo<T extends THREE.BufferGeometry>(g: T): T {
    this.geometries.push(g);
    return g;
  }

  private trackMat<T extends THREE.Material>(m: T): T {
    this.materials.push(m);
    return m;
  }

  private buildSharedPadRings(): void {
    const unitRingGeo = this.trackGeo(new THREE.RingGeometry(0.88, 1.0, 28));
    unitRingGeo.rotateX(-Math.PI / 2);
    const ringMat = this.trackMat(
      new THREE.MeshBasicMaterial({
        color: '#ffffff',
        transparent: true,
        opacity: 0.72,
        side: THREE.DoubleSide,
      }),
    );

    const ringInst = new THREE.InstancedMesh(unitRingGeo, ringMat, ALL_PAD_IDS.length);
    for (let i = 0; i < ALL_PAD_IDS.length; i++) {
      const id = ALL_PAD_IDS[i];
      const zone = WORLD_ZONES[id];
      _dummy.position.set(zone.x, 0.03, zone.z);
      _dummy.rotation.set(0, 0, 0);
      _dummy.scale.set(zone.radius, 1, zone.radius);
      _dummy.updateMatrix();
      ringInst.setMatrixAt(i, _dummy.matrix);

      if (id === 'lapak_loak') {
        _tmpCol.set('#38bdf8');
      } else if (id === 'warung_p3k') {
        _tmpCol.set('#f43f5e');
      } else if (id === 'book_podium') {
        _tmpCol.set('#f59e0b');
      } else if (id === 'pos_bot_preview') {
        _tmpCol.set('#facc15');
      } else if (id === 'rack_bags') {
        _tmpCol.set('#38bdf8');
      } else if (id === 'rack_ppe') {
        _tmpCol.set('#22c55e');
      } else if (id === 'rack_tools') {
        _tmpCol.set('#facc15');
      } else if (id === 'rack_carts') {
        _tmpCol.set('#f97316');
      } else {
        _tmpCol.set(MACHINE_DEFS[id].accentHex);
      }
      ringInst.setColorAt(i, _tmpCol);
    }
    ringInst.instanceMatrix.needsUpdate = true;
    if (ringInst.instanceColor) {
      ringInst.instanceColor.needsUpdate = true;
    }
    this.group.add(ringInst);
  }

  private buildLapakLoak(textures: ProceduralTextureSet): void {
    const zone = WORLD_ZONES.lapak_loak;
    const root = new THREE.Group();
    root.position.set(zone.x, 0, zone.z);
    root.name = 'pad_lapak_loak';

    // Concrete platform + 4 canopy support poles batched into 1 InstancedMesh (1 draw call)
    const unitBox = this.trackGeo(new THREE.BoxGeometry(1, 1, 1));
    const frameMat = this.trackMat(
      new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.86 }),
    );
    const frameParts: Array<[number, number, number, number, number, number, string]> = [
      [0, 0.12, -0.4, 4.8, 0.24, 3.6, '#94a3b8'],
      [-2.1, 1.35, -1.7, 0.16, 2.6, 0.16, '#78350f'],
      [2.1, 1.35, -1.7, 0.16, 2.6, 0.16, '#78350f'],
      [-2.1, 1.2, 1.3, 0.16, 2.4, 0.16, '#78350f'],
      [2.1, 1.2, 1.3, 0.16, 2.4, 0.16, '#78350f'],
    ];
    const frameInst = new THREE.InstancedMesh(unitBox, frameMat, frameParts.length);
    for (let i = 0; i < frameParts.length; i++) {
      const [px, py, pz, sx, sy, sz, hex] = frameParts[i];
      _dummy.position.set(px, py, pz);
      _dummy.rotation.set(0, 0, 0);
      _dummy.scale.set(sx, sy, sz);
      _dummy.updateMatrix();
      frameInst.setMatrixAt(i, _dummy.matrix);
      _tmpCol.set(hex);
      frameInst.setColorAt(i, _tmpCol);
    }
    frameInst.castShadow = true;
    frameInst.receiveShadow = true;
    frameInst.instanceMatrix.needsUpdate = true;
    if (frameInst.instanceColor) frameInst.instanceColor.needsUpdate = true;
    root.add(frameInst);

    // Corrugated metal back wall
    const wallGeo = this.trackGeo(new THREE.BoxGeometry(4.4, 2.3, 0.22));
    const wallMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        map: textures.corrugatedAlbedo,
        bumpMap: textures.corrugatedBump,
        bumpScale: 0.15,
        roughness: 0.62,
        metalness: 0.45,
      }),
    );
    const wall = new THREE.Mesh(wallGeo, wallMat);
    wall.position.set(0, 1.38, -1.9);
    wall.castShadow = true;
    wall.receiveShadow = true;
    root.add(wall);

    // Vibrant blue tarp canopy pitched forward
    const tarpGeo = this.trackGeo(new THREE.BoxGeometry(5.2, 0.12, 4.1));
    const tarpMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        map: textures.blueTarpAlbedo,
        bumpMap: textures.blueTarpBump,
        bumpScale: 0.08,
        roughness: 0.55,
      }),
    );
    const tarp = new THREE.Mesh(tarpGeo, tarpMat);
    tarp.position.set(0, 2.75, -0.2);
    tarp.rotation.x = 0.16;
    tarp.castShadow = true;
    root.add(tarp);

    // Hanging scale ("timbangan") merged dial + pan (1 draw call)
    const scalePivot = new THREE.Group();
    scalePivot.position.set(0.9, 2.35, 0.75);
    const dialGeo = new THREE.CylinderGeometry(0.32, 0.32, 0.14, 12);
    dialGeo.rotateX(Math.PI / 2);
    const scaleGeo = this.trackGeo(
      mergeColoredParts([
        { geo: dialGeo, color: '#ef4444', py: -0.35 },
        { geo: new THREE.CylinderGeometry(0.45, 0.36, 0.12, 12), color: '#e2e8f0', py: -1.05 },
      ]),
    );
    const scaleMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: '#ffffff',
        vertexColors: true,
        roughness: 0.35,
        metalness: 0.55,
      }),
    );
    scalePivot.add(new THREE.Mesh(scaleGeo, scaleMat));
    root.add(scalePivot);
    this.scalePanPivot = scalePivot;

    this.group.add(root);
  }

  private buildWarungP3K(textures: ProceduralTextureSet): void {
    const zone = WORLD_ZONES.warung_p3k;
    const root = new THREE.Group();
    root.position.set(zone.x, 0, zone.z);
    root.name = 'pad_warung_p3k';

    // 1. Warm wooden warung structure + crisp white Kotak P3K with red cross (+) in 1 InstancedMesh!
    const unitBox = this.trackGeo(new THREE.BoxGeometry(1, 1, 1));
    const woodMat = this.trackMat(
      new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.78 }),
    );
    const boxParts: Array<[number, number, number, number, number, number, string]> = [
      // Deck, back wall, counter, 4 posts, bench
      [0, 0.1, 0.15, 4.6, 0.2, 3.4, '#a8a29e'],
      [0, 1.32, 1.55, 4.2, 2.25, 0.18, '#b08968'],
      [-0.45, 0.62, 0.35, 3.1, 0.92, 0.72, '#92400e'],
      [-0.45, 1.12, 0.35, 3.28, 0.1, 0.88, '#d4a373'],
      [-2.05, 1.4, -1.25, 0.16, 2.6, 0.16, '#78350f'],
      [2.05, 1.4, -1.25, 0.16, 2.6, 0.16, '#78350f'],
      [-2.05, 1.32, 1.55, 0.16, 2.45, 0.16, '#78350f'],
      [2.05, 1.32, 1.55, 0.16, 2.45, 0.16, '#78350f'],
      [-0.45, 0.48, -0.78, 2.5, 0.1, 0.44, '#b45309'],
      [-1.45, 0.24, -0.78, 0.14, 0.44, 0.38, '#78350f'],
      [0.55, 0.24, -0.78, 0.14, 0.44, 0.38, '#78350f'],
      // Wall-mounted P3K cabinet + red cross
      [1.35, 1.62, 1.36, 0.78, 0.64, 0.26, '#f8fafc'],
      [1.35, 1.62, 1.22, 0.42, 0.12, 0.04, '#ef4444'],
      [1.35, 1.62, 1.22, 0.12, 0.42, 0.04, '#ef4444'],
      // Countertop P3K kit box + red cross
      [0.82, 1.33, 0.36, 0.46, 0.32, 0.32, '#f8fafc'],
      [0.82, 1.33, 0.19, 0.24, 0.07, 0.03, '#ef4444'],
      [0.82, 1.33, 0.19, 0.07, 0.24, 0.03, '#ef4444'],
    ];
    const boxInst = new THREE.InstancedMesh(unitBox, woodMat, boxParts.length);
    for (let i = 0; i < boxParts.length; i++) {
      const [px, py, pz, sx, sy, sz, hex] = boxParts[i];
      _dummy.position.set(px, py, pz);
      _dummy.rotation.set(0, 0, 0);
      _dummy.scale.set(sx, sy, sz);
      _dummy.updateMatrix();
      boxInst.setMatrixAt(i, _dummy.matrix);
      _tmpCol.set(hex);
      boxInst.setColorAt(i, _tmpCol);
    }
    boxInst.castShadow = true;
    boxInst.receiveShadow = true;
    boxInst.instanceMatrix.needsUpdate = true;
    if (boxInst.instanceColor) boxInst.instanceColor.needsUpdate = true;
    root.add(boxInst);

    // 2. Striped tropical warung awning roof
    const awningCanvas = document.createElement('canvas');
    awningCanvas.width = 256;
    awningCanvas.height = 64;
    const aCtx = awningCanvas.getContext('2d');
    if (aCtx) {
      const stripeW = 32;
      for (let sx = 0; sx < awningCanvas.width; sx += stripeW) {
        aCtx.fillStyle = (sx / stripeW) % 2 === 0 ? '#15803d' : '#fef3c7';
        aCtx.fillRect(sx, 0, stripeW, awningCanvas.height);
      }
    }
    const awningTex = new THREE.CanvasTexture(awningCanvas);
    awningTex.colorSpace = THREE.SRGBColorSpace;
    this.texturesToDispose.push(awningTex);

    const awningGeo = this.trackGeo(new THREE.BoxGeometry(4.9, 0.14, 3.85));
    const awningMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        map: awningTex,
        bumpMap: textures.corrugatedBump,
        bumpScale: 0.08,
        roughness: 0.56,
      }),
    );
    const awning = new THREE.Mesh(awningGeo, awningMat);
    awning.position.set(0, 2.74, 0.15);
    awning.rotation.x = -0.14;
    awning.castShadow = true;
    root.add(awning);

    // 3. Coffee thermos & colorful cups on the counter (1 InstancedMesh)
    const cylGeo = this.trackGeo(new THREE.CylinderGeometry(0.5, 0.5, 1, 10));
    const propMat = this.trackMat(
      new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.32, metalness: 0.25 }),
    );
    const drinkProps: Array<[number, number, number, number, number, number, string]> = [
      [-1.45, 1.44, 0.38, 0.22, 0.54, 0.22, '#ef4444'],
      [-1.45, 1.74, 0.38, 0.16, 0.1, 0.16, '#cbd5e1'],
      [-0.85, 1.29, 0.26, 0.15, 0.24, 0.15, '#f59e0b'],
      [-0.5, 1.29, 0.32, 0.15, 0.24, 0.15, '#78350f'],
      [-0.12, 1.29, 0.24, 0.15, 0.24, 0.15, '#22c55e'],
      [0.35, 1.38, 0.42, 0.14, 0.42, 0.14, '#eab308'],
    ];
    const drinkInst = new THREE.InstancedMesh(cylGeo, propMat, drinkProps.length);
    for (let i = 0; i < drinkProps.length; i++) {
      const [px, py, pz, sx, sy, sz, hex] = drinkProps[i];
      _dummy.position.set(px, py, pz);
      _dummy.rotation.set(0, 0, 0);
      _dummy.scale.set(sx, sy, sz);
      _dummy.updateMatrix();
      drinkInst.setMatrixAt(i, _dummy.matrix);
      _tmpCol.set(hex);
      drinkInst.setColorAt(i, _tmpCol);
    }
    drinkInst.castShadow = true;
    drinkInst.instanceMatrix.needsUpdate = true;
    if (drinkInst.instanceColor) drinkInst.instanceColor.needsUpdate = true;
    root.add(drinkInst);

    // 4. Diegetic CanvasTexture signboard ("WARUNG KOPI & POS P3K") facing -Z
    const signCanvas = document.createElement('canvas');
    signCanvas.width = 320;
    signCanvas.height = 84;
    const sCtx = signCanvas.getContext('2d');
    if (sCtx) {
      sCtx.fillStyle = '#0f172a';
      sCtx.fillRect(0, 0, signCanvas.width, signCanvas.height);
      sCtx.fillStyle = '#ef4444';
      sCtx.fillRect(0, 0, signCanvas.width, 10);
      sCtx.strokeStyle = '#ef4444';
      sCtx.lineWidth = 4;
      sCtx.strokeRect(2, 2, signCanvas.width - 4, signCanvas.height - 4);

      sCtx.fillStyle = '#f8fafc';
      sCtx.font = 'bold 23px system-ui, sans-serif';
      sCtx.textAlign = 'center';
      sCtx.textBaseline = 'middle';
      sCtx.fillText('WARUNG KOPI & POS P3K', signCanvas.width / 2, 36);

      sCtx.fillStyle = '#fde047';
      sCtx.font = 'bold 17px system-ui, sans-serif';
      sCtx.fillText('KOPI · JAMU · OBAT LUKA [F]', signCanvas.width / 2, 62);

      const signTex = new THREE.CanvasTexture(signCanvas);
      signTex.colorSpace = THREE.SRGBColorSpace;
      this.texturesToDispose.push(signTex);

      const signGeo = this.trackGeo(new THREE.PlaneGeometry(3.2, 0.84));
      const signMat = this.trackMat(
        new THREE.MeshBasicMaterial({ map: signTex, side: THREE.DoubleSide }),
      );
      const signMesh = new THREE.Mesh(signGeo, signMat);
      signMesh.position.set(0, 2.38, -1.28);
      signMesh.rotation.y = Math.PI;
      root.add(signMesh);
    }

    this.group.add(root);
  }

  private buildLockedMachinesInstanced(): THREE.InstancedMesh {
    // 2 boxes per locked machine (hologram plinth + top sign), all 5 machines in 1 InstancedMesh!
    const boxGeo = this.trackGeo(new THREE.BoxGeometry(1, 1, 1));
    const mat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: '#ffffff',
        transparent: true,
        opacity: 0.45,
        roughness: 0.45,
      }),
    );
    const inst = new THREE.InstancedMesh(boxGeo, mat, MACHINE_IDS.length * 2);
    inst.count = 0;
    this.group.add(inst);
    return inst;
  }

  private buildMachineBeaconsInstanced(): THREE.InstancedMesh {
    const geo = this.trackGeo(new THREE.SphereGeometry(0.22, 8, 8));
    const mat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: '#ffffff',
        emissive: '#ffffff',
        emissiveIntensity: 0.6,
        roughness: 0.2,
      }),
    );
    const inst = new THREE.InstancedMesh(geo, mat, MACHINE_IDS.length);
    inst.count = 0;
    this.group.add(inst);
    return inst;
  }

  private buildNightWorkLamps(): THREE.MeshStandardMaterial {
    const lampGeo = this.trackGeo(new THREE.SphereGeometry(0.15, 8, 6));
    const lampMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: '#fef3c7',
        emissive: '#fbbf24',
        emissiveIntensity: 0.15,
        roughness: 0.25,
      }),
    );

    const loak = WORLD_ZONES.lapak_loak;
    const warung = WORLD_ZONES.warung_p3k;
    const rackZ = WORLD_ZONES.rack_bags.z;

    const lampPositions: Array<[number, number, number]> = [
      // Lapak Loak canopy work-lamps
      [loak.x - 1.4, 2.52, loak.z + 0.3],
      [loak.x + 1.4, 2.52, loak.z + 0.3],
      // Warung P3K awning warm bulbs
      [warung.x - 1.3, 2.52, warung.z - 0.55],
      [warung.x + 1.3, 2.52, warung.z - 0.55],
      // Tempat Singgah / Pos Alat work-lamps (1 per rack bay)
      [WORLD_ZONES.rack_bags.x, 2.66, rackZ - 0.2],
      [WORLD_ZONES.rack_ppe.x, 2.66, rackZ - 0.2],
      [WORLD_ZONES.rack_tools.x, 2.66, rackZ - 0.2],
      [WORLD_ZONES.rack_carts.x, 2.66, rackZ - 0.2],
    ];

    const lampsInst = new THREE.InstancedMesh(lampGeo, lampMat, lampPositions.length);
    for (let i = 0; i < lampPositions.length; i++) {
      const [lx, ly, lz] = lampPositions[i];
      _dummy.position.set(lx, ly, lz);
      _dummy.rotation.set(0, 0, 0);
      _dummy.scale.set(1, 1, 1);
      _dummy.updateMatrix();
      lampsInst.setMatrixAt(i, _dummy.matrix);
    }
    lampsInst.instanceMatrix.needsUpdate = true;
    lampsInst.name = 'FacilityNightWorkLamps';
    this.group.add(lampsInst);

    // 2 lightweight non-shadow-casting warm PointLights that softly illuminate shelters at night
    const lightPositions: Array<[number, number, number]> = [
      [loak.x, 3.1, (loak.z + warung.z) * 0.5],
      [(WORLD_ZONES.rack_bags.x + WORLD_ZONES.rack_carts.x) * 0.5, 3.0, rackZ - 0.4],
    ];
    for (let i = 0; i < lightPositions.length; i++) {
      const [px, py, pz] = lightPositions[i];
      const pl = new THREE.PointLight('#ffcf70', 0, 14, 1.5);
      pl.position.set(px, py, pz);
      pl.visible = false;
      this.group.add(pl);
      this.hubPointLights.push(pl);
    }

    return lampMat;
  }

  private createMachineGauge(id: MachineId): MachineGauge | null {
    const canvas = document.createElement('canvas');
    canvas.width = 256;
    canvas.height = 88;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;

    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    this.texturesToDispose.push(texture);

    const mat = this.trackMat(
      new THREE.SpriteMaterial({
        map: texture,
        transparent: true,
        depthWrite: false,
      }),
    );
    const sprite = new THREE.Sprite(mat);
    sprite.scale.set(2.35, 0.82, 1);
    sprite.position.set(0, 3.45, 0);
    sprite.name = `gauge_${id}`;

    return { sprite, canvas, ctx, texture, lastKey: '' };
  }

  private redrawMachineGauge(
    gauge: MachineGauge,
    id: MachineId,
    level: number,
    queueLen: number,
    hopperCap: number,
    progressRatio: number,
    composterMode?: string,
  ): void {
    const { ctx, canvas, texture } = gauge;
    const accent = MACHINE_DEFS[id].accentHex;
    const w = canvas.width;
    const h = canvas.height;

    ctx.clearRect(0, 0, w, h);

    ctx.fillStyle = 'rgba(15, 23, 42, 0.9)';
    ctx.beginPath();
    ctx.roundRect(4, 4, w - 8, h - 8, 12);
    ctx.fill();
    ctx.strokeStyle = accent;
    ctx.lineWidth = 3;
    ctx.stroke();

    const label =
      id === 'composter' && composterMode
        ? `${composterMode === 'maggot' ? 'MAGGOT' : 'KOMPOS'} · LV.${level}`
        : `${MACHINE_SHORT_LABEL[id]} · LV.${level}`;
    ctx.fillStyle = '#f8fafc';
    ctx.font = 'bold 20px system-ui, sans-serif';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText(label, 16, 26);

    ctx.fillStyle = queueLen >= hopperCap && hopperCap > 0 ? '#f87171' : '#e2e8f0';
    ctx.font = 'bold 19px system-ui, sans-serif';
    ctx.textAlign = 'right';
    ctx.fillText(`${queueLen}/${hopperCap}`, w - 16, 26);

    const barX = 16;
    const barY = 44;
    const barW = w - 32;
    const barH = 14;
    ctx.fillStyle = '#334155';
    ctx.beginPath();
    ctx.roundRect(barX, barY, barW, barH, 6);
    ctx.fill();

    if (queueLen > 0) {
      const fillW = Math.max(8, barW * Math.max(0, Math.min(1, progressRatio)));
      ctx.fillStyle = accent;
      ctx.beginPath();
      ctx.roundRect(barX, barY, fillW, barH, 6);
      ctx.fill();
    }

    const pipCount = Math.min(12, Math.max(1, hopperCap));
    const filledPips = Math.round((queueLen / Math.max(1, hopperCap)) * pipCount);
    const pipGap = 6;
    const pipW = (barW - pipGap * (pipCount - 1)) / pipCount;
    for (let i = 0; i < pipCount; i++) {
      ctx.fillStyle = i < filledPips ? '#facc15' : '#475569';
      ctx.fillRect(barX + i * (pipW + pipGap), 66, pipW, 8);
    }

    texture.needsUpdate = true;
  }

  private buildMachinePad(id: MachineId, index: number, _textures: ProceduralTextureSet): void {
    const zone = WORLD_ZONES[id];
    const def = MACHINE_DEFS[id];
    const root = new THREE.Group();
    root.position.set(zone.x, 0, zone.z);
    root.name = `pad_${id}`;

    // ---- ACTIVE GROUP (level >= 1) ----
    const activeGroup = new THREE.Group();
    activeGroup.visible = false;

    const bodyMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: '#ffffff',
        vertexColors: true,
        roughness: 0.42,
        metalness: 0.35,
      }),
    );
    const steelMat = this.trackMat(
      new THREE.MeshStandardMaterial({ color: '#cbd5e1', roughness: 0.38, metalness: 0.72 }),
    );
    const accentMat = this.trackMat(
      new THREE.MeshStandardMaterial({ color: def.accentHex, roughness: 0.35, metalness: 0.35 }),
    );

    let animatedPart: THREE.Object3D;
    let baseAnimY = 1.2;

    if (id === 'washer') {
      const staticGeo = this.trackGeo(
        mergeColoredParts([
          { geo: new THREE.BoxGeometry(3.0, 0.22, 2.6), color: '#facc15', py: 0.11 },
          { geo: new THREE.BoxGeometry(2.3, 1.9, 1.9), color: def.accentHex, py: 1.15, pz: -0.1 },
        ]),
      );
      const body = new THREE.Mesh(staticGeo, bodyMat);
      body.castShadow = true;
      body.receiveShadow = true;
      activeGroup.add(body);

      const drumGeo = this.trackGeo(new THREE.CylinderGeometry(0.68, 0.68, 0.45, 14));
      drumGeo.rotateX(Math.PI / 2);
      const drum = new THREE.Mesh(drumGeo, steelMat);
      drum.position.set(0, 1.15, 0.85);
      activeGroup.add(drum);
      animatedPart = drum;
      baseAnimY = 1.15;
    } else if (id === 'composter') {
      const staticGeo = this.trackGeo(
        mergeColoredParts([
          { geo: new THREE.BoxGeometry(3.0, 0.22, 2.6), color: '#facc15', py: 0.11 },
          { geo: new THREE.BoxGeometry(2.4, 0.9, 1.6), color: '#cbd5e1', py: 0.65 },
        ]),
      );
      const cradle = new THREE.Mesh(staticGeo, bodyMat);
      cradle.castShadow = true;
      cradle.receiveShadow = true;
      activeGroup.add(cradle);

      const binGeo = this.trackGeo(new THREE.CylinderGeometry(0.75, 0.75, 2.1, 12));
      binGeo.rotateZ(Math.PI / 2);
      const bin = new THREE.Mesh(binGeo, accentMat);
      bin.position.set(0, 1.45, 0);
      bin.castShadow = true;
      activeGroup.add(bin);
      animatedPart = bin;
      baseAnimY = 1.45;
    } else if (id === 'crusher') {
      const staticGeo = this.trackGeo(
        mergeColoredParts([
          { geo: new THREE.BoxGeometry(3.0, 0.22, 2.6), color: '#facc15', py: 0.11 },
          { geo: new THREE.BoxGeometry(2.5, 2.3, 2.0), color: def.accentHex, py: 1.35, pz: -0.15 },
        ]),
      );
      const frame = new THREE.Mesh(staticGeo, bodyMat);
      frame.castShadow = true;
      frame.receiveShadow = true;
      activeGroup.add(frame);

      const ramGeo = this.trackGeo(new THREE.BoxGeometry(1.6, 0.75, 1.4));
      const ram = new THREE.Mesh(ramGeo, steelMat);
      ram.position.set(0, 1.55, 0.35);
      ram.castShadow = true;
      activeGroup.add(ram);
      animatedPart = ram;
      baseAnimY = 1.55;
    } else if (id === 'thrift') {
      const staticGeo = this.trackGeo(
        mergeColoredParts([
          { geo: new THREE.BoxGeometry(3.0, 0.22, 2.6), color: '#facc15', py: 0.11 },
          { geo: new THREE.BoxGeometry(2.8, 0.24, 2.2), color: def.accentHex, py: 2.35 },
        ]),
      );
      const awning = new THREE.Mesh(staticGeo, bodyMat);
      awning.castShadow = true;
      awning.receiveShadow = true;
      activeGroup.add(awning);

      const rackGeo = this.trackGeo(new THREE.BoxGeometry(2.0, 1.1, 0.45));
      const rackMat = this.trackMat(
        new THREE.MeshStandardMaterial({ color: '#f4a261', roughness: 0.85 }),
      );
      const rack = new THREE.Mesh(rackGeo, rackMat);
      rack.position.set(0, 1.2, 0);
      rack.castShadow = true;
      activeGroup.add(rack);
      animatedPart = rack;
      baseAnimY = 1.2;
    } else {
      const staticGeo = this.trackGeo(
        mergeColoredParts([
          { geo: new THREE.BoxGeometry(3.0, 0.22, 2.6), color: '#facc15', py: 0.11 },
          { geo: new THREE.BoxGeometry(2.6, 2.4, 2.1), color: def.accentHex, py: 1.4, pz: -0.1 },
        ]),
      );
      const press = new THREE.Mesh(staticGeo, bodyMat);
      press.castShadow = true;
      press.receiveShadow = true;
      activeGroup.add(press);

      const platenGeo = this.trackGeo(new THREE.CylinderGeometry(0.65, 0.65, 0.55, 12));
      const platen = new THREE.Mesh(platenGeo, steelMat);
      platen.position.set(0, 1.55, 0.45);
      platen.castShadow = true;
      activeGroup.add(platen);
      animatedPart = platen;
      baseAnimY = 1.55;
    }

    // Diegetic world-space progress & hopper gauge mounted above unlocked machine
    const gauge = this.createMachineGauge(id);
    if (gauge) {
      activeGroup.add(gauge.sprite);
    }

    root.add(activeGroup);
    this.group.add(root);

    this.machines.set(id, {
      id,
      index,
      root,
      activeGroup,
      animatedPart,
      baseAnimY,
      gauge,
    });
  }

  private buildPosBotPreview(textures: ProceduralTextureSet): void {
    const zone = WORLD_ZONES.pos_bot_preview;
    const root = new THREE.Group();
    root.position.set(zone.x, 0, zone.z);
    root.name = 'pad_pos_bot_preview';

    const slabGeo = this.trackGeo(new THREE.BoxGeometry(2.8, 0.18, 2.2));
    const slabMat = this.trackMat(
      new THREE.MeshStandardMaterial({ map: textures.hazardStripeAlbedo, roughness: 0.7 }),
    );
    const slab = new THREE.Mesh(slabGeo, slabMat);
    slab.position.y = 0.09;
    slab.receiveShadow = true;
    root.add(slab);

    // Stylized locked bot-head signpost merged with cyan visor (1 draw call!)
    const botGeo = this.trackGeo(
      mergeColoredParts([
        { geo: new THREE.BoxGeometry(0.95, 0.75, 0.75), color: '#64748b', py: 1.35 },
        { geo: new THREE.BoxGeometry(0.7, 0.22, 0.1), color: '#38bdf8', py: 1.38, pz: 0.36 },
      ]),
    );
    const botMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: '#ffffff',
        vertexColors: true,
        roughness: 0.35,
        metalness: 0.58,
      }),
    );
    const botMesh = new THREE.Mesh(botGeo, botMat);
    botMesh.castShadow = true;
    root.add(botMesh);

    this.group.add(root);
  }

  /**
   * Synchronizes Tempat Singgah, locked/unlocked machine visuals, live world-space gauges,
   * processing animations, and warm night work-lamps (zero per-frame heap allocations).
   */
  public syncFacilities(state: GameState, dt: number, nightFactor = 0): void {
    this.elapsed += dt;

    if (this.scalePanPivot) {
      this.scalePanPivot.rotation.z = Math.sin(this.elapsed * 2.1) * 0.07;
    }

    // Update night work-lamps & warm shelter point lights
    const clampedNight = Math.max(0, Math.min(1, nightFactor));
    this.workLampMat.emissiveIntensity = 0.15 + clampedNight * 2.6;
    const lightsOn = clampedNight > 0.04;
    for (let i = 0; i < this.hubPointLights.length; i++) {
      const pl = this.hubPointLights[i];
      pl.visible = lightsOn;
      if (lightsOn) {
        pl.intensity = clampedNight * 4.2;
      }
    }

    // Sync Tempat Singgah / Pos Alat physical racks & signboards
    this.toolHub.sync(state);

    let lockedMask = 0;
    let activeBeaconCount = 0;

    for (let i = 0; i < MACHINE_IDS.length; i++) {
      const id = MACHINE_IDS[i];
      const rig = this.machines.get(id);
      if (!rig) continue;

      const mState = state.machines[id];
      const unlocked = Boolean(mState && mState.level > 0);
      rig.activeGroup.visible = unlocked;

      if (!unlocked) {
        lockedMask |= 1 << i;
        continue;
      }

      const zone = WORLD_ZONES[id];
      const queueLen = mState.queue.length;
      const busy = queueLen > 0;
      const speed = busy ? 4.5 + mState.level * 0.7 : 0.7;

      // Update shared active beacon InstancedMesh
      const bScale = busy ? 1.05 + Math.sin(this.elapsed * 8.0 + i) * 0.22 : 0.85;
      _dummy.position.set(zone.x, 2.75, zone.z);
      _dummy.rotation.set(0, 0, 0);
      _dummy.scale.set(bScale, bScale, bScale);
      _dummy.updateMatrix();
      this.beaconsInst.setMatrixAt(activeBeaconCount, _dummy.matrix);
      _tmpCol.set(MACHINE_DEFS[id].accentHex);
      if (!busy) {
        _tmpCol.multiplyScalar(0.55);
      }
      this.beaconsInst.setColorAt(activeBeaconCount, _tmpCol);
      activeBeaconCount++;

      if (id === 'washer') {
        rig.animatedPart.rotation.z += dt * speed;
      } else if (id === 'composter') {
        rig.animatedPart.rotation.x += dt * speed * 0.7;
      } else if (id === 'crusher') {
        rig.animatedPart.position.y =
          rig.baseAnimY + Math.sin(this.elapsed * speed * 1.4) * (busy ? 0.36 : 0.05);
      } else if (id === 'thrift') {
        rig.animatedPart.rotation.y = Math.sin(this.elapsed * speed * 0.6) * (busy ? 0.28 : 0.06);
      } else {
        rig.animatedPart.position.y =
          rig.baseAnimY + Math.sin(this.elapsed * speed * 1.2) * (busy ? 0.32 : 0.04);
      }

      if (rig.gauge) {
        const hopperCap = getMachineHopperCapacity(id, mState.level);
        let progress = 0;
        if (busy) {
          const head = mState.queue[0];
          progress = head.totalSec > 0 ? 1 - head.remainingSec / head.totalSec : 1;
        }
        const bucket = Math.round(Math.max(0, Math.min(1, progress)) * 20);
        const modeStr = mState.mode ?? '';
        const key = `${mState.level}|${queueLen}|${hopperCap}|${bucket}|${modeStr}`;
        if (key !== rig.gauge.lastKey) {
          rig.gauge.lastKey = key;
          this.redrawMachineGauge(
            rig.gauge,
            id,
            mState.level,
            queueLen,
            hopperCap,
            progress,
            mState.mode,
          );
        }
      }
    }

    // Update active beacons InstancedMesh
    this.beaconsInst.count = activeBeaconCount;
    if (activeBeaconCount > 0) {
      this.beaconsInst.instanceMatrix.needsUpdate = true;
      if (this.beaconsInst.instanceColor) this.beaconsInst.instanceColor.needsUpdate = true;
    }

    // Rebuild locked machines InstancedMesh ONLY when lock mask changes
    if (lockedMask !== this.lastLockedMask) {
      this.lastLockedMask = lockedMask;
      let count = 0;
      for (let i = 0; i < MACHINE_IDS.length; i++) {
        if ((lockedMask & (1 << i)) === 0) continue;
        const id = MACHINE_IDS[i];
        const zone = WORLD_ZONES[id];
        const accent = MACHINE_DEFS[id].accentHex;

        // Hologram box
        _dummy.position.set(zone.x, 0.68, zone.z);
        _dummy.rotation.set(0, 0, 0);
        _dummy.scale.set(2.6, 1.3, 2.2);
        _dummy.updateMatrix();
        this.lockedMachinesInst.setMatrixAt(count, _dummy.matrix);
        _tmpCol.set(accent);
        this.lockedMachinesInst.setColorAt(count, _tmpCol);
        count++;

        // Amber caution sign bar on top
        _dummy.position.set(zone.x, 1.48, zone.z);
        _dummy.scale.set(1.4, 0.65, 0.14);
        _dummy.updateMatrix();
        this.lockedMachinesInst.setMatrixAt(count, _dummy.matrix);
        _tmpCol.set('#facc15');
        this.lockedMachinesInst.setColorAt(count, _tmpCol);
        count++;
      }
      this.lockedMachinesInst.count = count;
      this.lockedMachinesInst.instanceMatrix.needsUpdate = true;
      if (this.lockedMachinesInst.instanceColor) {
        this.lockedMachinesInst.instanceColor.needsUpdate = true;
      }
    }
  }

  public dispose(): void {
    this.toolHub.dispose();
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
